// Braço modular: ombro, braço, cotovelo, antebraço e mão. A arma entra na mão ou no antebraço.
// Convenção do lado esquerdo: origem no encaixe do ombro, +X para fora, o braço desce em -Y.

import { pushBox, pushCylinder, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity } from '../../model/contract.ts';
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
  const bulk = familyBulk(model.familia, model.peso);
  const vespa = model.familia === 'vespa';
  const axisX = 0.04;
  const jitter = (): number => rng.nextRange(0.94, 1.06);

  // Ombreira: a peça mais visível do braço na câmera isométrica.
  const padWidth = 0.13 * bulk * jitter();
  const padDepth = (vespa ? 0.14 : 0.17) * bulk;
  pushFrustum(sketch.regions.placa, {
    center: [axisX + 0.005, -0.005, 0.02],
    length: 0.1,
    bottom: [padWidth * 0.85, padDepth * 0.85],
    top: [padWidth, padDepth],
  });
  if (!vespa || level >= 1) {
    // Faixa de destaque na ombreira (a cor do arquétipo).
    pushBox(sketch.regions.acento, [axisX + padWidth / 2 + 0.004, -0.005, 0.02], [0.008, 0.06, padDepth * 0.7]);
  }

  // Braço.
  const upperTop = -0.06;
  const upperBottom = -0.29;
  const upperW = 0.075 * bulk * jitter();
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

  // Antebraço: Vespa afunila em direção ao pulso, Couraceiro alarga.
  const forearmTopY = -0.36;
  const forearmBottomY = -0.6;
  const forearmW = 0.09 * bulk * jitter();
  const forearmD = 0.1 * bulk;
  const forearmCenterZ = 0.01;
  const wristScale = vespa ? 0.78 : 1.08;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (forearmTopY + forearmBottomY) / 2, forearmCenterZ],
    length: forearmTopY - forearmBottomY,
    bottom: [forearmW * wristScale, forearmD * wristScale],
    top: [forearmW, forearmD],
  });
  const forearmOuterX = axisX + (forearmW * Math.max(1, wristScale)) / 2;
  const forearmFrontZ = forearmCenterZ + (forearmD * Math.max(1, wristScale)) / 2;

  // Detalhe por raridade: placas extras e faixas emissivas, sempre na face externa.
  for (let i = 0; i < level; i += 1) {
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
    pushBox(sketch.regions.junta, [axisX, (wristY + handEndY) / 2, forearmCenterZ + 0.005], [0.055, wristY - handEndY, 0.07]);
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
