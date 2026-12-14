import assert from 'node:assert/strict';
import test from 'node:test';

import { pushSculptedBlade } from '../src/core/geometry/mecha-details.ts';
import { bakeRegionMaps, ZERO_WEATHERING } from '../src/core/materials/recipes.ts';
import { exportRobotGlb } from '../src/export/glb.ts';
import { createSketch } from '../src/generators/sketch.ts';
import { cleanPbrLayer, resolveEffectivePbr, resolvePbrConfig } from '../src/model/pbr-material.ts';
import { parseRecipe, serializeRecipe } from '../src/studio/recipe-io.ts';
import { createStudio } from '../src/studio/studio.ts';
import { classifyFootstepKind, classifyThrusterMode, createSoundEngine } from '../src/viewer/audio.ts';
import {
  applyPoseToRig,
  CENTIPEDE_SEG_STEP,
  centipedeSegmentZ,
  computeLegSkinWeights,
  computeTorsoSkinWeights,
  createLegBones,
  createTorsoBones,
  evaluateAnimationPose,
  evaluateCentipedeBodyWave,
  evaluateCentipedeLegCycle,
  evaluateQuadrupedLimbCycle,
  evaluateSnakeSpineJointYaw,
  evaluateSnakeSpineWorldYaw,
  impactStrikeCurve,
  resolveRobotAnimationProfile,
  SNAKE_BONE_COUNT,
} from '../src/viewer/rig.ts';

test('lâminas esculpidas (pushSculptedBlade, braço-lâmina e cauda-lâmina) têm perfil amplo e chanfrado, não uma vareta fina', () => {
  const sketch = createSketch(0);
  pushSculptedBlade(sketch, {
    base: [0, 0, 0],
    length: 0.62,
    width: 0.14,
    thickness: 0.022,
    curve: 0.055,
    style: 'katana',
    orientation: 'down',
  });
  const mesh = sketch.regions.placa;
  assert.ok(mesh.indices.length > 60, 'lâmina deve ter malha chanfrada rica');
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i]!;
    const z = mesh.positions[i + 2]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const bladeWidth = maxZ - minZ;
  const bladeThickness = maxX - minX;
  assert.ok(bladeWidth > 0.12, `largura da lâmina (${bladeWidth.toFixed(3)}m) deve ser claramente visível`);
  assert.ok(bladeWidth / bladeThickness > 3.2, `razão largura/espessura (${(bladeWidth / bladeThickness).toFixed(2)}) deve parecer lâmina afiada, não cilindro`);

  // Verifica braço-lâmina montado no robô real
  const studio = createStudio('blade-check');
  studio.dispatch({ type: 'personalizacao.definir', patch: { bracoDireito: { modo: 'lamina' } } });
  const armR = studio.robot().parts.find((p) => p.slot === 'bracoDireito');
  assert.ok(armR);
  const armSpanZ = armR.part.bounds.max[2] - armR.part.bounds.min[2];
  assert.ok(armSpanZ > 0.14, `braço-lâmina deve ter largura de lâmina evidente em Z (${armSpanZ.toFixed(3)}m)`);
});

test('formas flutuantes (hover) não geram duas pernas laterais e montam 4 silhuetas centrais distintas', () => {
  const forms = ['flutuante', 'anel_orbital', 'espiral_energia', 'pods_flutuantes'] as const;
  const hashes = new Set<string>();
  for (const form of forms) {
    const studio = createStudio(`hover-${form}`);
    studio.dispatch({
      type: 'personalizacao.definir',
      patch: { tronco: { plano: 'hover' }, pernas: { locomocao: form } },
    });
    const robot = studio.robot();
    const legL = robot.parts.find((p) => p.slot === 'pernaEsquerda');
    const legR = robot.parts.find((p) => p.slot === 'pernaDireita');
    assert.ok(legL && legR, `${form} deve manter slots canônicos`);
    assert.ok(Math.abs(legL.socket[0]) < 1e-4, `${form} monta no eixo central X=0 (sem duas pernas separadas)`);
    assert.ok(Math.abs(legR.socket[0]) < 1e-4, `${form} mantém encaixe direito centralizado (sem segunda perna lateral)`);
    assert.ok(legR.part.bounds.min[1] > -0.3, `${form} gera apenas estabilizador pélvico compacto no slot direito (não uma perna)`);
    assert.ok(legL.part.triangleCount > 180, `${form} tem forma inferior esculpida (${legL.part.triangleCount} tris)`);
    hashes.add(legL.part.hash);

    const profile = resolveRobotAnimationProfile(robot);
    assert.equal(profile.locomotionProfile, 'flutuante', `${form} usa perfil flutuante`);
  }
  assert.equal(hashes.size, forms.length, 'as 4 formas flutuantes devem ser geometricamente distintas');
});

