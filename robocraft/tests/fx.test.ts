import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SlotId } from '../src/model/contract.ts';
import {
  computeSlotDiff,
  createShockwave,
  createSlotAnimations,
  easeOutBack,
  ParticlePool,
  sampleSlotAnimation,
  stepShockwave,
  stepSlotAnimations,
  triggerShockwave,
} from '../src/viewer/fx.ts';

const ALL_SLOTS: Record<SlotId, string> = {
  cabeca: 'h1',
  tronco: 't1',
  bracoDireito: 'bd1',
  bracoEsquerdo: 'be1',
  pernaDireita: 'pd1',
  pernaEsquerda: 'pe1',
  acessorio: 'ac1',
};

test('diff de encaixes distingue troca pontual, montagem completa e alteração sem troca de peça', () => {
  // Primeiro carregamento não dispara pulo.
  assert.equal(computeSlotDiff({}, ALL_SLOTS).mode, 'none');
  // Mesmos hashes (ex.: mudou cor ou shader): sem animação.
  assert.equal(computeSlotDiff(ALL_SLOTS, { ...ALL_SLOTS }).mode, 'none');
  // Troca de 1 peça (cabeça) ou par de pernas (2 peças): modo swap só nas alteradas.
  const swapHead = computeSlotDiff(ALL_SLOTS, { ...ALL_SLOTS, cabeca: 'h2' });
  assert.equal(swapHead.mode, 'swap');
  assert.deepEqual(swapHead.changed, ['cabeca']);
  const swapLegs = computeSlotDiff(ALL_SLOTS, { ...ALL_SLOTS, pernaDireita: 'pd2', pernaEsquerda: 'pe2' });
  assert.equal(swapLegs.mode, 'swap');
  assert.equal(swapLegs.changed.length, 2);
  // Botão Aleatório / troca de família (3+ peças): modo assemble coreografado.
  const full = computeSlotDiff(ALL_SLOTS, {
    cabeca: 'h9',
    tronco: 't9',
    bracoDireito: 'bd9',
    bracoEsquerdo: 'be9',
    pernaDireita: 'pd9',
    pernaEsquerda: 'pe9',
    acessorio: 'ac9',
  });
  assert.equal(full.mode, 'assemble');
  assert.equal(full.changed.length, 7);
});

test('animação de entrada tem leve overshoot e termina exatamente na pose de repouso', () => {
  assert.equal(easeOutBack(0), 0);
  assert.equal(easeOutBack(1), 1);
  assert.ok(easeOutBack(0.72) > 1, 'overshoot suave no encaixe');

  const anims = createSlotAnimations('assemble', ['pernaDireita', 'tronco', 'cabeca']);
  // Pernas entram antes do tronco, que entra antes da cabeça.
  assert.ok((anims[0]?.delay ?? 0) < (anims[1]?.delay ?? 0));
  assert.ok((anims[1]?.delay ?? 0) < (anims[2]?.delay ?? 0));

  // No início a cabeça está deslocada para cima.
  const head = anims[2]!;
  const start = sampleSlotAnimation(head);
  assert.ok(start.offset[1] > 0.25);
  assert.equal(start.done, false);

  // Após avançar 1,2 s, todas as peças estão 100% travadas em [0,0,0] e escala 1.
  for (let i = 0; i < 40; i += 1) stepSlotAnimations(anims, 0.03);
  for (const a of anims) {
    const end = sampleSlotAnimation(a);
    assert.deepEqual(end.offset, [0, 0, 0]);
    assert.equal(end.scaleFactor, 1);
    assert.equal(end.rotY, 0);
    assert.equal(end.done, true);
  }
});

test('pool de partículas emite faíscas, respeita o chão e apaga tudo ao final da vida', () => {
  const pool = new ParticlePool(64);
  pool.burst({
    origin: [0, 1.2, 0],
    count: 30,
    spread: 0.2,
    speedMin: 0.5,
    speedMax: 1.5,
    primaryRgb: [0.1, 0.9, 0.8],
    secondaryRgb: [1, 0.7, 0.2],
  });
  assert.equal(pool.activeCount, 30);
  assert.equal(pool.step(0.03), true);
  assert.ok(pool.activeCount > 0);
  // Nenhuma partícula ativa afunda abaixo do piso (y >= 0.015).
  for (let i = 0; i < 30; i += 1) {
    const y = pool.positions[i * 3 + 1] ?? 0;
    assert.ok(y >= 0.015 || y === -999, `partícula ${i} em y=${y}`);
  }
  // Após 2 segundos todas as partículas expiraram.
  for (let i = 0; i < 60; i += 1) pool.step(0.04);
  assert.equal(pool.activeCount, 0);
});

test('onda de choque expande e desaparece suavemente', () => {
  const wave = createShockwave();
  triggerShockwave(wave, [0, 0.012, 0], 1.2, '#14b8a6');
  const mid = stepShockwave(wave, 0.15);
  assert.equal(mid.active, true);
  assert.ok(mid.scale > 0.3 && mid.opacity > 0.1);
  for (let i = 0; i < 20; i += 1) stepShockwave(wave, 0.04);
  const end = stepShockwave(wave, 0.04);
  assert.equal(end.active, false);
  assert.equal(end.opacity, 0);
});
