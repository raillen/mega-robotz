// Materiais PBR assados na CPU, inspirados no VehicleCraft e em model kits Gunpla / Medabots:
// cada receita calcula cor, altura (mapa de normais), rugosidade e metal de forma 100% determinística e sem costura.
// Inclui linhas de painel (panel lining) com chanfro e rebites discretos, casca de laranja fina,
// flocos metálicos cintilantes, trama técnica no polímero e titânio escovado anisotrópico nas juntas.

import type { Finish } from '../../model/appearance.ts';
import type { MaterialRegion } from '../../model/contract.ts';
import type { PbrTexturePresetId } from '../../model/pbr-material.ts';
import { samplePaintPattern, type PaintPattern } from './atlas.ts';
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
  /** Variação micro-superficial normalizada em torno de ~0.92 para multiplicar o slider de rugosidade sem re-assar a textura. */
  readonly roughnessDetail: Uint8ClampedArray;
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

/** Fibra de carbono 2x2 diagonal (sem costura) com variação de brilho entre fios. */
function carbonFiber(s: Sample, u: number, v: number, base: Rgb, finish: Finish): void {
  const cells = 24;
  const gx = u * cells;
  const gy = v * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const twill = ((ix + iy) % 4 + 4) % 4;
  const horiz = twill < 2;
  const arch = horiz ? Math.sin(fx * Math.PI) * (0.75 + 0.25 * Math.sin(fy * Math.PI)) : Math.sin(fy * Math.PI) * (0.75 + 0.25 * Math.sin(fx * Math.PI));
  const strand = horiz ? Math.sin(fy * Math.PI * 4) * 0.04 : Math.sin(fx * Math.PI * 4) * 0.04;
  const tone = (horiz ? 0.84 : 0.62) + arch * 0.28 + strand;
  // Mantém matiz da cor escolhida puxada para o grafite técnico de carbono.
  s.r = (base[0] * 0.52 + 0.09) * tone;
  s.g = (base[1] * 0.52 + 0.1) * tone;
  s.b = (base[2] * 0.52 + 0.12) * tone;
  s.height = (arch - 0.5) * 0.42 + strand * 1.4;
  const baseRough = finish === 'fosco' ? 0.58 : finish === 'metalico' ? 0.24 : 0.34;
  s.roughness = baseRough + (horiz ? -0.08 : 0.09) + (1 - arch) * 0.14;
  s.metalness = finish === 'metalico' ? 0.42 : 0.22;
}

/** Colmeia hexagonal tática periódica sem costura (distância até bordas da grade hex). */
function hexTactical(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const cols = 12;
  const rows = 12;
  const x = u * cols;
  const y = v * rows;
  const row = Math.floor(y);
  const shifted = x + (row % 2 === 0 ? 0 : 0.5);
  const col = Math.floor(shifted);
  const lx = shifted - col - 0.5;
  const ly = y - row - 0.5;
  const dist = Math.max(Math.abs(lx) * 1.12, Math.abs(ly) * 0.96 + Math.abs(lx) * 0.52);
  const edge = smoothstep(0.39, 0.49, dist);
  const cellNoise = hash2(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, seed + 41);
  const tone = 0.92 + cellNoise * 0.14;
  s.r = base[0] * tone;
  s.g = base[1] * tone;
  s.b = base[2] * tone;
  if (edge > 0.02) {
    mix(s, DARK_SEAM, edge * 0.68);
  }
  s.height = (1 - edge) * 0.22 - edge * 0.38;
  const baseRough = finish === 'fosco' ? 0.78 : finish === 'metalico' ? 0.26 : 0.46;
  s.roughness = baseRough + edge * 0.26 - cellNoise * 0.06;
  s.metalness = (finish === 'metalico' ? 0.65 : 0.18) * (1 - edge * 0.6);
}

