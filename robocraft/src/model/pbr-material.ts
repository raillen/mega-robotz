// Modelo de materiais PBR avançados: rugosidade, metalicidade, brilho/verniz, relevo normal,
// escala UV, biblioteca de texturas PBR procedurais e troca livre de imagens por canal (Albedo, Normal, Rugosidade, Metalicidade).
// Suporta configuração para o robô inteiro ou por peça individual (e opcionalmente por região de material).

import { MATERIAL_REGIONS, SLOT_IDS, type MaterialRegion, type SlotId } from './contract.ts';
import type { Finish } from './appearance.ts';

export const PBR_MAP_CHANNELS = ['baseColor', 'normal', 'roughness', 'metalness'] as const;
export type PbrMapChannel = (typeof PBR_MAP_CHANNELS)[number];

export const PBR_MAP_CHANNEL_META: Readonly<Record<PbrMapChannel, { readonly label: string; readonly shortLabel: string; readonly hint: string }>> = {
  baseColor: { label: 'Cor / Albedo', shortLabel: 'Albedo', hint: 'Imagem base de cor da superfície (sRGB)' },
  normal: { label: 'Normal Map', shortLabel: 'Normal', hint: 'Mapa de relevo e micro-detalhes em espaço tangente' },
  roughness: { label: 'Rugosidade', shortLabel: 'Rugosidade', hint: 'Mapa em tons de cinza: preto = espelho, branco = fosco' },
  metalness: { label: 'Metalidade', shortLabel: 'Metal', hint: 'Mapa em tons de cinza: preto = plástico, branco = metal' },
};

export const PBR_TEXTURE_PRESETS = [
  'padrao',
  'fibra_carbono',
  'aco_escovado',
  'hex_tatico',
  'metal_martelado',
  'camuflagem',
  'ceramica',
] as const;
export type PbrTexturePresetId = (typeof PBR_TEXTURE_PRESETS)[number];

export const PBR_TEXTURE_PRESET_LABELS: Readonly<Record<PbrTexturePresetId, string>> = {
  padrao: 'Mecha Padrão',
  fibra_carbono: 'Fibra Carbono',
  aco_escovado: 'Aço Escovado',
  hex_tatico: 'Colmeia Hex',
  metal_martelado: 'Metal Martelado',
  camuflagem: 'Camuflagem',
  ceramica: 'Cerâmica Lisa',
};

export const PBR_REGION_SCOPES = ['todas', ...MATERIAL_REGIONS] as const;
export type PbrRegionScope = (typeof PBR_REGION_SCOPES)[number];

export const PBR_REGION_SCOPE_LABELS: Readonly<Record<PbrRegionScope, string>> = {
  todas: 'Todas',
  placa: 'Placa',
  acento: 'Acento',
  junta: 'Junta',
  emissivo: 'Luzes',
};

export type PbrCustomImages = Readonly<Partial<Record<PbrMapChannel, string>>>;

export interface PbrLayerOverride {
  /** Rugosidade da superfície: 0.04 (espelho) a 1.0 (totalmente fosco). */
  readonly rugosidade?: number;
  /** Metalicidade: 0.0 (dielétrico/plástico) a 1.0 (metal puro). */
  readonly metalicidade?: number;
  /** Brilho / Verniz: 0.0 (opaco) a 1.0 (verniz espelhado + reflexos de estúdio intensos). */
  readonly brilho?: number;
  /** Força do mapa de normais (relevo): 0.0 a 2.0. */
  readonly forcaNormal?: number;
  /** Escala / repetição UV das texturas PBR: 0.25 a 4.0. */
  readonly escalaTextura?: number;
  /** Desgaste de pintura, lascas metálicas e arranhões de combate: 0.0 a 1.0. */
  readonly desgaste?: number;
  /** Ferrugem e oxidação superficial: 0.0 a 1.0. */
  readonly ferrugem?: number;
  /** Amassados e marcas de impacto na chapa: 0.0 a 1.0. */
  readonly amassado?: number;
  /** Textura procedural PBR selecionada na biblioteca embutida. */
  readonly texturaPreset?: PbrTexturePresetId;
  /** Imagens PBR personalizadas (Data URL png/jpeg/webp) por canal. */
  readonly imagens?: PbrCustomImages;
}

