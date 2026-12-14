import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { DEFAULT_APPEARANCE, PROPORTION_KEYS } from '../src/model/appearance.ts';
import { DEFAULT_CUSTOMIZATION, effectiveLegLocomotion } from '../src/model/customization.ts';
import { DEFAULT_PBR_CONFIG, hasAnyCustomPbr } from '../src/model/pbr-material.ts';
import { createStudio } from '../src/studio/studio.ts';
import {
  applyPoseToRig,
  createArmBones,
  createLegBones,
  createTailBones,
  createTorsoBones,
  createWingBones,
  evaluateAnimationPose,
  resolveRobotAnimationProfile,
  type CharacterRig,
} from '../src/viewer/rig.ts';
import {
  createSelfCollisionState,
  resolveRigSelfCollisions,
  weaponCollisionProfile,
} from '../src/viewer/self-collision.ts';

function buildHeadlessRig(robot: ReturnType<ReturnType<typeof createStudio>['robot']>): CharacterRig {
  const ctx = resolveRobotAnimationProfile(robot);
  const custom = robot.appearance.personalizacao;
  const plan = custom.tronco.plano;
  const loco = effectiveLegLocomotion(custom);
  const segs = custom.tronco.segmentosColuna;

  const root = new THREE.Group();
  const pelvisAnchor = new THREE.Group();
  pelvisAnchor.position.set(0, 0.9, 0);
  root.add(pelvisAnchor);

  const chestAnchor = new THREE.Group();
  chestAnchor.position.set(0, 0.24, 0);
  pelvisAnchor.add(chestAnchor);

  const headAnchor = new THREE.Group();
  headAnchor.position.set(0, 0.28, 0);
  chestAnchor.add(headAnchor);

  const torso = createTorsoBones(plan, segs);
  pelvisAnchor.add(torso.root);

  const armL = createArmBones('esquerda', ctx.leftArmMode);
  const armR = createArmBones('direita', ctx.rightArmMode);
  const armLG = new THREE.Group();
  armLG.position.set(0.24, 0.14, 0);
  armLG.add(armL.root);
  chestAnchor.add(armLG);

  const armRG = new THREE.Group();
  armRG.position.set(-0.24, 0.14, 0);
  armRG.add(armR.root);
  chestAnchor.add(armRG);

  const bounds = { minY: -0.9, maxY: 0, minZ: -0.45, maxZ: 0.45 };
  const legL = createLegBones('esquerda', loco, bounds, segs);
  const legR = createLegBones('direita', loco, bounds, segs);
  const legLG = new THREE.Group();
  legLG.position.set(0.14, 0, 0);
  legLG.add(legL.root);
  pelvisAnchor.add(legLG);

  const legRG = new THREE.Group();
  legRG.position.set(-0.14, 0, 0);
  legRG.add(legR.root);
  pelvisAnchor.add(legRG);

  const tail = ctx.hasTail ? createTailBones(0.75, [0, 0.25, -0.8]) : undefined;
  if (tail) {
    const tailG = new THREE.Group();
    tailG.position.set(0, 0.04, -0.18);
    tailG.add(tail.root);
    pelvisAnchor.add(tailG);
  }

  const wings = ctx.wingType !== 'nenhuma' ? createWingBones() : undefined;
  if (wings) {
    const wingG = new THREE.Group();
    wingG.position.set(0, 0.12, -0.14);
    wingG.add(wings.root);
    chestAnchor.add(wingG);
  }

  const wpL = weaponCollisionProfile(ctx.leftArmMode, ctx.rangedLeft, ctx.meleeLeft);
  const wpR = weaponCollisionProfile(ctx.rightArmMode, ctx.rangedRight, ctx.meleeRight);

  root.updateMatrixWorld(true);

  return {
    root,
    pelvisAnchor,
    chestAnchor,
    headAnchor,
    dimensions: {
      torsoRadius: 0.16,
      torsoWidth: 0.24 * custom.tronco.largura,
      torsoDepth: 0.22 * custom.tronco.profundidade,
      headRadius: 0.15,
      headHeight: 0.23,
      headSnoutOffset: ctx.headMouth === 'tromba' ? 0.2 : ctx.headMouth === 'bico_galinha' ? 0.14 : 0,
      armRadiusL: wpL.radius,
      armRadiusR: wpR.radius,
      weaponReachL: wpL.reach,
      weaponReachR: wpR.reach,
      legRadius: 0.075,
      wingSpan: 0.44 * custom.asas.envergadura,
      hasBackPod: ctx.backPodType !== 'nenhum',
      backPodRadius: 0.13,
      hasTail: ctx.hasTail,
    },
    torso,
    armL,
    armR,
    legL,
    legR,
    ...(tail ? { tail } : {}),
    ...(wings ? { wings } : {}),
    boneCount: 32,
    fingerBoneCount: 10,
    tailBoneCount: tail ? 5 : 0,
    pawBoneCount: 4,
    helperGroup: new THREE.Group(),
    context: ctx,
    availableAnimations: [],
    basePelvisPos: pelvisAnchor.position.clone(),
    baseChestPos: chestAnchor.position.clone(),
    baseHeadRelChest: headAnchor.position.clone(),
    muzzleLocalL: new THREE.Vector3(),
    muzzleLocalR: new THREE.Vector3(),
    dorsalMuzzleLocal: new THREE.Vector3(),
  };
}

