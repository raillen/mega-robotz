import assert from 'node:assert/strict';
import test from 'node:test';

import { pushSculptedBlade } from '../src/core/geometry/mecha-details.ts';
import { bakeRegionMaps, ZERO_WEATHERING } from '../src/core/materials/recipes.ts';
import { exportRobotGlb } from '../src/export/glb.ts';
import { createSketch, finalizeSketch } from '../src/generators/sketch.ts';
import { cleanPbrLayer, resolveEffectivePbr, resolvePbrConfig } from '../src/model/pbr-material.ts';
import { parseRecipe, serializeRecipe } from '../src/studio/recipe-io.ts';
import { createStudio } from '../src/studio/studio.ts';
import { classifyFootstepKind, classifyThrusterMode, createSoundEngine } from '../src/viewer/audio.ts';
import {
  applyPoseToRig,
  createLegBones,
  createTorsoBones,
  evaluateAnimationPose,
  impactStrikeCurve,
  resolveRobotAnimationProfile,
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
  const part = finalizeSketch(sketch);
  const mesh = part.regions.placa;
  assert.ok(mesh && mesh.indices.length > 60, 'lâmina deve ter malha chanfrada rica');
  const bladeWidth = part.bounds.max[2] - part.bounds.min[2];
  const bladeThickness = part.bounds.max[0] - part.bounds.min[0];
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

test('rigs não-bípedes (aranha, centopeia, tentáculos, centauro) têm 5 ossos multi-patas independentes e curva de impacto nítida', () => {
  const bounds = { minY: -0.9, maxY: 0, minZ: -0.4, maxZ: 0.4 };
  for (const loco of ['aranha', 'centopeia', 'tentaculos', 'centauro'] as const) {
    const legBones = createLegBones('esquerda', loco, bounds);
    assert.equal(legBones.skeleton.bones.length, 5, `${loco} deve ter 5 ossos no rig da perna`);
    assert.ok(legBones.multiLegs && legBones.multiLegs.length === 4, `${loco} deve expor 4 ossos/patas articulados`);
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
