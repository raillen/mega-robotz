// Gerador de modos de braço avançados (seção 5.3 do documento):
// - Braços substituídos por armas: serra elétrica, bazooka, canhão pesado, lâmina, martelo, broca, escudo
// - Membros animais: asa-braço (ave/galinha), pinça (escorpião/caranguejo/centopeia), pata dianteira (quadrúpede), pedipalpo (aranha)
// - Mão de macaco (5 dígitos alongados com polegar opositor) e pinça de mão
// Convenção do lado esquerdo (+X para fora, origem no ombro). O lado direito é espelhado automaticamente.

import {
  pushArmorSubplate,
  pushBoltRow,
  pushCurvedLoft,
  pushHelixLoft,
  pushHydraulicPiston,
  pushJointDrum,
  pushOpticLens,
  pushSculptedBlade,
  pushSculptedFeather,
  pushThrusterBell,
  pushVentGrille,
} from '../../core/geometry/mecha-details.ts';
import { pushBand, pushBeam, pushBox, pushCylinder, pushEllipsoid, pushFrustum, type MeshBuilder } from '../../core/geometry/mesh.ts';
import type { Vec3 } from '../../model/contract.ts';
import type { ArmMode, ArmSideCustom, FootType, HandType } from '../../model/customization.ts';
import { addPoint, sides, type PartSketch } from '../sketch.ts';
import type { ArmBuildOptions, ArmFrame } from '../parts/arm.ts';
import { buildArm } from '../parts/arm.ts';
import { buildAnimalFoot } from './legs-feet.ts';

export interface SketchMarks {
  readonly regions: readonly { builder: MeshBuilder; start: number }[];
  readonly pointStart: number;
}

export function snapshotSketchMarks(sketch: PartSketch): SketchMarks {
  return {
    regions: Object.values(sketch.regions).map((builder) => ({ builder, start: builder.positions.length })),
    pointStart: sketch.points.length,
  };
}

export function hasArmWeaponTransform(armCfg?: ArmSideCustom): boolean {
  if (!armCfg) return false;
  return (
    Math.abs(armCfg.escalaArma - 1) > 1e-3 ||
    Math.abs(armCfg.deslocamentoArma) > 1e-3 ||
    Math.abs(armCfg.anguloArma) > 0.2 ||
    armCfg.disposicaoArma !== 'padrao'
  );
}

/**
 * Aplica escala, deslocamento, inclinação e disposição (padrão/compacta/avançada/lateral)
 * apenas sobre os vértices recém-desenhados da arma/escudo ao redor do pivô do punho/cotovelo,
 * soldando um colarinho Tinpet automático caso haja deslocamento para manter 0 peças flutuantes.
 */
export function applyArmWeaponCustomTransform(
  sketch: PartSketch,
  marks: SketchMarks,
  pivot: Vec3,
  armCfg?: ArmSideCustom,
): void {
  if (!armCfg || !hasArmWeaponTransform(armCfg)) return;

  const layout = armCfg.disposicaoArma;
  let layoutScale = 1;
  let dx = 0;
  let dy = 0;
  let dz = 0;
  let rotZ = 0;
  if (layout === 'compacta') {
    layoutScale = 0.9;
    dy = 0.042;
    dz = -0.01;
  } else if (layout === 'avancada') {
    layoutScale = 1.08;
    dy = -0.052;
    dz = 0.022;
  } else if (layout === 'lateral') {
    dx = 0.042;
    dy = 0.024;
    dz = 0.012;
    rotZ = 0.22;
  }

  const scale = Math.max(0.68, Math.min(1.44, armCfg.escalaArma * layoutScale));
  const offY = dy - armCfg.deslocamentoArma;
  const rotX = -(armCfg.anguloArma * Math.PI) / 180;

  const cx = Math.cos(rotX);
  const sx = Math.sin(rotX);
  const cz = Math.cos(rotZ);
  const sz = Math.sin(rotZ);

  const transformPoint = (x: number, y: number, z: number): [number, number, number] => {
    const px = (x - pivot[0]) * scale;
    const py = (y - pivot[1]) * scale;
    const pz = (z - pivot[2]) * scale;
    // Rotação em X (inclinação da arma/escudo) seguida de rotação em Z (disposição lateral)
    const y1 = py * cx - pz * sx;
    const z1 = py * sx + pz * cx;
    const x2 = px * cz - y1 * sz;
    const y2 = px * sz + y1 * cz;
    return [pivot[0] + x2 + dx, pivot[1] + y2 + offY, pivot[2] + z1 + dz];
  };

  const transformDir = (nx: number, ny: number, nz: number): [number, number, number] => {
    const y1 = ny * cx - nz * sx;
    const z1 = ny * sx + nz * cx;
    const x2 = nx * cz - y1 * sz;
    const y2 = nx * sz + y1 * cz;
    const len = Math.hypot(x2, y2, z1) || 1;
    return [x2 / len, y2 / len, z1 / len];
  };

  for (const { builder, start } of marks.regions) {
    for (let i = start; i < builder.positions.length; i += 3) {
      const [nx, ny, nz] = transformPoint(
        builder.positions[i]!,
        builder.positions[i + 1]!,
        builder.positions[i + 2]!,
      );
      builder.positions[i] = nx;
      builder.positions[i + 1] = ny;
      builder.positions[i + 2] = nz;

      const [dnx, dny, dnz] = transformDir(
        builder.normals[i]!,
        builder.normals[i + 1]!,
        builder.normals[i + 2]!,
      );
      builder.normals[i] = dnx;
      builder.normals[i + 1] = dny;
      builder.normals[i + 2] = dnz;
    }
  }

  for (let i = marks.pointStart; i < sketch.points.length; i += 1) {
    const pt = sketch.points[i]!;
    const nextPos = transformPoint(pt.position[0], pt.position[1], pt.position[2]);
    const nextDir = transformDir(pt.direction[0], pt.direction[1], pt.direction[2]);
    sketch.points[i] = { id: pt.id, position: nextPos, direction: nextDir };
  }

  // Solda pino estrutural Tinpet ligando o pivô do braço à nova posição da arma/escudo (0 peças flutuantes!)
  const shiftDist = Math.hypot(dx, offY, dz);
  if (shiftDist > 0.005) {
    pushBeam(
      sketch.regions.junta,
      pivot,
      [pivot[0] + dx, pivot[1] + offY, pivot[2] + dz],
      [0.056, 0.056],
      [0.05, 0.05],
    );
  }
}

