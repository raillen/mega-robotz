// Armas de braço. Cada função desenha no rascunho a partir das medidas do braço (ArmFrame)
// e cria o ponto nomeado obrigatório da família. Em repouso o braço aponta para -Y;
// quando o robô mira, a animação gira o ombro e o mesmo eixo passa a apontar para o alvo.

import { pushBeam, pushBox, pushCylinder, pushFrustum } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { ImpactVariant, PartModel } from '../../model/catalog.ts';
import type { MountMode } from '../../model/contract.ts';
import { motif } from '../../model/motifs.ts';
import type { ArmFrame } from '../parts/arm.ts';
import { addPoint, attachCenter, frontZ, sides, sideX, type PartSketch } from '../sketch.ts';

export interface WeaponBuildOptions {
  readonly model: PartModel;
  readonly mount: MountMode;
  readonly level: number;
  readonly rng: DeterministicRng;
}

const DOWN = [0, -1, 0] as const;

/**
 * Frente real do antebraço numa altura y (o loft arredonda as quinas e o antebraço afunila ou alarga).
 * Tudo que vai na frente do braço encosta aqui e afunda `sink` metros, para nunca ficar boiando.
 */
function forearmFront(sketch: PartSketch, arm: ArmFrame, y: number, sink = 0.004): number {
  return frontZ(sketch, arm.axisX, y, arm.forearmFrontZ, ['placa']) - sink;
}

/** Lâmina: longa e fina, passa da mão. Na mão vira o próprio antebraço; no antebraço fica presa na face externa. */
export function buildBlade(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = motif(model.familia).esguio;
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
  const topY = arm.forearmTopY - 0.02;
  // A presilha afunda 4 mm na lateral real do antebraço; a lâmina nasce dentro da presilha.
  const face = sideX(sketch, 1, topY - 0.06, arm.forearmCenterZ, arm.forearmOuterX, ['placa']);
  const x = face + thickness / 2 + 0.002;
  const length = Math.min(0.62, 0.46 + model.peso * 0.03);
  pushBox(sketch.regions.junta, [face + (thickness + 0.006) / 2 - 0.004, topY - 0.06, arm.forearmCenterZ], [thickness + 0.006, 0.07, 0.05]);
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
  const vespa = motif(model.familia).esguio;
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
      center: [arm.axisX, bodyTop - 0.06, z + bodyW * 0.5 + 0.01],
      length: 0.08,
      radiusBottom: 0.012,
      radiusTop: 0.012,
      sides: sides(sketch, 6),
    });
    if (level >= 2) {
      pushCylinder(sketch.regions.emissivo, {
        center: [arm.axisX, bodyTop - 0.104, z + bodyW * 0.5 + 0.01],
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
  const vespa = motif(model.familia).esguio;
  const tubes = Math.max(2, Math.min(8, model.municao || 4));
  const cols = tubes > 4 ? 3 : 2;
  const rows = Math.ceil(tubes / cols);
  const tubeRadius = vespa ? 0.014 : 0.018;
  const spacing = tubeRadius * 2.6;
  const podW = cols * spacing + 0.02;
  const podD = rows * spacing + 0.02;
  const podH = vespa ? 0.2 : 0.17;
  const podTop = arm.forearmTopY - 0.01;
  const podCenter: [number, number, number] = [arm.axisX, podTop - podH / 2, forearmFront(sketch, arm, podTop - podH / 2) + podD / 2];

  pushFrustum(sketch.regions.placa, {
    center: podCenter,
    length: podH,
    bottom: [podW, podD],
    top: [podW * 0.9, podD * 0.85],
  });
  // Trilho que prende o casulo no antebraço.
  pushBox(sketch.regions.junta, [arm.axisX, podTop - podH * 0.4, podCenter[2] - podD / 2 + 0.002], [podW * 0.5, podH * 0.5, 0.012]);
  // Listra de aviso na lateral: código visual "isso explode".
  const stripeAt = attachCenter(sketch, [arm.axisX + 0.3, podCenter[1], podCenter[2]], [-1, 0, 0], 0.006, [arm.axisX + podW / 2 + 0.003, podCenter[1], podCenter[2]], 0.6, ['placa']);
  pushBox(sketch.regions.acento, stripeAt, [0.006, podH * 0.6, podD * 0.5]);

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
        // Com muitos tubos, boca quadrada: mantém o casulo dentro do orçamento do robô.
        sides: tubes > 4 ? 4 : sides(sketch, 6),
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
  const vespa = motif(model.familia).esguio;
  const radius = (vespa ? 0.03 : 0.042) * rng.nextRange(0.95, 1.05);
  const top = arm.forearmTopY - 0.01;
  const length = Math.min(0.44, 0.24 + model.alcance * 0.02);
  const z = forearmFront(sketch, arm, top - 0.06) + radius;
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
      // Fechado: com poucos lados (LOD2) o anel e o cano têm o mesmo perfil e não se cruzariam.
    });
  }
  if (level >= 3) {
    const y = top - length * 0.55;
    pushBox(sketch.regions.emissivo, attachCenter(sketch, [arm.axisX, y, 1], [0, 0, -1], 0.004, [arm.axisX, y, z + radius], 0.5, ['placa']), [0.01, length * 0.4, 0.004]);
  }
  addPoint(sketch, 'emissor', [arm.axisX, bottom - 0.024, z], DOWN);
  addPoint(sketch, 'bateria', [arm.axisX, top - 0.04, z + radius], [0, 0, 1], true);
}

