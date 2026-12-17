// Painel "Personalização" estilo VehicleCraft Studio:
// 6 abas claras (Modelos, Corpo, Cabeça, Armas, Pintura, Animação), cards visuais SVG em 3 colunas,
// sliders padronizados, color dots rápidos, editor PBR completo e controles de rig/anticolisão.

import {
  DECAL_IDS,
  DECAL_LABELS,
  PAINT_PATTERNS,
  PAINT_PATTERN_LABELS,
  type DecalId,
  type PaintPattern,
} from '../core/materials/atlas.ts';
import {
  PALETTE_MODES,
  PRESET_PALETTES,
  PROPORTION_KEYS,
  PROPORTION_RANGE,
  FINISHES,
  partPalette,
  type Finish,
  type PaletteMode,
  type ProportionKey,
  type SignatureArmSide,
} from '../model/appearance.ts';
import { findModel, modelsFor, type PartModel } from '../model/catalog.ts';
import { rollCombatDrop, type CombatDropResult } from '../model/drop.ts';
import { CHASSIS } from '../model/chassis.ts';
import {
  CHASSIS_IDS,
  MATERIAL_REGIONS,
  RARITIES,
  SLOT_IDS,
  VISUAL_FAMILIES,
  type ChassisId,
  type MaterialRegion,
  type Palette,
  type Rarity,
  type SlotId,
} from '../model/contract.ts';
import {
  ARCHETYPE_PRESETS,
  ARMOR_TIERS,
  ARMOR_TIER_LABELS,
  ARM_MODES,
  ARM_MODE_LABELS,
  BACK_POD_LABELS,
  BACK_POD_TYPES,
  BODY_PLANS,
  BODY_PLAN_LABELS,
  CREST_TYPE_LABELS,
  CREST_TYPES,
  EAR_TYPE_LABELS,
  EAR_TYPES,
  EYE_COUNTS,
  EYE_SHAPES,
  EYE_SHAPE_LABELS,
  FOOT_TYPES,
  FOOT_TYPE_LABELS,
  HAND_TYPES,
  HAND_TYPE_LABELS,
  HORN_TYPE_LABELS,
  HORN_TYPES,
  LEG_LOCOMOTIONS,
  LEG_LOCOMOTION_LABELS,
  LOOT_SLOT_IDS,
  MOUTH_TYPE_LABELS,
  MOUTH_TYPES,
  SKULL_SHAPES,
  SKULL_SHAPE_LABELS,
  TAIL_TYPES,
  TAIL_TYPE_LABELS,
  WEAPON_LAYOUTS,
  WEAPON_LAYOUT_LABELS,
  WING_TYPES,
  WING_TYPE_LABELS,
  type ArmMode,
  type ArmorTier,
  type BackPodType,
  type BodyPlan,
  type CrestType,
  type EarType,
  type EyeCountOption,
  type EyeShape,
  type FootType,
  type HandType,
  type HornType,
  type LegLocomotion,
  type LootSlotId,
  type MouthType,
  type RobotCustomizationInput,
  type SkullShape,
  type TailType,
  type WeaponLayout,
  type WingType,
} from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import { VULNERABILITY_LABELS } from '../model/weight-system.ts';
import {
  PBR_LIMITS,
  PBR_MAP_CHANNELS,
  PBR_MAP_CHANNEL_META,
  PBR_MATERIAL_PRESETS,
  PBR_REGION_SCOPES,
  PBR_REGION_SCOPE_LABELS,
  PBR_TEXTURE_PRESETS,
  PBR_TEXTURE_PRESET_LABELS,
  PBR_WEATHERING_PRESETS,
  defaultPbrFor,
  hasAnyCustomPbr,
  resolveEffectivePbr,
  slotHasCustomPbr,
  type PbrLayerOverride,
  type PbrRegionScope,
  type PbrTexturePresetId,
} from '../model/pbr-material.ts';
import { WEAPON_SPECS } from '../model/weapons.ts';
import {
  VFX_CHANNELS,
  VFX_CHANNEL_LABELS,
  VFX_INTENSITY_RANGE,
  VFX_STYLES,
  VFX_STYLE_META,
  type VfxChannelId,
} from '../model/vfx.ts';
import { deleteFavorite, listFavorites, saveFavorite } from '../studio/favorites.ts';
import { generateRandomEntropySeed, type DispatchOptions, type Studio, type StudioCommand } from '../studio/studio.ts';
import type { SoundEngine } from './audio.ts';
import { DISMANTLE_PART_LABELS, type DismantlePartId, type DismantleSnapshot } from './dismantle.ts';
import { icon } from './icons.ts';
import { bakePbrChannelPreviewUrl, loadUploadedPbrImage, type RenderStyle } from './pbr.ts';
import {
  ANIMATION_OPTIONS,
  buildAvailableAnimations,
  resolveRobotAnimationProfile,
  type AnimationId,
  type AnimationOption,
} from './rig.ts';
import { familyThumb, partThumb, presetThumb } from './thumbs.ts';
import type { AnimationEngine, FocusTarget, RigStats } from './viewport.ts';
import {
  armModeArt,
  armorTierArt,
  backPodArt,
  bodyPlanArt,
  finishArt,
  footArt,
  handArt,
  headPartArt,
  locomotionArt,
  tailArt,
  wingArt,
} from './visual-cards.ts';

export type TabId = 'modelos' | 'corpo' | 'cabeca' | 'armas' | 'pintura' | 'animacao' | 'sistema';
type ModelFilterId = 'todos' | 'animais' | 'multipiernas' | 'combate' | 'classicos';

const MODEL_FILTERS: readonly { id: ModelFilterId; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'animais', label: 'Animais & Feras' },
  { id: 'multipiernas', label: 'Multi-pernas' },
  { id: 'combate', label: 'Voo & Combate' },
  { id: 'classicos', label: 'Clássicos' },
];

const PRESET_FILTER: Readonly<Record<string, Exclude<ModelFilterId, 'todos' | 'classicos'>>> = {
  galinha_guerra: 'animais',
  macaco_mecanico: 'animais',
  lobo_quadrupede: 'animais',
  dragao_alado: 'animais',
  naga_serpente: 'animais',
  aranha_cacadora: 'multipiernas',
  centopeia_blindada: 'multipiernas',
  centauro_aco: 'multipiernas',
  kraken_abissal: 'multipiernas',
  escorpiao_blindado: 'multipiernas',
  falcao_foguete: 'combate',
  serra_bazooka: 'combate',
  tanque_blindado: 'combate',
  corredor_urbano: 'combate',
  submarino_hidrojato: 'combate',
  serafim_alado: 'combate',
};

const TABS: readonly { id: TabId; label: string; icon: Parameters<typeof icon>[0] }[] = [
  { id: 'modelos', label: 'Modelos', icon: 'layers' },
  { id: 'corpo', label: 'Corpo', icon: 'body' },
  { id: 'cabeca', label: 'Cabeça', icon: 'head' },
  { id: 'armas', label: 'Armas', icon: 'sword' },
  { id: 'pintura', label: 'Visual', icon: 'palette' },
  { id: 'animacao', label: 'Animação', icon: 'play' },
  { id: 'sistema', label: 'Sistema', icon: 'shield' },
];

export const SLOT_LABELS: Readonly<Record<SlotId, string>> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoDireito: 'Braço direito',
  bracoEsquerdo: 'Braço esquerdo',
  pernaDireita: 'Perna direita',
  pernaEsquerda: 'Perna esquerda',
  acessorio: 'Dorso',
};

export const RARITY_LABELS: Readonly<Record<Rarity, string>> = {
  comum: 'Comum',
  avancada: 'Avançada',
  rara: 'Rara',
  epica: 'Épica',
  lendaria: 'Lendária',
};

const REGION_LABELS: Readonly<Record<MaterialRegion, { nome: string; dica: string; dots: readonly string[] }>> = {
  placa: {
    nome: 'Placa principal',
    dica: 'Armadura e carapaça',
    dots: ['#e2e8f0', '#ef4444', '#f59e0b', '#0f6858', '#2563eb', '#7c3aed', '#1e293b', '#f8fafc'],
  },
  acento: {
    nome: 'Acento & detalhes',
    dica: 'Faixas, chifres e armas',
    dots: ['#facc15', '#fb923c', '#84cc16', '#14b8a6', '#38bdf8', '#ec4899', '#cbd5e1', '#111827'],
  },
  junta: {
    nome: 'Juntas & armação',
    dica: 'Articulações mecânicas',
    dots: ['#334155', '#1f2937', '#475569', '#64748b', '#78716c', '#0f172a', '#94a3b8', '#44403c'],
  },
  emissivo: {
    nome: 'Brilho emissivo',
    dica: 'Olhos, núcleo e energia',
    dots: ['#38bdf8', '#22c55e', '#facc15', '#f97316', '#ef4444', '#a855f7', '#06b6d4', '#ffffff'],
  },
};

const MODE_LABELS: Readonly<Record<PaletteMode, string>> = { por_peca: 'Por peça', unica: 'Cor única' };
const FINISH_LABELS: Readonly<Record<Finish, string>> = { fosco: 'Fosco', acetinado: 'Acetinado', metalico: 'Metálico' };
const FINISH_ART_KEY: Readonly<Record<Finish, string>> = { fosco: 'fosco', acetinado: 'tinta', metalico: 'metal' };

const PROPORTION_LABELS: Readonly<Record<ProportionKey, string>> = {
  altura: 'Altura geral',
  pernas: 'Comprimento das pernas',
  tronco: 'Altura do tronco',
  bracos: 'Alcance dos braços',
  cabeca: 'Tamanho da cabeça',
  ombros: 'Largura dos ombros',
  membros: 'Grossura dos membros',
};

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'html') node.innerHTML = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function iconButton(name: Parameters<typeof icon>[0], label: string, onClick: () => void, extra = ''): HTMLButtonElement {
  const button = h('button', {
    type: 'button',
    class: `icon-btn ${extra}`.trim(),
    'aria-label': label,
    title: label,
    html: icon(name, 15),
  });
  button.addEventListener('click', onClick);
  return button;
}

function segmented<T extends string>(
  label: string,
  options: readonly { value: T; label: string }[],
  value: T,
  onPick: (value: T) => void,
): HTMLElement {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map((option) => {
    const selected = option.value === value;
    const button = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(selected),
        tabindex: selected ? '0' : '-1',
        class: selected ? 'on' : '',
      },
      option.label,
    );
    button.addEventListener('click', () => onPick(option.value));
    return button;
  });
  group.addEventListener('keydown', (event) => {
    const index = options.findIndex((o) => o.value === value);
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    if (next) onPick(next.value);
  });
  group.append(...buttons);
  return group;
}

function chipPicker<T extends string>(
  label: string,
  options: readonly { value: T; label: string }[],
  value: T,
  onPick: (value: T) => void,
): HTMLElement {
  const wrap = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': label });
  for (const option of options) {
    const selected = option.value === value;
    const btn = h(
      'button',
      { type: 'button', role: 'radio', 'aria-checked': String(selected), class: `chip${selected ? ' on' : ''}` },
      option.label,
    );
    btn.addEventListener('click', () => onPick(option.value));
    wrap.append(btn);
  }
  return wrap;
}

function visualCardGrid<T extends string>(
  label: string,
  options: readonly { value: T; label: string; art: string }[],
  value: T,
  onPick: (value: T) => void,
  cols: 2 | 3 = 3,
): HTMLElement {
  const grid = h('div', {
    class: `visual-grid${cols === 2 ? ' cols-2' : ''}`,
    role: 'radiogroup',
    'aria-label': label,
  });
  for (const opt of options) {
    const selected = opt.value === value;
    const card = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(selected),
        class: `visual-card${selected ? ' on' : ''}`,
        title: opt.label,
        'data-value': opt.value,
      },
      h('span', { class: 'visual-card-art', html: opt.art }),
      h('span', { class: 'visual-card-label' }, opt.label),
      selected ? h('span', { class: 'visual-check', html: icon('check', 10) }) : '',
    );
    card.addEventListener('click', () => onPick(opt.value));
    grid.append(card);
  }
  return grid;
}

function swatchStrip(palette: Palette): HTMLElement {
  const strip = h('span', { class: 'swatch-strip', 'aria-hidden': 'true' });
  for (const region of ['placa', 'acento', 'junta', 'emissivo'] as const) {
    const chip = h('i');
    chip.style.background = palette[region];
    strip.append(chip);
  }
  return strip;
}

function weaponLabel(model: PartModel): string {
  if (model.categoria === 'nenhuma') return MOTIFS[model.familia].nome;
  const variant = model.variante ? ` · ${model.variante}` : '';
  return `${WEAPON_SPECS[model.categoria].label}${variant}`;
}

export interface AnimationControls {
  readonly getAnimation: () => AnimationId;
  readonly setAnimation: (id: AnimationId) => void;
  readonly getAnimEngine?: () => AnimationEngine;
  readonly setAnimEngine?: (engine: AnimationEngine) => void;
  readonly getAvailableAnimations: () => readonly AnimationOption[];
  readonly getSpeed: () => number;
  readonly setSpeed: (speed: number) => void;
  readonly getWind: () => number;
  readonly setWind: (wind: number) => void;
  readonly getShowSkeleton: () => boolean;
  readonly setShowSkeleton: (on: boolean) => void;
  readonly getSelfCollision: () => boolean;
  readonly setSelfCollision: (on: boolean) => void;
  readonly getTurntable: () => boolean;
  readonly setTurntable: (on: boolean) => void;
  readonly getSoundEnabled: () => boolean;
  readonly setSoundEnabled: (on: boolean) => void;
  readonly rigStats: () => RigStats | null;
  readonly getShader?: () => RenderStyle;
  readonly setShader?: (style: RenderStyle) => void;
  readonly focusPart?: (target: FocusTarget, region?: MaterialRegion) => void;
  readonly exportPartGlb?: (slot: SlotId) => void;
  readonly exportDropGlb?: (drop: CombatDropResult) => void;
  readonly openTechHud?: () => void;
  readonly onResetAll?: () => void;
  readonly getDismantleSnapshot?: () => DismantleSnapshot | null;
  readonly dismantlePart?: (id: DismantlePartId) => boolean;
  readonly reattachPart?: (id: DismantlePartId) => boolean;
  readonly toggleDismantlePart?: (id: DismantlePartId) => 'detaching' | 'reattaching' | 'noop';
  readonly dismantleAll?: () => number;
  readonly reattachAll?: () => number;
  readonly getDismantlePickMode?: () => boolean;
  readonly setDismantlePickMode?: (on: boolean) => void;
  readonly sound?: SoundEngine;
}

