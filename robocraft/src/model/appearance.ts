// Aparência do robô: cores, acabamento e proporções. Fica na receita do robô, não na peça:
// a mesma peça (mesmo hash) pode ir para robôs de cores e tamanhos diferentes.
//
// Duas formas de pintar, como nos Medabots:
//   - "por_peca": cada peça mantém a cor de fábrica da sua família. Trocar o braço por um de outra família
//     mostra a peça emprestada na cor dela (o visual de "robô montado com peças de vários").
//   - "unica": o robô inteiro usa a paleta da família da cabeça.
// Nos dois modos dá para trocar cada cor à mão: para o robô inteiro ou só para um encaixe.

import {
  DECAL_IDS,
  PAINT_PATTERNS,
  sanitizeChestNumber,
  type DecalId,
  type PaintPattern,
} from '../core/materials/atlas.ts';
import { MOTIFS } from './motifs.ts';
import { MATERIAL_REGIONS, SLOT_IDS, type MaterialRegion, type Palette, type SlotId, type Vec3, type VisualFamily } from './contract.ts';
import { DEFAULT_CUSTOMIZATION, resolveCustomization, type RobotCustomization, type RobotCustomizationInput } from './customization.ts';
import { DEFAULT_PBR_CONFIG, resolvePbrConfig, type PbrConfig, type PbrConfigInput } from './pbr-material.ts';
import { DEFAULT_VFX_CONFIG, resolveVfxConfig, type VfxConfig, type VfxConfigInput } from './vfx.ts';

export const PALETTE_MODES = ['por_peca', 'unica'] as const;
export type PaletteMode = (typeof PALETTE_MODES)[number];

/** Acabamento da tinta. Muda brilho e metalicidade no GLB e no visualizador; a miniatura só muda o brilho. */
export const FINISHES = ['fosco', 'acetinado', 'metalico'] as const;
export type Finish = (typeof FINISHES)[number];

export const SIGNATURE_ARM_SIDES = ['direito', 'esquerdo'] as const;
export type SignatureArmSide = (typeof SIGNATURE_ARM_SIDES)[number];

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
  /** Padrão de pintura da armadura (sólido, listras, camuflagem, meio a meio). */
  readonly padraoPintura: PaintPattern;
  /** Decalque exibido no peito do robô. */
  readonly decalque: DecalId;
  /** Número de unidade (0–2 caracteres, ex.: "01", "77") exibido no peito. */
  readonly numeroPeito: string;
  /** Braço dominante para a arma de assinatura da família. */
  readonly ladoArmaAssinatura: SignatureArmSide;
  /** Encaixes em estado quebrado (sem detalhes de acento e soltando faíscas contínuas). */
  readonly pecasQuebradas: readonly SlotId[];
  readonly proporcoes: Proportions;
  /** Personalização profunda: plano corporal, largura/ombros independentes, cabeça, cauda pélvica, armas-braço e pés animais. */
  readonly personalizacao: RobotCustomization;
  /** Controles avançados PBR: rugosidade, metalicidade, brilho/verniz, texturas procedurais e imagens customizadas por peça ou robô inteiro. */
  readonly pbr: PbrConfig;
  /** Efeitos visuais de partículas customizáveis para jatos, armas e passos no visualizador 3D. */
  readonly vfx: VfxConfig;
}

/** Aparência como vem numa receita: tudo opcional, e uma receita antiga com só parte das proporções continua valendo. */
export type AppearanceInput = Partial<Omit<Appearance, 'proporcoes' | 'personalizacao' | 'pbr' | 'vfx'>> & {
  readonly proporcoes?: Readonly<Partial<Proportions>>;
  readonly personalizacao?: RobotCustomizationInput;
  readonly pbr?: PbrConfigInput;
  readonly vfx?: VfxConfigInput;
};

export const DEFAULT_APPEARANCE: Appearance = {
  modoCores: 'por_peca',
  cores: {},
  coresPorEncaixe: {},
  acabamento: 'acetinado',
  padraoPintura: 'solido',
  decalque: 'nenhum',
  numeroPeito: '',
  ladoArmaAssinatura: 'direito',
  pecasQuebradas: [],
  proporcoes: DEFAULT_PROPORTIONS,
  personalizacao: DEFAULT_CUSTOMIZATION,
  pbr: DEFAULT_PBR_CONFIG,
  vfx: DEFAULT_VFX_CONFIG,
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
  const padraoPintura = (PAINT_PATTERNS as readonly string[]).includes(input.padraoPintura ?? '')
    ? (input.padraoPintura as PaintPattern)
    : DEFAULT_APPEARANCE.padraoPintura;
  const decalque = (DECAL_IDS as readonly string[]).includes(input.decalque ?? '')
    ? (input.decalque as DecalId)
    : DEFAULT_APPEARANCE.decalque;
  const numeroPeito = sanitizeChestNumber(input.numeroPeito ?? '');
  const ladoArmaAssinatura = (SIGNATURE_ARM_SIDES as readonly string[]).includes(input.ladoArmaAssinatura ?? '')
    ? (input.ladoArmaAssinatura as SignatureArmSide)
    : DEFAULT_APPEARANCE.ladoArmaAssinatura;
  const rawBroken = Array.isArray(input.pecasQuebradas) ? input.pecasQuebradas : [];
  const brokenSet = new Set<SlotId>();
  for (const s of rawBroken) {
    if ((SLOT_IDS as readonly string[]).includes(s)) brokenSet.add(s as SlotId);
  }
  const pecasQuebradas = SLOT_IDS.filter((s) => brokenSet.has(s));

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
  const personalizacao = resolveCustomization(input.personalizacao);
  const pbr = resolvePbrConfig(input.pbr);
  const vfx = resolveVfxConfig(input.vfx);
  return {
    modoCores,
    acabamento,
    padraoPintura,
    decalque,
    numeroPeito,
    ladoArmaAssinatura,
    pecasQuebradas,
    proporcoes,
    cores: cleanPalette(input.cores),
    coresPorEncaixe,
    personalizacao,
    pbr,
    vfx,
  };
}

