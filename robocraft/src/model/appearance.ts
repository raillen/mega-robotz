// Aparência do robô: cores, acabamento e proporções. Fica na receita do robô, não na peça:
// a mesma peça (mesmo hash) pode ir para robôs de cores e tamanhos diferentes.
//
// Duas formas de pintar, como nos Medabots:
//   - "por_peca": cada peça mantém a cor de fábrica da sua família. Trocar o braço por um de outra família
//     mostra a peça emprestada na cor dela (o visual de "robô montado com peças de vários").
//   - "unica": o robô inteiro usa a paleta da família da cabeça.
// Nos dois modos dá para trocar cada cor à mão: para o robô inteiro ou só para um encaixe.

import { MOTIFS } from './motifs.ts';
import { MATERIAL_REGIONS, SLOT_IDS, type MaterialRegion, type Palette, type SlotId, type Vec3, type VisualFamily } from './contract.ts';

export const PALETTE_MODES = ['por_peca', 'unica'] as const;
export type PaletteMode = (typeof PALETTE_MODES)[number];

/** Acabamento da tinta. Muda brilho e metalicidade no GLB e no visualizador; a miniatura só muda o brilho. */
export const FINISHES = ['fosco', 'acetinado', 'metalico'] as const;
export type Finish = (typeof FINISHES)[number];

export const PROPORTION_KEYS = ['altura', 'pernas', 'tronco', 'bracos', 'cabeca', 'ombros', 'membros'] as const;
export type ProportionKey = (typeof PROPORTION_KEYS)[number];
export type Proportions = Readonly<Record<ProportionKey, number>>;

/**
 * Faixa de cada proporção. A altura é livre de verdade: com pernas curtas e cabeça grande o robô vira
 * um brinquedo de 3 cabeças; com pernas e tronco longos passa de 8. O corpo é empilhado do chão para cima,
 * então nada flutua nem afunda, qualquer que seja a combinação.
 *   altura  estica o corpo inteiro (pernas, tronco e braços), menos a cabeça
 *   pernas  comprimento das pernas      tronco  comprimento do tronco      bracos  comprimento dos braços
 *   cabeca  tamanho da cabeça           ombros  largura dos ombros         membros grossura de braços e pernas
 */
export const PROPORTION_RANGE: Readonly<Record<ProportionKey, readonly [number, number]>> = {
  altura: [0.6, 1.6],
  pernas: [0.35, 1.6],
  tronco: [0.6, 1.5],
  bracos: [0.5, 1.6],
  cabeca: [0.6, 2.2],
  ombros: [0.75, 1.6],
  membros: [0.6, 1.8],
};

export const DEFAULT_PROPORTIONS: Proportions = { altura: 1, pernas: 1, tronco: 1, bracos: 1, cabeca: 1, ombros: 1, membros: 1 };

export interface Appearance {
  readonly modoCores: PaletteMode;
  /** Cores trocadas à mão para o robô inteiro. */
  readonly cores: Readonly<Partial<Palette>>;
  /** Cores trocadas à mão só para um encaixe. Vencem as do robô inteiro. */
  readonly coresPorEncaixe: Readonly<Partial<Record<SlotId, Readonly<Partial<Palette>>>>>;
  readonly acabamento: Finish;
  readonly proporcoes: Proportions;
}

/** Aparência como vem numa receita: tudo opcional, e uma receita antiga com só parte das proporções continua valendo. */
export type AppearanceInput = Partial<Omit<Appearance, 'proporcoes'>> & { readonly proporcoes?: Readonly<Partial<Proportions>> };

export const DEFAULT_APPEARANCE: Appearance = {
  modoCores: 'por_peca',
  cores: {},
  coresPorEncaixe: {},
  acabamento: 'acetinado',
  proporcoes: DEFAULT_PROPORTIONS,
};

