// Peças de corpo: cabeça, tronco, perna e costas (acessório).
// A forma vem do MOTIVO da família (src/model/motifs.ts): coroa, olhos, máscara, peito, pernas e costas.
// Cada subcomponente entra profundamente na malha-mãe (via probeSurface ou sobreposição estrutural >= 8 mm)
// para garantir peças 100% sólidas, zero peças flutuantes e estética fiel a Medabots / Medarot R.

import { normalize, pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, pushPolygon, type MeshBuilder } from '../../core/geometry/mesh.ts';
import {
  pushBoltRow,
  pushCurvedLoft,
  pushHydraulicPiston,
  pushJointDrum,
  pushOpticLens,
  pushSculptedFeather,
  pushThrusterBell,
  pushVentGrille,
} from '../../core/geometry/mecha-details.ts';
import type { DeterministicRng } from '../../core/random/prng.ts';
import type { PartModel } from '../../model/catalog.ts';
import type { Rarity, Vec3 } from '../../model/contract.ts';
import { motif, type MotifTraits } from '../../model/motifs.ts';
import { addPoint, attachCenter, frontZ as surfaceFrontZ, probeSurface, sides, sideX, topY, familyBulk, rarityLevel, type PartSketch } from '../sketch.ts';
import { buildHover, buildMultiLeg, buildTreads, buildWheel } from './locomotion.ts';

export interface BodyBuildOptions {
  readonly model: PartModel;
  readonly rarity: Rarity;
  readonly rng: DeterministicRng;
}

/** Cabeça e tronco variam menos que os membros: um tórax fino demais some na câmera isométrica. */
function softBulk(bulk: number): number {
  return 1 + (bulk - 1) * 0.4;
}

/** Limite lateral da coroa (o envelope da cabeça vai até 0,16 m). */
const CROWN_MAX_X = 0.138;

function clampX(x: number): number {
  return Math.max(-CROWN_MAX_X, Math.min(CROWN_MAX_X, x));
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

interface SkullSpec {
  /** Centro da cabeça em X. A hidra tem duas, lado a lado. */
  readonly cx: number;
  /** Escala da cabeça (1 = cabeça única). */
  readonly scale: number;
  readonly eyeId: string;
  readonly napeId: string;
  /** Lado de fora da cabeça na hidra (-1 ou 1); 0 = cabeça única. */
  readonly outerSide: -1 | 0 | 1;
}

/** Cabeça: origem no pescoço. O crânio vai até ~0,25 m; a coroa pode subir até 0,44 m. */
export function buildHead(sketch: PartSketch, options: BodyBuildOptions): void {
  const m = motif(options.model.familia);
  if (m.cabecas === 2) {
    // Duas cabeças afastadas, com um vão entre elas: precisa ler como "duas" de longe.
    buildSkull(sketch, options, m, { cx: -0.088, scale: 0.55, eyeId: 'olho', napeId: 'nuca', outerSide: -1 });
    buildSkull(sketch, options, m, { cx: 0.088, scale: 0.55, eyeId: 'olho_2', napeId: 'nuca_2', outerSide: 1 });
    // Canga blindada do pescoço ligando as duas cabeças ao encaixe central (zero vão).
    pushCylinder(sketch.regions.junta, { center: [0, 0.036, 0], length: 0.206, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 8), axis: 'x' });
    pushCylinder(sketch.regions.junta, { center: [0, 0.028, 0], length: 0.056, radiusBottom: 0.044, radiusTop: 0.038, sides: sides(sketch, 8) });
    if (sketch.lod === 0) {
      pushBand(sketch.regions.acento, [0, 0.022, 0], 0.048, 0.016);
    }
    return;
  }
  buildSkull(sketch, options, m, { cx: 0, scale: 1, eyeId: 'olho', napeId: 'nuca', outerSide: 0 });
  if (options.model.categoria !== 'nenhuma') {
    attachHeadWeapon(sketch, options, m);
  }
}

function buildSkull(sketch: PartSketch, options: BodyBuildOptions, m: MotifTraits, spec: SkullSpec): void {
  const { model, rng } = options;
  const level = rarityLevel(options.rarity);
  const bulk = softBulk(familyBulk(model.familia, model.peso));
  const { cx, scale } = spec;
  const twin = spec.outerSide !== 0;

  // Pescoço mecânico afundado dentro do crânio e colarinho de proteção.
  const neck = Math.max(0.76, scale);
  pushCylinder(sketch.regions.junta, { center: [cx, 0.035, 0], length: 0.07, radiusBottom: 0.046 * neck, radiusTop: 0.042 * neck, sides: sides(sketch, twin ? 6 : 10) });
  if (!twin && sketch.lod < 2) {
    pushCylinder(sketch.regions.acento, { center: [cx, 0.046, -0.004], length: 0.022, radiusBottom: 0.058, radiusTop: 0.054, sides: sides(sketch, 10) });
  }

  // Famílias animais têm escultura craniana própria da espécie (sem capacete redondo nem discos de fone genéricos).
  if (
    !twin &&
    (model.familia === 'lobo' ||
      model.familia === 'tubarao' ||
      model.familia === 'falcao' ||
      model.familia === 'dragao' ||
      model.familia === 'aranha' ||
      model.familia === 'escorpiao' ||
      model.familia === 'tartaruga')
  ) {
    buildAnimalCatalogSkull(sketch, options, m, spec);
    return;
  }

  // Cabeça esculpida estilo Medabots (orgânico-mecha com personalidade!):
  // Variação do formato de crânio por motivo: redondo (clássico), achatado (predador largo/baixo), alongado (alto/esguio).
  const skullWMult = m.cranio === 'achatado' ? 1.07 : m.cranio === 'alongado' ? 0.92 : 1.0;
  const skullDMult = m.cranio === 'achatado' ? 1.06 : m.cranio === 'alongado' ? 1.08 : 1.0;
  const skullHMult = m.cranio === 'achatado' ? 0.89 : m.cranio === 'alongado' ? 1.09 : 1.0;
  const skullW = Math.min(0.278 * scale, (m.esguio ? 0.232 : 0.264) * bulk * skullWMult * rng.nextRange(0.96, 1.04) * scale, twin ? 2 * (0.146 - Math.abs(cx)) : 1);
  const skullD = Math.min(0.29, (m.esguio ? 0.242 : 0.266) * skullDMult * (twin ? 0.85 : 1));
  const skullBottom = 0.052;
  const baseTop = twin ? 0.222 : m.esguio ? 0.264 : 0.262;
  const skullTop = Math.min(0.288, skullBottom + (baseTop - skullBottom) * skullHMult);
  const domeBase = skullBottom + (skullTop - skullBottom) * (m.cranio === 'achatado' ? 0.44 : 0.5);
  const hSpan = skullTop - skullBottom;

  if (sketch.lod < 2) {
    // Casco craniano orgânico-mecha contínuo (elimina o visual de "caixa/ovo genérico")
    pushCurvedLoft(sketch.regions.placa, {
      points: [
        [cx, skullBottom + 0.004, 0.012 * scale],
        [cx, skullBottom + hSpan * 0.34, 0.006 * scale],
        [cx, domeBase + 0.008, -0.002 * scale],
        [cx, skullBottom + hSpan * 0.82, -0.014 * scale],
        [cx, skullTop, -0.018 * scale],
      ],
      radii: [
        [skullW * 0.31, skullD * 0.34],
        [skullW * 0.46, skullD * 0.47],
        [skullW * 0.5, skullD * 0.5],
        [skullW * 0.42, skullD * 0.44],
        [skullW * 0.14, skullD * 0.16],
      ],
      subdivisions: sketch.lod === 0 ? 3 : 2,
      segments: sketch.lod === 0 ? 18 : 12,
      exponent: m.esguio ? 0.88 : 0.78,
    });
    // Cúpula superior suave fechando a coroa do capacete sem degraus
    pushEllipsoid(sketch.regions.placa, {
      center: [cx, domeBase + 0.006, -0.008 * scale],
      radii: [skullW * 0.49, (skullTop - domeBase) * 0.96, skullD * 0.49],
      dome: true,
      exponent: m.esguio ? 0.88 : 0.78,
    });
  } else {
    pushFrustum(sketch.regions.placa, {
      center: [cx, (skullBottom + domeBase + 0.022) / 2, 0],
      length: domeBase + 0.022 - skullBottom,
      bottom: [skullW * 0.72, skullD * 0.78],
      top: [skullW, skullD],
    });
    pushEllipsoid(sketch.regions.placa, {
      center: [cx, domeBase, -0.004],
      radii: [skullW / 2, skullTop - domeBase, skullD / 2 + 0.004],
      dome: true,
      exponent: m.esguio ? 0.84 : 0.74,
    });
  }

  const visorY = skullBottom + hSpan * 0.52;

  // Arquitetura de capacete Medabots em 3 peças (LOD0):
  // 1) Aba de testa / cowl aerodinâmico avançando sobre os olhos (dá atitude e sombra real!)
  // 2) Placas curvas envolventes de bochecha moldando um rosto expressivo (orgânico + mecha)
  // 3) Crista longitudinal sutil no topo + nuca ventilada
  if (!twin && sketch.lod === 0) {
    // Cabos hidráulicos laterais do pescoço entrando na base do crânio.
    for (const side of [-1, 1]) {
      pushHydraulicPiston(sketch, [cx + side * 0.042, 0.012, -0.012], [cx + side * 0.054, skullBottom + 0.024, -0.008], 0.0065);
    }

    // Faixa facial escura recuada (cavidade óptica do rosto — faz os olhos saltarem com expressão!)
    const recessZ = Math.min(0.175, surfaceFrontZ(sketch, cx, visorY, skullD / 2, ['placa']) - 0.006);
    pushEllipsoid(sketch.regions.junta, {
      center: [cx, visorY - 0.002, recessZ - 0.016],
      radii: [skullW * 0.43, 0.036, 0.034],
      exponent: 0.74,
    });

    // Bochechas aerodinâmicas curvas abraçando o maxilar (estilo Metabee / Rokusho)
    const cheekY = skullBottom + 0.048;
    for (const side of [-1, 1]) {
      const sx = sideX(sketch, side, cheekY + 0.01, 0.012, cx + side * skullW * 0.47, ['placa']);
      const cxCheek = Math.max(-0.144, Math.min(0.144, sx - side * 0.006));
      const fzCheek = Math.min(0.172, surfaceFrontZ(sketch, cx + side * skullW * 0.3, cheekY, skullD / 2, ['placa']) - 0.002);
      // Curva orgânica da têmpora até a ponta do maxilar
      pushCurvedLoft(sketch.regions.placa, {
        points: [
          [cxCheek, visorY + 0.028, -0.025],
          [cxCheek, cheekY + 0.014, 0.032],
          [Math.max(-0.132, Math.min(0.132, cx + side * skullW * 0.3)), cheekY - 0.008, Math.min(0.174, fzCheek + 0.006)],
          [cx + side * skullW * 0.16, skullBottom + 0.014, Math.min(0.178, fzCheek + 0.008)],
        ],
        radii: [
          [0.016, 0.026],
          [0.02, 0.032],
          [0.019, 0.024],
          [0.014, 0.016],
        ],
        subdivisions: 2,
        segments: 8,
        exponent: 0.72,
      });
      // Entrada de ar lateral recuada na bochecha do capacete (omitida quando há casulos laterais de mísseis).
      if (model.categoria !== 'explosivo') {
        const ventX = Math.max(-0.148, Math.min(0.148, cxCheek + side * 0.008));
        pushVentGrille(sketch, [ventX, cheekY + 0.002, 0.02], [0.012, 0.032, 0.04], 'x', 3);
      }
    }

    // Aba de capacete (viseira frontal em V esculpido) projetando-se com atitude sobre o visor + crista central do capacete
    const browY = visorY + 0.034;
    const browZ = Math.min(0.172, surfaceFrontZ(sketch, cx, browY, skullD / 2, ['placa']) - 0.004);
    for (const side of [-1, 1]) {
      pushCurvedLoft(sketch.regions.placa, {
        points: [
          [cx, browY - 0.01, Math.min(0.194, browZ + 0.028)],
          [cx + side * skullW * 0.24, browY + 0.008, Math.min(0.184, browZ + 0.014)],
          [Math.max(-0.144, Math.min(0.144, cx + side * skullW * 0.46)), browY + 0.014, Math.min(0.165, browZ - 0.016)],
        ],
        radii: [
          [0.018, 0.018],
          [0.02, 0.02],
          [0.015, 0.018],
        ],
        subdivisions: 2,
        segments: 8,
        exponent: 0.68,
      });
    }
    // Emblema frontal da testa (visor câmera central estilo Medabot/Gundam) + nervura aerodinâmica na cúpula
    pushFrustum(sketch.regions.acento, {
      center: [cx, browY + 0.018, Math.min(0.192, browZ + 0.014)],
      length: 0.03,
      bottom: [skullW * 0.22, 0.024],
      top: [skullW * 0.12, 0.018],
    });
    pushBox(sketch.regions.emissivo, [cx, browY + 0.018, Math.min(0.204, browZ + 0.026)], [skullW * 0.095, 0.013, 0.008]);

    // Cowl occipital traseiro aerodinâmico + dissipadores de nuca (estritamente dentro de z >= -0.174).
    const backHit = probeSurface(sketch, [cx, skullBottom + 0.088, -0.5], [0, 0, 1], ['placa']);
    const backZ = Math.max(-0.148, (backHit?.[2] ?? -skullD / 2) + 0.008);
    pushEllipsoid(sketch.regions.placa, {
      center: [cx, skullBottom + 0.088, backZ - 0.008],
      radii: [skullW * 0.34, 0.052, 0.024],
      exponent: 0.72,
    });
    for (const side of [-1, 1]) {
      pushBox(sketch.regions.junta, [cx + side * skullW * 0.17, skullBottom + 0.072, Math.max(-0.168, backZ - 0.016)], [0.014, 0.052, 0.016]);
    }
  }

  // Frente real do rosto: detalhes encostam e afundam 6 mm para conexão perfeita.
  const faceAt = (x: number, y: number): number => surfaceFrontZ(sketch, x, y, skullD / 2, ['placa']) - 0.006;
  const frontZ = faceAt(cx, visorY);
  const eyeZ = buildEyes(sketch, m, cx, skullW, visorY, frontZ, scale, faceAt);
  addPoint(sketch, spec.eyeId, [cx, visorY, eyeZ], [0, 0, 1]);

  buildMask(sketch, m, cx, skullW, skullBottom, visorY, faceAt);
  buildCrown(sketch, m, cx, skullW, skullD, skullTop, visorY, frontZ, scale, faceAt);

  if (!twin && m.coroa !== 'chifres_curvos' && model.categoria !== 'explosivo') {
    // Orelhas mecânicas em disco com aro duplo: assinatura dos capacetes Medabots.
    const earR = m.esguio ? 0.036 : 0.045;
    for (const side of [-1, 1]) {
      const hitX = sideX(sketch, side, visorY - 0.01, -0.012, cx + side * skullW / 2, ['placa']);
      const earX = Math.min(Math.abs(hitX - cx) + 0.003, 0.14 - Math.abs(cx));
      // Cilindro base bem afundado na lateral do crânio.
      pushCylinder(sketch.regions.acento, {
        center: [cx + side * (earX - 0.002), visorY - 0.01, -0.012],
        length: 0.03,
        radiusBottom: earR,
        radiusTop: earR * 0.84,
        sides: sides(sketch, 12),
        axis: 'x',
      });
      // Rotor central metálico encaixado no disco da orelha.
      pushCylinder(sketch.regions.junta, {
        center: [cx + side * Math.min(earX + 0.01, 0.148), visorY - 0.01, -0.012],
        length: 0.014,
        radiusBottom: earR * 0.5,
        radiusTop: earR * 0.45,
        sides: sides(sketch, 10),
        axis: 'x',
      });
    }
  }

  // Detalhes de raridade nas laterais do capacete, ancorados com probeSurface.
  const stripeSides = spec.outerSide === 0 ? [-1, 1] : [spec.outerSide];
  for (let i = 0; i < Math.min(level, twin ? 1 : 2); i += 1) {
    for (const side of stripeSides) {
      const y = skullBottom + 0.034 + i * 0.034;
      const at = attachCenter(sketch, [cx + side * 0.4, y, -0.014], [-side, 0, 0], 0.014, [cx + side * (skullW / 2 - 0.002), y, -0.014], 0.72, ['placa']);
      const clampedX = Math.max(-0.152, Math.min(0.152, at[0]));
      pushBox(sketch.regions.acento, [clampedX, at[1], at[2]], [0.014, 0.015, skullD * 0.36]);
    }
  }
  addPoint(sketch, spec.napeId, [cx, visorY, -skullD / 2], [0, 0, -1], true);
}

