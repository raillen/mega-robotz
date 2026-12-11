// Peças de corpo: cabeça, tronco, perna e costas (acessório).
// A forma vem do MOTIVO da família (src/model/motifs.ts): coroa, olhos, máscara, peito, pernas e costas.
// Cada subcomponente entra profundamente na malha-mãe (via probeSurface ou sobreposição estrutural >= 8 mm)
// para garantir peças 100% sólidas, zero peças flutuantes e estética fiel a Medabots / Medarot R.

import { normalize, pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, pushPolygon, type MeshBuilder } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity, Vec3 } from '../../model/contract.ts';
import { motif, type MotifTraits } from '../../model/motifs.ts';
import { addPoint, attachCenter, frontZ as surfaceFrontZ, probeSurface, sides, sideX, topY, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';
import { buildHover, buildMultiLeg, buildTreads, buildWheel } from './locomotion.ts';

export interface BodyBuildOptions {
  readonly model: PartModel;
  readonly rarity: Rarity;
  readonly rng: DeterministicRng;
}

/** Cabeça e tronco variam menos que os membros: um tórax fino demais some na câmera isométrica. */
function softBulk(bulk: number): number {
  return 1 + (bulk - 1) * 0.4;
}

/** Limite lateral da coroa (o envelope da cabeça vai até 0,16 m). */
const CROWN_MAX_X = 0.138;

function clampX(x: number): number {
  return Math.max(-CROWN_MAX_X, Math.min(CROWN_MAX_X, x));
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

interface SkullSpec {
  /** Centro da cabeça em X. A hidra tem duas, lado a lado. */
  readonly cx: number;
  /** Escala da cabeça (1 = cabeça única). */
  readonly scale: number;
  readonly eyeId: string;
  readonly napeId: string;
  /** Lado de fora da cabeça na hidra (-1 ou 1); 0 = cabeça única. */
  readonly outerSide: -1 | 0 | 1;
}

/** Cabeça: origem no pescoço. O crânio vai até ~0,25 m; a coroa pode subir até 0,44 m. */
export function buildHead(sketch: PartSketch, options: BodyBuildOptions): void {
  const m = motif(options.model.familia);
  if (m.cabecas === 2) {
    // Duas cabeças afastadas, com um vão entre elas: precisa ler como "duas" de longe.
    buildSkull(sketch, options, m, { cx: -0.088, scale: 0.55, eyeId: 'olho', napeId: 'nuca', outerSide: -1 });
    buildSkull(sketch, options, m, { cx: 0.088, scale: 0.55, eyeId: 'olho_2', napeId: 'nuca_2', outerSide: 1 });
    // Canga blindada do pescoço ligando as duas cabeças ao encaixe central (zero vão).
    pushCylinder(sketch.regions.junta, { center: [0, 0.036, 0], length: 0.206, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 8), axis: 'x' });
    pushCylinder(sketch.regions.junta, { center: [0, 0.028, 0], length: 0.056, radiusBottom: 0.044, radiusTop: 0.038, sides: sides(sketch, 8) });
    if (sketch.lod === 0) {
      pushBand(sketch.regions.acento, [0, 0.022, 0], 0.048, 0.016);
    }
    return;
  }
  buildSkull(sketch, options, m, { cx: 0, scale: 1, eyeId: 'olho', napeId: 'nuca', outerSide: 0 });
}

function buildSkull(sketch: PartSketch, options: BodyBuildOptions, m: MotifTraits, spec: SkullSpec): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = softBulk(familyBulk(model.familia, model.peso));
  const { cx, scale } = spec;
  const twin = spec.outerSide !== 0;

  // Pescoço mecânico afundado dentro do crânio e colarinho de proteção.
  const neck = Math.max(0.76, scale);
  pushCylinder(sketch.regions.junta, { center: [cx, 0.035, 0], length: 0.07, radiusBottom: 0.046 * neck, radiusTop: 0.042 * neck, sides: sides(sketch, twin ? 6 : 10) });
  if (!twin && sketch.lod < 2) {
    pushCylinder(sketch.regions.acento, { center: [cx, 0.046, -0.004], length: 0.022, radiusBottom: 0.058, radiusTop: 0.054, sides: sides(sketch, 10) });
  }

  // Cabeça esculpida estilo Medarot R: maxilar blindado + cúpula de capacete + aba frontal.
  const skullW = Math.min(0.282 * scale, (m.esguio ? 0.228 : 0.26) * bulk * rng.nextRange(0.95, 1.05) * scale, twin ? 2 * (0.148 - Math.abs(cx)) : 1);
  const skullD = (m.esguio ? 0.238 : 0.262) * (twin ? 0.85 : 1);
  const skullBottom = 0.052;
  const skullTop = twin ? 0.22 : m.esguio ? 0.262 : 0.258;
  const domeBase = skullBottom + (skullTop - skullBottom) * 0.48;

  pushFrustum(sketch.regions.placa, {
    center: [cx, (skullBottom + domeBase + 0.022) / 2, 0],
    length: domeBase + 0.022 - skullBottom,
    bottom: [skullW * 0.8, skullD * 0.86],
    top: [skullW, skullD],
  });
  pushEllipsoid(sketch.regions.placa, {
    center: [cx, domeBase, -0.004],
    radii: [skullW / 2, skullTop - domeBase, skullD / 2 + 0.004],
    dome: true,
    exponent: m.esguio ? 0.82 : 0.68,
  });

  // Placas de bochecha / capacete em camada (LOD0) para quebrar o aspecto de "ovo liso".
  if (!twin && sketch.lod === 0) {
    const cheekY = skullBottom + 0.055;
    for (const side of [-1, 1]) {
      const sx = sideX(sketch, side, cheekY, 0.015, cx + side * skullW * 0.46, ['placa']);
      const cxCheek = Math.max(-0.146, Math.min(0.146, sx - side * 0.008));
      pushFrustum(sketch.regions.placa, {
        center: [cxCheek, cheekY, 0.012],
        length: 0.072,
        bottom: [0.026, skullD * 0.46],
        top: [0.022, skullD * 0.56],
      });
    }
    // Aba de capacete acima do visor (testa)
    const browY = skullBottom + (skullTop - skullBottom) * 0.68;
    const browZ = surfaceFrontZ(sketch, cx, browY, skullD / 2, ['placa']) - 0.008;
    pushFrustum(sketch.regions.placa, {
      center: [cx, browY, browZ + 0.01],
      length: 0.028,
      bottom: [skullW * 0.72, 0.028],
      top: [skullW * 0.62, 0.024],
    });
  }

  const visorY = skullBottom + (skullTop - skullBottom) * 0.54;
  // Frente real do rosto: detalhes encostam e afundam 6 mm para conexão perfeita.
  const faceAt = (x: number, y: number): number => surfaceFrontZ(sketch, x, y, skullD / 2, ['placa']) - 0.006;
  const frontZ = faceAt(cx, visorY);
  const eyeZ = buildEyes(sketch, m, cx, skullW, visorY, frontZ, scale, faceAt);
  addPoint(sketch, spec.eyeId, [cx, visorY, eyeZ], [0, 0, 1]);

  buildMask(sketch, m, cx, skullW, skullBottom, visorY, faceAt);
  buildCrown(sketch, m, cx, skullW, skullD, skullTop, visorY, frontZ, scale, faceAt);

  if (!twin && m.coroa !== 'chifres_curvos') {
    // Orelhas mecânicas em disco com aro duplo: assinatura dos capacetes Medabots.
    const earR = m.esguio ? 0.036 : 0.045;
    for (const side of [-1, 1]) {
      const hitX = sideX(sketch, side, visorY - 0.01, -0.012, cx + side * skullW / 2, ['placa']);
      const earX = Math.min(Math.abs(hitX - cx) + 0.003, 0.14 - Math.abs(cx));
      // Cilindro base bem afundado na lateral do crânio.
      pushCylinder(sketch.regions.acento, {
        center: [cx + side * (earX - 0.002), visorY - 0.01, -0.012],
        length: 0.03,
        radiusBottom: earR,
        radiusTop: earR * 0.84,
        sides: sides(sketch, 12),
        axis: 'x',
      });
      // Rotor central metálico encaixado no disco da orelha.
      pushCylinder(sketch.regions.junta, {
        center: [cx + side * Math.min(earX + 0.01, 0.148), visorY - 0.01, -0.012],
        length: 0.014,
        radiusBottom: earR * 0.5,
        radiusTop: earR * 0.45,
        sides: sides(sketch, 10),
        axis: 'x',
      });
    }
  }

  // Detalhes de raridade nas laterais do capacete, ancorados com probeSurface.
  const stripeSides = spec.outerSide === 0 ? [-1, 1] : [spec.outerSide];
  for (let i = 0; i < Math.min(level, twin ? 1 : 2); i += 1) {
    for (const side of stripeSides) {
      const y = skullBottom + 0.034 + i * 0.034;
      const at = attachCenter(sketch, [cx + side * 0.4, y, -0.014], [-side, 0, 0], 0.014, [cx + side * (skullW / 2 - 0.002), y, -0.014], 0.72, ['placa']);
      const clampedX = Math.max(-0.152, Math.min(0.152, at[0]));
      pushBox(sketch.regions.acento, [clampedX, at[1], at[2]], [0.014, 0.015, skullD * 0.36]);
    }
  }
  addPoint(sketch, spec.napeId, [cx, visorY, -skullD / 2], [0, 0, -1], true);
}

