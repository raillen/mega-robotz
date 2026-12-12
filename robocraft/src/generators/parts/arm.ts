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
 * Mão de action figure, como na folha de mãos do Seedream (envato/referencias/maos-folha.png) e nas do Medarot R:
 * miolo da palma em metal escuro, dorso blindado na cor principal com placa lateral de destaque, e dedos
 * articulados de três gomos separados por pinos de junta. A pose vem do traço da família: punho fechado,
 * mão meio fechada (luva) ou garra aberta com pontas afiadas.
 * A mão pende do pulso com a palma virada para o corpo (-X) e o dorso para fora (+X); os quatro dedos
 * ficam em fila de trás para a frente (Z) e o polegar fica na frente.
 * Cada gomo entra no pino vizinho: nada fica solto.
 */
function buildHand(sketch: PartSketch, trait: HandTrait, axisX: number, wristY: number, hz: number, bulk: number): void {
  const { regions } = sketch;
  const b = Math.max(0.92, Math.min(1.12, bulk));
  const width = 0.104 * b; // de trás para a frente: os quatro dedos
  const thick = 0.06 * b; // da palma ao dorso
  const lowDetail = sketch.lod === 2;
  const pinSides = sides(sketch, 8);

  // Pulso: junta esférica que entra no antebraço, e um colar curto até a palma.
  pushEllipsoid(regions.junta, { center: [axisX, wristY - 0.006, hz], radii: [0.03, 0.026, 0.032] });
  if (!lowDetail) pushCylinder(regions.junta, { center: [axisX, wristY - 0.026, hz], length: 0.022, radiusBottom: 0.024, radiusTop: 0.027, sides: sides(sketch, 10) });

  // Palma: miolo de metal escuro, quase quadrado.
  const palmY = wristY - 0.052;
  const palmH = 0.034;
  pushEllipsoid(regions.junta, { center: [axisX, palmY, hz], radii: [thick / 2, palmH, width / 2], exponent: 0.4 });
  // Dorso blindado na cor principal, por cima do miolo.
  pushEllipsoid(regions.placa, { center: [axisX + thick * 0.3, palmY + 0.004, hz - 0.002], radii: [thick * 0.26, palmH + 0.004, width * 0.52], exponent: 0.42 });
  // Placa lateral de destaque no lado do mindinho (atrás), como a peça vermelha das referências.
  if (!lowDetail) {
    pushEllipsoid(regions.acento, { center: [axisX + 0.006, palmY + 0.006, hz - width * 0.5], radii: [thick * 0.46, palmH * 0.86, 0.012], exponent: 0.5 });
    // Friso de destaque no dorso.
    const y = palmY + 0.014;
    const at = attachCenter(sketch, [axisX + 0.3, y, hz], [-1, 0, 0], 0.006, [axisX + thick / 2 + 0.004, y, hz], 0.6, ['placa']);
    pushBox(regions.acento, at, [0.006, 0.01, width * 0.34]);
  }

  // Barra dos nós dos dedos: o eixo onde os quatro dedos giram.
  const knuckleY = palmY - palmH + 0.004;
  const knuckleX = axisX - 0.004;
  pushCylinder(regions.junta, { center: [knuckleX, knuckleY, hz], length: width * 0.94, radiusBottom: 0.011, radiusTop: 0.011, sides: pinSides, axis: 'z' });

  // Curvatura de cada gomo (somada ao anterior). 0 aponta para baixo; positivo dobra para a palma (-X).
  const pose = HAND_POSES[trait];
  const lengths = [0.04, 0.031, 0.026];
  const fingerScale = [0.8, 0.95, 1, 0.94]; // mindinho atrás, indicador na frente
  const fw = width * 0.205;
  const fx = thick * 0.42;
  for (let i = 0; i < 4; i += 1) {
    const z0 = hz + (i - 1.5) * width * 0.25;
    const fan = (i - 1.5) * pose.fan;
    let point: [number, number, number] = [knuckleX, knuckleY, z0];
    let angle = 0;
    for (let s = 0; s < 3; s += 1) {
      angle += pose.curl[s] ?? 0;
      const len = (lengths[s] ?? 0.02) * (fingerScale[i] ?? 1);
      const next: [number, number, number] = [point[0] - Math.sin(angle) * len, point[1] - Math.cos(angle) * len, point[2] + fan * len];
      const last = s === 2;
      const region = pose.segment(s, regions);
      const taper = last && pose.pointed ? 0.15 : 0.86;
      if (lowDetail) {
        // LOD2: o gomo do meio e a ponta viram uma peça só (cabe na faixa PS1).
        if (s === 1) {
          angle += pose.curl[2] ?? 0;
          const len2 = (lengths[2] ?? 0.02) * (fingerScale[i] ?? 1);
          const tip: [number, number, number] = [next[0] - Math.sin(angle) * len2, next[1] - Math.cos(angle) * len2, next[2] + fan * len2];
          const t = pose.pointed ? 0.15 : 0.86;
          pushBeam(pose.segment(2, regions), point, tip, [fx, fw], [fx * t, fw * t]);
          break;
        }
        pushBeam(region, point, next, [fx, fw], [fx * taper, fw * taper]);
      } else {
        const gap = 0.003;
        const d = [next[0] - point[0], next[1] - point[1], next[2] - point[2]].map((v) => (v / len) * gap);
        const from: [number, number, number] = [point[0] + (d[0] ?? 0), point[1] + (d[1] ?? 0), point[2] + (d[2] ?? 0)];
        pushBeam(region, from, next, [fx, fw * 0.96], [fx * taper, fw * 0.9 * taper]);
        if (!last) pushCylinder(regions.junta, { center: next, length: fw * 1.06, radiusBottom: fx * 0.38, radiusTop: fx * 0.38, sides: pinSides, axis: 'z' });
      }
      point = next;
    }
  }

  // Polegar na frente: junta esférica na palma e dois gomos.
  const base: [number, number, number] = [axisX - thick * 0.2, palmY + 0.012, hz + width * 0.5 + 0.004];
  pushEllipsoid(regions.junta, { center: base, radii: [0.018, 0.018, 0.018] });
  const tk = 1.25; // o polegar acompanha os dedos mais longos
  const t1: [number, number, number] = [base[0] + pose.thumb[0][0] * tk, base[1] + pose.thumb[0][1] * tk, base[2] + pose.thumb[0][2] * tk];
  const t2: [number, number, number] = [t1[0] + pose.thumb[1][0] * tk, t1[1] + pose.thumb[1][1] * tk, t1[2] + pose.thumb[1][2] * tk];
  pushBeam(pose.segment(0, regions), base, t1, [0.026, 0.024], [0.022, 0.021]);
  if (!lowDetail) pushEllipsoid(regions.junta, { center: t1, radii: [0.0105, 0.0105, 0.0105] });
  pushBeam(pose.segment(2, regions), t1, t2, [0.021, 0.02], pose.pointed ? [0.004, 0.004] : [0.018, 0.017]);
}

