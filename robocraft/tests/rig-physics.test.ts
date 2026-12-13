import test from 'node:test';
import assert from 'node:assert/strict';

import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { ARCHETYPE_PRESETS } from '../src/model/customization.ts';
import { CapeClothSim } from '../src/viewer/cloth.ts';
import {
  ANIMATION_OPTIONS,
  buildAvailableAnimations,
  computeArmSkinWeights,
  computeLegSkinWeights,
  computePositionsBounds,
  computeTailSkinWeights,
  computeTorsoSkinWeights,
  createArmBones,
  createLegBones,
  createTailBones,
  ensureValidAnimation,
  evaluateAnimationPose,
  makeRigContext,
  resolveRobotAnimationProfile,
} from '../src/viewer/rig.ts';

function assertNormalizedWeights(weights: Float32Array, label: string): void {
  const count = weights.length / 4;
  assert.ok(count > 0, `${label}: precisa ter vértices`);
  for (let i = 0; i < count; i += 1) {
    const sum = (weights[i * 4] ?? 0) + (weights[i * 4 + 1] ?? 0) + (weights[i * 4 + 2] ?? 0) + (weights[i * 4 + 3] ?? 0);
    assert.ok(Math.abs(sum - 1) < 1e-4, `${label} vértice ${i}: soma de pesos ${sum} != 1`);
  }
}

function buildPresetRobot(presetId: string) {
  const preset = ARCHETYPE_PRESETS.find((p) => p.id === presetId);
  assert.ok(preset, `preset ${presetId} existe`);
  const baseRecipe = rollRobot('101');
  return buildRobot({
    ...baseRecipe,
    aparencia: { personalizacao: preset.personalizacao },
  });
}

test('todas as animações base e especiais geram poses finitas e distintas para membros, dedos, patas e cauda', () => {
  const ctx = makeRigContext({
    bodyPlan: 'humanoide',
    locomotion: 'padrao',
    rangedLeft: 'tiro',
    rangedRight: 'tiro',
    tailAttackKind: 'escorpiao',
    hasTail: true,
    canFly: true,
    flightMode: 'asas',
    headAttackKind: 'investida_chifre',
    hasShield: true,
  });

  const allAvailable = buildAvailableAnimations(ctx);
  assert.ok(allAvailable.length >= 9, `esperava >= 9 ações quando equipado com tudo, veio ${allAvailable.length}`);
  assert.ok(ANIMATION_OPTIONS.length >= 6);

  let maxJumpY = 0;
  let maxFirePulse = 0;
  let maxStrikePulse = 0;
  let maxTailStrike = 0;
  let maxTailArch = -Infinity;
  let minTailArch = Infinity;
  let maxFlightY = 0;

  for (const opt of allAvailable) {
    for (let step = 0; step < 30; step += 1) {
      const t = step * 0.08;
      const pose = evaluateAnimationPose(opt.id, t, ctx);
      assert.ok(Number.isFinite(pose.rootOffset[0]) && Number.isFinite(pose.rootOffset[1]) && Number.isFinite(pose.rootOffset[2]));
      assert.equal(pose.tail.length, 5);
      for (const seg of pose.tail) {
        assert.ok(Number.isFinite(seg.x) && Number.isFinite(seg.y) && Number.isFinite(seg.z));
      }
      assert.ok(Number.isFinite(pose.armL.fingers.thumb) && Number.isFinite(pose.armL.fingers.pinky));
      assert.ok(Number.isFinite(pose.legL.toes) && Number.isFinite(pose.legR.toes));

      if (opt.id === 'pular') maxJumpY = Math.max(maxJumpY, pose.rootOffset[1]);
      if (opt.id === 'disparar') maxFirePulse = Math.max(maxFirePulse, pose.firePulseL, pose.firePulseR);
      if (opt.id === 'combate') maxStrikePulse = Math.max(maxStrikePulse, pose.strikePulse);
      if (opt.id === 'ataque_cauda') {
        maxTailStrike = Math.max(maxTailStrike, pose.tailStrikePulse);
        const arch = pose.tail.reduce((acc, seg) => acc + seg.x, 0);
        maxTailArch = Math.max(maxTailArch, arch);
        minTailArch = Math.min(minTailArch, arch);
      }
      if (opt.id === 'voo') maxFlightY = Math.max(maxFlightY, pose.rootOffset[1]);
    }
  }

  assert.ok(maxJumpY > 0.75, `Pulo deve elevar o robô (maxJumpY=${maxJumpY})`);
  assert.ok(maxFirePulse > 0.85, `Disparo deve emitir pulso de tiro (maxFirePulse=${maxFirePulse})`);
  assert.ok(maxStrikePulse > 0.8, `Combate deve emitir pulso de golpe (maxStrikePulse=${maxStrikePulse})`);
  assert.ok(maxTailStrike > 0.8, `Ataque de escorpião deve emitir pulso de ferrão (maxTailStrike=${maxTailStrike})`);
  assert.ok(minTailArch < -0.15, `Cauda de escorpião deve recuar no preparo (minTailArch=${minTailArch})`);
  assert.ok(maxTailArch > 0.9 && maxTailArch < 1.6, `Cauda de escorpião deve estocar à frente da cabeça sem atravessar o tronco (maxTailArch=${maxTailArch})`);
  assert.ok(maxFlightY > 0.6, `Voo deve elevar o robô acima do solo (maxFlightY=${maxFlightY})`);

  const walkPose = evaluateAnimationPose('caminhar', 0.35, ctx);
  const runPose = evaluateAnimationPose('correr', 0.35, ctx);
  assert.ok(Math.abs(runPose.clothAirflow[2]) > Math.abs(walkPose.clothAirflow[2]) * 2, 'Corrida deve gerar fluxo de ar muito mais forte para a capa');
  assert.ok(runPose.armL.fingers.index > walkPose.armL.fingers.index, 'Corrida deve fechar mais os dedos das mãos do que caminhada');
});

