// Sistema de rig esquelético completo (THREE.Skeleton + THREE.SkinnedMesh) e animações procedurais contextuais:
// - Hierarquia real de ossos: root -> pelvis -> spine -> chest -> neck -> head
// - Braços completos com 5 DEDOS articulados individuais (thumb, index, middle, ring, pinky)
// - Pernas & patas com quadril -> joelho -> tornozelo -> dedos/garras (e cadeias adaptadas para ave, quadrúpede, aranha, centopeia, tentáculos, cobra, foguete)
// - Cauda articulada em 5 vértebras (tail0..tail4) e asas dorsais (wingL/wingR)
// - Locomoção condicionada à espécie/plano (humanoide, ave/galinha, macaco, quadrúpede, aranha, centopeia, centauro, tanque, rodas, foguete, flutuante, tentáculos, cobra, molas)
// - Combate específico por arma (serra, lâmina, martelo, broca, pinça, escudo, garras, asas, punho)
// - Disparo condicionado às armas de fogo reais (braço esquerdo, direito e/ou canhão dorsal)
// - Ações especiais desbloqueadas por acessórios: Ataque de Cauda (ferrão escorpião, lâmina, clava, chicote), Voo, Investida/Bicada/Mordida e Guarda Blindada.

import * as THREE from 'three';
import type { MaterialRegion, MeshData, SlotId, Vec3 } from '../model/contract.ts';
import type { ArmMode, BodyPlan, LegLocomotion } from '../model/customization.ts';
import {
  buildAvailableAnimations,
  ensureValidAnimation,
  makeRigContext,
  resolveRobotAnimationProfile,
  type AnimationId,
  type AnimationOption,
  type FlightMode,
  type HeadAttackKind,
  type LocomotionProfile,
  type MeleeWeaponKind,
  type RangedWeaponKind,
  type RigContext,
  type RigWeightPhysics,
  type TailAttackKind,
} from './rig-capabilities.ts';

export {
  buildAvailableAnimations,
  ensureValidAnimation,
  makeRigContext,
  resolveRobotAnimationProfile,
  type AnimationId,
  type AnimationOption,
  type FlightMode,
  type HeadAttackKind,
  type LocomotionProfile,
  type MeleeWeaponKind,
  type RangedWeaponKind,
  type RigContext,
  type RigWeightPhysics,
  type TailAttackKind,
};

/** Lista padrão (humanoide armado) mantida como fallback/referência. */
export const ANIMATION_OPTIONS: readonly AnimationOption[] = buildAvailableAnimations(makeRigContext());

export interface EulerPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FingerPose {
  /** Rotação de fechamento (curl) em radianos para polegar e 4 dedos. */
  readonly thumb: number;
  readonly index: number;
  readonly middle: number;
  readonly ring: number;
  readonly pinky: number;
  /** Abertura lateral (splay) entre os dedos. */
  readonly spread: number;
}

export interface ArmPose {
  readonly shoulder: EulerPose;
  readonly elbow: number;
  readonly wrist: EulerPose;
  readonly fingers: FingerPose;
}

export interface LegPose {
  readonly hip: EulerPose;
  readonly knee: number;
  readonly ankle: number;
  readonly toes: number;
  /** Onda secundária para locomoções especiais (aranha/centopeia/tentáculos/cobra). */
  readonly wavePhase: number;
  readonly waveAmp: number;
  /** Ângulo acumulado de giro da roda em torno do eixo X (rad, positivo = rolar para frente +Z). */
  readonly wheelSpin?: number;
}

export interface LegPositionsBounds {
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly wheelRadius?: number;
  readonly wheelCenterY?: number;
  readonly wheelCenterZ?: number;
  readonly wheelHalfWidth?: number;
}

export type StrikeSource = 'left' | 'right' | 'both' | 'tail' | 'head';

export interface CentipedeGaitParams {
  /** Fase principal da onda metacrônica (rad). */
  readonly phase: number;
  /** Fração do ciclo em apoio no solo (caminhada ~0.68, corrida ~0.48). */
  readonly dutyFactor: number;
  /** Atraso de fase entre segmentos consecutivos (rad, ~1.15 para onda retrógrada). */
  readonly phaseLag: number;
  /** Amplitude angular horizontal (yaw) de cada perna (rad). */
  readonly sweepAmp: number;
  /** Amplitude vertical (roll/lift) discreta para descolar o pé no balanço (rad). */
  readonly liftAmp: number;
  /** Amplitude de ondulação lateral em S do tronco (metros: quase reta andando, forte correndo). */
  readonly bodyUndulationAmp: number;
  /** Inclinação vertical progressiva nos segmentos dianteiros (bote/pulo erguido, rad). */
  readonly rearUpPitch: number;
  /** Defasagem entre lados esquerdo e direito (rad, PI = contrafase balanceada). */
  readonly sidePhaseOffset: number;
}

export interface CentipedeLegCycle {
  /** Posição horizontal normalizada do pé [-1 (atrás) .. +1 (à frente)]. */
  readonly sweep: number;
  /** Elevação normalizada do pé [0 (no chão) .. 1 (pico do balanço)]. */
  readonly lift: number;
  /** True quando o pé está apoiado no solo empurrando para trás para impulsionar para frente. */
  readonly inStance: boolean;
}

export interface CentipedeBodyWave {
  /** Deslocamento lateral em X (metros) do segmento na onda em S. */
  readonly lateralX: number;
  /** Guinada tangente (radianos em Y) alinhando a placa dorsal ao eixo instantâneo da curva. */
  readonly yaw: number;
}

export interface SnakeGaitParams {
  /** Fase principal da onda lateral viajante (cabeça -> cauda, rad). */
  readonly phase: number;
  /** Amplitude angular da onda lateral em S (rad) no plano horizontal XZ. */
  readonly waveAmp: number;
  /** Atraso de fase entre vértebras consecutivas (rad, ~1.05 para ~1,2 ondas completas). */
  readonly phaseLag: number;
  /** Enrolamento estático natural em S (0 = livre em movimento, 1 = postura enrolada de repouso/bote). */
  readonly coilAmount: number;
  /** Inclinação vertical (pitch) apenas nos segmentos superiores 1..2 durante salto/bote (rad). */
  readonly strikePitch: number;
  /** Vibração rápida do chocalho na ponta da cauda (rad). */
  readonly rattleBuzz: number;
}

export interface QuadrupedLimbCycle {
  /** Posição longitudinal normalizada da pata [-1 (atrás) .. +1 (à frente)]. */
  readonly sweep: number;
  /** Elevação normalizada da pata durante o balanço [0 (apoiada) .. 1 (pico do balanço)]. */
  readonly lift: number;
  /** True quando a pata está apoiada no solo empurrando o corpo para frente. */
  readonly inStance: boolean;
  /** Impulso final de saída dos dedos (toe-off) no terço final da fase de apoio [0..1]. */
  readonly drive: number;
}

export interface OctopusGaitParams {
  /** Modo biomecânico real de cefalópode: flutuação, rastejo polipodal, jato hidrodinâmico, impulso de sifão ou chicote. */
  readonly mode: 'idle' | 'crawl' | 'jet' | 'surge' | 'lash';
  /** Fase principal do ciclo locomotor (rad). */
  readonly phase: number;
  /** Fator [0..1] de alinhamento hidrodinâmico para trás (jato de escape / torpedo). */
  readonly jetStreamline: number;
  /** Pulso [-1..+1] de contração/expansão do manto durante propulsão ou respiração. */
  readonly mantlePulse: number;
  /** Fator [-1..+1] de abertura/fechamento em guarda-chuva no salto de sifão (-1 = recolhido, +1 = aberto). */
  readonly flare: number;
  /** Intensidade [0..1] de chicotada dos tentáculos frontais em combate. */
  readonly lashIntensity: number;
}

export interface OctopusTentacleChainPose {
  readonly prox: EulerPose;
  readonly mid: EulerPose;
  readonly tip: EulerPose;
}

export interface RigPose {
  /** Deslocamento local da raiz em metros (pulo em Y, recuo em Z, balanço em X). */
  readonly rootOffset: Vec3;
  readonly pelvis: EulerPose;
  readonly spine: EulerPose;
  readonly chest: EulerPose;
  readonly head: EulerPose;
  readonly armL: ArmPose;
  readonly armR: ArmPose;
  readonly legL: LegPose;
  readonly legR: LegPose;
  /** Ângulos [pitch, yaw, roll] para cada uma das 5 vértebras da cauda. */
  readonly tail: readonly [EulerPose, EulerPose, EulerPose, EulerPose, EulerPose];
  /** Rotação das asas (abertura/batimento em X, Y e Z). */
  readonly wingL: EulerPose;
  readonly wingR: EulerPose;
  /** Fluxo de ar/velocidade aparente acoplado à física da capa [vx, vy, vz]. */
  readonly clothAirflow: Vec3;
  /** Pulso [0..1] de disparo da arma esquerda (só > 0 se houver arma de fogo à esquerda!). */
  readonly firePulseL: number;
  /** Pulso [0..1] de disparo da arma direita (só > 0 se houver arma de fogo à direita!). */
  readonly firePulseR: number;
  /** Pulso [0..1] de disparo do canhão dorsal (só > 0 se equipado com canhao_dorsal!). */
  readonly firePulseDorsal: number;
  /** Pulso [0..1] de golpe corpo-a-corpo (usado para faíscas de impacto). */
  readonly strikePulse: number;
  /** Origem do golpe corpo-a-corpo para posicionar faíscas na arma/ponta correta. */
  readonly strikeSource: StrikeSource;
  /** Pulso [0..1] de golpe com a ponta da cauda (ferrão escorpião, lâmina, clava). */
  readonly tailStrikePulse: number;
  /** Pulso [0..1] de golpe com a cabeça (bicada, mordida, investida de chifre). */
  readonly headStrikePulse: number;
  /** Pulso [0..1] de jato/propulsor ativo (foguete, flutuante, voo). */
  readonly thrusterPulse: number;
  /** Fator [0..1] de altura do chão (para escalar/suavizar sombra de contato). */
  readonly airHeight: number;
  /** Pulso [0..1] de contato do passo esquerdo (para sincronizar áudio de passos). */
  readonly stepPulseL: number;
  /** Pulso [0..1] de contato do passo direito (para sincronizar áudio de passos). */
  readonly stepPulseR: number;
  /** Pulso [0..1] de impulsão de salto (áudio de decolagem). */
  readonly jumpPulse: number;
  /** Pulso [0..1] de aterrissagem pesada (áudio de impacto no chão). */
  readonly landPulse: number;
  /** Parâmetros biomecânicos sincronizados para rig segmentado de centopeia. */
  readonly centipede?: CentipedeGaitParams;
  /** Parâmetros biomecânicos sincronizados para cadeia vertebral de 8 ossos da cobra/naga. */
  readonly snake?: SnakeGaitParams;
  /** Parâmetros biomecânicos sincronizados para cadeias hidrostáticas de 8×3 ossos do polvo/kraken. */
  readonly octopus?: OctopusGaitParams;
}

export interface SkinWeightsResult {
  readonly skinIndices: Uint16Array;
  readonly skinWeights: Float32Array;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Normaliza até 4 pesos por vértice garantindo soma exata === 1. */
function writeWeights(
  indices: Uint16Array,
  weights: Float32Array,
  vIdx: number,
  b0: number,
  w0: number,
  b1 = 0,
  w1 = 0,
  b2 = 0,
  w2 = 0,
  b3 = 0,
  w3 = 0,
): void {
  const sum = w0 + w1 + w2 + w3;
  const inv = sum > 1e-6 ? 1 / sum : 1;
  const o = vIdx * 4;
  indices[o] = b0;
  indices[o + 1] = b1;
  indices[o + 2] = b2;
  indices[o + 3] = b3;
  weights[o] = sum > 1e-6 ? w0 * inv : 1;
  weights[o + 1] = sum > 1e-6 ? w1 * inv : 0;
  weights[o + 2] = sum > 1e-6 ? w2 * inv : 0;
  weights[o + 3] = sum > 1e-6 ? w3 * inv : 0;
}

/** Espaçamento em Z entre segmentos consecutivos de centopeia (alinha torso-plans.ts e legs-feet.ts). */
export const CENTIPEDE_SEG_STEP = 0.22;

/** Coordenada Z local exata do segmento i (i = 0 é a frente / cabeça, i = count-1 é a traseira / cauda). */
export function centipedeSegmentZ(index: number, count: number): number {
  const n = clamp(Math.round(count), 3, 7);
  const zStart = ((n - 1) * CENTIPEDE_SEG_STEP) / 2;
  return zStart - index * CENTIPEDE_SEG_STEP;
}

/**
 * Ciclo biomecânico real de uma perna de centopeia (Scolopendra):
 * - Fase de BALANÇO (swing, fração 1 - dutyFactor): pé ergue discretamente (lift > 0) e avança PARA FRENTE (-1 -> +1).
 * - Fase de APOIO (stance, fração dutyFactor): pé toca o solo (lift === 0) e empurra PARA TRÁS (+1 -> -1) para impulsionar!
 */
export function evaluateCentipedeLegCycle(phase: number, dutyFactor = 0.68): CentipedeLegCycle {
  const twoPi = Math.PI * 2;
  const u = (((phase % twoPi) + twoPi) % twoPi) / twoPi;
  const df = clamp(dutyFactor, 0.35, 0.85);
  const sf = 1 - df;
  if (u < sf) {
    const t = u / sf;
    return {
      sweep: -Math.cos(t * Math.PI),
      lift: Math.sin(t * Math.PI),
      inStance: false,
    };
  }
  const t = (u - sf) / df;
  return {
    sweep: 1 - 2 * t,
    lift: 0,
    inStance: true,
  };
}

/**
 * Onda lateral viajante (cabeça -> cauda) dos segmentos da centopeia:
 * - Caminhada: quase reta (undulationAmp ~0.014m)
 * - Corrida: onda em S pronunciada (undulationAmp ~0.082m) com guinada tangente exata por tergito!
 */
export function evaluateCentipedeBodyWave(
  segIndex: number,
  _count: number,
  phase: number,
  undulationAmp: number,
  phaseLag = 1.15,
): CentipedeBodyWave {
  if (Math.abs(undulationAmp) < 1e-5) {
    return { lateralX: 0, yaw: 0 };
  }
  const segPhase = phase - segIndex * phaseLag;
  const lateralX = Math.sin(segPhase) * undulationAmp;
  // Derivada dx/dz da curva x(z) = A * sin(phase - ((zStart - z)/step)*lag) => dx/dz = A * (lag/step) * cos(segPhase)
  const slope = undulationAmp * (phaseLag / CENTIPEDE_SEG_STEP) * Math.cos(segPhase);
  const yaw = clamp(Math.atan(slope), -0.52, 0.52);
  return { lateralX, yaw };
}

/** Número de ossos vertebrais na cadeia serpentina de cauda_cobra (cintura -> corpo no solo -> chocalho). */
export const SNAKE_BONE_COUNT = 8;

/** Posições locais de repouso (bind pose) dos 8 ossos vertebrais da serpente, alinhadas com legs-feet.ts. */
export const SNAKE_SPINE_ANCHORS: readonly Vec3[] = [
  [0, 0, 0],
  [0, -0.34, -0.06],
  [0, -0.73, -0.24],
  [0, -0.75, -0.52],
  [0, -0.76, -0.8],
  [0, -0.77, -1.08],
  [0, -0.785, -1.36],
  [0, -0.75, -1.58],
];

const SNAKE_AMP_ENVELOPE: readonly number[] = [0.16, 0.36, 0.78, 1.0, 1.05, 0.98, 0.86, 0.72];
const SNAKE_REST_COIL: readonly number[] = [0.06, 0.24, 0.46, 0.14, -0.38, -0.48, -0.1, 0.28];

/**
 * Ângulo alvo mundial (em Y, plano horizontal XZ) da vértebra i da serpente na onda lateral viajante:
 * - Onda propaga cabeça -> cauda (`phase - i * phaseLag`);
 * - Envelope biológico: amplitude mínima na cintura (estabilização cranial), pico nas curvas em S no solo!
 */
export function evaluateSnakeSpineWorldYaw(
  boneIndex: number,
  phase: number,
  waveAmp: number,
  phaseLag = 1.05,
  coilAmount = 0,
): number {
  const i = clamp(Math.round(boneIndex), 0, SNAKE_BONE_COUNT - 1);
  const env = SNAKE_AMP_ENVELOPE[i] ?? 0.8;
  const coil = (SNAKE_REST_COIL[i] ?? 0) * coilAmount;
  return Math.sin(phase - i * phaseLag) * waveAmp * env + coil;
}

/**
 * Ângulo diferencial local (rotY) do osso vertebral i na cadeia pai->filho da serpente.
 * Garante que a orientação acumulada no plano XZ siga exatamente a onda viajante sem enrolar em espiral fechada!
 */
export function evaluateSnakeSpineJointYaw(
  boneIndex: number,
  phase: number,
  waveAmp: number,
  phaseLag = 1.05,
  coilAmount = 0,
): number {
  const cur = evaluateSnakeSpineWorldYaw(boneIndex, phase, waveAmp, phaseLag, coilAmount);
  if (boneIndex <= 0) return cur;
  const prev = evaluateSnakeSpineWorldYaw(boneIndex - 1, phase, waveAmp, phaseLag, coilAmount);
  return cur - prev;
}

/**
 * Ciclo biomecânico de pata quadrúpede:
 * - Balanço (fração 1 - dutyFactor): pata ergue (`lift > 0`), dobra cotovelo/joelho/punho e avança `-1 -> +1`.
 * - Apoio (fração dutyFactor): pata firme no solo (`lift === 0`), empurra linearmente `+1 -> -1` com impulso final `drive`.
 */
export function evaluateQuadrupedLimbCycle(phase: number, dutyFactor = 0.66): QuadrupedLimbCycle {
  const twoPi = Math.PI * 2;
  const u = (((phase % twoPi) + twoPi) % twoPi) / twoPi;
  const df = clamp(dutyFactor, 0.25, 0.82);
  const sf = 1 - df;
  if (u < sf) {
    const t = u / sf;
    return {
      sweep: -Math.cos(t * Math.PI),
      lift: Math.sin(t * Math.PI),
      inStance: false,
      drive: 0,
    };
  }
  const t = (u - sf) / df;
  const drive = t > 0.65 ? Math.sin(((t - 0.65) / 0.35) * Math.PI) : 0;
  return {
    sweep: 1 - 2 * t,
    lift: 0,
    inStance: true,
    drive,
  };
}

function centipedeStepPulse(phase: number, dutyFactor: number): number {
  const twoPi = Math.PI * 2;
  const u = (((phase % twoPi) + twoPi) % twoPi) / twoPi;
  const sf = 1 - clamp(dutyFactor, 0.35, 0.85);
  const win = 0.14;
  if (u >= sf && u < sf + win) {
    return Math.sin(((u - sf) / win) * Math.PI);
  }
  return 0;
}

/**
 * Calcula pesos de skinning suaves para o tronco:
 * - Para centopeia: 1 osso raiz + N ossos de segmento (seg_0..seg_{N-1}) rígidos nos tergitos e suaves nos foles!
 * - Demais planos: Bone 0: pelvis, Bone 1: spine, Bone 2: chest.
 */
export function computeTorsoSkinWeights(
  positions: Float32Array,
  bodyPlan: BodyPlan,
  segmentCount = 5,
): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  if (bodyPlan === 'centopeia') {
    const segs = clamp(Math.round(segmentCount), 3, 7);
    const zSegs: number[] = [];
    for (let s = 0; s < segs; s += 1) zSegs.push(centipedeSegmentZ(s, segs));

    for (let i = 0; i < count; i += 1) {
      const z = positions[i * 3 + 2] ?? 0;
      let best = 0;
      let bestDist = Infinity;
      for (let s = 0; s < segs; s += 1) {
        const d = Math.abs(z - zSegs[s]!);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
      // Cada tergito blindado gira rigidamente com seu osso; apenas o fole central entre segmentos faz transição suave!
      const dz = z - zSegs[best]!;
      const neighbor = dz < 0 ? best + 1 : best - 1;
      if (neighbor >= 0 && neighbor < segs && Math.abs(dz) > 0.088) {
        const blend = smoothstep(0.088, CENTIPEDE_SEG_STEP * 0.5 + 0.015, Math.abs(dz)) * 0.5;
        writeWeights(skinIndices, skinWeights, i, 1 + best, 1 - blend, 1 + neighbor, blend);
      } else {
        writeWeights(skinIndices, skinWeights, i, 1 + best, 1);
      }
    }
    return { skinIndices, skinWeights };
  }

  const horizontal = bodyPlan === 'quadrupede' || bodyPlan === 'aranha';

  for (let i = 0; i < count; i += 1) {
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    if (horizontal) {
      const wMid = smoothstep(-0.18, -0.02, z);
      const wFront = smoothstep(0.06, 0.22, z);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wMid, 1, wMid * (1 - wFront), 2, wFront);
    } else {
      const wSpine = smoothstep(0.08, 0.16, y);
      const wChest = smoothstep(0.19, 0.28, y);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wSpine, 1, wSpine * (1 - wChest), 2, wChest);
    }
  }
  return { skinIndices, skinWeights };
}

/**
 * Calcula pesos de skinning para braço COM 5 DEDOS ARTICULADOS INDIVIDUAIS:
 * Bone 0: shoulder / upperArm
 * Bone 1: forearm (cotovelo em y = -0.325)
 * Bone 2: hand    (pulso em y = -0.585)
 * Bone 3..7: thumb, index, middle, ring, pinky
 */
export function computeArmSkinWeights(
  positions: Float32Array,
  armMode: ArmMode,
): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const hasFingers = armMode === 'padrao' || armMode === 'membro';
  const isWingArm = armMode === 'asa';
  const isQuadPaw = armMode === 'pata';

  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;

    if (isWingArm) {
      const ax = Math.abs(x);
      const wMid = smoothstep(0.12, 0.22, ax);
      const wTip = smoothstep(0.26, 0.34, ax);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wMid, 1, wMid * (1 - wTip), 2, wTip);
      continue;
    }

    if (isQuadPaw) {
      const wElbow = smoothstep(-0.265, -0.355, y);
      const wWrist = smoothstep(-0.565, -0.632, y);
      const wToes = wWrist * smoothstep(0.045, 0.09, z) * smoothstep(-0.64, -0.69, y);
      writeWeights(
        skinIndices,
        skinWeights,
        i,
        0,
        1 - wElbow,
        1,
        wElbow * (1 - wWrist),
        2,
        wWrist * (1 - wToes),
        4,
        wToes,
      );
      continue;
    }

    if (armMode === 'bazooka') {
      const wTube = smoothstep(-0.18, -0.25, y);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wTube, 1, wTube);
      continue;
    }

    const wForearm = smoothstep(-0.285, -0.365, y);
    if (!hasFingers) {
      const wHand = smoothstep(-0.55, -0.61, y);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wForearm, 1, wForearm * (1 - wHand), 2, wHand);
      continue;
    }

    const wHand = smoothstep(-0.555, -0.61, y);
    if (wHand < 0.01) {
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wForearm, 1, wForearm);
      continue;
    }

    const wThumb = wHand * smoothstep(0.045, 0.06, z) * smoothstep(-0.6, -0.63, y);
    const wFingerBand = wHand * (1 - wThumb) * smoothstep(-0.668, -0.698, y);

    if (wThumb > 0.02 && wFingerBand < 0.25) {
      writeWeights(skinIndices, skinWeights, i, 2, 1 - wThumb, 3, wThumb);
      continue;
    }

    if (wFingerBand > 0.01) {
      const relZ = z - 0.014;
      let fBone = 5;
      if (relZ > 0.024) fBone = 4;
      else if (relZ > 0.0) fBone = 5;
      else if (relZ > -0.024) fBone = 6;
      else fBone = 7;
      writeWeights(skinIndices, skinWeights, i, 2, 1 - wFingerBand, fBone, wFingerBand);
      continue;
    }

    writeWeights(skinIndices, skinWeights, i, 0, 1 - wForearm, 1, wForearm * (1 - wHand), 2, wHand);
  }

  return { skinIndices, skinWeights };
}

/**
 * Calcula pesos de skinning para pernas e patas (bípede, ave, quadrúpede, aranha, centopeia, tentáculos, cobra, esteira).
 */
export function computeLegSkinWeights(
  positions: Float32Array,
  locomotion: LegLocomotion,
  bounds: LegPositionsBounds,
  segmentCount = 5,
  sideSign: 1 | -1 = 1,
  region?: MaterialRegion,
): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  if (locomotion === 'aranha') {
    // 5 ossos independentes: 0 = hip (haste central interna no tórax), 1..4 = leg0..leg3 (4 pernas IRMÃS!)
    // Cada perna inteira (esfera da coxa p0 em [0.02*s, -0.01, zHip] + fêmur + joelho + tarso) liga-se 100% ao seu próprio osso
    // via distância 2D real às polilinhas em XZ — evitando rasgar ou esticar a base da coxa na articulação!
    const segsXZ: readonly (readonly [number, number, number, number, number, number])[] = [
      [0.02, 0.14, 0.42 * 0.62, 0.14 + 0.48 * 0.52, 0.42, 0.14 + 0.48],
      [0.02, 0.06, 0.56 * 0.62, 0.06 + 0.18 * 0.52, 0.56, 0.06 + 0.18],
      [0.02, -0.02, 0.56 * 0.62, -0.02 - 0.16 * 0.52, 0.56, -0.02 - 0.16],
      [0.02, -0.1, 0.44 * 0.62, -0.1 - 0.46 * 0.52, 0.44, -0.1 - 0.46],
    ];
    const distPtSegSq = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;
      const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
      const cx = ax + dx * t;
      const cz = az + dz * t;
      return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    };
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const outwardX = x * sideSign;
      if (outwardX <= -0.012) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      let bestLeg = 0;
      let bestDistSq = Infinity;
      for (let l = 0; l < 4; l += 1) {
        const [x0, z0, x1, z1, x2, z2] = segsXZ[l]!;
        const d0 = distPtSegSq(outwardX, z, x0, z0, x1, z1);
        const d1 = distPtSegSq(outwardX, z, x1, z1, x2, z2);
        const d = Math.min(d0, d1);
        if (d < bestDistSq) {
          bestDistSq = d;
          bestLeg = l;
        }
      }
      writeWeights(skinIndices, skinWeights, i, 1 + bestLeg, 1);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'centopeia') {
    // 1 osso raiz (hip = 0) + N ossos dedicados (1..N), um por perna real — 100% dos vértices ligados à sua perna!
    const segs = clamp(Math.round(segmentCount), 3, 7);
    const zLegs: number[] = [];
    for (let s = 0; s < segs; s += 1) zLegs.push(centipedeSegmentZ(s, segs));

    for (let i = 0; i < count; i += 1) {
      const z = positions[i * 3 + 2] ?? 0;
      let bestLeg = 0;
      let bestDist = Infinity;
      for (let l = 0; l < segs; l += 1) {
        const d = Math.abs(z - zLegs[l]!);
        if (d < bestDist) {
          bestDist = d;
          bestLeg = l;
        }
      }
      // Cada perna inteira (esfera do quadril, fêmur, joelho, tíbia e tarso) se liga 100% ao seu próprio osso!
      writeWeights(skinIndices, skinWeights, i, 1 + bestLeg, 1);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'tentaculos') {
    // 13 ossos por lado (24 segmentos articulados nos 8 tentáculos!):
    // 0 = hip (base pélvica/manto)
    // Para cada tentáculo k (0..3): prox = 1 + k*3, mid = 2 + k*3, tip = 3 + k*3
    // Permite propagação de curvatura hidrostática (prox -> mid -> tip) como um polvo real!
    const tentacleAngles = [0.36, 1.05, 1.85, 2.62] as const;
    const tentacleReaches = [0.44, 0.5, 0.49, 0.44] as const;
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const horizR = Math.hypot(x, z);
      const dist = Math.hypot(x, y, z);
      const flex = smoothstep(0.075, 0.16, dist);
      if (flex < 0.01) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      // Escolhe o tentáculo (0..3) cujo vetor radial [sin(ang), cos(ang)] melhor se alinha a [|x|, z]
      const ax = Math.abs(x);
      let bestK = 0;
      let bestDot = -Infinity;
      for (let k = 0; k < 4; k += 1) {
        const ang = tentacleAngles[k]!;
        const dot = (ax * Math.sin(ang) + z * Math.cos(ang)) / (horizR + 1e-4);
        if (dot > bestDot) {
          bestDot = dot;
          bestK = k;
        }
      }
      // Fração de comprimento u ao longo da curva real do tentáculo (combina alcance radial + descida em Y)
      const reach = tentacleReaches[bestK]!;
      const uRad = clamp((horizR - 0.03) / Math.max(0.25, reach), 0, 1);
      const uY = clamp((-y - 0.04) / 0.74, 0, 1);
      const u = clamp(uRad * 0.62 + uY * 0.38, 0, 1);

      const bProx = 1 + bestK * 3;
      const bMid = bProx + 1;
      const bTip = bProx + 2;

      if (u < 0.44) {
        const wMid = smoothstep(0.22, 0.44, u);
        writeWeights(skinIndices, skinWeights, i, 0, 1 - flex, bProx, flex * (1 - wMid), bMid, flex * wMid);
      } else {
        const wTip = smoothstep(0.56, 0.82, u);
        writeWeights(skinIndices, skinWeights, i, bProx, (1 - smoothstep(0.44, 0.62, u)) * 0.25, bMid, 1 - wTip, bTip, wTip);
      }
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'centauro') {
    // 5 ossos: 0 = hip (sela), 1 = frontHip -> 2 = frontKnee (z >= -0.04), 3 = rearHip -> 4 = rearKnee (z < -0.04)!
    for (let i = 0; i < count; i += 1) {
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const wLeg = smoothstep(-0.02, -0.1, y);
      if (wLeg < 0.01) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      const wKnee = smoothstep(-0.32, -0.44, y);
      if (z >= -0.04) {
        writeWeights(skinIndices, skinWeights, i, 0, 1 - wLeg, 1, wLeg * (1 - wKnee), 2, wLeg * wKnee);
      } else {
        writeWeights(skinIndices, skinWeights, i, 0, 1 - wLeg, 3, wLeg * (1 - wKnee), 4, wLeg * wKnee);
      }
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'cauda_cobra') {
    // Cadeia vertebral de 8 ossos (snake_0..snake_7): projeta cada vértice no segmento mais próximo da polilinha real da serpente!
    const anchors = SNAKE_SPINE_ANCHORS;
    const segCount = anchors.length - 1;
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      let bestSeg = 0;
      let bestT = 0;
      let bestDistSq = Infinity;
      for (let s = 0; s < segCount; s += 1) {
        const a = anchors[s]!;
        const b = anchors[s + 1]!;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const lenSq = dx * dx + dy * dy + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / lenSq, 0, 1);
        const px = a[0] + dx * t;
        const py = a[1] + dy * t;
        const pz = a[2] + dz * t;
        const dSq = (x - px) * (x - px) + (y - py) * (y - py) + (z - pz) * (z - pz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSeg = s;
          bestT = t;
        }
      }
      writeWeights(skinIndices, skinWeights, i, bestSeg, 1 - bestT, bestSeg + 1, bestT);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'sereia' || locomotion === 'espiral_energia') {
    let maxDist = 0.2;
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const d = Math.hypot(x, y, z);
      if (d > maxDist) maxDist = d;
    }
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const t = clamp(Math.hypot(x, y, z) / maxDist, 0, 1);
      const s = t * 3;
      const b = Math.min(2, Math.floor(s));
      const f = s - b;
      writeWeights(skinIndices, skinWeights, i, b, 1 - f, b + 1, f);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'rodas') {
    // Isola 100% os vértices giratórios da roda (pneu, aros, raios, cubo e tampa emissiva) no osso 2 (`wheel_axle`),
    // mantendo coxa, carenagem, garfo duplo, para-lama e pinça de freio rígidos nos ossos 0/1 (`hip`/`shin`)!
    const axisX = sideSign * 0.004;
    const wheelR = bounds.wheelRadius ?? 0.152;
    const cy = bounds.wheelCenterY ?? (bounds.minY + wheelR);
    const cz = bounds.wheelCenterZ ?? 0.032;
    const halfW = bounds.wheelHalfWidth ?? 0.043;
    const kneeY = -0.4;

    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const dx = Math.abs(x - axisX);
      const distYZ = Math.hypot(y - cy, z - cz);

      let isWheelVertex = false;
      if (region === 'acento') {
        const isBrakeCaliper = z < cz - wheelR * 0.34 && y > cy + wheelR * 0.10;
        isWheelVertex = !isBrakeCaliper && distYZ <= wheelR * 0.72 && y < cy + wheelR * 0.78;
      } else if (region === 'emissivo') {
        isWheelVertex = distYZ <= wheelR * 0.24;
      } else if (region === 'placa') {
        // Aros circulares da roda ficam entre r=0.04..0.76*R dentro da largura do pneu; garfo só tem vértices no topo e no centro do cubo (r <= 0.032)
        const isFender = y >= cy + wheelR * 0.80;
        isWheelVertex = !isFender && distYZ >= 0.036 && distYZ <= wheelR * 0.76 && dx <= halfW + 0.008;
      } else if (region === 'junta') {
        // Pneu (cilindro em r ≈ wheelR dentro da largura halfW), excluindo haste do para-lama e tampas laterais do garfo
        const isFenderStrut = y > cy + wheelR * 0.82 && Math.abs(z - cz) < 0.036 && dx < 0.025 && distYZ < wheelR - 0.004;
        const isForkCap = dx > halfW + 0.003 && distYZ < 0.036;
        isWheelVertex = !isFenderStrut && !isForkCap && distYZ >= wheelR * 0.84 && distYZ <= wheelR + 0.012 && dx <= halfW + 0.004;
      } else {
        // Fallback geométrico sem tag de região
        const isFender = y >= cy + wheelR * 0.82 && distYZ > wheelR - 0.004;
        const isBrakeCaliper = z < cz - wheelR * 0.34 && y > cy + wheelR * 0.12 && distYZ > wheelR * 0.42;
        const isForkCap = dx > halfW + 0.002 && distYZ < 0.038;
        isWheelVertex = !isFender && !isBrakeCaliper && !isForkCap && distYZ <= wheelR + 0.008 && dx <= halfW + 0.005 && y < cy + wheelR + 0.01;
      }

      if (isWheelVertex) {
        writeWeights(skinIndices, skinWeights, i, 2, 1);
      } else {
        const wShin = smoothstep(kneeY + 0.045, kneeY - 0.045, y);
        writeWeights(skinIndices, skinWeights, i, 0, 1 - wShin, 1, wShin);
      }
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'monoroda') {
    // Monorroda giroscópica: lado direito é garfo/chassi estático; lado esquerdo tem a roda gigante em (0, -0.48, 0) (r=0.40)
    // Isola 100% pneu, garras radiais, raios em estrela, aro e cubo no osso 2 (`wheel_axle`)!
    const wheelY = -0.48;
    const midY = (bounds.minY + bounds.maxY) * 0.5;
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      if (sideSign > 0) {
        const distYZ = Math.hypot(y - wheelY, z);
        const isUpperBar = y > -0.068;
        const isFork = x > 0.1105 && !(distYZ <= 0.084 && x <= 0.13);
        const isBrakeCaliper = y > -0.305 && y < -0.215 && z < -0.19 && z > -0.285 && distYZ > 0.268 && distYZ < 0.375;
        if (!isUpperBar && !isFork && !isBrakeCaliper && distYZ <= 0.435) {
          writeWeights(skinIndices, skinWeights, i, 2, 1);
          continue;
        }
      }
      const wLow = smoothstep(midY + 0.08, midY - 0.12, y);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wLow, 1, wLow);
    }
    return { skinIndices, skinWeights };
  }

  if (
    locomotion === 'esteira' ||
    locomotion === 'flutuante' ||
    locomotion === 'anel_orbital' ||
    locomotion === 'pods_flutuantes'
  ) {
    const midY = (bounds.minY + bounds.maxY) * 0.5;
    for (let i = 0; i < count; i += 1) {
      const y = positions[i * 3 + 1] ?? 0;
      const wLow = smoothstep(midY + 0.08, midY - 0.12, y);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wLow, 1, wLow);
    }
    return { skinIndices, skinWeights };
  }

  const isQuad = locomotion === 'quadrupede';
  const isBird = locomotion === 'ave_reversa';
  const kneeY = isQuad ? -0.26 : isBird ? -0.32 : locomotion === 'foguete' ? -0.34 : -0.43;
  const ankleY = isQuad ? -0.62 : -0.84;
  const toeStartZ = isQuad ? 0.035 : 0.065;
  const toeY = bounds.minY + 0.085;

  for (let i = 0; i < count; i += 1) {
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    const wShin = smoothstep(kneeY + 0.045, kneeY - 0.045, y);
    const wFoot = smoothstep(ankleY + 0.04, ankleY - 0.035, y);
    const wToes = wFoot * smoothstep(toeStartZ - 0.025, toeStartZ + 0.035, z) * smoothstep(toeY + 0.02, toeY - 0.02, y);
    writeWeights(
      skinIndices,
      skinWeights,
      i,
      0,
      1 - wShin,
      1,
      wShin * (1 - wFoot),
      2,
      wFoot * (1 - wToes),
      3,
      wToes,
    );
  }
  return { skinIndices, skinWeights };
}

