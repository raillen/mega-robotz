// RoboCraft Studio: liga o estado do estúdio (headless) à cena, aos 5 shaders e ao painel.
// Layout do VehicleCraft: cena em tela cheia, cartões flutuantes nos cantos e painel de personalização à direita.

import { exportRobotGlb } from '../export/glb.ts';
import { robotThumbnailRgba } from '../export/thumbnail.ts';
import { buildRobot, ROBOT_TRIANGLE_BUDGET, type Robot } from '../generators/robot.ts';
import type { Lod } from '../generators/sketch.ts';
import type { SlotId, Vec3, VisualFamily } from '../model/contract.ts';
import { BODY_PLAN_LABELS, type RobotCustomizationInput } from '../model/customization.ts';
import type { PbrLayerOverride, PbrMapChannel, PbrRegionScope } from '../model/pbr-material.ts';
import { serializeRecipe, parseRecipe } from '../studio/recipe-io.ts';
import { createStudio } from '../studio/studio.ts';
import { createSoundEngine } from './audio.ts';
import { icon } from './icons.ts';
import { createPanel, type TabId } from './panel.ts';
import { RENDER_STYLES, renderStyleMeta, type RenderStyle } from './pbr.ts';
import {
  ANIMATION_OPTIONS,
  createViewport,
  type AnimationId,
  type AnimationOption,
  type Theme,
  type ViewName,
} from './viewport.ts';

