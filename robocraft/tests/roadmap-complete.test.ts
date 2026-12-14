import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DECAL_IDS,
  PAINT_PATTERNS,
  bakeChestBadgeRgba,
  bakeProceduralAtlas,
  encodeProceduralAtlasPng,
  sanitizeChestNumber,
} from '../src/core/materials/atlas.ts';
import { exportPartGlb, exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { robotThumbnailRgba } from '../src/export/thumbnail.ts';
import { validateGlb } from '../src/export/validate-glb.ts';
import { generatePart } from '../src/generators/part.ts';
import { buildRobot, recipeFromModel } from '../src/generators/robot.ts';
import { PART_MODELS, findModel, modelsFor } from '../src/model/catalog.ts';
import { CHASSIS } from '../src/model/chassis.ts';
import { SLOT_IDS, VISUAL_FAMILIES, WEAPON_CATEGORIES } from '../src/model/contract.ts';
import { computeDropWeights, rollCombatDrop } from '../src/model/drop.ts';
import { MOTIFS } from '../src/model/motifs.ts';
import { WEAPON_SPECS, requiredPointIds } from '../src/model/weapons.ts';
import { deleteFavorite, listFavorites, loadFavoriteRecipe, saveFavorite, type StorageLike } from '../src/studio/favorites.ts';
import { createStudio, familyRecipe } from '../src/studio/studio.ts';
import { RENDER_STYLES } from '../src/viewer/pbr.ts';
import { buildAvailableAnimations, resolveRobotAnimationProfile } from '../src/viewer/rig-capabilities.ts';

test('Roadmap 5 & 6: 15 famílias visuais e 3 formatos de crânio com cabeças e dorsos únicos', () => {
  assert.equal(VISUAL_FAMILIES.length, 15);
  for (const extra of ['tubarao', 'escorpiao', 'aranha', 'tartaruga', 'dragao', 'ninja'] as const) {
    assert.ok(VISUAL_FAMILIES.includes(extra), `família ${extra} presente`);
  }
  const skulls = new Set(VISUAL_FAMILIES.map((f) => MOTIFS[f].cranio));
  assert.deepEqual([...skulls].sort(), ['achatado', 'alongado', 'redondo']);

  const headHashes = new Set<string>();
  for (const f of VISUAL_FAMILIES) {
    const model = modelsFor('cabeca').find((m) => m.familia === f && m.categoria === 'nenhuma');
    assert.ok(model, `cabeça base para ${f}`);
    const res = generatePart(recipeFromModel({ ...model, peso: 3 }, 'skull-test', 'comum'), CHASSIS.larga);
    assert.deepEqual(res.diagnostics, []);
    assert.ok(res.part);
    headHashes.add(res.part.hash);
  }
  assert.equal(headHashes.size, 15);
});

test('Roadmap 10 & 11: todas as 10 categorias de arma implementadas + armas de cabeça e mochila', () => {
  for (const cat of WEAPON_CATEGORIES) {
    assert.equal(WEAPON_SPECS[cat].implemented, true, `${cat} implementada`);
  }

  for (const cat of ['canhao', 'cone', 'defesa', 'suporte'] as const) {
    const armModels = PART_MODELS.filter(
      (m) => m.categoria === cat && (m.encaixe === 'bracoDireito' || m.encaixe === 'bracoEsquerdo'),
    );
    assert.ok(armModels.length >= 2, `braços com arma ${cat}`);
    for (const model of armModels) {
      const res = generatePart(recipeFromModel(model, 'w-seed', 'rara'), CHASSIS.larga);
      assert.deepEqual(res.diagnostics, [], `${model.id}: ${res.diagnostics.map((d) => d.message).join('; ')}`);
      assert.ok(res.part);
      const pts = new Set(res.part.points.map((p) => p.id));
      if (model.categoria !== 'nenhuma') {
        for (const req of requiredPointIds(model.categoria, model.municao || 4)) {
          assert.ok(pts.has(req), `${model.id} precisa do ponto ${req}`);
        }
      }
    }
  }

  const headWeapons = ['BSR-CB-MS', 'DMN-CB-OP', 'ARN-CB-SP'];
  for (const id of headWeapons) {
    const model = findModel(id);
    assert.ok(model && model.encaixe === 'cabeca', `arma de cabeça ${id}`);
    const res = generatePart(recipeFromModel(model, 'hw', 'rara'), CHASSIS.larga);
    assert.deepEqual(res.diagnostics, [], `${id}: ${res.diagnostics.map((d) => d.message).join('; ')}`);
    assert.ok(res.part);
    const pts = new Set(res.part.points.map((p) => p.id));
    if (model.categoria !== 'nenhuma') {
      for (const req of requiredPointIds(model.categoria, model.municao || 4)) {
        assert.ok(pts.has(req), `${id} precisa de ${req}`);
      }
    }
  }

  const backWeapons = ['CRC-AC-CN', 'DRG-AC-MS', 'FLC-AC-OP', 'TRT-AC-DF', 'NNJ-AC-SP'];
  for (const id of backWeapons) {
    const model = findModel(id);
    assert.ok(model && model.encaixe === 'acessorio', `arma de mochila ${id}`);
    const res = generatePart(recipeFromModel(model, 'bw', 'rara'), CHASSIS.larga);
    assert.deepEqual(res.diagnostics, [], `${id}: ${res.diagnostics.map((d) => d.message).join('; ')}`);
    assert.ok(res.part);
    const pts = new Set(res.part.points.map((p) => p.id));
    if (model.categoria !== 'nenhuma') {
      for (const req of requiredPointIds(model.categoria, model.municao || 4)) {
        assert.ok(pts.has(req), `${id} precisa de ${req}`);
      }
    }
  }
});

test('Roadmap 7: estado quebrada alterna, limpa e restaura com o botão Restaurar', () => {
  const studio = createStudio('break-seed');
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, []);
  studio.dispatch({ type: 'dano.alternar', slot: 'bracoDireito' });
  studio.dispatch({ type: 'dano.alternar', slot: 'cabeca' });
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, ['cabeca', 'bracoDireito']);

  studio.dispatch({ type: 'dano.alternar', slot: 'bracoDireito' });
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, ['cabeca']);

  studio.dispatch({ type: 'dano.limpar' });
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, []);

  studio.dispatch({ type: 'dano.alternar', slot: 'tronco', quebrada: true });
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, ['tronco']);
  studio.dispatch({ type: 'robo.restaurar' });
  assert.deepEqual(studio.robot().appearance.pecasQuebradas, []);
});

