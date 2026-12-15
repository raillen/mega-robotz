// Motor de Cinemática Inversa (IK) em tempo real para o RoboCraft Studio:
// - Mantém todas as animações FK originais intactas como "Legado (FK)" e oferece um motor alternativo
//   "Cinemática Inversa (IK)" guiado por alvos espaciais 3D (pés travados no solo, mãos/armas, cauda e cabeça).
// - Solucionador Analítico de 2 Ossos (Lei dos Cossenos + Vetor Polo em O(1)) com amortecimento suave de alcance
//   (soft-reach clamping) para evitar travamento/estalo no joelho ou cotovelo.
// - Solucionador FABRIK multi-segmento para caudas articuladas de 5 vértebras (preservando comprimentos exatos).
// - Trava procedural de pés no solo (Foot-Locking): fase de apoio firme em y >= 0, arco Bézier no balanço,
//   nivelamento automático do tornozelo e rebaixamento automático da pelve (Pelvis Height Solver) para nunca
//   hiperestender as pernas ou flutuar.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
import type { AnimationId, LocomotionProfile, RigContext } from './rig-capabilities.ts';
import {
  applyPoseToRig,
  evaluateAnimationPose,
  type ArmRigBones,
  type CharacterRig,
  type LegRigBones,
  type RigPose,
} from './rig.ts';

export type AnimationEngine = 'fk' | 'ik';

export interface TwoBoneIkResult {
  readonly root: Vec3;
  readonly mid: Vec3;
  readonly end: Vec3;
  readonly clamped: boolean;
  readonly reachRatio: number;
  readonly error: number;
}

export interface FabrikResult {
  readonly joints: readonly Vec3[];
  readonly lengths: readonly number[];
  readonly iterations: number;
  readonly error: number;
}

export interface FootIkTarget {
  /** Posição local desejada do tornozelo relativa ao quadril em repouso (espaço do corpo). */
  readonly offset: Vec3;
  /** True durante a fase de apoio no solo (pé travado plano em y = 0). */
  readonly grounded: boolean;
  /** Peso [0..1] de aplicação do IK nesta perna. */
  readonly weight: number;
  /** Fator [0..1] de nivelamento do tornozelo com o chão. */
  readonly levelAnkle: number;
}

export interface HandIkTarget {
  /** Posição local desejada do punho relativa ao ombro em repouso. */
  readonly offset: Vec3;
  /** Direção preferencial do polo do cotovelo no espaço local do ombro. */
  readonly pole: Vec3;
  /** Peso [0..1] de aplicação do IK neste braço. */
  readonly weight: number;
  /** True quando o braço atua como pata quadrúpede apoiada no solo. */
  readonly grounded?: boolean;
}

export interface IkTelemetry {
  readonly engine: AnimationEngine;
  readonly activeChains: number;
  readonly footLockedL: boolean;
  readonly footLockedR: boolean;
  readonly pelvisDropY: number;
  readonly solverErrorMm: number;
}

export interface IkTargetMarkers {
  readonly footL?: Vec3;
  readonly footR?: Vec3;
  readonly handL?: Vec3;
  readonly handR?: Vec3;
  readonly tailTip?: Vec3;
}

export interface IkRuntimeState {
  lastTelemetry: IkTelemetry;
  lastMarkers: IkTargetMarkers;
  smoothedPelvisDrop: number;
  smoothedFootL: [number, number, number];
  smoothedFootR: [number, number, number];
  initialized: boolean;
}

export function createIkRuntimeState(): IkRuntimeState {
  return {
    lastTelemetry: {
      engine: 'fk',
      activeChains: 0,
      footLockedL: false,
      footLockedR: false,
      pelvisDropY: 0,
      solverErrorMm: 0,
    },
    lastMarkers: {},
    smoothedPelvisDrop: 0,
    smoothedFootL: [0, 0, 0],
    smoothedFootR: [0, 0, 0],
    initialized: false,
  };
}

