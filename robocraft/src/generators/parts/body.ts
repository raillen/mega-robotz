// Peças de corpo: cabeça, tronco, perna e costas (acessório).
// A forma vem do MOTIVO da família (src/model/motifs.ts): coroa, olhos, máscara, peito, pernas e costas.
// Medidas de cada traço são autorais; o motivo só escolhe QUAL traço entra.

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity, Vec3 } from '../../model/contract.ts';
import { motif, type MotifTraits } from '../../model/motifs.ts';
import { addPoint, attachCenter, frontZ as surfaceFrontZ, sides, sideX, topY, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';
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
const CROWN_MAX_X = 0.135;

function clampX(x: number): number {
  return Math.max(-CROWN_MAX_X, Math.min(CROWN_MAX_X, x));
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
    // Canga do pescoço: uma barra de junta que liga os dois pescoços ao encaixe (nada fica solto).
    pushCylinder(sketch.regions.junta, { center: [0, 0.033, 0], length: 0.21, radiusBottom: 0.03, radiusTop: 0.03, sides: sides(sketch, 8), axis: 'x' });
    // Pescoço central curto, que encaixa na armação como o pescoço de uma cabeça só.
    pushCylinder(sketch.regions.junta, { center: [0, 0.025, 0], length: 0.05, radiusBottom: 0.04, radiusTop: 0.036, sides: sides(sketch, 8) });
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

  const neck = Math.max(0.75, scale);
  pushCylinder(sketch.regions.junta, { center: [cx, 0.03, 0], length: 0.06, radiusBottom: 0.045 * neck, radiusTop: 0.04 * neck, sides: sides(sketch, twin ? 4 : 8) });

  // Cabeça grande e redonda de brinquedo (Medarot R): rosto em caixa arredondada e um capacete em cúpula por cima.
  // Na hidra cada crânio fica do seu lado, sem passar da borda do envelope (0,16 m).
  const skullW = Math.min(0.285 * scale, (m.esguio ? 0.225 : 0.258) * bulk * rng.nextRange(0.95, 1.05) * scale, twin ? 2 * (0.148 - Math.abs(cx)) : 1);
  const skullD = (m.esguio ? 0.235 : 0.26) * (twin ? 0.85 : 1);
  const skullBottom = 0.05;
  const skullTop = twin ? 0.22 : m.esguio ? 0.26 : 0.255;
  const domeBase = skullBottom + (skullTop - skullBottom) * 0.5;
  pushFrustum(sketch.regions.placa, {
    center: [cx, (skullBottom + domeBase + 0.02) / 2, 0],
    length: domeBase + 0.02 - skullBottom,
    bottom: [skullW * 0.82, skullD * 0.88],
    top: [skullW, skullD],
  });
  pushEllipsoid(sketch.regions.placa, {
    center: [cx, domeBase, -0.004],
    radii: [skullW / 2, skullTop - domeBase, skullD / 2 + 0.004],
    dome: true,
    exponent: m.esguio ? 0.85 : 0.72,
  });

  const visorY = skullBottom + (skullTop - skullBottom) * 0.55;
  // Frente real do rosto (o loft arredonda as quinas): os detalhes encostam nela, um pouco afundados.
  const faceAt = (x: number, y: number): number => surfaceFrontZ(sketch, x, y, skullD / 2) - 0.003;
  const frontZ = faceAt(cx, visorY);
  const eyeZ = buildEyes(sketch, m, cx, skullW, visorY, frontZ, scale, faceAt);
  addPoint(sketch, spec.eyeId, [cx, visorY, eyeZ], [0, 0, 1]);

  buildMask(sketch, m, cx, skullW, skullBottom, visorY, faceAt);
  buildCrown(sketch, m, cx, skullW, skullD, skullTop, visorY, frontZ, scale, faceAt);

  if (!twin && m.coroa !== 'chifres_curvos') {
    // Orelhas redondas (discos laterais): a marca das cabeças da série, do herói à boneca.
    const earR = m.esguio ? 0.034 : 0.044;
    // O disco encosta no crânio mas nunca passa de 0,158 m do centro (envelope da cabeça: 0,16).
    for (const side of [-1, 1]) {
      // A orelha afunda 4 mm na lateral real do crânio e nunca passa de 0,158 m do centro.
      const earX = Math.min(Math.abs(sideX(sketch, side, visorY - 0.012, -0.012, cx + side * skullW / 2) - cx) + 0.008, 0.141 - Math.abs(cx));
      pushCylinder(sketch.regions.acento, { center: [cx + side * earX, visorY - 0.012, -0.012], length: 0.024, radiusBottom: earR, radiusTop: earR * 0.86, sides: sides(sketch, 12), axis: 'x' });
      pushCylinder(sketch.regions.junta, { center: [cx + side * (earX + 0.013), visorY - 0.012, -0.012], length: 0.008, radiusBottom: earR * 0.5, radiusTop: earR * 0.5, sides: sides(sketch, 10), axis: 'x' });
    }
  }
  // Raridade: listras nas laterais do crânio (só no lado de fora, na hidra).
  const stripeSides = spec.outerSide === 0 ? [-1, 1] : [spec.outerSide];
  for (let i = 0; i < Math.min(level, twin ? 1 : 2); i += 1) {
    for (const side of stripeSides) {
      const y = skullBottom + 0.03 + i * 0.035;
      const at = attachCenter(sketch, [cx + side * 0.4, y, -0.01], [-side, 0, 0], 0.008, [cx + side * (skullW / 2 + 0.004), y, -0.01], 0.6);
      pushBox(sketch.regions.acento, at, [0.008, 0.015, skullD * 0.4]);
    }
  }
  addPoint(sketch, spec.napeId, [cx, visorY, -skullD / 2], [0, 0, -1], true);
}

/** Olhos. Devolve o Z da frente do olho, para o ponto nomeado. */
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
  switch (m.olhos) {
    case 'visor':
      pushBox(glow, [cx, visorY, frontZ + 0.006], [skullW * (m.esguio ? 0.55 : 0.75), m.esguio ? 0.03 : 0.025, 0.012]);
      return frontZ + 0.012;
    case 'fenda':
      // Viseira em fenda com corte vertical (T): elmo de cavaleiro, olhar de predador.
      pushBox(glow, [cx, visorY, frontZ + 0.005], [skullW * 0.7, 0.012, 0.01]);
      pushBox(glow, [cx, visorY - 0.03, frontZ + 0.005], [0.012, 0.05, 0.01]);
      return frontZ + 0.01;
    case 'olhos_duplos':
      // Dois olhos inclinados para cima: cara de herói ou de fera.
      for (const side of [-1, 1]) {
        // Cada ponta do olho acompanha a curva do rosto.
        const x0 = cx + side * 0.018;
        const x1 = cx + side * skullW * 0.42;
        pushBeam(glow, [x0, visorY - 0.008, faceAt(x0, visorY - 0.008) + 0.005], [x1, visorY + 0.014, faceAt(x1, visorY + 0.014) + 0.005], [0.032, 0.012], [0.018, 0.012]);
      }
      return frontZ + 0.012;
    case 'olhos_compostos': {
      // Olhos de inseto: grandes e saltados, um de cada lado.
      const r = skullW * 0.17;
      for (const side of [-1, 1]) {
        const ex = cx + side * skullW * 0.3;
        pushCylinder(glow, { center: [ex, visorY, faceAt(ex, visorY) + 0.004], length: 0.03, radiusBottom: r, radiusTop: r * 0.8, sides: sides(sketch, 6), axis: 'z' });
      }
      return frontZ + 0.019;
    }
    case 'monoolho': {
      // Olho único redondo com anel escuro: lê de longe, até numa cabeça pequena.
      const r = 0.032 * Math.max(0.8, scale);
      pushCylinder(sketch.regions.junta, { center: [cx, visorY, frontZ + 0.004], length: 0.012, radiusBottom: r * 1.35, radiusTop: r * 1.35, sides: sides(sketch, 6), axis: 'z', caps: false });
      pushCylinder(glow, { center: [cx, visorY, frontZ + 0.014], length: 0.012, radiusBottom: r, radiusTop: r * 0.85, sides: sides(sketch, 6), axis: 'z' });
      return frontZ + 0.02;
    }
  }
}

