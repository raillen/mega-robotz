// Painel "Personalização": o mesmo desenho do VehicleCraft (abas no topo, seções que abrem e fecham,
// escolha de peça sempre por cartão com miniatura, enums em botões segmentados). Só chama comandos do estúdio.

import { PALETTE_MODES, PRESET_PALETTES, PROPORTION_KEYS, PROPORTION_RANGE, FINISHES, partPalette, type Finish, type PaletteMode, type ProportionKey } from '../model/appearance.ts';
import { findModel, modelsFor, type PartModel } from '../model/catalog.ts';
import { CHASSIS } from '../model/chassis.ts';
import { CHASSIS_IDS, MATERIAL_REGIONS, RARITIES, SLOT_IDS, VISUAL_FAMILIES, type ChassisId, type MaterialRegion, type Palette, type Rarity, type SlotId } from '../model/contract.ts';
import { MOTIFS } from '../model/motifs.ts';
import { WEAPON_SPECS } from '../model/weapons.ts';
import type { DispatchOptions, Studio, StudioCommand } from '../studio/studio.ts';
import { icon } from './icons.ts';
import { familyThumb, partThumb } from './thumbs.ts';

export type TabId = 'modelos' | 'pecas' | 'cores' | 'corpo';

const TABS: readonly { id: TabId; label: string; icon: Parameters<typeof icon>[0] }[] = [
  { id: 'modelos', label: 'Modelos', icon: 'robot' },
  { id: 'pecas', label: 'Peças', icon: 'layers' },
  { id: 'cores', label: 'Cores', icon: 'palette' },
  { id: 'corpo', label: 'Corpo', icon: 'body' },
];

/** As pernas aparecem como um grupo só: trocar uma troca a outra. */
const PART_GROUPS: readonly { slot: SlotId; label: string }[] = [
  { slot: 'cabeca', label: 'Cabeça' },
  { slot: 'tronco', label: 'Tronco' },
  { slot: 'bracoDireito', label: 'Braço direito' },
  { slot: 'bracoEsquerdo', label: 'Braço esquerdo' },
  { slot: 'pernaDireita', label: 'Pernas' },
  { slot: 'acessorio', label: 'Costas' },
];

export const SLOT_LABELS: Readonly<Record<SlotId, string>> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoDireito: 'Braço direito',
  bracoEsquerdo: 'Braço esquerdo',
  pernaDireita: 'Perna direita',
  pernaEsquerda: 'Perna esquerda',
  acessorio: 'Costas',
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

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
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

