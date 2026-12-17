// Construtor de malhas low-poly. Formas chapadas (cada face com a sua normal) ou, com ShapeStyle.round, arredondadas pelo loft.ts.
// Ideia e API inspiradas no mesh-math.ts do VehicleCraft, reescritas aqui de forma enxuta.

import { GEOMETRY_EPSILON, type Bounds, type MeshData, type Vec3 } from '../../model/contract.ts';
import { pushLoft, type LoftFrame, type LoftRing } from './loft.ts';
import { optimizeMeshData } from './mesh-pipeline.ts';

export type Axis = 'x' | 'y' | 'z';

/**
 * Estilo de forma do construtor. Com `round`, caixas, vigas e cilindros grandes saem arredondados
 * (loft superelíptico com chanfro e normais suaves, ver loft.ts); detalhes pequenos continuam chapados.
 */
export interface ShapeStyle {
  readonly round: boolean;
  /** Nível de detalhe: 0 = perto da câmera, 2 = longe. Define quantos segmentos cada anel tem. */
  readonly lod: 0 | 1 | 2;
  /** Acabamento (listras, frisos, ombreiras de destaque): arredonda menos, quase sempre só chanfra. */
  readonly trim?: boolean;
}

export interface MeshBuilder {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly indices: number[];
  readonly style?: ShapeStyle;
}

export function createMeshBuilder(style?: ShapeStyle): MeshBuilder {
  const builder = { positions: [], normals: [], uvs: [], indices: [] };
  return style ? { ...builder, style } : builder;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: Vec3): Vec3 {
  const len = length(a);
  if (len < GEOMETRY_EPSILON) return [0, 0, 0];
  return [a[0] / len, a[1] / len, a[2] / len];
}

/** Adiciona um polígono convexo plano (3 ou 4 vértices, sentido anti-horário visto de fora). */
export function pushPolygon(builder: MeshBuilder, corners: readonly Vec3[]): void {
  if (corners.length < 3) return;
  const a = corners[0];
  const b = corners[1];
  const c = corners[2];
  if (!a || !b || !c) return;
  let normal = normalize(cross(sub(b, a), sub(c, a)));
  if (length(normal) < 0.5 && corners[3]) {
    normal = normalize(cross(sub(c, a), sub(corners[3], a)));
  }
  if (length(normal) < 0.5) return; // face degenerada: descartada
  const base = builder.positions.length / 3;
  // UV planar simples pela maior componente da normal.
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  for (const p of corners) {
    builder.positions.push(p[0], p[1], p[2]);
    builder.normals.push(normal[0], normal[1], normal[2]);
    if (ax >= ay && ax >= az) builder.uvs.push(p[2], p[1]);
    else if (ay >= az) builder.uvs.push(p[0], p[2]);
    else builder.uvs.push(p[0], p[1]);
  }
  for (let i = 1; i + 1 < corners.length; i += 1) {
    builder.indices.push(base, base + i, base + i + 1);
  }
}

/** Troca os eixos para que um sólido construído ao longo de Y fique ao longo do eixo pedido. */
function orient(p: Vec3, axis: Axis): Vec3 {
  if (axis === 'y') return p;
  if (axis === 'x') return [p[1], -p[0], p[2]];
  return [p[0], -p[2], p[1]];
}

function offset(p: Vec3, center: Vec3): Vec3 {
  return [p[0] + center[0], p[1] + center[1], p[2] + center[2]];
}

/** Abaixo disso (maior medida, em metros) a forma é detalhe mínimo: fica chapada, com 12 triângulos. */
const ROUND_MIN_SIZE = 0.015;
/** Expoente da superelipse das caixas: quadrado de cantos bem redondos, como peça de brinquedo moldada. */
const BOX_EXPONENT = 0.6;
/** Cascos grandes (tórax, crânio, ombreiras): quase ovais, com o brilho correndo pela curva (Medarot R). */
const BIG_BOX_EXPONENT = 0.72;
/** Expoente das vigas (chifres, asas, lâminas): mais perto do oval. */
const BEAM_EXPONENT = 0.62;

/**
 * Segmentos por anel conforme o tamanho da forma e o LOD. 0 = fica chapada.
 * Versão 5: sem teto de triângulos no LOD0 (formas lisas de verdade); o LOD2 ganha chanfro nas peças grandes,
 * para nunca ler como caixa nem de longe.
 */
