// Gravador GLB 2.0 enxuto, sem Three.js: roda em Node e no navegador.
// Cada encaixe vira um nó com a peça; cada ponto nomeado vira um nó vazio "ponto:<id>",
// com a direção em extras. A receita vai em extras do nó raiz, para reimportar.
// Materiais: os mesmos mapas PBR assados do visualizador (core/materials/recipes.ts) vão dentro do arquivo
// como PNG (cor, normal e metal/rugosidade). As UVs são em metros, então cada mapa leva
// KHR_texture_transform com a escala do ladrilho; a placa leva verniz por KHR_materials_clearcoat.

import { encodePngRgba } from '../core/encoding/png.ts';
import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS } from '../core/materials/recipes.ts';
import { finishPbr, type Finish } from '../model/appearance.ts';
import { MATERIAL_REGIONS, type MaterialRegion, type MeshData, type NamedPoint, type Palette, type SlotId, type Vec3 } from '../model/contract.ts';
import type { GeneratedPart } from '../model/contract.ts';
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
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  children?: number[];
  extras?: Record<string, unknown>;
}

function eulerXyzToQuat(euler: Vec3): [number, number, number, number] {
  const cx = Math.cos(euler[0] / 2);
  const sx = Math.sin(euler[0] / 2);
  const cy = Math.cos(euler[1] / 2);
  const sy = Math.sin(euler[1] / 2);
  const cz = Math.cos(euler[2] / 2);
  const sz = Math.sin(euler[2] / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

interface Writer {
  readonly chunks: Uint8Array[];
  byteLength: number;
  readonly bufferViews: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[];
  readonly accessors: Record<string, unknown>[];
  readonly meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  readonly nodes: GltfNode[];
  readonly materials: Record<string, unknown>[];
  /** Material por "região|cor|acabamento|pbrKey": peças com o mesmo material dividem a entrada no GLB. */
  readonly materialIndex: Map<string, number>;
  readonly finish: Finish;
  readonly pbr: PbrConfig;
  readonly textures: boolean;
  readonly images: { bufferView: number; mimeType: 'image/png' }[];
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

function materialFor(writer: Writer, region: MaterialRegion, hex: string, slot?: SlotId): number {
  const effective = resolveEffectivePbr(writer.pbr, writer.finish, region, slot);
  const key = `${region}|${hex.toUpperCase()}|${writer.finish}|${effective.cacheKey}`;
  const existing = writer.materialIndex.get(key);
  if (existing !== undefined) return existing;
  const [r, g, b] = hexToLinear(hex);
  const pbr = finishPbr(writer.finish, region);
  if (writer.textures) {
    const maps = bakeRegionMaps(region, writer.finish, hex, 1, GLB_MAP_SIZE, effective.texturaPreset, {
      desgaste: effective.desgaste,
      ferrugem: effective.ferrugem,
      amassado: effective.amassado,
    });
    const uvScale = effective.escalaTextura / MATERIAL_TILE_METERS;
    const transform = { KHR_texture_transform: { scale: [uvScale, uvScale] } };
    writer.extensions.add('KHR_texture_transform');
    const texture = (rgba: Uint8ClampedArray): { index: number; extensions: typeof transform } => {
      const view = addView(writer, encodePngRgba(maps.size, maps.size, rgba));
      writer.images.push({ bufferView: view, mimeType: 'image/png' });
      writer.textureList.push({ sampler: 0, source: writer.images.length - 1 });
      return { index: writer.textureList.length - 1, extensions: transform };
    };
    const color = texture(maps.baseColor);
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
      const normalTex = texture(maps.normal);
      writer.materials.push({
        name: `${region}:${hex.toUpperCase()}`,
        pbrMetallicRoughness: { baseColorTexture: color, metallicRoughnessTexture: texture(mrRgba), metallicFactor, roughnessFactor },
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

function addMesh(writer: Writer, name: string, regions: Partial<Record<MaterialRegion, MeshData>>, palette: Palette, slot?: SlotId): number | undefined {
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
    const bytes = (array: Float32Array | Uint32Array): Uint8Array => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const pos = addView(writer, bytes(mesh.positions), 34962);
    writer.accessors.push({ bufferView: pos, componentType: 5126, count, type: 'VEC3', min, max });
    const posAccessor = writer.accessors.length - 1;
    const nor = addView(writer, bytes(mesh.normals), 34962);
    writer.accessors.push({ bufferView: nor, componentType: 5126, count, type: 'VEC3' });
    const norAccessor = writer.accessors.length - 1;
    const uv = addView(writer, bytes(mesh.uvs), 34962);
    writer.accessors.push({ bufferView: uv, componentType: 5126, count, type: 'VEC2' });
    const uvAccessor = writer.accessors.length - 1;
    const idx = addView(writer, bytes(mesh.indices), 34963);
    writer.accessors.push({ bufferView: idx, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' });
    const idxAccessor = writer.accessors.length - 1;
    primitives.push({
      attributes: { POSITION: posAccessor, NORMAL: norAccessor, TEXCOORD_0: uvAccessor },
      indices: idxAccessor,
      material: materialFor(writer, region, palette[region], slot),
    });
  });
  if (primitives.length === 0) return undefined;
  writer.meshes.push({ name, primitives });
  return writer.meshes.length - 1;
}

function pointNodes(writer: Writer, points: readonly NamedPoint[]): number[] {
  return points.map((point) => {
    writer.nodes.push({
      name: `ponto:${point.id}`,
      translation: [...point.position],
      extras: { direcao: [...point.direction] },
    });
    return writer.nodes.length - 1;
  });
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
): number {
  const children = pointNodes(writer, part.points);
  const mesh = addMesh(writer, name, part.regions, palette, slot);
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
    },
  };
  if (mesh !== undefined) node.mesh = mesh;
  writer.nodes.push(node);
  return writer.nodes.length - 1;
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
    asset: { version: '2.0', generator: 'RoboCraft 0.2' },
    scene: 0,
    scenes: [{ name: 'robocraft', nodes: rootNodes, extras: sceneExtras }],
    nodes: writer.nodes,
    meshes: writer.meshes,
    materials: writer.materials,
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

function createWriter(finish: Finish, options: GlbOptions, pbr: PbrConfig = DEFAULT_PBR_CONFIG): Writer {
  return {
    chunks: [],
    byteLength: 0,
    bufferViews: [],
    accessors: [],
    meshes: [],
    nodes: [],
    materials: [],
    materialIndex: new Map(),
    finish,
    pbr,
    textures: options.texturas ?? true,
    images: [],
    textureList: [],
    extensions: new Set(),
  };
}

/**
 * Robô inteiro: raiz "robo" -> "chassi" (armação) e "encaixe:<slot>" -> pontos.
 * As cores, acabamento e materiais PBR vêm da aparência do robô; as proporções viram a escala de cada nó de encaixe.
 */
export function exportRobotGlb(robot: Robot, options: GlbOptions = {}): Uint8Array {
  const writer = createWriter(robot.appearance.acabamento, options, robot.appearance.pbr);
  const children: number[] = [];
  const frameMesh = addMesh(writer, 'chassi', { junta: robot.frame }, robot.framePalette);
  const frameNode: GltfNode = { name: 'chassi' };
  if (frameMesh !== undefined) frameNode.mesh = frameMesh;
  writer.nodes.push(frameNode);
  children.push(writer.nodes.length - 1);
  for (const placed of robot.parts) {
    children.push(partNode(writer, `encaixe:${placed.slot}`, placed.socket, placed.part, placed.palette, placed.scale, placed.rotation, placed.slot));
  }
  for (const attach of robot.attachments) {
    const mesh = addMesh(writer, `anexo:${attach.id}`, attach.regions, attach.palette, 'tronco');
    const hasRot = attach.rotation.some((v) => Math.abs(v) > 1e-6);
    const node: GltfNode = {
      name: `anexo:${attach.id}`,
      translation: [...attach.position],
      ...(hasRot ? { rotation: eulerXyzToQuat(attach.rotation) } : {}),
      ...(attach.scale.some((v) => Math.abs(v - 1) > 1e-9) ? { scale: [...attach.scale] } : {}),
      extras: { socket: attach.socketId, triangulos: attach.triangleCount },
    };
    if (mesh !== undefined) node.mesh = mesh;
    writer.nodes.push(node);
    children.push(writer.nodes.length - 1);
  }
  writer.nodes.push({
    name: `robo:${robot.recipe.nome}`,
    children,
    extras: { receita: robot.recipe, hash: robot.hash, triangulos: robot.triangleCount },
  });
  return encode(writer, [writer.nodes.length - 1], { formato: 'robocraft-robo', versao: 2 });
}

/** Uma peça sozinha, na origem do encaixe, nas cores de fábrica da família. É o arquivo que o catálogo e o drop usam. */
export function exportPartGlb(
  part: GeneratedPart,
  palette: Palette = MOTIFS[part.recipe.familia].paleta,
  finish: Finish = 'acetinado',
  options: GlbOptions = {},
): Uint8Array {
  const writer = createWriter(finish, options);
  const root = partNode(writer, `peca:${part.recipe.modelo}`, [0, 0, 0], part, palette);
  return encode(writer, [root], { formato: 'robocraft-peca', versao: 2 });
}

export interface ParsedGlb {
  readonly json: {
    readonly nodes: readonly GltfNode[];
    readonly meshes: readonly unknown[];
    readonly accessors: readonly { count: number }[];
    readonly materials: readonly { name: string }[];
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
