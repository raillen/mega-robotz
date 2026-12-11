import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyzeConnectivity, groupBounds, type ConnectivityReport } from '../src/core/geometry/connectivity.ts';
import { createMeshBuilder, finalizeMesh, pushBox, scaleMesh, translateMesh } from '../src/core/geometry/mesh.ts';
import { PART_MODELS } from '../src/model/catalog.ts';
import { CHASSIS } from '../src/model/chassis.ts';
import { MATERIAL_REGIONS, RARITIES, type MeshData } from '../src/model/contract.ts';
import { PROPORTION_KEYS, PROPORTION_RANGE, type ProportionKey } from '../src/model/appearance.ts';
import { generatePart } from '../src/generators/part.ts';
import { buildRobot, recipeFromModel, rollRobot } from '../src/generators/robot.ts';
import type { Lod } from '../src/generators/sketch.ts';

// Nenhum pedaço do robô pode ficar boiando: cada peça é um bloco só (tudo encosta ou entra no vizinho),
// e o robô montado é um bloco só (cada peça encosta na armação ou numa peça vizinha).

function describe(report: ConnectivityReport): string {
  return report.groups
    .slice(1)
    .map((g) => {
      const b = groupBounds(report, g);
      return `[${b.min.map((v) => v.toFixed(3)).join(', ')}]..[${b.max.map((v) => v.toFixed(3)).join(', ')}]`;
    })
    .join(' ');
}

function partMeshes(modelId: string, rarity: (typeof RARITIES)[number], lod: Lod, seed: string): MeshData[] {
  const model = PART_MODELS.find((m) => m.id === modelId);
  assert.ok(model);
  const { part } = generatePart(recipeFromModel(model, seed, rarity), CHASSIS.larga, { lod });
  assert.ok(part, `${modelId} não gerou`);
  return MATERIAL_REGIONS.flatMap((r) => (part.regions[r] ? [part.regions[r]] : []));
}

test('o analisador acha pedaço solto e aceita pedaços que se tocam', () => {
  const b = createMeshBuilder();
  pushBox(b, [0, 0, 0], [0.1, 0.1, 0.1]);
  pushBox(b, [0.09, 0, 0], [0.1, 0.1, 0.1]); // entra no primeiro
  pushBox(b, [0.5, 0, 0], [0.1, 0.1, 0.1]); // longe: solto
  const report = analyzeConnectivity([finalizeMesh(b)]);
  assert.equal(report.groups.length, 2);
});

test('toda peça do catálogo, em toda raridade, é um bloco só (nada flutua)', () => {
  // O lado direito é o espelho do esquerdo: basta o esquerdo.
  const left = PART_MODELS.filter((m) => !m.encaixe.endsWith('Direito') && m.encaixe !== 'pernaDireita');
  const problems: string[] = [];
  for (const model of left) {
    for (const rarity of RARITIES) {
      const report = analyzeConnectivity(partMeshes(model.id, rarity, 0, 'conectividade'));
      if (report.groups.length > 1) problems.push(`${model.id} ${rarity}: ${describe(report)}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('nos LODs 1 e 2 e com outra seed as peças continuam inteiras', () => {
  const left = PART_MODELS.filter((m) => !m.encaixe.endsWith('Direito') && m.encaixe !== 'pernaDireita');
  const problems: string[] = [];
  for (const model of left) {
    for (const lod of [1, 2] as const) {
      const report = analyzeConnectivity(partMeshes(model.id, 'lendaria', lod, 'outra-seed'));
      if (report.groups.length > 1) problems.push(`${model.id} lod${lod}: ${describe(report)}`);
    }
  }
  assert.deepEqual(problems, []);
});

function robotIslands(recipe: Parameters<typeof buildRobot>[0], lod: Lod = 0): ConnectivityReport {
  const robot = buildRobot(recipe, { lod });
  const meshes: MeshData[] = [robot.frame];
  for (const placed of robot.parts) {
    for (const region of MATERIAL_REGIONS) {
      const mesh = placed.part.regions[region];
      if (mesh) meshes.push(translateMesh(scaleMesh(mesh, placed.scale), placed.socket));
    }
  }
  return analyzeConnectivity(meshes);
}

test('robôs sorteados montados são um bloco só, nas duas armações', () => {
  const problems: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    for (const chassi of ['larga', 'esguia'] as const) {
      const report = robotIslands(rollRobot(`montagem-${i}`, chassi));
      if (report.groups.length > 1) problems.push(`montagem-${i} ${chassi}: ${describe(report)}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('proporções nos extremos não soltam nenhuma peça da armação', () => {
  const extremes: Record<ProportionKey, number>[] = [0, 1].map((end) => {
    const p = {} as Record<ProportionKey, number>;
    for (const key of PROPORTION_KEYS) p[key] = PROPORTION_RANGE[key][end] ?? 1;
    return p;
  });
  // Também as combinações estranhas: pernas curtas com cabeça enorme, braços longos e finos.
  extremes.push({ altura: 1.6, pernas: 0.35, tronco: 1.5, bracos: 1.6, cabeca: 2.2, ombros: 0.75, membros: 0.6 });
  extremes.push({ altura: 0.6, pernas: 1.6, tronco: 0.6, bracos: 0.5, cabeca: 0.6, ombros: 1.6, membros: 1.8 });
  const problems: string[] = [];
  extremes.forEach((proporcoes, k) => {
    for (let i = 0; i < 4; i += 1) {
      const recipe = { ...rollRobot(`extremo-${i}`), aparencia: { proporcoes } };
      const report = robotIslands(recipe);
      if (report.groups.length > 1) problems.push(`extremo ${k} robô ${i}: ${describe(report)}`);
    }
  });
  assert.deepEqual(problems, []);
});
