// Fábrica de shaders e luz de estúdio para o RoboCraft Studio, inspirada no VehicleCraft
// (material-factory.ts: clearcoatNormalMap em 2 oitavas, anisotropia, iridescência e estilos artísticos)
// e no RetroCraft (ps1Material.ts: vertex snapping, quantização RGB555 e dithering Bayer 4x4).
//
// Cinco estilos selecionáveis em tempo real:
// - pbr:        PBR Estúdio (MeshPhysicalMaterial + verniz casca de laranja + anisotropia + softboxes PMREM)
// - estilizado: Estilizado HQ (visual Gunpla / figure colecionável, cores vibrantes e Fresnel rim)
// - desenho:    Anime / Cel (cel shading em faixas + brilho especular nítido + contorno inverted-hull)
// - ps1:        Retrô PS1 (vertex snapping em clip-space + Bayer 4x4 + 15-bit RGB555 + NearestFilter)
// - holograma:  Holograma (ShaderMaterial GLSL customizado com scanlines animadas, Fresnel e grade)

import * as THREE from 'three';

import type { PaintPattern } from '../core/materials/atlas.ts';
import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS, ZERO_WEATHERING, type MaterialMaps, type PbrWeathering } from '../core/materials/recipes.ts';
import { fbm } from '../core/materials/noise.ts';
import type { Finish } from '../model/appearance.ts';
import type { MaterialRegion } from '../model/contract.ts';
import type { EffectivePbr, PbrMapChannel, PbrTexturePresetId } from '../model/pbr-material.ts';

export type RenderStyle = 'pbr' | 'estilizado' | 'mecha90' | 'desenho' | 'ps1' | 'dreamcast' | 'holograma' | 'raiox';

export interface RenderStyleMeta {
  readonly id: RenderStyle;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly defaultOutline: boolean;
}

export const RENDER_STYLES: readonly RenderStyleMeta[] = [
  { id: 'pbr', label: 'PBR Estúdio', shortLabel: 'PBR', description: 'Verniz automotivo, panel lining e metal anisotrópico', defaultOutline: false },
  { id: 'estilizado', label: 'Estilizado HQ', shortLabel: 'HQ', description: 'Acabamento de figure colecionável com luz de borda', defaultOutline: false },
  { id: 'mecha90', label: 'Mecha 90s', shortLabel: '90s', description: 'Estética OVA / model kit anos 90 com brilho metálico duro', defaultOutline: true },
  { id: 'desenho', label: 'Anime / Cel', shortLabel: 'Cel', description: 'Sombreamento em faixas de anime com contorno de tinta', defaultOutline: true },
  { id: 'ps1', label: 'Retrô PS1', shortLabel: 'PS1', description: 'Vertex snapping, distorção afim de UV, Bayer 4×4 e 15-bit RGB555', defaultOutline: false },
  { id: 'dreamcast', label: 'Dreamcast', shortLabel: 'DC', description: 'Visual arcade 128-bit vibrante com especular nítido e Gouraud limpo', defaultOutline: false },
  { id: 'holograma', label: 'Holograma', shortLabel: 'Holo', description: 'Projeção holográfica GLSL com scanlines e borda Fresnel', defaultOutline: false },
  {
    id: 'raiox',
    label: 'Raio-X / Wireframe',
    shortLabel: 'X-Ray',
    description: 'Modo X-Ray transparente com wireframe para inspecionar componentes internos',
    defaultOutline: false,
  },
];

export function renderStyleMeta(style: RenderStyle): RenderStyleMeta {
  return RENDER_STYLES.find((s) => s.id === style) ?? RENDER_STYLES[0]!;
}

function softboxTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      const wy = Math.max(0, 1 - Math.pow(Math.abs((y / (size - 1)) * 2 - 1), 2.4));
      for (let x = 0; x < size; x += 1) {
        const wx = Math.max(0, 1 - Math.pow(Math.abs((x / (size - 1)) * 2 - 1), 2.4));
        const v = Math.round(Math.pow(wx * wy, 1.35) * 255);
        const i = (y * size + x) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  return texture;
}

function domeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#333d4b');
    grad.addColorStop(0.22, '#171c26');
    grad.addColorStop(0.41, '#0c1016');
    grad.addColorStop(0.475, '#59687e');
    grad.addColorStop(0.505, '#99abc4');
    grad.addColorStop(0.535, '#2b3240');
    grad.addColorStop(0.62, '#13171f');
    grad.addColorStop(1.0, '#1e2430');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Ambiente de estúdio PMREM (VehicleCraft): cúpula com horizonte e 7 softboxes balanceadas. */
