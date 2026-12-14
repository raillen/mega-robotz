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
  /** Forma da arma de impacto: punho (soco foguete), martelo ou broca. Sem valor, vem do motivo. */
  readonly variante?: ImpactVariant;
  /** Só nas pernas: como o robô anda. Sem valor, anda em duas pernas. */
  readonly locomocao?: Locomotion;
}

/**
 * Locomoção da peça de perna. Cada lado monta a sua metade (duas esteiras, duas rodas, dois propulsores,
 * quatro pernas de inseto). O jogo pode usar isso para terreno e movimento, como os 7 tipos dos Medabots.
 */
export const LOCOMOTIONS = ['bipede', 'esteira', 'rodas', 'flutuante', 'multipernas'] as const;
export type Locomotion = (typeof LOCOMOTIONS)[number];

export const IMPACT_VARIANTS = ['punho', 'martelo', 'broca'] as const;
export type ImpactVariant = (typeof IMPACT_VARIANTS)[number];

const ARM_MODELS: PartModel[] = [];

function armPair(
  code: string,
  nome: string,
  familia: VisualFamily,
  categoria: WeaponCategory,
  montagem: MountMode,
  stats: Pick<PartModel, 'peso' | 'alcance' | 'municao' | 'dano' | 'precisao' | 'variante'>,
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

// Uma arma de assinatura por família (a primeira) e uma segunda que combina com o motivo.
armPair('BSR-01', 'Metralhadora Besouro', 'besouro', 'rajada', 'antebraco', { peso: 4, alcance: 5, municao: 0, dano: 12, precisao: 60 });
armPair('BSR-02', 'Broca Besouro', 'besouro', 'impacto', 'mao', { peso: 5, alcance: 1, municao: 0, dano: 50, precisao: 60, variante: 'broca' });
armPair('LCN-01', 'Tesoura Lucano', 'lucano', 'lamina', 'mao', { peso: 3, alcance: 1, municao: 0, dano: 44, precisao: 70 });
armPair('LCN-02', 'Martelo Lucano', 'lucano', 'impacto', 'mao', { peso: 4, alcance: 1, municao: 0, dano: 46, precisao: 55, variante: 'martelo' });
armPair('FLC-01', 'Rifle Falcão', 'falcao', 'tiro', 'mao', { peso: 2, alcance: 8, municao: 0, dano: 26, precisao: 85 });
armPair('FLC-02', 'Asa-lâmina Falcão', 'falcao', 'lamina', 'antebraco', { peso: 2, alcance: 1, municao: 0, dano: 34, precisao: 75 });
armPair('LOB-01', 'Garra Lobo', 'lobo', 'lamina', 'mao', { peso: 3, alcance: 1, municao: 0, dano: 40, precisao: 70 });
armPair('LOB-02', 'Soco Lobo', 'lobo', 'impacto', 'mao', { peso: 3, alcance: 1, municao: 0, dano: 42, precisao: 65, variante: 'punho' });
armPair('DMN-01', 'Olho Demônio', 'demonio', 'optico', 'antebraco', { peso: 3, alcance: 8, municao: 0, dano: 36, precisao: 80 });
armPair('DMN-02', 'Foice Demônio', 'demonio', 'lamina', 'antebraco', { peso: 3, alcance: 1, municao: 0, dano: 42, precisao: 65 });
armPair('CVL-01', 'Espada Cavaleiro', 'cavaleiro', 'lamina', 'mao', { peso: 4, alcance: 1, municao: 0, dano: 50, precisao: 65 });
armPair('CVL-02', 'Manopla Cavaleiro', 'cavaleiro', 'impacto', 'mao', { peso: 5, alcance: 1, municao: 0, dano: 48, precisao: 60, variante: 'punho' });
armPair('HDR-01', 'Metralhadora Hidra', 'hidra', 'rajada', 'antebraco', { peso: 4, alcance: 4, municao: 0, dano: 10, precisao: 55 });
armPair('HDR-02', 'Ninho Hidra', 'hidra', 'explosivo', 'antebraco', { peso: 4, alcance: 6, municao: 6, dano: 30, precisao: 100 });

// Armas clássicas das 4 famílias concluídas (canhão, cone, defesa, suporte) e das 6 novas famílias visuais.
armPair('CRC-05', 'Canhão Couraça', 'couraceiro', 'canhao', 'antebraco', { peso: 5, alcance: 6, municao: 4, dano: 56, precisao: 65 });
armPair('CVL-03', 'Escudo Cavaleiro', 'cavaleiro', 'defesa', 'antebraco', { peso: 4, alcance: 0, municao: 0, dano: 0, precisao: 100 });
armPair('VSP-05', 'Reparador Vespa', 'vespa', 'suporte', 'antebraco', { peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 100 });

armPair('TBR-01', 'Canhão Hidro Tubarão', 'tubarao', 'canhao', 'antebraco', { peso: 4, alcance: 6, municao: 5, dano: 52, precisao: 70 });
armPair('TBR-02', 'Bocal Tubarão', 'tubarao', 'cone', 'mao', { peso: 3, alcance: 3, municao: 0, dano: 36, precisao: 85 });
armPair('ESC-01', 'Pinça Ferrão Escorpião', 'escorpiao', 'lamina', 'mao', { peso: 3, alcance: 1, municao: 0, dano: 46, precisao: 72 });
armPair('ESC-02', 'Sopro Ácido Escorpião', 'escorpiao', 'cone', 'mao', { peso: 3, alcance: 2, municao: 0, dano: 38, precisao: 85 });
armPair('ARN-01', 'Rede Choque Aranha', 'aranha', 'cone', 'mao', { peso: 2, alcance: 3, municao: 0, dano: 30, precisao: 90 });
armPair('ARN-02', 'Radar Teia Aranha', 'aranha', 'suporte', 'antebraco', { peso: 2, alcance: 0, municao: 0, dano: 0, precisao: 100 });
armPair('TRT-01', 'Escudo Casco Tartaruga', 'tartaruga', 'defesa', 'antebraco', { peso: 5, alcance: 0, municao: 0, dano: 0, precisao: 100 });
armPair('TRT-02', 'Canhão Fortaleza Tartaruga', 'tartaruga', 'canhao', 'antebraco', { peso: 5, alcance: 7, municao: 4, dano: 58, precisao: 62 });
armPair('DRG-01', 'Lança-Chamas Dragão', 'dragao', 'cone', 'mao', { peso: 4, alcance: 3, municao: 0, dano: 44, precisao: 82 });
armPair('DRG-02', 'Canhão Plasma Dragão', 'dragao', 'canhao', 'antebraco', { peso: 4, alcance: 6, municao: 4, dano: 54, precisao: 68 });
armPair('NNJ-01', 'Katana Ninja', 'ninja', 'lamina', 'mao', { peso: 2, alcance: 2, municao: 0, dano: 44, precisao: 82 });
armPair('NNJ-02', 'Sensor Sombra Ninja', 'ninja', 'suporte', 'antebraco', { peso: 1, alcance: 0, municao: 0, dano: 0, precisao: 100 });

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

/** Corpo completo de uma família: cabeça, tronco, as duas pernas e as costas. */
function bodySet(
  code: string,
  familia: VisualFamily,
  nomes: { readonly cabeca: string; readonly tronco: string; readonly perna: string; readonly costas: string },
  peso: { readonly cabeca: number; readonly tronco: number; readonly perna: number; readonly costas: number },
): void {
  const base = { familia, categoria: 'nenhuma', montagem: 'nenhuma', alcance: 0, municao: 0, dano: 0, precisao: 0 } as const;
  BODY_MODELS.push({ id: `${code}-CB`, nome: nomes.cabeca, encaixe: 'cabeca', peso: peso.cabeca, ...base });
  BODY_MODELS.push({ id: `${code}-TR`, nome: nomes.tronco, encaixe: 'tronco', peso: peso.tronco, ...base });
  BODY_MODELS.push({ id: `${code}-PD`, nome: nomes.perna, encaixe: 'pernaDireita', peso: peso.perna, ...base });
  BODY_MODELS.push({ id: `${code}-PE`, nome: nomes.perna, encaixe: 'pernaEsquerda', peso: peso.perna, ...base });
  BODY_MODELS.push({ id: `${code}-AC`, nome: nomes.costas, encaixe: 'acessorio', peso: peso.costas, ...base });
}

/** Par de pernas com outra locomoção, para uma família que já tem corpo completo. */
function legPair(code: string, nome: string, familia: VisualFamily, locomocao: Locomotion, peso: number): void {
  const base = { nome, familia, locomocao, peso, categoria: 'nenhuma', montagem: 'nenhuma', alcance: 0, municao: 0, dano: 0, precisao: 0 } as const;
  BODY_MODELS.push({ id: `${code}-PD`, encaixe: 'pernaDireita', ...base });
  BODY_MODELS.push({ id: `${code}-PE`, encaixe: 'pernaEsquerda', ...base });
}

bodySet('BSR', 'besouro', { cabeca: 'Elmo Besouro', tronco: 'Tórax Besouro', perna: 'Perna Besouro', costas: 'Élitro Besouro' }, { cabeca: 4, tronco: 5, perna: 4, costas: 4 });
bodySet('LCN', 'lucano', { cabeca: 'Elmo Lucano', tronco: 'Tórax Lucano', perna: 'Perna Lucano', costas: 'Élitro Lucano' }, { cabeca: 3, tronco: 3, perna: 3, costas: 2 });
bodySet('FLC', 'falcao', { cabeca: 'Elmo Falcão', tronco: 'Tórax Falcão', perna: 'Perna Falcão', costas: 'Asas Falcão' }, { cabeca: 1, tronco: 2, perna: 1, costas: 1 });
bodySet('LOB', 'lobo', { cabeca: 'Elmo Lobo', tronco: 'Tórax Lobo', perna: 'Perna Lobo', costas: 'Cauda Lobo' }, { cabeca: 2, tronco: 3, perna: 2, costas: 2 });
bodySet('DMN', 'demonio', { cabeca: 'Elmo Demônio', tronco: 'Tórax Demônio', perna: 'Perna Demônio', costas: 'Asas Demônio' }, { cabeca: 2, tronco: 3, perna: 2, costas: 2 });
bodySet('CVL', 'cavaleiro', { cabeca: 'Elmo Cavaleiro', tronco: 'Peitoral Cavaleiro', perna: 'Grevas Cavaleiro', costas: 'Capa Cavaleiro' }, { cabeca: 4, tronco: 4, perna: 4, costas: 3 });
bodySet('HDR', 'hidra', { cabeca: 'Cabeças Hidra', tronco: 'Tórax Hidra', perna: 'Perna Hidra', costas: 'Cauda Hidra' }, { cabeca: 3, tronco: 4, perna: 4, costas: 3 });

// 6 novas famílias visuais do roadmap: Tubarão, Escorpião, Aranha, Tartaruga, Dragão e Ninja.
bodySet('TBR', 'tubarao', { cabeca: 'Elmo Tubarão', tronco: 'Tórax Tubarão', perna: 'Perna Tubarão', costas: 'Barbatana Tubarão' }, { cabeca: 3, tronco: 4, perna: 3, costas: 3 });
bodySet('ESC', 'escorpiao', { cabeca: 'Elmo Escorpião', tronco: 'Carapaça Escorpião', perna: 'Perna Escorpião', costas: 'Ferrão Escorpião' }, { cabeca: 3, tronco: 4, perna: 3, costas: 3 });
bodySet('ARN', 'aranha', { cabeca: 'Elmo Aranha', tronco: 'Tórax Aranha', perna: 'Perna Aranha', costas: 'Patas Dorsais Aranha' }, { cabeca: 2, tronco: 2, perna: 2, costas: 2 });
bodySet('TRT', 'tartaruga', { cabeca: 'Elmo Tartaruga', tronco: 'Couraça Tartaruga', perna: 'Perna Tartaruga', costas: 'Casco Tartaruga' }, { cabeca: 4, tronco: 5, perna: 5, costas: 5 });
bodySet('DRG', 'dragao', { cabeca: 'Elmo Dragão', tronco: 'Peitoral Dragão', perna: 'Perna Dragão', costas: 'Asas Dragão' }, { cabeca: 3, tronco: 4, perna: 3, costas: 4 });
bodySet('NNJ', 'ninja', { cabeca: 'Elmo Ninja', tronco: 'Tórax Ninja', perna: 'Perna Ninja', costas: 'Cachecol Ninja' }, { cabeca: 1, tronco: 2, perna: 1, costas: 1 });

// Locomoções das referências do Medarot R: tanque (TND), rodas (DGI, KKG), flutuante (Airy Ram, ONF) e inseto (Gairot).
legPair('CRC-ES', 'Esteira Couraça', 'couraceiro', 'esteira', 5);
legPair('BSR-ES', 'Esteira Besouro', 'besouro', 'esteira', 5);
legPair('TRT-ES', 'Esteira Tartaruga', 'tartaruga', 'esteira', 5);
legPair('LOB-RD', 'Rodas Lobo', 'lobo', 'rodas', 2);
legPair('CVL-RD', 'Rodas Cavaleiro', 'cavaleiro', 'rodas', 3);
legPair('FLC-FL', 'Propulsor Falcão', 'falcao', 'flutuante', 1);
legPair('DMN-FL', 'Propulsor Demônio', 'demonio', 'flutuante', 2);
legPair('TBR-FL', 'Hidro-Jato Tubarão', 'tubarao', 'flutuante', 2);
legPair('LCN-MP', 'Patas Lucano', 'lucano', 'multipernas', 3);
legPair('HDR-MP', 'Patas Hidra', 'hidra', 'multipernas', 4);
legPair('ESC-MP', 'Patas Escorpião', 'escorpiao', 'multipernas', 3);
legPair('ARN-MP', 'Patas Aranha', 'aranha', 'multipernas', 2);

// Armas de cabeça (explosivo leve, óptico no visor, suporte radar) e armas de costas/ombro (canhão, mísseis, óptico, defesa, suporte).
BODY_MODELS.push(
  { id: 'BSR-CB-MS', nome: 'Elmo Míssil Besouro', encaixe: 'cabeca', familia: 'besouro', categoria: 'explosivo', montagem: 'cabeca', peso: 4, alcance: 6, municao: 4, dano: 34, precisao: 100 },
  { id: 'DMN-CB-OP', nome: 'Elmo Laser Demônio', encaixe: 'cabeca', familia: 'demonio', categoria: 'optico', montagem: 'cabeca', peso: 3, alcance: 8, municao: 0, dano: 38, precisao: 82 },
  { id: 'ARN-CB-SP', nome: 'Elmo Radar Aranha', encaixe: 'cabeca', familia: 'aranha', categoria: 'suporte', montagem: 'cabeca', peso: 2, alcance: 0, municao: 0, dano: 0, precisao: 100 },
  { id: 'CRC-AC-CN', nome: 'Canhão de Ombro Couraça', encaixe: 'acessorio', familia: 'couraceiro', categoria: 'canhao', montagem: 'ombro', peso: 5, alcance: 7, municao: 4, dano: 56, precisao: 68 },
  { id: 'DRG-AC-MS', nome: 'Casulo Dorsal Dragão', encaixe: 'acessorio', familia: 'dragao', categoria: 'explosivo', montagem: 'ombro', peso: 4, alcance: 7, municao: 6, dano: 40, precisao: 100 },
  { id: 'FLC-AC-OP', nome: 'Laser Dorsal Falcão', encaixe: 'acessorio', familia: 'falcao', categoria: 'optico', montagem: 'ombro', peso: 2, alcance: 9, municao: 0, dano: 36, precisao: 84 },
  { id: 'TRT-AC-DF', nome: 'Escudo Dorsal Tartaruga', encaixe: 'acessorio', familia: 'tartaruga', categoria: 'defesa', montagem: 'ombro', peso: 5, alcance: 0, municao: 0, dano: 0, precisao: 100 },
  { id: 'NNJ-AC-SP', nome: 'Drone Radar Ninja', encaixe: 'acessorio', familia: 'ninja', categoria: 'suporte', montagem: 'ombro', peso: 2, alcance: 0, municao: 0, dano: 0, precisao: 100 },
);

export const PART_MODELS: readonly PartModel[] = [...ARM_MODELS, ...BODY_MODELS];

export function findModel(id: string): PartModel | undefined {
  return PART_MODELS.find((model) => model.id === id);
}

export function modelsFor(slot: SlotId): PartModel[] {
  return PART_MODELS.filter((model) => model.encaixe === slot);
}