/** Calcula pesos suaves para uma cadeia de cauda de 5 ossos (tail0..tail4). Detecta arco de escorpião e usa projeção em polilinha curva! */
export function computeTailSkinWeights(
  positions: Float32Array,
  isScorpion?: boolean,
): { weights: SkinWeightsResult; maxLength: number; tipDir: Vec3; anchors?: readonly [Vec3, Vec3, Vec3, Vec3, Vec3] } {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  let maxDist = 0.15;
  let maxY = -Infinity;
  let minZ = Infinity;
  let farX = 0;
  let farY = 0;
  let farZ = -0.5;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    const d = Math.hypot(x, y, z);
    if (d > maxDist) {
      maxDist = d;
      farX = x;
      farY = y;
      farZ = z;
    }
  }

  // Detecta automaticamente cauda arqueada de escorpião (sobe alto em +Y atrás do dorso em -Z)
  const scorpionArch = isScorpion ?? (maxY > 0.55 && minZ < -0.2);
  if (scorpionArch) {
    const scaleLen = Math.max(0.55, maxY / 1.18);
    const anchors: readonly [Vec3, Vec3, Vec3, Vec3, Vec3] = [
      [0, 0, 0],
      [0, 0.14 * scaleLen, -0.34 * scaleLen],
      [0, 0.58 * scaleLen, -0.48 * scaleLen],
      [0, 1.04 * scaleLen, -0.3 * scaleLen],
      [0, 1.15 * scaleLen, 0.08 * scaleLen],
    ];
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      let bestSeg = 0;
      let bestT = 0;
      let bestDistSq = Infinity;
      for (let s = 0; s < 4; s += 1) {
        const a = anchors[s]!;
        const b = anchors[s + 1]!;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const lenSq = dx * dx + dy * dy + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / lenSq, 0, 1);
        const px = a[0] + dx * t;
        const py = a[1] + dy * t;
        const pz = a[2] + dz * t;
        const dSq = (x - px) * (x - px) + (y - py) * (y - py) + (z - pz) * (z - pz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSeg = s;
          bestT = t;
        }
      }
      // Ponta do ferrão além do bulbo (z > anchor[4].z) segue 100% o osso terminal tail_4
      if (bestSeg === 3 && bestT >= 0.98 && z > anchors[4][2]) {
        writeWeights(skinIndices, skinWeights, i, 4, 1);
      } else {
        writeWeights(skinIndices, skinWeights, i, bestSeg, 1 - bestT, bestSeg + 1, bestT);
      }
    }
    const len = Math.hypot(farX, farY, farZ) || 1;
    return {
      weights: { skinIndices, skinWeights },
      maxLength: maxDist,
      tipDir: [farX / len, farY / len, farZ / len],
      anchors,
    };
  }

  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    const t = clamp(Math.hypot(x, y, z) / maxDist, 0, 1);
    const s = t * 4;
    const b = Math.min(3, Math.floor(s));
    const f = s - b;
    writeWeights(skinIndices, skinWeights, i, b, 1 - f, b + 1, f);
  }
  const len = Math.hypot(farX, farY, farZ) || 1;
  return {
    weights: { skinIndices, skinWeights },
    maxLength: maxDist,
    tipDir: [farX / len, farY / len, farZ / len],
  };
}

/**
 * Avalia os ângulos de curvatura hidrostática (prox -> mid -> tip) de um tentáculo individual de polvo/kraken.
 * - `index` 0..3 (0 = frontal, 1 = lateral-frontal, 2 = lateral-traseiro, 3 = traseiro)
 * - `sideSign` +1 (esquerdo) ou -1 (direito)
 * Propaga ondas de curvatura da base até a ponta com atraso de fase real (hidrostato muscular sem ossos rígidos!).
 */
export function evaluateOctopusTentaclePose(
  index: number,
  sideSign: 1 | -1,
  gait: OctopusGaitParams,
): OctopusTentacleChainPose {
  // Defasagens em razões quase-primas: sistema nervoso descentralizado de polvo (nenhum par repete idêntico!)
  const armPhaseOffsets = [0, 1.42, 2.86, 4.35] as const;
  const armOffset = armPhaseOffsets[index % 4]! + (sideSign < 0 ? 0.88 : 0);
  const ph = gait.phase + armOffset;
  const isFront = index <= 1;

  if (gait.mode === 'jet') {
    // PROPULSÃO A JATO CEFALÓPODE:
    // Todos os 8 tentáculos varrem para trás (-Z) formando um cone hidrodinâmico de torpedo,
    // enquanto ondulações rápidas de arrasto fluem da base para a ponta!
    const s = clamp(gait.jetStreamline, 0, 1);
    const frontSweepX = isFront ? 0.86 : 0.42;
    const inwardZ = -sideSign * (index === 1 || index === 2 ? 0.56 : 0.34);
    const ripple0 = Math.sin(ph * 1.35) * 0.1;
    const ripple1 = Math.sin(ph * 1.35 - 1.15) * 0.22;
    const ripple2 = Math.sin(ph * 1.35 - 2.3) * 0.38;
    const surgeTighten = Math.max(0, gait.mantlePulse) * 0.16;
    return {
      prox: {
        x: frontSweepX * s + surgeTighten + ripple0,
        y: sideSign * (isFront ? -0.28 : 0.14) * s,
        z: (inwardZ - sideSign * surgeTighten * 0.5) * s,
      },
      mid: {
        x: (0.28 + ripple1) * s,
        y: Math.cos(ph * 1.35 - 1.0) * 0.14,
        z: -sideSign * (0.14 + ripple1 * 0.35),
      },
      tip: {
        x: 0.12 + ripple2,
        y: Math.sin(ph * 1.5 - 2.2) * 0.24,
        z: sideSign * ripple2 * 0.4,
      },
    };
  }

  if (gait.mode === 'surge') {
    // SALTO DE SIFÃO: abre em guarda-chuva na preparação/descida (flare > 0), fecha em torpedo na subida (flare < 0)
    const f = gait.flare;
    const wave1 = Math.sin(ph - 0.9) * 0.16;
    const wave2 = Math.sin(ph - 1.9) * 0.3;
    return {
      prox: {
        x: (isFront ? -0.26 : 0.26) * f + (f < 0 ? 0.38 * -f : 0),
        y: Math.sin(ph) * 0.08,
        z: sideSign * (0.48 * f),
      },
      mid: {
        x: -0.22 * f + wave1,
        y: Math.cos(ph - 0.8) * 0.12,
        z: sideSign * (0.24 * f),
      },
      tip: {
        x: 0.28 * f + wave2,
        y: Math.sin(ph - 1.8) * 0.18,
        z: sideSign * (0.16 * f + wave2 * 0.35),
      },
    };
  }

  if (gait.mode === 'lash') {
    // COMBATE KRAKEN: tentáculos traseiros (2,3) ancoram firme no solo; frontais (0,1) chicoteiam à frente!
    if (!isFront) {
      const brace = Math.sin(ph * 0.7) * 0.08;
      return {
        prox: { x: 0.12 + brace, y: 0, z: sideSign * 0.24 },
        mid: { x: -0.1, y: Math.cos(ph) * 0.08, z: sideSign * 0.12 },
        tip: { x: 0.24 + Math.sin(ph - 1.2) * 0.16, y: 0, z: -sideSign * 0.08 },
      };
    }
    const whip = gait.lashIntensity * (sideSign > 0 ? Math.max(0, Math.sin(gait.phase)) : Math.max(0, -Math.sin(gait.phase)));
    const lag1 = Math.sin(gait.phase - 0.65) * gait.lashIntensity;
    const lag2 = Math.sin(gait.phase - 1.35) * gait.lashIntensity;
    return {
      prox: { x: -0.52 - whip * 0.58, y: -sideSign * whip * 0.28, z: sideSign * (0.26 + whip * 0.16) },
      mid: { x: -0.32 + lag1 * 0.42, y: -sideSign * lag1 * 0.22, z: sideSign * 0.12 },
      tip: { x: -0.18 + lag2 * 0.62, y: sideSign * lag2 * 0.28, z: sideSign * lag2 * 0.2 },
    };
  }

  if (gait.mode === 'crawl') {
    // RASTEJO POLIPODAL REAL NO FUNDO DO MAR:
    // Ciclo assimétrico por tentáculo: estende via onda de curvatura (bend propagation), ancora ventosas e empurra o manto!
    const reachWave = Math.sin(ph); // +1 = estendendo à frente/fora, -1 = empurrando para trás/dentro
    const lift = Math.max(0, Math.cos(ph)); // >0 durante reposicionamento aéreo; 0 durante apoio das ventosas!
    const bendMid = Math.sin(ph - 1.05); // onda viajante base -> meio
    const bendTip = Math.sin(ph - 2.15); // onda viajante meio -> ponta

    if (isFront) {
      // Tentáculos frontais alcançam para frente (+Z), plantam ventosas e PUXAM o manto!
      return {
        prox: {
          x: -0.14 - reachWave * 0.28,
          y: sideSign * (reachWave * 0.22),
          z: sideSign * (0.06 + lift * 0.28),
        },
        mid: {
          x: 0.18 + bendMid * 0.34 - lift * 0.18,
          y: sideSign * bendMid * 0.18,
          z: sideSign * (0.05 + bendMid * 0.16),
        },
        tip: {
          x: 0.24 + bendTip * 0.44,
          y: sideSign * bendTip * 0.24,
          z: -sideSign * (0.08 - bendTip * 0.2),
        },
      };
    }
    // Tentáculos traseiros/laterais empurram por extensão hidráulica (push-off) enquanto o manto desliza!
    return {
      prox: {
        x: 0.14 - reachWave * 0.26,
        y: -sideSign * (reachWave * 0.2),
        z: sideSign * (0.04 + lift * 0.24),
      },
      mid: {
        x: -0.12 + bendMid * 0.3,
        y: -sideSign * bendMid * 0.16,
        z: sideSign * (0.06 - bendMid * 0.15),
      },
      tip: {
        x: 0.2 + bendTip * 0.42,
        y: sideSign * bendTip * 0.26,
        z: sideSign * bendTip * 0.22,
      },
    };
  }

  // IDLE: respiração flutuante + pontas exploratórias descentralizadas (curvando/descurvando independentemente)
  const slow = ph * 0.65;
  return {
    prox: {
      x: Math.sin(slow) * 0.12,
      y: Math.cos(slow * 0.85) * 0.1,
      z: sideSign * (0.05 + Math.sin(slow + 0.6) * 0.1),
    },
    mid: {
      x: Math.sin(slow - 1.1) * 0.22,
      y: Math.cos(slow * 0.9 - 0.9) * 0.14,
      z: sideSign * Math.sin(slow - 0.8) * 0.14,
    },
    tip: {
      x: 0.12 + Math.sin(slow * 1.25 - 2.1) * 0.34,
      y: Math.cos(slow * 1.1 - 1.9) * 0.24,
      z: sideSign * Math.sin(slow * 1.2 - 1.7) * 0.2,
    },
  };
}

/** Calcula pesos suaves para asas dorsais (Bone 0 = mount central, Bone 1 = wingL (+X), Bone 2 = wingR (-X)). */
export function computeWingSkinWeights(positions: Float32Array): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    if (x >= 0) {
      const wL = smoothstep(0.04, 0.09, x);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wL, 1, wL);
    } else {
      const wR = smoothstep(0.04, 0.09, -x);
      writeWeights(skinIndices, skinWeights, i, 0, 1 - wR, 2, wR);
    }
  }
  return { skinIndices, skinWeights };
}

// ---------- Helpers de pose ----------

const ZERO_EULER: EulerPose = { x: 0, y: 0, z: 0 };
const RELAXED_FINGERS: FingerPose = { thumb: 0.22, index: 0.2, middle: 0.25, ring: 0.29, pinky: 0.32, spread: 0.04 };
const CLENCHED_FINGERS: FingerPose = { thumb: 0.95, index: 1.25, middle: 1.3, ring: 1.32, pinky: 1.35, spread: -0.04 };
const CLAW_FINGERS: FingerPose = { thumb: 0.55, index: 0.72, middle: 0.76, ring: 0.78, pinky: 0.82, spread: 0.22 };

function tailWave(time: number, freq: number, yawAmp: number, pitchBase = 0, pitchAmp = 0.06): readonly [EulerPose, EulerPose, EulerPose, EulerPose, EulerPose] {
  return [
    { x: pitchBase + Math.sin(time * freq) * pitchAmp, y: Math.sin(time * freq) * yawAmp * 0.7, z: 0 },
    { x: pitchBase * 0.8 + Math.sin(time * freq - 0.55) * pitchAmp, y: Math.sin(time * freq - 0.55) * yawAmp * 0.85, z: 0 },
    { x: pitchBase * 0.6 + Math.sin(time * freq - 1.1) * pitchAmp, y: Math.sin(time * freq - 1.1) * yawAmp, z: 0 },
    { x: pitchBase * 0.4 + Math.sin(time * freq - 1.65) * pitchAmp, y: Math.sin(time * freq - 1.65) * yawAmp * 1.1, z: 0 },
    { x: pitchBase * 0.2 + Math.sin(time * freq - 2.2) * pitchAmp, y: Math.sin(time * freq - 2.2) * yawAmp * 1.2, z: 0 },
  ];
}

/**
 * Curva de impacto real de combate (u em 0..1):
 * - 0.00..0.28: antecipação (puxa para trás acumulando energia)
 * - 0.28..0.46: golpe explosivo de alta aceleração (snap!)
 * - 0.46..0.58: micro hit-stop no ápice do impacto (sensação de peso/colisão!)
 * - 0.58..1.00: follow-through amortecido retornando à guarda
 */
export function impactStrikeCurve(u: number): number {
  const t = clamp(u, 0, 1);
  if (t < 0.28) {
    const p = t / 0.28;
    return -0.32 * Math.sin(p * Math.PI * 0.5);
  }
  if (t < 0.46) {
    const p = (t - 0.28) / 0.18;
    const snap = 1 - Math.pow(1 - p, 3);
    return -0.32 + 1.32 * snap;
  }
  if (t < 0.58) {
    const p = (t - 0.46) / 0.12;
    return 1.0 - Math.sin(p * Math.PI * 3) * 0.035;
  }
  const p = (t - 0.58) / 0.42;
  return Math.pow(1 - p, 1.8);
}

/** Retorna pulso [0..1] nítido no instante em que o pé/pata toca o solo (para áudio sincronizado). */
function stepContactPulse(phase: number): number {
  const norm = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  // Contato acontece em phase ~ 0.5*PI (descida após swing)
  const dist = Math.abs(norm - Math.PI * 0.5);
  return dist < 0.42 ? 1 - dist / 0.42 : 0;
}

function makePose(
  partial: Omit<
    RigPose,
    | 'firePulseL'
    | 'firePulseR'
    | 'firePulseDorsal'
    | 'strikePulse'
    | 'strikeSource'
    | 'tailStrikePulse'
    | 'headStrikePulse'
    | 'thrusterPulse'
    | 'airHeight'
    | 'stepPulseL'
    | 'stepPulseR'
    | 'jumpPulse'
    | 'landPulse'
  > & {
    firePulseL?: number;
    firePulseR?: number;
    firePulseDorsal?: number;
    strikePulse?: number;
    strikeSource?: StrikeSource;
    tailStrikePulse?: number;
    headStrikePulse?: number;
    thrusterPulse?: number;
    airHeight?: number;
    stepPulseL?: number;
    stepPulseR?: number;
    jumpPulse?: number;
    landPulse?: number;
  },
): RigPose {
  return {
    ...partial,
    firePulseL: partial.firePulseL ?? 0,
    firePulseR: partial.firePulseR ?? 0,
    firePulseDorsal: partial.firePulseDorsal ?? 0,
    strikePulse: partial.strikePulse ?? 0,
    strikeSource: partial.strikeSource ?? 'right',
    tailStrikePulse: partial.tailStrikePulse ?? 0,
    headStrikePulse: partial.headStrikePulse ?? 0,
    thrusterPulse: partial.thrusterPulse ?? 0,
    airHeight: partial.airHeight ?? 0,
    stepPulseL: partial.stepPulseL ?? 0,
    stepPulseR: partial.stepPulseR ?? 0,
    jumpPulse: partial.jumpPulse ?? 0,
    landPulse: partial.landPulse ?? 0,
  };
}

/** Adapta a pose de um braço conforme sua geometria real (bazooka aponta em +Z, asa-braço abre lateralmente, etc.). */
function adaptArmPoseForMode(
  pose: ArmPose,
  mode: ArmMode,
  animId: AnimationId,
  firePulse: number,
  sideSign: 1 | -1,
): ArmPose {
  if (mode === 'bazooka') {
    if (animId === 'disparar') {
      const kick = firePulse;
      return {
        ...pose,
        shoulder: { x: -0.05 - kick * 0.18, y: -sideSign * 0.04, z: sideSign * 0.08 },
        elbow: -kick * 0.08,
        wrist: ZERO_EULER,
      };
    }
    if (animId === 'combate') {
      return {
        ...pose,
        shoulder: { x: -0.08 + pose.shoulder.x * 0.14, y: pose.shoulder.y * 0.3, z: sideSign * 0.14 },
        elbow: -0.04,
        wrist: ZERO_EULER,
      };
    }
    return {
      ...pose,
      shoulder: { x: pose.shoulder.x * 0.22 - 0.04, y: pose.shoulder.y * 0.3, z: sideSign * 0.08 },
      elbow: 0,
      wrist: ZERO_EULER,
    };
  }
  if (mode === 'pata' && animId === 'disparar') {
    return {
      ...pose,
      shoulder: { x: -0.1 - firePulse * 0.05, y: 0, z: sideSign * 0.04 },
      elbow: -0.1,
      wrist: { x: 0.14, y: 0, z: 0 },
    };
  }
  return pose;
}

/** Aplica a física de peso do robô (salto, peso nos passos, sobrecarga postural e torque de impacto) sobre a pose avaliada. */
function applyWeightPhysicsToPose(pose: RigPose, animId: AnimationId, ctx: RigContext): RigPose {
  const wp = ctx.weightPhysics;
  if (!wp) return pose;

  const heavy = clamp((wp.loadRatio - 0.72) / 0.55, 0, 1);
  const overload = wp.sobrecarga ? 1 : 0;
  const airborne =
    ctx.locomotionProfile === 'foguete' ||
    ctx.locomotionProfile === 'flutuante' ||
    ctx.locomotionProfile === 'voo_alado' ||
    ctx.locomotionProfile === 'aquatico';

  let rootY = pose.rootOffset[1];
  let airHeight = pose.airHeight;
  let spineX = pose.spine.x;
  let chestX = pose.chest.x;
  let chestY = pose.chest.y;
  let kneeBoost = 0;

  if (animId === 'pular') {
    const jMult = clamp(wp.jumpHeightMultiplier, 0.35, 1.35);
    if (rootY > 0) {
      rootY *= jMult;
      airHeight = clamp(airHeight * jMult, 0, 1);
    } else if (rootY < 0) {
      // Aterrissagem e agachamento mais profundos em robôs pesados ou sobrecarregados
      rootY *= 1 + heavy * 0.24 + overload * 0.22;
      kneeBoost += heavy * 0.14 + overload * 0.16;
    }
  } else if ((animId === 'caminhar' || animId === 'correr') && !airborne && ctx.locomotionProfile !== 'cobra') {
    // Robôs pesados/sobrecarregados afundam ligeiramente no passo e inclinam o tronco à frente pelo esforço
    rootY -= heavy * 0.026 + overload * 0.032;
    spineX += heavy * 0.04 + overload * 0.085;
    chestX += overload * 0.04;
    kneeBoost += heavy * 0.08 + overload * 0.12;
  } else if (animId === 'parado' && overload > 0 && !airborne && ctx.locomotionProfile !== 'cobra') {
    // Sobrecarga visível em repouso: leve arqueamento do tronco e joelhos sustentando a massa extra
    rootY -= 0.028;
    spineX += 0.085;
    chestX += 0.045;
    kneeBoost += 0.1;
  } else if (animId === 'combate' || animId === 'ataque_cauda') {
    // Torque corporal mais contundente proporcional à massa/força de impacto corpo-a-corpo
    const torque = clamp(wp.meleeImpactMultiplier, 0.85, 1.35);
    chestY *= torque;
    spineX *= 0.85 + torque * 0.15;
  }

  const kneeSign = ctx.locomotionProfile === 'ave' || ctx.locomotion === 'ave_reversa' ? -1 : 1;
  const applyKnee =
    kneeBoost > 0 &&
    ctx.locomotionProfile !== 'tanque' &&
    ctx.locomotionProfile !== 'rodas' &&
    ctx.locomotionProfile !== 'aranha' &&
    ctx.locomotionProfile !== 'centopeia' &&
    ctx.locomotionProfile !== 'tentaculos';

  return {
    ...pose,
    rootOffset: [pose.rootOffset[0], rootY, pose.rootOffset[2]],
    spine: { x: spineX, y: pose.spine.y, z: pose.spine.z },
    chest: { x: chestX, y: chestY, z: pose.chest.z },
    legL: applyKnee ? { ...pose.legL, knee: pose.legL.knee + kneeSign * kneeBoost } : pose.legL,
    legR: applyKnee ? { ...pose.legR, knee: pose.legR.knee + kneeSign * kneeBoost } : pose.legR,
    airHeight,
  };
}

/** Garante que animações de ação (disparo, ataque de cauda, investida, defesa e voo) preservem a anatomia real do corpo inferior (cobra, tentáculos, centopeia, tanque, flutuante, aquático, foguete, alado). */
function applySpeciesBaseStance(
  pose: RigPose,
  animId: AnimationId,
  time: number,
  ctx: RigContext,
): RigPose {
  if (animId === 'parado' || animId === 'caminhar' || animId === 'correr' || animId === 'pular') {
    return pose;
  }
  const lp = ctx.locomotionProfile;
  const activeEnergy = Math.max(
    pose.strikePulse,
    pose.firePulseL,
    pose.firePulseR,
    pose.firePulseDorsal,
    pose.tailStrikePulse,
    pose.headStrikePulse,
  );

  if (lp === 'palafita' && animId !== 'voo') {
    // Mantém as hastes-palafita rígidas em base estável aberta (A-frame), sem agachamento exagerado nem dobra borrachuda nas hastes!
    const bounceDip = -activeEnergy * 0.032;
    return {
      ...pose,
      rootOffset: [
        pose.rootOffset[0],
        Math.max(-0.075, pose.rootOffset[1] * 0.45 + bounceDip),
        pose.rootOffset[2],
      ],
      legL: {
        ...pose.legL,
        hip: {
          x: clamp(pose.legL.hip.x * 0.72, -0.34, 0.28),
          y: pose.legL.hip.y * 0.5,
          z: Math.max(0.08, pose.legL.hip.z),
        },
        knee: clamp(pose.legL.knee * 0.52, 0.04, 0.28),
        ankle: clamp(pose.legL.ankle * 0.35, -0.08, 0.08),
        toes: 0,
      },
      legR: {
        ...pose.legR,
        hip: {
          x: clamp(pose.legR.hip.x * 0.72, -0.34, 0.28),
          y: pose.legR.hip.y * 0.5,
          z: Math.min(-0.08, pose.legR.hip.z),
        },
        knee: clamp(pose.legR.knee * 0.52, 0.04, 0.28),
        ankle: clamp(pose.legR.ankle * 0.35, -0.08, 0.08),
        toes: 0,
      },
    };
  }

  if (lp === 'cobra' && !pose.snake) {
    const isFlight = animId === 'voo';
    return {
      ...pose,
      rootOffset: [pose.rootOffset[0], isFlight ? pose.rootOffset[1] : 0, pose.rootOffset[2]],
      pelvis: { x: isFlight ? pose.pelvis.x : 0, y: pose.pelvis.y * 0.45, z: 0 },
      legL: { ...pose.legL, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      legR: { ...pose.legR, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      snake: {
        phase: time * (4.4 + activeEnergy * 3.2),
        waveAmp: 0.36 + activeEnergy * 0.32,
        phaseLag: 1.0,
        coilAmount: animId === 'defesa' ? 0.92 : isFlight ? 0.15 : 0.65 - activeEnergy * 0.25,
        strikePitch: isFlight ? 0.18 : 0,
        rattleBuzz: Math.sin(time * 42) * (0.06 + activeEnergy * 0.14),
      },
    };
  }

  if (lp === 'tentaculos' && !pose.octopus) {
    const isDefense = animId === 'defesa';
    const isFlight = animId === 'voo';
    return {
      ...pose,
      rootOffset: [
        pose.rootOffset[0],
        isFlight ? pose.rootOffset[1] : Math.max(0.02, pose.rootOffset[1] + 0.12 + Math.sin(time * 2.4) * 0.025),
        pose.rootOffset[2],
      ],
      legL: { ...pose.legL, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      legR: { ...pose.legR, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      octopus: {
        mode: isFlight ? 'jet' : activeEnergy > 0.35 ? 'lash' : 'idle',
        phase: time * (isFlight ? 6.2 : 4.2 + activeEnergy * 3.0),
        jetStreamline: isFlight ? 0.78 : 0,
        mantlePulse: Math.sin(time * 2.8) * 0.6 + activeEnergy * 0.5,
        flare: isDefense ? 0.65 : activeEnergy * 0.3,
        lashIntensity: activeEnergy * 0.85,
      },
    };
  }

  if (lp === 'centopeia' && !pose.centipede) {
    const isDefense = animId === 'defesa';
    const isFlight = animId === 'voo';
    return {
      ...pose,
      rootOffset: [pose.rootOffset[0], isFlight ? pose.rootOffset[1] : Math.max(-0.02, pose.rootOffset[1] + 0.04), pose.rootOffset[2]],
      pelvis: isFlight ? pose.pelvis : { x: pose.pelvis.x * 0.35, y: pose.pelvis.y * 0.45, z: 0 },
      legL: { ...pose.legL, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      legR: { ...pose.legR, hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0 },
      centipede: {
        phase: time * (5.2 + activeEnergy * 5.0),
        dutyFactor: 0.72,
        phaseLag: 1.12,
        sweepAmp: isFlight ? 0.18 : 0.14 + activeEnergy * 0.2,
        liftAmp: isFlight ? 0.16 : 0.08 + activeEnergy * 0.12,
        bodyUndulationAmp: 0.018 + activeEnergy * 0.024,
        rearUpPitch: isDefense ? 0.16 : animId === 'investida' ? 0.34 : activeEnergy * 0.22,
        sidePhaseOffset: Math.PI,
      },
    };
  }

  if (lp === 'tanque' || lp === 'rodas') {
    const isFlight = animId === 'voo';
    if (!isFlight) {
      return {
        ...pose,
        rootOffset: [pose.rootOffset[0], Math.max(-0.025, pose.rootOffset[1] * 0.25), pose.rootOffset[2]],
        legL: { ...pose.legL, hip: { x: 0, y: 0, z: 0 }, knee: 0, ankle: 0, toes: 0 },
        legR: { ...pose.legR, hip: { x: 0, y: 0, z: 0 }, knee: 0, ankle: 0, toes: 0 },
      };
    }
  }

  if (
    (lp === 'foguete' || lp === 'flutuante' || lp === 'voo_alado' || lp === 'aquatico') &&
    animId !== 'voo'
  ) {
    const hoverBase = lp === 'voo_alado' ? 0.3 : lp === 'foguete' ? 0.28 : lp === 'flutuante' ? 0.24 : 0.18;
    const hoverWave = Math.sin(time * 2.8) * 0.035;
    return {
      ...pose,
      rootOffset: [pose.rootOffset[0], hoverBase + hoverWave + pose.rootOffset[1] * 0.35, pose.rootOffset[2]],
      thrusterPulse: Math.max(pose.thrusterPulse, lp === 'foguete' ? 0.62 : lp === 'aquatico' ? 0.45 : 0.3),
      airHeight: Math.max(pose.airHeight, 0.35),
    };
  }

  if (lp === 'quadrupede' && (animId === 'disparar' || animId === 'defesa' || animId === 'ataque_cauda' || animId === 'investida')) {
    // Mantém as 4 patas plantadas 100% planas no solo com flexão natural de cotovelo (< 0) sem agachamento bípede artificial
    const chestPitch = pose.pelvis.x + pose.spine.x + pose.chest.x;
    const flatWristX = clamp(-(chestPitch - 0.08 - 0.1), -0.42, 0.42);
    return {
      ...pose,
      rootOffset: [pose.rootOffset[0], Math.max(-0.04, pose.rootOffset[1] * 0.45), pose.rootOffset[2]],
      armL: ctx.leftArmMode === 'pata'
        ? { shoulder: { x: -0.08, y: 0.03, z: 0.05 }, elbow: -0.1, wrist: { x: flatWristX, y: 0, z: 0 }, fingers: CLAW_FINGERS }
        : pose.armL,
      armR: ctx.rightArmMode === 'pata'
        ? { shoulder: { x: -0.08, y: -0.03, z: -0.05 }, elbow: -0.1, wrist: { x: flatWristX, y: 0, z: 0 }, fingers: CLAW_FINGERS }
        : pose.armR,
    };
  }

  return pose;
}

/** Condiciona continuamente TODAS as animações aos elementos reais do corpo, cabeça, mãos, cauda, asas, dorso e armas. */
function applyElementConditioning(
  pose: RigPose,
  animId: AnimationId,
  time: number,
  ctx: RigContext,
): RigPose {
  const isLocomotion = animId === 'parado' || animId === 'caminhar' || animId === 'correr';
  const isAction =
    animId === 'combate' ||
    animId === 'defesa' ||
    animId === 'pular' ||
    animId === 'ataque_cauda' ||
    animId === 'investida';

  // --- 1. Condicionamento de braços pelas armas/acessórios e mãos reais equipadas ---
  const conditionArm = (
    arm: ArmPose,
    mode: ArmMode,
    ranged: RangedWeaponKind,
    melee: MeleeWeaponKind,
    handType: string | undefined,
    sideSign: 1 | -1,
  ): ArmPose => {
    // Em disparo/combate dedicados, mantém a coreografia principal mas preserva estilo de mão/vibração da arma
    if (animId === 'combate' || animId === 'disparar') {
      if ((mode === 'serra' || mode === 'broca' || melee === 'serra' || melee === 'broca') && animId === 'combate') {
        const buzz = Math.sin(time * 34 + sideSign) * 0.022;
        return { ...arm, wrist: { x: arm.wrist.x + buzz, y: arm.wrist.y, z: arm.wrist.z + buzz } };
      }
      if (handType === 'garra' || melee === 'garra') {
        return { ...arm, fingers: CLAW_FINGERS };
      }
      return arm;
    }

    // Não sobrescreve a marcha quadrúpede quando os membros dianteiros sustentam o trote/galope!
    if (ctx.locomotionProfile === 'quadrupede' && (animId === 'caminhar' || animId === 'correr' || mode === 'pata')) {
      return mode === 'pata' ? { ...arm, fingers: CLAW_FINGERS } : arm;
    }

    // Firmeza de empunhadura preserva a diferença biomecânica entre caminhar (mais relaxado) e correr (punho fechado)
    const grippedFingers = (boost: number): FingerPose => ({
      thumb: Math.min(1.25, arm.fingers.thumb + boost * 0.7),
      index: Math.min(1.45, arm.fingers.index + boost),
      middle: Math.min(1.5, arm.fingers.middle + boost),
      ring: Math.min(1.5, arm.fingers.ring + boost),
      pinky: Math.min(1.45, arm.fingers.pinky + boost),
      spread: arm.fingers.spread * 0.65,
    });

    // Guarda de escudo sempre presente (inclusive em caminhar, correr, pular, ataque_cauda e investida)
    if (mode === 'escudo' || melee === 'escudo') {
      if (animId === 'defesa') return arm;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.42 - 0.38,
          y: arm.shoulder.y * 0.4 + sideSign * 0.26,
          z: arm.shoulder.z + sideSign * 0.14,
        },
        elbow: Math.min(arm.elbow, -0.72),
        wrist: { x: arm.wrist.x, y: sideSign * 0.16, z: arm.wrist.z },
        fingers: grippedFingers(0.24),
      };
    }

    if (!isLocomotion && animId !== 'pular' && animId !== 'ataque_cauda' && animId !== 'investida') {
      return arm;
    }

    if (mode === 'bazooka' || ranged === 'bazooka') {
      // Bazooka apoiada no ombro com cano nivelado e recuo estabilizado
      const bob = animId === 'correr' ? Math.sin(time * 8) * 0.04 : Math.sin(time * 2.2) * 0.018;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.25 - 0.18 + bob,
          y: arm.shoulder.y * 0.35 + sideSign * 0.06,
          z: arm.shoulder.z + sideSign * 0.16,
        },
        elbow: Math.min(arm.elbow, -0.46),
        wrist: { x: 0.06, y: 0, z: 0 },
        fingers: grippedFingers(0.22),
      };
    }

    if (mode === 'martelo' || melee === 'martelo') {
      // Martelo pesado: braço mais aberto e firme carregando peso
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.62 - 0.14,
          y: arm.shoulder.y,
          z: arm.shoulder.z + sideSign * 0.18,
        },
        elbow: arm.elbow - 0.18,
        fingers: grippedFingers(0.24),
      };
    }

    if (mode === 'serra' || mode === 'broca' || melee === 'serra' || melee === 'broca') {
      // Serra / Broca: ponta à frente pronta para corte + micro-vibração do motor
      const motorBuzz = Math.sin(time * 28 + sideSign) * 0.018;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.55 - 0.28,
          y: arm.shoulder.y,
          z: arm.shoulder.z + sideSign * 0.15,
        },
        elbow: Math.min(arm.elbow, -0.44),
        wrist: { x: arm.wrist.x + motorBuzz, y: arm.wrist.y, z: arm.wrist.z + motorBuzz },
        fingers: grippedFingers(0.22),
      };
    }

    if (mode === 'lamina' || melee === 'lamina') {
      // Lâmina: postura de espadachim com ponta angulada para fora
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.72 - 0.18,
          y: arm.shoulder.y - sideSign * 0.08,
          z: arm.shoulder.z + sideSign * 0.15,
        },
        elbow: arm.elbow - 0.18,
        wrist: { x: arm.wrist.x + 0.16, y: arm.wrist.y, z: arm.wrist.z },
        fingers: grippedFingers(0.2),
      };
    }

    if (mode === 'pinca' || melee === 'pinca') {
      // Pinça: guarda aberta de caranguejo/louva-a-deus com estalos rítmicos
      const snap = Math.sin(time * 3.4 + sideSign) > 0.84 ? 0.09 : 0;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.6 - 0.3,
          y: arm.shoulder.y + sideSign * 0.12,
          z: arm.shoulder.z + sideSign * 0.21,
        },
        elbow: Math.min(arm.elbow, -0.5),
        wrist: { x: arm.wrist.x + snap, y: arm.wrist.y, z: arm.wrist.z },
        fingers: CLAW_FINGERS,
      };
    }

    if (mode === 'pedipalpo' || melee === 'pedipalpo') {
      // Pedipalpos sensoriais: tateio rítmico à frente
      const probe = Math.sin(time * 4.2 + sideSign * 1.1) * 0.1;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.5 - 0.36 + probe,
          y: arm.shoulder.y + sideSign * 0.16,
          z: arm.shoulder.z + sideSign * 0.14,
        },
        elbow: Math.min(arm.elbow, -0.62),
        fingers: CLAW_FINGERS,
      };
    }

    if (
      mode === 'canhao' ||
      ranged === 'canhao' ||
      ranged === 'explosivo' ||
      ranged === 'tiro' ||
      ranged === 'rajada' ||
      ranged === 'optico'
    ) {
      // Arma de fogo (tanto custom quanto clássica do catálogo): mira estabilizada pronta para disparo
      const heavyGun = mode === 'canhao' || ranged === 'canhao' || ranged === 'explosivo';
      const aimFactor = animId === 'parado' ? 0.45 : heavyGun ? 0.52 : 0.62;
      const aimPitch = heavyGun ? -0.34 : ranged === 'optico' ? -0.4 : -0.28;
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * aimFactor + aimPitch,
          y: arm.shoulder.y * 0.48,
          z: arm.shoulder.z + sideSign * (heavyGun ? 0.14 : 0.1),
        },
        elbow: Math.min(arm.elbow, heavyGun ? -0.38 : -0.32),
        fingers: grippedFingers(0.16),
      };
    }

    if (mode === 'asa' || melee === 'asa') {
      // Braço-asa: abertura aerodinâmica ampla com batida sutil
      const glide = Math.sin(time * (animId === 'correr' ? 7.5 : 2.8)) * (animId === 'parado' ? 0.06 : 0.16);
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x * 0.5 + 0.06,
          y: arm.shoulder.y - sideSign * 0.08,
          z: arm.shoulder.z + sideSign * (0.28 + glide),
        },
        elbow: arm.elbow * 0.5 - 0.14,
      };
    }

    if (handType === 'garra' || melee === 'garra') {
      return {
        ...arm,
        shoulder: {
          x: arm.shoulder.x - 0.06,
          y: arm.shoulder.y,
          z: arm.shoulder.z + sideSign * 0.06,
        },
        fingers: CLAW_FINGERS,
      };
    }

    return arm;
  };

  let armL = conditionArm(pose.armL, ctx.leftArmMode, ctx.rangedLeft, ctx.meleeLeft, ctx.leftHandType, 1);
  let armR = conditionArm(pose.armR, ctx.rightArmMode, ctx.rangedRight, ctx.meleeRight, ctx.rightHandType, -1);

  // Blindagem do chassi condiciona postura dos ombros e leveza/peso dos movimentos
  let rootY = pose.rootOffset[1];
  let spineX = pose.spine.x;
  if (ctx.armorTier === 'pesada') {
    armL = { ...armL, shoulder: { ...armL.shoulder, z: armL.shoulder.z + 0.08 } };
    armR = { ...armR, shoulder: { ...armR.shoulder, z: armR.shoulder.z - 0.08 } };
    if (isLocomotion && ctx.locomotionProfile !== 'cobra') rootY -= 0.01;
  } else if (ctx.armorTier === 'reforcada') {
    armL = { ...armL, shoulder: { ...armL.shoulder, z: armL.shoulder.z + 0.035 } };
    armR = { ...armR, shoulder: { ...armR.shoulder, z: armR.shoulder.z - 0.035 } };
  } else if (ctx.armorTier === 'leve' && (animId === 'caminhar' || animId === 'correr')) {
    rootY += Math.abs(Math.sin(time * (animId === 'correr' ? 8.2 : 4.4))) * 0.016;
  }

  // --- 2. Condicionamento da cabeça pelos elementos faciais, sensoriais, chifres, orelhas e crista ---
  let headX = pose.head.x;
  let headY = pose.head.y;
  let headZ = pose.head.z;

  if (ctx.headMouth === 'bico_galinha' || ctx.headMouth === 'bico_rapina') {
    // Bico de ave / rapina: giros rápidos alertas no idle e head-bob característico na locomoção
    if (animId === 'parado' && ctx.locomotionProfile !== 'ave') {
      const s = Math.sin(time * 1.75);
      headY += Math.sign(s) * Math.pow(Math.abs(s), 0.42) * 0.2;
    } else if ((animId === 'caminhar' || animId === 'correr') && ctx.locomotionProfile !== 'ave') {
      headX += Math.sin(time * (animId === 'correr' ? 12 : 7)) * 0.095;
    }
  } else if (ctx.headMouth === 'presas' || ctx.headMouth === 'queliceras' || ctx.headMouth === 'mandibula') {
    if (isLocomotion || animId === 'combate') {
      // Predador: queixo mais baixo e varredura lateral de caça
      headX += 0.09;
      if (animId === 'parado') headY += Math.sin(time * 1.25) * 0.13;
    }
  } else if (ctx.headMouth === 'tromba') {
    // Tromba articulada: balanço rítmico e aceno pesado da cabeça
    headX += Math.sin(time * 2.2) * 0.08;
    headZ += Math.sin(time * 1.45) * 0.065;
  } else if (ctx.headMouth === 'grade') {
    // Máscara gradeada tática: cabeça mais firme e estável em combate/tiro
    headZ *= 0.65;
  }

  if (ctx.headHorn && ctx.headHorn !== 'nenhum' && ctx.headHorn !== 'padrao') {
    const heavyHorn = ctx.headHorn === 'galhada' || ctx.headHorn === 'besouro' || ctx.headHorn === 'curvo';
    if (animId === 'correr') {
      // Com chifres, abaixa a cabeça ao correr em postura de aríete!
      headX += heavyHorn ? 0.22 : 0.16;
    } else if (animId === 'parado') {
      // Ergue levemente a coroa/chifre com imponência
      headX -= heavyHorn ? 0.065 : 0.045;
    } else if (animId === 'defesa') {
      // Abaixa os chifres em proteção frontal
      headX += 0.12;
    }
  }

  if (ctx.headEar === 'antena' || ctx.backPodType === 'radar') {
    if (animId === 'parado' || animId === 'caminhar') {
      // Varredura tática de radar/antena
      headY += Math.sin(time * 0.98) * (animId === 'parado' ? 0.13 : 0.06);
    }
  } else if (ctx.headEar === 'pontuda' || ctx.headEar === 'grande') {
    if (animId === 'parado') {
      // Orelhas alertas com leve inclinação curiosa de escuta
      headZ += Math.sin(time * 1.6) * 0.055;
      headY += Math.sin(time * 1.1) * 0.07;
    }
  }

  if (ctx.headCrest && ctx.headCrest !== 'nenhuma' && ctx.headCrest !== 'padrao') {
    if (ctx.headCrest === 'crista_galinha' || ctx.headCrest === 'pluma') {
      headX += Math.sin(time * (animId === 'correr' ? 10 : 3.6)) * 0.045;
    } else if (ctx.headCrest === 'moicano' || ctx.headCrest === 'juba' || ctx.headCrest === 'gola') {
      if (animId === 'parado') headX -= 0.035;
    }
  }

  if (ctx.headEyeShape === 'pedunculo' && isLocomotion) {
    // Olhos em pedúnculo fazem giros curiosos de observação
    headY += Math.sin(time * 2.6) * 0.09;
    headZ += Math.cos(time * 1.8) * 0.045;
  } else if (ctx.headEyeShape === 'visor' && (animId === 'caminhar' || animId === 'disparar')) {
    // Visor óptico trava no horizonte com menor oscilação lateral
    headZ *= 0.55;
  } else if (ctx.headEyeShape === 'composto' || ctx.headEyeCount === '6' || ctx.headEyeCount === '8') {
    // Olhos compostos/múltiplos: micro-varreduras rápidas de inseto/aracnídeo
    if (animId === 'parado') {
      const twitch = Math.sin(time * 4.8);
      headY += Math.sign(twitch) * Math.pow(Math.abs(twitch), 3) * 0.09;
    }
  }

  // --- 3. Condicionamento de asas, dorso, cauda e fluxo de capa ---
  let wingL = pose.wingL;
  let wingR = pose.wingR;
  let thrusterPulse = pose.thrusterPulse;
  let clothAirflow: Vec3 = pose.clothAirflow;
  let tail = pose.tail;

  if (ctx.wingType && ctx.wingType !== 'nenhuma' && ctx.wingType !== 'padrao' && animId !== 'voo') {
    // Convenção Three.js: wingL (+X) varre para TRÁS (-Z) com y > 0; wingR (-X) varre para TRÁS (-Z) com y < 0!
    // Em voo_alado (parado/caminhar/correr), a pose base já anima o batimento completo das asas — evita duplicar offset!
    const alreadyWingDriven =
      ctx.locomotionProfile === 'voo_alado' && (animId === 'parado' || animId === 'caminhar' || animId === 'correr');
    if (ctx.wingType === 'inseto' || ctx.wingType === 'elitro') {
      const buzzAmp = animId === 'parado' ? 0.08 : animId === 'correr' || animId === 'pular' ? 0.28 : 0.16;
      const buzz = Math.sin(time * 26) * buzzAmp;
      wingL = { x: wingL.x + 0.06, y: Math.max(0.05, wingL.y + 0.14 + buzz * 0.55), z: wingL.z + 0.16 + buzz * 0.8 };
      wingR = { x: wingR.x + 0.06, y: Math.min(-0.05, wingR.y - 0.14 - buzz * 0.55), z: wingR.z - 0.16 - buzz * 0.8 };
    } else if (ctx.wingType === 'jato') {
      // Asas a jato rígidas e enflechadas para trás com pós-combustor em corrida/salto
      wingL = { x: 0.04, y: 0.42, z: 0.08 };
      wingR = { x: 0.04, y: -0.42, z: -0.08 };
      if (animId === 'correr') thrusterPulse = Math.max(thrusterPulse, 0.58);
      if (animId === 'pular') thrusterPulse = Math.max(thrusterPulse, 0.82);
    } else if (ctx.wingType === 'membrana' && !alreadyWingDriven) {
      const beat = Math.sin(time * (animId === 'correr' ? 6.5 : 2.2)) * (animId === 'parado' ? 0.08 : 0.22);
      wingL = { x: wingL.x + 0.08, y: Math.max(0.04, wingL.y + 0.14 + beat * 0.45), z: wingL.z + 0.14 + beat };
      wingR = { x: wingR.x + 0.08, y: Math.min(-0.04, wingR.y - 0.14 - beat * 0.45), z: wingR.z - 0.14 - beat };
    } else if (ctx.wingType === 'penas' && !alreadyWingDriven) {
      const sway = Math.sin(time * (animId === 'correr' ? 7.2 : 2.6)) * (animId === 'parado' ? 0.05 : 0.16);
      wingL = { x: wingL.x + 0.05, y: Math.max(0.04, wingL.y + 0.1 + sway * 0.35), z: wingL.z + 0.1 + sway * 0.72 };
      wingR = { x: wingR.x + 0.05, y: Math.min(-0.04, wingR.y - 0.1 - sway * 0.35), z: wingR.z - 0.1 - sway * 0.72 };
    }
  }

  if (ctx.backPodType === 'propulsor') {
    if (animId === 'correr') {
      thrusterPulse = Math.max(thrusterPulse, 0.55);
      spineX += 0.06;
    } else if (animId === 'pular') {
      thrusterPulse = Math.max(thrusterPulse, 0.8);
    } else if (animId === 'combate') {
      thrusterPulse = Math.max(thrusterPulse, 0.3);
    }
  } else if (ctx.backPodType === 'capa') {
    // Capa esvoaça de forma mais expressiva com velocidade e golpes
    const boost = animId === 'correr' || animId === 'voo' ? 1.45 : isAction ? 1.35 : 1.18;
    clothAirflow = [
      clothAirflow[0] * boost + Math.sin(time * 2.1) * 0.35,
      clothAirflow[1] * boost,
      clothAirflow[2] * boost - (animId === 'parado' ? 0.45 : 0.95),
    ];
  } else if (ctx.backPodType === 'tanque') {
    rootY -= animId === 'parado' || animId === 'caminhar' ? 0.012 : 0;
    spineX += 0.038;
  } else if (ctx.backPodType === 'canhao_dorsal') {
    // Canhão dorsal pesado: leve inclinação de contrapeso e estabilidade de tiro
    spineX += animId === 'disparar' ? 0.04 : 0.025;
  } else if (ctx.backPodType === 'mochila') {
    spineX += 0.02;
  }

  if (ctx.tailType && ctx.tailType !== 'nenhuma' && ctx.tailType !== 'padrao' && animId !== 'ataque_cauda') {
    if (ctx.tailType === 'escorpiao') {
      // Cauda de escorpião permanece erguida e tensa atrás do dorso com balanço venenoso sutil
      const sway = Math.sin(time * (animId === 'correr' ? 4.8 : 2.1)) * 0.09;
      tail = [
        { x: -0.14, y: sway * 0.5, z: 0 },
        { x: -0.1, y: sway * 0.7, z: 0 },
        { x: -0.06, y: sway * 0.9, z: 0 },
        { x: -0.02, y: sway, z: 0 },
        { x: 0.04, y: sway * 1.1, z: 0 },
      ];
    } else if (ctx.tailType === 'leque_penas') {
      // Leque de penas ereto que balança orgulhosamente no passo
      const fanBob = Math.sin(time * (animId === 'correr' ? 9 : 3.2)) * 0.1;
      tail = [
        { x: -0.22 + fanBob, y: 0, z: 0 },
        { x: -0.12 + fanBob * 0.8, y: 0, z: 0 },
        { x: -0.06, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
      ];
    } else if (ctx.tailType === 'clava') {
      // Cauda-clava pesada: oscilação mais lenta, grave e rente ao chão
      const heavySway = Math.sin(time * (animId === 'correr' ? 4.2 : 1.5)) * 0.12;
      tail = [
        { x: 0.1, y: heavySway * 0.45, z: 0 },
        { x: 0.08, y: heavySway * 0.65, z: 0 },
        { x: 0.04, y: heavySway * 0.8, z: 0 },
        { x: 0.02, y: heavySway * 0.95, z: 0 },
        { x: 0, y: heavySway, z: 0 },
      ];
    } else if (ctx.tailType === 'lamina') {
      // Cauda-lâmina: esticada e ágil como lâmina pronta para varrer
      const slashSway = Math.sin(time * (animId === 'correr' ? 7.6 : 3.0)) * 0.2;
      tail = [
        { x: -0.04, y: slashSway * 0.6, z: 0 },
        { x: -0.02, y: slashSway * 0.85, z: 0 },
        { x: 0, y: slashSway, z: 0 },
        { x: 0.02, y: slashSway * 1.15, z: 0 },
        { x: 0.04, y: slashSway * 1.25, z: 0 },
      ];
    } else if (ctx.tailType === 'preensil') {
      // Cauda preênsil (macaco): ponta curvada para cima atuando em equilíbrio ágil
      const curl = Math.sin(time * (animId === 'correr' ? 6.8 : 2.5)) * 0.22;
      tail = [
        { x: -0.08, y: curl * 0.5, z: 0 },
        { x: -0.06, y: curl * 0.75, z: 0 },
        { x: 0.1, y: curl * 0.9, z: 0 },
        { x: 0.2, y: curl, z: 0 },
        { x: 0.26, y: curl * 0.8, z: 0 },
      ];
    }
  }

  return {
    ...pose,
    rootOffset: [pose.rootOffset[0], rootY, pose.rootOffset[2]],
    spine: { x: spineX, y: pose.spine.y, z: pose.spine.z },
    head: { x: headX, y: headY, z: headZ },
    armL,
    armR,
    wingL,
    wingR,
    tail,
    clothAirflow,
    thrusterPulse,
  };
}