export function bakeStudioEnvironment(pmrem: THREE.PMREMGenerator): THREE.Texture {
  const studio = new THREE.Scene();
  const disposables: { dispose: () => void }[] = [];
  const softbox = softboxTexture();
  const dome = domeTexture();
  const domeGeometry = new THREE.SphereGeometry(24, 32, 24);
  const domeMaterial = new THREE.MeshBasicMaterial({ map: dome, side: THREE.BackSide });
  disposables.push(softbox, dome, domeGeometry, domeMaterial);
  studio.add(new THREE.Mesh(domeGeometry, domeMaterial));
  const addSoftbox = (w: number, h: number, pos: readonly [number, number, number], look: readonly [number, number, number], rgb: readonly [number, number, number]): void => {
    const geometry = new THREE.PlaneGeometry(w, h);
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace),
      map: softbox,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(geometry, material);
    const panel = new THREE.Mesh(geometry, material);
    panel.position.set(...pos);
    panel.lookAt(...look);
    studio.add(panel);
  };
  addSoftbox(4.4, 14, [0, 7.4, 0.2], [0, 0, 0.2], [2.95, 2.9, 2.8]);
  addSoftbox(11, 16, [0, 8.2, 0], [0, 0, 0], [0.36, 0.4, 0.48]);
  addSoftbox(13, 2.2, [8.8, 2.2, 0.2], [0, 1, 0.2], [2.05, 2.15, 2.35]);
  addSoftbox(13, 2.2, [-8.8, 2.2, 0.2], [0, 1, 0.2], [1.55, 1.72, 2.05]);
  addSoftbox(5.6, 3.8, [6.4, 4.3, 7.2], [0, 0.85, 0.4], [2.45, 2.35, 2.2]);
  addSoftbox(5.8, 3.4, [-6.8, 3.4, 6.4], [0, 0.8, 0.4], [1.25, 1.42, 1.72]);
  addSoftbox(6.6, 3.0, [-2.2, 3.8, -8.6], [0, 0.9, -0.5], [2.25, 2.4, 2.65]);
  const target = pmrem.fromScene(studio, 0.016);
  for (const d of disposables) d.dispose();
  return target.texture;
}

/**
 * Mapa de normais de casca de laranja em 2 oitavas para o verniz automotivo (VehicleCraft material-factory.ts).
 * Compartilhado entre todas as placas envernizadas: custo único na inicialização.
 */
function makeClearcoatNormalMap(size = 128): THREE.DataTexture {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const coarse = fbm(u, v, 10, 71, 2);
      const fine = fbm(u, v, 28, 97, 2);
      heights[y * size + x] = coarse * 0.65 + fine * 0.35;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 0.75;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (xx: number, yy: number): number => heights[((yy + size) % size) * size + ((xx + size) % size)] ?? 0;
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3.5);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeToonRamp(levels: readonly number[]): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(levels), levels.length, 1, THREE.RedFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

const TOON_RAMPS: Readonly<Record<Finish, readonly number[]>> = {
  fosco: [115, 185, 240],
  acetinado: [98, 168, 226, 255],
  metalico: [76, 148, 212, 248, 255],
};

