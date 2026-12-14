// Robô completo: chassi Tinpet + peças modulares + planos corporais + sockets anatômicos nomeados
// (socket_tail na pelve/garupa, socket_wing no dorso alto, socket_back nas costas).

import {
  createMeshBuilder,
  finalizeMesh,
  hashMeshes,
  pushBeam,
  pushBox,
  pushCylinder,
  rotateMesh,
  scaleMesh,
  translateMesh,
  triangleCount,
} from '../core/geometry/mesh.ts';
import { createComponentRng, hashStringFnv1a } from '../core/random/prng.ts';
import { modelsFor, type PartModel } from '../model/catalog.ts';
import {
  armorBulkFactor,
  partPalette,
  partScale,
  resolveAppearance,
  scaledSocket,
  type Appearance,
  type AppearanceInput,
} from '../model/appearance.ts';
import { CHASSIS, type ChassisSpec } from '../model/chassis.ts';
import {
  MATERIAL_REGIONS,
  RARITIES,
  SLOT_IDS,
  VISUAL_FAMILIES,
  type ChassisId,
  type Diagnostic,
  type GeneratedPart,
  type MaterialRegion,
  type MeshData,
  type Palette,
  type PartRecipe,
  type Rarity,
  type SlotId,
  type Vec3,
} from '../model/contract.ts';
import {
  computeRobotStats,
  effectiveLegLocomotion,
  type BodyPlan,
  type RobotCustomization,
  type RobotStats,
  type TailType,
} from '../model/customization.ts';
import { computeRobotEnergy, type RobotEnergyStats } from '../model/energy-system.ts';
import { MOTIFS } from '../model/motifs.ts';
import { generatePart, GENERATOR_VERSION, type PartOptions } from './part.ts';
import { createSketch, type Lod } from './sketch.ts';
import { buildBackPod, buildDorsalWings, buildPelvicTail } from './subparts/torso-plans.ts';

export interface RobotRecipe {
  readonly nome: string;
  readonly chassi: ChassisId;
  readonly pecas: Readonly<Record<SlotId, PartRecipe>>;
  /** Cores, acabamento, proporções e personalização profunda. Ausente = padrão de fábrica. */
  readonly aparencia?: AppearanceInput;
}

export interface PlacedPart {
  readonly slot: SlotId;
  /** Posição do encaixe no robô. A peça está no espaço local do encaixe. */
  readonly socket: Vec3;
  /** Rotação Euler XYZ em radianos (ex.: postura do tronco, ângulo de abertura dos ombros). */
  readonly rotation: Vec3;
  /** Escala da peça a partir do encaixe (proporções do robô). */
  readonly scale: Vec3;
  /** Cores finais desta peça. */
  readonly palette: Palette;
  readonly part: GeneratedPart;
}

export interface NamedSocket {
  readonly position: Vec3;
  readonly rotation: Vec3;
}

export interface PlacedAttachment {
  readonly id: 'tail' | 'wings' | 'backPod';
  readonly socketId: 'socket_tail' | 'socket_wing' | 'socket_back';
  readonly position: Vec3;
  readonly rotation: Vec3;
  readonly scale: Vec3;
  readonly regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>;
  readonly palette: Palette;
  readonly triangleCount: number;
}

