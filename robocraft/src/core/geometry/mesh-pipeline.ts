// Pipeline avançado de geometria em TypeScript puro para RoboCraft Studio:
// 1. Otimização de cache de vértices (Forsyth LRU, compatível com meshoptimizer) + compactação de vertex fetch.
// 2. Subdivisão Loop estilo OpenSubdiv com preservação de vincos (crease angle) para armaduras orgânicas e chanfros mecha.
// 3. Soldagem espacial e auditoria topológica Manifold (arestas abertas, não-manifold e característica de Euler).

import type { MeshData, Vec3 } from '../../model/contract.ts';

export interface ManifoldReport {
  readonly manifold: boolean;
  readonly watertight: boolean;
  readonly vertexCount: number;
  readonly weldedVertexCount: number;
  readonly triangleCount: number;
  readonly edgeCount: number;
  readonly boundaryEdges: number;
  readonly nonManifoldEdges: number;
  readonly degenerateRemoved: number;
  readonly eulerCharacteristic: number;
}

export interface SubdivisionOptions {
  readonly levels?: 0 | 1 | 2;
  /** Ângulo diedro mínimo (graus) para preservar aresta como vinco rígido (padrão: 42°). */
  readonly creaseAngleDeg?: number;
}

export interface MeshOptimizationStats {
  readonly triangleCount: number;
  readonly vertexCount: number;
  readonly acmrBefore: number;
  readonly acmrAfter: number;
}

function posKey(x: number, y: number, z: number, invEps: number): string {
  return `${Math.round(x * invEps)},${Math.round(y * invEps)},${Math.round(z * invEps)}`;
}

function triNormal(
  p: Float32Array,
  ia: number,
  ib: number,
  ic: number,
): { readonly normal: Vec3; readonly area2: number } {
  const ax = p[ia * 3] ?? 0;
  const ay = p[ia * 3 + 1] ?? 0;
  const az = p[ia * 3 + 2] ?? 0;
  const abx = (p[ib * 3] ?? 0) - ax;
  const aby = (p[ib * 3 + 1] ?? 0) - ay;
  const abz = (p[ib * 3 + 2] ?? 0) - az;
  const acx = (p[ic * 3] ?? 0) - ax;
  const acy = (p[ic * 3 + 1] ?? 0) - ay;
  const acz = (p[ic * 3 + 2] ?? 0) - az;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-10) return { normal: [0, 1, 0], area2: 0 };
  return { normal: [nx / len, ny / len, nz / len], area2: len };
}

/** Mede a Average Cache Miss Ratio (ACMR) para cache LRU de vértices de tamanho `cacheSize`. */
export function measureAcmr(indices: Uint32Array, cacheSize = 32): number {
  const triCount = Math.floor(indices.length / 3);
  if (triCount === 0) return 0;
  const cache = new Int32Array(cacheSize).fill(-1);
  let len = 0;
  let misses = 0;
  const total = triCount * 3;
  for (let i = 0; i < total; i += 1) {
    const v = indices[i] ?? 0;
    let found = false;
    for (let c = 0; c < len; c += 1) {
      if (cache[c] === v) {
        found = true;
        break;
      }
    }
    if (!found) {
      misses += 1;
      const limit = len < cacheSize ? len : cacheSize - 1;
      for (let c = limit; c > 0; c -= 1) {
        cache[c] = cache[c - 1]!;
      }
      cache[0] = v;
      if (len < cacheSize) len += 1;
    }
  }
  return misses / triCount;
}

/**
 * Reordena os triângulos pelo algoritmo de Tom Forsyth ("Linear-Speed Vertex Cache Optimisation")
 * para maximizar acertos no pós-transform vertex cache da GPU (equivalente ao `meshopt_optimizeVertexCache`).
 */
