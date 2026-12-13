// Geradores de planos corporais do tronco e subpeças traseiras nos 3 sockets corretos:
// - socket_tail (PELVE / GARUPA — nunca nas costas!)
// - socket_wing_r/l (DORSO ALTO — asas dorsais)
// - socket_back (COSTAS — mochila, propulsor, tanques, radar, canhão dorsal ou capa)

import { normalize, pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, pushPolygon, type MeshBuilder } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { BackPodType, BodyPlan, TailCustom, TorsoCustom, WingCustom } from '../../model/customization.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';
import type { BodyBuildOptions } from '../parts/body.ts';

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Constrói o tronco adaptado ao plano corporal declarado (ave, quadrúpede, aranha, centopeia, centauro, tanque, hover). */
export function buildBodyPlanTorso(sketch: PartSketch, _options: BodyBuildOptions, torso: TorsoCustom): void {
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const plan: BodyPlan = torso.plano;

  switch (plan) {
    case 'ave': {
      // Corpo em gota inclinado de ave/galinha: peito arredondado à frente (+Z), garupa afilada atrás (-Z), pescoço em S.
      pushEllipsoid(r.placa, { center: [0, 0.24, 0.01], radii: [0.165, 0.165, 0.215], exponent: 0.78 });
      // Quilhas peitorais (esterno de ave)
      pushEllipsoid(r.acento, { center: [0, 0.2, 0.135], radii: [0.115, 0.125, 0.095], exponent: 0.72 });
      // Pelve / garupa blindada onde nasce socket_tail
      pushFrustum(r.placa, { center: [0, 0.21, -0.175], length: 0.14, axis: 'z', bottom: [0.14, 0.12], top: [0.22, 0.18] });
      // Pescoço em S subindo para a cabeça
      pushBeam(r.junta, [0, 0.34, 0.12], [0, 0.49, 0.165], [0.088, 0.088], [0.068, 0.068]);
      pushBand(r.acento, [0, 0.42, 0.145], 0.056, 0.036);
      // Núcleo peitoral
      pushBox(r.emissivo, [0, 0.23, 0.222], [0.056, 0.036, 0.014]);
      addPoint(sketch, 'nucleo', [0, 0.23, 0.23], [0, 0, 1], true);
      return;
    }

    case 'quadrupede': {
      // Coluna horizontal de fera Zoid: caixa torácica musculosa à frente (+Z), cintura flexível, garupa blindada atrás (-Z).
      // Espinha central contínua de garupa (-0.36) até peito (+0.34).
      pushCylinder(r.junta, { center: [0, 0.16, -0.01], length: 0.68, radiusBottom: 0.066, radiusTop: 0.066, sides: sides(sketch, 10), axis: 'z' });
      // Peitoral dianteiro (ombros em z = +0.26)
      pushEllipsoid(r.placa, { center: [0, 0.19, 0.23], radii: [0.178, 0.155, 0.2], exponent: 0.66 });
      // Abdômen / cintura central articulada
      for (const z of [0.05, -0.04, -0.13]) {
        pushCylinder(r.junta, { center: [0, 0.155, z], length: 0.072, radiusBottom: 0.115, radiusTop: 0.115, sides: sides(sketch, 12), axis: 'z' });
      }
      pushFrustum(r.acento, { center: [0, 0.26, -0.03], length: 0.36, axis: 'z', bottom: [0.16, 0.056], top: [0.22, 0.064] });
      // Garupa traseira blindada (quadris em z = -0.26, cauda em z = -0.38)
      pushEllipsoid(r.placa, { center: [0, 0.175, -0.25], radii: [0.162, 0.14, 0.175], exponent: 0.68 });
      // Pescoço blindado inclinado para frente/cima
      pushBeam(r.junta, [0, 0.24, 0.35], [0, 0.34, 0.46], [0.11, 0.11], [0.088, 0.088]);
      pushBeam(r.placa, [0, 0.26, 0.34], [0, 0.35, 0.43], [0.138, 0.12], [0.105, 0.095]);
      // Núcleo frontal no peito
      pushBox(r.emissivo, [0, 0.185, 0.422], [0.074, 0.046, 0.014]);
      if (hi) {
        for (const side of [-1, 1]) {
          pushBox(r.acento, [side * 0.172, 0.22, 0.23], [0.022, 0.065, 0.18]);
          pushBox(r.acento, [side * 0.155, 0.2, -0.24], [0.02, 0.058, 0.14]);
        }
      }
      addPoint(sketch, 'nucleo', [0, 0.185, 0.43], [0, 0, 1], true);
      return;
    }

    case 'aranha': {
      // Dois tagmas: cefalotórax blindado à frente (+Z, onde saem todas as 8 pernas) + pedicelo estreito + abdômen globoso atrás (-Z).
      // Cefalotórax (z = +0.02..+0.34)
      pushEllipsoid(r.placa, { center: [0, 0.12, 0.16], radii: [0.185, 0.115, 0.185], exponent: 0.68 });
      pushEllipsoid(r.acento, { center: [0, 0.195, 0.15], radii: [0.135, 0.058, 0.14], dome: true, exponent: 0.72 });
      // Pedicelo (cintura estreita ligando os 2 tagmas)
      pushCylinder(r.junta, { center: [0, 0.12, -0.04], length: 0.12, radiusBottom: 0.062, radiusTop: 0.062, sides: sides(sketch, 10), axis: 'z' });
      // Abdômen globoso grande atrás (z = -0.10..-0.54)
      pushEllipsoid(r.placa, { center: [0, 0.175, -0.3], radii: [0.225, 0.195, 0.245], exponent: 0.84 });
      // Marca dorsal de aranha (ampulheta / chevron de destaque)
      pushEllipsoid(r.acento, { center: [0, 0.31, -0.28], radii: [0.11, 0.068, 0.155], dome: true, exponent: 0.7 });
      pushBox(r.emissivo, [0, 0.365, -0.28], [0.042, 0.016, 0.095]);
      // Fiandeiras na ponta posterior do abdômen
      for (const side of [-1, 1]) {
        pushBeam(r.junta, [side * 0.042, 0.135, -0.5], [side * 0.056, 0.115, -0.575], [0.032, 0.032], [0.012, 0.012]);
      }
      addPoint(sketch, 'nucleo', [0, 0.14, 0.34], [0, 0, 1], true);
      return;
    }

    case 'centopeia': {
      // Cadeia horizontal segmentada de N tergitos blindados articulados (Spore / Connectes).
      const count = torso.segmentosColuna;
      const step = 0.22;
      const zStart = ((count - 1) * step) / 2;
      // Coluna flexível atravessando todos os segmentos
      pushCylinder(r.junta, { center: [0, 0.11, 0], length: count * step + 0.04, radiusBottom: 0.058, radiusTop: 0.058, sides: sides(sketch, 10), axis: 'z' });
      for (let i = 0; i < count; i += 1) {
        const z = zStart - i * step;
        const taper = 1 - Math.abs(i / Math.max(1, count - 1) - 0.35) * 0.22;
        const w = 0.165 * taper;
        const h = 0.095 * taper;
        pushEllipsoid(r.placa, { center: [0, 0.125, z], radii: [w, h, 0.112], exponent: 0.64 });
        // Placa dorsal sobreposta (tergito de centopeia)
        pushEllipsoid(r.acento, { center: [0, 0.185 * taper + 0.02, z - 0.01], radii: [w * 0.94, 0.044, 0.095], dome: true, exponent: 0.62 });
        if (i === 0) {
          pushBox(r.emissivo, [0, 0.135, z + 0.105], [0.068, 0.028, 0.014]);
        }
      }
      addPoint(sketch, 'nucleo', [0, 0.135, zStart + 0.11], [0, 0, 1], true);
      return;
    }

    case 'centauro': {
      // Coluna dupla: corpo inferior equino horizontal + tronco superior humanoide vertical nascendo na frente!
      // 1. Corpo inferior horizontal (equino)
      pushCylinder(r.junta, { center: [0, 0.14, -0.02], length: 0.66, radiusBottom: 0.064, radiusTop: 0.064, sides: sides(sketch, 10), axis: 'z' });
      pushEllipsoid(r.placa, { center: [0, 0.155, 0.2], radii: [0.168, 0.142, 0.195], exponent: 0.66 });
      pushCylinder(r.junta, { center: [0, 0.145, -0.04], length: 0.22, radiusBottom: 0.115, radiusTop: 0.115, sides: sides(sketch, 12), axis: 'z' });
      pushEllipsoid(r.placa, { center: [0, 0.155, -0.25], radii: [0.162, 0.14, 0.175], exponent: 0.68 });
      // Sela / placa dorsal equina
      pushFrustum(r.acento, { center: [0, 0.28, -0.14], length: 0.24, axis: 'z', bottom: [0.18, 0.045], top: [0.22, 0.05] });
      // 2. Tronco humanoide vertical nascendo sobre o peito equino (z = +0.22, y = 0.24..0.72)
      pushCylinder(r.junta, { center: [0, 0.34, 0.22], length: 0.2, radiusBottom: 0.064, radiusTop: 0.058, sides: sides(sketch, 10) });
      pushFrustum(r.placa, { center: [0, 0.54, 0.22], length: 0.28, bottom: [0.22, 0.17], top: [0.32, 0.22] });
      pushFrustum(r.acento, { center: [0, 0.69, 0.215], length: 0.036, bottom: [0.15, 0.13], top: [0.12, 0.1] });
      // Núcleo heróico no peito superior
      pushBox(r.junta, [0, 0.57, 0.325], [0.088, 0.064, 0.018]);
      pushBox(r.emissivo, [0, 0.57, 0.332], [0.068, 0.044, 0.014]);
      addPoint(sketch, 'nucleo', [0, 0.57, 0.34], [0, 0, 1], true);
      return;
    }

    case 'tanque': {
      // Casco baixo blindado de tanque + torre de combate superior.
      pushFrustum(r.placa, { center: [0, 0.14, 0.01], length: 0.22, bottom: [0.36, 0.34], top: [0.32, 0.3] });
      pushFrustum(r.junta, { center: [0, 0.28, 0], length: 0.08, bottom: [0.26, 0.24], top: [0.24, 0.22] });
      pushFrustum(r.placa, { center: [0, 0.39, 0], length: 0.16, bottom: [0.3, 0.26], top: [0.26, 0.22] });
      pushBox(r.acento, [0, 0.16, 0.17], [0.26, 0.075, 0.025]);
      pushBox(r.emissivo, [0, 0.4, 0.128], [0.095, 0.038, 0.016]);
      addPoint(sketch, 'nucleo', [0, 0.4, 0.14], [0, 0, 1], true);
      return;
    }

    case 'hover': {
      // Tronco aerodinâmico em quilha/disco antigravidade
      pushFrustum(r.placa, { center: [0, 0.11, 0], length: 0.16, bottom: [0.28, 0.28], top: [0.34, 0.32] });
      pushEllipsoid(r.acento, { center: [0, 0.14, 0], radii: [0.21, 0.048, 0.21], exponent: 0.72 });
      pushFrustum(r.placa, { center: [0, 0.33, 0], length: 0.28, bottom: [0.24, 0.22], top: [0.32, 0.24] });
      pushBox(r.emissivo, [0, 0.34, 0.125], [0.08, 0.044, 0.016]);
      addPoint(sketch, 'nucleo', [0, 0.34, 0.135], [0, 0, 1], true);
      return;
    }

    default:
      return;
  }
}