/**
 * Rajada (metralhadora giratória): feixe de canos em círculo na frente do antebraço, a mão continua livre.
 * Número de canos vem do peso: 3 numa peça fina, 4 a 6 numa pesada. Caixa de munição na face externa.
 */
export function buildGatling(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const slim = motif(model.familia).esguio;
  const barrels = slim ? 3 : model.peso >= 5 ? 6 : model.peso >= 3 ? 5 : 4;
  const ring = (slim ? 0.02 : 0.026) * rng.nextRange(0.95, 1.05);
  const barrelR = slim ? 0.008 : 0.01;
  const housingR = ring + barrelR + 0.014;
  const top = arm.forearmTopY - 0.02;
  const housingH = 0.12;
  const cz = forearmFront(sketch, arm, top - housingH / 2) + housingR;
  const barrelTop = top - housingH;
  const length = Math.min(0.32, 0.18 + model.alcance * 0.02);
  const bottom = barrelTop - length;

  // Carcaça: cilindro grosso encostado na frente do antebraço.
  pushCylinder(sketch.regions.placa, { center: [arm.axisX, top - housingH / 2, cz], length: housingH, radiusBottom: housingR * 0.9, radiusTop: housingR, sides: sides(sketch, 6) });
  // Caixa de munição na face externa.
  const sideFace = sideX(sketch, 1, top - 0.05, arm.forearmCenterZ, arm.forearmOuterX, ['placa']);
  pushBox(sketch.regions.junta, [Math.min(sideFace + 0.01, 0.122), top - 0.05, arm.forearmCenterZ], [0.03, 0.08, 0.06]);

  for (let i = 0; i < barrels; i += 1) {
    const angle = (i / barrels) * Math.PI * 2;
    const x = arm.axisX + Math.cos(angle) * ring;
    const z = cz + Math.sin(angle) * ring;
    // Os canos entram 2 cm na carcaça.
    pushCylinder(sketch.regions.junta, { center: [x, barrelTop - length / 2 + 0.01, z], length: length + 0.02, radiusBottom: barrelR, radiusTop: barrelR, sides: 4, caps: false });
  }
  // Anéis que seguram os canos: o do meio e o da boca. A parede do anel passa por dentro dos canos e os prende.
  const clampR = ring + barrelR * 0.6;
  pushCylinder(sketch.regions.acento, { center: [arm.axisX, barrelTop - length * 0.45, cz], length: 0.02, radiusBottom: clampR, radiusTop: clampR, sides: sides(sketch, 6), caps: false });
  pushCylinder(sketch.regions.junta, { center: [arm.axisX, bottom + 0.012, cz], length: 0.024, radiusBottom: clampR, radiusTop: clampR, sides: sides(sketch, 6), caps: false });
  if (level >= 2) {
    // Faixa de destaque na carcaça (fechada: as tampas cortam a parede da carcaça e a prendem).
    pushCylinder(sketch.regions.acento, { center: [arm.axisX, top - 0.03, cz], length: 0.02, radiusBottom: housingR + 0.003, radiusTop: housingR + 0.003, sides: sides(sketch, 6) });
  }
  if (level >= 4) {
    pushBox(sketch.regions.emissivo, [arm.axisX, bottom + 0.004, cz], [ring * 2, 0.006, ring * 2]);
  }
  addPoint(sketch, 'saida_disparo', [arm.axisX, bottom, cz], DOWN);
  addPoint(sketch, 'motor_rajada', [arm.axisX, top - housingH / 2, cz + housingR], [0, 0, 1], true);
}

