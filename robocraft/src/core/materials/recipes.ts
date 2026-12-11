// Materiais PBR assados na CPU, inspirados no VehicleCraft e em model kits Gunpla / Medabots:
// cada receita calcula cor, altura (mapa de normais), rugosidade e metal de forma 100% determinística e sem costura.
// Inclui linhas de painel (panel lining) com chanfro e rebites discretos, casca de laranja fina,
// flocos metálicos cintilantes, trama técnica no polímero e titânio escovado anisotrópico nas juntas.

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

const STEEL: Rgb = [0.74, 0.77, 0.81];
const DARK_SEAM: Rgb = [0.1, 0.12, 0.15];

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

/** Distância periódica em [0, 1) até um valor alvo `p`. */
function wrapDist(x: number, p: number): number {
  const d = Math.abs(x - p);
  return Math.min(d, 1 - d);
}

/**
 * Linhas de painel de armadura mecha (panel lining): sulcos finos periódicos em U e V + rebites nos cantos.
 * Devolve { groove, bevel, rivet } todos em [0, 1] e 100% periódicos nas bordas do ladrilho.
 */
function panelDetails(u: number, v: number): { groove: number; bevel: number; rivet: number } {
  // Linhas principais nas posições 0.25 e 0.75 (longe das bordas 0/1 para zero risco de costura!).
  const du = Math.min(wrapDist(u, 0.25), wrapDist(u, 0.75));
  const dv = Math.min(wrapDist(v, 0.25), wrapDist(v, 0.75));
  // Sulco fino e nítido estilo model kit.
  const gu = gauss(du, 0.0055);
  const gv = gauss(dv, 0.0055);
  // Linha secundária parcial só no quadrante superior para quebrar simetria de grade pura.
  const subV = u > 0.25 && u < 0.75 ? gauss(wrapDist(v, 0.5), 0.0045) : 0;
  const groove = Math.min(1, Math.max(gu, gv, subV * 0.85));

  // Micro-chanfro iluminado imediatamente ao lado do sulco.
  const bu = gauss(Math.abs(du - 0.011), 0.0045);
  const bv = gauss(Math.abs(dv - 0.011), 0.0045);
  const bevel = Math.min(1, Math.max(bu, bv)) * (1 - groove);

  // Rebites circulares discretos nos cantos internos das placas.
  let rivet = 0;
  for (const rx of [0.295, 0.705]) {
    for (const ry of [0.295, 0.705]) {
      const dist = Math.hypot(wrapDist(u, rx), wrapDist(v, ry));
      if (dist < 0.018) {
        const dot = 1 - smoothstep(0.008, 0.015, dist);
        rivet = Math.max(rivet, dot);
      }
    }
  }
  return { groove, bevel, rivet };
}

/** Micro-riscos finos e limpos ao longo de U (desgaste sutil de combate, sem sujeira borrada). */
function microScratches(u: number, v: number, density: number, seed: number): number {
  const rows = 72;
  const row = Math.floor(v * rows);
  const local = v * rows - row - 0.5;
  const chance = hash2(row, 7, seed);
  if (chance > density) return 0;
  const start = hash2(row, 11, seed);
  const length = 0.04 + 0.1 * hash2(row, 13, seed);
  const along = ((u - start) % 1 + 1) % 1;
  if (along > length) return 0;
  const taper = Math.sin((along / length) * Math.PI);
  return gauss(local, 0.15) * taper;
}

const PAINT_FINISH: Readonly<Record<Finish, { roughness: number; metalness: number; flakes: number; peel: number }>> = {
  fosco: { roughness: 0.76, metalness: 0.03, flakes: 0, peel: 0.35 },
  acetinado: { roughness: 0.38, metalness: 0.12, flakes: 0.3, peel: 0.55 },
  metalico: { roughness: 0.24, metalness: 0.62, flakes: 1, peel: 0.75 },
};

/** Placa: pintura automotiva/mecha de alta precisão com panel lining, rebites, verniz e flocos metálicos. */
function paintedArmor(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const spec = PAINT_FINISH[finish];
  s.r = base[0];
  s.g = base[1];
  s.b = base[2];

  // Variação tonal sutil por painel + casca de laranja fina de pintura de fábrica.
  const panelCellU = u > 0.25 && u < 0.75 ? 1 : 0;
  const panelCellV = v > 0.25 && v < 0.75 ? 1 : 0;
  const panelTone = 0.98 + ((panelCellU ^ panelCellV) ? 0.032 : -0.012);
  const peel = fbm(u, v, 56, seed, 2);
  const softTone = fbm(u, v, 4, seed + 3, 2);
  shade(s, panelTone * (0.97 + softTone * 0.06));

  s.height = (peel - 0.5) * 0.07 * spec.peel;
  s.roughness = spec.roughness + (peel - 0.5) * 0.06;
  s.metalness = spec.metalness;

  // Flocos metálicos cintilantes (estilo VehicleCraft / pintura candy-coat mecha).
  if (spec.flakes > 0) {
    const fx = Math.floor(u * 160);
    const fy = Math.floor(v * 160);
    const flake = hash2(fx, fy, seed + 17);
    if (flake > 0.87) {
      const sparkle = (flake - 0.87) * 2.4 * spec.flakes;
      shade(s, 1 + sparkle);
      s.roughness = Math.max(0.08, s.roughness - 0.12 * spec.flakes);
    }
  }

  // Linhas de painel + chanfro + rebites mecânicos.
  const { groove, bevel, rivet } = panelDetails(u, v);
  if (groove > 0.02) {
    mix(s, DARK_SEAM, groove * 0.58);
    s.height -= groove * 0.52;
    s.roughness = Math.min(0.95, s.roughness + groove * 0.26);
    s.metalness *= 1 - groove * 0.5;
  }
  if (bevel > 0.02) {
    shade(s, 1 + bevel * 0.055);
    s.height += bevel * 0.09;
    s.roughness = Math.max(0.08, s.roughness - bevel * 0.05);
  }
  if (rivet > 0.02) {
    mix(s, STEEL, rivet * 0.45);
    s.height -= rivet * 0.18;
    s.metalness = s.metalness + (0.78 - s.metalness) * rivet;
    s.roughness = s.roughness + (0.28 - s.roughness) * rivet;
  }

  // Micro-riscos finos e raros (dão escala real de metal pintado sem parecer sujo).
  const scratch = microScratches(u, v, 0.055, seed + 23);
  if (scratch > 0.08) {
    mix(s, STEEL, scratch * 0.45);
    s.height -= scratch * 0.35;
    s.roughness = s.roughness + (0.3 - s.roughness) * scratch;
    s.metalness = s.metalness + (0.85 - s.metalness) * scratch;
  }
}