function shoulderHub(sketch: PartSketch, axisX = 0.04): void {
  const r = sketch.regions;
  pushCylinder(r.junta, { center: [axisX * 0.45, -0.02, 0.005], length: axisX + 0.04, radiusBottom: 0.034, radiusTop: 0.034, sides: sides(sketch, 10), axis: 'x' });
  pushEllipsoid(r.junta, { center: [axisX, -0.02, 0.008], radii: [0.05, 0.05, 0.05] });
  pushEllipsoid(r.placa, { center: [axisX + 0.012, 0.002, 0.01], radii: [0.072, 0.054, 0.088], exponent: 0.65 });
  pushBox(r.acento, [axisX + 0.078, 0.002, 0.01], [0.014, 0.042, 0.095]);
  if (sketch.lod === 0) {
    // Subplaca superior chanfrada + entrada de ar frontal + rebites de ombreira
    pushArmorSubplate(r.placa, [axisX + 0.014, 0.046, 0.01], [0.088, 0.024, 0.115], 0.72, 'y');
    pushVentGrille(sketch, [axisX + 0.014, 0.002, 0.086], [0.052, 0.034, 0.02], 'z', 3);
    pushBoltRow(sketch, [axisX + 0.082, 0.018, -0.024], [axisX + 0.082, 0.018, 0.044], 3, 0.0048);
  }
}

