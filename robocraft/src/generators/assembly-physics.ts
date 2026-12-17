// Motor de física de detecção de corpos e adaptação espacial em tempo de montagem:
// - Extrai sub-volumes OBB (Oriented Bounding Boxes) reais a partir da geometria gerada de TODAS as peças e anexos
//   (cabeça, tronco, braços, pernas, acessório, asas, pod dorsal e cauda).
// - Detecta sobreposição por SAT 3D completo (15 eixos: 3 de A, 3 de B e 9 produtos vetoriais aresta×aresta)
//   além de consultas cápsula×cápsula para membros e canos.
// - Resolve penetrações iterativamente (Gauss-Seidel / XPBD-inspired) adaptando o corpo ao espaço disponível:
//   (1) estendendo/separando eixos de encaixe (pescoço, ombros, quadris, pilones dorsais de asas/pod/cauda),
//   (2) girando eixos de montagem (inclinação de canhões dorsais, abertura de ombros, ângulo das asas/cauda),
//   (3) ajustando escala/envergadura com limites seguros quando necessário,
//   (4) gerando vigas/pilones estruturais reais (`adapterStruts`) para o Tinpet conectar cada eixo estendido sem flutuar!

import { MATERIAL_REGIONS, type MaterialRegion, type MeshData, type SlotId, type Vec3 } from '../model/contract.ts';
import type { BackPodType, BodyPlan, RobotCustomization, WingType } from '../model/customization.ts';

export interface Obb3D {
  readonly label: string;
  readonly center: Vec3;
  readonly axes: readonly [Vec3, Vec3, Vec3];
  readonly halfExtents: Vec3;
}

export interface LocalBox3D {
  readonly label: string;
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface ObbCollisionResult {
  readonly colliding: boolean;
  readonly penetration: number;
  /** Energia combinada de penetração (MTV + soma das sobreposições nas 6 faces principais). */
  readonly overlapEnergy: number;
  /** Normal unitária empurrando A para longe de B. */
  readonly normal: Vec3;
  readonly contactPoint: Vec3;
}

export interface AssemblyCapsule3D {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
}

export interface AssemblyCapsuleHit {
  readonly colliding: boolean;
  readonly penetration: number;
  readonly normal: Vec3;
  readonly closestA: Vec3;
  readonly closestB: Vec3;
}

export type AdaptationKind = 'axis_extend' | 'axis_rotate' | 'span_widen' | 'scale_adapt';

export interface AssemblyAdaptation {
  readonly target: SlotId | 'wings' | 'backPod' | 'tail';
  readonly kind: AdaptationKind;
  readonly pair: string;
  readonly magnitude: number;
  readonly reason: string;
}

export interface AdapterStrut {
  readonly kind: 'neck' | 'shoulder' | 'hip' | 'wing_pylon' | 'back_pylon' | 'tail_pylon';
  readonly from: Vec3;
  readonly to: Vec3;
  readonly radius: number;
}

export interface AssemblyPhysicsReport {
  readonly iterations: number;
  readonly initialOverlaps: number;
  readonly resolvedPairs: readonly string[];
  readonly maxPenetrationBefore: number;
  readonly maxPenetrationAfter: number;
  readonly adaptations: readonly AssemblyAdaptation[];
  readonly strutsCount: number;
}

export interface AssemblyBodyInput {
  readonly id: SlotId | 'wings' | 'backPod' | 'tail';
  readonly regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>;
  readonly position: Vec3;
  readonly rotation: Vec3;
  readonly scale: Vec3;
}

export interface AssemblyTransform {
  readonly position: Vec3;
  readonly rotation: Vec3;
  readonly scale: Vec3;
}

export interface AssemblyPhysicsInput {
  readonly plan: BodyPlan;
  readonly custom: RobotCustomization;
  readonly centerlineLeg: boolean;
  readonly parts: Readonly<Record<SlotId, AssemblyBodyInput | undefined>>;
  readonly attachments: Readonly<Partial<Record<'wings' | 'backPod' | 'tail', AssemblyBodyInput>>>;
  readonly torsoWorld: Vec3;
}

export interface AssemblyPhysicsOutput {
  readonly partTransforms: Readonly<Record<SlotId, AssemblyTransform>>;
  readonly attachmentTransforms: Readonly<Partial<Record<'wings' | 'backPod' | 'tail', AssemblyTransform>>>;
  readonly adapterStruts: readonly AdapterStrut[];
  readonly report: AssemblyPhysicsReport;
}

const EPS = 1e-6;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm3(v: Vec3): Vec3 {
  const l = len3(v);
  if (l < EPS) return [0, 0, 1];
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Matriz de rotação Euler XYZ (Three.js default: R = Rx * Ry * Rz), retornando as 3 colunas (eixos locais no mundo). */
export function eulerXYZAxes(rot: Vec3): readonly [Vec3, Vec3, Vec3] {
  const [rx, ry, rz] = rot;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // R = Rx * Ry * Rz
  const ax: Vec3 = [cy * cz, sx * sy * cz + cx * sz, -cx * sy * cz + sx * sz];
  const ay: Vec3 = [-cy * sz, -sx * sy * sz + cx * cz, cx * sy * sz + sx * cz];
  const az: Vec3 = [sy, -sx * cy, cx * cy];
  return [ax, ay, az];
}

function localBoxToWorldObb(box: LocalBox3D, t: AssemblyTransform): Obb3D {
  const axes = eulerXYZAxes(t.rotation);
  const [sx, sy, sz] = [Math.abs(t.scale[0]), Math.abs(t.scale[1]), Math.abs(t.scale[2])];
  const cx = ((box.min[0] + box.max[0]) * 0.5) * t.scale[0];
  const cy = ((box.min[1] + box.max[1]) * 0.5) * t.scale[1];
  const cz = ((box.min[2] + box.max[2]) * 0.5) * t.scale[2];

  const center: Vec3 = [
    t.position[0] + axes[0][0] * cx + axes[1][0] * cy + axes[2][0] * cz,
    t.position[1] + axes[0][1] * cx + axes[1][1] * cy + axes[2][1] * cz,
    t.position[2] + axes[0][2] * cx + axes[1][2] * cy + axes[2][2] * cz,
  ];
  const halfExtents: Vec3 = [
    Math.max(0.002, ((box.max[0] - box.min[0]) * 0.5) * sx),
    Math.max(0.002, ((box.max[1] - box.min[1]) * 0.5) * sy),
    Math.max(0.002, ((box.max[2] - box.min[2]) * 0.5) * sz),
  ];
  return { label: box.label, center, axes, halfExtents };
}

/**
 * Teste estreito OBB × OBB via Separating Axis Theorem (SAT) completo em 15 eixos.
 * Retorna o vetor mínimo de translação (MTV) apontando de B para A.
 */
export function detectObbCollision(a: Obb3D, b: Obb3D): ObbCollisionResult {
  const delta = sub3(a.center, b.center);
  let minOverlap = Infinity;
  let faceOverlapSum = 0;
  let bestAxis: Vec3 = [0, 1, 0];

  const projectHalf = (obb: Obb3D, axis: Vec3): number =>
    obb.halfExtents[0] * Math.abs(dot3(obb.axes[0], axis)) +
    obb.halfExtents[1] * Math.abs(dot3(obb.axes[1], axis)) +
    obb.halfExtents[2] * Math.abs(dot3(obb.axes[2], axis));

  const testAxis = (rawAxis: Vec3, isFaceAxis: boolean): boolean => {
    const l = len3(rawAxis);
    if (l < 1e-5) return true; // arestas paralelas — ignorar eixo degenerado
    const axis: Vec3 = [rawAxis[0] / l, rawAxis[1] / l, rawAxis[2] / l];
    const dist = Math.abs(dot3(delta, axis));
    const ra = projectHalf(a, axis);
    const rb = projectHalf(b, axis);
    const overlap = ra + rb - dist;
    if (overlap <= 0) return false;
    if (isFaceAxis) faceOverlapSum += overlap;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = dot3(delta, axis) >= 0 ? axis : [-axis[0], -axis[1], -axis[2]];
    }
    return true;
  };

  // 3 faces de A
  for (let i = 0; i < 3; i += 1) {
    if (!testAxis(a.axes[i]!, true)) {
      return { colliding: false, penetration: 0, overlapEnergy: 0, normal: [0, 1, 0], contactPoint: a.center };
    }
  }
  // 3 faces de B
  for (let i = 0; i < 3; i += 1) {
    if (!testAxis(b.axes[i]!, true)) {
      return { colliding: false, penetration: 0, overlapEnergy: 0, normal: [0, 1, 0], contactPoint: a.center };
    }
  }
  // 9 produtos vetoriais aresta×aresta
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      if (!testAxis(cross3(a.axes[i]!, b.axes[j]!), false)) {
        return { colliding: false, penetration: 0, overlapEnergy: 0, normal: [0, 1, 0], contactPoint: a.center };
      }
    }
  }

  const contactPoint = scale3(add3(a.center, b.center), 0.5);
  const pen = Number.isFinite(minOverlap) ? minOverlap : 0;
  return {
    colliding: pen > 0,
    penetration: pen,
    overlapEnergy: pen > 0 ? pen + faceOverlapSum * 0.22 : 0,
    normal: bestAxis,
    contactPoint,
  };
}

