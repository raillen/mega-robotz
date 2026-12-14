import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { encodePngRgba } from '../src/core/encoding/png.ts';
import { pushSculptedBlade } from '../src/core/geometry/mecha-details.ts';
import { finalizeMesh } from '../src/core/geometry/mesh.ts';
import { exportPartGlb, exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { validateGlb } from '../src/export/validate-glb.ts';
import { generatePart } from '../src/generators/part.ts';
import { buildRobot } from '../src/generators/robot.ts';
import { createSketch } from '../src/generators/sketch.ts';
import { CHASSIS } from '../src/model/chassis.ts';
import { ARCHETYPE_PRESETS } from '../src/model/customization.ts';
import { rollCombatDrop } from '../src/model/drop.ts';
import { computeRobotEnergy } from '../src/model/energy-system.ts';
import {
  DEFAULT_VFX_CONFIG,
  VFX_CHANNELS,
  VFX_INTENSITY_RANGE,
  VFX_STYLES,
  resolveVfxColors,
  resolveVfxConfig,
} from '../src/model/vfx.ts';
import { createStudio, familyRecipe } from '../src/studio/studio.ts';
import { createSoundEngine } from '../src/viewer/audio.ts';
import { ParticlePool } from '../src/viewer/fx.ts';
import { PbrMaterials, RENDER_STYLES, createXrayMaterial, renderStyleMeta } from '../src/viewer/pbr.ts';
import {
  applyPoseToRig,
  buildAvailableAnimations,
  createArmBones,
  createLegBones,
  createTorsoBones,
  createWingBones,
  evaluateAnimationPose,
  resolveRobotAnimationProfile,
  type AnimationId,
  type CharacterRig,
} from '../src/viewer/rig.ts';
import {
  createSelfCollisionState,
  resolveRigSelfCollisions,
  weaponCollisionProfile,
} from '../src/viewer/self-collision.ts';

function tinyPngDataUrl(r: number, g: number, b: number): string {
  const rgba = new Uint8ClampedArray([
    r, g, b, 255, r, g, b, 255,
    r, g, b, 255, r, g, b, 255,
  ]);
  const png = encodePngRgba(2, 2, rgba);
  let bin = '';
  for (let i = 0; i < png.length; i += 1) bin += String.fromCharCode(png[i]!);
  return `data:image/png;base64,${Buffer.from(bin, 'binary').toString('base64')}`;
}

test('VFX config: resolveVfxConfig clamps intensity, preserves defaults, and resolves custom colors', () => {
  const def = resolveVfxConfig(undefined);
  assert.deepEqual(def, DEFAULT_VFX_CONFIG);

  const custom = resolveVfxConfig({
    jatos: { estilo: 'fogo', intensidade: 9.5, cor: '#ff5500' },
    armas: { estilo: 'eletrico', intensidade: 0.1 },
    passos: { estilo: 'gelo', intensidade: 1.4, cor: 'invalid-color' },
  });
  assert.equal(custom.jatos.estilo, 'fogo');
  assert.equal(custom.jatos.intensidade, VFX_INTENSITY_RANGE[1]);
  assert.equal(custom.jatos.cor, '#FF5500');
  assert.equal(custom.armas.estilo, 'eletrico');
  assert.equal(custom.armas.intensidade, VFX_INTENSITY_RANGE[0]);
  assert.equal(custom.passos.cor, undefined);

  const padraoColors = resolveVfxColors(DEFAULT_VFX_CONFIG.jatos, '#22CCFF', '#FFAA00');
  assert.equal(padraoColors.primaryHex, '#22CCFF');
  assert.equal(padraoColors.secondaryHex, '#FFAA00');

  const overrideColors = resolveVfxColors(custom.jatos, '#22CCFF', '#FFAA00');
  assert.equal(overrideColors.primaryHex, '#FF5500');
  assert.ok(VFX_STYLES.length >= 7);
  assert.deepEqual([...VFX_CHANNELS], ['jatos', 'armas', 'passos']);
});

test('Studio commands: vfx.definir, vfx.padrao, robo.restaurar, and robo.gerarAleatorio manage VFX cleanly', () => {
  const studio = createStudio('vfx-seed-1');
  const r1 = studio.dispatch({ type: 'vfx.definir', canal: 'jatos', patch: { estilo: 'plasma', intensidade: 1.7, cor: '#a855f7' } });
  assert.equal(r1.ok, true);
  assert.equal(studio.robot().appearance.vfx.jatos.estilo, 'plasma');
  assert.equal(studio.robot().appearance.vfx.jatos.intensidade, 1.7);
  assert.equal(studio.robot().appearance.vfx.jatos.cor, '#A855F7');

  const r2 = studio.dispatch({ type: 'vfx.padrao' });
  assert.equal(r2.ok, true);
  assert.deepEqual(studio.robot().appearance.vfx, DEFAULT_VFX_CONFIG);

  studio.dispatch({ type: 'vfx.definir', canal: 'passos', patch: { estilo: 'toxina', intensidade: 1.8 } });
  studio.dispatch({ type: 'robo.restaurar' });
  assert.deepEqual(studio.robot().appearance.vfx, DEFAULT_VFX_CONFIG);

  studio.dispatch({ type: 'robo.gerarAleatorio', seed: 'rand-vfx-99' });
  const randVfx = studio.robot().appearance.vfx;
  for (const ch of VFX_CHANNELS) {
    assert.ok(randVfx[ch].intensidade >= VFX_INTENSITY_RANGE[0] && randVfx[ch].intensidade <= VFX_INTENSITY_RANGE[1]);
  }
});

test('Energy system: computes deterministic battery capacity, consumption, autonomy, and reacts to heavy loadouts', () => {
  const lightRecipe = familyRecipe('vespa', 'energy-light');
  const lightRobot = buildRobot(lightRecipe);
  const eLight = lightRobot.energy;
  assert.ok(eLight.capacidadeWh > 0 && Number.isFinite(eLight.capacidadeWh));
  assert.ok(eLight.potenciaMaxW > 0 && Number.isFinite(eLight.potenciaMaxW));
  assert.ok(eLight.consumoTotalW > 0 && Number.isFinite(eLight.consumoTotalW));
  assert.ok(eLight.autonomiaMinutos > 0 && Number.isFinite(eLight.autonomiaMinutos));
  assert.equal(eLight.subsistemas.length, 6);
  const sumSubs = eLight.subsistemas.reduce((acc, sub) => acc + sub.consumoW, 0);
  assert.equal(eLight.consumoTotalW, sumSubs);

  // Heavy weapon + rocket legs + high VFX intensity increases draw compared to baseline
  const heavyRobot = buildRobot({
    ...lightRecipe,
    aparencia: {
      ...lightRecipe.aparencia,
      personalizacao: {
        pernas: { locomocao: 'foguete' },
        bracoDireito: { modo: 'canhao' },
        bracoEsquerdo: { modo: 'bazooka' },
        dorso: { tipo: 'propulsor' },
        asas: { tipo: 'jato' },
      },
      vfx: {
        jatos: { estilo: 'plasma', intensidade: 2.0 },
        armas: { estilo: 'eletrico', intensidade: 2.0 },
        passos: { estilo: 'fogo', intensidade: 2.0 },
      },
    },
  });
  assert.ok(
    heavyRobot.energy.consumoTotalW > eLight.consumoTotalW,
    `esperado consumo pesado (${heavyRobot.energy.consumoTotalW}W) > leve (${eLight.consumoTotalW}W)`,
  );
  const lightVfxW = eLight.subsistemas.find((s) => s.id === 'vfx')?.consumoW ?? 0;
  const heavyVfxW = heavyRobot.energy.subsistemas.find((s) => s.id === 'vfx')?.consumoW ?? 0;
  assert.ok(heavyVfxW > lightVfxW);
  assert.ok(heavyRobot.energy.temperaturaC >= eLight.temperaturaC);

  // Direct call determinism check
  const direct = computeRobotEnergy({
    chassi: lightRecipe.chassi,
    pecas: lightRecipe.pecas,
    appearance: lightRobot.appearance,
    pesoTotalKg: lightRobot.stats.peso.detalhamento.totalKg,
    sobrecargaPeso: lightRobot.stats.peso.sobrecarga,
  });
  assert.deepEqual(direct, eLight);
});

test('GLB export: embeds custom PBR PNG data URLs, rig:tronco hierarchy, and extra clips (Combate/Disparar/AtaqueFerrao/Voo)', () => {
  const baseRecipe = familyRecipe('escorpiao', 'glb-pbr-anim');
  const dataUrl = tinyPngDataUrl(220, 64, 48);
  const robot = buildRobot({
    ...baseRecipe,
    aparencia: {
      ...baseRecipe.aparencia,
      personalizacao: {
        cauda: { tipo: 'escorpiao' },
        asas: { tipo: 'jato' },
        dorso: { tipo: 'propulsor' },
        bracoDireito: { modo: 'canhao' },
      },
      pbr: {
        robo: {
          placa: {
            imagens: { baseColor: dataUrl },
          },
        },
      },
    },
  });

  const glb = exportRobotGlb(robot);
  const validation = validateGlb(glb);
  assert.equal(
    validation.valid,
    true,
    `GLB falhou validação: ${validation.issues.map((i) => `${i.code}@${i.path}: ${i.message}`).join(' | ')}`,
  );

  const parsed = parseGlb(glb);
  const animNames = new Set((parsed.json.animations ?? []).map((a) => a.name));
  for (const clip of ['Caminhar', 'Respirar', 'Piscar', 'Combate', 'Disparar', 'AtaqueFerrao', 'Voo']) {
    assert.ok(animNames.has(clip), `clipe "${clip}" deveria estar no GLB`);
  }

  // rig:tronco parents upper-body slots
  const rigTorso = parsed.json.nodes.find((n) => n.name === 'rig:tronco');
  assert.ok(rigTorso && Array.isArray(rigTorso.children) && rigTorso.children.length >= 4, 'rig:tronco articula o tronco superior');
  const childNames = new Set((rigTorso.children ?? []).map((idx) => parsed.json.nodes[idx]?.name));
  assert.ok(childNames.has('encaixe:tronco'));
  assert.ok(childNames.has('encaixe:cabeca'));
  assert.ok(childNames.has('encaixe:bracoDireito'));

  // Custom PBR image embedded
  const rawJson = parsed.json as { images?: readonly { mimeType?: string; bufferView?: number }[] };
  assert.ok((rawJson.images?.length ?? 0) >= 1, 'imagem PBR customizada foi embutida no GLB');
  assert.ok(rawJson.images?.some((img) => img.mimeType === 'image/png' && typeof img.bufferView === 'number'));

  // Rolled combat drop individual .glb export passes strict validator
  const drop = rollCombatDrop(baseRecipe, { bracoDireito: 100 }, 'drop-glb-test');
  const { part } = generatePart(drop.droppedPart, CHASSIS[baseRecipe.chassi]);
  assert.ok(part, 'peça dropada gerada com sucesso');
  const dropGlb = exportPartGlb(part);
  assert.equal(validateGlb(dropGlb).valid, true);
});

test('Weapon capabilities, ParticlePool cone/aura bursts, and Web Audio hover/snap/click SFX', () => {
  // Cone & support weapon detection (dragao flamethrower arm + falcao/suporte accessory)
  const base = familyRecipe('dragao', 'cap-cone');
  const robotCone = buildRobot({
    ...base,
    pecas: {
      ...base.pecas,
      bracoDireito: {
        ...base.pecas.bracoDireito,
        modelo: 'DRG-01-BD',
        familia: 'dragao',
      },
      acessorio: {
        ...base.pecas.acessorio,
        modelo: 'TRG-01-AC',
        familia: 'tartaruga',
      },
    },
  });
  const ctx = resolveRobotAnimationProfile(robotCone);
  assert.equal(ctx.rangedRight, 'cone');
  assert.equal(ctx.hasAnyFirearm, true);

  // ParticlePool burstCone & burstAura produce active particles with valid finite physics
  const pool = new ParticlePool(128);
  pool.burstCone({
    origin: [0, 1, 0],
    direction: [0, 0, 1],
    count: 16,
    halfAngleRad: 0.42,
    speedMin: 1.5,
    speedMax: 3.4,
    primaryRgb: [1, 0.4, 0.1],
    secondaryRgb: [1, 0.9, 0.3],
  });
  pool.burstAura({
    origin: [0, 0.2, 0],
    radius: 0.3,
    count: 14,
    riseSpeed: 1.1,
    expandSpeed: 0.5,
    primaryRgb: [0.22, 0.74, 0.97],
    secondaryRgb: [0.65, 0.95, 0.81],
  });
  assert.equal(pool.activeCount, 30);
  pool.step(0.05);
  assert.ok(pool.activeCount > 0 && pool.activeCount <= 30);

  // Audio engine headless safety & event tracking
  const audio = createSoundEngine();
  audio.playUiClick();
  audio.playUiHover();
  // Second hover immediately within cooldown should be throttled
  const eventsAfterFirstHover = audio.getState().eventCount;
  audio.playUiHover();
  assert.equal(audio.getState().eventCount, eventsAfterFirstHover);
  audio.playPartSnap('cabeca');
  audio.playWeaponFire('cone');
  audio.playWeaponFire('suporte');
  const st = audio.getState();
  assert.ok(st.recentEvents.includes('ui:click'));
  assert.ok(st.recentEvents.includes('ui:hover'));
  assert.ok(st.recentEvents.includes('ui:snap:cabeca'));
  assert.ok(st.recentEvents.includes('fire:cone'));
  assert.ok(st.recentEvents.includes('fire:suporte'));
});

function computeSignedVolume(positions: Float32Array, indices: Uint32Array | Uint16Array): number {
  let vol6 = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3;
    const b = indices[i + 1]! * 3;
    const c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    const crossX = by * cz - bz * cy;
    const crossY = bz * cx - bx * cz;
    const crossZ = bx * cy - by * cx;
    vol6 += ax * crossX + ay * crossY + az * crossZ;
  }
  return vol6 / 6;
}