test('rigs não-bípedes (aranha, centopeia, tentáculos, centauro) têm ossos multi-patas independentes e curva de impacto nítida', () => {
  const bounds = { minY: -0.9, maxY: 0, minZ: -0.4, maxZ: 0.4 };
  for (const loco of ['aranha', 'tentaculos', 'centauro'] as const) {
    const legBones = createLegBones('esquerda', loco, bounds);
    const expectedBones = loco === 'tentaculos' ? 13 : 5;
    assert.equal(legBones.skeleton.bones.length, expectedBones, `${loco} deve ter ${expectedBones} ossos no rig da perna`);
    assert.ok(legBones.multiLegs && legBones.multiLegs.length === 4, `${loco} deve expor 4 ossos/patas articulados`);
    if (loco === 'tentaculos') {
      assert.equal(legBones.tentacleChains?.length, 4, 'tentaculos deve expor 4 cadeias articuladas de 3 segmentos por lado');
    }
  }
  for (const segs of [3, 5, 7]) {
    const centLeg = createLegBones('esquerda', 'centopeia', bounds, segs);
    assert.equal(centLeg.skeleton.bones.length, segs + 1, `centopeia (${segs} segs) deve ter ${segs + 1} ossos na perna`);
    assert.equal(centLeg.multiLegs?.length, segs, `centopeia (${segs} segs) deve ter 1 osso por perna sem fatiar`);
    const centTorso = createTorsoBones('centopeia', segs);
    assert.equal(centTorso.segments?.length, segs, `tronco centopeia (${segs} segs) deve ter ${segs} segmentos articulados`);
  }

  // Curva de impacto: antecipação negativa no início, pico >= 0.95 no impacto, e hit-stop sustentado
  assert.ok(impactStrikeCurve(0.14) < -0.15, 'início do golpe deve ter antecipação (wind-up)');
  assert.ok(impactStrikeCurve(0.46) > 0.95, 'momento de impacto deve atingir extensão máxima');
  assert.ok(impactStrikeCurve(0.52) > 0.92, 'micro hit-stop deve sustentar o pico de impacto');

  // Aranha em marcha: patas pares e ímpares devem se mover em contrafase (marcha tetrapodal!)
  const studio = createStudio('spider-gait');
  studio.dispatch({ type: 'personalizacao.preset', id: 'aranha_cacadora' });
  const spiderRobot = studio.robot();
  const ctx = resolveRobotAnimationProfile(spiderRobot);
  assert.equal(ctx.locomotionProfile, 'aranha');

  const pose = evaluateAnimationPose('caminhar', 0.22, ctx);
  assert.ok(pose.stepPulseL >= 0 && pose.stepPulseR >= 0);

  // Verifica que o somatório de stepPulse durante um ciclo dispara múltiplos passos!
  let stepHits = 0;
  let prev = 0;
  for (let i = 0; i < 60; i += 1) {
    const p = evaluateAnimationPose('caminhar', i * 0.02, ctx);
    if (p.stepPulseL > 0.62 && prev <= 0.62) stepHits += 1;
    prev = p.stepPulseL;
  }
  assert.ok(stepHits >= 1, 'marcha deve emitir pulsos sincronizados de passo');

  // Verifica que applyPoseToRig rotaciona patas da aranha de forma diferenciada (não bloco único!)
  const torso = createTorsoBones('aranha');
  const legL = createLegBones('esquerda', 'aranha', bounds);
  const fakeRig = {
    root: torso.root,
    pelvisAnchor: torso.pelvis,
    chestAnchor: torso.chest,
    headAnchor: torso.chest,
    torso,
    legL,
    boneCount: 8,
    fingerBoneCount: 0,
    tailBoneCount: 0,
    pawBoneCount: 2,
    helperGroup: torso.root,
    context: ctx,
    availableAnimations: [],
    basePelvisPos: torso.root.position.clone(),
    baseHeadRelChest: torso.chest.position.clone(),
    muzzleLocalL: torso.chest.position.clone(),
    muzzleLocalR: torso.chest.position.clone(),
    dorsalMuzzleLocal: torso.chest.position.clone(),
  };
  applyPoseToRig(fakeRig as unknown as Parameters<typeof applyPoseToRig>[0], pose);
  const leg0Rot = legL.multiLegs![0]!.rotation.y;
  const leg1Rot = legL.multiLegs![1]!.rotation.y;
  assert.ok(Math.abs(leg0Rot - leg1Rot) > 0.04, `patas adjacentes da aranha devem alternar ângulo (${leg0Rot.toFixed(3)} vs ${leg1Rot.toFixed(3)})`);
});

