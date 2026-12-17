// Motor de Cinemática Inversa (IK) Biomecânico v2 para o RoboCraft Studio:
// - Mantém todas as animações FK originais intactas como "Legado (FK)" e implementa um motor IK
//   baseado em referências acadêmicas e de indústria (Richard Williams, Milton Hildebrand,
//   Rune Skovbo Johansen, David Rosen / GDC Second-Order Dynamics, biomecânica aviária, primata,
//   aracnídea, equina, aerodinâmica figura-8 de asas e nado carangiforme).
// - Solucionador Analítico de 2 Ossos (Lei dos Cossenos + Vetor Polo consciente da geometria de repouso)
//   com trava real no solo contínua (sem salto/popping na transição stance <-> swing), rolagem completa
//   do pé (heel-strike -> apoio plano -> toe-off) e articulação dos dedos.
// - Dinâmica de Segunda Ordem (sistema massa-mola-amortecedor estabilizado) modulada pelo peso real
//   do robô (antecipação, transferência de centro de massa, compressão de impacto e follow-through).
// - Solucionador FABRIK multi-segmento + propagação de onda viajante carangiforme/chicote na cauda.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
import type { WingType } from '../model/customization.ts';
import type { AnimationId, LocomotionProfile, MeleeWeaponKind, RigContext } from './rig-capabilities.ts';
import {
  applyPoseToRig,
  evaluateAnimationPose,
  syncRigSocketHierarchies,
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
  /** Posição local desejada do tornozelo relativa ao chão sob o quadril em repouso (y >= 0 = altura acima do solo). */
  readonly offset: Vec3;
  /** True durante a fase de apoio no solo (pé travado plano em y = 0). */
  readonly grounded: boolean;
  /** Peso [0..1] de aplicação do IK nesta perna. */
  readonly weight: number;
  /** Fator [0..1] de nivelamento do tornozelo com o chão. */
  readonly levelAnkle: number;
  /** Rolagem biomecânica do tornozelo (negativo = heel-strike dorsiflexão, positivo = toe-off plantarflexão). */
  readonly anklePitch?: number | undefined;
  /** Flexão dos dedos/garras (negativo = dedos cravados no solo durante toe-off, positivo = recolhimento no balanço). */
  readonly toeBend?: number | undefined;
  /** Impulso [0..1] no instante do impacto (heel-strike) para compressão hidráulica e passos pesados. */
  readonly contactImpact?: number | undefined;
}

export interface HandIkTarget {
  /** Posição local desejada do punho relativa ao ombro em repouso. */
  readonly offset: Vec3;
  /** Direção preferencial do polo do cotovelo no espaço local do ombro. */
  readonly pole: Vec3;
  /** Peso [0..1] de aplicação do IK neste braço. */
  readonly weight: number;
  /** True quando o braço atua como pata quadrúpede ou apoio knuckle-walk no solo. */
  readonly grounded?: boolean | undefined;
  /** Rolagem de punho/pata (heel-strike -> apoio -> toe-off para quadrúpede e símio). */
  readonly wristPitch?: number | undefined;
}

export interface SecondOrderState {
  x: number;
  y: number;
  yd: number;
  initialized: boolean;
}

export interface WingFigure8Stroke {
  /** Pitch aerodinâmico (pronação na batida para baixo, supinação/bandeira na subida). */
  readonly pitch: number;
  /** Varredura longitudinal (avança no downstroke, recua dobrando no upstroke). */
  readonly sweep: number;
  /** Elevação/batimento principal (roll da asa). */
  readonly flap: number;
  /** Dobramento de punho/cotovelo da asa na subida (reduz arrasto aerodinâmico). */
  readonly fold: number;
  /** Fator de empuxo vertical [−1..+1] (pico na velocidade máxima do downstroke!). */
  readonly liftImpulse: number;
}

export interface StrikePhaseEnvelope {
  /** Fator de preparação/recuo [0..1]. */
  readonly windup: number;
  /** Fator de ataque explosivo/extensão [0..1]. */
  readonly strike: number;
  /** Fator de retenção de impacto (hit-hold) [0..1]. */
  readonly hold: number;
  /** Fator de desaceleração e recuperação (follow-through) [0..1]. */
  readonly recover: number;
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
  readonly footL?: Vec3 | undefined;
  readonly footR?: Vec3 | undefined;
  readonly handL?: Vec3 | undefined;
  readonly handR?: Vec3 | undefined;
  readonly tailTip?: Vec3 | undefined;
}

export interface IkRuntimeState {
  lastTelemetry: IkTelemetry;
  lastMarkers: IkTargetMarkers;
  smoothedPelvisDrop: number;
  smoothedFootL: [number, number, number];
  smoothedFootR: [number, number, number];
  pelvisYSpring: SecondOrderState;
  chestPitchSpring: SecondOrderState;
  chestRollSpring: SecondOrderState;
  headYawSpring: SecondOrderState;
  lastAnimId: AnimationId | null;
  initialized: boolean;
}

function createSecondOrderState(): SecondOrderState {
  return { x: 0, y: 0, yd: 0, initialized: false };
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
    pelvisYSpring: createSecondOrderState(),
    chestPitchSpring: createSecondOrderState(),
    chestRollSpring: createSecondOrderState(),
    headYawSpring: createSecondOrderState(),
    lastAnimId: null,
    initialized: false,
  };
}

// Vetor reutilizável em escopo de módulo — zero alocações no loop de render!
const _tmpVec3 = new THREE.Vector3();
const EPS = 1e-6;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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
 * Dinâmica de Segunda Ordem (Sistema Massa-Mola-Amortecedor estabilizado — GDC Procedural Animation):
 * Gera antecipação, inércia, compressão de impacto e follow-through proporcionais à massa sem instabilidade!
 * @param state Estado persistente do oscilador
 * @param target Valor alvo instantâneo
 * @param dt Passo de tempo em segundos
 * @param freqHz Frequência natural (Hz): leves ~5.2 Hz, pesados ~2.6 Hz
 * @param zeta Razão de amortecimento (0.45..0.95): menor = mais rebote elástico, maior = hidráulico firme
 * @param response Resposta inicial (-1 = antecipação sutil, 0 = suave, >1 = overshoot ágil)
 */
export function stepSecondOrder(
  state: SecondOrderState,
  target: number,
  dt: number,
  freqHz = 4.2,
  zeta = 0.65,
  response = 0.25,
): number {
  const safeDt = clamp(dt, 0.001, 0.05);
  if (!state.initialized) {
    state.x = target;
    state.y = target;
    state.yd = 0;
    state.initialized = true;
    return target;
  }
  const f = Math.max(0.5, freqHz);
  const w = 2 * Math.PI * f;
  const k1 = (2 * zeta) / w;
  const k2 = 1 / (w * w);
  const k3 = (response * zeta) / w;

  const xd = (target - state.x) / safeDt;
  state.x = target;

  // Estabilização semi-implícita garante convergência sem jitter em qualquer taxa de quadros
  const k2Stable = Math.max(k2, (safeDt * safeDt) / 2 + (safeDt * k1) / 2, safeDt * k1);
  state.y += safeDt * state.yd;
  state.yd += (safeDt * (target + k3 * xd - state.y - k1 * state.yd)) / k2Stable;
  return state.y;
}

/**
 * Curva de tempo clássica de golpe de animação (Antecipação -> Impacto Explosivo -> Hit-Hold -> Follow-Through).
 * Elimina golpes senoidais robóticos dando peso, aceleração real e pausa legível no ponto de impacto!
 */
export function evaluateStrikeEnvelope(cyclePhase: number): StrikePhaseEnvelope {
  const u = ((cyclePhase % 1) + 1) % 1;
  // 0.00..0.32: Antecipação (windup suave crescendo até o pico de tensão)
  if (u < 0.32) {
    const s = u / 0.32;
    const easeOut = 1 - (1 - s) * (1 - s);
    return { windup: easeOut, strike: 0, hold: 0, recover: 0 };
  }
  // 0.32..0.46: Golpe explosivo (snappy cubic acceleration — ~14% do ciclo!)
  if (u < 0.46) {
    const s = (u - 0.32) / 0.14;
    const snap = s * s * (3 - 2 * s);
    return { windup: 1 - snap, strike: snap, hold: 0, recover: 0 };
  }
  // 0.46..0.58: Hit-Hold (breve congelamento no impacto com micro-recuo vendendo força)
  if (u < 0.58) {
    const s = (u - 0.46) / 0.12;
    return { windup: 0, strike: 1, hold: Math.sin(s * Math.PI), recover: 0 };
  }
  // 0.58..1.00: Follow-through e recuperação amortecida para guarda
  const s = (u - 0.58) / 0.42;
  const eased = s * s * (3 - 2 * s);
  return { windup: 0, strike: 1 - eased, hold: 0, recover: Math.sin(s * Math.PI) };
}

/**
 * Head-bobbing aviário real (Hold & Thrust — biomecânica de pombos/galinhas/aves cursoriais):
 * Durante ~62% de cada passo a cabeça fica estabilizada no espaço (puxando suavemente para trás relativo ao tronco),
 * e nos ~38% seguintes dispara rapidamente para frente (thrust) acompanhando a passada!
 */
export function evaluateAvianHeadBob(stepCycle: number): { pitch: number; thrustZ: number } {
  const u = ((stepCycle % 1) + 1) % 1;
  if (u < 0.62) {
    // Fase HOLD: cabeça fica travada visualmente enquanto o corpo avança sob ela
    const s = u / 0.62;
    return {
      pitch: -0.05 + s * 0.12,
      thrustZ: 0.5 - s, // +0.5 -> -0.5 linear estável
    };
  }
  // Fase THRUST: avanço rápido e preciso da cabeça com leve overshoot
  const s = (u - 0.62) / 0.38;
  const snap = smoothstep(0, 1, s);
  return {
    pitch: 0.07 - snap * 0.12 - Math.sin(s * Math.PI) * 0.08,
    thrustZ: -0.5 + snap * 1.0,
  };
}

/**
 * Cinemática aerodinâmica Figura-8 de batimento de asas (baseada em cinemática aviária/quiróptera):
 * - Downstroke (0..0.54): asa aberta e estendida, varre para baixo e frente com pronação (gera sustentação + empuxo).
 * - Upstroke (0.54..1.0): asa dobra no punho/cotovelo e supina (feathering) reduzindo arrasto aerodinâmico!
 */
