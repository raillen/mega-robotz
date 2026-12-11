import assert from 'node:assert/strict';
import test from 'node:test';

import { exportRobotGlb } from '../src/export/glb.ts';
import { buildRobot, ROBOT_TRIANGLE_BUDGET, rollRobot } from '../src/generators/robot.ts';
import { DEFAULT_APPEARANCE, PRESET_PALETTES, partPalette, resolveAppearance } from '../src/model/appearance.ts';
import { SLOT_IDS, VISUAL_FAMILIES } from '../src/model/contract.ts';
import { MOTIFS } from '../src/model/motifs.ts';
import { parseRecipe, serializeRecipe } from '../src/studio/recipe-io.ts';
import { createStudio, familyRecipe, hslToHex } from '../src/studio/studio.ts';

function readGlbJson(bytes: Uint8Array): { nodes: { name: string; scale?: number[] }[]; materials: { name: string }[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

test('aparência: valores fora da faixa e cores inválidas são limpos', () => {
  const a = resolveAppearance({
    modoCores: 'xadrez' as never,
    acabamento: 'cromado' as never,
    proporcoes: { altura: 9, ombros: 0.1, membros: Number.NaN, cabeca: 1.1 },
    cores: { placa: '#ff0000', acento: 'vermelho' },
  });
  assert.equal(a.modoCores, 'por_peca');
  assert.equal(a.acabamento, 'acetinado');
  assert.deepEqual(a.proporcoes, { altura: 1.6, pernas: 1, tronco: 1, bracos: 1, cabeca: 1.1, ombros: 0.75, membros: 1 });
  assert.deepEqual(a.cores, { placa: '#FF0000' });
});

test('aparência: cor única usa a família da cabeça; cor do encaixe vence a do robô', () => {
  const base = { ...DEFAULT_APPEARANCE, modoCores: 'unica' as const };
  assert.deepEqual(partPalette(base, 'pernaEsquerda', 'lobo', 'vespa'), MOTIFS.vespa.paleta);
  const custom = resolveAppearance({ cores: { placa: '#111111' }, coresPorEncaixe: { pernaEsquerda: { placa: '#222222' } } });
  assert.equal(partPalette(custom, 'pernaEsquerda', 'lobo', 'vespa').placa, '#222222');
  assert.equal(partPalette(custom, 'tronco', 'lobo', 'vespa').placa, '#111111');
});

test('proporções mudam o hash do robô e saem como escala no GLB, sem mudar a peça', () => {
  const recipe = rollRobot('proporcao');
  const normal = buildRobot(recipe);
  const tall = buildRobot({ ...recipe, aparencia: { proporcoes: { altura: 1.15, ombros: 1, membros: 1.2, cabeca: 1 } } });
  assert.notEqual(normal.hash, tall.hash);
  for (const slot of SLOT_IDS) {
    const a = normal.parts.find((p) => p.slot === slot);
    const b = tall.parts.find((p) => p.slot === slot);
    assert.equal(a?.part.hash, b?.part.hash, `a peça ${slot} não muda`);
  }
  const json = readGlbJson(exportRobotGlb(tall));
  assert.ok(json.nodes.some((n) => Array.isArray(n.scale)), 'algum nó leva escala');
  assert.equal(tall.diagnostics.length, 0);
});

test('cada cor vira um material com o nome da região e o hex', () => {
  const recipe = rollRobot('cores');
  const robot = buildRobot({ ...recipe, aparencia: { cores: { placa: '#123456' } } });
  const json = readGlbJson(exportRobotGlb(robot));
  assert.ok(json.materials.some((m) => m.name === 'placa:#123456'));
});

test('estúdio: desfazer e refazer voltam exatamente a receita', () => {
  const studio = createStudio('estudio');
  const first = studio.state().recipe;
  assert.equal(studio.dispatch({ type: 'cores.definir', regiao: 'placa', cor: '#00ff00' }).ok, true);
  assert.equal(studio.robot().parts[0]?.palette.placa, '#00FF00');
  assert.equal(studio.undo(), true);
  assert.deepEqual(studio.state().recipe, first);
  assert.equal(studio.redo(), true);
  assert.equal(studio.state().recipe.aparencia?.cores?.placa, '#00FF00');
});

test('estúdio: arrastar um controle vira um passo só no histórico', () => {
  const studio = createStudio('arrasto');
  for (const valor of [1.02, 1.05, 1.08, 1.1]) studio.dispatch({ type: 'proporcao.definir', chave: 'altura', valor }, { mergeKey: 'altura' });
  assert.equal(studio.state().recipe.aparencia?.proporcoes?.altura, 1.1);
  studio.undo();
  assert.equal(studio.state().recipe.aparencia?.proporcoes?.altura, 1);
  assert.equal(studio.canUndo(), false);
});

test('estúdio: o Aleatório respeita as peças travadas e mantém as cores', () => {
  const studio = createStudio('trava');
  studio.dispatch({ type: 'cores.paleta', paleta: PRESET_PALETTES[0]!.paleta });
  const head = studio.state().recipe.pecas.cabeca;
  studio.dispatch({ type: 'peca.travar', slot: 'cabeca', travada: true });
  for (let i = 0; i < 5; i += 1) studio.dispatch({ type: 'robo.proximaSeed' });
  assert.deepEqual(studio.state().recipe.pecas.cabeca, head);
  assert.deepEqual(studio.state().recipe.aparencia?.cores, PRESET_PALETTES[0]!.paleta);
});

test('estúdio: comando inválido não entra no histórico', () => {
  const studio = createStudio('invalido');
  const result = studio.dispatch({ type: 'peca.trocar', slot: 'cabeca', modelo: 'nao-existe' });
  assert.equal(result.ok, false);
  assert.equal(studio.canUndo(), false);
  assert.equal(studio.dispatch({ type: 'cores.definir', regiao: 'placa', cor: 'azul' }).ok, false);
});

test('estúdio: trocar a peça de um encaixe e sortear só um encaixe', () => {
  const studio = createStudio('peca');
  const before = studio.state().recipe;
  studio.dispatch({ type: 'peca.sortear', slot: 'pernaEsquerda' });
  const after = studio.state().recipe;
  assert.notEqual(after.pecas.pernaEsquerda.modelo, before.pecas.pernaEsquerda.modelo);
  // As pernas andam em par: a direita acompanha a esquerda.
  assert.equal(after.pecas.pernaDireita.modelo, after.pecas.pernaEsquerda.modelo.replace(/-PE$/, '-PD'));
  for (const slot of SLOT_IDS.filter((s) => !s.startsWith('perna'))) assert.deepEqual(after.pecas[slot], before.pecas[slot]);
});

test('toda família tem um robô de vitrine válido e dentro do orçamento', () => {
  for (const familia of VISUAL_FAMILIES) {
    const robot = buildRobot(familyRecipe(familia, 'vitrine'));
    assert.equal(robot.diagnostics.length, 0, familia);
    assert.ok(robot.triangleCount <= ROBOT_TRIANGLE_BUDGET, familia);
  }
});

test('cores sorteadas são sempre hex válidos', () => {
  const studio = createStudio('sorteio');
  for (let i = 0; i < 20; i += 1) {
    studio.dispatch({ type: 'cores.sortear', seed: `s${i}` });
    for (const cor of Object.values(studio.state().recipe.aparencia?.cores ?? {})) assert.match(cor, /^#[0-9A-F]{6}$/);
  }
  assert.equal(hslToHex(0, 1, 0.5), '#FF0000');
});

test('receita: salvar e abrir devolve o mesmo robô', () => {
  const studio = createStudio('arquivo');
  studio.dispatch({ type: 'acabamento.definir', acabamento: 'metalico' });
  studio.dispatch({ type: 'proporcao.definir', chave: 'ombros', valor: 1.15 });
  const parsed = parseRecipe(serializeRecipe(studio.state().recipe));
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.recipe);
  assert.equal(buildRobot(parsed.recipe).hash, studio.robot().hash);
});

test('receita: arquivo ruim volta com erro legível', () => {
  assert.deepEqual(parseRecipe('{').errors, ['O arquivo não é um JSON válido.']);
  const recipe = JSON.parse(serializeRecipe(rollRobot('x')));
  recipe.pecas.cabeca.modelo = 'cabeca-que-nao-existe';
  delete recipe.pecas.pernaEsquerda;
  const parsed = parseRecipe(JSON.stringify(recipe));
  assert.equal(parsed.recipe, null);
  assert.equal(parsed.errors.length, 2);
});