test('intemperismo PBR (desgaste, ferrugem, amassado) altera mapas assados, persiste em JSON e exporta em GLB', () => {
  const cleaned = cleanPbrLayer({ desgaste: 1.4, ferrugem: -0.2, amassado: 0.65 });
  assert.deepEqual(cleaned, { desgaste: 1, ferrugem: 0, amassado: 0.65 });

  const cfg = resolvePbrConfig({ robo: { todas: { desgaste: 0.7, ferrugem: 0.8, amassado: 0.75 } } });
  const eff = resolveEffectivePbr(cfg, 'acetinado', 'placa');
  assert.equal(eff.hasWeathering, true);
  assert.equal(eff.desgaste, 0.7);
  assert.equal(eff.ferrugem, 0.8);
  assert.equal(eff.amassado, 0.75);
  assert.ok(eff.cacheKey.includes('w70-80-75'));

  // Emissivo não deve sofrer desgaste/ferrugem pelo escopo genérico 'todas'
  const effEmissive = resolveEffectivePbr(cfg, 'acetinado', 'emissivo');
  assert.equal(effEmissive.ferrugem, 0);
  assert.equal(effEmissive.desgaste, 0);

  // Compara mapas PBR limpos vs desgastados/enferrujados/amassados
  const cleanMaps = bakeRegionMaps('placa', 'acetinado', '#3B82F6', 1, 64, 'padrao', ZERO_WEATHERING);
  const weatheredMaps = bakeRegionMaps('placa', 'acetinado', '#3B82F6', 1, 64, 'padrao', {
    desgaste: 0.7,
    ferrugem: 0.8,
    amassado: 0.8,
  });
  let colorDiff = 0;
  let normalDiff = 0;
  let roughDiff = 0;
  for (let i = 0; i < cleanMaps.baseColor.length; i += 4) {
    colorDiff += Math.abs(cleanMaps.baseColor[i]! - weatheredMaps.baseColor[i]!);
    normalDiff += Math.abs(cleanMaps.normal[i]! - weatheredMaps.normal[i]!);
    roughDiff += Math.abs(cleanMaps.metallicRoughness[i + 1]! - weatheredMaps.metallicRoughness[i + 1]!);
  }
  assert.ok(colorDiff > 10_000, 'desgaste/ferrugem devem alterar visivelmente o mapa de cor');
  assert.ok(normalDiff > 4_000, 'amassado/ferrugem devem alterar visivelmente o mapa de normais');
  assert.ok(roughDiff > 4_000, 'ferrugem/desgaste devem alterar o mapa de rugosidade');

  // Round-trip em receita JSON + exportação GLB
  const studio = createStudio('weather-rt');
  studio.dispatch({
    type: 'pbr.definir',
    regiao: 'todas',
    patch: { desgaste: 0.62, ferrugem: 0.45, amassado: 0.55 },
  });
  const json = serializeRecipe(studio.state().recipe);
  const parsed = parseRecipe(json);
  assert.ok(parsed.recipe);
  assert.equal(parsed.recipe.aparencia?.pbr?.robo?.todas?.desgaste, 0.62);
  assert.equal(parsed.recipe.aparencia?.pbr?.robo?.todas?.ferrugem, 0.45);
  assert.equal(parsed.recipe.aparencia?.pbr?.robo?.todas?.amassado, 0.55);

  const glb = exportRobotGlb(studio.robot());
  assert.ok(glb.byteLength > 20_000, 'GLB com textura desgastada exporta com sucesso');
});

