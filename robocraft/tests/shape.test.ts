import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pushLoft } from '../src/core/geometry/loft.ts';
import { createMeshBuilder, finalizeMesh, pushBox, pushCylinder, pushEllipsoid } from '../src/core/geometry/mesh.ts';
import { buildRobot, ROBOT_TRIANGLE_BUDGET_LOD2 } from '../src/generators/robot.ts';
import { VISUAL_FAMILIES, type MeshData } from '../src/model/contract.ts';
import { familyRecipe } from '../src/studio/studio.ts';

/** Volume com sinal pelo teorema da divergência: positivo quando todas as faces olham para fora. */
function signedVolume(mesh: MeshData): number {
  let v = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const p = (k: number) => [0, 1, 2].map((c) => mesh.positions[(mesh.indices[i + k] ?? 0) * 3 + c] ?? 0);
    const [a, b, c] = [p(0), p(1), p(2)] as [number[], number[], number[]];
    v += ((a[0] ?? 0) * ((b[1] ?? 0) * (c[2] ?? 0) - (b[2] ?? 0) * (c[1] ?? 0)) -
      (a[1] ?? 0) * ((b[0] ?? 0) * (c[2] ?? 0) - (b[2] ?? 0) * (c[0] ?? 0)) +
      (a[2] ?? 0) * ((b[0] ?? 0) * (c[1] ?? 0) - (b[1] ?? 0) * (c[0] ?? 0))) / 6;
  }
  return v;
}

test('loft superelíptico fecha um sólido com faces para fora e normais unitárias', () => {
  const b = createMeshBuilder();
  pushLoft(b, {
    rings: [
      { center: [0, 0, 0], rx: 0.1, rz: 0.05 },
      { center: [0.02, 0.2, 0.01], rx: 0.08, rz: 0.06 },
      { center: [0.05, 0.4, 0.03], rx: 0, rz: 0 },
    ],
    segments: 8,
    exponent: 0.5,
  });
  const mesh = finalizeMesh(b);
  assert.ok(signedVolume(mesh) > 0, 'volume positivo');
  for (let i = 0; i < mesh.normals.length; i += 3) {
    const len = Math.hypot(mesh.normals[i] ?? 0, mesh.normals[i + 1] ?? 0, mesh.normals[i + 2] ?? 0);
    assert.ok(Math.abs(len - 1) < 1e-5, `normal ${i / 3} unitária`);
  }
});

test('caixa arredondada: mais triângulos que a chapada, mesmo volume aproximado, faces para fora em todo eixo', () => {
  for (const lod of [0, 1] as const) {
    const flat = createMeshBuilder();
    const round = createMeshBuilder({ round: true, lod });
    pushBox(flat, [0, 0, 0], [0.2, 0.3, 0.16]);
    pushBox(round, [0, 0, 0], [0.2, 0.3, 0.16]);
    const f = finalizeMesh(flat);
    const r = finalizeMesh(round);
    assert.equal(f.indices.length / 3, 12);
    assert.ok(r.indices.length / 3 > 12, `LOD${lod} arredonda`);
    const ratio = signedVolume(r) / signedVolume(f);
    assert.ok(ratio > 0.7 && ratio <= 1.06, `LOD${lod}: volume ${ratio.toFixed(2)} da caixa`);
  }
  for (const axis of ['x', 'y', 'z'] as const) {
    const b = createMeshBuilder({ round: true, lod: 0 });
    pushCylinder(b, { center: [0.1, 0.2, 0.3], length: 0.12, radiusBottom: 0.06, radiusTop: 0.05, sides: 8, axis });
    assert.ok(signedVolume(finalizeMesh(b)) > 0, `cilindro em ${axis}`);
  }
});

test('só o detalhe mínimo fica chapado; no LOD2 a caixa grande vira chanfro barato', () => {
  const tiny = createMeshBuilder({ round: true, lod: 0 });
  pushBox(tiny, [0, 0, 0], [0.006, 0.012, 0.01]);
  assert.equal(finalizeMesh(tiny).indices.length / 3, 12);
  const small = createMeshBuilder({ round: true, lod: 0 });
  pushBox(small, [0, 0, 0], [0.01, 0.03, 0.02]);
  assert.ok(finalizeMesh(small).indices.length / 3 > 12, 'detalhe pequeno também arredonda no LOD0');
  const far = createMeshBuilder({ round: true, lod: 2 });
  pushBox(far, [0, 0, 0], [0.2, 0.3, 0.16]);
  const farTris = finalizeMesh(far).indices.length / 3;
  assert.ok(farTris > 12 && farTris <= 64, `LOD2: ${farTris} triângulos`);
});

test('elipsóide e cúpula fecham com faces para fora em todo eixo', () => {
  for (const axis of ['x', 'y', 'z'] as const) {
    for (const dome of [false, true]) {
      for (const exponent of [1, 0.6]) {
        const b = createMeshBuilder({ round: true, lod: 0 });
        pushEllipsoid(b, { center: [0.1, 0.2, 0.3], radii: [0.06, 0.08, 0.05], axis, dome, exponent });
        const mesh = finalizeMesh(b);
        const v = signedVolume(mesh);
        const full = (4 / 3) * Math.PI * 0.06 * 0.08 * 0.05;
        assert.ok(v > 0, `${axis} ${dome ? 'cúpula' : 'inteiro'} e=${exponent}: volume positivo`);
        assert.ok(v < full * (exponent < 1 ? 1.6 : 1.02) / (dome ? 2 : 1), `${axis}: volume plausível`);
      }
    }
  }
});

test('no LOD2 todo robô de vitrine cabe na faixa PS1 do RetroCraft', () => {
  for (const familia of VISUAL_FAMILIES) {
    const robot = buildRobot(familyRecipe(familia, '7', 'lendaria'), { lod: 2 });
    assert.ok(robot.triangleCount <= ROBOT_TRIANGLE_BUDGET_LOD2, `${familia}: ${robot.triangleCount}`);
    assert.deepEqual(robot.diagnostics, [], familia);
  }
});
