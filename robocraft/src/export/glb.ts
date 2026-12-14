// Gravador GLB 2.0 enxuto, sem Three.js: roda em Node e no navegador.
// Cada encaixe vira um nó com a peça; cada ponto nomeado vira um nó vazio "ponto:<id>",
// com a direção em extras. A receita vai em extras do nó raiz, para reimportar.
// Inclui esqueleto rígido (skins + JOINTS_0/WEIGHTS_0 com peso 1 por peça) e animações glTF 2.0
// (Caminhar, Respirar, Piscar) conforme RetroCraft Fase 4, além dos padrões de pintura da Fase 3.

import { encodePngRgba } from '../core/encoding/png.ts';
import { bakeChestBadgeRgba, type PaintPattern } from '../core/materials/atlas.ts';
import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS } from '../core/materials/recipes.ts';
import { finishPbr, type Finish } from '../model/appearance.ts';
import { findModel } from '../model/catalog.ts';
import { MATERIAL_REGIONS, type GeneratedPart, type MaterialRegion, type MeshData, type NamedPoint, type Palette, type SlotId, type Vec3 } from '../model/contract.ts';
import { effectiveArmMode, effectiveLegLocomotion } from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import { DEFAULT_PBR_CONFIG, resolveEffectivePbr, type PbrConfig } from '../model/pbr-material.ts';
import type { Robot } from '../generators/robot.ts';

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

function conjugateQuat(q: readonly [number, number, number, number]): [number, number, number, number] {
  return [-q[0], -q[1], -q[2], q[3]];
}

