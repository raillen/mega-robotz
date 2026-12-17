import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { CHASSIS } from '../src/model/chassis.ts';
import { buildFrame } from '../src/generators/robot.ts';
import { createStudio } from '../src/studio/studio.ts';
import {
  applyPoseToRig,
  buildAvailableAnimations,
  centipedeSegmentZ,
  computeArmSkinWeights,
  computeLegSkinWeights,
  computePositionsBounds,
  createArmBones,
  createLegBones,
  createTailBones,
  createTorsoBones,
  createWingBones,
  evaluateAnimationPose,
  syncRigSocketHierarchies,
  type ArmRigBones,
  type CharacterRig,
  type LegRigBones,
  type RigSocketSyncMetadata,
} from '../src/viewer/rig.ts';
import {
  createIkRuntimeState,
  evaluateAndApplyAnimation,
} from '../src/viewer/ik-engine.ts';
import { resolveRobotAnimationProfile, type RigContext } from '../src/viewer/rig-capabilities.ts';
import { createSelfCollisionState, resolveRigSelfCollisions } from '../src/viewer/self-collision.ts';

function buildRealisticRigFromRobot(
  presetId: string,
  opts?: { readonly torsoScale?: [number, number, number]; readonly legScale?: [number, number, number] },
): { rig: CharacterRig; ctx: RigContext } {
  const studio = createStudio(`continuity-${presetId}`);
  studio.dispatch({ type: 'personalizacao.preset', id: presetId });
  const robot = studio.robot();
  const ctx = resolveRobotAnimationProfile(robot);
  const custom = robot.appearance.personalizacao;
  const segCount = custom.tronco.segmentosColuna ?? 5;
  const torsoSlot = robot.parts.find((p) => p.slot === 'tronco')!;
  const legLSlot = robot.parts.find((p) => p.slot === 'pernaEsquerda');
  const legRSlot = robot.parts.find((p) => p.slot === 'pernaDireita');
  const armLSlot = robot.parts.find((p) => p.slot === 'bracoEsquerdo');
  const armRSlot = robot.parts.find((p) => p.slot === 'bracoDireito');
  const headSlot = robot.parts.find((p) => p.slot === 'cabeca');
  const wingAtt = robot.attachments.find((a) => a.id === 'wings');
  const tailAtt = robot.attachments.find((a) => a.id === 'tail');
  const backPodAtt = robot.attachments.find((a) => a.id === 'backPod');

  const root = new THREE.Group();
  const pelvisPos = torsoSlot.socket;
  const pelvisAnchor = new THREE.Group();
  pelvisAnchor.position.set(pelvisPos[0], pelvisPos[1], pelvisPos[2]);
  root.add(pelvisAnchor);

  const tScale = opts?.torsoScale ?? torsoSlot.scale;
  const torsoHolder = new THREE.Group();
  torsoHolder.scale.set(tScale[0], tScale[1], tScale[2]);
  const torso = createTorsoBones(ctx.bodyPlan, segCount);
  torsoHolder.add(torso.root);
  pelvisAnchor.add(torsoHolder);

  const chestRelY = 0.24 * tScale[1];
  const chestRelZ = (ctx.bodyPlan === 'quadrupede' || ctx.bodyPlan === 'aranha' ? 0.14 : 0) * tScale[2];
  const chestAnchor = new THREE.Group();
  chestAnchor.position.set(0, chestRelY, chestRelZ);
  pelvisAnchor.add(chestAnchor);

  const headAnchor = new THREE.Group();
  const headRel = headSlot
    ? [
        headSlot.socket[0] - pelvisPos[0],
        headSlot.socket[1] - (pelvisPos[1] + chestRelY),
        headSlot.socket[2] - (pelvisPos[2] + chestRelZ),
      ]
    : [0, 0.28, 0];
  headAnchor.position.set(headRel[0]!, headRel[1]!, headRel[2]!);
  chestAnchor.add(headAnchor);

  const dorsalSrc = backPodAtt?.position ?? wingAtt?.position ?? [pelvisPos[0], pelvisPos[1] + chestRelY + 0.08, pelvisPos[2] - 0.12];
  const dorsalRelPelvis = new THREE.Vector3(
    dorsalSrc[0] - pelvisPos[0],
    dorsalSrc[1] - pelvisPos[1],
    dorsalSrc[2] - pelvisPos[2],
  );
  const dorsalAnchor = new THREE.Group();
  dorsalAnchor.position.copy(dorsalRelPelvis);
  pelvisAnchor.add(dorsalAnchor);

  const tailSrc = tailAtt?.position ?? [pelvisPos[0], pelvisPos[1] - 0.04, pelvisPos[2] - 0.16];
  const caudalRelPelvis = new THREE.Vector3(
    tailSrc[0] - pelvisPos[0],
    tailSrc[1] - pelvisPos[1],
    tailSrc[2] - pelvisPos[2],
  );
  const caudalAnchor = new THREE.Group();
  caudalAnchor.position.copy(caudalRelPelvis);
  pelvisAnchor.add(caudalAnchor);

  const addLimbHolder = (parent: THREE.Group, pos: readonly [number, number, number], scale: readonly [number, number, number]) => {
    const holder = new THREE.Group();
    holder.position.set(pos[0], pos[1], pos[2]);
    holder.scale.set(scale[0], scale[1], scale[2]);
    parent.add(holder);
    return holder;
  };

  let legL: LegRigBones | undefined;
  let legR: LegRigBones | undefined;
  let legHolderL: THREE.Group | undefined;
  let legHolderR: THREE.Group | undefined;
  const legBoundsL = computePositionsBounds(new Float32Array([0, 0, 0, 0, -0.84, 0]), 1);
  const legBoundsR = computePositionsBounds(new Float32Array([0, 0, 0, 0, -0.84, 0]), -1);
  if (legLSlot) {
    legL = createLegBones('esquerda', custom.pernas.locomocao, legBoundsL, segCount);
    const lPos: [number, number, number] = [
      legLSlot.socket[0] - pelvisPos[0],
      legLSlot.socket[1] - pelvisPos[1],
      legLSlot.socket[2] - pelvisPos[2],
    ];
    legHolderL = addLimbHolder(pelvisAnchor, lPos, opts?.legScale ?? legLSlot.scale);
    legHolderL.add(legL.root);
  }
  if (legRSlot) {
    legR = createLegBones('direita', custom.pernas.locomocao, legBoundsR, segCount);
    const rPos: [number, number, number] = [
      legRSlot.socket[0] - pelvisPos[0],
      legRSlot.socket[1] - pelvisPos[1],
      legRSlot.socket[2] - pelvisPos[2],
    ];
    legHolderR = addLimbHolder(pelvisAnchor, rPos, opts?.legScale ?? legRSlot.scale);
    legHolderR.add(legR.root);
  }

  let armL: ArmRigBones | undefined;
  let armR: ArmRigBones | undefined;
  if (armLSlot) {
    armL = createArmBones('esquerda', custom.bracoEsquerdo.modo);
    const aLHolder = addLimbHolder(
      chestAnchor,
      [
        armLSlot.socket[0] - pelvisPos[0],
        armLSlot.socket[1] - (pelvisPos[1] + chestRelY),
        armLSlot.socket[2] - (pelvisPos[2] + chestRelZ),
      ],
      armLSlot.scale,
    );
    aLHolder.add(armL.root);
  }
  if (armRSlot) {
    armR = createArmBones('direita', custom.bracoDireito.modo);
    const aRHolder = addLimbHolder(
      chestAnchor,
      [
        armRSlot.socket[0] - pelvisPos[0],
        armRSlot.socket[1] - (pelvisPos[1] + chestRelY),
        armRSlot.socket[2] - (pelvisPos[2] + chestRelZ),
      ],
      armRSlot.scale,
    );
    aRHolder.add(armR.root);
  }

  const wings = wingAtt ? createWingBones() : undefined;
  if (wings) {
    const wHolder = new THREE.Group();
    wHolder.position.set(
      wingAtt!.position[0] - (pelvisPos[0] + dorsalRelPelvis.x),
      wingAtt!.position[1] - (pelvisPos[1] + dorsalRelPelvis.y),
      wingAtt!.position[2] - (pelvisPos[2] + dorsalRelPelvis.z),
    );
    wHolder.add(wings.root);
    dorsalAnchor.add(wHolder);
  }

  const tail = tailAtt
    ? createTailBones(0.65 * custom.cauda.comprimento, [0, 0, -1])
    : undefined;
  if (tail) {
    caudalAnchor.add(tail.root);
  }

  root.updateMatrixWorld(true);
  const restPelvisInv = new THREE.Matrix4().copy(pelvisAnchor.matrixWorld).invert();
  const invOf = (obj: THREE.Object3D): THREE.Matrix4 =>
    new THREE.Matrix4().copy(restPelvisInv).multiply(obj.matrixWorld).invert();
  const extractLegRoots = (bones: typeof legL): readonly THREE.Vector3[] | undefined => {
    if (!bones?.multiLegs) return undefined;
    return bones.multiLegs.map((lb) => {
      const w = new THREE.Vector3();
      lb.getWorldPosition(w);
      return pelvisAnchor.worldToLocal(w);
    });
  };

  const socketSync: RigSocketSyncMetadata = {
    restChestInv: invOf(torso.chest),
    restDorsalInv: invOf(torso.dorsalSocket),
    restCaudalInv: invOf(torso.caudalSocket),
    torsoScale: [tScale[0], tScale[1], tScale[2]],
    ...(torso.segments ? { restSegmentsInv: torso.segments.map((s) => invOf(s)) } : {}),
    ...(legHolderL ? { legHolderL, restLegRootPelvisL: extractLegRoots(legL) } : {}),
    ...(legHolderR ? { legHolderR, restLegRootPelvisR: extractLegRoots(legR) } : {}),
  };

  const rig: CharacterRig = {
    root,
    pelvisAnchor,
    chestAnchor,
    dorsalAnchor,
    caudalAnchor,
    headAnchor,
    torso,
    ...(armL ? { armL } : {}),
    ...(armR ? { armR } : {}),
    ...(legL ? { legL } : {}),
    ...(legR ? { legR } : {}),
    ...(wings ? { wings } : {}),
    ...(tail ? { tail } : {}),
    boneCount: 28,
    fingerBoneCount: 0,
    tailBoneCount: tail ? 5 : 0,
    pawBoneCount: 0,
    helperGroup: new THREE.Group(),
    context: ctx,
    availableAnimations: buildAvailableAnimations(ctx),
    basePelvisPos: new THREE.Vector3(pelvisPos[0], pelvisPos[1], pelvisPos[2]),
    baseChestPos: new THREE.Vector3(0, chestRelY, chestRelZ),
    baseDorsalPos: dorsalRelPelvis.clone(),
    baseCaudalPos: caudalRelPelvis.clone(),
    baseHeadRelChest: new THREE.Vector3(headRel[0], headRel[1], headRel[2]),
    muzzleLocalL: new THREE.Vector3(0, -0.35, 0.2),
    muzzleLocalR: new THREE.Vector3(0, -0.35, 0.2),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.2, 0.2),
    socketSync,
  };

  return { rig, ctx };
}

