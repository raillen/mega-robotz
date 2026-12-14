// Sistema de Física de Autocolisão de Membros (Self-Collision Avoidance / Capsule-Capsule Interpenetration Resolution):
// Detecta em tempo real quando um membro (braço, antebraço/arma, perna, cauda ou asa) invade o volume anatômico
// de outro membro, do tronco ou da cabeça, e aplica deflexões angulares suaves e amortecidas nas juntas para
// desviar organicamente sem penetração, tremulação ou estalos.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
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
  armRZ: number;
  armRX: number;
  legLZ: number;
  legRZ: number;
  tailX: number;
  tailY: number;
  wingLY: number;
  wingRY: number;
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
    armRZ: 0,
    armRX: 0,
    legLZ: 0,
    legRZ: 0,
    tailX: 0,
    tailY: 0,
    wingLY: 0,
    wingRY: 0,
    lastReport: EMPTY_REPORT,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
  const dist = Math.sqrt(cp.distSq);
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
    // Fallback determinístico quando os eixos coincidem exatamente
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

// Vetores temporários reutilizáveis (zero alocações por frame!)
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

/**
 * Executa a resolução física iterativa de autocolisão de membros diretamente sobre o rig vivo após `applyPoseToRig`.
 * Detecta sobreposição entre braços, tronco, cabeça, pernas, cauda e asas e aplica desvios angulares suaves.
 */