test('Roadmap 9: atlas procedural 2×2, padrões de pintura, decalques e número no peito', () => {
  const palette = MOTIFS.escorpiao.paleta;
  const atlas = bakeProceduralAtlas({
    primaryHex: palette.placa,
    accentHex: palette.acento,
    jointHex: palette.junta,
    pattern: 'listras',
    decal: 'estrela',
    chestNumber: '07',
    tileSize: 64,
  });
  assert.equal(atlas.width, 128);
  assert.equal(atlas.height, 128);
  assert.equal(atlas.rgba.length, 128 * 128 * 4);
  const png = encodeProceduralAtlasPng(atlas);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  assert.equal(sanitizeChestNumber(' a7! '), 'A7');
  assert.equal(sanitizeChestNumber('099'), '09');
  assert.deepEqual([...PAINT_PATTERNS], ['solido', 'listras', 'camuflagem', 'meio_a_meio']);

  for (const decal of DECAL_IDS) {
    const badge = bakeChestBadgeRgba(decal, '42', '#e2e8f0', '#f59e0b', 64);
    assert.equal(badge.length, 64 * 64 * 4);
    let nonEmpty = 0;
    for (let i = 3; i < badge.length; i += 4) if ((badge[i] ?? 0) > 0) nonEmpty += 1;
    assert.ok(nonEmpty > 50, `badge ${decal} + 42 renderizou pixels`);
  }
});

