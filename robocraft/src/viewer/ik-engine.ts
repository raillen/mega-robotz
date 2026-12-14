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

/** Converte um vetor unitário de membro (repouso em (0, -1, 0)) em ângulos Euler exatos (rx, rz) sem torção lateral. */
function upperLimbEulerFromDir(dir: Vec3): { rx: number; rz: number } {
  const u = norm3(dir, [0, -1, 0]);
  const rz = Math.asin(clamp(u[0], -0.92, 0.92));
  const rx = Math.atan2(-u[2], -u[1]);
  return { rx, rz };
}

/** Aplica a solução analítica 2-Bone IK diretamente a uma perna pareada (quadril -> joelho -> tornozelo). */
function applyTwoBoneIkToLeg(
  bones: LegRigBones,
  targetOffsetFromRestFoot: Vec3,
  grounded: boolean,
  levelAnkle: number,
  isReverseKnee: boolean,
  weight: number,
): { error: number; worldTarget: Vec3 } {
  const l1 = Math.max(0.08, Math.abs(bones.shin.position.y));
  const l2 = Math.max(0.08, Math.abs(bones.foot.position.y));
  const restFootY = -(l1 + l2);

  // Alvo no espaço local do quadril (hip.parent): pé em repouso está em (0, -(l1+l2), 0)
  const localTarget: Vec3 = [
    targetOffsetFromRestFoot[0],
    restFootY + targetOffsetFromRestFoot[1],
    targetOffsetFromRestFoot[2],
  ];

  // Polo do joelho: +Z para bípede/quadrúpede/palafita, -Z para joelho reverso de ave!
  const poleZ = isReverseKnee ? -0.55 : 0.55;
  const localPole: Vec3 = [bones.sideSign * 0.08, restFootY * 0.5, poleZ];

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, localPole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: hipRx, rz: hipRz } = upperLimbEulerFromDir(u);
  const interior = Math.acos(clamp(dot3(u, v), -1, 1));
  const kneeAngle = isReverseKnee ? -interior : interior;
  const ankleAngle = -(hipRx + kneeAngle) * levelAnkle + (grounded ? 0 : 0.14);

  const w = clamp(weight, 0, 1);
  bones.hip.rotation.x = bones.hip.rotation.x * (1 - w) + hipRx * w;
  bones.hip.rotation.z = bones.hip.rotation.z * (1 - w) + hipRz * w;
  bones.shin.rotation.x = bones.shin.rotation.x * (1 - w) + kneeAngle * w;
  bones.foot.rotation.x = bones.foot.rotation.x * (1 - w) + clamp(ankleAngle, -0.75, 0.75) * w;
  bones.toes.rotation.x = grounded ? 0 : -0.18 * w;

  const worldPt = new THREE.Vector3(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.hip.parent) {
    bones.hip.parent.localToWorld(worldPt);
  }
  return { error: sol.error, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
}

/** Aplica a solução analítica 2-Bone IK diretamente a um braço (ombro -> cotovelo -> punho). */
function applyTwoBoneIkToArm(
  bones: ArmRigBones,
  targetOffsetFromRestHand: Vec3,
  pole: Vec3,
  weight: number,
  isQuadPaw = false,
  chestPitchSum = 0,
): { error: number; worldTarget: Vec3 } {
  const l1 = Math.max(0.08, Math.abs(bones.forearm.position.y));
  const l2 = Math.max(0.08, Math.abs(bones.hand.position.y));
  const restHandY = -(l1 + l2);

  const localTarget: Vec3 = [
    targetOffsetFromRestHand[0],
    restHandY + targetOffsetFromRestHand[1],
    targetOffsetFromRestHand[2],
  ];

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, pole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: shRx, rz: shRz } = upperLimbEulerFromDir(u);
  const interior = Math.acos(clamp(dot3(u, v), -1, 1));
  // Cotovelo do braço dobra negativo (-interior -> antebraço para +Z)
  const elbowAngle = -interior;

  const w = clamp(weight, 0, 1);
  bones.shoulder.rotation.x = bones.shoulder.rotation.x * (1 - w) + shRx * w;
  bones.shoulder.rotation.z = bones.shoulder.rotation.z * (1 - w) + shRz * w;
  bones.forearm.rotation.x = bones.forearm.rotation.x * (1 - w) + elbowAngle * w;

  if (isQuadPaw) {
    // Mantém a pata dianteira quadrúpede 100% plana no solo durante o apoio (sem torção lateral)
    const flatWrist = -(chestPitchSum + bones.shoulder.rotation.x + bones.forearm.rotation.x);
    bones.hand.rotation.set(clamp(flatWrist, -0.85, 0.85), 0, 0);
    bones.thumb.rotation.set(0, 0, 0);
    bones.index.rotation.set(0, 0, 0);
    bones.middle.rotation.set(0, 0, 0);
    bones.ring.rotation.set(0, 0, 0);
    bones.pinky.rotation.set(0, 0, 0);
  }

  const worldPt = new THREE.Vector3(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.shoulder.parent) {
    bones.shoulder.parent.localToWorld(worldPt);
  }
  return { error: sol.error, worldTarget: [worldPt.x, worldPt.y, worldPt.z] };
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

