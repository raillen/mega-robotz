// Gerador de pés animais (galinha, ave de rapina, palmateado, macaco preênsil, pata de fera, casco, garra)
// e módulos locomotores laterais (ave reverse-joint, quadrúpede, aranha 4 pernas/lado, centopeia N/lado, centauro 2/lado).
// Convenção do lado esquerdo (+X para fora). Todas as patas tocam exatamente o chão (groundY).

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import {
  pushCurvedLoft,
  pushHelixLoft,
  pushHydraulicPiston,
  pushJointDrum,
  pushOpticLens,
  pushSculptedFeather,
  pushThrusterBell,
  pushVentGrille,
} from '../../core/geometry/mecha-details.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { FootType, LegCustom, LegLocomotion } from '../../model/customization.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from '../parts/body.ts';
import { buildTreads, buildWheel } from '../parts/locomotion.ts';

/**
 * Constrói o pé no plano do chão `groundY`, centrado em `(cx, groundY, cz)` e enraizado no tornozelo `groundY + 0.085`.
 */
export function buildAnimalFoot(
  sketch: PartSketch,
  foot: Exclude<FootType, 'padrao'>,
  cx: number,
  groundY: number,
  cz: number,
  toeCount: 2 | 3 | 4 | 5 = 3,
  clawScale = 1,
): void {
  const r = sketch.regions;
  const ankleY = groundY + 0.082;
  const hi = sketch.lod < 2;

  switch (foot) {
    case 'bota': {
      // Bota mecha articulada com calcanhar blindado, dobra plantar, biqueira esculpida e protetores laterais de tornozelo!
      pushFrustum(r.placa, { center: [cx, groundY + 0.046, cz + 0.004], length: 0.09, bottom: [0.142, 0.18], top: [0.112, 0.145] });
      pushBox(r.junta, [cx, groundY + 0.026, cz + 0.088], [0.122, 0.042, 0.04]);
      pushFrustum(r.acento, { center: [cx, groundY + 0.034, cz + 0.132], length: 0.064, bottom: [0.138, 0.105], top: [0.104, 0.068] });
      pushBox(r.junta, [cx, groundY + 0.007, cz + 0.036], [0.138, 0.014, 0.268]);
      if (sketch.lod === 0) {
        pushFrustum(r.placa, { center: [cx, groundY + 0.082, cz + 0.078], length: 0.042, bottom: [0.092, 0.072], top: [0.068, 0.048] });
        for (const side of [-1, 1]) {
          pushFrustum(r.placa, { center: [cx + side * 0.064, groundY + 0.074, cz + 0.014], length: 0.052, bottom: [0.022, 0.068], top: [0.016, 0.048] });
        }
      }
      return;
    }

    case 'galinha': {
      // Pé de galinha anisodáctilo de alta fidelidade: tarso escamado, 3 dedos em 3 falanges articuladas com anéis,
      // almofadas plantares, unhas curvas em loft e esporão traseiro (hallux)!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.076, 0.032, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.036, 0.032, 0.038] });
      }
      pushFrustum(r.placa, { center: [cx, groundY + 0.042, cz], length: 0.068, bottom: [0.074, 0.078], top: [0.054, 0.058] });
      pushEllipsoid(r.junta, { center: [cx, groundY + 0.014, cz + 0.01], radii: [0.042, 0.015, 0.044] });
      const angles = [-0.5, 0, 0.5];
      for (const ang of angles) {
        const len = ang === 0 ? 0.152 : 0.124;
        const p0: Vec3 = [cx + Math.sin(ang) * 0.022, groundY + 0.026, cz + Math.cos(ang) * 0.022];
        const p1: Vec3 = [cx + Math.sin(ang) * (len * 0.46), groundY + 0.024, cz + Math.cos(ang) * (len * 0.46)];
        const p2: Vec3 = [cx + Math.sin(ang) * (len * 0.86), groundY + 0.02, cz + Math.cos(ang) * (len * 0.86)];
        const tip: Vec3 = [cx + Math.sin(ang) * len, groundY + 0.018, cz + Math.cos(ang) * len];
        const clawMid: Vec3 = [cx + Math.sin(ang) * (len + 0.024 * clawScale), groundY + 0.018, cz + Math.cos(ang) * (len + 0.024 * clawScale)];
        const claw: Vec3 = [cx + Math.sin(ang) * (len + 0.048 * clawScale), groundY + 0.003, cz + Math.cos(ang) * (len + 0.048 * clawScale)];
        // 3 falanges com nós mecânicos escuros + escama dorsal
        pushBeam(r.acento, p0, p1, [0.03, 0.026], [0.025, 0.022]);
        pushBeam(r.acento, p1, p2, [0.024, 0.021], [0.02, 0.018]);
        pushBeam(r.placa, p2, tip, [0.019, 0.017], [0.016, 0.015]);
        if (sketch.lod === 0) {
          pushEllipsoid(r.junta, { center: p1, radii: [0.015, 0.015, 0.015] });
          pushEllipsoid(r.junta, { center: p2, radii: [0.013, 0.013, 0.013] });
          pushEllipsoid(r.junta, { center: [p1[0], groundY + 0.009, p1[2]], radii: [0.014, 0.009, 0.018] });
          pushCurvedLoft(r.junta, {
            points: [tip, clawMid, claw],
            radii: [
              [0.01, 0.01],
              [0.007, 0.0075],
              [0.002, 0.002],
            ],
            subdivisions: 2,
            segments: 8,
            exponent: 0.72,
          });
        } else {
          pushBeam(r.junta, tip, claw, [0.016, 0.015], [0.003, 0.003]);
        }
      }
      // Dedo traseiro (hallux + esporão curvo) apontando em -Z
      const backMid: Vec3 = [cx, groundY + 0.024, cz - 0.068];
      const backTip: Vec3 = [cx, groundY + 0.018, cz - 0.115];
      pushBeam(r.acento, [cx, groundY + 0.028, cz - 0.015], backMid, [0.028, 0.024], [0.02, 0.018]);
      pushBeam(r.placa, backMid, backTip, [0.019, 0.018], [0.015, 0.014]);
      if (sketch.lod === 0) pushEllipsoid(r.junta, { center: backMid, radii: [0.013, 0.012, 0.013] });
      pushBeam(r.junta, backTip, [cx, groundY + 0.004, cz - 0.152 * clawScale], [0.014, 0.014], [0.0025, 0.0025]);
      return;
    }

    case 'ave_rapina': {
      // Garras predadoras de águia/falcão mecha: manto blindado no tarso, 3 garras em 3 falanges articuladas + talon curvo!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.084, 0.036, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.04, 0.036, 0.042] });
      }
      pushFrustum(r.placa, { center: [cx, groundY + 0.044, cz], length: 0.072, bottom: [0.086, 0.092], top: [0.064, 0.068] });
      for (const ang of [-0.54, 0, 0.54]) {
        const len = ang === 0 ? 0.155 : 0.128;
        const p0: Vec3 = [cx + Math.sin(ang) * 0.024, groundY + 0.038, cz + Math.cos(ang) * 0.024];
        const p1: Vec3 = [cx + Math.sin(ang) * (len * 0.5), groundY + 0.042, cz + Math.cos(ang) * (len * 0.5)];
        const mid: Vec3 = [cx + Math.sin(ang) * (len * 0.82), groundY + 0.034, cz + Math.cos(ang) * (len * 0.82)];
        const clawArc: Vec3 = [cx + Math.sin(ang) * (len * 1.04), groundY + 0.028, cz + Math.cos(ang) * (len * 1.04)];
        const clawTip: Vec3 = [cx + Math.sin(ang) * (len + 0.058 * clawScale), groundY + 0.002, cz + Math.cos(ang) * (len + 0.058 * clawScale)];
        pushBeam(r.acento, p0, p1, [0.034, 0.028], [0.028, 0.024]);
        pushBeam(r.placa, p1, mid, [0.026, 0.024], [0.022, 0.02]);
        if (sketch.lod === 0) {
          pushEllipsoid(r.junta, { center: p1, radii: [0.017, 0.017, 0.017] });
          pushEllipsoid(r.junta, { center: mid, radii: [0.015, 0.015, 0.015] });
          pushCurvedLoft(r.junta, {
            points: [mid, clawArc, clawTip],
            radii: [
              [0.013, 0.012],
              [0.009, 0.009],
              [0.002, 0.002],
            ],
            subdivisions: 2,
            segments: 8,
            exponent: 0.7,
          });
        } else {
          pushBeam(r.junta, mid, clawTip, [0.024, 0.022], [0.003, 0.003]);
        }
      }
      pushBeam(r.acento, [cx, groundY + 0.038, cz - 0.02], [cx, groundY + 0.026, cz - 0.098], [0.03, 0.026], [0.02, 0.018]);
      pushBeam(r.junta, [cx, groundY + 0.026, cz - 0.098], [cx, groundY + 0.003, cz - 0.15 * clawScale], [0.02, 0.018], [0.0025, 0.0025]);
      return;
    }

    case 'palmateado': {
      // Pé palmateado com membrana nervurada, nós articulados e unhas frontais (pato / pinguim / anfíbio)
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.036, 0.032, 0.038] });
      pushFrustum(r.acento, { center: [cx, groundY + 0.016, cz + 0.072], length: 0.026, bottom: [0.172, 0.215], top: [0.092, 0.145] });
      for (const ang of [-0.46, 0, 0.46]) {
        const len = 0.17;
        const mid: Vec3 = [cx + Math.sin(ang) * len * 0.55, groundY + 0.022, cz + Math.cos(ang) * len * 0.55];
        const tip: Vec3 = [cx + Math.sin(ang) * len, groundY + 0.014, cz + Math.cos(ang) * len];
        pushBeam(r.placa, [cx, groundY + 0.028, cz], mid, [0.026, 0.022], [0.02, 0.018]);
        pushBeam(r.placa, mid, tip, [0.02, 0.018], [0.014, 0.012]);
        if (sketch.lod === 0) {
          pushEllipsoid(r.junta, { center: mid, radii: [0.013, 0.012, 0.013] });
          pushBeam(r.junta, tip, [tip[0] + Math.sin(ang) * 0.024, groundY + 0.004, tip[2] + Math.cos(ang) * 0.024], [0.011, 0.01], [0.002, 0.002]);
        }
      }
      return;
    }

    case 'macaco': {
      // Pé preênsil de macaco de alta fidelidade: arco plantar blindado, 4 dedos em 3 falanges com nós + POLEGAR OPOSITOR!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.078, 0.032, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.032, 0.042] });
      }
      pushFrustum(r.placa, { center: [cx, groundY + 0.032, cz + 0.024], length: 0.052, bottom: [0.098, 0.168], top: [0.08, 0.128] });
      pushBox(r.junta, [cx, groundY + 0.01, cz + 0.022], [0.088, 0.016, 0.155]);
      const count = Math.max(3, Math.min(4, toeCount - 1));
      for (let i = 0; i < count; i += 1) {
        const k = i - (count - 1) / 2;
        const p0: Vec3 = [cx + k * 0.025, groundY + 0.024, cz + 0.09];
        const p1: Vec3 = [cx + k * 0.029, groundY + 0.026, cz + 0.142];
        const p2: Vec3 = [cx + k * 0.03, groundY + 0.016, cz + 0.184];
        const p3: Vec3 = [cx + k * 0.03, groundY + 0.006, cz + 0.212];
        pushBeam(r.acento, p0, p1, [0.022, 0.02], [0.018, 0.017]);
        pushBeam(r.placa, p1, p2, [0.018, 0.017], [0.015, 0.014]);
        pushBeam(r.junta, p2, p3, [0.014, 0.013], [0.009, 0.009]);
        if (sketch.lod === 0) {
          pushEllipsoid(r.junta, { center: p1, radii: [0.012, 0.012, 0.012] });
          pushEllipsoid(r.junta, { center: p2, radii: [0.01, 0.01, 0.01] });
        }
      }
      // Polegar opositor articulado em 3 segmentos apontando para dentro (-X no lado esquerdo)
      const th0: Vec3 = [cx - 0.038, groundY + 0.026, cz + 0.035];
      const th1: Vec3 = [cx - 0.095, groundY + 0.022, cz + 0.072];
      const th2: Vec3 = [cx - 0.122, groundY + 0.01, cz + 0.118];
      if (sketch.lod === 0) pushEllipsoid(r.junta, { center: th0, radii: [0.018, 0.018, 0.018] });
      pushBeam(r.acento, th0, th1, [0.025, 0.022], [0.02, 0.019]);
      if (sketch.lod === 0) pushEllipsoid(r.junta, { center: th1, radii: [0.013, 0.013, 0.013] });
      pushBeam(r.placa, th1, th2, [0.02, 0.018], [0.013, 0.012]);
      return;
    }

    case 'pata_fera': {
      // Pata felina/lupina digitígrada estilo Zoids Liger:
      // - Tornozelo com tambor mecânico + capuz metatarsal blindado
      // - Almofada plantar escura amortecedora + esporão lateral (dewclaw)
      // - 3–4 dedos articulados em 3 partes (falange dorsal blindada -> junta de nó -> bainha -> garra curva em loft)!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.088, 0.036, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.04, 0.036, 0.044] });
      }
      // Arco metatarsal blindado (escudo superior da pata)
      pushFrustum(r.placa, {
        center: [cx, groundY + 0.056, cz + 0.024],
        length: 0.068,
        bottom: [0.145, 0.138],
        top: [0.096, 0.098],
      });
      // Almofada plantar emborrachada escura apoiada em groundY + almofada de calcanhar
      pushEllipsoid(r.junta, { center: [cx, groundY + 0.014, cz + 0.022], radii: [0.068, 0.014, 0.074], exponent: 0.72 });
      pushEllipsoid(r.junta, { center: [cx, groundY + 0.022, cz - 0.044], radii: [0.036, 0.02, 0.034] });
      if (sketch.lod === 0) {
        // Protetores laterais do tornozelo + esporão medial (dewclaw)
        for (const side of [-1, 1]) {
          pushFrustum(r.acento, { center: [cx + side * 0.056, groundY + 0.064, cz + 0.008], length: 0.048, bottom: [0.024, 0.064], top: [0.018, 0.046] });
        }
        pushBeam(r.acento, [cx - 0.046, groundY + 0.062, cz - 0.022], [cx - 0.066, groundY + 0.032, cz - 0.064], [0.018, 0.016], [0.003, 0.003]);
      }
      const n = Math.max(3, Math.min(4, toeCount));
      for (let i = 0; i < n; i += 1) {
        const frac = (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2); // -1 .. +1
        const spreadAng = frac * 0.34;
        const toeLen = (1 - Math.abs(frac) * 0.14) * 0.092;
        const p0: Vec3 = [cx + frac * 0.046, groundY + 0.042, cz + 0.058];
        const pKnuckle: Vec3 = [p0[0] + Math.sin(spreadAng) * (toeLen * 0.52), groundY + 0.038, p0[2] + Math.cos(spreadAng) * (toeLen * 0.52)];
        const pSheath: Vec3 = [p0[0] + Math.sin(spreadAng) * toeLen, groundY + 0.024, p0[2] + Math.cos(spreadAng) * toeLen];
        const clawArc: Vec3 = [pSheath[0] + Math.sin(spreadAng) * (0.028 * clawScale), groundY + 0.026, pSheath[2] + Math.cos(spreadAng) * (0.028 * clawScale)];
        const clawTip: Vec3 = [pSheath[0] + Math.sin(spreadAng) * (0.056 * clawScale), groundY + 0.003, pSheath[2] + Math.cos(spreadAng) * (0.056 * clawScale)];

        // Falange proximal blindada + nó escuro + falange distal + almofada digital + garra curva!
        pushBeam(r.placa, p0, pKnuckle, [0.034, 0.034], [0.028, 0.03]);
        if (hi) pushEllipsoid(r.junta, { center: pKnuckle, radii: [0.018, 0.018, 0.018] });
        pushBeam(r.placa, pKnuckle, pSheath, [0.028, 0.028], [0.022, 0.024]);
        if (sketch.lod === 0) {
          // Almofada emborrachada sob cada dedo tocando groundY
          pushEllipsoid(r.junta, { center: [pSheath[0], groundY + 0.01, pSheath[2] - 0.008], radii: [0.018, 0.01, 0.022] });
          // Garra curva esculpida emergindo da bainha blindada
          pushCurvedLoft(r.acento, {
            points: [pSheath, clawArc, clawTip],
            radii: [
              [0.011, 0.014],
              [0.008, 0.011],
              [0.002, 0.002],
            ],
            subdivisions: 2,
            segments: 8,
            exponent: 0.65,
          });
        } else {
          pushBeam(r.acento, pSheath, clawTip, [0.018, 0.02], [0.003, 0.003]);
        }
      }
      return;
    }

    case 'casco': {
      // Casco equino/centauro blindado com boleto articulado, banda coronária dupla e ferradura metálica!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.082, 0.036, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.036, 0.038] });
      }
      pushBeam(r.placa, [cx, ankleY, cz], [cx, groundY + 0.068, cz + 0.026], [0.068, 0.068], [0.078, 0.084]);
      pushCylinder(r.junta, { center: [cx, groundY + 0.036, cz + 0.034], length: 0.072, radiusBottom: 0.064, radiusTop: 0.048, sides: sides(sketch, 14) });
      pushBand(r.acento, [cx, groundY + 0.068, cz + 0.032], 0.056, 0.02);
      if (sketch.lod === 0) {
        // Ferradura blindada inferior + esporão traseiro de boleto
        pushBand(r.placa, [cx, groundY + 0.01, cz + 0.034], 0.066, 0.016);
        pushBeam(r.acento, [cx, ankleY - 0.008, cz - 0.028], [cx, groundY + 0.042, cz - 0.042], [0.026, 0.022], [0.012, 0.012]);
      }
      return;
    }

    case 'garra': {
      // Garra de velociraptor / mecha com 2 dedos articulados de apoio + foice interna erguida em loft curvo!
      if (sketch.lod === 0) {
        pushJointDrum(sketch, [cx, ankleY, cz], 0.084, 0.034, 'x');
      } else {
        pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.034, 0.042] });
      }
      pushFrustum(r.placa, { center: [cx, groundY + 0.042, cz + 0.015], length: 0.072, bottom: [0.098, 0.118], top: [0.076, 0.092] });
      for (const side of [-1, 1]) {
        const p1: Vec3 = [cx + side * 0.038, groundY + 0.026, cz + 0.112];
        const p2: Vec3 = [cx + side * 0.048, groundY + 0.014, cz + 0.168];
        const tip: Vec3 = [cx + side * 0.052, groundY + 0.003, cz + 0.218 * clawScale];
        pushBeam(r.placa, [cx + side * 0.028, groundY + 0.03, cz + 0.052], p1, [0.03, 0.028], [0.024, 0.022]);
        if (sketch.lod === 0) pushEllipsoid(r.junta, { center: p1, radii: [0.015, 0.015, 0.015] });
        pushBeam(r.placa, p1, p2, [0.024, 0.022], [0.016, 0.015]);
        pushBeam(r.acento, p2, tip, [0.016, 0.015], [0.0025, 0.0025]);
      }
      // Garra em foice de raptor curva!
      if (sketch.lod === 0) {
        pushCurvedLoft(r.emissivo, {
          points: [
            [cx - 0.032, groundY + 0.048, cz + 0.048],
            [cx - 0.046, groundY + 0.098, cz + 0.118],
            [cx - 0.05, groundY + 0.072, cz + 0.162],
            [cx - 0.048, groundY + 0.014, cz + 0.178 * clawScale],
          ],
          radii: [
            [0.013, 0.016],
            [0.011, 0.014],
            [0.008, 0.011],
            [0.002, 0.002],
          ],
          subdivisions: 3,
          segments: 10,
          exponent: 0.6,
        });
      } else {
        pushBeam(r.acento, [cx - 0.03, groundY + 0.048, cz + 0.045], [cx - 0.046, groundY + 0.095, cz + 0.125], [0.024, 0.024], [0.018, 0.018]);
        pushBeam(r.emissivo, [cx - 0.046, groundY + 0.095, cz + 0.125], [cx - 0.048, groundY + 0.018, cz + 0.178 * clawScale], [0.018, 0.018], [0.003, 0.003]);
      }
      return;
    }
  }
}

