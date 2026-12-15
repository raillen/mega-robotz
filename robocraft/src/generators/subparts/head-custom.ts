// Gerador procedural de cabeça sub-personalizável (crânio, 0–8 olhos, boca/bico/quelíceras/tromba,
// chifres/galhada/pinças, orelhas/antenas e crista de galinha/moicano/juba/gola/pluma).
// Toda subpeça entra >= 8 mm no crânio para garantir zero partes flutuantes.

import {
  pushArmorSubplate,
  pushBoltRow,
  pushCurvedLoft,
  pushHydraulicPiston,
  pushJointDrum,
  pushOpticLens,
  pushSculptedFeather,
  pushVentGrille,
} from '../../core/geometry/mecha-details.ts';
import { pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { HeadCustom } from '../../model/customization.ts';
import { motif } from '../../model/motifs.ts';
import { addPoint, frontZ as surfaceFrontZ, sides, sideX, topY, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from '../parts/body.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function buildCustomHead(sketch: PartSketch, options: BodyBuildOptions, head: HeadCustom): void {
  const m = motif(options.model.familia);
  const r = sketch.regions;
  const hi = sketch.lod < 2;

  // Pescoço mecânico cravado na base do crânio + cabos hidráulicos laterais (LOD0).
  pushCylinder(r.junta, { center: [0, 0.036, 0], length: 0.074, radiusBottom: 0.046, radiusTop: 0.042, sides: sides(sketch, 12) });
  if (hi) {
    pushCylinder(r.acento, { center: [0, 0.046, -0.004], length: 0.022, radiusBottom: 0.056, radiusTop: 0.052, sides: sides(sketch, 12) });
  }
  if (sketch.lod === 0) {
    for (const side of [-1, 1]) {
      pushHydraulicPiston(sketch, [side * 0.036, 0.008, -0.012], [side * 0.044, 0.068, -0.004], 0.007);
    }
  }

  // 1. Forma do crânio
  let skullW = m.esguio ? 0.23 : 0.258;
  let skullD = m.esguio ? 0.24 : 0.26;
  const skullBottom = 0.052;
  let skullTop = 0.258;

  const cranio = head.cranio;
  const isAnimalSkull = cranio === 'lobo' || cranio === 'tubarao' || cranio === 'aguia' || cranio === 'dragao';
  let integratedMouth = false;
  let integratedFinsOrEars = false;

  if (cranio === 'redondo') {
    skullW = 0.252;
    skullD = 0.252;
    skullTop = 0.268;
    pushEllipsoid(r.placa, { center: [0, (skullBottom + skullTop) / 2, 0], radii: [skullW / 2, (skullTop - skullBottom) / 2, skullD / 2], exponent: 0.92 });
  } else if (cranio === 'quadrado') {
    skullW = 0.262;
    skullD = 0.252;
    skullTop = 0.262;
    pushFrustum(r.placa, { center: [0, (skullBottom + skullTop) / 2, 0], length: skullTop - skullBottom, bottom: [skullW * 0.9, skullD * 0.9], top: [skullW, skullD] });
    if (hi) {
      pushBox(r.acento, [0, skullTop - 0.014, 0.006], [skullW * 0.82, 0.026, skullD * 0.84]);
    }
  } else if (cranio === 'lobo') {
    // Crânio de LOBO autêntico (silhueta canina predatória estilo Zoids Command Wolf / Liger):
    // caixa craniana estreita inclinada -> ponte nasal longa e afunilada -> focinho canino com trufa escura ->
    // mandíbula inferior articulada com caninos -> placas de pelagem/juba lateral varridas para trás!
    skullW = 0.214;
    skullD = 0.268;
    skullTop = 0.236;
    integratedMouth = true;
    // Base craniana soldada ao pescoço (garante conexão estrutural 100% rígida em todos os LODs)
    pushCylinder(r.junta, { center: [0, 0.096, -0.012], length: 0.076, radiusBottom: 0.044, radiusTop: 0.058, sides: sides(sketch, 10) });
    // Caixa craniana canina (mais larga atrás, afinando para a testa)
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.146, -0.118],
        [0, 0.156, -0.042],
        [0, 0.15, 0.036],
        [0, 0.136, 0.102],
      ],
      radii: [
        [0.068, 0.058],
        [0.104, 0.082],
        [0.092, 0.072],
        [0.056, 0.044],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 14 : 8,
      exponent: 0.68,
    });
    // Focinho canino alongado e afilado projetado para frente
    pushFrustum(r.placa, {
      center: [0, 0.128, 0.146],
      length: 0.148,
      axis: 'z',
      bottom: [0.118, 0.066],
      top: [0.056, 0.04],
    });
    // Ponte nasal angulosa em destaque (da testa até a ponta do focinho)
    pushBeam(r.acento, [0, 0.184, 0.048], [0, 0.145, 0.214], [0.042, 0.018], [0.024, 0.014]);
    // Trufa (nariz de lobo escuro trapezoidal na ponta do focinho)
    pushFrustum(r.junta, {
      center: [0, 0.134, 0.222],
      length: 0.024,
      axis: 'z',
      bottom: [0.048, 0.028],
      top: [0.036, 0.02],
    });
    // Mandíbula inferior articulada + cavidade bucal escura
    pushFrustum(r.junta, {
      center: [0, 0.084, 0.122],
      length: 0.138,
      axis: 'z',
      bottom: [0.092, 0.03],
      top: [0.044, 0.02],
    });
    pushFrustum(r.placa, {
      center: [0, 0.072, 0.13],
      length: 0.118,
      axis: 'z',
      bottom: [0.076, 0.02],
      top: [0.038, 0.015],
    });
    // Presas caninas superiores + inferiores visíveis de perfil
    for (const side of [-1, 1]) {
      pushBeam(r.acento, [side * 0.028, 0.106, 0.184], [side * 0.026, 0.074, 0.19], [0.011, 0.011], [0.002, 0.002]);
      if (hi) {
        pushBeam(r.acento, [side * 0.034, 0.104, 0.148], [side * 0.032, 0.084, 0.15], [0.008, 0.008], [0.002, 0.002]);
        pushBeam(r.acento, [side * 0.022, 0.088, 0.172], [side * 0.021, 0.106, 0.174], [0.008, 0.008], [0.002, 0.002]);
      }
      // Sobrancelha lupina agressiva em V inclinado sobre os olhos
      pushBeam(r.placa, [side * 0.016, 0.168, 0.082], [side * 0.094, 0.196, 0.024], [0.024, 0.02], [0.018, 0.018]);
      // Placas de pelagem lateral da bochecha (wolf cheek ruff — assinatura visual imediata de lobo!)
      pushBeam(r.placa, [side * 0.082, 0.13, 0.032], [side * 0.148, 0.142, -0.058], [0.034, 0.022], [0.006, 0.008]);
      pushBeam(r.acento, [side * 0.078, 0.102, 0.026], [side * 0.142, 0.092, -0.064], [0.03, 0.02], [0.005, 0.007]);
      if (sketch.lod === 0) {
        pushBeam(r.placa, [side * 0.068, 0.082, 0.014], [side * 0.122, 0.062, -0.066], [0.024, 0.018], [0.004, 0.006]);
      }
    }
  } else if (cranio === 'tubarao') {
    // Crânio de TUBARÃO autêntico: rostro hidrodinâmico em cunha saliente + boca recuada por baixo
    // com fileira de dentes triangulares serrilhados + 3 fendas branquiais laterais + barbatana dorsal integrada!
    skullW = 0.228;
    skullD = 0.32;
    skullTop = 0.224;
    integratedMouth = true;
    integratedFinsOrEars = true;
    pushCylinder(r.junta, { center: [0, 0.096, -0.01], length: 0.076, radiusBottom: 0.046, radiusTop: 0.062, sides: sides(sketch, 10) });
    // Corpo craniano hidrodinâmico em torpedo/cunha apontando para +Z (rostro saliente acima da boca!)
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.148, -0.135],
        [0, 0.158, -0.04],
        [0, 0.156, 0.06],
        [0, 0.148, 0.155],
        [0, 0.138, 0.232],
      ],
      radii: [
        [0.072, 0.062],
        [0.112, 0.076],
        [0.104, 0.064],
        [0.068, 0.038],
        [0.016, 0.014],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 16 : 8,
      exponent: 0.72,
    });
    // Cavidade bucal escura recuada SOB o rostro (característica anatômica nº 1 do tubarão!)
    pushFrustum(r.junta, {
      center: [0, 0.104, 0.078],
      length: 0.132,
      axis: 'z',
      bottom: [0.152, 0.052],
      top: [0.098, 0.032],
    });
    // Mandíbula inferior curva e recuada (fica atrás da ponta do rostro)
    pushFrustum(r.placa, {
      center: [0, 0.076, 0.07],
      length: 0.118,
      axis: 'z',
      bottom: [0.134, 0.028],
      top: [0.082, 0.02],
    });
    // Fileira de dentes triangulares de tubarão ao longo do arco da mandíbula superior e inferior
    const toothXs = [-0.048, -0.026, 0, 0.026, 0.048];
    for (const tx of toothXs) {
      const tz = 0.148 - Math.abs(tx) * 0.95;
      pushBeam(r.acento, [tx, 0.118, tz], [tx * 0.94, 0.094, tz + 0.003], [0.013, 0.009], [0.0015, 0.0015]);
      if (hi && Math.abs(tx) < 0.04) {
        pushBeam(r.acento, [tx + 0.012, 0.082, tz - 0.008], [tx + 0.011, 0.102, tz - 0.006], [0.01, 0.008], [0.0015, 0.0015]);
      }
    }
    // 3 fendas branquiais inclinadas em cada lateral da bochecha/pescoço
    for (const side of [-1, 1]) {
      for (let g = 0; g < 3; g += 1) {
        const gz = -0.018 - g * 0.028;
        const gx = side * (0.102 - g * 0.009);
        pushBeam(r.junta, [gx, 0.162, gz + 0.006], [gx - side * 0.006, 0.104, gz - 0.008], [0.014, 0.01], [0.012, 0.008]);
        if (sketch.lod === 0) {
          pushBeam(r.acento, [gx + side * 0.004, 0.16, gz + 0.012], [gx - side * 0.002, 0.106, gz - 0.002], [0.006, 0.005], [0.005, 0.004]);
        }
      }
      // Crista orbital lateral sobre os olhos de tubarão
      pushBeam(r.placa, [side * 0.068, 0.172, 0.112], [side * 0.112, 0.174, 0.025], [0.022, 0.018], [0.022, 0.018]);
    }
    // Barbatana dorsal de tubarão varrida para trás diretamente integrada à espinha do crânio
    if (head.crista === 'padrao' || head.crista === 'nenhuma') {
      pushBeam(r.placa, [0, 0.206, 0.032], [0, 0.308, -0.056], [0.024, 0.112], [0.014, 0.062]);
      pushBeam(r.acento, [0, 0.296, -0.052], [0, 0.368, -0.125], [0.014, 0.058], [0.004, 0.014]);
      if (hi) {
        pushBox(r.junta, [0, 0.214, -0.008], [0.032, 0.024, 0.115]);
      }
    }
  } else if (cranio === 'aguia') {
    // Crânio de ÁGUIA / FALCÃO autêntico: casco aerodinâmico estreito + sobrancelha feroz projetada +
    // bico adunco profundo com cera nasal + plumas aerodinâmicas varridas nas têmporas e nuca!
    skullW = 0.198;
    skullD = 0.248;
    skullTop = 0.246;
    integratedMouth = true;
    integratedFinsOrEars = true;
    pushCylinder(r.junta, { center: [0, 0.098, -0.012], length: 0.08, radiusBottom: 0.044, radiusTop: 0.054, sides: sides(sketch, 10) });
    pushCurvedLoft(r.placa, {
      points: [
        [0, 0.156, -0.118],
        [0, 0.162, -0.032],
        [0, 0.154, 0.048],
        [0, 0.144, 0.105],
      ],
      radii: [
        [0.064, 0.06],
        [0.096, 0.084],
        [0.086, 0.072],
        [0.052, 0.048],
      ],
      subdivisions: hi ? 3 : 1,
      segments: hi ? 14 : 8,
      exponent: 0.78,
    });
    // Cera nasal na raiz do bico + bico de águia fortemente adunco
    pushFrustum(r.junta, {
      center: [0, 0.144, 0.118],
      length: 0.038,
      axis: 'z',
      bottom: [0.072, 0.046],
      top: [0.056, 0.036],
    });
    if (hi) {
      pushCurvedLoft(r.acento, {
        points: [
          [0, 0.146, 0.108],
          [0, 0.142, 0.172],
          [0, 0.114, 0.212],
          [0, 0.074, 0.204],
        ],
        radii: [
          [0.034, 0.028],
          [0.024, 0.024],
          [0.013, 0.016],
          [0.0025, 0.003],
        ],
        subdivisions: 3,
        segments: 10,
        exponent: 0.62,
      });
    } else {
      pushBeam(r.acento, [0, 0.146, 0.108], [0, 0.076, 0.204], [0.064, 0.048], [0.006, 0.006]);
    }
    // Mandíbula inferior curta do bico encaixada sob a curva superior
    pushBeam(r.junta, [0, 0.108, 0.095], [0, 0.094, 0.174], [0.048, 0.024], [0.006, 0.006]);
    // Sobrancelhas ferozes de rapina + plumas laterais aerodinâmicas varridas para trás
    for (const side of [-1, 1]) {
      pushBeam(r.placa, [side * 0.012, 0.168, 0.112], [side * 0.092, 0.194, 0.024], [0.024, 0.02], [0.018, 0.016]);
      pushBeam(r.acento, [side * 0.084, 0.166, 0.012], [side * 0.132, 0.188, -0.108], [0.026, 0.016], [0.004, 0.008]);
      pushBeam(r.placa, [side * 0.076, 0.128, -0.002], [side * 0.12, 0.138, -0.114], [0.024, 0.015], [0.004, 0.007]);
    }
    if (sketch.lod === 0) {
      pushBeam(r.placa, [0, 0.218, -0.02], [0, 0.252, -0.138], [0.044, 0.02], [0.008, 0.01]);
    }
  } else if (cranio === 'dragao') {
    // Crânio de DRAGÃO autêntico: casco reptiliano angular blindado + focinho alongado com narinas em crista +
    // mandíbula serrilhada com presas + espinhos laterais de mandíbula + crista occipital!
    skullW = 0.232;
    skullD = 0.295;
    skullTop = 0.238;
    integratedMouth = true;
    pushCylinder(r.junta, { center: [0, 0.096, -0.014], length: 0.078, radiusBottom: 0.046, radiusTop: 0.064, sides: sides(sketch, 10) });
    pushFrustum(r.placa, {
      center: [0, 0.156, -0.032],
      length: 0.168,
      axis: 'z',
      bottom: [skullW * 0.86, 0.138],
      top: [skullW * 0.96, 0.124],
    });
    // Focinho dracônico angular com crista nasal
    pushFrustum(r.placa, {
      center: [0, 0.134, 0.122],
      length: 0.158,
      axis: 'z',
      bottom: [skullW * 0.68, 0.076],
      top: [skullW * 0.42, 0.046],
    });
    // Crista nasal serrilhada + narinas flamejantes elevadas na ponta
    pushBeam(r.acento, [0, 0.194, 0.01], [0, 0.164, 0.196], [0.034, 0.024], [0.02, 0.018]);
    for (const side of [-1, 1]) {
      pushBox(r.acento, [side * 0.032, 0.158, 0.184], [0.02, 0.022, 0.036]);
      pushBox(r.junta, [side * 0.036, 0.156, 0.196], [0.012, 0.012, 0.012]);
      // Arcada supraorbital dracônica pesada
      pushBeam(r.acento, [side * 0.024, 0.182, 0.088], [side * 0.106, 0.204, -0.018], [0.026, 0.022], [0.022, 0.02]);
      // Espinhos de bochecha/mandíbula ancorados internamente no crânio e varridos para trás
      pushBeam(r.acento, [side * 0.072, 0.128, 0.018], [side * 0.154, 0.122, -0.084], [0.028, 0.022], [0.004, 0.004]);
      pushBeam(r.placa, [side * 0.056, 0.104, 0.016], [side * 0.142, 0.076, -0.08], [0.026, 0.02], [0.004, 0.004]);
    }
    // Mandíbula inferior blindada + fileira de presas reptilianas
    pushFrustum(r.junta, {
      center: [0, 0.086, 0.112],
      length: 0.146,
      axis: 'z',
      bottom: [skullW * 0.56, 0.034],
      top: [skullW * 0.34, 0.022],
    });
    pushFrustum(r.placa, {
      center: [0, 0.072, 0.118],
      length: 0.126,
      axis: 'z',
      bottom: [skullW * 0.46, 0.022],
      top: [skullW * 0.3, 0.016],
    });
    for (const side of [-1, 1]) {
      pushBeam(r.acento, [side * 0.034, 0.108, 0.172], [side * 0.032, 0.076, 0.178], [0.013, 0.013], [0.002, 0.002]);
      if (hi) {
        pushBeam(r.acento, [side * 0.044, 0.106, 0.132], [side * 0.042, 0.082, 0.135], [0.01, 0.01], [0.002, 0.002]);
      }
    }
  } else if (cranio === 'focinho') {
    skullW = 0.24;
    skullD = 0.275;
    skullTop = 0.248;
    // Crânio lupino/felino estilo Zoids Liger: cúpula craniana + mandíbula superior + mandíbula inferior + bochechas aladas!
    pushEllipsoid(r.placa, { center: [0, 0.154, -0.014], radii: [skullW / 2, 0.095, skullD * 0.48], exponent: 0.7 });
    pushFrustum(r.placa, { center: [0, 0.124, 0.104], length: 0.135, axis: 'z', bottom: [skullW * 0.68, 0.072], top: [skullW * 0.4, 0.048] });
    // Mandíbula inferior mecânica articulada (dá leitura imediata de boca/focinho de fera!)
    pushFrustum(r.junta, { center: [0, 0.088, 0.095], length: 0.115, axis: 'z', bottom: [skullW * 0.56, 0.036], top: [skullW * 0.34, 0.024] });
    pushBox(r.junta, [0, 0.138, 0.165], [skullW * 0.24, 0.024, 0.02]);
    if (sketch.lod === 0) {
      // Ponte nasal chanfrada + narinas + presas frontais + barbatanas laterais de bochecha (Zoids Liger!)
      pushArmorSubplate(r.acento, [0, 0.16, 0.102], [skullW * 0.34, 0.022, 0.096], 0.72, 'y');
      for (const side of [-1, 1]) {
        pushBeam(
          r.acento,
          [side * 0.036, 0.106, 0.145],
          [side * 0.032, 0.078, 0.152],
          [0.012, 0.012],
          [0.0025, 0.0025],
        );
        // Barbatanas laterais de bochecha varridas para trás
        pushBeam(
          r.acento,
          [side * skullW * 0.44, 0.112, 0.042],
          [side * (skullW * 0.64), 0.092, -0.042],
          [0.028, 0.018],
          [0.006, 0.008],
        );
      }
    }
  } else if (cranio === 'bico') {
    skullW = 0.214;
    skullD = 0.238;
    skullTop = 0.252;
    pushEllipsoid(r.placa, { center: [0, 0.152, -0.004], radii: [skullW / 2, 0.098, skullD / 2], exponent: 0.85 });
  } else if (cranio === 'aracnideo') {
    skullW = 0.268;
    skullD = 0.23;
    skullTop = 0.215;
    pushEllipsoid(r.placa, { center: [0, 0.134, 0], radii: [skullW / 2, 0.078, skullD / 2], exponent: 0.68 });
    if (hi) {
      pushFrustum(r.acento, { center: [0, 0.184, -0.01], length: 0.036, bottom: [skullW * 0.72, skullD * 0.68], top: [skullW * 0.52, skullD * 0.48] });
    }
  } else if (cranio === 'torre') {
    skullW = 0.272;
    skullD = 0.278;
    skullTop = 0.212;
    pushFrustum(r.placa, { center: [0, 0.132, -0.006], length: 0.156, bottom: [skullW, skullD], top: [skullW * 0.84, skullD * 0.82] });
    pushCylinder(r.junta, { center: [0, 0.208, -0.02], length: 0.024, radiusBottom: 0.064, radiusTop: 0.056, sides: sides(sketch, 14) });
    if (sketch.lod === 0) {
      pushOpticLens(sketch, [0.064, 0.21, 0.044], 0.015, 0.02, 'z', 1);
      pushVentGrille(sketch, [0, 0.145, -skullD * 0.46], [0.11, 0.052, 0.024], 'z', 3);
    }
  } else {
    // Crânio padrão esculpido estilo Medabots (orgânico-mecha: maxilar afilado -> bochechas -> têmporas -> cúpula aerodinâmica!)
    const domeBase = skullBottom + (skullTop - skullBottom) * 0.5;
    const hSpan = skullTop - skullBottom;
    if (sketch.lod < 2) {
      pushCurvedLoft(r.placa, {
        points: [
          [0, skullBottom + 0.004, 0.012],
          [0, skullBottom + hSpan * 0.34, 0.006],
          [0, domeBase + 0.008, -0.002],
          [0, skullBottom + hSpan * 0.82, -0.014],
          [0, skullTop, -0.018],
        ],
        radii: [
          [skullW * 0.32, skullD * 0.35],
          [skullW * 0.46, skullD * 0.47],
          [skullW * 0.5, skullD * 0.5],
          [skullW * 0.42, skullD * 0.44],
          [skullW * 0.14, skullD * 0.16],
        ],
        subdivisions: sketch.lod === 0 ? 3 : 2,
        segments: sketch.lod === 0 ? 18 : 12,
        exponent: 0.78,
      });
      pushEllipsoid(r.placa, {
        center: [0, domeBase + 0.006, -0.008],
        radii: [skullW * 0.49, (skullTop - domeBase) * 0.96, skullD * 0.49],
        dome: true,
        exponent: 0.78,
      });
    } else {
      pushFrustum(r.placa, {
        center: [0, (skullBottom + domeBase + 0.022) / 2, 0],
        length: domeBase + 0.022 - skullBottom,
        bottom: [skullW * 0.76, skullD * 0.82],
        top: [skullW, skullD],
      });
      pushEllipsoid(r.placa, {
        center: [0, domeBase, -0.004],
        radii: [skullW / 2, skullTop - domeBase, skullD / 2 + 0.004],
        dome: true,
        exponent: 0.74,
      });
    }
  }

  const visorY =
    cranio === 'tubarao'
      ? 0.156
      : cranio === 'lobo' || cranio === 'dragao'
        ? 0.166
        : cranio === 'aguia'
          ? 0.162
          : skullBottom + (skullTop - skullBottom) * 0.54;
  const faceAt = (x: number, y: number): number => surfaceFrontZ(sketch, x, y, skullD / 2, ['placa']) - 0.006;
  const frontZ = faceAt(0, visorY);

  // Detalhes mecânicos universais de capacete Medabots no crânio (LOD0):
  // omitidos nos crânios animais puros (lobo/tubarão/águia/dragão) para preservar a silhueta orgânica da espécie!
  if (sketch.lod === 0 && !isAnimalSkull) {
    // Placa occipital curva na nuca (dá profundidade vista por trás)
    pushEllipsoid(r.acento, { center: [0, visorY - 0.008, -skullD * 0.44], radii: [skullW * 0.3, 0.044, 0.022], exponent: 0.72 });
    pushVentGrille(sketch, [0, skullBottom + 0.042, -skullD * 0.44], [skullW * 0.34, 0.034, 0.022], 'z', 2);
    // Cavidade facial escura recuada no visor (cria sombra e destaca os olhos expressivos!)
    if (cranio !== 'bico' && cranio !== 'aracnideo') {
      pushEllipsoid(r.junta, {
        center: [0, visorY - 0.002, frontZ - 0.014],
        radii: [skullW * 0.42, 0.034, 0.03],
        exponent: 0.72,
      });
    }
    // Bochechas aerodinâmicas curvas + respiros laterais
    if (cranio !== 'bico') {
      for (const side of [-1, 1]) {
        const sx = sideX(sketch, side, skullBottom + 0.052, 0.022, side * skullW * 0.46, ['placa']);
        pushVentGrille(sketch, [sx - side * 0.004, skullBottom + 0.052, 0.022], [0.018, 0.03, 0.042], 'x', 2);
        if (cranio !== 'focinho' && cranio !== 'aracnideo') {
          const gz = faceAt(side * skullW * 0.32, skullBottom + 0.052) + 0.004;
          pushCurvedLoft(r.placa, {
            points: [
              [sx - side * 0.006, visorY + 0.022, -0.018],
              [sx - side * 0.008, skullBottom + 0.058, 0.028],
              [side * skullW * 0.28, skullBottom + 0.034, gz + 0.006],
              [side * skullW * 0.16, skullBottom + 0.014, gz + 0.008],
            ],
            radii: [
              [0.015, 0.024],
              [0.018, 0.028],
              [0.017, 0.022],
              [0.013, 0.015],
            ],
            subdivisions: 2,
            segments: 8,
            exponent: 0.72,
          });
        }
      }
    }
    // Sobrancelha blindada curva em V agressivo sobre o visor + gema sensora frontal
    if (cranio !== 'aracnideo' && cranio !== 'bico') {
      for (const side of [-1, 1]) {
        pushCurvedLoft(r.placa, {
          points: [
            [0, visorY + 0.024, frontZ + 0.026],
            [side * skullW * 0.24, visorY + 0.04, frontZ + 0.012],
            [side * skullW * 0.44, visorY + 0.046, frontZ - 0.014],
          ],
          radii: [
            [0.017, 0.018],
            [0.018, 0.019],
            [0.014, 0.017],
          ],
          subdivisions: 2,
          segments: 8,
          exponent: 0.68,
        });
      }
      pushArmorSubplate(r.acento, [0, visorY + 0.052, frontZ + 0.012], [skullW * 0.24, 0.026, 0.024], 0.74, 'z');
      pushBox(r.emissivo, [0, visorY + 0.052, frontZ + 0.025], [skullW * 0.1, 0.012, 0.008]);
    }
  }

  // 2. Olhos (0, 1 ciclope, 2, 3, 4, 6 ou 8 aranha; formas visor, redondo, fenda, composto, pedúnculo)
  const resolvedEyeCount = head.olhosQtd === 'padrao' ? (m.olhos === 'monoolho' ? 1 : 2) : Number(head.olhosQtd);
  const resolvedEyeShape =
    head.olhosForma === 'padrao'
      ? cranio === 'lobo' || cranio === 'tubarao' || cranio === 'dragao'
        ? 'fenda'
        : m.olhos === 'visor'
          ? 'visor'
          : m.olhos === 'fenda'
            ? 'fenda'
            : m.olhos === 'olhos_compostos'
              ? 'composto'
              : 'redondo'
      : head.olhosForma;

  const eyeScale = head.olhosTamanho;
  const eyeSpread = head.olhosAbertura;
  const lateralPredator = cranio === 'bico' || cranio === 'tubarao' || cranio === 'aguia';
  const eyeZ =
    cranio === 'tubarao' && resolvedEyeCount === 2
      ? buildSharkEyes(sketch, visorY, eyeScale)
      : buildCustomEyes(sketch, resolvedEyeCount, resolvedEyeShape, skullW, visorY, frontZ, eyeScale, eyeSpread, lateralPredator, faceAt);
  addPoint(sketch, 'olho', [0, visorY, eyeZ], [0, 0, 1]);

  // 3. Boca / Bico / Mandíbula / Quelíceras / Tromba
  // Crânios animais já esculpem sua própria mandíbula/bico anatômico; evita sobrepor grade ou bico duplicado!
  const skipDuplicateMouth =
    integratedMouth &&
    (head.boca === 'padrao' ||
      head.boca === 'nenhuma' ||
      (cranio === 'aguia' && head.boca === 'bico_rapina') ||
      ((cranio === 'lobo' || cranio === 'tubarao' || cranio === 'dragao') && (head.boca === 'presas' || head.boca === 'mandibula')));
  if (!skipDuplicateMouth) {
    const mouth = head.boca === 'padrao' ? (m.mascara === 'bico' ? 'bico_rapina' : m.mascara === 'mandibula' ? 'mandibula' : 'grade') : head.boca;
    buildCustomMouth(sketch, mouth, skullW, skullBottom, visorY, faceAt);
  }

  // 4. Chifres / Antenas / Galhada
  const horn =
    head.chifre === 'padrao'
      ? cranio === 'dragao'
        ? 'curvo'
        : cranio === 'lobo' || cranio === 'tubarao' || cranio === 'aguia'
          ? 'nenhum'
          : m.coroa === 'chifre'
            ? 'besouro'
            : m.coroa === 'pincas'
              ? 'pincas'
              : m.coroa === 'chifres_curvos'
                ? 'curvo'
                : 'nenhum'
      : head.chifre;
  buildCustomHorns(sketch, horn, head.chifreTamanho, skullW, skullD, skullTop, frontZ);

  // 5. Orelhas / Antenas laterais (nunca cola discos redondos de fone em tubarão/águia/dragão!)
  const ear =
    head.orelha === 'padrao'
      ? cranio === 'lobo'
        ? 'pontuda'
        : integratedFinsOrEars || cranio === 'dragao'
          ? 'nenhuma'
          : m.coroa === 'orelhas'
            ? 'pontuda'
            : m.coroa === 'antenas'
              ? 'antena'
              : 'redonda'
      : head.orelha;
  buildCustomEars(sketch, ear, skullW, visorY, skullTop);

  // 6. Crista / Juba / Gola / Pluma / Crista de galinha
  const crest =
    head.crista === 'padrao'
      ? isAnimalSkull
        ? 'nenhuma'
        : m.coroa === 'crista'
          ? 'moicano'
          : m.coroa === 'pluma'
            ? 'pluma'
            : 'nenhuma'
      : head.crista;
  buildCustomCrest(sketch, crest, skullW, skullD, skullTop, visorY);

  addPoint(sketch, 'nuca', [0, visorY, -skullD / 2], [0, 0, -1], true);
}