interface HandPose {
  /** Dobra de cada gomo, somada ao anterior (radianos). */
  readonly curl: readonly [number, number, number];
  /** Quanto os dedos se abrem em leque (Z por metro de dedo). */
  readonly fan: number;
  /** Os dois gomos do polegar, como deslocamentos a partir da base. */
  readonly thumb: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Ponta afiada (garra). */
  readonly pointed: boolean;
  /** Cor de cada gomo: 0 junto da palma, 2 na ponta. */
  readonly segment: (s: number, regions: PartSketch['regions']) => MeshBuilder;
}

const HAND_POSES: Record<HandTrait, HandPose> = {
  // Punho cerrado: o primeiro gomo vai para a palma, os outros sobem e voltam para dentro.
  // O primeiro gomo fica na cor de destaque (a face do soco), como na folha de mãos.
  punho: {
    curl: [1.4, 1.5, 1.1],
    fan: 0,
    thumb: [[-0.018, -0.022, 0.006], [-0.012, -0.012, -0.03]],
    pointed: false,
    segment: (s, r) => (s === 0 ? r.acento : r.placa),
  },
  // Mão meio fechada, relaxada: pontas na cor de destaque.
  luva: {
    curl: [0.3, 0.6, 0.55],
    fan: 0.06,
    thumb: [[-0.016, -0.026, 0.012], [-0.012, -0.024, 0.002]],
    pointed: false,
    segment: (s, r) => (s === 2 ? r.acento : r.placa),
  },
  // Garra aberta: dedos em leque, pouco dobrados, com a ponta afiada na cor de destaque.
  garra: {
    curl: [0.15, 0.35, 0.45],
    fan: 0.14,
    thumb: [[-0.01, -0.028, 0.016], [-0.016, -0.026, 0.004]],
    pointed: true,
    segment: (s, r) => (s === 2 ? r.acento : r.placa),
  },
};