/** Olhos com moldura óptica escura (junta) + lente emissiva para contraste nítido. */
function buildEyes(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  visorY: number,
  frontZ: number,
  scale: number,
  faceAt: (x: number, y: number) => number,
): number {
  const glow = sketch.regions.emissivo;
  const dark = sketch.regions.junta;
  const hi = sketch.lod < 2;
  switch (m.olhos) {
    case 'visor': {
      const vw = skullW * (m.esguio ? 0.56 : 0.74);
      const vh = m.esguio ? 0.032 : 0.028;
      if (hi) pushBox(dark, [cx, visorY, frontZ + 0.004], [vw + 0.016, vh + 0.012, 0.018]);
      pushBox(glow, [cx, visorY, frontZ + 0.01], [vw, vh, 0.014]);
      return frontZ + 0.017;
    }
    case 'fenda': {
      const vw = skullW * 0.68;
      if (hi) {
        pushBox(dark, [cx, visorY, frontZ + 0.003], [vw + 0.014, 0.022, 0.016]);
        pushBox(dark, [cx, visorY - 0.028, frontZ + 0.003], [0.022, 0.054, 0.016]);
      }
      pushBox(glow, [cx, visorY, frontZ + 0.009], [vw, 0.012, 0.012]);
      pushBox(glow, [cx, visorY - 0.028, frontZ + 0.009], [0.012, 0.048, 0.012]);
      return frontZ + 0.015;
    }
    case 'olhos_duplos': {
      if (hi) pushBox(dark, [cx, visorY, frontZ + 0.003], [skullW * 0.8, 0.036, 0.018]);
      for (const side of [-1, 1]) {
        const x0 = cx + side * 0.016;
        const x1 = cx + side * skullW * 0.39;
        const z0 = faceAt(x0, visorY - 0.007) + 0.009;
        const z1 = faceAt(x1, visorY + 0.012) + 0.009;
        pushBeam(glow, [x0, visorY - 0.007, z0], [x1, visorY + 0.012, z1], [0.03, 0.014], [0.016, 0.014]);
      }
      return frontZ + 0.016;
    }
    case 'olhos_compostos': {
      const r = skullW * 0.165;
      for (const side of [-1, 1]) {
        const ex = cx + side * skullW * 0.28;
        const ez = faceAt(ex, visorY);
        if (hi) pushCylinder(dark, { center: [ex, visorY, ez + 0.002], length: 0.024, radiusBottom: r * 1.15, radiusTop: r * 1.05, sides: sides(sketch, 8), axis: 'z' });
        pushCylinder(glow, { center: [ex, visorY, ez + 0.009], length: 0.026, radiusBottom: r, radiusTop: r * 0.78, sides: sides(sketch, 8), axis: 'z' });
      }
      return frontZ + 0.022;
    }
    case 'monoolho': {
      const r = 0.032 * Math.max(0.8, scale);
      pushCylinder(dark, { center: [cx, visorY, frontZ + 0.004], length: 0.022, radiusBottom: r * 1.38, radiusTop: r * 1.28, sides: sides(sketch, 10), axis: 'z' });
      pushCylinder(glow, { center: [cx, visorY, frontZ + 0.012], length: 0.018, radiusBottom: r, radiusTop: r * 0.82, sides: sides(sketch, 10), axis: 'z' });
      return frontZ + 0.021;
    }
  }
}

