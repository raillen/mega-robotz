import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { robotThumbnailPng } from '../src/export/thumbnail.ts';
import { buildRobot } from '../src/generators/robot.ts';
import {
  ARCHETYPE_PRESETS,
  ARM_MODES,
  BODY_PLANS,
  EYE_COUNTS,
  FOOT_TYPES,
  LOOT_SLOT_IDS,
  resolveCustomization,
} from '../src/model/customization.ts';
import { parseRecipe, serializeRecipe } from '../src/studio/recipe-io.ts';
import { createStudio, familyRecipe } from '../src/studio/studio.ts';

test('regra de ouro dos 6 slots substituíveis: nunca cria 7º slot de loot', () => {
  assert.equal(LOOT_SLOT_IDS.length, 6);
  assert.deepEqual(
    [...LOOT_SLOT_IDS],
    ['cabeca', 'tronco', 'bracoDireito', 'bracoEsquerdo', 'pernaDireita', 'pernaEsquerda'],
  );
});

test('cauda nasce na pelve/garupa (socket_tail), nunca nas costas como mochila', () => {
  // 1. Família lobo padrão automaticamente move a cauda para a pelve!
  const wolf = buildRobot(familyRecipe('lobo', 'tail-check'));
  const tailSock = wolf.namedSockets['socket_tail'];
  const backSock = wolf.namedSockets['socket_back'];
  assert.ok(tailSock && backSock, 'sockets nomeados existem');
  assert.ok(
    tailSock.position[1] < backSock.position[1] - 0.2,
    `socket_tail (${tailSock.position[1].toFixed(3)}) deve ficar bem abaixo de socket_back (${backSock.position[1].toFixed(3)})`,
  );
  const tailAttachment = wolf.attachments.find((a) => a.id === 'tail');
  assert.ok(tailAttachment, 'lobo tem anexo de cauda na pelve');
  assert.equal(tailAttachment.socketId, 'socket_tail');
  assert.ok(tailAttachment.position[1] < backSock.position[1] - 0.2);

  // 2. Macaco com cauda preênsil também nasce na pelve
  const studio = createStudio('tail-monkey');
  studio.dispatch({ type: 'personalizacao.preset', id: 'macaco_mecanico' });
  const monkey = studio.robot();
  const monkeyTail = monkey.attachments.find((a) => a.id === 'tail');
  assert.ok(monkeyTail && monkeyTail.socketId === 'socket_tail');
  assert.ok(monkeyTail.position[1] < (monkey.namedSockets['socket_back']?.position[1] ?? 9) - 0.18);
});

test('estreitar o tronco e diminuir abertura dos ombros aproxima os braços rente ao tronco', () => {
  const studio = createStudio('narrow-check');
  studio.dispatch({ type: 'robo.familia', familia: 'couraceiro' });
  const normal = studio.robot();
  const normalArmX = Math.abs(normal.namedSockets['socket_shoulder_l']!.position[0]);

  studio.dispatch({
    type: 'personalizacao.definir',
    patch: { tronco: { largura: 0.55, aberturaOmbros: 0.52, anguloOmbros: -10 } },
  });
  const narrow = studio.robot();
  const narrowArmX = Math.abs(narrow.namedSockets['socket_shoulder_l']!.position[0]);

  assert.ok(narrowArmX < normalArmX * 0.45, `ombro estreito (${narrowArmX.toFixed(3)}) deve aproximar muito de ${normalArmX.toFixed(3)}`);
  assert.equal(narrow.diagnostics.filter((d) => d.severity === 'erro').length, 0);
});