test('Roadmap 13: drop fiel no combate dá peso ×2 à peça mais danificada e preserva receita', () => {
  const weights = computeDropWeights({ bracoEsquerdo: 120, tronco: 45 });
  assert.equal(weights.mostDamagedSlot, 'bracoEsquerdo');
  assert.equal(weights.totalWeight, 8);
  const leftWeight = weights.weights.find((w) => w.slot === 'bracoEsquerdo');
  const headWeight = weights.weights.find((w) => w.slot === 'cabeca');
  assert.equal(leftWeight?.weight, 2);
  assert.equal(headWeight?.weight, 1);

  const enemy = familyRecipe('dragao', 'boss-drop');
  const dropA = rollCombatDrop(enemy, { bracoDireito: 250, cabeca: 30 }, 'combate-42');
  const dropB = rollCombatDrop(enemy, { bracoDireito: 250, cabeca: 30 }, 'combate-42');
  assert.deepEqual(dropA, dropB);
  assert.equal(dropA.droppedPart.modelo, enemy.pecas[dropA.slot].modelo);
  assert.equal(dropA.droppedPart.seed, enemy.pecas[dropA.slot].seed);
  assert.equal(dropA.droppedPart.raridade, enemy.pecas[dropA.slot].raridade);
  assert.equal(dropA.droppedPart.origem, `drop:${enemy.nome}`);

  // Distribuição estatística: peça mais danificada (~2/8 = 25%) cai bem mais que outra qualquer (~1/8 = 12.5%).
  let hitsMostDamaged = 0;
  let hitsOther = 0;
  for (let i = 0; i < 400; i += 1) {
    const res = rollCombatDrop(enemy, { pernaDireita: 500 }, `stat-${i}`);
    if (res.slot === 'pernaDireita') hitsMostDamaged += 1;
    if (res.slot === 'cabeca') hitsOther += 1;
  }
  assert.ok(hitsMostDamaged > hitsOther * 1.4, `×2 na mais danificada (${hitsMostDamaged} vs ${hitsOther})`);
});

test('Roadmap 16, 17 & Robô Escorpião: shaders de era, lado da arma de assinatura, favoritos e rig Escorpião/Dragão', () => {
  const styleIds = RENDER_STYLES.map((s) => s.id);
  for (const era of ['mecha90', 'ps1', 'desenho', 'dreamcast'] as const) {
    assert.ok(styleIds.includes(era), `shader ${era} disponível`);
  }

  const studio = createStudio('scorp-test');
  studio.dispatch({ type: 'robo.familia', familia: 'escorpiao' });
  const scorpProfile = resolveRobotAnimationProfile(studio.robot());
  assert.equal(scorpProfile.tailAttackKind, 'escorpiao');
  assert.equal(scorpProfile.tailType, 'escorpiao');
  assert.ok(buildAvailableAnimations(scorpProfile).some((a) => a.id === 'ataque_cauda'));

  studio.dispatch({ type: 'robo.familia', familia: 'dragao' });
  const dragProfile = resolveRobotAnimationProfile(studio.robot());
  assert.equal(dragProfile.canFly, true);
  assert.equal(dragProfile.flightMode, 'asas');
  assert.equal(dragProfile.wingType, 'membrana');
  assert.ok(buildAvailableAnimations(dragProfile).some((a) => a.id === 'voo'));

  // Espelhamento do braço da arma de assinatura
  const rightBefore = studio.state().recipe.pecas.bracoDireito.modelo;
  const leftBefore = studio.state().recipe.pecas.bracoEsquerdo.modelo;
  studio.dispatch({ type: 'arma.ladoAssinatura', lado: 'esquerdo' });
  assert.equal(studio.robot().appearance.ladoArmaAssinatura, 'esquerdo');
  assert.equal(studio.state().recipe.pecas.bracoEsquerdo.modelo, rightBefore.replace(/-BD$/, '-BE'));
  assert.equal(studio.state().recipe.pecas.bracoDireito.modelo, leftBefore.replace(/-BE$/, '-BD'));

  // Favoritos persistentes com storage injetável
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
  };
  const saved = saveFavorite(studio.state().recipe, 'Dragão Favorito', storage, 1700000000000);
  assert.ok(saved);
  assert.equal(listFavorites(storage).length, 1);
  const loaded = loadFavoriteRecipe(saved.id, storage);
  assert.ok(loaded);
  assert.equal(loaded.nome, 'Dragão Favorito');
  assert.equal(loaded.aparencia?.ladoArmaAssinatura, 'esquerdo');
  deleteFavorite(saved.id, storage);
  assert.equal(listFavorites(storage).length, 0);
});

