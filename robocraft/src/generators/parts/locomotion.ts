// Locomoção: o que a peça de perna usa para andar. Nas referências do Medarot R a parte de baixo
// muda tudo na silhueta: esteira de tanque (TND, Piggyback), rodas (DGI, KKG, Iron Horse),
// propulsor flutuante (Airy Ram, ONF) e várias pernas de inseto (Gairot, BTA).
//
// Cada lado do robô monta a sua metade: duas esteiras, duas rodas, dois propulsores, quatro pernas.
// Tudo na convenção do lado esquerdo, dentro do envelope da perna, com o fundo em -0,95 m (o chão).

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import { addPoint, attachCenter, sides, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from './body.ts';

const AXIS_X = 0.005;
const GROUND = -0.95;

/** Quadril: junta esférica cinza que liga a peça ao chassi, igual em toda locomoção. */
function hip(sketch: PartSketch): void {
  pushEllipsoid(sketch.regions.junta, { center: [AXIS_X, -0.035, 0], radii: [0.046, 0.046, 0.046] });
}

/** Esteira de tanque: um laço de lagarta (duas rodas motrizes e a faixa entre elas) com saia lateral. */
export function buildTreads(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);
  // Laço da lagarta: duas rodas nas pontas e uma faixa entre elas (forma de estádio vista de lado).
  const height = 0.3 * rng.nextRange(0.96, 1.04);
  const radius = height / 2;
  const width = Math.min(0.14, 0.13 * bulk);
  const zFront = 0.2 - radius - 0.004;
  const zBack = -0.13 + radius + 0.004;
  const cy = GROUND + radius;
  const treadTop = GROUND + height;
  // Suporte: coluna grossa com sanfona, do quadril até o casco da esteira.
  const strutW = 0.1 * bulk;
  const strutTop = -0.06;
  const strutBottom = treadTop + 0.04;
  pushCylinder(r.placa, { center: [AXIS_X, (strutTop + strutBottom) / 2, 0.02], length: strutTop - strutBottom, radiusBottom: strutW * 0.55, radiusTop: strutW * 0.45, sides: sides(sketch, 10) });
  const bands = Math.max(2, Math.round((strutTop - strutBottom) / 0.09));
  for (let i = 0; i < bands; i += 1) pushBand(r.junta, [AXIS_X, strutTop - 0.06 - i * ((strutTop - strutBottom - 0.08) / Math.max(1, bands - 1)), 0.02], strutW * 0.5 + 0.006, 0.016);
  for (const z of [zFront, zBack]) {
    pushCylinder(r.junta, { center: [AXIS_X, cy, z], length: width, radiusBottom: radius, radiusTop: radius, sides: sides(sketch, 16), axis: 'x' });
  }
  pushBox(r.junta, [AXIS_X, cy, (zFront + zBack) / 2], [width, height, zFront - zBack]);
  // Rodas de apoio na face de fora e dentro, em cinza claro (o "Tinpet" da esteira).
  const wheels = sketch.lod >= 2 ? 2 : 4;
  for (let i = 0; i < wheels; i += 1) {
    const z = zBack + ((zFront - zBack) * i) / (wheels - 1);
    for (const side of [-1, 1]) {
      pushCylinder(r.acento, { center: [AXIS_X + side * (width / 2 + 0.003), cy, z], length: 0.008, radiusBottom: radius * 0.62, radiusTop: radius * 0.55, sides: sides(sketch, 12), axis: 'x' });
    }
  }
  // Garras da lagarta: ranhuras no topo e embaixo (só de perto).
  if (sketch.lod === 0) {
    for (let i = 0; i < 7; i += 1) {
      const z = zBack + ((zFront - zBack) * (i + 0.5)) / 7;
      pushBox(r.placa, [AXIS_X, cy + radius - 0.004, z], [width * 0.96, 0.014, 0.018]);
    }
  }
  // Para-lama: casco por cima da esteira, na cor da peça, com faixa de destaque.
  const fenderLen = zFront - zBack + radius * 1.1;
  pushEllipsoid(r.placa, { center: [AXIS_X, cy + radius * 0.55, (zFront + zBack) / 2], radii: [width / 2 + 0.006, radius * 0.75, fenderLen / 2], dome: true, exponent: 0.55 });
  pushBox(r.acento, [AXIS_X + width / 2 + 0.004, cy + radius * 0.62, (zFront + zBack) / 2], [0.008, 0.03, fenderLen * 0.7]);
  // Farol na frente do para-lama.
  pushCylinder(r.emissivo, { center: [AXIS_X, cy + radius * 0.75, (zFront + zBack) / 2 + fenderLen / 2 - 0.01], length: 0.012, radiusBottom: 0.022, radiusTop: 0.02, sides: sides(sketch, 10), axis: 'z' });
  if (level >= 2) {
    for (const dz of [-0.05, 0.05]) pushEllipsoid(r.junta, { center: [AXIS_X + width / 2 + 0.006, cy + radius * 0.45, (zFront + zBack) / 2 + dz], radii: [0.008, 0.008, 0.008] });
  }
  addPoint(sketch, 'joelho', [AXIS_X, -0.43, 0.02], [1, 0, 0], true);
  addPoint(sketch, 'pe', [AXIS_X, GROUND, (zFront + zBack) / 2], [0, -1, 0]);
}

