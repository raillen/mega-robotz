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

import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS, type MaterialMaps } from '../core/materials/recipes.ts';
import { fbm } from '../core/materials/noise.ts';
import type { Finish } from '../model/appearance.ts';
import type { MaterialRegion } from '../model/contract.ts';

export type RenderStyle = 'pbr' | 'estilizado' | 'desenho' | 'ps1' | 'holograma';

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
  { id: 'desenho', label: 'Anime / Cel', shortLabel: 'Cel', description: 'Sombreamento em faixas de anime com contorno de tinta', defaultOutline: true },
  { id: 'ps1', label: 'Retrô PS1', shortLabel: 'PS1', description: 'Vertex snapping, dithering Bayer 4×4 e 15-bit RGB555', defaultOutline: false },
  { id: 'holograma', label: 'Holograma', shortLabel: 'Holo', description: 'Projeção holográfica GLSL com scanlines e borda Fresnel', defaultOutline: false },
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

function dataTexture(data: Uint8ClampedArray, size: number, srgb: boolean, anisotropy: number, pixelated = false): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / MATERIAL_TILE_METERS, 1 / MATERIAL_TILE_METERS);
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

/** Injeta o shader autêntico de PlayStation 1 (RetroCraft): vertex snapping em clip-space + Bayer 4x4 + 15-bit RGB555. */
function injectPs1Shader(material: THREE.Material, snapGrid = 148.0): void {
  material.customProgramCacheKey = () => `robocraft-ps1-${snapGrid}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      if (gl_Position.w != 0.0) {
        vec2 ps1Snap = vec2(${snapGrid.toFixed(1)}, ${(snapGrid * 0.75).toFixed(1)});
        vec2 ndc = gl_Position.xy / gl_Position.w;
        ndc = floor(ndc * ps1Snap + 0.5) / ps1Snap;
        gl_Position.xy = ndc * gl_Position.w;
      }
      `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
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
      varying vec3 vWorldPos;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewNormal = normalize(normalMatrix * normal);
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
  private readonly clearcoatNormal: THREE.DataTexture;
  private readonly ramps: Record<Finish, THREE.DataTexture>;
  readonly timeUniform = { value: 0 };

  constructor(private readonly anisotropy: number) {
    this.clearcoatNormal = makeClearcoatNormalMap(128);
    this.ramps = {
      fosco: makeToonRamp(TOON_RAMPS.fosco),
      acetinado: makeToonRamp(TOON_RAMPS.acetinado),
      metalico: makeToonRamp(TOON_RAMPS.metalico),
    };
  }

  private mapsFor(region: MaterialRegion, hex: string, finish: Finish): MaterialMaps {
    const key = `${region}|${hex}|${finish}`;
    let maps = this.mapsCache.get(key);
    if (!maps) {
      maps = bakeRegionMaps(region, finish, hex);
      this.mapsCache.set(key, maps);
    }
    return maps;
  }

  get(region: MaterialRegion, hex: string, finish: Finish, style: RenderStyle = 'pbr'): THREE.Material {
    const key = `${style}|${region}|${hex}|${finish}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;

    let material: THREE.Material;

    if (style === 'holograma') {
      material = createHologramMaterial(hex, region, this.timeUniform);
    } else if (style === 'ps1') {
      const maps = this.mapsFor(region, hex, finish);
      const map = dataTexture(maps.baseColor, maps.size, true, 1, true);
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ map });
      } else {
        material = new THREE.MeshLambertMaterial({ map });
      }
      injectPs1Shader(material, 148.0);
    } else if (style === 'desenho') {
      if (region === 'emissivo') {
        material = new THREE.MeshBasicMaterial({ color: boostSaturation(hex, 0.14, 0.04) });
      } else {
        const maps = this.mapsFor(region, hex, finish);
        const map = dataTexture(maps.baseColor, maps.size, true, this.anisotropy);
        const toon = new THREE.MeshToonMaterial({
          color: boostSaturation('#ffffff', 0, 0.02),
          map,
          gradientMap: region === 'junta' ? this.ramps.metalico : this.ramps[finish],
        });
        injectRimShader(toon, `robocraft-cel-${region}`, region === 'junta' ? 0.3 : 0.24, 2.4, true);
        material = toon;
      }
    } else if (style === 'estilizado') {
      const maps = this.mapsFor(region, hex, finish);
      const map = dataTexture(maps.baseColor, maps.size, true, this.anisotropy);
      if (region === 'emissivo') {
        material = new THREE.MeshStandardMaterial({
          color: '#10141b',
          emissive: boostSaturation(hex, 0.2, 0.1),
          emissiveMap: map,
          emissiveIntensity: 2.2,
          roughness: 0.2,
          metalness: 0,
        });
      } else {
        // Estilizado HQ: acabamento vinil colecionável / Bandai Hi-Metal R, menos ruído áspero e forte luz de borda Fresnel.
        const phys = new THREE.MeshPhysicalMaterial({
          color: boostSaturation('#ffffff', 0, 0.08),
          map,
          normalMap: dataTexture(maps.normal, maps.size, false, this.anisotropy),
          normalScale: new THREE.Vector2(0.24, 0.24),
          roughness: region === 'junta' ? 0.3 : 0.42,
          metalness: region === 'junta' ? 0.55 : 0.04,
          clearcoat: region === 'placa' ? 0.35 : 0.1,
          clearcoatRoughness: 0.26,
          sheen: region === 'placa' || region === 'acento' ? 0.45 : 0,
          sheenRoughness: 0.5,
          sheenColor: new THREE.Color('#e0f2fe'),
          envMapIntensity: 0.85,
        });
        injectRimShader(phys, `robocraft-stylized-${region}`, region === 'junta' ? 0.46 : 0.52, 2.05, false);
        material = phys;
      }
    } else {
      // PBR Estúdio (VehicleCraft): mapas assados + casca de laranja em 2 camadas + anisotropia + iridescência.
      const maps = this.mapsFor(region, hex, finish);
      const map = dataTexture(maps.baseColor, maps.size, true, this.anisotropy);
      if (region === 'emissivo') {
        material = new THREE.MeshStandardMaterial({
          color: '#101215',
          emissive: '#ffffff',
          emissiveMap: map,
          emissiveIntensity: 1.75,
          roughness: 0.28,
          metalness: 0,
        });
      } else {
        const coat = clearcoatFor(finish, region);
        const mrTex = dataTexture(maps.metallicRoughness, maps.size, false, this.anisotropy);
        const phys = new THREE.MeshPhysicalMaterial({
          map,
          normalMap: dataTexture(maps.normal, maps.size, false, this.anisotropy),
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: mrTex,
          metalnessMap: mrTex,
          roughness: 1,
          metalness: 1,
          clearcoat: coat.clearcoat,
          clearcoatRoughness: coat.clearcoatRoughness,
          clearcoatNormalMap: coat.clearcoat > 0 ? this.clearcoatNormal : null,
          clearcoatNormalScale: coat.clearcoat > 0 ? new THREE.Vector2(0.14, 0.14) : new THREE.Vector2(0, 0),
          anisotropy: region === 'junta' ? 0.62 : 0,
          anisotropyRotation: region === 'junta' ? Math.PI * 0.5 : 0,
          iridescence: region === 'placa' && finish === 'metalico' ? 0.16 : 0,
          iridescenceIOR: 1.35,
          envMapIntensity: region === 'junta' ? 1.25 : 1.08,
        });
        material = phys;
      }
    }

    material.userData.cached = true;
    this.matCache.set(key, material);
    return material;
  }

  update(elapsedSeconds: number): void {
    this.timeUniform.value = elapsedSeconds;
  }

  dispose(): void {
    for (const material of this.matCache.values()) {
      const m = material as THREE.MeshPhysicalMaterial;
      for (const tex of new Set([m.map, m.normalMap, m.roughnessMap, m.emissiveMap])) {
        if (tex && tex !== this.clearcoatNormal) tex.dispose();
      }
      material.dispose();
    }
    this.clearcoatNormal.dispose();
    for (const ramp of Object.values(this.ramps)) ramp.dispose();
    this.matCache.clear();
    this.mapsCache.clear();
  }
}