function buildTestCharacterRig(presetId: string) {
  const preset = ARCHETYPE_PRESETS.find((p) => p.id === presetId);
  assert.ok(preset, `preset ${presetId} existe`);
  const base = familyRecipe(preset.familia, `reg-${presetId}`);
  const robot = buildRobot({
    ...base,
    aparencia: {
      ...base.aparencia,
      cores: preset.paleta,
      personalizacao: preset.personalizacao,
    },
  });
  const ctx = resolveRobotAnimationProfile(robot);
  const root = new THREE.Group();
  const pelvisAnchor = new THREE.Group();
  const torso = createTorsoBones(ctx.bodyPlan);
  const chestAnchor = new THREE.Group();
  const headAnchor = new THREE.Group();
  const helperGroup = new THREE.Group();

  const torsoPart = robot.parts.find((p) => p.slot === 'tronco')!;
  const headPart = robot.parts.find((p) => p.slot === 'cabeca')!;
  const armLPart = robot.parts.find((p) => p.slot === 'bracoEsquerdo')!;
  const armRPart = robot.parts.find((p) => p.slot === 'bracoDireito')!;
  const legLPart = robot.parts.find((p) => p.slot === 'pernaEsquerda')!;
  const legRPart = robot.parts.find((p) => p.slot === 'pernaDireita')!;

  pelvisAnchor.position.set(torsoPart.socket[0], torsoPart.socket[1], torsoPart.socket[2]);
  root.add(pelvisAnchor);
  pelvisAnchor.add(torso.root);

  torso.chest.updateMatrixWorld(true);
  chestAnchor.position.set(0, 0.3, 0);
  torso.chest.add(chestAnchor);

  headAnchor.position.set(
    headPart.socket[0] - torsoPart.socket[0],
    headPart.socket[1] - torsoPart.socket[1] - 0.3,
    headPart.socket[2] - torsoPart.socket[2],
  );
  chestAnchor.add(headAnchor);

  const armL = createArmBones('esquerda', ctx.leftArmMode);
  const armR = createArmBones('direita', ctx.rightArmMode);
  armL.root.position.set(
    armLPart.socket[0] - torsoPart.socket[0],
    armLPart.socket[1] - torsoPart.socket[1] - 0.3,
    armLPart.socket[2] - torsoPart.socket[2],
  );
  armR.root.position.set(
    armRPart.socket[0] - torsoPart.socket[0],
    armRPart.socket[1] - torsoPart.socket[1] - 0.3,
    armRPart.socket[2] - torsoPart.socket[2],
  );
  chestAnchor.add(armL.root);
  chestAnchor.add(armR.root);

  const legBounds = { minY: -0.9, maxY: 0, minZ: -0.2, maxZ: 0.2 };
  const legL = createLegBones('esquerda', ctx.locomotion, legBounds);
  const legR = createLegBones('direita', ctx.locomotion, legBounds);
  legL.root.position.set(
    legLPart.socket[0] - torsoPart.socket[0],
    legLPart.socket[1] - torsoPart.socket[1],
    legLPart.socket[2] - torsoPart.socket[2],
  );
  legR.root.position.set(
    legRPart.socket[0] - torsoPart.socket[0],
    legRPart.socket[1] - torsoPart.socket[1],
    legRPart.socket[2] - torsoPart.socket[2],
  );
  torso.pelvis.add(legL.root);
  torso.pelvis.add(legR.root);

  const wings = ctx.wingType && ctx.wingType !== 'nenhuma' && ctx.wingType !== 'padrao' ? createWingBones() : undefined;
  if (wings) {
    wings.root.position.set(0, 0.14, -0.14);
    chestAnchor.add(wings.root);
  }

  const rig: CharacterRig = {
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
    boneCount: 24,
    fingerBoneCount: 10,
    tailBoneCount: 0,
    pawBoneCount: 0,
    helperGroup,
    context: ctx,
    availableAnimations: buildAvailableAnimations(ctx),
    basePelvisPos: pelvisAnchor.position.clone(),
    baseHeadRelChest: headAnchor.position.clone(),
    muzzleLocalL: new THREE.Vector3(0, -0.2, 0.1),
    muzzleLocalR: new THREE.Vector3(0, -0.2, 0.1),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.25, 0.2),
  };
  return { robot, ctx, rig };
}