test('motor de áudio procedural Web Audio API opera com segurança em headless e classifica sons por locomoção', () => {
  assert.equal(classifyFootstepKind('aranha'), 'skitter');
  assert.equal(classifyFootstepKind('centopeia'), 'skitter');
  assert.equal(classifyFootstepKind('centauro'), 'hoof');
  assert.equal(classifyFootstepKind('cobra'), 'slither');
  assert.equal(classifyFootstepKind('ave'), 'light');
  assert.equal(classifyFootstepKind('humanoide'), 'heavy');

  assert.equal(classifyThrusterMode('flutuante', false, 'caminhar'), 'hover');
  assert.equal(classifyThrusterMode('foguete', false, 'correr'), 'jet');
  assert.equal(classifyThrusterMode('tanque', false, 'caminhar'), 'tank');
  assert.equal(classifyThrusterMode('flutuante', false, 'parado'), 'off');

  const sound = createSoundEngine();
  assert.equal(sound.isMuted(), false);
  sound.playUiClick();
  sound.playTabSwitch();
  sound.playPartSwap();
  sound.playFootstep('skitter');
  sound.playWeaponFire('bazooka');
  sound.playMeleeImpact('lamina');
  sound.playJump();
  sound.playLand(true);
  sound.updateThruster(0.8, 'hover');

  const state = sound.getState();
  assert.ok(state.eventCount >= 8);
  assert.ok(state.recentEvents.includes('fire:bazooka'));
  assert.ok(state.recentEvents.includes('melee:lamina'));
  assert.ok(state.recentEvents.includes('step:skitter'));

  assert.equal(sound.toggleMuted(), true);
  assert.equal(sound.isMuted(), true);
  assert.equal(sound.toggleMuted(), false);
  sound.dispose();
});

