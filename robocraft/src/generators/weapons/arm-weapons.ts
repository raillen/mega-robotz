// Armas de braço. Cada função desenha no rascunho a partir das medidas do braço (ArmFrame)
// e cria o ponto nomeado obrigatório da família. Em repouso o braço aponta para -Y;
// quando o robô mira, a animação gira o ombro e o mesmo eixo passa a apontar para o alvo.

import { pushBox, pushCylinder, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { MountMode } from '../../model/contract.ts';
import type { ArmFrame } from '../parts/arm.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';

export interface WeaponBuildOptions {
  readonly model: PartModel;
  readonly mount: MountMode;
  readonly level: number;
  readonly rng: DeterministicRng;
}

const DOWN = [0, -1, 0] as const;

/** Lâmina: longa e fina, passa da mão. Na mão vira o próprio antebraço; no antebraço fica presa na face externa. */
export function buildBlade(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = model.familia === 'vespa';
  const width = (vespa ? 0.045 : 0.075) * rng.nextRange(0.92, 1.08);
  const thickness = vespa ? 0.012 : 0.02;

  if (options.mount === 'mao') {
    // Guarda e cabo no lugar da mão.
    pushBox(sketch.regions.junta, [arm.axisX, arm.wristY - 0.025, arm.forearmCenterZ], [0.06, 0.05, 0.08]);
    pushBox(sketch.regions.acento, [arm.axisX, arm.wristY - 0.06, arm.forearmCenterZ], [0.035, 0.02, width + 0.04]);
    const baseY = arm.wristY - 0.07;
    const length = Math.min(0.36, 0.24 + model.peso * 0.025) * rng.nextRange(0.95, 1.0);
    pushFrustum(sketch.regions.placa, {
      center: [arm.axisX, baseY - length / 2, arm.forearmCenterZ],
      length,
      bottom: [thickness * 0.5, width * (vespa ? 0.15 : 0.45)],
      top: [thickness, width],
    });
    if (level >= 2) {
      // Fio da lâmina em cor de destaque.
      pushFrustum(sketch.regions.acento, {
        center: [arm.axisX, baseY - length * 0.45, arm.forearmCenterZ + width * 0.42],
        length: length * 0.8,
        bottom: [thickness * 0.4, 0.006],
        top: [thickness * 0.6, 0.01],
      });
    }
    addPoint(sketch, 'ponta_lamina', [arm.axisX, baseY - length, arm.forearmCenterZ], DOWN);
    addPoint(sketch, 'base_lamina', [arm.axisX, baseY, arm.forearmCenterZ], DOWN, true);
    return;
  }

  // Lâmina de antebraço (estilo ferrão): presa na face externa, passa bem da mão.
  const x = arm.forearmOuterX + thickness / 2 + 0.004;
  const topY = arm.forearmTopY - 0.02;
  const length = Math.min(0.62, 0.46 + model.peso * 0.03);
  pushBox(sketch.regions.junta, [x - 0.002, topY - 0.06, arm.forearmCenterZ], [thickness + 0.006, 0.07, 0.05]);
  pushFrustum(sketch.regions.placa, {
    center: [x, topY - length / 2, arm.forearmCenterZ + 0.01],
    length,
    bottom: [thickness * 0.5, width * 0.2],
    top: [thickness, width],
  });
  if (level >= 2) {
    pushBox(sketch.regions.emissivo, [x, topY - length * 0.35, arm.forearmCenterZ + width * 0.4 + 0.01], [thickness * 0.8, length * 0.45, 0.004]);
  }
  addPoint(sketch, 'ponta_lamina', [x, topY - length, arm.forearmCenterZ + 0.01], DOWN);
  addPoint(sketch, 'base_lamina', [x, topY - 0.06, arm.forearmCenterZ], DOWN, true);
}

/** Tiro: o antebraço termina numa arma de cano único (como o revólver do Metabee). */
export function buildGun(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = model.familia === 'vespa';
  const z = arm.forearmCenterZ;

  // Corpo da arma no lugar da mão.
  const bodyTop = arm.wristY;
  const bodyLength = vespa ? 0.1 : 0.12;
  const bodyW = (vespa ? 0.06 : 0.085) * arm.bulk;
  pushFrustum(sketch.regions.placa, {
    center: [arm.axisX, bodyTop - bodyLength / 2, z],
    length: bodyLength,
    bottom: [bodyW * 0.85, bodyW * 1.05],
    top: [bodyW, bodyW * 1.15],
  });

  if (!vespa) {
    // Tambor de revólver: lê como "tiro" mesmo de longe.
    pushCylinder(sketch.regions.junta, {
      center: [arm.axisX, bodyTop - bodyLength * 0.55, z],
      length: 0.05,
      radiusBottom: bodyW * 0.62,
      radiusTop: bodyW * 0.62,
      sides: sides(sketch, 6),
    });
  }

  // Cano: o comprimento vem do alcance.
  const barrelTop = bodyTop - bodyLength;
  const barrelLength = Math.min(0.3, 0.08 + model.alcance * 0.035) * rng.nextRange(0.96, 1.04);
  const radius = (vespa ? 0.014 : 0.022) * rng.nextRange(0.95, 1.05);
  pushCylinder(sketch.regions.junta, {
    center: [arm.axisX, barrelTop - barrelLength / 2, z],
    length: barrelLength,
    radiusBottom: radius,
    radiusTop: radius * 1.1,
    sides: sides(sketch, 6),
  });
  if (level >= 1) {
    // Freio de boca.
    pushCylinder(sketch.regions.acento, {
      center: [arm.axisX, barrelTop - barrelLength + 0.015, z],
      length: 0.03,
      radiusBottom: radius * 1.45,
      radiusTop: radius * 1.45,
      sides: sides(sketch, 6),
    });
  }
  if (vespa) {
    // Mira telescópica na frente: Vespa é atiradora de precisão.
    pushCylinder(sketch.regions.acento, {
      center: [arm.axisX, bodyTop - 0.06, z + bodyW * 0.6 + 0.015],
      length: 0.08,
      radiusBottom: 0.012,
      radiusTop: 0.012,
      sides: sides(sketch, 6),
    });
    if (level >= 2) {
      pushCylinder(sketch.regions.emissivo, {
        center: [arm.axisX, bodyTop - 0.104, z + bodyW * 0.6 + 0.015],
        length: 0.008,
        radiusBottom: 0.01,
        radiusTop: 0.01,
        sides: sides(sketch, 6),
      });
    }
  }
  addPoint(sketch, 'saida_disparo', [arm.axisX, barrelTop - barrelLength, z], DOWN);
  addPoint(sketch, 'ejetor', [arm.axisX + bodyW / 2, bodyTop - 0.04, z], [1, 0, 0], true);
}

/** Explosivo: casulo de mísseis na frente do antebraço. Munição = número de tubos. */
export function buildMissilePod(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level } = options;
  const vespa = model.familia === 'vespa';
  const tubes = Math.max(2, Math.min(8, model.municao || 4));
  const cols = 2;
  const rows = Math.ceil(tubes / cols);
  const tubeRadius = vespa ? 0.014 : 0.018;
  const spacing = tubeRadius * 2.6;
  const podW = cols * spacing + 0.02;
  const podD = rows * spacing + 0.02;
  const podH = vespa ? 0.2 : 0.17;
  const podTop = arm.forearmTopY - 0.01;
  const podCenter: [number, number, number] = [arm.axisX, podTop - podH / 2, arm.forearmFrontZ + podD / 2 + 0.004];

  pushFrustum(sketch.regions.placa, {
    center: podCenter,
    length: podH,
    bottom: [podW, podD],
    top: [podW * 0.9, podD * 0.85],
  });
  // Trilho que prende o casulo no antebraço.
  pushBox(sketch.regions.junta, [arm.axisX, podTop - podH * 0.4, arm.forearmFrontZ + 0.003], [podW * 0.5, podH * 0.5, 0.008]);
  // Listra de aviso na lateral: código visual "isso explode".
  pushBox(sketch.regions.acento, [arm.axisX + podW / 2 + 0.003, podCenter[1], podCenter[2]], [0.006, podH * 0.6, podD * 0.5]);

  const bottomY = podTop - podH;
  let index = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (index >= tubes) break;
      index += 1;
      const x = arm.axisX + (c - (cols - 1) / 2) * spacing;
      const z = podCenter[2] + (r - (rows - 1) / 2) * spacing;
      // Boca do tubo saindo um pouco do casulo.
      pushCylinder(sketch.regions.junta, {
        center: [x, bottomY - 0.012, z],
        length: 0.024,
        radiusBottom: tubeRadius,
        radiusTop: tubeRadius,
        sides: sides(sketch, 6),
        caps: false,
      });
      if (level >= 2) {
        // Ogiva visível dentro do tubo.
        pushCylinder(sketch.regions.acento, {
          center: [x, bottomY - 0.012, z],
          length: 0.02,
          radiusBottom: tubeRadius * 0.15,
          radiusTop: tubeRadius * 0.7,
          sides: 3,
          caps: false,
        });
      }
      addPoint(sketch, `tubo_missil_${index}`, [x, bottomY - 0.024, z], DOWN);
    }
  }
  addPoint(sketch, 'casulo', [podCenter[0], podCenter[1], podCenter[2]], [0, 0, 1], true);
}

