import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as THREE from 'three';

import {
  detectAssemblyCapsuleCollision,
  detectObbCollision,
  eulerXYZAxes,
  type Obb3D,
} from '../src/generators/assembly-physics.ts';
import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { ARCHETYPE_PRESETS } from '../src/model/customization.ts';
import { computeRobotWeightProfile } from '../src/model/weight-system.ts';
import { createStudio } from '../src/studio/studio.ts';
import { classifyFootstepKind } from '../src/viewer/audio.ts';
import {
  computeIkTargets,
  computeWeightIkFactors,
  createIkRuntimeState,
  evaluateAndApplyAnimation,
  evaluateAvianHeadBob,
  evaluateFootLockCycle,
  evaluateStrikeEnvelope,
  evaluateWingFigure8Stroke,
  solveFABRIK,
  solvePelvisDropForFeet,
  solveTwoBoneIK,
  stepSecondOrder,
} from '../src/viewer/ik-engine.ts';
import {
  buildAvailableAnimations,
  makeRigContext,
  resolveRobotAnimationProfile,
  type AnimationId,
  type LocomotionProfile,
} from '../src/viewer/rig-capabilities.ts';
import {
  computeLegSkinWeights,
  computePositionsBounds,
  computeWheelSpinAngles,
  createArmBones,
  createLegBones,
  createTailBones,
  createTorsoBones,
  createWingBones,
  evaluateAnimationPose,
  type CharacterRig,
} from '../src/viewer/rig.ts';

// ---------------------------------------------------------------------------
// 1. Perfil Palafita / Pogobol (pernas clássicas multipernas vs aranha 8 patas)
// ---------------------------------------------------------------------------
test('pernas clássicas multipernas (Aranha) usam perfil palafita/pogobol enquanto aranha_cacadora mantém aranha', () => {
  const studio = createStudio('palafita-test');
  studio.dispatch({ type: 'robo.familia', familia: 'aranha' });
  studio.dispatch({ type: 'peca.trocar', slot: 'pernaDireita', modelo: 'ARN-MP-PD' });
  studio.dispatch({ type: 'peca.trocar', slot: 'pernaEsquerda', modelo: 'ARN-MP-PE' });
  const classicSpider = studio.robot();
  const classicProfile = resolveRobotAnimationProfile(classicSpider);
  assert.equal(classicProfile.locomotionProfile, 'palafita');
  assert.equal(classicProfile.profileLabel, 'Palafita / Pogobol');
  assert.equal(classifyFootstepKind('palafita'), 'hoof');

  const anims = buildAvailableAnimations(classicProfile);
  const walkOpt = anims.find((a) => a.id === 'caminhar');
  const runOpt = anims.find((a) => a.id === 'correr');
  const jumpOpt = anims.find((a) => a.id === 'pular');
  assert.equal(walkOpt?.label, 'Passo de Palafita');
  assert.equal(runOpt?.label, 'Saltos Pogobol');
  assert.equal(jumpOpt?.label, 'Super Quique');

  // Verifica que a animação de caminhada move realmente os quadris (não congela em 0 como aranha fazia)
  const walkPose = evaluateAnimationPose('caminhar', 0.35, classicProfile);
  assert.ok(Math.abs(walkPose.legL.hip.x) > 0.08 || Math.abs(walkPose.legR.hip.x) > 0.08);
  // Verifica que correr (Saltos Pogobol) gera salto vertical real (airHeight > 0 durante o arco)
  const runAirSamples = [0.05, 0.12, 0.2, 0.28, 0.36, 0.44].map((t) => evaluateAnimationPose('correr', t, classicProfile).airHeight);
  assert.ok(Math.max(...runAirSamples) > 0.15, 'Saltos Pogobol devem elevar o robô do chão');

  // Aranha caçadora (8 pernas reais) continua no perfil 'aranha'
  studio.dispatch({ type: 'personalizacao.preset', id: 'aranha_cacadora' });
  const realSpiderProfile = resolveRobotAnimationProfile(studio.robot());
  assert.equal(realSpiderProfile.locomotionProfile, 'aranha');
});

// ---------------------------------------------------------------------------
// 2. Física de detecção de corpos e adaptação espacial em montagem (SAT 3D OBB)
// ---------------------------------------------------------------------------
test('SAT 3D OBB detecta sobreposição exata e separação limpa', () => {
  const axes = eulerXYZAxes([0, 0, 0]);
  const a: Obb3D = { label: 'a', center: [0, 0, 0], axes, halfExtents: [0.1, 0.1, 0.1] };
  const b: Obb3D = { label: 'b', center: [0.15, 0, 0], axes, halfExtents: [0.1, 0.1, 0.1] };
  const c: Obb3D = { label: 'c', center: [0.25, 0, 0], axes, halfExtents: [0.1, 0.1, 0.1] };

  const hitAB = detectObbCollision(a, b);
  assert.equal(hitAB.colliding, true);
  assert.ok(Math.abs(hitAB.penetration - 0.05) < 1e-4);

  const hitAC = detectObbCollision(a, c);
  assert.equal(hitAC.colliding, false);
  assert.equal(hitAC.penetration, 0);

  const capHit = detectAssemblyCapsuleCollision(
    { a: [0, 0, 0], b: [0, 1, 0], radius: 0.1 },
    { a: [0.12, 0.2, 0], b: [0.12, 0.8, 0], radius: 0.1 },
  );
  assert.equal(capHit.colliding, true);
  assert.ok(Math.abs(capHit.penetration - 0.08) < 1e-4);
});

