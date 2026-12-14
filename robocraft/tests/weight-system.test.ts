import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { armorBulkFactor, DEFAULT_APPEARANCE, partScale } from '../src/model/appearance.ts';
import { ARCHETYPE_PRESETS, ARMOR_TIERS, resolveCustomization } from '../src/model/customization.ts';
import {
  LOCOMOTION_ARCHETYPES,
  LOCOMOTION_ARCHETYPE_SPECS,
  classifyLocomotionArchetype,
  classifyWeightClass,
  computeRobotWeightProfile,
} from '../src/model/weight-system.ts';
import { resolveRobotAnimationProfile } from '../src/viewer/rig-capabilities.ts';
import { evaluateAnimationPose } from '../src/viewer/rig.ts';

test('classifica corretamente todos os 7 estilos locomotores (Medabots) e suas vulnerabilidades', () => {
  const cases = [
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'bipede' } }), expected: 'bipede', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'aranha' }, pernas: { locomocao: 'aranha' } }), expected: 'multipodal', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'rodas' } }), expected: 'rodas', vuln: ['terreno_acidentado'] },
    { custom: resolveCustomization({ tronco: { plano: 'tanque' }, pernas: { locomocao: 'esteira' } }), expected: 'tanque', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'hover' }, pernas: { locomocao: 'anel_orbital' } }), expected: 'flutuante', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'foguete' }, asas: { tipo: 'jato' } }), expected: 'voador', vuln: ['antiaereo'] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'hidrojato' } }), expected: 'aquatico', vuln: ['antimar'] },
  ] as const;

  const seen = new Set<string>();
  for (const item of cases) {
    const cls = classifyLocomotionArchetype(item.custom);
    assert.equal(cls, item.expected, `Esperado ${item.expected}, obtido ${cls}`);
    assert.deepEqual(LOCOMOTION_ARCHETYPE_SPECS[cls].vulnerabilidades, item.vuln);
    seen.add(cls);
  }
  assert.equal(seen.size, LOCOMOTION_ARCHETYPES.length);
});

test('blindagem do chassi (leve -> padrao -> reforcada -> pesada) escala peso, atributos e volume 3D monotonicamente', () => {
  const profiles = ARMOR_TIERS.map((tier) => {
    const custom = resolveCustomization({
      tronco: { plano: 'humanoide', blindagem: tier },
      pernas: { locomocao: 'bipede' },
    });
    return {
      tier,
      bulk: armorBulkFactor(tier),
      torsoScale: partScale('tronco', DEFAULT_APPEARANCE.proporcoes, custom),
      weight: computeRobotWeightProfile({ custom, chassi: 'larga', acabamento: 'acetinado' }),
    };
  });

  for (let i = 1; i < profiles.length; i++) {
    const prev = profiles[i - 1]!;
    const curr = profiles[i]!;
    assert.ok(curr.bulk > prev.bulk, `${curr.tier} deve ter armorBulkFactor maior que ${prev.tier}`);
    assert.ok(curr.torsoScale[0] > prev.torsoScale[0], `${curr.tier} deve espessar tronco em X`);
    assert.ok(curr.torsoScale[2] > prev.torsoScale[2], `${curr.tier} deve espessar tronco em Z`);
    assert.ok(curr.weight.detalhamento.totalKg > prev.weight.detalhamento.totalKg, `${curr.tier} deve pesar mais que ${prev.tier}`);
    assert.ok(curr.weight.atributos.blindagem > prev.weight.atributos.blindagem, `${curr.tier} deve aumentar blindagem`);
    assert.ok(curr.weight.atributos.forca >= prev.weight.atributos.forca, `${curr.tier} deve manter/aumentar força`);
    assert.ok(curr.weight.fisica.damageReduction > prev.weight.fisica.damageReduction, `${curr.tier} deve aumentar mitigação de dano`);
    assert.ok(curr.weight.atributos.agilidade < prev.weight.atributos.agilidade, `${curr.tier} deve reduzir agilidade`);
    assert.ok(curr.weight.atributos.evasao < prev.weight.atributos.evasao, `${curr.tier} deve reduzir evasão`);
    assert.ok(curr.weight.fisica.animSpeedMultiplier < prev.weight.fisica.animSpeedMultiplier, `${curr.tier} deve desacelerar animação`);
    assert.ok(curr.weight.fisica.jumpHeightMultiplier < prev.weight.fisica.jumpHeightMultiplier, `${curr.tier} deve reduzir altura do salto`);
  }
});

