// Configuração headless de efeitos visuais de partículas (VFX) para jatos, armas e passos.
// 100% pura e determinística (sem DOM nem Three.js); salva na receita do robô e compatível com receitas antigas.

export const VFX_STYLES = ['padrao', 'plasma', 'fogo', 'eletrico', 'gelo', 'toxina', 'dourado'] as const;
export type VfxStyle = (typeof VFX_STYLES)[number];

export const VFX_CHANNELS = ['jatos', 'armas', 'passos'] as const;
export type VfxChannelId = (typeof VFX_CHANNELS)[number];

export interface VfxChannelConfig {
  readonly estilo: VfxStyle;
  /** Multiplicador de intensidade/emissão (0.5x a 2.0x; padrão 1.0x — partículas sempre ativas). */
  readonly intensidade: number;
  /** Cor customizada opcional (#RRGGBB). Quando definida, sobrescreve a cor primária do estilo. */
  readonly cor?: string;
}

export interface VfxConfig {
  readonly jatos: VfxChannelConfig;
  readonly armas: VfxChannelConfig;
  readonly passos: VfxChannelConfig;
}

export type VfxConfigInput = {
  readonly jatos?: Partial<VfxChannelConfig>;
  readonly armas?: Partial<VfxChannelConfig>;
  readonly passos?: Partial<VfxChannelConfig>;
};

export const VFX_INTENSITY_RANGE: readonly [number, number] = [0.5, 2.0];

export const DEFAULT_VFX_CHANNEL: VfxChannelConfig = {
  estilo: 'padrao',
  intensidade: 1,
};

export const DEFAULT_VFX_CONFIG: VfxConfig = {
  jatos: DEFAULT_VFX_CHANNEL,
  armas: DEFAULT_VFX_CHANNEL,
  passos: DEFAULT_VFX_CHANNEL,
};

export const VFX_STYLE_META: Readonly<
  Record<
    VfxStyle,
    {
      readonly label: string;
      readonly primaryHex: string;
      readonly secondaryHex: string;
    }
  >
> = {
  padrao: { label: 'Padrão', primaryHex: '#38BDF8', secondaryHex: '#FF8A3D' },
  plasma: { label: 'Plasma', primaryHex: '#38BDF8', secondaryHex: '#A855F7' },
  fogo: { label: 'Fogo', primaryHex: '#FF6B1A', secondaryHex: '#FFD23F' },
  eletrico: { label: 'Elétrico', primaryHex: '#60EFFF', secondaryHex: '#3B82F6' },
  gelo: { label: 'Gelo', primaryHex: '#A5F3FC', secondaryHex: '#38BDF8' },
  toxina: { label: 'Toxina', primaryHex: '#4ADE80', secondaryHex: '#A3E635' },
  dourado: { label: 'Dourado', primaryHex: '#FBBF24', secondaryHex: '#FFF3B0' },
};

export const VFX_CHANNEL_LABELS: Readonly<Record<VfxChannelId, { readonly label: string; readonly hint: string }>> = {
  jatos: { label: 'Jatos & Propulsão', hint: 'Foguetes, asas a jato, hover e rastros contínuos' },
  armas: { label: 'Armas & Disparos', hint: 'Clarões, projéteis, chamas em cone e pulsos de suporte' },
  passos: { label: 'Passos & Impacto', hint: 'Poeira, faíscas e ondas de impacto ao caminhar ou aterrissar' },
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function clampVfxIntensity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(VFX_INTENSITY_RANGE[1], Math.max(VFX_INTENSITY_RANGE[0], value));
  return Math.round(clamped * 100) / 100;
}

function cleanChannel(input?: Partial<VfxChannelConfig> | null): VfxChannelConfig {
  if (!input || typeof input !== 'object') return DEFAULT_VFX_CHANNEL;
  const estilo = (VFX_STYLES as readonly string[]).includes(input.estilo ?? '')
    ? (input.estilo as VfxStyle)
    : 'padrao';
  const intensidade = typeof input.intensidade === 'number' ? clampVfxIntensity(input.intensidade) : 1;
  const cor = typeof input.cor === 'string' && HEX_COLOR_RE.test(input.cor) ? input.cor.toUpperCase() : undefined;
  return cor ? { estilo, intensidade, cor } : { estilo, intensidade };
}

export function resolveVfxConfig(input?: VfxConfigInput | null): VfxConfig {
  if (!input || typeof input !== 'object') return DEFAULT_VFX_CONFIG;
  return {
    jatos: cleanChannel(input.jatos),
    armas: cleanChannel(input.armas),
    passos: cleanChannel(input.passos),
  };
}

export function hexToRgbUnit(hex: string): readonly [number, number, number] {
  const clean = HEX_COLOR_RE.test(hex) ? hex.slice(1) : '38BDF8';
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function lightenHex(hex: string, mix = 0.35): string {
  const [r, g, b] = hexToRgbUnit(hex);
  const toByte = (v: number): string =>
    Math.round(Math.min(1, Math.max(0, v + (1 - v) * mix)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export interface ResolvedVfxPalette {
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly primaryRgb: readonly [number, number, number];
  readonly secondaryRgb: readonly [number, number, number];
  readonly intensity: number;
}

/** Resolve cores primária/secundária e intensidade efetiva para um canal de VFX. */
export function resolveVfxColors(
  channel: VfxChannelConfig,
  robotEmissiveHex: string,
  robotAccentHex: string,
): ResolvedVfxPalette {
  const safeEmissive = HEX_COLOR_RE.test(robotEmissiveHex) ? robotEmissiveHex.toUpperCase() : '#38BDF8';
  const safeAccent = HEX_COLOR_RE.test(robotAccentHex) ? robotAccentHex.toUpperCase() : '#FF6A1A';

  let primaryHex: string;
  let secondaryHex: string;
  if (channel.estilo === 'padrao') {
    primaryHex = safeEmissive;
    secondaryHex = safeAccent;
  } else {
    const meta = VFX_STYLE_META[channel.estilo];
    primaryHex = meta.primaryHex;
    secondaryHex = meta.secondaryHex;
  }

  if (channel.cor && HEX_COLOR_RE.test(channel.cor)) {
    primaryHex = channel.cor.toUpperCase();
    secondaryHex = lightenHex(primaryHex, 0.38);
  }

  return {
    primaryHex,
    secondaryHex,
    primaryRgb: hexToRgbUnit(primaryHex),
    secondaryRgb: hexToRgbUnit(secondaryHex),
    intensity: clampVfxIntensity(channel.intensidade),
  };
}