/** Metal martelado / forjado com micro-concavidades suaves sem costura. */
function hammeredMetal(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const n1 = fbm(u, v, 14, seed + 53, 3);
  const n2 = fbm(u, v, 32, seed + 79, 2);
  const dimple = Math.sin(n1 * Math.PI * 2.2) * 0.5 + 0.5;
  const tone = 0.88 + dimple * 0.18 + (n2 - 0.5) * 0.08;
  s.r = base[0] * tone;
  s.g = base[1] * tone;
  s.b = base[2] * tone;
  s.height = (dimple - 0.5) * 0.52 + (n2 - 0.5) * 0.14;
  const baseRough = finish === 'fosco' ? 0.56 : finish === 'metalico' ? 0.22 : 0.32;
  s.roughness = baseRough + (1 - dimple) * 0.18;
  s.metalness = finish === 'fosco' ? 0.42 : 0.84;
}

/** Camuflagem digital mecha de blocos angulares em 3 tons derivados da cor da peça. */
function digitalCamo(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const g1 = 8;
  const g2 = 16;
  const h1 = hash2(Math.floor(u * g1) % g1, Math.floor(v * g1) % g1, seed + 101);
  const h2 = hash2(Math.floor(u * g2) % g2, Math.floor(v * g2) % g2, seed + 131);
  const pick = h1 * 0.68 + h2 * 0.32;
  const factor = pick < 0.34 ? 0.56 : pick < 0.68 ? 1.0 : 1.24;
  const grain = valueNoise(u * 64, v * 64, seed + 149, 64, 64);
  s.r = Math.min(1, base[0] * factor * (0.95 + grain * 0.1));
  s.g = Math.min(1, base[1] * factor * (0.95 + grain * 0.1));
  s.b = Math.min(1, base[2] * factor * (0.95 + grain * 0.1));
  s.height = (pick < 0.34 ? -0.1 : pick < 0.68 ? 0 : 0.1) + (grain - 0.5) * 0.08;
  const baseRough = finish === 'metalico' ? 0.36 : 0.72;
  s.roughness = baseRough + (pick < 0.34 ? 0.1 : -0.05);
  s.metalness = finish === 'metalico' ? 0.34 : 0.05;
}

/** Cerâmica polida limpa (estilo mecha de luxo / porcelana sintética). */
function smoothCeramic(s: Sample, u: number, v: number, base: Rgb, finish: Finish, seed: number): void {
  const sheen = fbm(u, v, 12, seed + 173, 2);
  s.r = base[0] * (0.985 + sheen * 0.03);
  s.g = base[1] * (0.985 + sheen * 0.03);
  s.b = base[2] * (0.985 + sheen * 0.03);
  s.height = (sheen - 0.5) * 0.04;
  s.roughness = finish === 'fosco' ? 0.45 : finish === 'metalico' ? 0.12 : 0.18;
  s.metalness = finish === 'metalico' ? 0.32 : 0.04;
}

export interface PbrWeathering {
  readonly desgaste: number;
  readonly ferrugem: number;
  readonly amassado: number;
}

export const ZERO_WEATHERING: PbrWeathering = { desgaste: 0, ferrugem: 0, amassado: 0 };

const RUST_DARK: Rgb = [0.23, 0.085, 0.03];
const RUST_MID: Rgb = [0.49, 0.19, 0.06];
const RUST_LIGHT: Rgb = [0.66, 0.34, 0.095];
const CHIP_METAL: Rgb = [0.76, 0.79, 0.83];