/**
 * Cauda pélvica — nasce na origem [0, 0, 0] do socket_tail (PELVE / GARUPA) e cresce em -Z.
 * NUNCA nasce nas costas como mochila!
 */
export function buildPelvicTail(sketch: PartSketch, tail: TailCustom): void {
  if (tail.tipo === 'nenhuma' || tail.tipo === 'padrao') return;
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const len = tail.comprimento;
  const curl = tail.curva; // -1 (caída) .. 0 (neutra) .. +1 (erguida/arqueada)

  // Colarinho de encaixe pélvico (afunda 2 cm para dentro da pelve/garupa para zero vão!).
  pushEllipsoid(r.junta, { center: [0, 0, 0.01], radii: [0.042, 0.04, 0.042] });

  if (tail.tipo === 'leque_penas') {
    // Leque de penas de galinha / ave erguido na garupa!
    const lift = 0.14 + curl * 0.16;
    pushFrustum(r.junta, { center: [0, 0.02, -0.032], length: 0.068, axis: 'z', bottom: [0.078, 0.056], top: [0.056, 0.048] });
    const feathers = 5;
    for (let i = 0; i < feathers; i += 1) {
      const k = (i - (feathers - 1) / 2) / 2; // -1 .. +1
      const tip: Vec3 = [k * 0.145 * len, (lift + 0.12 - Math.abs(k) * 0.04) * len, (-0.22 - (1 - Math.abs(k)) * 0.09) * len];
      const base: Vec3 = [k * 0.028, 0.015, -0.025];
      pushBeam(i % 2 === 0 ? r.acento : r.placa, base, tip, [0.044, 0.018], [0.016, 0.01]);
    }
    return;
  }

  if (tail.tipo === 'escorpiao') {
    // Cauda de escorpião: nasce na pelve/garupa, sobe arqueada por cima do dorso e termina em ferrão apontando para frente!
    const pts: Vec3[] = [
      [0, 0, 0.008],
      [0, 0.04 * len, -0.18 * len],
      [0, 0.24 * len, -0.3 * len],
      [0, 0.48 * len, -0.28 * len],
      [0, 0.64 * len, -0.1 * len],
      [0, 0.61 * len, 0.08 * len],
    ];
    const ws = [0.068, 0.058, 0.05, 0.044, 0.04, 0.048];
    for (let i = 0; i + 1 < pts.length; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      pushBeam(i % 2 === 0 ? r.placa : r.acento, a, b, [ws[i]!, ws[i]!], [ws[i + 1]!, ws[i + 1]!]);
      if (hi && i > 0) pushEllipsoid(r.junta, { center: a, radii: [ws[i]! * 0.56, ws[i]! * 0.56, ws[i]! * 0.56] });
    }
    // Bulbo de veneno + ferrão curvo apontado para frente
    const bulb = pts[pts.length - 1]!;
    pushEllipsoid(r.acento, { center: bulb, radii: [0.036, 0.036, 0.046] });
    pushBeam(r.emissivo, bulb, [0, bulb[1] - 0.045, bulb[2] + 0.145 * len], [0.024, 0.024], [0.003, 0.003]);
    return;
  }

  // Caudas segmentadas genéricas (felina, réptil, mecânica, preênsil, clava, lâmina)
  const segments = tail.tipo === 'preensil' || tail.tipo === 'felina' ? 6 : 5;
  const baseThick = tail.tipo === 'reptil' || tail.tipo === 'clava' ? 0.088 : tail.tipo === 'mecanica' ? 0.072 : 0.052;
  const totalLen = (tail.tipo === 'preensil' ? 0.68 : tail.tipo === 'reptil' ? 0.64 : 0.56) * len;

  const pts: Vec3[] = [[0, 0, 0.01]];
  let x = 0;
  let y = 0;
  let z = 0;
  const segLen = totalLen / segments;
  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    let pitch = -0.18 + curl * 0.85 * t;
    if (tail.tipo === 'preensil') {
      // Enrola a ponta para cima em espiral preênsil de macaco!
      pitch = -0.22 + (0.65 + curl * 0.6) * t * t * 2.2;
    } else if (tail.tipo === 'felina') {
      pitch = -0.25 + Math.sin(t * Math.PI) * 0.45 + curl * 0.7 * t;
    }
    const dz = -Math.cos(pitch) * segLen;
    const dy = Math.sin(pitch) * segLen;
    y += dy;
    z += dz;
    pts.push([x, y, z]);
  }

  for (let i = 0; i + 1 < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const w0 = baseThick * (1 - t0 * 0.68);
    const w1 = baseThick * (1 - t1 * 0.68);
    const region = tail.tipo === 'mecanica' && i % 2 === 1 ? r.acento : r.placa;
    pushBeam(region, a, b, [w0, w0 * 0.92], [w1, w1 * 0.92]);
    if (hi && i > 0) {
      pushEllipsoid(r.junta, { center: a, radii: [w0 * 0.56, w0 * 0.54, w0 * 0.56] });
    }
  }

  const tip = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2]!;
  const dir = normalize([tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]]);

  if (tail.tipo === 'clava') {
    // Maça blindada de anquilossauro na ponta!
    pushEllipsoid(r.acento, { center: [tip[0] + dir[0] * 0.04, tip[1] + dir[1] * 0.04, tip[2] + dir[2] * 0.04], radii: [0.072, 0.056, 0.088], exponent: 0.65 });
    for (const side of [-1, 1]) {
      pushBeam(r.junta, tip, [tip[0] + side * 0.11, tip[1] + 0.02, tip[2] + dir[2] * 0.04], [0.026, 0.026], [0.004, 0.004]);
    }
  } else if (tail.tipo === 'lamina') {
    // Lâmina / foice caudal de dragão / dinossauro
    pushBeam(r.acento, tip, [tip[0] + dir[0] * 0.18, tip[1] + dir[1] * 0.18, tip[2] + dir[2] * 0.18], [0.018, 0.082], [0.004, 0.004]);
    pushBox(r.emissivo, [tip[0] + dir[0] * 0.05, tip[1] + dir[1] * 0.05, tip[2] + dir[2] * 0.05], [0.022, 0.036, 0.04]);
  } else if (tail.tipo === 'felina' || tail.tipo === 'preensil') {
    // Tufo / ponta arredondada de destaque
    pushEllipsoid(r.acento, { center: tip, radii: [0.026, 0.026, 0.034] });
  }
}