function upperArmToElbow(sketch: PartSketch, axisX = 0.04, elbowY = -0.3): void {
  const r = sketch.regions;
  pushCylinder(r.junta, { center: [axisX, (-0.02 + elbowY) / 2, 0.004], length: Math.abs(elbowY) - 0.02, radiusBottom: 0.032, radiusTop: 0.034, sides: sides(sketch, 10) });
  pushFrustum(r.placa, { center: [axisX, (-0.06 + elbowY + 0.03) / 2, 0.004], length: Math.abs(elbowY) - 0.09, bottom: [0.086, 0.09], top: [0.098, 0.1] });
  if (sketch.lod === 0) {
    pushArmorSubplate(r.acento, [axisX + 0.046, (-0.06 + elbowY + 0.03) / 2, 0.004], [0.018, Math.abs(elbowY) - 0.12, 0.068], 0.78, 'x');
    pushHydraulicPiston(sketch, [axisX, -0.075, -0.046], [axisX, elbowY + 0.02, -0.038], 0.009);
  }
  pushJointDrum(sketch, [axisX, elbowY, 0.004], 0.088, 0.042, 'x');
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
  armCfg?: ArmSideCustom,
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

  // 2. Pata dianteira para quadrúpede (estilo Zoids: blindagem escapular, tambor de cotovelo e tendões hidráulicos)
  if (mode === 'pata') {
    const gx = 0.045;
    pushEllipsoid(r.junta, { center: [gx, -0.02, 0], radii: [0.052, 0.052, 0.052] });
    pushEllipsoid(r.placa, { center: [gx + 0.008, -0.04, 0], radii: [0.072, 0.095, 0.088], exponent: 0.65 });
    const elbow: Vec3 = [gx + 0.005, quadrupedGroundY * 0.44, -0.045];
    const wrist: Vec3 = [gx + 0.005, quadrupedGroundY + 0.09, 0.015];
    pushBeam(r.placa, [gx, -0.04, 0], elbow, [0.105, 0.11], [0.082, 0.086]);
    if (sketch.lod === 0) {
      pushVentGrille(sketch, [gx + 0.072, -0.045, 0.01], [0.02, 0.054, 0.058], 'x', 3);
      pushArmorSubplate(r.acento, [gx + 0.008, -0.15, 0.036], [0.076, 0.14, 0.026], 0.74, 'z');
      pushHydraulicPiston(sketch, [gx + 0.005, -0.1, -0.062], [elbow[0], elbow[1] + 0.02, elbow[2] - 0.036], 0.01);
      pushHydraulicPiston(sketch, [elbow[0], elbow[1] - 0.02, elbow[2] - 0.026], [wrist[0], wrist[1] + 0.03, wrist[2] - 0.036], 0.009);
      pushArmorSubplate(r.acento, [wrist[0], (elbow[1] + wrist[1]) * 0.5, 0.026], [0.058, Math.abs(wrist[1] - elbow[1]) * 0.62, 0.022], 0.76, 'z');
    }
    pushJointDrum(sketch, elbow, 0.092, 0.042, 'x');
    pushBeam(r.placa, elbow, wrist, [0.082, 0.086], [0.068, 0.072]);
    pushBand(r.acento, [wrist[0], wrist[1] + 0.025, wrist[2]], 0.042, 0.022);
    pushJointDrum(sketch, wrist, 0.076, 0.034, 'x');
    const resolvedFoot = footType === 'padrao' || footType === 'bota' ? 'pata_fera' : footType;
    buildAnimalFoot(sketch, resolvedFoot, wrist[0], quadrupedGroundY, wrist[2], 4, 1.0);
    addPoint(sketch, 'mao', [wrist[0], quadrupedGroundY, wrist[2]], [0, -1, 0]);
    return null;
  }

  // 3. Asa no lugar do braço (ave, galinha de guerra, grifo, wyvern)
  if (mode === 'asa') {
    const root: Vec3 = [0.02, -0.01, 0];
    const wrist: Vec3 = [0.19, -0.055, -0.055];
    const tip: Vec3 = [0.36, -0.21, -0.135];
    pushEllipsoid(r.junta, { center: root, radii: [0.044, 0.044, 0.044] });
    // Carenagem blindada do ombro da asa
    pushEllipsoid(r.placa, { center: [0.065, -0.012, -0.012], radii: [0.072, 0.048, 0.062], exponent: 0.65 });
    pushBeam(r.placa, root, wrist, [0.076, 0.06], [0.054, 0.042]);
    pushJointDrum(sketch, wrist, 0.056, 0.03, 'z');
    pushBeam(r.placa, wrist, tip, [0.048, 0.034], [0.018, 0.016]);
    if (sketch.lod === 0) {
      pushHydraulicPiston(sketch, [0.04, -0.042, -0.024], [wrist[0] - 0.01, wrist[1] - 0.018, wrist[2] - 0.012], 0.008);
    }

    // 6 penas primárias aerodinâmicas curvas em leque (esculpidas via pushSculptedFeather)
    const feathers = hi ? 6 : 4;
    for (let i = 0; i < feathers; i += 1) {
      const t = i / (feathers - 1);
      const bx = 0.065 + t * 0.27;
      const by = -0.032 - t * 0.16;
      const bz = -0.015 - t * 0.11;
      const fLen = 0.24 + Math.sin(t * Math.PI * 0.85) * 0.08;
      const fTip: Vec3 = [bx + 0.065 + t * 0.035, by - fLen, bz - 0.11 - t * 0.06];
      pushSculptedFeather(
        i % 2 === 0 ? r.acento : r.placa,
        [bx, by, bz],
        fTip,
        0.056,
        0.014,
        0.018,
        [0.018, 0.014, -0.026],
      );
    }

    // 3 penas coberteiras superiores sobrepostas (camada dupla de plumagem no LOD0)
    if (sketch.lod === 0) {
      for (let i = 0; i < 3; i += 1) {
        const t = i / 2;
        const bx = 0.075 + t * 0.13;
        const by = -0.028 - t * 0.035;
        const bz = 0.002 - t * 0.045;
        const fTip: Vec3 = [bx + 0.04, by - 0.135 - t * 0.02, bz - 0.065];
        pushSculptedFeather(r.placa, [bx, by, bz], fTip, 0.048, 0.014, 0.016, [0.012, 0.01, -0.014]);
      }
      pushBoltRow(sketch, [0.06, 0.012, 0.02], [0.16, -0.022, -0.02], 3, 0.0045);
    }
    addPoint(sketch, 'mao', tip, [1, -1, -1]);
    return null;
  }

  // 4. Pedipalpo articulado (aranha — loft contínuo com tambores e garra)
  if (mode === 'pedipalpo') {
    const p0: Vec3 = [0.02, -0.01, 0.01];
    const p1: Vec3 = [0.1, 0.04, 0.14];
    const p2: Vec3 = [0.07, -0.14, 0.24];
    const p3: Vec3 = [0.03, -0.24, 0.22];
    pushEllipsoid(r.junta, { center: p0, radii: [0.032, 0.032, 0.032] });
    pushCurvedLoft(r.placa, {
      points: [p0, p1, p2],
      radii: [
        [0.024, 0.024],
        [0.02, 0.02],
        [0.015, 0.015],
      ],
      subdivisions: 3,
      segments: 12,
      exponent: 0.72,
    });
    pushJointDrum(sketch, p1, 0.048, 0.024, 'x');
    pushJointDrum(sketch, p2, 0.038, 0.018, 'x');
    pushCurvedLoft(r.acento, {
      points: [p2, [0.055, -0.195, 0.245], p3],
      radii: [
        [0.014, 0.014],
        [0.011, 0.011],
        [0.004, 0.004],
      ],
      subdivisions: 2,
      segments: 10,
      exponent: 0.78,
    });
    addPoint(sketch, 'mao', p3, [0, -1, 1]);
    return null;
  }

  // 5. Pinça grande de caranguejo / escorpião / forcípula de centopeia (mandíbulas curvas + serrilhado + pistão)
  if (mode === 'pinca') {
    shoulderHub(sketch, axisX);
    const elbow: Vec3 = [axisX + 0.06, -0.16, 0.08];
    const wrist: Vec3 = [axisX + 0.04, -0.24, 0.24];
    pushBeam(r.placa, [axisX, -0.02, 0.01], elbow, [0.072, 0.072], [0.064, 0.064]);
    pushJointDrum(sketch, elbow, 0.084, 0.04, 'x');
    pushBeam(r.placa, elbow, wrist, [0.068, 0.068], [0.088, 0.088]);
    if (sketch.lod === 0) {
      pushHydraulicPiston(sketch, [elbow[0], elbow[1] - 0.03, elbow[2] - 0.01], [wrist[0], wrist[1] - 0.042, wrist[2] - 0.02], 0.009);
    }
    // Bulbo blindado da pinça
    pushEllipsoid(r.acento, { center: [wrist[0], wrist[1], wrist[2] + 0.035], radii: [0.066, 0.058, 0.082], exponent: 0.68 });
    // Mandíbula externa curva
    pushCurvedLoft(r.acento, {
      points: [
        [wrist[0] + 0.026, wrist[1], wrist[2] + 0.06],
        [wrist[0] + 0.052, wrist[1] - 0.004, wrist[2] + 0.165],
        [wrist[0] + 0.012, wrist[1] - 0.012, wrist[2] + 0.275],
      ],
      radii: [
        [0.024, 0.022],
        [0.018, 0.018],
        [0.004, 0.004],
      ],
      subdivisions: 3,
      segments: 12,
      exponent: 0.65,
    });
    // Mandíbula interna curva móvel
    pushCurvedLoft(r.junta, {
      points: [
        [wrist[0] - 0.026, wrist[1], wrist[2] + 0.06],
        [wrist[0] - 0.044, wrist[1] - 0.004, wrist[2] + 0.155],
        [wrist[0] - 0.006, wrist[1] - 0.012, wrist[2] + 0.25],
      ],
      radii: [
        [0.019, 0.018],
        [0.014, 0.014],
        [0.004, 0.004],
      ],
      subdivisions: 3,
      segments: 10,
      exponent: 0.68,
    });
    // Dentes internos serrilhados nas mandíbulas (LOD0)
    if (sketch.lod === 0) {
      for (let i = 0; i < 3; i += 1) {
        const dz = wrist[2] + 0.125 + i * 0.038;
        pushBeam(r.emissivo, [wrist[0] + 0.036, wrist[1] - 0.005, dz], [wrist[0] + 0.008, wrist[1] - 0.007, dz + 0.012], [0.01, 0.012], [0.003, 0.003]);
        pushBeam(r.acento, [wrist[0] - 0.03, wrist[1] - 0.005, dz - 0.008], [wrist[0] - 0.005, wrist[1] - 0.007, dz + 0.004], [0.009, 0.011], [0.003, 0.003]);
      }
      pushJointDrum(sketch, [wrist[0] - 0.024, wrist[1], wrist[2] + 0.07], 0.062, 0.016, 'y');
    }
    addPoint(sketch, 'ponto_impacto', [wrist[0], wrist[1], wrist[2] + 0.27], [0, 0, 1]);
    return null;
  }

  // 6. Braços substituídos por armas pesadas (weaponLimb: serra, bazooka, canhão, lâmina, martelo, broca, escudo)
  if (mode === 'escudo') {
    // ESCUDO TORRE BLINDADO EM CAMADAS: borda chanfrada, visor óptico recuado, rebites e dissipadores
    const arm = buildArm(sketch, { ...options, replaceHand: false });
    const shieldMarks = snapshotSketchMarks(sketch);
    pushBox(r.junta, [arm.forearmOuterX + 0.015, -0.47, arm.forearmCenterZ], [0.04, 0.16, 0.08]);
    pushFrustum(r.placa, { center: [arm.forearmOuterX + 0.045, -0.5, arm.forearmCenterZ + 0.02], length: 0.56, bottom: [0.044, 0.22], top: [0.052, 0.34] });
    pushFrustum(r.acento, { center: [arm.forearmOuterX + 0.068, -0.48, arm.forearmCenterZ + 0.02], length: 0.36, bottom: [0.022, 0.12], top: [0.026, 0.2] });
    pushBox(r.emissivo, [arm.forearmOuterX + 0.08, -0.42, arm.forearmCenterZ + 0.02], [0.012, 0.085, 0.085]);
    if (sketch.lod === 0) {
      pushBox(r.junta, [arm.forearmOuterX + 0.072, -0.31, arm.forearmCenterZ + 0.02], [0.022, 0.036, 0.16]);
      pushBox(r.emissivo, [arm.forearmOuterX + 0.082, -0.31, arm.forearmCenterZ + 0.02], [0.01, 0.014, 0.12]);
      pushVentGrille(sketch, [arm.forearmOuterX + 0.068, -0.66, arm.forearmCenterZ + 0.02], [0.02, 0.072, 0.11], 'x', 3);
      pushBoltRow(sketch, [arm.forearmOuterX + 0.072, -0.28, arm.forearmCenterZ - 0.11], [arm.forearmOuterX + 0.072, -0.68, arm.forearmCenterZ - 0.07], 5, 0.0052);
      pushBoltRow(sketch, [arm.forearmOuterX + 0.072, -0.28, arm.forearmCenterZ + 0.15], [arm.forearmOuterX + 0.072, -0.68, arm.forearmCenterZ + 0.11], 5, 0.0052);
    }
    applyArmWeaponCustomTransform(sketch, shieldMarks, [arm.forearmOuterX, -0.47, arm.forearmCenterZ], armCfg);
    return arm;
  }

  shoulderHub(sketch, axisX);
  upperArmToElbow(sketch, axisX, -0.3);
  const weaponMarks = snapshotSketchMarks(sketch);
  const applyEnd = (): null => {
    applyArmWeaponCustomTransform(sketch, weaponMarks, [axisX, -0.31, 0.01], armCfg);
    return null;
  };

  switch (mode) {
    case 'serra': {
      // SERRA ELÉTRICA INDUSTRIAL: motor com aletas de resfriamento, grade de ar, arco protetor curvo,
      // tambor de pinhão na ponta e corrente completa com 14 dentes chanfrados!
      const engY = -0.45;
      pushFrustum(r.placa, { center: [axisX, engY, 0.025], length: 0.24, bottom: [0.135, 0.17], top: [0.125, 0.145] });
      pushBox(r.acento, [axisX, engY + 0.02, 0.03], [0.148, 0.11, 0.12]);
      if (sketch.lod === 0) {
        // 4 aletas de resfriamento do bloco do motor + grade de entrada de ar
        for (let i = 0; i < 4; i += 1) {
          pushBox(r.junta, [axisX, engY + 0.056 - i * 0.024, 0.106], [0.112, 0.01, 0.022]);
        }
        pushVentGrille(sketch, [axisX + 0.072, engY + 0.01, 0.032], [0.018, 0.076, 0.074], 'x', 4);
        // Arco protetor frontal envolvente da motosserra
        pushCurvedLoft(r.junta, {
          points: [
            [axisX - 0.068, engY + 0.055, 0.035],
            [axisX - 0.058, engY + 0.088, 0.105],
            [axisX + 0.058, engY + 0.088, 0.105],
            [axisX + 0.068, engY + 0.055, 0.035],
          ],
          radii: [
            [0.011, 0.011],
            [0.011, 0.011],
            [0.011, 0.011],
            [0.011, 0.011],
          ],
          subdivisions: 2,
          segments: 8,
          exponent: 0.85,
        });
        pushBox(r.acento, [axisX, engY - 0.084, 0.108], [0.116, 0.028, 0.042]);
        // Tanque de óleo / escapamento duplo com bocal
        pushCylinder(r.junta, { center: [axisX + 0.078, engY + 0.04, -0.025], length: 0.105, radiusBottom: 0.026, radiusTop: 0.022, sides: sides(sketch, 10) });
        pushCylinder(r.acento, { center: [axisX + 0.078, engY + 0.095, -0.025], length: 0.022, radiusBottom: 0.028, radiusTop: 0.02, sides: sides(sketch, 10) });
      } else {
        pushCylinder(r.junta, { center: [axisX + 0.075, engY + 0.04, -0.02], length: 0.1, radiusBottom: 0.024, radiusTop: 0.02, sides: sides(sketch, 8) });
      }

      // Barra guia da motosserra + canal central + parafusos de tensionamento + roda guia na ponta
      const barTop = -0.54;
      const barBot = -1.02;
      pushFrustum(r.junta, { center: [axisX, (barTop + barBot) / 2, 0.068], length: barTop - barBot, bottom: [0.026, 0.096], top: [0.034, 0.118] });
      pushBox(r.acento, [axisX, (barTop + barBot) / 2, 0.068], [0.035, (barTop - barBot) * 0.8, 0.05]);
      if (sketch.lod === 0) {
        pushBoltRow(sketch, [axisX + 0.018, barTop - 0.04, 0.068], [axisX + 0.018, barBot + 0.05, 0.068], 5, 0.0052);
        pushBoltRow(sketch, [axisX - 0.018, barTop - 0.04, 0.068], [axisX - 0.018, barBot + 0.05, 0.068], 5, 0.0052);
      }
      // Pinhão rotativo na ponta da barra guia
      pushJointDrum(sketch, [axisX, barBot, 0.068], 0.032, 0.048, 'x');
      // 3 dentes ao redor da ponta arredondada
      for (const ang of [-0.55, 0, 0.55]) {
        const nz = 0.068 + Math.sin(ang) * 0.044;
        const ny = barBot - Math.cos(ang) * 0.044;
        pushBeam(r.emissivo, [axisX, ny, nz], [axisX, ny - Math.cos(ang) * 0.038, nz + Math.sin(ang) * 0.038], [0.017, 0.02], [0.004, 0.004]);
      }
      // Dentes da corrente ao longo da frente (+Z) e de trás (-Z)
      const toothCount = sketch.lod === 0 ? 11 : hi ? 8 : 4;
      for (let i = 0; i < toothCount; i += 1) {
        const y = barTop - 0.032 - (i * (barTop - barBot - 0.044)) / Math.max(1, toothCount - 1);
        pushBeam(r.emissivo, [axisX, y, 0.11], [axisX, y - 0.016, 0.156], [0.016, 0.02], [0.004, 0.004]);
        pushBeam(r.junta, [axisX, y, 0.025], [axisX, y + 0.014, -0.012], [0.015, 0.018], [0.004, 0.004]);
      }
      addPoint(sketch, 'ponto_impacto', [axisX, barBot - 0.04, 0.09], [0, -1, 0]);
      return applyEnd();
    }

    case 'bazooka': {
      // BAZOOKA TÁTICA PESADA: cano longo com anéis, capa dissipadora ventilada, pistão de recuo,
      // bocal traseiro venturi parabólico, mira óptica de lente dupla e ogiva com 4 aletas!
      const tubeY = -0.34;
      const tubeX = axisX + 0.02;
      pushBox(r.junta, [axisX + 0.01, tubeY + 0.02, 0.01], [0.088, 0.11, 0.14]);
      if (hi) {
        pushBeam(r.junta, [tubeX, tubeY - 0.06, 0.18], [tubeX, tubeY - 0.14, 0.15], [0.028, 0.034], [0.024, 0.03]);
      }
      // Tubo principal da bazooka
      pushCylinder(r.placa, { center: [tubeX, tubeY, 0.08], length: 0.78, radiusBottom: 0.072, radiusTop: 0.068, sides: sides(sketch, 18), axis: 'z' });
      // Anéis de reforço + capa protetora perfurada frontal
      for (const z of [-0.16, 0.06, 0.28, 0.44]) {
        pushBand(r.acento, [tubeX, tubeY, z], 0.078, 0.032, 'z');
      }
      if (sketch.lod === 0) {
        // Trilho tático superior + pistão de recuo inferior + grade lateral de resfriamento
        pushBox(r.junta, [tubeX, tubeY + 0.076, 0.14], [0.026, 0.018, 0.46]);
        pushHydraulicPiston(sketch, [tubeX, tubeY - 0.082, -0.06], [tubeX, tubeY - 0.082, 0.36], 0.012);
        pushVentGrille(sketch, [tubeX + 0.068, tubeY, 0.22], [0.02, 0.056, 0.14], 'x', 3);
      }
      // Cone traseiro venturi De Laval (exaustão de retrocesso)
      pushThrusterBell(sketch, {
        center: [tubeX, tubeY, -0.37],
        length: 0.16,
        throatRadius: 0.064,
        exitRadius: 0.098,
        axis: 'z',
        exhaustDir: -1,
        ribs: 6,
        glow: false,
      });
      // Boca frontal reforçada + ogiva de foguete com 4 aletas estabilizadoras
      pushCylinder(r.junta, { center: [tubeX, tubeY, 0.49], length: 0.072, radiusBottom: 0.078, radiusTop: 0.086, sides: sides(sketch, 16), axis: 'z' });
      pushCylinder(r.acento, { center: [tubeX, tubeY, 0.545], length: 0.105, radiusBottom: 0.056, radiusTop: 0.012, sides: sides(sketch, 14), axis: 'z' });
      pushEllipsoid(r.emissivo, { center: [tubeX, tubeY, 0.595], radii: [0.018, 0.018, 0.024] });
      if (sketch.lod === 0) {
        for (let i = 0; i < 4; i += 1) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          const fx = tubeX + Math.cos(a) * 0.052;
          const fy = tubeY + Math.sin(a) * 0.052;
          pushBeam(r.junta, [tubeX + Math.cos(a) * 0.028, tubeY + Math.sin(a) * 0.028, 0.51], [fx, fy, 0.525], [0.014, 0.032], [0.008, 0.02]);
        }
      }
      // Mira óptica de precisão com lente multi-camada
      pushBox(r.junta, [tubeX + 0.064, tubeY + 0.064, 0.18], [0.044, 0.048, 0.17]);
      pushOpticLens(sketch, [tubeX + 0.064, tubeY + 0.068, 0.268], 0.019, 0.022, 'z', 1);
      if (sketch.lod === 0) {
        pushOpticLens(sketch, [tubeX + 0.064, tubeY + 0.068, 0.092], 0.015, 0.016, 'z', -1);
      }
      addPoint(sketch, 'saida_disparo', [tubeX, tubeY, 0.61], [0, 0, 1]);
      return applyEnd();
    }

    case 'canhao': {
      // RAILGUN / CANHÃO ELETROMAGNÉTICO DE ANTEBRAÇO: trilhos paralelos + bobinas aceleradoras + núcleo de plasma
      const cy = -0.44;
      pushFrustum(r.placa, { center: [axisX, cy, 0.06], length: 0.34, bottom: [0.135, 0.18], top: [0.12, 0.15] });
      pushBox(r.acento, [axisX, cy, 0.09], [0.145, 0.16, 0.12]);
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [axisX + 0.072, cy, 0.07], [0.02, 0.12, 0.08], 'x', 4);
      }
      pushCylinder(r.junta, { center: [axisX, -0.78, 0.06], length: 0.44, radiusBottom: 0.044, radiusTop: 0.052, sides: sides(sketch, 14) });
      // Trilhos aceleradores paralelos + 4 bobinas eletromagnéticas no LOD0
      if (hi) {
        for (const dz of [-0.048, 0.048]) {
          pushBox(r.placa, [axisX, -0.79, 0.06 + dz], [0.036, 0.42, 0.026]);
        }
        for (let i = 0; i < 4; i += 1) {
          pushBand(r.acento, [axisX, -0.64 - i * 0.095, 0.06], 0.056, 0.02, 'y');
        }
        if (sketch.lod === 0) {
          pushBox(r.emissivo, [axisX + 0.046, -0.79, 0.06], [0.012, 0.34, 0.024]);
          pushBox(r.emissivo, [axisX - 0.046, -0.79, 0.06], [0.012, 0.34, 0.024]);
        }
      }
      pushCylinder(r.emissivo, { center: [axisX, -1.0, 0.06], length: 0.032, radiusBottom: 0.036, radiusTop: 0.042, sides: sides(sketch, 12) });
      addPoint(sketch, 'saida_disparo', [axisX, -1.02, 0.06], [0, -1, 0]);
      return applyEnd();
    }

    case 'lamina': {
      // BRAÇO-LÂMINA DE ALTA FREQUÊNCIA: antebraço blindado + guarda-mão tsuba angular + lâmina larga biselada com gume plasma!
      pushFrustum(r.placa, { center: [axisX, -0.45, 0.015], length: 0.27, bottom: [0.118, 0.138], top: [0.11, 0.122] });
      // Guarda-mão chanfrada (tsuba mecha) com abas protetoras e emissor energético.
      pushFrustum(r.acento, {
        center: [axisX, -0.585, 0.024],
        length: 0.052,
        top: [0.132, 0.195],
        bottom: [0.105, 0.168],
      });
      pushBox(r.junta, [axisX, -0.605, 0.028], [0.062, 0.044, 0.155]);
      if (sketch.lod < 2) {
        // Protetores frontais/traseiros da guarda em V
        pushBeam(r.placa, [axisX, -0.575, 0.078], [axisX, -0.655, 0.135], [0.042, 0.028], [0.018, 0.014]);
        pushBeam(r.placa, [axisX, -0.575, -0.045], [axisX, -0.64, -0.095], [0.036, 0.024], [0.016, 0.012]);
      }
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [axisX + 0.058, -0.45, 0.018], [0.018, 0.092, 0.068], 'x', 3);
        pushBox(r.emissivo, [axisX, -0.585, 0.024], [0.138, 0.016, 0.115]);
        pushHydraulicPiston(sketch, [axisX, -0.34, -0.048], [axisX, -0.56, -0.052], 0.009);
      }
      // Espada-katana mecha larga e curvada com seção hexagonal chanfrada, espinha metálica e gume luminoso!
      pushSculptedBlade(sketch, {
        base: [axisX, -0.6, 0.028],
        length: 0.56,
        width: 0.148,
        thickness: 0.03,
        curve: 0.034,
        orientation: 'down',
        style: 'katana',
        bladeRegion: 'placa',
        edgeRegion: 'emissivo',
        spineRib: true,
        edgeStrip: true,
      });
      addPoint(sketch, 'ponto_impacto', [axisX, -1.16, 0.062], [0, -1, 0]);
      return applyEnd();
    }

    case 'martelo': {
      // MARTELO FOGUETE PESADO: cabeça chanfrada + 4 pinos de impacto frontais + 2 propulsores De Laval traseiros!
      pushFrustum(r.placa, { center: [axisX, -0.45, 0.01], length: 0.26, bottom: [0.11, 0.11], top: [0.105, 0.105] });
      pushCylinder(r.junta, { center: [axisX, -0.72, 0.01], length: 0.34, radiusBottom: 0.032, radiusTop: 0.032, sides: sides(sketch, 12) });
      if (sketch.lod === 0) {
        pushHydraulicPiston(sketch, [axisX, -0.56, -0.042], [axisX, -0.82, -0.048], 0.01);
        pushBand(r.acento, [axisX, -0.71, 0.01], 0.042, 0.028, 'y');
      }
      pushFrustum(r.placa, { center: [axisX, -0.9, 0.02], length: 0.22, axis: 'z', bottom: [0.165, 0.145], top: [0.185, 0.165] });
      pushBox(r.acento, [axisX, -0.9, 0.14], [0.168, 0.148, 0.045]);
      pushBox(r.junta, [axisX, -0.9, -0.1], [0.145, 0.125, 0.04]);
      if (sketch.lod === 0) {
        // 4 pinos de impacto na face frontal do martelo
        for (const dx of [-0.048, 0.048]) {
          for (const dy of [-0.038, 0.038]) {
            pushCylinder(r.junta, { center: [axisX + dx, -0.9 + dy, 0.168], length: 0.022, radiusBottom: 0.018, radiusTop: 0.013, sides: 8, axis: 'z' });
          }
        }
        // Twin propulsores De Laval na traseira do martelo (rocket-hammer!)
        for (const dx of [-0.04, 0.04]) {
          pushThrusterBell(sketch, {
            center: [axisX + dx, -0.9, -0.145],
            length: 0.085,
            throatRadius: 0.024,
            exitRadius: 0.038,
            axis: 'z',
            exhaustDir: -1,
            ribs: 4,
            glow: true,
          });
        }
      }
      addPoint(sketch, 'ponto_impacto', [axisX, -0.9, 0.18], [0, 0, 1]);
      return applyEnd();
    }

    case 'broca': {
      // BROCA INDUSTRIAL HELICOIDAL DUPLA: carcaça rotativa blindada + núcleo cônico + 2 hélices espirais 3D contínuas!
      pushFrustum(r.placa, { center: [axisX, -0.44, 0.015], length: 0.24, bottom: [0.135, 0.135], top: [0.118, 0.118] });
      pushBand(r.junta, [axisX, -0.56, 0.015], 0.078, 0.038);
      if (sketch.lod === 0) {
        pushVentGrille(sketch, [axisX + 0.066, -0.44, 0.015], [0.018, 0.09, 0.064], 'x', 3);
        pushBoltRow(sketch, [axisX - 0.045, -0.56, 0.088], [axisX + 0.045, -0.56, 0.088], 4, 0.0055);
      }
      // Núcleo cônico contínuo da broca
      pushCylinder(r.placa, {
        center: [axisX, -0.795, 0.015],
        length: 0.45,
        radiusBottom: 0.008,
        radiusTop: 0.068,
        sides: sides(sketch, 16),
      });
      // Dupla lâmina helicoidal 3D verdadeira (penetrando no colar superior até a ponta)
      if (hi) {
        for (let k = 0; k < 2; k += 1) {
          pushHelixLoft(k === 0 ? r.acento : r.junta, {
            center: [axisX, 0, 0.015],
            topY: -0.565,
            bottomY: -1.005,
            radiusTop: 0.064,
            radiusBottom: 0.006,
            tubeRadiusTop: 0.018,
            tubeRadiusBottom: 0.005,
            turns: 2.6,
            phaseOffset: k * Math.PI,
            stepsPerTurn: 18,
            segments: 8,
            exponent: 0.52,
          });
        }
      } else {
        // Fallback simples para LOD2 PS1
        for (let i = 0; i < 3; i += 1) {
          const y0 = -0.58 - i * 0.13;
          const rTop = 0.07 * (1 - i * 0.25);
          const rBot = 0.07 * (1 - (i + 1) * 0.3);
          pushCylinder(r.acento, { center: [axisX, y0 - 0.065, 0.015], length: 0.13, radiusBottom: Math.max(0.004, rBot), radiusTop: rTop, sides: 8 });
        }
      }
      addPoint(sketch, 'ponto_impacto', [axisX, -1.02, 0.015], [0, -1, 0]);
      return applyEnd();
    }
  }
}