test('biomecânica real da centopeia (Scolopendra): avanço para frente sem moonwalk, onda retrógrada, tronco reto andando vs onda S correndo e acoplamento total', () => {
  // 1. Ciclo da perna: durante balanço (lift > 0), sweep cresce (-1 -> +1, indo PARA FRENTE +Z); durante apoio (lift === 0), sweep decresce (+1 -> -1, empurrando PARA TRÁS -Z)!
  const dt = 0.05;
  let swingForwardChecks = 0;
  let stanceBackwardChecks = 0;
  for (let i = 0; i < 100; i += 1) {
    const ph = (i / 100) * Math.PI * 2;
    const c0 = evaluateCentipedeLegCycle(ph, 0.68);
    const c1 = evaluateCentipedeLegCycle(ph + dt, 0.68);
    if (!c0.inStance && !c1.inStance) {
      assert.ok(c1.sweep > c0.sweep, `no balanço o pé deve avançar para frente (${c0.sweep.toFixed(3)} -> ${c1.sweep.toFixed(3)})`);
      assert.ok(c0.lift >= 0, 'no balanço o pé ergue acima do chão');
      swingForwardChecks += 1;
    } else if (c0.inStance && c1.inStance) {
      assert.ok(c1.sweep < c0.sweep, `no apoio o pé deve empurrar para trás (${c0.sweep.toFixed(3)} -> ${c1.sweep.toFixed(3)})`);
      assert.equal(c0.lift, 0, 'no apoio o pé permanece firme no solo');
      stanceBackwardChecks += 1;
    }
  }
  assert.ok(swingForwardChecks > 20 && stanceBackwardChecks > 50, 'duty factor ~0.68 deve ter mais apoio do que balanço');

  // 2. Direção real em Three.js (+Z = frente, perna esquerda em +X):
  // Rotação Y em um vetor (+0.38, 0, 0) gera z' = -0.38 * sin(rotY).
  // No balanço (lift > 0), z' deve AUMENTAR (ir para frente +Z)!
  const studio = createStudio('centipede-biomech');
  studio.dispatch({ type: 'personalizacao.preset', id: 'centopeia_blindada' });
  const centRobot = studio.robot();
  const ctx = resolveRobotAnimationProfile(centRobot);
  assert.equal(ctx.locomotionProfile, 'centopeia');

  const segs = centRobot.appearance.personalizacao.tronco.segmentosColuna;
  const torso = createTorsoBones('centopeia', segs);
  const bounds = { minY: -0.45, maxY: 0.1, minZ: -0.5, maxZ: 0.5 };
  const legL = createLegBones('esquerda', 'centopeia', bounds, segs);
  const legR = createLegBones('direita', 'centopeia', bounds, segs);
  const rig = {
    root: torso.root,
    pelvisAnchor: torso.root,
    chestAnchor: torso.chest,
    headAnchor: torso.chest,
    torso,
    legL,
    legR,
    boneCount: 1 + segs + (1 + segs) * 2,
    fingerBoneCount: 0,
    tailBoneCount: 0,
    pawBoneCount: 4,
    helperGroup: torso.root,
    context: ctx,
    availableAnimations: [],
    basePelvisPos: torso.root.position.clone(),
    baseChestPos: torso.chest.position.clone(),
    baseHeadRelChest: torso.chest.position.clone(),
    muzzleLocalL: torso.chest.position.clone(),
    muzzleLocalR: torso.chest.position.clone(),
    dorsalMuzzleLocal: torso.chest.position.clone(),
  };

  // Testa caminhada vs corrida:
  const walkPose = evaluateAnimationPose('caminhar', 0.35, ctx);
  const runPose = evaluateAnimationPose('correr', 0.35, ctx);
  assert.ok(walkPose.centipede && runPose.centipede, 'centopeia deve expor parâmetros biomecânicos de marcha');
  assert.ok(walkPose.centipede.dutyFactor > runPose.centipede.dutyFactor + 0.12, 'caminhada deve ter duty factor maior que corrida');
  assert.ok(
    runPose.centipede.bodyUndulationAmp > walkPose.centipede.bodyUndulationAmp * 3.5,
    `corrida deve ter onda S lateral >3.5x mais pronunciada que caminhada (${runPose.centipede.bodyUndulationAmp} vs ${walkPose.centipede.bodyUndulationAmp})`,
  );

  // Verifica direção de avanço real em 3D na caminhada (sem moonwalking!)
  let forwardSwingVerified = 0;
  for (let step = 0; step < 80; step += 1) {
    const t0 = step * 0.015;
    const t1 = t0 + 0.01;
    const p0 = evaluateAnimationPose('caminhar', t0, ctx);
    const p1 = evaluateAnimationPose('caminhar', t1, ctx);
    applyPoseToRig(rig as unknown as Parameters<typeof applyPoseToRig>[0], p0);
    const rotY0 = legL.multiLegs![0]!.rotation.y;
    const rotZ0 = legL.multiLegs![0]!.rotation.z;
    applyPoseToRig(rig as unknown as Parameters<typeof applyPoseToRig>[0], p1);
    const rotY1 = legL.multiLegs![0]!.rotation.y;
    const rotZ1 = legL.multiLegs![0]!.rotation.z;
    // Perna esquerda erguida (rotZ > 0.06): zFoot = -0.38 * sin(rotY) deve avançar (+Z)!
    if (rotZ0 > 0.06 && rotZ1 > 0.06) {
      const zFoot0 = -0.38 * Math.sin(rotY0);
      const zFoot1 = -0.38 * Math.sin(rotY1);
      assert.ok(zFoot1 > zFoot0, `perna esquerda erguida deve avançar para +Z (${zFoot0.toFixed(4)} -> ${zFoot1.toFixed(4)})`);
      forwardSwingVerified += 1;
    }
  }
  assert.ok(forwardSwingVerified > 8, 'deve verificar múltiplos passos erguidos avançando para frente');

  // 3. Acoplamento perfeito tronco <-> pernas durante corrida em S (zero perna solta!)
  applyPoseToRig(rig as unknown as Parameters<typeof applyPoseToRig>[0], runPose);
  for (let i = 0; i < segs; i += 1) {
    const segX = torso.segments![i]!.position.x;
    const legLX = legL.multiLegs![i]!.position.x - 0.01;
    const legRX = legR.multiLegs![i]!.position.x + 0.01;
    assert.ok(Math.abs(segX - legLX) < 1e-5, `perna esquerda ${i} deve acompanhar exatamente o lateralX do tergito ${i}`);
    assert.ok(Math.abs(segX - legRX) < 1e-5, `perna direita ${i} deve acompanhar exatamente o lateralX do tergito ${i}`);
  }

  // 4. Convergência retrógrada: pernas adjacentes em apoio convergem formando grupos de apoio (< CENTIPEDE_SEG_STEP)
  const lag = walkPose.centipede.phaseLag;
  const amp = walkPose.centipede.sweepAmp;
  const cFront = evaluateCentipedeLegCycle(5.2, walkPose.centipede.dutyFactor);
  const cNext = evaluateCentipedeLegCycle(5.2 - lag, walkPose.centipede.dutyFactor);
  assert.ok(cFront.inStance && cNext.inStance, 'amostra de referência deve estar em apoio');
  const zFootFront = centipedeSegmentZ(0, segs) + 0.38 * Math.sin(cFront.sweep * amp);
  const zFootNext = centipedeSegmentZ(1, segs) + 0.38 * Math.sin(cNext.sweep * amp);
  assert.ok(
    Math.abs(zFootFront - zFootNext) < CENTIPEDE_SEG_STEP * 0.85,
    `pernas adjacentes em apoio devem convergir em cluster (${Math.abs(zFootFront - zFootNext).toFixed(3)}m < ${CENTIPEDE_SEG_STEP}m)`,
  );

  // 5. Pesos de skinning: cada perna da centopeia liga-se integralmente ao seu próprio osso (zero fatiamento!)
  const legPart = centRobot.parts.find((p) => p.slot === 'pernaEsquerda')!;
  const torsoPart = centRobot.parts.find((p) => p.slot === 'tronco')!;
  const legW = computeLegSkinWeights(legPart.part.regions.placa!.positions, 'centopeia', bounds, segs);
  const usedLegBones = new Set<number>();
  for (let i = 0; i < legW.skinIndices.length; i += 4) {
    const sum = legW.skinWeights[i]! + legW.skinWeights[i + 1]! + legW.skinWeights[i + 2]! + legW.skinWeights[i + 3]!;
    assert.ok(Math.abs(sum - 1) < 1e-4, 'pesos das pernas devem somar 1');
    usedLegBones.add(legW.skinIndices[i]!);
  }
  assert.equal(usedLegBones.size, segs, `todas as ${segs} pernas devem usar seu próprio osso dedicado`);

  const torsoW = computeTorsoSkinWeights(torsoPart.part.regions.placa!.positions, 'centopeia', segs);
  const usedTorsoBones = new Set<number>();
  for (let i = 0; i < torsoW.skinIndices.length; i += 4) {
    usedTorsoBones.add(torsoW.skinIndices[i]!);
  }
  assert.equal(usedTorsoBones.size, segs, `todos os ${segs} tergitos devem usar seu próprio osso dedicado`);

  // 6. Onda lateral produz guinada tangente coerente com a inclinação da curva
  const w0 = evaluateCentipedeBodyWave(0, 5, 0, 0.082, 1.18);
  assert.ok(w0.yaw > 0.25, `em phase=0 (x crescendo de seg1 para seg0), yaw tangente deve ser positivo (${w0.yaw.toFixed(3)})`);

  // 7. Zero barras de ferro pretas imóveis: buildFrame vazio para centopeia e 0 vértices presos no osso raiz 0!
  assert.equal(centRobot.frame.indices.length, 0, 'centopeia não deve emitir barras estáticas no frame Tinpet');
  const legJuntaW = computeLegSkinWeights(legPart.part.regions.junta!.positions, 'centopeia', bounds, segs);
  for (let i = 0; i < legJuntaW.skinIndices.length; i += 4) {
    assert.ok(legJuntaW.skinIndices[i]! >= 1, 'nenhum vértice de junta das pernas da centopeia pode ficar imóvel no osso 0');
  }
});