test('Regression: pushSculptedBlade ("down" & "back") and Couraceiro left-arm blade have strictly outward normals', () => {
  for (const orientation of ['down', 'back'] as const) {
    const sketch = createSketch(0);
    pushSculptedBlade(sketch, {
      base: [0, 0, 0],
      length: 0.42,
      width: 0.12,
      thickness: 0.036,
      curve: 0.025,
      orientation,
    });
    const mesh = finalizeMesh(sketch.regions.placa);
    const signedVol = computeSignedVolume(mesh.positions, mesh.indices);
    assert.ok(
      signedVol > 1e-5,
      `pushSculptedBlade(${orientation}) deve ter volume positivo (normais para fora), veio ${signedVol}`,
    );
  }

  // Couraceiro full left arm (CRC-01-BE, Cutelo Couraça) builds cleanly with valid finite unit normals
  const couraceiro = buildRobot(familyRecipe('couraceiro', 'blade-check'));
  const leftArm = couraceiro.parts.find((p) => p.slot === 'bracoEsquerdo');
  assert.ok(leftArm, 'braço esquerdo do couraceiro presente');
  const regionMeshes = Object.values(leftArm.part.regions).filter((m): m is NonNullable<typeof m> => Boolean(m));
  assert.ok(regionMeshes.length > 0);
  for (const sm of regionMeshes) {
    for (let i = 0; i < sm.normals.length; i += 3) {
      const len = Math.hypot(sm.normals[i]!, sm.normals[i + 1]!, sm.normals[i + 2]!);
      assert.ok(len > 0.9 && len < 1.1, `normal degenerada em ${leftArm.part.recipe.modelo}: len=${len}`);
    }
  }
});