/** Paleta final de uma peça: fábrica (da família da peça ou da cabeça) + cores do robô + cores do encaixe. */
export function partPalette(appearance: Appearance, slot: SlotId, partFamily: VisualFamily, headFamily: VisualFamily): Palette {
  const base = MOTIFS[appearance.modoCores === 'unica' ? headFamily : partFamily].paleta;
  return { ...base, ...appearance.cores, ...(appearance.coresPorEncaixe[slot] ?? {}) };
}

/** Fator sutil de volume lateral/profundidade do tronco conforme o nível de blindagem equipada. */
export function armorBulkFactor(tier: RobotCustomization['tronco']['blindagem']): number {
  switch (tier) {
    case 'leve':
      return 0.95;
    case 'reforcada':
      return 1.06;
    case 'pesada':
      return 1.12;
    case 'padrao':
    default:
      return 1.0;
  }
}

/** Escala (x, y, z) de uma peça pelas proporções e personalização fina. */
export function partScale(slot: SlotId, p: Proportions, custom: RobotCustomization = DEFAULT_CUSTOMIZATION): Vec3 {
  const h = p.altura;
  const armorBulk = armorBulkFactor(custom.tronco.blindagem);
  switch (slot) {
    case 'cabeca':
      return [p.cabeca * custom.cabeca.escalaX, p.cabeca * custom.cabeca.escalaY, p.cabeca * custom.cabeca.escalaZ];
    case 'tronco':
      return [p.ombros * custom.tronco.largura * armorBulk, p.tronco * h, custom.tronco.profundidade * armorBulk];
    case 'acessorio':
      return [p.ombros * custom.tronco.largura * armorBulk, h, custom.tronco.profundidade * armorBulk];
    case 'bracoDireito': {
      const a = custom.bracoDireito;
      return [p.membros * a.grossura, p.bracos * h * a.comprimento, p.membros * a.grossura];
    }
    case 'bracoEsquerdo': {
      const a = custom.bracoEsquerdo;
      return [p.membros * a.grossura, p.bracos * h * a.comprimento, p.membros * a.grossura];
    }
    case 'pernaDireita':
    case 'pernaEsquerda':
      return [p.membros, p.pernas * h, p.membros];
  }
}

// Medidas da armação de referência (armação larga, tudo em 100%), usadas para empilhar o corpo.
const HIP_Y = 0.95;
const TORSO_BASE_ABOVE_HIP = 0.03;

/**
 * Posição do encaixe depois das proporções e personalização do tronco.
 * Permite estreitar o tronco (`largura`) e diminuir a abertura entre braços e tronco (`aberturaOmbros`)
 * independentemente, sem travar em largura mínima artificial quando o usuário quer braços colados.
 */
export function scaledSocket(slot: SlotId, socket: Vec3, p: Proportions, custom: RobotCustomization = DEFAULT_CUSTOMIZATION): Vec3 {
  const h = p.altura;
  const hip = HIP_Y * p.pernas * h;
  const torsoBase = hip + TORSO_BASE_ABOVE_HIP * h;
  const torsoScale = p.tronco * h;
  const reference = HIP_Y + TORSO_BASE_ABOVE_HIP;
  const t = custom.tronco;
  switch (slot) {
    case 'pernaDireita':
    case 'pernaEsquerda':
      return [socket[0] * t.aberturaQuadris, hip, socket[2]];
    case 'tronco':
      return [socket[0], torsoBase, socket[2]];
    case 'bracoDireito':
    case 'bracoEsquerdo': {
      const side = Math.sign(socket[0]);
      const baseAbs = Math.abs(socket[0]);
      // Largura do tronco (0.7 da distância base) + abertura explícita dos ombros (0.3 da distância base),
      // permitindo colar o braço no tronco estreito!
      const isCustomNarrow = t.largura < 0.99 || t.aberturaOmbros < 0.99;
      const coupled = baseAbs * (0.68 * p.ombros * t.largura + 0.32 * t.aberturaOmbros);
      const wideFactor = baseAbs * p.ombros * t.largura * t.aberturaOmbros;
      const width = isCustomNarrow ? Math.max(0.095, coupled) : Math.max(coupled, wideFactor * 0.95);
      // Só expande para a cabeça gigante quando o usuário NÃO estreitou explicitamente tronco/ombros.
      const minWidth = isCustomNarrow ? 0.095 : baseAbs + 0.16 * Math.max(0, p.cabeca * custom.cabeca.escalaX - 1);
      return [
        side * Math.max(width, minWidth),
        torsoBase + (socket[1] - reference) * torsoScale + t.alturaOmbros,
        socket[2],
      ];
    }
    case 'cabeca':
      return [socket[0], torsoBase + (socket[1] - reference) * torsoScale, socket[2]];
    case 'acessorio':
      return [socket[0], torsoBase + (socket[1] - reference) * torsoScale, socket[2] * t.profundidade];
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
