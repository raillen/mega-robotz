// Gerador de modos de braço avançados (seção 5.3 do documento):
// - Braços substituídos por armas: serra elétrica, bazooka, canhão pesado, lâmina, martelo, broca, escudo
// - Membros animais: asa-braço (ave/galinha), pinça (escorpião/caranguejo/centopeia), pata dianteira (quadrúpede), pedipalpo (aranha)
// - Mão de macaco (5 dígitos alongados com polegar opositor) e pinça de mão
// Convenção do lado esquerdo (+X para fora, origem no ombro). O lado direito é espelhado automaticamente.

import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { ArmMode, FootType, HandType } from '../../model/customization.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';
import type { ArmBuildOptions, ArmFrame } from '../parts/arm.ts';
import { buildArm } from '../parts/arm.ts';
import { buildAnimalFoot } from './legs-feet.ts';

function shoulderHub(sketch: PartSketch, axisX = 0.04): void {
  const r = sketch.regions;
  pushCylinder(r.junta, { center: [axisX * 0.45, -0.02, 0.005], length: axisX + 0.04, radiusBottom: 0.034, radiusTop: 0.034, sides: sides(sketch, 10), axis: 'x' });
  pushEllipsoid(r.junta, { center: [axisX, -0.02, 0.008], radii: [0.05, 0.05, 0.05] });
  pushEllipsoid(r.placa, { center: [axisX + 0.012, 0.002, 0.01], radii: [0.072, 0.054, 0.088], exponent: 0.65 });
  pushBox(r.acento, [axisX + 0.078, 0.002, 0.01], [0.014, 0.042, 0.095]);
}

function upperArmToElbow(sketch: PartSketch, axisX = 0.04, elbowY = -0.3): void {
  const r = sketch.regions;
  pushCylinder(r.junta, { center: [axisX, (-0.02 + elbowY) / 2, 0.004], length: Math.abs(elbowY) - 0.02, radiusBottom: 0.032, radiusTop: 0.034, sides: sides(sketch, 10) });
  pushFrustum(r.placa, { center: [axisX, (-0.06 + elbowY + 0.03) / 2, 0.004], length: Math.abs(elbowY) - 0.09, bottom: [0.086, 0.09], top: [0.098, 0.1] });
  pushEllipsoid(r.junta, { center: [axisX, elbowY, 0.004], radii: [0.044, 0.044, 0.044] });
  addPoint(sketch, 'cotovelo', [axisX, elbowY, 0.004], [1, 0, 0], true);
}

/**
 * Constrói o braço no modo escolhido (`serra`, `bazooka`, `canhao`, `lamina`, `martelo`, `broca`, `escudo`,
 * `asa`, `pinca`, `pata`, `pedipalpo`, ou `membro` com mão personalizada).
 */
