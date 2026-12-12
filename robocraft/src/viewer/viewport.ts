// A cena 3D. Só desenha o robô que o gerador montou: nenhuma regra de forma mora aqui.
// Dois estilos: PBR (padrão), com materiais assados e luz de estúdio trazidos do VehicleCraft (pbr.ts),
// e desenho, com cor chapada em 3 ou 4 faixas (toon) e contorno nas quinas. Os dois têm sombra redonda no chão.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import type { Robot } from '../generators/robot.ts';
import type { Finish } from '../model/appearance.ts';
import { slotEnvelope } from '../model/chassis.ts';
import { MATERIAL_REGIONS, type MaterialRegion, type MeshData } from '../model/contract.ts';
import { bakeStudioEnvironment, PbrMaterials } from './pbr.ts';
import type { TextureLibrary } from '../core/materials/texture-sets.ts';

export type ViewName = 'frente' | 'lado' | 'iso';
export type Theme = 'claro' | 'escuro';
export type RenderStyle = 'pbr' | 'desenho';

export interface ViewportOptions {
  readonly pontos: boolean;
  readonly envelopes: boolean;
  readonly contorno: boolean;
  readonly estilo: RenderStyle;
  /** No PBR, usa as texturas prontas de public/texturas/ quando elas existem. */
  readonly texturas: boolean;
}

export interface Viewport {
  readonly setRobot: (robot: Robot) => void;
  readonly setOptions: (options: Partial<ViewportOptions>) => void;
  readonly options: () => ViewportOptions;
  readonly setView: (view: ViewName) => void;
  readonly zoom: (factor: number) => void;
  readonly reframe: () => void;
  readonly setTurntable: (on: boolean) => void;
  readonly turntable: () => boolean;
  readonly setTheme: (theme: Theme) => void;
  /** Entrega as texturas prontas lidas de public/texturas/ (ou undefined para voltar às receitas). */
  readonly setTextureLibrary: (library: TextureLibrary | undefined) => void;
}

const VIEW_DIRECTIONS: Readonly<Record<ViewName, readonly [number, number, number]>> = {
  frente: [0, 0.18, 1],
  lado: [1, 0.18, 0],
  iso: [1, 0.95, 1],
};

/** Faixas de luz por acabamento: fosco é suave, metálico tem um brilho forte no topo. */
const RAMPS: Readonly<Record<Finish, readonly number[]>> = {
  fosco: [120, 185, 235],
  acetinado: [105, 175, 230, 255],
  metalico: [80, 150, 215, 255, 255],
};

function makeRamp(levels: readonly number[]): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(levels), levels.length, 1, THREE.RedFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function makeShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.25)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

function toGeometry(mesh: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  return geometry;
}

/** Largura do contorno em metros (casca invertida). */
const OUTLINE_WIDTH = 0.007;

/**
 * Contorno de desenho animado por casca invertida (o "inverted hull" do RetroCraft, ps1Material.ts):
 * a malha é inflada pela normal e desenhada só por trás. As normais são soldadas por posição para a casca
 * não abrir nas arestas vivas das peças pequenas, que ainda são caixas chapadas.
 */
function outlineGeometry(mesh: MeshData): THREE.BufferGeometry {
  const count = mesh.positions.length / 3;
  const key = (i: number): string =>
    `${Math.round((mesh.positions[i * 3] ?? 0) * 1e4)},${Math.round((mesh.positions[i * 3 + 1] ?? 0) * 1e4)},${Math.round((mesh.positions[i * 3 + 2] ?? 0) * 1e4)}`;
  const sums = new Map<string, [number, number, number]>();
  for (let i = 0; i < count; i += 1) {
    const k = key(i);
    const acc = sums.get(k) ?? [0, 0, 0];
    acc[0] += mesh.normals[i * 3] ?? 0;
    acc[1] += mesh.normals[i * 3 + 1] ?? 0;
    acc[2] += mesh.normals[i * 3 + 2] ?? 0;
    sums.set(k, acc);
  }
  const inflated = new Float32Array(mesh.positions.length);
  for (let i = 0; i < count; i += 1) {
    const n = sums.get(key(i)) ?? [0, 1, 0];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let c = 0; c < 3; c += 1) inflated[i * 3 + c] = (mesh.positions[i * 3 + c] ?? 0) + ((n[c] ?? 0) / len) * OUTLINE_WIDTH;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(inflated, 3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  return geometry;
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const mat = child.material as THREE.Material | THREE.Material[];
      // Os materiais PBR ficam no cache e são reaproveitados no próximo robô.
      for (const m of Array.isArray(mat) ? mat : [mat]) if (!m.userData.cached) m.dispose();
    }
  });
  group.clear();
}