test('Roadmap 18 & 19: GLB exporta esqueleto rígido (skins + JOINTS_0/WEIGHTS_0), animações glTF 2.0 e passa no validador', () => {
  const recipe = familyRecipe('escorpiao', 'glb-rig-1');
  const robot = buildRobot({
    ...recipe,
    aparencia: {
      ...recipe.aparencia,
      padraoPintura: 'camuflagem',
      decalque: 'estrela',
      numeroPeito: '07',
    },
  });
  const glb = exportRobotGlb(robot);
  const validation = validateGlb(glb);
  assert.equal(
    validation.valid,
    true,
    `GLB inválido: ${validation.issues.map((i) => `${i.code}@${i.path}: ${i.message}`).join(' | ')}`,
  );
  assert.ok(validation.stats.skinCount >= 1, 'contém skin rígido');
  assert.ok(validation.stats.animationCount >= 3, 'contém clipes Caminhar/Respirar/Piscar');

  const { json } = parseGlb(glb);
  const animNames = new Set((json.animations ?? []).map((a) => a.name));
  for (const required of ['Caminhar', 'Respirar', 'Piscar', 'Combate']) {
    assert.ok(animNames.has(required), `clipe obrigatório "${required}" ausente no GLB`);
  }
  assert.ok(json.nodes.some((n) => n.name === 'rig:tronco'), 'nó articulado rig:tronco presente');
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      assert.ok(prim.attributes['JOINTS_0'] !== undefined, 'JOINTS_0 presente');
      assert.ok(prim.attributes['WEIGHTS_0'] !== undefined, 'WEIGHTS_0 presente');
    }
  }

  // Validador também valida peça avulsa e detecta corrupção
  const partRes = generatePart(recipeFromModel(findModel('ESC-01-BD')!, 'part-v', 'rara'), CHASSIS.larga);
  assert.ok(partRes.part);
  assert.equal(validateGlb(exportPartGlb(partRes.part)).valid, true);

  const corrupted = new Uint8Array(glb);
  corrupted[0] = 0x00;
  const bad = validateGlb(corrupted);
  assert.equal(bad.valid, false);
  assert.ok(bad.issues.some((i) => i.code === 'GLB_BAD_MAGIC'));

  // Garantir que todas as 7 encaixes estão no skin
  const skinJoints = new Set((json.skins?.[0]?.joints ?? []).map((idx) => json.nodes[idx]?.name));
  for (const slot of SLOT_IDS) {
    assert.ok(skinJoints.has(`encaixe:${slot}`), `skin inclui encaixe:${slot}`);
  }

  // Emblema no peito (decalque + número) exportado como nó filho do tronco com textura alpha BLEND
  const badgeNode = json.nodes.find((n) => n.name === 'emblema:peito');
  assert.ok(badgeNode, 'nó emblema:peito presente no GLB');
  assert.ok(json.meshes.some((m) => m.name === 'emblema:peito'), 'malha emblema:peito presente no GLB');
  assert.ok(json.materials.some((m) => m.name === 'emblema:estrela:07'), 'material do emblema presente');
});