export interface Robot {
  readonly recipe: RobotRecipe;
  readonly chassis: ChassisSpec;
  readonly appearance: Appearance;
  /** Cor da armação (a junta do tronco). */
  readonly framePalette: Palette;
  /** Armação Tinpet: anéis de encaixe e coluna, em espaço do robô. */
  readonly frame: MeshData;
  readonly parts: readonly PlacedPart[];
  /** Subpeças anatômicas ancoradas nos sockets corretos do tronco (cauda na pelve/garupa, asas no dorso alto, pod nas costas). */
  readonly attachments: readonly PlacedAttachment[];
  /** Mapa de sockets anatômicos nomeados no espaço do robô (inclui socket_tail na pelve/garupa). */
  readonly namedSockets: Readonly<Record<string, NamedSocket>>;
  /** Estatísticas derivadas ao vivo (massa, carga, energia, estabilidade, velocidade, Power Score). */
  readonly stats: RobotStats;
  /** Telemetria detalhada de bateria e consumo de energia por subsistema (HUD Técnico). */
  readonly energy: RobotEnergyStats;
  readonly triangleCount: number;
  readonly hash: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Alerta do robô inteiro no LOD0. */
export const ROBOT_TRIANGLE_BUDGET = 90000;
/** Teto do robô no LOD2 (câmera longe). */
export const ROBOT_TRIANGLE_BUDGET_LOD2 = 2800;

export function recipeFromModel(model: PartModel, seed: string, raridade: Rarity, origem?: string): PartRecipe {
  return {
    encaixe: model.encaixe,
    familia: model.familia,
    categoria: model.categoria,
    montagem: model.montagem,
    raridade,
    modelo: model.id,
    seed,
    versaoGerador: GENERATOR_VERSION,
    ...(origem !== undefined ? { origem } : {}),
  };
}

function rotateXPoint(v: Vec3, rad: number): Vec3 {
  if (Math.abs(rad) < 1e-6) return v;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

interface RobotTopology {
  readonly sockets: Record<SlotId, Vec3>;
  readonly rotations: Record<SlotId, Vec3>;
  readonly scales: Record<SlotId, Vec3>;
  readonly namedSockets: Record<string, NamedSocket>;
  readonly plan: BodyPlan;
}

function hipBaseYFor(custom: RobotCustomization): number {
  const loc = effectiveLegLocomotion(custom);
  switch (loc) {
    case 'aranha':
      return 0.56;
    case 'centopeia':
      return 0.42;
    case 'quadrupede':
      return 0.72;
    case 'centauro':
    case 'tentaculos':
      return 0.78;
    case 'cauda_cobra':
      return 0.84;
    case 'sereia':
    case 'monoroda':
      return 0.88;
    case 'flutuante':
    case 'anel_orbital':
    case 'espiral_energia':
    case 'pods_flutuantes':
      return 0.92;
    case 'hidrojato':
      return 0.96;
    case 'foguete':
      return 0.98;
    default:
      return 0.95;
  }
}

function isCenterlineLeg(custom: RobotCustomization): boolean {
  const loc = effectiveLegLocomotion(custom);
  return (
    loc === 'cauda_cobra' ||
    loc === 'sereia' ||
    loc === 'monoroda' ||
    loc === 'flutuante' ||
    loc === 'anel_orbital' ||
    loc === 'espiral_energia' ||
    loc === 'pods_flutuantes'
  );
}

/** Calcula posições, rotações e escalas exatas para cada plano corporal garantindo 0 partes flutuantes e pés no chão. */
function computeTopology(chassis: ChassisSpec, appearance: Appearance): RobotTopology {
  const p = appearance.proporcoes;
  const custom = appearance.personalizacao;
  const t = custom.tronco;
  const plan = t.plano;
  const h = p.altura;
  const [bx, bz] = chassis.bulk;

  const sockets = {} as Record<SlotId, Vec3>;
  const rotations = {} as Record<SlotId, Vec3>;
  const scales = {} as Record<SlotId, Vec3>;
  for (const slot of SLOT_IDS) {
    sockets[slot] = scaledSocket(slot, chassis.sockets[slot], p, custom);
    rotations[slot] = [0, 0, 0];
    scales[slot] = partScale(slot, p, custom);
  }

  const hipBase = hipBaseYFor(custom);
  const hipY = hipBase * p.pernas * h;
  const armorBulk = armorBulkFactor(t.blindagem);
  const sxT = p.tronco * t.largura * armorBulk * h;
  const syT = p.tronco * h;
  const szT = p.tronco * t.profundidade * armorBulk * h;
  const tx = bx * sxT;
  const tz = bz * szT;

  const armAngleRad = (t.anguloOmbros * Math.PI) / 180;
  const posturaRaw = (t.postura * Math.PI) / 180;

  let namedSockets: Record<string, NamedSocket> = {};

  if (plan === 'humanoide' || plan === 'tanque' || plan === 'hover') {
    const torsoRotX = posturaRaw;
    const torsoPos: Vec3 = [0, hipY - 0.05 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => {
      const scaled: Vec3 = [local[0] * sxT, local[1] * syT, local[2] * szT];
      const rot = rotateXPoint(scaled, torsoRotX);
      return [torsoPos[0] + rot[0], torsoPos[1] + rot[1], torsoPos[2] + rot[2]];
    };

    sockets.tronco = torsoPos;
    rotations.tronco = [torsoRotX, 0, 0];

    const neckLocalY = plan === 'humanoide' ? 0.5 : 0.47;
    sockets.cabeca = toWorld([0, neckLocalY, 0]);
    rotations.cabeca = [torsoRotX * 0.3, 0, 0];

    const baseShoulderX = chassis.sockets.bracoEsquerdo[0];
    const shoulderLocalX = baseShoulderX * t.aberturaOmbros;
    const shoulderLocalY = (plan === 'humanoide' ? 0.4 : 0.37) + t.alturaOmbros;
    sockets.bracoEsquerdo = toWorld([shoulderLocalX, shoulderLocalY, 0]);
    sockets.bracoDireito = toWorld([-shoulderLocalX, shoulderLocalY, 0]);
    rotations.bracoEsquerdo = [0, 0, armAngleRad];
    rotations.bracoDireito = [0, 0, -armAngleRad];

    const singleBase = isCenterlineLeg(custom);
    const hipX = singleBase ? 0 : chassis.sockets.pernaEsquerda[0] * p.tronco * t.largura * t.aberturaQuadris * h;
    sockets.pernaEsquerda = [hipX, hipY, 0];
    sockets.pernaDireita = [-hipX, hipY, 0];

    // 3 sockets traseiros anatômicos distintos:
    // - socket_tail na PELVE (y local = 0.06, bem abaixo das costas!)
    // - socket_wing no DORSO ALTO (y local = 0.40)
    // - socket_back no CENTRO DAS COSTAS (alinhado ao chassi para 0 vão em proporções extremas)
    const tailPos = toWorld([0, 0.06, -0.095 * bz]);
    const wingPos = toWorld([0, 0.4, -0.12 * bz]);
    const backPos = toWorld([0, chassis.sockets.acessorio[1] - chassis.sockets.tronco[1], chassis.sockets.acessorio[2]]);
    sockets.acessorio = backPos;
    rotations.acessorio = [torsoRotX, 0, 0];

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: rotations.cabeca },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: rotations.bracoEsquerdo },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: rotations.bracoDireito },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [torsoRotX, 0, 0] },
      socket_wing: { position: wingPos, rotation: [torsoRotX, 0, 0] },
      socket_back: { position: backPos, rotation: [torsoRotX, 0, 0] },
    };
  } else if (plan === 'ave') {
    const torsoRotX = posturaRaw * 0.45;
    const torsoPos: Vec3 = [0, hipY - 0.165 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => {
      const scaled: Vec3 = [local[0] * sxT, local[1] * syT, local[2] * szT];
      const rot = rotateXPoint(scaled, torsoRotX);
      return [torsoPos[0] + rot[0], torsoPos[1] + rot[1], torsoPos[2] + rot[2]];
    };

    sockets.tronco = torsoPos;
    rotations.tronco = [torsoRotX, 0, 0];
    sockets.cabeca = toWorld([0, 0.47, 0.165 * bz]);
    rotations.cabeca = [0, 0, 0];

    const wingArmX = 0.155 * bx * t.aberturaOmbros;
    sockets.bracoEsquerdo = toWorld([wingArmX, 0.27 + t.alturaOmbros, 0.015 * bz]);
    sockets.bracoDireito = toWorld([-wingArmX, 0.27 + t.alturaOmbros, 0.015 * bz]);
    rotations.bracoEsquerdo = [0, 0, armAngleRad];
    rotations.bracoDireito = [0, 0, -armAngleRad];

    const hipX = isCenterlineLeg(custom) ? 0 : 0.105 * tx * t.aberturaQuadris;
    sockets.pernaEsquerda = [hipX, hipY, -0.02 * tz];
    sockets.pernaDireita = [-hipX, hipY, -0.02 * tz];

    const tailPos = toWorld([0, 0.215, -0.225 * bz]);
    const wingPos = toWorld([0, 0.33, -0.05 * bz]);
    const backPos = toWorld([0, 0.34, -0.09 * bz]);
    sockets.acessorio = backPos;

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: [0, 0, 0] },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: rotations.bracoEsquerdo },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: rotations.bracoDireito },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [torsoRotX, 0, 0] },
      socket_wing: { position: wingPos, rotation: [torsoRotX, 0, 0] },
      socket_back: { position: backPos, rotation: [torsoRotX, 0, 0] },
    };
  } else if (plan === 'quadrupede') {
    const torsoPos: Vec3 = [0, hipY - 0.1 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => [
      torsoPos[0] + local[0] * sxT,
      torsoPos[1] + local[1] * syT,
      torsoPos[2] + local[2] * szT,
    ];

    sockets.tronco = torsoPos;
    sockets.cabeca = toWorld([0, 0.32, 0.44 * bz]);

    // Patas dianteiras (braços em modo pata) e traseiras alinhadas exatamente em hipY = 0.72 * p.pernas * h!
    const frontX = 0.145 * tx * t.aberturaOmbros;
    const rearX = 0.135 * tx * t.aberturaQuadris;
    sockets.bracoEsquerdo = [frontX, hipY, 0.235 * tz];
    sockets.bracoDireito = [-frontX, hipY, 0.235 * tz];
    // Escala Y das patas dianteiras casa com p.pernas * h para tocar worldY = 0 junto com as traseiras!
    const foreY = p.pernas * h;
    scales.bracoEsquerdo = [scales.bracoEsquerdo[0], foreY, scales.bracoEsquerdo[2]];
    scales.bracoDireito = [scales.bracoDireito[0], foreY, scales.bracoDireito[2]];

    sockets.pernaEsquerda = [rearX, hipY, -0.25 * tz];
    sockets.pernaDireita = [-rearX, hipY, -0.25 * tz];

    const tailPos = toWorld([0, 0.195, -0.395 * bz]);
    const wingPos = toWorld([0, 0.32, 0.1 * bz]);
    const backPos = toWorld([0, 0.28, -0.02 * bz]);
    sockets.acessorio = backPos;

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: [0, 0, 0] },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: [0, 0, 0] },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: [0, 0, 0] },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [0, 0, 0] },
      socket_wing: { position: wingPos, rotation: [0, 0, 0] },
      socket_back: { position: backPos, rotation: [0, 0, 0] },
    };
  } else if (plan === 'aranha') {
    const torsoPos: Vec3 = [0, hipY - 0.1 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => [
      torsoPos[0] + local[0] * sxT,
      torsoPos[1] + local[1] * syT,
      torsoPos[2] + local[2] * szT,
    ];

    sockets.tronco = torsoPos;
    sockets.cabeca = toWorld([0, 0.04, 0.31 * bz]);

    const palpX = 0.115 * bx * t.aberturaOmbros;
    sockets.bracoEsquerdo = toWorld([palpX, 0.1, 0.28 * bz]);
    sockets.bracoDireito = toWorld([-palpX, 0.1, 0.28 * bz]);

    // Módulo lateral de 4 pernas por lado sai das laterais do cefalotórax!
    const legRootX = 0.15 * tx * t.aberturaQuadris;
    sockets.pernaEsquerda = [legRootX, hipY, 0.14 * tz];
    sockets.pernaDireita = [-legRootX, hipY, 0.14 * tz];

    const tailPos = toWorld([0, 0.18, -0.52 * bz]);
    const wingPos = toWorld([0, 0.28, -0.14 * bz]);
    const backPos = toWorld([0, 0.33, -0.26 * bz]);
    sockets.acessorio = backPos;

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: [0, 0, 0] },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: [0, 0, 0] },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: [0, 0, 0] },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [0, 0, 0] },
      socket_wing: { position: wingPos, rotation: [0, 0, 0] },
      socket_back: { position: backPos, rotation: [0, 0, 0] },
    };
  } else if (plan === 'centopeia') {
    const torsoPos: Vec3 = [0, hipY - 0.11 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => [
      torsoPos[0] + local[0] * sxT,
      torsoPos[1] + local[1] * syT,
      torsoPos[2] + local[2] * szT,
    ];
    const segs = t.segmentosColuna;
    const zStart = ((segs - 1) * 0.22) / 2;

    sockets.tronco = torsoPos;
    sockets.cabeca = toWorld([0, 0.04, (zStart + 0.12) * bz]);

    const pincerX = 0.125 * bx * t.aberturaOmbros;
    sockets.bracoEsquerdo = toWorld([pincerX, 0.11, (zStart + 0.06) * bz]);
    sockets.bracoDireito = toWorld([-pincerX, 0.11, (zStart + 0.06) * bz]);

    const legRootX = 0.135 * tx * t.aberturaQuadris;
    sockets.pernaEsquerda = [legRootX, hipY, 0];
    sockets.pernaDireita = [-legRootX, hipY, 0];
    // Alinha o passo em Z das N pernas com o passo em Z dos segmentos do tronco!
    scales.pernaEsquerda = [scales.pernaEsquerda[0], scales.pernaEsquerda[1], szT];
    scales.pernaDireita = [scales.pernaDireita[0], scales.pernaDireita[1], szT];

    const tailPos = toWorld([0, 0.12, -(zStart + 0.1) * bz]);
    const wingPos = toWorld([0, 0.21, zStart * 0.35 * bz]);
    const backPos = toWorld([0, 0.22, 0]);
    sockets.acessorio = backPos;

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: [0, 0, 0] },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: [0, 0, 0] },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: [0, 0, 0] },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [0, 0, 0] },
      socket_wing: { position: wingPos, rotation: [0, 0, 0] },
      socket_back: { position: backPos, rotation: [0, 0, 0] },
    };
  } else {
    // centauro: corpo inferior equino horizontal (4 pernas com cascos) + tronco superior humanoide vertical!
    const torsoPos: Vec3 = [0, hipY - 0.1 * syT, 0];
    const toWorld = (local: Vec3): Vec3 => [
      torsoPos[0] + local[0] * sxT,
      torsoPos[1] + local[1] * syT,
      torsoPos[2] + local[2] * szT,
    ];

    sockets.tronco = torsoPos;
    sockets.cabeca = toWorld([0, 0.69, 0.22 * bz]);

    const shoulderX = 0.195 * bx * t.aberturaOmbros;
    sockets.bracoEsquerdo = toWorld([shoulderX, 0.61 + t.alturaOmbros, 0.22 * bz]);
    sockets.bracoDireito = toWorld([-shoulderX, 0.61 + t.alturaOmbros, 0.22 * bz]);
    rotations.bracoEsquerdo = [0, 0, armAngleRad];
    rotations.bracoDireito = [0, 0, -armAngleRad];

    const legRootX = 0.135 * tx * t.aberturaQuadris;
    sockets.pernaEsquerda = [legRootX, hipY, 0];
    sockets.pernaDireita = [-legRootX, hipY, 0];
    scales.pernaEsquerda = [scales.pernaEsquerda[0], scales.pernaEsquerda[1], szT];
    scales.pernaDireita = [scales.pernaDireita[0], scales.pernaDireita[1], szT];

    const tailPos = toWorld([0, 0.185, -0.405 * bz]);
    const wingPos = toWorld([0, 0.6, 0.1 * bz]);
    const backPos = toWorld([0, 0.56, 0.095 * bz]);
    sockets.acessorio = backPos;

    namedSockets = {
      socket_neck: { position: sockets.cabeca, rotation: [0, 0, 0] },
      socket_shoulder_l: { position: sockets.bracoEsquerdo, rotation: rotations.bracoEsquerdo },
      socket_shoulder_r: { position: sockets.bracoDireito, rotation: rotations.bracoDireito },
      socket_hip_l: { position: sockets.pernaEsquerda, rotation: [0, 0, 0] },
      socket_hip_r: { position: sockets.pernaDireita, rotation: [0, 0, 0] },
      socket_tail: { position: tailPos, rotation: [0, 0, 0] },
      socket_wing: { position: wingPos, rotation: [0, 0, 0] },
      socket_back: { position: backPos, rotation: [0.48, 0, 0] },
    };
  }

  return { sockets, rotations, scales, namedSockets, plan };
}