test('física de montagem resolve sobreposição entre asas membrana + canhão dorsal + rodas sem flutuar', () => {
  const base = rollRobot('screenshot-combo', 'larga', 'Teste Sobreposição');
  const recipe = {
    ...base,
    aparencia: {
      personalizacao: {
        tronco: { plano: 'humanoide' as const },
        asas: { tipo: 'membrana' as const, envergadura: 1.2 },
        dorso: { tipo: 'canhao_dorsal' as const },
        pernas: { locomocao: 'rodas' as const },
        cauda: { tipo: 'reptil' as const, comprimento: 1.0 },
      },
    },
  };

  const robotA = buildRobot(recipe);
  const robotB = buildRobot(recipe);

  // Determinismo garantido
  assert.equal(robotA.hash, robotB.hash);
  assert.deepEqual(robotA.assemblyPhysics, robotB.assemblyPhysics);

  // Detectou e resolveu o conflito Asas ↔ Pod Dorsal
  assert.ok(robotA.assemblyPhysics.initialOverlaps >= 1, 'Deve detectar a sobreposição inicial entre asas e canhão dorsal');
  assert.ok(
    robotA.assemblyPhysics.resolvedPairs.includes('Asas ↔ Pod Dorsal'),
    `Par esperado não encontrado: ${robotA.assemblyPhysics.resolvedPairs.join(', ')}`,
  );
  assert.ok(
    robotA.assemblyPhysics.maxPenetrationAfter < robotA.assemblyPhysics.maxPenetrationBefore,
    `Penetração residual (${robotA.assemblyPhysics.maxPenetrationAfter}) deve reduzir em relação à inicial (${robotA.assemblyPhysics.maxPenetrationBefore})`,
  );

  // Verifica que asas foram separadas atrás do pod dorsal (Z menor)
  const wings = robotA.attachments.find((a) => a.id === 'wings');
  const backPod = robotA.attachments.find((a) => a.id === 'backPod');
  assert.ok(wings && backPod);
  assert.ok(wings.position[2] < backPod.position[2] - 0.03, 'Asas devem recuar atrás do canhão dorsal');
});

test('física de montagem eleva/inclina canhão dorsal quando cabeça gigante invade o espaço dos canos', () => {
  const base = rollRobot('big-head-cannon', 'larga', 'Cabeção Dorsal');
  const recipe = {
    ...base,
    aparencia: {
      proporcoes: { cabeca: 2.0 },
      personalizacao: {
        dorso: { tipo: 'canhao_dorsal' as const },
      },
    },
  };
  const robot = buildRobot(recipe);
  const pod = robot.attachments.find((a) => a.id === 'backPod');
  assert.ok(pod);
  assert.ok(
    robot.assemblyPhysics.maxPenetrationAfter <= robot.assemblyPhysics.maxPenetrationBefore,
    'Penetração após adaptação nunca pode piorar',
  );
});

// ---------------------------------------------------------------------------
// 3. Motor de Cinemática Inversa (2-Bone IK, FABRIK, Pelvis Drop, Foot-Lock)
// ---------------------------------------------------------------------------
test('solveTwoBoneIK alcança alvos atingíveis com precisão submilimétrica e limita alvos distantes sem NaN', () => {
  const root: readonly [number, number, number] = [0, 0, 0];
  const l1 = 0.43;
  const l2 = 0.41;
  const target: readonly [number, number, number] = [0.05, -0.68, 0.22];
  const pole: readonly [number, number, number] = [0, -0.35, 0.6];

  const sol = solveTwoBoneIK(root, target, pole, l1, l2);
  assert.equal(sol.clamped, false);
  assert.ok(sol.error < 1e-4, `Erro IK muito alto: ${sol.error}`);

  // Preserva comprimentos exatos dos 2 segmentos
  const d1 = Math.hypot(sol.mid[0] - sol.root[0], sol.mid[1] - sol.root[1], sol.mid[2] - sol.root[2]);
  const d2 = Math.hypot(sol.end[0] - sol.mid[0], sol.end[1] - sol.mid[1], sol.end[2] - sol.mid[2]);
  assert.ok(Math.abs(d1 - l1) < 1e-4);
  assert.ok(Math.abs(d2 - l2) < 1e-4);
  // Joelho deve dobrar na direção do vetor polo (+Z)
  assert.ok(sol.mid[2] > target[2] * 0.5);

  // Alvo fora de alcance deve ser limitado suavemente sem NaN
  const far = solveTwoBoneIK(root, [0, -1.6, 0.8], pole, l1, l2);
  assert.equal(far.clamped, true);
  assert.ok(Number.isFinite(far.end[0]) && Number.isFinite(far.end[1]) && Number.isFinite(far.end[2]));
});