/** Mão preênsil de macaco (palma alongada + nós articulados + 4 dedos longos curvos + polegar opositor). */
function buildMonkeyHand(sketch: PartSketch, axisX: number, wristY: number, hz: number): void {
  const r = sketch.regions;
  pushEllipsoid(r.junta, { center: [axisX, wristY - 0.014, hz], radii: [0.026, 0.024, 0.028] });
  pushFrustum(r.placa, { center: [axisX, wristY - 0.062, hz], length: 0.092, bottom: [0.048, 0.095], top: [0.042, 0.075] });
  if (sketch.lod === 0) {
    pushBox(r.junta, [axisX - 0.02, wristY - 0.068, hz], [0.014, 0.064, 0.068]);
  }
  const knuckleY = wristY - 0.105;
  for (let i = 0; i < 4; i += 1) {
    const z = hz + (i - 1.5) * 0.024;
    const p0: Vec3 = [axisX + 0.004, knuckleY, z];
    const p1: Vec3 = [axisX + 0.008, knuckleY - 0.058, z];
    const p2: Vec3 = [axisX - 0.022, knuckleY - 0.102, z];
    if (sketch.lod === 0) {
      pushEllipsoid(r.junta, { center: p0, radii: [0.012, 0.012, 0.011] });
      pushCurvedLoft(r.acento, {
        points: [p0, p1, p2],
        radii: [
          [0.01, 0.01],
          [0.0085, 0.0085],
          [0.006, 0.006],
        ],
        subdivisions: 2,
        segments: 8,
        exponent: 0.82,
      });
    } else {
      pushBeam(r.acento, p0, p1, [0.019, 0.019], [0.016, 0.016]);
      pushBeam(r.acento, p1, p2, [0.016, 0.016], [0.012, 0.012]);
    }
  }
  // Polegar opositor longo de primata
  const t0: Vec3 = [axisX - 0.012, wristY - 0.048, hz + 0.042];
  const t1: Vec3 = [axisX - 0.036, wristY - 0.085, hz + 0.076];
  const t2: Vec3 = [axisX - 0.048, wristY - 0.12, hz + 0.062];
  if (sketch.lod === 0) {
    pushEllipsoid(r.junta, { center: t0, radii: [0.014, 0.014, 0.014] });
    pushCurvedLoft(r.acento, {
      points: [t0, t1, t2],
      radii: [
        [0.011, 0.011],
        [0.009, 0.009],
        [0.0065, 0.0065],
      ],
      subdivisions: 2,
      segments: 8,
      exponent: 0.82,
    });
  } else {
    pushBeam(r.acento, t0, t1, [0.022, 0.022], [0.018, 0.018]);
    pushBeam(r.acento, t1, t2, [0.018, 0.018], [0.013, 0.013]);
  }
}

