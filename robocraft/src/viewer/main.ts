// RoboCraft Studio v3: conecta estado headless, cena 3D, física de autocolisão,
// barra superior estilo VehicleCraft Studio, busca global (Ctrl+K), bússola N/E/S/W e painel visual.

import {
  bakeProceduralAtlas,
  DECAL_IDS,
  encodeProceduralAtlasPng,
  PAINT_PATTERNS,
  type DecalId,
  type PaintPattern,
} from '../core/materials/atlas.ts';
import { exportPartGlb, exportRobotGlb } from '../export/glb.ts';
import { robotThumbnailRgba } from '../export/thumbnail.ts';
import { generatePart } from '../generators/part.ts';
import { buildRobot, ROBOT_TRIANGLE_BUDGET, type Robot } from '../generators/robot.ts';
import type { Lod } from '../generators/sketch.ts';
import type { SignatureArmSide } from '../model/appearance.ts';
import { modelsFor } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import { SLOT_IDS, type MaterialRegion, type SlotId, type Vec3, type VisualFamily } from '../model/contract.ts';
import { rollCombatDrop, type CombatDropResult } from '../model/drop.ts';
import {
  ARCHETYPE_PRESETS,
  ARM_MODES,
  ARM_MODE_LABELS,
  BACK_POD_LABELS,
  BACK_POD_TYPES,
  BODY_PLANS,
  BODY_PLAN_LABELS,
  LEG_LOCOMOTIONS,
  LEG_LOCOMOTION_LABELS,
  TAIL_TYPES,
  TAIL_TYPE_LABELS,
  WING_TYPES,
  WING_TYPE_LABELS,
  type RobotCustomizationInput,
} from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import type { PbrLayerOverride, PbrMapChannel, PbrRegionScope } from '../model/pbr-material.ts';
import type { VfxChannelConfig, VfxChannelId } from '../model/vfx.ts';
import { VULNERABILITY_LABELS } from '../model/weight-system.ts';
import { listFavorites, saveFavorite } from '../studio/favorites.ts';
import { parseRecipe, serializeRecipe } from '../studio/recipe-io.ts';
import { createRandomInitialRecipe, createStudio, generateRandomEntropySeed } from '../studio/studio.ts';
import { createSoundEngine } from './audio.ts';
import type { DismantlePartId } from './dismantle.ts';
import { icon } from './icons.ts';
import { createPanel, SLOT_LABELS, type TabId } from './panel.ts';
import { RENDER_STYLES, renderStyleMeta, type RenderStyle } from './pbr.ts';
import {
  ANIMATION_OPTIONS,
  createViewport,
  type AnimationEngine,
  type AnimationId,
  type AnimationOption,
  type FocusTarget,
  type Theme,
  type ViewName,
} from './viewport.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado.`);
  return node as T;
}

// ---------- Avisos rápidos (toast) ----------
let toastTimer = 0;
function toast(message: string): void {
  const box = el('toast');
  box.textContent = message;
  box.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    box.hidden = true;
  }, 2600);
}

// ---------- Estado ----------
const urlSeedParam = new URLSearchParams(window.location.search).get('seed')?.trim();
const initialSeed = urlSeedParam && urlSeedParam.length > 0 ? urlSeedParam : generateRandomEntropySeed('rc');
const studio = createStudio(
  initialSeed,
  urlSeedParam && urlSeedParam.length > 0 ? undefined : createRandomInitialRecipe(initialSeed),
);
const sound = createSoundEngine();
let lod: Lod = 0;
let zenMode = false;

// ---------- Tema (Light Mode como padrão) ----------
const THEME_KEY = 'robocraft.tema';
const savedTheme = localStorage.getItem(THEME_KEY);
let theme: Theme = savedTheme === 'escuro' ? 'escuro' : 'claro';

// ---------- Cena 3D ----------
const viewportEl = el('viewport');
const viewport = createViewport(viewportEl, sound);
if (!viewport) {
  viewportEl.innerHTML = `<div style="display:grid;place-items:center;height:100%;padding:24px;text-align:center"><img id="fallback-img" alt="Miniatura do robô" width="320" height="320" /><p>WebGL indisponível neste navegador. A miniatura 2D acompanha todas as edições.</p></div>`;
}

function rgbaToCanvas(rgba: Uint8ClampedArray, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
  return canvas;
}

function drawFallback(): void {
  const img = document.getElementById('fallback-img') as HTMLImageElement | null;
  if (img) img.src = rgbaToCanvas(robotThumbnailRgba(studio.robot(), { size: 320 }), 320).toDataURL('image/png');
}

function currentRobot(): Robot {
  return lod === 0 ? studio.robot() : buildRobot(studio.state().recipe, { lod });
}

// ---------- Ícones iniciais da barra superior e viewport ----------
const brandMark = document.querySelector<HTMLElement>('.brand-mark');
if (brandMark) brandMark.innerHTML = icon('robot', 18);

el('search-icon').innerHTML = icon('search', 14);
el('btn-search-mobile').innerHTML = icon('search', 16);
for (const span of document.querySelectorAll<HTMLElement>('[data-ico]')) {
  const name = span.dataset['ico'] as Parameters<typeof icon>[0] | undefined;
  if (name) span.innerHTML = icon(name, 14);
}
el('btn-help').innerHTML = icon('help', 16);
el('btn-undo').innerHTML = icon('undo', 16);
el('btn-redo').innerHTML = icon('redo', 16);
el('btn-history').innerHTML = icon('history', 16);
el('btn-rig-top').innerHTML = icon('bone', 16);
el('help-close').innerHTML = icon('close', 16);
el('info-close').innerHTML = icon('close', 16);

const ACT_ICONS: Record<string, Parameters<typeof icon>[0]> = {
  zoomOut: 'zoomOut',
  zoomIn: 'zoomIn',
  frame: 'frame',
  spin: 'rotate',
  outline: 'outline',
  points: 'points',
  boxes: 'box',
};
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
  const act = btn.dataset['act'] ?? '';
  const ico = ACT_ICONS[act];
  if (ico) btn.innerHTML = icon(ico, 16);
}

// ---------- Métricas no cabeçalho ----------
function renderMetrics(robot: Robot): void {
  el('stat-tris').textContent = robot.triangleCount.toLocaleString('pt-BR');
  el('stat-parts').textContent = String(robot.parts.length);
  el('stat-plan').textContent = robot.stats.peso.locomocaoSpec.nome;
  const s = robot.stats;
  const det = s.peso.detalhamento;
  const loadEl = el('stat-load');
  loadEl.textContent = `${Math.round(det.totalKg)}/${det.capacidadeCargaKg} kg`;
  loadEl.style.color = s.sobrecarga ? 'var(--danger)' : '';
  const energyEl = document.getElementById('stat-energy');
  if (energyEl) {
    const e = robot.energy;
    energyEl.textContent = `${e.reservaPct}% · ${e.consumoTotalW}W`;
    energyEl.style.color = e.sobrecarga ? 'var(--danger)' : e.reservaPct < 25 ? 'var(--warning, #d97706)' : '';
  }
  const statsWrap = document.querySelector<HTMLElement>('.topbar-stats');
  if (statsWrap) {
    const e = robot.energy;
    statsWrap.title = `Classe: ${s.peso.classePesoSpec.nome} · Locomoção: ${s.peso.locomocaoSpec.nome} · Triângulos: ${robot.triangleCount}/${ROBOT_TRIANGLE_BUDGET} · Bateria: ${e.capacidadeWh}Wh (${e.consumoTotalW}/${e.potenciaMaxW}W · ${e.autonomiaMinutos} min) — clique para abrir o HUD técnico`;
  }
}

const historyButton = el('btn-history');
const historyMenu = el('history-menu');

function setHistoryMenu(openMenu: boolean): void {
  historyMenu.hidden = !openMenu;
  historyButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) renderHistoryMenu();
}