/**
 * Escultura craniana aprofundada para famílias animais do catálogo (lobo, tubarão, falcão, dragão,
 * aranha, escorpião e tartaruga). Respeita estritamente o envelope de `cabeca` (x: ±0.154, y: 0..0.434,
 * z: -0.174..0.215) e garante conectividade em 1 único componente em todos os LODs (0, 1 e 2).
 */
function buildAnimalCatalogSkull(
  sketch: PartSketch,
  options: BodyBuildOptions,
  _m: MotifTraits,
  spec: SkullSpec,
): void {
  const { model } = options;
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const level = rarityLevel(options.rarity);
  const fam = model.familia;

  // Base craniana soldada ao pescoço (garante 1 único componente conectado em LOD 0, 1 e 2)
  pushCylinder(r.junta, { center: [0, 0.095, -0.01], length: 0.078, radiusBottom: 0.044, radiusTop: 0.058, sides: sides(sketch, 8) });

  // Cabos hidráulicos do pescoço entrando na base do crânio no LOD0
  if (sketch.lod === 0) {
    for (const side of [-1, 1]) {
      pushHydraulicPiston(sketch, [side * 0.038, 0.012, -0.012], [side * 0.048, 0.088, -0.006], 0.0065);
    }
  }

  if (fam === 'lobo') {
    // LOBO: caixa craniana canina inclinada, focinho longo afilado, trufa escura, mandíbula articulada com presas,
    // placas de pelagem lateral da bochecha e orelhas lupinas triangulares altas.
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.146, -0.118],
        [0, 0.154, -0.042],
        [0, 0.148, 0.034],
        [0, 0.136, 0.095],
      ],
      radii: [
        [0.066, 0.056],
        [0.1, 0.08],
        [0.088, 0.07],
        [0.054, 0.042],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 14 : 8,
      exponent: 0.68,
    });
    // Focinho canino afilado (z max ~0.205, dentro do envelope 0.22!)
    pushFrustum(r.placa, { center: [0, 0.126, 0.136], length: 0.132, axis: 'z', bottom: [0.112, 0.064], top: [0.054, 0.038] });
    pushBeam(r.acento, [0, 0.18, 0.042], [0, 0.144, 0.198], [0.038, 0.018], [0.022, 0.014]);
    pushFrustum(r.junta, { center: [0, 0.132, 0.204], length: 0.02, axis: 'z', bottom: [0.044, 0.026], top: [0.034, 0.018] });
    // Mandíbula inferior + presas caninas
    pushFrustum(r.junta, { center: [0, 0.084, 0.116], length: 0.124, axis: 'z', bottom: [0.086, 0.028], top: [0.042, 0.02] });
    pushFrustum(r.placa, { center: [0, 0.072, 0.122], length: 0.108, axis: 'z', bottom: [0.072, 0.018], top: [0.036, 0.014] });
    for (const side of [-1, 1]) {
      pushBeam(r.acento, [side * 0.026, 0.106, 0.172], [side * 0.024, 0.076, 0.178], [0.011, 0.011], [0.002, 0.002]);
      // Olhos lupinos ferozes em fenda sob sobrancelha inclinada em V
      pushBeam(r.placa, [side * 0.016, 0.168, 0.078], [side * 0.088, 0.194, 0.022], [0.024, 0.018], [0.018, 0.016]);
      pushBeam(r.junta, [side * 0.022, 0.156, 0.084], [side * 0.082, 0.174, 0.038], [0.018, 0.016], [0.014, 0.014]);
      pushBeam(r.emissivo, [side * 0.026, 0.156, 0.088], [side * 0.078, 0.172, 0.046], [0.011, 0.011], [0.008, 0.009]);
      // Pelagem lateral da bochecha (wolf cheek ruff)
      pushBeam(r.placa, [side * 0.078, 0.128, 0.026], [side * 0.144, 0.138, -0.056], [0.032, 0.022], [0.006, 0.008]);
      pushBeam(r.acento, [side * 0.074, 0.098, 0.02], [side * 0.138, 0.088, -0.062], [0.028, 0.018], [0.005, 0.007]);
      // Orelhas triangulares altas de lobo com cavidade interna
      pushBeam(r.placa, [side * 0.054, 0.208, -0.026], [side * 0.094, 0.362, -0.068], [0.06, 0.036], [0.005, 0.006]);
      if (hi) {
        pushBeam(r.acento, [side * 0.054, 0.218, -0.014], [side * 0.088, 0.338, -0.054], [0.034, 0.016], [0.003, 0.004]);
      }
    }
    addPoint(sketch, spec.eyeId, [0, 0.164, 0.098], [0, 0, 1]);
    addPoint(sketch, spec.napeId, [0, 0.15, -0.13], [0, 0, -1], true);
    return;
  }

  if (fam === 'tubarao') {
    // TUBARÃO: rostro hidrodinâmico saliente em cunha, mandíbula recuada por baixo com dentes triangulares,
    // 3 fendas branquiais laterais, olhos laterais-frontais sob crista orbital e barbatana dorsal varrida.
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.146, -0.132],
        [0, 0.156, -0.038],
        [0, 0.154, 0.056],
        [0, 0.146, 0.144],
        [0, 0.136, 0.212],
      ],
      radii: [
        [0.07, 0.058],
        [0.108, 0.072],
        [0.098, 0.06],
        [0.064, 0.036],
        [0.014, 0.012],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 16 : 8,
      exponent: 0.72,
    });
    // Boca recuada sob o rostro + mandíbula inferior + dentes triangulares de tubarão
    pushFrustum(r.junta, { center: [0, 0.104, 0.072], length: 0.124, axis: 'z', bottom: [0.144, 0.048], top: [0.092, 0.03] });
    pushFrustum(r.placa, { center: [0, 0.076, 0.066], length: 0.11, axis: 'z', bottom: [0.128, 0.026], top: [0.078, 0.018] });
    if (hi) {
      for (const tx of [-0.044, -0.022, 0, 0.022, 0.044]) {
        const tz = 0.138 - Math.abs(tx) * 0.9;
        pushBeam(r.acento, [tx, 0.118, tz], [tx * 0.94, 0.094, tz + 0.002], [0.012, 0.009], [0.0015, 0.0015]);
        if (Math.abs(tx) < 0.036) {
          pushBeam(r.acento, [tx + 0.011, 0.082, tz - 0.008], [tx + 0.01, 0.102, tz - 0.006], [0.01, 0.008], [0.0015, 0.0015]);
        }
      }
    }
    for (const side of [-1, 1]) {
      // Olhos laterais-frontais ferozes sob crista orbital
      pushBeam(r.placa, [side * 0.062, 0.172, 0.106], [side * 0.106, 0.174, 0.022], [0.02, 0.016], [0.02, 0.016]);
      pushBeam(r.junta, [side * 0.064, 0.154, 0.11], [side * 0.098, 0.164, 0.042], [0.018, 0.016], [0.014, 0.014]);
      pushBeam(r.emissivo, [side * 0.068, 0.154, 0.108], [side * 0.1, 0.164, 0.05], [0.012, 0.011], [0.009, 0.009]);
      // 3 fendas branquiais inclinadas (LOD0/LOD1; omitidas no LOD2 PS1 para manter orçamento <= 2800 tris)
      if (hi) {
        for (let g = 0; g < 3; g += 1) {
          const gz = -0.018 - g * 0.026;
          const gx = side * (0.098 - g * 0.009);
          pushBeam(r.junta, [gx, 0.16, gz + 0.006], [gx - side * 0.005, 0.104, gz - 0.006], [0.014, 0.01], [0.012, 0.008]);
        }
      }
    }
    // Barbatana dorsal de tubarão varrida para trás (z min -0.158 >= -0.18, y max 0.375 <= 0.44)
    pushBeam(r.placa, [0, 0.202, 0.028], [0, 0.304, -0.056], [0.024, 0.108], [0.014, 0.06]);
    pushBeam(r.acento, [0, 0.292, -0.052], [0, 0.372, -0.132], [0.014, 0.056], [0.004, 0.014]);
    if (level >= 1) {
      pushBox(r.junta, [0, 0.212, -0.01], [0.032, 0.022, 0.108]);
    }
    addPoint(sketch, spec.eyeId, [0, 0.158, 0.12], [0, 0, 1]);
    addPoint(sketch, spec.napeId, [0, 0.146, -0.134], [0, 0, -1], true);
    return;
  }

  if (fam === 'falcao') {
    // FALCÃO / ÁGUIA: crânio aerodinâmico estreito, bico adunco profundo com cera, sobrancelha feroz e plumas varridas.
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.156, -0.118],
        [0, 0.162, -0.032],
        [0, 0.154, 0.048],
        [0, 0.144, 0.102],
      ],
      radii: [
        [0.064, 0.06],
        [0.094, 0.082],
        [0.084, 0.07],
        [0.05, 0.046],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 14 : 8,
      exponent: 0.78,
    });
    pushFrustum(r.junta, { center: [0, 0.144, 0.114], length: 0.036, axis: 'z', bottom: [0.07, 0.044], top: [0.054, 0.034] });
    if (hi) {
      pushCurvedLoft(r.acento, {
        points: [
          [0, 0.146, 0.104],
          [0, 0.142, 0.166],
          [0, 0.114, 0.204],
          [0, 0.074, 0.196],
        ],
        radii: [
          [0.034, 0.028],
          [0.024, 0.022],
          [0.013, 0.015],
          [0.0025, 0.003],
        ],
        subdivisions: 3,
        segments: 10,
        exponent: 0.62,
      });
    } else {
      pushBeam(r.acento, [0, 0.146, 0.104], [0, 0.076, 0.198], [0.062, 0.046], [0.006, 0.006]);
    }
    pushBeam(r.junta, [0, 0.108, 0.092], [0, 0.094, 0.168], [0.046, 0.022], [0.006, 0.006]);
    for (const side of [-1, 1]) {
      pushBeam(r.placa, [side * 0.012, 0.168, 0.108], [side * 0.09, 0.194, 0.022], [0.022, 0.018], [0.018, 0.016]);
      pushBeam(r.junta, [side * 0.026, 0.156, 0.096], [side * 0.084, 0.172, 0.036], [0.018, 0.015], [0.014, 0.013]);
      pushBeam(r.emissivo, [side * 0.03, 0.156, 0.1], [side * 0.082, 0.17, 0.044], [0.012, 0.01], [0.008, 0.009]);
      pushBeam(r.acento, [side * 0.082, 0.164, 0.01], [side * 0.132, 0.186, -0.108], [0.024, 0.015], [0.004, 0.007]);
      pushBeam(r.placa, [side * 0.074, 0.126, -0.004], [side * 0.118, 0.136, -0.112], [0.022, 0.014], [0.004, 0.006]);
    }
    pushBeam(r.acento, [0, 0.214, -0.012], [0, 0.326, -0.136], [0.036, 0.024], [0.006, 0.012]);
    addPoint(sketch, spec.eyeId, [0, 0.162, 0.11], [0, 0, 1]);
    addPoint(sketch, spec.napeId, [0, 0.156, -0.122], [0, 0, -1], true);
    return;
  }

  if (fam === 'dragao') {
    // DRAGÃO: crânio reptiliano angular blindado, focinho longo com narinas em crista, mandíbula serrilhada,
    // espinhos de bochecha e grandes chifres dracônicos varridos para trás.
    pushFrustum(r.placa, { center: [0, 0.154, -0.032], length: 0.162, axis: 'z', bottom: [0.194, 0.134], top: [0.216, 0.12] });
    pushFrustum(r.placa, { center: [0, 0.132, 0.114], length: 0.144, axis: 'z', bottom: [0.152, 0.072], top: [0.094, 0.044] });
    pushBeam(r.acento, [0, 0.192, 0.008], [0, 0.162, 0.184], [0.032, 0.022], [0.018, 0.016]);
    pushFrustum(r.junta, { center: [0, 0.086, 0.106], length: 0.136, axis: 'z', bottom: [0.124, 0.032], top: [0.078, 0.02] });
    pushFrustum(r.placa, { center: [0, 0.072, 0.112], length: 0.118, axis: 'z', bottom: [0.104, 0.02], top: [0.068, 0.015] });
    for (const side of [-1, 1]) {
      pushBox(r.acento, [side * 0.03, 0.156, 0.172], [0.018, 0.02, 0.032]);
      pushBeam(r.acento, [side * 0.032, 0.108, 0.162], [side * 0.03, 0.078, 0.168], [0.012, 0.012], [0.002, 0.002]);
      pushBeam(r.acento, [side * 0.022, 0.18, 0.084], [side * 0.102, 0.202, -0.016], [0.024, 0.02], [0.02, 0.018]);
      pushBeam(r.junta, [side * 0.028, 0.162, 0.088], [side * 0.09, 0.178, 0.028], [0.018, 0.016], [0.014, 0.014]);
      pushBeam(r.emissivo, [side * 0.032, 0.162, 0.092], [side * 0.086, 0.176, 0.036], [0.012, 0.011], [0.008, 0.009]);
      // Espinhos laterais de bochecha ancorados + chifres dracônicos varridos para trás
      pushBeam(r.acento, [side * 0.068, 0.124, 0.016], [side * 0.144, 0.116, -0.078], [0.026, 0.02], [0.004, 0.004]);
      pushBeam(r.acento, [side * 0.064, 0.208, -0.02], [side * 0.112, 0.302, -0.086], [0.036, 0.034], [0.022, 0.022]);
      pushBeam(r.acento, [side * 0.112, 0.302, -0.086], [side * 0.132, 0.388, -0.158], [0.022, 0.022], [0.005, 0.005]);
    }
    addPoint(sketch, spec.eyeId, [0, 0.166, 0.098], [0, 0, 1]);
    addPoint(sketch, spec.napeId, [0, 0.154, -0.124], [0, 0, -1], true);
    return;
  }

  if (fam === 'aranha' || fam === 'escorpiao') {
    // ARANHA / ESCORPIÃO: cefalotórax baixo e largo sem discos laterais, 6-8 olhos ópticos agrupados + quelíceras frontais!
    pushEllipsoid(r.placa, { center: [0, 0.136, -0.008], radii: [0.134, 0.078, 0.118], exponent: 0.66 });
    pushFrustum(r.acento, { center: [0, 0.204, -0.012], length: 0.036, bottom: [0.185, 0.145], top: [0.132, 0.104] });
    // Grupo de olhos aracnídeos (2 principais grandes + 4 secundários laterais/superiores)
    const eyeSpec: readonly [number, number, number, number][] = [
      [-0.034, 0.144, 0.104, 0.022],
      [0.034, 0.144, 0.104, 0.022],
      [-0.076, 0.15, 0.084, 0.015],
      [0.076, 0.15, 0.084, 0.015],
      [-0.048, 0.176, 0.086, 0.014],
      [0.048, 0.176, 0.086, 0.014],
    ];
    for (const [ex, ey, ez, er] of eyeSpec) {
      pushEllipsoid(r.junta, { center: [ex, ey, ez - 0.006], radii: [er * 1.15, er * 1.15, er] });
      pushEllipsoid(r.emissivo, { center: [ex, ey, ez + 0.004], radii: [er * 0.85, er * 0.85, er * 0.78] });
    }
    // Quelíceras / pinças bucais articuladas frontais
    for (const side of [-1, 1]) {
      pushBeam(r.junta, [side * 0.044, 0.102, 0.088], [side * 0.056, 0.078, 0.154], [0.028, 0.028], [0.018, 0.018]);
      pushBeam(r.acento, [side * 0.056, 0.078, 0.154], [side * 0.018, 0.058, 0.172], [0.018, 0.016], [0.003, 0.003]);
      if (fam === 'escorpiao') {
        // Antenas-pinças frontais de escorpião acima da testa
        pushBeam(r.acento, [side * 0.068, 0.194, 0.016], [side * 0.118, 0.278, 0.068], [0.024, 0.024], [0.016, 0.016]);
        pushBeam(r.acento, [side * 0.118, 0.278, 0.068], [side * 0.058, 0.336, 0.104], [0.016, 0.016], [0.005, 0.006]);
      }
    }
    addPoint(sketch, spec.eyeId, [0, 0.148, 0.125], [0, 0, 1]);
    addPoint(sketch, spec.napeId, [0, 0.136, -0.126], [0, 0, -1], true);
    return;
  }

  // TARTARUGA: crânio blindado abobadado de tartaruga-mordedora com bico adunco robusto e placa occipital hexagonal.
  pushEllipsoid(r.placa, { center: [0, 0.15, -0.012], radii: [0.124, 0.094, 0.136], exponent: 0.72 });
  pushCylinder(r.acento, { center: [0, 0.236, -0.014], length: 0.044, radiusBottom: 0.104, radiusTop: 0.078, sides: 6 });
  // Bico adunco blindado de tartaruga-mordedora
  pushFrustum(r.placa, { center: [0, 0.126, 0.124], length: 0.098, axis: 'z', bottom: [0.132, 0.068], top: [0.068, 0.042] });
  pushBeam(r.acento, [0, 0.128, 0.142], [0, 0.088, 0.184], [0.058, 0.036], [0.01, 0.012]);
  pushFrustum(r.junta, { center: [0, 0.086, 0.108], length: 0.096, axis: 'z', bottom: [0.108, 0.028], top: [0.054, 0.018] });
  for (const side of [-1, 1]) {
    pushBeam(r.placa, [side * 0.02, 0.172, 0.106], [side * 0.096, 0.186, 0.034], [0.024, 0.02], [0.02, 0.018]);
    pushBeam(r.junta, [side * 0.034, 0.156, 0.108], [side * 0.088, 0.166, 0.052], [0.018, 0.016], [0.014, 0.014]);
    pushBeam(r.emissivo, [side * 0.038, 0.156, 0.112], [side * 0.084, 0.164, 0.058], [0.012, 0.011], [0.009, 0.009]);
    pushBeam(r.junta, [side * 0.07, 0.23, -0.044], [side * 0.088, 0.312, -0.066], [0.018, 0.018], [0.01, 0.01]);
  }
  addPoint(sketch, spec.eyeId, [0, 0.16, 0.124], [0, 0, 1]);
  addPoint(sketch, spec.napeId, [0, 0.15, -0.148], [0, 0, -1], true);
}