test('1. Animações condicionadas aos elementos reais da cabeça, corpo e armas (incluindo postura de espécie em ações)', () => {
  // 1a. Cabeça: bico_galinha gera bicada/bobbing distinta de cabeça neutra; chifres mudam postura de combate/investida
  const sNeutral = createStudio('anim-cond-1');
  sNeutral.dispatch({
    type: 'personalizacao.definir',
    patch: {
      cabeca: { boca: 'nenhuma', chifre: 'nenhum', orelha: 'nenhuma', crista: 'nenhuma', olhosForma: 'redondo' },
    },
  });
  const ctxNeutral = resolveRobotAnimationProfile(sNeutral.robot());

  const sBeak = createStudio('anim-cond-1');
  sBeak.dispatch({
    type: 'personalizacao.definir',
    patch: {
      cabeca: { boca: 'bico_galinha', chifre: 'nenhum', orelha: 'nenhuma', crista: 'crista_galinha', olhosForma: 'redondo' },
    },
  });
  const ctxBeak = resolveRobotAnimationProfile(sBeak.robot());
  assert.equal(ctxBeak.headMouth, 'bico_galinha');
  assert.equal(ctxBeak.headCrest, 'crista_galinha');

  const walkNeutral = evaluateAnimationPose('caminhar', 0.3, ctxNeutral);
  const walkBeak = evaluateAnimationPose('caminhar', 0.3, ctxBeak);
  assert.ok(
    Math.abs(walkBeak.head.x - walkNeutral.head.x) > 0.03,
    `bico_galinha + crista deve alterar o movimento cefálico na caminhada (${walkBeak.head.x.toFixed(3)} vs ${walkNeutral.head.x.toFixed(3)})`,
  );

  // 1b. Armas: bazooka no braço direito vs escudo no braço esquerdo condicionam a pose parada e de disparo
  const sWeapons = createStudio('anim-cond-2');
  sWeapons.dispatch({
    type: 'personalizacao.definir',
    patch: {
      bracoDireito: { modo: 'bazooka' },
      bracoEsquerdo: { modo: 'escudo' },
      tronco: { blindagem: 'pesada' },
    },
  });
  const ctxWeapons = resolveRobotAnimationProfile(sWeapons.robot());
  const idleWeapons = evaluateAnimationPose('parado', 0.5, ctxWeapons);
  const idleBase = evaluateAnimationPose('parado', 0.5, ctxNeutral);
  assert.ok(
    Math.abs(idleWeapons.armR.shoulder.x - idleBase.armR.shoulder.x) > 0.05,
    'bazooka no braço direito deve elevar/apoiar o ombro diferente de braço padrão',
  );
  assert.ok(
    Math.abs(idleWeapons.armL.elbow - idleBase.armL.elbow) > 0.05,
    'escudo no braço esquerdo deve posicionar o antebraço em guarda',
  );

  // 1c. Corpo: Naga (cobra) disparando ou defendendo preserva pelvis.x === 0 e onda snake ativa!
  const sNaga = createStudio('anim-cond-naga');
  sNaga.dispatch({ type: 'personalizacao.preset', id: 'naga_serpente' });
  sNaga.dispatch({ type: 'personalizacao.definir', patch: { bracoDireito: { modo: 'canhao' } } });
  const ctxNaga = resolveRobotAnimationProfile(sNaga.robot());
  assert.equal(ctxNaga.locomotionProfile, 'cobra');
  const fireNaga = evaluateAnimationPose('disparar', 0.4, ctxNaga);
  assert.equal(fireNaga.pelvis.x, 0, 'Naga disparando deve manter pelvis.x = 0 para não afundar no solo');
  assert.ok(fireNaga.snake, 'Naga disparando deve preservar SnakeGaitParams');

  // 1d. Kraken (tentaculos) em defesa preserva OctopusGaitParams
  const sKraken = createStudio('anim-cond-kraken');
  sKraken.dispatch({ type: 'personalizacao.preset', id: 'kraken_abissal' });
  const ctxKraken = resolveRobotAnimationProfile(sKraken.robot());
  const defKraken = evaluateAnimationPose('defesa', 0.4, ctxKraken);
  assert.ok(defKraken.octopus, 'Kraken em defesa deve preservar OctopusGaitParams');
});