test('armamento pesado, acabamento metálico e tronco largo aumentam peso/blindagem/força e reduzem agilidade/evasão', () => {
  const lightCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 0.72, profundidade: 0.85, blindagem: 'leve' },
    bracoDireito: { modo: 'membro', grossura: 0.85 },
    bracoEsquerdo: { modo: 'membro', grossura: 0.85 },
    pernas: { locomocao: 'bipede', pe: 'galinha' },
  });
  const heavyCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 1.35, profundidade: 1.3, blindagem: 'pesada' },
    bracoDireito: { modo: 'martelo', grossura: 1.25 },
    bracoEsquerdo: { modo: 'escudo', grossura: 1.2 },
    dorso: { tipo: 'canhao_dorsal' },
    cauda: { tipo: 'clava', comprimento: 1.3 },
    pernas: { locomocao: 'bipede', pe: 'bota' },
  });

  const light = computeRobotWeightProfile({ custom: lightCustom, chassi: 'esguia', acabamento: 'fosco' });
  const heavy = computeRobotWeightProfile({ custom: heavyCustom, chassi: 'larga', acabamento: 'metalico' });

  assert.ok(heavy.detalhamento.totalKg > light.detalhamento.totalKg + 40, 'Configuração pesada deve ter bem mais kg');
  assert.ok(heavy.atributos.blindagem > light.atributos.blindagem + 15, 'Blindagem (Tank) deve subir com massa, escudo e metalico');
  assert.ok(heavy.atributos.forca > light.atributos.forca + 15, 'Força deve subir com massa e martelo');
  assert.ok(light.atributos.agilidade > heavy.atributos.agilidade + 15, 'Agilidade deve ser maior no robô leve');
  assert.ok(light.atributos.evasao > heavy.atributos.evasao + 15, 'Evasão deve ser maior no robô leve');
  assert.ok(heavy.fisica.damageReduction > light.fisica.damageReduction);
  assert.ok(light.fisica.animSpeedMultiplier > heavy.fisica.animSpeedMultiplier);
  assert.equal(heavy.sobrecarga, true, 'Bípede carregado demais deve entrar em sobrecarga');
  assert.equal(heavy.classePeso, 'sobrecarregado');
});

test('física de peso afeta salto, cadência e postura de sobrecarga diretamente em evaluateAnimationPose', () => {
  const buildWith = (seed: string, chassi: 'esguia' | 'larga', acabamento: 'fosco' | 'acetinado' | 'metalico', customInput: Parameters<typeof resolveCustomization>[0]) => {
    const recipe = {
      ...rollRobot(seed, chassi, seed),
      aparencia: {
        ...DEFAULT_APPEARANCE,
        acabamento,
        personalizacao: resolveCustomization(customInput),
      },
    };
    const robot = buildRobot(recipe, { lod: 2 });
    return { robot, ctx: resolveRobotAnimationProfile(robot) };
  };

  const light = buildWith('phys-light', 'esguia', 'fosco', {
    tronco: { plano: 'humanoide', largura: 0.78, profundidade: 0.85, blindagem: 'leve' },
    bracoDireito: { modo: 'membro', grossura: 0.85 },
    bracoEsquerdo: { modo: 'membro', grossura: 0.85 },
    pernas: { locomocao: 'bipede' },
  });
  const heavy = buildWith('phys-heavy', 'larga', 'acetinado', {
    tronco: { plano: 'humanoide', largura: 1.08, profundidade: 1.08, blindagem: 'reforcada' },
    bracoDireito: { modo: 'canhao', grossura: 1.08 },
    bracoEsquerdo: { modo: 'escudo', grossura: 1.08 },
    pernas: { locomocao: 'bipede' },
  });
  const overloaded = buildWith('phys-over', 'larga', 'metalico', {
    tronco: { plano: 'humanoide', largura: 1.35, profundidade: 1.3, blindagem: 'pesada' },
    bracoDireito: { modo: 'martelo', grossura: 1.25 },
    bracoEsquerdo: { modo: 'escudo', grossura: 1.25 },
    dorso: { tipo: 'canhao_dorsal' },
    cauda: { tipo: 'clava', comprimento: 1.3 },
    pernas: { locomocao: 'bipede' },
  });

  assert.ok(light.ctx.weightPhysics && heavy.ctx.weightPhysics && overloaded.ctx.weightPhysics);
  assert.equal(overloaded.ctx.weightPhysics.sobrecarga, true);
  assert.ok(light.ctx.weightPhysics.animSpeedMultiplier > heavy.ctx.weightPhysics.animSpeedMultiplier);
  assert.ok(heavy.ctx.weightPhysics.animSpeedMultiplier > overloaded.ctx.weightPhysics.animSpeedMultiplier);

  const maxJumpY = (ctx: typeof light.ctx) => {
    let best = -Infinity;
    for (let i = 0; i <= 80; i++) {
      const t = (i / 80) * 2.2;
      const pose = evaluateAnimationPose('pular', t, ctx);
      if (pose.rootOffset[1] > best) best = pose.rootOffset[1];
    }
    return best;
  };

  const yLight = maxJumpY(light.ctx);
  const yHeavy = maxJumpY(heavy.ctx);
  const yOver = maxJumpY(overloaded.ctx);
  assert.ok(yLight > yHeavy + 0.03, `Leve (${yLight.toFixed(3)}) deve saltar mais alto que pesado (${yHeavy.toFixed(3)})`);
  assert.ok(yHeavy > yOver + 0.03, `Pesado (${yHeavy.toFixed(3)}) deve saltar mais alto que sobrecarregado (${yOver.toFixed(3)})`);

  const idleLight = evaluateAnimationPose('parado', 0.4, light.ctx);
  const idleOver = evaluateAnimationPose('parado', 0.4, overloaded.ctx);
  assert.ok(
    idleOver.spine.x > idleLight.spine.x + 0.04,
    `Robô sobrecarregado deve inclinar o tronco para frente (${idleOver.spine.x.toFixed(3)} vs ${idleLight.spine.x.toFixed(3)})`,
  );

  // Caminhada com velocidades distintas gera fases diferentes no mesmo instante t
  const walkLight = evaluateAnimationPose('caminhar', 0.55, light.ctx);
  const walkOver = evaluateAnimationPose('caminhar', 0.55, overloaded.ctx);
  assert.ok(
    Math.abs(walkLight.legL.hip.x - walkOver.legL.hip.x) > 0.04,
    'Cadência da caminhada deve refletir animSpeedMultiplier',
  );
});