function dataTexture(
  data: Uint8ClampedArray,
  size: number,
  srgb: boolean,
  anisotropy: number,
  pixelated = false,
  scale = 1,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  const rep = scale / MATERIAL_TILE_METERS;
  texture.repeat.set(rep, rep);
  if (pixelated) {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
  } else {
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
  }
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const previewCache = new Map<string, string>();

/** Gera miniatura Data URL (64x64) de um canal PBR procedural para visualização ao vivo no editor de imagens PBR. */
export function bakePbrChannelPreviewUrl(
  region: MaterialRegion,
  finish: Finish,
  hex: string,
  preset: PbrTexturePresetId,
  channel: PbrMapChannel,
  effective?: EffectivePbr,
): string {
  const customImg = effective?.imagens[channel];
  if (customImg) return customImg;
  const rTag = effective?.customRugosidade ? Math.round(effective.rugosidade * 100) : 'd';
  const mTag = effective?.customMetalicidade ? Math.round(effective.metalicidade * 100) : 'd';
  const weather: PbrWeathering = effective
    ? { desgaste: effective.desgaste, ferrugem: effective.ferrugem, amassado: effective.amassado }
    : ZERO_WEATHERING;
  const wTag = `${Math.round(weather.desgaste * 100)}-${Math.round(weather.ferrugem * 100)}-${Math.round(weather.amassado * 100)}`;
  const key = `${region}|${finish}|${hex}|${preset}|${channel}|${rTag}|${mTag}|${wTag}`;
  const hit = previewCache.get(key);
  if (hit) return hit;

  const size = 64;
  const maps = bakeRegionMaps(region, finish, hex, 1, size, preset, weather);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imgData = ctx.createImageData(size, size);
  const out = imgData.data;
  if (channel === 'baseColor') {
    out.set(maps.baseColor);
  } else if (channel === 'normal') {
    out.set(maps.normal);
  } else if (channel === 'roughness') {
    const customR = effective?.customRugosidade ? effective.rugosidade : null;
    for (let i = 0; i < size * size; i += 1) {
      const baseG = customR !== null ? Math.round(Math.min(1, Math.max(0.04, customR * ((maps.roughnessDetail[i * 4 + 1] ?? 235) / 235))) * 255) : (maps.metallicRoughness[i * 4 + 1] ?? 128);
      out[i * 4] = baseG;
      out[i * 4 + 1] = baseG;
      out[i * 4 + 2] = baseG;
      out[i * 4 + 3] = 255;
    }
  } else {
    const customM = effective?.customMetalicidade ? Math.round(effective.metalicidade * 255) : null;
    for (let i = 0; i < size * size; i += 1) {
      const v = customM !== null ? customM : (maps.metallicRoughness[i * 4 + 2] ?? 0);
      out[i * 4] = v;
      out[i * 4 + 1] = v;
      out[i * 4 + 2] = v;
      out[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const url = canvas.toDataURL('image/png');
  if (previewCache.size > 160) previewCache.clear();
  previewCache.set(key, url);
  return url;
}

/** Redimensiona com segurança uma imagem enviada pelo usuário para até 512×512 (compatível com WebGL e receitas JSON). */
export function loadUploadedPbrImage(file: File, maxDim = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem PNG, JPG ou WebP.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Arquivo de imagem vazio.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem corrompida ou formato não suportado.'));
      img.onload = () => {
        const w = Math.max(1, img.naturalWidth || img.width);
        const h = Math.max(1, img.naturalHeight || img.height);
        const ratio = Math.min(1, maxDim / Math.max(w, h));
        const tw = Math.max(16, Math.round(w * ratio));
        const th = Math.max(16, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, tw, th);
        let url = canvas.toDataURL('image/png');
        if (url.length > 900_000) url = canvas.toDataURL('image/jpeg', 0.88);
        resolve(url);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/** Injeta luz de contorno Fresnel suave (usada em Estilizado HQ e Anime / Cel). */
function injectRimShader(material: THREE.Material, key: string, rimStrength: number, rimPower: number, specularBand: boolean): void {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      {
        vec3 rimN = normalize(vNormal);
        vec3 rimV = normalize(vViewPosition);
        float ndv = clamp(dot(rimN, rimV), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, ${rimPower.toFixed(2)});
        ${
          specularBand
            ? `float celBand = step(0.68, fresnel);
        gl_FragColor.rgb += vec3(0.86, 0.94, 1.0) * celBand * ${rimStrength.toFixed(2)};`
            : `gl_FragColor.rgb += vec3(0.88, 0.95, 1.0) * fresnel * ${rimStrength.toFixed(2)};`
        }
      }
      #include <dithering_fragment>
      `,
    );
  };
}

/** Injeta o shader autêntico de PlayStation 1 (RetroCraft Fase 2): vertex snapping + distorção afim de UV + Bayer 4x4 + 15-bit RGB555. */
function injectPs1Shader(material: THREE.Material, snapGrid = 148.0): void {
  material.customProgramCacheKey = () => `robocraft-ps1-affine-${snapGrid}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        varying float vPs1Depth;
        `,
      )
      .replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        vPs1Depth = max(0.25, abs(mvPosition.z));
        if (gl_Position.w != 0.0) {
          vec2 ps1Snap = vec2(${snapGrid.toFixed(1)}, ${(snapGrid * 0.75).toFixed(1)});
          vec2 ndc = gl_Position.xy / gl_Position.w;
          ndc = floor(ndc * ps1Snap + 0.5) / ps1Snap;
          gl_Position.xy = ndc * gl_Position.w;
        }
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
        #include <common>
        varying float vPs1Depth;
        `,
      )
      .replace(
        '#include <map_fragment>',
        `
        #ifdef USE_MAP
          vec2 ps1AffineUv = vMapUv + vec2(sin(vPs1Depth * 3.2), cos(vPs1Depth * 2.7)) * 0.0045;
          vec4 sampledDiffuseColor = texture2D( map, ps1AffineUv );
          diffuseColor *= sampledDiffuseColor;
        #endif
        `,
      )
      .replace(
        '#include <dithering_fragment>',
        `
        #include <dithering_fragment>
        {
          ivec2 px = ivec2(mod(floor(gl_FragCoord.xy), 4.0));
          int idx = px.y * 4 + px.x;
          float bayer = 0.0;
          if (idx == 0) bayer = 0.0; else if (idx == 1) bayer = 8.0; else if (idx == 2) bayer = 2.0; else if (idx == 3) bayer = 10.0;
          else if (idx == 4) bayer = 12.0; else if (idx == 5) bayer = 4.0; else if (idx == 6) bayer = 14.0; else if (idx == 7) bayer = 6.0;
          else if (idx == 8) bayer = 3.0; else if (idx == 9) bayer = 11.0; else if (idx == 10) bayer = 1.0; else if (idx == 11) bayer = 9.0;
          else if (idx == 12) bayer = 15.0; else if (idx == 13) bayer = 7.0; else if (idx == 14) bayer = 13.0; else bayer = 5.0;
          float dither = (bayer / 16.0 - 0.5) / 31.0;
          gl_FragColor.rgb = floor(clamp(gl_FragColor.rgb + dither, 0.0, 1.0) * 31.0 + 0.5) / 31.0;
        }
        `,
      );
  };
}

/** Shader GLSL customizado de projeção holográfica com scanlines animadas, grade espacial e Fresnel. */
function createHologramMaterial(hex: string, region: MaterialRegion, timeUniform: { value: number }): THREE.ShaderMaterial {
  const base = new THREE.Color(hex);
  const holoTint = region === 'emissivo' ? base.clone().lerp(new THREE.Color('#ffffff'), 0.4) : base.clone().lerp(new THREE.Color('#22d3ee'), 0.62);
  const rimTint = new THREE.Color('#67e8f9').lerp(base, 0.25);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uColor: { value: holoTint },
      uRimColor: { value: rimTint },
      uBoost: { value: region === 'emissivo' ? 1.85 : region === 'acento' ? 1.2 : 1.0 },
    },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewNormal = normalize(normalMatrix * objectNormal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform float uBoost;
      varying vec3 vWorldPos;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.1);
        float scan = 0.72 + 0.28 * sin(vWorldPos.y * 120.0 - uTime * 5.2);
        float pulse = 0.92 + 0.08 * sin(vWorldPos.y * 14.0 - uTime * 2.4);
        float gridY = smoothstep(0.94, 1.0, abs(sin(vWorldPos.y * 42.0)));
        float gridX = smoothstep(0.96, 1.0, abs(sin(vWorldPos.x * 42.0 + vWorldPos.z * 42.0)));
        float techGrid = max(gridY, gridX) * 0.24;
        vec3 col = mix(uColor * 0.65, uRimColor * 1.45, fresnel) * scan * pulse * uBoost + uRimColor * techGrid;
        float alpha = clamp(0.32 + fresnel * 0.62 + techGrid * 0.5 + (uBoost - 1.0) * 0.35, 0.28, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });
}

/**
 * Shader GLSL de inspeção Raio-X (X-Ray) com suporte total a SkinnedMesh:
 * - Blindagem externa (placa/acento): casco Fresnel translúcido sem escrita no depth-buffer para revelar o interior.
 * - Componentes internos (junta, emissivo e armação Tinpet): contraste diagnóstico âmbar/ciano nítido através do casco.
 */
export function createXrayMaterial(
  hex: string,
  region: MaterialRegion,
  timeUniform: { value: number },
  internalFrame = false,
): THREE.ShaderMaterial {
  const base = new THREE.Color(hex);
  const isOuterShell = !internalFrame && (region === 'placa' || region === 'acento');

  let coreColor: THREE.Color;
  let rimColor: THREE.Color;
  let baseAlpha: number;
  let rimAlpha: number;
  let fresnelPower: number;
  let scanStrength: number;

  if (internalFrame) {
    // Endoesqueleto Tinpet interno em âmbar diagnóstico de alta legibilidade
    coreColor = new THREE.Color('#d97706');
    rimColor = new THREE.Color('#fef08a');
    baseAlpha = 0.78;
    rimAlpha = 0.22;
    fresnelPower = 1.65;
    scanStrength = 0.08;
  } else if (region === 'emissivo') {
    // Núcleos de energia, sensores ópticos e bocais internos
    coreColor = base.clone().lerp(new THREE.Color('#22d3ee'), 0.45);
    rimColor = new THREE.Color('#e0f2fe');
    baseAlpha = 0.88;
    rimAlpha = 0.12;
    fresnelPower = 1.4;
    scanStrength = 0.06;
  } else if (region === 'junta') {
    // Juntas mecânicas, pistões hidráulicos e atuadores internos
    coreColor = new THREE.Color('#0284c7').lerp(new THREE.Color('#38bdf8'), 0.35);
    rimColor = new THREE.Color('#bae6fd');
    baseAlpha = 0.56;
    rimAlpha = 0.32;
    fresnelPower = 1.8;
    scanStrength = 0.1;
  } else if (region === 'acento') {
    // Placas secundárias de blindagem: quase totalmente transparentes no centro, borda azul-ciano nítida
    coreColor = new THREE.Color('#0369a1').lerp(base, 0.18);
    rimColor = new THREE.Color('#38bdf8');
    baseAlpha = 0.12;
    rimAlpha = 0.44;
    fresnelPower = 2.15;
    scanStrength = 0.14;
  } else {
    // Casco principal (placa): vidro radiográfico ultra-transparente revelando o chassi e juntas internas
    coreColor = new THREE.Color('#0284c7').lerp(base, 0.12);
    rimColor = new THREE.Color('#38bdf8');
    baseAlpha = 0.075;
    rimAlpha = 0.38;
    fresnelPower = 2.25;
    scanStrength = 0.16;
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uCoreColor: { value: coreColor },
      uRimColor: { value: rimColor },
      uBaseAlpha: { value: baseAlpha },
      uRimAlpha: { value: rimAlpha },
      uFresnelPower: { value: fresnelPower },
      uScanStrength: { value: scanStrength },
    },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewNormal = normalize(normalMatrix * objectNormal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uBaseAlpha;
      uniform float uRimAlpha;
      uniform float uFresnelPower;
      uniform float uScanStrength;
      varying vec3 vWorldPos;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), uFresnelPower);
        float sweep = smoothstep(0.86, 1.0, 0.5 + 0.5 * sin(vWorldPos.y * 10.5 - uTime * 2.2));
        float fineLines = 0.92 + 0.08 * sin(vWorldPos.y * 85.0);
        vec3 col = mix(uCoreColor, uRimColor, clamp(fresnel * 1.15 + sweep * uScanStrength, 0.0, 1.0)) * fineLines;
        float alpha = clamp(uBaseAlpha + fresnel * uRimAlpha + sweep * uScanStrength * 0.45, 0.04, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: !isOuterShell,
    side: THREE.FrontSide,
  });
}

