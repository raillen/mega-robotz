import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  ARM_MODES,
  BACK_POD_TYPES,
  BODY_PLANS,
  CREST_TYPES,
  EAR_TYPES,
  EYE_SHAPES,
  FOOT_TYPES,
  HAND_TYPES,
  HORN_TYPES,
  LEG_LOCOMOTIONS,
  MOUTH_TYPES,
  SKULL_SHAPES,
  TAIL_TYPES,
  WING_TYPES,
} from '../src/model/customization.ts';
import { createStudio } from '../src/studio/studio.ts';
import {
  applyPoseToRig,
  computeLegSkinWeights,
  computeTailSkinWeights,
  createArmBones,
  createLegBones,
  createTailBones,
  createTorsoBones,
  createWingBones,
  evaluateAnimationPose,
  evaluateOctopusTentaclePose,
  makeRigContext,
  resolveRobotAnimationProfile,
  type CharacterRig,
} from '../src/viewer/rig.ts';
import {
  closestPointsBetweenSegments,
  createSelfCollisionState,
  detectCapsuleCollision,
  resolveRigSelfCollisions,
} from '../src/viewer/self-collision.ts';
import {
  armModeArt,
  backPodArt,
  bodyPlanArt,
  finishArt,
  footArt,
  handArt,
  headPartArt,
  locomotionArt,
  tailArt,
  wingArt,
} from '../src/viewer/visual-cards.ts';

function buildMinimalTestRig(): CharacterRig {
  const root = new THREE.Group();
  const pelvisAnchor = new THREE.Group();
  pelvisAnchor.position.set(0, 0.92, 0);
  const chestAnchor = new THREE.Group();
  chestAnchor.position.set(0, 0.36, 0);
  const headAnchor = new THREE.Group();
  headAnchor.position.set(0, 0.24, 0);

  pelvisAnchor.add(chestAnchor);
  chestAnchor.add(headAnchor);
  root.add(pelvisAnchor);

  const torso = createTorsoBones('humanoide');
  pelvisAnchor.add(torso.root);

  const armL = createArmBones('esquerda', 'padrao');
  const armR = createArmBones('direita', 'padrao');
  const armLGroup = new THREE.Group();
  armLGroup.position.set(0.24, 0.22, 0);
  armLGroup.add(armL.shoulder);
  const armRGroup = new THREE.Group();
  armRGroup.position.set(-0.24, 0.22, 0);
  armRGroup.add(armR.shoulder);
  chestAnchor.add(armLGroup, armRGroup);

  const legBounds = { minY: -0.88, maxY: 0.02, minZ: -0.08, maxZ: 0.14 };
  const legL = createLegBones('esquerda', 'padrao', legBounds);
  const legR = createLegBones('direita', 'padrao', legBounds);
  const legLGroup = new THREE.Group();
  legLGroup.position.set(0.11, -0.02, 0);
  legLGroup.add(legL.hip);
  const legRGroup = new THREE.Group();
  legRGroup.position.set(-0.11, -0.02, 0);
  legRGroup.add(legR.hip);
  pelvisAnchor.add(legLGroup, legRGroup);

  const tail = createTailBones(1.3, [0, 0.9, -0.4], [
    [0, 0, 0],
    [0, 0.16, -0.34],
    [0, 0.62, -0.48],
    [0, 1.08, -0.28],
    [0, 1.18, 0.08],
  ]);
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, -0.02, -0.14);
  tailGroup.add(tail.root);
  pelvisAnchor.add(tailGroup);

  const wings = createWingBones();
  const wingGroup = new THREE.Group();
  wingGroup.position.set(0, 0.2, -0.16);
  wingGroup.add(wings.root);
  chestAnchor.add(wingGroup);

  root.updateMatrixWorld(true);

  const allBones = [
    ...torso.skeleton.bones,
    ...armL.skeleton.bones,
    ...armR.skeleton.bones,
    ...legL.skeleton.bones,
    ...legR.skeleton.bones,
    ...tail.skeleton.bones,
    ...wings.skeleton.bones,
  ];

  const context = makeRigContext({ tailAttackKind: 'escorpiao' });

  return {
    root,
    pelvisAnchor,
    chestAnchor,
    headAnchor,
    torso,
    armL,
    armR,
    legL,
    legR,
    tail,
    wings,
    boneCount: allBones.length,
    fingerBoneCount: 10,
    pawBoneCount: 4,
    tailBoneCount: 5,
    helperGroup: new THREE.Group(),
    context,
    availableAnimations: [],
    basePelvisPos: new THREE.Vector3(0, 0.92, 0),
    baseChestPos: new THREE.Vector3(0, 0.36, 0),
    baseHeadRelChest: new THREE.Vector3(0, 0.24, 0),
    muzzleLocalL: new THREE.Vector3(0, -0.5, 0.1),
    muzzleLocalR: new THREE.Vector3(0, -0.5, 0.1),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.3, 0.1),
  };
}

