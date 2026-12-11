import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PART_MODELS, findModel } from '../src/model/catalog.ts';
import { CHASSIS, ROBOT_HEIGHT, boundsInside, boundsOverlap, headHeight, slotEnvelope, slotEnvelopeWorld } from '../src/model/chassis.ts';
import { CHASSIS_IDS, RARITIES, SLOT_IDS, type PartRecipe } from '../src/model/contract.ts';
import { requiredPointIds } from '../src/model/weapons.ts';
import { generatePart, TRIANGLE_BUDGET } from '../src/generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot } from '../src/generators/robot.ts';

const SEEDS = ['48213', 'abc', 'robo-7', 'seed-ffff0000'];

function mustModel(id: string) {
  const model = findModel(id);
  assert.ok(model, `modelo ${id} existe`);
  return model;
}

test('proporção: o robô tem entre 5,5 e 6 cabeças de altura (mais alto que chibi)', () => {
  const heads = ROBOT_HEIGHT / headHeight();
  assert.ok(heads >= 5.5 && heads <= 6, `proporção ${heads.toFixed(2)}`);
});

test('os envelopes dos 7 encaixes não se sobrepõem, nas duas armações', () => {
  for (const id of CHASSIS_IDS) {
    const chassis = CHASSIS[id];
    for (let i = 0; i < SLOT_IDS.length; i += 1) {
      for (let j = i + 1; j < SLOT_IDS.length; j += 1) {
        const a = SLOT_IDS[i];
        const b = SLOT_IDS[j];
        if (!a || !b) continue;
        assert.equal(boundsOverlap(slotEnvelopeWorld(a, chassis), slotEnvelopeWorld(b, chassis)), false, `${id}: ${a} × ${b}`);
      }
    }
  }
});

test('toda peça da tabela, em toda raridade e armação, cabe no envelope, tem seus pontos e respeita o orçamento', () => {
  for (const chassisId of CHASSIS_IDS) {
    const chassis = CHASSIS[chassisId];
    for (const model of PART_MODELS) {
      for (const rarity of RARITIES) {
        for (const seed of SEEDS) {
          const recipe = recipeFromModel(model, seed, rarity);
          const { part, diagnostics } = generatePart(recipe, chassis);
          const label = `${model.id}/${rarity}/${seed}/${chassisId}`;
          assert.deepEqual(diagnostics, [], `${label}: ${diagnostics.map((d) => d.message).join(' | ')}`);
          assert.ok(part, label);
          assert.ok(boundsInside(part.bounds, slotEnvelope(model.encaixe, chassis)), `${label} fora do envelope`);
          assert.ok(part.triangleCount <= TRIANGLE_BUDGET[model.encaixe], `${label}: ${part.triangleCount} triângulos`);
          if (model.categoria !== 'nenhuma') {
            const ids = new Set(part.points.map((p) => p.id));
            for (const id of requiredPointIds(model.categoria, model.municao || 4)) assert.ok(ids.has(id), `${label} sem ${id}`);
          }
        }
      }
    }
  }
});

test('determinismo: mesma receita, mesmo hash; seed diferente, forma diferente', () => {
  const model = mustModel('VSP-03-BD');
  const a = generatePart(recipeFromModel(model, '48213', 'rara'), CHASSIS.larga).part;
  const b = generatePart(recipeFromModel(model, '48213', 'rara'), CHASSIS.larga).part;
  const c = generatePart(recipeFromModel(model, '48214', 'rara'), CHASSIS.larga).part;
  assert.ok(a && b && c);
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
});

test('munição vira número de tubos: 6 mísseis = 6 pontos tubo_missil', () => {
  const model = mustModel('VSP-03-BD');
  const part = generatePart(recipeFromModel(model, 'x', 'comum'), CHASSIS.larga).part;
  assert.ok(part);
  const tubes = part.points.filter((p) => p.id.startsWith('tubo_missil_'));
  assert.equal(tubes.length, 6);
});

test('raridade aumenta o detalhe sem mudar a família de forma', () => {
  const model = mustModel('CRC-04-BD');
  const comum = generatePart(recipeFromModel(model, 's', 'comum'), CHASSIS.larga).part;
  const lendaria = generatePart(recipeFromModel(model, 's', 'lendaria'), CHASSIS.larga).part;
  assert.ok(comum && lendaria);
  assert.ok(lendaria.triangleCount > comum.triangleCount);
  assert.ok(lendaria.regions.emissivo, 'lendária tem faixa emissiva');
});

test('braço direito é o espelho do esquerdo: fica do lado -X e a arma aponta para baixo', () => {
  const right = generatePart(recipeFromModel(mustModel('CRC-02-BD'), 'k', 'rara'), CHASSIS.larga).part;
  const left = generatePart(recipeFromModel(mustModel('CRC-02-BE'), 'k', 'rara'), CHASSIS.larga).part;
  assert.ok(right && left);
  assert.ok(right.bounds.max[0] < 0.07 && right.bounds.min[0] < -0.1);
  assert.ok(left.bounds.min[0] > -0.07 && left.bounds.max[0] > 0.1);
  const muzzleR = right.points.find((p) => p.id === 'saida_disparo');
  const muzzleL = left.points.find((p) => p.id === 'saida_disparo');
  assert.ok(muzzleR && muzzleL);
  assert.ok(Math.abs(muzzleR.position[0] + muzzleL.position[0]) < 1e-9, 'posições espelhadas');
  assert.deepEqual(muzzleR.direction, [-0, -1, 0]);
});

test('famílias ainda sem gerador e montagens erradas viram diagnóstico em pt-BR, não exceção', () => {
  const base = recipeFromModel(mustModel('CRC-02-BD'), 's', 'comum');
  const semGerador: PartRecipe = { ...base, categoria: 'rajada', montagem: 'antebraco' };
  const r1 = generatePart(semGerador, CHASSIS.larga);
  assert.equal(r1.part, undefined);
  assert.ok(r1.diagnostics.some((d) => d.code === 'familia_sem_gerador'));

  const montagemErrada: PartRecipe = { ...base, montagem: 'ombro' };
  const r2 = generatePart(montagemErrada, CHASSIS.larga);
  assert.ok(r2.diagnostics.some((d) => d.code === 'montagem_invalida' && d.hint.includes('mao')));

  const modeloInexistente: PartRecipe = { ...base, modelo: 'XXX' };
  assert.ok(generatePart(modeloInexistente, CHASSIS.larga).diagnostics.some((d) => d.code === 'modelo_desconhecido'));
});

test('robô sorteado: 7 peças, sem erros, dentro do orçamento e reproduzível', () => {
  for (const seed of ['wild-1', 'wild-2', 'wild-3', 'wild-4', 'wild-5', 'wild-6', 'wild-7', 'wild-8']) {
    for (const chassi of CHASSIS_IDS) {
      const recipe = rollRobot(seed, chassi);
      const robot = buildRobot(recipe);
      assert.deepEqual(robot.diagnostics, [], `${seed}/${chassi}: ${robot.diagnostics.map((d) => d.message).join(' | ')}`);
      assert.equal(robot.parts.length, 7);
      assert.equal(buildRobot(rollRobot(seed, chassi)).hash, robot.hash);
    }
  }
});