/** Olhos laterais-frontais de tubarão profundamente embutidos sob a crista orbital do rostro. */
function buildSharkEyes(sketch: PartSketch, visorY: number, eyeScale: number): number {
  const glow = sketch.regions.emissivo;
  const dark = sketch.regions.junta;
  const s = clamp(eyeScale, 0.7, 1.45);
  for (const side of [-1, 1]) {
    // Órbita escura lateral-frontal acompanhando a cunha hidrodinâmica do tubarão
    pushBeam(dark, [side * 0.068, visorY - 0.004, 0.118], [side * 0.104, visorY + 0.008, 0.048], [0.022 * s, 0.018 * s], [0.016 * s, 0.015 * s]);
    // Lente feroz inclinada de predador marinho
    pushBeam(glow, [side * 0.072, visorY - 0.003, 0.116], [side * 0.106, visorY + 0.008, 0.056], [0.014 * s, 0.013 * s], [0.009 * s, 0.01 * s]);
  }
  return 0.132;
}

function buildCustomEyes(
  sketch: PartSketch,
  count: number,
  shape: Exclude<HeadCustom['olhosForma'], 'padrao'>,
  skullW: number,
  visorY: number,
  frontZ: number,
  eyeScale: number,
  spread: number,
  lateralBird: boolean,
  faceAt: (x: number, y: number) => number,
): number {
  const glow = sketch.regions.emissivo;
  const dark = sketch.regions.junta;
  const hi = sketch.lod < 2;

  if (count === 0) {
    // Sensor cego blindado (placa lisa com rebite central)
    pushBox(dark, [0, visorY, frontZ + 0.004], [skullW * 0.56, 0.024, 0.014]);
    if (sketch.lod === 0) {
      pushBoltRow(sketch, [-skullW * 0.22, visorY, frontZ + 0.01], [skullW * 0.22, visorY, frontZ + 0.01], 3, 0.0045);
    }
    return frontZ + 0.012;
  }

  if (shape === 'visor' && count <= 2) {
    const vw = skullW * clamp(0.72 * spread, 0.4, 0.88);
    const vh = 0.034 * eyeScale;
    if (hi) {
      pushEllipsoid(dark, {
        center: [0, visorY, frontZ - 0.003],
        radii: [vw * 0.55, vh * 0.78, 0.024],
        exponent: 0.66,
      });
    }
    if (sketch.lod === 0) {
      const lx = -vw * 0.45;
      const rx = vw * 0.45;
      const sz = Math.min(frontZ + 0.006, faceAt(rx, visorY + 0.004) + 0.012);
      pushCurvedLoft(glow, {
        points: [
          [lx, visorY + 0.005, sz],
          [0, visorY - 0.002, frontZ + 0.016],
          [rx, visorY + 0.005, sz],
        ],
        radii: [
          [vh * 0.42, 0.01],
          [vh * 0.54, 0.013],
          [vh * 0.42, 0.01],
        ],
        subdivisions: 3,
        segments: 8,
        exponent: 0.68,
      });
      // Ponte nasal esculpida dividindo o visor
      pushFrustum(sketch.regions.placa, {
        center: [0, visorY + 0.004, frontZ + 0.019],
        length: vh + 0.012,
        bottom: [0.012, 0.012],
        top: [0.024, 0.016],
      });
    } else {
      pushBox(glow, [0, visorY, frontZ + 0.011], [vw, vh, 0.014]);
    }
    return frontZ + 0.02;
  }

  if (shape === 'pedunculo') {
    const pairs = Math.max(1, Math.min(2, Math.round(count / 2)));
    for (let p = 0; p < pairs; p += 1) {
      for (const side of [-1, 1]) {
        const bx = side * skullW * (0.2 + p * 0.14) * clamp(spread, 0.7, 1.3);
        const by = visorY + 0.032;
        const bz = faceAt(bx, by) - 0.006;
        const mid: Vec3 = [bx + side * 0.032, by + 0.042 * eyeScale, bz + 0.018];
        const tip: Vec3 = [bx + side * 0.045, by + 0.072 * eyeScale, bz + 0.035];
        pushCurvedLoft(dark, {
          points: [[bx, by - 0.012, bz], mid, tip],
          radii: [
            [0.01, 0.01],
            [0.0085, 0.0085],
            [0.008, 0.008],
          ],
          subdivisions: 2,
          segments: 8,
        });
        pushOpticLens(sketch, tip, 0.018 * eyeScale, 0.022 * eyeScale, 'z', 1);
      }
    }
    return frontZ + 0.045;
  }

  if (count === 1) {
    // Ciclope / mono-olho com trilho blindado + lente óptica multi-anel
    const r = 0.032 * eyeScale;
    pushBox(dark, [0, visorY, frontZ + 0.002], [skullW * 0.74, r * 2.15, 0.02]);
    pushOpticLens(sketch, [0, visorY, frontZ + 0.01], r, 0.022, 'z', 1);
    return frontZ + 0.024;
  }

  if (count >= 6) {
    // Cluster aracnídeo de 6 ou 8 olhos (par principal com lente multi-anel + laterais escalonados)
    const specs: readonly [number, number, number][] =
      count === 6
        ? [
            [-0.024, 0.006, 0.019],
            [0.024, 0.006, 0.019],
            [-0.056, 0.016, 0.014],
            [0.056, 0.016, 0.014],
            [-0.048, -0.012, 0.012],
            [0.048, -0.012, 0.012],
          ]
        : [
            [-0.022, 0.006, 0.019],
            [0.022, 0.006, 0.019],
            [-0.052, 0.016, 0.014],
            [0.052, 0.016, 0.014],
            [-0.078, 0.012, 0.011],
            [0.078, 0.012, 0.011],
            [-0.044, -0.014, 0.012],
            [0.044, -0.014, 0.012],
          ];
    for (let idx = 0; idx < specs.length; idx += 1) {
      const [dx, dy, rad] = specs[idx]!;
      const ex = clamp(dx * spread, -skullW * 0.44, skullW * 0.44);
      const ey = visorY + dy;
      const ez = faceAt(ex, ey);
      const r = rad * eyeScale;
      if (idx < 2) {
        pushOpticLens(sketch, [ex, ey, ez + 0.004], r, 0.018, 'z', 1);
      } else {
        if (hi) pushEllipsoid(dark, { center: [ex, ey, ez + 0.002], radii: [r * 1.24, r * 1.24, r * 0.9] });
        pushEllipsoid(glow, { center: [ex, ey, ez + 0.008], radii: [r, r, r * 0.85] });
      }
    }
    return frontZ + 0.022;
  }

  // 2, 3 ou 4 olhos
  const positions: Vec3[] = [];
  const halfX = clamp(skullW * 0.25 * spread, 0.028, skullW * 0.42);
  if (count === 2 && lateralBird) {
    // Olhos laterais ópticos de galinha / ave com arco superciliar
    for (const side of [-1, 1]) {
      const sx = sideX(sketch, side, visorY + 0.008, 0.032, side * skullW * 0.48, ['placa']);
      const r = 0.022 * eyeScale;
      pushOpticLens(sketch, [sx - side * 0.003, visorY + 0.008, 0.032], r, 0.02, 'x', side as 1 | -1);
      if (sketch.lod === 0) {
        pushBox(sketch.regions.acento, [sx - side * 0.002, visorY + 0.008 + r * 1.18, 0.032], [0.018, 0.01, r * 2.2]);
      }
    }
    return frontZ + 0.016;
  }
  positions.push([-halfX, visorY, 0], [halfX, visorY, 0]);
  if (count === 3) positions.push([0, visorY + 0.032, 0]);
  if (count === 4) {
    positions.push([-halfX * 0.85, visorY + 0.028, 0], [halfX * 0.85, visorY + 0.028, 0]);
  }

  for (const [ex, ey] of positions) {
    const ez = faceAt(ex, ey);
    const side = ex >= 0 ? 1 : -1;
    if (shape === 'fenda') {
      // Olho em amêndoa angulada estilo Medabots / Zoids (expressão intensa em vez de retângulo chapado!)
      const ew = 0.05 * eyeScale;
      const eh = 0.019 * eyeScale;
      const xIn = ex - side * ew * 0.44;
      const xOut = ex + side * ew * 0.48;
      const zIn = faceAt(xIn, ey - 0.004) + 0.011;
      const zOut = faceAt(xOut, ey + 0.008) + 0.01;
      if (hi) {
        pushBeam(dark, [xIn - side * 0.005, ey - 0.005, zIn - 0.005], [xOut + side * 0.005, ey + 0.009, zOut - 0.005], [eh * 1.45, 0.018], [eh * 1.15, 0.016]);
      }
      if (sketch.lod === 0) {
        pushCurvedLoft(glow, {
          points: [
            [xIn, ey - 0.005, zIn + 0.002],
            [ex, ey + 0.002, ez + 0.014],
            [xOut, ey + 0.01, zOut + 0.002],
          ],
          radii: [
            [eh * 0.46, 0.01],
            [eh * 0.68, 0.012],
            [eh * 0.34, 0.008],
          ],
          subdivisions: 2,
          segments: 8,
          exponent: 0.72,
        });
        // Pálpebra superior blindada acompanhando o ângulo
        pushBeam(sketch.regions.acento, [xIn - side * 0.003, ey + eh * 0.52, zIn + 0.003], [xOut, ey + eh * 0.96, zOut + 0.002], [0.011, 0.011], [0.008, 0.009]);
      } else {
        pushBeam(glow, [xIn, ey - 0.004, zIn], [xOut, ey + 0.009, zOut], [eh, 0.012], [eh * 0.65, 0.012]);
      }
    } else if (shape === 'composto') {
      const r = 0.034 * eyeScale;
      pushEllipsoid(dark, { center: [ex, ey, ez + 0.002], radii: [r * 1.16, r * 1.22, r * 0.76] });
      pushEllipsoid(glow, { center: [ex, ey, ez + 0.009], radii: [r, r * 1.08, r * 0.7], exponent: 0.72 });
      if (sketch.lod === 0) {
        pushBeam(sketch.regions.acento, [ex - side * r * 0.7, ey + r * 0.72, ez + 0.012], [ex + side * r * 0.85, ey + r * 1.05, ez + 0.008], [0.012, 0.012], [0.009, 0.01]);
      }
    } else {
      const r = 0.025 * eyeScale;
      pushOpticLens(sketch, [ex, ey, ez + 0.005], r, 0.021, 'z', 1);
      if (sketch.lod === 0 && ex !== 0) {
        // Sobrancelha expressiva leve acima do olho redondo (dá alma sem perder o estilo mecha!)
        pushBeam(sketch.regions.acento, [ex - side * r * 0.75, ey + r * 0.92, ez + 0.012], [ex + side * r * 0.85, ey + r * 1.18, ez + 0.008], [0.01, 0.01], [0.008, 0.009]);
      }
    }
  }
  return frontZ + 0.022;
}

