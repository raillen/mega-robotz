import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LOCOMOTIONS, PART_MODELS, findModel, modelsFor } from '../src/model/catalog.ts';
import { CHASSIS, ROBOT_HEIGHT, boundsInside, boundsOverlap, headHeight, slotEnvelope, slotEnvelopeWorld } from '../src/model/chassis.ts';
import { DEFAULT_PROPORTIONS, PROPORTION_RANGE, robotStature } from '../src/model/appearance.ts';
import { CHASSIS_IDS, RARITIES, SLOT_IDS, VISUAL_FAMILIES, type PartRecipe } from '../src/model/contract.ts';
import { MOTIFS } from '../src/model/motifs.ts';
import { requiredPointIds } from '../src/model/weapons.ts';
import { generatePart, TRIANGLE_BUDGET } from '../src/generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot } from '../src/generators/robot.ts';

const SEEDS = ['48213', 'abc', 'robo-7', 'seed-ffff0000'];

function mustModel(id: string) {
  const model = findModel(id);
  assert.ok(model, `modelo ${id} existe`);
  return model;
}

test('proporção: o robô padrão tem entre 5,5 e 6 cabeças de altura', () => {
  const heads = ROBOT_HEIGHT / headHeight();
  assert.ok(heads >= 5.5 && heads <= 6, `proporção ${heads.toFixed(2)}`);
  const stature = robotStature(DEFAULT_PROPORTIONS, CHASSIS.larga.sockets, headHeight());
  assert.ok(Math.abs(stature.height - ROBOT_HEIGHT) < 1e-9, `altura ${stature.height}`);
});

test('proporção livre: do brinquedo de 3 cabeças ao herói de 8, sempre com os pés no chão', () => {
  const low = (key: keyof typeof PROPORTION_RANGE) => PROPORTION_RANGE[key][0];
  const high = (key: keyof typeof PROPORTION_RANGE) => PROPORTION_RANGE[key][1];
  const chibi = { ...DEFAULT_PROPORTIONS, altura: low('altura'), pernas: low('pernas'), tronco: low('tronco'), cabeca: high('cabeca') };
  const heroi = { ...DEFAULT_PROPORTIONS, altura: high('altura'), pernas: high('pernas'), tronco: high('tronco'), cabeca: low('cabeca') };
  assert.ok(robotStature(chibi, CHASSIS.larga.sockets, headHeight()).heads <= 3, 'chega a 3 cabeças');
  assert.ok(robotStature(heroi, CHASSIS.larga.sockets, headHeight()).heads >= 8, 'chega a 8 cabeças');
  const recipe = rollRobot('altura-livre');
  for (const proporcoes of [chibi, heroi, DEFAULT_PROPORTIONS]) {
    const robot = buildRobot({ ...recipe, aparencia: { proporcoes } });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), []);
    for (const placed of robot.parts.filter((p) => p.slot.startsWith('perna'))) {
      const foot = placed.socket[1] + placed.part.bounds.min[1] * placed.scale[1];
      assert.ok(Math.abs(foot) < 0.012, `${placed.slot}: pé em ${foot.toFixed(3)}`);
    }
    const torso = robot.parts.find((p) => p.slot === 'tronco');
    const head = robot.parts.find((p) => p.slot === 'cabeca');
    assert.ok(torso && head);
    assert.ok(head.socket[1] >= torso.socket[1] + torso.part.bounds.max[1] * torso.scale[1] - 0.02, 'a cabeça fica em cima do tronco');
  }
});

test('locomoção: toda forma de andar tem par de pernas, encosta no chão e sobe até o quadril', () => {
  for (const locomocao of LOCOMOTIONS.filter((l) => l !== 'bipede')) {
    const right = modelsFor('pernaDireita').filter((m) => m.locomocao === locomocao);
    assert.ok(right.length > 0, `${locomocao} tem perna`);
    for (const model of right) {
      const pair = findModel(model.id.replace(/-PD$/, '-PE'));
      assert.equal(pair?.locomocao, locomocao, `${model.id} tem par`);
      for (const seed of SEEDS) {
        const { part, diagnostics } = generatePart(recipeFromModel(model, seed, 'comum'), CHASSIS.larga);
        assert.deepEqual(diagnostics.filter((d) => d.severity === 'erro'), [], model.id);
        assert.ok(part, model.id);
        assert.ok(Math.abs(part.bounds.min[1] + 0.95) < 0.012, `${model.id}: chão em ${part.bounds.min[1].toFixed(3)}`);
        assert.ok(part.bounds.max[1] > -0.06, `${model.id}: chega ao quadril`);
      }
    }
  }
});