test('computeLegSkinWeights("aranha") prende integralmente cada coxa/perna ao respectivo osso (zero cisalhamento de quadril)', () => {
  const spiderZ: readonly number[] = [0.14, 0.06, -0.02, -0.1];
  const spreadX: readonly number[] = [0.42, 0.56, 0.56, 0.44];
  const spreadZ: readonly number[] = [0.48, 0.18, -0.16, -0.46];

  for (const sideSign of [1, -1] as const) {
    const verts: number[] = [];
    const expectedBones: number[] = [];

    // Barra interna dentro do tórax (outwardX = -0.03) -> osso raiz 0
    verts.push(sideSign * -0.03, -0.01, 0.02);
    expectedBones.push(0);

    // Pontos na esfera p0, fêmur, joelho e ponta de cada uma das 4 patas -> 100% no osso (1 + leg)
    for (let leg = 0; leg < 4; leg += 1) {
      const zHip = spiderZ[leg]!;
      // Ponto na borda interna da coxa (p0 = 0.02)
      verts.push(sideSign * 0.02, -0.01, zHip);
      expectedBones.push(1 + leg);
      // Lado de dentro de p0 ainda dentro do quadril (0.005)
      verts.push(sideSign * 0.005, -0.01, zHip);
      expectedBones.push(1 + leg);
      // Joelho alto
      verts.push(sideSign * spreadX[leg]! * 0.62, 0.28, zHip + spreadZ[leg]! * 0.52);
      expectedBones.push(1 + leg);
      // Tarso no chão
      verts.push(sideSign * spreadX[leg]!, -0.56, zHip + spreadZ[leg]!);
      expectedBones.push(1 + leg);
    }

    const pos = new Float32Array(verts);
    const bounds = computePositionsBounds(pos, sideSign);
    const res = computeLegSkinWeights(pos, 'aranha', bounds, 5, sideSign);

    for (let v = 0; v < expectedBones.length; v += 1) {
      const b0 = res.skinIndices[v * 4]!;
      const w0 = res.skinWeights[v * 4]!;
      assert.equal(
        b0,
        expectedBones[v],
        `lado=${sideSign} vértice ${v}: esperado osso ${expectedBones[v]}, obtido ${b0} (w0=${w0})`,
      );
      assert.ok(w0 > 0.999, `vértice ${v} deve ter ligação rígida 1.0 (w0=${w0})`);
    }
  }
});