function buildCustomMouth(
  sketch: PartSketch,
  mouth: Exclude<HeadCustom['boca'], 'padrao'>,
  skullW: number,
  skullBottom: number,
  visorY: number,
  faceAt: (x: number, y: number) => number,
): void {
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const mouthY = skullBottom + 0.042;
  const fz = faceAt(0, mouthY);

  switch (mouth) {
    case 'nenhuma':
      return;
    case 'grade': {
      pushFrustum(r.junta, { center: [0, mouthY, fz + 0.008], length: 0.052, bottom: [skullW * 0.44, 0.026], top: [skullW * 0.56, 0.028] });
      if (hi) {
        pushVentGrille(sketch, [0, mouthY, fz + 0.014], [skullW * 0.42, 0.036, 0.016], 'z', 3);
      }
      if (sketch.lod === 0) {
        // Queixo blindado chanfrado abaixo da grade
        pushArmorSubplate(r.placa, [0, mouthY - 0.028, fz + 0.01], [skullW * 0.34, 0.022, 0.022], 0.7, 'z');
      }
      return;
    }
    case 'mandibula': {
      pushFrustum(r.junta, { center: [0, mouthY - 0.004, fz + 0.016], length: 0.052, bottom: [skullW * 0.52, 0.044], top: [skullW * 0.62, 0.048] });
      pushBox(r.placa, [0, mouthY - 0.018, fz + 0.028], [skullW * 0.48, 0.02, 0.026]);
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [0, mouthY + 0.006, fz + 0.034], [skullW * 0.36, 0.02, 0.014], 'z', 2);
      }
      return;
    }
    case 'bico_galinha': {
      // Bico cônico levemente curvado de galinha + narinas + barbela dupla esculpida sob o queixo
      const by = visorY - 0.022;
      const bz = faceAt(0, by);
      pushCurvedLoft(r.acento, {
        points: [
          [0, by + 0.004, bz - 0.014],
          [0, by - 0.002, bz + 0.044],
          [0, by - 0.018, bz + 0.092],
        ],
        radii: [
          [0.03, 0.024],
          [0.018, 0.016],
          [0.004, 0.004],
        ],
        subdivisions: 3,
        segments: 12,
        exponent: 0.72,
      });
      pushCurvedLoft(r.junta, {
        points: [
          [0, by - 0.016, bz - 0.012],
          [0, by - 0.024, bz + 0.068],
        ],
        radii: [
          [0.022, 0.014],
          [0.004, 0.004],
        ],
        subdivisions: 2,
        segments: 10,
        exponent: 0.75,
      });
      if (sketch.lod === 0) {
        for (const side of [-1, 1]) {
          pushEllipsoid(r.junta, { center: [side * 0.013, by + 0.008, bz + 0.024], radii: [0.0045, 0.0035, 0.006] });
        }
      }
      // Barbela dupla característica de galinha sob o bico (conectada no queixo)
      for (const side of [-1, 1]) {
        pushEllipsoid(r.acento, { center: [side * 0.018, by - 0.044, bz + 0.014], radii: [0.015, 0.03, 0.018], exponent: 0.85 });
      }
      return;
    }
    case 'bico_rapina': {
      // Bico adunco aerodinâmico de ave de rapina via pushCurvedLoft
      const by = visorY - 0.018;
      const bz = faceAt(0, by);
      pushCurvedLoft(r.acento, {
        points: [
          [0, by + 0.008, bz - 0.016],
          [0, by - 0.008, bz + 0.056],
          [0, by - 0.04, bz + 0.092],
          [0, by - 0.082, bz + 0.106],
        ],
        radii: [
          [0.038, 0.028],
          [0.026, 0.022],
          [0.014, 0.014],
          [0.0035, 0.0035],
        ],
        subdivisions: 3,
        segments: 12,
        exponent: 0.65,
      });
      if (hi) {
        pushCurvedLoft(r.junta, {
          points: [
            [0, by - 0.03, bz - 0.014],
            [0, by - 0.046, bz + 0.058],
          ],
          radii: [
            [0.026, 0.014],
            [0.004, 0.004],
          ],
          subdivisions: 2,
          segments: 10,
        });
      }
      return;
    }
    case 'presas': {
      pushBox(r.junta, [0, mouthY, fz + 0.012], [skullW * 0.6, 0.044, 0.034]);
      for (const side of [-1, 1]) {
        const fx = side * skullW * 0.21;
        pushCurvedLoft(r.acento, {
          points: [
            [fx, mouthY + 0.012, fz + 0.016],
            [fx * 0.96, mouthY - 0.028, fz + 0.036],
            [fx * 0.9, mouthY - 0.068, fz + 0.038],
          ],
          radii: [
            [0.012, 0.011],
            [0.0085, 0.008],
            [0.0025, 0.0025],
          ],
          subdivisions: 2,
          segments: 10,
        });
        if (hi) {
          pushBeam(r.placa, [fx * 0.55, mouthY - 0.01, fz + 0.022], [fx * 0.52, mouthY + 0.024, fz + 0.034], [0.014, 0.014], [0.003, 0.003]);
        }
      }
      return;
    }
    case 'queliceras': {
      // Par de quelíceras curvas articuladas de aranha/centopeia
      for (const side of [-1, 1]) {
        const base: Vec3 = [side * 0.034, mouthY + 0.008, fz - 0.008];
        const mid: Vec3 = [side * 0.056, mouthY - 0.024, fz + 0.056];
        const tip: Vec3 = [side * 0.014, mouthY - 0.058, fz + 0.076];
        pushEllipsoid(r.junta, { center: base, radii: [0.022, 0.022, 0.022] });
        pushCurvedLoft(r.junta, {
          points: [base, mid],
          radii: [
            [0.018, 0.017],
            [0.012, 0.012],
          ],
          subdivisions: 2,
          segments: 10,
          exponent: 0.72,
        });
        pushCurvedLoft(r.acento, {
          points: [mid, [side * 0.042, mouthY - 0.046, fz + 0.072], tip],
          radii: [
            [0.011, 0.01],
            [0.008, 0.0075],
            [0.0025, 0.0025],
          ],
          subdivisions: 2,
          segments: 10,
        });
      }
      return;
    }
    case 'tromba': {
      // Tromba contínua curva + anéis articulados mecânicos + presas de marfim curvas
      const pts: Vec3[] = [
        [0, visorY - 0.02, fz - 0.014],
        [0, visorY - 0.072, fz + 0.072],
        [0, visorY - 0.142, fz + 0.098],
        [0, visorY - 0.155, fz + 0.145],
      ];
      pushCurvedLoft(r.placa, {
        points: pts,
        radii: [
          [0.036, 0.034],
          [0.026, 0.026],
          [0.019, 0.019],
          [0.013, 0.013],
        ],
        subdivisions: 3,
        segments: 14,
        exponent: 0.86,
      });
      if (sketch.lod === 0) {
        pushEllipsoid(r.acento, { center: pts[1]!, radii: [0.029, 0.016, 0.029] });
        pushEllipsoid(r.acento, { center: pts[2]!, radii: [0.022, 0.014, 0.022] });
        pushEllipsoid(r.junta, { center: pts[3]!, radii: [0.014, 0.014, 0.01] });
      }
      for (const side of [-1, 1]) {
        pushCurvedLoft(r.acento, {
          points: [
            [side * 0.054, mouthY, fz - 0.006],
            [side * 0.072, mouthY + 0.004, fz + 0.062],
            [side * 0.08, mouthY + 0.032, fz + 0.122],
          ],
          radii: [
            [0.014, 0.014],
            [0.01, 0.01],
            [0.003, 0.003],
          ],
          subdivisions: 3,
          segments: 10,
        });
      }
      return;
    }
  }
}