export function evaluateWingFigure8Stroke(
  cyclePhase: number,
  wingType: WingType | undefined,
  intensity = 1,
): WingFigure8Stroke {
  const u = ((cyclePhase % 1) + 1) % 1;
  const amp = clamp(intensity, 0.2, 1.4);

  if (wingType === 'jato') {
    // Asas rígidas supersônicas: apenas micro-vibração e ângulo de enflechamento
    return {
      pitch: 0.04,
      sweep: 0.42,
      flap: 0.08 + Math.sin(u * Math.PI * 2) * 0.02 * amp,
      fold: 0,
      liftImpulse: 0.2,
    };
  }

  if (wingType === 'inseto' || wingType === 'elitro') {
    // Figura-8 rápida de inseto: alta pronação/supinação em ângulo de ataque alternado
    const rad = u * Math.PI * 2;
    return {
      pitch: 0.08 + Math.cos(rad) * 0.34 * amp,
      sweep: 0.18 + Math.sin(rad * 2) * 0.16 * amp,
      flap: 0.2 + Math.sin(rad) * 0.42 * amp,
      fold: 0.05,
      liftImpulse: Math.cos(rad) * 0.35,
    };
  }

  // Ave (penas) ou Dragão/Morcego (membrana): downstroke poderoso (54%) vs upstroke dobrado (46%)
  const isMembrane = wingType === 'membrana';
  const downFrac = isMembrane ? 0.56 : 0.52;
  if (u < downFrac) {
    const s = u / downFrac;
    // Downstroke: começa bem alto (+1) e acelera forte para baixo (-1) com asa totalmente estendida
    const shaped = smoothstep(0, 1, s);
    const flap = (1 - 2 * shaped) * (isMembrane ? 0.94 : 0.86) * amp;
    const strokeVel = Math.sin(s * Math.PI); // pico de sustentação no meio da descida!
    return {
      pitch: 0.08 + strokeVel * (isMembrane ? 0.34 : 0.28) * amp,
      sweep: (0.06 - strokeVel * 0.24) * amp, // varre para frente durante empuxo
      flap,
      fold: 0.03 * (1 - strokeVel), // asa aberta ao máximo no downstroke
      liftImpulse: strokeVel,
    };
  }
  const s = (u - downFrac) / (1 - downFrac);
  const shaped = smoothstep(0, 1, s);
  const foldCurve = Math.sin(s * Math.PI); // pico de dobramento no meio da subida!
  return {
    pitch: 0.04 - foldCurve * (isMembrane ? 0.32 : 0.36) * amp, // supinação (corta o ar!)
    sweep: (0.16 + foldCurve * 0.42) * amp, // varre para trás ao recolher
    flap: (-1 + 2 * shaped) * (isMembrane ? 0.94 : 0.86) * amp,
    fold: foldCurve * (isMembrane ? 0.66 : 0.56) * amp,
    liftImpulse: -0.35 * foldCurve,
  };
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

    joints[n - 1] = [target[0], target[1], target[2]];
    for (let i = n - 2; i >= 0; i -= 1) {
      const next = joints[i + 1]!;
      const curr = joints[i]!;
      const dir = norm3(sub3(curr, next), [0, 0, 1]);
      const l = lengths[i]!;
      joints[i] = [next[0] + dir[0] * l, next[1] + dir[1] * l, next[2] + dir[2] * l];
    }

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
 * Calcula o rebaixamento vertical necessário da pelve (<= 0) para que as pernas apoiadas
 * alcancem seus alvos no solo sem hiperestender.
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
    const safeReach = Math.max(0.08, maxReach * 0.982);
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
 * Gera um alvo de pé com trava real no solo + rolagem biomecânica de 4 fases (Richard Williams):
 * 1. Heel-Strike (contato de calcanhar -> dorsiflexão rápida até apoio plano + impacto de carga)
 * 2. Mid-Stance (pé 100% travado no plano y = 0 deslizando para trás em velocidade constante)
 * 3. Toe-Off (calcanhar sobe enquanto os dedos empurram o solo em propulsão plantar!)
 * 4. Swing assimétrico (aceleração rápida de passagem de joelho -> preparação de calcanhar antes do toque)
 */
export function evaluateFootLockCycle(
  cyclePhase: number,
  dutyFactor: number,
  strideHalfZ: number,
  stepHeightY: number,
  lateralOutX: number,
  isDigitigrade = false,
): FootIkTarget {
  const u = ((cyclePhase % 1) + 1) % 1;
  const duty = clamp(dutyFactor, 0.2, 0.85);

  if (u < duty) {
    const s = u / duty; // 0 = heel-strike, 1 = toe-off
    const z = strideHalfZ * (1 - 2 * s);
    let anklePitch = 0;
    let toeBend = 0;

    if (s < 0.16) {
      // Fase 1: Heel-Strike -> rolagem rápida até o pé plano (digitígrados pousam nos dedos com mola!)
      const hs = 1 - smoothstep(0, 0.16, s);
      anklePitch = isDigitigrade ? 0.12 * hs : -0.22 * hs;
      toeBend = isDigitigrade ? -0.18 * hs : 0.14 * hs;
    } else if (s > 0.72) {
      // Fase 3: Heel-Off / Toe-Off (propulsão!)
      const to = smoothstep(0.72, 1.0, s);
      anklePitch = (isDigitigrade ? 0.44 : 0.34) * to;
      toeBend = -(isDigitigrade ? 0.42 : 0.34) * to;
    }

    // Pulso nítido de impacto nos primeiros 12% do apoio
    const contactImpact = s < 0.14 ? Math.sin((s / 0.14) * Math.PI) : 0;

    return {
      offset: [lateralOutX, 0, z],
      grounded: true,
      weight: 1,
      levelAnkle: 1,
      anklePitch,
      toeBend,
      contactImpact,
    };
  }

  // Fase 4: Balanço assimétrico C1-contínuo (derivada zero em s=0 e s=1, pico em s=0.40 -> zero popping!)
  const s = (u - duty) / Math.max(0.05, 1 - duty);
  // Curva de avanço longitudinal suave (C1-contínua)
  const smoothZ = s * s * (3 - 2 * s);
  const z = -strideHalfZ + 2 * strideHalfZ * smoothZ;

  // Curva Beta assimétrica C1 (s^2 * (1-s)^3 normalizada pelo pico exato em s=0.40: 0.4^2 * 0.6^3 = 0.03456)
  // Velocidade vertical nula na decolagem (s=0) e no pouso (s=1), pico nítido na passagem (s=0.40)!
  const omt = 1 - s;
  const arc = clamp((s * s * omt * omt * omt) / 0.03456, 0, 1);
  const y = stepHeightY * arc;

  // Rolagem no ar: sai em plantarflexão (+0.32), relaxa na passagem, prepara calcanhar (-0.22) no pouso!
  const anklePitch =
    s < 0.35
      ? (isDigitigrade ? 0.44 : 0.34) * (1 - s / 0.35)
      : s > 0.65
        ? (isDigitigrade ? 0.12 : -0.22) * smoothstep(0.65, 1.0, s)
        : 0.06 * Math.sin(((s - 0.35) / 0.3) * Math.PI);
  const toeBend = isDigitigrade ? 0.24 * arc : -0.1 * (1 - s) + 0.12 * smoothstep(0.7, 1.0, s);

  return {
    offset: [lateralOutX, y, z],
    grounded: false,
    weight: 1,
    levelAnkle: 1 - arc * 0.58,
    anklePitch,
    toeBend,
    contactImpact: 0,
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
  /** Frequência natural do oscilador de 2ª ordem (Hz): leves = responsivo, pesados = hidráulico. */
  readonly springFreqHz: number;
  /** Amortecimento do oscilador de 2ª ordem: pesados têm settling marcante de impacto. */
  readonly springZeta: number;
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
      springFreqHz: 5.0,
      springZeta: 0.72,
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
    stepHeightScale: clamp(1.14 - heavy * 0.3 - overload * 0.18, 0.52, 1.2),
    dutyBoost: heavy * 0.1 + overload * 0.08,
    squatDrop: -(heavy * 0.036 + overload * 0.042),
    jumpScale: clamp(wp.jumpHeightMultiplier, 0.35, 1.35),
    recoilScale: clamp(wp.meleeImpactMultiplier, 0.85, 1.38),
    flightLiftScale: clamp(1.14 - heavy * 0.22 - overload * 0.16, 0.68, 1.18),
    springFreqHz: clamp(5.4 - heavy * 1.9 - overload * 0.85, 2.4, 5.8),
    springZeta: clamp(0.76 - heavy * 0.18 - overload * 0.08, 0.46, 0.82),
  };
}

/** Converte um vetor unitário de membro (repouso em (0, -1, 0)) em ângulos Euler exatos (rx, rz) sem torção lateral. */
function upperLimbEulerFromDir(dir: Vec3): { rx: number; rz: number } {
  const u = norm3(dir, [0, -1, 0]);
  const rz = Math.asin(clamp(u[0], -0.92, 0.92));
  const rx = Math.atan2(-u[2], -u[1]);
  return { rx, rz };
}

/** Ângulo sagital assinalado do segmento inferior `v` relativo ao superior `u` (+ = joelho dobrando para +Z). */
function signedSagittalBend(u: Vec3, v: Vec3): number {
  const angU = Math.atan2(-u[2], -u[1]);
  const angV = Math.atan2(-v[2], -v[1]);
  let diff = angV - angU;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Aplica a solução analítica 2-Bone IK a uma perna pareada preservando o plano de dobra exato da espécie:
 * - Em `ave_reversa` e `quadrupede`, o osso `shin` está em +Z (joelho anatômico à frente) enquanto o jarrete
 *   está modelado na malha inferior, logo o vetor polo do triângulo `hip -> shin -> foot` SEMPRE aponta em +Z
 *   (derivado automaticamente da curvatura de repouso `restKnee`, eliminando inversões de 60°!).
 * - Inclui rolagem biomecânica do pé (`anklePitch`) e flexão de dedos (`toeBend`).
 */
const _ikGroundVec = new THREE.Vector3();

function applyTwoBoneIkToLeg(
  bones: LegRigBones,
  targetOffsetFromRestFoot: Vec3,
  grounded: boolean,
  levelAnkle: number,
  weight: number,
  pelvisPitch = 0,
  anklePitch = 0,
  toeBend = 0,
  groundAlignRig?: CharacterRig,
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

  let localTarget: Vec3;
  if (groundAlignRig && bones.hip.parent) {
    const holder = bones.hip.parent;
    _ikGroundVec.set(restFoot[0], restFoot[1], restFoot[2]).multiply(holder.scale);
    if (holder !== groundAlignRig.pelvisAnchor) {
      _ikGroundVec.applyQuaternion(holder.quaternion).add(holder.position);
    }
    _ikGroundVec.add(groundAlignRig.basePelvisPos);
    _ikGroundVec.x += targetOffsetFromRestFoot[0];
    _ikGroundVec.y += grounded ? 0 : Math.max(0, targetOffsetFromRestFoot[1]);
    _ikGroundVec.z += targetOffsetFromRestFoot[2];
    groundAlignRig.root.localToWorld(_ikGroundVec);
    holder.worldToLocal(_ikGroundVec);
    localTarget = [_ikGroundVec.x, _ikGroundVec.y, _ikGroundVec.z];
  } else {
    localTarget = [
      restFoot[0] + targetOffsetFromRestFoot[0],
      restFoot[1] + targetOffsetFromRestFoot[1],
      restFoot[2] + targetOffsetFromRestFoot[2],
    ];
  }

  // Polo automático respeitando a curvatura anatômica real dos ossos em repouso (sempre +Z para humanoide, ave_reversa e quadrúpede!)
  const poleSign = Math.abs(restKnee) > 0.08 ? Math.sign(restKnee) : 1;
  const localPole: Vec3 = [bones.sideSign * 0.08, restFoot[1] * 0.48, poleSign * 0.62];

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, localPole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: hipRx, rz: hipRz } = upperLimbEulerFromDir(u);
  const solvedKnee = signedSagittalBend(u, v);

  const deltaHipRx = clamp(hipRx - restHipRx, -1.45, 1.45);
  const deltaHipRz = clamp(hipRz - restHipRz, -0.75, 0.75);
  const deltaKnee = clamp(solvedKnee - restKnee, -1.55, 1.55);

  // Nivelamento automático do tornozelo com o solo + rolagem heel-strike / toe-off!
  const flatCompensation = -(pelvisPitch + deltaHipRx + deltaKnee) * levelAnkle;
  const targetAnkle = clamp(flatCompensation + anklePitch, -0.88, 0.88);
  const targetToes = clamp(toeBend, -0.65, 0.45);

  const w = clamp(weight, 0, 1);
  bones.hip.rotation.x = bones.hip.rotation.x * (1 - w) + deltaHipRx * w;
  bones.hip.rotation.z = bones.hip.rotation.z * (1 - w) + deltaHipRz * w;
  bones.shin.rotation.x = bones.shin.rotation.x * (1 - w) + deltaKnee * w;
  bones.foot.rotation.x = bones.foot.rotation.x * (1 - w) + targetAnkle * w;
  bones.toes.rotation.x = bones.toes.rotation.x * (1 - w) + (grounded ? targetToes : targetToes - 0.08) * w;

  _tmpVec3.set(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.hip.parent) {
    bones.hip.parent.localToWorld(_tmpVec3);
  }
  return { error: sol.error, worldTarget: [_tmpVec3.x, _tmpVec3.y, _tmpVec3.z] };
}

/** Aplica controle aerodinâmico Figura-8 para braço-asa (`armMode === 'asa'`) com dobramento real no upstroke! */
function applyWingArmIk(
  bones: ArmRigBones,
  animId: AnimationId,
  time: number,
  wf: WeightIkFactors,
  airborne: boolean,
  wingType?: WingType,
): { error: number; worldTarget: Vec3 } {
  const s = bones.sideSign;
  const freq = (airborne ? 1.05 : animId === 'correr' ? 1.55 : animId === 'caminhar' ? 0.95 : 0.42) * wf.speed;
  const effort = 1 + wf.heavy * 0.16;

  if (airborne || animId === 'voo' || animId === 'pular') {
    const stroke = evaluateWingFigure8Stroke((time * freq) % 1, wingType ?? 'penas', effort);
    bones.shoulder.rotation.set(
      0.16 + stroke.pitch,
      -s * (0.08 + stroke.sweep * 0.55),
      s * (0.24 + stroke.flap * 0.95),
    );
    // Upstroke dobra o antebraço/punho da asa reduzindo o arrasto aerodinâmico!
    bones.forearm.rotation.set(0, 0, -s * (0.1 + stroke.fold * 0.85));
    bones.hand.rotation.set(stroke.pitch * 0.4, 0, -s * (stroke.fold * 0.5));
  } else if (animId === 'combate' || animId === 'investida') {
    const env = evaluateStrikeEnvelope((time * 1.15 * wf.speed) % 1);
    bones.shoulder.rotation.set(
      -0.25 * env.windup + 0.42 * env.strike,
      s * (-0.28 * env.windup + 0.45 * env.strike),
      s * (0.58 + env.windup * 0.35 - env.strike * 0.45),
    );
    bones.forearm.rotation.set(0, 0, s * (-0.35 * env.windup + 0.15 * env.strike));
    bones.hand.rotation.set(0, 0, 0);
  } else if (animId === 'correr' || animId === 'caminhar') {
    const stroke = evaluateWingFigure8Stroke((time * freq) % 1, wingType ?? 'penas', animId === 'correr' ? 0.72 : 0.28);
    const spread = animId === 'correr' ? 0.48 : 0.18;
    bones.shoulder.rotation.set(0.14 + stroke.pitch * 0.5, -s * (0.12 + stroke.sweep * 0.35), s * (spread + stroke.flap * 0.55));
    bones.forearm.rotation.set(0, 0, -s * (animId === 'correr' ? 0.2 + stroke.fold * 0.4 : 0.38));
    bones.hand.rotation.set(0, 0, 0);
  } else {
    const breath = Math.sin(time * 2.0 * wf.speed);
    bones.shoulder.rotation.set(0.12, -s * 0.18, -s * (0.16 - breath * 0.04));
    bones.forearm.rotation.set(0, 0, -s * 0.32);
    bones.hand.rotation.set(0, 0, 0);
  }

  _tmpVec3.set(0, 0, 0);
  bones.hand.getWorldPosition(_tmpVec3);
  return { error: 0, worldTarget: [_tmpVec3.x, _tmpVec3.y, _tmpVec3.z] };
}

/** Aplica a solução analítica 2-Bone IK a um braço (ombro -> cotovelo -> punho), respeitando pata/knuckle-walk/armas. */
function applyTwoBoneIkToArm(
  bones: ArmRigBones,
  targetOffsetFromRestHand: Vec3,
  pole: Vec3,
  weight: number,
  isQuadPaw = false,
  chestPitchSum = 0,
  knuckleGround = false,
  wristPitch = 0,
  groundAlignRig?: CharacterRig,
  quadGrounded = false,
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

  let localTarget: Vec3;
  if (groundAlignRig && isQuadPaw && bones.shoulder.parent && groundAlignRig.baseChestPos) {
    const holder = bones.shoulder.parent;
    _ikGroundVec.set(restHand[0], restHand[1], restHand[2]).multiply(holder.scale);
    if (holder !== groundAlignRig.chestAnchor) {
      _ikGroundVec.applyQuaternion(holder.quaternion).add(holder.position);
    }
    _ikGroundVec.add(groundAlignRig.baseChestPos).add(groundAlignRig.basePelvisPos);
    _ikGroundVec.x += targetOffsetFromRestHand[0];
    _ikGroundVec.y += quadGrounded ? 0 : Math.max(0, targetOffsetFromRestHand[1]);
    _ikGroundVec.z += targetOffsetFromRestHand[2];
    groundAlignRig.root.localToWorld(_ikGroundVec);
    holder.worldToLocal(_ikGroundVec);
    localTarget = [_ikGroundVec.x, _ikGroundVec.y, _ikGroundVec.z];
  } else {
    localTarget = [
      restHand[0] + targetOffsetFromRestHand[0],
      restHand[1] + targetOffsetFromRestHand[1],
      restHand[2] + targetOffsetFromRestHand[2],
    ];
  }

  const sol = solveTwoBoneIK([0, 0, 0], localTarget, pole, l1, l2, 0.005);
  const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
  const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
  const { rx: shRx, rz: shRz } = upperLimbEulerFromDir(u);
  const solvedElbow = signedSagittalBend(u, v);

  const deltaShRx = clamp(shRx - restShRx, -2.1, 1.85);
  const deltaShRz = clamp(shRz - restShRz, -1.25, 1.25);
  const deltaElbow = clamp(solvedElbow - restElbow, -2.25, 0.45);

  const w = clamp(weight, 0, 1);
  bones.shoulder.rotation.x = bones.shoulder.rotation.x * (1 - w) + deltaShRx * w;
  bones.shoulder.rotation.z = bones.shoulder.rotation.z * (1 - w) + deltaShRz * w;
  bones.forearm.rotation.x = bones.forearm.rotation.x * (1 - w) + deltaElbow * w;

  if (isQuadPaw) {
    // Pata dianteira quadrúpede: plana no apoio + rolagem suave em toe-off / swing (zero torção lateral!)
    const flatWrist = -(chestPitchSum + bones.shoulder.rotation.x + bones.forearm.rotation.x) + wristPitch;
    bones.hand.rotation.set(clamp(flatWrist, -0.95, 0.95), 0, 0);
    bones.thumb.rotation.set(0, 0, 0);
    bones.index.rotation.set(clamp(-wristPitch * 0.65, -0.35, 0.25), 0, 0);
    bones.middle.rotation.set(0, 0, 0);
    bones.ring.rotation.set(0, 0, 0);
    bones.pinky.rotation.set(0, 0, 0);
  } else if (knuckleGround) {
    // Knuckle-walk de símio: punho travado verticalmente suportando o tronco sobre os nós dos dedos curvados!
    const flatKnuckle = -(chestPitchSum + bones.shoulder.rotation.x + bones.forearm.rotation.x) * 0.78 + 0.14 + wristPitch * 0.4;
    bones.hand.rotation.set(clamp(flatKnuckle, -0.78, 0.78), 0, 0);
    const s = bones.sideSign;
    bones.index.rotation.set(0, 0, -s * 0.98);
    bones.middle.rotation.set(0, 0, -s * 1.02);
    bones.ring.rotation.set(0, 0, -s * 1.04);
    bones.pinky.rotation.set(0, 0, -s * 1.06);
  }

  _tmpVec3.set(sol.end[0], sol.end[1], sol.end[2]);
  if (bones.shoulder.parent) {
    bones.shoulder.parent.localToWorld(_tmpVec3);
  }
  return { error: sol.error, worldTarget: [_tmpVec3.x, _tmpVec3.y, _tmpVec3.z] };
}

/**
 * Solucionador IK tetrapodal alternado real de 8 pernas para aracnídeos (`aranha` / escorpião):
 * - Dois tetrapódios entrelaçados (Grupo A: L0, R1, L2, R3 vs Grupo B: R0, L1, R2, L3) com leve atraso
 *   metacrônico (0.05 por par) garantindo polígono de suporte estável o tempo todo!
 * - Patas dianteiras alcançam mais à frente; traseiras empurram mais para trás; salto estende todas as 8 patas.
 */
function applySpiderMultiLegIk(
  legL: LegRigBones | undefined,
  legR: LegRigBones | undefined,
  animId: AnimationId,
  time: number,
  wf: WeightIkFactors,
): { chains: number; lockedL: boolean; lockedR: boolean } {
  const applySide = (bones: LegRigBones | undefined, isRight: boolean): { count: number; groundedAny: boolean } => {
    if (!bones?.multiLegs || bones.multiLegs.length < 4) return { count: 0, groundedAny: false };
    const s = bones.sideSign;
    // Tetrapodia alternada verdadeira com micro-defasagem metacrônica (L0,R1,L2,R3 vs R0,L1,R2,L3)
    const phasesL = [0.0, 0.55, 0.1, 0.65];
    const phasesR = [0.5, 0.05, 0.6, 0.15];
    const phaseTable = isRight ? phasesR : phasesL;

    const isRun = animId === 'correr' || animId === 'investida';
    const isWalk = animId === 'caminhar';
    const isMoving = isRun || isWalk;
    const isJump = animId === 'pular';
    const isAirborne = animId === 'voo';
    const freq = (isRun ? 2.35 : isWalk ? 1.55 : 0.65) * wf.speed;
    const duty = clamp((isRun ? 0.48 : 0.6) + wf.dutyBoost * 0.6, 0.4, 0.78);
    const sweepMax = (isMoving ? (isRun ? 0.64 : 0.48) : 0.05) * Math.max(0.85, wf.strideScale);
    const liftMax = (isMoving ? (isRun ? 0.56 : 0.44) : 0.03) * Math.max(0.82, wf.stepHeightScale);
    const squatRoll = -wf.heavy * 0.07 - wf.overload * 0.06;

    bones.hip.rotation.set(0, 0, 0);
    let groundedAny = false;

    for (let i = 0; i < bones.multiLegs.length; i += 1) {
      const lb = bones.multiLegs[i]!;
      const u = (((time * freq + phaseTable[i % 4]!) % 1) + 1) % 1;
      const pairReachBias = (1.5 - i) * 0.09; // dianteiras puxam à frente, traseiras empurram atrás

      if (isAirborne) {
        const flutter = Math.sin(time * 7.2 * wf.speed + i * 1.1 + (isRight ? Math.PI : 0));
        lb.rotation.set(0.18, -s * (0.12 + flutter * 0.07), -s * (0.34 + flutter * 0.09));
      } else if (isJump) {
        const cyc = (time * 0.72 * wf.speed) % 1;
        if (cyc < 0.24) {
          // Agachamento hidráulico comprimindo as 8 patas antes do bote!
          const c = Math.sin((cyc / 0.24) * Math.PI);
          groundedAny = true;
          lb.rotation.set(pairReachBias * 0.5, 0, s * (squatRoll - c * 0.24));
        } else if (cyc < 0.76) {
          // Bote aéreo de aranha saltadora: patas dianteiras esticam à frente, traseiras esticam atrás!
          const air = Math.sin(((cyc - 0.24) / 0.52) * Math.PI);
          lb.rotation.set(-0.26 * air, -s * (i < 2 ? 0.38 : -0.34) * air, s * (0.18 - 0.36 * air));
        } else {
          // Aterrissagem amortecida nas 8 patas
          const land = Math.sin(((cyc - 0.76) / 0.24) * Math.PI);
          groundedAny = true;
          lb.rotation.set(0, 0, s * (squatRoll - land * 0.2));
        }
      } else if (animId === 'combate' && i === 0) {
        // Par dianteiro erguido em postura de ameaça + estocada rápida
        const env = evaluateStrikeEnvelope((time * 1.15 * wf.speed + (isRight ? 0.45 : 0)) % 1);
        lb.rotation.set(-0.46 - env.windup * 0.28 + env.strike * 0.44, s * (0.28 + env.strike * 0.26), s * (0.62 + env.windup * 0.28 - env.strike * 0.22));
      } else if (u < duty || !isMoving) {
        groundedAny = true;
        const frac = isMoving ? u / duty : 0.5 + Math.sin(time * 1.6 + i * 1.2 + (isRight ? 1.5 : 0)) * 0.05;
        const sweep = sweepMax * (1 - 2 * frac);
        const brace = animId === 'defesa' ? -0.18 : 0;
        // Micro-compressão hidráulica no início do apoio
        const loadDip = isMoving && frac < 0.22 ? -Math.sin((frac / 0.22) * Math.PI) * 0.065 * (1 + wf.heavy) : 0;
        lb.rotation.set(pairReachBias * sweep, -s * sweep, s * (squatRoll + brace + loadDip));
      } else {
        const frac = (u - duty) / Math.max(0.05, 1 - duty);
        const smooth = frac * frac * (3 - 2 * frac);
        const sweep = -sweepMax + 2 * sweepMax * smooth;
        const omt = 1 - frac;
        const lift = clamp((frac * frac * omt * omt * omt) / 0.03456, 0, 1) * liftMax;
        lb.rotation.set(pairReachBias * sweep * 0.75, -s * sweep, s * (lift + squatRoll * 0.2));
      }
    }
    return { count: bones.multiLegs.length, groundedAny };
  };

  const l = applySide(legL, false);
  const r = applySide(legR, true);
  return { chains: l.count + r.count, lockedL: l.groundedAny, lockedR: r.groundedAny };
}

/**
 * Solucionador IK equino de 4 patas (2 cadeias 2-Bone reais por lado) para `centauro`:
 * - Caminhada (`caminhar`): Trote diagonal equino de 2 tempos (LF+RR = 0.0, RF+LR = 0.5).
 * - Corrida (`correr`): Galope equino de 4 tempos (LR = 0.0, RR = 0.18, LF = 0.52, RF = 0.68) com suspensão aérea!
 * - Compensação contínua de solo (zero popping!) e polos anatômicos corretos (+Z na dianteira, -Z na traseira).
 */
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
  const freq = (isRun ? 1.9 : isWalk ? 1.25 : 0.72) * Math.max(0.86, wf.speed);
  const duty = clamp((isRun ? 0.36 : 0.54) + wf.dutyBoost * 0.55, 0.28, 0.74);
  const strideZ = (isRun ? 0.42 : isWalk ? 0.28 : 0.03) * Math.max(0.88, wf.strideScale);
  const stepH = (isRun ? 0.28 : isWalk ? 0.17 : 0.012) * Math.max(0.85, wf.stepHeightScale);
  const groundCompY = -pelvisYOffset;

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
    const upperRest: Vec3 = [kneeBone.position.x, kneeBone.position.y, kneeBone.position.z];
    const l1 = Math.max(0.18, len3(upperRest));
    const l2 = 0.34;
    const restFootY = -(l1 + l2);
    let target: Vec3;
    let grounded = false;

    if (isAirborne) {
      const flutter = Math.sin(time * 4.2 * wf.speed + phaseOffset * Math.PI * 2) * 0.045;
      target = [sideSign * 0.02, restFootY + 0.18 + flutter, isRear ? -0.18 : 0.12];
    } else if (isJump) {
      const cyc = (time * 0.72 * wf.speed) % 1;
      const inAir = cyc >= 0.22 && cyc < 0.78;
      if (inAir) {
        const s = (cyc - 0.22) / 0.56;
        const tuck = 4 * s * (1 - s) * 0.24;
        target = [sideSign * 0.02, restFootY + tuck, isRear ? -0.16 : 0.2];
      } else {
        grounded = true;
        target = [sideSign * 0.02, restFootY + Math.max(-0.08, groundCompY), isRear ? -0.04 : 0.05];
      }
    } else if (isWalk || isRun) {
      const ft = evaluateFootLockCycle((time * freq + phaseOffset) % 1, duty, strideZ, stepH, sideSign * 0.015, true);
      grounded = ft.grounded;
      target = [ft.offset[0], restFootY + groundCompY + ft.offset[1], ft.offset[2]];
    } else {
      grounded = true;
      const stanceZ = animId === 'combate' || animId === 'defesa' ? (isRear ? -0.09 : 0.09) : 0;
      target = [sideSign * 0.02, restFootY + Math.max(-0.06, groundCompY), stanceZ];
    }

    const pole: Vec3 = [sideSign * 0.04, restFootY * 0.45, isRear ? -0.5 : 0.52];
    const sol = solveTwoBoneIK([0, 0, 0], target, pole, l1, l2, 0.005);
    const u = norm3(sub3(sol.mid, sol.root), [0, -1, 0]);
    const v = norm3(sub3(sol.end, sol.mid), [0, -1, 0]);
    const { rx, rz } = upperLimbEulerFromDir(u);
    const kneeBend = signedSagittalBend(u, v);
    hipBone.rotation.set(clamp(rx, -1.25, 1.25), 0, clamp(rz, -0.35, 0.35));
    kneeBone.rotation.set(clamp(kneeBend, -1.15, 1.38), 0, 0);
    chains += 1;
    totalErr += sol.error;
    return grounded;
  };

  if (legL?.multiLegs && legL.multiLegs.length >= 4) {
    legL.hip.rotation.set(0, 0, 0);
    const gF = solveOneEquineLeg(legL.multiLegs[0]!, legL.multiLegs[1]!, 1, isRun ? 0.52 : 0.0, false);
    const gR = solveOneEquineLeg(legL.multiLegs[2]!, legL.multiLegs[3]!, 1, isRun ? 0.0 : 0.5, true);
    lockedL = gF || gR;
  }
  if (legR?.multiLegs && legR.multiLegs.length >= 4) {
    legR.hip.rotation.set(0, 0, 0);
    const gF = solveOneEquineLeg(legR.multiLegs[0]!, legR.multiLegs[1]!, -1, isRun ? 0.68 : 0.5, false);
    const gR = solveOneEquineLeg(legR.multiLegs[2]!, legR.multiLegs[3]!, -1, isRun ? 0.18 : 0.0, true);
    lockedR = gF || gR;
  }
  return { chains, err: totalErr, lockedL, lockedR };
}