export function buildCustomArm(
  sketch: PartSketch,
  options: ArmBuildOptions,
  mode: Exclude<ArmMode, 'padrao'>,
  handType: HandType,
  quadrupedGroundY = -0.72,
  footType: FootType = 'pata_fera',
): ArmFrame | null {
  const r = sketch.regions;
  const hi = sketch.lod < 2;
  const axisX = 0.04;

  // 1. Modo membro normal com mão personalizada (ex.: mão de macaco ou pinça)
  if (mode === 'membro') {
    const useCustomHand = handType === 'macaco' || handType === 'pinca';
    const arm = buildArm(sketch, { ...options, replaceHand: useCustomHand });
    if (useCustomHand) {
      if (handType === 'macaco') {
        buildMonkeyHand(sketch, arm.axisX, arm.wristY, arm.forearmCenterZ + 0.004);
      } else {
        buildPincerTip(sketch, arm.axisX, arm.wristY, arm.forearmCenterZ + 0.004, 1.0);
      }
      addPoint(sketch, 'mao', [arm.axisX, arm.wristY - 0.2, arm.forearmCenterZ], [0, -1, 0]);
    }
    return arm;
  }

  // 2. Pata dianteira para quadrúpede (alcança exatamente quadrupedGroundY = -0.72 m!)
  if (mode === 'pata') {
    const gx = 0.045;
    pushEllipsoid(r.junta, { center: [gx, -0.02, 0], radii: [0.052, 0.052, 0.052] });
    pushEllipsoid(r.placa, { center: [gx + 0.008, -0.04, 0], radii: [0.072, 0.095, 0.088], exponent: 0.65 });
    const elbow: Vec3 = [gx + 0.005, quadrupedGroundY * 0.44, -0.045];
    const wrist: Vec3 = [gx + 0.005, quadrupedGroundY + 0.09, 0.015];
    pushBeam(r.placa, [gx, -0.04, 0], elbow, [0.105, 0.11], [0.082, 0.086]);
    pushEllipsoid(r.junta, { center: elbow, radii: [0.042, 0.042, 0.042] });
    pushBeam(r.placa, elbow, wrist, [0.082, 0.086], [0.068, 0.072]);
    pushBand(r.acento, [wrist[0], wrist[1] + 0.025, wrist[2]], 0.042, 0.022);
    pushEllipsoid(r.junta, { center: wrist, radii: [0.036, 0.032, 0.038] });
    const resolvedFoot = footType === 'padrao' || footType === 'bota' ? 'pata_fera' : footType;
    buildAnimalFoot(sketch, resolvedFoot, wrist[0], quadrupedGroundY, wrist[2], 4, 1.0);
    addPoint(sketch, 'mao', [wrist[0], quadrupedGroundY, wrist[2]], [0, -1, 0]);
    return null;
  }

  // 3. Asa no lugar do braço (ave, galinha, morcego, wyvern)
  if (mode === 'asa') {
    const root: Vec3 = [0.02, -0.01, 0];
    const wrist: Vec3 = [0.18, -0.06, -0.06];
    const tip: Vec3 = [0.34, -0.22, -0.14];
    pushEllipsoid(r.junta, { center: root, radii: [0.044, 0.044, 0.044] });
    pushBeam(r.placa, root, wrist, [0.078, 0.062], [0.056, 0.042]);
    pushEllipsoid(r.junta, { center: wrist, radii: [0.032, 0.032, 0.032] });
    pushBeam(r.placa, wrist, tip, [0.05, 0.034], [0.018, 0.016]);
    // 5 penas primárias e secundárias em leque compacto (estilo galinha/ave de guerra)
    const feathers = 5;
    for (let i = 0; i < feathers; i += 1) {
      const t = i / (feathers - 1);
      const bx = 0.07 + t * 0.24;
      const by = -0.04 - t * 0.14;
      const bz = -0.02 - t * 0.1;
      const fTip: Vec3 = [bx + 0.07, by - 0.24 + t * 0.04, bz - 0.12 - t * 0.05];
      pushBeam(i % 2 === 0 ? r.acento : r.placa, [bx, by, bz], fTip, [0.064, 0.016], [0.016, 0.01]);
    }
    addPoint(sketch, 'mao', tip, [1, -1, -1]);
    return null;
  }

  // 4. Pedipalpo articulado (aranha)
  if (mode === 'pedipalpo') {
    const p0: Vec3 = [0.02, -0.01, 0.01];
    const p1: Vec3 = [0.1, 0.04, 0.14];
    const p2: Vec3 = [0.07, -0.14, 0.24];
    const p3: Vec3 = [0.03, -0.24, 0.22];
    pushEllipsoid(r.junta, { center: p0, radii: [0.032, 0.032, 0.032] });
    pushBeam(r.placa, p0, p1, [0.044, 0.044], [0.036, 0.036]);
    pushEllipsoid(r.junta, { center: p1, radii: [0.024, 0.024, 0.024] });
    pushBeam(r.placa, p1, p2, [0.034, 0.034], [0.026, 0.026]);
    pushBeam(r.acento, p2, p3, [0.026, 0.026], [0.008, 0.008]);
    addPoint(sketch, 'mao', p3, [0, -1, 1]);
    return null;
  }

  // 5. Pinça grande de caranguejo / escorpião / forcípula de centopeia
  if (mode === 'pinca') {
    shoulderHub(sketch, axisX);
    const elbow: Vec3 = [axisX + 0.06, -0.16, 0.08];
    const wrist: Vec3 = [axisX + 0.04, -0.24, 0.24];
    pushBeam(r.placa, [axisX, -0.02, 0.01], elbow, [0.072, 0.072], [0.064, 0.064]);
    pushEllipsoid(r.junta, { center: elbow, radii: [0.04, 0.04, 0.04] });
    pushBeam(r.placa, elbow, wrist, [0.068, 0.068], [0.088, 0.088]);
    // Garra dupla em pinça apontando para frente (+Z)
    pushEllipsoid(r.acento, { center: [wrist[0], wrist[1], wrist[2] + 0.03], radii: [0.064, 0.056, 0.078], exponent: 0.7 });
    // Mandíbula externa da pinça
    pushBeam(r.acento, [wrist[0] + 0.028, wrist[1], wrist[2] + 0.06], [wrist[0] + 0.01, wrist[1] - 0.01, wrist[2] + 0.26], [0.044, 0.042], [0.008, 0.008]);
    // Mandíbula interna da pinça
    pushBeam(r.junta, [wrist[0] - 0.028, wrist[1], wrist[2] + 0.06], [wrist[0] - 0.006, wrist[1] - 0.01, wrist[2] + 0.24], [0.034, 0.034], [0.006, 0.006]);
    addPoint(sketch, 'ponto_impacto', [wrist[0], wrist[1], wrist[2] + 0.25], [0, 0, 1]);
    return null;
  }

  // 6. Braços substituídos por armas pesadas (weaponLimb: serra, bazooka, canhão, lâmina, martelo, broca, escudo)
  shoulderHub(sketch, axisX);
  upperArmToElbow(sketch, axisX, -0.3);

  switch (mode) {
    case 'serra': {
      // SERRA ELÉTRICA substituindo o antebraço e a mão:
      // Carcaça do motor blindada + protetor de mão + escape + barra guia longa + dentes ao redor de toda a corrente!
      const engY = -0.45;
      pushFrustum(r.placa, { center: [axisX, engY, 0.025], length: 0.24, bottom: [0.135, 0.17], top: [0.125, 0.145] });
      pushBox(r.acento, [axisX, engY + 0.02, 0.03], [0.148, 0.11, 0.12]);
      // Protetor de mão / barra superior da motosserra
      if (hi) {
        pushBeam(r.junta, [axisX - 0.06, engY + 0.08, 0.09], [axisX + 0.06, engY + 0.08, 0.09], [0.022, 0.022], [0.022, 0.022]);
        pushBox(r.acento, [axisX, engY - 0.08, 0.11], [0.11, 0.028, 0.038]);
      }
      // Escapamento lateral do motor da serra
      pushCylinder(r.junta, { center: [axisX + 0.075, engY + 0.04, -0.02], length: 0.1, radiusBottom: 0.024, radiusTop: 0.02, sides: sides(sketch, 8) });
      // Barra guia da motosserra descendo em -Y e projetada ligeiramente para +Z
      const barTop = -0.54;
      const barBot = -1.02;
      pushFrustum(r.junta, { center: [axisX, (barTop + barBot) / 2, 0.068], length: barTop - barBot, bottom: [0.026, 0.095], top: [0.032, 0.115] });
      pushBox(r.acento, [axisX, (barTop + barBot) / 2, 0.068], [0.034, (barTop - barBot) * 0.78, 0.048]);
      // Ponta arredondada da barra guia + dentes na ponta
      pushCylinder(r.junta, { center: [axisX, barBot, 0.068], length: 0.026, radiusBottom: 0.046, radiusTop: 0.046, sides: sides(sketch, 10), axis: 'x' });
      pushBeam(r.emissivo, [axisX, barBot - 0.035, 0.068], [axisX, barBot - 0.075, 0.078], [0.018, 0.022], [0.004, 0.004]);
      // Dentes da corrente da serra elétrica (frente + trás)
      const toothCount = hi ? 8 : 4;
      for (let i = 0; i < toothCount; i += 1) {
        const y = barTop - 0.035 - (i * (barTop - barBot - 0.05)) / Math.max(1, toothCount - 1);
        pushBeam(r.emissivo, [axisX, y, 0.112], [axisX, y - 0.018, 0.158], [0.018, 0.022], [0.004, 0.004]);
        pushBeam(r.junta, [axisX, y, 0.024], [axisX, y + 0.014, -0.014], [0.016, 0.02], [0.004, 0.004]);
      }
      addPoint(sketch, 'ponto_impacto', [axisX, barBot - 0.04, 0.09], [0, -1, 0]);
      return null;
    }

    case 'bazooka': {
      // BAZOOKA / LANÇA-FOGUETES substituindo o braço inteiro:
      // Tubo longo horizontal apontando para frente (+Z), cone traseiro de exaustão, ogiva carregada, mira óptica e empunhadura!
      const tubeY = -0.34;
      const tubeX = axisX + 0.02;
      // Suporte que trava o tubo ao cotovelo + estabilizador
      pushBox(r.junta, [axisX + 0.01, tubeY + 0.02, 0.01], [0.088, 0.11, 0.14]);
      if (hi) {
        pushBeam(r.junta, [tubeX, tubeY - 0.06, 0.18], [tubeX, tubeY - 0.14, 0.15], [0.028, 0.034], [0.024, 0.03]);
      }
      // Tubo principal da bazooka (de z = -0.34 até z = +0.50)
      pushCylinder(r.placa, { center: [tubeX, tubeY, 0.08], length: 0.78, radiusBottom: 0.072, radiusTop: 0.068, sides: sides(sketch, 16), axis: 'z' });
      // Anéis de reforço do cano
      for (const z of [-0.14, 0.08, 0.3, 0.44]) {
        pushBand(r.acento, [tubeX, tubeY, z], 0.078, 0.034, 'z');
      }
      // Cone traseiro de descarga (venturi da bazooka)
      pushCylinder(r.junta, { center: [tubeX, tubeY, -0.36], length: 0.13, radiusBottom: 0.095, radiusTop: 0.066, sides: sides(sketch, 14), axis: 'z' });
      // Boca frontal + ogiva de foguete visível pronta para disparo!
      pushCylinder(r.junta, { center: [tubeX, tubeY, 0.49], length: 0.07, radiusBottom: 0.078, radiusTop: 0.084, sides: sides(sketch, 14), axis: 'z' });
      pushCylinder(r.acento, { center: [tubeX, tubeY, 0.54], length: 0.095, radiusBottom: 0.056, radiusTop: 0.012, sides: sides(sketch, 12), axis: 'z' });
      pushEllipsoid(r.emissivo, { center: [tubeX, tubeY, 0.585], radii: [0.018, 0.018, 0.024] });
      // Mira óptica montada no topo/lateral da bazooka
      pushBox(r.junta, [tubeX + 0.062, tubeY + 0.062, 0.18], [0.042, 0.048, 0.16]);
      pushCylinder(r.emissivo, { center: [tubeX + 0.062, tubeY + 0.068, 0.265], length: 0.016, radiusBottom: 0.018, radiusTop: 0.016, sides: sides(sketch, 10), axis: 'z' });
      addPoint(sketch, 'saida_disparo', [tubeX, tubeY, 0.6], [0, 0, 1]);
      return null;
    }

    case 'canhao': {
      // Canhão pesado de antebraço (duplo cano / railgun)
      const cy = -0.44;
      pushFrustum(r.placa, { center: [axisX, cy, 0.06], length: 0.34, bottom: [0.135, 0.18], top: [0.12, 0.15] });
      pushBox(r.acento, [axisX, cy, 0.09], [0.145, 0.16, 0.12]);
      pushCylinder(r.junta, { center: [axisX, -0.78, 0.06], length: 0.44, radiusBottom: 0.048, radiusTop: 0.054, sides: sides(sketch, 14) });
      pushCylinder(r.emissivo, { center: [axisX, -1.0, 0.06], length: 0.03, radiusBottom: 0.036, radiusTop: 0.04, sides: sides(sketch, 10) });
      addPoint(sketch, 'saida_disparo', [axisX, -1.02, 0.06], [0, -1, 0]);
      return null;
    }

    case 'lamina': {
      // Braço-lâmina (espada energética integrada no lugar do antebraço)
      pushFrustum(r.placa, { center: [axisX, -0.46, 0.015], length: 0.28, bottom: [0.115, 0.13], top: [0.11, 0.12] });
      pushBox(r.acento, [axisX, -0.58, 0.02], [0.13, 0.044, 0.14]);
      pushBeam(r.acento, [axisX, -0.58, 0.03], [axisX, -1.06, 0.06], [0.022, 0.098], [0.004, 0.004]);
      pushBeam(r.emissivo, [axisX, -0.62, 0.065], [axisX, -1.02, 0.075], [0.012, 0.024], [0.003, 0.003]);
      addPoint(sketch, 'ponto_impacto', [axisX, -1.06, 0.06], [0, -1, 0]);
      return null;
    }

    case 'martelo': {
      pushFrustum(r.placa, { center: [axisX, -0.45, 0.01], length: 0.26, bottom: [0.11, 0.11], top: [0.105, 0.105] });
      pushCylinder(r.junta, { center: [axisX, -0.72, 0.01], length: 0.34, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 10) });
      pushFrustum(r.placa, { center: [axisX, -0.9, 0.02], length: 0.22, axis: 'z', bottom: [0.16, 0.14], top: [0.18, 0.16] });
      pushBox(r.acento, [axisX, -0.9, 0.14], [0.165, 0.145, 0.045]);
      pushBox(r.junta, [axisX, -0.9, -0.1], [0.14, 0.12, 0.04]);
      addPoint(sketch, 'ponto_impacto', [axisX, -0.9, 0.17], [0, 0, 1]);
      return null;
    }

    case 'broca': {
      pushFrustum(r.placa, { center: [axisX, -0.44, 0.015], length: 0.24, bottom: [0.13, 0.13], top: [0.115, 0.115] });
      pushBand(r.junta, [axisX, -0.56, 0.015], 0.074, 0.034);
      // Cone de broca em 4 degraus espirais
      const rings = 4;
      for (let i = 0; i < rings; i += 1) {
        const y0 = -0.57 - i * 0.11;
        const rTop = 0.072 * (1 - i * 0.2);
        const rBot = 0.072 * (1 - (i + 1) * 0.23);
        pushCylinder(i % 2 === 0 ? r.acento : r.placa, { center: [axisX, y0 - 0.055, 0.015], length: 0.115, radiusBottom: Math.max(0.004, rBot), radiusTop: rTop, sides: sides(sketch, 12) });
      }
      addPoint(sketch, 'ponto_impacto', [axisX, -1.02, 0.015], [0, -1, 0]);
      return null;
    }

    case 'escudo': {
      // Escudo torre blindado montado no antebraço
      const arm = buildArm(sketch, { ...options, replaceHand: false });
      pushBox(r.junta, [arm.forearmOuterX + 0.015, -0.47, arm.forearmCenterZ], [0.04, 0.16, 0.08]);
      pushFrustum(r.placa, { center: [arm.forearmOuterX + 0.045, -0.5, arm.forearmCenterZ + 0.02], length: 0.56, bottom: [0.044, 0.22], top: [0.052, 0.34] });
      pushFrustum(r.acento, { center: [arm.forearmOuterX + 0.068, -0.48, arm.forearmCenterZ + 0.02], length: 0.36, bottom: [0.022, 0.12], top: [0.026, 0.2] });
      pushBox(r.emissivo, [arm.forearmOuterX + 0.08, -0.42, arm.forearmCenterZ + 0.02], [0.012, 0.085, 0.085]);
      return arm;
    }
  }
}