test('robô sorteado: as duas pernas são sempre do mesmo modelo', () => {
  for (let i = 0; i < 60; i += 1) {
    const recipe = rollRobot(`pernas-${i}`);
    assert.equal(recipe.pecas.pernaEsquerda.modelo, recipe.pecas.pernaDireita.modelo.replace(/-PD$/, '-PE'), `semente ${i}`);
  }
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

test('montagens erradas e modelos desconhecidos viram diagnóstico em pt-BR, não exceção', () => {
  const base = recipeFromModel(mustModel('CRC-02-BD'), 's', 'comum');
  const encaixeErrado: PartRecipe = { ...base, encaixe: 'tronco', categoria: 'tiro', montagem: 'mao' };
  const r1 = generatePart(encaixeErrado, CHASSIS.larga);
  assert.equal(r1.part, undefined);
  assert.ok(r1.diagnostics.some((d) => d.code === 'encaixe_nao_aceita_arma'));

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

test('identidade: toda família tem motivo, corpo completo e pelo menos duas armas', () => {
  for (const familia of VISUAL_FAMILIES) {
    assert.equal(MOTIFS[familia].familia, familia);
    for (const slot of SLOT_IDS) {
      const count = modelsFor(slot).filter((m) => m.familia === familia).length;
      const isArm = slot === 'bracoDireito' || slot === 'bracoEsquerdo';
      assert.ok(count >= (isArm ? 2 : 1), `${familia} sem peça de ${slot}`);
    }
  }
});

test('identidade: cada família tem uma cabeça e umas costas com forma própria', () => {
  const heads = new Set<string>();
  const backs = new Set<string>();
  for (const familia of VISUAL_FAMILIES) {
    const head = modelsFor('cabeca').find((m) => m.familia === familia);
    const back = modelsFor('acessorio').find((m) => m.familia === familia);
    assert.ok(head && back);
    // Mesma seed e mesmo peso: só o motivo muda a forma.
    const h = generatePart(recipeFromModel({ ...head, peso: 3 }, 'igual', 'comum'), CHASSIS.larga).part;
    const b = generatePart(recipeFromModel({ ...back, peso: 3 }, 'igual', 'comum'), CHASSIS.larga).part;
    assert.ok(h && b);
    heads.add(h.hash);
    backs.add(b.hash);
  }
  assert.equal(heads.size, VISUAL_FAMILIES.length, 'duas famílias com a mesma cabeça');
  assert.equal(backs.size, VISUAL_FAMILIES.length, 'duas famílias com as mesmas costas');
});

test('coroa: chifre, pinças, orelhas e chifres curvos passam da linha da cabeça', () => {
  for (const id of ['BSR-CB', 'LCN-CB', 'LOB-CB', 'DMN-CB', 'FLC-CB']) {
    const part = generatePart(recipeFromModel(mustModel(id), 's', 'comum'), CHASSIS.larga).part;
    assert.ok(part);
    assert.ok(part.bounds.max[1] > 0.31, `${id} topo em ${part.bounds.max[1].toFixed(3)}`);
  }
});

test('hidra: duas cabeças, dois olhos', () => {
  const part = generatePart(recipeFromModel(mustModel('HDR-CB'), 's', 'rara'), CHASSIS.larga).part;
  assert.ok(part);
  const eyes = part.points.filter((p) => p.id === 'olho' || p.id === 'olho_2');
  assert.equal(eyes.length, 2);
  const [a, b] = eyes;
  assert.ok(a && b && a.position[0] < 0 && b.position[0] > 0, 'um olho de cada lado');
});

test('costas: cauda vai para trás, capa desce até o joelho, asas abrem para os lados', () => {
  const part = (id: string) => {
    const p = generatePart(recipeFromModel(mustModel(id), 's', 'comum'), CHASSIS.larga).part;
    assert.ok(p, id);
    return p;
  };
  assert.ok(part('LOB-AC').bounds.min[2] < -0.4, 'cauda');
  assert.ok(part('CVL-AC').bounds.min[1] < -0.6, 'capa');
  assert.ok(part('FLC-AC').bounds.max[0] > 0.25, 'asas de ave');
  assert.ok(part('DMN-AC').bounds.max[0] > 0.25, 'asas de morcego');
});

test('rajada e impacto: metralhadora com canos, punho, martelo e broca, cada um com seu ponto', () => {
  const gatling = generatePart(recipeFromModel(mustModel('BSR-01-BE'), 's', 'rara'), CHASSIS.larga).part;
  assert.ok(gatling);
  const muzzle = gatling.points.find((p) => p.id === 'saida_disparo');
  assert.ok(muzzle && muzzle.position[1] < -0.7, 'canos passam da mão');
  assert.ok(gatling.points.some((p) => p.id === 'mao'), 'a mão continua livre');

  for (const id of ['BSR-02-BE', 'LOB-02-BE', 'LCN-02-BE']) {
    const part = generatePart(recipeFromModel(mustModel(id), 's', 'rara'), CHASSIS.larga).part;
    assert.ok(part, id);
    assert.ok(part.points.some((p) => p.id === 'ponto_impacto'), `${id} sem ponto_impacto`);
    assert.ok(!part.points.some((p) => p.id === 'mao'), `${id} troca a mão pela arma`);
  }
  const hammer = generatePart(recipeFromModel(mustModel('LCN-02-BE'), 's', 'rara'), CHASSIS.larga).part;
  assert.deepEqual(hammer?.points.find((p) => p.id === 'ponto_impacto')?.direction, [0, 0, 1]);
});

test('robô sorteado: corpo de um motivo só e braço direito com a arma de assinatura', () => {
  for (let i = 0; i < 40; i += 1) {
    const recipe = rollRobot(`motivo-${i}`);
    const familia = recipe.pecas.cabeca.familia;
    for (const slot of ['tronco', 'pernaDireita', 'pernaEsquerda', 'acessorio', 'bracoDireito'] as const) {
      assert.equal(recipe.pecas[slot].familia, familia, `motivo-${i}: ${slot}`);
    }
  }
});