function roundSegments(style: ShapeStyle | undefined, size: number): number {
  if (!style?.round || size < ROUND_MIN_SIZE) return 0;
  const table = size >= 0.14 ? [28, 12, 6] : size >= 0.08 ? [20, 10, 4] : size >= 0.04 ? [14, 8, 0] : [8, 4, 0];
  const trimTable = size >= 0.14 ? [18, 8, 4] : size >= 0.04 ? [12, 6, 0] : [6, 0, 0];
  return (style.trim ? trimTable : table)[style.lod] ?? 0;
}

/** Anéis de cada ponta arredondada: mais anéis perto da câmera, para o brilho correr sem degrau. */
function bevelSteps(style: ShapeStyle | undefined, size: number): number {
  if (!style?.round || style.lod === 2) return 1;
  if (style.lod === 1) return size >= 0.14 ? 2 : 1;
  return size >= 0.14 ? 4 : size >= 0.06 ? 3 : 2;
}

function axisFrame(axis: Axis): LoftFrame {
  return { along: orient([0, 1, 0], axis), side: orient([1, 0, 0], axis), up: orient([0, 0, 1], axis) };
}

/**
 * Anéis de um sólido ao longo do eixo local Y, com as pontas arredondadas em quarto de círculo de raio `bevel`
 * (`steps` anéis por ponta) e, em peças compridas, um leve bojo no meio. Com normais suaves isso lê como
 * casco moldado, não como caixa.
 */
function roundedRings(
  center: Vec3,
  axis: Axis,
  length: number,
  bottom: readonly [number, number],
  top: readonly [number, number],
  bevel: number,
  steps: number,
  bulge: number,
): LoftRing[] {
  const h = length / 2;
  const half = (t: number): [number, number] => [
    (bottom[0] + (top[0] - bottom[0]) * t) / 2,
    (bottom[1] + (top[1] - bottom[1]) * t) / 2,
  ];
  const ring = (y: number, inset: number, grow = 1): LoftRing => {
    const [hx, hz] = half((y + h) / length);
    return {
      center: offset(orient([0, y, 0], axis), center),
      rx: Math.max(hx - inset, hx * 0.4) * grow,
      rz: Math.max(hz - inset, hz * 0.4) * grow,
    };
  };
  if (bevel < 0.003 || length < bevel * 2.2) return [ring(-h, 0), ring(h, 0)];
  const n = Math.max(1, steps);
  const out: LoftRing[] = [];
  // Ponta de baixo: do anel mais encolhido (na ponta) até o anel cheio.
  for (let k = n; k >= 0; k -= 1) {
    const phi = (k / n) * (Math.PI / 2);
    out.push(ring(-h + bevel * (1 - Math.sin(phi)), bevel * (1 - Math.cos(phi))));
  }
  if (bulge > 0) out.push(ring(0, 0, 1 + bulge));
  for (let k = 0; k <= n; k += 1) {
    const phi = (k / n) * (Math.PI / 2);
    out.push(ring(h - bevel * (1 - Math.sin(phi)), bevel * (1 - Math.cos(phi))));
  }
  return out;
}

export interface FrustumOptions {
  /** Centro do sólido. */
  readonly center: Vec3;
  /** Comprimento ao longo do eixo. */
  readonly length: number;
  /** Largura e profundidade na base (lado negativo do eixo). */
  readonly bottom: readonly [number, number];
  /** Largura e profundidade no topo (lado positivo do eixo). */
  readonly top: readonly [number, number];
  readonly axis?: Axis;
}