test('computeArmSkinWeights("pata") vincula 100% dos dedos e punho da pata dianteira aos ossos distais sem puxar ombro', () => {
  const verts = new Float32Array([
    0, -0.1, 0,    // upper arm -> osso 0
    0, -0.45, 0,   // forearm -> osso 1
    0, -0.66, 0,   // hand/carpo -> osso 2
    0, -0.71, 0.1, // toes/dedos -> osso 4 (index)
  ]);
  const res = computeArmSkinWeights(verts, 'pata');
  const boneWeight = (v: number, bone: number): number => {
    let sum = 0;
    for (let k = 0; k < 4; k += 1) {
      if (res.skinIndices[v * 4 + k] === bone) sum += res.skinWeights[v * 4 + k]!;
    }
    return sum;
  };
  assert.ok(boneWeight(0, 0) > 0.99);
  assert.ok(boneWeight(1, 1) > 0.99);
  assert.ok(boneWeight(2, 2) > 0.95);
  assert.ok(boneWeight(3, 4) > 0.95);
});

test('syncRigSocketHierarchies preserva ortonormalidade sem cisalhamento sob torsoScale não-uniforme e mantém acoplamento centopeia', () => {
  // 1. Escala fortemente não-uniforme (tronco largo e achatado) em robô alado com cauda
  const { rig: dragRig } = buildRealisticRigFromRobot('dragao_alado', { torsoScale: [1.35, 0.82, 1.45] });
  dragRig.pelvisAnchor.rotation.set(0.25, -0.3, 0.15);
  dragRig.torso.spine.rotation.set(0.32, 0.2, -0.18);
  dragRig.torso.chest.rotation.set(0.24, -0.15, 0.22);
  syncRigSocketHierarchies(dragRig);

  for (const anchor of [dragRig.chestAnchor, dragRig.dorsalAnchor!, dragRig.caudalAnchor!]) {
    const { x, y, z } = anchor.position;
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    // Sem cisalhamento: scale local permanece unitário
    assert.ok(Math.abs(anchor.scale.x - 1) < 1e-6 && Math.abs(anchor.scale.y - 1) < 1e-6);
    const ql = Math.hypot(anchor.quaternion.x, anchor.quaternion.y, anchor.quaternion.z, anchor.quaternion.w);
    assert.ok(Math.abs(ql - 1) < 1e-4, `Quaternion da âncora deve ser unitário (${ql})`);
  }

  // 2. Centopeia com torsoScale e legScale diferentes: patas permanecem presas às juntas dos segmentos mesmo em onda S + rearUp!
  const { rig: centRig, ctx: centCtx } = buildRealisticRigFromRobot('centopeia_blindada', {
    torsoScale: [1.28, 0.9, 1.18],
    legScale: [0.82, 1.15, 0.92],
  });
  const segCount = centRig.torso.segments!.length;
  const pose = evaluateAnimationPose('ataque_cauda', 0.45, centCtx);
  // Mede o offset local inicial entre segmento i e pata esquerda i no repouso
  centRig.root.updateMatrixWorld(true);
  const segPosRest = new THREE.Vector3();
  const legPosRest = new THREE.Vector3();
  const restOffsets: THREE.Vector3[] = [];
  for (let i = 0; i < segCount; i += 1) {
    centRig.torso.segments![i]!.getWorldPosition(segPosRest);
    centRig.legL!.multiLegs![i]!.getWorldPosition(legPosRest);
    restOffsets.push(legPosRest.clone().sub(segPosRest));
  }

  applyPoseToRig(centRig, pose);
  centRig.root.updateMatrixWorld(true);
  for (let i = 0; i < segCount; i += 1) {
    const segNow = new THREE.Vector3();
    const legNow = new THREE.Vector3();
    centRig.torso.segments![i]!.getWorldPosition(segNow);
    centRig.legL!.multiLegs![i]!.getWorldPosition(legNow);
    const restDist = restOffsets[i]!.length();
    const liveDist = legNow.distanceTo(segNow);
    assert.ok(
      Math.abs(liveDist - restDist) < 0.08,
      `Centopeia seg ${i}: distância segmento->pata desviou demais (rest=${restDist.toFixed(3)}, live=${liveDist.toFixed(3)})`,
    );
  }
  assert.ok(Math.abs(centipedeSegmentZ(0, segCount)) > 0);
});