/** Crateras de impacto periódicas sem costura (Voronoi 3×3 toroidal): devolve depressão, borda levantada e centro. */
function dentField(u: number, v: number, grid: number, seed: number): { height: number; scuff: number } {
  const gx = u * grid;
  const gy = v * grid;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let height = 0;
  let scuff = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = ((ix + dx) % grid + grid) % grid;
      const cy = ((iy + dy) % grid + grid) % grid;
      // Somente ~60% das células têm um amassado para parecer impactos orgânicos e não grade regular.
      if (hash2(cx, cy, seed + 307) > 0.62) continue;
      const ox = ix + dx + 0.18 + hash2(cx, cy, seed + 311) * 0.64;
      const oy = iy + dy + 0.18 + hash2(cx, cy, seed + 313) * 0.64;
      const rx = 0.24 + hash2(cx, cy, seed + 317) * 0.22;
      const ry = 0.22 + hash2(cx, cy, seed + 331) * 0.24;
      const ddx = (gx - ox) / rx;
      const ddy = (gy - oy) / ry;
      const dist = Math.hypot(ddx, ddy);
      if (dist < 1.32) {
        const depth = 0.65 + hash2(cx, cy, seed + 337) * 0.55;
        if (dist < 1.0) {
          // Cavidade parabólica nítida (impacto de projétil / choque mecânico).
          const bowl = (1 - dist * dist) * (1 - dist * dist);
          height -= bowl * 1.15 * depth;
          scuff = Math.max(scuff, (1 - dist) * 0.85);
        }
        // Borda metálica empenada / levantada ao redor da cratera.
        const rim = gauss(dist - 1.02, 0.14);
        height += rim * 0.34 * depth;
      }
    }
  }
  return { height, scuff };
}

