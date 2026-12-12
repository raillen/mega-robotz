// Materiais PBR e luz de estúdio para o visualizador, trazidos do VehicleCraft
// (src/rendering/materials/material-factory.ts e src/rendering/viewport/viewport.ts, MIT, © 2026 Raillen):
// MeshPhysicalMaterial com mapas de cor, normal e rugosidade/metal assados na CPU, verniz na placa e um
// ambiente de estúdio (cúpula escura, faixa de horizonte e softboxes) passado pelo PMREM para os reflexos.

import * as THREE from 'three';

import { bakeRegionMaps, clearcoatFor, MATERIAL_TILE_METERS, type MaterialMaps } from '../core/materials/recipes.ts';
import { composeTexturedMaps, type TextureLibrary } from '../core/materials/texture-sets.ts';
import type { Finish } from '../model/appearance.ts';
import type { MaterialRegion } from '../model/contract.ts';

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
    grad.addColorStop(0.0, '#2a313c');
    grad.addColorStop(0.24, '#141820');
    grad.addColorStop(0.41, '#0b0e13');
    grad.addColorStop(0.475, '#4d5a6d');
    grad.addColorStop(0.505, '#8696ac');
    grad.addColorStop(0.535, '#262c37');
    grad.addColorStop(0.62, '#12151b');
    grad.addColorStop(1.0, '#1b1f27');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Ambiente de estúdio para os reflexos: cúpula com faixa de horizonte, softbox no teto, nas laterais e atrás. */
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
  addSoftbox(4.2, 14, [0, 7.4, 0.2], [0, 0, 0.2], [2.75, 2.7, 2.6]);
  addSoftbox(11, 16, [0, 8.2, 0], [0, 0, 0], [0.32, 0.36, 0.44]);
  addSoftbox(13, 2.1, [8.8, 2.2, 0.2], [0, 1, 0.2], [1.9, 2.0, 2.2]);
  addSoftbox(13, 2.1, [-8.8, 2.2, 0.2], [0, 1, 0.2], [1.45, 1.6, 1.9]);
  addSoftbox(5.4, 3.6, [6.4, 4.3, 7.2], [0, 0.85, 0.4], [2.25, 2.15, 2.0]);
  addSoftbox(5.8, 3.4, [-6.8, 3.4, 6.4], [0, 0.8, 0.4], [1.15, 1.32, 1.62]);
  addSoftbox(6.4, 2.8, [-2.2, 3.8, -8.6], [0, 0.9, -0.5], [2.05, 2.2, 2.45]);
  const target = pmrem.fromScene(studio, 0.018);
  for (const d of disposables) d.dispose();
  return target.texture;
}

function dataTexture(data: Uint8ClampedArray, size: number, srgb: boolean, anisotropy: number, tileMeters = MATERIAL_TILE_METERS): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / tileMeters, 1 / tileMeters);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Guarda um material por região, cor e acabamento. Assar os mapas custa algumas dezenas de milissegundos,
 * então cada combinação é feita uma vez e reaproveitada entre robôs.
 */
export class PbrMaterials {
  private readonly cache = new Map<string, THREE.Material>();

  constructor(private readonly anisotropy: number) {}

  private library: TextureLibrary | undefined;

  /** Texturas prontas (public/texturas/). Trocar a biblioteca descarta os materiais montados com a anterior. */
  setLibrary(library: TextureLibrary | undefined): void {
    this.library = library;
    for (const [key, material] of [...this.cache]) {
      if (key.endsWith('|tex')) {
        disposeMaterial(material);
        this.cache.delete(key);
      }
    }
  }

  hasLibrary(): boolean {
    return this.library !== undefined;
  }

  /** `textured`: usa as texturas prontas quando houver; sem elas (ou na região sem textura), a receita assada. */
  get(region: MaterialRegion, hex: string, finish: Finish, textured = false): THREE.Material {
    const fromLibrary = textured && this.library ? composeTexturedMaps(this.library, region, finish, hex, 512) : undefined;
    const key = `${region}|${hex}|${finish}${fromLibrary ? '|tex' : ''}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const maps: MaterialMaps = fromLibrary ?? bakeRegionMaps(region, finish, hex);
    const tile = fromLibrary?.tileMeters ?? MATERIAL_TILE_METERS;
    const map = dataTexture(maps.baseColor, maps.size, true, this.anisotropy, tile);
    let material: THREE.Material;
    if (region === 'emissivo') {
      material = new THREE.MeshStandardMaterial({
        color: '#101215',
        emissive: '#ffffff',
        emissiveMap: map,
        emissiveIntensity: 1.6,
        roughness: 0.35,
        metalness: 0,
      });
    } else {
      const coat = clearcoatFor(finish, region);
      material = new THREE.MeshPhysicalMaterial({
        map,
        normalMap: dataTexture(maps.normal, maps.size, false, this.anisotropy, tile),
        normalScale: new THREE.Vector2(0.9, 0.9),
        // O mapa já traz os valores: os fatores ficam em 1 para não multiplicar duas vezes (glTF faz igual).
        roughnessMap: dataTexture(maps.metallicRoughness, maps.size, false, this.anisotropy, tile),
        metalnessMap: null,
        roughness: 1,
        metalness: 1,
        clearcoat: coat.clearcoat,
        clearcoatRoughness: coat.clearcoatRoughness,
        envMapIntensity: region === 'junta' ? 1.15 : 1,
      });
      (material as THREE.MeshPhysicalMaterial).metalnessMap = (material as THREE.MeshPhysicalMaterial).roughnessMap;
    }
    material.userData.cached = true;
    this.cache.set(key, material);
    return material;
  }

  dispose(): void {
    for (const material of this.cache.values()) disposeMaterial(material);
    this.cache.clear();
  }
}

function disposeMaterial(material: THREE.Material): void {
  const m = material as THREE.MeshPhysicalMaterial;
  for (const tex of new Set([m.map, m.normalMap, m.roughnessMap, m.emissiveMap])) tex?.dispose();
  material.dispose();
}