test('createTailBones preserva baseRootPos elevada (escorpião) em todas as animações FK/IK', () => {
  const anchors: readonly [ [number, number, number], [number, number, number], [number, number, number], [number, number, number], [number, number, number] ] = [
    [0, 0.28, -0.18],
    [0, 0.65, -0.22],
    [0, 0.96, -0.04],
    [0, 1.12, 0.24],
    [0, 0.98, 0.44],
  ];
  const tail = createTailBones(1.1, [0, 0.3, 1], anchors);
  assert.ok(tail.baseRootPos, 'createTailBones deve registrar baseRootPos');
  assert.ok(Math.abs(tail.baseRootPos[1] - 0.28) < 1e-6);

  const { rig, ctx } = buildRealisticRigFromRobot('escorpiao_blindado');
  const rigWithCustomTail: CharacterRig = { ...rig, tail };
  const pose = evaluateAnimationPose('ataque_cauda', 0.4, ctx);
  applyPoseToRig(rigWithCustomTail, pose);
  assert.ok(
    Math.abs(tail.chain[0]!.position.y - 0.28) < 1e-5,
    `Raiz da cauda deve permanecer em y=0.28 (obtido ${tail.chain[0]!.position.y})`,
  );
});

test('IK realista com legHolder/armHolder: Lobo Quadrúpede e presets diversos mantêm baixo erro e zero NaN em FK e IK', () => {
  const targets: readonly { id: string; anims: readonly ('parado' | 'caminhar' | 'correr' | 'voo' | 'ataque_cauda')[] }[] = [
    { id: 'lobo_quadrupede', anims: ['parado', 'caminhar', 'correr'] },
    { id: 'galinha_guerra', anims: ['parado', 'caminhar', 'correr'] },
    { id: 'aranha_cacadora', anims: ['parado', 'caminhar', 'correr'] },
    { id: 'escorpiao_blindado', anims: ['parado', 'correr', 'ataque_cauda'] },
    { id: 'centauro_aco', anims: ['parado', 'caminhar', 'correr'] },
    { id: 'dragao_alado', anims: ['parado', 'voo'] },
    { id: 'kraken_abissal', anims: ['parado', 'correr'] },
    { id: 'centopeia_blindada', anims: ['parado', 'correr'] },
  ];

  for (const target of targets) {
    const { rig } = buildRealisticRigFromRobot(target.id);
    const ikState = createIkRuntimeState();
    for (const motor of ['fk', 'ik'] as const) {
      for (const anim of target.anims) {
        for (let step = 0; step < 30; step += 1) {
          evaluateAndApplyAnimation(motor, anim, 0.1 + step * (1 / 30), 1 / 30, rig, ikState);
        }
        const lastTel = ikState.lastTelemetry;
        assert.ok(lastTel, `${target.id} ${motor}/${anim} deve preencher lastTelemetry`);
        rig.root.updateMatrixWorld(true);
        const chestW = new THREE.Vector3();
        rig.chestAnchor.getWorldPosition(chestW);
        assert.ok(
          Number.isFinite(chestW.x) && Number.isFinite(chestW.y) && Number.isFinite(chestW.z),
          `${target.id} ${motor}/${anim}: chestAnchor inválido`,
        );

        if (motor === 'ik' && target.id === 'lobo_quadrupede') {
          assert.ok(
            lastTel.solverErrorMm < 35,
            `Lobo Quadrúpede em IK ${anim} deve ter erro baixo (<35mm, obtido ${lastTel.solverErrorMm.toFixed(1)}mm)`,
          );
        }
      }
    }
  }
});