export function optimizeVertexCache(
  indices: Uint32Array,
  vertexCount: number,
  cacheSize = 32,
): Uint32Array {
  const triCount = Math.floor(indices.length / 3);
  if (triCount <= 2 || vertexCount === 0) return Uint32Array.from(indices);

  const valence = new Int32Array(vertexCount);
  for (let i = 0; i < triCount * 3; i += 1) {
    const v = indices[i] ?? 0;
    if (v < vertexCount) valence[v] = (valence[v] ?? 0) + 1;
  }

  const offsets = new Int32Array(vertexCount);
  let sum = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    offsets[v] = sum;
    sum += valence[v] ?? 0;
  }

  const adj = new Int32Array(sum);
  const cursor = Int32Array.from(offsets);
  for (let t = 0; t < triCount; t += 1) {
    for (let k = 0; k < 3; k += 1) {
      const v = indices[t * 3 + k] ?? 0;
      if (v < vertexCount) {
        const c = cursor[v] ?? 0;
        adj[c] = t;
        cursor[v] = c + 1;
      }
    }
  }

  const remaining = Int32Array.from(valence);
  const cachePos = new Int32Array(vertexCount).fill(-1);
  const vertScore = new Float32Array(vertexCount);
  const triAdded = new Uint8Array(triCount);
  const out = new Uint32Array(triCount * 3);

  const scoreLut = new Float32Array(cacheSize);
  for (let pos = 0; pos < cacheSize; pos += 1) {
    if (pos < 3) {
      scoreLut[pos] = 0.75;
    } else {
      const s = 1 - (pos - 3) / (cacheSize - 3);
      scoreLut[pos] = Math.pow(Math.max(0, s), 1.5);
    }
  }

  const computeVertScore = (v: number): number => {
    const rem = remaining[v] ?? 0;
    if (rem <= 0) return -1;
    const cpos = cachePos[v] ?? -1;
    const cacheSc = cpos >= 0 ? (scoreLut[cpos] ?? 0) : 0;
    return cacheSc + 2.0 * Math.pow(rem, -0.5);
  };

  for (let v = 0; v < vertexCount; v += 1) vertScore[v] = computeVertScore(v);

  const triScore = new Float32Array(triCount);
  for (let t = 0; t < triCount; t += 1) {
    const a = indices[t * 3] ?? 0;
    const b = indices[t * 3 + 1] ?? 0;
    const c = indices[t * 3 + 2] ?? 0;
    triScore[t] = (vertScore[a] ?? 0) + (vertScore[b] ?? 0) + (vertScore[c] ?? 0);
  }

  const cache = new Int32Array(cacheSize + 3).fill(-1);
  let cacheLen = 0;
  const touchedMark = new Int32Array(vertexCount);
  const touchedBuf = new Int32Array(cacheSize + 6);
  let touchStamp = 0;
  let outCursor = 0;
  let scanCursor = 0;

  for (let emitted = 0; emitted < triCount; emitted += 1) {
    let bestTri = -1;
    let bestScore = -1;

    for (let ci = 0; ci < cacheLen; ci += 1) {
      const v = cache[ci]!;
      const start = offsets[v] ?? 0;
      const end = start + (valence[v] ?? 0);
      for (let p = start; p < end; p += 1) {
        const t = adj[p]!;
        if (triAdded[t]) continue;
        const sc = triScore[t] ?? 0;
        if (sc > bestScore) {
          bestScore = sc;
          bestTri = t;
        }
      }
    }

    if (bestTri === -1) {
      while (scanCursor < triCount && triAdded[scanCursor]) scanCursor += 1;
      if (scanCursor >= triCount) break;
      bestTri = scanCursor;
    }

    triAdded[bestTri] = 1;
    const ta = indices[bestTri * 3] ?? 0;
    const tb = indices[bestTri * 3 + 1] ?? 0;
    const tc = indices[bestTri * 3 + 2] ?? 0;
    out[outCursor++] = ta;
    out[outCursor++] = tb;
    out[outCursor++] = tc;

    touchStamp += 1;
    let touchedLen = 0;
    const triVerts = [ta, tb, tc] as const;
    for (let k = 0; k < 3; k += 1) {
      const v = triVerts[k]!;
      remaining[v] = Math.max(0, (remaining[v] ?? 1) - 1);
      let prevIdx = -1;
      for (let ci = 0; ci < cacheLen; ci += 1) {
        if (cache[ci] === v) {
          prevIdx = ci;
          break;
        }
      }
      const shiftStart = prevIdx !== -1 ? prevIdx : cacheLen;
      for (let ci = shiftStart; ci > 0; ci -= 1) {
        cache[ci] = cache[ci - 1]!;
      }
      cache[0] = v;
      if (prevIdx === -1) cacheLen += 1;
      if (touchedMark[v] !== touchStamp) {
        touchedMark[v] = touchStamp;
        touchedBuf[touchedLen++] = v;
      }
    }

    while (cacheLen > cacheSize) {
      const evicted = cache[--cacheLen]!;
      cachePos[evicted] = -1;
      if (touchedMark[evicted] !== touchStamp) {
        touchedMark[evicted] = touchStamp;
        touchedBuf[touchedLen++] = evicted;
      }
    }
    for (let ci = 0; ci < cacheLen; ci += 1) {
      const cv = cache[ci]!;
      cachePos[cv] = ci;
      if (touchedMark[cv] !== touchStamp) {
        touchedMark[cv] = touchStamp;
        touchedBuf[touchedLen++] = cv;
      }
    }

    for (let ti = 0; ti < touchedLen; ti += 1) {
      const v = touchedBuf[ti]!;
      const nextScore = computeVertScore(v);
      const delta = nextScore - (vertScore[v] ?? 0);
      vertScore[v] = nextScore;
      const start = offsets[v] ?? 0;
      const end = start + (valence[v] ?? 0);
      for (let p = start; p < end; p += 1) {
        const t = adj[p]!;
        if (!triAdded[t]) triScore[t] = (triScore[t] ?? 0) + delta;
      }
    }
  }

  return out;
}