/** Calcula o giro contínuo das rodas (`rodas` e `monoroda`) coerente com a animação, curva/carving e massa do robô. */
export function computeWheelSpinAngles(
  animId: AnimationId,
  effTime: number,
  ctx: RigContext,
  pose: RigPose,
): { readonly left: number; readonly right: number } {
  const isMono = ctx.locomotion === 'monoroda';
  const isTread = ctx.locomotion === 'esteira';
  // Monorroda tem raio ~2.6x maior (0.40m vs 0.152m); esteira usa roletes/lagarta de raio 0.13m
  const radiusScale = isMono ? 0.48 : isTread ? 0.86 : 1.0;
  const heavyScale = ctx.weightPhysics ? clamp(1.12 - (ctx.weightPhysics.loadRatio - 0.7) * 0.32, 0.55, 1.25) : 1.0;
  const scale = radiusScale * heavyScale;

  if (animId === 'caminhar') {
    const carve = Math.sin(effTime * (isTread ? 1.8 : 2.5));
    const base = effTime * (isTread ? 4.8 : 6.8) * scale;
    const diff = isMono ? 0 : carve * (isTread ? 0.36 : 0.28) * scale;
    return { left: base + diff, right: base - diff };
  }
  if (animId === 'correr') {
    const carve = Math.sin(effTime * (isTread ? 3.2 : 4.4));
    const base = effTime * (isTread ? 9.6 : 13.8) * scale;
    const diff = isMono ? 0 : carve * (isTread ? 0.58 : 0.45) * scale;
    return { left: base + diff, right: base - diff };
  }
  if (animId === 'investida') {
    const base = effTime * (isTread ? 11.4 : 15.2) * scale;
    return { left: base, right: base };
  }
  if (animId === 'pular') {
    // Roda livre girando por inércia no ar e desacelerando na aterrissagem
    const coast = effTime * (isTread ? 2.4 : 5.2) * scale;
    return { left: coast, right: coast };
  }
  if (animId === 'voo') {
    const coast = effTime * 3.1 * scale;
    return { left: coast, right: coast };
  }
  if (animId === 'combate' || animId === 'disparar' || animId === 'ataque_cauda') {
    const recoil = Math.max(pose.firePulseL, pose.firePulseR, pose.firePulseDorsal, pose.strikePulse);
    const drift = Math.sin(effTime * (isTread ? 2.2 : 3.2)) * (isTread ? 0.32 : 0.55) * scale - recoil * (isTread ? 0.54 : 0.42) * scale;
    return { left: drift, right: -drift * (isTread ? 0.65 : 0.35) - recoil * (isTread ? 0.54 : 0.42) * scale };
  }
  if (animId === 'defesa') {
    const brace = Math.sin(effTime * 2.2) * 0.08 * scale;
    return { left: brace, right: -brace };
  }
  // Parado: micro-equilíbrio giroscópico / tensão das esteiras
  const gyro = Math.sin(effTime * (isTread ? 1.2 : 1.65)) * (isMono ? 0.22 : isTread ? 0.05 : 0.12);
  return { left: gyro, right: -gyro * 0.6 };
}

/** Avalia a pose completa de todos os ossos do rig condicionada ao plano corporal, acessórios e física de peso do robô. */
export function evaluateAnimationPose(
  animId: AnimationId,
  time: number,
  ctx: RigContext,
): RigPose {
  const wp = ctx.weightPhysics;
  const effTime = wp ? time * clamp(wp.animSpeedMultiplier, 0.45, 1.45) : time;
  const raw = evaluateRawPose(animId, effTime, ctx);
  const speciesSafe = applySpeciesBaseStance(raw, animId, effTime, ctx);
  const armL = adaptArmPoseForMode(speciesSafe.armL, ctx.leftArmMode, animId, speciesSafe.firePulseL, 1);
  const armR = adaptArmPoseForMode(speciesSafe.armR, ctx.rightArmMode, animId, speciesSafe.firePulseR, -1);
  const adapted = armL === speciesSafe.armL && armR === speciesSafe.armR ? speciesSafe : { ...speciesSafe, armL, armR };
  const conditioned = applyElementConditioning(adapted, animId, effTime, ctx);
  const weighted = wp ? applyWeightPhysicsToPose(conditioned, animId, ctx) : conditioned;

  if (ctx.locomotion === 'rodas' || ctx.locomotion === 'monoroda' || ctx.locomotion === 'esteira') {
    const spin = computeWheelSpinAngles(animId, effTime, ctx, weighted);
    return {
      ...weighted,
      legL: { ...weighted.legL, wheelSpin: spin.left },
      legR: { ...weighted.legR, wheelSpin: spin.right },
    };
  }
  return weighted;
}