/** Caixa afunilada: com bottom === top vira uma caixa comum. */
export function pushFrustum(builder: MeshBuilder, options: FrustumOptions): void {
  const axis = options.axis ?? 'y';
  const h = options.length / 2;
  const [bw, bd] = options.bottom;
  const [tw, td] = options.top;
  const size = Math.max(bw, bd, tw, td, options.length);
  const segments = roundSegments(builder.style, size);
  if (segments > 0) {
    const thin = Math.min(Math.max(bw, tw), Math.max(bd, td));
    const bevel = Math.min(0.3 * Math.min(thin, options.length), 0.05);
    const big = size >= 0.14 && builder.style?.lod === 0;
    // Peça comprida e larga (canela, coxa): bojo no meio, como músculo de armadura. Só no LOD0.
    const bulge = big && options.length > thin * 2 ? 0.06 : 0;
    pushLoft(builder, {
      rings: roundedRings(options.center, axis, options.length, options.bottom, options.top, bevel, bevelSteps(builder.style, size), bulge),
      segments,
      // Com 4 segmentos a forma é uma caixa chanfrada: expoente 0 e giro de 45° põem os vértices nos cantos.
      exponent: segments === 4 ? 0 : big ? BIG_BOX_EXPONENT : BOX_EXPONENT,
      twist: segments === 4 ? Math.PI / 4 : 0,
      frame: axisFrame(axis),
    });
    return;
  }
  const raw: Vec3[] = [
    [-bw / 2, -h, -bd / 2],
    [bw / 2, -h, -bd / 2],
    [bw / 2, -h, bd / 2],
    [-bw / 2, -h, bd / 2],
    [-tw / 2, h, -td / 2],
    [tw / 2, h, -td / 2],
    [tw / 2, h, td / 2],
    [-tw / 2, h, td / 2],
  ];
  const v = raw.map((p) => offset(orient(p, axis), options.center));
  const q = (i: number): Vec3 => v[i] ?? [0, 0, 0];
  pushPolygon(builder, [q(0), q(1), q(2), q(3)]); // base (-)
  pushPolygon(builder, [q(4), q(7), q(6), q(5)]); // topo (+)
  pushPolygon(builder, [q(0), q(4), q(5), q(1)]); // -Z
  pushPolygon(builder, [q(1), q(5), q(6), q(2)]); // +X
  pushPolygon(builder, [q(2), q(6), q(7), q(3)]); // +Z
  pushPolygon(builder, [q(3), q(7), q(4), q(0)]); // -X
}

/**
 * Caixa afunilada entre dois pontos quaisquer: chifres, asas, caudas e espinhos inclinados.
 * A largura (size[0]) fica no eixo perpendicular a `from→to` e a Z (para um eixo deitado em X, isso é a altura);
 * a profundidade (size[1]) completa o trio. Com tip [0, 0] vira uma ponta.
 */
export function pushBeam(
  builder: MeshBuilder,
  from: Vec3,
  to: Vec3,
  base: readonly [number, number],
  tip: readonly [number, number],
): void {
  const dir = normalize(sub(to, from));
  if (length(dir) < 0.5) return;
  let u = cross(dir, [0, 0, 1]);
  if (length(u) < 0.3) u = cross([0, 1, 0], dir);
  u = normalize(u);
  const v = normalize(cross(u, dir));
  // Arredondada pela espessura (não pelo comprimento): um espinho fino continua um espinho.
  const segments = Math.min(roundSegments(builder.style, Math.max(base[0], base[1]) * 1.6), 16);
  if (segments > 0) {
    pushLoft(builder, {
      rings: [
        { center: from, rx: base[0] / 2, rz: base[1] / 2 },
        { center: to, rx: tip[0] / 2, rz: tip[1] / 2 },
      ],
      segments,
      exponent: segments === 4 ? 0 : BEAM_EXPONENT,
      twist: segments === 4 ? Math.PI / 4 : 0,
      frame: { along: dir, side: u, up: v },
    });
    return;
  }
  const corner = (origin: Vec3, w: number, d: number, sx: number, sz: number): Vec3 => [
    origin[0] + u[0] * (w / 2) * sx + v[0] * (d / 2) * sz,
    origin[1] + u[1] * (w / 2) * sx + v[1] * (d / 2) * sz,
    origin[2] + u[2] * (w / 2) * sx + v[2] * (d / 2) * sz,
  ];
  const [bw, bd] = base;
  const [tw, td] = tip;
  const q: Vec3[] = [
    corner(from, bw, bd, -1, -1),
    corner(from, bw, bd, 1, -1),
    corner(from, bw, bd, 1, 1),
    corner(from, bw, bd, -1, 1),
    corner(to, tw, td, -1, -1),
    corner(to, tw, td, 1, -1),
    corner(to, tw, td, 1, 1),
    corner(to, tw, td, -1, 1),
  ];
  const at = (i: number): Vec3 => q[i] ?? [0, 0, 0];
  pushPolygon(builder, [at(0), at(1), at(2), at(3)]);
  if (tw <= GEOMETRY_EPSILON && td <= GEOMETRY_EPSILON) {
    // Ponta: quatro triângulos em vez de quatro quadriláteros com um lado de tamanho zero.
    const tipPoint = at(4);
    pushPolygon(builder, [at(0), tipPoint, at(1)]);
    pushPolygon(builder, [at(1), tipPoint, at(2)]);
    pushPolygon(builder, [at(2), tipPoint, at(3)]);
    pushPolygon(builder, [at(3), tipPoint, at(0)]);
    return;
  }
  if (tw > GEOMETRY_EPSILON && td > GEOMETRY_EPSILON) pushPolygon(builder, [at(4), at(7), at(6), at(5)]);
  pushPolygon(builder, [at(0), at(4), at(5), at(1)]);
  pushPolygon(builder, [at(1), at(5), at(6), at(2)]);
  pushPolygon(builder, [at(2), at(6), at(7), at(3)]);
  pushPolygon(builder, [at(3), at(7), at(4), at(0)]);
}