/** Roda: perna curta com garfo e uma roda grande no lugar do pé (patins, moto, monociclo). */
export function buildWheel(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);
  // Coxa com casco, igual à perna de andar, para a roda ler como "perna" e não como carro.
  const thighW = 0.104 * bulk;
  pushCylinder(r.placa, { center: [AXIS_X, -0.22, 0], length: 0.28, radiusBottom: thighW * 0.43, radiusTop: thighW * 0.5, sides: sides(sketch, 10) });
  pushEllipsoid(r.placa, { center: [AXIS_X, -0.16, 0.006], radii: [Math.min(0.08, thighW * 0.68), 0.1, Math.min(0.075, thighW * 0.7)], exponent: 0.66 });
  const kneeY = -0.4;
  pushEllipsoid(r.junta, { center: [AXIS_X, kneeY, 0], radii: [0.044, 0.042, 0.044] });
  pushEllipsoid(r.acento, { center: [AXIS_X, kneeY + 0.005, 0.04], radii: [0.04, 0.046, 0.02], exponent: 0.7 });
  addPoint(sketch, 'joelho', [AXIS_X, kneeY, 0], [1, 0, 0], true);

  // Roda: pneu escuro, aro na cor da peça, cubo de destaque e raios.
  const radius = Math.min(0.16, 0.15 * rng.nextRange(0.96, 1.04));
  const width = 0.07 * Math.min(1.15, bulk);
  const cz = 0.035;
  const cy = GROUND + radius;
  // Garfo: duas hastes do joelho ao eixo, uma de cada lado do pneu.
  for (const side of [-1, 1]) {
    const x = AXIS_X + side * (width / 2 + 0.012);
    pushBeam(r.placa, [AXIS_X + side * 0.02, kneeY - 0.03, 0.005], [x, cy, cz], [0.034, 0.03], [0.022, 0.026]);
  }
  pushCylinder(r.junta, { center: [AXIS_X, cy, cz], length: width, radiusBottom: radius, radiusTop: radius, sides: sides(sketch, 24), axis: 'x' });
  for (const side of [-1, 1]) {
    pushCylinder(r.placa, { center: [AXIS_X + side * (width / 2), cy, cz], length: 0.01, radiusBottom: radius * 0.72, radiusTop: radius * 0.66, sides: sides(sketch, 18), axis: 'x' });
  }
  pushCylinder(r.acento, { center: [AXIS_X, cy, cz], length: width + 0.04, radiusBottom: radius * 0.22, radiusTop: radius * 0.22, sides: sides(sketch, 12), axis: 'x' });
  if (sketch.lod < 2) {
    const spokes = 5;
    for (let i = 0; i < spokes; i += 1) {
      const a = (i / spokes) * Math.PI * 2;
      const tip: Vec3 = [AXIS_X + width / 2 + 0.006, cy + Math.cos(a) * radius * 0.62, cz + Math.sin(a) * radius * 0.62];
      pushBeam(r.acento, [AXIS_X + width / 2 + 0.006, cy, cz], tip, [0.016, 0.01], [0.012, 0.008]);
    }
  }
  // Para-lama curto em cima do pneu.
  pushEllipsoid(r.placa, { center: [AXIS_X, cy + radius * 0.82, cz - 0.01], radii: [width / 2 + 0.008, 0.035, radius * 0.75], dome: true, exponent: 0.6 });
  if (level >= 3) pushCylinder(r.emissivo, { center: [AXIS_X + width / 2 + 0.022, cy, cz], length: 0.006, radiusBottom: radius * 0.12, radiusTop: radius * 0.1, sides: sides(sketch, 10), axis: 'x' });
  addPoint(sketch, 'pe', [AXIS_X, GROUND, cz], [0, -1, 0]);
}