test('ações disponíveis são condicionadas às armas e acessórios reais (sem arma de fogo => sem Disparo; escorpião => Ataque de Ferrão)', () => {
  // 1. Galinha de Guerra: sem armas de fogo, perfil ave, tem Bicada Furiosa e Voo com Asas (asas-braço)
  const chicken = buildPresetRobot('galinha_guerra');
  const chickenProf = resolveRobotAnimationProfile(chicken);
  const chickenAnims = buildAvailableAnimations(chickenProf);
  assert.equal(chickenProf.locomotionProfile, 'ave');
  assert.equal(chickenProf.hasAnyFirearm, false);
  assert.equal(chickenAnims.some((a) => a.id === 'disparar'), false, 'Galinha sem arma de fogo NÃO pode ter Disparo');
  assert.equal(chickenAnims.some((a) => a.id === 'investida'), true, 'Galinha com bico deve ter Bicada Furiosa');
  assert.equal(chickenAnims.some((a) => a.id === 'ataque_cauda'), false, 'Leque de penas não gera ataque de ferrão');
  assert.equal(ensureValidAnimation('disparar', chickenAnims), 'parado', 'Fallback automático ao trocar para robô sem arma de fogo');

  // 2. Macaco Mecânico: sem arma de fogo, perfil macaco, tem Chicote de Cauda (cauda preênsil)
  const monkey = buildPresetRobot('macaco_mecanico');
  const monkeyProf = resolveRobotAnimationProfile(monkey);
  const monkeyAnims = buildAvailableAnimations(monkeyProf);
  assert.equal(monkeyProf.locomotionProfile, 'macaco');
  assert.equal(monkeyProf.hasAnyFirearm, false);
  assert.equal(monkeyAnims.some((a) => a.id === 'disparar'), false, 'Macaco sem arma de fogo NÃO pode ter Disparo');
  assert.equal(monkeyAnims.some((a) => a.id === 'ataque_cauda'), true, 'Macaco com cauda preênsil deve ter ataque de cauda');

  // 3. Aranha Caçadora: sem arma de fogo, perfil aranha, tem Mordida Feral (quelíceras)
  const spider = buildPresetRobot('aranha_cacadora');
  const spiderProf = resolveRobotAnimationProfile(spider);
  const spiderAnims = buildAvailableAnimations(spiderProf);
  assert.equal(spiderProf.locomotionProfile, 'aranha');
  assert.equal(spiderProf.hasAnyFirearm, false);
  assert.equal(spiderAnims.some((a) => a.id === 'disparar'), false, 'Aranha sem arma de fogo NÃO pode ter Disparo');
  assert.equal(spiderAnims.some((a) => a.id === 'investida'), true, 'Aranha com quelíceras deve ter Mordida Feral');

  // 4. Centopeia Blindada: sem arma de fogo, perfil centopeia, tem Corte de Cauda (cauda lâmina)
  const centipede = buildPresetRobot('centopeia_blindada');
  const centipedeProf = resolveRobotAnimationProfile(centipede);
  const centipedeAnims = buildAvailableAnimations(centipedeProf);
  assert.equal(centipedeProf.locomotionProfile, 'centopeia');
  assert.equal(centipedeProf.hasAnyFirearm, false);
  assert.equal(centipedeAnims.some((a) => a.id === 'disparar'), false, 'Centopeia sem arma de fogo NÃO pode ter Disparo');
  assert.equal(centipedeAnims.some((a) => a.id === 'ataque_cauda'), true, 'Centopeia com cauda lâmina deve ter Corte de Cauda');

  // 5. Serra & Bazooka: tem bazooka E, serra D, cauda de escorpião e propulsor!
  const sawBaz = buildPresetRobot('serra_bazooka');
  const sawProf = resolveRobotAnimationProfile(sawBaz);
  const sawAnims = buildAvailableAnimations(sawProf);
  assert.equal(sawProf.rangedLeft, 'bazooka');
  assert.equal(sawProf.rangedRight, 'none');
  assert.equal(sawProf.meleeRight, 'serra');
  assert.equal(sawProf.tailAttackKind, 'escorpiao');
  assert.equal(sawAnims.some((a) => a.id === 'disparar'), true);
  assert.equal(sawAnims.find((a) => a.id === 'combate')?.label, 'Corte de Serra');
  assert.equal(sawAnims.find((a) => a.id === 'ataque_cauda')?.label, 'Ataque de Ferrão');

  // Disparo da Serra & Bazooka: apenas braço esquerdo (bazooka) dispara e mira reto em +Z; serra direita NÃO dispara!
  let sawFireL = 0;
  let sawFireR = 0;
  for (let s = 0; s < 25; s += 1) {
    const p = evaluateAnimationPose('disparar', s * 0.04, sawProf);
    sawFireL = Math.max(sawFireL, p.firePulseL);
    sawFireR = Math.max(sawFireR, p.firePulseR);
    assert.ok(Math.abs(p.armL.shoulder.x) < 0.35, `Bazooka deve mirar horizontalmente (+Z), x=${p.armL.shoulder.x}`);
  }
  assert.ok(sawFireL > 0.8, 'Bazooka esquerda deve disparar');
  assert.equal(sawFireR, 0, 'Serra elétrica direita NÃO pode disparar projéteis');

  // 6. Lobo Quadrúpede: sem armas nos braços (patas), mas tem Canhão Dorsal nas costas!
  const wolf = buildPresetRobot('lobo_quadrupede');
  const wolfProf = resolveRobotAnimationProfile(wolf);
  assert.equal(wolfProf.locomotionProfile, 'quadrupede');
  assert.equal(wolfProf.hasDorsalCannon, true);
  assert.equal(wolfProf.hasAnyFirearm, true);
  let dorsalMax = 0;
  let armFireMax = 0;
  for (let s = 0; s < 25; s += 1) {
    const p = evaluateAnimationPose('disparar', s * 0.04, wolfProf);
    dorsalMax = Math.max(dorsalMax, p.firePulseDorsal);
    armFireMax = Math.max(armFireMax, p.firePulseL, p.firePulseR);
  }
  assert.ok(dorsalMax > 0.8, 'Canhão dorsal do lobo deve disparar');
  assert.equal(armFireMax, 0, 'Patas dianteiras do lobo não podem disparar projéteis');
});

