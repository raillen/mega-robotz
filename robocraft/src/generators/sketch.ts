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
  return Math.max(0.72, Math.min(1.25, base + fromWeight));
}

/** Lados de um cilindro no LOD do rascunho: 8 vira 6 e depois 4. Nunca menos de 4. */
export function sides(sketch: PartSketch, base: number): number {
  return Math.max(4, base - 2 * sketch.lod);
}
