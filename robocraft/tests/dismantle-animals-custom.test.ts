import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDismantleState,
  detachPart,
  dismantleAllSequential,
  reattachPart,
  reattachAllSequential,
  stepDismantle,
  sampleDismantleVisual,
  getDismantleSnapshot,
  hasAnyDismantledPart,
  DISMANTLE_PART_IDS,
  type DismantlePartId,
} from '../src/viewer/dismantle.ts';
import {
  ARCHETYPE_PRESETS,
  resolveCustomization,
  SKULL_SHAPES,
  WEAPON_LAYOUTS,
  type SkullShape,
} from '../src/model/customization.ts';
import { CHASSIS } from '../src/model/chassis.ts';
import { MATERIAL_REGIONS, type MeshData } from '../src/model/contract.ts';
import { generatePart } from '../src/generators/part.ts';
import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { analyzeConnectivity } from '../src/core/geometry/connectivity.ts';
import { generateRandomEntropySeed } from '../src/core/random/prng.ts';
import { createRandomInitialRecipe, createStudio, familyRecipe } from '../src/studio/studio.ts';
import { computeRobotWeightProfile } from '../src/model/weight-system.ts';

function meshesFromRegions(regions: Partial<Record<string, MeshData>>): MeshData[] {
  return MATERIAL_REGIONS.flatMap((r) => (regions[r] ? [regions[r]!] : []));
}

function countRegionVertices(regions: Partial<Record<string, MeshData>>): number {
  let total = 0;
  for (const m of meshesFromRegions(regions)) {
    total += m.positions.length / 3;
  }
  return total;
}

function getBounds(regions: Partial<Record<string, MeshData>>) {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const m of meshesFromRegions(regions)) {
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] ?? 0;
      const y = p[i + 1] ?? 0;
      const z = p[i + 2] ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, dx: maxX - minX, dy: maxY - minY, dz: maxZ - minZ };
}

test('Dismantle state machine: single part unlock -> eject -> removed -> reattach', () => {
  const st = createDismantleState();
  const snap0 = getDismantleSnapshot(st);
  assert.equal(snap0.removedIds.length, 0);
  assert.equal(snap0.skeletonExposurePct, 0);
  assert.equal(snap0.isBareSkeleton, false);
  assert.equal(hasAnyDismantledPart(st), false);

  const started = detachPart(st, 'cabeca');
  assert.equal(started, true);
  assert.equal(st.entries.cabeca.phase, 'unlocking');
  assert.equal(hasAnyDismantledPart(st), true);

  const evUnlock = stepDismantle(st, 0.01);
  assert.ok(evUnlock.some((e) => e.type === 'unlock' && e.id === 'cabeca'));

  const vUnlock = sampleDismantleVisual(st, 'cabeca');
  assert.equal(vUnlock.visible, true);

  let sawEject = false;
  let sawRemoved = false;
  for (let i = 0; i < 40; i++) {
    const evs = stepDismantle(st, 0.025);
    if (evs.some((e) => e.type === 'eject' && e.id === 'cabeca')) sawEject = true;
    if (evs.some((e) => e.type === 'removed' && e.id === 'cabeca')) sawRemoved = true;
  }
  assert.equal(sawEject, true);
  assert.equal(sawRemoved, true);
  assert.equal(st.entries.cabeca.phase, 'removed');

  const vRemoved = sampleDismantleVisual(st, 'cabeca');
  assert.equal(vRemoved.visible, false);
  assert.ok(vRemoved.scale <= 0.01);

  const reStarted = reattachPart(st, 'cabeca');
  assert.equal(reStarted, true);
  assert.equal(st.entries.cabeca.phase, 'reattaching');

  let sawAttached = false;
  for (let i = 0; i < 30; i++) {
    const evs = stepDismantle(st, 0.02);
    if (evs.some((e) => e.type === 'reattach_done' && e.id === 'cabeca')) sawAttached = true;
  }
  assert.equal(sawAttached, true);
  assert.equal(st.entries.cabeca.phase, 'attached');
  assert.equal(getDismantleSnapshot(st).removedIds.length, 0);
});