test('Regression: Serafim Alado wings always sweep backward behind head and reverse-avian knees bend backward', () => {
  const { ctx, rig } = buildTestCharacterRig('serafim_alado');
  const anims: AnimationId[] = ['parado', 'caminhar', 'correr', 'combate', 'voo'];
  for (const anim of anims) {
    const colState = createSelfCollisionState();
    for (let step = 0; step < 8; step += 1) {
      const t = step * 0.27;
      const pose = evaluateAnimationPose(anim, t, ctx);
      applyPoseToRig(rig, pose);
      resolveRigSelfCollisions(rig, colState, 1 / 60);
      rig.root.updateMatrixWorld(true);

      assert.ok(
        rig.wings!.wingL.rotation.y >= -0.06,
        `serafim_alado (${anim}@${t.toFixed(2)}): wingL.y=${rig.wings!.wingL.rotation.y.toFixed(3)} não pode dobrar para frente`,
      );
      assert.ok(
        rig.wings!.wingR.rotation.y <= 0.06,
        `serafim_alado (${anim}@${t.toFixed(2)}): wingR.y=${rig.wings!.wingR.rotation.y.toFixed(3)} não pode dobrar para frente`,
      );

      // Wing tips stay behind the chest-forward plane (even when diving forward in correr!)
      const headPos = new THREE.Vector3();
      rig.headAnchor.getWorldPosition(headPos);
      const chestForward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(rig.chestAnchor.getWorldQuaternion(new THREE.Quaternion()))
        .normalize();
      const wingLTip = new THREE.Vector3(0.6, 0, 0).applyMatrix4(rig.wings!.wingL.matrixWorld);
      const wingRTip = new THREE.Vector3(-0.6, 0, 0).applyMatrix4(rig.wings!.wingR.matrixWorld);
      const wingLAlongFwd = wingLTip.clone().sub(headPos).dot(chestForward);
      const wingRAlongFwd = wingRTip.clone().sub(headPos).dot(chestForward);
      assert.ok(
        wingLAlongFwd < 0,
        `serafim_alado (${anim}@${t.toFixed(2)}): ponta da asa esquerda (${wingLAlongFwd.toFixed(3)}) cruzou à frente do tronco`,
      );
      assert.ok(
        wingRAlongFwd < 0,
        `serafim_alado (${anim}@${t.toFixed(2)}): ponta da asa direita (${wingRAlongFwd.toFixed(3)}) cruzou à frente do tronco`,
      );

      // Reverse avian knees (shin bone) stay bent backward (shin.rotation.x < 0)
      assert.ok(
        rig.legL!.shin.rotation.x < 0 && rig.legR!.shin.rotation.x < 0,
        `serafim_alado (${anim}@${t.toFixed(2)}): joelhos ave_reversa devem dobrar para trás (< 0), veio L=${rig.legL!.shin.rotation.x.toFixed(3)}, R=${rig.legR!.shin.rotation.x.toFixed(3)}`,
      );
    }
  }
});