test('caminhada e corrida são cinematicamente distintas entre humanoide, ave, macaco, quadrúpede, aranha, centopeia, tanque e foguete', () => {
  const t = 0.28;
  const humanWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'humanoide' }));
  const birdWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'ave', bodyPlan: 'ave', locomotion: 'ave_reversa' }));
  const monkeyWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'macaco', footType: 'macaco' }));
  const quadWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'quadrupede', bodyPlan: 'quadrupede', locomotion: 'quadrupede' }));
  const spiderWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'aranha', bodyPlan: 'aranha', locomotion: 'aranha' }));
  const centipedeWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'centopeia', bodyPlan: 'centopeia', locomotion: 'centopeia' }));
  const tankWalk = evaluateAnimationPose('caminhar', t, makeRigContext({ locomotionProfile: 'tanque', bodyPlan: 'tanque', locomotion: 'esteira' }));
  const rocketRun = evaluateAnimationPose('correr', t, makeRigContext({ locomotionProfile: 'foguete', locomotion: 'foguete' }));

  // Ave dobra joelho ao contrário (digitígrado) em relação ao humanoide
  assert.ok(birdWalk.legL.knee < 0 && humanWalk.legL.knee > 0, 'Ave deve usar dobra de joelho reversa em relação ao humanoide');
  // Macaco anda curvado à frente (knuckle-walk) com tronco bem inclinado
  assert.ok(monkeyWalk.pelvis.x > 0.25 && monkeyWalk.pelvis.x > humanWalk.pelvis.x + 0.15, 'Macaco deve caminhar mais curvado que humanoide');
  // Quadrúpede usa trote diagonal real: braço esquerdo (FL) em fase com perna direita (BR) e oposto à perna esquerda (BL)
  assert.equal(Math.sign(quadWalk.armL.shoulder.x), Math.sign(quadWalk.legR.hip.x), 'Quadrúpede deve trotar em diagonal (FL + BR)');
  assert.equal(Math.sign(quadWalk.armL.shoulder.x), -Math.sign(quadWalk.legL.hip.x), 'Quadrúpede deve alternar FL oposto a BL');
  // Tanque não dá passos com pernas
  assert.equal(tankWalk.legL.hip.x, tankWalk.legR.hip.x, 'Tanque em esteiras não alterna passos de perna');
  // Aranha e Centopeia têm amplitudes de onda multipatas bem mais fortes que humanoide
  assert.ok(spiderWalk.legL.waveAmp > 0.5 && centipedeWalk.legL.waveAmp > 0.6);
  // Foguete em corrida voa elevado, inclinado horizontalmente e com propulsor no máximo
  assert.ok(rocketRun.rootOffset[1] > 0.3 && rocketRun.pelvis.x > 0.5 && rocketRun.thrusterPulse === 1);
});