/** Olhos com moldura óptica escura (junta) + lente emissiva para contraste nítido. */
function buildEyes(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  visorY: number,
  frontZ: number,
  scale: number,
  faceAt: (x: number, y: number) => number,
): number {
  const glow = sketch.regions.emissivo;
  const dark = sketch.regions.junta;
  const hi = sketch.lod < 2;
  switch (m.olhos) {
    case 'visor': {
      // Visor panorâmico envolvente estilo Medabots (curvo acompanhando o rosto + moldura escura + dupla lente interna)
      const vw = skullW * (m.esguio ? 0.64 : 0.78);
      const vh = m.esguio ? 0.036 : 0.034;
      if (hi) {
        pushEllipsoid(dark, {
          center: [cx, visorY, frontZ - 0.004],
          radii: [vw * 0.56, vh * 0.78, 0.026],
          exponent: 0.66,
        });
      }
      if (sketch.lod === 0) {
        // Visor curvo em 3 pontos acompanhando a curvatura orgânica da cabeça!
        const leftX = cx - vw * 0.46;
        const rightX = cx + vw * 0.46;
        const sideZ = Math.min(frontZ + 0.004, faceAt(rightX, visorY + 0.004) + 0.012);
        pushCurvedLoft(glow, {
          points: [
            [leftX, visorY + 0.005, sideZ],
            [cx, visorY - 0.002, Math.min(0.198, frontZ + 0.016)],
            [rightX, visorY + 0.005, sideZ],
          ],
          radii: [
            [vh * 0.42, 0.01],
            [vh * 0.52, 0.013],
            [vh * 0.42, 0.01],
          ],
          subdivisions: 3,
          segments: 8,
          exponent: 0.68,
        });
        // Ponte nasal central esculpida em V dividindo o visor com personalidade heroica!
        pushFrustum(sketch.regions.placa, {
          center: [cx, visorY + 0.004, Math.min(0.204, frontZ + 0.02)],
          length: vh + 0.014,
          bottom: [0.012, 0.012],
          top: [0.024, 0.016],
        });
      } else {
        pushBox(glow, [cx, visorY, frontZ + 0.011], [vw, vh, 0.014]);
      }
      return frontZ + 0.02;
    }
    case 'fenda': {
      // Visor T de cavaleiro / samurai com expressão incisiva e recorte de bochecha
      const vw = skullW * 0.74;
      if (hi) {
        pushEllipsoid(dark, {
          center: [cx, visorY - 0.006, frontZ - 0.002],
          radii: [vw * 0.54, 0.028, 0.022],
          exponent: 0.65,
        });
        pushBox(dark, [cx, visorY - 0.028, frontZ + 0.004], [0.026, 0.056, 0.018]);
      }
      for (const side of [-1, 1]) {
        const x0 = cx + side * 0.008;
        const x1 = cx + side * vw * 0.48;
        const z0 = Math.min(0.198, frontZ + 0.014);
        const z1 = Math.min(0.192, faceAt(x1, visorY + 0.008) + 0.013);
        pushBeam(glow, [x0, visorY - 0.004, z0], [x1, visorY + 0.008, z1], [0.018, 0.014], [0.012, 0.012]);
      }
      pushBox(glow, [cx, visorY - 0.028, frontZ + 0.01], [0.013, 0.048, 0.013]);
      return frontZ + 0.018;
    }
    case 'olhos_duplos': {
      // Olhos expressivos estilo Metabee / Rokusho: cavidade escura curva + lentes em amêndoa anguladas + pálpebra superior blindada!
      if (hi) {
        pushEllipsoid(dark, {
          center: [cx, visorY - 0.002, frontZ - 0.004],
          radii: [skullW * 0.44, 0.032, 0.028],
          exponent: 0.68,
        });
      }
      for (const side of [-1, 1]) {
        const xIn = cx + side * 0.015;
        const xMid = cx + side * skullW * 0.22;
        const xOut = cx + side * skullW * 0.41;
        const zIn = Math.min(0.198, faceAt(xIn, visorY - 0.006) + 0.013);
        const zMid = Math.min(0.198, faceAt(xMid, visorY + 0.002) + 0.015);
        const zOut = Math.min(0.192, faceAt(xOut, visorY + 0.014) + 0.012);
        if (sketch.lod === 0) {
          // Olho curvo expressivo (mais cheio no meio, afilado com garra no canto externo!)
          pushCurvedLoft(glow, {
            points: [
              [xIn, visorY - 0.007, zIn],
              [xMid, visorY + 0.001, zMid],
              [xOut, visorY + 0.013, zOut],
            ],
            radii: [
              [0.011, 0.013],
              [0.018, 0.015],
              [0.007, 0.009],
            ],
            subdivisions: 2,
            segments: 8,
            exponent: 0.72,
          });
          // Sobrancelha superior expressiva (acento) moldando o olhar determinado
          pushBeam(sketch.regions.acento, [xIn - side * 0.004, visorY + 0.011, zIn + 0.002], [xOut, visorY + 0.026, zOut + 0.001], [0.013, 0.012], [0.009, 0.01]);
        } else {
          pushBeam(
            glow,
            [xIn, visorY - 0.006, zIn - 0.008],
            [xOut, visorY + 0.012, zOut - 0.008],
            [0.032, 0.024],
            [0.016, 0.022],
          );
        }
      }
      if (sketch.lod === 0) {
        // Ponte nasal heroica entre os olhos
        pushFrustum(sketch.regions.placa, {
          center: [cx, visorY - 0.005, Math.min(0.204, frontZ + 0.017)],
          length: 0.036,
          bottom: [0.014, 0.014],
          top: [0.024, 0.018],
        });
      }
      return frontZ + 0.02;
    }
    case 'olhos_compostos': {
      // Grandes olhos expressivos de inseto/besouro (estilo Arcbeetle / Peppercat) com arco superciliar!
      const r = skullW * 0.175;
      for (const side of [-1, 1]) {
        const ex = cx + side * skullW * 0.27;
        const ez = faceAt(ex, visorY);
        pushOpticLens(sketch, [ex, visorY, Math.min(0.188, ez - 0.004)], r * 0.98, 0.028, 'z', 1);
        if (sketch.lod === 0) {
          pushBeam(
            sketch.regions.acento,
            [cx + side * 0.014, visorY + r * 0.65, Math.min(0.196, ez + 0.014)],
            [ex + side * r * 0.85, visorY + r * 1.12, Math.min(0.188, ez + 0.008)],
            [0.014, 0.013],
            [0.01, 0.011],
          );
        }
      }
      return frontZ + 0.022;
    }
    case 'monoolho': {
      // Trilho ciclope escuro envolvente + grande lente óptica central expressiva!
      const r = 0.034 * Math.max(0.8, scale);
      if (hi) {
        pushEllipsoid(dark, {
          center: [cx, visorY, frontZ - 0.002],
          radii: [skullW * 0.42, r * 1.18, 0.024],
          exponent: 0.68,
        });
      }
      pushOpticLens(sketch, [cx, visorY, Math.min(0.19, frontZ - 0.002)], r, 0.028, 'z', 1);
      return frontZ + 0.022;
    }
  }
}

