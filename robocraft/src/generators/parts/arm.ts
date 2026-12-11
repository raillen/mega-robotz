// Braço modular: ombro, braço, cotovelo, antebraço e mão. A arma entra na mão ou no antebraço.
// Convenção do lado esquerdo: origem no encaixe do ombro, +X para fora, o braço desce em -Y.

import { pushBeam, pushBox, pushCylinder, pushFrustum } from '../../core/geometry/mesh.ts';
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

  // Ombreira: a peça mais visível do braço na câmera isométrica. O motivo decide o tamanho e o enfeite.
  const heavy = m.ombro === 'pesado';
  const padWidth = Math.min(0.18, (heavy ? 0.16 : m.ombro === 'leve' ? 0.12 : 0.13) * bulk * jitter());
  const padDepth = Math.min(0.24, (heavy ? 0.2 : m.ombro === 'leve' ? 0.14 : 0.17) * bulk);
  const padHeight = heavy ? 0.12 : 0.1;
  const padTop = -0.005 + padHeight / 2;
  pushFrustum(sketch.regions.placa, {
    center: [axisX + 0.005, -0.005, 0.02],
    length: padHeight,
    bottom: [padWidth * 0.85, padDepth * 0.85],
    top: [padWidth, padDepth],
  });
  if (m.ombro !== 'leve' || level >= 1) {
    // Faixa de destaque na ombreira (a cor do arquétipo).
    pushBox(sketch.regions.acento, [axisX + padWidth / 2 + 0.004, -0.005, 0.02], [0.008, 0.06, padDepth * 0.7]);
  }
  if (heavy) {
    // Ombreira de armadura: cúpula por cima, maior que o braço.
    pushFrustum(sketch.regions.acento, {
      center: [axisX + 0.005, padTop + 0.02, 0.02],
      length: 0.04,
      bottom: [padWidth * 0.9, padDepth * 0.9],
      top: [padWidth * 0.55, padDepth * 0.6],
    });
  } else if (m.ombro === 'espinhos') {
    // Espinhos para cima e para fora: fera ou demônio.
    for (const dz of [0.05, -0.02]) {
      pushBeam(sketch.regions.acento, [axisX + 0.02, padTop - 0.01, dz], [axisX + 0.06, padTop + 0.08, dz - 0.01], [0.032, 0.032], [0, 0]);
    }
  }

  // Braço.
  const upperTop = -0.06;
  const upperBottom = -0.29;
  const upperW = 0.088 * bulk * jitter();
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (upperTop + upperBottom) / 2, 0],
    length: upperTop - upperBottom,
    bottom: [upperW * 0.9, upperW * 0.95],
    top: [upperW, upperW],
  });

  // Cotovelo: junta escura, é o "músculo" do Tinpet aparecendo.
  const elbowY = -0.33;
  pushCylinder(sketch.regions.junta, {
    center: [axisX, elbowY, 0],
    length: 0.075 * bulk,
    radiusBottom: 0.04,
    radiusTop: 0.04,
    sides: sides(sketch, 6),
    axis: 'x',
  });
  addPoint(sketch, 'cotovelo', [axisX, elbowY, 0], [1, 0, 0], true);

  // Antebraço: o motivo diz se afunila no pulso (rápido) ou alarga (pesado).
  const forearmTopY = -0.36;
  const forearmBottomY = -0.6;
  const forearmW = 0.104 * bulk * jitter();
  const forearmD = 0.114 * bulk;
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

  const wristY = forearmBottomY - 0.005;
  const handEndY = wristY - 0.09;
  if (!options.replaceHand) {
    pushBox(sketch.regions.junta, [axisX, (wristY + handEndY) / 2, forearmCenterZ + 0.005], [0.068, wristY - handEndY, 0.085]);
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
