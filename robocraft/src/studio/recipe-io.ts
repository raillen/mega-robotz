// Ler e gravar a receita do robô (o arquivo .json que o estúdio salva e abre).
// O arquivo vem de fora, então nada é confiado: cada campo é conferido e o que falta volta como erro legível.

import { recipeFromModel, type RobotRecipe } from '../generators/robot.ts';
import { GENERATOR_VERSION } from '../generators/part.ts';
import { resolveAppearance } from '../model/appearance.ts';
import { findModel } from '../model/catalog.ts';
import { CHASSIS_IDS, RARITIES, SLOT_IDS, type ChassisId, type PartRecipe, type Rarity, type SlotId } from '../model/contract.ts';

export const RECIPE_FORMAT = 'robocraft.receita';
export const RECIPE_FORMAT_VERSION = 2;

export interface ParsedRecipe {
  readonly recipe: RobotRecipe | null;
  readonly errors: readonly string[];
  /** Avisos que não impedem abrir (ex.: receita de uma versão antiga do gerador). */
  readonly warnings: readonly string[];
}

const SLOT_LABELS: Readonly<Record<SlotId, string>> = {
  cabeca: 'cabeça',
  tronco: 'tronco',
  bracoDireito: 'braço direito',
  bracoEsquerdo: 'braço esquerdo',
  pernaDireita: 'perna direita',
  pernaEsquerda: 'perna esquerda',
  acessorio: 'costas',
};

export function serializeRecipe(recipe: RobotRecipe): string {
  return JSON.stringify({ formato: RECIPE_FORMAT, versao: RECIPE_FORMAT_VERSION, ...recipe, aparencia: resolveAppearance(recipe.aparencia) }, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseRecipe(json: string): ParsedRecipe {
  const errors: string[] = [];
  const warnings: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { recipe: null, errors: ['O arquivo não é um JSON válido.'], warnings };
  }
  if (!isRecord(data)) return { recipe: null, errors: ['A receita precisa ser um objeto JSON.'], warnings };

  const nome = typeof data['nome'] === 'string' && data['nome'].trim() ? data['nome'].trim().slice(0, 40) : 'Robô sem nome';
  const chassiRaw = data['chassi'];
  const chassi: ChassisId = CHASSIS_IDS.includes(chassiRaw as ChassisId) ? (chassiRaw as ChassisId) : 'larga';
  if (chassiRaw !== chassi) warnings.push('Armação desconhecida: usei a larga.');

  const pecasRaw = data['pecas'];
  if (!isRecord(pecasRaw)) return { recipe: null, errors: ['A receita não tem a lista de peças.'], warnings };

  const pecas = {} as Record<SlotId, PartRecipe>;
  for (const slot of SLOT_IDS) {
    const raw = pecasRaw[slot];
    if (!isRecord(raw) || typeof raw['modelo'] !== 'string') {
      errors.push(`Falta a peça de ${SLOT_LABELS[slot]}.`);
      continue;
    }
    const model = findModel(raw['modelo']);
    if (!model) {
      errors.push(`A peça ${raw['modelo']} não existe nesta versão.`);
      continue;
    }
    if (model.encaixe !== slot) {
      errors.push(`${model.nome} não serve em ${SLOT_LABELS[slot]}.`);
      continue;
    }
    const raridade: Rarity = RARITIES.includes(raw['raridade'] as Rarity) ? (raw['raridade'] as Rarity) : 'comum';
    const seed = typeof raw['seed'] === 'string' && raw['seed'] ? raw['seed'] : `${nome}:${slot}`;
    if (typeof raw['versaoGerador'] === 'number' && raw['versaoGerador'] !== GENERATOR_VERSION) {
      warnings.push(`A peça de ${SLOT_LABELS[slot]} foi feita em outra versão do gerador: a forma pode mudar um pouco.`);
    }
    // A receita é refeita a partir da tabela: família, categoria e montagem nunca vêm do arquivo.
    pecas[slot] = recipeFromModel(model, seed, raridade, typeof raw['origem'] === 'string' ? raw['origem'] : undefined);
  }
  if (errors.length > 0) return { recipe: null, errors, warnings };

  const aparencia = resolveAppearance(isRecord(data['aparencia']) ? (data['aparencia'] as Parameters<typeof resolveAppearance>[0]) : null);
  return { recipe: { nome, chassi, pecas, aparencia }, errors, warnings: [...new Set(warnings)] };
}