export type PbrScopedOverrides = Readonly<Partial<Record<PbrRegionScope, PbrLayerOverride>>>;

export interface PbrConfig {
  /** Ajustes aplicados ao robô inteiro (escopo 'todas' ou por região). */
  readonly robo: PbrScopedOverrides;
  /** Ajustes aplicados apenas a uma peça/encaixe específico (vencem os do robô inteiro). */
  readonly porEncaixe: Readonly<Partial<Record<SlotId, PbrScopedOverrides>>>;
}

export type PbrConfigInput = {
  readonly robo?: Readonly<Partial<Record<PbrRegionScope, PbrLayerOverride | null>>>;
  readonly porEncaixe?: Readonly<Partial<Record<SlotId, Readonly<Partial<Record<PbrRegionScope, PbrLayerOverride | null>>> | null>>>;
};

export const DEFAULT_PBR_CONFIG: PbrConfig = {
  robo: {},
  porEncaixe: {},
};

export interface PbrMaterialPreset {
  readonly id: string;
  readonly nome: string;
  readonly dica: string;
  readonly preview: { readonly bg: string; readonly sheen: string };
  readonly patch: PbrLayerOverride;
}

/** Presets prontos de acabamento PBR para aplicação instantânea no robô ou em uma peça. */
export const PBR_MATERIAL_PRESETS: readonly PbrMaterialPreset[] = [
  {
    id: 'cromo',
    nome: 'Cromo Espelho',
    dica: 'Metal 96% · Rug. 8%',
    preview: { bg: 'linear-gradient(135deg, #f8fafc 0%, #94a3b8 46%, #e2e8f0 56%, #475569 100%)', sheen: '#ffffff' },
    patch: { rugosidade: 0.08, metalicidade: 0.96, brilho: 0.95, forcaNormal: 0.45, texturaPreset: 'ceramica' },
  },
  {
    id: 'titanio',
    nome: 'Titânio',
    dica: 'Metal 88% · Escovado',
    preview: { bg: 'linear-gradient(135deg, #cbd5e1 0%, #64748b 52%, #94a3b8 100%)', sheen: '#e2e8f0' },
    patch: { rugosidade: 0.28, metalicidade: 0.88, brilho: 0.55, forcaNormal: 1.1, texturaPreset: 'aco_escovado' },
  },
  {
    id: 'carbono',
    nome: 'Carbono',
    dica: 'Trama · Verniz 78%',
    preview: { bg: 'repeating-linear-gradient(45deg, #1e293b 0 4px, #334155 4px 8px)', sheen: '#94a3b8' },
    patch: { rugosidade: 0.36, metalicidade: 0.22, brilho: 0.78, forcaNormal: 1.25, texturaPreset: 'fibra_carbono' },
  },
  {
    id: 'ceramica',
    nome: 'Cerâmica',
    dica: 'Liso · Verniz 92%',
    preview: { bg: 'linear-gradient(135deg, #ffffff 0%, #e2e8f0 60%, #cbd5e1 100%)', sheen: '#ffffff' },
    patch: { rugosidade: 0.16, metalicidade: 0.04, brilho: 0.92, forcaNormal: 0.35, texturaPreset: 'ceramica' },
  },
  {
    id: 'fosco_tatico',
    nome: 'Fosco Tático',
    dica: 'Colmeia · Rug. 84%',
    preview: { bg: 'linear-gradient(135deg, #475569 0%, #334155 100%)', sheen: '#64748b' },
    patch: { rugosidade: 0.84, metalicidade: 0.08, brilho: 0.06, forcaNormal: 1.15, texturaPreset: 'hex_tatico' },
  },
  {
    id: 'ouro_anodizado',
    nome: 'Anodizado',
    dica: 'Metal 86% · Brilho 88%',
    preview: { bg: 'linear-gradient(135deg, #fde68a 0%, #d97706 50%, #fef08a 100%)', sheen: '#fef9c3' },
    patch: { rugosidade: 0.22, metalicidade: 0.86, brilho: 0.88, forcaNormal: 0.85, texturaPreset: 'metal_martelado' },
  },
  {
    id: 'veterano',
    nome: 'Veterano',
    dica: 'Riscos 68% · Amass. 38%',
    preview: { bg: 'linear-gradient(135deg, #64748b 0%, #334155 48%, #94a3b8 54%, #7c2d12 100%)', sheen: '#cbd5e1' },
    patch: { rugosidade: 0.48, metalicidade: 0.56, brilho: 0.24, forcaNormal: 1.25, desgaste: 0.68, ferrugem: 0.16, amassado: 0.38 },
  },
  {
    id: 'sucata',
    nome: 'Sucata',
    dica: 'Ferrugem 84% · Amass. 62%',
    preview: { bg: 'linear-gradient(135deg, #9a3412 0%, #7c2d12 45%, #b45309 75%, #451a03 100%)', sheen: '#fdba74' },
    patch: { rugosidade: 0.82, metalicidade: 0.28, brilho: 0.08, forcaNormal: 1.45, desgaste: 0.58, ferrugem: 0.84, amassado: 0.62 },
  },
];