test('Dismantle sequential cascade strips robot to 100% bare Tinpet skeleton and restores cleanly', () => {
  const st = createDismantleState();
  const avail: DismantlePartId[] = [...DISMANTLE_PART_IDS];
  const queued = dismantleAllSequential(st, avail, 0.08);
  assert.equal(queued, avail.length);

  for (let i = 0; i < 120; i++) {
    stepDismantle(st, 0.02);
  }
  const bare = getDismantleSnapshot(st, avail);
  assert.equal(bare.isBareSkeleton, true);
  assert.equal(bare.skeletonExposurePct, 100);
  assert.equal(bare.removedIds.length, avail.length);

  const restored = reattachAllSequential(st, avail, 0.05);
  assert.equal(restored, avail.length);
  for (let i = 0; i < 100; i++) {
    stepDismantle(st, 0.02);
  }
  const back = getDismantleSnapshot(st, avail);
  assert.equal(back.isBareSkeleton, false);
  assert.equal(back.skeletonExposurePct, 0);
  assert.equal(back.removedIds.length, 0);
});

test('Custom weapon, dorsal pod, wing, and tail proportions clamp safely and preserve 100% welded connectivity', () => {
  assert.ok(WEAPON_LAYOUTS.includes('avancada'));
  assert.ok(WEAPON_LAYOUTS.includes('lateral'));

  const clamped = resolveCustomization({
    bracoDireito: {
      modo: 'canhao',
      escalaArma: 99,
      deslocamentoArma: 99,
      anguloArma: 999,
      disposicaoArma: 'lateral',
    },
    bracoEsquerdo: {
      modo: 'escudo',
      escalaArma: 0.01,
      deslocamentoArma: -99,
      anguloArma: -999,
      disposicaoArma: 'compacta',
    },
    dorso: {
      tipo: 'canhao_dorsal',
      escala: 99,
      altura: 99,
      profundidade: -99,
      abertura: 99,
      inclinacao: -999,
    },
    asas: {
      tipo: 'jato',
      envergadura: 1.4,
      altura: 99,
      inclinacao: -999,
    },
    cauda: {
      tipo: 'escorpiao',
      comprimento: 1.3,
      espessura: 99,
    },
  });

  assert.ok(clamped.bracoDireito.escalaArma <= 1.45 && clamped.bracoDireito.escalaArma >= 0.65);
  assert.ok(clamped.bracoDireito.anguloArma <= 35 && clamped.bracoDireito.anguloArma >= -35);
  assert.ok(clamped.bracoEsquerdo.escalaArma >= 0.65);
  assert.ok(clamped.dorso.escala <= 1.5 && clamped.dorso.abertura <= 1.5);
  assert.ok(clamped.dorso.inclinacao >= -30 && clamped.dorso.inclinacao <= 40);
  assert.ok(clamped.asas.altura <= 0.16 && clamped.asas.inclinacao >= -30);
  assert.ok(clamped.cauda.espessura <= 1.45);

  const baseRecipe = familyRecipe('couraceiro', 'custom-props-test');
  const robot = buildRobot(
    {
      ...baseRecipe,
      aparencia: { ...baseRecipe.aparencia, personalizacao: clamped },
    },
    { lod: 1 },
  );

  assert.equal(robot.parts.length, 7);
  for (const placed of robot.parts) {
    const meshes = meshesFromRegions(placed.part.regions);
    if (meshes.length === 0) continue; // acessorio replaced by custom dorsal pod
    const conn = analyzeConnectivity(meshes);
    assert.equal(conn.groups.length, 1, `slot ${placed.slot} must remain 1 connected component`);
  }
  assert.ok(robot.attachments.length >= 2, 'should build custom dorsal, wing, and tail attachments');

  const criticalIssues = robot.diagnostics.filter((i) => i.severity === 'erro');
  assert.equal(criticalIssues.length, 0, `unexpected critical errors: ${JSON.stringify(criticalIssues)}`);

  const smallWeapon = resolveCustomization({
    bracoDireito: { modo: 'lamina', escalaArma: 0.72, disposicaoArma: 'compacta' },
  });
  const largeWeapon = resolveCustomization({
    bracoDireito: { modo: 'lamina', escalaArma: 1.42, disposicaoArma: 'avancada', deslocamentoArma: 0.08 },
  });
  const armSmall = generatePart(baseRecipe.pecas.bracoDireito, CHASSIS.larga, { lod: 1, customization: smallWeapon });
  const armLarge = generatePart(baseRecipe.pecas.bracoDireito, CHASSIS.larga, { lod: 1, customization: largeWeapon });
  assert.ok(armSmall.part && armLarge.part);
  const bSmall = getBounds(armSmall.part.regions);
  const bLarge = getBounds(armLarge.part.regions);
  assert.ok(bLarge.dy > bSmall.dy * 1.08, `larger weapon should extend arm length (${bLarge.dy} vs ${bSmall.dy})`);
});