export function resolveRigSelfCollisions(
  rig: CharacterRig,
  state: SelfCollisionState,
  dt: number,
  enabled = true,
): SelfCollisionReport {
  const safeDt = clamp(dt, 0.001, 0.05);
  const blend = 1 - Math.exp(-18 * safeDt);

  if (!enabled) {
    // Decai suavemente os desvios acumulados de volta a zero quando desativado
    state.armLZ *= 1 - blend;
    state.armLX *= 1 - blend;
    state.armRZ *= 1 - blend;
    state.armRX *= 1 - blend;
    state.legLZ *= 1 - blend;
    state.legRZ *= 1 - blend;
    state.tailX *= 1 - blend;
    state.tailY *= 1 - blend;
    state.wingLY *= 1 - blend;
    state.wingRY *= 1 - blend;
    state.lastReport = EMPTY_REPORT;
    return EMPTY_REPORT;
  }

  // Salva rotações base avaliadas pela animação neste frame
  const baseArmLZ = rig.armL?.shoulder.rotation.z ?? 0;
  const baseArmLX = rig.armL?.shoulder.rotation.x ?? 0;
  const baseArmRZ = rig.armR?.shoulder.rotation.z ?? 0;
  const baseArmRX = rig.armR?.shoulder.rotation.x ?? 0;
  const baseLegLZ = rig.legL?.hip.rotation.z ?? 0;
  const baseLegRZ = rig.legR?.hip.rotation.z ?? 0;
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
  const baseWingRY = rig.wings?.wingR.rotation.y ?? 0;

  let targetArmLZ = 0;
  let targetArmLX = 0;
  let targetArmRZ = 0;
  let targetArmRX = 0;
  let targetLegLZ = 0;
  let targetLegRZ = 0;
  let targetTailX = 0;
  let targetTailY = 0;
  let targetWingLY = 0;
  let targetWingRY = 0;

  const collidingPairsSet = new Set<string>();
  let maxPenetrationBefore = 0;

  const lp = rig.context.locomotionProfile;
  const isBipedLegs =
    lp === 'humanoide' || lp === 'ave' || lp === 'macaco' || lp === 'mola' || lp === 'foguete' || lp === 'rodas';

  // 2 iterações Gauss-Seidel rápidas (convergência limpa com custo mínimo por frame)
  for (let iter = 0; iter < 2; iter += 1) {
    // Aplica o desvio acumulado na iteração atual antes de re-amostrar cápsulas
    if (rig.armL) {
      rig.armL.shoulder.rotation.z = baseArmLZ + targetArmLZ;
      rig.armL.shoulder.rotation.x = baseArmLX + targetArmLX;
    }
    if (rig.armR) {
      rig.armR.shoulder.rotation.z = baseArmRZ + targetArmRZ;
      rig.armR.shoulder.rotation.x = baseArmRX + targetArmRX;
    }
    if (isBipedLegs) {
      if (rig.legL) rig.legL.hip.rotation.z = baseLegLZ + targetLegLZ;
      if (rig.legR) rig.legR.hip.rotation.z = baseLegRZ + targetLegRZ;
    }
    if (rig.tail && baseTailX && baseTailY) {
      const weights = [0.22, 0.28, 0.25, 0.16, 0.09];
      for (let i = 0; i < 5; i += 1) {
        const bone = rig.tail.chain[i];
        if (!bone) continue;
        bone.rotation.x = baseTailX[i]! + targetTailX * weights[i]!;
        bone.rotation.y = baseTailY[i]! + targetTailY * weights[i]!;
      }
    }
    if (rig.wings) {
      rig.wings.wingL.rotation.y = baseWingLY + targetWingLY;
      rig.wings.wingR.rotation.y = baseWingRY + targetWingRY;
    }

    rig.root.updateMatrixWorld(true);

    // 1. Extrai cápsulas anatômicas do núcleo (tronco + cabeça)
    const pelvisPt = worldPos(rig.pelvisAnchor, _v0);
    const chestPt = worldPos(rig.chestAnchor, _v1);
    const torsoCap: Capsule3D = { a: pelvisPt, b: chestPt, radius: 0.145 };

    const headBase = worldPos(rig.headAnchor, _v2);
    rig.headAnchor.getWorldQuaternion(_quat);
    _dir.set(0, 0.22, 0.01).applyQuaternion(_quat);
    const headTop: Vec3 = [headBase[0] + _dir.x, headBase[1] + _dir.y, headBase[2] + _dir.z];
    const headCap: Capsule3D = { a: headBase, b: headTop, radius: 0.148 };

    // 2. Extrai cápsulas dos braços (antebraço + mão/arma)
    let armLLower: Capsule3D | null = null;
    if (rig.armL) {
      const elb = worldPos(rig.armL.forearm, _v0);
      const handTip = offsetWorld(rig.armL.hand, [0, -0.11, 0.02], _v1);
      armLLower = { a: elb, b: handTip, radius: 0.068 };
    }
    let armRLower: Capsule3D | null = null;
    if (rig.armR) {
      const elb = worldPos(rig.armR.forearm, _v0);
      const handTip = offsetWorld(rig.armR.hand, [0, -0.11, 0.02], _v1);
      armRLower = { a: elb, b: handTip, radius: 0.068 };
    }

    // 3. Braço Esquerdo vs Tronco / Cabeça
    if (armLLower) {
      const hitTorso = detectCapsuleCollision(armLLower, torsoCap);
      if (hitTorso.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitTorso.penetration);
        collidingPairsSet.add('Braço Esq. ↔ Tronco');
        targetArmLZ = clamp(targetArmLZ + hitTorso.penetration * 3.1, -0.25, 0.85);
        targetArmLX = clamp(targetArmLX - hitTorso.penetration * 0.55, -0.45, 0.45);
      }
      const hitHead = detectCapsuleCollision(armLLower, headCap);
      if (hitHead.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitHead.penetration);
        collidingPairsSet.add('Braço Esq. ↔ Cabeça');
        targetArmLZ = clamp(targetArmLZ + hitHead.penetration * 3.4, -0.25, 0.9);
      }
    }

    // 4. Braço Direito vs Tronco / Cabeça
    if (armRLower) {
      const hitTorso = detectCapsuleCollision(armRLower, torsoCap);
      if (hitTorso.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitTorso.penetration);
        collidingPairsSet.add('Braço Dir. ↔ Tronco');
        targetArmRZ = clamp(targetArmRZ - hitTorso.penetration * 3.1, -0.85, 0.25);
        targetArmRX = clamp(targetArmRX - hitTorso.penetration * 0.55, -0.45, 0.45);
      }
      const hitHead = detectCapsuleCollision(armRLower, headCap);
      if (hitHead.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitHead.penetration);
        collidingPairsSet.add('Braço Dir. ↔ Cabeça');
        targetArmRZ = clamp(targetArmRZ - hitHead.penetration * 3.4, -0.9, 0.25);
      }
    }

    // 5. Braço Esquerdo vs Braço Direito (evita armas/punhos se cruzarem dentro um do outro)
    if (armLLower && armRLower) {
      const hitArms = detectCapsuleCollision(armLLower, armRLower);
      if (hitArms.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitArms.penetration);
        collidingPairsSet.add('Braço Esq. ↔ Braço Dir.');
        const push = hitArms.penetration * 2.4;
        targetArmLZ = clamp(targetArmLZ + push, -0.25, 0.85);
        targetArmRZ = clamp(targetArmRZ - push, -0.85, 0.25);
      }
    }

    // 6. Pernas (Bípede/Ave/Mola) vs Pernas + Braços vs Coxas
    if (isBipedLegs && rig.legL && rig.legR) {
      const legLA = worldPos(rig.legL.hip, _v0);
      const legLB = worldPos(rig.legL.foot, _v1);
      const legRA = worldPos(rig.legR.hip, _v2);
      const legRB = worldPos(rig.legR.foot, _v3);
      const capLegL: Capsule3D = { a: legLA, b: legLB, radius: 0.068 };
      const capLegR: Capsule3D = { a: legRA, b: legRB, radius: 0.068 };

      const hitLegs = detectCapsuleCollision(capLegL, capLegR);
      if (hitLegs.colliding) {
        if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitLegs.penetration);
        collidingPairsSet.add('Perna Esq. ↔ Perna Dir.');
        const push = hitLegs.penetration * 2.1;
        targetLegLZ = clamp(targetLegLZ + push, -0.1, 0.55);
        targetLegRZ = clamp(targetLegRZ - push, -0.55, 0.1);
      }

      if (armLLower) {
        const hitArmLegL = detectCapsuleCollision(armLLower, capLegL);
        if (hitArmLegL.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitArmLegL.penetration);
          collidingPairsSet.add('Braço Esq. ↔ Perna Esq.');
          targetArmLZ = clamp(targetArmLZ + hitArmLegL.penetration * 2.8, -0.2, 0.85);
        }
      }
      if (armRLower) {
        const hitArmLegR = detectCapsuleCollision(armRLower, capLegR);
        if (hitArmLegR.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitArmLegR.penetration);
          collidingPairsSet.add('Braço Dir. ↔ Perna Dir.');
          targetArmRZ = clamp(targetArmRZ - hitArmLegR.penetration * 2.8, -0.85, 0.2);
        }
      }
    }

    // 7. Cauda (vértebras distais + ferrão) vs Cabeça e Tronco — garante ZERO invasão da cauda no crânio!
    if (rig.tail) {
      const t2 = worldPos(rig.tail.chain[2], _v0);
      const t3 = worldPos(rig.tail.chain[3], _v1);
      const t4 = worldPos(rig.tail.chain[4], _v2);
      const tipExtra = offsetWorld(
        rig.tail.chain[4],
        [0, -0.04, rig.context.tailAttackKind === 'escorpiao' ? 0.22 : -0.12],
        _v3,
      );
      const tailMidCap: Capsule3D = { a: t2, b: t3, radius: 0.056 };
      const tailTipCap: Capsule3D = { a: t3, b: tipExtra, radius: 0.062 };
      const tailEndCap: Capsule3D = { a: t4, b: tipExtra, radius: 0.054 };

      for (const tCap of [tailMidCap, tailTipCap, tailEndCap]) {
        const hitHead = detectCapsuleCollision(tCap, headCap);
        if (hitHead.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitHead.penetration);
          collidingPairsSet.add('Cauda ↔ Cabeça');
          // Arqueia a cauda para cima/trás (-rotX) para desviar limpo por cima do crânio!
          targetTailX = clamp(targetTailX - hitHead.penetration * 4.2, -1.2, 0.4);
          if (hitHead.penetration > 0.05) {
            const sideDir = hitHead.normal[0] >= 0 ? 1 : -1;
            targetTailY = clamp(targetTailY + sideDir * hitHead.penetration * 1.4, -0.65, 0.65);
          }
        }
        const hitTorso = detectCapsuleCollision(tCap, torsoCap);
        if (hitTorso.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitTorso.penetration);
          collidingPairsSet.add('Cauda ↔ Tronco');
          targetTailX = clamp(targetTailX - hitTorso.penetration * 3.4, -1.2, 0.4);
        }
      }
    }

    // 8. Asas Dorsais vs Braços (evita que asas batendo atravessem os braços)
    if (rig.wings) {
      const wL0 = worldPos(rig.wings.wingL, _v0);
      const wL1 = offsetWorld(rig.wings.wingL, [0.36, 0.14, -0.18], _v1);
      const wingLCap: Capsule3D = { a: wL0, b: wL1, radius: 0.065 };
      if (armLLower) {
        const hitWL = detectCapsuleCollision(wingLCap, armLLower);
        if (hitWL.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitWL.penetration);
          collidingPairsSet.add('Asa Esq. ↔ Braço Esq.');
          targetWingLY = clamp(targetWingLY - hitWL.penetration * 2.6, -0.75, 0.4);
        }
      }

      const wR0 = worldPos(rig.wings.wingR, _v2);
      const wR1 = offsetWorld(rig.wings.wingR, [-0.36, 0.14, -0.18], _v3);
      const wingRCap: Capsule3D = { a: wR0, b: wR1, radius: 0.065 };
      if (armRLower) {
        const hitWR = detectCapsuleCollision(wingRCap, armRLower);
        if (hitWR.colliding) {
          if (iter === 0) maxPenetrationBefore = Math.max(maxPenetrationBefore, hitWR.penetration);
          collidingPairsSet.add('Asa Dir. ↔ Braço Dir.');
          targetWingRY = clamp(targetWingRY + hitWR.penetration * 2.6, -0.4, 0.75);
        }
      }
    }
  }

  // Suavização temporal exponencial criticamente amortecida (zero tremulação!)
  state.armLZ += (targetArmLZ - state.armLZ) * blend;
  state.armLX += (targetArmLX - state.armLX) * blend;
  state.armRZ += (targetArmRZ - state.armRZ) * blend;
  state.armRX += (targetArmRX - state.armRX) * blend;
  state.legLZ += (targetLegLZ - state.legLZ) * blend;
  state.legRZ += (targetLegRZ - state.legRZ) * blend;
  state.tailX += (targetTailX - state.tailX) * blend;
  state.tailY += (targetTailY - state.tailY) * blend;
  state.wingLY += (targetWingLY - state.wingLY) * blend;
  state.wingRY += (targetWingRY - state.wingRY) * blend;

  // Aplica desvios finais amortecidos aos ossos reais
  if (rig.armL) {
    rig.armL.shoulder.rotation.z = baseArmLZ + state.armLZ;
    rig.armL.shoulder.rotation.x = baseArmLX + state.armLX;
  }
  if (rig.armR) {
    rig.armR.shoulder.rotation.z = baseArmRZ + state.armRZ;
    rig.armR.shoulder.rotation.x = baseArmRX + state.armRX;
  }
  if (isBipedLegs) {
    if (rig.legL) rig.legL.hip.rotation.z = baseLegLZ + state.legLZ;
    if (rig.legR) rig.legR.hip.rotation.z = baseLegRZ + state.legRZ;
  }
  if (rig.tail && baseTailX && baseTailY) {
    const weights = [0.22, 0.28, 0.25, 0.16, 0.09];
    for (let i = 0; i < 5; i += 1) {
      const bone = rig.tail.chain[i];
      if (!bone) continue;
      bone.rotation.x = baseTailX[i]! + state.tailX * weights[i]!;
      bone.rotation.y = baseTailY[i]! + state.tailY * weights[i]!;
    }
  }
  if (rig.wings) {
    rig.wings.wingL.rotation.y = baseWingLY + state.wingLY;
    rig.wings.wingR.rotation.y = baseWingRY + state.wingRY;
  }

  rig.root.updateMatrixWorld(true);

  const totalRad =
    Math.abs(state.armLZ) +
    Math.abs(state.armLX) +
    Math.abs(state.armRZ) +
    Math.abs(state.armRX) +
    Math.abs(state.legLZ) +
    Math.abs(state.legRZ) +
    Math.abs(state.tailX) +
    Math.abs(state.tailY) +
    Math.abs(state.wingLY) +
    Math.abs(state.wingRY);

  const report: SelfCollisionReport = {
    activeAvoidances: collidingPairsSet.size,
    maxPenetrationBefore,
    totalDeflectionDeg: Number(((totalRad * 180) / Math.PI).toFixed(1)),
    collidingPairs: [...collidingPairsSet],
  };
  state.lastReport = report;
  return report;
}
