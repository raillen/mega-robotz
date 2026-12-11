// Materiais PBR assados na CPU, no mesmo esquema do VehicleCraft (src/core/materials/texture-recipes.ts):
// cada receita calcula, por texel, uma cor, uma altura (que vira o mapa de normais), uma rugosidade e um
// metal. O visualizador e o GLB usam os três mapas do mesmo buffer.
// As UVs das peças são projeção de caixa em metros (geometry/mesh.ts), então um ladrilho cobre
// MATERIAL_TILE_METERS do robô, igual em qualquer peça e em qualquer proporção.
// Inspiração dos algoritmos: GLSL Studies (MIT, © 2026 Gökay Aydoğan), via VehicleCraft:
// - riscos: wear/lib/01_directional_scuff_scratches.glsl (sulcos por linha com fosso gaussiano);
// - casca de laranja da pintura: metals/lib/06_powder_coat_orange_peel_texture.glsl;
// - flocos metálicos: metals/lib/03_metallic_flake_clearcoat_car_paint.glsl;
// - metal escovado: metals/lib/01_radial_turned_brushed_aluminum.glsl.

import type { Finish } from '../../model/appearance.ts';
import type { MaterialRegion } from '../../model/contract.ts';
import { fbm, gauss, hash2, smoothstep, valueNoise } from './noise.ts';

/** Quantos metros do robô um ladrilho de textura cobre. */
export const MATERIAL_TILE_METERS = 0.25;
/** Resolução padrão dos mapas, em texels por lado. */
export const MATERIAL_MAP_SIZE = 256;

export interface MaterialMaps {
  readonly size: number;
  /** RGBA8 em sRGB. */
  readonly baseColor: Uint8ClampedArray;
  /** Normal em espaço tangente, convenção OpenGL e glTF. */
  readonly normal: Uint8ClampedArray;
  /** Convenção glTF: G = rugosidade, B = metal. */
  readonly metallicRoughness: Uint8ClampedArray;
}

interface Sample {
  r: number;
  g: number;
  b: number;
  height: number;
  roughness: number;
  metalness: number;
}

type Rgb = readonly [number, number, number];

const STEEL: Rgb = [0.66, 0.68, 0.71];
const PRIMER: Rgb = [0.42, 0.44, 0.46];
const GRIME: Rgb = [0.18, 0.17, 0.16];

export function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const value = Number.parseInt(clean, 16);
  if (clean.length !== 6 || !Number.isFinite(value)) return [0.6, 0.6, 0.6];
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function mix(s: Sample, c: Rgb, t: number): void {
  const k = Math.min(1, Math.max(0, t));
  s.r += (c[0] - s.r) * k;
  s.g += (c[1] - s.g) * k;
  s.b += (c[2] - s.b) * k;
}

function shade(s: Sample, factor: number): void {
  s.r *= factor;
  s.g *= factor;
  s.b *= factor;
}

/** Sulcos finos ao longo de U, cada linha com sua chance de ter um risco. Periódico em U e V. */
function scratches(u: number, v: number, density: number, seed: number): number {
  const rows = 60;
  const row = Math.floor(v * rows);
  const local = v * rows - row - 0.5;
  const chance = hash2(row, 7, seed);
  if (chance > density) return 0;
  const start = hash2(row, 11, seed);
  const length = 0.06 + 0.16 * hash2(row, 13, seed);
  const along = ((u - start) % 1 + 1) % 1;
  if (along > length) return 0;
  const taper = Math.sin((along / length) * Math.PI);
  return gauss(local, 0.18) * taper;
}

/** Desgaste em manchas: 0 é tinta inteira, 1 é metal à mostra. */
function wearMask(u: number, v: number, amount: number, seed: number): number {
  const n = fbm(u, v, 8, seed + 5);
  return smoothstep(0.78 - amount * 0.1, 0.83 - amount * 0.1, n);
}