const EPS = 1e-6;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm3(v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const l = len3(v);
  if (l < EPS) return fallback;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Solucionador Analítico de 2 Ossos em 3D (Lei dos Cossenos + Vetor Polo).
 * - Tempo constante O(1), livre de iterações ou divergência numérica.
 * - Soft-reach clamping suave próximo a (l1 + l2) evita o "pop" brusco de joelho/cotovelo esticado.
 */
export function solveTwoBoneIK(
  root: Vec3,
  target: Vec3,
  pole: Vec3,
  l1: number,
  l2: number,
  softMargin = 0.004,
): TwoBoneIkResult {
  const safeL1 = Math.max(1e-4, l1);
  const safeL2 = Math.max(1e-4, l2);
  const toTarget = sub3(target, root);
  const rawDist = len3(toTarget);

  const minReach = Math.abs(safeL1 - safeL2) + 0.004;
  const hardMax = safeL1 + safeL2 - Math.max(0.001, softMargin);
  let effDist = rawDist;
  let clamped = false;

  if (rawDist < minReach) {
    effDist = minReach;
    clamped = true;
  } else if (rawDist > hardMax) {
    effDist = hardMax;
    clamped = true;
  }

  const dir = rawDist > EPS ? scale3(toTarget, 1 / rawDist) : ([0, -1, 0] as Vec3);

  // Projeção do vetor polo perpendicular à linha root -> target
  const poleVec = sub3(pole, root);
  const proj = dot3(poleVec, dir);
  let bendDir = sub3(poleVec, scale3(dir, proj));
  if (len3(bendDir) < 1e-4) {
    // Fallback ortogonal determinístico caso alvo e polo sejam colineares
    const ref: Vec3 = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    bendDir = cross3(cross3(dir, ref), dir);
  }
  bendDir = norm3(bendDir, [0, 0, 1]);

  // Lei dos Cossenos no triângulo (safeL1, safeL2, effDist)
  const cosAlpha = clamp((safeL1 * safeL1 + effDist * effDist - safeL2 * safeL2) / (2 * safeL1 * effDist), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  const along = safeL1 * cosAlpha;
  const out = safeL1 * sinAlpha;
  const mid: Vec3 = [
    root[0] + dir[0] * along + bendDir[0] * out,
    root[1] + dir[1] * along + bendDir[1] * out,
    root[2] + dir[2] * along + bendDir[2] * out,
  ];

  // Recalcula a extremidade exata com comprimento safeL2 a partir de mid
  const clampedTarget = add3(root, scale3(dir, effDist));
  const lowerDir = norm3(sub3(clampedTarget, mid), dir);
  const end = add3(mid, scale3(lowerDir, safeL2));
  const error = len3(sub3(target, end));
  const reachRatio = rawDist / (safeL1 + safeL2);

  return { root, mid, end, clamped, reachRatio, error };
}

/**
 * Solucionador FABRIK (Forward And Backward Reaching Inverse Kinematics) para cadeias multi-osso (caudas, etc.).
 * Preserva rigorosamente o comprimento de cada segmento da cadeia.
 */
export function solveFABRIK(
  initialJoints: readonly Vec3[],
  target: Vec3,
  maxIterations = 10,
  tolerance = 0.002,
): FabrikResult {
  const n = initialJoints.length;
  if (n < 2) {
    return { joints: [...initialJoints], lengths: [], iterations: 0, error: 0 };
  }

  const lengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < n - 1; i += 1) {
    const seg = Math.max(1e-4, len3(sub3(initialJoints[i + 1]!, initialJoints[i]!)));
    lengths.push(seg);
    totalLen += seg;
  }

  const root = initialJoints[0]!;
  const joints: [number, number, number][] = initialJoints.map((j) => [j[0], j[1], j[2]]);
  const distToTarget = len3(sub3(target, root));

  // Alvo fora de alcance: alinha cadeia suavemente na direção do alvo
  if (distToTarget >= totalLen - 1e-4) {
    const dir = norm3(sub3(target, root), [0, 0, -1]);
    for (let i = 0; i < n - 1; i += 1) {
      const prev = joints[i]!;
      const l = lengths[i]!;
      joints[i + 1] = [prev[0] + dir[0] * l, prev[1] + dir[1] * l, prev[2] + dir[2] * l];
    }
    const err = len3(sub3(target, joints[n - 1]!));
    return { joints, lengths, iterations: 1, error: err };
  }

  let iter = 0;
  let error = len3(sub3(target, joints[n - 1]!));
  for (iter = 0; iter < maxIterations; iter += 1) {
    if (error <= tolerance) break;

    // Passo Backward: puxa a ponta até o alvo
    joints[n - 1] = [target[0], target[1], target[2]];
    for (let i = n - 2; i >= 0; i -= 1) {
      const next = joints[i + 1]!;
      const curr = joints[i]!;
      const dir = norm3(sub3(curr, next), [0, 0, 1]);
      const l = lengths[i]!;
      joints[i] = [next[0] + dir[0] * l, next[1] + dir[1] * l, next[2] + dir[2] * l];
    }

    // Passo Forward: reancora a raiz e propaga até a ponta
    joints[0] = [root[0], root[1], root[2]];
    for (let i = 0; i < n - 1; i += 1) {
      const curr = joints[i]!;
      const next = joints[i + 1]!;
      const dir = norm3(sub3(next, curr), [0, 0, -1]);
      const l = lengths[i]!;
      joints[i + 1] = [curr[0] + dir[0] * l, curr[1] + dir[1] * l, curr[2] + dir[2] * l];
    }

    error = len3(sub3(target, joints[n - 1]!));
  }

  return { joints, lengths, iterations: iter, error };
}

/**
 * Calcula o rebaixamento vertical necessário da pelve (<= 0) para que ambas as pernas alcancem
 * seus alvos de pé no solo sem hiperestender.
 */
export function solvePelvisDropForFeet(
  hipRestL: Vec3,
  hipRestR: Vec3,
  footTargetL: Vec3,
  footTargetR: Vec3,
  maxReachL: number,
  maxReachR: number,
  maxDrop = 0.24,
): number {
  const dropForLeg = (hip: Vec3, foot: Vec3, maxReach: number): number => {
    const dx = foot[0] - hip[0];
    const dz = foot[2] - hip[2];
    const horizSq = dx * dx + dz * dz;
    const safeReach = Math.max(0.08, maxReach * 0.985);
    const maxVertical = Math.sqrt(Math.max(0.002, safeReach * safeReach - Math.min(horizSq, safeReach * safeReach * 0.92)));
    const currentVertical = hip[1] - foot[1];
    if (currentVertical > maxVertical) {
      return -(currentVertical - maxVertical);
    }
    return 0;
  };
  const dL = dropForLeg(hipRestL, footTargetL, maxReachL);
  const dR = dropForLeg(hipRestR, footTargetR, maxReachR);
  return clamp(Math.min(dL, dR), -maxDrop, 0);
}

/**
 * Gera um alvo de pé com trava real no solo (stance linear plano + swing em arco Bézier suave).
 * @param cyclePhase Fase normalizada [0..1)
 * @param dutyFactor Fração do ciclo em apoio no solo (caminhada ~0.58, corrida ~0.38)
 */
export function evaluateFootLockCycle(
  cyclePhase: number,
  dutyFactor: number,
  strideHalfZ: number,
  stepHeightY: number,
  lateralOutX: number,
): FootIkTarget {
  const u = ((cyclePhase % 1) + 1) % 1;
  const duty = clamp(dutyFactor, 0.2, 0.85);
  if (u < duty) {
    // Fase de apoio (stance): pé travado no chão (y = 0) deslizando para trás de +strideHalfZ até -strideHalfZ
    const s = u / duty;
    const z = strideHalfZ * (1 - 2 * s);
    return {
      offset: [lateralOutX, 0, z],
      grounded: true,
      weight: 1,
      levelAnkle: 1,
    };
  }
  // Fase de balanço (swing): curva Bézier quadrática/cúbica levantando e pousando suavemente
  const s = (u - duty) / Math.max(0.05, 1 - duty);
  const smooth = s * s * (3 - 2 * s);
  const z = -strideHalfZ + 2 * strideHalfZ * smooth;
  const arc = Math.sin(s * Math.PI);
  const y = stepHeightY * Math.pow(arc, 0.85);
  return {
    offset: [lateralOutX, y, z],
    grounded: false,
    weight: 1,
    levelAnkle: 1 - arc * 0.65,
  };
}

export interface WeightIkFactors {
  /** Multiplicador de cadência temporal (leve = ágil, pesado/sobrecarga = cadência densa). */
  readonly speed: number;
  /** Fator normalizado [0..1] de massa pesada acima da carga nominal. */
  readonly heavy: number;
  /** 1 quando o robô excede a capacidade de carga das pernas (`sobrecarga`), 0 caso contrário. */
  readonly overload: number;
  /** Escala do comprimento de passada (robôs pesados dão passos mais curtos e plantados). */
  readonly strideScale: number;
  /** Escala de elevação do pé no balanço (pesados arrastam rente ao solo; leves saltitam). */
  readonly stepHeightScale: number;
  /** Aumento da fração de apoio no solo (duty factor) para massa elevada. */
  readonly dutyBoost: number;
  /** Rebaixamento postural contínuo (agachamento sob peso próprio, <= 0). */
  readonly squatDrop: number;
  /** Escala da altura de salto / impulso aéreo. */
  readonly jumpScale: number;
  /** Escala de torque e recuo em ataques/impactos. */
  readonly recoilScale: number;
  /** Escala de sustentação em voo/flutuação/nado (pesados voam mais baixos e batem asas com mais esforço). */
  readonly flightLiftScale: number;
}

/** Deriva os moduladores físicos de peso para o motor IK a partir de `ctx.weightPhysics`. */
export function computeWeightIkFactors(ctx: RigContext): WeightIkFactors {
  const wp = ctx.weightPhysics;
  if (!wp) {
    return {
      speed: 1,
      heavy: 0,
      overload: 0,
      strideScale: 1,
      stepHeightScale: 1,
      dutyBoost: 0,
      squatDrop: 0,
      jumpScale: 1,
      recoilScale: 1,
      flightLiftScale: 1,
    };
  }
  const speed = clamp(wp.animSpeedMultiplier, 0.45, 1.45);
  const heavy = clamp((wp.loadRatio - 0.68) / 0.58, 0, 1);
  const overload = wp.sobrecarga ? 1 : 0;
  return {
    speed,
    heavy,
    overload,
    strideScale: clamp(1.12 - heavy * 0.24 - overload * 0.14, 0.64, 1.18),
    stepHeightScale: clamp(1.14 - heavy * 0.30 - overload * 0.18, 0.52, 1.2),
    dutyBoost: heavy * 0.1 + overload * 0.08,
    squatDrop: -(heavy * 0.036 + overload * 0.042),
    jumpScale: clamp(wp.jumpHeightMultiplier, 0.35, 1.35),
    recoilScale: clamp(wp.meleeImpactMultiplier, 0.85, 1.38),
    flightLiftScale: clamp(1.14 - heavy * 0.22 - overload * 0.16, 0.68, 1.18),
  };
}

/** Converte um vetor unitário de membro (repouso em (0, -1, 0)) em ângulos Euler exatos (rx, rz) sem torção lateral. */
function upperLimbEulerFromDir(dir: Vec3): { rx: number; rz: number } {
  const u = norm3(dir, [0, -1, 0]);
  const rz = Math.asin(clamp(u[0], -0.92, 0.92));
  const rx = Math.atan2(-u[2], -u[1]);
  return { rx, rz };
}

/** Ângulo sagital assinalado do segmento inferior `v` relativo ao superior `u` (+ = joelho humanoide, - = joelho reverso). */
function signedSagittalBend(u: Vec3, v: Vec3): number {
  const angU = Math.atan2(-u[2], -u[1]);
  const angV = Math.atan2(-v[2], -v[1]);
  let diff = angV - angU;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Aplica a solução analítica 2-Bone IK a uma perna pareada preservando exatamente o repouso 3D (humanoide, ave reversa, quadrúpede, palafita, mola). */
function applyTwoBoneIkToLeg(
  bones: LegRigBones,
  targetOffsetFromRestFoot: Vec3,
  grounded: boolean,
  levelAnkle: number,
  isReverseKnee: boolean,
  weight: number,
  pelvisPitch = 0,
): { error: number; worldTarget: Vec3 } {
  const upperRest: Vec3 = [bones.shin.position.x, bones.shin.position.y, bones.shin.position.z];
  const lowerRest: Vec3 = [bones.foot.position.x, bones.foot.position.y, bones.foot.position.z];
  const l1 = Math.max(0.08, len3(upperRest));
  const l2 = Math.max(0.08, len3(lowerRest));
  const restFoot = add3(upperRest, lowerRest);

  const uRest = norm3(upperRest, [0, -1, 0]);
  const vRest = norm3(lowerRest, [0, -1, 0]);
  const { rx: restHipRx, rz: restHipRz } = upperLimbEulerFromDir(uRest);
  const restKnee = signedSagittalBend(uRest, vRest);

  // Alvo no espaço local do quadril (hip.parent), deslocado a partir da posição exata do tornozelo em repouso!
  const localTarget: Vec3 = [
    restFoot[0] + targetOffsetFromRestFoot[0],
    restFoot[1] + targetOffsetFromRestFoot[1],
    restFoot[2] + targetOffsetFromRestFoot[2],
  ];

  // Polo do joelho: +Z para bípede/quadrúpede/palafita, -Z para joelho reverso de ave!
  const poleZ = isReverseKnee ? -0.58 : 0.58;
  const localPole: Vec3 = [bones.sideSign * 0.09, restFoot[1] * 0.5, poleZ];

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, localPole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: hipRx, rz: hipRz } = upperLimbEulerFromDir(u);
  const solvedKnee = signedSagittalBend(u, v);

  const deltaHipRx = clamp(hipRx - restHipRx, -1.45, 1.45);
  const deltaHipRz = clamp(hipRz - restHipRz, -0.75, 0.75);
  const deltaKnee = clamp(solvedKnee - restKnee, -1.55, 1.55);
  const ankleAngle = -(pelvisPitch + deltaHipRx + deltaKnee) * levelAnkle + (grounded ? 0 : 0.16);

  const w = clamp(weight, 0, 1);
  bones.hip.rotation.x = bones.hip.rotation.x * (1 - w) + deltaHipRx * w;
  bones.hip.rotation.z = bones.hip.rotation.z * (1 - w) + deltaHipRz * w;
  bones.shin.rotation.x = bones.shin.rotation.x * (1 - w) + deltaKnee * w;
  bones.foot.rotation.x = bones.foot.rotation.x * (1 - w) + clamp(ankleAngle, -0.82, 0.82) * w;
  bones.toes.rotation.x = grounded ? 0 : -0.18 * w;

  const worldPt = new THREE.Vector3(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.hip.parent) {
    bones.hip.parent.localToWorld(worldPt);
  }
  return { error: sol.error, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
}

/** Aplica controle aerodinâmico de braço-asa (`armMode === 'asa'`) sem dobrar como cotovelo humanoide! */
function applyWingArmIk(
  bones: ArmRigBones,
  animId: AnimationId,
  time: number,
  wf: WeightIkFactors,
  airborne: boolean,
): { error: number; worldTarget: Vec3 } {
  const s = bones.sideSign;
  const f = time * (airborne ? 5.6 : animId === 'correr' ? 7.2 : animId === 'caminhar' ? 4.4 : 2.1) * wf.speed;
  const flap = Math.sin(f);
  const effort = 1 + wf.heavy * 0.16;

  if (airborne || animId === 'voo' || animId === 'pular') {
    bones.shoulder.rotation.set(0.18 + Math.cos(f) * 0.12, -s * 0.1, s * (0.28 + flap * 0.62 * effort));
    bones.forearm.rotation.set(0, 0, s * (-0.18 + Math.sin(f - 0.55) * 0.34));
    bones.hand.rotation.set(0, 0, s * Math.sin(f - 1.0) * 0.22);
  } else if (animId === 'combate' || animId === 'investida') {
    const slash = Math.sin(time * 5.2 * wf.speed);
    bones.shoulder.rotation.set(-0.22 + slash * 0.35, s * 0.22, s * (0.48 + Math.abs(slash) * 0.35));
    bones.forearm.rotation.set(0, 0, s * (-0.15 + slash * 0.24));
    bones.hand.rotation.set(0, 0, 0);
  } else if (animId === 'correr' || animId === 'caminhar') {
    // Equilíbrio aviário durante corrida/marcha: asas semi-abertas batendo para estabilizar o tronco!
    const spread = animId === 'correr' ? 0.52 : 0.22;
    bones.shoulder.rotation.set(0.14, -s * 0.14, s * (spread + flap * (animId === 'correr' ? 0.34 : 0.14)));
    bones.forearm.rotation.set(0, 0, -s * (animId === 'correr' ? 0.18 : 0.32));
    bones.hand.rotation.set(0, 0, 0);
  } else {
    // Repouso/defesa: asas recolhidas naturalmente junto ao flanco
    bones.shoulder.rotation.set(0.12, -s * 0.16, -s * (0.14 - flap * 0.05));
    bones.forearm.rotation.set(0, 0, -s * 0.24);
    bones.hand.rotation.set(0, 0, 0);
  }

  const worldPt = new THREE.Vector3(0, 0, 0);
  bones.hand.getWorldPosition(worldPt);
  return { error: 0, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
}

/** Aplica a solução analítica 2-Bone IK a um braço (ombro -> cotovelo -> punho), com respeito à geometria de pata/asa/primate. */
function applyTwoBoneIkToArm(
  bones: ArmRigBones,
  targetOffsetFromRestHand: Vec3,
  pole: Vec3,
  weight: number,
  isQuadPaw = false,
  chestPitchSum = 0,
  knuckleGround = false,
): { error: number; worldTarget: Vec3 } {
  const upperRest: Vec3 = [bones.forearm.position.x, bones.forearm.position.y, bones.forearm.position.z];
  const lowerRest: Vec3 = [bones.hand.position.x, bones.hand.position.y, bones.hand.position.z];
  const l1 = Math.max(0.08, len3(upperRest));
  const l2 = Math.max(0.08, len3(lowerRest));
  const restHand = add3(upperRest, lowerRest);

  const uRest = norm3(upperRest, [0, -1, 0]);
  const vRest = norm3(lowerRest, [0, -1, 0]);
  const { rx: restShRx, rz: restShRz } = upperLimbEulerFromDir(uRest);
  const restElbow = signedSagittalBend(uRest, vRest);

  const localTarget: Vec3 = [
    restHand[0] + targetOffsetFromRestHand[0],
    restHand[1] + targetOffsetFromRestHand[1],
    restHand[2] + targetOffsetFromRestHand[2],
  ];

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, pole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: shRx, rz: shRz } = upperLimbEulerFromDir(u);
  const solvedElbow = signedSagittalBend(u, v);

  const deltaShRx = clamp(shRx - restShRx, -2.1, 1.8);
  const deltaShRz = clamp(shRz - restShRz, -1.25, 1.25);
  const deltaElbow = clamp(solvedElbow - restElbow, -2.25, 0.35);

  const w = clamp(weight, 0, 1);
  bones.shoulder.rotation.x = bones.shoulder.rotation.x * (1 - w) + deltaShRx * w;
  bones.shoulder.rotation.z = bones.shoulder.rotation.z * (1 - w) + deltaShRz * w;
  bones.forearm.rotation.x = bones.forearm.rotation.x * (1 - w) + deltaElbow * w;

  if (isQuadPaw) {
    // Mantém a pata dianteira quadrúpede 100% plana no solo durante o apoio (zero torção lateral!)
    const flatWrist = -(chestPitchSum + bones.shoulder.rotation.x + bones.forearm.rotation.x);
    bones.hand.rotation.set(clamp(flatWrist, -0.95, 0.95), 0, 0);
    bones.thumb.rotation.set(0, 0, 0);
    bones.index.rotation.set(0, 0, 0);
    bones.middle.rotation.set(0, 0, 0);
    bones.ring.rotation.set(0, 0, 0);
    bones.pinky.rotation.set(0, 0, 0);
  } else if (knuckleGround) {
    // Apoio de nós dos dedos (knuckle-walk de símio): punho nivela com o solo e dedos fecham em apoio!
    const flatKnuckle = -(chestPitchSum + bones.shoulder.rotation.x + bones.forearm.rotation.x) * 0.72 + 0.18;
    bones.hand.rotation.set(clamp(flatKnuckle, -0.75, 0.75), 0, 0);
    const s = bones.sideSign;
    bones.index.rotation.set(0, 0, -s * 0.92);
    bones.middle.rotation.set(0, 0, -s * 0.96);
    bones.ring.rotation.set(0, 0, -s * 0.98);
    bones.pinky.rotation.set(0, 0, -s * 1.0);
  }

  const worldPt = new THREE.Vector3(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.shoulder.parent) {
    bones.shoulder.parent.localToWorld(worldPt);
  }
  return { error: sol.error, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
}

/** Solucionador IK tetrapodal de 8 pernas para aracnídeos (`aranha` / escorpião) com suporte real ao solo e peso! */
function applySpiderMultiLegIk(
  legL: LegRigBones | undefined,
  legR: LegRigBones | undefined,
  animId: AnimationId,
  time: number,
  wf: WeightIkFactors,
): { chains: number; lockedL: boolean; lockedR: boolean } {
  const applySide = (bones: LegRigBones | undefined, sideOffset: number): { count: number; groundedAny: boolean } => {
    if (!bones?.multiLegs || bones.multiLegs.length < 4) return { count: 0, groundedAny: false };
    const s = bones.sideSign;
    // Padrão tetrapodal alternado real de aranha: (L0, R1, L2, R3) vs (R0, L1, R2, L3)
    const phaseOffsets = [0, 0.5, 0.25, 0.75];
    const isMoving = animId === 'caminhar' || animId === 'correr' || animId === 'investida';
    const isAirborne = animId === 'voo' || animId === 'pular';
    const freq = (animId === 'correr' || animId === 'investida' ? 2.15 : animId === 'caminhar' ? 1.35 : 0.55) * wf.speed;
    const duty = clamp((animId === 'correr' ? 0.48 : 0.62) + wf.dutyBoost, 0.38, 0.82);
    const sweepMax = (isMoving ? (animId === 'correr' ? 0.44 : 0.32) : 0.06) * wf.strideScale;
    const liftMax = (isMoving ? (animId === 'correr' ? 0.34 : 0.24) : 0.04) * wf.stepHeightScale;
    const squatRoll = -wf.heavy * 0.08 - wf.overload * 0.08;

    bones.hip.rotation.set(0, 0, 0);
    let groundedAny = false;

    for (let i = 0; i < bones.multiLegs.length; i += 1) {
      const lb = bones.multiLegs[i]!;
      const u = (((time * freq + phaseOffsets[i % 4]! + sideOffset) % 1) + 1) % 1;
      if (isAirborne) {
        // Pernas recolhidas sob o abdômen em voo/salto (nunca travadas no chão!)
        const flutter = Math.sin(time * 7.5 * wf.speed + i * 1.1 + sideOffset * Math.PI);
        lb.rotation.set(0.18, -s * (0.14 + flutter * 0.08), -s * (0.34 + flutter * 0.1));
      } else if (animId === 'combate' && i === 0) {
        // Par dianteiro de patas ergue ameaçadoramente em combate aracnídeo!
        const strike = Math.max(0, Math.sin(time * 5.6 * wf.speed + sideOffset * Math.PI));
        lb.rotation.set(-0.35 - strike * 0.25, s * 0.22, s * (0.48 + strike * 0.28));
      } else if (u < duty || !isMoving) {
        // Stance travado no chão: varredura linear contínua empanando o corpo para frente!
        groundedAny = true;
        const frac = isMoving ? u / duty : 0.5 + Math.sin(time * 1.8 + i) * 0.08;
        const sweep = sweepMax * (1 - 2 * frac);
        const brace = animId === 'defesa' ? -0.14 : 0;
        lb.rotation.set(0, -s * sweep, s * (squatRoll + brace));
      } else {
        // Swing em arco Bézier erguendo e avançando a pata sem arrastar no solo
        const frac = (u - duty) / Math.max(0.05, 1 - duty);
        const smooth = frac * frac * (3 - 2 * frac);
        const sweep = -sweepMax + 2 * sweepMax * smooth;
        const lift = Math.sin(frac * Math.PI) * liftMax;
        lb.rotation.set(0, -s * sweep, s * (lift + squatRoll * 0.3));
      }
    }
    return { count: bones.multiLegs.length, groundedAny };
  };

  const l = applySide(legL, 0);
  const r = applySide(legR, 0.5);
  return { chains: l.count + r.count, lockedL: l.groundedAny, lockedR: r.groundedAny };
}

/** Solucionador IK equino de 4 patas (2 cadeias 2-Bone por lado) para `centauro` com peso e trote/galope reais! */
function applyCentaurEquineIk(
  legL: LegRigBones | undefined,
  legR: LegRigBones | undefined,
  animId: AnimationId,
  time: number,
  wf: WeightIkFactors,
  pelvisYOffset: number,
): { chains: number; err: number; lockedL: boolean; lockedR: boolean } {
  const isAirborne = animId === 'voo';
  const isJump = animId === 'pular';
  const isRun = animId === 'correr' || animId === 'investida';
  const isWalk = animId === 'caminhar';
  const freq = (isRun ? 1.7 : isWalk ? 1.15 : 0.7) * wf.speed;
  const duty = clamp((isRun ? 0.4 : 0.58) + wf.dutyBoost, 0.3, 0.78);
  const strideZ = (isRun ? 0.3 : isWalk ? 0.22 : 0.03) * wf.strideScale;
  const stepH = (isRun ? 0.19 : isWalk ? 0.12 : 0.01) * wf.stepHeightScale;

  let chains = 0;
  let totalErr = 0;
  let lockedL = false;
  let lockedR = false;

  const solveOneEquineLeg = (
    hipBone: THREE.Bone,
    kneeBone: THREE.Bone,
    sideSign: 1 | -1,
    phaseOffset: number,
    isRear: boolean,
  ): boolean => {
    const l1 = Math.max(0.18, len3([kneeBone.position.x, kneeBone.position.y, kneeBone.position.z]));
    const l2 = 0.34;
    const restFootY = -(l1 + l2);
    let target: Vec3;
    let grounded = false;

    if (isAirborne) {
      const flutter = Math.sin(time * 4.2 * wf.speed + phaseOffset * Math.PI * 2) * 0.05;
      target = [sideSign * 0.02, restFootY + 0.16 + flutter, isRear ? -0.18 : 0.1];
    } else if (isJump) {
      const cyc = (time * 0.72 * wf.speed) % 1;
      const inAir = cyc >= 0.22 && cyc < 0.78;
      if (inAir) {
        const s = (cyc - 0.22) / 0.56;
        const tuck = 4 * s * (1 - s) * 0.22;
        target = [sideSign * 0.02, restFootY + tuck, isRear ? -0.14 : 0.16];
      } else {
        grounded = true;
        target = [sideSign * 0.02, restFootY + Math.max(0, -pelvisYOffset), isRear ? -0.04 : 0.04];
      }
    } else if (isWalk || isRun) {
      const ft = evaluateFootLockCycle((time * freq + phaseOffset) % 1, duty, strideZ, stepH, sideSign * 0.015);
      grounded = ft.grounded;
      const compY = grounded ? Math.max(0, -pelvisYOffset) : 0;
      target = [ft.offset[0], restFootY + ft.offset[1] + compY, ft.offset[2]];
    } else {
      grounded = true;
      const stanceZ = animId === 'combate' || animId === 'defesa' ? (isRear ? -0.08 : 0.08) : 0;
      target = [sideSign * 0.02, restFootY + Math.max(0, -pelvisYOffset) + 0.02, stanceZ];
    }

    const pole: Vec3 = [sideSign * 0.04, restFootY * 0.45, isRear ? -0.45 : 0.48];
    const sol = solveTwoBoneIK([0, 0, 0], target, pole, l1, l2, 0.005);
    const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
    const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
    const { rx, rz } = upperLimbEulerFromDir(u);
    const kneeBend = signedSagittalBend(u, v);
    hipBone.rotation.set(clamp(rx, -1.2, 1.2), 0, clamp(rz, -0.35, 0.35));
    kneeBone.rotation.set(clamp(kneeBend, -1.1, 1.35), 0, 0);
    chains += 1;
    totalErr += sol.error;
    return grounded;
  };

  if (legL?.multiLegs && legL.multiLegs.length >= 4) {
    legL.hip.rotation.set(0, 0, 0);
    // Trote diagonal: frontL com rearR (fase 0 / 0.5); galope: 4 tempos (0, 0.25, 0.55, 0.8)
    const gF = solveOneEquineLeg(legL.multiLegs[0]!, legL.multiLegs[1]!, 1, 0, false);
    const gR = solveOneEquineLeg(legL.multiLegs[2]!, legL.multiLegs[3]!, 1, isRun ? 0.55 : 0.5, true);
    lockedL = gF || gR;
  }
  if (legR?.multiLegs && legR.multiLegs.length >= 4) {
    legR.hip.rotation.set(0, 0, 0);
    const gF = solveOneEquineLeg(legR.multiLegs[0]!, legR.multiLegs[1]!, -1, isRun ? 0.22 : 0.5, false);
    const gR = solveOneEquineLeg(legR.multiLegs[2]!, legR.multiLegs[3]!, -1, isRun ? 0.78 : 0, true);
    lockedR = gF || gR;
  }
  return { chains, err: totalErr, lockedL, lockedR };
}

/** Aplica o solucionador FABRIK às 5 vértebras da cauda buscando um alvo 3D suave no espaço local da raiz caudal. */
function applyFabrikToTail(
  rig: CharacterRig,
  targetLocal: Vec3,
  blendWeight: number,
): { error: number; worldTarget: Vec3 } | null {
  if (!rig.tail || rig.tail.chain.length < 5) return null;
  const chain = rig.tail.chain;

  // Constrói os 6 nós da cadeia em repouso no espaço local de tail.root (ponta aponta para -Z)
  const restJoints: Vec3[] = [[0, 0, 0]];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 1; i < chain.length; i += 1) {
    const b = chain[i]!;
    cx += b.position.x;
    cy += b.position.y;
    cz += b.position.z;
    restJoints.push([cx, cy, cz]);
  }
  const lastB = chain[chain.length - 1]!;
  const tailSegLen = Math.max(0.08, Math.hypot(lastB.position.x, lastB.position.y, lastB.position.z));
  restJoints.push([cx, cy, cz - tailSegLen]);

  const sol = solveFABRIK(restJoints, targetLocal, 8, 0.003);
  const w = clamp(blendWeight, 0, 1);

  let prevPitch = 0;
  let prevYaw = 0;
  for (let i = 0; i < 5; i += 1) {
    const a = sol.joints[i]!;
    const b = sol.joints[i + 1]!;
    const d = norm3(sub3(b, a), [0, 0, -1]);
    // Na convenção da cauda (-Z = para trás), yaw gira em torno de Y e pitch gira em torno de X
    const yaw = Math.atan2(-d[0], Math.max(0.05, -d[2]));
    const horiz = Math.hypot(d[0], d[2]);
    const pitch = Math.atan2(d[1], Math.max(0.05, horiz));
    const localYaw = clamp(yaw - prevYaw, -0.65, 0.65);
    const localPitch = clamp(pitch - prevPitch, -0.65, 0.65);
    prevYaw = yaw;
    prevPitch = pitch;

    const bone = chain[i]!;
    bone.rotation.x = bone.rotation.x * (1 - w) + localPitch * w;
    bone.rotation.y = bone.rotation.y * (1 - w) + localYaw * w;
  }

  const tip = sol.joints[sol.joints.length - 1]!;
  const worldPt = new THREE.Vector3(tip[0], tip[1], tip[2]);
  rig.tail.root.localToWorld(worldPt);
  return { error: sol.error, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
}

/** True apenas quando o rig de perna tem uma cadeia 2-Bone articulada compatível (joelho/tornozelo reais, nunca rodas/tanque/flutuante/cobra/tentáculos/sereia). */
function supportsTwoBoneLegChain(ctx: RigContext): boolean {
  const loc = ctx.locomotion;
  if (
    loc === 'esteira' ||
    loc === 'rodas' ||
    loc === 'monoroda' ||
    loc === 'flutuante' ||
    loc === 'anel_orbital' ||
    loc === 'pods_flutuantes' ||
    loc === 'aranha' ||
    loc === 'centopeia' ||
    loc === 'centauro' ||
    loc === 'tentaculos' ||
    loc === 'cauda_cobra' ||
    loc === 'sereia' ||
    loc === 'espiral_energia'
  ) {
    return false;
  }
  return true;
}

/** Perfis que operam em suspensão aérea ou aquática (NUNCA travam os pés no chão!). */
function isAerialOrAquaticProfile(profile: LocomotionProfile): boolean {
  return profile === 'voo_alado' || profile === 'foguete' || profile === 'flutuante' || profile === 'aquatico';
}

export interface IkPlan {
  readonly footL?: FootIkTarget;
  readonly footR?: FootIkTarget;
  readonly handL?: HandIkTarget;
  readonly handR?: HandIkTarget;
  readonly tailTarget?: Vec3;
  readonly tailWeight: number;
  readonly pelvisOffset: Vec3;
  /** Inclinação sagital (pitch X) da pelve — essencial para voo, nado horizontal, aves e símios! */
  readonly pelvisPitch: number;
  readonly pelvisYaw: number;
  /** Inclinação lateral (roll Z) da pelve — essencial para curvas de voo, patinação de rodas e nado! */
  readonly pelvisRoll: number;
  readonly spinePitch: number;
  readonly spineYaw: number;
  readonly headPitch: number;
  readonly headYaw: number;
  readonly stepPulseL: number;
  readonly stepPulseR: number;
  readonly airHeight: number;
  /** Quando true, mantém a pose base de tronco/pelve/pernas especiais da espécie e sobrepõe apenas IK refinado nos braços/cauda/modulação. */
  readonly preserveSpeciesLowerBody?: boolean;
  /** Indica apoio de nós dos dedos (knuckle-walk de símio) nos braços. */
  readonly knuckleWalk?: boolean;
}

/** Gera alvos IK específicos para braços em ação (combate, disparo, defesa, investida) adaptados à espécie e peso. */
function buildActionArmsIk(
  animId: AnimationId,
  time: number,
  ctx: RigContext,
  wf: WeightIkFactors,
  airborne: boolean,
): { handL: HandIkTarget; handR: HandIkTarget; spineYaw: number; pelvisYaw: number; spinePitchBoost: number; pelvisZ: number } {
  const lp = ctx.locomotionProfile;
  const isQuad = lp === 'quadrupede' && !airborne;
  const isApe = lp === 'macaco';
  const isSpider = lp === 'aranha' || lp === 'centopeia';
  const isAquatic = lp === 'aquatico';
  const torque = wf.recoilScale;

  if (animId === 'combate') {
    const cyc = (time * 1.15 * wf.speed) % 1;
    const swing = Math.sin(cyc * Math.PI * 2);
    const lunge = Math.max(0, Math.sin(cyc * Math.PI * 2 - 0.4));
    if (isQuad) {
      return {
        handL: { offset: [0.04, 0.02 + lunge * 0.28, 0.08 + lunge * 0.26], pole: [0.08, -0.25, -0.5], weight: 1, grounded: lunge < 0.14 },
        handR: { offset: [-0.04, 0.02, 0.04], pole: [-0.08, -0.3, -0.5], weight: 1, grounded: true },
        spineYaw: lunge * 0.24 * torque,
        pelvisYaw: -0.1 + lunge * 0.16,
        spinePitchBoost: -0.06 * lunge,
        pelvisZ: lunge * 0.06,
      };
    }
    if (isApe) {
      // Golpe duplo martelo de gorila (esmagamento descendente com braços longos!)
      const slam = Math.sin(cyc * Math.PI * 2);
      const liftY = 0.48 + slam * 0.28;
      const reachZ = 0.34 + Math.max(0, -slam) * 0.24;
      return {
        handL: { offset: [0.16, liftY, reachZ], pole: [0.42, 0.05, -0.35], weight: 1 },
        handR: { offset: [-0.16, liftY, reachZ], pole: [-0.42, 0.05, -0.35], weight: 1 },
        spineYaw: swing * 0.18 * torque,
        pelvisYaw: swing * 0.1,
        spinePitchBoost: -slam * 0.22 * torque,
        pelvisZ: Math.max(0, -slam) * 0.08,
      };
    }
    if (isSpider) {
      // Pinças/pedipalpos atacando em tesoura alternada à frente
      return {
        handL: { offset: [0.12 - lunge * 0.14, 0.34 + swing * 0.08, 0.36 + lunge * 0.24], pole: [0.4, -0.1, -0.35], weight: 0.95 },
        handR: { offset: [-0.12 + lunge * 0.14, 0.34 - swing * 0.08, 0.36 + (1 - lunge) * 0.2], pole: [-0.4, -0.1, -0.35], weight: 0.95 },
        spineYaw: swing * 0.14,
        pelvisYaw: 0,
        spinePitchBoost: 0.06,
        pelvisZ: lunge * 0.05,
      };
    }
    const slashX = -0.12 + swing * 0.28 * torque;
    const slashY = 0.28 + Math.cos(cyc * Math.PI * 2) * 0.22;
    const slashZ = 0.26 + lunge * 0.34;
    return {
      handL: { offset: [0.14, 0.28 - lunge * 0.06, 0.26 + (1 - lunge) * 0.08], pole: [0.35, -0.15, -0.4], weight: 0.95 },
      handR: { offset: [slashX, slashY, slashZ], pole: [-0.36, -0.1, -0.42], weight: 1 },
      spineYaw: (-0.18 + lunge * 0.44) * torque,
      pelvisYaw: -0.22 + lunge * 0.34,
      spinePitchBoost: 0.08 + lunge * 0.08,
      pelvisZ: lunge * 0.06,
    };
  }

  if (animId === 'disparar') {
    const recoilL = Math.max(0, Math.sin(time * 7.2 * wf.speed)) ** 3;
    const recoilR = Math.max(0, Math.sin(time * 7.2 * wf.speed + Math.PI)) ** 3;
    const aimL = ctx.rangedLeft !== 'none';
    const aimR = ctx.rangedRight !== 'none';
    const recDamp = 1 / Math.max(0.75, torque);
    return {
      handL: isQuad
        ? { offset: [0.02, 0.02, 0.02], pole: [0.05, -0.3, -0.5], weight: 1, grounded: true }
        : aimL
          ? { offset: [0.04, 0.44 + recoilL * 0.06 * recDamp, 0.48 - recoilL * 0.11 * recDamp], pole: [0.28, -0.25, -0.35], weight: 1 }
          : { offset: [0.12, 0.24, 0.22], pole: [0.28, -0.2, -0.45], weight: 0.9 },
      handR: isQuad
        ? { offset: [-0.02, 0.02, 0.02], pole: [-0.05, -0.3, -0.5], weight: 1, grounded: true }
        : aimR
          ? { offset: [-0.04, 0.44 + recoilR * 0.06 * recDamp, 0.48 - recoilR * 0.11 * recDamp], pole: [-0.28, -0.25, -0.35], weight: 1 }
          : { offset: [-0.12, 0.24, 0.22], pole: [-0.28, -0.2, -0.45], weight: 0.9 },
      spineYaw: 0,
      pelvisYaw: aimR && !aimL ? -0.16 : aimL && !aimR ? 0.16 : 0,
      spinePitchBoost: -0.04 - (recoilL + recoilR) * 0.05 * recDamp,
      pelvisZ: -(recoilL + recoilR) * 0.028 * recDamp,
    };
  }

  if (animId === 'defesa') {
    const brace = Math.sin(time * 2.1 * wf.speed) * 0.015;
    return {
      handL: isQuad
        ? { offset: [0.04, 0.03, 0.04], pole: [0.06, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [-0.04, 0.36 + brace, 0.34], pole: [0.36, -0.12, -0.25], weight: 1 },
      handR: isQuad
        ? { offset: [-0.04, 0.03, 0.04], pole: [-0.06, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [0.04, 0.32 - brace, 0.3], pole: [-0.36, -0.12, -0.25], weight: 1 },
      spineYaw: -0.14,
      pelvisYaw: 0.22,
      spinePitchBoost: 0.12,
      pelvisZ: -0.02,
    };
  }

  // 'investida' ou 'ataque_cauda'
  const rush = Math.max(0, Math.sin(time * 4.5 * wf.speed));
  return {
    handL: isQuad
      ? { offset: [0.03, 0.02, -0.04], pole: [0.06, -0.3, -0.5], weight: 1, grounded: true }
      : isAquatic
        ? { offset: [0.24, 0.14, -0.12 - rush * 0.14], pole: [0.38, -0.1, -0.5], weight: 0.9 }
        : { offset: [0.16, 0.18, -0.1 - rush * 0.12], pole: [0.3, -0.2, -0.5], weight: 0.9 },
    handR: isQuad
      ? { offset: [-0.03, 0.02, -0.04], pole: [-0.06, -0.3, -0.5], weight: 1, grounded: true }
      : isAquatic
        ? { offset: [-0.24, 0.14, -0.12 - rush * 0.14], pole: [-0.38, -0.1, -0.5], weight: 0.9 }
        : { offset: [-0.16, 0.18, -0.1 - rush * 0.12], pole: [-0.3, -0.2, -0.5], weight: 0.9 },
    spineYaw: 0,
    pelvisYaw: 0,
    spinePitchBoost: 0.14 + rush * 0.22,
    pelvisZ: rush * 0.14,
  };
}

/**
 * Gera os alvos 3D no espaço do corpo (pés, patas, mãos/armas, cauda FABRIK e pelve)
 * adaptados à ESPÉCIE (`LocomotionProfile`), ao PESO (`weightPhysics`) e ao MEIO (solo, ar, água)!
 */
export function computeIkTargets(animId: AnimationId, time: number, ctx: RigContext): IkPlan {
  const lp = ctx.locomotionProfile;
  const wf = computeWeightIkFactors(ctx);
  const hasTwoBoneLegs = supportsTwoBoneLegChain(ctx);

  // =========================================================================
  // 1. VOO REAL (animId === 'voo' OU perfis aéreos voo_alado / foguete / flutuante)
  //    NUNCA trava pés no chão! Preserva altitude, inclinação aerodinâmica, banking e peso!
  // =========================================================================
  if (animId === 'voo' || lp === 'voo_alado' || lp === 'foguete' || lp === 'flutuante') {
    const isJet = lp === 'foguete' || ctx.flightMode === 'foguete';
    const isSprint = animId === 'correr' || animId === 'investida';
    const isCruise = animId === 'caminhar' || animId === 'voo';
    const isHoverIdle = animId === 'parado' || animId === 'defesa';
    const flapFreq = (isSprint ? 5.6 : isCruise ? 4.2 : 2.8) * wf.speed;
    const flapWave = Math.sin(time * flapFreq);
    const bank = Math.sin(time * (isSprint ? 2.4 : 1.55) * wf.speed);

    const baseAlt =
      animId === 'voo'
        ? 0.44
        : isSprint
          ? 0.4
          : isCruise
            ? 0.3
            : animId === 'pular'
              ? 0.52
              : 0.18;
    const alt = Math.max(0.1, baseAlt * wf.flightLiftScale + flapWave * (isJet ? 0.035 : 0.065) * wf.flightLiftScale);
    const forwardPitch =
      isSprint ? 0.56 : animId === 'voo' ? (isJet ? 0.46 : 0.34) : isCruise ? 0.32 : isHoverIdle ? 0.1 : 0.22;
    const bankRoll = -bank * (isSprint ? 0.26 : isCruise ? 0.16 : 0.07) * (1 - wf.heavy * 0.25);

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, true)
        : null;

    // Pernas aerodinâmicas retraídas no ar (grounded: FALSE sempre!)
    const tuckY = isSprint ? 0.22 : isCruise ? 0.16 : 0.1;
    const trailZ = isSprint ? -0.26 : isCruise ? -0.18 : -0.08;
    const legFlutter = Math.sin(time * flapFreq * 0.5) * 0.04;
    const quadDragonAir = lp === 'quadrupede';

    const defaultHandL: HandIkTarget = quadDragonAir
      ? { offset: [0.06, 0.18 + legFlutter, -0.14], pole: [0.12, -0.2, -0.6], weight: 0.9, grounded: false }
      : {
          offset: [0.22 + bank * 0.03, 0.22 + flapWave * 0.05, isSprint ? -0.14 : 0.1],
          pole: [0.36, -0.15, -0.5],
          weight: 0.88,
        };
    const defaultHandR: HandIkTarget = quadDragonAir
      ? { offset: [-0.06, 0.18 - legFlutter, -0.14], pole: [-0.12, -0.2, -0.6], weight: 0.9, grounded: false }
      : {
          offset: [-0.22 + bank * 0.03, 0.22 - flapWave * 0.05, isSprint ? -0.14 : 0.1],
          pole: [-0.36, -0.15, -0.5],
          weight: 0.88,
        };

    return {
      ...(hasTwoBoneLegs
        ? {
            footL: { offset: [0.05, tuckY + legFlutter, trailZ], grounded: false, weight: 0.9, levelAnkle: 0.15 },
            footR: { offset: [-0.05, tuckY * 0.78 - legFlutter, trailZ - 0.06], grounded: false, weight: 0.9, levelAnkle: 0.15 },
          }
        : {}),
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      tailTarget: [bank * 0.22, -0.06 + flapWave * 0.09, -0.54],
      tailWeight: 0.92,
      pelvisOffset: [bank * (isSprint ? 0.09 : 0.05), alt, actionArms?.pelvisZ ?? 0],
      pelvisPitch: forwardPitch,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - bank * 0.1,
      pelvisRoll: bankRoll,
      spinePitch: (actionArms?.spinePitchBoost ?? 0.1) + (isSprint ? 0.12 : 0.04),
      spineYaw: actionArms?.spineYaw ?? bank * 0.08,
      headPitch: -forwardPitch * 0.78,
      headYaw: bank * 0.14,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: clamp(alt / 0.55, 0.25, 1),
      preserveSpeciesLowerBody: !hasTwoBoneLegs,
    };
  }

  // =========================================================================
  // 2. NADO AQUÁTICO REAL (lp === 'aquatico': tubarão hidrojato, sereia, nadador)
  //    NUNCA trava pés no chão! Inclinação hidrodinâmica horizontal, ondulação lateral e propulsão caudal!
  // =========================================================================
  if (lp === 'aquatico') {
    const isSprint = animId === 'correr' || animId === 'investida';
    const isSwim = animId === 'caminhar' || isSprint;
    const isJump = animId === 'pular';
    const swimFreq = (isSprint ? 5.8 : isSwim ? 3.8 : 2.1) * wf.speed;
    const wave = Math.sin(time * swimFreq);
    const cosW = Math.cos(time * swimFreq);
    const buoyancyY =
      (isJump ? 0.34 * Math.max(0, Math.sin(time * 3.8 * wf.speed)) + 0.1 : isSprint ? 0.16 : isSwim ? 0.14 : 0.1) *
      wf.flightLiftScale;
    const torpedoPitch = isSprint ? 0.68 : isSwim ? 0.5 : animId === 'defesa' ? 0.14 : 0.22;

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, true)
        : null;

    // Pernas em batida hidrodinâmica alternada (flutter-kick), nunca travadas no chão!
    const kickAmp = (isSprint ? 0.22 : isSwim ? 0.16 : 0.06) * wf.strideScale;
    const strokeL = Math.sin(time * swimFreq * 0.5);
    const defaultHandL: HandIkTarget = {
      offset: [0.22 + Math.max(0, strokeL) * 0.08, 0.18 + cosW * 0.05, isSprint ? -0.14 : 0.04 + strokeL * 0.16],
      pole: [0.42, -0.05, -0.45],
      weight: 0.9,
    };
    const defaultHandR: HandIkTarget = {
      offset: [-0.22 - Math.max(0, -strokeL) * 0.08, 0.18 - cosW * 0.05, isSprint ? -0.14 : 0.04 - strokeL * 0.16],
      pole: [-0.42, -0.05, -0.45],
      weight: 0.9,
    };

    return {
      ...(hasTwoBoneLegs
        ? {
            footL: { offset: [0.05, 0.14 + wave * kickAmp * 0.65, -0.22 + wave * kickAmp], grounded: false, weight: 0.92, levelAnkle: 0.1 },
            footR: { offset: [-0.05, 0.14 - wave * kickAmp * 0.65, -0.22 - wave * kickAmp], grounded: false, weight: 0.92, levelAnkle: 0.1 },
          }
        : {}),
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      tailTarget: [wave * (isSprint ? 0.44 : 0.3), -0.02 + cosW * 0.06, -0.52],
      tailWeight: 0.98,
      pelvisOffset: [wave * (isSprint ? 0.06 : 0.035), buoyancyY + Math.sin(time * 2.1 * wf.speed) * 0.03, actionArms?.pelvisZ ?? 0],
      pelvisPitch: torpedoPitch,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - wave * (isSprint ? 0.24 : 0.15),
      pelvisRoll: wave * (isSprint ? 0.18 : 0.1),
      spinePitch: (actionArms?.spinePitchBoost ?? 0.06) + (isSprint ? 0.1 : 0),
      spineYaw: (actionArms?.spineYaw ?? 0) + wave * (isSprint ? 0.28 : 0.18),
      headPitch: -torpedoPitch * 0.72,
      headYaw: -wave * 0.14,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: clamp(buoyancyY / 0.45, 0.18, 0.85),
      preserveSpeciesLowerBody: !hasTwoBoneLegs,
    };
  }

  // =========================================================================
  // 3. RODAS & MONORRODA (`rodas`) + TANQUE (`tanque`)
  //    Preserva rodas girando continuamente (`wheelSpin`) ou lagartas, aplica suspensão por peso e 2-Bone IK completo nos braços!
  // =========================================================================
  if (lp === 'rodas' || lp === 'tanque') {
    const isWheels = lp === 'rodas';
    const isRun = animId === 'correr' || animId === 'investida';
    const isWalk = animId === 'caminhar';
    const isJump = animId === 'pular';
    const carve = Math.sin(time * (isRun ? 4.4 : 2.5) * wf.speed);
    const rumble = Math.sin(time * (isRun ? 24 : 15)) * (isWheels ? 0.004 : 0.007);

    let yOff = wf.squatDrop * 0.6 + rumble;
    let air = 0;
    if (isJump) {
      const cyc = (time * 0.74 * wf.speed) % 1;
      if (cyc < 0.22) yOff -= Math.sin((cyc / 0.22) * Math.PI) * 0.11;
      else if (cyc < 0.76) {
        const s = (cyc - 0.22) / 0.54;
        air = 4 * s * (1 - s);
        yOff += air * (isWheels ? 0.42 : 0.22) * wf.jumpScale;
      } else {
        yOff -= Math.sin(((cyc - 0.76) / 0.24) * Math.PI) * 0.12 * wf.recoilScale;
      }
    }

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, false)
        : null;

    const leanPitch = isWheels ? (isRun ? 0.28 : isWalk ? 0.14 : 0.04) : isRun ? 0.1 : 0.03;
    const roll = isWheels && (isWalk || isRun) ? -carve * (isRun ? 0.22 : 0.13) : 0;

    return {
      handL:
        actionArms?.handL ??
        (isWheels && (isWalk || isRun)
          ? { offset: [0.16, 0.18 + Math.abs(carve) * 0.05, isRun ? -0.18 : 0.04 - carve * 0.18], pole: [0.32, -0.18, -0.5], weight: 0.92 }
          : { offset: [0.1, 0.18 + rumble * 2, 0.16], pole: [0.28, -0.22, -0.45], weight: 0.9 }),
      handR:
        actionArms?.handR ??
        (isWheels && (isWalk || isRun)
          ? { offset: [-0.16, 0.18 + Math.abs(carve) * 0.05, isRun ? -0.18 : 0.04 + carve * 0.18], pole: [-0.32, -0.18, -0.5], weight: 0.92 }
          : { offset: [-0.1, 0.18 - rumble * 2, 0.16], pole: [-0.28, -0.22, -0.45], weight: 0.9 }),
      tailTarget: [carve * 0.22, 0.05 + air * 0.1, -0.5],
      tailWeight: 0.88,
      pelvisOffset: [isWheels && (isWalk || isRun) ? carve * (isRun ? 0.1 : 0.06) : 0, yOff, actionArms?.pelvisZ ?? 0],
      pelvisPitch: leanPitch,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - (isWheels && (isWalk || isRun) ? carve * 0.12 : 0),
      pelvisRoll: roll,
      spinePitch: (actionArms?.spinePitchBoost ?? 0.06) + leanPitch * 0.45,
      spineYaw: (actionArms?.spineYaw ?? 0) + (isWheels && (isWalk || isRun) ? carve * 0.12 : 0),
      headPitch: -leanPitch * 0.85,
      headYaw: isWheels && (isWalk || isRun) ? -carve * 0.08 : Math.sin(time * 0.9) * 0.14,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: air,
      preserveSpeciesLowerBody: true,
    };
  }

  // =========================================================================
  // 4. ARANHA / ESCORPIÃO (`aranha`), CENTOPEIA (`centopeia`), CENTAURO (`centauro`),
  //    POLVO (`tentaculos`) e COBRA (`cobra`)
  // =========================================================================
  if (lp === 'aranha' || lp === 'centopeia' || lp === 'centauro' || lp === 'tentaculos' || lp === 'cobra') {
    const isRun = animId === 'correr' || animId === 'investida';
    const isWalk = animId === 'caminhar';
    const isJump = animId === 'pular';
    const freq = (isRun ? 1.85 : isWalk ? 1.2 : 0.7) * wf.speed;
    const phase = time * freq * Math.PI * 2;
    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, false)
        : null;

    let yOff = wf.squatDrop * (lp === 'cobra' ? 0 : 0.75);
    let air = 0;
    if (isJump) {
      const cyc = (time * 0.72 * wf.speed) % 1;
      if (cyc < 0.22) yOff -= Math.sin((cyc / 0.22) * Math.PI) * 0.12;
      else if (cyc < 0.78) {
        const s = (cyc - 0.22) / 0.56;
        air = 4 * s * (1 - s);
        yOff += air * (lp === 'centauro' ? 0.52 : 0.36) * wf.jumpScale;
      } else {
        yOff -= Math.sin(((cyc - 0.78) / 0.22) * Math.PI) * 0.11 * wf.recoilScale;
      }
    } else if (lp === 'tentaculos') {
      yOff += 0.06 + Math.sin(phase * 0.5) * 0.035 * wf.flightLiftScale;
    } else if (lp === 'centauro' && (isWalk || isRun)) {
      yOff += Math.max(0, Math.cos(phase)) * (isRun ? 0.065 : 0.025) * wf.jumpScale - 0.03;
    } else if (lp === 'aranha' && (isWalk || isRun)) {
      yOff += Math.sin(phase * 2) * 0.012 - 0.015;
    }

    const isScorpion = ctx.tailAttackKind === 'escorpiao';
    const tailStrike = animId === 'ataque_cauda' ? Math.sin(time * 7.2 * wf.speed) : 0;
    const tailTarget: Vec3 =
      animId === 'ataque_cauda' && isScorpion
        ? [0, 0.48 + Math.max(0, tailStrike) * 0.2, -0.04 + Math.max(0, tailStrike) * 0.38]
        : animId === 'ataque_cauda'
          ? [tailStrike * 0.48, 0.14 + Math.abs(tailStrike) * 0.12, -0.26 + Math.max(0, tailStrike) * 0.24]
          : isScorpion
            ? [Math.sin(phase * 0.5) * 0.08, 0.42 + Math.cos(phase) * 0.05, -0.22]
            : [Math.sin(phase * 0.6) * 0.22, 0.08 + Math.cos(phase) * 0.04, -0.48];

    const spiderGuard = lp === 'aranha' || lp === 'centopeia';
    const defaultHandL: HandIkTarget = spiderGuard
      ? { offset: [0.14, 0.26 + Math.sin(phase) * 0.04, 0.28], pole: [0.38, -0.1, -0.35], weight: 0.92 }
      : {
          offset: [0.1, 0.18 + Math.max(0, Math.sin(phase)) * 0.06, 0.14 - Math.cos(phase) * (isRun ? 0.24 : 0.14)],
          pole: [0.3, -0.2, -0.45],
          weight: 0.92,
        };
    const defaultHandR: HandIkTarget = spiderGuard
      ? { offset: [-0.14, 0.26 - Math.sin(phase) * 0.04, 0.28], pole: [-0.38, -0.1, -0.35], weight: 0.92 }
      : {
          offset: [-0.1, 0.18 + Math.max(0, -Math.sin(phase)) * 0.06, 0.14 + Math.cos(phase) * (isRun ? 0.24 : 0.14)],
          pole: [-0.3, -0.2, -0.45],
          weight: 0.92,
        };

    return {
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      tailTarget,
      tailWeight: animId === 'ataque_cauda' ? 1 : 0.9,
      pelvisOffset: [lp === 'cobra' ? Math.sin(phase * 0.5) * 0.03 : 0, yOff, actionArms?.pelvisZ ?? 0],
      // Cobra SEMPRE mantém pelvisPitch = 0 no solo (zero penetração da cauda no piso!)
      pelvisPitch: lp === 'cobra' ? 0 : lp === 'centauro' && isRun ? 0.1 + Math.sin(phase) * 0.06 : 0.04,
      pelvisYaw: actionArms?.pelvisYaw ?? (lp === 'cobra' ? Math.cos(phase * 0.5) * 0.08 : 0),
      pelvisRoll: lp === 'centauro' && isWalk ? Math.sin(phase) * 0.04 : 0,
      spinePitch: (actionArms?.spinePitchBoost ?? 0.06) + (lp === 'centauro' && isRun ? 0.14 : 0),
      spineYaw: actionArms?.spineYaw ?? (lp === 'centauro' ? -Math.cos(phase) * 0.14 : Math.sin(phase * 0.5) * 0.08),
      headPitch: -0.06,
      headYaw: Math.sin(time * 1.1) * 0.16,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: air,
      preserveSpeciesLowerBody: lp === 'cobra' || lp === 'tentaculos' || lp === 'centopeia',
    };
  }

  // =========================================================================
  // 5. ESPÉCIES TERRESTRES COM CADEIAS 2-BONE REAIS:
  //    `humanoide`, `ave`, `macaco`, `quadrupede`, `palafita`, `mola`
  //    Todas com trava no solo, geometria anatômica própria e física de peso!
  // =========================================================================
  const isQuad = lp === 'quadrupede';
  const isBird = lp === 'ave';
  const isApe = lp === 'macaco';
  const isStilt = lp === 'palafita';
  const isSpring = lp === 'mola';

  // Cadências e características anatômicas próprias por espécie moduladas pelo peso (`wf`)
  const walkFreq = (isStilt ? 0.85 : isSpring ? 1.05 : isBird ? 1.25 : isQuad ? 1.15 : isApe ? 0.92 : 0.95) * wf.speed;
  const runFreq = (isStilt ? 1.45 : isSpring ? 1.55 : isBird ? 2.05 : isQuad ? 1.75 : isApe ? 1.48 : 1.55) * wf.speed;

  // Postura base sagital por espécie (aves inclinam à frente, símios corcundas/agachados, pesados dobram mais o tronco)
  const speciesPelvisPitch = isApe ? 0.28 : isBird ? 0.18 : isQuad ? 0.03 : 0.02;
  const weightSpineLean = wf.heavy * 0.06 + wf.overload * 0.09;

  if (animId === 'parado') {
    const breath = Math.sin(time * 2.0 * wf.speed);
    const sway = Math.sin(time * 1.15 * wf.speed);
    const birdSnap = isBird ? Math.sign(Math.sin(time * 1.45)) * Math.pow(Math.abs(Math.sin(time * 1.45)), 0.38) * 0.36 : 0;
    const footSpreadX = isApe ? 0.075 : isStilt ? 0.04 : isBird ? 0.03 : 0.018;
    const footStanceY = (isApe ? 0.075 : isStilt ? 0.008 : isBird ? 0.022 : 0.028) - wf.squatDrop * 0.85;

    return {
      footL: { offset: [footSpreadX, footStanceY, isQuad ? 0.01 : isApe ? 0.04 : 0.03], grounded: true, weight: 1, levelAnkle: 1 },
      footR: { offset: [-footSpreadX, footStanceY, isQuad ? -0.01 : isApe ? -0.02 : -0.02], grounded: true, weight: 1, levelAnkle: 1 },
      handL: isQuad
        ? { offset: [0.015, 0.02 + Math.max(0, -wf.squatDrop * 0.5), 0.01], pole: [0.04, -0.35, -0.5], weight: 1, grounded: true }
        : isApe
          ? { offset: [0.06, -0.06 + breath * 0.015, 0.16], pole: [0.34, -0.15, -0.4], weight: 0.95 }
          : {
              offset: [0.07 + sway * 0.015, 0.14 + breath * 0.018, 0.17],
              pole: [0.25, -0.25, -0.45],
              weight: 0.92,
            },
      handR: isQuad
        ? { offset: [-0.015, 0.02 + Math.max(0, -wf.squatDrop * 0.5), 0.01], pole: [-0.04, -0.35, -0.5], weight: 1, grounded: true }
        : isApe
          ? { offset: [-0.06, -0.06 - breath * 0.015, 0.15], pole: [-0.34, -0.15, -0.4], weight: 0.95 }
          : {
              offset: [-0.07 + sway * 0.015, 0.14 - breath * 0.015, 0.18],
              pole: [-0.25, -0.25, -0.45],
              weight: 0.92,
            },
      tailTarget: isApe
        ? [sway * 0.24, 0.28 + Math.cos(time * 1.8) * 0.08, -0.36]
        : isBird
          ? [0, 0.16 + breath * 0.04, -0.42]
          : [Math.sin(time * 1.6) * 0.16, 0.04 + Math.cos(time * 2.1) * 0.05, -0.46],
      tailWeight: 0.88,
      pelvisOffset: [sway * (isApe ? 0.028 : 0.018), -footStanceY + breath * 0.01, 0],
      pelvisPitch: speciesPelvisPitch,
      pelvisYaw: sway * 0.04,
      pelvisRoll: -sway * (isApe ? 0.05 : 0.025),
      spinePitch: breath * 0.025 + weightSpineLean + (isApe ? 0.14 : isBird ? 0.08 : 0),
      spineYaw: -sway * 0.03,
      headPitch: -(speciesPelvisPitch + weightSpineLean) * 0.72 - breath * 0.02,
      headYaw: isBird ? birdSnap : Math.sin(time * 0.85) * 0.22,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
      knuckleWalk: isApe,
    };
  }

  if (animId === 'caminhar') {
    const cycL = (time * walkFreq) % 1;
    const cycR = (time * walkFreq + 0.5) % 1;
    const baseStride = isStilt ? 0.21 : isSpring ? 0.22 : isQuad ? 0.24 : isBird ? 0.26 : isApe ? 0.23 : 0.27;
    const baseStepH = isStilt ? 0.15 : isSpring ? 0.2 : isQuad ? 0.12 : isBird ? 0.17 : isApe ? 0.11 : 0.14;
    const strideZ = baseStride * wf.strideScale;
    const stepH = baseStepH * wf.stepHeightScale;
    const duty = clamp((isStilt ? 0.62 : isSpring ? 0.46 : isBird ? 0.54 : 0.58) + wf.dutyBoost, 0.36, 0.8);
    const latX = isApe ? 0.075 : isStilt ? 0.042 : isBird ? 0.032 : 0.016;

    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, latX);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, -latX);
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    // Quadrúpede: trote diagonal (pata dianteira oposta à traseira); Símio: knuckle-walk alternado tocando o solo!
    const qForeL = evaluateFootLockCycle(cycR, duty, strideZ * 0.94, stepH * 0.92, isApe ? 0.07 : 0.015);
    const qForeR = evaluateFootLockCycle(cycL, duty, strideZ * 0.94, stepH * 0.92, isApe ? -0.07 : -0.015);

    const phaseRad = time * walkFreq * Math.PI * 2;
    const hipSwayX = Math.sin(phaseRad) * (isApe ? 0.052 : isStilt ? 0.048 : isBird ? 0.038 : 0.028);
    const springBounce = isSpring ? Math.max(0, Math.cos(phaseRad * 2)) * 0.075 * wf.jumpScale : 0;
    const doubleBobY = -Math.abs(Math.sin(phaseRad)) * (isStilt ? 0.02 : 0.032) - (isApe ? 0.07 : 0.03) + wf.squatDrop + springBounce;
    // Cabeça de ave avança/recua estabilizada a cada passo (head-bobbing aviário real!)
    const birdHeadBob = isBird ? Math.sin(phaseRad * 2) * 0.14 : 0;

    return {
      footL: fL,
      footR: fR,
      handL: isQuad
        ? { offset: qForeL.offset, pole: [0.05, -0.3, -0.55], weight: 1, grounded: qForeL.grounded }
        : isApe
          ? { offset: [0.06, -0.08 + qForeL.offset[1] * 1.1, 0.16 + qForeL.offset[2]], pole: [0.36, -0.15, -0.45], weight: 0.98, grounded: qForeL.grounded }
          : {
              offset: [
                isStilt ? 0.16 + Math.sin(phaseRad) * 0.03 : 0.08,
                isStilt ? 0.22 : 0.14 + Math.max(0, Math.sin(phaseRad)) * 0.06,
                0.1 - Math.cos(phaseRad) * 0.2 * wf.strideScale,
              ],
              pole: [0.28, -0.2, -0.5],
              weight: 0.9,
            },
      handR: isQuad
        ? { offset: qForeR.offset, pole: [-0.05, -0.3, -0.55], weight: 1, grounded: qForeR.grounded }
        : isApe
          ? { offset: [-0.06, -0.08 + qForeR.offset[1] * 1.1, 0.16 + qForeR.offset[2]], pole: [-0.36, -0.15, -0.45], weight: 0.98, grounded: qForeR.grounded }
          : {
              offset: [
                isStilt ? -0.16 + Math.sin(phaseRad) * 0.03 : -0.08,
                isStilt ? 0.22 : 0.14 + Math.max(0, -Math.sin(phaseRad)) * 0.06,
                0.1 + Math.cos(phaseRad) * 0.2 * wf.strideScale,
              ],
              pole: [-0.28, -0.2, -0.5],
              weight: 0.9,
            },
      tailTarget: isApe
        ? [Math.sin(phaseRad) * 0.24, 0.28 + Math.cos(phaseRad * 2) * 0.06, -0.38]
        : isBird
          ? [Math.sin(phaseRad) * 0.1, 0.16 - Math.abs(Math.sin(phaseRad)) * 0.08, -0.46]
          : [Math.sin(phaseRad) * 0.2, 0.06 + Math.cos(phaseRad * 2) * 0.04, -0.48],
      tailWeight: 0.9,
      pelvisOffset: [hipSwayX, doubleBobY, isBird ? Math.sin(phaseRad * 2) * 0.025 : 0],
      pelvisPitch: speciesPelvisPitch + (isApe ? 0.1 : isBird ? 0.06 : 0.03),
      pelvisYaw: Math.cos(phaseRad) * (isApe ? 0.14 : 0.1),
      pelvisRoll: -hipSwayX * (isApe ? 1.3 : 0.85),
      spinePitch: (isQuad ? 0.02 : isApe ? 0.16 : isBird ? 0.1 : 0.08) + weightSpineLean + Math.abs(Math.sin(phaseRad)) * 0.03,
      spineYaw: -Math.cos(phaseRad) * 0.14,
      headPitch: -(speciesPelvisPitch + weightSpineLean) * 0.7 + birdHeadBob,
      headYaw: Math.cos(phaseRad) * 0.05,
      stepPulseL,
      stepPulseR,
      airHeight: isSpring ? clamp(springBounce / 0.12, 0, 0.45) : 0,
      knuckleWalk: isApe,
    };
  }

  if (animId === 'correr') {
    if (isStilt || isSpring) {
      // Pogobol / Molas IK: compressão elástica proporcional ao peso e salto sincronizado!
      const cyc = (time * runFreq) % 1;
      const airPhase = cyc > 0.36 ? Math.sin(((cyc - 0.36) / 0.64) * Math.PI) : 0;
      const compress = cyc <= 0.36 ? Math.sin((cyc / 0.36) * Math.PI) : 0;
      const hopY = airPhase * (isSpring ? 0.42 : 0.32) * wf.jumpScale;
      const footLift = Math.max(0, hopY * (isSpring ? 0.42 : 0.32));
      const stride = Math.sin(cyc * Math.PI * 2) * 0.1 * wf.strideScale;
      const compDepth = (0.11 + wf.heavy * 0.05) * compress;
      return {
        footL: { offset: [0.05, footLift, stride], grounded: airPhase < 0.08, weight: 1, levelAnkle: 1 },
        footR: { offset: [-0.05, footLift, -stride], grounded: airPhase < 0.08, weight: 1, levelAnkle: 1 },
        handL: { offset: [0.22, 0.26 + airPhase * 0.16, 0.12], pole: [0.35, -0.2, -0.4], weight: 0.92 },
        handR: { offset: [-0.22, 0.26 + airPhase * 0.16, 0.12], pole: [-0.35, -0.2, -0.4], weight: 0.92 },
        tailTarget: [0, -0.08 + airPhase * 0.24, -0.46],
        tailWeight: 0.9,
        pelvisOffset: [0, hopY - compDepth + wf.squatDrop * 0.4, 0],
        pelvisPitch: 0.06 + compress * 0.1 - airPhase * 0.06,
        pelvisYaw: 0,
        pelvisRoll: 0,
        spinePitch: 0.12 + compress * 0.14 - airPhase * 0.08 + weightSpineLean,
        spineYaw: 0,
        headPitch: -0.08,
        headYaw: 0,
        stepPulseL: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        stepPulseR: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        airHeight: clamp(hopY / 0.38, 0, 1),
      };
    }

    const cycL = (time * runFreq) % 1;
    const cycR = (time * runFreq + (isQuad ? 0.18 : isApe ? 0.22 : 0.5)) % 1;
    const strideZ = (isQuad ? 0.34 : isBird ? 0.36 : isApe ? 0.32 : 0.38) * wf.strideScale;
    const stepH = (isQuad ? 0.2 : isBird ? 0.23 : isApe ? 0.18 : 0.24) * wf.stepHeightScale;
    const duty = clamp(0.4 + wf.dutyBoost * 0.75, 0.3, 0.62);
    const latX = isApe ? 0.08 : isBird ? 0.032 : 0.016;

    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, latX);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, -latX);
    const qForeL = evaluateFootLockCycle((time * runFreq + 0.5) % 1, duty, strideZ * 0.94, stepH * 0.95, isApe ? 0.08 : 0.015);
    const qForeR = evaluateFootLockCycle((time * runFreq + (isQuad ? 0.68 : 0.72)) % 1, duty, strideZ * 0.94, stepH * 0.95, isApe ? -0.08 : -0.015);

    const phaseRad = time * runFreq * Math.PI * 2;
    const airBounce = Math.max(0, Math.cos(phaseRad * (isQuad || isApe ? 1 : 2))) * 0.068 * wf.jumpScale;
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    return {
      footL: fL,
      footR: fR,
      handL: isQuad
        ? { offset: qForeL.offset, pole: [0.05, -0.25, -0.6], weight: 1, grounded: qForeL.grounded }
        : isApe
          ? { offset: [0.08, -0.06 + qForeL.offset[1] * 1.15, 0.22 + qForeL.offset[2]], pole: [0.38, -0.1, -0.45], weight: 1, grounded: qForeL.grounded }
          : {
              offset: [0.09, 0.22 + Math.max(0, Math.sin(phaseRad)) * 0.1, 0.18 - Math.cos(phaseRad) * 0.28 * wf.strideScale],
              pole: [0.3, -0.18, -0.55],
              weight: 0.95,
            },
      handR: isQuad
        ? { offset: qForeR.offset, pole: [-0.05, -0.25, -0.6], weight: 1, grounded: qForeR.grounded }
        : isApe
          ? { offset: [-0.08, -0.06 + qForeR.offset[1] * 1.15, 0.22 + qForeR.offset[2]], pole: [-0.38, -0.1, -0.45], weight: 1, grounded: qForeR.grounded }
          : {
              offset: [-0.09, 0.22 + Math.max(0, -Math.sin(phaseRad)) * 0.1, 0.18 + Math.cos(phaseRad) * 0.28 * wf.strideScale],
              pole: [-0.3, -0.18, -0.55],
              weight: 0.95,
            },
      tailTarget: isApe
        ? [Math.sin(phaseRad) * 0.18, 0.3 + airBounce * 0.8, -0.4]
        : [Math.sin(phaseRad) * 0.14, 0.12 + airBounce * 0.8, -0.52],
      tailWeight: 0.92,
      pelvisOffset: [Math.sin(phaseRad) * (isApe ? 0.04 : 0.025), airBounce - (isApe ? 0.09 : 0.055) + wf.squatDrop, 0],
      pelvisPitch: speciesPelvisPitch + (isBird ? 0.18 : isApe ? 0.16 : isQuad ? Math.sin(phaseRad) * 0.08 : 0.08),
      pelvisYaw: Math.cos(phaseRad) * 0.14,
      pelvisRoll: -Math.sin(phaseRad) * 0.06,
      spinePitch: (isQuad ? 0.05 + Math.sin(phaseRad) * 0.08 : isBird ? 0.2 : isApe ? 0.24 : 0.22) + weightSpineLean,
      spineYaw: -Math.cos(phaseRad) * 0.22,
      headPitch: -(speciesPelvisPitch + 0.18) * 0.72,
      headYaw: Math.cos(phaseRad) * 0.06,
      stepPulseL,
      stepPulseR,
      airHeight: clamp(airBounce / 0.12, 0, 0.55),
      knuckleWalk: isApe,
    };
  }

  if (animId === 'pular') {
    const cyc = (time * 0.72 * wf.speed) % 1;
    let pelvisY = wf.squatDrop * 0.4;
    let tuck = 0;
    let air = 0;
    if (cyc < 0.22) {
      const s = Math.sin((cyc / 0.22) * Math.PI);
      pelvisY -= (0.16 + wf.heavy * 0.05) * s;
    } else if (cyc < 0.78) {
      const s = (cyc - 0.22) / 0.56;
      const parabola = 4 * s * (1 - s);
      pelvisY += parabola * (isSpring ? 0.72 : 0.56) * wf.jumpScale;
      tuck = parabola * (isStilt ? 0.05 : isBird ? 0.28 : 0.24);
      air = parabola;
    } else {
      const s = Math.sin(((cyc - 0.78) / 0.22) * Math.PI);
      pelvisY -= (0.14 + wf.heavy * 0.06 + wf.overload * 0.05) * s;
    }
    const grounded = air < 0.06;
    return {
      footL: {
        offset: [isApe ? 0.07 : 0.04, grounded ? 0 : tuck, grounded ? 0.04 : -0.1 * air],
        grounded,
        weight: 1,
        levelAnkle: grounded ? 1 : 0.3,
      },
      footR: {
        offset: [isApe ? -0.07 : -0.04, grounded ? 0 : tuck * 0.85, grounded ? -0.03 : 0.08 * air],
        grounded,
        weight: 1,
        levelAnkle: grounded ? 1 : 0.3,
      },
      handL: isQuad
        ? { offset: [0.02, grounded ? 0 : tuck * 0.7, grounded ? 0.02 : 0.14 * air], pole: [0.05, -0.3, -0.55], weight: 1, grounded }
        : { offset: [0.16, 0.28 + air * 0.28, 0.18 + air * 0.1], pole: [0.32, -0.1, -0.45], weight: 0.95 },
      handR: isQuad
        ? { offset: [-0.02, grounded ? 0 : tuck * 0.7, grounded ? 0.02 : 0.14 * air], pole: [-0.05, -0.3, -0.55], weight: 1, grounded }
        : { offset: [-0.16, 0.28 + air * 0.28, 0.18 + air * 0.1], pole: [-0.32, -0.1, -0.45], weight: 0.95 },
      tailTarget: [0, -0.12 * air + (grounded ? 0.08 : 0), -0.48],
      tailWeight: 0.9,
      pelvisOffset: [0, pelvisY, 0],
      pelvisPitch: speciesPelvisPitch * (grounded ? 1 : 0.45),
      pelvisYaw: 0,
      pelvisRoll: 0,
      spinePitch: (grounded ? 0.14 : -0.06 * air) + weightSpineLean,
      spineYaw: 0,
      headPitch: grounded ? -0.08 : 0.06 * air,
      headYaw: 0,
      stepPulseL: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      stepPulseR: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      airHeight: air,
    };
  }

  // Ações de combate / disparo / ataque de cauda / defesa / investida para perfis 2-Bone terrestres
  const actionArms = buildActionArmsIk(animId, time, ctx, wf, false);
  const isScorpion = ctx.tailAttackKind === 'escorpiao';
  const tailStrike = Math.sin(time * 7.2 * wf.speed);
  const stanceDepth = (animId === 'defesa' ? 0.085 : 0.055) - wf.squatDrop;
  const footLat = isApe ? 0.085 : 0.06;

  return {
    footL: { offset: [footLat, 0.04, 0.16], grounded: true, weight: 1, levelAnkle: 1 },
    footR: { offset: [-footLat, 0.04, -0.16], grounded: true, weight: 1, levelAnkle: 1 },
    handL: actionArms.handL,
    handR: actionArms.handR,
    tailTarget:
      animId === 'ataque_cauda'
        ? isScorpion
          ? [0, 0.46 + Math.max(0, tailStrike) * 0.18, -0.06 + Math.max(0, tailStrike) * 0.34]
          : [tailStrike * 0.48, 0.12 + Math.abs(tailStrike) * 0.12, -0.26 + Math.max(0, tailStrike) * 0.22]
        : [0, 0.08, -0.48],
    tailWeight: animId === 'ataque_cauda' ? 1 : 0.88,
    pelvisOffset: [0, -stanceDepth, actionArms.pelvisZ],
    pelvisPitch: speciesPelvisPitch,
    pelvisYaw: actionArms.pelvisYaw,
    pelvisRoll: 0,
    spinePitch: actionArms.spinePitchBoost + weightSpineLean,
    spineYaw: actionArms.spineYaw,
    headPitch: -(speciesPelvisPitch + actionArms.spinePitchBoost * 0.45),
    headYaw: -actionArms.spineYaw * 0.35,
    stepPulseL: 0,
    stepPulseR: 0,
    airHeight: 0,
  };
}

