// Contrato de dados do RoboCraft. Tudo aqui é headless: sem DOM, sem Three.js, sem relógio, sem Math.random.
// Unidades em metros. Eixo Y para cima, o robô olha para +Z.

export type Vec3 = readonly [number, number, number];

export const GEOMETRY_EPSILON = 1e-6;

/** Os 7 encaixes do esqueleto base (GDD SteelForge, seção 02). */
export const SLOT_IDS = [
  'cabeca',
  'tronco',
  'bracoDireito',
  'bracoEsquerdo',
  'pernaDireita',
  'pernaEsquerda',
  'acessorio',
] as const;
export type SlotId = (typeof SLOT_IDS)[number];

/** Famílias de arma no estilo Medabots, adaptadas ao grid (doc "Robôs modulares", seção de tipos de arma). */
export const WEAPON_CATEGORIES = [
  'lamina',
  'impacto',
  'tiro',
  'rajada',
  'canhao',
  'explosivo',
  'optico',
  'cone',
  'defesa',
  'suporte',
] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

/** Onde a arma monta no chassi. */
export const MOUNT_MODES = ['mao', 'antebraco', 'cabeca', 'ombro'] as const;
export type MountMode = (typeof MOUNT_MODES)[number];

export const RARITIES = ['comum', 'avancada', 'rara', 'epica', 'lendaria'] as const;
export type Rarity = (typeof RARITIES)[number];

/** Regiões de material: placa clara, junta escura, cor de destaque do arquétipo e emissivo. */
export const MATERIAL_REGIONS = ['placa', 'junta', 'acento', 'emissivo'] as const;
export type MaterialRegion = (typeof MATERIAL_REGIONS)[number];

/** Uma cor (#RRGGBB) por região de material. */
export type Palette = Readonly<Record<MaterialRegion, string>>;

/**
 * Famílias visuais: cada uma é um MOTIVO (bicho, mito ou arquétipo) que dá identidade ao robô.
 * A tabela de traços de cada família está em src/model/motifs.ts.
 */
export const VISUAL_FAMILIES = [
  'vespa',
  'couraceiro',
  'besouro',
  'lucano',
  'falcao',
  'lobo',
  'demonio',
  'cavaleiro',
  'hidra',
  'tubarao',
  'escorpiao',
  'aranha',
  'tartaruga',
  'dragao',
  'ninja',
] as const;
export type VisualFamily = (typeof VISUAL_FAMILIES)[number];

export const CHASSIS_IDS = ['larga', 'esguia'] as const;
export type ChassisId = (typeof CHASSIS_IDS)[number];

export interface MeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

export interface Bounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** Ponto nomeado usado por animação, efeitos e projéteis (saída do disparo, ponta da lâmina, etc.). */
export interface NamedPoint {
  readonly id: string;
  readonly position: Vec3;
  /** Direção para onde o ponto "aponta" (disparo, lâmina). Unitária. */
  readonly direction: Vec3;
}

/**
 * Receita de uma peça: é o que fica no inventário e o que o drop copia.
 * Os atributos de batalha não estão aqui: vêm da tabela autoral pelo campo `modelo`.
 */
export interface PartRecipe {
  readonly encaixe: SlotId;
  readonly familia: VisualFamily;
  readonly categoria: WeaponCategory | 'nenhuma';
  readonly montagem: MountMode | 'nenhuma';
  readonly raridade: Rarity;
  readonly modelo: string;
  readonly seed: string;
  readonly versaoGerador: number;
  readonly origem?: string;
}

/** Peça gerada, no espaço local do encaixe (origem no anel de encaixe). */
export interface GeneratedPart {
  readonly recipe: PartRecipe;
  readonly regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>;
  readonly points: readonly NamedPoint[];
  readonly bounds: Bounds;
  readonly triangleCount: number;
  /** Hash FNV-1a da geometria quantizada. Mesma receita e mesma versão = mesmo hash. */
  readonly hash: string;
  /** Pontos de faísca e sub-peças que se soltam no estado "quebrada". */
  readonly damage: {
    readonly sparkPointIds: readonly string[];
    readonly detachRegion: MaterialRegion;
  };
}

export interface Diagnostic {
  readonly severity: 'erro' | 'aviso';
  readonly code: string;
  readonly message: string;
  readonly hint: string;
  readonly path: string;
}