/** Cria a cena. Devolve null quando o navegador não tem WebGL (a interface mostra uma imagem no lugar). */
export function createViewport(container: HTMLElement): Viewport | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const frustum = 1.25;
  const camera = new THREE.OrthographicCamera(-frustum, frustum, frustum, -frustum, 0.01, 60);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.minZoom = 0.5;
  controls.maxZoom = 4;
  const target = new THREE.Vector3(0, 0.82, 0);

  const hemi = new THREE.HemisphereLight('#ffffff', '#55606e', 1.5);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffffff', 2.4);
  key.position.set(2.5, 5, 3.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#bfe8ff', 0.9);
  rim.position.set(-3, 2.5, -3);
  scene.add(rim);
  const fill = new THREE.DirectionalLight('#eef4ff', 0.22);
  fill.position.set(-3.8, 1.9, 3.4);
  scene.add(fill);

  // Ambiente de estúdio do VehicleCraft, usado só no estilo PBR (reflexos e luz indireta).
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnvironment = bakeStudioEnvironment(pmrem);
  pmrem.dispose();
  const pbr = new PbrMaterials(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  /** Luz e saída de cor de cada estilo: o PBR usa o tom de cinema ACES, o desenho fica sem tom. */
  function applyStyle(style: RenderStyle): void {
    if (style === 'pbr') {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      scene.environment = studioEnvironment;
      hemi.intensity = 0.35;
      key.intensity = 1.6;
      key.color.set('#fff8f0');
      rim.intensity = 0.7;
      fill.visible = true;
    } else {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 1.5;
      key.intensity = 2.4;
      key.color.set('#ffffff');
      rim.intensity = 0.9;
      fill.visible = false;
    }
  }

  const floor = new THREE.Group();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  floor.add(shadow);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: '#94a3b8', transparent: true, opacity: 0.35 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 0.94, 64), ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  floor.add(ring);
  const makeGrid = (main: string, sub: string): THREE.GridHelper => {
    const helper = new THREE.GridHelper(3, 12, main, sub);
    (helper.material as THREE.Material).transparent = true;
    (helper.material as THREE.Material).opacity = 0.45;
    return helper;
  };
  let grid = makeGrid('#94a3b8', '#cbd5e1');
  floor.add(grid);
  scene.add(floor);

  const robotGroup = new THREE.Group();
  scene.add(robotGroup);

  const ramps = { fosco: makeRamp(RAMPS.fosco), acetinado: makeRamp(RAMPS.acetinado), metalico: makeRamp(RAMPS.metalico) };
  let options: ViewportOptions = { pontos: false, envelopes: false, contorno: false, estilo: 'pbr', texturas: true };
  applyStyle(options.estilo);
  let current: Robot | null = null;
  let spinning = false;
  let outlineColor = '#0f172a';

  function material(region: MaterialRegion, hex: string, finish: Finish): THREE.Material {
    if (options.estilo === 'pbr') return pbr.get(region, hex, finish, options.texturas);
    const color = new THREE.Color(hex);
    if (region === 'emissivo') return new THREE.MeshBasicMaterial({ color });
    // A junta usa a faixa do metálico: é sempre a parte mais "máquina" do robô.
    return new THREE.MeshToonMaterial({ color, gradientMap: region === 'junta' ? ramps.metalico : ramps[finish] });
  }

  function addMesh(parent: THREE.Object3D, mesh: MeshData, region: MaterialRegion, hex: string, finish: Finish): void {
    const geometry = toGeometry(mesh);
    const node = new THREE.Mesh(geometry, material(region, hex, finish));
    parent.add(node);
    if (options.contorno && region !== 'emissivo') {
      const hull = new THREE.Mesh(outlineGeometry(mesh), new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide }));
      parent.add(hull);
    }
  }

  function draw(): void {
    disposeGroup(robotGroup);
    const robot = current;
    if (!robot) return;
    const finish = robot.appearance.acabamento;
    addMesh(robotGroup, robot.frame, 'junta', robot.framePalette.junta, finish);
    for (const placed of robot.parts) {
      const group = new THREE.Group();
      group.position.set(...placed.socket);
      group.scale.set(...placed.scale);
      group.name = `encaixe:${placed.slot}`;
      for (const region of MATERIAL_REGIONS) {
        const mesh = placed.part.regions[region];
        if (mesh) addMesh(group, mesh, region, placed.palette[region], finish);
      }
      if (options.pontos) {
        for (const point of placed.part.points) {
          const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.014), new THREE.MeshBasicMaterial({ color: '#ff4fd8', depthTest: false }));
          marker.position.set(...point.position);
          marker.renderOrder = 10;
          group.add(marker);
          group.add(new THREE.ArrowHelper(new THREE.Vector3(...point.direction), new THREE.Vector3(...point.position), 0.07, '#ff4fd8', 0.022, 0.014));
        }
      }
      if (options.envelopes) {
        const env = slotEnvelope(placed.slot, robot.chassis);
        const size = new THREE.Vector3(env.max[0] - env.min[0], env.max[1] - env.min[1], env.max[2] - env.min[2]);
        const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), new THREE.LineBasicMaterial({ color: '#14b8a6' }));
        box.position.set((env.min[0] + env.max[0]) / 2, (env.min[1] + env.max[1]) / 2, (env.min[2] + env.max[2]) / 2);
        group.add(box);
      }
      robotGroup.add(group);
    }
  }

  function setView(view: ViewName): void {
    const [x, y, z] = VIEW_DIRECTIONS[view];
    const dir = new THREE.Vector3(x, y, z).normalize().multiplyScalar(8);
    camera.position.copy(target).add(dir);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.target.copy(target);
    controls.update();
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);
    const aspect = width / height;
    // Em tela estreita o robô cabe pela largura; em tela larga, pela altura.
    const half = aspect < 1 ? frustum / aspect : frustum;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
  }

  new ResizeObserver(resize).observe(container);
  resize();
  setView('iso');

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    if (spinning) robotGroup.rotation.y += dt * 0.6;
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    setRobot(robot) {
      current = robot;
      draw();
    },
    setOptions(patch) {
      const styleChanged = patch.estilo !== undefined && patch.estilo !== options.estilo;
      options = { ...options, ...patch };
      // O desenho pede contorno: ao trocar de estilo, o contorno acompanha (e o botão continua livre).
      if (styleChanged && patch.contorno === undefined) options = { ...options, contorno: options.estilo === 'desenho' };
      if (styleChanged) applyStyle(options.estilo);
      draw();
    },
    options: () => options,
    setTextureLibrary(library) {
      pbr.setLibrary(library);
      draw();
    },
    setView(view) {
      robotGroup.rotation.y = 0;
      setView(view);
    },
    zoom(factor) {
      camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * factor));
      camera.updateProjectionMatrix();
    },
    reframe() {
      robotGroup.rotation.y = 0;
      controls.target.copy(target);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      controls.update();
    },
    setTurntable(on) {
      spinning = on;
    },
    turntable: () => spinning,
    setTheme(theme) {
      outlineColor = theme === 'escuro' ? '#05070b' : '#0f172a';
      const gridMain = theme === 'escuro' ? '#334155' : '#94a3b8';
      const gridSub = theme === 'escuro' ? '#1e293b' : '#cbd5e1';
      floor.remove(grid);
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      grid = makeGrid(gridMain, gridSub);
      floor.add(grid);
      ringMaterial.color.set(theme === 'escuro' ? '#475569' : '#94a3b8');
      hemi.groundColor.set(theme === 'escuro' ? '#2b3340' : '#55606e');
      draw();
    },
  };
}