test('Regression: Lobo Quadrúpede front legs flex anatomically and front paws sit flat on ground with zero sideways twist', () => {
  const pawProfile = weaponCollisionProfile('pata');
  assert.ok(pawProfile.reach <= 0.09, `alcance de colisão da pata (${pawProfile.reach}) não pode perfurar o chão`);

  const { ctx, rig } = buildTestCharacterRig('lobo_quadrupede');
  const anims: AnimationId[] = ['parado', 'caminhar', 'correr', 'pular', 'combate', 'disparar'];
  for (const anim of anims) {
    const colState = createSelfCollisionState();
    for (let step = 0; step < 10; step += 1) {
      const t = step * 0.22;
      const pose = evaluateAnimationPose(anim, t, ctx);
      applyPoseToRig(rig, pose);
      const report = resolveRigSelfCollisions(rig, colState, 1 / 60);
      rig.root.updateMatrixWorld(true);

      assert.ok(
        rig.armL!.forearm.rotation.x <= 0.04,
        `lobo_quadrupede (${anim}@${t.toFixed(2)}): cotovelo esquerdo hiper-estendido para trás (${rig.armL!.forearm.rotation.x.toFixed(3)})`,
      );
      assert.ok(
        rig.armR!.forearm.rotation.x <= 0.04,
        `lobo_quadrupede (${anim}@${t.toFixed(2)}): cotovelo direito hiper-estendido para trás (${rig.armR!.forearm.rotation.x.toFixed(3)})`,
      );

      // Front paw toe bone (`index`) must NEVER roll sideways on Z (prevents the 25-30 deg twisted paw bug!)
      assert.equal(
        rig.armL!.index.rotation.z,
        0,
        `lobo_quadrupede (${anim}@${t.toFixed(2)}): dedos da pata esquerda revirados em Z (${rig.armL!.index.rotation.z.toFixed(3)})`,
      );
      assert.equal(
        rig.armR!.index.rotation.z,
        0,
        `lobo_quadrupede (${anim}@${t.toFixed(2)}): dedos da pata direita revirados em Z (${rig.armR!.index.rotation.z.toFixed(3)})`,
      );

      if (anim === 'parado') {
        assert.equal(rig.armL!.index.rotation.x, 0, 'pata esquerda parada deve ficar 100% plana');
        assert.equal(rig.armR!.index.rotation.x, 0, 'pata direita parada deve ficar 100% plana');
        // Check world up vector of paw hand bone is nearly vertical (flat on floor, within ~6°)
        const upL = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.armL!.hand.getWorldQuaternion(new THREE.Quaternion()));
        const upR = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.armR!.hand.getWorldQuaternion(new THREE.Quaternion()));
        assert.ok(upL.y > 0.99, `pata esquerda parada inclinada (up.y=${upL.y.toFixed(3)})`);
        assert.ok(upR.y > 0.99, `pata direita parada inclinada (up.y=${upR.y.toFixed(3)})`);
        assert.ok(
          report.totalDeflectionDeg < 18,
          `lobo_quadrupede parado deve ficar estável sem deflexão selvagem, veio ${report.totalDeflectionDeg.toFixed(1)}°`,
        );
      }
    }
  }
});

