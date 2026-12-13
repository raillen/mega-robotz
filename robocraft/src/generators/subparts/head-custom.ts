// Gerador procedural de cabeça sub-personalizável (crânio, 0–8 olhos, boca/bico/quelíceras/tromba,
// chifres/galhada/pinças, orelhas/antenas e crista de galinha/moicano/juba/gola/pluma).
// Toda subpeça entra >= 8 mm no crânio para garantir zero partes flutuantes.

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

  // Pescoço mecânico cravado na base do crânio.
  pushCylinder(r.junta, { center: [0, 0.036, 0], length: 0.074, radiusBottom: 0.046, radiusTop: 0.042, sides: sides(sketch, 10) });
  if (hi) {
    pushCylinder(r.acento, { center: [0, 0.046, -0.004], length: 0.022, radiusBottom: 0.056, radiusTop: 0.052, sides: sides(sketch, 10) });
  }

  // 1. Forma do crânio
  let skullW = m.esguio ? 0.23 : 0.258;
  let skullD = m.esguio ? 0.24 : 0.26;
  const skullBottom = 0.052;
  let skullTop = 0.258;

  const cranio = head.cranio;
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
  } else if (cranio === 'focinho') {
    skullW = 0.236;
    skullD = 0.27;
    skullTop = 0.246;
    pushEllipsoid(r.placa, { center: [0, 0.15, -0.012], radii: [skullW / 2, 0.095, skullD * 0.48], exponent: 0.72 });
    pushFrustum(r.placa, { center: [0, 0.118, 0.102], length: 0.135, axis: 'z', bottom: [skullW * 0.68, 0.092], top: [skullW * 0.42, 0.062] });
    pushBox(r.junta, [0, 0.134, 0.162], [skullW * 0.24, 0.024, 0.018]);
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
    pushCylinder(r.junta, { center: [0, 0.208, -0.02], length: 0.024, radiusBottom: 0.064, radiusTop: 0.056, sides: sides(sketch, 12) });
  } else {
    // Crânio padrão esculpido estilo Medabot
    const domeBase = skullBottom + (skullTop - skullBottom) * 0.48;
    pushFrustum(r.placa, {
      center: [0, (skullBottom + domeBase + 0.022) / 2, 0],
      length: domeBase + 0.022 - skullBottom,
      bottom: [skullW * 0.82, skullD * 0.86],
      top: [skullW, skullD],
    });
    pushEllipsoid(r.placa, {
      center: [0, domeBase, -0.004],
      radii: [skullW / 2, skullTop - domeBase, skullD / 2 + 0.004],
      dome: true,
      exponent: 0.72,
    });
  }

  const visorY = skullBottom + (skullTop - skullBottom) * 0.56;
  const faceAt = (x: number, y: number): number => surfaceFrontZ(sketch, x, y, skullD / 2, ['placa']) - 0.006;
  const frontZ = faceAt(0, visorY);

  // 2. Olhos (0, 1 ciclope, 2, 3, 4, 6 ou 8 aranha; formas visor, redondo, fenda, composto, pedúnculo)
  const resolvedEyeCount = head.olhosQtd === 'padrao' ? (m.olhos === 'monoolho' ? 1 : 2) : Number(head.olhosQtd);
  const resolvedEyeShape =
    head.olhosForma === 'padrao'
      ? m.olhos === 'visor'
        ? 'visor'
        : m.olhos === 'fenda'
          ? 'fenda'
          : m.olhos === 'olhos_compostos'
            ? 'composto'
            : 'redondo'
      : head.olhosForma;

  const eyeScale = head.olhosTamanho;
  const eyeSpread = head.olhosAbertura;
  const eyeZ = buildCustomEyes(sketch, resolvedEyeCount, resolvedEyeShape, skullW, visorY, frontZ, eyeScale, eyeSpread, cranio === 'bico', faceAt);
  addPoint(sketch, 'olho', [0, visorY, eyeZ], [0, 0, 1]);

  // 3. Boca / Bico / Mandíbula / Quelíceras / Tromba
  const mouth = head.boca === 'padrao' ? (m.mascara === 'bico' ? 'bico_rapina' : m.mascara === 'mandibula' ? 'mandibula' : 'grade') : head.boca;
  buildCustomMouth(sketch, mouth, skullW, skullBottom, visorY, faceAt);

  // 4. Chifres / Antenas / Galhada
  const horn =
    head.chifre === 'padrao'
      ? m.coroa === 'chifre'
        ? 'besouro'
        : m.coroa === 'pincas'
          ? 'pincas'
          : m.coroa === 'chifres_curvos'
            ? 'curvo'
            : 'nenhum'
      : head.chifre;
  buildCustomHorns(sketch, horn, head.chifreTamanho, skullW, skullD, skullTop, frontZ);

  // 5. Orelhas / Antenas laterais
  const ear = head.orelha === 'padrao' ? (m.coroa === 'orelhas' ? 'pontuda' : m.coroa === 'antenas' ? 'antena' : 'redonda') : head.orelha;
  buildCustomEars(sketch, ear, skullW, visorY, skullTop);

  // 6. Crista / Juba / Gola / Pluma / Crista de galinha
  const crest =
    head.crista === 'padrao'
      ? m.coroa === 'crista'
        ? 'moicano'
        : m.coroa === 'pluma'
          ? 'pluma'
          : 'nenhuma'
      : head.crista;
  buildCustomCrest(sketch, crest, skullW, skullD, skullTop, visorY);

  addPoint(sketch, 'nuca', [0, visorY, -skullD / 2], [0, 0, -1], true);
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
    // Sensor cego blindado (placa lisa sem olhos emissivos)
    pushBox(dark, [0, visorY, frontZ + 0.004], [skullW * 0.56, 0.022, 0.012]);
    return frontZ + 0.012;
  }

  if (shape === 'visor' && count <= 2) {
    const vw = skullW * clamp(0.66 * spread, 0.36, 0.86);
    const vh = 0.03 * eyeScale;
    if (hi) pushBox(dark, [0, visorY, frontZ + 0.004], [vw + 0.016, vh + 0.014, 0.018]);
    pushBox(glow, [0, visorY, frontZ + 0.011], [vw, vh, 0.014]);
    return frontZ + 0.018;
  }

  if (shape === 'pedunculo') {
    const pairs = Math.max(1, Math.min(2, Math.round(count / 2)));
    for (let p = 0; p < pairs; p += 1) {
      for (const side of [-1, 1]) {
        const bx = side * skullW * (0.2 + p * 0.14) * clamp(spread, 0.7, 1.3);
        const by = visorY + 0.032;
        const bz = faceAt(bx, by) - 0.006;
        const tip: Vec3 = [bx + side * 0.045, by + 0.072 * eyeScale, bz + 0.035];
        pushBeam(dark, [bx, by - 0.012, bz], tip, [0.018, 0.018], [0.014, 0.014]);
        pushEllipsoid(dark, { center: tip, radii: [0.022 * eyeScale, 0.022 * eyeScale, 0.022 * eyeScale] });
        pushEllipsoid(glow, { center: [tip[0], tip[1], tip[2] + 0.012 * eyeScale], radii: [0.016 * eyeScale, 0.016 * eyeScale, 0.014 * eyeScale] });
      }
    }
    return frontZ + 0.045;
  }

  if (count === 1) {
    // Ciclope / mono-olho
    const r = 0.032 * eyeScale;
    pushBox(dark, [0, visorY, frontZ + 0.002], [skullW * 0.72, r * 2.1, 0.018]);
    pushCylinder(glow, { center: [0, visorY, frontZ + 0.012], length: 0.018, radiusBottom: r, radiusTop: r * 0.82, sides: sides(sketch, 12), axis: 'z' });
    return frontZ + 0.022;
  }

  if (count >= 6) {
    // Cluster aracnídeo de 6 ou 8 olhos (2 principais centrais + laterais escalonados)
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
    for (const [dx, dy, rad] of specs) {
      const ex = clamp(dx * spread, -skullW * 0.44, skullW * 0.44);
      const ey = visorY + dy;
      const ez = faceAt(ex, ey);
      const r = rad * eyeScale;
      if (hi) pushEllipsoid(dark, { center: [ex, ey, ez + 0.002], radii: [r * 1.24, r * 1.24, r * 0.9] });
      pushEllipsoid(glow, { center: [ex, ey, ez + 0.008], radii: [r, r, r * 0.85] });
    }
    return frontZ + 0.022;
  }

  // 2, 3 ou 4 olhos
  const positions: Vec3[] = [];
  const halfX = clamp(skullW * 0.25 * spread, 0.028, skullW * 0.42);
  if (count === 2 && lateralBird) {
    // Olhos laterais de galinha / ave!
    for (const side of [-1, 1]) {
      const sx = sideX(sketch, side, visorY + 0.008, 0.032, side * skullW * 0.48, ['placa']);
      const r = 0.022 * eyeScale;
      pushCylinder(dark, { center: [sx - side * 0.004, visorY + 0.008, 0.032], length: 0.02, radiusBottom: r * 1.25, radiusTop: r * 1.15, sides: sides(sketch, 10), axis: 'x' });
      pushCylinder(glow, { center: [sx + side * 0.004, visorY + 0.008, 0.032], length: 0.014, radiusBottom: r, radiusTop: r * 0.85, sides: sides(sketch, 10), axis: 'x' });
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
    if (shape === 'fenda') {
      const ew = 0.044 * eyeScale;
      const eh = 0.015 * eyeScale;
      if (hi) pushBox(dark, [ex, ey, ez + 0.004], [ew + 0.012, eh + 0.01, 0.016]);
      pushBox(glow, [ex, ey, ez + 0.01], [ew, eh, 0.012]);
    } else if (shape === 'composto') {
      const r = 0.032 * eyeScale;
      pushEllipsoid(dark, { center: [ex, ey, ez + 0.002], radii: [r * 1.12, r * 1.18, r * 0.72] });
      pushEllipsoid(glow, { center: [ex, ey, ez + 0.009], radii: [r, r * 1.06, r * 0.68], exponent: 0.72 });
    } else {
      const r = 0.023 * eyeScale;
      if (hi) pushCylinder(dark, { center: [ex, ey, ez + 0.003], length: 0.02, radiusBottom: r * 1.24, radiusTop: r * 1.14, sides: sides(sketch, 10), axis: 'z' });
      pushCylinder(glow, { center: [ex, ey, ez + 0.01], length: 0.016, radiusBottom: r, radiusTop: r * 0.86, sides: sides(sketch, 10), axis: 'z' });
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
      pushFrustum(r.junta, { center: [0, mouthY, fz + 0.008], length: 0.05, bottom: [skullW * 0.44, 0.024], top: [skullW * 0.56, 0.026] });
      if (hi) {
        for (const dy of [-0.012, 0.002, 0.016]) {
          pushBox(r.acento, [0, mouthY + dy, fz + 0.018], [skullW * 0.42, 0.006, 0.008]);
        }
      }
      return;
    }
    case 'mandibula': {
      pushFrustum(r.junta, { center: [0, mouthY - 0.004, fz + 0.016], length: 0.052, bottom: [skullW * 0.52, 0.044], top: [skullW * 0.62, 0.048] });
      pushBox(r.placa, [0, mouthY - 0.018, fz + 0.028], [skullW * 0.48, 0.02, 0.026]);
      return;
    }
    case 'bico_galinha': {
      // Bico curto cônico de galinha + barbela vermelha sob o queixo!
      const by = visorY - 0.022;
      const bz = faceAt(0, by);
      pushBeam(r.acento, [0, by + 0.004, bz - 0.012], [0, by - 0.016, bz + 0.088], [0.056, 0.042], [0.006, 0.006]);
      pushBeam(r.junta, [0, by - 0.016, bz - 0.01], [0, by - 0.026, bz + 0.068], [0.042, 0.024], [0.005, 0.005]);
      // Barbela dupla característica de galinha sob o bico.
      for (const side of [-1, 1]) {
        pushEllipsoid(r.acento, { center: [side * 0.018, by - 0.048, bz + 0.016], radii: [0.015, 0.028, 0.016], exponent: 0.85 });
      }
      return;
    }
    case 'bico_rapina': {
      const by = visorY - 0.018;
      const bz = faceAt(0, by);
      const mid: Vec3 = [0, by - 0.028, bz + 0.072];
      const tip: Vec3 = [0, by - 0.076, bz + 0.104];
      pushBeam(r.acento, [0, by + 0.006, bz - 0.014], mid, [0.076, 0.052], [0.036, 0.03]);
      pushBeam(r.acento, mid, tip, [0.036, 0.03], [0.005, 0.005]);
      if (hi) pushBeam(r.junta, [0, by - 0.032, bz - 0.012], [0, by - 0.046, bz + 0.055], [0.048, 0.024], [0.006, 0.006]);
      return;
    }
    case 'presas': {
      pushBox(r.junta, [0, mouthY, fz + 0.012], [skullW * 0.6, 0.044, 0.034]);
      for (const side of [-1, 1]) {
        const fx = side * skullW * 0.21;
        pushBeam(r.acento, [fx, mouthY + 0.012, fz + 0.018], [fx * 0.92, mouthY - 0.064, fz + 0.04], [0.022, 0.02], [0.003, 0.003]);
        if (hi) {
          pushBeam(r.placa, [fx * 0.55, mouthY - 0.01, fz + 0.022], [fx * 0.52, mouthY + 0.024, fz + 0.034], [0.014, 0.014], [0.003, 0.003]);
        }
      }
      return;
    }
    case 'queliceras': {
      // Par de quelíceras articuladas de aranha/centopeia na frente da boca!
      for (const side of [-1, 1]) {
        const base: Vec3 = [side * 0.034, mouthY + 0.008, fz - 0.008];
        const mid: Vec3 = [side * 0.052, mouthY - 0.026, fz + 0.058];
        const tip: Vec3 = [side * 0.016, mouthY - 0.054, fz + 0.072];
        pushEllipsoid(r.junta, { center: base, radii: [0.02, 0.02, 0.02] });
        pushBeam(r.junta, base, mid, [0.034, 0.032], [0.022, 0.022]);
        pushBeam(r.acento, mid, tip, [0.02, 0.018], [0.003, 0.003]);
      }
      return;
    }
    case 'tromba': {
      // Tromba articulada de elefante + presas laterais!
      const p0: Vec3 = [0, visorY - 0.02, fz - 0.012];
      const p1: Vec3 = [0, visorY - 0.075, fz + 0.075];
      const p2: Vec3 = [0, visorY - 0.145, fz + 0.098];
      const p3: Vec3 = [0, visorY - 0.155, fz + 0.142];
      pushBeam(r.placa, p0, p1, [0.068, 0.064], [0.05, 0.05]);
      pushBeam(r.placa, p1, p2, [0.05, 0.05], [0.036, 0.036]);
      pushBeam(r.acento, p2, p3, [0.036, 0.036], [0.024, 0.024]);
      for (const side of [-1, 1]) {
        pushBeam(r.acento, [side * 0.054, mouthY, fz - 0.004], [side * 0.078, mouthY + 0.028, fz + 0.115], [0.024, 0.024], [0.004, 0.004]);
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
      // Chifre nasal / unicórnio
      const p0 = root(0, frontZ - 0.032);
      const p1: Vec3 = [0, top + 0.125 * size, frontZ + 0.055 * size];
      pushBeam(r.acento, p0, p1, [0.044, 0.044], [0.004, 0.004]);
      return;
    }
    case 'duplo': {
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.28, frontZ - 0.045);
        const p1: Vec3 = [side * (skullW * 0.44 + 0.03 * size), top + 0.11 * size, frontZ + 0.02 * size];
        pushCylinder(r.junta, { center: [p0[0], p0[1] + 0.014, p0[2]], length: 0.022, radiusBottom: 0.022, radiusTop: 0.018, sides: sides(sketch, 8) });
        pushBeam(r.acento, p0, p1, [0.034, 0.034], [0.004, 0.004]);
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
        pushBeam(r.acento, p0, p1, [0.042, 0.04], [0.032, 0.032]);
        pushBeam(r.acento, p1, p2, [0.032, 0.032], [0.02, 0.02]);
        pushBeam(r.acento, p2, p3, [0.02, 0.02], [0.004, 0.004]);
      }
      return;
    }
    case 'besouro': {
      const p0 = root(0, frontZ - 0.038);
      const p1: Vec3 = [0, top + 0.08 * size, frontZ + 0.024 * size];
      const p2: Vec3 = [0, top + 0.155 * size, frontZ + 0.002];
      pushBeam(r.acento, p0, p1, [0.072, 0.064], [0.048, 0.042]);
      pushBeam(r.acento, p1, p2, [0.048, 0.042], [0.032, 0.028]);
      for (const side of [-1, 1]) {
        pushBeam(r.acento, [0, p2[1] - 0.01, p2[2]], [side * 0.046 * size, p2[1] + 0.032 * size, p2[2] - 0.028], [0.028, 0.024], [0.004, 0.004]);
      }
      return;
    }
    case 'pincas': {
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.26, frontZ - 0.035);
        const p1: Vec3 = [side * (skullW * 0.54 + 0.03 * size), top + 0.075 * size, frontZ + 0.016 * size];
        const p2: Vec3 = [side * skullW * 0.24, top + 0.16 * size, frontZ + 0.034 * size];
        pushBeam(r.acento, p0, p1, [0.034, 0.03], [0.028, 0.024]);
        pushBeam(r.acento, p1, p2, [0.028, 0.024], [0.006, 0.008]);
      }
      return;
    }
    case 'galhada': {
      for (const side of [-1, 1]) {
        const p0 = root(side * skullW * 0.24, -0.01);
        const p1: Vec3 = [side * (skullW * 0.56 + 0.04 * size), top + 0.075 * size, -0.02];
        const p2: Vec3 = [side * (skullW * 0.72 + 0.06 * size), top + 0.165 * size, -0.035];
        pushBeam(r.acento, p0, p1, [0.026, 0.026], [0.02, 0.02]);
        pushBeam(r.acento, p1, p2, [0.02, 0.02], [0.006, 0.006]);
        // Galhos secundários
        pushBeam(r.acento, p1, [p1[0] + side * 0.02 * size, p1[1] + 0.065 * size, p1[2] + 0.045 * size], [0.016, 0.016], [0.004, 0.004]);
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
      // Orelha redonda de macaco/urso ou disco mecânico
      pushCylinder(r.acento, { center: [sx + side * 0.012, visorY - 0.004, -0.01], length: 0.024, radiusBottom: 0.046, radiusTop: 0.044, sides: sides(sketch, 12), axis: 'z' });
      pushCylinder(r.junta, { center: [sx + side * 0.012, visorY - 0.004, -0.004], length: 0.016, radiusBottom: 0.026, radiusTop: 0.026, sides: sides(sketch, 10), axis: 'z' });
    } else if (ear === 'pontuda') {
      const p0: Vec3 = [side * skullW * 0.28, topY(sketch, side * skullW * 0.28, -0.018, top, ['placa']) - 0.016, -0.018];
      const pTip: Vec3 = [side * skullW * 0.48, top + 0.105, -0.042];
      pushBeam(r.acento, p0, pTip, [0.064, 0.032], [0.004, 0.004]);
      pushBeam(r.junta, [p0[0], p0[1] + 0.012, p0[2] + 0.008], [pTip[0], pTip[1] - 0.024, pTip[2] + 0.01], [0.032, 0.014], [0.003, 0.003]);
    } else if (ear === 'grande') {
      // Orelha grande de morcego / elefante / raposa
      pushBeam(r.acento, [sx - side * 0.012, visorY + 0.005, -0.014], [sx + side * 0.11, visorY + 0.025, -0.048], [0.095, 0.026], [0.072, 0.014]);
      pushBeam(r.junta, [sx - side * 0.008, visorY + 0.005, -0.006], [sx + side * 0.088, visorY + 0.02, -0.036], [0.06, 0.016], [0.042, 0.01]);
    } else if (ear === 'antena') {
      const p0: Vec3 = [side * skullW * 0.26, topY(sketch, side * skullW * 0.26, 0.015, top, ['placa']) - 0.014, 0.015];
      const p1: Vec3 = [side * (skullW * 0.48 + 0.04), top + 0.068, 0.072];
      const p2: Vec3 = [side * (skullW * 0.62 + 0.07), top + 0.12, 0.125];
      pushBeam(r.junta, p0, p1, [0.018, 0.018], [0.012, 0.012]);
      pushBeam(r.acento, p1, p2, [0.012, 0.012], [0.005, 0.005]);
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
      // Crista serrilhada de 4 lóbulos no topo da cabeça da galinha!
      const lobes: readonly [number, number, number][] = [
        [0.055, 0.068, 0.024],
        [0.018, 0.088, 0.026],
        [-0.022, 0.08, 0.024],
        [-0.06, 0.062, 0.022],
      ];
      for (const [z, h, rad] of lobes) {
        const y0 = topY(sketch, 0, z, top, ['placa']) - 0.018;
        pushEllipsoid(r.acento, { center: [0, y0 + h * 0.55, z], radii: [0.016, h * 0.62, rad], exponent: 0.8 });
      }
      return;
    }
    case 'moicano': {
      pushFrustum(r.acento, { center: [0, baseTop + 0.044, -0.006], length: 0.088, bottom: [0.032, skullD * 0.84], top: [0.012, skullD * 0.62] });
      return;
    }
    case 'juba': {
      // Juba radial de leão/lobo envolvendo a cabeça
      for (let i = 0; i < 9; i += 1) {
        const ang = -Math.PI * 0.82 + (i / 8) * Math.PI * 1.64;
        const dx = Math.sin(ang);
        const dy = Math.cos(ang);
        const p0: Vec3 = [dx * skullW * 0.36, visorY + dy * 0.07, -0.018];
        const p1: Vec3 = [dx * (skullW * 0.62 + 0.052), visorY + dy * 0.145, -0.052];
        pushBeam(r.acento, p0, p1, [0.042, 0.048], [0.006, 0.008]);
      }
      return;
    }
    case 'gola': {
      // Gola blindada de triceratops / dragão atrás da cabeça
      pushBeam(r.acento, [0, visorY - 0.01, -skullD * 0.34], [0, top + 0.115, -skullD * 0.72], [skullW * 1.15, 0.034], [skullW * 1.48, 0.022]);
      for (const side of [-1, 1]) {
        pushBeam(r.placa, [side * skullW * 0.56, top + 0.08, -skullD * 0.64], [side * skullW * 0.76, top + 0.145, -skullD * 0.76], [0.026, 0.022], [0.004, 0.004]);
      }
      return;
    }
    case 'pluma': {
      pushFrustum(r.acento, { center: [0, baseTop + 0.026, -0.008], length: 0.052, bottom: [0.032, skullD * 0.86], top: [0.022, skullD * 0.78] });
      pushBeam(r.acento, [0, baseTop + 0.036, -skullD * 0.3], [0, top - 0.01, -skullD * 0.58], [0.034, 0.046], [0.024, 0.038]);
      pushBeam(r.acento, [0, top - 0.01, -skullD * 0.58], [0, top - 0.095, -skullD * 0.72], [0.024, 0.038], [0.008, 0.018]);
      return;
    }
  }
}