/** Armação base Tinpet adaptada ao plano corporal: nunca atravessa troncos estreitos nem flutua fora de corpos quadrúpedes/aracnídeos. */
export function buildFrame(
  chassis: ChassisSpec,
  sockets: Readonly<Record<SlotId, Vec3>> = chassis.sockets,
  lod: Lod = 0,
  plan: BodyPlan = 'humanoide',
  hasBackMount = true,
): MeshData {
  const b = createMeshBuilder();
  const s = sockets;
  const segs = lod === 2 ? 4 : 8;

  if (plan === 'centopeia') {
    // Centopeia usa cadeia de tergitos e foles próprios com skinning segmentado: nenhuma barra estática no frame!
    return finalizeMesh(b);
  }

  if (plan === 'aranha' || plan === 'quadrupede') {
    // Eixo interno compacto conectando ombros/quadris ao núcleo do tronco sem sobrar para fora da carcaça.
    const hipSpan = Math.abs(s.pernaEsquerda[0] - s.pernaDireita[0]);
    pushCylinder(b, {
      center: [0, s.pernaEsquerda[1], s.pernaEsquerda[2]],
      length: hipSpan + 0.03,
      radiusBottom: 0.026,
      radiusTop: 0.026,
      sides: segs,
      axis: 'x',
    });
    const shoulderSpan = Math.abs(s.bracoEsquerdo[0] - s.bracoDireito[0]);
    pushCylinder(b, {
      center: [0, s.bracoEsquerdo[1], s.bracoEsquerdo[2]],
      length: shoulderSpan + 0.03,
      radiusBottom: 0.024,
      radiusTop: 0.024,
      sides: segs,
      axis: 'x',
    });
    return finalizeMesh(b);
  }

  if (plan === 'centauro') {
    const hipSpan = Math.abs(s.pernaEsquerda[0] - s.pernaDireita[0]);
    pushCylinder(b, {
      center: [0, s.pernaEsquerda[1], 0],
      length: hipSpan + 0.03,
      radiusBottom: 0.026,
      radiusTop: 0.026,
      sides: segs,
      axis: 'x',
    });
    const shoulderSpan = Math.abs(s.bracoEsquerdo[0] - s.bracoDireito[0]);
    pushCylinder(b, {
      center: [0, s.bracoEsquerdo[1] - 0.015, s.bracoEsquerdo[2]],
      length: shoulderSpan + 0.04,
      radiusBottom: 0.025,
      radiusTop: 0.025,
      sides: segs,
      axis: 'x',
    });
    return finalizeMesh(b);
  }

  if (plan === 'ave') {
    const hipSpan = Math.abs(s.pernaEsquerda[0] - s.pernaDireita[0]);
    pushCylinder(b, {
      center: [0, s.pernaEsquerda[1], s.pernaEsquerda[2]],
      length: hipSpan + 0.03,
      radiusBottom: 0.026,
      radiusTop: 0.026,
      sides: segs,
      axis: 'x',
    });
    const shoulderSpan = Math.abs(s.bracoEsquerdo[0] - s.bracoDireito[0]);
    pushCylinder(b, {
      center: [0, s.bracoEsquerdo[1], s.bracoEsquerdo[2]],
      length: shoulderSpan + 0.03,
      radiusBottom: 0.024,
      radiusTop: 0.024,
      sides: segs,
      axis: 'x',
    });
    return finalizeMesh(b);
  }

  // Planos verticais (humanoide, tanque, hover): coluna inclina junto com a postura para nunca vazar pelas costas!
  const spineBottom = s.pernaEsquerda[1] - 0.02;
  const spineTop = s.cabeca[1] + 0.02;
  pushBeam(b, [0, spineBottom, 0], [0, spineTop, s.cabeca[2]], [0.052, 0.052], [0.048, 0.048]);
  if (lod < 2) {
    pushCylinder(b, {
      center: [0, s.cabeca[1] + 0.005, s.cabeca[2]],
      length: 0.04,
      radiusBottom: 0.038,
      radiusTop: 0.034,
      sides: segs,
    });
  }

  const shoulderSpan = Math.abs(s.bracoEsquerdo[0] - s.bracoDireito[0]);
  const shoulderY = s.bracoEsquerdo[1] - 0.02;
  pushCylinder(b, {
    center: [0, shoulderY, s.bracoEsquerdo[2]],
    length: shoulderSpan + 0.04,
    radiusBottom: 0.026,
    radiusTop: 0.026,
    sides: segs,
    axis: 'x',
  });
  if (lod < 2 && shoulderSpan > 0.12) {
    pushBox(b, [0, shoulderY, s.bracoEsquerdo[2] - 0.012], [shoulderSpan * 0.72, 0.04, 0.036]);
  }

  // Suporte estrutural dorsal só quando há mochila/pod montado nas costas!
  if (hasBackMount) {
    pushBox(b, [0, s.acessorio[1], (s.acessorio[2] - 0.015) / 2], [0.06, 0.055, Math.abs(s.acessorio[2] + 0.015) + 0.045]);
  }

  const hipSpan = Math.abs(s.pernaEsquerda[0] - s.pernaDireita[0]);
  const hipY = s.pernaEsquerda[1] - 0.01;
  pushCylinder(b, {
    center: [0, hipY, 0],
    length: hipSpan + 0.04,
    radiusBottom: 0.028,
    radiusTop: 0.028,
    sides: segs,
    axis: 'x',
  });
  if (lod < 2) {
    pushBox(b, [0, hipY + 0.022, -0.005], [Math.max(0.08, hipSpan + 0.02), 0.05, 0.058]);
    for (const slot of ['bracoDireito', 'bracoEsquerdo', 'pernaDireita', 'pernaEsquerda'] as const) {
      const p = s[slot];
      const r = slot.startsWith('braco') ? 0.034 : 0.033;
      pushCylinder(b, { center: p, length: 0.032, radiusBottom: r, radiusTop: r, sides: segs, axis: 'x' });
    }
  }
  return finalizeMesh(b);
}