function boostSaturation(hex: string, satDelta: number, lightDelta: number): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, Math.max(0, hsl.s + satDelta)), Math.min(0.95, Math.max(0.06, hsl.l + lightDelta)));
  return c;
}

/**
 * Cache unificado de materiais PBR + Shaders Artísticos (VehicleCraft / RetroCraft).
 * Reaproveita os mapas CPU assados entre estilos para trocas de shader instantâneas.
 */
export class PbrMaterials {
  private readonly mapsCache = new Map<string, MaterialMaps>();
  private readonly matCache = new Map<string, THREE.Material>();
  private readonly customImageCache = new Map<string, HTMLImageElement>();
  private readonly usedKeys = new Set<string>();
  private readonly clearcoatNormal: THREE.DataTexture;
  private readonly ramps: Record<Finish, THREE.DataTexture>;
  readonly timeUniform = { value: 0 };

  constructor(
    private readonly anisotropy: number,
    private readonly onTextureLoaded?: () => void,
  ) {
    this.clearcoatNormal = makeClearcoatNormalMap(128);
    this.ramps = {
      fosco: makeToonRamp(TOON_RAMPS.fosco),
      acetinado: makeToonRamp(TOON_RAMPS.acetinado),
      metalico: makeToonRamp(TOON_RAMPS.metalico),
    };
  }

