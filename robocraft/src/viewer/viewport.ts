// A cena 3D do RoboCraft Studio:
// - 5 shaders em tempo real (PBR Estúdio, Estilizado HQ, Anime / Cel, Retrô PS1, Holograma GLSL)
// - Animações suaves e coreografadas de entrada ao sortear robô ou trocar peças individuais
// - Sistema de partículas 3D (faíscas luminosas + anel de energia expansivo nas cores do robô)
// - Detecção automática de software WebGL para pacing suave sem travar navegadores headless.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import type { Robot } from '../generators/robot.ts';
import type { Finish } from '../model/appearance.ts';
import { slotEnvelope } from '../model/chassis.ts';
import { MATERIAL_REGIONS, type MaterialRegion, type MeshData, type SlotId, type Vec3 } from '../model/contract.ts';
import {
  computeSlotDiff,
  createShockwave,
  createSlotAnimations,
  ParticlePool,
  sampleSlotAnimation,
  stepShockwave,
  stepSlotAnimations,
  triggerShockwave,
  type SlotAnimation,
} from './fx.ts';
import { bakeStudioEnvironment, PbrMaterials, renderStyleMeta, type RenderStyle } from './pbr.ts';

export type { RenderStyle };
export type ViewName = 'frente' | 'lado' | 'iso';
export type Theme = 'claro' | 'escuro';

export interface ViewportOptions {
  readonly pontos: boolean;
  readonly envelopes: boolean;
  readonly contorno: boolean;
  readonly estilo: RenderStyle;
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
  readonly focusPoint: (targetVec: Vec3, offsetVec: Vec3, zoomLevel?: number) => void;
  readonly fxStats: () => { activeAnimations: number; activeParticles: number; shockwaveActive: boolean; style: RenderStyle };
}

const VIEW_DIRECTIONS: Readonly<Record<ViewName, readonly [number, number, number]>> = {
  frente: [0, 0.18, 1],
  lado: [1, 0.18, 0],
  iso: [1, 0.95, 1],
};

function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  return /swiftshader|llvmpipe|software|mesa|angle.*swiftshader/i.test(renderer);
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
const OUTLINE_WIDTH = 0.0062;

/** Contorno de desenho animado por casca invertida com normais soldadas por posição. */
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

/** Garante faíscas sempre luminosas e saturadas (nunca cinza/preto sobre o fundo claro!). */
function hexToRgb01(hex: string): readonly [number, number, number] {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const s = Math.max(0.76, hsl.s);
  const l = Math.min(0.72, Math.max(0.5, hsl.l));
  c.setHSL(hsl.h, s, l);
  return [c.r, c.g, c.b];
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const mat = child.material as THREE.Material | THREE.Material[];
      for (const m of Array.isArray(mat) ? mat : [mat]) if (!m.userData.cached) m.dispose();
    }
  });
  group.clear();
}

