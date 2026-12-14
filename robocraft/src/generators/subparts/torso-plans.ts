// Geradores de planos corporais do tronco e subpeças traseiras nos 3 sockets corretos:
// - socket_tail (PELVE / GARUPA — nunca nas costas!)
// - socket_wing_r/l (DORSO ALTO — asas dorsais)
// - socket_back (COSTAS — mochila, propulsor, tanques, radar, canhão dorsal ou capa)

import { normalize, pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, pushPolygon, type MeshBuilder } from '../../core/geometry/mesh.ts';
import {
  pushBoltRow,
  pushCurvedLoft,
  pushHydraulicPiston,
  pushJointDrum,
  pushOpticLens,
  pushSculptedBlade,
  pushSculptedFeather,
  pushThrusterBell,
  pushVentGrille,
} from '../../core/geometry/mecha-details.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { BackPodCustom, BackPodType, BodyPlan, TailCustom, TorsoCustom, WingCustom } from '../../model/customization.ts';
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
      // Corpo em gota blindado de ave/galinha de guerra: peito em camadas emplumadas, esterno esculpido,
      // garupa articulada e pescoço mecânico em S com anéis vertebrais e cabos hidráulicos.
      pushEllipsoid(r.placa, { center: [0, 0.24, 0.01], radii: [0.165, 0.165, 0.215], exponent: 0.72 });
      // Quilhas peitorais (esterno de ave)
      pushEllipsoid(r.acento, { center: [0, 0.2, 0.135], radii: [0.115, 0.125, 0.095], exponent: 0.66 });
      // Pelve / garupa blindada onde nasce socket_tail
      pushFrustum(r.placa, { center: [0, 0.21, -0.175], length: 0.14, axis: 'z', bottom: [0.14, 0.12], top: [0.22, 0.18] });
      // Pescoço em S suave (Catmull-Rom no LOD0) subindo para a cabeça
      if (sketch.lod === 0) {
        pushCurvedLoft(r.junta, {
          points: [
            [0, 0.31, 0.1],
            [0, 0.39, 0.135],
            [0, 0.45, 0.158],
            [0, 0.5, 0.165],
          ],
          radii: [
            [0.056, 0.056],
            [0.048, 0.048],
            [0.042, 0.042],
            [0.036, 0.036],
          ],
          subdivisions: 3,
          segments: 14,
          exponent: 0.88,
        });
        // Anéis de plumagem blindada no pescoço + gola emplumada na base do peito + cabos hidráulicos cervicais
        pushFrustum(r.acento, { center: [0, 0.325, 0.112], length: 0.048, bottom: [0.16, 0.14], top: [0.115, 0.105] });
        for (let i = 0; i < 3; i += 1) {
          const t = i / 2;
          pushBand(i === 1 ? r.acento : r.placa, [0, 0.365 + t * 0.095, 0.125 + t * 0.034], 0.062 - t * 0.01, 0.022);
        }
        // Camadas laterais de penas blindadas no tórax + entradas de ar laterais
        for (const side of [-1, 1]) {
          pushHydraulicPiston(sketch, [side * 0.052, 0.32, 0.08], [side * 0.042, 0.46, 0.145], 0.008);
          pushFrustum(r.placa, {
            center: [side * 0.145, 0.25, 0.04],
            length: 0.14,
            bottom: [0.046, 0.16],
            top: [0.038, 0.19],
          });
          pushVentGrille(sketch, [side * 0.166, 0.24, 0.065], [0.014, 0.068, 0.082], 'x', 3);
          // Escudo dorsal sobre a asa (manto escapular)
          pushSculptedFeather(r.acento, [side * 0.07, 0.34, 0.02], [side * 0.12, 0.27, -0.17], 0.072, 0.028, 0.02, [side * 0.014, 0.018, 0]);
        }
        // Placa de esterno com crista central + rebites
        pushFrustum(r.placa, { center: [0, 0.21, 0.195], length: 0.11, bottom: [0.068, 0.034], top: [0.092, 0.042] });
        pushBoltRow(sketch, [-0.035, 0.275, 0.2], [0.035, 0.275, 0.2], 3, 0.005);
      } else {
        pushBeam(r.junta, [0, 0.34, 0.12], [0, 0.49, 0.165], [0.088, 0.088], [0.068, 0.068]);
        pushBand(r.acento, [0, 0.42, 0.145], 0.056, 0.036);
      }
      // Núcleo peitoral com moldura óptica
      if (hi) pushBox(r.junta, [0, 0.23, 0.214], [0.072, 0.05, 0.018]);
      pushBox(r.emissivo, [0, 0.23, 0.224], [0.056, 0.036, 0.014]);
      addPoint(sketch, 'nucleo', [0, 0.23, 0.23], [0, 0, 1], true);
      return;
    }

    case 'quadrupede': {
      // Coluna horizontal de fera Zoid: caixa torácica em camadas, costelas radiadoras, espinha dorsal blindada e pistões!
      pushCylinder(r.junta, { center: [0, 0.16, -0.01], length: 0.68, radiusBottom: 0.066, radiusTop: 0.066, sides: sides(sketch, 10), axis: 'z' });
      // Peitoral dianteiro (ombros em z = +0.26)
      pushEllipsoid(r.placa, { center: [0, 0.19, 0.23], radii: [0.178, 0.155, 0.2], exponent: 0.62 });
      // Abdômen / cintura central articulada
      for (const z of [0.05, -0.04, -0.13]) {
        pushCylinder(r.junta, { center: [0, 0.155, z], length: 0.072, radiusBottom: 0.115, radiusTop: 0.115, sides: sides(sketch, 14), axis: 'z' });
      }
      pushFrustum(r.acento, { center: [0, 0.26, -0.03], length: 0.36, axis: 'z', bottom: [0.16, 0.056], top: [0.22, 0.064] });
      // Garupa traseira blindada (quadris em z = -0.26, cauda em z = -0.38)
      pushEllipsoid(r.placa, { center: [0, 0.175, -0.25], radii: [0.162, 0.14, 0.175], exponent: 0.64 });
      // Pescoço blindado inclinado para frente/cima (ancora até z = 0.52 para cobrir chassi largo sem vão!)
      if (sketch.lod === 0) {
        pushCurvedLoft(r.junta, {
          points: [
            [0, 0.21, 0.31],
            [0, 0.28, 0.41],
            [0, 0.35, 0.51],
          ],
          radii: [
            [0.066, 0.064],
            [0.056, 0.054],
            [0.048, 0.048],
          ],
          subdivisions: 3,
          segments: 14,
          exponent: 0.85,
        });
        // Carenagem blindada do pescoço Zoids (transição muscular do peito até a cabeça)
        pushEllipsoid(r.placa, { center: [0, 0.255, 0.355], radii: [0.108, 0.09, 0.098], exponent: 0.68 });
        for (let i = 0; i < 4; i += 1) {
          pushBand(i === 1 ? r.acento : r.placa, [0, 0.24 + i * 0.036, 0.355 + i * 0.046], 0.074 - i * 0.007, 0.024, 'z');
        }
        // Placas vertebrais dorsais estilo Zoids Liger + dissipadores de costela laterais + pistões!
        for (let i = 0; i < 5; i += 1) {
          const vz = 0.22 - i * 0.115;
          pushFrustum(i % 2 === 0 ? r.placa : r.acento, {
            center: [0, 0.315 - Math.abs(i - 2) * 0.008, vz],
            length: 0.082,
            axis: 'z',
            bottom: [0.11, 0.042],
            top: [0.084, 0.032],
          });
        }
        for (const side of [-1, 1]) {
          pushVentGrille(sketch, [side * 0.174, 0.21, 0.23], [0.02, 0.078, 0.16], 'x', 4);
          pushVentGrille(sketch, [side * 0.156, 0.19, -0.24], [0.018, 0.068, 0.125], 'x', 3);
          // Pistões hidráulicos ligando tórax à garupa pelos flancos
          pushHydraulicPiston(sketch, [side * 0.115, 0.125, 0.14], [side * 0.11, 0.125, -0.17], 0.012);
          // Escapulários frontais inclinados
          pushFrustum(r.placa, { center: [side * 0.135, 0.25, 0.28], length: 0.11, bottom: [0.056, 0.12], top: [0.042, 0.095] });
        }
        // Peito frontal blindado com moldura do núcleo
        pushBox(r.junta, [0, 0.185, 0.412], [0.096, 0.064, 0.022]);
      } else {
        pushBeam(r.junta, [0, 0.24, 0.35], [0, 0.34, 0.46], [0.11, 0.11], [0.088, 0.088]);
        pushBeam(r.placa, [0, 0.26, 0.34], [0, 0.35, 0.43], [0.138, 0.12], [0.105, 0.095]);
        if (hi) {
          for (const side of [-1, 1]) {
            pushBox(r.acento, [side * 0.172, 0.22, 0.23], [0.022, 0.065, 0.18]);
            pushBox(r.acento, [side * 0.155, 0.2, -0.24], [0.02, 0.058, 0.14]);
          }
        }
      }
      // Núcleo frontal no peito
      pushBox(r.emissivo, [0, 0.185, 0.424], [0.074, 0.046, 0.014]);
      addPoint(sketch, 'nucleo', [0, 0.185, 0.43], [0, 0, 1], true);
      return;
    }

    case 'aranha': {
      // Dois tagmas: cefalotórax blindado em placas + pedicelo com cabos + abdômen globoso segmentado com reator dorsal!
      pushEllipsoid(r.placa, { center: [0, 0.12, 0.16], radii: [0.185, 0.115, 0.185], exponent: 0.64 });
      pushEllipsoid(r.acento, { center: [0, 0.195, 0.15], radii: [0.135, 0.058, 0.14], dome: true, exponent: 0.68 });
      // Pedicelo (cintura estreita ligando os 2 tagmas)
      pushCylinder(r.junta, { center: [0, 0.12, -0.04], length: 0.12, radiusBottom: 0.062, radiusTop: 0.062, sides: sides(sketch, 12), axis: 'z' });
      // Abdômen globoso grande atrás (z = -0.10..-0.54)
      pushEllipsoid(r.placa, { center: [0, 0.175, -0.3], radii: [0.225, 0.195, 0.245], exponent: 0.8 });
      // Marca dorsal de aranha (ampulheta / chevron de destaque)
      pushEllipsoid(r.acento, { center: [0, 0.31, -0.28], radii: [0.11, 0.068, 0.155], dome: true, exponent: 0.66 });
      if (sketch.lod === 0) {
        // Placas quitinosas segmentadas no dorso do abdômen + grades laterais + pistões no pedicelo!
        for (let i = 0; i < 4; i += 1) {
          const az = -0.16 - i * 0.088;
          const scale = 1 - Math.abs(i - 1.5) * 0.15;
          pushEllipsoid(i % 2 === 0 ? r.placa : r.acento, {
            center: [0, 0.275 + (i === 1 ? 0.02 : 0), az],
            radii: [0.185 * scale, 0.056, 0.058],
            dome: true,
            exponent: 0.6,
          });
        }
        for (const side of [-1, 1]) {
          pushHydraulicPiston(sketch, [side * 0.065, 0.12, 0.04], [side * 0.078, 0.14, -0.12], 0.011);
          pushVentGrille(sketch, [side * 0.212, 0.175, -0.29], [0.02, 0.072, 0.14], 'x', 4);
          pushBoltRow(sketch, [side * 0.11, 0.21, 0.08], [side * 0.11, 0.21, 0.22], 3, 0.006);
        }
        pushBox(r.junta, [0, 0.36, -0.28], [0.058, 0.018, 0.115]);
      }
      pushBox(r.emissivo, [0, 0.368, -0.28], [0.042, 0.016, 0.095]);
      // Fiandeiras na ponta posterior do abdômen
      for (const side of [-1, 1]) {
        if (sketch.lod === 0) {
          pushThrusterBell(sketch, {
            center: [side * 0.052, 0.125, -0.545],
            length: 0.075,
            throatRadius: 0.016,
            exitRadius: 0.024,
            axis: 'z',
            exhaustDir: -1,
            ribs: 4,
            glow: true,
          });
        } else {
          pushBeam(r.junta, [side * 0.042, 0.135, -0.5], [side * 0.056, 0.115, -0.575], [0.032, 0.032], [0.012, 0.012]);
        }
      }
      addPoint(sketch, 'nucleo', [0, 0.14, 0.34], [0, 0, 1], true);
      return;
    }

    case 'centopeia': {
      // Cadeia horizontal segmentada de N tergitos blindados articulados com crista dorsal e espiráculos laterais!
      const count = torso.segmentosColuna;
      const step = 0.22;
      const zStart = ((count - 1) * step) / 2;
      for (let i = 0; i < count; i += 1) {
        const z = zStart - i * step;
        const taper = 1 - Math.abs(i / Math.max(1, count - 1) - 0.35) * 0.22;
        const w = 0.165 * taper;
        const h = 0.095 * taper;
        pushEllipsoid(r.placa, { center: [0, 0.125, z], radii: [w, h, 0.112], exponent: 0.6 });
        // Placa dorsal sobreposta (tergito de centopeia)
        pushEllipsoid(r.acento, { center: [0, 0.185 * taper + 0.02, z - 0.01], radii: [w * 0.94, 0.044, 0.095], dome: true, exponent: 0.58 });
        // Conector articulado entre este segmento e o próximo (flexiona junto na onda S sem haste rígida atravessando!)
        if (i + 1 < count) {
          pushCylinder(r.junta, { center: [0, 0.115, z - step * 0.5], length: step * 0.72, radiusBottom: 0.056 * taper, radiusTop: 0.056 * taper, sides: sides(sketch, 10), axis: 'z' });
        }
        if (sketch.lod === 0) {
          // Crista dorsal articulada + espiráculos laterais luminosos + anel fole entre segmentos!
          pushFrustum(r.junta, { center: [0, 0.22 * taper + 0.03, z - 0.01], length: 0.068, axis: 'z', bottom: [0.046, 0.026], top: [0.028, 0.018] });
          for (const side of [-1, 1]) {
            pushBox(r.junta, [side * (w * 0.94), 0.135, z], [0.018, 0.032, 0.056]);
            pushBox(r.emissivo, [side * (w * 0.98), 0.135, z], [0.01, 0.014, 0.032]);
          }
          if (i + 1 < count) {
            pushBand(r.junta, [0, 0.118, z - step * 0.5], 0.088 * taper, 0.042, 'z');
          }
        }
        if (i === 0) {
          pushBox(r.emissivo, [0, 0.135, z + 0.105], [0.068, 0.028, 0.014]);
        }
      }
      addPoint(sketch, 'nucleo', [0, 0.135, zStart + 0.11], [0, 0, 1], true);
      return;
    }

    case 'centauro': {
      // Coluna dupla: corpo inferior equino blindado (barda + costelas) + tronco superior humanoide em camadas!
      pushCylinder(r.junta, { center: [0, 0.14, -0.02], length: 0.66, radiusBottom: 0.064, radiusTop: 0.064, sides: sides(sketch, 12), axis: 'z' });
      pushEllipsoid(r.placa, { center: [0, 0.155, 0.2], radii: [0.168, 0.142, 0.195], exponent: 0.62 });
      pushCylinder(r.junta, { center: [0, 0.145, -0.04], length: 0.22, radiusBottom: 0.115, radiusTop: 0.115, sides: sides(sketch, 14), axis: 'z' });
      pushEllipsoid(r.placa, { center: [0, 0.155, -0.25], radii: [0.162, 0.14, 0.175], exponent: 0.64 });
      pushFrustum(r.acento, { center: [0, 0.28, -0.14], length: 0.24, axis: 'z', bottom: [0.18, 0.045], top: [0.22, 0.05] });
      // Tronco humanoide vertical nascendo sobre o peito equino
      pushCylinder(r.junta, { center: [0, 0.34, 0.22], length: 0.2, radiusBottom: 0.064, radiusTop: 0.058, sides: sides(sketch, 12) });
      pushFrustum(r.placa, { center: [0, 0.54, 0.22], length: 0.28, bottom: [0.22, 0.17], top: [0.32, 0.22] });
      pushFrustum(r.acento, { center: [0, 0.69, 0.215], length: 0.036, bottom: [0.15, 0.13], top: [0.12, 0.1] });
      if (sketch.lod === 0) {
        // Barda equina lateral + pistões abdominais + peitorais ventilados do tronco superior!
        for (const side of [-1, 1]) {
          pushVentGrille(sketch, [side * 0.165, 0.17, 0.18], [0.018, 0.072, 0.14], 'x', 3);
          pushHydraulicPiston(sketch, [side * 0.075, 0.26, 0.23], [side * 0.085, 0.42, 0.23], 0.011);
          pushVentGrille(sketch, [side * 0.095, 0.53, 0.32], [0.068, 0.048, 0.016], 'z', 3);
          pushFrustum(r.placa, { center: [side * 0.16, 0.18, -0.24], length: 0.14, axis: 'z', bottom: [0.034, 0.095], top: [0.028, 0.08] });
        }
      }
      pushBox(r.junta, [0, 0.57, 0.325], [0.088, 0.064, 0.018]);
      pushBox(r.emissivo, [0, 0.57, 0.332], [0.068, 0.044, 0.014]);
      addPoint(sketch, 'nucleo', [0, 0.57, 0.34], [0, 0, 1], true);
      return;
    }

    case 'tanque': {
      // Casco baixo blindado de tanque com blocos de blindagem reativa (ERA), grades de motor e torre superior.
      pushFrustum(r.placa, { center: [0, 0.14, 0.01], length: 0.22, bottom: [0.36, 0.34], top: [0.32, 0.3] });
      pushFrustum(r.junta, { center: [0, 0.28, 0], length: 0.08, bottom: [0.26, 0.24], top: [0.24, 0.22] });
      pushFrustum(r.placa, { center: [0, 0.39, 0], length: 0.16, bottom: [0.3, 0.26], top: [0.26, 0.22] });
      pushBox(r.acento, [0, 0.16, 0.17], [0.26, 0.075, 0.025]);
      if (sketch.lod === 0) {
        // Blocos ERA frontais + grades do motor traseiro + sensores ópticos na torre!
        for (const side of [-1, 1]) {
          pushBox(r.placa, [side * 0.085, 0.16, 0.184], [0.072, 0.056, 0.018]);
          pushVentGrille(sketch, [side * 0.162, 0.15, 0.01], [0.02, 0.088, 0.16], 'x', 4);
          pushOpticLens(sketch, [side * 0.105, 0.4, 0.125], 0.016, 0.018, 'z', 1);
        }
        pushVentGrille(sketch, [0, 0.16, -0.158], [0.22, 0.095, 0.018], 'z', 4);
      }
      pushBox(r.emissivo, [0, 0.4, 0.128], [0.095, 0.038, 0.016]);
      addPoint(sketch, 'nucleo', [0, 0.4, 0.14], [0, 0, 1], true);
      return;
    }

    case 'hover': {
      // Tronco aerodinâmico em quilha/disco antigravidade com tomadas de ar e verniers de atitude!
      pushFrustum(r.placa, { center: [0, 0.11, 0], length: 0.16, bottom: [0.28, 0.28], top: [0.34, 0.32] });
      pushEllipsoid(r.acento, { center: [0, 0.14, 0], radii: [0.21, 0.048, 0.21], exponent: 0.68 });
      pushFrustum(r.placa, { center: [0, 0.33, 0], length: 0.28, bottom: [0.24, 0.22], top: [0.32, 0.24] });
      if (sketch.lod === 0) {
        for (const side of [-1, 1]) {
          pushVentGrille(sketch, [side * 0.095, 0.34, 0.118], [0.068, 0.052, 0.016], 'z', 3);
          pushThrusterBell(sketch, {
            center: [side * 0.145, 0.085, -0.115],
            length: 0.064,
            throatRadius: 0.022,
            exitRadius: 0.034,
            axis: 'y',
            exhaustDir: -1,
            ribs: 4,
            glow: true,
          });
        }
      }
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
    // Leque de penas esculpidas em 2 camadas de galinha / ave erguido na garupa com gimbal mecânico!
    const lift = 0.14 + curl * 0.16;
    pushFrustum(r.junta, { center: [0, 0.02, -0.032], length: 0.068, axis: 'z', bottom: [0.078, 0.056], top: [0.056, 0.048] });
    if (sketch.lod === 0) {
      pushJointDrum(sketch, [0, 0.02, -0.032], 0.092, 0.028, 'x');
    }
    const feathers = sketch.lod === 0 ? 7 : 5;
    for (let i = 0; i < feathers; i += 1) {
      const k = (i - (feathers - 1) / 2) / ((feathers - 1) / 2); // -1 .. +1
      const tip: Vec3 = [k * 0.165 * len, (lift + 0.15 - Math.abs(k) * 0.05) * len, (-0.24 - (1 - Math.abs(k)) * 0.11) * len];
      const base: Vec3 = [k * 0.032, 0.015, -0.025];
      if (sketch.lod === 0) {
        pushSculptedFeather(i % 2 === 0 ? r.acento : r.placa, base, tip, 0.05, 0.016, 0.016, [k * 0.016, 0.038 * len, -0.025]);
      } else {
        pushBeam(i % 2 === 0 ? r.acento : r.placa, base, tip, [0.044, 0.018], [0.016, 0.01]);
      }
    }
    // Segunda camada de penas coberteiras arqueadas por cima da base da cauda (LOD0)
    if (sketch.lod === 0) {
      for (const k of [-0.6, 0, 0.6]) {
        const base: Vec3 = [k * 0.024, 0.032, -0.02];
        const tip: Vec3 = [k * 0.095 * len, (lift + 0.09) * len, -0.17 * len];
        pushSculptedFeather(r.placa, base, tip, 0.046, 0.018, 0.018, [0, 0.03, -0.014]);
      }
    }
    return;
  }

  if (tail.tipo === 'escorpiao') {
    // Cauda de escorpião ampliada (~55%+ maior e bem mais alta):
    // Sobe por trás do jetpack/asas e arqueia BEM ACIMA da cabeça/chifres com ferrão ameaçador sem nunca atravessar o crânio!
    const pts: Vec3[] = [
      [0, 0, 0.008],
      [0, 0.08 * len, -0.26 * len],
      [0, 0.36 * len, -0.46 * len],
      [0, 0.72 * len, -0.48 * len],
      [0, 1.04 * len, -0.32 * len],
      [0, 1.18 * len, -0.08 * len],
      [0, 1.12 * len, 0.14 * len],
    ];
    const ws = [0.092, 0.084, 0.076, 0.068, 0.062, 0.058, 0.066];

    // Capuz blindado na raiz pélvica da cauda
    if (sketch.lod === 0) {
      pushFrustum(r.placa, {
        center: [0, 0.02, -0.05],
        length: 0.092,
        bottom: [0.115, 0.105],
        top: [0.086, 0.084],
      });
      pushCurvedLoft(r.placa, {
        points: pts,
        radii: ws.map((w) => [w * 0.52, w * 0.48] as const),
        subdivisions: 4,
        segments: 14,
        exponent: 0.62,
      });
      for (let i = 1; i < pts.length - 1; i += 1) {
        const p = pts[i]!;
        const wi = ws[i]!;
        pushJointDrum(sketch, p, wi * 1.32, wi * 0.58, 'x');
        // Placa dorsal segmentada do metassoma (carapaça sobreposta)
        pushFrustum(r.acento, {
          center: [0, p[1] + wi * 0.4, p[2] - wi * 0.22],
          length: 0.048,
          bottom: [wi * 0.88, 0.072],
          top: [wi * 0.48, 0.042],
        });
        // Aletas/espinhos laterais energéticos nos segmentos superiores
        if (i >= 2 && i <= 5) {
          for (const s of [-1, 1]) {
            pushBox(r.junta, [s * wi * 0.58, p[1] + wi * 0.06, p[2] - wi * 0.06], [0.018, 0.032, 0.052]);
          }
        }
      }
    } else {
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        pushBeam(i % 2 === 0 ? r.placa : r.acento, a, b, [ws[i]!, ws[i]!], [ws[i + 1]!, ws[i + 1]!]);
        if (hi && i > 0) pushEllipsoid(r.junta, { center: a, radii: [ws[i]! * 0.58, ws[i]! * 0.58, ws[i]! * 0.58] });
      }
    }

    // Bulbo de veneno (telson) ampliado + núcleo bioluminescente + ferrão curvo longo!
    const bulb = pts[pts.length - 1]!;
    pushEllipsoid(r.acento, { center: bulb, radii: [0.052, 0.05, 0.068], exponent: 0.7 });
    if (sketch.lod === 0) {
      // Anel blindado na base do telson + glândulas laterais brilhantes
      pushJointDrum(sketch, [0, bulb[1] + 0.014, bulb[2] - 0.045], 0.076, 0.032, 'x');
      for (const s of [-1, 1]) {
        pushEllipsoid(r.emissivo, {
          center: [s * 0.044, bulb[1], bulb[2] + 0.008],
          radii: [0.014, 0.02, 0.032],
        });
      }
      pushCurvedLoft(r.emissivo, {
        points: [
          [0, bulb[1] + 0.004, bulb[2] + 0.028],
          [0, bulb[1] + 0.018, bulb[2] + 0.125 * len],
          [0, bulb[1] - 0.028, bulb[2] + 0.215 * len],
          [0, bulb[1] - 0.115, bulb[2] + 0.255 * len],
        ],
        radii: [
          [0.022, 0.022],
          [0.016, 0.016],
          [0.01, 0.01],
          [0.0025, 0.0025],
        ],
        subdivisions: 3,
        segments: 10,
        exponent: 0.72,
      });
    } else {
      pushBeam(r.emissivo, bulb, [0, bulb[1] - 0.095, bulb[2] + 0.24 * len], [0.034, 0.034], [0.004, 0.004]);
    }
    return;
  }

  // Caudas segmentadas de alta fidelidade (felina, réptil, mecânica, preênsil, clava, lâmina):
  // - Capuz blindado na raiz pélvica com atuadores laterais
  // - Vértebras articuladas com tambores rotativos + placas dorsais sobrepostas + quilha ventral
  // - Pontas esculpidas de assinatura (pluma em camadas, lâmina de plasma, clava com espinhos, garra preênsil!)
  const segments = tail.tipo === 'preensil' || tail.tipo === 'felina' ? 6 : 5;
  const thickScale = Math.max(0.7, Math.min(1.4, tail.espessura ?? 1));
  const baseThick = (tail.tipo === 'reptil' || tail.tipo === 'clava' ? 0.09 : tail.tipo === 'mecanica' ? 0.076 : 0.056) * thickScale;
  const totalLen = (tail.tipo === 'preensil' ? 0.7 : tail.tipo === 'reptil' ? 0.66 : 0.58) * len;

  // Capuz blindado de transição na raiz da pelve (elimina aspecto de "tubo colado na bunda")
  if (sketch.lod === 0) {
    pushFrustum(r.placa, {
      center: [0, 0.012, -0.028],
      length: 0.072,
      axis: 'z',
      bottom: [baseThick * 1.15, baseThick * 1.05],
      top: [baseThick * 1.38, baseThick * 1.22],
    });
  }

  const pts: Vec3[] = [[0, 0, 0.01]];
  let y = 0;
  let z = 0;
  const segLen = totalLen / segments;
  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    let pitch = -0.18 + curl * 0.85 * t;
    if (tail.tipo === 'preensil') {
      pitch = -0.22 + (0.65 + curl * 0.6) * t * t * 2.2;
    } else if (tail.tipo === 'felina') {
      pitch = -0.25 + Math.sin(t * Math.PI) * 0.45 + curl * 0.7 * t;
    }
    const dz = -Math.cos(pitch) * segLen;
    const dy = Math.sin(pitch) * segLen;
    y += dy;
    z += dz;
    pts.push([0, y, z]);
  }

  if (sketch.lod === 0) {
    const radii = pts.map((_, idx) => {
      const t = idx / segments;
      const w = baseThick * (1 - t * 0.62);
      return [w * 0.48, w * 0.44] as const;
    });
    // Miolo articulado flexível em loft contínuo
    pushCurvedLoft(r.junta, {
      points: pts,
      radii: radii.map(([rx, ry]) => [rx * 0.84, ry * 0.84] as const),
      subdivisions: 4,
      segments: 12,
      exponent: 0.82,
    });
    // Segmentos blindados individuais sobrepostos em escama ao longo da curva da cauda!
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const tMid = (i + 0.5) / segments;
      const w = baseThick * (1 - tMid * 0.62);
      const mid = lerp3(a, b, 0.5);
      const segStart = lerp3(a, b, 0.1);
      const segEnd = lerp3(a, b, 0.88);
      // Casco blindado do segmento (alterna cor na cauda mecânica)
      const shellRegion = tail.tipo === 'mecanica' && i % 2 === 1 ? r.acento : r.placa;
      pushBeam(shellRegion, segStart, segEnd, [w * 1.12, w * 0.98], [w * 0.92, w * 0.82]);
      // Tambor articular entre vértebras
      if (i > 0) {
        pushJointDrum(sketch, a, w * 1.2, w * 0.5, 'x');
      }
      // Placas dorsais esculpidas / espinhos vertebrais
      if (tail.tipo === 'reptil' || tail.tipo === 'lamina') {
        pushBeam(r.acento, [0, mid[1] + w * 0.35, mid[2] + 0.01], [0, mid[1] + w * 0.92, mid[2] - 0.032], [w * 0.24, 0.042], [0.004, 0.008]);
      } else if (tail.tipo === 'mecanica' || tail.tipo === 'clava') {
        pushFrustum(r.acento, {
          center: [0, mid[1] + w * 0.46, mid[2]],
          length: 0.026,
          bottom: [w * 0.66, segLen * 0.58],
          top: [w * 0.38, segLen * 0.38],
        });
      } else {
        // Placa dorsal suave estilo Zoids Liger/Panther nas caudas felina/preênsil
        pushFrustum(i % 2 === 0 ? r.acento : r.placa, {
          center: [0, mid[1] + w * 0.42, mid[2]],
          length: 0.018,
          bottom: [w * 0.58, segLen * 0.52],
          top: [w * 0.32, segLen * 0.34],
        });
      }
    }
  } else {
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
  }

  const tip = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2]!;
  const dir = normalize([tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]]);

  if (tail.tipo === 'clava') {
    // Clava anquilossauro blindada com 6 espinhos radiais e núcleo de impacto luminoso!
    const head: Vec3 = [tip[0] + dir[0] * 0.055, tip[1] + dir[1] * 0.055, tip[2] + dir[2] * 0.055];
    pushEllipsoid(r.acento, { center: head, radii: [0.076, 0.06, 0.092], exponent: 0.58 });
    pushBox(r.emissivo, head, [0.036, 0.072, 0.044]);
    for (const side of [-1, 1]) {
      pushBeam(r.junta, head, [head[0] + side * 0.118, head[1] + 0.018, head[2] + dir[2] * 0.02], [0.028, 0.028], [0.004, 0.004]);
      if (sketch.lod === 0) {
        pushBeam(r.junta, head, [head[0] + side * 0.088, head[1] + 0.052, head[2] - dir[2] * 0.035], [0.022, 0.022], [0.003, 0.003]);
      }
    }
  } else if (tail.tipo === 'lamina') {
    // Lâmina caudal foice/alabarda biselada (Gundam Barbatos / Zoids Liger) com guarda dupla e gume energizado!
    pushEllipsoid(r.junta, { center: tip, radii: [0.034, 0.038, 0.042] });
    pushSculptedBlade(sketch, {
      base: [tip[0], tip[1], tip[2] + 0.01],
      length: 0.28,
      width: 0.135,
      thickness: 0.028,
      curve: 0.048,
      orientation: 'back',
      style: 'scythe',
      bladeRegion: 'acento',
      edgeRegion: 'emissivo',
      spineRib: true,
      edgeStrip: true,
    });
    if (sketch.lod === 0) {
      for (const side of [-1, 1]) {
        pushBeam(r.placa, tip, [tip[0] + side * 0.076, tip[1] + 0.018, tip[2] - 0.055], [0.022, 0.038], [0.004, 0.008]);
      }
    }
  } else if (tail.tipo === 'preensil') {
    // Ponta preênsil mecânica com 3 garras articuladas de pegada!
    pushEllipsoid(r.junta, { center: tip, radii: [0.024, 0.024, 0.024] });
    for (let k = 0; k < 3; k += 1) {
      const a = (k / 3) * Math.PI * 2;
      const sx = Math.cos(a) * 0.024;
      const sy = Math.sin(a) * 0.024;
      const mid: Vec3 = [tip[0] + sx + dir[0] * 0.038, tip[1] + sy + dir[1] * 0.038, tip[2] + dir[2] * 0.038];
      const clawEnd: Vec3 = [tip[0] + sx * 0.4 + dir[0] * 0.075, tip[1] + sy * 0.4 + dir[1] * 0.075, tip[2] + dir[2] * 0.075];
      pushBeam(r.acento, tip, mid, [0.013, 0.013], [0.01, 0.01]);
      pushBeam(r.junta, mid, clawEnd, [0.01, 0.01], [0.0025, 0.0025]);
    }
  } else if (tail.tipo === 'mecanica') {
    // Ponta estabilizadora com aletas em cruz + micro-propulsor luminoso!
    pushEllipsoid(r.junta, { center: tip, radii: [0.026, 0.026, 0.032] });
    for (const side of [-1, 1]) {
      pushBeam(r.acento, tip, [tip[0] + side * 0.068 + dir[0] * 0.05, tip[1] + dir[1] * 0.05, tip[2] + dir[2] * 0.05], [0.012, 0.034], [0.006, 0.014]);
    }
    pushEllipsoid(r.emissivo, { center: [tip[0] + dir[0] * 0.036, tip[1] + dir[1] * 0.036, tip[2] + dir[2] * 0.036], radii: [0.016, 0.016, 0.02] });
  } else if (tail.tipo === 'felina') {
    // Tufo blindado estilizado em 3 lâminas emplumadas (estilo Liger/Panther mecha)
    pushEllipsoid(r.junta, { center: tip, radii: [0.022, 0.022, 0.024] });
    const tipEnd: Vec3 = [tip[0] + dir[0] * 0.11, tip[1] + dir[1] * 0.11, tip[2] + dir[2] * 0.11];
    if (sketch.lod === 0) {
      pushSculptedFeather(r.acento, tip, tipEnd, 0.044, 0.014, 0.018, [0, 0.016, 0]);
      for (const side of [-1, 1]) {
        pushSculptedFeather(r.placa, tip, [tipEnd[0] + side * 0.032, tipEnd[1] - 0.006, tipEnd[2] + 0.012], 0.034, 0.012, 0.014, [side * 0.01, 0.006, 0]);
      }
    } else {
      pushEllipsoid(r.acento, { center: tip, radii: [0.028, 0.026, 0.04] });
    }
  } else if (tail.tipo === 'reptil') {
    // Ponta réptil afiada com aletas laterais estabilizadoras
    const tipEnd: Vec3 = [tip[0] + dir[0] * 0.12, tip[1] + dir[1] * 0.12, tip[2] + dir[2] * 0.12];
    pushBeam(r.acento, tip, tipEnd, [0.032, 0.028], [0.004, 0.004]);
    if (sketch.lod === 0) {
      for (const side of [-1, 1]) {
        pushBeam(r.acento, tip, [tip[0] + side * 0.052 + dir[0] * 0.06, tip[1] + dir[1] * 0.06, tip[2] + dir[2] * 0.06], [0.012, 0.036], [0.004, 0.008]);
      }
    }
  }
}