  /** Marca o início de uma reconstrução de cena para poda segura de materiais antigos. */
  beginBuild(): void {
    this.usedKeys.clear();
  }

  /** Remove materiais cacheados que não estão mais em uso caso o cache ultrapasse o teto (evita vazamento ao arrastar sliders). */
  pruneUnused(maxEntries = 110): void {
    if (this.matCache.size <= maxEntries) return;
    for (const [key, material] of this.matCache.entries()) {
      if (this.matCache.size <= maxEntries) break;
      if (this.usedKeys.has(key)) continue;
      this.disposeMaterial(material);
      this.matCache.delete(key);
    }
  }

  private disposeMaterial(material: THREE.Material): void {
    const m = material as THREE.MeshPhysicalMaterial;
    for (const tex of new Set([m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap])) {
      if (tex && tex !== this.clearcoatNormal) tex.dispose();
    }
    material.dispose();
  }

  private mapsFor(
    region: MaterialRegion,
    hex: string,
    finish: Finish,
    preset: PbrTexturePresetId = 'padrao',
    weathering: PbrWeathering = ZERO_WEATHERING,
    paintPattern: PaintPattern = 'solido',
    accentHex?: string,
  ): MaterialMaps {
    const wKey = `${Math.round(weathering.desgaste * 100)}-${Math.round(weathering.ferrugem * 100)}-${Math.round(weathering.amassado * 100)}`;
    const patKey = region === 'placa' && paintPattern !== 'solido' ? `${paintPattern}:${accentHex ?? ''}` : 'solido';
    const key = `${region}|${hex}|${finish}|${preset}|${wKey}|${patKey}`;
    let maps = this.mapsCache.get(key);
    if (!maps) {
      if (this.mapsCache.size > 96) this.mapsCache.clear();
      maps = bakeRegionMaps(region, finish, hex, 1, 256, preset, weathering, paintPattern, accentHex);
      this.mapsCache.set(key, maps);
    }
    return maps;
  }

