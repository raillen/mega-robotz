// Sistema de drop em combate (Roadmap item 9):
// quando um robô inimigo é derrotado, sorteia deterministicamente uma das 7 peças dele;
// a peça mais danificada em batalha pesa o dobro (×2), e o jogador recebe uma cópia exata
// da receita da peça (mesmo modelo, seed, raridade e gerador), marcada com a origem do combate.

import { createComponentRng } from '../core/random/prng.ts';
import { GENERATOR_VERSION } from '../generators/part.ts';
import type { RobotRecipe } from '../generators/robot.ts';
import { SLOT_IDS, type PartRecipe, type SlotId } from './contract.ts';

export type CombatDamageMap = Readonly<Partial<Record<SlotId, number>>>;

export interface SlotDropWeight {
  readonly slot: SlotId;
  readonly damage: number;
  readonly weight: number;
  readonly probability: number;
  readonly mostDamaged: boolean;
}

export interface CombatDropResult {
  readonly slot: SlotId;
  /** Cópia exata da receita da peça derrotada, com `origem` preenchida para rastreio do drop. */
  readonly droppedPart: PartRecipe;
  readonly mostDamagedSlot: SlotId | null;
  readonly weights: readonly SlotDropWeight[];
  readonly totalWeight: number;
}

function sanitizeDamage(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, raw);
}

/**
 * Calcula a tabela de pesos de drop para os 7 encaixes.
 * Regra do contrato: cada peça começa com peso 1; a peça que recebeu mais dano (> 0)
 * pesa o dobro (peso 2). Em empate de dano máximo, o primeiro encaixe na ordem canônica recebe ×2.
 */
export function computeDropWeights(damageBySlot: CombatDamageMap = {}): {
  readonly weights: readonly SlotDropWeight[];
  readonly mostDamagedSlot: SlotId | null;
  readonly totalWeight: number;
} {
  let maxDamage = 0;
  let mostDamagedSlot: SlotId | null = null;
  const sanitized: Record<SlotId, number> = {
    cabeca: 0,
    tronco: 0,
    bracoDireito: 0,
    bracoEsquerdo: 0,
    pernaDireita: 0,
    pernaEsquerda: 0,
    acessorio: 0,
  };

  for (const slot of SLOT_IDS) {
    const dmg = sanitizeDamage(damageBySlot[slot]);
    sanitized[slot] = dmg;
    if (dmg > maxDamage) {
      maxDamage = dmg;
      mostDamagedSlot = slot;
    }
  }

  const rawWeights = SLOT_IDS.map((slot) => {
    const mostDamaged = mostDamagedSlot === slot && maxDamage > 0;
    return {
      slot,
      damage: sanitized[slot],
      weight: mostDamaged ? 2 : 1,
      mostDamaged,
    };
  });
  const totalWeight = rawWeights.reduce((acc, item) => acc + item.weight, 0);
  const weights: SlotDropWeight[] = rawWeights.map((item) => ({
    ...item,
    probability: item.weight / totalWeight,
  }));

  return { weights, mostDamagedSlot, totalWeight };
}

/**
 * Sorteia deterministicamente a peça dropada de um robô derrotado.
 * A peça mais danificada pesa ×2 e a receita retornada preserva exatamente modelo, seed e raridade.
 */
export function rollCombatDrop(
  defeated: RobotRecipe,
  damageBySlot: CombatDamageMap = {},
  seed = 'combate-1',
): CombatDropResult {
  const { weights, mostDamagedSlot, totalWeight } = computeDropWeights(damageBySlot);
  const rng = createComponentRng(seed, 'combate', GENERATOR_VERSION, `drop:${defeated.nome}`);
  const roll = rng.nextFloat() * totalWeight;

  let acc = 0;
  let chosen: SlotId = SLOT_IDS[0];
  for (const item of weights) {
    acc += item.weight;
    if (roll < acc) {
      chosen = item.slot;
      break;
    }
  }

  const original = defeated.pecas[chosen];
  const droppedPart: PartRecipe = {
    ...original,
    origem: `drop:${defeated.nome}`,
  };

  return {
    slot: chosen,
    droppedPart,
    mostDamagedSlot,
    weights,
    totalWeight,
  };
}
