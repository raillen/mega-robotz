// Sistema de Física de Autocolisão de Corpo Inteiro (Whole-Body Capsule Self-Collision Avoidance):
// Detecta em tempo real quando qualquer membro ou acessório (braços superiores/antebraços/armas, pernas/coxas/canelas,
// multi-pernas de aranha/centopeia, patas equinas de centauro, tentáculos do kraken, corpo de cobra, cauda, asas dorsais,
// mochila/dorso, cabeça/focinho/chifres) invade o volume anatômico de outra parte ou do solo, aplicando desvios angulares
// suaves e amortecidos nas juntas em múltiplas iterações Gauss-Seidel para evitar interpenetração de malhas sem tremulação.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
import type { ArmMode } from '../model/customization.ts';
import type { CharacterRig, MeleeWeaponKind, RangedWeaponKind } from './rig.ts';

export interface Capsule3D {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
}

export interface ClosestSegmentResult {
  readonly pointA: Vec3;
  readonly pointB: Vec3;
  readonly s: number;
  readonly t: number;
  readonly distSq: number;
}

export interface CapsuleCollisionResult {
  readonly colliding: boolean;
  /** Profundidade de penetração > 0 quando há colisão (rA + rB - dist). */
  readonly penetration: number;
  /** Distância euclidiana entre os eixos dos segmentos. */
  readonly distance: number;
  /** Normal unitária apontando de B para A (direção para afastar A de B). */
  readonly normal: Vec3;
  readonly pointA: Vec3;
  readonly pointB: Vec3;
}

export interface SelfCollisionReport {
  /** Quantidade de pares anatômicos ativamente desviados neste frame. */
  readonly activeAvoidances: number;
  /** Maior profundidade de penetração detectada antes da resolução (m). */
  readonly maxPenetrationBefore: number;
  /** Soma absoluta das deflexões angulares aplicadas (em graus). */
  readonly totalDeflectionDeg: number;
  /** Nomes legíveis dos pares em desvio ativo (para telemetria/debug). */
  readonly collidingPairs: readonly string[];
}

export interface SelfCollisionState {
  armLZ: number;
  armLX: number;
  elbowL: number;
  armRZ: number;
  armRX: number;
  elbowR: number;
  legLZ: number;
  legLX: number;
  legRZ: number;
  legRX: number;
  headX: number;
  headY: number;
  tailX: number;
  tailY: number;
  wingLY: number;
  wingLZ: number;
  wingRY: number;
  wingRZ: number;
  multiLegL: number[];
  multiLegR: number[];
  multiLegLZ: number[];
  multiLegRZ: number[];
  centauroL: number[]; // [frontZ, frontX, rearZ, rearX]
  centauroR: number[]; // [frontZ, frontX, rearZ, rearX]
  tentacleL: number[];
  tentacleR: number[];
  tentacleLZ: number[];
  tentacleRZ: number[];
  lastReport: SelfCollisionReport;
}

const EMPTY_REPORT: SelfCollisionReport = {
  activeAvoidances: 0,
  maxPenetrationBefore: 0,
  totalDeflectionDeg: 0,
  collidingPairs: [],
};