/** Asas dorsais no socket_wing (dorso alto). */
export function buildDorsalWings(sketch: PartSketch, wing: WingCustom): void {
  if (wing.tipo === 'nenhuma' || wing.tipo === 'padrao') return;
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const span = wing.envergadura;

  // Ponte dorsal de fixação das asas (entra 2 cm nas costas para conexão total).
  pushBox(r.junta, [0, 0, 0.008], [0.16, 0.09, 0.05]);

  const pushWeb = (builder: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, halfThick = 0.006): void => {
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
    const root: Vec3 = [side * 0.065, 0.015, -0.01];
    if (wing.tipo === 'penas') {
      const mid: Vec3 = [side * 0.24 * span, 0.14 * span, -0.1];
      const tip: Vec3 = [side * 0.44 * span, 0.18 * span, -0.18];
      pushEllipsoid(r.junta, { center: root, radii: [0.032, 0.032, 0.032] });
      pushBeam(r.placa, root, mid, [0.058, 0.028], [0.042, 0.022]);
      pushBeam(r.junta, mid, tip, [0.032, 0.02], [0.014, 0.012]);
      const feathers = 4;
      for (let i = 0; i < feathers; i += 1) {
        const t = i / (feathers - 1);
        const fBase = lerp3(root, tip, 0.35 + t * 0.55);
        const fTip: Vec3 = [side * (0.2 + t * 0.26) * span, (-0.24 + t * 0.32) * span, -0.18 - t * 0.05];
        pushBeam(r.acento, fBase, fTip, [0.088, 0.015], [0.024, 0.01]);
      }
    } else if (wing.tipo === 'membrana') {
      const lowerRoot: Vec3 = [side * 0.068, -0.05, -0.04];
      const elbow: Vec3 = [side * 0.24 * span, 0.28 * span, -0.08];
      const wingTip: Vec3 = [side * 0.48 * span, 0.22 * span, -0.18];
      const midTip: Vec3 = [side * 0.38 * span, -0.02 * span, -0.18];
      const innerTip: Vec3 = [side * 0.22 * span, -0.08 * span, -0.14];
      pushBeam(r.junta, root, elbow, [0.034, 0.024], [0.024, 0.018]);
      if (hi) pushBeam(r.acento, elbow, [elbow[0] + side * 0.025, elbow[1] + 0.045, elbow[2] + 0.01], [0.018, 0.014], [0.004, 0.004]);
      pushBeam(r.junta, elbow, wingTip, [0.022, 0.016], [0.008, 0.008]);
      pushBeam(r.junta, elbow, midTip, [0.018, 0.014], [0.006, 0.006]);
      const midBone = lerp3(root, elbow, 0.55);
      const w1: readonly [Vec3, Vec3, Vec3, Vec3] = side > 0 ? [root, midBone, innerTip, lowerRoot] : [midBone, root, lowerRoot, innerTip];
      const w2: readonly [Vec3, Vec3, Vec3, Vec3] = side > 0 ? [midBone, elbow, midTip, innerTip] : [elbow, midBone, innerTip, midTip];
      const w3: readonly [Vec3, Vec3, Vec3, Vec3] = side > 0 ? [elbow, wingTip, lerp3(wingTip, midTip, 0.5), midTip] : [wingTip, elbow, midTip, lerp3(wingTip, midTip, 0.5)];
      pushWeb(r.acento, ...w1, 0.006);
      pushWeb(r.acento, ...w2, 0.006);
      pushWeb(r.acento, ...w3, 0.005);
    } else if (wing.tipo === 'inseto') {
      const upperTip: Vec3 = [side * 0.38 * span, 0.16 * span, -0.15];
      const lowerTip: Vec3 = [side * 0.32 * span, -0.12 * span, -0.14];
      pushBeam(r.junta, root, upperTip, [0.022, 0.016], [0.008, 0.008]);
      pushBeam(r.emissivo, [root[0], root[1] - 0.01, root[2] - 0.01], [upperTip[0], upperTip[1] - 0.025, upperTip[2] - 0.01], [0.11, 0.01], [0.048, 0.008]);
      pushBeam(r.acento, [root[0], root[1] - 0.045, root[2] - 0.01], lowerTip, [0.09, 0.01], [0.036, 0.008]);
    } else if (wing.tipo === 'elitro') {
      pushBeam(r.placa, root, [side * 0.16 * span, -0.32 * span, -0.16], [0.14, 0.042], [0.095, 0.028]);
      pushBeam(r.acento, [root[0], root[1] + 0.01, root[2] - 0.01], [side * 0.15 * span, -0.26 * span, -0.16], [0.06, 0.02], [0.04, 0.014]);
    } else if (wing.tipo === 'jato') {
      // Asas mecânicas de caça + turbinas emissivas
      const tip: Vec3 = [side * 0.42 * span, 0.06 * span, -0.18];
      pushBeam(r.placa, root, tip, [0.12, 0.032], [0.042, 0.016]);
      pushCylinder(r.junta, { center: [side * 0.17 * span, -0.02, -0.11], length: 0.18, radiusBottom: 0.042, radiusTop: 0.036, sides: sides(sketch, 10), axis: 'z' });
      pushCylinder(r.emissivo, { center: [side * 0.17 * span, -0.02, -0.2], length: 0.02, radiusBottom: 0.032, radiusTop: 0.036, sides: sides(sketch, 8), axis: 'z' });
    }
  }
}

