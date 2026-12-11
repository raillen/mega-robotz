// Armas de braço. Cada função desenha no rascunho a partir das medidas do braço (ArmFrame)
// e cria o ponto nomeado obrigatório da família. Todas as subpeças entram firmemente no antebraço ou punho,
// sem peças finas sem tampa (caps: false) ou pontas flutuantes.

import { pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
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

/** Frente real do antebraço numa altura y, afundando `sink` metros para ancoragem sólida. */
function forearmFront(sketch: PartSketch, arm: ArmFrame, y: number, sink = 0.008): number {
  return frontZ(sketch, arm.axisX, y, arm.forearmFrontZ, ['placa']) - sink;
}

/** Lâmina: espada blindada no punho (com guarda-mão chanfrada e gume) ou lâmina tonfa montada no antebraço. */
export function buildBlade(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = motif(model.familia).esguio;
  const width = (vespa ? 0.048 : 0.076) * rng.nextRange(0.92, 1.08);
  const thickness = vespa ? 0.014 : 0.022;

  if (options.mount === 'mao') {
    // Colarinho de acoplamento entrando no punho + guarda-mão chanfrada.
    pushCylinder(sketch.regions.junta, { center: [arm.axisX, arm.wristY - 0.02, arm.forearmCenterZ], length: 0.056, radiusBottom: 0.036, radiusTop: 0.038, sides: sides(sketch, 10) });
    pushFrustum(sketch.regions.acento, {
      center: [arm.axisX, arm.wristY - 0.056, arm.forearmCenterZ],
      length: 0.028,
      top: [0.046, width + 0.046],
      bottom: [0.038, width + 0.028],
    });
    const baseY = arm.wristY - 0.064;
    const length = Math.min(0.36, 0.24 + model.peso * 0.025) * rng.nextRange(0.95, 1.0);
    // Lâmina principal + nervura central (fuller) de reforço.
    pushFrustum(sketch.regions.placa, {
      center: [arm.axisX, baseY - length / 2, arm.forearmCenterZ],
      length,
      bottom: [thickness * 0.45, width * (vespa ? 0.14 : 0.4)],
      top: [thickness, width],
    });
    if (sketch.lod === 0) {
      pushFrustum(sketch.regions.junta, {
        center: [arm.axisX, baseY - length * 0.4, arm.forearmCenterZ],
        length: length * 0.72,
        bottom: [thickness * 0.85, width * 0.22],
        top: [thickness * 1.12, width * 0.36],
      });
    }
    if (level >= 2) {
      // Fio energizado encaixado no gume frontal da lâmina.
      pushFrustum(sketch.regions.acento, {
        center: [arm.axisX, baseY - length * 0.44, arm.forearmCenterZ + width * 0.36],
        length: length * 0.78,
        bottom: [thickness * 0.45, 0.012],
        top: [thickness * 0.65, 0.016],
      });
    }
    addPoint(sketch, 'ponta_lamina', [arm.axisX, baseY - length, arm.forearmCenterZ], DOWN);
    addPoint(sketch, 'base_lamina', [arm.axisX, baseY, arm.forearmCenterZ], DOWN, true);
    return;
  }

  // Lâmina de antebraço (ferrão / tonfa): trilho duplo aparafusado na lateral real do antebraço.
  const topY = arm.forearmTopY - 0.02;
  const face = sideX(sketch, 1, topY - 0.08, arm.forearmCenterZ, arm.forearmOuterX, ['placa']);
  const x = Math.min(0.126, face + thickness / 2 + 0.004);
  const length = Math.min(0.62, 0.46 + model.peso * 0.03);
  // Presilha dupla robusta afundada na lateral do antebraço.
  pushBox(sketch.regions.junta, [x - 0.006, topY - 0.09, arm.forearmCenterZ], [thickness + 0.016, 0.14, 0.056]);
  pushFrustum(sketch.regions.placa, {
    center: [x, topY - length / 2, arm.forearmCenterZ + 0.01],
    length,
    bottom: [thickness * 0.45, width * 0.18],
    top: [thickness, width],
  });
  if (level >= 2) {
    pushBox(sketch.regions.emissivo, [x, topY - length * 0.36, arm.forearmCenterZ + width * 0.34 + 0.01], [thickness * 0.85, length * 0.44, 0.01]);
  }
  addPoint(sketch, 'ponta_lamina', [x, topY - length, arm.forearmCenterZ + 0.01], DOWN);
  addPoint(sketch, 'base_lamina', [x, topY - 0.06, arm.forearmCenterZ], DOWN, true);
}

/** Tiro: revólver/rifle integrado no punho com tambor, camisa ventilada, freio de boca e mira com suporte real. */
export function buildGun(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = motif(model.familia).esguio;
  const z = arm.forearmCenterZ;

  // Corpo da arma entrando 15 mm no punho (com recorte limpo para o tambor no revólver — zero Z-fighting!).
  const bodyTop = arm.wristY + 0.015;
  const bodyLength = vespa ? 0.115 : 0.135;
  const bodyW = (vespa ? 0.064 : 0.088) * arm.bulk;
  if (vespa) {
    pushFrustum(sketch.regions.placa, {
      center: [arm.axisX, bodyTop - bodyLength / 2, z],
      length: bodyLength,
      bottom: [bodyW * 0.86, bodyW * 1.06],
      top: [bodyW, bodyW * 1.15],
    });
  } else {
    // Culatra superior, núcleo central recuado dentro do tambor, tambor saliente limpo e colarinho inferior.
    pushFrustum(sketch.regions.placa, {
      center: [arm.axisX, bodyTop - 0.026, z],
      length: 0.052,
      bottom: [bodyW * 0.94, bodyW * 1.06],
      top: [bodyW, bodyW * 1.12],
    });
    pushCylinder(sketch.regions.junta, {
      center: [arm.axisX, bodyTop - bodyLength * 0.56, z],
      length: 0.056,
      radiusBottom: bodyW * 0.58,
      radiusTop: bodyW * 0.58,
      sides: sides(sketch, 14),
    });
    pushFrustum(sketch.regions.placa, {
      center: [arm.axisX, bodyTop - bodyLength + 0.022, z],
      length: 0.044,
      bottom: [bodyW * 0.82, bodyW * 0.94],
      top: [bodyW * 0.94, bodyW * 1.04],
    });
  }

  // Cano principal com camisa protetora na base (entra 2 cm no corpo).
  const barrelTop = bodyTop - bodyLength + 0.02;
  const barrelLength = Math.min(0.3, 0.09 + model.alcance * 0.034) * rng.nextRange(0.96, 1.04);
  const radius = (vespa ? 0.015 : 0.023) * rng.nextRange(0.95, 1.05);
  pushCylinder(sketch.regions.junta, {
    center: [arm.axisX, barrelTop - barrelLength / 2, z],
    length: barrelLength,
    radiusBottom: radius,
    radiusTop: radius * 1.12,
    sides: sides(sketch, 10),
  });
  if (sketch.lod === 0) {
    // Camisa superior de refrigeração do cano.
    pushCylinder(sketch.regions.placa, {
      center: [arm.axisX, barrelTop - barrelLength * 0.28, z],
      length: barrelLength * 0.42,
      radiusBottom: radius * 1.32,
      radiusTop: radius * 1.36,
      sides: sides(sketch, 8),
    });
  }
  if (level >= 1) {
    // Freio de boca esculpido.
    pushCylinder(sketch.regions.acento, {
      center: [arm.axisX, barrelTop - barrelLength + 0.018, z],
      length: 0.036,
      radiusBottom: radius * 1.48,
      radiusTop: radius * 1.38,
      sides: sides(sketch, 8),
    });
  }
  if (vespa) {
    // Mira telescópica apoiada num trilho sólido (nunca flutuando à frente do corpo!).
    const scopeZ = z + bodyW * 0.52 + 0.012;
    pushBox(sketch.regions.junta, [arm.axisX, bodyTop - 0.068, z + bodyW * 0.42], [0.018, 0.062, 0.034]);
    pushCylinder(sketch.regions.acento, {
      center: [arm.axisX, bodyTop - 0.068, scopeZ],
      length: 0.088,
      radiusBottom: 0.013,
      radiusTop: 0.013,
      sides: sides(sketch, 8),
    });
    if (level >= 2) {
      pushCylinder(sketch.regions.emissivo, {
        center: [arm.axisX, bodyTop - 0.112, scopeZ],
        length: 0.012,
        radiusBottom: 0.01,
        radiusTop: 0.01,
        sides: sides(sketch, 8),
      });
    }
  }
  addPoint(sketch, 'saida_disparo', [arm.axisX, barrelTop - barrelLength, z], DOWN);
  addPoint(sketch, 'ejetor', [arm.axisX + bodyW / 2, bodyTop - 0.045, z], [1, 0, 0], true);
}

/** Explosivo: casulo de mísseis blindado com tubos sólidos e ogivas encaixadas. */
export function buildMissilePod(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level } = options;
  const vespa = motif(model.familia).esguio;
  const tubes = Math.max(2, Math.min(8, model.municao || 4));
  const cols = tubes > 4 ? 3 : 2;
  const rows = Math.ceil(tubes / cols);
  const tubeRadius = vespa ? 0.014 : 0.018;
  const spacing = tubeRadius * 2.55;
  const podW = cols * spacing + 0.022;
  const podD = rows * spacing + 0.022;
  const podH = vespa ? 0.2 : 0.175;
  const podTop = arm.forearmTopY - 0.01;
  const front = forearmFront(sketch, arm, podTop - podH / 2, 0.01);
  const podCenter: [number, number, number] = [arm.axisX, podTop - podH / 2, Math.min(0.215 - podD / 2, front + podD / 2)];

  // Trilho de montagem grosso prendendo o casulo no antebraço.
  pushBox(sketch.regions.junta, [arm.axisX, podCenter[1], podCenter[2] - podD / 2], [podW * 0.62, podH * 0.72, 0.028]);
  pushFrustum(sketch.regions.placa, {
    center: podCenter,
    length: podH,
    bottom: [podW, podD],
    top: [podW * 0.9, podD * 0.86],
  });
  // Listra de aviso ancorada na face lateral do casulo.
  const stripeAt = attachCenter(sketch, [arm.axisX + 0.3, podCenter[1], podCenter[2]], [-1, 0, 0], 0.01, [arm.axisX + podW / 2, podCenter[1], podCenter[2]], 0.7, ['placa']);
  pushBox(sketch.regions.acento, [Math.min(0.132, stripeAt[0]), stripeAt[1], stripeAt[2]], [0.01, podH * 0.58, podD * 0.5]);

  const bottomY = podTop - podH;
  let index = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (index >= tubes) break;
      index += 1;
      const x = arm.axisX + (c - (cols - 1) / 2) * spacing;
      const z = podCenter[2] + (r - (rows - 1) / 2) * spacing;
      // Tubo sólido (caps: true) entrando 12 mm dentro do casulo.
      pushCylinder(sketch.regions.junta, {
        center: [x, bottomY - 0.008, z],
        length: 0.032,
        radiusBottom: tubeRadius,
        radiusTop: tubeRadius,
        sides: sketch.lod === 2 || tubes > 4 ? 4 : sides(sketch, 8),
      });
      if (level >= 2 && sketch.lod < 2) {
        // Ogiva sólida visível na ponta do tubo.
        pushCylinder(sketch.regions.acento, {
          center: [x, bottomY - 0.02, z],
          length: 0.022,
          radiusBottom: tubeRadius * 0.16,
          radiusTop: tubeRadius * 0.72,
          sides: sides(sketch, 6),
        });
      }
      addPoint(sketch, `tubo_missil_${index}`, [x, bottomY - 0.024, z], DOWN);
    }
  }
  addPoint(sketch, 'casulo', [podCenter[0], podCenter[1], podCenter[2]], [0, 0, 1], true);
}