export function createSelfCollisionState(): SelfCollisionState {
  return {
    armLZ: 0,
    armLX: 0,
    elbowL: 0,
    armRZ: 0,
    armRX: 0,
    elbowR: 0,
    legLZ: 0,
    legLX: 0,
    legRZ: 0,
    legRX: 0,
    headX: 0,
    headY: 0,
    tailX: 0,
    tailY: 0,
    wingLY: 0,
    wingLZ: 0,
    wingRY: 0,
    wingRZ: 0,
    multiLegL: [],
    multiLegR: [],
    multiLegLZ: [],
    multiLegRZ: [],
    centauroL: [0, 0, 0, 0],
    centauroR: [0, 0, 0, 0],
    tentacleL: [],
    tentacleR: [],
    tentacleLZ: [],
    tentacleRZ: [],
    lastReport: EMPTY_REPORT,
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(min, Math.min(max, v));
}

function ensureLength(arr: number[], len: number): void {
  while (arr.length < len) arr.push(0);
  if (arr.length > len) arr.length = len;
}

/**
 * Estima alcance e raio de colisão de um braço conforme o modo personalizado E/OU a arma clássica do catálogo.
 */
export function weaponCollisionProfile(
  mode: ArmMode,
  ranged: RangedWeaponKind = 'none',
  melee: MeleeWeaponKind = 'punho',
): { readonly reach: number; readonly radius: number } {
  let base: { readonly reach: number; readonly radius: number };
  switch (mode) {
    case 'escudo':
      base = { reach: 0.25, radius: 0.15 };
      break;
    case 'martelo':
      base = { reach: 0.43, radius: 0.118 };
      break;
    case 'bazooka':
      base = { reach: 0.38, radius: 0.108 };
      break;
    case 'canhao':
      base = { reach: 0.35, radius: 0.098 };
      break;
    case 'lamina':
      base = { reach: 0.39, radius: 0.088 };
      break;
    case 'serra':
    case 'broca':
      base = { reach: 0.35, radius: 0.094 };
      break;
    case 'pinca':
      base = { reach: 0.29, radius: 0.1 };
      break;
    case 'asa':
      base = { reach: 0.37, radius: 0.095 };
      break;
    case 'pedipalpo':
      base = { reach: 0.25, radius: 0.084 };
      break;
    case 'pata':
      base = { reach: 0.075, radius: 0.066 };
      break;
    default:
      base = { reach: 0.15, radius: 0.074 };
      break;
  }

  // Se o braço estiver em modo padrão, amplia o envelope conforme a arma clássica real da família
  let reach = base.reach;
  let radius = base.radius;
  if (ranged === 'bazooka') {
    reach = Math.max(reach, 0.38);
    radius = Math.max(radius, 0.108);
  } else if (ranged === 'canhao' || ranged === 'explosivo') {
    reach = Math.max(reach, 0.35);
    radius = Math.max(radius, 0.098);
  } else if (ranged === 'rajada') {
    reach = Math.max(reach, 0.31);
    radius = Math.max(radius, 0.088);
  } else if (ranged === 'tiro' || ranged === 'optico') {
    reach = Math.max(reach, 0.27);
    radius = Math.max(radius, 0.082);
  }

  if (melee === 'martelo') {
    reach = Math.max(reach, 0.42);
    radius = Math.max(radius, 0.115);
  } else if (melee === 'lamina') {
    reach = Math.max(reach, 0.38);
    radius = Math.max(radius, 0.086);
  } else if (melee === 'serra' || melee === 'broca') {
    reach = Math.max(reach, 0.34);
    radius = Math.max(radius, 0.092);
  } else if (melee === 'escudo') {
    reach = Math.max(reach, 0.25);
    radius = Math.max(radius, 0.148);
  } else if (melee === 'garra' || melee === 'pinca') {
    reach = Math.max(reach, 0.27);
    radius = Math.max(radius, 0.094);
  }

  return { reach, radius };
}

/**
 * Calcula os pontos mais próximos entre dois segmentos 3D [a0, a1] e [b0, b1] (algoritmo exato de Ericson).
 * Trata corretamente segmentos degenerados (pontos) e paralelos sem gerar NaN.
 */
export function closestPointsBetweenSegments(
  a0: Vec3,
  a1: Vec3,
  b0: Vec3,
  b1: Vec3,
): ClosestSegmentResult {
  const d1x = a1[0] - a0[0];
  const d1y = a1[1] - a0[1];
  const d1z = a1[2] - a0[2];
  const d2x = b1[0] - b0[0];
  const d2y = b1[1] - b0[1];
  const d2z = b1[2] - b0[2];
  const rx = a0[0] - b0[0];
  const ry = a0[1] - b0[1];
  const rz = a0[2] - b0[2];

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  const EPS = 1e-8;
  let s = 0;
  let t = 0;

  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const pAx = a0[0] + d1x * s;
  const pAy = a0[1] + d1y * s;
  const pAz = a0[2] + d1z * s;
  const pBx = b0[0] + d2x * t;
  const pBy = b0[1] + d2y * t;
  const pBz = b0[2] + d2z * t;

  const dx = pAx - pBx;
  const dy = pAy - pBy;
  const dz = pAz - pBz;

  return {
    pointA: [pAx, pAy, pAz],
    pointB: [pBx, pBy, pBz],
    s,
    t,
    distSq: dx * dx + dy * dy + dz * dz,
  };
}

/**
 * Testa interpenetração entre duas cápsulas 3D anatômicas.
 * Retorna normal apontando de B para A e profundidade exata de penetração.
 */
export function detectCapsuleCollision(capA: Capsule3D, capB: Capsule3D): CapsuleCollisionResult {
  const cp = closestPointsBetweenSegments(capA.a, capA.b, capB.a, capB.b);
  const dist = Math.sqrt(Math.max(0, cp.distSq));
  const sumR = capA.radius + capB.radius;
  const penetration = sumR - dist;

  let nx = 1;
  let ny = 0;
  let nz = 0;
  if (dist > 1e-6) {
    const inv = 1 / dist;
    nx = (cp.pointA[0] - cp.pointB[0]) * inv;
    ny = (cp.pointA[1] - cp.pointB[1]) * inv;
    nz = (cp.pointA[2] - cp.pointB[2]) * inv;
  } else {
    const midAx = (capA.a[0] + capA.b[0]) * 0.5;
    const midBx = (capB.a[0] + capB.b[0]) * 0.5;
    nx = midAx >= midBx ? 1 : -1;
  }

  return {
    colliding: penetration > 1e-4,
    penetration: Math.max(0, penetration),
    distance: dist,
    normal: [nx, ny, nz],
    pointA: cp.pointA,
    pointB: cp.pointB,
  };
}

// Vetores temporários reutilizáveis (mínimo de alocações por frame)
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();

function worldPos(obj: THREE.Object3D, out: THREE.Vector3): Vec3 {
  obj.getWorldPosition(out);
  return [out.x, out.y, out.z];
}

function offsetWorld(obj: THREE.Object3D, localOffset: Vec3, out: THREE.Vector3): Vec3 {
  out.set(localOffset[0], localOffset[1], localOffset[2]);
  obj.localToWorld(out);
  return [out.x, out.y, out.z];
}

function decayArray(arr: number[], keep: number): void {
  for (let i = 0; i < arr.length; i += 1) {
    arr[i] = (arr[i] ?? 0) * keep;
  }
}

/** Suavização assimétrica: responde rápido ao bloquear penetração (attack) e relaxa suavemente (release). */
function smoothAsymmetric(current: number, target: number, attackBlend: number, releaseBlend: number): number {
  const b = Math.abs(target) > Math.abs(current) ? attackBlend : releaseBlend;
  const next = current + (target - current) * b;
  return Number.isFinite(next) ? next : 0;
}

/**
 * Executa a resolução física iterativa de autocolisão de corpo inteiro diretamente sobre o rig vivo após `applyPoseToRig`.
 * Cobre braços (superior + antebraço/arma + cotovelo), pernas (todos os perfis), patas equinas de centauro,
 * multi-pernas (aranha/centopeia), tentáculos (kraken), corpo vertebral de cobra, cauda, asas, dorso/mochila,
 * cabeça/focinho/chifres e contato com o plano do solo.
 */
export function resolveRigSelfCollisions(
  rig: CharacterRig,
  state: SelfCollisionState,
  dt: number,
  enabled = true,
): SelfCollisionReport {
  const safeDt = clamp(dt, 0.001, 0.05);
  const attackBlend = 1 - Math.exp(-42 * safeDt);
  const releaseBlend = 1 - Math.exp(-14 * safeDt);
  const keep = 1 - releaseBlend;

  if (!enabled) {
    state.armLZ *= keep;
    state.armLX *= keep;
    state.elbowL *= keep;
    state.armRZ *= keep;
    state.armRX *= keep;
    state.elbowR *= keep;
    state.legLZ *= keep;
    state.legLX *= keep;
    state.legRZ *= keep;
    state.legRX *= keep;
    state.headX *= keep;
    state.headY *= keep;
    state.tailX *= keep;
    state.tailY *= keep;
    state.wingLY *= keep;
    state.wingLZ *= keep;
    state.wingRY *= keep;
    state.wingRZ *= keep;
    decayArray(state.multiLegL, keep);
    decayArray(state.multiLegR, keep);
    decayArray(state.multiLegLZ, keep);
    decayArray(state.multiLegRZ, keep);
    decayArray(state.centauroL, keep);
    decayArray(state.centauroR, keep);
    decayArray(state.tentacleL, keep);
    decayArray(state.tentacleR, keep);
    decayArray(state.tentacleLZ, keep);
    decayArray(state.tentacleRZ, keep);
    state.lastReport = EMPTY_REPORT;
    return EMPTY_REPORT;
  }

  // Dimensões dinâmicas reais do robô (proporções, blindagem, corpo horizontal e alcance real das armas equipadas)
  const dim = rig.dimensions;
  const wpL = weaponCollisionProfile(rig.context.leftArmMode, rig.context.rangedLeft, rig.context.meleeLeft);
  const wpR = weaponCollisionProfile(rig.context.rightArmMode, rig.context.rangedRight, rig.context.meleeRight);
  const torsoRadius = clamp(dim?.torsoRadius ?? 0.15, 0.08, 0.45);
  const torsoWidth = clamp(dim?.torsoWidth ?? torsoRadius * 1.15, torsoRadius, 0.55);
  const torsoDepth = clamp(dim?.torsoDepth ?? torsoRadius * 1.1, torsoRadius, 0.65);
  const headRadius = clamp(dim?.headRadius ?? 0.152, 0.08, 0.4);
  const headHeight = clamp(dim?.headHeight ?? 0.23, 0.12, 0.55);
  const headSnoutOffset = clamp(dim?.headSnoutOffset ?? 0, 0, 0.32);
  const armRadiusL = clamp(dim?.armRadiusL ?? wpL.radius, 0.045, 0.28);
  const armRadiusR = clamp(dim?.armRadiusR ?? wpR.radius, 0.045, 0.28);
  const weaponReachL = clamp(dim?.weaponReachL ?? wpL.reach, 0.1, 0.72);
  const weaponReachR = clamp(dim?.weaponReachR ?? wpR.reach, 0.1, 0.72);
  const legRadius = clamp(dim?.legRadius ?? 0.072, 0.045, 0.24);
  const wingSpan = clamp(dim?.wingSpan ?? 0.42, 0.22, 1.1);
  const hasBackPod = dim?.hasBackPod ?? (rig.backPodAnchor !== undefined || rig.context.backPodType !== 'nenhum');
  const backPodRadius = clamp(dim?.backPodRadius ?? 0.115, 0.06, 0.3);

  const lp = rig.context.locomotionProfile;
  const bp = rig.context.bodyPlan;
  const multiL = rig.legL?.multiLegs;
  const multiR = rig.legR?.multiLegs;
  const tentL = rig.legL?.tentacleChains;
  const tentR = rig.legR?.tentacleChains;
  const snakeChain = rig.legL?.snakeChain ?? rig.legR?.snakeChain;

  const isCentauro =
    lp === 'centauro' &&
    Boolean(multiL && multiL.length >= 4 && multiR && multiR.length >= 4);
  const isSideMultiLeg =
    !isCentauro &&
    !tentL &&
    !tentR &&
    Boolean(multiL && multiL.length > 0 && multiR && multiR.length > 0);
  const hasPairedLegs =
    Boolean(rig.legL && rig.legR) &&
    !isCentauro &&
    !isSideMultiLeg &&
    !tentL &&
    !tentR &&
    !snakeChain &&
    lp !== 'aranha' &&
    lp !== 'centopeia' &&
    lp !== 'centauro' &&
    lp !== 'tentaculos' &&
    lp !== 'cobra' &&
    lp !== 'flutuante';

  // Salva rotações base avaliadas pela animação neste frame
  const baseArmLZ = rig.armL?.shoulder.rotation.z ?? 0;
  const baseArmLX = rig.armL?.shoulder.rotation.x ?? 0;
  const baseElbowL = rig.armL?.forearm.rotation.x ?? 0;
  const baseArmRZ = rig.armR?.shoulder.rotation.z ?? 0;
  const baseArmRX = rig.armR?.shoulder.rotation.x ?? 0;
  const baseElbowR = rig.armR?.forearm.rotation.x ?? 0;

  const baseLegLZ = rig.legL?.hip.rotation.z ?? 0;
  const baseLegLX = rig.legL?.hip.rotation.x ?? 0;
  const baseLegRZ = rig.legR?.hip.rotation.z ?? 0;
  const baseLegRX = rig.legR?.hip.rotation.x ?? 0;

  const baseHeadX = rig.headAnchor.rotation.x;
  const baseHeadY = rig.headAnchor.rotation.y;

  const baseTailX = rig.tail
    ? [
        rig.tail.chain[0].rotation.x,
        rig.tail.chain[1].rotation.x,
        rig.tail.chain[2].rotation.x,
        rig.tail.chain[3].rotation.x,
        rig.tail.chain[4].rotation.x,
      ]
    : null;
  const baseTailY = rig.tail
    ? [
        rig.tail.chain[0].rotation.y,
        rig.tail.chain[1].rotation.y,
        rig.tail.chain[2].rotation.y,
        rig.tail.chain[3].rotation.y,
        rig.tail.chain[4].rotation.y,
      ]
    : null;

  const baseWingLY = rig.wings?.wingL.rotation.y ?? 0;
  const baseWingLZ = rig.wings?.wingL.rotation.z ?? 0;
  const baseWingRY = rig.wings?.wingR.rotation.y ?? 0;
  const baseWingRZ = rig.wings?.wingR.rotation.z ?? 0;

  const baseMultiLY = isSideMultiLeg && multiL ? multiL.map((b) => b.rotation.y) : null;
  const baseMultiRY = isSideMultiLeg && multiR ? multiR.map((b) => b.rotation.y) : null;
  const baseMultiLZ = isSideMultiLeg && multiL ? multiL.map((b) => b.rotation.z) : null;
  const baseMultiRZ = isSideMultiLeg && multiR ? multiR.map((b) => b.rotation.z) : null;

  const baseCentauroL =
    isCentauro && multiL
      ? [multiL[0]!.rotation.z, multiL[0]!.rotation.x, multiL[2]!.rotation.z, multiL[2]!.rotation.x]
      : null;
  const baseCentauroR =
    isCentauro && multiR
      ? [multiR[0]!.rotation.z, multiR[0]!.rotation.x, multiR[2]!.rotation.z, multiR[2]!.rotation.x]
      : null;

  const baseTentLY = tentL ? tentL.map((c) => c[0].rotation.y) : null;
  const baseTentRY = tentR ? tentR.map((c) => c[0].rotation.y) : null;
  const baseTentLZ = tentL ? tentL.map((c) => c[0].rotation.z) : null;
  const baseTentRZ = tentR ? tentR.map((c) => c[0].rotation.z) : null;

  let targetArmLZ = 0;
  let targetArmLX = 0;
  let targetElbowL = 0;
  let targetArmRZ = 0;
  let targetArmRX = 0;
  let targetElbowR = 0;
  let targetLegLZ = 0;
  let targetLegLX = 0;
  let targetLegRZ = 0;
  let targetLegRX = 0;
  let targetHeadX = 0;
  let targetHeadY = 0;
  let targetTailX = 0;
  let targetTailY = 0;
  let targetWingLY = 0;
  let targetWingLZ = 0;
  let targetWingRY = 0;
  let targetWingRZ = 0;

  const targetMultiLY = baseMultiLY ? new Array<number>(baseMultiLY.length).fill(0) : null;
  const targetMultiRY = baseMultiRY ? new Array<number>(baseMultiRY.length).fill(0) : null;
  const targetMultiLZ = baseMultiLZ ? new Array<number>(baseMultiLZ.length).fill(0) : null;
  const targetMultiRZ = baseMultiRZ ? new Array<number>(baseMultiRZ.length).fill(0) : null;
  const targetCentauroL = baseCentauroL ? [0, 0, 0, 0] : null;
  const targetCentauroR = baseCentauroR ? [0, 0, 0, 0] : null;
  const targetTentLY = baseTentLY ? new Array<number>(baseTentLY.length).fill(0) : null;
  const targetTentRY = baseTentRY ? new Array<number>(baseTentRY.length).fill(0) : null;
  const targetTentLZ = baseTentLZ ? new Array<number>(baseTentLZ.length).fill(0) : null;
  const targetTentRZ = baseTentRZ ? new Array<number>(baseTentRZ.length).fill(0) : null;

  const collidingPairsSet = new Set<string>();
  let maxPenetrationBefore = 0;

  const recordHit = (iter: number, pen: number, label: string): void => {
    if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, pen);
    collidingPairsSet.add(label);
  };

  // 4 iterações Gauss-Seidel para convergência completa em toda a cadeia corporal
  for (let iter = 0; iter < 4; iter += 1) {
    if (rig.armL) {
      rig.armL.shoulder.rotation.z = baseArmLZ + targetArmLZ;
      rig.armL.shoulder.rotation.x = baseArmLX + targetArmLX;
      rig.armL.forearm.rotation.x = baseElbowL + targetElbowL;
    }
    if (rig.armR) {
      rig.armR.shoulder.rotation.z = baseArmRZ + targetArmRZ;
      rig.armR.shoulder.rotation.x = baseArmRX + targetArmRX;
      rig.armR.forearm.rotation.x = baseElbowR + targetElbowR;
    }
    if (hasPairedLegs) {
      if (rig.legL) {
        rig.legL.hip.rotation.z = baseLegLZ + targetLegLZ;
        rig.legL.hip.rotation.x = baseLegLX + targetLegLX;
      }
      if (rig.legR) {
        rig.legR.hip.rotation.z = baseLegRZ + targetLegRZ;
        rig.legR.hip.rotation.x = baseLegRX + targetLegRX;
      }
    }
    rig.headAnchor.rotation.x = baseHeadX + targetHeadX;
    rig.headAnchor.rotation.y = baseHeadY + targetHeadY;

    if (rig.tail && baseTailX && baseTailY) {
      const weights = [0.24, 0.28, 0.24, 0.15, 0.09];
      for (let i = 0; i < 5; i += 1) {
        const bone = rig.tail.chain[i];
        if (!bone) continue;
        bone.rotation.x = baseTailX[i]! + targetTailX * weights[i]!;
        bone.rotation.y = baseTailY[i]! + targetTailY * weights[i]!;
      }
    }
    if (rig.wings) {
      rig.wings.wingL.rotation.y = baseWingLY + targetWingLY;
      rig.wings.wingL.rotation.z = baseWingLZ + targetWingLZ;
      rig.wings.wingR.rotation.y = baseWingRY + targetWingRY;
      rig.wings.wingR.rotation.z = baseWingRZ + targetWingRZ;
    }
    if (isSideMultiLeg && multiL && baseMultiLY && baseMultiLZ && targetMultiLY && targetMultiLZ) {
      for (let i = 0; i < multiL.length; i += 1) {
        multiL[i]!.rotation.y = baseMultiLY[i]! + targetMultiLY[i]!;
        multiL[i]!.rotation.z = baseMultiLZ[i]! + targetMultiLZ[i]!;
      }
    }
    if (isSideMultiLeg && multiR && baseMultiRY && baseMultiRZ && targetMultiRY && targetMultiRZ) {
      for (let i = 0; i < multiR.length; i += 1) {
        multiR[i]!.rotation.y = baseMultiRY[i]! + targetMultiRY[i]!;
        multiR[i]!.rotation.z = baseMultiRZ[i]! + targetMultiRZ[i]!;
      }
    }
    if (isCentauro && multiL && multiR && baseCentauroL && baseCentauroR && targetCentauroL && targetCentauroR) {
      multiL[0]!.rotation.z = baseCentauroL[0]! + targetCentauroL[0]!;
      multiL[0]!.rotation.x = baseCentauroL[1]! + targetCentauroL[1]!;
      multiL[2]!.rotation.z = baseCentauroL[2]! + targetCentauroL[2]!;
      multiL[2]!.rotation.x = baseCentauroL[3]! + targetCentauroL[3]!;
      multiR[0]!.rotation.z = baseCentauroR[0]! + targetCentauroR[0]!;
      multiR[0]!.rotation.x = baseCentauroR[1]! + targetCentauroR[1]!;
      multiR[2]!.rotation.z = baseCentauroR[2]! + targetCentauroR[2]!;
      multiR[2]!.rotation.x = baseCentauroR[3]! + targetCentauroR[3]!;
    }
    if (tentL && baseTentLY && baseTentLZ && targetTentLY && targetTentLZ) {
      for (let i = 0; i < tentL.length; i += 1) {
        tentL[i]![0].rotation.y = baseTentLY[i]! + targetTentLY[i]!;
        tentL[i]![0].rotation.z = baseTentLZ[i]! + targetTentLZ[i]!;
      }
    }
    if (tentR && baseTentRY && baseTentRZ && targetTentRY && targetTentRZ) {
      for (let i = 0; i < tentR.length; i += 1) {
        tentR[i]![0].rotation.y = baseTentRY[i]! + targetTentRY[i]!;
        tentR[i]![0].rotation.z = baseTentRZ[i]! + targetTentRZ[i]!;
      }
    }

    rig.root.updateMatrixWorld(true);

    // 1. Cápsulas do núcleo: tronco (+ largura peitoral + casco horizontal + segmentos centopeia), cabeça/focinho e módulo dorsal
    const pelvisPt = worldPos(rig.pelvisAnchor, _v0);
    const chestPt = worldPos(rig.chestAnchor, _v1);
    const isQuadBody = bp === 'quadrupede';
    const torsoCaps: Capsule3D[] = [
      { a: pelvisPt, b: chestPt, radius: isQuadBody ? Math.max(0.085, torsoRadius * 0.66) : torsoRadius },
    ];

    if (!isQuadBody && torsoWidth > torsoRadius * 1.15) {
      const halfSpan = Math.max(0.05, torsoWidth * 0.56);
      const chestL = offsetWorld(rig.chestAnchor, [-halfSpan, 0.03, 0], _v0);
      const chestR = offsetWorld(rig.chestAnchor, [halfSpan, 0.03, 0], _v1);
      torsoCaps.push({ a: chestL, b: chestR, radius: Math.max(0.085, torsoRadius * 0.72) });
    }

    if (
      bp === 'aranha' ||
      bp === 'centauro' ||
      bp === 'tanque' ||
      lp === 'tanque' ||
      lp === 'centauro'
    ) {
      const hullHalfZ = Math.max(0.18, torsoDepth * 0.85);
      const hullBack = offsetWorld(rig.pelvisAnchor, [0, 0.02, -hullHalfZ], _v0);
      const hullFront = offsetWorld(rig.pelvisAnchor, [0, 0.02, hullHalfZ], _v1);
      torsoCaps.push({ a: hullBack, b: hullFront, radius: Math.max(0.11, torsoRadius * 0.92) });
    }

    if (rig.torso.segments && rig.torso.segments.length >= 2) {
      for (let i = 0; i < rig.torso.segments.length - 1; i += 1) {
        const sA = worldPos(rig.torso.segments[i]!, _v0);
        const sB = worldPos(rig.torso.segments[i + 1]!, _v1);
        torsoCaps.push({ a: sA, b: sB, radius: Math.max(0.11, torsoRadius * 0.86) });
      }
    }

    const headBase = worldPos(rig.headAnchor, _v2);
    rig.headAnchor.getWorldQuaternion(_quat);
    _dir.set(0, headHeight, 0.015).applyQuaternion(_quat);
    const headTop: Vec3 = [headBase[0] + _dir.x, headBase[1] + _dir.y, headBase[2] + _dir.z];
    const headCap: Capsule3D = { a: headBase, b: headTop, radius: headRadius };
    const headCaps: Capsule3D[] = [headCap];
    if (headSnoutOffset > 0.04) {
      const snoutA = offsetWorld(rig.headAnchor, [0, headHeight * 0.48, headRadius * 0.3], _v0);
      const snoutB = offsetWorld(rig.headAnchor, [0, headHeight * 0.42, headRadius * 0.45 + headSnoutOffset], _v1);
      headCaps.push({ a: snoutA, b: snoutB, radius: Math.max(0.058, headRadius * 0.56) });
    }

    const backPodCaps: Capsule3D[] = [];
    if (hasBackPod) {
      if (rig.backPodAnchor) {
        const bpA = offsetWorld(rig.backPodAnchor, [0, -0.08, -0.02], _v0);
        const bpB = offsetWorld(rig.backPodAnchor, [0, 0.1, -0.06], _v1);
        backPodCaps.push({ a: bpA, b: bpB, radius: backPodRadius });
        if (rig.context.hasDorsalCannon) {
          for (const side of [-1, 1]) {
            const x = side * 0.096;
            const riserBase = offsetWorld(rig.backPodAnchor, [x, 0.04, -0.06], _v0);
            const riserTop = offsetWorld(rig.backPodAnchor, [x, 0.3, -0.05], _v1);
            const barrelTip = offsetWorld(rig.backPodAnchor, [x, 0.42, 0.34], _v2);
            backPodCaps.push({ a: riserBase, b: riserTop, radius: 0.046 });
            backPodCaps.push({ a: riserTop, b: barrelTip, radius: 0.044 });
          }
        }
      } else {
        const dorsalRef = rig.dorsalAnchor ?? rig.chestAnchor;
        const bpA = offsetWorld(dorsalRef, [0, -0.05, -torsoRadius - backPodRadius * 0.65], _v0);
        const bpB = offsetWorld(dorsalRef, [0, 0.1, -torsoRadius - backPodRadius * 0.72], _v1);
        backPodCaps.push({ a: bpA, b: bpB, radius: backPodRadius });
      }
    }

    // Cabeça / focinho / chifres vs módulo dorsal (incluindo torres/canos do canhão dorsal) e tronco
    for (const bpCap of backPodCaps) {
      const hitHeadPod = detectCapsuleCollision(headCap, bpCap);
      if (hitHeadPod.colliding && hitHeadPod.penetration > 0.014) {
        recordHit(iter, hitHeadPod.penetration, 'Cabeça ↔ Dorso');
        targetHeadX = clamp(targetHeadX + hitHeadPod.penetration * 1.9, -0.35, 0.35);
      }
    }
    if (headCaps.length > 1) {
      const snoutCap = headCaps[1]!;
      const hitSnoutTorso = detectCapsuleCollision(snoutCap, torsoCaps[0]!);
      if (hitSnoutTorso.colliding && hitSnoutTorso.penetration > 0.015) {
        recordHit(iter, hitSnoutTorso.penetration, 'Cabeça ↔ Tronco');
        targetHeadX = clamp(targetHeadX - hitSnoutTorso.penetration * 2.1, -0.4, 0.35);
      }
    }

    // 2. Cápsulas dos braços (superior + antebraço/arma ou pata dianteira)
    const isLeftPaw = rig.context.leftArmMode === 'pata';
    const isRightPaw = rig.context.rightArmMode === 'pata';
    let armLUpper: Capsule3D | null = null;
    let armLLower: Capsule3D | null = null;
    if (rig.armL) {
      const sh = worldPos(rig.armL.shoulder, _v0);
      const elb = worldPos(rig.armL.forearm, _v1);
      const tipLocal: Vec3 =
        rig.context.leftArmMode === 'bazooka'
          ? [0, -0.05, weaponReachL]
          : isLeftPaw
            ? [0, -Math.min(weaponReachL, 0.075), 0.025]
            : [0, -weaponReachL, 0.03];
      const handTip = offsetWorld(rig.armL.hand, tipLocal, _v2);
      armLUpper = { a: sh, b: elb, radius: Math.max(0.05, armRadiusL * (isLeftPaw ? 0.68 : 0.78)) };
      armLLower = { a: elb, b: handTip, radius: isLeftPaw ? Math.min(armRadiusL, 0.068) : armRadiusL };
    }

    let armRUpper: Capsule3D | null = null;
    let armRLower: Capsule3D | null = null;
    if (rig.armR) {
      const sh = worldPos(rig.armR.shoulder, _v0);
      const elb = worldPos(rig.armR.forearm, _v1);
      const tipLocal: Vec3 =
        rig.context.rightArmMode === 'bazooka'
          ? [0, -0.05, weaponReachR]
          : isRightPaw
            ? [0, -Math.min(weaponReachR, 0.075), 0.025]
            : [0, -weaponReachR, 0.03];
      const handTip = offsetWorld(rig.armR.hand, tipLocal, _v2);
      armRUpper = { a: sh, b: elb, radius: Math.max(0.05, armRadiusR * (isRightPaw ? 0.68 : 0.78)) };
      armRLower = { a: elb, b: handTip, radius: isRightPaw ? Math.min(armRadiusR, 0.068) : armRadiusR };
    }

    // 3. Braço Esquerdo (superior + antebraço/arma) vs Tronco, Cabeça/Focinho, Dorso e Solo
    if (armLLower && armLUpper) {
      for (const tCap of torsoCaps) {
        const hitLower = detectCapsuleCollision(armLLower, tCap);
        if (hitLower.colliding && hitLower.penetration > (isLeftPaw ? 0.026 : 0.022)) {
          recordHit(iter, hitLower.penetration, 'Braço Esq. ↔ Tronco');
          if (isLeftPaw) {
            targetArmLZ = clamp(targetArmLZ + hitLower.penetration * 1.65, -0.1, 0.42);
          } else {
            targetArmLZ = clamp(targetArmLZ + hitLower.penetration * 2.95, -0.25, 1.15);
            targetArmLX = clamp(targetArmLX - hitLower.penetration * 0.65, -0.7, 0.55);
            targetElbowL = clamp(targetElbowL + hitLower.penetration * 1.15, -0.55, 0.6);
          }
        }
        const hitUpper = detectCapsuleCollision(armLUpper, tCap);
        if (hitUpper.colliding && hitUpper.penetration > 0.068) {
          recordHit(iter, hitUpper.penetration, 'Ombro Esq. ↔ Tronco');
          targetArmLZ = clamp(targetArmLZ + (hitUpper.penetration - 0.04) * (isLeftPaw ? 1.4 : 2.2), -0.25, isLeftPaw ? 0.38 : 1.15);
        }
      }
      for (const hCap of headCaps) {
        const hitHead = detectCapsuleCollision(armLLower, hCap);
        if (hitHead.colliding && hitHead.penetration > 0.015) {
          recordHit(iter, hitHead.penetration, 'Braço Esq. ↔ Cabeça');
          targetArmLZ = clamp(targetArmLZ + hitHead.penetration * (isLeftPaw ? 1.8 : 3.15), -0.25, isLeftPaw ? 0.5 : 1.15);
          if (!isLeftPaw) {
            targetElbowL = clamp(targetElbowL + hitHead.penetration * 0.9, -0.55, 0.6);
          }
          targetHeadY = clamp(targetHeadY - hitHead.penetration * 0.65, -0.22, 0.22);
        }
      }
      for (const bpCap of backPodCaps) {
        const hitPod = detectCapsuleCollision(armLLower, bpCap);
        if (hitPod.colliding && hitPod.penetration > 0.02) {
          recordHit(iter, hitPod.penetration, 'Braço Esq. ↔ Dorso');
          targetArmLZ = clamp(targetArmLZ + hitPod.penetration * 2.55, -0.25, 1.15);
          targetArmLX = clamp(targetArmLX - hitPod.penetration * 1.15, -0.7, 0.55);
        }
      }
      if (isLeftPaw) {
        // Pata dianteira apoia no solo (y ≈ 0): só alivia se afundar claramente abaixo do piso, sem arremessar no ar!
        if (armLLower.b[1] < -0.035) {
          const floorPen = -0.035 - armLLower.b[1];
          recordHit(iter, floorPen, 'Braço Esq. ↔ Solo');
          targetElbowL = clamp(targetElbowL - floorPen * 1.35, -0.42, 0);
        }
      } else {
        const armFloorLimit = rig.context.locomotionProfile === 'aranha' || rig.context.locomotionProfile === 'macaco' ? -0.015 : 0.0;
        if (armLLower.b[1] < armFloorLimit) {
          const floorPen = armFloorLimit - armLLower.b[1];
          recordHit(iter, floorPen, 'Braço Esq. ↔ Solo');
          targetArmLX = clamp(targetArmLX - floorPen * 2.6, -0.8, 0.55);
          targetElbowL = clamp(targetElbowL - floorPen * 1.85, -0.88, 0.55);
        }
      }
    }

    // 4. Braço Direito (superior + antebraço/arma) vs Tronco, Cabeça/Focinho, Dorso e Solo
    if (armRLower && armRUpper) {
      for (const tCap of torsoCaps) {
        const hitLower = detectCapsuleCollision(armRLower, tCap);
        if (hitLower.colliding && hitLower.penetration > (isRightPaw ? 0.026 : 0.022)) {
          recordHit(iter, hitLower.penetration, 'Braço Dir. ↔ Tronco');
          if (isRightPaw) {
            targetArmRZ = clamp(targetArmRZ - hitLower.penetration * 1.65, -0.42, 0.1);
          } else {
            targetArmRZ = clamp(targetArmRZ - hitLower.penetration * 2.95, -1.15, 0.25);
            targetArmRX = clamp(targetArmRX - hitLower.penetration * 0.65, -0.7, 0.55);
            targetElbowR = clamp(targetElbowR + hitLower.penetration * 1.15, -0.55, 0.6);
          }
        }
        const hitUpper = detectCapsuleCollision(armRUpper, tCap);
        if (hitUpper.colliding && hitUpper.penetration > 0.068) {
          recordHit(iter, hitUpper.penetration, 'Ombro Dir. ↔ Tronco');
          targetArmRZ = clamp(targetArmRZ - (hitUpper.penetration - 0.04) * (isRightPaw ? 1.4 : 2.2), isRightPaw ? -0.38 : -1.15, 0.25);
        }
      }
      for (const hCap of headCaps) {
        const hitHead = detectCapsuleCollision(armRLower, hCap);
        if (hitHead.colliding && hitHead.penetration > 0.015) {
          recordHit(iter, hitHead.penetration, 'Braço Dir. ↔ Cabeça');
          targetArmRZ = clamp(targetArmRZ - hitHead.penetration * (isRightPaw ? 1.8 : 3.15), isRightPaw ? -0.5 : -1.15, 0.25);
          if (!isRightPaw) {
            targetElbowR = clamp(targetElbowR + hitHead.penetration * 0.9, -0.55, 0.6);
          }
          targetHeadY = clamp(targetHeadY + hitHead.penetration * 0.65, -0.22, 0.22);
        }
      }
      for (const bpCap of backPodCaps) {
        const hitPod = detectCapsuleCollision(armRLower, bpCap);
        if (hitPod.colliding && hitPod.penetration > 0.02) {
          recordHit(iter, hitPod.penetration, 'Braço Dir. ↔ Dorso');
          targetArmRZ = clamp(targetArmRZ - hitPod.penetration * 2.55, -1.15, 0.25);
          targetArmRX = clamp(targetArmRX - hitPod.penetration * 1.15, -0.7, 0.55);
        }
      }
      if (isRightPaw) {
        if (armRLower.b[1] < -0.035) {
          const floorPen = -0.035 - armRLower.b[1];
          recordHit(iter, floorPen, 'Braço Dir. ↔ Solo');
          targetElbowR = clamp(targetElbowR - floorPen * 1.35, -0.42, 0);
        }
      } else {
        const armFloorLimit = rig.context.locomotionProfile === 'aranha' || rig.context.locomotionProfile === 'macaco' ? -0.015 : 0.0;
        if (armRLower.b[1] < armFloorLimit) {
          const floorPen = armFloorLimit - armRLower.b[1];
          recordHit(iter, floorPen, 'Braço Dir. ↔ Solo');
          targetArmRX = clamp(targetArmRX - floorPen * 2.6, -0.8, 0.55);
          targetElbowR = clamp(targetElbowR - floorPen * 1.85, -0.88, 0.55);
        }
      }
    }

    // 5. Braço Esquerdo vs Braço Direito (evita armas/escudos/punhos se cruzarem)
    if (armLLower && armRLower) {
      const hitArms = detectCapsuleCollision(armLLower, armRLower);
      if (hitArms.colliding && hitArms.penetration > 0.015) {
        recordHit(iter, hitArms.penetration, 'Braço Esq. ↔ Braço Dir.');
        const push = hitArms.penetration * 2.45;
        targetArmLZ = clamp(targetArmLZ + push, -0.25, 1.15);
        targetArmRZ = clamp(targetArmRZ - push, -1.15, 0.25);
      }
    }

    // 6. Pernas pareadas (bípede, ave, macaco, mola, foguete, rodas, aquático, voo_alado, tanque, quadrúpede)
    let legLCaps: Capsule3D[] = [];
    let legRCaps: Capsule3D[] = [];
    if (hasPairedLegs && rig.legL && rig.legR) {
      const hipL = worldPos(rig.legL.hip, _v0);
      const kneeL = worldPos(rig.legL.shin, _v1);
      const footL = worldPos(rig.legL.foot, _v2);
      const hipR = worldPos(rig.legR.hip, _v3);
      const kneeR = worldPos(rig.legR.shin, _v0);
      const footR = worldPos(rig.legR.foot, _v1);

      const thighL: Capsule3D = { a: hipL, b: kneeL, radius: legRadius * 1.05 };
      const shinL: Capsule3D = { a: kneeL, b: footL, radius: legRadius * 0.94 };
      const thighR: Capsule3D = { a: hipR, b: kneeR, radius: legRadius * 1.05 };
      const shinR: Capsule3D = { a: kneeR, b: footR, radius: legRadius * 0.94 };
      legLCaps = [thighL, shinL];
      legRCaps = [thighR, shinR];

      // Perna Esq. vs Perna Dir. (coxa e canela)
      for (const cL of legLCaps) {
        for (const cR of legRCaps) {
          const hitLegs = detectCapsuleCollision(cL, cR);
          if (hitLegs.colliding && hitLegs.penetration > 0.018) {
            recordHit(iter, hitLegs.penetration, 'Perna Esq. ↔ Perna Dir.');
            const push = hitLegs.penetration * 2.05;
            targetLegLZ = clamp(targetLegLZ + push, -0.15, 0.7);
            targetLegRZ = clamp(targetLegRZ - push, -0.7, 0.15);
          }
        }
      }

      // Canelas vs Tronco e Dorso (evita chute alto ou agachamento extremo atravessar blindagem)
      for (const tCap of torsoCaps) {
        const hitShinL = detectCapsuleCollision(shinL, tCap);
        if (hitShinL.colliding && hitShinL.penetration > 0.018) {
          recordHit(iter, hitShinL.penetration, 'Perna Esq. ↔ Tronco');
          targetLegLZ = clamp(targetLegLZ + hitShinL.penetration * 1.85, -0.15, 0.7);
          targetLegLX = clamp(targetLegLX + hitShinL.penetration * 1.1, -0.55, 0.55);
        }
        const hitShinR = detectCapsuleCollision(shinR, tCap);
        if (hitShinR.colliding && hitShinR.penetration > 0.018) {
          recordHit(iter, hitShinR.penetration, 'Perna Dir. ↔ Tronco');
          targetLegRZ = clamp(targetLegRZ - hitShinR.penetration * 1.85, -0.7, 0.15);
          targetLegRX = clamp(targetLegRX + hitShinR.penetration * 1.1, -0.55, 0.55);
        }
      }
      for (const bpCap of backPodCaps) {
        const hitBackL = detectCapsuleCollision(shinL, bpCap);
        if (hitBackL.colliding && hitBackL.penetration > 0.018) {
          recordHit(iter, hitBackL.penetration, 'Perna Esq. ↔ Dorso');
          targetLegLX = clamp(targetLegLX - hitBackL.penetration * 2.1, -0.65, 0.55);
        }
        const hitBackR = detectCapsuleCollision(shinR, bpCap);
        if (hitBackR.colliding && hitBackR.penetration > 0.018) {
          recordHit(iter, hitBackR.penetration, 'Perna Dir. ↔ Dorso');
          targetLegRX = clamp(targetLegRX - hitBackR.penetration * 2.1, -0.65, 0.55);
        }
      }

      // Contato com o solo (impede o pé de afundar abaixo do piso em poses inclinadas)
      const footFloorLimit = isQuadBody ? -0.025 : 0.012;
      if (footL[1] < footFloorLimit) {
        const floorPen = footFloorLimit - footL[1];
        recordHit(iter, floorPen, 'Perna Esq. ↔ Solo');
        targetLegLX = clamp(targetLegLX - floorPen * (isQuadBody ? 1.1 : 1.8), -0.6, 0.55);
      }
      if (footR[1] < footFloorLimit) {
        const floorPen = footFloorLimit - footR[1];
        recordHit(iter, floorPen, 'Perna Dir. ↔ Solo');
        targetLegRX = clamp(targetLegRX - floorPen * (isQuadBody ? 1.1 : 1.8), -0.6, 0.55);
      }

      // Braços (incluindo armas cruzando o corpo) vs ambas as pernas
      const sameSideArmLegThresh = rig.context.locomotionProfile === 'macaco' ? 0.088 : 0.056;
      if (armLLower) {
        for (const cL of legLCaps) {
          const hit = detectCapsuleCollision(armLLower, cL);
          if (hit.colliding && hit.penetration > sameSideArmLegThresh) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Perna Esq.');
            targetArmLZ = clamp(targetArmLZ + (hit.penetration - 0.03) * 2.5, -0.2, 1.15);
            targetArmLX = clamp(targetArmLX - (hit.penetration - 0.03) * 0.65, -0.7, 0.55);
          }
        }
        for (const cR of legRCaps) {
          const hit = detectCapsuleCollision(armLLower, cR);
          if (hit.colliding && hit.penetration > 0.028) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Perna Dir.');
            targetArmLZ = clamp(targetArmLZ + hit.penetration * 2.85, -0.2, 1.15);
          }
        }
      }
      if (armRLower) {
        for (const cR of legRCaps) {
          const hit = detectCapsuleCollision(armRLower, cR);
          if (hit.colliding && hit.penetration > sameSideArmLegThresh) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Perna Dir.');
            targetArmRZ = clamp(targetArmRZ - (hit.penetration - 0.03) * 2.5, -1.15, 0.2);
            targetArmRX = clamp(targetArmRX - (hit.penetration - 0.03) * 0.65, -0.7, 0.55);
          }
        }
        for (const cL of legLCaps) {
          const hit = detectCapsuleCollision(armRLower, cL);
          if (hit.colliding && hit.penetration > 0.028) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Perna Esq.');
            targetArmRZ = clamp(targetArmRZ - hit.penetration * 2.85, -1.15, 0.2);
          }
        }
      }
    }

    // 6b. Patas Equinas do Centauro (4 patas reais: frontHip/frontKnee + rearHip/rearKnee por lado)
    if (isCentauro && multiL && multiR && targetCentauroL && targetCentauroR) {
      const fHipL = worldPos(multiL[0]!, _v0);
      const fKneeL = worldPos(multiL[1]!, _v1);
      const fHoofL = offsetWorld(multiL[1]!, [0, -0.34, 0.01], _v2);
      const rHipL = worldPos(multiL[2]!, _v3);
      const rKneeL = worldPos(multiL[3]!, _v0);
      const rHoofL = offsetWorld(multiL[3]!, [0, -0.34, -0.01], _v1);

      const fHipR = worldPos(multiR[0]!, _v0);
      const fKneeR = worldPos(multiR[1]!, _v1);
      const fHoofR = offsetWorld(multiR[1]!, [0, -0.34, 0.01], _v2);
      const rHipR = worldPos(multiR[2]!, _v3);
      const rKneeR = worldPos(multiR[3]!, _v0);
      const rHoofR = offsetWorld(multiR[3]!, [0, -0.34, -0.01], _v1);

      const eqR = Math.max(0.056, legRadius * 0.9);
      const frontLCaps: Capsule3D[] = [
        { a: fHipL, b: fKneeL, radius: eqR },
        { a: fKneeL, b: fHoofL, radius: eqR * 0.85 },
      ];
      const rearLCaps: Capsule3D[] = [
        { a: rHipL, b: rKneeL, radius: eqR },
        { a: rKneeL, b: rHoofL, radius: eqR * 0.85 },
      ];
      const frontRCaps: Capsule3D[] = [
        { a: fHipR, b: fKneeR, radius: eqR },
        { a: fKneeR, b: fHoofR, radius: eqR * 0.85 },
      ];
      const rearRCaps: Capsule3D[] = [
        { a: rHipR, b: rKneeR, radius: eqR },
        { a: rKneeR, b: rHoofR, radius: eqR * 0.85 },
      ];

      legLCaps = [...frontLCaps, ...rearLCaps];
      legRCaps = [...frontRCaps, ...rearRCaps];

      // Dianteira Esq. ↔ Dianteira Dir.
      for (const a of frontLCaps) {
        for (const b of frontRCaps) {
          const hit = detectCapsuleCollision(a, b);
          if (hit.colliding && hit.penetration > 0.018) {
            recordHit(iter, hit.penetration, 'Pata Diant. Esq. ↔ Dir.');
            const push = hit.penetration * 2.1;
            targetCentauroL[0] = clamp(targetCentauroL[0]! + push, -0.15, 0.6);
            targetCentauroR[0] = clamp(targetCentauroR[0]! - push, -0.6, 0.15);
          }
        }
      }
      // Traseira Esq. ↔ Traseira Dir.
      for (const a of rearLCaps) {
        for (const b of rearRCaps) {
          const hit = detectCapsuleCollision(a, b);
          if (hit.colliding && hit.penetration > 0.018) {
            recordHit(iter, hit.penetration, 'Pata Tras. Esq. ↔ Dir.');
            const push = hit.penetration * 2.1;
            targetCentauroL[2] = clamp(targetCentauroL[2]! + push, -0.15, 0.6);
            targetCentauroR[2] = clamp(targetCentauroR[2]! - push, -0.6, 0.15);
          }
        }
      }
      // Dianteira ↔ Traseira no mesmo lado (evita patas se cruzarem no galope)
      for (const f of frontLCaps) {
        for (const r of rearLCaps) {
          const hit = detectCapsuleCollision(f, r);
          if (hit.colliding && hit.penetration > 0.018) {
            recordHit(iter, hit.penetration, 'Pata Diant. ↔ Tras. Esq.');
            const sep = hit.penetration * 2.0;
            targetCentauroL[1] = clamp(targetCentauroL[1]! - sep, -0.55, 0.45);
            targetCentauroL[3] = clamp(targetCentauroL[3]! + sep, -0.45, 0.55);
          }
        }
      }
      for (const f of frontRCaps) {
        for (const r of rearRCaps) {
          const hit = detectCapsuleCollision(f, r);
          if (hit.colliding && hit.penetration > 0.018) {
            recordHit(iter, hit.penetration, 'Pata Diant. ↔ Tras. Dir.');
            const sep = hit.penetration * 2.0;
            targetCentauroR[1] = clamp(targetCentauroR[1]! - sep, -0.55, 0.45);
            targetCentauroR[3] = clamp(targetCentauroR[3]! + sep, -0.45, 0.55);
          }
        }
      }

      // Braços vs patas dianteiras do centauro
      if (armLLower) {
        for (const f of frontLCaps) {
          const hit = detectCapsuleCollision(armLLower, f);
          if (hit.colliding && hit.penetration > 0.024) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Pata Diant.');
            targetArmLZ = clamp(targetArmLZ + hit.penetration * 2.6, -0.25, 1.15);
            targetArmLX = clamp(targetArmLX - hit.penetration * 1.1, -0.7, 0.55);
          }
        }
      }
      if (armRLower) {
        for (const f of frontRCaps) {
          const hit = detectCapsuleCollision(armRLower, f);
          if (hit.colliding && hit.penetration > 0.024) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Pata Diant.');
            targetArmRZ = clamp(targetArmRZ - hit.penetration * 2.6, -1.15, 0.25);
            targetArmRX = clamp(targetArmRX - hit.penetration * 1.1, -0.7, 0.55);
          }
        }
      }

      // Cascos vs solo
      if (fHoofL[1] < 0.012) {
        recordHit(iter, 0.012 - fHoofL[1], 'Pata Diant. Esq. ↔ Solo');
        targetCentauroL[1] = clamp(targetCentauroL[1]! - (0.012 - fHoofL[1]) * 1.8, -0.55, 0.45);
      }
      if (rHoofL[1] < 0.012) {
        recordHit(iter, 0.012 - rHoofL[1], 'Pata Tras. Esq. ↔ Solo');
        targetCentauroL[3] = clamp(targetCentauroL[3]! - (0.012 - rHoofL[1]) * 1.8, -0.55, 0.45);
      }
      if (fHoofR[1] < 0.012) {
        recordHit(iter, 0.012 - fHoofR[1], 'Pata Diant. Dir. ↔ Solo');
        targetCentauroR[1] = clamp(targetCentauroR[1]! - (0.012 - fHoofR[1]) * 1.8, -0.55, 0.45);
      }
      if (rHoofR[1] < 0.012) {
        recordHit(iter, 0.012 - rHoofR[1], 'Pata Tras. Dir. ↔ Solo');
        targetCentauroR[3] = clamp(targetCentauroR[3]! - (0.012 - rHoofR[1]) * 1.8, -0.55, 0.45);
      }
    }

    // 7. Multi-Pernas laterais (Aranha / Centopeia): adjacentes, lado oposto, braços, tronco e solo
    const buildMultiSide = (
      bones: readonly THREE.Bone[] | undefined,
      targetsY: number[] | null,
      targetsZ: number[] | null,
      sideSign: 1 | -1,
      armCap: Capsule3D | null,
      sideLabel: string,
    ): Capsule3D[] => {
      if (!bones || !targetsY || !targetsZ || bones.length === 0) return [];
      const isSpiderRadial = rig.context.locomotion === 'aranha' && bones.length === 4;
      const spiderSpreadZ = [0.38, 0.14, -0.13, -0.36];
      const caps: Capsule3D[] = [];
      for (let i = 0; i < bones.length; i += 1) {
        const b = bones[i]!;
        const p0 = offsetWorld(b, [sideSign * 0.12, 0.02, isSpiderRadial ? spiderSpreadZ[i]! * 0.22 : 0], _v0);
        const p1 = offsetWorld(
          b,
          [sideSign * (isSpiderRadial ? 0.44 : 0.34), -0.22, isSpiderRadial ? spiderSpreadZ[i]! * 0.78 : 0],
          _v1,
        );
        caps.push({ a: p0, b: p1, radius: 0.038 });
      }
      for (let i = 0; i < caps.length - 1; i += 1) {
        const hit = detectCapsuleCollision(caps[i]!, caps[i + 1]!);
        if (hit.colliding && hit.penetration > 0.02) {
          recordHit(iter, hit.penetration, `Multi-Perna ${sideLabel} ${i + 1}↔${i + 2}`);
          const spread = hit.penetration * 2.7;
          targetsY[i] = clamp(targetsY[i]! + sideSign * spread, -0.62, 0.62);
          targetsY[i + 1] = clamp(targetsY[i + 1]! - sideSign * spread, -0.62, 0.62);
        }
      }
      for (let i = 0; i < caps.length; i += 1) {
        const c = caps[i]!;
        if (c.b[1] < 0.012) {
          const floorPen = 0.012 - c.b[1];
          recordHit(iter, floorPen, `Multi-Perna ${sideLabel} ↔ Solo`);
          targetsZ[i] = clamp(targetsZ[i]! + sideSign * floorPen * 2.4, -0.45, 0.45);
        }
      }
      if (armCap && caps[0]) {
        const hitFront = detectCapsuleCollision(armCap, caps[0]);
        if (hitFront.colliding && hitFront.penetration > 0.024) {
          recordHit(iter, hitFront.penetration, `Braço ${sideLabel} ↔ Multi-Perna`);
          if (sideSign > 0) {
            targetArmLZ = clamp(targetArmLZ + hitFront.penetration * 2.3, -0.25, 1.15);
            targetArmLX = clamp(targetArmLX - hitFront.penetration * 1.4, -0.7, 0.55);
          } else {
            targetArmRZ = clamp(targetArmRZ - hitFront.penetration * 2.3, -1.15, 0.25);
            targetArmRX = clamp(targetArmRX - hitFront.penetration * 1.4, -0.7, 0.55);
          }
          targetsY[0] = clamp(targetsY[0]! - sideSign * hitFront.penetration * 1.9, -0.62, 0.62);
        }
      }
      return caps;
    };
    const multiCapsL = isSideMultiLeg
      ? buildMultiSide(multiL, targetMultiLY, targetMultiLZ, 1, armLLower, 'Esq.')
      : [];
    const multiCapsR = isSideMultiLeg
      ? buildMultiSide(multiR, targetMultiRY, targetMultiRZ, -1, armRLower, 'Dir.')
      : [];
    if (isSideMultiLeg && targetMultiLY && targetMultiRY) {
      const pairCount = Math.min(multiCapsL.length, multiCapsR.length);
      for (let i = 0; i < pairCount; i += 1) {
        const hitLR = detectCapsuleCollision(multiCapsL[i]!, multiCapsR[i]!);
        if (hitLR.colliding && hitLR.penetration > 0.018) {
          recordHit(iter, hitLR.penetration, `Multi-Perna Esq. ↔ Dir. ${i + 1}`);
          targetMultiLY[i] = clamp(targetMultiLY[i]! + hitLR.penetration * 2.1, -0.62, 0.62);
          targetMultiRY[i] = clamp(targetMultiRY[i]! - hitLR.penetration * 2.1, -0.62, 0.62);
        }
      }
    }

    // 8. Tentáculos Hidrostáticos do Kraken: adjacentes, centro Esq↔Dir, braços, tronco, cabeça e solo
    const resolveTentacleSide = (
      chains: readonly (readonly [THREE.Bone, THREE.Bone, THREE.Bone])[] | undefined,
      targetsY: number[] | null,
      targetsZ: number[] | null,
      sideSign: 1 | -1,
      armCap: Capsule3D | null,
      sideLabel: string,
    ): Capsule3D[] => {
      if (!chains || !targetsY || !targetsZ || chains.length === 0) return [];
      const caps: Capsule3D[] = [];
      for (let i = 0; i < chains.length; i += 1) {
        const [b0, b1, b2] = chains[i]!;
        const p0 = worldPos(b0, _v0);
        const p1 = worldPos(b1, _v1);
        const p2 = worldPos(b2, _v2);
        const tip = offsetWorld(b2, [sideSign * 0.06, 0.02, 0], _v3);
        caps.push({ a: p0, b: p1, radius: 0.046 });
        caps.push({ a: p1, b: p2, radius: 0.038 });
        caps.push({ a: p2, b: tip, radius: 0.028 });

        // Contato com solo (evita pontas dos tentáculos atravessarem o piso)
        const minY = Math.min(p1[1], p2[1], tip[1]);
        if (minY < -0.015) {
          const floorPen = -0.015 - minY;
          recordHit(iter, floorPen, `Tentáculo ${sideLabel} ↔ Solo`);
          targetsZ[i] = clamp(targetsZ[i]! + sideSign * floorPen * 2.2, -0.5, 0.5);
        }

        // Braço do mesmo lado vs tentáculos frontais
        if (armCap && i <= 1) {
          const hitA = detectCapsuleCollision(armCap, caps[i * 3 + 1]!);
          if (hitA.colliding && hitA.penetration > 0.024) {
            recordHit(iter, hitA.penetration, `Braço ${sideLabel} ↔ Tentáculo`);
            if (sideSign > 0) {
              targetArmLZ = clamp(targetArmLZ + hitA.penetration * 2.3, -0.25, 1.15);
            } else {
              targetArmRZ = clamp(targetArmRZ - hitA.penetration * 2.3, -1.15, 0.25);
            }
            targetsY[i] = clamp(targetsY[i]! - sideSign * hitA.penetration * 1.6, -0.58, 0.58);
          }
        }
      }
      for (let i = 0; i < chains.length - 1; i += 1) {
        for (let k = 1; k < 3; k += 1) {
          const hit = detectCapsuleCollision(caps[i * 3 + k]!, caps[(i + 1) * 3 + k]!);
          if (hit.colliding && hit.penetration > 0.024) {
            recordHit(iter, hit.penetration, `Tentáculo ${sideLabel} ${i + 1}↔${i + 2}`);
            const spread = (hit.penetration - 0.01) * 2.2;
            targetsY[i] = clamp(targetsY[i]! + sideSign * spread, -0.58, 0.58);
            targetsY[i + 1] = clamp(targetsY[i + 1]! - sideSign * spread, -0.58, 0.58);
          }
        }
      }
      return caps;
    };
    const tentCapsL = resolveTentacleSide(tentL, targetTentLY, targetTentLZ, 1, armLLower, 'Esq.');
    const tentCapsR = resolveTentacleSide(tentR, targetTentRY, targetTentRZ, -1, armRLower, 'Dir.');
    if (tentCapsL.length >= 3 && tentCapsR.length >= 3 && targetTentLY && targetTentRY) {
      const tentCount = Math.min(targetTentLY.length, targetTentRY.length);
      const checkIndices = tentCount > 1 ? [0, tentCount - 1] : [0];
      for (const ti of checkIndices) {
        for (let k = 1; k <= 2; k += 1) {
          const cL = tentCapsL[ti * 3 + k];
          const cR = tentCapsR[ti * 3 + k];
          if (!cL || !cR) continue;
          const hitCenter = detectCapsuleCollision(cL, cR);
          if (hitCenter.colliding && hitCenter.penetration > 0.022) {
            recordHit(iter, hitCenter.penetration, 'Tentáculos Esq. ↔ Dir.');
            targetTentLY[ti] = clamp(targetTentLY[ti]! + hitCenter.penetration * 2.1, -0.58, 0.58);
            targetTentRY[ti] = clamp(targetTentRY[ti]! - hitCenter.penetration * 2.1, -0.58, 0.58);
          }
        }
      }
    }

    // 8b. Cadeia Vertebral da Cobra (8 vértebras): evita braços/armas e cabeça atravessarem as voltas do corpo
    const snakeCaps: Capsule3D[] = [];
    if (snakeChain && snakeChain.length >= 2) {
      for (let i = 0; i < snakeChain.length - 1; i += 1) {
        const s0 = worldPos(snakeChain[i]!, _v0);
        const s1 = worldPos(snakeChain[i + 1]!, _v1);
        const segR = Math.max(0.055, 0.125 - i * 0.01);
        snakeCaps.push({ a: s0, b: s1, radius: segR });
      }
      for (const sc of snakeCaps) {
        if (armLLower) {
          const hit = detectCapsuleCollision(armLLower, sc);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Corpo Cobra');
            targetArmLZ = clamp(targetArmLZ + hit.penetration * 2.6, -0.25, 1.15);
            targetArmLX = clamp(targetArmLX - hit.penetration * 1.1, -0.7, 0.55);
          }
        }
        if (armRLower) {
          const hit = detectCapsuleCollision(armRLower, sc);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Corpo Cobra');
            targetArmRZ = clamp(targetArmRZ - hit.penetration * 2.6, -1.15, 0.25);
            targetArmRX = clamp(targetArmRX - hit.penetration * 1.1, -0.7, 0.55);
          }
        }
      }
    }

    // 9. Cauda (todas as vértebras distais + ponta/ferrão) vs Cabeça, Tronco, Dorso, Pernas, Cobra, Braços e Solo
    const tailCaps: Capsule3D[] = [];
    if (rig.tail) {
      const t1 = worldPos(rig.tail.chain[1], _v0);
      const t2 = worldPos(rig.tail.chain[2], _v1);
      const t3 = worldPos(rig.tail.chain[3], _v2);
      const t4 = worldPos(rig.tail.chain[4], _v3);
      const tipExtra = offsetWorld(
        rig.tail.chain[4],
        [0, -0.04, rig.context.tailAttackKind === 'escorpiao' ? 0.24 : -0.14],
        _v0,
      );
      tailCaps.push(
        { a: t1, b: t2, radius: 0.056 },
        { a: t2, b: t3, radius: 0.058 },
        { a: t3, b: t4, radius: 0.06 },
        { a: t4, b: tipExtra, radius: 0.056 },
      );

      for (let ci = 0; ci < tailCaps.length; ci += 1) {
        const tCap = tailCaps[ci]!;
        for (const hCap of headCaps) {
          const hitHead = detectCapsuleCollision(tCap, hCap);
          if (hitHead.colliding) {
            recordHit(iter, hitHead.penetration, 'Cauda ↔ Cabeça');
            targetTailX = clamp(targetTailX - hitHead.penetration * 4.0, -1.35, 0.55);
            targetHeadX = clamp(targetHeadX + hitHead.penetration * 0.45, -0.22, 0.22);
            if (hitHead.penetration > 0.03) {
              const sideDir = hitHead.normal[0] >= 0 ? 1 : -1;
              targetTailY = clamp(targetTailY + sideDir * hitHead.penetration * 1.4, -0.75, 0.75);
            }
          }
        }
        if (ci >= 1) {
          for (const trCap of torsoCaps) {
            const hitTorso = detectCapsuleCollision(tCap, trCap);
            if (hitTorso.colliding) {
              recordHit(iter, hitTorso.penetration, 'Cauda ↔ Tronco');
              targetTailX = clamp(targetTailX - hitTorso.penetration * 3.2, -1.35, 0.55);
            }
          }
        }
        if (ci >= 1) {
          for (const bpCap of backPodCaps) {
            const hitPod = detectCapsuleCollision(tCap, bpCap);
            if (hitPod.colliding) {
              recordHit(iter, hitPod.penetration, 'Cauda ↔ Dorso');
              targetTailX = clamp(targetTailX - hitPod.penetration * 2.8, -1.35, 0.55);
            }
          }
        }
        for (const lCap of legLCaps) {
          const hitLeg = detectCapsuleCollision(tCap, lCap);
          if (hitLeg.colliding) {
            recordHit(iter, hitLeg.penetration, 'Cauda ↔ Perna Esq.');
            targetTailX = clamp(targetTailX - hitLeg.penetration * 2.4, -1.35, 0.55);
            targetTailY = clamp(targetTailY - hitLeg.penetration * 1.6, -0.75, 0.75);
          }
        }
        for (const rCap of legRCaps) {
          const hitLeg = detectCapsuleCollision(tCap, rCap);
          if (hitLeg.colliding) {
            recordHit(iter, hitLeg.penetration, 'Cauda ↔ Perna Dir.');
            targetTailX = clamp(targetTailX - hitLeg.penetration * 2.4, -1.35, 0.55);
            targetTailY = clamp(targetTailY + hitLeg.penetration * 1.6, -0.75, 0.75);
          }
        }
        if (armLLower && ci >= 2) {
          const hitA = detectCapsuleCollision(tCap, armLLower);
          if (hitA.colliding) {
            recordHit(iter, hitA.penetration, 'Cauda ↔ Braço Esq.');
            targetTailY = clamp(targetTailY - hitA.penetration * 1.8, -0.75, 0.75);
          }
        }
        if (armRLower && ci >= 2) {
          const hitA = detectCapsuleCollision(tCap, armRLower);
          if (hitA.colliding) {
            recordHit(iter, hitA.penetration, 'Cauda ↔ Braço Dir.');
            targetTailY = clamp(targetTailY + hitA.penetration * 1.8, -0.75, 0.75);
          }
        }
        const minY = Math.min(tCap.a[1], tCap.b[1]);
        if (minY < 0.035) {
          const floorPen = 0.035 - minY;
          recordHit(iter, floorPen, 'Cauda ↔ Solo');
          targetTailX = clamp(targetTailX + floorPen * 2.6, -1.35, 0.7);
        }
      }
    }

    // 10. Asas Dorsais vs Braços, Tronco, Cabeça, Dorso, Pernas, Cauda, Solo e Asa Oposta
    // Convenção Three.js (+X = wingL, -X = wingR, -Z = costas):
    // - wingL.rotation.y > 0 varre PARA TRÁS (-Z, longe do rosto/braços); wingL.rotation.y < 0 varre para frente!
    // - wingR.rotation.y < 0 varre PARA TRÁS (-Z, longe do rosto/braços); wingR.rotation.y > 0 varre para frente!
    if (rig.wings) {
      const wL0 = offsetWorld(rig.wings.wingL, [0.11, 0.03, -0.04], _v0);
      const wLMid = offsetWorld(rig.wings.wingL, [wingSpan * 0.52, 0.09, -0.1], _v1);
      const wL1 = offsetWorld(rig.wings.wingL, [wingSpan, 0.16, -0.2], _v2);
      const wingLCaps: readonly Capsule3D[] = [
        { a: wL0, b: wLMid, radius: 0.06 },
        { a: wLMid, b: wL1, radius: 0.056 },
      ];

      const wR0 = offsetWorld(rig.wings.wingR, [-0.11, 0.03, -0.04], _v0);
      const wRMid = offsetWorld(rig.wings.wingR, [-wingSpan * 0.52, 0.09, -0.1], _v1);
      const wR1 = offsetWorld(rig.wings.wingR, [-wingSpan, 0.16, -0.2], _v2);
      const wingRCaps: readonly Capsule3D[] = [
        { a: wR0, b: wRMid, radius: 0.06 },
        { a: wRMid, b: wR1, radius: 0.056 },
      ];

      // Limite inferior para nunca dobrar a asa para frente através do tronco/rosto
      const minWingLYDelta = Math.min(0, -0.06 - baseWingLY);
      const maxWingRYDelta = Math.max(0, 0.06 - baseWingRY);

      for (const wcL of wingLCaps) {
        if (armLLower) {
          const hit = detectCapsuleCollision(wcL, armLLower);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Esq. ↔ Braço Esq.');
            targetWingLY = clamp(targetWingLY + hit.penetration * 2.4, minWingLYDelta, 0.95);
            targetWingLZ = clamp(targetWingLZ + hit.penetration * 1.0, -0.35, 0.65);
          }
        }
        if (armLUpper) {
          const hit = detectCapsuleCollision(wcL, armLUpper);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Esq. ↔ Ombro Esq.');
            targetWingLY = clamp(targetWingLY + hit.penetration * 2.1, minWingLYDelta, 0.95);
          }
        }
        for (const tCap of torsoCaps) {
          const hitT = detectCapsuleCollision(wcL, tCap);
          if (hitT.colliding && hitT.penetration > 0.025) {
            recordHit(iter, hitT.penetration, 'Asa Esq. ↔ Tronco');
            targetWingLY = clamp(targetWingLY + hitT.penetration * 2.0, minWingLYDelta, 0.95);
          }
        }
        const hitHead = detectCapsuleCollision(wcL, headCap);
        if (hitHead.colliding) {
          recordHit(iter, hitHead.penetration, 'Asa Esq. ↔ Cabeça');
          targetWingLY = clamp(targetWingLY + hitHead.penetration * 2.6, minWingLYDelta, 0.95);
        }
        for (const bpCap of backPodCaps) {
          const hitPod = detectCapsuleCollision(wcL, bpCap);
          if (hitPod.colliding && hitPod.penetration > 0.016) {
            recordHit(iter, hitPod.penetration, 'Asa Esq. ↔ Dorso');
            targetWingLY = clamp(targetWingLY + hitPod.penetration * 2.2, minWingLYDelta, 0.95);
            targetWingLZ = clamp(targetWingLZ + hitPod.penetration * 1.1, -0.35, 0.68);
          }
        }
        for (const lCap of legLCaps) {
          const hitL = detectCapsuleCollision(wcL, lCap);
          if (hitL.colliding) {
            recordHit(iter, hitL.penetration, 'Asa Esq. ↔ Perna Esq.');
            targetWingLZ = clamp(targetWingLZ + hitL.penetration * 2.0, -0.35, 0.72);
          }
        }
        for (const tCap of tailCaps) {
          const hitT = detectCapsuleCollision(wcL, tCap);
          if (hitT.colliding) {
            recordHit(iter, hitT.penetration, 'Asa Esq. ↔ Cauda');
            targetWingLZ = clamp(targetWingLZ + hitT.penetration * 1.8, -0.35, 0.72);
          }
        }
        const minY = Math.min(wcL.a[1], wcL.b[1]);
        if (minY < 0.03) {
          const floorPen = 0.03 - minY;
          recordHit(iter, floorPen, 'Asa Esq. ↔ Solo');
          targetWingLZ = clamp(targetWingLZ + floorPen * 2.4, -0.35, 0.78);
        }
      }

      for (const wcR of wingRCaps) {
        if (armRLower) {
          const hit = detectCapsuleCollision(wcR, armRLower);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Dir. ↔ Braço Dir.');
            targetWingRY = clamp(targetWingRY - hit.penetration * 2.4, -0.95, maxWingRYDelta);
            targetWingRZ = clamp(targetWingRZ - hit.penetration * 1.0, -0.65, 0.35);
          }
        }
        if (armRUpper) {
          const hit = detectCapsuleCollision(wcR, armRUpper);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Dir. ↔ Ombro Dir.');
            targetWingRY = clamp(targetWingRY - hit.penetration * 2.1, -0.95, maxWingRYDelta);
          }
        }
        for (const tCap of torsoCaps) {
          const hitT = detectCapsuleCollision(wcR, tCap);
          if (hitT.colliding && hitT.penetration > 0.025) {
            recordHit(iter, hitT.penetration, 'Asa Dir. ↔ Tronco');
            targetWingRY = clamp(targetWingRY - hitT.penetration * 2.0, -0.95, maxWingRYDelta);
          }
        }
        const hitHead = detectCapsuleCollision(wcR, headCap);
        if (hitHead.colliding) {
          recordHit(iter, hitHead.penetration, 'Asa Dir. ↔ Cabeça');
          targetWingRY = clamp(targetWingRY - hitHead.penetration * 2.6, -0.95, maxWingRYDelta);
        }
        for (const bpCap of backPodCaps) {
          const hitPod = detectCapsuleCollision(wcR, bpCap);
          if (hitPod.colliding && hitPod.penetration > 0.016) {
            recordHit(iter, hitPod.penetration, 'Asa Dir. ↔ Dorso');
            targetWingRY = clamp(targetWingRY - hitPod.penetration * 2.2, -0.95, maxWingRYDelta);
            targetWingRZ = clamp(targetWingRZ - hitPod.penetration * 1.1, -0.68, 0.35);
          }
        }
        for (const rCap of legRCaps) {
          const hitR = detectCapsuleCollision(wcR, rCap);
          if (hitR.colliding) {
            recordHit(iter, hitR.penetration, 'Asa Dir. ↔ Perna Dir.');
            targetWingRZ = clamp(targetWingRZ - hitR.penetration * 2.0, -0.72, 0.35);
          }
        }
        for (const tCap of tailCaps) {
          const hitT = detectCapsuleCollision(wcR, tCap);
          if (hitT.colliding) {
            recordHit(iter, hitT.penetration, 'Asa Dir. ↔ Cauda');
            targetWingRZ = clamp(targetWingRZ - hitT.penetration * 1.8, -0.72, 0.35);
          }
        }
        const minY = Math.min(wcR.a[1], wcR.b[1]);
        if (minY < 0.03) {
          const floorPen = 0.03 - minY;
          recordHit(iter, floorPen, 'Asa Dir. ↔ Solo');
          targetWingRZ = clamp(targetWingRZ - floorPen * 2.4, -0.78, 0.35);
        }
      }

      const hitWings = detectCapsuleCollision(wingLCaps[1]!, wingRCaps[1]!);
      if (hitWings.colliding) {
        recordHit(iter, hitWings.penetration, 'Asa Esq. ↔ Asa Dir.');
        targetWingLY = clamp(targetWingLY - hitWings.penetration * 1.6, minWingLYDelta, 0.95);
        targetWingRY = clamp(targetWingRY + hitWings.penetration * 1.6, -0.95, maxWingRYDelta);
      }
    }
  }

  // Suavização temporal assimétrica (bloqueio rápido na penetração, retorno orgânico sem tremulação)
  state.armLZ = smoothAsymmetric(state.armLZ, targetArmLZ, attackBlend, releaseBlend);
  state.armLX = smoothAsymmetric(state.armLX, targetArmLX, attackBlend, releaseBlend);
  state.elbowL = smoothAsymmetric(state.elbowL, targetElbowL, attackBlend, releaseBlend);
  state.armRZ = smoothAsymmetric(state.armRZ, targetArmRZ, attackBlend, releaseBlend);
  state.armRX = smoothAsymmetric(state.armRX, targetArmRX, attackBlend, releaseBlend);
  state.elbowR = smoothAsymmetric(state.elbowR, targetElbowR, attackBlend, releaseBlend);
  state.legLZ = smoothAsymmetric(state.legLZ, targetLegLZ, attackBlend, releaseBlend);
  state.legLX = smoothAsymmetric(state.legLX, targetLegLX, attackBlend, releaseBlend);
  state.legRZ = smoothAsymmetric(state.legRZ, targetLegRZ, attackBlend, releaseBlend);
  state.legRX = smoothAsymmetric(state.legRX, targetLegRX, attackBlend, releaseBlend);
  state.headX = smoothAsymmetric(state.headX, targetHeadX, attackBlend, releaseBlend);
  state.headY = smoothAsymmetric(state.headY, targetHeadY, attackBlend, releaseBlend);
  state.tailX = smoothAsymmetric(state.tailX, targetTailX, attackBlend, releaseBlend);
  state.tailY = smoothAsymmetric(state.tailY, targetTailY, attackBlend, releaseBlend);
  state.wingLY = smoothAsymmetric(state.wingLY, targetWingLY, attackBlend, releaseBlend);
  state.wingLZ = smoothAsymmetric(state.wingLZ, targetWingLZ, attackBlend, releaseBlend);
  state.wingRY = smoothAsymmetric(state.wingRY, targetWingRY, attackBlend, releaseBlend);
  state.wingRZ = smoothAsymmetric(state.wingRZ, targetWingRZ, attackBlend, releaseBlend);

  const smoothArray = (arr: number[], targets: number[] | null): number => {
    if (!targets) {
      decayArray(arr, keep);
      return 0;
    }
    ensureLength(arr, targets.length);
    let sum = 0;
    for (let i = 0; i < targets.length; i += 1) {
      arr[i] = smoothAsymmetric(arr[i] ?? 0, targets[i]!, attackBlend, releaseBlend);
      sum += Math.abs(arr[i]!);
    }
    return sum;
  };

  const extraRad =
    smoothArray(state.multiLegL, targetMultiLY) +
    smoothArray(state.multiLegR, targetMultiRY) +
    smoothArray(state.multiLegLZ, targetMultiLZ) +
    smoothArray(state.multiLegRZ, targetMultiRZ) +
    smoothArray(state.centauroL, targetCentauroL) +
    smoothArray(state.centauroR, targetCentauroR) +
    smoothArray(state.tentacleL, targetTentLY) +
    smoothArray(state.tentacleR, targetTentRY) +
    smoothArray(state.tentacleLZ, targetTentLZ) +
    smoothArray(state.tentacleRZ, targetTentRZ);

  // Aplica desvios finais amortecidos aos ossos reais
  if (rig.armL) {
    rig.armL.shoulder.rotation.z = baseArmLZ + state.armLZ;
    rig.armL.shoulder.rotation.x = baseArmLX + state.armLX;
    rig.armL.forearm.rotation.x = baseElbowL + state.elbowL;
  }
  if (rig.armR) {
    rig.armR.shoulder.rotation.z = baseArmRZ + state.armRZ;
    rig.armR.shoulder.rotation.x = baseArmRX + state.armRX;
    rig.armR.forearm.rotation.x = baseElbowR + state.elbowR;
  }
  if (hasPairedLegs) {
    if (rig.legL) {
      rig.legL.hip.rotation.z = baseLegLZ + state.legLZ;
      rig.legL.hip.rotation.x = baseLegLX + state.legLX;
    }
    if (rig.legR) {
      rig.legR.hip.rotation.z = baseLegRZ + state.legRZ;
      rig.legR.hip.rotation.x = baseLegRX + state.legRX;
    }
  }
  rig.headAnchor.rotation.x = baseHeadX + state.headX;
  rig.headAnchor.rotation.y = baseHeadY + state.headY;

  if (rig.tail && baseTailX && baseTailY) {
    const weights = [0.24, 0.28, 0.24, 0.15, 0.09];
    for (let i = 0; i < 5; i += 1) {
      const bone = rig.tail.chain[i];
      if (!bone) continue;
      bone.rotation.x = baseTailX[i]! + state.tailX * weights[i]!;
      bone.rotation.y = baseTailY[i]! + state.tailY * weights[i]!;
    }
  }
  if (rig.wings) {
    rig.wings.wingL.rotation.y = baseWingLY + state.wingLY;
    rig.wings.wingL.rotation.z = baseWingLZ + state.wingLZ;
    rig.wings.wingR.rotation.y = baseWingRY + state.wingRY;
    rig.wings.wingR.rotation.z = baseWingRZ + state.wingRZ;
  }
  if (isSideMultiLeg && multiL && baseMultiLY && baseMultiLZ) {
    for (let i = 0; i < multiL.length; i += 1) {
      multiL[i]!.rotation.y = baseMultiLY[i]! + (state.multiLegL[i] ?? 0);
      multiL[i]!.rotation.z = baseMultiLZ[i]! + (state.multiLegLZ[i] ?? 0);
    }
  }
  if (isSideMultiLeg && multiR && baseMultiRY && baseMultiRZ) {
    for (let i = 0; i < multiR.length; i += 1) {
      multiR[i]!.rotation.y = baseMultiRY[i]! + (state.multiLegR[i] ?? 0);
      multiR[i]!.rotation.z = baseMultiRZ[i]! + (state.multiLegRZ[i] ?? 0);
    }
  }
  if (isCentauro && multiL && multiR && baseCentauroL && baseCentauroR) {
    multiL[0]!.rotation.z = baseCentauroL[0]! + (state.centauroL[0] ?? 0);
    multiL[0]!.rotation.x = baseCentauroL[1]! + (state.centauroL[1] ?? 0);
    multiL[2]!.rotation.z = baseCentauroL[2]! + (state.centauroL[2] ?? 0);
    multiL[2]!.rotation.x = baseCentauroL[3]! + (state.centauroL[3] ?? 0);
    multiR[0]!.rotation.z = baseCentauroR[0]! + (state.centauroR[0] ?? 0);
    multiR[0]!.rotation.x = baseCentauroR[1]! + (state.centauroR[1] ?? 0);
    multiR[2]!.rotation.z = baseCentauroR[2]! + (state.centauroR[2] ?? 0);
    multiR[2]!.rotation.x = baseCentauroR[3]! + (state.centauroR[3] ?? 0);
  }
  if (tentL && baseTentLY && baseTentLZ) {
    for (let i = 0; i < tentL.length; i += 1) {
      tentL[i]![0].rotation.y = baseTentLY[i]! + (state.tentacleL[i] ?? 0);
      tentL[i]![0].rotation.z = baseTentLZ[i]! + (state.tentacleLZ[i] ?? 0);
    }
  }
  if (tentR && baseTentRY && baseTentRZ) {
    for (let i = 0; i < tentR.length; i += 1) {
      tentR[i]![0].rotation.y = baseTentRY[i]! + (state.tentacleR[i] ?? 0);
      tentR[i]![0].rotation.z = baseTentRZ[i]! + (state.tentacleRZ[i] ?? 0);
    }
  }

  rig.root.updateMatrixWorld(true);

  const totalRad =
    Math.abs(state.armLZ) +
    Math.abs(state.armLX) +
    Math.abs(state.elbowL) +
    Math.abs(state.armRZ) +
    Math.abs(state.armRX) +
    Math.abs(state.elbowR) +
    Math.abs(state.legLZ) +
    Math.abs(state.legLX) +
    Math.abs(state.legRZ) +
    Math.abs(state.legRX) +
    Math.abs(state.headX) +
    Math.abs(state.headY) +
    Math.abs(state.tailX) +
    Math.abs(state.tailY) +
    Math.abs(state.wingLY) +
    Math.abs(state.wingLZ) +
    Math.abs(state.wingRY) +
    Math.abs(state.wingRZ) +
    extraRad;

  const report: SelfCollisionReport = {
    activeAvoidances: collidingPairsSet.size,
    maxPenetrationBefore,
    totalDeflectionDeg: Number(((totalRad * 180) / Math.PI).toFixed(1)),
    collidingPairs: [...collidingPairsSet],
  };
  state.lastReport = report;
  return report;
}