test('autocolisão em pose parada (parado) não expulsa membros em repouso nos presets principais', () => {
  const restPresets = [
    'macaco_mecanico',
    'centauro_aco',
    'aranha_cacadora',
    'escorpiao_blindado',
    'kraken_abissal',
    'lobo_quadrupede',
  ];
  for (const id of restPresets) {
    const { rig, ctx } = buildRealisticRigFromRobot(id);
    const pose = evaluateAnimationPose('parado', 0.25, ctx);
    applyPoseToRig(rig, pose);
    const colState = createSelfCollisionState();
    const report = resolveRigSelfCollisions(rig, colState, 1 / 30);
    assert.ok(
      Number.isFinite(report.activeAvoidances) && Number.isFinite(report.totalDeflectionDeg),
      `${id}: relatório de autocolisão válido`,
    );
    assert.ok(
      report.totalDeflectionDeg < 15,
      `${id} em parado não deve sofrer empurrão agressivo de autocolisão (totalDeflectionDeg=${report.totalDeflectionDeg.toFixed(2)}°, pairs=${report.collidingPairs.join(', ')})`,
    );
  }
});

test('buildFrame integra adapterStruts nos planos aranha, quadrupede, centauro, ave e centopeia', () => {
  const chassis = CHASSIS.larga;
  const dummyStruts = [
    { kind: 'neck' as const, from: [0, 0.2, 0] as [number, number, number], to: [0, 0.4, 0.1] as [number, number, number], radius: 0.024 },
    { kind: 'shoulder' as const, from: [0.22, 0.18, 0] as [number, number, number], to: [0.36, 0.2, 0.08] as [number, number, number], radius: 0.022 },
    { kind: 'hip' as const, from: [0.16, -0.05, 0] as [number, number, number], to: [0.28, -0.06, -0.1] as [number, number, number], radius: 0.024 },
  ];

  for (const plan of ['aranha', 'quadrupede', 'centauro', 'ave', 'centopeia'] as const) {
    const withoutStruts = buildFrame(chassis, chassis.sockets, 0, plan, true, []);
    const withStruts = buildFrame(chassis, chassis.sockets, 0, plan, true, dummyStruts);
    assert.ok(
      withStruts.positions.length > withoutStruts.positions.length,
      `buildFrame(${plan}) deve incluir geometria de adapterStruts quando presentes`,
    );
  }
});