/** Parte de baixo do rosto. */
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
    case 'liso':
      return;
    case 'focinho': {
      // Focinho para a frente, com a ponta escura (nariz).
      const fz = faceAt(cx, skullBottom + 0.04);
      pushFrustum(regions.placa, { center: [cx, skullBottom + 0.04, fz + 0.03], length: 0.07, axis: 'z', bottom: [skullW * 0.55, 0.06], top: [skullW * 0.4, 0.045] });
      if (skullW > 0.14) pushBox(regions.junta, [cx, skullBottom + 0.05, fz + 0.066], [skullW * 0.22, 0.022, 0.008]);
      return;
    }
    case 'bico': {
      // Bico curvo para baixo.
      const fz = faceAt(cx, visorY - 0.025);
      pushBeam(regions.acento, [cx, visorY - 0.025, fz - 0.01], [cx, visorY - 0.075, fz + 0.085], [skullW * 0.5, 0.05], [0.008, 0.008]);
      return;
    }
    case 'mandibula': {
      // Mandíbula escura e duas presas. Ela afunda no rosto; as presas saem de dentro dela.
      const fz = faceAt(cx, skullBottom + 0.03);
      pushBox(regions.junta, [cx, skullBottom + 0.03, fz + 0.005], [skullW * 0.62, 0.05, 0.016]);
      for (const side of [-1, 1]) {
        pushBeam(regions.acento, [cx + side * skullW * 0.22, skullBottom + 0.035, fz + 0.008], [cx + side * skullW * 0.18, skullBottom - 0.025, fz + 0.018], [0.022, 0.016], [0, 0]);
      }
      return;
    }
  }
}