function renderHistoryMenu(): void {
  const entries = studio.history();
  const currentIdx = studio.historyIndex();
  const head = document.createElement('div');
  head.className = 'history-head';
  head.innerHTML = `<span>Histórico</span><span class="mono">${currentIdx + 1}/${entries.length}</span>`;
  const items = [...entries].reverse().map((entry) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(entry.current));
    btn.className = `menu-item${entry.current ? ' on' : ''}${entry.index > currentIdx ? ' future' : ''}`;
    btn.innerHTML = `
      <span class="history-step-num">#${entry.index}</span>
      <span class="menu-text"><strong>${entry.label}</strong></span>
      ${entry.current ? icon('check', 14) : ''}`;
    btn.addEventListener('click', () => {
      sound.playUiClick();
      studio.jumpToHistory(entry.index);
      setHistoryMenu(false);
    });
    return btn;
  });
  historyMenu.replaceChildren(head, ...items);
}

function renderHistory(): void {
  const undoBtn = el<HTMLButtonElement>('btn-undo');
  const redoBtn = el<HTMLButtonElement>('btn-redo');
  undoBtn.disabled = !studio.canUndo();
  redoBtn.disabled = !studio.canRedo();
  const uLbl = studio.undoLabel();
  const rLbl = studio.redoLabel();
  undoBtn.title = uLbl ? `Desfazer: ${uLbl} (Ctrl+Z)` : 'Desfazer (Ctrl+Z)';
  redoBtn.title = rLbl ? `Refazer: ${rLbl} (Ctrl+Y)` : 'Refazer (Ctrl+Y)';
  historyButton.title = `Histórico de alterações (${studio.historyIndex() + 1}/${studio.history().length})`;
  if (!historyMenu.hidden) renderHistoryMenu();
}

historyButton.addEventListener('click', () => setHistoryMenu(historyMenu.hidden !== false));
historyMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setHistoryMenu(false);
    historyButton.focus();
  }
});

function applyTheme(): void {
  document.documentElement.dataset['theme'] = theme;
  const label = theme === 'escuro' ? 'Usar tema claro' : 'Usar tema escuro';
  const btn = el('btn-theme');
  btn.innerHTML = icon(theme === 'escuro' ? 'sun' : 'moon', 16);
  btn.setAttribute('aria-label', label);
  btn.title = label;
  viewport?.setTheme(theme);
}

function renderAudioButton(): void {
  const muted = sound.isMuted();
  const btn = el('btn-sound');
  const label = muted ? 'Ativar som procedural (M)' : 'Silenciar som procedural (M)';
  btn.innerHTML = icon(muted ? 'volumeOff' : 'volumeOn', 16);
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', String(!muted));
  btn.title = label;
}

function renderZenButton(): void {
  const btn = el('btn-zen');
  btn.innerHTML = `${icon(zenMode ? 'eye' : 'eyeOff', 15)}<span class="vbtn-lbl">${zenMode ? 'Mostrar UI' : 'Ocultar UI'}</span>`;
  btn.setAttribute('aria-pressed', String(zenMode));
  el('app').classList.toggle('zen', zenMode);
  window.dispatchEvent(new Event('resize'));
}

function renderRigButton(): void {
  const on = viewport?.showSkeleton() ?? false;
  const btn = el('btn-rig-top');
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
}

// ---------- Seletor de Shader ----------
const shaderButton = el('btn-shader');
const shaderMenu = el('shader-menu');

function setShaderMenu(openMenu: boolean): void {
  shaderMenu.hidden = !openMenu;
  shaderButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) shaderMenu.querySelector<HTMLButtonElement>('button.on, button')?.focus();
}

function renderShaderPicker(): void {
  const active = viewport?.options().estilo ?? 'pbr';
  const meta = renderStyleMeta(active);
  shaderButton.innerHTML = `${icon('sparkle', 14)}<span class="vbtn-lbl">${meta.label}</span>${icon('chevron', 13)}`;
  shaderButton.title = `Shader: ${meta.label} (S)`;
  shaderButton.setAttribute('aria-label', `Shader atual: ${meta.label}`);

  const items = RENDER_STYLES.map((style) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(style.id === active));
    btn.dataset['shader'] = style.id;
    btn.className = `menu-item${style.id === active ? ' on' : ''}`;
    btn.innerHTML = `
      <span class="menu-text">
        <strong>${style.label}</strong>
        <small>${style.description}</small>
      </span>
      ${style.id === active ? icon('check', 15) : ''}`;
    btn.addEventListener('click', () => {
      setShader(style.id);
      setShaderMenu(false);
    });
    return btn;
  });
  shaderMenu.replaceChildren(...items);
}

function setShader(style: RenderStyle, announce = false): void {
  if (!viewport) return;
  sound.playUiClick();
  viewport.setOptions({ estilo: style });
  renderShaderPicker();
  renderBottomLeftBar();
  if (announce) toast(`Shader: ${renderStyleMeta(style).label}`);
}

function cycleShader(): void {
  const active = viewport?.options().estilo ?? 'pbr';
  const index = RENDER_STYLES.findIndex((s) => s.id === active);
  const next = RENDER_STYLES[(index + 1) % RENDER_STYLES.length] ?? RENDER_STYLES[0]!;
  setShader(next.id, true);
}

shaderButton.addEventListener('click', () => setShaderMenu(shaderMenu.hidden !== false));
shaderMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setShaderMenu(false);
    shaderButton.focus();
  }
});

// ---------- Barra inferior esquerda (Câmera + Inspeção 3D + LOD + Menu Móvel) ----------
const inspectButton = el('btn-inspect-menu');
const inspectMenu = el('inspect-menu');

function setInspectMenu(openMenu: boolean): void {
  inspectMenu.hidden = !openMenu;
  inspectButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) {
    renderInspectMenu();
    inspectMenu.querySelector<HTMLButtonElement>('button')?.focus();
  }
}

function renderInspectMenu(): void {
  const opts = viewport?.options();
  const items: { label: string; active: boolean; ico: Parameters<typeof icon>[0]; onClick: () => void }[] = [
    {
      label: 'Girar automaticamente (G)',
      active: viewport?.turntable() ?? false,
      ico: 'rotate',
      onClick: () => {
        if (!viewport) return;
        viewport.setTurntable(!viewport.turntable());
        panel.render();
      },
    },
    {
      label: 'Esqueleto / Rig (B)',
      active: viewport?.showSkeleton() ?? false,
      ico: 'bone',
      onClick: () => {
        if (!viewport) return;
        const next = !viewport.showSkeleton();
        viewport.setShowSkeleton(next);
        renderRigButton();
        panel.render();
      },
    },
    {
      label: 'Contorno cartoon (O)',
      active: opts?.contorno ?? false,
      ico: 'outline',
      onClick: () => viewport?.setOptions({ contorno: !viewport.options().contorno }),
    },
    {
      label: 'Pontos de encaixe',
      active: opts?.pontos ?? false,
      ico: 'points',
      onClick: () => viewport?.setOptions({ pontos: !viewport.options().pontos }),
    },
    {
      label: 'Envelopes de encaixe',
      active: opts?.envelopes ?? false,
      ico: 'box',
      onClick: () => viewport?.setOptions({ envelopes: !viewport.options().envelopes }),
    },
  ];

  const menuNodes: HTMLElement[] = items.map((entry) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemcheckbox');
    btn.setAttribute('aria-checked', String(entry.active));
    btn.className = `menu-item${entry.active ? ' on' : ''}`;
    btn.innerHTML = `${icon(entry.ico, 15)}<span class="menu-text"><strong>${entry.label}</strong></span>${entry.active ? icon('check', 14) : ''}`;
    btn.addEventListener('click', () => {
      sound.playUiClick();
      entry.onClick();
      renderBottomLeftBar();
      renderInspectMenu();
    });
    return btn;
  });

  const sep = document.createElement('div');
  sep.className = 'menu-sep';

  const lodRow = document.createElement('div');
  lodRow.className = 'inspect-lod-bar';
  lodRow.setAttribute('role', 'group');
  lodRow.setAttribute('aria-label', 'Nível de detalhe (LOD)');
  for (const n of [0, 1, 2] as const) {
    const lb = document.createElement('button');
    lb.type = 'button';
    lb.className = `action-engine-btn${lod === n ? ' on' : ''}`;
    lb.textContent = `LOD${n}`;
    lb.setAttribute('aria-pressed', String(lod === n));
    lb.addEventListener('click', (ev) => {
      ev.stopPropagation();
      sound.playUiClick();
      lod = n;
      refresh();
      renderInspectMenu();
    });
    lodRow.append(lb);
  }

  inspectMenu.replaceChildren(...menuNodes, sep, lodRow);
}