test('2. Física de autocolisão de corpo inteiro resolve colisões em bípede, centauro, aranha, kraken, naga e armas largas sem NaN', () => {
  // 2a. Bípede com escudo largo e braços forçados para dentro do tronco/cabeça/pernas
  const sBip = createStudio('sc-biped');
  sBip.dispatch({
    type: 'personalizacao.definir',
    patch: {
      bracoDireito: { modo: 'martelo', comprimento: 1.3 },
      bracoEsquerdo: { modo: 'escudo', grossura: 1.25 },
      tronco: { blindagem: 'pesada', largura: 1.25 },
      cauda: { tipo: 'escorpiao', comprimento: 1.3 },
      asas: { tipo: 'penas', envergadura: 1.35 },
      dorso: { tipo: 'tanque' },
      cabeca: { boca: 'tromba' },
    },
  });
  const rigBip = buildHeadlessRig(sBip.robot());
  const stBip = createSelfCollisionState();
  // Força interpenetração severa: braços para dentro do tronco e cauda para frente na cabeça
  rigBip.armL!.shoulder.rotation.z = -0.85;
  rigBip.armR!.shoulder.rotation.z = 0.85;
  rigBip.legL!.hip.rotation.z = -0.5;
  rigBip.legR!.hip.rotation.z = 0.5;
  for (const b of rigBip.tail!.chain) b.rotation.x = 0.65;

  const repBip = resolveRigSelfCollisions(rigBip, stBip, 0.03, true);
  assert.ok(repBip.activeAvoidances >= 2, `deve detectar e resolver múltiplas autocolisões (obteve ${repBip.activeAvoidances})`);
  assert.ok(repBip.totalDeflectionDeg > 5, `deve aplicar deflexões angulares reais (${repBip.totalDeflectionDeg}°)`);
  assert.ok(Number.isFinite(rigBip.armL!.shoulder.rotation.z));
  assert.ok(Number.isFinite(rigBip.legL!.hip.rotation.z));

  // 2b. Centauro: patas equinas dianteiras/traseiras colidindo entre si devem gerar desvio real em centauroL/R
  const sCent = createStudio('sc-centauro');
  const centRes = sCent.dispatch({ type: 'personalizacao.preset', id: 'centauro_aco' });
  assert.equal(centRes.ok, true);
  const rigCent = buildHeadlessRig(sCent.robot());
  const stCent = createSelfCollisionState();
  // Força patas dianteiras esquerda e direita a se cruzarem no centro
  rigCent.legL!.multiLegs![0]!.rotation.z = -0.45;
  rigCent.legR!.multiLegs![0]!.rotation.z = 0.45;
  const repCent = resolveRigSelfCollisions(rigCent, stCent, 0.03, true);
  assert.ok(
    repCent.collidingPairs.some((p) => p.includes('Pata')),
    `centauro deve detectar colisão nas patas equinas (obteve: ${repCent.collidingPairs.join(', ')})`,
  );
  assert.ok(stCent.centauroL[0]! > 0.05 && stCent.centauroR[0]! < -0.05, 'centauro deve abrir as patas em z para fora');

  // 2c. Naga, Kraken e Aranha rodam 10 frames de animação com zero NaN
  for (const presetId of ['naga_serpente', 'kraken_abissal', 'aranha_cacadora', 'centopeia_blindada'] as const) {
    const st = createStudio(`sc-${presetId}`);
    st.dispatch({ type: 'personalizacao.preset', id: presetId });
    const rig = buildHeadlessRig(st.robot());
    const colState = createSelfCollisionState();
    for (let f = 0; f < 10; f += 1) {
      const pose = evaluateAnimationPose('correr', f * 0.08, rig.context);
      applyPoseToRig(rig, pose);
      const rep = resolveRigSelfCollisions(rig, colState, 0.016, true);
      assert.ok(Number.isFinite(rep.totalDeflectionDeg), `${presetId} frame ${f} deve produzir deflexão finita`);
      assert.ok(Number.isFinite(rig.headAnchor.rotation.x), `${presetId} cabeça finita`);
    }
  }
});