function buildCustomHorns(
  sketch: PartSketch,
  horn: Exclude<HeadCustom['chifre'], 'padrao'>,
  size: number,
  skullW: number,
  _skullD: number,
  top: number,
  frontZ: number,
): void {
  if (horn === 'nenhum') return;
  const r = sketch.regions;
  const root = (x: number, z: number): Vec3 => [x, topY(sketch, x, z, top, ['placa']) - 0.016, z];

  switch (horn) {
    case 'unico': {
      const p0 = root(0, frontZ - 0.032);
      const mid: Vec3 = [0, top + 0.062 * size, frontZ + 0.024 * size];
      const p1: Vec3 = [0, top + 0.13 * size, frontZ + 0.056 * size];
      pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.028, radiusTop: 0.022, sides: sides(sketch, 10) });
      pushCurvedLoft(r.acento, {
        points: [p0, mid, p1],
        radii: [
          [0.024, 0.024],
          [0.014, 0.014],
          [0.003, 0.003],
        ],
        subdivisions: 3,
        segments: 12,
        exponent: 0.72,
      });
      return;
    }
    case 'duplo': {
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, frontZ - 0.045);
        const mid: Vec3 = [side * (skullW * 0.39 + 0.022 * size), top + 0.056 * size, frontZ - 0.008];
        const p1: Vec3 = [side * (skullW * 0.44 + 0.032 * size), top + 0.115 * size, frontZ + 0.022 * size];
        pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.022, radiusTop: 0.018, sides: sides(sketch, 10) });
        pushCurvedLoft(r.acento, {
          points: [p0, mid, p1],
          radii: [
            [0.018, 0.018],
            [0.011, 0.011],
            [0.003, 0.003],
          ],
          subdivisions: 3,
          segments: 10,
          exponent: 0.75,
        });
      }
      return;
    }
    case 'curvo': {
      for (const side of [-1, 1]) {
        const rootY = top - 0.042;
        const sx = sideX(sketch, side, rootY, -0.006, side * skullW * 0.44, ['placa']);
        const p0: Vec3 = [sx - side * 0.016, rootY, -0.006];
        const p1: Vec3 = [side * (skullW * 0.52 + 0.05 * size), top + 0.01 * size, -0.022];
        const p2: Vec3 = [side * (skullW * 0.56 + 0.065 * size), top + 0.09 * size, -0.058 * size];
        const p3: Vec3 = [side * (skullW * 0.42 + 0.03 * size), top + 0.155 * size, -0.095 * size];
        pushEllipsoid(r.junta, { center: [sx, rootY, -0.006], radii: [0.026, 0.026, 0.026] });
        pushCurvedLoft(r.acento, {
          points: [p0, p1, p2, p3],
          radii: [
            [0.022, 0.021],
            [0.017, 0.017],
            [0.011, 0.011],
            [0.003, 0.003],
          ],
          subdivisions: 3,
          segments: 12,
          exponent: 0.78,
        });
      }
      return;
    }
    case 'besouro': {
      // Chifre rinoceronte icônico estilo Metabee (loft suave + bifurcação em V)
      const p0 = root(0, frontZ - 0.038);
      const p1: Vec3 = [0, top + 0.08 * size, frontZ + 0.024 * size];
      const p2: Vec3 = [0, top + 0.155 * size, frontZ + 0.002];
      pushCylinder(r.junta, { center: [0, p0[1] + 0.014, p0[2]], length: 0.024, radiusBottom: 0.04, radiusTop: 0.034, sides: sides(sketch, 12) });
      pushCurvedLoft(r.acento, {
        points: [p0, p1, p2],
        radii: [
          [0.036, 0.032],
          [0.024, 0.021],
          [0.016, 0.014],
        ],
        subdivisions: 3,
        segments: 12,
        exponent: 0.6,
      });
      for (const side of [-1, 1]) {
        pushCurvedLoft(r.acento, {
          points: [
            [0, p2[1] - 0.01, p2[2]],
            [side * 0.026 * size, p2[1] + 0.015 * size, p2[2] - 0.012],
            [side * 0.048 * size, p2[1] + 0.034 * size, p2[2] - 0.028],
          ],
          radii: [
            [0.015, 0.013],
            [0.01, 0.009],
            [0.003, 0.003],
          ],
          subdivisions: 2,
          segments: 10,
          exponent: 0.65,
        });
      }
      return;
    }
    case 'pincas': {
      // Pinças de besouro-cervo estilo Rokusho (curvas suaves + colares de base)
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.26, frontZ - 0.035);
        const p1: Vec3 = [side * (skullW * 0.54 + 0.03 * size), top + 0.075 * size, frontZ + 0.016 * size];
        const p2: Vec3 = [side * skullW * 0.24, top + 0.16 * size, frontZ + 0.034 * size];
        pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.022, radiusTop: 0.018, sides: sides(sketch, 10) });
        pushCurvedLoft(r.acento, {
          points: [p0, p1, p2],
          radii: [
            [0.018, 0.016],
            [0.014, 0.012],
            [0.004, 0.004],
          ],
          subdivisions: 3,
          segments: 12,
          exponent: 0.65,
        });
      }
      return;
    }
    case 'galhada': {
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.24, -0.01);
        const p1: Vec3 = [side * (skullW * 0.56 + 0.04 * size), top + 0.075 * size, -0.02];
        const p2: Vec3 = [side * (skullW * 0.72 + 0.06 * size), top + 0.165 * size, -0.035];
        pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.02, radiusBottom: 0.018, radiusTop: 0.015, sides: sides(sketch, 10) });
        pushCurvedLoft(r.acento, {
          points: [p0, p1, p2],
          radii: [
            [0.014, 0.014],
            [0.01, 0.01],
            [0.0035, 0.0035],
          ],
          subdivisions: 3,
          segments: 10,
        });
        // Galhos secundários curvos
        pushCurvedLoft(r.acento, {
          points: [p1, [p1[0] + side * 0.014 * size, p1[1] + 0.036 * size, p1[2] + 0.026 * size], [p1[0] + side * 0.02 * size, p1[1] + 0.068 * size, p1[2] + 0.046 * size]],
          radii: [
            [0.009, 0.009],
            [0.006, 0.006],
            [0.0025, 0.0025],
          ],
          subdivisions: 2,
          segments: 8,
        });
        const mid: Vec3 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, (p1[2] + p2[2]) / 2];
        pushBeam(r.acento, mid, [mid[0] - side * 0.015, mid[1] + 0.06 * size, mid[2] + 0.035 * size], [0.014, 0.014], [0.003, 0.003]);
      }
      return;
    }
  }
}

