// Atlas de textura procedural (RetroCraft Fase 3 + Personalização item 13):
// gera padrões de pintura (sólido, listras, camuflagem, meio a meio), costuras de painel,
// parafusos/rebites, decalques de peito e números de unidade ("01"–"99") 100% na CPU, sem DOM.

import { encodePngRgba } from '../encoding/png.ts';
import { fbm, gauss, hash2, smoothstep } from './noise.ts';

export const PAINT_PATTERNS = ['solido', 'listras', 'camuflagem', 'meio_a_meio'] as const;
export type PaintPattern = (typeof PAINT_PATTERNS)[number];

export const PAINT_PATTERN_LABELS: Readonly<Record<PaintPattern, string>> = {
  solido: 'Sólido',
  listras: 'Listras',
  camuflagem: 'Camuflagem',
  meio_a_meio: 'Meio a meio',
};

export const DECAL_IDS = ['nenhum', 'estrela', 'raio', 'caveira', 'escudo', 'asas', 'alvo'] as const;
export type DecalId = (typeof DECAL_IDS)[number];

export const DECAL_LABELS: Readonly<Record<DecalId, string>> = {
  nenhum: 'Nenhum',
  estrela: 'Estrela',
  raio: 'Raio',
  caveira: 'Caveira',
  escudo: 'Escudo',
  asas: 'Asas',
  alvo: 'Alvo',
};

export type RgbTriple = readonly [number, number, number];

function parseHexRgb(hex: string): RgbTriple {
  const clean = hex.replace('#', '');
  const value = Number.parseInt(clean, 16);
  if (clean.length !== 6 || !Number.isFinite(value)) return [0.7, 0.72, 0.76];
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function byte(v: number): number {
  return Math.round(clamp01(v) * 255);
}

/** Limpa o número do peito para 0–2 caracteres alfanuméricos maiúsculos (ex.: "01", "77", "X9"). */
export function sanitizeChestNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .slice(0, 2);
}

/**
 * Calcula a cor de pintura de acordo com o padrão escolhido (sólido, listras, camuflagem, meio a meio).
 * Periodicidade perfeita em [0, 1) para ladrilhar sem costura tanto no PBR ao vivo quanto no GLB.
 */
export function samplePaintPattern(
  pattern: PaintPattern,
  u: number,
  v: number,
  primary: RgbTriple,
  secondary: RgbTriple,
  seed = 1,
): RgbTriple {
  if (pattern === 'solido') return primary;

  if (pattern === 'listras') {
    // Listras esportivas diagonais mecha (banda central + filete fino paralelo).
    const diag = (((u + v) % 1) + 1) % 1;
    const bandMain = Math.abs(diag - 0.5) < 0.125 ? 1 : 0;
    const bandPin = Math.abs(diag - 0.31) < 0.025 || Math.abs(diag - 0.69) < 0.025 ? 0.85 : 0;
    const t = Math.max(bandMain, bandPin);
    return [
      primary[0] + (secondary[0] - primary[0]) * t,
      primary[1] + (secondary[1] - primary[1]) * t,
      primary[2] + (secondary[2] - primary[2]) * t,
    ];
  }

  if (pattern === 'camuflagem') {
    // Camuflagem tática em 3 tons sem costura (base, tom médio do acento e sombra profunda).
    const n1 = fbm(u, v, 4, seed + 211, 3);
    const n2 = fbm(u, v, 8, seed + 257, 2);
    const vField = n1 * 0.72 + n2 * 0.28;
    const dark: RgbTriple = [primary[0] * 0.44 + secondary[0] * 0.16, primary[1] * 0.44 + secondary[1] * 0.16, primary[2] * 0.44 + secondary[2] * 0.16];
    const mid: RgbTriple = [primary[0] * 0.42 + secondary[0] * 0.58, primary[1] * 0.42 + secondary[1] * 0.58, primary[2] * 0.42 + secondary[2] * 0.58];
    if (vField < 0.4) return dark;
    if (vField > 0.6) return mid;
    return primary;
  }

  // meio_a_meio: divisão diagonal limpa com filete metálico fino no meio.
  const split = smoothstep(0.485, 0.515, u);
  return [
    primary[0] + (secondary[0] - primary[0]) * split,
    primary[1] + (secondary[1] - primary[1]) * split,
    primary[2] + (secondary[2] - primary[2]) * split,
  ];
}