test('geração procedural aleatória (robo.gerarAleatorio) varia planos corporais, formas e cores mesmo partindo de um preset e respeita travas', () => {
  const studio = createStudio('48213');
  studio.dispatch({ type: 'personalizacao.preset', id: 'centopeia_blindada' });
  const initialHash = studio.robot().hash;

  const hashes = new Set<string>([initialHash]);
  const plans = new Set<string>();
  const locos = new Set<string>();
  const names = new Set<string>();

  for (let i = 0; i < 8; i += 1) {
    const res = studio.dispatch({ type: 'robo.gerarAleatorio' });
    assert.equal(res.ok, true);
    const robot = studio.robot();
    const errors = robot.diagnostics.filter((d) => d.severity === 'erro');
    assert.equal(errors.length, 0, `robô aleatório #${i} não pode ter erros: ${errors.map((e) => e.message).join('; ')}`);
    hashes.add(robot.hash);
    plans.add(robot.appearance.personalizacao.tronco.plano);
    locos.add(robot.appearance.personalizacao.pernas.locomocao);
    names.add(robot.recipe.nome);
  }

  assert.equal(hashes.size, 9, 'cada clique em Aleatório deve gerar um robô 3D distinto (zero clique morto!)');
  assert.ok(plans.size >= 3, `deve explorar múltiplos planos corporais (obteve: ${[...plans].join(', ')})`);
  assert.ok(locos.size >= 4, `deve explorar múltiplas locomoções (obteve: ${[...locos].join(', ')})`);
  assert.ok(names.size >= 6, 'deve atualizar o nome do robô gerado');

  // Determinismo com seed explícita
  studio.dispatch({ type: 'robo.gerarAleatorio', seed: '99117' });
  const hashA = studio.robot().hash;
  studio.dispatch({ type: 'robo.gerarAleatorio', seed: '99118' });
  studio.dispatch({ type: 'robo.gerarAleatorio', seed: '99117' });
  assert.equal(studio.robot().hash, hashA, 'mesma seed explícita deve gerar exatamente o mesmo robô');

  // Respeito às travas (cabeça travada mantém modelo e customização de cabeça)
  const lockedHead = studio.state().recipe.pecas.cabeca;
  const lockedHeadCustom = studio.robot().appearance.personalizacao.cabeca;
  studio.dispatch({ type: 'peca.travar', slot: 'cabeca', travada: true });
  studio.dispatch({ type: 'robo.gerarAleatorio' });
  assert.deepEqual(studio.state().recipe.pecas.cabeca, lockedHead);
  assert.deepEqual(studio.robot().appearance.personalizacao.cabeca, lockedHeadCustom);
});