/**
 * Reordena vértices em ordem sequencial de primeira referência pelos índices
 * (equivalente a `meshopt_optimizeVertexFetch`), maximizando localidade de cache de memória.
 */
export function optimizeVertexFetch(mesh: MeshData): MeshData {
  const srcVertCount = Math.floor(mesh.positions.length / 3);
  if (srcVertCount === 0 || mesh.indices.length === 0) return mesh;

  const remap = new Int32Array(srcVertCount).fill(-1);
  const newIndices = new Uint32Array(mesh.indices.length);
  let nextVert = 0;

  for (let i = 0; i < mesh.indices.length; i += 1) {
    const oldV = mesh.indices[i] ?? 0;
    let mapped = remap[oldV] ?? -1;
    if (mapped === -1) {
      mapped = nextVert++;
      remap[oldV] = mapped;
    }
    newIndices[i] = mapped;
  }

  const positions = new Float32Array(nextVert * 3);
  const normals = new Float32Array(nextVert * 3);
  const uvs = new Float32Array(nextVert * 2);

  for (let oldV = 0; oldV < srcVertCount; oldV += 1) {
    const dst = remap[oldV] ?? -1;
    if (dst === -1) continue;
    positions[dst * 3] = mesh.positions[oldV * 3] ?? 0;
    positions[dst * 3 + 1] = mesh.positions[oldV * 3 + 1] ?? 0;
    positions[dst * 3 + 2] = mesh.positions[oldV * 3 + 2] ?? 0;
    normals[dst * 3] = mesh.normals[oldV * 3] ?? 0;
    normals[dst * 3 + 1] = mesh.normals[oldV * 3 + 1] ?? 1;
    normals[dst * 3 + 2] = mesh.normals[oldV * 3 + 2] ?? 0;
    uvs[dst * 2] = mesh.uvs[oldV * 2] ?? 0;
    uvs[dst * 2 + 1] = mesh.uvs[oldV * 2 + 1] ?? 0;
  }

  return { positions, normals, uvs, indices: newIndices };
}

