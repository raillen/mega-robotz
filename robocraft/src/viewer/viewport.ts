// A cena 3D do RoboCraft Studio:
// - 5 shaders em tempo real (PBR Estúdio, Estilizado HQ, Anime / Cel, Retrô PS1, Holograma GLSL)
// - Rig esquelético completo (THREE.Skeleton + THREE.SkinnedMesh) incluindo tronco, braços com 5 dedos individuais,
//   pernas/patas com dedos/garras articulados, cauda em 5 vértebras e asas dorsais
// - Simulação física Verlet em tempo real para capas esvoaçantes (clássica e personalizada)
// - 6 animações de teste ao vivo (Parado, Caminhada, Corrida, Pulo, Combate, Disparo) com projéteis, clarão e faíscas
// - Animações coreografadas de entrada ao sortear robô ou trocar peças + sistema de partículas 3D.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { bakeChestBadgeRgba, type PaintPattern } from '../core/materials/atlas.ts';
import type { Robot } from '../generators/robot.ts';
import type { Finish } from '../model/appearance.ts';
import { slotEnvelope } from '../model/chassis.ts';
import { MATERIAL_REGIONS, type MaterialRegion, type MeshData, type SlotId, type Vec3 } from '../model/contract.ts';
import { effectiveArmMode, effectiveLegLocomotion } from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import { resolveEffectivePbr, type EffectivePbr } from '../model/pbr-material.ts';
import { resolveVfxColors, type ResolvedVfxPalette } from '../model/vfx.ts';
import {
  classifyFootstepKind,
  classifyThrusterMode,
  type SoundEngine,
} from './audio.ts';
import { createLiveCapeCloth, type ClothCollider, type LiveCapeCloth } from './cloth.ts';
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
import {
  ANIMATION_OPTIONS,
  buildAvailableAnimations,
  buildSkinnedGeometry,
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
  ensureValidAnimation,
  resolveRobotAnimationProfile,
  type AnimationId,
  type AnimationOption,
  type ArmRigBones,
  type CharacterRig,
  type LegRigBones,
  type RigCollisionDimensions,
  type SkinWeightsResult,
  type TailRigBones,
  type WingRigBones,
} from './rig.ts';

import {
  createIkRuntimeState,
  evaluateAndApplyAnimation,
  type AnimationEngine,
  type IkTelemetry,
} from './ik-engine.ts';

import {
  createSelfCollisionState,
  resolveRigSelfCollisions,
  weaponCollisionProfile,
  type SelfCollisionReport,
} from './self-collision.ts';
import {
  createDismantleState,
  detachPart,
  dismantleAllSequential,
  DISMANTLE_PART_IDS,
  DISMANTLE_PART_LABELS,
  getDismantleSnapshot,
  hasAnyDismantledPart,
  reattachAllSequential,
  reattachPart,
  resetDismantleState,
  sampleDismantleVisual,
  stepDismantle,
  toggleDismantlePart,
  type DismantlePartId,
  type DismantleSnapshot,
} from './dismantle.ts';
import { buildTinpetEndoskeleton, type TinpetEndoskeletonHandle } from './tinpet-skeleton.ts';

export type {
  RenderStyle,
  AnimationId,
  AnimationOption,
  AnimationEngine,
  IkTelemetry,
  SelfCollisionReport,
  DismantlePartId,
  DismantleSnapshot,
};
export { ANIMATION_OPTIONS, DISMANTLE_PART_IDS, DISMANTLE_PART_LABELS };
export type ViewName = 'frente' | 'tras' | 'lado' | 'ladoEsq' | 'iso';
export type Theme = 'claro' | 'escuro';
export type FocusTarget =
  | 'cabeca'
  | 'tronco'
  | 'bracoDireito'
  | 'bracoEsquerdo'
  | 'bracos'
  | 'pernaDireita'
  | 'pernaEsquerda'
  | 'pernas'
  | 'cauda'
  | 'asas'
  | 'dorso'
  | 'robo';

export interface ViewportOptions {
  readonly pontos: boolean;
  readonly envelopes: boolean;
  readonly contorno: boolean;
  readonly estilo: RenderStyle;
}

export interface RigStats {
  readonly boneCount: number;
  readonly fingerBoneCount: number;
  readonly tailBoneCount: number;
  readonly pawBoneCount: number;
  readonly hasCapePhysics: boolean;
  readonly animation: AnimationId;
  readonly animEngine: AnimationEngine;
  readonly ik: IkTelemetry;
  readonly animSpeed: number;
  readonly windStrength: number;
  readonly showSkeleton: boolean;
  readonly selfCollisionEnabled: boolean;
  readonly activeAvoidances: number;
  readonly totalDeflectionDeg: number;
  readonly collidingPairs: readonly string[];
  readonly activeProjectiles: number;
  readonly profileLabel: string;
  readonly availableAnimations: readonly AnimationOption[];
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
  readonly focusPart: (target: FocusTarget, region?: MaterialRegion) => void;
  readonly focusState: () => {
    readonly target: FocusTarget | null;
    readonly region: MaterialRegion | null;
    readonly intensity: number;
  };
  readonly setAnimation: (id: AnimationId) => void;
  readonly animation: () => AnimationId;
  readonly setAnimEngine: (engine: AnimationEngine) => void;
  readonly animEngine: () => AnimationEngine;
  readonly availableAnimations: () => readonly AnimationOption[];
  readonly setAnimSpeed: (speed: number) => void;
  readonly animSpeed: () => number;
  readonly setWind: (strength: number) => void;
  readonly wind: () => number;
  readonly setShowSkeleton: (on: boolean) => void;
  readonly showSkeleton: () => boolean;
  readonly setSelfCollision: (on: boolean) => void;
  readonly selfCollision: () => boolean;
  readonly dismantlePart: (id: DismantlePartId) => boolean;
  readonly reattachPart: (id: DismantlePartId) => boolean;
  readonly toggleDismantlePart: (id: DismantlePartId) => 'detaching' | 'reattaching' | 'noop';
  readonly dismantleAll: () => number;
  readonly reattachAll: () => number;
  readonly resetDismantle: () => void;
  readonly setDismantlePickMode: (on: boolean) => void;
  readonly dismantlePickMode: () => boolean;
  readonly dismantleSnapshot: () => DismantleSnapshot;
  readonly onDismantleChange: (listener: (snapshot: DismantleSnapshot) => void) => () => void;
  readonly rigStats: () => RigStats;
  readonly fxStats: () => { activeAnimations: number; activeParticles: number; shockwaveActive: boolean; style: RenderStyle };
  readonly capturePng: () => Promise<Blob | null>;
}

const VIEW_DIRECTIONS: Readonly<Record<ViewName, readonly [number, number, number]>> = {
  frente: [0, 0.18, 1],
  tras: [0, 0.18, -1],
  lado: [1, 0.18, 0],
  ladoEsq: [-1, 0.18, 0],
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
function outlineGeometry(mesh: MeshData, skinWeights?: SkinWeightsResult): THREE.BufferGeometry {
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
  if (skinWeights) {
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinWeights.skinIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights.skinWeights, 4));
  }
  return geometry;
}

/** Garante faíscas e projéteis sempre luminosos e saturados. */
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
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments || child instanceof THREE.Points) {
      child.geometry.dispose();
      const mat = child.material as THREE.Material | THREE.Material[];
      for (const m of Array.isArray(mat) ? mat : [mat]) if (!m.userData.cached) m.dispose();
    }
  });
  group.clear();
}

/** Combina as posições de todas as regiões de uma peça para estimar limites e comprimento de cauda/pernas. */
function mergeRegionPositions(regions: Readonly<Partial<Record<MaterialRegion, MeshData>>>): Float32Array {
  let total = 0;
  for (const r of MATERIAL_REGIONS) {
    const m = regions[r];
    if (m) total += m.positions.length;
  }
  const out = new Float32Array(total);
  let offset = 0;
  for (const r of MATERIAL_REGIONS) {
    const m = regions[r];
    if (!m) continue;
    out.set(m.positions, offset);
    offset += m.positions.length;
  }
  return out;
}

