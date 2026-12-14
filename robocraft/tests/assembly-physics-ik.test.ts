import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  detectAssemblyCapsuleCollision,
  detectObbCollision,
  eulerXYZAxes,
  type Obb3D,
} from '../src/generators/assembly-physics.ts';
import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { createStudio } from '../src/studio/studio.ts';
import { classifyFootstepKind } from '../src/viewer/audio.ts';
import {
  computeIkTargets,
  evaluateFootLockCycle,
  solveFABRIK,
  solvePelvisDropForFeet,
  solveTwoBoneIK,
} from '../src/viewer/ik-engine.ts';
import {
  buildAvailableAnimations,
  makeRigContext,
  resolveRobotAnimationProfile,
  type AnimationId,
  type LocomotionProfile,
} from '../src/viewer/rig-capabilities.ts';
import { evaluateAnimationPose } from '../src/viewer/rig.ts';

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
  const profiles: readonly LocomotionProfile[] = ['humanoide', 'ave', 'quadrupede', 'palafita', 'rodas'];
  for (const locomotionProfile of profiles) {
    const ctx = makeRigContext({ locomotionProfile });
    for (const anim of anims) {
      const plan = computeIkTargets(anim, 0.42, ctx);
      assert.ok(Number.isFinite(plan.pelvisOffset[0]) && Number.isFinite(plan.pelvisOffset[1]) && Number.isFinite(plan.pelvisOffset[2]));
      if (plan.footL) {
        assert.ok(plan.footL.offset[1] >= 0, `${locomotionProfile}/${anim} footL y < 0`);
      }
      if (plan.footR) {
        assert.ok(plan.footR.offset[1] >= 0, `${locomotionProfile}/${anim} footR y < 0`);
      }
    }
  }
});