test('solveFABRIK converge para o alvo e preserva o comprimento de todas as vértebras', () => {
  const rest: readonly (readonly [number, number, number])[] = [
    [0, 0, 0],
    [0, 0, -0.14],
    [0, 0, -0.28],
    [0, 0, -0.42],
    [0, 0, -0.56],
    [0, 0, -0.7],
  ];
  const target: readonly [number, number, number] = [0.24, 0.28, -0.42];
  const sol = solveFABRIK(rest, target, 12, 0.002);

  assert.equal(sol.joints.length, rest.length);
  assert.ok(sol.error < 0.005, `FABRIK não convergiu: erro=${sol.error}`);
  // Raiz permanece exatamente ancorada em [0,0,0]
  assert.deepEqual(sol.joints[0], [0, 0, 0]);
  // Todos os comprimentos permanecem 0.14m
  for (let i = 0; i < sol.lengths.length; i += 1) {
    const a = sol.joints[i]!;
    const b = sol.joints[i + 1]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    assert.ok(Math.abs(d - 0.14) < 1e-3, `Segmento ${i} alterou comprimento para ${d}`);
  }
});

test('evaluateFootLockCycle e solvePelvisDropForFeet mantêm pés no solo (y >= 0) e pelve sem hiperextensão', () => {
  for (let i = 0; i < 20; i += 1) {
    const phase = i / 20;
    const f = evaluateFootLockCycle(phase, 0.58, 0.26, 0.14, 0.02);
    assert.ok(f.offset[1] >= 0, `Pé afundou abaixo do solo em fase ${phase}: y=${f.offset[1]}`);
    if (f.grounded) {
      assert.equal(f.offset[1], 0);
      assert.equal(f.levelAnkle, 1);
    }
  }

  // Pés bem afastados devem produzir um rebaixamento negativo da pelve
  const drop = solvePelvisDropForFeet([0, 0.84, 0], [0, 0.84, 0], [0, 0, 0.35], [0, 0, -0.35], 0.84, 0.84);
  assert.ok(drop < -0.04, `Esperado rebaixamento da pelve < -0.04, obtido ${drop}`);
});

