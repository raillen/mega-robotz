import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bakeRegionMaps, clearcoatFor } from '../src/core/materials/recipes.ts';
import { exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { robotThumbnailRgba } from '../src/export/thumbnail.ts';
import { buildRobot, rollRobot } from '../src/generators/robot.ts';
import { MATERIAL_REGIONS } from '../src/model/contract.ts';

const mean = (data: Uint8ClampedArray, channel: number): number => {
  let sum = 0;
  for (let i = channel; i < data.length; i += 4) sum += data[i] ?? 0;
  return sum / (data.length / 4) / 255;
};

test('mapas PBR assados são determinísticos e do tamanho pedido', () => {
  for (const region of MATERIAL_REGIONS) {
    const a = bakeRegionMaps(region, 'acetinado', '#3366cc', 1, 64);
    const b = bakeRegionMaps(region, 'acetinado', '#3366cc', 1, 64);
    assert.equal(a.size, 64);
    assert.equal(a.baseColor.length, 64 * 64 * 4);
    assert.deepEqual(a.baseColor, b.baseColor);
    assert.deepEqual(a.normal, b.normal);
    assert.deepEqual(a.metallicRoughness, b.metallicRoughness);
  }
});

test('cada região tem o metal e a rugosidade do seu material', () => {
  const placaFosca = bakeRegionMaps('placa', 'fosco', '#cc3333', 1, 64);
  const placaMetal = bakeRegionMaps('placa', 'metalico', '#cc3333', 1, 64);
  const junta = bakeRegionMaps('junta', 'fosco', '#888888', 1, 64);
  // Canal G = rugosidade, B = metal (convenção glTF).
  assert.ok(mean(placaFosca.metallicRoughness, 1) > mean(placaMetal.metallicRoughness, 1), 'fosco precisa ser mais áspero que metálico');
  assert.ok(mean(placaFosca.metallicRoughness, 2) < 0.15, 'tinta fosca quase sem metal');
  assert.ok(mean(placaMetal.metallicRoughness, 2) > 0.4, 'pintura metálica tem metal');
  assert.ok(mean(junta.metallicRoughness, 2) > 0.8, 'junta é aço escovado');
  // A cor média fica perto da cor pedida: desgaste e sujeira não mudam a leitura da peça.
  assert.ok(Math.abs(mean(placaFosca.baseColor, 0) - 0.8) < 0.12);
  assert.equal(clearcoatFor('metalico', 'placa').clearcoat > clearcoatFor('acetinado', 'placa').clearcoat, true);
  assert.equal(clearcoatFor('metalico', 'junta').clearcoat, 0);
});

test('mapa de normais é unitário e quase plano em média, e o ladrilho não tem costura', () => {
  const size = 64;
  const maps = bakeRegionMaps('placa', 'acetinado', '#4488aa', 1, size);
  for (let i = 0; i < maps.normal.length; i += 4) {
    const x = (maps.normal[i] ?? 0) / 127.5 - 1;
    const y = (maps.normal[i + 1] ?? 0) / 127.5 - 1;
    const z = (maps.normal[i + 2] ?? 0) / 127.5 - 1;
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 0.03);
    assert.ok(z > 0);
  }
  assert.ok(mean(maps.normal, 2) > 0.95);
  // Borda esquerda contra a direita: o ruído dá a volta, então a diferença é da ordem de um texel vizinho.
  let edge = 0;
  let inner = 0;
  for (let y = 0; y < size; y += 1) {
    const row = y * size * 4;
    edge += Math.abs((maps.baseColor[row] ?? 0) - (maps.baseColor[row + (size - 1) * 4] ?? 0));
    inner += Math.abs((maps.baseColor[row + 31 * 4] ?? 0) - (maps.baseColor[row + 32 * 4] ?? 0));
  }
  assert.ok(edge <= inner * 2 + size * 4, `costura no ladrilho: ${edge} contra ${inner}`);
});

test('GLB grava os mapas PBR como PNG, com escala do ladrilho e verniz', () => {
  const robot = buildRobot(rollRobot('glb-pbr'));
  const { json, bin } = parseGlb(exportRobotGlb(robot));
  const full = json as unknown as {
    images: { bufferView: number; mimeType: string }[];
    textures: { source: number }[];
    bufferViews: { byteOffset: number; byteLength: number }[];
    materials: { name: string; pbrMetallicRoughness: { baseColorTexture?: { index: number } }; emissiveTexture?: { index: number }; normalTexture?: { index: number } }[];
    extensionsUsed: string[];
  };
  assert.ok(full.extensionsUsed.includes('KHR_texture_transform'));
  for (const image of full.images) {
    const view = full.bufferViews[image.bufferView];
    assert.ok(view);
    assert.equal(image.mimeType, 'image/png');
    assert.deepEqual([...bin.subarray(view.byteOffset, view.byteOffset + 4)], [0x89, 0x50, 0x4e, 0x47]);
  }
  for (const m of full.materials) {
    const color = m.name.startsWith('emissivo') ? m.emissiveTexture : m.pbrMetallicRoughness.baseColorTexture;
    assert.ok(color && full.textures[color.index], `${m.name} sem mapa de cor`);
    if (!m.name.startsWith('emissivo')) assert.ok(m.normalTexture && full.textures[m.normalTexture.index], `${m.name} sem mapa de normais`);
  }
  // Sem texturas continua o arquivo leve de antes, só com fatores.
  const plain = parseGlb(exportRobotGlb(robot, { texturas: false })).json as unknown as { images?: unknown[] };
  assert.equal(plain.images, undefined);
});

test('miniatura PBR desenha o robô inteiro, sem contorno', () => {
  const robot = buildRobot(rollRobot('mini-pbr'));
  const rgba = robotThumbnailRgba(robot, { size: 96, style: 'pbr', groundShadow: false });
  let opaque = 0;
  let black = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) > 200) {
      opaque += 1;
      if ((rgba[i] ?? 0) === 24 && (rgba[i + 1] ?? 0) === 26 && (rgba[i + 2] ?? 0) === 30) black += 1;
    }
  }
  assert.ok(opaque > 96 * 96 * 0.08, 'robô quase invisível');
  assert.equal(black, 0, 'o contorno do estilo desenho apareceu no PBR');
});