/** Aplica otimização completa de cache de vértices + fetch (meshoptimizer pipeline). */
export function optimizeMeshData(mesh: MeshData): {
  readonly mesh: MeshData;
  readonly stats: MeshOptimizationStats;
} {
  const triCount = Math.floor(mesh.indices.length / 3);
  const vertCount = Math.floor(mesh.positions.length / 3);
  if (triCount <= 2 || vertCount === 0) {
    return {
      mesh,
      stats: { triangleCount: triCount, vertexCount: vertCount, acmrBefore: 0, acmrAfter: 0 },
    };
  }
  const acmrBefore = measureAcmr(mesh.indices);
  const cacheOptIndices = optimizeVertexCache(mesh.indices, vertCount);
  const compact = optimizeVertexFetch({
    positions: mesh.positions,
    normals: mesh.normals,
    uvs: mesh.uvs,
    indices: cacheOptIndices,
  });
  const acmrAfter = measureAcmr(compact.indices);
  return {
    mesh: compact,
    stats: {
      triangleCount: Math.floor(compact.indices.length / 3),
      vertexCount: Math.floor(compact.positions.length / 3),
      acmrBefore,
      acmrAfter,
    },
  };
}

/**
 * Audita e limpa topologia Manifold sobre a malha:
 * - Remove triângulos degenerados;
 * - Agrupa vértices geometricamente idênticos (`eps`) mantendo normais/UVs dos cantos originais;
 * - Conta arestas abertas (`boundaryEdges`), não-manifold (`nonManifoldEdges`) e característica de Euler (`V - E + F`).
 */
export function weldAndVerifyManifold(
  mesh: MeshData,
  eps = 1e-4,
): { readonly mesh: MeshData; readonly report: ManifoldReport } {
  const vertCount = Math.floor(mesh.positions.length / 3);
  const triCount = Math.floor(mesh.indices.length / 3);
  const invEps = 1 / Math.max(1e-7, eps);

  const geoIds = new Map<string, number>();
  const vertToGeo = new Int32Array(vertCount);
  let weldedVertexCount = 0;

  for (let v = 0; v < vertCount; v += 1) {
    const k = posKey(
      mesh.positions[v * 3] ?? 0,
      mesh.positions[v * 3 + 1] ?? 0,
      mesh.positions[v * 3 + 2] ?? 0,
      invEps,
    );
    let gid = geoIds.get(k);
    if (gid === undefined) {
      gid = weldedVertexCount++;
      geoIds.set(k, gid);
    }
    vertToGeo[v] = gid;
  }

  const validIndices: number[] = [];
  let degenerateRemoved = 0;
  const activeGeos = new Set<number>();
  const directedEdges = new Map<string, number>();
  const undirectedEdges = new Map<string, { forward: number; reverse: number }>();

  for (let t = 0; t < triCount; t += 1) {
    const a = mesh.indices[t * 3] ?? 0;
    const b = mesh.indices[t * 3 + 1] ?? 0;
    const c = mesh.indices[t * 3 + 2] ?? 0;
    const ga = vertToGeo[a] ?? 0;
    const gb = vertToGeo[b] ?? 0;
    const gc = vertToGeo[c] ?? 0;
    if (ga === gb || gb === gc || gc === ga) {
      degenerateRemoved += 1;
      continue;
    }
    const { area2 } = triNormal(mesh.positions, a, b, c);
    if (area2 <= 1e-11) {
      degenerateRemoved += 1;
      continue;
    }
    validIndices.push(a, b, c);
    activeGeos.add(ga);
    activeGeos.add(gb);
    activeGeos.add(gc);

    const edges: readonly [number, number][] = [
      [ga, gb],
      [gb, gc],
      [gc, ga],
    ];
    for (const [u, v] of edges) {
      const dKey = `${u}->${v}`;
      directedEdges.set(dKey, (directedEdges.get(dKey) ?? 0) + 1);
      const lo = Math.min(u, v);
      const hi = Math.max(u, v);
      const uKey = `${lo}:${hi}`;
      let rec = undirectedEdges.get(uKey);
      if (!rec) {
        rec = { forward: 0, reverse: 0 };
        undirectedEdges.set(uKey, rec);
      }
      if (u < v) rec.forward += 1;
      else rec.reverse += 1;
    }
  }

  let boundaryEdges = 0;
  let nonManifoldEdges = 0;
  for (const rec of undirectedEdges.values()) {
    const total = rec.forward + rec.reverse;
    if (total === 1) boundaryEdges += 1;
    else if (total > 2 || rec.forward > 1 || rec.reverse > 1) nonManifoldEdges += 1;
  }

  const cleanMesh =
    degenerateRemoved === 0
      ? mesh
      : optimizeVertexFetch({
          positions: mesh.positions,
          normals: mesh.normals,
          uvs: mesh.uvs,
          indices: Uint32Array.from(validIndices),
        });

  const activeVertCount = activeGeos.size;
  const cleanTris = Math.floor(cleanMesh.indices.length / 3);
  const eulerCharacteristic = activeVertCount - undirectedEdges.size + cleanTris;

  return {
    mesh: cleanMesh,
    report: {
      manifold: nonManifoldEdges === 0,
      watertight: nonManifoldEdges === 0 && boundaryEdges === 0 && cleanTris > 0,
      vertexCount: Math.floor(cleanMesh.positions.length / 3),
      weldedVertexCount: activeVertCount,
      triangleCount: cleanTris,
      edgeCount: undirectedEdges.size,
      boundaryEdges,
      nonManifoldEdges,
      degenerateRemoved,
      eulerCharacteristic,
    },
  };
}