export interface PbrWeatheringPreset {
  readonly id: string;
  readonly label: string;
  readonly desgaste: number;
  readonly ferrugem: number;
  readonly amassado: number;
}

export const PBR_WEATHERING_PRESETS: readonly PbrWeatheringPreset[] = [
  { id: 'novo', label: 'Novo', desgaste: 0, ferrugem: 0, amassado: 0 },
  { id: 'combate', label: 'Combate', desgaste: 0.62, ferrugem: 0.12, amassado: 0.34 },
  { id: 'enferrujado', label: 'Enferrujado', desgaste: 0.45, ferrugem: 0.82, amassado: 0.25 },
  { id: 'amassado', label: 'Amassado', desgaste: 0.48, ferrugem: 0.18, amassado: 0.85 },
];

export const PBR_LIMITS = {
  rugosidade: [0.04, 1.0] as const,
  metalicidade: [0.0, 1.0] as const,
  brilho: [0.0, 1.0] as const,
  forcaNormal: [0.0, 2.0] as const,
  escalaTextura: [0.25, 4.0] as const,
  desgaste: [0.0, 1.0] as const,
  ferrugem: [0.0, 1.0] as const,
  amassado: [0.0, 1.0] as const,
};

function clampRange(value: number, range: readonly [number, number]): number {
  return Math.min(range[1], Math.max(range[0], value));
}

const VALID_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_IMAGE_DATA_URL_LENGTH = 1_500_000;

export function isValidPbrImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_IMAGE_DATA_URL_LENGTH && VALID_DATA_IMAGE_RE.test(value);
}