/**
 * Aplica onda viajante carangiforme (nado de tubarão/golfinho) ou chicote fluido às 5 vértebras da cauda:
 * Evita que a cauda balance como uma barra rígida em nado aquático ou corrida!
 */
function applyTravelingWaveToTail(
  rig: CharacterRig,
  phase: number,
  yawAmp: number,
  pitchBias: number,
  pitchWaveAmp: number,
  phaseLag = 0.85,
  weight = 0.95,
): { error: number; worldTarget: Vec3 } | null {
  if (!rig.tail || rig.tail.chain.length < 5) return null;
  const envelope = [0.22, 0.42, 0.68, 0.92, 1.15];
  const w = clamp(weight, 0, 1);
  for (let i = 0; i < 5; i += 1) {
    const b = rig.tail.chain[i]!;
    const env = envelope[i]!;
    const yaw = Math.sin(phase - i * phaseLag) * yawAmp * env;
    const pitch = pitchBias * (1 - i * 0.12) + Math.cos(phase - i * phaseLag) * pitchWaveAmp * env;
    b.rotation.x = b.rotation.x * (1 - w) + clamp(pitch, -0.75, 0.75) * w;
    b.rotation.y = b.rotation.y * (1 - w) + clamp(yaw, -0.78, 0.78) * w;
  }
  const tipBone = rig.tail.chain[4]!;
  _tmpVec3.set(0, 0, -0.14);
  tipBone.localToWorld(_tmpVec3);
  return { error: 0, worldTarget: [_tmpVec3.x, _tmpVec3.y, _tmpVec3.z] };
}

/** Aplica o solucionador FABRIK às 5 vértebras da cauda buscando um alvo 3D suave no espaço local da raiz caudal. */
function applyFabrikToTail(
  rig: CharacterRig,
  targetLocal: Vec3,
  blendWeight: number,
): { error: number; worldTarget: Vec3 } | null {
  if (!rig.tail || rig.tail.chain.length < 5) return null;
  const chain = rig.tail.chain;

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
  _tmpVec3.set(tip[0], tip[1], tip[2]);
  rig.tail.root.localToWorld(_tmpVec3);
  return { error: sol.error, worldTarget: [_tmpVec3.x, _tmpVec3.y, _tmpVec3.z] };
}

/** True apenas quando o rig de perna tem uma cadeia 2-Bone articulada compatível. */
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
  readonly footL?: FootIkTarget | undefined;
  readonly footR?: FootIkTarget | undefined;
  readonly handL?: HandIkTarget | undefined;
  readonly handR?: HandIkTarget | undefined;
  readonly tailTarget?: Vec3 | undefined;
  readonly tailWeight: number;
  /** Quando definido, anima a cauda via onda viajante carangiforme/chicote (muito mais natural para nado e caudas fluidas!). */
  readonly tailWave?:
    | {
        readonly phase: number;
        readonly yawAmp: number;
        readonly pitchBias: number;
        readonly pitchWaveAmp: number;
        readonly phaseLag?: number | undefined;
      }
    | undefined;
  /** Quando definido, aplica batimento aerodinâmico Figura-8 real às asas dorsais `rig.wings`! */
  readonly wingStroke?:
    | {
        readonly phase: number;
        readonly intensity: number;
        readonly bankRoll: number;
      }
    | undefined;
  readonly pelvisOffset: Vec3;
  readonly pelvisPitch: number;
  readonly pelvisYaw: number;
  readonly pelvisRoll: number;
  readonly spinePitch: number;
  readonly spineYaw: number;
  readonly spineRoll?: number | undefined;
  readonly headPitch: number;
  readonly headYaw: number;
  readonly headRoll?: number | undefined;
  readonly stepPulseL: number;
  readonly stepPulseR: number;
  readonly airHeight: number;
  readonly preserveSpeciesLowerBody?: boolean | undefined;
  readonly knuckleWalk?: boolean | undefined;
  /** Impulso [0..1] de impacto no solo para disparar compressão hidráulica de 2ª ordem. */
  readonly impactImpulse?: number | undefined;
}

/**
 * Gera alvos IK de combate e ações com timing real (Antecipação -> Impacto -> Hit-Hold -> Follow-Through),
 * adaptados à arma equipada (`martelo`, `serra`, `broca`, `lamina`, `escudo`, `garra`, `punho`), espécie e peso!
 */