// ---------- 1. PARADO (Idle por espécie) ----------
function evalIdle(time: number, ctx: RigContext): RigPose {
  const p = ctx.locomotionProfile;
  const breath = Math.sin(time * 2.1);

  if (p === 'ave') {
    // Galinha/ave: movimentos secos e alertas de cabeça (snap-turn), asas dobradas rente ao corpo
    const snap = Math.sin(time * 1.45);
    const headSnapY = Math.sign(snap) * Math.pow(Math.abs(snap), 0.38) * 0.38;
    const headPeck = Math.sin(time * 3.8) > 0.72 ? 0.14 : 0;
    return makePose({
      rootOffset: [0, breath * 0.014, 0],
      pelvis: { x: 0.12, y: 0, z: 0 },
      spine: { x: 0.08 + breath * 0.03, y: 0, z: 0 },
      chest: { x: 0.06 + breath * 0.02, y: headSnapY * 0.18, z: 0 },
      head: { x: -0.16 + headPeck, y: headSnapY, z: Math.sin(time * 1.1) * 0.08 },
      armL: { shoulder: { x: 0.16, y: -0.18, z: -0.14 + breath * 0.04 }, elbow: -0.35, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.16, y: 0.18, z: 0.14 - breath * 0.04 }, elbow: -0.35, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -0.14, y: 0.06, z: 0.05 }, knee: -0.26, ankle: 0.12, toes: 0.06, wavePhase: time * 2, waveAmp: 0.06 },
      legR: { hip: { x: -0.14, y: -0.06, z: -0.05 }, knee: -0.26, ankle: 0.12, toes: 0.06, wavePhase: time * 2 + Math.PI, waveAmp: 0.06 },
      tail: tailWave(time, 2.4, 0.08, 0.18, 0.04),
      wingL: { x: 0.06, y: 0.14 + breath * 0.05, z: 0.06 },
      wingR: { x: 0.06, y: -0.14 - breath * 0.05, z: -0.06 },
      clothAirflow: [Math.sin(time * 1.1) * 0.4, 0, -0.55],
    });
  }

  if (p === 'macaco') {
    // Primata: postura curvada, joelhos abertos, braços longos pendentes à frente e cauda preênsil alta
    const sway = Math.sin(time * 1.35);
    return makePose({
      rootOffset: [sway * 0.022, -0.06 + breath * 0.016, 0],
      pelvis: { x: 0.22, y: sway * 0.06, z: -sway * 0.04 },
      spine: { x: 0.16 + breath * 0.03, y: -sway * 0.05, z: 0 },
      chest: { x: 0.14 + breath * 0.03, y: sway * 0.08, z: 0 },
      head: { x: -0.38, y: Math.sin(time * 1.7) * 0.24, z: sway * 0.07 },
      armL: { shoulder: { x: -0.28 + breath * 0.05, y: 0.08, z: 0.14 }, elbow: -0.34, wrist: { x: 0.18, y: 0, z: 0.08 }, fingers: { ...RELAXED_FINGERS, index: 0.55, middle: 0.6, ring: 0.62, pinky: 0.65 } },
      armR: { shoulder: { x: -0.24 + breath * 0.05, y: -0.08, z: -0.14 }, elbow: -0.34, wrist: { x: 0.18, y: 0, z: -0.08 }, fingers: { ...RELAXED_FINGERS, index: 0.55, middle: 0.6, ring: 0.62, pinky: 0.65 } },
      legL: { hip: { x: -0.26, y: 0.14, z: 0.14 }, knee: 0.42, ankle: -0.16, toes: 0.12, wavePhase: time * 2, waveAmp: 0.06 },
      legR: { hip: { x: -0.26, y: -0.14, z: -0.14 }, knee: 0.42, ankle: -0.16, toes: 0.12, wavePhase: time * 2 + Math.PI, waveAmp: 0.06 },
      tail: [
        { x: 0.26, y: sway * 0.22, z: 0 },
        { x: 0.22, y: Math.sin(time * 1.35 - 0.6) * 0.26, z: 0 },
        { x: 0.18, y: Math.sin(time * 1.35 - 1.2) * 0.3, z: 0 },
        { x: 0.28, y: Math.sin(time * 1.35 - 1.8) * 0.32, z: 0 },
        { x: 0.36, y: Math.sin(time * 1.35 - 2.4) * 0.34, z: 0 },
      ],
      wingL: { x: 0, y: 0.12, z: 0.04 },
      wingR: { x: 0, y: -0.12, z: -0.04 },
      clothAirflow: [sway * 0.45, 0, -0.5],
    });
  }

  if (p === 'aranha') {
    const twitch = Math.sin(time * 7.5);
    return makePose({
      rootOffset: [0, breath * 0.012, 0],
      pelvis: { x: 0.04 + breath * 0.02, y: 0, z: 0 },
      spine: { x: breath * 0.02, y: Math.sin(time * 1.1) * 0.05, z: 0 },
      chest: { x: 0.03, y: Math.sin(time * 1.1) * 0.06, z: 0 },
      head: { x: -0.04, y: Math.sin(time * 1.5) * 0.16, z: 0 },
      armL: { shoulder: { x: -0.38 + twitch * 0.09, y: 0.16, z: 0.22 }, elbow: -0.65 - twitch * 0.12, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.38 - twitch * 0.09, y: -0.16, z: -0.22 }, elbow: -0.65 + twitch * 0.12, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.4, waveAmp: 0.14 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.4 + Math.PI, waveAmp: 0.14 },
      tail: tailWave(time, 2.0, 0.18),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -0.4],
    });
  }

  if (p === 'centopeia') {
    const w = time * 1.9;
    const twitch = Math.sin(time * 4.4);
    const centipede: CentipedeGaitParams = {
      phase: w,
      dutyFactor: 0.8,
      phaseLag: 1.05,
      sweepAmp: 0.075,
      liftAmp: 0.03,
      bodyUndulationAmp: 0.01,
      rearUpPitch: 0,
      sidePhaseOffset: Math.PI,
    };
    return makePose({
      rootOffset: [0, Math.sin(w * 0.8) * 0.004, 0],
      pelvis: ZERO_EULER,
      spine: ZERO_EULER,
      chest: { x: -0.02, y: 0, z: 0 },
      head: { x: 0.02 + Math.sin(time * 1.7) * 0.03, y: Math.sin(time * 1.1) * 0.14, z: 0 },
      armL: { shoulder: { x: -0.24, y: 0.2 + twitch * 0.09, z: 0.16 }, elbow: -0.38, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.24, y: -0.2 - twitch * 0.09, z: -0.16 }, elbow: -0.38, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.14 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 0.14 },
      tail: tailWave(time, 1.9, 0.16),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -0.35],
      centipede,
    });
  }

  if (p === 'tanque') {
    // Tanque: base nas esteiras 100% firme, apenas vibração de motor e varredura da torre/tronco!
    const rumble = Math.sin(time * 24) * 0.0025;
    const scan = Math.sin(time * 0.78) * 0.42;
    return makePose({
      rootOffset: [0, rumble, 0],
      pelvis: ZERO_EULER,
      spine: { x: 0, y: scan * 0.45, z: 0 },
      chest: { x: 0, y: scan * 0.55, z: 0 },
      head: { x: 0, y: scan * 0.25, z: 0 },
      armL: { shoulder: { x: -0.14, y: 0, z: 0.12 }, elbow: -0.35, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.14, y: 0, z: -0.12 }, elbow: -0.35, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: 0, waveAmp: 0 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: 0, waveAmp: 0 },
      tail: tailWave(time, 1.2, 0.06),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -0.5],
    });
  }

  if (p === 'foguete' || p === 'flutuante') {
    const hover = 0.16 + Math.sin(time * 2.8) * 0.055;
    const bank = Math.sin(time * 1.4) * 0.05;
    return makePose({
      rootOffset: [Math.sin(time * 1.4) * 0.03, hover, 0],
      pelvis: { x: 0.08, y: 0, z: bank },
      spine: { x: breath * 0.03, y: 0, z: -bank * 0.4 },
      chest: { x: breath * 0.03, y: Math.sin(time * 0.9) * 0.06, z: 0 },
      head: { x: -0.06, y: Math.sin(time * 1.1) * 0.18, z: 0 },
      armL: { shoulder: { x: 0.14, y: 0, z: 0.22 + breath * 0.04 }, elbow: -0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.14, y: 0, z: -0.22 - breath * 0.04 }, elbow: -0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: 0.16, y: 0, z: 0.06 }, knee: 0.22, ankle: 0.18, toes: 0.12, wavePhase: time * 2, waveAmp: 0.08 },
      legR: { hip: { x: 0.24, y: 0, z: -0.06 }, knee: 0.3, ankle: 0.2, toes: 0.12, wavePhase: time * 2 + Math.PI, waveAmp: 0.08 },
      tail: tailWave(time, 2.0, 0.2, -0.06),
      wingL: { x: 0.08, y: 0.22 + breath * 0.08, z: 0.12 + breath * 0.05 },
      wingR: { x: 0.08, y: -0.22 - breath * 0.08, z: -0.12 - breath * 0.05 },
      clothAirflow: [bank * 2, -0.8, -1.6],
      thrusterPulse: p === 'foguete' ? 0.55 : 0.3,
      airHeight: 0.24,
    });
  }

  if (p === 'cobra') {
    // NAGA / COBRA EM REPOUSO: cauda enrolada em S orgânico rente ao solo (pelvis.x === 0 para zero penetração!),
    // torso erguido em guarda hipnótica e chocalho vibrando sutilmente!
    const sway = Math.sin(time * 1.65);
    const cosS = Math.cos(time * 1.65);
    const snake: SnakeGaitParams = {
      phase: time * 2.1,
      waveAmp: 0.26,
      phaseLag: 0.96,
      coilAmount: 0.85,
      strikePitch: 0,
      rattleBuzz: Math.sin(time * 24) * 0.04,
    };
    return makePose({
      rootOffset: [sway * 0.024, 0, 0],
      pelvis: { x: 0, y: cosS * 0.06, z: 0 },
      spine: { x: 0.06 + breath * 0.035, y: -cosS * 0.04, z: -sway * 0.035 },
      chest: { x: 0.05 + breath * 0.025, y: -cosS * 0.03, z: sway * 0.03 },
      head: { x: -0.11 - breath * 0.04, y: Math.sin(time * 0.9) * 0.14, z: -sway * 0.02 },
      armL: { shoulder: { x: -0.22 + breath * 0.05, y: 0.16, z: 0.24 }, elbow: -0.52, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.22 + breath * 0.05, y: -0.16, z: -0.24 }, elbow: -0.52, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.1, waveAmp: 0.26 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.1, waveAmp: 0.26 },
      tail: tailWave(time, 2.1, 0.2),
      wingL: { x: 0, y: 0.14 + breath * 0.05, z: 0.08 },
      wingR: { x: 0, y: -0.14 - breath * 0.05, z: -0.08 },
      clothAirflow: [sway * 0.5, 0, -0.6],
      snake,
    });
  }

  if (p === 'tentaculos') {
    // KRAKEN / POLVO EM FLUTUAÇÃO: respiração suave do manto + 8 tentáculos articulados em 3 segmentos explorando o ambiente!
    const sway = Math.sin(time * 1.45);
    const cosS = Math.cos(time * 1.45);
    const mantlePulse = Math.sin(time * 2.1);
    const octopus: OctopusGaitParams = {
      mode: 'idle',
      phase: time * 2.4,
      jetStreamline: 0,
      mantlePulse,
      flare: 0,
      lashIntensity: 0,
    };
    return makePose({
      rootOffset: [sway * 0.032, 0.04 + mantlePulse * 0.028, 0],
      pelvis: { x: 0.04 + mantlePulse * 0.025, y: cosS * 0.1, z: -sway * 0.05 },
      spine: { x: breath * 0.035, y: -cosS * 0.06, z: sway * 0.04 },
      chest: { x: 0.04 + mantlePulse * 0.02, y: -cosS * 0.08, z: sway * 0.03 },
      head: { x: -0.05, y: Math.sin(time * 0.95) * 0.18, z: -sway * 0.03 },
      armL: { shoulder: { x: -0.2 + mantlePulse * 0.06, y: 0.12, z: 0.24 + mantlePulse * 0.04 }, elbow: -0.46, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.2 + mantlePulse * 0.06, y: -0.12, z: -0.24 - mantlePulse * 0.04 }, elbow: -0.46, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.4, waveAmp: 0.38 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.4 + 0.88, waveAmp: 0.38 },
      tail: tailWave(time, 2.0, 0.22),
      wingL: { x: 0, y: 0.14, z: 0.06 },
      wingR: { x: 0, y: -0.14, z: -0.06 },
      clothAirflow: [sway * 0.55, 0, -0.65],
      airHeight: 0.06,
      octopus,
    });
  }

  if (p === 'aquatico') {
    // AQUÁTICO (Hidrojato / Sereia): flutuação submersa com leve balanço de correnteza e batida suave de estabilização!
    const bob = Math.sin(time * 1.9);
    const sway = Math.sin(time * 1.35);
    return makePose({
      rootOffset: [sway * 0.025, 0.08 + bob * 0.04, 0],
      pelvis: { x: 0.14 + bob * 0.04, y: sway * 0.06, z: -sway * 0.04 },
      spine: { x: 0.06 + bob * 0.03, y: -sway * 0.04, z: sway * 0.03 },
      chest: { x: 0.04, y: -sway * 0.05, z: 0 },
      head: { x: -0.16 - bob * 0.03, y: Math.sin(time * 0.9) * 0.14, z: -sway * 0.02 },
      armL: { shoulder: { x: 0.08 + bob * 0.08, y: 0.1, z: 0.24 + bob * 0.06 }, elbow: -0.34, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.08 - bob * 0.08, y: -0.1, z: -0.24 - bob * 0.06 }, elbow: -0.34, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: 0.18 + Math.sin(time * 2.6) * 0.14, y: 0, z: 0.06 }, knee: 0.22 + Math.cos(time * 2.6) * 0.1, ankle: 0.28, toes: 0.15, wavePhase: time * 2.6, waveAmp: 0.36 },
      legR: { hip: { x: 0.18 - Math.sin(time * 2.6) * 0.14, y: 0, z: -0.06 }, knee: 0.22 - Math.cos(time * 2.6) * 0.1, ankle: 0.28, toes: 0.15, wavePhase: time * 2.6 + Math.PI, waveAmp: 0.36 },
      tail: tailWave(time, 2.4, 0.28, 0.05, 0.06),
      wingL: { x: 0.08, y: 0.18 + bob * 0.08, z: 0.12 },
      wingR: { x: 0.08, y: -0.18 - bob * 0.08, z: -0.12 },
      clothAirflow: [sway * 0.5, 0.2, -1.2],
      thrusterPulse: 0.26,
      airHeight: 0.16,
    });
  }

  if (p === 'voo_alado') {
    // VOADOR ALADO: pairando suspenso no ar com batimento cadenciado das asas dorsais ABERTAS ATRÁS DAS COSTAS!
    const w = time * 4.2;
    const flap = Math.sin(w);
    const hover = Math.sin(w - 0.65);
    const birdLegs = ctx.locomotion === 'ave_reversa';
    return makePose({
      rootOffset: [Math.sin(time * 1.1) * 0.025, 0.26 + hover * 0.055, 0],
      pelvis: { x: 0.08 + hover * 0.03, y: Math.sin(time * 0.9) * 0.05, z: 0 },
      spine: { x: 0.04, y: 0, z: 0 },
      chest: { x: 0.05 - flap * 0.04, y: 0, z: 0 },
      head: { x: -0.12, y: Math.sin(time * 0.85) * 0.15, z: 0 },
      armL: { shoulder: { x: 0.06, y: 0.06, z: 0.2 + flap * 0.04 }, elbow: -0.34, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.06, y: -0.06, z: -0.2 - flap * 0.04 }, elbow: -0.34, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: {
        hip: { x: (birdLegs ? -0.14 : 0.18) + hover * 0.06, y: 0, z: 0.06 },
        knee: birdLegs ? -0.36 : 0.32,
        ankle: birdLegs ? 0.24 : 0.26,
        toes: birdLegs ? -0.18 : 0.18,
        wavePhase: w,
        waveAmp: 0.12,
      },
      legR: {
        hip: { x: (birdLegs ? -0.08 : 0.12) - hover * 0.06, y: 0, z: -0.06 },
        knee: birdLegs ? -0.26 : 0.22,
        ankle: birdLegs ? 0.2 : 0.24,
        toes: birdLegs ? -0.18 : 0.18,
        wavePhase: w + Math.PI,
        waveAmp: 0.12,
      },
      tail: tailWave(time, 3.2, 0.18, -0.08, 0.06),
      wingL: { x: 0.1 + flap * 0.07, y: 0.28 + flap * 0.22, z: 0.16 + flap * 0.36 },
      wingR: { x: 0.1 + flap * 0.07, y: -0.28 - flap * 0.22, z: -0.16 - flap * 0.36 },
      clothAirflow: [0, -1.6 - Math.max(0, flap) * 1.4, -1.4],
      thrusterPulse: 0.22,
      airHeight: 0.38,
    });
  }

  if (p === 'quadrupede') {
    // QUADRÚPEDE EM REPOUSO: postura felina/lobo alerta com as 4 patas 100% planas e firmes no solo e respiração no peito!
    const scan = Math.sin(time * 0.9) * 0.18 + Math.sin(time * 2.1) * 0.05;
    const spineX = breath * 0.022;
    const chestX = breath * 0.025;
    const armShX = 0.02 + breath * 0.015;
    const armElbX = -0.06;
    const flatWristX = -(spineX + chestX + armShX + armElbX);
    return makePose({
      rootOffset: [0, breath * 0.008, 0],
      pelvis: { x: 0, y: Math.sin(time * 0.85) * 0.025, z: 0 },
      spine: { x: spineX, y: 0, z: 0 },
      chest: { x: chestX, y: Math.sin(time * 0.9) * 0.03, z: 0 },
      head: { x: -0.04 - breath * 0.025, y: scan, z: Math.sin(time * 0.75) * 0.04 },
      armL: { shoulder: { x: armShX, y: 0, z: 0.02 }, elbow: armElbX, wrist: { x: flatWristX, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: armShX, y: 0, z: -0.02 }, elbow: armElbX, wrist: { x: flatWristX, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      legL: { hip: { x: -0.02, y: 0, z: 0.025 }, knee: 0.05, ankle: -0.03, toes: 0, wavePhase: time * 1.8, waveAmp: 0.06 },
      legR: { hip: { x: 0.02, y: 0, z: -0.025 }, knee: 0.05, ankle: -0.07, toes: 0, wavePhase: time * 1.8 + Math.PI, waveAmp: 0.06 },
      tail: tailWave(time, 1.8, 0.24, 0.04, 0.05),
      wingL: { x: 0.04, y: 0.18 + breath * 0.05, z: 0.08 + breath * 0.03 },
      wingR: { x: 0.04, y: -0.18 - breath * 0.05, z: -0.08 - breath * 0.03 },
      clothAirflow: [Math.sin(time * 0.9) * 0.4, 0, -0.5],
    });
  }

  if (p === 'palafita') {
    // PALAFITA / POGOBOL EM REPOUSO: postura alta de equilíbrio em pernas de pau, leve amortecimento pneumático
    // nas hastes verticais, transferência sutil de peso lateral e braços abertos em contrapeso!
    const sway = Math.sin(time * 1.45);
    const pogoBob = Math.sin(time * 3.1) * 0.022 - 0.006;
    const scan = Math.sin(time * 0.95) * 0.16;
    return makePose({
      rootOffset: [sway * 0.032, pogoBob, 0],
      pelvis: { x: 0.02, y: sway * 0.04, z: -sway * 0.065 },
      spine: { x: breath * 0.022, y: -sway * 0.03, z: sway * 0.045 },
      chest: { x: breath * 0.02, y: -sway * 0.03, z: sway * 0.025 },
      head: { x: -breath * 0.02, y: scan, z: -sway * 0.04 },
      armL: {
        shoulder: { x: 0.04 + sway * 0.06, y: 0.04, z: 0.28 + sway * 0.07 },
        elbow: -0.28 - breath * 0.04,
        wrist: { x: 0, y: 0, z: 0.06 },
        fingers: RELAXED_FINGERS,
      },
      armR: {
        shoulder: { x: 0.04 - sway * 0.06, y: -0.04, z: -0.28 + sway * 0.07 },
        elbow: -0.28 - breath * 0.04,
        wrist: { x: 0, y: 0, z: -0.06 },
        fingers: RELAXED_FINGERS,
      },
      legL: {
        hip: { x: -0.03 + sway * 0.045, y: 0, z: 0.06 },
        knee: 0.06 + Math.max(0, -pogoBob) * 1.6,
        ankle: -0.02,
        toes: 0,
        wavePhase: time * 2.4,
        waveAmp: 0.06,
      },
      legR: {
        hip: { x: 0.03 - sway * 0.045, y: 0, z: -0.06 },
        knee: 0.06 + Math.max(0, -pogoBob) * 1.6,
        ankle: -0.02,
        toes: 0,
        wavePhase: time * 2.4 + Math.PI,
        waveAmp: 0.06,
      },
      tail: tailWave(time, 1.8, 0.2),
      wingL: { x: 0.02, y: 0.16 + breath * 0.04, z: 0.06 },
      wingR: { x: 0.02, y: -0.16 - breath * 0.04, z: -0.06 },
      clothAirflow: [sway * 0.55, 0, -0.55],
    });
  }

  // Humanoide, centauro, rodas, mola (respiração + atenção; escorpião mantém arco alto limpo sem invadir a cabeça!)
  const scan = Math.sin(time * 0.85) * 0.16 + Math.sin(time * 1.9) * 0.05;
  const fIdle = 0.18 + Math.sin(time * 1.7) * 0.08;
  const scorpTail: readonly [EulerPose, EulerPose, EulerPose, EulerPose, EulerPose] =
    ctx.tailAttackKind === 'escorpiao'
      ? [
          { x: -0.04 + breath * 0.02, y: Math.sin(time * 1.25) * 0.06, z: 0 },
          { x: -0.02 + breath * 0.025, y: Math.sin(time * 1.25 - 0.5) * 0.08, z: 0 },
          { x: 0.01 + breath * 0.03, y: Math.sin(time * 1.25 - 1.0) * 0.09, z: 0 },
          { x: 0.03 + breath * 0.03, y: Math.sin(time * 1.25 - 1.5) * 0.1, z: 0 },
          { x: 0.04 + breath * 0.035, y: Math.sin(time * 1.25 - 2.0) * 0.12, z: 0 },
        ]
      : tailWave(time, 1.5, 0.22);

  return makePose({
    rootOffset: [0, p === 'mola' ? Math.abs(Math.sin(time * 3.8)) * 0.035 : breath * 0.012, 0],
    pelvis: { x: 0, y: Math.sin(time * 0.9) * 0.03, z: 0 },
    spine: { x: breath * 0.025, y: 0, z: 0 },
    chest: { x: breath * 0.03, y: Math.sin(time * 0.9) * 0.04, z: 0 },
    head: { x: -breath * 0.03 + Math.sin(time * 1.3) * 0.03, y: scan, z: Math.sin(time * 0.7) * 0.03 },
    armL: {
      shoulder: { x: 0.06 + breath * 0.04, y: 0, z: 0.09 + breath * 0.02 },
      elbow: -0.22 - breath * 0.04,
      wrist: { x: 0, y: 0, z: 0.04 },
      fingers: { thumb: 0.22, index: fIdle, middle: fIdle + 0.05, ring: fIdle + 0.09, pinky: fIdle + 0.12, spread: 0.04 },
    },
    armR: {
      shoulder: { x: 0.06 + breath * 0.04, y: 0, z: -0.09 - breath * 0.02 },
      elbow: -0.22 - breath * 0.04,
      wrist: { x: 0, y: 0, z: -0.04 },
      fingers: { thumb: 0.22, index: fIdle + 0.03, middle: fIdle + 0.06, ring: fIdle + 0.1, pinky: fIdle + 0.14, spread: 0.04 },
    },
    legL: { hip: { x: -0.02, y: 0, z: 0.02 }, knee: 0.04, ankle: -0.02, toes: 0.02, wavePhase: time * 1.8, waveAmp: 0.08 },
    legR: { hip: { x: 0.02, y: 0, z: -0.02 }, knee: 0.04, ankle: -0.02, toes: 0.02, wavePhase: time * 1.8 + Math.PI, waveAmp: 0.08 },
    tail: scorpTail,
    wingL: { x: 0, y: 0.16 + breath * 0.05, z: 0.04 + breath * 0.03 },
    wingR: { x: 0, y: -0.16 - breath * 0.05, z: -0.04 - breath * 0.03 },
    clothAirflow: [Math.sin(time * 0.9) * 0.4, 0, -0.55],
  });
}

// ---------- 2. CAMINHAR / MOVER (Completamente distinto por espécie!) ----------
function evalWalk(time: number, ctx: RigContext): RigPose {
  const p = ctx.locomotionProfile;

  if (p === 'palafita') {
    // PASSO DE PALAFITA / PERNA DE PAU:
    // - Passada alta e rígida balançando diretamente do quadril com leve abertura lateral para livrar o solo;
    // - Transferência marcante de peso lateral (pelvis.z) sobre a haste apoiada + contrapeso ativo dos braços abertos;
    // - Hastes inferiores permanecem firmes e retas (knee discreto <= 0.28, toes = 0) com leve amortecimento pneumático ao tocar o chão!
    const w = time * 4.2;
    const sL = Math.sin(w);
    const cL = Math.cos(w);
    const sR = -sL;
    const cR = -cL;
    const liftL = Math.max(0, cL);
    const liftR = Math.max(0, cR);
    const vaultY = Math.abs(cL) * 0.085 - 0.032;
    return makePose({
      rootOffset: [sL * 0.068, vaultY, 0],
      pelvis: { x: 0.04, y: sL * 0.14, z: -sL * 0.11 },
      spine: { x: 0.03, y: -sL * 0.1, z: sL * 0.075 },
      chest: { x: 0.04, y: -sL * 0.12, z: sL * 0.04 },
      head: { x: -0.05, y: sL * 0.08, z: -sL * 0.045 },
      armL: {
        shoulder: { x: sR * 0.36, y: 0.05, z: 0.38 + liftL * 0.14 },
        elbow: -0.32 - Math.max(0, -sR) * 0.16,
        wrist: { x: sR * 0.08, y: 0, z: 0.08 },
        fingers: RELAXED_FINGERS,
      },
      armR: {
        shoulder: { x: sL * 0.36, y: -0.05, z: -0.38 - liftR * 0.14 },
        elbow: -0.32 - Math.max(0, -sL) * 0.16,
        wrist: { x: sL * 0.08, y: 0, z: -0.08 },
        fingers: RELAXED_FINGERS,
      },
      legL: {
        hip: { x: -sL * 0.56, y: 0, z: 0.06 + liftL * 0.11 },
        knee: 0.04 + liftL * 0.24,
        ankle: -liftL * 0.06,
        toes: 0,
        wavePhase: w,
        waveAmp: 0.22,
      },
      legR: {
        hip: { x: -sR * 0.56, y: 0, z: -0.06 - liftR * 0.11 },
        knee: 0.04 + liftR * 0.24,
        ankle: -liftR * 0.06,
        toes: 0,
        wavePhase: w + Math.PI,
        waveAmp: 0.22,
      },
      tail: tailWave(time, 4.2, 0.26, 0.04, 0.05),
      wingL: { x: 0.05, y: 0.2 + Math.abs(sL) * 0.08, z: 0.1 },
      wingR: { x: 0.05, y: -0.2 - Math.abs(sL) * 0.08, z: -0.1 },
      clothAirflow: [sL * 1.15, -Math.sin(w * 2) * 0.45, -2.5],
      airHeight: clamp(Math.max(0, vaultY) * 1.1, 0, 1),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'ave') {
    // GALINHA / AVE: head-bob marcante (2x frequência do passo), tronco inclinado, joelhos reversos altos e asas recolhidas balançando!
    const w = time * 6.2;
    const sL = Math.sin(w);
    const cL = Math.cos(w);
    const sR = -sL;
    const cR = -cL;
    const liftL = Math.max(0, cL);
    const liftR = Math.max(0, cR);
    const bob = Math.abs(Math.sin(w)) * 0.065 - 0.025;
    const headBob = Math.sin(w * 2 - 0.5);
    return makePose({
      rootOffset: [sL * 0.042, bob, 0],
      pelvis: { x: 0.18 + headBob * 0.04, y: sL * 0.12, z: -sL * 0.085 },
      spine: { x: 0.12 - headBob * 0.06, y: -sL * 0.06, z: sL * 0.04 },
      chest: { x: 0.08 + headBob * 0.1, y: -sL * 0.06, z: 0 },
      // Pescoço/cabeça faz o clássico "vai-e-vem" (head-bobbing) de galinha andando!
      head: { x: -0.24 + headBob * 0.34, y: sL * 0.1, z: -sL * 0.06 },
      armL: { shoulder: { x: 0.24 + Math.abs(sL) * 0.12, y: -0.22, z: -0.18 + liftL * 0.26 }, elbow: -0.42, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.24 + Math.abs(sR) * 0.12, y: 0.22, z: 0.18 - liftR * 0.26 }, elbow: -0.42, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -sL * 0.36 - 0.06, y: 0.06, z: 0.05 }, knee: -(0.1 + liftL * 0.44), ankle: liftL * 0.32 - Math.max(0, -sL) * 0.16, toes: -liftL * 0.45 + Math.max(0, -sL) * 0.24, wavePhase: w, waveAmp: 0.2 },
      legR: { hip: { x: -sR * 0.36 - 0.06, y: -0.06, z: -0.05 }, knee: -(0.1 + liftR * 0.44), ankle: liftR * 0.32 - Math.max(0, -sR) * 0.16, toes: -liftR * 0.45 + Math.max(0, -sR) * 0.24, wavePhase: w + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 6.2, 0.14, 0.22 + headBob * 0.08, 0.08),
      wingL: { x: 0.1, y: 0.24 + Math.sin(w * 2) * 0.12, z: 0.12 + Math.sin(w * 2) * 0.1 },
      wingR: { x: 0.1, y: -0.24 - Math.sin(w * 2) * 0.12, z: -0.12 - Math.sin(w * 2) * 0.1 },
      clothAirflow: [sL * 0.8, 0.1, -2.5],
      airHeight: Math.max(0, bob * 0.7),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'macaco') {
    // MACACO / PRIMATA: caminhada curvada (knuckle-walk) com braços longos avançando à frente, joelhos abertos e gingado lateral!
    const w = time * 4.8;
    const sL = Math.sin(w);
    const cL = Math.cos(w);
    const sR = -sL;
    const cR = -cL;
    const liftL = Math.max(0, cL);
    const liftR = Math.max(0, cR);
    const bob = Math.abs(Math.sin(w)) * 0.07 - 0.08;
    return makePose({
      rootOffset: [sL * 0.065, bob, 0],
      pelvis: { x: 0.3, y: sL * 0.16, z: -sL * 0.12 },
      spine: { x: 0.22, y: -sL * 0.12, z: sL * 0.08 },
      chest: { x: 0.18, y: -sL * 0.16, z: sL * 0.06 },
      head: { x: -0.52, y: sL * 0.12, z: -sL * 0.06 },
      // Braços longos estendem-se para frente/baixo apoiando nos nós dos dedos!
      armL: {
        shoulder: { x: -0.62 + sR * 0.46, y: 0.08, z: 0.16 },
        elbow: -0.14 - liftR * 0.36,
        wrist: { x: 0.34 - liftR * 0.2, y: 0, z: 0.06 },
        fingers: { thumb: 0.6, index: 0.95, middle: 0.98, ring: 1.0, pinky: 1.02, spread: 0.02 },
      },
      armR: {
        shoulder: { x: -0.62 + sL * 0.46, y: -0.08, z: -0.16 },
        elbow: -0.14 - liftL * 0.36,
        wrist: { x: 0.34 - liftL * 0.2, y: 0, z: -0.06 },
        fingers: { thumb: 0.6, index: 0.95, middle: 0.98, ring: 1.0, pinky: 1.02, spread: 0.02 },
      },
      legL: { hip: { x: -0.22 - sL * 0.44, y: 0.18, z: 0.16 }, knee: 0.42 + liftL * 0.66, ankle: -0.22 - liftL * 0.3, toes: 0.18 - Math.max(0, -sL) * 0.45, wavePhase: w, waveAmp: 0.2 },
      legR: { hip: { x: -0.22 - sR * 0.44, y: -0.18, z: -0.16 }, knee: 0.42 + liftR * 0.66, ankle: -0.22 - liftR * 0.3, toes: 0.18 - Math.max(0, -sR) * 0.45, wavePhase: w + Math.PI, waveAmp: 0.2 },
      tail: [
        { x: 0.32, y: -sL * 0.3, z: 0 },
        { x: 0.26, y: -Math.sin(w - 0.5) * 0.34, z: 0 },
        { x: 0.2, y: -Math.sin(w - 1.0) * 0.38, z: 0 },
        { x: 0.28, y: -Math.sin(w - 1.5) * 0.4, z: 0 },
        { x: 0.34, y: -Math.sin(w - 2.0) * 0.42, z: 0 },
      ],
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [sL * 0.9, 0, -2.6],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'quadrupede') {
    // QUADRÚPEDE CAMINHANDO (Sequência Lateral 4-Tempos real: TE -> DE -> TD -> DD, dutyFactor ~66%):
    // - 3 patas apoiadas simultaneamente na maior parte do ciclo com transferência lateral de peso;
    // - Cotovelos, joelhos e punhos dobram corretamente para trás no balanço e estendem firmes no apoio!
    const w = time * 5.0;
    const df = 0.66;
    const lh = evaluateQuadrupedLimbCycle(w, df); // Traseira Esquerda (0.00)
    const lf = evaluateQuadrupedLimbCycle(w - Math.PI * 0.5, df); // Dianteira Esquerda (0.25)
    const rh = evaluateQuadrupedLimbCycle(w - Math.PI, df); // Traseira Direita (0.50)
    const rf = evaluateQuadrupedLimbCycle(w - Math.PI * 1.5, df); // Dianteira Direita (0.75)

    // Transferência de peso para o lado oposto da pata erguida + balanço vertical suave de 4 batidas
    const weightShiftX = (lf.lift + lh.lift - rf.lift - rh.lift) * 0.024;
    const pitchTilt = (lf.lift + rf.lift - lh.lift - rh.lift) * 0.032;
    const lateralFlex = (rh.sweep - lh.sweep) * 0.048;
    const bob = Math.sin(w * 2) * 0.018 - 0.012;
    const headPitch = -(pitchTilt + 0.025) * 0.75 + Math.sin(w * 2 - 0.5) * 0.03;

    return makePose({
      rootOffset: [weightShiftX, bob, 0],
      pelvis: { x: pitchTilt, y: lateralFlex, z: -weightShiftX * 1.4 },
      spine: { x: -pitchTilt * 0.5, y: -lateralFlex * 0.85, z: weightShiftX * 0.9 },
      chest: { x: 0.025, y: -lateralFlex * 0.45, z: 0 },
      head: { x: headPitch, y: lateralFlex * 0.45, z: -weightShiftX * 0.5 },
      // Patas dianteiras (flexão anatômica real de lobo/canino: cotovelo dobra NEGATIVO para frente/cima no balanço;
      // no apoio, punho compensa 100% da inclinação do tronco+ombro+cotovelo mantendo a pata 100% plana no solo!)
      armL: (() => {
        const chestPitch = pitchTilt * 0.5 + 0.025;
        const shX = -lf.sweep * 0.36;
        const elbX = -0.06 - lf.lift * 0.52;
        const wriX = lf.inStance ? clamp(-(chestPitch + shX + elbX), -0.45, 0.45) : lf.lift * 0.52;
        return { shoulder: { x: shX, y: 0, z: 0.025 }, elbow: elbX, wrist: { x: wriX, y: 0, z: 0 }, fingers: CLAW_FINGERS };
      })(),
      armR: (() => {
        const chestPitch = pitchTilt * 0.5 + 0.025;
        const shX = -rf.sweep * 0.36;
        const elbX = -0.06 - rf.lift * 0.52;
        const wriX = rf.inStance ? clamp(-(chestPitch + shX + elbX), -0.45, 0.45) : rf.lift * 0.52;
        return { shoulder: { x: shX, y: 0, z: -0.025 }, elbow: elbX, wrist: { x: wriX, y: 0, z: 0 }, fingers: CLAW_FINGERS };
      })(),
      // Patas traseiras (joelho flexiona + no balanço, jarrete flexiona - limpando o solo e estende no impulso!)
      legL: {
        hip: { x: -lh.sweep * 0.4, y: 0, z: 0.03 },
        knee: 0.08 + lh.lift * 0.52,
        ankle: -lh.lift * 0.42 + lh.drive * 0.24,
        toes: lh.lift * 0.2 - lh.drive * 0.4,
        wavePhase: w,
        waveAmp: 0.2,
      },
      legR: {
        hip: { x: -rh.sweep * 0.4, y: 0, z: -0.03 },
        knee: 0.08 + rh.lift * 0.52,
        ankle: -rh.lift * 0.42 + rh.drive * 0.24,
        toes: rh.lift * 0.2 - rh.drive * 0.4,
        wavePhase: w + Math.PI,
        waveAmp: 0.2,
      },
      tail: tailWave(time, 5.0, 0.26, 0.05, 0.06),
      wingL: { x: 0.06, y: 0.2 + Math.sin(w * 2) * 0.07, z: 0.08 },
      wingR: { x: 0.06, y: -0.2 - Math.sin(w * 2) * 0.07, z: -0.08 },
      clothAirflow: [weightShiftX * 14, 0, -2.6],
      stepPulseL: Math.max(stepContactPulse(w), stepContactPulse(w - Math.PI * 0.5) * 0.7),
      stepPulseR: Math.max(stepContactPulse(w - Math.PI), stepContactPulse(w - Math.PI * 1.5) * 0.7),
    });
  }

  if (p === 'aranha') {
    // ARANHA: marcha tetrapodal biológica real (pernas 0+2 vs 1+3 alternam em 8 patas independentes), chassi estável e tenso!
    const w = time * 8.4;
    return makePose({
      rootOffset: [Math.sin(w) * 0.022, Math.abs(Math.cos(w)) * 0.018 - 0.01, 0],
      pelvis: { x: 0.04 + Math.sin(w * 2) * 0.025, y: Math.sin(w) * 0.045, z: Math.cos(w) * 0.035 },
      spine: { x: 0.015, y: -Math.sin(w) * 0.03, z: -Math.cos(w) * 0.02 },
      chest: { x: 0.02, y: Math.sin(w) * 0.035, z: 0 },
      head: { x: -0.04, y: -Math.sin(w) * 0.06, z: 0 },
      armL: { shoulder: { x: -0.44 + Math.sin(w) * 0.22, y: 0.24, z: 0.26 }, elbow: -0.68 - Math.cos(w) * 0.22, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.44 - Math.sin(w) * 0.22, y: -0.24, z: -0.26 }, elbow: -0.68 + Math.cos(w) * 0.22, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.78 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 0.78 },
      tail: tailWave(time, 6.0, 0.22),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -2.6],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'centopeia') {
    // CENTOPEIA CAMINHANDO (Scolopendra real):
    // - Tronco praticamente reto e horizontal (sem coleio exagerado!), deslizando firme sobre o solo;
    // - Onda metacrônica retrógrada (cabeça -> cauda) com duty factor alto (~68% apoio empurrando para trás / 32% retorno raso para frente);
    // - Pernas em apoio convergem em grupos triangulares (foothold clusters) e em balanço abrem sem colidir!
    const w = time * 6.8;
    const dutyFactor = 0.68;
    const centipede: CentipedeGaitParams = {
      phase: w,
      dutyFactor,
      phaseLag: 1.15,
      sweepAmp: 0.44,
      liftAmp: 0.19,
      bodyUndulationAmp: 0.014,
      rearUpPitch: 0,
      sidePhaseOffset: Math.PI,
    };
    const headSense = Math.sin(time * 3.4) * 0.06;
    return makePose({
      rootOffset: [0, Math.abs(Math.sin(w)) * 0.005, 0],
      pelvis: ZERO_EULER,
      spine: ZERO_EULER,
      chest: { x: -0.02, y: 0, z: 0 },
      head: { x: 0.02, y: headSense, z: 0 },
      armL: { shoulder: { x: -0.32, y: 0.24 + Math.sin(w * 0.5) * 0.08, z: 0.2 }, elbow: -0.44, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.32, y: -0.24 - Math.sin(w * 0.5) * 0.08, z: -0.2 }, elbow: -0.44, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.82 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 0.82 },
      tail: tailWave(time, 3.4, 0.14),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -2.6],
      stepPulseL: centipedeStepPulse(w, dutyFactor),
      stepPulseR: centipedeStepPulse(w + Math.PI, dutyFactor),
      centipede,
    });
  }

  if (p === 'centauro') {
    // CENTAURO: trote equino real (patas dianteiras e traseiras fora de fase!) enquanto o torso humanoide permanece ereto e armado!
    const w = time * 5.8;
    const sL = Math.sin(w);
    const cL = Math.cos(w);
    const sR = -sL;
    const cR = -cL;
    const liftL = Math.max(0, cL);
    const liftR = Math.max(0, cR);
    const bob = Math.abs(Math.sin(w)) * 0.065 - 0.02;
    return makePose({
      rootOffset: [sL * 0.02, bob, 0],
      pelvis: { x: 0.06 + Math.sin(w * 2) * 0.045, y: sL * 0.07, z: -sL * 0.04 },
      spine: { x: -0.04, y: -sL * 0.05, z: sL * 0.03 },
      chest: { x: 0.02, y: -sL * 0.04, z: 0 },
      head: { x: -0.02, y: sL * 0.04, z: 0 },
      armL: { shoulder: { x: -0.32 + sR * 0.14, y: 0.18, z: 0.14 }, elbow: -0.62, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.24 + sL * 0.22, y: -0.06, z: -0.14 }, elbow: -0.45, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -sL * 0.56, y: 0, z: 0.03 }, knee: 0.14 + liftL * 0.78, ankle: -liftL * 0.45, toes: -Math.max(0, -sL) * 0.35 + liftL * 0.22, wavePhase: w, waveAmp: 0.7 },
      legR: { hip: { x: -sR * 0.56, y: 0, z: -0.03 }, knee: 0.14 + liftR * 0.78, ankle: -liftR * 0.45, toes: -Math.max(0, -sR) * 0.35 + liftR * 0.22, wavePhase: w + Math.PI, waveAmp: 0.7 },
      tail: tailWave(time, 5.8, 0.3, -0.06, 0.08),
      wingL: { x: 0.06, y: 0.18, z: 0.08 },
      wingR: { x: 0.06, y: -0.18, z: -0.08 },
      clothAirflow: [sL * 0.7, 0.1, -3.6],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'tanque') {
    // TANQUE / ESTEIRAS: sem passos! Deslizamento contínuo com vibração de esteiras e torre varrendo alvos
    const rumble = Math.sin(time * 30) * 0.0055;
    const turret = Math.sin(time * 1.15) * 0.32;
    return makePose({
      rootOffset: [0, rumble, 0],
      pelvis: { x: 0.045, y: 0, z: Math.sin(time * 5) * 0.012 },
      spine: { x: 0.02, y: turret * 0.45, z: 0 },
      chest: { x: 0.02, y: turret * 0.55, z: 0 },
      head: { x: -0.04, y: turret * 0.22, z: 0 },
      armL: { shoulder: { x: -0.22, y: 0, z: 0.14 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.22, y: 0, z: -0.14 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: 0.03, y: 0, z: 0 }, knee: 0, ankle: rumble * 4, toes: 0, wavePhase: 0, waveAmp: 0 },
      legR: { hip: { x: 0.03, y: 0, z: 0 }, knee: 0, ankle: -rumble * 4, toes: 0, wavePhase: 0, waveAmp: 0 },
      tail: tailWave(time, 2.0, 0.12),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -3.0],
    });
  }

  if (p === 'rodas') {
    // RODAS: deslizamento/patinação inclinando nas curvas!
    const carve = Math.sin(time * 2.5);
    return makePose({
      rootOffset: [carve * 0.08, -0.03 + Math.abs(carve) * 0.02, 0],
      pelvis: { x: 0.14, y: -carve * 0.12, z: -carve * 0.14 },
      spine: { x: 0.1, y: carve * 0.1, z: carve * 0.06 },
      chest: { x: 0.08, y: carve * 0.12, z: 0 },
      head: { x: -0.18, y: -carve * 0.1, z: carve * 0.05 },
      armL: { shoulder: { x: 0.22 - carve * 0.2, y: 0, z: 0.24 }, elbow: -0.5, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.22 + carve * 0.2, y: 0, z: -0.24 }, elbow: -0.5, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -0.22 + carve * 0.18, y: 0, z: 0.08 }, knee: 0.32, ankle: -0.12, toes: 0, wavePhase: 0, waveAmp: 0 },
      legR: { hip: { x: -0.22 - carve * 0.18, y: 0, z: -0.08 }, knee: 0.32, ankle: -0.12, toes: 0, wavePhase: 0, waveAmp: 0 },
      tail: tailWave(time, 3.0, 0.26),
      wingL: { x: 0.1, y: 0.22, z: 0.1 },
      wingR: { x: 0.1, y: -0.22, z: -0.1 },
      clothAirflow: [carve * 1.4, 0.1, -4.4],
    });
  }

  if (p === 'foguete' || p === 'flutuante') {
    // FOGUETE / HOVER SEM PERNAS: voo cruzeiro inclinado para frente com jatos estáveis e rotação orbital!
    const sway = Math.sin(time * 1.9);
    const hover = 0.28 + Math.sin(time * 3.1) * 0.06;
    return makePose({
      rootOffset: [sway * 0.06, hover, 0],
      pelvis: { x: 0.3, y: -sway * 0.08, z: -sway * 0.14 },
      spine: { x: 0.14, y: 0, z: sway * 0.05 },
      chest: { x: 0.08, y: 0, z: 0 },
      head: { x: -0.38, y: sway * 0.1, z: sway * 0.05 },
      armL: { shoulder: { x: 0.34, y: 0, z: 0.28 }, elbow: -0.22, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.34, y: 0, z: -0.28 }, elbow: -0.22, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: 0.24, y: 0, z: 0.06 }, knee: 0.2, ankle: 0.22, toes: 0.16, wavePhase: time * 3.6, waveAmp: 0.55 },
      legR: { hip: { x: 0.32, y: 0, z: -0.06 }, knee: 0.28, ankle: 0.24, toes: 0.16, wavePhase: time * 3.6 + Math.PI, waveAmp: 0.55 },
      tail: tailWave(time, 3.4, 0.24, -0.14),
      wingL: { x: 0.14, y: 0.28 + Math.sin(time * 3.1) * 0.1, z: 0.16 },
      wingR: { x: 0.14, y: -0.28 - Math.sin(time * 3.1) * 0.1, z: -0.16 },
      clothAirflow: [sway * 1.6, 0.2, -5.8],
      thrusterPulse: p === 'foguete' ? 0.78 : 0.52,
      airHeight: 0.42,
    });
  }

  if (p === 'tentaculos') {
    // RASTEJO POLIPODAL DE POLVO REAL:
    // Tentáculos frontais estendem com onda de curvatura (prox->mid->tip), plantam ventosas e PUXAM o manto,
    // enquanto os traseiros empurram por extensão hidráulica em fases assíncronas com deslize orgânico contínuo!
    const w = time * 4.4;
    const glide = Math.sin(w);
    const sway = Math.sin(w * 0.5);
    const cosS = Math.cos(w * 0.5);
    const octopus: OctopusGaitParams = {
      mode: 'crawl',
      phase: w,
      jetStreamline: 0,
      mantlePulse: glide,
      flare: 0,
      lashIntensity: 0,
    };
    return makePose({
      rootOffset: [sway * 0.045, 0.015 + Math.abs(glide) * 0.028, glide * 0.05],
      pelvis: { x: 0.1 + glide * 0.04, y: cosS * 0.1, z: -sway * 0.07 },
      spine: { x: 0.06 - glide * 0.03, y: -cosS * 0.08, z: sway * 0.04 },
      chest: { x: 0.05, y: -cosS * 0.04, z: 0 },
      head: { x: -0.14, y: cosS * 0.08, z: -sway * 0.03 },
      armL: { shoulder: { x: -0.28 + sway * 0.2, y: 0.16, z: 0.28 }, elbow: -0.48 + glide * 0.12, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.28 - sway * 0.2, y: -0.16, z: -0.28 }, elbow: -0.48 - glide * 0.12, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.9 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + 0.88, waveAmp: 0.9 },
      tail: tailWave(time, 4.4, 0.28),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [sway * 1.1, 0.1, -2.8],
      airHeight: 0.04,
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + 1.57),
      octopus,
    });
  }

  if (p === 'cobra') {
    // NAGA / COBRA DESLIZANDO (Ondulação Lateral Real no plano XZ):
    // - Onda sinusoidal viajante propagando cabeça -> cauda por 8 vértebras rente ao chão (pelvis.x === 0);
    // - Estabilização cranial: spine/chest/head contra-rotacionam mantendo a cabeça travada reto para frente!
    const w = time * 5.8;
    const s = Math.sin(w);
    const c = Math.cos(w);
    const waistYaw = c * 0.18;
    const snake: SnakeGaitParams = {
      phase: w,
      waveAmp: 0.78,
      phaseLag: 1.05,
      coilAmount: 0,
      strikePitch: 0,
      rattleBuzz: Math.sin(time * 26) * 0.05,
    };
    return makePose({
      rootOffset: [s * 0.075, 0, 0],
      pelvis: { x: 0, y: waistYaw, z: 0 },
      spine: { x: 0.12, y: -waistYaw * 0.45, z: -s * 0.055 },
      chest: { x: 0.08, y: -waistYaw * 0.3, z: s * 0.045 },
      // Estabilização da cabeça (~88% da guinada pélvica cancelada -> deslize hipnótico reto!)
      head: { x: -0.18, y: -waistYaw * 0.13, z: s * 0.015 },
      armL: { shoulder: { x: -0.18 + s * 0.14, y: 0.14, z: 0.28 }, elbow: -0.52, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.18 - s * 0.14, y: -0.14, z: -0.28 }, elbow: -0.52, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.78 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.78 },
      tail: tailWave(time, 5.8, 0.34),
      wingL: { x: 0.06, y: 0.2, z: 0.1 },
      wingR: { x: 0.06, y: -0.2, z: -0.1 },
      clothAirflow: [s * 1.4, 0, -3.4],
      stepPulseL: stepContactPulse(w),
      snake,
    });
  }

  if (p === 'mola') {
    // MOLAS: passos elásticos quicando com compressão e extensão acentuada!
    const w = time * 5.6;
    const sL = Math.sin(w);
    const bounce = Math.abs(Math.sin(w));
    return makePose({
      rootOffset: [sL * 0.03, bounce * 0.18 - 0.04, 0],
      pelvis: { x: 0.1, y: sL * 0.1, z: -sL * 0.05 },
      spine: { x: 0.06, y: -sL * 0.08, z: 0 },
      chest: { x: 0.06, y: -sL * 0.1, z: 0 },
      head: { x: -0.1, y: sL * 0.06, z: 0 },
      armL: { shoulder: { x: -sL * 0.45 - bounce * 0.2, y: 0, z: 0.18 + bounce * 0.15 }, elbow: -0.45, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: sL * 0.45 - bounce * 0.2, y: 0, z: -0.18 - bounce * 0.15 }, elbow: -0.45, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -sL * 0.42, y: 0, z: 0.04 }, knee: (1 - bounce) * 0.65 + 0.1, ankle: -0.15, toes: 0.15, wavePhase: w, waveAmp: 0.2 },
      legR: { hip: { x: sL * 0.42, y: 0, z: -0.04 }, knee: (1 - bounce) * 0.65 + 0.1, ankle: -0.15, toes: 0.15, wavePhase: w + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 5.6, 0.25),
      wingL: { x: 0.08, y: 0.2 + bounce * 0.12, z: 0.1 },
      wingR: { x: 0.08, y: -0.2 - bounce * 0.12, z: -0.1 },
      clothAirflow: [sL * 0.7, -bounce * 1.2, -3.0],
      airHeight: bounce * 0.25,
      stepPulseL: stepContactPulse(w + Math.PI * 0.5),
      stepPulseR: stepContactPulse(w + Math.PI * 1.5),
    });
  }

  if (p === 'aquatico') {
    // NADO SUBMARINO: inclinação hidrodinâmica à frente, batida alternada das pernas hidrojato/cauda e braços estabilizadores!
    const w = time * 5.2;
    const kick = Math.sin(w);
    const glide = Math.sin(w * 0.5);
    return makePose({
      rootOffset: [glide * 0.04, 0.22 + Math.sin(w * 0.5 + 0.4) * 0.045, 0],
      pelvis: { x: 0.62 + Math.sin(w) * 0.04, y: glide * 0.08, z: -glide * 0.08 },
      spine: { x: 0.12, y: -glide * 0.06, z: glide * 0.05 },
      chest: { x: 0.06, y: -glide * 0.05, z: 0 },
      head: { x: -0.64, y: glide * 0.06, z: 0 },
      armL: { shoulder: { x: 0.36 + glide * 0.22, y: 0.14, z: 0.28 + Math.max(0, glide) * 0.16 }, elbow: -0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.36 - glide * 0.22, y: -0.14, z: -0.28 - Math.max(0, -glide) * 0.16 }, elbow: -0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: 0.24 + kick * 0.34, y: 0, z: 0.06 }, knee: 0.22 + Math.max(0, -kick) * 0.38, ankle: 0.38, toes: 0.25, wavePhase: w, waveAmp: 0.72 },
      legR: { hip: { x: 0.24 - kick * 0.34, y: 0, z: -0.06 }, knee: 0.22 + Math.max(0, kick) * 0.38, ankle: 0.38, toes: 0.25, wavePhase: w + Math.PI, waveAmp: 0.72 },
      tail: tailWave(time, 5.2, 0.38, -0.12, 0.08),
      wingL: { x: 0.16, y: 0.28 + glide * 0.1, z: 0.12 },
      wingR: { x: 0.16, y: -0.28 - glide * 0.1, z: -0.12 },
      clothAirflow: [glide * 0.9, 0.3, -4.6],
      thrusterPulse: 0.55,
      airHeight: 0.34,
    });
  }

  if (p === 'voo_alado') {
    // VOO PLANADO: navega no ar inclinado à frente com batimentos amplos e elegantes das asas dorsais PARA TRÁS!
    const w = time * 4.8;
    const flap = Math.sin(w);
    const bank = Math.sin(w * 0.5);
    const birdLegs = ctx.locomotion === 'ave_reversa';
    return makePose({
      rootOffset: [bank * 0.06, 0.36 + Math.sin(w - 0.7) * 0.065, 0],
      pelvis: { x: 0.38, y: bank * 0.1, z: -bank * 0.14 },
      spine: { x: 0.1, y: -bank * 0.05, z: bank * 0.06 },
      chest: { x: 0.08 - flap * 0.05, y: 0, z: 0 },
      head: { x: -0.44, y: bank * 0.08, z: -bank * 0.04 },
      armL: { shoulder: { x: 0.18, y: 0.08, z: 0.24 + flap * 0.06 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.18, y: -0.08, z: -0.24 - flap * 0.06 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: {
        hip: { x: (birdLegs ? -0.12 : 0.26) + Math.sin(w) * 0.06, y: 0, z: 0.05 },
        knee: birdLegs ? -0.38 : 0.34,
        ankle: birdLegs ? 0.28 : 0.35,
        toes: birdLegs ? -0.22 : 0.22,
        wavePhase: w,
        waveAmp: 0.15,
      },
      legR: {
        hip: { x: (birdLegs ? -0.06 : 0.18) - Math.sin(w) * 0.06, y: 0, z: -0.05 },
        knee: birdLegs ? -0.28 : 0.24,
        ankle: birdLegs ? 0.24 : 0.32,
        toes: birdLegs ? -0.22 : 0.22,
        wavePhase: w + Math.PI,
        waveAmp: 0.15,
      },
      tail: tailWave(time, 4.8, 0.22, -0.16, 0.08),
      wingL: { x: 0.16 + flap * 0.08, y: 0.34 + flap * 0.24, z: 0.18 + flap * 0.42 },
      wingR: { x: 0.16 + flap * 0.08, y: -0.34 - flap * 0.24, z: -0.18 - flap * 0.42 },
      clothAirflow: [bank * 1.1, -1.2, -5.2],
      thrusterPulse: 0.36,
      airHeight: 0.52,
    });
  }

  // HUMANOIDE (passo bípede clássico)
  const w = time * 4.4;
  const sL = Math.sin(w);
  const cL = Math.cos(w);
  const sR = -sL;
  const cR = -cL;
  const liftL = Math.max(0, cL);
  const liftR = Math.max(0, cR);
  const bob = Math.abs(Math.sin(w)) * 0.055 - 0.025;
  return makePose({
    rootOffset: [sL * 0.024, bob, 0],
    pelvis: { x: 0.05, y: sL * 0.1, z: -sL * 0.045 },
    spine: { x: 0.04, y: -sL * 0.08, z: sL * 0.025 },
    chest: { x: 0.06, y: -sL * 0.12, z: sL * 0.03 },
    head: { x: -0.06, y: sL * 0.06, z: -sL * 0.02 },
    armL: {
      shoulder: { x: sR * 0.42, y: 0, z: 0.1 },
      elbow: -0.34 - Math.max(0, -sR) * 0.25,
      wrist: { x: sR * 0.12, y: 0, z: 0.04 },
      fingers: { thumb: 0.35, index: 0.34 + liftR * 0.14, middle: 0.4 + liftR * 0.14, ring: 0.45 + liftR * 0.14, pinky: 0.5 + liftR * 0.14, spread: 0.02 },
    },
    armR: {
      shoulder: { x: sL * 0.42, y: 0, z: -0.1 },
      elbow: -0.34 - Math.max(0, -sL) * 0.25,
      wrist: { x: sL * 0.12, y: 0, z: -0.04 },
      fingers: { thumb: 0.35, index: 0.34 + liftL * 0.14, middle: 0.4 + liftL * 0.14, ring: 0.45 + liftL * 0.14, pinky: 0.5 + liftL * 0.14, spread: 0.02 },
    },
    legL: { hip: { x: -sL * 0.44, y: 0, z: 0.02 }, knee: 0.08 + liftL * 0.56, ankle: -liftL * 0.34 + Math.max(0, -sL) * 0.18, toes: -Math.max(0, -sL) * 0.42 + liftL * 0.2, wavePhase: w, waveAmp: 0.34 },
    legR: { hip: { x: -sR * 0.44, y: 0, z: -0.02 }, knee: 0.08 + liftR * 0.56, ankle: -liftR * 0.34 + Math.max(0, -sR) * 0.18, toes: -Math.max(0, -sR) * 0.42 + liftR * 0.2, wavePhase: w + Math.PI, waveAmp: 0.34 },
    tail: tailWave(time, 4.4, 0.3, 0.04, 0.04),
    wingL: { x: 0.04, y: 0.18 + Math.sin(w * 2) * 0.08, z: 0.06 },
    wingR: { x: 0.04, y: -0.18 - Math.sin(w * 2) * 0.08, z: -0.06 },
    clothAirflow: [sL * 0.6, 0, -2.4],
    airHeight: Math.max(0, bob * 0.8),
    stepPulseL: stepContactPulse(w),
    stepPulseR: stepContactPulse(w + Math.PI),
  });
}

// ---------- 3. CORRER / ARRANCADA (Completamente distinto por espécie!) ----------
function evalRun(time: number, ctx: RigContext): RigPose {
  const p = ctx.locomotionProfile;

  if (p === 'palafita') {
    // SALTOS POGOBOL (Corrida em quiques elásticos com hastes-palafita!):
    // - Ciclo nítido de 2 fases: compressão pneumática no impacto (u < 0.28) -> disparo elástico no ar (u >= 0.28);
    // - No ar, as hastes estendem-se retas como um pogobol com leve alternância de ritmo e braços bombeando equilíbrio!
    const hopFreq = 1.45;
    const rawCycles = time * hopFreq;
    const u = ((rawCycles % 1) + 1) % 1;
    const hopParity = Math.floor(rawCycles) % 2 === 0 ? 1 : -1;

    let rootY = 0;
    let comp = 0;
    let arc = 0;
    let launchKick = 0;
    let stepPulse = 0;

    if (u < 0.28) {
      const cu = u / 0.28;
      comp = Math.sin(cu * Math.PI);
      rootY = -comp * 0.15;
      if (u < 0.14) {
        stepPulse = 1 - u / 0.14;
      }
    } else {
      const au = (u - 0.28) / 0.72;
      arc = Math.pow(Math.sin(au * Math.PI), 0.84);
      rootY = arc * 0.56;
      launchKick = Math.sin(au * Math.PI * 2);
    }

    const scissor = hopParity * arc * 0.14;
    const kneeFlex = 0.05 + comp * 0.48 + (1 - arc) * (u >= 0.28 ? 0.08 : 0);
    return makePose({
      rootOffset: [hopParity * arc * 0.045, rootY, (arc - comp) * 0.06],
      pelvis: { x: 0.16 + comp * 0.16 - arc * 0.1, y: hopParity * arc * 0.08, z: -hopParity * arc * 0.065 },
      spine: { x: 0.1 + comp * 0.14 - arc * 0.08, y: -hopParity * arc * 0.06, z: hopParity * arc * 0.045 },
      chest: { x: 0.08 + comp * 0.1 - arc * 0.05, y: -hopParity * arc * 0.06, z: 0 },
      head: { x: -0.18 - comp * 0.1 + arc * 0.14, y: 0, z: -hopParity * arc * 0.03 },
      armL: {
        shoulder: { x: comp * 0.42 - arc * 0.62 - scissor * 0.6, y: 0.06, z: 0.36 + comp * 0.14 + arc * 0.28 },
        elbow: -0.45 - comp * 0.32 - arc * 0.22,
        wrist: { x: 0.06, y: 0, z: 0.06 },
        fingers: CLENCHED_FINGERS,
      },
      armR: {
        shoulder: { x: comp * 0.42 - arc * 0.62 + scissor * 0.6, y: -0.06, z: -0.36 - comp * 0.14 - arc * 0.28 },
        elbow: -0.45 - comp * 0.32 - arc * 0.22,
        wrist: { x: 0.06, y: 0, z: -0.06 },
        fingers: CLENCHED_FINGERS,
      },
      legL: {
        hip: { x: -0.08 - comp * 0.34 + launchKick * 0.18 + scissor, y: 0, z: 0.06 + comp * 0.06 + arc * 0.04 },
        knee: kneeFlex,
        ankle: -comp * 0.08 + arc * 0.06,
        toes: 0,
        wavePhase: time * 9.1,
        waveAmp: 0.35,
      },
      legR: {
        hip: { x: -0.08 - comp * 0.34 + launchKick * 0.18 - scissor, y: 0, z: -0.06 - comp * 0.06 - arc * 0.04 },
        knee: kneeFlex,
        ankle: -comp * 0.08 + arc * 0.06,
        toes: 0,
        wavePhase: time * 9.1 + Math.PI,
        waveAmp: 0.35,
      },
      tail: tailWave(time, 9.1, 0.26, -arc * 0.14 + comp * 0.1, 0.1),
      wingL: { x: 0.12, y: 0.28 + arc * 0.22, z: 0.16 + arc * 0.24 },
      wingR: { x: 0.12, y: -0.28 - arc * 0.22, z: -0.16 - arc * 0.24 },
      clothAirflow: [hopParity * arc * 1.4, -(arc - comp) * 3.8, -5.8 - arc * 3.2],
      airHeight: clamp(Math.max(0, rootY) * 1.35, 0, 1),
      stepPulseL: stepPulse,
      stepPulseR: stepPulse,
    });
  }

  if (p === 'ave') {
    // DISPARADA DE GALINHA/AVE: tronco bem inclinado à frente, pescoço esticado, passadas frenéticas e asas batendo abertas!
    const w = time * 11.2;
    const sL = Math.sin(w);
    const cL = Math.cos(w);
    const sR = -sL;
    const cR = -cL;
    const liftL = Math.max(0, cL);
    const liftR = Math.max(0, cR);
    const flap = Math.sin(w * 1.4);
    const bob = Math.abs(Math.sin(w)) * 0.11 - 0.02;
    return makePose({
      rootOffset: [sL * 0.048, bob, 0],
      pelvis: { x: 0.34, y: sL * 0.18, z: -sL * 0.09 },
      spine: { x: 0.22, y: -sL * 0.12, z: sL * 0.05 },
      chest: { x: 0.14, y: -sL * 0.1, z: 0 },
      head: { x: -0.58 + Math.sin(w * 2) * 0.12, y: sL * 0.08, z: 0 },
      // Asas-braço batem freneticamente para dar impulso!
      armL: { shoulder: { x: 0.22, y: -0.12, z: 0.52 + flap * 0.56 }, elbow: -0.2 + flap * 0.2, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.22, y: 0.12, z: -0.52 - flap * 0.56 }, elbow: -0.2 + flap * 0.2, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -sL * 0.56 - 0.1, y: 0.04, z: 0.06 }, knee: -(0.12 + liftL * 0.62), ankle: liftL * 0.38 - Math.max(0, -sL) * 0.22, toes: -liftL * 0.5 + Math.max(0, -sL) * 0.3, wavePhase: w, waveAmp: 0.3 },
      legR: { hip: { x: -sR * 0.56 - 0.1, y: -0.04, z: -0.06 }, knee: -(0.12 + liftR * 0.62), ankle: liftR * 0.38 - Math.max(0, -sR) * 0.22, toes: -liftR * 0.5 + Math.max(0, -sR) * 0.3, wavePhase: w + Math.PI, waveAmp: 0.3 },
      tail: tailWave(time, 11.2, 0.18, -0.06, 0.12),
      wingL: { x: 0.18, y: 0.45 + flap * 0.28, z: 0.25 + flap * 0.35 },
      wingR: { x: 0.18, y: -0.45 - flap * 0.28, z: -0.25 - flap * 0.35 },
      clothAirflow: [sL * 1.2, 0.35, -7.2],
      airHeight: clamp(bob * 1.3, 0, 1),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'macaco') {
    // GALOPE PRIMATA: salto baixo em 4 apoios (braços longos avançam juntos opostos às pernas traseiras!)
    const w = time * 8.4;
    const front = Math.sin(w);
    const back = Math.sin(w + Math.PI);
    const liftFront = Math.max(0, Math.cos(w));
    const liftBack = Math.max(0, Math.cos(w + Math.PI));
    const boundY = Math.max(0, Math.sin(w + 0.6)) * 0.24 - 0.07;
    return makePose({
      rootOffset: [Math.sin(w * 0.5) * 0.05, boundY, 0],
      pelvis: { x: 0.42 + front * 0.2, y: Math.sin(w * 0.5) * 0.1, z: 0 },
      spine: { x: 0.26 - front * 0.18, y: 0, z: 0 },
      chest: { x: 0.16 - front * 0.14, y: 0, z: 0 },
      head: { x: -0.64, y: 0, z: 0 },
      armL: { shoulder: { x: -0.82 - front * 0.58, y: 0.06, z: 0.2 }, elbow: -0.18 - liftFront * 0.45, wrist: { x: 0.28, y: 0, z: 0 }, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.78 - Math.sin(w - 0.3) * 0.58, y: -0.06, z: -0.2 }, elbow: -0.18 - liftFront * 0.45, wrist: { x: 0.28, y: 0, z: 0 }, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -0.34 - back * 0.68, y: 0.16, z: 0.16 }, knee: 0.4 + liftBack * 0.9, ankle: -0.25 - liftBack * 0.35, toes: 0.2, wavePhase: w, waveAmp: 0.3 },
      legR: { hip: { x: -0.34 - Math.sin(w + Math.PI - 0.3) * 0.68, y: -0.16, z: -0.16 }, knee: 0.4 + liftBack * 0.9, ankle: -0.25 - liftBack * 0.35, toes: 0.2, wavePhase: w + Math.PI, waveAmp: 0.3 },
      tail: tailWave(time, 8.4, 0.32, 0.24, 0.16),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.4, -7.6],
      airHeight: clamp(boundY * 1.4, 0, 1),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'quadrupede') {
    // GALOPE ROTATIVO FERAL (Lobo / Guepardo / Dragão — sequência assimétrica TE -> TD -> DD -> DE):
    // - Flexão dorsoventral real da coluna: arqueia para cima na fase recolhida e estica inteira na suspensão aérea!
    // - Cabeça estabilizada no horizonte enquanto o tronco e as 4 patas disparam com força!
    const w = time * 9.8;
    const df = 0.36;
    const lh = evaluateQuadrupedLimbCycle(w, df); // Traseira Esquerda (0.00)
    const rh = evaluateQuadrupedLimbCycle(w - 0.95, df); // Traseira Direita (~0.15)
    const rf = evaluateQuadrupedLimbCycle(w - 3.15, df); // Dianteira Direita (~0.50)
    const lf = evaluateQuadrupedLimbCycle(w - 4.1, df); // Dianteira Esquerda (~0.65)

    const hindReach = (lh.sweep + rh.sweep) * 0.5;
    const frontReach = (lf.sweep + rf.sweep) * 0.5;
    // collected > 0: patas reunidas sob o ventre (coluna arqueada); collected < 0: corpo estendido em suspensão!
    const collected = clamp((hindReach - frontReach) * 0.55, -1, 1);
    const planted = (lh.inStance ? 1 : 0) + (rh.inStance ? 1 : 0) + (rf.inStance ? 1 : 0) + (lf.inStance ? 1 : 0);
    const flightY =
      Math.max(0, -collected) * 0.24 +
      Math.max(0, collected) * 0.08 +
      (planted === 0 ? 0.055 : 0) -
      0.045;

    const pelvisX = collected * 0.28;
    const spineX = -collected * 0.34;
    const chestX = -collected * 0.16 + 0.05;
    // Estabilização cervical compensa a flexão da coluna para manter o foco reto na presa!
    const headX = -(pelvisX + spineX + chestX) * 0.85 - 0.05;
    const leadYaw = (rf.sweep - lf.sweep) * 0.05;

    // Cinemática canina/felina real nas patas dianteiras (elbow < 0 recolhe sob o peito; carpo nivela 100% plano no apoio!)
    const chestWorldPitch = pelvisX + spineX + chestX;
    const armLShX = -lf.sweep * 0.72 - 0.04;
    const armLElb = -0.08 - lf.lift * 0.78;
    const armLWristX = lf.inStance
      ? clamp(-(chestWorldPitch + armLShX + armLElb), -0.52, 0.52)
      : lf.lift * 0.65;
    const armRShX = -rf.sweep * 0.72 - 0.04;
    const armRElb = -0.08 - rf.lift * 0.78;
    const armRWristX = rf.inStance
      ? clamp(-(chestWorldPitch + armRShX + armRElb), -0.52, 0.52)
      : rf.lift * 0.65;

    return makePose({
      rootOffset: [leadYaw * 0.25, flightY, -collected * 0.04],
      pelvis: { x: pelvisX, y: leadYaw, z: 0 },
      spine: { x: spineX, y: -leadYaw * 0.6, z: 0 },
      chest: { x: chestX, y: -leadYaw * 0.4, z: 0 },
      head: { x: headX, y: 0, z: 0 },
      armL: {
        shoulder: { x: armLShX, y: 0, z: 0.05 },
        elbow: armLElb,
        wrist: { x: armLWristX, y: 0, z: 0 },
        fingers: CLAW_FINGERS,
      },
      armR: {
        shoulder: { x: armRShX, y: 0, z: -0.05 },
        elbow: armRElb,
        wrist: { x: armRWristX, y: 0, z: 0 },
        fingers: CLAW_FINGERS,
      },
      legL: {
        hip: { x: -lh.sweep * 0.88 + 0.04, y: 0, z: 0.05 },
        knee: 0.12 + lh.lift * 0.92,
        ankle: -lh.lift * 0.54 + lh.drive * 0.38,
        toes: lh.lift * 0.28 - lh.drive * 0.52,
        wavePhase: w,
        waveAmp: 0.3,
      },
      legR: {
        hip: { x: -rh.sweep * 0.88 + 0.04, y: 0, z: -0.05 },
        knee: 0.12 + rh.lift * 0.92,
        ankle: -rh.lift * 0.54 + rh.drive * 0.38,
        toes: rh.lift * 0.28 - rh.drive * 0.52,
        wavePhase: w - 0.95,
        waveAmp: 0.3,
      },
      tail: tailWave(time, 9.8, 0.16, -0.14 + collected * 0.16, 0.12),
      wingL: { x: 0.2, y: 0.45 + collected * 0.22, z: 0.22 - collected * 0.2 },
      wingR: { x: 0.2, y: -0.45 - collected * 0.22, z: -0.22 + collected * 0.2 },
      clothAirflow: [0, 0.45, -9.8],
      airHeight: clamp((flightY + 0.03) * 1.65, 0, 1),
      stepPulseL: Math.max(stepContactPulse(w), stepContactPulse(w - 4.1) * 0.8),
      stepPulseR: Math.max(stepContactPulse(w - 0.95), stepContactPulse(w - 3.15) * 0.8),
    });
  }

  if (p === 'aranha') {
    const w = time * 15.8;
    return makePose({
      rootOffset: [Math.sin(w) * 0.032, Math.abs(Math.sin(w)) * 0.025 - 0.015, 0],
      pelvis: { x: 0.1, y: Math.sin(w) * 0.06, z: Math.cos(w) * 0.045 },
      spine: { x: 0.03, y: -Math.sin(w) * 0.04, z: 0 },
      chest: { x: 0.05, y: Math.sin(w) * 0.05, z: 0 },
      head: { x: -0.09, y: 0, z: 0 },
      armL: { shoulder: { x: -0.55, y: 0.34, z: 0.34 }, elbow: -0.75 + Math.sin(w) * 0.22, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.55, y: -0.34, z: -0.34 }, elbow: -0.75 - Math.sin(w) * 0.22, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 1.05 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 1.05 },
      tail: tailWave(time, 12, 0.28),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.2, -7.8],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
    });
  }

  if (p === 'centopeia') {
    // CENTOPEIA CORRENDO (Scolopendra em arrancada):
    // - Onda lateral ativa em S propagando cabeça -> cauda por todos os segmentos e pernas acopladas;
    // - Duty factor menor (~48%), frequência dobrada, varredura horizontal ampla e baixa;
    // - Cabeça contra-rotacionada (estabilizada no alvo frontal) enquanto o corpo serpenteia atrás!
    const w = time * 13.6;
    const dutyFactor = 0.48;
    const phaseLag = 1.18;
    const undulationAmp = 0.082;
    const centipede: CentipedeGaitParams = {
      phase: w,
      dutyFactor,
      phaseLag,
      sweepAmp: 0.56,
      liftAmp: 0.24,
      bodyUndulationAmp: undulationAmp,
      rearUpPitch: 0,
      sidePhaseOffset: Math.PI,
    };
    const wave0 = evaluateCentipedeBodyWave(0, 5, w, undulationAmp, phaseLag);
    return makePose({
      rootOffset: [0, -0.022 + Math.abs(Math.sin(w)) * 0.008, 0.03],
      pelvis: ZERO_EULER,
      spine: ZERO_EULER,
      chest: { x: 0.04, y: 0, z: 0 },
      // Estabilização cervical: compensa ~55% da guinada do 1º segmento mantendo foco frontal!
      head: { x: -0.04, y: -wave0.yaw * 0.55, z: -wave0.lateralX * 0.4 },
      armL: { shoulder: { x: -0.42, y: 0.36 + Math.sin(w) * 0.1, z: 0.26 }, elbow: -0.38, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.42, y: -0.36 - Math.sin(w) * 0.1, z: -0.26 }, elbow: -0.38, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 1.05 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 1.05 },
      tail: tailWave(time, 13.6, 0.34),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [Math.sin(w) * 2.0, 0.18, -7.8],
      stepPulseL: centipedeStepPulse(w, dutyFactor),
      stepPulseR: centipedeStepPulse(w + Math.PI, dutyFactor),
      centipede,
    });
  }

  if (p === 'centauro') {
    // CARGA DE CAVALARIA CENTAURO: galope equino veloz com 4 patas fora de fase + escudo/lâmina em carga!
    const w = time * 9.8;
    const sL = Math.sin(w);
    const sR = Math.sin(w - 0.4);
    const bound = Math.max(0, Math.sin(w + 0.4)) * 0.19 - 0.03;
    return makePose({
      rootOffset: [0, bound, 0],
      pelvis: { x: 0.12 + Math.cos(w) * 0.14, y: 0, z: 0 },
      spine: { x: 0.12 - Math.cos(w) * 0.08, y: -0.14, z: 0 },
      chest: { x: 0.12, y: -0.12, z: 0 },
      head: { x: -0.24, y: 0.18, z: 0 },
      armL: { shoulder: { x: -0.78, y: 0.48, z: 0.2 }, elbow: -0.95, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -1.18, y: -0.12, z: -0.18 }, elbow: -0.25, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -sL * 0.84, y: 0, z: 0.04 }, knee: 0.18 + Math.max(0, Math.cos(w)) * 1.0, ankle: -0.35, toes: 0.15, wavePhase: w, waveAmp: 1.05 },
      legR: { hip: { x: -sR * 0.84, y: 0, z: -0.04 }, knee: 0.18 + Math.max(0, Math.cos(w - 0.4)) * 1.0, ankle: -0.35, toes: 0.15, wavePhase: w + Math.PI, waveAmp: 1.05 },
      tail: tailWave(time, 9.8, 0.28, -0.16, 0.1),
      wingL: { x: 0.18, y: 0.38, z: 0.18 },
      wingR: { x: 0.18, y: -0.38, z: -0.18 },
      clothAirflow: [0, 0.45, -9.6],
      airHeight: clamp(bound * 1.4, 0, 1),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w - 0.4 + Math.PI),
    });
  }

  if (p === 'tanque') {
    const rumble = Math.sin(time * 44) * 0.009;
    return makePose({
      rootOffset: [0, rumble, 0.06],
      pelvis: { x: 0.11, y: 0, z: Math.sin(time * 12) * 0.018 },
      spine: { x: 0.06, y: 0, z: 0 },
      chest: { x: 0.05, y: 0, z: 0 },
      head: { x: -0.16, y: 0, z: 0 },
      armL: { shoulder: { x: -0.58, y: 0.18, z: 0.18 }, elbow: -0.72, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.58, y: -0.18, z: -0.18 }, elbow: -0.72, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: 0.06, y: 0, z: 0 }, knee: 0, ankle: rumble * 5, toes: 0, wavePhase: 0, waveAmp: 0 },
      legR: { hip: { x: 0.06, y: 0, z: 0 }, knee: 0, ankle: -rumble * 5, toes: 0, wavePhase: 0, waveAmp: 0 },
      tail: tailWave(time, 5, 0.14, -0.1),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.25, -7.8],
    });
  }

  if (p === 'rodas') {
    const carve = Math.sin(time * 4.4);
    return makePose({
      rootOffset: [carve * 0.12, -0.08, 0],
      pelvis: { x: 0.3, y: -carve * 0.14, z: -carve * 0.24 },
      spine: { x: 0.2, y: carve * 0.12, z: carve * 0.08 },
      chest: { x: 0.16, y: 0, z: 0 },
      head: { x: -0.48, y: 0, z: carve * 0.08 },
      armL: { shoulder: { x: 0.62, y: 0, z: 0.32 }, elbow: -0.25, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: 0.62, y: 0, z: -0.32 }, elbow: -0.25, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -0.34, y: 0, z: 0.1 }, knee: 0.56, ankle: -0.24, toes: 0, wavePhase: 0, waveAmp: 0 },
      legR: { hip: { x: -0.34, y: 0, z: -0.1 }, knee: 0.56, ankle: -0.24, toes: 0, wavePhase: 0, waveAmp: 0 },
      tail: tailWave(time, 6, 0.2, -0.18),
      wingL: { x: 0.2, y: 0.45, z: 0.18 },
      wingR: { x: 0.2, y: -0.45, z: -0.18 },
      clothAirflow: [carve * 2.2, 0.35, -9.8],
    });
  }

  if (p === 'foguete' || p === 'flutuante') {
    // ARRANCADA JATO SUPERSÔNICA: corpo quase horizontal, braços para trás, propulsores no máximo!
    const bank = Math.sin(time * 2.8);
    return makePose({
      rootOffset: [bank * 0.08, 0.42 + Math.sin(time * 5.2) * 0.05, 0],
      pelvis: { x: 0.64, y: -bank * 0.12, z: -bank * 0.26 },
      spine: { x: 0.18, y: 0, z: bank * 0.08 },
      chest: { x: 0.12, y: 0, z: 0 },
      head: { x: -0.74, y: bank * 0.08, z: bank * 0.08 },
      armL: { shoulder: { x: 0.68, y: 0, z: 0.38 }, elbow: -0.12, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.68, y: 0, z: -0.38 }, elbow: -0.12, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: 0.36, y: 0, z: 0.06 }, knee: 0.16, ankle: 0.35, toes: 0.25, wavePhase: time * 4, waveAmp: 0.1 },
      legR: { hip: { x: 0.42, y: 0, z: -0.06 }, knee: 0.22, ankle: 0.35, toes: 0.25, wavePhase: time * 4 + Math.PI, waveAmp: 0.1 },
      tail: tailWave(time, 8, 0.16, -0.22),
      wingL: { x: 0.26, y: 0.58, z: 0.22 },
      wingR: { x: 0.26, y: -0.58, z: -0.22 },
      clothAirflow: [bank * 2.5, 0.5, -12.0],
      thrusterPulse: 1.0,
      airHeight: 0.62,
    });
  }

  if (p === 'tentaculos') {
    // PROPULSÃO A JATO DE POLVO / KRAKEN (Escape Hidrodinâmico):
    // Manto pulsa ritmicamente expelindo jatos; corpo assume postura horizontal de torpedo e TODOS os 8 tentáculos
    // fecham-se aerodinamicamente para trás (-Z) com ondulações fluidas de arrasto da base à ponta!
    const w = time * 6.2;
    const surge = Math.pow(Math.max(0, Math.sin(w)), 1.6); // pulso agudo de ejeção do sifão -> deslize suave
    const bank = Math.sin(w * 0.45);
    const octopus: OctopusGaitParams = {
      mode: 'jet',
      phase: w * 1.4,
      jetStreamline: 1.0,
      mantlePulse: Math.sin(w),
      flare: -0.8,
      lashIntensity: 0,
    };
    return makePose({
      rootOffset: [bank * 0.06, 0.34 + surge * 0.07, surge * 0.12 - 0.04],
      pelvis: { x: 0.56 + surge * 0.1, y: -bank * 0.1, z: -bank * 0.14 },
      spine: { x: 0.14 - surge * 0.06, y: 0, z: bank * 0.05 },
      chest: { x: 0.1, y: 0, z: 0 },
      head: { x: -0.62, y: bank * 0.08, z: bank * 0.05 },
      armL: { shoulder: { x: 0.56 + surge * 0.14, y: 0.08, z: 0.22 }, elbow: -0.16, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: 0.56 + surge * 0.14, y: -0.08, z: -0.22 }, elbow: -0.16, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w * 1.4, waveAmp: 1.0 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w * 1.4 + 0.88, waveAmp: 1.0 },
      tail: tailWave(time, 9.5, 0.25, -0.2),
      wingL: { x: 0.18, y: 0.45, z: 0.14 },
      wingR: { x: 0.18, y: -0.45, z: -0.14 },
      clothAirflow: [bank * 2.0, 0.4, -10.5 - surge * 3.0],
      thrusterPulse: 0.35 + surge * 0.65,
      airHeight: 0.46,
      octopus,
    });
  }

  if (p === 'cobra') {
    // INVESTIDA OFÍDICA (Arrancada rápida de serpente):
    // - Ondas em S rápidas e amplas empurrando para trás rente ao chão (pelvis.x === 0);
    // - Tronco projetado baixo em ataque aerodinâmico, braços recuados, cabeça cravada no alvo e chocalho vibrando!
    const w = time * 10.6;
    const s = Math.sin(w);
    const c = Math.cos(w);
    const waistYaw = c * 0.24;
    const snake: SnakeGaitParams = {
      phase: w,
      waveAmp: 0.96,
      phaseLag: 1.12,
      coilAmount: 0,
      strikePitch: 0,
      rattleBuzz: Math.sin(time * 48) * 0.14,
    };
    return makePose({
      rootOffset: [s * 0.11, 0, 0.06],
      pelvis: { x: 0, y: waistYaw, z: 0 },
      spine: { x: 0.24, y: -waistYaw * 0.48, z: -s * 0.08 },
      chest: { x: 0.16, y: -waistYaw * 0.32, z: s * 0.06 },
      head: { x: -0.36, y: -waistYaw * 0.12, z: s * 0.02 },
      armL: { shoulder: { x: 0.42 + s * 0.12, y: 0.14, z: 0.36 }, elbow: -0.36, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: 0.42 - s * 0.12, y: -0.14, z: -0.36 }, elbow: -0.36, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.96 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.96 },
      tail: tailWave(time, 10.6, 0.44),
      wingL: { x: 0.16, y: 0.36, z: 0.14 },
      wingR: { x: 0.16, y: -0.36, z: -0.14 },
      clothAirflow: [s * 2.4, 0.2, -8.4],
      stepPulseL: stepContactPulse(w),
      snake,
    });
  }

  if (p === 'mola') {
    const w = time * 8.2;
    const sL = Math.sin(w);
    const bounce = Math.abs(Math.sin(w));
    return makePose({
      rootOffset: [sL * 0.04, bounce * 0.36 - 0.06, 0],
      pelvis: { x: 0.22, y: sL * 0.14, z: -sL * 0.07 },
      spine: { x: 0.14, y: -sL * 0.12, z: 0 },
      chest: { x: 0.12, y: -sL * 0.14, z: 0 },
      head: { x: -0.3, y: sL * 0.1, z: 0 },
      armL: { shoulder: { x: -sL * 0.8 - bounce * 0.35, y: 0, z: 0.24 + bounce * 0.2 }, elbow: -0.95, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: sL * 0.8 - bounce * 0.35, y: 0, z: -0.24 - bounce * 0.2 }, elbow: -0.95, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -sL * 0.72, y: 0, z: 0.05 }, knee: (1 - bounce) * 0.95 + 0.12, ankle: -0.2, toes: 0.25, wavePhase: w, waveAmp: 0.4 },
      legR: { hip: { x: sL * 0.72, y: 0, z: -0.05 }, knee: (1 - bounce) * 0.95 + 0.12, ankle: -0.2, toes: 0.25, wavePhase: w + Math.PI, waveAmp: 0.4 },
      tail: tailWave(time, 8.2, 0.26, -0.1),
      wingL: { x: 0.16, y: 0.35 + bounce * 0.2, z: 0.2 },
      wingR: { x: 0.16, y: -0.35 - bounce * 0.2, z: -0.2 },
      clothAirflow: [sL * 1.2, -bounce * 2.0, -7.8],
      airHeight: clamp(bounce * 0.5, 0, 1),
      stepPulseL: stepContactPulse(w + Math.PI * 0.5),
      stepPulseR: stepContactPulse(w + Math.PI * 1.5),
    });
  }

  if (p === 'aquatico') {
    // TORPEDO HIDROJATO: postura quase horizontal de alta velocidade subaquática com propulsão máxima das turbinas!
    const w = time * 9.4;
    const kick = Math.sin(w);
    const roll = Math.sin(w * 0.35);
    return makePose({
      rootOffset: [roll * 0.05, 0.34 + Math.sin(w * 0.5) * 0.035, 0.06],
      pelvis: { x: 1.04, y: roll * 0.08, z: -roll * 0.12 },
      spine: { x: 0.14, y: 0, z: 0 },
      chest: { x: 0.08, y: 0, z: 0 },
      head: { x: -0.96, y: 0, z: 0 },
      armL: { shoulder: { x: 0.62, y: 0.06, z: 0.12 }, elbow: -0.12, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: 0.62, y: -0.06, z: -0.12 }, elbow: -0.12, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: 0.16 + kick * 0.24, y: 0, z: 0.04 }, knee: 0.12 + Math.max(0, -kick) * 0.28, ankle: 0.48, toes: 0.32, wavePhase: w, waveAmp: 0.96 },
      legR: { hip: { x: 0.16 - kick * 0.24, y: 0, z: -0.04 }, knee: 0.12 + Math.max(0, kick) * 0.28, ankle: 0.48, toes: 0.32, wavePhase: w + Math.PI, waveAmp: 0.96 },
      tail: tailWave(time, 9.4, 0.46, -0.18, 0.1),
      wingL: { x: 0.26, y: 0.52, z: 0.08 },
      wingR: { x: 0.26, y: -0.52, z: -0.08 },
      clothAirflow: [roll * 1.4, 0.4, -9.2],
      thrusterPulse: 0.92,
      airHeight: 0.48,
    });
  }

  if (p === 'voo_alado') {
    // MERGULHO AÉREO: arrancada aerodinâmica de alta velocidade com asas anguladas para trás e batimento vigoroso!
    const w = time * 8.2;
    const flap = Math.sin(w);
    const bank = Math.sin(w * 0.4);
    const birdLegs = ctx.locomotion === 'ave_reversa';
    return makePose({
      rootOffset: [bank * 0.08, 0.44 + Math.sin(w - 0.5) * 0.05, 0.05],
      pelvis: { x: 0.78, y: bank * 0.12, z: -bank * 0.22 },
      spine: { x: 0.14, y: 0, z: 0 },
      chest: { x: 0.1 - flap * 0.05, y: 0, z: 0 },
      head: { x: -0.78, y: bank * 0.08, z: -bank * 0.06 },
      armL: { shoulder: { x: 0.54, y: 0.08, z: 0.22 }, elbow: -0.2, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: 0.54, y: -0.08, z: -0.22 }, elbow: -0.2, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: 0.24, y: 0, z: 0.04 }, knee: birdLegs ? -0.28 : 0.26, ankle: 0.42, toes: 0.28, wavePhase: w, waveAmp: 0.18 },
      legR: { hip: { x: 0.18, y: 0, z: -0.04 }, knee: birdLegs ? -0.22 : 0.2, ankle: 0.4, toes: 0.28, wavePhase: w + Math.PI, waveAmp: 0.18 },
      tail: tailWave(time, 8.2, 0.24, -0.22, 0.08),
      wingL: { x: 0.22 + flap * 0.1, y: 0.36 + flap * 0.24, z: 0.22 + flap * 0.34 },
      wingR: { x: 0.22 + flap * 0.1, y: -0.36 - flap * 0.24, z: -0.22 - flap * 0.34 },
      clothAirflow: [bank * 1.6, -0.8, -9.8],
      thrusterPulse: 0.68,
      airHeight: 0.66,
    });
  }

  // HUMANOIDE (corrida atlética bípede)
  const w = time * 8.2;
  const sL = Math.sin(w);
  const cL = Math.cos(w);
  const sR = -sL;
  const cR = -cL;
  const liftL = Math.max(0, cL);
  const liftR = Math.max(0, cR);
  const bob = Math.abs(Math.sin(w)) * 0.11 - 0.03;
  return makePose({
    rootOffset: [sL * 0.032, bob, 0],
    pelvis: { x: 0.16, y: sL * 0.16, z: -sL * 0.06 },
    spine: { x: 0.14, y: -sL * 0.14, z: sL * 0.04 },
    chest: { x: 0.15, y: -sL * 0.22, z: sL * 0.04 },
    head: { x: -0.26, y: sL * 0.12, z: 0 },
    armL: {
      shoulder: { x: sR * 0.82, y: 0, z: 0.14 },
      elbow: -1.05 - Math.max(0, -sR) * 0.35,
      wrist: { x: 0.1, y: 0, z: 0.06 },
      fingers: { thumb: 0.72, index: 0.88, middle: 0.92, ring: 0.95, pinky: 0.98, spread: 0 },
    },
    armR: {
      shoulder: { x: sL * 0.82, y: 0, z: -0.14 },
      elbow: -1.05 - Math.max(0, -sL) * 0.35,
      wrist: { x: 0.1, y: 0, z: -0.06 },
      fingers: { thumb: 0.72, index: 0.88, middle: 0.92, ring: 0.95, pinky: 0.98, spread: 0 },
    },
    legL: { hip: { x: -sL * 0.78, y: 0, z: 0.03 }, knee: 0.14 + liftL * 0.96, ankle: -liftL * 0.45 + Math.max(0, -sL) * 0.35, toes: -Math.max(0, -sL) * 0.62 + liftL * 0.3, wavePhase: w, waveAmp: 0.56 },
    legR: { hip: { x: -sR * 0.78, y: 0, z: -0.03 }, knee: 0.14 + liftR * 0.96, ankle: -liftR * 0.45 + Math.max(0, -sR) * 0.35, toes: -Math.max(0, -sR) * 0.62 + liftR * 0.3, wavePhase: w + Math.PI, waveAmp: 0.56 },
    tail: tailWave(time, 8.2, 0.28, -0.1, 0.1),
    wingL: { x: 0.18, y: 0.42 + Math.sin(w * 2) * 0.12, z: 0.14 },
    wingR: { x: 0.18, y: -0.42 - Math.sin(w * 2) * 0.12, z: -0.14 },
    clothAirflow: [sL * 1.1, 0.35, -7.8],
    airHeight: clamp(bob * 1.4 + 0.06, 0, 1),
    stepPulseL: stepContactPulse(w),
    stepPulseR: stepContactPulse(w + Math.PI),
  });
}

