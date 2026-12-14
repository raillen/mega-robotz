// Validador estrutural de glTF 2.0 / GLB (RetroCraft Fase 5):
// verifica cabeçalho binário, alinhamento de blocos em 4 bytes, referências de nós/malhas/materiais/skins/animações,
// limites de bufferViews e accessors, finitude dos vértices, min/max de POSITION, quaternions normalizados,
// tempos estritamente crescentes de animação, soma de pesos de skin e assinatura PNG das imagens embutidas.

export interface GlbValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface GlbValidationReport {
  readonly valid: boolean;
  readonly issues: readonly GlbValidationIssue[];
  readonly stats: {
    readonly byteLength: number;
    readonly nodeCount: number;
    readonly meshCount: number;
    readonly materialCount: number;
    readonly skinCount: number;
    readonly animationCount: number;
    readonly imageCount: number;
  };
}

const TYPE_COMPONENTS: Readonly<Record<string, number>> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

const COMPONENT_BYTES: Readonly<Record<number, number>> = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function readAccessorFloats(
  bin: Uint8Array,
  bv: { byteOffset?: number; byteLength: number },
  acc: { byteOffset?: number; componentType: number; count: number; type: string },
): Float32Array | null {
  if (acc.componentType !== 5126) return null;
  const comps = TYPE_COMPONENTS[acc.type];
  if (!comps) return null;
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const totalFloats = acc.count * comps;
  const end = start + totalFloats * 4;
  if (start < 0 || end > bin.byteLength || start % 4 !== 0) return null;
  return new Float32Array(bin.buffer, bin.byteOffset + start, totalFloats);
}