/** Coroa: o traço mais forte da silhueta. Sempre na cor de destaque. */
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
  const at = (x: number, y: number, z: number): Vec3 => [clampX(cx + x), y, z];
  // Raiz de um enfeite: afundada 12 mm no topo real do capacete naquele (x, z), que é uma cúpula.
  const root = (x: number, z: number): Vec3 => {
    const rx = clampX(cx + x);
    return [rx, topY(sketch, rx, z, top) - 0.012, z];
  };
  switch (m.coroa) {
    case 'nenhuma':
      // Sobrancelha (e domo, na cabeça única): cabeça de serpente.
      if (scale >= 1) pushFrustum(accent, { center: [cx, top + 0.004, -0.01], length: 0.02, bottom: [skullW * 0.75, skullD * 0.75], top: [skullW * 0.5, skullD * 0.55] });
      pushBox(accent, [cx, visorY + 0.03 * scale, faceAt(cx, visorY + 0.03 * scale) + 0.004], [skullW * 0.8, 0.016, 0.014]);
      return;
    case 'antenas':
      for (const side of [-1, 1]) {
        pushBeam(accent, root(side * skullW * 0.25, -0.02), at(side * skullW * 0.5, top + 0.1, 0.01), [0.018, 0.018], [0.005, 0.005]);
      }
      return;
    case 'crista':
      pushFrustum(accent, { center: [cx, top + 0.018, -0.01], length: 0.05, bottom: [0.03, skullD * 0.8], top: [0.018, skullD * 0.5] });
      return;
    case 'chifre': {
      // Chifre único que sobe e vai para a frente, com a ponta bifurcada (besouro-rinoceronte).
      const p0 = root(0, frontZ - 0.035);
      const p1 = at(0, top + 0.075, frontZ + 0.015);
      const p2 = at(0, top + 0.155, frontZ - 0.005);
      pushBeam(accent, p0, p1, [0.08, 0.066], [0.058, 0.05]);
      pushBeam(accent, p1, p2, [0.058, 0.05], [0.036, 0.032]);
      for (const side of [-1, 1]) {
        pushBeam(accent, p2, at(side * 0.035, top + 0.18, frontZ - 0.035), [0.03, 0.026], [0, 0]);
      }
      return;
    }
    case 'pincas':
      // Duas pinças que abrem e voltam para dentro (besouro-veado), cada uma com um dente.
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, frontZ - 0.03);
        const p1 = at(side * skullW * 0.55, top + 0.07, frontZ + 0.015);
        const p2 = at(side * skullW * 0.3, top + 0.15, frontZ + 0.03);
        pushBeam(accent, p0, p1, [0.034, 0.03], [0.03, 0.026]);
        pushBeam(accent, p1, p2, [0.03, 0.026], [0.006, 0.01]);
        pushBeam(accent, at(side * skullW * 0.5, top + 0.085, frontZ + 0.018), at(side * skullW * 0.36, top + 0.07, frontZ + 0.02), [0.018, 0.016], [0, 0]);
      }
      return;
    case 'chifres_curvos':
      // Dois chifres que saem para os lados e curvam para cima e para trás.
      for (const side of [-1, 1]) {
        const p0 = at(side * skullW * 0.36, top - 0.04, 0);
        const p1 = at(side * (skullW * 0.5 + 0.045), top - 0.005, -0.012);
        const p2 = at(side * (skullW * 0.5 + 0.055), top + 0.075, -0.035);
        const p3 = at(side * (skullW * 0.5 + 0.03), top + 0.14, -0.07);
        pushBeam(accent, p0, p1, [0.042, 0.04], [0.034, 0.034]);
        pushBeam(accent, p1, p2, [0.034, 0.034], [0.022, 0.022]);
        pushBeam(accent, p2, p3, [0.022, 0.022], [0, 0]);
      }
      return;
    case 'crista_v':
      // Antena em V na testa, fina na frente: silhueta de herói.
      for (const side of [-1, 1]) {
        const fz = faceAt(cx + side * 0.012, visorY + 0.03);
        pushBeam(accent, at(side * 0.012, visorY + 0.03, fz + 0.005), at(side * 0.11, top + 0.09, fz - 0.018), [0.03, 0.012], [0.006, 0.008]);
      }
      pushBox(sketch.regions.emissivo, [cx, visorY + 0.035, faceAt(cx, visorY + 0.035) + 0.008], [0.022, 0.022, 0.01]);
      return;
    case 'orelhas':
      // Orelhas pontudas para cima e um pouco para trás.
      for (const side of [-1, 1]) {
        pushBeam(accent, root(side * skullW * 0.3, -0.02), at(side * skullW * 0.42, top + 0.1, -0.045), [0.065, 0.03], [0, 0]);
      }
      return;
    case 'pluma':
      // Crista de capacete de frente a trás e uma pluma que cai para trás.
      pushBox(accent, [cx, top + 0.012, 0], [0.024, 0.04, skullD * 0.9]);
      pushBeam(accent, [cx, top + 0.035, -skullD * 0.3], [cx, top - 0.07, -skullD / 2 - 0.028], [0.03, 0.05], [0.012, 0.03]);
      return;
  }
}