export interface Panel {
  readonly render: () => void;
  readonly setTab: (tab: TabId, sectionId?: string) => void;
  readonly getTab: () => TabId;
  readonly resetUiState: () => void;
}

export function createPanel(
  host: HTMLElement,
  studio: Studio,
  toast: (message: string) => void,
  animControls?: AnimationControls,
): Panel {
  let tab: TabId = 'modelos';
  let modelFilter: ModelFilterId = 'todos';
  let activeArmSlot: 'bracoDireito' | 'bracoEsquerdo' = 'bracoDireito';
  let activeSecondaryWeaponSlot: 'acessorio' | 'cabeca' = 'acessorio';
  const DEFAULT_OPEN_SECTIONS = [
    'corpo-plano',
    'corpo-locomocao',
    'corpo-cauda',
    'cabeca-cranio',
    'cabeca-olhos',
    'armas-modo',
    'armas-mao',
    'pintura-cores',
    'pintura-padrao',
    'pintura-pbr',
    'pintura-vfx',
    'anim-acoes',
    'anim-fisica',
    'sistema-peso',
    'sistema-energia',
    'sistema-desmontagem',
    'sistema-combate',
  ] as const;
  const open = new Set<string>(DEFAULT_OPEN_SECTIONS);
  let paintTarget: LootSlotId | 'robo' = 'robo';
  let pbrRegion: PbrRegionScope = 'todas';
  let quiet = false;
  let lastDrop: CombatDropResult | null = null;
  let dropCounter = 1;

  const badgeEl = host.querySelector<HTMLElement>('#panel-badge');
  if (badgeEl) badgeEl.innerHTML = icon('sliders', 17);

  const tabBar = host.querySelector<HTMLElement>('#tab-bar') ?? h('nav', { class: 'tab-bar', role: 'tablist' });
  const body = host.querySelector<HTMLElement>('#panel-body') ?? h('div', { class: 'panel-body', role: 'tabpanel' });
  const robotName =
    host.querySelector<HTMLInputElement>('#robot-name') ??
    h('input', { class: 'name-input', 'aria-label': 'Nome do robô', maxlength: '42', spellcheck: 'false' });
  const resetAllBtn = host.querySelector<HTMLButtonElement>('#btn-reset-all');

  robotName.addEventListener('change', () => run({ type: 'robo.nome', nome: robotName.value }));
  resetAllBtn?.addEventListener('click', () => {
    if (animControls?.onResetAll) {
      animControls.onResetAll();
    } else {
      resetUiState();
      run({ type: 'robo.restaurar' });
      toast('Robô e ajustes restaurados ao padrão.');
    }
  });

  const sound = animControls?.sound;

  function inferFocusTarget(
    command: StudioCommand,
  ): { readonly target: FocusTarget; readonly region?: MaterialRegion } | null {
    const slotTarget = (slot?: SlotId): FocusTarget => {
      if (!slot) return 'robo';
      return slot === 'acessorio' ? 'dorso' : slot;
    };
    const pbrFocusRegion = (regiao?: PbrRegionScope): MaterialRegion | undefined =>
      regiao && regiao !== 'todas' ? regiao : undefined;

    switch (command.type) {
      case 'personalizacao.definir': {
        const p = command.patch;
        if (p.cabeca) return { target: 'cabeca' };
        if (p.bracoDireito) return { target: 'bracoDireito' };
        if (p.bracoEsquerdo) return { target: 'bracoEsquerdo' };
        if (p.pernas) return { target: 'pernas' };
        if (p.cauda) return { target: 'cauda' };
        if (p.asas) return { target: 'asas' };
        if (p.dorso) return { target: 'dorso' };
        if (p.tronco) return { target: 'tronco' };
        return null;
      }
      case 'proporcao.definir': {
        const k = command.chave;
        if (k === 'cabeca') return { target: 'cabeca' };
        if (k === 'tronco' || k === 'ombros') return { target: 'tronco' };
        if (k === 'bracos') return { target: 'bracos' };
        if (k === 'pernas') return { target: 'pernas' };
        if (k === 'altura' || k === 'membros') return { target: 'robo' };
        return null;
      }
      case 'peca.trocar':
      case 'peca.sortear':
      case 'peca.raridade':
      case 'peca.travar':
      case 'dano.alternar':
        return { target: slotTarget(command.slot) };
      case 'peca.equiparReceita':
        return { target: slotTarget(command.peca.encaixe) };
      case 'dano.limpar':
        return { target: 'robo' };
      case 'arma.ladoAssinatura':
        return { target: 'bracos' };
      case 'robo.armacao':
        return { target: 'tronco' };
      case 'cores.definir':
      case 'cores.limparRegiao':
        return { target: slotTarget(command.slot), region: command.regiao };
      case 'cores.limpar':
        return { target: slotTarget(command.slot) };
      case 'cores.paleta':
      case 'cores.modo':
      case 'cores.sortear':
      case 'acabamento.definir':
      case 'pintura.padrao':
        return { target: 'robo', region: 'placa' };
      case 'emblema.definir':
        return { target: 'tronco' };
      case 'pbr.definir':
      case 'pbr.preset':
      case 'pbr.imagem':
      case 'pbr.limpar': {
        const t = slotTarget(command.slot);
        const r = pbrFocusRegion(command.regiao);
        if (t === 'robo') return { target: 'robo', region: r ?? 'placa' };
        return r ? { target: t, region: r } : { target: t };
      }
      case 'vfx.definir':
        return {
          target: command.canal === 'jatos' ? 'dorso' : command.canal === 'armas' ? 'bracos' : 'pernas',
        };
      case 'vfx.padrao':
      case 'proporcao.padrao':
      case 'proporcao.sortear':
      case 'personalizacao.padrao':
      case 'robo.restaurar':
      case 'robo.gerarAleatorio':
      case 'personalizacao.preset':
      case 'robo.familia':
        return { target: 'robo' };
      default:
        return null;
    }
  }

  function run(command: StudioCommand, options?: DispatchOptions): void {
    const eventsBefore = sound?.getState().eventCount ?? 0;
    const result = studio.dispatch(command, options);
    if (!result.ok && result.message) {
      toast(result.message);
      return;
    }
    const focus = inferFocusTarget(command);
    if (focus) animControls?.focusPart?.(focus.target, focus.region);
    const eventsAfter = sound?.getState().eventCount ?? 0;
    const viewportPlayedAudio = eventsAfter > eventsBefore;
    if (options?.mergeKey) {
      if (!viewportPlayedAudio) sound?.playSliderTick();
    } else if (command.type === 'personalizacao.preset' || command.type === 'pbr.preset') {
      sound?.playPresetPick();
    } else if (
      command.type === 'peca.trocar' ||
      command.type === 'peca.sortear' ||
      command.type === 'peca.equiparReceita' ||
      command.type === 'robo.familia' ||
      command.type === 'personalizacao.definir'
    ) {
      if (!viewportPlayedAudio) {
        const snapSlot =
          command.type === 'peca.trocar' || command.type === 'peca.sortear'
            ? command.slot
            : command.type === 'peca.equiparReceita'
              ? command.peca.encaixe
              : undefined;
        sound?.playPartSnap(snapSlot);
      }
    } else if (command.type === 'robo.proximaSeed' || command.type === 'robo.gerarAleatorio') {
      sound?.playRandomize();
    } else if (!viewportPlayedAudio) {
      sound?.playUiClick();
    }
  }

  function patchCustom(patch: RobotCustomizationInput, mergeKey?: string): void {
    run({ type: 'personalizacao.definir', patch }, mergeKey ? { mergeKey } : undefined);
  }

  function makeSlider(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    defaultValue: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
    dataAttr?: string,
  ): HTMLElement {
    const output = h('span', { class: 'vc-slider-val' }, format(value));
    const slider = h('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
      'aria-label': label,
      ...(dataAttr ? { 'data-slider': dataAttr } : {}),
    });
    slider.addEventListener('input', () => {
      const next = Number(slider.value);
      quiet = true;
      output.textContent = format(next);
      onChange(next);
      quiet = false;
    });
    slider.addEventListener('change', render);
    const reset = h('button', {
      type: 'button',
      class: 'vc-slider-reset',
      'aria-label': `Restaurar ${label}`,
      title: `Restaurar ${label}`,
      html: icon('reset', 12),
    });
    if (Math.abs(value - defaultValue) < 1e-5) reset.disabled = true;
    reset.addEventListener('click', () => {
      onChange(defaultValue);
      render();
    });
    return h(
      'div',
      { class: 'vc-slider' },
      h(
        'div',
        { class: 'vc-slider-top' },
        h('span', { class: 'vc-slider-label' }, label),
        h('span', { class: 'vc-slider-right' }, output, reset),
      ),
      slider,
    );
  }

  function toggleRow(
    title: string,
    subtitle: string,
    checked: boolean,
    onToggle: (next: boolean) => void,
    testId?: string,
  ): HTMLElement {
    const sw = h('button', {
      type: 'button',
      role: 'switch',
      'aria-checked': String(checked),
      'aria-label': title,
      class: 'switch-btn',
      ...(testId ? { 'data-toggle': testId } : {}),
    });
    sw.addEventListener('click', () => {
      sound?.playUiClick();
      onToggle(!checked);
      render();
    });
    return h(
      'div',
      { class: 'toggle-row' },
      h('div', { class: 'toggle-info' }, h('strong', {}, title), h('small', {}, subtitle)),
      sw,
    );
  }

  function section(id: string, title: string, subtitle: string, content: () => HTMLElement[]): HTMLElement {
    const isOpen = open.has(id);
    const card = h('section', { class: `section${isOpen ? ' open' : ''}`, 'data-section': id });
    const head = h(
      'button',
      { type: 'button', class: 'section-head', 'aria-expanded': String(isOpen) },
      h('span', { class: 'section-title' }, h('strong', {}, title), h('small', {}, subtitle)),
      h('span', { class: 'section-chev', html: icon('chevron', 15) }),
    );
    head.addEventListener('click', () => {
      sound?.playUiClick();
      if (open.has(id)) open.delete(id);
      else open.add(id);
      render();
    });
    card.append(head);
    if (isOpen) card.append(h('div', { class: 'section-body' }, ...content()));
    return card;
  }

  /** Bloco reutilizável para escolher o modelo 3D base, travar, sortear e definir raridade de um slot. */
  function basePartPicker(slot: SlotId, label: string): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const headFamily = state.recipe.pecas.cabeca.familia;
    const recipe = state.recipe.pecas[slot];
    const current = findModel(recipe.modelo);
    const locked = state.travas.has(slot);

    const lockBtn = h(
      'button',
      {
        type: 'button',
        class: `btn sm${locked ? ' primary' : ''}`,
        'aria-pressed': String(locked),
        title: locked ? `Destravar ${label}` : `Travar ${label} ao sortear`,
      },
      h('span', { html: icon(locked ? 'lock' : 'unlock', 13) }),
      locked ? 'Travada' : 'Travar',
    );
    lockBtn.addEventListener('click', () => run({ type: 'peca.travar', slot, travada: !locked }));

    const diceBtn = h(
      'button',
      { type: 'button', class: 'btn sm ghost', title: `Sortear só ${label}` },
      h('span', { html: icon('dice', 13) }),
      'Sortear peça',
    );
    diceBtn.addEventListener('click', () => run({ type: 'peca.sortear', slot }));

    const exportPartBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn sm ghost',
        title: `Exportar apenas ${label} em formato .glb`,
        'data-export-part-slot': slot,
      },
      h('span', { html: icon('download', 13) }),
      '.glb',
    );
    exportPartBtn.addEventListener('click', () => {
      animControls?.exportPartGlb?.(slot);
    });

    const out: HTMLElement[] = [
      h('div', { class: 'row' }, lockBtn, diceBtn, exportPartBtn),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'label' }, 'Raridade da peça'),
        segmented(
          `Raridade ${label}`,
          RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] })),
          recipe.raridade,
          (raridade) => run({ type: 'peca.raridade', slot, raridade }),
        ),
      ),
    ];

    if (current && current.categoria !== 'nenhuma') {
      const spec = WEAPON_SPECS[current.categoria];
      out.push(h('p', { class: 'hint' }, `${weaponLabel(current)} · Alcance ${spec.range[0]}–${spec.range[1]} · ${spec.gridRule}`));
    }

    const grid = h('div', { class: 'part-thumb-grid', role: 'radiogroup', 'aria-label': `Modelos de ${label}` });
    for (const model of modelsFor(slot)) {
      const selected = model.id === recipe.modelo;
      const img = h('img', { alt: '', width: '96', height: '96' });
      partThumb(img, model, state.recipe.chassi, partPalette(robot.appearance, slot, model.familia, headFamily));
      const card = h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(selected),
          class: `part-thumb-card${selected ? ' on' : ''}`,
          title: `${model.nome} · ${weaponLabel(model)}`,
        },
        img,
        h('span', {}, model.nome),
        selected ? h('span', { class: 'visual-check', html: icon('check', 10) }) : '',
      );
      card.addEventListener('click', () => run({ type: 'peca.trocar', slot, modelo: model.id }));
      grid.append(card);
    }
    out.push(grid);
    return out;
  }

  // ---------- 1. MODELOS ----------
  function renderModelos(): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const families = state.recipe.pecas;
    const currentPlan = robot.appearance.personalizacao.tronco.plano;

    const totalCount = ARCHETYPE_PRESETS.length + VISUAL_FAMILIES.length;
    const matchingPresets = ARCHETYPE_PRESETS.filter(
      (p) => modelFilter === 'todos' || PRESET_FILTER[p.id] === modelFilter,
    );
    const matchingFamilies = VISUAL_FAMILIES.filter(
      () => modelFilter === 'todos' || modelFilter === 'classicos',
    );
    const visibleCount = matchingPresets.length + matchingFamilies.length;

    const filterRow = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Filtrar modelos prontos' });
    for (const f of MODEL_FILTERS) {
      const active = f.id === modelFilter;
      const btn = h(
        'button',
        { type: 'button', role: 'radio', 'aria-checked': String(active), class: `chip${active ? ' on' : ''}` },
        f.label,
      );
      btn.addEventListener('click', () => {
        sound?.playUiClick();
        modelFilter = f.id;
        render();
      });
      filterRow.append(btn);
    }

    const presetGrid = h('div', { class: 'preset-grid', role: 'radiogroup', 'aria-label': 'Modelos prontos' });
    for (const preset of matchingPresets) {
      const selected = state.recipe.nome === preset.nome;
      const img = h('img', { class: 'preset-thumb', alt: '', width: '160', height: '120' });
      presetThumb(img, preset);
      const card = h(
        'button',
        {
          type: 'button',
          class: `preset-card${selected ? ' on' : ''}`,
          role: 'radio',
          'aria-checked': String(selected),
          title: preset.subtitulo,
        },
        img,
        selected ? h('span', { class: 'visual-check', html: icon('check', 10) }) : '',
        h('span', { class: 'preset-meta' }, h('strong', {}, preset.nome), h('small', {}, preset.subtitulo)),
      );
      card.addEventListener('click', () => {
        run({ type: 'personalizacao.preset', id: preset.id });
        toast(`Modelo carregado: ${preset.nome}`);
      });
      presetGrid.append(card);
    }

    for (const familia of matchingFamilies) {
      const m = MOTIFS[familia];
      const selected =
        currentPlan === 'humanoide' &&
        !ARCHETYPE_PRESETS.some((p) => p.nome === state.recipe.nome) &&
        SLOT_IDS.every((slot) => families[slot].familia === familia);
      const img = h('img', { class: 'preset-thumb', alt: '', width: '160', height: '120' });
      familyThumb(img, familia);
      const card = h(
        'button',
        {
          type: 'button',
          class: `preset-card${selected ? ' on' : ''}`,
          role: 'radio',
          'aria-checked': String(selected),
          title: m.inspiracao,
        },
        img,
        selected ? h('span', { class: 'visual-check', html: icon('check', 10) }) : '',
        h('span', { class: 'preset-meta' }, h('strong', {}, m.nome), h('small', {}, m.inspiracao)),
      );
      card.addEventListener('click', () => {
        run({ type: 'robo.familia', familia });
        toast(`Família clássica: ${m.nome}`);
      });
      presetGrid.append(card);
    }

    const seed = h('input', {
      class: 'seed-input',
      value: state.seed,
      'aria-label': 'Seed determinística',
      spellcheck: 'false',
    });
    const roll = h('button', { type: 'button', class: 'btn sm' }, 'Gerar');
    roll.addEventListener('click', () => run({ type: 'robo.gerarAleatorio', seed: seed.value }));
    seed.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run({ type: 'robo.gerarAleatorio', seed: seed.value });
    });
    const next = h('button', { type: 'button', class: 'btn sm ghost' }, 'Próxima');
    next.addEventListener('click', () => run({ type: 'robo.gerarAleatorio', seed: generateRandomEntropySeed('rc') }));

    const favorites = listFavorites();
    const saveFavBtn = h(
      'button',
      { type: 'button', class: 'btn sm primary', 'data-act': 'save-favorite' },
      h('span', { html: icon('check', 13) }),
      'Salvar robô nos favoritos',
    );
    saveFavBtn.addEventListener('click', () => {
      const saved = saveFavorite(state.recipe);
      if (saved) {
        open.add('modelos-favoritos');
        toast(`Favorito salvo: ${saved.nome}`);
        render();
      } else {
        toast('Armazenamento local indisponível.');
      }
    });

    const favContent = (): HTMLElement[] => {
      const items: HTMLElement[] = [h('div', { class: 'row' }, saveFavBtn)];
      if (favorites.length === 0) {
        items.push(h('p', { class: 'hint' }, 'Nenhum favorito salvo neste navegador ainda.'));
      } else {
        const list = h('div', { class: 'fav-list' });
        for (const fav of favorites) {
          const loadBtn = h('button', { type: 'button', class: 'btn sm', 'data-fav-load': fav.id }, 'Abrir');
          loadBtn.addEventListener('click', () => {
            run({ type: 'receita.carregar', json: fav.json });
            toast(`Favorito carregado: ${fav.nome}`);
          });
          const delBtn = iconButton('trash', `Excluir favorito ${fav.nome}`, () => {
            deleteFavorite(fav.id);
            toast(`Favorito removido: ${fav.nome}`);
            render();
          });
          const savedLabel = new Date(fav.salvoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
          list.append(
            h(
              'div',
              { class: 'fav-item' },
              h('div', { class: 'fav-meta' }, h('strong', {}, fav.nome), h('small', { class: 'mono' }, `Salvo em ${savedLabel}`)),
              h('div', { class: 'fav-actions' }, loadBtn, delBtn),
            ),
          );
        }
        items.push(list);
      }
      return items;
    };

    return [
      h(
        'div',
        { class: 'field' },
        h(
          'div',
          { class: 'field-head' },
          h('span', { class: 'label' }, 'Modelos prontos'),
          h('span', { class: 'hint mono' }, `${visibleCount} de ${totalCount}`),
        ),
        filterRow,
        presetGrid,
      ),
      section(
        'modelos-favoritos',
        'Favoritos no navegador',
        favorites.length > 0 ? `${favorites.length} robô(s) salvo(s)` : 'Salve suas receitas favoritas',
        favContent,
      ),
      section('modelos-seed', 'Seed determinística', `Código atual #${state.seed}`, () => [
        h('div', { class: 'seed-row' }, seed, roll, next),
        h('p', { class: 'hint' }, 'A mesma seed sempre recria o mesmo robô. Peças travadas permanecem fixas ao sortear.'),
      ]),
    ];
  }

  // ---------- 2. CORPO (Plano & Chassi, Tronco, Locomoção, Dorso, Asas, Cauda & Proporções) ----------
  function renderCorpo(): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const appearance = robot.appearance;
    const custom = appearance.personalizacao;
    const tr = custom.tronco;

    const planContent = (): HTMLElement[] => {
      const items: HTMLElement[] = [
        visualCardGrid<BodyPlan>(
          'Plano corporal',
          BODY_PLANS.map((p) => ({ value: p, label: BODY_PLAN_LABELS[p], art: bodyPlanArt(p) })),
          tr.plano,
          (plano) => patchCustom({ tronco: { plano } }),
        ),
      ];
      if (tr.plano === 'centopeia' || custom.pernas.locomocao === 'centopeia') {
        items.push(
          makeSlider(
            'Segmentos da coluna',
            tr.segmentosColuna,
            3,
            7,
            1,
            5,
            (v) => `${Math.round(v)} pares`,
            (v) => patchCustom({ tronco: { segmentosColuna: Math.round(v) } }, 'spine-segs'),
          ),
        );
      }
      items.push(
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Armação (Chassi)'),
          segmented(
            'Armação',
            CHASSIS_IDS.map((id) => ({ value: id, label: CHASSIS[id].label.replace('Armação ', '') })),
            state.recipe.chassi,
            (chassi: ChassisId) => run({ type: 'robo.armacao', chassi }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Blindagem do chassi'),
          visualCardGrid<ArmorTier>(
            'Blindagem do chassi',
            ARMOR_TIERS.map((tier) => ({ value: tier, label: ARMOR_TIER_LABELS[tier], art: armorTierArt(tier) })),
            tr.blindagem,
            (blindagem) => patchCustom({ tronco: { blindagem } }),
            2,
          ),
        ),
      );
      return items;
    };

    const locoContent = (): HTMLElement[] => [
      visualCardGrid<LegLocomotion>(
        'Locomoção das pernas',
        LEG_LOCOMOTIONS.map((l) => ({ value: l, label: LEG_LOCOMOTION_LABELS[l], art: locomotionArt(l) })),
        custom.pernas.locomocao,
        (locomocao) => patchCustom({ pernas: { locomocao } }),
      ),
      h('span', { class: 'label' }, 'Tipo de pé / pata'),
      visualCardGrid<FootType>(
        'Tipo de pé',
        FOOT_TYPES.map((f) => ({ value: f, label: FOOT_TYPE_LABELS[f], art: footArt(f) })),
        custom.pernas.pe,
        (pe) => patchCustom({ pernas: { pe } }),
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'label' }, 'Quantidade de dedos nos pés'),
        segmented(
          'Dedos',
          (['2', '3', '4', '5'] as const).map((d) => ({ value: d, label: `${d} dedos` })),
          String(custom.pernas.dedos),
          (d) => patchCustom({ pernas: { dedos: Number(d) as 2 | 3 | 4 | 5 } }),
        ),
      ),
      makeSlider(
        'Tamanho das garras',
        custom.pernas.tamanhoGarra,
        0.6,
        1.6,
        0.05,
        1,
        (v) => `${Math.round(v * 100)}%`,
        (v) => patchCustom({ pernas: { tamanhoGarra: v } }, 'leg-claw'),
      ),
    ];

    const propRows = PROPORTION_KEYS.map((key) => {
      const [min, max] = PROPORTION_RANGE[key];
      return makeSlider(
        PROPORTION_LABELS[key],
        appearance.proporcoes[key],
        min,
        max,
        0.01,
        1,
        (v) => `${Math.round(v * 100)}%`,
        (v) => run({ type: 'proporcao.definir', chave: key, valor: v }, { mergeKey: `proporcao:${key}` }),
      );
    });

    const randomizeProps = h('button', { type: 'button', class: 'btn sm' }, h('span', { html: icon('dice', 14) }), 'Sortear proporções');
    randomizeProps.addEventListener('click', () => run({ type: 'proporcao.sortear' }));
    const resetProps = h('button', { type: 'button', class: 'btn sm ghost' }, 'Tudo em 100%');
    resetProps.addEventListener('click', () => run({ type: 'proporcao.padrao' }));

    const chassisShort = CHASSIS[state.recipe.chassi].label.replace('Armação ', '');

    return [
      section(
        'corpo-plano',
        'Plano corporal & Chassi',
        `${BODY_PLAN_LABELS[tr.plano]} · ${chassisShort} · ${ARMOR_TIER_LABELS[tr.blindagem]}`,
        planContent,
      ),
      section(
        'corpo-tronco',
        'Tronco, Ombros & Postura',
        `Largura ${Math.round(tr.largura * 100)}% · Ombros ${Math.round(tr.aberturaOmbros * 100)}%`,
        () => [
          makeSlider('Largura do tronco', tr.largura, 0.45, 1.6, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { largura: v } }, 'tr-w')),
          makeSlider('Abertura dos ombros', tr.aberturaOmbros, 0.42, 1.5, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { aberturaOmbros: v } }, 'tr-sh')),
          makeSlider('Ângulo dos ombros', tr.anguloOmbros, -20, 35, 1, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`, (v) => patchCustom({ tronco: { anguloOmbros: v } }, 'tr-ang')),
          makeSlider('Altura dos ombros', tr.alturaOmbros, -0.12, 0.12, 0.01, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`, (v) => patchCustom({ tronco: { alturaOmbros: v } }, 'tr-hy')),
          makeSlider('Profundidade', tr.profundidade, 0.55, 1.65, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { profundidade: v } }, 'tr-d')),
          makeSlider('Inclinação da postura', tr.postura, -10, 45, 1, 0, (v) => `${Math.round(v)}°`, (v) => patchCustom({ tronco: { postura: v } }, 'tr-pos')),
          makeSlider('Abertura dos quadris', tr.aberturaQuadris, 0.55, 1.45, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { aberturaQuadris: v } }, 'tr-hip')),
        ],
      ),
      section(
        'corpo-peca-tronco',
        'Modelo 3D do tronco',
        findModel(state.recipe.pecas.tronco.modelo)?.nome ?? state.recipe.pecas.tronco.modelo,
        () => basePartPicker('tronco', 'Tronco'),
      ),
      section(
        'corpo-locomocao',
        'Locomoção & Pés',
        `${LEG_LOCOMOTION_LABELS[custom.pernas.locomocao]} · ${FOOT_TYPE_LABELS[custom.pernas.pe]}`,
        locoContent,
      ),
      section(
        'corpo-peca-pernas',
        'Modelo 3D das pernas',
        findModel(state.recipe.pecas.pernaDireita.modelo)?.nome ?? state.recipe.pecas.pernaDireita.modelo,
        () => basePartPicker('pernaDireita', 'Pernas'),
      ),
      section(
        'corpo-dorso',
        'Dorso, Mochila & Capa',
        `${BACK_POD_LABELS[custom.dorso.tipo]} · ${Math.round(custom.dorso.escala * 100)}%`,
        () => [
          visualCardGrid<BackPodType>(
            'Equipamento dorsal',
            BACK_POD_TYPES.map((b) => ({ value: b, label: BACK_POD_LABELS[b], art: backPodArt(b) })),
            custom.dorso.tipo,
            (tipo) => patchCustom({ dorso: { tipo } }),
          ),
          makeSlider(
            'Tamanho dorsal',
            custom.dorso.escala,
            0.72,
            1.38,
            0.02,
            1,
            (v) => `${Math.round(v * 100)}%`,
            (v) => patchCustom({ dorso: { escala: v } }, 'pod-scale'),
            'dorso-scale',
          ),
          makeSlider(
            'Altura no dorso',
            custom.dorso.altura,
            -0.1,
            0.16,
            0.01,
            0,
            (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`,
            (v) => patchCustom({ dorso: { altura: v } }, 'pod-height'),
            'dorso-height',
          ),
          makeSlider(
            'Profundidade dorsal',
            custom.dorso.profundidade,
            -0.1,
            0.08,
            0.01,
            0,
            (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`,
            (v) => patchCustom({ dorso: { profundidade: v } }, 'pod-depth'),
            'dorso-depth',
          ),
          makeSlider(
            'Abertura / Espaçamento',
            custom.dorso.abertura,
            0.75,
            1.45,
            0.02,
            1,
            (v) => `${Math.round(v * 100)}%`,
            (v) => patchCustom({ dorso: { abertura: v } }, 'pod-spread'),
            'dorso-spread',
          ),
          makeSlider(
            'Elevação / Inclinação',
            custom.dorso.inclinacao,
            -25,
            35,
            1,
            0,
            (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`,
            (v) => patchCustom({ dorso: { inclinacao: v } }, 'pod-pitch'),
            'dorso-pitch',
          ),
          h(
            'p',
            { class: 'hint' },
            'Limites proporcionais seguros mantêm canhões, propulsores, capa física (Verlet) e mochilas sempre acoplados ao chassi.',
          ),
        ],
      ),
      section(
        'corpo-peca-dorso',
        'Modelo 3D do dorso',
        findModel(state.recipe.pecas.acessorio.modelo)?.nome ?? state.recipe.pecas.acessorio.modelo,
        () => basePartPicker('acessorio', 'Dorso'),
      ),
      section('corpo-asas', 'Asas dorsais', WING_TYPE_LABELS[custom.asas.tipo], () => [
        visualCardGrid<WingType>(
          'Tipo de asa',
          WING_TYPES.map((w) => ({ value: w, label: WING_TYPE_LABELS[w], art: wingArt(w) })),
          custom.asas.tipo,
          (tipo) => patchCustom({ asas: { tipo } }),
        ),
        makeSlider(
          'Envergadura',
          custom.asas.envergadura,
          0.6,
          1.8,
          0.05,
          1,
          (v) => `${Math.round(v * 100)}%`,
          (v) => patchCustom({ asas: { envergadura: v } }, 'wing-span'),
        ),
        makeSlider(
          'Altura das asas',
          custom.asas.altura,
          -0.1,
          0.14,
          0.01,
          0,
          (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`,
          (v) => patchCustom({ asas: { altura: v } }, 'wing-height'),
          'wing-height',
        ),
        makeSlider(
          'Inclinação das asas',
          custom.asas.inclinacao,
          -25,
          30,
          1,
          0,
          (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`,
          (v) => patchCustom({ asas: { inclinacao: v } }, 'wing-pitch'),
          'wing-pitch',
        ),
      ]),
      section(
        'corpo-cauda',
        'Cauda pélvica',
        `${TAIL_TYPE_LABELS[custom.cauda.tipo]} · ${Math.round(custom.cauda.comprimento * 100)}%`,
        () => [
          visualCardGrid<TailType>(
            'Tipo de cauda',
            TAIL_TYPES.map((t) => ({ value: t, label: TAIL_TYPE_LABELS[t], art: tailArt(t) })),
            custom.cauda.tipo,
            (tipo) => patchCustom({ cauda: { tipo } }),
          ),
          makeSlider(
            'Comprimento da cauda',
            custom.cauda.comprimento,
            0.5,
            1.8,
            0.05,
            1,
            (v) => `${Math.round(v * 100)}%`,
            (v) => patchCustom({ cauda: { comprimento: v } }, 'tail-len'),
          ),
          makeSlider(
            'Curvatura',
            custom.cauda.curva,
            -1,
            1,
            0.05,
            0,
            (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`,
            (v) => patchCustom({ cauda: { curva: v } }, 'tail-cur'),
          ),
          makeSlider(
            'Espessura da cauda',
            custom.cauda.espessura,
            0.7,
            1.4,
            0.05,
            1,
            (v) => `${Math.round(v * 100)}%`,
            (v) => patchCustom({ cauda: { espessura: v } }, 'tail-thick'),
            'tail-thickness',
          ),
        ],
      ),
      section('corpo-proporcoes', 'Proporções globais', 'Altura, membros e escala', () => [
        ...propRows,
        h('div', { class: 'row' }, randomizeProps, resetProps),
      ]),
    ];
  }

  // ---------- 3. CABEÇA (Crânio, Olhos, Boca, Chifres, Orelhas, Crista & Modelo 3D) ----------
  function renderCabeca(): HTMLElement[] {
    const state = studio.state();
    const hd = studio.robot().appearance.personalizacao.cabeca;

    return [
      section('cabeca-cranio', 'Crânio & Proporções', SKULL_SHAPE_LABELS[hd.cranio], () => [
        visualCardGrid<SkullShape>(
          'Forma do crânio',
          SKULL_SHAPES.map((s) => ({ value: s, label: SKULL_SHAPE_LABELS[s], art: headPartArt('cranio', s) })),
          hd.cranio,
          (cranio) => patchCustom({ cabeca: { cranio } }),
        ),
        makeSlider('Largura (X)', hd.escalaX, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaX: v } }, 'hd-sx')),
        makeSlider('Altura (Y)', hd.escalaY, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaY: v } }, 'hd-sy')),
        makeSlider('Profundidade (Z)', hd.escalaZ, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaZ: v } }, 'hd-sz')),
      ]),
      section(
        'cabeca-olhos',
        'Olhos & Visor',
        `${EYE_SHAPE_LABELS[hd.olhosForma]} · ${hd.olhosQtd === 'padrao' ? 'Padrão' : `${hd.olhosQtd} olho(s)`}`,
        () => [
          visualCardGrid<EyeShape>(
            'Tipo de olho',
            EYE_SHAPES.map((s) => ({ value: s, label: EYE_SHAPE_LABELS[s], art: headPartArt('olho', s) })),
            hd.olhosForma,
            (olhosForma) => patchCustom({ cabeca: { olhosForma } }),
          ),
          h(
            'div',
            { class: 'field' },
            h('span', { class: 'label' }, 'Quantidade de olhos (0 a 8)'),
            chipPicker<EyeCountOption>(
              'Quantidade de olhos',
              EYE_COUNTS.map((c) => ({ value: c, label: c === 'padrao' ? 'Padrão' : c })),
              hd.olhosQtd,
              (olhosQtd) => patchCustom({ cabeca: { olhosQtd } }),
            ),
          ),
          makeSlider('Tamanho do olho', hd.olhosTamanho, 0.55, 1.65, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { olhosTamanho: v } }, 'hd-es')),
          makeSlider('Separação', hd.olhosAbertura, 0.55, 1.5, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { olhosAbertura: v } }, 'hd-ep')),
        ],
      ),
      section('cabeca-boca', 'Boca, Bico & Quelíceras', MOUTH_TYPE_LABELS[hd.boca], () => [
        visualCardGrid<MouthType>(
          'Boca / Bico',
          MOUTH_TYPES.map((m) => ({ value: m, label: MOUTH_TYPE_LABELS[m], art: headPartArt('boca', m) })),
          hd.boca,
          (boca) => patchCustom({ cabeca: { boca } }),
        ),
      ]),
      section('cabeca-chifres', 'Chifres & Galhada', HORN_TYPE_LABELS[hd.chifre], () => [
        visualCardGrid<HornType>(
          'Chifres',
          HORN_TYPES.map((k) => ({ value: k, label: HORN_TYPE_LABELS[k], art: headPartArt('chifre', k) })),
          hd.chifre,
          (chifre) => patchCustom({ cabeca: { chifre } }),
        ),
        makeSlider('Tamanho do chifre', hd.chifreTamanho, 0.5, 1.8, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { chifreTamanho: v } }, 'hd-hs')),
      ]),
      section('cabeca-orelhas', 'Orelhas & Antenas', EAR_TYPE_LABELS[hd.orelha], () => [
        visualCardGrid<EarType>(
          'Orelhas e antenas',
          EAR_TYPES.map((e) => ({ value: e, label: EAR_TYPE_LABELS[e], art: headPartArt('orelha', e) })),
          hd.orelha,
          (orelha) => patchCustom({ cabeca: { orelha } }),
        ),
      ]),
      section('cabeca-crista', 'Crista, Coroa & Espinhos', CREST_TYPE_LABELS[hd.crista], () => [
        visualCardGrid<CrestType>(
          'Crista',
          CREST_TYPES.map((c) => ({ value: c, label: CREST_TYPE_LABELS[c], art: headPartArt('crista', c) })),
          hd.crista,
          (crista) => patchCustom({ cabeca: { crista } }),
        ),
      ]),
      section(
        'cabeca-modelo',
        'Modelo 3D base da cabeça',
        findModel(state.recipe.pecas.cabeca.modelo)?.nome ?? state.recipe.pecas.cabeca.modelo,
        () => basePartPicker('cabeca', 'Cabeça'),
      ),
    ];
  }

  // ---------- 4. ARMAS & BRAÇOS ----------
  function renderArmas(): HTMLElement[] {
    const state = studio.state();
    const custom = studio.robot().appearance.personalizacao;
    const armCfg = activeArmSlot === 'bracoDireito' ? custom.bracoDireito : custom.bracoEsquerdo;
    const otherSlot = activeArmSlot === 'bracoDireito' ? 'bracoEsquerdo' : 'bracoDireito';
    const slotLabel = SLOT_LABELS[activeArmSlot];

    const switcher = segmented<'bracoDireito' | 'bracoEsquerdo'>(
      'Braço selecionado',
      [
        { value: 'bracoDireito', label: `Direito · ${ARM_MODE_LABELS[custom.bracoDireito.modo]}` },
        { value: 'bracoEsquerdo', label: `Esquerdo · ${ARM_MODE_LABELS[custom.bracoEsquerdo.modo]}` },
      ],
      activeArmSlot,
      (next) => {
        sound?.playUiClick();
        activeArmSlot = next;
        animControls?.focusPart?.(next);
        render();
      },
    );

    const mirrorBtn = h('button', { type: 'button', class: 'btn sm ghost' }, 'Espelhar no outro braço');
    mirrorBtn.addEventListener('click', () => {
      patchCustom({ [otherSlot]: { ...armCfg } });
      toast(`Configuração copiada para o ${SLOT_LABELS[otherSlot].toLowerCase()}.`);
    });

    const signatureSide = studio.robot().appearance.ladoArmaAssinatura;
    const signatureSwitcher = h(
      'div',
      { class: 'field' },
      h('span', { class: 'label' }, 'Lado da arma de assinatura (espelha braços)'),
      segmented<SignatureArmSide>(
        'Lado da arma de assinatura',
        [
          { value: 'direito', label: 'Braço direito' },
          { value: 'esquerdo', label: 'Braço esquerdo' },
        ],
        signatureSide,
        (lado) => {
          run({ type: 'arma.ladoAssinatura', lado });
          toast(`Arma de assinatura no braço ${lado}.`);
        },
      ),
    );

    const sections: HTMLElement[] = [
      h('div', { class: 'field' }, switcher),
      signatureSwitcher,
      section('armas-modo', `Modo & Arma (${slotLabel})`, ARM_MODE_LABELS[armCfg.modo], () => [
        visualCardGrid<ArmMode>(
          `Modo ${slotLabel}`,
          ARM_MODES.map((m) => ({ value: m, label: ARM_MODE_LABELS[m], art: armModeArt(m) })),
          armCfg.modo,
          (modo) => patchCustom({ [activeArmSlot]: { modo } }),
        ),
        makeSlider(
          'Comprimento do braço',
          armCfg.comprimento,
          0.65,
          1.6,
          0.02,
          1,
          (v) => `${Math.round(v * 100)}%`,
          (v) => patchCustom({ [activeArmSlot]: { comprimento: v } }, `arm-len:${activeArmSlot}`),
        ),
        makeSlider(
          'Grossura do braço',
          armCfg.grossura,
          0.65,
          1.45,
          0.02,
          1,
          (v) => `${Math.round(v * 100)}%`,
          (v) => patchCustom({ [activeArmSlot]: { grossura: v } }, `arm-th:${activeArmSlot}`),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Disposição da arma / escudo'),
          chipPicker<WeaponLayout>(
            `Disposição da arma (${slotLabel})`,
            WEAPON_LAYOUTS.map((l) => ({ value: l, label: WEAPON_LAYOUT_LABELS[l] })),
            armCfg.disposicaoArma,
            (disposicaoArma) => patchCustom({ [activeArmSlot]: { disposicaoArma } }),
          ),
        ),
        makeSlider(
          'Tamanho da arma / acessório',
          armCfg.escalaArma,
          0.72,
          1.38,
          0.02,
          1,
          (v) => `${Math.round(v * 100)}%`,
          (v) => patchCustom({ [activeArmSlot]: { escalaArma: v } }, `arm-wscale:${activeArmSlot}`),
          `arm-weapon-scale-${activeArmSlot}`,
        ),
        makeSlider(
          'Posição no antebraço',
          armCfg.deslocamentoArma,
          -0.08,
          0.1,
          0.01,
          0,
          (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`,
          (v) => patchCustom({ [activeArmSlot]: { deslocamentoArma: v } }, `arm-woff:${activeArmSlot}`),
          `arm-weapon-offset-${activeArmSlot}`,
        ),
        makeSlider(
          'Ângulo da arma',
          armCfg.anguloArma,
          -35,
          35,
          1,
          0,
          (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`,
          (v) => patchCustom({ [activeArmSlot]: { anguloArma: v } }, `arm-wang:${activeArmSlot}`),
          `arm-weapon-angle-${activeArmSlot}`,
        ),
        h('div', { class: 'row' }, mirrorBtn),
      ]),
    ];

    if (armCfg.modo === 'padrao' || armCfg.modo === 'membro') {
      sections.push(
        section('armas-mao', `Mão / Garra (${slotLabel})`, HAND_TYPE_LABELS[armCfg.mao], () => [
          visualCardGrid<HandType>(
            `Tipo de mão (${slotLabel})`,
            HAND_TYPES.map((t) => ({ value: t, label: HAND_TYPE_LABELS[t], art: handArt(t) })),
            armCfg.mao,
            (mao) => patchCustom({ [activeArmSlot]: { mao } }),
          ),
        ]),
      );
    }

    const secSlotLabel = activeSecondaryWeaponSlot === 'acessorio' ? 'Dorso' : 'Cabeça';
    const secModelName =
      findModel(state.recipe.pecas[activeSecondaryWeaponSlot].modelo)?.nome ??
      state.recipe.pecas[activeSecondaryWeaponSlot].modelo;

    sections.push(
      section(
        'armas-modelo',
        `Modelo 3D base (${slotLabel})`,
        findModel(state.recipe.pecas[activeArmSlot].modelo)?.nome ?? state.recipe.pecas[activeArmSlot].modelo,
        () => basePartPicker(activeArmSlot, slotLabel),
      ),
      section(
        'armas-secundarias',
        'Armamento Dorsal & Cefálico',
        `${secSlotLabel} · ${secModelName}`,
        () => [
          segmented<'acessorio' | 'cabeca'>(
            'Encaixe secundário',
            [
              { value: 'acessorio', label: 'Dorso (Mochila / Canhões)' },
              { value: 'cabeca', label: 'Cabeça (Capacete / Mira)' },
            ],
            activeSecondaryWeaponSlot,
            (next) => {
              sound?.playUiClick();
              activeSecondaryWeaponSlot = next;
              animControls?.focusPart?.(next === 'acessorio' ? 'dorso' : 'cabeca');
              render();
            },
          ),
          ...basePartPicker(activeSecondaryWeaponSlot, secSlotLabel),
        ],
      ),
    );

    return sections;
  }

  // ---------- 5. PINTURA & MATERIAIS PBR ----------
  function renderPintura(): HTMLElement[] {
    const robot = studio.robot();
    const appearance = robot.appearance;
    const slotForPreview = paintTarget === 'robo' ? 'tronco' : paintTarget;
    const placed = robot.parts.find((p) => p.slot === slotForPreview);
    const shown: Palette = placed?.palette ?? robot.framePalette;
    const overrides = paintTarget === 'robo' ? appearance.cores : (appearance.coresPorEncaixe[paintTarget] ?? {});
    const slotArg = paintTarget === 'robo' ? {} : { slot: paintTarget };
    const targetLabel = paintTarget === 'robo' ? 'Robô inteiro' : SLOT_LABELS[paintTarget];

    const buildTargetChips = (ariaLabel: string): HTMLElement => {
      const wrap = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': ariaLabel });
      for (const target of ['robo', ...LOOT_SLOT_IDS] as const) {
        const selected = target === paintTarget;
        const hasCustom =
          target !== 'robo' &&
          (appearance.coresPorEncaixe[target] !== undefined || slotHasCustomPbr(appearance.pbr, target));
        const chip = h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(selected),
            class: `chip${selected ? ' on' : ''}`,
          },
          target === 'robo' ? 'Robô inteiro' : `${SLOT_LABELS[target]}${hasCustom ? ' •' : ''}`,
        );
        chip.addEventListener('click', () => {
          sound?.playUiClick();
          paintTarget = target;
          animControls?.focusPart?.(target);
          render();
        });
        wrap.append(chip);
      }
      return wrap;
    };

    const colorChannels = MATERIAL_REGIONS.map((region) => {
      const meta = REGION_LABELS[region];
      const currentHex = shown[region].toUpperCase();
      const picker = h('input', {
        type: 'color',
        value: currentHex.toLowerCase(),
        'aria-label': `Cor de ${meta.nome}`,
      });
      const hexInput = h('input', {
        type: 'text',
        class: 'hex-input',
        value: currentHex,
        maxlength: '7',
        'aria-label': `Hexadecimal de ${meta.nome}`,
      });
      picker.addEventListener('input', () => {
        quiet = true;
        hexInput.value = picker.value.toUpperCase();
        run({ type: 'cores.definir', regiao: region, cor: picker.value, ...slotArg }, { mergeKey: `cor:${paintTarget}:${region}` });
        quiet = false;
      });
      picker.addEventListener('change', render);
      hexInput.addEventListener('change', () => {
        const clean = hexInput.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
          run({ type: 'cores.definir', regiao: region, cor: clean, ...slotArg });
        } else {
          hexInput.value = currentHex;
        }
      });

      const changed = overrides[region] !== undefined;
      const resetBtn = h('button', {
        type: 'button',
        class: 'vc-slider-reset',
        'aria-label': `Voltar ${meta.nome} à cor padrão`,
        title: 'Voltar à cor padrão',
        html: icon('reset', 12),
      });
      if (!changed) resetBtn.disabled = true;
      resetBtn.addEventListener('click', () => run({ type: 'cores.limparRegiao', regiao: region, ...slotArg }));

      const dots = h('div', { class: 'dot-strip', role: 'group', 'aria-label': `Cores rápidas de ${meta.nome}` });
      for (const dotHex of meta.dots) {
        const isCurrent = dotHex.toLowerCase() === currentHex.toLowerCase();
        const dot = h('button', {
          type: 'button',
          class: `color-dot${isCurrent ? ' on' : ''}`,
          title: dotHex.toUpperCase(),
          'aria-label': `${meta.nome} ${dotHex}`,
        });
        dot.style.background = dotHex;
        dot.addEventListener('click', () => run({ type: 'cores.definir', regiao: region, cor: dotHex, ...slotArg }));
        dots.append(dot);
      }

      return h(
        'div',
        { class: 'color-channel' },
        h(
          'div',
          { class: 'color-channel-top' },
          h('strong', {}, meta.nome),
          h('div', { class: 'color-channel-controls' }, h('label', { class: 'color-picker-wrap' }, picker), hexInput, resetBtn),
        ),
        dots,
      );
    });

    const randomizeColors = h('button', { type: 'button', class: 'btn sm' }, h('span', { html: icon('dice', 14) }), 'Cores aleatórias');
    randomizeColors.addEventListener('click', () => run({ type: 'cores.sortear' }));
    const clearColors = h('button', { type: 'button', class: 'btn sm ghost' }, 'Cores de fábrica');
    clearColors.addEventListener('click', () => run({ type: 'cores.limpar', ...slotArg }));

    // PBR
    const previewRegion: MaterialRegion = pbrRegion === 'todas' ? 'placa' : pbrRegion;
    const effectivePbr = resolveEffectivePbr(
      appearance.pbr,
      appearance.acabamento,
      previewRegion,
      paintTarget === 'robo' ? undefined : paintTarget,
    );
    const directLayer: PbrLayerOverride | undefined =
      paintTarget === 'robo' ? appearance.pbr.robo[pbrRegion] : appearance.pbr.porEncaixe[paintTarget]?.[pbrRegion];
    const basePbr = defaultPbrFor(appearance.acabamento, previewRegion);

    const pbrSlider = (
      field: 'rugosidade' | 'metalicidade' | 'brilho' | 'forcaNormal' | 'escalaTextura' | 'desgaste' | 'ferrugem' | 'amassado',
      label: string,
      value: number,
      range: readonly [number, number],
      step: number,
      defaultVal: number,
      format: (v: number) => string,
    ): HTMLElement => {
      const output = h('span', { class: 'vc-slider-val' }, format(value));
      const slider = h('input', {
        type: 'range',
        min: String(range[0]),
        max: String(range[1]),
        step: String(step),
        value: String(value),
        'aria-label': `${label} PBR (${targetLabel})`,
        'data-pbr-slider': field,
      });
      slider.addEventListener('input', () => {
        const next = Number(slider.value);
        quiet = true;
        output.textContent = format(next);
        run(
          { type: 'pbr.definir', ...slotArg, regiao: pbrRegion, patch: { [field]: next } },
          { mergeKey: `pbr:${paintTarget}:${pbrRegion}:${field}` },
        );
        quiet = false;
      });
      slider.addEventListener('change', render);
      const hasOverride = directLayer?.[field] !== undefined;
      const reset = h('button', {
        type: 'button',
        class: 'vc-slider-reset',
        'aria-label': `Restaurar ${label}`,
        title: `Restaurar ${label}`,
        html: icon('reset', 12),
      });
      if (!hasOverride && Math.abs(value - defaultVal) < 1e-4) reset.disabled = true;
      reset.addEventListener('click', () => run({ type: 'pbr.limpar', ...slotArg, regiao: pbrRegion, campo: field }));
      return h(
        'div',
        { class: 'vc-slider' },
        h('div', { class: 'vc-slider-top' }, h('span', { class: 'vc-slider-label' }, label), h('span', { class: 'vc-slider-right' }, output, reset)),
        slider,
      );
    };

    const pbrPresetGrid = h('div', { class: 'pbr-preset-grid', role: 'group', 'aria-label': 'Presets PBR rápidos' });
    for (const preset of PBR_MATERIAL_PRESETS) {
      const isMatch =
        effectivePbr.customRugosidade &&
        effectivePbr.customMetalicidade &&
        Math.abs(effectivePbr.rugosidade - (preset.patch.rugosidade ?? -1)) < 0.02 &&
        Math.abs(effectivePbr.metalicidade - (preset.patch.metalicidade ?? -1)) < 0.02 &&
        Math.abs(effectivePbr.brilho - (preset.patch.brilho ?? -1)) < 0.02;
      const swatch = h('span', { class: 'pbr-preset-swatch', 'aria-hidden': 'true' });
      swatch.style.background = preset.preview.bg;
      const card = h(
        'button',
        {
          type: 'button',
          class: `pbr-preset-card${isMatch ? ' on' : ''}`,
          'data-pbr-preset': preset.id,
          title: preset.dica,
        },
        swatch,
        h('span', { class: 'pbr-preset-text' }, h('strong', {}, preset.nome), h('small', {}, preset.dica)),
      );
      card.addEventListener('click', () => {
        run({ type: 'pbr.preset', ...slotArg, regiao: pbrRegion, presetId: preset.id });
        toast(`PBR "${preset.nome}" aplicado em ${targetLabel}.`);
      });
      pbrPresetGrid.append(card);
    }

    const activeShader = animControls?.getShader?.() ?? 'pbr';
    const shaderNotice: HTMLElement[] = [];
    if (activeShader !== 'pbr' && animControls?.setShader) {
      const switchBtn = h('button', { type: 'button', class: 'btn sm primary' }, 'Usar PBR');
      switchBtn.addEventListener('click', () => {
        animControls.setShader?.('pbr');
        render();
        toast('Shader alterado para PBR Estúdio.');
      });
      shaderNotice.push(h('div', { class: 'pbr-banner' }, h('span', {}, 'Ative PBR Estúdio para ver mapas completos.'), switchBtn));
    }

    const activeWeatherPreset =
      PBR_WEATHERING_PRESETS.find(
        (wp) =>
          Math.abs(effectivePbr.desgaste - wp.desgaste) < 0.04 &&
          Math.abs(effectivePbr.ferrugem - wp.ferrugem) < 0.04 &&
          Math.abs(effectivePbr.amassado - wp.amassado) < 0.04,
      )?.id ?? '';

    const weatheringChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Efeitos de desgaste' });
    for (const wp of PBR_WEATHERING_PRESETS) {
      const btn = h(
        'button',
        { type: 'button', class: `chip${activeWeatherPreset === wp.id ? ' on' : ''}`, 'data-weather-preset': wp.id },
        wp.label,
      );
      btn.addEventListener('click', () => {
        run({
          type: 'pbr.definir',
          ...slotArg,
          regiao: pbrRegion,
          patch: { desgaste: wp.desgaste, ferrugem: wp.ferrugem, amassado: wp.amassado },
        });
        toast(`Desgaste "${wp.label}" aplicado.`);
      });
      weatheringChips.append(btn);
    }

    const clearTargetPbr = h('button', { type: 'button', class: 'btn sm ghost' }, paintTarget === 'robo' ? 'Limpar robô' : `Limpar ${SLOT_LABELS[paintTarget]}`);
    clearTargetPbr.disabled = !directLayer && !(paintTarget !== 'robo' && slotHasCustomPbr(appearance.pbr, paintTarget));
    clearTargetPbr.addEventListener('click', () => {
      run({ type: 'pbr.limpar', ...slotArg, regiao: pbrRegion });
      toast(`Material PBR de ${targetLabel} restaurado.`);
    });

    const clearAllPbr = h('button', { type: 'button', class: 'btn sm ghost' }, 'Resetar todo PBR');
    clearAllPbr.disabled = !hasAnyCustomPbr(appearance.pbr);
    clearAllPbr.addEventListener('click', () => {
      run({ type: 'pbr.limpar' });
      toast('Todos os materiais PBR restaurados.');
    });

    const customImgCount = PBR_MAP_CHANNELS.filter((ch) => Boolean(effectivePbr.imagens[ch])).length;
    const textureChips = chipPicker<PbrTexturePresetId>(
      'Biblioteca de texturas PBR procedurais',
      PBR_TEXTURE_PRESETS.map((id) => ({ value: id, label: PBR_TEXTURE_PRESET_LABELS[id] })),
      effectivePbr.texturaPreset,
      (preset) => {
        if (preset === 'padrao') run({ type: 'pbr.limpar', ...slotArg, regiao: pbrRegion, campo: 'texturaPreset' });
        else run({ type: 'pbr.definir', ...slotArg, regiao: pbrRegion, patch: { texturaPreset: preset } });
        toast(`Textura "${PBR_TEXTURE_PRESET_LABELS[preset]}" aplicada.`);
      },
    );

    const mapGrid = h('div', { class: 'pbr-map-grid' });
    for (const channel of PBR_MAP_CHANNELS) {
      const meta = PBR_MAP_CHANNEL_META[channel];
      const hasCustom = Boolean(effectivePbr.imagens[channel]);
      const directCustom = Boolean(directLayer?.imagens?.[channel]);
      const previewUrl = bakePbrChannelPreviewUrl(
        previewRegion,
        appearance.acabamento,
        shown[previewRegion],
        effectivePbr.texturaPreset,
        channel,
        effectivePbr,
      );
      const thumb = h('img', { class: 'pbr-map-thumb', src: previewUrl, alt: `Prévia ${meta.label}`, width: '40', height: '40' });
      const fileInput = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp',
        class: 'sr-only',
        'aria-label': `Carregar imagem para ${meta.label}`,
        'data-pbr-file': channel,
      });
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const dataUrl = await loadUploadedPbrImage(file, 512);
          run({ type: 'pbr.imagem', ...slotArg, regiao: pbrRegion, canal: channel, dataUrl });
          toast(`Mapa "${meta.shortLabel}" aplicado.`);
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Não foi possível carregar essa imagem PBR.');
        }
      });
      const swapBtn = h(
        'button',
        { type: 'button', class: 'btn sm pbr-map-btn', title: meta.hint, 'data-pbr-swap': channel },
        h('span', { html: icon('image', 13) }),
        'Trocar',
      );
      swapBtn.addEventListener('click', () => fileInput.click());
      const clearBtn = iconButton('trash', `Remover imagem de ${meta.label}`, () => {
        run({ type: 'pbr.imagem', ...slotArg, regiao: pbrRegion, canal: channel, dataUrl: null });
        toast(`Mapa "${meta.shortLabel}" voltou ao procedural.`);
      });
      clearBtn.disabled = !directCustom && !hasCustom;

      mapGrid.append(
        h(
          'div',
          { class: `pbr-map-card${hasCustom ? ' custom' : ''}`, 'data-pbr-channel': channel },
          h(
            'div',
            { class: 'pbr-map-head' },
            thumb,
            h('div', { class: 'pbr-map-meta' }, h('strong', {}, meta.label), h('span', { class: `pbr-map-badge${hasCustom ? ' on' : ''}` }, hasCustom ? 'Personalizada' : 'Procedural')),
          ),
          h('div', { class: 'pbr-map-actions' }, swapBtn, clearBtn, fileInput),
        ),
      );
    }

    const paletteCard = (name: string, palette: Palette, onPick: () => void): HTMLElement => {
      const card = h('button', { type: 'button', class: 'palette-card' }, swatchStrip(palette), h('span', {}, name));
      card.addEventListener('click', onPick);
      return card;
    };

    const pbrSummary = `Rug ${Math.round(effectivePbr.rugosidade * 100)}% · Met ${Math.round(effectivePbr.metalicidade * 100)}% · Bri ${Math.round(effectivePbr.brilho * 100)}%`;

    const chestNumberInput = h('input', {
      type: 'text',
      class: 'seed-input',
      value: appearance.numeroPeito,
      maxlength: '2',
      placeholder: 'Ex: 01, 7B',
      'aria-label': 'Número ou código no peito',
      'data-chest-number': 'true',
      spellcheck: 'false',
    });
    const applyChestNumber = (): void => {
      run({ type: 'emblema.definir', numeroPeito: chestNumberInput.value });
    };
    chestNumberInput.addEventListener('change', applyChestNumber);
    chestNumberInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') applyChestNumber();
    });
    const clearChestNumber = h('button', { type: 'button', class: 'btn sm ghost' }, 'Limpar');
    clearChestNumber.disabled = !appearance.numeroPeito;
    clearChestNumber.addEventListener('click', () => run({ type: 'emblema.definir', numeroPeito: '' }));

    const patternBadgeSummary = `${PAINT_PATTERN_LABELS[appearance.padraoPintura]} · ${DECAL_LABELS[appearance.decalque]}${appearance.numeroPeito ? ` #${appearance.numeroPeito}` : ''}`;

    // ---------- Partículas & VFX customizáveis (Jatos, Armas, Passos) ----------
    const vfx = appearance.vfx;
    const vfxCards: HTMLElement[] = VFX_CHANNELS.map((canal: VfxChannelId) => {
      const cfg = vfx[canal];
      const meta = VFX_STYLE_META[cfg.estilo];
      const chLabel = VFX_CHANNEL_LABELS[canal].label;
      const styleRow = h('div', { class: 'chips vfx-style-chips', role: 'radiogroup', 'aria-label': `Estilo de ${chLabel}` });
      for (const estilo of VFX_STYLES) {
        const active = cfg.estilo === estilo;
        const sMeta = VFX_STYLE_META[estilo];
        const chip = h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(active),
            class: `chip${active ? ' on' : ''}`,
            'data-vfx-channel': canal,
            'data-vfx-style': estilo,
          },
          sMeta.label,
        );
        chip.addEventListener('click', () => run({ type: 'vfx.definir', canal, patch: { estilo } }));
        styleRow.append(chip);
      }

      const colorInput = h('input', {
        type: 'color',
        class: 'vfx-color-input',
        value: cfg.cor ?? meta.primaryHex,
        'aria-label': `Cor personalizada de ${chLabel}`,
        'data-vfx-color': canal,
      });
      colorInput.addEventListener('input', () => {
        run({ type: 'vfx.definir', canal, patch: { cor: colorInput.value } }, { mergeKey: `vfx:${canal}:cor` });
      });

      const clearColorBtn = h('button', { type: 'button', class: 'btn sm ghost' }, 'Auto');
      clearColorBtn.disabled = !cfg.cor;
      clearColorBtn.addEventListener('click', () => {
        run({ type: 'vfx.definir', canal, patch: { limparCor: true } });
      });

      return h(
        'div',
        { class: 'vfx-card', 'data-vfx-card': canal },
        h(
          'div',
          { class: 'vfx-card-head' },
          h('strong', {}, chLabel),
          h('span', { class: 'mono hint' }, `${meta.label} · ${cfg.intensidade.toFixed(1)}×`),
        ),
        styleRow,
        makeSlider(
          `Intensidade (${chLabel})`,
          cfg.intensidade,
          VFX_INTENSITY_RANGE[0],
          VFX_INTENSITY_RANGE[1],
          0.1,
          1,
          (v) => `${v.toFixed(1)}×`,
          (v) => run({ type: 'vfx.definir', canal, patch: { intensidade: v } }, { mergeKey: `vfx:${canal}:int` }),
          `vfx-${canal}-int`,
        ),
        h(
          'div',
          { class: 'vfx-color-row' },
          h('span', { class: 'label' }, 'Cor personalizada'),
          h('div', { class: 'vfx-color-actions' }, colorInput, clearColorBtn),
        ),
      );
    });
    const resetVfxBtn = h('button', { type: 'button', class: 'btn sm ghost', 'data-act': 'reset-vfx' }, 'Restaurar VFX padrão');
    resetVfxBtn.addEventListener('click', () => {
      run({ type: 'vfx.padrao' });
      toast('Partículas de jatos, armas e passos restauradas ao padrão.');
    });

    return [
      section('pintura-cores', 'Cores & Acabamento', `${targetLabel} · ${FINISH_LABELS[appearance.acabamento]}`, () => [
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Onde aplicar'), buildTargetChips('Alvo de pintura')),
        ...colorChannels,
        h('div', { class: 'row' }, randomizeColors, clearColors),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Acabamento'),
          visualCardGrid<Finish>(
            'Acabamento de pintura',
            FINISHES.map((f) => ({ value: f, label: FINISH_LABELS[f], art: finishArt(FINISH_ART_KEY[f]) })),
            appearance.acabamento,
            (acabamento) => run({ type: 'acabamento.definir', acabamento }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Esquema de fábrica'),
          segmented(
            'Esquema de cores',
            PALETTE_MODES.map((m) => ({ value: m, label: MODE_LABELS[m] })),
            appearance.modoCores,
            (modo) => run({ type: 'cores.modo', modo }),
          ),
        ),
      ]),
      section('pintura-paletas', 'Paletas prontas & de fábrica', `${PRESET_PALETTES.length + VISUAL_FAMILIES.length} esquemas`, () => [
        h('span', { class: 'label' }, 'Paletas prontas'),
        h('div', { class: 'palette-grid' }, ...PRESET_PALETTES.map((p) => paletteCard(p.nome, p.paleta, () => run({ type: 'cores.paleta', paleta: p.paleta, ...slotArg })))),
        h('span', { class: 'label' }, 'Paletas de fábrica'),
        h('div', { class: 'palette-grid' }, ...VISUAL_FAMILIES.map((f) => paletteCard(MOTIFS[f].nome, MOTIFS[f].paleta, () => run({ type: 'cores.paleta', paleta: MOTIFS[f].paleta, ...slotArg })))),
      ]),
      section('pintura-padrao', 'Padrão, Decalque & Número', patternBadgeSummary, () => [
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Padrão de pintura (atlas procedural)'),
          chipPicker<PaintPattern>(
            'Padrão de pintura',
            PAINT_PATTERNS.map((p) => ({ value: p, label: PAINT_PATTERN_LABELS[p] })),
            appearance.padraoPintura,
            (padrao) => run({ type: 'pintura.padrao', padrao }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Decalque no peito'),
          chipPicker<DecalId>(
            'Decalque no peito',
            DECAL_IDS.map((d) => ({ value: d, label: DECAL_LABELS[d] })),
            appearance.decalque,
            (decalque) => run({ type: 'emblema.definir', decalque }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Número da unidade (até 2 caracteres)'),
          h('div', { class: 'seed-row' }, chestNumberInput, clearChestNumber),
        ),
      ]),
      section('pintura-pbr', 'Material PBR & Desgaste', pbrSummary, () => [
        ...shaderNotice,
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Região da superfície'),
          chipPicker(
            'Região PBR',
            PBR_REGION_SCOPES.map((r) => ({ value: r, label: PBR_REGION_SCOPE_LABELS[r] })),
            pbrRegion,
            (next) => {
              pbrRegion = next;
              const focusTarget = paintTarget === 'robo' ? 'robo' : paintTarget;
              const region = next === 'todas' ? (focusTarget === 'robo' ? 'placa' : undefined) : next;
              animControls?.focusPart?.(focusTarget, region);
              render();
            },
          ),
        ),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Presets PBR'), pbrPresetGrid),
        pbrSlider('rugosidade', 'Rugosidade', effectivePbr.rugosidade, PBR_LIMITS.rugosidade, 0.01, basePbr.rugosidade, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('metalicidade', 'Metalidade', effectivePbr.metalicidade, PBR_LIMITS.metalicidade, 0.01, basePbr.metalicidade, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('brilho', 'Brilho', effectivePbr.brilho, PBR_LIMITS.brilho, 0.01, basePbr.brilho, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('forcaNormal', 'Relevo (Normal)', effectivePbr.forcaNormal, PBR_LIMITS.forcaNormal, 0.05, basePbr.forcaNormal, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('escalaTextura', 'Escala UV', effectivePbr.escalaTextura, PBR_LIMITS.escalaTextura, 0.05, basePbr.escalaTextura, (v) => `${v.toFixed(2)}×`),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Desgaste na textura'), weatheringChips),
        pbrSlider('desgaste', 'Desgaste', effectivePbr.desgaste, PBR_LIMITS.desgaste, 0.01, basePbr.desgaste, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('ferrugem', 'Ferrugem', effectivePbr.ferrugem, PBR_LIMITS.ferrugem, 0.01, basePbr.ferrugem, (v) => `${Math.round(v * 100)}%`),
        pbrSlider('amassado', 'Amassado', effectivePbr.amassado, PBR_LIMITS.amassado, 0.01, basePbr.amassado, (v) => `${Math.round(v * 100)}%`),
        h('div', { class: 'row' }, clearTargetPbr, clearAllPbr),
      ]),
      section(
        'pintura-mapas',
        'Imagens PBR (Mapas)',
        customImgCount > 0 ? `${customImgCount} imagem(ns) customizada(s)` : PBR_TEXTURE_PRESET_LABELS[effectivePbr.texturaPreset],
        () => [
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Biblioteca procedural'), textureChips),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Trocar mapas PBR por canal (PNG, JPG, WebP)'), mapGrid),
        ],
      ),
      section(
        'pintura-vfx',
        'Partículas & VFX',
        `Jatos: ${VFX_STYLE_META[vfx.jatos.estilo].label} · Armas: ${VFX_STYLE_META[vfx.armas.estilo].label} · Passos: ${VFX_STYLE_META[vfx.passos.estilo].label}`,
        () => [...vfxCards, h('div', { class: 'row' }, resetVfxBtn)],
      ),
    ];
  }

  // ---------- 6. ANIMAÇÃO & FÍSICA DO RIG ----------
  function renderAnimacao(): HTMLElement[] {
    const activeAnim: AnimationId = animControls?.getAnimation() ?? 'parado';
    const activeEngine: AnimationEngine = animControls?.getAnimEngine?.() ?? 'fk';
    const speed = animControls?.getSpeed() ?? 1.0;
    const wind = animControls?.getWind() ?? 1.0;
    const showSkel = animControls?.getShowSkeleton() ?? false;
    const selfCol = animControls?.getSelfCollision() ?? false;
    const stats = animControls?.rigStats() ?? null;
    const profile = resolveRobotAnimationProfile(studio.robot());
    const available: readonly AnimationOption[] =
      animControls?.getAvailableAnimations() ?? buildAvailableAnimations(profile);
    const activeMeta = available.find((a) => a.id === activeAnim) ?? available[0] ?? ANIMATION_OPTIONS[0]!;

    const engineSelector = h(
      'div',
      { class: 'field', 'data-anim-engine-selector': 'true' },
      h('span', { class: 'label' }, 'Motor de animação'),
      segmented<AnimationEngine>(
        'Motor de animação',
        [
          { value: 'fk', label: 'Legado (FK)' },
          { value: 'ik', label: 'Cinemática Inversa (IK)' },
        ],
        activeEngine,
        (engine) => {
          animControls?.setAnimEngine?.(engine);
          render();
        },
      ),
    );
    for (const btn of engineSelector.querySelectorAll<HTMLButtonElement>('button')) {
      btn.dataset['animEngine'] = btn.textContent?.includes('IK') ? 'ik' : 'fk';
    }

    const ikStats = stats?.ik;
    const engineInfoBox = h(
      'div',
      { class: 'loco-profile-box', 'data-engine-info': activeEngine },
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, activeEngine === 'ik' ? 'Solver IK ativo' : 'Animações clássicas'),
        h(
          'strong',
          { class: 'mono' },
          activeEngine === 'ik'
            ? `${ikStats?.activeChains ?? 0} cadeias · erro ${(ikStats?.solverErrorMm ?? 0).toFixed(1)}mm`
            : 'Legado FK preservado',
        ),
      ),
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, activeEngine === 'ik' ? 'Trava no solo (Foot-Lock)' : 'Modo'),
        h(
          'strong',
          {},
          activeEngine === 'ik'
            ? `Esq: ${ikStats?.footLockedL ? 'Firme' : 'Livre'} · Dir: ${ikStats?.footLockedR ? 'Firme' : 'Livre'}`
            : 'Curvas procedurais originais',
        ),
      ),
    );

    const actionGrid = h('div', { class: 'anim-grid', role: 'radiogroup', 'aria-label': 'Animações de teste' });
    for (const opt of available) {
      const selected = opt.id === activeAnim;
      const rightSlot = selected
        ? h('span', { class: 'anim-check', html: icon('check', 10) })
        : opt.badge
          ? h('span', { class: 'anim-tag' }, opt.badge)
          : '';
      const card = h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(selected),
          class: `anim-card${selected ? ' on' : ''}`,
          'data-anim': opt.id,
        },
        h('span', { class: 'anim-card-top' }, h('strong', {}, opt.label), rightSlot),
        h('small', {}, opt.description),
      );
      card.addEventListener('click', () => {
        animControls?.setAnimation(opt.id);
        render();
      });
      actionGrid.append(card);
    }

    const activeAvoidances = stats?.activeAvoidances ?? 0;
    const deflectionDeg = stats?.totalDeflectionDeg ?? 0;

    const collisionBanner = h(
      'div',
      { class: 'collision-live-badge', 'data-collision-status': selfCol ? 'on' : 'off' },
      h(
        'span',
        {},
        !selfCol
          ? 'Anticolisão pausada'
          : activeAvoidances > 0
            ? `Desviando ${activeAvoidances} contato(s) em tempo real`
            : 'Monitorando cápsulas · Livre de sobreposição',
      ),
      h('span', { class: 'mono' }, selfCol ? `${deflectionDeg.toFixed(1)}°` : 'OFF'),
    );

    const statGrid = h(
      'div',
      { class: 'rig-stats-grid' },
      h('div', { class: 'rig-stat' }, h('span', {}, 'Ossos no rig'), h('strong', { class: 'mono' }, String(stats?.boneCount ?? 0))),
      h('div', { class: 'rig-stat' }, h('span', {}, 'Dedos (mãos)'), h('strong', { class: 'mono' }, String(stats?.fingerBoneCount ?? 0))),
      h('div', { class: 'rig-stat' }, h('span', {}, 'Patas / tentáculos'), h('strong', { class: 'mono' }, String(stats?.pawBoneCount ?? 0))),
      h('div', { class: 'rig-stat' }, h('span', {}, 'Cauda (vértebras)'), h('strong', { class: 'mono' }, String(stats?.tailBoneCount ?? 0))),
    );

    const currentRobot = studio.robot();
    const peso = currentRobot.stats.peso;
    const fis = peso.fisica;
    const weightAnimBanner = h(
      'div',
      { class: 'loco-profile-box' },
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, `Peso (${peso.classePesoSpec.nome})`),
        h('strong', { class: `mono${peso.sobrecarga ? ' vuln-text' : ''}` }, `${peso.detalhamento.totalKg.toFixed(0)}/${peso.detalhamento.capacidadeCargaKg} kg`),
      ),
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, 'Modificador de peso'),
        h(
          'strong',
          { class: 'mono' },
          `Vel\u00A0×${fis.animSpeedMultiplier.toFixed(2)} · Salto\u00A0×${fis.jumpHeightMultiplier.toFixed(2)} · Golpe\u00A0×${fis.meleeImpactMultiplier.toFixed(2)}`,
        ),
      ),
    );

    const asmPhys = currentRobot.assemblyPhysics;
    const asmPhysBanner = h(
      'div',
      { class: 'loco-profile-box', 'data-assembly-physics': 'summary' },
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, 'Adaptação espacial (Montagem)'),
        h(
          'strong',
          { class: 'mono' },
          asmPhys.adaptations.length > 0
            ? `${asmPhys.resolvedPairs.length} par(es) · ${asmPhys.adaptations.length} ajuste(s)`
            : 'Espaçamento livre',
        ),
      ),
      h(
        'div',
        { class: 'loco-profile-row' },
        h('span', {}, 'Penetração OBB residual'),
        h('strong', { class: 'mono' }, `${(asmPhys.maxPenetrationAfter * 1000).toFixed(1)} mm`),
      ),
    );

    const profileSummary = `${stats?.profileLabel ?? profile.profileLabel} · ${available.length} ações`;

    return [
      section(
        'anim-acoes',
        'Animações biomecânicas',
        `${activeEngine === 'ik' ? 'IK' : 'FK'} · ${activeMeta.label} · ${profileSummary}`,
        () => [
          engineSelector,
          engineInfoBox,
          actionGrid,
          weightAnimBanner,
          makeSlider('Velocidade da animação', speed, 0.25, 2.0, 0.05, 1.0, (v) => `${v.toFixed(2)}×`, (v) => animControls?.setSpeed(v)),
          makeSlider('Vento (capa física)', wind, 0, 2.5, 0.1, 1.0, (v) => `${Math.round(v * 100)}%`, (v) => animControls?.setWind(v)),
        ],
      ),
      section(
        'anim-fisica',
        'Física, Anticolisão & Esqueleto',
        selfCol ? 'Anticolisão ativa · Solver de cápsulas' : 'Anticolisão desativada por padrão',
        () => [
          toggleRow(
            'Anticolisão de membros',
            'Impede braços, pernas, cauda e asas de atravessarem o corpo',
            selfCol,
            (next) => {
              animControls?.setSelfCollision(next);
              toast(next ? 'Anticolisão de membros ativada.' : 'Anticolisão de membros desativada.');
            },
            'self-collision',
          ),
          collisionBanner,
          asmPhysBanner,
          toggleRow(
            'Mostrar esqueleto (Rig)',
            'Exibe ossos, juntas, dedos, tentáculos e vértebras no 3D',
            showSkel,
            (next) => animControls?.setShowSkeleton(next),
            'skeleton',
          ),
          statGrid,
        ],
      ),
    ];
  }

  // ---------- 7. SISTEMA (Peso, Energia, Desmontagem & Combate) ----------
  function renderSistema(): HTMLElement[] {
    const currentRobot = studio.robot();
    const peso = currentRobot.stats.peso;
    const det = peso.detalhamento;
    const attrs = peso.atributos;
    const fis = peso.fisica;
    const loadPct = Math.min(100, Math.round(det.razaoCarga * 100));

    const attrItems: readonly [string, number][] = [
      ['Agilidade', attrs.agilidade],
      ['Velocidade', attrs.velocidade],
      ['Força', attrs.forca],
      ['Blindagem (Tank)', attrs.blindagem],
      ['Evasão', attrs.evasao],
      ['Estabilidade', attrs.estabilidade],
    ];

    const attrGrid = h(
      'div',
      { class: 'attr-grid' },
      ...attrItems.map(([label, val]) =>
        h(
          'div',
          { class: 'attr-item' },
          h('div', { class: 'attr-top' }, h('span', {}, label), h('strong', { class: 'mono' }, String(val))),
          h('div', { class: 'attr-track' }, h('div', { class: 'attr-fill', style: `width:${val}%` })),
        ),
      ),
    );

    const vulns = peso.locomocaoSpec.vulnerabilidades;
    const vulnText = vulns.length > 0 ? vulns.map((v) => VULNERABILITY_LABELS[v]).join(', ') : 'Nenhuma';

    const breakdownGrid = h(
      'div',
      { class: 'mass-grid mono' },
      h('span', {}, `Tronco ${det.troncoKg}kg`),
      h('span', {}, `Cabeça ${det.cabecaKg}kg`),
      h('span', {}, `Braços ${(det.bracoDireitoKg + det.bracoEsquerdoKg).toFixed(1)}kg`),
      h('span', {}, `Pernas ${det.pernasKg}kg`),
      h('span', {}, `Módulos ${det.modulosKg}kg`),
      h('span', {}, `Mat. ×${det.fatorMaterial.toFixed(2)}`),
    );
    const dmgPct = Math.round(fis.damageReduction * 100);

    // ---------- Painel de Bateria & Consumo de Energia (HUD Técnico) ----------
    const energy = currentRobot.energy;
    const batteryStateClass = energy.sobrecarga ? ' danger' : energy.reservaPct < 25 ? ' warn' : '';
    const energySubs = h('div', { class: 'energy-sub-list' });
    for (const sub of energy.subsistemas) {
      const pct = Math.min(100, Math.round(sub.percentual));
      const fill = h('div', { class: 'energy-sub-fill' });
      fill.style.width = `${pct}%`;
      energySubs.append(
        h(
          'div',
          { class: 'energy-sub-row', title: sub.detalhe },
          h('span', {}, sub.nome),
          h('div', { class: 'energy-sub-bar' }, fill),
          h('strong', { class: 'mono' }, `${sub.consumoW}W`),
        ),
      );
    }
    const batteryFill = h('div', { class: `battery-fill${batteryStateClass}` });
    batteryFill.style.width = `${Math.max(4, Math.min(100, energy.reservaPct))}%`;

    const openHudBtn = h(
      'button',
      { type: 'button', class: 'btn sm primary', 'data-act': 'open-tech-hud' },
      h('span', { html: icon('layers', 13) }),
      'Abrir HUD Técnico completo',
    );
    openHudBtn.addEventListener('click', () => {
      sound?.playUiClick();
      animControls?.openTechHud?.();
    });

    const energyHudBox = h(
      'div',
      { class: 'energy-hud', 'data-energy-hud': 'panel' },
      h(
        'div',
        { class: 'energy-hud-head' },
        h('span', {}, `Reserva de bateria · ${energy.reservaPct}%`),
        h('span', { class: `energy-badge${batteryStateClass}` }, energy.eficienciaLabel),
      ),
      h('div', { class: 'battery-bar', role: 'progressbar', 'aria-valuenow': String(energy.reservaPct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, batteryFill),
      h(
        'div',
        { class: 'energy-kpi-grid' },
        h('div', { class: 'energy-kpi' }, h('span', {}, 'Capacidade'), h('strong', { class: 'mono' }, `${energy.capacidadeWh} Wh`)),
        h('div', { class: 'energy-kpi' }, h('span', {}, 'Consumo / Máx'), h('strong', { class: `mono${energy.sobrecarga ? ' vuln-text' : ''}` }, `${energy.consumoTotalW}/${energy.potenciaMaxW} W`)),
        h('div', { class: 'energy-kpi' }, h('span', {}, 'Autonomia'), h('strong', { class: 'mono' }, `${energy.autonomiaMinutos} min`)),
        h('div', { class: 'energy-kpi' }, h('span', {}, 'Temp. · Recarga'), h('strong', { class: 'mono' }, `${energy.temperaturaC}°C · +${energy.taxaRecargaW}W`)),
      ),
      energySubs,
      h('div', { class: 'row' }, openHudBtn),
    );

    // ---------- Desmontagem & Drop (Esqueleto Tinpet) ----------
    const disSnap = animControls?.getDismantleSnapshot?.() ?? null;
    const disPickOn = animControls?.getDismantlePickMode?.() ?? false;
    const exposurePct = disSnap?.skeletonExposurePct ?? 0;
    const presentParts = disSnap?.presentIds ?? [];
    const removedSet = new Set<DismantlePartId>(disSnap?.removedIds ?? []);
    const busySet = new Set<DismantlePartId>(disSnap?.busyIds ?? []);

    const disProgressBar = h(
      'div',
      { class: 'energy-hud', 'data-dismantle-hud': 'panel' },
      h(
        'div',
        { class: 'energy-hud-head' },
        h('strong', {}, disSnap?.isBareSkeleton ? 'Esqueleto Tinpet 100% exposto' : 'Exposição do Esqueleto'),
        h('span', { class: `energy-badge${disSnap?.isBareSkeleton ? ' warn' : ''}` }, `${exposurePct}%`),
      ),
      h(
        'div',
        {
          class: 'battery-bar',
          role: 'progressbar',
          'aria-label': 'Exposição do esqueleto',
          'aria-valuenow': String(exposurePct),
          'aria-valuemin': '0',
          'aria-valuemax': '100',
        },
        h('div', {
          class: `battery-fill${disSnap?.isBareSkeleton ? ' warn' : ''}`,
          style: `width:${Math.max(0, Math.min(100, exposurePct))}%`,
        }),
      ),
    );

    const disPartChips = h('div', { class: 'chips', 'data-dismantle-chips': 'true' });
    for (const partId of presentParts) {
      const isRemoved = removedSet.has(partId);
      const isBusy = busySet.has(partId);
      const label = DISMANTLE_PART_LABELS[partId] ?? partId;
      const chip = h(
        'button',
        {
          type: 'button',
          class: `chip${isRemoved ? ' on' : ''}`,
          'data-dismantle-part': partId,
          'aria-pressed': String(isRemoved),
          title: isRemoved ? `Remontar ${label}` : `Desmontar ${label}`,
        },
        `${isRemoved ? '+ ' : '× '}${label}${isBusy ? '…' : ''}`,
      );
      chip.addEventListener('click', () => {
        const res = animControls?.toggleDismantlePart?.(partId);
        if (res === 'detaching') toast(`Desmontando ${label}…`);
        else if (res === 'reattaching') toast(`Remontando ${label}…`);
      });
      disPartChips.append(chip);
    }

    const dismantleAllBtn = h(
      'button',
      { type: 'button', class: 'btn sm primary', 'data-act': 'dismantle-all' },
      'Desmontar tudo (Esqueleto)',
    );
    dismantleAllBtn.disabled = Boolean(disSnap?.isBareSkeleton);
    dismantleAllBtn.addEventListener('click', () => {
      const n = animControls?.dismantleAll?.() ?? 0;
      if (n > 0) toast(`Desmontando ${n} peça(s) até o esqueleto Tinpet!`);
    });

    const reattachAllBtn = h(
      'button',
      { type: 'button', class: 'btn sm ghost', 'data-act': 'reattach-all' },
      'Remontar tudo',
    );
    reattachAllBtn.disabled = (disSnap?.removedIds.length ?? 0) === 0 && (disSnap?.busyIds.length ?? 0) === 0;
    reattachAllBtn.addEventListener('click', () => {
      const n = animControls?.reattachAll?.() ?? 0;
      if (n > 0) toast(`Remontando ${n} peça(s)…`);
    });

    // ---------- Dano em Combate & Drop ----------
    const brokenSlots = currentRobot.appearance.pecasQuebradas;
    const brokenSet = new Set(brokenSlots);

    const brokenChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Peças quebradas em combate' });
    for (const slot of SLOT_IDS) {
      const isBroken = brokenSet.has(slot);
      const btn = h(
        'button',
        {
          type: 'button',
          class: `chip${isBroken ? ' on danger' : ''}`,
          'aria-pressed': String(isBroken),
          'data-broken-slot': slot,
        },
        `${SLOT_LABELS[slot]}${isBroken ? ' ⚡' : ''}`,
      );
      btn.addEventListener('click', () => {
        run({ type: 'dano.alternar', slot });
        toast(isBroken ? `${SLOT_LABELS[slot]} reparada.` : `${SLOT_LABELS[slot]} danificada (faíscas ativas)!`);
      });
      brokenChips.append(btn);
    }

    const repairAllBtn = h('button', { type: 'button', class: 'btn sm ghost' }, 'Reparar tudo');
    repairAllBtn.disabled = brokenSlots.length === 0;
    repairAllBtn.addEventListener('click', () => {
      run({ type: 'dano.limpar' });
      toast('Todas as peças foram reparadas.');
    });

    const simDropBtn = h(
      'button',
      { type: 'button', class: 'btn sm primary', 'data-act': 'simulate-drop' },
      h('span', { html: icon('dice', 13) }),
      'Simular drop (×2 na mais danificada)',
    );
    simDropBtn.addEventListener('click', () => {
      const damageBySlot: Partial<Record<SlotId, number>> = {};
      if (brokenSlots.length > 0) {
        brokenSlots.forEach((slot, idx) => {
          damageBySlot[slot] = idx === 0 ? 100 : 65;
        });
      } else {
        damageBySlot.bracoDireito = 90;
        damageBySlot.tronco = 40;
      }
      lastDrop = rollCombatDrop(studio.state().recipe, damageBySlot, `${studio.state().seed}:drop:${dropCounter++}`);
      animControls?.dismantlePart?.(lastDrop.slot);
      const droppedName = findModel(lastDrop.droppedPart.modelo)?.nome ?? lastDrop.droppedPart.modelo;
      toast(`Drop obtido: ${droppedName} (${SLOT_LABELS[lastDrop.slot]}) — peça ejetada!`);
      render();
    });

    const dropNodes: HTMLElement[] = [];
    if (lastDrop) {
      const currentDrop = lastDrop;
      const droppedName = findModel(currentDrop.droppedPart.modelo)?.nome ?? currentDrop.droppedPart.modelo;
      const equipDropBtn = h('button', { type: 'button', class: 'btn sm', 'data-act': 'equip-drop' }, 'Equipar peça dropada');
      equipDropBtn.addEventListener('click', () => {
        run({ type: 'peca.equiparReceita', peca: currentDrop.droppedPart });
        toast(`${droppedName} equipada em ${SLOT_LABELS[currentDrop.slot]}!`);
      });
      const exportDropBtn = h(
        'button',
        { type: 'button', class: 'btn sm ghost', 'data-act': 'export-drop-glb', title: 'Exportar a peça dropada isolada em .glb' },
        h('span', { html: icon('download', 13) }),
        'Baixar .glb do Drop',
      );
      exportDropBtn.addEventListener('click', () => {
        animControls?.exportDropGlb?.(currentDrop);
      });
      dropNodes.push(
        h(
          'div',
          { class: 'loco-profile-box drop-card' },
          h('div', { class: 'loco-profile-row' }, h('span', {}, 'Peça dropada'), h('strong', {}, droppedName)),
          h(
            'div',
            { class: 'loco-profile-row' },
            h('span', {}, 'Encaixe / Alvo ×2'),
            h(
              'strong',
              {},
              `${SLOT_LABELS[currentDrop.slot]}${currentDrop.mostDamagedSlot ? ` (×2 ${SLOT_LABELS[currentDrop.mostDamagedSlot]})` : ''}`,
            ),
          ),
          h(
            'div',
            { class: 'loco-profile-row' },
            h('span', {}, 'Origem'),
            h('strong', { class: 'mono' }, currentDrop.droppedPart.origem ?? 'combate'),
          ),
          h('div', { class: 'row' }, equipDropBtn, exportDropBtn),
        ),
      );
    }

    return [
      section(
        'sistema-peso',
        'Peso, Carga & Desempenho',
        `${peso.classePesoSpec.nome} · ${det.totalKg.toFixed(0)}/${det.capacidadeCargaKg} kg · ${peso.locomocaoSpec.nome}`,
        () => [
          h(
            'div',
            { class: 'weight-summary-row' },
            h('span', { class: `weight-badge ${peso.classePeso}` }, `${peso.classePesoSpec.nome} · ${peso.classePesoSpec.papel}`),
            h('span', { class: 'mono weight-kg' }, `${det.totalKg.toFixed(1)} / ${det.capacidadeCargaKg} kg`),
          ),
          h(
            'div',
            { class: `weight-gauge ${peso.classePeso}${peso.sobrecarga ? ' overload' : ''}` },
            h('div', { class: 'weight-gauge-fill', style: `width:${loadPct}%` }),
          ),
          h('p', { class: 'hint' }, `${peso.classePesoSpec.resumo}`),
          h(
            'div',
            { class: 'loco-profile-box' },
            h('div', { class: 'loco-profile-row' }, h('span', {}, 'Classe locomotora'), h('strong', {}, `${peso.locomocaoSpec.nome} (${peso.locomocaoSpec.nomeEn})`)),
            h('div', { class: 'loco-profile-row' }, h('span', {}, 'Terreno favorável'), h('strong', {}, peso.locomocaoSpec.terrenoFavoravel)),
            h(
              'div',
              { class: 'loco-profile-row' },
              h('span', {}, 'Vulnerabilidade'),
              h('strong', { class: vulns.length > 0 ? 'vuln-text' : '' }, vulnText),
            ),
            h(
              'div',
              { class: 'loco-profile-row' },
              h('span', {}, 'Física na animação'),
              h(
                'strong',
                { class: `mono${peso.sobrecarga ? ' vuln-text' : ''}` },
                `Vel\u00A0×${fis.animSpeedMultiplier.toFixed(2)} · Salto\u00A0×${fis.jumpHeightMultiplier.toFixed(2)} · Golpe\u00A0×${fis.meleeImpactMultiplier.toFixed(2)}`,
              ),
            ),
            h(
              'div',
              { class: 'loco-profile-row' },
              h('span', {}, 'Mitigação (Tank)'),
              h('strong', { class: 'mono' }, `-${dmgPct}% dano recebido`),
            ),
          ),
          attrGrid,
          breakdownGrid,
        ],
      ),
      section(
        'sistema-energia',
        'Bateria & Energia (HUD Técnico)',
        `${energy.reservaPct}% reserva · ${energy.consumoTotalW}/${energy.potenciaMaxW}W · ${energy.autonomiaMinutos} min`,
        () => [energyHudBox],
      ),
      section(
        'sistema-desmontagem',
        'Desmontagem & Drop (Esqueleto)',
        disSnap?.isBareSkeleton
          ? '100% Esqueleto Tinpet exposto'
          : exposurePct > 0
            ? `${disSnap?.removedIds.length ?? 0} removida(s) · ${exposurePct}% esqueleto`
            : 'Selecione peças ou clique no 3D para desmontar',
        () => [
          disProgressBar,
          toggleRow(
            'Clique 3D para desmontar',
            'Clique direto em qualquer peça do robô no viewport para destacá-la',
            disPickOn,
            (next) => {
              animControls?.setDismantlePickMode?.(next);
              toast(next ? 'Clique em qualquer peça do robô 3D para desmontar!' : 'Modo clique 3D desativado.');
              render();
            },
            'dismantle-pick',
          ),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Peças montadas (clique para tirar ou devolver)'), disPartChips),
          h('div', { class: 'row' }, dismantleAllBtn, reattachAllBtn),
        ],
      ),
      section(
        'sistema-combate',
        'Dano em Combate & Drop',
        brokenSlots.length > 0 ? `${brokenSlots.length} peça(s) quebrada(s) · faíscas ativas` : 'Intacto · Simule dano e drop',
        () => [
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Quebrar peça (solta acento + faíscas contínuas)'), brokenChips),
          h('div', { class: 'row' }, repairAllBtn, simDropBtn),
          ...dropNodes,
        ],
      ),
    ];
  }

  function render(): void {
    if (quiet) return;
    const scroll = body.scrollTop;
    robotName.value = studio.state().recipe.nome;
    tabBar.replaceChildren(
      ...TABS.map((t) => {
        const selected = t.id === tab;
        const button = h('button', {
          type: 'button',
          role: 'tab',
          id: `tab-${t.id}`,
          'aria-selected': String(selected),
          tabindex: selected ? '0' : '-1',
          class: selected ? 'on' : '',
          'data-tab': t.id,
          html: `${icon(t.icon, 16)}<span>${t.label}</span>`,
        });
        button.addEventListener('click', () => setTab(t.id));
        return button;
      }),
    );
    body.setAttribute('aria-labelledby', `tab-${tab}`);

    const content =
      tab === 'modelos'
        ? renderModelos()
        : tab === 'corpo'
          ? renderCorpo()
          : tab === 'cabeca'
            ? renderCabeca()
            : tab === 'armas'
              ? renderArmas()
              : tab === 'pintura'
                ? renderPintura()
                : tab === 'animacao'
                  ? renderAnimacao()
                  : renderSistema();
    body.replaceChildren(...content);
    body.scrollTop = scroll;
  }

  function setTab(next: TabId, sectionId?: string): void {
    if (next !== tab) {
      body.scrollTop = 0;
      sound?.playTabSwitch();
    }
    tab = next;
    if (sectionId) open.add(sectionId);
    render();
    if (sectionId) {
      const targetEl = body.querySelector<HTMLElement>(`[data-section="${sectionId}"]`);
      targetEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  tabBar.addEventListener('keydown', (event) => {
    const index = TABS.findIndex((t) => t.id === tab);
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(index + step + TABS.length) % TABS.length];
    if (next) {
      setTab(next.id);
      (tabBar.children[TABS.indexOf(next)] as HTMLElement | undefined)?.focus();
    }
  });

  function resetUiState(): void {
    tab = 'modelos';
    paintTarget = 'robo';
    pbrRegion = 'todas';
    activeArmSlot = 'bracoDireito';
    activeSecondaryWeaponSlot = 'acessorio';
    modelFilter = 'todos';
    open.clear();
    for (const id of DEFAULT_OPEN_SECTIONS) open.add(id);
    body.scrollTop = 0;
  }

  return { render, setTab, getTab: () => tab, resetUiState };
}
