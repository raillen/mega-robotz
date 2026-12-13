// Painel "Personalização": 6 slots de peças substituíveis (Medabots) + sub-personalização profunda
// de cabeça, tronco/ombros estreitáveis, cauda pélvica, asas dorsais, braços-arma, pés animais e planos corporais.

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
} from '../model/appearance.ts';
import { findModel, modelsFor, type PartModel } from '../model/catalog.ts';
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
  WING_TYPES,
  WING_TYPE_LABELS,
  type ArmMode,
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
  type WingType,
} from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';
import { WEAPON_SPECS } from '../model/weapons.ts';
import type { DispatchOptions, Studio, StudioCommand } from '../studio/studio.ts';
import { icon } from './icons.ts';
import { familyThumb, partThumb, presetThumb } from './thumbs.ts';

export type TabId = 'modelos' | 'pecas' | 'subpecas' | 'corpo' | 'cores';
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
  falcao_foguete: 'combate',
  serra_bazooka: 'combate',
};

const TABS: readonly { id: TabId; label: string; icon: Parameters<typeof icon>[0] }[] = [
  { id: 'modelos', label: 'Modelos', icon: 'layers' },
  { id: 'pecas', label: 'Peças', icon: 'wrench' },
  { id: 'subpecas', label: 'Subpeças', icon: 'sparkle' },
  { id: 'corpo', label: 'Corpo', icon: 'body' },
  { id: 'cores', label: 'Cores', icon: 'palette' },
];

