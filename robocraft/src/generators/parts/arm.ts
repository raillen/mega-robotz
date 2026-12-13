// Braço modular estilo Medabots / Medarot: ombro blindado em camadas, bíceps articulado com miolo Tinpet,
// cotovelo mecânico com protetor, manopla de antebraço e mãos articuladas anatômicas (punho, luva, garra).
// Convenção do lado esquerdo: origem no encaixe do ombro, +X para fora, o braço desce em -Y.

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, type MeshBuilder } from '../../core/geometry/mesh.ts';
import { pushBoltRow, pushHydraulicPiston, pushJointDrum, pushVentGrille } from '../../core/geometry/mecha-details.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity, Vec3 } from '../../model/contract.ts';
import { motif, type HandTrait } from '../../model/motifs.ts';
import { addPoint, attachCenter, probeSurface, sides, sideX, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';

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
  const jitter = (): number => rng.nextRange(0.95, 1.05);
  const low = sketch.lod === 2;

  // Mancal interno do ombro + colar blindado de acoplamento (entra no eixo do chassi em x=0): conexão sólida sem pino fino exposto.
  if (!low) {
    pushCylinder(sketch.regions.junta, {
      center: [axisX * 0.45, -0.02, 0.005],
      length: axisX + 0.038,
      radiusBottom: 0.038,
      radiusTop: 0.038,
      sides: sides(sketch, 12),
      axis: 'x',
    });
    if (sketch.lod === 0) {
      pushCylinder(sketch.regions.placa, {
        center: [0.006, -0.018, 0.006],
        length: 0.034,
        radiusBottom: 0.048,
        radiusTop: 0.046,
        sides: 12,
        axis: 'x',
      });
    }
  }
  // Junta esférica principal do ombro (Tinpet).
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.02, 0.008], radii: [0.052, 0.052, 0.052] });

  // Ombreira blindada em camadas: peça de silhueta forte, sem nenhum friso ou espinho flutuante.
  const heavy = m.ombro === 'pesado';
  const padWidth = Math.min(0.168, (heavy ? 0.164 : m.ombro === 'leve' ? 0.128 : 0.148) * bulk * jitter());
  const padDepth = Math.min(0.228, (heavy ? 0.21 : m.ombro === 'leve' ? 0.15 : 0.184) * bulk);
  const padHeight = heavy ? 0.124 : m.ombro === 'leve' ? 0.092 : 0.108;
  const padX = Math.min(0.136 - padWidth / 2, axisX + 0.01);
  const padY = -0.002;
  const padZ = 0.012;
  const padTop = padY + padHeight / 2;

  // Casco principal da ombreira (almofada moldada).
  pushEllipsoid(sketch.regions.placa, {
    center: [padX, padY, padZ],
    radii: [padWidth / 2, padHeight / 2, padDepth / 2],
    exponent: m.ombro === 'leve' ? 0.78 : 0.62,
  });
  // Borda inferior de reforço (colar da ombreira) abraçando a base do casco.
  if (!low) {
    pushFrustum(sketch.regions.junta, {
      center: [padX, padY - padHeight * 0.36, padZ],
      length: 0.022,
      bottom: [padWidth * 0.88, padDepth * 0.86],
      top: [padWidth * 0.94, padDepth * 0.92],
    });
  }
  // Faixa lateral de destaque + dissipador de calor da ombreira sempre ancorados via probeSurface.
  if (m.ombro !== 'leve' || level >= 1) {
    const trimAt = attachCenter(
      sketch,
      [padX + 0.35, padY, padZ],
      [-1, 0, 0],
      0.014,
      [padX + padWidth / 2 - 0.006, padY, padZ],
      0.65,
      ['placa'],
    );
    const clampedX = Math.min(trimAt[0], 0.132);
    pushBox(sketch.regions.acento, [clampedX, trimAt[1], trimAt[2]], [0.012, padHeight * 0.42, padDepth * 0.56]);
  }
  if (sketch.lod === 0) {
    // Aletas de entrada de ar na frente e atrás da ombreira + aba inferior escalonada.
    const frontPadZ = Math.min(0.18, padZ + padDepth * 0.46);
    pushVentGrille(sketch, [padX, padY + 0.004, frontPadZ], [padWidth * 0.48, padHeight * 0.34, 0.016], 'z', 3);
    pushBoltRow(sketch, [padX - 0.018, padY - padHeight * 0.3, frontPadZ - 0.008], [padX + 0.018, padY - padHeight * 0.3, frontPadZ - 0.008], 2, 0.0045);
  }
  if (heavy) {
    // Ombreira pesada: segunda cúpula escalonada por cima + friso superior.
    pushEllipsoid(sketch.regions.acento, {
      center: [padX, padTop - 0.018, padZ],
      radii: [padWidth * 0.4, 0.036, padDepth * 0.4],
      dome: true,
      exponent: 0.72,
    });
  } else if (m.ombro === 'espinhos') {
    // Espinhos com base afundada no topo real da ombreira (nunca flutuam).
    for (const dz of [0.052, -0.022]) {
      const sx = Math.min(padX + 0.016, 0.075);
      const sz = padZ + dz;
      const hit = probeSurface(sketch, [sx, 0.4, sz], [0, -1, 0], ['placa']);
      const baseY = (hit?.[1] ?? padTop - 0.01) - 0.018;
      const tipX = Math.min(sx + 0.048, 0.132);
      const tipY = Math.min(baseY + 0.095, 0.132);
      if (!low) {
        pushEllipsoid(sketch.regions.junta, { center: [sx, baseY + 0.014, sz], radii: [0.018, 0.012, 0.018], exponent: 0.8 });
      }
      pushBeam(sketch.regions.acento, [sx, baseY, sz], [tipX, tipY, sz - 0.008], [0.032, 0.032], [0, 0]);
    }
  } else if (m.ombro === 'medio') {
    // Crista aerodinâmica longitudinal afundada no topo da ombreira.
    const hit = probeSurface(sketch, [padX, 0.4, padZ], [0, -1, 0], ['placa']);
    const ridgeY = (hit?.[1] ?? padTop) - 0.008;
    pushFrustum(sketch.regions.acento, {
      center: [padX, ridgeY + 0.008, padZ],
      length: 0.024,
      bottom: [0.028, padDepth * 0.62],
      top: [0.016, padDepth * 0.46],
    });
  }
  // Rebites de raridade profundamente afundados na superfície real da ombreira.
  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const dz = (i - 1) * padDepth * 0.24;
    const rx = padX + padWidth * 0.24;
    const rz = padZ + dz;
    const hit = probeSurface(sketch, [rx, 0.5, rz], [0, -1, 0], ['placa']);
    if (hit) pushEllipsoid(sketch.regions.junta, { center: [rx, hit[1] - 0.006, rz], radii: [0.009, 0.009, 0.009] });
  }

  // Miolo estrutural do braço (Tinpet): liga continuamente a bola do ombro à bola do cotovelo sem nenhum vão.
  const elbowY = -0.325;
  const upperW = 0.088 * bulk * jitter();
  if (!low) {
    pushCylinder(sketch.regions.junta, {
      center: [axisX, (-0.03 + elbowY) / 2, 0.002],
      length: Math.abs(elbowY - -0.03),
      radiusBottom: 0.03,
      radiusTop: 0.032,
      sides: sides(sketch, 10),
    });
  }
  // Armadura moldada do bíceps em camadas (frente/costas esculpidas + faixa lateral + pistão no LOD0).
  const upperTop = low ? -0.055 : -0.072;
  const upperBottom = low ? -0.295 : -0.285;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (upperTop + upperBottom) / 2, 0.004],
    length: upperTop - upperBottom,
    bottom: [upperW * 0.9, upperW * 0.94],
    top: [upperW * 1.04, upperW * 1.06],
  });
  if (sketch.lod === 0) {
    // Placa muscular frontal + aba lateral externa do bíceps (quebra o formato de tubo reto!)
    pushFrustum(sketch.regions.placa, {
      center: [axisX, (upperTop + upperBottom) / 2, 0.004 + upperW * 0.42],
      length: (upperTop - upperBottom) * 0.78,
      bottom: [upperW * 0.56, 0.022],
      top: [upperW * 0.68, 0.024],
    });
    pushFrustum(sketch.regions.acento, {
      center: [Math.min(0.118, axisX + upperW * 0.48), (upperTop + upperBottom) / 2, 0.004],
      length: (upperTop - upperBottom) * 0.7,
      bottom: [0.016, upperW * 0.5],
      top: [0.02, upperW * 0.58],
    });
  }
  // Anel mecânico inferior do bíceps + pistão hidráulico exposto no LOD0.
  if (!low) {
    pushBand(sketch.regions.junta, [axisX, upperBottom + 0.005, 0.004], upperW * 0.48 + 0.005, 0.018);
  }
  if (sketch.lod === 0) {
    pushHydraulicPiston(sketch, [axisX, -0.075, -0.04], [axisX, elbowY + 0.02, -0.036], 0.009);
  }

  // Cotovelo mecânico articulado: tambor rotativo detalhado + esfera central + protetor traseiro.
  pushEllipsoid(sketch.regions.junta, { center: [axisX, elbowY, 0.004], radii: [0.044 * bulk, 0.044, 0.044] });
  if (!low) {
    pushJointDrum(sketch, [axisX, elbowY, 0.004], Math.min(0.118, 0.094 * bulk), 0.028, 'x');
    // Protetor de cotovelo (traseiro) afundado no miolo do cotovelo.
    pushEllipsoid(sketch.regions.acento, {
      center: [axisX, elbowY, -0.034],
      radii: [0.03, 0.036, 0.02],
      exponent: 0.62,
    });
  }
  addPoint(sketch, 'cotovelo', [axisX, elbowY, 0.004], [1, 0, 0], true);

  // Antebraço (manopla): sobrepõe 2 cm no cotovelo para jamais abrir fresta.
  const forearmTopY = -0.35;
  const forearmBottomY = -0.595;
  const forearmW = Math.min(0.132, 0.122 * bulk * jitter());
  const forearmD = Math.min(0.14, 0.128 * bulk);
  const forearmCenterZ = 0.01;
  const wristScale = m.antebraco === 'afunila' ? 0.8 : 1.06;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (forearmTopY + forearmBottomY) / 2, forearmCenterZ],
    length: forearmTopY - forearmBottomY,
    bottom: [forearmW * wristScale, forearmD * wristScale],
    top: [forearmW, forearmD],
  });
  // Placa de reforço externa (vambrace) + crista frontal blindada esculpida no antebraço.
  const forearmOuterX = axisX + (forearmW * Math.max(1, wristScale)) / 2;
  const forearmFrontZ = forearmCenterZ + (forearmD * Math.max(1, wristScale)) / 2;
  if (!low) {
    const guardX = sideX(sketch, 1, -0.47, forearmCenterZ, forearmOuterX, ['placa']) - 0.006;
    const clampedGuardX = Math.min(guardX + 0.004, 0.122);
    pushFrustum(sketch.regions.placa, {
      center: [clampedGuardX, -0.47, forearmCenterZ],
      length: 0.18,
      bottom: [0.022, forearmD * 0.66],
      top: [0.026, forearmD * 0.78],
    });
    if (sketch.lod === 0) {
      // Escudo frontal chanfrado do antebraço + grade lateral + pistão traseiro
      pushFrustum(sketch.regions.placa, {
        center: [axisX, -0.47, Math.min(0.11, forearmFrontZ - 0.004)],
        length: 0.175,
        bottom: [forearmW * 0.56, 0.022],
        top: [forearmW * 0.68, 0.026],
      });
      pushVentGrille(sketch, [Math.min(0.13, clampedGuardX + 0.01), -0.47, forearmCenterZ], [0.012, 0.072, forearmD * 0.38], 'x', 3);
      pushHydraulicPiston(sketch, [axisX, forearmTopY - 0.025, forearmCenterZ - forearmD * 0.42], [axisX, forearmBottomY + 0.03, forearmCenterZ - forearmD * 0.36], 0.008);
    }
  }

  if (m.aletaBraco) {
    // Aleta traseira profundamente ancorada dentro do antebraço (nunca solta).
    const backZ = forearmCenterZ - forearmD * 0.35;
    pushBeam(
      sketch.regions.acento,
      [axisX, forearmTopY - 0.018, backZ],
      [axisX, forearmBottomY + 0.018, -0.128],
      [0.016, 0.056],
      [0.01, 0.014],
    );
  }

  // Detalhes de raridade sempre presos à superfície real via attachCenter.
  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = forearmTopY - 0.045 - i * 0.052;
    const at = attachCenter(sketch, [axisX + 0.35, y, forearmCenterZ], [-1, 0, 0], 0.012, [forearmOuterX - 0.004, y, forearmCenterZ], 0.65, ['placa']);
    pushBox(sketch.regions.acento, [Math.min(at[0], 0.132), at[1], at[2]], [0.012, 0.028, forearmD * 0.48]);
  }
  if (level >= 2) {
    const at = attachCenter(sketch, [axisX, -0.18, 0.3], [0, 0, -1], 0.01, [axisX, -0.18, upperW / 2], 0.65, ['placa']);
    pushBox(sketch.regions.emissivo, at, [upperW * 0.28, 0.11, 0.01]);
  }
  if (level >= 4) {
    const at = attachCenter(sketch, [axisX + 0.35, -0.5, forearmCenterZ], [-1, 0, 0], 0.01, [forearmOuterX - 0.004, -0.5, forearmCenterZ], 0.65, ['placa']);
    pushBox(sketch.regions.emissivo, [Math.min(at[0], 0.132), at[1], at[2]], [0.01, 0.11, 0.016]);
  }

  // Manga blindada do punho (colar duplo: junta interna + friso de acento).
  const cuffR = Math.min(0.072, (Math.max(forearmW, forearmD) * wristScale) / 2 + 0.004);
  pushBand(sketch.regions.acento, [axisX, forearmBottomY + 0.018, forearmCenterZ], cuffR, 0.026);
  if (!low) {
    pushCylinder(sketch.regions.junta, {
      center: [axisX, forearmBottomY - 0.002, forearmCenterZ],
      length: 0.024,
      radiusBottom: cuffR * 0.72,
      radiusTop: cuffR * 0.78,
      sides: sides(sketch, 10),
    });
  }

  // O pulso entra 1,2 cm dentro do antebraço: mão e arma nunca descolam.
  const wristY = forearmBottomY + 0.01;
  const handEndY = wristY - 0.195;
  if (!options.replaceHand) {
    const pivot: Vec3 = [axisX, wristY, forearmCenterZ + 0.004];
    const marks = REGION_KEYS.map((key) => sketch.regions[key].positions.length);
    buildHand(sketch, m.mao, axisX, wristY, forearmCenterZ + 0.004, bulk);
    // Clamping suave da escala da mão para sempre ficar robusta sem estourar o envelope [-0.06, 0.14].
    REGION_KEYS.forEach((key, i) => scaleFrom(sketch.regions[key], marks[i] ?? 0, pivot, HAND_SCALE));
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

/** Escala heroica de mão mecha (proporções de Medabots/Gunpla, grande e legível de longe). */
const HAND_SCALE = 1.18;
const REGION_KEYS = ['placa', 'junta', 'acento', 'emissivo'] as const;

/** Amplia em volta de `pivot` os vértices acrescentados depois de `start` (escala uniforme: normais não mudam). */
function scaleFrom(builder: MeshBuilder, start: number, pivot: readonly [number, number, number], factor: number): void {
  const p = builder.positions;
  for (let i = start; i < p.length; i += 3) {
    p[i] = pivot[0] + ((p[i] ?? 0) - pivot[0]) * factor;
    p[i + 1] = pivot[1] + ((p[i + 1] ?? 0) - pivot[1]) * factor;
    p[i + 2] = pivot[2] + ((p[i + 2] ?? 0) - pivot[2]) * factor;
  }
}

/**
 * Mão mecha articulada de alta fidelidade (estilo Medabots / Medarot R / Gunpla):
 * - Junta esférica do pulso + colar blindado
 * - Palma mecânica (junta) + placa dorsal chanfrada (armadura) + barra articulada dos nós dos dedos
 * - Quatro dedos individuais com falanges articuladas em curva anatômica (com variação real de comprimento)
 * - Polegar opositor articulado em 3 partes (base metacarpal + falange proximal + distal)
 * Todo volume sobrepõe o vizinho em >= 6 mm: zero partes soltas em qualquer LOD.
 */
function buildHand(sketch: PartSketch, trait: HandTrait, axisX: number, wristY: number, hz: number, bulk: number): void {
  const { regions } = sketch;
  const b = Math.max(0.92, Math.min(1.08, bulk));
  const palmW = 0.094 * b; // largura em Z (de trás para frente: mindinho -> indicador)
  const palmT = 0.056 * b; // espessura em X (palma -X até dorso +X)
  const low = sketch.lod === 2;
  const armor = trait === 'luva' ? regions.acento : regions.placa;
  const trim = trait === 'luva' ? regions.placa : regions.acento;

  // No LOD2 (longe / PS1), usa silhueta esculpida compacta (mantém a forma com poucos triângulos).
  if (low) {
    pushBox(regions.junta, [axisX, wristY - 0.01, hz], [0.044, 0.028, 0.048]);
    pushFrustum(armor, {
      center: [axisX, wristY - 0.068, hz],
      length: 0.098,
      bottom: [palmT * 0.95, palmW],
      top: [palmT * 0.78, palmW * 0.82],
    });
    if (trait === 'garra') {
      for (const k of [-1, 1]) {
        pushBeam(regions.acento, [axisX, wristY - 0.1, hz + k * palmW * 0.3], [axisX - 0.018, wristY - 0.175, hz + k * palmW * 0.34], [0.02, 0.018], [0, 0]);
      }
    } else {
      pushBox(trim, [axisX - 0.004, wristY - 0.132, hz], [palmT * 0.82, 0.056, palmW * 0.92]);
    }
    pushBox(armor, [axisX - 0.016, wristY - 0.09, hz + palmW * 0.48], [0.024, 0.052, 0.024]);
    return;
  }

  // 1. Junta esférica do pulso + pino que afunda dentro do antebraço.
  pushCylinder(regions.junta, {
    center: [axisX, wristY - 0.004, hz],
    length: 0.036,
    radiusBottom: 0.025,
    radiusTop: 0.028,
    sides: sides(sketch, 10),
  });
  pushEllipsoid(regions.junta, { center: [axisX, wristY - 0.018, hz], radii: [0.028, 0.024, 0.03] });

  // 2. Estrutura da palma: núcleo mecânico (palma interna -X) + escudo dorsal blindado (+X).
  const palmTop = wristY - 0.014;
  const palmBottom = wristY - 0.088;
  const palmMidY = (palmTop + palmBottom) / 2;

  // Núcleo mecânico da palma (Tinpet escuro: cria contraste com a armadura dorsal!).
  pushFrustum(regions.junta, {
    center: [axisX - 0.004, palmMidY, hz],
    length: palmTop - palmBottom,
    bottom: [palmT * 0.88, palmW * 0.96],
    top: [palmT * 0.72, palmW * 0.78],
  });
  // Placa dorsal blindada chanfrada (costas da mão, +X) + rebites de junção no LOD0.
  pushFrustum(armor, {
    center: [axisX + palmT * 0.24, palmMidY - 0.002, hz],
    length: (palmTop - palmBottom) * 0.92,
    bottom: [palmT * 0.48, palmW * 0.96],
    top: [palmT * 0.4, palmW * 0.8],
  });
  if (sketch.lod === 0) {
    pushBoltRow(sketch, [axisX + palmT * 0.46, palmMidY + 0.012, hz - palmW * 0.28], [axisX + palmT * 0.46, palmMidY + 0.012, hz + palmW * 0.28], 3, 0.004);
    // Almofada antiderrapante na palma interna (-X).
    pushBox(trim, [axisX - palmT * 0.38, palmMidY - 0.004, hz], [0.01, (palmTop - palmBottom) * 0.56, palmW * 0.58]);
  }
  // Barra articulada dos nós dos dedos (cilindro mecânico onde nascem os 4 dedos).
  const knuckleY = palmBottom + 0.004;
  const knuckleX = axisX + 0.006;
  pushCylinder(regions.junta, {
    center: [knuckleX, knuckleY, hz],
    length: palmW * 0.94,
    radiusBottom: 0.015,
    radiusTop: 0.015,
    sides: sides(sketch, 8),
    axis: 'z',
  });

  // Posição Z e comprimento anatômico dos 4 dedos (mindinho -> anelar -> médio -> indicador), bem separados para leitura e rig individual!
  const fingerCount = 4;
  const fingerLengths = [0.84, 0.98, 1.06, 0.96] as const;
  const fingerZ = (i: number): number => hz + (i - 1.5) * (palmW * 0.255);
  const fingerThick = palmW * 0.185;

  switch (trait) {
    case 'punho': {
      // Mão blindada heroica semi-articulada (4 dedos individuais em 3 falanges bem definidas + soqueira dorsal + polegar opositor):
      // Permite que o rig feche completamente em punho no combate e abra levemente no pulo/idle!
      pushFrustum(trim, {
        center: [axisX + palmT * 0.44, knuckleY - 0.004, hz],
        length: 0.032,
        bottom: [0.022, palmW * 1.04],
        top: [0.016, palmW * 0.94],
      });
      for (let i = 0; i < fingerCount; i += 1) {
        const z = fingerZ(i);
        const lenScale = fingerLengths[i] ?? 1;
        const spread = (i - 1.5) * 0.003;
        const p0: Vec3 = [knuckleX + 0.006, knuckleY + 0.004, z];
        const p1: Vec3 = [axisX + 0.016, knuckleY - 0.042 * lenScale, z + spread];
        const p2: Vec3 = [axisX - 0.004, knuckleY - 0.074 * lenScale, z + spread * 1.3];
        const p3: Vec3 = [axisX - 0.022, knuckleY - 0.056 * lenScale, z + spread * 1.2];
        // Falange proximal blindada + pino articular mecânico
        pushBeam(armor, p0, p1, [fingerThick * 0.92, 0.021], [fingerThick * 0.84, 0.019]);
        if (!low) {
          pushCylinder(regions.junta, { center: p1, length: fingerThick * 0.96, radiusBottom: 0.0095, radiusTop: 0.0095, sides: 8, axis: 'z' });
        }
        // Falange média + dobra distal
        pushBeam(armor, p1, p2, [fingerThick * 0.82, 0.018], [fingerThick * 0.74, 0.016]);
        if (!low) pushBeam(regions.junta, p2, p3, [fingerThick * 0.72, 0.015], [fingerThick * 0.56, 0.012]);
      }
      buildArticulatedThumb(sketch, armor, trim, axisX, palmMidY, hz + palmW * 0.47, 'punho');
      break;
    }

    case 'luva': {
      // Mão mecha articulada de precisão com 4 dedos em 3 falanges distintas (mindinho..indicador) + escudo dorsal!
      pushFrustum(armor, {
        center: [axisX, wristY - 0.008, hz],
        length: 0.028,
        bottom: [palmT * 1.08, palmW * 0.94],
        top: [palmT * 1.18, palmW * 1.02],
      });
      if (!low) {
        pushFrustum(trim, {
          center: [axisX + palmT * 0.44, palmMidY, hz],
          length: 0.048,
          bottom: [0.012, palmW * 0.62],
          top: [0.01, palmW * 0.48],
        });
      }
      for (let i = 0; i < fingerCount; i += 1) {
        const z = fingerZ(i);
        const lenScale = fingerLengths[i] ?? 1;
        const spread = (i - 1.5) * 0.0055;
        const p0: Vec3 = [knuckleX + 0.004, knuckleY + 0.004, z];
        const p1: Vec3 = [axisX + 0.008, knuckleY - 0.038 * lenScale, z + spread];
        const p2: Vec3 = [axisX - 0.004, knuckleY - 0.068 * lenScale, z + spread * 1.35];
        const p3: Vec3 = [axisX - 0.018, knuckleY - 0.092 * lenScale, z + spread * 1.5];
        pushBeam(armor, p0, p1, [fingerThick * 0.88, 0.019], [fingerThick * 0.8, 0.017]);
        if (!low) {
          pushCylinder(regions.junta, { center: p1, length: fingerThick * 0.92, radiusBottom: 0.009, radiusTop: 0.009, sides: 8, axis: 'z' });
        }
        pushBeam(armor, p1, p2, [fingerThick * 0.78, 0.016], [fingerThick * 0.68, 0.014]);
        pushBeam(trim, p2, p3, [fingerThick * 0.66, 0.013], [fingerThick * 0.46, 0.01]);
      }
      buildArticulatedThumb(sketch, armor, trim, axisX, palmMidY, hz + palmW * 0.47, 'luva');
      break;
    }

    case 'garra': {
      // Manopla predadora com 4 garras articuladas de 3 segmentos (nó blindado -> falange -> lâmina curva)!
      pushFrustum(trim, {
        center: [axisX + palmT * 0.42, knuckleY + 0.006, hz],
        length: 0.038,
        bottom: [0.02, palmW * 0.98],
        top: [0.012, palmW * 0.72],
      });
      for (const k of [-1, 0, 1]) {
        const z = hz + k * palmW * 0.35;
        const kPos: Vec3 = [knuckleX + 0.004, knuckleY + 0.002, z];
        const mid: Vec3 = [axisX + 0.018, knuckleY - 0.044, z + k * 0.009];
        const tip: Vec3 = [axisX - 0.024, knuckleY - 0.098, z + k * 0.014];
        if (!low) pushEllipsoid(regions.junta, { center: kPos, radii: [0.014, 0.014, 0.014] });
        pushBeam(regions.placa, kPos, mid, [0.024, 0.022], [0.019, 0.018]);
        if (!low) pushEllipsoid(regions.junta, { center: mid, radii: [0.011, 0.011, 0.011] });
        pushBeam(regions.acento, mid, tip, [0.018, 0.016], [0.002, 0.002]);
      }
      buildArticulatedThumb(sketch, regions.placa, regions.acento, axisX, palmMidY, hz + palmW * 0.46, 'garra');
      break;
    }
  }
}

/** Polegar articulado em 3 partes (sela metacarpal + falange proximal + ponta distal), sempre conectado à palma. */
function buildArticulatedThumb(
  sketch: PartSketch,
  armor: MeshBuilder,
  clawRegion: MeshBuilder,
  axisX: number,
  palmY: number,
  z: number,
  trait: HandTrait,
): void {
  const { regions } = sketch;
  const low = sketch.lod === 2;
  // Base metacarpal profundamente afundada na frente da palma.
  const base: Vec3 = [axisX - 0.006, palmY + 0.006, z - 0.008];
  const joint: Vec3 =
    trait === 'punho'
      ? [axisX - 0.016, palmY - 0.026, z + 0.016]
      : trait === 'garra'
        ? [axisX - 0.014, palmY - 0.022, z + 0.024]
        : [axisX - 0.018, palmY - 0.024, z + 0.02];

  pushEllipsoid(regions.junta, { center: base, radii: [0.018, 0.02, 0.018] });
  pushBeam(armor, base, joint, [0.024, 0.022], [0.02, 0.019]);
  if (!low) pushEllipsoid(regions.junta, { center: joint, radii: [0.011, 0.011, 0.011] });

  if (trait === 'garra') {
    const tip: Vec3 = [axisX - 0.032, palmY - 0.062, z + 0.01];
    pushBeam(clawRegion, joint, tip, [0.017, 0.015], [0, 0]);
  } else if (trait === 'punho') {
    // Dobra por cima do indicador/médio formando o fechamento real de um punho.
    const tip: Vec3 = [axisX - 0.026, palmY - 0.056, z - 0.014];
    pushBeam(armor, joint, tip, [0.019, 0.018], [0.015, 0.014]);
  } else {
    const tip: Vec3 = [axisX - 0.028, palmY - 0.056, z + 0.014];
    pushBeam(armor, joint, tip, [0.018, 0.017], [0.013, 0.012]);
  }
}