/** Parte inferior do rosto: focinho, bico ou mandíbula, sempre enraizados dentro do crânio. */
function buildMask(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  skullBottom: number,
  visorY: number,
  faceAt: (x: number, y: number) => number,
): void {
  const { regions } = sketch;
  switch (m.mascara) {
    case 'liso': {
      // Máscara facial esculpida estilo Gundam / Medabot: placa nasal em cunha, fendas respiradoras e queixeira de destaque!
      if (sketch.lod === 0 && skullW > 0.16) {
        const plateY = skullBottom + 0.044;
        const pz = faceAt(cx, plateY);
        pushFrustum(regions.placa, {
          center: [cx, plateY + 0.006, Math.min(0.19, pz + 0.01)],
          length: 0.048,
          bottom: [skullW * 0.36, 0.024],
          top: [skullW * 0.48, 0.022],
        });
        // Duas fendas respiradoras horizontais escuras na máscara facial
        for (const dy of [-0.006, 0.008]) {
          pushBox(regions.junta, [cx, plateY + dy, Math.min(0.198, pz + 0.018)], [skullW * 0.24, 0.0055, 0.01]);
        }
        // Queixeira chanfrada em destaque
        const cz = faceAt(cx, skullBottom + 0.02);
        pushFrustum(regions.acento, {
          center: [cx, skullBottom + 0.02, Math.min(0.196, cz + 0.012)],
          length: 0.028,
          bottom: [skullW * 0.2, 0.018],
          top: [skullW * 0.3, 0.022],
        });
      }
      return;
    }
    case 'focinho': {
      // Focinho esculpido de fera (estilo Zoids/Medabot): ponte nasal blindada, mandíbula inferior articulada, narinas e presas!
      const snoutY = skullBottom + 0.044;
      const fz = faceAt(cx, snoutY);
      const snoutLen = 0.074;
      const snoutCenterZ = Math.min(0.174, fz + snoutLen / 2 - 0.012);
      pushFrustum(regions.placa, {
        center: [cx, snoutY + 0.004, snoutCenterZ],
        length: snoutLen,
        axis: 'z',
        bottom: [skullW * 0.56, 0.056],
        top: [skullW * 0.36, 0.038],
      });
      // Mandíbula inferior mecânica escura abaixo do focinho superior
      pushFrustum(regions.junta, {
        center: [cx, snoutY - 0.022, snoutCenterZ - 0.006],
        length: snoutLen * 0.82,
        axis: 'z',
        bottom: [skullW * 0.46, 0.026],
        top: [skullW * 0.3, 0.018],
      });
      if (skullW > 0.14) {
        const noseZ = Math.min(0.208, snoutCenterZ + snoutLen / 2 - 0.004);
        pushBox(regions.junta, [cx, snoutY + 0.014, noseZ], [skullW * 0.22, 0.02, 0.016]);
        if (sketch.lod === 0) {
          // Ponte nasal blindada em destaque + par de presas frontais
          pushFrustum(regions.acento, {
            center: [cx, snoutY + 0.028, snoutCenterZ],
            length: snoutLen * 0.85,
            axis: 'z',
            bottom: [skullW * 0.26, 0.016],
            top: [skullW * 0.16, 0.014],
          });
          for (const side of [-1, 1]) {
            pushBeam(
              regions.acento,
              [cx + side * skullW * 0.14, snoutY - 0.008, Math.min(0.198, noseZ - 0.014)],
              [cx + side * skullW * 0.12, snoutY - 0.032, Math.min(0.202, noseZ - 0.01)],
              [0.011, 0.011],
              [0.002, 0.002],
            );
          }
        }
      }
      return;
    }
    case 'bico': {
      // Bico de ave de rapina com mandíbula superior curva (CurvedLoft no LOD0) e inferior curta.
      const fz = faceAt(cx, visorY - 0.024);
      if (sketch.lod === 0) {
        pushCurvedLoft(regions.acento, {
          points: [
            [cx, visorY - 0.018, fz - 0.014],
            [cx, visorY - 0.032, Math.min(0.188, fz + 0.044)],
            [cx, visorY - 0.072, Math.min(0.205, fz + 0.082)],
          ],
          radii: [
            [skullW * 0.24, 0.024],
            [skullW * 0.15, 0.018],
            [0.003, 0.003],
          ],
          subdivisions: 2,
          segments: 10,
          exponent: 0.65,
        });
      } else {
        pushBeam(regions.acento, [cx, visorY - 0.022, fz - 0.014], [cx, visorY - 0.072, Math.min(0.205, fz + 0.082)], [skullW * 0.48, 0.048], [0.008, 0.008]);
      }
      if (sketch.lod < 2) {
        pushBeam(regions.junta, [cx, visorY - 0.05, fz - 0.01], [cx, visorY - 0.064, Math.min(0.19, fz + 0.052)], [skullW * 0.32, 0.024], [0.006, 0.006]);
      }
      return;
    }
    case 'mandibula': {
      // Mandíbula escura blindada com grade respiradora + placa de queixo + presas curvas.
      const jawY = skullBottom + 0.034;
      const fz = faceAt(cx, jawY);
      pushFrustum(regions.junta, {
        center: [cx, jawY, Math.min(0.195, fz + 0.008)],
        length: 0.054,
        bottom: [skullW * 0.52, 0.028],
        top: [skullW * 0.64, 0.032],
      });
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [cx, jawY + 0.004, Math.min(0.204, fz + 0.02)], [skullW * 0.36, 0.026, 0.012], 'z', 2);
      }
      for (const side of [-1, 1]) {
        const fx = cx + side * skullW * 0.21;
        pushBeam(regions.acento, [fx, jawY + 0.01, fz + 0.01], [cx + side * skullW * 0.17, skullBottom - 0.018, Math.min(0.206, fz + 0.024)], [0.022, 0.018], [0.003, 0.003]);
      }
      return;
    }
  }
}

/** Coroa: traço principal da silhueta da cabeça, sempre enraizada fundo na cúpula. */
function buildCrown(
  sketch: PartSketch,
  m: MotifTraits,
  cx: number,
  skullW: number,
  skullD: number,
  top: number,
  visorY: number,
  frontZ: number,
  scale: number,
  faceAt: (x: number, y: number) => number,
): void {
  const accent = sketch.regions.acento;
  const at = (x: number, y: number, z: number): Vec3 => [clampX(cx + x), Math.min(0.432, y), Math.max(-0.17, Math.min(0.21, z))];
  // Raiz afundada 16 mm no topo real do capacete naquele (x, z).
  const root = (x: number, z: number): Vec3 => {
    const rx = clampX(cx + x);
    return [rx, topY(sketch, rx, z, top, ['placa']) - 0.016, z];
  };

  switch (m.coroa) {
    case 'nenhuma':
      if (scale >= 1) {
        const domeY = topY(sketch, cx, -0.01, top, ['placa']);
        pushFrustum(accent, { center: [cx, domeY + 0.002, -0.01], length: 0.024, bottom: [skullW * 0.72, skullD * 0.72], top: [skullW * 0.48, skullD * 0.52] });
      }
      pushBox(accent, [cx, visorY + 0.028 * scale, faceAt(cx, visorY + 0.028 * scale) + 0.006], [skullW * 0.78, 0.016, 0.018]);
      return;
    case 'antenas':
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.24, -0.018);
        const pMid = at(side * skullW * 0.38, top + 0.048, -0.005);
        const pTip = at(side * skullW * 0.5, top + 0.11, 0.012);
        pushCylinder(sketch.regions.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.016, radiusTop: 0.013, sides: sides(sketch, 6) });
        pushBeam(accent, p0, pMid, [0.02, 0.02], [0.013, 0.013]);
        pushBeam(accent, pMid, pTip, [0.013, 0.013], [0.004, 0.004]);
      }
      return;
    case 'crista': {
      const crestBase = topY(sketch, cx, -0.01, top, ['placa']) - 0.014;
      pushFrustum(accent, { center: [cx, crestBase + 0.032, -0.01], length: 0.064, bottom: [0.034, skullD * 0.78], top: [0.016, skullD * 0.48] });
      return;
    }
    case 'chifre': {
      // Chifre de besouro-rinoceronte (estilo Metabee/Kabuto): base blindada + haste curva suave + ponta bifurcada.
      const p0 = root(0, frontZ - 0.042);
      const p1 = at(0, top + 0.075, frontZ + 0.014);
      const p2 = at(0, top + 0.15, frontZ - 0.006);
      if (sketch.lod === 0) {
        pushCurvedLoft(accent, {
          points: [p0, p1, p2],
          radii: [
            [0.042, 0.035],
            [0.028, 0.024],
            [0.018, 0.016],
          ],
          subdivisions: 3,
          segments: 12,
          exponent: 0.56,
        });
        pushCylinder(sketch.regions.junta, { center: [p0[0], p0[1] + 0.016, p0[2]], length: 0.022, radiusBottom: 0.044, radiusTop: 0.038, sides: 12 });
      } else {
        pushBeam(accent, p0, p1, [0.084, 0.07], [0.056, 0.048]);
        pushBeam(accent, p1, p2, [0.056, 0.048], [0.036, 0.032]);
      }
      for (const side of [-1, 1]) {
        pushBeam(accent, [p2[0], p2[1] - 0.012, p2[2]], at(side * 0.04, top + 0.178, frontZ - 0.036), [0.032, 0.028], [0.003, 0.003]);
      }
      return;
    }
    case 'pincas':
      // Pinças de besouro-veado (estilo Rokusho/Kuwagata) com loft curvo contínuo + dente interno.
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.26, frontZ - 0.036);
        const p1 = at(side * skullW * 0.54, top + 0.07, frontZ + 0.012);
        const p2 = at(side * skullW * 0.28, top + 0.152, frontZ + 0.028);
        if (sketch.lod === 0) {
          pushCurvedLoft(accent, {
            points: [p0, p1, p2],
            radii: [
              [0.018, 0.016],
              [0.015, 0.013],
              [0.003, 0.005],
            ],
            subdivisions: 3,
            segments: 10,
            exponent: 0.55,
          });
        } else {
          pushBeam(accent, p0, p1, [0.036, 0.032], [0.03, 0.026]);
          pushBeam(accent, p1, p2, [0.03, 0.026], [0.006, 0.01]);
        }
        const toothRoot = lerp3(p1, p2, 0.22);
        pushBeam(accent, toothRoot, at(side * skullW * 0.34, toothRoot[1] - 0.01, toothRoot[2]), [0.02, 0.016], [0.002, 0.002]);
      }
      return;
    case 'chifres_curvos':
      // Dois chifres curvos contínuos via Catmull-Rom loft enraizados nas têmporas, com colarinho metálico na raiz.
      for (const side of [-1, 1]) {
        const rootY = top - 0.048;
        const sx = sideX(sketch, side, rootY, -0.005, cx + side * skullW * 0.44, ['placa']);
        const p0: Vec3 = [sx - side * 0.018, rootY, -0.005];
        const p1 = at(side * (skullW * 0.5 + 0.038), top - 0.008, -0.014);
        const p2 = at(side * (skullW * 0.5 + 0.046), top + 0.072, -0.038);
        const p3 = at(side * (skullW * 0.5 + 0.026), top + 0.138, -0.072);
        pushCylinder(sketch.regions.junta, { center: [sx - side * 0.004, rootY + 0.006, -0.006], length: 0.028, radiusBottom: 0.026, radiusTop: 0.024, sides: sides(sketch, 8), axis: 'x' });
        if (sketch.lod === 0) {
          pushCurvedLoft(accent, {
            points: [p0, p1, p2, p3],
            radii: [
              [0.021, 0.02],
              [0.017, 0.017],
              [0.011, 0.011],
              [0.002, 0.002],
            ],
            subdivisions: 3,
            segments: 12,
            exponent: 0.72,
          });
        } else {
          pushBeam(accent, p0, p1, [0.042, 0.04], [0.034, 0.034]);
          pushBeam(accent, p1, p2, [0.034, 0.034], [0.022, 0.022]);
          pushBeam(accent, p2, p3, [0.022, 0.022], [0.003, 0.003]);
        }
      }
      return;
    case 'crista_v': {
      // V-fin de herói montado num soquete blindado na testa + gema central emissiva.
      const mountY = visorY + 0.032;
      const mountZ = faceAt(cx, mountY);
      pushBox(sketch.regions.junta, [cx, mountY, mountZ + 0.005], [0.038, 0.028, 0.02]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [cx + side * 0.006, mountY, mountZ + 0.008], at(side * 0.115, top + 0.095, mountZ - 0.016), [0.028, 0.014], [0.006, 0.008]);
      }
      pushBox(sketch.regions.emissivo, [cx, mountY + 0.002, mountZ + 0.014], [0.02, 0.02, 0.01]);
      return;
    }
    case 'orelhas':
      // Orelhas lupinas pontudas com base larga e cavidade interna escura.
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, -0.02);
        const pTip = at(side * skullW * 0.42, top + 0.105, -0.044);
        pushBeam(accent, p0, pTip, [0.068, 0.034], [0.004, 0.004]);
        if (sketch.lod === 0) {
          pushBeam(sketch.regions.junta, [p0[0], p0[1] + 0.012, p0[2] + 0.01], [pTip[0], pTip[1] - 0.025, pTip[2] + 0.012], [0.036, 0.016], [0.003, 0.003]);
        }
      }
      return;
    case 'pluma': {
      // Elmo com crista longa enraizada no topo e pluma saindo DE DENTRO da crista.
      const crestBase = topY(sketch, cx, 0, top, ['placa']) - 0.016;
      pushFrustum(accent, { center: [cx, crestBase + 0.024, -0.008], length: 0.048, bottom: [0.032, skullD * 0.86], top: [0.022, skullD * 0.78] });
      const p0: Vec3 = [cx, crestBase + 0.032, -skullD * 0.3];
      const p1: Vec3 = [cx, top - 0.012, -skullD * 0.5 - 0.02];
      const p2: Vec3 = [cx, top - 0.075, Math.max(-0.17, -skullD * 0.5 - 0.032)];
      pushBeam(accent, p0, p1, [0.034, 0.046], [0.026, 0.04]);
      pushBeam(accent, p1, p2, [0.026, 0.04], [0.01, 0.022]);
      return;
    }
    case 'barbatana': {
      // Barbatana dorsal de tubarão varrida para trás, bem afundada no topo do crânio.
      const base = root(0, -0.01);
      const mid = at(0, top + 0.078, -0.058);
      const tip = at(0, top + 0.142, -0.118);
      pushBeam(accent, [base[0], base[1] - 0.004, base[2] + 0.04], mid, [0.026, 0.11], [0.016, 0.068]);
      pushBeam(accent, mid, tip, [0.016, 0.068], [0.005, 0.016]);
      if (sketch.lod === 0) {
        pushBox(sketch.regions.junta, [cx, base[1] + 0.018, -0.01], [0.036, 0.022, 0.11]);
      }
      return;
    }
    case 'ferrao_coroa': {
      // Coroa de escorpião: arco frontal blindado + duas antenas-pinças curvadas sobre o visor.
      const base = root(0, 0.01);
      pushFrustum(accent, { center: [cx, base[1] + 0.024, 0.01], length: 0.046, bottom: [skullW * 0.58, 0.072], top: [skullW * 0.34, 0.052] });
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.24, 0.012);
        const p1 = at(side * skullW * 0.44, top + 0.064, 0.058);
        const p2 = at(side * skullW * 0.2, top + 0.12, 0.095);
        pushBeam(accent, p0, p1, [0.024, 0.024], [0.018, 0.018]);
        pushBeam(accent, p1, p2, [0.018, 0.018], [0.006, 0.008]);
      }
      return;
    }
    case 'olhos_aranha': {
      // Conjunto aracnídeo com 4 sensores ópticos emissivos acima do visor + coroa segmentada.
      const base = root(0, 0.02);
      pushFrustum(sketch.regions.junta, { center: [cx, base[1] + 0.022, 0.02], length: 0.044, bottom: [skullW * 0.68, 0.088], top: [skullW * 0.52, 0.066] });
      const offsets = [-0.055, -0.02, 0.02, 0.055];
      for (const [idx, ox] of offsets.entries()) {
        const ey = visorY + 0.058 + (idx === 1 || idx === 2 ? 0.016 : 0.002);
        const ez = Math.min(0.188, faceAt(cx + ox, ey) + 0.012);
        if (sketch.lod < 2) {
          pushEllipsoid(sketch.regions.junta, { center: [cx + ox, ey, ez - 0.006], radii: [0.015, 0.015, 0.014] });
          pushEllipsoid(sketch.regions.emissivo, { center: [cx + ox, ey, ez + 0.004], radii: [0.011, 0.011, 0.01] });
        } else {
          pushBox(sketch.regions.emissivo, [cx + ox, ey, ez - 0.002], [0.02, 0.02, 0.02]);
        }
      }
      return;
    }
    case 'casco_elmo': {
      // Elmo-fortaleza de tartaruga: placa hexagonal de blindagem no topo + duas antenas curtas de radar.
      const domeY = topY(sketch, cx, -0.01, top, ['placa']) - 0.012;
      pushCylinder(accent, { center: [cx, domeY + 0.024, -0.012], length: 0.048, radiusBottom: skullW * 0.44, radiusTop: skullW * 0.34, sides: 6 });
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, -0.04);
        pushBeam(sketch.regions.junta, p0, at(side * skullW * 0.34, top + 0.086, -0.06), [0.018, 0.018], [0.01, 0.01]);
      }
      return;
    }
    case 'chifres_dragao': {
      // Grandes chifres dracônicos varridos para trás + crista serrilhada central.
      const base = root(0, -0.01);
      pushFrustum(accent, { center: [cx, base[1] + 0.03, -0.02], length: 0.058, bottom: [0.028, 0.12], top: [0.01, 0.072] });
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.25, -0.008);
        const p1 = at(side * (skullW * 0.46 + 0.02), top + 0.068, -0.065);
        const p2 = at(side * (skullW * 0.48 + 0.028), top + 0.145, -0.148);
        pushBeam(accent, p0, p1, [0.036, 0.036], [0.024, 0.024]);
        pushBeam(accent, p1, p2, [0.024, 0.024], [0.005, 0.005]);
      }
      return;
    }
    case 'faixa_ninja': {
      // Protetor frontal ninja com placa metálica + emblema central + duas pontas de faixa enraizadas no elmo.
      const bandY = visorY + 0.034;
      const bandZ = Math.min(0.194, faceAt(cx, bandY) + 0.01);
      pushBox(accent, [cx, bandY, bandZ], [skullW * 0.86, 0.028, 0.022]);
      pushBox(sketch.regions.junta, [cx, bandY, Math.min(0.204, bandZ + 0.01)], [skullW * 0.42, 0.02, 0.012]);
      const backBase: Vec3 = [cx, bandY - 0.006, Math.max(-0.11, -skullD * 0.28)];
      for (const side of [-1, 1]) {
        pushBeam(accent, backBase, at(side * 0.078, bandY - 0.062, -0.168), [0.026, 0.018], [0.012, 0.008]);
      }
      return;
    }
  }
}

