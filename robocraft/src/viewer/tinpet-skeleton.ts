import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';
import type { BodyPlan } from '../model/customization.ts';
import { hasAnyDismantledPart, type DismantlePartId, type DismantleState } from './dismantle.ts';
import type { ArmRigBones, CharacterRig, LegRigBones, TailRigBones, WingRigBones } from './rig.ts';

export interface TinpetAnchorInput {
  readonly bodyPlan: BodyPlan;
  readonly torsoScale: Vec3;
  readonly chestRel: Vec3;
  readonly headRelChest: Vec3;
  readonly armLPos?: Vec3 | undefined;
  readonly armRPos?: Vec3 | undefined;
  readonly legLPos?: Vec3 | undefined;
  readonly legRPos?: Vec3 | undefined;
  readonly backPodPos?: Vec3 | undefined;
  readonly wingsPos?: Vec3 | undefined;
  readonly acessorioPos?: Vec3 | undefined;
  readonly acessorioKind?: 'pod' | 'wings' | 'tail' | 'none' | undefined;
  /** Posição local da raiz da cauda (`tail_0`) no espaço de `pelvisAnchor` (quando `attach.id === 'tail'`). */
  readonly tailRootPelvis?: Vec3 | undefined;
  /** Posição local da raiz da cauda (`tail_0`) no espaço de `chestAnchor` (quando `acessorio` clássico é cauda). */
  readonly tailRootChest?: Vec3 | undefined;
  /** Z dos segmentos da centopeia em espaço `pelvisAnchor` (quando `bodyPlan === 'centopeia'`). */
  readonly centipedeSegmentZ?: readonly number[] | undefined;
}

export interface TinpetBridgeSpec {
  readonly partId: DismantlePartId;
  readonly parent: 'pelvis' | 'chest';
  readonly from: Vec3;
  readonly to: Vec3;
  readonly kind: 'pod' | 'wings' | 'tail';
}

export interface TinpetSkeletonPlan {
  readonly pelvisCenter: Vec3;
  readonly chestRel: Vec3;
  readonly clavicleCenter: Vec3;
  readonly headRelChest: Vec3;
  readonly lumbarBridge: readonly [Vec3, Vec3];
  readonly thoracicBridge: readonly [Vec3, Vec3];
  readonly cervicalBridge: readonly [Vec3, Vec3];
  readonly clavicleL?: readonly [Vec3, Vec3] | undefined;
  readonly clavicleR?: readonly [Vec3, Vec3] | undefined;
  readonly pelvisL?: readonly [Vec3, Vec3] | undefined;
  readonly pelvisR?: readonly [Vec3, Vec3] | undefined;
  readonly dorsalBridges: readonly TinpetBridgeSpec[];
  readonly tailBridge?: TinpetBridgeSpec | undefined;
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function dist3(a: Vec3, b: Vec3): number {
  return len3(sub3(a, b));
}

/** Projeta um ponto `p` sobre o segmento `a -> b` (clamped em [0, 1]), garantindo ancoragem exata na coluna. */
export function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const ab = sub3(b, a);
  const abLenSq = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  if (abLenSq < 1e-8) return a;
  const ap = sub3(p, a);
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / abLenSq));
  return lerp3(a, b, t);
}

/**
 * Calcula todos os pontos-âncora e pontes ósseas do endoesqueleto Tinpet a partir dos
 * sockets REAIS do robô montado, garantindo conectividade contínua entre:
 * pelve ↔ coluna lombar ↔ dobradiça torácica ↔ clavícula ↔ coluna cervical ↔ crânio,
 * além de pontes dedicadas para dorso (`backPod`/`acessorio`), asas (`wings`) e cauda (`tail`).
 */
export function planTinpetSkeletonAnchors(input: TinpetAnchorInput): TinpetSkeletonPlan {
  const { chestRel, headRelChest, armLPos, armRPos, legLPos, legRPos, torsoScale } = input;

  // 1. Centro pélvico real (ponto médio entre os quadris, ou base do tronco se sem pernas)
  let pelvisCenter: Vec3;
  if (legLPos && legRPos) {
    pelvisCenter = [
      (legLPos[0] + legRPos[0]) * 0.5,
      (legLPos[1] + legRPos[1]) * 0.5,
      (legLPos[2] + legRPos[2]) * 0.5,
    ];
  } else if (legLPos) {
    pelvisCenter = [0, legLPos[1], legLPos[2]];
  } else if (legRPos) {
    pelvisCenter = [0, legRPos[1], legRPos[2]];
  } else {
    pelvisCenter = [0, -0.02 * torsoScale[1], 0];
  }

  // 2. Centro clavicular real no espaço de `chestAnchor` (ponto médio entre os ombros reais)
  let clavicleCenter: Vec3;
  if (armLPos && armRPos) {
    clavicleCenter = [
      (armLPos[0] + armRPos[0]) * 0.5,
      (armLPos[1] + armRPos[1]) * 0.5,
      (armLPos[2] + armRPos[2]) * 0.5,
    ];
  } else if (armLPos) {
    clavicleCenter = [0, armLPos[1], armLPos[2]];
  } else if (armRPos) {
    clavicleCenter = [0, armRPos[1], armRPos[2]];
  } else {
    clavicleCenter = lerp3([0, 0, 0], headRelChest, 0.55);
  }

  const spineStartChest: Vec3 = [0, 0, 0];
  const lumbarBridge: readonly [Vec3, Vec3] = [pelvisCenter, chestRel];
  const thoracicBridge: readonly [Vec3, Vec3] = [spineStartChest, clavicleCenter];
  const cervicalBridge: readonly [Vec3, Vec3] = [clavicleCenter, headRelChest];

  const clavicleL: readonly [Vec3, Vec3] | undefined = armLPos ? [clavicleCenter, armLPos] : undefined;
  const clavicleR: readonly [Vec3, Vec3] | undefined = armRPos ? [clavicleCenter, armRPos] : undefined;
  const pelvisL: readonly [Vec3, Vec3] | undefined = legLPos ? [pelvisCenter, legLPos] : undefined;
  const pelvisR: readonly [Vec3, Vec3] | undefined = legRPos ? [pelvisCenter, legRPos] : undefined;

  // 3. Pontes dorsais (backPod, wings, acessorio não-cauda) conectando direto à coluna torácica
  const dorsalBridges: TinpetBridgeSpec[] = [];
  if (input.backPodPos) {
    const spineAnchor = closestPointOnSegment(spineStartChest, clavicleCenter, input.backPodPos);
    dorsalBridges.push({
      partId: 'backPod',
      parent: 'chest',
      from: spineAnchor,
      to: input.backPodPos,
      kind: 'pod',
    });
  }
  if (input.wingsPos) {
    const spineAnchor = closestPointOnSegment(spineStartChest, clavicleCenter, input.wingsPos);
    dorsalBridges.push({
      partId: 'wings',
      parent: 'chest',
      from: spineAnchor,
      to: input.wingsPos,
      kind: 'wings',
    });
  }
  if (input.acessorioPos && input.acessorioKind && input.acessorioKind !== 'none' && input.acessorioKind !== 'tail') {
    const spineAnchor = closestPointOnSegment(spineStartChest, clavicleCenter, input.acessorioPos);
    dorsalBridges.push({
      partId: 'acessorio',
      parent: 'chest',
      from: spineAnchor,
      to: input.acessorioPos,
      kind: input.acessorioKind,
    });
  }

  // 4. Ponte sacral/caudal conectando pelve (ou coluna torácica em cauda clássica) à raiz real da cauda
  let tailBridge: TinpetBridgeSpec | undefined;
  if (input.tailRootPelvis) {
    // Em centopeia, conecta ao último segmento traseiro da coluna segmentada
    let anchor: Vec3 = closestPointOnSegment(pelvisCenter, chestRel, input.tailRootPelvis);
    if (input.bodyPlan === 'centopeia' && input.centipedeSegmentZ && input.centipedeSegmentZ.length > 0) {
      const lastZ = input.centipedeSegmentZ[input.centipedeSegmentZ.length - 1]!;
      anchor = [0, 0.125 * torsoScale[1], lastZ * torsoScale[2]];
    }
    tailBridge = {
      partId: 'tail',
      parent: 'pelvis',
      from: anchor,
      to: input.tailRootPelvis,
      kind: 'tail',
    };
  } else if (input.tailRootChest && input.acessorioKind === 'tail') {
    const anchor = closestPointOnSegment(spineStartChest, clavicleCenter, input.tailRootChest);
    tailBridge = {
      partId: 'acessorio',
      parent: 'chest',
      from: anchor,
      to: input.tailRootChest,
      kind: 'tail',
    };
  }

  return {
    pelvisCenter,
    chestRel,
    clavicleCenter,
    headRelChest,
    lumbarBridge,
    thoracicBridge,
    cervicalBridge,
    clavicleL,
    clavicleR,
    pelvisL,
    pelvisR,
    dorsalBridges,
    tailBridge,
  };
}