// Fonte vetorial pixel 5×7 minimalista para números e letras no peito (0-9 e A-Z mais comuns).
const GLYPH_5X7: Readonly<Record<string, readonly string[]>> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

/** Avalia a máscara [0, 1] de um decalque centrado em (nx, ny) ∈ [-1, 1]². */
function sampleDecalMask(decal: DecalId, nx: number, ny: number): number {
  const r = Math.hypot(nx, ny);
  switch (decal) {
    case 'nenhum':
      return 0;
    case 'estrela': {
      const a = Math.atan2(ny, nx) + Math.PI / 2;
      const sector = (((a % ((Math.PI * 2) / 5)) + (Math.PI * 2) / 5) % ((Math.PI * 2) / 5)) - Math.PI / 5;
      const tip = 0.84;
      const inner = 0.38;
      const t = Math.abs(sector) / (Math.PI / 5);
      const radius = tip * (1 - t) + inner * t;
      return r <= radius ? 1 : 0;
    }
    case 'raio': {
      // Raio diagonal nítido.
      const top = ny < 0.05 && Math.abs(nx - (ny * 0.45 + 0.14)) < 0.2 && ny > -0.82;
      const mid = Math.abs(ny - 0.02) < 0.12 && nx > -0.32 && nx < 0.36;
      const bot = ny > -0.05 && Math.abs(nx - (ny * 0.45 - 0.16)) < 0.2 && ny < 0.84;
      return top || mid || bot ? 1 : 0;
    }
    case 'caveira': {
      const cranium = Math.hypot(nx, ny + 0.18) < 0.56;
      const jaw = Math.abs(nx) < 0.32 && ny >= 0.14 && ny < 0.68;
      const eyeL = Math.hypot(nx + 0.2, ny + 0.12) < 0.14;
      const eyeR = Math.hypot(nx - 0.2, ny + 0.12) < 0.14;
      const nose = Math.abs(nx) < 0.07 && ny > 0.04 && ny < 0.24;
      const toothGap = ny > 0.42 && (Math.abs(nx) < 0.035 || Math.abs(Math.abs(nx) - 0.15) < 0.035);
      return (cranium || jaw) && !eyeL && !eyeR && !nose && !toothGap ? 1 : 0;
    }
    case 'escudo': {
      const topHalf = ny >= -0.78 && ny <= 0.08 && Math.abs(nx) <= 0.66;
      const taper = Math.max(0, 1 - (ny - 0.08) / 0.78);
      const bottomHalf = ny > 0.08 && ny <= 0.86 && Math.abs(nx) <= 0.66 * Math.sqrt(taper);
      const innerCut = ny > -0.58 && ny < 0.56 && Math.abs(nx) < 0.12;
      const crossBar = Math.abs(ny + 0.12) < 0.1 && Math.abs(nx) < 0.44;
      return (topHalf || bottomHalf) ? (innerCut || crossBar ? 0.45 : 1) : 0;
    }
    case 'asas': {
      const ax = Math.abs(nx);
      const core = Math.hypot(nx, ny) < 0.22;
      const feather1 = ax > 0.18 && ax < 0.88 && Math.abs(ny + 0.28 - ax * 0.22) < 0.11;
      const feather2 = ax > 0.22 && ax < 0.78 && Math.abs(ny - 0.02 - ax * 0.18) < 0.1;
      const feather3 = ax > 0.26 && ax < 0.62 && Math.abs(ny - 0.28 - ax * 0.12) < 0.09;
      return core || feather1 || feather2 || feather3 ? 1 : 0;
    }
    case 'alvo': {
      const ringOut = Math.abs(r - 0.72) < 0.1;
      const ringIn = Math.abs(r - 0.36) < 0.09;
      const cross = (Math.abs(nx) < 0.07 || Math.abs(ny) < 0.07) && r < 0.88 && r > 0.22;
      const center = r < 0.13;
      return ringOut || ringIn || cross || center ? 1 : 0;
    }
  }
}