/** Parte inferior do rosto: focinho, bico ou mandíbula, sempre enraizados dentro do crânio. */
function buildMask(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  skullBottom: number,
  visorY: number,
  faceAt: (x: number, y: number) => number,
): void {
  const { regions } = sketch;
  switch (m.mascara) {
    case 'liso': {
      // Queixeira discreta (plate de queixo estilo Gundam/Medabot) no LOD0.
      if (sketch.lod === 0 && skullW > 0.16) {
        const cz = faceAt(cx, skullBottom + 0.028);
        pushFrustum(regions.acento, {
          center: [cx, skullBottom + 0.026, cz + 0.006],
          length: 0.032,
          bottom: [skullW * 0.24, 0.018],
          top: [skullW * 0.34, 0.022],
        });
      }
      return;
    }
    case 'focinho': {
      // Focinho profundamente encaixado (entra 15 mm no rosto) e nariz cravado na ponta (nunca flutua!).
      const snoutY = skullBottom + 0.04;
      const fz = faceAt(cx, snoutY);
      const snoutLen = 0.072;
      const snoutCenterZ = fz + snoutLen / 2 - 0.012;
      pushFrustum(regions.placa, {
        center: [cx, snoutY, snoutCenterZ],
        length: snoutLen,
        axis: 'z',
        bottom: [skullW * 0.56, 0.064],
        top: [skullW * 0.38, 0.044],
      });
      if (skullW > 0.14) {
        // Nariz cravado 8 mm dentro da ponta do focinho.
        const noseZ = snoutCenterZ + snoutLen / 2 - 0.004;
        pushBox(regions.junta, [cx, snoutY + 0.01, noseZ], [skullW * 0.24, 0.022, 0.016]);
      }
      return;
    }
    case 'bico': {
      // Bico de ave de rapina com mandíbula superior curva e inferior curta.
      const fz = faceAt(cx, visorY - 0.024);
      pushBeam(regions.acento, [cx, visorY - 0.022, fz - 0.014], [cx, visorY - 0.072, Math.min(0.205, fz + 0.082)], [skullW * 0.48, 0.048], [0.008, 0.008]);
      if (sketch.lod < 2) {
        pushBeam(regions.junta, [cx, visorY - 0.05, fz - 0.01], [cx, visorY - 0.064, Math.min(0.19, fz + 0.052)], [skullW * 0.32, 0.024], [0.006, 0.006]);
      }
      return;
    }
    case 'mandibula': {
      // Mandíbula escura blindada e presas nascendo de dentro dela.
      const jawY = skullBottom + 0.032;
      const fz = faceAt(cx, jawY);
      pushBox(regions.junta, [cx, jawY, fz + 0.006], [skullW * 0.62, 0.052, 0.024]);
      for (const side of [-1, 1]) {
        const fx = cx + side * skullW * 0.21;
        pushBeam(regions.acento, [fx, jawY + 0.008, fz + 0.008], [cx + side * skullW * 0.17, skullBottom - 0.016, fz + 0.02], [0.022, 0.018], [0.003, 0.003]);
      }
      return;
    }
  }
}