export function cleanPbrLayer(input: unknown): PbrLayerOverride | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const out: {
    rugosidade?: number;
    metalicidade?: number;
    brilho?: number;
    forcaNormal?: number;
    escalaTextura?: number;
    desgaste?: number;
    ferrugem?: number;
    amassado?: number;
    texturaPreset?: PbrTexturePresetId;
    imagens?: Partial<Record<PbrMapChannel, string>>;
  } = {};

  if (typeof raw['rugosidade'] === 'number' && Number.isFinite(raw['rugosidade'])) {
    out.rugosidade = Math.round(clampRange(raw['rugosidade'], PBR_LIMITS.rugosidade) * 100) / 100;
  }
  if (typeof raw['metalicidade'] === 'number' && Number.isFinite(raw['metalicidade'])) {
    out.metalicidade = Math.round(clampRange(raw['metalicidade'], PBR_LIMITS.metalicidade) * 100) / 100;
  }
  if (typeof raw['brilho'] === 'number' && Number.isFinite(raw['brilho'])) {
    out.brilho = Math.round(clampRange(raw['brilho'], PBR_LIMITS.brilho) * 100) / 100;
  }
  if (typeof raw['forcaNormal'] === 'number' && Number.isFinite(raw['forcaNormal'])) {
    out.forcaNormal = Math.round(clampRange(raw['forcaNormal'], PBR_LIMITS.forcaNormal) * 100) / 100;
  }
  if (typeof raw['escalaTextura'] === 'number' && Number.isFinite(raw['escalaTextura'])) {
    out.escalaTextura = Math.round(clampRange(raw['escalaTextura'], PBR_LIMITS.escalaTextura) * 100) / 100;
  }
  if (typeof raw['desgaste'] === 'number' && Number.isFinite(raw['desgaste'])) {
    out.desgaste = Math.round(clampRange(raw['desgaste'], PBR_LIMITS.desgaste) * 100) / 100;
  }
  if (typeof raw['ferrugem'] === 'number' && Number.isFinite(raw['ferrugem'])) {
    out.ferrugem = Math.round(clampRange(raw['ferrugem'], PBR_LIMITS.ferrugem) * 100) / 100;
  }
  if (typeof raw['amassado'] === 'number' && Number.isFinite(raw['amassado'])) {
    out.amassado = Math.round(clampRange(raw['amassado'], PBR_LIMITS.amassado) * 100) / 100;
  }
  if (typeof raw['texturaPreset'] === 'string' && (PBR_TEXTURE_PRESETS as readonly string[]).includes(raw['texturaPreset'])) {
    const preset = raw['texturaPreset'] as PbrTexturePresetId;
    if (preset !== 'padrao') out.texturaPreset = preset;
  }
  if (typeof raw['imagens'] === 'object' && raw['imagens'] !== null && !Array.isArray(raw['imagens'])) {
    const imgsRaw = raw['imagens'] as Record<string, unknown>;
    const cleanedImgs: Partial<Record<PbrMapChannel, string>> = {};
    for (const ch of PBR_MAP_CHANNELS) {
      if (isValidPbrImageDataUrl(imgsRaw[ch])) cleanedImgs[ch] = imgsRaw[ch] as string;
    }
    if (Object.keys(cleanedImgs).length > 0) out.imagens = cleanedImgs;
  }

  return Object.keys(out).length > 0 ? out : null;
}

function cleanScoped(input: unknown): PbrScopedOverrides {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const out: Partial<Record<PbrRegionScope, PbrLayerOverride>> = {};
  for (const scope of PBR_REGION_SCOPES) {
    const cleaned = cleanPbrLayer(raw[scope]);
    if (cleaned) out[scope] = cleaned;
  }
  return out;
}

export function resolvePbrConfig(input?: PbrConfigInput | null): PbrConfig {
  if (!input || typeof input !== 'object') return DEFAULT_PBR_CONFIG;
  const robo = cleanScoped(input.robo);
  const porEncaixe: Partial<Record<SlotId, PbrScopedOverrides>> = {};
  if (input.porEncaixe && typeof input.porEncaixe === 'object') {
    for (const slot of SLOT_IDS) {
      const cleaned = cleanScoped(input.porEncaixe[slot]);
      if (Object.keys(cleaned).length > 0) porEncaixe[slot] = cleaned;
    }
  }
  return { robo, porEncaixe };
}