test('3. Botão Restaurar (robo.restaurar) restaura 100% das configurações ao padrão de fábrica', () => {
  const studio = createStudio('48213');
  const initialState = structuredClone({
    seed: studio.state().seed,
    recipe: studio.state().recipe,
    travas: [...studio.state().travas],
  });

  // Altera praticamente tudo: aleatório, nome, chassi, cores globais e por encaixe, PBR, proporções, customização e travas
  studio.dispatch({ type: 'robo.gerarAleatorio', seed: '77777' });
  studio.dispatch({ type: 'robo.nome', nome: 'Modificado' });
  studio.dispatch({ type: 'robo.armacao', chassi: 'esguia' });
  studio.dispatch({ type: 'cores.definir', regiao: 'placa', cor: '#FF0088' });
  studio.dispatch({ type: 'cores.definir', slot: 'cabeca', regiao: 'emissivo', cor: '#00FFAA' });
  studio.dispatch({ type: 'acabamento.definir', acabamento: 'metalico' });
  studio.dispatch({ type: 'pbr.definir', regiao: 'todas', patch: { rugosidade: 0.11, metalicidade: 0.95, desgaste: 0.6, ferrugem: 0.4 } });
  studio.dispatch({ type: 'pbr.definir', slot: 'bracoDireito', regiao: 'placa', patch: { texturaPreset: 'fibra_carbono' } });
  studio.dispatch({ type: 'proporcao.definir', chave: 'altura', valor: 1.25 });
  studio.dispatch({ type: 'peca.travar', slot: 'cabeca', travada: true });
  studio.dispatch({ type: 'peca.travar', slot: 'tronco', travada: true });

  const res = studio.dispatch({ type: 'robo.restaurar' });
  assert.equal(res.ok, true);

  const restored = studio.state();
  const app = studio.robot().appearance;
  assert.equal(restored.seed, '48213');
  assert.equal(restored.travas.size, 0);
  assert.equal(app.acabamento, DEFAULT_APPEARANCE.acabamento);
  assert.equal(app.modoCores, DEFAULT_APPEARANCE.modoCores);
  assert.deepEqual(app.cores, {});
  assert.deepEqual(app.coresPorEncaixe, {});
  assert.deepEqual(app.proporcoes, DEFAULT_APPEARANCE.proporcoes);
  assert.deepEqual(app.personalizacao, DEFAULT_CUSTOMIZATION);
  assert.equal(hasAnyCustomPbr(app.pbr), false);
  assert.deepEqual(app.pbr, DEFAULT_PBR_CONFIG);
  assert.deepEqual(
    { seed: restored.seed, recipe: restored.recipe, travas: [...restored.travas] },
    initialState,
  );
});