/** Coroa: traço principal da silhueta da cabeça, sempre enraizada fundo na cúpula. */
function buildCrown(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  skullD: number,
  top: number,
  visorY: number,
  frontZ: number,
  scale: number,
  faceAt: (x: number, y: number) => number,
): void {
  const accent = sketch.regions.acento;
  const at = (x: number, y: number, z: number): Vec3 => [clampX(cx + x), Math.min(0.432, y), Math.max(-0.17, Math.min(0.21, z))];
  // Raiz afundada 16 mm no topo real do capacete naquele (x, z).
  const root = (x: number, z: number): Vec3 => {
    const rx = clampX(cx + x);
    return [rx, topY(sketch, rx, z, top, ['placa']) - 0.016, z];
  };

  switch (m.coroa) {
    case 'nenhuma':
      if (scale >= 1) {
        const domeY = topY(sketch, cx, -0.01, top, ['placa']);
        pushFrustum(accent, { center: [cx, domeY + 0.002, -0.01], length: 0.024, bottom: [skullW * 0.72, skullD * 0.72], top: [skullW * 0.48, skullD * 0.52] });
      }
      pushBox(accent, [cx, visorY + 0.028 * scale, faceAt(cx, visorY + 0.028 * scale) + 0.006], [skullW * 0.78, 0.016, 0.018]);
      return;
    case 'antenas':
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.24, -0.018);
        const pMid = at(side * skullW * 0.38, top + 0.048, -0.005);
        const pTip = at(side * skullW * 0.5, top + 0.11, 0.012);
        pushCylinder(sketch.regions.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.016, radiusTop: 0.013, sides: sides(sketch, 6) });
        pushBeam(accent, p0, pMid, [0.02, 0.02], [0.013, 0.013]);
        pushBeam(accent, pMid, pTip, [0.013, 0.013], [0.004, 0.004]);
      }
      return;
    case 'crista': {
      const crestBase = topY(sketch, cx, -0.01, top, ['placa']) - 0.014;
      pushFrustum(accent, { center: [cx, crestBase + 0.032, -0.01], length: 0.064, bottom: [0.034, skullD * 0.78], top: [0.016, skullD * 0.48] });
      return;
    }
    case 'chifre': {
      // Chifre de besouro-rinoceronte (estilo Metabee/Kabuto): base robusta + haste + ponta bifurcada.
      const p0 = root(0, frontZ - 0.042);
      const p1 = at(0, top + 0.075, frontZ + 0.014);
      const p2 = at(0, top + 0.15, frontZ - 0.006);
      pushBeam(accent, p0, p1, [0.084, 0.07], [0.056, 0.048]);
      pushBeam(accent, p1, p2, [0.056, 0.048], [0.036, 0.032]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [p2[0], p2[1] - 0.012, p2[2]], at(side * 0.04, top + 0.178, frontZ - 0.036), [0.032, 0.028], [0.003, 0.003]);
      }
      return;
    }
    case 'pincas':
      // Pinças de besouro-veado (estilo Rokusho/Kuwagata) com dente interno.
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.26, frontZ - 0.036);
        const p1 = at(side * skullW * 0.54, top + 0.07, frontZ + 0.012);
        const p2 = at(side * skullW * 0.28, top + 0.152, frontZ + 0.028);
        pushBeam(accent, p0, p1, [0.036, 0.032], [0.03, 0.026]);
        pushBeam(accent, p1, p2, [0.03, 0.026], [0.006, 0.01]);
        const toothRoot = lerp3(p1, p2, 0.22);
        pushBeam(accent, toothRoot, at(side * skullW * 0.34, toothRoot[1] - 0.01, toothRoot[2]), [0.02, 0.016], [0.002, 0.002]);
      }
      return;
    case 'chifres_curvos':
      // Dois chifres enraizados profundamente nas têmporas via sideX, com colarinho metálico na raiz.
      for (const side of [-1, 1]) {
        const rootY = top - 0.048;
        const sx = sideX(sketch, side, rootY, -0.005, cx + side * skullW * 0.44, ['placa']);
        const p0: Vec3 = [sx - side * 0.018, rootY, -0.005];
        const p1 = at(side * (skullW * 0.5 + 0.042), top - 0.008, -0.014);
        const p2 = at(side * (skullW * 0.5 + 0.052), top + 0.072, -0.038);
        const p3 = at(side * (skullW * 0.5 + 0.028), top + 0.138, -0.072);
        pushCylinder(sketch.regions.junta, { center: [sx - side * 0.004, rootY + 0.006, -0.006], length: 0.028, radiusBottom: 0.026, radiusTop: 0.024, sides: sides(sketch, 8), axis: 'x' });
        pushBeam(accent, p0, p1, [0.042, 0.04], [0.034, 0.034]);
        pushBeam(accent, p1, p2, [0.034, 0.034], [0.022, 0.022]);
        pushBeam(accent, p2, p3, [0.022, 0.022], [0.003, 0.003]);
      }
      return;
    case 'crista_v': {
      // V-fin de herói montado num soquete blindado na testa + gema central emissiva.
      const mountY = visorY + 0.032;
      const mountZ = faceAt(cx, mountY);
      pushBox(sketch.regions.junta, [cx, mountY, mountZ + 0.005], [0.038, 0.028, 0.02]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [cx + side * 0.006, mountY, mountZ + 0.008], at(side * 0.115, top + 0.095, mountZ - 0.016), [0.028, 0.014], [0.006, 0.008]);
      }
      pushBox(sketch.regions.emissivo, [cx, mountY + 0.002, mountZ + 0.014], [0.02, 0.02, 0.01]);
      return;
    }
    case 'orelhas':
      // Orelhas lupinas pontudas com base larga e cavidade interna escura.
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, -0.02);
        const pTip = at(side * skullW * 0.42, top + 0.105, -0.044);
        pushBeam(accent, p0, pTip, [0.068, 0.034], [0.004, 0.004]);
        if (sketch.lod === 0) {
          pushBeam(sketch.regions.junta, [p0[0], p0[1] + 0.012, p0[2] + 0.01], [pTip[0], pTip[1] - 0.025, pTip[2] + 0.012], [0.036, 0.016], [0.003, 0.003]);
        }
      }
      return;
    case 'pluma': {
      // Elmo com crista longa enraizada no topo e pluma saindo DE DENTRO da crista.
      const crestBase = topY(sketch, cx, 0, top, ['placa']) - 0.016;
      pushFrustum(accent, { center: [cx, crestBase + 0.024, -0.008], length: 0.048, bottom: [0.032, skullD * 0.86], top: [0.022, skullD * 0.78] });
      const p0: Vec3 = [cx, crestBase + 0.032, -skullD * 0.3];
      const p1: Vec3 = [cx, top - 0.012, -skullD * 0.5 - 0.02];
      const p2: Vec3 = [cx, top - 0.075, Math.max(-0.17, -skullD * 0.5 - 0.032)];
      pushBeam(accent, p0, p1, [0.034, 0.046], [0.026, 0.04]);
      pushBeam(accent, p1, p2, [0.026, 0.04], [0.01, 0.022]);
      return;
    }
  }
}

