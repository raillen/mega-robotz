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
import type { MeshData, SlotId, Vec3 } from '../model/contract.ts';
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
}

export type StrikeSource = 'left' | 'right' | 'both' | 'tail' | 'head';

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

/**
 * Calcula pesos de skinning suaves para o tronco:
 * Bone 0: pelvis (y <= 0.12)
 * Bone 1: spine  (0.12 < y < 0.24)
 * Bone 2: chest  (y >= 0.24)
 */
export function computeTorsoSkinWeights(positions: Float32Array, bodyPlan: BodyPlan): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  const horizontal = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';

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
      const wElbow = smoothstep(-0.27, -0.36, y);
      const wWrist = smoothstep(-0.57, -0.64, y);
      const wToes = wWrist * smoothstep(0.055, 0.095, z);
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
  bounds: { minY: number; maxY: number; minZ: number; maxZ: number },
): SkinWeightsResult {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  if (locomotion === 'aranha') {
    // 5 ossos independentes: 0 = hip (trilho central), 1..4 = leg0..leg3 (4 pernas IRMÃS!)
    // Cada vértice de perna se liga apenas à sua própria perna mais próxima (zero deformação borrachuda!).
    const legZHips = [0.14, 0.06, -0.02, -0.1];
    const legMidZ = [0.38, 0.15, -0.1, -0.33];
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const radialFlex = smoothstep(0.036, 0.11, Math.abs(x));
      if (radialFlex < 0.01) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      // Interpola o Z esperado de cada perna conforme distância radial em X (leque radial!)
      const rFrac = clamp(Math.abs(x) / 0.56, 0, 1);
      let bestLeg = 0;
      let bestDist = Infinity;
      for (let l = 0; l < 4; l += 1) {
        const expectedZ = legZHips[l]! + (legMidZ[l]! - legZHips[l]!) * rFrac;
        const d = Math.abs(z - expectedZ);
        if (d < bestDist) {
          bestDist = d;
          bestLeg = l;
        }
      }
      writeWeights(skinIndices, skinWeights, i, 0, 1 - radialFlex, 1 + bestLeg, radialFlex);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'centopeia') {
    // 5 ossos independentes: 0 = hip (trilho), 1..4 = 4 grupos de patas IRMÃOS em faixas Z limpas!
    const zSpan = Math.max(0.15, bounds.maxZ - bounds.minZ);
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const radialFlex = smoothstep(0.035, 0.105, Math.abs(x));
      if (radialFlex < 0.01) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      const t = clamp((bounds.maxZ - z) / zSpan, 0, 0.999);
      const band = Math.min(3, Math.floor(t * 4));
      writeWeights(skinIndices, skinWeights, i, 0, 1 - radialFlex, 1 + band, radialFlex);
    }
    return { skinIndices, skinWeights };
  }

  if (locomotion === 'tentaculos') {
    // 5 ossos independentes: 0 = hip (núcleo pélvico), 1..4 = 4 tentáculos IRMÃOS por setor angular!
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const dist = Math.hypot(x, y, z);
      const flex = smoothstep(0.08, 0.28, dist);
      if (flex < 0.01) {
        writeWeights(skinIndices, skinWeights, i, 0, 1);
        continue;
      }
      const ang = Math.atan2(z, Math.abs(x) + 0.02); // [-pi/2 .. +pi/2]
      const norm = clamp((ang + Math.PI * 0.5) / Math.PI, 0, 0.999);
      const sector = Math.min(3, Math.floor(norm * 4));
      writeWeights(skinIndices, skinWeights, i, 0, 1 - flex, 1 + sector, flex);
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

  if (locomotion === 'cauda_cobra' || locomotion === 'sereia' || locomotion === 'espiral_energia') {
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

  if (
    locomotion === 'esteira' ||
    locomotion === 'rodas' ||
    locomotion === 'flutuante' ||
    locomotion === 'anel_orbital' ||
    locomotion === 'pods_flutuantes' ||
    locomotion === 'monoroda'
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

/** Calcula pesos suaves para uma cadeia de cauda de 5 ossos (tail0..tail4). */
export function computeTailSkinWeights(positions: Float32Array): { weights: SkinWeightsResult; maxLength: number; tipDir: Vec3 } {
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  let maxDist = 0.15;
  let farX = 0;
  let farY = 0;
  let farZ = -0.5;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    const d = Math.hypot(x, y, z);
    if (d > maxDist) {
      maxDist = d;
      farX = x;
      farY = y;
      farZ = z;
    }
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
      shoulder: { x: -0.16 - firePulse * 0.06, y: 0, z: sideSign * 0.06 },
      elbow: 0.1,
      wrist: ZERO_EULER,
    };
  }
  return pose;
}

/** Avalia a pose completa de todos os ossos do rig condicionada ao plano corporal e acessórios do robô. */
export function evaluateAnimationPose(
  animId: AnimationId,
  time: number,
  ctx: RigContext,
): RigPose {
  const raw = evaluateRawPose(animId, time, ctx);
  const armL = adaptArmPoseForMode(raw.armL, ctx.leftArmMode, animId, raw.firePulseL, 1);
  const armR = adaptArmPoseForMode(raw.armR, ctx.rightArmMode, animId, raw.firePulseR, -1);
  if (armL === raw.armL && armR === raw.armR) return raw;
  return { ...raw, armL, armR };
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
      wingL: { x: 0.06, y: -0.12 + breath * 0.05, z: 0.06 },
      wingR: { x: 0.06, y: 0.12 - breath * 0.05, z: -0.06 },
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
      wingL: { x: 0, y: -0.08, z: 0.04 },
      wingR: { x: 0, y: 0.08, z: -0.04 },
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
    const w = time * 2.3;
    return makePose({
      rootOffset: [Math.sin(w) * 0.02, 0, 0],
      pelvis: { x: 0, y: Math.sin(w) * 0.14, z: 0 },
      spine: { x: 0, y: Math.sin(w - 0.85) * 0.18, z: 0 },
      chest: { x: -0.06, y: Math.sin(w - 1.7) * 0.2, z: 0 },
      head: { x: 0.05, y: Math.sin(w - 2.3) * 0.18, z: 0 },
      armL: { shoulder: { x: -0.26, y: 0.22 + Math.sin(time * 4.5) * 0.12, z: 0.18 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.26, y: -0.22 - Math.sin(time * 4.5) * 0.12, z: -0.18 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 3.2, waveAmp: 0.22 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 3.2 + Math.PI, waveAmp: 0.22 },
      tail: tailWave(time, 2.3, 0.26),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0, -0.4],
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
      wingL: { x: 0.08, y: -0.18 + breath * 0.09, z: 0.12 + breath * 0.05 },
      wingR: { x: 0.08, y: 0.18 - breath * 0.09, z: -0.12 - breath * 0.05 },
      clothAirflow: [bank * 2, -0.8, -1.6],
      thrusterPulse: p === 'foguete' ? 0.55 : 0.3,
      airHeight: 0.24,
    });
  }

  if (p === 'cobra' || p === 'tentaculos') {
    const sway = Math.sin(time * 1.9);
    const cosS = Math.cos(time * 1.9);
    return makePose({
      rootOffset: [sway * 0.04, 0.03 + Math.sin(time * 2.4) * 0.025, 0],
      pelvis: { x: 0.04, y: cosS * 0.14, z: -sway * 0.06 },
      spine: { x: breath * 0.03, y: -cosS * 0.08, z: sway * 0.05 },
      chest: { x: 0.05, y: -cosS * 0.1, z: sway * 0.04 },
      head: { x: -0.06, y: cosS * 0.16, z: -sway * 0.04 },
      armL: { shoulder: { x: -0.18 + breath * 0.05, y: 0.12, z: 0.22 }, elbow: -0.45, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.18 + breath * 0.05, y: -0.12, z: -0.22 }, elbow: -0.45, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.3, waveAmp: 0.34 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: time * 2.3 + Math.PI, waveAmp: 0.34 },
      tail: tailWave(time, 2.1, 0.25),
      wingL: { x: 0, y: -0.1, z: 0.06 },
      wingR: { x: 0, y: 0.1, z: -0.06 },
      clothAirflow: [sway * 0.6, 0, -0.7],
      airHeight: p === 'tentaculos' ? 0.05 : 0,
    });
  }

  // Humanoide, quadrúpede, centauro, rodas, mola (respiração + atenção + escorpião arqueado se tiver cauda escorpião!)
  const scan = Math.sin(time * 0.85) * 0.16 + Math.sin(time * 1.9) * 0.05;
  const fIdle = 0.18 + Math.sin(time * 1.7) * 0.08;
  const scorpTail: readonly [EulerPose, EulerPose, EulerPose, EulerPose, EulerPose] =
    ctx.tailAttackKind === 'escorpiao'
      ? [
          { x: 0.24 + breath * 0.03, y: Math.sin(time * 1.3) * 0.08, z: 0 },
          { x: 0.28 + breath * 0.03, y: Math.sin(time * 1.3 - 0.5) * 0.09, z: 0 },
          { x: 0.32 + breath * 0.03, y: Math.sin(time * 1.3 - 1.0) * 0.1, z: 0 },
          { x: 0.34 + breath * 0.04, y: Math.sin(time * 1.3 - 1.5) * 0.1, z: 0 },
          { x: 0.28 + breath * 0.04, y: Math.sin(time * 1.3 - 2.0) * 0.12, z: 0 },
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
      elbow: p === 'quadrupede' ? -0.06 : -0.22 - breath * 0.04,
      wrist: { x: 0, y: 0, z: 0.04 },
      fingers: { thumb: 0.22, index: fIdle, middle: fIdle + 0.05, ring: fIdle + 0.09, pinky: fIdle + 0.12, spread: 0.04 },
    },
    armR: {
      shoulder: { x: 0.06 + breath * 0.04, y: 0, z: -0.09 - breath * 0.02 },
      elbow: p === 'quadrupede' ? -0.06 : -0.22 - breath * 0.04,
      wrist: { x: 0, y: 0, z: -0.04 },
      fingers: { thumb: 0.22, index: fIdle + 0.03, middle: fIdle + 0.06, ring: fIdle + 0.1, pinky: fIdle + 0.14, spread: 0.04 },
    },
    legL: { hip: { x: -0.02, y: 0, z: 0.02 }, knee: 0.04, ankle: -0.02, toes: 0.02, wavePhase: time * 1.8, waveAmp: 0.08 },
    legR: { hip: { x: 0.02, y: 0, z: -0.02 }, knee: 0.04, ankle: -0.02, toes: 0.02, wavePhase: time * 1.8 + Math.PI, waveAmp: 0.08 },
    tail: scorpTail,
    wingL: { x: 0, y: -0.08 + breath * 0.06, z: 0.04 + breath * 0.03 },
    wingR: { x: 0, y: 0.08 - breath * 0.06, z: -0.04 - breath * 0.03 },
    clothAirflow: [Math.sin(time * 0.9) * 0.4, 0, -0.55],
  });
}