/** Mão preênsil de macaco (palma alongada + 4 dedos longos curvos + polegar opositor bem destacado). */
function buildMonkeyHand(sketch: PartSketch, axisX: number, wristY: number, hz: number): void {
  const r = sketch.regions;
  pushEllipsoid(r.junta, { center: [axisX, wristY - 0.014, hz], radii: [0.026, 0.024, 0.028] });
  pushFrustum(r.placa, { center: [axisX, wristY - 0.062, hz], length: 0.092, bottom: [0.048, 0.095], top: [0.042, 0.075] });
  const knuckleY = wristY - 0.105;
  for (let i = 0; i < 4; i += 1) {
    const z = hz + (i - 1.5) * 0.024;
    const p0: Vec3 = [axisX + 0.004, knuckleY, z];
    const p1: Vec3 = [axisX + 0.008, knuckleY - 0.058, z];
    const p2: Vec3 = [axisX - 0.022, knuckleY - 0.102, z];
    pushBeam(r.acento, p0, p1, [0.019, 0.019], [0.016, 0.016]);
    pushBeam(r.acento, p1, p2, [0.016, 0.016], [0.012, 0.012]);
  }
  // Polegar opositor longo de primata
  const t0: Vec3 = [axisX - 0.012, wristY - 0.048, hz + 0.042];
  const t1: Vec3 = [axisX - 0.036, wristY - 0.085, hz + 0.076];
  const t2: Vec3 = [axisX - 0.048, wristY - 0.12, hz + 0.062];
  pushBeam(r.acento, t0, t1, [0.022, 0.022], [0.018, 0.018]);
  pushBeam(r.acento, t1, t2, [0.018, 0.018], [0.013, 0.013]);
}

/** Pinça compacta no lugar da mão. */
function buildPincerTip(sketch: PartSketch, axisX: number, wristY: number, hz: number, scale: number): void {
  const r = sketch.regions;
  pushEllipsoid(r.junta, { center: [axisX, wristY - 0.015, hz], radii: [0.032 * scale, 0.03 * scale, 0.036 * scale] });
  pushBeam(r.acento, [axisX, wristY - 0.02, hz + 0.022], [axisX - 0.01, wristY - 0.16 * scale, hz + 0.045], [0.032 * scale, 0.03 * scale], [0.006, 0.006]);
  pushBeam(r.junta, [axisX, wristY - 0.02, hz - 0.022], [axisX - 0.01, wristY - 0.15 * scale, hz - 0.04], [0.028 * scale, 0.026 * scale], [0.006, 0.006]);
}