function supportsTwoBoneLegs(profile: LocomotionProfile): boolean {
  return (
    profile === 'humanoide' ||
    profile === 'ave' ||
    profile === 'macaco' ||
    profile === 'quadrupede' ||
    profile === 'palafita' ||
    profile === 'mola' ||
    profile === 'voo_alado' ||
    profile === 'aquatico'
  );
}

interface IkPlan {
  readonly footL?: FootIkTarget;
  readonly footR?: FootIkTarget;
  readonly handL?: HandIkTarget;
  readonly handR?: HandIkTarget;
  readonly tailTarget?: Vec3;
  readonly tailWeight: number;
  readonly pelvisOffset: Vec3;
  readonly pelvisYaw: number;
  readonly spinePitch: number;
  readonly spineYaw: number;
  readonly headPitch: number;
  readonly headYaw: number;
  readonly stepPulseL: number;
  readonly stepPulseR: number;
  readonly airHeight: number;
}

/**
 * Gera os alvos 3D no espaço do corpo (pés travados no chão, mãos/armas, cauda FABRIK e pelve)
 * para qualquer `AnimationId` e `RigContext` no motor IK.
 */
export function computeIkTargets(animId: AnimationId, time: number, ctx: RigContext): IkPlan {
  const lp = ctx.locomotionProfile;
  const spd = ctx.weightPhysics?.animSpeedMultiplier ?? 1;
  const jmp = ctx.weightPhysics?.jumpHeightMultiplier ?? 1;
  const isQuad = lp === 'quadrupede';
  const isStilt = lp === 'palafita';
  const isBird = lp === 'ave';
  const hasLegs = supportsTwoBoneLegs(lp);

  // Frequências e amplitudes calibradas por perfil para IK orgânico e responsivo
  const walkFreq = (isStilt ? 0.85 : isQuad ? 1.15 : 0.95) * spd;
  const runFreq = (isStilt ? 1.45 : isQuad ? 1.75 : 1.55) * spd;

  if (animId === 'parado') {
    const breath = Math.sin(time * 2.0);
    const sway = Math.sin(time * 1.1);
    const footSpreadX = isStilt ? 0.035 : 0.015;
    const footStanceY = isStilt ? 0.008 : 0.028; // ligeira flexão natural dos joelhos em IK!
    return {
      ...(hasLegs
        ? {
            footL: { offset: [footSpreadX, footStanceY, isQuad ? 0.01 : 0.03], grounded: true, weight: 1, levelAnkle: 1 },
            footR: { offset: [-footSpreadX, footStanceY, isQuad ? -0.01 : -0.02], grounded: true, weight: 1, levelAnkle: 1 },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.015, 0.022, 0.01], pole: [0.04, -0.35, -0.5], weight: 1, grounded: true }
        : {
            offset: [0.07 + sway * 0.015, 0.14 + breath * 0.018, 0.17],
            pole: [0.25, -0.25, -0.45],
            weight: 0.92,
          },
      handR: isQuad
        ? { offset: [-0.015, 0.022, 0.01], pole: [-0.04, -0.35, -0.5], weight: 1, grounded: true }
        : {
            offset: [-0.07 + sway * 0.015, 0.14 - breath * 0.015, 0.18],
            pole: [-0.25, -0.25, -0.45],
            weight: 0.92,
          },
      tailTarget: [Math.sin(time * 1.6) * 0.16, 0.04 + Math.cos(time * 2.1) * 0.05, -0.46],
      tailWeight: 0.85,
      pelvisOffset: [sway * 0.018, -footStanceY + breath * 0.01, 0],
      pelvisYaw: sway * 0.04,
      spinePitch: breath * 0.025 + (isBird ? 0.08 : 0),
      spineYaw: -sway * 0.03,
      headPitch: -breath * 0.02,
      headYaw: Math.sin(time * 0.85) * 0.22,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
    };
  }

  if (animId === 'caminhar') {
    const cycL = (time * walkFreq) % 1;
    const cycR = (time * walkFreq + 0.5) % 1;
    const strideZ = isStilt ? 0.21 : isQuad ? 0.24 : isBird ? 0.25 : 0.27;
    const stepH = isStilt ? 0.15 : isQuad ? 0.12 : 0.14;
    const duty = isStilt ? 0.62 : 0.58;
    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, isStilt ? 0.04 : 0.015);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, isStilt ? -0.04 : -0.015);

    // Pulso de passo quando o pé acabou de plantar (início do stance)
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    // Pata dianteira em trote diagonal (oposta à traseira do mesmo lado)
    const qForeL = evaluateFootLockCycle(cycR, 0.58, 0.23, 0.11, 0.015);
    const qForeR = evaluateFootLockCycle(cycL, 0.58, 0.23, 0.11, -0.015);

    const phaseRad = time * walkFreq * Math.PI * 2;
    const hipSwayX = Math.sin(phaseRad) * (isStilt ? 0.048 : 0.028);
    const doubleBobY = -Math.abs(Math.sin(phaseRad)) * (isStilt ? 0.02 : 0.032) - 0.03;

    return {
      ...(hasLegs ? { footL: fL, footR: fR } : {}),
      handL: isQuad
        ? { offset: qForeL.offset, pole: [0.05, -0.3, -0.55], weight: 1, grounded: qForeL.grounded }
        : {
            offset: [
              isStilt ? 0.16 + Math.sin(phaseRad) * 0.03 : 0.08,
              isStilt ? 0.22 : 0.14 + Math.max(0, Math.sin(phaseRad)) * 0.06,
              0.1 - Math.cos(phaseRad) * 0.2,
            ],
            pole: [0.28, -0.2, -0.5],
            weight: 0.9,
          },
      handR: isQuad
        ? { offset: qForeR.offset, pole: [-0.05, -0.3, -0.55], weight: 1, grounded: qForeR.grounded }
        : {
            offset: [
              isStilt ? -0.16 + Math.sin(phaseRad) * 0.03 : -0.08,
              isStilt ? 0.22 : 0.14 + Math.max(0, -Math.sin(phaseRad)) * 0.06,
              0.1 + Math.cos(phaseRad) * 0.2,
            ],
            pole: [-0.28, -0.2, -0.5],
            weight: 0.9,
          },
      tailTarget: [Math.sin(phaseRad) * 0.2, 0.06 + Math.cos(phaseRad * 2) * 0.04, -0.48],
      tailWeight: 0.9,
      pelvisOffset: [hipSwayX, doubleBobY, 0],
      pelvisYaw: Math.cos(phaseRad) * 0.1,
      spinePitch: (isQuad ? 0.02 : 0.08) + Math.abs(Math.sin(phaseRad)) * 0.03,
      spineYaw: -Math.cos(phaseRad) * 0.14,
      headPitch: -0.04,
      headYaw: Math.cos(phaseRad) * 0.05,
      stepPulseL,
      stepPulseR,
      airHeight: 0,
    };
  }

  if (animId === 'correr') {
    if (isStilt) {
      // Pogobol IK: dois pés unidos comprimem e saltam juntos com aterrissagem amortecida!
      const cyc = (time * runFreq) % 1;
      const airPhase = cyc > 0.36 ? Math.sin(((cyc - 0.36) / 0.64) * Math.PI) : 0;
      const compress = cyc <= 0.36 ? Math.sin((cyc / 0.36) * Math.PI) : 0;
      const hopY = airPhase * 0.32 * jmp;
      const footLift = Math.max(0, hopY * 0.35);
      const stride = Math.sin(cyc * Math.PI * 2) * 0.1;
      return {
        footL: { offset: [0.05, footLift, stride], grounded: airPhase < 0.08, weight: 1, levelAnkle: 1 },
        footR: { offset: [-0.05, footLift, -stride], grounded: airPhase < 0.08, weight: 1, levelAnkle: 1 },
        handL: { offset: [0.22, 0.26 + airPhase * 0.14, 0.12], pole: [0.35, -0.2, -0.4], weight: 0.92 },
        handR: { offset: [-0.22, 0.26 + airPhase * 0.14, 0.12], pole: [-0.35, -0.2, -0.4], weight: 0.92 },
        tailTarget: [0, -0.08 + airPhase * 0.22, -0.46],
        tailWeight: 0.9,
        pelvisOffset: [0, hopY - compress * 0.11, 0],
        pelvisYaw: 0,
        spinePitch: 0.12 + compress * 0.14 - airPhase * 0.08,
        spineYaw: 0,
        headPitch: -0.08,
        headYaw: 0,
        stepPulseL: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        stepPulseR: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        airHeight: clamp(hopY / 0.34, 0, 1),
      };
    }

    const cycL = (time * runFreq) % 1;
    const cycR = (time * runFreq + (isQuad ? 0.18 : 0.5)) % 1;
    const strideZ = isQuad ? 0.34 : 0.38;
    const stepH = isQuad ? 0.2 : 0.24;
    const duty = 0.4;
    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, 0.015);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, -0.015);
    const qForeL = evaluateFootLockCycle((time * runFreq + 0.5) % 1, 0.4, 0.32, 0.19, 0.015);
    const qForeR = evaluateFootLockCycle((time * runFreq + 0.68) % 1, 0.4, 0.32, 0.19, -0.015);

    const phaseRad = time * runFreq * Math.PI * 2;
    const airBounce = Math.max(0, Math.cos(phaseRad * 2)) * 0.065 * jmp;
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    return {
      ...(hasLegs ? { footL: fL, footR: fR } : {}),
      handL: isQuad
        ? { offset: qForeL.offset, pole: [0.05, -0.25, -0.6], weight: 1, grounded: qForeL.grounded }
        : {
            offset: [0.09, 0.22 + Math.max(0, Math.sin(phaseRad)) * 0.1, 0.18 - Math.cos(phaseRad) * 0.28],
            pole: [0.3, -0.18, -0.55],
            weight: 0.95,
          },
      handR: isQuad
        ? { offset: qForeR.offset, pole: [-0.05, -0.25, -0.6], weight: 1, grounded: qForeR.grounded }
        : {
            offset: [-0.09, 0.22 + Math.max(0, -Math.sin(phaseRad)) * 0.1, 0.18 + Math.cos(phaseRad) * 0.28],
            pole: [-0.3, -0.18, -0.55],
            weight: 0.95,
          },
      tailTarget: [Math.sin(phaseRad) * 0.14, 0.12 + airBounce * 0.8, -0.52],
      tailWeight: 0.92,
      pelvisOffset: [Math.sin(phaseRad) * 0.025, airBounce - 0.055, 0],
      pelvisYaw: Math.cos(phaseRad) * 0.14,
      spinePitch: isQuad ? 0.05 + Math.sin(phaseRad) * 0.08 : 0.22,
      spineYaw: -Math.cos(phaseRad) * 0.22,
      headPitch: -0.14,
      headYaw: Math.cos(phaseRad) * 0.06,
      stepPulseL,
      stepPulseR,
      airHeight: clamp(airBounce / 0.12, 0, 0.55),
    };
  }

  if (animId === 'pular') {
    const cyc = (time * 0.72 * spd) % 1;
    let pelvisY = 0;
    let tuck = 0;
    let air = 0;
    if (cyc < 0.22) {
      // Agachamento preparatório (pés travados no chão, pelve desce via IK!)
      const s = Math.sin((cyc / 0.22) * Math.PI);
      pelvisY = -0.16 * s;
    } else if (cyc < 0.78) {
      // Voo parabólico
      const s = (cyc - 0.22) / 0.56;
      const parabola = 4 * s * (1 - s);
      pelvisY = parabola * 0.56 * jmp;
      tuck = parabola * (isStilt ? 0.05 : 0.24);
      air = parabola;
    } else {
      // Aterrissagem amortecida com pés travados no chão
      const s = Math.sin(((cyc - 0.78) / 0.22) * Math.PI);
      pelvisY = -0.14 * s;
    }
    const grounded = air < 0.06;
    return {
      ...(hasLegs
        ? {
            footL: {
              offset: [0.04, grounded ? 0 : tuck, grounded ? 0.04 : -0.1 * air],
              grounded,
              weight: 1,
              levelAnkle: grounded ? 1 : 0.35,
            },
            footR: {
              offset: [-0.04, grounded ? 0 : tuck * 0.85, grounded ? -0.03 : 0.08 * air],
              grounded,
              weight: 1,
              levelAnkle: grounded ? 1 : 0.35,
            },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.02, grounded ? 0 : tuck * 0.7, grounded ? 0.02 : 0.14 * air], pole: [0.05, -0.3, -0.55], weight: 1, grounded }
        : { offset: [0.16, 0.28 + air * 0.28, 0.18 + air * 0.1], pole: [0.32, -0.1, -0.45], weight: 0.95 },
      handR: isQuad
        ? { offset: [-0.02, grounded ? 0 : tuck * 0.7, grounded ? 0.02 : 0.14 * air], pole: [-0.05, -0.3, -0.55], weight: 1, grounded }
        : { offset: [-0.16, 0.28 + air * 0.28, 0.18 + air * 0.1], pole: [-0.32, -0.1, -0.45], weight: 0.95 },
      tailTarget: [0, -0.12 * air + (grounded ? 0.08 : 0), -0.48],
      tailWeight: 0.9,
      pelvisOffset: [0, pelvisY, 0],
      pelvisYaw: 0,
      spinePitch: grounded ? 0.14 : -0.06 * air,
      spineYaw: 0,
      headPitch: grounded ? -0.06 : 0.08 * air,
      headYaw: 0,
      stepPulseL: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      stepPulseR: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      airHeight: air,
    };
  }

  if (animId === 'combate') {
    const cyc = (time * 1.15 * spd) % 1;
    // Arco de golpe IK: arma direita ergue, corta diagonalmente à frente e recupera enquanto a base fica firme no solo!
    const swing = Math.sin(cyc * Math.PI * 2);
    const lunge = Math.max(0, Math.sin(cyc * Math.PI * 2 - 0.4));
    const slashX = -0.12 + swing * 0.28;
    const slashY = 0.28 + Math.cos(cyc * Math.PI * 2) * 0.22;
    const slashZ = 0.26 + lunge * 0.34;
    return {
      ...(hasLegs
        ? {
            footL: { offset: [0.06, 0.04, 0.16], grounded: true, weight: 1, levelAnkle: 1 },
            footR: { offset: [-0.06, 0.04, -0.18], grounded: true, weight: 1, levelAnkle: 1 },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.04, 0.02 + lunge * 0.26, 0.08 + lunge * 0.24], pole: [0.08, -0.25, -0.5], weight: 1, grounded: lunge < 0.15 }
        : {
            offset: [0.14, 0.28 - lunge * 0.06, 0.26 + (1 - lunge) * 0.08],
            pole: [0.35, -0.15, -0.4],
            weight: 0.95,
          },
      handR: isQuad
        ? { offset: [-0.04, 0.02, 0.04], pole: [-0.08, -0.3, -0.5], weight: 1, grounded: true }
        : {
            offset: [slashX, slashY, slashZ],
            pole: [-0.36, -0.1, -0.42],
            weight: 1,
          },
      tailTarget: [-swing * 0.28, 0.14 + lunge * 0.12, -0.44],
      tailWeight: 0.9,
      pelvisOffset: [0, -0.055, lunge * 0.06],
      pelvisYaw: -0.22 + lunge * 0.34,
      spinePitch: 0.12 + lunge * 0.1,
      spineYaw: -0.18 + lunge * 0.44,
      headPitch: -0.08,
      headYaw: 0.14 - lunge * 0.2,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
    };
  }

  if (animId === 'disparar') {
    const recoilL = Math.max(0, Math.sin(time * 7.2 * spd)) ** 3;
    const recoilR = Math.max(0, Math.sin(time * 7.2 * spd + Math.PI)) ** 3;
    const aimL = ctx.rangedLeft !== 'none';
    const aimR = ctx.rangedRight !== 'none';
    return {
      ...(hasLegs
        ? {
            footL: { offset: [0.06, 0.04, 0.14], grounded: true, weight: 1, levelAnkle: 1 },
            footR: { offset: [-0.06, 0.04, -0.15], grounded: true, weight: 1, levelAnkle: 1 },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.02, 0.02, 0.02], pole: [0.05, -0.3, -0.5], weight: 1, grounded: true }
        : aimL
          ? { offset: [0.04, 0.44 + recoilL * 0.06, 0.48 - recoilL * 0.11], pole: [0.28, -0.25, -0.35], weight: 1 }
          : { offset: [0.12, 0.24, 0.22], pole: [0.28, -0.2, -0.45], weight: 0.9 },
      handR: isQuad
        ? { offset: [-0.02, 0.02, 0.02], pole: [-0.05, -0.3, -0.5], weight: 1, grounded: true }
        : aimR
          ? { offset: [-0.04, 0.44 + recoilR * 0.06, 0.48 - recoilR * 0.11], pole: [-0.28, -0.25, -0.35], weight: 1 }
          : { offset: [-0.12, 0.24, 0.22], pole: [-0.28, -0.2, -0.45], weight: 0.9 },
      tailTarget: [0, 0.04, -0.5],
      tailWeight: 0.8,
      pelvisOffset: [0, -0.05, -(recoilL + recoilR) * 0.028],
      pelvisYaw: aimR && !aimL ? -0.16 : aimL && !aimR ? 0.16 : 0,
      spinePitch: -0.04 - (recoilL + recoilR) * 0.05,
      spineYaw: 0,
      headPitch: 0.03,
      headYaw: 0,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
    };
  }

  if (animId === 'ataque_cauda') {
    const cyc = (time * 1.15 * spd) % 1;
    const isScorpion = ctx.tailAttackKind === 'escorpiao';
    const strike = Math.sin(cyc * Math.PI * 2);
    const tailTarget: Vec3 = isScorpion
      ? [0, 0.46 + Math.max(0, strike) * 0.18, -0.06 + Math.max(0, strike) * 0.34]
      : [strike * 0.48, 0.12 + Math.abs(strike) * 0.12, -0.26 + Math.max(0, strike) * 0.22];
    return {
      ...(hasLegs
        ? {
            footL: { offset: [0.06, 0.045, 0.12], grounded: true, weight: 1, levelAnkle: 1 },
            footR: { offset: [-0.06, 0.045, -0.12], grounded: true, weight: 1, levelAnkle: 1 },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.03, 0.02, 0.03], pole: [0.05, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [0.16, 0.22, 0.2], pole: [0.3, -0.2, -0.45], weight: 0.85 },
      handR: isQuad
        ? { offset: [-0.03, 0.02, 0.03], pole: [-0.05, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [-0.16, 0.22, 0.2], pole: [-0.3, -0.2, -0.45], weight: 0.85 },
      tailTarget,
      tailWeight: 1,
      pelvisOffset: [0, -0.06, 0],
      pelvisYaw: isScorpion ? 0 : strike * 0.25,
      spinePitch: isScorpion ? 0.14 : 0.08,
      spineYaw: isScorpion ? 0 : -strike * 0.22,
      headPitch: -0.06,
      headYaw: 0,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
    };
  }

  if (animId === 'voo') {
    const hover = Math.sin(time * 2.4 * spd) * 0.08;
    return {
      ...(hasLegs
        ? {
            footL: { offset: [0.04, 0.16, -0.14], grounded: false, weight: 0.9, levelAnkle: 0.2 },
            footR: { offset: [-0.04, 0.08, -0.2], grounded: false, weight: 0.9, levelAnkle: 0.2 },
          }
        : {}),
      handL: { offset: [0.18, 0.22 + hover * 0.4, 0.14], pole: [0.32, -0.15, -0.45], weight: 0.85 },
      handR: { offset: [-0.18, 0.22 - hover * 0.4, 0.14], pole: [-0.32, -0.15, -0.45], weight: 0.85 },
      tailTarget: [Math.sin(time * 2.2) * 0.12, -0.08 + hover * 0.5, -0.52],
      tailWeight: 0.9,
      pelvisOffset: [0, 0.42 + hover, 0],
      pelvisYaw: 0,
      spinePitch: 0.18,
      spineYaw: 0,
      headPitch: -0.14,
      headYaw: Math.sin(time * 1.1) * 0.14,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0.85,
    };
  }

  if (animId === 'defesa') {
    const brace = Math.sin(time * 2.1) * 0.015;
    return {
      ...(hasLegs
        ? {
            footL: { offset: [0.08, 0.06, 0.15], grounded: true, weight: 1, levelAnkle: 1 },
            footR: { offset: [-0.08, 0.06, -0.15], grounded: true, weight: 1, levelAnkle: 1 },
          }
        : {}),
      handL: isQuad
        ? { offset: [0.04, 0.03, 0.04], pole: [0.06, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [-0.04, 0.36 + brace, 0.34], pole: [0.36, -0.12, -0.25], weight: 1 },
      handR: isQuad
        ? { offset: [-0.04, 0.03, 0.04], pole: [-0.06, -0.3, -0.5], weight: 1, grounded: true }
        : { offset: [0.04, 0.32 - brace, 0.3], pole: [-0.36, -0.12, -0.25], weight: 1 },
      tailTarget: [0, 0.08, -0.44],
      tailWeight: 0.85,
      pelvisOffset: [0, -0.085, -0.02],
      pelvisYaw: 0.22,
      spinePitch: 0.14,
      spineYaw: -0.14,
      headPitch: 0.08,
      headYaw: -0.08,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: 0,
    };
  }

  // 'investida' (cabeçada / bicada / mordida com projeção IK para frente e pés ancorados)
  const rush = Math.max(0, Math.sin(time * 4.5 * spd));
  return {
    ...(hasLegs
      ? {
          footL: { offset: [0.06, 0.04, 0.18], grounded: true, weight: 1, levelAnkle: 1 },
          footR: { offset: [-0.06, 0.04, -0.2], grounded: true, weight: 1, levelAnkle: 1 },
        }
      : {}),
    handL: isQuad
      ? { offset: [0.03, 0.02, -0.04], pole: [0.06, -0.3, -0.5], weight: 1, grounded: true }
      : { offset: [0.16, 0.18, -0.12 - rush * 0.12], pole: [0.3, -0.2, -0.5], weight: 0.9 },
    handR: isQuad
      ? { offset: [-0.03, 0.02, -0.04], pole: [-0.06, -0.3, -0.5], weight: 1, grounded: true }
      : { offset: [-0.16, 0.18, -0.12 - rush * 0.12], pole: [-0.3, -0.2, -0.5], weight: 0.9 },
    tailTarget: [0, 0.16 + rush * 0.1, -0.52],
    tailWeight: 0.9,
    pelvisOffset: [0, -0.06, rush * 0.14],
    pelvisYaw: 0,
    spinePitch: 0.16 + rush * 0.24,
    spineYaw: 0,
    headPitch: 0.12 + rush * 0.18,
    headYaw: 0,
    stepPulseL: 0,
    stepPulseR: 0,
    airHeight: 0,
  };
}

/**
 * Executa um frame completo de animação usando o motor escolhido:
 * - `'fk'`: Legado (FK) — 100% idêntico ao pipeline procedural original.
 * - `'ik'`: Cinemática Inversa (IK) — resolve pernas (2-Bone IK + trava no solo + altura automática da pelve),
 *   braços/armas (2-Bone IK direcionado por alvo 3D) e cauda (FABRIK 5 vértebras), preservando todos os pulsos
 *   de VFX, áudio e física de capa!
 */
export function evaluateAndApplyAnimation(
  engine: AnimationEngine,
  animId: AnimationId,
  time: number,
  dt: number,
  rig: CharacterRig,
  ikState: IkRuntimeState,
): RigPose {
  // Base FK fornece pulsos exatos de disparo/golpe/jato/capa + movimentos secundários (dedos, asas, centopeia/cobra/polvo)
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

  // Modo Cinemática Inversa (IK)
  const plan = computeIkTargets(animId, time, rig.context);
  const ctx = rig.context;
  const isReverseKnee = rig.legL?.locomotion === 'ave_reversa';
  const isQuad = ctx.locomotionProfile === 'quadrupede';
  const isCentipede = Boolean(rig.torso.segments && rig.torso.segments.length > 0);

  let activeChains = 0;
  let totalErr = 0;
  let pelvisDrop = 0;

  // 1. Pelvis Height Solver: impede hiperextensão das pernas quando os pés abrem o passo
  if (plan.footL && plan.footR && rig.legL && rig.legR) {
    const reachL = Math.abs(rig.legL.shin.position.y) + Math.abs(rig.legL.foot.position.y);
    const reachR = Math.abs(rig.legR.shin.position.y) + Math.abs(rig.legR.foot.position.y);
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
  }
  ikState.initialized = true;

  // 2. Aplica tronco, pelve e cabeça resolvidos para o alvo IK (sem sobrescrever onda segmentada da centopeia)
  if (!isCentipede) {
    rig.pelvisAnchor.position.set(
      rig.basePelvisPos.x + plan.pelvisOffset[0],
      rig.basePelvisPos.y + plan.pelvisOffset[1] + pelvisDrop,
      rig.basePelvisPos.z + plan.pelvisOffset[2],
    );
    rig.pelvisAnchor.rotation.set(0, plan.pelvisYaw, -plan.pelvisOffset[0] * 0.8);
    rig.torso.spine.rotation.set(plan.spinePitch * 0.55, plan.spineYaw * 0.55, 0);
    rig.torso.chest.rotation.set(plan.spinePitch * 0.45, plan.spineYaw * 0.45, 0);
    rig.chestAnchor.rotation.set(plan.spinePitch, plan.spineYaw, 0);
    rig.headAnchor.rotation.set(plan.headPitch, plan.headYaw, 0);
  }

  rig.root.updateMatrixWorld(true);

  const markers: { footL?: Vec3; footR?: Vec3; handL?: Vec3; handR?: Vec3; tailTip?: Vec3 } = {};

  // 3. 2-Bone Analytic IK nas pernas pareadas (compensando o deslocamento da pelve para travar pés no solo!)
  const footLCompY = plan.footL?.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
  const footRCompY = plan.footR?.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;

  if (plan.footL && rig.legL && supportsTwoBoneLegs(ctx.locomotionProfile)) {
    const resL = applyTwoBoneIkToLeg(
      rig.legL,
      [plan.footL.offset[0], Math.max(0, plan.footL.offset[1] + footLCompY), plan.footL.offset[2]],
      plan.footL.grounded,
      plan.footL.levelAnkle,
      isReverseKnee,
      plan.footL.weight,
    );
    activeChains += 1;
    totalErr += resL.error;
    markers.footL = resL.worldTarget;
  }

  if (plan.footR && rig.legR && supportsTwoBoneLegs(ctx.locomotionProfile)) {
    const resR = applyTwoBoneIkToLeg(
      rig.legR,
      [plan.footR.offset[0], Math.max(0, plan.footR.offset[1] + footRCompY), plan.footR.offset[2]],
      plan.footR.grounded,
      plan.footR.levelAnkle,
      isReverseKnee,
      plan.footR.weight,
    );
    activeChains += 1;
    totalErr += resR.error;
    markers.footR = resR.worldTarget;
  }

  // 4. 2-Bone Analytic IK nos braços / patas dianteiras
  const chestPitch = plan.spinePitch;
  if (plan.handL && rig.armL) {
    const pawCompY = isQuad && plan.handL.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
    const resAL = applyTwoBoneIkToArm(
      rig.armL,
      [plan.handL.offset[0], plan.handL.offset[1] + pawCompY, plan.handL.offset[2]],
      plan.handL.pole,
      plan.handL.weight,
      isQuad && rig.armL.armMode === 'pata',
      chestPitch,
    );
    activeChains += 1;
    totalErr += resAL.error;
    markers.handL = resAL.worldTarget;
  }

  if (plan.handR && rig.armR) {
    const pawCompY = isQuad && plan.handR.grounded ? -(plan.pelvisOffset[1] + pelvisDrop) : 0;
    const resAR = applyTwoBoneIkToArm(
      rig.armR,
      [plan.handR.offset[0], plan.handR.offset[1] + pawCompY, plan.handR.offset[2]],
      plan.handR.pole,
      plan.handR.weight,
      isQuad && rig.armR.armMode === 'pata',
      chestPitch,
    );
    activeChains += 1;
    totalErr += resAR.error;
    markers.handR = resAR.worldTarget;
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
    footLockedL: Boolean(plan.footL?.grounded && rig.legL && supportsTwoBoneLegs(ctx.locomotionProfile)),
    footLockedR: Boolean(plan.footR?.grounded && rig.legR && supportsTwoBoneLegs(ctx.locomotionProfile)),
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