/** Valores padrão de PBR por acabamento e região (alinhados com recipes.ts). */
export function defaultPbrFor(
  finish: Finish,
  region: MaterialRegion,
): {
  readonly rugosidade: number;
  readonly metalicidade: number;
  readonly brilho: number;
  readonly forcaNormal: number;
  readonly escalaTextura: number;
  readonly desgaste: number;
  readonly ferrugem: number;
  readonly amassado: number;
} {
  if (region === 'emissivo') {
    return { rugosidade: 0.25, metalicidade: 0, brilho: 0.5, forcaNormal: 0, escalaTextura: 1, desgaste: 0, ferrugem: 0, amassado: 0 };
  }
  if (region === 'junta') {
    const rough: Record<Finish, number> = { fosco: 0.46, acetinado: 0.34, metalico: 0.24 };
    return { rugosidade: rough[finish], metalicidade: 0.92, brilho: finish === 'metalico' ? 0.5 : 0.25, forcaNormal: 0.85, escalaTextura: 1, desgaste: 0, ferrugem: 0, amassado: 0 };
  }
  if (region === 'acento') {
    const rough: Record<Finish, number> = { fosco: 0.78, acetinado: 0.5, metalico: 0.34 };
    return { rugosidade: rough[finish], metalicidade: finish === 'metalico' ? 0.36 : 0.06, brilho: finish === 'metalico' ? 0.35 : 0.12, forcaNormal: 0.85, escalaTextura: 1, desgaste: 0, ferrugem: 0, amassado: 0 };
  }
  // placa
  const table: Record<Finish, { rugosidade: number; metalicidade: number; brilho: number }> = {
    fosco: { rugosidade: 0.76, metalicidade: 0.03, brilho: 0 },
    acetinado: { rugosidade: 0.38, metalicidade: 0.12, brilho: 0.42 },
    metalico: { rugosidade: 0.24, metalicidade: 0.62, brilho: 0.92 },
  };
  const p = table[finish];
  return { ...p, forcaNormal: 0.85, escalaTextura: 1, desgaste: 0, ferrugem: 0, amassado: 0 };
}

export interface EffectivePbr {
  readonly rugosidade: number;
  readonly metalicidade: number;
  readonly brilho: number;
  readonly forcaNormal: number;
  readonly escalaTextura: number;
  readonly desgaste: number;
  readonly ferrugem: number;
  readonly amassado: number;
  readonly texturaPreset: PbrTexturePresetId;
  readonly imagens: PbrCustomImages;
  /** Verdadeiro quando o usuário definiu um override explícito de rugosidade (além do acabamento base). */
  readonly customRugosidade: boolean;
  /** Verdadeiro quando o usuário definiu um override explícito de metalicidade. */
  readonly customMetalicidade: boolean;
  /** Verdadeiro quando o usuário definiu um override explícito de brilho/verniz. */
  readonly customBrilho: boolean;
  /** Verdadeiro quando existe desgaste, ferrugem ou amassado ativo (> 0). */
  readonly hasWeathering: boolean;
  /** Verdadeiro quando existe qualquer ajuste PBR personalizado ativo neste slot/região. */
  readonly isCustomized: boolean;
  /** Chave estável para cache de materiais no Three.js e no exportador GLB. */
  readonly cacheKey: string;
}