test('True random entropy seeds produce unique seeds and diverse initial robots while explicit seeds remain deterministic', () => {
  const seeds = new Set<string>();
  for (let i = 0; i < 20; i++) {
    seeds.add(generateRandomEntropySeed());
  }
  assert.equal(seeds.size, 20, '20 generated entropy seeds must all be unique');
  assert.equal(seeds.has('48213'), false, 'must never default to hardcoded 48213');

  const r1 = createRandomInitialRecipe('det-seed-777');
  const r2 = createRandomInitialRecipe('det-seed-777');
  assert.deepEqual(r1, r2);

  const studio = createStudio('studio-rand-check');
  const plans = new Set<string>();
  const skulls = new Set<string>();
  for (let i = 0; i < 12; i++) {
    studio.dispatch({ type: 'robo.gerarAleatorio', seed: `roll-${i}-${i * 37}` });
    const cur = resolveCustomization(studio.robot().recipe.aparencia?.personalizacao);
    plans.add(cur.tronco.plano);
    skulls.add(cur.cabeca.cranio);
  }
  assert.ok(plans.size >= 3, `expected >= 3 distinct body plans across 12 rolls, got ${plans.size}`);
  assert.ok(skulls.size >= 4, `expected >= 4 distinct skull shapes across 12 rolls, got ${skulls.size}`);
});

test('Deeply sculpted animal heads (lobo, tubarao, aguia, dragao) are welded across all LODs, anatomically elongated, and weight-valid', () => {
  const animalSkulls: SkullShape[] = ['lobo', 'tubarao', 'aguia', 'dragao'];
  for (const skull of animalSkulls) {
    assert.ok(SKULL_SHAPES.includes(skull), `SKULL_SHAPES must contain ${skull}`);
    const custom = resolveCustomization({
      cabeca: { cranio: skull, olhosForma: 'fenda', olhosQtd: '2' },
    });
    const recipe = rollRobot(`animal-head-${skull}`, 'larga');
    for (const lod of [0, 1, 2] as const) {
      const head = generatePart(recipe.pecas.cabeca, CHASSIS.larga, { lod, customization: custom });
      assert.ok(head.part, `head for ${skull} LOD${lod} should build`);
      const conn = analyzeConnectivity(meshesFromRegions(head.part.regions));
      assert.equal(conn.groups.length, 1, `sculpted ${skull} head LOD${lod} must be 1 connected welded mesh`);
      if (lod === 0) {
        assert.ok(countRegionVertices(head.part.regions) > 150, `${skull} head should have rich sculpted geometry`);
        const bounds = getBounds(head.part.regions);
        assert.ok(bounds.dz > 0.24, `${skull} head should have pronounced anatomical Z depth (got ${bounds.dz})`);
      }
    }

    const weight = computeRobotWeightProfile({ custom, chassi: 'larga', acabamento: 'acetinado' });
    assert.ok(Number.isFinite(weight.detalhamento.totalKg) && weight.detalhamento.totalKg > 0, `${skull} weight must be finite`);
  }

  const byId = (id: string) => ARCHETYPE_PRESETS.find((p) => p.id === id);
  assert.equal(byId('lobo_quadrupede')?.personalizacao.cabeca?.cranio, 'lobo');
  assert.equal(byId('submarino_hidrojato')?.personalizacao.cabeca?.cranio, 'tubarao');
  assert.equal(byId('falcao_foguete')?.personalizacao.cabeca?.cranio, 'aguia');
  assert.equal(byId('dragao_alado')?.personalizacao.cabeca?.cranio, 'dragao');
});