export interface TinpetNodePlacement {
  readonly basePos: Vec3;
  readonly baseRot: Vec3;
  readonly baseScale: Vec3;
}

export interface BuildTinpetEndoskeletonParams {
  readonly bodyPlan: BodyPlan;
  readonly torsoScale: Vec3;
  readonly pelvisAnchor: THREE.Group;
  readonly chestAnchor: THREE.Group;
  readonly dorsalAnchor?: THREE.Group | undefined;
  readonly caudalAnchor?: THREE.Group | undefined;
  readonly headAnchor: THREE.Group;
  readonly frameGroup: THREE.Group;
  readonly chestRel: Vec3;
  readonly dorsalRel?: Vec3 | undefined;
  readonly caudalRel?: Vec3 | undefined;
  readonly headRelChest: Vec3;
  readonly armL?: { readonly placement: TinpetNodePlacement; readonly bones: ArmRigBones } | undefined;
  readonly armR?: { readonly placement: TinpetNodePlacement; readonly bones: ArmRigBones } | undefined;
  readonly legL?: { readonly placement: TinpetNodePlacement; readonly bones: LegRigBones } | undefined;
  readonly legR?: { readonly placement: TinpetNodePlacement; readonly bones: LegRigBones } | undefined;
  readonly backPod?: TinpetNodePlacement | undefined;
  readonly wings?: { readonly placement: TinpetNodePlacement; readonly bones: WingRigBones; readonly span: number } | undefined;
  readonly tail?: { readonly placement: TinpetNodePlacement; readonly bones: TailRigBones } | undefined;
  readonly acessorio?: {
    readonly placement: TinpetNodePlacement;
    readonly kind: 'pod' | 'wings' | 'tail' | 'none';
    readonly wingBones?: WingRigBones | undefined;
    readonly tailBones?: TailRigBones | undefined;
    readonly wingSpan?: number | undefined;
  } | undefined;
  readonly centipedeSegmentZ?: readonly number[] | undefined;
}

interface SyncedBonePair {
  readonly target: THREE.Object3D;
  readonly source: THREE.Object3D;
  readonly syncPosition?: boolean | undefined;
}

interface VisibilityRule {
  readonly node: THREE.Object3D;
  readonly showWhen: (state: DismantleState, isXray: boolean, anyDetached: boolean) => boolean;
}

export interface TinpetEndoskeletonHandle {
  readonly plan: TinpetSkeletonPlan;
  sync(rig: CharacterRig | null, state: DismantleState, isXray: boolean): void;
}

const UP_Y = new THREE.Vector3(0, 1, 0);

function transformLocalPoint(p: Vec3, placement: TinpetNodePlacement): Vec3 {
  const v = new THREE.Vector3(
    p[0] * placement.baseScale[0],
    p[1] * placement.baseScale[1],
    p[2] * placement.baseScale[2],
  );
  const euler = new THREE.Euler(placement.baseRot[0], placement.baseRot[1], placement.baseRot[2], 'XYZ');
  v.applyEuler(euler);
  return [v.x + placement.basePos[0], v.y + placement.basePos[1], v.z + placement.basePos[2]];
}

function addMeshAt(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: Vec3,
  rot?: Vec3,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

/** Cria uma haste cilíndrica exata ligando o ponto `from` ao ponto `to` no espaço do `parent`. */
function addStrut(
  parent: THREE.Object3D,
  from: Vec3,
  to: Vec3,
  radiusTop: number,
  radiusBottom: number,
  mat: THREE.Material,
  sides = 10,
): THREE.Mesh | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.004) return null;

  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, length, sides), mat);
  mesh.position.set((from[0] + to[0]) * 0.5, (from[1] + to[1]) * 0.5, (from[2] + to[2]) * 0.5);
  const dir = new THREE.Vector3(dx / length, dy / length, dz / length);
  if (dir.y < -0.9999) {
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  } else {
    mesh.quaternion.setFromUnitVectors(UP_Y, dir);
  }
  parent.add(mesh);
  return mesh;
}

function addJointBall(parent: THREE.Object3D, pos: Vec3, radius: number, mat: THREE.Material): THREE.Mesh {
  return addMeshAt(parent, new THREE.SphereGeometry(radius, 12, 10), mat, pos);
}

/** Adiciona anéis vertebrais ao longo de um segmento ósseo `from -> to`. */
function addVertebraRings(
  parent: THREE.Object3D,
  from: Vec3,
  to: Vec3,
  count: number,
  ringRadius: number,
  mat: THREE.Material,
): void {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.05 || count <= 0) return;

  const dir = new THREE.Vector3(dx / length, dy / length, dz / length);
  const q = new THREE.Quaternion();
  if (dir.y < -0.9999) q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  else q.setFromUnitVectors(UP_Y, dir);

  for (let i = 1; i <= count; i += 1) {
    const t = i / (count + 1);
    const p = lerp3(from, to, t);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(ringRadius, ringRadius, 0.02, 12), mat);
    ring.position.set(p[0], p[1], p[2]);
    ring.quaternion.copy(q);
    parent.add(ring);
  }
}