/** Armas montadas diretamente na cabeça (explosivo leve, óptico de testa ou suporte radar). */
function attachHeadWeapon(sketch: PartSketch, options: BodyBuildOptions, m: MotifTraits): void {
  const { model, rarity } = options;
  const level = rarityLevel(rarity);
  const top = Math.min(0.29, topY(sketch, 0, 0, 0.26, ['placa']));

  if (model.categoria === 'explosivo') {
    const tubes = Math.max(2, Math.min(6, model.municao || 4));
    const perSide = Math.ceil(tubes / 2);
    const podY = Math.min(0.28, top - 0.02);
    const podZ = 0.008;
    // Barra transversal única ligando os dois micro-casulos laterais ao elmo (zero flutuante, orçamento enxuto).
    pushBox(sketch.regions.junta, [0, podY, podZ], [0.24, 0.044, 0.072]);
    let idx = 0;
    for (const side of [-1, 1]) {
      const podX = side * 0.118;
      pushBox(sketch.regions.placa, [podX, podY, podZ + 0.01], [0.062, 0.074, 0.098]);
      for (let t = 0; t < perSide; t += 1) {
        if (idx >= tubes) break;
        idx += 1;
        const ty = podY + (perSide === 1 ? 0 : (t - (perSide - 1) / 2) * 0.03);
        pushCylinder(sketch.regions.acento, {
          center: [podX, ty, podZ + 0.058],
          length: 0.024,
          radiusBottom: 0.011,
          radiusTop: 0.011,
          sides: 4,
          axis: 'z',
        });
        addPoint(sketch, `tubo_missil_${idx}`, [podX, ty, podZ + 0.072], [0, 0, 1]);
      }
    }
    return;
  }

  if (model.categoria === 'optico') {
    const emitterY = Math.min(0.32, top + 0.022);
    pushBox(sketch.regions.junta, [0, emitterY - 0.016, 0.03], [0.066, 0.052, 0.12]);
    pushCylinder(sketch.regions.placa, {
      center: [0, emitterY, 0.062],
      length: 0.125,
      radiusBottom: 0.028,
      radiusTop: 0.032,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    pushCylinder(sketch.regions.acento, {
      center: [0, emitterY, 0.12],
      length: 0.024,
      radiusBottom: 0.036,
      radiusTop: 0.034,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    pushCylinder(sketch.regions.emissivo, {
      center: [0, emitterY, 0.136],
      length: 0.018,
      radiusBottom: 0.022,
      radiusTop: 0.024,
      sides: sides(sketch, 8),
      axis: 'z',
    });
    addPoint(sketch, 'emissor', [0, emitterY, 0.152], [0, 0, 1]);
    return;
  }

  if (model.categoria === 'suporte') {
    const dishY = Math.min(0.35, top + 0.062);
    pushCylinder(sketch.regions.junta, { center: [0, top + 0.016, -0.02], length: 0.072, radiusBottom: 0.024, radiusTop: 0.018, sides: sides(sketch, 8) });
    pushCylinder(sketch.regions.acento, { center: [0, dishY, -0.01], length: 0.024, radiusBottom: 0.054, radiusTop: 0.068, sides: sides(sketch, 12) });
    pushCylinder(sketch.regions.emissivo, { center: [0, dishY + 0.022, -0.01], length: 0.024, radiusBottom: 0.014, radiusTop: 0.01, sides: sides(sketch, 8) });
    if (level >= 1 || m.esguio) {
      for (const side of [-1, 1]) {
        pushBeam(sketch.regions.junta, [side * 0.024, dishY, -0.01], [side * 0.088, Math.min(0.425, dishY + 0.055), -0.02], [0.01, 0.01], [0.005, 0.005]);
      }
    }
    addPoint(sketch, 'ferramenta', [0, dishY + 0.04, -0.01], [0, 1, 0]);
  }
}

/** Tronco: origem na cintura, cresce em +Y até 0,50 m. Peito blindado em camadas e cintura articulada. */
export function buildTorso(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = softBulk(familyBulk(model.familia, model.peso));

  // Quadril blindado (saia pélvica) + flaps laterais.
  const hipW = Math.min(0.28, 0.24 * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, 0.056, 0.004],
    length: 0.112,
    bottom: [hipW * 0.86, 0.156],
    top: [hipW, 0.172],
  });
  if (sketch.lod === 0) {
    // Saias laterais da cintura (estilo Gundam / Medabot), enraizadas no quadril.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.placa, {
        center: [side * Math.min(0.148, hipW * 0.5 + 0.006), 0.048, 0.004],
        length: 0.088,
        bottom: [0.036, 0.12],
        top: [0.03, 0.105],
      });
    }
  }

  // Coluna central robusta + anéis abdominais sobrepostos (sem vãos!) + blindagem abdominal segmentada + pistões hidráulicos.
  pushCylinder(sketch.regions.junta, { center: [0, 0.145, -0.008], length: 0.19, radiusBottom: 0.054, radiusTop: 0.054, sides: sides(sketch, 10) });
  for (let i = 0; i < 3; i += 1) {
    pushCylinder(sketch.regions.junta, {
      center: [0, 0.112 + i * 0.031, -0.006],
      length: 0.034,
      radiusBottom: 0.072 - i * 0.002,
      radiusTop: 0.068 - i * 0.002,
      sides: sides(sketch, 14),
    });
    if (sketch.lod === 0) {
      // Placas abdominais segmentadas (estilo Gunpla/Medabot) sobre a cintura mecânica.
      pushFrustum(i === 1 ? sketch.regions.acento : sketch.regions.placa, {
        center: [0, 0.116 + i * 0.032, 0.054],
        length: 0.026,
        bottom: [0.088 + i * 0.008, 0.034],
        top: [0.098 + i * 0.008, 0.036],
      });
    }
  }
  if (sketch.lod < 2) {
    for (const side of [-1, 1]) {
      pushHydraulicPiston(sketch, [side * 0.07, 0.086, 0.018], [side * 0.076, 0.215, 0.016], 0.012);
    }
  }

  // Tórax principal: silhueta em V heróica.
  const chestBottom = 0.195;
  const chestTop = 0.468;
  const chestTopW = Math.min(0.348, (m.esguio ? 0.302 : 0.334) * bulk * rng.nextRange(0.96, 1.04));
  const chestD = Math.min(0.268, (m.esguio ? 0.205 : 0.242) * bulk);
  pushFrustum(sketch.regions.placa, {
    center: [0, (chestBottom + chestTop) / 2, 0],
    length: chestTop - chestBottom,
    bottom: [chestTopW * (m.esguio ? 0.62 : 0.78), chestD * 0.85],
    top: [chestTopW, chestD],
  });

  // Frente e verso reais do tronco (via probeSurface) para cravar todos os detalhes sem vão.
  const frontAt = (y: number, x = 0): number => {
    const t = Math.max(0, Math.min(1, (y - chestBottom) / (chestTop - chestBottom)));
    return surfaceFrontZ(sketch, x, y, (chestD * (0.85 + 0.15 * t)) / 2, ['placa']) - 0.005;
  };
  const backAt = (y: number, x = 0): number => {
    const hit = probeSurface(sketch, [x, y, -2], [0, 0, 1], ['placa']);
    return (hit?.[2] ?? -chestD / 2) + 0.005;
  };

  // Placas peitorais esculpidas (LOD0) com entradas de ar (louvers), clavículas e trava dorsal da medalha.
  if (sketch.lod === 0) {
    const pecY = chestBottom + (chestTop - chestBottom) * 0.62;
    for (const side of [-1, 1]) {
      const px = side * chestTopW * 0.24;
      const pz = frontAt(pecY, px);
      const pecZ = Math.min(0.128, pz + 0.008);
      pushFrustum(sketch.regions.placa, {
        center: [px, pecY, pecZ],
        length: 0.125,
        bottom: [chestTopW * 0.3, 0.026],
        top: [chestTopW * 0.35, 0.03],
      });
      // Entrada de ar / dissipador peitoral estilo Gundam/Medabot embutido em cada peitoral.
      pushVentGrille(sketch, [px, pecY - 0.024, Math.min(0.136, pecZ + 0.01)], [chestTopW * 0.2, 0.044, 0.014], 'z', 3);
      // Rebites nos cantos superiores do peito.
      pushBoltRow(sketch, [px - side * 0.02, pecY + 0.046, Math.min(0.138, pecZ + 0.012)], [px + side * 0.024, pecY + 0.046, Math.min(0.138, pecZ + 0.012)], 2, 0.005);
    }
    // Golas de clavícula blindadas + pistões de pescoço nas laterais do colarinho.
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.placa, {
        center: [side * chestTopW * 0.24, chestTop + 0.008, -0.004],
        length: 0.036,
        bottom: [chestTopW * 0.24, chestD * 0.56],
        top: [chestTopW * 0.18, chestD * 0.44],
      });
      // Dissipadores escapulares traseiros.
      const backScapZ = Math.max(-0.128, backAt(pecY + 0.02, side * chestTopW * 0.24) - 0.004);
      pushBox(sketch.regions.junta, [side * chestTopW * 0.24, pecY + 0.02, backScapZ], [chestTopW * 0.18, 0.068, 0.016]);
    }
    // Placas vertebrais dorsais na espinha inferior.
    for (let i = 0; i < 3; i += 1) {
      const sy = 0.115 + i * 0.036;
      pushBox(sketch.regions.placa, [0, sy, -0.072], [0.052, 0.026, 0.024]);
    }
  }

  // Placa da virilha: sondada na frente real do quadril para nunca flutuar.
  const groinZ = surfaceFrontZ(sketch, 0, 0.056, 0.08, ['placa']) - 0.006;
  pushFrustum(sketch.regions.acento, { center: [0, 0.056, groinZ + 0.009], length: 0.086, bottom: [0.052, 0.022], top: [0.092, 0.024] });
  if (sketch.lod === 0) {
    pushBox(sketch.regions.junta, [0, 0.092, Math.min(0.128, groinZ + 0.014)], [0.064, 0.018, 0.016]);
  }

  // Colarinho do pescoço (encaixe da cabeça, até y = 0.495 dentro do envelope 0.50).
  pushFrustum(sketch.regions.acento, {
    center: [0, chestTop + 0.012, -0.005],
    length: 0.034,
    bottom: [chestTopW * 0.48, chestD * 0.58],
    top: [chestTopW * 0.36, chestD * 0.46],
  });

  // Tampa da medalha nas costas (assinatura Medabots), sondada na face traseira real do peito!
  const hatchY = chestBottom + (chestTop - chestBottom) * 0.6;
  const backZ = backAt(hatchY, 0);
  pushCylinder(sketch.regions.acento, {
    center: [0, hatchY, Math.max(-0.126, backZ - 0.005)],
    length: 0.024,
    radiusBottom: 0.058,
    radiusTop: 0.052,
    sides: sides(sketch, 12),
    axis: 'z',
  });
  pushCylinder(sketch.regions.junta, {
    center: [0, hatchY, Math.max(-0.132, backZ - 0.012)],
    length: 0.012,
    radiusBottom: 0.036,
    radiusTop: 0.034,
    sides: sides(sketch, 8),
    axis: 'z',
  });
  if (sketch.lod === 0) {
    // 4 travas mecânicas ao redor da tampa da medalha.
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      pushBox(
        sketch.regions.junta,
        [Math.cos(a) * 0.052, hatchY + Math.sin(a) * 0.052, Math.max(-0.13, backZ - 0.008)],
        [0.014, 0.014, 0.016],
      );
    }
  }

  // Motivo do peito (com moldura escura de encaixe + núcleo brilhante).
  const hi = sketch.lod < 2;
  let coreY = chestBottom + (chestTop - chestBottom) * 0.6;
  switch (m.peito) {
    case 'nucleo': {
      const fz = frontAt(coreY);
      const cw = m.esguio ? 0.056 : 0.074;
      const ch = m.esguio ? 0.074 : 0.056;
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.132, fz + 0.004)], [cw + 0.016, ch + 0.016, 0.018]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.138, fz + 0.01)], [cw, ch, 0.014]);
      break;
    }
    case 'v': {
      const y0 = chestBottom + 0.07;
      const y1 = chestTop - 0.012;
      pushBeam(sketch.regions.acento, [0, y0, frontAt(y0) + 0.007], [0, y1, frontAt(y1) + 0.007], [0.034, 0.018], [chestTopW * 0.76, 0.018]);
      coreY = y0 + 0.055;
      const cz = frontAt(coreY);
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.134, cz + 0.008)], [0.052, 0.052, 0.016]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.141, cz + 0.013)], [0.038, 0.038, 0.012]);
      break;
    }
    case 'emblema': {
      const cz = frontAt(coreY);
      pushCylinder(sketch.regions.acento, { center: [0, coreY, Math.min(0.132, cz + 0.007)], length: 0.022, radiusBottom: 0.066, radiusTop: 0.058, sides: 6, axis: 'z' });
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.141, cz + 0.016)], [0.044, 0.044, 0.012]);
      break;
    }
    case 'grade': {
      for (let i = 0; i < (hi ? 3 : 2); i += 1) {
        const y = chestBottom + 0.05 + i * 0.036;
        pushBox(sketch.regions.junta, [0, y, Math.min(0.134, frontAt(y) + 0.006)], [chestTopW * 0.54, 0.016, 0.018]);
      }
      coreY = chestTop - 0.068;
      const cz = frontAt(coreY);
      if (hi) pushBox(sketch.regions.junta, [0, coreY, Math.min(0.134, cz + 0.004)], [0.074, 0.048, 0.016]);
      pushBox(sketch.regions.emissivo, [0, coreY, Math.min(0.14, cz + 0.01)], [0.06, 0.034, 0.012]);
      break;
    }
  }
  addPoint(sketch, 'nucleo', [0, coreY, Math.min(0.148, frontAt(coreY) + 0.02)], [0, 0, 1], true);

  for (let i = 0; i < Math.min(level, 3); i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const y = chestTop - 0.052 - Math.floor(i / 2) * 0.062;
    const x = side * chestTopW * 0.34;
    const fz = frontAt(y, x);
    pushBox(sketch.regions.acento, [x, y, Math.min(0.138, fz + 0.006)], [chestTopW * 0.16, 0.025, 0.016]);
  }
}