/** Óptico: canhão de laser com dissipadores, lente emissiva e pontas de foco ENRAIZADAS no cano (zero flutuante!). */
export function buildLaser(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const vespa = motif(model.familia).esguio;
  const radius = (vespa ? 0.03 : 0.042) * rng.nextRange(0.95, 1.05);
  const top = arm.forearmTopY - 0.01;
  const length = Math.min(0.44, 0.24 + model.alcance * 0.02);
  const z = Math.min(0.21 - radius, forearmFront(sketch, arm, top - 0.08, 0.01) + radius);
  const bottom = top - length;

  // Suporte estrutural conectando o canhão ao antebraço.
  pushBox(sketch.regions.junta, [arm.axisX, top - length * 0.32, z - radius * 0.78], [radius * 1.2, length * 0.5, 0.03]);
  pushCylinder(sketch.regions.placa, {
    center: [arm.axisX, top - length / 2, z],
    length,
    radiusBottom: radius * (vespa ? 0.82 : 1),
    radiusTop: radius,
    sides: sides(sketch, 10),
  });
  // Aletas dissipadoras de calor.
  const fins = vespa ? 2 : 3;
  for (let i = 0; i < fins; i += 1) {
    const y = top - 0.042 - i * 0.036;
    pushBox(sketch.regions.junta, [arm.axisX, y, z], [radius * 2.45, 0.014, radius * 2.45]);
  }
  // Colarinho da lente + cristal emissivo cravado dentro da boca do cano.
  pushCylinder(sketch.regions.acento, {
    center: [arm.axisX, bottom + 0.016, z],
    length: 0.034,
    radiusBottom: radius * 1.12,
    radiusTop: radius * 1.12,
    sides: sides(sketch, 10),
  });
  pushCylinder(sketch.regions.emissivo, {
    center: [arm.axisX, bottom - 0.008, z],
    length: 0.028,
    radiusBottom: radius * 0.68,
    radiusTop: radius * 0.84,
    sides: sides(sketch, 8),
  });
  if (vespa) {
    // CORRIGIDO: pontas de foco nascem 2,6 cm ACIMA (dentro do colarinho e cano) e descem ao lado da lente!
    for (const side of [-1, 1]) {
      pushBeam(
        sketch.regions.acento,
        [arm.axisX + side * radius * 0.82, bottom + 0.026, z],
        [arm.axisX + side * radius * 0.92, bottom - 0.038, z],
        [0.014, 0.016],
        [0.005, 0.008],
      );
    }
  }
  if (level >= 3) {
    const y = top - length * 0.55;
    const at = attachCenter(sketch, [arm.axisX, y, 1], [0, 0, -1], 0.008, [arm.axisX, y, z + radius], 0.65, ['placa']);
    pushBox(sketch.regions.emissivo, at, [0.012, length * 0.38, 0.008]);
  }
  addPoint(sketch, 'emissor', [arm.axisX, bottom - 0.024, z], DOWN);
  addPoint(sketch, 'bateria', [arm.axisX, top - 0.04, z + radius], [0, 0, 1], true);
}