test('4. Algoritmo de aleatoriedade (robo.gerarAleatorio) utiliza todas as categorias de configuração sem anular por_peca nem PBR', () => {
  const studio = createStudio('rand-coverage-0');
  const seenColorModes = new Set<string>();
  const seenChassis = new Set<string>();
  const seenFinishes = new Set<string>();
  let sawPorPecaUnclobbered = false;
  let sawPerSlotColors = false;
  let sawPbrRoughMetal = false;
  let sawPbrNormalScale = false;
  let sawPbrWeathering = false;
  let sawPbrRegionOverride = false;
  let sawPbrSlotOverride = false;
  const variedProps = new Set<string>();

  for (let i = 0; i < 36; i += 1) {
    const res = studio.dispatch({ type: 'robo.gerarAleatorio', seed: `cov-${i * 137 + 19}` });
    assert.equal(res.ok, true);
    const r = studio.robot();
    const a = r.appearance;
    seenColorModes.add(a.modoCores);
    seenChassis.add(r.recipe.chassi);
    seenFinishes.add(a.acabamento);

    if (a.modoCores === 'por_peca' && Object.keys(a.cores).length === 0) {
      sawPorPecaUnclobbered = true;
    }
    if (Object.keys(a.coresPorEncaixe).length > 0) {
      sawPerSlotColors = true;
    }
    const gPbr = a.pbr.robo.todas;
    if (gPbr?.rugosidade !== undefined && gPbr?.metalicidade !== undefined) sawPbrRoughMetal = true;
    if (gPbr?.forcaNormal !== undefined || gPbr?.escalaTextura !== undefined) sawPbrNormalScale = true;
    if ((gPbr?.desgaste ?? 0) > 0 || (gPbr?.ferrugem ?? 0) > 0 || (gPbr?.amassado ?? 0) > 0) sawPbrWeathering = true;
    if (a.pbr.robo.placa || a.pbr.robo.acento || a.pbr.robo.junta) sawPbrRegionOverride = true;
    if (Object.keys(a.pbr.porEncaixe).length > 0) sawPbrSlotOverride = true;

    for (const k of PROPORTION_KEYS) {
      if (Math.abs(a.proporcoes[k] - DEFAULT_APPEARANCE.proporcoes[k]) > 0.04) variedProps.add(k);
    }
  }

  assert.ok(seenColorModes.has('por_peca') && seenColorModes.has('unica'), 'deve usar ambos os modos de cor');
  assert.ok(sawPorPecaUnclobbered, 'no modo por_peca não pode sobrescrever todas as cores globais');
  assert.ok(sawPerSlotColors, 'deve utilizar pintura individual por encaixe (coresPorEncaixe)');
  assert.ok(seenChassis.has('larga') && seenChassis.has('esguia'), 'deve utilizar ambos os chassis');
  assert.ok(seenFinishes.size >= 3, 'deve variar acabamentos');
  assert.ok(sawPbrRoughMetal, 'deve randomizar rugosidade e metalicidade PBR');
  assert.ok(sawPbrNormalScale, 'deve randomizar relevo (forcaNormal) e escala UV (escalaTextura)');
  assert.ok(sawPbrWeathering, 'deve randomizar intemperismo (desgaste/ferrugem/amassado)');
  assert.ok(sawPbrRegionOverride, 'deve randomizar overrides PBR por região');
  assert.ok(sawPbrSlotOverride, 'deve randomizar overrides PBR por encaixe');
  assert.equal(variedProps.size, PROPORTION_KEYS.length, 'deve variar todas as 7 proporções');
});