/** Aplica desgaste (lascas de tinta e riscos), ferrugem (oxidação porosa) e amassados (impactos no relevo) sem costura. */
function applyWeathering(s: Sample, u: number, v: number, seed: number, w: PbrWeathering): void {
  const wear = Math.min(1, Math.max(0, w.desgaste));
  const rust = Math.min(1, Math.max(0, w.ferrugem));
  const dent = Math.min(1, Math.max(0, w.amassado));

  // Proximidade das linhas de painel (bordas descascam e enferrujam primeiro na vida real!).
  const seamProx = Math.max(
    gauss(Math.min(wrapDist(u, 0.25), wrapDist(u, 0.75)), 0.045),
    gauss(Math.min(wrapDist(v, 0.25), wrapDist(v, 0.75)), 0.045),
  );

  // 1) AMASSADOS — crateras e vincos na chapa de armadura (relevo 3D forte + leve marca de choque).
  let dentScuff = 0;
  if (dent > 0.004) {
    const big = dentField(u, v, 4, seed + 401);
    const med = dentField(u, v, 7, seed + 509);
    const buckle = (fbm(u, v, 6, seed + 613, 3) - 0.5) * 0.55;
    s.height += (big.height * 0.95 + med.height * 0.52 + buckle * 0.45) * dent;
    dentScuff = Math.min(1, (big.scuff * 0.85 + med.scuff * 0.55) * dent);
    if (dentScuff > 0.02) {
      shade(s, 1 - dentScuff * 0.22);
      s.roughness = Math.min(1, s.roughness + dentScuff * 0.14);
    }
  }

  // 2) DESGASTE — tinta lascada revelando metal cru + arranhões multi-direcionais de batalha.
  let chipMask = 0;
  if (wear > 0.004) {
    const flakeNoise = fbm(u, v, 10, seed + 701, 4);
    const fineNoise = fbm(u, v, 28, seed + 733, 2);
    const edgeBias = seamProx * 0.34 + dentScuff * 0.24;
    const threshold = 0.84 - wear * 0.54;
    const rawChip = flakeNoise * 0.72 + fineNoise * 0.28 + edgeBias;
    chipMask = smoothstep(threshold, threshold + 0.09, rawChip) * Math.min(1, wear * 1.25);

    // Riscos cruzados (horizontal + diagonal) que atravessam a tinta.
    const sc1 = microScratches(u, v, 0.18 + wear * 0.58, seed + 751);
    const diagU = ((u + v * 0.5) % 1 + 1) % 1;
    const diagV = ((v - u * 0.35) % 1 + 1) % 1;
    const sc2 = microScratches(diagU, diagV, 0.12 + wear * 0.48, seed + 769);
    const scratch = Math.min(1, (sc1 + sc2 * 0.85) * (0.45 + wear * 0.95));

    // Escurecimento leve nas bordas antes da tinta lascar (borda de primer/sujeira).
    const grime = smoothstep(threshold - 0.12, threshold + 0.02, rawChip) * (1 - chipMask) * wear * 0.36;
    if (grime > 0.01) {
      shade(s, 1 - grime * 0.42);
      s.roughness = Math.min(1, s.roughness + grime * 0.24);
    }

    const metalExpose = Math.min(1, Math.max(chipMask, scratch * 0.92));
    if (metalExpose > 0.01) {
      const steelShade = 0.82 + fineNoise * 0.32;
      mix(s, [CHIP_METAL[0] * steelShade, CHIP_METAL[1] * steelShade, CHIP_METAL[2] * steelShade], metalExpose * 0.88);
      s.metalness = s.metalness + (0.86 - s.metalness) * metalExpose * 0.9;
      s.roughness = s.roughness + (0.34 - s.roughness) * metalExpose * 0.75;
      s.height -= chipMask * 0.22 + scratch * 0.28;
    }
  }

  // 3) FERRUGEM — manchas orgânicas de óxido poroso em 3 tons, foscas e ásperas.
  if (rust > 0.004) {
    const macro = fbm(u, v, 6, seed + 809, 4);
    const detail = fbm(u, v, 24, seed + 827, 3);
    const grit = valueNoise(u * 96, v * 96, seed + 853, 96, 96);
    const anchor = seamProx * 0.24 + chipMask * 0.22 + dentScuff * 0.18;
    const rustThresh = 0.84 - rust * 0.66;
    const rustField = macro * 0.68 + detail * 0.32 + anchor;
    const rustMask = smoothstep(rustThresh, rustThresh + 0.14, rustField) * Math.min(1, rust * 1.18);

    if (rustMask > 0.01) {
      const tone = detail * 0.65 + grit * 0.35;
      const rCol: Rgb =
        tone < 0.38
          ? [
              RUST_DARK[0] + (RUST_MID[0] - RUST_DARK[0]) * (tone / 0.38),
              RUST_DARK[1] + (RUST_MID[1] - RUST_DARK[1]) * (tone / 0.38),
              RUST_DARK[2] + (RUST_MID[2] - RUST_DARK[2]) * (tone / 0.38),
            ]
          : [
              RUST_MID[0] + (RUST_LIGHT[0] - RUST_MID[0]) * ((tone - 0.38) / 0.62),
              RUST_MID[1] + (RUST_LIGHT[1] - RUST_MID[1]) * ((tone - 0.38) / 0.62),
              RUST_MID[2] + (RUST_LIGHT[2] - RUST_MID[2]) * ((tone - 0.38) / 0.62),
            ];
      mix(s, rCol, rustMask * 0.94);
      // Óxido de ferro é bem fosco, não-metálico e cheio de micro-corrosão porosa.
      s.roughness = s.roughness + (0.93 - s.roughness) * rustMask * 0.92;
      s.metalness = s.metalness * (1 - rustMask * 0.9);
      s.height += ((grit - 0.5) * 0.46 + (detail - 0.5) * 0.34 - 0.08) * rustMask;
    }
  }
}

const NORMAL_STRENGTH: Readonly<Record<MaterialRegion, number>> = { placa: 1.0, junta: 1.0, acento: 1.15, emissivo: 0 };

const byte = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 255);