/** Valida integralmente um buffer GLB 2.0 (binário + JSON + acessores + skins + animações + PNGs). */
export function validateGlb(bytes: Uint8Array): GlbValidationReport {
  const issues: GlbValidationIssue[] = [];
  const push = (severity: 'error' | 'warning', code: string, path: string, message: string): void => {
    issues.push({ severity, code, path, message });
  };
  const emptyStats = {
    byteLength: bytes.byteLength,
    nodeCount: 0,
    meshCount: 0,
    materialCount: 0,
    skinCount: 0,
    animationCount: 0,
    imageCount: 0,
  };

  if (bytes.byteLength < 28) {
    push('error', 'GLB_TOO_SHORT', '$', `Arquivo GLB muito curto (${bytes.byteLength} bytes).`);
    return { valid: false, issues, stats: emptyStats };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLen = view.getUint32(8, true);

  if (magic !== 0x46546c67) push('error', 'GLB_BAD_MAGIC', '$', 'Assinatura binária glTF inválida.');
  if (version !== 2) push('error', 'GLB_BAD_VERSION', '$', `Versão glTF não suportada: ${version}.`);
  if (declaredLen !== bytes.byteLength) {
    push('error', 'GLB_LENGTH_MISMATCH', '$', `Cabeçalho declara ${declaredLen} bytes, mas buffer tem ${bytes.byteLength}.`);
  }
  if (bytes.byteLength % 4 !== 0) push('error', 'GLB_UNALIGNED', '$', 'Tamanho total do GLB não é múltiplo de 4.');

  const jsonLen = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== 0x4e4f534a) push('error', 'GLB_MISSING_JSON', '$', 'Primeiro chunk não é JSON.');
  if (jsonLen % 4 !== 0) push('error', 'GLB_JSON_UNALIGNED', '$', 'Chunk JSON não está alinhado em 4 bytes.');
  if (20 + jsonLen > bytes.byteLength) {
    push('error', 'GLB_JSON_OOB', '$', 'Chunk JSON ultrapassa o fim do arquivo.');
    return { valid: false, issues, stats: emptyStats };
  }

  let json: Record<string, unknown>;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))) as Record<string, unknown>;
  } catch {
    push('error', 'GLB_JSON_PARSE', '$', 'Falha ao interpretar o JSON embutido do GLB.');
    return { valid: false, issues, stats: emptyStats };
  }

  const binHeader = 20 + jsonLen;
  let bin: Uint8Array = new Uint8Array(0);
  if (binHeader + 8 <= bytes.byteLength) {
    const binLen = view.getUint32(binHeader, true);
    const binType = view.getUint32(binHeader + 4, true);
    if (binType !== 0x004e4942) push('error', 'GLB_MISSING_BIN', '$', 'Segundo chunk não é BIN.');
    if (binLen % 4 !== 0) push('error', 'GLB_BIN_UNALIGNED', '$', 'Chunk BIN não está alinhado em 4 bytes.');
    if (binHeader + 8 + binLen > bytes.byteLength) {
      push('error', 'GLB_BIN_OOB', '$', 'Chunk BIN ultrapassa o fim do arquivo.');
    } else {
      bin = bytes.subarray(binHeader + 8, binHeader + 8 + binLen);
    }
  } else {
    push('error', 'GLB_NO_BIN_CHUNK', '$', 'Chunk BIN ausente.');
  }

  const asset = json['asset'] as { version?: string } | undefined;
  if (!asset || asset.version !== '2.0') {
    push('error', 'GLTF_ASSET_VERSION', 'asset.version', 'asset.version deve ser "2.0".');
  }

  const buffers = (Array.isArray(json['buffers']) ? json['buffers'] : []) as { byteLength: number }[];
  const bufferViews = (Array.isArray(json['bufferViews']) ? json['bufferViews'] : []) as {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
  }[];
  const accessors = (Array.isArray(json['accessors']) ? json['accessors'] : []) as {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
  }[];
  const nodes = (Array.isArray(json['nodes']) ? json['nodes'] : []) as {
    name?: string;
    mesh?: number;
    skin?: number;
    children?: number[];
    rotation?: number[];
    translation?: number[];
    scale?: number[];
  }[];
  const meshes = (Array.isArray(json['meshes']) ? json['meshes'] : []) as {
    name?: string;
    primitives?: { attributes?: Record<string, number>; indices?: number; material?: number }[];
  }[];
  const materials = (Array.isArray(json['materials']) ? json['materials'] : []) as Record<string, unknown>[];
  const images = (Array.isArray(json['images']) ? json['images'] : []) as { bufferView?: number; mimeType?: string }[];
  const skins = (Array.isArray(json['skins']) ? json['skins'] : []) as {
    joints?: number[];
    skeleton?: number;
    inverseBindMatrices?: number;
  }[];
  const animations = (Array.isArray(json['animations']) ? json['animations'] : []) as {
    name?: string;
    samplers?: { input: number; output: number; interpolation?: string }[];
    channels?: { sampler: number; target?: { node?: number; path?: string } }[];
  }[];

  if (buffers.length === 0 || (buffers[0]?.byteLength ?? 0) > bin.byteLength) {
    push('error', 'GLTF_BUFFER_SIZE', 'buffers[0]', 'buffers[0].byteLength excede o chunk BIN.');
  }

  // Valida bufferViews
  bufferViews.forEach((bv, i) => {
    const start = bv.byteOffset ?? 0;
    const end = start + bv.byteLength;
    if (bv.buffer !== 0 || start < 0 || bv.byteLength <= 0 || end > bin.byteLength) {
      push('error', 'GLTF_BUFFERVIEW_OOB', `bufferViews[${i}]`, 'bufferView fora dos limites do buffer BIN.');
    }
  });

  // Valida accessors
  accessors.forEach((acc, i) => {
    const comps = TYPE_COMPONENTS[acc.type];
    const cBytes = COMPONENT_BYTES[acc.componentType];
    if (!comps || !cBytes) {
      push('error', 'GLTF_ACCESSOR_TYPE', `accessors[${i}]`, `Tipo/componentType inválido (${acc.type}/${acc.componentType}).`);
      return;
    }
    if (acc.count <= 0) {
      push('error', 'GLTF_ACCESSOR_EMPTY', `accessors[${i}]`, 'Accessor com count <= 0.');
      return;
    }
    if (acc.bufferView === undefined || acc.bufferView < 0 || acc.bufferView >= bufferViews.length) {
      push('error', 'GLTF_ACCESSOR_BV', `accessors[${i}]`, 'bufferView ausente ou inválido.');
      return;
    }
    const bv = bufferViews[acc.bufferView]!;
    const needed = (acc.byteOffset ?? 0) + acc.count * comps * cBytes;
    if (needed > bv.byteLength) {
      push('error', 'GLTF_ACCESSOR_OOB', `accessors[${i}]`, `Accessor (${needed} B) excede bufferView (${bv.byteLength} B).`);
    }
  });

  // Valida meshes & atributos (incluindo POSITION min/max, finitude e soma de WEIGHTS_0)
  meshes.forEach((mesh, mi) => {
    const prims = mesh.primitives ?? [];
    if (prims.length === 0) push('error', 'GLTF_MESH_EMPTY', `meshes[${mi}]`, 'Malha sem primitivas.');
    prims.forEach((prim, pi) => {
      const pPath = `meshes[${mi}].primitives[${pi}]`;
      const attrs = prim.attributes ?? {};
      const posIdx = attrs['POSITION'];
      if (posIdx === undefined || posIdx < 0 || posIdx >= accessors.length) {
        push('error', 'GLTF_MISSING_POSITION', pPath, 'Primitiva sem POSITION válido.');
      } else {
        const posAcc = accessors[posIdx]!;
        if (!Array.isArray(posAcc.min) || !Array.isArray(posAcc.max) || posAcc.min.length !== 3 || posAcc.max.length !== 3) {
          push('error', 'GLTF_POSITION_BOUNDS', pPath, 'Accessor POSITION sem min/max VEC3.');
        }
        if (posAcc.bufferView !== undefined && bufferViews[posAcc.bufferView]) {
          const floats = readAccessorFloats(bin, bufferViews[posAcc.bufferView]!, posAcc);
          if (floats) {
            for (let k = 0; k < floats.length; k += 1) {
              if (!Number.isFinite(floats[k])) {
                push('error', 'GLTF_NON_FINITE_POS', pPath, 'POSITION contém NaN ou Infinity.');
                break;
              }
            }
          }
        }
      }
      if (prim.indices !== undefined && (prim.indices < 0 || prim.indices >= accessors.length)) {
        push('error', 'GLTF_BAD_INDICES', pPath, 'Accessor de indices inválido.');
      }
      if (prim.material !== undefined && (prim.material < 0 || prim.material >= materials.length)) {
        push('error', 'GLTF_BAD_MATERIAL', pPath, 'Índice de material fora do intervalo.');
      }
      const weightsIdx = attrs['WEIGHTS_0'];
      if (weightsIdx !== undefined && weightsIdx >= 0 && weightsIdx < accessors.length) {
        const wAcc = accessors[weightsIdx]!;
        if (wAcc.bufferView !== undefined && bufferViews[wAcc.bufferView]) {
          const wFloats = readAccessorFloats(bin, bufferViews[wAcc.bufferView]!, wAcc);
          if (wFloats) {
            for (let v = 0; v < wAcc.count; v += 1) {
              const sum = (wFloats[v * 4] ?? 0) + (wFloats[v * 4 + 1] ?? 0) + (wFloats[v * 4 + 2] ?? 0) + (wFloats[v * 4 + 3] ?? 0);
              if (Math.abs(sum - 1) > 1e-3) {
                push('error', 'GLTF_WEIGHTS_SUM', pPath, `WEIGHTS_0 vértice ${v} soma ${sum.toFixed(4)} (esperado 1.0).`);
                break;
              }
            }
          }
        }
      }
    });
  });

  // Valida nós (índices e quaternions unitários)
  nodes.forEach((node, ni) => {
    const nPath = `nodes[${ni}]`;
    if (node.mesh !== undefined && (node.mesh < 0 || node.mesh >= meshes.length)) {
      push('error', 'GLTF_NODE_MESH', nPath, 'Índice de malha inválido no nó.');
    }
    if (node.skin !== undefined && (node.skin < 0 || node.skin >= skins.length)) {
      push('error', 'GLTF_NODE_SKIN', nPath, 'Índice de skin inválido no nó.');
    }
    if (node.children) {
      for (const c of node.children) {
        if (c < 0 || c >= nodes.length) push('error', 'GLTF_NODE_CHILD', nPath, `Filho inválido: ${c}.`);
      }
    }
    if (node.rotation) {
      const [x = 0, y = 0, z = 0, w = 1] = node.rotation;
      const len = Math.hypot(x, y, z, w);
      if (node.rotation.length !== 4 || Math.abs(len - 1) > 1e-3) {
        push('error', 'GLTF_NODE_QUAT', nPath, `Quaternion de rotação não normalizado (|q|=${len.toFixed(4)}).`);
      }
    }
  });

  // Valida imagens PNG embutidas
  images.forEach((img, ii) => {
    if (img.bufferView === undefined || !bufferViews[img.bufferView]) {
      push('error', 'GLTF_IMAGE_BV', `images[${ii}]`, 'bufferView de imagem inválido.');
      return;
    }
    if (img.mimeType === 'image/png') {
      const bv = bufferViews[img.bufferView]!;
      const start = bv.byteOffset ?? 0;
      const slice = bin.subarray(start, start + 8);
      const validSig = PNG_SIG.every((b, idx) => slice[idx] === b);
      if (!validSig) push('error', 'GLTF_PNG_SIG', `images[${ii}]`, 'Assinatura PNG inválida na imagem embutida.');
    }
  });

  // Valida skins (joints + inverseBindMatrices)
  skins.forEach((skin, si) => {
    const sPath = `skins[${si}]`;
    const joints = skin.joints ?? [];
    if (joints.length === 0) push('error', 'GLTF_SKIN_EMPTY', sPath, 'Skin sem joints.');
    for (const j of joints) {
      if (j < 0 || j >= nodes.length) push('error', 'GLTF_SKIN_JOINT', sPath, `Joint inválido: ${j}.`);
    }
    if (skin.skeleton !== undefined && (skin.skeleton < 0 || skin.skeleton >= nodes.length)) {
      push('error', 'GLTF_SKIN_SKELETON', sPath, 'Nó skeleton inválido.');
    }
    if (skin.inverseBindMatrices !== undefined) {
      const ibm = accessors[skin.inverseBindMatrices];
      if (!ibm || ibm.type !== 'MAT4' || ibm.componentType !== 5126 || ibm.count !== joints.length) {
        push('error', 'GLTF_SKIN_IBM', sPath, 'inverseBindMatrices deve ser MAT4 FLOAT com count igual a joints.length.');
      }
    }
  });

  // Valida animações (tempos estritamente crescentes, contagens e quaternions normalizados)
  animations.forEach((anim, ai) => {
    const aPath = `animations[${ai}]`;
    const samplers = anim.samplers ?? [];
    const channels = anim.channels ?? [];
    samplers.forEach((samp, si) => {
      const inAcc = accessors[samp.input];
      const outAcc = accessors[samp.output];
      if (!inAcc || !outAcc) {
        push('error', 'GLTF_ANIM_ACCESSOR', `${aPath}.samplers[${si}]`, 'Sampler referencia accessor inválido.');
        return;
      }
      if (inAcc.type !== 'SCALAR' || inAcc.componentType !== 5126) {
        push('error', 'GLTF_ANIM_INPUT_TYPE', `${aPath}.samplers[${si}]`, 'Input de animação deve ser SCALAR FLOAT.');
      }
      if (!Array.isArray(inAcc.min) || !Array.isArray(inAcc.max)) {
        push('error', 'GLTF_ANIM_INPUT_BOUNDS', `${aPath}.samplers[${si}]`, 'Input de animação exige min/max.');
      }
      if (inAcc.count !== outAcc.count) {
        push('error', 'GLTF_ANIM_COUNT_MISMATCH', `${aPath}.samplers[${si}]`, 'Input e output de animação têm contagens diferentes.');
      }
      if (inAcc.bufferView !== undefined && bufferViews[inAcc.bufferView]) {
        const times = readAccessorFloats(bin, bufferViews[inAcc.bufferView]!, inAcc);
        if (times) {
          for (let k = 1; k < times.length; k += 1) {
            if (!Number.isFinite(times[k]) || (times[k] ?? 0) <= (times[k - 1] ?? 0)) {
              push('error', 'GLTF_ANIM_NON_MONOTONIC', `${aPath}.samplers[${si}]`, 'Tempos do sampler não são estritamente crescentes.');
              break;
            }
          }
        }
      }
    });
    channels.forEach((ch, ci) => {
      if (ch.sampler < 0 || ch.sampler >= samplers.length) {
        push('error', 'GLTF_ANIM_SAMPLER_IDX', `${aPath}.channels[${ci}]`, 'Canal referencia sampler inexistente.');
        return;
      }
      const targetNode = ch.target?.node;
      const targetPath = ch.target?.path;
      if (targetNode === undefined || targetNode < 0 || targetNode >= nodes.length) {
        push('error', 'GLTF_ANIM_TARGET_NODE', `${aPath}.channels[${ci}]`, 'Nó alvo de animação inválido.');
      }
      if (targetPath === 'rotation') {
        const outAcc = accessors[samplers[ch.sampler]!.output];
        if (outAcc && outAcc.bufferView !== undefined && bufferViews[outAcc.bufferView]) {
          const quats = readAccessorFloats(bin, bufferViews[outAcc.bufferView]!, outAcc);
          if (quats) {
            for (let k = 0; k < outAcc.count; k += 1) {
              const len = Math.hypot(quats[k * 4] ?? 0, quats[k * 4 + 1] ?? 0, quats[k * 4 + 2] ?? 0, quats[k * 4 + 3] ?? 1);
              if (Math.abs(len - 1) > 1e-3) {
                push('error', 'GLTF_ANIM_QUAT', `${aPath}.channels[${ci}]`, `Quaternion de animação ${k} não unitário.`);
                break;
              }
            }
          }
        }
      }
    });
  });

  const valid = !issues.some((i) => i.severity === 'error');
  return {
    valid,
    issues,
    stats: {
      byteLength: bytes.byteLength,
      nodeCount: nodes.length,
      meshCount: meshes.length,
      materialCount: materials.length,
      skinCount: skins.length,
      animationCount: animations.length,
      imageCount: images.length,
    },
  };
}
