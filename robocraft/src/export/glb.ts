// Gravador GLB 2.0 enxuto, sem Three.js: roda em Node e no navegador.
// Cada encaixe vira um nó com a peça; cada ponto nomeado vira um nó vazio "ponto:<id>",
// com a direção em extras. A receita vai em extras do nó raiz, para reimportar.
// Inclui esqueleto rígido (skins + JOINTS_0/WEIGHTS_0 com peso 1 por peça) e animações glTF 2.0
// (Caminhar, Respirar, Piscar) conforme RetroCraft Fase 4, além dos padrões de pintura da Fase 3.

import * as THREE from 'three';
import { encodePngRgba } from '../core/encoding/png.ts';
import { optimizeMeshData, subdivideLoop } from '../core/geometry/mesh-pipeline.ts';
import { bakeChestBadgeRgba, type PaintPattern } from '../core/materials/atlas.ts';
import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS } from '../core/materials/recipes.ts';
import { finishPbr, type Finish } from '../model/appearance.ts';
import { findModel } from '../model/catalog.ts';
import { MATERIAL_REGIONS, type GeneratedPart, type MaterialRegion, type MeshData, type NamedPoint, type Palette, type SlotId, type Vec3 } from '../model/contract.ts';
import { effectiveArmMode, effectiveLegLocomotion } from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import { DEFAULT_PBR_CONFIG, resolveEffectivePbr, type PbrConfig } from '../model/pbr-material.ts';
import type { Robot } from '../generators/robot.ts';
import { createIkRuntimeState, evaluateAndApplyAnimation } from '../viewer/ik-engine.ts';
import { resolveRobotAnimationProfile } from '../viewer/rig-capabilities.ts';
import {
  computeArmSkinWeights,
  computeLegSkinWeights,
  computePositionsBounds,
  computeTailSkinWeights,
  computeTorsoSkinWeights,
  computeWingSkinWeights,
  createArmBones,
  createLegBones,
  createTailBones,
  createTorsoBones,
  createWingBones,
  syncRigSocketHierarchies,
  type AnimationId,
  type CharacterRig,
  type SkinWeightsResult,
} from '../viewer/rig.ts';

export type { Palette } from '../model/contract.ts';

/** Paleta padrão do doc: placa clara, junta grafite, destaque laranja (Assalto), emissivo ciano. */
export const DEFAULT_PALETTE: Palette = {
  placa: '#E8E6DF',
  junta: '#2B2F33',
  acento: '#FF6A1A',
  emissivo: '#7EF0E6',
};

