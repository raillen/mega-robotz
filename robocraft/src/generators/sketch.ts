// Rascunho de peça: uma malha por região de material + pontos nomeados.
// Os geradores desenham aqui na convenção do lado esquerdo; o montador espelha o lado direito.

import { createMeshBuilder, normalize, type MeshBuilder } from '../core/geometry/mesh.ts';
import type { MaterialRegion, NamedPoint, Rarity, Vec3, VisualFamily } from '../model/contract.ts';
import { MOTIFS } from '../model/motifs.ts';

/** Nível de detalhe: 0 = perto da câmera, 2 = longe. */
export type Lod = 0 | 1 | 2;

export interface PartSketch {
  readonly lod: Lod;
  readonly regions: Record<MaterialRegion, MeshBuilder>;
  readonly points: NamedPoint[];
  /** Pontos de onde saem faíscas quando a peça quebra. */
  readonly sparks: string[];
}

export function createSketch(lod: Lod = 0): PartSketch {
  return {
    lod,
    // Formas arredondadas (loft superelíptico vindo do RetroCraft). O emissivo fica chapado: brilho de aresta viva.
    regions: {
      placa: createMeshBuilder({ round: true, lod }),
      junta: createMeshBuilder({ round: true, lod }),
      acento: createMeshBuilder({ round: true, lod, trim: true }),
      emissivo: createMeshBuilder(),
    },
    points: [],
    sparks: [],
  };
}

export function addPoint(sketch: PartSketch, id: string, position: Vec3, direction: Vec3, spark = false): void {
  sketch.points.push({ id, position, direction: normalize(direction) });
  if (spark) sketch.sparks.push(id);
}

/** 0 (comum) a 4 (lendária): quanto detalhe extra a raridade pede. */
export function rarityLevel(rarity: Rarity): number {
  switch (rarity) {
    case 'comum':
      return 0;
    case 'avancada':
      return 1;
    case 'rara':
      return 2;
    case 'epica':
      return 3;
    case 'lendaria':
      return 4;
  }
}

/** Volume base da família visual (tabela de motivos) somado ao peso da peça. */
export function familyBulk(familia: VisualFamily, peso: number): number {
  const base = MOTIFS[familia].bulk;
  const fromWeight = (Math.max(1, Math.min(5, peso)) - 3) * 0.05;
  return Math.max(0.9, Math.min(1.25, base + fromWeight));
}

/** Lados de um cilindro no LOD do rascunho: 8 vira 6 e depois 4. Nunca menos de 4. */
export function sides(sketch: PartSketch, base: number): number {
  return Math.max(4, base - 2 * sketch.lod);
}

/**
 * Raio contra o que já foi desenhado na peça (placa, junta e acento). Devolve o ponto da superfície
 * mais próximo de `from` andando em `dir`, ou undefined se o raio não acha nada.
 * Serve para encostar detalhes (listras, placas, rebites, fechos) na superfície de verdade, que o loft
 * arredonda: a face "nominal" de uma caixa arredondada fica fora da malha nas bordas.
 */
export function probeSurface(sketch: PartSketch, from: Vec3, dir: Vec3, regions: readonly MaterialRegion[] = ['placa', 'junta', 'acento']): Vec3 | undefined {
  const d = normalize(dir);
  let best = Infinity;
  for (const region of regions) {
    const b = sketch.regions[region];
    const p = b.positions;
    const idx = b.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const ia = (idx[t] ?? 0) * 3;
      const ib = (idx[t + 1] ?? 0) * 3;
      const ic = (idx[t + 2] ?? 0) * 3;
      const ax = p[ia] ?? 0, ay = p[ia + 1] ?? 0, az = p[ia + 2] ?? 0;
      const e1x = (p[ib] ?? 0) - ax, e1y = (p[ib + 1] ?? 0) - ay, e1z = (p[ib + 2] ?? 0) - az;
      const e2x = (p[ic] ?? 0) - ax, e2y = (p[ic + 1] ?? 0) - ay, e2z = (p[ic + 2] ?? 0) - az;
      const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-12) continue;
      const f = 1 / det;
      const sx = from[0] - ax, sy = from[1] - ay, sz = from[2] - az;
      const u = f * (sx * hx + sy * hy + sz * hz);
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = f * (d[0] * qx + d[1] * qy + d[2] * qz);
      if (v < 0 || u + v > 1) continue;
      const dist = f * (e2x * qx + e2y * qy + e2z * qz);
      if (dist > 0 && dist < best) best = dist;
    }
  }
  if (!Number.isFinite(best)) return undefined;
  return [from[0] + d[0] * best, from[1] + d[1] * best, from[2] + d[2] * best];
}

/**
 * Centro de um detalhe de espessura `thickness` colado na superfície: o raio sai de `from` (fora da peça)
 * na direção `dir` (para dentro), e o detalhe afunda `sink` da espessura na superfície encontrada.
 * Sem superfície no caminho, cai no `fallback`.
 */
export function attachCenter(sketch: PartSketch, from: Vec3, dir: Vec3, thickness: number, fallback: Vec3, sink = 0.5, regions?: readonly MaterialRegion[]): Vec3 {
  const hit = probeSurface(sketch, from, dir, regions);
  if (!hit) return fallback;
  const d = normalize(dir);
  const back = thickness * sink - thickness / 2;
  return [hit[0] + d[0] * back, hit[1] + d[1] * back, hit[2] + d[2] * back];
}

/** Z da frente da peça em (x, y): raio de +Z para -Z. Sem superfície, devolve `fallback`. */
export function frontZ(sketch: PartSketch, x: number, y: number, fallback: number, regions?: readonly MaterialRegion[]): number {
  return probeSurface(sketch, [x, y, 2], [0, 0, -1], regions)?.[2] ?? fallback;
}

/** Y do topo da peça em (x, z): raio de cima para baixo. Sem superfície, devolve `fallback`. */
export function topY(sketch: PartSketch, x: number, z: number, fallback: number, regions?: readonly MaterialRegion[]): number {
  return probeSurface(sketch, [x, 2, z], [0, -1, 0], regions)?.[1] ?? fallback;
}

/** X da lateral da peça em (y, z), vindo de fora pelo lado `side` (-1 ou 1). */
export function sideX(sketch: PartSketch, side: number, y: number, z: number, fallback: number, regions?: readonly MaterialRegion[]): number {
  return probeSurface(sketch, [side * 2, y, z], [-side, 0, 0], regions)?.[0] ?? fallback;
}
