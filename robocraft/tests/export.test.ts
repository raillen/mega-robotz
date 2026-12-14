import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exportPartGlb, exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { robotThumbnailPng, robotThumbnailRgba } from '../src/export/thumbnail.ts';
import { generatePart } from '../src/generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot, ROBOT_TRIANGLE_BUDGET } from '../src/generators/robot.ts';
import { PART_MODELS, findModel, modelsFor } from '../src/model/catalog.ts';
import { CHASSIS } from '../src/model/chassis.ts';
import { SLOT_IDS, type PartRecipe, type SlotId } from '../src/model/contract.ts';

test('GLB do robô é válido e traz encaixes, pontos nomeados, materiais e a receita', () => {
  const robot = buildRobot(rollRobot('glb-1'));
  const glb = exportRobotGlb(robot);
  const { json, bin } = parseGlb(glb);
  const names = json.nodes.map((n) => n.name);
  for (const slot of SLOT_IDS) assert.ok(names.includes(`encaixe:${slot}`), `sem encaixe:${slot}`);
  assert.ok(names.includes('chassi'));
  assert.ok(names.some((n) => n === 'ponto:olho'));
  // Um material por região e cor: as 4 regiões sempre aparecem, cada uma com a cor no nome.
  const regions = new Set(json.materials.map((m) => m.name.split(':')[0]));
  assert.deepEqual([...regions].sort(), ['acento', 'emissivo', 'junta', 'placa']);
  for (const m of json.materials) assert.match(m.name, /^(placa|junta|acento|emissivo):#[0-9A-F]{6}$/);
  assert.ok(bin.byteLength > 0 && bin.byteLength % 4 === 0);
  const root = json.nodes.find((n) => n.name.startsWith('robo:'));
  assert.ok(root?.extras && 'receita' in root.extras);
});

test('GLB de peça de mísseis traz um nó por tubo, com direção', () => {
  const model = findModel('VSP-03-BD');
  assert.ok(model);
  const { part } = generatePart(recipeFromModel(model, 's', 'rara'), CHASSIS.larga);
  assert.ok(part);
  const { json } = parseGlb(exportPartGlb(part));
  const tubes = json.nodes.filter((n) => n.name.startsWith('ponto:tubo_missil_'));
  assert.equal(tubes.length, 6);
  for (const tube of tubes) assert.ok(Array.isArray(tube.extras?.['direcao']));
});

test('o mesmo robô gera o mesmo GLB, byte a byte', () => {
  const a = exportRobotGlb(buildRobot(rollRobot('det')));
  const b = exportRobotGlb(buildRobot(rollRobot('det')));
  assert.deepEqual(a, b);
});

test('LOD1 e LOD2 têm cada vez menos triângulos e mantêm os pontos obrigatórios', () => {
  const recipe = rollRobot('lod');
  const [l0, l1, l2] = [0, 1, 2].map((lod) => buildRobot(recipe, { lod: lod as 0 | 1 | 2 }));
  assert.ok(l0 && l1 && l2);
  assert.ok(l0.triangleCount > l1.triangleCount && l1.triangleCount >= l2.triangleCount);
  assert.deepEqual(l2.diagnostics, []);
  const ids = (r: typeof l0) => r.parts.flatMap((p) => p.part.points.map((pt) => `${p.slot}:${pt.id}`)).sort();
  assert.deepEqual(ids(l2), ids(l0));
});

test('pior caso (peça mais pesada de cada encaixe, lendária) não dispara o alerta de triângulos do robô', () => {
  const pecas = {} as Record<SlotId, PartRecipe>;
  for (const slot of SLOT_IDS) {
    let best: PartRecipe | undefined;
    let bestTris = -1;
    for (const model of modelsFor(slot)) {
      const recipe = recipeFromModel(model, 'pior', 'lendaria');
      const tris = generatePart(recipe, CHASSIS.larga).part?.triangleCount ?? 0;
      if (tris > bestTris) {
        bestTris = tris;
        best = recipe;
      }
    }
    assert.ok(best);
    pecas[slot] = best;
  }
  const robot = buildRobot({ nome: 'Pior caso', chassi: 'larga', pecas });
  assert.ok(robot.triangleCount <= ROBOT_TRIANGLE_BUDGET, `${robot.triangleCount} triângulos`);
  assert.ok(PART_MODELS.length >= 165, `catálogo expandido (${PART_MODELS.length} modelos)`);
});

test('miniatura isométrica: PNG válido, com robô no meio e fundo transparente nos cantos', () => {
  const robot = buildRobot(rollRobot('mini'));
  const png = robotThumbnailPng(robot, { size: 96 });
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const rgba = robotThumbnailRgba(robot, { size: 96 });
  assert.equal(rgba[3], 0, 'canto transparente');
  let covered = 0;
  for (let i = 3; i < rgba.length; i += 4) if ((rgba[i] ?? 0) > 0) covered += 1;
  const ratio = covered / (96 * 96);
  assert.ok(ratio > 0.05 && ratio < 0.6, `cobertura ${ratio.toFixed(2)}`);
});
