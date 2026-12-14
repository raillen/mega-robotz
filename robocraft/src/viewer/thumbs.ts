// Miniaturas dos cartões (Roadmap item 14):
// usa um único WebGLRenderer fora de tela reutilizável (132×132) com iluminação de estúdio,
// mantendo fallback automático para o renderizador de software da CLI quando WebGL não estiver disponível.

import * as THREE from 'three';

import { partThumbnailRgba, robotThumbnailRgba } from '../export/thumbnail.ts';
import { generatePart } from '../generators/part.ts';
import { buildRobot, recipeFromModel, type Robot } from '../generators/robot.ts';
import type { PartModel } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import { MATERIAL_REGIONS, type ChassisId, type GeneratedPart, type MeshData, type Palette, type VisualFamily } from '../model/contract.ts';
import type { ArchetypePreset } from '../model/customization.ts';
import { familyRecipe } from '../studio/studio.ts';

const SIZE = 132;
const cache = new Map<string, string>();
const queue: { key: string; make: () => string; done: (url: string) => void }[] = [];
let scheduled = false;

interface OffscreenStudio {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.OrthographicCamera;
  readonly root: THREE.Group;
}

let studio: OffscreenStudio | null | undefined;

function getOffscreenStudio(): OffscreenStudio | null {
  if (studio !== undefined) return studio;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#ffffff', '#334155', 1.35);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#fff8f0', 2.2);
    key.position.set(2.4, 4.2, 3.6);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#bae6fd', 0.95);
    rim.position.set(-2.8, 2.2, -2.6);
    scene.add(rim);

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 40);
    const root = new THREE.Group();
    scene.add(root);

    studio = { renderer, scene, camera, root };
    return studio;
  } catch {
    studio = null;
    return null;
  }
}

function meshDataToThree(mesh: MeshData): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  return geo;
}

function makeThumbMaterial(region: (typeof MATERIAL_REGIONS)[number], hex: string): THREE.Material {
  if (region === 'emissivo') {
    return new THREE.MeshBasicMaterial({ color: hex });
  }
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness: region === 'junta' ? 0.38 : region === 'acento' ? 0.48 : 0.44,
    metalness: region === 'junta' ? 0.72 : region === 'acento' ? 0.16 : 0.22,
  });
}

function clearAndDispose(group: THREE.Group): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const mat = child.material as THREE.Material | THREE.Material[];
      for (const m of Array.isArray(mat) ? mat : [mat]) m.dispose();
    }
  });
  group.clear();
}

function renderOffscreenRoot(off: OffscreenStudio, dir: readonly [number, number, number]): string {
  off.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(off.root);
  if (box.isEmpty()) return '';
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(0.18, Math.hypot(size.x, size.y, size.z) * 0.56);

  off.camera.left = -radius;
  off.camera.right = radius;
  off.camera.top = radius;
  off.camera.bottom = -radius;
  const viewDir = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  off.camera.position.copy(center).addScaledVector(viewDir, radius * 4 + 2);
  off.camera.lookAt(center);
  off.camera.updateProjectionMatrix();

  off.renderer.clear();
  off.renderer.render(off.scene, off.camera);
  return off.renderer.domElement.toDataURL('image/png');
}

function renderPartWebGL(part: GeneratedPart, palette: Palette): string | null {
  const off = getOffscreenStudio();
  if (!off) return null;
  clearAndDispose(off.root);
  for (const region of MATERIAL_REGIONS) {
    const mesh = part.regions[region];
    if (!mesh || mesh.indices.length === 0) continue;
    off.root.add(new THREE.Mesh(meshDataToThree(mesh), makeThumbMaterial(region, palette[region])));
  }
  const url = renderOffscreenRoot(off, [0.85, 0.52, 1.0]);
  clearAndDispose(off.root);
  return url || null;
}

