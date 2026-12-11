// Conectividade: acha "ilhas" de geometria (pedaços que não tocam em nada) dentro de uma peça ou do robô inteiro.
// Uma ilha é um conjunto de triângulos ligados por vértices na mesma posição. Duas ilhas se tocam quando
// um vértice de uma está dentro da outra (ou a menos de `eps` da superfície dela) ou quando uma aresta
// de uma atravessa um triângulo da outra. O teste é exato o bastante para pegar placas, lâminas e
// rebites soltos no ar, que foi o defeito apontado na rodada 3.

import type { Bounds, MeshData, Vec3 } from '../../model/contract.ts';

export interface Island {
  /** Triângulos da ilha: três índices de vértice por triângulo, na lista `vertices`. */
  readonly triangles: Uint32Array;
  readonly vertices: Float64Array;
  readonly bounds: Bounds;
  /** Índice, na lista recebida, da malha de onde veio o primeiro triângulo da ilha (para diagnóstico). */
  readonly mesh: number;
}

export interface ConnectivityReport {
  readonly islands: readonly Island[];
  /** Grupos de ilhas que se tocam. Uma peça bem montada tem um grupo só. */
  readonly groups: readonly (readonly number[])[];
}

const WELD = 1e-4;

function key(x: number, y: number, z: number): string {
  return `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
}

/** Separa as malhas em ilhas: triângulos que compartilham um vértice (na mesma posição) ficam juntos. */
export function findIslands(meshes: readonly MeshData[]): Island[] {
  const ids = new Map<string, number>();
  const coords: number[] = [];
  const tris: number[] = [];
  const triMesh: number[] = [];
  for (const [meshIndex, mesh] of meshes.entries()) {
    const local: number[] = [];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i] ?? 0;
      const y = mesh.positions[i + 1] ?? 0;
      const z = mesh.positions[i + 2] ?? 0;
      const k = key(x, y, z);
      let id = ids.get(k);
      if (id === undefined) {
        id = coords.length / 3;
        ids.set(k, id);
        coords.push(x, y, z);
      }
      local.push(id);
    }
    for (const index of mesh.indices) tris.push(local[index] ?? 0);
    for (let t = 0; t < mesh.indices.length; t += 3) triMesh.push(meshIndex);
  }
  const count = coords.length / 3;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i += 1) parent[i] = i;
  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r] ?? r;
    let c = a;
    while (parent[c] !== r) {
      const next = parent[c] ?? r;
      parent[c] = r;
      c = next;
    }
    return r;
  };
  for (let t = 0; t < tris.length; t += 3) {
    const a = find(tris[t] ?? 0);
    const b = find(tris[t + 1] ?? 0);
    const c = find(tris[t + 2] ?? 0);
    parent[b] = a;
    parent[find(c)] = a;
  }
  const byRoot = new Map<number, number[]>();
  const meshOf = new Map<number, number>();
  for (let t = 0; t < tris.length; t += 3) {
    const root = find(tris[t] ?? 0);
    let list = byRoot.get(root);
    if (!list) {
      list = [];
      byRoot.set(root, list);
      meshOf.set(root, triMesh[t / 3] ?? 0);
    }
    list.push(tris[t] ?? 0, tris[t + 1] ?? 0, tris[t + 2] ?? 0);
  }
  const islands: Island[] = [];
  for (const [root, list] of byRoot) {
    const remap = new Map<number, number>();
    const vertices: number[] = [];
    const triangles: number[] = [];
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const id of list) {
      let local = remap.get(id);
      if (local === undefined) {
        local = vertices.length / 3;
        remap.set(id, local);
        for (let k = 0; k < 3; k += 1) {
          const v = coords[id * 3 + k] ?? 0;
          vertices.push(v);
          if (v < min[k]!) min[k] = v;
          if (v > max[k]!) max[k] = v;
        }
      }
      triangles.push(local);
    }
    islands.push({ triangles: Uint32Array.from(triangles), vertices: Float64Array.from(vertices), bounds: { min, max }, mesh: meshOf.get(root) ?? 0 });
  }
  return islands;
}

function boxesNear(a: Bounds, b: Bounds, eps: number): boolean {
  for (let k = 0; k < 3; k += 1) {
    if ((a.min[k] ?? 0) - eps > (b.max[k] ?? 0) || (b.min[k] ?? 0) - eps > (a.max[k] ?? 0)) return false;
  }
  return true;
}

function inBox(p: Vec3, b: Bounds, eps: number): boolean {
  for (let k = 0; k < 3; k += 1) if (p[k]! < b.min[k]! - eps || p[k]! > b.max[k]! + eps) return false;
  return true;
}

function vertex(island: Island, i: number): Vec3 {
  return [island.vertices[i * 3] ?? 0, island.vertices[i * 3 + 1] ?? 0, island.vertices[i * 3 + 2] ?? 0];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

/** Distância ao quadrado do ponto ao triângulo (Ericson, Real-Time Collision Detection, 5.1.5). */
function pointTriangleDistSq(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const dist = (q: Vec3): number => {
    const d = sub(p, q);
    return dot(d, d);
  };
  if (d1 <= 0 && d2 <= 0) return dist(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dist(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return dist([a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dist(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return dist([a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return dist([b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return dist([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}

/** Ângulo sólido do triângulo visto de p (Van Oosterom e Strackee). Somado e dividido por 4π dá o número de voltas. */
function solidAngle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const ra = sub(a, p);
  const rb = sub(b, p);
  const rc = sub(c, p);
  const la = len(ra);
  const lb = len(rb);
  const lc = len(rc);
  const num = dot(ra, cross(rb, rc));
  const den = la * lb * lc + dot(ra, rb) * lc + dot(rb, rc) * la + dot(rc, ra) * lb;
  return 2 * Math.atan2(num, den);
}

function segmentHitsTriangle(p: Vec3, q: Vec3, a: Vec3, b: Vec3, c: Vec3): boolean {
  const dir = sub(q, p);
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(dir, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return false;
  const f = 1 / det;
  const s = sub(p, a);
  const u = f * dot(s, h);
  if (u < 0 || u > 1) return false;
  const qv = cross(s, e1);
  const v = f * dot(dir, qv);
  if (v < 0 || u + v > 1) return false;
  const t = f * dot(e2, qv);
  return t >= 0 && t <= 1;
}

/** Algum vértice de `from` encosta em `to` (dentro dela ou a menos de eps da superfície)? */
function vertexTouches(from: Island, to: Island, eps: number): boolean {
  const epsSq = eps * eps;
  const count = from.vertices.length / 3;
  for (let i = 0; i < count; i += 1) {
    const p = vertex(from, i);
    if (!inBox(p, to.bounds, eps)) continue;
    let winding = 0;
    for (let t = 0; t < to.triangles.length; t += 3) {
      const a = vertex(to, to.triangles[t] ?? 0);
      const b = vertex(to, to.triangles[t + 1] ?? 0);
      const c = vertex(to, to.triangles[t + 2] ?? 0);
      if (pointTriangleDistSq(p, a, b, c) <= epsSq) return true;
      winding += solidAngle(p, a, b, c);
    }
    if (Math.abs(winding) / (4 * Math.PI) > 0.5) return true;
  }
  return false;
}

/** Alguma aresta de `from` atravessa um triângulo de `to`? Pega duas vigas que se cruzam sem vértice dentro. */
function edgeCrosses(from: Island, to: Island): boolean {
  for (let t = 0; t < from.triangles.length; t += 3) {
    for (let e = 0; e < 3; e += 1) {
      const p = vertex(from, from.triangles[t + e] ?? 0);
      const q = vertex(from, from.triangles[t + ((e + 1) % 3)] ?? 0);
      const segBox: Bounds = {
        min: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])],
        max: [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])],
      };
      if (!boxesNear(segBox, to.bounds, 0)) continue;
      for (let u = 0; u < to.triangles.length; u += 3) {
        const a = vertex(to, to.triangles[u] ?? 0);
        const b = vertex(to, to.triangles[u + 1] ?? 0);
        const c = vertex(to, to.triangles[u + 2] ?? 0);
        if (segmentHitsTriangle(p, q, a, b, c)) return true;
      }
    }
  }
  return false;
}

export function islandsTouch(a: Island, b: Island, eps: number): boolean {
  if (!boxesNear(a.bounds, b.bounds, eps)) return false;
  return vertexTouches(a, b, eps) || vertexTouches(b, a, eps) || edgeCrosses(a, b) || edgeCrosses(b, a);
}

/** Agrupa as ilhas que se tocam (a menos de `eps`, padrão 1,5 mm). */
export function analyzeConnectivity(meshes: readonly MeshData[], eps = 0.0015): ConnectivityReport {
  const islands = findIslands(meshes);
  const parent = islands.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i] ?? i)));
  for (let i = 0; i < islands.length; i += 1) {
    for (let j = i + 1; j < islands.length; j += 1) {
      if (find(i) === find(j)) continue;
      const a = islands[i];
      const b = islands[j];
      if (a && b && islandsTouch(a, b, eps)) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, number[]>();
  islands.forEach((_, i) => {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(i);
    groups.set(root, list);
  });
  return { islands, groups: [...groups.values()].sort((x, y) => y.length - x.length) };
}

/** Caixa que envolve um grupo de ilhas (para dizer onde está a parte solta). */
export function groupBounds(report: ConnectivityReport, group: readonly number[]): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const i of group) {
    const b = report.islands[i]?.bounds;
    if (!b) continue;
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k]!, b.min[k]!);
      max[k] = Math.max(max[k]!, b.max[k]!);
    }
  }
  return { min, max };
}