/** Asas dorsais no socket_wing (dorso alto). */
export function buildDorsalWings(sketch: PartSketch, wing: WingCustom): void {
  if (wing.tipo === 'nenhuma' || wing.tipo === 'padrao') return;
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const span = wing.envergadura;
  const wingTiltRad = ((wing.inclinacao ?? 0) * Math.PI) / 180;

  // Ponte dorsal de fixação das asas (entra 2 cm nas costas para conexão total).
  pushBox(r.junta, [0, 0, 0.008], [0.16, 0.09, 0.05]);
  const wingVertStarts = Object.values(r).map((builder) => ({ builder, start: builder.positions.length }));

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
      if (sketch.lod === 0) {
        pushJointDrum(sketch, root, 0.056, 0.032, 'z');
      } else {
        pushEllipsoid(r.junta, { center: root, radii: [0.032, 0.032, 0.032] });
      }
      pushBeam(r.placa, root, mid, [0.058, 0.028], [0.042, 0.022]);
      pushBeam(r.junta, mid, tip, [0.032, 0.02], [0.014, 0.012]);
      const feathers = sketch.lod === 0 ? 6 : 4;
      for (let i = 0; i < feathers; i += 1) {
        const t = i / (feathers - 1);
        const fBase = lerp3(root, tip, 0.28 + t * 0.64);
        const fTip: Vec3 = [side * (0.18 + t * 0.29) * span, (-0.26 + t * 0.35) * span, -0.18 - t * 0.06];
        if (sketch.lod === 0) {
          pushSculptedFeather(r.acento, fBase, fTip, 0.082, 0.022, 0.016, [side * 0.016, 0.012, -0.022]);
        } else {
          pushBeam(r.acento, fBase, fTip, [0.088, 0.015], [0.024, 0.01]);
        }
      }
      if (sketch.lod === 0) {
        // Coberteiras superiores sobrepostas (segunda camada de penas blindadas!)
        for (let i = 0; i < 3; i += 1) {
          const t = (i + 0.4) / 3;
          const cBase = lerp3(root, mid, t);
          const cTip: Vec3 = [side * (0.16 + t * 0.2) * span, (-0.06 + t * 0.16) * span, -0.13 - t * 0.04];
          pushSculptedFeather(r.placa, cBase, cTip, 0.066, 0.024, 0.018, [0, 0.01, -0.012]);
        }
      }
    } else if (wing.tipo === 'membrana') {
      const lowerRoot: Vec3 = [side * 0.068, -0.05, -0.04];
      const elbow: Vec3 = [side * 0.24 * span, 0.28 * span, -0.08];
      const wingTip: Vec3 = [side * 0.48 * span, 0.22 * span, -0.18];
      const midTip: Vec3 = [side * 0.38 * span, -0.02 * span, -0.18];
      const innerTip: Vec3 = [side * 0.22 * span, -0.08 * span, -0.14];
      pushBeam(r.junta, root, elbow, [0.034, 0.024], [0.024, 0.018]);
      if (hi) {
        pushEllipsoid(r.junta, { center: elbow, radii: [0.024, 0.024, 0.024] });
        pushBeam(r.acento, elbow, [elbow[0] + side * 0.025, elbow[1] + 0.048, elbow[2] + 0.012], [0.018, 0.014], [0.004, 0.004]);
      }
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
      // Asas mecânicas de caça supersônico: raiz carenada + perfil principal + estabilizadores verticais em V + winglets + turbinas De Laval duplas!
      const tip: Vec3 = [side * 0.44 * span, 0.06 * span, -0.18];
      if (sketch.lod === 0) {
        // Carenagem aerodinâmica da raiz da asa + estabilizador caudal inclinado em V
        pushFrustum(r.placa, { center: [side * 0.11, 0.015, -0.05], length: 0.12, axis: 'z', bottom: [0.095, 0.07], top: [0.068, 0.052] });
        pushBeam(r.acento, [side * 0.085, 0.03, -0.085], [side * 0.175 * span, 0.175 * span, -0.22], [0.072, 0.016], [0.024, 0.01]);
      }
      pushBeam(r.placa, root, tip, [0.135, 0.036], [0.048, 0.018]);
      if (sketch.lod === 0) {
        // Winglet dobrado para cima na ponta + flap traseiro + luz de navegação!
        pushBeam(r.acento, tip, [tip[0] + side * 0.03, tip[1] + 0.095, tip[2] - 0.04], [0.042, 0.014], [0.016, 0.01]);
        pushBeam(r.acento, [side * 0.11, -0.02, -0.09], [side * 0.36 * span, 0.02 * span, -0.2], [0.045, 0.014], [0.022, 0.01]);
        pushEllipsoid(r.emissivo, { center: tip, radii: [0.014, 0.01, 0.018] });
        // Nacele da turbina com bocal De Laval traseiro + cone de entrada frontal!
        const podX = side * 0.18 * span;
        pushCylinder(r.placa, { center: [podX, -0.02, -0.08], length: 0.15, radiusBottom: 0.048, radiusTop: 0.044, sides: 16, axis: 'z' });
        pushCylinder(r.acento, { center: [podX, -0.02, 0.005], length: 0.032, radiusBottom: 0.036, radiusTop: 0.018, sides: 12, axis: 'z' });
        pushThrusterBell(sketch, {
          center: [podX, -0.02, -0.195],
          length: 0.092,
          throatRadius: 0.032,
          exitRadius: 0.045,
          axis: 'z',
          exhaustDir: -1,
          ribs: 6,
          glow: true,
        });
      } else {
        pushCylinder(r.junta, { center: [side * 0.17 * span, -0.02, -0.11], length: 0.18, radiusBottom: 0.042, radiusTop: 0.036, sides: sides(sketch, 10), axis: 'z' });
        pushCylinder(r.emissivo, { center: [side * 0.17 * span, -0.02, -0.2], length: 0.02, radiusBottom: 0.032, radiusTop: 0.036, sides: sides(sketch, 8), axis: 'z' });
      }
    }
  }

  // Inclinação customizada das asas ao redor do pivô dorsal (mantém a ponte de acoplamento fixa nas costas).
  if (Math.abs(wingTiltRad) > 1e-4) {
    const cosW = Math.cos(wingTiltRad);
    const sinW = Math.sin(wingTiltRad);
    const py = 0.01;
    const pz = -0.01;
    for (const { builder, start } of wingVertStarts) {
      for (let i = start; i < builder.positions.length; i += 3) {
        const dy = builder.positions[i + 1]! - py;
        const dz = builder.positions[i + 2]! - pz;
        builder.positions[i + 1] = py + dy * cosW - dz * sinW;
        builder.positions[i + 2] = pz + dy * sinW + dz * cosW;
        const ny = builder.normals[i + 1]!;
        const nz = builder.normals[i + 2]!;
        builder.normals[i + 1] = ny * cosW - nz * sinW;
        builder.normals[i + 2] = ny * sinW + nz * cosW;
      }
    }
  }
}