const PAINT_FINISH: Readonly<Record<Finish, { roughness: number; metalness: number; flakes: number; peel: number }>> = {
  fosco: { roughness: 0.8, metalness: 0.02, flakes: 0, peel: 0.5 },
  acetinado: { roughness: 0.46, metalness: 0.08, flakes: 0.25, peel: 0.8 },
  metalico: { roughness: 0.3, metalness: 0.55, flakes: 1, peel: 1 },
};

/** Placa: armadura pintada, com casca de laranja, flocos no metálico, riscos e lascas mostrando o primer e o aço. */
function paintedArmor(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const spec = PAINT_FINISH[finish];
  s.r = base[0];
  s.g = base[1];
  s.b = base[2];
  const peel = fbm(u, v, 48, seed, 2);
  const mottling = fbm(u, v, 3, seed + 3, 3);
  shade(s, 0.93 + mottling * 0.12);
  s.height = (peel - 0.5) * 0.12 * spec.peel;
  s.roughness = spec.roughness + (peel - 0.5) * 0.08;
  s.metalness = spec.metalness;
  if (spec.flakes > 0) {
    const fx = Math.floor(u * 128);
    const fy = Math.floor(v * 128);
    const flake = hash2(fx, fy, seed + 17);
    if (flake > 0.9) {
      shade(s, 1 + (flake - 0.9) * 2.2 * spec.flakes);
      s.roughness -= 0.12 * spec.flakes;
    }
  }
  const scratch = scratches(u, v, 0.1, seed + 23);
  if (scratch > 0.05) {
    mix(s, STEEL, scratch * 0.8);
    s.height -= scratch * 0.9;
    s.roughness = s.roughness + (0.38 - s.roughness) * scratch;
    s.metalness = s.metalness + (0.85 - s.metalness) * scratch;
  }
  const chip = wearMask(u, v, 0.3, seed);
  if (chip > 0) {
    // Borda de primer em volta da lasca, aço no centro.
    const core = smoothstep(0.35, 0.9, chip);
    mix(s, PRIMER, chip);
    mix(s, STEEL, core);
    s.height -= chip * 0.35;
    s.roughness = s.roughness + (0.45 - s.roughness) * chip;
    s.metalness = s.metalness + (0.8 - s.metalness) * core;
  }
  const grime = smoothstep(0.55, 0.85, fbm(u, v, 2, seed + 41, 3));
  mix(s, GRIME, grime * 0.14);
  s.roughness += grime * 0.1;
}

/** Acento: polímero texturizado, com granulado fino e marcas de uso. */
function texturedPolymer(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  s.r = base[0];
  s.g = base[1];
  s.b = base[2];
  const grain = valueNoise(u * 96, v * 96, seed + 3, 96, 96);
  const coarse = fbm(u, v, 6, seed + 9, 3);
  shade(s, 0.94 + grain * 0.06 + (coarse - 0.5) * 0.06);
  s.height = (grain - 0.5) * 0.3 + (coarse - 0.5) * 0.08;
  const finishRough: Record<Finish, number> = { fosco: 0.86, acetinado: 0.62, metalico: 0.44 };
  s.roughness = finishRough[finish] + (grain - 0.5) * 0.12;
  s.metalness = finish === 'metalico' ? 0.3 : 0.03;
  const scuff = scratches(v, u, 0.12, seed + 29);
  if (scuff > 0.05) {
    shade(s, 1 + scuff * 0.25);
    s.height -= scuff * 0.5;
  }
}

/** Junta: aço escovado tingido pela cor da junta, com estrias longas e óleo nos vãos. */
function brushedMetal(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const tint: Rgb = [STEEL[0] * 0.45 + base[0] * 0.55, STEEL[1] * 0.45 + base[1] * 0.55, STEEL[2] * 0.45 + base[2] * 0.55];
  s.r = tint[0];
  s.g = tint[1];
  s.b = tint[2];
  const streak = valueNoise(u * 2, v * 160, seed + 3, 2, 160);
  const fine = valueNoise(u * 6, v * 512, seed + 5, 6, 512);
  const brush = streak * 0.65 + fine * 0.35;
  shade(s, 0.86 + brush * 0.24);
  s.height = (brush - 0.5) * 0.4;
  const finishRough: Record<Finish, number> = { fosco: 0.52, acetinado: 0.4, metalico: 0.28 };
  s.roughness = finishRough[finish] + (brush - 0.5) * 0.18;
  s.metalness = 0.9;
  const oil = smoothstep(0.6, 0.85, fbm(u, v, 3, seed + 31, 3));
  mix(s, GRIME, oil * 0.35);
  s.roughness += oil * 0.15;
  const scratch = scratches(u, v, 0.1, seed + 37);
  if (scratch > 0.05) {
    shade(s, 1 + scratch * 0.3);
    s.height -= scratch * 0.6;
  }
}