test('biomecânica real da cobra (Naga Serpente): cadeia vertebral de 8 ossos, skinning por arco, onda horizontal no solo sem atravessar piso e cabeça estabilizada', () => {
  const studio = createStudio('naga-biomech');
  studio.dispatch({ type: 'personalizacao.preset', id: 'naga_serpente' });
  const naga = studio.robot();
  const ctx = resolveRobotAnimationProfile(naga);
  assert.equal(ctx.locomotionProfile, 'cobra');

  const legPart = naga.parts.find((p) => p.slot === 'pernaEsquerda')!;
  const positions = legPart.part.regions.placa!.positions;
  const bounds = { minY: -0.84, maxY: 0.05, minZ: -1.75, maxZ: 0.1 };
  const legL = createLegBones('esquerda', 'cauda_cobra', bounds);
  assert.equal(legL.snakeChain?.length, SNAKE_BONE_COUNT, 'cauda_cobra deve criar cadeia vertebral contínua de 8 ossos');

  // Verifica skinning por polilinha: soma === 1 e cobre todas as vértebras ao longo da serpente!
  const skin = computeLegSkinWeights(positions, 'cauda_cobra', bounds);
  const usedBones = new Set<number>();
  for (let i = 0; i < skin.skinIndices.length; i += 4) {
    const sum = skin.skinWeights[i]! + skin.skinWeights[i + 1]! + skin.skinWeights[i + 2]! + skin.skinWeights[i + 3]!;
    assert.ok(Math.abs(sum - 1) < 1e-4, 'pesos vertebrais da cobra devem somar 1');
    usedBones.add(skin.skinIndices[i]!);
    if (skin.skinWeights[i + 1]! > 0.05) usedBones.add(skin.skinIndices[i + 1]!);
  }
  assert.equal(usedBones.size, SNAKE_BONE_COUNT, 'todos os 8 ossos vertebrais devem receber vértices da serpente');

  // Verifica estabilidade no chão (pelvis.x === 0 e ossos 2..6 sem pitch vertical em caminhar/correr) + estabilização cranial!
  const torso = createTorsoBones('humanoide');
  const rig = {
    root: torso.root,
    pelvisAnchor: torso.root,
    chestAnchor: torso.chest,
    headAnchor: torso.chest,
    torso,
    legL,
    boneCount: 11,
    fingerBoneCount: 0,
    tailBoneCount: 0,
    pawBoneCount: 0,
    helperGroup: torso.root,
    context: ctx,
    availableAnimations: [],
    basePelvisPos: torso.root.position.clone(),
    baseChestPos: torso.chest.position.clone(),
    baseHeadRelChest: torso.chest.position.clone(),
    muzzleLocalL: torso.chest.position.clone(),
    muzzleLocalR: torso.chest.position.clone(),
    dorsalMuzzleLocal: torso.chest.position.clone(),
  };

  for (const anim of ['parado', 'caminhar', 'correr'] as const) {
    const pose = evaluateAnimationPose(anim, 0.45, ctx);
    assert.equal(pose.pelvis.x, 0, `${anim}: pelvis.x deve ser 0 para o corpo serpentino nunca flutuar nem furar o chão`);
    assert.ok(pose.snake, `${anim}: pose da cobra deve fornecer SnakeGaitParams`);
    applyPoseToRig(rig as unknown as Parameters<typeof applyPoseToRig>[0], pose);
    for (let b = 2; b < SNAKE_BONE_COUNT; b += 1) {
      assert.equal(legL.snakeChain![b]!.rotation.x, 0, `${anim}: vértebra de solo ${b} deve girar apenas no plano horizontal XZ`);
    }
  }

  // Onda diferencial acumula exatamente o ângulo alvo mundial (sem espiralar em nó!)
  let accum = 0;
  for (let i = 0; i < SNAKE_BONE_COUNT; i += 1) {
    accum += evaluateSnakeSpineJointYaw(i, 1.2, 0.78, 1.05, 0);
    const target = evaluateSnakeSpineWorldYaw(i, 1.2, 0.78, 1.05, 0);
    assert.ok(Math.abs(accum - target) < 1e-6, `soma diferencial na vértebra ${i} deve igualar o ângulo alvo mundial`);
  }

  // Estabilização da cabeça durante caminhada (guinada resultante da cabeça < 25% da guinada da cintura!)
  const walkPeak = evaluateAnimationPose('caminhar', 0, ctx);
  const netHeadYaw = Math.abs(walkPeak.pelvis.y + walkPeak.spine.y + walkPeak.chest.y + walkPeak.head.y);
  assert.ok(
    netHeadYaw < Math.abs(walkPeak.pelvis.y) * 0.25,
    `cabeça da Naga deve permanecer estabilizada (${netHeadYaw.toFixed(3)} rad vs pelvis ${Math.abs(walkPeak.pelvis.y).toFixed(3)} rad)`,
  );
});