function meshMinMaxY(positions: Float32Array): { minY: number; maxY: number } {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i]!;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minY, maxY };
}

test('rabo de escorpião ampliado (~50%+ maior e mais alto) ultrapassa a cabeça sem atravessar o crânio', () => {
  const studio = createStudio('scorp-clearance');
  studio.dispatch({
    type: 'personalizacao.definir',
    patch: {
      cauda: { tipo: 'escorpiao', comprimento: 1.0 },
      dorso: { tipo: 'propulsor' },
      asas: { tipo: 'penas' },
    },
  });
  const robot = studio.robot();
  const tailAtt = robot.attachments.find((a) => a.id === 'tail');
  const headPart = robot.parts.find((p) => p.slot === 'cabeca');
  assert.ok(tailAtt, 'anexo de cauda de escorpião deve existir');
  assert.ok(headPart, 'peça de cabeça deve existir');

  const tailPlaca = tailAtt.regions.placa;
  assert.ok(tailPlaca, 'cauda deve possuir malha placa');
  const tailRange = meshMinMaxY(tailPlaca.positions);
  const tailWorldMaxY = tailAtt.position[1] + tailRange.maxY * tailAtt.scale[1];
  const headWorldMaxY = headPart.socket[1] + headPart.part.bounds.max[1] * headPart.scale[1];
  const tailHeightSpan = tailRange.maxY - tailRange.minY;

  assert.ok(
    tailHeightSpan > 1.05,
    `altura da cauda de escorpião (${tailHeightSpan.toFixed(3)}m) deve ser >1.05m (~50%+ acima da antiga ~0.64m)`,
  );
  assert.ok(
    tailWorldMaxY > headWorldMaxY + 0.05,
    `topo da cauda (${tailWorldMaxY.toFixed(3)}m) deve passar acima do topo da cabeça (${headWorldMaxY.toFixed(3)}m)`,
  );

  // Skinning por polilinha curva gera 5 âncoras válidas seguindo o arco alto
  const skinned = computeTailSkinWeights(tailPlaca.positions, true);
  assert.ok(skinned.anchors, 'cauda de escorpião deve retornar âncoras de polilinha curva');
  assert.equal(skinned.anchors.length, 5, 'cauda de escorpião deve produzir 5 âncoras de vértebras');
  const maxAnchorY = Math.max(...skinned.anchors.map((a) => a[1]));
  assert.ok(maxAnchorY > 0.9, `âncoras da cauda devem subir acima de 0.90m (atual: ${maxAnchorY.toFixed(3)}m)`);

  // Pose parado não dobra a cauda +1.46 rad para dentro da cabeça!
  const profile = resolveRobotAnimationProfile(robot);
  const idlePose = evaluateAnimationPose('parado', 0.4, profile);
  const sumIdlePitch = idlePose.tail.reduce((acc, v) => acc + v.x, 0);
  assert.ok(
    Math.abs(sumIdlePitch) < 0.35,
    `soma de pitch da cauda em parado (${sumIdlePitch.toFixed(3)} rad) deve manter arco neutro sem atravessar a cabeça`,
  );

  // Pose de ataque de cauda (escorpião, ciclo 1.75s): arma atrás (t≈0.42s) e golpeia por cima (t≈0.84s)
  const windupPose = evaluateAnimationPose('ataque_cauda', 0.42, profile);
  const strikePose = evaluateAnimationPose('ataque_cauda', 0.84, profile);
  const windupSum = windupPose.tail.reduce((acc, v) => acc + v.x, 0);
  const strikeSum = strikePose.tail.reduce((acc, v) => acc + v.x, 0);
  assert.ok(windupSum < -0.2, `armar o bote deve recuar a cauda (soma ${windupSum.toFixed(3)})`);
  assert.ok(strikeSum > windupSum + 0.8, `golpe deve chicotear por cima para frente (${strikeSum.toFixed(3)} > ${windupSum.toFixed(3)})`);
});