/** Emissivo: luz chapada com linhas de varredura bem leves. */
function emitter(s: Sample, _u: number, v: number, base: Rgb): void {
  const scan = 0.92 + 0.08 * Math.cos(v * Math.PI * 2 * 48);
  s.r = base[0] * scan;
  s.g = base[1] * scan;
  s.b = base[2] * scan;
  s.height = 0;
  s.roughness = 0.4;
  s.metalness = 0;
}

const NORMAL_STRENGTH: Readonly<Record<MaterialRegion, number>> = { placa: 1.2, junta: 1.2, acento: 1.4, emissivo: 0 };

const byte = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 255);

/** Assa os três mapas PBR de uma região. Determinístico: a mesma entrada dá os mesmos bytes. */
export function bakeRegionMaps(region: MaterialRegion, finish: Finish, hex: string, seed = 1, size = MATERIAL_MAP_SIZE): MaterialMaps {
  const base = parseHex(hex);
  const count = size * size;
  const baseColor = new Uint8ClampedArray(count * 4);
  const normal = new Uint8ClampedArray(count * 4);
  const metallicRoughness = new Uint8ClampedArray(count * 4);
  const heights = new Float32Array(count);
  const s: Sample = { r: 0, g: 0, b: 0, height: 0, roughness: 0.5, metalness: 0 };
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      if (region === 'placa') paintedArmor(s, u, v, base, finish, seed);
      else if (region === 'acento') texturedPolymer(s, u, v, base, finish, seed);
      else if (region === 'junta') brushedMetal(s, u, v, base, finish, seed);
      else emitter(s, u, v, base);
      const i = y * size + x;
      heights[i] = s.height;
      baseColor[i * 4] = byte(s.r);
      baseColor[i * 4 + 1] = byte(s.g);
      baseColor[i * 4 + 2] = byte(s.b);
      baseColor[i * 4 + 3] = 255;
      metallicRoughness[i * 4] = 255;
      metallicRoughness[i * 4 + 1] = byte(Math.max(0.04, s.roughness));
      metallicRoughness[i * 4 + 2] = byte(s.metalness);
      metallicRoughness[i * 4 + 3] = 255;
    }
  }
  // Normais pela diferença central da altura, dando a volta na borda para o ladrilho não ter costura.
  const strength = NORMAL_STRENGTH[region];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (xx: number, yy: number): number => heights[((yy + size) % size) * size + ((xx + size) % size)] ?? 0;
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = byte(-dx * inv * 0.5 + 0.5);
      normal[i + 1] = byte(-dy * inv * 0.5 + 0.5);
      normal[i + 2] = byte(inv * 0.5 + 0.5);
      normal[i + 3] = 255;
    }
  }
  return { size, baseColor, normal, metallicRoughness };
}

/** Verniz por cima da tinta: só a placa tem, e mais forte no acabamento metálico. */
export function clearcoatFor(finish: Finish, region: MaterialRegion): { readonly clearcoat: number; readonly clearcoatRoughness: number } {
  if (region !== 'placa') return { clearcoat: 0, clearcoatRoughness: 0 };
  const table: Record<Finish, { clearcoat: number; clearcoatRoughness: number }> = {
    fosco: { clearcoat: 0, clearcoatRoughness: 0 },
    acetinado: { clearcoat: 0.35, clearcoatRoughness: 0.35 },
    metalico: { clearcoat: 0.85, clearcoatRoughness: 0.12 },
  };
  return table[finish];
}