/** Perna bípede: origem no quadril, convenção do lado esquerdo, desce em -Y até o chão (-0,95 m). */
export function buildLeg(sketch: PartSketch, options: BodyBuildOptions): void {
  switch (options.model.locomocao) {
    case 'esteira':
      return buildTreads(sketch, options);
    case 'rodas':
      return buildWheel(sketch, options);
    case 'flutuante':
      return buildHover(sketch, options);
    case 'multipernas':
      return buildMultiLeg(sketch, options);
    default:
      break;
  }
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const slim = m.perna !== 'blindada';
  const bulk = Math.min(1.15, familyBulk(model.familia, model.peso));
  const axisX = 0.004;

  // Quadril: junta esférica robusta (entra fundo no encaixe do chassi).
  pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.032, 0], radii: [0.048, 0.048, 0.048] });

  // Núcleo contínuo da coxa (Tinpet) ligando quadril ao joelho sem risco de folga.
  const thighW = (slim ? 0.1 : 0.114) * bulk * rng.nextRange(0.95, 1.05);
  const hi = sketch.lod < 2;
  if (hi) {
    pushCylinder(sketch.regions.junta, { center: [axisX, -0.235, 0], length: 0.4, radiusBottom: thighW * 0.36, radiusTop: thighW * 0.4, sides: sides(sketch, 10) });
  }

  // Blindagem da coxa: casco esculpido atlético (menos "ovo inchado", mais armadura chanfrada de mecha) + pistão traseiro!
  pushCylinder(sketch.regions.placa, { center: [axisX, -0.23, 0.002], length: hi ? 0.31 : 0.36, radiusBottom: thighW * 0.45, radiusTop: thighW * 0.52, sides: sides(sketch, 12) });
  const thighArmorW = Math.min(0.144, thighW * (slim ? 1.18 : 1.28));
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.205, 0.006],
    length: 0.24,
    bottom: [thighArmorW * 0.84, Math.min(0.132, thighArmorW * 0.9)],
    top: [thighArmorW, Math.min(0.142, thighArmorW * 1.02)],
  });
  if (sketch.lod === 0) {
    // Placa frontal esculpida da coxa + pistão hidráulico traseiro ligando quadril ao joelho.
    pushFrustum(sketch.regions.placa, {
      center: [axisX, -0.215, Math.min(0.068, thighArmorW * 0.44)],
      length: 0.18,
      bottom: [thighArmorW * 0.54, 0.024],
      top: [thighArmorW * 0.66, 0.028],
    });
    pushHydraulicPiston(sketch, [axisX, -0.07, -0.044], [axisX, -0.39, -0.038], 0.011);
    // Dissipador externo da coxa.
    pushVentGrille(sketch, [Math.min(0.078, axisX + thighArmorW * 0.46), -0.19, 0.004], [0.014, 0.072, 0.048], 'x', 3);
  }
  if (hi) pushBand(sketch.regions.junta, [axisX, -0.325, 0.004], thighW * 0.46 + 0.005, 0.02);

  // Joelho mecânico: tambor rotativo detalhado + esfera interna + joelheira em camadas profundamente enraizada.
  const kneeY = -0.43;
  if (hi) {
    pushJointDrum(sketch, [axisX, kneeY, 0], Math.min(0.14, thighW * 0.94), 0.042, 'x');
  }
  pushEllipsoid(sketch.regions.junta, { center: [axisX, kneeY, 0], radii: [0.045, 0.045, 0.045] });

  if (m.perna === 'esporao') {
    // Joelheira blindada em esporão nascendo de dentro do tambor do joelho (z = 0.014).
    pushBeam(sketch.regions.acento, [axisX, kneeY - 0.032, 0.014], [axisX, kneeY + 0.048, 0.115], [0.058, 0.05], [0.006, 0.006]);
  } else {
    // Joelheira em concha cravada no tambor do joelho + crista de reforço (LOD0).
    pushEllipsoid(sketch.regions.acento, { center: [axisX, kneeY + 0.004, 0.034], radii: [0.044, 0.052, 0.028], exponent: 0.62 });
    if (sketch.lod === 0) {
      pushFrustum(sketch.regions.placa, {
        center: [axisX, kneeY + 0.008, 0.05],
        length: 0.056,
        bottom: [0.036, 0.018],
        top: [0.046, 0.022],
      });
    }
  }
  addPoint(sketch, 'joelho', [axisX, kneeY, 0], [1, 0, 0], true);

  // Canela / Bota blindada: sobrepõe o joelho (-0.455) até o tornozelo (-0.855).
  const shinTop = -0.455;
  const shinBottom = -0.852;
  const shinW = Math.min(0.15, (slim ? 0.12 : 0.14) * bulk);
  const flare = slim ? 1.06 : 1.14;
  pushFrustum(sketch.regions.placa, {
    center: [axisX, (shinTop + shinBottom) / 2, 0.006],
    length: shinTop - shinBottom,
    bottom: [Math.min(0.162, shinW * flare), shinW * flare * 1.08],
    top: [shinW * 0.92, shinW],
  });

  // Crista frontal da canela e proteção da panturrilha.
  if (m.perna === 'blindada') {
    const shinFront = surfaceFrontZ(sketch, axisX, -0.64, shinW * 0.5, ['placa']) - 0.006;
    pushEllipsoid(sketch.regions.placa, { center: [axisX, -0.64, shinFront + 0.012], radii: [shinW * 0.4, 0.128, 0.026], exponent: 0.62 });
  } else if (sketch.lod === 0) {
    const shinFront = surfaceFrontZ(sketch, axisX, -0.65, shinW * 0.48, ['placa']) - 0.006;
    pushFrustum(sketch.regions.acento, { center: [axisX, -0.65, shinFront + 0.008], length: 0.18, bottom: [0.036, 0.022], top: [0.046, 0.022] });
  }
  if (sketch.lod === 0) {
    // Propulsor vernier De Laval traseiro na panturrilha + amortecedores hidráulicos do tornozelo (dentro de z >= -0.122).
    const calfZ = Math.max(-0.088, -shinW * 0.48);
    pushFrustum(sketch.regions.junta, { center: [axisX, -0.56, calfZ], length: 0.072, bottom: [0.048, 0.036], top: [0.056, 0.044] });
    pushThrusterBell(sketch, {
      center: [axisX, -0.625, calfZ - 0.004],
      length: 0.068,
      throatRadius: 0.017,
      exitRadius: 0.026,
      axis: 'y',
      exhaustDir: -1,
      ribs: 4,
      glow: true,
    });
    // Pistão amortecedor traseiro ligando panturrilha ao calcanhar.
    pushHydraulicPiston(sketch, [axisX, -0.71, -0.052], [axisX, -0.885, -0.048], 0.009);
  }

  for (let i = 0; i < Math.min(level, 2); i += 1) {
    const y = -0.56 - i * 0.062;
    const fallback: Vec3 = [axisX + Math.min(shinW * 0.48, 0.074), y, 0.006];
    const at = attachCenter(sketch, [0.3, y, 0.006], [-1, 0, 0], 0.014, fallback, 0.68, ['placa']);
    pushBox(sketch.regions.acento, [Math.min(0.08, at[0]), at[1], at[2]], [0.014, 0.036, shinW * 0.58]);
  }
  if (level >= 3) {
    const thighFront = surfaceFrontZ(sketch, axisX, -0.25, thighW * 0.48, ['placa']) - 0.004;
    pushBox(sketch.regions.emissivo, [axisX, -0.25, thighFront + 0.005], [0.014, 0.105, 0.012]);
  }

  // Anel protetor do tornozelo + tambor de articulação ligando bota ao pé.
  pushBand(sketch.regions.acento, [axisX, shinBottom + 0.014, 0.006], Math.min(0.081, (shinW * flare) / 2 + 0.002), 0.024);
  if (sketch.lod === 0) {
    pushJointDrum(sketch, [axisX, -0.858, 0.01], Math.min(0.145, shinW * 0.96), 0.034, 'x');
  } else {
    pushEllipsoid(sketch.regions.junta, { center: [axisX, -0.858, 0.012], radii: [0.052, 0.038, 0.056] });
  }

  // Pé blindado articulado estilo Medabot/Gunpla: calcanhar blindado + junta plantar de flexão + biqueira articulada!
  const footLength = slim ? 0.28 : 0.308;
  const footW = Math.min(0.158, (slim ? 0.136 : 0.154) * bulk);
  const footZ = 0.03;
  // Bloco traseiro / arco plantar
  pushFrustum(sketch.regions.placa, {
    center: [axisX, -0.903, footZ - 0.028],
    length: 0.092,
    bottom: [footW * 0.96, footLength * 0.64],
    top: [footW * 0.78, footLength * 0.54],
  });
  // Articulação de flexão do antepé (permite dobrar os dedos/biqueira naturalmente na caminhada/corrida!)
  pushBox(sketch.regions.junta, [axisX, -0.922, footZ + footLength * 0.16], [footW * 0.84, 0.044, 0.042]);
  // Biqueira blindada dianteira esculpida em dois níveis
  pushFrustum(sketch.regions.acento, {
    center: [axisX, -0.916, footZ + footLength * 0.31],
    length: 0.064,
    bottom: [footW * 0.94, footLength * 0.36],
    top: [footW * 0.72, footLength * 0.24],
  });
  if (sketch.lod === 0) {
    // Guarda blindada do peito do pé (instep) + protetores laterais de tornozelo + garras de tração na biqueira!
    pushFrustum(sketch.regions.placa, {
      center: [axisX, -0.866, footZ + 0.058],
      length: 0.046,
      bottom: [footW * 0.68, 0.08],
      top: [footW * 0.52, 0.05],
    });
    for (const side of [-1, 1]) {
      pushFrustum(sketch.regions.placa, {
        center: [Math.min(0.082, Math.max(-0.078, axisX + side * footW * 0.44)), -0.876, footZ - 0.008],
        length: 0.056,
        bottom: [0.022, 0.072],
        top: [0.016, 0.052],
      });
    }
    pushBox(sketch.regions.junta, [axisX, -0.922, Math.max(-0.118, footZ - footLength * 0.44)], [footW * 0.74, 0.044, 0.032]);
  }
  // Sola de tração escura segmentada (calcanhar + antepé).
  pushBox(sketch.regions.junta, [axisX, -0.943, footZ], [footW * 0.94, 0.014, footLength * 0.95]);
  if (m.perna === 'esporao') {
    // Esporão de calcanhar enraizado profundamente no calcanhar do pé.
    pushBeam(sketch.regions.acento, [axisX, -0.902, footZ - footLength * 0.32], [axisX, -0.94, -0.126], [0.038, 0.036], [0.005, 0.005]);
  }
  addPoint(sketch, 'pe', [axisX, -0.95, footZ], [0, -1, 0]);
}