export function hexToLinear(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const channel = (i: number): number => {
    const srgb = parseInt(clean.slice(i, i + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return [channel(0), channel(2), channel(4)];
}

/** Resolução dos mapas gravados no GLB (texels por lado). */
export const GLB_MAP_SIZE = 128;

export interface GlbOptions {
  /** Grava os mapas PBR assados dentro do arquivo. Padrão: sim. Sem eles, só os fatores de cor, metal e rugosidade. */
  readonly texturas?: boolean;
  /** Executa otimização de cache/fetch de vértices nas malhas exportadas. Padrão: sim. */
  readonly otimizarMalha?: boolean;
  /** Nível de subdivisão Loop com preservação de vincos aplicada antes da exportação (0 ou 1). Padrão: 0. */
  readonly subdividir?: 0 | 1;
}

interface GltfNode {
  name: string;
  mesh?: number;
  skin?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  children?: number[];
  extras?: Record<string, unknown>;
}

interface GltfSkin {
  name: string;
  joints: number[];
  skeleton?: number;
  inverseBindMatrices: number;
}

interface GltfAnimationSampler {
  input: number;
  output: number;
  interpolation: 'LINEAR';
}

interface GltfAnimationChannel {
  sampler: number;
  target: {
    node: number;
    path: 'translation' | 'rotation' | 'scale';
  };
}

interface GltfAnimation {
  name: string;
  samplers: GltfAnimationSampler[];
  channels: GltfAnimationChannel[];
}

function normalizeQuat(q: [number, number, number, number]): [number, number, number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function eulerXyzToQuat(euler: Vec3): [number, number, number, number] {
  const cx = Math.cos(euler[0] / 2);
  const sx = Math.sin(euler[0] / 2);
  const cy = Math.cos(euler[1] / 2);
  const sy = Math.sin(euler[1] / 2);
  const cz = Math.cos(euler[2] / 2);
  const sz = Math.sin(euler[2] / 2);
  return normalizeQuat([
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ]);
}

function mulQuat(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): [number, number, number, number] {
  return normalizeQuat([
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]);
}

function decodeBase64Bytes(b64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    if (typeof atob === 'function') {
      const binStr = atob(b64);
      const out = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) out[i] = binStr.charCodeAt(i);
      return out;
    }
    return null;
  } catch {
    return null;
  }
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function decodeCustomPbrImage(
  dataUrl?: string,
): { readonly bytes: Uint8Array; readonly mimeType: 'image/png' | 'image/jpeg' } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType: 'image/png' | 'image/jpeg' = match[1] === 'png' ? 'image/png' : 'image/jpeg';
  const bytes = decodeBase64Bytes(match[2] ?? '');
  if (!bytes || bytes.byteLength < 12) return null;
  if (mimeType === 'image/png') {
    if (!PNG_MAGIC.every((b, idx) => bytes[idx] === b)) return null;
  } else if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return null;
  }
  return { bytes, mimeType };
}

interface Writer {
  readonly chunks: Uint8Array[];
  byteLength: number;
  readonly bufferViews: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[];
  readonly accessors: Record<string, unknown>[];
  readonly meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  readonly nodes: GltfNode[];
  readonly skins: GltfSkin[];
  readonly animations: GltfAnimation[];
  readonly materials: Record<string, unknown>[];
  /** Material por "região|cor|acabamento|pbrKey|padrão": peças com o mesmo material dividem a entrada no GLB. */
  readonly materialIndex: Map<string, number>;
  readonly finish: Finish;
  readonly pbr: PbrConfig;
  readonly paintPattern: PaintPattern;
  readonly textures: boolean;
  readonly images: { bufferView: number; mimeType: 'image/png' | 'image/jpeg' }[];
  readonly textureList: { sampler: 0; source: number }[];
  readonly extensions: Set<string>;
  readonly optimizeMesh: boolean;
  readonly subdivideLevel: 0 | 1;
}

function align4(writer: Writer): void {
  const pad = (4 - (writer.byteLength % 4)) % 4;
  if (pad > 0) {
    writer.chunks.push(new Uint8Array(pad));
    writer.byteLength += pad;
  }
}

function addView(writer: Writer, bytes: Uint8Array, target?: number): number {
  align4(writer);
  writer.bufferViews.push({ buffer: 0, byteOffset: writer.byteLength, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
  writer.chunks.push(bytes);
  writer.byteLength += bytes.byteLength;
  return writer.bufferViews.length - 1;
}

function addFloatAccessor(
  writer: Writer,
  values: Float32Array,
  type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4',
  count: number,
  includeMinMax = false,
): number {
  const view = addView(writer, new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  const acc: Record<string, unknown> = { bufferView: view, componentType: 5126, count, type };
  if (includeMinMax && type === 'SCALAR' && values.length > 0) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < values.length; i += 1) {
      const v = values[i] ?? 0;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    acc['min'] = [min];
    acc['max'] = [max];
  }
  writer.accessors.push(acc);
  return writer.accessors.length - 1;
}

function materialFor(writer: Writer, region: MaterialRegion, hex: string, slot?: SlotId, accentHex?: string): number {
  const effective = resolveEffectivePbr(writer.pbr, writer.finish, region, slot);
  const patKey = region === 'placa' && writer.paintPattern !== 'solido' ? `${writer.paintPattern}:${(accentHex ?? '').toUpperCase()}` : 'solido';
  const key = `${region}|${hex.toUpperCase()}|${writer.finish}|${effective.cacheKey}|${patKey}`;
  const existing = writer.materialIndex.get(key);
  if (existing !== undefined) return existing;
  const [r, g, b] = hexToLinear(hex);
  const pbr = finishPbr(writer.finish, region);
  if (writer.textures) {
    const maps = bakeRegionMaps(
      region,
      writer.finish,
      hex,
      1,
      GLB_MAP_SIZE,
      effective.texturaPreset,
      {
        desgaste: effective.desgaste,
        ferrugem: effective.ferrugem,
        amassado: effective.amassado,
      },
      writer.paintPattern,
      accentHex,
    );
    const uvScale = effective.escalaTextura / MATERIAL_TILE_METERS;
    const transform = { KHR_texture_transform: { scale: [uvScale, uvScale] } };
    writer.extensions.add('KHR_texture_transform');
    const texture = (rgba: Uint8ClampedArray): { index: number; extensions: typeof transform } => {
      const view = addView(writer, encodePngRgba(maps.size, maps.size, rgba));
      writer.images.push({ bufferView: view, mimeType: 'image/png' });
      writer.textureList.push({ sampler: 0, source: writer.images.length - 1 });
      return { index: writer.textureList.length - 1, extensions: transform };
    };
    const embeddedTexture = (
      decoded: { readonly bytes: Uint8Array; readonly mimeType: 'image/png' | 'image/jpeg' },
    ): { index: number; extensions: typeof transform } => {
      const view = addView(writer, decoded.bytes);
      writer.images.push({ bufferView: view, mimeType: decoded.mimeType });
      writer.textureList.push({ sampler: 0, source: writer.images.length - 1 });
      return { index: writer.textureList.length - 1, extensions: transform };
    };
    const customBase = decodeCustomPbrImage(effective.imagens.baseColor);
    const customNormal = decodeCustomPbrImage(effective.imagens.normal);
    const customMrImg =
      decodeCustomPbrImage(effective.imagens.roughness) ?? decodeCustomPbrImage(effective.imagens.metalness);

    const color = customBase ? embeddedTexture(customBase) : texture(maps.baseColor);
    if (region === 'emissivo') {
      const glow = effective.customBrilho ? Math.min(1, 0.35 + effective.brilho * 0.65) : 1;
      writer.materials.push({
        name: `${region}:${hex.toUpperCase()}`,
        pbrMetallicRoughness: { baseColorFactor: [0.006, 0.007, 0.008, 1], metallicFactor: 0, roughnessFactor: 0.35 },
        emissiveTexture: color,
        emissiveFactor: [glow, glow, glow],
      });
    } else {
      let mrRgba = maps.metallicRoughness;
      let metallicFactor = 1;
      let roughnessFactor = 1;
      if (effective.customRugosidade || effective.customMetalicidade) {
        const customMr = new Uint8ClampedArray(maps.metallicRoughness.length);
        for (let i = 0; i < maps.size * maps.size; i += 1) {
          customMr[i * 4] = 255;
          customMr[i * 4 + 1] = effective.customRugosidade ? (maps.roughnessDetail[i * 4 + 1] ?? 235) : (maps.metallicRoughness[i * 4 + 1] ?? 128);
          customMr[i * 4 + 2] = effective.customMetalicidade ? 255 : (maps.metallicRoughness[i * 4 + 2] ?? 0);
          customMr[i * 4 + 3] = 255;
        }
        mrRgba = customMr;
        if (effective.customRugosidade) roughnessFactor = effective.rugosidade;
        if (effective.customMetalicidade) metallicFactor = effective.metalicidade;
      }
      const rawCoat = effective.customBrilho
        ? { clearcoat: effective.brilho, clearcoatRoughness: Math.max(0.03, 0.36 - effective.brilho * 0.32) }
        : clearcoatFor(writer.finish, region);
      const coatAtten = Math.max(0.06, 1 - effective.ferrugem * 0.86 - effective.desgaste * 0.32);
      const coat = {
        clearcoat: rawCoat.clearcoat * coatAtten,
        clearcoatRoughness: Math.min(0.95, rawCoat.clearcoatRoughness + effective.ferrugem * 0.45),
      };
      if (coat.clearcoat > 0) writer.extensions.add('KHR_materials_clearcoat');
      const normalTex = customNormal ? embeddedTexture(customNormal) : texture(maps.normal);
      const mrTex = customMrImg ? embeddedTexture(customMrImg) : texture(mrRgba);
      writer.materials.push({
        name: `${region}:${hex.toUpperCase()}`,
        pbrMetallicRoughness: { baseColorTexture: color, metallicRoughnessTexture: mrTex, metallicFactor, roughnessFactor },
        normalTexture: effective.isCustomized ? { ...normalTex, scale: effective.forcaNormal } : normalTex,
        ...(coat.clearcoat > 0 ? { extensions: { KHR_materials_clearcoat: { clearcoatFactor: coat.clearcoat, clearcoatRoughnessFactor: coat.clearcoatRoughness } } } : {}),
      });
    }
    writer.materialIndex.set(key, writer.materials.length - 1);
    return writer.materials.length - 1;
  }
  const coat =
    region !== 'emissivo' && effective.customBrilho
      ? { clearcoat: effective.brilho, clearcoatRoughness: Math.max(0.03, 0.36 - effective.brilho * 0.32) }
      : null;
  if (coat && coat.clearcoat > 0) writer.extensions.add('KHR_materials_clearcoat');
  writer.materials.push({
    name: `${region}:${hex.toUpperCase()}`,
    pbrMetallicRoughness: {
      baseColorFactor: [r, g, b, 1],
      metallicFactor: effective.customMetalicidade ? effective.metalicidade : pbr.metallic,
      roughnessFactor: effective.customRugosidade ? effective.rugosidade : pbr.roughness,
    },
    ...(region === 'emissivo' ? { emissiveFactor: [r, g, b] } : {}),
    ...(coat && coat.clearcoat > 0
      ? { extensions: { KHR_materials_clearcoat: { clearcoatFactor: coat.clearcoat, clearcoatRoughnessFactor: coat.clearcoatRoughness } } }
      : {}),
  });
  writer.materialIndex.set(key, writer.materials.length - 1);
  return writer.materials.length - 1;
}

interface SkinBindSpec {
  readonly baseJointOffset: number;
  readonly boneCount: number;
  readonly compute: (positions: Float32Array, region: MaterialRegion) => SkinWeightsResult;
}

function addMesh(
  writer: Writer,
  name: string,
  regions: Partial<Record<MaterialRegion, MeshData>>,
  palette: Palette,
  slot?: SlotId,
  rigidJointIndex?: number,
  skinSpec?: SkinBindSpec,
): number | undefined {
  const primitives: Writer['meshes'][number]['primitives'] = [];
  MATERIAL_REGIONS.forEach((region) => {
    const rawMesh = regions[region];
    if (!rawMesh || rawMesh.indices.length === 0) return;
    let mesh = writer.subdivideLevel > 0 ? subdivideLoop(rawMesh, { levels: writer.subdivideLevel }) : rawMesh;
    if (writer.optimizeMesh) mesh = optimizeMeshData(mesh).mesh;
    const count = mesh.positions.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.positions.length; i += 1) {
      const axis = i % 3;
      const v = mesh.positions[i] ?? 0;
      if (v < (min[axis] ?? 0)) min[axis] = v;
      if (v > (max[axis] ?? 0)) max[axis] = v;
    }
    const bytes = (array: Float32Array | Uint32Array | Uint16Array): Uint8Array =>
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const pos = addView(writer, bytes(mesh.positions), 34962);
    writer.accessors.push({ bufferView: pos, componentType: 5126, count, type: 'VEC3', min, max });
    const posAccessor = writer.accessors.length - 1;
    const nor = addView(writer, bytes(mesh.normals), 34962);
    writer.accessors.push({ bufferView: nor, componentType: 5126, count, type: 'VEC3' });
    const norAccessor = writer.accessors.length - 1;
    const uv = addView(writer, bytes(mesh.uvs), 34962);
    writer.accessors.push({ bufferView: uv, componentType: 5126, count, type: 'VEC2' });
    const uvAccessor = writer.accessors.length - 1;

    const attributes: Record<string, number> = {
      POSITION: posAccessor,
      NORMAL: norAccessor,
      TEXCOORD_0: uvAccessor,
    };

    if (skinSpec && skinSpec.boneCount > 0) {
      const computed = skinSpec.compute(mesh.positions, region);
      const jointsArr = new Uint16Array(count * 4);
      const weightsArr = new Float32Array(count * 4);
      const fallbackJoint = rigidJointIndex ?? skinSpec.baseJointOffset;
      const maxLocalBone = skinSpec.boneCount - 1;
      const clampJoint = (localIdx: number): number =>
        skinSpec.baseJointOffset + Math.max(0, Math.min(maxLocalBone, localIdx));
      for (let i = 0; i < count; i += 1) {
        const w0 = computed.skinWeights[i * 4] ?? 0;
        const w1 = computed.skinWeights[i * 4 + 1] ?? 0;
        const w2 = computed.skinWeights[i * 4 + 2] ?? 0;
        const w3 = computed.skinWeights[i * 4 + 3] ?? 0;
        const sum = w0 + w1 + w2 + w3;
        if (sum > 1e-6) {
          const inv = 1 / sum;
          jointsArr[i * 4] = clampJoint(computed.skinIndices[i * 4] ?? 0);
          jointsArr[i * 4 + 1] = clampJoint(computed.skinIndices[i * 4 + 1] ?? 0);
          jointsArr[i * 4 + 2] = clampJoint(computed.skinIndices[i * 4 + 2] ?? 0);
          jointsArr[i * 4 + 3] = clampJoint(computed.skinIndices[i * 4 + 3] ?? 0);
          weightsArr[i * 4] = w0 * inv;
          weightsArr[i * 4 + 1] = w1 * inv;
          weightsArr[i * 4 + 2] = w2 * inv;
          weightsArr[i * 4 + 3] = w3 * inv;
        } else {
          jointsArr[i * 4] = fallbackJoint;
          weightsArr[i * 4] = 1;
        }
      }
      const jView = addView(writer, bytes(jointsArr), 34962);
      writer.accessors.push({ bufferView: jView, componentType: 5123, count, type: 'VEC4' });
      attributes['JOINTS_0'] = writer.accessors.length - 1;

      const wView = addView(writer, bytes(weightsArr), 34962);
      writer.accessors.push({ bufferView: wView, componentType: 5126, count, type: 'VEC4' });
      attributes['WEIGHTS_0'] = writer.accessors.length - 1;
    } else if (rigidJointIndex !== undefined) {
      // Esqueleto rígido: peso 1.0 no joint da própria peça.
      const jointsArr = new Uint16Array(count * 4);
      const weightsArr = new Float32Array(count * 4);
      for (let i = 0; i < count; i += 1) {
        jointsArr[i * 4] = rigidJointIndex;
        weightsArr[i * 4] = 1;
      }
      const jView = addView(writer, bytes(jointsArr), 34962);
      writer.accessors.push({ bufferView: jView, componentType: 5123, count, type: 'VEC4' });
      attributes['JOINTS_0'] = writer.accessors.length - 1;

      const wView = addView(writer, bytes(weightsArr), 34962);
      writer.accessors.push({ bufferView: wView, componentType: 5126, count, type: 'VEC4' });
      attributes['WEIGHTS_0'] = writer.accessors.length - 1;
    }

    const idx = addView(writer, bytes(mesh.indices), 34963);
    writer.accessors.push({ bufferView: idx, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' });
    const idxAccessor = writer.accessors.length - 1;
    primitives.push({
      attributes,
      indices: idxAccessor,
      material: materialFor(writer, region, palette[region], slot, palette.acento),
    });
  });
  if (primitives.length === 0) return undefined;
  writer.meshes.push({ name, primitives });
  return writer.meshes.length - 1;
}

function pointNodes(writer: Writer, points: readonly NamedPoint[]): { indices: number[]; eyeNodeIndex?: number } {
  let eyeNodeIndex: number | undefined;
  const indices = points.map((point) => {
    writer.nodes.push({
      name: `ponto:${point.id}`,
      translation: [...point.position],
      extras: { direcao: [...point.direction] },
    });
    const idx = writer.nodes.length - 1;
    if (point.id === 'olho' && eyeNodeIndex === undefined) eyeNodeIndex = idx;
    return idx;
  });
  return eyeNodeIndex !== undefined ? { indices, eyeNodeIndex } : { indices };
}

function addChestBadgeNode(
  writer: Writer,
  decal: Parameters<typeof bakeChestBadgeRgba>[0],
  unitNumber: string,
  plateHex: string,
  accentHex: string,
  torsoJointIndex: number,
  skinIndex: number,
  torsoScale: Vec3,
): number {
  const size = 128;
  const rgba = bakeChestBadgeRgba(decal, unitNumber, plateHex, accentHex, size);
  const imgView = addView(writer, encodePngRgba(size, size, rgba));
  writer.images.push({ bufferView: imgView, mimeType: 'image/png' });
  writer.textureList.push({ sampler: 0, source: writer.images.length - 1 });
  const texIndex = writer.textureList.length - 1;

  writer.materials.push({
    name: `emblema:${decal}:${unitNumber || 'none'}`,
    pbrMetallicRoughness: {
      baseColorTexture: { index: texIndex },
      metallicFactor: 0.05,
      roughnessFactor: 0.45,
    },
    alphaMode: 'BLEND',
  });
  const matIndex = writer.materials.length - 1;

  const half = 0.0775;
  const positions = new Float32Array([
    -half, -half, 0,
     half, -half, 0,
     half,  half, 0,
    -half,  half, 0,
  ]);
  const normals = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  ]);
  // glTF UV origin is top-left (same as bakeChestBadgeRgba row order)
  const uvs = new Float32Array([
    0, 1,
    1, 1,
    1, 0,
    0, 0,
  ]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const jointsArr = new Uint16Array([
    torsoJointIndex, 0, 0, 0,
    torsoJointIndex, 0, 0, 0,
    torsoJointIndex, 0, 0, 0,
    torsoJointIndex, 0, 0, 0,
  ]);
  const weightsArr = new Float32Array([
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
  ]);

  const toBytes = (arr: Float32Array | Uint32Array | Uint16Array): Uint8Array =>
    new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);

  const posView = addView(writer, toBytes(positions), 34962);
  writer.accessors.push({ bufferView: posView, componentType: 5126, count: 4, type: 'VEC3', min: [-half, -half, 0], max: [half, half, 0] });
  const posAcc = writer.accessors.length - 1;

  const norView = addView(writer, toBytes(normals), 34962);
  writer.accessors.push({ bufferView: norView, componentType: 5126, count: 4, type: 'VEC3' });
  const norAcc = writer.accessors.length - 1;

  const uvView = addView(writer, toBytes(uvs), 34962);
  writer.accessors.push({ bufferView: uvView, componentType: 5126, count: 4, type: 'VEC2' });
  const uvAcc = writer.accessors.length - 1;

  const jView = addView(writer, toBytes(jointsArr), 34962);
  writer.accessors.push({ bufferView: jView, componentType: 5123, count: 4, type: 'VEC4' });
  const jAcc = writer.accessors.length - 1;

  const wView = addView(writer, toBytes(weightsArr), 34962);
  writer.accessors.push({ bufferView: wView, componentType: 5126, count: 4, type: 'VEC4' });
  const wAcc = writer.accessors.length - 1;

  const idxView = addView(writer, toBytes(indices), 34963);
  writer.accessors.push({ bufferView: idxView, componentType: 5125, count: 6, type: 'SCALAR' });
  const idxAcc = writer.accessors.length - 1;

  writer.meshes.push({
    name: 'emblema:peito',
    primitives: [
      {
        attributes: {
          POSITION: posAcc,
          NORMAL: norAcc,
          TEXCOORD_0: uvAcc,
          JOINTS_0: jAcc,
          WEIGHTS_0: wAcc,
        },
        indices: idxAcc,
        material: matIndex,
      },
    ],
  });
  const meshIdx = writer.meshes.length - 1;

  writer.nodes.push({
    name: 'emblema:peito',
    mesh: meshIdx,
    skin: skinIndex,
    translation: [0, 0.295 * torsoScale[1], 0.168 * torsoScale[2]],
    extras: { decalque: decal, numeroPeito: unitNumber },
  });
  return writer.nodes.length - 1;
}

function partNode(
  writer: Writer,
  name: string,
  translation: Vec3,
  part: GeneratedPart,
  palette: Palette,
  scale: Vec3 = [1, 1, 1],
  rotation: Vec3 = [0, 0, 0],
  slot?: SlotId,
  rigidJointIndex?: number,
  skinIndex?: number,
  broken = false,
  skinSpec?: SkinBindSpec,
): { nodeIndex: number; eyeNodeIndex?: number } {
  const { indices: children, eyeNodeIndex } = pointNodes(writer, part.points);
  let regions = part.regions;
  if (broken && part.damage.detachRegion) {
    const filtered: Partial<Record<MaterialRegion, MeshData>> = {};
    for (const region of MATERIAL_REGIONS) {
      if (region === part.damage.detachRegion) continue;
      const m = part.regions[region];
      if (m) filtered[region] = m;
    }
    regions = filtered;
  }
  const mesh = addMesh(writer, name, regions, palette, slot, rigidJointIndex, skinSpec);
  const hasRot = rotation.some((v) => Math.abs(v) > 1e-6);
  const node: GltfNode = {
    name,
    translation: [...translation],
    ...(hasRot ? { rotation: eulerXyzToQuat(rotation) } : {}),
    ...(scale.some((v) => Math.abs(v - 1) > 1e-9) ? { scale: [...scale] } : {}),
    children,
    extras: {
      receita: part.recipe,
      hash: part.hash,
      triangulos: part.triangleCount,
      faiscas: part.damage.sparkPointIds,
      ...(broken ? { quebrada: true, regiaoSolta: part.damage.detachRegion } : {}),
    },
  };
  if (mesh !== undefined) {
    node.mesh = mesh;
    if (skinIndex !== undefined) node.skin = skinIndex;
  }
  writer.nodes.push(node);
  return eyeNodeIndex !== undefined
    ? { nodeIndex: writer.nodes.length - 1, eyeNodeIndex }
    : { nodeIndex: writer.nodes.length - 1 };
}

interface RigNodeEntry {
  readonly nodeIndex: number;
  readonly basePos: Vec3;
  readonly baseQuat: readonly [number, number, number, number];
  readonly baseScale: Vec3;
}

interface GlbAnimationCapabilities {
  readonly hasFirearm: boolean;
  readonly hasTailAttack: boolean;
  readonly canFly: boolean;
}

function detectGlbCapabilities(robot: Robot): GlbAnimationCapabilities {
  const custom = robot.appearance.personalizacao;
  const leftMode = effectiveArmMode(custom, 'bracoEsquerdo');
  const rightMode = effectiveArmMode(custom, 'bracoDireito');
  const loc = effectiveLegLocomotion(custom);

  const isArmRanged = (mode: string, modelo: string): boolean => {
    if (mode === 'bazooka' || mode === 'canhao') return true;
    if (mode !== 'padrao') return false;
    const m = findModel(modelo);
    return (
      m?.categoria === 'tiro' ||
      m?.categoria === 'rajada' ||
      m?.categoria === 'canhao' ||
      m?.categoria === 'explosivo' ||
      m?.categoria === 'optico' ||
      m?.categoria === 'cone'
    );
  };
  const headModel = findModel(robot.recipe.pecas.cabeca.modelo);
  const backModel = findModel(robot.recipe.pecas.acessorio.modelo);
  const hasFirearm =
    isArmRanged(leftMode, robot.recipe.pecas.bracoEsquerdo.modelo) ||
    isArmRanged(rightMode, robot.recipe.pecas.bracoDireito.modelo) ||
    custom.dorso.tipo === 'canhao_dorsal' ||
    headModel?.categoria === 'explosivo' ||
    headModel?.categoria === 'optico' ||
    backModel?.categoria === 'canhao' ||
    backModel?.categoria === 'explosivo' ||
    backModel?.categoria === 'optico';

  const backPart = robot.parts.find((p) => p.slot === 'acessorio');
  const classicBackActive = backPart ? Object.keys(backPart.part.regions).length > 0 : false;
  const classicBackKind = classicBackActive ? MOTIFS[robot.recipe.pecas.acessorio.familia].costas : null;

  const hasTailAttack =
    robot.attachments.some((a) => a.id === 'tail') ||
    classicBackKind === 'cauda_escorpiao' ||
    classicBackKind === 'cauda';

  const canFly =
    robot.attachments.some((a) => a.id === 'wings') ||
    classicBackKind === 'asas_ave' ||
    classicBackKind === 'asas_morcego' ||
    classicBackKind === 'asas_inseto' ||
    classicBackKind === 'asas_dragao' ||
    custom.dorso.tipo === 'propulsor' ||
    custom.asas.tipo === 'jato' ||
    leftMode === 'asa' ||
    rightMode === 'asa' ||
    loc === 'foguete' ||
    loc === 'flutuante' ||
    loc === 'anel_orbital' ||
    loc === 'espiral_energia' ||
    loc === 'pods_flutuantes';

  return { hasFirearm, hasTailAttack, canFly };
}

function mergeRegionPositions(regions: Partial<Record<MaterialRegion, MeshData>>): Float32Array {
  const parts: Float32Array[] = [];
  let total = 0;
  for (const r of MATERIAL_REGIONS) {
    const m = regions[r];
    if (m && m.positions.length > 0) {
      parts.push(m.positions);
      total += m.positions.length;
    }
  }
  const out = new Float32Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

interface GlbBoneBinding {
  readonly threeBone: THREE.Bone;
  readonly gltfNodeIndex: number;
  readonly basePos: Vec3;
}

/**
 * Grava um `THREE.Skeleton` no grafo glTF preservando exatamente a ordem de `threeSkeleton.bones[0..N-1]`,
 * garantindo alinhamento 1:1 com os índices de `compute*SkinWeights` e `inverseBindMatrices` exatas.
 */
function appendThreeSkeleton(
  writer: Writer,
  threeSkeleton: THREE.Skeleton,
  jointNodes: number[],
  bindings: GlbBoneBinding[],
  ibms: Float32Array[],
  bindHost: THREE.Object3D,
): number[] {
  const bones = threeSkeleton.bones;
  if (bones.length === 0) return [];
  const baseNodeIdx = writer.nodes.length;
  const boneToIdx = new Map<THREE.Bone, number>();
  for (let i = 0; i < bones.length; i += 1) {
    boneToIdx.set(bones[i]!, baseNodeIdx + i);
  }
  bindHost.updateMatrixWorld(true);
  for (let i = 0; i < bones.length; i += 1) {
    const bone = bones[i]!;
    const childIndices: number[] = [];
    for (const ch of bone.children) {
      if (ch instanceof THREE.Bone) {
        const chIdx = boneToIdx.get(ch);
        if (chIdx !== undefined) childIndices.push(chIdx);
      }
    }
    const basePos: Vec3 = [bone.position.x, bone.position.y, bone.position.z];
    const gltfNodeIndex = baseNodeIdx + i;
    writer.nodes.push({
      name: `osso:${bone.name || `bone_${i}`}`,
      translation: [...basePos],
      ...(childIndices.length > 0 ? { children: childIndices } : {}),
    });
    const invMat = new THREE.Matrix4().copy(bone.matrixWorld).invert();
    ibms.push(Float32Array.from(invMat.elements));
    jointNodes.push(gltfNodeIndex);
    bindings.push({ threeBone: bone, gltfNodeIndex, basePos });
  }
  const rootBoneNodes: number[] = [];
  for (let i = 0; i < bones.length; i += 1) {
    const bone = bones[i]!;
    if (!(bone.parent instanceof THREE.Bone) || !boneToIdx.has(bone.parent)) {
      rootBoneNodes.push(baseNodeIdx + i);
    }
  }
  return rootBoneNodes;
}

function pushIdentityIbm(ibms: Float32Array[]): void {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  ibms.push(m);
}

interface RobotGlbBakeContext {
  readonly rig: CharacterRig;
  readonly torsoRigEntry: RigNodeEntry | undefined;
  readonly headEntry: RigNodeEntry | undefined;
  readonly boneBindings: readonly GlbBoneBinding[];
  readonly eyeNodeIndex: number | undefined;
  readonly caps: GlbAnimationCapabilities;
}

function buildRobotAnimationsFromEngine(writer: Writer, bake: RobotGlbBakeContext): void {
  const addClip = (
    name: string,
    times: readonly number[],
    tracks: readonly {
      readonly node: number;
      readonly path: 'translation' | 'rotation' | 'scale';
      readonly values: readonly number[];
    }[],
  ): void => {
    if (tracks.length === 0) return;
    const timeAcc = addFloatAccessor(writer, new Float32Array(times), 'SCALAR', times.length, true);
    const samplers: GltfAnimationSampler[] = [];
    const channels: GltfAnimationChannel[] = [];
    for (const track of tracks) {
      const outType = track.path === 'rotation' ? 'VEC4' : 'VEC3';
      const outAcc = addFloatAccessor(writer, new Float32Array(track.values), outType, times.length, false);
      const samplerIdx = samplers.length;
      samplers.push({ input: timeAcc, output: outAcc, interpolation: 'LINEAR' });
      channels.push({ sampler: samplerIdx, target: { node: track.node, path: track.path } });
    }
    writer.animations.push({ name, samplers, channels });
  };

  const { rig, torsoRigEntry, headEntry, boneBindings, caps, eyeNodeIndex } = bake;
  const basePelvis = rig.basePelvisPos;
  const useIk = rig.context.locomotionProfile !== 'cobra';

  const resetRigPose = (): void => {
    rig.pelvisAnchor.position.copy(basePelvis);
    rig.pelvisAnchor.rotation.set(0, 0, 0);
    rig.torso.pelvis.rotation.set(0, 0, 0);
    rig.torso.spine.rotation.set(0, 0, 0);
    rig.torso.chest.rotation.set(0, 0, 0);
    rig.headAnchor.rotation.set(0, 0, 0);
    for (const b of boneBindings) {
      b.threeBone.position.set(b.basePos[0], b.basePos[1], b.basePos[2]);
      b.threeBone.rotation.set(0, 0, 0);
    }
    syncRigSocketHierarchies(rig);
  };

  const bakeMotionClip = (
    clipName: string,
    animId: AnimationId,
    duration: number,
    steps: number,
    forceFk = false,
  ): void => {
    const times: number[] = [];
    const dt = duration / steps;
    const ikState = createIkRuntimeState();

    const torsoTrans: number[] = [];
    const torsoRots: number[] = [];
    const headTrans: number[] = [];
    const headRots: number[] = [];
    const boneTrans = boneBindings.map(() => [] as number[]);
    const boneRots = boneBindings.map(() => [] as number[]);
    const headVec = new THREE.Vector3();

    resetRigPose();
    for (let s = 0; s <= steps; s += 1) {
      const t = Math.min(duration, s * dt);
      times.push(t);

      if (useIk && !forceFk) {
        evaluateAndApplyAnimation('ik', animId, t, dt, rig, ikState);
      } else {
        evaluateAndApplyAnimation('fk', animId, t, dt, rig, ikState);
      }

      if (torsoRigEntry) {
        torsoTrans.push(rig.pelvisAnchor.position.x, rig.pelvisAnchor.position.y, rig.pelvisAnchor.position.z);
        const pq = normalizeQuat([
          rig.pelvisAnchor.quaternion.x,
          rig.pelvisAnchor.quaternion.y,
          rig.pelvisAnchor.quaternion.z,
          rig.pelvisAnchor.quaternion.w,
        ]);
        torsoRots.push(pq[0], pq[1], pq[2], pq[3]);
      }

      if (headEntry) {
        headVec.copy(rig.headAnchor.position).applyQuaternion(rig.chestAnchor.quaternion).add(rig.chestAnchor.position);
        headTrans.push(headVec.x, headVec.y, headVec.z);
        const cq = normalizeQuat([
          rig.chestAnchor.quaternion.x,
          rig.chestAnchor.quaternion.y,
          rig.chestAnchor.quaternion.z,
          rig.chestAnchor.quaternion.w,
        ]);
        const hq = normalizeQuat([
          rig.headAnchor.quaternion.x,
          rig.headAnchor.quaternion.y,
          rig.headAnchor.quaternion.z,
          rig.headAnchor.quaternion.w,
        ]);
        const rq = mulQuat(mulQuat(cq, hq), headEntry.baseQuat);
        headRots.push(rq[0], rq[1], rq[2], rq[3]);
      }

      for (let bi = 0; bi < boneBindings.length; bi += 1) {
        const b = boneBindings[bi]!.threeBone;
        boneTrans[bi]!.push(b.position.x, b.position.y, b.position.z);
        const q = normalizeQuat([b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]);
        boneRots[bi]!.push(q[0], q[1], q[2], q[3]);
      }
    }

    const tracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
    if (torsoRigEntry) {
      tracks.push({ node: torsoRigEntry.nodeIndex, path: 'translation', values: torsoTrans });
      tracks.push({ node: torsoRigEntry.nodeIndex, path: 'rotation', values: torsoRots });
    }
    if (headEntry) {
      tracks.push({ node: headEntry.nodeIndex, path: 'translation', values: headTrans });
      tracks.push({ node: headEntry.nodeIndex, path: 'rotation', values: headRots });
    }
    for (let bi = 0; bi < boneBindings.length; bi += 1) {
      const binding = boneBindings[bi]!;
      const target = binding.gltfNodeIndex;
      const tVals = boneTrans[bi]!;
      let movedPos = false;
      for (let k = 0; k < tVals.length; k += 3) {
        if (
          Math.abs((tVals[k] ?? 0) - binding.basePos[0]) > 1e-4 ||
          Math.abs((tVals[k + 1] ?? 0) - binding.basePos[1]) > 1e-4 ||
          Math.abs((tVals[k + 2] ?? 0) - binding.basePos[2]) > 1e-4
        ) {
          movedPos = true;
          break;
        }
      }
      if (movedPos) tracks.push({ node: target, path: 'translation', values: tVals });

      const rVals = boneRots[bi]!;
      let movedRot = false;
      for (let k = 0; k < rVals.length; k += 4) {
        if (Math.abs((rVals[k + 3] ?? 1) - 1) > 1e-4) {
          movedRot = true;
          break;
        }
      }
      if (movedRot) tracks.push({ node: target, path: 'rotation', values: rVals });
    }
    addClip(clipName, times, tracks);
  };

  bakeMotionClip('Caminhar', 'caminhar', 1.2, 12);
  bakeMotionClip('Correr', 'correr', 0.84, 12);
  bakeMotionClip('Respirar', 'parado', 2.4, 8);

  // Piscar: piscada rápida de visor/ponto:olho combinada com respiração sutil da cabeça
  const blinkTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
  if (headEntry) {
    const qNorm = headEntry.baseQuat;
    const qDip = mulQuat(headEntry.baseQuat, eulerXyzToQuat([0.045, 0, 0]));
    blinkTracks.push({
      node: headEntry.nodeIndex,
      path: 'rotation',
      values: [...qNorm, ...qNorm, ...qDip, ...qNorm, ...qNorm],
    });
    const s0 = headEntry.baseScale;
    blinkTracks.push({
      node: headEntry.nodeIndex,
      path: 'scale',
      values: [...s0, ...s0, s0[0] * 1.01, s0[1] * 0.96, s0[2], ...s0, ...s0],
    });
  }
  if (eyeNodeIndex !== undefined) {
    blinkTracks.push({
      node: eyeNodeIndex,
      path: 'scale',
      values: [1, 1, 1, 1, 1, 1, 1, 0.08, 1, 1, 1, 1, 1, 1, 1],
    });
  }
  addClip('Piscar', [0, 1.4, 1.52, 1.66, 3.2], blinkTracks);

  bakeMotionClip('Combate', 'combate', 1.2, 12);
  if (caps.hasFirearm) bakeMotionClip('Disparar', 'disparar', 1.0, 10);
  if (caps.hasTailAttack) bakeMotionClip('AtaqueFerrao', 'ataque_cauda', 1.1, 12);
  if (caps.canFly) bakeMotionClip('Voo', 'voo', 1.4, 12);
  if (rig.context.locomotionProfile === 'aquatico' || rig.context.locomotionProfile === 'cobra') {
    bakeMotionClip('Nado', 'caminhar', 1.2, 12);
  }
}

function encode(writer: Writer, rootNodes: number[], sceneExtras: Record<string, unknown>): Uint8Array {
  align4(writer);
  const bin = new Uint8Array(writer.byteLength);
  let offset = 0;
  for (const chunk of writer.chunks) {
    bin.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const json = {
    asset: { version: '2.0', generator: 'RoboCraft 0.3' },
    scene: 0,
    scenes: [{ name: 'robocraft', nodes: rootNodes, extras: sceneExtras }],
    nodes: writer.nodes,
    meshes: writer.meshes,
    materials: writer.materials,
    ...(writer.skins.length > 0 ? { skins: writer.skins } : {}),
    ...(writer.animations.length > 0 ? { animations: writer.animations } : {}),
    ...(writer.images.length > 0
      ? { images: writer.images, textures: writer.textureList, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] }
      : {}),
    ...(writer.extensions.size > 0 ? { extensionsUsed: [...writer.extensions].sort() } : {}),
    accessors: writer.accessors,
    bufferViews: writer.bufferViews,
    buffers: [{ byteLength: bin.byteLength }],
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jsonPad > 0) {
    const padded = new Uint8Array(jsonBytes.byteLength + jsonPad).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonBytes.byteLength + 8 + bin.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(jsonBytes, 20);
  const binStart = 20 + jsonBytes.byteLength;
  view.setUint32(binStart, bin.byteLength, true);
  view.setUint32(binStart + 4, 0x004e4942, true); // "BIN\0"
  out.set(bin, binStart + 8);
  return out;
}

function createWriter(
  finish: Finish,
  options: GlbOptions,
  pbr: PbrConfig = DEFAULT_PBR_CONFIG,
  paintPattern: PaintPattern = 'solido',
): Writer {
  return {
    chunks: [],
    byteLength: 0,
    bufferViews: [],
    accessors: [],
    meshes: [],
    nodes: [],
    skins: [],
    animations: [],
    materials: [],
    materialIndex: new Map(),
    finish,
    pbr,
    paintPattern,
    textures: options.texturas ?? true,
    images: [],
    textureList: [],
    extensions: new Set(),
    optimizeMesh: options.otimizarMalha ?? true,
    subdivideLevel: options.subdividir ?? 0,
  };
}

/**
 * Robô inteiro: raiz "robo:<nome>" -> "chassi" (armação), pernas e nó articulado "rig:tronco" ->
 * ("encaixe:tronco", "rig:chest", "rig:dorsal", "rig:caudal"), esqueleto anatômico multi-osso
 * (skins + JOINTS_0/WEIGHTS_0 + inverseBindMatrices) e animações glTF 2.0 amostradas dos motores FK/IK.
 */
export function exportRobotGlb(robot: Robot, options: GlbOptions = {}): Uint8Array {
  const writer = createWriter(
    robot.appearance.acabamento,
    options,
    robot.appearance.pbr,
    robot.appearance.padraoPintura,
  );
  const rootChildren: number[] = [];
  const torsoRigChildren: number[] = [];
  const jointNodes: number[] = [];
  const ibmList: Float32Array[] = [];
  const boneBindings: GlbBoneBinding[] = [];
  const slotNodeMap = new Map<SlotId, RigNodeEntry>();

  const rigCtx = resolveRobotAnimationProfile(robot);
  const custom = robot.appearance.personalizacao;
  const locomotion = effectiveLegLocomotion(custom);
  const bodyPlan = custom.tronco.plano;
  const segmentCount = custom.tronco.segmentosColuna;
  const horizontalPlan = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';

  // Joint 0: chassi (armação interna)
  const frameMesh = addMesh(writer, 'chassi', { junta: robot.frame }, robot.framePalette, undefined, 0);
  const frameNode: GltfNode = { name: 'chassi' };
  if (frameMesh !== undefined) {
    frameNode.mesh = frameMesh;
    frameNode.skin = 0;
  }
  writer.nodes.push(frameNode);
  const frameIdx = writer.nodes.length - 1;
  rootChildren.push(frameIdx);
  jointNodes.push(frameIdx);
  pushIdentityIbm(ibmList);

  const torsoPlaced = robot.parts.find((p) => p.slot === 'tronco');
  const torsoPos: Vec3 = torsoPlaced?.socket ?? [0, 0.9, 0];
  const torsoScale: Vec3 = torsoPlaced?.scale ?? [1, 1, 1];

  // Espelho headless fiel à hierarquia de viewport.ts para inverseBindMatrices e amostragem FK/IK
  const simRoot = new THREE.Group();
  const pelvisAnchor = new THREE.Group();
  pelvisAnchor.position.set(torsoPos[0], torsoPos[1], torsoPos[2]);
  simRoot.add(pelvisAnchor);

  const chestRelY = horizontalPlan ? 0.14 * torsoScale[1] : 0.24 * torsoScale[1];
  const chestRelZ =
    bodyPlan === 'centopeia'
      ? (((Math.max(3, Math.min(7, segmentCount)) - 1) * 0.22) / 2) * torsoScale[2]
      : horizontalPlan
        ? 0.16 * torsoScale[2]
        : 0;
  const chestPos: Vec3 = [0, chestRelY, chestRelZ];
  const chestWorld: Vec3 = [torsoPos[0], torsoPos[1] + chestRelY, torsoPos[2] + chestRelZ];
  const chestAnchor = new THREE.Group();
  chestAnchor.position.set(chestPos[0], chestPos[1], chestPos[2]);
  pelvisAnchor.add(chestAnchor);

  const invSX = 1 / Math.max(0.25, Math.abs(torsoScale[0]));
  const invSY = 1 / Math.max(0.25, Math.abs(torsoScale[1]));
  const invSZ = 1 / Math.max(0.25, Math.abs(torsoScale[2]));
  const worldToTorsoLocal = (world: Vec3): Vec3 => [
    (world[0] - torsoPos[0]) * invSX,
    (world[1] - torsoPos[1]) * invSY,
    (world[2] - torsoPos[2]) * invSZ,
  ];

  const backAttachRef = robot.attachments.find((a) => a.id === 'backPod');
  const wingsAttachRef = robot.attachments.find((a) => a.id === 'wings');
  const dorsalAttachRef = backAttachRef ?? wingsAttachRef;
  const acessorioPartRef = robot.parts.find((p) => p.slot === 'acessorio');
  const tailAttachRef = robot.attachments.find((a) => a.id === 'tail');

  const dorsalWorld: Vec3 = dorsalAttachRef
    ? dorsalAttachRef.position
    : acessorioPartRef
      ? acessorioPartRef.socket
      : chestWorld;
  const dorsalRelPelvis: Vec3 = [
    dorsalWorld[0] - torsoPos[0],
    dorsalWorld[1] - torsoPos[1],
    dorsalWorld[2] - torsoPos[2],
  ];
  const dorsalAnchor = new THREE.Group();
  dorsalAnchor.position.set(dorsalRelPelvis[0], dorsalRelPelvis[1], dorsalRelPelvis[2]);
  pelvisAnchor.add(dorsalAnchor);

  const caudalWorld: Vec3 = tailAttachRef
    ? tailAttachRef.position
    : [torsoPos[0], torsoPos[1], torsoPos[2] - 0.14 * torsoScale[2]];
  const caudalRelPelvis: Vec3 = [
    caudalWorld[0] - torsoPos[0],
    caudalWorld[1] - torsoPos[1],
    caudalWorld[2] - torsoPos[2],
  ];
  const caudalAnchor = new THREE.Group();
  caudalAnchor.position.set(caudalRelPelvis[0], caudalRelPelvis[1], caudalRelPelvis[2]);
  pelvisAnchor.add(caudalAnchor);

  const headPlaced = robot.parts.find((p) => p.slot === 'cabeca');
  const headSocket: Vec3 = headPlaced?.socket ?? [0, torsoPos[1] + 0.5, 0];
  const headRelChest: Vec3 = [
    headSocket[0] - chestWorld[0],
    headSocket[1] - chestWorld[1],
    headSocket[2] - chestWorld[2],
  ];
  const headAnchor = new THREE.Group();
  headAnchor.position.set(headRelChest[0], headRelChest[1], headRelChest[2]);
  chestAnchor.add(headAnchor);

  const torsoBones = createTorsoBones(bodyPlan, segmentCount, {
    cervical: worldToTorsoLocal(headSocket),
    dorsal: worldToTorsoLocal(dorsalWorld),
    caudal: tailAttachRef ? worldToTorsoLocal(tailAttachRef.position) : worldToTorsoLocal(caudalWorld),
  });

  const createBoneHolder = (
    parentAnchor: THREE.Group,
    pos: Vec3,
    rot: Vec3,
    scale: Vec3,
    name: string,
    boneRoot?: THREE.Object3D,
  ): THREE.Group => {
    const holder = new THREE.Group();
    holder.name = `rig_holder:${name}`;
    holder.position.set(pos[0], pos[1], pos[2]);
    holder.rotation.set(rot[0], rot[1], rot[2]);
    holder.scale.set(scale[0], scale[1], scale[2]);
    if (boneRoot) holder.add(boneRoot);
    parentAnchor.add(holder);
    return holder;
  };

  let torsoRigIdx: number | undefined;
  let torsoRigEntry: RigNodeEntry | undefined;

  if (torsoPlaced) {
    writer.nodes.push({ name: 'rig:tronco', translation: [...torsoPos], children: [] });
    torsoRigIdx = writer.nodes.length - 1;
    rootChildren.push(torsoRigIdx);
    torsoRigEntry = { nodeIndex: torsoRigIdx, basePos: torsoPos, baseQuat: [0, 0, 0, 1], baseScale: [1, 1, 1] };
  }

  const UPPER_SLOTS = new Set<SlotId>(['tronco', 'cabeca', 'bracoDireito', 'bracoEsquerdo', 'acessorio']);
  let eyeNodeIndex: number | undefined;
  const brokenSlots = new Set<SlotId>(robot.appearance.pecasQuebradas);
  const hasChestBadge =
    writer.textures &&
    !horizontalPlan &&
    (robot.appearance.decalque !== 'nenhum' || robot.appearance.numeroPeito !== '');

  let armLBones: ReturnType<typeof createArmBones> | undefined;
  let armRBones: ReturnType<typeof createArmBones> | undefined;
  let legLBones: ReturnType<typeof createLegBones> | undefined;
  let legRBones: ReturnType<typeof createLegBones> | undefined;
  let legHolderL: THREE.Group | undefined;
  let legHolderR: THREE.Group | undefined;
  let legScaleL: Vec3 | undefined;
  let legScaleR: Vec3 | undefined;
  let tailBones: ReturnType<typeof createTailBones> | undefined;
  let wingBones: ReturnType<typeof createWingBones> | undefined;

  for (const placed of robot.parts) {
    const slot = placed.slot;
    const rigidJointIdx = jointNodes.length;
    const subBaseOffset = rigidJointIdx + 1;
    const isUpper = torsoRigIdx !== undefined && UPPER_SLOTS.has(slot);

    // Posição no grafo glTF (diretamente relativa a rig:tronco para UPPER_SLOTS)
    const gltfLocalPos: Vec3 = isUpper
      ? [placed.socket[0] - torsoPos[0], placed.socket[1] - torsoPos[1], placed.socket[2] - torsoPos[2]]
      : [...placed.socket];

    // Posição na árvore cinemática Three.js espelhando viewport.ts
    let simLocalPos: Vec3 = [placed.socket[0] - torsoPos[0], placed.socket[1] - torsoPos[1], placed.socket[2] - torsoPos[2]];
    let simParentAnchor = torsoRigIdx !== undefined ? pelvisAnchor : simRoot;
    if (slot === 'cabeca') {
      simLocalPos = [0, 0, 0];
      simParentAnchor = chestAnchor;
    } else if (slot === 'bracoEsquerdo' || slot === 'bracoDireito') {
      simLocalPos = [placed.socket[0] - chestWorld[0], placed.socket[1] - chestWorld[1], placed.socket[2] - chestWorld[2]];
      simParentAnchor = chestAnchor;
    } else if (slot === 'acessorio') {
      simLocalPos = [placed.socket[0] - dorsalWorld[0], placed.socket[1] - dorsalWorld[1], placed.socket[2] - dorsalWorld[2]];
      simParentAnchor = dorsalAnchor;
    }

    let subSkeleton: THREE.Skeleton | undefined;
    let skinSpec: SkinBindSpec | undefined;

    if (slot === 'tronco') {
      createBoneHolder(simParentAnchor, simLocalPos, placed.rotation, placed.scale, slot, torsoBones.root);
      subSkeleton = torsoBones.skeleton;
      skinSpec = {
        baseJointOffset: subBaseOffset,
        boneCount: torsoBones.skeleton.bones.length,
        compute: (pos) => computeTorsoSkinWeights(pos, bodyPlan, segmentCount),
      };
    } else if (slot === 'bracoEsquerdo' || slot === 'bracoDireito') {
      const isLeft = slot === 'bracoEsquerdo';
      const armMode = isLeft ? rigCtx.leftArmMode : rigCtx.rightArmMode;
      const bones = createArmBones(isLeft ? 'esquerda' : 'direita', armMode);
      if (isLeft) armLBones = bones;
      else armRBones = bones;
      createBoneHolder(simParentAnchor, simLocalPos, placed.rotation, placed.scale, slot, bones.root);
      subSkeleton = bones.skeleton;
      skinSpec = {
        baseJointOffset: subBaseOffset,
        boneCount: bones.skeleton.bones.length,
        compute: (pos) => computeArmSkinWeights(pos, armMode),
      };
    } else if (slot === 'pernaEsquerda' || slot === 'pernaDireita') {
      const isLeft = slot === 'pernaEsquerda';
      const sideSign: 1 | -1 = isLeft ? 1 : -1;
      const allPos = mergeRegionPositions(placed.part.regions);
      const bounds = computePositionsBounds(allPos, sideSign);
      const bones = createLegBones(isLeft ? 'esquerda' : 'direita', locomotion, bounds, segmentCount);
      const legHolder = createBoneHolder(simParentAnchor, simLocalPos, placed.rotation, placed.scale, slot, bones.root);
      if (isLeft) {
        legLBones = bones;
        legHolderL = legHolder;
        legScaleL = placed.scale;
      } else {
        legRBones = bones;
        legHolderR = legHolder;
        legScaleR = placed.scale;
      }
      subSkeleton = bones.skeleton;
      skinSpec = {
        baseJointOffset: subBaseOffset,
        boneCount: bones.skeleton.bones.length,
        compute: (pos, region) => computeLegSkinWeights(pos, locomotion, bounds, segmentCount, sideSign, region),
      };
    } else if (slot === 'acessorio' && Object.keys(placed.part.regions).length > 0) {
      const backKind = MOTIFS[placed.part.recipe.familia].costas;
      const isClassicScorpion = backKind === 'cauda_escorpiao';
      const isClassicTail = backKind === 'cauda' || isClassicScorpion;
      const isClassicWings =
        backKind === 'asas_inseto' || backKind === 'asas_ave' || backKind === 'asas_morcego' || backKind === 'asas_dragao';
      if (isClassicTail && !tailBones) {
        const allPos = mergeRegionPositions(placed.part.regions);
        const { maxLength, tipDir, anchors } = computeTailSkinWeights(allPos, isClassicScorpion);
        const tBones = createTailBones(maxLength, tipDir, anchors);
        tailBones = tBones;
        createBoneHolder(simParentAnchor, simLocalPos, placed.rotation, placed.scale, 'acessorio_tail', tBones.root);
        subSkeleton = tBones.skeleton;
        skinSpec = {
          baseJointOffset: subBaseOffset,
          boneCount: tBones.skeleton.bones.length,
          compute: (pos) => computeTailSkinWeights(pos, isClassicScorpion).weights,
        };
      } else if (isClassicWings && !wingBones) {
        const wBones = createWingBones();
        wingBones = wBones;
        createBoneHolder(simParentAnchor, simLocalPos, placed.rotation, placed.scale, 'acessorio_wings', wBones.root);
        subSkeleton = wBones.skeleton;
        skinSpec = {
          baseJointOffset: subBaseOffset,
          boneCount: wBones.skeleton.bones.length,
          compute: (pos) => computeWingSkinWeights(pos),
        };
      }
    }

    const localQuat = eulerXyzToQuat(placed.rotation);
    const { nodeIndex, eyeNodeIndex: foundEye } = partNode(
      writer,
      `encaixe:${slot}`,
      gltfLocalPos,
      placed.part,
      placed.palette,
      placed.scale,
      placed.rotation,
      slot,
      rigidJointIdx,
      0,
      brokenSlots.has(slot),
      skinSpec,
    );

    if (foundEye !== undefined) eyeNodeIndex = foundEye;
    if (slot === 'tronco' && hasChestBadge) {
      const badgeIdx = addChestBadgeNode(
        writer,
        robot.appearance.decalque,
        robot.appearance.numeroPeito,
        placed.palette.placa,
        placed.palette.acento,
        rigidJointIdx,
        0,
        placed.scale,
      );
      const torsoNode = writer.nodes[nodeIndex];
      if (torsoNode) {
        torsoNode.children = [...(torsoNode.children ?? []), badgeIdx];
      }
    }

    if (isUpper) torsoRigChildren.push(nodeIndex);
    else rootChildren.push(nodeIndex);
    jointNodes.push(nodeIndex);
    pushIdentityIbm(ibmList);

    if (subSkeleton && subSkeleton.bones.length > 0) {
      const subRootBone = subSkeleton.bones[0]!;
      const savedParent = subRootBone.parent;
      const bindHost = new THREE.Group();
      bindHost.add(subRootBone);
      const boneRootNodes = appendThreeSkeleton(writer, subSkeleton, jointNodes, boneBindings, ibmList, bindHost);
      if (savedParent) savedParent.add(subRootBone);
      const pNode = writer.nodes[nodeIndex];
      if (pNode && boneRootNodes.length > 0) {
        pNode.children = [...(pNode.children ?? []), ...boneRootNodes];
      }
    }

    slotNodeMap.set(slot, {
      nodeIndex,
      basePos: gltfLocalPos,
      baseQuat: localQuat,
      baseScale: placed.scale,
    });
  }

  for (const attach of robot.attachments) {
    const rigidJointIdx = jointNodes.length;
    const subBaseOffset = rigidJointIdx + 1;
    const isTail = attach.id === 'tail';
    const refWorld = isTail ? caudalWorld : dorsalWorld;
    const simParentAnchor = torsoRigIdx !== undefined ? (isTail ? caudalAnchor : dorsalAnchor) : simRoot;
    const simLocalPos: Vec3 = torsoRigIdx !== undefined
      ? [attach.position[0] - refWorld[0], attach.position[1] - refWorld[1], attach.position[2] - refWorld[2]]
      : [...attach.position];
    const gltfLocalPos: Vec3 = torsoRigIdx !== undefined
      ? [attach.position[0] - torsoPos[0], attach.position[1] - torsoPos[1], attach.position[2] - torsoPos[2]]
      : [...attach.position];

    let subSkeleton: THREE.Skeleton | undefined;
    let skinSpec: SkinBindSpec | undefined;

    if (attach.id === 'tail' && !tailBones) {
      const isScorpionTail = custom.cauda.tipo === 'escorpiao';
      const allPos = mergeRegionPositions(attach.regions);
      const { maxLength, tipDir, anchors } = computeTailSkinWeights(allPos, isScorpionTail);
      const tBones = createTailBones(maxLength, tipDir, anchors);
      tailBones = tBones;
      createBoneHolder(simParentAnchor, simLocalPos, attach.rotation, attach.scale, 'tail', tBones.root);
      subSkeleton = tBones.skeleton;
      skinSpec = {
        baseJointOffset: subBaseOffset,
        boneCount: tBones.skeleton.bones.length,
        compute: (pos) => computeTailSkinWeights(pos, isScorpionTail).weights,
      };
    } else if (attach.id === 'wings' && !wingBones) {
      const wBones = createWingBones();
      wingBones = wBones;
      createBoneHolder(simParentAnchor, simLocalPos, attach.rotation, attach.scale, 'wings', wBones.root);
      subSkeleton = wBones.skeleton;
      skinSpec = {
        baseJointOffset: subBaseOffset,
        boneCount: wBones.skeleton.bones.length,
        compute: (pos) => computeWingSkinWeights(pos),
      };
    }

    const mesh = addMesh(writer, `anexo:${attach.id}`, attach.regions, attach.palette, 'tronco', rigidJointIdx, skinSpec);
    const hasRot = attach.rotation.some((v) => Math.abs(v) > 1e-6);

    const node: GltfNode = {
      name: `anexo:${attach.id}`,
      translation: [...gltfLocalPos],
      ...(hasRot ? { rotation: eulerXyzToQuat(attach.rotation) } : {}),
      ...(attach.scale.some((v) => Math.abs(v - 1) > 1e-9) ? { scale: [...attach.scale] } : {}),
      extras: { socket: attach.socketId, triangulos: attach.triangleCount },
    };
    if (mesh !== undefined) {
      node.mesh = mesh;
      node.skin = 0;
    }
    writer.nodes.push(node);
    const attachIdx = writer.nodes.length - 1;
    if (torsoRigIdx !== undefined) torsoRigChildren.push(attachIdx);
    else rootChildren.push(attachIdx);
    jointNodes.push(attachIdx);
    pushIdentityIbm(ibmList);

    if (subSkeleton && subSkeleton.bones.length > 0) {
      const subRootBone = subSkeleton.bones[0]!;
      const savedParent = subRootBone.parent;
      const bindHost = new THREE.Group();
      bindHost.add(subRootBone);
      const boneRootNodes = appendThreeSkeleton(writer, subSkeleton, jointNodes, boneBindings, ibmList, bindHost);
      if (savedParent) savedParent.add(subRootBone);
      if (boneRootNodes.length > 0) {
        node.children = [...(node.children ?? []), ...boneRootNodes];
      }
    }
  }

  if (torsoRigIdx !== undefined) {
    const rigNode = writer.nodes[torsoRigIdx];
    if (rigNode) rigNode.children = torsoRigChildren;
  }

  // Nó raiz do robô (também raiz do esqueleto anatômico)
  writer.nodes.push({
    name: `robo:${robot.recipe.nome}`,
    children: rootChildren,
    extras: { receita: robot.recipe, hash: robot.hash, triangulos: robot.triangleCount },
  });
  const rootIdx = writer.nodes.length - 1;

  const ibm = new Float32Array(jointNodes.length * 16);
  for (let j = 0; j < jointNodes.length; j += 1) {
    ibm.set(ibmList[j]!, j * 16);
  }
  const ibmAccessor = addFloatAccessor(writer, ibm, 'MAT4', jointNodes.length, false);
  writer.skins.push({
    name: 'esqueleto',
    skeleton: rootIdx,
    joints: jointNodes,
    inverseBindMatrices: ibmAccessor,
  });

  // Monta CharacterRig sintético idêntico ao viewport para amostrar curvas reais FK/IK
  simRoot.updateMatrixWorld(true);
  const restPelvisInv = new THREE.Matrix4().copy(pelvisAnchor.matrixWorld).invert();
  const extractLegRoots = (bones?: ReturnType<typeof createLegBones>): readonly THREE.Vector3[] | undefined => {
    if (!bones?.multiLegs || bones.multiLegs.length === 0) return undefined;
    const v = new THREE.Vector3();
    return bones.multiLegs.map((lb) => {
      lb.getWorldPosition(v);
      return v.clone().applyMatrix4(restPelvisInv);
    });
  };
  const effLeft = rigCtx.leftArmMode;
  const effRight = rigCtx.rightArmMode;
  const leftHasFingers = effLeft === 'padrao' || effLeft === 'membro';
  const rightHasFingers = effRight === 'padrao' || effRight === 'membro';
  const fingerBoneCount = (armLBones && leftHasFingers ? 5 : 0) + (armRBones && rightHasFingers ? 5 : 0);
  const pawBoneCount =
    (legLBones ? 2 : 0) + (legRBones ? 2 : 0) + (armLBones && effLeft === 'pata' ? 2 : 0) + (armRBones && effRight === 'pata' ? 2 : 0);

  const charRig: CharacterRig = {
    root: simRoot,
    pelvisAnchor,
    chestAnchor,
    dorsalAnchor,
    caudalAnchor,
    headAnchor,
    dimensions: {
      torsoRadius: 0.16,
      torsoWidth: 0.22,
      torsoDepth: 0.2,
      headRadius: 0.15,
      headHeight: 0.22,
      headSnoutOffset: 0.08,
      armRadiusL: 0.08,
      armRadiusR: 0.08,
      weaponReachL: 0.6,
      weaponReachR: 0.6,
      legRadius: 0.08,
      wingSpan: 0.45,
      hasBackPod: robot.attachments.some((a) => a.id === 'backPod'),
      backPodRadius: 0.12,
      hasTail: Boolean(tailBones),
    },
    torso: torsoBones,
    ...(armLBones ? { armL: armLBones } : {}),
    ...(armRBones ? { armR: armRBones } : {}),
    ...(legLBones ? { legL: legLBones } : {}),
    ...(legRBones ? { legR: legRBones } : {}),
    ...(tailBones ? { tail: tailBones } : {}),
    ...(wingBones ? { wings: wingBones } : {}),
    boneCount: 2 + boneBindings.length,
    fingerBoneCount,
    tailBoneCount: tailBones ? 5 : 0,
    pawBoneCount,
    helperGroup: new THREE.Group(),
    context: rigCtx,
    availableAnimations: [],
    basePelvisPos: new THREE.Vector3(torsoPos[0], torsoPos[1], torsoPos[2]),
    baseChestPos: new THREE.Vector3(chestPos[0], chestPos[1], chestPos[2]),
    baseDorsalPos: new THREE.Vector3(dorsalRelPelvis[0], dorsalRelPelvis[1], dorsalRelPelvis[2]),
    baseCaudalPos: new THREE.Vector3(caudalRelPelvis[0], caudalRelPelvis[1], caudalRelPelvis[2]),
    baseHeadRelChest: new THREE.Vector3(headRelChest[0], headRelChest[1], headRelChest[2]),
    muzzleLocalL: new THREE.Vector3(0, -0.14, 0.14),
    muzzleLocalR: new THREE.Vector3(0, -0.14, 0.14),
    dorsalMuzzleLocal: new THREE.Vector3(0, 0.42, 0.28),
    socketSync: {
      restChestInv: new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.chest.matrixWorld).invert(),
      restDorsalInv: new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.dorsalSocket.matrixWorld).invert(),
      restCaudalInv: new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.caudalSocket.matrixWorld).invert(),
      torsoScale,
      legScaleL,
      legScaleR,
      legHolderL,
      legHolderR,
      ...(torsoBones.segments
        ? {
            restSegmentsInv: torsoBones.segments.map((sb) =>
              new THREE.Matrix4().copy(restPelvisInv).multiply(sb.matrixWorld).invert(),
            ),
          }
        : {}),
      ...(extractLegRoots(legLBones) ? { restLegRootPelvisL: extractLegRoots(legLBones) } : {}),
      ...(extractLegRoots(legRBones) ? { restLegRootPelvisR: extractLegRoots(legRBones) } : {}),
    },
  };

  const caps = detectGlbCapabilities(robot);
  buildRobotAnimationsFromEngine(writer, {
    rig: charRig,
    torsoRigEntry,
    headEntry: slotNodeMap.get('cabeca'),
    boneBindings,
    eyeNodeIndex,
    caps,
  });

  return encode(writer, [rootIdx], { formato: 'robocraft-robo', versao: 3 });
}

/** Uma peça sozinha, na origem do encaixe, nas cores de fábrica da família. É o arquivo que o catálogo e o drop usam. */
export function exportPartGlb(
  part: GeneratedPart,
  palette: Palette = MOTIFS[part.recipe.familia].paleta,
  finish: Finish = 'acetinado',
  options: GlbOptions = {},
): Uint8Array {
  const writer = createWriter(finish, options);
  const { nodeIndex: root } = partNode(writer, `peca:${part.recipe.modelo}`, [0, 0, 0], part, palette);
  return encode(writer, [root], { formato: 'robocraft-peca', versao: 3 });
}

export interface ParsedGlb {
  readonly json: {
    readonly nodes: readonly GltfNode[];
    readonly meshes: readonly {
      readonly name: string;
      readonly primitives: readonly { readonly attributes: Readonly<Record<string, number>>; readonly indices: number; readonly material: number }[];
    }[];
    readonly accessors: readonly { count: number; type?: string; componentType?: number }[];
    readonly materials: readonly { name: string }[];
    readonly skins?: readonly GltfSkin[];
    readonly animations?: readonly GltfAnimation[];
  };
  readonly bin: Uint8Array;
}

/** Leitor mínimo, usado nos testes para provar que o arquivo é válido. */
export function parseGlb(bytes: Uint8Array): ParsedGlb {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Não é um GLB: assinatura glTF ausente.');
  if (view.getUint32(8, true) !== bytes.byteLength) throw new Error('Tamanho do GLB não bate com o cabeçalho.');
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a) throw new Error('Primeiro bloco do GLB não é JSON.');
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as ParsedGlb['json'];
  const binStart = 20 + jsonLength;
  const binLength = view.getUint32(binStart, true);
  if (view.getUint32(binStart + 4, true) !== 0x004e4942) throw new Error('Segundo bloco do GLB não é BIN.');
  return { json, bin: bytes.subarray(binStart + 8, binStart + 8 + binLength) };
}