/**
 * Executa um frame completo de animação usando o motor escolhido:
 * - `'fk'`: Legado (FK) — 100% idêntico ao pipeline procedural original (incluindo rodas giratórias e peso).
 * - `'ik'`: Cinemática Inversa (IK) por ESPÉCIE e PESO — resolve pernas pareadas 2-Bone (com repouso 3D exato),
 *   8 patas aracnídeas, 4 patas equinas de centauro, voo/nado aéreos sem trava no solo, rodas giratórias vivas,
 *   braços/armas/asas/patas 2-Bone e cauda FABRIK de 5 vértebras!
 */
export function evaluateAndApplyAnimation(
  engine: AnimationEngine,
  animId: AnimationId,
  time: number,
  dt: number,
  rig: CharacterRig,
  ikState: IkRuntimeState,
): RigPose {
  // Base FK fornece pulsos exatos de disparo/golpe/jato/capa + movimentos secundários (dedos, asas, rodas, centopeia/cobra/polvo)
  const basePose = evaluateAnimationPose(animId, time, rig.context);
  applyPoseToRig(rig, basePose);

  if (engine === 'fk') {
    ikState.lastTelemetry = {
      engine: 'fk',
      activeChains: 0,
      footLockedL: false,
      footLockedR: false,
      pelvisDropY: 0,
      solverErrorMm: 0,
    };
    ikState.lastMarkers = {};
    ikState.initialized = false;
    return basePose;
  }

  // Modo Cinemática Inversa (IK) — consciente da espécie, meio (solo/ar/água) e peso!
  const ctx = rig.context;
  const lp = ctx.locomotionProfile;
  const wf = computeWeightIkFactors(ctx);
  const plan = computeIkTargets(animId, time, ctx);
  const isReverseKnee = rig.legL?.locomotion === 'ave_reversa';
  const isQuad = lp === 'quadrupede';
  const isCentipede = Boolean(rig.torso.segments && rig.torso.segments.length > 0);
  const isAirOrSwim = animId === 'voo' || isAerialOrAquaticProfile(lp);
  const hasTwoBoneLegs = supportsTwoBoneLegChain(ctx);

  let activeChains = 0;
  let totalErr = 0;
  let pelvisDrop = 0;

  // 1. Pelvis Height Solver: ATIVO APENAS quando pelo menos um pé está apoiado no solo (NUNCA em voo ou nado!)
  const anyFootGrounded = Boolean(plan.footL?.grounded || plan.footR?.grounded);
  if (!isAirOrSwim && anyFootGrounded && plan.footL && plan.footR && rig.legL && rig.legR && hasTwoBoneLegs) {
    const reachL = len3([rig.legL.shin.position.x, rig.legL.shin.position.y, rig.legL.shin.position.z]) +
      len3([rig.legL.foot.position.x, rig.legL.foot.position.y, rig.legL.foot.position.z]);
    const reachR = len3([rig.legR.shin.position.x, rig.legR.shin.position.y, rig.legR.shin.position.z]) +
      len3([rig.legR.foot.position.x, rig.legR.foot.position.y, rig.legR.foot.position.z]);
    const rawDrop = solvePelvisDropForFeet(
      [0, reachL, 0],
      [0, reachR, 0],
      [plan.footL.offset[0], plan.footL.offset[1], plan.footL.offset[2]],
      [plan.footR.offset[0], plan.footR.offset[1], plan.footR.offset[2]],
      reachL,
      reachR,
    );
    const blend = 1 - Math.exp(-18 * clamp(dt, 0.001, 0.05));
    ikState.smoothedPelvisDrop = ikState.initialized
      ? ikState.smoothedPelvisDrop + (rawDrop - ikState.smoothedPelvisDrop) * blend
      : rawDrop;
    pelvisDrop = ikState.smoothedPelvisDrop;
  } else {
    ikState.smoothedPelvisDrop = 0;
    pelvisDrop = 0;
  }
  ikState.initialized = true;

  // 2. Aplica tronco, pelve e cabeça resolvidos para a espécie (preservando onda segmentada da centopeia!)
  if (!isCentipede) {
    rig.pelvisAnchor.position.set(
      rig.basePelvisPos.x + plan.pelvisOffset[0],
      rig.basePelvisPos.y + plan.pelvisOffset[1] + pelvisDrop,
      rig.basePelvisPos.z + plan.pelvisOffset[2],
    );
    rig.pelvisAnchor.rotation.set(plan.pelvisPitch, plan.pelvisYaw, plan.pelvisRoll);
    rig.torso.spine.rotation.set(plan.spinePitch * 0.55, plan.spineYaw * 0.55, 0);
    rig.torso.chest.rotation.set(plan.spinePitch * 0.45, plan.spineYaw * 0.45, 0);
    rig.chestAnchor.rotation.set(plan.spinePitch, plan.spineYaw, 0);
    rig.headAnchor.rotation.set(plan.headPitch, plan.headYaw, 0);
  }

  rig.root.updateMatrixWorld(true);

  const markers: { footL?: Vec3; footR?: Vec3; handL?: Vec3; handR?: Vec3; tailTip?: Vec3 } = {};
  let footLockedL = false;
  let footLockedR = false;

  // 3. Solucionador IK de pernas específico por arquitetura locomotora!
  if (lp === 'aranha') {
    const spiderRes = applySpiderMultiLegIk(rig.legL, rig.legR, animId, time, wf);
    activeChains += spiderRes.chains;
    footLockedL = spiderRes.lockedL;
    footLockedR = spiderRes.lockedR;
  } else if (lp === 'centauro') {
    const centRes = applyCentaurEquineIk(rig.legL, rig.legR, animId, time, wf, plan.pelvisOffset[1] + pelvisDrop);
    activeChains += centRes.chains;
    totalErr += centRes.err;
    footLockedL = centRes.lockedL;
    footLockedR = centRes.lockedR;
  } else if (ctx.locomotion === 'rodas' || ctx.locomotion === 'monoroda') {
    // Rodas/monorroda: mantém o giro vivo das rodas (`wheelSpin`) intacto e aplica suspensão responsiva por peso!
    const suspSquat = clamp(-plan.pelvisOffset[1] * 1.4, -0.2, 0.35);
    if (rig.legL) {
      rig.legL.hip.rotation.x = clamp(-suspSquat * 0.65, -0.35, 0.35);
      rig.legL.shin.rotation.x = clamp(suspSquat * 0.9, -0.25, 0.55);
      rig.legL.foot.rotation.set(basePose.legL.wheelSpin ?? 0, 0, 0);
      activeChains += 1;
      footLockedL = plan.airHeight < 0.08;
    }
    if (rig.legR) {
      rig.legR.hip.rotation.x = clamp(-suspSquat * 0.65, -0.35, 0.35);
      rig.legR.shin.rotation.x = clamp(suspSquat * 0.9, -0.25, 0.55);
      rig.legR.foot.rotation.set(basePose.legR.wheelSpin ?? 0, 0, 0);
      activeChains += 1;
      footLockedR = plan.airHeight < 0.08;
    }
  } else if (!plan.preserveSpeciesLowerBody && hasTwoBoneLegs) {
    const footLCompY = plan.footL?.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
    const footRCompY = plan.footR?.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;

    if (plan.footL && rig.legL) {
      const resL = applyTwoBoneIkToLeg(
        rig.legL,
        [plan.footL.offset[0], plan.footL.grounded ? Math.max(0, plan.footL.offset[1] + footLCompY) : plan.footL.offset[1], plan.footL.offset[2]],
        plan.footL.grounded,
        plan.footL.levelAnkle,
        isReverseKnee,
        plan.footL.weight,
        plan.pelvisPitch,
      );
      activeChains += 1;
      totalErr += resL.error;
      markers.footL = resL.worldTarget;
      footLockedL = plan.footL.grounded;
    }

    if (plan.footR && rig.legR) {
      const resR = applyTwoBoneIkToLeg(
        rig.legR,
        [plan.footR.offset[0], plan.footR.grounded ? Math.max(0, plan.footR.offset[1] + footRCompY) : plan.footR.offset[1], plan.footR.offset[2]],
        plan.footR.grounded,
        plan.footR.levelAnkle,
        isReverseKnee,
        plan.footR.weight,
        plan.pelvisPitch,
      );
      activeChains += 1;
      totalErr += resR.error;
      markers.footR = resR.worldTarget;
      footLockedR = plan.footR.grounded;
    }
  }

  // 4. Braços / Asas-braço / Patas dianteiras / Knuckle-walk IK
  const chestPitchTotal = plan.pelvisPitch + plan.spinePitch;
  if (rig.armL) {
    if (rig.armL.armMode === 'asa') {
      const resW = applyWingArmIk(rig.armL, animId, time, wf, isAirOrSwim);
      activeChains += 1;
      markers.handL = resW.worldTarget;
    } else if (plan.handL) {
      const pawCompY = isQuad && plan.handL.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
      const resAL = applyTwoBoneIkToArm(
        rig.armL,
        [plan.handL.offset[0], plan.handL.offset[1] + pawCompY, plan.handL.offset[2]],
        plan.handL.pole,
        plan.handL.weight,
        isQuad && rig.armL.armMode === 'pata' && !isAirOrSwim,
        chestPitchTotal,
        Boolean(plan.knuckleWalk && plan.handL.grounded),
      );
      activeChains += 1;
      totalErr += resAL.error;
      markers.handL = resAL.worldTarget;
    }
  }

  if (rig.armR) {
    if (rig.armR.armMode === 'asa') {
      const resW = applyWingArmIk(rig.armR, animId, time, wf, isAirOrSwim);
      activeChains += 1;
      markers.handR = resW.worldTarget;
    } else if (plan.handR) {
      const pawCompY = isQuad && plan.handR.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
      const resAR = applyTwoBoneIkToArm(
        rig.armR,
        [plan.handR.offset[0], plan.handR.offset[1] + pawCompY, plan.handR.offset[2]],
        plan.handR.pole,
        plan.handR.weight,
        isQuad && rig.armR.armMode === 'pata' && !isAirOrSwim,
        chestPitchTotal,
        Boolean(plan.knuckleWalk && plan.handR.grounded),
      );
      activeChains += 1;
      totalErr += resAR.error;
      markers.handR = resAR.worldTarget;
    }
  }

  // 5. FABRIK Multi-Bone IK na cauda articulada (5 vértebras)
  if (plan.tailTarget && rig.tail) {
    const resT = applyFabrikToTail(rig, plan.tailTarget, plan.tailWeight);
    if (resT) {
      activeChains += 1;
      totalErr += resT.error;
      markers.tailTip = resT.worldTarget;
    }
  }

  ikState.lastMarkers = markers;
  ikState.lastTelemetry = {
    engine: 'ik',
    activeChains,
    footLockedL,
    footLockedR,
    pelvisDropY: Number(pelvisDrop.toFixed(4)),
    solverErrorMm: Number(((totalErr / Math.max(1, activeChains)) * 1000).toFixed(2)),
  };

  return {
    ...basePose,
    stepPulseL: plan.stepPulseL > 0 ? plan.stepPulseL : basePose.stepPulseL,
    stepPulseR: plan.stepPulseR > 0 ? plan.stepPulseR : basePose.stepPulseR,
    airHeight: plan.airHeight,
  };
}