test('Regression: Lobo Quadrúpede dorsal cannons sit elevated above the head and pitch upward', () => {
  const { robot } = buildTestCharacterRig('lobo_quadrupede');
  const headPlaced = robot.parts.find((p) => p.slot === 'cabeca');
  const backPod = robot.attachments.find((a) => a.id === 'backPod');
  assert.ok(headPlaced, 'cabeça do lobo quadrúpede presente');
  assert.ok(backPod, 'canhão dorsal (backPod) do lobo quadrúpede presente');

  // Calcula topo e centro Y da cabeça em coordenadas de mundo
  let headMinY = Infinity;
  let headMaxY = -Infinity;
  for (const mesh of Object.values(headPlaced.part.regions)) {
    if (!mesh) continue;
    for (let i = 1; i < mesh.positions.length; i += 3) {
      const wy = headPlaced.socket[1] + mesh.positions[i]! * headPlaced.scale[1];
      if (wy < headMinY) headMinY = wy;
      if (wy > headMaxY) headMaxY = wy;
    }
  }
  const headMidY = (headMinY + headMaxY) * 0.5;

  // Calcula altura da boca emissiva (extremidade frontal) vs culatra do canhão dorsal
  const emissive = backPod.regions.emissivo;
  assert.ok(emissive && emissive.positions.length > 0, 'bocas emissivas do canhão dorsal presentes');
  let muzzleSumY = 0;
  let muzzleMaxY = -Infinity;
  let muzzleCount = 0;
  for (let i = 1; i < emissive.positions.length; i += 3) {
    const wy = backPod.position[1] + emissive.positions[i]! * backPod.scale[1];
    muzzleSumY += wy;
    if (wy > muzzleMaxY) muzzleMaxY = wy;
    muzzleCount += 1;
  }
  const muzzleAvgY = muzzleSumY / muzzleCount;

  // Culatra (acento) atrás do pivô (z < 0.05) vs boca frontal (emissivo): cano deve subir em +Z!
  const accent = backPod.regions.acento;
  assert.ok(accent && accent.positions.length > 0, 'culatra do canhão dorsal presente');
  let breechSumY = 0;
  let breechCount = 0;
  for (let i = 0; i < accent.positions.length; i += 3) {
    const lz = accent.positions[i + 2]!;
    if (lz < 0.05) {
      breechSumY += backPod.position[1] + accent.positions[i + 1]! * backPod.scale[1];
      breechCount += 1;
    }
  }
  const breechAvgY = breechSumY / breechCount;

  assert.ok(
    muzzleAvgY > breechAvgY + 0.08,
    `canos dorsais devem apontar para cima (muzzleY=${muzzleAvgY.toFixed(3)} vs breechY=${breechAvgY.toFixed(3)})`,
  );
  assert.ok(
    muzzleAvgY > headMidY + 0.16 && muzzleMaxY > headMaxY,
    `bocas do canhão dorsal (${muzzleAvgY.toFixed(3)}, max=${muzzleMaxY.toFixed(3)}) devem passar acima da cabeça (mid=${headMidY.toFixed(3)}, max=${headMaxY.toFixed(3)})`,
  );
});

