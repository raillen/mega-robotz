import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import { createMeshBuilder, finalizeMesh, pushBox } from '../src/core/geometry/mesh.ts';
import {
  measureAcmr,
  optimizeMeshData,
  subdivideLoop,
  weldAndVerifyManifold,
} from '../src/core/geometry/mesh-pipeline.ts';
import { exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { validateGlb } from '../src/export/validate-glb.ts';
import { buildRobot, rollRobot, type Robot } from '../src/generators/robot.ts';
import { DEFAULT_APPEARANCE } from '../src/model/appearance.ts';
import type { MeshData } from '../src/model/contract.ts';
import { ARCHETYPE_PRESETS, resolveCustomization } from '../src/model/customization.ts';
import { createIkRuntimeState, evaluateAndApplyAnimation } from '../src/viewer/ik-engine.ts';
import { resolveRobotAnimationProfile } from '../src/viewer/rig-capabilities.ts';
import {
  createLegBones,
  createTorsoBones,
  evaluateAnimationPose,
  type CharacterRig,
} from '../src/viewer/rig.ts';

function extractBoxMesh(): MeshData {
  const b = createMeshBuilder();
  pushBox(b, [0, 0, 0], [0.4, 0.3, 0.5]);
  return finalizeMesh(b);
}

function buildPresetRobot(presetId: string): Robot {
  const preset = ARCHETYPE_PRESETS.find((p) => p.id === presetId);
  assert.ok(preset, `Preset ${presetId} deve existir em ARCHETYPE_PRESETS`);
  return buildRobot(
    {
      ...rollRobot(`test-${presetId}`, 'larga', preset.nome),
      aparencia: {
        ...DEFAULT_APPEARANCE,
        personalizacao: resolveCustomization(preset.personalizacao),
      },
    },
    { lod: 1 },
  );
}

test('Pipeline de geometria (meshoptimizer + OpenSubdiv + Manifold): ACMR, topologia watertight e subdivisão com vincos', () => {
  const mesh = extractBoxMesh();

  // 1. Otimização vertex cache + vertex fetch
  const opt1 = optimizeMeshData(mesh);
  const opt2 = optimizeMeshData(mesh);
  assert.equal(opt1.stats.triangleCount, mesh.indices.length / 3);
  assert.ok(opt1.stats.acmrAfter <= opt1.stats.acmrBefore + 1e-6);
  assert.ok(measureAcmr(opt1.mesh.indices) <= measureAcmr(mesh.indices) + 1e-6);
  assert.deepEqual(opt1.mesh.indices, opt2.mesh.indices);
  assert.deepEqual(opt1.mesh.positions, opt2.mesh.positions);

  // 2. Verificação Manifold + remoção de degenerados
  const degenerated: MeshData = {
    positions: Float32Array.from([...mesh.positions, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    normals: Float32Array.from([...mesh.normals, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: Float32Array.from([...mesh.uvs, 0, 0, 0, 0, 0, 0]),
    indices: Uint32Array.from([
      ...mesh.indices,
      mesh.positions.length / 3,
      mesh.positions.length / 3 + 1,
      mesh.positions.length / 3 + 2,
    ]),
  };
  const manifold = weldAndVerifyManifold(degenerated);
  assert.equal(manifold.report.degenerateRemoved, 1);
  assert.equal(manifold.report.manifold, true);
  assert.equal(manifold.report.watertight, true);
  assert.equal(manifold.report.nonManifoldEdges, 0);
  assert.equal(manifold.report.boundaryEdges, 0);
  assert.equal(manifold.report.eulerCharacteristic, 2);

  // 3. Subdivisão Loop estilo OpenSubdiv (nível 1: 4x triângulos, mantendo bounds exatos em vincos de 90°)
  const sub = subdivideLoop(mesh, { levels: 1, creaseAngleDeg: 42 });
  assert.equal(sub.indices.length, mesh.indices.length * 4);
  for (let i = 0; i < sub.positions.length; i += 1) {
    assert.ok(Number.isFinite(sub.positions[i]), 'posição subdividida finita');
    assert.ok(Number.isFinite(sub.normals[i]), 'normal subdividida finita');
  }
  const subManifold = weldAndVerifyManifold(sub);
  assert.equal(subManifold.report.manifold, true);
  assert.equal(subManifold.report.watertight, true);
});

test('Esteiras (Tanque Blindado) giram rodas e sapatas tanto em FK quanto em IK durante caminhar e correr', () => {
  const robot = buildPresetRobot('tanque_blindado');
  const ctx = resolveRobotAnimationProfile(robot);
  assert.equal(ctx.locomotion, 'esteira');

  const fkWalkA = evaluateAnimationPose('caminhar', 0.1, ctx);
  const fkWalkB = evaluateAnimationPose('caminhar', 0.65, ctx);
  const fkRunB = evaluateAnimationPose('correr', 0.55, ctx);
  assert.ok(fkWalkA.legL.wheelSpin !== undefined && fkWalkB.legL.wheelSpin !== undefined);
  assert.ok(
    Math.abs(fkWalkB.legL.wheelSpin - fkWalkA.legL.wheelSpin) > 0.8,
    'FK wheelSpin deve girar esteira continuamente',
  );
  assert.ok(
    fkRunB.legL.wheelSpin !== undefined && fkRunB.legL.wheelSpin > fkWalkB.legL.wheelSpin,
    'Corrida gira esteira mais rápido',
  );

  const pelvisAnchor = new THREE.Group();
  const chestAnchor = new THREE.Group();
  const headAnchor = new THREE.Group();
  pelvisAnchor.add(chestAnchor);
  chestAnchor.add(headAnchor);
  const root = new THREE.Group();
  root.add(pelvisAnchor);
  const torso = createTorsoBones('humanoide');
  pelvisAnchor.add(torso.root);
  const bounds = { minY: -0.95, maxY: 0, minZ: -0.2, maxZ: 0.2 };
  const legL = createLegBones('esquerda', 'esteira', bounds);
  const legR = createLegBones('direita', 'esteira', bounds);
  pelvisAnchor.add(legL.root, legR.root);
  assert.ok(legL.foot.name.startsWith('tread_axle_'));
  assert.ok(legR.foot.name.startsWith('tread_axle_'));

  const rig: CharacterRig = {
    root,
    pelvisAnchor,
    chestAnchor,
    headAnchor,
    torso,
    legL,
    legR,
    boneCount: 14,
    fingerBoneCount: 0,
    tailBoneCount: 0,
    pawBoneCount: 4,
    helperGroup: new THREE.Group(),
    context: ctx,
    availableAnimations: [],
    basePelvisPos: new THREE.Vector3(0, 0.95, 0),
    baseHeadRelChest: new THREE.Vector3(0, 0.3, 0),
    muzzleLocalL: new THREE.Vector3(0, 0, 0.2),
    muzzleLocalR: new THREE.Vector3(0, 0, 0.2),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.4, 0.3),
  };

  const ikState = createIkRuntimeState();
  evaluateAndApplyAnimation('ik', 'correr', 0.1, 1 / 60, rig, ikState);
  const spin0 = legL.foot.rotation.x;
  evaluateAndApplyAnimation('ik', 'correr', 0.7, 1 / 60, rig, ikState);
  const spin1 = legL.foot.rotation.x;
  assert.ok(Math.abs(spin1 - spin0) > 0.8, `IK deve girar eixo tread_axle_L (${spin0} -> ${spin1})`);
  assert.ok(Math.abs(legR.foot.rotation.x) > 0.2, 'IK deve girar eixo tread_axle_R');
});

test('GLB exportado traz esqueleto multi-osso válido, IBMs exatos e animações FK/IK em presets complexos + subdividir', () => {
  const presetIds = [
    'escorpiao_blindado',
    'tanque_blindado',
    'corredor_urbano',
    'dragao_alado',
    'submarino_hidrojato',
  ] as const;

  for (const presetId of presetIds) {
    const robot = buildPresetRobot(presetId);
    const glb = exportRobotGlb(robot);
    const report = validateGlb(glb);
    assert.equal(report.valid, true, `GLB inválido em ${presetId}: ${JSON.stringify(report.issues)}`);
    assert.ok(report.stats.skinCount >= 1);
    assert.ok(report.stats.animationCount >= 5);

    const { json } = parseGlb(glb);
    const skin = json.skins?.[0];
    assert.ok(skin && skin.joints.length > 8, `${presetId}: esqueleto anatômico multi-osso esperado`);

    const ossoNames = json.nodes.map((n) => n.name).filter((n) => n.startsWith('osso:'));
    assert.ok(ossoNames.length >= 6, `${presetId}: esperado nós osso:*, veio ${ossoNames.length}`);

    for (const mesh of json.meshes) {
      for (const prim of mesh.primitives) {
        const jIdx = prim.attributes['JOINTS_0'];
        assert.ok(jIdx !== undefined);
        const acc = json.accessors[jIdx];
        assert.ok(acc && acc.count > 0);
      }
    }

    const animNames = (json.animations ?? []).map((a) => a.name);
    assert.ok(animNames.includes('Caminhar'));
    assert.ok(animNames.includes('Correr'));
    assert.ok(animNames.includes('Combate'));
    if (presetId === 'escorpiao_blindado') assert.ok(animNames.includes('AtaqueFerrao'));
    if (presetId === 'dragao_alado') assert.ok(animNames.includes('Voo'));
    if (presetId === 'submarino_hidrojato') assert.ok(animNames.includes('Nado'));

    const walk = json.animations?.find((a) => a.name === 'Caminhar');
    assert.ok(walk && walk.samplers.length > 2);
    const inputAcc = json.accessors[walk.samplers[0]!.input];
    assert.ok(inputAcc && inputAcc.count >= 10);
  }

  // Testa opção de subdivisão OpenSubdiv-style na exportação GLB
  const subGlb = exportRobotGlb(buildPresetRobot('falcao_foguete'), { subdividir: 1, texturas: false });
  const subReport = validateGlb(subGlb);
  assert.equal(subReport.valid, true, `GLB subdividido inválido: ${JSON.stringify(subReport.issues)}`);
});
