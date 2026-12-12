// Texturas prontas (por exemplo, as geradas com o Seedream) no lugar das receitas assadas.
//
// O repositório não traz nenhuma imagem: quem tem as texturas coloca os arquivos em public/texturas/
// (npm run texturas -- <pasta>). Este módulo só sabe montar os mapas a partir das imagens já lidas,
// sem DOM e sem decodificar PNG, para servir ao visualizador, ao GLB e à miniatura.
//
// Saída no mesmo formato das receitas (MaterialMaps): cor em sRGB, normal OpenGL e metal/rugosidade
// no padrão glTF. A cor do robô continua mandando: o albedo vira um "tom" que multiplica a cor da paleta.

import type { Finish } from '../../model/appearance.ts';
import type { MaterialRegion } from '../../model/contract.ts';
import { parseHex, type MaterialMaps } from './recipes.ts';

/** Imagem RGBA8 já decodificada. */
export interface TextureImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface TextureSet {
  readonly albedo: TextureImage;
  readonly normal: TextureImage;
  readonly roughness: TextureImage;
  /** Branco = metal. Sem ele, vale o metal fixo da escolha. */
  readonly metallic?: TextureImage;
}

export interface TextureLibrary {
  readonly sets: Readonly<Record<string, TextureSet>>;
  /** Máscara de desgaste (branco = arranhão), espalhada por cima da armadura. */
  readonly wear?: TextureImage;
}

/** Mapas montados de textura: além dos mapas, quantos metros cada repetição cobre. */
export interface TexturedMaps extends MaterialMaps {
  readonly tileMeters: number;
}

interface TextureChoice {
  readonly set: string;
  /** Quanto a cor da paleta tinge o albedo: 1 = cor da paleta com o relevo da textura, 0 = textura como veio. */
  readonly tint: number;
  /** Metal fixo (0 a 1) quando o conjunto não tem mapa de metal. */
  readonly metal: number;
  readonly tileMeters: number;
  /** Multiplica a rugosidade da textura. */
  readonly rough: number;
  /** Força do desgaste por cima. */
  readonly wear: number;
  /** Linhas de painel emprestadas do conjunto 'paineis-trim', só no relevo. */
  readonly panels: number;
  /** Quantas vezes o conjunto principal se repete dentro de um ladrilho (os painéis entram uma vez só). */
  readonly repeat: number;
}

/** Arquivos esperados em public/texturas/: <nome>_albedo.png, _normal.png, _roughness.png e, se houver, _metallic.png. */
export const TEXTURE_SET_NAMES = ['plastico-branco', 'metal-gunmetal', 'metal-pintado-lascado', 'paineis-trim'] as const;
export const TEXTURE_WEAR_FILE = 'mascara-desgaste.png';

/**
 * Qual textura vai em cada região. A armadura é plástico tingido com a cor da família (o acabamento metálico
 * usa a tinta lascada), a junta é metal escuro, e o emissivo continua assado (ele é luz, não superfície).
 */
function chooseTexture(region: MaterialRegion, finish: Finish): TextureChoice | undefined {
  switch (region) {
    case 'placa':
      return finish === 'metalico'
        ? { set: 'metal-pintado-lascado', tint: 1, metal: 0, tileMeters: 0.9, rough: 1, wear: 0, panels: 0, repeat: 1 }
        : // Plástico repetido 2 vezes por metro, painéis de 1 metro (uma linha a cada 12 cm, mais ou menos).
          { set: 'plastico-branco', tint: 1, metal: 0, tileMeters: 1, rough: finish === 'fosco' ? 1.3 : 0.75, wear: 0.35, panels: 0.4, repeat: 2 };
    case 'acento':
      return { set: 'plastico-branco', tint: 1, metal: 0, tileMeters: 0.4, rough: finish === 'fosco' ? 1.4 : 0.9, wear: 0.25, panels: 0, repeat: 1 };
    case 'junta':
      return { set: 'metal-gunmetal', tint: 0.65, metal: 1, tileMeters: 0.3, rough: 1, wear: 0, panels: 0, repeat: 1 };
    case 'emissivo':
      return undefined;
  }
}

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** Média de uma área da imagem (redução por caixa, com repetição nas bordas). */
function sampler(image: TextureImage, size: number): (x: number, y: number, channel: number) => number {
  const sx = image.width / size;
  const sy = image.height / size;
  const nx = Math.max(1, Math.round(sx));
  const ny = Math.max(1, Math.round(sy));
  return (x, y, channel) => {
    let sum = 0;
    const x0 = Math.floor(x * sx);
    const y0 = Math.floor(y * sy);
    for (let j = 0; j < ny; j += 1) {
      const yy = (((y0 + j) % image.height) + image.height) % image.height;
      for (let i = 0; i < nx; i += 1) {
        const xx = (((x0 + i) % image.width) + image.width) % image.width;
        sum += image.data[(yy * image.width + xx) * 4 + channel] ?? 0;
      }
    }
    return sum / (nx * ny * 255);
  };
}

const MEAN_CACHE = new WeakMap<TextureImage, number>();