interface ActiveProjectile {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

interface SkeletonOverlay {
  readonly group: THREE.Group;
  readonly lines: THREE.LineSegments;
  readonly joints: THREE.Points;
  readonly bonePairs: readonly (readonly [THREE.Object3D, THREE.Object3D])[];
  readonly boneNodes: readonly THREE.Object3D[];
  update(): void;
}

const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _chestQuat = new THREE.Quaternion();
const _worldPos = new THREE.Vector3();
const _worldDir = new THREE.Vector3();
const _robotQuat = new THREE.Quaternion();

/** Cria um overlay de esqueleto de alto contraste (linhas ciano + juntas douradas visíveis até nos dedos e cauda). */
function createSkeletonOverlay(rig: CharacterRig): SkeletonOverlay {
  const group = new THREE.Group();
  group.name = 'rig_overlay';
  group.renderOrder = 30;

  const bonePairs: [THREE.Object3D, THREE.Object3D][] = [];
  const boneSet = new Set<THREE.Object3D>();

  const collectBoneChain = (rootBone: THREE.Bone, parentAnchor?: THREE.Object3D): void => {
    if (parentAnchor) {
      bonePairs.push([parentAnchor, rootBone]);
      boneSet.add(parentAnchor);
    }
    rootBone.traverse((node) => {
      if (node instanceof THREE.Bone) {
        boneSet.add(node);
        if (node !== rootBone && node.parent instanceof THREE.Bone) {
          bonePairs.push([node.parent, node]);
        }
      }
    });
  };

  collectBoneChain(rig.torso.root);
  // Conecta cabeça pelo socket cervical dedicado (nunca solta/flutuando no esqueleto!)
  bonePairs.push([rig.torso.cervicalSocket, rig.headAnchor]);
  boneSet.add(rig.torso.cervicalSocket);
  boneSet.add(rig.headAnchor);

  if (rig.armL) collectBoneChain(rig.armL.root, rig.torso.chest);
  if (rig.armR) collectBoneChain(rig.armR.root, rig.torso.chest);
  if (rig.legL) collectBoneChain(rig.legL.root, rig.torso.pelvis);
  if (rig.legR) collectBoneChain(rig.legR.root, rig.torso.pelvis);

  // Conecta cauda pelo socket sacral/caudal dedicado (ou dorsal quando acessório clássico de cauda)
  if (rig.tail) {
    const tailSocketParent = rig.acessorioKind === 'tail' ? rig.torso.dorsalSocket : rig.torso.caudalSocket;
    collectBoneChain(rig.tail.root, tailSocketParent);
  }
  // Conecta asas, dorso (backPod) e acessório dorsal pelo socket dorsal dedicado na espinha!
  if (rig.wings) collectBoneChain(rig.wings.root, rig.torso.dorsalSocket);
  if (rig.backPodAnchor) {
    bonePairs.push([rig.torso.dorsalSocket, rig.backPodAnchor]);
    boneSet.add(rig.torso.dorsalSocket);
    boneSet.add(rig.backPodAnchor);
  }
  if (rig.acessorioAnchor && rig.acessorioKind === 'pod') {
    bonePairs.push([rig.torso.dorsalSocket, rig.acessorioAnchor]);
    boneSet.add(rig.torso.dorsalSocket);
    boneSet.add(rig.acessorioAnchor);
  }

  const boneNodes = [...boneSet];
  const linePos = new Float32Array(Math.max(1, bonePairs.length) * 6);
  const lineGeo = new THREE.BufferGeometry();
  const lineAttr = new THREE.BufferAttribute(linePos, 3);
  lineAttr.setUsage(THREE.DynamicDrawUsage);
  lineGeo.setAttribute('position', lineAttr);

  const lineMat = new THREE.LineBasicMaterial({
    color: '#06b6d4',
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  lines.renderOrder = 30;
  group.add(lines);

  const jointPos = new Float32Array(Math.max(1, boneNodes.length) * 3);
  const jointGeo = new THREE.BufferGeometry();
  const jointAttr = new THREE.BufferAttribute(jointPos, 3);
  jointAttr.setUsage(THREE.DynamicDrawUsage);
  jointGeo.setAttribute('position', jointAttr);

  const jointMat = new THREE.PointsMaterial({
    color: '#f59e0b',
    size: 7.5,
    sizeAttenuation: false,
    depthTest: false,
    transparent: true,
    opacity: 0.98,
  });
  const joints = new THREE.Points(jointGeo, jointMat);
  joints.frustumCulled = false;
  joints.renderOrder = 31;
  group.add(joints);

  const update = (): void => {
    for (let i = 0; i < bonePairs.length; i += 1) {
      const [a, b] = bonePairs[i]!;
      a.getWorldPosition(_tmpA);
      b.getWorldPosition(_tmpB);
      const o = i * 6;
      linePos[o] = _tmpA.x;
      linePos[o + 1] = _tmpA.y;
      linePos[o + 2] = _tmpA.z;
      linePos[o + 3] = _tmpB.x;
      linePos[o + 4] = _tmpB.y;
      linePos[o + 5] = _tmpB.z;
    }
    lineAttr.needsUpdate = true;

    for (let i = 0; i < boneNodes.length; i += 1) {
      boneNodes[i]!.getWorldPosition(_tmpA);
      const o = i * 3;
      jointPos[o] = _tmpA.x;
      jointPos[o + 1] = _tmpA.y;
      jointPos[o + 2] = _tmpA.z;
    }
    jointAttr.needsUpdate = true;
  };

  return { group, lines, joints, bonePairs, boneNodes, update };
}

/** Cria a cena 3D. Devolve null quando o navegador não tem WebGL. */
export function createViewport(container: HTMLElement, sound?: SoundEngine): Viewport | null {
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

  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnvironment = bakeStudioEnvironment(pmrem);
  pmrem.dispose();
  const shaders = new PbrMaterials(isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  let activeTheme: Theme = 'claro';

  function applyStyle(style: RenderStyle): void {
    scene.fog = null;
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
    } else if (style === 'mecha90') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 1.15;
      key.intensity = 2.3;
      key.color.set('#fffaf0');
      rim.intensity = 1.18;
      fill.visible = true;
    } else if (style === 'dreamcast') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 1.35;
      key.intensity = 2.45;
      key.color.set('#ffffff');
      rim.intensity = 1.1;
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
      scene.fog = new THREE.Fog(activeTheme === 'escuro' ? '#131924' : '#ccd6e3', 7.2, 16.5);
      hemi.intensity = 1.25;
      key.intensity = 2.2;
      key.color.set('#fff8eb');
      rim.intensity = 0.7;
      fill.visible = false;
    } else if (style === 'raiox') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null;
      hemi.intensity = 0.85;
      key.intensity = 1.2;
      key.color.set('#e0f2fe');
      rim.intensity = 0.85;
      fill.visible = false;
    } else {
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
  const shadowMat = new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false, opacity: 1 });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), shadowMat);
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

  const rigOverlayRoot = new THREE.Group();
  scene.add(rigOverlayRoot);

  // ---------- Pool de Projéteis & Clarões de Boca (Animação de Disparo) ----------
  const projectileGroup = new THREE.Group();
  scene.add(projectileGroup);
  const boltGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.28, 7);
  boltGeo.rotateX(Math.PI / 2);
  const projectiles: ActiveProjectile[] = [];
  for (let i = 0; i < 20; i += 1) {
    const mat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(boltGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 14;
    projectileGroup.add(mesh);
    projectiles.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, maxLife: 0.85, active: false });
  }

  const muzzleGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const muzzleMatL = new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0, depthWrite: false });
  const muzzleMatR = new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0, depthWrite: false });
  const muzzleMatD = new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0, depthWrite: false });
  const muzzleL = new THREE.Mesh(muzzleGeo, muzzleMatL);
  const muzzleR = new THREE.Mesh(muzzleGeo, muzzleMatR);
  const muzzleD = new THREE.Mesh(muzzleGeo, muzzleMatD);
  muzzleL.visible = false;
  muzzleR.visible = false;
  muzzleD.visible = false;
  muzzleL.renderOrder = 16;
  muzzleR.renderOrder = 16;
  muzzleD.renderOrder = 16;
  scene.add(muzzleL, muzzleR, muzzleD);

  // ---------- Foco visual sutil de peça em edição / pintura ----------
  const focusGroups = new Map<FocusTarget, THREE.Object3D[]>();
  const registerFocusNode = (key: FocusTarget, node: THREE.Object3D): void => {
    const list = focusGroups.get(key);
    if (list) list.push(node);
    else focusGroups.set(key, [node]);
  };

  const focusHaloGroup = new THREE.Group();
  focusHaloGroup.visible = false;
  focusHaloGroup.renderOrder = 24;
  const focusInnerGeo = new THREE.RingGeometry(0.88, 0.96, 48);
  const focusOuterGeo = new THREE.RingGeometry(1.04, 1.075, 48);
  const focusInnerMat = new THREE.MeshBasicMaterial({
    color: '#0ea5e9',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const focusOuterMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const focusInnerMesh = new THREE.Mesh(focusInnerGeo, focusInnerMat);
  const focusOuterMesh = new THREE.Mesh(focusOuterGeo, focusOuterMat);
  focusInnerMesh.renderOrder = 24;
  focusOuterMesh.renderOrder = 25;
  focusHaloGroup.add(focusInnerMesh, focusOuterMesh);
  scene.add(focusHaloGroup);

  interface FocusMaterialPatch {
    readonly mesh: THREE.Mesh;
    readonly original: THREE.Material;
    readonly clone: THREE.Material;
    readonly baseEmissive: THREE.Color;
    readonly baseIntensity: number;
    readonly baseBoost?: number;
  }
  const FOCUS_TINT = new THREE.Color('#38bdf8');
  const FOCUS_DURATION = 1.45;
  let focusTarget: FocusTarget | null = null;
  let focusRegion: MaterialRegion | null = null;
  let focusRemaining = 0;
  let focusIntensity = 0;
  let focusPatches: FocusMaterialPatch[] = [];
  let focusCamActive = false;
  const focusCamGoal = new THREE.Vector3();
  const focusBox = new THREE.Box3();
  const focusCenter = new THREE.Vector3();
  const focusSize = new THREE.Vector3();

  // Se o usuário começar a orbitar/arrastar a câmera, cancela imediatamente o leve foco automático
  controls.addEventListener('start', () => {
    focusCamActive = false;
  });

  function clearFocusPatches(): void {
    for (const patch of focusPatches) {
      patch.mesh.material = patch.original;
      patch.clone.dispose();
    }
    focusPatches = [];
  }

  function applyFocusPatchesForTarget(key: FocusTarget, region: MaterialRegion | null = null): void {
    clearFocusPatches();
    const nodes = key === 'robo' ? [robotGroup] : focusGroups.get(key);
    if (!nodes || nodes.length === 0) return;

    const seenMeshes = new Set<THREE.Mesh>();
    for (const root of nodes) {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (seenMeshes.has(obj)) return;
        if (region && obj.userData.materialRegion && obj.userData.materialRegion !== region) return;
        const mat = obj.material;
        if (Array.isArray(mat)) return;
        if (
          mat instanceof THREE.MeshStandardMaterial ||
          mat instanceof THREE.MeshToonMaterial ||
          mat instanceof THREE.MeshLambertMaterial
        ) {
          seenMeshes.add(obj);
          const clone = mat.clone();
          const baseEmissive = clone.emissive.clone();
          const baseIntensity = clone.emissiveIntensity;
          obj.material = clone;
          focusPatches.push({ mesh: obj, original: mat, clone, baseEmissive, baseIntensity });
        } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uBoost) {
          seenMeshes.add(obj);
          const clone = mat.clone();
          const baseBoost = Number(clone.uniforms.uBoost?.value ?? 1);
          obj.material = clone;
          focusPatches.push({
            mesh: obj,
            original: mat,
            clone,
            baseEmissive: new THREE.Color(),
            baseIntensity: 0,
            baseBoost,
          });
        }
      });
    }
  }

  function computeFocusBounds(key: FocusTarget): { center: THREE.Vector3; radius: number } | null {
    const nodes = key === 'robo' ? [robotGroup] : focusGroups.get(key);
    if (!nodes || nodes.length === 0) return null;
    focusBox.makeEmpty();
    for (const node of nodes) {
      node.updateWorldMatrix(true, true);
      focusBox.expandByObject(node);
    }
    if (focusBox.isEmpty()) return null;
    focusBox.getCenter(focusCenter);
    focusBox.getSize(focusSize);
    const radius = Math.max(0.16, Math.min(0.62, focusSize.length() * 0.34));
    return { center: focusCenter.clone(), radius };
  }

  function triggerFocusPart(key: FocusTarget, region?: MaterialRegion): void {
    focusTarget = key;
    focusRegion = region ?? null;
    if (key === 'robo') {
      if (focusRegion) {
        applyFocusPatchesForTarget('robo', focusRegion);
        focusRemaining = FOCUS_DURATION * 0.72;
        focusIntensity = 0.75;
      } else {
        clearFocusPatches();
        focusRemaining = 0.55;
        focusIntensity = 0;
      }
      focusHaloGroup.visible = false;
      focusCamGoal.copy(target);
      focusCamActive = true;
      return;
    }
    const bounds = computeFocusBounds(key);
    if (!bounds) {
      clearFocusPatches();
      focusRemaining = 0;
      focusIntensity = 0;
      focusHaloGroup.visible = false;
      return;
    }
    applyFocusPatchesForTarget(key, focusRegion);
    focusRemaining = FOCUS_DURATION;
    focusIntensity = 1;
    focusHaloGroup.position.copy(bounds.center);
    focusHaloGroup.scale.setScalar(bounds.radius);
    focusHaloGroup.visible = true;
    // Leve aproximação do alvo da câmera (~34% em direção à peça) sem invadir ou cortar o resto do robô
    focusCamGoal.copy(target).lerp(bounds.center, 0.34);
    focusCamActive = true;
  }

  // ---------- Sistema de partículas 3D (faíscas estrela 4 pontas GLSL) e anel de energia ----------
  const particlePool = new ParticlePool(320);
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
  const dismantleNodes = new Map<DismantlePartId, { group: THREE.Group; basePos: Vec3; baseRot: Vec3; baseScale: Vec3 }>();
  const dismantleState = createDismantleState();
  let dismantlePickMode = false;
  let lastDismantleKey = '';
  const dismantleListeners = new Set<(snap: DismantleSnapshot) => void>();

  let currentTinpetEndo: TinpetEndoskeletonHandle | null = null;
  let currentChestBadge: THREE.Mesh | null = null;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pointerDownX = 0;
  let pointerDownY = 0;

  function presentDismantleIds(): DismantlePartId[] {
    return [...dismantleNodes.keys()];
  }

  function emitDismantleChange(force = false): void {
    const snap = getDismantleSnapshot(dismantleState, presentDismantleIds());
    const key = `${snap.presentIds.join(',')}|${snap.removedIds.join(',')}|${snap.busyIds.join(',')}|${snap.skeletonExposurePct}`;
    if (!force && key === lastDismantleKey) return;
    lastDismantleKey = key;
    for (const listener of dismantleListeners) listener(snap);
  }

  function findDismantlePartId(obj: THREE.Object3D | null): DismantlePartId | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      const id = cur.userData?.dismantlePartId as DismantlePartId | undefined;
      if (id) return id;
      cur = cur.parent;
    }
    return null;
  }

  renderer.domElement.addEventListener('pointerdown', (ev) => {
    pointerDownX = ev.clientX;
    pointerDownY = ev.clientY;
  });

  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!dismantlePickMode || ev.button !== 0) return;
    const dx = ev.clientX - pointerDownX;
    const dy = ev.clientY - pointerDownY;
    if (dx * dx + dy * dy > 36) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(robotGroup.children, true);
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      const partId = findDismantlePartId(hit.object);
      if (partId && dismantleState.entries[partId].phase === 'attached') {
        if (detachPart(dismantleState, partId)) {
          emitDismantleChange(true);
        }
        break;
      }
    }
  });

  // Estado do rig, animações de teste e física de capa
  let activeAnimation: AnimationId = 'parado';
  let activeAnimEngine: AnimationEngine = 'fk';
  let ikRuntimeState = createIkRuntimeState();
  let animTime = 0;
  let animSpeed = 1.0;
  let windStrength = 1.0;
  let showSkeleton = false;
  let selfCollisionEnabled = false;
  let selfCollisionState = createSelfCollisionState();

  // Marcadores visuais dos alvos IK (exibidos quando Esqueleto + Motor IK estão ativos)
  const ikMarkersGroup = new THREE.Group();
  ikMarkersGroup.name = 'ik_effector_markers';
  ikMarkersGroup.visible = false;
  const ikMarkerGeo = new THREE.OctahedronGeometry(0.036);
  const makeIkMarker = (color: string): THREE.Mesh => {
    const m = new THREE.Mesh(
      ikMarkerGeo,
      new THREE.MeshBasicMaterial({ color, wireframe: false, transparent: true, opacity: 0.9, depthTest: false }),
    );
    m.renderOrder = 25;
    m.visible = false;
    ikMarkersGroup.add(m);
    return m;
  };
  const ikMarkerFootL = makeIkMarker('#22d3ee');
  const ikMarkerFootR = makeIkMarker('#22d3ee');
  const ikMarkerHandL = makeIkMarker('#f59e0b');
  const ikMarkerHandR = makeIkMarker('#f59e0b');
  const ikMarkerTail = makeIkMarker('#a855f7');
  scene.add(ikMarkersGroup);
  let currentRig: CharacterRig | null = null;
  let currentOverlay: SkeletonOverlay | null = null;
  let liveCapes: LiveCapeCloth[] = [];
  let liveTreads: {
    readonly slot: 'pernaEsquerda' | 'pernaDireita';
    readonly isBroken: boolean;
    readonly root: THREE.Group;
    readonly footBone: THREE.Bone;
    readonly update: (spinRad: number) => void;
    readonly dispose: () => void;
  }[] = [];

  // Memória de borda de disparo/golpe/pulo/passos/cauda/cabeça para eventos de VFX e Áudio
  let prevFireL = 0;
  let prevFireR = 0;
  let prevFireD = 0;
  let prevStrike = 0;
  let prevTailStrike = 0;
  let prevHeadStrike = 0;
  let prevAirHeight = 0;
  let prevStepL = 0;
  let prevStepR = 0;
  let prevJump = 0;
  let prevLand = 0;
  let thrusterTimer = 0;

  function addStaticMesh(
    parent: THREE.Object3D,
    mesh: MeshData,
    region: MaterialRegion,
    hex: string,
    finish: Finish,
    effective?: EffectivePbr,
    paintPattern: PaintPattern = 'solido',
    accentHex?: string,
    internalFrame = false,
  ): void {
    const geometry = toGeometry(mesh);
    const isXray = options.estilo === 'raiox';
    const mat = isXray && internalFrame
      ? shaders.getInternalXray(hex)
      : shaders.get(region, hex, finish, options.estilo, effective, paintPattern, accentHex);
    const node = new THREE.Mesh(geometry, mat);
    node.userData.materialRegion = region;
    if (isXray) {
      node.renderOrder = region === 'emissivo' ? 3 : internalFrame || region === 'junta' ? 2 : 1;
    }
    parent.add(node);
    if (isXray) {
      const wire = new THREE.Mesh(geometry, shaders.getXrayWireframe(region, internalFrame));
      wire.renderOrder = internalFrame || region === 'junta' || region === 'emissivo' ? 4 : 5;
      wire.userData.xrayWireframe = true;
      parent.add(wire);
    }
    if (options.contorno && region !== 'emissivo' && options.estilo !== 'holograma' && !isXray) {
      const hull = new THREE.Mesh(outlineGeometry(mesh), new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide }));
      parent.add(hull);
    }
  }

  function addSkinnedMesh(
    parent: THREE.Object3D,
    mesh: MeshData,
    weights: SkinWeightsResult,
    skeleton: THREE.Skeleton,
    holder: THREE.Group,
    region: MaterialRegion,
    hex: string,
    finish: Finish,
    pendingBind: { mesh: THREE.SkinnedMesh; skeleton: THREE.Skeleton; holder: THREE.Group }[],
    effective?: EffectivePbr,
    paintPattern: PaintPattern = 'solido',
    accentHex?: string,
  ): void {
    const geometry = buildSkinnedGeometry(mesh, weights);
    const isXray = options.estilo === 'raiox';
    const mat = shaders.get(region, hex, finish, options.estilo, effective, paintPattern, accentHex);
    const node = new THREE.SkinnedMesh(geometry, mat);
    node.frustumCulled = false;
    node.userData.materialRegion = region;
    if (isXray) {
      node.renderOrder = region === 'emissivo' ? 3 : region === 'junta' ? 2 : 1;
    }
    parent.add(node);
    pendingBind.push({ mesh: node, skeleton, holder });

    if (isXray) {
      const wire = new THREE.SkinnedMesh(geometry, shaders.getXrayWireframe(region, false));
      wire.frustumCulled = false;
      wire.renderOrder = region === 'junta' || region === 'emissivo' ? 4 : 5;
      wire.userData.xrayWireframe = true;
      parent.add(wire);
      pendingBind.push({ mesh: wire, skeleton, holder });
    }

    if (options.contorno && region !== 'emissivo' && options.estilo !== 'holograma' && !isXray) {
      const hullGeo = outlineGeometry(mesh, weights);
      const hullMat = new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide });
      const hull = new THREE.SkinnedMesh(hullGeo, hullMat);
      hull.frustumCulled = false;
      parent.add(hull);
      pendingBind.push({ mesh: hull, skeleton, holder });
    }
  }

  function clearProjectiles(): void {
    for (const p of projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    muzzleL.visible = false;
    muzzleR.visible = false;
    muzzleD.visible = false;
  }

  function spawnProjectile(origin: THREE.Vector3, dir: THREE.Vector3, hexColor: string): void {
    const slot = projectiles.find((p) => !p.active) ?? projectiles[0]!;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.72;
    slot.mesh.visible = true;
    slot.mesh.position.copy(origin);
    slot.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    slot.vel.copy(dir).multiplyScalar(6.4);
    const [r, g, b] = hexToRgb01(hexColor);
    slot.mat.color.setRGB(r, g, b);
    slot.mat.opacity = 1;
  }

  function applyAnimationsToNodes(): void {
    const slotAnimSample = new Map<DismantlePartId, ReturnType<typeof sampleSlotAnimation>>();
    for (const anim of activeAnims) {
      slotAnimSample.set(anim.slot, sampleSlotAnimation(anim));
    }
    for (const [id, entry] of dismantleNodes) {
      const swap = slotAnimSample.get(id);
      const dis = sampleDismantleVisual(dismantleState, id);
      entry.group.visible = dis.visible;
      if (!dis.visible) continue;
      const ox = (swap?.offset[0] ?? 0) + dis.posOffset[0];
      const oy = (swap?.offset[1] ?? 0) + dis.posOffset[1];
      const oz = (swap?.offset[2] ?? 0) + dis.posOffset[2];
      const sFactor = (swap?.scaleFactor ?? 1) * dis.scale;
      entry.group.position.set(entry.basePos[0] + ox, entry.basePos[1] + oy, entry.basePos[2] + oz);
      entry.group.scale.set(
        entry.baseScale[0] * sFactor,
        entry.baseScale[1] * sFactor,
        entry.baseScale[2] * sFactor,
      );
      entry.group.rotation.set(
        entry.baseRot[0] + dis.rotOffset[0],
        entry.baseRot[1] + (swap?.rotY ?? 0) + dis.rotOffset[1],
        entry.baseRot[2] + dis.rotOffset[2],
      );
    }

    // Atualiza visibilidade e poses do endoesqueleto Tinpet unificado (pescoço, coluna, dorso, asas, cauda e membros)
    currentTinpetEndo?.sync(currentRig, dismantleState, options.estilo === 'raiox');
    if (currentChestBadge) {
      currentChestBadge.visible = dismantleState.entries.tronco.phase === 'attached';
    }
  }

  function mountCapeCloth(
    parent: THREE.Object3D,
    anchor: Vec3,
    colorHex: string,
    colliders: readonly ClothCollider[],
    floorY: number,
    effective?: EffectivePbr,
  ): void {
    const cape = createLiveCapeCloth(
      {
        cols: 15,
        rows: 18,
        topWidth: 0.34,
        bottomWidth: 0.58,
        length: 0.88,
        anchor,
      },
      colorHex,
      colliders,
      floorY,
    );
    if (options.estilo === 'holograma') {
      cape.material.color.set('#22d3ee').lerp(new THREE.Color(colorHex), 0.35);
      cape.material.emissive.set('#06b6d4');
      cape.material.emissiveIntensity = 0.65;
      cape.material.transparent = true;
      cape.material.opacity = 0.62;
    } else if (options.estilo === 'raiox') {
      cape.material.color.set('#0284c7');
      cape.material.emissive.set('#38bdf8');
      cape.material.emissiveIntensity = 0.5;
      cape.material.wireframe = true;
      cape.material.transparent = true;
      cape.material.opacity = 0.34;
      cape.material.depthWrite = false;
    } else if (options.estilo === 'desenho') {
      cape.material.roughness = 0.92;
      cape.material.metalness = 0;
    } else {
      cape.material.roughness = effective?.customRugosidade ? effective.rugosidade : 0.76;
      cape.material.metalness = effective?.customMetalicidade ? effective.metalicidade : 0.08;
      if (effective?.customBrilho) {
        cape.material.clearcoat = effective.brilho * 0.65;
        cape.material.clearcoatRoughness = Math.max(0.08, 0.5 - effective.brilho * 0.4);
      }
    }
    parent.add(cape.mesh);
    liveCapes.push(cape);
  }

  let brokenSparkAnchors: { node: THREE.Object3D; localPos: THREE.Vector3; rgb: readonly [number, number, number] }[] = [];
  let brokenSparkTimer = 0;
  let headWeaponAnchors: { node: THREE.Object3D; localPos: THREE.Vector3; localDir: THREE.Vector3 }[] = [];
  let backWeaponAnchors: { node: THREE.Object3D; localPos: THREE.Vector3; localDir: THREE.Vector3 }[] = [];
  let dorsalAnchorCursor = 0;

  function draw(): void {
    clearFocusPatches();
    focusGroups.clear();
    brokenSparkAnchors = [];
    headWeaponAnchors = [];
    backWeaponAnchors = [];
    dorsalAnchorCursor = 0;
    for (const cape of liveCapes) cape.dispose();
    liveCapes = [];
    for (const tread of liveTreads) tread.dispose();
    liveTreads = [];
    disposeGroup(robotGroup);
    disposeGroup(rigOverlayRoot);
    slotNodes.clear();
    dismantleNodes.clear();
    currentTinpetEndo = null;
    currentChestBadge = null;
    currentRig = null;
    currentOverlay = null;
    selfCollisionState = createSelfCollisionState();
    ikRuntimeState = createIkRuntimeState();
    clearProjectiles();

    const robot = current;
    if (!robot) return;

    shaders.beginBuild();
    const finish = robot.appearance.acabamento;
    const paintPattern = robot.appearance.padraoPintura;
    const brokenSlots = new Set<SlotId>(robot.appearance.pecasQuebradas);
    const pbrCfg = robot.appearance.pbr;
    const pbrFor = (region: MaterialRegion, slot?: SlotId): EffectivePbr => resolveEffectivePbr(pbrCfg, finish, region, slot);
    const custom = robot.appearance.personalizacao;
    const bodyPlan = custom.tronco.plano;
    const locomotion = effectiveLegLocomotion(custom);
    const horizontalPlan = bodyPlan === 'quadrupede' || bodyPlan === 'aranha' || bodyPlan === 'centopeia';

    const torsoPlaced = robot.parts.find((p) => p.slot === 'tronco');
    const torsoPos: Vec3 = torsoPlaced?.socket ?? [0, 0.9, 0];
    const torsoScale: Vec3 = torsoPlaced?.scale ?? [1, 1, 1];

    // Hierarquia de âncoras do rig:
    // robotGroup -> pelvisAnchor (torso, frame, pernas, cauda) -> chestAnchor (cabeça, braços, asas, mochila, capa)
    const pelvisAnchor = new THREE.Group();
    pelvisAnchor.name = 'rig_pelvis_anchor';
    pelvisAnchor.position.set(torsoPos[0], torsoPos[1], torsoPos[2]);
    robotGroup.add(pelvisAnchor);

    const segmentCount = custom.tronco.segmentosColuna;
    const chestRelY = horizontalPlan ? 0.14 * torsoScale[1] : 0.24 * torsoScale[1];
    const chestRelZ =
      bodyPlan === 'centopeia'
        ? (((Math.max(3, Math.min(7, segmentCount)) - 1) * 0.22) / 2) * torsoScale[2]
        : horizontalPlan
          ? 0.16 * torsoScale[2]
          : 0;
    const chestWorld: Vec3 = [torsoPos[0], torsoPos[1] + chestRelY, torsoPos[2] + chestRelZ];

    const chestAnchor = new THREE.Group();
    chestAnchor.name = 'rig_chest_anchor';
    chestAnchor.position.set(0, chestRelY, chestRelZ);
    pelvisAnchor.add(chestAnchor);

    const headPlaced = robot.parts.find((p) => p.slot === 'cabeca');
    const headSocket: Vec3 = headPlaced?.socket ?? [0, torsoPos[1] + 0.5, 0];
    const headRelChest: Vec3 = [headSocket[0] - chestWorld[0], headSocket[1] - chestWorld[1], headSocket[2] - chestWorld[2]];

    const headAnchor = new THREE.Group();
    headAnchor.name = 'rig_head_anchor';
    headAnchor.position.set(headRelChest[0], headRelChest[1], headRelChest[2]);
    chestAnchor.add(headAnchor);

    // Armação interna Tinpet acompanha a pelve durante pulo/corrida (destaque diagnóstico em modo Raio-X!)
    const frameGroup = new THREE.Group();
    frameGroup.name = 'rig_frame';
    frameGroup.position.set(-torsoPos[0], -torsoPos[1], -torsoPos[2]);
    addStaticMesh(frameGroup, robot.frame, 'junta', robot.framePalette.junta, finish, pbrFor('junta', 'tronco'), 'solido', undefined, true);
    pelvisAnchor.add(frameGroup);

    // Calcula posições exatas dos sockets cinemáticos (cervical, dorsal, caudal) em espaço não-escalado do tronco!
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
    dorsalAnchor.name = 'rig_dorsal_anchor';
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
    caudalAnchor.name = 'rig_caudal_anchor';
    caudalAnchor.position.set(caudalRelPelvis[0], caudalRelPelvis[1], caudalRelPelvis[2]);
    pelvisAnchor.add(caudalAnchor);

    const torsoBones = createTorsoBones(bodyPlan, segmentCount, {
      cervical: worldToTorsoLocal(headSocket),
      dorsal: worldToTorsoLocal(dorsalWorld),
      caudal: tailAttachRef ? worldToTorsoLocal(tailAttachRef.position) : worldToTorsoLocal(caudalWorld),
    });
    let armLBones: ArmRigBones | undefined;
    let armRBones: ArmRigBones | undefined;
    let legLBones: LegRigBones | undefined;
    let legRBones: LegRigBones | undefined;
    let legHolderL: THREE.Group | undefined;
    let legHolderR: THREE.Group | undefined;
    let legScaleL: Vec3 | undefined;
    let legScaleR: Vec3 | undefined;
    let tailBones: TailRigBones | undefined;
    let wingBones: WingRigBones | undefined;
    let acessorioAnchor: THREE.Object3D | undefined;
    let acessorioKind: 'pod' | 'wings' | 'tail' | 'none' = 'none';
    let acessorioWingBones: WingRigBones | undefined;
    let acessorioTailBones: TailRigBones | undefined;

    const skeletonsToInit: THREE.Skeleton[] = [];
    const pendingBind: { mesh: THREE.SkinnedMesh; skeleton: THREE.Skeleton; holder: THREE.Group }[] = [];

    /** Cria um nó estrutural permanente para os ossos do rig (nunca se desloca quando a carapaça externa é desmontada!). */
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

    const addPartOverlays = (group: THREE.Group, placed: Robot['parts'][number]): void => {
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
    };

    // Pontos de boca de arma para animação de Disparo
    const muzzleLocalL = new THREE.Vector3(0, -0.14, 0.14);
    const muzzleLocalR = new THREE.Vector3(0, -0.14, 0.14);
    let muzzleBoneL: THREE.Bone | undefined;
    let muzzleBoneR: THREE.Bone | undefined;

    for (const placed of robot.parts) {
      const slot = placed.slot;
      const group = new THREE.Group();
      group.rotation.set(...placed.rotation);
      group.scale.set(...placed.scale);
      group.name = `encaixe:${slot}`;

      let parentAnchor: THREE.Group = pelvisAnchor;
      let localPos: Vec3 = [placed.socket[0] - torsoPos[0], placed.socket[1] - torsoPos[1], placed.socket[2] - torsoPos[2]];

      if (slot === 'cabeca') {
        parentAnchor = headAnchor;
        localPos = [0, 0, 0];
      } else if (slot === 'bracoEsquerdo' || slot === 'bracoDireito') {
        parentAnchor = chestAnchor;
        localPos = [placed.socket[0] - chestWorld[0], placed.socket[1] - chestWorld[1], placed.socket[2] - chestWorld[2]];
      } else if (slot === 'acessorio') {
        parentAnchor = dorsalAnchor;
        localPos = [placed.socket[0] - dorsalWorld[0], placed.socket[1] - dorsalWorld[1], placed.socket[2] - dorsalWorld[2]];
      }

      group.position.set(localPos[0], localPos[1], localPos[2]);
      group.userData.dismantlePartId = slot;
      parentAnchor.add(group);
      const nodeEntry = { group, basePos: localPos, baseRot: placed.rotation, baseScale: placed.scale };
      slotNodes.set(slot, nodeEntry);
      if (slot !== 'acessorio' || Object.keys(placed.part.regions).length > 0) {
        dismantleNodes.set(slot, nodeEntry);
      }
      if (slot === 'cabeca' || slot === 'tronco') {
        registerFocusNode(slot, group);
      } else if (slot === 'bracoDireito' || slot === 'bracoEsquerdo') {
        registerFocusNode(slot, group);
        registerFocusNode('bracos', group);
      } else if (slot === 'pernaDireita' || slot === 'pernaEsquerda') {
        registerFocusNode(slot, group);
        registerFocusNode('pernas', group);
      } else if (slot === 'acessorio') {
        registerFocusNode('dorso', group);
      }

      const isBroken = brokenSlots.has(slot);
      const detachRegion = isBroken ? placed.part.damage.detachRegion : null;
      const shouldSkipRegion = (region: MaterialRegion): boolean => detachRegion === region;

      if (slot === 'cabeca' || slot === 'acessorio') {
        const wPts = placed.part.points.filter(
          (pt) => pt.id === 'saida_disparo' || pt.id === 'emissor' || pt.id.startsWith('tubo_missil_'),
        );
        const dest = slot === 'cabeca' ? headWeaponAnchors : backWeaponAnchors;
        for (const pt of wPts) {
          dest.push({
            node: group,
            localPos: new THREE.Vector3(...pt.position),
            localDir: new THREE.Vector3(...pt.direction).normalize(),
          });
        }
      }

      if (isBroken) {
        const sparkPts = placed.part.damage.sparkPointIds
          .map((id) => placed.part.points.find((pt) => pt.id === id))
          .filter((pt): pt is NonNullable<typeof pt> => Boolean(pt));
        const rgb = hexToRgb01(placed.palette.emissivo);
        if (sparkPts.length > 0) {
          for (const pt of sparkPts) {
            brokenSparkAnchors.push({ node: group, localPos: new THREE.Vector3(...pt.position), rgb });
          }
        } else {
          brokenSparkAnchors.push({ node: group, localPos: new THREE.Vector3(0, 0.04, 0.06), rgb });
        }
      }

      if (slot === 'tronco') {
        const torsoHolder = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, slot, torsoBones.root);
        skeletonsToInit.push(torsoBones.skeleton);
        for (const region of MATERIAL_REGIONS) {
          const mesh = placed.part.regions[region];
          if (!mesh || shouldSkipRegion(region)) continue;
          const weights = computeTorsoSkinWeights(mesh.positions, bodyPlan, segmentCount);
          addSkinnedMesh(group, mesh, weights, torsoBones.skeleton, torsoHolder, region, placed.palette[region], finish, pendingBind, pbrFor(region, slot), paintPattern, placed.palette.acento);
        }
        // Emblema no peito (decalque + número de unidade) acompanhando o peito sem Z-fighting.
        if (
          (robot.appearance.decalque !== 'nenhum' || robot.appearance.numeroPeito !== '') &&
          !horizontalPlan
        ) {
          const badgeSize = 128;
          const badgeRgba = bakeChestBadgeRgba(
            robot.appearance.decalque,
            robot.appearance.numeroPeito,
            placed.palette.placa,
            placed.palette.acento,
            badgeSize,
          );
          const badgeTex = new THREE.DataTexture(new Uint8Array(badgeRgba.buffer, badgeRgba.byteOffset, badgeRgba.byteLength), badgeSize, badgeSize, THREE.RGBAFormat);
          badgeTex.colorSpace = THREE.SRGBColorSpace;
          badgeTex.flipY = true;
          badgeTex.needsUpdate = true;
          const badgeMat = new THREE.MeshBasicMaterial({
            map: badgeTex,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          const badgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.155, 0.155), badgeMat);
          badgeMesh.position.set(0, 0.055 * torsoScale[1], 0.165 * torsoScale[2]);
          badgeMesh.renderOrder = 4;
          chestAnchor.add(badgeMesh);
          currentChestBadge = badgeMesh;
        }
      } else if (slot === 'bracoEsquerdo' || slot === 'bracoDireito') {
        const isLeft = slot === 'bracoEsquerdo';
        const armMode = effectiveArmMode(custom, isLeft ? 'bracoEsquerdo' : 'bracoDireito');
        const bones = createArmBones(isLeft ? 'esquerda' : 'direita', armMode);
        if (isLeft) armLBones = bones;
        else armRBones = bones;
        const armHolder = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, slot, bones.root);
        skeletonsToInit.push(bones.skeleton);

        // Localiza ponto de disparo real da arma (bazooka usa o cano frontal no antebraço!)
        const targetVec = isLeft ? muzzleLocalL : muzzleLocalR;
        if (armMode === 'bazooka') {
          if (isLeft) muzzleBoneL = bones.forearm;
          else muzzleBoneR = bones.forearm;
          targetVec.set(bones.sideSign * 0.02, -0.015, 0.48);
        } else {
          if (isLeft) muzzleBoneL = bones.hand;
          else muzzleBoneR = bones.hand;
          const firePt = placed.part.points.find((pt) => pt.id === 'saida_disparo' || pt.id.startsWith('saida'));
          if (firePt) {
            targetVec.set(
              firePt.position[0] - (bones.forearm.position.x + bones.hand.position.x),
              firePt.position[1] - (bones.forearm.position.y + bones.hand.position.y),
              firePt.position[2] - (bones.forearm.position.z + bones.hand.position.z),
            );
          }
        }

        for (const region of MATERIAL_REGIONS) {
          const mesh = placed.part.regions[region];
          if (!mesh || shouldSkipRegion(region)) continue;
          const weights = computeArmSkinWeights(mesh.positions, armMode);
          addSkinnedMesh(group, mesh, weights, bones.skeleton, armHolder, region, placed.palette[region], finish, pendingBind, pbrFor(region, slot), paintPattern, placed.palette.acento);
        }
      } else if (slot === 'pernaEsquerda' || slot === 'pernaDireita') {
        const isLeft = slot === 'pernaEsquerda';
        const sideSign: 1 | -1 = isLeft ? 1 : -1;
        const allPos = mergeRegionPositions(placed.part.regions);
        const bounds = computePositionsBounds(allPos, sideSign);
        const bones = createLegBones(isLeft ? 'esquerda' : 'direita', locomotion, bounds, segmentCount);
        if (isLeft) {
          legLBones = bones;
          legScaleL = placed.scale;
        } else {
          legRBones = bones;
          legScaleR = placed.scale;
        }
        const legHolder = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, slot, bones.root);
        if (isLeft) legHolderL = legHolder;
        else legHolderR = legHolder;
        skeletonsToInit.push(bones.skeleton);

        for (const region of MATERIAL_REGIONS) {
          const mesh = placed.part.regions[region];
          if (!mesh || shouldSkipRegion(region)) continue;
          const weights = computeLegSkinWeights(mesh.positions, locomotion, bounds, segmentCount, sideSign, region);
          addSkinnedMesh(group, mesh, weights, bones.skeleton, legHolder, region, placed.palette[region], finish, pendingBind, pbrFor(region, slot), paintPattern, placed.palette.acento);
        }

        if (locomotion === 'esteira') {
          let tMinX = Infinity;
          let tMaxX = -Infinity;
          let tMinZ = Infinity;
          let tMaxZ = -Infinity;
          let tMinY = Infinity;
          let tMaxY = -Infinity;
          for (let i = 0; i < allPos.length; i += 3) {
            const x = allPos[i] ?? 0;
            const y = allPos[i + 1] ?? 0;
            const z = allPos[i + 2] ?? 0;
            if (y <= bounds.minY + 0.275) {
              if (x < tMinX) tMinX = x;
              if (x > tMaxX) tMaxX = x;
              if (y < tMinY) tMinY = y;
              if (y > tMaxY) tMaxY = y;
              if (z < tMinZ) tMinZ = z;
              if (z > tMaxZ) tMaxZ = z;
            }
          }
          const trackH = Number.isFinite(tMaxY) ? Math.max(0.2, Math.min(0.28, tMaxY - tMinY)) : 0.26;
          const radius = trackH * 0.5;
          const halfW = Number.isFinite(tMaxX) ? Math.min(0.082, Math.max(0.056, (tMaxX - tMinX) * 0.45)) : 0.068;
          const zBack = Number.isFinite(tMinZ) ? tMinZ + radius : 0.008;
          const zFront = Number.isFinite(tMaxZ) ? Math.max(zBack + 0.02, tMaxZ - radius) : 0.062;
          const centerX = Number.isFinite(tMinX) ? (tMinX + tMaxX) * 0.5 - bones.shin.position.x : 0;
          const centerY = (Number.isFinite(tMinY) ? tMinY + radius : -0.82) - bones.shin.position.y;
          const zMid = (zFront + zBack) * 0.5;
          const spanZ = Math.max(0.03, zFront - zBack);

          const treadRoot = new THREE.Group();
          treadRoot.name = `tread_animator_${slot}`;
          bones.shin.add(treadRoot);

          const cleatGeo = new THREE.BoxGeometry(halfW * 1.9, 0.014, 0.024);
          const hubBoltGeo = new THREE.BoxGeometry(0.014, radius * 0.62, 0.014);
          const hubCrossGeo = new THREE.BoxGeometry(0.014, 0.014, radius * 0.62);
          const cleatMat = shaders.get('junta', placed.palette.junta, finish, options.estilo, pbrFor('junta', slot), paintPattern, placed.palette.acento);
          const hubMat = shaders.get('acento', placed.palette.acento, finish, options.estilo, pbrFor('acento', slot), paintPattern, placed.palette.acento);

          const wheelHubs: THREE.Group[] = [];
          for (let wi = 0; wi < 4; wi += 1) {
            const wz = zBack + (spanZ * wi) / 3;
            for (const s of [-1, 1]) {
              const hub = new THREE.Group();
              hub.position.set(centerX + s * (halfW + 0.001), centerY, wz);
              const b1 = new THREE.Mesh(hubBoltGeo, hubMat);
              const b2 = new THREE.Mesh(hubCrossGeo, hubMat);
              hub.add(b1, b2);
              treadRoot.add(hub);
              wheelHubs.push(hub);
            }
          }

          const cleats: THREE.Mesh[] = [];
          const cleatCount = 12;
          const cleatR = radius + 0.003;
          const perimeter = 2 * spanZ + 2 * Math.PI * cleatR;
          for (let ci = 0; ci < cleatCount; ci += 1) {
            const m = new THREE.Mesh(cleatGeo, cleatMat);
            treadRoot.add(m);
            cleats.push(m);
          }

          const updateTread = (spinRad: number): void => {
            for (const hub of wheelHubs) hub.rotation.x = spinRad;
            const travel = spinRad * cleatR;
            for (let ci = 0; ci < cleats.length; ci += 1) {
              const rawU = ((ci / cleatCount) * perimeter + travel) % perimeter;
              const u = rawU < 0 ? rawU + perimeter : rawU;
              let py = centerY;
              let pz = zMid;
              let rx = 0;
              if (u < spanZ) {
                // Topo avançando para +Z
                pz = zBack + u;
                py = centerY + cleatR;
                rx = 0;
              } else if (u < spanZ + Math.PI * cleatR) {
                // Arco dianteiro descendo em +Z
                const a = (u - spanZ) / cleatR;
                pz = zFront + Math.sin(a) * cleatR;
                py = centerY + Math.cos(a) * cleatR;
                rx = a;
              } else if (u < 2 * spanZ + Math.PI * cleatR) {
                // Base retornando para -Z
                const d = u - (spanZ + Math.PI * cleatR);
                pz = zFront - d;
                py = centerY - cleatR;
                rx = Math.PI;
              } else {
                // Arco traseiro subindo em -Z
                const a = (u - (2 * spanZ + Math.PI * cleatR)) / cleatR;
                pz = zBack - Math.sin(a) * cleatR;
                py = centerY - Math.cos(a) * cleatR;
                rx = Math.PI + a;
              }
              const cm = cleats[ci]!;
              cm.position.set(centerX, py, pz);
              cm.rotation.set(rx, 0, 0);
            }
          };
          updateTread(0);

          liveTreads.push({
            slot,
            isBroken,
            root: treadRoot,
            footBone: bones.foot,
            update: updateTread,
            dispose: () => {
              cleatGeo.dispose();
              hubBoltGeo.dispose();
              hubCrossGeo.dispose();
            },
          });
        }
      } else if (slot === 'acessorio') {
        if (Object.keys(placed.part.regions).length > 0) {
          acessorioAnchor = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, 'acessorio_socket');
        }
        const backKind = MOTIFS[placed.part.recipe.familia].costas;
        const isClassicCape = backKind === 'capa' && Object.keys(placed.part.regions).length > 0;
        const isClassicWings =
          (backKind === 'asas_inseto' || backKind === 'asas_ave' || backKind === 'asas_morcego' || backKind === 'asas_dragao') &&
          Object.keys(placed.part.regions).length > 0;
        const isClassicScorpion = backKind === 'cauda_escorpiao' && Object.keys(placed.part.regions).length > 0;
        const isClassicTail = (backKind === 'cauda' || isClassicScorpion) && Object.keys(placed.part.regions).length > 0;

        if (isClassicCape) {
          acessorioKind = 'pod';
          // Mantém o manto/fechos blindados nos ombros e substitui a placa rígida de tecido por física Verlet real!
          for (const region of MATERIAL_REGIONS) {
            const mesh = placed.part.regions[region];
            if (!mesh || region === 'acento' || shouldSkipRegion(region)) continue;
            addStaticMesh(group, mesh, region, placed.palette[region], finish, pbrFor(region, 'tronco'), paintPattern, placed.palette.acento);
          }
          if (!isBroken) {
            const scaleY = Math.max(0.4, placed.scale[1]);
            const floorLocalY = -placed.socket[1] / scaleY + 0.04;
            const armorMult = custom.tronco.blindagem === 'pesada' ? 1.2 : custom.tronco.blindagem === 'leve' ? 0.92 : 1.0;
            const bulk = Math.max(0.85, Math.max(torsoScale[0], torsoScale[2]) * armorMult);
            const colliders: ClothCollider[] = [
              { center: [0, -0.06, 0.06], radius: 0.165 * bulk },
              { center: [0, -0.34, 0.04], radius: 0.18 * bulk },
              { center: [0, -0.64, 0.02], radius: 0.17 * bulk },
              { center: [-0.11 * bulk, -0.78, 0.01], radius: 0.12 * bulk },
              { center: [0.11 * bulk, -0.78, 0.01], radius: 0.12 * bulk },
            ];
            mountCapeCloth(group, [0, 0.098, -0.125], placed.palette.acento, colliders, floorLocalY, pbrFor('acento', 'tronco'));
          }
        } else if (isClassicWings && !wingBones) {
          acessorioKind = 'wings';
          registerFocusNode('asas', group);
          wingBones = createWingBones();
          acessorioWingBones = wingBones;
          const wingHolder = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, 'acessorio_wings', wingBones.root);
          skeletonsToInit.push(wingBones.skeleton);
          for (const region of MATERIAL_REGIONS) {
            const mesh = placed.part.regions[region];
            if (!mesh || shouldSkipRegion(region)) continue;
            const weights = computeWingSkinWeights(mesh.positions);
            addSkinnedMesh(group, mesh, weights, wingBones.skeleton, wingHolder, region, placed.palette[region], finish, pendingBind, pbrFor(region, 'tronco'), paintPattern, placed.palette.acento);
          }
        } else if (isClassicTail && !tailBones) {
          acessorioKind = 'tail';
          registerFocusNode('cauda', group);
          const allPos = mergeRegionPositions(placed.part.regions);
          const { maxLength, tipDir, anchors } = computeTailSkinWeights(allPos, isClassicScorpion);
          tailBones = createTailBones(maxLength, tipDir, anchors);
          acessorioTailBones = tailBones;
          const tailHolder = createBoneHolder(parentAnchor, localPos, placed.rotation, placed.scale, 'acessorio_tail', tailBones.root);
          skeletonsToInit.push(tailBones.skeleton);
          for (const region of MATERIAL_REGIONS) {
            const mesh = placed.part.regions[region];
            if (!mesh || shouldSkipRegion(region)) continue;
            const { weights } = computeTailSkinWeights(mesh.positions, isClassicScorpion);
            addSkinnedMesh(group, mesh, weights, tailBones.skeleton, tailHolder, region, placed.palette[region], finish, pendingBind, pbrFor(region, 'tronco'), paintPattern, placed.palette.acento);
          }
        } else {
          if (Object.keys(placed.part.regions).length > 0) acessorioKind = 'pod';
          for (const region of MATERIAL_REGIONS) {
            const mesh = placed.part.regions[region];
            if (mesh && !shouldSkipRegion(region)) addStaticMesh(group, mesh, region, placed.palette[region], finish, pbrFor(region, 'tronco'), paintPattern, placed.palette.acento);
          }
        }
      } else {
        // Cabeça acompanha headAnchor rigidamente (sem distorcer viseira/bico/chifres)
        for (const region of MATERIAL_REGIONS) {
          const mesh = placed.part.regions[region];
          if (mesh && !shouldSkipRegion(region)) addStaticMesh(group, mesh, region, placed.palette[region], finish, pbrFor(region, slot), paintPattern, placed.palette.acento);
        }
      }

      addPartOverlays(group, placed);
    }

    // Subpeças anatômicas: cauda pélvica (rig 5 vértebras), asas dorsais (rig 2 asas), pod/capa nas costas (física Verlet!)
    let backPodAnchor: THREE.Object3D | undefined;
    for (const attach of robot.attachments) {
      const group = new THREE.Group();
      group.rotation.set(...attach.rotation);
      group.scale.set(...attach.scale);
      group.name = `anexo:${attach.id}`;

      const isTail = attach.id === 'tail';
      const parentAnchor = isTail ? caudalAnchor : dorsalAnchor;
      const refWorld = isTail ? caudalWorld : dorsalWorld;
      const attachPos: Vec3 = [attach.position[0] - refWorld[0], attach.position[1] - refWorld[1], attach.position[2] - refWorld[2]];
      group.position.set(attachPos[0], attachPos[1], attachPos[2]);
      if (attach.id === 'backPod' || attach.id === 'wings' || attach.id === 'tail') {
        group.userData.dismantlePartId = attach.id;
        dismantleNodes.set(attach.id, { group, basePos: attachPos, baseRot: attach.rotation, baseScale: attach.scale });
      }
      parentAnchor.add(group);

      if (attach.id === 'tail') {
        registerFocusNode('cauda', group);
        const isScorpionTail = custom.cauda.tipo === 'escorpiao';
        const allPos = mergeRegionPositions(attach.regions);
        const { maxLength, tipDir, anchors } = computeTailSkinWeights(allPos, isScorpionTail);
        tailBones = createTailBones(maxLength, tipDir, anchors);
        const tailHolder = createBoneHolder(parentAnchor, attachPos, attach.rotation, attach.scale, 'tail', tailBones.root);
        skeletonsToInit.push(tailBones.skeleton);
        for (const region of MATERIAL_REGIONS) {
          const mesh = attach.regions[region];
          if (!mesh) continue;
          const { weights } = computeTailSkinWeights(mesh.positions, isScorpionTail);
          addSkinnedMesh(group, mesh, weights, tailBones.skeleton, tailHolder, region, attach.palette[region], finish, pendingBind, pbrFor(region, 'tronco'));
        }
      } else if (attach.id === 'wings') {
        registerFocusNode('asas', group);
        wingBones = createWingBones();
        const wingsHolder = createBoneHolder(parentAnchor, attachPos, attach.rotation, attach.scale, 'wings', wingBones.root);
        skeletonsToInit.push(wingBones.skeleton);
        for (const region of MATERIAL_REGIONS) {
          const mesh = attach.regions[region];
          if (!mesh) continue;
          const weights = computeWingSkinWeights(mesh.positions);
          addSkinnedMesh(group, mesh, weights, wingBones.skeleton, wingsHolder, region, attach.palette[region], finish, pendingBind, pbrFor(region, 'tronco'));
        }
      } else if (attach.id === 'backPod' && custom.dorso.tipo === 'capa') {
        backPodAnchor = createBoneHolder(parentAnchor, attachPos, attach.rotation, attach.scale, 'backPod_socket');
        registerFocusNode('dorso', group);
        for (const region of MATERIAL_REGIONS) {
          const mesh = attach.regions[region];
          if (!mesh || region === 'acento') continue;
          addStaticMesh(group, mesh, region, attach.palette[region], finish, pbrFor(region, 'tronco'));
        }
        const scaleY = Math.max(0.4, attach.scale[1]);
        const floorLocalY = -attach.position[1] / scaleY + 0.04;
        const armorMult = custom.tronco.blindagem === 'pesada' ? 1.2 : custom.tronco.blindagem === 'leve' ? 0.92 : 1.0;
        const bulk = Math.max(0.85, Math.max(torsoScale[0], torsoScale[2]) * armorMult);
        const colliders: ClothCollider[] = [
          { center: [0, -0.06, 0.12], radius: 0.165 * bulk },
          { center: [0, -0.34, 0.1], radius: 0.18 * bulk },
          { center: [0, -0.64, 0.08], radius: 0.17 * bulk },
          { center: [-0.11 * bulk, -0.78, 0.06], radius: 0.12 * bulk },
          { center: [0.11 * bulk, -0.78, 0.06], radius: 0.12 * bulk },
        ];
        mountCapeCloth(group, [0, 0.08, -0.058], attach.palette.acento, colliders, floorLocalY, pbrFor('acento', 'tronco'));
      } else {
        if (attach.id === 'backPod') {
          backPodAnchor = createBoneHolder(parentAnchor, attachPos, attach.rotation, attach.scale, 'backPod_socket');
          registerFocusNode('dorso', group);
        }
        for (const region of MATERIAL_REGIONS) {
          const mesh = attach.regions[region];
          if (mesh) addStaticMesh(group, mesh, region, attach.palette[region], finish, pbrFor(region, 'tronco'));
        }
      }
    }

    shaders.pruneUnused();

    // Inicializa matrizes de mundo em pose de repouso (T/A-pose exata) e vincula cada SkinnedMesh em DetachedBindMode
    // ao seu `boneHolder` permanente (garante que ossos do esqueleto NUNCA flutuem ou voem com a carapaça ao desmontar!)
    robotGroup.updateMatrixWorld(true);
    const restPelvisInv = new THREE.Matrix4().copy(pelvisAnchor.matrixWorld).invert();
    const restChestInv = new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.chest.matrixWorld).invert();
    const restDorsalInv = new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.dorsalSocket.matrixWorld).invert();
    const restCaudalInv = new THREE.Matrix4().copy(restPelvisInv).multiply(torsoBones.caudalSocket.matrixWorld).invert();
    const restSegmentsInv = torsoBones.segments?.map((sb) =>
      new THREE.Matrix4().copy(restPelvisInv).multiply(sb.matrixWorld).invert(),
    );
    const extractLegRoots = (bones: LegRigBones | undefined): readonly THREE.Vector3[] | undefined => {
      if (!bones?.multiLegs) return undefined;
      const v = new THREE.Vector3();
      return bones.multiLegs.map((lb) => {
        lb.getWorldPosition(v);
        return v.clone().applyMatrix4(restPelvisInv);
      });
    };
    const socketSync = {
      restChestInv,
      restDorsalInv,
      restCaudalInv,
      torsoScale,
      legScaleL,
      legScaleR,
      legHolderL,
      legHolderR,
      restSegmentsInv,
      restLegRootPelvisL: extractLegRoots(legLBones),
      restLegRootPelvisR: extractLegRoots(legRBones),
    };

    for (const skel of skeletonsToInit) {
      skel.calculateInverses();
    }
    for (const item of pendingBind) {
      item.mesh.bindMode = THREE.DetachedBindMode;
      item.mesh.bind(item.skeleton, item.holder.matrixWorld);
      const { mesh, holder } = item;
      mesh.onBeforeRender = () => {
        mesh.bindMatrixInverse.copy(holder.matrixWorld).invert();
      };
    }

    const rigCtx = resolveRobotAnimationProfile(robot);
    const availableAnimations = buildAvailableAnimations(rigCtx);
    activeAnimation = ensureValidAnimation(activeAnimation, availableAnimations);

    const effLeft = rigCtx.leftArmMode;
    const effRight = rigCtx.rightArmMode;
    const leftHasFingers = effLeft === 'padrao' || effLeft === 'membro';
    const rightHasFingers = effRight === 'padrao' || effRight === 'membro';
    const leftIsPaw = effLeft === 'pata';
    const rightIsPaw = effRight === 'pata';

    const armBonesCount = (armLBones ? 8 : 0) + (armRBones ? 8 : 0);
    const legBonesCount =
      (legLBones ? legLBones.skeleton.bones.length : 0) + (legRBones ? legRBones.skeleton.bones.length : 0);
    const tailBoneCount = tailBones ? 5 : 0;
    const wingBonesCount = wingBones ? 3 : 0;
    const fingerBoneCount = (armLBones && leftHasFingers ? 5 : 0) + (armRBones && rightHasFingers ? 5 : 0);
    const pawBoneCount =
      (legLBones ? 2 : 0) + (legRBones ? 2 : 0) + (armLBones && leftIsPaw ? 2 : 0) + (armRBones && rightIsPaw ? 2 : 0);

    // Ponto de boca do canhão dorsal relativo a dorsalAnchor (alinhado com os canos elevados ~16° acima da cabeça)
    const backAttach = robot.attachments.find((a) => a.id === 'backPod');
    const dorsalMuzzleLocal = backAttach
      ? new THREE.Vector3(
          backAttach.position[0] - dorsalWorld[0],
          backAttach.position[1] - dorsalWorld[1] + 0.44 * backAttach.scale[1],
          backAttach.position[2] - dorsalWorld[2] + 0.38 * backAttach.scale[2],
        )
      : new THREE.Vector3(0, 0.42, 0.28);

    // Dimensões anatômicas reais para o solver de autocolisão de corpo inteiro
    const prop = robot.appearance.proporcoes;
    const armorBulk = custom.tronco.blindagem === 'pesada' ? 1.24 : custom.tronco.blindagem === 'leve' ? 0.9 : 1.0;
    const headScale = headPlaced?.scale ?? [1, 1, 1];
    const legPlaced = robot.parts.find((p) => p.slot === 'pernaDireita' || p.slot === 'pernaEsquerda');
    const legScale = legPlaced?.scale ?? [1, 1, 1];
    const wProfL = weaponCollisionProfile(effLeft, rigCtx.rangedLeft, rigCtx.meleeLeft);
    const wProfR = weaponCollisionProfile(effRight, rigCtx.rangedRight, rigCtx.meleeRight);
    const armThickL = Math.max(0.75, prop.bracos * prop.membros * custom.bracoEsquerdo.grossura);
    const armThickR = Math.max(0.75, prop.bracos * prop.membros * custom.bracoDireito.grossura);
    const armLenL = Math.max(0.75, prop.bracos * custom.bracoEsquerdo.comprimento);
    const armLenR = Math.max(0.75, prop.bracos * custom.bracoDireito.comprimento);
    const snoutMouth =
      rigCtx.headMouth === 'tromba'
        ? 0.22
        : rigCtx.headMouth === 'bico_galinha' || rigCtx.headMouth === 'bico_rapina' || rigCtx.headSkull === 'focinho'
          ? 0.14
          : rigCtx.headMouth === 'queliceras' || rigCtx.headMouth === 'mandibula' || rigCtx.headMouth === 'presas'
            ? 0.1
            : 0;
    const snoutHorn = rigCtx.headHorn !== 'nenhum' && rigCtx.headHorn !== 'padrao' ? 0.08 * custom.cabeca.chifreTamanho : 0;
    const collisionDimensions: RigCollisionDimensions = {
      torsoRadius: Math.max(0.11, 0.148 * Math.max(torsoScale[0], torsoScale[2]) * prop.tronco * armorBulk),
      torsoWidth: Math.max(0.14, 0.2 * torsoScale[0] * custom.tronco.largura * prop.ombros * armorBulk),
      torsoDepth: Math.max(0.14, 0.18 * torsoScale[2] * custom.tronco.profundidade * armorBulk),
      headRadius: Math.max(0.11, 0.148 * Math.max(headScale[0], headScale[2]) * prop.cabeca),
      headHeight: Math.max(0.16, 0.23 * headScale[1] * prop.cabeca),
      headSnoutOffset: Math.max(snoutMouth, snoutHorn) * headScale[2],
      armRadiusL: wProfL.radius * armThickL,
      armRadiusR: wProfR.radius * armThickR,
      weaponReachL: wProfL.reach * armLenL,
      weaponReachR: wProfR.reach * armLenR,
      legRadius: Math.max(0.056, 0.072 * Math.max(legScale[0], legScale[2]) * prop.membros * (armorBulk > 1.1 ? 1.12 : 1.0)),
      wingSpan: Math.max(0.32, 0.44 * custom.asas.envergadura),
      hasBackPod: Boolean(backPodAnchor) || custom.dorso.tipo !== 'nenhum',
      backPodRadius: custom.dorso.tipo === 'tanque' || custom.dorso.tipo === 'canhao_dorsal' ? 0.15 : 0.118,
      hasTail: Boolean(tailBones),
    };

    currentRig = {
      root: robotGroup,
      pelvisAnchor,
      chestAnchor,
      dorsalAnchor,
      caudalAnchor,
      headAnchor,
      ...(backPodAnchor ? { backPodAnchor } : {}),
      ...(acessorioAnchor ? { acessorioAnchor, acessorioKind } : {}),
      dimensions: collisionDimensions,
      torso: torsoBones,
      ...(armLBones ? { armL: armLBones } : {}),
      ...(armRBones ? { armR: armRBones } : {}),
      ...(legLBones ? { legL: legLBones } : {}),
      ...(legRBones ? { legR: legRBones } : {}),
      ...(tailBones ? { tail: tailBones } : {}),
      ...(wingBones ? { wings: wingBones } : {}),
      boneCount: torsoBones.skeleton.bones.length + 1 + armBonesCount + legBonesCount + tailBoneCount + wingBonesCount,
      fingerBoneCount,
      tailBoneCount,
      pawBoneCount,
      helperGroup: rigOverlayRoot,
      context: rigCtx,
      availableAnimations,
      basePelvisPos: new THREE.Vector3(torsoPos[0], torsoPos[1], torsoPos[2]),
      baseChestPos: new THREE.Vector3(0, chestRelY, chestRelZ),
      baseDorsalPos: new THREE.Vector3(dorsalRelPelvis[0], dorsalRelPelvis[1], dorsalRelPelvis[2]),
      baseCaudalPos: new THREE.Vector3(caudalRelPelvis[0], caudalRelPelvis[1], caudalRelPelvis[2]),
      baseHeadRelChest: new THREE.Vector3(headRelChest[0], headRelChest[1], headRelChest[2]),
      socketSync,
      muzzleLocalL,
      muzzleLocalR,
      ...(muzzleBoneL ? { muzzleBoneL } : {}),
      ...(muzzleBoneR ? { muzzleBoneR } : {}),
      dorsalMuzzleLocal,
    };

    // ---------- Endoesqueleto metálico articulado Tinpet (100% conectado osso-a-osso: pescoço, coluna, dorso, asas, cauda e membros) ----------
    const armLSlot = slotNodes.get('bracoEsquerdo');
    const armRSlot = slotNodes.get('bracoDireito');
    const legLSlot = slotNodes.get('pernaEsquerda');
    const legRSlot = slotNodes.get('pernaDireita');
    const backPodNode = dismantleNodes.get('backPod');
    const wingsNode = dismantleNodes.get('wings');
    const tailNode = dismantleNodes.get('tail');
    const acessorioNode = dismantleNodes.get('acessorio');
    const dorsalToChestPlacement = (
      p: { basePos: Vec3; baseRot: Vec3; baseScale: Vec3 },
    ): { basePos: Vec3; baseRot: Vec3; baseScale: Vec3 } => ({
      ...p,
      basePos: [
        p.basePos[0] + dorsalRelPelvis[0],
        p.basePos[1] + dorsalRelPelvis[1] - chestRelY,
        p.basePos[2] + dorsalRelPelvis[2] - chestRelZ,
      ],
    });
    const caudalToPelvisPlacement = (
      p: { basePos: Vec3; baseRot: Vec3; baseScale: Vec3 },
    ): { basePos: Vec3; baseRot: Vec3; baseScale: Vec3 } => ({
      ...p,
      basePos: [
        p.basePos[0] + caudalRelPelvis[0],
        p.basePos[1] + caudalRelPelvis[1],
        p.basePos[2] + caudalRelPelvis[2],
      ],
    });

    currentTinpetEndo = buildTinpetEndoskeleton({
      bodyPlan,
      torsoScale,
      pelvisAnchor,
      chestAnchor,
      dorsalAnchor,
      caudalAnchor,
      headAnchor,
      frameGroup,
      chestRel: [0, chestRelY, chestRelZ],
      dorsalRel: dorsalRelPelvis,
      caudalRel: caudalRelPelvis,
      headRelChest,
      armL: armLSlot && armLBones ? { placement: armLSlot, bones: armLBones } : undefined,
      armR: armRSlot && armRBones ? { placement: armRSlot, bones: armRBones } : undefined,
      legL: legLSlot && legLBones ? { placement: legLSlot, bones: legLBones } : undefined,
      legR: legRSlot && legRBones ? { placement: legRSlot, bones: legRBones } : undefined,
      backPod: backPodNode ? dorsalToChestPlacement(backPodNode) : undefined,
      wings:
        wingsNode && wingBones && !acessorioWingBones
          ? { placement: dorsalToChestPlacement(wingsNode), bones: wingBones, span: collisionDimensions.wingSpan }
          : undefined,
      tail: tailNode && tailBones && !acessorioTailBones ? { placement: caudalToPelvisPlacement(tailNode), bones: tailBones } : undefined,
      acessorio: acessorioNode
        ? {
            placement: dorsalToChestPlacement(acessorioNode),
            kind: acessorioKind,
            wingBones: acessorioWingBones,
            tailBones: acessorioTailBones,
            wingSpan: collisionDimensions.wingSpan,
          }
        : undefined,
      centipedeSegmentZ: torsoBones.segmentBaseZ,
    });

    currentOverlay = createSkeletonOverlay(currentRig);
    currentOverlay.group.visible = showSkeleton;
    rigOverlayRoot.add(currentOverlay.group);

    // Ajusta altura do alvo da câmera suavemente para planos baixos
    target.y = bodyPlan === 'centopeia' ? 0.42 : bodyPlan === 'aranha' ? 0.56 : bodyPlan === 'quadrupede' ? 0.68 : 0.86;

    // Aplica a pose inicial imediatamente (sem salto visual no primeiro frame)
    evaluateAndApplyAnimation(activeAnimEngine, activeAnimation, animTime, 0.016, currentRig, ikRuntimeState);
    applyAnimationsToNodes();
    robotGroup.updateMatrixWorld(true);
    resolveRigSelfCollisions(currentRig, selfCollisionState, 0.05, selfCollisionEnabled);
    robotGroup.updateMatrixWorld(true);
    if (showSkeleton) currentOverlay.update();

    // Se havia foco ativo em alguma peça ou região antes da reconstrução da malha, re-vincula o brilho sutil à nova geometria!
    if (focusTarget && focusRemaining > 0.05 && (focusTarget !== 'robo' || focusRegion !== null)) {
      applyFocusPatchesForTarget(focusTarget, focusRegion);
    }
    emitDismantleChange(true);
  }

  function triggerFxForRobot(robot: Robot): void {
    const nextHashes = {} as Record<SlotId, string>;
    for (const placed of robot.parts) nextHashes[placed.slot] = placed.part.hash;

    const { mode, changed } = computeSlotDiff(prevPartHashes, nextHashes);
    prevPartHashes = nextHashes;
    if (mode === 'none') return;

    activeAnims = createSlotAnimations(mode, changed);
    sound?.playPartSnap(changed[0]);

    const torso = robot.parts.find((p) => p.slot === 'tronco') ?? robot.parts[0];
    const primaryHex = torso?.palette.emissivo ?? '#14b8a6';
    const secondaryHex = torso?.palette.acento ?? '#f59e0b';
    const primaryRgb = hexToRgb01(primaryHex);
    const secondaryRgb = hexToRgb01(secondaryHex);

    if (mode === 'assemble') {
      resetDismantleState(dismantleState);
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
    particleUniforms.uBaseSize.value = Math.max(11, Math.min(20, Math.min(width, height) * 0.022));
    particleUniforms.uPixelRatio.value = renderer.getPixelRatio();
  }

  new ResizeObserver(resize).observe(container);
  resize();
  setView('iso');

  let lastTime = performance.now();
  const startTime = lastTime;
  let rafId = 0;
  let timerId = 0;

  function renderFrame(): void {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const elapsed = (now - startTime) / 1000;
    animTime += dt * animSpeed;

    shaders.update(elapsed);

    if (spinning) robotGroup.rotation.y += dt * 0.6;

    // 1. Atualiza rig esquelético (Legado FK ou Cinemática Inversa IK) + física de autocolisão + capa + VFX
    if (currentRig && current) {
      const pose = evaluateAndApplyAnimation(activeAnimEngine, activeAnimation, animTime, dt, currentRig, ikRuntimeState);

      // Escala e suaviza sombra de contato no chão durante pulo ou voo!
      const sScale = Math.max(0.42, 1 - pose.airHeight * 0.48);
      shadow.scale.set(sScale, sScale, 1);
      shadowMat.opacity = Math.max(0.22, 1 - pose.airHeight * 0.65);

      robotGroup.updateMatrixWorld(true);

      // Física de detecção e desvio de autocolisão entre membros (braços, pernas, tronco, cabeça, cauda, asas)
      resolveRigSelfCollisions(currentRig, selfCollisionState, dt, selfCollisionEnabled);

      // Atualiza giro das lagartas e roletes para `esteira`
      if (liveTreads.length > 0) {
        for (const tread of liveTreads) {
          tread.root.visible = !tread.isBroken && dismantleState.entries[tread.slot].phase === 'attached';
          tread.update(tread.footBone.rotation.x);
        }
      }

      // Física Verlet em tempo real nas capas (reage à gravidade + movimento do peito + fluxo de ar da corrida/pulo/vento!)
      if (liveCapes.length > 0) {
        currentRig.chestAnchor.getWorldQuaternion(_chestQuat);
        for (const cape of liveCapes) {
          cape.update(dt * Math.max(0.5, animSpeed), _chestQuat, pose.clothAirflow, windStrength);
        }
      }

      // VFX de Disparo, Jatos e Passos usando canais customizáveis (jatos, armas, passos)
      const torso = current.parts.find((p) => p.slot === 'tronco') ?? current.parts[0];
      const energyHex = torso?.palette.emissivo ?? '#38bdf8';
      const accentHex = torso?.palette.acento ?? '#f59e0b';

      const vfxCfg = current.appearance.vfx;
      const jetVfx = resolveVfxColors(vfxCfg.jatos, energyHex, accentHex);
      const weaponVfx = resolveVfxColors(vfxCfg.armas, energyHex, accentHex);
      const stepVfx = resolveVfxColors(vfxCfg.passos, accentHex, energyHex);

      robotGroup.getWorldQuaternion(_robotQuat);
      _worldDir.set(0, 0, 1).applyQuaternion(_robotQuat).normalize();

      const emitWeaponVfx = (
        kind: NonNullable<typeof currentRig>['context']['rangedLeft'],
        origin: THREE.Vector3,
        dir: THREE.Vector3,
        vfx: ResolvedVfxPalette,
        soundKind: Parameters<SoundEngine['playWeaponFire']>[0],
      ): void => {
        sound?.playWeaponFire(soundKind);
        const mult = vfx.intensity;
        if (kind === 'cone') {
          const isDefault = vfxCfg.armas.estilo === 'padrao' && !vfxCfg.armas.cor;
          particlePool.burstCone({
            origin: [origin.x, origin.y, origin.z],
            direction: [dir.x, dir.y, dir.z],
            count: Math.max(12, Math.round(28 * mult)),
            halfAngleRad: 0.44,
            speedMin: 1.5,
            speedMax: 3.4,
            primaryRgb: isDefault ? ([1.0, 0.48, 0.12] as const) : vfx.primaryRgb,
            secondaryRgb: isDefault ? ([1.0, 0.86, 0.28] as const) : vfx.secondaryRgb,
            sizeScale: 1.32,
          });
          return;
        }
        if (kind === 'suporte') {
          const isDefault = vfxCfg.armas.estilo === 'padrao' && !vfxCfg.armas.cor;
          const auraPrimary: readonly [number, number, number] = isDefault ? [0.22, 0.94, 0.68] : vfx.primaryRgb;
          const auraSecondary: readonly [number, number, number] = isDefault ? [0.45, 0.96, 1.0] : vfx.secondaryRgb;
          const waveColor = isDefault ? '#34d399' : vfx.primaryHex;
          particlePool.burstAura({
            origin: [origin.x, Math.max(0.08, origin.y - 0.12), origin.z],
            radius: 0.24,
            count: Math.max(14, Math.round(24 * mult)),
            riseSpeed: 1.35,
            expandSpeed: 0.95,
            primaryRgb: auraPrimary,
            secondaryRgb: auraSecondary,
          });
          triggerShockwave(shockwave, [origin.x, 0.03, origin.z], 1.25 * Math.min(1.4, mult), waveColor);
          return;
        }
        spawnProjectile(origin, dir, vfx.primaryHex);
        particlePool.burstCone({
          origin: [origin.x, origin.y, origin.z],
          direction: [dir.x, dir.y, dir.z],
          count: Math.max(8, Math.round(14 * mult)),
          halfAngleRad: kind === 'explosivo' || kind === 'bazooka' ? 0.36 : 0.22,
          speedMin: 0.95,
          speedMax: 2.5,
          primaryRgb: vfx.primaryRgb,
          secondaryRgb: vfx.secondaryRgb,
          sizeScale: kind === 'canhao' || kind === 'bazooka' ? 1.25 : 1.0,
        });
      };

      if (pose.firePulseL > 0.05 && currentRig.muzzleBoneL) {
        _worldPos.copy(currentRig.muzzleLocalL);
        currentRig.muzzleBoneL.localToWorld(_worldPos);
        muzzleL.visible = true;
        muzzleL.position.copy(_worldPos);
        const s = (0.65 + pose.firePulseL * 0.95) * (0.8 + weaponVfx.intensity * 0.22);
        muzzleL.scale.set(s, s, s);
        muzzleMatL.color.set(weaponVfx.primaryHex).lerp(new THREE.Color('#ffffff'), 0.52);
        muzzleMatL.opacity = pose.firePulseL * 0.92;
        if (prevFireL <= 0.7 && pose.firePulseL > 0.7) {
          const kindL = currentRig.context.rangedLeft ?? 'tiro';
          emitWeaponVfx(kindL, _worldPos, _worldDir, weaponVfx, kindL);
        }
      } else {
        muzzleL.visible = false;
      }

      if (pose.firePulseR > 0.05 && currentRig.muzzleBoneR) {
        _worldPos.copy(currentRig.muzzleLocalR);
        currentRig.muzzleBoneR.localToWorld(_worldPos);
        muzzleR.visible = true;
        muzzleR.position.copy(_worldPos);
        const s = (0.65 + pose.firePulseR * 0.95) * (0.8 + weaponVfx.intensity * 0.22);
        muzzleR.scale.set(s, s, s);
        muzzleMatR.color.set(weaponVfx.primaryHex).lerp(new THREE.Color('#ffffff'), 0.52);
        muzzleMatR.opacity = pose.firePulseR * 0.92;
        if (prevFireR <= 0.7 && pose.firePulseR > 0.7) {
          const kindR = currentRig.context.rangedRight ?? 'tiro';
          emitWeaponVfx(kindR, _worldPos, _worldDir, weaponVfx, kindR);
        }
      } else {
        muzzleR.visible = false;
      }

      // Disparo de armas de cabeça (tubo_missil_*, emissor, saida_disparo) e mochila/canhão dorsal
      if (pose.firePulseDorsal > 0.05) {
        const useHeadAnchors =
          headWeaponAnchors.length > 0 &&
          currentRig.context.headWeaponKind &&
          currentRig.context.headWeaponKind !== 'none';
        const useBackAnchors =
          backWeaponAnchors.length > 0 &&
          currentRig.context.backWeaponKind &&
          currentRig.context.backWeaponKind !== 'none';
        const activeAnchors = useHeadAnchors && useBackAnchors
          ? [...headWeaponAnchors, ...backWeaponAnchors]
          : useHeadAnchors
            ? headWeaponAnchors
            : useBackAnchors
              ? backWeaponAnchors
              : [];

        const dorsalKind =
          currentRig.context.headWeaponKind && currentRig.context.headWeaponKind !== 'none'
            ? currentRig.context.headWeaponKind
            : currentRig.context.backWeaponKind && currentRig.context.backWeaponKind !== 'none'
              ? currentRig.context.backWeaponKind
              : 'canhao';

        if (activeAnchors.length > 0) {
          const picked = activeAnchors[dorsalAnchorCursor % activeAnchors.length]!;
          _worldPos.copy(picked.localPos);
          picked.node.localToWorld(_worldPos);
        } else {
          const dorsalRef = currentRig.dorsalAnchor ?? currentRig.chestAnchor;
          _worldPos.copy(currentRig.dorsalMuzzleLocal);
          dorsalRef.localToWorld(_worldPos);
          // Canos dorsais elevados ~16° para cima sobre a cabeça
          _worldDir.set(0, Math.sin(0.28), Math.cos(0.28));
          dorsalRef.getWorldQuaternion(_chestQuat);
          _worldDir.applyQuaternion(_chestQuat).normalize();
        }

        muzzleD.visible = true;
        muzzleD.position.copy(_worldPos);
        const s = (0.78 + pose.firePulseDorsal * 1.1) * (0.8 + weaponVfx.intensity * 0.22);
        muzzleD.scale.set(s, s, s);
        muzzleMatD.color.set(weaponVfx.primaryHex).lerp(new THREE.Color('#ffffff'), 0.52);
        muzzleMatD.opacity = pose.firePulseDorsal * 0.94;
        if (prevFireD <= 0.7 && pose.firePulseDorsal > 0.7) {
          dorsalAnchorCursor += 1;
          const sndKind = dorsalKind === 'suporte' || dorsalKind === 'optico' || dorsalKind === 'explosivo' ? dorsalKind : 'dorsal';
          emitWeaponVfx(dorsalKind, _worldPos, _worldDir, weaponVfx, sndKind);
        }
      } else {
        muzzleD.visible = false;
      }

      // VFX + Áudio de Combate (faíscas + impacto sonoro da arma exata que desferiu o golpe!)
      if (pose.strikePulse > 0.65 && prevStrike <= 0.65 && pose.strikeSource !== 'tail' && pose.strikeSource !== 'head') {
        const isLeftStrike = pose.strikeSource === 'left';
        const bone = isLeftStrike
          ? (currentRig.armL?.hand ?? currentRig.chestAnchor)
          : (currentRig.armR?.hand ?? currentRig.armL?.hand ?? currentRig.chestAnchor);
        bone.getWorldPosition(_worldPos);
        const meleeKind = isLeftStrike
          ? (currentRig.context.meleeLeft ?? currentRig.context.meleeRight ?? 'punho')
          : (currentRig.context.meleeRight ?? currentRig.context.meleeLeft ?? 'punho');
        sound?.playMeleeImpact(meleeKind);
        particlePool.burst({
          origin: [_worldPos.x, _worldPos.y, _worldPos.z],
          count: Math.max(12, Math.round(24 * weaponVfx.intensity)),
          spread: 0.14,
          speedMin: 1.0,
          speedMax: 2.6,
          primaryRgb: weaponVfx.primaryRgb,
          secondaryRgb: weaponVfx.secondaryRgb,
          upwardBias: 0.35,
        });
        if (currentRig.context.meleeLeft === 'martelo' || currentRig.context.meleeRight === 'martelo') {
          triggerShockwave(shockwave, [_worldPos.x, 0.02, _worldPos.z], 1.25, weaponVfx.primaryHex);
        }
      }

      // VFX + Áudio de Ataque de Cauda (ferrão de escorpião com faíscas venenosas / lâmina / clava na ponta da 5ª vértebra!)
      if (pose.tailStrikePulse > 0.62 && prevTailStrike <= 0.62 && currentRig.tail) {
        currentRig.tail.chain[4].getWorldPosition(_worldPos);
        sound?.playMeleeImpact(currentRig.context.tailAttackKind ?? 'chicote');
        const venomRgb: readonly [number, number, number] =
          currentRig.context.tailAttackKind === 'escorpiao' && vfxCfg.armas.estilo === 'padrao' && !vfxCfg.armas.cor
            ? [0.22, 0.96, 0.45]
            : weaponVfx.primaryRgb;
        particlePool.burst({
          origin: [_worldPos.x, _worldPos.y, _worldPos.z],
          count: Math.max(14, Math.round(30 * weaponVfx.intensity)),
          spread: 0.16,
          speedMin: 1.1,
          speedMax: 2.9,
          primaryRgb: venomRgb,
          secondaryRgb: weaponVfx.secondaryRgb,
          upwardBias: 0.2,
        });
        if (currentRig.context.tailAttackKind === 'clava') {
          triggerShockwave(shockwave, [_worldPos.x, 0.02, _worldPos.z], 1.3, weaponVfx.primaryHex);
        }
      }

      // VFX + Áudio de Ataque de Cabeça (bicada / mordida / investida de chifre)
      if (pose.headStrikePulse > 0.62 && prevHeadStrike <= 0.62) {
        currentRig.headAnchor.getWorldPosition(_worldPos);
        _worldPos.addScaledVector(_worldDir, 0.18);
        sound?.playMeleeImpact(currentRig.context.headAttackKind ?? 'bicada');
        particlePool.burst({
          origin: [_worldPos.x, _worldPos.y, _worldPos.z],
          count: Math.max(12, Math.round(22 * weaponVfx.intensity)),
          spread: 0.12,
          speedMin: 1.0,
          speedMax: 2.5,
          primaryRgb: weaponVfx.primaryRgb,
          secondaryRgb: weaponVfx.secondaryRgb,
          upwardBias: 0.22,
        });
        if (currentRig.context.headAttackKind === 'investida_chifre') {
          triggerShockwave(shockwave, [0, 0.02, 0.25], 1.15, weaponVfx.primaryHex);
        }
      }

      // Áudio e partículas customizáveis de passos sincronizados com a fase exata da marcha/corrida
      if (activeAnimation === 'caminhar' || activeAnimation === 'correr') {
        const stepKind = classifyFootstepKind(currentRig.context.locomotionProfile);
        const emitFootstepVfx = (footNode: THREE.Object3D | undefined, sideFallbackX: number): void => {
          if (footNode) {
            footNode.getWorldPosition(_worldPos);
          } else {
            _worldPos.set(sideFallbackX, 0.04, 0);
          }
          const isRun = activeAnimation === 'correr';
          const count = Math.max(6, Math.round((isRun ? 14 : 9) * stepVfx.intensity));
          particlePool.burstAura({
            origin: [_worldPos.x, 0.03, _worldPos.z],
            radius: isRun ? 0.09 : 0.06,
            count,
            riseSpeed: isRun ? 0.72 : 0.48,
            expandSpeed: isRun ? 1.15 : 0.78,
            primaryRgb: stepVfx.primaryRgb,
            secondaryRgb: stepVfx.secondaryRgb,
          });
        };
        if (pose.stepPulseL > 0.62 && prevStepL <= 0.62) {
          sound?.playFootstep(stepKind);
          emitFootstepVfx(currentRig.legL?.foot, 0.14);
        }
        if (pose.stepPulseR > 0.62 && prevStepR <= 0.62) {
          sound?.playFootstep(stepKind);
          emitFootstepVfx(currentRig.legR?.foot, -0.14);
        }
      }

      // Áudio contínuo de propulsores / antigravidade / esteiras de tanque
      const thrusterMode = classifyThrusterMode(
        currentRig.context.locomotionProfile,
        currentRig.context.flightMode === 'asas',
        activeAnimation,
      );
      const thrusterIntensity =
        thrusterMode === 'off'
          ? 0
          : Math.max(
              pose.thrusterPulse,
              activeAnimation === 'correr' || activeAnimation === 'voo' ? 0.72 : 0.36,
            );
      sound?.updateThruster(thrusterIntensity, thrusterMode);

      // VFX contínuo customizável de jatos / propulsores (jatos sempre ativos quando em voo, foguete, hover, hidrojato ou propulsor dorsal)
      const hasJetHardware =
        currentRig.context.flightMode === 'foguete' ||
        currentRig.context.flightMode === 'flutuante' ||
        currentRig.context.locomotionProfile === 'aquatico' ||
        currentRig.context.backPodType === 'propulsor' ||
        currentRig.context.wingType === 'jato';
      const effectiveJetPulse = Math.max(pose.thrusterPulse, hasJetHardware ? 0.38 : 0);
      if (effectiveJetPulse > 0.2) {
        thrusterTimer += dt;
        const interval = Math.max(0.045, 0.085 / Math.max(0.6, jetVfx.intensity));
        if (thrusterTimer >= interval) {
          thrusterTimer = 0;
          const isAqua = currentRig.context.locomotionProfile === 'aquatico';
          const useCustomJetColors = vfxCfg.jatos.estilo !== 'padrao' || Boolean(vfxCfg.jatos.cor);
          const jetPrimary: readonly [number, number, number] =
            isAqua && !useCustomJetColors ? [0.22, 0.86, 0.98] : jetVfx.primaryRgb;
          const jetSecondary: readonly [number, number, number] =
            isAqua && !useCustomJetColors ? [0.85, 0.97, 1.0] : useCustomJetColors ? jetVfx.secondaryRgb : [1, 0.85, 0.35];

          const nozzles: THREE.Object3D[] = [];
          if (currentRig.backPodAnchor && (currentRig.context.backPodType === 'propulsor' || currentRig.context.wingType === 'jato')) {
            nozzles.push(currentRig.backPodAnchor);
          }
          if (currentRig.legL?.foot && currentRig.legR?.foot && (currentRig.context.locomotionProfile === 'foguete' || isAqua)) {
            nozzles.push(currentRig.legL.foot, currentRig.legR.foot);
          }
          if (nozzles.length === 0) {
            nozzles.push(currentRig.legL?.foot ?? currentRig.pelvisAnchor);
          }

          const perNozzle = Math.max(4, Math.round(((4 + effectiveJetPulse * 6) * jetVfx.intensity) / nozzles.length));
          for (const nozzle of nozzles) {
            nozzle.getWorldPosition(_worldPos);
            particlePool.burstCone({
              origin: [_worldPos.x, Math.max(0.05, _worldPos.y - 0.04), _worldPos.z - 0.05],
              direction: isAqua ? [0, 0.15, -1] : [0, -0.88, -0.45],
              count: perNozzle,
              halfAngleRad: isAqua ? 0.38 : 0.28,
              speedMin: 0.65,
              speedMax: 1.65 * Math.min(1.5, jetVfx.intensity),
              primaryRgb: jetPrimary,
              secondaryRgb: jetSecondary,
              sizeScale: 1.05,
            });
          }
        }
      } else {
        thrusterTimer = 0;
      }

      // VFX + Áudio de Pulo (propulsão na decolagem + onda de choque na aterrissagem)
      if (activeAnimation === 'pular') {
        if ((pose.jumpPulse > 0.62 && prevJump <= 0.62) || (pose.airHeight > 0.06 && prevAirHeight <= 0.06)) {
          if (pose.jumpPulse > 0.62 && prevJump <= 0.62) sound?.playJump();
          if (pose.airHeight > 0.06 && prevAirHeight <= 0.06) {
            triggerShockwave(shockwave, [0, 0.02, 0], 1.15, jetVfx.primaryHex);
            particlePool.burst({
              origin: [0, 0.08, 0],
              count: Math.max(14, Math.round(26 * jetVfx.intensity)),
              spread: 0.25,
              speedMin: 0.8,
              speedMax: 2.1,
              primaryRgb: jetVfx.primaryRgb,
              secondaryRgb: jetVfx.secondaryRgb,
              upwardBias: 0.8,
            });
          }
        }
        if ((pose.landPulse > 0.62 && prevLand <= 0.62) || (pose.airHeight <= 0.04 && prevAirHeight > 0.08)) {
          if (pose.landPulse > 0.62 && prevLand <= 0.62) {
            const heavy = currentRig.context.locomotionProfile !== 'ave' && currentRig.context.locomotionProfile !== 'aranha';
            sound?.playLand(heavy);
          }
          if (pose.airHeight <= 0.04 && prevAirHeight > 0.08) {
            triggerShockwave(shockwave, [0, 0.02, 0], 1.35, stepVfx.primaryHex);
            particlePool.burstAura({
              origin: [0, 0.04, 0],
              radius: 0.16,
              count: Math.max(14, Math.round(28 * stepVfx.intensity)),
              riseSpeed: 0.78,
              expandSpeed: 1.65,
              primaryRgb: stepVfx.primaryRgb,
              secondaryRgb: stepVfx.secondaryRgb,
            });
          }
        }
      }

      prevFireL = pose.firePulseL;
      prevFireR = pose.firePulseR;
      prevFireD = pose.firePulseDorsal;
      prevStrike = pose.strikePulse;
      prevTailStrike = pose.tailStrikePulse;
      prevHeadStrike = pose.headStrikePulse;
      prevAirHeight = pose.airHeight;
      prevStepL = pose.stepPulseL;
      prevStepR = pose.stepPulseR;
      prevJump = pose.jumpPulse;
      prevLand = pose.landPulse;

      if (showSkeleton && currentOverlay) {
        currentOverlay.update();
      }
      const showIkMarkers = showSkeleton && activeAnimEngine === 'ik';
      ikMarkersGroup.visible = showIkMarkers;
      if (showIkMarkers) {
        const m = ikRuntimeState.lastMarkers;
        const setMarker = (mesh: THREE.Mesh, pt?: Vec3): void => {
          mesh.visible = Boolean(pt);
          if (pt) mesh.position.set(pt[0], pt[1], pt[2]);
        };
        setMarker(ikMarkerFootL, m.footL);
        setMarker(ikMarkerFootR, m.footR);
        setMarker(ikMarkerHandL, m.handL);
        setMarker(ikMarkerHandR, m.handR);
        setMarker(ikMarkerTail, m.tailTip);
      }
    }

    // 2. Atualiza projéteis em voo
    for (const p of projectiles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mat.opacity = Math.max(0, 1 - p.life / p.maxLife);
    }

    // 3. Animações de encaixe/troca de peça
    if (activeAnims.length > 0) {
      const remaining = stepSlotAnimations(activeAnims, dt);
      applyAnimationsToNodes();
      if (remaining === 0) activeAnims = [];
    }

    // 3a. Simulação de Desmontagem / Drop (Dismantle) + faíscas de destrave e áudio
    const dismantleEvents = stepDismantle(dismantleState, dt);
    if (dismantleEvents.length > 0) {
      for (const ev of dismantleEvents) {
        const node = dismantleNodes.get(ev.id);
        const worldOrigin = new THREE.Vector3(0, 0.9, 0);
        if (node) {
          node.group.getWorldPosition(worldOrigin);
        }
        if (ev.type === 'unlock') {
          sound?.playDismantleUnlock(ev.id);
          particlePool.burst({
            origin: [worldOrigin.x, worldOrigin.y, worldOrigin.z],
            count: 14,
            spread: 0.14,
            speedMin: 0.8,
            speedMax: 2.1,
            primaryRgb: [1.0, 0.78, 0.22],
            secondaryRgb: [0.32, 0.85, 1.0],
            upwardBias: 0.35,
          });
        } else if (ev.type === 'eject') {
          sound?.playDismantleEject(ev.id);
          particlePool.burst({
            origin: [worldOrigin.x, worldOrigin.y, worldOrigin.z],
            count: 28,
            spread: 0.22,
            speedMin: 1.1,
            speedMax: 2.8,
            primaryRgb: [1.0, 0.56, 0.16],
            secondaryRgb: [0.35, 0.88, 1.0],
            upwardBias: 0.4,
          });
          triggerShockwave(shockwave, [worldOrigin.x, Math.max(0.04, worldOrigin.y - 0.1), worldOrigin.z], 0.72, '#38bdf8');
        } else if (ev.type === 'reattach_start') {
          sound?.playDismantleReattach(ev.id);
        } else if (ev.type === 'reattach_done') {
          sound?.playPartSnap(ev.id);
          particlePool.burst({
            origin: [worldOrigin.x, worldOrigin.y, worldOrigin.z],
            count: 20,
            spread: 0.16,
            speedMin: 0.65,
            speedMax: 1.75,
            primaryRgb: [0.22, 0.86, 0.98],
            secondaryRgb: [0.95, 0.98, 1.0],
            upwardBias: 0.25,
          });
        }
      }
      emitDismantleChange();
    }
    if (hasAnyDismantledPart(dismantleState) || dismantleEvents.length > 0 || options.estilo === 'raiox') {
      applyAnimationsToNodes();
    }

    // 3b. Faíscas contínuas de peças em estado quebrado (Roadmap item 7)
    if (brokenSparkAnchors.length > 0) {
      brokenSparkTimer += dt;
      if (brokenSparkTimer >= 0.14) {
        brokenSparkTimer = 0;
        for (const anchor of brokenSparkAnchors) {
          _worldPos.copy(anchor.localPos);
          anchor.node.localToWorld(_worldPos);
          particlePool.burst({
            origin: [_worldPos.x, _worldPos.y, _worldPos.z],
            count: 5,
            spread: 0.08,
            speedMin: 0.65,
            speedMax: 1.85,
            primaryRgb: [1.0, 0.72, 0.18],
            secondaryRgb: anchor.rgb,
            upwardBias: 0.35,
          });
        }
      }
    } else {
      brokenSparkTimer = 0;
    }

    // 4. Partículas e onda de energia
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

    // 5. Foco visual sutil na peça ou região editada/pintada (anel halo + brilho isolado + leve ajuste do alvo da câmera)
    if (focusRemaining > 0 && focusTarget) {
      focusRemaining = Math.max(0, focusRemaining - dt);
      const totalDur = focusTarget === 'robo' && focusRegion ? FOCUS_DURATION * 0.72 : FOCUS_DURATION;
      const tNorm = Math.min(1, focusRemaining / totalDur);
      // Sobe rápido nos primeiros 12% e desvanece organicamente
      const envelope = tNorm > 0.88 ? (1 - tNorm) / 0.12 : Math.pow(tNorm / 0.88, 1.35);
      const pulse = 0.84 + 0.16 * Math.sin(performance.now() * 0.011);
      const hasVisualHighlight = focusTarget !== 'robo' || focusRegion !== null;
      focusIntensity = hasVisualHighlight ? envelope * pulse * (focusTarget === 'robo' ? 0.68 : 1.0) : 0;

      if (focusTarget !== 'robo') {
        const bounds = computeFocusBounds(focusTarget);
        if (bounds && focusIntensity > 0.01) {
          focusHaloGroup.visible = true;
          focusHaloGroup.position.lerp(bounds.center, Math.min(1, dt * 16));
          focusHaloGroup.quaternion.copy(camera.quaternion);
          const ringScale = bounds.radius * (1.02 + (1 - tNorm) * 0.16);
          focusHaloGroup.scale.setScalar(ringScale);
          focusInnerMat.opacity = focusIntensity * 0.52;
          focusOuterMat.opacity = focusIntensity * 0.3;
        } else {
          focusHaloGroup.visible = false;
        }
      } else {
        focusHaloGroup.visible = false;
      }

      if (hasVisualHighlight) {
        for (const patch of focusPatches) {
          if (
            patch.clone instanceof THREE.MeshStandardMaterial ||
            patch.clone instanceof THREE.MeshToonMaterial ||
            patch.clone instanceof THREE.MeshLambertMaterial
          ) {
            patch.clone.emissive.copy(patch.baseEmissive).lerp(FOCUS_TINT, focusIntensity * 0.6);
            patch.clone.emissiveIntensity = patch.baseIntensity + focusIntensity * 0.26;
          } else if (patch.clone instanceof THREE.ShaderMaterial && patch.clone.uniforms.uBoost) {
            patch.clone.uniforms.uBoost.value = (patch.baseBoost ?? 1) + focusIntensity * 0.55;
          }
        }
      }

      if (focusRemaining <= 0) {
        clearFocusPatches();
        focusHaloGroup.visible = false;
        focusIntensity = 0;
        focusTarget = null;
        focusRegion = null;
      }
    }

    if (focusCamActive) {
      const camEase = 1 - Math.exp(-6.5 * dt);
      controls.target.lerp(focusCamGoal, camEase);
      if (controls.target.distanceTo(focusCamGoal) < 0.004) {
        controls.target.copy(focusCamGoal);
        focusCamActive = false;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  function scheduleNext(): void {
    if (isSoftwareGl) {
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

  window.addEventListener('beforeunload', () => {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(timerId);
    clearFocusPatches();
    focusInnerGeo.dispose();
    focusOuterGeo.dispose();
    focusInnerMat.dispose();
    focusOuterMat.dispose();
    for (const cape of liveCapes) cape.dispose();
    shaders.dispose();
    boltGeo.dispose();
    muzzleGeo.dispose();
    muzzleMatL.dispose();
    muzzleMatR.dispose();
    muzzleMatD.dispose();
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
      focusCamActive = false;
      clearFocusPatches();
      focusHaloGroup.visible = false;
      focusRemaining = 0;
      focusIntensity = 0;
      focusTarget = null;
      focusRegion = null;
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
      activeTheme = theme;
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
      if (options.estilo === 'ps1') applyStyle('ps1');
      draw();
    },
    focusPoint(targetVec, offsetVec, zoomLevel = 2.6) {
      focusCamActive = false;
      robotGroup.rotation.y = 0;
      controls.target.set(...targetVec);
      camera.position.set(targetVec[0] + offsetVec[0], targetVec[1] + offsetVec[1], targetVec[2] + offsetVec[2]);
      camera.zoom = zoomLevel;
      camera.updateProjectionMatrix();
      controls.update();
    },
    focusPart(partTarget, region) {
      triggerFocusPart(partTarget, region);
    },
    focusState() {
      return { target: focusTarget, region: focusRegion, intensity: Number(focusIntensity.toFixed(3)) };
    },
    setAnimation(id) {
      const allowed = currentRig?.availableAnimations ?? ANIMATION_OPTIONS;
      activeAnimation = ensureValidAnimation(id, allowed);
      animTime = 0;
      prevFireL = 0;
      prevFireR = 0;
      prevFireD = 0;
      prevStrike = 0;
      prevTailStrike = 0;
      prevHeadStrike = 0;
      prevAirHeight = 0;
      prevStepL = 0;
      prevStepR = 0;
      prevJump = 0;
      prevLand = 0;
      if (activeAnimation === 'parado') sound?.updateThruster(0, 'off');
      if (activeAnimation !== 'disparar') clearProjectiles();
    },
    animation: () => activeAnimation,
    setAnimEngine(engine) {
      activeAnimEngine = engine;
      ikRuntimeState = createIkRuntimeState();
      ikMarkersGroup.visible = showSkeleton && engine === 'ik';
    },
    animEngine: () => activeAnimEngine,
    availableAnimations: () => currentRig?.availableAnimations ?? ANIMATION_OPTIONS,
    setAnimSpeed(speed) {
      animSpeed = Math.max(0.25, Math.min(2.5, speed));
    },
    animSpeed: () => animSpeed,
    setWind(strength) {
      windStrength = Math.max(0, Math.min(2.5, strength));
    },
    wind: () => windStrength,
    setShowSkeleton(on) {
      showSkeleton = on;
      ikMarkersGroup.visible = on && activeAnimEngine === 'ik';
      if (currentOverlay) {
        currentOverlay.group.visible = on;
        if (on) currentOverlay.update();
      }
    },
    showSkeleton: () => showSkeleton,
    setSelfCollision(on) {
      selfCollisionEnabled = on;
    },
    selfCollision: () => selfCollisionEnabled,
    dismantlePart(id) {
      const ok = detachPart(dismantleState, id);
      if (ok) emitDismantleChange(true);
      return ok;
    },
    reattachPart(id) {
      const ok = reattachPart(dismantleState, id);
      if (ok) emitDismantleChange(true);
      return ok;
    },
    toggleDismantlePart(id) {
      const res = toggleDismantlePart(dismantleState, id);
      if (res !== 'noop') emitDismantleChange(true);
      return res;
    },
    dismantleAll() {
      const count = dismantleAllSequential(dismantleState, presentDismantleIds());
      emitDismantleChange(true);
      return count;
    },
    reattachAll() {
      const count = reattachAllSequential(dismantleState, presentDismantleIds());
      emitDismantleChange(true);
      return count;
    },
    resetDismantle() {
      resetDismantleState(dismantleState);
      applyAnimationsToNodes();
      emitDismantleChange(true);
    },
    setDismantlePickMode(on) {
      dismantlePickMode = on;
      renderer.domElement.style.cursor = on ? 'crosshair' : '';
    },
    dismantlePickMode: () => dismantlePickMode,
    dismantleSnapshot: () => getDismantleSnapshot(dismantleState, presentDismantleIds()),
    onDismantleChange(listener) {
      dismantleListeners.add(listener);
      listener(getDismantleSnapshot(dismantleState, presentDismantleIds()));
      return () => {
        dismantleListeners.delete(listener);
      };
    },
    rigStats() {
      const rep = selfCollisionState.lastReport;
      return {
        boneCount: currentRig?.boneCount ?? 0,
        fingerBoneCount: currentRig?.fingerBoneCount ?? 0,
        tailBoneCount: currentRig?.tailBoneCount ?? 0,
        pawBoneCount: currentRig?.pawBoneCount ?? 0,
        hasCapePhysics: liveCapes.length > 0,
        animation: activeAnimation,
        animEngine: activeAnimEngine,
        ik: ikRuntimeState.lastTelemetry,
        animSpeed,
        windStrength,
        showSkeleton,
        selfCollisionEnabled,
        activeAvoidances: rep.activeAvoidances,
        totalDeflectionDeg: rep.totalDeflectionDeg,
        collidingPairs: rep.collidingPairs,
        activeProjectiles: projectiles.filter((p) => p.active).length,
        profileLabel: currentRig?.context.profileLabel ?? 'Bípede Humanoide',
        availableAnimations: currentRig?.availableAnimations ?? ANIMATION_OPTIONS,
      };
    },
    fxStats() {
      return {
        activeAnimations: activeAnims.length,
        activeParticles: particlePool.activeCount,
        shockwaveActive: shockwave.active,
        style: options.estilo,
      };
    },
    capturePng() {
      renderer.render(scene, camera);
      return new Promise<Blob | null>((resolve) => {
        renderer.domElement.toBlob((blob) => resolve(blob), 'image/png');
      });
    },
  };

  return api;
}