/** Paletas prontas para o painel de cores. Além destas, cada família tem a sua de fábrica. */
export const PRESET_PALETTES: readonly { readonly id: string; readonly nome: string; readonly paleta: Palette }[] = [
  { id: 'heroi', nome: 'Herói', paleta: { placa: '#E9ECEF', acento: '#1F6FEB', junta: '#262B33', emissivo: '#FFD34D' } },
  { id: 'vilao', nome: 'Vilão', paleta: { placa: '#2B2A33', acento: '#E0263B', junta: '#15151A', emissivo: '#FF3B3B' } },
  { id: 'camuflado', nome: 'Camuflado', paleta: { placa: '#6E7B4E', acento: '#3D4530', junta: '#22261C', emissivo: '#FFB23D' } },
  { id: 'ouro', nome: 'Ouro', paleta: { placa: '#D9A93A', acento: '#2A2E35', junta: '#3A2E1A', emissivo: '#7EF0E6' } },
  { id: 'gelo', nome: 'Gelo', paleta: { placa: '#CFE6F5', acento: '#5CA8E0', junta: '#2A3542', emissivo: '#B4F5FF' } },
  { id: 'neon', nome: 'Neon', paleta: { placa: '#1C1F2B', acento: '#FF3DD8', junta: '#0E1016', emissivo: '#3DFFB4' } },
  { id: 'prototipo', nome: 'Protótipo', paleta: { placa: '#E8E6DF', acento: '#FF6A1A', junta: '#2B2F33', emissivo: '#7EF0E6' } },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

export function clampProportion(key: ProportionKey, value: number): number {
  const [min, max] = PROPORTION_RANGE[key];
  if (!Number.isFinite(value)) return 1;
  return Math.min(max, Math.max(min, value));
}

function cleanPalette(input: unknown): Partial<Palette> {
  const out: Partial<Record<MaterialRegion, string>> = {};
  if (typeof input !== 'object' || input === null) return out;
  for (const region of MATERIAL_REGIONS) {
    const value = (input as Record<string, unknown>)[region];
    if (isHexColor(value)) out[region] = value.toUpperCase();
  }
  return out;
}

/** Completa uma aparência parcial (vinda de JSON ou de receita antiga) com os valores padrão, já limpos. */
export function resolveAppearance(input?: AppearanceInput | null): Appearance {
  if (!input) return DEFAULT_APPEARANCE;
  const modoCores = (PALETTE_MODES as readonly string[]).includes(input.modoCores ?? '') ? (input.modoCores as PaletteMode) : DEFAULT_APPEARANCE.modoCores;
  const acabamento = (FINISHES as readonly string[]).includes(input.acabamento ?? '') ? (input.acabamento as Finish) : DEFAULT_APPEARANCE.acabamento;
  const proporcoes = {} as Record<ProportionKey, number>;
  for (const key of PROPORTION_KEYS) {
    const raw = input.proporcoes?.[key];
    proporcoes[key] = typeof raw === 'number' ? clampProportion(key, raw) : 1;
  }
  const coresPorEncaixe: Partial<Record<SlotId, Partial<Palette>>> = {};
  for (const slot of SLOT_IDS) {
    const cleaned = cleanPalette(input.coresPorEncaixe?.[slot]);
    if (Object.keys(cleaned).length > 0) coresPorEncaixe[slot] = cleaned;
  }
  return { modoCores, acabamento, proporcoes, cores: cleanPalette(input.cores), coresPorEncaixe };
}

/** Paleta final de uma peça: fábrica (da família da peça ou da cabeça) + cores do robô + cores do encaixe. */
export function partPalette(appearance: Appearance, slot: SlotId, partFamily: VisualFamily, headFamily: VisualFamily): Palette {
  const base = MOTIFS[appearance.modoCores === 'unica' ? headFamily : partFamily].paleta;
  return { ...base, ...appearance.cores, ...(appearance.coresPorEncaixe[slot] ?? {}) };
}

/** Escala (x, y, z) de uma peça pelas proporções. A peça escala a partir do próprio encaixe. */
export function partScale(slot: SlotId, p: Proportions): Vec3 {
  const h = p.altura;
  switch (slot) {
    case 'cabeca':
      return [p.cabeca, p.cabeca, p.cabeca];
    case 'tronco':
      return [p.ombros, p.tronco * h, 1];
    case 'acessorio':
      return [p.ombros, h, 1];
    case 'bracoDireito':
    case 'bracoEsquerdo':
      return [p.membros, p.bracos * h, p.membros];
    case 'pernaDireita':
    case 'pernaEsquerda':
      return [p.membros, p.pernas * h, p.membros];
  }
}

// Medidas da armação de referência (armação larga, tudo em 100%), usadas para empilhar o corpo.
const HIP_Y = 0.95;
const TORSO_BASE_ABOVE_HIP = 0.03;

/**
 * Posição do encaixe depois das proporções. O corpo é empilhado do chão para cima: as pernas tocam
 * o chão, o tronco nasce no quadril e braços, cabeça e costas sobem com o tronco. Os ombros se afastam
 * com a largura pedida e, se a cabeça crescer, o bastante para a cabeça caber entre eles.
 */
export function scaledSocket(slot: SlotId, socket: Vec3, p: Proportions): Vec3 {
  const h = p.altura;
  const hip = HIP_Y * p.pernas * h;
  const torsoBase = hip + TORSO_BASE_ABOVE_HIP * h;
  const torsoScale = p.tronco * h;
  const reference = HIP_Y + TORSO_BASE_ABOVE_HIP;
  switch (slot) {
    case 'pernaDireita':
    case 'pernaEsquerda':
      return [socket[0], hip, socket[2]];
    case 'tronco':
      return [socket[0], torsoBase, socket[2]];
    case 'bracoDireito':
    case 'bracoEsquerdo': {
      const side = Math.sign(socket[0]);
      const width = Math.abs(socket[0]) * p.ombros;
      // A cabeça tem meia largura de 0,16 m e a ombreira avança 0,1 m para dentro: os dois não se cruzam.
      const minWidth = Math.abs(socket[0]) + 0.16 * Math.max(0, p.cabeca - 1);
      return [side * Math.max(width, minWidth), torsoBase + (socket[1] - reference) * torsoScale, socket[2]];
    }
    case 'cabeca':
    case 'acessorio':
      return [socket[0], torsoBase + (socket[1] - reference) * torsoScale, socket[2]];
  }
}

/** Altura total do robô (do chão ao topo do crânio, sem coroa) e quantas cabeças cabem nela. */
export function robotStature(p: Proportions, sockets: Readonly<Record<SlotId, Vec3>>, headHeight: number): { readonly height: number; readonly heads: number } {
  const neck = scaledSocket('cabeca', sockets.cabeca, p)[1];
  const head = headHeight * p.cabeca;
  const height = neck + head;
  return { height, heads: height / head };
}

/** Brilho e metalicidade de cada acabamento, por região (a junta é sempre um pouco metálica). */
export function finishPbr(finish: Finish, region: MaterialRegion): { readonly metallic: number; readonly roughness: number } {
  if (region === 'emissivo') return { metallic: 0, roughness: 1 };
  const table: Record<Finish, { metallic: number; roughness: number }> = {
    fosco: { metallic: 0.05, roughness: 0.9 },
    acetinado: { metallic: 0.2, roughness: 0.55 },
    metalico: { metallic: 0.75, roughness: 0.3 },
  };
  const base = table[finish];
  return region === 'junta' ? { metallic: Math.max(0.6, base.metallic), roughness: Math.min(0.6, base.roughness) } : base;
}