function buildActionArmsIk(
  animId: AnimationId,
  time: number,
  ctx: RigContext,
  wf: WeightIkFactors,
  airborne: boolean,
): {
  handL: HandIkTarget;
  handR: HandIkTarget;
  spineYaw: number;
  pelvisYaw: number;
  spinePitchBoost: number;
  spineRoll: number;
  pelvisZ: number;
  impactImpulse: number;
} {
  const lp = ctx.locomotionProfile;
  const isQuad = lp === 'quadrupede' && !airborne;
  const isApe = lp === 'macaco';
  const isSpider = lp === 'aranha' || lp === 'centopeia';
  const isAquatic = lp === 'aquatico';
  const torque = wf.recoilScale;

  if (animId === 'combate') {
    const cyc = (time * 1.05 * wf.speed) % 1;
    const env = evaluateStrikeEnvelope(cyc);
    const envAlt = evaluateStrikeEnvelope((cyc + 0.5) % 1);
    const primaryWeapon: MeleeWeaponKind = ctx.meleeRight !== 'escudo' ? ctx.meleeRight : ctx.meleeLeft;
    const leftShield = ctx.meleeLeft === 'escudo' || ctx.leftArmMode === 'escudo';
    const rightShield = ctx.meleeRight === 'escudo' || ctx.rightArmMode === 'escudo';

    if (isQuad) {
      // Patada feral com antecipação alta e rasgo rápido no solo!
      return {
        handL: {
          offset: [0.04, 0.02 + env.windup * 0.34 + env.strike * 0.08, 0.04 - env.windup * 0.08 + env.strike * 0.34],
          pole: [0.08, -0.22, -0.52],
          weight: 1,
          grounded: env.windup < 0.1 && env.strike < 0.1,
        },
        handR: { offset: [-0.04, 0.0, 0.02], pole: [-0.08, -0.3, -0.52], weight: 1, grounded: true },
        spineYaw: (-0.18 * env.windup + 0.32 * env.strike) * torque,
        pelvisYaw: -0.1 * env.windup + 0.18 * env.strike,
        spinePitchBoost: -0.14 * env.windup + 0.18 * env.strike,
        spineRoll: -0.12 * env.windup + 0.14 * env.strike,
        pelvisZ: -0.04 * env.windup + 0.1 * env.strike,
        impactImpulse: env.hold * 0.6,
      };
    }

    if (isApe) {
      // Esmagamento sísmico de gorila: ergue ambos os braços bem alto -> esmaga no chão com impacto!
      const liftY = 0.22 + env.windup * 0.52 - env.strike * 0.34;
      const reachZ = 0.2 - env.windup * 0.08 + env.strike * 0.36;
      return {
        handL: { offset: [0.18, liftY, reachZ], pole: [0.45, 0.1, -0.35], weight: 1 },
        handR: { offset: [-0.18, liftY, reachZ], pole: [-0.45, 0.1, -0.35], weight: 1 },
        spineYaw: Math.sin(cyc * Math.PI * 2) * 0.14 * torque,
        pelvisYaw: 0,
        spinePitchBoost: (-0.28 * env.windup + 0.38 * env.strike) * torque,
        spineRoll: 0,
        pelvisZ: -0.05 * env.windup + 0.11 * env.strike,
        impactImpulse: env.hold * 1.0,
      };
    }

    if (isSpider) {
      // Tesoura alternada veloz das pinças/pedipalpos
      return {
        handL: {
          offset: [0.16 - env.strike * 0.16, 0.32 + env.windup * 0.1, 0.28 - env.windup * 0.1 + env.strike * 0.34],
          pole: [0.42, -0.08, -0.35],
          weight: 0.96,
        },
        handR: {
          offset: [-0.16 + envAlt.strike * 0.16, 0.32 + envAlt.windup * 0.1, 0.28 - envAlt.windup * 0.1 + envAlt.strike * 0.34],
          pole: [-0.42, -0.08, -0.35],
          weight: 0.96,
        },
        spineYaw: (env.strike - envAlt.strike) * 0.18,
        pelvisYaw: 0,
        spinePitchBoost: 0.06 + (env.strike + envAlt.strike) * 0.08,
        spineRoll: 0,
        pelvisZ: (env.strike + envAlt.strike) * 0.05,
        impactImpulse: Math.max(env.hold, envAlt.hold) * 0.5,
      };
    }

    if (primaryWeapon === 'martelo') {
      // Martelo pesado: grande antecipação acima do ombro -> esmagamento vertical sísmico -> hit-hold!
      const mY = 0.26 + env.windup * 0.52 - env.strike * 0.32;
      const mZ = 0.22 - env.windup * 0.16 + env.strike * 0.38;
      return {
        handL: leftShield
          ? { offset: [-0.04, 0.34, 0.34], pole: [0.36, -0.1, -0.25], weight: 1 }
          : { offset: [0.18, 0.24 + env.windup * 0.16, 0.22 - env.strike * 0.08], pole: [0.36, -0.15, -0.42], weight: 0.94 },
        handR: { offset: [-0.06 - env.windup * 0.12, mY, mZ], pole: [-0.36, 0.18 * env.windup - 0.12, -0.36], weight: 1 },
        spineYaw: (-0.34 * env.windup + 0.48 * env.strike) * torque,
        pelvisYaw: -0.22 * env.windup + 0.3 * env.strike,
        spinePitchBoost: (-0.26 * env.windup + 0.36 * env.strike) * torque,
        spineRoll: 0.12 * env.windup - 0.16 * env.strike,
        pelvisZ: -0.05 * env.windup + 0.11 * env.strike,
        impactImpulse: env.hold * 1.0,
      };
    }

    if (primaryWeapon === 'broca') {
      // Broca: recolhe junto à cintura em espiral -> estocada linear explosiva com vibração de alta rotação!
      const vib = env.strike > 0.4 ? Math.sin(time * 42) * 0.015 : 0;
      return {
        handL: leftShield
          ? { offset: [-0.03, 0.35, 0.34], pole: [0.36, -0.12, -0.25], weight: 1 }
          : { offset: [0.16, 0.26, 0.22 - env.strike * 0.1], pole: [0.34, -0.16, -0.45], weight: 0.92 },
        handR: {
          offset: [-0.04 + vib, 0.28 + vib, 0.16 - env.windup * 0.24 + env.strike * 0.48],
          pole: [-0.34, -0.18, -0.48],
          weight: 1,
        },
        spineYaw: (-0.36 * env.windup + 0.42 * env.strike) * torque,
        pelvisYaw: -0.26 * env.windup + 0.28 * env.strike,
        spinePitchBoost: 0.06 + env.strike * 0.18,
        spineRoll: -0.08 * env.strike,
        pelvisZ: -0.06 * env.windup + 0.12 * env.strike,
        impactImpulse: env.hold * 0.7,
      };
    }

    if (primaryWeapon === 'lamina' || primaryWeapon === 'serra') {
      // Esgrima / Motosserra: guarda alta diagonal -> corte cruzado veloz -> recuperação elegante
      const revVib = primaryWeapon === 'serra' ? Math.sin(time * 38) * 0.012 * env.strike : 0;
      const slashX = -0.24 * env.windup + 0.34 * env.strike - 0.08 + revVib;
      const slashY = 0.3 + env.windup * 0.3 - env.strike * 0.22 + revVib;
      const slashZ = 0.22 - env.windup * 0.1 + env.strike * 0.38;
      return {
        handL: leftShield
          ? { offset: [-0.04, 0.34, 0.35], pole: [0.38, -0.12, -0.25], weight: 1 }
          : {
              offset: [0.16 - envAlt.strike * 0.18, 0.28 + envAlt.windup * 0.16, 0.24 + envAlt.strike * 0.22],
              pole: [0.36, -0.14, -0.42],
              weight: 0.95,
            },
        handR: { offset: [slashX, slashY, slashZ], pole: [-0.38, -0.05 + env.windup * 0.15, -0.38], weight: 1 },
        spineYaw: (-0.32 * env.windup + 0.52 * env.strike) * torque,
        pelvisYaw: -0.24 * env.windup + 0.36 * env.strike,
        spinePitchBoost: (-0.08 * env.windup + 0.2 * env.strike) * torque,
        spineRoll: 0.1 * env.windup - 0.14 * env.strike,
        pelvisZ: -0.04 * env.windup + 0.09 * env.strike,
        impactImpulse: env.hold * 0.65,
      };
    }

    // Boxe / Punhos / Garras: combo 1-2 (jab esquerdo + cruzado direito com rotação de quadril!)
    const jabL = envAlt.strike;
    const crossR = env.strike;
    return {
      handL: leftShield
        ? { offset: [-0.04, 0.34, 0.35], pole: [0.36, -0.12, -0.25], weight: 1 }
        : {
            offset: [0.12 - jabL * 0.08, 0.32 + envAlt.windup * 0.04, 0.26 - envAlt.windup * 0.12 + jabL * 0.36],
            pole: [0.36, -0.14, -0.42],
            weight: 0.98,
          },
      handR: rightShield
        ? { offset: [0.04, 0.34, 0.35], pole: [-0.36, -0.12, -0.25], weight: 1 }
        : {
            offset: [-0.12 + crossR * 0.1, 0.32 + env.windup * 0.05, 0.24 - env.windup * 0.14 + crossR * 0.4],
            pole: [-0.36, -0.14, -0.42],
            weight: 1,
          },
      spineYaw: (crossR * 0.42 - jabL * 0.34) * torque,
      pelvisYaw: (crossR * 0.28 - jabL * 0.22) * torque,
      spinePitchBoost: 0.08 + (crossR + jabL) * 0.1,
      spineRoll: (jabL - crossR) * 0.08,
      pelvisZ: (crossR + jabL) * 0.06,
      impactImpulse: Math.max(env.hold, envAlt.hold) * 0.55,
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
        ? { offset: [0.02, 0.0, 0.02], pole: [0.05, -0.3, -0.52], weight: 1, grounded: true }
        : aimL
          ? { offset: [0.04, 0.44 + recoilL * 0.07 * recDamp, 0.48 - recoilL * 0.13 * recDamp], pole: [0.28, -0.25, -0.35], weight: 1 }
          : { offset: [0.12, 0.24, 0.22], pole: [0.28, -0.2, -0.45], weight: 0.9 },
      handR: isQuad
        ? { offset: [-0.02, 0.0, 0.02], pole: [-0.05, -0.3, -0.52], weight: 1, grounded: true }
        : aimR
          ? { offset: [-0.04, 0.44 + recoilR * 0.07 * recDamp, 0.48 - recoilR * 0.13 * recDamp], pole: [-0.28, -0.25, -0.35], weight: 1 }
          : { offset: [-0.12, 0.24, 0.22], pole: [-0.28, -0.2, -0.45], weight: 0.9 },
      spineYaw: (recoilL - recoilR) * 0.06 * recDamp,
      pelvisYaw: aimR && !aimL ? -0.18 : aimL && !aimR ? 0.18 : 0,
      spinePitchBoost: -0.04 - (recoilL + recoilR) * 0.065 * recDamp,
      spineRoll: 0,
      pelvisZ: -(recoilL + recoilR) * 0.032 * recDamp,
      impactImpulse: Math.max(recoilL, recoilR) * 0.35,
    };
  }

  if (animId === 'defesa') {
    const brace = Math.sin(time * 2.1 * wf.speed) * 0.014;
    return {
      handL: isQuad
        ? { offset: [0.04, 0.0, 0.04], pole: [0.06, -0.3, -0.52], weight: 1, grounded: true }
        : { offset: [-0.05, 0.37 + brace, 0.36], pole: [0.38, -0.12, -0.25], weight: 1 },
      handR: isQuad
        ? { offset: [-0.04, 0.0, 0.04], pole: [-0.06, -0.3, -0.52], weight: 1, grounded: true }
        : { offset: [0.05, 0.32 - brace, 0.31], pole: [-0.38, -0.12, -0.25], weight: 1 },
      spineYaw: -0.16,
      pelvisYaw: 0.24,
      spinePitchBoost: 0.14,
      spineRoll: -0.05,
      pelvisZ: -0.025,
      impactImpulse: 0,
    };
  }

  // 'investida' ou 'ataque_cauda' com antecipação + estocada real
  const env = evaluateStrikeEnvelope((time * 1.1 * wf.speed) % 1);
  return {
    handL: isQuad
      ? { offset: [0.03, 0.0, -0.03 + env.strike * 0.08], pole: [0.06, -0.3, -0.52], weight: 1, grounded: true }
      : isAquatic
        ? { offset: [0.24, 0.14, -0.14 - env.strike * 0.16], pole: [0.38, -0.1, -0.5], weight: 0.9 }
        : { offset: [0.16, 0.2 + env.windup * 0.08, -0.1 - env.strike * 0.16], pole: [0.3, -0.2, -0.5], weight: 0.92 },
    handR: isQuad
      ? { offset: [-0.03, 0.0, -0.03 + env.strike * 0.08], pole: [-0.06, -0.3, -0.52], weight: 1, grounded: true }
      : isAquatic
        ? { offset: [-0.24, 0.14, -0.14 - env.strike * 0.16], pole: [-0.38, -0.1, -0.5], weight: 0.9 }
        : { offset: [-0.16, 0.2 + env.windup * 0.08, -0.1 - env.strike * 0.16], pole: [-0.3, -0.2, -0.5], weight: 0.92 },
    spineYaw: animId === 'ataque_cauda' ? (-0.28 * env.windup + 0.42 * env.strike) : 0,
    pelvisYaw: animId === 'ataque_cauda' ? (-0.2 * env.windup + 0.34 * env.strike) : 0,
    spinePitchBoost: -0.12 * env.windup + 0.32 * env.strike,
    spineRoll: 0,
    pelvisZ: -0.06 * env.windup + 0.16 * env.strike,
    impactImpulse: env.hold * 0.75,
  };
}

/**
 * Gera os alvos 3D biomecânicos no espaço do corpo adaptados à ESPÉCIE (`LocomotionProfile`),
 * ao PESO (`weightPhysics`) e ao MEIO (solo, ar, água)!
 */