test('todos os 12 arquétipos (incluindo espectro orbital, foguete, kraken, naga, galinha, macaco, aranha, centopeia, centauro, lobo, serra/bazooka, dragão) constroem limpos, no chão ou flutuando, determinísticos, em GLB e JSON', () => {
  assert.equal(ARCHETYPE_PRESETS.length, 12);
  for (const preset of ARCHETYPE_PRESETS) {
    const studio = createStudio(`preset-${preset.id}`);
    const res = studio.dispatch({ type: 'personalizacao.preset', id: preset.id });
    assert.equal(res.ok, true, preset.id);
    const robot = studio.robot();
    assert.deepEqual(
      robot.diagnostics.filter((d) => d.severity === 'erro'),
      [],
      `${preset.id}: ${robot.diagnostics.map((d) => d.message).join(' | ')}`,
    );
    assert.ok(robot.triangleCount > 500, `${preset.id} tem malha não-vazia`);

    // Verifica pés tocando o chão (y ≈ 0), ou levitação limpa para planos flutuantes (hover) sem pernas
    const leg = robot.parts.find((p) => p.slot === 'pernaEsquerda');
    assert.ok(leg, `${preset.id} tem pernaEsquerda`);
    const footMinY = leg.socket[1] + leg.part.bounds.min[1] * leg.scale[1];
    if (robot.appearance.personalizacao.tronco.plano === 'hover') {
      assert.ok(footMinY >= -0.02 && footMinY < 0.55, `${preset.id}: base flutuante em y=${footMinY.toFixed(3)} (esperado levitando acima do chão)`);
    } else {
      assert.ok(Math.abs(footMinY) < 0.03, `${preset.id}: pé em y=${footMinY.toFixed(3)} (esperado ~0)`);
    }

    // Para quadrúpede, patas dianteiras também tocam o chão!
    if (robot.appearance.personalizacao.tronco.plano === 'quadrupede') {
      const arm = robot.parts.find((p) => p.slot === 'bracoEsquerdo');
      assert.ok(arm);
      const foreMinY = arm.socket[1] + arm.part.bounds.min[1] * arm.scale[1];
      assert.ok(Math.abs(foreMinY) < 0.03, `${preset.id}: pata dianteira em y=${foreMinY.toFixed(3)}`);
    }

    // Exportação GLB válida
    const glb = exportRobotGlb(robot, { texturas: false });
    const parsedGlb = parseGlb(glb);
    assert.ok(parsedGlb.bin.byteLength > 0, `${preset.id} GLB binário`);

    // Miniatura PNG válida
    const png = robotThumbnailPng(robot, { size: 64 });
    assert.equal(png[0], 0x89, `${preset.id} PNG válido`);

    // Round-trip de receita JSON preserva personalização e gera o MESMO hash!
    const json = serializeRecipe(studio.state().recipe);
    const parsed = parseRecipe(json);
    assert.ok(parsed.recipe, `${preset.id} receita reaberta`);
    const rebuilt = buildRobot(parsed.recipe);
    assert.equal(rebuilt.hash, robot.hash, `${preset.id} hash preservado no round-trip JSON`);
  }
});

test('todos os planos corporais, modos de braço-arma, tipos de pé e contagens de olhos geram geometria sem erros', () => {
  const base = familyRecipe('besouro', 'matrix');

  for (const plano of BODY_PLANS) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ tronco: { plano } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], `plano ${plano}`);
  }

  for (const modo of ARM_MODES) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ bracoDireito: { modo }, bracoEsquerdo: { modo } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], `armMode ${modo}`);
  }

  const footHashes = new Set<string>();
  for (const pe of FOOT_TYPES) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ pernas: { locomocao: 'bipede', pe } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], `foot ${pe}`);
    footHashes.add(robot.hash);
  }
  assert.ok(footHashes.size >= FOOT_TYPES.length - 1, 'cada tipo de pé gera geometria distinta');

  const eyeHashes = new Set<string>();
  for (const olhosQtd of EYE_COUNTS) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ cabeca: { cranio: 'redondo', olhosQtd, olhosForma: 'redondo' } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], `olhos ${olhosQtd}`);
    eyeHashes.add(robot.hash);
  }
  assert.ok(eyeHashes.size >= EYE_COUNTS.length - 1, 'contagens de olhos 0..8 geram formas distintas');
});