/** Tronco: origem na cintura, cresce em +Y até 0,50 m. O peito muda com o motivo. */
export function buildTorso(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = softBulk(familyBulk(model.familia, model.peso));

  // Quadril blindado (cor da placa): fecha o vão escuro entre o peito e as coxas, como a "saia" dos heróis.
  pushFrustum(sketch.regions.placa, { center: [0, 0.05, 0.005], length: 0.1, bottom: [0.2 * Math.min(1.1, bulk), 0.15], top: [0.24 * Math.min(1.1, bulk), 0.17] });
  // Coluna: liga o quadril, a sanfona e o peito (sem ela os discos ficam boiando).
  pushCylinder(sketch.regions.junta, { center: [0, 0.14, -0.01], length: 0.18, radiusBottom: 0.048, radiusTop: 0.048, sides: sides(sketch, 10) });
  // Abdômen: o Tinpet aparecendo entre o quadril e o peito, em sanfona (discos empilhados).
  for (let i = 0; i < 3; i += 1) {
    pushCylinder(sketch.regions.junta, { center: [0, 0.115 + i * 0.033, -0.01], length: 0.026, radiusBottom: 0.068 - i * 0.002, radiusTop: 0.064 - i * 0.002, sides: sides(sketch, 14) });
  }

  const chestBottom = 0.2;
  const chestTop = 0.47;
  const chestTopW = Math.min(0.35, (m.esguio ? 0.3 : 0.33) * bulk * rng.nextRange(0.96, 1.04));
  const chestD = Math.min(0.27, (m.esguio ? 0.2 : 0.24) * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, (chestBottom + chestTop) / 2, 0],
    length: chestTop - chestBottom,
    bottom: [chestTopW * (m.esguio ? 0.6 : 0.78), chestD * 0.85],
    top: [chestTopW, chestD],
  });
  // Frente real do peito em (x, y), um pouco para dentro: o loft arredonda as quinas e o peito afunila.
  const frontAt = (y: number, x = 0): number => {
    const t = (y - chestBottom) / (chestTop - chestBottom);
    return surfaceFrontZ(sketch, x, y, (chestD * (0.85 + 0.15 * t)) / 2, ['placa']) - 0.003;
  };
  // Placa da virilha na segunda cor: quebra o branco e marca o centro do corpo.
  pushFrustum(sketch.regions.acento, { center: [0, 0.055, 0.085], length: 0.08, bottom: [0.05, 0.012], top: [0.09, 0.012] });
  pushFrustum(sketch.regions.acento, {
    center: [0, chestTop + 0.015, -0.005],
    length: 0.03,
    bottom: [chestTopW * 0.5, chestD * 0.6],
    top: [chestTopW * 0.35, chestD * 0.45],
  });

  // Tampa da medalha nas costas: o disco onde a medalha encaixa, assinatura de todo robô da série.
  const hatchY = chestBottom + (chestTop - chestBottom) * 0.62;
  pushCylinder(sketch.regions.acento, { center: [0, hatchY, -chestD / 2 + 0.004], length: 0.02, radiusBottom: 0.058, radiusTop: 0.052, sides: sides(sketch, 16), axis: 'z' });
  pushCylinder(sketch.regions.junta, { center: [0, hatchY, -chestD / 2 - 0.006], length: 0.006, radiusBottom: 0.036, radiusTop: 0.036, sides: sides(sketch, 12), axis: 'z' });

  let coreY = chestBottom + (chestTop - chestBottom) * 0.6;
  switch (m.peito) {
    case 'nucleo':
      pushBox(sketch.regions.emissivo, [0, coreY, frontAt(coreY) + 0.006], [m.esguio ? 0.05 : 0.07, m.esguio ? 0.07 : 0.05, 0.012]);
      break;
    case 'v': {
      // Placa em V (triângulo invertido): a marca dos super robôs. O núcleo fica na ponta do V.
      const y0 = chestBottom + 0.07;
      const y1 = chestTop - 0.01;
      pushBeam(sketch.regions.acento, [0, y0, frontAt(y0) + 0.006], [0, y1, frontAt(y1) + 0.006], [0.03, 0.012], [chestTopW * 0.78, 0.012]);
      coreY = y0 + 0.05;
      pushBox(sketch.regions.emissivo, [0, coreY, frontAt(coreY) + 0.008], [0.04, 0.04, 0.014]);
      break;
    }
    case 'emblema':
      // Brasão hexagonal com o núcleo no meio.
      pushCylinder(sketch.regions.acento, { center: [0, coreY, frontAt(coreY) + 0.008], length: 0.016, radiusBottom: 0.065, radiusTop: 0.06, sides: 6, axis: 'z' });
      pushBox(sketch.regions.emissivo, [0, coreY, frontAt(coreY) + 0.019], [0.045, 0.045, 0.008]);
      break;
    case 'grade': {
      // Grade de respiro: fera ou máquina pesada. O núcleo fica acima.
      for (let i = 0; i < 3; i += 1) {
        const y = chestBottom + 0.05 + i * 0.035;
        pushBox(sketch.regions.junta, [0, y, frontAt(y) + 0.005], [chestTopW * 0.55, 0.014, 0.012]);
      }
      coreY = chestTop - 0.07;
      pushBox(sketch.regions.emissivo, [0, coreY, frontAt(coreY) + 0.006], [0.06, 0.035, 0.012]);
      break;
    }
  }
  addPoint(sketch, 'nucleo', [0, coreY, frontAt(coreY) + 0.02], [0, 0, 1], true);

  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const y = chestTop - 0.05 - Math.floor(i / 2) * 0.06;
    const x = side * chestTopW * 0.36;
    pushBox(sketch.regions.acento, [x, y, frontAt(y, x) + 0.004], [chestTopW * 0.16, 0.025, 0.008]);
  }
}