/** Propulsor flutuante: saia em três degraus que afina até um jato aceso perto do chão. */
export function buildHover(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);
  const w0 = Math.min(0.165, 0.15 * bulk * rng.nextRange(0.97, 1.03));
  const d0 = Math.min(0.24, 0.22 * bulk);
  // Três degraus de saia, cada um mais estreito, com um anel de junta entre eles (o "sanfonado").
  // Cada degrau anda para dentro: as duas metades se juntam numa saia só, que termina em dois jatos colados.
  const tiers: readonly [number, number, number, number, number][] = [
    // Cada degrau entra 1 cm no de cima: no LOD baixo os anéis somem e os degraus têm de se tocar sozinhos.
    [-0.05, -0.36, 1, 0.86, -0.004],
    [-0.35, -0.62, 0.8, 0.62, -0.024],
    [-0.61, -0.84, 0.56, 0.3, -0.042],
  ];
  const jetX = -0.052;
  tiers.forEach(([top, bottom, ws, we, x], i) => {
    pushFrustum(i === 1 ? r.acento : r.placa, {
      center: [x, (top + bottom) / 2, 0.035],
      length: top - bottom,
      top: [w0 * ws, d0 * ws],
      bottom: [w0 * we, d0 * we],
    });
    if (i < 2) pushBand(r.junta, [x, bottom - 0.01, 0.035], (w0 * we) / 2 + 0.004, 0.02);
  });
  // Bocal e chama: o fundo da peça é a chama acesa (o robô paira sobre ela).
  // O bocal entra no último degrau e a chama entra no bocal: nada fica boiando.
  pushCylinder(r.junta, { center: [jetX, -0.853, 0.035], length: 0.036, radiusBottom: w0 * 0.2, radiusTop: w0 * 0.15, sides: sides(sketch, 12) });
  pushFrustum(r.emissivo, { center: [jetX, -0.909, 0.035], length: 0.082, top: [w0 * 0.34, w0 * 0.34], bottom: [0.02, 0.02] });
  // Aletas laterais: dão direção à silhueta, como nas saias do Magicalcard e do Airy Ram.
  pushBeam(r.acento, [AXIS_X + w0 * 0.3, -0.2, 0.035], [0.076, -0.5, 0.0], [0.05, 0.016], [0.012, 0.01]);
  for (let i = 0; i < Math.min(level, 3); i += 1) {
    // Rebites colados na frente real da saia (o loft arredonda a quina).
    const x = AXIS_X + w0 * 0.3;
    const y = -0.12 - i * 0.07;
    pushEllipsoid(r.junta, { center: attachCenter(sketch, [x, y, 1], [0, 0, -1], 0.016, [x, y, 0.11], 0.5, ['placa']), radii: [0.008, 0.008, 0.008] });
  }
  addPoint(sketch, 'joelho', [AXIS_X, -0.4, 0.035], [1, 0, 0], true);
  addPoint(sketch, 'pe', [jetX, GROUND, 0.035], [0, -1, 0]);
}

/** Várias pernas: um tórax de inseto no quadril e duas pernas articuladas por lado (quatro no robô). */
export function buildMultiLeg(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const r = sketch.regions;
  hip(sketch);
  // Coluna do quadril até o abdome, e o abdome de inseto baixo, que segura as pernas.
  pushCylinder(r.placa, { center: [AXIS_X, -0.27, 0.02], length: 0.44, radiusBottom: 0.04, radiusTop: 0.036, sides: sides(sketch, 10) });
  pushBand(r.junta, [AXIS_X, -0.14, 0.02], 0.046, 0.016);
  pushBand(r.junta, [AXIS_X, -0.26, 0.02], 0.046, 0.016);
  pushBand(r.junta, [AXIS_X, -0.38, 0.02], 0.046, 0.016);
  const bodyY = -0.56;
  pushEllipsoid(r.placa, { center: [AXIS_X, bodyY, 0.035], radii: [0.085, 0.085, 0.155], exponent: 0.7 });
  pushEllipsoid(r.acento, { center: [AXIS_X + 0.005, bodyY + 0.04, 0.035], radii: [0.07, 0.06, 0.12], dome: true, exponent: 0.8 });
  const thick = 0.068 * bulk;
  for (const [zHip, zFoot] of [[0.12, 0.168], [-0.05, -0.098]] as const) {
    const jitter = rng.nextRange(-0.01, 0.01);
    const shoulder: Vec3 = [AXIS_X + 0.045, bodyY - 0.02, zHip];
    // Joelho acima do ombro, como pata de inseto: a perna sobe e depois desce até o chão.
    const knee: Vec3 = [0.052, bodyY + 0.07 + jitter, zFoot + (zFoot > 0 ? -0.005 : 0.005)];
    const foot: Vec3 = [0.05, GROUND + 0.026, zFoot];
    pushEllipsoid(r.junta, { center: shoulder, radii: [0.032, 0.032, 0.032] });
    pushBeam(r.placa, shoulder, knee, [thick, thick * 0.9], [thick * 0.85, thick * 0.8]);
    pushEllipsoid(r.junta, { center: knee, radii: [0.03, 0.03, 0.03] });
    pushBeam(r.placa, knee, [foot[0], foot[1] + 0.012, foot[2]], [thick * 0.95, thick * 0.9], [thick * 0.7, thick * 0.65]);
    pushBand(r.acento, [(knee[0] + foot[0]) / 2, knee[1] - 0.1, (knee[2] + foot[2]) / 2], thick * 0.46, 0.022);
    // Pé: ponta arredondada que toca o chão.
    pushEllipsoid(r.acento, { center: foot, radii: [0.026, 0.026, 0.026], exponent: 0.8 });
  }
  if (level >= 2) pushBox(r.emissivo, [AXIS_X + 0.079, bodyY, 0.035], [0.006, 0.03, 0.12]);
  addPoint(sketch, 'joelho', [0.052, bodyY + 0.07, 0.035], [1, 0, 0], true);
  addPoint(sketch, 'pe', [AXIS_X, GROUND, 0.035], [0, -1, 0]);
}
