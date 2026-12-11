// Tabela autoral de modelos de peça. O gerador decide a FORMA; os números de batalha vêm daqui.
// Regra do doc: "atributo manda na forma, a forma não inventa atributo".
// Os valores são provisórios: servem para o gerador ter algo para traduzir em forma.

import type { MountMode, SlotId, VisualFamily, WeaponCategory } from './contract.ts';

export interface PartModel {
  readonly id: string;
  readonly nome: string;
  readonly encaixe: SlotId;
  readonly familia: VisualFamily;
  readonly categoria: WeaponCategory | 'nenhuma';
  readonly montagem: MountMode | 'nenhuma';
  /** 1 (leve) a 5 (pesado). Vira volume e espessura. */
  readonly peso: number;
  /** Casas. Vira comprimento do cano ou da lâmina. */
  readonly alcance: number;
  /** Usos por batalha. Vira número de tubos no casulo de mísseis. 0 = ilimitado. */
  readonly municao: number;
  readonly dano: number;
  readonly precisao: number;
}

const ARM_MODELS: PartModel[] = [];

function armPair(
  code: string,
  nome: string,
  familia: VisualFamily,
  categoria: WeaponCategory,
  montagem: MountMode,
  stats: Pick<PartModel, 'peso' | 'alcance' | 'municao' | 'dano' | 'precisao'>,
): void {
  ARM_MODELS.push({ id: `${code}-BD`, nome, encaixe: 'bracoDireito', familia, categoria, montagem, ...stats });
  ARM_MODELS.push({ id: `${code}-BE`, nome, encaixe: 'bracoEsquerdo', familia, categoria, montagem, ...stats });
}

armPair('VSP-01', 'Ferrão Vespa', 'vespa', 'lamina', 'antebraco', { peso: 2, alcance: 1, municao: 0, dano: 38, precisao: 70 });
armPair('CRC-01', 'Cutelo Couraça', 'couraceiro', 'lamina', 'mao', { peso: 4, alcance: 1, municao: 0, dano: 52, precisao: 55 });
armPair('CRC-02', 'Revólver Couraça', 'couraceiro', 'tiro', 'mao', { peso: 3, alcance: 5, municao: 0, dano: 30, precisao: 65 });
armPair('VSP-02', 'Agulha Vespa', 'vespa', 'tiro', 'mao', { peso: 1, alcance: 6, municao: 0, dano: 22, precisao: 80 });
armPair('VSP-03', 'Enxame Vespa', 'vespa', 'explosivo', 'antebraco', { peso: 2, alcance: 7, municao: 6, dano: 34, precisao: 100 });
armPair('CRC-03', 'Morteiro Couraça', 'couraceiro', 'explosivo', 'antebraco', { peso: 5, alcance: 6, municao: 4, dano: 48, precisao: 100 });
armPair('CRC-04', 'Raio Couraça', 'couraceiro', 'optico', 'antebraco', { peso: 4, alcance: 8, municao: 0, dano: 40, precisao: 75 });
armPair('VSP-04', 'Feixe Vespa', 'vespa', 'optico', 'antebraco', { peso: 2, alcance: 9, municao: 0, dano: 28, precisao: 85 });

const BODY_MODELS: PartModel[] = [
  { id: 'VSP-CB', nome: 'Elmo Vespa', encaixe: 'cabeca', familia: 'vespa', categoria: 'nenhuma', montagem: 'nenhuma', peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'CRC-CB', nome: 'Elmo Couraça', encaixe: 'cabeca', familia: 'couraceiro', categoria: 'nenhuma', montagem: 'nenhuma', peso: 3, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'VSP-TR', nome: 'Tórax Vespa', encaixe: 'tronco', familia: 'vespa', categoria: 'nenhuma', montagem: 'nenhuma', peso: 2, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'CRC-TR', nome: 'Tórax Couraça', encaixe: 'tronco', familia: 'couraceiro', categoria: 'nenhuma', montagem: 'nenhuma', peso: 4, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'VSP-PD', nome: 'Perna Vespa', encaixe: 'pernaDireita', familia: 'vespa', categoria: 'nenhuma', montagem: 'nenhuma', peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'VSP-PE', nome: 'Perna Vespa', encaixe: 'pernaEsquerda', familia: 'vespa', categoria: 'nenhuma', montagem: 'nenhuma', peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'CRC-PD', nome: 'Perna Couraça', encaixe: 'pernaDireita', familia: 'couraceiro', categoria: 'nenhuma', montagem: 'nenhuma', peso: 4, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'CRC-PE', nome: 'Perna Couraça', encaixe: 'pernaEsquerda', familia: 'couraceiro', categoria: 'nenhuma', montagem: 'nenhuma', peso: 4, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'VSP-AC', nome: 'Mochila Vespa', encaixe: 'acessorio', familia: 'vespa', categoria: 'nenhuma', montagem: 'nenhuma', peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 0 },
  { id: 'CRC-AC', nome: 'Mochila Couraça', encaixe: 'acessorio', familia: 'couraceiro', categoria: 'nenhuma', montagem: 'nenhuma', peso: 3, alcance: 0, municao: 0, dano: 0, precisao: 0 },
];

export const PART_MODELS: readonly PartModel[] = [...ARM_MODELS, ...BODY_MODELS];

export function findModel(id: string): PartModel | undefined {
  return PART_MODELS.find((model) => model.id === id);
}

export function modelsFor(slot: SlotId): PartModel[] {
  return PART_MODELS.filter((model) => model.encaixe === slot);
}