/** Rajada (metralhadora giratória): carcaça robusta, calha de munição ligada à caixa lateral e canos sólidos. */
export function buildGatling(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const slim = motif(model.familia).esguio;
  const barrels = slim ? 3 : model.peso >= 5 ? 6 : model.peso >= 3 ? 5 : 4;
  const ring = (slim ? 0.02 : 0.026) * rng.nextRange(0.95, 1.05);
  const barrelR = slim ? 0.0085 : 0.0105;
  const housingR = ring + barrelR + 0.014;
  const top = arm.forearmTopY - 0.02;
  const housingH = 0.125;
  const cz = Math.min(0.214 - housingR, forearmFront(sketch, arm, top - housingH / 2, 0.01) + housingR);
  const barrelTop = top - housingH;
  const length = Math.min(0.32, 0.18 + model.alcance * 0.02);
  const bottom = barrelTop - length;

  // Suporte dorsal + carcaça do motor giratório.
  if (sketch.lod < 2) {
    pushBox(sketch.regions.junta, [arm.axisX, top - housingH * 0.5, cz - housingR * 0.72], [housingR * 1.3, housingH * 0.76, 0.032]);
  }
  pushCylinder(sketch.regions.placa, { center: [arm.axisX, top - housingH / 2, cz], length: housingH, radiusBottom: housingR * 0.92, radiusTop: housingR, sides: sides(sketch, 10) });

  // Caixa de munição lateral + calha de alimentação ligando a caixa direto à carcaça (zero peça isolada!).
  const sideFace = sideX(sketch, 1, top - 0.055, arm.forearmCenterZ, arm.forearmOuterX, ['placa']);
  const ammoX = Math.min(sideFace + 0.012, 0.12);
  pushBox(sketch.regions.junta, [ammoX, top - 0.055, arm.forearmCenterZ], [0.032, 0.082, 0.062]);
  if (sketch.lod < 2) {
    pushBeam(sketch.regions.acento, [ammoX - 0.006, top - 0.055, arm.forearmCenterZ + 0.016], [arm.axisX + housingR * 0.45, top - 0.06, cz - 0.005], [0.026, 0.02], [0.024, 0.02]);
  }

  // Canos sólidos (caps: true!) entrando fundo na carcaça.
  const barrelSides = sketch.lod === 0 ? 6 : 4;
  for (let i = 0; i < barrels; i += 1) {
    const angle = (i / barrels) * Math.PI * 2;
    const x = arm.axisX + Math.cos(angle) * ring;
    const z = cz + Math.sin(angle) * ring;
    pushCylinder(sketch.regions.junta, {
      center: [x, barrelTop - length / 2 + 0.012, z],
      length: length + 0.024,
      radiusBottom: barrelR,
      radiusTop: barrelR,
      sides: barrelSides,
    });
  }
  // Abraçadeiras sólidas (com tampa!) prendendo todos os canos em um conjunto mecânico rígido.
  const clampR = ring + barrelR * 1.15;
  pushCylinder(sketch.regions.acento, { center: [arm.axisX, barrelTop - length * 0.45, cz], length: 0.022, radiusBottom: clampR, radiusTop: clampR, sides: sides(sketch, 10) });
  pushCylinder(sketch.regions.junta, { center: [arm.axisX, bottom + 0.014, cz], length: 0.026, radiusBottom: clampR, radiusTop: clampR, sides: sides(sketch, 10) });

  if (level >= 2) {
    pushCylinder(sketch.regions.acento, { center: [arm.axisX, top - 0.03, cz], length: 0.022, radiusBottom: housingR + 0.003, radiusTop: housingR + 0.003, sides: sides(sketch, 10) });
  }
  if (level >= 4) {
    pushCylinder(sketch.regions.emissivo, { center: [arm.axisX, bottom + 0.002, cz], length: 0.008, radiusBottom: ring * 0.72, radiusTop: ring * 0.72, sides: sides(sketch, 8) });
  }
  addPoint(sketch, 'saida_disparo', [arm.axisX, bottom, cz], DOWN);
  addPoint(sketch, 'motor_rajada', [arm.axisX, top - housingH / 2, cz + housingR], [0, 0, 1], true);
}