test('computeIkTargets gera planos IK válidos (sem NaN) para todas as animações e perfis principais', () => {
  const anims: readonly AnimationId[] = [
    'parado',
    'caminhar',
    'correr',
    'pular',
    'combate',
    'disparar',
    'ataque_cauda',
    'voo',
    'investida',
    'defesa',
  ];
  const profiles: readonly LocomotionProfile[] = [
    'humanoide',
    'ave',
    'macaco',
    'quadrupede',
    'aranha',
    'centopeia',
    'centauro',
    'tentaculos',
    'cobra',
    'palafita',
    'mola',
    'rodas',
    'tanque',
    'voo_alado',
    'foguete',
    'flutuante',
    'aquatico',
  ];
  for (const locomotionProfile of profiles) {
    const ctx = makeRigContext({ locomotionProfile });
    for (const anim of anims) {
      const plan = computeIkTargets(anim, 0.42, ctx);
      assert.ok(Number.isFinite(plan.pelvisOffset[0]) && Number.isFinite(plan.pelvisOffset[1]) && Number.isFinite(plan.pelvisOffset[2]));
      assert.ok(Number.isFinite(plan.pelvisPitch) && Number.isFinite(plan.pelvisYaw) && Number.isFinite(plan.pelvisRoll));
      if (plan.footL) {
        assert.ok(Number.isFinite(plan.footL.offset[0]) && Number.isFinite(plan.footL.offset[1]) && Number.isFinite(plan.footL.offset[2]));
        if (plan.footL.grounded) {
          assert.ok(plan.footL.offset[1] >= 0, `${locomotionProfile}/${anim} grounded footL y < 0`);
        }
      }
      if (plan.footR) {
        assert.ok(Number.isFinite(plan.footR.offset[0]) && Number.isFinite(plan.footR.offset[1]) && Number.isFinite(plan.footR.offset[2]));
        if (plan.footR.grounded) {
          assert.ok(plan.footR.offset[1] >= 0, `${locomotionProfile}/${anim} grounded footR y < 0`);
        }
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 4. IK por Espécie (Voo, Nado, Aves, Símios, Aracnídeos, Centauro) + Peso
// ---------------------------------------------------------------------------
function makeMinimalRig(
  context: ReturnType<typeof makeRigContext>,
  bodyPlan: Parameters<typeof createTorsoBones>[0],
  locomotion: Parameters<typeof createLegBones>[1],
  armMode: Parameters<typeof createArmBones>[1] = 'padrao',
  withWings = false,
  withTail = false,
): CharacterRig {
  const root = new THREE.Group();
  const pelvisAnchor = new THREE.Group();
  const chestAnchor = new THREE.Group();
  const headAnchor = new THREE.Group();
  root.add(pelvisAnchor);
  pelvisAnchor.add(chestAnchor);
  chestAnchor.add(headAnchor);

  const torso = createTorsoBones(bodyPlan, 5);
  const legBounds = computePositionsBounds(new Float32Array([0, 0, 0, 0, -0.84, 0]), 1);
  const legL = createLegBones('esquerda', locomotion, legBounds, 5);
  const legR = createLegBones('direita', locomotion, legBounds, 5);
  const armL = createArmBones('esquerda', armMode);
  const armR = createArmBones('direita', armMode);
  pelvisAnchor.add(torso.pelvis, legL.hip, legR.hip);
  chestAnchor.add(armL.shoulder, armR.shoulder);

  const wings = withWings ? createWingBones() : undefined;
  const tail = withTail ? createTailBones(0.45, [0, 0, -1]) : undefined;
  if (wings) chestAnchor.add(wings.root);
  if (tail) pelvisAnchor.add(tail.root);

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
    ...(wings ? { wings } : {}),
    ...(tail ? { tail } : {}),
    boneCount: 24,
    fingerBoneCount: 0,
    tailBoneCount: tail ? 5 : 0,
    pawBoneCount: 0,
    helperGroup: new THREE.Group(),
    context,
    availableAnimations: buildAvailableAnimations(context),
    basePelvisPos: new THREE.Vector3(0, 0.9, 0),
    baseChestPos: new THREE.Vector3(0, 0.24, 0),
    baseHeadRelChest: new THREE.Vector3(0, 0.28, 0),
    muzzleLocalL: new THREE.Vector3(0, -0.35, 0.2),
    muzzleLocalR: new THREE.Vector3(0, -0.35, 0.2),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.2, 0.2),
  };
}

test('IK de Voo e Nado (voo_alado, foguete, flutuante, aquatico) nunca trava pés no solo e preserva altitude/inclinação', () => {
  const studio = createStudio('ik-flight-swim');

  // 1. Serafim Alado em voo e correr
  studio.dispatch({ type: 'personalizacao.preset', id: 'serafim_alado' });
  const serafimCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(serafimCtx.locomotionProfile, 'voo_alado');
  const flightPlan = computeIkTargets('voo', 0.45, serafimCtx);
  assert.ok(flightPlan.pelvisOffset[1] > 0.15, `Voo deve elevar a pelve (obtido ${flightPlan.pelvisOffset[1]})`);
  assert.ok(flightPlan.pelvisPitch > 0.12, `Voo deve inclinar o corpo à frente (obtido ${flightPlan.pelvisPitch})`);
  assert.ok(flightPlan.airHeight > 0.2, `Voo deve registrar airHeight > 0.2 (obtido ${flightPlan.airHeight})`);
  assert.notEqual(flightPlan.footL?.grounded, true, 'Pé esquerdo em voo nunca pode travar no solo');
  assert.notEqual(flightPlan.footR?.grounded, true, 'Pé direito em voo nunca pode travar no solo');

  // 2. Dragão Alado usando animação 'voo' explícita
  studio.dispatch({ type: 'personalizacao.preset', id: 'dragao_alado' });
  const dragonCtx = resolveRobotAnimationProfile(studio.robot());
  const dragonFlight = computeIkTargets('voo', 0.6, dragonCtx);
  assert.ok(dragonFlight.pelvisOffset[1] > 0.15);
  assert.ok(dragonFlight.airHeight > 0.2);
  assert.notEqual(dragonFlight.footL?.grounded, true);

  // 3. Submarino / Tubarão Hidrojato (aquático) em nado (caminhar e correr)
  studio.dispatch({ type: 'personalizacao.preset', id: 'submarino_hidrojato' });
  const sharkCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(sharkCtx.locomotionProfile, 'aquatico');
  for (const anim of ['caminhar', 'correr'] as const) {
    const swimPlan = computeIkTargets(anim, 0.5, sharkCtx);
    assert.ok(swimPlan.pelvisPitch > 0.35, `Nado (${anim}) precisa de inclinação hidrodinâmica horizontal (obtido ${swimPlan.pelvisPitch})`);
    assert.ok(swimPlan.pelvisOffset[1] > 0.05, `Nado (${anim}) precisa de flutuabilidade (obtido ${swimPlan.pelvisOffset[1]})`);
    assert.notEqual(swimPlan.footL?.grounded, true, `Nado (${anim}) nunca trava pé esquerdo no solo`);
    assert.notEqual(swimPlan.footR?.grounded, true, `Nado (${anim}) nunca trava pé direito no solo`);
    assert.ok(swimPlan.tailWeight > 0.5, `Nado (${anim}) deve acionar propulsão caudal`);
  }
});

test('IK por espécie diferencia aves (com braços-asa), símios (knuckle-walk), aracnídeos (8 patas) e centauros (4 patas equinas)', () => {
  const studio = createStudio('ik-species-test');

  // Ave (galinha_guerra): inclinação aviária + braços-asa aerodinâmicos
  studio.dispatch({ type: 'personalizacao.preset', id: 'galinha_guerra' });
  const birdCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(birdCtx.locomotionProfile, 'ave');
  const birdPlan = computeIkTargets('caminhar', 0.35, birdCtx);
  assert.ok(birdPlan.pelvisPitch > 0.08, `Ave deve ter inclinação sagital dianteira (obtido ${birdPlan.pelvisPitch})`);
  const birdRig = makeMinimalRig(birdCtx, 'humanoide', 'ave_reversa', 'asa', false, true);
  const birdState = createIkRuntimeState();
  evaluateAndApplyAnimation('ik', 'correr', 0.4, 1 / 60, birdRig, birdState);
  assert.ok(Number.isFinite(birdRig.armL!.shoulder.rotation.z) && Number.isFinite(birdRig.armR!.shoulder.rotation.z));
  assert.ok(birdState.lastTelemetry.activeChains >= 4);

  // Símio (macaco_mecanico): postura curvada e knuckle-walk
  studio.dispatch({ type: 'personalizacao.preset', id: 'macaco_mecanico' });
  const apeCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(apeCtx.locomotionProfile, 'macaco');
  const apePlan = computeIkTargets('caminhar', 0.4, apeCtx);
  assert.equal(apePlan.knuckleWalk, true, 'Símio em caminhar deve ativar knuckle-walk');
  assert.ok(apePlan.pelvisPitch > 0.25, `Símio deve inclinar o tronco para frente (obtido ${apePlan.pelvisPitch})`);
  assert.ok((apePlan.footL?.offset[0] ?? 0) > 0.03, 'Símio deve ter base de apoio mais aberta que humanoide');

  // Aranha (aranha_cacadora): 8 patas multi-perna IK
  studio.dispatch({ type: 'personalizacao.preset', id: 'aranha_cacadora' });
  const spiderCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(spiderCtx.locomotionProfile, 'aranha');
  const spiderRig = makeMinimalRig(spiderCtx, 'aranha', 'aranha', 'pinca');
  const spiderState = createIkRuntimeState();
  evaluateAndApplyAnimation('ik', 'caminhar', 0.38, 1 / 60, spiderRig, spiderState);
  assert.ok(
    spiderState.lastTelemetry.activeChains >= 8,
    `Aranha deve resolver >= 8 cadeias IK (obtido ${spiderState.lastTelemetry.activeChains})`,
  );
  const movedSpiderLegs = [...(spiderRig.legL?.multiLegs ?? []), ...(spiderRig.legR?.multiLegs ?? [])].filter(
    (b) => Math.abs(b.rotation.y) > 0.01 || Math.abs(b.rotation.z) > 0.01,
  );
  assert.ok(movedSpiderLegs.length >= 6, 'Patas da aranha devem articular de verdade em IK');

  // Centauro (centauro_aco): 4 patas equinas 2-bone IK + braços superiores
  studio.dispatch({ type: 'personalizacao.preset', id: 'centauro_aco' });
  const centaurCtx = resolveRobotAnimationProfile(studio.robot());
  assert.equal(centaurCtx.locomotionProfile, 'centauro');
  const centaurRig = makeMinimalRig(centaurCtx, 'humanoide', 'centauro', 'lamina', false, true);
  const centaurState = createIkRuntimeState();
  evaluateAndApplyAnimation('ik', 'correr', 0.32, 1 / 60, centaurRig, centaurState);
  assert.ok(
    centaurState.lastTelemetry.activeChains >= 6,
    `Centauro deve resolver >= 6 cadeias IK (obtido ${centaurState.lastTelemetry.activeChains})`,
  );
  for (const b of [...(centaurRig.legL?.multiLegs ?? []), ...(centaurRig.legR?.multiLegs ?? [])]) {
    assert.ok(Number.isFinite(b.rotation.x), 'Rotação equina deve ser finita');
  }
});

test('Física de peso modula diretamente o IK (cadência, passada, elevação do passo, agachamento, duty e sustentação)', () => {
  const lightBase = rollRobot('light-ik-bot', 'esguia');
  const lightRobot = buildRobot({
    ...lightBase,
    aparencia: {
      proporcoes: { tronco: 0.85, bracos: 0.85, pernas: 0.85 },
      personalizacao: {
        tronco: { blindagem: 'leve' },
      },
    },
  });
  const heavyBase = rollRobot('heavy-ik-bot', 'larga');
  const heavyRobot = buildRobot({
    ...heavyBase,
    aparencia: {
      proporcoes: { tronco: 1.45, bracos: 1.35, pernas: 1.35 },
      personalizacao: {
        tronco: { blindagem: 'pesada' },
        dorso: { tipo: 'canhao_dorsal', escala: 1.45 },
        bracoDireito: { modo: 'canhao', escalaArma: 1.4 },
        bracoEsquerdo: { modo: 'escudo', escalaArma: 1.4 },
      },
    },
  });

  const lightWeight = computeRobotWeightProfile({
    custom: lightRobot.appearance.personalizacao,
    chassi: 'esguia',
    acabamento: 'acetinado',
  });
  const heavyWeight = computeRobotWeightProfile({
    custom: heavyRobot.appearance.personalizacao,
    chassi: 'larga',
    acabamento: 'metalico',
  });

  assert.ok(heavyWeight.detalhamento.totalKg > lightWeight.detalhamento.totalKg * 1.6);

  const lightCtx = resolveRobotAnimationProfile(lightRobot);
  const heavyCtx = resolveRobotAnimationProfile(heavyRobot);
  const wfLight = computeWeightIkFactors(lightCtx);
  const wfHeavy = computeWeightIkFactors(heavyCtx);

  assert.ok(wfHeavy.speed < wfLight.speed, `Pesado deve ter menor cadência (${wfHeavy.speed} vs ${wfLight.speed})`);
  assert.ok(wfHeavy.strideScale < wfLight.strideScale, `Pesado deve ter passada menor (${wfHeavy.strideScale} vs ${wfLight.strideScale})`);
  assert.ok(wfHeavy.stepHeightScale < wfLight.stepHeightScale, 'Pesado deve elevar menos o pé');
  assert.ok(wfHeavy.dutyBoost > wfLight.dutyBoost, 'Pesado deve ficar mais tempo apoiado no solo');
  assert.ok(wfHeavy.squatDrop < wfLight.squatDrop, 'Pesado deve agachar mais a pelve por gravidade');
  assert.ok(wfHeavy.flightLiftScale < wfLight.flightLiftScale, 'Pesado deve ter menor sustentação aérea');

  // Verifica efeito real no plano IK
  const planLight = computeIkTargets('parado', 0.25, lightCtx);
  const planHeavy = computeIkTargets('parado', 0.25, heavyCtx);
  assert.ok(planHeavy.pelvisOffset[1] < planLight.pelvisOffset[1], 'Robô pesado deve ter pelve mais baixa em IK parado');
});

// ---------------------------------------------------------------------------
// 5. Rodas Animadas (FK e IK) + Isolamento de Skinning da Roda
// ---------------------------------------------------------------------------
test('Robôs com rodas e monorroda giram as rodas continuamente em FK e em IK sem deformar garfo ou paralama', () => {
  const studio = createStudio('wheels-anim-test');
  studio.dispatch({ type: 'personalizacao.preset', id: 'corredor_urbano' });
  const runnerRobot = buildRobot(studio.robot().recipe, { lod: 1 });
  const runnerCtx = resolveRobotAnimationProfile(runnerRobot);
  assert.equal(runnerCtx.locomotionProfile, 'rodas');

  // 1. FK: giro positivo crescente em caminhar e ainda mais rápido em correr
  const walk0 = evaluateAnimationPose('caminhar', 0.2, runnerCtx);
  const walk1 = evaluateAnimationPose('caminhar', 0.9, runnerCtx);
  const run1 = evaluateAnimationPose('correr', 0.9, runnerCtx);
  assert.ok((walk1.legL.wheelSpin ?? 0) > (walk0.legL.wheelSpin ?? 0) + 1.5, 'Rodas devem girar para frente (+X) em caminhar');
  assert.ok((run1.legL.wheelSpin ?? 0) > (walk1.legL.wheelSpin ?? 0) * 1.4, 'Rodas devem girar mais rápido em correr');

  // Monorroda também gera giro contínuo
  const monoCtx = makeRigContext({ locomotionProfile: 'rodas' });
  const monoSpin = computeWheelSpinAngles('correr', 1.2, monoCtx, run1);
  assert.ok(monoSpin.left > 4 && monoSpin.right > 4);

  // 2. Skinning de rodas: vértices do pneu/raios/cubo vão pro osso 2 (wheel_axle); garfo/paralama ficam nos ossos 0/1
  const legPlaced = runnerRobot.parts.find((p) => p.slot === 'pernaEsquerda')!;
  const allPos: number[] = [];
  for (const m of Object.values(legPlaced.part.regions)) {
    if (!m) continue;
    for (let i = 0; i < m.positions.length; i += 1) allPos.push(m.positions[i]!);
  }
  const bounds = computePositionsBounds(new Float32Array(allPos), 1);
  assert.ok((bounds.wheelRadius ?? 0) > 0.08, `wheelRadius deve ser detectado dinamicamente (obtido ${bounds.wheelRadius})`);

  let wheelVerts = 0;
  let forkVerts = 0;
  for (const [region, m] of Object.entries(legPlaced.part.regions)) {
    if (!m) continue;
    const sw = computeLegSkinWeights(m.positions, 'rodas', bounds, 5, 1, region as 'placa' | 'junta' | 'acento' | 'emissivo');
    for (let i = 0; i < sw.skinIndices.length; i += 4) {
      if (sw.skinIndices[i] === 2) wheelVerts += 1;
      else forkVerts += 1;
    }
  }
  assert.ok(wheelVerts > 40, `Roda deve ter vértices skineados ao osso wheel_axle (obtido ${wheelVerts})`);
  assert.ok(forkVerts > 40, `Garfo/paralama devem permanecer fixos nos ossos 0/1 (obtido ${forkVerts})`);

  // 3. IK também mantém a rotação viva das rodas em `rig.legL.foot.rotation.x` e `rig.legR.foot.rotation.x`!
  const wheelRig = makeMinimalRig(runnerCtx, 'humanoide', 'rodas', 'padrao');
  const ikState = createIkRuntimeState();
  evaluateAndApplyAnimation('ik', 'correr', 0.25, 1 / 60, wheelRig, ikState);
  const spinT0 = wheelRig.legL!.foot.rotation.x;
  evaluateAndApplyAnimation('ik', 'correr', 0.85, 1 / 60, wheelRig, ikState);
  const spinT1 = wheelRig.legL!.foot.rotation.x;
  assert.ok(spinT1 > spinT0 + 2.0, `IK deve girar continuamente o osso da roda (t0=${spinT0}, t1=${spinT1})`);
});

// ---------------------------------------------------------------------------
// 6. Árvore Cinemática (THREE.Skeleton) com Sockets Cervical, Dorsal e Caudal
// ---------------------------------------------------------------------------
test('createTorsoBones cria sockets cinemáticos (cervical, dorsal, caudal) válidos e preservando skinIndices em todos os 17 presets', () => {
  const studio = createStudio('skeleton-sockets-check');
  for (const preset of ARCHETYPE_PRESETS) {
    studio.dispatch({ type: 'personalizacao.preset', id: preset.id });
    const robot = buildRobot(studio.robot().recipe, { lod: 2 });
    const custom = robot.appearance.personalizacao;
    const bodyPlan = custom.tronco.plano;
    const segCount = custom.tronco.segmentosColuna;

    const torsoPlaced = robot.parts.find((p) => p.slot === 'tronco')!;
    const headPlaced = robot.parts.find((p) => p.slot === 'cabeca')!;
    const backPod = robot.attachments.find((a) => a.id === 'backPod');
    const tail = robot.attachments.find((a) => a.id === 'tail');

    const sx = Math.max(0.05, Math.abs(torsoPlaced.scale[0]));
    const sy = Math.max(0.05, Math.abs(torsoPlaced.scale[1]));
    const sz = Math.max(0.05, Math.abs(torsoPlaced.scale[2]));
    const horizontal = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';
    const chestY = horizontal ? 0.14 : 0.24;
    const chestZ = bodyPlan === 'centopeia' ? ((Math.max(3, Math.min(7, segCount)) - 1) * 0.22) / 2 : horizontal ? 0.16 : 0;

    const torsoBones = createTorsoBones(bodyPlan, segCount, {
      cervical: [
        (headPlaced.socket[0] - torsoPlaced.socket[0]) / sx,
        (headPlaced.socket[1] - torsoPlaced.socket[1]) / sy - chestY,
        (headPlaced.socket[2] - torsoPlaced.socket[2]) / sz - chestZ,
      ],
      dorsal: backPod
        ? [
            (backPod.position[0] - torsoPlaced.socket[0]) / sx,
            (backPod.position[1] - torsoPlaced.socket[1]) / sy - chestY,
            (backPod.position[2] - torsoPlaced.socket[2]) / sz - chestZ,
          ]
        : undefined,
      caudal: tail
        ? [
            (tail.position[0] - torsoPlaced.socket[0]) / sx,
            (tail.position[1] - torsoPlaced.socket[1]) / sy,
            (tail.position[2] - torsoPlaced.socket[2]) / sz,
          ]
        : undefined,
    });

    assert.equal(torsoBones.cervicalSocket.name, 'socket_cervical');
    assert.equal(torsoBones.dorsalSocket.name, 'socket_dorsal');
    assert.equal(torsoBones.caudalSocket.name, 'socket_caudal');

    // Hierarquia pai->filho garantida
    assert.equal(torsoBones.cervicalSocket.parent, torsoBones.chest, `${preset.id}: cervicalSocket deve ser filho de chest`);
    assert.ok(
      torsoBones.dorsalSocket.parent === torsoBones.spine || torsoBones.dorsalSocket.parent === torsoBones.chest,
      `${preset.id}: dorsalSocket deve ser filho de spine ou chest`,
    );
    assert.equal(torsoBones.caudalSocket.parent, torsoBones.pelvis, `${preset.id}: caudalSocket deve ser filho de pelvis`);

    // Os 3 sockets devem estar no final do array `skeleton.bones` para preservar os skinIndices 0..N das malhas do tronco
    const bones = torsoBones.skeleton.bones;
    assert.equal(bones[bones.length - 3], torsoBones.cervicalSocket);
    assert.equal(bones[bones.length - 2], torsoBones.dorsalSocket);
    assert.equal(bones[bones.length - 1], torsoBones.caudalSocket);

    for (const sock of [torsoBones.cervicalSocket, torsoBones.dorsalSocket, torsoBones.caudalSocket]) {
      assert.ok(
        Number.isFinite(sock.position.x) && Number.isFinite(sock.position.y) && Number.isFinite(sock.position.z),
        `${preset.id}: socket ${sock.name} tem coordenada inválida`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 7. Biomecânica IK v2 (Joelho de Ave, Zero Foot-Popping, Foot-Roll 4 Fases,
//    Hildebrand, 2ª Ordem, Asas Figura-8, Envelopes de Golpe, Cobra/Polvo)
// ---------------------------------------------------------------------------
test('IK v2 corrige o polo do joelho aviário (sem inversão de 60° em parado) e executa head-bobbing Hold & Thrust', () => {
  const studio = createStudio('avian-ik-v2');
  studio.dispatch({ type: 'personalizacao.preset', id: 'galinha_guerra' });
  const birdCtx = resolveRobotAnimationProfile(studio.robot());
  const birdRig = makeMinimalRig(birdCtx, 'humanoide', 'ave_reversa', 'asa', false, true);
  const ikState = createIkRuntimeState();

  evaluateAndApplyAnimation('ik', 'parado', 0.25, 1 / 60, birdRig, ikState);
  // Antes do fix, poleZ = -0.58 forçava deltaKnee ≈ -1.09 rad (-62°) mesmo parado!
  assert.ok(
    Math.abs(birdRig.legL!.shin.rotation.x) < 0.35 && Math.abs(birdRig.legR!.shin.rotation.x) < 0.35,
    `Joelho aviário em parado não pode inverter (L=${birdRig.legL!.shin.rotation.x}, R=${birdRig.legR!.shin.rotation.x})`,
  );

  // Head-bobbing Hold (0..0.62) vs Thrust (0.62..1.0): thrust avança rapidamente em Z
  const hHoldStart = evaluateAvianHeadBob(0.05);
  const hHoldEnd = evaluateAvianHeadBob(0.58);
  const hThrustEnd = evaluateAvianHeadBob(0.95);
  assert.ok(hHoldEnd.thrustZ < hHoldStart.thrustZ, 'Durante fase Hold a cabeça recua relativamente ao tronco');
  assert.ok(hThrustEnd.thrustZ > hHoldEnd.thrustZ + 0.5, 'Durante fase Thrust a cabeça dispara rapidamente para frente');
});

test('Foot-Lock IK v2 tem rolagem de 4 fases (heel-strike -> plano -> toe-off -> swing) e zero popping na transição', () => {
  const duty = 0.6;
  const heelStrike = evaluateFootLockCycle(0.01, duty, 0.26, 0.14, 0.02);
  const midStance = evaluateFootLockCycle(0.3, duty, 0.26, 0.14, 0.02);
  const toeOff = evaluateFootLockCycle(duty - 0.01, duty, 0.26, 0.14, 0.02);
  const midSwing = evaluateFootLockCycle(duty + (1 - duty) * 0.42, duty, 0.26, 0.14, 0.02);

  assert.ok((heelStrike.anklePitch ?? 0) < -0.1, `Heel-strike deve dorsifletir tornozelo (${heelStrike.anklePitch})`);
  assert.equal(midStance.anklePitch, 0, 'Mid-stance deve manter pé 100% plano');
  assert.ok((toeOff.anklePitch ?? 0) > 0.2, `Toe-off deve plantarfletir tornozelo (${toeOff.anklePitch})`);
  assert.ok((toeOff.toeBend ?? 0) < -0.2, `Toe-off deve manter dedos cravados no solo (${toeOff.toeBend})`);
  assert.ok(midSwing.offset[1] > 0.1, `Mid-swing deve elevar pé acima do solo (${midSwing.offset[1]})`);

  // Continuidade real sem popping no espaço 3D durante transição stance <-> swing!
  const ctx = makeRigContext({ locomotionProfile: 'humanoide' });
  const rig = makeMinimalRig(ctx, 'humanoide', 'padrao', 'padrao');
  const state = createIkRuntimeState();
  let prevFootLY: number | null = null;
  let maxJumpY = 0;
  for (let step = 0; step < 120; step += 1) {
    const t = step * (1 / 60);
    evaluateAndApplyAnimation('ik', 'caminhar', t, 1 / 60, rig, state);
    const fy = state.lastMarkers.footL?.[1] ?? 0;
    if (prevFootLY !== null && step > 3) {
      maxJumpY = Math.max(maxJumpY, Math.abs(fy - prevFootLY));
    }
    prevFootLY = fy;
  }
  assert.ok(maxJumpY < 0.04, `Pé não pode dar estalo/popping vertical entre quadros (maior salto=${maxJumpY.toFixed(4)}m)`);
});

test('Dinâmica de 2ª Ordem, Asas Figura-8, Envelopes de Golpe e Cobra/Polvo IK v2', () => {
  // 1. Second-order spring convergence & stability across variable dt
  const spring = { x: 0, y: 0, yd: 0, initialized: false };
  stepSecondOrder(spring, 0, 1 / 60, 4.0, 0.65, 0.25);
  let val = 0;
  for (let i = 0; i < 90; i += 1) {
    val = stepSecondOrder(spring, 1.0, i % 3 === 0 ? 0.033 : 0.016, 4.0, 0.65, 0.25);
    assert.ok(Number.isFinite(val), 'Second-order spring não pode divergir');
  }
  assert.ok(Math.abs(val - 1.0) < 0.05, `Second-order spring deve convergir para o alvo (obtido ${val})`);

  // 2. Figure-8 aerodynamic wing stroke: downstroke unfolds & creates lift, upstroke folds & feathers
  const downMid = evaluateWingFigure8Stroke(0.25, 'penas', 1.0);
  const upMid = evaluateWingFigure8Stroke(0.75, 'penas', 1.0);
  assert.ok(downMid.liftImpulse > 0.7, `Downstroke deve gerar alto empuxo (${downMid.liftImpulse})`);
  assert.ok(downMid.fold < 0.08, `Downstroke deve manter asa estendida (${downMid.fold})`);
  assert.ok(upMid.fold > 0.35, `Upstroke deve dobrar asa para reduzir arrasto (${upMid.fold})`);
  assert.ok(upMid.pitch < downMid.pitch, 'Upstroke deve supinar (feathering) comparado à pronação do downstroke');

  // 3. Strike envelope: windup -> snappy strike -> hold -> recover
  assert.ok(evaluateStrikeEnvelope(0.2).windup > 0.7);
  assert.ok(evaluateStrikeEnvelope(0.52).hold > 0.6);
  assert.ok(evaluateStrikeEnvelope(0.78).recover > 0.7);

  // 4. Cobra 'pular' (Bote de Serpente) e Kraken 'correr' (Torpedo a Jato) preservam cinemática de espécie!
  const studio = createStudio('cobra-kraken-ik-v2');
  studio.dispatch({ type: 'personalizacao.preset', id: 'naga_serpente' });
  const cobraCtx = resolveRobotAnimationProfile(studio.robot());
  const cobraStrike = computeIkTargets('pular', 0.56, cobraCtx);
  assert.equal(cobraStrike.pelvisPitch, 0, 'Serpente nunca inclina a pelve em pitch no solo');
  assert.ok(Math.abs(cobraStrike.pelvisOffset[2]) > 0.02, 'Bote de serpente deve avançar/enrolar em Z');

  studio.dispatch({ type: 'personalizacao.preset', id: 'kraken_abissal' });
  const krakenCtx = resolveRobotAnimationProfile(studio.robot());
  const krakenJet = computeIkTargets('correr', 0.4, krakenCtx);
  assert.ok(krakenJet.pelvisPitch > 0.5, `Polvo em Propulsão a Jato deve assumir postura horizontal de torpedo (${krakenJet.pelvisPitch})`);
});


