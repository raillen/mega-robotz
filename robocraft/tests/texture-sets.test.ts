import assert from 'node:assert/strict';
import { test } from 'node:test';

import { composeTexturedMaps, hasTextureFor, textureFileNames, type TextureImage, type TextureLibrary } from '../src/core/materials/texture-sets.ts';
import { exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import { robotThumbnailRgba } from '../src/export/thumbnail.ts';
import { buildRobot, rollRobot } from '../src/generators/robot.ts';

/** Imagem de teste que repete sem emenda: ondas inteiras no ladrilho. */
function wave(size: number, f: (u: number, v: number) => readonly [number, number, number]): TextureImage {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = f((x / size) * Math.PI * 2, (y / size) * Math.PI * 2);
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

const flatNormal = wave(64, () => [128, 128, 255]);
const gray = (v: number): TextureImage => wave(64, () => [v, v, v]);
const library: TextureLibrary = {
  sets: {
    'plastico-branco': { albedo: wave(64, (u, v) => { const c = 200 + 30 * Math.sin(u) * Math.cos(v); return [c, c, c]; }), normal: flatNormal, roughness: gray(120) },
    'metal-gunmetal': { albedo: gray(70), normal: flatNormal, roughness: gray(90) },
  },
};

test('texturas prontas: tinge com a cor da paleta, sem escurecer', () => {
  const maps = composeTexturedMaps(library, 'acento', 'acetinado', '#cc2222', 32);
  assert.ok(maps);
  let r = 0;
  let g = 0;
  for (let i = 0; i < maps.baseColor.length; i += 4) {
    r += maps.baseColor[i] ?? 0;
    g += maps.baseColor[i + 1] ?? 0;
  }
  const n = maps.baseColor.length / 4;
  // O vermelho da paleta é 0xcc = 204: a média fica perto dele (a textura só dá o relevo do tom).
  assert.ok(Math.abs(r / n - 204) < 18, `vermelho médio ${r / n}`);
  assert.ok(g / n < 60, `verde médio ${g / n}`);
  assert.ok(maps.tileMeters > 0);
});

test('texturas prontas: determinístico, metal certo e sem emenda no ladrilho', () => {
  const a = composeTexturedMaps(library, 'junta', 'acetinado', '#8899aa', 64);
  const b = composeTexturedMaps(library, 'junta', 'acetinado', '#8899aa', 64);
  assert.ok(a && b);
  assert.deepEqual(a.baseColor, b.baseColor);
  assert.equal(a.metallicRoughness[2], 255, 'junta é metal');
  const placa = composeTexturedMaps(library, 'placa', 'acetinado', '#8899aa', 64);
  assert.ok(placa);
  assert.equal(placa.metallicRoughness[2], 0, 'armadura de plástico não é metal');
  // Coluna 63 e coluna 0 são vizinhas na repetição: diferença parecida com a de duas colunas do meio.
  const size = 64;
  let edge = 0;
  let inner = 0;
  for (let y = 0; y < size; y += 1) {
    const row = y * size * 4;
    edge += Math.abs((placa.baseColor[row + 63 * 4] ?? 0) - (placa.baseColor[row] ?? 0));
    inner += Math.abs((placa.baseColor[row + 31 * 4] ?? 0) - (placa.baseColor[row + 32 * 4] ?? 0));
  }
  assert.ok(edge <= inner * 2 + size * 4, `costura: ${edge} contra ${inner}`);
});

test('texturas prontas: sem o conjunto, a região volta para a receita assada', () => {
  // Não há 'metal-pintado-lascado' na biblioteca de teste, nem textura para o emissivo.
  assert.equal(composeTexturedMaps(library, 'placa', 'metalico', '#ffffff', 32), undefined);
  assert.equal(composeTexturedMaps(library, 'emissivo', 'acetinado', '#ffffff', 32), undefined);
  assert.equal(hasTextureFor(library, 'placa', 'metalico'), false);
  assert.equal(hasTextureFor(library, 'junta', 'fosco'), true);
  assert.ok(textureFileNames().includes('metal-pintado-lascado_metallic.png'));
});

test('GLB e miniatura usam as texturas prontas quando recebem a biblioteca', () => {
  const robot = buildRobot(rollRobot('texturas-prontas'));
  const plain = parseGlb(exportRobotGlb(robot)).json as unknown as { materials: { pbrMetallicRoughness: { baseColorTexture?: { extensions?: { KHR_texture_transform?: { scale: number[] } } } } }[] };
  const textured = parseGlb(exportRobotGlb(robot, { bibliotecaTexturas: library })).json as unknown as typeof plain;
  const scales = (json: typeof plain): string[] => json.materials.map((m) => JSON.stringify(m.pbrMetallicRoughness.baseColorTexture?.extensions?.KHR_texture_transform?.scale ?? null));
  // A escala do ladrilho muda onde a textura pronta entrou.
  assert.notDeepEqual(scales(textured), scales(plain));
  const a = robotThumbnailRgba(robot, { size: 64, style: 'pbr' });
  const b = robotThumbnailRgba(robot, { size: 64, style: 'pbr', bibliotecaTexturas: library });
  assert.notDeepEqual(a, b);
});