function renderRobotWebGL(robot: Robot): string | null {
  const off = getOffscreenStudio();
  if (!off) return null;
  clearAndDispose(off.root);

  if (robot.frame.indices.length > 0) {
    off.root.add(new THREE.Mesh(meshDataToThree(robot.frame), makeThumbMaterial('junta', robot.framePalette.junta)));
  }
  for (const placed of robot.parts) {
    const group = new THREE.Group();
    group.position.set(...placed.socket);
    group.rotation.set(...placed.rotation);
    group.scale.set(...placed.scale);
    for (const region of MATERIAL_REGIONS) {
      const mesh = placed.part.regions[region];
      if (!mesh || mesh.indices.length === 0) continue;
      group.add(new THREE.Mesh(meshDataToThree(mesh), makeThumbMaterial(region, placed.palette[region])));
    }
    off.root.add(group);
  }
  for (const attach of robot.attachments) {
    const group = new THREE.Group();
    group.position.set(...attach.position);
    group.rotation.set(...attach.rotation);
    group.scale.set(...attach.scale);
    for (const region of MATERIAL_REGIONS) {
      const mesh = attach.regions[region];
      if (!mesh || mesh.indices.length === 0) continue;
      group.add(new THREE.Mesh(meshDataToThree(mesh), makeThumbMaterial(region, attach.palette[region])));
    }
    off.root.add(group);
  }

  const url = renderOffscreenRoot(off, [0.78, 0.36, 1.0]);
  clearAndDispose(off.root);
  return url || null;
}

function toDataUrl(rgba: Uint8ClampedArray): string {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), SIZE, SIZE), 0, 0);
  return canvas.toDataURL('image/png');
}

function pump(): void {
  scheduled = false;
  const started = performance.now();
  // Faz miniaturas por até 12 ms e devolve a vez para a interface.
  while (queue.length > 0 && performance.now() - started < 12) {
    const job = queue.shift();
    if (!job) break;
    let url = cache.get(job.key);
    if (url === undefined) {
      url = job.make();
      cache.set(job.key, url);
    }
    job.done(url);
  }
  if (queue.length > 0) schedule();
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (idle) idle(pump);
  else window.setTimeout(pump, 16);
}

function request(key: string, make: () => string, done: (url: string) => void): void {
  const hit = cache.get(key);
  if (hit !== undefined) {
    done(hit);
    return;
  }
  queue.push({ key, make, done });
  schedule();
}

/** Liga uma miniatura a um <img>. Renderiza em WebGL fora de tela (com fallback CPU) e guarda no cache. */
export function partThumb(img: HTMLImageElement, model: PartModel, chassi: ChassisId, palette: Palette): void {
  const key = `peca|${model.id}|${chassi}|${Object.values(palette).join('')}`;
  request(
    key,
    () => {
      const result = generatePart(recipeFromModel(model, `vitrine:${model.id}`, 'rara'), CHASSIS[chassi]);
      if (!result.part) return '';
      const glUrl = renderPartWebGL(result.part, palette);
      if (glUrl) return glUrl;
      return toDataUrl(partThumbnailRgba(result.part, { size: SIZE, palette }));
    },
    (url) => {
      if (url) img.src = url;
    },
  );
}

export function familyThumb(img: HTMLImageElement, familia: VisualFamily): void {
  request(
    `familia|${familia}`,
    () => {
      const robot = buildRobot(familyRecipe(familia, 'vitrine'));
      const glUrl = renderRobotWebGL(robot);
      if (glUrl) return glUrl;
      return toDataUrl(robotThumbnailRgba(robot, { size: SIZE }));
    },
    (url) => {
      if (url) img.src = url;
    },
  );
}

export function presetThumb(img: HTMLImageElement, preset: ArchetypePreset): void {
  request(
    `preset|${preset.id}`,
    () => {
      const base = familyRecipe(preset.familia, `vitrine:${preset.id}`);
      const robot = buildRobot({
        ...base,
        nome: preset.nome,
        aparencia: {
          modoCores: 'unica',
          cores: preset.paleta,
          personalizacao: preset.personalizacao,
        },
      });
      const glUrl = renderRobotWebGL(robot);
      if (glUrl) return glUrl;
      return toDataUrl(robotThumbnailRgba(robot, { size: SIZE }));
    },
    (url) => {
      if (url) img.src = url;
    },
  );
}