/** Óptico: canhão de laser na frente do antebraço, lente emissiva na ponta e aletas de resfriamento. */
export function buildLaser(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = model.familia === 'vespa';
  const radius = (vespa ? 0.03 : 0.042) * rng.nextRange(0.95, 1.05);
  const z = arm.forearmFrontZ + radius + 0.006;
  const top = arm.forearmTopY - 0.01;
  const length = Math.min(0.44, 0.24 + model.alcance * 0.02);
  const bottom = top - length;

  pushCylinder(sketch.regions.placa, {
    center: [arm.axisX, top - length / 2, z],
    length,
    radiusBottom: radius * (vespa ? 0.8 : 1),
    radiusTop: radius,
    sides: sides(sketch, 8),
  });
  // Aletas de resfriamento: o número cresce com o peso.
  const fins = vespa ? 2 : 3;
  for (let i = 0; i < fins; i += 1) {
    const y = top - 0.04 - i * 0.035;
    pushBox(sketch.regions.junta, [arm.axisX, y, z], [radius * 2.5, 0.012, radius * 2.5]);
  }
  // Lente emissiva na ponta: o brilho é a pista de silhueta do laser.
  pushCylinder(sketch.regions.emissivo, {
    center: [arm.axisX, bottom - 0.012, z],
    length: 0.024,
    radiusBottom: radius * 0.7,
    radiusTop: radius * 0.85,
    sides: sides(sketch, 6),
  });
  if (vespa) {
    // Pontas de foco ao lado da lente.
    for (const side of [-1, 1]) {
      pushBox(sketch.regions.acento, [arm.axisX + side * radius * 0.9, bottom - 0.03, z], [0.008, 0.05, 0.012]);
    }
  } else {
    pushCylinder(sketch.regions.acento, {
      center: [arm.axisX, bottom + 0.02, z],
      length: 0.03,
      radiusBottom: radius * 1.12,
      radiusTop: radius * 1.12,
      sides: sides(sketch, 6),
      caps: false,
    });
  }
  if (level >= 3) {
    pushBox(sketch.regions.emissivo, [arm.axisX, top - length * 0.55, z + radius + 0.002], [0.01, length * 0.4, 0.004]);
  }
  addPoint(sketch, 'emissor', [arm.axisX, bottom - 0.024, z], DOWN);
  addPoint(sketch, 'bateria', [arm.axisX, top - 0.04, z + radius], [0, 0, 1], true);
}