/**
 * Subdivisão Loop estilo OpenSubdiv sobre malha triangular com detecção automática de vincos
 * diedros (`creaseAngleDeg`): suaviza cascos e placas orgânicas mantendo bordas chanfradas nítidas.
 */
export function subdivideLoop(mesh: MeshData, options: SubdivisionOptions = {}): MeshData {
  const levels = options.levels ?? 1;
  if (levels <= 0 || mesh.indices.length < 3) return mesh;
  const creaseCos = Math.cos(((options.creaseAngleDeg ?? 42) * Math.PI) / 180);

  let current = weldAndVerifyManifold(mesh).mesh;
  for (let pass = 0; pass < levels; pass += 1) {
    current = subdivideLoopOnce(current, creaseCos);
  }
  return optimizeMeshData(current).mesh;
}

function subdivideLoopOnce(mesh: MeshData, creaseCos: number): MeshData {
  const srcVerts = Math.floor(mesh.positions.length / 3);
  const srcTris = Math.floor(mesh.indices.length / 3);
  if (srcTris === 0 || srcVerts === 0) return mesh;

  // Soldagem geométrica por posição para calcular vizinhança 1-ring sem abrir costuras UV
  const invEps = 1e4;
  const geoMap = new Map<string, number>();
  const vertToGeo = new Int32Array(srcVerts);
  const geoRepVert: number[] = [];
  for (let v = 0; v < srcVerts; v += 1) {
    const k = posKey(
      mesh.positions[v * 3] ?? 0,
      mesh.positions[v * 3 + 1] ?? 0,
      mesh.positions[v * 3 + 2] ?? 0,
      invEps,
    );
    let gid = geoMap.get(k);
    if (gid === undefined) {
      gid = geoRepVert.length;
      geoMap.set(k, gid);
      geoRepVert.push(v);
    }
    vertToGeo[v] = gid;
  }

  const geoCount = geoRepVert.length;
  const faceNormals: Vec3[] = [];
  for (let t = 0; t < srcTris; t += 1) {
    const a = mesh.indices[t * 3] ?? 0;
    const b = mesh.indices[t * 3 + 1] ?? 0;
    const c = mesh.indices[t * 3 + 2] ?? 0;
    faceNormals.push(triNormal(mesh.positions, a, b, c).normal);
  }

  interface EdgeRec {
    readonly ga: number;
    readonly gb: number;
    readonly tris: number[];
    readonly oppGeo: number[];
  }
  const edgeMap = new Map<string, EdgeRec>();
  const geoNeighbors: Set<number>[] = Array.from({ length: geoCount }, () => new Set<number>());

  const edgeKey = (ga: number, gb: number): string => (ga < gb ? `${ga}:${gb}` : `${gb}:${ga}`);

  for (let t = 0; t < srcTris; t += 1) {
    const ia = mesh.indices[t * 3] ?? 0;
    const ib = mesh.indices[t * 3 + 1] ?? 0;
    const ic = mesh.indices[t * 3 + 2] ?? 0;
    const ga = vertToGeo[ia] ?? 0;
    const gb = vertToGeo[ib] ?? 0;
    const gc = vertToGeo[ic] ?? 0;
    const pairs: readonly [number, number, number][] = [
      [ga, gb, gc],
      [gb, gc, ga],
      [gc, ga, gb],
    ];
    for (const [u, v, opp] of pairs) {
      geoNeighbors[u]?.add(v);
      geoNeighbors[v]?.add(u);
      const ek = edgeKey(u, v);
      let rec = edgeMap.get(ek);
      if (!rec) {
        rec = { ga: Math.min(u, v), gb: Math.max(u, v), tris: [], oppGeo: [] };
        edgeMap.set(ek, rec);
      }
      rec.tris.push(t);
      rec.oppGeo.push(opp);
    }
  }

  const isEdgeCrease = (rec: EdgeRec): boolean => {
    if (rec.tris.length !== 2) return true;
    const n0 = faceNormals[rec.tris[0]!]!;
    const n1 = faceNormals[rec.tris[1]!]!;
    const d = n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2];
    return d < creaseCos;
  };

  // Calcula posições geométricas dos vértices pares (even vertices) pelo stencil de Loop
  const creaseAdj: number[][] = Array.from({ length: geoCount }, () => []);
  for (const rec of edgeMap.values()) {
    if (isEdgeCrease(rec)) {
      creaseAdj[rec.ga]?.push(rec.gb);
      creaseAdj[rec.gb]?.push(rec.ga);
    }
  }

  const geoPos = (gid: number): Vec3 => {
    const rv = geoRepVert[gid] ?? 0;
    return [mesh.positions[rv * 3] ?? 0, mesh.positions[rv * 3 + 1] ?? 0, mesh.positions[rv * 3 + 2] ?? 0];
  };

  const evenPos = new Float32Array(geoCount * 3);
  for (let gid = 0; gid < geoCount; gid += 1) {
    const p = geoPos(gid);
    const creases = creaseAdj[gid] ?? [];
    if (creases.length >= 3) {
      // Canto (corner vertex): posição fixa para preservar cantos mecânicos
      evenPos[gid * 3] = p[0];
      evenPos[gid * 3 + 1] = p[1];
      evenPos[gid * 3 + 2] = p[2];
    } else if (creases.length === 2) {
      // Aresta de vinco/borda: 3/4 v + 1/8 (v1 + v2)
      const p1 = geoPos(creases[0]!);
      const p2 = geoPos(creases[1]!);
      evenPos[gid * 3] = 0.75 * p[0] + 0.125 * (p1[0] + p2[0]);
      evenPos[gid * 3 + 1] = 0.75 * p[1] + 0.125 * (p1[1] + p2[1]);
      evenPos[gid * 3 + 2] = 0.75 * p[2] + 0.125 * (p1[2] + p2[2]);
    } else {
      const nbrs = [...(geoNeighbors[gid] ?? [])];
      const n = nbrs.length;
      if (n < 3) {
        evenPos[gid * 3] = p[0];
        evenPos[gid * 3 + 1] = p[1];
        evenPos[gid * 3 + 2] = p[2];
      } else {
        const beta = n === 3 ? 3 / 16 : (5 / 8 - Math.pow(3 / 8 + 0.25 * Math.cos((2 * Math.PI) / n), 2)) / n;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (const nb of nbrs) {
          const np = geoPos(nb);
          sx += np[0];
          sy += np[1];
          sz += np[2];
        }
        const selfW = 1 - n * beta;
        evenPos[gid * 3] = selfW * p[0] + beta * sx;
        evenPos[gid * 3 + 1] = selfW * p[1] + beta * sy;
        evenPos[gid * 3 + 2] = selfW * p[2] + beta * sz;
      }
    }
  }

  // Posição geométrica dos vértices ímpares (odd vertices) por aresta geométrica
  const oddGeoPos = new Map<string, Vec3>();
  for (const [ek, rec] of edgeMap) {
    const p0 = geoPos(rec.ga);
    const p1 = geoPos(rec.gb);
    if (!isEdgeCrease(rec) && rec.oppGeo.length === 2) {
      const o0 = geoPos(rec.oppGeo[0]!);
      const o1 = geoPos(rec.oppGeo[1]!);
      oddGeoPos.set(ek, [
        0.375 * (p0[0] + p1[0]) + 0.125 * (o0[0] + o1[0]),
        0.375 * (p0[1] + p1[1]) + 0.125 * (o0[1] + o1[1]),
        0.375 * (p0[2] + p1[2]) + 0.125 * (o0[2] + o1[2]),
      ]);
    } else {
      oddGeoPos.set(ek, [0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]), 0.5 * (p0[2] + p1[2])]);
    }
  }

  // Emite nova malha preservando UVs e separando cantos de vinco para normais corretas
  const outPos: number[] = [];
  const outUv: number[] = [];
  const outIdx: number[] = [];

  // Reutiliza vértices pares preservando costuras de UV/normal (cada srcVert vira um vértice par)
  for (let v = 0; v < srcVerts; v += 1) {
    const gid = vertToGeo[v] ?? 0;
    outPos.push(evenPos[gid * 3] ?? 0, evenPos[gid * 3 + 1] ?? 0, evenPos[gid * 3 + 2] ?? 0);
    outUv.push(mesh.uvs[v * 2] ?? 0, mesh.uvs[v * 2 + 1] ?? 0);
  }

  const oddCornerCache = new Map<string, number>();
  const getOddVert = (ia: number, ib: number): number => {
    const lo = Math.min(ia, ib);
    const hi = Math.max(ia, ib);
    const vKey = `${lo}:${hi}`;
    const existing = oddCornerCache.get(vKey);
    if (existing !== undefined) return existing;

    const ga = vertToGeo[ia] ?? 0;
    const gb = vertToGeo[ib] ?? 0;
    const p = oddGeoPos.get(edgeKey(ga, gb)) ?? [
      0.5 * ((mesh.positions[ia * 3] ?? 0) + (mesh.positions[ib * 3] ?? 0)),
      0.5 * ((mesh.positions[ia * 3 + 1] ?? 0) + (mesh.positions[ib * 3 + 1] ?? 0)),
      0.5 * ((mesh.positions[ia * 3 + 2] ?? 0) + (mesh.positions[ib * 3 + 2] ?? 0)),
    ];
    const idx = outPos.length / 3;
    outPos.push(p[0], p[1], p[2]);
    outUv.push(
      0.5 * ((mesh.uvs[ia * 2] ?? 0) + (mesh.uvs[ib * 2] ?? 0)),
      0.5 * ((mesh.uvs[ia * 2 + 1] ?? 0) + (mesh.uvs[ib * 2 + 1] ?? 0)),
    );
    oddCornerCache.set(vKey, idx);
    return idx;
  };

  for (let t = 0; t < srcTris; t += 1) {
    const a = mesh.indices[t * 3] ?? 0;
    const b = mesh.indices[t * 3 + 1] ?? 0;
    const c = mesh.indices[t * 3 + 2] ?? 0;
    const ab = getOddVert(a, b);
    const bc = getOddVert(b, c);
    const ca = getOddVert(c, a);
    outIdx.push(a, ab, ca);
    outIdx.push(ab, b, bc);
    outIdx.push(ca, bc, c);
    outIdx.push(ab, bc, ca);
  }

  // Recalcula normais por vértice agrupando suavemente faces não separadas por vinco
  const nextPos = Float32Array.from(outPos);
  const nextUv = Float32Array.from(outUv);
  const nextIndices = Uint32Array.from(outIdx);
  const nextNormals = recomputeCreasedNormals(nextPos, nextIndices, creaseCos);

  return { positions: nextPos, normals: nextNormals, uvs: nextUv, indices: nextIndices };
}