/** Avalia a máscara de texto (1 ou 2 caracteres) dentro da caixa normalizada [x0, x1] × [y0, y1]. */
function sampleNumberMask(text: string, u: number, v: number, y0: number, y1: number): number {
  if (!text) return 0;
  if (v < y0 || v > y1) return 0;
  const chars = text.split('');
  const colsPerChar = 5;
  const gapCols = 1;
  const totalCols = chars.length * colsPerChar + (chars.length - 1) * gapCols;
  const boxW = chars.length === 1 ? 0.36 : 0.64;
  const x0 = 0.5 - boxW * 0.5;
  const x1 = 0.5 + boxW * 0.5;
  if (u < x0 || u > x1) return 0;
  const gx = ((u - x0) / (x1 - x0)) * totalCols;
  const gy = ((v - y0) / (y1 - y0)) * 7;
  const row = Math.min(6, Math.max(0, Math.floor(gy)));
  const colGlobal = Math.floor(gx);
  const charStride = colsPerChar + gapCols;
  const charIdx = Math.floor(colGlobal / charStride);
  const localCol = colGlobal - charIdx * charStride;
  if (charIdx < 0 || charIdx >= chars.length || localCol >= colsPerChar) return 0;
  const glyph = GLYPH_5X7[chars[charIdx]!] ?? GLYPH_5X7['0']!;
  return glyph[row]?.[localCol] === '1' ? 1 : 0;
}

/**
 * Gera uma imagem RGBA8 transparente de emblema do peito (decalque + número da unidade).
 * Usada no visualizador 3D (malha frontal do peito) e no atlas procedural RetroCraft Fase 3.
 */
export function bakeChestBadgeRgba(
  decal: DecalId,
  chestNumber: string,
  primaryHex: string,
  accentHex: string,
  size = 128,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const cleanNum = sanitizeChestNumber(chestNumber);
  if (decal === 'nenhum' && !cleanNum) return out;

  const fg = parseHexRgb(accentHex);
  const bg = parseHexRgb(primaryHex);
  // Contraste automático: se o acento for muito próximo da placa, destaca com branco/grafite.
  const lumFg = fg[0] * 0.299 + fg[1] * 0.587 + fg[2] * 0.114;
  const lumBg = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114;
  const hi: RgbTriple = Math.abs(lumFg - lumBg) < 0.22 ? (lumBg > 0.5 ? [0.12, 0.14, 0.18] : [0.96, 0.97, 0.99]) : fg;
  const trim: RgbTriple = lumBg > 0.5 ? [0.1, 0.12, 0.15] : [0.95, 0.96, 0.98];

  const hasDecal = decal !== 'nenhum';
  const hasNum = cleanNum.length > 0;

  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      let mask = 0;
      let useTrim = false;

      if (hasDecal && hasNum) {
        // Decalque em cima, número legível embaixo.
        const nx = (u - 0.5) / 0.34;
        const ny = (v - 0.33) / 0.28;
        if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) {
          const dm = sampleDecalMask(decal, nx, ny);
          if (dm > 0) {
            mask = dm;
            useTrim = dm < 0.8;
          }
        }
        const nm = sampleNumberMask(cleanNum, u, v, 0.65, 0.91);
        if (nm > 0) {
          mask = 1;
          useTrim = true;
        }
      } else if (hasDecal) {
        const nx = (u - 0.5) / 0.42;
        const ny = (v - 0.5) / 0.42;
        if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) {
          mask = sampleDecalMask(decal, nx, ny);
          useTrim = mask > 0 && mask < 0.8;
        }
      } else if (hasNum) {
        mask = sampleNumberMask(cleanNum, u, v, 0.24, 0.76);
        useTrim = false;
      }

      if (mask <= 0) continue;
      const col = useTrim ? trim : hi;
      const i = (y * size + x) * 4;
      out[i] = byte(col[0]);
      out[i + 1] = byte(col[1]);
      out[i + 2] = byte(col[2]);
      out[i + 3] = byte(Math.min(1, mask * 0.96));
    }
  }
  return out;
}

export interface ProceduralAtlas {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly regions: Readonly<{
    readonly panelSeams: readonly [number, number, number, number];
    readonly boltsAndRivets: readonly [number, number, number, number];
    readonly paintPattern: readonly [number, number, number, number];
    readonly chestBadge: readonly [number, number, number, number];
  }>;
}

/**
 * Atlas de textura 2×2 (RetroCraft Fase 3): empacota em um único buffer RGBA8 os 4 quadrantes:
 *   - Q0 (0, 0): linhas de painel + chanfro mecha
 *   - Q1 (1, 0): parafusos, rebites e fendas de inspeção
 *   - Q2 (0, 1): padrão de pintura ativo (sólido, listras, camuflagem, meio a meio)
 *   - Q3 (1, 1): emblema do peito (decalque + número de unidade)
 */