function rotateVecByQuat(v: Vec3, q: readonly [number, number, number, number]): Vec3 {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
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

function addMesh(
  writer: Writer,
  name: string,
  regions: Partial<Record<MaterialRegion, MeshData>>,
  palette: Palette,
  slot?: SlotId,
  rigidJointIndex?: number,
): number | undefined {
  const primitives: Writer['meshes'][number]['primitives'] = [];
  MATERIAL_REGIONS.forEach((region) => {
    const mesh = regions[region];
    if (!mesh || mesh.indices.length === 0) return;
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

    // Esqueleto rígido (RetroCraft Fase 4): peso 1.0 no joint da própria peça.
    if (rigidJointIndex !== undefined) {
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
  const mesh = addMesh(writer, name, regions, palette, slot, rigidJointIndex);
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

function buildRobotAnimations(
  writer: Writer,
  slotNodeMap: ReadonlyMap<SlotId, RigNodeEntry>,
  torsoRig: RigNodeEntry | undefined,
  attachNodeMap: ReadonlyMap<string, RigNodeEntry>,
  caps: GlbAnimationCapabilities,
  eyeNodeIndex?: number,
): void {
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

  const rotKeys = (baseQ: readonly [number, number, number, number], deltas: readonly Vec3[]): number[] => {
    const out: number[] = [];
    for (const d of deltas) {
      const q = mulQuat(baseQ, eulerXyzToQuat(d));
      out.push(q[0], q[1], q[2], q[3]);
    }
    return out;
  };

  const posKeys = (basePos: Vec3, deltas: readonly Vec3[]): number[] => {
    const out: number[] = [];
    for (const d of deltas) {
      out.push(basePos[0] + d[0], basePos[1] + d[1], basePos[2] + d[2]);
    }
    return out;
  };

  const scaleKeys = (baseScale: Vec3, mults: readonly Vec3[]): number[] => {
    const out: number[] = [];
    for (const m of mults) {
      out.push(baseScale[0] * m[0], baseScale[1] * m[1], baseScale[2] * m[2]);
    }
    return out;
  };

  const torso = torsoRig ?? slotNodeMap.get('tronco');
  const head = slotNodeMap.get('cabeca');
  const armR = slotNodeMap.get('bracoDireito');
  const armL = slotNodeMap.get('bracoEsquerdo');
  const legR = slotNodeMap.get('pernaDireita');
  const legL = slotNodeMap.get('pernaEsquerda');
  const back = slotNodeMap.get('acessorio');
  const tailNode = attachNodeMap.get('tail');
  const wingsNode = attachNodeMap.get('wings');

  // 1. Caminhar (1.0s loop)
  const walkTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
  if (legR) {
    walkTracks.push({
      node: legR.nodeIndex,
      path: 'rotation',
      values: rotKeys(legR.baseQuat, [[0, 0, 0], [0.42, 0, 0], [0, 0, 0], [-0.42, 0, 0], [0, 0, 0]]),
    });
  }
  if (legL) {
    walkTracks.push({
      node: legL.nodeIndex,
      path: 'rotation',
      values: rotKeys(legL.baseQuat, [[0, 0, 0], [-0.42, 0, 0], [0, 0, 0], [0.42, 0, 0], [0, 0, 0]]),
    });
  }
  if (armR) {
    walkTracks.push({
      node: armR.nodeIndex,
      path: 'rotation',
      values: rotKeys(armR.baseQuat, [[0, 0, 0], [-0.32, 0, 0], [0, 0, 0], [0.32, 0, 0], [0, 0, 0]]),
    });
  }
  if (armL) {
    walkTracks.push({
      node: armL.nodeIndex,
      path: 'rotation',
      values: rotKeys(armL.baseQuat, [[0, 0, 0], [0.32, 0, 0], [0, 0, 0], [-0.32, 0, 0], [0, 0, 0]]),
    });
  }
  if (torso) {
    walkTracks.push({
      node: torso.nodeIndex,
      path: 'translation',
      values: posKeys(torso.basePos, [[0, 0, 0], [0, 0.028, 0], [0, 0, 0], [0, 0.028, 0], [0, 0, 0]]),
    });
    walkTracks.push({
      node: torso.nodeIndex,
      path: 'rotation',
      values: rotKeys(torso.baseQuat, [[0, 0, 0], [0, -0.07, 0], [0, 0, 0], [0, 0.07, 0], [0, 0, 0]]),
    });
  }
  if (head) {
    walkTracks.push({
      node: head.nodeIndex,
      path: 'rotation',
      values: rotKeys(head.baseQuat, [[0, 0, 0], [0, 0.04, 0], [0, 0, 0], [0, -0.04, 0], [0, 0, 0]]),
    });
  }
  addClip('Caminhar', [0, 0.25, 0.5, 0.75, 1.0], walkTracks);

  // 2. Respirar (2.4s loop)
  const breathTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
  if (torso) {
    breathTracks.push({
      node: torso.nodeIndex,
      path: 'translation',
      values: posKeys(torso.basePos, [[0, 0, 0], [0, 0.014, 0], [0, 0.022, 0], [0, 0.01, 0], [0, 0, 0]]),
    });
  }
  if (head) {
    breathTracks.push({
      node: head.nodeIndex,
      path: 'rotation',
      values: rotKeys(head.baseQuat, [[0, 0, 0], [-0.03, 0.05, 0], [0, 0, 0], [-0.02, -0.05, 0], [0, 0, 0]]),
    });
  }
  if (armR) {
    breathTracks.push({
      node: armR.nodeIndex,
      path: 'rotation',
      values: rotKeys(armR.baseQuat, [[0, 0, 0], [0, 0, -0.04], [0, 0, -0.06], [0, 0, -0.02], [0, 0, 0]]),
    });
  }
  if (armL) {
    breathTracks.push({
      node: armL.nodeIndex,
      path: 'rotation',
      values: rotKeys(armL.baseQuat, [[0, 0, 0], [0, 0, 0.04], [0, 0, 0.06], [0, 0, 0.02], [0, 0, 0]]),
    });
  }
  if (back) {
    breathTracks.push({
      node: back.nodeIndex,
      path: 'rotation',
      values: rotKeys(back.baseQuat, [[0, 0, 0], [0.02, 0, 0], [0.03, 0, 0], [0.015, 0, 0], [0, 0, 0]]),
    });
  }
  addClip('Respirar', [0, 0.6, 1.2, 1.8, 2.4], breathTracks);

  // 3. Piscar (3.2s loop com piscada rápida de visor/ponto:olho)
  const blinkTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
  if (head) {
    blinkTracks.push({
      node: head.nodeIndex,
      path: 'rotation',
      values: rotKeys(head.baseQuat, [[0, 0, 0], [0, 0, 0], [0.045, 0, 0], [0, 0, 0], [0, 0, 0]]),
    });
    blinkTracks.push({
      node: head.nodeIndex,
      path: 'scale',
      values: scaleKeys(head.baseScale, [[1, 1, 1], [1, 1, 1], [1.01, 0.96, 1], [1, 1, 1], [1, 1, 1]]),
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

  // 4. Combate (1.2s loop de golpes alternados com torção de tronco)
  const combatTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
  if (torso) {
    combatTracks.push({
      node: torso.nodeIndex,
      path: 'rotation',
      values: rotKeys(torso.baseQuat, [[0.06, -0.18, 0], [0.12, 0.24, 0], [0.05, 0.14, 0], [0.1, -0.22, 0], [0.06, -0.18, 0]]),
    });
  }
  if (armR) {
    combatTracks.push({
      node: armR.nodeIndex,
      path: 'rotation',
      values: rotKeys(armR.baseQuat, [[-0.35, 0, -0.1], [-1.35, 0.22, -0.18], [-0.45, 0, -0.08], [-0.85, -0.1, -0.12], [-0.35, 0, -0.1]]),
    });
  }
  if (armL) {
    combatTracks.push({
      node: armL.nodeIndex,
      path: 'rotation',
      values: rotKeys(armL.baseQuat, [[-0.55, 0, 0.12], [-0.35, -0.12, 0.16], [-1.25, -0.2, 0.14], [-0.4, 0, 0.1], [-0.55, 0, 0.12]]),
    });
  }
  if (head) {
    combatTracks.push({
      node: head.nodeIndex,
      path: 'rotation',
      values: rotKeys(head.baseQuat, [[-0.04, 0.14, 0], [-0.08, -0.18, 0], [-0.04, -0.1, 0], [-0.06, 0.16, 0], [-0.04, 0.14, 0]]),
    });
  }
  addClip('Combate', [0, 0.3, 0.6, 0.9, 1.2], combatTracks);

  // 5. Disparar (1.0s loop com mira e recuo quando há armas de fogo/dorsal/cabeça)
  if (caps.hasFirearm) {
    const fireTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
    if (torso) {
      fireTracks.push({
        node: torso.nodeIndex,
        path: 'rotation',
        values: rotKeys(torso.baseQuat, [[0.04, 0, 0], [-0.09, 0.04, 0], [0.03, 0, 0], [-0.08, -0.04, 0], [0.04, 0, 0]]),
      });
    }
    if (armR) {
      fireTracks.push({
        node: armR.nodeIndex,
        path: 'rotation',
        values: rotKeys(armR.baseQuat, [[-1.32, 0, -0.05], [-1.52, 0, -0.08], [-1.32, 0, -0.05], [-1.42, 0, -0.06], [-1.32, 0, -0.05]]),
      });
    }
    if (armL) {
      fireTracks.push({
        node: armL.nodeIndex,
        path: 'rotation',
        values: rotKeys(armL.baseQuat, [[-1.24, 0, 0.05], [-1.3, 0, 0.06], [-1.48, 0, 0.08], [-1.26, 0, 0.05], [-1.24, 0, 0.05]]),
      });
    }
    addClip('Disparar', [0, 0.2, 0.5, 0.72, 1.0], fireTracks);
  }

  // 6. AtaqueFerrao (1.1s loop de golpe caudal para escorpião/caudas)
  if (caps.hasTailAttack) {
    const tailTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
    if (torso) {
      tailTracks.push({
        node: torso.nodeIndex,
        path: 'rotation',
        values: rotKeys(torso.baseQuat, [[0, 0, 0], [-0.14, 0, 0], [0.24, 0, 0], [0.06, 0, 0], [0, 0, 0]]),
      });
    }
    const targetTail = tailNode ?? back;
    if (targetTail) {
      tailTracks.push({
        node: targetTail.nodeIndex,
        path: 'rotation',
        values: rotKeys(targetTail.baseQuat, [[0, 0, 0], [-0.38, 0, 0], [0.76, 0, 0], [0.18, 0, 0], [0, 0, 0]]),
      });
    }
    addClip('AtaqueFerrao', [0, 0.28, 0.56, 0.84, 1.1], tailTracks);
  }

  // 7. Voo (1.6s loop aéreo com elevação e batimento de asas/propulsores)
  if (caps.canFly) {
    const flyTracks: { node: number; path: 'translation' | 'rotation' | 'scale'; values: number[] }[] = [];
    if (torso) {
      flyTracks.push({
        node: torso.nodeIndex,
        path: 'translation',
        values: posKeys(torso.basePos, [[0, 0.14, 0], [0, 0.24, 0], [0, 0.16, 0], [0, 0.22, 0], [0, 0.14, 0]]),
      });
      flyTracks.push({
        node: torso.nodeIndex,
        path: 'rotation',
        values: rotKeys(torso.baseQuat, [[0.18, 0, 0], [0.22, 0, 0.04], [0.18, 0, 0], [0.22, 0, -0.04], [0.18, 0, 0]]),
      });
    }
    if (legR) {
      flyTracks.push({
        node: legR.nodeIndex,
        path: 'rotation',
        values: rotKeys(legR.baseQuat, [[0.28, 0, 0], [0.34, 0, 0], [0.26, 0, 0], [0.32, 0, 0], [0.28, 0, 0]]),
      });
    }
    if (legL) {
      flyTracks.push({
        node: legL.nodeIndex,
        path: 'rotation',
        values: rotKeys(legL.baseQuat, [[0.22, 0, 0], [0.28, 0, 0], [0.2, 0, 0], [0.26, 0, 0], [0.22, 0, 0]]),
      });
    }
    const wingTarget = wingsNode ?? back;
    if (wingTarget) {
      flyTracks.push({
        node: wingTarget.nodeIndex,
        path: 'rotation',
        values: rotKeys(wingTarget.baseQuat, [[0, 0, 0], [-0.18, 0, 0], [0.16, 0, 0], [-0.16, 0, 0], [0, 0, 0]]),
      });
    }
    addClip('Voo', [0, 0.4, 0.8, 1.2, 1.6], flyTracks);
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
  };
}

/**
 * Robô inteiro: raiz "robo:<nome>" -> "chassi" (armação), pernas e nó articulado "rig:tronco" ->
 * ("encaixe:tronco", "encaixe:cabeca", braços, dorso e anexos), esqueleto rígido (skins + JOINTS_0/WEIGHTS_0)
 * e animações glTF 2.0 (Caminhar, Respirar, Piscar, Combate e clipes contextuais Disparar/AtaqueFerrao/Voo).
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
  const slotNodeMap = new Map<SlotId, RigNodeEntry>();
  const attachNodeMap = new Map<string, RigNodeEntry>();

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

  const torsoPlaced = robot.parts.find((p) => p.slot === 'tronco');
  const torsoPos: Vec3 = torsoPlaced?.socket ?? [0, 0, 0];
  const torsoRot: Vec3 = torsoPlaced?.rotation ?? [0, 0, 0];
  const torsoQuat = eulerXyzToQuat(torsoRot);
  const invTorsoQuat = conjugateQuat(torsoQuat);
  const hasTorsoRot = torsoRot.some((v) => Math.abs(v) > 1e-6);

  // Nó pivô articulado do tronco (sem escala não-uniforme) para que cabeça/braços/dorso/anexos sigam o tronco
  let torsoRigIdx: number | undefined;
  let torsoRigEntry: RigNodeEntry | undefined;
  if (torsoPlaced) {
    writer.nodes.push({
      name: 'rig:tronco',
      translation: [...torsoPos],
      ...(hasTorsoRot ? { rotation: [...torsoQuat] } : {}),
      children: [],
    });
    torsoRigIdx = writer.nodes.length - 1;
    rootChildren.push(torsoRigIdx);
    torsoRigEntry = {
      nodeIndex: torsoRigIdx,
      basePos: torsoPos,
      baseQuat: torsoQuat,
      baseScale: [1, 1, 1],
    };
  }

  const UPPER_SLOTS = new Set<SlotId>(['tronco', 'cabeca', 'bracoDireito', 'bracoEsquerdo', 'acessorio']);

  let eyeNodeIndex: number | undefined;
  const brokenSlots = new Set<SlotId>(robot.appearance.pecasQuebradas);
  const bodyPlan = robot.appearance.personalizacao.tronco.plano;
  const horizontalPlan = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';
  const hasChestBadge =
    writer.textures &&
    !horizontalPlan &&
    (robot.appearance.decalque !== 'nenhum' || robot.appearance.numeroPeito !== '');

  for (const placed of robot.parts) {
    const jointIdx = jointNodes.length;
    const isUpper = torsoRigIdx !== undefined && UPPER_SLOTS.has(placed.slot);
    let localPos: Vec3 = placed.socket;
    let localQuat = eulerXyzToQuat(placed.rotation);
    let localRotArg: Vec3 = placed.rotation;
    if (isUpper) {
      if (placed.slot === 'tronco') {
        localPos = [0, 0, 0];
        localRotArg = [0, 0, 0];
        localQuat = [0, 0, 0, 1];
      } else {
        const diff: Vec3 = [
          placed.socket[0] - torsoPos[0],
          placed.socket[1] - torsoPos[1],
          placed.socket[2] - torsoPos[2],
        ];
        localPos = rotateVecByQuat(diff, invTorsoQuat);
        localQuat = mulQuat(invTorsoQuat, eulerXyzToQuat(placed.rotation));
        localRotArg = [0, 0, 0];
      }
    }

    const { nodeIndex, eyeNodeIndex: foundEye } = partNode(
      writer,
      `encaixe:${placed.slot}`,
      localPos,
      placed.part,
      placed.palette,
      placed.scale,
      localRotArg,
      placed.slot,
      jointIdx,
      0,
      brokenSlots.has(placed.slot),
    );
    if (isUpper && placed.slot !== 'tronco') {
      const node = writer.nodes[nodeIndex];
      const isIdentityQ =
        Math.abs(localQuat[0]) < 1e-6 &&
        Math.abs(localQuat[1]) < 1e-6 &&
        Math.abs(localQuat[2]) < 1e-6 &&
        Math.abs(localQuat[3] - 1) < 1e-6;
      if (node && !isIdentityQ) node.rotation = [...localQuat];
    }

    if (foundEye !== undefined) eyeNodeIndex = foundEye;
    if (placed.slot === 'tronco' && hasChestBadge) {
      const badgeIdx = addChestBadgeNode(
        writer,
        robot.appearance.decalque,
        robot.appearance.numeroPeito,
        placed.palette.placa,
        placed.palette.acento,
        jointIdx,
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
    slotNodeMap.set(placed.slot, {
      nodeIndex,
      basePos: localPos,
      baseQuat: localQuat,
      baseScale: placed.scale,
    });
  }

  for (const attach of robot.attachments) {
    const jointIdx = jointNodes.length;
    const mesh = addMesh(writer, `anexo:${attach.id}`, attach.regions, attach.palette, 'tronco', jointIdx);
    const parentedToTorso = torsoRigIdx !== undefined;
    let localPos: Vec3 = attach.position;
    let localQuat = eulerXyzToQuat(attach.rotation);
    if (parentedToTorso) {
      const diff: Vec3 = [
        attach.position[0] - torsoPos[0],
        attach.position[1] - torsoPos[1],
        attach.position[2] - torsoPos[2],
      ];
      localPos = rotateVecByQuat(diff, invTorsoQuat);
      localQuat = mulQuat(invTorsoQuat, localQuat);
    }
    const isIdentityQ =
      Math.abs(localQuat[0]) < 1e-6 &&
      Math.abs(localQuat[1]) < 1e-6 &&
      Math.abs(localQuat[2]) < 1e-6 &&
      Math.abs(localQuat[3] - 1) < 1e-6;

    const node: GltfNode = {
      name: `anexo:${attach.id}`,
      translation: [...localPos],
      ...(!isIdentityQ ? { rotation: [...localQuat] } : {}),
      ...(attach.scale.some((v) => Math.abs(v - 1) > 1e-9) ? { scale: [...attach.scale] } : {}),
      extras: { socket: attach.socketId, triangulos: attach.triangleCount },
    };
    if (mesh !== undefined) {
      node.mesh = mesh;
      node.skin = 0;
    }
    writer.nodes.push(node);
    const attachIdx = writer.nodes.length - 1;
    if (parentedToTorso) torsoRigChildren.push(attachIdx);
    else rootChildren.push(attachIdx);
    jointNodes.push(attachIdx);
    attachNodeMap.set(attach.id, {
      nodeIndex: attachIdx,
      basePos: localPos,
      baseQuat: localQuat,
      baseScale: attach.scale,
    });
  }

  if (torsoRigIdx !== undefined) {
    const rigNode = writer.nodes[torsoRigIdx];
    if (rigNode) rigNode.children = torsoRigChildren;
  }

  // Nó raiz do robô (também raiz do esqueleto rígido)
  writer.nodes.push({
    name: `robo:${robot.recipe.nome}`,
    children: rootChildren,
    extras: { receita: robot.recipe, hash: robot.hash, triangulos: robot.triangleCount },
  });
  const rootIdx = writer.nodes.length - 1;

  // Matriz inversa de vínculo = identidade 4×4 por joint (cada peça é rígida no seu próprio espaço local).
  const ibm = new Float32Array(jointNodes.length * 16);
  for (let j = 0; j < jointNodes.length; j += 1) {
    const o = j * 16;
    ibm[o] = 1;
    ibm[o + 5] = 1;
    ibm[o + 10] = 1;
    ibm[o + 15] = 1;
  }
  const ibmAccessor = addFloatAccessor(writer, ibm, 'MAT4', jointNodes.length, false);
  writer.skins.push({
    name: 'esqueleto',
    skeleton: rootIdx,
    joints: jointNodes,
    inverseBindMatrices: ibmAccessor,
  });

  // Clipes de animação glTF 2.0 (Caminhar, Respirar, Piscar, Combate + contextuais)
  const caps = detectGlbCapabilities(robot);
  buildRobotAnimations(writer, slotNodeMap, torsoRigEntry, attachNodeMap, caps, eyeNodeIndex);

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