test('GLB e miniatura PBR refletem peças quebradas e padrões de pintura', () => {
  const base = familyRecipe('escorpiao', 'dmg-parity');
  const intactRobot = buildRobot(base);
  const brokenRobot = buildRobot({
    ...base,
    aparencia: {
      ...base.aparencia,
      padraoPintura: 'listras',
      pecasQuebradas: ['bracoDireito'],
    },
  });

  const intactGlb = exportRobotGlb(intactRobot, { texturas: false });
  const brokenGlb = exportRobotGlb(brokenRobot, { texturas: false });
  assert.equal(validateGlb(brokenGlb).valid, true);

  const parsedIntact = parseGlb(intactGlb).json;
  const parsedBroken = parseGlb(brokenGlb).json;
  const intactArmMesh = parsedIntact.meshes.find((m) => m.name === 'encaixe:bracoDireito');
  const brokenArmMesh = parsedBroken.meshes.find((m) => m.name === 'encaixe:bracoDireito');
  assert.ok(intactArmMesh && brokenArmMesh);
  assert.ok(
    brokenArmMesh.primitives.length < intactArmMesh.primitives.length,
    'peça quebrada remove a região destacada no GLB',
  );

  // Miniatura PBR com listras difere da sólida
  const stripedRobot = buildRobot({
    ...base,
    aparencia: { ...base.aparencia, padraoPintura: 'listras' },
  });
  const thumbSolid = robotThumbnailRgba(intactRobot, { size: 64, style: 'pbr' });
  const thumbStriped = robotThumbnailRgba(stripedRobot, { size: 64, style: 'pbr' });
  let diffPixels = 0;
  for (let i = 0; i < thumbSolid.length; i += 4) {
    if (
      thumbSolid[i] !== thumbStriped[i] ||
      thumbSolid[i + 1] !== thumbStriped[i + 1] ||
      thumbSolid[i + 2] !== thumbStriped[i + 2]
    ) {
      diffPixels += 1;
    }
  }
  assert.ok(diffPixels > 25, `miniatura PBR com listras mudou ${diffPixels} pixels`);
});

test('Roadmap 17: histórico rico de alterações com rótulos, mergeKey e salto direto na linha do tempo', () => {
  const studio = createStudio('hist-seed');
  assert.equal(studio.history().length, 1);
  assert.equal(studio.historyIndex(), 0);
  assert.equal(studio.undoLabel(), null);
  assert.equal(studio.redoLabel(), null);

  studio.dispatch({ type: 'robo.familia', familia: 'escorpiao' });
  studio.dispatch({ type: 'pintura.padrao', padrao: 'listras' });
  // Arrastar controle deslizante com mergeKey vira 1 passo no histórico
  studio.dispatch({ type: 'proporcao.definir', chave: 'altura', valor: 1.05 }, { mergeKey: 'prop:altura' });
  studio.dispatch({ type: 'proporcao.definir', chave: 'altura', valor: 1.15 }, { mergeKey: 'prop:altura' });

  const entries = studio.history();
  assert.equal(entries.length, 4);
  assert.equal(entries[1]?.label, 'Família: Escorpião');
  assert.equal(entries[2]?.label, 'Padrão: Listras');
  assert.equal(entries[3]?.label, 'Proporção: altura');
  assert.equal(studio.undoLabel(), 'Proporção: altura');

  // Saltar direto para o índice 1 (Família: Escorpião, antes das listras e altura)
  assert.equal(studio.jumpToHistory(1), true);
  assert.equal(studio.historyIndex(), 1);
  assert.equal(studio.robot().appearance.padraoPintura, 'solido');
  assert.equal(studio.redoLabel(), 'Padrão: Listras');

  // Saltar adiante de volta para o índice 3
  assert.equal(studio.jumpToHistory(3), true);
  assert.equal(studio.robot().appearance.padraoPintura, 'listras');
  assert.equal(studio.robot().appearance.proporcoes.altura, 1.15);
  assert.equal(studio.jumpToHistory(99), false);
});