/**
 * Impacto: punho foguete esculpido, martelo de guerra blindado ou broca mecha espiralada em degraus.
 */
export function buildImpact(sketch: PartSketch, arm: ArmFrame, options: WeaponBuildOptions): void {
  const { model, level, rng } = options;
  const variant: ImpactVariant = model.variante ?? (motif(model.familia).esguio ? 'martelo' : 'punho');
  const z = arm.forearmCenterZ;
  const b = Math.min(1.2, Math.max(0.85, arm.bulk));

  // Pistão hidráulico no pulso entrando fundo no antebraço.
  pushCylinder(sketch.regions.junta, { center: [arm.axisX, arm.wristY - 0.014, z], length: 0.052, radiusBottom: 0.034, radiusTop: 0.036, sides: sides(sketch, 10) });
  const start = arm.wristY - 0.036;

  if (variant === 'punho') {
    // Soco Foguete: manopla gigante blindada com soqueira facetada, dedos esculpidos e polegar articulado.
    const h = 0.132 * rng.nextRange(0.95, 1.05);
    const w = Math.min(0.132, 0.128 * b);
    pushFrustum(sketch.regions.placa, { center: [arm.axisX, start - h * 0.48, z + 0.004], length: h * 0.96, bottom: [w, w * 1.04], top: [w * 0.84, w * 0.92] });
    // Soqueira de impacto com 4 placas de nós dos dedos (LOD0).
    pushBox(sketch.regions.acento, [arm.axisX, start - h - 0.008, z + 0.004], [w * 0.96, 0.028, w * 0.98]);
    if (sketch.lod === 0) {
      for (let i = 0; i < 4; i += 1) {
        const dz = (i - 1.5) * (w * 0.23);
        pushBox(sketch.regions.junta, [arm.axisX + w * 0.44, start - h * 0.72, z + 0.004 + dz], [0.022, h * 0.46, w * 0.19]);
      }
    }
    // Polegar pesado na face interna.
    pushBeam(sketch.regions.placa, [arm.axisX - w * 0.34, start - h * 0.24, z + w * 0.22], [arm.axisX - w * 0.38, start - h * 0.76, z + w * 0.34], [0.034, 0.034], [0.028, 0.03]);
    if (level >= 2) {
      pushCylinder(sketch.regions.emissivo, { center: [arm.axisX, start + 0.002, z], length: 0.012, radiusBottom: 0.04, radiusTop: 0.04, sides: sides(sketch, 10) });
    }
    addPoint(sketch, 'ponto_impacto', [arm.axisX, start - h - 0.022, z + 0.004], DOWN);
    return;
  }

  if (variant === 'martelo') {
    // Martelo de guerra: cabo reforçado, bloco central chanfrado e duas bigornas de impacto.
    const handle = 0.145;
    pushCylinder(sketch.regions.junta, { center: [arm.axisX, start - handle / 2, z], length: handle + 0.02, radiusBottom: 0.018, radiusTop: 0.02, sides: sides(sketch, 8) });
    const headY = start - handle - 0.042;
    const headL = Math.min(0.23, 0.18 + model.peso * 0.012);
    const headW = Math.min(0.095, 0.088 * b);
    pushBox(sketch.regions.placa, [arm.axisX, headY, z], [headW, 0.104, headL]);
    // Colarinho ligando cabo à cabeça.
    pushCylinder(sketch.regions.acento, { center: [arm.axisX, headY + 0.056, z], length: 0.028, radiusBottom: 0.03, radiusTop: 0.024, sides: sides(sketch, 8) });
    for (const side of [-1, 1]) {
      const faceAt = attachCenter(sketch, [arm.axisX, headY, z + side], [0, 0, -side], 0.022, [arm.axisX, headY, z + side * (headL / 2)], 0.68, ['placa']);
      pushBox(sketch.regions.acento, faceAt, [headW * 1.1, 0.112, 0.022]);
    }
    if (level >= 3) {
      pushBox(sketch.regions.emissivo, [Math.min(0.132, arm.axisX + headW / 2 + 0.002), headY, z], [0.01, 0.032, headL * 0.48]);
    }
    addPoint(sketch, 'ponto_impacto', [arm.axisX, headY, z + headL / 2 + 0.016], [0, 0, 1]);
    return;
  }

  // Broca Mecha redesenhada: caixa rotativa blindada + núcleo cônico + 4 anéis cortantes escalonados/espiralados!
  const collarR = Math.min(0.062, 0.058 * b);
  pushCylinder(sketch.regions.junta, { center: [arm.axisX, start - 0.012, z], length: 0.032, radiusBottom: collarR * 0.92, radiusTop: collarR * 0.85, sides: sides(sketch, 10) });
  pushCylinder(sketch.regions.acento, { center: [arm.axisX, start - 0.03, z], length: 0.028, radiusBottom: collarR * 1.04, radiusTop: collarR * 0.98, sides: sides(sketch, 10) });
  const coneTop = start - 0.04;
  const coneL = Math.min(0.3, 0.22 + model.peso * 0.015);
  // Cone estrutural da broca.
  pushCylinder(sketch.regions.placa, {
    center: [arm.axisX, coneTop - coneL / 2, z],
    length: coneL,
    radiusBottom: 0.004,
    radiusTop: collarR * 0.96,
    sides: sides(sketch, 10),
  });
  // 4 estágios de flanges cortantes concêntricos (lê imediatamente como broca industrial de super robô!).
  const tiers = sketch.lod >= 2 ? 2 : 4;
  for (let i = 0; i < tiers; i += 1) {
    const t = (i + 0.65) / (tiers + 0.6);
    const y = coneTop - coneL * t;
    const baseR = collarR * 0.96 * (1 - t);
    pushCylinder(i % 2 === 0 ? sketch.regions.junta : sketch.regions.acento, {
      center: [arm.axisX, y, z],
      length: coneL / (tiers * 2.1),
      radiusBottom: baseR * 0.88,
      radiusTop: baseR * 1.24,
      sides: sides(sketch, 8),
    });
  }
  if (level >= 2) {
    pushEllipsoid(sketch.regions.emissivo, { center: [arm.axisX, start - 0.022, z + collarR * 0.88], radii: [0.012, 0.008, 0.01] });
  }
  addPoint(sketch, 'ponto_impacto', [arm.axisX, coneTop - coneL, z], DOWN);
}