/** Pinça compacta no lugar da mão (mandíbulas curvas + articulação mecânica). */
function buildPincerTip(sketch: PartSketch, axisX: number, wristY: number, hz: number, scale: number): void {
  const r = sketch.regions;
  pushJointDrum(sketch, [axisX, wristY - 0.015, hz], 0.056 * scale, 0.03 * scale, 'x');
  if (sketch.lod < 2) {
    pushCurvedLoft(r.acento, {
      points: [
        [axisX, wristY - 0.02, hz + 0.02 * scale],
        [axisX - 0.006, wristY - 0.095 * scale, hz + 0.052 * scale],
        [axisX - 0.012, wristY - 0.165 * scale, hz + 0.024 * scale],
      ],
      radii: [
        [0.017 * scale, 0.016 * scale],
        [0.013 * scale, 0.012 * scale],
        [0.004, 0.004],
      ],
      subdivisions: 2,
      segments: 10,
      exponent: 0.7,
    });
    pushCurvedLoft(r.junta, {
      points: [
        [axisX, wristY - 0.02, hz - 0.02 * scale],
        [axisX - 0.006, wristY - 0.09 * scale, hz - 0.048 * scale],
        [axisX - 0.012, wristY - 0.155 * scale, hz - 0.02 * scale],
      ],
      radii: [
        [0.015 * scale, 0.014 * scale],
        [0.011 * scale, 0.01 * scale],
        [0.004, 0.004],
      ],
      subdivisions: 2,
      segments: 10,
      exponent: 0.7,
    });
  } else {
    pushBeam(r.acento, [axisX, wristY - 0.02, hz + 0.022], [axisX - 0.01, wristY - 0.16 * scale, hz + 0.045], [0.032 * scale, 0.03 * scale], [0.006, 0.006]);
    pushBeam(r.junta, [axisX, wristY - 0.02, hz - 0.022], [axisX - 0.01, wristY - 0.15 * scale, hz - 0.04], [0.028 * scale, 0.026 * scale], [0.006, 0.006]);
  }
}