/** Teste estreito Cápsula × Cápsula (menor distância entre dois segmentos 3D). */
export function detectAssemblyCapsuleCollision(c1: AssemblyCapsule3D, c2: AssemblyCapsule3D): AssemblyCapsuleHit {
  const d1 = sub3(c1.b, c1.a);
  const d2 = sub3(c2.b, c2.a);
  const r = sub3(c1.a, c2.a);
  const a = dot3(d1, d1);
  const e = dot3(d2, d2);
  const f = dot3(d2, r);

  let s = 0;
  let t = 0;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = dot3(d1, r);
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = dot3(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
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

  const closestA = add3(c1.a, scale3(d1, s));
  const closestB = add3(c2.a, scale3(d2, t));
  const diff = sub3(closestA, closestB);
  const dist = len3(diff);
  const sumR = c1.radius + c2.radius;
  const pen = sumR - dist;
  return {
    colliding: pen > 0,
    penetration: Math.max(0, pen),
    normal: dist > EPS ? [diff[0] / dist, diff[1] / dist, diff[2] / dist] : [0, 1, 0],
    closestA,
    closestB,
  };
}

interface BoxAccum {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  count: number;
}

function makeAccum(): BoxAccum {
  return { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity, count: 0 };
}

function pushVertex(acc: BoxAccum, x: number, y: number, z: number): void {
  if (x < acc.minX) acc.minX = x;
  if (y < acc.minY) acc.minY = y;
  if (z < acc.minZ) acc.minZ = z;
  if (x > acc.maxX) acc.maxX = x;
  if (y > acc.maxY) acc.maxY = y;
  if (z > acc.maxZ) acc.maxZ = z;
  acc.count += 1;
}

function toLocalBox(label: string, acc: BoxAccum, inset = 0): LocalBox3D | null {
  if (acc.count < 3) return null;
  const dx = acc.maxX - acc.minX;
  const dy = acc.maxY - acc.minY;
  const dz = acc.maxZ - acc.minZ;
  const ix = Math.min(inset, dx * 0.25);
  const iy = Math.min(inset, dy * 0.25);
  const iz = Math.min(inset, dz * 0.25);
  return {
    label,
    min: [acc.minX + ix, acc.minY + iy, acc.minZ + iz],
    max: [acc.maxX - ix, acc.maxY - iy, acc.maxZ - iz],
  };
}

function forEachVertex(
  regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>,
  cb: (x: number, y: number, z: number) => void,
): void {
  for (const reg of MATERIAL_REGIONS) {
    const m = regions[reg];
    if (!m) continue;
    const pos = m.positions;
    for (let i = 0; i < pos.length; i += 3) {
      cb(pos[i]!, pos[i + 1]!, pos[i + 2]!);
    }
  }
}

/**
 * Extrai sub-volumes locais fiéis à geometria de cada peça/anexo,
 * excluindo apenas as micro-abas de encaixe intencional (2 cm no socket)
 * para evitar falsos positivos entre peça-mãe e conector.
 */
export function extractLocalSubvolumes(
  id: SlotId | 'wings' | 'backPod' | 'tail',
  regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>,
  backPodType?: BackPodType,
  wingType?: WingType,
): readonly LocalBox3D[] {
  const out: LocalBox3D[] = [];

  if (id === 'wings') {
    const leftInner = makeAccum();
    const leftOuter = makeAccum();
    const rightInner = makeAccum();
    const rightOuter = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      // Ignora a micro-ponte central encaixada no tronco (|x| <= 0.052 && z > -0.032)
      if (Math.abs(x) <= 0.052 && z > -0.032) return;
      if (x >= 0) {
        if (x < 0.22) pushVertex(leftInner, x, y, z);
        else pushVertex(leftOuter, x, y, z);
      } else {
        if (x > -0.22) pushVertex(rightInner, x, y, z);
        else pushVertex(rightOuter, x, y, z);
      }
    });
    const inset = wingType === 'membrana' || wingType === 'inseto' ? 0.002 : 0.004;
    for (const [lbl, acc] of [
      ['wing_L_inner', leftInner],
      ['wing_L_outer', leftOuter],
      ['wing_R_inner', rightInner],
      ['wing_R_outer', rightOuter],
    ] as const) {
      const box = toLocalBox(lbl, acc, inset);
      if (box) out.push(box);
    }
    return out;
  }

  if (id === 'backPod') {
    if (backPodType === 'canhao_dorsal') {
      const basePack = makeAccum();
      const riserL = makeAccum();
      const riserR = makeAccum();
      const barrelL = makeAccum();
      const barrelR = makeAccum();
      forEachVertex(regions, (x, y, z) => {
        if (z > -0.006 && y < 0.14) return; // aba de acoplamento dorsal
        if (y <= 0.12) {
          pushVertex(basePack, x, y, z);
        } else if (z <= 0.04) {
          if (x >= 0) pushVertex(riserL, x, y, z);
          else pushVertex(riserR, x, y, z);
        } else {
          if (x >= 0) pushVertex(barrelL, x, y, z);
          else pushVertex(barrelR, x, y, z);
        }
      });
      for (const [lbl, acc] of [
        ['pod_base', basePack],
        ['pod_riser_L', riserL],
        ['pod_riser_R', riserR],
        ['pod_barrel_L', barrelL],
        ['pod_barrel_R', barrelR],
      ] as const) {
        const box = toLocalBox(lbl, acc, 0.003);
        if (box) out.push(box);
      }
      return out;
    }

    const upper = makeAccum();
    const lower = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      if (z > -0.006 && Math.abs(x) < 0.075 && Math.abs(y) < 0.085) return;
      if (y >= 0.06) pushVertex(upper, x, y, z);
      else pushVertex(lower, x, y, z);
    });
    const bU = toLocalBox('pod_upper', upper, 0.004);
    const bL = toLocalBox('pod_lower', lower, 0.004);
    if (bU) out.push(bU);
    if (bL) out.push(bL);
    return out;
  }

  if (id === 'cabeca') {
    const cranium = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      if (y < 0.035 && Math.hypot(x, z) < 0.06) return; // colar do pescoço
      pushVertex(cranium, x, y, z);
    });
    const b = toLocalBox('head', cranium, 0.004);
    if (b) out.push(b);
    return out;
  }

  if (id === 'tronco') {
    const upper = makeAccum();
    const lower = makeAccum();
    let minY = Infinity;
    let maxY = -Infinity;
    forEachVertex(regions, (_x, y, _z) => {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    });
    const midY = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0.25;
    forEachVertex(regions, (x, y, z) => {
      if (y >= midY) pushVertex(upper, x, y, z);
      else pushVertex(lower, x, y, z);
    });
    // Pequeno recuo nas faces de encaixe (0.012m) para juntas assentadas no ombro/quadril não acusarem falso positivo
    const bU = toLocalBox('torso_upper', upper, 0.012);
    const bL = toLocalBox('torso_lower', lower, 0.012);
    if (bU) out.push(bU);
    if (bL) out.push(bL);
    return out;
  }

  if (id === 'bracoEsquerdo' || id === 'bracoDireito') {
    const upper = makeAccum();
    const lower = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      // Exclui apenas o miolo da esfera da junta do ombro (raio 0.055m da origem)
      if (Math.hypot(x, y, z) < 0.055) return;
      if (y > -0.26) pushVertex(upper, x, y, z);
      else pushVertex(lower, x, y, z);
    });
    const bU = toLocalBox(`${id}_upper`, upper, 0.005);
    const bL = toLocalBox(`${id}_lower`, lower, 0.005);
    if (bU) out.push(bU);
    if (bL) out.push(bL);
    return out;
  }

  if (id === 'pernaEsquerda' || id === 'pernaDireita') {
    const thigh = makeAccum();
    const shin = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      if (Math.hypot(x, y, z) < 0.05) return;
      if (y > -0.42) pushVertex(thigh, x, y, z);
      else pushVertex(shin, x, y, z);
    });
    const bT = toLocalBox(`${id}_thigh`, thigh, 0.004);
    const bS = toLocalBox(`${id}_shin`, shin, 0.004);
    if (bT) out.push(bT);
    if (bS) out.push(bS);
    return out;
  }

  if (id === 'tail') {
    const prox = makeAccum();
    const dist = makeAccum();
    forEachVertex(regions, (x, y, z) => {
      if (z > -0.045) return; // capuz pélvico
      if (z > -0.28) pushVertex(prox, x, y, z);
      else pushVertex(dist, x, y, z);
    });
    const bP = toLocalBox('tail_prox', prox, 0.004);
    const bD = toLocalBox('tail_dist', dist, 0.004);
    if (bP) out.push(bP);
    if (bD) out.push(bD);
    return out;
  }

  // acessorio legado
  const acc = makeAccum();
  forEachVertex(regions, (x, y, z) => {
    if (z > -0.01 && Math.abs(x) < 0.06) return;
    pushVertex(acc, x, y, z);
  });
  const b = toLocalBox('acessorio', acc, 0.005);
  if (b) out.push(b);
  return out;
}