export function buildTinpetEndoskeleton(params: BuildTinpetEndoskeletonParams): TinpetEndoskeletonHandle {
  const {
    bodyPlan,
    torsoScale,
    pelvisAnchor,
    chestAnchor,
    headAnchor,
    frameGroup,
    chestRel,
    headRelChest,
  } = params;

  const endoMetalMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: 0.84,
    roughness: 0.28,
  });
  const endoJointMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.72,
    roughness: 0.36,
  });
  const endoCoreMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#38bdf8',
    emissiveIntensity: 1.55,
    metalness: 0.2,
    roughness: 0.2,
  });

  const tailRootPelvis: Vec3 | undefined = params.tail
    ? transformLocalPoint(
        [
          params.tail.bones.chain[0].position.x,
          params.tail.bones.chain[0].position.y,
          params.tail.bones.chain[0].position.z,
        ],
        params.tail.placement,
      )
    : undefined;

  const tailRootChest: Vec3 | undefined =
    params.acessorio?.kind === 'tail' && params.acessorio.tailBones
      ? transformLocalPoint(
          [
            params.acessorio.tailBones.chain[0].position.x,
            params.acessorio.tailBones.chain[0].position.y,
            params.acessorio.tailBones.chain[0].position.z,
          ],
          params.acessorio.placement,
        )
      : undefined;

  const plan = planTinpetSkeletonAnchors({
    bodyPlan,
    torsoScale,
    chestRel,
    headRelChest,
    armLPos: params.armL?.placement.basePos,
    armRPos: params.armR?.placement.basePos,
    legLPos: params.legL?.placement.basePos,
    legRPos: params.legR?.placement.basePos,
    backPodPos: params.backPod?.basePos,
    wingsPos: params.wings?.placement.basePos,
    acessorioPos: params.acessorio?.placement.basePos,
    acessorioKind: params.acessorio?.kind,
    tailRootPelvis,
    tailRootChest,
    centipedeSegmentZ: params.centipedeSegmentZ,
  });

  const syncedBones: SyncedBonePair[] = [];
  const visRules: VisibilityRule[] = [];

  const registerVis = (
    node: THREE.Object3D,
    showWhen: (state: DismantleState, isXray: boolean, anyDetached: boolean) => boolean,
  ): void => {
    node.visible = false;
    visRules.push({ node, showWhen });
  };

  // ---------- 1. Pelve & Coluna Lombar (em pelvisAnchor) ----------
  const endoPelvis = new THREE.Group();
  endoPelvis.name = 'tinpet_endo_pelvis';
  addJointBall(endoPelvis, plan.pelvisCenter, 0.044, endoJointMat);
  addJointBall(endoPelvis, plan.chestRel, 0.042, endoJointMat);

  // Coluna lombar conectando pelve -> dobradiça torácica (chestRel)
  if (bodyPlan === 'centopeia' && params.centipedeSegmentZ && params.centipedeSegmentZ.length >= 2) {
    const segPts: Vec3[] = params.centipedeSegmentZ.map((z) => [0, 0.125 * torsoScale[1], z * torsoScale[2]]);
    for (let i = 0; i < segPts.length - 1; i += 1) {
      addStrut(endoPelvis, segPts[i]!, segPts[i + 1]!, 0.032, 0.032, endoMetalMat);
      addJointBall(endoPelvis, segPts[i]!, 0.042, endoJointMat);
    }
    addJointBall(endoPelvis, segPts[segPts.length - 1]!, 0.04, endoJointMat);
    addStrut(endoPelvis, segPts[0]!, plan.chestRel, 0.03, 0.032, endoMetalMat);
    addStrut(endoPelvis, plan.pelvisCenter, segPts[Math.floor(segPts.length / 2)]!, 0.028, 0.03, endoMetalMat);
  } else {
    addStrut(endoPelvis, plan.pelvisCenter, plan.chestRel, 0.032, 0.036, endoMetalMat);
    const lumbarLen = dist3(plan.pelvisCenter, plan.chestRel);
    const lumbarRings = Math.max(1, Math.min(4, Math.round(lumbarLen / 0.09)));
    addVertebraRings(endoPelvis, plan.pelvisCenter, plan.chestRel, lumbarRings, 0.048, endoJointMat);
  }

  // Barra pélvica exata ligando centro pélvico aos dois quadris reais
  if (plan.pelvisL) {
    addStrut(endoPelvis, plan.pelvisL[0], plan.pelvisL[1], 0.028, 0.028, endoMetalMat);
    addJointBall(endoPelvis, plan.pelvisL[1], 0.038, endoJointMat);
  }
  if (plan.pelvisR) {
    addStrut(endoPelvis, plan.pelvisR[0], plan.pelvisR[1], 0.028, 0.028, endoMetalMat);
    addJointBall(endoPelvis, plan.pelvisR[1], 0.038, endoJointMat);
  }
  pelvisAnchor.add(endoPelvis);
  registerVis(
    endoPelvis,
    (st, isXray, anyDetached) => isXray || st.entries.tronco.phase !== 'attached' || anyDetached,
  );

  // ---------- 2. Coluna Torácica, Clavícula, Costelas e Núcleo Reator (em chestAnchor) ----------
  const endoChest = new THREE.Group();
  endoChest.name = 'tinpet_endo_chest';
  const chestOrigin: Vec3 = [0, 0, 0];
  addJointBall(endoChest, chestOrigin, 0.044, endoJointMat);
  addJointBall(endoChest, plan.clavicleCenter, 0.044, endoJointMat);

  // Coluna torácica conectando dobradiça torácica [0,0,0] -> centro da clavícula real
  addStrut(endoChest, chestOrigin, plan.clavicleCenter, 0.032, 0.034, endoMetalMat);
  const thoracicLen = dist3(chestOrigin, plan.clavicleCenter);
  const thoracicRings = Math.max(1, Math.min(3, Math.round(thoracicLen / 0.09)));
  addVertebraRings(endoChest, chestOrigin, plan.clavicleCenter, thoracicRings, 0.048, endoJointMat);

  // Clavícula real ligando centro clavicular aos dois ombros reais
  if (plan.clavicleL) {
    addStrut(endoChest, plan.clavicleL[0], plan.clavicleL[1], 0.026, 0.026, endoMetalMat);
    addJointBall(endoChest, plan.clavicleL[1], 0.038, endoJointMat);
  }
  if (plan.clavicleR) {
    addStrut(endoChest, plan.clavicleR[0], plan.clavicleR[1], 0.026, 0.026, endoMetalMat);
    addJointBall(endoChest, plan.clavicleR[1], 0.038, endoJointMat);
  }

  // Costelas compactas + Núcleo Reator Tinpet centralizados no eixo real do tórax
  const chestMid = lerp3(chestOrigin, plan.clavicleCenter, 0.55);
  const ribSpanX =
    plan.clavicleL && plan.clavicleR
      ? Math.max(0.06, Math.min(0.14, Math.abs(plan.clavicleL[1][0] - plan.clavicleR[1][0]) * 0.24))
      : 0.08 * torsoScale[0];
  for (const frac of [0.35, 0.68]) {
    const p = lerp3(chestOrigin, plan.clavicleCenter, frac);
    for (const sx of [-1, 1]) {
      addMeshAt(
        endoChest,
        new THREE.BoxGeometry(ribSpanX, 0.022, 0.085 * torsoScale[2]),
        endoJointMat,
        [p[0] + sx * (ribSpanX * 0.72), p[1], p[2] + 0.015],
      );
    }
  }
  // Medalha / Reator Tinpet luminoso no peito
  addMeshAt(endoChest, new THREE.CylinderGeometry(0.044, 0.044, 0.032, 16), endoJointMat, [chestMid[0], chestMid[1], chestMid[2] + 0.048], [Math.PI / 2, 0, 0]);
  addMeshAt(endoChest, new THREE.CylinderGeometry(0.029, 0.029, 0.038, 16), endoCoreMat, [chestMid[0], chestMid[1], chestMid[2] + 0.052], [Math.PI / 2, 0, 0]);

  chestAnchor.add(endoChest);
  registerVis(
    endoChest,
    (st, isXray, anyDetached) => isXray || st.entries.tronco.phase !== 'attached' || anyDetached,
  );

  // ---------- 3. Coluna Cervical / Pescoço (em chestAnchor: clavicleCenter -> headRelChest) ----------
  const endoNeck = new THREE.Group();
  endoNeck.name = 'tinpet_endo_neck';
  addJointBall(endoNeck, plan.cervicalBridge[0], 0.038, endoJointMat);
  addStrut(endoNeck, plan.cervicalBridge[0], plan.cervicalBridge[1], 0.025, 0.03, endoMetalMat);
  const neckLen = dist3(plan.cervicalBridge[0], plan.cervicalBridge[1]);
  const neckRings = Math.max(1, Math.min(4, Math.round(neckLen / 0.075)));
  addVertebraRings(endoNeck, plan.cervicalBridge[0], plan.cervicalBridge[1], neckRings, 0.038, endoJointMat);
  // Pistões hidráulicos cervicais duplos quando pescoço é longo (aves, quadrúpedes, centauros, dragões)
  if (neckLen > 0.14) {
    for (const sx of [-1, 1]) {
      const f: Vec3 = [plan.cervicalBridge[0][0] + sx * 0.024, plan.cervicalBridge[0][1], plan.cervicalBridge[0][2]];
      const t: Vec3 = [plan.cervicalBridge[1][0] + sx * 0.018, plan.cervicalBridge[1][1], plan.cervicalBridge[1][2]];
      addStrut(endoNeck, f, t, 0.01, 0.012, endoJointMat, 8);
    }
  }
  addJointBall(endoNeck, plan.cervicalBridge[1], 0.034, endoJointMat);
  chestAnchor.add(endoNeck);
  registerVis(
    endoNeck,
    (st, isXray) => isXray || st.entries.cabeca.phase !== 'attached' || st.entries.tronco.phase !== 'attached',
  );

  // ---------- 4. Crânio interno Tinpet (em headAnchor: conectado direto da junta atlas [0,0,0] ao crânio) ----------
  const endoHead = new THREE.Group();
  endoHead.name = 'tinpet_endo_head';
  addJointBall(endoHead, [0, 0, 0], 0.034, endoJointMat);
  addStrut(endoHead, [0, 0, 0], [0, 0.14, 0], 0.024, 0.03, endoMetalMat);
  addMeshAt(endoHead, new THREE.SphereGeometry(0.088, 14, 12), endoMetalMat, [0, 0.155, 0]);
  addMeshAt(endoHead, new THREE.BoxGeometry(0.11, 0.04, 0.092), endoJointMat, [0, 0.112, 0.022]);
  addMeshAt(endoHead, new THREE.BoxGeometry(0.104, 0.023, 0.026), endoCoreMat, [0, 0.16, 0.08]);
  for (const sx of [-1, 1]) {
    addMeshAt(endoHead, new THREE.CylinderGeometry(0.021, 0.021, 0.024, 10), endoJointMat, [sx * 0.088, 0.155, 0], [0, 0, Math.PI / 2]);
  }
  headAnchor.add(endoHead);
  registerVis(endoHead, (st, isXray) => isXray || st.entries.cabeca.phase !== 'attached');

  // ---------- 5. Pontes Dorsais (backPod, acessorio dorsal) e Asas Articuladas (wings / acessorio asas) ----------
  const dorsalMountParent: THREE.Group = (() => {
    if (!params.dorsalAnchor || !params.dorsalRel) return chestAnchor;
    const g = new THREE.Group();
    g.name = 'tinpet_endo_dorsal_offset';
    g.position.set(
      chestRel[0] - params.dorsalRel[0],
      chestRel[1] - params.dorsalRel[1],
      chestRel[2] - params.dorsalRel[2],
    );
    params.dorsalAnchor.add(g);
    return g;
  })();

  const buildArticulatedEndoWings = (
    partId: DismantlePartId,
    placement: TinpetNodePlacement,
    wingBones: WingRigBones,
    wingSpan: number,
  ): void => {
    const wingsRoot = new THREE.Group();
    wingsRoot.name = `tinpet_endo_wings_${partId}`;
    wingsRoot.position.set(placement.basePos[0], placement.basePos[1], placement.basePos[2]);
    wingsRoot.rotation.set(placement.baseRot[0], placement.baseRot[1], placement.baseRot[2]);
    wingsRoot.scale.set(placement.baseScale[0], placement.baseScale[1], placement.baseScale[2]);

    // Bloco central escapular das asas
    addMeshAt(wingsRoot, new THREE.BoxGeometry(0.14, 0.065, 0.055), endoJointMat, [0, 0.015, -0.01]);
    const span = Math.max(0.28, Math.min(0.68, wingSpan));

    for (const side of ['L', 'R'] as const) {
      const sign = side === 'L' ? 1 : -1;
      const srcBone = side === 'L' ? wingBones.wingL : wingBones.wingR;
      const wGroup = new THREE.Group();
      wGroup.position.set(srcBone.position.x, srcBone.position.y, srcBone.position.z);

      const elbowPt: Vec3 = [sign * span * 0.44, span * 0.22, -0.06];
      const tipPt: Vec3 = [sign * span * 0.92, span * 0.08, -0.14];
      addJointBall(wGroup, [0, 0, 0], 0.028, endoJointMat);
      addStrut(wGroup, [0, 0, 0], elbowPt, 0.018, 0.022, endoMetalMat);
      addJointBall(wGroup, elbowPt, 0.024, endoJointMat);
      addStrut(wGroup, elbowPt, tipPt, 0.012, 0.017, endoMetalMat);
      // 3 nervuras metálicas de asa (penas/membrana esquelética)
      for (const f of [0.35, 0.65, 0.92]) {
        const ribBase = lerp3(elbowPt, tipPt, f);
        const ribEnd: Vec3 = [ribBase[0] - sign * 0.04, ribBase[1] - span * (0.28 - f * 0.08), ribBase[2] - 0.05];
        addStrut(wGroup, ribBase, ribEnd, 0.008, 0.011, endoJointMat, 8);
      }

      wingsRoot.add(wGroup);
      syncedBones.push({ target: wGroup, source: srcBone });
    }

    dorsalMountParent.add(wingsRoot);
    registerVis(wingsRoot, (st, isXray) => isXray || st.entries[partId].phase !== 'attached');
  };

  for (const bridge of plan.dorsalBridges) {
    const pylon = new THREE.Group();
    pylon.name = `tinpet_endo_dorsal_bridge_${bridge.partId}`;
    addJointBall(pylon, bridge.from, 0.036, endoJointMat);
    const dLen = dist3(bridge.from, bridge.to);
    if (dLen >= 0.012) {
      addStrut(pylon, bridge.from, bridge.to, 0.024, 0.028, endoMetalMat);
      addVertebraRings(pylon, bridge.from, bridge.to, Math.min(3, Math.floor(dLen / 0.09)), 0.034, endoJointMat);
      // Escoras laterais trianguladas para rigidez dorsal
      for (const sx of [-1, 1]) {
        const braceFrom: Vec3 = [bridge.from[0] + sx * 0.04, bridge.from[1], bridge.from[2]];
        addStrut(pylon, braceFrom, bridge.to, 0.011, 0.012, endoJointMat, 8);
      }
    } else {
      // Ponto quase coincidente com a coluna: adiciona suporte dorsal traseiro curto
      const backTip: Vec3 = [bridge.to[0], bridge.to[1], bridge.to[2] - 0.065];
      addStrut(pylon, bridge.from, backTip, 0.022, 0.026, endoMetalMat);
    }
    // Flange/soquete de engate dorsal no ponto exato da peça
    addJointBall(pylon, bridge.to, 0.032, endoJointMat);
    addMeshAt(pylon, new THREE.CylinderGeometry(0.042, 0.042, 0.022, 12), endoMetalMat, bridge.to, [Math.PI / 2, 0, 0]);
    dorsalMountParent.add(pylon);
    // Visível sempre que o tronco OU o próprio módulo dorsal/asas estiver desmontado (nunca deixa dorso flutuando!)
    registerVis(
      pylon,
      (st, isXray) => isXray || st.entries.tronco.phase !== 'attached' || st.entries[bridge.partId].phase !== 'attached',
    );
  }

  if (params.wings) {
    buildArticulatedEndoWings('wings', params.wings.placement, params.wings.bones, params.wings.span);
  } else if (params.acessorio?.kind === 'wings' && params.acessorio.wingBones) {
    buildArticulatedEndoWings(
      'acessorio',
      params.acessorio.placement,
      params.acessorio.wingBones,
      params.acessorio.wingSpan ?? 0.44,
    );
  }

  // ---------- 6. Ponte Sacral & Cauda Articulada de 5 Vértebras (tail ou acessorio clássico cauda) ----------
  const caudalMountParent: THREE.Group = (() => {
    if (!params.caudalAnchor || !params.caudalRel) return pelvisAnchor;
    const g = new THREE.Group();
    g.name = 'tinpet_endo_caudal_offset';
    g.position.set(-params.caudalRel[0], -params.caudalRel[1], -params.caudalRel[2]);
    params.caudalAnchor.add(g);
    return g;
  })();

  const buildArticulatedEndoTail = (
    partId: DismantlePartId,
    parentAnchor: THREE.Group,
    placement: TinpetNodePlacement,
    tailBones: TailRigBones,
    bridge: TinpetBridgeSpec,
  ): void => {
    // 6a. Ponte estrutural conectando pelve/coluna diretamente ao primeiro osso real da cauda (`tail_0`)
    const tailPylon = new THREE.Group();
    tailPylon.name = `tinpet_endo_tail_bridge_${partId}`;
    addJointBall(tailPylon, bridge.from, 0.036, endoJointMat);
    const bLen = dist3(bridge.from, bridge.to);
    if (bLen >= 0.008) {
      addStrut(tailPylon, bridge.from, bridge.to, 0.024, 0.028, endoMetalMat);
      addVertebraRings(tailPylon, bridge.from, bridge.to, Math.min(3, Math.floor(bLen / 0.08)), 0.034, endoJointMat);
    }
    addJointBall(tailPylon, bridge.to, 0.03, endoJointMat);
    parentAnchor.add(tailPylon);
    // Ponte sacral aparece sempre que tronco OU cauda estiver desmontada (cauda nunca flutua!)
    registerVis(
      tailPylon,
      (st, isXray) => isXray || st.entries.tronco.phase !== 'attached' || st.entries[partId].phase !== 'attached',
    );

    // 6b. Cadeia caudal articulada de 5 vértebras espelhando `tailBones.chain[0..4]` ao vivo!
    const tailRoot = new THREE.Group();
    tailRoot.name = `tinpet_endo_tail_chain_${partId}`;
    tailRoot.position.set(placement.basePos[0], placement.basePos[1], placement.basePos[2]);
    tailRoot.rotation.set(placement.baseRot[0], placement.baseRot[1], placement.baseRot[2]);
    tailRoot.scale.set(placement.baseScale[0], placement.baseScale[1], placement.baseScale[2]);

    const chain = tailBones.chain;
    let curParent: THREE.Object3D = tailRoot;
    let lastDir: Vec3 = [0, 0, -0.1];

    for (let i = 0; i < chain.length; i += 1) {
      const bone = chain[i]!;
      const segGroup = new THREE.Group();
      segGroup.position.set(bone.position.x, bone.position.y, bone.position.z);
      const r = Math.max(0.011, 0.026 - i * 0.0035);
      addJointBall(segGroup, [0, 0, 0], r * 1.25, endoJointMat);

      if (i + 1 < chain.length) {
        const nextBone = chain[i + 1]!;
        const nextPos: Vec3 = [nextBone.position.x, nextBone.position.y, nextBone.position.z];
        const segLen = len3(nextPos);
        if (segLen > 0.006) {
          lastDir = nextPos;
          addStrut(segGroup, [0, 0, 0], nextPos, r * 0.85, r, endoMetalMat);
        }
      } else {
        // Ponta final da cauda esquelética (agulha/ferrão metálico seguindo direção da última vértebra)
        const tipScale = 0.72;
        const tipPt: Vec3 = [lastDir[0] * tipScale, lastDir[1] * tipScale, lastDir[2] * tipScale];
        addStrut(segGroup, [0, 0, 0], tipPt, r * 0.35, r * 0.9, endoMetalMat);
        addJointBall(segGroup, tipPt, r * 0.65, endoCoreMat);
      }

      curParent.add(segGroup);
      syncedBones.push({ target: segGroup, source: bone });
      curParent = segGroup;
    }

    parentAnchor.add(tailRoot);
    registerVis(tailRoot, (st, isXray) => isXray || st.entries[partId].phase !== 'attached');
  };

  if (params.tail && plan.tailBridge && plan.tailBridge.partId === 'tail') {
    buildArticulatedEndoTail('tail', caudalMountParent, params.tail.placement, params.tail.bones, plan.tailBridge);
  } else if (
    params.acessorio?.kind === 'tail' &&
    params.acessorio.tailBones &&
    plan.tailBridge &&
    plan.tailBridge.partId === 'acessorio'
  ) {
    buildArticulatedEndoTail(
      'acessorio',
      dorsalMountParent,
      params.acessorio.placement,
      params.acessorio.tailBones,
      plan.tailBridge,
    );
  }

  // ---------- 7. Braços articulados Tinpet (espelhando vetores reais shoulder -> forearm -> hand!) ----------
  const buildEndoArm = (
    partId: 'bracoEsquerdo' | 'bracoDireito',
    placement: TinpetNodePlacement,
    bones: ArmRigBones,
  ): void => {
    const root = new THREE.Group();
    root.name = `tinpet_endo_${partId}`;
    root.position.set(placement.basePos[0], placement.basePos[1], placement.basePos[2]);
    root.rotation.set(placement.baseRot[0], placement.baseRot[1], placement.baseRot[2]);
    root.scale.set(placement.baseScale[0], placement.baseScale[1], placement.baseScale[2]);

    const radius = 0.025;
    const upper = new THREE.Group();
    root.add(upper);

    const elbowVec: Vec3 = [bones.forearm.position.x, bones.forearm.position.y, bones.forearm.position.z];
    addJointBall(upper, [0, 0, 0], radius * 1.42, endoJointMat);
    addStrut(upper, [0, 0, 0], elbowVec, radius * 0.9, radius, endoMetalMat);
    // Pistão auxiliar paralelo ao braço
    addStrut(
      upper,
      [0, 0, -radius * 1.05],
      [elbowVec[0], elbowVec[1], elbowVec[2] - radius * 1.05],
      radius * 0.42,
      radius * 0.42,
      endoJointMat,
      8,
    );

    const lower = new THREE.Group();
    lower.position.set(elbowVec[0], elbowVec[1], elbowVec[2]);
    upper.add(lower);

    const wristVec: Vec3 = [bones.hand.position.x, bones.hand.position.y, bones.hand.position.z];
    addMeshAt(lower, new THREE.CylinderGeometry(radius * 1.32, radius * 1.32, radius * 2.1, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    addStrut(lower, [0, 0, 0], wristVec, radius * 0.72, radius * 0.86, endoMetalMat);

    const handGrp = new THREE.Group();
    handGrp.position.set(wristVec[0], wristVec[1], wristVec[2]);
    lower.add(handGrp);
    addJointBall(handGrp, [0, 0, 0], radius * 1.08, endoJointMat);
    if (bones.armMode === 'pata') {
      addMeshAt(handGrp, new THREE.BoxGeometry(radius * 2.8, radius * 1.2, radius * 4.2), endoMetalMat, [0, -radius * 0.7, radius * 1.0]);
    } else {
      addMeshAt(handGrp, new THREE.BoxGeometry(radius * 2.1, radius * 2.5, radius * 1.45), endoJointMat, [0, -radius * 1.5, 0.01]);
    }

    chestAnchor.add(root);
    syncedBones.push({ target: upper, source: bones.shoulder });
    syncedBones.push({ target: lower, source: bones.forearm });
    syncedBones.push({ target: handGrp, source: bones.hand });
    registerVis(root, (st, isXray) => isXray || st.entries[partId].phase !== 'attached');
  };

  if (params.armL) buildEndoArm('bracoEsquerdo', params.armL.placement, params.armL.bones);
  if (params.armR) buildEndoArm('bracoDireito', params.armR.placement, params.armR.bones);

  // ---------- 8. Pernas / Patas / Tentáculos / Cauda-Cobra Tinpet (100% adaptado à locomoção real!) ----------
  const buildEndoLeg = (
    partId: 'pernaEsquerda' | 'pernaDireita',
    placement: TinpetNodePlacement,
    bones: LegRigBones,
  ): void => {
    const root = new THREE.Group();
    root.name = `tinpet_endo_${partId}`;
    root.position.set(placement.basePos[0], placement.basePos[1], placement.basePos[2]);
    root.rotation.set(placement.baseRot[0], placement.baseRot[1], placement.baseRot[2]);
    root.scale.set(placement.baseScale[0], placement.baseScale[1], placement.baseScale[2]);

    const hipGrp = new THREE.Group();
    root.add(hipGrp);
    addJointBall(hipGrp, [0, 0, 0], 0.04, endoJointMat);
    syncedBones.push({ target: hipGrp, source: bones.hip });

    const radius = 0.03;

    if (bones.locomotion === 'cauda_cobra' && bones.snakeChain && bones.snakeChain.length >= 2) {
      // Cadeia serpentina contínua de 8 vértebras (espelha `snakeChain`)
      let curParent: THREE.Object3D = root;
      let lastVec: Vec3 = [0, -0.05, -0.1];
      for (let i = 0; i < bones.snakeChain.length; i += 1) {
        const b = bones.snakeChain[i]!;
        const seg = new THREE.Group();
        seg.position.set(b.position.x, b.position.y, b.position.z);
        const r = Math.max(0.014, 0.034 - i * 0.0025);
        addJointBall(seg, [0, 0, 0], r * 1.22, endoJointMat);
        if (i + 1 < bones.snakeChain.length) {
          const nb = bones.snakeChain[i + 1]!;
          const nv: Vec3 = [nb.position.x, nb.position.y, nb.position.z];
          lastVec = nv;
          addStrut(seg, [0, 0, 0], nv, r * 0.88, r, endoMetalMat);
        } else {
          const tip: Vec3 = [lastVec[0] * 0.65, lastVec[1] * 0.65, lastVec[2] * 0.65];
          addStrut(seg, [0, 0, 0], tip, r * 0.35, r * 0.85, endoMetalMat);
        }
        curParent.add(seg);
        syncedBones.push({ target: seg, source: b });
        curParent = seg;
      }
      // Ponte da raiz do quadril até snake_0
      const s0 = bones.snakeChain[0]!;
      addStrut(root, [0, 0, 0], [s0.position.x, s0.position.y, s0.position.z], 0.028, 0.032, endoMetalMat);
    } else if (bones.locomotion === 'tentaculos' && bones.tentacleChains) {
      // 4 cadeias articuladas de 3 segmentos por lado
      for (const [proxB, midB, tipB] of bones.tentacleChains) {
        const p0: Vec3 = [proxB.position.x, proxB.position.y, proxB.position.z];
        const p1: Vec3 = [midB.position.x, midB.position.y, midB.position.z];
        const p2: Vec3 = [tipB.position.x, tipB.position.y, tipB.position.z];
        addStrut(hipGrp, [0, 0, 0], p0, 0.02, 0.024, endoMetalMat);

        const g0 = new THREE.Group();
        g0.position.set(p0[0], p0[1], p0[2]);
        addJointBall(g0, [0, 0, 0], 0.024, endoJointMat);
        addStrut(g0, [0, 0, 0], p1, 0.016, 0.02, endoMetalMat);

        const g1 = new THREE.Group();
        g1.position.set(p1[0], p1[1], p1[2]);
        addJointBall(g1, [0, 0, 0], 0.019, endoJointMat);
        addStrut(g1, [0, 0, 0], p2, 0.012, 0.016, endoMetalMat);

        const g2 = new THREE.Group();
        g2.position.set(p2[0], p2[1], p2[2]);
        addJointBall(g2, [0, 0, 0], 0.014, endoJointMat);
        addStrut(g2, [0, 0, 0], [p2[0] * 0.55, p2[1] * 0.55, p2[2] * 0.55], 0.006, 0.011, endoMetalMat);

        hipGrp.add(g0);
        g0.add(g1);
        g1.add(g2);
        syncedBones.push({ target: g0, source: proxB });
        syncedBones.push({ target: g1, source: midB });
        syncedBones.push({ target: g2, source: tipB });
      }
    } else if (bones.locomotion === 'centauro' && bones.multiLegs && bones.multiLegs.length === 4) {
      // 2 cadeias equinas por lado (dianteira + traseira) ligadas por trilho pélvico longitudinal
      const [fHip, fKnee, rHip, rKnee] = bones.multiLegs;
      const fp: Vec3 = [fHip!.position.x, fHip!.position.y, fHip!.position.z];
      const rp: Vec3 = [rHip!.position.x, rHip!.position.y, rHip!.position.z];
      addStrut(hipGrp, [0, 0, 0], fp, 0.024, 0.026, endoMetalMat);
      addStrut(hipGrp, [0, 0, 0], rp, 0.024, 0.026, endoMetalMat);
      addStrut(hipGrp, fp, rp, 0.022, 0.022, endoJointMat);

      for (const [hBone, kBone] of [
        [fHip!, fKnee!],
        [rHip!, rKnee!],
      ] as const) {
        const hGrp = new THREE.Group();
        hGrp.position.set(hBone.position.x, hBone.position.y, hBone.position.z);
        const kv: Vec3 = [kBone.position.x, kBone.position.y, kBone.position.z];
        addJointBall(hGrp, [0, 0, 0], 0.036, endoJointMat);
        addStrut(hGrp, [0, 0, 0], kv, 0.024, 0.028, endoMetalMat);

        const kGrp = new THREE.Group();
        kGrp.position.set(kv[0], kv[1], kv[2]);
        const hoofVec: Vec3 = [0, -0.34, 0.015];
        addMeshAt(kGrp, new THREE.CylinderGeometry(0.034, 0.034, 0.056, 10), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
        addStrut(kGrp, [0, 0, 0], hoofVec, 0.02, 0.024, endoMetalMat);
        addMeshAt(kGrp, new THREE.BoxGeometry(0.072, 0.038, 0.095), endoMetalMat, [hoofVec[0], hoofVec[1] - 0.018, hoofVec[2] + 0.015]);

        hipGrp.add(hGrp);
        hGrp.add(kGrp);
        syncedBones.push({ target: hGrp, source: hBone });
        syncedBones.push({ target: kGrp, source: kBone });
      }
    } else if ((bones.locomotion === 'aranha' || bones.locomotion === 'centopeia') && bones.multiLegs) {
      // Trilho lateral ligando todas as coxas ao quadril + pernas articuladas em arco
      const sign = bones.sideSign;
      const isSpider = bones.locomotion === 'aranha';
      for (let i = 0; i < bones.multiLegs.length; i += 1) {
        const lb = bones.multiLegs[i]!;
        const bp: Vec3 = [lb.position.x, lb.position.y, lb.position.z];
        addStrut(hipGrp, [0, 0, 0], bp, 0.018, 0.02, endoJointMat);

        const lg = new THREE.Group();
        lg.position.set(bp[0], bp[1], bp[2]);
        const kneePt: Vec3 = isSpider ? [sign * 0.24, 0.14, 0] : [sign * 0.16, 0.05, 0];
        const tipPt: Vec3 = isSpider ? [sign * 0.44, -0.44, 0] : [sign * 0.28, -0.22, 0];
        addJointBall(lg, [0, 0, 0], 0.024, endoJointMat);
        addStrut(lg, [0, 0, 0], kneePt, 0.016, 0.02, endoMetalMat);
        addJointBall(lg, kneePt, 0.022, endoJointMat);
        addStrut(lg, kneePt, tipPt, 0.01, 0.016, endoMetalMat);
        addJointBall(lg, tipPt, 0.014, endoJointMat);

        hipGrp.add(lg);
        syncedBones.push({ target: lg, source: lb, syncPosition: bones.locomotion === 'centopeia' });
      }
    } else if (bones.locomotion === 'rodas' || bones.locomotion === 'monoroda') {
      // Endoesqueleto metálico para rodas/monorroda com roda interna giratória sincronizada ao osso `wheel_axle` (`bones.foot`)!
      const kneeVec: Vec3 = [bones.shin.position.x, bones.shin.position.y, bones.shin.position.z];
      const axleVec: Vec3 = [bones.foot.position.x, bones.foot.position.y, bones.foot.position.z];

      addStrut(hipGrp, [0, 0, 0], kneeVec, radius * 0.88, radius, endoMetalMat);
      const shinGrp = new THREE.Group();
      shinGrp.position.set(kneeVec[0], kneeVec[1], kneeVec[2]);
      hipGrp.add(shinGrp);
      addMeshAt(shinGrp, new THREE.CylinderGeometry(radius * 1.25, radius * 1.25, radius * 2.0, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);

      const forkHalf = bones.locomotion === 'monoroda' ? 0.13 : 0.052;
      if (bones.locomotion === 'rodas') {
        for (const sx of [-1, 1]) {
          addStrut(shinGrp, [sx * forkHalf * 0.65, 0, 0], [axleVec[0] + sx * forkHalf, axleVec[1], axleVec[2]], 0.015, 0.017, endoMetalMat);
        }
      } else {
        addStrut(shinGrp, [forkHalf, 0, 0], [axleVec[0] + forkHalf, axleVec[1], axleVec[2]], 0.022, 0.024, endoMetalMat);
      }

      const wheelGrp = new THREE.Group();
      wheelGrp.position.set(axleVec[0], axleVec[1], axleVec[2]);
      shinGrp.add(wheelGrp);
      if (bones.locomotion === 'rodas' || bones.sideSign > 0) {
        const wheelR = bones.locomotion === 'monoroda' ? 0.34 : 0.125;
        const rimTube = bones.locomotion === 'monoroda' ? 0.024 : 0.014;
        const spokeCount = bones.locomotion === 'monoroda' ? 6 : 5;
        // Eixo central e cubo luminoso
        addMeshAt(wheelGrp, new THREE.CylinderGeometry(wheelR * 0.22, wheelR * 0.22, forkHalf * 1.9, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
        addMeshAt(wheelGrp, new THREE.CylinderGeometry(wheelR * 0.11, wheelR * 0.11, forkHalf * 2.05, 10), endoCoreMat, [0, 0, 0], [0, 0, Math.PI / 2]);
        // Aro circular metálico (Torus no plano YZ perpendicular ao eixo X)
        addMeshAt(wheelGrp, new THREE.TorusGeometry(wheelR, rimTube, 8, 22), endoMetalMat, [0, 0, 0], [0, Math.PI / 2, 0]);
        // Raios radiais que giram visivelmente junto com `bones.foot`!
        for (let i = 0; i < spokeCount; i += 1) {
          const a = (i / spokeCount) * Math.PI * 2;
          addStrut(
            wheelGrp,
            [0, 0, 0],
            [0, Math.cos(a) * wheelR * 0.94, Math.sin(a) * wheelR * 0.94],
            rimTube * 0.52,
            rimTube * 0.68,
            endoJointMat,
            6,
          );
        }
      }

      syncedBones.push({ target: shinGrp, source: bones.shin });
      syncedBones.push({ target: wheelGrp, source: bones.foot });
    } else if (bones.locomotion === 'esteira') {
      // Endoesqueleto de lagarta de tanque: torre de suspensão + 4 roletes motrizes girando sincronizados com `bones.foot`!
      const kneeVec: Vec3 = [bones.shin.position.x, bones.shin.position.y, bones.shin.position.z];
      const axleVec: Vec3 = [bones.foot.position.x, bones.foot.position.y, bones.foot.position.z];

      addStrut(hipGrp, [0, 0, 0], kneeVec, radius * 0.95, radius * 1.05, endoMetalMat);
      const shinGrp = new THREE.Group();
      shinGrp.position.set(kneeVec[0], kneeVec[1], kneeVec[2]);
      hipGrp.add(shinGrp);
      addMeshAt(shinGrp, new THREE.CylinderGeometry(radius * 1.32, radius * 1.32, radius * 2.1, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
      addStrut(shinGrp, [0, 0, 0], axleVec, radius * 0.85, radius * 0.95, endoMetalMat);

      const bogieFrame = new THREE.Group();
      bogieFrame.position.set(axleVec[0], axleVec[1], axleVec[2]);
      shinGrp.add(bogieFrame);
      addMeshAt(bogieFrame, new THREE.BoxGeometry(0.056, 0.042, 0.22), endoMetalMat, [0, 0, 0]);

      const rollerZs = [-0.088, -0.029, 0.029, 0.088];
      for (const rz of rollerZs) {
        const rollerGrp = new THREE.Group();
        rollerGrp.position.set(0, 0, rz);
        bogieFrame.add(rollerGrp);
        addMeshAt(rollerGrp, new THREE.CylinderGeometry(0.046, 0.046, 0.078, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
        addMeshAt(rollerGrp, new THREE.CylinderGeometry(0.022, 0.022, 0.086, 10), endoCoreMat, [0, 0, 0], [0, 0, Math.PI / 2]);
        for (let s = 0; s < 3; s += 1) {
          const a = (s / 3) * Math.PI * 2;
          addStrut(rollerGrp, [0, 0, 0], [0, Math.cos(a) * 0.042, Math.sin(a) * 0.042], 0.008, 0.009, endoMetalMat, 6);
        }
        syncedBones.push({ target: rollerGrp, source: bones.foot });
      }
      syncedBones.push({ target: shinGrp, source: bones.shin });
    } else {
      // Cadeia anatômica padrão (bípede, quadrúpede, ave reversa, foguete, molas, flutuante)
      const kneeVec: Vec3 = [bones.shin.position.x, bones.shin.position.y, bones.shin.position.z];
      const ankleVec: Vec3 = [bones.foot.position.x, bones.foot.position.y, bones.foot.position.z];
      const toesVec: Vec3 = [bones.toes.position.x, bones.toes.position.y, bones.toes.position.z];

      addStrut(hipGrp, [0, 0, 0], kneeVec, radius * 0.9, radius, endoMetalMat);
      addStrut(
        hipGrp,
        [0, 0, -radius * 1.05],
        [kneeVec[0], kneeVec[1], kneeVec[2] - radius * 1.05],
        radius * 0.45,
        radius * 0.45,
        endoJointMat,
        8,
      );

      const shinGrp = new THREE.Group();
      shinGrp.position.set(kneeVec[0], kneeVec[1], kneeVec[2]);
      hipGrp.add(shinGrp);
      addMeshAt(shinGrp, new THREE.CylinderGeometry(radius * 1.32, radius * 1.32, radius * 2.1, 12), endoJointMat, [0, 0, 0], [0, 0, Math.PI / 2]);
      addStrut(shinGrp, [0, 0, 0], ankleVec, radius * 0.74, radius * 0.88, endoMetalMat);

      const footGrp = new THREE.Group();
      footGrp.position.set(ankleVec[0], ankleVec[1], ankleVec[2]);
      shinGrp.add(footGrp);
      addJointBall(footGrp, [0, 0, 0], radius * 1.12, endoJointMat);
      addStrut(footGrp, [0, 0, 0], toesVec, radius * 0.62, radius * 0.78, endoMetalMat);
      addMeshAt(
        footGrp,
        new THREE.BoxGeometry(radius * 2.9, radius * 1.15, radius * 4.8),
        endoMetalMat,
        [toesVec[0], toesVec[1] - radius * 0.45, toesVec[2] * 0.55 + radius * 0.5],
      );

      syncedBones.push({ target: shinGrp, source: bones.shin });
      syncedBones.push({ target: footGrp, source: bones.foot });
    }

    pelvisAnchor.add(root);
    registerVis(root, (st, isXray) => isXray || st.entries[partId].phase !== 'attached');
  };

  if (params.legL) buildEndoLeg('pernaEsquerda', params.legL.placement, params.legL.bones);
  if (params.legR) buildEndoLeg('pernaDireita', params.legR.placement, params.legR.bones);

  return {
    plan,
    sync(rig, state, isXray) {
      const anyDetached = hasAnyDismantledPart(state);
      // Oculta as barras estáticas genéricas de `robot.frame` assim que o tronco começa a desmontar (ou em Raio-X),
      // evitando barras duplas/flutuantes sobre o endoesqueleto Tinpet unificado!
      frameGroup.visible = state.entries.tronco.phase === 'attached' && !isXray;

      for (const rule of visRules) {
        rule.node.visible = rule.showWhen(state, isXray, anyDetached);
      }

      if (!rig) return;
      for (const pair of syncedBones) {
        pair.target.quaternion.copy(pair.source.quaternion);
        if (pair.syncPosition) {
          pair.target.position.copy(pair.source.position);
        }
      }
    },
  };
}