function buildCustomEars(
  sketch: PartSketch,
  ear: Exclude<HeadCustom['orelha'], 'padrao'>,
  skullW: number,
  visorY: number,
  top: number,
): void {
  if (ear === 'nenhuma') return;
  const r = sketch.regions;

  for (const side of [-1, 1]) {
    const sx = sideX(sketch, side, visorY - 0.008, -0.01, side * skullW * 0.48, ['placa']);
    if (ear === 'redonda') {
      // Disco auditivo/sensor mecânico em camadas
      pushJointDrum(sketch, [sx + side * 0.006, visorY - 0.004, -0.01], 0.028, 0.042, 'x');
      if (sketch.lod === 0) {
        pushOpticLens(sketch, [sx + side * 0.02, visorY - 0.004, -0.01], 0.014, 0.012, 'x', side as 1 | -1);
      }
    } else if (ear === 'pontuda') {
      const p0: Vec3 = [side * skullW * 0.28, topY(sketch, side * skullW * 0.28, -0.018, top, ['placa']) - 0.016, -0.018];
      const pMid: Vec3 = [side * skullW * 0.41, top + 0.052, -0.028];
      const pTip: Vec3 = [side * skullW * 0.48, top + 0.11, -0.044];
      pushCurvedLoft(r.acento, {
        points: [p0, pMid, pTip],
        radii: [
          [0.032, 0.018],
          [0.022, 0.013],
          [0.0035, 0.0035],
        ],
        subdivisions: 2,
        segments: 10,
        exponent: 0.62,
      });
      pushBeam(r.junta, [p0[0], p0[1] + 0.012, p0[2] + 0.008], [pTip[0], pTip[1] - 0.026, pTip[2] + 0.012], [0.03, 0.014], [0.003, 0.003]);
    } else if (ear === 'grande') {
      // Orelha grande de morcego / elefante / raposa com nervura acústica
      pushBeam(r.acento, [sx - side * 0.012, visorY + 0.005, -0.014], [sx + side * 0.115, visorY + 0.026, -0.048], [0.098, 0.026], [0.072, 0.014]);
      pushBeam(r.junta, [sx - side * 0.008, visorY + 0.005, -0.006], [sx + side * 0.09, visorY + 0.02, -0.036], [0.062, 0.016], [0.042, 0.01]);
    } else if (ear === 'antena') {
      const p0: Vec3 = [side * skullW * 0.26, topY(sketch, side * skullW * 0.26, 0.015, top, ['placa']) - 0.014, 0.015];
      const p1: Vec3 = [side * (skullW * 0.48 + 0.04), top + 0.068, 0.072];
      const p2: Vec3 = [side * (skullW * 0.62 + 0.07), top + 0.122, 0.126];
      pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.012, p0[2]], length: 0.02, radiusBottom: 0.016, radiusTop: 0.012, sides: sides(sketch, 8) });
      pushCurvedLoft(r.acento, {
        points: [p0, p1, p2],
        radii: [
          [0.01, 0.01],
          [0.0065, 0.0065],
          [0.0035, 0.0035],
        ],
        subdivisions: 2,
        segments: 8,
      });
      pushEllipsoid(r.emissivo, { center: p2, radii: [0.012, 0.012, 0.012] });
    }
  }
}