/** Tronco: origem na cintura, cresce em +Y até 0,50 m. Peito blindado em camadas e cintura articulada. */
export function buildTorso(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = softBulk(familyBulk(model.familia, model.peso));

  // Quadril blindado (saia pélvica) + flaps laterais.
  const hipW = Math.min(0.28, 0.24 * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, 0.056, 0.004],
    length: 0.112,
    bottom: [hipW * 0.86, 0.156],
    top: [hipW, 0.172],
  });
  if (sketch.lod === 0) {
    // Saias laterais da cintura (estilo Gundam / Medabot), enraizadas no quadril.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.placa, {
        center: [side * Math.min(0.148, hipW * 0.5 + 0.006), 0.048, 0.004],
        length: 0.088,
        bottom: [0.036, 0.12],
        top: [0.03, 0.105],
      });
    }
  }

  // Coluna central robusta + anéis abdominais sobrepostos (sem vãos!) + pistões hidráulicos laterais.
  pushCylinder(sketch.regions.junta, { center: [0, 0.145, -0.008], length: 0.19, radiusBottom: 0.054, radiusTop: 0.054, sides: sides(sketch, 10) });
  for (let i = 0; i < 3; i += 1) {
    pushCylinder(sketch.regions.junta, {
      center: [0, 0.112 + i * 0.031, -0.006],
      length: 0.034,
      radiusBottom: 0.072 - i * 0.002,
      radiusTop: 0.068 - i * 0.002,
      sides: sides(sketch, 14),
    });
  }
  if (sketch.lod < 2) {
    for (const side of [-1, 1]) {
      pushCylinder(sketch.regions.acento, { center: [side * 0.066, 0.145, 0.018], length: 0.145, radiusBottom: 0.015, radiusTop: 0.015, sides: sides(sketch, 6) });
    }
  }

  // Tórax principal: silhueta em V heróica.
  const chestBottom = 0.195;
  const chestTop = 0.468;
  const chestTopW = Math.min(0.348, (m.esguio ? 0.302 : 0.334) * bulk * rng.nextRange(0.96, 1.04));
  const chestD = Math.min(0.268, (m.esguio ? 0.205 : 0.242) * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, (chestBottom + chestTop) / 2, 0],
    length: chestTop - chestBottom,
    bottom: [chestTopW * (m.esguio ? 0.62 : 0.78), chestD * 0.85],
    top: [chestTopW, chestD],
  });

  // Frente e verso reais do tronco (via probeSurface) para cravar todos os detalhes sem vão.
  const frontAt = (y: number, x = 0): number => {
    const t = Math.max(0, Math.min(1, (y - chestBottom) / (chestTop - chestBottom)));
    return surfaceFrontZ(sketch, x, y, (chestD * (0.85 + 0.15 * t)) / 2, ['placa']) - 0.005;
  };
  const backAt = (y: number, x = 0): number => {
    const hit = probeSurface(sketch, [x, y, -2], [0, 0, 1], ['placa']);
    return (hit?.[2] ?? -chestD / 2) + 0.005;
  };

  // Placas peitorais esculpidas (LOD0) dando volume de armadura de mecha ao tronco.
  if (sketch.lod === 0) {
    const pecY = chestBottom + (chestTop - chestBottom) * 0.62;
    for (const side of [-1, 1]) {
      const px = side * chestTopW * 0.24;
      const pz = frontAt(pecY, px);
      pushFrustum(sketch.regions.placa, {
        center: [px, pecY, Math.min(0.132, pz + 0.008)],
        length: 0.125,
        bottom: [chestTopW * 0.3, 0.028],
        top: [chestTopW * 0.35, 0.032],
      });
    }
    // Golas de clavícula blindadas nas laterais do pescoço.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.placa, {
        center: [side * chestTopW * 0.24, chestTop + 0.008, -0.004],
        length: 0.036,
        bottom: [chestTopW * 0.24, chestD * 0.56],
        top: [chestTopW * 0.18, chestD * 0.44],
      });
    }
  }

  // Placa da virilha: sondada na frente real do quadril para nunca flutuar.
  const groinZ = surfaceFrontZ(sketch, 0, 0.056, 0.08, ['placa']) - 0.006;
  pushFrustum(sketch.regions.acento, { center: [0, 0.056, groinZ + 0.009], length: 0.086, bottom: [0.052, 0.022], top: [0.092, 0.024] });

  // Colarinho do pescoço (encaixe da cabeça, até y = 0.495 dentro do envelope 0.50).
  pushFrustum(sketch.regions.acento, {
    center: [0, chestTop + 0.012, -0.005],
    length: 0.034,
    bottom: [chestTopW * 0.48, chestD * 0.58],
    top: [chestTopW * 0.36, chestD * 0.46],
  });

  // Tampa da medalha nas costas (assinatura Medabots), sondada na face traseira real do peito!
  const hatchY = chestBottom + (chestTop - chestBottom) * 0.6;
  const backZ = backAt(hatchY, 0);
  pushCylinder(sketch.regions.acento, {
    center: [0, hatchY, Math.max(-0.128, backZ - 0.005)],
    length: 0.024,
    radiusBottom: 0.058,
    radiusTop: 0.052,
    sides: sides(sketch, 16),
    axis: 'z',
  });
  pushCylinder(sketch.regions.junta, {
    center: [0, hatchY, Math.max(-0.134, backZ - 0.012)],
    length: 0.012,
    radiusBottom: 0.036,
    radiusTop: 0.034,
    sides: sides(sketch, 12),
    axis: 'z',
  });

  // Motivo do peito (com moldura escura de encaixe + núcleo brilhante).
  const hi = sketch.lod < 2;
  let coreY = chestBottom + (chestTop - chestBottom) * 0.6;
  switch (m.peito) {
    case 'nucleo': {
      const fz = frontAt(coreY);
      const cw = m.esguio ? 0.056 : 0.074;
      const ch = m.esguio ? 0.074 : 0.056;
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.132, fz + 0.004)], [cw + 0.016, ch + 0.016, 0.018]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.138, fz + 0.01)], [cw, ch, 0.014]);
      break;
    }
    case 'v': {
      const y0 = chestBottom + 0.07;
      const y1 = chestTop - 0.012;
      pushBeam(sketch.regions.acento, [0, y0, frontAt(y0) + 0.007], [0, y1, frontAt(y1) + 0.007], [0.034, 0.018], [chestTopW * 0.76, 0.018]);
      coreY = y0 + 0.055;
      const cz = frontAt(coreY);
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.134, cz + 0.008)], [0.052, 0.052, 0.016]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.141, cz + 0.013)], [0.038, 0.038, 0.012]);
      break;
    }
    case 'emblema': {
      const cz = frontAt(coreY);
      pushCylinder(sketch.regions.acento, { center: [0, coreY, Math.min(0.132, cz + 0.007)], length: 0.022, radiusBottom: 0.066, radiusTop: 0.058, sides: 6, axis: 'z' });
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.141, cz + 0.016)], [0.044, 0.044, 0.012]);
      break;
    }
    case 'grade': {
      for (let i = 0; i < (hi ? 3 : 2); i += 1) {
        const y = chestBottom + 0.05 + i * 0.036;
        pushBox(sketch.regions.junta, [0, y, Math.min(0.134, frontAt(y) + 0.006)], [chestTopW * 0.54, 0.016, 0.018]);
      }
      coreY = chestTop - 0.068;
      const cz = frontAt(coreY);
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.134, cz + 0.004)], [0.074, 0.048, 0.016]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.14, cz + 0.01)], [0.06, 0.034, 0.012]);
      break;
    }
  }
  addPoint(sketch, 'nucleo', [0, coreY, Math.min(0.148, frontAt(coreY) + 0.02)], [0, 0, 1], true);

  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const y = chestTop - 0.052 - Math.floor(i / 2) * 0.062;
    const x = side * chestTopW * 0.34;
    const fz = frontAt(y, x);
    pushBox(sketch.regions.acento, [x, y, Math.min(0.138, fz + 0.006)], [chestTopW * 0.16, 0.025, 0.016]);
  }
}