test('X-Ray / Wireframe shader (raiox): registered in RENDER_STYLES with transparent shell, skinning, internal frame, and wireframe overlays', () => {
  const meta = renderStyleMeta('raiox');
  assert.equal(meta.id, 'raiox');
  assert.equal(meta.defaultOutline, false);
  assert.ok(RENDER_STYLES.some((s) => s.id === 'raiox'), 'raiox listado em RENDER_STYLES');

  const timeUniform = { value: 0 };
  const outerShell = createXrayMaterial('#3A4B63', 'placa', timeUniform, false);
  const internalFrame = createXrayMaterial('#1D232E', 'junta', timeUniform, true);
  const internalJoint = createXrayMaterial('#1D232E', 'junta', timeUniform, false);
  const core = createXrayMaterial('#38F9D7', 'emissivo', timeUniform, false);

  assert.equal(outerShell.transparent, true);
  assert.equal(outerShell.depthWrite, false, 'casco externo X-Ray não deve bloquear profundidade dos componentes internos');
  assert.equal(internalFrame.transparent, true);
  assert.equal(internalFrame.depthWrite, true, 'endoesqueleto interno Tinpet deve aparecer nítido no depth buffer');
  assert.equal(internalJoint.depthWrite, true);
  assert.equal(core.depthWrite, true);
  assert.ok(
    outerShell.vertexShader.includes('#include <skinning_vertex>'),
    'shader X-Ray deve suportar skinning de SkinnedMesh para animações',
  );
  assert.ok(
    (internalFrame.uniforms.uBaseAlpha!.value as number) > (outerShell.uniforms.uBaseAlpha!.value as number) * 5,
    'endoesqueleto interno deve ter opacidade muito maior que o casco externo',
  );

  const materials = new PbrMaterials(1);
  const shellMat = materials.get('placa', '#3A4B63', 'fosco', 'raiox');
  const frameMat = materials.getInternalXray('#1D232E');
  const wireOuter = materials.getXrayWireframe('placa', false);
  const wireInternal = materials.getXrayWireframe('junta', true);

  assert.equal(shellMat.transparent, true);
  assert.equal(frameMat.transparent, true);
  assert.equal(wireOuter.wireframe, true);
  assert.equal(wireOuter.transparent, true);
  assert.equal(wireOuter.depthWrite, false);
  assert.equal(wireInternal.wireframe, true);
  assert.ok(wireInternal.opacity > wireOuter.opacity, 'wireframe interno deve ser mais destacado que o externo');
  materials.dispose();
});