/** Pod funcional no socket_back (centro das costas — NUNCA cauda!). */
export function buildBackPod(sketch: PartSketch, pod: BackPodType): void {
  if (pod === 'nenhum' || pod === 'padrao') return;
  const r = sketch.regions;
  const hi = sketch.lod < 2;

  // Placa de acoplamento dorsal (entra 2 cm nas costas)
  pushBox(r.junta, [0, 0, 0.006], [0.14, 0.16, 0.036]);

  switch (pod) {
    case 'mochila':
      pushFrustum(r.placa, { center: [0, -0.01, -0.072], length: 0.25, bottom: [0.21, 0.12], top: [0.24, 0.13] });
      pushBox(r.acento, [0, 0.04, -0.132], [0.15, 0.07, 0.024]);
      pushBox(r.emissivo, [0, -0.05, -0.132], [0.11, 0.022, 0.014]);
      return;
    case 'propulsor':
      pushFrustum(r.placa, { center: [0, 0, -0.065], length: 0.22, bottom: [0.22, 0.11], top: [0.24, 0.12] });
      for (const side of [-1, 1]) {
        const x = side * 0.08;
        pushCylinder(r.junta, { center: [x, -0.14, -0.088], length: 0.11, radiusBottom: 0.048, radiusTop: 0.034, sides: sides(sketch, 10) });
        pushCylinder(r.emissivo, { center: [x, -0.198, -0.088], length: 0.022, radiusBottom: 0.038, radiusTop: 0.042, sides: sides(sketch, 8) });
        if (hi) pushCylinder(r.acento, { center: [x, 0.08, -0.088], length: 0.09, radiusBottom: 0.03, radiusTop: 0.024, sides: sides(sketch, 8) });
      }
      return;
    case 'tanque':
      pushBox(r.placa, [0, 0, -0.055], [0.18, 0.18, 0.09]);
      for (const side of [-1, 1]) {
        pushBox(r.junta, [side * 0.11, 0, -0.075], [0.06, 0.06, 0.05]);
        pushCylinder(r.acento, { center: [side * 0.155, -0.01, -0.082], length: 0.28, radiusBottom: 0.046, radiusTop: 0.046, sides: sides(sketch, 12) });
        pushEllipsoid(r.junta, { center: [side * 0.155, 0.13, -0.082], radii: [0.044, 0.03, 0.044], dome: true });
      }
      return;
    case 'radar':
      pushBox(r.placa, [0, 0, -0.06], [0.16, 0.16, 0.09]);
      pushBeam(r.junta, [0.05, 0.05, -0.06], [0.08, 0.22, -0.09], [0.032, 0.032], [0.022, 0.022]);
      pushCylinder(r.acento, { center: [0.08, 0.24, -0.06], length: 0.032, radiusBottom: 0.095, radiusTop: 0.068, sides: sides(sketch, 14), axis: 'z' });
      pushCylinder(r.emissivo, { center: [0.08, 0.24, -0.03], length: 0.048, radiusBottom: 0.014, radiusTop: 0.008, sides: sides(sketch, 8), axis: 'z' });
      return;
    case 'canhao_dorsal':
      // Canhão duplo dorsal (estilo Zoids Liger / Armored Core)
      pushBox(r.placa, [0, 0.02, -0.065], [0.2, 0.14, 0.1]);
      for (const side of [-1, 1]) {
        const x = side * 0.082;
        pushBeam(r.junta, [x, 0.04, -0.06], [x, 0.18, -0.04], [0.04, 0.04], [0.036, 0.036]);
        pushBox(r.acento, [x, 0.2, -0.02], [0.072, 0.078, 0.18]);
        pushCylinder(r.junta, { center: [x, 0.2, 0.22], length: 0.34, radiusBottom: 0.026, radiusTop: 0.022, sides: sides(sketch, 10), axis: 'z' });
        pushCylinder(r.emissivo, { center: [x, 0.2, 0.39], length: 0.018, radiusBottom: 0.018, radiusTop: 0.018, sides: sides(sketch, 8), axis: 'z' });
      }
      return;
    case 'capa':
      pushBox(r.junta, [0, 0.08, -0.045], [0.3, 0.045, 0.055]);
      pushBeam(r.acento, [0, 0.08, -0.058], [0, -0.74, -0.2], [0.32, 0.018], [0.5, 0.016]);
      return;
  }
}