export function pushBox(builder: MeshBuilder, center: Vec3, size: Vec3): void {
  pushFrustum(builder, {
    center,
    length: size[1],
    bottom: [size[0], size[2]],
    top: [size[0], size[2]],
  });
}

export interface CylinderOptions {
  readonly center: Vec3;
  readonly length: number;
  readonly radiusBottom: number;
  readonly radiusTop: number;
  readonly sides: number;
  readonly axis?: Axis;
  /** Fecha as pontas. Padrão: true. */
  readonly caps?: boolean;
}

export function pushCylinder(builder: MeshBuilder, options: CylinderOptions): void {
  const axis = options.axis ?? 'y';
  const sides = Math.max(3, Math.floor(options.sides));
  const h = options.length / 2;
  const radius = Math.max(options.radiusBottom, options.radiusTop);
  if (builder.style?.round && builder.style.lod < 2 && sides >= 6) {
    // Cilindro grande ganha lados no LOD0; todos ganham normais suaves e, com tampa, um chanfro.
    const extra = builder.style.lod === 0 ? (radius >= 0.05 ? sides + 4 : radius >= 0.02 ? 4 : 0) : radius >= 0.05 ? 2 : 0;
    const caps = options.caps ?? true;
    const bevel = caps ? 0.22 * Math.min(radius, options.length) : 0;
    pushLoft(builder, {
      rings: roundedRings(
        options.center,
        axis,
        options.length,
        [options.radiusBottom * 2, options.radiusBottom * 2],
        [options.radiusTop * 2, options.radiusTop * 2],
        bevel,
        builder.style.lod === 0 && radius >= 0.04 ? 2 : 1,
        0,
      ),
      segments: sides + extra,
      exponent: 1,
      frame: axisFrame(axis),
      capStart: caps && options.radiusBottom > GEOMETRY_EPSILON,
      capEnd: caps && options.radiusTop > GEOMETRY_EPSILON,
    });
    return;
  }
  const ring = (radius: number, y: number): Vec3[] => {
    const out: Vec3[] = [];
    for (let i = 0; i < sides; i += 1) {
      const angle = (i / sides) * Math.PI * 2;
      out.push(offset(orient([Math.cos(angle) * radius, y, Math.sin(angle) * radius], axis), options.center));
    }
    return out;
  };
  const bottom = ring(options.radiusBottom, -h);
  const top = ring(options.radiusTop, h);
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    const b0 = bottom[i];
    const b1 = bottom[j];
    const t0 = top[i];
    const t1 = top[j];
    if (!b0 || !b1 || !t0 || !t1) continue;
    pushPolygon(builder, [b0, t0, t1, b1]);
  }
  if (options.caps ?? true) {
    const bottomCenter = offset(orient([0, -h, 0], axis), options.center);
    const topCenter = offset(orient([0, h, 0], axis), options.center);
    for (let i = 0; i < sides; i += 1) {
      const j = (i + 1) % sides;
      const b0 = bottom[i];
      const b1 = bottom[j];
      const t0 = top[i];
      const t1 = top[j];
      if (!b0 || !b1 || !t0 || !t1) continue;
      if (options.radiusBottom > GEOMETRY_EPSILON) pushPolygon(builder, [bottomCenter, b0, b1]);
      if (options.radiusTop > GEOMETRY_EPSILON) pushPolygon(builder, [topCenter, t1, t0]);
    }
  }
}