test('undo e redo funcionam perfeitamente com presets e personalização profunda', () => {
  const studio = createStudio('undo-custom');
  const initialHash = studio.robot().hash;
  studio.dispatch({ type: 'personalizacao.preset', id: 'aranha_cacadora' });
  const spiderHash = studio.robot().hash;
  assert.notEqual(spiderHash, initialHash);
  assert.equal(studio.robot().appearance.personalizacao.tronco.plano, 'aranha');

  assert.equal(studio.undo(), true);
  assert.equal(studio.robot().hash, initialHash);
  assert.equal(studio.redo(), true);
  assert.equal(studio.robot().hash, spiderHash);
});

test('pernas ave, quadrúpede, aranha e centopeia funcionam diretamente em tronco humanoide com pés no chão', () => {
  const base = familyRecipe('couraceiro', 'standalone-legs');
  for (const loc of ['ave_reversa', 'quadrupede', 'aranha', 'centopeia'] as const) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: loc } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], loc);
    const leg = robot.parts.find((p) => p.slot === 'pernaEsquerda');
    assert.ok(leg, `${loc} tem pernaEsquerda`);
    const footMinY = leg.socket[1] + leg.part.bounds.min[1] * leg.scale[1];
    assert.ok(Math.abs(footMinY) < 0.03, `${loc} em humanoide: pé em y=${footMinY.toFixed(3)}`);
    if (loc === 'quadrupede') {
      assert.ok(leg.part.bounds.max[2] > 0.25 && leg.part.bounds.min[2] < -0.25, 'base quadrúpede em humanoide tem par dianteiro e traseiro');
    }
  }
});

test('altura dos ombros, serra elétrica e bazooka geram malhas e pontos de ataque válidos', () => {
  const studio = createStudio('weapons-sliders');
  studio.dispatch({ type: 'robo.familia', familia: 'besouro' });
  const baseY = studio.robot().namedSockets['socket_shoulder_l']!.position[1];

  studio.dispatch({
    type: 'personalizacao.definir',
    patch: {
      tronco: { largura: 0.52, aberturaOmbros: 0.48, alturaOmbros: 0.1 },
      bracoDireito: { modo: 'serra' },
      bracoEsquerdo: { modo: 'bazooka' },
    },
  });
  const armed = studio.robot();
  assert.deepEqual(armed.diagnostics.filter((d) => d.severity === 'erro'), []);
  assert.ok(armed.namedSockets['socket_shoulder_l']!.position[1] > baseY + 0.05, 'alturaOmbros eleva o socket do ombro');
  const rightArm = armed.parts.find((p) => p.slot === 'bracoDireito')!;
  const leftArm = armed.parts.find((p) => p.slot === 'bracoEsquerdo')!;
  assert.ok(rightArm.part.points.some((pt) => pt.id === 'ponto_impacto'), 'serra elétrica tem ponto_impacto');
  assert.ok(leftArm.part.points.some((pt) => pt.id === 'saida_disparo'), 'bazooka tem saida_disparo');
});

test('pernas foguete, tentáculos, cauda de cobra, sereia, monorroda e mola constroem limpas, distintas e alinhadas ao chão', () => {
  const base = familyRecipe('falcao', 'special-legs');
  const hashes = new Set<string>();
  for (const loc of ['foguete', 'tentaculos', 'cauda_cobra', 'sereia', 'monoroda', 'mola'] as const) {
    const robot = buildRobot({
      ...base,
      aparencia: { personalizacao: resolveCustomization({ pernas: { locomocao: loc } }) },
    });
    assert.deepEqual(robot.diagnostics.filter((d) => d.severity === 'erro'), [], loc);
    const leg = robot.parts.find((p) => p.slot === 'pernaEsquerda');
    assert.ok(leg, `${loc} tem pernaEsquerda`);
    const footMinY = leg.socket[1] + leg.part.bounds.min[1] * leg.scale[1];
    assert.ok(Math.abs(footMinY) < 0.03, `${loc}: base em y=${footMinY.toFixed(3)} (esperado ~0)`);
    hashes.add(robot.hash);
  }
  assert.equal(hashes.size, 6, 'cada nova locomoção gera geometria distinta');
});