export function computeIkTargets(animId: AnimationId, time: number, ctx: RigContext): IkPlan {
  const lp = ctx.locomotionProfile;
  const wf = computeWeightIkFactors(ctx);
  const hasTwoBoneLegs = supportsTwoBoneLegChain(ctx);

  // =========================================================================
  // 1. VOO REAL (animId === 'voo' OU perfis aéreos voo_alado / foguete / flutuante)
  //    Batimento Figura-8 aerodinâmico, sustentação acoplada ao downstroke, banking e pés recolhidos!
  // =========================================================================
  if (animId === 'voo' || lp === 'voo_alado' || lp === 'foguete' || lp === 'flutuante') {
    const isJet = lp === 'foguete' || ctx.flightMode === 'foguete';
    const isHover = lp === 'flutuante';
    const isSprint = animId === 'correr' || animId === 'investida';
    const isCruise = animId === 'caminhar' || animId === 'voo';
    const isHoverIdle = animId === 'parado' || animId === 'defesa';
    const isInsectWing = ctx.wingType === 'inseto' || ctx.wingType === 'elitro';

    const flapHz = (isInsectWing ? 4.4 : isSprint ? 1.72 : isCruise ? 1.42 : 0.88) * Math.max(0.85, wf.speed);
    const stroke = evaluateWingFigure8Stroke((time * flapHz) % 1, ctx.wingType, isSprint ? 1.25 : isCruise ? 1.12 : 0.78);
    // Sustentação aerodinâmica real: corpo sobe no pico do downstroke com atraso de fase de inércia!
    const heaveWave = stroke.liftImpulse;
    const bank = Math.sin(time * (isSprint ? 2.2 : 1.45) * wf.speed);

    const baseAlt =
      animId === 'voo'
        ? 0.46
        : isSprint
          ? 0.42
          : isCruise
            ? 0.34
            : animId === 'pular'
              ? 0.54
              : 0.22;
    const bobAmp = isJet || isHover ? 0.036 : isInsectWing ? 0.026 : 0.095;
    const alt = Math.max(0.14, (baseAlt + heaveWave * bobAmp) * wf.flightLiftScale);
    const forwardPitch =
      isSprint
        ? 0.54
        : animId === 'voo'
          ? isJet
            ? 0.44
            : isHover
              ? 0.2
              : 0.34
          : isCruise
            ? 0.32
            : isHoverIdle
              ? 0.08
              : 0.22;
    const pitchFlapCoupling = isJet || isHover ? 0 : -stroke.liftImpulse * 0.075;
    const bankRoll = -bank * (isSprint ? 0.26 : isCruise ? 0.16 : 0.06) * (1 - wf.heavy * 0.22);

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, true)
        : null;

    const tuckY = isSprint ? 0.24 : isCruise ? 0.17 : 0.11;
    const trailZ = isSprint ? -0.28 : isCruise ? -0.2 : -0.09;
    const legFlutter = Math.sin(time * flapHz * Math.PI * 2 - 0.9) * 0.045;
    const quadDragonAir = lp === 'quadrupede';

    const defaultHandL: HandIkTarget = quadDragonAir
      ? { offset: [0.06, 0.2 + legFlutter, -0.15], pole: [0.12, -0.2, -0.6], weight: 0.92, grounded: false }
      : {
          offset: [0.22 + bank * 0.03, 0.22 + heaveWave * 0.065, isSprint ? -0.16 : 0.08],
          pole: [0.36, -0.15, -0.5],
          weight: 0.9,
        };
    const defaultHandR: HandIkTarget = quadDragonAir
      ? { offset: [-0.06, 0.2 - legFlutter, -0.15], pole: [-0.12, -0.2, -0.6], weight: 0.92, grounded: false }
      : {
          offset: [-0.22 + bank * 0.03, 0.22 - heaveWave * 0.065, isSprint ? -0.16 : 0.08],
          pole: [-0.36, -0.15, -0.5],
          weight: 0.9,
        };

    return {
      ...(hasTwoBoneLegs
        ? {
            footL: {
              offset: [0.05, tuckY + legFlutter, trailZ],
              grounded: false,
              weight: 0.92,
              levelAnkle: 0.12,
              anklePitch: 0.36, // pés em ponta aerodinâmica para trás no voo!
              toeBend: 0.24,
            },
            footR: {
              offset: [-0.05, tuckY * 0.78 - legFlutter, trailZ - 0.07],
              grounded: false,
              weight: 0.92,
              levelAnkle: 0.12,
              anklePitch: 0.38,
              toeBend: 0.24,
            },
          }
        : {}),
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      tailWave: {
        phase: time * flapHz * Math.PI * 2 - 0.7,
        yawAmp: 0.15 + Math.abs(bank) * 0.14,
        pitchBias: -0.06,
        pitchWaveAmp: 0.11,
        phaseLag: 0.55,
      },
      tailWeight: 0.94,
      wingStroke: {
        phase: (time * flapHz) % 1,
        intensity: isSprint ? 1.25 : isCruise ? 1.12 : 0.72,
        bankRoll,
      },
      pelvisOffset: [bank * (isSprint ? 0.09 : 0.05), alt, actionArms?.pelvisZ ?? 0],
      pelvisPitch: forwardPitch + pitchFlapCoupling,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - bank * 0.12,
      pelvisRoll: bankRoll,
      spinePitch: (actionArms?.spinePitchBoost ?? 0.08) + (isSprint ? 0.12 : 0.04),
      spineYaw: actionArms?.spineYaw ?? bank * 0.08,
      spineRoll: actionArms?.spineRoll ?? bankRoll * 0.25,
      headPitch: -(forwardPitch + pitchFlapCoupling) * 0.85,
      headYaw: bank * 0.16,
      headRoll: -bankRoll * 0.55, // estabilização de horizonte da cabeça durante curvas!
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: clamp(alt / 0.55, 0.25, 1),
      preserveSpeciesLowerBody: !hasTwoBoneLegs,
      impactImpulse: actionArms?.impactImpulse ?? 0,
    };
  }

  // =========================================================================
  // 2. NADO AQUÁTICO CARANGIFORME (`aquatico`: tubarão hidrojato, sereia, nadador)
  //    Flutuação limpa no meio d'água (sem mergulhar no chão!), onda S-carangiforme cabeça->cauda e braçada fluida!
  // =========================================================================
  if (lp === 'aquatico') {
    const isSprint = animId === 'correr' || animId === 'investida';
    const isSwim = animId === 'caminhar' || isSprint;
    const isJump = animId === 'pular';
    const swimFreq = (isSprint ? 6.4 : isSwim ? 4.4 : 2.3) * Math.max(0.85, wf.speed);
    const phase = time * swimFreq;
    const wave = Math.sin(phase);
    const cosW = Math.cos(phase);
    const breachCycle = isJump ? Math.max(0, Math.sin(time * 3.6 * wf.speed)) : 0;
    // Altura hidrodinâmica real em suspensão (nunca afunda a cabeça no grid do solo!)
    const buoyancyY =
      (isJump ? 0.34 * breachCycle + 0.38 : isSprint ? 0.44 : isSwim ? 0.42 : 0.28) * Math.max(0.85, wf.flightLiftScale);
    const torpedoPitch = isJump
      ? 0.22 - breachCycle * 0.42
      : isSprint
        ? 0.56
        : isSwim
          ? 0.38
          : animId === 'defesa'
            ? 0.1
            : 0.14;

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, true)
        : null;

    const kickAmp = (isSprint ? 0.26 : isSwim ? 0.2 : 0.08) * Math.max(0.85, wf.strideScale);
    // Braçada peitoral hidrodinâmica ampla e legível (estilo nado peito/nadadeira)
    const strokeCycle = Math.sin(phase * 0.65);
    const strokeSpread = 0.5 + 0.5 * Math.cos(phase * 0.65);
    const defaultHandL: HandIkTarget = {
      offset: [
        0.26 + strokeSpread * 0.14,
        0.2 + cosW * 0.06,
        isSprint ? -0.14 + strokeCycle * 0.14 : 0.12 + strokeCycle * 0.24,
      ],
      pole: [0.48, -0.04, -0.45],
      weight: 0.94,
    };
    const defaultHandR: HandIkTarget = {
      offset: [
        -0.26 - strokeSpread * 0.14,
        0.2 - cosW * 0.06,
        isSprint ? -0.14 + strokeCycle * 0.14 : 0.12 + strokeCycle * 0.24,
      ],
      pole: [-0.48, -0.04, -0.45],
      weight: 0.94,
    };

    return {
      ...(hasTwoBoneLegs
        ? {
            footL: {
              offset: [0.06, 0.16 + wave * kickAmp * 0.85, -0.22 + wave * kickAmp],
              grounded: false,
              weight: 0.94,
              levelAnkle: 0.06,
              anklePitch: 0.48 + cosW * 0.18, // pés esticados como nadadeiras!
              toeBend: 0.26,
            },
            footR: {
              offset: [-0.06, 0.16 - wave * kickAmp * 0.85, -0.22 - wave * kickAmp],
              grounded: false,
              weight: 0.94,
              levelAnkle: 0.06,
              anklePitch: 0.48 - cosW * 0.18,
              toeBend: 0.26,
            },
          }
        : {}),
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      tailWave: {
        phase,
        yawAmp: isSprint ? 0.48 : isSwim ? 0.38 : 0.18,
        pitchBias: -0.04,
        pitchWaveAmp: isJump ? 0.16 : 0.05,
        phaseLag: 0.85,
      },
      tailWeight: 0.98,
      pelvisOffset: [wave * (isSprint ? 0.065 : 0.045), buoyancyY + Math.sin(time * 2.1 * wf.speed) * 0.035, actionArms?.pelvisZ ?? 0],
      pelvisPitch: torpedoPitch,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - wave * (isSprint ? 0.26 : 0.18),
      pelvisRoll: wave * (isSprint ? 0.2 : 0.12),
      spinePitch: (actionArms?.spinePitchBoost ?? 0.04) + (isSprint ? 0.06 : 0),
      spineYaw: (actionArms?.spineYaw ?? 0) + Math.sin(phase + 0.65) * (isSprint ? 0.28 : 0.2),
      headPitch: -(torpedoPitch + (isSprint ? 0.06 : 0.04)) * 0.94, // cabeça nivelada olhando à frente!
      headYaw: -wave * 0.18, // contra-estabilização visual da ondulação carangiforme
      headRoll: -wave * 0.09,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: clamp(buoyancyY / 0.55, 0.32, 0.92),
      preserveSpeciesLowerBody: !hasTwoBoneLegs,
      impactImpulse: actionArms?.impactImpulse ?? 0,
    };
  }

  // =========================================================================
  // 3. RODAS & MONORRODA (`rodas`) + TANQUE (`tanque`)
  // =========================================================================
  if (lp === 'rodas' || lp === 'tanque') {
    const isWheels = lp === 'rodas';
    const isRun = animId === 'correr' || animId === 'investida';
    const isWalk = animId === 'caminhar';
    const isJump = animId === 'pular';
    const carve = Math.sin(time * (isRun ? 4.2 : 2.4) * wf.speed);
    const rumble = Math.sin(time * (isRun ? 24 : 15)) * (isWheels ? 0.004 : 0.007);

    let yOff = wf.squatDrop * 0.6 + rumble;
    let air = 0;
    let jumpImpact = 0;
    if (isJump) {
      const cyc = (time * 0.74 * wf.speed) % 1;
      if (cyc < 0.22) yOff -= Math.sin((cyc / 0.22) * Math.PI) * 0.12;
      else if (cyc < 0.76) {
        const s = (cyc - 0.22) / 0.54;
        air = 4 * s * (1 - s);
        yOff += air * (isWheels ? 0.44 : 0.22) * wf.jumpScale;
      } else {
        const s = (cyc - 0.76) / 0.24;
        jumpImpact = Math.sin(s * Math.PI);
        yOff -= jumpImpact * 0.13 * wf.recoilScale;
      }
    }

    const actionArms =
      animId === 'combate' || animId === 'disparar' || animId === 'defesa' || animId === 'investida'
        ? buildActionArmsIk(animId, time, ctx, wf, false)
        : null;

    const leanPitch = isWheels ? (isRun ? 0.3 : isWalk ? 0.15 : 0.04) : isRun ? 0.1 : 0.03;
    const roll = isWheels && (isWalk || isRun) ? -carve * (isRun ? 0.24 : 0.14) : 0;

    return {
      handL:
        actionArms?.handL ??
        (isWheels && (isWalk || isRun)
          ? { offset: [0.18, 0.18 + Math.abs(carve) * 0.06, isRun ? -0.2 : 0.04 - carve * 0.2], pole: [0.34, -0.18, -0.5], weight: 0.94 }
          : { offset: [0.1, 0.18 + rumble * 2, 0.16], pole: [0.28, -0.22, -0.45], weight: 0.9 }),
      handR:
        actionArms?.handR ??
        (isWheels && (isWalk || isRun)
          ? { offset: [-0.18, 0.18 + Math.abs(carve) * 0.06, isRun ? -0.2 : 0.04 + carve * 0.2], pole: [-0.34, -0.18, -0.5], weight: 0.94 }
          : { offset: [-0.1, 0.18 - rumble * 2, 0.16], pole: [-0.28, -0.22, -0.45], weight: 0.9 }),
      tailWave: {
        phase: time * (isRun ? 6.5 : 3.2) * wf.speed,
        yawAmp: isWheels ? 0.22 : 0.12,
        pitchBias: 0.04,
        pitchWaveAmp: 0.05,
      },
      tailWeight: 0.88,
      pelvisOffset: [isWheels && (isWalk || isRun) ? carve * (isRun ? 0.11 : 0.065) : 0, yOff, actionArms?.pelvisZ ?? 0],
      pelvisPitch: leanPitch,
      pelvisYaw: (actionArms?.pelvisYaw ?? 0) - (isWheels && (isWalk || isRun) ? carve * 0.14 : 0),
      pelvisRoll: roll,
      spinePitch: (actionArms?.spinePitchBoost ?? 0.06) + leanPitch * 0.45,
      spineYaw: (actionArms?.spineYaw ?? 0) + (isWheels && (isWalk || isRun) ? carve * 0.14 : 0),
      spineRoll: actionArms?.spineRoll ?? 0,
      headPitch: -leanPitch * 0.85,
      headYaw: isWheels && (isWalk || isRun) ? -carve * 0.1 : Math.sin(time * 0.9) * 0.14,
      headRoll: -roll * 0.55,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: air,
      preserveSpeciesLowerBody: true,
      impactImpulse: Math.max(jumpImpact, actionArms?.impactImpulse ?? 0),
    };
  }

  // =========================================================================
  // 4. ARANHA (`aranha`), CENTOPEIA (`centopeia`), CENTAURO (`centauro`),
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
    let zOff = actionArms?.pelvisZ ?? 0;
    let air = 0;
    let jumpImpact = 0;
    let speciesPitch = 0.04;
    let speciesRoll = 0;

    if (lp === 'cobra') {
      // Serpente: NUNCA salta reto como bípede! No 'pular' (Bote de Serpente), enrola para trás e dá bote veloz à frente!
      speciesPitch = 0;
      if (isJump) {
        const env = evaluateStrikeEnvelope((time * 0.88 * wf.speed) % 1);
        yOff = 0.04 * env.windup + 0.07 * env.strike;
        zOff += -0.14 * env.windup + 0.28 * env.strike;
        air = env.strike * 0.3;
      }
    } else if (lp === 'tentaculos') {
      // Polvo/Kraken: em corrida vira torpedo a jato horizontal; em salto dá impulso vertical de sifão!
      if (isRun) {
        speciesPitch = 0.68;
        yOff += 0.14 + Math.sin(phase) * 0.04 * wf.flightLiftScale;
        zOff += Math.cos(phase) * 0.06;
        air = 0.45;
      } else if (isJump) {
        const cyc = (time * 0.72 * wf.speed) % 1;
        const s = cyc < 0.22 ? 0 : cyc < 0.78 ? (cyc - 0.22) / 0.56 : 0;
        air = 4 * s * (1 - s);
        yOff += 0.08 + air * 0.48 * wf.jumpScale;
        speciesPitch = -0.12 * air;
      } else {
        yOff += 0.06 + Math.sin(phase * 0.5) * 0.035 * wf.flightLiftScale;
        speciesPitch = isWalk ? 0.16 : 0.05;
      }
    } else if (lp === 'centauro') {
      if (isJump) {
        const cyc = (time * 0.72 * wf.speed) % 1;
        if (cyc < 0.22) {
          yOff -= Math.sin((cyc / 0.22) * Math.PI) * 0.14;
          speciesPitch = 0.16;
        } else if (cyc < 0.78) {
          const s = (cyc - 0.22) / 0.56;
          air = 4 * s * (1 - s);
          yOff += air * 0.52 * wf.jumpScale;
          // Empinada equina na subida -> queda dianteira na descida!
          speciesPitch = -0.28 * Math.cos(s * Math.PI);
        } else {
          jumpImpact = Math.sin(((cyc - 0.78) / 0.22) * Math.PI);
          yOff -= jumpImpact * 0.13 * wf.recoilScale;
          speciesPitch = 0.14 * jumpImpact;
        }
      } else if (isRun) {
        // Galope equino: balanço rítmico de gangorra (rocking-horse pitch) + suspensão aérea expressiva!
        yOff += Math.max(0, Math.cos(phase)) * 0.125 * Math.max(0.85, wf.jumpScale) - 0.035;
        speciesPitch = 0.04 + Math.sin(phase) * 0.19;
        speciesRoll = Math.cos(phase) * 0.065;
      } else if (isWalk) {
        // Trote diagonal: duplo-bob leve
        yOff += Math.abs(Math.sin(phase)) * 0.034 - 0.02;
        speciesPitch = 0.03;
        speciesRoll = Math.sin(phase) * 0.055;
      }
    } else if (lp === 'aranha') {
      if (isJump) {
        const cyc = (time * 0.72 * wf.speed) % 1;
        if (cyc < 0.24) {
          yOff -= Math.sin((cyc / 0.24) * Math.PI) * 0.12;
          speciesPitch = 0.14;
        } else if (cyc < 0.76) {
          const s = (cyc - 0.24) / 0.52;
          air = 4 * s * (1 - s);
          yOff += air * 0.46 * wf.jumpScale;
          speciesPitch = -0.2 * Math.cos(s * Math.PI);
        } else {
          jumpImpact = Math.sin(((cyc - 0.76) / 0.24) * Math.PI);
          yOff -= jumpImpact * 0.12 * wf.recoilScale;
        }
      } else if (isWalk || isRun) {
        yOff += Math.sin(phase * 2) * (isRun ? 0.038 : 0.026) - 0.018;
        speciesRoll = Math.sin(phase) * (isRun ? 0.085 : 0.065);
        speciesPitch = (isRun ? 0.1 : 0.04) + Math.cos(phase * 2) * 0.045;
      }
    }

    const isScorpion = ctx.tailAttackKind === 'escorpiao';
    const tailEnv = evaluateStrikeEnvelope((time * 1.15 * wf.speed) % 1);
    const tailTarget: Vec3 | undefined =
      animId === 'ataque_cauda' && isScorpion
        ? [0, 0.52 + tailEnv.windup * 0.16 - tailEnv.strike * 0.1, -0.18 - tailEnv.windup * 0.12 + tailEnv.strike * 0.56]
        : animId === 'ataque_cauda'
          ? [(-0.42 * tailEnv.windup + 0.52 * tailEnv.strike), 0.16 + tailEnv.strike * 0.1, -0.3 + tailEnv.strike * 0.28]
          : isScorpion
            ? [Math.sin(phase * 0.5) * 0.08, 0.44 + Math.cos(phase) * 0.05, -0.22]
            : undefined;

    const spiderGuard = lp === 'aranha' || lp === 'centopeia';
    const isCentaur = lp === 'centauro';
    const defaultHandL: HandIkTarget = spiderGuard
      ? { offset: [0.18, 0.28 + Math.sin(phase) * 0.06, 0.3 + Math.cos(phase) * 0.06], pole: [0.4, -0.08, -0.35], weight: 0.94 }
      : lp === 'tentaculos' && isRun
        ? { offset: [0.22, 0.16, -0.2], pole: [0.4, -0.1, -0.55], weight: 0.94 }
        : isCentaur
          ? {
              // Postura heróica de cavalaria: braços elevados e livres com contra-balanço de galope!
              offset: [0.18, 0.34 + Math.max(0, Math.sin(phase)) * 0.08, 0.24 - Math.cos(phase) * (isRun ? 0.22 : 0.12)],
              pole: [0.36, -0.16, -0.45],
              weight: 0.95,
            }
          : {
              offset: [0.14, 0.22 + Math.max(0, Math.sin(phase)) * 0.06, 0.16 - Math.cos(phase) * (isRun ? 0.24 : 0.14)],
              pole: [0.32, -0.2, -0.45],
              weight: 0.92,
            };
    const defaultHandR: HandIkTarget = spiderGuard
      ? { offset: [-0.18, 0.28 - Math.sin(phase) * 0.06, 0.3 - Math.cos(phase) * 0.06], pole: [-0.4, -0.08, -0.35], weight: 0.94 }
      : lp === 'tentaculos' && isRun
        ? { offset: [-0.22, 0.16, -0.2], pole: [-0.4, -0.1, -0.55], weight: 0.94 }
        : isCentaur
          ? {
              offset: [-0.18, 0.34 + Math.max(0, -Math.sin(phase)) * 0.08, 0.24 + Math.cos(phase) * (isRun ? 0.22 : 0.12)],
              pole: [-0.36, -0.16, -0.45],
              weight: 0.95,
            }
          : {
              offset: [-0.14, 0.22 + Math.max(0, -Math.sin(phase)) * 0.06, 0.16 + Math.cos(phase) * (isRun ? 0.24 : 0.14)],
              pole: [-0.32, -0.2, -0.45],
              weight: 0.92,
            };

    // No centauro, o tronco humanoide permanece ereto/heróico estabilizando o galope equino abaixo!
    const centaurCounterPitch = isCentaur ? -speciesPitch * 0.85 - (isRun ? 0.06 : 0.02) : 0.06;

    return {
      handL: actionArms?.handL ?? defaultHandL,
      handR: actionArms?.handR ?? defaultHandR,
      ...(tailTarget
        ? { tailTarget }
        : {
            tailWave: {
              phase: phase * 0.8,
              yawAmp: isRun ? 0.26 : 0.18,
              pitchBias: 0.05,
              pitchWaveAmp: 0.05,
            },
          }),
      tailWeight: animId === 'ataque_cauda' ? 1 : 0.9,
      pelvisOffset: [lp === 'cobra' ? Math.sin(phase * 0.5) * 0.025 : 0, yOff, zOff],
      pelvisPitch: speciesPitch,
      pelvisYaw: actionArms?.pelvisYaw ?? (lp === 'cobra' ? Math.cos(phase * 0.5) * 0.08 : 0),
      pelvisRoll: speciesRoll,
      spinePitch: (actionArms?.spinePitchBoost ?? centaurCounterPitch),
      spineYaw: actionArms?.spineYaw ?? (lp === 'centauro' ? -Math.cos(phase) * 0.16 : Math.sin(phase * 0.5) * 0.08),
      spineRoll: actionArms?.spineRoll ?? (lp === 'centauro' ? -speciesRoll * 0.6 : 0),
      headPitch: -(speciesPitch + centaurCounterPitch) * 0.55,
      headYaw: lp === 'cobra' ? -Math.cos(phase * 0.5) * 0.1 : Math.sin(time * 1.1) * 0.16,
      headRoll: -speciesRoll * 0.5,
      stepPulseL: 0,
      stepPulseR: 0,
      airHeight: air,
      preserveSpeciesLowerBody: lp === 'cobra' || lp === 'tentaculos' || lp === 'centopeia',
      impactImpulse: Math.max(jumpImpact, actionArms?.impactImpulse ?? 0),
    };
  }

  // =========================================================================
  // 5. ESPÉCIES TERRESTRES COM CADEIAS 2-BONE REAIS:
  //    `humanoide`, `ave`, `macaco`, `quadrupede`, `palafita`, `mola`
  // =========================================================================
  const isQuad = lp === 'quadrupede';
  const isBird = lp === 'ave';
  const isApe = lp === 'macaco';
  const isStilt = lp === 'palafita';
  const isSpring = lp === 'mola';
  const isDigitigrade = isBird || isQuad;

  const walkFreq = (isStilt ? 0.86 : isSpring ? 1.05 : isBird ? 1.32 : isQuad ? 1.24 : isApe ? 1.0 : 0.98) * wf.speed;
  const runFreq = (isStilt ? 1.45 : isSpring ? 1.55 : isBird ? 2.12 : isQuad ? 2.02 : isApe ? 1.58 : 1.62) * wf.speed;

  // Primatas (chimpanzé/gorila) inclinam fortemente o tronco (~48-55°) para apoiar os nós dos dedos no solo!
  const speciesPelvisPitch = isApe ? 0.44 : isBird ? 0.22 : isQuad ? 0.02 : 0.02;
  const weightSpineLean = wf.heavy * 0.065 + wf.overload * 0.095;
  const hasHeavyGear =
    ctx.rangedLeft !== 'none' ||
    ctx.rangedRight !== 'none' ||
    ctx.meleeLeft !== 'punho' ||
    ctx.meleeRight !== 'punho';

  if (animId === 'parado') {
    const breath = Math.sin(time * 2.0 * wf.speed);
    const sway = Math.sin(time * 1.1 * wf.speed);
    // Aves executam micro-snaps rápidos de olhar alerta (saccadic head turns)
    const birdSnap = isBird ? Math.sign(Math.sin(time * 1.45)) * Math.pow(Math.abs(Math.sin(time * 1.45)), 0.34) * 0.38 : 0;
    const footSpreadX = isApe ? 0.09 : isStilt ? 0.042 : isBird ? 0.034 : 0.024;
    const idleSquat = (isApe ? 0.135 : isStilt ? 0.008 : isBird ? 0.02 : 0.026) - wf.squatDrop * 0.85;
    const armLat = hasHeavyGear ? 0.165 : 0.095;

    return {
      // Em repouso, offset Y = 0 (pé exatamente no solo; o rebaixamento da pelve é compensado continuamente pelo groundCompY!)
      footL: { offset: [footSpreadX, 0, isQuad ? 0.02 : isApe ? -0.02 : 0.035], grounded: true, weight: 1, levelAnkle: 1 },
      footR: { offset: [-footSpreadX, 0, isQuad ? -0.02 : isApe ? -0.06 : -0.025], grounded: true, weight: 1, levelAnkle: 1 },
      handL: isQuad
        ? { offset: [0.02, 0, 0.03], pole: [0.05, -0.35, -0.58], weight: 1, grounded: true }
        : isApe
          ? { offset: [0.095, -0.18 + breath * 0.01, 0.3], pole: [0.32, -0.15, -0.45], weight: 0.98, grounded: true }
          : {
              offset: [armLat + sway * 0.015, (hasHeavyGear ? 0.2 : 0.14) + breath * 0.02, 0.17],
              pole: [0.3, -0.22, -0.45],
              weight: 0.92,
            },
      handR: isQuad
        ? { offset: [-0.02, 0, 0.03], pole: [-0.05, -0.35, -0.58], weight: 1, grounded: true }
        : isApe
          ? { offset: [-0.095, -0.18 - breath * 0.01, 0.28], pole: [-0.32, -0.15, -0.45], weight: 0.98, grounded: true }
          : {
              offset: [-armLat + sway * 0.015, (hasHeavyGear ? 0.2 : 0.14) - breath * 0.018, 0.19],
              pole: [-0.3, -0.22, -0.45],
              weight: 0.92,
            },
      tailTarget: isApe
        ? [sway * 0.24, 0.34 + Math.cos(time * 1.8) * 0.08, -0.36]
        : isBird
          ? [0, 0.18 + breath * 0.04, -0.42]
          : undefined,
      ...(isApe || isBird
        ? {}
        : {
            tailWave: {
              phase: time * 1.8 * wf.speed,
              yawAmp: 0.16,
              pitchBias: 0.04,
              pitchWaveAmp: 0.04,
            },
          }),
      tailWeight: 0.88,
      pelvisOffset: [sway * (isApe ? 0.028 : 0.016), -idleSquat + breath * 0.011, 0],
      pelvisPitch: speciesPelvisPitch,
      pelvisYaw: sway * 0.04,
      pelvisRoll: -sway * (isApe ? 0.045 : 0.022),
      spinePitch: breath * 0.026 + weightSpineLean + (isApe ? 0.3 : isBird ? 0.08 : 0),
      spineYaw: -sway * 0.03,
      spineRoll: sway * 0.018,
      headPitch: -(speciesPelvisPitch + (isApe ? 0.3 : 0) + weightSpineLean) * 0.78 - breath * 0.022,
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
    const baseStride = isStilt ? 0.22 : isSpring ? 0.22 : isQuad ? 0.34 : isBird ? 0.29 : isApe ? 0.28 : 0.29;
    const baseStepH = isStilt ? 0.16 : isSpring ? 0.2 : isQuad ? 0.18 : isBird ? 0.19 : isApe ? 0.15 : 0.145;
    const strideZ = baseStride * Math.max(isQuad ? 0.86 : 0.68, wf.strideScale);
    const stepH = baseStepH * Math.max(isQuad ? 0.82 : 0.58, wf.stepHeightScale);
    const duty = clamp((isQuad ? 0.62 : isStilt ? 0.62 : isSpring ? 0.46 : isBird ? 0.56 : 0.6) + wf.dutyBoost * 0.75, 0.38, 0.82);
    const latX = isApe ? 0.095 : isStilt ? 0.046 : isBird ? 0.034 : 0.022;

    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, latX, isDigitigrade);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, -latX, isDigitigrade);
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    // Referência Hildebrand & Primatologia:
    // - Quadrúpede: sequência LATERAL de 4 tempos (LH=0.00 -> LF=0.25 -> RH=0.50 -> RF=0.75)!
    // - Símio/Macaco: sequência DIAGONAL de 4 tempos (LH=0.00 -> RF=0.25 -> RH=0.50 -> LF=0.75)!
    const foreStride = isQuad ? strideZ * 1.05 : strideZ * 1.08;
    const foreStepH = isQuad ? stepH * 1.12 : stepH * 1.1;
    const qForeL = evaluateFootLockCycle(
      (time * walkFreq + (isApe ? 0.75 : 0.25)) % 1,
      duty,
      foreStride,
      foreStepH,
      isApe ? 0.095 : 0.02,
      isQuad,
    );
    const qForeR = evaluateFootLockCycle(
      (time * walkFreq + (isApe ? 0.25 : 0.75)) % 1,
      duty,
      foreStride,
      foreStepH,
      isApe ? -0.095 : -0.02,
      isQuad,
    );

    const phaseRad = time * walkFreq * Math.PI * 2;
    // TRANSFERÊNCIA LATERAL DE PESO (COM Shift):
    const weightShiftAmp =
      (isApe ? 0.068 : isStilt ? 0.058 : isBird ? 0.042 : isQuad ? 0.026 : 0.034) * (1 + wf.heavy * 0.45 + wf.overload * 0.3);
    const hipSwayX = Math.sin(phaseRad - 0.35) * weightShiftAmp;

    // PÊNDULO INVERTIDO REAL (Richard Williams):
    const contactImpact = Math.max(fL.contactImpact ?? 0, fR.contactImpact ?? 0);
    const heavyStompDip = contactImpact * (0.012 + wf.heavy * 0.032 + wf.overload * 0.028);
    const invertedPendulumY = -Math.cos(phaseRad * 2 - 0.75) * (isStilt ? 0.024 : isQuad ? 0.024 : 0.034);
    const springBounce = isSpring ? Math.max(0, Math.cos(phaseRad * 2)) * 0.08 * wf.jumpScale : 0;
    const pelvisY = invertedPendulumY - heavyStompDip - (isApe ? 0.145 : isQuad ? 0.04 : 0.028) + wf.squatDrop * 0.8 + springBounce;

    // OBLIQUIDADE PÉLVICA (Hip Drop) e CONTRA-ROTAÇÃO (Pelvis Yaw vs Chest Counter-Yaw):
    const pelvicObliquity = -Math.sin(phaseRad - 0.35) * (isApe ? 0.105 : isStilt ? 0.09 : isQuad ? 0.045 : 0.068);
    const pelvisYaw = Math.cos(phaseRad) * (isApe ? 0.16 : isQuad ? 0.08 : 0.11);
    const spineYaw = -Math.cos(phaseRad - 0.25) * (isQuad ? 0.12 : 0.16);

    // HEAD-BOBBING AVIÁRIO (Hold & Thrust real a 2x frequência dos passos!)
    const birdBob = isBird ? evaluateAvianHeadBob((time * walkFreq * 2) % 1) : null;

    // Balanço natural dos braços bípedes com folga lateral limpa para armas pesadas (serra, bazooka, escudo)
    const armPhase = phaseRad - 0.18;
    const armSwingL = -Math.cos(armPhase) * (hasHeavyGear ? 0.22 : 0.26) * wf.strideScale;
    const armSwingR = Math.cos(armPhase) * (hasHeavyGear ? 0.22 : 0.26) * wf.strideScale;
    const armLat = hasHeavyGear ? 0.165 : 0.095;
    const armCarryY = hasHeavyGear ? 0.21 : 0.15;

    return {
      footL: fL,
      footR: fR,
      handL: isQuad
        ? { offset: [qForeL.offset[0], qForeL.offset[1], qForeL.offset[2] + 0.02], pole: [0.06, -0.26, -0.62], weight: 1, grounded: qForeL.grounded, wristPitch: qForeL.anklePitch }
        : isApe
          ? {
              // Knuckle-walk profundo: nós dos dedos descem até o solo à frente do tronco!
              offset: [0.1, -0.19 + qForeL.offset[1] * 1.25, 0.3 + qForeL.offset[2]],
              pole: [0.36, -0.12, -0.48],
              weight: 1,
              grounded: qForeL.grounded,
              wristPitch: qForeL.anklePitch,
            }
          : {
              offset: [
                isStilt ? 0.2 + Math.sin(phaseRad) * 0.035 : armLat,
                isStilt ? 0.24 + Math.cos(phaseRad) * 0.04 : armCarryY + Math.max(0, armSwingL) * 0.32,
                0.1 + armSwingL,
              ],
              pole: [hasHeavyGear ? 0.36 : 0.28, -0.2, -0.5],
              weight: 0.92,
            },
      handR: isQuad
        ? { offset: [qForeR.offset[0], qForeR.offset[1], qForeR.offset[2] + 0.02], pole: [-0.06, -0.26, -0.62], weight: 1, grounded: qForeR.grounded, wristPitch: qForeR.anklePitch }
        : isApe
          ? {
              offset: [-0.1, -0.19 + qForeR.offset[1] * 1.25, 0.3 + qForeR.offset[2]],
              pole: [-0.36, -0.12, -0.48],
              weight: 1,
              grounded: qForeR.grounded,
              wristPitch: qForeR.anklePitch,
            }
          : {
              offset: [
                isStilt ? -0.2 + Math.sin(phaseRad) * 0.035 : -armLat,
                isStilt ? 0.24 - Math.cos(phaseRad) * 0.04 : armCarryY + Math.max(0, armSwingR) * 0.32,
                0.1 + armSwingR,
              ],
              pole: [hasHeavyGear ? -0.36 : -0.28, -0.2, -0.5],
              weight: 0.92,
            },
      ...(isApe
        ? { tailTarget: [Math.sin(phaseRad) * 0.26, 0.34 + Math.cos(phaseRad * 2) * 0.06, -0.38] as Vec3 }
        : isBird
          ? { tailTarget: [Math.sin(phaseRad) * 0.1, 0.18 - Math.abs(Math.sin(phaseRad)) * 0.08, -0.46] as Vec3 }
          : {
              tailWave: {
                phase: phaseRad - 0.5,
                yawAmp: 0.24,
                pitchBias: 0.05,
                pitchWaveAmp: 0.05,
                phaseLag: 0.65,
              },
            }),
      tailWeight: 0.92,
      pelvisOffset: [hipSwayX, pelvisY, birdBob ? birdBob.thrustZ * 0.022 : 0],
      pelvisPitch: speciesPelvisPitch + (isApe ? 0.12 : isBird ? 0.08 : isQuad ? Math.sin(phaseRad * 2) * 0.045 : 0.035),
      pelvisYaw,
      pelvisRoll: pelvicObliquity,
      spinePitch:
        (isQuad ? 0.04 + Math.cos(phaseRad * 2) * 0.05 : isApe ? 0.34 : isBird ? 0.11 : 0.075) + weightSpineLean + heavyStompDip * 1.5,
      spineYaw,
      spineRoll: -pelvicObliquity * 0.55, // ombros contra-inclinam para manter a linha de visão horizontal!
      headPitch:
        -(speciesPelvisPitch + (isApe ? 0.44 : 0) + weightSpineLean) * 0.78 + (birdBob ? birdBob.pitch * 1.45 : -heavyStompDip * 0.9),
      headYaw: -spineYaw * 0.45,
      headRoll: -pelvicObliquity * 0.35,
      stepPulseL,
      stepPulseR,
      airHeight: isSpring ? clamp(springBounce / 0.12, 0, 0.45) : 0,
      knuckleWalk: isApe,
      impactImpulse: contactImpact,
    };
  }

  if (animId === 'correr') {
    if (isStilt || isSpring) {
      // Pogobol / Molas IK: compressão pneumática profunda -> salto elástico -> aterrissagem amortecida!
      const cyc = (time * runFreq) % 1;
      const inAir = cyc > 0.36;
      const airPhase = inAir ? Math.sin(((cyc - 0.36) / 0.64) * Math.PI) : 0;
      const compress = !inAir ? Math.sin((cyc / 0.36) * Math.PI) : 0;
      const hopY = airPhase * (isSpring ? 0.44 : 0.34) * wf.jumpScale;
      const stride = Math.sin(cyc * Math.PI * 2) * 0.09 * wf.strideScale;
      const compDepth = (0.12 + wf.heavy * 0.05) * compress;
      const grounded = airPhase < 0.08;
      return {
        footL: { offset: [0.05, grounded ? 0 : hopY * 0.35, stride], grounded, weight: 1, levelAnkle: grounded ? 1 : 0.25, anklePitch: grounded ? 0 : 0.28 },
        footR: { offset: [-0.05, grounded ? 0 : hopY * 0.35, -stride], grounded, weight: 1, levelAnkle: grounded ? 1 : 0.25, anklePitch: grounded ? 0 : 0.28 },
        handL: { offset: [0.24, 0.26 + airPhase * 0.18, 0.12], pole: [0.36, -0.2, -0.4], weight: 0.94 },
        handR: { offset: [-0.24, 0.26 + airPhase * 0.18, 0.12], pole: [-0.36, -0.2, -0.4], weight: 0.94 },
        tailTarget: [0, -0.08 + airPhase * 0.26, -0.46],
        tailWeight: 0.9,
        pelvisOffset: [0, hopY - compDepth + wf.squatDrop * 0.4, 0],
        pelvisPitch: 0.06 + compress * 0.12 - airPhase * 0.08,
        pelvisYaw: 0,
        pelvisRoll: 0,
        spinePitch: 0.12 + compress * 0.16 - airPhase * 0.1 + weightSpineLean,
        spineYaw: 0,
        headPitch: -0.08,
        headYaw: 0,
        stepPulseL: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        stepPulseR: cyc < 0.1 ? 1 - cyc / 0.1 : 0,
        airHeight: clamp(hopY / 0.38, 0, 1),
        impactImpulse: compress,
      };
    }

    // CORRIDA / GALOPE (Spring-Mass + Galope Rotativo Hildebrand para quadrúpedes + Crutching Bound para símios!)
    const cycL = (time * runFreq) % 1;
    const cycR = (time * runFreq + (isQuad ? 0.16 : isApe ? 0.14 : 0.5)) % 1;
    const strideZ = (isQuad ? 0.34 : isBird ? 0.35 : isApe ? 0.36 : 0.38) * Math.max(isQuad ? 0.88 : 0.72, wf.strideScale);
    const stepH = (isQuad ? 0.24 : isBird ? 0.23 : isApe ? 0.22 : 0.25) * Math.max(isQuad ? 0.85 : 0.65, wf.stepHeightScale);
    const duty = clamp((isQuad ? 0.35 : 0.38) + wf.dutyBoost * 0.55, 0.28, 0.58);
    const latX = isApe ? 0.095 : isBird ? 0.034 : 0.02;

    const fL = evaluateFootLockCycle(cycL, duty, strideZ, stepH, latX, isDigitigrade);
    const fR = evaluateFootLockCycle(cycR, duty, strideZ, stepH, -latX, isDigitigrade);
    // Galope rotativo quadrúpede (LH=0.0, RH=0.16, LF=0.48, RF=0.64) | Galope símio (braços juntos 0.48 / 0.58!)
    const qForeL = evaluateFootLockCycle((time * runFreq + 0.48) % 1, duty, strideZ * 1.02, stepH * 1.05, isApe ? 0.095 : 0.02, isQuad);
    const qForeR = evaluateFootLockCycle(
      (time * runFreq + (isQuad ? 0.64 : 0.58)) % 1,
      duty,
      strideZ * 1.02,
      stepH * 1.05,
      isApe ? -0.095 : -0.02,
      isQuad,
    );

    const phaseRad = time * runFreq * Math.PI * 2;
    // Spring-mass real em corrida: pelve desce no apoio e salta para o alto na fase de suspensão aérea!
    const bounceWave = isQuad || isApe ? Math.sin(phaseRad - 0.45) : -Math.cos(phaseRad * 2 - 0.4);
    const airBounce = Math.max(0, bounceWave) * (isQuad ? 0.095 : isApe ? 0.095 : 0.08) * Math.max(0.82, wf.jumpScale);
    const stanceCompress = Math.max(0, -bounceWave) * (isQuad ? 0.07 : 0.045 + wf.heavy * 0.03);
    const contactImpact = Math.max(fL.contactImpact ?? 0, fR.contactImpact ?? 0);
    const stepPulseL = cycL < 0.09 ? 1 - cycL / 0.09 : 0;
    const stepPulseR = cycR < 0.09 ? 1 - cycR / 0.09 : 0;

    // Flexão/extensão sagital real da coluna no galope quadrúpede/símio (recolhe quando patas traseiras avançam, estica na fase aérea!)
    const gallopSpineFlex = isQuad || isApe ? Math.cos(phaseRad) * (isQuad ? 0.16 : 0.16) : 0;
    const gallopPelvisRock = isQuad ? Math.sin(phaseRad) * 0.12 : 0;

    // Bombeamento rápido de braços dobrados em corrida bípede (com folga lateral se armado!)
    const armPump = -Math.cos(phaseRad - 0.15) * 0.34 * wf.strideScale;
    const runArmLat = hasHeavyGear ? 0.175 : 0.1;

    return {
      footL: fL,
      footR: fR,
      handL: isQuad
        ? {
            offset: [qForeL.offset[0], qForeL.offset[1], qForeL.offset[2] + 0.02],
            pole: [0.06, -0.22, -0.68],
            weight: 1,
            grounded: qForeL.grounded,
            wristPitch: qForeL.grounded ? qForeL.anklePitch : (qForeL.anklePitch ?? 0) + 0.38, // dobra a pata sob o peito no voo do galope!
          }
        : isApe
          ? {
              offset: [0.1, -0.17 + qForeL.offset[1] * 1.25, 0.34 + qForeL.offset[2]],
              pole: [0.38, -0.1, -0.48],
              weight: 1,
              grounded: qForeL.grounded,
              wristPitch: qForeL.anklePitch,
            }
          : {
              offset: [runArmLat, 0.27 + Math.max(0, armPump) * 0.35, 0.18 + armPump],
              pole: [hasHeavyGear ? 0.38 : 0.32, -0.16, -0.58],
              weight: 0.96,
            },
      handR: isQuad
        ? {
            offset: [qForeR.offset[0], qForeR.offset[1], qForeR.offset[2] + 0.02],
            pole: [-0.06, -0.22, -0.68],
            weight: 1,
            grounded: qForeR.grounded,
            wristPitch: qForeR.grounded ? qForeR.anklePitch : (qForeR.anklePitch ?? 0) + 0.38,
          }
        : isApe
          ? {
              offset: [-0.1, -0.17 + qForeR.offset[1] * 1.25, 0.34 + qForeR.offset[2]],
              pole: [-0.38, -0.1, -0.48],
              weight: 1,
              grounded: qForeR.grounded,
              wristPitch: qForeR.anklePitch,
            }
          : {
              offset: [-runArmLat, 0.27 + Math.max(0, -armPump) * 0.35, 0.18 - armPump],
              pole: [hasHeavyGear ? -0.38 : -0.32, -0.16, -0.58],
              weight: 0.96,
            },
      tailWave: {
        phase: phaseRad - 0.4,
        yawAmp: isQuad ? 0.14 : 0.18,
        pitchBias: isApe ? 0.26 : 0.08,
        pitchWaveAmp: isQuad ? 0.2 : 0.08,
        phaseLag: 0.58,
      },
      tailWeight: 0.96,
      pelvisOffset: [Math.sin(phaseRad) * (isApe ? 0.048 : isQuad ? 0.02 : 0.028), airBounce - stanceCompress - (isApe ? 0.13 : isQuad ? 0.065 : 0.035) + wf.squatDrop * 0.75, 0],
      pelvisPitch: speciesPelvisPitch + (isBird ? 0.12 : isApe ? 0.16 : isQuad ? gallopPelvisRock : 0.12),
      pelvisYaw: Math.cos(phaseRad) * (isQuad ? 0.08 : 0.16),
      pelvisRoll: -Math.sin(phaseRad) * (isQuad ? 0.055 : 0.08),
      spinePitch: (isQuad ? 0.04 + gallopSpineFlex : isBird ? 0.14 : isApe ? 0.34 + gallopSpineFlex : 0.24) + weightSpineLean,
      spineYaw: -Math.cos(phaseRad - 0.2) * (isQuad ? 0.1 : 0.24),
      spineRoll: Math.sin(phaseRad) * 0.05,
      headPitch: -(speciesPelvisPitch + (isQuad ? gallopPelvisRock + gallopSpineFlex * 0.75 : isApe ? 0.48 : isBird ? 0.2 : 0.22)) * 0.82,
      headYaw: Math.cos(phaseRad) * 0.05,
      stepPulseL,
      stepPulseR,
      airHeight: clamp(airBounce / 0.14, 0, 0.75),
      knuckleWalk: isApe,
      impactImpulse: contactImpact,
    };
  }

  if (animId === 'pular') {
    const cyc = (time * 0.72 * wf.speed) % 1;
    let pelvisY = wf.squatDrop * 0.4;
    let tuck = 0;
    let air = 0;
    let jumpImpact = 0;
    let launchPitch = 0;
    let ankleLaunch = 0;

    if (cyc < 0.22) {
      // Antecipação: agachamento profundo acumulando energia elástica
      const s = smoothstep(0, 1, cyc / 0.22);
      const dip = Math.sin(s * Math.PI);
      pelvisY -= (0.17 + wf.heavy * 0.05) * dip;
      launchPitch = 0.2 * dip;
    } else if (cyc < 0.78) {
      // Impulso de decolagem -> voo parabólico com recolhimento no ápice -> preparação de pouso
      const s = (cyc - 0.22) / 0.56;
      const parabola = 4 * s * (1 - s);
      pelvisY += parabola * (isSpring ? 0.74 : 0.58) * wf.jumpScale;
      tuck = parabola * (isStilt ? 0.06 : isBird ? 0.3 : 0.26);
      air = parabola;
      // Na saída (s < 0.22) os pés estendem em ponta (toe-off!); no pouso (s > 0.78) preparam o contato
      ankleLaunch = s < 0.25 ? 0.42 * (1 - s / 0.25) : s > 0.75 ? -0.18 * ((s - 0.75) / 0.25) : 0.16;
      launchPitch = -0.16 * Math.cos(s * Math.PI);
    } else {
      // Aterrissagem pesada com absorção proporcional à massa
      const s = (cyc - 0.78) / 0.22;
      jumpImpact = Math.sin(s * Math.PI);
      pelvisY -= (0.15 + wf.heavy * 0.065 + wf.overload * 0.055) * jumpImpact;
      launchPitch = 0.18 * jumpImpact;
    }

    const grounded = air < 0.06;
    return {
      footL: {
        offset: [isApe ? 0.075 : 0.042, grounded ? 0 : tuck, grounded ? 0.04 : -0.12 * air],
        grounded,
        weight: 1,
        levelAnkle: grounded ? 1 : 0.2,
        anklePitch: grounded ? 0 : ankleLaunch,
        toeBend: grounded ? 0 : 0.18 * air,
      },
      footR: {
        offset: [isApe ? -0.075 : -0.042, grounded ? 0 : tuck * 0.85, grounded ? -0.03 : 0.1 * air],
        grounded,
        weight: 1,
        levelAnkle: grounded ? 1 : 0.2,
        anklePitch: grounded ? 0 : ankleLaunch,
        toeBend: grounded ? 0 : 0.18 * air,
      },
      handL: isQuad
        ? { offset: [0.02, grounded ? 0 : tuck * 0.75, grounded ? 0.02 : 0.18 * air], pole: [0.05, -0.3, -0.55], weight: 1, grounded }
        : {
            offset: [0.18 + air * 0.08, 0.24 + air * 0.34 - (grounded ? 0.08 : 0), 0.18 + air * 0.12],
            pole: [0.34, -0.08, -0.45],
            weight: 0.96,
          },
      handR: isQuad
        ? { offset: [-0.02, grounded ? 0 : tuck * 0.75, grounded ? 0.02 : 0.18 * air], pole: [-0.05, -0.3, -0.55], weight: 1, grounded }
        : {
            offset: [-0.18 - air * 0.08, 0.24 + air * 0.34 - (grounded ? 0.08 : 0), 0.18 + air * 0.12],
            pole: [-0.34, -0.08, -0.45],
            weight: 0.96,
          },
      tailTarget: [0, -0.16 * air + (grounded ? 0.08 : 0), -0.48],
      tailWeight: 0.92,
      pelvisOffset: [0, pelvisY, 0],
      pelvisPitch: speciesPelvisPitch * (grounded ? 1 : 0.45) + launchPitch * 0.5,
      pelvisYaw: 0,
      pelvisRoll: 0,
      spinePitch: (grounded ? 0.14 : -0.08 * air) + launchPitch * 0.6 + weightSpineLean,
      spineYaw: 0,
      headPitch: grounded ? -0.1 : 0.08 * air,
      headYaw: 0,
      stepPulseL: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      stepPulseR: cyc > 0.77 && cyc < 0.84 ? 1 : 0,
      airHeight: air,
      impactImpulse: jumpImpact,
    };
  }

  // Ações de combate / disparo / ataque de cauda / defesa / investida para perfis 2-Bone terrestres
  const actionArms = buildActionArmsIk(animId, time, ctx, wf, false);
  const isScorpion = ctx.tailAttackKind === 'escorpiao';
  const tailEnv = evaluateStrikeEnvelope((time * 1.15 * wf.speed) % 1);
  const stanceDepth = (animId === 'defesa' ? 0.088 : 0.058) - wf.squatDrop;
  const footLat = isApe ? 0.085 : 0.065;

  return {
    // Pés firmemente plantados em base de combate aberta (offset Y = 0 -> solo exato!)
    footL: { offset: [footLat, 0, 0.16], grounded: true, weight: 1, levelAnkle: 1 },
    footR: { offset: [-footLat, 0, -0.16], grounded: true, weight: 1, levelAnkle: 1 },
    handL: actionArms.handL,
    handR: actionArms.handR,
    tailTarget:
      animId === 'ataque_cauda'
        ? isScorpion
          ? [0, 0.5 + tailEnv.windup * 0.16 - tailEnv.strike * 0.08, -0.16 - tailEnv.windup * 0.12 + tailEnv.strike * 0.52]
          : [-0.42 * tailEnv.windup + 0.52 * tailEnv.strike, 0.14 + tailEnv.strike * 0.1, -0.28 + tailEnv.strike * 0.26]
        : [0, 0.08, -0.48],
    tailWeight: animId === 'ataque_cauda' ? 1 : 0.88,
    pelvisOffset: [0, -stanceDepth - actionArms.impactImpulse * 0.032, actionArms.pelvisZ],
    pelvisPitch: speciesPelvisPitch,
    pelvisYaw: actionArms.pelvisYaw,
    pelvisRoll: 0,
    spinePitch: actionArms.spinePitchBoost + weightSpineLean,
    spineYaw: actionArms.spineYaw,
    spineRoll: actionArms.spineRoll,
    headPitch: -(speciesPelvisPitch + actionArms.spinePitchBoost * 0.45),
    headYaw: -actionArms.spineYaw * 0.4,
    stepPulseL: 0,
    stepPulseR: 0,
    airHeight: 0,
    impactImpulse: actionArms.impactImpulse,
  };
}