test('Kraken / Polvo (tentaculos) possui rig com 24 segmentos articulados (8 tentáculos × 3) e biomecânica autêntica', () => {
  const studio = createStudio('kraken-bio');
  studio.dispatch({ type: 'personalizacao.preset', id: 'kraken_abissal' });
  const robot = studio.robot();
  const profile = resolveRobotAnimationProfile(robot);
  assert.equal(profile.locomotionProfile, 'tentaculos');

  const legL = robot.parts.find((p) => p.slot === 'pernaEsquerda');
  assert.ok(legL, 'perna esquerda do Kraken deve existir');
  const legBounds = {
    minY: legL.part.bounds.min[1],
    maxY: legL.part.bounds.max[1],
    minZ: legL.part.bounds.min[2],
    maxZ: legL.part.bounds.max[2],
  };

  const bonesL = createLegBones('esquerda', 'tentaculos', legBounds);
  const bonesR = createLegBones('direita', 'tentaculos', legBounds);
  assert.equal(bonesL.tentacleChains?.length, 4, 'cada lado deve ter 4 cadeias de tentáculos');
  assert.equal(bonesR.tentacleChains?.length, 4, 'ambos os lados somam 8 tentáculos');
  assert.equal(bonesL.skeleton.bones.length, 13, '1 hip + 4×3 segmentos = 13 ossos por lado (24 segmentos de tentáculo)');

  // Verifica que o skinning distribui pesos suavemente entre prox, mid e tip (ossos 1..12)
  const legPlaca = legL.part.regions.placa;
  assert.ok(legPlaca, 'perna Kraken deve ter malha placa');
  const skinned = computeLegSkinWeights(legPlaca.positions, 'tentaculos', legBounds, 5);
  const usedBones = new Set<number>();
  for (let i = 0; i < skinned.skinIndices.length; i += 4) {
    if ((skinned.skinWeights[i] ?? 0) > 0.05) usedBones.add(skinned.skinIndices[i]!);
    if ((skinned.skinWeights[i + 1] ?? 0) > 0.05) usedBones.add(skinned.skinIndices[i + 1]!);
  }
  assert.ok(usedBones.size >= 8, `skinning de tentáculos deve ativar múltiplos segmentos prox/mid/tip (usou ${usedBones.size})`);

  // Verifica os 5 modos biomecânicos de polvo
  const idle = evaluateAnimationPose('parado', 0.5, profile);
  const walk = evaluateAnimationPose('caminhar', 0.4, profile);
  const run = evaluateAnimationPose('correr', 0.4, profile);
  const jump = evaluateAnimationPose('pular', 0.35, profile);
  const combat = evaluateAnimationPose('combate', 0.35, profile);

  assert.equal(idle.octopus?.mode, 'idle');
  assert.equal(walk.octopus?.mode, 'crawl');
  assert.equal(run.octopus?.mode, 'jet');
  assert.equal(run.octopus?.jetStreamline, 1);
  assert.equal(jump.octopus?.mode, 'surge');
  assert.equal(combat.octopus?.mode, 'lash');

  // Propulsão a jato aerodinamiza os tentáculos para trás (prox.x > 0.3 rad) com ondulação base→ponta
  const jetT0 = evaluateOctopusTentaclePose(0, 1, run.octopus!);
  const jetT3 = evaluateOctopusTentaclePose(3, 1, run.octopus!);
  assert.ok(jetT0.prox.x > 0.6 && jetT3.prox.x > 0.3, 'propulsão a jato deve alinhar todos os tentáculos para trás');

  // Rastejo polipodal propaga onda de curvatura ao longo do tentáculo (mid.x varia significativamente com a fase)
  const crawlA = evaluateOctopusTentaclePose(0, 1, {
    mode: 'crawl',
    phase: 0,
    jetStreamline: 0,
    mantlePulse: 0,
    flare: 0,
    lashIntensity: 0,
  });
  const crawlB = evaluateOctopusTentaclePose(0, 1, {
    mode: 'crawl',
    phase: Math.PI,
    jetStreamline: 0,
    mantlePulse: 0,
    flare: 0,
    lashIntensity: 0,
  });
  assert.ok(
    Math.abs(crawlA.mid.x - crawlB.mid.x) > 0.25,
    'rastejo polipodal deve propagar dobra ativa nos segmentos médios dos tentáculos',
  );
});