/** Pod funcional no socket_back (centro das costas — NUNCA cauda!). */
export function buildBackPod(sketch: PartSketch, podInput: BackPodType | BackPodCustom): void {
  const pod: BackPodType = typeof podInput === 'string' ? podInput : podInput.tipo;
  if (pod === 'nenhum' || pod === 'padrao') return;
  const abertura = typeof podInput === 'string' ? 1 : Math.max(0.75, Math.min(1.45, podInput.abertura ?? 1));
  const tiltDeg = typeof podInput === 'string' ? 0 : Math.max(-25, Math.min(35, podInput.inclinacao ?? 0));
  const r = sketch.regions;
  const hi = sketch.lod < 2;

  // Placa de acoplamento dorsal (entra 2 cm nas costas)
  pushBox(r.junta, [0, 0, 0.006], [0.14 * Math.max(1, abertura * 0.92), 0.16, 0.036]);

  switch (pod) {
    case 'mochila':
      pushFrustum(r.placa, { center: [0, -0.01, -0.072], length: 0.25, bottom: [0.21 * abertura, 0.12], top: [0.24 * abertura, 0.13] });
      pushBox(r.acento, [0, 0.04, -0.132], [0.15 * abertura, 0.07, 0.024]);
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [0, -0.055, -0.134], [0.14 * abertura, 0.065, 0.016], 'z', 3);
      }
      pushBox(r.emissivo, [0, 0.095, -0.125], [0.11 * abertura, 0.02, 0.014]);
      return;
    case 'propulsor': {
      const podW = 0.22 * Math.max(0.9, abertura);
      pushFrustum(r.placa, { center: [0, 0, -0.065], length: 0.22, bottom: [podW, 0.11], top: [podW + 0.02, 0.12] });
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [0, 0.01, -0.122], [0.15 * Math.max(0.88, abertura), 0.088, 0.016], 'z', 4);
      }
      const thrStarts = Object.values(r).map((builder) => ({ builder, start: builder.positions.length }));
      for (const side of [-1, 1]) {
        const x = side * 0.08 * abertura;
        if (abertura > 1.05) {
          pushBox(r.junta, [side * 0.04 * abertura, -0.07, -0.082], [0.08 * abertura, 0.06, 0.05]);
        }
        if (sketch.lod === 0) {
          pushThrusterBell(sketch, {
            center: [x, -0.145, -0.088],
            length: 0.115,
            throatRadius: 0.034,
            exitRadius: 0.05,
            axis: 'y',
            exhaustDir: -1,
            ribs: 6,
            glow: true,
          });
        } else {
          pushCylinder(r.junta, { center: [x, -0.14, -0.088], length: 0.11, radiusBottom: 0.048, radiusTop: 0.034, sides: sides(sketch, 10) });
          pushCylinder(r.emissivo, { center: [x, -0.198, -0.088], length: 0.022, radiusBottom: 0.038, radiusTop: 0.042, sides: sides(sketch, 8) });
        }
        if (hi) pushCylinder(r.acento, { center: [x, 0.08, -0.088], length: 0.09, radiusBottom: 0.03, radiusTop: 0.024, sides: sides(sketch, 8) });
      }
      if (Math.abs(tiltDeg) > 0.5) {
        const rad = (tiltDeg * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const py = -0.08;
        const pz = -0.088;
        for (const { builder, start } of thrStarts) {
          for (let i = start; i < builder.positions.length; i += 3) {
            const dy = builder.positions[i + 1]! - py;
            const dz = builder.positions[i + 2]! - pz;
            builder.positions[i + 1] = py + dy * c - dz * s;
            builder.positions[i + 2] = pz + dy * s + dz * c;
            const ny = builder.normals[i + 1]!;
            const nz = builder.normals[i + 2]!;
            builder.normals[i + 1] = ny * c - nz * s;
            builder.normals[i + 2] = ny * s + nz * c;
          }
        }
      }
      return;
    }
    case 'tanque': {
      const tankX = 0.155 * abertura;
      pushBox(r.placa, [0, 0, -0.055], [Math.max(0.18, tankX * 1.4), 0.18, 0.09]);
      for (const side of [-1, 1]) {
        pushBox(r.junta, [side * (tankX * 0.65), 0, -0.075], [tankX * 0.72, 0.06, 0.05]);
        pushCylinder(r.acento, { center: [side * tankX, -0.01, -0.082], length: 0.28, radiusBottom: 0.046, radiusTop: 0.046, sides: sides(sketch, 14) });
        pushEllipsoid(r.junta, { center: [side * tankX, 0.13, -0.082], radii: [0.044, 0.03, 0.044], dome: true });
        if (sketch.lod === 0) {
          pushBand(r.junta, [side * tankX, 0.06, -0.082], 0.05, 0.018);
          pushBand(r.junta, [side * tankX, -0.08, -0.082], 0.05, 0.018);
        }
      }
      return;
    }
    case 'radar': {
      const dishX = 0.08 * abertura;
      pushBox(r.placa, [0, 0, -0.06], [0.16, 0.16, 0.09]);
      pushBeam(r.junta, [0.05, 0.05, -0.06], [dishX, 0.22, -0.09], [0.032, 0.032], [0.022, 0.022]);
      const radStarts = Object.values(r).map((builder) => ({ builder, start: builder.positions.length }));
      pushCylinder(r.acento, { center: [dishX, 0.24, -0.06], length: 0.032, radiusBottom: 0.095, radiusTop: 0.068, sides: sides(sketch, 16), axis: 'z' });
      pushOpticLens(sketch, [dishX, 0.24, -0.032], 0.018, 0.036, 'z', 1);
      if (Math.abs(tiltDeg) > 0.5) {
        const rad = -(tiltDeg * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const py = 0.23;
        const pz = -0.075;
        for (const { builder, start } of radStarts) {
          for (let i = start; i < builder.positions.length; i += 3) {
            const dy = builder.positions[i + 1]! - py;
            const dz = builder.positions[i + 2]! - pz;
            builder.positions[i + 1] = py + dy * c - dz * s;
            builder.positions[i + 2] = pz + dy * s + dz * c;
            const ny = builder.normals[i + 1]!;
            const nz = builder.normals[i + 2]!;
            builder.normals[i + 1] = ny * c - nz * s;
            builder.normals[i + 2] = ny * s + nz * c;
          }
        }
      }
      return;
    }
    case 'canhao_dorsal': {
      // Canhão duplo dorsal elevado (estilo Zoids Command Wolf / Liger): largura e elevação personalizáveis,
      // mantendo os canos limpos acima da cabeça sem mirar na nuca!
      const barrelX = 0.096 * abertura;
      const baseW = Math.max(0.22, barrelX * 2 + 0.056);
      pushBox(r.placa, [0, 0.03, -0.06], [baseW, 0.14, 0.11]);
      const pivotY = 0.3;
      const pivotZ = -0.055;
      for (const side of [-1, 1]) {
        const x = side * barrelX;
        // Pilar estrutural elevado + tambor de articulação + pistão hidráulico traseiro de elevação
        pushBeam(r.junta, [x, 0.05, -0.065], [x, pivotY, pivotZ], [0.044, 0.046], [0.038, 0.04]);
        if (sketch.lod === 0) {
          pushJointDrum(sketch, [x, pivotY, pivotZ], 0.034, 0.046, 'x');
          pushHydraulicPiston(sketch, [x, 0.09, -0.105], [x, pivotY - 0.025, pivotZ - 0.02], 0.01);
        }
      }

      // Snapshot dos vértices antes de montar as cápsulas/canos elevados para inclinar todo o conjunto no pivô
      const regionStarts = Object.values(r).map((builder) => ({
        builder,
        start: builder.positions.length,
      }));

      for (const side of [-1, 1]) {
        const x = side * barrelX;
        pushBox(r.acento, [x, pivotY + 0.015, -0.015], [0.072, 0.078, 0.18]);
        pushCylinder(r.junta, {
          center: [x, pivotY + 0.015, 0.225],
          length: 0.34,
          radiusBottom: 0.026,
          radiusTop: 0.022,
          sides: sides(sketch, 12),
          axis: 'z',
        });
        if (sketch.lod === 0) {
          pushBand(r.placa, [x, pivotY + 0.015, 0.165], 0.034, 0.052, 'z');
          pushBand(r.acento, [x, pivotY + 0.015, 0.365], 0.032, 0.036, 'z');
          pushHydraulicPiston(sketch, [x, pivotY - 0.03, -0.03], [x, pivotY - 0.005, 0.09], 0.009);
        }
        pushCylinder(r.emissivo, {
          center: [x, pivotY + 0.015, 0.395],
          length: 0.018,
          radiusBottom: 0.018,
          radiusTop: 0.018,
          sides: sides(sketch, 10),
          axis: 'z',
        });
      }

      // Inclina os canos: base ~16° para cima (-0.28 rad) + elevação customizada (inclinacao positiva eleva ainda mais!)
      const pitchRad = -0.28 - (tiltDeg * Math.PI) / 180;
      const cosP = Math.cos(pitchRad);
      const sinP = Math.sin(pitchRad);
      for (const { builder, start } of regionStarts) {
        for (let i = start; i < builder.positions.length; i += 3) {
          const dy = builder.positions[i + 1]! - pivotY;
          const dz = builder.positions[i + 2]! - pivotZ;
          builder.positions[i + 1] = pivotY + dy * cosP - dz * sinP;
          builder.positions[i + 2] = pivotZ + dy * sinP + dz * cosP;

          const ny = builder.normals[i + 1]!;
          const nz = builder.normals[i + 2]!;
          builder.normals[i + 1] = ny * cosP - nz * sinP;
          builder.normals[i + 2] = ny * sinP + nz * cosP;
        }
      }
      return;
    }
    case 'capa':
      pushBox(r.junta, [0, 0.08, -0.045], [0.3 * abertura, 0.045, 0.055]);
      pushBeam(r.acento, [0, 0.08, -0.058], [0, -0.74, -0.2], [0.32 * abertura, 0.018], [0.5 * abertura, 0.016]);
      return;
  }
}