/** Recalcula normais suaves respeitando vincos diedros e bordas geométricas. */
export function recomputeCreasedNormals(
  positions: Float32Array,
  indices: Uint32Array,
  creaseCos = Math.cos((42 * Math.PI) / 180),
): Float32Array {
  const vCount = Math.floor(positions.length / 3);
  const tCount = Math.floor(indices.length / 3);
  const normals = new Float32Array(vCount * 3);
  const accum = new Float32Array(vCount * 3);

  const fNorms: Vec3[] = new Array(tCount);
  const invEps = 1e4;
  const vGeo = new Int32Array(vCount);
  const gMap = new Map<string, number>();
  const geoTris = new Map<number, number[]>();

  for (let v = 0; v < vCount; v += 1) {
    const k = posKey(positions[v * 3] ?? 0, positions[v * 3 + 1] ?? 0, positions[v * 3 + 2] ?? 0, invEps);
    let gid = gMap.get(k);
    if (gid === undefined) {
      gid = gMap.size;
      gMap.set(k, gid);
      geoTris.set(gid, []);
    }
    vGeo[v] = gid;
  }

  for (let t = 0; t < tCount; t += 1) {
    const a = indices[t * 3] ?? 0;
    const b = indices[t * 3 + 1] ?? 0;
    const c = indices[t * 3 + 2] ?? 0;
    const { normal } = triNormal(positions, a, b, c);
    fNorms[t] = normal;
    geoTris.get(vGeo[a] ?? 0)?.push(t);
    geoTris.get(vGeo[b] ?? 0)?.push(t);
    geoTris.get(vGeo[c] ?? 0)?.push(t);
  }

  for (let t = 0; t < tCount; t += 1) {
    const fn = fNorms[t]!;
    for (let k = 0; k < 3; k += 1) {
      const v = indices[t * 3 + k] ?? 0;
      const list = geoTris.get(vGeo[v] ?? 0) ?? [];
      let nx = fn[0];
      let ny = fn[1];
      let nz = fn[2];
      for (const ot of list) {
        if (ot === t) continue;
        const on = fNorms[ot]!;
        if (fn[0] * on[0] + fn[1] * on[1] + fn[2] * on[2] >= creaseCos) {
          nx += on[0];
          ny += on[1];
          nz += on[2];
        }
      }
      accum[v * 3] = (accum[v * 3] ?? 0) + nx;
      accum[v * 3 + 1] = (accum[v * 3 + 1] ?? 0) + ny;
      accum[v * 3 + 2] = (accum[v * 3 + 2] ?? 0) + nz;
    }
  }

  for (let v = 0; v < vCount; v += 1) {
    const x = accum[v * 3] ?? 0;
    const y = accum[v * 3 + 1] ?? 0;
    const z = accum[v * 3 + 2] ?? 0;
    const len = Math.hypot(x, y, z) || 1;
    normals[v * 3] = x / len;
    normals[v * 3 + 1] = y / len;
    normals[v * 3 + 2] = z / len;
  }
  return normals;
}