inspectButton.addEventListener('click', () => setInspectMenu(inspectMenu.hidden !== false));
inspectMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setInspectMenu(false);
    inspectButton.focus();
  }
});

function renderBottomLeftBar(): void {
  const opts = viewport?.options();
  const stateMap: Record<string, boolean> = {
    spin: viewport?.turntable() ?? false,
    outline: opts?.contorno ?? false,
    points: opts?.pontos ?? false,
    boxes: opts?.envelopes ?? false,
  };
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
    const act = btn.dataset['act'] ?? '';
    if (act in stateMap) {
      const on = Boolean(stateMap[act]);
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('on', on);
    }
  }

  const activeOverlays =
    Number(viewport?.turntable() ?? false) +
    Number(viewport?.showSkeleton() ?? false) +
    Number(opts?.contorno ?? false) +
    Number(opts?.pontos ?? false) +
    Number(opts?.envelopes ?? false);
  inspectButton.innerHTML = `${icon('layers', 14)}<span>Exibir${activeOverlays > 0 ? ` (${activeOverlays})` : ''}</span>${icon('chevron', 13)}`;
  if (!inspectMenu.hidden) renderInspectMenu();

  const lodGroup = el('lod-group');
  const lodButtons = ([0, 1, 2] as const).map((n) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lod-btn${lod === n ? ' on' : ''}`;
    btn.textContent = `LOD${n}`;
    btn.title = `Detalhe ${n} (${n === 0 ? 'máximo' : n === 1 ? 'médio' : 'leve'})`;
    btn.setAttribute('aria-pressed', String(lod === n));
    btn.addEventListener('click', () => {
      sound.playUiClick();
      lod = n;
      refresh();
    });
    return btn;
  });
  lodGroup.replaceChildren(...lodButtons);
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
  btn.addEventListener('click', () => {
    if (!viewport) return;
    const act = btn.dataset['act'];
    sound.playUiClick();
    if (act === 'zoomIn') viewport.zoom(1.22);
    else if (act === 'zoomOut') viewport.zoom(1 / 1.22);
    else if (act === 'frame') viewport.reframe();
    else if (act === 'spin') {
      viewport.setTurntable(!viewport.turntable());
      panel.render();
    } else if (act === 'outline') viewport.setOptions({ contorno: !viewport.options().contorno });
    else if (act === 'points') viewport.setOptions({ pontos: !viewport.options().pontos });
    else if (act === 'boxes') viewport.setOptions({ envelopes: !viewport.options().envelopes });
    renderBottomLeftBar();
  });
}

// ---------- Bússola de câmera N / E / S / W ----------
for (const btn of document.querySelectorAll<HTMLButtonElement>('#camera-compass [data-view]')) {
  btn.addEventListener('click', () => {
    const view = btn.dataset['view'] as ViewName | undefined;
    if (!view || !viewport) return;
    sound.playUiClick();
    viewport.setView(view);
  });
}

// ---------- Barra inferior direita (Ação, Aleatório, Arquivo) ----------
function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function slug(): string {
  const base = studio
    .state()
    .recipe.nome.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return base || 'robo';
}

function exportGlbNow(): void {
  sound.playUiClick();
  download(`${slug()}.glb`, exportRobotGlb(currentRobot()) as Uint8Array<ArrayBuffer>, 'model/gltf-binary');
  toast('Modelo 3D (.glb) exportado!');
}

function buildPartGlbBytes(slot: SlotId): Uint8Array | null {
  const robot = currentRobot();
  const placed = robot.parts.find((p) => p.slot === slot);
  if (!placed) return null;
  return exportPartGlb(placed.part, placed.palette, robot.appearance.acabamento);
}

function exportPartGlbNow(slot: SlotId): void {
  const bytes = buildPartGlbBytes(slot);
  if (!bytes) {
    toast('Peça não encontrada para exportação.');
    return;
  }
  sound.playUiClick();
  download(`${slug()}-${slot}.glb`, bytes as Uint8Array<ArrayBuffer>, 'model/gltf-binary');
  toast(`Peça "${SLOT_LABELS[slot]}" exportada (.glb)!`);
}

function buildDropGlbBytes(drop: CombatDropResult): Uint8Array {
  const chassis = CHASSIS[studio.state().recipe.chassi];
  const { part } = generatePart(drop.droppedPart, chassis, { lod });
  if (!part) throw new Error('Falha ao gerar a peça do drop para exportação GLB.');
  const palette = MOTIFS[drop.droppedPart.familia].paleta;
  return exportPartGlb(part, palette, studio.robot().appearance.acabamento);
}

function exportDropGlbNow(drop: CombatDropResult): void {
  sound.playUiClick();
  const bytes = buildDropGlbBytes(drop);
  const modelSlug = drop.droppedPart.modelo.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  download(`${slug()}-drop-${modelSlug}.glb`, bytes as Uint8Array<ArrayBuffer>, 'model/gltf-binary');
  toast(`Drop "${drop.droppedPart.modelo}" exportado (.glb)!`);
}

el('btn-random').innerHTML = `${icon('shuffle', 15)}<span>Aleatório</span>`;
el('btn-file').innerHTML = `${icon('folder', 15)}<span>Arquivo</span>${icon('chevron', 13)}`;
el('file-menu').innerHTML = `
  <button type="button" class="menu-item" role="menuitem" data-file-act="glb">${icon('download', 15)} <span>Exportar modelo 3D (.glb)</span></button>
  <button type="button" class="menu-item" role="menuitem" data-file-act="png">${icon('image', 15)} <span>Baixar imagem (.png)</span></button>
  <button type="button" class="menu-item" role="menuitem" data-file-act="atlas">${icon('palette', 15)} <span>Baixar atlas PBR (.png)</span></button>
  <button type="button" class="menu-item" role="menuitem" data-file-act="json">${icon('download', 15)} <span>Salvar receita (.json)</span></button>
  <button type="button" class="menu-item" role="menuitem" data-file-act="open">${icon('upload', 15)} <span>Abrir receita (.json)…</span></button>
  <div class="menu-sep"></div>
  <button type="button" class="menu-item" role="menuitem" data-file-act="info">${icon('layers', 15)} <span>Ficha técnica do robô</span></button>
`;

const fileMenu = el('file-menu');
const fileButton = el('btn-file');
const actionMenu = el('action-menu');
const actionButton = el('btn-action');

function setFileMenu(openMenu: boolean): void {
  fileMenu.hidden = !openMenu;
  fileButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) fileMenu.querySelector<HTMLButtonElement>('button')?.focus();
}

function setActionMenu(openMenu: boolean): void {
  actionMenu.hidden = !openMenu;
  actionButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) actionMenu.querySelector<HTMLButtonElement>('button.on, button')?.focus();
}

function currentAvailableAnimations(): readonly AnimationOption[] {
  return viewport?.availableAnimations() ?? ANIMATION_OPTIONS;
}

function renderActionPicker(): void {
  const options = currentAvailableAnimations();
  const active: AnimationId = viewport?.animation() ?? 'parado';
  const engine: AnimationEngine = viewport?.animEngine() ?? 'fk';
  const meta = options.find((a) => a.id === active) ?? options[0] ?? ANIMATION_OPTIONS[0]!;
  const label = active === 'parado' ? (engine === 'ik' ? 'Ação · IK' : 'Ação') : `${engine === 'ik' ? 'IK · ' : ''}${meta.shortLabel}`;
  actionButton.innerHTML = `${icon('play', 14)}<span>${label}</span>${icon('chevron', 13)}`;

  const engineRow = document.createElement('div');
  engineRow.className = 'action-engine-bar';
  engineRow.setAttribute('role', 'radiogroup');
  engineRow.setAttribute('aria-label', 'Motor de animação');
  for (const mode of [
    { id: 'fk' as const, label: 'Legado (FK)' },
    { id: 'ik' as const, label: 'Inversa (IK)' },
  ]) {
    const eb = document.createElement('button');
    eb.type = 'button';
    eb.setAttribute('role', 'radio');
    eb.setAttribute('aria-checked', String(engine === mode.id));
    eb.dataset['menuEngine'] = mode.id;
    eb.className = `action-engine-btn${engine === mode.id ? ' on' : ''}`;
    eb.textContent = mode.label;
    eb.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setAnimEngineMode(mode.id, true);
    });
    engineRow.append(eb);
  }

  const sep = document.createElement('div');
  sep.className = 'menu-sep';

  const items = options.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(opt.id === active));
    btn.dataset['anim'] = opt.id;
    btn.className = `menu-item${opt.id === active ? ' on' : ''}`;
    btn.innerHTML = `
      <span class="menu-text">
        <strong>${opt.label}</strong>
        <small>${opt.description}</small>
      </span>
      ${opt.id === active ? icon('check', 15) : ''}`;
    btn.addEventListener('click', () => {
      setAnimationMode(opt.id, true);
      setActionMenu(false);
    });
    return btn;
  });
  actionMenu.replaceChildren(engineRow, sep, ...items);
}

function setAnimEngineMode(engine: AnimationEngine, announce = false): void {
  sound.playUiClick();
  viewport?.setAnimEngine(engine);
  renderActionPicker();
  panel.render();
  if (announce) {
    toast(engine === 'ik' ? 'Motor de animação: Cinemática Inversa (IK)' : 'Motor de animação: Legado (FK)');
  }
}

function setAnimationMode(id: AnimationId, announce = false): void {
  sound.playUiClick();
  viewport?.setAnimation(id);
  const actual = viewport?.animation() ?? id;
  renderActionPicker();
  panel.render();
  if (announce) {
    const meta = currentAvailableAnimations().find((a) => a.id === actual);
    if (meta) toast(`Animação: ${meta.label}`);
  }
}

function cycleAnimation(): void {
  const options = currentAvailableAnimations();
  const active = viewport?.animation() ?? 'parado';
  const idx = options.findIndex((a) => a.id === active);
  const next = options[(idx + 1) % options.length] ?? options[0]!;
  setAnimationMode(next.id, true);
}

actionButton.addEventListener('click', () => setActionMenu(actionMenu.hidden !== false));
fileButton.addEventListener('click', () => setFileMenu(fileMenu.hidden !== false));

for (const item of fileMenu.querySelectorAll<HTMLButtonElement>('[data-file-act]')) {
  item.addEventListener('click', () => {
    setFileMenu(false);
    const act = item.dataset['fileAct'];
    if (act === 'glb') {
      exportGlbNow();
    } else if (act === 'png') {
      if (viewport) {
        void viewport.capturePng().then((blob) => {
          if (blob) {
            download(`${slug()}.png`, blob, 'image/png');
            toast('Imagem PNG 3D baixada.');
          } else {
            rgbaToCanvas(robotThumbnailRgba(currentRobot(), { size: 512, style: 'pbr' }), 512).toBlob((b) => {
              if (b) download(`${slug()}.png`, b, 'image/png');
            });
            toast('Imagem PNG baixada.');
          }
        });
      } else {
        rgbaToCanvas(robotThumbnailRgba(currentRobot(), { size: 512, style: 'pbr' }), 512).toBlob((blob) => {
          if (blob) download(`${slug()}.png`, blob, 'image/png');
        });
        toast('Imagem PNG baixada.');
      }
    } else if (act === 'atlas') {
      const r = currentRobot();
      const torso = r.parts.find((p) => p.slot === 'tronco');
      const pal = torso?.palette ?? r.framePalette;
      const atlas = bakeProceduralAtlas({
        primaryHex: pal.placa,
        accentHex: pal.acento,
        jointHex: pal.junta,
        pattern: r.appearance.padraoPintura,
        decal: r.appearance.decalque,
        chestNumber: r.appearance.numeroPeito,
        tileSize: 128,
      });
      const bytes = encodeProceduralAtlasPng(atlas);
      download(`${slug()}-atlas.png`, bytes as Uint8Array<ArrayBuffer>, 'image/png');
      toast('Atlas PBR 2×2 (.png) baixado.');
    } else if (act === 'json') {
      download(`${slug()}.json`, serializeRecipe(studio.state().recipe), 'application/json');
      toast('Receita JSON salva.');
    } else if (act === 'open') {
      el<HTMLInputElement>('file-input').click();
    } else if (act === 'info') {
      openInfoModal();
    }
  });
}

el<HTMLInputElement>('file-input').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = await file.text();
  const parsed = parseRecipe(text);
  if (!parsed.recipe) {
    toast(parsed.errors[0] ?? 'Não foi possível abrir essa receita.');
    return;
  }
  studio.dispatch({ type: 'receita.carregar', json: text });
  toast(parsed.warnings[0] ?? `Receita "${parsed.recipe.nome}" aberta.`);
});

// ---------- Busca Global (Ctrl+K) ----------
interface SearchEntry {
  readonly title: string;
  readonly sub: string;
  readonly category: string;
  readonly keywords: string;
  readonly run: () => void;
}

function buildSearchIndex(): SearchEntry[] {
  const list: SearchEntry[] = [];

  for (const preset of ARCHETYPE_PRESETS) {
    list.push({
      title: preset.nome,
      sub: preset.subtitulo,
      category: 'Modelo',
      keywords: `${preset.nome} ${preset.subtitulo} ${preset.id}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.preset', id: preset.id });
        panel.setTab('modelos');
        toast(`Modelo: ${preset.nome}`);
      },
    });
  }
  for (const fam of Object.keys(MOTIFS) as VisualFamily[]) {
    const m = MOTIFS[fam];
    list.push({
      title: m.nome,
      sub: m.inspiracao,
      category: 'Clássico',
      keywords: `${m.nome} ${m.inspiracao} ${fam}`,
      run: () => {
        studio.dispatch({ type: 'robo.familia', familia: fam });
        panel.setTab('modelos');
        toast(`Família: ${m.nome}`);
      },
    });
  }
  for (const plan of BODY_PLANS) {
    list.push({
      title: `Plano: ${BODY_PLAN_LABELS[plan]}`,
      sub: 'Alterar plano corporal do tronco',
      category: 'Corpo',
      keywords: `plano corpo ${BODY_PLAN_LABELS[plan]} ${plan}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { tronco: { plano: plan } } });
        viewport?.focusPart('tronco');
        panel.setTab('corpo', 'corpo-plano');
      },
    });
  }
  for (const loco of LEG_LOCOMOTIONS) {
    list.push({
      title: `Locomoção: ${LEG_LOCOMOTION_LABELS[loco]}`,
      sub: 'Trocar sistema de pernas/locomoção',
      category: 'Pernas',
      keywords: `locomocao pernas ${LEG_LOCOMOTION_LABELS[loco]} ${loco}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { pernas: { locomocao: loco } } });
        viewport?.focusPart('pernas');
        panel.setTab('corpo', 'corpo-locomocao');
      },
    });
  }
  for (const tail of TAIL_TYPES) {
    if (tail === 'nenhuma') continue;
    list.push({
      title: `Cauda: ${TAIL_TYPE_LABELS[tail]}`,
      sub: 'Equipar cauda pélvica',
      category: 'Cauda',
      keywords: `cauda rabo ${TAIL_TYPE_LABELS[tail]} ${tail}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { cauda: { tipo: tail } } });
        viewport?.focusPart('cauda');
        panel.setTab('corpo', 'corpo-cauda');
      },
    });
  }
  for (const wing of WING_TYPES) {
    if (wing === 'nenhuma') continue;
    list.push({
      title: `Asas: ${WING_TYPE_LABELS[wing]}`,
      sub: 'Equipar asas dorsais',
      category: 'Asas',
      keywords: `asa asas voo ${WING_TYPE_LABELS[wing]} ${wing}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { asas: { tipo: wing } } });
        viewport?.focusPart('asas');
        panel.setTab('corpo', 'corpo-asas');
      },
    });
  }
  for (const pod of BACK_POD_TYPES) {
    if (pod === 'nenhum') continue;
    list.push({
      title: `Dorso: ${BACK_POD_LABELS[pod]}`,
      sub: 'Equipar acessório nas costas',
      category: 'Dorso',
      keywords: `dorso mochila capa jetpack ${BACK_POD_LABELS[pod]} ${pod}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { dorso: { tipo: pod } } });
        viewport?.focusPart('dorso');
        panel.setTab('corpo', 'corpo-dorso');
      },
    });
  }
  for (const mode of ARM_MODES) {
    if (mode === 'padrao') continue;
    list.push({
      title: `Arma: ${ARM_MODE_LABELS[mode]}`,
      sub: 'Equipar no braço direito',
      category: 'Armas',
      keywords: `arma braco combate ${ARM_MODE_LABELS[mode]} ${mode}`,
      run: () => {
        studio.dispatch({ type: 'personalizacao.definir', patch: { bracoDireito: { modo: mode } } });
        viewport?.focusPart('bracoDireito');
        panel.setTab('armas', 'armas-modo');
      },
    });
  }
  for (const model of modelsFor('cabeca')) {
    if (!model.categoria) continue;
    list.push({
      title: `Arma Cabeça: ${model.nome}`,
      sub: `${model.id} · categoria ${model.categoria}`,
      category: 'Cabeça',
      keywords: `arma cabeca ${model.nome} ${model.id} ${model.categoria} ${model.familia}`,
      run: () => {
        studio.dispatch({ type: 'peca.trocar', slot: 'cabeca', modelo: model.id });
        viewport?.focusPart('cabeca');
        panel.setTab('cabeca', 'cabeca-modelo');
        toast(`Cabeça equipada: ${model.nome}`);
      },
    });
  }
  for (const model of modelsFor('acessorio')) {
    if (!model.categoria) continue;
    list.push({
      title: `Arma Dorso: ${model.nome}`,
      sub: `${model.id} · categoria ${model.categoria}`,
      category: 'Armas',
      keywords: `arma dorso mochila costas ${model.nome} ${model.id} ${model.categoria} ${model.familia}`,
      run: () => {
        studio.dispatch({ type: 'peca.trocar', slot: 'acessorio', modelo: model.id });
        viewport?.focusPart('dorso');
        panel.setTab('armas', 'armas-secundarias');
        toast(`Mochila equipada: ${model.nome}`);
      },
    });
  }
  for (const model of modelsFor('bracoDireito')) {
    if (model.categoria === 'canhao' || model.categoria === 'cone' || model.categoria === 'defesa' || model.categoria === 'suporte') {
      list.push({
        title: `${model.nome}`,
        sub: `${model.id} · ${model.categoria} (braço direito)`,
        category: 'Armas',
        keywords: `arma braco ${model.nome} ${model.id} ${model.categoria} ${model.familia}`,
        run: () => {
          studio.dispatch({ type: 'peca.trocar', slot: 'bracoDireito', modelo: model.id });
          viewport?.focusPart('bracoDireito');
          panel.setTab('armas');
          toast(`Arma equipada: ${model.nome}`);
        },
      });
    }
  }
  const patternLabels: Record<PaintPattern, string> = {
    solido: 'Sólido',
    listras: 'Listras',
    camuflagem: 'Camuflagem',
    meio_a_meio: 'Meio a meio',
  };
  for (const pat of PAINT_PATTERNS) {
    list.push({
      title: `Pintura: ${patternLabels[pat]}`,
      sub: 'Aplicar padrão de pintura nas placas',
      category: 'Visual',
      keywords: `pintura padrao atlas ${patternLabels[pat]} ${pat}`,
      run: () => {
        studio.dispatch({ type: 'pintura.padrao', padrao: pat });
        panel.setTab('pintura', 'pintura-padrao');
      },
    });
  }
  for (const dec of DECAL_IDS) {
    if (dec === 'nenhum') continue;
    list.push({
      title: `Decalque: ${dec}`,
      sub: 'Aplicar emblema no peito do robô',
      category: 'Visual',
      keywords: `decalque emblema peito numero ${dec}`,
      run: () => {
        studio.dispatch({ type: 'emblema.definir', decalque: dec });
        viewport?.focusPart('tronco');
        panel.setTab('pintura', 'pintura-padrao');
      },
    });
  }
  for (const sh of RENDER_STYLES) {
    list.push({
      title: `Shader: ${sh.label}`,
      sub: sh.description,
      category: 'Visual',
      keywords: `shader visual retrocraft ${sh.label} ${sh.id} ${sh.description}`,
      run: () => setShader(sh.id, true),
    });
  }
  list.push(
    {
      title: 'Blindagem & Armação do chassi',
      sub: 'Leve, média, pesada e reforços de placa',
      category: 'Corpo',
      keywords: 'blindagem chassi armacao leve media pesada placa',
      run: () => panel.setTab('corpo', 'corpo-plano'),
    },
    {
      title: 'Anticolisão de membros',
      sub: 'Abrir controles de física e rig',
      category: 'Física',
      keywords: 'anticolisao colisao membros fisica rig esqueleto',
      run: () => panel.setTab('animacao', 'anim-fisica'),
    },
    {
      title: 'Peso, Carga & Desempenho',
      sub: 'Atributos RPG, carga por peça e perfil locomotor',
      category: 'Sistema',
      keywords: 'peso carga desempenho agilidade velocidade forca blindagem atributos',
      run: () => panel.setTab('sistema', 'sistema-peso'),
    },
    {
      title: 'Desmontagem (Dismantle / Esqueleto Tinpet)',
      sub: 'Remover peças individualmente ou tudo até o esqueleto 3D',
      category: 'Sistema',
      keywords: 'desmontagem dismantle esqueleto tinpet drop remover pecas',
      run: () => panel.setTab('sistema', 'sistema-desmontagem'),
    },
    {
      title: 'Dano em combate & Drop fiel',
      sub: 'Quebrar peças com faíscas e simular drop ×2',
      category: 'Sistema',
      keywords: 'dano quebrada faisca combate drop sorteio peca',
      run: () => panel.setTab('sistema', 'sistema-combate'),
    },
    {
      title: 'Favoritos salvos',
      sub: 'Salvar ou carregar robôs favoritos no navegador',
      category: 'Modelos',
      keywords: 'favoritos salvar carregar navegador biblioteca',
      run: () => panel.setTab('modelos', 'modelos-favoritos'),
    },
    {
      title: 'Material PBR & Desgaste',
      sub: 'Rugosidade, metalidade, brilho, ferrugem e mapas',
      category: 'Visual',
      keywords: 'pbr rugosidade metalidade brilho ferrugem desgaste textura mapa',
      run: () => panel.setTab('pintura', 'pintura-pbr'),
    },
    {
      title: 'Partículas & VFX (Jatos, Armas, Passos)',
      sub: 'Personalize estilo, intensidade e cor das partículas 3D',
      category: 'Visual',
      keywords: 'vfx particulas jatos armas passos plasma fogo eletrico gelo toxina dourado',
      run: () => panel.setTab('pintura', 'pintura-vfx'),
    },
    {
      title: 'Bateria & Energia (HUD Técnico)',
      sub: 'Capacidade Wh, consumo em Watts, autonomia e subsistemas',
      category: 'Sistema',
      keywords: 'bateria energia consumo watts wh autonomia hud tecnico sobrecarga temperatura',
      run: () => panel.setTab('sistema', 'sistema-energia'),
    },
  );
  return list;
}

const searchIndex = buildSearchIndex();
const searchInput = el<HTMLInputElement>('global-search');
const searchDropdown = el('search-results');
const searchMobileBtn = el<HTMLButtonElement>('btn-search-mobile');
const searchBoxEl = el('search-box');

function setMobileSearchOpen(openSearch: boolean): void {
  el('app').classList.toggle('search-open', openSearch);
  searchMobileBtn.setAttribute('aria-expanded', String(openSearch));
  if (openSearch) {
    searchInput.focus();
  } else {
    searchDropdown.hidden = true;
  }
}

searchMobileBtn.addEventListener('click', () => {
  sound.playUiClick();
  const isOpen = el('app').classList.contains('search-open');
  setMobileSearchOpen(!isOpen);
});

function normalizeStr(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function renderSearchResults(query: string): void {
  const q = normalizeStr(query.trim());
  if (!q) {
    searchDropdown.hidden = true;
    return;
  }
  const matches = searchIndex.filter((item) => normalizeStr(item.keywords).includes(q)).slice(0, 8);
  searchDropdown.hidden = false;
  if (matches.length === 0) {
    searchDropdown.innerHTML = `<div class="search-empty">Nenhum resultado para "${query.trim()}".</div>`;
    return;
  }
  const nodes = matches.map((m) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-item';
    btn.setAttribute('role', 'option');
    btn.innerHTML = `<span><strong>${m.title}</strong><small>${m.sub}</small></span><span class="search-cat">${m.category}</span>`;
    btn.addEventListener('click', () => {
      sound.playUiClick();
      m.run();
      searchInput.value = '';
      searchDropdown.hidden = true;
      setMobileSearchOpen(false);
    });
    return btn;
  });
  searchDropdown.replaceChildren(...nodes);
}

searchInput.addEventListener('input', () => renderSearchResults(searchInput.value));
searchInput.addEventListener('focus', () => {
  if (searchInput.value.trim()) renderSearchResults(searchInput.value);
});
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    searchDropdown.hidden = true;
    setMobileSearchOpen(false);
    searchInput.blur();
  } else if (event.key === 'Enter') {
    const first = searchDropdown.querySelector<HTMLButtonElement>('.search-item');
    if (first) {
      event.preventDefault();
      first.click();
    }
  }
});

function resetAllToDefault(): void {
  if (sound.isMuted()) {
    sound.toggleMuted();
    renderAudioButton();
  }
  sound.playUiClick();
  lod = 0;
  zenMode = false;
  renderZenButton();
  searchInput.value = '';
  searchDropdown.hidden = true;
  setMobileSearchOpen(false);
  helpBackdrop.hidden = true;
  infoBackdrop.hidden = true;
  setFileMenu(false);
  setShaderMenu(false);
  setActionMenu(false);
  setHistoryMenu(false);
  setInspectMenu(false);
  panel.resetUiState();
  studio.dispatch({ type: 'robo.restaurar' });
  if (viewport) {
    viewport.setOptions({
      estilo: 'pbr',
      pontos: false,
      envelopes: false,
      contorno: renderStyleMeta('pbr').defaultOutline,
    });
    viewport.setAnimation('parado');
    viewport.setAnimSpeed(1.0);
    viewport.setWind(1.0);
    viewport.setTurntable(false);
    viewport.setSelfCollision(false);
    viewport.setShowSkeleton(false);
    viewport.setDismantlePickMode(false);
    viewport.resetDismantle();
    viewport.setView('iso');
    viewport.reframe();
  }
  refresh();
  toast('Todas as configurações e o robô foram restaurados ao padrão.');
}

// ---------- Botões globais ----------
el('btn-random').addEventListener('click', () => {
  sound.playRandomize();
  studio.dispatch({ type: 'robo.gerarAleatorio', seed: generateRandomEntropySeed('rc') });
});
el('btn-reset-top').addEventListener('click', resetAllToDefault);
el('btn-export-top').addEventListener('click', exportGlbNow);
el('btn-undo').addEventListener('click', () => {
  sound.playUiClick();
  studio.undo();
});
el('btn-redo').addEventListener('click', () => {
  sound.playUiClick();
  studio.redo();
});
el('btn-zen').addEventListener('click', () => {
  sound.playUiClick();
  zenMode = !zenMode;
  renderZenButton();
});
el('btn-sound').addEventListener('click', () => {
  const muted = sound.toggleMuted();
  renderAudioButton();
  panel.render();
  toast(muted ? 'Som procedural silenciado.' : 'Som procedural ativado.');
});
el('btn-rig-top').addEventListener('click', () => {
  if (!viewport) return;
  sound.playUiClick();
  const next = !viewport.showSkeleton();
  viewport.setShowSkeleton(next);
  renderRigButton();
  panel.render();
  toast(next ? 'Esqueleto (Rig) visível.' : 'Esqueleto (Rig) oculto.');
});
el('btn-theme').addEventListener('click', () => {
  sound.playUiClick();
  theme = theme === 'escuro' ? 'claro' : 'escuro';
  localStorage.setItem(THEME_KEY, theme);
  applyTheme();
});

// ---------- Modais ----------
const helpBackdrop = el('help-backdrop');
const infoBackdrop = el('info-backdrop');

function openInfoModal(): void {
  const robot = currentRobot();
  const stats = viewport?.rigStats();
  const custom = robot.appearance.personalizacao;
  const peso = robot.stats.peso;
  const det = peso.detalhamento;
  const attrs = peso.atributos;
  const fis = peso.fisica;
  const energy = robot.energy;
  const vulns = peso.locomocaoSpec.vulnerabilidades;
  const vulnStr = vulns.length > 0 ? vulns.map((v) => VULNERABILITY_LABELS[v]).join(', ') : 'Nenhuma';
  const stateCls = energy.sobrecarga ? ' danger' : energy.reservaPct < 25 ? ' warn' : '';
  const subRows = energy.subsistemas
    .map((sub) => {
      const pct = Math.min(100, Math.round(sub.percentual));
      return `<div class="energy-sub-row" title="${sub.detalhe}"><span>${sub.nome}</span><div class="energy-sub-bar"><div class="energy-sub-fill" style="width:${pct}%"></div></div><strong class="mono">${sub.consumoW}W</strong></div>`;
    })
    .join('');

  const slotExportButtons = SLOT_IDS.map(
    (slot) =>
      `<button type="button" class="chip" data-modal-export-slot="${slot}">${SLOT_LABELS[slot]} .glb</button>`,
  ).join('');

  el('info-body').innerHTML = `
    <div class="energy-hud" data-energy-hud="modal">
      <div class="energy-hud-head">
        <strong>Bateria & Consumo de Energia</strong>
        <span class="energy-badge${stateCls}">${energy.eficienciaLabel} · ${energy.reservaPct}% reserva</span>
      </div>
      <div class="battery-bar" role="progressbar" aria-valuenow="${energy.reservaPct}" aria-valuemin="0" aria-valuemax="100">
        <div class="battery-fill${stateCls}" style="width:${Math.max(4, Math.min(100, energy.reservaPct))}%"></div>
      </div>
      <div class="energy-kpi-grid">
        <div class="energy-kpi"><span>Capacidade</span><strong class="mono">${energy.capacidadeWh} Wh</strong></div>
        <div class="energy-kpi"><span>Consumo / Máx</span><strong class="mono${energy.sobrecarga ? ' vuln-text' : ''}">${energy.consumoTotalW}/${energy.potenciaMaxW} W</strong></div>
        <div class="energy-kpi"><span>Autonomia</span><strong class="mono">${energy.autonomiaMinutos} min</strong></div>
        <div class="energy-kpi"><span>Temp. · Recarga</span><strong class="mono">${energy.temperaturaC}°C · +${energy.taxaRecargaW}W</strong></div>
      </div>
      <div class="energy-sub-list">${subRows}</div>
    </div>
    <table class="info-table">
      <tr><td>Nome</td><td>${robot.recipe.nome}</td></tr>
      <tr><td>Plano corporal</td><td>${BODY_PLAN_LABELS[custom.tronco.plano]}</td></tr>
      <tr><td>Locomoção (peça)</td><td>${LEG_LOCOMOTION_LABELS[custom.pernas.locomocao]}</td></tr>
      <tr><td>Classe locomotora</td><td>${peso.locomocaoSpec.nome} (${peso.locomocaoSpec.nomeEn})</td></tr>
      <tr><td>Terreno favorável</td><td>${peso.locomocaoSpec.terrenoFavoravel}</td></tr>
      <tr><td>Vulnerabilidades</td><td>${vulnStr}</td></tr>
      <tr><td>Classe de peso</td><td>${peso.classePesoSpec.nome} — ${peso.classePesoSpec.papel}</td></tr>
      <tr><td>Massa / Capacidade</td><td class="mono">${det.totalKg.toFixed(1)} / ${det.capacidadeCargaKg} kg (${Math.round(det.razaoCarga * 100)}%)</td></tr>
      <tr><td>Agilidade · Velocidade · Evasão</td><td class="mono">${attrs.agilidade} · ${attrs.velocidade} · ${attrs.evasao}</td></tr>
      <tr><td>Força · Blindagem (Tank) · Estab.</td><td class="mono">${attrs.forca} · ${attrs.blindagem} · ${attrs.estabilidade}</td></tr>
      <tr><td>Física (cadência · red. dano · impacto)</td><td class="mono">×${fis.animSpeedMultiplier.toFixed(2)} · -${Math.round(fis.damageReduction * 100)}% · ×${fis.meleeImpactMultiplier.toFixed(2)}</td></tr>
      <tr><td>Energia (núcleo)</td><td class="mono">${robot.stats.energiaUsada} / ${robot.stats.energiaMax}</td></tr>
      <tr><td>Triângulos · Ossos · Anticolisão</td><td class="mono">${robot.triangleCount.toLocaleString('pt-BR')} · ${stats?.boneCount ?? 0} · ${stats?.selfCollisionEnabled ? 'Ativa' : 'Off'}</td></tr>
    </table>
    <div class="modal-slot-exports">
      <span class="label">Exportar peça individual (.glb)</span>
      <div class="chips">${slotExportButtons}</div>
    </div>`;

  for (const btn of el('info-body').querySelectorAll<HTMLButtonElement>('[data-modal-export-slot]')) {
    btn.addEventListener('click', () => {
      const slot = btn.dataset['modalExportSlot'] as SlotId | undefined;
      if (slot) exportPartGlbNow(slot);
    });
  }
  infoBackdrop.hidden = false;
}

document.querySelector<HTMLElement>('.topbar-stats')?.addEventListener('click', () => {
  sound.playUiClick();
  openInfoModal();
});

el('btn-help').addEventListener('click', () => {
  sound.playUiClick();
  helpBackdrop.hidden = false;
});
el('help-close').addEventListener('click', () => {
  helpBackdrop.hidden = true;
});
el('info-close').addEventListener('click', () => {
  infoBackdrop.hidden = true;
});
helpBackdrop.addEventListener('click', (e) => {
  if (e.target === helpBackdrop) helpBackdrop.hidden = true;
});
infoBackdrop.addEventListener('click', (e) => {
  if (e.target === infoBackdrop) infoBackdrop.hidden = true;
});

document.addEventListener('click', (event) => {
  const target = event.target as Node;
  if (!fileMenu.hidden && !fileMenu.contains(target) && !fileButton.contains(target)) setFileMenu(false);
  if (!shaderMenu.hidden && !shaderMenu.contains(target) && !shaderButton.contains(target)) setShaderMenu(false);
  if (!actionMenu.hidden && !actionMenu.contains(target) && !actionButton.contains(target)) setActionMenu(false);
  if (!historyMenu.hidden && !historyMenu.contains(target) && !historyButton.contains(target)) setHistoryMenu(false);
  if (!inspectMenu.hidden && !inspectMenu.contains(target) && !inspectButton.contains(target)) setInspectMenu(false);
  if (!searchDropdown.hidden && !searchDropdown.contains(target) && target !== searchInput) searchDropdown.hidden = true;
  if (
    el('app').classList.contains('search-open') &&
    !searchBoxEl.contains(target) &&
    !searchMobileBtn.contains(target)
  ) {
    setMobileSearchOpen(false);
  }
});

// ---------- Atalhos de teclado ----------
document.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (mod && key === 'k') {
    event.preventDefault();
    setMobileSearchOpen(true);
    searchInput.focus();
    searchInput.select();
    return;
  }

  if (event.key === 'Escape') {
    helpBackdrop.hidden = true;
    infoBackdrop.hidden = true;
    setFileMenu(false);
    setShaderMenu(false);
    setActionMenu(false);
    setHistoryMenu(false);
    setInspectMenu(false);
    setMobileSearchOpen(false);
    searchDropdown.hidden = true;
    return;
  }

  const target = event.target as HTMLElement;
  if (target.matches('input, textarea, select') || !helpBackdrop.hidden || !infoBackdrop.hidden) return;

  if (mod && key === 'z') {
    event.preventDefault();
    sound.playUiClick();
    if (event.shiftKey) studio.redo();
    else studio.undo();
  } else if (mod && key === 'y') {
    event.preventDefault();
    sound.playUiClick();
    studio.redo();
  } else if (mod || event.altKey) {
    return;
  } else if (key === ' ') {
    event.preventDefault();
    cycleAnimation();
  } else if (key === 'm') {
    const muted = sound.toggleMuted();
    renderAudioButton();
    panel.render();
    toast(muted ? 'Som procedural silenciado.' : 'Som procedural ativado.');
  } else if (key === 'b') {
    if (viewport) {
      sound.playUiClick();
      const next = !viewport.showSkeleton();
      viewport.setShowSkeleton(next);
      renderRigButton();
      panel.render();
      toast(next ? 'Esqueleto (Rig) visível.' : 'Esqueleto (Rig) oculto.');
    }
  } else if (key === 'r') {
    sound.playRandomize();
    studio.dispatch({ type: 'robo.gerarAleatorio', seed: generateRandomEntropySeed('rc') });
  } else if (key === 's') {
    cycleShader();
  } else if (key === 'f') {
    viewport?.reframe();
  } else if (key === 'g' || key === 't') {
    if (viewport) {
      viewport.setTurntable(!viewport.turntable());
      renderBottomLeftBar();
      panel.render();
    }
  } else if (key === 'o') {
    if (viewport) {
      viewport.setOptions({ contorno: !viewport.options().contorno });
      renderBottomLeftBar();
    }
  } else if (key === '1') {
    viewport?.setView('frente');
  } else if (key === '2') {
    viewport?.setView('lado');
  } else if (key === '3') {
    viewport?.setView('iso');
  } else if (key === '4') {
    viewport?.setView('tras');
  } else if (key === '5') {
    viewport?.setView('ladoEsq');
  } else if (event.key === '?') {
    helpBackdrop.hidden = false;
  }
});

// ---------- Painel lateral ----------
const panel = createPanel(el('side-panel'), studio, toast, {
  getAnimation: () => viewport?.animation() ?? 'parado',
  setAnimation: (id) => setAnimationMode(id, false),
  getAnimEngine: () => viewport?.animEngine() ?? 'fk',
  setAnimEngine: (engine) => setAnimEngineMode(engine, true),
  getAvailableAnimations: () => currentAvailableAnimations(),
  getSpeed: () => viewport?.animSpeed() ?? 1.0,
  setSpeed: (s) => viewport?.setAnimSpeed(s),
  getWind: () => viewport?.wind() ?? 1.0,
  setWind: (w) => viewport?.setWind(w),
  getShowSkeleton: () => viewport?.showSkeleton() ?? false,
  setShowSkeleton: (on: boolean) => {
    viewport?.setShowSkeleton(on);
    renderRigButton();
    renderBottomLeftBar();
  },
  getSelfCollision: () => viewport?.selfCollision() ?? false,
  setSelfCollision: (on: boolean) => viewport?.setSelfCollision(on),
  getTurntable: () => viewport?.turntable() ?? false,
  setTurntable: (on: boolean) => {
    viewport?.setTurntable(on);
    renderBottomLeftBar();
  },
  getSoundEnabled: () => !sound.isMuted(),
  setSoundEnabled: (on: boolean) => {
    if (on === sound.isMuted()) sound.toggleMuted();
    renderAudioButton();
  },
  rigStats: () => viewport?.rigStats() ?? null,
  getShader: () => viewport?.options().estilo ?? 'pbr',
  setShader: (style) => setShader(style, false),
  focusPart: (target, region) => viewport?.focusPart(target, region),
  exportPartGlb: exportPartGlbNow,
  exportDropGlb: exportDropGlbNow,
  openTechHud: openInfoModal,
  onResetAll: resetAllToDefault,
  getDismantleSnapshot: () => viewport?.dismantleSnapshot() ?? null,
  dismantlePart: (id) => viewport?.dismantlePart(id) ?? false,
  reattachPart: (id) => viewport?.reattachPart(id) ?? false,
  toggleDismantlePart: (id) => viewport?.toggleDismantlePart(id) ?? 'noop',
  dismantleAll: () => viewport?.dismantleAll() ?? 0,
  reattachAll: () => viewport?.reattachAll() ?? 0,
  getDismantlePickMode: () => viewport?.dismantlePickMode() ?? false,
  setDismantlePickMode: (on) => viewport?.setDismantlePickMode(on),
  sound,
});

viewport?.onDismantleChange(() => {
  if (panel.getTab() === 'sistema') panel.render();
});

// Delegação de som sutil de hover (Web Audio) para botões e cards interativos
let lastHoveredInteractive: Element | null = null;
const HOVER_SELECTOR = 'button:not(:disabled), .visual-card, .preset-card, .part-thumb-card, .chip, .menu-item, .search-item, [role="tab"]';
el('app').addEventListener('pointerover', (event) => {
  const target = event.target instanceof Element ? event.target.closest(HOVER_SELECTOR) : null;
  if (target && target !== lastHoveredInteractive) {
    lastHoveredInteractive = target;
    sound.playUiHover();
  } else if (!target) {
    lastHoveredInteractive = null;
  }
});
el('app').addEventListener('pointerleave', () => {
  lastHoveredInteractive = null;
});

function refresh(): void {
  const robot = currentRobot();
  renderMetrics(robot);
  renderHistory();
  renderShaderPicker();
  renderBottomLeftBar();
  renderRigButton();
  if (viewport) viewport.setRobot(robot);
  else drawFallback();
  renderActionPicker();
  panel.render();
}

// Interface de inspeção para testes automatizados
(window as unknown as Record<string, unknown>).__robocraftDebug = {
  setShader: (style: RenderStyle) => setShader(style),
  setFamily: (familia: VisualFamily) => studio.dispatch({ type: 'robo.familia', familia }),
  applyPreset: (id: string) => studio.dispatch({ type: 'personalizacao.preset', id }),
  setCustom: (patch: RobotCustomizationInput) => studio.dispatch({ type: 'personalizacao.definir', patch }),
  setTab: (next: TabId, sectionId?: string) => panel.setTab(next, sectionId),
  setPart: (slot: keyof Robot['recipe']['pecas'], modelo: string) => studio.dispatch({ type: 'peca.trocar', slot, modelo }),
  seed: () => studio.state().seed,
  randomize: () => studio.dispatch({ type: 'robo.gerarAleatorio', seed: generateRandomEntropySeed('rc') }),
  resetAll: resetAllToDefault,
  setView: (view: ViewName) => viewport?.setView(view),
  focus: (targetVec: Vec3, offsetVec: Vec3, zoomLevel?: number) => viewport?.focusPoint(targetVec, offsetVec, zoomLevel),
  focusPart: (target: FocusTarget, region?: MaterialRegion) => viewport?.focusPart(target, region),
  focusState: () => viewport?.focusState() ?? null,
  reframe: () => viewport?.reframe(),
  setAnimation: (id: AnimationId) => setAnimationMode(id, false),
  setAnimEngine: (engine: AnimationEngine) => setAnimEngineMode(engine, false),
  animEngine: () => viewport?.animEngine() ?? 'fk',
  assemblyPhysics: () => currentRobot().assemblyPhysics,
  availableAnimations: () => currentAvailableAnimations().map((a) => ({ id: a.id, label: a.label, badge: a.badge })),
  setAnimSpeed: (s: number) => viewport?.setAnimSpeed(s),
  setWind: (w: number) => viewport?.setWind(w),
  setShowSkeleton: (on: boolean) => {
    viewport?.setShowSkeleton(on);
    renderRigButton();
    panel.render();
  },
  setSelfCollision: (on: boolean) => {
    viewport?.setSelfCollision(on);
    panel.render();
  },
  selfCollision: () => viewport?.selfCollision() ?? false,
  setZen: (on: boolean) => {
    zenMode = on;
    renderZenButton();
  },
  rigStats: () => viewport?.rigStats() ?? null,
  fxStats: () => viewport?.fxStats() ?? null,
  getTheme: () => theme,
  setTheme: (next: Theme) => {
    theme = next;
    applyTheme();
  },
  setPbr: (patch: Partial<PbrLayerOverride>, slot?: SlotId, regiao: PbrRegionScope = 'todas') =>
    studio.dispatch({ type: 'pbr.definir', ...(slot ? { slot } : {}), regiao, patch }),
  setPbrPreset: (presetId: string, slot?: SlotId, regiao: PbrRegionScope = 'todas') =>
    studio.dispatch({ type: 'pbr.preset', ...(slot ? { slot } : {}), regiao, presetId }),
  setPbrImage: (canal: PbrMapChannel, dataUrl: string | null, slot?: SlotId, regiao: PbrRegionScope = 'todas') =>
    studio.dispatch({ type: 'pbr.imagem', ...(slot ? { slot } : {}), regiao, canal, dataUrl }),
  clearPbr: (slot?: SlotId, regiao?: PbrRegionScope, campo?: keyof PbrLayerOverride) =>
    studio.dispatch({
      type: 'pbr.limpar',
      ...(slot ? { slot } : {}),
      ...(regiao ? { regiao } : {}),
      ...(campo ? { campo } : {}),
    }),
  pbrState: () => currentRobot().appearance.pbr,
  audioState: () => sound.getState(),
  toggleAudio: () => {
    const muted = sound.toggleMuted();
    renderAudioButton();
    return muted;
  },
  setPaintPattern: (padrao: PaintPattern) => studio.dispatch({ type: 'pintura.padrao', padrao }),
  setBadge: (decalque?: DecalId, numeroPeito?: string) =>
    studio.dispatch({
      type: 'emblema.definir',
      ...(decalque !== undefined ? { decalque } : {}),
      ...(numeroPeito !== undefined ? { numeroPeito } : {}),
    }),
  setSignatureArmSide: (lado: SignatureArmSide) => studio.dispatch({ type: 'arma.ladoAssinatura', lado }),
  toggleBroken: (slot: SlotId, quebrada?: boolean) =>
    studio.dispatch({ type: 'dano.alternar', slot, ...(quebrada !== undefined ? { quebrada } : {}) }),
  clearBroken: () => studio.dispatch({ type: 'dano.limpar' }),
  saveFavorite: () => saveFavorite(studio.state().recipe),
  listFavorites: () => listFavorites(),
  history: () => studio.history(),
  historyIndex: () => studio.historyIndex(),
  jumpToHistory: (index: number) => studio.jumpToHistory(index),
  rollDrop: (damageBySlot: Partial<Record<SlotId, number>>, seed = 'debug-drop') =>
    rollCombatDrop(studio.state().recipe, damageBySlot, seed),
  setVfx: (canal: VfxChannelId, patch: Partial<VfxChannelConfig>) =>
    studio.dispatch({ type: 'vfx.definir', canal, patch }),
  resetVfx: () => studio.dispatch({ type: 'vfx.padrao' }),
  energyStats: () => currentRobot().energy,
  openTechHud: () => openInfoModal(),
  closeTechHud: () => {
    infoBackdrop.hidden = true;
  },
  exportPartGlbSize: (slot: SlotId) => buildPartGlbBytes(slot)?.byteLength ?? 0,
  exportDropGlbSize: (drop: CombatDropResult) => buildDropGlbBytes(drop).byteLength,
  dismantlePart: (id: DismantlePartId) => viewport?.dismantlePart(id) ?? false,
  reattachPart: (id: DismantlePartId) => viewport?.reattachPart(id) ?? false,
  toggleDismantlePart: (id: DismantlePartId) => viewport?.toggleDismantlePart(id) ?? 'noop',
  dismantleAll: () => viewport?.dismantleAll() ?? 0,
  reattachAll: () => viewport?.reattachAll() ?? 0,
  resetDismantle: () => viewport?.resetDismantle(),
  setDismantlePickMode: (on: boolean) => viewport?.setDismantlePickMode(on),
  dismantleSnapshot: () => viewport?.dismantleSnapshot() ?? null,
  triggerHoverSound: () => sound.playUiHover(),
  triggerSnapSound: (slot?: SlotId) => sound.playPartSnap(slot),
  robotSummary: () => {
    const r = currentRobot();
    return {
      nome: r.recipe.nome,
      plan: r.appearance.personalizacao.tronco.plano,
      triangleCount: r.triangleCount,
      padraoPintura: r.appearance.padraoPintura,
      decalque: r.appearance.decalque,
      numeroPeito: r.appearance.numeroPeito,
      ladoArmaAssinatura: r.appearance.ladoArmaAssinatura,
      pecasQuebradas: r.appearance.pecasQuebradas,
      vfx: r.appearance.vfx,
      energy: r.energy,
      assemblyPhysics: r.assemblyPhysics,
      attachments: r.attachments.map((a) => ({ id: a.id, socketId: a.socketId, position: a.position, rotation: a.rotation, scale: a.scale })),
      namedSockets: r.namedSockets,
      stats: r.stats,
      diagnostics: r.diagnostics,
    };
  },
};

studio.subscribe(refresh);
applyTheme();
renderAudioButton();
renderZenButton();
refresh();