/**
 * Impacto: peso grande na ponta, no lugar da mão. Três formas: punho (soco), martelo e broca.
 * Sem variante na tabela, a família escolhe: esguio vira martelo, pesado vira punho.
 */
export function buildImpact(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const variant: ImpactVariant = model.variante ?? (motif(model.familia).esguio ? 'martelo' : 'punho');
  const z = arm.forearmCenterZ;
  const b = Math.min(1.2, Math.max(0.85, arm.bulk));

  // Pistão no pulso: o golpe "dispara" daqui.
  pushCylinder(sketch.regions.junta, { center: [arm.axisX, arm.wristY - 0.02, z], length: 0.04, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 6) });
  const start = arm.wristY - 0.04;

  if (variant === 'punho') {
    // Punho gigante com soqueira na base.
    const h = 0.13 * rng.nextRange(0.95, 1.05);
    const w = 0.13 * b;
    pushFrustum(sketch.regions.placa, { center: [arm.axisX, start - h / 2, z + 0.005], length: h, bottom: [w, w * 1.05], top: [w * 0.85, w * 0.95] });
    pushBox(sketch.regions.acento, [arm.axisX, start - h - 0.012, z + 0.005], [w * 0.92, 0.024, w * 0.98]);
    // Polegar na face interna.
    pushBox(sketch.regions.placa, [arm.axisX - w * 0.4 - 0.006, start - h * 0.45, z + 0.02], [0.02, h * 0.5, 0.04]);
    if (level >= 2) {
      // Anel de foguete no pulso: soco foguete.
      pushCylinder(sketch.regions.emissivo, { center: [arm.axisX, start - 0.002, z], length: 0.008, radiusBottom: 0.038, radiusTop: 0.038, sides: sides(sketch, 6) });
    }
    addPoint(sketch, 'ponto_impacto', [arm.axisX, start - h - 0.024, z + 0.005], DOWN);
    return;
  }

  if (variant === 'martelo') {
    // Cabo e cabeça atravessada (de frente para trás). Bate com a face da frente.
    const handle = 0.15;
    pushCylinder(sketch.regions.junta, { center: [arm.axisX, start - handle / 2, z], length: handle, radiusBottom: 0.016, radiusTop: 0.018, sides: sides(sketch, 6) });
    const headY = start - handle - 0.045;
    const headL = Math.min(0.24, 0.18 + model.peso * 0.012);
    const headW = 0.085 * b;
    pushBox(sketch.regions.placa, [arm.axisX, headY, z], [headW, 0.1, headL]);
    for (const side of [-1, 1]) {
      // Faces de batida coladas na cabeça real (no LOD baixo a caixa arredondada encolhe nas pontas).
      const faceAt = attachCenter(sketch, [arm.axisX, headY, z + side], [0, 0, -side], 0.016, [arm.axisX, headY, z + side * (headL / 2 + 0.005)], 0.6, ['placa']);
      pushBox(sketch.regions.acento, faceAt, [headW * 1.08, 0.11, 0.016]);
    }
    if (level >= 3) {
      pushBox(sketch.regions.emissivo, [arm.axisX + headW / 2 + 0.003, headY, z], [0.006, 0.03, headL * 0.5]);
    }
    addPoint(sketch, 'ponto_impacto', [arm.axisX, headY, z + headL / 2 + 0.016], [0, 0, 1]);
    return;
  }

  // Broca: cone com anéis em espiral, gira no golpe. Clássico de super robô.
  const collarR = 0.055 * b;
  pushCylinder(sketch.regions.acento, { center: [arm.axisX, start - 0.015, z], length: 0.03, radiusBottom: collarR, radiusTop: collarR * 0.9, sides: sides(sketch, 8) });
  const coneTop = start - 0.03;
  const coneL = Math.min(0.3, 0.22 + model.peso * 0.015);
  pushCylinder(sketch.regions.placa, { center: [arm.axisX, coneTop - coneL / 2, z], length: coneL, radiusBottom: 0, radiusTop: collarR * 0.95, sides: sides(sketch, 6) });
  for (let i = 0; i < 3; i += 1) {
    const t = 0.2 + i * 0.25;
    const y = coneTop - coneL * t;
    const r = collarR * 0.95 * (1 - t) + 0.006;
    pushBeam(sketch.regions.junta, [arm.axisX - r, y + 0.012, z - r * 0.3], [arm.axisX + r, y - 0.012, z + r * 0.3], [0.012, 0.016], [0.012, 0.016]);
  }
  addPoint(sketch, 'ponto_impacto', [arm.axisX, coneTop - coneL, z], DOWN);
}