  private customImageTexture(dataUrl: string, srgb: boolean, scale: number, pixelated = false): THREE.Texture {
    let img = this.customImageCache.get(dataUrl);
    const tex = new THREE.Texture();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    const rep = scale / MATERIAL_TILE_METERS;
    tex.repeat.set(rep, rep);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (pixelated) {
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
    } else {
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = this.anisotropy;
    }

    if (img) {
      tex.image = img;
      if (img.complete && img.naturalWidth > 0) {
        tex.needsUpdate = true;
      } else {
        img.addEventListener(
          'load',
          () => {
            tex.needsUpdate = true;
            this.onTextureLoaded?.();
          },
          { once: true },
        );
      }
      return tex;
    }

    img = new Image();
    if (this.customImageCache.size > 48) this.customImageCache.clear();
    this.customImageCache.set(dataUrl, img);
    tex.image = img;
    img.onload = () => {
      tex.needsUpdate = true;
      this.onTextureLoaded?.();
    };
    img.src = dataUrl;
    return tex;
  }

  get(
    region: MaterialRegion,
    hex: string,
    finish: Finish,
    style: RenderStyle = 'pbr',
    effective?: EffectivePbr,
    paintPattern: PaintPattern = 'solido',
    accentHex?: string,
  ): THREE.Material {
    const pbrKey = effective?.cacheKey ?? 'default';
    const patKey = region === 'placa' && paintPattern !== 'solido' ? `${paintPattern}:${accentHex ?? ''}` : 'solido';
    const key = `${style}|${region}|${hex}|${finish}|${pbrKey}|${patKey}`;
    this.usedKeys.add(key);
    const hit = this.matCache.get(key);
    if (hit) return hit;

    const preset: PbrTexturePresetId = effective?.texturaPreset ?? 'padrao';
    const scale = effective?.escalaTextura ?? 1;
    const weathering: PbrWeathering = effective
      ? { desgaste: effective.desgaste, ferrugem: effective.ferrugem, amassado: effective.amassado }
      : ZERO_WEATHERING;
    const customAlbedo = effective?.imagens.baseColor;
    const customNormal = effective?.imagens.normal;
    const customRough = effective?.imagens.roughness;
    const customMetal = effective?.imagens.metalness;

    let material: THREE.Material;

    if (style === 'holograma') {
      material = createHologramMaterial(hex, region, this.timeUniform);
    } else if (style === 'raiox') {
      material = createXrayMaterial(hex, region, this.timeUniform, false);
    } else if (style === 'ps1') {
      const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
      const map = customAlbedo
        ? this.customImageTexture(customAlbedo, true, scale, true)
        : dataTexture(maps.baseColor, maps.size, true, 1, true, scale);
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ map });
      } else {
        material = new THREE.MeshLambertMaterial({ map });
      }
      injectPs1Shader(material, 148.0);
    } else if (style === 'mecha90') {
      const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
      const map = customAlbedo
        ? this.customImageTexture(customAlbedo, true, scale)
        : dataTexture(maps.baseColor, maps.size, true, this.anisotropy, false, scale);
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ color: boostSaturation(hex, 0.22, 0.08) });
      } else {
        const phong = new THREE.MeshPhongMaterial({
          color: boostSaturation('#ffffff', 0, 0.02),
          map,
          specular: new THREE.Color(region === 'junta' ? '#c8d7ea' : '#f1f5f9'),
          shininess: region === 'junta' ? 92 : finish === 'metalico' ? 78 : 42,
          flatShading: false,
        });
        injectRimShader(phong, `robocraft-mecha90-${region}`, region === 'junta' ? 0.42 : 0.36, 2.2, true);
        material = phong;
      }
    } else if (style === 'dreamcast') {
      const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
      const map = customAlbedo
        ? this.customImageTexture(customAlbedo, true, scale)
        : dataTexture(maps.baseColor, maps.size, true, this.anisotropy, false, scale);
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ color: boostSaturation(hex, 0.24, 0.1) });
      } else {
        const dc = new THREE.MeshPhongMaterial({
          color: boostSaturation('#ffffff', 0.06, 0.04),
          map,
          specular: new THREE.Color(region === 'junta' ? '#dbeafe' : '#fff7ed'),
          shininess: region === 'junta' ? 74 : 52,
        });
        injectRimShader(dc, `robocraft-dreamcast-${region}`, 0.32, 2.5, false);
        material = dc;
      }
    } else if (style === 'desenho') {
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ color: boostSaturation(hex, 0.14, 0.04) });
      } else {
        const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
        const map = customAlbedo
          ? this.customImageTexture(customAlbedo, true, scale)
          : dataTexture(maps.baseColor, maps.size, true, this.anisotropy, false, scale);
        const toon = new THREE.MeshToonMaterial({
          color: boostSaturation('#ffffff', 0, 0.02),
          map,
          gradientMap: region === 'junta' ? this.ramps.metalico : this.ramps[finish],
        });
        injectRimShader(toon, `robocraft-cel-${region}`, region === 'junta' ? 0.3 : 0.24, 2.4, true);
        material = toon;
      }
    } else if (style === 'estilizado') {
      const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
      const map = customAlbedo
        ? this.customImageTexture(customAlbedo, true, scale)
        : dataTexture(maps.baseColor, maps.size, true, this.anisotropy, false, scale);
      if (region === 'emissivo') {
        const glow = effective?.customBrilho ? 0.4 + effective.brilho * 3.2 : 2.2;
        material = new THREE.MeshStandardMaterial({
          color: '#10141b',
          emissive: customAlbedo ? new THREE.Color('#ffffff') : boostSaturation(hex, 0.2, 0.1),
          emissiveMap: map,
          emissiveIntensity: glow,
          roughness: effective?.customRugosidade ? effective.rugosidade : 0.2,
          metalness: effective?.customMetalicidade ? effective.metalicidade : 0,
        });
      } else {
        const normalTex = customNormal
          ? this.customImageTexture(customNormal, false, scale)
          : dataTexture(maps.normal, maps.size, false, this.anisotropy, false, scale);
        const nScale = effective ? effective.forcaNormal * 0.45 : 0.24;
        const brilho = effective?.customBrilho ? effective.brilho : region === 'placa' ? 0.35 : 0.1;
        const phys = new THREE.MeshPhysicalMaterial({
          color: customAlbedo ? new THREE.Color('#ffffff') : boostSaturation('#ffffff', 0, 0.08),
          map,
          normalMap: normalTex,
          normalScale: new THREE.Vector2(nScale, nScale),
          roughness: effective?.customRugosidade ? effective.rugosidade : region === 'junta' ? 0.3 : 0.42,
          metalness: effective?.customMetalicidade ? effective.metalicidade : region === 'junta' ? 0.55 : 0.04,
          clearcoat: brilho,
          clearcoatRoughness: Math.max(0.04, 0.4 - brilho * 0.34),
          sheen: region === 'placa' || region === 'acento' ? 0.45 : 0,
          sheenRoughness: 0.5,
          sheenColor: new THREE.Color('#e0f2fe'),
          envMapIntensity: effective?.customBrilho ? 0.5 + brilho * 1.35 : 0.85,
        });
        injectRimShader(phys, `robocraft-stylized-${region}`, region === 'junta' ? 0.46 : 0.52, 2.05, false);
        material = phys;
      }
    } else {
      // PBR Estúdio (VehicleCraft): mapas assados + controles avançados de rugosidade/metal/brilho + desgaste/ferrugem/amassado!
      const maps = this.mapsFor(region, hex, finish, preset, weathering, paintPattern, accentHex);
      const map = customAlbedo
        ? this.customImageTexture(customAlbedo, true, scale)
        : dataTexture(maps.baseColor, maps.size, true, this.anisotropy, false, scale);
      if (region === 'emissivo') {
        const glow = effective?.customBrilho ? 0.35 + effective.brilho * 3.1 : 1.75;
        material = new THREE.MeshStandardMaterial({
          color: '#101215',
          emissive: '#ffffff',
          emissiveMap: map,
          emissiveIntensity: glow,
          roughness: effective?.customRugosidade ? effective.rugosidade : 0.28,
          metalness: effective?.customMetalicidade ? effective.metalicidade : 0,
        });
      } else {
        const normalTex = customNormal
          ? this.customImageTexture(customNormal, false, scale)
          : dataTexture(maps.normal, maps.size, false, this.anisotropy, false, scale);
        const normalStr = effective ? effective.forcaNormal : 0.85;

        const useScalarPbr = Boolean(
          effective && (effective.customRugosidade || effective.customMetalicidade || customRough || customMetal),
        );

        let roughnessMap: THREE.Texture | null = null;
        let metalnessMap: THREE.Texture | null = null;
        let roughness = 1;
        let metalness = 1;

        if (!useScalarPbr) {
          const mrTex = dataTexture(maps.metallicRoughness, maps.size, false, this.anisotropy, false, scale);
          roughnessMap = mrTex;
          metalnessMap = mrTex;
          roughness = 1;
          metalness = 1;
        } else {
          if (customRough) {
            roughnessMap = this.customImageTexture(customRough, false, scale);
            roughness = effective!.customRugosidade ? Math.min(1, Math.max(0.04, effective!.rugosidade * 1.15)) : 1.0;
          } else {
            roughnessMap = dataTexture(maps.roughnessDetail, maps.size, false, this.anisotropy, false, scale);
            roughness = effective!.rugosidade;
          }
          if (customMetal) {
            metalnessMap = this.customImageTexture(customMetal, false, scale);
            metalness = effective!.customMetalicidade ? effective!.metalicidade : 1.0;
          } else {
            metalnessMap = null;
            metalness = effective!.metalicidade;
          }
        }

        const baseCoat = clearcoatFor(finish, region);
        const hasCustomGloss = Boolean(effective?.customBrilho);
        const coatAtten = Math.max(0.06, 1 - weathering.ferrugem * 0.86 - weathering.desgaste * 0.32);
        const clearcoat = (hasCustomGloss ? effective!.brilho : baseCoat.clearcoat) * coatAtten;
        const clearcoatRoughness = Math.min(
          0.95,
          (hasCustomGloss ? Math.max(0.03, 0.46 - effective!.brilho * 0.43) : baseCoat.clearcoatRoughness) +
            weathering.ferrugem * 0.45 +
            weathering.desgaste * 0.16,
        );
        const envMapIntensity = hasCustomGloss
          ? 0.45 + effective!.brilho * 1.55
          : region === 'junta'
            ? 1.25
            : 1.08;
        const specularIntensity = (hasCustomGloss ? 0.3 + effective!.brilho * 0.7 : 1.0) * Math.max(0.35, 1 - weathering.ferrugem * 0.55);
        const iridescence = hasCustomGloss
          ? (effective!.metalicidade > 0.5 && effective!.brilho > 0.65 ? 0.18 : 0)
          : region === 'placa' && finish === 'metalico'
            ? 0.16
            : 0;

        const phys = new THREE.MeshPhysicalMaterial({
          map,
          normalMap: normalTex,
          normalScale: new THREE.Vector2(normalStr, normalStr),
          roughnessMap,
          metalnessMap,
          roughness,
          metalness,
          clearcoat,
          clearcoatRoughness,
          clearcoatNormalMap: clearcoat > 0.05 ? this.clearcoatNormal : null,
          clearcoatNormalScale: clearcoat > 0.05 ? new THREE.Vector2(0.14, 0.14) : new THREE.Vector2(0, 0),
          anisotropy: region === 'junta' || preset === 'aco_escovado' ? 0.62 : 0,
          anisotropyRotation: region === 'junta' || preset === 'aco_escovado' ? Math.PI * 0.5 : 0,
          iridescence,
          iridescenceIOR: 1.35,
          specularIntensity,
          envMapIntensity,
        });
        material = phys;
      }
    }

    material.userData.cached = true;
    this.matCache.set(key, material);
    return material;
  }

  /** Material X-Ray de alto contraste para o endoesqueleto interno (Tinpet) em modo Raio-X. */
  getInternalXray(hex: string): THREE.Material {
    const key = `raiox|internal|${hex}`;
    this.usedKeys.add(key);
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const mat = createXrayMaterial(hex, 'junta', this.timeUniform, true);
    mat.userData.cached = true;
    this.matCache.set(key, mat);
    return mat;
  }

  /** Overlay wireframe transparente para o modo Raio-X (suporta Mesh e SkinnedMesh sem alocação extra de geometria). */
  getXrayWireframe(region: MaterialRegion, internalFrame = false): THREE.MeshBasicMaterial {
    const key = `raiox|wire|${internalFrame ? 'internal' : region}`;
    this.usedKeys.add(key);
    const hit = this.matCache.get(key);
    if (hit) return hit as THREE.MeshBasicMaterial;

    const color = internalFrame
      ? '#fbbf24'
      : region === 'emissivo'
        ? '#67e8f9'
        : region === 'junta'
          ? '#38bdf8'
          : region === 'acento'
            ? '#0ea5e9'
            : '#0284c7';
    const opacity = internalFrame
      ? 0.56
      : region === 'emissivo'
        ? 0.52
        : region === 'junta'
          ? 0.34
          : region === 'acento'
            ? 0.34
            : 0.24;

    const mat = new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    mat.userData.cached = true;
    this.matCache.set(key, mat);
    return mat;
  }

  update(elapsedSeconds: number): void {
    this.timeUniform.value = elapsedSeconds;
  }

  dispose(): void {
    for (const material of this.matCache.values()) {
      this.disposeMaterial(material);
    }
    this.clearcoatNormal.dispose();
    for (const ramp of Object.values(this.ramps)) ramp.dispose();
    this.matCache.clear();
    this.mapsCache.clear();
    this.customImageCache.clear();
    this.usedKeys.clear();
  }
}
