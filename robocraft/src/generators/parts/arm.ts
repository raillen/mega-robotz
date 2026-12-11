// Braço modular: ombro, braço, cotovelo, antebraço e mão. A arma entra na mão ou no antebraço.
// Convenção do lado esquerdo: origem no encaixe do ombro, +X para fora, o braço desce em -Y.

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity } from '../../model/contract.ts';
import { motif } from '../../model/motifs.ts';
import { addPoint, sides, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';

/** Medidas do braço que as armas usam para se prender. */
export interface ArmFrame {
  readonly bulk: number;
  /** X do centro do antebraço. */
  readonly axisX: number;
  /** Face externa do antebraço (+X). */
  readonly forearmOuterX: number;
  /** Face da frente do antebraço (+Z). */
  readonly forearmFrontZ: number;
  readonly forearmCenterZ: number;
  readonly forearmTopY: number;
  readonly forearmBottomY: number;
  readonly forearmWidth: number;
  /** Onde a mão começa (pulso) e termina. */
  readonly wristY: number;
  readonly handEndY: number;
}

export interface ArmBuildOptions {
  readonly model: PartModel;
  readonly rarity: Rarity;
  readonly rng: DeterministicRng;
  /** true quando a arma substitui a mão (montagem "mao"). */
  readonly replaceHand: boolean;
}

export function buildArm(sketch: PartSketch, options: ArmBuildOptions): ArmFrame {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const m = motif(model.familia);
  const bulk = familyBulk(model.familia, model.peso);
  const axisX = 0.04;
  const jitter = (): number => rng.nextRange(0.94, 1.06);

  // Junta esférica do ombro: o Tinpet aparecendo, cinza e brilhante, como nas referências do Medarot R.
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.02, 0.01], radii: [0.052, 0.052, 0.052] });

  // Ombreira: a peça mais visível do braço na câmera isométrica. Grande, em cúpula, maior que o braço
  // (o "brinquedo" das referências: ombro, mão e pé grandes num corpo pequeno).
  const heavy = m.ombro === 'pesado';
  const padWidth = Math.min(0.176, (heavy ? 0.175 : m.ombro === 'leve' ? 0.13 : 0.155) * bulk * jitter());
  const padDepth = Math.min(0.24, (heavy ? 0.22 : m.ombro === 'leve' ? 0.15 : 0.19) * bulk);
  const padHeight = heavy ? 0.13 : m.ombro === 'leve' ? 0.09 : 0.11;
  const padX = axisX + 0.01;
  const padY = -0.005;
  const padTop = padY + padHeight / 2;
  // Casco da ombreira: superelipsóide (almofada) com a metade de baixo achatada.
  pushEllipsoid(sketch.regions.placa, {
    center: [padX, padY, 0.015],
    radii: [padWidth / 2, padHeight / 2, padDepth / 2],
    exponent: m.ombro === 'leve' ? 0.8 : 0.66,
  });
  if (m.ombro !== 'leve' || level >= 1) {
    // Faixa de destaque na lateral da ombreira (a cor do arquétipo), como friso de brinquedo.
    pushFrustum(sketch.regions.acento, { center: [padX + padWidth / 2 - 0.005, padY, 0.015], length: 0.012, axis: 'x', bottom: [padHeight * 0.45, padDepth * 0.62], top: [padHeight * 0.4, padDepth * 0.56] });
  }
  if (heavy) {
    // Ombreira de armadura: cúpula por cima, na cor de destaque.
    pushEllipsoid(sketch.regions.acento, { center: [padX, padTop - 0.012, 0.015], radii: [padWidth * 0.42, 0.04, padDepth * 0.42], dome: true, exponent: 0.8 });
  } else if (m.ombro === 'espinhos') {
    // Espinhos para cima e para fora: fera ou demônio.
    for (const dz of [0.06, -0.02]) {
      pushBeam(sketch.regions.acento, [padX + 0.02, padTop - 0.015, dz], [padX + 0.065, padTop + 0.08, dz - 0.01], [0.036, 0.036], [0, 0]);
    }
  }
  // Rebites em fila na ombreira (folhas de conceito da série): detalhe de raridade.
  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const dz = (i - 1) * padDepth * 0.25;
    pushEllipsoid(sketch.regions.junta, { center: [padX + padWidth * 0.36, padY + padHeight * 0.3, 0.015 + dz], radii: [0.009, 0.009, 0.009] });
  }

  // Braço: Tinpet fino e redondo, a armadura fica no antebraço.
  const upperTop = -0.07;
  const upperBottom = -0.29;
  const upperW = 0.082 * bulk * jitter();
  pushCylinder(sketch.regions.placa, {
    center: [axisX, (upperTop + upperBottom) / 2, 0],
    length: upperTop - upperBottom,
    radiusBottom: (upperW * 0.92) / 2,
    radiusTop: upperW / 2,
    sides: sides(sketch, 10),
  });

  // Cotovelo: junta esférica com um anel, o "músculo" do Tinpet aparecendo.
  const elbowY = -0.325;
  pushEllipsoid(sketch.regions.junta, { center: [axisX, elbowY, 0], radii: [0.043 * bulk, 0.043, 0.043] });
  pushBand(sketch.regions.junta, [axisX, upperBottom + 0.004, 0], (upperW * 0.92) / 2 + 0.006, 0.016);
  addPoint(sketch, 'cotovelo', [axisX, elbowY, 0], [1, 0, 0], true);

  // Antebraço: o motivo diz se afunila no pulso (rápido) ou alarga (pesado).
  const forearmTopY = -0.36;
  const forearmBottomY = -0.6;
  const forearmW = 0.118 * bulk * jitter();
  const forearmD = 0.124 * bulk;
  const forearmCenterZ = 0.01;
  const wristScale = m.antebraco === 'afunila' ? 0.78 : 1.08;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (forearmTopY + forearmBottomY) / 2, forearmCenterZ],
    length: forearmTopY - forearmBottomY,
    bottom: [forearmW * wristScale, forearmD * wristScale],
    top: [forearmW, forearmD],
  });
  const forearmOuterX = axisX + (forearmW * Math.max(1, wristScale)) / 2;
  const forearmFrontZ = forearmCenterZ + (forearmD * Math.max(1, wristScale)) / 2;

  if (m.aletaBraco) {
    // Aleta atrás do antebraço, inclinada para trás: lâmina de herói, barbatana, asa.
    const backZ = forearmCenterZ - forearmD / 2;
    pushBeam(sketch.regions.acento, [axisX, forearmTopY - 0.01, backZ + 0.01], [axisX, forearmBottomY + 0.01, -0.13], [0.012, 0.05], [0.012, 0.012]);
  }

  // Detalhe por raridade: placas extras e faixas emissivas, sempre na face externa.
  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = forearmTopY - 0.035 - i * 0.05;
    pushBox(sketch.regions.acento, [forearmOuterX + 0.004, y, forearmCenterZ], [0.008, 0.03, forearmD * 0.6]);
  }
  if (level >= 2) {
    pushBox(sketch.regions.emissivo, [axisX, -0.175, upperW / 2 + 0.003], [upperW * 0.35, 0.14, 0.006]);
  }
  if (level >= 4) {
    pushBox(sketch.regions.emissivo, [forearmOuterX + 0.009, -0.5, forearmCenterZ], [0.004, 0.12, 0.012]);
  }

  // Anel do punho: a manga da manopla (folhas de conceito: anéis em todo pulso e tornozelo).
  const cuffR = (Math.max(forearmW, forearmD) * wristScale) / 2 + 0.005;
  pushBand(sketch.regions.acento, [axisX, forearmBottomY + 0.014, forearmCenterZ], cuffR, 0.022);

  const wristY = forearmBottomY - 0.005;
  const handEndY = wristY - 0.125;
  if (!options.replaceHand) {
    // Mão grande de brinquedo: punho cerrado em três volumes (palma, dedos enrolados e polegar).
    const hz = forearmCenterZ + 0.008;
    const handW = 0.1 * Math.max(0.9, Math.min(1.12, bulk));
    pushEllipsoid(sketch.regions.junta, { center: [axisX, wristY - 0.012, hz], radii: [0.03, 0.02, 0.03] });
    pushEllipsoid(sketch.regions.placa, { center: [axisX, wristY - 0.055, hz - 0.006], radii: [handW / 2, 0.045, 0.052], exponent: 0.6 });
    pushCylinder(sketch.regions.placa, { center: [axisX, wristY - 0.093, hz + 0.012], length: handW * 0.92, radiusBottom: 0.03, radiusTop: 0.03, sides: sides(sketch, 10), axis: 'x' });
    // Juntas dos dedos: três sulcos escuros na frente do punho.
    for (let i = 0; i < (sketch.lod === 2 ? 0 : 3); i += 1) {
      const x = axisX + (i - 1) * handW * 0.3;
      pushBox(sketch.regions.junta, [x, wristY - 0.093, hz + 0.041], [0.006, 0.03, 0.006]);
    }
    // Polegar do lado de dentro (-X), dobrado sobre os dedos.
    pushEllipsoid(sketch.regions.placa, { center: [axisX - handW * 0.46, wristY - 0.065, hz + 0.022], radii: [0.018, 0.03, 0.02], exponent: 0.8 });
    addPoint(sketch, 'mao', [axisX, handEndY, forearmCenterZ], [0, -1, 0]);
  }

  return {
    bulk,
    axisX,
    forearmOuterX,
    forearmFrontZ,
    forearmCenterZ,
    forearmTopY,
    forearmBottomY,
    forearmWidth: forearmW,
    wristY,
    handEndY,
  };
}