/** Perna bípede: origem no quadril, convenção do lado esquerdo, desce em -Y até o chão (-0,95 m). */
export function buildLeg(sketch: PartSketch, options: BodyBuildOptions): void {
  switch (options.model.locomocao) {
    case 'esteira':
      return buildTreads(sketch, options);
    case 'rodas':
      return buildWheel(sketch, options);
    case 'flutuante':
      return buildHover(sketch, options);
    case 'multipernas':
      return buildMultiLeg(sketch, options);
    default:
      break;
  }
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const slim = m.perna !== 'blindada';
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const axisX = 0.004;

  // Quadril: junta esférica robusta (entra fundo no encaixe do chassi).
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.032, 0], radii: [0.048, 0.048, 0.048] });

  // Núcleo contínuo da coxa (Tinpet) ligando quadril ao joelho sem risco de folga.
  const thighW = (slim ? 0.1 : 0.114) * bulk * rng.nextRange(0.95, 1.05);
  const hi = sketch.lod < 2;
  if (hi) {
    pushCylinder(sketch.regions.junta, { center: [axisX, -0.235, 0], length: 0.4, radiusBottom: thighW * 0.36, radiusTop: thighW * 0.4, sides: sides(sketch, 10) });
  }

  // Blindagem da coxa: casco esculpido com chanfro de armadura + cinto de trava inferior.
  pushCylinder(sketch.regions.placa, { center: [axisX, -0.23, 0.002], length: hi ? 0.31 : 0.36, radiusBottom: thighW * 0.45, radiusTop: thighW * 0.52, sides: sides(sketch, 12) });
  const thighArmorW = Math.min(0.158, thighW * (slim ? 1.3 : 1.42));
  pushEllipsoid(sketch.regions.placa, {
    center: [axisX, -0.175, 0.006],
    radii: [thighArmorW / 2, 0.115, Math.min(0.148, thighArmorW * 1.04) / 2],
    exponent: slim ? 0.7 : 0.6,
  });
  if (hi) pushBand(sketch.regions.junta, [axisX, -0.31, 0.004], thighW * 0.46 + 0.006, 0.02);

  // Joelho mecânico: tambor transversal + esfera interna + joelheira profundamente enraizada.
  const kneeY = -0.43;
  if (hi) pushCylinder(sketch.regions.junta, { center: [axisX, kneeY, 0], length: thighW * 0.88, radiusBottom: 0.044, radiusTop: 0.044, sides: sides(sketch, 12), axis: 'x' });
  pushEllipsoid(sketch.regions.junta, { center: [axisX, kneeY, 0], radii: [0.046, 0.046, 0.046] });

  if (m.perna === 'esporao') {
    // Joelheira blindada em esporão nascendo de dentro do tambor do joelho (z = 0.014).
    pushBeam(sketch.regions.acento, [axisX, kneeY - 0.032, 0.014], [axisX, kneeY + 0.048, 0.115], [0.058, 0.05], [0.006, 0.006]);
  } else {
    // Joelheira em concha cravada no tambor do joelho (sem vão!).
    pushEllipsoid(sketch.regions.acento, { center: [axisX, kneeY + 0.004, 0.034], radii: [0.044, 0.052, 0.028], exponent: 0.68 });
  }
  addPoint(sketch, 'joelho', [axisX, kneeY, 0], [1, 0, 0], true);

  // Canela / Bota blindada: sobrepõe o joelho (-0.455) até o tornozelo (-0.855).
  const shinTop = -0.455;
  const shinBottom = -0.852;
  const shinW = Math.min(0.15, (slim ? 0.12 : 0.14) * bulk);
  const flare = slim ? 1.06 : 1.14;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (shinTop + shinBottom) / 2, 0.006],
    length: shinTop - shinBottom,
    bottom: [Math.min(0.162, shinW * flare), shinW * flare * 1.08],
    top: [shinW * 0.92, shinW],
  });

  // Crista frontal da canela e proteção da panturrilha.
  if (m.perna === 'blindada') {
    const shinFront = surfaceFrontZ(sketch, axisX, -0.64, shinW * 0.5, ['placa']) - 0.006;
    pushEllipsoid(sketch.regions.placa, { center: [axisX, -0.64, shinFront + 0.012], radii: [shinW * 0.4, 0.128, 0.026], exponent: 0.68 });
  } else if (sketch.lod === 0) {
    const shinFront = surfaceFrontZ(sketch, axisX, -0.65, shinW * 0.48, ['placa']) - 0.006;
    pushFrustum(sketch.regions.acento, { center: [axisX, -0.65, shinFront + 0.008], length: 0.18, bottom: [0.036, 0.022], top: [0.046, 0.022] });
  }
  if (sketch.lod === 0) {
    // Exaustor traseiro da panturrilha, enraizado dentro da bota.
    pushFrustum(sketch.regions.junta, { center: [axisX, -0.58, -shinW * 0.44], length: 0.095, bottom: [0.044, 0.036], top: [0.056, 0.044] });
  }

  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = -0.56 - i * 0.062;
    const fallback: Vec3 = [axisX + Math.min(shinW * 0.48, 0.074), y, 0.006];
    const at = attachCenter(sketch, [0.3, y, 0.006], [-1, 0, 0], 0.014, fallback, 0.68, ['placa']);
    pushBox(sketch.regions.acento, [Math.min(0.08, at[0]), at[1], at[2]], [0.014, 0.036, shinW * 0.58]);
  }
  if (level >= 3) {
    const thighFront = surfaceFrontZ(sketch, axisX, -0.25, thighW * 0.48, ['placa']) - 0.004;
    pushBox(sketch.regions.emissivo, [axisX, -0.25, thighFront + 0.005], [0.014, 0.105, 0.012]);
  }

  // Anel protetor do tornozelo + junta esférica ligando bota ao pé.
  pushBand(sketch.regions.acento, [axisX, shinBottom + 0.014, 0.006], Math.min(0.081, (shinW * flare) / 2 + 0.002), 0.024);
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.858, 0.012], radii: [0.052, 0.038, 0.056] });

  // Pé blindado estilo Medabot: bloco robusto, biqueira esculpida, sola escura tocando exatamente -0,95 m.
  const footLength = slim ? 0.28 : 0.308;
  const footW = Math.min(0.158, (slim ? 0.136 : 0.154) * bulk);
  const footZ = 0.03;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.903, footZ],
    length: 0.094,
    bottom: [footW, footLength],
    top: [footW * 0.78, footLength * 0.64],
  });
  pushEllipsoid(sketch.regions.acento, {
    center: [axisX, -0.95, footZ + footLength * 0.29],
    radii: [footW * 0.46, 0.054, footLength * 0.23],
    dome: true,
    exponent: 0.72,
  });
  // Sola de tração escura.
  pushBox(sketch.regions.junta, [axisX, -0.943, footZ], [footW * 0.94, 0.014, footLength * 0.95]);
  if (m.perna === 'esporao') {
    // Esporão de calcanhar enraizado profundamente no calcanhar do pé.
    pushBeam(sketch.regions.acento, [axisX, -0.902, footZ - footLength * 0.32], [axisX, -0.94, -0.126], [0.038, 0.036], [0.005, 0.005]);
  }
  addPoint(sketch, 'pe', [axisX, -0.95, footZ], [0, -1, 0]);
}