test('tanque aguenta carga pesada com altíssima blindagem enquanto voador prioriza agilidade e evasão', () => {
  const tankCustom = resolveCustomization({
    tronco: { plano: 'tanque', largura: 1.25, profundidade: 1.25, blindagem: 'pesada' },
    bracoDireito: { modo: 'bazooka' },
    bracoEsquerdo: { modo: 'escudo' },
    dorso: { tipo: 'canhao_dorsal' },
    pernas: { locomocao: 'esteira' },
  });
  const flyerCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 0.78, profundidade: 0.9, blindagem: 'leve' },
    bracoDireito: { modo: 'lamina' },
    bracoEsquerdo: { modo: 'membro' },
    asas: { tipo: 'jato', envergadura: 1.25 },
    dorso: { tipo: 'propulsor' },
    pernas: { locomocao: 'foguete' },
  });

  const tank = computeRobotWeightProfile({ custom: tankCustom, chassi: 'larga', acabamento: 'metalico' });
  const flyer = computeRobotWeightProfile({ custom: flyerCustom, chassi: 'esguia', acabamento: 'fosco' });

  assert.equal(tank.classeLocomocao, 'tanque');
  assert.equal(flyer.classeLocomocao, 'voador');
  assert.ok(tank.detalhamento.capacidadeCargaKg > flyer.detalhamento.capacidadeCargaKg + 60);
  assert.ok(tank.atributos.blindagem >= 88, `Tanque deve ter blindagem >= 88, obteve ${tank.atributos.blindagem}`);
  assert.ok(flyer.atributos.agilidade >= 80 && flyer.atributos.evasao >= 75);
  assert.equal(tank.sobrecarga, false, 'Tanque deve suportar carga pesada sem entrar em sobrecarga');
});