function finalizeSketchRegions(sketch: ReturnType<typeof createSketch>): {
  regions: Partial<Record<MaterialRegion, MeshData>>;
  tris: number;
} {
  const regions: Partial<Record<MaterialRegion, MeshData>> = {};
  let tris = 0;
  for (const region of MATERIAL_REGIONS) {
    const builder = sketch.regions[region];
    if (builder.indices.length === 0) continue;
    const mesh = finalizeMesh(builder);
    regions[region] = mesh;
    tris += triangleCount(mesh);
  }
  return { regions, tris };
}

function buildAttachments(
  recipe: RobotRecipe,
  appearance: Appearance,
  topology: RobotTopology,
  headFamily: RobotRecipe['pecas']['cabeca']['familia'],
  lod: Lod,
): { attachments: PlacedAttachment[]; suppressLegacyAccessory: boolean } {
  const custom = appearance.personalizacao;
  const accMotif = MOTIFS[recipe.pecas.acessorio.familia];
  const palette = partPalette(appearance, 'tronco', recipe.pecas.tronco.familia, headFamily);
  const scaleUnit = appearance.proporcoes.tronco * appearance.proporcoes.altura;
  const attachScale: Vec3 = [scaleUnit, scaleUnit, scaleUnit];

  const attachments: PlacedAttachment[] = [];

  // 1. CAUDA NA PELVE / GARUPA (socket_tail — NUNCA nas costas!)
  let resolvedTailType: TailType = custom.cauda.tipo;
  let movedLegacyTailToPelvis = false;
  if (resolvedTailType === 'padrao' && custom.tronco.plano === 'humanoide' && accMotif.costas === 'cauda') {
    resolvedTailType = recipe.pecas.acessorio.familia === 'hidra' ? 'reptil' : 'felina';
    movedLegacyTailToPelvis = true;
  }
  if (resolvedTailType !== 'nenhuma' && resolvedTailType !== 'padrao') {
    const sketch = createSketch(lod);
    buildPelvicTail(sketch, { ...custom.cauda, tipo: resolvedTailType });
    const { regions, tris } = finalizeSketchRegions(sketch);
    const sock = topology.namedSockets['socket_tail'] ?? { position: [0, 0.96, -0.1] as Vec3, rotation: [0, 0, 0] as Vec3 };
    if (tris > 0) {
      attachments.push({
        id: 'tail',
        socketId: 'socket_tail',
        position: sock.position,
        rotation: sock.rotation,
        scale: attachScale,
        regions,
        palette,
        triangleCount: tris,
      });
    }
  }

  // 2. ASAS NO DORSO ALTO (socket_wing)
  if (custom.asas.tipo !== 'nenhuma' && custom.asas.tipo !== 'padrao') {
    const sketch = createSketch(lod);
    buildDorsalWings(sketch, custom.asas);
    const { regions, tris } = finalizeSketchRegions(sketch);
    const sock = topology.namedSockets['socket_wing'] ?? { position: [0, 1.3, -0.13] as Vec3, rotation: [0, 0, 0] as Vec3 };
    if (tris > 0) {
      attachments.push({
        id: 'wings',
        socketId: 'socket_wing',
        position: sock.position,
        rotation: sock.rotation,
        scale: attachScale,
        regions,
        palette,
        triangleCount: tris,
      });
    }
  }

  // 3. POD FUNCIONAL NAS COSTAS (socket_back — mochila, propulsor, tanques, radar, canhão dorsal, capa)
  if (custom.dorso.tipo !== 'nenhum' && custom.dorso.tipo !== 'padrao') {
    const sketch = createSketch(lod);
    buildBackPod(sketch, custom.dorso.tipo);
    const { regions, tris } = finalizeSketchRegions(sketch);
    const sock = topology.namedSockets['socket_back'] ?? { position: [0, 1.26, -0.14] as Vec3, rotation: [0, 0, 0] as Vec3 };
    if (tris > 0) {
      attachments.push({
        id: 'backPod',
        socketId: 'socket_back',
        position: sock.position,
        rotation: sock.rotation,
        scale: attachScale,
        regions,
        palette,
        triangleCount: tris,
      });
    }
  }

  // Suprime o legado `acessorio` sempre que:
  // - o dorso foi escolhido explicitamente (incluindo 'nenhum'), OU
  // - asas foram configuradas explicitamente, OU
  // - a cauda legada (lobo/hidra) foi movida corretamente para socket_tail na pelve, OU
  // - o plano corporal não é humanoide (ave, quadrúpede, aranha, centopeia, centauro, tanque, hover).
  const suppressLegacyAccessory =
    custom.dorso.tipo !== 'padrao' ||
    custom.asas.tipo !== 'padrao' ||
    movedLegacyTailToPelvis ||
    custom.tronco.plano !== 'humanoide';

  return { attachments, suppressLegacyAccessory };
}

