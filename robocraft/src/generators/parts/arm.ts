// Braço modular: ombro, braço, cotovelo, antebraço e mão. A arma entra na mão ou no antebraço.
// Convenção do lado esquerdo: origem no encaixe do ombro, +X para fora, o braço desce em -Y.

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, type MeshBuilder } from '../../core/geometry/mesh.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity } from '../../model/contract.ts';
import { motif, type HandTrait } from '../../model/motifs.ts';
import { addPoint, attachCenter, probeSurface, sides, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';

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
    const rx = padX + padWidth * 0.3;
    const rz = 0.015 + dz;
    // Sem casco embaixo (no LOD mais baixo a ombreira vira poucas faces), o rebite não entra: nunca fica no ar.
    const hit = probeSurface(sketch, [rx, 1, rz], [0, -1, 0], ['placa']);
    if (hit) pushEllipsoid(sketch.regions.junta, { center: [rx, hit[1] - 0.004, rz], radii: [0.009, 0.009, 0.009] });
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
  // Cada detalhe é encostado na superfície de verdade (o loft arredonda as quinas e a face nominal fica fora).
  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = forearmTopY - 0.04 - i * 0.05;
    const at = attachCenter(sketch, [axisX + 0.3, y, forearmCenterZ], [-1, 0, 0], 0.01, [forearmOuterX, y, forearmCenterZ], 0.6);
    pushBox(sketch.regions.acento, at, [0.01, 0.03, forearmD * 0.5]);
  }
  if (level >= 2) {
    const at = attachCenter(sketch, [axisX, -0.175, 0.3], [0, 0, -1], 0.008, [axisX, -0.175, upperW / 2], 0.6, ['placa']);
    pushBox(sketch.regions.emissivo, at, [upperW * 0.28, 0.14, 0.008]);
  }
  if (level >= 4) {
    const at = attachCenter(sketch, [axisX + 0.3, -0.5, forearmCenterZ], [-1, 0, 0], 0.008, [forearmOuterX, -0.5, forearmCenterZ], 0.6, ['placa']);
    pushBox(sketch.regions.emissivo, at, [0.008, 0.12, 0.014]);
  }

  // Anel do punho: a manga da manopla, justa no antebraço (folhas de conceito: anéis em todo pulso e tornozelo).
  const cuffR = (Math.max(forearmW, forearmD) * wristScale) / 2 + 0.002;
  pushBand(sketch.regions.acento, [axisX, forearmBottomY + 0.016, forearmCenterZ], cuffR, 0.024);

  // O pulso fica DENTRO da base do antebraço: mão e arma nunca soltam do braço.
  const wristY = forearmBottomY + 0.008;
  const handEndY = wristY - 0.15 * HAND_SCALE;
  if (!options.replaceHand) {
    // A mão é desenhada no tamanho de base e depois ampliada em volta do pulso: mão grande de brinquedo.
    const pivot: [number, number, number] = [axisX, wristY, forearmCenterZ + 0.004];
    const marks = REGION_KEYS.map((key) => sketch.regions[key].positions.length);
    buildHand(sketch, m.mao, axisX, wristY, forearmCenterZ + 0.004, bulk);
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

/** Quanto a mão cresce sobre o desenho de base (as mãos do Medarot R são maiores que o antebraço). */
const HAND_SCALE = 1.3;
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
 * Mão grande de brinquedo, como nas referências do Medarot R (Gokudo, R-Robby, Iron Kobushi, Hanumonkey).
 * A mão pende do pulso com a palma virada para o corpo (-X) e o dorso para fora (+X); os quatro dedos
 * ficam em fila de trás para a frente (Z) e o polegar fica na frente, por cima dos dedos.
 * Cada volume se sobrepõe ao vizinho: nada fica solto.
 */
function buildHand(sketch: PartSketch, trait: HandTrait, axisX: number, wristY: number, hz: number, bulk: number): void {
  const { regions } = sketch;
  const b = Math.max(0.92, Math.min(1.12, bulk));
  const width = 0.104 * b; // de trás para a frente: os quatro dedos
  const thick = 0.066 * b; // da palma ao dorso
  const skin = trait === 'luva' ? regions.acento : regions.placa;
  const lowDetail = sketch.lod === 2;

  // Pulso: junta esférica que entra no antebraço.
  pushEllipsoid(regions.junta, { center: [axisX, wristY - 0.006, hz], radii: [0.03, 0.026, 0.032] });

  // Palma: bloco arredondado, mais largo que o pulso.
  const palmY = wristY - 0.05;
  pushEllipsoid(skin, { center: [axisX + 0.004, palmY, hz], radii: [thick / 2, 0.036, width / 2], exponent: 0.5 });

  const fingerZ = (i: number): number => hz + (i - 1.5) * width * 0.245;
  const fingerR = width * 0.13;
  switch (trait) {
    case 'punho': {
      // Mão cerrada: cada dedo dobra para dentro (-X) em dois gomos; nó dos dedos coberto por uma placa.
      for (let i = 0; i < 4; i += 1) {
        const z = fingerZ(i);
        pushEllipsoid(regions.placa, { center: [axisX + 0.008, palmY - 0.038, z], radii: [thick * 0.48, 0.028, fingerR], exponent: 0.62 });
        if (!lowDetail) pushEllipsoid(regions.placa, { center: [axisX - 0.02, palmY - 0.03, z], radii: [0.022, 0.024, fingerR * 0.92], exponent: 0.7 });
      }
      // Placa do nó dos dedos (soqueira) na cor de destaque, por fora e por baixo do punho.
      pushEllipsoid(regions.acento, { center: [axisX + thick * 0.36, palmY - 0.03, hz], radii: [0.018, 0.034, width * 0.53], exponent: 0.55 });
      buildThumb(sketch, regions.placa, axisX, palmY, hz + width * 0.44, true);
      break;
    }
    case 'luva': {
      // Luva lisa (mitene): os dedos juntos num bloco que curva para dentro, com sulcos entre eles.
      pushEllipsoid(skin, { center: [axisX + 0.002, palmY - 0.045, hz], radii: [thick * 0.5, 0.04, width * 0.5], exponent: 0.55 });
      pushEllipsoid(skin, { center: [axisX - 0.016, palmY - 0.07, hz], radii: [thick * 0.36, 0.024, width * 0.47], exponent: 0.65 });
      if (!lowDetail) {
        for (let i = 1; i < 4; i += 1) {
          const z = hz + (i - 2) * width * 0.245;
          const at = attachCenter(sketch, [axisX + 0.2, palmY - 0.05, z], [-1, 0, 0], 0.006, [axisX + thick / 2, palmY - 0.05, z], 0.7, ['acento']);
          pushBox(regions.junta, at, [0.006, 0.05, 0.005]);
        }
      }
      // Punho da luva: aba larga que cobre a junta do pulso.
      pushFrustum(skin, { center: [axisX, wristY - 0.004, hz], length: 0.03, bottom: [thick * 1.02, width * 0.98], top: [thick * 1.12, width * 1.06] });
      buildThumb(sketch, skin, axisX, palmY, hz + width * 0.46, false);
      break;
    }
    case 'garra': {
      // Três garras curvas na cor de destaque, saindo da ponta da mão e dobrando para dentro.
      pushEllipsoid(regions.placa, { center: [axisX + 0.002, palmY - 0.03, hz], radii: [thick * 0.46, 0.03, width * 0.46], exponent: 0.6 });
      for (const k of [-1, 0, 1]) {
        const z = hz + k * width * 0.32;
        const root: [number, number, number] = [axisX + 0.006, palmY - 0.04, z];
        const mid: [number, number, number] = [axisX + 0.012, palmY - 0.095, z + k * 0.006];
        const tip: [number, number, number] = [axisX - 0.016, palmY - 0.125, z + k * 0.01];
        pushBeam(regions.acento, root, mid, [0.03, 0.024], [0.022, 0.018]);
        pushBeam(regions.acento, mid, tip, [0.022, 0.018], [0, 0]);
      }
      // Garra do polegar na frente.
      const tRoot: [number, number, number] = [axisX - 0.012, palmY, hz + width * 0.42];
      const tMid: [number, number, number] = [axisX - 0.012, palmY - 0.045, hz + width * 0.56];
      pushEllipsoid(regions.placa, { center: tRoot, radii: [0.02, 0.026, 0.02], exponent: 0.7 });
      pushBeam(regions.acento, tRoot, tMid, [0.022, 0.02], [0.016, 0.014]);
      pushBeam(regions.acento, tMid, [axisX - 0.03, palmY - 0.07, hz + width * 0.46], [0.016, 0.014], [0, 0]);
      break;
    }
  }
}

/** Polegar na frente da mão, em dois gomos. Fechado (punho) ele dobra por cima dos dedos. */
function buildThumb(sketch: PartSketch, region: MeshBuilder, axisX: number, palmY: number, z: number, closed: boolean): void {
  pushEllipsoid(region, { center: [axisX - 0.008, palmY + 0.004, z], radii: [0.022, 0.03, 0.02], exponent: 0.7 });
  if (sketch.lod === 2) return;
  const tip: [number, number, number] = closed ? [axisX - 0.016, palmY - 0.032, z + 0.004] : [axisX - 0.02, palmY - 0.036, z + 0.012];
  pushEllipsoid(region, { center: tip, radii: [0.018, 0.024, 0.017], exponent: 0.75 });
}