// ---------- 2. CAMINHAR / MOVER (Completamente distinto por espécie!) ----------
function evalWalk(time: number, ctx: RigContext): RigPose {
  const p = ctx.locomotionProfile;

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
      wingL: { x: 0.1, y: -0.22 + Math.sin(w * 2) * 0.16, z: 0.12 + Math.sin(w * 2) * 0.1 },
      wingR: { x: 0.1, y: 0.22 - Math.sin(w * 2) * 0.16, z: -0.12 - Math.sin(w * 2) * 0.1 },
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
    // QUADRÚPEDE: trote diagonal verdadeiro (FL + BR juntos, FR + BL juntos!), coluna horizontal elegante!
    const w = time * 5.4;
    const diagA = Math.sin(w); // FL & BR
    const diagACos = Math.cos(w);
    const diagB = -diagA; // FR & BL
    const diagBCos = -diagACos;
    const liftA = Math.max(0, diagACos);
    const liftB = Math.max(0, diagBCos);
    const bob = Math.abs(Math.sin(w)) * 0.048 - 0.02;
    return makePose({
      rootOffset: [diagA * 0.018, bob, 0],
      pelvis: { x: diagA * 0.05, y: diagA * 0.08, z: -diagA * 0.035 },
      spine: { x: -diagA * 0.04, y: -diagA * 0.06, z: diagA * 0.03 },
      chest: { x: 0.03 + Math.sin(w * 2) * 0.03, y: -diagA * 0.08, z: 0 },
      head: { x: -0.05 - Math.sin(w * 2) * 0.04, y: diagA * 0.06, z: 0 },
      // Patas dianteiras (FL = diagA, FR = diagB)
      armL: { shoulder: { x: -diagA * 0.46, y: 0, z: 0.05 }, elbow: 0.14 + liftA * 0.48, wrist: { x: -liftA * 0.38, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -diagB * 0.46, y: 0, z: -0.05 }, elbow: 0.14 + liftB * 0.48, wrist: { x: -liftB * 0.38, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      // Patas traseiras (BL = diagB, BR = diagA)
      legL: { hip: { x: -diagB * 0.46, y: 0, z: 0.04 }, knee: 0.14 + liftB * 0.58, ankle: -liftB * 0.42 + Math.max(0, -diagB) * 0.22, toes: -Math.max(0, -diagB) * 0.42 + liftB * 0.28, wavePhase: w, waveAmp: 0.2 },
      legR: { hip: { x: -diagA * 0.46, y: 0, z: -0.04 }, knee: 0.14 + liftA * 0.58, ankle: -liftA * 0.42 + Math.max(0, -diagA) * 0.22, toes: -Math.max(0, -diagA) * 0.42 + liftA * 0.28, wavePhase: w + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 5.4, 0.28, 0.04, 0.06),
      wingL: { x: 0.06, y: -0.14 + Math.sin(w * 2) * 0.09, z: 0.08 },
      wingR: { x: 0.06, y: 0.14 - Math.sin(w * 2) * 0.09, z: -0.08 },
      clothAirflow: [diagA * 0.6, 0, -2.8],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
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
    // CENTOPEIA: onda metacrônica real viajando ao longo dos 4 grupos de patas + coleio lateral em S bem articulado!
    const w = time * 7.6;
    return makePose({
      rootOffset: [Math.sin(w) * 0.052, 0.008, 0],
      pelvis: { x: 0, y: Math.sin(w - 1.4) * 0.24, z: Math.cos(w - 1.4) * 0.04 },
      spine: { x: 0, y: Math.sin(w - 0.7) * 0.28, z: Math.cos(w - 0.7) * 0.04 },
      chest: { x: -0.04, y: Math.sin(w) * 0.26, z: Math.cos(w) * 0.04 },
      head: { x: 0.04, y: Math.sin(w + 0.45) * 0.22, z: 0 },
      armL: { shoulder: { x: -0.34, y: 0.28 + Math.sin(w) * 0.24, z: 0.22 }, elbow: -0.46, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.34, y: -0.28 - Math.sin(w) * 0.24, z: -0.22 }, elbow: -0.46, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.86 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI * 0.7, waveAmp: 0.86 },
      tail: tailWave(time, 7.6, 0.42),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [Math.sin(w) * 1.1, 0, -2.8],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI * 0.7),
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
      wingL: { x: 0.06, y: -0.16, z: 0.08 },
      wingR: { x: 0.06, y: 0.16, z: -0.08 },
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
      wingL: { x: 0.1, y: -0.2, z: 0.1 },
      wingR: { x: 0.1, y: 0.2, z: -0.1 },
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
      wingL: { x: 0.14, y: -0.28 + Math.sin(time * 3.1) * 0.12, z: 0.16 },
      wingR: { x: 0.14, y: 0.28 - Math.sin(time * 3.1) * 0.12, z: -0.16 },
      clothAirflow: [sway * 1.6, 0.2, -5.8],
      thrusterPulse: p === 'foguete' ? 0.78 : 0.52,
      airHeight: 0.42,
    });
  }

  if (p === 'tentaculos') {
    // KRAKEN / TENTÁCULOS: 8 tentáculos independentes serpenteando enquanto o manto pulsa à frente!
    const w = time * 5.2;
    const pulse = Math.sin(w);
    return makePose({
      rootOffset: [Math.sin(w * 0.5) * 0.04, 0.04 + pulse * 0.048, pulse * 0.04],
      pelvis: { x: 0.12 + pulse * 0.06, y: Math.cos(w * 0.5) * 0.12, z: -Math.sin(w * 0.5) * 0.08 },
      spine: { x: 0.06 - pulse * 0.04, y: -Math.cos(w * 0.5) * 0.08, z: 0 },
      chest: { x: 0.05, y: 0, z: 0 },
      head: { x: -0.14, y: Math.sin(w * 0.5) * 0.12, z: 0 },
      armL: { shoulder: { x: -0.35 + pulse * 0.25, y: 0.16, z: 0.26 }, elbow: -0.5 + pulse * 0.18, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.35 - pulse * 0.25, y: -0.16, z: -0.26 }, elbow: -0.5 - pulse * 0.18, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.88 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 0.88 },
      tail: tailWave(time, 5.2, 0.3),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.1, -2.5],
      airHeight: 0.08,
      stepPulseL: stepContactPulse(w),
    });
  }

  if (p === 'cobra') {
    // NAGA / COBRA: serpentear lateral contínuo em curva S sem passos!
    const w = time * 6.4;
    const s = Math.sin(w);
    const c = Math.cos(w);
    return makePose({
      rootOffset: [s * 0.11, 0.015 + Math.abs(c) * 0.02, 0],
      pelvis: { x: 0.1, y: c * 0.34, z: -s * 0.1 },
      spine: { x: 0.06, y: -c * 0.22, z: s * 0.08 },
      chest: { x: 0.06, y: -c * 0.18, z: s * 0.04 },
      head: { x: -0.14, y: c * 0.2, z: -s * 0.06 },
      armL: { shoulder: { x: -0.26 + s * 0.2, y: 0.12, z: 0.26 }, elbow: -0.58, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.26 - s * 0.2, y: -0.12, z: -0.26 }, elbow: -0.58, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 0.92 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + 0.9, waveAmp: 0.92 },
      tail: tailWave(time, 6.4, 0.38),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [s * 1.4, 0, -3.2],
      stepPulseL: stepContactPulse(w),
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
      wingL: { x: 0.08, y: -0.18 - bounce * 0.12, z: 0.1 },
      wingR: { x: 0.08, y: 0.18 + bounce * 0.12, z: -0.1 },
      clothAirflow: [sL * 0.7, -bounce * 1.2, -3.0],
      airHeight: bounce * 0.25,
      stepPulseL: stepContactPulse(w + Math.PI * 0.5),
      stepPulseR: stepContactPulse(w + Math.PI * 1.5),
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
    wingL: { x: 0.04, y: -0.14 + Math.sin(w * 2) * 0.08, z: 0.06 },
    wingR: { x: 0.04, y: 0.14 - Math.sin(w * 2) * 0.08, z: -0.06 },
    clothAirflow: [sL * 0.6, 0, -2.4],
    airHeight: Math.max(0, bob * 0.8),
    stepPulseL: stepContactPulse(w),
    stepPulseR: stepContactPulse(w + Math.PI),
  });
}

