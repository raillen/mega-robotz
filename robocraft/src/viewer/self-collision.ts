// Sistema de Física de Autocolisão de Corpo Inteiro (Whole-Body Capsule Self-Collision Avoidance):
// Detecta em tempo real quando qualquer membro ou acessório (braços superiores/antebraços/armas, pernas/coxas/canelas,
// multi-pernas de aranha/centopeia/centauro, tentáculos do kraken, cauda, asas dorsais, mochila/dorso e cabeça)
// invade o volume anatômico de outra parte ou do solo, aplicando desvios angulares suaves e amortecidos nas juntas
// em múltiplas iterações Gauss-Seidel para evitar interpenetração de malhas sem tremulação ou estalos.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
import type { ArmMode } from '../model/customization.ts';
import type { CharacterRig } from './rig.ts';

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
  tentacleL: number[];
  tentacleR: number[];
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
    tentacleL: [],
    tentacleR: [],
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

/** Estima alcance e raio de colisão de um braço conforme o tipo de arma/acessório equipado. */
export function weaponCollisionProfile(mode: ArmMode): { readonly reach: number; readonly radius: number } {
  switch (mode) {
    case 'escudo':
      return { reach: 0.24, radius: 0.145 };
    case 'martelo':
      return { reach: 0.42, radius: 0.115 };
    case 'bazooka':
      return { reach: 0.36, radius: 0.105 };
    case 'canhao':
    case 'lanca_misseis':
      return { reach: 0.34, radius: 0.095 };
    case 'lamina':
      return { reach: 0.38, radius: 0.085 };
    case 'serra':
    case 'broca':
      return { reach: 0.34, radius: 0.09 };
    case 'blaster':
    case 'metralhadora':
      return { reach: 0.28, radius: 0.082 };
    case 'pinca':
      return { reach: 0.27, radius: 0.096 };
    case 'asa':
      return { reach: 0.36, radius: 0.092 };
    case 'pata':
      return { reach: 0.18, radius: 0.075 };
    default:
      return { reach: 0.14, radius: 0.072 };
  }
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

/**
 * Executa a resolução física iterativa de autocolisão de corpo inteiro diretamente sobre o rig vivo após `applyPoseToRig`.
 * Cobre braços (superior + antebraço/arma + cotovelo), pernas (todos os perfis), multi-pernas (aranha/centopeia/centauro),
 * tentáculos (kraken), cauda, asas, dorso/mochila, cabeça e plano do solo.
 */
export function resolveRigSelfCollisions(
  rig: CharacterRig,
  state: SelfCollisionState,
  dt: number,
  enabled = true,
): SelfCollisionReport {
  const safeDt = clamp(dt, 0.001, 0.05);
  const blend = 1 - Math.exp(-18 * safeDt);
  const keep = 1 - blend;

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
    decayArray(state.tentacleL, keep);
    decayArray(state.tentacleR, keep);
    state.lastReport = EMPTY_REPORT;
    return EMPTY_REPORT;
  }

  // Dimensões dinâmicas reais do robô (proporções, blindagem e alcance das armas equipadas)
  const dim = rig.dimensions;
  const wpL = weaponCollisionProfile(rig.context.leftArmMode);
  const wpR = weaponCollisionProfile(rig.context.rightArmMode);
  const torsoRadius = dim?.torsoRadius ?? 0.15;
  const headRadius = dim?.headRadius ?? 0.152;
  const headHeight = dim?.headHeight ?? 0.23;
  const armRadiusL = dim?.armRadiusL ?? wpL.radius;
  const armRadiusR = dim?.armRadiusR ?? wpR.radius;
  const weaponReachL = dim?.weaponReachL ?? wpL.reach;
  const weaponReachR = dim?.weaponReachR ?? wpR.reach;
  const legRadius = dim?.legRadius ?? 0.072;
  const wingSpan = dim?.wingSpan ?? 0.42;
  const hasBackPod = dim?.hasBackPod ?? (rig.backPodAnchor !== undefined || rig.context.backPodType !== 'nenhum');
  const backPodRadius = dim?.backPodRadius ?? 0.115;

  const lp = rig.context.locomotionProfile;
  const hasPairedLegs =
    Boolean(rig.legL && rig.legR) &&
    lp !== 'aranha' &&
    lp !== 'centopeia' &&
    lp !== 'tentaculos' &&
    lp !== 'cobra' &&
    lp !== 'flutuante';

  const multiL = rig.legL?.multiLegs;
  const multiR = rig.legR?.multiLegs;
  const tentL = rig.legL?.tentacleChains;
  const tentR = rig.legR?.tentacleChains;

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

  const baseMultiL = multiL ? multiL.map((b) => b.rotation.y) : null;
  const baseMultiR = multiR ? multiR.map((b) => b.rotation.y) : null;
  const baseTentL = tentL ? tentL.map((c) => c[0].rotation.y) : null;
  const baseTentR = tentR ? tentR.map((c) => c[0].rotation.y) : null;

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

  const targetMultiL = multiL ? new Array<number>(multiL.length).fill(0) : null;
  const targetMultiR = multiR ? new Array<number>(multiR.length).fill(0) : null;
  const targetTentL = tentL ? new Array<number>(tentL.length).fill(0) : null;
  const targetTentR = tentR ? new Array<number>(tentR.length).fill(0) : null;

  const collidingPairsSet = new Set<string>();
  let maxPenetrationBefore = 0;

  const recordHit = (iter: number, pen: number, label: string): void => {
    if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, pen);
    collidingPairsSet.add(label);
  };

  // 4 iterações Gauss-Seidel para convergência completa em toda a cadeia corporal!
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
    if (multiL && baseMultiL && targetMultiL) {
      for (let i = 0; i < multiL.length; i += 1) {
        multiL[i]!.rotation.y = baseMultiL[i]! + targetMultiL[i]!;
      }
    }
    if (multiR && baseMultiR && targetMultiR) {
      for (let i = 0; i < multiR.length; i += 1) {
        multiR[i]!.rotation.y = baseMultiR[i]! + targetMultiR[i]!;
      }
    }
    if (tentL && baseTentL && targetTentL) {
      for (let i = 0; i < tentL.length; i += 1) {
        tentL[i]![0].rotation.y = baseTentL[i]! + targetTentL[i]!;
      }
    }
    if (tentR && baseTentR && targetTentR) {
      for (let i = 0; i < tentR.length; i += 1) {
        tentR[i]![0].rotation.y = baseTentR[i]! + targetTentR[i]!;
      }
    }

    rig.root.updateMatrixWorld(true);

    // 1. Cápsulas do núcleo: tronco (+ segmentos se centopeia), cabeça e módulo dorsal
    const pelvisPt = worldPos(rig.pelvisAnchor, _v0);
    const chestPt = worldPos(rig.chestAnchor, _v1);
    const torsoCaps: Capsule3D[] = [{ a: pelvisPt, b: chestPt, radius: torsoRadius }];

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

    let backPodCap: Capsule3D | null = null;
    if (hasBackPod) {
      if (rig.backPodAnchor) {
        const bpA = offsetWorld(rig.backPodAnchor, [0, -0.08, -0.02], _v0);
        const bpB = offsetWorld(rig.backPodAnchor, [0, 0.1, -0.06], _v1);
        backPodCap = { a: bpA, b: bpB, radius: backPodRadius };
      } else {
        const bpA = offsetWorld(rig.chestAnchor, [0, -0.05, -torsoRadius - backPodRadius * 0.65], _v0);
        const bpB = offsetWorld(rig.chestAnchor, [0, 0.1, -torsoRadius - backPodRadius * 0.72], _v1);
        backPodCap = { a: bpA, b: bpB, radius: backPodRadius };
      }
    }

    // 2. Cápsulas dos braços (superior + antebraço/arma)
    let armLUpper: Capsule3D | null = null;
    let armLLower: Capsule3D | null = null;
    if (rig.armL) {
      const sh = worldPos(rig.armL.shoulder, _v0);
      const elb = worldPos(rig.armL.forearm, _v1);
      const tipLocal: Vec3 =
        rig.context.leftArmMode === 'bazooka'
          ? [0, -0.05, weaponReachL]
          : [0, -weaponReachL, 0.03];
      const handTip = offsetWorld(rig.armL.hand, tipLocal, _v2);
      armLUpper = { a: sh, b: elb, radius: Math.max(0.055, armRadiusL * 0.78) };
      armLLower = { a: elb, b: handTip, radius: armRadiusL };
    }

    let armRUpper: Capsule3D | null = null;
    let armRLower: Capsule3D | null = null;
    if (rig.armR) {
      const sh = worldPos(rig.armR.shoulder, _v0);
      const elb = worldPos(rig.armR.forearm, _v1);
      const tipLocal: Vec3 =
        rig.context.rightArmMode === 'bazooka'
          ? [0, -0.05, weaponReachR]
          : [0, -weaponReachR, 0.03];
      const handTip = offsetWorld(rig.armR.hand, tipLocal, _v2);
      armRUpper = { a: sh, b: elb, radius: Math.max(0.055, armRadiusR * 0.78) };
      armRLower = { a: elb, b: handTip, radius: armRadiusR };
    }

    // 3. Braço Esquerdo (superior + antebraço/arma) vs Tronco, Cabeça, Dorso e Solo
    if (armLLower && armLUpper) {
      for (const tCap of torsoCaps) {
        const hitLower = detectCapsuleCollision(armLLower, tCap);
        if (hitLower.colliding) {
          recordHit(iter, hitLower.penetration, 'Braço Esq. ↔ Tronco');
          targetArmLZ = clamp(targetArmLZ + hitLower.penetration * 2.85, -0.25, 1.05);
          targetArmLX = clamp(targetArmLX - hitLower.penetration * 0.65, -0.65, 0.55);
          targetElbowL = clamp(targetElbowL + hitLower.penetration * 1.15, -0.5, 0.55);
        }
        const hitUpper = detectCapsuleCollision(armLUpper, tCap);
        if (hitUpper.colliding && hitUpper.penetration > 0.015) {
          recordHit(iter, hitUpper.penetration, 'Ombro Esq. ↔ Tronco');
          targetArmLZ = clamp(targetArmLZ + hitUpper.penetration * 2.4, -0.25, 1.05);
        }
      }
      const hitHead = detectCapsuleCollision(armLLower, headCap);
      if (hitHead.colliding) {
        recordHit(iter, hitHead.penetration, 'Braço Esq. ↔ Cabeça');
        targetArmLZ = clamp(targetArmLZ + hitHead.penetration * 3.1, -0.25, 1.1);
        targetElbowL = clamp(targetElbowL + hitHead.penetration * 0.9, -0.5, 0.55);
        targetHeadY = clamp(targetHeadY - hitHead.penetration * 0.65, -0.18, 0.18);
      }
      if (backPodCap) {
        const hitPod = detectCapsuleCollision(armLLower, backPodCap);
        if (hitPod.colliding) {
          recordHit(iter, hitPod.penetration, 'Braço Esq. ↔ Dorso');
          targetArmLZ = clamp(targetArmLZ + hitPod.penetration * 2.5, -0.25, 1.05);
          targetArmLX = clamp(targetArmLX - hitPod.penetration * 1.1, -0.65, 0.55);
        }
      }
      // Impede armas compridas (martelo/lâmina/serra) de atravessar o chão
      if (armLLower.b[1] < 0.03) {
        const floorPen = 0.03 - armLLower.b[1];
        recordHit(iter, floorPen, 'Braço Esq. ↔ Solo');
        targetArmLX = clamp(targetArmLX - floorPen * 2.6, -0.75, 0.55);
        targetElbowL = clamp(targetElbowL - floorPen * 1.8, -0.85, 0.55);
      }
    }

    // 4. Braço Direito (superior + antebraço/arma) vs Tronco, Cabeça, Dorso e Solo
    if (armRLower && armRUpper) {
      for (const tCap of torsoCaps) {
        const hitLower = detectCapsuleCollision(armRLower, tCap);
        if (hitLower.colliding) {
          recordHit(iter, hitLower.penetration, 'Braço Dir. ↔ Tronco');
          targetArmRZ = clamp(targetArmRZ - hitLower.penetration * 2.85, -1.05, 0.25);
          targetArmRX = clamp(targetArmRX - hitLower.penetration * 0.65, -0.65, 0.55);
          targetElbowR = clamp(targetElbowR + hitLower.penetration * 1.15, -0.5, 0.55);
        }
        const hitUpper = detectCapsuleCollision(armRUpper, tCap);
        if (hitUpper.colliding && hitUpper.penetration > 0.015) {
          recordHit(iter, hitUpper.penetration, 'Ombro Dir. ↔ Tronco');
          targetArmRZ = clamp(targetArmRZ - hitUpper.penetration * 2.4, -1.05, 0.25);
        }
      }
      const hitHead = detectCapsuleCollision(armRLower, headCap);
      if (hitHead.colliding) {
        recordHit(iter, hitHead.penetration, 'Braço Dir. ↔ Cabeça');
        targetArmRZ = clamp(targetArmRZ - hitHead.penetration * 3.1, -1.1, 0.25);
        targetElbowR = clamp(targetElbowR + hitHead.penetration * 0.9, -0.5, 0.55);
        targetHeadY = clamp(targetHeadY + hitHead.penetration * 0.65, -0.18, 0.18);
      }
      if (backPodCap) {
        const hitPod = detectCapsuleCollision(armRLower, backPodCap);
        if (hitPod.colliding) {
          recordHit(iter, hitPod.penetration, 'Braço Dir. ↔ Dorso');
          targetArmRZ = clamp(targetArmRZ - hitPod.penetration * 2.5, -1.05, 0.25);
          targetArmRX = clamp(targetArmRX - hitPod.penetration * 1.1, -0.65, 0.55);
        }
      }
      if (armRLower.b[1] < 0.03) {
        const floorPen = 0.03 - armRLower.b[1];
        recordHit(iter, floorPen, 'Braço Dir. ↔ Solo');
        targetArmRX = clamp(targetArmRX - floorPen * 2.6, -0.75, 0.55);
        targetElbowR = clamp(targetElbowR - floorPen * 1.8, -0.85, 0.55);
      }
    }

    // 5. Braço Esquerdo vs Braço Direito (evita armas/escudos/punhos se cruzarem)
    if (armLLower && armRLower) {
      const hitArms = detectCapsuleCollision(armLLower, armRLower);
      if (hitArms.colliding) {
        recordHit(iter, hitArms.penetration, 'Braço Esq. ↔ Braço Dir.');
        const push = hitArms.penetration * 2.3;
        targetArmLZ = clamp(targetArmLZ + push, -0.25, 1.05);
        targetArmRZ = clamp(targetArmRZ - push, -1.05, 0.25);
      }
    }

    // 6. Pernas pareadas (TODOS os perfis: bípede, ave, macaco, mola, foguete, rodas, aquático, voo_alado, tanque, quadrúpede, centauro!)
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
          if (hitLegs.colliding) {
            recordHit(iter, hitLegs.penetration, 'Perna Esq. ↔ Perna Dir.');
            const push = hitLegs.penetration * 1.95;
            targetLegLZ = clamp(targetLegLZ + push, -0.12, 0.65);
            targetLegRZ = clamp(targetLegRZ - push, -0.65, 0.12);
          }
        }
      }

      // Braços (incluindo armas cruzando o corpo) vs ambas as pernas!
      if (armLLower) {
        for (const cL of legLCaps) {
          const hit = detectCapsuleCollision(armLLower, cL);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Perna Esq.');
            targetArmLZ = clamp(targetArmLZ + hit.penetration * 2.7, -0.2, 1.05);
            targetArmLX = clamp(targetArmLX - hit.penetration * 0.7, -0.65, 0.55);
          }
        }
        for (const cR of legRCaps) {
          const hit = detectCapsuleCollision(armLLower, cR);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Esq. ↔ Perna Dir.');
            targetArmLZ = clamp(targetArmLZ + hit.penetration * 2.8, -0.2, 1.05);
          }
        }
      }
      if (armRLower) {
        for (const cR of legRCaps) {
          const hit = detectCapsuleCollision(armRLower, cR);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Perna Dir.');
            targetArmRZ = clamp(targetArmRZ - hit.penetration * 2.7, -1.05, 0.2);
            targetArmRX = clamp(targetArmRX - hit.penetration * 0.7, -0.65, 0.55);
          }
        }
        for (const cL of legLCaps) {
          const hit = detectCapsuleCollision(armRLower, cL);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Braço Dir. ↔ Perna Esq.');
            targetArmRZ = clamp(targetArmRZ - hit.penetration * 2.8, -1.05, 0.2);
          }
        }
      }
    }

    // 7. Multi-Pernas (Aranha / Centopeia / Centauro): impede pernas adjacentes e braços de se atravessarem!
    const resolveMultiSide = (
      bones: readonly THREE.Bone[] | undefined,
      targets: number[] | null,
      sideSign: 1 | -1,
      armCap: Capsule3D | null,
      sideLabel: string,
    ): void => {
      if (!bones || !targets || bones.length === 0) return;
      const caps: Capsule3D[] = [];
      for (let i = 0; i < bones.length; i += 1) {
        const b = bones[i]!;
        const p0 = worldPos(b, _v0);
        const p1 = offsetWorld(b, [sideSign * 0.34, -0.22, 0], _v1);
        caps.push({ a: p0, b: p1, radius: 0.044 });
      }
      for (let i = 0; i < caps.length - 1; i += 1) {
        const hit = detectCapsuleCollision(caps[i]!, caps[i + 1]!);
        if (hit.colliding) {
          recordHit(iter, hit.penetration, `Multi-Perna ${sideLabel} ${i + 1}↔${i + 2}`);
          const spread = hit.penetration * 2.6;
          targets[i] = clamp(targets[i]! + sideSign * spread, -0.58, 0.58);
          targets[i + 1] = clamp(targets[i + 1]! - sideSign * spread, -0.58, 0.58);
        }
      }
      if (armCap && caps[0]) {
        const hitFront = detectCapsuleCollision(armCap, caps[0]);
        if (hitFront.colliding) {
          recordHit(iter, hitFront.penetration, `Braço ${sideLabel} ↔ Multi-Perna`);
          if (sideSign > 0) {
            targetArmLZ = clamp(targetArmLZ + hitFront.penetration * 2.2, -0.25, 1.05);
            targetArmLX = clamp(targetArmLX - hitFront.penetration * 1.4, -0.65, 0.55);
          } else {
            targetArmRZ = clamp(targetArmRZ - hitFront.penetration * 2.2, -1.05, 0.25);
            targetArmRX = clamp(targetArmRX - hitFront.penetration * 1.4, -0.65, 0.55);
          }
          targets[0] = clamp(targets[0]! - sideSign * hitFront.penetration * 1.8, -0.58, 0.58);
        }
      }
    };
    resolveMultiSide(multiL, targetMultiL, 1, armLLower, 'Esq.');
    resolveMultiSide(multiR, targetMultiR, -1, armRLower, 'Dir.');

    // 8. Tentáculos Hidrostáticos do Kraken (24 segmentos): evita entrelaçamento entre tentáculos adjacentes!
    const resolveTentacleSide = (
      chains: readonly (readonly [THREE.Bone, THREE.Bone, THREE.Bone])[] | undefined,
      targets: number[] | null,
      sideSign: 1 | -1,
      sideLabel: string,
    ): Capsule3D[] => {
      if (!chains || !targets || chains.length === 0) return [];
      const caps: Capsule3D[] = [];
      for (let i = 0; i < chains.length; i += 1) {
        const [b0, b1, b2] = chains[i]!;
        const p0 = worldPos(b0, _v0);
        const p1 = worldPos(b1, _v1);
        const p2 = worldPos(b2, _v2);
        const tip = offsetWorld(b2, [sideSign * 0.1, -0.1, 0], _v3);
        caps.push({ a: p0, b: p1, radius: 0.05 });
        caps.push({ a: p1, b: p2, radius: 0.042 });
        caps.push({ a: p2, b: tip, radius: 0.032 });
      }
      for (let i = 0; i < chains.length - 1; i += 1) {
        for (let k = 0; k < 3; k += 1) {
          const hit = detectCapsuleCollision(caps[i * 3 + k]!, caps[(i + 1) * 3 + k]!);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, `Tentáculo ${sideLabel} ${i + 1}↔${i + 2}`);
            const spread = hit.penetration * 2.2;
            targets[i] = clamp(targets[i]! + sideSign * spread, -0.55, 0.55);
            targets[i + 1] = clamp(targets[i + 1]! - sideSign * spread, -0.55, 0.55);
          }
        }
      }
      return caps;
    };
    const tentCapsL = resolveTentacleSide(tentL, targetTentL, 1, 'Esq.');
    const tentCapsR = resolveTentacleSide(tentR, targetTentR, -1, 'Dir.');
    if (tentCapsL.length > 0 && tentCapsR.length > 0 && targetTentL && targetTentR) {
      // Impede os tentáculos mais internos de cada lado de cruzarem a linha central
      const innerL = tentCapsL[1];
      const innerR = tentCapsR[1];
      if (innerL && innerR) {
        const hitCenter = detectCapsuleCollision(innerL, innerR);
        if (hitCenter.colliding) {
          recordHit(iter, hitCenter.penetration, 'Tentáculos Esq. ↔ Dir.');
          targetTentL[0] = clamp(targetTentL[0]! + hitCenter.penetration * 2.0, -0.55, 0.55);
          targetTentR[0] = clamp(targetTentR[0]! - hitCenter.penetration * 2.0, -0.55, 0.55);
        }
      }
    }

    // 9. Cauda (todas as vértebras distais + ponta/ferrão) vs Cabeça, Tronco, Dorso, Pernas, Braços e Solo!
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
        const hitHead = detectCapsuleCollision(tCap, headCap);
        if (hitHead.colliding) {
          recordHit(iter, hitHead.penetration, 'Cauda ↔ Cabeça');
          targetTailX = clamp(targetTailX - hitHead.penetration * 4.0, -1.35, 0.55);
          targetHeadX = clamp(targetHeadX + hitHead.penetration * 0.45, -0.18, 0.18);
          if (hitHead.penetration > 0.03) {
            const sideDir = hitHead.normal[0] >= 0 ? 1 : -1;
            targetTailY = clamp(targetTailY + sideDir * hitHead.penetration * 1.4, -0.75, 0.75);
          }
        }
        // Segmentos distais (2..3) testam contra tronco; todos testam contra dorso, pernas, braços e solo
        if (ci >= 1) {
          for (const trCap of torsoCaps) {
            const hitTorso = detectCapsuleCollision(tCap, trCap);
            if (hitTorso.colliding) {
              recordHit(iter, hitTorso.penetration, 'Cauda ↔ Tronco');
              targetTailX = clamp(targetTailX - hitTorso.penetration * 3.2, -1.35, 0.55);
            }
          }
        }
        if (backPodCap && ci >= 1) {
          const hitPod = detectCapsuleCollision(tCap, backPodCap);
          if (hitPod.colliding) {
            recordHit(iter, hitPod.penetration, 'Cauda ↔ Dorso');
            targetTailX = clamp(targetTailX - hitPod.penetration * 2.8, -1.35, 0.55);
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
        // Evita a cauda enterrar abaixo do solo
        const minY = Math.min(tCap.a[1], tCap.b[1]);
        if (minY < 0.035) {
          const floorPen = 0.035 - minY;
          recordHit(iter, floorPen, 'Cauda ↔ Solo');
          targetTailX = clamp(targetTailX + floorPen * 2.6, -1.35, 0.7);
        }
      }
    }

    // 10. Asas Dorsais vs Braços, Tronco, Cabeça, Dorso, Cauda e Asa Oposta!
    if (rig.wings) {
      const wL0 = worldPos(rig.wings.wingL, _v0);
      const wLMid = offsetWorld(rig.wings.wingL, [wingSpan * 0.52, 0.09, -0.1], _v1);
      const wL1 = offsetWorld(rig.wings.wingL, [wingSpan, 0.16, -0.2], _v2);
      const wingLCaps: readonly Capsule3D[] = [
        { a: wL0, b: wLMid, radius: 0.065 },
        { a: wLMid, b: wL1, radius: 0.06 },
      ];

      const wR0 = worldPos(rig.wings.wingR, _v0);
      const wRMid = offsetWorld(rig.wings.wingR, [-wingSpan * 0.52, 0.09, -0.1], _v1);
      const wR1 = offsetWorld(rig.wings.wingR, [-wingSpan, 0.16, -0.2], _v2);
      const wingRCaps: readonly Capsule3D[] = [
        { a: wR0, b: wRMid, radius: 0.065 },
        { a: wRMid, b: wR1, radius: 0.06 },
      ];

      for (const wcL of wingLCaps) {
        if (armLLower) {
          const hit = detectCapsuleCollision(wcL, armLLower);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Esq. ↔ Braço Esq.');
            targetWingLY = clamp(targetWingLY - hit.penetration * 2.5, -0.9, 0.45);
            targetWingLZ = clamp(targetWingLZ + hit.penetration * 1.1, -0.4, 0.65);
          }
        }
        if (armLUpper) {
          const hit = detectCapsuleCollision(wcL, armLUpper);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Esq. ↔ Ombro Esq.');
            targetWingLY = clamp(targetWingLY - hit.penetration * 2.2, -0.9, 0.45);
          }
        }
        const hitHead = detectCapsuleCollision(wcL, headCap);
        if (hitHead.colliding) {
          recordHit(iter, hitHead.penetration, 'Asa Esq. ↔ Cabeça');
          targetWingLY = clamp(targetWingLY - hitHead.penetration * 2.6, -0.9, 0.45);
        }
        if (backPodCap) {
          const hitPod = detectCapsuleCollision(wcL, backPodCap);
          if (hitPod.colliding && hitPod.penetration > 0.025) {
            recordHit(iter, hitPod.penetration, 'Asa Esq. ↔ Dorso');
            targetWingLY = clamp(targetWingLY + hitPod.penetration * 1.6, -0.9, 0.55);
            targetWingLZ = clamp(targetWingLZ + hitPod.penetration * 1.4, -0.4, 0.65);
          }
        }
        for (const tCap of tailCaps) {
          const hitT = detectCapsuleCollision(wcL, tCap);
          if (hitT.colliding) {
            recordHit(iter, hitT.penetration, 'Asa Esq. ↔ Cauda');
            targetWingLZ = clamp(targetWingLZ + hitT.penetration * 1.8, -0.4, 0.65);
          }
        }
      }

      for (const wcR of wingRCaps) {
        if (armRLower) {
          const hit = detectCapsuleCollision(wcR, armRLower);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Dir. ↔ Braço Dir.');
            targetWingRY = clamp(targetWingRY + hit.penetration * 2.5, -0.45, 0.9);
            targetWingRZ = clamp(targetWingRZ - hit.penetration * 1.1, -0.65, 0.4);
          }
        }
        if (armRUpper) {
          const hit = detectCapsuleCollision(wcR, armRUpper);
          if (hit.colliding) {
            recordHit(iter, hit.penetration, 'Asa Dir. ↔ Ombro Dir.');
            targetWingRY = clamp(targetWingRY + hit.penetration * 2.2, -0.45, 0.9);
          }
        }
        const hitHead = detectCapsuleCollision(wcR, headCap);
        if (hitHead.colliding) {
          recordHit(iter, hitHead.penetration, 'Asa Dir. ↔ Cabeça');
          targetWingRY = clamp(targetWingRY + hitHead.penetration * 2.6, -0.45, 0.9);
        }
        if (backPodCap) {
          const hitPod = detectCapsuleCollision(wcR, backPodCap);
          if (hitPod.colliding && hitPod.penetration > 0.025) {
            recordHit(iter, hitPod.penetration, 'Asa Dir. ↔ Dorso');
            targetWingRY = clamp(targetWingRY - hitPod.penetration * 1.6, -0.55, 0.9);
            targetWingRZ = clamp(targetWingRZ - hitPod.penetration * 1.4, -0.65, 0.4);
          }
        }
        for (const tCap of tailCaps) {
          const hitT = detectCapsuleCollision(wcR, tCap);
          if (hitT.colliding) {
            recordHit(iter, hitT.penetration, 'Asa Dir. ↔ Cauda');
            targetWingRZ = clamp(targetWingRZ - hitT.penetration * 1.8, -0.65, 0.4);
          }
        }
      }

      // Asas esquerda e direita não podem atravessar uma na outra quando dobradas atrás
      const hitWings = detectCapsuleCollision(wingLCaps[1]!, wingRCaps[1]!);
      if (hitWings.colliding) {
        recordHit(iter, hitWings.penetration, 'Asa Esq. ↔ Asa Dir.');
        targetWingLY = clamp(targetWingLY + hitWings.penetration * 1.8, -0.9, 0.55);
        targetWingRY = clamp(targetWingRY - hitWings.penetration * 1.8, -0.55, 0.9);
      }
    }
  }

  // Suavização temporal exponencial criticamente amortecida (zero tremulação!)
  state.armLZ += (targetArmLZ - state.armLZ) * blend;
  state.armLX += (targetArmLX - state.armLX) * blend;
  state.elbowL += (targetElbowL - state.elbowL) * blend;
  state.armRZ += (targetArmRZ - state.armRZ) * blend;
  state.armRX += (targetArmRX - state.armRX) * blend;
  state.elbowR += (targetElbowR - state.elbowR) * blend;
  state.legLZ += (targetLegLZ - state.legLZ) * blend;
  state.legLX += (targetLegLX - state.legLX) * blend;
  state.legRZ += (targetLegRZ - state.legRZ) * blend;
  state.legRX += (targetLegRX - state.legRX) * blend;
  state.headX += (targetHeadX - state.headX) * blend;
  state.headY += (targetHeadY - state.headY) * blend;
  state.tailX += (targetTailX - state.tailX) * blend;
  state.tailY += (targetTailY - state.tailY) * blend;
  state.wingLY += (targetWingLY - state.wingLY) * blend;
  state.wingLZ += (targetWingLZ - state.wingLZ) * blend;
  state.wingRY += (targetWingRY - state.wingRY) * blend;
  state.wingRZ += (targetWingRZ - state.wingRZ) * blend;

  const smoothArray = (arr: number[], targets: number[] | null): number => {
    if (!targets) {
      decayArray(arr, keep);
      return 0;
    }
    ensureLength(arr, targets.length);
    let sum = 0;
    for (let i = 0; i < targets.length; i += 1) {
      arr[i] = (arr[i] ?? 0) + (targets[i]! - (arr[i] ?? 0)) * blend;
      sum += Math.abs(arr[i]!);
    }
    return sum;
  };

  const extraRad =
    smoothArray(state.multiLegL, targetMultiL) +
    smoothArray(state.multiLegR, targetMultiR) +
    smoothArray(state.tentacleL, targetTentL) +
    smoothArray(state.tentacleR, targetTentR);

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
  if (multiL && baseMultiL) {
    for (let i = 0; i < multiL.length; i += 1) {
      multiL[i]!.rotation.y = baseMultiL[i]! + (state.multiLegL[i] ?? 0);
    }
  }
  if (multiR && baseMultiR) {
    for (let i = 0; i < multiR.length; i += 1) {
      multiR[i]!.rotation.y = baseMultiR[i]! + (state.multiLegR[i] ?? 0);
    }
  }
  if (tentL && baseTentL) {
    for (let i = 0; i < tentL.length; i += 1) {
      tentL[i]![0].rotation.y = baseTentL[i]! + (state.tentacleL[i] ?? 0);
    }
  }
  if (tentR && baseTentR) {
    for (let i = 0; i < tentR.length; i += 1) {
      tentR[i]![0].rotation.y = baseTentR[i]! + (state.tentacleR[i] ?? 0);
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