/** Grupo de botões segmentados com o padrão radiogroup (setas trocam a opção). */
function segmented<T extends string>(label: string, options: readonly { value: T; label: string }[], value: T, onPick: (value: T) => void): HTMLElement {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map((option) => {
    const selected = option.value === value;
    const button = h('button', { type: 'button', role: 'radio', 'aria-checked': String(selected), tabindex: selected ? '0' : '-1', class: selected ? 'on' : '' }, option.label);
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
  let tab: TabId = 'pecas';
  const open = new Set<string>(['cabeca', 'cores-regioes', 'proporcoes']);
  let paintTarget: SlotId | 'robo' = 'robo';
  /** Enquanto o usuário arrasta um controle, o painel não se redesenha (o controle sumiria da mão dele). */
  let quiet = false;

  const tabBar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções da personalização' });
  const body = h('div', { class: 'panel-body', role: 'tabpanel' });
  const robotName = h('input', { class: 'name-input', 'aria-label': 'Nome do robô', maxlength: '40', spellcheck: 'false' });
  robotName.addEventListener('change', () => run({ type: 'robo.nome', nome: robotName.value }));
  host.append(
    h('header', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Personalização'), robotName)),
    tabBar,
    body,
  );

  function run(command: StudioCommand, options?: DispatchOptions): void {
    const result = studio.dispatch(command, options);
    if (!result.ok && result.message) toast(result.message);
  }

  function section(id: string, title: string, subtitle: string, content: () => HTMLElement[], actions: HTMLElement[] = []): HTMLElement {
    const isOpen = open.has(id);
    const card = h('section', { class: `section-card${isOpen ? ' open' : ''}` });
    const toggle = h('button', { type: 'button', class: 'section-toggle', 'aria-expanded': String(isOpen) }, h('span', { class: 'section-title' }, h('strong', {}, title), h('small', {}, subtitle)), h('span', { class: 'chev', html: icon('chevron', 16) }));
    toggle.addEventListener('click', () => {
      if (open.has(id)) open.delete(id);
      else open.add(id);
      render();
    });
    card.append(h('div', { class: 'section-head' }, toggle, ...actions));
    if (isOpen) card.append(h('div', { class: 'section-content' }, ...content()));
    return card;
  }

  // ---------- Modelos ----------
  function renderModelos(): HTMLElement[] {
    const state = studio.state();
    const families = state.recipe.pecas;
    const grid = h('div', { class: 'card-grid' });
    for (const familia of VISUAL_FAMILIES) {
      const m = MOTIFS[familia];
      const selected = SLOT_IDS.every((slot) => families[slot].familia === familia);
      const img = h('img', { alt: '', width: '132', height: '132' });
      familyThumb(img, familia);
      const card = h('button', { type: 'button', class: `pick-card${selected ? ' on' : ''}`, role: 'radio', 'aria-checked': String(selected), title: m.inspiracao }, h('span', { class: 'stage' }, img, selected ? h('span', { class: 'badge', html: icon('check', 12) }) : ''), h('span', { class: 'pick-name' }, m.nome), h('span', { class: 'pick-sub' }, m.inspiracao));
      card.addEventListener('click', () => run({ type: 'robo.familia', familia }));
      grid.append(card);
    }

    const seed = h('input', { class: 'text-input mono', value: state.seed, 'aria-label': 'Seed', spellcheck: 'false' });
    const roll = h('button', { type: 'button', class: 'btn' }, 'Sortear com esta seed');
    roll.addEventListener('click', () => run({ type: 'robo.sortear', seed: seed.value }));
    seed.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run({ type: 'robo.sortear', seed: seed.value });
    });
    const next = h('button', { type: 'button', class: 'btn ghost' }, 'Próxima seed');
    next.addEventListener('click', () => run({ type: 'robo.proximaSeed' }));

    return [
      section('fabrica', 'Robôs de fábrica', 'Um robô de vitrine por família', () => [h('div', { role: 'radiogroup', 'aria-label': 'Família' }, grid)]),
      section('seed', 'Seed', 'A mesma seed sempre dá o mesmo robô', () => [h('div', { class: 'row' }, seed), h('div', { class: 'row' }, roll, next), h('p', { class: 'hint' }, 'Peças travadas na aba Peças continuam no lugar.')]),
    ];
  }

  // ---------- Peças ----------
  function renderPecas(): HTMLElement[] {
    const state = studio.state();
    const robot = studio.robot();
    const headFamily = state.recipe.pecas.cabeca.familia;
    return PART_GROUPS.map(({ slot, label }) => {
      const recipe = state.recipe.pecas[slot];
      const current = findModel(recipe.modelo);
      const locked = state.travas.has(slot);
      const lock = iconButton(locked ? 'lock' : 'unlock', locked ? `Destravar ${label}` : `Travar ${label} (o Aleatório não troca)`, () => run({ type: 'peca.travar', slot, travada: !locked }), locked ? 'on' : '');
      lock.setAttribute('aria-pressed', String(locked));
      const dice = iconButton('dice', `Sortear só ${label}`, () => run({ type: 'peca.sortear', slot }));
      return section(slot, label, current ? `${current.nome} · ${weaponLabel(current)}` : recipe.modelo, () => {
        const grid = h('div', { class: 'card-grid', role: 'radiogroup', 'aria-label': label });
        for (const model of modelsFor(slot)) {
          const selected = model.id === recipe.modelo;
          const img = h('img', { alt: '', width: '132', height: '132' });
          partThumb(img, model, state.recipe.chassi, partPalette(robot.appearance, slot, model.familia, headFamily));
          const card = h('button', { type: 'button', class: `pick-card${selected ? ' on' : ''}`, role: 'radio', 'aria-checked': String(selected), title: `${model.nome} (${model.id})` }, h('span', { class: 'stage' }, img, selected ? h('span', { class: 'badge', html: icon('check', 12) }) : ''), h('span', { class: 'pick-name' }, model.nome), h('span', { class: 'pick-sub' }, weaponLabel(model)));
          card.addEventListener('click', () => run({ type: 'peca.trocar', slot, modelo: model.id }));
          grid.append(card);
        }
        const content: HTMLElement[] = [h('div', { class: 'field' }, h('span', { class: 'label' }, 'Raridade'), segmented('Raridade', RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] })), recipe.raridade, (raridade) => run({ type: 'peca.raridade', slot, raridade })))];
        if (current && current.categoria !== 'nenhuma') {
          const spec = WEAPON_SPECS[current.categoria];
          content.push(h('p', { class: 'hint' }, `Alcance ${spec.range[0]} a ${spec.range[1]} · ${spec.gridRule}`));
        }
        content.push(grid);
        return content;
      }, [lock, dice]);
    });
  }

  // ---------- Cores ----------
  function renderCores(): HTMLElement[] {
    const robot = studio.robot();
    const appearance = robot.appearance;
    const slotForPreview = paintTarget === 'robo' ? 'tronco' : paintTarget;
    const placed = robot.parts.find((p) => p.slot === slotForPreview);
    const shown: Palette = placed?.palette ?? robot.framePalette;
    const overrides = paintTarget === 'robo' ? appearance.cores : (appearance.coresPorEncaixe[paintTarget] ?? {});
    const slotArg = paintTarget === 'robo' ? {} : { slot: paintTarget };

    const targets = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Onde pintar' });
    for (const target of ['robo', ...SLOT_IDS] as const) {
      const selected = target === paintTarget;
      const custom = target !== 'robo' && appearance.coresPorEncaixe[target] !== undefined;
      const chip = h('button', { type: 'button', role: 'radio', 'aria-checked': String(selected), class: `chip${selected ? ' on' : ''}${custom ? ' custom' : ''}` }, target === 'robo' ? 'Robô inteiro' : SLOT_LABELS[target]);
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
      return h('div', { class: 'color-row' }, h('label', { class: 'swatch-input' }, input), h('span', { class: 'color-text' }, h('strong', {}, REGION_LABELS[region].nome), h('small', {}, REGION_LABELS[region].dica)), hex, reset);
    });

    const paletteCard = (name: string, palette: Palette, onPick: () => void): HTMLElement => {
      const card = h('button', { type: 'button', class: 'palette-card' }, swatchStrip(palette), h('span', {}, name));
      card.addEventListener('click', onPick);
      return card;
    };
    const factory = h('div', { class: 'palette-grid' }, ...VISUAL_FAMILIES.map((f) => paletteCard(MOTIFS[f].nome, MOTIFS[f].paleta, () => run({ type: 'cores.paleta', paleta: MOTIFS[f].paleta, ...slotArg }))));
    const presets = h('div', { class: 'palette-grid' }, ...PRESET_PALETTES.map((p) => paletteCard(p.nome, p.paleta, () => run({ type: 'cores.paleta', paleta: p.paleta, ...slotArg }))));

    const randomize = h('button', { type: 'button', class: 'btn' }, h('span', { html: icon('dice', 16) }), 'Cores aleatórias');
    randomize.addEventListener('click', () => run({ type: 'cores.sortear' }));
    const clear = h('button', { type: 'button', class: 'btn ghost' }, 'Voltar às cores de fábrica');
    clear.addEventListener('click', () => run({ type: 'cores.limpar', ...slotArg }));

    return [
      section('cores-modo', 'Esquema', `${MODE_LABELS[appearance.modoCores]} · ${FINISH_LABELS[appearance.acabamento]}`, () => [
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Cores de fábrica'), segmented('Cores de fábrica', PALETTE_MODES.map((m) => ({ value: m, label: MODE_LABELS[m] })), appearance.modoCores, (modo) => run({ type: 'cores.modo', modo }))),
        h('p', { class: 'hint' }, appearance.modoCores === 'unica' ? 'Todas as peças usam a cor da família da cabeça.' : 'Cada peça mantém a cor da própria família.'),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Acabamento'), segmented('Acabamento', FINISHES.map((f) => ({ value: f, label: FINISH_LABELS[f] })), appearance.acabamento, (acabamento) => run({ type: 'acabamento.definir', acabamento }))),
      ]),
      section('cores-regioes', 'Pintura', paintTarget === 'robo' ? 'Robô inteiro' : SLOT_LABELS[paintTarget], () => [targets, ...regions, h('div', { class: 'row' }, randomize, clear)]),
      section('cores-fabrica', 'Paletas de fábrica', 'As cores de cada família', () => [factory]),
      section('cores-prontas', 'Paletas prontas', 'Herói, vilão, camuflado e outras', () => [presets]),
    ];
  }

  // ---------- Corpo ----------
  function renderCorpo(): HTMLElement[] {
    const state = studio.state();
    const appearance = studio.robot().appearance;
    const rows = PROPORTION_KEYS.map((key) => {
      const [min, max] = PROPORTION_RANGE[key];
      const value = appearance.proporcoes[key];
      const output = h('output', { class: 'mono' }, `${Math.round(value * 100)}%`);
      const slider = h('input', { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(value), 'aria-label': PROPORTION_LABELS[key] });
      slider.addEventListener('input', () => {
        quiet = true;
        output.textContent = `${Math.round(Number(slider.value) * 100)}%`;
        run({ type: 'proporcao.definir', chave: key, valor: Number(slider.value) }, { mergeKey: `proporcao:${key}` });
        quiet = false;
      });
      slider.addEventListener('change', render);
      const reset = iconButton('reset', `Voltar ${PROPORTION_LABELS[key]} a 100%`, () => run({ type: 'proporcao.definir', chave: key, valor: 1 }));
      if (value === 1) reset.disabled = true;
      return h('div', { class: 'slider-row' }, h('span', { class: 'label' }, PROPORTION_LABELS[key]), slider, output, reset);
    });
    const randomize = h('button', { type: 'button', class: 'btn' }, h('span', { html: icon('dice', 16) }), 'Proporções aleatórias');
    randomize.addEventListener('click', () => run({ type: 'proporcao.sortear' }));
    const reset = h('button', { type: 'button', class: 'btn ghost' }, 'Tudo em 100%');
    reset.addEventListener('click', () => run({ type: 'proporcao.padrao' }));

    const rarity = RARITIES.find((r) => SLOT_IDS.every((slot) => state.recipe.pecas[slot].raridade === r));
    return [
      section('armacao', 'Armação', CHASSIS[state.recipe.chassi].label, () => [
        segmented('Armação', CHASSIS_IDS.map((id) => ({ value: id, label: CHASSIS[id].label.replace('Armação ', '') })), state.recipe.chassi, (chassi: ChassisId) => run({ type: 'robo.armacao', chassi })),
        h('p', { class: 'hint' }, 'A larga tem ombros e quadril afastados; a esguia é mais estreita e alta.'),
      ]),
      section('proporcoes', 'Proporções', 'Muda o corpo sem mudar as peças', () => [...rows, h('div', { class: 'row' }, randomize, reset)]),
      section('raridade', 'Raridade do robô', rarity ? RARITY_LABELS[rarity] : 'Misturada', () => [
        segmented('Raridade de todas as peças', RARITIES.map((r) => ({ value: r, label: RARITY_LABELS[r] })), rarity ?? ('' as Rarity), (raridade) => run({ type: 'robo.raridade', raridade })),
        h('p', { class: 'hint' }, 'Raridade maior soma detalhes: frisos, aletas e luzes.'),
      ]),
    ];
  }

  function render(): void {
    if (quiet) return;
    const scroll = body.scrollTop;
    robotName.value = studio.state().recipe.nome;
    tabBar.replaceChildren(
      ...TABS.map((t) => {
        const selected = t.id === tab;
        const button = h('button', { type: 'button', role: 'tab', 'aria-selected': String(selected), tabindex: selected ? '0' : '-1', class: selected ? 'on' : '', html: `${icon(t.icon, 16)}<span>${t.label}</span>` });
        button.addEventListener('click', () => setTab(t.id));
        return button;
      }),
    );
    const content = tab === 'modelos' ? renderModelos() : tab === 'pecas' ? renderPecas() : tab === 'cores' ? renderCores() : renderCorpo();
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