/**
 * Executa um frame completo de animação usando o motor escolhido:
 * - `'fk'`: Legado (FK) — 100% preservado.
 * - `'ik'`: Cinemática Inversa (IK) Biomecânica v2 por espécie, peso e meio, com dinâmica de 2ª ordem,
 *   rolagem de pé (heel-strike -> apoio plano -> toe-off), compensação contínua do solo (zero popping),
 *   asas Figura-8 e nado carangiforme!
 */
export function evaluateAndApplyAnimation(
  engine: AnimationEngine,
  animId: AnimationId,
  time: number,
  dt: number,
  rig: CharacterRig,
  ikState: IkRuntimeState,
): RigPose {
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
    ikState.lastAnimId = null;
    ikState.pelvisYSpring.initialized = false;
    ikState.chestPitchSpring.initialized = false;
    ikState.chestRollSpring.initialized = false;
    ikState.headYawSpring.initialized = false;
    return basePose;
  }

  const ctx = rig.context;
  const lp = ctx.locomotionProfile;
  const wf = computeWeightIkFactors(ctx);
  const plan = computeIkTargets(animId, time, ctx);
  const isQuad = lp === 'quadrupede';
  const isCentipede = Boolean(rig.torso.segments && rig.torso.segments.length > 0);
  const isAirOrSwim = animId === 'voo' || isAerialOrAquaticProfile(lp);
  const hasTwoBoneLegs = supportsTwoBoneLegChain(ctx);

  // Reinicia suavemente os osciladores se mudou de animação abruptamente
  if (ikState.lastAnimId !== animId) {
    ikState.lastAnimId = animId;
    ikState.pelvisYSpring.initialized = false;
    ikState.chestPitchSpring.initialized = false;
    ikState.chestRollSpring.initialized = false;
    ikState.headYawSpring.initialized = false;
  }

  let activeChains = 0;
  let totalErr = 0;
  let pelvisDrop = 0;

  // 1. Pelvis Height Solver: usa a altura real do repouso escalada (`legScale` / `armScale`) e transferência lateral!
  const anyFootGrounded = Boolean(plan.footL?.grounded || plan.footR?.grounded);
  const anyForePawGrounded = Boolean(isQuad && (plan.handL?.grounded || plan.handR?.grounded));
  if (!isAirOrSwim && (anyFootGrounded || anyForePawGrounded) && rig.legL && rig.legR && hasTwoBoneLegs) {
    const scaleYL = Math.abs(rig.legL.hip.parent?.scale.y ?? 1);
    const scaleYR = Math.abs(rig.legR.hip.parent?.scale.y ?? 1);
    const uL: Vec3 = [rig.legL.shin.position.x, rig.legL.shin.position.y, rig.legL.shin.position.z];
    const vL: Vec3 = [rig.legL.foot.position.x, rig.legL.foot.position.y, rig.legL.foot.position.z];
    const uR: Vec3 = [rig.legR.shin.position.x, rig.legR.shin.position.y, rig.legR.shin.position.z];
    const vR: Vec3 = [rig.legR.foot.position.x, rig.legR.foot.position.y, rig.legR.foot.position.z];
    const reachL = (len3(uL) + len3(vL)) * scaleYL;
    const reachR = (len3(uR) + len3(vR)) * scaleYR;
    const restHeightL = Math.max(0.2, -(uL[1] + vL[1]) * scaleYL);
    const restHeightR = Math.max(0.2, -(uR[1] + vR[1]) * scaleYR);

    let rawDrop = 0;
    if (anyFootGrounded && plan.footL && plan.footR) {
      rawDrop = solvePelvisDropForFeet(
        [plan.pelvisOffset[0], restHeightL + plan.pelvisOffset[1], 0],
        [plan.pelvisOffset[0], restHeightR + plan.pelvisOffset[1], 0],
        plan.footL.grounded ? plan.footL.offset : [plan.pelvisOffset[0], 0, 0],
        plan.footR.grounded ? plan.footR.offset : [plan.pelvisOffset[0], 0, 0],
        reachL,
        reachR,
      );
    }
    if (isQuad && anyForePawGrounded && plan.handL && plan.handR && rig.armL && rig.armR) {
      const aScaleYL = Math.abs(rig.armL.shoulder.parent?.scale.y ?? 1);
      const aScaleYR = Math.abs(rig.armR.shoulder.parent?.scale.y ?? 1);
      const auL: Vec3 = [rig.armL.forearm.position.x, rig.armL.forearm.position.y, rig.armL.forearm.position.z];
      const avL: Vec3 = [rig.armL.hand.position.x, rig.armL.hand.position.y, rig.armL.hand.position.z];
      const auR: Vec3 = [rig.armR.forearm.position.x, rig.armR.forearm.position.y, rig.armR.forearm.position.z];
      const avR: Vec3 = [rig.armR.hand.position.x, rig.armR.hand.position.y, rig.armR.hand.position.z];
      const foreDrop = solvePelvisDropForFeet(
        [plan.pelvisOffset[0], Math.max(0.2, -(auL[1] + avL[1]) * aScaleYL) + plan.pelvisOffset[1], 0],
        [plan.pelvisOffset[0], Math.max(0.2, -(auR[1] + avR[1]) * aScaleYR) + plan.pelvisOffset[1], 0],
        plan.handL.grounded ? plan.handL.offset : [plan.pelvisOffset[0], 0, 0],
        plan.handR.grounded ? plan.handR.offset : [plan.pelvisOffset[0], 0, 0],
        (len3(auL) + len3(avL)) * aScaleYL,
        (len3(auR) + len3(avR)) * aScaleYR,
      );
      rawDrop = Math.min(rawDrop, foreDrop);
    }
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

  // 2. Dinâmica de 2ª Ordem (Peso, Follow-Through e Compressão Hidráulica de Impacto!)
  const impactDip = -(plan.impactImpulse ?? 0) * (0.008 + wf.heavy * 0.022 + wf.overload * 0.018);
  const rawPelvisY = plan.pelvisOffset[1] + pelvisDrop + impactDip;
  const dynPelvisY = stepSecondOrder(ikState.pelvisYSpring, rawPelvisY, dt, wf.springFreqHz * 1.15, wf.springZeta, 0.15);
  const dynSpinePitch = stepSecondOrder(ikState.chestPitchSpring, plan.spinePitch, dt, wf.springFreqHz, wf.springZeta, 0.3);
  const dynSpineRoll = stepSecondOrder(ikState.chestRollSpring, plan.spineRoll ?? 0, dt, wf.springFreqHz, wf.springZeta, 0.25);
  const dynHeadYaw = stepSecondOrder(ikState.headYawSpring, plan.headYaw, dt, wf.springFreqHz * 1.25, 0.78, 0.2);

  // 3. Aplica tronco, pelve e cabeça resolvidos + sincroniza chestAnchor, dorsalAnchor, caudalAnchor e centopeia ANTES dos membros!
  if (!isCentipede) {
    rig.pelvisAnchor.position.set(
      rig.basePelvisPos.x + plan.pelvisOffset[0],
      rig.basePelvisPos.y + dynPelvisY,
      rig.basePelvisPos.z + plan.pelvisOffset[2],
    );
    rig.pelvisAnchor.rotation.set(plan.pelvisPitch, plan.pelvisYaw, plan.pelvisRoll);
    rig.torso.spine.rotation.set(dynSpinePitch * 0.55, plan.spineYaw * 0.55, dynSpineRoll * 0.5);
    rig.torso.chest.rotation.set(dynSpinePitch * 0.45, plan.spineYaw * 0.45, dynSpineRoll * 0.5);
    if (!rig.socketSync) {
      rig.chestAnchor.rotation.set(dynSpinePitch, plan.spineYaw, dynSpineRoll);
    }
    rig.headAnchor.rotation.set(plan.headPitch, dynHeadYaw, plan.headRoll ?? 0);
  }

  syncRigSocketHierarchies(rig);
  rig.root.updateMatrixWorld(true);

  const markers: { footL?: Vec3; footR?: Vec3; handL?: Vec3; handR?: Vec3; tailTip?: Vec3 } = {};
  let footLockedL = false;
  let footLockedR = false;

  // 4. Solucionador IK de pernas específico por arquitetura locomotora!
  if (lp === 'aranha') {
    const spiderRes = applySpiderMultiLegIk(rig.legL, rig.legR, animId, time, wf);
    activeChains += spiderRes.chains;
    footLockedL = spiderRes.lockedL;
    footLockedR = spiderRes.lockedR;
  } else if (lp === 'centauro') {
    const centRes = applyCentaurEquineIk(rig.legL, rig.legR, animId, time, wf, dynPelvisY);
    activeChains += centRes.chains;
    totalErr += centRes.err;
    footLockedL = centRes.lockedL;
    footLockedR = centRes.lockedR;
  } else if (ctx.locomotion === 'rodas' || ctx.locomotion === 'monoroda' || ctx.locomotion === 'esteira') {
    const isTread = ctx.locomotion === 'esteira';
    const suspSquat = clamp(-dynPelvisY * (isTread ? 0.75 : 1.4), -0.18, 0.32);
    if (rig.legL) {
      rig.legL.hip.rotation.x = clamp(-suspSquat * (isTread ? 0.42 : 0.65), -0.35, 0.35);
      rig.legL.shin.rotation.x = clamp(suspSquat * (isTread ? 0.55 : 0.9), -0.25, 0.55);
      rig.legL.foot.rotation.set(basePose.legL.wheelSpin ?? 0, 0, 0);
      activeChains += 1;
      footLockedL = plan.airHeight < 0.08;
    }
    if (rig.legR) {
      rig.legR.hip.rotation.x = clamp(-suspSquat * (isTread ? 0.42 : 0.65), -0.35, 0.35);
      rig.legR.shin.rotation.x = clamp(suspSquat * (isTread ? 0.55 : 0.9), -0.25, 0.55);
      rig.legR.foot.rotation.set(basePose.legR.wheelSpin ?? 0, 0, 0);
      activeChains += 1;
      footLockedR = plan.airHeight < 0.08;
    }
  } else if (!plan.preserveSpeciesLowerBody && hasTwoBoneLegs) {
    // COMPENSAÇÃO CONTÍNUA DO SOLO (Zero Popping na transição stance <-> swing!):
    // Quando em solo/salto terrestre, a altura do chão no espaço do quadril é `-dynPelvisY` tanto no apoio quanto no balanço!
    // Em voo/nado (`isAirOrSwim`), os pés ficam soltos no espaço do quadril (zero trava ao solo).
    const groundCompY = isAirOrSwim ? 0 : -dynPelvisY;
    const swayCompX = isAirOrSwim ? 0 : -plan.pelvisOffset[0];

    if (plan.footL && rig.legL) {
      const targetY = isAirOrSwim
        ? plan.footL.offset[1]
        : plan.footL.grounded
          ? groundCompY + plan.footL.offset[1]
          : Math.max(groundCompY, groundCompY + plan.footL.offset[1]);
      const swayBlendL = 0.35 + 0.65 * clamp(plan.footL.levelAnkle, 0, 1);
      const resL = applyTwoBoneIkToLeg(
        rig.legL,
        isAirOrSwim
          ? [plan.footL.offset[0] + swayCompX * swayBlendL, targetY, plan.footL.offset[2]]
          : [plan.footL.offset[0], plan.footL.offset[1], plan.footL.offset[2]],
        plan.footL.grounded,
        plan.footL.levelAnkle,
        plan.footL.weight,
        plan.pelvisPitch,
        plan.footL.anklePitch ?? 0,
        plan.footL.toeBend ?? 0,
        isAirOrSwim ? undefined : rig,
      );
      activeChains += 1;
      totalErr += resL.error;
      markers.footL = resL.worldTarget;
      footLockedL = plan.footL.grounded;
    }

    if (plan.footR && rig.legR) {
      const targetY = isAirOrSwim
        ? plan.footR.offset[1]
        : plan.footR.grounded
          ? groundCompY + plan.footR.offset[1]
          : Math.max(groundCompY, groundCompY + plan.footR.offset[1]);
      const swayBlendR = 0.35 + 0.65 * clamp(plan.footR.levelAnkle, 0, 1);
      const resR = applyTwoBoneIkToLeg(
        rig.legR,
        isAirOrSwim
          ? [plan.footR.offset[0] + swayCompX * swayBlendR, targetY, plan.footR.offset[2]]
          : [plan.footR.offset[0], plan.footR.offset[1], plan.footR.offset[2]],
        plan.footR.grounded,
        plan.footR.levelAnkle,
        plan.footR.weight,
        plan.pelvisPitch,
        plan.footR.anklePitch ?? 0,
        plan.footR.toeBend ?? 0,
        isAirOrSwim ? undefined : rig,
      );
      activeChains += 1;
      totalErr += resR.error;
      markers.footR = resR.worldTarget;
      footLockedR = plan.footR.grounded;
    }
  }

  // 5. Braços / Asas-braço Figura-8 / Patas dianteiras quadrúpedes / Knuckle-walk IK
  const chestPitchTotal = plan.pelvisPitch + dynSpinePitch;
  const quadGroundAlign = isQuad && !isAirOrSwim;
  if (rig.armL) {
    if (rig.armL.armMode === 'asa') {
      const resW = applyWingArmIk(rig.armL, animId, time, wf, isAirOrSwim, ctx.wingType);
      activeChains += 1;
      markers.handL = resW.worldTarget;
    } else if (plan.handL) {
      const isLeftQuadPaw = quadGroundAlign && rig.armL.armMode === 'pata';
      const resAL = applyTwoBoneIkToArm(
        rig.armL,
        [plan.handL.offset[0], plan.handL.offset[1], plan.handL.offset[2]],
        plan.handL.pole,
        plan.handL.weight,
        isLeftQuadPaw,
        chestPitchTotal,
        Boolean(plan.knuckleWalk && plan.handL.grounded),
        plan.handL.wristPitch ?? 0,
        isLeftQuadPaw ? rig : undefined,
        Boolean(plan.handL.grounded),
      );
      activeChains += 1;
      totalErr += resAL.error;
      markers.handL = resAL.worldTarget;
    }
  }

  if (rig.armR) {
    if (rig.armR.armMode === 'asa') {
      const resW = applyWingArmIk(rig.armR, animId, time, wf, isAirOrSwim, ctx.wingType);
      activeChains += 1;
      markers.handR = resW.worldTarget;
    } else if (plan.handR) {
      const isRightQuadPaw = quadGroundAlign && rig.armR.armMode === 'pata';
      const resAR = applyTwoBoneIkToArm(
        rig.armR,
        [plan.handR.offset[0], plan.handR.offset[1], plan.handR.offset[2]],
        plan.handR.pole,
        plan.handR.weight,
        isRightQuadPaw,
        chestPitchTotal,
        Boolean(plan.knuckleWalk && plan.handR.grounded),
        plan.handR.wristPitch ?? 0,
        isRightQuadPaw ? rig : undefined,
        Boolean(plan.handR.grounded),
      );
      activeChains += 1;
      totalErr += resAR.error;
      markers.handR = resAR.worldTarget;
    }
  }

  // 6. Asas Dorsais com Cinemática Aerodinâmica Figura-8 expressiva em Voo IK!
  if (rig.wings && plan.wingStroke) {
    const ws = evaluateWingFigure8Stroke(plan.wingStroke.phase, ctx.wingType, plan.wingStroke.intensity);
    const bankBias = plan.wingStroke.bankRoll * 0.45;
    rig.wings.wingL.rotation.set(ws.pitch, Math.max(0.02, 0.2 + ws.sweep), 0.16 + ws.flap - bankBias);
    rig.wings.wingR.rotation.set(ws.pitch, Math.min(-0.02, -0.2 - ws.sweep), -0.16 - ws.flap - bankBias);
  }

  // 7. Cauda: Onda Viajante Carangiforme/Chicote OU FABRIK 5 Vértebras para alvos de ataque exatos!
  if (rig.tail) {
    if (plan.tailWave) {
      const resTW = applyTravelingWaveToTail(
        rig,
        plan.tailWave.phase,
        plan.tailWave.yawAmp,
        plan.tailWave.pitchBias,
        plan.tailWave.pitchWaveAmp,
        plan.tailWave.phaseLag ?? 0.85,
        plan.tailWeight,
      );
      if (resTW) {
        activeChains += 1;
        markers.tailTip = resTW.worldTarget;
      }
    } else if (plan.tailTarget) {
      const resT = applyFabrikToTail(rig, plan.tailTarget, plan.tailWeight);
      if (resT) {
        activeChains += 1;
        totalErr += resT.error;
        markers.tailTip = resT.worldTarget;
      }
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
