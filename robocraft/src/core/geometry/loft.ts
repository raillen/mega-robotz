// Loft de anéis superelípticos: o que tira o robô do visual de caixas.
// Porte enxuto do ProceduralMeshBuilder.addLoft do RetroCraft (src/geometry/loft.ts):
// anéis com expoente de superelipse, quadros por transporte paralelo e normais suaves por área.
// Ficou de fora o que só serve a personagens: pesos de pele, conformação por cápsulas e suavização de Taubin.
// Sem dependência de mesh.ts, para mesh.ts poder usar este módulo sem import circular.

import { GEOMETRY_EPSILON, type Vec3 } from '../../model/contract.ts';

/** Só os arrays: o MeshBuilder de mesh.ts serve aqui sem import. */
export interface LoftTarget {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly indices: number[];
}

export interface LoftRing {
  readonly center: Vec3;
  /** Meia largura (ao longo de `side`). */
  readonly rx: number;
  /** Meia profundidade (ao longo de `up`). */
  readonly rz: number;
}

export interface LoftFrame {
  /** Direção do tubo. */
  readonly along: Vec3;
  /** Direção da meia largura `rx`. */
  readonly side: Vec3;
  /** Direção da meia profundidade `rz`. */
  readonly up: Vec3;
}

export interface LoftOptions {
  readonly rings: readonly LoftRing[];
  readonly segments: number;
  /**
   * Expoente da superelipse, como no RetroCraft: 1 = elipse; abaixo de 1 = quadrado de cantos redondos;
   * 0,35 lê como "caixa arredondada".
   */
  readonly exponent?: number;
  /** Gira o anel (radianos). Com 4 segmentos, PI/4 põe os vértices nos cantos. */
  readonly twist?: number;
  /** Quadro fixo (sólidos alinhados a eixo). Sem ele, o quadro vem do transporte paralelo. */
  readonly frame?: LoftFrame;
  /** Fecha o primeiro e o último anel. Anel de raio zero vira uma ponta, sem tampa. */
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function unit(a: Vec3, fallback: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  return len < GEOMETRY_EPSILON ? fallback : [a[0] / len, a[1] / len, a[2] / len];
}
/** Rotação de Rodrigues. */
function rotate(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const k = unit(axis, [0, 1, 0]);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}
/** sinal(x)·|x|^e: o coração da superelipse. */
function signedPow(x: number, e: number): number {
  return Math.sign(x) * Math.pow(Math.abs(x), e);
}

function isPoint(ring: LoftRing): boolean {
  return ring.rx <= GEOMETRY_EPSILON && ring.rz <= GEOMETRY_EPSILON;
}

/** Quadros ao longo da curva por transporte paralelo: o tubo não torce nas curvas. */
function transportFrames(rings: readonly LoftRing[]): LoftFrame[] {
  const tangents = rings.map((_, i) => {
    const prev = rings[Math.max(0, i - 1)]?.center ?? [0, 0, 0];
    const next = rings[Math.min(rings.length - 1, i + 1)]?.center ?? [0, 0, 0];
    return unit(sub(next, prev), [0, 1, 0]);
  });
  const t0 = tangents[0] ?? [0, 1, 0];
  // Primeiro "up": o eixo do mundo menos alinhado com a tangente, para não degenerar.
  const hint: Vec3 = Math.abs(t0[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  let up = unit(sub(hint, scale(t0, dot(hint, t0))), [0, 0, 1]);
  let side = unit(cross(up, t0), [1, 0, 0]);
  const frames: LoftFrame[] = [{ along: t0, side, up }];
  for (let i = 1; i < tangents.length; i += 1) {
    const prevT = tangents[i - 1] ?? t0;
    const t = tangents[i] ?? prevT;
    const axis = cross(prevT, t);
    const sinA = Math.hypot(axis[0], axis[1], axis[2]);
    if (sinA > 1e-5) up = rotate(up, axis, Math.atan2(sinA, dot(prevT, t)));
    up = unit(sub(up, scale(t, dot(up, t))), up);
    side = unit(cross(up, t), side);
    frames.push({ along: t, side, up });
  }
  return frames;
}

/**
 * Adiciona um tubo de anéis superelípticos com normais suaves. Vértices são compartilhados dentro do loft
 * (as normais saem da média por área das faces vizinhas); lofts diferentes não compartilham nada.
 */
export function pushLoft(target: LoftTarget, options: LoftOptions): void {
  const rings = options.rings;
  const segments = Math.max(3, Math.floor(options.segments));
  if (rings.length < 2) return;
  const exponent = options.exponent ?? 1;
  const twist = options.twist ?? 0;
  const frames = options.frame ? rings.map(() => options.frame as LoftFrame) : transportFrames(rings);

  const local: Vec3[] = [];
  const localNormals: Vec3[] = [];
  const tris: number[] = [];
  /** Faixa (anel de partida) de cada triângulo das faixas. */
  const bandOf: number[] = [];
  const addVertex = (p: Vec3): number => {
    local.push(p);
    localNormals.push([0, 0, 0]);
    return local.length - 1;
  };

  // 1. Anéis (um vértice só quando o anel tem raio zero: ponta).
  const ringIndices: number[][] = rings.map((ring, r) => {
    const f = frames[r] ?? frames[0];
    if (!f) return [];
    if (isPoint(ring)) return [addVertex(ring.center)];
    const row: number[] = [];
    for (let c = 0; c < segments; c += 1) {
      const theta = (c / segments) * Math.PI * 2 + twist;
      const s = ring.rx * signedPow(Math.cos(theta), exponent);
      const u = ring.rz * signedPow(Math.sin(theta), exponent);
      row.push(addVertex(add(ring.center, add(scale(f.side, s), scale(f.up, u)))));
    }
    return row;
  });

  // 2. Faixas entre anéis. O sentido é decidido no fim, conferindo se as faces olham para fora.
  for (let r = 0; r + 1 < ringIndices.length; r += 1) {
    const a = ringIndices[r] ?? [];
    const b = ringIndices[r + 1] ?? [];
    for (let c = 0; c < segments; c += 1) {
      const n = (c + 1) % segments;
      if (a.length === 1 && b.length === 1) continue;
      if (a.length === 1) {
        tris.push(a[0] ?? 0, b[c] ?? 0, b[n] ?? 0);
        bandOf.push(r);
      } else if (b.length === 1) {
        tris.push(a[c] ?? 0, b[0] ?? 0, a[n] ?? 0);
        bandOf.push(r);
      } else {
        tris.push(a[c] ?? 0, b[c] ?? 0, b[n] ?? 0, a[c] ?? 0, b[n] ?? 0, a[n] ?? 0);
        bandOf.push(r, r);
      }
    }
  }

  const centroid = scale(
    rings.reduce<Vec3>((acc, ring) => add(acc, ring.center), [0, 0, 0]),
    1 / rings.length,
  );
  const faceOut = (i0: number, i1: number, i2: number, from: Vec3): number => {
    const p0 = local[i0] ?? [0, 0, 0];
    const p1 = local[i1] ?? p0;
    const p2 = local[i2] ?? p0;
    const mid = scale(add(add(p0, p1), p2), 1 / 3);
    return dot(cross(sub(p1, p0), sub(p2, p0)), sub(mid, from));
  };

  // 3. Sentido das faixas: se a maioria das faces aponta para dentro do eixo, inverte.
  let outward = 0;
  for (let i = 0; i < tris.length; i += 3) {
    const band = bandOf[i / 3] ?? 0;
    const c0 = rings[band]?.center ?? centroid;
    const c1 = rings[band + 1]?.center ?? c0;
    const p0 = local[tris[i] ?? 0] ?? c0;
    const p1 = local[tris[i + 1] ?? 0] ?? c0;
    const p2 = local[tris[i + 2] ?? 0] ?? c0;
    const mid = scale(add(add(p0, p1), p2), 1 / 3);
    const axis = sub(c1, c0);
    const len2 = dot(axis, axis);
    const t = len2 > GEOMETRY_EPSILON ? Math.max(0, Math.min(1, dot(sub(mid, c0), axis) / len2)) : 0;
    outward += Math.sign(faceOut(tris[i] ?? 0, tris[i + 1] ?? 0, tris[i + 2] ?? 0, add(c0, scale(axis, t))));
  }
  if (outward < 0) {
    for (let i = 0; i < tris.length; i += 3) {
      const b = tris[i + 1] ?? 0;
      tris[i + 1] = tris[i + 2] ?? 0;
      tris[i + 2] = b;
    }
  }

  // 4. Tampas: um vértice no centro e um leque, virado para longe do centróide do tubo.
  const cap = (ringIndex: number): void => {
    const ring = rings[ringIndex];
    const row = ringIndices[ringIndex];
    if (!ring || !row || row.length < 3) return;
    const center = addVertex(ring.center);
    const flip = faceOut(center, row[0] ?? 0, row[1] ?? 0, centroid) < 0;
    for (let c = 0; c < segments; c += 1) {
      const n = (c + 1) % segments;
      if (flip) tris.push(center, row[n] ?? 0, row[c] ?? 0);
      else tris.push(center, row[c] ?? 0, row[n] ?? 0);
    }
  };
  if (options.capStart ?? true) cap(0);
  if (options.capEnd ?? true) cap(rings.length - 1);

  // 5. Normais suaves, ponderadas por área (como o build() do RetroCraft).
  for (let i = 0; i < tris.length; i += 3) {
    const ia = tris[i] ?? 0;
    const ib = tris[i + 1] ?? 0;
    const ic = tris[i + 2] ?? 0;
    const pa = local[ia] ?? [0, 0, 0];
    const n = cross(sub(local[ib] ?? pa, pa), sub(local[ic] ?? pa, pa));
    for (const idx of [ia, ib, ic]) localNormals[idx] = add(localNormals[idx] ?? [0, 0, 0], n);
  }

  // 6. Grava no alvo. UV planar pela maior componente da normal, como em pushPolygon.
  const base = target.positions.length / 3;
  local.forEach((p, i) => {
    const n = unit(localNormals[i] ?? [0, 0, 0], [0, 1, 0]);
    target.positions.push(p[0], p[1], p[2]);
    target.normals.push(n[0], n[1], n[2]);
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (ax >= ay && ax >= az) target.uvs.push(p[2], p[1]);
    else if (ay >= az) target.uvs.push(p[0], p[2]);
    else target.uvs.push(p[0], p[1]);
  });
  for (const idx of tris) target.indices.push(base + idx);
}