// ---------- 4. PULAR / SALTAR (Adaptado por espécie) ----------
function evalJump(time: number, ctx: RigContext): RigPose {
  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';
  const birdLegs = bird || ctx.locomotion === 'ave_reversa';
  const quad = lp === 'quadrupede';
  const isTank = lp === 'tanque';
  const isSpring = lp === 'mola';
  const isRocket = lp === 'foguete' || lp === 'flutuante';
  const isWingedFlyer = lp === 'voo_alado';
  const isAquatic = lp === 'aquatico';
  const isSpider = lp === 'aranha';
  const isCoil = lp === 'centopeia' || lp === 'cobra';

  if (lp === 'palafita') {
    // SUPER QUIQUE POGOBOL (Salto em palafitas):
    // 0.00..0.24: compressão funda carregando as hastes pneumáticas
    // 0.24..0.72: disparo vertical alto com hastes esticadas retas para baixo como pogobol e braços abertos no ar
    // 0.72..0.85: aterrissagem com impacto amortecido
    // 0.85..1.00: segundo mini-quique elástico de estabilização!
    const cycle = 1.95;
    const p = (time % cycle) / cycle;
    const maxH = 1.22;
    let jumpY = 0;
    let crouch = 0;
    let tuck = 0;
    let airVelY = 0;
    let jumpPulse = 0;
    let landPulse = 0;
    let strideKick = 0;

    if (p < 0.24) {
      const u = Math.pow(Math.sin((p / 0.24) * Math.PI * 0.5), 1.25);
      crouch = u * 1.0;
      jumpY = -u * 0.22;
    } else if (p < 0.72) {
      const u = (p - 0.24) / 0.48;
      if (u < 0.16) jumpPulse = 1 - u / 0.16;
      const arc = Math.pow(Math.sin(u * Math.PI), 0.84);
      jumpY = arc * maxH;
      tuck = Math.sin(u * Math.PI);
      strideKick = Math.sin(u * Math.PI * 2) * 0.16;
      airVelY = Math.cos(u * Math.PI) * 7.8;
    } else if (p < 0.85) {
      const u = (p - 0.72) / 0.13;
      if (u < 0.35) landPulse = 1 - u / 0.35;
      const squash = Math.sin(u * Math.PI);
      crouch = squash * 0.82;
      jumpY = -squash * 0.17;
      airVelY = -3.4 * squash;
    } else {
      // Mini-quique secundário amortecido característico de pogobol!
      const u = (p - 0.85) / 0.15;
      if (u < 0.65) {
        const sub = u / 0.65;
        jumpY = Math.sin(sub * Math.PI) * 0.18;
        tuck = Math.sin(sub * Math.PI) * 0.28;
        airVelY = Math.cos(sub * Math.PI) * 2.2;
      } else {
        const settle = (u - 0.65) / 0.35;
        const squash = Math.sin(settle * Math.PI);
        crouch = squash * 0.28;
        jumpY = -squash * 0.05;
      }
    }

    return makePose({
      rootOffset: [0, jumpY, 0],
      pelvis: { x: crouch * 0.22 - tuck * 0.1, y: 0, z: 0 },
      spine: { x: crouch * 0.18 - tuck * 0.08, y: 0, z: 0 },
      chest: { x: crouch * 0.14 - tuck * 0.05, y: 0, z: 0 },
      head: { x: -crouch * 0.18 + tuck * 0.12, y: 0, z: 0 },
      armL: {
        shoulder: { x: crouch * 0.48 - tuck * 1.05, y: 0.06, z: 0.32 + tuck * 0.56 },
        elbow: -0.34 - crouch * 0.42 - tuck * 0.22,
        wrist: { x: -tuck * 0.12, y: 0, z: 0.1 },
        fingers: { thumb: crouch * 0.6, index: crouch * 0.65, middle: crouch * 0.65, ring: crouch * 0.65, pinky: crouch * 0.65, spread: tuck * 0.25 },
      },
      armR: {
        shoulder: { x: crouch * 0.48 - tuck * 1.05, y: -0.06, z: -0.32 - tuck * 0.56 },
        elbow: -0.34 - crouch * 0.42 - tuck * 0.22,
        wrist: { x: -tuck * 0.12, y: 0, z: -0.1 },
        fingers: { thumb: crouch * 0.6, index: crouch * 0.65, middle: crouch * 0.65, ring: crouch * 0.65, pinky: crouch * 0.65, spread: tuck * 0.25 },
      },
      legL: {
        hip: { x: -crouch * 0.42 - tuck * 0.14 + strideKick, y: 0, z: 0.07 + tuck * 0.06 },
        knee: 0.04 + crouch * 0.54 + tuck * 0.14,
        ankle: -crouch * 0.08 + tuck * 0.06,
        toes: 0,
        wavePhase: time * 8,
        waveAmp: 0.25 + tuck * 0.3,
      },
      legR: {
        hip: { x: -crouch * 0.42 - tuck * 0.14 - strideKick, y: 0, z: -0.07 - tuck * 0.06 },
        knee: 0.04 + crouch * 0.54 + tuck * 0.14,
        ankle: -crouch * 0.08 + tuck * 0.06,
        toes: 0,
        wavePhase: time * 8 + Math.PI,
        waveAmp: 0.25 + tuck * 0.3,
      },
      tail: tailWave(time, 5.5, 0.18, -tuck * 0.22 + crouch * 0.16, 0.06),
      wingL: { x: 0.1, y: 0.28 + tuck * 0.24, z: 0.2 + tuck * 0.34 },
      wingR: { x: 0.1, y: -0.28 - tuck * 0.24, z: -0.2 - tuck * 0.34 },
      clothAirflow: [0, -airVelY, -2.0 - tuck * 3.6],
      airHeight: clamp(Math.max(0, jumpY) / maxH, 0, 1),
      jumpPulse,
      landPulse,
    });
  }

  const cycle = bird ? 1.9 : 1.75;
  const p = (time % cycle) / cycle;
  let jumpY = 0;
  let jumpZ = 0;
  let crouch = 0;
  let tuck = 0;
  let wingFlap = 0;
  let airVelY = 0;
  let jumpPulse = 0;
  let landPulse = 0;
  const maxH = isTank ? 0.38 : isSpring ? 1.32 : isWingedFlyer ? 1.28 : isRocket ? 1.18 : isAquatic ? 1.12 : isCoil ? 0.68 : 0.94;

  if (p < 0.24) {
    // Compressão profunda de antecipação antes da explosão vertical!
    const u = Math.pow(Math.sin((p / 0.24) * Math.PI * 0.5), 1.3);
    crouch = u * 1.12;
    jumpY = -u * (isTank ? 0.12 : 0.26);
    wingFlap = -u * (isWingedFlyer ? 0.72 : 0.52);
  } else if (p < 0.76) {
    const u = (p - 0.24) / 0.52;
    if (u < 0.16) jumpPulse = 1 - u / 0.16;
    // Arco parabólico explosivo (subida rápida, ápice suspenso, queda pesada)
    const arc = Math.pow(Math.sin(u * Math.PI), 0.86);
    jumpY = arc * maxH;
    tuck = Math.sin(u * Math.PI);
    if (quad || isSpider || isCoil) jumpZ = tuck * 0.28;
    airVelY = Math.cos(u * Math.PI) * 7.2;
    wingFlap =
      bird || isWingedFlyer
        ? Math.sin(u * Math.PI * (isWingedFlyer ? 5.0 : 6.5)) * (isWingedFlyer ? 0.92 : 0.8)
        : Math.sin(u * Math.PI * 2.5) * 0.68;
  } else {
    const u = (p - 0.76) / 0.24;
    if (u < 0.25) landPulse = 1 - u / 0.25;
    // Impacto de aterrissagem seco + amortecimento!
    const squash = Math.sin(Math.min(1, u * 1.4) * Math.PI);
    crouch = squash * 1.05;
    jumpY = -squash * (isTank ? 0.11 : 0.22);
    airVelY = -3.0 * squash;
  }

  const spreadF = tuck * 0.26;
  const curlF = crouch * 0.7 - tuck * 0.18;
  const armShoulderL = bird
    ? { x: 0.12, y: -0.1, z: 0.45 + wingFlap * 0.85 }
    : quad
      ? { x: -tuck * 0.68 + crouch * 0.22, y: 0, z: 0.06 }
      : { x: crouch * 0.55 - tuck * 1.15, y: 0, z: 0.18 + tuck * 0.48 };
  const armShoulderR = bird
    ? { x: 0.12, y: 0.1, z: -0.45 - wingFlap * 0.85 }
    : quad
      ? { x: -tuck * 0.68 + crouch * 0.22, y: 0, z: -0.06 }
      : { x: crouch * 0.55 - tuck * 1.15, y: 0, z: -0.18 - tuck * 0.48 };

  return makePose({
    rootOffset: [0, jumpY, jumpZ],
    pelvis: { x: isCoil ? -tuck * 0.35 + crouch * 0.25 : crouch * 0.3 - tuck * 0.15, y: 0, z: 0 },
    spine: { x: isCoil ? -tuck * 0.28 : crouch * 0.24 - tuck * 0.1, y: 0, z: 0 },
    chest: { x: crouch * 0.18 - tuck * 0.06, y: 0, z: 0 },
    head: { x: -crouch * 0.25 + tuck * 0.14, y: 0, z: 0 },
    armL: {
      shoulder: armShoulderL,
      elbow: bird ? -0.22 + wingFlap * 0.25 : quad ? -0.12 - crouch * 0.42 - tuck * 0.62 : -0.35 - crouch * 0.55 - tuck * 0.35,
      wrist: quad ? { x: tuck * 0.58 + crouch * 0.14, y: 0, z: 0 } : { x: -tuck * 0.2, y: 0, z: 0.1 },
      fingers: quad ? CLAW_FINGERS : { thumb: curlF, index: curlF, middle: curlF, ring: curlF, pinky: curlF, spread: spreadF },
    },
    armR: {
      shoulder: armShoulderR,
      elbow: bird ? -0.22 + wingFlap * 0.25 : quad ? -0.12 - crouch * 0.42 - tuck * 0.62 : -0.35 - crouch * 0.55 - tuck * 0.35,
      wrist: quad ? { x: tuck * 0.58 + crouch * 0.14, y: 0, z: 0 } : { x: -tuck * 0.2, y: 0, z: -0.1 },
      fingers: quad ? CLAW_FINGERS : { thumb: curlF, index: curlF, middle: curlF, ring: curlF, pinky: curlF, spread: spreadF },
    },
    legL: {
      hip: { x: quad ? tuck * 0.68 - crouch * 0.4 : -crouch * 0.65 - tuck * 0.52, y: 0, z: 0.08 + tuck * 0.08 },
      knee: (birdLegs ? -1 : 1) * (crouch * 1.15 + tuck * (quad ? 0.35 : 0.95)),
      ankle: -crouch * 0.45 + tuck * 0.42,
      toes: -crouch * 0.25 + tuck * 0.48,
      wavePhase: time * 8,
      waveAmp: isSpider ? 0.2 + tuck * 0.85 : 0.25 + tuck * 0.45,
    },
    legR: {
      hip: { x: quad ? tuck * 0.68 - crouch * 0.4 : -crouch * 0.65 - tuck * 0.42, y: 0, z: -0.08 - tuck * 0.08 },
      knee: (birdLegs ? -1 : 1) * (crouch * 1.15 + tuck * (quad ? 0.35 : 0.8)),
      ankle: -crouch * 0.45 + tuck * 0.38,
      toes: -crouch * 0.25 + tuck * 0.44,
      wavePhase: time * 8 + 1.5,
      waveAmp: isSpider ? 0.2 + tuck * 0.85 : 0.25 + tuck * 0.45,
    },
    ...(lp === 'centopeia'
      ? {
          centipede: {
            phase: time * 9.5,
            dutyFactor: 0.55,
            phaseLag: 1.12,
            sweepAmp: 0.22 + tuck * 0.26,
            liftAmp: 0.14 + tuck * 0.24,
            bodyUndulationAmp: 0.02 + tuck * 0.03,
            rearUpPitch: tuck * 0.42 - crouch * 0.14,
            sidePhaseOffset: Math.PI,
          },
        }
      : {}),
    ...(lp === 'cobra'
      ? {
          snake: {
            phase: time * 7.4,
            waveAmp: 0.2 + (1 - tuck) * 0.52,
            phaseLag: 1.02,
            coilAmount: clamp(crouch * 1.15 - tuck * 0.9, 0, 1.2),
            strikePitch: -tuck * 0.28 + crouch * 0.14,
            rattleBuzz: Math.sin(time * 44) * (0.08 + tuck * 0.1),
          },
        }
      : {}),
    ...(lp === 'tentaculos'
      ? {
          octopus: {
            mode: 'surge' as const,
            phase: time * 7.2,
            jetStreamline: tuck * 0.8,
            mantlePulse: tuck - crouch,
            // Abre guarda-chuva na preparação/descida (+1) e fecha aerodinamicamente na subida (-0.9)!
            flare: p < 0.24 ? crouch * 0.95 : p < 0.52 ? -tuck * 0.92 : p < 0.76 ? (1 - tuck) * 0.95 : crouch * 0.8,
            lashIntensity: 0,
          },
        }
      : {}),
    tail: [
      { x: -tuck * 0.28 + crouch * 0.2, y: 0, z: 0 },
      { x: -tuck * 0.22 + crouch * 0.16, y: Math.sin(time * 5) * 0.12, z: 0 },
      { x: -tuck * 0.18 + crouch * 0.12, y: Math.sin(time * 5 - 0.6) * 0.15, z: 0 },
      { x: -tuck * 0.15, y: Math.sin(time * 5 - 1.2) * 0.18, z: 0 },
      { x: -tuck * 0.12, y: Math.sin(time * 5 - 1.8) * 0.2, z: 0 },
    ],
    wingL: { x: 0.12, y: Math.max(0.08, 0.34 + wingFlap * 0.26), z: 0.24 + wingFlap * 0.45 },
    wingR: { x: 0.12, y: Math.min(-0.08, -0.34 - wingFlap * 0.26), z: -0.24 - wingFlap * 0.45 },
    clothAirflow: [0, -airVelY, -2.2 - tuck * 3.8],
    thrusterPulse: isRocket || isAquatic || isWingedFlyer || lp === 'tentaculos' ? clamp(tuck * 1.3 + crouch * 0.3, 0, 1) : 0,
    airHeight: clamp(jumpY / Math.max(0.3, maxH), 0, 1),
    jumpPulse,
    landPulse,
  });
}