/** Perna: origem no quadril, convenção do lado esquerdo, desce em -Y até o chão (-0,95 m). */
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
  const axisX = 0.005;

  // Quadril: junta esférica cinza.
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.035, 0], radii: [0.046, 0.046, 0.046] });

  // Coxa: Tinpet redondo e mais fino que a bota (a massa fica embaixo, como nos brinquedos).
  const thighW = (slim ? 0.098 : 0.112) * bulk * rng.nextRange(0.95, 1.05);
  // A coxa entra 1 cm no joelho: com a perna esticada pelas proporções, encostar só na borda abriria um vão.
  pushCylinder(sketch.regions.placa, { center: [axisX, -0.24, 0], length: 0.31, radiusBottom: thighW * 0.43, radiusTop: thighW * 0.5, sides: sides(sketch, 10) });
  // Coxal: casco na parte de cima da coxa. Encurta o Tinpet à mostra e dá o peso de brinquedo à perna.
  const thighArmorW = Math.min(0.16, thighW * (slim ? 1.28 : 1.4));
  pushEllipsoid(sketch.regions.placa, {
    center: [axisX, -0.165, 0.006],
    radii: [thighArmorW / 2, 0.11, Math.min(0.15, thighArmorW * 1.05) / 2],
    exponent: slim ? 0.72 : 0.62,
  });
  pushBand(sketch.regions.junta, [axisX, -0.285, 0.004], thighW * 0.46 + 0.006, 0.016);

  const kneeY = -0.43;
  pushEllipsoid(sketch.regions.junta, { center: [axisX, kneeY, 0], radii: [0.046, 0.044, 0.046] });
  if (m.perna === 'esporao') {
    // Joelheira em ponta para a frente.
    pushBeam(sketch.regions.acento, [axisX, kneeY - 0.03, 0.04], [axisX, kneeY + 0.05, 0.12], [0.056, 0.046], [0, 0]);
  } else {
    // Joelheira em concha.
    pushEllipsoid(sketch.regions.acento, { center: [axisX, kneeY + 0.005, 0.042], radii: [0.042, 0.05, 0.022], exponent: 0.7 });
  }
  addPoint(sketch, 'joelho', [axisX, kneeY, 0], [1, 0, 0], true);

  // Canela: bota grande que alarga embaixo.
  const shinTop = -0.465;
  const shinBottom = -0.845;
  const shinW = Math.min(0.15, (slim ? 0.118 : 0.138) * bulk);
  const flare = slim ? 1.06 : 1.14;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (shinTop + shinBottom) / 2, 0.006],
    length: shinTop - shinBottom,
    bottom: [Math.min(0.162, shinW * flare), shinW * flare * 1.08],
    top: [shinW * 0.9, shinW],
  });
  if (m.perna === 'blindada') {
    // Placa de canela na frente, em cúpula.
    pushEllipsoid(sketch.regions.placa, { center: [axisX, -0.64, shinW * 0.5 + 0.004], radii: [shinW * 0.38, 0.12, 0.02], exponent: 0.7 });
  }
  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = -0.56 - i * 0.06;
    const fallback: Vec3 = [axisX + Math.min(shinW * 0.5 + 0.006, 0.079), y, 0.006];
    pushBox(sketch.regions.acento, attachCenter(sketch, [0.3, y, 0.006], [-1, 0, 0], 0.01, fallback, 0.6, ['placa']), [0.01, 0.035, shinW * 0.6]);
  }
  if (level >= 3) {
    pushBox(sketch.regions.emissivo, [axisX, -0.26, thighW * 0.48 + 0.003], [0.012, 0.11, 0.006]);
  }
  // Anel do tornozelo.
  pushBand(sketch.regions.acento, [axisX, shinBottom + 0.01, 0.006], Math.min(0.083, (shinW * flare) / 2 + 0.004), 0.02);

  // Pé grande: cunha arredondada com biqueira em cúpula e calcanhar.
  const footLength = slim ? 0.28 : 0.31;
  const footW = Math.min(0.16, (slim ? 0.135 : 0.155) * bulk);
  const footZ = 0.03;
  // Tornozelo: junta que entra na bota e no pé, para o pé nunca ficar solto.
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.855, 0.012], radii: [0.052, 0.034, 0.055] });
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.905, footZ],
    length: 0.09,
    bottom: [footW, footLength],
    top: [footW * 0.78, footLength * 0.62],
  });
  pushEllipsoid(sketch.regions.acento, {
    center: [axisX, -0.95, footZ + footLength * 0.3],
    radii: [footW * 0.46, 0.05, footLength * 0.22],
    dome: true,
    exponent: 0.75,
  });
  // Sola escura.
  pushBox(sketch.regions.junta, [axisX, -0.944, footZ], [footW * 0.92, 0.012, footLength * 0.94]);
  if (m.perna === 'esporao') {
    // Esporão no calcanhar: pé de ave ou de fera.
    pushBeam(sketch.regions.acento, [axisX, -0.9, footZ - footLength * 0.4], [axisX, -0.94, -0.128], [0.034, 0.034], [0, 0]);
  }
  addPoint(sketch, 'pe', [axisX, -0.95, footZ], [0, -1, 0]);
}