test('biomecânica real de quadrúpede (Lobo): passo lateral 4-tempos com >=2.5 patas apoiadas e galope rotativo com flexão de coluna e fase aérea', () => {
  const studio = createStudio('wolf-biomech');
  studio.dispatch({ type: 'personalizacao.preset', id: 'lobo_quadrupede' });
  const wolf = studio.robot();
  const ctx = resolveRobotAnimationProfile(wolf);
  assert.equal(ctx.locomotionProfile, 'quadrupede');

  // 1. Ciclo de pata quadrúpede: apoio (dutyFactor 0.66) empurra para trás, balanço ergue e avança
  let stanceCount = 0;
  for (let i = 0; i < 100; i += 1) {
    const c = evaluateQuadrupedLimbCycle((i / 100) * Math.PI * 2, 0.66);
    if (c.inStance) {
      stanceCount += 1;
      assert.equal(c.lift, 0);
    } else {
      assert.ok(c.lift >= 0);
    }
  }
  assert.ok(stanceCount >= 62 && stanceCount <= 70, `dutyFactor 0.66 deve manter ~66% do ciclo em apoio (obteve ${stanceCount}%)`);

  // 2. Passo 4-tempos: patas dianteira e traseira do mesmo lado têm defasagem (~25% do ciclo) e média >= 2.5 patas no chão
  let totalPlanted = 0;
  const samples = 64;
  for (let i = 0; i < samples; i += 1) {
    const w = (i / samples) * Math.PI * 2;
    const planted =
      (evaluateQuadrupedLimbCycle(w, 0.66).inStance ? 1 : 0) +
      (evaluateQuadrupedLimbCycle(w - Math.PI * 0.5, 0.66).inStance ? 1 : 0) +
      (evaluateQuadrupedLimbCycle(w - Math.PI, 0.66).inStance ? 1 : 0) +
      (evaluateQuadrupedLimbCycle(w - Math.PI * 1.5, 0.66).inStance ? 1 : 0);
    totalPlanted += planted;
  }
  const avgPlanted = totalPlanted / samples;
  assert.ok(avgPlanted >= 2.5, `passo lateral 4-tempos deve manter em média >=2.5 patas apoiadas (${avgPlanted.toFixed(2)})`);

  // 3. Galope rotativo: fase aérea real (airHeight > 0.2), flexão dorsoventral forte da coluna e estabilização cervical!
  let maxAir = 0;
  let minSpine = Infinity;
  let maxSpine = -Infinity;
  let maxHeadNetPitch = 0;
  for (let i = 0; i < 60; i += 1) {
    const pose = evaluateAnimationPose('correr', i * 0.02, ctx);
    if (pose.airHeight > maxAir) maxAir = pose.airHeight;
    const spineBend = pose.pelvis.x - pose.spine.x;
    if (spineBend < minSpine) minSpine = spineBend;
    if (spineBend > maxSpine) maxSpine = spineBend;
    const netHead = Math.abs(pose.pelvis.x + pose.spine.x + pose.chest.x + pose.head.x);
    if (netHead > maxHeadNetPitch) maxHeadNetPitch = netHead;
  }
  assert.ok(maxAir > 0.25, `galope feral deve ter fase de suspensão aérea clara (maxAir=${maxAir.toFixed(2)})`);
  assert.ok(maxSpine - minSpine > 0.45, `galope deve ter flexão/extensão expressiva da coluna (${(maxSpine - minSpine).toFixed(2)} rad)`);
  assert.ok(maxHeadNetPitch < 0.14, `cabeça do lobo deve permanecer estabilizada no horizonte durante o galope (${maxHeadNetPitch.toFixed(3)} rad)`);
});