function buildCustomCrest(
  sketch: PartSketch,
  crest: Exclude<HeadCustom['crista'], 'padrao'>,
  skullW: number,
  skullD: number,
  top: number,
  visorY: number,
): void {
  if (crest === 'nenhuma') return;
  const r = sketch.regions;
  const baseTop = topY(sketch, 0, 0, top, ['placa']) - 0.016;

  switch (crest) {
    case 'crista_galinha': {
      // Base contínua cravada no topo do crânio + 4 lóbulos serrilhados de crista de galinha
      pushFrustum(r.acento, { center: [0, baseTop + 0.022, -0.004], length: 0.044, bottom: [0.028, 0.145], top: [0.022, 0.125] });
      const lobes: readonly [number, number, number][] = [
        [0.056, 0.072, 0.026],
        [0.018, 0.094, 0.028],
        [-0.022, 0.084, 0.026],
        [-0.06, 0.066, 0.024],
      ];
      for (const [z, h, rad] of lobes) {
        const y0 = topY(sketch, 0, z, top, ['placa']) - 0.018;
        pushEllipsoid(r.acento, { center: [0, y0 + h * 0.56, z], radii: [0.016, h * 0.62, rad], exponent: 0.72 });
      }
      return;
    }
    case 'moicano': {
      pushFrustum(r.acento, { center: [0, baseTop + 0.044, -0.006], length: 0.088, bottom: [0.034, skullD * 0.84], top: [0.012, skullD * 0.62] });
      if (sketch.lod === 0) {
        pushBox(r.emissivo, [0, baseTop + 0.078, 0.015], [0.012, 0.014, skullD * 0.45]);
      }
      return;
    }
    case 'juba': {
      // Juba radial esculpida de leão/lobo com mechas curvas (pushCurvedLoft)
      for (let i = 0; i < 9; i += 1) {
        const ang = -Math.PI * 0.82 + (i / 8) * Math.PI * 1.64;
        const dx = Math.sin(ang);
        const dy = Math.cos(ang);
        const p0: Vec3 = [dx * skullW * 0.34, visorY + dy * 0.068, -0.014];
        const p1: Vec3 = [dx * (skullW * 0.52 + 0.028), visorY + dy * 0.115, -0.028];
        const p2: Vec3 = [dx * (skullW * 0.62 + 0.055), visorY + dy * 0.148, -0.058];
        pushCurvedLoft(r.acento, {
          points: [p0, p1, p2],
          radii: [
            [0.022, 0.024],
            [0.015, 0.017],
            [0.004, 0.004],
          ],
          subdivisions: 2,
          segments: 8,
          exponent: 0.65,
        });
      }
      return;
    }
    case 'gola': {
      // Gola/capuz blindado radial esculpido (estilo capuz de cobra naja / gola de triceratops / coroa abissal):
      // 7 placas radiais curvas em leque semicircular + nervuras energéticas + espigões perimetrais!
      const rootY = visorY + 0.006;
      const rootZ = -skullD * 0.36;
      pushEllipsoid(r.junta, { center: [0, rootY, rootZ], radii: [skullW * 0.42, 0.055, 0.042], exponent: 0.7 });
      const ribCount = sketch.lod === 0 ? 7 : 5;
      for (let i = 0; i < ribCount; i += 1) {
        const k = (i - (ribCount - 1) / 2) / ((ribCount - 1) / 2); // -1 .. +1
        const ang = k * Math.PI * 0.44;
        const arch = Math.cos(k * Math.PI * 0.5);
        const reach = (0.145 + arch * 0.055) * (skullW / 0.25);
        const p0: Vec3 = [Math.sin(ang) * skullW * 0.24, rootY + Math.cos(ang) * 0.025, rootZ + 0.006];
        const p1: Vec3 = [Math.sin(ang) * (skullW * 0.48 + reach * 0.48), rootY + Math.cos(ang) * (0.075 + reach * 0.38), rootZ - 0.048];
        const p2: Vec3 = [Math.sin(ang) * (skullW * 0.58 + reach * 0.88), rootY + Math.cos(ang) * (0.095 + reach * 0.72), rootZ - 0.075 - arch * 0.025];
        pushSculptedFeather(
          i % 2 === 0 ? r.acento : r.placa,
          p0,
          p2,
          0.068,
          0.018,
          0.018,
          [Math.sin(ang) * 0.01, 0.014, -0.022],
        );
        if (sketch.lod === 0) {
          // Nervura central blindada + espigão de ponta em cada raio do leque
          pushBeam(r.junta, p0, p1, [0.016, 0.018], [0.01, 0.012]);
          if (i % 2 === 0) {
            pushBeam(r.emissivo, p1, [p2[0] * 0.96, p2[1] - 0.005, p2[2] + 0.008], [0.009, 0.01], [0.003, 0.003]);
          }
        }
      }
      return;
    }
    case 'pluma': {
      // Pluma heroica esculpida via pushSculptedFeather saindo do suporte no capacete
      pushFrustum(r.acento, { center: [0, baseTop + 0.026, -0.008], length: 0.052, bottom: [0.034, skullD * 0.86], top: [0.022, skullD * 0.78] });
      pushSculptedFeather(
        r.acento,
        [0, baseTop + 0.036, -skullD * 0.28],
        [0, top - 0.105, -skullD * 0.76],
        0.048,
        0.014,
        0.032,
        [0, 0.068, -0.065],
      );
      return;
    }
  }
}