/** Cria a cena 3D. Devolve null quando o navegador não tem WebGL. */
export function createViewport(container: HTMLElement): Viewport | null {
  // Detecta software WebGL antes de criar o renderer definitivo para ajustar antialias/pixelRatio sem mudar o visual.
  const probeCanvas = document.createElement('canvas');
  const probeGl = probeCanvas.getContext('webgl2') ?? probeCanvas.getContext('webgl');
  const isSoftwareGl = probeGl ? detectSoftwareWebGL(probeGl) : false;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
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
  controls.maxZoom = 5;
  const target = new THREE.Vector3(0, 0.86, 0);

  const hemi = new THREE.HemisphereLight('#ffffff', '#55606e', 1.5);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffffff', 2.4);
  key.position.set(2.5, 5, 3.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#bfe8ff', 0.9);
  rim.position.set(-3, 2.5, -3);
  scene.add(rim);
  const fill = new THREE.DirectionalLight('#eef4ff', 0.28);
  fill.position.set(-3.8, 1.9, 3.4);
  scene.add(fill);

  // Ambiente de estúdio PMREM (VehicleCraft) e biblioteca de 5 shaders.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnvironment = bakeStudioEnvironment(pmrem);
  pmrem.dispose();
  const shaders = new PbrMaterials(isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  /** Iluminação e tone mapping calibrados por shader. */
  function applyStyle(style: RenderStyle): void {
    if (style === 'pbr') {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      scene.environment = studioEnvironment;
      hemi.intensity = 0.42;
      key.intensity = 1.7;
      key.color.set('#fff8f0');
      rim.intensity = 0.82;
      fill.visible = true;
    } else if (style === 'estilizado') {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      scene.environment = studioEnvironment;
      hemi.intensity = 0.65;
      key.intensity = 1.95;
      key.color.set('#ffffff');
      rim.intensity = 1.05;
      fill.visible = true;
    } else if (style === 'desenho') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 1.5;
      key.intensity = 2.4;
      key.color.set('#ffffff');
      rim.intensity = 0.95;
      fill.visible = false;
    } else if (style === 'ps1') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 1.25;
      key.intensity = 2.2;
      key.color.set('#fff8eb');
      rim.intensity = 0.7;
      fill.visible = false;
    } else {
      // Holograma: ShaderMaterial próprio autoiluminado.
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 0.6;
      key.intensity = 1.0;
      rim.intensity = 0.6;
      fill.visible = false;
    }
  }

  // ---------- Piso e plataforma ----------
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

  // ---------- Sistema de partículas 3D (faíscas estrela 4 pontas GLSL) e anel de energia ----------
  const particlePool = new ParticlePool(180);
  const particleGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(particlePool.positions, 3);
  const colAttr = new THREE.BufferAttribute(particlePool.colors, 3);
  const sizeAttr = new THREE.BufferAttribute(particlePool.sizes, 1);
  const alphaAttr = new THREE.BufferAttribute(particlePool.alphas, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  particleGeo.setAttribute('position', posAttr);
  particleGeo.setAttribute('aColor', colAttr);
  particleGeo.setAttribute('aSize', sizeAttr);
  particleGeo.setAttribute('aAlpha', alphaAttr);

  const particleUniforms = {
    uBaseSize: { value: 18.0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
  };
  const particleMat = new THREE.ShaderMaterial({
    uniforms: particleUniforms,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uBaseSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(1.0, aSize * uBaseSize * uPixelRatio);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float dist = length(p);
        if (dist > 1.0) discard;
        // Estrela de 4 pontas + núcleo incandescente branco nítido (zero manchas cinzas no tema claro!).
        float star = exp(-abs(p.x) * 7.0) * exp(-abs(p.y) * 2.2) + exp(-abs(p.y) * 7.0) * exp(-abs(p.x) * 2.2);
        float core = exp(-dist * dist * 10.0);
        float halo = exp(-dist * dist * 3.4) * 0.55;
        float shape = clamp(core + star * 0.65 + halo, 0.0, 1.0);
        vec3 col = mix(vColor, vec3(1.0, 1.0, 0.98), clamp(core * 0.85, 0.0, 1.0));
        float alpha = shape * vAlpha;
        if (alpha <= 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });
  const particlePoints = new THREE.Points(particleGeo, particleMat);
  particlePoints.frustumCulled = false;
  particlePoints.renderOrder = 15;
  scene.add(particlePoints);

  const shockwave = createShockwave();
  const waveMat = new THREE.MeshBasicMaterial({
    color: '#14b8a6',
    transparent: true,
    opacity: 0,
    blending: THREE.NormalBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const waveMesh = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.45, 48), waveMat);
  waveMesh.rotation.x = -Math.PI / 2;
  waveMesh.visible = false;
  waveMesh.renderOrder = 12;
  scene.add(waveMesh);

  // ---------- Estado ----------
  let options: ViewportOptions = { pontos: false, envelopes: false, contorno: false, estilo: 'pbr' };
  applyStyle(options.estilo);
  let current: Robot | null = null;
  let spinning = false;
  let outlineColor = '#0f172a';
  let prevPartHashes: Partial<Record<SlotId, string>> = {};
  let activeAnims: SlotAnimation[] = [];
  const slotNodes = new Map<SlotId, { group: THREE.Group; basePos: Vec3; baseRot: Vec3; baseScale: Vec3 }>();

  function addMesh(parent: THREE.Object3D, mesh: MeshData, region: MaterialRegion, hex: string, finish: Finish): void {
    const geometry = toGeometry(mesh);
    const mat = shaders.get(region, hex, finish, options.estilo);
    const node = new THREE.Mesh(geometry, mat);
    parent.add(node);
    if (options.contorno && region !== 'emissivo' && options.estilo !== 'holograma') {
      const hull = new THREE.Mesh(outlineGeometry(mesh), new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide }));
      parent.add(hull);
    }
  }

  function applyAnimationsToNodes(): void {
    for (const anim of activeAnims) {
      const entry = slotNodes.get(anim.slot);
      if (!entry) continue;
      const sample = sampleSlotAnimation(anim);
      entry.group.position.set(
        entry.basePos[0] + sample.offset[0],
        entry.basePos[1] + sample.offset[1],
        entry.basePos[2] + sample.offset[2],
      );
      entry.group.scale.set(
        entry.baseScale[0] * sample.scaleFactor,
        entry.baseScale[1] * sample.scaleFactor,
        entry.baseScale[2] * sample.scaleFactor,
      );
      entry.group.rotation.set(entry.baseRot[0], entry.baseRot[1] + sample.rotY, entry.baseRot[2]);
    }
  }

  function draw(): void {
    disposeGroup(robotGroup);
    slotNodes.clear();
    const robot = current;
    if (!robot) return;
    const finish = robot.appearance.acabamento;
    addMesh(robotGroup, robot.frame, 'junta', robot.framePalette.junta, finish);
    for (const placed of robot.parts) {
      const group = new THREE.Group();
      group.position.set(...placed.socket);
      group.rotation.set(...placed.rotation);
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
      slotNodes.set(placed.slot, { group, basePos: placed.socket, baseRot: placed.rotation, baseScale: placed.scale });
    }
    // Renderiza subpeças anatômicas (cauda na pelve/garupa, asas no dorso alto, pod nas costas).
    for (const attach of robot.attachments) {
      const group = new THREE.Group();
      group.position.set(...attach.position);
      group.rotation.set(...attach.rotation);
      group.scale.set(...attach.scale);
      group.name = `anexo:${attach.id}`;
      for (const region of MATERIAL_REGIONS) {
        const mesh = attach.regions[region];
        if (mesh) addMesh(group, mesh, region, attach.palette[region], finish);
      }
      robotGroup.add(group);
    }
    // Ajusta altura do alvo da câmera suavemente para planos baixos (aranha, centopeia, quadrúpede).
    const plan = robot.appearance.personalizacao.tronco.plano;
    target.y = plan === 'centopeia' ? 0.42 : plan === 'aranha' ? 0.56 : plan === 'quadrupede' ? 0.68 : 0.86;
    applyAnimationsToNodes();
  }

  function triggerFxForRobot(robot: Robot): void {
    const nextHashes = {} as Record<SlotId, string>;
    for (const placed of robot.parts) nextHashes[placed.slot] = placed.part.hash;

    const { mode, changed } = computeSlotDiff(prevPartHashes, nextHashes);
    prevPartHashes = nextHashes;
    if (mode === 'none') return;

    activeAnims = createSlotAnimations(mode, changed);

    // Cores dinâmicas das partículas puxadas diretamente da paleta emissiva e de destaque do robô!
    const torso = robot.parts.find((p) => p.slot === 'tronco') ?? robot.parts[0];
    const primaryHex = torso?.palette.emissivo ?? '#14b8a6';
    const secondaryHex = torso?.palette.acento ?? '#f59e0b';
    const primaryRgb = hexToRgb01(primaryHex);
    const secondaryRgb = hexToRgb01(secondaryHex);

    if (mode === 'assemble') {
      // Explosão festiva de montagem completa: base + núcleo central + cabeça.
      particlePool.burst({
        origin: [0, 0.16, 0],
        count: 52,
        spread: 0.42,
        speedMin: 0.9,
        speedMax: 2.2,
        primaryRgb,
        secondaryRgb,
        upwardBias: 0.75,
      });
      particlePool.burst({
        origin: [0, 1.15, 0.05],
        count: 68,
        spread: 0.36,
        speedMin: 0.85,
        speedMax: 2.4,
        primaryRgb,
        secondaryRgb,
        upwardBias: 0.45,
      });
      triggerShockwave(shockwave, [0, 0.015, 0], 1.55, primaryHex);
    } else {
      // Troca cirúrgica de peça: rajada de faíscas exatamente no encaixe trocado!
      for (const slot of changed) {
        const placed = robot.parts.find((p) => p.slot === slot);
        if (!placed) continue;
        const pRgb = hexToRgb01(placed.palette.emissivo);
        const sRgb = hexToRgb01(placed.palette.acento);
        const yMid =
          slot.startsWith('perna')
            ? Math.max(0.25, placed.socket[1] - 0.35)
            : slot.startsWith('braco')
              ? placed.socket[1] - 0.2
              : placed.socket[1] + 0.12;
        particlePool.burst({
          origin: [placed.socket[0], yMid, placed.socket[2] + 0.04],
          count: 42,
          spread: 0.18,
          speedMin: 0.7,
          speedMax: 1.9,
          primaryRgb: pRgb,
          secondaryRgb: sRgb,
          upwardBias: 0.4,
        });
        triggerShockwave(shockwave, [placed.socket[0], Math.max(0.02, yMid - 0.12), placed.socket[2]], 0.75, placed.palette.emissivo);
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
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
    const half = aspect < 1 ? frustum / aspect : frustum;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    // Escala o tamanho das faíscas para manter leitura nítida em 390px e 1440px.
    particleUniforms.uBaseSize.value = Math.max(11, Math.min(20, Math.min(width, height) * 0.022));
    particleUniforms.uPixelRatio.value = renderer.getPixelRatio();
  }

  new ResizeObserver(resize).observe(container);
  resize();
  setView('iso');

  // Loop de renderização com performance.now() (sem THREE.Clock depreciado) e pacing suave em software WebGL.
  let lastTime = performance.now();
  const startTime = lastTime;
  let rafId = 0;
  let timerId = 0;

  function renderFrame(): void {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const elapsed = (now - startTime) / 1000;

    shaders.update(elapsed);

    if (spinning) robotGroup.rotation.y += dt * 0.6;

    if (activeAnims.length > 0) {
      const remaining = stepSlotAnimations(activeAnims, dt);
      applyAnimationsToNodes();
      if (remaining === 0) activeAnims = [];
    }

    if (particlePool.activeCount > 0) {
      particlePool.step(dt);
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    }

    if (shockwave.active) {
      const ws = stepShockwave(shockwave, dt);
      waveMesh.visible = ws.active;
      waveMesh.position.set(shockwave.origin[0], shockwave.origin[1], shockwave.origin[2]);
      waveMesh.scale.set(ws.scale, ws.scale, 1);
      waveMat.color.set(shockwave.colorHex);
      waveMat.opacity = ws.opacity;
    } else if (waveMesh.visible) {
      waveMesh.visible = false;
    }

    controls.update();
    renderer.render(scene, camera);
  }

  function scheduleNext(): void {
    if (isSoftwareGl) {
      // Pacing leve em software WebGL para manter interatividade e capturas fluidas.
      timerId = window.setTimeout(() => {
        rafId = window.requestAnimationFrame(loop);
      }, 32);
    } else {
      rafId = window.requestAnimationFrame(loop);
    }
  }

  function loop(): void {
    renderFrame();
    scheduleNext();
  }
  rafId = window.requestAnimationFrame(loop);

  // Mantém limpeza limpa se a página for descartada.
  window.addEventListener('beforeunload', () => {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(timerId);
    shaders.dispose();
    particleGeo.dispose();
    particleMat.dispose();
  });

  const api: Viewport = {
    setRobot(robot) {
      current = robot;
      triggerFxForRobot(robot);
      draw();
    },
    setOptions(patch) {
      const styleChanged = patch.estilo !== undefined && patch.estilo !== options.estilo;
      options = { ...options, ...patch };
      if (styleChanged && patch.contorno === undefined) {
        options = { ...options, contorno: renderStyleMeta(options.estilo).defaultOutline };
      }
      if (styleChanged) applyStyle(options.estilo);
      draw();
    },
    options: () => options,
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
      particleMat.blending = theme === 'escuro' ? THREE.AdditiveBlending : THREE.NormalBlending;
      waveMat.blending = theme === 'escuro' ? THREE.AdditiveBlending : THREE.NormalBlending;
      particleMat.needsUpdate = true;
      waveMat.needsUpdate = true;
      draw();
    },
    focusPoint(targetVec, offsetVec, zoomLevel = 2.6) {
      robotGroup.rotation.y = 0;
      controls.target.set(...targetVec);
      camera.position.set(targetVec[0] + offsetVec[0], targetVec[1] + offsetVec[1], targetVec[2] + offsetVec[2]);
      camera.zoom = zoomLevel;
      camera.updateProjectionMatrix();
      controls.update();
    },
    fxStats() {
      return {
        activeAnimations: activeAnims.length,
        activeParticles: particlePool.activeCount,
        shockwaveActive: shockwave.active,
        style: options.estilo,
      };
    },
  };

  return api;
}