test('física de autocolisão de membros (cápsula-cápsula) detecta e desvia sobreposições com precisão e zero NaN', () => {
  // 1. Segmentos separados
  const sep = closestPointsBetweenSegments([0, 0, 0], [0, 1, 0], [2, 0, 0], [2, 1, 0]);
  assert.ok(Math.abs(Math.sqrt(sep.distSq) - 2) < 1e-6);

  // 2. Segmentos que se cruzam no espaço
  const cross = closestPointsBetweenSegments([-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0]);
  assert.ok(cross.distSq < 1e-9);

  // 3. Segmento degenerado (ponto)
  const degen = closestPointsBetweenSegments([0, 0, 0], [0, 0, 0], [0, 3, 0], [0, 5, 0]);
  assert.ok(Math.abs(Math.sqrt(degen.distSq) - 3) < 1e-6);

  // 4. Colisão de cápsulas: separadas vs penetrantes
  const noHit = detectCapsuleCollision(
    { a: [0, 0, 0], b: [0, 1, 0], radius: 0.1 },
    { a: [0.5, 0, 0], b: [0.5, 1, 0], radius: 0.1 },
  );
  assert.equal(noHit.colliding, false);
  assert.equal(noHit.penetration, 0);

  const hit = detectCapsuleCollision(
    { a: [0.1, 0, 0], b: [0.1, 1, 0], radius: 0.15 },
    { a: [0, 0, 0], b: [0, 1, 0], radius: 0.15 },
  );
  assert.equal(hit.colliding, true);
  assert.ok(Math.abs(hit.penetration - 0.2) < 1e-5, `penetração esperada 0.20, obtida ${hit.penetration}`);
  assert.ok(Math.abs(hit.normal[0] - 1) < 1e-5, 'normal deve apontar de B para A (+X)');

  // 5. Solver ao vivo no CharacterRig: força braço esquerdo para dentro do tronco e pernas cruzando
  const rig = buildMinimalTestRig();
  const scState = createSelfCollisionState();
  const basePose = evaluateAnimationPose('parado', 0, rig.context);
  applyPoseToRig(rig, basePose);

  rig.armL!.shoulder.rotation.z = -0.65;
  rig.legL!.hip.rotation.z = -0.35;
  rig.legR!.hip.rotation.z = 0.35;
  const beforeArmZ = rig.armL!.shoulder.rotation.z;

  let report = resolveRigSelfCollisions(rig, scState, 0.03, true);
  for (let i = 0; i < 6; i += 1) {
    rig.armL!.shoulder.rotation.z = -0.65;
    rig.legL!.hip.rotation.z = -0.35;
    rig.legR!.hip.rotation.z = 0.35;
    report = resolveRigSelfCollisions(rig, scState, 0.03, true);
  }

  assert.ok(report.activeAvoidances >= 1, `esperava ao menos 1 desvio ativo, obtido ${report.activeAvoidances}`);
  assert.ok(report.totalDeflectionDeg > 5, `deflexão total (${report.totalDeflectionDeg}°) deve afastar os membros`);
  assert.ok(
    rig.armL!.shoulder.rotation.z > beforeArmZ + 0.05,
    'braço esquerdo deve ter sido desviado para fora do tronco (+rotZ)',
  );
  assert.ok(Number.isFinite(rig.armL!.shoulder.rotation.z), 'rotações resolvidas nunca podem produzir NaN');

  // Desativando a anticolisão, o estado decai suavemente sem erro
  const disabledReport = resolveRigSelfCollisions(rig, scState, 0.03, false);
  assert.equal(disabledReport.activeAvoidances, 0);
});

test('todos os seletores anatômicos possuem diagramas SVG válidos para os cards visuais estilo VehicleCraft', () => {
  const checkSvg = (svg: string, label: string) => {
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'), `diagrama inválido para ${label}`);
  };
  for (const v of BODY_PLANS) checkSvg(bodyPlanArt(v), `bodyPlan:${v}`);
  for (const v of LEG_LOCOMOTIONS) checkSvg(locomotionArt(v), `locomotion:${v}`);
  for (const v of FOOT_TYPES) checkSvg(footArt(v), `foot:${v}`);
  for (const v of SKULL_SHAPES) checkSvg(headPartArt('cranio', v), `skull:${v}`);
  for (const v of EYE_SHAPES) checkSvg(headPartArt('olho', v), `eye:${v}`);
  for (const v of MOUTH_TYPES) checkSvg(headPartArt('boca', v), `mouth:${v}`);
  for (const v of HORN_TYPES) checkSvg(headPartArt('chifre', v), `horn:${v}`);
  for (const v of EAR_TYPES) checkSvg(headPartArt('orelha', v), `ear:${v}`);
  for (const v of CREST_TYPES) checkSvg(headPartArt('crista', v), `crest:${v}`);
  for (const v of ARM_MODES) checkSvg(armModeArt(v), `arm:${v}`);
  for (const v of HAND_TYPES) checkSvg(handArt(v), `hand:${v}`);
  for (const v of TAIL_TYPES) checkSvg(tailArt(v), `tail:${v}`);
  for (const v of WING_TYPES) checkSvg(wingArt(v), `wing:${v}`);
  for (const v of BACK_POD_TYPES) checkSvg(backPodArt(v), `backPod:${v}`);
  for (const v of ['fosco', 'tinta', 'metal']) checkSvg(finishArt(v), `finish:${v}`);
});