/** Luminância linear média do albedo: o tingimento divide por ela para a cor da paleta não escurecer. */
function meanLuminance(image: TextureImage): number {
  const hit = MEAN_CACHE.get(image);
  if (hit !== undefined) return hit;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < image.data.length; i += 16) {
    const r = srgbToLinear((image.data[i] ?? 0) / 255);
    const g = srgbToLinear((image.data[i + 1] ?? 0) / 255);
    const b = srgbToLinear((image.data[i + 2] ?? 0) / 255);
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    n += 1;
  }
  const mean = Math.max(0.02, sum / Math.max(1, n));
  MEAN_CACHE.set(image, mean);
  return mean;
}

/** true quando a biblioteca tem o que a região pede neste acabamento. */
export function hasTextureFor(library: TextureLibrary | undefined, region: MaterialRegion, finish: Finish): boolean {
  const choice = chooseTexture(region, finish);
  return Boolean(library && choice && library.sets[choice.set]);
}

/**
 * Monta os mapas da região a partir das texturas. Devolve undefined quando falta o conjunto
 * (quem chama usa a receita assada no lugar).
 */
export function composeTexturedMaps(library: TextureLibrary, region: MaterialRegion, finish: Finish, hex: string, size = 256): TexturedMaps | undefined {
  const choice = chooseTexture(region, finish);
  const set = choice ? library.sets[choice.set] : undefined;
  if (!choice || !set) return undefined;
  const inner = Math.round(size / choice.repeat);
  const wrap = (f: (x: number, y: number, c: number) => number) => (x: number, y: number, c: number): number => f(x % inner, y % inner, c);
  const albedo = wrap(sampler(set.albedo, inner));
  const normal = wrap(sampler(set.normal, inner));
  const roughness = wrap(sampler(set.roughness, inner));
  const metallic = set.metallic ? wrap(sampler(set.metallic, inner)) : undefined;
  const panelSet = choice.panels > 0 ? library.sets['paineis-trim'] : undefined;
  const panel = panelSet ? sampler(panelSet.normal, size) : undefined;
  const wear = choice.wear > 0 && library.wear ? sampler(library.wear, size) : undefined;
  const mean = meanLuminance(set.albedo);
  const [hr, hg, hb] = parseHex(hex).map((c) => srgbToLinear(c));
  const tint = [hr ?? 0, hg ?? 0, hb ?? 0];

  const baseColor = new Uint8ClampedArray(size * size * 4);
  const normalOut = new Uint8ClampedArray(size * size * 4);
  const mr = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const metal = metallic ? metallic(x, y, 0) : choice.metal;
      // O desgaste cobre o ladrilho inteiro, deslocado para não alinhar com a textura (sem emenda: só desloca).
      const scratch = wear ? Math.max(0, wear((x + Math.round(size * 0.37)) % size, (y + Math.round(size * 0.61)) % size, 0) - 0.35) / 0.65 : 0;
      const w = Math.min(1, scratch * choice.wear * 2);
      for (let c = 0; c < 3; c += 1) {
        const a = srgbToLinear(albedo(x, y, c));
        // Tinge só a tinta: onde o mapa de metal mostra o aço, a cor da textura fica.
        const t = choice.tint * (1 - metal * (metallic ? 1 : 0));
        let lin = (1 - t) * a + t * Math.min(1, (tint[c] ?? 0) * (a / mean));
        lin = lin * (1 - w * 0.55) + w * 0.03;
        baseColor[i + c] = Math.round(linearToSrgb(Math.max(0, Math.min(1, lin))) * 255);
      }
      baseColor[i + 3] = 255;

      // Normal: a da textura, com as linhas de painel somadas (mistura "whiteout").
      let nx = normal(x, y, 0) * 2 - 1;
      let ny = normal(x, y, 1) * 2 - 1;
      let nz = normal(x, y, 2) * 2 - 1;
      if (panel) {
        nx += (panel(x, y, 0) * 2 - 1) * choice.panels;
        ny += (panel(x, y, 1) * 2 - 1) * choice.panels;
        nz *= Math.max(0.2, panel(x, y, 2) * 2 - 1);
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      normalOut[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
      normalOut[i + 1] = Math.round((ny / len * 0.5 + 0.5) * 255);
      normalOut[i + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
      normalOut[i + 3] = 255;

      const rough = Math.min(1, Math.max(0.04, roughness(x, y, 0) * choice.rough + w * 0.35));
      mr[i] = 255;
      mr[i + 1] = Math.round(rough * 255);
      mr[i + 2] = Math.round(Math.max(0, Math.min(1, metal)) * 255);
      mr[i + 3] = 255;
    }
  }
  return { size, baseColor, normal: normalOut, metallicRoughness: mr, tileMeters: choice.tileMeters };
}

/** Lista dos arquivos que a biblioteca procura, para o carregador e para o script de cópia. */
export function textureFileNames(): string[] {
  const files: string[] = [TEXTURE_WEAR_FILE];
  for (const name of TEXTURE_SET_NAMES) {
    files.push(`${name}_albedo.png`, `${name}_normal.png`, `${name}_roughness.png`);
    if (name === 'metal-pintado-lascado') files.push(`${name}_metallic.png`);
  }
  return files;
}