test('Tinpet endoskeleton guarantees 100% continuous neck, spine, dorsal, wing, and tail bone bridges across all 17 presets and 15 families', async () => {
  const THREE = await import('three');
  const { VISUAL_FAMILIES } = await import('../src/model/contract.ts');
  const { MOTIFS } = await import('../src/model/motifs.ts');
  const { createTailBones, createWingBones } = await import('../src/viewer/rig.ts');
  const { buildTinpetEndoskeleton, dist3, planTinpetSkeletonAnchors } = await import('../src/viewer/tinpet-skeleton.ts');

  const checkRobot = (label: string, robot: ReturnType<typeof buildRobot>) => {
    const custom = robot.appearance.personalizacao;
    const bodyPlan = custom.tronco.plano;
    const horizontalPlan = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';
    const torsoPlaced = robot.parts.find((p) => p.slot === 'tronco')!;
    const torsoPos = torsoPlaced.socket;
    const torsoScale = torsoPlaced.scale;
    const segCount = custom.tronco.segmentosColuna;
    const chestRelY = horizontalPlan ? 0.14 * torsoScale[1] : 0.24 * torsoScale[1];
    const chestRelZ =
      bodyPlan === 'centopeia'
        ? (((Math.max(3, Math.min(7, segCount)) - 1) * 0.22) / 2) * torsoScale[2]
        : horizontalPlan
          ? 0.16 * torsoScale[2]
          : 0;
    const chestWorld: [number, number, number] = [torsoPos[0], torsoPos[1] + chestRelY, torsoPos[2] + chestRelZ];

    const relChest = (p: readonly [number, number, number]): [number, number, number] => [
      p[0] - chestWorld[0],
      p[1] - chestWorld[1],
      p[2] - chestWorld[2],
    ];
    const relPelvis = (p: readonly [number, number, number]): [number, number, number] => [
      p[0] - torsoPos[0],
      p[1] - torsoPos[1],
      p[2] - torsoPos[2],
    ];

    const headPlaced = robot.parts.find((p) => p.slot === 'cabeca')!;
    const armL = robot.parts.find((p) => p.slot === 'bracoEsquerdo');
    const armR = robot.parts.find((p) => p.slot === 'bracoDireito');
    const legL = robot.parts.find((p) => p.slot === 'pernaEsquerda');
    const legR = robot.parts.find((p) => p.slot === 'pernaDireita');
    const acessorio = robot.parts.find((p) => p.slot === 'acessorio');
    const hasAcessorioGeom = Boolean(acessorio && Object.keys(acessorio.part.regions).length > 0);
    const backKind = acessorio ? MOTIFS[acessorio.part.recipe.familia].costas : undefined;
    const acessorioKind: 'pod' | 'wings' | 'tail' | 'none' = !hasAcessorioGeom
      ? 'none'
      : backKind === 'asas_inseto' || backKind === 'asas_ave' || backKind === 'asas_morcego' || backKind === 'asas_dragao'
        ? 'wings'
        : backKind === 'cauda' || backKind === 'cauda_escorpiao'
          ? 'tail'
          : 'pod';

    const backPod = robot.attachments.find((a) => a.id === 'backPod');
    const wings = robot.attachments.find((a) => a.id === 'wings');
    const tail = robot.attachments.find((a) => a.id === 'tail');

    const headRelChest = relChest(headPlaced.socket);
    const plan = planTinpetSkeletonAnchors({
      bodyPlan,
      torsoScale,
      chestRel: [0, chestRelY, chestRelZ],
      headRelChest,
      armLPos: armL ? relChest(armL.socket) : undefined,
      armRPos: armR ? relChest(armR.socket) : undefined,
      legLPos: legL ? relPelvis(legL.socket) : undefined,
      legRPos: legR ? relPelvis(legR.socket) : undefined,
      backPodPos: backPod ? relChest(backPod.position) : undefined,
      wingsPos: wings ? relChest(wings.position) : undefined,
      acessorioPos: acessorio && hasAcessorioGeom ? relChest(acessorio.socket) : undefined,
      acessorioKind,
      tailRootPelvis: tail ? relPelvis(tail.position) : undefined,
      tailRootChest: acessorio && acessorioKind === 'tail' ? relChest(acessorio.socket) : undefined,
    });

    // 1. Spine -> Chest -> Clavicle -> Cervical -> Head chain must be 100% gap-free
    assert.equal(dist3(plan.lumbarBridge[1], plan.chestRel), 0, `${label}: lumbar must meet chestRel`);
    assert.equal(dist3(plan.thoracicBridge[0], [0, 0, 0]), 0, `${label}: thoracic must start at chest origin`);
    assert.equal(dist3(plan.thoracicBridge[1], plan.clavicleCenter), 0, `${label}: thoracic must meet clavicle`);
    assert.equal(dist3(plan.cervicalBridge[0], plan.clavicleCenter), 0, `${label}: neck must start at clavicle`);
    assert.equal(dist3(plan.cervicalBridge[1], headRelChest), 0, `${label}: neck must connect directly to head`);

    // 2. Dorsal mounts (backPod, wings, dorsal acessorio) must each have a spine-anchored bridge
    if (backPod) {
      const b = plan.dorsalBridges.find((d) => d.partId === 'backPod');
      assert.ok(b, `${label}: backPod must have a dorsal bridge`);
      assert.equal(dist3(b.to, relChest(backPod.position)), 0, `${label}: backPod bridge must reach exact mount`);
    }
    if (wings) {
      const b = plan.dorsalBridges.find((d) => d.partId === 'wings');
      assert.ok(b, `${label}: wings must have a scapular bridge`);
      assert.equal(dist3(b.to, relChest(wings.position)), 0, `${label}: wings bridge must reach exact mount`);
    }
    if (hasAcessorioGeom && (acessorioKind === 'pod' || acessorioKind === 'wings')) {
      const b = plan.dorsalBridges.find((d) => d.partId === 'acessorio');
      assert.ok(b, `${label}: acessorio (${acessorioKind}) must have a dorsal bridge`);
    }

    // 3. Tail (custom attachment OR classic tail accessory) must have a sacral/spinal bridge
    if (tail) {
      assert.ok(plan.tailBridge && plan.tailBridge.partId === 'tail', `${label}: tail must have a sacral bridge`);
    } else if (acessorioKind === 'tail') {
      assert.ok(plan.tailBridge && plan.tailBridge.partId === 'acessorio', `${label}: classic tail must have a bridge`);
    }

    // 4. Verify live scene-graph visibility rules & frameGroup hiding on dismantle
    const pelvisAnchor = new THREE.Group();
    const chestAnchor = new THREE.Group();
    const headAnchor = new THREE.Group();
    const frameGroup = new THREE.Group();
    pelvisAnchor.add(chestAnchor, frameGroup);
    chestAnchor.add(headAnchor);

    const handle = buildTinpetEndoskeleton({
      bodyPlan,
      torsoScale,
      pelvisAnchor,
      chestAnchor,
      headAnchor,
      frameGroup,
      chestRel: [0, chestRelY, chestRelZ],
      headRelChest,
      backPod: backPod ? { basePos: relChest(backPod.position), baseRot: backPod.rotation, baseScale: backPod.scale } : undefined,
      wings: wings
        ? {
            placement: { basePos: relChest(wings.position), baseRot: wings.rotation, baseScale: wings.scale },
            bones: createWingBones(),
            span: 0.48,
          }
        : undefined,
      tail: tail
        ? {
            placement: { basePos: relPelvis(tail.position), baseRot: tail.rotation, baseScale: tail.scale },
            bones: createTailBones(0.45, [0, 0, -1]),
          }
        : undefined,
      acessorio:
        acessorio && hasAcessorioGeom
          ? {
              placement: { basePos: relChest(acessorio.socket), baseRot: acessorio.rotation, baseScale: acessorio.scale },
              kind: acessorioKind,
              wingBones: acessorioKind === 'wings' ? createWingBones() : undefined,
              tailBones: acessorioKind === 'tail' ? createTailBones(0.42, [0, 0, -1]) : undefined,
              wingSpan: 0.44,
            }
          : undefined,
    });

    const st = createDismantleState();
    handle.sync(null, st, false);
    assert.equal(frameGroup.visible, true, `${label}: assembled robot keeps frameGroup visible`);

    detachPart(st, 'tronco');
    handle.sync(null, st, false);
    assert.equal(frameGroup.visible, false, `${label}: dismantling torso hides duplicate static frameGroup`);
    const neckNode = chestAnchor.getObjectByName('tinpet_endo_neck');
    assert.ok(neckNode && neckNode.visible, `${label}: neck bone must be visible when torso is dismantled`);
    if (tail) {
      const tb = pelvisAnchor.getObjectByName('tinpet_endo_tail_bridge_tail');
      assert.ok(tb && tb.visible, `${label}: tail sacral bridge must be visible when torso is dismantled`);
    }
    if (backPod) {
      const db = chestAnchor.getObjectByName('tinpet_endo_dorsal_bridge_backPod');
      assert.ok(db && db.visible, `${label}: backPod dorsal bridge must be visible when torso is dismantled`);
    }
  };

  const studio = createStudio('tinpet-preset-check');
  for (const preset of ARCHETYPE_PRESETS) {
    studio.dispatch({ type: 'personalizacao.preset', id: preset.id });
    checkRobot(`preset:${preset.id}`, buildRobot(studio.robot().recipe, { lod: 2 }));
  }

  for (const fam of VISUAL_FAMILIES) {
    checkRobot(`family:${fam}`, buildRobot(familyRecipe(fam, `tinpet-fam-${fam}`), { lod: 2 }));
  }
});