function transformPlacedMesh(mesh: MeshData, scale: Vec3, rotation: Vec3, position: Vec3): MeshData {
  let out = scaleMesh(mesh, scale);
  if (Math.abs(rotation[0]) > 1e-6 || Math.abs(rotation[1]) > 1e-6 || Math.abs(rotation[2]) > 1e-6) {
    out = rotateMesh(out, rotation);
  }
  return translateMesh(out, position);
}

export function buildRobot(recipe: RobotRecipe, options: PartOptions = {}): Robot {
  const chassis = CHASSIS[recipe.chassi];
  const appearance = resolveAppearance(recipe.aparencia);
  const custom = appearance.personalizacao;
  const lod = options.lod ?? 0;
  const topology = computeTopology(chassis, appearance);
  const headFamily = recipe.pecas.cabeca.familia;
  const { attachments, suppressLegacyAccessory } = buildAttachments(recipe, appearance, topology, headFamily, lod);

  const diagnostics: Diagnostic[] = [];
  const parts: PlacedPart[] = [];
  for (const slot of SLOT_IDS) {
    const partRecipe = recipe.pecas[slot];
    if (partRecipe.encaixe !== slot) {
      diagnostics.push({
        severity: 'erro',
        code: 'peca_no_encaixe_errado',
        message: `A peça em ${slot} é de ${partRecipe.encaixe}.`,
        hint: 'Cada encaixe recebe uma peça do próprio tipo.',
        path: `pecas.${slot}`,
      });
      continue;
    }
    const result = generatePart(partRecipe, chassis, {
      ...options,
      customization: custom,
      suppressAccessory: slot === 'acessorio' && suppressLegacyAccessory,
    });
    diagnostics.push(...result.diagnostics);
    if (result.part) {
      parts.push({
        slot,
        socket: topology.sockets[slot],
        rotation: topology.rotations[slot],
        scale: topology.scales[slot],
        palette: partPalette(appearance, slot, result.part.recipe.familia, headFamily),
        part: result.part,
      });
    }
  }

  const hasBackMount = !suppressLegacyAccessory || (custom.dorso.tipo !== 'nenhum' && custom.dorso.tipo !== 'padrao');
  const frame = buildFrame(chassis, topology.sockets, lod, topology.plan, hasBackMount);
  const framePalette = partPalette(appearance, 'tronco', recipe.pecas.tronco.familia, headFamily);
  const attachTris = attachments.reduce((sum, a) => sum + a.triangleCount, 0);
  const tris = triangleCount(frame) + parts.reduce((sum, item) => sum + item.part.triangleCount, 0) + attachTris;
  const budget = lod === 2 ? ROBOT_TRIANGLE_BUDGET_LOD2 : ROBOT_TRIANGLE_BUDGET;
  if (tris > budget) {
    diagnostics.push({
      severity: 'aviso',
      code: 'robo_acima_do_orcamento',
      message: `O robô tem ${tris} triângulos (limite ${budget}).`,
      hint: 'Use LOD ou menos detalhe de raridade.',
      path: 'robo.triangulos',
    });
  }

  const placedMeshes: MeshData[] = [frame];
  for (const placed of parts) {
    for (const region of MATERIAL_REGIONS) {
      const mesh = placed.part.regions[region];
      if (mesh) placedMeshes.push(transformPlacedMesh(mesh, placed.scale, placed.rotation, placed.socket));
    }
  }
  for (const attach of attachments) {
    for (const region of MATERIAL_REGIONS) {
      const mesh = attach.regions[region];
      if (mesh) placedMeshes.push(transformPlacedMesh(mesh, attach.scale, attach.rotation, attach.position));
    }
  }

  const stats = computeRobotStats(custom, tris, {
    chassi: recipe.chassi,
    acabamento: appearance.acabamento,
    proporcoes: appearance.proporcoes,
    pecas: recipe.pecas,
  });

  const energy = computeRobotEnergy({
    chassi: recipe.chassi,
    pecas: recipe.pecas,
    appearance,
    pesoTotalKg: stats.peso.detalhamento.totalKg,
    sobrecargaPeso: stats.peso.sobrecarga,
  });

  return {
    recipe,
    chassis,
    appearance,
    framePalette,
    frame,
    parts,
    attachments,
    namedSockets: topology.namedSockets,
    stats,
    energy,
    triangleCount: tris,
    hash: hashMeshes(placedMeshes),
    diagnostics,
  };
}

const RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = {
  comum: 50,
  avancada: 28,
  rara: 14,
  epica: 6,
  lendaria: 2,
};

/**
 * Sorteia um robô completo a partir da tabela (um "robô selvagem" do mapa).
 * Cada peça ganha a própria seed, derivada da seed do robô e do encaixe.
 */
export function rollRobot(seed: string, chassi: ChassisId = 'larga', nome = 'Robô selvagem'): RobotRecipe {
  const pecas = {} as Record<SlotId, PartRecipe>;
  const rarityRng = createComponentRng(seed, 'robo', GENERATOR_VERSION, 'raridade');
  const familyRng = createComponentRng(seed, 'robo', GENERATOR_VERSION, 'familia');
  const bodyFamily = familyRng.pickOne(VISUAL_FAMILIES);
  for (const slot of SLOT_IDS) {
    const slotRng = createComponentRng(seed, 'robo', GENERATOR_VERSION, `modelo:${slot}`);
    const candidates = modelsFor(slot);
    const sameFamily = candidates.filter((m) => m.familia === bodyFamily);
    const freeArm = slot === 'bracoEsquerdo' && !slotRng.nextBoolean(0.6);
    const pool = freeArm || sameFamily.length === 0 ? candidates : sameFamily;
    const picked = slotRng.pickOne(pool);
    const pairId = slot === 'pernaEsquerda' ? pecas.pernaDireita?.modelo?.replace(/-PD$/, '-PE') : undefined;
    const model = candidates.find((m) => m.id === pairId) ?? picked;
    const raridade = rarityRng.pickWeighted(RARITIES.map((value) => ({ value, weight: RARITY_WEIGHTS[value] })));
    const partSeed = `${seed}:${slot}:${hashStringFnv1a(`${seed}|${slot}`).toString(16)}`;
    pecas[slot] = recipeFromModel(model, partSeed, raridade);
  }
  return { nome, chassi, pecas };
}