// ---------- 5. COMBATE (Coreografado por arma real equipada e espécie!) ----------
function armStrikePose(
  kind: MeleeWeaponKind,
  swing: number,
  otherSwing: number,
  time: number,
  sideSign: 1 | -1,
): ArmPose {
  if (kind === 'serra') {
    // Serra elétrica: vibração de motor alta RPM + ergue diagonalmente e rasga para baixo!
    const jitter = Math.sin(time * 58) * (0.03 + swing * 0.055);
    return {
      shoulder: { x: -0.95 - swing * 1.25 + jitter, y: -sideSign * (0.22 + swing * 0.48), z: sideSign * (0.28 + swing * 0.32) },
      elbow: -0.45 + swing * 0.38,
      wrist: { x: swing * 0.35 + jitter, y: 0, z: -sideSign * 0.18 },
      fingers: CLENCHED_FINGERS,
    };
  }
  if (kind === 'martelo') {
    // Martelo pesado: elevação máxima acima da cabeça -> esmagamento descendente!
    const raise = swing < 0.5 ? swing * 2 : 0;
    const smash = swing >= 0.5 ? (swing - 0.5) * 2 : 0;
    return {
      shoulder: { x: -0.8 - raise * 1.85 + smash * 1.55, y: -sideSign * 0.12, z: sideSign * (0.18 + raise * 0.22) },
      elbow: -0.85 + smash * 0.65,
      wrist: { x: smash * 0.45, y: 0, z: 0 },
      fingers: CLENCHED_FINGERS,
    };
  }
  if (kind === 'broca') {
    // Broca: recua junto ao quadril e estoca reto à frente com rotação contínua do punho!
    return {
      shoulder: { x: -0.55 - swing * 1.05, y: -sideSign * 0.08, z: sideSign * 0.14 },
      elbow: -1.15 + swing * 1.05,
      wrist: { x: 0.1, y: (time * 24) % (Math.PI * 2), z: Math.sin(time * 42) * 0.06 },
      fingers: CLENCHED_FINGERS,
    };
  }
  if (kind === 'lamina') {
    // Lâmina / Espada: corte diagonal amplo de esgrima cruzando a linha central!
    return {
      shoulder: { x: -0.75 - swing * 1.35 + otherSwing * 0.25, y: -sideSign * (-0.35 + swing * 0.95), z: sideSign * (0.35 - swing * 0.2) },
      elbow: -0.8 + swing * 0.68,
      wrist: { x: 0.25 + swing * 0.4, y: 0, z: -sideSign * (0.18 + swing * 0.25) },
      fingers: CLENCHED_FINGERS,
    };
  }
  if (kind === 'escudo') {
    // Escudo: guarda firme cruzada na frente do peito + encontrão tático!
    return {
      shoulder: { x: -1.02 - swing * 0.36, y: sideSign * (0.62 - swing * 0.22), z: sideSign * 0.16 },
      elbow: -1.18 + swing * 0.35,
      wrist: { x: 0, y: sideSign * 0.2, z: 0 },
      fingers: CLENCHED_FINGERS,
    };
  }
  if (kind === 'pinca' || kind === 'pedipalpo') {
    // Pinça / Pedipalpo: abre largo e fecha num estalo rápido à frente!
    return {
      shoulder: { x: -0.82 - swing * 0.72, y: sideSign * (0.45 - swing * 0.78), z: sideSign * (0.42 - swing * 0.28) },
      elbow: -0.72 + swing * 0.45,
      wrist: { x: swing * 0.28, y: 0, z: -sideSign * swing * 0.25 },
      fingers: CLAW_FINGERS,
    };
  }
  if (kind === 'asa') {
    // Asa-braço: golpe furioso de asas batendo para frente!
    const flap = Math.sin(time * 16);
    return {
      shoulder: { x: -0.35 - swing * 0.55, y: -sideSign * swing * 0.4, z: sideSign * (0.42 + flap * 0.62) },
      elbow: -0.25 + flap * 0.25,
      wrist: ZERO_EULER,
      fingers: RELAXED_FINGERS,
    };
  }
  if (kind === 'pata') {
    // Pata feral de quadrúpede: patada curva com flexão natural de cotovelo (< 0) e garras estendidas!
    return {
      shoulder: { x: -0.34 - swing * 0.92, y: -sideSign * swing * 0.28, z: sideSign * (0.08 + swing * 0.2) },
      elbow: -0.48 + swing * 0.36,
      wrist: { x: 0.22 - swing * 0.14, y: 0, z: 0 },
      fingers: CLAW_FINGERS,
    };
  }
  if (kind === 'garra') {
    return {
      shoulder: { x: -0.82 - swing * 1.15 + otherSwing * 0.25, y: -sideSign * (-0.2 + swing * 0.65), z: sideSign * (0.28 + swing * 0.22) },
      elbow: -1.05 + swing * 0.85,
      wrist: { x: swing * 0.38, y: 0, z: -sideSign * 0.14 },
      fingers: CLAW_FINGERS,
    };
  }
  // Punho clássico (jab / cruzado / gancho)
  return {
    shoulder: { x: -0.82 - swing * 1.08 + otherSwing * 0.3, y: -sideSign * swing * 0.42, z: sideSign * (0.22 + swing * 0.18) },
    elbow: -1.18 + swing * 0.96,
    wrist: { x: swing * 0.28, y: 0, z: -sideSign * 0.12 },
    fingers: CLENCHED_FINGERS,
  };
}

function evalCombat(time: number, ctx: RigContext): RigPose {
  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';
  const birdLegs = bird || ctx.locomotion === 'ave_reversa';

  // Primata (Macaco): batida no peito + esmagamento duplo feroz com braços longos!
  if (lp === 'macaco' && ctx.meleeLeft === 'punho' && ctx.meleeRight === 'punho') {
    const p = (time % 2.1) / 2.1;
    const chestBeat = p < 0.36 ? Math.sin((p / 0.36) * Math.PI * 3) : 0;
    const raise = p >= 0.36 && p < 0.62 ? Math.sin(((p - 0.36) / 0.26) * Math.PI * 0.5) : 0;
    const slam = p >= 0.62 && p < 0.88 ? Math.sin(((p - 0.62) / 0.26) * Math.PI) : 0;
    const strikePulse = slam > 0.72 ? (slam - 0.72) / 0.28 : 0;
    return makePose({
      rootOffset: [0, -0.08 + raise * 0.12 - slam * 0.12, slam * 0.18],
      pelvis: { x: 0.22 - raise * 0.18 + slam * 0.32, y: 0, z: 0 },
      spine: { x: 0.14 - raise * 0.22 + slam * 0.26, y: 0, z: 0 },
      chest: { x: 0.12 - raise * 0.18 + slam * 0.24, y: 0, z: 0 },
      head: { x: -0.28 + raise * 0.15, y: 0, z: 0 },
      armL: {
        shoulder: { x: -0.85 - raise * 1.45 + slam * 1.15 - Math.max(0, chestBeat) * 0.3, y: Math.abs(chestBeat) * 0.55, z: 0.28 + raise * 0.3 },
        elbow: -1.1 + slam * 0.85 - Math.abs(chestBeat) * 0.45,
        wrist: ZERO_EULER,
        fingers: CLENCHED_FINGERS,
      },
      armR: {
        shoulder: { x: -0.85 - raise * 1.45 + slam * 1.15 - Math.max(0, -chestBeat) * 0.3, y: -Math.abs(chestBeat) * 0.55, z: -0.28 - raise * 0.3 },
        elbow: -1.1 + slam * 0.85 - Math.abs(chestBeat) * 0.45,
        wrist: ZERO_EULER,
        fingers: CLENCHED_FINGERS,
      },
      legL: { hip: { x: -0.34, y: 0.18, z: 0.16 }, knee: 0.55 + slam * 0.3, ankle: -0.2, toes: 0.15, wavePhase: time * 5, waveAmp: 0.2 },
      legR: { hip: { x: -0.34, y: -0.18, z: -0.16 }, knee: 0.55 + slam * 0.3, ankle: -0.2, toes: 0.15, wavePhase: time * 5 + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 7, 0.4, 0.32),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.4, -3.5 - strikePulse * 4],
      strikePulse,
      strikeSource: 'both',
    });
  }

  // Galinha / Ave: ataque de asas batendo + bicada rápida + pulo com espora!
  if (bird && ctx.meleeLeft === 'asa' && ctx.meleeRight === 'asa') {
    const p = (time % 1.65) / 1.65;
    const peck = Math.max(0, Math.sin(p * Math.PI * 4));
    const hop = p > 0.55 && p < 0.88 ? Math.sin(((p - 0.55) / 0.33) * Math.PI) : 0;
    const flap = Math.sin(time * 22);
    const strikePulse = peck > 0.82 ? (peck - 0.82) / 0.18 : 0;
    return makePose({
      rootOffset: [0, hop * 0.28, peck * 0.14],
      pelvis: { x: 0.24 + peck * 0.16, y: 0, z: 0 },
      spine: { x: 0.16 + peck * 0.18, y: 0, z: 0 },
      chest: { x: 0.14 + peck * 0.24, y: 0, z: 0 },
      head: { x: -0.22 + peck * 0.62, y: 0, z: 0 },
      armL: armStrikePose('asa', peck, 0, time, 1),
      armR: armStrikePose('asa', peck, 0, time, -1),
      legL: { hip: { x: -0.18 - hop * 0.65, y: 0.08, z: 0.08 }, knee: -(0.35 + hop * 0.45), ankle: 0.2, toes: -0.35 * hop, wavePhase: time * 8, waveAmp: 0.2 },
      legR: { hip: { x: -0.18 - hop * 0.45, y: -0.08, z: -0.08 }, knee: -(0.35 + hop * 0.35), ankle: 0.2, toes: -0.35 * hop, wavePhase: time * 8 + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 10, 0.2, 0.28 + flap * 0.1),
      wingL: { x: 0.15, y: Math.max(0.08, 0.38 + flap * 0.26), z: 0.28 + flap * 0.35 },
      wingR: { x: 0.15, y: Math.min(-0.08, -0.38 - flap * 0.26), z: -0.28 - flap * 0.35 },
      clothAirflow: [0, 0.3, -4.5],
      strikePulse,
      strikeSource: 'head',
      headStrikePulse: strikePulse,
      airHeight: hop * 0.35,
    });
  }

  // Aranha / Centopeia: ergue parte dianteira e desfere bote duplo de pedipalpos/pinças!
  if (lp === 'aranha' || lp === 'centopeia') {
    const p = (time % 1.8) / 1.8;
    const rear = p < 0.38 ? Math.sin((p / 0.38) * Math.PI * 0.5) : p < 0.72 ? Math.cos(((p - 0.38) / 0.34) * Math.PI * 0.5) : 0;
    const snap = p >= 0.44 && p < 0.78 ? Math.sin(((p - 0.44) / 0.34) * Math.PI) : 0;
    const strikePulse = snap > 0.72 ? (snap - 0.72) / 0.28 : 0;
    return makePose({
      rootOffset: [0, rear * 0.08, snap * 0.22],
      pelvis: { x: -rear * 0.24 + snap * 0.14, y: 0, z: 0 },
      spine: { x: -rear * 0.22 + snap * 0.16, y: Math.sin(time * 8) * 0.12, z: 0 },
      chest: { x: -rear * 0.18 + snap * 0.2, y: -Math.sin(time * 8) * 0.1, z: 0 },
      head: { x: rear * 0.2 + snap * 0.15, y: 0, z: 0 },
      armL: armStrikePose(ctx.meleeLeft, snap, 0, time, 1),
      armR: armStrikePose(ctx.meleeRight, snap, 0, time, -1),
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 11, waveAmp: 0.42 + rear * 0.4 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 11 + Math.PI, waveAmp: 0.42 + rear * 0.4 },
      tail: tailWave(time, 9, 0.36),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.2, -3.5 - strikePulse * 4],
      strikePulse,
      strikeSource: 'both',
      ...(lp === 'centopeia'
        ? {
            centipede: {
              phase: time * 10.5,
              dutyFactor: 0.62,
              phaseLag: 1.1,
              sweepAmp: 0.24 + rear * 0.18,
              liftAmp: 0.12 + rear * 0.14,
              bodyUndulationAmp: 0.028 + snap * 0.02,
              rearUpPitch: rear * 0.48 - snap * 0.16,
              sidePhaseOffset: Math.PI,
            },
          }
        : {}),
    });
  }

  // Combo geral orientado pelas armas equipadas com curva de IMPACTO REAL (antecipação -> snap explosivo -> micro hit-stop -> retorno)!
  const heavyWeapon = ctx.meleeLeft === 'martelo' || ctx.meleeRight === 'martelo';
  const cycle = heavyWeapon ? 2.25 : 1.95;
  const p = (time % cycle) / cycle;

  // Se um braço é escudo ou bazooka (não-melee principal), prioriza golpes com o braço de arma melee!
  const leftIsPrimaryMelee = ctx.meleeLeft !== 'escudo' && ctx.leftArmMode !== 'bazooka';
  const rightIsPrimaryMelee = ctx.meleeRight !== 'escudo' && ctx.rightArmMode !== 'bazooka';

  const rightSwing = rightIsPrimaryMelee
    ? (p < 0.48 ? impactStrikeCurve(p / 0.48) : 0)
    : (p >= 0.64 && p < 0.9 ? impactStrikeCurve((p - 0.64) / 0.26) * 0.6 : 0);
  const leftSwing = leftIsPrimaryMelee
    ? (p >= 0.46 && p < 0.94 ? impactStrikeCurve((p - 0.46) / 0.48) : 0)
    : (p < 0.48 ? impactStrikeCurve(p / 0.48) * 0.38 : 0);

  const twist = (rightSwing - leftSwing) * 0.62;
  const lunge = Math.max(0, rightSwing, leftSwing) * 0.22 + Math.min(0, rightSwing, leftSwing) * 0.12;
  const rPulse = rightSwing > 0.78 ? clamp((rightSwing - 0.78) / 0.22, 0, 1) : 0;
  const lPulse = leftSwing > 0.78 ? clamp((leftSwing - 0.78) / 0.22, 0, 1) : 0;
  const strikePulse = Math.max(rPulse, lPulse);
  const strikeSource: StrikeSource = rPulse >= lPulse ? 'right' : 'left';
  const isQuad = lp === 'quadrupede';
  const hitShake = strikePulse * Math.sin(time * 95) * 0.014;

  return makePose({
    rootOffset: [hitShake, lp === 'cobra' ? 0 : -0.08 - strikePulse * (heavyWeapon ? 0.09 : 0.04) + Math.sin(time * 5) * 0.015, lunge],
    pelvis: { x: lp === 'cobra' ? 0 : (isQuad ? -0.08 : 0.14) + strikePulse * (heavyWeapon ? 0.24 : 0.1), y: lp === 'cobra' ? twist * 0.2 : -0.16 + twist * 0.46, z: hitShake * 1.6 },
    spine: { x: 0.12 + strikePulse * (heavyWeapon ? 0.26 : 0.12), y: twist * 0.76, z: -twist * 0.14 },
    chest: { x: 0.1 + strikePulse * (heavyWeapon ? 0.22 : 0.1), y: twist * 0.96, z: -twist * 0.16 },
    head: { x: -0.14 + strikePulse * 0.06, y: -twist * 0.88 + 0.1, z: 0 },
    armR: armStrikePose(ctx.meleeRight, rightSwing, leftSwing, time, -1),
    armL: armStrikePose(ctx.meleeLeft, leftSwing, rightSwing, time, 1),
    legL: {
      hip: { x: isQuad ? -0.18 - lunge * 0.24 : -0.34 - lunge * 0.55, y: isQuad ? 0.04 : 0.14, z: isQuad ? 0.06 : 0.12 },
      knee: (birdLegs ? -1 : 1) * ((isQuad ? 0.24 : 0.46) + strikePulse * 0.14),
      ankle: -0.16,
      toes: -0.12,
      wavePhase: time * 6,
      waveAmp: 0.32,
    },
    ...(lp === 'cobra'
      ? {
          snake: {
            phase: time * 5.2,
            waveAmp: 0.38 + strikePulse * 0.28,
            phaseLag: 1.0,
            coilAmount: 0.72 - lunge * 1.8,
            strikePitch: 0,
            rattleBuzz: Math.sin(time * 48) * (0.08 + strikePulse * 0.14),
          },
        }
      : {}),
    ...(lp === 'tentaculos'
      ? {
          octopus: {
            mode: 'lash' as const,
            phase: time * 7.8,
            jetStreamline: 0,
            mantlePulse: strikePulse,
            flare: 0.2,
            lashIntensity: 0.85 + strikePulse * 0.35,
          },
        }
      : {}),
    legR: {
      hip: { x: isQuad ? 0.12 + lunge * 0.22 : 0.26 + lunge * 0.5, y: isQuad ? -0.04 : -0.18, z: isQuad ? -0.06 : -0.12 },
      knee: (birdLegs ? -1 : 1) * ((isQuad ? 0.2 : 0.36) + strikePulse * 0.12),
      ankle: -0.22,
      toes: -0.22,
      wavePhase: time * 6 + Math.PI,
      waveAmp: 0.32,
    },
    tail: tailWave(time, 6.2, 0.38 + strikePulse * 0.42, 0.08),
    wingL: { x: 0.1, y: 0.34 + Math.max(0, rightSwing) * 0.26, z: 0.24 },
    wingR: { x: 0.1, y: -0.34 - Math.max(0, leftSwing) * 0.26, z: -0.24 },
    clothAirflow: [-twist * 10.5, 0.5, -3.8 - strikePulse * 5.8],
    strikePulse,
    strikeSource,
  });
}

// ---------- 6. DISPARO (Apenas das armas de fogo que o robô REALMENTE possui!) ----------
function evalFire(time: number, ctx: RigContext): RigPose {
  // Segurança: se por algum motivo avaliado sem arma de fogo, executa combate específico!
  if (!ctx.hasAnyFirearm) {
    return evalCombat(time, ctx);
  }

  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';
  const birdLegs = bird || ctx.locomotion === 'ave_reversa';
  const isQuad = lp === 'quadrupede';
  const hasL = ctx.rangedLeft !== 'none';
  const hasR = ctx.rangedRight !== 'none';
  const hasDorsal = ctx.hasDorsalCannon;

  const cycleL = ctx.rangedLeft === 'rajada' ? 0.24 : ctx.rangedLeft === 'bazooka' || ctx.rangedLeft === 'canhao' ? 0.92 : 0.68;
  const cycleR = ctx.rangedRight === 'rajada' ? 0.24 : ctx.rangedRight === 'bazooka' || ctx.rangedRight === 'canhao' ? 0.92 : 0.68;
  const cycleD = 0.85;

  const pR = (time % cycleR) / cycleR;
  const pL = ((time + (hasR ? cycleL * 0.5 : 0)) % cycleL) / cycleL;
  const pD = ((time + 0.18) % cycleD) / cycleD;

  // Recuo instantâneo seco (sobe em 0.04 do ciclo, amortece pesadamente!) para real sensação de impacto balístico
  const recoilCurve = (p: number): number => {
    if (p >= 0.34) return 0;
    if (p < 0.05) return p / 0.05;
    return Math.pow(1 - (p - 0.05) / 0.29, 2.0);
  };
  const recoilR = hasR ? recoilCurve(pR) : 0;
  const recoilL = hasL ? recoilCurve(pL) : 0;
  const recoilD = hasDorsal ? recoilCurve(pD) : 0;

  const firePulseR = hasR && pR < 0.18 ? 1 - pR / 0.18 : 0;
  const firePulseL = hasL && pL < 0.18 ? 1 - pL / 0.18 : 0;
  const firePulseDorsal = hasDorsal && pD < 0.18 ? 1 - pD / 0.18 : 0;

  const heavyKick =
    ctx.rangedLeft === 'bazooka' ||
    ctx.rangedRight === 'bazooka' ||
    ctx.rangedLeft === 'canhao' ||
    ctx.rangedRight === 'canhao' ||
    hasDorsal
      ? 1.35
      : 1.0;
  const totalRecoil = Math.max(recoilR, recoilL, recoilD) * heavyKick;
  const grip: FingerPose = { thumb: 0.78, index: 0.55 + clamp(totalRecoil, 0, 1) * 0.45, middle: 0.95, ring: 1.0, pinky: 1.02, spread: 0 };

  // Braço SEM arma de fogo mantém postura específica da arma branca/escudo/pata equipada!
  const offhandGuard = (mode: ArmMode, sideSign: 1 | -1): ArmPose => {
    if (isQuad) {
      return {
        shoulder: { x: -0.1, y: sideSign * 0.04, z: sideSign * 0.06 },
        elbow: -0.1,
        wrist: { x: 0.14, y: 0, z: 0 },
        fingers: CLAW_FINGERS,
      };
    }
    if (mode === 'escudo') {
      // Levanta o escudo à frente protegendo o tronco enquanto o outro braço dispara!
      return {
        shoulder: { x: -1.04, y: sideSign * 0.56, z: sideSign * 0.16 },
        elbow: -1.16,
        wrist: { x: 0, y: sideSign * 0.2, z: 0 },
        fingers: CLENCHED_FINGERS,
      };
    }
    if (mode === 'serra' || mode === 'broca' || mode === 'lamina') {
      return {
        shoulder: { x: -0.62, y: sideSign * 0.18, z: sideSign * 0.28 },
        elbow: -0.64,
        wrist: { x: 0.14, y: 0, z: 0 },
        fingers: CLENCHED_FINGERS,
      };
    }
    if (mode === 'martelo') {
      return {
        shoulder: { x: -0.32, y: sideSign * 0.12, z: sideSign * 0.34 },
        elbow: -0.52,
        wrist: ZERO_EULER,
        fingers: CLENCHED_FINGERS,
      };
    }
    if (mode === 'pinca') {
      return {
        shoulder: { x: -0.58, y: sideSign * 0.22, z: sideSign * 0.32 },
        elbow: -0.72,
        wrist: ZERO_EULER,
        fingers: CLAW_FINGERS,
      };
    }
    return {
      shoulder: { x: -0.42, y: sideSign * 0.12, z: sideSign * 0.22 },
      elbow: -0.78,
      wrist: ZERO_EULER,
      fingers: CLENCHED_FINGERS,
    };
  };

  const armR: ArmPose = hasR
    ? {
        shoulder: { x: -1.42 - recoilR * 0.32 * heavyKick, y: 0.05, z: -0.1 },
        elbow: -0.14 - recoilR * 0.28 * heavyKick,
        wrist: { x: -recoilR * 0.2, y: 0, z: 0 },
        fingers: grip,
      }
    : offhandGuard(ctx.rightArmMode, -1);

  const armL: ArmPose = hasL
    ? {
        shoulder: { x: -1.36 - recoilL * 0.32 * heavyKick, y: -0.05, z: 0.1 },
        elbow: -0.18 - recoilL * 0.28 * heavyKick,
        wrist: { x: -recoilL * 0.2, y: 0, z: 0 },
        fingers: grip,
      }
    : offhandGuard(ctx.leftArmMode, 1);

  return makePose({
    rootOffset: [0, -0.06 - recoilD * 0.045, -totalRecoil * 0.11],
    pelvis: { x: 0.08 - totalRecoil * 0.1, y: hasL && !hasR ? -0.16 : hasR && !hasL ? 0.16 : 0.04, z: 0 },
    spine: { x: 0.06 - totalRecoil * 0.12, y: (recoilL - recoilR) * 0.14, z: 0 },
    chest: { x: -0.04 - totalRecoil * 0.15, y: (recoilL - recoilR) * 0.18, z: 0 },
    head: { x: 0.06 + totalRecoil * 0.08, y: hasL && !hasR ? 0.14 : hasR && !hasL ? -0.14 : -0.04, z: 0 },
    armR,
    armL,
    legL: { hip: { x: -0.24, y: 0.12, z: 0.1 }, knee: (birdLegs ? -1 : 1) * 0.34, ankle: -0.1, toes: -0.06, wavePhase: time * 2.5, waveAmp: 0.12 },
    legR: { hip: { x: 0.22, y: -0.14, z: -0.1 }, knee: (birdLegs ? -1 : 1) * 0.28, ankle: -0.18, toes: -0.14, wavePhase: time * 2.5 + Math.PI, waveAmp: 0.12 },
    tail: tailWave(time, 2.6, 0.14, -0.08 - totalRecoil * 0.12),
    wingL: { x: 0.06, y: 0.28 + totalRecoil * 0.18, z: 0.18 },
    wingR: { x: 0.06, y: -0.28 - totalRecoil * 0.18, z: -0.18 },
    clothAirflow: [(recoilR - recoilL) * 1.8, 0.25, -4.6 - totalRecoil * 6.8],
    firePulseL,
    firePulseR,
    firePulseDorsal,
  });
}