// ---------- 3. CORRER / ARRANCADA (Completamente distinto por espécie!) ----------
function evalRun(time: number, ctx: RigContext): RigPose {
  const p = ctx.locomotionProfile;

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
      wingL: { x: 0.18, y: -0.45 + flap * 0.42, z: 0.25 + flap * 0.35 },
      wingR: { x: 0.18, y: 0.45 - flap * 0.42, z: -0.25 - flap * 0.35 },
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
    // GALOPE FERAL DE QUADRÚPEDE (Lobo / Liger / Dragão): pares sincronizados + flexão real da coluna + fase aérea!
    const w = time * 9.4;
    const fL = Math.sin(w);
    const fR = Math.sin(w - 0.35);
    const bL = Math.sin(w + Math.PI);
    const bR = Math.sin(w + Math.PI - 0.35);
    const spineFlex = Math.cos(w);
    const flightY = Math.max(0, Math.sin(w - 0.8)) * 0.24 - 0.04;
    return makePose({
      rootOffset: [0, flightY, 0],
      pelvis: { x: spineFlex * 0.24, y: 0, z: 0 },
      spine: { x: -spineFlex * 0.28, y: 0, z: 0 },
      chest: { x: -spineFlex * 0.18 + 0.06, y: 0, z: 0 },
      head: { x: spineFlex * 0.16 - 0.08, y: 0, z: 0 },
      armL: { shoulder: { x: -fL * 0.78, y: 0, z: 0.06 }, elbow: 0.16 + Math.max(0, Math.cos(w)) * 0.72, wrist: { x: -Math.max(0, Math.cos(w)) * 0.55, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -fR * 0.78, y: 0, z: -0.06 }, elbow: 0.16 + Math.max(0, Math.cos(w - 0.35)) * 0.72, wrist: { x: -Math.max(0, Math.cos(w - 0.35)) * 0.55, y: 0, z: 0 }, fingers: CLAW_FINGERS },
      legL: { hip: { x: -bL * 0.82, y: 0, z: 0.05 }, knee: 0.14 + Math.max(0, Math.cos(w + Math.PI)) * 0.85, ankle: -Math.max(0, Math.cos(w + Math.PI)) * 0.5, toes: -Math.max(0, -bL) * 0.55, wavePhase: w, waveAmp: 0.3 },
      legR: { hip: { x: -bR * 0.82, y: 0, z: -0.05 }, knee: 0.14 + Math.max(0, Math.cos(w + Math.PI - 0.35)) * 0.85, ankle: -Math.max(0, Math.cos(w + Math.PI - 0.35)) * 0.5, toes: -Math.max(0, -bR) * 0.55, wavePhase: w + Math.PI, waveAmp: 0.3 },
      tail: tailWave(time, 9.4, 0.18, -0.12 - spineFlex * 0.12, 0.12),
      wingL: { x: 0.2, y: -0.45 + Math.sin(w) * 0.28, z: 0.22 + Math.sin(w) * 0.2 },
      wingR: { x: 0.2, y: 0.45 - Math.sin(w) * 0.28, z: -0.22 - Math.sin(w) * 0.2 },
      clothAirflow: [0, 0.4, -9.2],
      airHeight: clamp(flightY * 1.5, 0, 1),
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI),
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
    const w = time * 12.8;
    return makePose({
      rootOffset: [Math.sin(w) * 0.088, 0.014, 0],
      pelvis: { x: 0, y: Math.sin(w - 1.5) * 0.36, z: Math.cos(w - 1.5) * 0.06 },
      spine: { x: 0, y: Math.sin(w - 0.75) * 0.4, z: Math.cos(w - 0.75) * 0.06 },
      chest: { x: -0.05, y: Math.sin(w) * 0.38, z: Math.cos(w) * 0.06 },
      head: { x: 0.06, y: Math.sin(w + 0.5) * 0.32, z: 0 },
      armL: { shoulder: { x: -0.42, y: 0.38, z: 0.28 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.42, y: -0.38, z: -0.28 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 1.12 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI * 0.65, waveAmp: 1.12 },
      tail: tailWave(time, 12.8, 0.55),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [Math.sin(w) * 2.2, 0.2, -7.5],
      stepPulseL: stepContactPulse(w),
      stepPulseR: stepContactPulse(w + Math.PI * 0.65),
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
      wingL: { x: 0.18, y: -0.38, z: 0.18 },
      wingR: { x: 0.18, y: 0.38, z: -0.18 },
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
      wingL: { x: 0.2, y: -0.45, z: 0.18 },
      wingR: { x: 0.2, y: 0.45, z: -0.18 },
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
      wingL: { x: 0.26, y: -0.58, z: 0.22 },
      wingR: { x: 0.26, y: 0.58, z: -0.22 },
      clothAirflow: [bank * 2.5, 0.5, -12.0],
      thrusterPulse: 1.0,
      airHeight: 0.62,
    });
  }

  if (p === 'tentaculos') {
    const w = time * 10.4;
    return makePose({
      rootOffset: [Math.sin(w * 0.5) * 0.06, 0.1 + Math.sin(w) * 0.06, 0],
      pelvis: { x: 0.34, y: Math.cos(w * 0.5) * 0.14, z: -Math.sin(w * 0.5) * 0.12 },
      spine: { x: 0.14, y: 0, z: 0 },
      chest: { x: 0.1, y: 0, z: 0 },
      head: { x: -0.38, y: 0, z: 0 },
      armL: { shoulder: { x: -0.52, y: 0.24, z: 0.34 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: -0.52, y: -0.24, z: -0.34 }, elbow: -0.4, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 1.0 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + Math.PI, waveAmp: 1.0 },
      tail: tailWave(time, 10, 0.4),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [0, 0.3, -7.2],
      airHeight: 0.16,
    });
  }

  if (p === 'cobra') {
    const w = time * 10.0;
    const s = Math.sin(w);
    const c = Math.cos(w);
    return makePose({
      rootOffset: [s * 0.16, 0.02, 0],
      pelvis: { x: 0.26, y: c * 0.44, z: -s * 0.14 },
      spine: { x: 0.14, y: -c * 0.28, z: s * 0.1 },
      chest: { x: 0.1, y: -c * 0.22, z: 0 },
      head: { x: -0.34, y: c * 0.22, z: 0 },
      armL: { shoulder: { x: 0.35, y: 0.12, z: 0.34 }, elbow: -0.45, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      armR: { shoulder: { x: 0.35, y: -0.12, z: -0.34 }, elbow: -0.45, wrist: ZERO_EULER, fingers: CLAW_FINGERS },
      legL: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w, waveAmp: 1.1 },
      legR: { hip: ZERO_EULER, knee: 0, ankle: 0, toes: 0, wavePhase: w + 0.9, waveAmp: 1.1 },
      tail: tailWave(time, 10, 0.46),
      wingL: ZERO_EULER,
      wingR: ZERO_EULER,
      clothAirflow: [s * 2.4, 0.2, -7.8],
      stepPulseL: stepContactPulse(w),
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
      wingL: { x: 0.16, y: -0.35 - bounce * 0.2, z: 0.2 },
      wingR: { x: 0.16, y: 0.35 + bounce * 0.2, z: -0.2 },
      clothAirflow: [sL * 1.2, -bounce * 2.0, -7.8],
      airHeight: clamp(bounce * 0.5, 0, 1),
      stepPulseL: stepContactPulse(w + Math.PI * 0.5),
      stepPulseR: stepContactPulse(w + Math.PI * 1.5),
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
    wingL: { x: 0.18, y: -0.42 + Math.sin(w * 2) * 0.12, z: 0.14 },
    wingR: { x: 0.18, y: 0.42 - Math.sin(w * 2) * 0.12, z: -0.14 },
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
  const quad = lp === 'quadrupede';
  const isTank = lp === 'tanque';
  const isSpring = lp === 'mola';
  const isRocket = lp === 'foguete' || lp === 'flutuante';
  const isSpider = lp === 'aranha';
  const isCoil = lp === 'centopeia' || lp === 'cobra';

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
  const maxH = isTank ? 0.38 : isSpring ? 1.32 : isRocket ? 1.18 : isCoil ? 0.68 : 0.94;

  if (p < 0.24) {
    // Compressão profunda de antecipação antes da explosão vertical!
    const u = Math.pow(Math.sin((p / 0.24) * Math.PI * 0.5), 1.3);
    crouch = u * 1.12;
    jumpY = -u * (isTank ? 0.12 : 0.26);
    wingFlap = -u * 0.52;
  } else if (p < 0.76) {
    const u = (p - 0.24) / 0.52;
    if (u < 0.16) jumpPulse = 1 - u / 0.16;
    // Arco parabólico explosivo (subida rápida, ápice suspenso, queda pesada)
    const arc = Math.pow(Math.sin(u * Math.PI), 0.86);
    jumpY = arc * maxH;
    tuck = Math.sin(u * Math.PI);
    if (quad || isSpider || isCoil) jumpZ = tuck * 0.28;
    airVelY = Math.cos(u * Math.PI) * 7.2;
    wingFlap = bird ? Math.sin(u * Math.PI * 6.5) * 0.8 : Math.sin(u * Math.PI * 2.5) * 0.68;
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
      ? { x: -tuck * 0.85 + crouch * 0.35, y: 0, z: 0.1 }
      : { x: crouch * 0.55 - tuck * 1.15, y: 0, z: 0.18 + tuck * 0.48 };
  const armShoulderR = bird
    ? { x: 0.12, y: 0.1, z: -0.45 - wingFlap * 0.85 }
    : quad
      ? { x: -tuck * 0.85 + crouch * 0.35, y: 0, z: -0.1 }
      : { x: crouch * 0.55 - tuck * 1.15, y: 0, z: -0.18 - tuck * 0.48 };

  return makePose({
    rootOffset: [0, jumpY, jumpZ],
    pelvis: { x: isCoil ? -tuck * 0.35 + crouch * 0.25 : crouch * 0.3 - tuck * 0.15, y: 0, z: 0 },
    spine: { x: isCoil ? -tuck * 0.28 : crouch * 0.24 - tuck * 0.1, y: 0, z: 0 },
    chest: { x: crouch * 0.18 - tuck * 0.06, y: 0, z: 0 },
    head: { x: -crouch * 0.25 + tuck * 0.14, y: 0, z: 0 },
    armL: {
      shoulder: armShoulderL,
      elbow: bird ? -0.22 + wingFlap * 0.25 : -0.35 - crouch * 0.55 - tuck * 0.35,
      wrist: { x: -tuck * 0.2, y: 0, z: 0.1 },
      fingers: { thumb: curlF, index: curlF, middle: curlF, ring: curlF, pinky: curlF, spread: spreadF },
    },
    armR: {
      shoulder: armShoulderR,
      elbow: bird ? -0.22 + wingFlap * 0.25 : -0.35 - crouch * 0.55 - tuck * 0.35,
      wrist: { x: -tuck * 0.2, y: 0, z: -0.1 },
      fingers: { thumb: curlF, index: curlF, middle: curlF, ring: curlF, pinky: curlF, spread: spreadF },
    },
    legL: {
      hip: { x: quad ? tuck * 0.72 - crouch * 0.45 : -crouch * 0.65 - tuck * 0.52, y: 0, z: 0.08 + tuck * 0.08 },
      knee: (bird ? -1 : 1) * (crouch * 1.15 + tuck * (quad ? 0.35 : 0.95)),
      ankle: -crouch * 0.45 + tuck * 0.42,
      toes: -crouch * 0.25 + tuck * 0.48,
      wavePhase: time * 8,
      waveAmp: isSpider ? 0.2 + tuck * 0.85 : 0.25 + tuck * 0.45,
    },
    legR: {
      hip: { x: quad ? tuck * 0.72 - crouch * 0.45 : -crouch * 0.65 - tuck * 0.42, y: 0, z: -0.08 - tuck * 0.08 },
      knee: (bird ? -1 : 1) * (crouch * 1.15 + tuck * (quad ? 0.35 : 0.8)),
      ankle: -crouch * 0.45 + tuck * 0.38,
      toes: -crouch * 0.25 + tuck * 0.44,
      wavePhase: time * 8 + 1.5,
      waveAmp: isSpider ? 0.2 + tuck * 0.85 : 0.25 + tuck * 0.45,
    },
    tail: [
      { x: -tuck * 0.28 + crouch * 0.2, y: 0, z: 0 },
      { x: -tuck * 0.22 + crouch * 0.16, y: Math.sin(time * 5) * 0.12, z: 0 },
      { x: -tuck * 0.18 + crouch * 0.12, y: Math.sin(time * 5 - 0.6) * 0.15, z: 0 },
      { x: -tuck * 0.15, y: Math.sin(time * 5 - 1.2) * 0.18, z: 0 },
      { x: -tuck * 0.12, y: Math.sin(time * 5 - 1.8) * 0.2, z: 0 },
    ],
    wingL: { x: 0.12, y: -0.25 - wingFlap, z: 0.24 + wingFlap * 0.55 },
    wingR: { x: 0.12, y: 0.25 + wingFlap, z: -0.24 - wingFlap * 0.55 },
    clothAirflow: [0, -airVelY, -2.2 - tuck * 3.8],
    thrusterPulse: isRocket ? clamp(tuck * 1.3 + crouch * 0.3, 0, 1) : 0,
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
    // Pata feral de quadrúpede: patada curva com garras estendidas!
    return {
      shoulder: { x: -0.42 - swing * 1.15, y: -sideSign * swing * 0.38, z: sideSign * (0.12 + swing * 0.25) },
      elbow: -0.2 + swing * 0.55,
      wrist: { x: -0.35 + swing * 0.5, y: 0, z: 0 },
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
      wingL: { x: 0.15, y: -0.35 + flap * 0.45, z: 0.28 + flap * 0.35 },
      wingR: { x: 0.15, y: 0.35 - flap * 0.45, z: -0.28 - flap * 0.35 },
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
    rootOffset: [hitShake, -0.08 - strikePulse * (heavyWeapon ? 0.09 : 0.04) + Math.sin(time * 5) * 0.015, lunge],
    pelvis: { x: (isQuad ? -0.08 : 0.14) + strikePulse * (heavyWeapon ? 0.24 : 0.1), y: -0.16 + twist * 0.46, z: hitShake * 1.6 },
    spine: { x: 0.12 + strikePulse * (heavyWeapon ? 0.26 : 0.12), y: twist * 0.76, z: -twist * 0.14 },
    chest: { x: 0.1 + strikePulse * (heavyWeapon ? 0.22 : 0.1), y: twist * 0.96, z: -twist * 0.16 },
    head: { x: -0.14 + strikePulse * 0.06, y: -twist * 0.88 + 0.1, z: 0 },
    armR: armStrikePose(ctx.meleeRight, rightSwing, leftSwing, time, -1),
    armL: armStrikePose(ctx.meleeLeft, leftSwing, rightSwing, time, 1),
    legL: { hip: { x: -0.34 - lunge * 0.55, y: 0.14, z: 0.12 }, knee: (bird ? -1 : 1) * (0.46 + strikePulse * 0.14), ankle: -0.16, toes: -0.12, wavePhase: time * 6, waveAmp: 0.32 },
    legR: { hip: { x: 0.26 + lunge * 0.5, y: -0.18, z: -0.12 }, knee: (bird ? -1 : 1) * (0.36 + strikePulse * 0.12), ankle: -0.22, toes: -0.22, wavePhase: time * 6 + Math.PI, waveAmp: 0.32 },
    tail: tailWave(time, 6.2, 0.38 + strikePulse * 0.42, 0.08),
    wingL: { x: 0.1, y: -0.34 - Math.max(0, rightSwing) * 0.34, z: 0.26 },
    wingR: { x: 0.1, y: 0.34 + Math.max(0, leftSwing) * 0.34, z: -0.26 },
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

  // Braço SEM arma de fogo mantém postura de guarda/equilíbrio natural (ex.: serra direita pronta, escudo à frente, pata apoiada)!
  const armR: ArmPose = hasR
    ? {
        shoulder: { x: -1.42 - recoilR * 0.32 * heavyKick, y: 0.05, z: -0.1 },
        elbow: -0.14 - recoilR * 0.28 * heavyKick,
        wrist: { x: -recoilR * 0.2, y: 0, z: 0 },
        fingers: grip,
      }
    : {
        shoulder: { x: isQuad ? -0.16 : -0.42, y: -0.12, z: -0.22 },
        elbow: isQuad ? 0.12 : -0.78,
        wrist: ZERO_EULER,
        fingers: CLENCHED_FINGERS,
      };

  const armL: ArmPose = hasL
    ? {
        shoulder: { x: -1.36 - recoilL * 0.32 * heavyKick, y: -0.05, z: 0.1 },
        elbow: -0.18 - recoilL * 0.28 * heavyKick,
        wrist: { x: -recoilL * 0.2, y: 0, z: 0 },
        fingers: grip,
      }
    : {
        shoulder: { x: isQuad ? -0.16 : -0.42, y: 0.12, z: 0.22 },
        elbow: isQuad ? 0.12 : -0.78,
        wrist: ZERO_EULER,
        fingers: CLENCHED_FINGERS,
      };

  return makePose({
    rootOffset: [0, -0.06 - recoilD * 0.045, -totalRecoil * 0.11],
    pelvis: { x: 0.08 - totalRecoil * 0.1, y: hasL && !hasR ? -0.16 : hasR && !hasL ? 0.16 : 0.04, z: 0 },
    spine: { x: 0.06 - totalRecoil * 0.12, y: (recoilL - recoilR) * 0.14, z: 0 },
    chest: { x: -0.04 - totalRecoil * 0.15, y: (recoilL - recoilR) * 0.18, z: 0 },
    head: { x: 0.06 + totalRecoil * 0.08, y: hasL && !hasR ? 0.14 : hasR && !hasL ? -0.14 : -0.04, z: 0 },
    armR,
    armL,
    legL: { hip: { x: -0.24, y: 0.12, z: 0.1 }, knee: (bird ? -1 : 1) * 0.34, ankle: -0.1, toes: -0.06, wavePhase: time * 2.5, waveAmp: 0.12 },
    legR: { hip: { x: 0.22, y: -0.14, z: -0.1 }, knee: (bird ? -1 : 1) * 0.28, ankle: -0.18, toes: -0.14, wavePhase: time * 2.5 + Math.PI, waveAmp: 0.12 },
    tail: tailWave(time, 2.6, 0.14, -0.08 - totalRecoil * 0.12),
    wingL: { x: 0.06, y: -0.26 - totalRecoil * 0.18, z: 0.18 },
    wingR: { x: 0.06, y: 0.26 + totalRecoil * 0.18, z: -0.18 },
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

  if (kind === 'escorpiao') {
    // ATAQUE DE FERRÃO DE ESCORPIÃO:
    // Fase 1 (0..0.38): agacha e arqueia as 5 vértebras bem alto sobre as costas
    // Fase 2 (0.38..0.60): ESTOCADA RELÂMPAGO por cima da cabeça para frente (+Z)!
    // Fase 3 (0.60..1.0): retrai em guarda venenosa!
    const p = (time % 1.75) / 1.75;
    const raw = impactStrikeCurve(p);
    const coil = raw < 0 ? Math.min(1, -raw * 3.1) : 1;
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
      legL: { hip: { x: -0.38, y: 0.15, z: 0.14 }, knee: (bird ? -1 : 1) * 0.56, ankle: -0.18, toes: -0.1, wavePhase: time * 4, waveAmp: 0.2 },
      legR: { hip: { x: 0.24, y: -0.15, z: -0.14 }, knee: (bird ? -1 : 1) * 0.42, ankle: -0.22, toes: -0.15, wavePhase: time * 4 + Math.PI, waveAmp: 0.2 },
      // A cauda de escorpião já nasce arqueada sobre o dorso; no preparo ela tensiona e na estocada projeta um bote veloz!
      tail: [
        { x: -coil * 0.2 + strike * 0.46, y: 0, z: 0 },
        { x: -coil * 0.16 + strike * 0.4, y: 0, z: 0 },
        { x: -coil * 0.08 + strike * 0.32, y: 0, z: 0 },
        { x: coil * 0.04 + strike * 0.26, y: 0, z: 0 },
        { x: coil * 0.1 + strike * 0.24, y: 0, z: 0 },
      ],
      wingL: { x: 0.1, y: -0.35 - strike * 0.24, z: 0.26 },
      wingR: { x: 0.1, y: 0.35 + strike * 0.24, z: -0.26 },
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
    legL: { hip: { x: -0.28, y: 0.18, z: 0.14 }, knee: (bird ? -1 : 1) * 0.44, ankle: -0.16, toes: -0.1, wavePhase: time * 7, waveAmp: 0.35 },
    legR: { hip: { x: 0.26, y: -0.18, z: -0.14 }, knee: (bird ? -1 : 1) * 0.36, ankle: -0.2, toes: -0.12, wavePhase: time * 7 + Math.PI, waveAmp: 0.35 },
    tail: [
      { x: 0.14 + pitchSmash, y: yawSweep * 0.52, z: 0 },
      { x: 0.12 + pitchSmash, y: yawSweep * 0.66, z: 0 },
      { x: 0.08 + pitchSmash, y: yawSweep * 0.78, z: 0 },
      { x: 0.04 + pitchSmash, y: yawSweep * 0.88, z: 0 },
      { x: pitchSmash, y: yawSweep * 0.98, z: 0 },
    ],
    wingL: { x: 0.1, y: -0.32, z: 0.26 },
    wingR: { x: 0.1, y: 0.32, z: -0.26 },
    clothAirflow: [-yawSweep * 7.2, 0.3, -4.5],
    strikePulse: tailStrikePulse,
    strikeSource: 'tail',
    tailStrikePulse,
  });
}

// ---------- 8. VOO / PAIRAR (Para asas, foguetes, propulsor ou flutuante!) ----------
function evalFlight(time: number, ctx: RigContext): RigPose {
  const isJet = ctx.flightMode === 'foguete' || ctx.flightMode === 'flutuante';
  const hasWingArms = ctx.leftArmMode === 'asa' || ctx.rightArmMode === 'asa';
  const flap = Math.sin(time * (hasWingArms ? 8.5 : 6.4));
  const hover = 0.66 + Math.sin(time * 3.1) * 0.11 - (isJet ? 0 : flap * 0.05);
  const bank = Math.sin(time * 1.8) * 0.16;

  return makePose({
    rootOffset: [Math.sin(time * 1.8) * 0.1, hover, 0],
    pelvis: { x: isJet ? 0.32 : 0.22, y: -bank * 0.4, z: -bank },
    spine: { x: 0.1, y: 0, z: bank * 0.35 },
    chest: { x: 0.08, y: 0, z: 0 },
    head: { x: -0.34, y: Math.sin(time * 1.5) * 0.22, z: bank * 0.3 },
    armL: hasWingArms
      ? { shoulder: { x: 0.08, y: -0.1, z: 0.52 + flap * 0.72 }, elbow: -0.18 + flap * 0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS }
      : { shoulder: { x: 0.28, y: 0, z: 0.36 + Math.sin(time * 3.1) * 0.08 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
    armR: hasWingArms
      ? { shoulder: { x: 0.08, y: 0.1, z: -0.52 - flap * 0.72 }, elbow: -0.18 + flap * 0.28, wrist: ZERO_EULER, fingers: RELAXED_FINGERS }
      : { shoulder: { x: 0.28, y: 0, z: -0.36 - Math.sin(time * 3.1) * 0.08 }, elbow: -0.32, wrist: ZERO_EULER, fingers: RELAXED_FINGERS },
    legL: { hip: { x: 0.22, y: 0, z: 0.08 }, knee: ctx.locomotionProfile === 'ave' ? -0.45 : 0.35, ankle: 0.32, toes: 0.22, wavePhase: time * 4, waveAmp: 0.18 },
    legR: { hip: { x: 0.32, y: 0, z: -0.08 }, knee: ctx.locomotionProfile === 'ave' ? -0.52 : 0.48, ankle: 0.36, toes: 0.24, wavePhase: time * 4 + Math.PI, waveAmp: 0.18 },
    tail: tailWave(time, 4.5, 0.24, -0.14),
    wingL: { x: 0.12, y: -0.32 - flap * 0.58, z: 0.22 + flap * 0.56 },
    wingR: { x: 0.12, y: 0.32 + flap * 0.58, z: -0.22 - flap * 0.56 },
    clothAirflow: [bank * 3.2, -1.8, -6.5],
    thrusterPulse: isJet ? 1.0 : 0,
    airHeight: 0.84,
  });
}

// ---------- 9. INVESTIDA DE CABEÇA (Bicada / Mordida Feral / Investida de Chifre) ----------
function evalHeadAttack(time: number, ctx: RigContext): RigPose {
  const kind = ctx.headAttackKind;
  const lp = ctx.locomotionProfile;
  const bird = lp === 'ave';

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
      legL: { hip: { x: -0.22, y: 0.08, z: 0.08 }, knee: bird ? -0.35 : 0.35, ankle: 0.15, toes: 0.1, wavePhase: time * 6, waveAmp: 0.2 },
      legR: { hip: { x: 0.18, y: -0.08, z: -0.08 }, knee: bird ? -0.28 : 0.28, ankle: 0.1, toes: 0.1, wavePhase: time * 6 + Math.PI, waveAmp: 0.2 },
      tail: tailWave(time, 8, 0.14, 0.24 + peck * 0.15),
      wingL: { x: 0.12, y: -0.3 - peck * 0.25, z: 0.24 + peck * 0.22 },
      wingR: { x: 0.12, y: 0.3 + peck * 0.25, z: -0.24 - peck * 0.22 },
      clothAirflow: [0, 0.2, -4.0 - peck * 3.5],
      strikePulse: pulse,
      strikeSource: 'head',
      headStrikePulse: pulse,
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
    legL: { hip: { x: -0.35 - rush * 0.3, y: 0.1, z: 0.1 }, knee: (bird ? -1 : 1) * 0.5, ankle: -0.18, toes: -0.14, wavePhase: time * 9, waveAmp: 0.45 },
    legR: { hip: { x: 0.32 + rush * 0.3, y: -0.1, z: -0.1 }, knee: (bird ? -1 : 1) * 0.4, ankle: -0.24, toes: -0.18, wavePhase: time * 9 + Math.PI, waveAmp: 0.45 },
    tail: tailWave(time, 7, 0.24, -0.12),
    wingL: { x: 0.16, y: -0.45, z: 0.2 },
    wingR: { x: 0.16, y: 0.45, z: -0.2 },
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
  const bird = ctx.locomotionProfile === 'ave';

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
    legL: { hip: { x: -0.38, y: 0.16, z: 0.14 }, knee: (bird ? -1 : 1) * 0.56, ankle: -0.18, toes: -0.06, wavePhase: time * 2, waveAmp: 0.1 },
    legR: { hip: { x: 0.26, y: -0.16, z: -0.14 }, knee: (bird ? -1 : 1) * 0.44, ankle: -0.22, toes: -0.08, wavePhase: time * 2 + Math.PI, waveAmp: 0.1 },
    tail: tailWave(time, 2.0, 0.12, 0.1),
    wingL: { x: 0.18, y: 0.25, z: -0.12 },
    wingR: { x: 0.18, y: -0.25, z: 0.12 },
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
}

export interface LegRigBones {
  readonly root: THREE.Bone;
  readonly hip: THREE.Bone;
  readonly shin: THREE.Bone;
  readonly foot: THREE.Bone;
  readonly toes: THREE.Bone;
  /** Ossos irmãos independentes para aranha (4 pernas/lado), centopeia (4 grupos/lado), tentáculos (4/lado) e centauro (2 cadeias)! */
  readonly multiLegs?: readonly [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  readonly skeleton: THREE.Skeleton;
  readonly locomotion: LegLocomotion;
  readonly sideSign: 1 | -1;
}

export interface TailRigBones {
  readonly root: THREE.Bone;
  readonly chain: readonly [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  readonly skeleton: THREE.Skeleton;
}

export interface WingRigBones {
  readonly root: THREE.Bone;
  readonly wingL: THREE.Bone;
  readonly wingR: THREE.Bone;
  readonly skeleton: THREE.Skeleton;
}

export interface TorsoRigBones {
  readonly root: THREE.Bone;
  readonly pelvis: THREE.Bone;
  readonly spine: THREE.Bone;
  readonly chest: THREE.Bone;
  readonly skeleton: THREE.Skeleton;
}

export interface CharacterRig {
  readonly root: THREE.Group;
  readonly pelvisAnchor: THREE.Group;
  readonly chestAnchor: THREE.Group;
  readonly headAnchor: THREE.Group;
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
  readonly baseHeadRelChest: THREE.Vector3;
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

/** Cria a cadeia de 3 ossos do tronco (pelvis -> spine -> chest). */
export function createTorsoBones(bodyPlan: BodyPlan): TorsoRigBones {
  const horizontal = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';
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
  const skeleton = new THREE.Skeleton([pelvis, spine, chest]);
  return { root: pelvis, pelvis, spine, chest, skeleton };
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
  index.position.set(sideSign * 0.006, -0.095, 0.036);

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
  return { root: shoulder, shoulder, forearm, hand, thumb, index, middle, ring, pinky, skeleton, sideSign };
}

/** Cria a cadeia de ossos da perna/pata — usa ossos IRMÃOS independentes para aranha, centopeia, tentáculos e centauro! */
export function createLegBones(
  side: 'esquerda' | 'direita',
  locomotion: LegLocomotion,
  bounds: { minY: number; maxY: number; minZ: number; maxZ: number },
): LegRigBones {
  const sideSign: 1 | -1 = side === 'esquerda' ? 1 : -1;
  const suffix = side === 'esquerda' ? 'L' : 'R';

  const hip = new THREE.Bone();
  hip.name = `hip_${suffix}`;
  hip.position.set(0, 0, 0);

  if (locomotion === 'aranha' || locomotion === 'centopeia' || locomotion === 'tentaculos') {
    const legBones: THREE.Bone[] = [];
    const spiderZ = [0.14, 0.06, -0.02, -0.1];
    const zSpan = Math.max(0.2, bounds.maxZ - bounds.minZ);
    for (let i = 0; i < 4; i += 1) {
      const lb = new THREE.Bone();
      lb.name = `${locomotion}_leg${i}_${suffix}`;
      if (locomotion === 'aranha') {
        lb.position.set(sideSign * 0.03, -0.01, spiderZ[i]!);
      } else if (locomotion === 'centopeia') {
        const zPos = bounds.maxZ - ((i + 0.5) / 4) * zSpan;
        lb.position.set(sideSign * 0.03, -0.01, zPos);
      } else {
        const ang = -Math.PI * 0.36 + (i / 3) * (Math.PI * 0.72);
        lb.position.set(sideSign * Math.cos(ang) * 0.09, -0.06, Math.sin(ang) * 0.09);
      }
      hip.add(lb);
      legBones.push(lb);
    }
    const multiLegs: readonly [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone] = [
      legBones[0]!,
      legBones[1]!,
      legBones[2]!,
      legBones[3]!,
    ];
    const skeleton = new THREE.Skeleton([hip, ...multiLegs]);
    return {
      root: hip,
      hip,
      shin: multiLegs[0],
      foot: multiLegs[1],
      toes: multiLegs[2],
      multiLegs,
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

  const shin = new THREE.Bone();
  shin.name = `knee_${suffix}`;

  const foot = new THREE.Bone();
  foot.name = `ankle_${suffix}`;

  const toes = new THREE.Bone();
  toes.name = `toes_${suffix}`;

  if (locomotion === 'cauda_cobra' || locomotion === 'sereia' || locomotion === 'espiral_energia') {
    shin.position.set(0, -0.24, -0.04);
    foot.position.set(0, -0.24, -0.06);
    toes.position.set(0, -0.2, -0.1);
  } else if (locomotion === 'quadrupede') {
    shin.position.set(sideSign * 0.028, -0.26, 0.095);
    foot.position.set(0, -0.36, -0.105);
    toes.position.set(0, -0.075, 0.085);
  } else if (locomotion === 'ave_reversa') {
    shin.position.set(sideSign * 0.015, -0.32, 0.115);
    foot.position.set(0, -0.52, -0.105);
    toes.position.set(0, -0.08, 0.09);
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

/** Cria a cadeia articulada de 5 vértebras da cauda (tail0..tail4). */
export function createTailBones(maxLength: number, tipDir: Vec3): TailRigBones {
  const step = Math.max(0.06, maxLength / 5);
  const b0 = new THREE.Bone();
  b0.name = 'tail_0';
  b0.position.set(0, 0, 0);

  const b1 = new THREE.Bone();
  b1.name = 'tail_1';
  b1.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);

  const b2 = new THREE.Bone();
  b2.name = 'tail_2';
  b2.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);

  const b3 = new THREE.Bone();
  b3.name = 'tail_3';
  b3.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);

  const b4 = new THREE.Bone();
  b4.name = 'tail_4';
  b4.position.set(tipDir[0] * step, tipDir[1] * step, tipDir[2] * step);

  b0.add(b1);
  b1.add(b2);
  b2.add(b3);
  b3.add(b4);

  const skeleton = new THREE.Skeleton([b0, b1, b2, b3, b4]);
  return { root: b0, chain: [b0, b1, b2, b3, b4], skeleton };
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

  rig.torso.spine.rotation.set(pose.spine.x, pose.spine.y, pose.spine.z);
  rig.torso.chest.rotation.set(pose.chest.x, pose.chest.y, pose.chest.z);
  rig.chestAnchor.rotation.set(
    pose.spine.x + pose.chest.x,
    pose.spine.y + pose.chest.y,
    pose.spine.z + pose.chest.z,
  );

  rig.headAnchor.rotation.set(pose.head.x, pose.head.y, pose.head.z);

  if (rig.armL) applyArmPose(rig.armL, pose.armL);
  if (rig.armR) applyArmPose(rig.armR, pose.armR);

  if (rig.legL) applyLegPose(rig.legL, pose.legL);
  if (rig.legR) applyLegPose(rig.legR, pose.legR);

  if (rig.tail) {
    for (let i = 0; i < 5; i += 1) {
      const b = rig.tail.chain[i]!;
      const e = pose.tail[i]!;
      b.rotation.set(e.x, e.y, e.z);
    }
  }

  if (rig.wings) {
    rig.wings.wingL.rotation.set(pose.wingL.x, pose.wingL.y, pose.wingL.z);
    rig.wings.wingR.rotation.set(pose.wingR.x, pose.wingR.y, pose.wingR.z);
  }
}

function applyArmPose(bones: ArmRigBones, pose: ArmPose): void {
  const s = bones.sideSign;
  bones.shoulder.rotation.set(pose.shoulder.x, pose.shoulder.y, pose.shoulder.z);
  bones.forearm.rotation.set(pose.elbow, 0, 0);
  bones.hand.rotation.set(pose.wrist.x, pose.wrist.y, pose.wrist.z);

  const f = pose.fingers;
  bones.thumb.rotation.set(f.thumb * 0.35, -s * f.thumb * 0.45, -s * f.thumb * 0.55);
  bones.index.rotation.set(-f.spread * 1.2, 0, -s * f.index);
  bones.middle.rotation.set(-f.spread * 0.4, 0, -s * f.middle);
  bones.ring.rotation.set(f.spread * 0.4, 0, -s * f.ring);
  bones.pinky.rotation.set(f.spread * 1.2, 0, -s * f.pinky);
}

function applyLegPose(bones: LegRigBones, pose: LegPose): void {
  const loc = bones.locomotion;
  const s = bones.sideSign;

  if (loc === 'aranha' && bones.multiLegs) {
    // Marcha tetrapodal biológica: pernas (0, 2) e (1, 3) alternam entre apoio firme e passo erguido!
    const p = pose.wavePhase;
    const a = pose.waveAmp;
    bones.hip.rotation.set(0, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const ph = p + (i % 2 === 0 ? 0 : Math.PI) + (i >= 2 ? 0.25 : 0);
      const lift = Math.pow(Math.max(0, Math.cos(ph)), 0.8) * a * 0.36;
      const sweep = Math.sin(ph) * a * 0.34;
      const pitchBias = (1.5 - i) * 0.05 * Math.sin(ph) * a;
      bones.multiLegs[i]!.rotation.set(pitchBias, s * sweep, s * lift);
    }
    return;
  }

  if (loc === 'centopeia' && bones.multiLegs) {
    // Onda metacrônica contínua da frente para trás (i = 0..3) sem arrastar pernas vizinhas!
    const p = pose.wavePhase;
    const a = pose.waveAmp;
    bones.hip.rotation.set(0, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const ph = p - i * 0.95;
      const lift = Math.pow(Math.max(0, Math.cos(ph)), 1.1) * a * 0.4;
      const sweep = Math.sin(ph) * a * 0.42;
      bones.multiLegs[i]!.rotation.set(0, s * sweep, s * lift);
    }
    return;
  }

  if (loc === 'tentaculos' && bones.multiLegs) {
    // 4 tentáculos por lado (= 8 tentáculos independentes!) com ondulação sinuosa própria!
    const p = pose.wavePhase;
    const a = pose.waveAmp;
    bones.hip.rotation.set(0, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const ph = p + i * 1.45;
      bones.multiLegs[i]!.rotation.set(
        Math.sin(ph) * a * 0.36,
        Math.cos(ph * 0.85) * a * 0.3,
        s * (0.08 + Math.sin(ph + 0.8) * a * 0.32),
      );
    }
    return;
  }

  if (loc === 'centauro' && bones.multiLegs) {
    // Centauro: pata dianteira (0->1) e pata traseira (2->3) em trote/galope equino fora de fase!
    const [frontHip, frontKnee, rearHip, rearKnee] = bones.multiLegs;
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

  if (loc === 'cauda_cobra' || loc === 'sereia' || loc === 'espiral_energia') {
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

  if (loc === 'esteira' || loc === 'rodas' || loc === 'flutuante' || loc === 'pods_flutuantes' || loc === 'monoroda') {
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

/** Calcula os limites locais de uma peça (usado na construção de ossos e envelopes de colisão). */
export function computePositionsBounds(positions: Float32Array): { minY: number; maxY: number; minZ: number; maxZ: number } {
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
  return { minY, maxY, minZ, maxZ };
}

/** Mapeia um slot para sua família de rig. */
export function isArmSlot(slot: SlotId): boolean {
  return slot === 'bracoEsquerdo' || slot === 'bracoDireito';
}
