// Robô completo: chassi Tinpet + 7 peças. Também sorteia robôs "selvagens" a partir da tabela.

import { createMeshBuilder, finalizeMesh, hashMeshes, pushBox, pushCylinder, scaleMesh, translateMesh, triangleCount } from '../core/geometry/mesh.ts';
import { createComponentRng, hashStringFnv1a } from '../core/random/prng.ts';
import { modelsFor, type PartModel } from '../model/catalog.ts';
import { resolveAppearance, partPalette, partScale, scaledSocket, type Appearance, type AppearanceInput } from '../model/appearance.ts';
import { CHASSIS, type ChassisSpec } from '../model/chassis.ts';
import {
  MATERIAL_REGIONS,
  RARITIES,
  SLOT_IDS,
  VISUAL_FAMILIES,
  type ChassisId,
  type Diagnostic,
  type GeneratedPart,
  type MeshData,
  type Palette,
  type PartRecipe,
  type Rarity,
  type SlotId,
  type Vec3,
} from '../model/contract.ts';
import { generatePart, GENERATOR_VERSION, type PartOptions } from './part.ts';

export interface RobotRecipe {
  readonly nome: string;
  readonly chassi: ChassisId;
  readonly pecas: Readonly<Record<SlotId, PartRecipe>>;
  /** Cores, acabamento e proporções. Ausente = cores de fábrica e proporção 1. */
  readonly aparencia?: AppearanceInput;
}

