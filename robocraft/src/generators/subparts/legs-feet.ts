// Gerador de pés animais (galinha, ave de rapina, palmateado, macaco preênsil, pata de fera, casco, garra)
// e módulos locomotores laterais (ave reverse-joint, quadrúpede, aranha 4 pernas/lado, centopeia N/lado, centauro 2/lado).
// Convenção do lado esquerdo (+X para fora). Todas as patas tocam exatamente o chão (groundY).

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { FootType, LegCustom, LegLocomotion } from '../../model/customization.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from '../parts/body.ts';
import { buildHover, buildTreads, buildWheel } from '../parts/locomotion.ts';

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

  switch (foot) {
    case 'bota': {
      pushFrustum(r.placa, { center: [cx, groundY + 0.046, cz + 0.03], length: 0.092, bottom: [0.145, 0.28], top: [0.112, 0.185] });
      pushEllipsoid(r.acento, { center: [cx, groundY, cz + 0.115], radii: [0.066, 0.052, 0.068], dome: true, exponent: 0.72 });
      pushBox(r.junta, [cx, groundY + 0.007, cz + 0.03], [0.138, 0.014, 0.268]);
      return;
    }

    case 'galinha': {
      // Pé de galinha anisodáctilo: 3 dedos bem separados para frente com unhas curtas + 1 esporão traseiro (hálux)!
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.036, 0.032, 0.038] });
      pushFrustum(r.acento, { center: [cx, groundY + 0.036, cz], length: 0.064, bottom: [0.068, 0.072], top: [0.052, 0.056] });
      const angles = [-0.48, 0, 0.48];
      for (const ang of angles) {
        const len = ang === 0 ? 0.145 : 0.12;
        const p0: Vec3 = [cx, groundY + 0.022, cz + 0.018];
        const mid: Vec3 = [cx + Math.sin(ang) * len * 0.65, groundY + 0.018, cz + Math.cos(ang) * len * 0.65];
        const tip: Vec3 = [cx + Math.sin(ang) * len, groundY + 0.014, cz + Math.cos(ang) * len];
        const claw: Vec3 = [cx + Math.sin(ang) * (len + 0.042 * clawScale), groundY + 0.004, cz + Math.cos(ang) * (len + 0.042 * clawScale)];
        pushBeam(r.acento, p0, mid, [0.028, 0.026], [0.024, 0.022]);
        pushBeam(r.acento, mid, tip, [0.024, 0.022], [0.018, 0.016]);
        pushBeam(r.junta, tip, claw, [0.016, 0.015], [0.003, 0.003]);
      }
      // Dedo traseiro (esporão) apontando em -Z
      const backTip: Vec3 = [cx, groundY + 0.016, cz - 0.115];
      pushBeam(r.acento, [cx, groundY + 0.024, cz - 0.015], backTip, [0.026, 0.024], [0.014, 0.014]);
      pushBeam(r.junta, backTip, [cx, groundY + 0.004, cz - 0.148 * clawScale], [0.014, 0.014], [0.003, 0.003]);
      return;
    }

    case 'ave_rapina': {
      // Garras curvas longas de águia / falcão (3 frontais + 1 traseira curva)
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.04, 0.036, 0.042] });
      pushFrustum(r.placa, { center: [cx, groundY + 0.042, cz], length: 0.068, bottom: [0.082, 0.088], top: [0.06, 0.064] });
      for (const ang of [-0.52, 0, 0.52]) {
        const len = ang === 0 ? 0.15 : 0.125;
        const mid: Vec3 = [cx + Math.sin(ang) * len * 0.72, groundY + 0.034, cz + Math.cos(ang) * len * 0.72];
        const clawTip: Vec3 = [cx + Math.sin(ang) * (len + 0.055 * clawScale), groundY + 0.003, cz + Math.cos(ang) * (len + 0.055 * clawScale)];
        pushBeam(r.acento, [cx, groundY + 0.036, cz + 0.018], mid, [0.032, 0.028], [0.026, 0.024]);
        pushBeam(r.junta, mid, clawTip, [0.024, 0.022], [0.003, 0.003]);
      }
      pushBeam(r.acento, [cx, groundY + 0.036, cz - 0.02], [cx, groundY + 0.024, cz - 0.095], [0.028, 0.026], [0.02, 0.018]);
      pushBeam(r.junta, [cx, groundY + 0.024, cz - 0.095], [cx, groundY + 0.003, cz - 0.145 * clawScale], [0.02, 0.018], [0.003, 0.003]);
      return;
    }

    case 'palmateado': {
      // Pé palmateado com membrana (pato / pinguim / anfíbio)
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.036, 0.032, 0.038] });
      // Membrana triangular achatada apoiada no chão
      pushFrustum(r.acento, { center: [cx, groundY + 0.016, cz + 0.07], length: 0.028, bottom: [0.165, 0.21], top: [0.09, 0.14] });
      for (const ang of [-0.46, 0, 0.46]) {
        const len = 0.165;
        pushBeam(r.placa, [cx, groundY + 0.026, cz], [cx + Math.sin(ang) * len, groundY + 0.014, cz + Math.cos(ang) * len], [0.024, 0.022], [0.014, 0.012]);
      }
      return;
    }

    case 'macaco': {
      // Pé preênsil de macaco: sola alongada + 4 dedos longos frontais + POLEGAR OPOSITOR lateral bem separado!
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.032, 0.042] });
      pushFrustum(r.placa, { center: [cx, groundY + 0.028, cz + 0.024], length: 0.048, bottom: [0.096, 0.165], top: [0.078, 0.125] });
      // 4 dedos longos na frente
      const count = Math.max(3, Math.min(4, toeCount - 1));
      for (let i = 0; i < count; i += 1) {
        const k = i - (count - 1) / 2;
        const p0: Vec3 = [cx + k * 0.024, groundY + 0.022, cz + 0.09];
        const p1: Vec3 = [cx + k * 0.028, groundY + 0.02, cz + 0.155];
        const p2: Vec3 = [cx + k * 0.028, groundY + 0.008, cz + 0.192];
        pushBeam(r.acento, p0, p1, [0.02, 0.02], [0.017, 0.017]);
        pushBeam(r.acento, p1, p2, [0.017, 0.017], [0.012, 0.012]);
      }
      // Polegar opositor do pé apontando para dentro (-X no lado esquerdo) como uma segunda mão!
      const th0: Vec3 = [cx - 0.038, groundY + 0.024, cz + 0.035];
      const th1: Vec3 = [cx - 0.095, groundY + 0.02, cz + 0.072];
      const th2: Vec3 = [cx - 0.118, groundY + 0.01, cz + 0.112];
      pushBeam(r.acento, th0, th1, [0.024, 0.022], [0.02, 0.018]);
      pushBeam(r.acento, th1, th2, [0.02, 0.018], [0.014, 0.014]);
      return;
    }

    case 'pata_fera': {
      // Pata felina/canina digitígrada robusta com almofada escura e 3–4 dedos com garras!
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.04, 0.036, 0.044] });
      pushEllipsoid(r.placa, { center: [cx, groundY + 0.04, cz + 0.028], radii: [0.076, 0.044, 0.088], exponent: 0.72 });
      pushBox(r.junta, [cx, groundY + 0.01, cz + 0.024], [0.11, 0.018, 0.13]);
      const n = Math.max(3, Math.min(4, toeCount));
      for (let i = 0; i < n; i += 1) {
        const k = (i - (n - 1) / 2) * 0.036;
        const toeCenter: Vec3 = [cx + k, groundY + 0.026, cz + 0.105];
        pushEllipsoid(r.placa, { center: toeCenter, radii: [0.02, 0.024, 0.038] });
        pushBeam(r.acento, [cx + k, groundY + 0.026, cz + 0.128], [cx + k, groundY + 0.005, cz + 0.162 + 0.022 * clawScale], [0.016, 0.018], [0.003, 0.003]);
      }
      return;
    }

    case 'casco': {
      // Casco equino/centauro ungulígrado com boleto (fetlock) blindado!
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.036, 0.038] });
      pushBeam(r.placa, [cx, ankleY, cz], [cx, groundY + 0.068, cz + 0.026], [0.066, 0.066], [0.076, 0.082]);
      // Casco escuro cônico apoiado exatamente em groundY
      pushCylinder(r.junta, { center: [cx, groundY + 0.036, cz + 0.034], length: 0.072, radiusBottom: 0.062, radiusTop: 0.048, sides: sides(sketch, 12) });
      pushBand(r.acento, [cx, groundY + 0.068, cz + 0.032], 0.054, 0.018);
      return;
    }

    case 'garra': {
      // Garra de velociraptor / mecha com foice interna erguida!
      pushEllipsoid(r.junta, { center: [cx, ankleY, cz], radii: [0.038, 0.034, 0.042] });
      pushFrustum(r.placa, { center: [cx, groundY + 0.04, cz + 0.015], length: 0.07, bottom: [0.095, 0.115], top: [0.075, 0.09] });
      for (const side of [-1, 1]) {
        pushBeam(r.placa, [cx + side * 0.028, groundY + 0.026, cz + 0.055], [cx + side * 0.046, groundY + 0.012, cz + 0.165], [0.028, 0.026], [0.014, 0.014]);
        pushBeam(r.acento, [cx + side * 0.046, groundY + 0.012, cz + 0.165], [cx + side * 0.05, groundY + 0.003, cz + 0.215 * clawScale], [0.014, 0.014], [0.003, 0.003]);
      }
      // Garra em foice de raptor!
      pushBeam(r.acento, [cx - 0.03, groundY + 0.048, cz + 0.045], [cx - 0.046, groundY + 0.095, cz + 0.125], [0.024, 0.024], [0.018, 0.018]);
      pushBeam(r.emissivo, [cx - 0.046, groundY + 0.095, cz + 0.125], [cx - 0.048, groundY + 0.018, cz + 0.178 * clawScale], [0.018, 0.018], [0.003, 0.003]);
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
  if (locomotion === 'flutuante') return buildHover(sketch, options);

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
    // Perna de ave / galinha com junta invertida (reverse-joint: coxa para frente, tornozelo alto para trás, tarsometatarso inclinado até o chão -0.95)
    const groundY = -0.95;
    const hip: Vec3 = [axisX, -0.02, 0];
    const knee: Vec3 = [axisX + 0.015, -0.32, 0.115];
    const hock: Vec3 = [axisX + 0.012, -0.62, -0.105];
    const ankle: Vec3 = [axisX + 0.01, groundY + 0.082, 0.01];

    pushEllipsoid(r.junta, { center: hip, radii: [0.05, 0.05, 0.05] });
    // Coxa robusta (coxa de galinha blindada!)
    pushBeam(r.placa, hip, knee, [0.125, 0.135], [0.095, 0.1]);
    pushEllipsoid(r.acento, { center: [axisX + 0.01, -0.16, 0.06], radii: [0.072, 0.11, 0.078], exponent: 0.7 });
    pushEllipsoid(r.junta, { center: knee, radii: [0.044, 0.044, 0.044] });
    // Tibiotarso descendo para trás até a junta invertida (hock)
    pushBeam(r.placa, knee, hock, [0.082, 0.086], [0.056, 0.06]);
    pushEllipsoid(r.junta, { center: hock, radii: [0.036, 0.036, 0.036] });
    if (hi) pushBeam(r.acento, hock, [hock[0], hock[1] + 0.02, hock[2] - 0.055], [0.024, 0.024], [0.005, 0.005]);
    // Tarsometatarso fino e longo inclinado para frente até o pé de galinha!
    pushBeam(r.acento, hock, ankle, [0.048, 0.05], [0.04, 0.042]);
    buildAnimalFoot(sketch, resolvedFoot('galinha'), ankle[0], groundY, ankle[2], legCustom.dedos, legCustom.tamanhoGarra);
    addPoint(sketch, 'joelho', hock, [1, 0, 0], true);
    addPoint(sketch, 'pe', [ankle[0], groundY, ankle[2]], [0, -1, 0]);
    return;
  }

  if (locomotion === 'quadrupede') {
    const groundY = -0.72;
    if (bodyPlan === 'quadrupede') {
      // No plano quadrúpede os braços já são as patas dianteiras; aqui desenhamos o par traseiro digitígrado.
      const hip: Vec3 = [0.02, -0.02, 0];
      const knee: Vec3 = [0.032, -0.26, 0.095];
      const hock: Vec3 = [0.028, -0.47, -0.075];
      const ankle: Vec3 = [0.028, groundY + 0.082, -0.01];

      pushEllipsoid(r.junta, { center: hip, radii: [0.052, 0.052, 0.052] });
      pushBeam(r.placa, hip, knee, [0.12, 0.145], [0.09, 0.098]);
      pushEllipsoid(r.junta, { center: knee, radii: [0.042, 0.042, 0.042] });
      pushBeam(r.placa, knee, hock, [0.084, 0.088], [0.06, 0.064]);
      pushEllipsoid(r.junta, { center: hock, radii: [0.036, 0.036, 0.036] });
      pushBeam(r.acento, hock, ankle, [0.058, 0.062], [0.05, 0.054]);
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
      pushEllipsoid(r.junta, { center: pKnee, radii: [0.032, 0.032, 0.032] });
      if (hi) {
        pushBeam(r.acento, pKnee, [pKnee[0] + 0.02, pKnee[1] + 0.065, pKnee[2]], [0.024, 0.024], [0.004, 0.004]);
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
    const railLen = (count - 1) * step + 0.08;

    // Trilho longitudinal blindado conectando todas as N pernas ao quadril (evita pernas flutuando em troncos humanoides!)
    pushCylinder(r.junta, { center: [0.008, 0, 0], length: railLen, radiusBottom: 0.03, radiusTop: 0.03, sides: sides(sketch, 8), axis: 'z' });

    for (let i = 0; i < count; i += 1) {
      const z = zStart - i * step;
      const phase = (i % 2 === 0 ? 1 : -1) * 0.035;
      const p0: Vec3 = [0.01, 0, z];
      const pKnee: Vec3 = [0.22, 0.09, z + phase * 0.5];
      const pAnkle: Vec3 = [0.34, -0.18, z + phase];
      const pTip: Vec3 = [0.38, groundY, z + phase];

      if (bodyPlan !== 'centopeia') {
        pushEllipsoid(r.placa, { center: [0.0, 0.025, z], radii: [0.068, 0.044, 0.082], exponent: 0.72 });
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
    // PERNAS FOGUETE (VOO): propulsores aerodinâmicos gêmeos com aletas estabilizadoras,
    // bocal sinoidal metálico e chama de plasma emissiva flutuando sobre groundY = -0.98!
    const groundY = -0.98;
    const fx = 0.015;
    pushEllipsoid(r.junta, { center: [fx, -0.025, 0], radii: [0.048, 0.048, 0.048] });
    // Carena superior da coxa-turbina
    pushFrustum(r.placa, { center: [fx, -0.15, 0.004], length: 0.24, bottom: [0.135, 0.148], top: [0.105, 0.112] });
    pushBand(r.acento, [fx, -0.25, 0.004], 0.078, 0.026);
    // Fuselagem principal do foguete
    pushCylinder(r.placa, { center: [fx, -0.455, 0], length: 0.4, radiusBottom: 0.092, radiusTop: 0.072, sides: sides(sketch, 14) });
    pushBand(r.acento, [fx, -0.38, 0], 0.088, 0.024);
    pushBand(r.acento, [fx, -0.58, 0], 0.098, 0.028);
    // Tomada de ar frontal + mini vernier lateral
    pushBox(r.junta, [fx, -0.33, 0.082], [0.072, 0.11, 0.036]);
    pushBox(r.emissivo, [fx, -0.33, 0.102], [0.044, 0.068, 0.012]);
    if (hi) {
      pushCylinder(r.junta, { center: [fx + 0.095, -0.52, -0.01], length: 0.12, radiusBottom: 0.028, radiusTop: 0.02, sides: sides(sketch, 8) });
      pushCylinder(r.emissivo, { center: [fx + 0.095, -0.605, -0.01], length: 0.055, radiusBottom: 0.005, radiusTop: 0.022, sides: sides(sketch, 8) });
    }
    // Aletas aerodinâmicas estabilizadoras (externa + traseira)
    pushBeam(r.acento, [fx + 0.072, -0.34, 0], [fx + 0.2, -0.66, -0.04], [0.024, 0.095], [0.014, 0.042]);
    pushBeam(r.placa, [fx, -0.35, -0.072], [fx, -0.66, -0.195], [0.026, 0.085], [0.014, 0.042]);
    // Bocal metálico sino do foguete (pairando ~22cm acima do chão!)
    pushCylinder(r.junta, { center: [fx, -0.71, 0], length: 0.125, radiusBottom: 0.094, radiusTop: 0.058, sides: sides(sketch, 14) });
    pushCylinder(r.emissivo, { center: [fx, -0.76, 0], length: 0.026, radiusBottom: 0.072, radiusTop: 0.052, sides: sides(sketch, 12) });
    // Pluma de plasma / fogo de propulsão afinando até tocar groundY = -0.98
    pushCylinder(r.emissivo, { center: [fx, -0.87, 0], length: 0.22, radiusBottom: 0.008, radiusTop: 0.066, sides: sides(sketch, 12) });
    if (hi) {
      pushEllipsoid(r.acento, { center: [fx, -0.82, 0], radii: [0.048, 0.036, 0.048] });
    }
    addPoint(sketch, 'joelho', [fx, -0.36, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [fx, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'tentaculos') {
    // PERNAS TENTÁCULOS (KRAKEN / POLVO): 4 tentáculos orgânicos articulados por lado (= 8 tentáculos!)
    // com placas dorsais, ventosas emissivas e apoio suave sobre groundY = -0.78.
    const groundY = -0.78;
    // Manto pélvico de ancoragem cobrindo o quadril sem nenhum vão
    pushEllipsoid(r.junta, { center: [0.01, -0.02, 0], radii: [0.075, 0.055, 0.11] });
    pushEllipsoid(r.placa, { center: [0.025, -0.01, 0], radii: [0.095, 0.065, 0.135], exponent: 0.72 });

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
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const rDist = 0.03 + t * spec.reach;
        const sway = Math.sin(t * Math.PI * 1.4 + spec.phase) * 0.055 * t;
        const px = dirX * rDist - dirZ * sway;
        const pz = dirZ * rDist + dirX * sway;
        // Desce em arco suave, apoia no chão entre t=0.65..0.85 e enrola a pontinha para cima!
        const dropY =
          t < 0.72
            ? -0.03 + (groundY + 0.052) * Math.sin((t / 0.72) * (Math.PI / 2))
            : groundY + 0.022 + Math.pow((t - 0.72) / 0.28, 1.5) * spec.curlUp;
        pts.push([px, Math.max(groundY + 0.02, dropY), pz]);
      }
      for (let i = 0; i < segs; i += 1) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const w0 = 0.072 * (1 - t0 * 0.72);
        const w1 = 0.072 * (1 - t1 * 0.72);
        pushBeam(i % 2 === 0 ? r.placa : r.junta, a, b, [w0, w0 * 0.92], [w1, w1 * 0.92]);
        if (hi && i > 0 && i < segs) {
          pushEllipsoid(r.acento, { center: [a[0], a[1] - w0 * 0.42, a[2]], radii: [w0 * 0.45, w0 * 0.28, w0 * 0.45] });
          if (i % 2 === 1) {
            pushEllipsoid(r.emissivo, { center: [a[0], a[1] - w0 * 0.56, a[2]], radii: [w0 * 0.24, w0 * 0.14, w0 * 0.24] });
          }
        }
      }
      const tip = pts[segs]!;
      pushEllipsoid(r.acento, { center: tip, radii: [0.016, 0.016, 0.016] });
    }
    addPoint(sketch, 'joelho', [0.24, -0.34, 0.1], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.36, groundY, 0.12], [0, -1, 0]);
    return;
  }

  if (locomotion === 'cauda_cobra') {
    // CAUDA DE COBRA / NAGA SERPENTINA (base central única: socket em x = 0!)
    // Lado esquerdo desenha a cauda espiral completa apoiada em groundY = -0.84;
    // Lado direito desenha o cinturão pélvico simétrico e as placas laterais de cobra.
    const groundY = -0.84;
    if (side === 'direita') {
      // Cinturão blindado simétrico do quadril da Naga (espelhado sem duplicar a cauda!)
      pushEllipsoid(r.placa, { center: [0, -0.02, 0], radii: [0.165, 0.09, 0.145], exponent: 0.7 });
      pushBand(r.acento, [0, -0.055, 0], 0.158, 0.032);
      for (const s of [-1, 1]) {
        pushBeam(r.acento, [s * 0.13, 0.01, 0.02], [s * 0.21, -0.17, -0.02], [0.05, 0.09], [0.024, 0.048]);
      }
      addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
      return;
    }

    const spine: readonly { readonly p: Vec3; readonly r: number }[] = [
      { p: [0, 0.02, 0], r: 0.135 },
      { p: [0.01, -0.14, -0.02], r: 0.132 },
      { p: [0.04, -0.34, -0.07], r: 0.126 },
      { p: [0.09, -0.56, -0.12], r: 0.118 },
      { p: [0.17, -0.73, -0.12], r: 0.11 },
      { p: [0.27, -0.75, 0.02], r: 0.102 },
      { p: [0.22, -0.755, 0.22], r: 0.094 },
      { p: [0.02, -0.76, 0.31], r: 0.088 },
      { p: [-0.21, -0.765, 0.24], r: 0.082 },
      { p: [-0.32, -0.77, 0.02], r: 0.075 },
      { p: [-0.27, -0.765, -0.22], r: 0.068 },
      { p: [-0.11, -0.71, -0.4], r: 0.058 },
      { p: [0.06, -0.57, -0.49], r: 0.046 },
      { p: [0.15, -0.39, -0.47], r: 0.032 },
      { p: [0.17, -0.26, -0.41], r: 0.014 },
    ];
    for (let i = 0; i < spine.length - 1; i += 1) {
      const a = spine[i]!;
      const b = spine[i + 1]!;
      pushBeam(r.placa, a.p, b.p, [a.r * 1.9, a.r * 1.72], [b.r * 1.9, b.r * 1.72]);
      pushEllipsoid(r.junta, { center: b.p, radii: [b.r * 0.96, b.r * 0.88, b.r * 0.96] });
      if (hi && i < spine.length - 2) {
        // Escamas ventrais douradas / acento sob cada anel da serpente
        pushEllipsoid(r.acento, {
          center: [a.p[0], a.p[1] - a.r * 0.45, a.p[2]],
          radii: [a.r * 0.72, a.r * 0.44, a.r * 0.72],
        });
      }
    }
    // Chocalho / ferrão energético na ponta erguida da cauda de cobra!
    const tip = spine[spine.length - 1]!;
    pushEllipsoid(r.emissivo, { center: tip.p, radii: [0.028, 0.044, 0.028] });
    addPoint(sketch, 'joelho', [0.09, -0.56, -0.12], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0.02, groundY, 0.31], [0, -1, 0]);
    return;
  }

  if (locomotion === 'sereia') {
    // CAUDA AQUÁTICA / SEREIA / TUBARÃO (base central única: socket em x = 0, groundY = -0.88)
    const groundY = -0.88;
    if (side === 'direita') {
      // Barbatanas pélvicas hidrodinâmicas simétricas + tomadas de água laterais
      pushEllipsoid(r.placa, { center: [0, -0.02, 0], radii: [0.16, 0.088, 0.14], exponent: 0.7 });
      for (const s of [-1, 1]) {
        pushBeam(r.acento, [s * 0.13, -0.03, 0], [s * 0.3, -0.22, -0.09], [0.028, 0.095], [0.012, 0.042]);
        pushEllipsoid(r.emissivo, { center: [s * 0.145, -0.05, 0.055], radii: [0.018, 0.024, 0.032] });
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
    for (let i = 0; i < tailPts.length - 1; i += 1) {
      const a = tailPts[i]!;
      const b = tailPts[i + 1]!;
      pushBeam(r.placa, a.p, b.p, [a.rx * 1.9, a.rz * 1.9], [b.rx * 1.9, b.rz * 1.9]);
      pushEllipsoid(r.junta, { center: b.p, radii: [b.rx * 0.92, b.rz * 0.85, b.rz * 0.92] });
      if (hi && i % 2 === 1) {
        pushBand(r.acento, a.p, a.rx * 1.02, 0.022);
      }
    }
    // Barbatana dorsal de tubarão ao longo das costas da cauda
    pushBeam(r.acento, [0, -0.36, -0.16], [0, -0.58, -0.32], [0.026, 0.095], [0.01, 0.036]);
    // Dupla nadadeira caudal horizontal larga (fluke de sereia/golfinho!)
    const flukeRoot: Vec3 = [0, -0.76, -0.66];
    for (const s of [-1, 1]) {
      pushBeam(r.acento, flukeRoot, [s * 0.24, -0.79, -0.86], [0.075, 0.034], [0.095, 0.018]);
      pushBeam(r.placa, [s * 0.24, -0.79, -0.86], [s * 0.38, -0.74, -1.0], [0.085, 0.018], [0.018, 0.01]);
      if (hi) {
        pushBeam(r.emissivo, [s * 0.08, -0.77, -0.72], [s * 0.31, -0.76, -0.94], [0.016, 0.012], [0.008, 0.006]);
      }
    }
    addPoint(sketch, 'joelho', [0, -0.42, -0.07], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, groundY, -0.44], [0, -1, 0]);
    return;
  }

  if (locomotion === 'monoroda') {
    // MONORRODA GIROSCÓPICA (base central única: roda gigante de raio 0.40 centrada em y = -0.48 -> chão exato em -0.88!)
    const groundY = -0.88;
    const wheelY = -0.48;
    const wheelR = 0.4;
    const forkX = 0.145;

    if (side === 'direita') {
      // Lado direito (será espelhado para -X em part.ts!): garfo hidráulico direito + para-lama superior central!
      pushEllipsoid(r.junta, { center: [forkX, -0.04, 0], radii: [0.052, 0.052, 0.052] });
      pushBeam(r.placa, [forkX, -0.04, 0], [forkX, wheelY, 0], [0.068, 0.092], [0.054, 0.076]);
      pushEllipsoid(r.acento, { center: [forkX + 0.02, wheelY, 0], radii: [0.036, 0.082, 0.082] });
      // Para-lama blindado arqueado sobre o topo da roda (centrado em X=0 para permanecer simétrico no espelho)
      pushBox(r.placa, [0, -0.05, 0], [0.27, 0.065, 0.36]);
      pushBox(r.acento, [0, -0.03, -0.18], [0.18, 0.055, 0.14]);
      addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
      return;
    }

    // Lado esquerdo: pneu gigante, garras de tração, aro metálico, núcleo giroscópico emissivo + garfo esquerdo
    pushCylinder(r.junta, { center: [0, wheelY, 0], length: 0.19, radiusBottom: wheelR, radiusTop: wheelR, sides: sides(sketch, 24), axis: 'x' });
    pushCylinder(r.placa, { center: [0, wheelY, 0], length: 0.21, radiusBottom: 0.26, radiusTop: 0.26, sides: sides(sketch, 18), axis: 'x' });
    pushCylinder(r.acento, { center: [0, wheelY, 0], length: 0.23, radiusBottom: 0.15, radiusTop: 0.15, sides: sides(sketch, 14), axis: 'x' });
    pushCylinder(r.emissivo, { center: [0, wheelY, 0], length: 0.255, radiusBottom: 0.078, radiusTop: 0.078, sides: sides(sketch, 12), axis: 'x' });
    // Blocos de tração ao redor do pneu
    if (hi) {
      const lugs = 12;
      for (let i = 0; i < lugs; i += 1) {
        const a = (i / lugs) * Math.PI * 2;
        pushBox(r.acento, [0, wheelY + Math.sin(a) * (wheelR - 0.008), Math.cos(a) * (wheelR - 0.008)], [0.16, 0.032, 0.032]);
      }
    }
    // Garfo hidráulico esquerdo + suporte do quadril
    pushBox(r.junta, [0, -0.03, 0], [0.3, 0.062, 0.11]);
    pushEllipsoid(r.junta, { center: [forkX, -0.04, 0], radii: [0.052, 0.052, 0.052] });
    pushBeam(r.placa, [forkX, -0.04, 0], [forkX, wheelY, 0], [0.068, 0.092], [0.054, 0.076]);
    pushEllipsoid(r.acento, { center: [forkX + 0.02, wheelY, 0], radii: [0.036, 0.082, 0.082] });
    addPoint(sketch, 'joelho', [forkX, wheelY, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [0, groundY, 0], [0, -1, 0]);
    return;
  }

  if (locomotion === 'mola') {
    // PERNAS MOLA / POGO DE SALTO: coxa blindada + pistão telescópico central + mola helicoidal 3D real
    // + disco amortecedor largo apoiado exatamente em groundY = -0.95!
    const groundY = -0.95;
    pushEllipsoid(r.junta, { center: [axisX, -0.03, 0], radii: [0.048, 0.048, 0.048] });
    pushFrustum(r.placa, { center: [axisX, -0.17, 0], length: 0.25, bottom: [0.128, 0.132], top: [0.112, 0.116] });
    pushCylinder(r.junta, { center: [axisX, -0.31, 0], length: 0.055, radiusBottom: 0.078, radiusTop: 0.068, sides: sides(sketch, 12) });
    // Pistão amortecedor central
    pushCylinder(r.junta, { center: [axisX, -0.58, 0], length: 0.56, radiusBottom: 0.026, radiusTop: 0.03, sides: sides(sketch, 10) });
    // Mola helicoidal 3D em espiral contínua (5 voltas) ao redor do pistão!
    const coilTop = -0.33;
    const coilBot = -0.84;
    const turns = 5;
    const stepsPerTurn = hi ? 10 : 6;
    const totalSteps = turns * stepsPerTurn;
    const coilR = 0.066;
    let prev: Vec3 | null = null;
    for (let i = 0; i <= totalSteps; i += 1) {
      const t = i / totalSteps;
      const a = t * turns * Math.PI * 2;
      const cur: Vec3 = [axisX + Math.cos(a) * coilR, coilTop + (coilBot - coilTop) * t, Math.sin(a) * coilR];
      if (prev) {
        pushBeam(r.acento, prev, cur, [0.024, 0.024], [0.024, 0.024]);
      }
      prev = cur;
    }
    // Disco de impacto / almofada de salto apoiada exatamente em groundY = -0.95
    pushCylinder(r.placa, { center: [axisX, groundY + 0.065, 0], length: 0.07, radiusBottom: 0.115, radiusTop: 0.082, sides: sides(sketch, 14) });
    pushCylinder(r.junta, { center: [axisX, groundY + 0.015, 0], length: 0.03, radiusBottom: 0.125, radiusTop: 0.118, sides: sides(sketch, 14) });
    pushBand(r.emissivo, [axisX, groundY + 0.052, 0], 0.112, 0.016);
    addPoint(sketch, 'joelho', [axisX, -0.31, 0], [1, 0, 0], true);
    addPoint(sketch, 'pe', [axisX, groundY, 0], [0, -1, 0]);
    return;
  }
}