export interface EllipsoidOptions {
  readonly center: Vec3;
  /** Meias medidas em X, Y e Z. */
  readonly radii: Vec3;
  /**
   * 1 = elipsóide. Abaixo de 1 = superelipsóide (almofada, ovo quadrado): o formato de peça de brinquedo moldada.
   * Vale para o anel e para o perfil.
   */
  readonly exponent?: number;
  /** Só a metade de cima (+Y): cúpula com base plana, para ombreira, capacete, calota. */
  readonly dome?: boolean;
  /** Eixo do "polo" da forma. Padrão Y. */
  readonly axis?: Axis;
}

/**
 * Esfera, elipsóide ou superelipsóide: junta esférica do Tinpet, ombreira em cúpula, punho, biqueira, rebite.
 * Sem estilo redondo (ou no LOD2, se for pequena) sai uma esfera baixa de 6 lados.
 */
export function pushEllipsoid(builder: MeshBuilder, options: EllipsoidOptions): void {
  const axis = options.axis ?? 'y';
  const [rx, ry, rz] = options.radii;
  const along = axis === 'y' ? ry : axis === 'x' ? rx : rz;
  const sideR = axis === 'y' ? rx : axis === 'x' ? ry : rx;
  const depthR = axis === 'y' ? rz : axis === 'x' ? rz : ry;
  const size = 2 * Math.max(rx, ry, rz);
  const style = builder.style;
  let segments = style?.round ? roundSegments(style, Math.max(size, ROUND_MIN_SIZE * 1.01)) : 0;
  if (segments === 0) segments = !style ? 6 : style.lod === 2 ? (size < 0.07 ? 4 : 6) : 8;
  segments = Math.max(style?.lod === 2 ? 4 : 6, segments);
  const e = options.exponent ?? 1;
  const latitudes = Math.max(2, Math.round(segments / (options.dome ? 4 : 2)));
  const rings: LoftRing[] = [];
  const start = options.dome ? 0 : -Math.PI / 2;
  for (let i = 0; i <= latitudes; i += 1) {
    const phi = start + ((Math.PI / 2 - start) * i) / latitudes;
    const c = Math.max(0, Math.cos(phi));
    const s = Math.sin(phi);
    const k = Math.pow(c, e);
    const y = Math.sign(s) * Math.pow(Math.abs(s), e) * along;
    const atPole = i === latitudes || (!options.dome && i === 0);
    rings.push({
      center: offset(orient([0, y, 0], axis), options.center),
      rx: atPole ? 0 : sideR * k,
      rz: atPole ? 0 : depthR * k,
    });
  }
  pushLoft(builder, {
    rings,
    segments,
    exponent: e,
    frame: axisFrame(axis),
    capStart: Boolean(options.dome),
    capEnd: false,
  });
}

/** Anel de reforço (punho, tornozelo, gola): cilindro curto e oco por dentro, com as bordas chanfradas. */
export function pushBand(builder: MeshBuilder, center: Vec3, radius: number, length: number, axis: Axis = 'y'): void {
  // Detalhe: some no LOD2.
  if (builder.style?.lod === 2) return;
  pushCylinder(builder, { center, length, radiusBottom: radius, radiusTop: radius, sides: 10, axis });
}


export function finalizeMesh(builder: MeshBuilder): MeshData {
  return optimizeMeshData({
    positions: Float32Array.from(builder.positions),
    normals: Float32Array.from(builder.normals),
    uvs: Float32Array.from(builder.uvs),
    indices: Uint32Array.from(builder.indices),
  }).mesh;
}

export function triangleCount(mesh: MeshData): number {
  return mesh.indices.length / 3;
}

/** Espelha em X (lado direito do robô). Inverte o sentido dos triângulos para as normais continuarem para fora. */
export function mirrorMeshX(mesh: MeshData): MeshData {
  const positions = Float32Array.from(mesh.positions);
  const normals = Float32Array.from(mesh.normals);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = -(positions[i] ?? 0);
    normals[i] = -(normals[i] ?? 0);
  }
  const indices = Uint32Array.from(mesh.indices);
  for (let i = 0; i < indices.length; i += 3) {
    const b = indices[i + 1] ?? 0;
    indices[i + 1] = indices[i + 2] ?? 0;
    indices[i + 2] = b;
  }
  return { positions, normals, uvs: Float32Array.from(mesh.uvs), indices };
}