test('estilos Submarino Hidrojato (aquatico) e Serafim Alado (voo_alado) possuem rig e animações dedicadas', () => {
  const hydroPreset = ARCHETYPE_PRESETS.find((p) => p.id === 'submarino_hidrojato');
  const serafimPreset = ARCHETYPE_PRESETS.find((p) => p.id === 'serafim_alado');
  assert.ok(hydroPreset, 'Preset submarino_hidrojato deve existir');
  assert.ok(serafimPreset, 'Preset serafim_alado deve existir');

  const hydroRobot = buildRobot(
    {
      ...rollRobot('test-hydro', 'larga', hydroPreset.nome),
      aparencia: { ...DEFAULT_APPEARANCE, personalizacao: resolveCustomization(hydroPreset.personalizacao) },
    },
    { lod: 2 },
  );
  const hydroProfile = resolveRobotAnimationProfile(hydroRobot);
  assert.equal(hydroRobot.stats.peso.classeLocomocao, 'aquatico');
  assert.equal(hydroProfile.locomotionProfile, 'aquatico');
  const swimPose = evaluateAnimationPose('correr', 0.45, hydroProfile);
  assert.ok(swimPose.airHeight > 0.1, `Aquático deve flutuar/nadar acima do piso (${swimPose.airHeight})`);
  assert.ok(swimPose.thrusterPulse > 0.3, `Hidrojato deve pulsar turbinas (${swimPose.thrusterPulse})`);

  const serafimRobot = buildRobot(
    {
      ...rollRobot('test-serafim', 'esguia', serafimPreset.nome),
      aparencia: { ...DEFAULT_APPEARANCE, personalizacao: resolveCustomization(serafimPreset.personalizacao) },
    },
    { lod: 2 },
  );
  const serafimProfile = resolveRobotAnimationProfile(serafimRobot);
  assert.equal(serafimRobot.stats.peso.classeLocomocao, 'voador');
  assert.equal(serafimProfile.locomotionProfile, 'voo_alado');
  const flightIdle = evaluateAnimationPose('parado', 0.5, serafimProfile);
  const flightRun = evaluateAnimationPose('correr', 0.5, serafimProfile);
  assert.ok(flightIdle.airHeight > 0.3, `Voador alado deve pairar no ar em idle (${flightIdle.airHeight})`);
  assert.ok(flightRun.airHeight > 0.35, `Voador alado deve voar em mergulho aéreo (${flightRun.airHeight})`);
});

test('todos os 5 novos presets flagship cobrem os estilos faltantes e o escorpião com ataque de ferrão', () => {
  const expected: Record<string, { loco: string; profile: string; tail?: string }> = {
    tanque_blindado: { loco: 'tanque', profile: 'tanque' },
    corredor_urbano: { loco: 'rodas', profile: 'rodas' },
    submarino_hidrojato: { loco: 'aquatico', profile: 'aquatico' },
    serafim_alado: { loco: 'voador', profile: 'voo_alado' },
    escorpiao_blindado: { loco: 'multipodal', profile: 'aranha', tail: 'escorpiao' },
  };

  for (const [id, spec] of Object.entries(expected)) {
    const preset = ARCHETYPE_PRESETS.find((p) => p.id === id);
    assert.ok(preset, `Preset flagship ${id} deve existir em ARCHETYPE_PRESETS`);
    const robot = buildRobot(
      {
        ...rollRobot(`flagship-${id}`, 'larga', preset.nome),
        aparencia: { ...DEFAULT_APPEARANCE, personalizacao: resolveCustomization(preset.personalizacao) },
      },
      { lod: 2 },
    );
    const anim = resolveRobotAnimationProfile(robot);
    assert.equal(robot.stats.peso.classeLocomocao, spec.loco, `${id}: classeLocomocao`);
    assert.equal(anim.locomotionProfile, spec.profile, `${id}: locomotionProfile`);
    if (spec.tail) {
      assert.equal(anim.tailAttackKind, spec.tail, `${id}: tailAttackKind`);
    }
    for (const placed of robot.parts) {
      for (const mesh of Object.values(placed.part.regions)) {
        if (!mesh) continue;
        for (let i = 0; i < mesh.positions.length; i++) {
          assert.ok(Number.isFinite(mesh.positions[i]), `${id}: NaN detectado em vértice de ${placed.slot}`);
        }
      }
    }
  }
});

test('todos os presets de arquétipo geram perfil de peso válido, sem NaN e com detalhamento coerente', () => {
  for (const preset of ARCHETYPE_PRESETS) {
    const recipe = {
      ...rollRobot(`weight-${preset.id}`, 'larga', preset.nome),
      aparencia: {
        ...DEFAULT_APPEARANCE,
        personalizacao: resolveCustomization(preset.personalizacao),
      },
    };
    const robot = buildRobot(recipe, { lod: 2 });
    const p = robot.stats.peso;
    const d = p.detalhamento;

    assert.ok(Number.isFinite(d.totalKg) && d.totalKg > 25, `${preset.id}: totalKg inválido (${d.totalKg})`);
    assert.ok(Number.isFinite(d.capacidadeCargaKg) && d.capacidadeCargaKg >= 60);
    const sum = d.troncoKg + d.cabecaKg + d.bracoDireitoKg + d.bracoEsquerdoKg + d.pernasKg + d.modulosKg;
    assert.ok(Math.abs(sum - d.subtotalKg) < 0.6, `${preset.id}: subtotal divergente (${sum} vs ${d.subtotalKg})`);
    assert.equal(classifyWeightClass(d.razaoCarga), p.classePeso);
    for (const val of Object.values(p.atributos)) {
      assert.ok(Number.isFinite(val) && val >= 0 && val <= 100);
    }
    for (const val of Object.values(p.fisica)) {
      assert.ok(Number.isFinite(val) && val > 0);
    }
  }
});