const VERSION = '0.3.0';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado.`);
  return node as T;
}

function fill(id: string, html: string): void {
  el(id).innerHTML = html;
}

// ---------- Avisos rápidos (toast) ----------
let toastTimer = 0;
function toast(message: string): void {
  const box = el('toast');
  box.textContent = message;
  box.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.classList.remove('show'), 2600);
}

// ---------- Estado ----------
const studio = createStudio('48213');
const sound = createSoundEngine();
let lod: Lod = 0;

// ---------- Tema (Light mode como padrão) ----------
const THEME_KEY = 'robocraft.tema';
const savedTheme = localStorage.getItem(THEME_KEY);
let theme: Theme = savedTheme === 'escuro' ? 'escuro' : 'claro';

// ---------- Cena ----------
const viewport = createViewport(el('cena'), sound);
if (!viewport) {
  el('cena').classList.add('sem-webgl');
  el('cena').innerHTML = `<div class="fallback"><img id="fallback-img" alt="Miniatura do robô" width="360" height="360" /><p>Este navegador não abriu o WebGL. Você ainda pode personalizar o robô: a imagem acompanha as mudanças.</p></div>`;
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
  if (img) img.src = rgbaToCanvas(robotThumbnailRgba(studio.robot(), { size: 360 }), 360).toDataURL('image/png');
}

function currentRobot(): Robot {
  return lod === 0 ? studio.robot() : buildRobot(studio.state().recipe, { lod });
}

// ---------- Cartões do topo ----------
fill('marca-ajuda', icon('help', 16));
fill('marca-icone', icon('robot', 18));
fill('btn-desfazer', icon('undo', 18));
fill('btn-refazer', icon('redo', 18));
el('versao').textContent = `ALPHA ${VERSION}`;

function renderMetrics(robot: Robot): void {
  const errors = robot.diagnostics.filter((d) => d.severity === 'erro').length;
  const warnings = robot.diagnostics.length - errors;
  const s = robot.stats;
  const planLabel = BODY_PLAN_LABELS[robot.appearance.personalizacao.tronco.plano];
  const issueBadge =
    errors > 0
      ? `<span class="metric-sep" aria-hidden="true"></span><span class="metric-item bad">${errors} erro(s)</span>`
      : warnings > 0
        ? `<span class="metric-sep" aria-hidden="true"></span><span class="metric-item warn">${warnings} aviso(s)</span>`
        : '';
  el('metricas').innerHTML = `
    <span class="metric-item">${icon('triangle', 14)}<strong class="mono">${robot.triangleCount.toLocaleString('pt-BR')}</strong><span>tris</span></span>
    <span class="metric-sep" aria-hidden="true"></span>
    <span class="metric-item">${icon('layers', 14)}<strong class="mono">6</strong><span>peças</span></span>
    <span class="metric-sep" aria-hidden="true"></span>
    <span class="metric-item">${icon('body', 14)}<strong>${planLabel}</strong></span>
    <span class="metric-sep" aria-hidden="true"></span>
    <span class="metric-item"><strong class="mono ${s.sobrecarga ? 'warn' : ''}">${s.massa}/${s.capacidadeCarga}</strong><span>carga</span></span>${issueBadge}`;
  const diagText = robot.diagnostics.map((d) => `${d.message} ${d.hint}`).join('\n');
  el('metricas').title = `Triângulos: ${robot.triangleCount}/${ROBOT_TRIANGLE_BUDGET} · Energia: ${s.energiaUsada}/${s.energiaMax}${diagText ? `\n${diagText}` : ''}`;
}

function renderHistory(): void {
  el<HTMLButtonElement>('btn-desfazer').disabled = !studio.canUndo();
  el<HTMLButtonElement>('btn-refazer').disabled = !studio.canRedo();
}

function applyTheme(): void {
  document.documentElement.dataset['tema'] = theme;
  const label = theme === 'escuro' ? 'Usar tema claro' : 'Usar tema escuro';
  fill('btn-tema', icon(theme === 'escuro' ? 'sun' : 'moon', 18));
  el('btn-tema').setAttribute('aria-label', label);
  el('btn-tema').title = label;
  viewport?.setTheme(theme);
}

function renderAudioButton(): void {
  const muted = sound.isMuted();
  const btn = el('btn-som');
  const label = muted ? 'Ativar efeitos sonoros (M)' : 'Silenciar efeitos sonoros (M)';
  btn.innerHTML = icon(muted ? 'volumeOff' : 'volumeOn', 18);
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', String(!muted));
  btn.title = label;
  btn.classList.toggle('on', !muted);
}

// ---------- Seletor de Shaders (VehicleCraft / RetroCraft) ----------
const shaderButton = el('btn-shader');
const shaderMenu = el('menu-shader');

function setShaderMenu(openMenu: boolean): void {
  shaderMenu.hidden = !openMenu;
  shaderButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) shaderMenu.querySelector<HTMLButtonElement>('button.on, button')?.focus();
}

function renderShaderPicker(): void {
  const active = viewport?.options().estilo ?? 'pbr';
  const meta = renderStyleMeta(active);
  shaderButton.innerHTML = `${icon('sparkle', 15)}<span class="shader-label">${meta.label}</span>${icon('chevron', 14)}`;
  shaderButton.title = `Shader: ${meta.label} (S)`;
  shaderButton.setAttribute('aria-label', `Shader atual: ${meta.label}`);

  const items = RENDER_STYLES.map((style) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(style.id === active));
    btn.dataset['shader'] = style.id;
    btn.className = style.id === active ? 'on' : '';
    btn.innerHTML = `
      <span class="shader-opt">
        <strong>${style.label}</strong>
        <small>${style.description}</small>
      </span>
      ${style.id === active ? icon('check', 16) : ''}`;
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
  renderToolbar();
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

// ---------- Barra da câmera ----------
type ToolId = 'zoom-mais' | 'zoom-menos' | 'enquadrar' | 'frente' | 'lado' | 'iso' | 'girar' | 'contorno' | 'pontos' | 'envelopes';
const TOOLS: readonly { id: ToolId; icon: Parameters<typeof icon>[0]; label: string; toggle?: boolean; sepAfter?: boolean }[] = [
  { id: 'zoom-mais', icon: 'zoomIn', label: 'Aproximar' },
  { id: 'zoom-menos', icon: 'zoomOut', label: 'Afastar' },
  { id: 'enquadrar', icon: 'frame', label: 'Enquadrar o robô', sepAfter: true },
  { id: 'frente', icon: 'front', label: 'Vista de frente (1)' },
  { id: 'lado', icon: 'side', label: 'Vista de lado (2)' },
  { id: 'iso', icon: 'iso', label: 'Vista isométrica (3)', sepAfter: true },
  { id: 'girar', icon: 'rotate', label: 'Girar o robô (T)', toggle: true },
  { id: 'contorno', icon: 'outline', label: 'Contorno nas quinas', toggle: true },
  { id: 'pontos', icon: 'points', label: 'Pontos de tiro e de impacto', toggle: true },
  { id: 'envelopes', icon: 'box', label: 'Caixas dos encaixes', toggle: true },
];

function toolState(id: ToolId): boolean {
  if (!viewport) return false;
  const o = viewport.options();
  if (id === 'girar') return viewport.turntable();
  if (id === 'contorno') return o.contorno;
  if (id === 'pontos') return o.pontos;
  if (id === 'envelopes') return o.envelopes;
  return false;
}

function useTool(id: ToolId): void {
  if (!viewport) return;
  sound.playUiClick();
  if (id === 'zoom-mais') viewport.zoom(1.2);
  else if (id === 'zoom-menos') viewport.zoom(1 / 1.2);
  else if (id === 'enquadrar') viewport.reframe();
  else if (id === 'frente' || id === 'lado' || id === 'iso') viewport.setView(id satisfies ViewName);
  else if (id === 'girar') viewport.setTurntable(!viewport.turntable());
  else viewport.setOptions({ [id]: !toolState(id) });
  renderToolbar();
}

function renderToolbar(): void {
  const bar = el('barra-camera');
  const nodes: Node[] = [];
  for (const tool of TOOLS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    button.innerHTML = icon(tool.icon, 18);
    button.title = tool.label;
    button.setAttribute('aria-label', tool.label);
    if (tool.toggle) {
      const on = toolState(tool.id);
      button.setAttribute('aria-pressed', String(on));
      button.classList.toggle('on', on);
    }
    button.addEventListener('click', () => useTool(tool.id));
    nodes.push(button);
    if (tool.sepAfter) nodes.push(Object.assign(document.createElement('span'), { className: 'sep' }));
  }
  nodes.push(Object.assign(document.createElement('span'), { className: 'sep' }));
  for (const n of [0, 1, 2] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `lod-btn${lod === n ? ' on' : ''}`;
    button.textContent = `LOD${n}`;
    button.title = `Nível de detalhe ${n} (${n === 0 ? 'perto' : n === 1 ? 'médio' : 'longe'})`;
    button.setAttribute('aria-pressed', String(lod === n));
    button.addEventListener('click', () => {
      lod = n;
      refresh();
    });
    nodes.push(button);
  }
  bar.replaceChildren(...nodes);
}

// ---------- Doca de ações ----------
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

fill('btn-aleatorio', `${icon('shuffle', 16)}<span>Aleatório</span>`);
fill('btn-arquivo', `${icon('folder', 16)}<span>Arquivo</span>${icon('chevron', 14)}`);
fill(
  'menu-arquivo',
  `<button type="button" role="menuitem" data-acao="glb">${icon('download', 16)} Baixar modelo 3D (.glb)</button>
  <button type="button" role="menuitem" data-acao="png">${icon('download', 16)} Baixar imagem (.png)</button>
  <button type="button" role="menuitem" data-acao="receita">${icon('download', 16)} Baixar receita (.json)</button>
  <button type="button" role="menuitem" data-acao="abrir">${icon('upload', 16)} Abrir receita…</button>`,
);

const menu = el('menu-arquivo');
const menuButton = el('btn-arquivo');
const actionMenu = el('menu-acao');
const actionButton = el('btn-acao');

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
  const meta = options.find((a) => a.id === active) ?? options[0] ?? ANIMATION_OPTIONS[0]!;
  actionButton.innerHTML = `${icon('play', 15)}<span>${active === 'parado' ? 'Ação' : meta.shortLabel}</span>${icon('chevron', 14)}`;
  actionButton.classList.toggle('on', active !== 'parado');

  const items = options.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(opt.id === active));
    btn.dataset['anim'] = opt.id;
    btn.className = opt.id === active ? 'on' : '';
    btn.innerHTML = `
      <span class="shader-opt">
        <strong>${opt.label}</strong>
        <small>${opt.description}</small>
      </span>
      ${opt.id === active ? icon('check', 16) : ''}`;
    btn.addEventListener('click', () => {
      setAnimationMode(opt.id, true);
      setActionMenu(false);
    });
    return btn;
  });
  actionMenu.replaceChildren(...items);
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
actionMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setActionMenu(false);
    actionButton.focus();
  }
});

function setMenu(openMenu: boolean): void {
  menu.hidden = !openMenu;
  menuButton.setAttribute('aria-expanded', String(openMenu));
  if (openMenu) menu.querySelector<HTMLButtonElement>('button')?.focus();
}
menuButton.addEventListener('click', () => setMenu(menu.hidden !== false));
document.addEventListener('click', (event) => {
  const targetNode = event.target as Node;
  if (menu.hidden === false && !menu.contains(targetNode) && !menuButton.contains(targetNode)) setMenu(false);
  if (shaderMenu.hidden === false && !shaderMenu.contains(targetNode) && !shaderButton.contains(targetNode)) setShaderMenu(false);
  if (actionMenu.hidden === false && !actionMenu.contains(targetNode) && !actionButton.contains(targetNode)) setActionMenu(false);
});
menu.addEventListener('keydown', (event) => {
  const items = [...menu.querySelectorAll<HTMLButtonElement>('button')];
  const index = items.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === 'Escape') {
    setMenu(false);
    menuButton.focus();
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  }
});
for (const item of menu.querySelectorAll<HTMLButtonElement>('button')) {
  item.addEventListener('click', () => {
    setMenu(false);
    const action = item.dataset['acao'];
    if (action === 'glb') {
      download(`${slug()}.glb`, exportRobotGlb(currentRobot()) as Uint8Array<ArrayBuffer>, 'model/gltf-binary');
      toast('Modelo 3D baixado.');
    } else if (action === 'png') {
      rgbaToCanvas(robotThumbnailRgba(currentRobot(), { size: 512 }), 512).toBlob((blob) => {
        if (blob) download(`${slug()}.png`, blob, 'image/png');
      });
      toast('Imagem baixada.');
    } else if (action === 'receita') {
      download(`${slug()}.json`, serializeRecipe(studio.state().recipe), 'application/json');
      toast('Receita baixada.');
    } else if (action === 'abrir') {
      el<HTMLInputElement>('arquivo-receita').click();
    }
  });
}
el<HTMLInputElement>('arquivo-receita').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = await file.text();
  const parsed = parseRecipe(text);
  if (!parsed.recipe) {
    toast(parsed.errors[0] ?? 'Não consegui abrir essa receita.');
    return;
  }
  studio.dispatch({ type: 'receita.carregar', json: text });
  toast(parsed.warnings[0] ?? `Receita "${parsed.recipe.nome}" aberta.`);
});

el('btn-aleatorio').addEventListener('click', () => {
  sound.playRandomize();
  studio.dispatch({ type: 'robo.proximaSeed' });
});
el('btn-desfazer').addEventListener('click', () => {
  sound.playUiClick();
  studio.undo();
});
el('btn-refazer').addEventListener('click', () => {
  sound.playUiClick();
  studio.redo();
});
el('btn-som').addEventListener('click', () => {
  const muted = sound.toggleMuted();
  renderAudioButton();
  toast(muted ? 'Efeitos sonoros silenciados.' : 'Efeitos sonoros ativados.');
});
el('btn-tema').addEventListener('click', () => {
  sound.playUiClick();
  theme = theme === 'escuro' ? 'claro' : 'escuro';
  localStorage.setItem(THEME_KEY, theme);
  applyTheme();
});

// ---------- Sobre e atalhos ----------
const about = el<HTMLDialogElement>('sobre');
fill('sobre-fechar', icon('close', 18));
el('marca-ajuda').addEventListener('click', () => {
  sound.playUiClick();
  about.showModal();
});
el('sobre-fechar').addEventListener('click', () => {
  sound.playUiClick();
  about.close();
});

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  if (target.matches('input, textarea, select') || about.open) return;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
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
    toast(muted ? 'Efeitos sonoros silenciados.' : 'Efeitos sonoros ativados.');
  } else if (key === 'b') {
    if (viewport) {
      sound.playUiClick();
      const next = !viewport.showSkeleton();
      viewport.setShowSkeleton(next);
      panel.render();
      toast(next ? 'Esqueleto (Rig) visível.' : 'Esqueleto (Rig) oculto.');
    }
  } else if (key === 'r') {
    sound.playRandomize();
    studio.dispatch({ type: 'robo.proximaSeed' });
  } else if (key === 's') {
    cycleShader();
  } else if (key === 't') {
    useTool('girar');
  } else if (key === '1' || key === '2' || key === '3') {
    useTool((['frente', 'lado', 'iso'] as const)[Number(key) - 1] ?? 'iso');
  } else if (event.key === '?') {
    about.showModal();
  }
});

// ---------- Painel e atualização ----------
const panel = createPanel(el('personalizacao'), studio, toast, {
  getAnimation: () => viewport?.animation() ?? 'parado',
  setAnimation: (id) => setAnimationMode(id, false),
  getAvailableAnimations: () => currentAvailableAnimations(),
  getSpeed: () => viewport?.animSpeed() ?? 1.0,
  setSpeed: (s) => viewport?.setAnimSpeed(s),
  getWind: () => viewport?.wind() ?? 1.0,
  setWind: (w) => viewport?.setWind(w),
  getShowSkeleton: () => viewport?.showSkeleton() ?? false,
  setShowSkeleton: (on: boolean) => viewport?.setShowSkeleton(on),
  rigStats: () => viewport?.rigStats() ?? null,
  getShader: () => viewport?.options().estilo ?? 'pbr',
  setShader: (style) => setShader(style, false),
  sound,
});

function refresh(): void {
  const robot = currentRobot();
  renderMetrics(robot);
  renderHistory();
  renderShaderPicker();
  renderToolbar();
  if (viewport) viewport.setRobot(robot);
  else drawFallback();
  renderActionPicker();
  panel.render();
}

// Interface de inspeção para verificação automatizada (câmera, shaders, rig, animações, física de capa e telemetria).
(window as unknown as Record<string, unknown>).__robocraftDebug = {
  setShader: (style: RenderStyle) => setShader(style),
  setFamily: (familia: VisualFamily) => studio.dispatch({ type: 'robo.familia', familia }),
  applyPreset: (id: string) => studio.dispatch({ type: 'personalizacao.preset', id }),
  setCustom: (patch: RobotCustomizationInput) => studio.dispatch({ type: 'personalizacao.definir', patch }),
  setTab: (next: TabId) => panel.setTab(next),
  setPart: (slot: keyof Robot['recipe']['pecas'], modelo: string) => studio.dispatch({ type: 'peca.trocar', slot, modelo }),
  randomize: () => studio.dispatch({ type: 'robo.proximaSeed' }),
  setView: (view: ViewName) => viewport?.setView(view),
  focus: (targetVec: Vec3, offsetVec: Vec3, zoomLevel?: number) => viewport?.focusPoint(targetVec, offsetVec, zoomLevel),
  reframe: () => viewport?.reframe(),
  setAnimation: (id: AnimationId) => setAnimationMode(id, false),
  availableAnimations: () => currentAvailableAnimations().map((a) => ({ id: a.id, label: a.label, badge: a.badge })),
  setAnimSpeed: (s: number) => viewport?.setAnimSpeed(s),
  setWind: (w: number) => viewport?.setWind(w),
  setShowSkeleton: (on: boolean) => {
    viewport?.setShowSkeleton(on);
    panel.render();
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
  robotSummary: () => {
    const r = currentRobot();
    return {
      nome: r.recipe.nome,
      plan: r.appearance.personalizacao.tronco.plano,
      triangleCount: r.triangleCount,
      attachments: r.attachments.map((a) => ({ id: a.id, socketId: a.socketId, position: a.position })),
      namedSockets: r.namedSockets,
      stats: r.stats,
      diagnostics: r.diagnostics,
    };
  },
};

studio.subscribe(refresh);
applyTheme();
renderAudioButton();
refresh();