/**
 * Constrói o módulo locomotor lateral (lado esquerdo; lado direito é espelhado automaticamente).
 * Suporta: bípede com pé animal, ave reverse-joint (galinha), quadrúpede traseira, aranha (4 pernas/lado),
 * centopeia (N pernas/lado), centauro (2 pernas equinas/lado), esteira, rodas, flutuante.
 */
export function buildCustomLeg(
  sketch: PartSketch,
  options: BodyBuildOptions,
  locomotion: Exclude<LegLocomotion, 'padrao'>,
  foot: FootType,
  legCustom: LegCustom,
  segmentCount = 5,
  bodyPlan: string = 'humanoide',
  side: 'esquerda' | 'direita' = 'esquerda',
): void {
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const axisX = 0.004;

  if (locomotion === 'esteira') return buildTreads(sketch, options);
  if (locomotion === 'rodas') return buildWheel(sketch, options);

  // FORMAS FLUTUANTES SEM PERNAS (centro único em x = 0):
  // Robôs com plano flutuante nunca têm pernas — usam saia antigravidade, anéis orbitais,
  // espectro de plasma ou tríade de reatores flutuantes!
  if (
    locomotion === 'flutuante' ||
    locomotion === 'anel_orbital' ||
    locomotion === 'espiral_energia' ||
    locomotion === 'pods_flutuantes'
  ) {
    // Lado direito gera apenas um par simétrico de estabilizadores pélvicos compactos (nunca duplica o núcleo!)
    if (side === 'direita') {
      pushEllipsoid(r.junta, { center: [0, -0.02, 0], radii: [0.062, 0.042, 0.062] });
      pushFrustum(r.acento, {
        center: [0.165, -0.11, -0.04],
        length: 0.14,
        bottom: [0.028, 0.092],
        top: [0.018, 0.062],
      });
      if (hi) {
        pushBox(r.emissivo, [0.182, -0.11, -0.035], [0.012, 0.075, 0.024]);
      }
      addPoint(sketch, 'pe', [0, -0.74, 0], [0, -1, 0]);
      return;
    }

    if (locomotion === 'flutuante') {
      // SAIA ANTIGRAVIDADE (estilo Zeong / Medabots flutuante):
      // cúpula blindada ampla sem pernas, aventais segmentados, núcleo antigravidade emissivo
      // e coroa de 4 propulsores vernier De Laval apontados para baixo!
      pushCylinder(r.junta, { center: [0, -0.02, 0], length: 0.09, radiusBottom: 0.135, radiusTop: 0.115, sides: sides(sketch, 16) });
      // Saia blindada principal em curva aerodinâmica (loft contínuo largo)
      pushCurvedLoft(r.placa, {
        points: [
          [0, 0.01, 0],
          [0, -0.14, -0.01],
          [0, -0.34, -0.02],
          [0, -0.52, -0.015],
        ],
        radii: [
          [0.14, 0.125],
          [0.245, 0.215],
          [0.335, 0.295],
          [0.365, 0.315],
        ],
        subdivisions: sketch.lod === 0 ? 4 : 2,
        segments: sides(sketch, 20),
        exponent: 0.78,
      });
      // Anel interno escuro + núcleo emissor antigravidade central
      pushCylinder(r.junta, { center: [0, -0.51, -0.015], length: 0.065, radiusBottom: 0.31, radiusTop: 0.33, sides: sides(sketch, 18) });
      pushCylinder(r.emissivo, { center: [0, -0.555, -0.015], length: 0.032, radiusBottom: 0.235, radiusTop: 0.265, sides: sides(sketch, 18) });
      pushEllipsoid(r.emissivo, { center: [0, -0.59, -0.015], radii: [0.135, 0.048, 0.135] });

      // 4 aventais blindados (frente, trás, esquerda, direita) + aletas laterais
      pushFrustum(r.acento, { center: [0, -0.31, 0.265], length: 0.34, bottom: [0.17, 0.065], top: [0.115, 0.048] });
      pushFrustum(r.acento, { center: [0, -0.32, -0.285], length: 0.36, bottom: [0.19, 0.072], top: [0.125, 0.052] });
      for (const s of [-1, 1]) {
        pushFrustum(r.acento, { center: [s * 0.31, -0.32, -0.015], length: 0.34, bottom: [0.068, 0.2], top: [0.048, 0.145] });
        if (hi) {
          pushBeam(r.placa, [s * 0.28, -0.22, -0.04], [s * 0.45, -0.44, -0.14], [0.036, 0.125], [0.016, 0.058]);
          pushBox(r.emissivo, [s * 0.352, -0.34, 0.02], [0.016, 0.15, 0.028]);
        }
        if (sketch.lod === 0) {
          pushVentGrille(sketch, [s * 0.255, -0.24, 0.155], [0.062, 0.095, 0.022], 'z', 3);
        }
      }
      // 4 bicos vernier De Laval sob a saia (frente-E, frente-D, trás-E, trás-D)
      const nozzles: readonly Vec3[] = [
        [-0.17, -0.54, 0.12],
        [0.17, -0.54, 0.12],
        [-0.18, -0.54, -0.15],
        [0.18, -0.54, -0.15],
      ];
      for (const n of nozzles) {
        if (sketch.lod === 0) {
          pushThrusterBell(sketch, {
            center: [n[0], n[1] - 0.062, n[2]],
            throatRadius: 0.048,
            exitRadius: 0.078,
            length: 0.125,
            axis: 'y',
            exhaustDir: -1,
            glow: true,
          });
        } else {
          pushCylinder(r.junta, { center: [n[0], n[1] - 0.055, n[2]], length: 0.11, radiusBottom: 0.074, radiusTop: 0.048, sides: sides(sketch, 10) });
          pushCylinder(r.emissivo, { center: [n[0], n[1] - 0.105, n[2]], length: 0.024, radiusBottom: 0.062, radiusTop: 0.052, sides: sides(sketch, 10) });
        }
      }
      addPoint(sketch, 'joelho', [0, -0.34, -0.015], [1, 0, 0], true);
      addPoint(sketch, 'pe', [0, -0.74, -0.015], [0, -1, 0]);
      return;
    }

    if (locomotion === 'anel_orbital') {
      // ANEL ORBITAL / GIROSCÓPIO GRAVITACIONAL:
      // quilha de reator cônica invertida sem pernas + 2 anéis giroscópicos orbitais inclinados
      // com cristais estabilizadores e anel de plasma brilhante!
      pushCylinder(r.junta, { center: [0, -0.02, 0], length: 0.08, radiusBottom: 0.125, radiusTop: 0.11, sides: sides(sketch, 16) });
      // Quilha central cônica invertida (formato cristal / pêndulo antigravidade)
      pushCurvedLoft(r.placa, {
        points: [
          [0, 0.0, 0],
          [0, -0.16, 0],
          [0, -0.36, -0.01],
          [0, -0.58, -0.01],
          [0, -0.72, -0.01],
        ],
        radii: [
          [0.145, 0.13],
          [0.175, 0.155],
          [0.125, 0.115],
          [0.065, 0.06],
          [0.018, 0.018],
        ],
        subdivisions: sketch.lod === 0 ? 4 : 2,
        segments: sides(sketch, 16),
        exponent: 0.72,
      });
      pushBand(r.acento, [0, -0.17, 0], 0.184, 0.036);
      pushBand(r.emissivo, [0, -0.36, -0.01], 0.132, 0.024);
      pushEllipsoid(r.emissivo, { center: [0, -0.71, -0.01], radii: [0.036, 0.045, 0.036] });

      // Constrói 2 anéis orbitais 3D inclinados (anel externo largo + anel interno de energia)
      const buildHaloRing = (
        radius: number,
        tube: number,
        centerY: number,
        tiltX: number,
        tiltZ: number,
        region: typeof r.placa,
        segs: number,
      ): void => {
        const cxT = Math.cos(tiltX);
        const sxT = Math.sin(tiltX);
        const czT = Math.cos(tiltZ);
        const szT = Math.sin(tiltZ);
        const ringPt = (a: number): Vec3 => {
          const lx = Math.cos(a) * radius;
          const lz = Math.sin(a) * radius;
          // Rotaciona no eixo X e depois Z
          const y1 = -lz * sxT;
          const z1 = lz * cxT;
          const x2 = lx * czT - y1 * szT;
          const y2 = lx * szT + y1 * czT;
          return [x2, centerY + y2, z1];
        };
        for (let i = 0; i < segs; i += 1) {
          const p0 = ringPt((i / segs) * Math.PI * 2);
          const p1 = ringPt(((i + 1) / segs) * Math.PI * 2);
          pushBeam(region, p0, p1, [tube, tube], [tube, tube]);
        }
      };

      const ringSegs = sketch.lod === 0 ? 24 : 14;
      // Anel orbital principal blindado + trilha emissiva interna
      buildHaloRing(0.36, 0.034, -0.36, 0.24, 0.12, r.placa, ringSegs);
      buildHaloRing(0.315, 0.018, -0.36, 0.24, 0.12, r.emissivo, ringSegs);
      // Segundo anel contra-inclinado em acento
      buildHaloRing(0.285, 0.024, -0.45, -0.32, -0.18, r.acento, ringSegs);

      // 4 pilones magnéticos finos + emissores nos pontos cardeais do anel principal
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const px = Math.cos(a) * 0.36;
        const pz = Math.sin(a) * 0.36;
        const py = -0.36 - pz * Math.sin(0.24) + px * Math.sin(0.12);
        pushBeam(r.junta, [0, -0.26, 0], [px * 0.88, py, pz * 0.88], [0.02, 0.02], [0.014, 0.014]);
        pushEllipsoid(r.acento, { center: [px, py, pz], radii: [0.044, 0.032, 0.044], exponent: 0.65 });
        if (hi) {
          pushEllipsoid(r.emissivo, { center: [px * 1.06, py, pz * 1.06], radii: [0.02, 0.018, 0.02] });
        }
      }
      addPoint(sketch, 'joelho', [0, -0.36, 0], [1, 0, 0], true);
      addPoint(sketch, 'pe', [0, -0.74, 0], [0, -1, 0]);
      return;
    }

    if (locomotion === 'espiral_energia') {
      // ESPECTRO / CAUDA DE PLASMA FANTASMA (ícone Medabots fantasma/djinn flutuante):
      // manto pélvico afunilado que se dissolve em um vórtice de energia curvo em S + anéis levitantes!
      pushCylinder(r.junta, { center: [0, -0.02, 0], length: 0.08, radiusBottom: 0.125, radiusTop: 0.11, sides: sides(sketch, 16) });
      // Sudário superior blindado
      pushCurvedLoft(r.placa, {
        points: [
          [0, 0.01, 0],
          [0, -0.14, 0.01],
          [0, -0.32, -0.02],
        ],
        radii: [
          [0.145, 0.13],
          [0.215, 0.185],
          [0.165, 0.145],
        ],
        subdivisions: sketch.lod === 0 ? 4 : 2,
        segments: sides(sketch, 16),
        exponent: 0.72,
      });
      // Colarinho de contenção energético
      pushBand(r.acento, [0, -0.31, -0.02], 0.182, 0.038);
      for (const s of [-1, 1]) {
        pushBeam(r.acento, [s * 0.15, -0.08, 0.02], [s * 0.24, -0.34, -0.08], [0.036, 0.078], [0.014, 0.034]);
      }
      // Cauda espectral de plasma em curva S suave afinando até uma ponta brilhante levitante
      pushCurvedLoft(r.emissivo, {
        points: [
          [0, -0.3, -0.02],
          [0, -0.46, -0.08],
          [0, -0.62, -0.02],
          [0, -0.73, 0.09],
          [0, -0.78, 0.19],
        ],
        radii: [
          [0.145, 0.135],
          [0.115, 0.11],
          [0.075, 0.072],
          [0.038, 0.038],
          [0.01, 0.01],
        ],
        subdivisions: sketch.lod === 0 ? 4 : 2,
        segments: sides(sketch, 16),
        exponent: 0.92,
      });
      // Espiral helicoidal de contenção envolvendo o núcleo de plasma!
      if (sketch.lod < 2) {
        pushHelixLoft(r.acento, {
          center: [0, 0, -0.03],
          topY: -0.3,
          bottomY: -0.69,
          radiusTop: 0.19,
          radiusBottom: 0.075,
          tubeRadiusTop: 0.016,
          tubeRadiusBottom: 0.009,
          turns: 2.25,
          stepsPerTurn: sketch.lod === 0 ? 18 : 10,
          segments: sketch.lod === 0 ? 8 : 6,
          exponent: 1,
        });
      }
      // 2 anéis flutuantes de estabilização ao redor da cauda
      pushBand(r.placa, [0, -0.46, -0.08], 0.155, 0.018);
      pushBand(r.emissivo, [0, -0.59, -0.02], 0.118, 0.014);
      addPoint(sketch, 'joelho', [0, -0.44, -0.06], [1, 0, 0], true);
      addPoint(sketch, 'pe', [0, -0.78, 0.08], [0, -1, 0]);
      return;
    }

    // PODS FLUTUANTES (TRÍADE DE REATORES):
    // quilha central aerodinâmica com bico principal + 2 naceles laterais suspensas por asas-pilone
    // com entradas de ar e bicos vernier De Laval brilhantes!
    pushCylinder(r.junta, { center: [0, -0.02, 0], length: 0.08, radiusBottom: 0.13, radiusTop: 0.115, sides: sides(sketch, 16) });
    // Quilha central blindada
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.0, 0],
        [0, -0.18, 0.02],
        [0, -0.38, -0.02],
        [0, -0.55, -0.04],
      ],
      radii: [
        [0.135, 0.125],
        [0.165, 0.185],
        [0.13, 0.155],
        [0.085, 0.095],
      ],
      subdivisions: sketch.lod === 0 ? 3 : 2,
      segments: sides(sketch, 16),
      exponent: 0.72,
    });
    if (sketch.lod === 0) {
      pushThrusterBell(sketch, {
        center: [0, -0.63, -0.04],
        throatRadius: 0.062,
        exitRadius: 0.1,
        length: 0.16,
        axis: 'y',
        exhaustDir: -1,
        glow: true,
      });
    } else {
      pushCylinder(r.junta, { center: [0, -0.62, -0.04], length: 0.14, radiusBottom: 0.095, radiusTop: 0.062, sides: sides(sketch, 12) });
      pushCylinder(r.emissivo, { center: [0, -0.685, -0.04], length: 0.025, radiusBottom: 0.078, radiusTop: 0.064, sides: sides(sketch, 12) });
    }
    // 2 naceles / pods flutuantes laterais ligados por asas-pilone inclinadas
    for (const s of [-1, 1]) {
      pushBeam(r.junta, [s * 0.12, -0.18, 0], [s * 0.34, -0.26, -0.02], [0.055, 0.095], [0.042, 0.075]);
      pushBeam(r.acento, [s * 0.14, -0.15, 0.03], [s * 0.34, -0.22, 0.01], [0.032, 0.058], [0.024, 0.042]);
      // Corpo fuselado do pod lateral
      pushCurvedLoft(r.placa, {
        points: [
          [s * 0.36, -0.1, 0.02],
          [s * 0.36, -0.26, 0.0],
          [s * 0.36, -0.46, -0.02],
        ],
        radii: [
          [0.078, 0.105],
          [0.108, 0.142],
          [0.082, 0.096],
        ],
        subdivisions: sketch.lod === 0 ? 3 : 2,
        segments: sides(sketch, 14),
        exponent: 0.7,
      });
      // Entrada de ar frontal + aleta externa estabilizadora
      pushBox(r.junta, [s * 0.36, -0.2, 0.135], [0.095, 0.09, 0.03]);
      pushBox(r.emissivo, [s * 0.36, -0.2, 0.152], [0.074, 0.032, 0.014]);
      pushBeam(r.acento, [s * 0.45, -0.24, -0.01], [s * 0.56, -0.44, -0.09], [0.024, 0.115], [0.01, 0.048]);
      if (sketch.lod === 0) {
        pushThrusterBell(sketch, {
          center: [s * 0.36, -0.535, -0.02],
          throatRadius: 0.052,
          exitRadius: 0.086,
          length: 0.15,
          axis: 'y',
          exhaustDir: -1,
          glow: true,
        });
      } else {
        pushCylinder(r.junta, { center: [s * 0.36, -0.53, -0.02], length: 0.13, radiusBottom: 0.082, radiusTop: 0.052, sides: sides(sketch, 10) });
        pushCylinder(r.emissivo, { center: [s * 0.36, -0.59, -0.02], length: 0.022, radiusBottom: 0.068, radiusTop: 0.056, sides: sides(sketch, 10) });
      }
    }
    addPoint(sketch, 'joelho', [0, -0.34, -0.02], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, -0.74, -0.02], [0, -1, 0]);
    return;
  }

  const resolvedFoot = (fallback: Exclude<FootType, 'padrao'>): Exclude<FootType, 'padrao'> => (foot === 'padrao' ? fallback : foot);

  if (locomotion === 'bipede') {
    // Perna bípede com pé animal personalizável (galinha, macaco, pata, casco, garra, palmateado, bota)
    const groundY = -0.95;
    pushEllipsoid(r.junta, { center: [axisX, -0.032, 0], radii: [0.048, 0.048, 0.048] });
    pushCylinder(r.placa, { center: [axisX, -0.225, 0.002], length: 0.36, radiusBottom: 0.056, radiusTop: 0.064, sides: sides(sketch, 12) });
    pushEllipsoid(r.junta, { center: [axisX, -0.43, 0], radii: [0.046, 0.046, 0.046] });
    pushEllipsoid(r.acento, { center: [axisX, -0.425, 0.036], radii: [0.042, 0.05, 0.026], exponent: 0.68 });
    pushFrustum(r.placa, { center: [axisX, -0.65, 0.004], length: 0.41, bottom: [0.118, 0.125], top: [0.112, 0.12] });
    pushBand(r.acento, [axisX, -0.84, 0.004], 0.064, 0.024);
    buildAnimalFoot(sketch, resolvedFoot('bota'), axisX, groundY, 0.005, legCustom.dedos, legCustom.tamanhoGarra);
    addPoint(sketch, 'joelho', [axisX, -0.43, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [axisX, groundY, 0.01], [0, -1, 0]);
    return;
  }

  if (locomotion === 'ave_reversa') {
    // Perna de ave / galinha com junta invertida: coxa blindada emplumada, tambores mecânicos,
    // tendão hidráulico traseiro exposto e tarsometatarso com escamas blindadas até o pé!
    const groundY = -0.95;
    const hip: Vec3 = [axisX, -0.02, 0];
    const knee: Vec3 = [axisX + 0.015, -0.32, 0.115];
    const hock: Vec3 = [axisX + 0.012, -0.62, -0.105];
    const ankle: Vec3 = [axisX + 0.01, groundY + 0.082, 0.01];

    pushEllipsoid(r.junta, { center: hip, radii: [0.05, 0.05, 0.05] });
    // Coxa robusta emplumada
    pushBeam(r.placa, hip, knee, [0.125, 0.135], [0.095, 0.1]);
    pushEllipsoid(r.acento, { center: [axisX + 0.01, -0.16, 0.06], radii: [0.072, 0.11, 0.078], exponent: 0.65 });
    if (sketch.lod === 0) {
      // Plumas blindadas sobrepostas abraçando o contorno da coxa + tambor rotativo no joelho e jarrete + tendões hidráulicos!
      for (let i = 0; i < 3; i += 1) {
        const y = -0.075 - i * 0.055;
        pushSculptedFeather(
          i % 2 === 0 ? r.placa : r.acento,
          [axisX + 0.044, y, 0.048 + i * 0.012],
          [axisX + 0.056, y - 0.115, -0.008 + i * 0.014],
          0.048,
          0.016,
          0.016,
          [0.012, 0.004, 0.008],
        );
      }
      pushJointDrum(sketch, knee, 0.115, 0.042, 'x');
      pushJointDrum(sketch, hock, 0.088, 0.036, 'x');
      // Tendão hidráulico traseiro ligando coxa -> jarrete e jarrete -> tornozelo!
      pushHydraulicPiston(sketch, [axisX + 0.012, -0.18, -0.032], [hock[0], hock[1] + 0.04, hock[2] - 0.028], 0.011);
      pushHydraulicPiston(sketch, [hock[0], hock[1] - 0.025, hock[2] - 0.022], [ankle[0], ankle[1] + 0.03, ankle[2] - 0.035], 0.008);
      // Escamas frontais no tarsometatarso
      for (let i = 0; i < 3; i += 1) {
        const t = 0.25 + i * 0.25;
        const sx = hock[0] + (ankle[0] - hock[0]) * t;
        const sy = hock[1] + (ankle[1] - hock[1]) * t;
        const sz = hock[2] + (ankle[2] - hock[2]) * t;
        pushBox(r.placa, [sx, sy, sz + 0.024], [0.038, 0.036, 0.018]);
      }
    } else {
      pushEllipsoid(r.junta, { center: knee, radii: [0.044, 0.044, 0.044] });
      pushEllipsoid(r.junta, { center: hock, radii: [0.036, 0.036, 0.036] });
    }
    // Tibiotarso descendo para trás até a junta invertida (hock)
    pushBeam(r.placa, knee, hock, [0.082, 0.086], [0.056, 0.06]);
    if (hi) pushBeam(r.acento, hock, [hock[0], hock[1] + 0.02, hock[2] - 0.055], [0.024, 0.024], [0.005, 0.005]);
    // Tarsometatarso inclinado para frente até o pé de galinha!
    pushBeam(r.acento, hock, ankle, [0.048, 0.05], [0.04, 0.042]);
    buildAnimalFoot(sketch, resolvedFoot('galinha'), ankle[0], groundY, ankle[2], legCustom.dedos, legCustom.tamanhoGarra);
    addPoint(sketch, 'joelho', hock, [1, 0, 0], true);
    addPoint(sketch, 'pe', [ankle[0], groundY, ankle[2]], [0, -1, 0]);
    return;
  }

  if (locomotion === 'quadrupede') {
    const groundY = -0.72;
    if (bodyPlan === 'quadrupede') {
      // No plano quadrúpede os braços já são as patas dianteiras; aqui desenhamos o par traseiro digitígrado estilo Zoids!
      const hip: Vec3 = [0.02, -0.02, 0];
      const knee: Vec3 = [0.032, -0.26, 0.095];
      const hock: Vec3 = [0.028, -0.47, -0.075];
      const ankle: Vec3 = [0.028, groundY + 0.082, -0.01];

      pushEllipsoid(r.junta, { center: hip, radii: [0.054, 0.054, 0.054] });
      // Carapaça muscular da garupa/coxa traseira Zoids (mais encorpada e aerodinâmica)
      pushEllipsoid(r.placa, { center: [0.036, -0.125, 0.042], radii: [0.068, 0.122, 0.096], exponent: 0.62 });
      pushBeam(r.placa, hip, knee, [0.128, 0.155], [0.098, 0.108]);
      if (sketch.lod === 0) {
        // Placa lateral blindada da coxa Zoids + grade + joelheira + caneleira + pistão interno bem encaixado!
        pushFrustum(r.placa, { center: [0.086, -0.135, 0.042], length: 0.19, bottom: [0.032, 0.115], top: [0.042, 0.145] });
        pushVentGrille(sketch, [0.102, -0.135, 0.042], [0.016, 0.072, 0.07], 'x', 3);
        pushJointDrum(sketch, knee, 0.118, 0.044, 'x');
        pushEllipsoid(r.acento, { center: [knee[0], knee[1] + 0.01, knee[2] + 0.036], radii: [0.042, 0.046, 0.024], exponent: 0.65 });
        pushJointDrum(sketch, hock, 0.092, 0.036, 'x');
        pushHydraulicPiston(sketch, [0.026, -0.15, -0.028], [hock[0], hock[1] + 0.028, hock[2] - 0.014], 0.011);
        pushFrustum(r.placa, { center: [0.03, (hock[1] + ankle[1]) * 0.5, (hock[2] + ankle[2]) * 0.5 + 0.024], length: 0.14, bottom: [0.052, 0.024], top: [0.062, 0.028] });
      } else {
        pushEllipsoid(r.junta, { center: knee, radii: [0.044, 0.044, 0.044] });
        pushEllipsoid(r.junta, { center: hock, radii: [0.036, 0.036, 0.036] });
      }
      pushBeam(r.placa, knee, hock, [0.092, 0.096], [0.068, 0.072]);
      pushBeam(r.acento, hock, ankle, [0.062, 0.066], [0.054, 0.058]);
      buildAnimalFoot(sketch, resolvedFoot('pata_fera'), ankle[0], groundY, ankle[2], legCustom.dedos, legCustom.tamanhoGarra);
      addPoint(sketch, 'joelho', hock, [1, 0, 0], true);
      addPoint(sketch, 'pe', [ankle[0], groundY, ankle[2]], [0, -1, 0]);
      return;
    }

    // Em qualquer outro tronco (ex.: humanoide no editor de peças), constrói base quadrúpede completa:
    // sela blindada + 2 patas por lado (dianteira + traseira = 4 patas no chão)!
    pushCylinder(r.junta, { center: [0.015, 0, -0.02], length: 0.48, radiusBottom: 0.034, radiusTop: 0.034, sides: sides(sketch, 8), axis: 'z' });
    pushFrustum(r.placa, { center: [0.005, 0.02, -0.02], length: 0.44, bottom: [0.1, 0.085], top: [0.09, 0.08], axis: 'z' });
    const quadPairs: readonly { readonly zHip: number; readonly zKnee: number; readonly zHock: number; readonly zFoot: number }[] = [
      { zHip: 0.21, zKnee: 0.19, zHock: 0.22, zFoot: 0.23 },
      { zHip: -0.25, zKnee: -0.16, zHock: -0.32, zFoot: -0.26 },
    ];
    for (const pair of quadPairs) {
      const hip: Vec3 = [0.032, -0.02, pair.zHip];
      const knee: Vec3 = [0.044, -0.26, pair.zKnee];
      const hock: Vec3 = [0.04, -0.47, pair.zHock];
      const ankle: Vec3 = [0.04, groundY + 0.082, pair.zFoot];

      pushEllipsoid(r.junta, { center: hip, radii: [0.048, 0.048, 0.048] });
      pushBeam(r.placa, hip, knee, [0.108, 0.128], [0.084, 0.092]);
      pushEllipsoid(r.junta, { center: knee, radii: [0.04, 0.04, 0.04] });
      pushBeam(r.placa, knee, hock, [0.078, 0.082], [0.058, 0.062]);
      pushEllipsoid(r.junta, { center: hock, radii: [0.034, 0.034, 0.034] });
      pushBeam(r.acento, hock, ankle, [0.054, 0.058], [0.048, 0.052]);
      buildAnimalFoot(sketch, resolvedFoot('pata_fera'), ankle[0], groundY, ankle[2], legCustom.dedos, legCustom.tamanhoGarra);
    }
    addPoint(sketch, 'joelho', [0.044, -0.26, 0.19], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.04, groundY, 0.23], [0, -1, 0]);
    return;
  }

  if (locomotion === 'aranha') {
    // MÓDULO LATERAL ARACNÍDEO: 4 pernas articuladas por lado (= 8 pernas no robô!),
    // saindo do cefalotórax em leque radial com joelhos altos acima do corpo até groundY = -0.56!
    const groundY = -0.56;
    const legSpecs: readonly { readonly zHip: number; readonly spreadX: number; readonly spreadZ: number; readonly kneeH: number }[] = [
      { zHip: 0.14, spreadX: 0.42, spreadZ: 0.48, kneeH: 0.28 },
      { zHip: 0.06, spreadX: 0.56, spreadZ: 0.18, kneeH: 0.32 },
      { zHip: -0.02, spreadX: 0.56, spreadZ: -0.16, kneeH: 0.3 },
      { zHip: -0.1, spreadX: 0.44, spreadZ: -0.46, kneeH: 0.26 },
    ];
    // Conector de quadril garantindo ancoragem sólida em qualquer largura de tronco + barra lateral
    pushCylinder(r.junta, { center: [0.0, -0.01, 0.01], length: 0.06, radiusBottom: 0.036, radiusTop: 0.036, sides: sides(sketch, 8), axis: 'x' });
    pushCylinder(r.junta, { center: [0.02, -0.01, 0.02], length: 0.28, radiusBottom: 0.034, radiusTop: 0.034, sides: sides(sketch, 8), axis: 'z' });

    for (const spec of legSpecs) {
      const p0: Vec3 = [0.02, -0.01, spec.zHip];
      const pKnee: Vec3 = [spec.spreadX * 0.62, spec.kneeH, spec.zHip + spec.spreadZ * 0.52];
      const pMid: Vec3 = [spec.spreadX * 0.92, -0.12, spec.zHip + spec.spreadZ * 0.86];
      const pTip: Vec3 = [spec.spreadX, groundY, spec.zHip + spec.spreadZ];

      pushEllipsoid(r.junta, { center: p0, radii: [0.03, 0.03, 0.03] });
      pushBeam(r.placa, p0, pKnee, [0.056, 0.052], [0.048, 0.044]);
      if (sketch.lod === 0) {
        pushJointDrum(sketch, pKnee, 0.064, 0.03, 'z');
        pushHydraulicPiston(sketch, [p0[0], p0[1] - 0.02, p0[2]], [pKnee[0] - 0.02, pKnee[1] - 0.055, pKnee[2]], 0.009);
        // Carapaça protetora dorsal sobre o fêmur aracnídeo
        const midF: Vec3 = [(p0[0] + pKnee[0]) / 2, (p0[1] + pKnee[1]) / 2 + 0.024, (p0[2] + pKnee[2]) / 2];
        pushEllipsoid(r.acento, { center: midF, radii: [0.036, 0.024, 0.032], exponent: 0.6 });
      } else {
        pushEllipsoid(r.junta, { center: pKnee, radii: [0.032, 0.032, 0.032] });
      }
      if (hi) {
        pushBeam(r.acento, pKnee, [pKnee[0] + 0.02, pKnee[1] + 0.068, pKnee[2]], [0.024, 0.024], [0.004, 0.004]);
      }
      pushBeam(r.placa, pKnee, pMid, [0.048, 0.044], [0.036, 0.034]);
      pushEllipsoid(r.junta, { center: pMid, radii: [0.024, 0.024, 0.024] });
      pushBeam(r.acento, pMid, pTip, [0.034, 0.032], [0.012, 0.012]);
      pushEllipsoid(r.junta, { center: [pTip[0], pTip[1] + 0.01, pTip[2]], radii: [0.018, 0.012, 0.018] });
    }
    addPoint(sketch, 'joelho', [0.34, 0.3, 0.02], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.56, groundY, 0.02], [0, -1, 0]);
    return;
  }

  if (locomotion === 'centopeia') {
    // MÓDULO LATERAL MIRIÁPODE: N pernas por lado distribuídas ao longo dos segmentos da coluna, tocando groundY = -0.42!
    const groundY = -0.42;
    const count = Math.max(3, Math.min(7, segmentCount));
    const step = 0.22;
    const zStart = ((count - 1) * step) / 2;

    for (let i = 0; i < count; i += 1) {
      const z = zStart - i * step;
      const phase = (i % 2 === 0 ? 1 : -1) * 0.035;
      const p0: Vec3 = [0.01, 0, z];
      const pKnee: Vec3 = [0.22, 0.09, z + phase * 0.5];
      const pAnkle: Vec3 = [0.34, -0.18, z + phase];
      const pTip: Vec3 = [0.38, groundY, z + phase];

      if (bodyPlan !== 'centopeia') {
        pushEllipsoid(r.placa, { center: [0.0, 0.025, z], radii: [0.068, 0.044, 0.115], exponent: 0.72 });
      }
      pushEllipsoid(r.junta, { center: p0, radii: [0.028, 0.028, 0.028] });
      pushBeam(r.placa, p0, pKnee, [0.046, 0.042], [0.038, 0.036]);
      pushEllipsoid(r.junta, { center: pKnee, radii: [0.026, 0.026, 0.026] });
      pushBeam(r.acento, pKnee, pAnkle, [0.038, 0.036], [0.028, 0.026]);
      pushBeam(r.junta, pAnkle, pTip, [0.026, 0.026], [0.01, 0.01]);
    }
    addPoint(sketch, 'joelho', [0.22, 0.09, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.38, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'centauro') {
    // MÓDULO LATERAL CENTAURO: 2 pernas equinas por lado (dianteira + traseira = 4 pernas no robô!), tocando groundY = -0.78!
    const groundY = -0.78;
    const pairs: readonly { readonly zHip: number; readonly zKnee: number; readonly zFoot: number; readonly isRear: boolean }[] = [
      { zHip: 0.22, zKnee: 0.25, zFoot: 0.24, isRear: false },
      { zHip: -0.25, zKnee: -0.18, zFoot: -0.26, isRear: true },
    ];
    // Barra longitudinal sob o quadril equino unindo o par de pernas deste lado
    pushCylinder(r.junta, { center: [0.015, 0, -0.015], length: 0.5, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 8), axis: 'z' });

    for (const pair of pairs) {
      const pHip: Vec3 = [0.02, -0.02, pair.zHip];
      const pKnee: Vec3 = [0.032, -0.32, pair.zKnee];
      const pHock: Vec3 = [0.03, -0.52, pair.isRear ? pair.zHip - 0.08 : pair.zKnee - 0.015];
      const pAnkle: Vec3 = [0.03, groundY + 0.082, pair.zFoot];

      pushEllipsoid(r.junta, { center: pHip, radii: [0.048, 0.048, 0.048] });
      pushBeam(r.placa, pHip, pKnee, [0.112, 0.128], [0.084, 0.092]);
      pushEllipsoid(r.junta, { center: pKnee, radii: [0.04, 0.04, 0.04] });
      pushBeam(r.placa, pKnee, pHock, [0.08, 0.084], [0.06, 0.064]);
      pushEllipsoid(r.junta, { center: pHock, radii: [0.034, 0.034, 0.034] });
      pushBeam(r.acento, pHock, pAnkle, [0.056, 0.06], [0.05, 0.054]);
      buildAnimalFoot(sketch, resolvedFoot('casco'), pAnkle[0], groundY, pAnkle[2], legCustom.dedos, legCustom.tamanhoGarra);
    }
    addPoint(sketch, 'joelho', [0.032, -0.32, 0.25], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.03, groundY, 0.24], [0, -1, 0]);
    return;
  }

  if (locomotion === 'foguete') {
    // PERNAS FOGUETE AEROESPACIAIS (VOO): carenagem com entradas de ar ventiladas, tubos de combustível curvos,
    // pistões de vetorização (gimbal), bocal De Laval canelado com 8 aletas, vernier lateral e pluma de plasma!
    const groundY = -0.98;
    const fx = 0.015;
    pushEllipsoid(r.junta, { center: [fx, -0.025, 0], radii: [0.048, 0.048, 0.048] });
    // Carena superior da coxa-turbina
    pushFrustum(r.placa, { center: [fx, -0.15, 0.004], length: 0.24, bottom: [0.135, 0.148], top: [0.105, 0.112] });
    pushBand(r.acento, [fx, -0.25, 0.004], 0.078, 0.026);
    // Fuselagem principal do foguete
    pushCylinder(r.placa, { center: [fx, -0.455, 0], length: 0.4, radiusBottom: 0.092, radiusTop: 0.072, sides: sides(sketch, 18) });
    pushBand(r.acento, [fx, -0.38, 0], 0.088, 0.024);
    pushBand(r.acento, [fx, -0.58, 0], 0.098, 0.028);
    // Tomada de ar frontal com grade + luz de navegação
    if (sketch.lod === 0) {
      pushVentGrille(sketch, [fx, -0.33, 0.086], [0.076, 0.115, 0.032], 'z', 4);
      // Tubos externos de combustível (CurvedLoft) + pistões de vetorização do bocal!
      pushCurvedLoft(r.junta, {
        points: [
          [fx + 0.068, -0.27, 0.035],
          [fx + 0.094, -0.42, 0.04],
          [fx + 0.098, -0.57, 0.03],
          [fx + 0.075, -0.66, 0.015],
        ],
        radii: [
          [0.012, 0.012],
          [0.012, 0.012],
          [0.012, 0.012],
          [0.01, 0.01],
        ],
        subdivisions: 3,
        segments: 10,
        exponent: 1,
      });
      for (const dz of [-0.056, 0.056]) {
        pushHydraulicPiston(sketch, [fx, -0.58, dz * 1.4], [fx, -0.69, dz * 1.2], 0.009);
      }
      // Vernier lateral com bocal De Laval real!
      pushCylinder(r.placa, { center: [fx + 0.104, -0.48, -0.01], length: 0.09, radiusBottom: 0.032, radiusTop: 0.028, sides: 12 });
      pushThrusterBell(sketch, {
        center: [fx + 0.104, -0.56, -0.01],
        length: 0.075,
        throatRadius: 0.018,
        exitRadius: 0.028,
        axis: 'y',
        exhaustDir: -1,
        ribs: 4,
        glow: true,
      });
    } else {
      pushBox(r.junta, [fx, -0.33, 0.082], [0.072, 0.11, 0.036]);
      pushBox(r.emissivo, [fx, -0.33, 0.102], [0.044, 0.068, 0.012]);
      if (hi) {
        pushCylinder(r.junta, { center: [fx + 0.095, -0.52, -0.01], length: 0.12, radiusBottom: 0.028, radiusTop: 0.02, sides: sides(sketch, 8) });
        pushCylinder(r.emissivo, { center: [fx + 0.095, -0.605, -0.01], length: 0.055, radiusBottom: 0.005, radiusTop: 0.022, sides: sides(sketch, 8) });
      }
    }
    // Aletas aerodinâmicas estabilizadoras (externa + traseira) com carenagem e luz de ponta!
    pushBeam(r.acento, [fx + 0.072, -0.34, 0], [fx + 0.21, -0.67, -0.04], [0.024, 0.098], [0.014, 0.044]);
    pushBeam(r.placa, [fx, -0.35, -0.072], [fx, -0.67, -0.205], [0.026, 0.088], [0.014, 0.044]);
    if (sketch.lod === 0) {
      pushEllipsoid(r.emissivo, { center: [fx + 0.21, -0.67, -0.04], radii: [0.012, 0.016, 0.022] });
      // Bocal De Laval principal esculpido com 8 aletas de refrigeração!
      pushThrusterBell(sketch, {
        center: [fx, -0.71, 0],
        length: 0.138,
        throatRadius: 0.058,
        exitRadius: 0.098,
        axis: 'y',
        exhaustDir: -1,
        ribs: 8,
        glow: true,
      });
    } else {
      pushCylinder(r.junta, { center: [fx, -0.71, 0], length: 0.125, radiusBottom: 0.094, radiusTop: 0.058, sides: sides(sketch, 14) });
      pushCylinder(r.emissivo, { center: [fx, -0.76, 0], length: 0.026, radiusBottom: 0.072, radiusTop: 0.052, sides: sides(sketch, 12) });
    }
    // Pluma de plasma / fogo de propulsão em dois estágios (núcleo quente + cone de choque até groundY = -0.98)
    pushCylinder(r.emissivo, { center: [fx, -0.87, 0], length: 0.22, radiusBottom: 0.008, radiusTop: 0.066, sides: sides(sketch, 14) });
    if (hi) {
      pushEllipsoid(r.acento, { center: [fx, -0.81, 0], radii: [0.048, 0.036, 0.048] });
      if (sketch.lod === 0) {
        pushEllipsoid(r.emissivo, { center: [fx, -0.88, 0], radii: [0.032, 0.042, 0.032] });
      }
    }
    addPoint(sketch, 'joelho', [fx, -0.36, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [fx, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'tentaculos') {
    // PERNAS TENTÁCULOS (KRAKEN / POLVO): 4 tentáculos suaves em Catmull-Rom loft contínuo por lado (= 8 tentáculos!),
    // placas quitinosas dorsais sobrepostas e ventosas em anel bioluminescentes!
    const groundY = -0.78;
    pushEllipsoid(r.junta, { center: [0.01, -0.02, 0], radii: [0.075, 0.055, 0.11] });
    pushEllipsoid(r.placa, { center: [0.025, -0.01, 0], radii: [0.095, 0.065, 0.135], exponent: 0.68 });

    const tentacleSpecs: readonly { readonly angle: number; readonly reach: number; readonly curlUp: number; readonly phase: number }[] = [
      { angle: 0.36, reach: 0.44, curlUp: 0.14, phase: 0.4 },
      { angle: 1.05, reach: 0.5, curlUp: 0.11, phase: 1.2 },
      { angle: 1.85, reach: 0.49, curlUp: 0.13, phase: 2.1 },
      { angle: 2.62, reach: 0.44, curlUp: 0.16, phase: 3.0 },
    ];
    const segs = hi ? 6 : 4;
    for (const spec of tentacleSpecs) {
      const dirX = Math.sin(spec.angle);
      const dirZ = Math.cos(spec.angle);
      const pts: Vec3[] = [];
      const radii: [number, number][] = [];
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const rDist = 0.03 + t * spec.reach;
        const sway = Math.sin(t * Math.PI * 1.4 + spec.phase) * 0.055 * t;
        const px = dirX * rDist - dirZ * sway;
        const pz = dirZ * rDist + dirX * sway;
        const dropY =
          t < 0.72
            ? -0.03 + (groundY + 0.052) * Math.sin((t / 0.72) * (Math.PI / 2))
            : groundY + 0.022 + Math.pow((t - 0.72) / 0.28, 1.5) * spec.curlUp;
        pts.push([px, Math.max(groundY + 0.02, dropY), pz]);
        const rad = 0.04 * (1 - t * 0.74);
        radii.push([rad, rad * 0.92]);
      }
      if (sketch.lod === 0) {
        // Corpo orgânico-mecha contínuo suave (zero quinas quebradas!)
        pushCurvedLoft(r.placa, {
          points: pts,
          radii,
          subdivisions: 3,
          segments: 12,
          exponent: 0.92,
        });
        // Placas blindadas dorsais + ventosas aneladas bioluminescentes na face inferior
        for (let i = 1; i < segs; i += 1) {
          const p = pts[i]!;
          const rad = radii[i]![0];
          // Placa dorsal segmentada
          pushEllipsoid(r.junta, { center: [p[0], p[1] + rad * 0.62, p[2]], radii: [rad * 0.85, rad * 0.36, rad * 0.85], exponent: 0.62 });
          // Ventosa com aro externo (acento) + centro luminoso (emissivo)
          pushCylinder(r.acento, {
            center: [p[0], p[1] - rad * 0.78, p[2]],
            length: rad * 0.56,
            radiusBottom: rad * 0.62,
            radiusTop: rad * 0.48,
            sides: 10,
          });
          pushEllipsoid(r.emissivo, { center: [p[0], p[1] - rad * 0.98, p[2]], radii: [rad * 0.36, rad * 0.16, rad * 0.36] });
        }
      } else {
        for (let i = 0; i < segs; i += 1) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const w0 = radii[i]![0] * 1.85;
          const w1 = radii[i + 1]![0] * 1.85;
          pushBeam(i % 2 === 0 ? r.placa : r.junta, a, b, [w0, w0 * 0.92], [w1, w1 * 0.92]);
          if (hi && i > 0 && i < segs) {
            pushEllipsoid(r.acento, { center: [a[0], a[1] - w0 * 0.42, a[2]], radii: [w0 * 0.45, w0 * 0.28, w0 * 0.45] });
          }
        }
      }
      const tip = pts[segs]!;
      pushEllipsoid(r.acento, { center: tip, radii: [0.014, 0.014, 0.014] });
    }
    addPoint(sketch, 'joelho', [0.24, -0.34, 0.1], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.36, groundY, 0.12], [0, -1, 0]);
    return;
  }

  if (locomotion === 'cauda_cobra') {
    // CAUDA DE COBRA / NAGA SERPENTINA (base central única: socket em x = 0!):
    // Loft Catmull-Rom contínuo sinuoso + escamas ventrais douradas + crista dorsal segmentada + chocalho energético!
    const groundY = -0.84;
    if (side === 'direita') {
      pushEllipsoid(r.placa, { center: [0, -0.02, 0], radii: [0.165, 0.09, 0.145], exponent: 0.66 });
      pushBand(r.acento, [0, -0.055, 0], 0.158, 0.032);
      for (const s of [-1, 1]) {
        pushBeam(r.acento, [s * 0.13, 0.01, 0.02], [s * 0.21, -0.17, -0.02], [0.05, 0.09], [0.024, 0.048]);
        if (sketch.lod === 0) {
          pushOpticLens(sketch, [s * 0.14, -0.04, 0.095], 0.016, 0.016, 'z', 1);
        }
      }
      addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
      return;
    }

    // Corpo serpentino contínuo estendido em repouso neutro (-Z) rente ao solo (y ≈ -0.75, tocando groundY = -0.84)
    // para que a cadeia vertebral de 8 ossos (rig.ts) produza ondas laterais em S reais no plano XZ sem atravessar o chão!
    const spine: readonly { readonly p: Vec3; readonly r: number }[] = [
      { p: [0, 0.02, 0], r: 0.132 },
      { p: [0, -0.18, -0.03], r: 0.128 },
      { p: [0, -0.44, -0.09], r: 0.122 },
      { p: [0, -0.66, -0.19], r: 0.112 },
      { p: [0, -0.742, -0.34], r: 0.105 },
      { p: [0, -0.75, -0.5], r: 0.098 },
      { p: [0, -0.756, -0.66], r: 0.09 },
      { p: [0, -0.763, -0.82], r: 0.083 },
      { p: [0, -0.77, -0.98], r: 0.075 },
      { p: [0, -0.778, -1.14], r: 0.066 },
      { p: [0, -0.786, -1.29], r: 0.056 },
      { p: [0, -0.795, -1.43], r: 0.046 },
      { p: [0, -0.77, -1.56], r: 0.036 },
      { p: [0, -0.68, -1.66], r: 0.026 },
      { p: [0, -0.58, -1.72], r: 0.016 },
    ];
    if (sketch.lod === 0) {
      pushCurvedLoft(r.placa, {
        points: spine.map((s) => s.p),
        radii: spine.map((s) => [s.r, s.r * 0.88] as const),
        subdivisions: 3,
        segments: 16,
        exponent: 0.84,
      });
      for (let i = 1; i < spine.length - 1; i += 1) {
        const s = spine[i]!;
        const prev = spine[i - 1]!.p;
        const next = spine[i + 1]!.p;
        // Faixas blindadas sobrepostas e escamas ventrais douradas (zero Z-fighting) + crista dorsal segmentada!
        const segDir: Vec3 = [next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]];
        const segLen = Math.hypot(segDir[0], segDir[1], segDir[2]) || 1;
        const tDir: Vec3 = [segDir[0] / segLen, segDir[1] / segLen, segDir[2] / segLen];
        const ringHalf = s.r * 0.22;
        if (i % 2 === 1) {
          pushCurvedLoft(r.acento, {
            points: [
              [s.p[0] - tDir[0] * ringHalf, s.p[1] - tDir[1] * ringHalf, s.p[2] - tDir[2] * ringHalf],
              [s.p[0] + tDir[0] * ringHalf, s.p[1] + tDir[1] * ringHalf, s.p[2] + tDir[2] * ringHalf],
            ],
            radii: [
              [s.r * 1.07, s.r * 0.95],
              [s.r * 1.07, s.r * 0.95],
            ],
            subdivisions: 1,
            segments: 16,
            exponent: 0.84,
          });
        }
        // Crista dorsal chanfrada sobre cada vértebra
        pushFrustum(i % 2 === 0 ? r.acento : r.junta, {
          center: [s.p[0], s.p[1] + s.r * 0.94, s.p[2]],
          length: s.r * 0.44,
          bottom: [s.r * 0.34, s.r * 0.56],
          top: [s.r * 0.1, s.r * 0.24],
        });
      }
      // Chocalho articulado em 3 segmentos brilhantes na ponta erguida!
      for (let k = 0; k < 3; k += 1) {
        const tip = spine[spine.length - 1]!.p;
        pushEllipsoid(k === 2 ? r.emissivo : r.acento, {
          center: [tip[0], tip[1] + k * 0.028, tip[2] - k * 0.018],
          radii: [0.028 - k * 0.005, 0.022, 0.028 - k * 0.005],
        });
      }
    } else {
      for (let i = 0; i < spine.length - 1; i += 1) {
        const a = spine[i]!;
        const b = spine[i + 1]!;
        pushBeam(r.placa, a.p, b.p, [a.r * 1.9, a.r * 1.72], [b.r * 1.9, b.r * 1.72]);
        pushEllipsoid(r.junta, { center: b.p, radii: [b.r * 0.96, b.r * 0.88, b.r * 0.96] });
        if (hi && i < spine.length - 2) {
          pushEllipsoid(r.acento, {
            center: [a.p[0], a.p[1] - a.r * 0.45, a.p[2]],
            radii: [a.r * 0.72, a.r * 0.44, a.r * 0.72],
          });
        }
      }
      const tip = spine[spine.length - 1]!;
      pushEllipsoid(r.emissivo, { center: tip.p, radii: [0.028, 0.044, 0.028] });
    }
    addPoint(sketch, 'joelho', [0, -0.66, -0.19], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, groundY, -0.66], [0, -1, 0]);
    return;
  }

  if (locomotion === 'sereia') {
    // CAUDA AQUÁTICA / SEREIA / TUBARÃO (loft hidrodinâmico contínuo + barbatanas nervuradas + jatos aquáticos!)
    const groundY = -0.88;
    if (side === 'direita') {
      pushEllipsoid(r.placa, { center: [0, -0.02, 0], radii: [0.16, 0.088, 0.14], exponent: 0.68 });
      for (const s of [-1, 1]) {
        pushBeam(r.acento, [s * 0.13, -0.03, 0], [s * 0.3, -0.22, -0.09], [0.028, 0.095], [0.012, 0.042]);
        pushOpticLens(sketch, [s * 0.145, -0.05, 0.055], 0.018, 0.022, 'z', 1);
      }
      addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
      return;
    }

    const tailPts: readonly { readonly p: Vec3; readonly rx: number; readonly rz: number }[] = [
      { p: [0, 0.02, 0], rx: 0.145, rz: 0.13 },
      { p: [0, -0.18, -0.02], rx: 0.135, rz: 0.125 },
      { p: [0, -0.42, -0.07], rx: 0.118, rz: 0.115 },
      { p: [0, -0.66, -0.17], rx: 0.098, rz: 0.105 },
      { p: [0, -0.79, -0.34], rx: 0.082, rz: 0.088 },
      { p: [0, -0.81, -0.52], rx: 0.064, rz: 0.07 },
      { p: [0, -0.76, -0.68], rx: 0.042, rz: 0.048 },
    ];
    if (sketch.lod === 0) {
      pushCurvedLoft(r.placa, {
        points: tailPts.map((t) => t.p),
        radii: tailPts.map((t) => [t.rx, t.rz] as const),
        subdivisions: 4,
        segments: 16,
        exponent: 0.88,
      });
      for (let i = 1; i < tailPts.length - 1; i += 1) {
        const tp = tailPts[i]!;
        pushBand(i % 2 === 1 ? r.acento : r.junta, tp.p, tp.rx * 1.02, 0.022);
      }
    } else {
      for (let i = 0; i < tailPts.length - 1; i += 1) {
        const a = tailPts[i]!;
        const b = tailPts[i + 1]!;
        pushBeam(r.placa, a.p, b.p, [a.rx * 1.9, a.rz * 1.9], [b.rx * 1.9, b.rz * 1.9]);
        pushEllipsoid(r.junta, { center: b.p, radii: [b.rx * 0.92, b.rz * 0.85, b.rz * 0.92] });
      }
    }
    // Barbatana dorsal de tubarão
    pushBeam(r.acento, [0, -0.36, -0.16], [0, -0.58, -0.32], [0.026, 0.095], [0.01, 0.036]);
    // Dupla nadadeira caudal horizontal larga (fluke esculpida!)
    const flukeRoot: Vec3 = [0, -0.76, -0.66];
    for (const s of [-1, 1]) {
      if (sketch.lod === 0) {
        pushSculptedFeather(r.acento, flukeRoot, [s * 0.4, -0.74, -1.02], 0.115, 0.022, 0.024, [s * 0.04, -0.02, 0.04]);
        pushSculptedFeather(r.placa, [s * 0.06, -0.76, -0.7], [s * 0.28, -0.78, -0.94], 0.088, 0.026, 0.02, [s * 0.02, 0.01, 0.02]);
      } else {
        pushBeam(r.acento, flukeRoot, [s * 0.24, -0.79, -0.86], [0.075, 0.034], [0.095, 0.018]);
        pushBeam(r.placa, [s * 0.24, -0.79, -0.86], [s * 0.38, -0.74, -1.0], [0.085, 0.018], [0.018, 0.01]);
      }
      if (hi) {
        pushBeam(r.emissivo, [s * 0.08, -0.77, -0.72], [s * 0.31, -0.76, -0.94], [0.016, 0.012], [0.008, 0.006]);
      }
    }
    addPoint(sketch, 'joelho', [0, -0.42, -0.07], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, groundY, -0.44], [0, -1, 0]);
    return;
  }

  if (locomotion === 'monoroda') {
    // MONORRODA GIROSCÓPICA (roda gigante detalhada + garras radiais + freio a disco + garfo hidráulico + farol!)
    const groundY = -0.88;
    const wheelY = -0.48;
    const wheelR = 0.4;
    const forkX = 0.145;

    if (side === 'direita') {
      pushEllipsoid(r.junta, { center: [forkX, -0.04, 0], radii: [0.052, 0.052, 0.052] });
      pushBeam(r.placa, [forkX, -0.04, 0], [forkX, wheelY, 0], [0.068, 0.092], [0.054, 0.076]);
      if (sketch.lod === 0) {
        pushHydraulicPiston(sketch, [forkX, -0.08, 0.055], [forkX, wheelY + 0.04, 0.042], 0.013);
        pushOpticLens(sketch, [0, -0.045, 0.185], 0.026, 0.022, 'z', 1);
      }
      pushEllipsoid(r.acento, { center: [forkX + 0.02, wheelY, 0], radii: [0.036, 0.082, 0.082] });
      pushBox(r.placa, [0, -0.05, 0], [0.27, 0.065, 0.36]);
      pushBox(r.acento, [0, -0.03, -0.18], [0.18, 0.055, 0.14]);
      addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
      return;
    }

    pushCylinder(r.junta, { center: [0, wheelY, 0], length: 0.19, radiusBottom: wheelR, radiusTop: wheelR, sides: sides(sketch, 28), axis: 'x' });
    pushCylinder(r.placa, { center: [0, wheelY, 0], length: 0.21, radiusBottom: 0.26, radiusTop: 0.26, sides: sides(sketch, 20), axis: 'x' });
    pushCylinder(r.acento, { center: [0, wheelY, 0], length: 0.23, radiusBottom: 0.15, radiusTop: 0.15, sides: sides(sketch, 16), axis: 'x' });
    pushCylinder(r.emissivo, { center: [0, wheelY, 0], length: 0.255, radiusBottom: 0.078, radiusTop: 0.078, sides: sides(sketch, 14), axis: 'x' });
    if (hi) {
      const lugs = sketch.lod === 0 ? 16 : 12;
      for (let i = 0; i < lugs; i += 1) {
        const a = (i / lugs) * Math.PI * 2;
        pushBox(r.acento, [0, wheelY + Math.sin(a) * (wheelR - 0.008), Math.cos(a) * (wheelR - 0.008)], [0.165, 0.032, 0.032]);
      }
      if (sketch.lod === 0) {
        // Raios mecânicos em estrela no cubo da monorroda + pinça de freio traseira!
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2;
          pushBeam(r.junta, [0, wheelY, 0], [0, wheelY + Math.sin(a) * 0.25, Math.cos(a) * 0.25], [0.22, 0.026], [0.215, 0.022]);
        }
        pushBox(r.acento, [0, wheelY + 0.22, -0.24], [0.22, 0.072, 0.068]);
        pushHydraulicPiston(sketch, [forkX, -0.08, 0.055], [forkX, wheelY + 0.04, 0.042], 0.013);
      }
    }
    pushBox(r.junta, [0, -0.03, 0], [0.3, 0.062, 0.11]);
    pushEllipsoid(r.junta, { center: [forkX, -0.04, 0], radii: [0.052, 0.052, 0.052] });
    pushBeam(r.placa, [forkX, -0.04, 0], [forkX, wheelY, 0], [0.068, 0.092], [0.054, 0.076]);
    pushEllipsoid(r.acento, { center: [forkX + 0.02, wheelY, 0], radii: [0.036, 0.082, 0.082] });
    addPoint(sketch, 'joelho', [forkX, wheelY, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'mola') {
    // PERNAS MOLA / POGO DE SALTO: coxa blindada + amortecedor hidráulico telescópico + MOLA HELICOIDAL CONTÍNUA 3D (pushHelixLoft)!
    const groundY = -0.95;
    pushEllipsoid(r.junta, { center: [axisX, -0.03, 0], radii: [0.048, 0.048, 0.048] });
    pushFrustum(r.placa, { center: [axisX, -0.17, 0], length: 0.25, bottom: [0.128, 0.132], top: [0.112, 0.116] });
    if (sketch.lod === 0) {
      pushVentGrille(sketch, [axisX, -0.16, 0.068], [0.068, 0.08, 0.016], 'z', 3);
    }
    pushCylinder(r.junta, { center: [axisX, -0.31, 0], length: 0.055, radiusBottom: 0.08, radiusTop: 0.068, sides: sides(sketch, 14) });
    // Pistão amortecedor central em dois estágios
    pushCylinder(r.junta, { center: [axisX, -0.46, 0], length: 0.28, radiusBottom: 0.034, radiusTop: 0.036, sides: sides(sketch, 12) });
    pushCylinder(r.acento, { center: [axisX, -0.71, 0], length: 0.34, radiusBottom: 0.022, radiusTop: 0.022, sides: sides(sketch, 12) });
    // Mola helicoidal 3D contínua e lisa (5,5 voltas) ao redor do pistão!
    const coilTop = -0.33;
    const coilBot = -0.84;
    if (sketch.lod < 2) {
      pushHelixLoft(r.acento, {
        center: [axisX, 0, 0],
        topY: coilTop,
        bottomY: coilBot,
        radiusTop: 0.068,
        radiusBottom: 0.068,
        tubeRadiusTop: 0.0135,
        tubeRadiusBottom: 0.0135,
        turns: 5.5,
        stepsPerTurn: sketch.lod === 0 ? 18 : 10,
        segments: sketch.lod === 0 ? 10 : 6,
        exponent: 1,
      });
    } else {
      const turns = 4;
      const stepsPerTurn = 6;
      const totalSteps = turns * stepsPerTurn;
      let prev: Vec3 | null = null;
      for (let i = 0; i <= totalSteps; i += 1) {
        const t = i / totalSteps;
        const a = t * turns * Math.PI * 2;
        const cur: Vec3 = [axisX + Math.cos(a) * 0.066, coilTop + (coilBot - coilTop) * t, Math.sin(a) * 0.066];
        if (prev) pushBeam(r.acento, prev, cur, [0.024, 0.024], [0.024, 0.024]);
        prev = cur;
      }
    }
    // Disco de impacto / almofada de salto apoiada exatamente em groundY = -0.95
    pushCylinder(r.placa, { center: [axisX, groundY + 0.065, 0], length: 0.07, radiusBottom: 0.115, radiusTop: 0.082, sides: sides(sketch, 16) });
    pushCylinder(r.junta, { center: [axisX, groundY + 0.015, 0], length: 0.03, radiusBottom: 0.125, radiusTop: 0.118, sides: sides(sketch, 16) });
    pushBand(r.emissivo, [axisX, groundY + 0.052, 0], 0.112, 0.016);
    addPoint(sketch, 'joelho', [axisX, -0.31, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [axisX, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'hidrojato') {
    // PERNAS AQUÁTICAS HIDROJATO SUBMARINO: carenagem hidrodinâmica + turbina em duto na panturrilha + nadadeiras estabilizadoras + bota palmateada!
    const groundY = -0.96;
    pushEllipsoid(r.junta, { center: [axisX, -0.032, 0], radii: [0.05, 0.05, 0.05] });
    // Coxa hidrodinâmica em gota chanfrada
    pushFrustum(r.placa, { center: [axisX, -0.22, 0.01], length: 0.34, bottom: [0.132, 0.165], top: [0.122, 0.142] });
    pushBeam(r.acento, [axisX + 0.068, -0.14, -0.04], [axisX + 0.125, -0.34, -0.14], [0.022, 0.082], [0.009, 0.034]);
    // Joelho selado com anel de vedação
    if (sketch.lod === 0) {
      pushJointDrum(sketch, [axisX, -0.43, 0.015], 0.13, 0.05, 'x');
    } else {
      pushEllipsoid(r.junta, { center: [axisX, -0.43, 0.015], radii: [0.058, 0.052, 0.058] });
    }
    // Canela + casulo de turbina hidrojato traseira
    pushFrustum(r.placa, { center: [axisX, -0.66, 0.02], length: 0.38, bottom: [0.118, 0.155], top: [0.132, 0.168] });
    // Casulo hidrojato (duto cilíndrico traseiro com entrada de água e bocal emissivo)
    pushCylinder(r.placa, {
      center: [axisX, -0.63, -0.12],
      length: 0.3,
      radiusBottom: 0.068,
      radiusTop: 0.078,
      sides: sides(sketch, 16),
    });
    pushBand(r.acento, [axisX, -0.52, -0.12], 0.081, 0.024);
    pushBand(r.emissivo, [axisX, -0.74, -0.12], 0.07, 0.022);
    pushThrusterBell(sketch, {
      center: [axisX, -0.82, -0.12],
      length: 0.14,
      throatRadius: 0.048,
      exitRadius: 0.086,
      axis: 'y',
      exhaustDir: -1,
      ribs: 6,
      glow: true,
    });
    if (sketch.lod === 0) {
      pushVentGrille(sketch, [axisX, -0.58, 0.098], [0.076, 0.12, 0.016], 'z', 4);
      // Nadadeira hidrodinâmica lateral esculpida
      pushSculptedFeather(r.acento, [axisX + 0.065, -0.58, -0.02], [axisX + 0.24, -0.78, -0.22], 0.075, 0.018, 0.016, [0.02, 0, -0.02]);
    } else {
      pushBeam(r.acento, [axisX + 0.065, -0.58, -0.02], [axisX + 0.22, -0.78, -0.2], [0.018, 0.078], [0.008, 0.032]);
    }
    // Bota-nadadeira aquática selada tocando exatamente groundY = -0.96
    pushFrustum(r.junta, { center: [axisX, groundY + 0.07, 0.02], length: 0.11, bottom: [0.115, 0.145], top: [0.088, 0.112] });
    pushBox(r.placa, [axisX, groundY + 0.026, 0.07], [0.155, 0.044, 0.26]);
    pushFrustum(r.acento, { center: [axisX, groundY + 0.022, 0.22], length: 0.036, bottom: [0.195, 0.11], top: [0.145, 0.075] });
    pushBox(r.junta, [axisX, groundY + 0.007, 0.08], [0.17, 0.014, 0.34]);
    addPoint(sketch, 'joelho', [axisX, -0.43, 0.015], [1, 0, 0], true);
    addPoint(sketch, 'pe', [axisX, groundY, 0.05], [0, -1, 0]);
    return;
  }
}