test('skinning de braço atribui pesos reais e normalizados aos 5 dedos individuais (polegar..mindinho)', () => {
  const recipe = rollRobot('48213');
  const robot = buildRobot({
    ...recipe,
    aparencia: {
      personalizacao: {
        bracoEsquerdo: { modo: 'membro', mao: 'punho' },
      },
    },
  });
  const arm = robot.parts.find((p) => p.slot === 'bracoEsquerdo');
  assert.ok(arm, 'braço esquerdo existe');

  const boneHits = new Set<number>();
  for (const mesh of Object.values(arm.part.regions)) {
    if (!mesh) continue;
    const res = computeArmSkinWeights(mesh.positions, 'membro');
    assertNormalizedWeights(res.skinWeights, 'bracoEsquerdo');
    for (let i = 0; i < res.skinIndices.length; i += 1) {
      if ((res.skinWeights[i] ?? 0) > 0.15) {
        boneHits.add(res.skinIndices[i]!);
      }
    }
  }

  const armBones = createArmBones('esquerda', 'membro');
  assert.equal(armBones.skeleton.bones.length, 8, 'braço deve ter 8 ossos (ombro, antebraço, mão + 5 dedos)');
  for (const fingerBone of [3, 4, 5, 6, 7]) {
    assert.ok(boneHits.has(fingerBone), `osso de dedo ${fingerBone} deve influenciar vértices da mão`);
  }
});