/** Acento: polímero técnico de alta densidade com micro-trama diagonal e frisos de precisão. */
function texturedPolymer(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  s.r = base[0];
  s.g = base[1];
  s.b = base[2];

  // Micro-trama técnica (estilo fibra composta / polímero tático).
  const weaveA = Math.sin((u + v) * Math.PI * 2 * 32) * 0.5 + 0.5;
  const weaveB = Math.sin((u - v) * Math.PI * 2 * 32) * 0.5 + 0.5;
  const weave = weaveA * 0.5 + weaveB * 0.5;
  const grain = valueNoise(u * 96, v * 96, seed + 3, 96, 96);
  shade(s, 0.94 + weave * 0.06 + (grain - 0.5) * 0.05);
  s.height = (weave - 0.5) * 0.14 + (grain - 0.5) * 0.12;

  const finishRough: Record<Finish, number> = { fosco: 0.78, acetinado: 0.5, metalico: 0.34 };
  s.roughness = finishRough[finish] + (grain - 0.5) * 0.08 - (weave - 0.5) * 0.04;
  s.metalness = finish === 'metalico' ? 0.36 : 0.06;

  // Sulco discreto de molde técnico.
  const seam = gauss(wrapDist(v, 0.5), 0.005);
  if (seam > 0.03) {
    mix(s, DARK_SEAM, seam * 0.45);
    s.height -= seam * 0.38;
    s.roughness += seam * 0.18;
  }
}

/** Junta: titânio/aço usinado com escovamento fino direcional e nervuras mecânicas. */
function brushedMetal(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const tint: Rgb = [
    STEEL[0] * 0.38 + base[0] * 0.62,
    STEEL[1] * 0.38 + base[1] * 0.62,
    STEEL[2] * 0.38 + base[2] * 0.62,
  ];
  s.r = tint[0];
  s.g = tint[1];
  s.b = tint[2];

  // Estrias longas de metal usinado (alta nitidez anisotrópica).
  const streak = valueNoise(u * 3, v * 192, seed + 3, 3, 192);
  const fine = valueNoise(u * 6, v * 384, seed + 5, 6, 384);
  const brush = streak * 0.62 + fine * 0.38;
  shade(s, 0.88 + brush * 0.22);
  s.height = (brush - 0.5) * 0.24;

  const finishRough: Record<Finish, number> = { fosco: 0.46, acetinado: 0.34, metalico: 0.24 };
  s.roughness = finishRough[finish] + (brush - 0.5) * 0.14;
  s.metalness = 0.92;

  // Ranhura mecânica usinada para aspecto de endoesqueleto Tinpet.
  const rib = gauss(wrapDist(v, 0.5), 0.007);
  if (rib > 0.03) {
    mix(s, DARK_SEAM, rib * 0.5);
    s.height -= rib * 0.42;
    s.roughness += rib * 0.22;
  }
}

/** Emissivo: grade óptica de sensor/visor de alta luminosidade. */
function emitter(s: Sample, u: number, v: number, base: Rgb): void {
  const scanV = 0.92 + 0.08 * Math.cos(v * Math.PI * 2 * 40);
  const gridU = 0.96 + 0.04 * Math.cos(u * Math.PI * 2 * 24);
  const glow = scanV * gridU;
  s.r = Math.min(1, base[0] * glow);
  s.g = Math.min(1, base[1] * glow);
  s.b = Math.min(1, base[2] * glow);
  s.height = 0;
  s.roughness = 0.25;
  s.metalness = 0;
}

const NORMAL_STRENGTH: Readonly<Record<MaterialRegion, number>> = { placa: 1.0, junta: 1.0, acento: 1.15, emissivo: 0 };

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

/** Verniz automotivo/mecha por cima da tinta: só a placa tem, mais profundo no acabamento metálico. */
export function clearcoatFor(finish: Finish, region: MaterialRegion): { readonly clearcoat: number; readonly clearcoatRoughness: number } {
  if (region !== 'placa') return { clearcoat: 0, clearcoatRoughness: 0 };
  const table: Record<Finish, { clearcoat: number; clearcoatRoughness: number }> = {
    fosco: { clearcoat: 0, clearcoatRoughness: 0 },
    acetinado: { clearcoat: 0.42, clearcoatRoughness: 0.28 },
    metalico: { clearcoat: 0.92, clearcoatRoughness: 0.08 },
  };
  return table[finish];
}
