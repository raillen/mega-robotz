import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bakeRegionMaps } from '../src/core/materials/recipes.ts';
import { exportRobotGlb, parseGlb } from '../src/export/glb.ts';
import {
  DEFAULT_PBR_CONFIG,
  PBR_MATERIAL_PRESETS,
  PBR_TEXTURE_PRESETS,
  cleanPbrLayer,
  hasAnyCustomPbr,
  isValidPbrImageDataUrl,
  resolveEffectivePbr,
  resolvePbrConfig,
  slotHasCustomPbr,
} from '../src/model/pbr-material.ts';
import { parseRecipe, serializeRecipe } from '../src/studio/recipe-io.ts';
import { createStudio } from '../src/studio/studio.ts';

// 1x1 PNG válido em base64 para testes determinísticos de troca de imagens PBR.
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

describe('PBR material model & cascade resolution', () => {
  it('resolves defaults cleanly and cascades robot -> region -> slot -> slot+region', () => {
    const base = resolveEffectivePbr(DEFAULT_PBR_CONFIG, 'acetinado', 'placa', 'cabeca');
    assert.equal(base.isCustomized, false);
    assert.equal(base.cacheKey, 'default');
    assert.equal(base.texturaPreset, 'padrao');

    const cfg = resolvePbrConfig({
      robo: {
        todas: { rugosidade: 0.2, metalicidade: 0.85, brilho: 0.9, texturaPreset: 'aco_escovado' },
        placa: { rugosidade: 0.12 },
      },
      porEncaixe: {
        cabeca: {
          todas: { rugosidade: 0.78, metalicidade: 0.1, texturaPreset: 'fibra_carbono' },
          placa: { brilho: 0.15, imagens: { baseColor: TINY_PNG_DATA_URL } },
        },
      },
    });

    const torsoPlaca = resolveEffectivePbr(cfg, 'acetinado', 'placa', 'tronco');
    assert.equal(torsoPlaca.rugosidade, 0.12);
    assert.equal(torsoPlaca.metalicidade, 0.85);
    assert.equal(torsoPlaca.brilho, 0.9);
    assert.equal(torsoPlaca.texturaPreset, 'aco_escovado');
    assert.equal(torsoPlaca.isCustomized, true);

    const headPlaca = resolveEffectivePbr(cfg, 'acetinado', 'placa', 'cabeca');
    assert.equal(headPlaca.rugosidade, 0.78);
    assert.equal(headPlaca.metalicidade, 0.1);
    assert.equal(headPlaca.brilho, 0.15);
    assert.equal(headPlaca.texturaPreset, 'fibra_carbono');
    assert.equal(headPlaca.imagens.baseColor, TINY_PNG_DATA_URL);

    // Emissive region ignores generic surface overrides from 'todas', preserving glowing eyes while allowing brilho
    const headEmissive = resolveEffectivePbr(cfg, 'acetinado', 'emissivo', 'cabeca');
    assert.equal(headEmissive.customMetalicidade, false);
    assert.equal(headEmissive.customRugosidade, false);
    assert.equal(headEmissive.brilho, 0.9);
    assert.equal(headEmissive.texturaPreset, 'padrao');

    assert.equal(slotHasCustomPbr(cfg, 'cabeca'), true);
    assert.equal(slotHasCustomPbr(cfg, 'tronco'), false);
    assert.equal(hasAnyCustomPbr(cfg), true);
  });

  it('clamps numeric bounds and rejects malformed image URLs', () => {
    assert.equal(isValidPbrImageDataUrl(TINY_PNG_DATA_URL), true);
    assert.equal(isValidPbrImageDataUrl('https://evil.example/a.png'), false);
    assert.equal(isValidPbrImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isValidPbrImageDataUrl('javascript:alert(1)'), false);

    const cleaned = cleanPbrLayer({
      rugosidade: -5,
      metalicidade: 3.4,
      brilho: 1.5,
      forcaNormal: 99,
      escalaTextura: 0.01,
      texturaPreset: 'hex_tatico',
      imagens: {
        baseColor: TINY_PNG_DATA_URL,
        normal: 'https://not-allowed.invalid/n.png',
      },
    });
    assert.ok(cleaned);
    assert.equal(cleaned.rugosidade, 0.04);
    assert.equal(cleaned.metalicidade, 1);
    assert.equal(cleaned.brilho, 1);
    assert.equal(cleaned.forcaNormal, 2);
    assert.equal(cleaned.escalaTextura, 0.25);
    assert.equal(cleaned.texturaPreset, 'hex_tatico');
    assert.equal(cleaned.imagens?.baseColor, TINY_PNG_DATA_URL);
    assert.equal(cleaned.imagens?.normal, undefined);
  });
});