/** Assa os mapas PBR de uma região (com suporte a presets de textura procedural e intemperismo). Determinístico. */
export function bakeRegionMaps(
  region: MaterialRegion,
  finish: Finish,
  hex: string,
  seed = 1,
  size = MATERIAL_MAP_SIZE,
  preset: PbrTexturePresetId = 'padrao',
  weathering: PbrWeathering = ZERO_WEATHERING,
  paintPattern: PaintPattern = 'solido',
  accentHex?: string,
): MaterialMaps {
  const base = parseHex(hex);
  const secondary: Rgb = accentHex
    ? parseHex(accentHex)
    : [base[0] * 0.42, base[1] * 0.44, base[2] * 0.48];
  const usePattern = region === 'placa' && paintPattern !== 'solido';
  const count = size * size;
  const baseColor = new Uint8ClampedArray(count * 4);
  const normal = new Uint8ClampedArray(count * 4);
  const metallicRoughness = new Uint8ClampedArray(count * 4);
  const roughnessDetail = new Uint8ClampedArray(count * 4);
  const heights = new Float32Array(count);
  const rawRough = new Float32Array(count);
  const s: Sample = { r: 0, g: 0, b: 0, height: 0, roughness: 0.5, metalness: 0 };
  const hasWeather =
    region !== 'emissivo' &&
    (weathering.desgaste > 0.004 || weathering.ferrugem > 0.004 || weathering.amassado > 0.004);
  let roughSum = 0;

  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const sampleBase: Rgb = usePattern ? samplePaintPattern(paintPattern, u, v, base, secondary, seed) : base;
      if (region === 'emissivo') {
        emitter(s, u, v, base);
      } else if (preset === 'fibra_carbono') {
        carbonFiber(s, u, v, sampleBase, finish);
      } else if (preset === 'aco_escovado') {
        brushedMetal(s, u, v, sampleBase, finish, seed);
      } else if (preset === 'hex_tatico') {
        hexTactical(s, u, v, sampleBase, finish, seed);
      } else if (preset === 'metal_martelado') {
        hammeredMetal(s, u, v, sampleBase, finish, seed);
      } else if (preset === 'camuflagem') {
        digitalCamo(s, u, v, sampleBase, finish, seed);
      } else if (preset === 'ceramica') {
        smoothCeramic(s, u, v, sampleBase, finish, seed);
      } else if (region === 'placa') {
        paintedArmor(s, u, v, sampleBase, finish, seed);
      } else if (region === 'acento') {
        texturedPolymer(s, u, v, base, finish, seed);
      } else {
        brushedMetal(s, u, v, base, finish, seed);
      }
      if (hasWeather) {
        applyWeathering(s, u, v, seed, weathering);
      }
      const i = y * size + x;
      heights[i] = s.height;
      const clampedRough = Math.min(1, Math.max(0.04, s.roughness));
      rawRough[i] = clampedRough;
      roughSum += clampedRough;
      baseColor[i * 4] = byte(s.r);
      baseColor[i * 4 + 1] = byte(s.g);
      baseColor[i * 4 + 2] = byte(s.b);
      baseColor[i * 4 + 3] = 255;
      metallicRoughness[i * 4] = 255;
      metallicRoughness[i * 4 + 1] = byte(clampedRough);
      metallicRoughness[i * 4 + 2] = byte(s.metalness);
      metallicRoughness[i * 4 + 3] = 255;
    }
  }

  // Mapa de micro-variação normalizado em torno de 0.92 para multiplicar o slider de rugosidade preservando textura!
  const roughMean = Math.max(0.04, roughSum / count);
  for (let i = 0; i < count; i += 1) {
    const delta = (rawRough[i]! - roughMean) * (hasWeather ? 0.85 : 0.65);
    const vByte = byte(Math.min(1, Math.max(hasWeather ? 0.45 : 0.68, 0.92 + delta)));
    roughnessDetail[i * 4] = vByte;
    roughnessDetail[i * 4 + 1] = vByte;
    roughnessDetail[i * 4 + 2] = vByte;
    roughnessDetail[i * 4 + 3] = 255;
  }

  // Normais pela diferença central da altura, dando a volta na borda para o ladrilho não ter costura.
  const baseStrength = region === 'emissivo' ? 0 : preset === 'ceramica' ? 0.5 : NORMAL_STRENGTH[region];
  const strength = hasWeather
    ? baseStrength * (1 + weathering.amassado * 0.95 + weathering.ferrugem * 0.38 + weathering.desgaste * 0.25)
    : baseStrength;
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
  return { size, baseColor, normal, metallicRoughness, roughnessDetail };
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