export interface PlacedPart {
  readonly slot: SlotId;
  /** Posição do encaixe no robô. A peça está no espaço local do encaixe. */
  readonly socket: Vec3;
  /** Escala da peça a partir do encaixe (proporções do robô). A peça em si não muda: o hash dela continua o mesmo. */
  readonly scale: Vec3;
  /** Cores finais desta peça. */
  readonly palette: Palette;
  readonly part: GeneratedPart;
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
  readonly triangleCount: number;
  readonly hash: string;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Alerta do robô inteiro no LOD0. Na versão 5 não é mais teto (o pedido foi "não se limite a quantidade de
 * triângulos"): um robô de vitrine fica entre 15 e 30 mil. O número só acusa uma explosão por engano.
 */
export const ROBOT_TRIANGLE_BUDGET = 80000;
/** Teto do robô no LOD2 (câmera longe): faixa "PS1 Autêntico" do RetroCraft, com folga para os chanfros. */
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

/** Armação base Tinpet: coluna reforçada, eixo de ombros com mancais, quadril articulado e suporte da mochila. */
export function buildFrame(chassis: ChassisSpec, sockets: Readonly<Record<SlotId, Vec3>> = chassis.sockets, lod: 0 | 1 | 2 = 0): MeshData {
  const b = createMeshBuilder();
  const s = sockets;
  const segs = lod === 2 ? 4 : 8;
  const spineBottom = s.pernaEsquerda[1] - 0.02;
  const spineTop = s.cabeca[1] + 0.03;
  // Coluna central robusta: liga o quadril ao pescoço sem jamais abrir vão em proporções extremas.
  pushCylinder(b, {
    center: [0, (spineBottom + spineTop) / 2, -0.015],
    length: spineTop - spineBottom,
    radiusBottom: 0.034,
    radiusTop: 0.034,
    sides: segs,
  });
  if (lod < 2) {
    // Colar mecânico do pescoço (encaixe da cabeça).
    pushCylinder(b, {
      center: [0, s.cabeca[1] + 0.005, 0],
      length: 0.045,
      radiusBottom: 0.044,
      radiusTop: 0.038,
      sides: segs,
    });
  }

  // Eixo dos ombros: barra dupla + mancais nas extremidades para os braços parecerem montados de verdade.
  const shoulderSpan = Math.abs(s.bracoEsquerdo[0] - s.bracoDireito[0]);
  const shoulderY = s.bracoEsquerdo[1] - 0.02;
  pushCylinder(b, {
    center: [0, shoulderY, 0],
    length: shoulderSpan + 0.05,
    radiusBottom: 0.028,
    radiusTop: 0.028,
    sides: segs,
    axis: 'x',
  });
  if (lod < 2) {
    // Travessa traseira dos ombros conectando ao eixo central da coluna.
    pushBox(b, [0, shoulderY, -0.012], [shoulderSpan * 0.78, 0.044, 0.04]);
  }

  // Suporte estrutural da mochila: liga a coluna ao encaixe das costas com folga em Z.
  pushBox(b, [0, s.acessorio[1], (s.acessorio[2] - 0.015) / 2], [0.07, 0.06, Math.abs(s.acessorio[2] + 0.015) + 0.04]);

  // Eixo do quadril + mancais esféricos das pernas.
  const hipSpan = Math.abs(s.pernaEsquerda[0] - s.pernaDireita[0]);
  const hipY = s.pernaEsquerda[1] - 0.01;
  pushCylinder(b, {
    center: [0, hipY, 0],
    length: hipSpan + 0.05,
    radiusBottom: 0.03,
    radiusTop: 0.03,
    sides: segs,
    axis: 'x',
  });
  if (lod < 2) {
    pushBox(b, [0, hipY + 0.025, -0.005], [hipSpan + 0.04, 0.055, 0.065]);
    for (const slot of SLOT_IDS) {
      if (slot === 'cabeca' || slot === 'tronco') continue;
      const p = s[slot];
      const axis = slot.startsWith('braco') || slot.startsWith('perna') ? 'x' : slot === 'acessorio' ? 'z' : 'y';
      const r = slot.startsWith('braco') ? 0.038 : slot.startsWith('perna') ? 0.036 : 0.034;
      pushCylinder(b, { center: p, length: 0.036, radiusBottom: r, radiusTop: r, sides: segs, axis });
    }
  }
  return finalizeMesh(b);
}

export function buildRobot(recipe: RobotRecipe, options: PartOptions = {}): Robot {
  const chassis = CHASSIS[recipe.chassi];
  const appearance = resolveAppearance(recipe.aparencia);
  const p = appearance.proporcoes;
  const sockets = {} as Record<SlotId, Vec3>;
  for (const slot of SLOT_IDS) sockets[slot] = scaledSocket(slot, chassis.sockets[slot], p);
  const headFamily = recipe.pecas.cabeca.familia;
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
    const result = generatePart(partRecipe, chassis, options);
    diagnostics.push(...result.diagnostics);
    if (result.part) {
      parts.push({
        slot,
        socket: sockets[slot],
        scale: partScale(slot, p),
        palette: partPalette(appearance, slot, result.part.recipe.familia, headFamily),
        part: result.part,
      });
    }
  }
  const frame = buildFrame(chassis, sockets, options.lod ?? 0);
  const framePalette = partPalette(appearance, 'tronco', recipe.pecas.tronco.familia, headFamily);
  const tris = triangleCount(frame) + parts.reduce((sum, p) => sum + p.part.triangleCount, 0);
  const budget = (options.lod ?? 0) === 2 ? ROBOT_TRIANGLE_BUDGET_LOD2 : ROBOT_TRIANGLE_BUDGET;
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
      if (mesh) placedMeshes.push(translateMesh(scaleMesh(mesh, placed.scale), placed.socket));
    }
  }
  return { recipe, chassis, appearance, framePalette, frame, parts, triangleCount: tris, hash: hashMeshes(placedMeshes), diagnostics };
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
  // Regra de identidade: o corpo inteiro é de um motivo só (cabeça, tronco, pernas e costas),
  // o braço direito leva a arma de assinatura desse motivo e o esquerdo pode vir de outro (60% fica no motivo).
  const bodyFamily = familyRng.pickOne(VISUAL_FAMILIES);
  for (const slot of SLOT_IDS) {
    const slotRng = createComponentRng(seed, 'robo', GENERATOR_VERSION, `modelo:${slot}`);
    const candidates = modelsFor(slot);
    const sameFamily = candidates.filter((m) => m.familia === bodyFamily);
    const freeArm = slot === 'bracoEsquerdo' && !slotRng.nextBoolean(0.6);
    const pool = freeArm || sameFamily.length === 0 ? candidates : sameFamily;
    const picked = slotRng.pickOne(pool);
    // As duas pernas saem do mesmo modelo: esteira com esteira, rodas com rodas, patas com patas.
    const pairId = slot === 'pernaEsquerda' ? pecas.pernaDireita?.modelo?.replace(/-PD$/, '-PE') : undefined;
    const model = candidates.find((m) => m.id === pairId) ?? picked;
    const raridade = rarityRng.pickWeighted(RARITIES.map((value) => ({ value, weight: RARITY_WEIGHTS[value] })));
    const partSeed = `${seed}:${slot}:${hashStringFnv1a(`${seed}|${slot}`).toString(16)}`;
    pecas[slot] = recipeFromModel(model, partSeed, raridade);
  }
  return { nome, chassi, pecas };
}