/** Costas: origem no encaixe, ocupa z <= 0. Propulsores apontam para -Y. O motivo escolhe asas, élitro, cauda ou capa. */
export function buildBackpack(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = familyBulk(model.familia, model.peso);
  const accent = sketch.regions.acento;

  const packW = Math.min(0.3, 0.24 * bulk * rng.nextRange(0.96, 1.04));
  pushFrustum(sketch.regions.placa, {
    center: [0, -0.02, -0.07],
    length: 0.28,
    bottom: [packW * 0.85, 0.12],
    top: [packW, 0.13],
  });
  pushBox(sketch.regions.junta, [0, 0.02, -0.012], [packW * 0.5, 0.12, 0.02]);

  for (const [i, side] of [-1, 1].entries()) {
    const x = side * packW * 0.32;
    pushCylinder(sketch.regions.junta, { center: [x, -0.19, -0.09], length: 0.08, radiusBottom: 0.04, radiusTop: 0.03, sides: sides(sketch, 6), caps: false });
    // Chama: o anel brilhante entra na boca do bocal (raio maior que o do tubo, para encostar nele).
    pushCylinder(sketch.regions.emissivo, { center: [x, -0.231, -0.09], length: 0.012, radiusBottom: 0.034, radiusTop: 0.043, sides: sides(sketch, 6) });
    addPoint(sketch, `propulsor_${i + 1}`, [x, -0.24, -0.09], [0, -1, 0]);
  }

  const edge = packW / 2;
  switch (m.costas) {
    case 'tanques':
      for (const side of [-1, 1]) {
        pushCylinder(accent, { center: [side * (edge + 0.012), -0.02, -0.08], length: 0.2, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 6) });
      }
      break;
    case 'asas_inseto':
      // Dois pares de asas finas, abertas para trás.
      for (const side of [-1, 1]) {
        pushBeam(accent, [side * edge, 0.07, -0.06], [side * (edge + 0.13), 0.14, -0.13], [0.12, 0.01], [0.06, 0.01]);
        pushBeam(accent, [side * edge, -0.02, -0.07], [side * (edge + 0.1), -0.09, -0.12], [0.09, 0.01], [0.04, 0.01]);
      }
      break;
    case 'elitro':
      // Casco em duas metades sobre as costas, abrindo um pouco embaixo.
      for (const side of [-1, 1]) {
        pushBeam(accent, [side * edge * 0.5, 0.11, -0.128], [side * (edge * 0.55 + 0.03), -0.27, -0.19], [edge * 0.92, 0.04], [edge * 0.7, 0.03]);
      }
      // Costura central entre as metades: larga o bastante para entrar nas duas.
      pushBeam(sketch.regions.junta, [0, 0.1, -0.13], [0, -0.22, -0.18], [0.03, 0.03], [0.03, 0.03]);
      break;
    case 'asas_ave':
      // Asa de ave: o osso da asa por cima e três penas em leque.
      for (const side of [-1, 1]) {
        pushBeam(sketch.regions.junta, [side * edge * 0.55, 0.05, -0.08], [side * 0.27, 0.17, -0.2], [0.03, 0.02], [0.014, 0.012]);
        pushBeam(accent, [side * edge * 0.85, 0.05, -0.11], [side * 0.28, 0.12, -0.21], [0.075, 0.014], [0.03, 0.01]);
        pushBeam(accent, [side * edge * 0.85, 0.0, -0.11], [side * 0.26, -0.06, -0.21], [0.07, 0.014], [0.025, 0.01]);
        pushBeam(accent, [side * edge * 0.8, -0.06, -0.11], [side * 0.2, -0.24, -0.19], [0.065, 0.014], [0.02, 0.01]);
      }
      break;
    case 'asas_morcego':
      // Asa de morcego: osso que sobe até um "cotovelo" e membranas que caem em pontas.
      for (const side of [-1, 1]) {
        const elbow: Vec3 = [side * 0.19, 0.17, -0.15];
        // O osso nasce dentro da mochila (no LOD baixo a quina da mochila é chanfrada).
        pushBeam(sketch.regions.junta, [side * edge * 0.55, 0.06, -0.08], elbow, [0.026, 0.02], [0.018, 0.016]);
        pushBeam(sketch.regions.junta, elbow, [side * 0.29, 0.06, -0.2], [0.018, 0.016], [0.008, 0.008]);
        pushBeam(accent, [side * 0.15, 0.14, -0.14], [side * 0.17, -0.2, -0.17], [0.11, 0.008], [0.015, 0.008]);
        pushBeam(accent, [side * 0.235, 0.12, -0.18], [side * 0.27, -0.08, -0.2], [0.07, 0.008], [0.01, 0.008]);
      }
      break;
    case 'cauda': {
      // Cauda em segmentos, descendo e indo para trás, com a ponta erguida.
      const w = 0.075 * bulk;
      const pts: Vec3[] = [
        [0, -0.12, -0.13],
        [0, -0.26, -0.24],
        [0, -0.33, -0.34],
        [0, -0.3, -0.45],
      ];
      const widths = [w, w * 0.8, w * 0.55, 0];
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const wa = widths[i] ?? 0;
        const wb = widths[i + 1] ?? 0;
        if (!a || !b) continue;
        pushBeam(i === pts.length - 2 ? accent : sketch.regions.placa, a, b, [wa, wa * 0.9], [wb, wb * 0.9]);
      }
      addPoint(sketch, 'cauda', pts[2] ?? [0, -0.33, -0.34], [0, 0, -1], true);
      break;
    }
    case 'capa':
      // Capa que cai dos ombros até o joelho, mais larga embaixo, presa por dois fechos.
      // A capa sai de dentro das costas da mochila; os fechos prendem as duas.
      pushBeam(accent, [0, 0.1, -0.128], [0, -0.75, -0.25], [0.34, 0.014], [0.5, 0.014]);
      for (const side of [-1, 1]) {
        pushBox(sketch.regions.junta, [side * Math.min(0.1, edge * 0.75), 0.095, -0.138], [0.04, 0.04, 0.02]);
      }
      break;
  }
  if (level >= 2) {
    pushBox(sketch.regions.emissivo, [0, 0.06, -0.132], [packW * 0.4, 0.015, 0.006]);
  }
  addPoint(sketch, 'mochila', [0, 0, -0.14], [0, 0, -1], true);
}