export function translateMesh(mesh: MeshData, delta: Vec3): MeshData {
  const positions = Float32Array.from(mesh.positions);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] ?? 0) + delta[0];
    positions[i + 1] = (positions[i + 1] ?? 0) + delta[1];
    positions[i + 2] = (positions[i + 2] ?? 0) + delta[2];
  }
  return { positions, normals: mesh.normals, uvs: mesh.uvs, indices: mesh.indices };
}

/** Escala não uniforme. Recalcula as normais escalando pelo inverso e normalizando. */
export function scaleMesh(mesh: MeshData, factor: Vec3): MeshData {
  const positions = Float32Array.from(mesh.positions);
  const normals = Float32Array.from(mesh.normals);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] ?? 0) * factor[0];
    positions[i + 1] = (positions[i + 1] ?? 0) * factor[1];
    positions[i + 2] = (positions[i + 2] ?? 0) * factor[2];
    const n = normalize([
      (normals[i] ?? 0) / factor[0],
      (normals[i + 1] ?? 0) / factor[1],
      (normals[i + 2] ?? 0) / factor[2],
    ]);
    normals[i] = n[0];
    normals[i + 1] = n[1];
    normals[i + 2] = n[2];
  }
  return { positions, normals, uvs: mesh.uvs, indices: mesh.indices };
}

/** Rotação Euler XYZ (radianos) em torno da origem local. */
export function rotateMesh(mesh: MeshData, euler: Vec3): MeshData {
  const [rx, ry, rz] = euler;
  if (Math.abs(rx) < GEOMETRY_EPSILON && Math.abs(ry) < GEOMETRY_EPSILON && Math.abs(rz) < GEOMETRY_EPSILON) {
    return mesh;
  }
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  // Matriz R = Rz * Ry * Rx (ordem XYZ do Three.js)
  const m00 = cy * cz;
  const m01 = sx * sy * cz - cx * sz;
  const m02 = cx * sy * cz + sx * sz;
  const m10 = cy * sz;
  const m11 = sx * sy * sz + cx * cz;
  const m12 = cx * sy * sz - sx * cz;
  const m20 = -sy;
  const m21 = sx * cy;
  const m22 = cx * cy;

  const positions = Float32Array.from(mesh.positions);
  const normals = Float32Array.from(mesh.normals);
  for (let i = 0; i < positions.length; i += 3) {
    const px = positions[i] ?? 0;
    const py = positions[i + 1] ?? 0;
    const pz = positions[i + 2] ?? 0;
    positions[i] = m00 * px + m01 * py + m02 * pz;
    positions[i + 1] = m10 * px + m11 * py + m12 * pz;
    positions[i + 2] = m20 * px + m21 * py + m22 * pz;

    const nx = normals[i] ?? 0;
    const ny = normals[i + 1] ?? 0;
    const nz = normals[i + 2] ?? 0;
    normals[i] = m00 * nx + m01 * ny + m02 * nz;
    normals[i + 1] = m10 * nx + m11 * ny + m12 * nz;
    normals[i + 2] = m20 * nx + m21 * ny + m22 * nz;
  }
  return { positions, normals, uvs: mesh.uvs, indices: mesh.indices };
}

export function mergeMeshes(meshes: readonly MeshData[]): MeshData {
  const builder = createMeshBuilder();
  for (const mesh of meshes) {
    const base = builder.positions.length / 3;
    for (const value of mesh.positions) builder.positions.push(value);
    for (const value of mesh.normals) builder.normals.push(value);
    for (const value of mesh.uvs) builder.uvs.push(value);
    for (const index of mesh.indices) builder.indices.push(base + index);
  }
  return finalizeMesh(builder);
}

export function computeBounds(meshes: readonly MeshData[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i] ?? 0;
      const y = mesh.positions[i + 1] ?? 0;
      const z = mesh.positions[i + 2] ?? 0;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  }
  if (!Number.isFinite(minX)) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/** Hash FNV-1a da geometria quantizada a 0,1 mm. Serve para provar determinismo. */
export function hashMeshes(meshes: readonly MeshData[]): string {
  let hash = 0x811c9dc5;
  const feed = (value: number): void => {
    let v = value | 0;
    for (let k = 0; k < 4; k += 1) {
      hash ^= v & 0xff;
      hash = Math.imul(hash, 0x01000193);
      v >>>= 8;
    }
  };
  for (const mesh of meshes) {
    feed(mesh.indices.length);
    for (const value of mesh.positions) feed(Math.round(value * 10000));
    for (const index of mesh.indices) feed(index);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
