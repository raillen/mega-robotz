// Visualizador: monta o robô com o gerador headless e só desenha. Nenhuma regra de forma mora aqui.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { ARCHETYPE_ACCENTS, DEFAULT_PALETTE, exportRobotGlb, type Palette } from '../export/glb.ts';
import { buildRobot, recipeFromModel, rollRobot, type Robot, type RobotRecipe } from '../generators/robot.ts';
import { generateNextDeterministicSeed } from '../core/random/prng.ts';
import { findModel, modelsFor } from '../model/catalog.ts';
import { CHASSIS, slotEnvelope } from '../model/chassis.ts';
import { CHASSIS_IDS, MATERIAL_REGIONS, RARITIES, SLOT_IDS, type ChassisId, type MeshData, type Rarity, type SlotId } from '../model/contract.ts';
import { WEAPON_SPECS } from '../model/weapons.ts';
import type { Lod } from '../generators/sketch.ts';

const SLOT_LABELS: Record<SlotId, string> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoDireito: 'Braço direito',
  bracoEsquerdo: 'Braço esquerdo',
  pernaDireita: 'Perna direita',
  pernaEsquerda: 'Perna esquerda',
  acessorio: 'Acessório',
};

const RARITY_LABELS: Record<Rarity, string> = {
  comum: 'Comum',
  avancada: 'Avançada',
  rara: 'Rara',
  epica: 'Épica',
  lendaria: 'Lendária',
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado.`);
  return node as T;
}

// ---------- Estado ----------
let recipe: RobotRecipe = rollRobot('48213');
let robot: Robot = buildRobot(recipe);
let accent: string = DEFAULT_PALETTE.acento;
let lod: Lod = 0;

// ---------- Cena ----------
const container = el<HTMLElement>('cena');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#1e2126');
const frustum = 1.4;
const camera = new THREE.OrthographicCamera(-frustum, frustum, frustum, -frustum, 0.01, 50);
// Câmera isométrica: frente-direita, de cima (mesma da miniatura).
camera.position.set(4, 3.9, 4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.update();

scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f48', 1.4));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.position.set(2, 5, 3);
scene.add(sun);
const grid = new THREE.GridHelper(4, 4, '#4a505a', '#33373e');
scene.add(grid);

const robotGroup = new THREE.Group();
scene.add(robotGroup);

const toonRamp = (() => {
  const data = new Uint8Array([90, 170, 255]);
  const texture = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
})();

function palette(): Palette {
  return { ...DEFAULT_PALETTE, acento: accent };
}

function material(region: (typeof MATERIAL_REGIONS)[number]): THREE.Material {
  const color = new THREE.Color(palette()[region]);
  if (region === 'emissivo') return new THREE.MeshBasicMaterial({ color });
  return new THREE.MeshToonMaterial({ color, gradientMap: toonRamp });
}

function toGeometry(mesh: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  return geometry;
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const mat = child.material as THREE.Material | THREE.Material[];
      for (const m of Array.isArray(mat) ? mat : [mat]) m.dispose();
    }
  });
  group.clear();
}

function drawRobot(): void {
  disposeGroup(robotGroup);
  const addMesh = (mesh: MeshData, region: (typeof MATERIAL_REGIONS)[number], parent: THREE.Object3D): void => {
    parent.add(new THREE.Mesh(toGeometry(mesh), material(region)));
  };
  const frameGroup = new THREE.Group();
  addMesh(robot.frame, 'junta', frameGroup);
  robotGroup.add(frameGroup);

  const showPoints = el<HTMLInputElement>('pontos').checked;
  const showEnvelopes = el<HTMLInputElement>('envelopes').checked;
  for (const placed of robot.parts) {
    const group = new THREE.Group();
    group.position.set(...placed.socket);
    group.name = `encaixe:${placed.slot}`;
    for (const region of MATERIAL_REGIONS) {
      const mesh = placed.part.regions[region];
      if (mesh) addMesh(mesh, region, group);
    }
    if (showPoints) {
      for (const point of placed.part.points) {
        const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.012), new THREE.MeshBasicMaterial({ color: '#ff4fd8' }));
        marker.position.set(...point.position);
        group.add(marker);
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(...point.direction), new THREE.Vector3(...point.position), 0.06, '#ff4fd8', 0.02, 0.012);
        group.add(arrow);
      }
    }
    if (showEnvelopes) {
      const env = slotEnvelope(placed.slot, robot.chassis);
      const size = new THREE.Vector3(env.max[0] - env.min[0], env.max[1] - env.min[1], env.max[2] - env.min[2]);
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), new THREE.LineBasicMaterial({ color: '#2fd6ff' }));
      box.position.set((env.min[0] + env.max[0]) / 2, (env.min[1] + env.max[1]) / 2, (env.min[2] + env.max[2]) / 2);
      group.add(box);
    }
    robotGroup.add(group);
  }
}

// ---------- Painel ----------
function fillSelect(select: HTMLSelectElement, options: readonly { value: string; label: string }[], value: string): void {
  select.replaceChildren(...options.map((o) => new Option(o.label, o.value, false, o.value === value)));
}

function partLabel(id: string): string {
  const model = findModel(id);
  if (!model) return id;
  const weapon = model.categoria === 'nenhuma' ? '' : ` · ${WEAPON_SPECS[model.categoria].label}`;
  return `${model.nome}${weapon} (${model.id})`;
}

function renderPartControls(): void {
  const host = el<HTMLDivElement>('pecas');
  host.replaceChildren();
  for (const slot of SLOT_IDS) {
    const label = document.createElement('label');
    label.textContent = SLOT_LABELS[slot];
    const select = document.createElement('select');
    fillSelect(select, modelsFor(slot).map((m) => ({ value: m.id, label: partLabel(m.id) })), recipe.pecas[slot].modelo);
    select.addEventListener('change', () => {
      const model = findModel(select.value);
      if (!model) return;
      const current = recipe.pecas[slot];
      recipe = { ...recipe, pecas: { ...recipe.pecas, [slot]: recipeFromModel(model, current.seed, current.raridade) } };
      rebuild();
    });
    label.appendChild(select);
    const info = document.createElement('span');
    info.className = 'slot';
    const model = findModel(recipe.pecas[slot].modelo);
    if (model && model.categoria !== 'nenhuma') {
      const spec = WEAPON_SPECS[model.categoria];
      info.textContent = `Alcance ${spec.range[0]}–${spec.range[1]} · ${RARITY_LABELS[recipe.pecas[slot].raridade]} · ${spec.gridRule}`;
    } else {
      info.textContent = RARITY_LABELS[recipe.pecas[slot].raridade];
    }
    label.appendChild(info);
    host.appendChild(label);
  }
}

function renderSummary(): void {
  const lines = [
    `<strong>${recipe.nome}</strong> · ${robot.chassis.label}`,
    `${robot.triangleCount} triângulos · hash ${robot.hash}`,
  ];
  el<HTMLDivElement>('resumo').innerHTML = lines.join('<br />');
  const list = el<HTMLUListElement>('diagnosticos');
  list.replaceChildren(
    ...robot.diagnostics.map((d) => {
      const li = document.createElement('li');
      li.className = d.severity;
      li.textContent = `${d.message} ${d.hint}`;
      return li;
    }),
  );
}

function rebuild(): void {
  robot = buildRobot(recipe, { lod });
  el<HTMLSelectElement>('chassi').value = recipe.chassi;
  renderPartControls();
  renderSummary();
  drawRobot();
}

function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

fillSelect(el('chassi'), CHASSIS_IDS.map((id) => ({ value: id, label: CHASSIS[id].label })), recipe.chassi);
fillSelect(el('raridade'), [{ value: '', label: 'Manter a de cada peça' }, ...RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] }))], '');
fillSelect(
  el('arquetipo'),
  Object.entries(ARCHETYPE_ACCENTS).map(([key, hex]) => ({ value: hex, label: key.replace('_', '-') })),
  accent,
);

el<HTMLButtonElement>('sortear').addEventListener('click', () => {
  recipe = rollRobot(el<HTMLInputElement>('seed').value.trim() || '0', recipe.chassi);
  rebuild();
});
el<HTMLButtonElement>('proxima').addEventListener('click', () => {
  const input = el<HTMLInputElement>('seed');
  input.value = generateNextDeterministicSeed(input.value, 1);
  recipe = rollRobot(input.value, recipe.chassi);
  rebuild();
});
el<HTMLSelectElement>('chassi').addEventListener('change', (event) => {
  recipe = { ...recipe, chassi: (event.target as HTMLSelectElement).value as ChassisId };
  rebuild();
});
el<HTMLSelectElement>('raridade').addEventListener('change', (event) => {
  const value = (event.target as HTMLSelectElement).value as Rarity | '';
  if (!value) return;
  const pecas = { ...recipe.pecas };
  for (const slot of SLOT_IDS) pecas[slot] = { ...pecas[slot], raridade: value };
  recipe = { ...recipe, pecas };
  rebuild();
});
el<HTMLSelectElement>('arquetipo').addEventListener('change', (event) => {
  accent = (event.target as HTMLSelectElement).value;
  drawRobot();
});
el<HTMLSelectElement>('lod').addEventListener('change', (event) => {
  lod = Number((event.target as HTMLSelectElement).value) as Lod;
  rebuild();
});
el<HTMLInputElement>('pontos').addEventListener('change', drawRobot);
el<HTMLInputElement>('envelopes').addEventListener('change', drawRobot);
el<HTMLButtonElement>('glb').addEventListener('click', () => {
  download(`${recipe.nome.replace(/\s+/g, '-').toLowerCase()}.glb`, exportRobotGlb(robot, palette()) as Uint8Array<ArrayBuffer>, 'model/gltf-binary');
});
el<HTMLButtonElement>('receita').addEventListener('click', () => {
  download('receita.json', JSON.stringify(recipe, null, 2), 'application/json');
});

function resize(): void {
  const width = container.clientWidth;
  const height = container.clientHeight;
  renderer.setSize(width, height);
  const aspect = width / Math.max(1, height);
  camera.left = -frustum * aspect;
  camera.right = frustum * aspect;
  camera.top = frustum;
  camera.bottom = -frustum;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
rebuild();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