/** Costas: origem no encaixe, ocupa z <= 0. Propulsores e asas/caudas/capas 100% enraizados (zero flutuante). */
export function buildBackpack(sketch: PartSketch, options: BodyBuildOptions): void {
  const { model, rng } = options;
  const m = motif(model.familia);
  const level = rarityLevel(options.rarity);
  const bulk = familyBulk(model.familia, model.peso);
  const accent = sketch.regions.acento;
  const joint = sketch.regions.junta;

  const packW = Math.min(0.29, 0.242 * bulk * rng.nextRange(0.96, 1.04));
  const hi = sketch.lod < 2;
  // Placa de acoplamento que encosta direto nas costas do tronco (z = -0.032..-0.004, sempre <= 0).
  pushBox(joint, [0, 0.01, -0.018], [packW * 0.6, 0.18, 0.026]);
  // Corpo principal da mochila blindada (y = -0.16..0.12, z = -0.135..-0.01).
  pushFrustum(sketch.regions.placa, {
    center: [0, -0.02, -0.072],
    length: 0.28,
    bottom: [packW * 0.86, 0.124],
    top: [packW, 0.132],
  });
  if (sketch.lod === 0) {
    // Capô superior de admissão + grade radiadora traseira.
    pushFrustum(accent, { center: [0, 0.118, -0.068], length: 0.036, bottom: [packW * 0.66, 0.095], top: [packW * 0.5, 0.072] });
    pushVentGrille(sketch, [0, -0.02, -0.134], [packW * 0.52, 0.11, 0.016], 'z', 4);
  }

  // Propulsores duplos De Laval profundamente cravados no fundo da mochila.
  for (const [i, side] of [-1, 1].entries()) {
    const x = side * packW * 0.3;
    if (sketch.lod === 0) {
      pushThrusterBell(sketch, {
        center: [x, -0.188, -0.088],
        length: 0.098,
        throatRadius: 0.03,
        exitRadius: 0.044,
        axis: 'y',
        exhaustDir: -1,
        ribs: 6,
        glow: true,
      });
    } else {
      if (hi) {
        pushCylinder(accent, { center: [x, -0.155, -0.088], length: 0.05, radiusBottom: 0.038, radiusTop: 0.042, sides: sides(sketch, 8) });
      }
      pushCylinder(joint, { center: [x, -0.194, -0.088], length: 0.076, radiusBottom: 0.042, radiusTop: 0.03, sides: sides(sketch, 10) });
      pushCylinder(sketch.regions.emissivo, { center: [x, -0.232, -0.088], length: 0.016, radiusBottom: 0.032, radiusTop: 0.038, sides: sides(sketch, 8) });
    }
    addPoint(sketch, `propulsor_${i + 1}`, [x, -0.24, -0.088], [0, -1, 0]);
  }

  const edge = packW / 2;
  switch (m.costas) {
    case 'tanques':
      for (const side of [-1, 1]) {
        const tx = Math.min(0.255, edge + 0.032);
        pushBox(joint, [side * (edge + 0.008), 0.04, -0.08], [0.055, 0.034, 0.044]);
        if (hi) pushBox(joint, [side * (edge + 0.008), -0.075, -0.08], [0.055, 0.034, 0.044]);
        pushCylinder(accent, { center: [side * tx, -0.018, -0.08], length: 0.21, radiusBottom: 0.036, radiusTop: 0.036, sides: sides(sketch, 10) });
        if (hi) pushEllipsoid(joint, { center: [side * tx, 0.086, -0.08], radii: [0.034, 0.024, 0.034], dome: true });
      }
      break;

    case 'asas_inseto':
      for (const side of [-1, 1]) {
        const rootX = side * (edge - 0.022);
        if (hi) {
          pushCylinder(joint, { center: [side * (edge - 0.006), 0.055, -0.08], length: 0.044, radiusBottom: 0.026, radiusTop: 0.024, sides: sides(sketch, 8), axis: 'x' });
          pushCylinder(joint, { center: [side * (edge - 0.006), -0.025, -0.082], length: 0.042, radiusBottom: 0.022, radiusTop: 0.02, sides: sides(sketch, 8), axis: 'x' });
        }
        const upperTip: Vec3 = [side * Math.min(0.286, edge + 0.145), 0.148, -0.16];
        const lowerTip: Vec3 = [side * Math.min(0.272, edge + 0.115), -0.1, -0.15];
        if (hi) pushBeam(joint, [rootX, 0.065, -0.075], upperTip, [0.022, 0.016], [0.008, 0.008]);
        pushBeam(accent, [rootX, 0.052, -0.08], [upperTip[0], upperTip[1] - 0.022, upperTip[2] - 0.01], [0.105, 0.012], [0.048, 0.01]);
        pushBeam(accent, [rootX, -0.025, -0.082], lowerTip, [0.085, 0.012], [0.038, 0.01]);
      }
      break;

    case 'elitro':
      pushBox(joint, [0, 0.092, -0.112], [packW * 0.84, 0.048, 0.052]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [side * edge * 0.46, 0.095, -0.118], [side * (edge * 0.56 + 0.034), -0.275, -0.195], [edge * 0.94, 0.044], [edge * 0.68, 0.032]);
      }
      pushBeam(joint, [0, 0.095, -0.12], [0, -0.225, -0.18], [0.034, 0.034], [0.028, 0.028]);
      break;

    case 'asas_ave':
      for (const side of [-1, 1]) {
        const root: Vec3 = [side * (edge * 0.52), 0.052, -0.085];
        const mid: Vec3 = [side * 0.165, 0.118, -0.15];
        const tip: Vec3 = [side * 0.256, 0.138, -0.212];
        if (hi) pushEllipsoid(joint, { center: [side * (edge * 0.78), 0.056, -0.095], radii: [0.032, 0.032, 0.032] });
        // Carenagem superior da asa (ombro aerodinâmico de falcão mecha).
        pushBeam(sketch.regions.placa, root, mid, [0.052, 0.026], [0.038, 0.02]);
        pushBeam(joint, mid, tip, [0.026, 0.018], [0.014, 0.012]);

        // Penas primárias largas, curvas e sobrepostas + camada secundária de coberteiras no LOD0.
        const f1Base = lerp3(mid, tip, 0.52);
        const f2Base = lerp3(mid, tip, 0.14);
        const f3Base = lerp3(root, mid, 0.72);
        const f4Base = lerp3(root, mid, 0.38);
        if (sketch.lod === 0) {
          pushSculptedFeather(accent, f1Base, [side * 0.258, 0.054, -0.228], 0.062, 0.018, 0.016, [0, 0, -0.016]);
          pushSculptedFeather(accent, f2Base, [side * 0.244, -0.056, -0.22], 0.066, 0.018, 0.016, [0, 0, -0.015]);
          pushSculptedFeather(accent, f3Base, [side * 0.208, -0.172, -0.205], 0.064, 0.018, 0.015, [0, 0, -0.013]);
          pushSculptedFeather(accent, f4Base, [side * 0.156, -0.254, -0.188], 0.058, 0.016, 0.015, [0, 0, -0.011]);
          // Coberteiras superiores (segunda camada de penas blindadas na base da asa).
          pushSculptedFeather(sketch.regions.placa, lerp3(root, mid, 0.45), [side * 0.194, 0.012, -0.182], 0.052, 0.018, 0.016, [0, 0, -0.01]);
          pushSculptedFeather(sketch.regions.placa, lerp3(mid, tip, 0.22), [side * 0.236, 0.072, -0.208], 0.048, 0.018, 0.015, [0, 0, -0.01]);
        } else {
          pushBeam(accent, f1Base, [side * 0.258, 0.054, -0.228], [0.072, 0.015], [0.022, 0.01]);
          pushBeam(accent, f2Base, [side * 0.244, -0.056, -0.22], [0.076, 0.015], [0.022, 0.01]);
          pushBeam(accent, f3Base, [side * 0.208, -0.172, -0.205], [0.072, 0.015], [0.02, 0.01]);
          if (hi) pushBeam(accent, f4Base, [side * 0.156, -0.254, -0.188], [0.066, 0.015], [0.018, 0.01]);
        }
      }
      break;

    case 'asas_morcego': {
      // Constrói um painel de membrana 3D estanque (frente, verso e 4 bordas) conectando os ossos da asa sem frestas.
      const pushWingWeb = (builder: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, halfThick = 0.005): void => {
        const e1: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const e2: Vec3 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const n = normalize([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
        const off = (p: Vec3, s: number): Vec3 => [p[0] + n[0] * halfThick * s, p[1] + n[1] * halfThick * s, p[2] + n[2] * halfThick * s];
        const f0 = off(p0, 1);
        const f1 = off(p1, 1);
        const f2 = off(p2, 1);
        const f3 = off(p3, 1);
        const b0 = off(p0, -1);
        const b1 = off(p1, -1);
        const b2 = off(p2, -1);
        const b3 = off(p3, -1);
        pushPolygon(builder, [f0, f1, f2, f3]);
        pushPolygon(builder, [b3, b2, b1, b0]);
        pushPolygon(builder, [f0, b0, b1, f1]);
        pushPolygon(builder, [f1, b1, b2, f2]);
        pushPolygon(builder, [f2, b2, b3, f3]);
        pushPolygon(builder, [f3, b3, b0, f0]);
      };

      for (const side of [-1, 1]) {
        const root: Vec3 = [side * (edge * 0.48), 0.055, -0.088];
        const lowerRoot: Vec3 = [side * (edge * 0.56), -0.105, -0.108];
        const elbow: Vec3 = [side * 0.175, 0.152, -0.15];
        const wingTip: Vec3 = [side * 0.284, 0.055, -0.212];
        const midTip: Vec3 = [side * 0.246, -0.135, -0.202];
        const innerTip: Vec3 = [side * 0.148, -0.228, -0.172];

        // Armação óssea articulada (ombro -> cotovelo com garra -> ponta + 2 costelas de sustentação).
        if (hi) pushEllipsoid(joint, { center: [side * (edge * 0.76), 0.062, -0.096], radii: [0.028, 0.028, 0.028] });
        pushBeam(joint, root, elbow, [0.03, 0.022], [0.022, 0.018]);
        if (hi) {
          pushEllipsoid(joint, { center: elbow, radii: [0.02, 0.02, 0.02] });
          // Garra demoníaca no topo do cotovelo da asa!
          pushBeam(joint, elbow, [side * 0.19, 0.174, -0.142], [0.016, 0.014], [0.004, 0.004]);
        }
        pushBeam(joint, elbow, wingTip, [0.02, 0.016], [0.008, 0.008]);
        pushBeam(joint, elbow, midTip, [0.016, 0.014], [0.006, 0.006]);
        if (hi) {
          pushBeam(joint, lerp3(root, elbow, 0.58), innerTip, [0.016, 0.014], [0.006, 0.006]);
        }

        // Membrana contínua em 3 painéis sólidos interligados de osso a osso (silhueta autêntica de asa de morcego!).
        const midBoneRoot = lerp3(root, elbow, 0.58);
        const wInner: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [root, midBoneRoot, innerTip, lowerRoot] : [midBoneRoot, root, lowerRoot, innerTip];
        const wCenter: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [midBoneRoot, elbow, midTip, innerTip] : [elbow, midBoneRoot, innerTip, midTip];
        const wOuter: readonly [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [elbow, wingTip, lerp3(wingTip, midTip, 0.52), midTip] : [wingTip, elbow, midTip, lerp3(wingTip, midTip, 0.52)];
        pushWingWeb(accent, ...wInner, 0.0055);
        pushWingWeb(accent, ...wCenter, 0.0055);
        pushWingWeb(accent, ...wOuter, 0.005);
      }
      break;
    }

    case 'cauda': {
      // Cauda blindada articulada suave (Catmull-Rom loft + anéis vertebrais no LOD0) nascendo de dentro da mochila.
      const w = 0.076 * bulk;
      const pts: Vec3[] = [
        [0, -0.1, -0.105],
        [0, -0.24, -0.23],
        [0, -0.32, -0.345],
        [0, -0.285, -0.458],
      ];
      const widths = [w, w * 0.8, w * 0.56, 0.008];
      if (sketch.lod === 0) {
        pushCurvedLoft(sketch.regions.placa, {
          points: pts,
          radii: widths.map((wi) => [wi * 0.5, wi * 0.45] as const),
          subdivisions: 4,
          segments: 14,
          exponent: 0.65,
        });
        for (let i = 1; i < pts.length - 1; i += 1) {
          const p = pts[i]!;
          const wi = widths[i] ?? 0.04;
          // Anel intervertebral rotativo + placa dorsal escamada chanfrada + quilha ventral
          pushJointDrum(sketch, p, wi * 1.18, wi * 0.52, 'x');
          pushFrustum(accent, {
            center: [0, p[1] + wi * 0.48, p[2]],
            length: 0.03,
            bottom: [wi * 0.62, 0.056],
            top: [wi * 0.28, 0.036],
          });
        }
        const tip = pts[pts.length - 1]!;
        // Ponta em lâmina energética esculpida
        pushBeam(accent, [0, tip[1] - 0.004, tip[2] + 0.035], [0, tip[1] + 0.024, Math.max(-0.48, tip[2] - 0.02)], [0.022, 0.038], [0.004, 0.006]);
        pushBox(sketch.regions.emissivo, [0, tip[1] + 0.008, tip[2] + 0.012], [0.018, 0.016, 0.026]);
      } else {
        for (let i = 0; i + 1 < pts.length; i += 1) {
          const a = pts[i];
          const b = pts[i + 1];
          const wa = widths[i] ?? 0;
          const wb = widths[i + 1] ?? 0;
          if (!a || !b) continue;
          pushBeam(i === pts.length - 2 ? accent : sketch.regions.placa, a, b, [wa, wa * 0.9], [wb, wb * 0.9]);
          if (i > 0) {
            pushEllipsoid(joint, { center: a, radii: [wa * 0.55, wa * 0.52, wa * 0.55] });
          }
        }
      }
      addPoint(sketch, 'cauda', pts[2] ?? [0, -0.32, -0.345], [0, 0, -1], true);
      break;
    }

    case 'capa':
      // Manto de ombro blindado cravado no topo da mochila + dois fechos + capa esvoaçante sólida.
      pushBox(joint, [0, 0.096, -0.115], [Math.min(0.32, packW + 0.06), 0.044, 0.05]);
      pushBeam(accent, [0, 0.098, -0.125], [0, -0.76, -0.255], [0.32, 0.018], [0.52, 0.016]);
      for (const side of [-1, 1]) {
        pushEllipsoid(joint, { center: [side * Math.min(0.11, edge * 0.78), 0.096, -0.136], radii: [0.026, 0.026, 0.018] });
      }
      break;

    case 'barbatana_dorsal': {
      // Barbatana dorsal hidrodinâmica de tubarão + dois estabilizadores laterais (estritamente y <= 0.175).
      pushBeam(accent, [0, 0.04, -0.11], [0, 0.145, -0.34], [0.034, 0.125], [0.012, 0.038]);
      pushBeam(sketch.regions.placa, [0, -0.08, -0.11], [0, -0.02, -0.29], [0.038, 0.14], [0.014, 0.07]);
      for (const side of [-1, 1]) {
        pushBeam(accent, [side * edge * 0.72, -0.02, -0.1], [side * 0.245, -0.12, -0.25], [0.032, 0.082], [0.012, 0.032]);
      }
      break;
    }

    case 'cauda_escorpiao': {
      // Cauda segmentada de escorpião arqueando para trás e para cima (y <= 0.172, z >= -0.468) com bulbo e ferrão.
      const pts: Vec3[] = [
        [0, -0.11, -0.11],
        [0, -0.26, -0.25],
        [0, -0.14, -0.41],
        [0, 0.07, -0.43],
        [0, 0.138, -0.27],
      ];
      const widths = [0.074, 0.064, 0.056, 0.048, 0.036];
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const wa = widths[i]!;
        const wb = widths[i + 1]!;
        pushBeam(i % 2 === 0 ? sketch.regions.placa : accent, a, b, [wa, wa * 0.88], [wb, wb * 0.88]);
        pushEllipsoid(joint, { center: a, radii: [wa * 0.56, wa * 0.52, wa * 0.56] });
      }
      // Bulbo de veneno + ferrão pontiagudo apontado para frente (+Z, sempre z <= -0.12).
      const bulb = pts[pts.length - 1]!;
      pushEllipsoid(accent, { center: bulb, radii: [0.038, 0.032, 0.046] });
      pushBeam(sketch.regions.emissivo, [0, bulb[1], bulb[2] + 0.02], [0, bulb[1] - 0.028, bulb[2] + 0.125], [0.02, 0.02], [0.004, 0.004]);
      addPoint(sketch, 'cauda', bulb, [0, 0, 1], true);
      break;
    }

    case 'teia_patas': {
      // 4 patas aracnídeas dorsais dobradas em garra (2 superiores + 2 inferiores) saindo da mochila (y <= 0.172).
      for (const side of [-1, 1]) {
        for (const [idx, y0] of [0.055, -0.06].entries()) {
          const r0: Vec3 = [side * (edge * 0.72), y0, -0.095];
          const elbow: Vec3 = [side * (0.215 + idx * 0.018), y0 + (idx === 0 ? 0.085 : -0.08), -0.24];
          const tip: Vec3 = [side * 0.27, y0 + (idx === 0 ? -0.04 : -0.28), -0.34];
          if (hi) pushEllipsoid(joint, { center: r0, radii: [0.024, 0.024, 0.024] });
          pushBeam(joint, r0, elbow, [0.028, 0.028], [0.02, 0.02]);
          if (hi) pushEllipsoid(accent, { center: elbow, radii: [0.022, 0.022, 0.022] });
          pushBeam(accent, elbow, tip, [0.02, 0.02], [0.005, 0.005]);
        }
      }
      break;
    }

    case 'casco_tartaruga': {
      // Grande carapaça hexagonal blindada nas costas com placas em relevo.
      pushEllipsoid(accent, { center: [0, -0.04, -0.175], radii: [0.225, 0.215, 0.115], exponent: 0.65 });
      pushCylinder(sketch.regions.placa, { center: [0, -0.04, -0.245], length: 0.05, radiusBottom: 0.145, radiusTop: 0.105, sides: 6, axis: 'z' });
      if (hi) {
        for (const dy of [-0.11, 0.05]) {
          pushBox(joint, [0, dy, -0.235], [0.22, 0.024, 0.036]);
        }
      }
      break;
    }

    case 'asas_dragao': {
      // Asas dracônicas angulares dentro de |x| <= 0.288 + cauda blindada curta na base.
      for (const side of [-1, 1]) {
        const r0: Vec3 = [side * (edge * 0.54), 0.052, -0.09];
        const crest: Vec3 = [side * 0.172, 0.155, -0.17];
        const tip: Vec3 = [side * 0.252, 0.072, -0.25];
        const low: Vec3 = [side * 0.205, -0.23, -0.22];
        pushBeam(joint, r0, crest, [0.032, 0.024], [0.022, 0.018]);
        pushBeam(joint, crest, tip, [0.022, 0.018], [0.01, 0.01]);
        pushBeam(accent, r0, low, [0.082, 0.018], [0.042, 0.014]);
        pushBeam(accent, crest, low, [0.084, 0.018], [0.044, 0.014]);
        pushBeam(accent, tip, [side * 0.23, -0.14, -0.245], [0.046, 0.016], [0.022, 0.012]);
      }
      pushBeam(sketch.regions.placa, [0, -0.12, -0.11], [0, -0.34, -0.44], [0.072, 0.062], [0.024, 0.022]);
      pushBeam(accent, [0, -0.34, -0.42], [0, -0.31, -0.472], [0.034, 0.028], [0.006, 0.006]);
      addPoint(sketch, 'cauda', [0, -0.34, -0.44], [0, 0, -1], true);
      break;
    }

    case 'cachecol_ninja': {
      // Duas bainhas cruzadas nas costas + cachecol aerodinâmico flutuando atrás.
      for (const side of [-1, 1]) {
        pushBeam(joint, [side * 0.13, 0.155, -0.13], [-side * 0.12, -0.24, -0.14], [0.026, 0.022], [0.02, 0.018]);
        pushBeam(accent, [side * 0.045, 0.085, -0.13], [side * 0.145, -0.44, -0.36], [0.072, 0.016], [0.042, 0.012]);
      }
      break;
    }
  }

  if (model.categoria !== 'nenhuma') {
    attachBackpackWeapon(sketch, options, packW);
  }

  if (level >= 2) {
    // Cravada diretamente na face traseira do casco principal da mochila (z = -0.135..-0.01) para nunca flutuar em caudas/asas.
    pushBox(sketch.regions.emissivo, [0, 0.06, -0.134], [packW * 0.4, 0.016, 0.014]);
  }
  addPoint(sketch, 'mochila', [0, 0, -0.14], [0, 0, -1], true);
}

/** Armas montadas na mochila/ombro (canhão, casulo de mísseis, óptico, escudo dorsal ou drone suporte), sempre dentro de z <= 0. */
function attachBackpackWeapon(sketch: PartSketch, options: BodyBuildOptions, packW: number): void {
  const { model } = options;
  const sideXPos = Math.min(0.21, packW * 0.5 + 0.065);

  if (model.categoria === 'canhao') {
    // Canhão pesado de ombro montado no topo direito da mochila (z = -0.36..-0.01, y = 0.08..0.175).
    pushBox(sketch.regions.junta, [sideXPos * 0.58, 0.085, -0.12], [sideXPos * 0.85, 0.065, 0.095]);
    pushBox(sketch.regions.placa, [sideXPos, 0.115, -0.22], [0.088, 0.088, 0.22]);
    pushCylinder(sketch.regions.junta, {
      center: [sideXPos, 0.12, -0.14],
      length: 0.25,
      radiusBottom: 0.032,
      radiusTop: 0.036,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    pushCylinder(sketch.regions.acento, {
      center: [sideXPos, 0.12, -0.025],
      length: 0.036,
      radiusBottom: 0.042,
      radiusTop: 0.038,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    addPoint(sketch, 'saida_disparo', [sideXPos, 0.12, -0.006], [0, 0, 1]);
    return;
  }

  if (model.categoria === 'explosivo') {
    const tubes = Math.max(2, Math.min(8, model.municao || 6));
    const perSide = Math.ceil(tubes / 2);
    let idx = 0;
    for (const side of [-1, 1]) {
      const px = side * sideXPos;
      pushBox(sketch.regions.junta, [side * (sideXPos * 0.56), 0.075, -0.11], [sideXPos * 0.82, 0.06, 0.085]);
      pushBox(sketch.regions.placa, [px, 0.105, -0.135], [0.11, 0.118, 0.16]);
      for (let t = 0; t < perSide; t += 1) {
        if (idx >= tubes) break;
        idx += 1;
        const row = Math.floor(t / 2);
        const col = t % 2;
        const tx = px + (perSide === 1 ? 0 : (col - 0.5) * 0.042);
        const ty = 0.085 + row * 0.042;
        pushCylinder(sketch.regions.acento, {
          center: [tx, ty, -0.042],
          length: 0.044,
          radiusBottom: 0.015,
          radiusTop: 0.015,
          sides: sides(sketch, 8),
          axis: 'z',
        });
        addPoint(sketch, `tubo_missil_${idx}`, [tx, ty, -0.015], [0, 0, 1]);
      }
    }
    return;
  }

  if (model.categoria === 'optico') {
    pushBox(sketch.regions.junta, [sideXPos * 0.56, 0.08, -0.11], [sideXPos * 0.8, 0.056, 0.085]);
    pushCylinder(sketch.regions.placa, {
      center: [sideXPos, 0.118, -0.15],
      length: 0.24,
      radiusBottom: 0.032,
      radiusTop: 0.036,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    pushCylinder(sketch.regions.acento, {
      center: [sideXPos, 0.118, -0.04],
      length: 0.032,
      radiusBottom: 0.042,
      radiusTop: 0.04,
      sides: sides(sketch, 10),
      axis: 'z',
    });
    pushCylinder(sketch.regions.emissivo, {
      center: [sideXPos, 0.118, -0.02],
      length: 0.024,
      radiusBottom: 0.024,
      radiusTop: 0.026,
      sides: sides(sketch, 8),
      axis: 'z',
    });
    addPoint(sketch, 'emissor', [sideXPos, 0.118, -0.008], [0, 0, 1]);
    return;
  }

  if (model.categoria === 'defesa') {
    for (const side of [-1, 1]) {
      const sx = side * Math.min(0.245, packW * 0.5 + 0.095);
      pushBox(sketch.regions.junta, [side * (packW * 0.5 + 0.02), 0.02, -0.1], [0.09, 0.075, 0.06]);
      pushFrustum(sketch.regions.placa, {
        center: [sx, 0.0, -0.11],
        length: 0.29,
        bottom: [0.048, 0.14],
        top: [0.056, 0.165],
      });
      pushBox(sketch.regions.acento, [sx, 0.0, -0.18], [0.036, 0.16, 0.028]);
    }
    addPoint(sketch, 'centro_escudo', [0, 0.0, -0.22], [0, 0, -1]);
    return;
  }

  if (model.categoria === 'suporte') {
    pushBox(sketch.regions.junta, [sideXPos * 0.54, 0.08, -0.11], [sideXPos * 0.78, 0.055, 0.08]);
    pushCylinder(sketch.regions.placa, { center: [sideXPos, 0.09, -0.14], length: 0.14, radiusBottom: 0.042, radiusTop: 0.046, sides: sides(sketch, 10) });
    pushCylinder(sketch.regions.acento, { center: [sideXPos, 0.152, -0.14], length: 0.026, radiusBottom: 0.068, radiusTop: 0.052, sides: sides(sketch, 12) });
    pushEllipsoid(sketch.regions.emissivo, { center: [sideXPos, 0.165, -0.14], radii: [0.024, 0.012, 0.024] });
    addPoint(sketch, 'ferramenta', [sideXPos, 0.175, -0.14], [0, 1, 0]);
  }
}