// ---------- 7. ATAQUE DE CAUDA (Escorpião por cima da cabeça / Lâmina / Clava / Chicote!) ----------
function evalTailAttack(time: number, ctx: RigContext): RigPose {
  const kind = ctx.tailAttackKind;
  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';
  const birdLegs = bird || ctx.locomotion === 'ave_reversa';

  if (kind === 'escorpiao') {
    // ATAQUE DE FERRÃO DE ESCORPIÃO:
    // Fase 1 (0..0.38): agacha e arqueia as 5 vértebras bem alto sobre as costas
    // Fase 2 (0.38..0.60): ESTOCADA RELÂMPAGO por cima da cabeça para frente (+Z)!
    // Fase 3 (0.60..1.0): retrai em guarda venenosa!
    const p = (time % 1.75) / 1.75;
    const raw = impactStrikeCurve(p);
    const coil = raw < 0 ? Math.min(1, -raw * 3.1) : 0;
    const strike = Math.max(0, raw);
    const tailStrikePulse = strike > 0.76 ? clamp((strike - 0.76) / 0.24, 0, 1) : 0;

    return makePose({
      rootOffset: [0, -0.09 - coil * 0.06, strike * 0.22],
      pelvis: { x: 0.16 + strike * 0.22, y: 0, z: 0 },
      spine: { x: 0.12 + strike * 0.18, y: 0, z: 0 },
      chest: { x: 0.1 + strike * 0.15, y: 0, z: 0 },
      head: { x: -0.26 - strike * 0.14, y: 0, z: 0 },
      armL: { shoulder: { x: -0.58, y: 0.24, z: 0.34 }, elbow: -0.82, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.58, y: -0.24, z: -0.34 }, elbow: -0.82, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: { x: -0.38, y: 0.15, z: 0.14 }, knee: (birdLegs ? -1 : 1) * 0.56, ankle: -0.18, toes: -0.1, wavePhase: time * 4, waveAmp: 0.2 },
      legR: { hip: { x: 0.24, y: -0.15, z: -0.14 }, knee: (birdLegs ? -1 : 1) * 0.42, ankle: -0.22, toes: -0.15, wavePhase: time * 4 + Math.PI, waveAmp: 0.2 },
      // A cauda de escorpião ampliada já se ergue BEM acima da cabeça;
      // no preparo recua tensionando o arco alto atrás do dorso, e na estocada chicoteia POR CIMA do crânio projetando o ferrão à frente!
      tail: [
        { x: -coil * 0.22 + strike * 0.24, y: 0, z: 0 },
        { x: -coil * 0.18 + strike * 0.24, y: 0, z: 0 },
        { x: -coil * 0.1 + strike * 0.22, y: 0, z: 0 },
        { x: -coil * 0.04 + strike * 0.2, y: 0, z: 0 },
        { x: coil * 0.06 + strike * 0.28, y: 0, z: 0 },
      ],
      wingL: { x: 0.1, y: 0.35 + strike * 0.22, z: 0.26 },
      wingR: { x: 0.1, y: -0.35 - strike * 0.22, z: -0.26 },
      clothAirflow: [0, 0.5, -3.5 - strike * 7.2],
      strikePulse: tailStrikePulse,
      strikeSource: 'tail',
      tailStrikePulse,
    });
  }

  // LÂMINA / CLAVA / CHICOTE: giro corporal explosivo com chicotada das 5 vértebras da cauda!
  const p = (time % 1.8) / 1.8;
  const raw = impactStrikeCurve(p);
  const whip = Math.max(0, raw);
  const yawSweep = raw * 1.85;
  const tailStrikePulse = whip > 0.76 ? clamp((whip - 0.76) / 0.24, 0, 1) : 0;
  const pitchSmash = kind === 'clava' ? whip * 0.34 : 0;

  return makePose({
    rootOffset: [0, -0.08 + whip * 0.07, whip * 0.16],
    pelvis: { x: 0.12, y: yawSweep * 0.68, z: -whip * 0.12 },
    spine: { x: 0.1, y: yawSweep * 0.38, z: 0 },
    chest: { x: 0.08, y: -yawSweep * 0.28, z: 0 },
    head: { x: -0.14, y: -yawSweep * 0.48, z: 0 },
    armL: { shoulder: { x: -0.52, y: 0.18, z: 0.35 + whip * 0.28 }, elbow: -0.65, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    armR: { shoulder: { x: -0.52, y: -0.18, z: -0.35 - whip * 0.28 }, elbow: -0.65, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    legL: { hip: { x: -0.28, y: 0.18, z: 0.14 }, knee: (birdLegs ? -1 : 1) * 0.44, ankle: -0.16, toes: -0.1, wavePhase: time * 7, waveAmp: 0.35 },
    legR: { hip: { x: 0.26, y: -0.18, z: -0.14 }, knee: (birdLegs ? -1 : 1) * 0.36, ankle: -0.2, toes: -0.12, wavePhase: time * 7 + Math.PI, waveAmp: 0.35 },
    tail: [
      { x: 0.14 + pitchSmash, y: yawSweep * 0.52, z: 0 },
      { x: 0.12 + pitchSmash, y: yawSweep * 0.66, z: 0 },
      { x: 0.08 + pitchSmash, y: yawSweep * 0.78, z: 0 },
      { x: 0.04 + pitchSmash, y: yawSweep * 0.88, z: 0 },
      { x: pitchSmash, y: yawSweep * 0.98, z: 0 },
    ],
    wingL: { x: 0.1, y: 0.32, z: 0.26 },
    wingR: { x: 0.1, y: -0.32, z: -0.26 },
    clothAirflow: [-yawSweep * 7.2, 0.3, -4.5],
    strikePulse: tailStrikePulse,
    strikeSource: 'tail',
    tailStrikePulse,
  });
}

// ---------- 8. VOO / PAIRAR (Condicionado a tipo de asa: inseto, élitro, membrana, penas, jato, foguete ou flutuante!) ----------
function evalFlight(time: number, ctx: RigContext): RigPose {
  const wt = ctx.wingType;
  const isInsect = wt === 'inseto' || wt === 'elitro';
  const isJetWings = wt === 'jato';
  const isMembrane = wt === 'membrana';
  const isJet = ctx.flightMode === 'foguete' || ctx.flightMode === 'flutuante' || isJetWings || ctx.backPodType === 'propulsor';
  const hasWingArms = ctx.leftArmMode === 'asa' || ctx.rightArmMode === 'asa';

  const flapFreq = isInsect ? 28 : isMembrane ? 5.2 : hasWingArms ? 8.5 : 6.4;
  const flap = Math.sin(time * flapFreq);
  const hover =
    0.66 +
    Math.sin(time * (isInsect ? 4.4 : 3.1)) * (isInsect ? 0.05 : 0.11) -
    (isJet || isInsect ? 0 : flap * (isMembrane ? 0.08 : 0.05));
  const bank = Math.sin(time * (isJetWings ? 2.4 : 1.8)) * (isJetWings ? 0.24 : 0.16);

  const birdLegs = ctx.locomotionProfile === 'ave' || ctx.locomotion === 'ave_reversa';

  // Convenção Three.js: wingL (+X) varre para TRÁS (-Z) com y > 0; wingR (-X) varre para TRÁS (-Z) com y < 0!
  const wingL: EulerPose = isJetWings
    ? { x: 0.05, y: 0.56, z: 0.06 - bank * 0.15 }
    : isInsect
      ? { x: 0.16, y: 0.28 + flap * 0.2, z: 0.28 + flap * 0.48 }
      : isMembrane
        ? { x: 0.14, y: 0.36 + flap * 0.28, z: 0.24 + flap * 0.62 }
        : { x: 0.12, y: 0.34 + flap * 0.24, z: 0.22 + flap * 0.54 };

  const wingR: EulerPose = isJetWings
    ? { x: 0.05, y: -0.56, z: -0.06 - bank * 0.15 }
    : isInsect
      ? { x: 0.16, y: -0.28 - flap * 0.2, z: -0.28 - flap * 0.48 }
      : isMembrane
        ? { x: 0.14, y: -0.36 - flap * 0.28, z: -0.24 - flap * 0.62 }
        : { x: 0.12, y: -0.34 - flap * 0.24, z: -0.22 - flap * 0.54 };

  return makePose({
    rootOffset: [Math.sin(time * (isJetWings ? 2.4 : 1.8)) * (isJetWings ? 0.14 : 0.1), hover, 0],
    pelvis: { x: isJetWings ? 0.44 : isJet ? 0.32 : isInsect ? 0.16 : 0.22, y: -bank * 0.4, z: -bank },
    spine: { x: isJetWings ? 0.16 : 0.1, y: 0, z: bank * 0.35 },
    chest: { x: isJetWings ? 0.12 : 0.08, y: 0, z: 0 },
    head: { x: isJetWings ? -0.48 : -0.34, y: Math.sin(time * 1.5) * 0.22, z: bank * 0.3 },
    armL: hasWingArms
      ? { shoulder: { x: 0.08, y: -0.1, z: 0.52 + flap * 0.72 }, elbow: -0.18 + flap * 0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS }
      : { shoulder: { x: isJetWings ? 0.42 : 0.28, y: 0, z: 0.36 + Math.sin(time * 3.1) * 0.08 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
    armR: hasWingArms
      ? { shoulder: { x: 0.08, y: 0.1, z: -0.52 - flap * 0.72 }, elbow: -0.18 + flap * 0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS }
      : { shoulder: { x: isJetWings ? 0.42 : 0.28, y: 0, z: -0.36 - Math.sin(time * 3.1) * 0.08 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
    legL: { hip: { x: isJetWings ? 0.36 : 0.22, y: 0, z: 0.08 }, knee: birdLegs ? -0.45 : 0.35, ankle: 0.32, toes: 0.22, wavePhase: time * 4, waveAmp: 0.18 },
    legR: { hip: { x: isJetWings ? 0.42 : 0.32, y: 0, z: -0.08 }, knee: birdLegs ? -0.52 : 0.48, ankle: 0.36, toes: 0.24, wavePhase: time * 4 + Math.PI, waveAmp: 0.18 },
    tail: tailWave(time, isJetWings ? 6.5 : 4.5, isJetWings ? 0.14 : 0.24, -0.14),
    wingL,
    wingR,
    clothAirflow: [bank * 3.6, -1.8, isJetWings ? -9.5 : -6.5],
    thrusterPulse: isJet ? 1.0 : 0,
    airHeight: 0.84,
  });
}

// ---------- 9. INVESTIDA DE CABEÇA (Bicada / Mordida / Investida de Chifre / Golpe de Tromba / Pulso de Visor) ----------
function evalHeadAttack(time: number, ctx: RigContext): RigPose {
  const kind = ctx.headAttackKind;
  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';
  const birdLegs = bird || ctx.locomotion === 'ave_reversa';

  if (kind === 'bicada') {
    // 3 bicadas ultrarrápidas com pescoço e asas em equilíbrio!
    const p = (time % 1.35) / 1.35;
    const peck = Math.pow(Math.max(0, Math.sin(p * Math.PI * 3)), 1.6);
    const pulse = peck > 0.78 ? (peck - 0.78) / 0.22 : 0;
    return makePose({
      rootOffset: [0, -peck * 0.04, peck * 0.16],
      pelvis: { x: 0.2 + peck * 0.22, y: 0, z: 0 },
      spine: { x: 0.14 + peck * 0.24, y: 0, z: 0 },
      chest: { x: 0.12 + peck * 0.26, y: 0, z: 0 },
      head: { x: -0.15 + peck * 0.65, y: 0, z: 0 },
      armL: { shoulder: { x: 0.28, y: -0.15, z: 0.42 + peck * 0.48 }, elbow: -0.3, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      armR: { shoulder: { x: 0.28, y: 0.15, z: -0.42 - peck * 0.48 }, elbow: -0.3, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
      legL: { hip: { x: -0.22, y: 0.08, z: 0.08 }, knee: birdLegs ? -0.35 : 0.35, ankle: 0.15, toes: 0.1, wavePhase: time * 6, waveAmp: 0.2 },
      legR: { hip: { x: 0.18, y: -0.08, z: -0.08 }, knee: birdLegs ? -0.28 : 0.28, ankle: 0.1, toes: 0.1, wavePhase: time * 6 + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 8, 0.14, 0.24 + peck * 0.15),
      wingL: { x: 0.12, y: 0.32 + peck * 0.22, z: 0.24 + peck * 0.22 },
      wingR: { x: 0.12, y: -0.32 - peck * 0.22, z: -0.24 - peck * 0.22 },
      clothAirflow: [0, 0.2, -4.0 - peck * 3.5],
      strikePulse: pulse,
      strikeSource: 'head',
      headStrikePulse: pulse,
    });
  }

  if (kind === 'trombada') {
    // Golpe de Tromba: ergue a cabeça alto preparando e chicoteia para baixo e para o lado com força brutal!
    const p = (time % 1.7) / 1.7;
    const raw = impactStrikeCurve(p);
    const lift = raw < 0 ? Math.min(1, -raw * 3.0) : 0;
    const slam = Math.max(0, raw);
    const sweep = Math.sin(p * Math.PI * 2) * 0.34;
    const pulse = slam > 0.76 ? clamp((slam - 0.76) / 0.24, 0, 1) : 0;
    return makePose({
      rootOffset: [0, lift * 0.05 - slam * 0.07, -lift * 0.08 + slam * 0.22],
      pelvis: { x: -lift * 0.16 + slam * 0.22, y: sweep * 0.3, z: 0 },
      spine: { x: -lift * 0.18 + slam * 0.26, y: sweep * 0.35, z: 0 },
      chest: { x: -lift * 0.16 + slam * 0.24, y: sweep * 0.45, z: 0 },
      head: { x: -lift * 0.56 + slam * 0.62, y: sweep * 0.68, z: sweep * 0.32 },
      armL: { shoulder: { x: -0.22 + slam * 0.38, y: 0.16, z: 0.38 }, elbow: -0.58, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: -0.22 + slam * 0.38, y: -0.16, z: -0.38 }, elbow: -0.58, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -0.32, y: 0.12, z: 0.12 }, knee: (birdLegs ? -1 : 1) * 0.48, ankle: -0.15, toes: -0.08, wavePhase: time * 5, waveAmp: 0.24 },
      legR: { hip: { x: 0.26, y: -0.12, z: -0.12 }, knee: (birdLegs ? -1 : 1) * 0.4, ankle: -0.18, toes: -0.1, wavePhase: time * 5 + Math.PI, waveAmp: 0.24 },
      tail: tailWave(time, 6.2, 0.22, -0.08),
      wingL: { x: 0.1, y: 0.34 + slam * 0.2, z: 0.28 },
      wingR: { x: 0.1, y: -0.34 - slam * 0.2, z: -0.28 },
      clothAirflow: [sweep * 4.5, 0.3, -4.2 - slam * 6.2],
      strikePulse: pulse,
      strikeSource: 'head',
      headStrikePulse: pulse,
    });
  }

  if (kind === 'feixe_visor') {
    // Pulso de Visor Óptico: trava o corpo em mira, carrega o visor e dispara rajada de energia com recuo!
    const p = (time % 1.85) / 1.85;
    const charge = p < 0.42 ? smoothstep(0, 0.42, p) : 0;
    const beam = p >= 0.42 && p < 0.78 ? Math.sin(((p - 0.42) / 0.36) * Math.PI) : 0;
    const pulse = beam > 0.35 ? clamp((beam - 0.35) / 0.65, 0, 1) : 0;
    const jitter = beam > 0.2 ? Math.sin(time * 48) * 0.025 * beam : 0;
    return makePose({
      rootOffset: [0, -0.05 - beam * 0.03, -beam * 0.12],
      pelvis: { x: 0.1 - beam * 0.12, y: 0, z: 0 },
      spine: { x: 0.08 + charge * 0.1 - beam * 0.16, y: 0, z: 0 },
      chest: { x: 0.06 + charge * 0.08 - beam * 0.18, y: 0, z: 0 },
      head: { x: -0.06 + charge * 0.06 - beam * 0.14 + jitter, y: jitter * 0.7, z: 0 },
      armL: { shoulder: { x: 0.22 - beam * 0.25, y: 0.14, z: 0.42 + beam * 0.22 }, elbow: -0.62, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      armR: { shoulder: { x: 0.22 - beam * 0.25, y: -0.14, z: -0.42 - beam * 0.22 }, elbow: -0.62, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
      legL: { hip: { x: -0.3, y: 0.14, z: 0.14 }, knee: (birdLegs ? -1 : 1) * 0.46, ankle: -0.14, toes: -0.08, wavePhase: time * 3, waveAmp: 0.14 },
      legR: { hip: { x: 0.26, y: -0.14, z: -0.14 }, knee: (birdLegs ? -1 : 1) * 0.38, ankle: -0.18, toes: -0.1, wavePhase: time * 3 + Math.PI, waveAmp: 0.14 },
      tail: tailWave(time, 4.0, 0.16, -0.1 - beam * 0.14),
      wingL: { x: 0.12, y: 0.32 + beam * 0.24, z: 0.26 + beam * 0.24 },
      wingR: { x: 0.12, y: -0.32 - beam * 0.24, z: -0.26 - beam * 0.24 },
      clothAirflow: [0, 0.35, -3.5 - beam * 8.5],
      strikePulse: pulse,
      strikeSource: 'head',
      headStrikePulse: pulse,
      firePulseDorsal: pulse,
    });
  }

  // Mordida Feral / Investida de Chifre: recua -> dispara aríete frontal com impacto!
  const p = (time % 1.8) / 1.8;
  const wind = p < 0.35 ? smoothstep(0, 0.35, p) : 0;
  const rush = p >= 0.35 && p < 0.72 ? Math.sin(((p - 0.35) / 0.37) * Math.PI) : 0;
  const pulse = rush > 0.76 ? (rush - 0.76) / 0.24 : 0;
  const hornLower = kind === 'investida_chifre' ? 0.38 : 0.12;

  return makePose({
    rootOffset: [0, -0.06 - rush * 0.04, -wind * 0.12 + rush * 0.3],
    pelvis: { x: 0.16 + rush * 0.22 - wind * 0.12, y: 0, z: 0 },
    spine: { x: 0.14 + rush * 0.24 - wind * 0.1, y: 0, z: 0 },
    chest: { x: 0.16 + rush * 0.26, y: 0, z: 0 },
    head: { x: hornLower + rush * 0.25 - wind * 0.24, y: 0, z: 0 },
    armL: { shoulder: { x: 0.35 + rush * 0.35, y: 0, z: 0.28 }, elbow: -0.6, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    armR: { shoulder: { x: 0.35 + rush * 0.35, y: 0, z: -0.28 }, elbow: -0.6, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    legL: { hip: { x: -0.35 - rush * 0.3, y: 0.1, z: 0.1 }, knee: (birdLegs ? -1 : 1) * 0.5, ankle: -0.18, toes: -0.14, wavePhase: time * 9, waveAmp: 0.45 },
    legR: { hip: { x: 0.32 + rush * 0.3, y: -0.1, z: -0.1 }, knee: (birdLegs ? -1 : 1) * 0.4, ankle: -0.24, toes: -0.18, wavePhase: time * 9 + Math.PI, waveAmp: 0.45 },
    tail: tailWave(time, 7, 0.24, -0.12),
    wingL: { x: 0.16, y: 0.45, z: 0.2 },
    wingR: { x: 0.16, y: -0.45, z: -0.2 },
    clothAirflow: [0, 0.4, -4.5 - rush * 7.5],
    strikePulse: pulse,
    strikeSource: 'head',
    headStrikePulse: pulse,
  });
}

// ---------- 10. GUARDA BLINDADA (Escudo ou Tanque) ----------
function evalDefense(time: number, ctx: RigContext): RigPose {
  const breath = Math.sin(time * 2.4);
  const brace = Math.sin(time * 1.2) > 0.7 ? 0.08 : 0;
  const shieldL = ctx.meleeLeft === 'escudo';
  const shieldR = ctx.meleeRight === 'escudo';
  const birdLegs = ctx.locomotionProfile === 'ave' || ctx.locomotion === 'ave_reversa';

  return makePose({
    rootOffset: [0, -0.11 - brace * 0.03, -brace * 0.06],
    pelvis: { x: 0.14, y: shieldL && !shieldR ? 0.28 : shieldR && !shieldL ? -0.28 : 0, z: 0 },
    spine: { x: 0.12 + breath * 0.02, y: shieldL && !shieldR ? 0.18 : shieldR && !shieldL ? -0.18 : 0, z: 0 },
    chest: { x: 0.12, y: 0, z: 0 },
    head: { x: -0.16, y: shieldL && !shieldR ? -0.32 : shieldR && !shieldL ? 0.32 : 0, z: 0 },
    armL: shieldL
      ? { shoulder: { x: -1.16, y: 0.72, z: 0.14 }, elbow: -1.28, wrist: { x: 0, y: 0.25, z: 0 }, fingers: CLENCHED_FINGERS }
      : { shoulder: { x: -0.78, y: 0.32, z: 0.18 }, elbow: -1.12, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    armR: shieldR
      ? { shoulder: { x: -1.16, y: -0.72, z: -0.14 }, elbow: -1.28, wrist: { x: 0, y: -0.25, z: 0 }, fingers: CLENCHED_FINGERS }
      : { shoulder: { x: -0.78, y: -0.32, z: -0.18 }, elbow: -1.12, wrist: ZERO_EULER, fingers: CLENCHED_FINGERS },
    legL: { hip: { x: -0.38, y: 0.16, z: 0.14 }, knee: (birdLegs ? -1 : 1) * 0.56, ankle: -0.18, toes: -0.06, wavePhase: time * 2, waveAmp: 0.1 },
    legR: { hip: { x: 0.26, y: -0.16, z: -0.14 }, knee: (birdLegs ? -1 : 1) * 0.44, ankle: -0.22, toes: -0.08, wavePhase: time * 2 + Math.PI, waveAmp: 0.1 },
    tail: tailWave(time, 2.0, 0.12, 0.1),
    wingL: { x: 0.18, y: 0.32, z: 0.08 },
    wingR: { x: 0.18, y: -0.32, z: -0.08 },
    clothAirflow: [0, 0, -1.2],
  });
}

function evaluateRawPose(animId: AnimationId, time: number, ctx: RigContext): RigPose {
  switch (animId) {
    case 'parado':
      return evalIdle(time, ctx);
    case 'caminhar':
      return evalWalk(time, ctx);
    case 'correr':
      return evalRun(time, ctx);
    case 'pular':
      return evalJump(time, ctx);
    case 'combate':
      return evalCombat(time, ctx);
    case 'disparar':
      return evalFire(time, ctx);
    case 'ataque_cauda':
      return evalTailAttack(time, ctx);
    case 'voo':
      return evalFlight(time, ctx);
    case 'investida':
      return evalHeadAttack(time, ctx);
    case 'defesa':
      return evalDefense(time, ctx);
  }
}

export interface ArmRigBones {
  readonly root: THREE.Bone;
  readonly shoulder: THREE.Bone;
  readonly forearm: THREE.Bone;
  readonly hand: THREE.Bone;
  readonly thumb: THREE.Bone;
  readonly index: THREE.Bone;
  readonly middle: THREE.Bone;
  readonly ring: THREE.Bone;
  readonly pinky: THREE.Bone;
  readonly skeleton: THREE.Skeleton;
  readonly sideSign: 1 | -1;
  readonly armMode: ArmMode;
}

export interface LegRigBones {
  readonly root: THREE.Bone;
  readonly hip: THREE.Bone;
  readonly shin: THREE.Bone;
  readonly foot: THREE.Bone;
  readonly toes: THREE.Bone;
  /** Ossos irmãos independentes para aranha (4/lado), centopeia (N=3..7/lado) e centauro (2 cadeias)! */
  readonly multiLegs?: readonly THREE.Bone[];
  /** Cadeias hidrostáticas de 3 ossos (prox -> mid -> tip) para cada um dos 4 tentáculos do lado (24 segmentos nos 8 tentáculos!). */
  readonly tentacleChains?: readonly (readonly [THREE.Bone, THREE.Bone, THREE.Bone])[];
  /** Posições locais de repouso de cada osso em multiLegs (evita deriva ao acoplar onda S). */
  readonly multiLegBasePos?: readonly Vec3[];
  /** Cadeia vertebral sequencial de 8 ossos para cauda_cobra (ondulação horizontal pura no plano XZ). */
  readonly snakeChain?: readonly THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  readonly locomotion: LegLocomotion;
  readonly sideSign: 1 | -1;
}

export interface TailRigBones {
  readonly root: THREE.Bone;
  readonly chain: readonly [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  readonly skeleton: THREE.Skeleton;
  readonly baseRootPos?: Vec3 | undefined;
}

export interface RigSocketSyncMetadata {
  readonly restChestInv: THREE.Matrix4;
  readonly restDorsalInv: THREE.Matrix4;
  readonly restCaudalInv: THREE.Matrix4;
  readonly torsoScale: Vec3;
  readonly legScaleL?: Vec3 | undefined;
  readonly legScaleR?: Vec3 | undefined;
  readonly legHolderL?: THREE.Group | undefined;
  readonly legHolderR?: THREE.Group | undefined;
  readonly restSegmentsInv?: readonly THREE.Matrix4[] | undefined;
  readonly restLegRootPelvisL?: readonly THREE.Vector3[] | undefined;
  readonly restLegRootPelvisR?: readonly THREE.Vector3[] | undefined;
}

export interface WingRigBones {
  readonly root: THREE.Bone;
  readonly wingL: THREE.Bone;
  readonly wingR: THREE.Bone;
  readonly skeleton: THREE.Skeleton;
}

export interface TorsoSocketHints {
  /** Posição local da base cervical (junta do pescoço/cabeça) em espaço não-escalado do torso. */
  readonly cervical?: Vec3 | undefined;
  /** Posição local da ancoragem dorsal (costas / mochila / canhão / asas) em espaço não-escalado do torso. */
  readonly dorsal?: Vec3 | undefined;
  /** Posição local da ancoragem sacral/caudal (raiz da cauda) em espaço não-escalado do torso. */
  readonly caudal?: Vec3 | undefined;
}

export interface TorsoRigBones {
  readonly root: THREE.Bone;
  readonly pelvis: THREE.Bone;
  readonly spine: THREE.Bone;
  readonly chest: THREE.Bone;
  /** Osso-socket cinemático dedicado na coluna cervical (filho de `chest`), ancora pescoço e cabeça. */
  readonly cervicalSocket: THREE.Bone;
  /** Osso-socket cinemático dedicado na espinha dorsal (filho de `spine` em zoomórficos ou `chest` em humanoides), ancora dorso/asas. */
  readonly dorsalSocket: THREE.Bone;
  /** Osso-socket cinemático dedicado no sacro/cauda (filho de `pelvis` / último segmento), ancora cauda/rabo. */
  readonly caudalSocket: THREE.Bone;
  /** Ossos por segmento para centopeia (seg_0 frente .. seg_{N-1} traseira), sincronizados com as pernas! */
  readonly segments?: readonly THREE.Bone[];
  readonly segmentBaseZ?: readonly number[];
  readonly skeleton: THREE.Skeleton;
}

export interface RigCollisionDimensions {
  readonly torsoRadius: number;
  readonly torsoWidth?: number | undefined;
  readonly torsoDepth?: number | undefined;
  readonly headRadius: number;
  readonly headHeight: number;
  readonly headSnoutOffset?: number | undefined;
  readonly armRadiusL: number;
  readonly armRadiusR: number;
  readonly weaponReachL: number;
  readonly weaponReachR: number;
  readonly legRadius: number;
  readonly wingSpan: number;
  readonly hasBackPod: boolean;
  readonly backPodRadius: number;
  readonly hasTail: boolean;
}

export interface CharacterRig {
  readonly root: THREE.Group;
  readonly pelvisAnchor: THREE.Group;
  readonly chestAnchor: THREE.Group;
  readonly dorsalAnchor?: THREE.Group | undefined;
  readonly caudalAnchor?: THREE.Group | undefined;
  readonly headAnchor: THREE.Group;
  readonly backPodAnchor?: THREE.Object3D | undefined;
  readonly acessorioAnchor?: THREE.Object3D | undefined;
  readonly acessorioKind?: 'pod' | 'wings' | 'tail' | 'none' | undefined;
  readonly dimensions?: RigCollisionDimensions | undefined;
  readonly torso: TorsoRigBones;
  readonly armL?: ArmRigBones;
  readonly armR?: ArmRigBones;
  readonly legL?: LegRigBones;
  readonly legR?: LegRigBones;
  readonly tail?: TailRigBones;
  readonly wings?: WingRigBones;
  readonly boneCount: number;
  readonly fingerBoneCount: number;
  readonly tailBoneCount: number;
  readonly pawBoneCount: number;
  readonly helperGroup: THREE.Group;
  readonly context: RigContext;
  readonly availableAnimations: readonly AnimationOption[];
  readonly basePelvisPos: THREE.Vector3;
  readonly baseChestPos?: THREE.Vector3;
  readonly baseDorsalPos?: THREE.Vector3 | undefined;
  readonly baseCaudalPos?: THREE.Vector3 | undefined;
  readonly baseHeadRelChest: THREE.Vector3;
  readonly socketSync?: RigSocketSyncMetadata | undefined;
  readonly muzzleLocalL: THREE.Vector3;
  readonly muzzleLocalR: THREE.Vector3;
  readonly muzzleBoneL?: THREE.Bone;
  readonly muzzleBoneR?: THREE.Bone;
  readonly dorsalMuzzleLocal: THREE.Vector3;
}

/** Constrói uma BufferGeometry com atributos skinIndex e skinWeight a partir de MeshData. */
export function buildSkinnedGeometry(mesh: MeshData, weights: SkinWeightsResult): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(weights.skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights.skinWeights, 4));
  geo.computeBoundingSphere();
  return geo;
}

/** Cria a cadeia de ossos do tronco com sockets cinemáticos dedicados na cervical, espinha dorsal e sacro/cauda. */
export function createTorsoBones(
  bodyPlan: BodyPlan,
  segmentCount = 5,
  socketHints?: TorsoSocketHints,
): TorsoRigBones {
  if (bodyPlan === 'centopeia') {
    const segs = clamp(Math.round(segmentCount), 3, 7);
    const rootBone = new THREE.Bone();
    rootBone.name = 'centopeia_root';
    rootBone.position.set(0, 0, 0);

    const segments: THREE.Bone[] = [];
    const segmentBaseZ: number[] = [];
    for (let i = 0; i < segs; i += 1) {
      const z = centipedeSegmentZ(i, segs);
      const sb = new THREE.Bone();
      sb.name = `centopeia_seg${i}`;
      sb.position.set(0, 0.125, z);
      rootBone.add(sb);
      segments.push(sb);
      segmentBaseZ.push(z);
    }
    const chest = segments[0]!;
    const spine = segments[Math.floor((segs - 1) / 2)]!;
    const pelvis = segments[segs - 1]!;

    const cervicalSocket = new THREE.Bone();
    cervicalSocket.name = 'socket_cervical';
    if (socketHints?.cervical) {
      cervicalSocket.position.set(
        socketHints.cervical[0] - chest.position.x,
        socketHints.cervical[1] - chest.position.y,
        socketHints.cervical[2] - chest.position.z,
      );
    } else {
      cervicalSocket.position.set(0, 0.08, 0.14);
    }
    chest.add(cervicalSocket);

    const dorsalSocket = new THREE.Bone();
    dorsalSocket.name = 'socket_dorsal';
    if (socketHints?.dorsal) {
      dorsalSocket.position.set(
        socketHints.dorsal[0] - spine.position.x,
        socketHints.dorsal[1] - spine.position.y,
        socketHints.dorsal[2] - spine.position.z,
      );
    } else {
      dorsalSocket.position.set(0, 0.12, 0);
    }
    spine.add(dorsalSocket);

    const caudalSocket = new THREE.Bone();
    caudalSocket.name = 'socket_caudal';
    if (socketHints?.caudal) {
      caudalSocket.position.set(
        socketHints.caudal[0] - pelvis.position.x,
        socketHints.caudal[1] - pelvis.position.y,
        socketHints.caudal[2] - pelvis.position.z,
      );
    } else {
      caudalSocket.position.set(0, 0.01, -0.14);
    }
    pelvis.add(caudalSocket);

    // Anexa os 3 ossos-socket APÓS os segmentos skinnados para preservar 100% dos índices de skinning do tronco!
    const skeleton = new THREE.Skeleton([rootBone, ...segments, cervicalSocket, dorsalSocket, caudalSocket]);
    return {
      root: rootBone,
      pelvis,
      spine,
      chest,
      cervicalSocket,
      dorsalSocket,
      caudalSocket,
      segments,
      segmentBaseZ,
      skeleton,
    };
  }

  const horizontal = bodyPlan === 'quadrupede' || bodyPlan === 'aranha';
  const pelvis = new THREE.Bone();
  pelvis.name = 'pelvis';
  const spine = new THREE.Bone();
  spine.name = 'spine';
  const chest = new THREE.Bone();
  chest.name = 'chest';

  if (horizontal) {
    pelvis.position.set(0, 0.14, -0.14);
    spine.position.set(0, 0.02, 0.14);
    chest.position.set(0, 0.03, 0.18);
  } else {
    pelvis.position.set(0, 0.06, 0);
    spine.position.set(0, 0.1, 0);
    chest.position.set(0, 0.14, 0);
  }
  pelvis.add(spine);
  spine.add(chest);

  const pelvisRest: Vec3 = [pelvis.position.x, pelvis.position.y, pelvis.position.z];
  const spineRest: Vec3 = [
    pelvisRest[0] + spine.position.x,
    pelvisRest[1] + spine.position.y,
    pelvisRest[2] + spine.position.z,
  ];
  const chestRest: Vec3 = [
    spineRest[0] + chest.position.x,
    spineRest[1] + chest.position.y,
    spineRest[2] + chest.position.z,
  ];

  // Socket cervical dedicado (filho de chest): ancora pescoço e cabeça sem salto flutuante
  const cervicalSocket = new THREE.Bone();
  cervicalSocket.name = 'socket_cervical';
  if (socketHints?.cervical) {
    cervicalSocket.position.set(
      socketHints.cervical[0] - chestRest[0],
      socketHints.cervical[1] - chestRest[1],
      socketHints.cervical[2] - chestRest[2],
    );
  } else {
    cervicalSocket.position.set(0, horizontal ? 0.08 : 0.14, horizontal ? 0.12 : 0);
  }
  chest.add(cervicalSocket);

  // Socket dorsal dedicado (filho de spine em zoomórficos horizontais, ou chest em planos verticais)
  const dorsalSocket = new THREE.Bone();
  dorsalSocket.name = 'socket_dorsal';
  const dorsalParent = horizontal ? spine : chest;
  const dorsalParentRest = horizontal ? spineRest : chestRest;
  if (socketHints?.dorsal) {
    dorsalSocket.position.set(
      socketHints.dorsal[0] - dorsalParentRest[0],
      socketHints.dorsal[1] - dorsalParentRest[1],
      socketHints.dorsal[2] - dorsalParentRest[2],
    );
  } else {
    dorsalSocket.position.set(0, horizontal ? 0.14 : 0.02, horizontal ? -0.02 : -0.14);
  }
  dorsalParent.add(dorsalSocket);

  // Socket sacral/caudal dedicado (filho de pelvis): ancora cauda/rabo diretamente na base da espinha
  const caudalSocket = new THREE.Bone();
  caudalSocket.name = 'socket_caudal';
  if (socketHints?.caudal) {
    caudalSocket.position.set(
      socketHints.caudal[0] - pelvisRest[0],
      socketHints.caudal[1] - pelvisRest[1],
      socketHints.caudal[2] - pelvisRest[2],
    );
  } else {
    caudalSocket.position.set(0, horizontal ? 0.02 : -0.01, horizontal ? -0.16 : -0.14);
  }
  pelvis.add(caudalSocket);

  // Anexa os 3 ossos-socket APÓS pelvis/spine/chest para preservar 100% dos índices de skinning (0, 1, 2)!
  const skeleton = new THREE.Skeleton([pelvis, spine, chest, cervicalSocket, dorsalSocket, caudalSocket]);
  return {
    root: pelvis,
    pelvis,
    spine,
    chest,
    cervicalSocket,
    dorsalSocket,
    caudalSocket,
    skeleton,
  };
}

/** Cria a cadeia completa do braço com 8 ossos (ombro -> cotovelo -> pulso -> 5 dedos individuais!). */
export function createArmBones(side: 'esquerda' | 'direita', armMode: ArmMode): ArmRigBones {
  const sideSign: 1 | -1 = side === 'esquerda' ? 1 : -1;
  const suffix = side === 'esquerda' ? 'L' : 'R';
  const axisX = sideSign * 0.04;

  const shoulder = new THREE.Bone();
  shoulder.name = `shoulder_${suffix}`;
  shoulder.position.set(0, 0, 0);

  const forearm = new THREE.Bone();
  forearm.name = `forearm_${suffix}`;

  const hand = new THREE.Bone();
  hand.name = `hand_${suffix}`;

  if (armMode === 'asa') {
    forearm.position.set(sideSign * 0.19, -0.055, -0.055);
    hand.position.set(sideSign * 0.17, -0.155, -0.08);
  } else if (armMode === 'pata') {
    forearm.position.set(sideSign * 0.045, -0.31, -0.045);
    hand.position.set(0, -0.32, 0.06);
  } else {
    forearm.position.set(axisX, -0.325, 0.004);
    hand.position.set(0, -0.26, 0.01);
  }

  const thumb = new THREE.Bone();
  thumb.name = `thumb_${suffix}`;
  thumb.position.set(-sideSign * 0.01, -0.05, 0.052);

  const index = new THREE.Bone();
  index.name = `index_${suffix}`;
  if (armMode === 'pata') {
    index.position.set(0, -0.085, 0.06);
  } else {
    index.position.set(sideSign * 0.006, -0.095, 0.036);
  }

  const middle = new THREE.Bone();
  middle.name = `middle_${suffix}`;
  middle.position.set(sideSign * 0.006, -0.095, 0.012);

  const ring = new THREE.Bone();
  ring.name = `ring_${suffix}`;
  ring.position.set(sideSign * 0.006, -0.095, -0.012);

  const pinky = new THREE.Bone();
  pinky.name = `pinky_${suffix}`;
  pinky.position.set(sideSign * 0.006, -0.095, -0.036);

  shoulder.add(forearm);
  forearm.add(hand);
  hand.add(thumb, index, middle, ring, pinky);

  const skeleton = new THREE.Skeleton([shoulder, forearm, hand, thumb, index, middle, ring, pinky]);
  return { root: shoulder, shoulder, forearm, hand, thumb, index, middle, ring, pinky, skeleton, sideSign, armMode };
}

/** Cria a cadeia de ossos da perna/pata — usa ossos IRMÃOS independentes para aranha, centopeia (1 por segmento!), tentáculos e centauro! */
export function createLegBones(
  side: 'esquerda' | 'direita',
  locomotion: LegLocomotion,
  bounds: LegPositionsBounds,
  segmentCount = 5,
): LegRigBones {
  const sideSign: 1 | -1 = side === 'esquerda' ? 1 : -1;
  const suffix = side === 'esquerda' ? 'L' : 'R';

  const hip = new THREE.Bone();
  hip.name = `hip_${suffix}`;
  hip.position.set(0, 0, 0);

  if (locomotion === 'centopeia') {
    const segs = clamp(Math.round(segmentCount), 3, 7);
    const legBones: THREE.Bone[] = [];
    const basePositions: Vec3[] = [];
    for (let i = 0; i < segs; i += 1) {
      const zPos = centipedeSegmentZ(i, segs);
      const bx = sideSign * 0.01;
      const by = 0;
      const lb = new THREE.Bone();
      lb.name = `centopeia_leg${i}_${suffix}`;
      lb.position.set(bx, by, zPos);
      hip.add(lb);
      legBones.push(lb);
      basePositions.push([bx, by, zPos]);
    }
    const skeleton = new THREE.Skeleton([hip, ...legBones]);
    return {
      root: hip,
      hip,
      shin: legBones[0]!,
      foot: legBones[Math.min(1, legBones.length - 1)]!,
      toes: legBones[Math.min(2, legBones.length - 1)]!,
      multiLegs: legBones,
      multiLegBasePos: basePositions,
      skeleton,
      locomotion,
      sideSign,
    };
  }

  if (locomotion === 'tentaculos') {
    // 4 cadeias articuladas de 3 ossos cada (prox -> mid -> tip) por lado = 13 ossos/lado (24 segmentos nos 8 tentáculos)!
    const specs: readonly { readonly angle: number; readonly reach: number; readonly curlUp: number }[] = [
      { angle: 0.36, reach: 0.44, curlUp: 0.14 },
      { angle: 1.05, reach: 0.5, curlUp: 0.11 },
      { angle: 1.85, reach: 0.49, curlUp: 0.13 },
      { angle: 2.62, reach: 0.44, curlUp: 0.16 },
    ];
    const groundY = -0.78;
    const samplePt = (spec: (typeof specs)[number], t: number): Vec3 => {
      const dirX = sideSign * Math.sin(spec.angle);
      const dirZ = Math.cos(spec.angle);
      const rDist = 0.03 + t * spec.reach;
      const dropY =
        t < 0.72
          ? -0.03 + (groundY + 0.052) * Math.sin((t / 0.72) * (Math.PI / 2))
          : groundY + 0.022 + Math.pow((t - 0.72) / 0.28, 1.5) * spec.curlUp;
      return [dirX * rDist, Math.max(groundY + 0.02, dropY), dirZ * rDist];
    };

    const allBones: THREE.Bone[] = [hip];
    const tentacleChains: (readonly [THREE.Bone, THREE.Bone, THREE.Bone])[] = [];
    const multiLegs: THREE.Bone[] = [];

    for (let k = 0; k < 4; k += 1) {
      const spec = specs[k]!;
      const p0 = samplePt(spec, 0.12);
      const p1 = samplePt(spec, 0.46);
      const p2 = samplePt(spec, 0.78);

      const prox = new THREE.Bone();
      prox.name = `tentacle${k}_prox_${suffix}`;
      prox.position.set(p0[0], p0[1], p0[2]);

      const mid = new THREE.Bone();
      mid.name = `tentacle${k}_mid_${suffix}`;
      mid.position.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);

      const tip = new THREE.Bone();
      tip.name = `tentacle${k}_tip_${suffix}`;
      tip.position.set(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);

      hip.add(prox);
      prox.add(mid);
      mid.add(tip);

      allBones.push(prox, mid, tip);
      tentacleChains.push([prox, mid, tip]);
      multiLegs.push(prox);
    }

    const skeleton = new THREE.Skeleton(allBones);
    return {
      root: hip,
      hip,
      shin: tentacleChains[0]![0],
      foot: tentacleChains[0]![1],
      toes: tentacleChains[0]![2],
      multiLegs,
      tentacleChains,
      skeleton,
      locomotion,
      sideSign,
    };
  }

  if (locomotion === 'aranha') {
    const legBones: THREE.Bone[] = [];
    const basePositions: Vec3[] = [];
    const spiderZ = [0.14, 0.06, -0.02, -0.1];
    for (let i = 0; i < 4; i += 1) {
      const lb = new THREE.Bone();
      lb.name = `aranha_leg${i}_${suffix}`;
      const pos: Vec3 = [sideSign * 0.02, -0.01, spiderZ[i]!];
      lb.position.set(pos[0], pos[1], pos[2]);
      hip.add(lb);
      legBones.push(lb);
      basePositions.push(pos);
    }
    const skeleton = new THREE.Skeleton([hip, ...legBones]);
    return {
      root: hip,
      hip,
      shin: legBones[0]!,
      foot: legBones[1]!,
      toes: legBones[2]!,
      multiLegs: legBones,
      multiLegBasePos: basePositions,
      skeleton,
      locomotion,
      sideSign,
    };
  }

  if (locomotion === 'centauro') {
    // 2 cadeias equinas independentes sob o quadril (pata dianteira z=+0.22 e pata traseira z=-0.25)!
    const frontHip = new THREE.Bone();
    frontHip.name = `frontHip_${suffix}`;
    frontHip.position.set(sideSign * 0.032, -0.02, 0.22);

    const frontKnee = new THREE.Bone();
    frontKnee.name = `frontKnee_${suffix}`;
    frontKnee.position.set(0, -0.34, 0.01);

    const rearHip = new THREE.Bone();
    rearHip.name = `rearHip_${suffix}`;
    rearHip.position.set(sideSign * 0.032, -0.02, -0.25);

    const rearKnee = new THREE.Bone();
    rearKnee.name = `rearKnee_${suffix}`;
    rearKnee.position.set(0, -0.34, -0.03);

    hip.add(frontHip, rearHip);
    frontHip.add(frontKnee);
    rearHip.add(rearKnee);

    const multiLegs: readonly [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone] = [
      frontHip,
      frontKnee,
      rearHip,
      rearKnee,
    ];
    const skeleton = new THREE.Skeleton([hip, frontHip, frontKnee, rearHip, rearKnee]);
    return {
      root: hip,
      hip,
      shin: frontHip,
      foot: frontKnee,
      toes: rearHip,
      multiLegs,
      skeleton,
      locomotion,
      sideSign,
    };
  }

  if (locomotion === 'cauda_cobra') {
    // Cadeia vertebral contínua de 8 ossos acompanhando exatamente SNAKE_SPINE_ANCHORS!
    const anchors = SNAKE_SPINE_ANCHORS;
    const chain: THREE.Bone[] = [hip];
    hip.name = `snake_0_${suffix}`;
    hip.position.set(anchors[0]![0], anchors[0]![1], anchors[0]![2]);
    let parent = hip;
    for (let i = 1; i < anchors.length; i += 1) {
      const b = new THREE.Bone();
      b.name = `snake_${i}_${suffix}`;
      const prev = anchors[i - 1]!;
      const cur = anchors[i]!;
      b.position.set(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
      parent.add(b);
      chain.push(b);
      parent = b;
    }
    const skeleton = new THREE.Skeleton(chain);
    return {
      root: hip,
      hip,
      shin: chain[2]!,
      foot: chain[4]!,
      toes: chain[7]!,
      snakeChain: chain,
      skeleton,
      locomotion,
      sideSign,
    };
  }

  const shin = new THREE.Bone();
  shin.name = `knee_${suffix}`;

  const foot = new THREE.Bone();
  foot.name = `ankle_${suffix}`;

  const toes = new THREE.Bone();
  toes.name = `toes_${suffix}`;

  if (locomotion === 'sereia' || locomotion === 'espiral_energia') {
    shin.position.set(0, -0.24, -0.04);
    foot.position.set(0, -0.24, -0.06);
    toes.position.set(0, -0.2, -0.1);
  } else if (locomotion === 'rodas') {
    const wheelR = bounds?.wheelRadius ?? 0.152;
    const wheelCy = bounds?.wheelCenterY ?? (bounds ? bounds.minY + wheelR : -0.798);
    const wheelCz = bounds?.wheelCenterZ ?? 0.032;
    shin.position.set(sideSign * 0.004, -0.4, 0);
    foot.name = `wheel_axle_${suffix}`;
    foot.position.set(0, wheelCy - -0.4, wheelCz);
    toes.position.set(0, -wheelR, 0);
  } else if (locomotion === 'monoroda') {
    shin.position.set(0, -0.06, 0);
    foot.name = `wheel_axle_${suffix}`;
    foot.position.set(0, -0.42, 0);
    toes.position.set(0, -0.4, 0);
  } else if (locomotion === 'quadrupede') {
    shin.position.set(sideSign * 0.028, -0.26, 0.095);
    foot.position.set(0, -0.36, -0.105);
    toes.position.set(0, -0.075, 0.085);
  } else if (locomotion === 'ave_reversa') {
    shin.position.set(sideSign * 0.015, -0.32, 0.115);
    foot.position.set(0, -0.52, -0.105);
    toes.position.set(0, -0.08, 0.09);
  } else if (locomotion === 'esteira') {
    shin.position.set(sideSign * 0.004, -0.43, 0);
    foot.name = `tread_axle_${suffix}`;
    foot.position.set(0, -0.39, 0.035);
    toes.position.set(0, -0.13, 0);
  } else if (locomotion === 'flutuante' || locomotion === 'anel_orbital' || locomotion === 'pods_flutuantes') {
    shin.position.set(0, -0.36, 0);
    foot.position.set(0, -0.2, 0);
    toes.position.set(0, -0.12, 0);
  } else {
    shin.position.set(sideSign * 0.004, -0.43, 0);
    foot.position.set(0, -0.425, 0.01);
    toes.position.set(0, -0.075, 0.08);
  }

  hip.add(shin);
  shin.add(foot);
  foot.add(toes);

  const skeleton = new THREE.Skeleton([hip, shin, foot, toes]);
  return { root: hip, hip, shin, foot, toes, skeleton, locomotion, sideSign };
}

/** Cria a cadeia articulada de 5 vértebras da cauda (tail0..tail4). Aceita polilinha curva real (ex.: arco alto de escorpião)! */
export function createTailBones(
  maxLength: number,
  tipDir: Vec3,
  anchors?: readonly [Vec3, Vec3, Vec3, Vec3, Vec3],
): TailRigBones {
  const b0 = new THREE.Bone();
  b0.name = 'tail_0';
  const b1 = new THREE.Bone();
  b1.name = 'tail_1';
  const b2 = new THREE.Bone();
  b2.name = 'tail_2';
  const b3 = new THREE.Bone();
  b3.name = 'tail_3';
  const b4 = new THREE.Bone();
  b4.name = 'tail_4';

  if (anchors) {
    b0.position.set(anchors[0][0], anchors[0][1], anchors[0][2]);
    b1.position.set(anchors[1][0] - anchors[0][0], anchors[1][1] - anchors[0][1], anchors[1][2] - anchors[0][2]);
    b2.position.set(anchors[2][0] - anchors[1][0], anchors[2][1] - anchors[1][1], anchors[2][2] - anchors[1][2]);
    b3.position.set(anchors[3][0] - anchors[2][0], anchors[3][1] - anchors[2][1], anchors[3][2] - anchors[2][2]);
    b4.position.set(anchors[4][0] - anchors[3][0], anchors[4][1] - anchors[3][1], anchors[4][2] - anchors[3][2]);
  } else {
    const step = Math.max(0.06, maxLength / 5);
    b0.position.set(0, 0, 0);
    b1.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);
    b2.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);
    b3.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);
    b4.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);
  }

  b0.add(b1);
  b1.add(b2);
  b2.add(b3);
  b3.add(b4);

  const skeleton = new THREE.Skeleton([b0, b1, b2, b3, b4]);
  const baseRootPos: Vec3 = [b0.position.x, b0.position.y, b0.position.z];
  return { root: b0, chain: [b0, b1, b2, b3, b4], skeleton, baseRootPos };
}

const _syncPelvisInv = new THREE.Matrix4();
const _syncDelta = new THREE.Matrix4();
const _syncRotMat = new THREE.Matrix4();
const _syncAxisX = new THREE.Vector3();
const _syncAxisY = new THREE.Vector3();
const _syncAxisZ = new THREE.Vector3();
const _syncPos = new THREE.Vector3();
const _syncHolderInv = new THREE.Matrix4();

function applyBoneDeltaToAnchor(
  anchor: THREE.Group,
  basePos: THREE.Vector3,
  boneWorld: THREE.Matrix4,
  restBoneInv: THREE.Matrix4,
  pelvisInv: THREE.Matrix4,
): void {
  _syncDelta.copy(pelvisInv).multiply(boneWorld).multiply(restBoneInv);
  anchor.position.copy(basePos).applyMatrix4(_syncDelta);
  // Orthonormaliza a base 3x3 (remove cisalhamento quando torsoScale é não-uniforme) mantendo rotação pura exata!
  _syncDelta.extractBasis(_syncAxisX, _syncAxisY, _syncAxisZ);
  if (_syncAxisX.lengthSq() > 1e-8) _syncAxisX.normalize();
  else _syncAxisX.set(1, 0, 0);
  _syncAxisY.addScaledVector(_syncAxisX, -_syncAxisY.dot(_syncAxisX));
  if (_syncAxisY.lengthSq() > 1e-8) _syncAxisY.normalize();
  else _syncAxisY.set(0, 1, 0);
  _syncAxisZ.crossVectors(_syncAxisX, _syncAxisY);
  if (_syncAxisZ.lengthSq() > 1e-8) _syncAxisZ.normalize();
  else _syncAxisZ.set(0, 0, 1);
  _syncRotMat.makeBasis(_syncAxisX, _syncAxisY, _syncAxisZ);
  anchor.quaternion.setFromRotationMatrix(_syncRotMat);
}

/**
 * Sincroniza as âncoras filhas (`chestAnchor`, `dorsalAnchor`, `caudalAnchor`) e as patas da centopeia
 * diretamente pelas matrizes mundiais reais dos ossos da coluna/segmentos do tronco.
 * Elimina qualquer separação por escala não-uniforme, arqueamento lombar ou arco de rotação!
 */
export function syncRigSocketHierarchies(rig: CharacterRig): void {
  const meta = rig.socketSync;
  if (!meta) return;

  rig.pelvisAnchor.updateMatrixWorld(true);
  _syncPelvisInv.copy(rig.pelvisAnchor.matrixWorld).invert();

  if (rig.baseChestPos) {
    applyBoneDeltaToAnchor(rig.chestAnchor, rig.baseChestPos, rig.torso.chest.matrixWorld, meta.restChestInv, _syncPelvisInv);
  }
  if (rig.dorsalAnchor && rig.baseDorsalPos) {
    applyBoneDeltaToAnchor(
      rig.dorsalAnchor,
      rig.baseDorsalPos,
      rig.torso.dorsalSocket.matrixWorld,
      meta.restDorsalInv,
      _syncPelvisInv,
    );
  }
  if (rig.caudalAnchor && rig.baseCaudalPos) {
    applyBoneDeltaToAnchor(
      rig.caudalAnchor,
      rig.baseCaudalPos,
      rig.torso.caudalSocket.matrixWorld,
      meta.restCaudalInv,
      _syncPelvisInv,
    );
  }

  // Centopeia: acopla a posição real da raiz de cada perna à matriz deformada do seu segmento i (respeitando torsoScale vs legScale e arco lateral!).
  const segs = rig.torso.segments;
  const restSegsInv = meta.restSegmentsInv;
  if (segs && restSegsInv && segs.length > 0) {
    const syncSideLegs = (
      legBones: LegRigBones | undefined,
      legHolder: THREE.Group | undefined,
      restRoots: readonly THREE.Vector3[] | undefined,
    ): void => {
      if (!legBones?.multiLegs || !legHolder || !restRoots) return;
      _syncHolderInv.copy(legHolder.matrixWorld).invert();
      const n = Math.min(legBones.multiLegs.length, segs.length, restSegsInv.length, restRoots.length);
      for (let i = 0; i < n; i += 1) {
        _syncDelta.copy(_syncPelvisInv).multiply(segs[i]!.matrixWorld).multiply(restSegsInv[i]!);
        _syncPos.copy(restRoots[i]!).applyMatrix4(_syncDelta).applyMatrix4(rig.pelvisAnchor.matrixWorld).applyMatrix4(_syncHolderInv);
        legBones.multiLegs[i]!.position.copy(_syncPos);
      }
    };
    syncSideLegs(rig.legL, meta.legHolderL, meta.restLegRootPelvisL);
    syncSideLegs(rig.legR, meta.legHolderR, meta.restLegRootPelvisR);
  }

  rig.pelvisAnchor.updateMatrixWorld(true);
}

/** Cria os ossos articulados das asas dorsais (wingRoot -> wingL, wingR). */
export function createWingBones(): WingRigBones {
  const root = new THREE.Bone();
  root.name = 'wing_root';
  const wingL = new THREE.Bone();
  wingL.name = 'wing_L';
  wingL.position.set(0.065, 0.015, -0.01);
  const wingR = new THREE.Bone();
  wingR.name = 'wing_R';
  wingR.position.set(-0.065, 0.015, -0.01);
  root.add(wingL, wingR);
  const skeleton = new THREE.Skeleton([root, wingL, wingR]);
  return { root, wingL, wingR, skeleton };
}

/** Aplica uma pose avaliada a todos os ossos do rig (zero alocações por frame!). */
export function applyPoseToRig(rig: CharacterRig, pose: RigPose): void {
  rig.pelvisAnchor.position.set(
    rig.basePelvisPos.x + pose.rootOffset[0],
    rig.basePelvisPos.y + pose.rootOffset[1],
    rig.basePelvisPos.z + pose.rootOffset[2],
  );
  rig.pelvisAnchor.rotation.set(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z);

  const centipedeGait = pose.centipede;
  const segs = rig.torso.segments;
  const segBaseZ = rig.torso.segmentBaseZ;

  if (segs && segBaseZ && segs.length > 0 && centipedeGait) {
    const n = segs.length;
    for (let i = 0; i < n; i += 1) {
      const sb = segs[i]!;
      const wave = evaluateCentipedeBodyWave(
        i,
        n,
        centipedeGait.phase,
        centipedeGait.bodyUndulationAmp,
        centipedeGait.phaseLag,
      );
      // Elevação progressiva nos segmentos dianteiros durante bote/pulo (rearUpPitch)
      const frontWeight = n > 1 ? Math.pow(1 - i / (n - 1), 1.4) : 1;
      const segPitch = -centipedeGait.rearUpPitch * frontWeight;
      const segLiftY = Math.max(0, centipedeGait.rearUpPitch) * frontWeight * 0.16;
      const segRoll = -wave.yaw * 0.12;
      sb.position.set(wave.lateralX, 0.125 + segLiftY, segBaseZ[i]!);
      sb.rotation.set(segPitch, wave.yaw, segRoll);
    }
    if (!rig.socketSync) {
      const wave0 = evaluateCentipedeBodyWave(
        0,
        n,
        centipedeGait.phase,
        centipedeGait.bodyUndulationAmp,
        centipedeGait.phaseLag,
      );
      const frontLiftY = Math.max(0, centipedeGait.rearUpPitch) * 0.16;
      if (rig.baseChestPos) {
        rig.chestAnchor.position.set(
          rig.baseChestPos.x + wave0.lateralX,
          rig.baseChestPos.y + frontLiftY,
          rig.baseChestPos.z,
        );
      }
      rig.chestAnchor.rotation.set(
        pose.spine.x + pose.chest.x - centipedeGait.rearUpPitch,
        wave0.yaw + pose.spine.y + pose.chest.y,
        pose.spine.z + pose.chest.z - wave0.yaw * 0.12,
      );
    }
  } else {
    rig.torso.spine.rotation.set(pose.spine.x, pose.spine.y, pose.spine.z);
    rig.torso.chest.rotation.set(pose.chest.x, pose.chest.y, pose.chest.z);
    if (!rig.socketSync) {
      if (rig.baseChestPos) {
        rig.chestAnchor.position.copy(rig.baseChestPos);
      }
      rig.chestAnchor.rotation.set(
        pose.spine.x + pose.chest.x,
        pose.spine.y + pose.chest.y,
        pose.spine.z + pose.chest.z,
      );
    }
  }

  rig.headAnchor.rotation.set(pose.head.x, pose.head.y, pose.head.z);

  if (rig.armL) applyArmPose(rig.armL, pose.armL);
  if (rig.armR) applyArmPose(rig.armR, pose.armR);

  if (rig.legL) applyLegPose(rig.legL, pose.legL, centipedeGait, pose.snake, pose.octopus);
  if (rig.legR) applyLegPose(rig.legR, pose.legR, centipedeGait, pose.snake, pose.octopus);

  if (rig.tail) {
    const baseRoot = rig.tail.baseRootPos ?? ([0, 0, 0] as const);
    if (segs && segs.length > 0 && centipedeGait) {
      const lastWave = evaluateCentipedeBodyWave(
        segs.length - 1,
        segs.length,
        centipedeGait.phase,
        centipedeGait.bodyUndulationAmp,
        centipedeGait.phaseLag,
      );
      rig.tail.root.position.set(rig.socketSync ? baseRoot[0] : baseRoot[0] + lastWave.lateralX, baseRoot[1], baseRoot[2]);
      for (let i = 0; i < 5; i += 1) {
        const b = rig.tail.chain[i]!;
        const e = pose.tail[i]!;
        const contYaw = i === 0 ? (rig.socketSync ? 0 : lastWave.yaw * 0.85) : Math.sin(centipedeGait.phase - (segs.length + i * 0.7) * centipedeGait.phaseLag) * centipedeGait.bodyUndulationAmp * 2.2;
        b.rotation.set(e.x, e.y + contYaw, e.z);
      }
    } else {
      rig.tail.root.position.set(baseRoot[0], baseRoot[1], baseRoot[2]);
      for (let i = 0; i < 5; i += 1) {
        const b = rig.tail.chain[i]!;
        const e = pose.tail[i]!;
        b.rotation.set(e.x, e.y, e.z);
      }
    }
  }

  if (rig.wings) {
    rig.wings.wingL.rotation.set(pose.wingL.x, pose.wingL.y, pose.wingL.z);
    rig.wings.wingR.rotation.set(pose.wingR.x, pose.wingR.y, pose.wingR.z);
  }

  syncRigSocketHierarchies(rig);
}

function applyArmPose(bones: ArmRigBones, pose: ArmPose): void {
  const s = bones.sideSign;
  bones.shoulder.rotation.set(pose.shoulder.x, pose.shoulder.y, pose.shoulder.z);
  bones.forearm.rotation.set(pose.elbow, 0, 0);
  bones.hand.rotation.set(pose.wrist.x, pose.wrist.y, pose.wrist.z);

  if (bones.armMode === 'pata') {
    // Pata quadrúpede: bone `index` controla os 4 dedos horizontais (+Z).
    // NUNCA aplicar roll humanoide no eixo Z (-s * f.index ≈ ±28°), pois revira a pata de lado!
    // No apoio no solo os dedos ficam 100% planos (0, 0, 0); apenas dobram levemente em X ao erguer no balanço.
    const toeFlexX = pose.wrist.x > 0.28 ? clamp((pose.wrist.x - 0.28) * 0.35, 0, 0.24) : 0;
    bones.thumb.rotation.set(0, 0, 0);
    bones.index.rotation.set(toeFlexX, 0, 0);
    bones.middle.rotation.set(0, 0, 0);
    bones.ring.rotation.set(0, 0, 0);
    bones.pinky.rotation.set(0, 0, 0);
    return;
  }

  const f = pose.fingers;
  bones.thumb.rotation.set(f.thumb * 0.35, -s * f.thumb * 0.45, -s * f.thumb * 0.55);
  bones.index.rotation.set(-f.spread * 1.2, 0, -s * f.index);
  bones.middle.rotation.set(-f.spread * 0.4, 0, -s * f.middle);
  bones.ring.rotation.set(f.spread * 0.4, 0, -s * f.ring);
  bones.pinky.rotation.set(f.spread * 1.2, 0, -s * f.pinky);
}

function applyLegPose(
  bones: LegRigBones,
  pose: LegPose,
  centipedeGait?: CentipedeGaitParams,
  snakeGait?: SnakeGaitParams,
  octopusGait?: OctopusGaitParams,
): void {
  const loc = bones.locomotion;
  const s = bones.sideSign;

  if (loc === 'aranha' && bones.multiLegs) {
    // Marcha tetrapodal biológica avançando PARA FRENTE: balanço leva a pata +Z (rotY = -s*sweep), apoio empurra -Z!
    const p = pose.wavePhase;
    const a = pose.waveAmp;
    bones.hip.rotation.set(0, 0, 0);
    for (let i = 0; i < bones.multiLegs.length; i += 1) {
      const ph = p + (i % 2 === 0 ? 0 : Math.PI) + (i >= 2 ? 0.25 : 0);
      const cyc = evaluateCentipedeLegCycle(ph, 0.58);
      const lift = cyc.lift * a * 0.32;
      const sweep = cyc.sweep * a * 0.34;
      const pitchBias = (1.5 - i) * 0.04 * cyc.sweep * a;
      bones.multiLegs[i]!.rotation.set(pitchBias, -s * sweep, s * lift);
    }
    return;
  }

  if (loc === 'centopeia' && bones.multiLegs) {
    // Onda metacrônica retrógrada real de Scolopendra:
    // - Cada perna i acoplada em posição lateral (lateralX) e guinada (yaw) ao seu segmento i do tronco;
    // - Durante BALANÇO (lift > 0), pé varre PARA FRENTE (+Z => rotY = -s * sweep diminuindo de +A para -A);
    // - Durante APOIO (lift === 0), pé empurra PARA TRÁS (-Z) impulsionando o corpo para frente!
    const count = bones.multiLegs.length;
    const phase = centipedeGait ? centipedeGait.phase : pose.wavePhase;
    const dutyFactor = centipedeGait ? centipedeGait.dutyFactor : 0.68;
    const phaseLag = centipedeGait ? centipedeGait.phaseLag : 1.15;
    const baseSweepAmp = centipedeGait ? centipedeGait.sweepAmp : pose.waveAmp * 0.44;
    const baseLiftAmp = centipedeGait ? centipedeGait.liftAmp : pose.waveAmp * 0.19;
    const undulAmp = centipedeGait ? centipedeGait.bodyUndulationAmp : 0;
    const rearUp = centipedeGait ? centipedeGait.rearUpPitch : 0;
    const sideOffset = centipedeGait ? (s < 0 ? centipedeGait.sidePhaseOffset : 0) : 0;

    bones.hip.rotation.set(0, 0, 0);
    for (let i = 0; i < count; i += 1) {
      const lb = bones.multiLegs[i]!;
      const basePos = bones.multiLegBasePos?.[i];
      const wave = evaluateCentipedeBodyWave(i, count, phase, undulAmp, phaseLag);
      const legPhase = phase - i * phaseLag + sideOffset;
      const cyc = evaluateCentipedeLegCycle(legPhase, dutyFactor);

      // Sinergia corpo-perna na onda em S: lado convexo (externo da curva) abre a passada levemente mais!
      const convexBias = undulAmp > 0.02 ? clamp((s * wave.lateralX) / Math.max(0.04, undulAmp), -1, 1) * 0.14 : 0;
      const sweep = cyc.sweep * baseSweepAmp * (1 + convexBias);
      const lift = cyc.lift * baseLiftAmp;

      const frontWeight = count > 1 ? Math.pow(1 - i / (count - 1), 1.4) : 1;
      const segLiftY = Math.max(0, rearUp) * frontWeight * 0.16;
      const segPitch = -rearUp * frontWeight;

      if (basePos) {
        lb.position.set(basePos[0] + wave.lateralX, basePos[1] + segLiftY, basePos[2]);
      }
      // rotY = wave.yaw - s * sweep garante avanço real (+Z no balanço, -Z no apoio) alinhado ao segmento!
      lb.rotation.set(segPitch, wave.yaw - s * sweep, s * lift);
    }
    return;
  }

  if (loc === 'tentaculos' && bones.tentacleChains) {
    // 4 cadeias hidrostáticas de 3 segmentos por lado (= 24 segmentos nos 8 tentáculos!) com propagação real de curvatura!
    const gait: OctopusGaitParams = octopusGait ?? {
      mode: pose.waveAmp > 0.7 ? 'crawl' : 'idle',
      phase: pose.wavePhase,
      jetStreamline: 0,
      mantlePulse: Math.sin(pose.wavePhase),
      flare: 0,
      lashIntensity: 0,
    };
    bones.hip.rotation.set(0, 0, 0);
    for (let k = 0; k < bones.tentacleChains.length; k += 1) {
      const chain = bones.tentacleChains[k]!;
      const tp = evaluateOctopusTentaclePose(k, s, gait);
      chain[0].rotation.set(tp.prox.x, tp.prox.y, tp.prox.z);
      chain[1].rotation.set(tp.mid.x, tp.mid.y, tp.mid.z);
      chain[2].rotation.set(tp.tip.x, tp.tip.y, tp.tip.z);
    }
    return;
  }

  if (loc === 'centauro' && bones.multiLegs && bones.multiLegs.length >= 4) {
    // Centauro: pata dianteira (0->1) e pata traseira (2->3) em trote/galope equino fora de fase!
    const frontHip = bones.multiLegs[0]!;
    const frontKnee = bones.multiLegs[1]!;
    const rearHip = bones.multiLegs[2]!;
    const rearKnee = bones.multiLegs[3]!;
    const p = pose.wavePhase;
    const a = clamp(pose.waveAmp, 0.2, 1.2);
    const fSin = Math.sin(p);
    const fLift = Math.max(0, Math.cos(p));
    const rSin = Math.sin(p + 1.65);
    const rLift = Math.max(0, Math.cos(p + 1.65));
    bones.hip.rotation.set(pose.hip.x * 0.08, 0, pose.hip.z * 0.25);
    frontHip.rotation.set(-fSin * 0.62 * a, 0, s * 0.03);
    frontKnee.rotation.set(0.14 + fLift * 0.78 * a, 0, 0);
    rearHip.rotation.set(-rSin * 0.62 * a, 0, s * 0.03);
    rearKnee.rotation.set(0.14 + rLift * 0.82 * a, 0, 0);
    return;
  }

  if (loc === 'cauda_cobra' && bones.snakeChain && bones.snakeChain.length >= SNAKE_BONE_COUNT) {
    // Ondulação lateral horizontal pura no plano XZ (rotX === 0 nos segmentos de solo 2..6 -> ZERO penetração no piso!):
    // Cada vértebra aplica o ângulo diferencial exato θ(i) - θ(i-1) para formar ondas em S reais cabeça -> cauda!
    const phase = snakeGait ? snakeGait.phase : pose.wavePhase;
    const waveAmp = snakeGait ? snakeGait.waveAmp : clamp(pose.waveAmp * 0.78, 0.15, 1.0);
    const phaseLag = snakeGait ? snakeGait.phaseLag : 1.05;
    const coilAmount = snakeGait ? snakeGait.coilAmount : 0;
    const strikePitch = snakeGait ? snakeGait.strikePitch : 0;
    const rattleBuzz = snakeGait ? snakeGait.rattleBuzz : 0;
    const chain = bones.snakeChain;
    for (let i = 0; i < chain.length; i += 1) {
      const b = chain[i]!;
      const jointYaw = evaluateSnakeSpineJointYaw(i, phase, waveAmp, phaseLag, coilAmount);
      // Apenas as vértebras superiores (1..2) inclinam verticalmente durante salto/bote aéreo; solo fica plano!
      const pitch = i === 1 || i === 2 ? strikePitch * 0.5 : 0;
      const buzz = i === chain.length - 1 ? rattleBuzz : 0;
      b.rotation.set(pitch, jointYaw + buzz, 0);
    }
    return;
  }

  if (loc === 'sereia' || loc === 'espiral_energia') {
    const p = pose.wavePhase;
    const a = pose.waveAmp;
    bones.hip.rotation.set(Math.sin(p) * a * 0.18, Math.cos(p) * a * 0.3, 0);
    bones.shin.rotation.set(Math.sin(p - 0.85) * a * 0.28, Math.cos(p - 0.85) * a * 0.42, 0);
    bones.foot.rotation.set(Math.sin(p - 1.7) * a * 0.36, Math.cos(p - 1.7) * a * 0.48, 0);
    bones.toes.rotation.set(Math.sin(p - 2.55) * a * 0.44, Math.cos(p - 2.55) * a * 0.54, 0);
    return;
  }

  if (loc === 'anel_orbital') {
    // Giro suave dos anéis orbitais + leve inclinação giroscópica antigravidade!
    bones.hip.rotation.set(pose.hip.x * 0.16, 0, pose.hip.z * 0.2);
    bones.shin.rotation.set(Math.sin(pose.wavePhase * 0.6) * 0.12, pose.wavePhase * 0.85, Math.cos(pose.wavePhase * 0.5) * 0.1);
    bones.foot.rotation.set(0, 0, 0);
    bones.toes.rotation.set(0, 0, 0);
    return;
  }

  if (loc === 'rodas' || loc === 'monoroda') {
    bones.hip.rotation.set(pose.hip.x * 0.24, 0, pose.hip.z * 0.22);
    bones.shin.rotation.set(loc === 'rodas' ? pose.knee * 0.28 : pose.ankle * 0.12, 0, 0);
    // Roda gira continuamente em torno do eixo X (positivo = avança para +Z) com garfo e para-lama estáveis!
    bones.foot.rotation.set(pose.wheelSpin ?? 0, 0, 0);
    bones.toes.rotation.set(0, 0, 0);
    return;
  }

  if (loc === 'esteira') {
    bones.hip.rotation.set(pose.hip.x * 0.22, 0, pose.hip.z * 0.2);
    bones.shin.rotation.set(pose.ankle * 0.2, 0, 0);
    bones.foot.rotation.set(pose.wheelSpin ?? 0, 0, 0);
    bones.toes.rotation.set(0, 0, 0);
    return;
  }
  if (loc === 'flutuante' || loc === 'pods_flutuantes') {
    bones.hip.rotation.set(pose.hip.x * 0.22, 0, pose.hip.z * 0.2);
    bones.shin.rotation.set(pose.ankle * 0.2, 0, 0);
    bones.foot.rotation.set(0, 0, 0);
    bones.toes.rotation.set(0, 0, 0);
    return;
  }
  bones.hip.rotation.set(pose.hip.x, pose.hip.y, pose.hip.z);
  bones.shin.rotation.set(pose.knee, 0, 0);
  bones.foot.rotation.set(pose.ankle, 0, 0);
  bones.toes.rotation.set(pose.toes, 0, 0);
}

/** Calcula os limites locais de uma peça (incluindo detecção precisa do eixo e largura do pneu para `rodas`). */
export function computePositionsBounds(positions: Float32Array, sideSign: 1 | -1 = 1): LegPositionsBounds {
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minY)) return { minY: -0.95, maxY: 0, minZ: -0.15, maxZ: 0.15 };

  // Detecta geometria inferior de roda (abaixo de minY + 0.10 existe apenas a metade inferior do pneu)
  const axisX = sideSign * 0.004;
  let tireMinZ = Infinity;
  let tireMaxZ = -Infinity;
  let tireHalfW = 0;
  let lowerCount = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (y < minY + 0.105) {
      lowerCount += 1;
      const dx = Math.abs(x - axisX);
      if (dx > tireHalfW) tireHalfW = dx;
    }
    if (y < minY + 0.22) {
      if (z < tireMinZ) tireMinZ = z;
      if (z > tireMaxZ) tireMaxZ = z;
    }
  }
  if (lowerCount >= 8 && Number.isFinite(tireMinZ) && tireMaxZ > tireMinZ + 0.18) {
    const wheelRadius = clamp((tireMaxZ - tireMinZ) * 0.5, 0.12, 0.18);
    const wheelCenterZ = (tireMinZ + tireMaxZ) * 0.5;
    const wheelCenterY = minY + wheelRadius;
    const wheelHalfWidth = clamp(tireHalfW, 0.03, 0.055);
    return { minY, maxY, minZ, maxZ, wheelRadius, wheelCenterY, wheelCenterZ, wheelHalfWidth };
  }
  return { minY, maxY, minZ, maxZ };
}

/** Mapeia um slot para sua família de rig. */
export function isArmSlot(slot: SlotId): boolean {
  return slot === 'bracoEsquerdo' || slot === 'bracoDireito';
}