function detectListCollision(aList: readonly Obb3D[], bList: readonly Obb3D[]): ObbCollisionResult | null {
  let worst: ObbCollisionResult | null = null;
  for (const a of aList) {
    for (const b of bList) {
      const hit = detectObbCollision(a, b);
      if (hit.colliding && (!worst || hit.penetration > worst.penetration)) {
        worst = hit;
      }
    }
  }
  return worst;
}

function measureListEnergy(aList: readonly Obb3D[], bList: readonly Obb3D[]): number {
  let total = 0;
  for (const a of aList) {
    for (const b of bList) {
      const hit = detectObbCollision(a, b);
      if (hit.colliding) total += hit.overlapEnergy;
    }
  }
  return total;
}

interface MutableTransform {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

function cloneTransform(b: AssemblyBodyInput): MutableTransform {
  return {
    position: [b.position[0], b.position[1], b.position[2]],
    rotation: [b.rotation[0], b.rotation[1], b.rotation[2]],
    scale: [b.scale[0], b.scale[1], b.scale[2]],
  };
}

function freezeTransform(m: MutableTransform): AssemblyTransform {
  return {
    position: [m.position[0], m.position[1], m.position[2]],
    rotation: [m.rotation[0], m.rotation[1], m.rotation[2]],
    scale: [m.scale[0], m.scale[1], m.scale[2]],
  };
}

/**
 * Executa o solucionador iterativo de física espacial em todas as peças e anexos do robô.
 * - 100% determinístico (sem aleatoriedade).
 * - Só age quando há penetração real detectada pelo SAT 3D (> limiar).
 * - Mantém todas as peças conectadas ao chassi gerando `adapterStruts` estruturais.
 */
export function resolveAssemblyPhysics(input: AssemblyPhysicsInput): AssemblyPhysicsOutput {
  const { plan, custom, centerlineLeg } = input;
  const partMap = {} as Record<SlotId, MutableTransform>;
  const origPartPos = {} as Record<SlotId, Vec3>;
  const partLocalBoxes = {} as Record<SlotId, readonly LocalBox3D[]>;

  const slots: readonly SlotId[] = [
    'cabeca',
    'tronco',
    'bracoEsquerdo',
    'bracoDireito',
    'pernaEsquerda',
    'pernaDireita',
    'acessorio',
  ];

  for (const slot of slots) {
    const body = input.parts[slot];
    if (body) {
      partMap[slot] = cloneTransform(body);
      origPartPos[slot] = body.position;
      partLocalBoxes[slot] = extractLocalSubvolumes(slot, body.regions);
    } else {
      partMap[slot] = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
      origPartPos[slot] = [0, 0, 0];
      partLocalBoxes[slot] = [];
    }
  }

  const attachIds = ['wings', 'backPod', 'tail'] as const;
  const attachMap: Partial<Record<'wings' | 'backPod' | 'tail', MutableTransform>> = {};
  const origAttachPos: Partial<Record<'wings' | 'backPod' | 'tail', Vec3>> = {};
  const attachLocalBoxes: Partial<Record<'wings' | 'backPod' | 'tail', readonly LocalBox3D[]>> = {};

  for (const aid of attachIds) {
    const body = input.attachments[aid];
    if (body) {
      attachMap[aid] = cloneTransform(body);
      origAttachPos[aid] = body.position;
      attachLocalBoxes[aid] = extractLocalSubvolumes(aid, body.regions, custom.dorso.tipo, custom.asas.tipo);
    }
  }

  const obbsOfPart = (slot: SlotId): Obb3D[] => {
    const boxes = partLocalBoxes[slot];
    const t = partMap[slot];
    if (!boxes || boxes.length === 0) return [];
    return boxes.map((b) => localBoxToWorldObb(b, t));
  };

  const obbsOfAttach = (aid: 'wings' | 'backPod' | 'tail'): Obb3D[] => {
    const boxes = attachLocalBoxes[aid];
    const t = attachMap[aid];
    if (!boxes || boxes.length === 0 || !t) return [];
    return boxes.map((b) => localBoxToWorldObb(b, t));
  };

  const adaptations: AssemblyAdaptation[] = [];
  const resolvedPairsSet = new Set<string>();
  let maxPenBefore = 0;
  let initialOverlaps = 0;

  const recordAdapt = (
    target: SlotId | 'wings' | 'backPod' | 'tail',
    kind: AdaptationKind,
    pair: string,
    magnitude: number,
    reason: string,
  ): void => {
    resolvedPairsSet.add(pair);
    const existing = adaptations.find((a) => a.target === target && a.kind === kind && a.pair === pair);
    if (existing) {
      (existing as { magnitude: number }).magnitude = Number((existing.magnitude + Math.abs(magnitude)).toFixed(4));
    } else {
      adaptations.push({ target, kind, pair, magnitude: Number(Math.abs(magnitude).toFixed(4)), reason });
    }
  };

  // Mede penetração inicial em todos os pares relevantes
  const measureAllPairs = (): { maxPen: number; count: number } => {
    let maxPen = 0;
    let count = 0;
    const check = (a: readonly Obb3D[], b: readonly Obb3D[], tol = 0.004): void => {
      if (a.length === 0 || b.length === 0) return;
      const hit = detectListCollision(a, b);
      if (hit && hit.penetration > tol) {
        count += 1;
        if (hit.penetration > maxPen) maxPen = hit.penetration;
      }
    };
    const wings = obbsOfAttach('wings');
    const backPod = obbsOfAttach('backPod');
    const tail = obbsOfAttach('tail');
    const head = obbsOfPart('cabeca');
    const armL = obbsOfPart('bracoEsquerdo');
    const armR = obbsOfPart('bracoDireito');
    const legL = obbsOfPart('pernaEsquerda');
    const legR = obbsOfPart('pernaDireita');
    const torso = obbsOfPart('tronco');

    check(wings, backPod, 0.003);
    check(backPod, head, 0.004);
    check(wings, head, 0.004);
    check(wings, armL, 0.006);
    check(wings, armR, 0.006);
    check(backPod, armL, 0.006);
    check(backPod, armR, 0.006);
    if (!centerlineLeg && plan !== 'aranha' && plan !== 'centopeia') {
      check(legL, legR, 0.006);
    }
    if (plan === 'humanoide' || plan === 'tanque' || plan === 'hover') {
      check(armL, torso, 0.016);
      check(armR, torso, 0.016);
    }
    check(tail, legL, 0.006);
    check(tail, legR, 0.006);
    check(tail, backPod, 0.006);
    check(tail, wings, 0.006);
    return { maxPen, count };
  };

  const beforeStats = measureAllPairs();
  maxPenBefore = beforeStats.maxPen;
  initialOverlaps = beforeStats.count;

  const MAX_ITER = 14;
  let usedIterations = 0;

  // Acumuladores de limites para manter anatomia coerente sem deformar o robô
  let wingBackShift = 0;
  let wingDownShift = 0;
  let wingPitchShift = 0;
  let wingScaleX = 1;
  let podUpShift = 0;
  let podBackShift = 0;
  let podPitchShift = 0;
  let podScaleX = 1;
  let podScale = 1;
  let hipWiden = 0;
  let legScaleX = 1;
  let shoulderWidenL = 0;
  let shoulderWidenR = 0;
  let shoulderFlareL = 0;
  let shoulderFlareR = 0;
  let neckExtendY = 0;
  let tailBackShift = 0;
  let tailPitchShift = 0;

  const isHorizontal = plan === 'quadrupede' || plan === 'aranha' || plan === 'centopeia';

  // Avalia se uma perturbação candidata em um transform realmente reduz a penetração do par alvo
  const tryTransformStep = (
    _target: MutableTransform,
    measureTarget: () => number,
    applyDelta: () => void,
    revertDelta: () => void,
  ): boolean => {
    const before = measureTarget();
    applyDelta();
    const after = measureTarget();
    if (after < before - 1e-4) return true;
    revertDelta();
    return false;
  };

  for (let iter = 0; iter < MAX_ITER; iter += 1) {
    let anyChanged = false;
    usedIterations = iter + 1;

    // ------------------------------------------------------------------
    // 1. PERNAS ESQUERDA ↔ DIREITA (rodas/esteiras/blindagem grossa em quadris estreitos)
    // ------------------------------------------------------------------
    if (!centerlineLeg && plan !== 'aranha' && plan !== 'centopeia') {
      const hitLegs = detectListCollision(obbsOfPart('pernaEsquerda'), obbsOfPart('pernaDireita'));
      if (hitLegs && hitLegs.penetration > 0.006) {
        const pen = hitLegs.penetration;
        const maxWiden = 0.16;
        if (hipWiden < maxWiden) {
          const step = Math.min(pen * 0.6 + 0.004, maxWiden - hipWiden);
          hipWiden += step;
          partMap.pernaEsquerda.position[0] += step;
          partMap.pernaDireita.position[0] -= step;
          recordAdapt('pernaEsquerda', 'span_widen', 'Perna Esq. ↔ Perna Dir.', step, 'Eixo do quadril alargado para evitar sobreposição entre pernas/rodas.');
          recordAdapt('pernaDireita', 'span_widen', 'Perna Esq. ↔ Perna Dir.', step, 'Eixo do quadril alargado para evitar sobreposição entre pernas/rodas.');
          anyChanged = true;
        } else if (legScaleX > 0.86) {
          const factor = clamp(1 - pen * 0.6, 0.92, 0.99);
          const next = Math.max(0.86, legScaleX * factor);
          const ratio = next / legScaleX;
          legScaleX = next;
          partMap.pernaEsquerda.scale[0] *= ratio;
          partMap.pernaDireita.scale[0] *= ratio;
          recordAdapt('pernaEsquerda', 'scale_adapt', 'Perna Esq. ↔ Perna Dir.', 1 - ratio, 'Largura das pernas adaptada para folga lateral limpa.');
          anyChanged = true;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. ASAS ↔ POD DORSAL (ex.: asas membrana/penas + canhão dorsal / propulsor / mochila / tanque)
    // ------------------------------------------------------------------
    if (attachMap.wings && attachMap.backPod) {
      const measureWB = (): number => detectListCollision(obbsOfAttach('wings'), obbsOfAttach('backPod'))?.penetration ?? 0;
      const energyWB = (): number => measureListEnergy(obbsOfAttach('wings'), obbsOfAttach('backPod'));
      const penWB = measureWB();
      if (penWB > 0.003) {
        const podIsTall = custom.dorso.tipo === 'canhao_dorsal' || custom.dorso.tipo === 'radar';
        const maxWingBack = 0.3;
        const maxWingDown = 0.14;
        const maxPodUp = 0.08;

        // (a) Salto geométrico direto para trás da face traseira do pod dorsal (-Z):
        // evita ficar preso num máximo local quando a raiz das asas nasce na frente do centro do pod!
        if (wingBackShift < maxWingBack) {
          const podObbs = obbsOfAttach('backPod');
          const wingObbs = obbsOfAttach('wings');
          let podMinZ = Infinity;
          for (const o of podObbs) {
            const zExtent =
              Math.abs(o.axes[0][2]) * o.halfExtents[0] +
              Math.abs(o.axes[1][2]) * o.halfExtents[1] +
              Math.abs(o.axes[2][2]) * o.halfExtents[2];
            podMinZ = Math.min(podMinZ, o.center[2] - zExtent);
          }
          let wingMaxZ = -Infinity;
          for (const o of wingObbs) {
            const zExtent =
              Math.abs(o.axes[0][2]) * o.halfExtents[0] +
              Math.abs(o.axes[1][2]) * o.halfExtents[1] +
              Math.abs(o.axes[2][2]) * o.halfExtents[2];
            wingMaxZ = Math.max(wingMaxZ, o.center[2] + zExtent);
          }
          const neededClearZ = Number.isFinite(podMinZ) && Number.isFinite(wingMaxZ)
            ? Math.max(penWB * 0.95 + 0.025, wingMaxZ - podMinZ + 0.014)
            : penWB * 0.95 + 0.025;
          const stepZ = Math.min(neededClearZ, maxWingBack - wingBackShift);
          if (
            stepZ > 0.002 &&
            tryTransformStep(
              attachMap.wings,
              energyWB,
              () => {
                attachMap.wings!.position[2] -= stepZ;
              },
              () => {
                attachMap.wings!.position[2] += stepZ;
              },
            )
          ) {
            wingBackShift += stepZ;
            recordAdapt('wings', 'axis_extend', 'Asas ↔ Pod Dorsal', stepZ, 'Pilone dorsal das asas estendido para trás além do módulo dorsal.');
            anyChanged = true;
          }
        }

        // (b) Para canhao_dorsal / radar (que sobem acima das costas): abaixa levemente a âncora das asas
        //     e inclina o topo das asas PARA TRÁS (rotX NEGATIVO inclina +Y em direção a -Z!)
        if (podIsTall && wingDownShift < maxWingDown && measureWB() > 0.003) {
          const stepY = Math.min(penWB * 0.45 + 0.008, maxWingDown - wingDownShift);
          if (
            tryTransformStep(
              attachMap.wings,
              energyWB,
              () => {
                attachMap.wings!.position[1] -= stepY;
              },
              () => {
                attachMap.wings!.position[1] += stepY;
              },
            )
          ) {
            wingDownShift += stepY;
            recordAdapt('wings', 'axis_extend', 'Asas ↔ Pod Dorsal', stepY, 'Âncora das asas deslocada sob os pilares elevados do canhão dorsal.');
            anyChanged = true;
          }
        }

        if (podIsTall && podUpShift < maxPodUp && measureWB() > 0.003) {
          const stepPodY = Math.min(penWB * 0.3 + 0.006, maxPodUp - podUpShift);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyWB,
              () => {
                attachMap.backPod!.position[1] += stepPodY;
              },
              () => {
                attachMap.backPod!.position[1] -= stepPodY;
              },
            )
          ) {
            podUpShift += stepPodY;
            recordAdapt('backPod', 'axis_extend', 'Asas ↔ Pod Dorsal', stepPodY, 'Torre do módulo dorsal elevada para liberar o vão das asas.');
            anyChanged = true;
          }
        }

        // Inclina as asas para trás (-rotX afasta o topo das asas para -Z, longe das torres/cabeça)
        if (wingPitchShift < 0.28 && measureWB() > 0.003) {
          const dRot = Math.min(penWB * 0.9 + 0.02, 0.28 - wingPitchShift);
          if (
            tryTransformStep(
              attachMap.wings,
              energyWB,
              () => {
                attachMap.wings!.rotation[0] -= dRot;
              },
              () => {
                attachMap.wings!.rotation[0] += dRot;
              },
            )
          ) {
            wingPitchShift += dRot;
            recordAdapt('wings', 'axis_rotate', 'Asas ↔ Pod Dorsal', dRot, 'Eixo das asas inclinado para trás livre dos pilares dorsais.');
            anyChanged = true;
          }
        }

        // Se ainda houver contato interno, amplia levemente a abertura lateral das asas (scale X)
        if (wingScaleX < 1.24 && measureWB() > 0.003) {
          const ratio = Math.min(1.06, 1.24 / wingScaleX);
          if (
            tryTransformStep(
              attachMap.wings,
              energyWB,
              () => {
                attachMap.wings!.scale[0] *= ratio;
              },
              () => {
                attachMap.wings!.scale[0] /= ratio;
              },
            )
          ) {
            wingScaleX *= ratio;
            recordAdapt('wings', 'scale_adapt', 'Asas ↔ Pod Dorsal', ratio - 1, 'Envergadura da base das asas ampliada para contornar o pod dorsal.');
            anyChanged = true;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. POD DORSAL ↔ CABEÇA (canos do canhao_dorsal ou radar passando perto da cabeça/crista)
    // ------------------------------------------------------------------
    if (attachMap.backPod) {
      const measurePH = (): number => detectListCollision(obbsOfAttach('backPod'), obbsOfPart('cabeca'))?.penetration ?? 0;
      const energyPH = (): number => measureListEnergy(obbsOfAttach('backPod'), obbsOfPart('cabeca'));
      const penPH = measurePH();
      if (penPH > 0.004) {
        const maxUp = 0.2;
        const maxBack = attachMap.wings ? 0.08 : 0.18;
        const maxPitch = 0.34;

        // (a) Para canhões duplos flanqueando a cabeça: abre PRIMEIRO a bitola lateral (scale X) para contornar o elmo sem afastar a mochila das costas!
        if (custom.dorso.tipo === 'canhao_dorsal' && podScaleX < 1.62) {
          const ratio = Math.min(1.12, 1.62 / podScaleX);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyPH,
              () => {
                attachMap.backPod!.scale[0] *= ratio;
              },
              () => {
                attachMap.backPod!.scale[0] /= ratio;
              },
            )
          ) {
            podScaleX *= ratio;
            recordAdapt('backPod', 'span_widen', 'Pod Dorsal ↔ Cabeça', ratio - 1, 'Bitola lateral dos canhões dorsais aberta para contornar a cabeça.');
            anyChanged = true;
          }
        }

        // (b) Inclina canos para cima (-rotX eleva +Z em direção a +Y e recua o topo)
        if (podPitchShift < maxPitch && measurePH() > 0.004) {
          const dPitch = Math.min(penPH * 1.1 + 0.025, maxPitch - podPitchShift);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyPH,
              () => {
                attachMap.backPod!.rotation[0] -= dPitch;
              },
              () => {
                attachMap.backPod!.rotation[0] += dPitch;
              },
            )
          ) {
            podPitchShift += dPitch;
            recordAdapt('backPod', 'axis_rotate', 'Pod Dorsal ↔ Cabeça', dPitch, 'Eixo do pod dorsal inclinado para cima evitando a cabeça.');
            anyChanged = true;
          }
        }

        // (c) Eleva o suporte dorsal (+Y) apenas se isso realmente diminuir a energia de sobreposição
        if (podUpShift < maxUp && measurePH() > 0.004) {
          const stepY = Math.min(penPH * 0.75 + 0.01, maxUp - podUpShift);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyPH,
              () => {
                attachMap.backPod!.position[1] += stepY;
              },
              () => {
                attachMap.backPod!.position[1] -= stepY;
              },
            )
          ) {
            podUpShift += stepY;
            recordAdapt('backPod', 'axis_extend', 'Pod Dorsal ↔ Cabeça', stepY, 'Módulo dorsal elevado para passar acima da cabeça/crista.');
            anyChanged = true;
          }
        }

        // (d) Recua o suporte dorsal (-Z) atrás da nuca (limite menor quando há asas para manter o pod rente ao dorso)
        if (podBackShift < maxBack && measurePH() > 0.004) {
          const stepZ = Math.min(penPH * 0.8 + 0.012, maxBack - podBackShift);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyPH,
              () => {
                attachMap.backPod!.position[2] -= stepZ;
              },
              () => {
                attachMap.backPod!.position[2] += stepZ;
              },
            )
          ) {
            podBackShift += stepZ;
            recordAdapt('backPod', 'axis_extend', 'Pod Dorsal ↔ Cabeça', stepZ, 'Pod dorsal recuado para manter folga atrás da cabeça.');
            anyChanged = true;
          }
        }

        // (e) Ajuste fino de escala apenas se ainda persistir contato após extensão + inclinação + bitola
        if (podScale > 0.86 && measurePH() > 0.004) {
          const ratio = Math.max(0.94, 0.86 / podScale);
          if (
            tryTransformStep(
              attachMap.backPod,
              energyPH,
              () => {
                attachMap.backPod!.scale[1] *= ratio;
                attachMap.backPod!.scale[2] *= ratio;
              },
              () => {
                attachMap.backPod!.scale[1] /= ratio;
                attachMap.backPod!.scale[2] /= ratio;
              },
            )
          ) {
            podScale *= ratio;
            recordAdapt('backPod', 'scale_adapt', 'Pod Dorsal ↔ Cabeça', 1 - ratio, 'Escala do pod dorsal ajustada ao espaço atrás da cabeça.');
            anyChanged = true;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. ASAS ↔ CABEÇA
    // ------------------------------------------------------------------
    if (attachMap.wings) {
      const measureWH = (): number => detectListCollision(obbsOfAttach('wings'), obbsOfPart('cabeca'))?.penetration ?? 0;
      const penWH = measureWH();
      if (penWH > 0.004) {
        const maxBack = 0.28;
        if (wingBackShift < maxBack) {
          const stepZ = Math.min(penWH * 0.85 + 0.01, maxBack - wingBackShift);
          if (
            tryTransformStep(
              attachMap.wings,
              measureWH,
              () => {
                attachMap.wings!.position[2] -= stepZ;
              },
              () => {
                attachMap.wings!.position[2] += stepZ;
              },
            )
          ) {
            wingBackShift += stepZ;
            recordAdapt('wings', 'axis_extend', 'Asas ↔ Cabeça', stepZ, 'Asas recuadas no eixo dorsal para liberar o capacete.');
            anyChanged = true;
          }
        }
        if (wingPitchShift < 0.28 && measureWH() > 0.004) {
          const dRot = Math.min(penWH * 0.85 + 0.015, 0.28 - wingPitchShift);
          if (
            tryTransformStep(
              attachMap.wings,
              measureWH,
              () => {
                attachMap.wings!.rotation[0] -= dRot;
              },
              () => {
                attachMap.wings!.rotation[0] += dRot;
              },
            )
          ) {
            wingPitchShift += dRot;
            recordAdapt('wings', 'axis_rotate', 'Asas ↔ Cabeça', dRot, 'Ângulo das asas inclinado para trás longe da cabeça.');
            anyChanged = true;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. ASAS / POD DORSAL ↔ BRAÇOS (lâminas, escudos ou ombros largos tocando asas/pod)
    // ------------------------------------------------------------------
    if (attachMap.wings) {
      for (const side of ['L', 'R'] as const) {
        const slot: SlotId = side === 'L' ? 'bracoEsquerdo' : 'bracoDireito';
        const sign = side === 'L' ? 1 : -1;
        const measureWA = (): number => detectListCollision(obbsOfAttach('wings'), obbsOfPart(slot))?.penetration ?? 0;
        const penWA = measureWA();
        if (penWA > 0.006) {
          const maxBack = 0.28;
          if (wingBackShift < maxBack) {
            const stepZ = Math.min(penWA * 0.65 + 0.006, maxBack - wingBackShift);
            if (
              tryTransformStep(
                attachMap.wings,
                measureWA,
                () => {
                  attachMap.wings!.position[2] -= stepZ;
                },
                () => {
                  attachMap.wings!.position[2] += stepZ;
                },
              )
            ) {
              wingBackShift += stepZ;
              recordAdapt('wings', 'axis_extend', `Asas ↔ ${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'}`, stepZ, 'Pilone das asas recuado para liberar o arco dos braços.');
              anyChanged = true;
            }
          }
          const curFlare = side === 'L' ? shoulderFlareL : shoulderFlareR;
          if (!isHorizontal && curFlare < 0.2 && measureWA() > 0.006) {
            const dFlare = Math.min(penWA * 0.9, 0.2 - curFlare);
            if (
              tryTransformStep(
                partMap[slot],
                measureWA,
                () => {
                  partMap[slot].rotation[2] += sign * dFlare;
                },
                () => {
                  partMap[slot].rotation[2] -= sign * dFlare;
                },
              )
            ) {
              if (side === 'L') shoulderFlareL += dFlare;
              else shoulderFlareR += dFlare;
              recordAdapt(slot, 'axis_rotate', `Asas ↔ ${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'}`, dFlare, 'Ombro aberto levemente para evitar atrito com as asas.');
              anyChanged = true;
            }
          }
        }
      }
    }

    if (attachMap.backPod) {
      for (const side of ['L', 'R'] as const) {
        const slot: SlotId = side === 'L' ? 'bracoEsquerdo' : 'bracoDireito';
        const sign = side === 'L' ? 1 : -1;
        const measurePA = (): number => detectListCollision(obbsOfAttach('backPod'), obbsOfPart(slot))?.penetration ?? 0;
        const penPA = measurePA();
        if (penPA > 0.008) {
          const maxBack = 0.16;
          if (podBackShift < maxBack) {
            const stepZ = Math.min(penPA * 0.65 + 0.005, maxBack - podBackShift);
            if (
              tryTransformStep(
                attachMap.backPod,
                measurePA,
                () => {
                  attachMap.backPod!.position[2] -= stepZ;
                },
                () => {
                  attachMap.backPod!.position[2] += stepZ;
                },
              )
            ) {
              podBackShift += stepZ;
              recordAdapt('backPod', 'axis_extend', `Pod Dorsal ↔ ${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'}`, stepZ, 'Pod dorsal recuado para não colidir com os braços.');
              anyChanged = true;
            }
          }
          const curWiden = side === 'L' ? shoulderWidenL : shoulderWidenR;
          if (!isHorizontal && curWiden < 0.1 && measurePA() > 0.008) {
            const stepX = Math.min(penPA * 0.45, 0.1 - curWiden);
            if (
              tryTransformStep(
                partMap[slot],
                measurePA,
                () => {
                  partMap[slot].position[0] += sign * stepX;
                },
                () => {
                  partMap[slot].position[0] -= sign * stepX;
                },
              )
            ) {
              if (side === 'L') shoulderWidenL += stepX;
              else shoulderWidenR += stepX;
              recordAdapt(slot, 'span_widen', `Pod Dorsal ↔ ${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'}`, stepX, 'Eixo do ombro estendido para folga do módulo dorsal.');
              anyChanged = true;
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. TRONCO ↔ BRAÇOS (blindagem colossal / proporções extremas / armas largas)
    // ------------------------------------------------------------------
    if (plan === 'humanoide' || plan === 'tanque' || plan === 'hover') {
      const torsoObbs = obbsOfPart('tronco');
      const userNarrowShoulders = custom.tronco.aberturaOmbros < 0.85;
      const armTorsoTol = userNarrowShoulders ? 0.042 : 0.03;
      for (const side of ['L', 'R'] as const) {
        const slot: SlotId = side === 'L' ? 'bracoEsquerdo' : 'bracoDireito';
        const sign = side === 'L' ? 1 : -1;
        const measureAT = (): number => detectListCollision(obbsOfPart(slot), torsoObbs)?.penetration ?? 0;
        const energyAT = (): number => measureListEnergy(obbsOfPart(slot), torsoObbs);
        const penAT = measureAT();
        if (penAT > armTorsoTol) {
          const pen = penAT - armTorsoTol * 0.75;
          const curWiden = side === 'L' ? shoulderWidenL : shoulderWidenR;
          const curFlare = side === 'L' ? shoulderFlareL : shoulderFlareR;
          // Quando o usuário escolheu ombros estreitos propositalmente, gira o braço para fora
          // sem anular o deslocamento lateral explícito do soquete do ombro.
          if (!userNarrowShoulders && curWiden < 0.14) {
            const stepX = Math.min(pen * 0.72 + 0.004, 0.14 - curWiden);
            if (
              tryTransformStep(
                partMap[slot],
                energyAT,
                () => {
                  partMap[slot].position[0] += sign * stepX;
                },
                () => {
                  partMap[slot].position[0] -= sign * stepX;
                },
              )
            ) {
              if (side === 'L') shoulderWidenL += stepX;
              else shoulderWidenR += stepX;
              recordAdapt(slot, 'span_widen', `${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'} ↔ Tronco`, stepX, 'Eixo do ombro estendido para acomodar blindagem/arma larga.');
              anyChanged = true;
            }
          }
          if (curFlare < 0.24 && measureAT() > armTorsoTol) {
            const dFlare = Math.min(pen * 1.1, 0.24 - curFlare);
            if (
              tryTransformStep(
                partMap[slot],
                energyAT,
                () => {
                  partMap[slot].rotation[2] += sign * dFlare;
                },
                () => {
                  partMap[slot].rotation[2] -= sign * dFlare;
                },
              )
            ) {
              if (side === 'L') shoulderFlareL += dFlare;
              else shoulderFlareR += dFlare;
              recordAdapt(slot, 'axis_rotate', `${side === 'L' ? 'Braço Esq.' : 'Braço Dir.'} ↔ Tronco`, dFlare, 'Braço rotacionado para fora do volume do tórax.');
              anyChanged = true;
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 7. TRONCO ↔ CABEÇA (cabeça muito grande ou afundada no peito)
    // ------------------------------------------------------------------
    if (plan === 'humanoide' || plan === 'tanque' || plan === 'hover') {
      const measureHT = (): number => detectListCollision(obbsOfPart('cabeca'), obbsOfPart('tronco'))?.penetration ?? 0;
      const penHT = measureHT();
      if (penHT > 0.022 && neckExtendY < 0.11) {
        const stepY = Math.min((penHT - 0.016) * 0.75, 0.11 - neckExtendY);
        if (
          stepY > 0.002 &&
          tryTransformStep(
            partMap.cabeca,
            measureHT,
            () => {
              partMap.cabeca.position[1] += stepY;
            },
            () => {
              partMap.cabeca.position[1] -= stepY;
            },
          )
        ) {
          neckExtendY += stepY;
          recordAdapt('cabeca', 'axis_extend', 'Cabeça ↔ Tronco', stepY, 'Coluna do pescoço estendida para evitar penetração no tórax.');
          anyChanged = true;
        }
      }
    }

    // ------------------------------------------------------------------
    // 8. CAUDA ↔ PERNAS / POD DORSAL / ASAS
    // ------------------------------------------------------------------
    if (attachMap.tail) {
      const measureTailLegs = (): number => {
        const tailObbs = obbsOfAttach('tail');
        const hitTL = detectListCollision(tailObbs, obbsOfPart('pernaEsquerda'));
        const hitTR = detectListCollision(tailObbs, obbsOfPart('pernaDireita'));
        return Math.max(hitTL?.penetration ?? 0, hitTR?.penetration ?? 0);
      };
      const legPen = measureTailLegs();
      if (legPen > 0.006) {
        if (tailBackShift < 0.14) {
          const stepZ = Math.min(legPen * 0.7 + 0.005, 0.14 - tailBackShift);
          if (
            tryTransformStep(
              attachMap.tail,
              measureTailLegs,
              () => {
                attachMap.tail!.position[2] -= stepZ;
              },
              () => {
                attachMap.tail!.position[2] += stepZ;
              },
            )
          ) {
            tailBackShift += stepZ;
            recordAdapt('tail', 'axis_extend', 'Cauda ↔ Pernas', stepZ, 'Raiz da cauda recuada na pelve para folga das pernas.');
            anyChanged = true;
          }
        }
        if (tailPitchShift < 0.26 && measureTailLegs() > 0.006) {
          const dRot = Math.min(legPen * 1.1, 0.26 - tailPitchShift);
          if (
            tryTransformStep(
              attachMap.tail,
              measureTailLegs,
              () => {
                attachMap.tail!.rotation[0] += dRot;
              },
              () => {
                attachMap.tail!.rotation[0] -= dRot;
              },
            )
          ) {
            tailPitchShift += dRot;
            recordAdapt('tail', 'axis_rotate', 'Cauda ↔ Pernas', dRot, 'Ângulo da cauda elevado para passar livre das pernas.');
            anyChanged = true;
          }
        }
      }
      if (attachMap.backPod) {
        const measureTP = (): number => detectListCollision(obbsOfAttach('tail'), obbsOfAttach('backPod'))?.penetration ?? 0;
        const penTP = measureTP();
        if (penTP > 0.006 && tailBackShift < 0.14) {
          const stepZ = Math.min(penTP * 0.65 + 0.005, 0.14 - tailBackShift);
          if (
            tryTransformStep(
              attachMap.tail,
              measureTP,
              () => {
                attachMap.tail!.position[2] -= stepZ;
              },
              () => {
                attachMap.tail!.position[2] += stepZ;
              },
            )
          ) {
            tailBackShift += stepZ;
            recordAdapt('tail', 'axis_extend', 'Cauda ↔ Pod Dorsal', stepZ, 'Raiz da cauda recuada para não encostar no pod dorsal.');
            anyChanged = true;
          }
        }
      }
    }

    if (!anyChanged) break;
  }

  // Gera vigas/pilones estruturais reais conectando qualquer encaixe ou anexo deslocado de volta ao chassi (0 peças flutuantes!)
  const adapterStruts: AdapterStrut[] = [];
  const addStrutIfMoved = (
    kind: AdapterStrut['kind'],
    orig: Vec3 | undefined,
    curr: Vec3 | undefined,
    radius: number,
  ): void => {
    if (!orig || !curr) return;
    const dist = len3(sub3(curr, orig));
    if (dist > 0.007) {
      // Estende 1.8 cm para dentro da origem para garantir solda geométrica sólida no Tinpet
      const dir = norm3(sub3(curr, orig));
      const anchoredFrom: Vec3 = [orig[0] - dir[0] * 0.018, orig[1] - dir[1] * 0.018, orig[2] - dir[2] * 0.018];
      const anchoredTo: Vec3 = [curr[0] + dir[0] * 0.008, curr[1] + dir[1] * 0.008, curr[2] + dir[2] * 0.008];
      adapterStruts.push({ kind, from: anchoredFrom, to: anchoredTo, radius });
    }
  };

  addStrutIfMoved('wing_pylon', origAttachPos.wings, attachMap.wings?.position, 0.024);
  addStrutIfMoved('back_pylon', origAttachPos.backPod, attachMap.backPod?.position, 0.026);
  addStrutIfMoved('tail_pylon', origAttachPos.tail, attachMap.tail?.position, 0.022);
  addStrutIfMoved('neck', origPartPos.cabeca, partMap.cabeca.position, 0.028);
  addStrutIfMoved('shoulder', origPartPos.bracoEsquerdo, partMap.bracoEsquerdo.position, 0.022);
  addStrutIfMoved('shoulder', origPartPos.bracoDireito, partMap.bracoDireito.position, 0.022);
  addStrutIfMoved('hip', origPartPos.pernaEsquerda, partMap.pernaEsquerda.position, 0.024);
  addStrutIfMoved('hip', origPartPos.pernaDireita, partMap.pernaDireita.position, 0.024);

  const afterStats = measureAllPairs();

  const partTransforms = {} as Record<SlotId, AssemblyTransform>;
  for (const slot of slots) {
    partTransforms[slot] = freezeTransform(partMap[slot]);
  }
  const attachmentTransforms: Partial<Record<'wings' | 'backPod' | 'tail', AssemblyTransform>> = {};
  for (const aid of attachIds) {
    const m = attachMap[aid];
    if (m) attachmentTransforms[aid] = freezeTransform(m);
  }

  return {
    partTransforms,
    attachmentTransforms,
    adapterStruts,
    report: {
      iterations: usedIterations,
      initialOverlaps,
      resolvedPairs: [...resolvedPairsSet],
      maxPenetrationBefore: Number(maxPenBefore.toFixed(4)),
      maxPenetrationAfter: Number(afterStats.maxPen.toFixed(4)),
      adaptations,
      strutsCount: adapterStruts.length,
    },
  };
}