/** Estritamente os 6 slots substituíveis (pernas em par). Cauda/asas/mochila são subpeças do tronco, NÃO um 7º slot! */
const PART_GROUPS: readonly { slot: LootSlotId; label: string }[] = [
  { slot: 'cabeca', label: 'Cabeça' },
  { slot: 'tronco', label: 'Tronco' },
  { slot: 'bracoDireito', label: 'Braço direito' },
  { slot: 'bracoEsquerdo', label: 'Braço esquerdo' },
  { slot: 'pernaDireita', label: 'Pernas' },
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

const REGION_LABELS: Readonly<Record<MaterialRegion, { nome: string; dica: string }>> = {
  placa: { nome: 'Placa', dica: 'Cor principal da armadura' },
  acento: { nome: 'Acento', dica: 'Faixas, chifres e detalhes' },
  junta: { nome: 'Junta', dica: 'Articulações e armação' },
  emissivo: { nome: 'Brilho', dica: 'Olhos, núcleo e luzes' },
};

const MODE_LABELS: Readonly<Record<PaletteMode, string>> = { por_peca: 'Por peça', unica: 'Cor única' };
const FINISH_LABELS: Readonly<Record<Finish, string>> = { fosco: 'Fosco', acetinado: 'Acetinado', metalico: 'Metálico' };
const PROPORTION_LABELS: Readonly<Record<ProportionKey, string>> = {
  altura: 'Altura',
  pernas: 'Pernas',
  tronco: 'Tronco',
  bracos: 'Braços',
  cabeca: 'Cabeça',
  ombros: 'Ombros',
  membros: 'Grossura',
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
  const button = h('button', { type: 'button', class: `icon-btn ${extra}`.trim(), 'aria-label': label, title: label, html: icon(name, 16) });
  button.addEventListener('click', onClick);
  return button;
}

/** Grupo de botões segmentados com o padrão radiogroup. */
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
      { type: 'button', role: 'radio', 'aria-checked': String(selected), tabindex: selected ? '0' : '-1', class: selected ? 'on' : '' },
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

/** Seletor em grade de chips para listas ricas (modos de braço, pés animais, planos corporais, chifres, caudas). */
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

function swatchStrip(palette: Palette): HTMLElement {
  const strip = h('span', { class: 'swatches', 'aria-hidden': 'true' });
  for (const region of ['placa', 'acento', 'junta', 'emissivo'] as const) {
    const chip = h('span', { class: `sw sw-${region}` });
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

export interface Panel {
  readonly render: () => void;
  readonly setTab: (tab: TabId) => void;
}

export function createPanel(host: HTMLElement, studio: Studio, toast: (message: string) => void): Panel {
  let tab: TabId = 'modelos';
  let modelFilter: ModelFilterId = 'todos';
  const open = new Set<string>(['tronco', 'sub-cabeca', 'sub-cauda', 'plano-corporal', 'tronco-ombros', 'cores-regioes']);
  let paintTarget: LootSlotId | 'robo' = 'robo';
  let quiet = false;

  const tabBar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções da personalização' });
  const body = h('div', { class: 'panel-body', role: 'tabpanel' });
  const robotName = h('input', { class: 'name-input', 'aria-label': 'Nome do robô', maxlength: '40', spellcheck: 'false' });
  robotName.addEventListener('change', () => run({ type: 'robo.nome', nome: robotName.value }));

  const resetAllBtn = h(
    'button',
    { type: 'button', class: 'reset-all-btn', title: 'Restaurar robô ao padrão', html: `${icon('reset', 14)}<span>Restaurar</span>` },
  );
  resetAllBtn.addEventListener('click', () => {
    run({ type: 'personalizacao.padrao' });
    run({ type: 'proporcao.padrao' });
    toast('Robô restaurado ao padrão.');
  });

  host.append(
    h(
      'header',
      { class: 'panel-head' },
      h(
        'div',
        { class: 'panel-brand' },
        h('span', { class: 'panel-badge', 'aria-hidden': 'true', html: icon('sliders', 18) }),
        h('div', { class: 'panel-title-wrap' }, h('h2', {}, 'Personalização'), robotName),
      ),
      resetAllBtn,
    ),
    tabBar,
    body,
  );

  function run(command: StudioCommand, options?: DispatchOptions): void {
    const result = studio.dispatch(command, options);
    if (!result.ok && result.message) toast(result.message);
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
    mergeKey: string,
  ): HTMLElement {
    const output = h('output', { class: 'mono' }, format(value));
    const slider = h('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
      'aria-label': label,
    });
    slider.addEventListener('input', () => {
      const next = Number(slider.value);
      quiet = true;
      output.textContent = format(next);
      onChange(next);
      quiet = false;
    });
    slider.addEventListener('change', render);
    const reset = iconButton('reset', `Voltar ${label} ao padrão`, () => {
      onChange(defaultValue);
      render();
    });
    if (Math.abs(value - defaultValue) < 1e-6) reset.disabled = true;
    void mergeKey;
    return h('div', { class: 'slider-row' }, h('span', { class: 'label' }, label), slider, output, reset);
  }

  function section(id: string, title: string, subtitle: string, content: () => HTMLElement[], actions: HTMLElement[] = []): HTMLElement {
    const isOpen = open.has(id);
    const card = h('section', { class: `section-card${isOpen ? ' open' : ''}` });
    const toggle = h(
      'button',
      { type: 'button', class: 'section-toggle', 'aria-expanded': String(isOpen) },
      h('span', { class: 'section-title' }, h('strong', {}, title), h('small', {}, subtitle)),
      h('span', { class: 'chev', html: icon('chevron', 16) }),
    );
    toggle.addEventListener('click', () => {
      if (open.has(id)) open.delete(id);
      else open.add(id);
      render();
    });
    card.append(h('div', { class: 'section-head' }, toggle, ...actions));
    if (isOpen) card.append(h('div', { class: 'section-content' }, ...content()));
    return card;
  }

  // ---------- 1. Modelos (Estilo VehicleCraft: Categoria + Filtros + 20 cartões 3D + Seed) ----------
  function renderModelos(): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const families = state.recipe.pecas;
    const currentPlan = robot.appearance.personalizacao.tronco.plano;

    // Seletor de Categoria / Plano corporal no topo (fiel ao layout de referência)
    const planSelect = h('select', { class: 'cat-select', 'aria-label': 'Categoria do plano corporal' });
    for (const plan of BODY_PLANS) {
      const opt = h('option', { value: plan }, BODY_PLAN_LABELS[plan]);
      if (plan === currentPlan) opt.setAttribute('selected', 'selected');
      planSelect.append(opt);
    }
    planSelect.value = currentPlan;
    planSelect.addEventListener('change', () => {
      patchCustom({ tronco: { plano: planSelect.value as BodyPlan } });
    });
    const categoryBox = h(
      'div',
      { class: 'cat-block' },
      h('span', { class: 'block-title' }, 'Categoria'),
      h(
        'div',
        { class: 'cat-select-wrap' },
        h('span', { class: 'cat-ico', 'aria-hidden': 'true', html: icon('layers', 16) }),
        planSelect,
        h('span', { class: 'cat-chev', 'aria-hidden': 'true', html: icon('chevron', 14) }),
      ),
    );

    // Catálogo unificado de 20 modelos prontos (11 arquétipos + 9 famílias clássicas)
    const totalCount = ARCHETYPE_PRESETS.length + VISUAL_FAMILIES.length;
    const matchingPresets = ARCHETYPE_PRESETS.filter(
      (p) => modelFilter === 'todos' || PRESET_FILTER[p.id] === modelFilter,
    );
    const matchingFamilies = VISUAL_FAMILIES.filter(
      () => modelFilter === 'todos' || modelFilter === 'classicos',
    );
    const visibleCount = matchingPresets.length + matchingFamilies.length;

    const filterRow = h('div', { class: 'filter-chips', role: 'radiogroup', 'aria-label': 'Filtrar modelos prontos' });
    for (const f of MODEL_FILTERS) {
      const active = f.id === modelFilter;
      const btn = h(
        'button',
        { type: 'button', role: 'radio', 'aria-checked': String(active), class: `filter-chip${active ? ' on' : ''}` },
        f.label,
      );
      btn.addEventListener('click', () => {
        modelFilter = f.id;
        render();
      });
      filterRow.append(btn);
    }

    const modelGrid = h('div', { class: 'model-grid', role: 'radiogroup', 'aria-label': 'Modelos prontos' });

    for (const preset of matchingPresets) {
      const selected = state.recipe.nome === preset.nome;
      const img = h('img', { alt: '', width: '132', height: '132' });
      presetThumb(img, preset);
      const card = h(
        'button',
        { type: 'button', class: `model-card${selected ? ' on' : ''}`, role: 'radio', 'aria-checked': String(selected), title: preset.subtitulo },
        h('span', { class: 'stage' }, img, selected ? h('span', { class: 'badge', html: icon('check', 12) }) : ''),
        h('span', { class: 'model-info' }, h('strong', { class: 'model-name' }, preset.nome), h('small', { class: 'model-sub' }, preset.subtitulo)),
      );
      card.addEventListener('click', () => {
        run({ type: 'personalizacao.preset', id: preset.id });
        toast(`Modelo: ${preset.nome}`);
      });
      modelGrid.append(card);
    }

    for (const familia of matchingFamilies) {
      const m = MOTIFS[familia];
      const selected =
        currentPlan === 'humanoide' &&
        !ARCHETYPE_PRESETS.some((p) => p.nome === state.recipe.nome) &&
        SLOT_IDS.every((slot) => families[slot].familia === familia);
      const img = h('img', { alt: '', width: '132', height: '132' });
      familyThumb(img, familia);
      const card = h(
        'button',
        { type: 'button', class: `model-card${selected ? ' on' : ''}`, role: 'radio', 'aria-checked': String(selected), title: m.inspiracao },
        h('span', { class: 'stage' }, img, selected ? h('span', { class: 'badge', html: icon('check', 12) }) : ''),
        h('span', { class: 'model-info' }, h('strong', { class: 'model-name' }, m.nome), h('small', { class: 'model-sub' }, m.inspiracao)),
      );
      card.addEventListener('click', () => run({ type: 'robo.familia', familia }));
      modelGrid.append(card);
    }

    const modelsBlock = h(
      'div',
      { class: 'models-block' },
      h(
        'div',
        { class: 'models-header' },
        h('span', { class: 'block-title' }, 'Modelos prontos'),
        h('span', { class: 'models-count mono' }, `${visibleCount} de ${totalCount}`),
      ),
      filterRow,
      modelGrid,
    );

    const seed = h('input', { class: 'text-input mono', value: state.seed, 'aria-label': 'Seed', spellcheck: 'false' });
    const roll = h('button', { type: 'button', class: 'btn' }, 'Sortear com esta seed');
    roll.addEventListener('click', () => run({ type: 'robo.sortear', seed: seed.value }));
    seed.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run({ type: 'robo.sortear', seed: seed.value });
    });
    const next = h('button', { type: 'button', class: 'btn ghost' }, 'Próxima seed');
    next.addEventListener('click', () => run({ type: 'robo.proximaSeed' }));

    return [
      categoryBox,
      modelsBlock,
      section('seed', 'Seed determinística', `Atual: #${state.seed}`, () => [
        h('div', { class: 'row' }, seed),
        h('div', { class: 'row' }, roll, next),
        h('p', { class: 'hint' }, 'A mesma seed sempre gera o mesmo robô. Peças travadas na aba Peças ficam no lugar.'),
      ]),
    ];
  }

  // ---------- 2. Peças (ESTRITAMENTE os 6 slots substituíveis!) ----------
  function renderPecas(): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const custom = robot.appearance.personalizacao;
    const headFamily = state.recipe.pecas.cabeca.familia;

    return PART_GROUPS.map(({ slot, label }) => {
      const recipe = state.recipe.pecas[slot];
      const current = findModel(recipe.modelo);
      const locked = state.travas.has(slot);
      const lock = iconButton(
        locked ? 'lock' : 'unlock',
        locked ? `Destravar ${label}` : `Travar ${label} (o Aleatório não troca)`,
        () => run({ type: 'peca.travar', slot, travada: !locked }),
        locked ? 'on' : '',
      );
      lock.setAttribute('aria-pressed', String(locked));
      const dice = iconButton('dice', `Sortear só ${label}`, () => run({ type: 'peca.sortear', slot }));

      let subText = current ? `${current.nome} · ${weaponLabel(current)}` : recipe.modelo;
      if (slot === 'tronco' && (custom.tronco.plano !== 'humanoide' || custom.tronco.largura !== 1 || custom.tronco.aberturaOmbros !== 1)) {
        subText = `${BODY_PLAN_LABELS[custom.tronco.plano]} · Larg. ${Math.round(custom.tronco.largura * 100)}% · Ombros ${Math.round(custom.tronco.aberturaOmbros * 100)}%`;
      }
      if (slot === 'bracoDireito' && custom.bracoDireito.modo !== 'padrao') subText = `Arma/Modo: ${ARM_MODE_LABELS[custom.bracoDireito.modo]}`;
      if (slot === 'bracoEsquerdo' && custom.bracoEsquerdo.modo !== 'padrao') subText = `Arma/Modo: ${ARM_MODE_LABELS[custom.bracoEsquerdo.modo]}`;
      if (slot === 'pernaDireita' && (custom.pernas.locomocao !== 'padrao' || custom.pernas.pe !== 'padrao')) {
        subText = `${LEG_LOCOMOTION_LABELS[custom.pernas.locomocao]} · Pé ${FOOT_TYPE_LABELS[custom.pernas.pe]}`;
      }

      return section(
        slot,
        label,
        subText,
        () => {
          const content: HTMLElement[] = [];

          // Sub-controles embutidos de braço-arma / mão
          if (slot === 'bracoDireito' || slot === 'bracoEsquerdo') {
            const armCfg = slot === 'bracoDireito' ? custom.bracoDireito : custom.bracoEsquerdo;
            const otherKey = slot === 'bracoDireito' ? 'bracoEsquerdo' : 'bracoDireito';
            content.push(
              h(
                'div',
                { class: 'field' },
                h('span', { class: 'label' }, 'Modo do braço (substituir por arma ou membro animal)'),
                chipPicker<ArmMode>(
                  `Modo ${label}`,
                  ARM_MODES.map((m) => ({ value: m, label: ARM_MODE_LABELS[m] })),
                  armCfg.modo,
                  (modo) => patchCustom({ [slot]: { modo } }),
                ),
              ),
            );
            if (armCfg.modo === 'padrao' || armCfg.modo === 'membro') {
              content.push(
                h(
                  'div',
                  { class: 'field' },
                  h('span', { class: 'label' }, 'Tipo de mão'),
                  chipPicker<HandType>(
                    `Mão ${label}`,
                    HAND_TYPES.map((t) => ({ value: t, label: HAND_TYPE_LABELS[t] })),
                    armCfg.mao,
                    (mao) => patchCustom({ [slot]: { mao } }),
                  ),
                ),
              );
            }
            content.push(
              makeSlider(
                'Comprimento',
                armCfg.comprimento,
                0.65,
                1.6,
                0.02,
                1,
                (v) => `${Math.round(v * 100)}%`,
                (v) => patchCustom({ [slot]: { comprimento: v } }, `arm-len:${slot}`),
                `arm-len:${slot}`,
              ),
              makeSlider(
                'Grossura',
                armCfg.grossura,
                0.65,
                1.45,
                0.02,
                1,
                (v) => `${Math.round(v * 100)}%`,
                (v) => patchCustom({ [slot]: { grossura: v } }, `arm-th:${slot}`),
                `arm-th:${slot}`,
              ),
            );
            const mirrorBtn = h('button', { type: 'button', class: 'btn ghost' }, 'Espelhar este modo no outro braço');
            mirrorBtn.addEventListener('click', () => patchCustom({ [otherKey]: { ...armCfg } }));
            content.push(h('div', { class: 'row' }, mirrorBtn));
          }

          // Sub-controles embutidos de pernas & pés animais
          if (slot === 'pernaDireita') {
            content.push(
              h(
                'div',
                { class: 'field' },
                h('span', { class: 'label' }, 'Locomoção das pernas (foguetes, tentáculos, cobra, sereia, aranha…)'),
                chipPicker<LegLocomotion>(
                  'Locomoção',
                  LEG_LOCOMOTIONS.map((l) => ({ value: l, label: LEG_LOCOMOTION_LABELS[l] })),
                  custom.pernas.locomocao,
                  (locomocao) => patchCustom({ pernas: { locomocao } }),
                ),
              ),
            );
            if (custom.pernas.locomocao === 'centopeia' || custom.tronco.plano === 'centopeia') {
              content.push(
                makeSlider(
                  'Segmentos',
                  custom.tronco.segmentosColuna,
                  3,
                  7,
                  1,
                  5,
                  (v) => `${Math.round(v)} pares`,
                  (v) => patchCustom({ tronco: { segmentosColuna: Math.round(v) } }, 'spine-segs-leg'),
                  'spine-segs-leg',
                ),
              );
            }
            content.push(
              h(
                'div',
                { class: 'field' },
                h('span', { class: 'label' }, 'Tipo de pé (galinha, macaco, pata, casco, garra…)'),
                chipPicker<FootType>(
                  'Tipo de pé',
                  FOOT_TYPES.map((f) => ({ value: f, label: FOOT_TYPE_LABELS[f] })),
                  custom.pernas.pe,
                  (pe) => patchCustom({ pernas: { pe } }),
                ),
              ),
              h(
                'div',
                { class: 'field' },
                h('span', { class: 'label' }, 'Dedos'),
                segmented(
                  'Dedos',
                  (['2', '3', '4', '5'] as const).map((d) => ({ value: d, label: `${d} dedos` })),
                  String(custom.pernas.dedos),
                  (d) => patchCustom({ pernas: { dedos: Number(d) as 2 | 3 | 4 | 5 } }),
                ),
              ),
              makeSlider(
                'Garras',
                custom.pernas.tamanhoGarra,
                0.6,
                1.6,
                0.05,
                1,
                (v) => `${Math.round(v * 100)}%`,
                (v) => patchCustom({ pernas: { tamanhoGarra: v } }, 'leg-claw'),
                'leg-claw',
              ),
            );
          }

          // Atalhos rápidos e controles diretos de tronco/ombros
          if (slot === 'cabeca') {
            const jump = h('button', { type: 'button', class: 'btn ghost' }, 'Personalizar crânio, olhos, bico e chifres →');
            jump.addEventListener('click', () => {
              open.add('sub-cabeca');
              setTab('subpecas');
            });
            content.push(h('div', { class: 'row' }, jump));
          }
          if (slot === 'tronco') {
            const tr = custom.tronco;
            content.push(
              h(
                'div',
                { class: 'field' },
                h('span', { class: 'label' }, 'Plano corporal'),
                chipPicker<BodyPlan>(
                  'Plano corporal',
                  BODY_PLANS.map((p) => ({ value: p, label: BODY_PLAN_LABELS[p] })),
                  tr.plano,
                  (plano) => patchCustom({ tronco: { plano } }),
                ),
              ),
              makeSlider('Largura', tr.largura, 0.45, 1.6, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { largura: v } }, 'peca-tr-w'), 'peca-tr-w'),
              makeSlider('Abert. ombros', tr.aberturaOmbros, 0.42, 1.5, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { aberturaOmbros: v } }, 'peca-tr-sh'), 'peca-tr-sh'),
              makeSlider('Ângulo braços', tr.anguloOmbros, -20, 35, 1, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`, (v) => patchCustom({ tronco: { anguloOmbros: v } }, 'peca-tr-ang'), 'peca-tr-ang'),
              makeSlider('Alt. ombros', tr.alturaOmbros, -0.12, 0.12, 0.01, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`, (v) => patchCustom({ tronco: { alturaOmbros: v } }, 'peca-tr-hy'), 'peca-tr-hy'),
            );
            const jump = h('button', { type: 'button', class: 'btn ghost' }, 'Mais ajustes de tronco e postura →');
            jump.addEventListener('click', () => {
              open.add('plano-corporal');
              open.add('tronco-ombros');
              setTab('corpo');
            });
            content.push(h('div', { class: 'row' }, jump));
          }

          // Raridade e catálogo de modelos base
          content.push(
            h(
              'div',
              { class: 'field' },
              h('span', { class: 'label' }, 'Raridade'),
              segmented(
                'Raridade',
                RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] })),
                recipe.raridade,
                (raridade) => run({ type: 'peca.raridade', slot, raridade }),
              ),
            ),
          );
          if (current && current.categoria !== 'nenhuma') {
            const spec = WEAPON_SPECS[current.categoria];
            content.push(h('p', { class: 'hint' }, `Alcance ${spec.range[0]} a ${spec.range[1]} · ${spec.gridRule}`));
          }
          const grid = h('div', { class: 'card-grid', role: 'radiogroup', 'aria-label': label });
          for (const model of modelsFor(slot)) {
            const selected = model.id === recipe.modelo;
            const img = h('img', { alt: '', width: '132', height: '132' });
            partThumb(img, model, state.recipe.chassi, partPalette(robot.appearance, slot, model.familia, headFamily));
            const card = h(
              'button',
              { type: 'button', class: `pick-card${selected ? ' on' : ''}`, role: 'radio', 'aria-checked': String(selected), title: `${model.nome} (${model.id})` },
              h('span', { class: 'stage' }, img, selected ? h('span', { class: 'badge', html: icon('check', 12) }) : ''),
              h('span', { class: 'pick-name' }, model.nome),
              h('span', { class: 'pick-sub' }, weaponLabel(model)),
            );
            card.addEventListener('click', () => run({ type: 'peca.trocar', slot, modelo: model.id }));
            grid.append(card);
          }
          content.push(grid);
          return content;
        },
        [lock, dice],
      );
    });
  }

  // ---------- 3. Subpeças (Cabeça profunda + Cauda na Pelve + Asas no Dorso + Pod nas Costas) ----------
  function renderSubpecas(): HTMLElement[] {
    const custom = studio.robot().appearance.personalizacao;
    const hd = custom.cabeca;

    const headSummary = `${SKULL_SHAPE_LABELS[hd.cranio]} · ${hd.olhosQtd === 'padrao' ? 'olhos padrão' : `${hd.olhosQtd} olho(s)`}`;
    const tailSummary = `${TAIL_TYPE_LABELS[custom.cauda.tipo]} · Pelve/Garupa`;
    const wingSummary = `${WING_TYPE_LABELS[custom.asas.tipo]} · Dorso alto`;
    const backSummary = `${BACK_POD_LABELS[custom.dorso.tipo]} · Costas`;

    return [
      section('sub-cabeca', 'Cabeça · Crânio, Olhos, Boca, Chifres', headSummary, () => [
        makeSlider('Escala X', hd.escalaX, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaX: v } }, 'hd-sx'), 'hd-sx'),
        makeSlider('Escala Y', hd.escalaY, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaY: v } }, 'hd-sy'), 'hd-sy'),
        makeSlider('Escala Z', hd.escalaZ, 0.6, 1.7, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { escalaZ: v } }, 'hd-sz'), 'hd-sz'),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Forma do crânio'),
          chipPicker<SkullShape>('Crânio', SKULL_SHAPES.map((s) => ({ value: s, label: SKULL_SHAPE_LABELS[s] })), hd.cranio, (cranio) => patchCustom({ cabeca: { cranio } })),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Quantidade de olhos (0 a 8)'),
          chipPicker<EyeCountOption>(
            'Qtd. de olhos',
            EYE_COUNTS.map((c) => ({ value: c, label: c === 'padrao' ? 'Padrão' : c })),
            hd.olhosQtd,
            (olhosQtd) => patchCustom({ cabeca: { olhosQtd } }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Tipo de olho'),
          chipPicker<EyeShape>('Forma dos olhos', EYE_SHAPES.map((s) => ({ value: s, label: EYE_SHAPE_LABELS[s] })), hd.olhosForma, (olhosForma) => patchCustom({ cabeca: { olhosForma } })),
        ),
        makeSlider('Tam. olho', hd.olhosTamanho, 0.55, 1.65, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { olhosTamanho: v } }, 'hd-es'), 'hd-es'),
        makeSlider('Separação', hd.olhosAbertura, 0.55, 1.5, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { olhosAbertura: v } }, 'hd-ep'), 'hd-ep'),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Boca / Bico / Quelíceras'),
          chipPicker<MouthType>('Boca', MOUTH_TYPES.map((m) => ({ value: m, label: MOUTH_TYPE_LABELS[m] })), hd.boca, (boca) => patchCustom({ cabeca: { boca } })),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Chifres / Galhada'),
          chipPicker<HornType>('Chifres', HORN_TYPES.map((k) => ({ value: k, label: HORN_TYPE_LABELS[k] })), hd.chifre, (chifre) => patchCustom({ cabeca: { chifre } })),
        ),
        makeSlider('Tam. chifre', hd.chifreTamanho, 0.5, 1.8, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cabeca: { chifreTamanho: v } }, 'hd-hs'), 'hd-hs'),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Orelhas / Antenas'),
          chipPicker<EarType>('Orelhas', EAR_TYPES.map((e) => ({ value: e, label: EAR_TYPE_LABELS[e] })), hd.orelha, (orelha) => patchCustom({ cabeca: { orelha } })),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Crista / Juba / Coroa'),
          chipPicker<CrestType>('Crista', CREST_TYPES.map((c) => ({ value: c, label: CREST_TYPE_LABELS[c] })), hd.crista, (crista) => patchCustom({ cabeca: { crista } })),
        ),
      ]),

      section('sub-cauda', 'Cauda (Pelve / Garupa)', tailSummary, () => [
        h('p', { class: 'hint' }, 'Ancorada na pelve/garupa (socket_tail) — nunca montada nas costas como mochila.'),
        chipPicker<TailType>('Tipo de cauda', TAIL_TYPES.map((t) => ({ value: t, label: TAIL_TYPE_LABELS[t] })), custom.cauda.tipo, (tipo) => patchCustom({ cauda: { tipo } })),
        makeSlider('Comprimento', custom.cauda.comprimento, 0.5, 1.8, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ cauda: { comprimento: v } }, 'tail-len'), 'tail-len'),
        makeSlider('Curvatura', custom.cauda.curva, -1, 1, 0.05, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`, (v) => patchCustom({ cauda: { curva: v } }, 'tail-cur'), 'tail-cur'),
      ]),

      section('sub-asas', 'Asas (Dorso alto)', wingSummary, () => [
        chipPicker<WingType>('Tipo de asa', WING_TYPES.map((w) => ({ value: w, label: WING_TYPE_LABELS[w] })), custom.asas.tipo, (tipo) => patchCustom({ asas: { tipo } })),
        makeSlider('Envergadura', custom.asas.envergadura, 0.6, 1.8, 0.05, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ asas: { envergadura: v } }, 'wing-span'), 'wing-span'),
      ]),

      section('sub-dorso', 'Mochila / Pod (Costas)', backSummary, () => [
        chipPicker<BackPodType>('Equipamento dorsal', BACK_POD_TYPES.map((b) => ({ value: b, label: BACK_POD_LABELS[b] })), custom.dorso.tipo, (tipo) => patchCustom({ dorso: { tipo } })),
      ]),
    ];
  }

  // ---------- 4. Corpo (Plano corporal + Tronco/Ombros estreitáveis + Proporções + Armação) ----------
  function renderCorpo(): HTMLElement[] {
    const state = studio.state();
    const appearance = studio.robot().appearance;
    const custom = appearance.personalizacao;
    const tr = custom.tronco;

    const propRows = PROPORTION_KEYS.map((key) => {
      const [min, max] = PROPORTION_RANGE[key];
      const value = appearance.proporcoes[key];
      return makeSlider(
        PROPORTION_LABELS[key],
        value,
        min,
        max,
        0.01,
        1,
        (v) => `${Math.round(v * 100)}%`,
        (v) => run({ type: 'proporcao.definir', chave: key, valor: v }, { mergeKey: `proporcao:${key}` }),
        `proporcao:${key}`,
      );
    });
    const randomize = h('button', { type: 'button', class: 'btn' }, h('span', { html: icon('dice', 16) }), 'Proporções aleatórias');
    randomize.addEventListener('click', () => run({ type: 'proporcao.sortear' }));
    const resetProps = h('button', { type: 'button', class: 'btn ghost' }, 'Tudo em 100%');
    resetProps.addEventListener('click', () => run({ type: 'proporcao.padrao' }));

    const resetCustom = h('button', { type: 'button', class: 'btn ghost' }, 'Resetar plano e subpeças');
    resetCustom.addEventListener('click', () => run({ type: 'personalizacao.padrao' }));

    const rarity = RARITIES.find((r) => SLOT_IDS.every((slot) => state.recipe.pecas[slot].raridade === r));

    const planContent: HTMLElement[] = [
      chipPicker<BodyPlan>(
        'Plano corporal',
        BODY_PLANS.map((p) => ({ value: p, label: BODY_PLAN_LABELS[p] })),
        tr.plano,
        (plano) => patchCustom({ tronco: { plano } }),
      ),
      h('p', { class: 'hint' }, 'O tronco declara a topologia: humanoide, ave, quadrúpede, aranha (8 pernas), centopeia ou centauro.'),
    ];
    if (tr.plano === 'centopeia' || custom.pernas.locomocao === 'centopeia') {
      planContent.push(
        makeSlider(
          'Segmentos',
          tr.segmentosColuna,
          3,
          7,
          1,
          5,
          (v) => `${Math.round(v)} seg`,
          (v) => patchCustom({ tronco: { segmentosColuna: Math.round(v) } }, 'spine-segs'),
          'spine-segs',
        ),
      );
    }

    return [
      section('plano-corporal', 'Plano corporal', BODY_PLAN_LABELS[tr.plano], () => planContent),
      section(
        'tronco-ombros',
        'Tronco & Ombros',
        `Largura ${Math.round(tr.largura * 100)}% · Ombros ${Math.round(tr.aberturaOmbros * 100)}%`,
        () => [
          makeSlider('Largura', tr.largura, 0.45, 1.6, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { largura: v } }, 'tr-w'), 'tr-w'),
          makeSlider('Abert. ombros', tr.aberturaOmbros, 0.42, 1.5, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { aberturaOmbros: v } }, 'tr-sh'), 'tr-sh'),
          makeSlider('Ângulo ombro', tr.anguloOmbros, -20, 35, 1, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`, (v) => patchCustom({ tronco: { anguloOmbros: v } }, 'tr-ang'), 'tr-ang'),
          makeSlider('Altura ombro', tr.alturaOmbros, -0.12, 0.12, 0.01, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}cm`, (v) => patchCustom({ tronco: { alturaOmbros: v } }, 'tr-hy'), 'tr-hy'),
          makeSlider('Profundidade', tr.profundidade, 0.55, 1.65, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { profundidade: v } }, 'tr-d'), 'tr-d'),
          makeSlider('Postura', tr.postura, -10, 45, 1, 0, (v) => `${Math.round(v)}°`, (v) => patchCustom({ tronco: { postura: v } }, 'tr-pos'), 'tr-pos'),
          makeSlider('Quadris', tr.aberturaQuadris, 0.55, 1.45, 0.02, 1, (v) => `${Math.round(v * 100)}%`, (v) => patchCustom({ tronco: { aberturaQuadris: v } }, 'tr-hip'), 'tr-hip'),
          h('p', { class: 'hint' }, 'Reduza Largura e Abertura dos ombros para encostar os braços bem rente ao tronco estreito.'),
          h('div', { class: 'row' }, resetCustom),
        ],
      ),
      section('armacao', 'Armação', CHASSIS[state.recipe.chassi].label, () => [
        segmented(
          'Armação',
          CHASSIS_IDS.map((id) => ({ value: id, label: CHASSIS[id].label.replace('Armação ', '') })),
          state.recipe.chassi,
          (chassi: ChassisId) => run({ type: 'robo.armacao', chassi }),
        ),
      ]),
      section('proporcoes', 'Proporções gerais', 'Escala global de altura e membros', () => [...propRows, h('div', { class: 'row' }, randomize, resetProps)]),
      section('raridade', 'Raridade do robô', rarity ? RARITY_LABELS[rarity] : 'Misturada', () => [
        segmented(
          'Raridade de todas as peças',
          RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] })),
          rarity ?? ('' as Rarity),
          (raridade) => run({ type: 'robo.raridade', raridade }),
        ),
      ]),
    ];
  }

  // ---------- 5. Cores (Robô inteiro + estritamente os 6 slots substituíveis) ----------
  function renderCores(): HTMLElement[] {
    const robot = studio.robot();
    const appearance = robot.appearance;
    const slotForPreview = paintTarget === 'robo' ? 'tronco' : paintTarget;
    const placed = robot.parts.find((p) => p.slot === slotForPreview);
    const shown: Palette = placed?.palette ?? robot.framePalette;
    const overrides = paintTarget === 'robo' ? appearance.cores : (appearance.coresPorEncaixe[paintTarget] ?? {});
    const slotArg = paintTarget === 'robo' ? {} : { slot: paintTarget };

    const targets = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Onde pintar' });
    for (const target of ['robo', ...LOOT_SLOT_IDS] as const) {
      const selected = target === paintTarget;
      const custom = target !== 'robo' && appearance.coresPorEncaixe[target] !== undefined;
      const chip = h(
        'button',
        { type: 'button', role: 'radio', 'aria-checked': String(selected), class: `chip${selected ? ' on' : ''}${custom ? ' custom' : ''}` },
        target === 'robo' ? 'Robô inteiro' : SLOT_LABELS[target],
      );
      chip.addEventListener('click', () => {
        paintTarget = target;
        render();
      });
      targets.append(chip);
    }

    const regions = MATERIAL_REGIONS.map((region) => {
      const input = h('input', { type: 'color', value: shown[region].toLowerCase(), 'aria-label': `Cor de ${REGION_LABELS[region].nome}` });
      const hex = h('span', { class: 'mono hex' }, shown[region]);
      input.addEventListener('input', () => {
        quiet = true;
        hex.textContent = input.value.toUpperCase();
        run({ type: 'cores.definir', regiao: region, cor: input.value, ...slotArg }, { mergeKey: `cor:${paintTarget}:${region}` });
        quiet = false;
      });
      input.addEventListener('change', render);
      const changed = overrides[region] !== undefined;
      const reset = iconButton('reset', `Voltar ${REGION_LABELS[region].nome} à cor de fábrica`, () => run({ type: 'cores.limparRegiao', regiao: region, ...slotArg }));
      if (!changed) reset.disabled = true;
      return h(
        'div',
        { class: 'color-row' },
        h('label', { class: 'swatch-input' }, input),
        h('span', { class: 'color-text' }, h('strong', {}, REGION_LABELS[region].nome), h('small', {}, REGION_LABELS[region].dica)),
        hex,
        reset,
      );
    });

    const paletteCard = (name: string, palette: Palette, onPick: () => void): HTMLElement => {
      const card = h('button', { type: 'button', class: 'palette-card' }, swatchStrip(palette), h('span', {}, name));
      card.addEventListener('click', onPick);
      return card;
    };
    const factory = h(
      'div',
      { class: 'palette-grid' },
      ...VISUAL_FAMILIES.map((f) => paletteCard(MOTIFS[f].nome, MOTIFS[f].paleta, () => run({ type: 'cores.paleta', paleta: MOTIFS[f].paleta, ...slotArg }))),
    );
    const presets = h(
      'div',
      { class: 'palette-grid' },
      ...PRESET_PALETTES.map((p) => paletteCard(p.nome, p.paleta, () => run({ type: 'cores.paleta', paleta: p.paleta, ...slotArg }))),
    );

    const randomize = h('button', { type: 'button', class: 'btn' }, h('span', { html: icon('dice', 16) }), 'Cores aleatórias');
    randomize.addEventListener('click', () => run({ type: 'cores.sortear' }));
    const clear = h('button', { type: 'button', class: 'btn ghost' }, 'Voltar às cores de fábrica');
    clear.addEventListener('click', () => run({ type: 'cores.limpar', ...slotArg }));

    return [
      section('cores-modo', 'Esquema', `${MODE_LABELS[appearance.modoCores]} · ${FINISH_LABELS[appearance.acabamento]}`, () => [
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Cores de fábrica'),
          segmented(
            'Cores de fábrica',
            PALETTE_MODES.map((m) => ({ value: m, label: MODE_LABELS[m] })),
            appearance.modoCores,
            (modo) => run({ type: 'cores.modo', modo }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('span', { class: 'label' }, 'Acabamento'),
          segmented(
            'Acabamento',
            FINISHES.map((f) => ({ value: f, label: FINISH_LABELS[f] })),
            appearance.acabamento,
            (acabamento) => run({ type: 'acabamento.definir', acabamento }),
          ),
        ),
      ]),
      section('cores-regioes', 'Pintura', paintTarget === 'robo' ? 'Robô inteiro' : SLOT_LABELS[paintTarget], () => [targets, ...regions, h('div', { class: 'row' }, randomize, clear)]),
      section('cores-fabrica', 'Paletas de fábrica', 'As cores de cada família', () => [factory]),
      section('cores-prontas', 'Paletas prontas', 'Herói, vilão, camuflado e outras', () => [presets]),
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
          'aria-selected': String(selected),
          tabindex: selected ? '0' : '-1',
          class: selected ? 'on' : '',
          html: `${icon(t.icon, 15)}<span>${t.label}</span>`,
        });
        button.addEventListener('click', () => setTab(t.id));
        return button;
      }),
    );
    const content =
      tab === 'modelos'
        ? renderModelos()
        : tab === 'pecas'
          ? renderPecas()
          : tab === 'subpecas'
            ? renderSubpecas()
            : tab === 'corpo'
              ? renderCorpo()
              : renderCores();
    body.replaceChildren(...content);
    body.scrollTop = scroll;
  }

  function setTab(next: TabId): void {
    if (next !== tab) body.scrollTop = 0;
    tab = next;
    render();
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

  return { render, setTab };
}