function hashShort(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Resolve o material PBR efetivo para um encaixe + região, mesclando em cascata:
 * padrão(acabamento, região) -> robô.todas -> robô[região] -> peça.todas -> peça[região].
 */
export function resolveEffectivePbr(
  pbr: PbrConfig,
  finish: Finish,
  region: MaterialRegion,
  slot?: SlotId,
): EffectivePbr {
  const base = defaultPbrFor(finish, region);
  const layers: (PbrLayerOverride | undefined)[] = [
    pbr.robo.todas,
    pbr.robo[region],
    slot ? pbr.porEncaixe[slot]?.todas : undefined,
    slot ? pbr.porEncaixe[slot]?.[region] : undefined,
  ];

  let rugosidade = base.rugosidade;
  let metalicidade = base.metalicidade;
  let brilho = base.brilho;
  let forcaNormal = base.forcaNormal;
  let escalaTextura = base.escalaTextura;
  let desgaste = base.desgaste;
  let ferrugem = base.ferrugem;
  let amassado = base.amassado;
  let texturaPreset: PbrTexturePresetId = 'padrao';
  const imagens: Partial<Record<PbrMapChannel, string>> = {};

  let customRugosidade = false;
  let customMetalicidade = false;
  let customBrilho = false;
  let customNormal = false;
  let customScale = false;

  for (const layer of layers) {
    if (!layer) continue;
    // Para a região 'emissivo', o escopo genérico 'todas' altera apenas brilho e escala/imagens se explícito na região 'emissivo',
    // preservando o brilho das luzes sem transformar olhos/núcleo em metal opaco!
    const isSpecificRegion = layer === pbr.robo[region] || (slot !== undefined && layer === pbr.porEncaixe[slot]?.[region]);
    const allowSurface = region !== 'emissivo' || isSpecificRegion;

    if (allowSurface && layer.rugosidade !== undefined) {
      rugosidade = layer.rugosidade;
      customRugosidade = true;
    }
    if (allowSurface && layer.metalicidade !== undefined) {
      metalicidade = layer.metalicidade;
      customMetalicidade = true;
    }
    if (layer.brilho !== undefined) {
      brilho = layer.brilho;
      customBrilho = true;
    }
    if (allowSurface && layer.forcaNormal !== undefined) {
      forcaNormal = layer.forcaNormal;
      customNormal = true;
    }
    if (allowSurface && layer.escalaTextura !== undefined) {
      escalaTextura = layer.escalaTextura;
      customScale = true;
    }
    if (allowSurface && region !== 'emissivo' && layer.desgaste !== undefined) {
      desgaste = layer.desgaste;
    }
    if (allowSurface && region !== 'emissivo' && layer.ferrugem !== undefined) {
      ferrugem = layer.ferrugem;
    }
    if (allowSurface && region !== 'emissivo' && layer.amassado !== undefined) {
      amassado = layer.amassado;
    }
    if (allowSurface && layer.texturaPreset !== undefined) {
      texturaPreset = layer.texturaPreset;
    }
    if (allowSurface && layer.imagens) {
      for (const ch of PBR_MAP_CHANNELS) {
        const img = layer.imagens[ch];
        if (img) imagens[ch] = img;
      }
    }
  }

  const hasWeathering = desgaste > 0.004 || ferrugem > 0.004 || amassado > 0.004;
  const imgEntries = PBR_MAP_CHANNELS.map((ch) => (imagens[ch] ? `${ch}:${hashShort(imagens[ch]!)}` : '')).filter(Boolean);
  const isCustomized =
    customRugosidade ||
    customMetalicidade ||
    customBrilho ||
    customNormal ||
    customScale ||
    hasWeathering ||
    texturaPreset !== 'padrao' ||
    imgEntries.length > 0;

  const cacheKey = isCustomized
    ? [
        texturaPreset,
        customRugosidade ? `r${Math.round(rugosidade * 100)}` : 'rd',
        customMetalicidade ? `m${Math.round(metalicidade * 100)}` : 'md',
        customBrilho ? `b${Math.round(brilho * 100)}` : 'bd',
        `n${Math.round(forcaNormal * 100)}`,
        `s${Math.round(escalaTextura * 100)}`,
        ...(hasWeathering ? [`w${Math.round(desgaste * 100)}-${Math.round(ferrugem * 100)}-${Math.round(amassado * 100)}`] : []),
        ...imgEntries,
      ].join('_')
    : 'default';

  return {
    rugosidade,
    metalicidade,
    brilho,
    forcaNormal,
    escalaTextura,
    desgaste,
    ferrugem,
    amassado,
    texturaPreset,
    imagens,
    customRugosidade,
    customMetalicidade,
    customBrilho,
    hasWeathering,
    isCustomized,
    cacheKey,
  };
}

/** Verifica se um slot tem qualquer override PBR customizado (para badge visual nos chips). */
export function slotHasCustomPbr(pbr: PbrConfig, slot: SlotId): boolean {
  const scoped = pbr.porEncaixe[slot];
  return scoped !== undefined && Object.keys(scoped).length > 0;
}

/** Verifica se o robô inteiro tem qualquer ajuste PBR customizado. */
export function hasAnyCustomPbr(pbr: PbrConfig): boolean {
  return Object.keys(pbr.robo).length > 0 || Object.keys(pbr.porEncaixe).length > 0;
}