/** Costas: origem no encaixe, ocupa z <= 0. Propulsores e asas/caudas/capas 100% enraizados (zero flutuante). */
export function buildBackpack(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = familyBulk(model.familia, model.peso);
  const accent = sketch.regions.acento;
  const joint = sketch.regions.junta;

  const packW = Math.min(0.29, 0.242 * bulk * rng.nextRange(0.96, 1.04));
  const hi = sketch.lod < 2;
  // Placa de acoplamento que encosta direto nas costas do tronco (z = -0.032..-0.004, sempre <= 0).
  pushBox(joint, [0, 0.01, -0.018], [packW * 0.6, 0.18, 0.026]);
  // Corpo principal da mochila blindada (y = -0.16..0.12, z = -0.135..-0.01).
  pushFrustum(sketch.regions.placa, {
    center: [0, -0.02, -0.072],
    length: 0.28,
    bottom: [packW * 0.86, 0.124],
    top: [packW, 0.132],
  });
  if (sketch.lod === 0) {
    // Capô superior de admissão e placa central traseira.
    pushFrustum(accent, { center: [0, 0.118, -0.068], length: 0.036, bottom: [packW * 0.66, 0.095], top: [packW * 0.5, 0.072] });
  }

  // Propulsores duplos profundamente cravados no fundo da mochila (topo em -0.13, 3 cm DENTRO da mochila!).
  for (const [i, side] of [-1, 1].entries()) {
    const x = side * packW * 0.3;
    if (hi) {
      pushCylinder(accent, { center: [x, -0.155, -0.088], length: 0.05, radiusBottom: 0.038, radiusTop: 0.042, sides: sides(sketch, 8) });
    }
    pushCylinder(joint, { center: [x, -0.194, -0.088], length: 0.076, radiusBottom: 0.042, radiusTop: 0.03, sides: sides(sketch, 10) });
    pushCylinder(sketch.regions.emissivo, { center: [x, -0.232, -0.088], length: 0.016, radiusBottom: 0.032, radiusTop: 0.038, sides: sides(sketch, 8) });
    addPoint(sketch, `propulsor_${i + 1}`, [x, -0.24, -0.088], [0, -1, 0]);
  }

  const edge = packW / 2;
  switch (m.costas) {
    case 'tanques':
      for (const side of [-1, 1]) {
        const tx = Math.min(0.255, edge + 0.032);
        pushBox(joint, [side * (edge + 0.008), 0.04, -0.08], [0.055, 0.034, 0.044]);
        if (hi) pushBox(joint, [side * (edge + 0.008), -0.075, -0.08], [0.055, 0.034, 0.044]);
        pushCylinder(accent, { center: [side * tx, -0.018, -0.08], length: 0.21, radiusBottom: 0.036, radiusTop: 0.036, sides: sides(sketch, 10) });
        if (hi) pushEllipsoid(joint, { center: [side * tx, 0.086, -0.08], radii: [0.034, 0.024, 0.034], dome: true });
      }
      break;

    case 'asas_inseto':
      for (const side of [-1, 1]) {
        const rootX = side * (edge - 0.022);
        if (hi) {
          pushCylinder(joint, { center: [side * (edge - 0.006), 0.055, -0.08], length: 0.044, radiusBottom: 0.026, radiusTop: 0.024, sides: sides(sketch, 8), axis: 'x' });
          pushCylinder(joint, { center: [side * (edge - 0.006), -0.025, -0.082], length: 0.042, radiusBottom: 0.022, radiusTop: 0.02, sides: sides(sketch, 8), axis: 'x' });
        }
        const upperTip: Vec3 = [side * Math.min(0.286, edge + 0.145), 0.148, -0.16];
        const lowerTip: Vec3 = [side * Math.min(0.272, edge + 0.115), -0.1, -0.15];
        if (hi) pushBeam(joint, [rootX, 0.065, -0.075], upperTip, [0.022, 0.016], [0.008, 0.008]);
        pushBeam(accent, [rootX, 0.052, -0.08], [upperTip[0], upperTip[1] - 0.022, upperTip[2] - 0.01], [0.105, 0.012], [0.048, 0.01]);
        pushBeam(accent, [rootX, -0.025, -0.082], lowerTip, [0.085, 0.012], [0.038, 0.01]);
      }
      break;

    case 'elitro':
      pushBox(joint, [0, 0.092, -0.112], [packW * 0.84, 0.048, 0.052]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [side * edge * 0.46, 0.095, -0.118], [side * (edge * 0.56 + 0.034), -0.275, -0.195], [edge * 0.94, 0.044], [edge * 0.68, 0.032]);
      }
      pushBeam(joint, [0, 0.095, -0.12], [0, -0.225, -0.18], [0.034, 0.034], [0.028, 0.028]);
      break;

    case 'asas_ave':
      for (const side of [-1, 1]) {
        const root: Vec3 = [side * (edge * 0.52), 0.055, -0.085];
        const mid: Vec3 = [side * 0.18, 0.136, -0.155];
        const tip: Vec3 = [side * 0.28, 0.162, -0.22];
        if (hi) pushEllipsoid(joint, { center: [side * (edge * 0.78), 0.06, -0.095], radii: [0.032, 0.032, 0.032] });
        // Carenagem superior da asa (ombro aerodinâmico de falcão mecha).
        pushBeam(sketch.regions.placa, root, mid, [0.056, 0.028], [0.04, 0.022]);
        pushBeam(joint, mid, tip, [0.028, 0.02], [0.014, 0.012]);

        // Penas primárias largas e sobrepostas (sem vãos ralos!).
        const f1Base = lerp3(mid, tip, 0.56);
        const f2Base = lerp3(mid, tip, 0.14);
        const f3Base = lerp3(root, mid, 0.72);
        const f4Base = lerp3(root, mid, 0.38);
        pushBeam(accent, f1Base, [side * 0.284, 0.068, -0.232], [0.086, 0.015], [0.024, 0.01]);
        pushBeam(accent, f2Base, [side * 0.268, -0.052, -0.224], [0.092, 0.015], [0.024, 0.01]);
        pushBeam(accent, f3Base, [side * 0.228, -0.172, -0.208], [0.088, 0.015], [0.022, 0.01]);
        if (hi) pushBeam(accent, f4Base, [side * 0.168, -0.258, -0.192], [0.08, 0.015], [0.02, 0.01]);
      }
      break;

    case 'asas_morcego': {
      // Constrói um painel de membrana 3D estanque (frente, verso e 4 bordas) conectando os ossos da asa sem frestas.
      const pushWingWeb = (builder: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, halfThick = 0.005): void => {
        const e1: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const e2: Vec3 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const n = normalize([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
        const off = (p: Vec3, s: number): Vec3 => [p[0] + n[0] * halfThick * s, p[1] + n[1] * halfThick * s, p[2] + n[2] * halfThick * s];
        const f0 = off(p0, 1);
        const f1 = off(p1, 1);
        const f2 = off(p2, 1);
        const f3 = off(p3, 1);
        const b0 = off(p0, -1);
        const b1 = off(p1, -1);
        const b2 = off(p2, -1);
        const b3 = off(p3, -1);
        pushPolygon(builder, [f0, f1, f2, f3]);
        pushPolygon(builder, [b3, b2, b1, b0]);
        pushPolygon(builder, [f0, b0, b1, f1]);
        pushPolygon(builder, [f1, b1, b2, f2]);
        pushPolygon(builder, [f2, b2, b3, f3]);
        pushPolygon(builder, [f3, b3, b0, f0]);
      };

      for (const side of [-1, 1]) {
        const root: Vec3 = [side * (edge * 0.48), 0.055, -0.088];
        const lowerRoot: Vec3 = [side * (edge * 0.56), -0.105, -0.108];
        const elbow: Vec3 = [side * 0.175, 0.152, -0.15];
        const wingTip: Vec3 = [side * 0.284, 0.055, -0.212];
        const midTip: Vec3 = [side * 0.246, -0.135, -0.202];
        const innerTip: Vec3 = [side * 0.148, -0.228, -0.172];

        // Armação óssea articulada (ombro -> cotovelo com garra -> ponta + 2 costelas de sustentação).
        if (hi) pushEllipsoid(joint, { center: [side * (edge * 0.76), 0.062, -0.096], radii: [0.028, 0.028, 0.028] });
        pushBeam(joint, root, elbow, [0.03, 0.022], [0.022, 0.018]);
        if (hi) {
          pushEllipsoid(joint, { center: elbow, radii: [0.02, 0.02, 0.02] });
          // Garra demoníaca no topo do cotovelo da asa!
          pushBeam(joint, elbow, [side * 0.19, 0.174, -0.142], [0.016, 0.014], [0.004, 0.004]);
        }
        pushBeam(joint, elbow, wingTip, [0.02, 0.016], [0.008, 0.008]);
        pushBeam(joint, elbow, midTip, [0.016, 0.014], [0.006, 0.006]);
        if (hi) {
          pushBeam(joint, lerp3(root, elbow, 0.58), innerTip, [0.016, 0.014], [0.006, 0.006]);
        }

        // Membrana contínua em 3 painéis sólidos interligados de osso a osso (silhueta autêntica de asa de morcego!).
        const midBoneRoot = lerp3(root, elbow, 0.58);
        const wInner: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [root, midBoneRoot, innerTip, lowerRoot] : [midBoneRoot, root, lowerRoot, innerTip];
        const wCenter: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [midBoneRoot, elbow, midTip, innerTip] : [elbow, midBoneRoot, innerTip, midTip];
        const wOuter: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [elbow, wingTip, lerp3(wingTip, midTip, 0.52), midTip] : [wingTip, elbow, midTip, lerp3(wingTip, midTip, 0.52)];
        pushWingWeb(accent, ...wInner, 0.0055);
        pushWingWeb(accent, ...wCenter, 0.0055);
        pushWingWeb(accent, ...wOuter, 0.005);
      }
      break;
    }

    case 'cauda': {
      // Cauda blindada articulada nascendo de dentro da parte traseira inferior da mochila (z = -0.105).
      const w = 0.076 * bulk;
      const pts: Vec3[] = [
        [0, -0.1, -0.105],
        [0, -0.24, -0.23],
        [0, -0.32, -0.345],
        [0, -0.285, -0.458],
      ];
      const widths = [w, w * 0.8, w * 0.56, 0.008];
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const wa = widths[i] ?? 0;
        const wb = widths[i + 1] ?? 0;
        if (!a || !b) continue;
        pushBeam(i === pts.length - 2 ? accent : sketch.regions.placa, a, b, [wa, wa * 0.9], [wb, wb * 0.9]);
        if (i > 0) {
          pushEllipsoid(joint, { center: a, radii: [wa * 0.55, wa * 0.52, wa * 0.55] });
        }
      }
      addPoint(sketch, 'cauda', pts[2] ?? [0, -0.32, -0.345], [0, 0, -1], true);
      break;
    }

    case 'capa':
      // Manto de ombro blindado cravado no topo da mochila + dois fechos + capa esvoaçante sólida.
      pushBox(joint, [0, 0.096, -0.115], [Math.min(0.32, packW + 0.06), 0.044, 0.05]);
      pushBeam(accent, [0, 0.098, -0.125], [0, -0.76, -0.255], [0.32, 0.018], [0.52, 0.016]);
      for (const side of [-1, 1]) {
        pushEllipsoid(joint, { center: [side * Math.min(0.11, edge * 0.78), 0.096, -0.136], radii: [0.026, 0.026, 0.018] });
      }
      break;
  }

  if (level >= 2) {
    const backHit = probeSurface(sketch, [0, 0.06, -0.5], [0, 0, 1], ['placa', 'acento', 'junta']);
    const bz = backHit ? Math.max(-0.145, backHit[2] - 0.002) : -0.132;
    pushBox(sketch.regions.emissivo, [0, 0.06, bz], [packW * 0.4, 0.016, 0.012]);
  }
  addPoint(sketch, 'mochila', [0, 0, -0.14], [0, 0, -1], true);
}