export function bakeProceduralAtlas(options: {
  readonly primaryHex: string;
  readonly accentHex: string;
  readonly jointHex?: string;
  readonly pattern?: PaintPattern;
  readonly decal?: DecalId;
  readonly chestNumber?: string;
  readonly tileSize?: number;
  readonly seed?: number;
}): ProceduralAtlas {
  const tile = Math.max(32, options.tileSize ?? 128);
  const width = tile * 2;
  const height = tile * 2;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const primary = parseHexRgb(options.primaryHex);
  const accent = parseHexRgb(options.accentHex);
  const joint = parseHexRgb(options.jointHex ?? '#2B2F33');
  const pattern = options.pattern ?? 'solido';
  const decal = options.decal ?? 'nenhum';
  const chestNumber = sanitizeChestNumber(options.chestNumber ?? '');
  const seed = options.seed ?? 1;

  const badge = bakeChestBadgeRgba(decal, chestNumber, options.primaryHex, options.accentHex, tile);

  const put = (x: number, y: number, r: number, g: number, b: number, a = 1): void => {
    const i = (y * width + x) * 4;
    rgba[i] = byte(r);
    rgba[i + 1] = byte(g);
    rgba[i + 2] = byte(b);
    rgba[i + 3] = byte(a);
  };

  for (let y = 0; y < tile; y += 1) {
    const v = (y + 0.5) / tile;
    for (let x = 0; x < tile; x += 1) {
      const u = (x + 0.5) / tile;

      // Q0: costuras de painel + chanfro
      const du = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
      const dv = Math.min(Math.abs(v - 0.25), Math.abs(v - 0.75));
      const seam = Math.min(1, Math.max(gauss(du, 0.008), gauss(dv, 0.008)));
      const q0r = primary[0] * (1 - seam * 0.62);
      const q0g = primary[1] * (1 - seam * 0.62);
      const q0b = primary[2] * (1 - seam * 0.62);
      put(x, y, q0r, q0g, q0b);

      // Q1: parafusos hexagonais e rebites industriais sobre chapa metálica
      const gx = ((u * 4) % 1) - 0.5;
      const gy = ((v * 4) % 1) - 0.5;
      const dist = Math.hypot(gx, gy);
      const boltRing = Math.abs(dist - 0.24) < 0.06 ? 0.55 : 0;
      const boltSlot = dist < 0.16 && Math.abs(gy) < 0.045 ? 0.75 : 0;
      const grit = (hash2(Math.floor(u * 64), Math.floor(v * 64), seed + 19) - 0.5) * 0.06;
      const shadeBolt = 1 - boltSlot * 0.65 + boltRing * 0.22 + grit;
      put(tile + x, y, joint[0] * shadeBolt + 0.08, joint[1] * shadeBolt + 0.08, joint[2] * shadeBolt + 0.09);

      // Q2: padrão de pintura ativo
      const pCol = samplePaintPattern(pattern, u, v, primary, accent, seed);
      put(x, tile + y, pCol[0], pCol[1], pCol[2]);

      // Q3: placa com emblema do peito composto
      const bi = (y * tile + x) * 4;
      const ba = (badge[bi + 3] ?? 0) / 255;
      const br = (badge[bi] ?? 0) / 255;
      const bg = (badge[bi + 1] ?? 0) / 255;
      const bb = (badge[bi + 2] ?? 0) / 255;
      put(
        tile + x,
        tile + y,
        primary[0] * (1 - ba) + br * ba,
        primary[1] * (1 - ba) + bg * ba,
        primary[2] * (1 - ba) + bb * ba,
      );
    }
  }

  return {
    width,
    height,
    rgba,
    regions: {
      panelSeams: [0, 0, 0.5, 0.5],
      boltsAndRivets: [0.5, 0, 1, 0.5],
      paintPattern: [0, 0.5, 0.5, 1],
      chestBadge: [0.5, 0.5, 1, 1],
    },
  };
}

/** Codifica o atlas procedural em PNG pronto para salvar ou embutir. */
export function encodeProceduralAtlasPng(atlas: ProceduralAtlas): Uint8Array {
  return encodePngRgba(atlas.width, atlas.height, atlas.rgba);
}
