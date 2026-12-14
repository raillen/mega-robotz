import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { DEFAULT_APPEARANCE } from '../src/model/appearance.ts';
import { ARCHETYPE_PRESETS, resolveCustomization } from '../src/model/customization.ts';
import {
  LOCOMOTION_ARCHETYPES,
  LOCOMOTION_ARCHETYPE_SPECS,
  classifyLocomotionArchetype,
  classifyWeightClass,
  computeRobotWeightProfile,
} from '../src/model/weight-system.ts';

test('classifica corretamente todos os 7 estilos locomotores (Medabots) e suas vulnerabilidades', () => {
  const cases = [
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'bipede' } }), expected: 'bipede', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'aranha' }, pernas: { locomocao: 'aranha' } }), expected: 'multipodal', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'rodas' } }), expected: 'rodas', vuln: ['terreno_acidentado'] },
    { custom: resolveCustomization({ tronco: { plano: 'tanque' }, pernas: { locomocao: 'esteira' } }), expected: 'tanque', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'hover' }, pernas: { locomocao: 'anel_orbital' } }), expected: 'flutuante', vuln: [] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'foguete' }, asas: { tipo: 'jato' } }), expected: 'voador', vuln: ['antiaereo'] },
    { custom: resolveCustomization({ tronco: { plano: 'humanoide' }, pernas: { locomocao: 'tentaculos' } }), expected: 'aquatico', vuln: ['antimar'] },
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

test('armamento pesado, acabamento metálico e tronco largo aumentam peso/blindagem/força e reduzem agilidade/evasão', () => {
  const lightCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 0.72, profundidade: 0.85 },
    bracoDireito: { modo: 'membro', grossura: 0.85 },
    bracoEsquerdo: { modo: 'membro', grossura: 0.85 },
    pernas: { locomocao: 'bipede', pe: 'galinha' },
  });
  const heavyCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 1.35, profundidade: 1.3 },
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

test('tanque aguenta carga pesada com altíssima blindagem enquanto voador prioriza agilidade e evasão', () => {
  const tankCustom = resolveCustomization({
    tronco: { plano: 'tanque', largura: 1.25, profundidade: 1.25 },
    bracoDireito: { modo: 'bazooka' },
    bracoEsquerdo: { modo: 'escudo' },
    dorso: { tipo: 'canhao_dorsal' },
    pernas: { locomocao: 'esteira' },
  });
  const flyerCustom = resolveCustomization({
    tronco: { plano: 'humanoide', largura: 0.78, profundidade: 0.9 },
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