test('skinning de perna/pata e cauda pélvica cobre dedos das patas e todas as 5 vértebras da cauda', () => {
  const robot = buildPresetRobot('lobo_quadrupede');

  const torso = robot.parts.find((p) => p.slot === 'tronco');
  assert.ok(torso);
  for (const mesh of Object.values(torso.part.regions)) {
    if (!mesh) continue;
    const res = computeTorsoSkinWeights(mesh.positions, 'quadrupede');
    assertNormalizedWeights(res.skinWeights, 'tronco');
  }

  const leg = robot.parts.find((p) => p.slot === 'pernaDireita');
  assert.ok(leg);
  const legBoneHits = new Set<number>();
  for (const mesh of Object.values(leg.part.regions)) {
    if (!mesh) continue;
    const bounds = computePositionsBounds(mesh.positions);
    const res = computeLegSkinWeights(mesh.positions, 'quadrupede', bounds);
    assertNormalizedWeights(res.skinWeights, 'pernaDireita');
    for (let i = 0; i < res.skinIndices.length; i += 1) {
      if ((res.skinWeights[i] ?? 0) > 0.1) legBoneHits.add(res.skinIndices[i]!);
    }
  }
  const legBones = createLegBones('direita', 'quadrupede', { minY: -0.72, maxY: 0, minZ: -0.15, maxZ: 0.2 });
  assert.equal(legBones.skeleton.bones.length, 4);
  assert.ok(legBoneHits.has(2) && legBoneHits.has(3), 'pata deve articular tornozelo (2) e dedos/garras (3)');

  const tailAttach = robot.attachments.find((a) => a.id === 'tail');
  assert.ok(tailAttach, 'lobo quadrúpede deve ter cauda pélvica');
  const tailBoneHits = new Set<number>();
  let tailMaxLen = 0;
  for (const mesh of Object.values(tailAttach.regions)) {
    if (!mesh) continue;
    const { weights, maxLength } = computeTailSkinWeights(mesh.positions);
    tailMaxLen = Math.max(tailMaxLen, maxLength);
    assertNormalizedWeights(weights.skinWeights, 'cauda');
    for (let i = 0; i < weights.skinIndices.length; i += 1) {
      if ((weights.skinWeights[i] ?? 0) > 0.1) tailBoneHits.add(weights.skinIndices[i]!);
    }
  }
  const tailBones = createTailBones(tailMaxLen, [0, 0.2, -0.98]);
  assert.equal(tailBones.chain.length, 5);
  for (const b of [0, 1, 2, 3, 4]) {
    assert.ok(tailBoneHits.has(b), `vértebra da cauda ${b} deve ter vértices vinculados`);
  }
});

test('simulação Verlet da capa é estável, mantém ombros fixos, esvoaça com vento e respeita colisores do tronco', () => {
  const sim = new CapeClothSim({
    cols: 11,
    rows: 14,
    topWidth: 0.34,
    bottomWidth: 0.56,
    length: 0.86,
    anchor: [0, 0.098, -0.125],
  });

  const colliders = [
    { center: [0, -0.06, 0.06] as const, radius: 0.16 },
    { center: [0, -0.34, 0.04] as const, radius: 0.17 },
  ];

  for (let i = 0; i < 45; i += 1) {
    sim.step(1 / 60, [0, -9.8, 0], [0, 0, -0.4], 0.4, colliders, -1.2);
  }
  const hemIndex = (sim.rows - 1) * sim.cols + Math.floor(sim.cols / 2);
  const idleHemZ = sim.pos[hemIndex * 3 + 2]!;

  for (let i = 0; i < 90; i += 1) {
    sim.step(1 / 60, [0, -9.8, 0], [0, 0.35, -7.8], 1.5, colliders, -1.2);
  }
  const runHemZ = sim.pos[hemIndex * 3 + 2]!;

  for (let i = 0; i < sim.pos.length; i += 1) {
    assert.ok(Number.isFinite(sim.pos[i]), `coordenada ${i} da capa deve ser finita`);
  }
  for (let c = 0; c < sim.cols; c += 1) {
    const o = c * 3;
    assert.ok(Math.abs(sim.pos[o]! - sim.anchorPos[o]!) < 1e-6);
    assert.ok(Math.abs(sim.pos[o + 1]! - sim.anchorPos[o + 1]!) < 1e-6);
    assert.ok(Math.abs(sim.pos[o + 2]! - sim.anchorPos[o + 2]!) < 1e-6);
  }

  assert.ok(runHemZ < idleHemZ - 0.08, `bainha da capa deve voar para trás (-Z) na corrida (idle=${idleHemZ.toFixed(3)}, run=${runHemZ.toFixed(3)})`);

  for (let i = sim.cols; i < sim.vertexCount; i += 1) {
    const x = sim.pos[i * 3]!;
    const y = sim.pos[i * 3 + 1]!;
    const z = sim.pos[i * 3 + 2]!;
    for (const col of colliders) {
      const dist = Math.hypot(x - col.center[0], y - col.center[1], z - col.center[2]);
      assert.ok(dist >= col.radius - 0.015, `vértice ${i} atravessou colisor corporal (dist=${dist.toFixed(4)} < ${col.radius})`);
    }
  }
});