describe('Procedural PBR texture library baking', () => {
  it('bakes deterministic, distinct maps with valid normals and roughnessDetail for every preset', () => {
    const hashes = new Set<string>();
    for (const preset of PBR_TEXTURE_PRESETS) {
      const a = bakeRegionMaps('placa', 'acetinado', '#D96B27', 1, 64, preset);
      const b = bakeRegionMaps('placa', 'acetinado', '#D96B27', 1, 64, preset);
      assert.deepEqual(a.baseColor, b.baseColor, `${preset} must be deterministic`);
      assert.equal(a.roughnessDetail.length, 64 * 64 * 4);

      // Verify unit tangent-space normals (z > 0) and non-zero roughness detail
      let minZ = 255;
      let detailSum = 0;
      for (let i = 0; i < 64 * 64; i += 1) {
        const nz = a.normal[i * 4 + 2] ?? 0;
        if (nz < minZ) minZ = nz;
        detailSum += a.roughnessDetail[i * 4 + 1] ?? 0;
      }
      assert.ok(minZ > 128, `${preset} normal Z must point outward`);
      const avgDetail = detailSum / (64 * 64);
      assert.ok(avgDetail > 180 && avgDetail <= 255, `${preset} roughnessDetail should hover near neutral`);

      // Sample signature to ensure presets actually look different
      const sig = `${a.baseColor[400]}-${a.normal[400]}-${a.normal[401]}-${a.metallicRoughness[401]}-${a.baseColor[2100]}`;
      hashes.add(sig);
    }
    assert.ok(hashes.size >= 5, 'Procedural PBR presets should produce distinct textures');
  });
});

describe('Studio PBR commands, recipe round-trip, and GLB export', () => {
  it('applies presets, per-part sliders, custom PBR images, undo/redo, and serializes in JSON recipes', () => {
    const studio = createStudio('pbr-test');
    const r1 = studio.dispatch({ type: 'pbr.preset', presetId: PBR_MATERIAL_PRESETS[0]!.id });
    assert.equal(r1.ok, true);
    assert.equal(studio.robot().appearance.pbr.robo.todas?.metalicidade, 0.96);

    const r2 = studio.dispatch({
      type: 'pbr.definir',
      slot: 'cabeca',
      regiao: 'todas',
      patch: { rugosidade: 0.88, metalicidade: 0.05, brilho: 0.1, texturaPreset: 'fibra_carbono' },
    });
    assert.equal(r2.ok, true);

    const r3 = studio.dispatch({
      type: 'pbr.imagem',
      slot: 'tronco',
      regiao: 'todas',
      canal: 'baseColor',
      dataUrl: TINY_PNG_DATA_URL,
    });
    assert.equal(r3.ok, true);
    assert.equal(studio.robot().appearance.pbr.porEncaixe.tronco?.todas?.imagens?.baseColor, TINY_PNG_DATA_URL);

    // Reject invalid image URL gracefully
    const badImg = studio.dispatch({
      type: 'pbr.imagem',
      canal: 'normal',
      dataUrl: 'not-a-data-url',
    });
    assert.equal(badImg.ok, false);

    // Round-trip through JSON recipe export/import
    const json = serializeRecipe(studio.state().recipe);
    const parsed = parseRecipe(json);
    assert.ok(parsed.recipe);
    assert.equal(parsed.recipe.aparencia?.pbr?.robo?.todas?.metalicidade, 0.96);
    assert.equal(parsed.recipe.aparencia?.pbr?.porEncaixe?.cabeca?.todas?.texturaPreset, 'fibra_carbono');
    assert.equal(parsed.recipe.aparencia?.pbr?.porEncaixe?.tronco?.todas?.imagens?.baseColor, TINY_PNG_DATA_URL);

    // Clear single image and undo/redo
    studio.dispatch({ type: 'pbr.imagem', slot: 'tronco', regiao: 'todas', canal: 'baseColor', dataUrl: null });
    assert.equal(studio.robot().appearance.pbr.porEncaixe.tronco?.todas?.imagens?.baseColor, undefined);
    studio.undo();
    assert.equal(studio.robot().appearance.pbr.porEncaixe.tronco?.todas?.imagens?.baseColor, TINY_PNG_DATA_URL);

    // Clear all PBR
    studio.dispatch({ type: 'pbr.limpar' });
    assert.equal(hasAnyCustomPbr(studio.robot().appearance.pbr), false);
  });

  it('exports custom per-part and robot-wide PBR roughness, metalness, and clearcoat into GLB', () => {
    const studio = createStudio('pbr-glb-test');
    studio.dispatch({
      type: 'pbr.definir',
      patch: { rugosidade: 0.14, metalicidade: 0.92, brilho: 0.9, texturaPreset: 'aco_escovado' },
    });
    studio.dispatch({
      type: 'pbr.definir',
      slot: 'cabeca',
      patch: { rugosidade: 0.86, metalicidade: 0.08, brilho: 0.05 },
    });

    const bytes = exportRobotGlb(studio.robot(), { texturas: false });
    const parsed = parseGlb(bytes);
    const mats = parsed.json.materials as readonly {
      readonly name: string;
      readonly pbrMetallicRoughness: { readonly metallicFactor: number; readonly roughnessFactor: number };
      readonly extensions?: { readonly KHR_materials_clearcoat?: { readonly clearcoatFactor: number } };
    }[];

    const chromeMat = mats.find(
      (m) => m.name.startsWith('placa:') && Math.abs(m.pbrMetallicRoughness.metallicFactor - 0.92) < 1e-3,
    );
    const matteHeadMat = mats.find(
      (m) => m.name.startsWith('placa:') && Math.abs(m.pbrMetallicRoughness.roughnessFactor - 0.86) < 1e-3,
    );

    assert.ok(chromeMat, 'Expected robot-wide chrome material in GLB');
    assert.ok(Math.abs((chromeMat.extensions?.KHR_materials_clearcoat?.clearcoatFactor ?? 0) - 0.9) < 1e-3);
    assert.ok(matteHeadMat, 'Expected per-slot matte head material in GLB');
    assert.equal(matteHeadMat.pbrMetallicRoughness.metallicFactor, 0.08);
  });
});
