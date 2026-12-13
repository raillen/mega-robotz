// Estado do estúdio, sem DOM: a interface só chama comandos e redesenha.
// Mesmo desenho do VehicleCraft: toda ação é um comando com nome, o histórico guarda receitas inteiras
// (desfazer e refazer são baratos porque a receita é pequena) e arrastar um controle deslizante vira
// UM passo do histórico, não cem.

import { createComponentRng, generateNextDeterministicSeed, hashStringFnv1a } from '../core/random/prng.ts';
import { buildRobot, recipeFromModel, rollRobot, type Robot, type RobotRecipe } from '../generators/robot.ts';
import { GENERATOR_VERSION } from '../generators/part.ts';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PROPORTIONS,
  PROPORTION_KEYS,
  PROPORTION_RANGE,
  PRESET_PALETTES,
  clampProportion,
  isHexColor,
  resolveAppearance,
  type Appearance,
  type Finish,
  type PaletteMode,
  type ProportionKey,
} from '../model/appearance.ts';
import { findModel, modelsFor } from '../model/catalog.ts';
import { RARITIES, SLOT_IDS, VISUAL_FAMILIES, type ChassisId, type MaterialRegion, type Palette, type Rarity, type SlotId, type VisualFamily } from '../model/contract.ts';
import {
  ARCHETYPE_PRESETS,
  DEFAULT_CUSTOMIZATION,
  resolveCustomization,
  type RobotCustomizationInput,
} from '../model/customization.ts';
import {
  DEFAULT_PBR_CONFIG,
  PBR_MATERIAL_PRESETS,
  cleanPbrLayer,
  isValidPbrImageDataUrl,
  resolvePbrConfig,
  type PbrConfig,
  type PbrLayerOverride,
  type PbrMapChannel,
  type PbrRegionScope,
} from '../model/pbr-material.ts';
import { MOTIFS } from '../model/motifs.ts';
import { parseRecipe } from './recipe-io.ts';

export interface StudioState {
  readonly seed: string;
  readonly recipe: RobotRecipe;
  /** Encaixes travados: o "Aleatório" não troca a peça deles. */
  readonly travas: ReadonlySet<SlotId>;
}

export type StudioCommand =
  | { readonly type: 'robo.sortear'; readonly seed?: string }
  | { readonly type: 'robo.proximaSeed' }
  | { readonly type: 'robo.familia'; readonly familia: VisualFamily }
  | { readonly type: 'robo.nome'; readonly nome: string }
  | { readonly type: 'robo.armacao'; readonly chassi: ChassisId }
  | { readonly type: 'robo.raridade'; readonly raridade: Rarity }
  | { readonly type: 'peca.trocar'; readonly slot: SlotId; readonly modelo: string }
  | { readonly type: 'peca.raridade'; readonly slot: SlotId; readonly raridade: Rarity }
  | { readonly type: 'peca.travar'; readonly slot: SlotId; readonly travada: boolean }
  | { readonly type: 'peca.sortear'; readonly slot: SlotId }
  | { readonly type: 'cores.modo'; readonly modo: PaletteMode }
  | { readonly type: 'cores.definir'; readonly regiao: MaterialRegion; readonly cor: string; readonly slot?: SlotId }
  | { readonly type: 'cores.paleta'; readonly paleta: Palette; readonly slot?: SlotId }
  | { readonly type: 'cores.limpar'; readonly slot?: SlotId }
  | { readonly type: 'cores.limparRegiao'; readonly regiao: MaterialRegion; readonly slot?: SlotId }
  | { readonly type: 'cores.sortear'; readonly seed?: string }
  | { readonly type: 'acabamento.definir'; readonly acabamento: Finish }
  | { readonly type: 'proporcao.definir'; readonly chave: ProportionKey; readonly valor: number }
  | { readonly type: 'proporcao.padrao' }
  | { readonly type: 'proporcao.sortear'; readonly seed?: string }
  | { readonly type: 'personalizacao.definir'; readonly patch: RobotCustomizationInput }
  | { readonly type: 'personalizacao.preset'; readonly id: string }
  | { readonly type: 'personalizacao.padrao' }
  | { readonly type: 'pbr.definir'; readonly slot?: SlotId; readonly regiao?: PbrRegionScope; readonly patch: Partial<PbrLayerOverride> }
  | { readonly type: 'pbr.imagem'; readonly slot?: SlotId; readonly regiao?: PbrRegionScope; readonly canal: PbrMapChannel; readonly dataUrl: string | null }
  | { readonly type: 'pbr.preset'; readonly slot?: SlotId; readonly regiao?: PbrRegionScope; readonly presetId: string }
  | { readonly type: 'pbr.limpar'; readonly slot?: SlotId; readonly regiao?: PbrRegionScope; readonly campo?: keyof PbrLayerOverride }
  | { readonly type: 'receita.carregar'; readonly json: string };

export interface DispatchOptions {
  /**
   * Junta este comando ao passo anterior do histórico quando a chave for a mesma
   * (ex.: arrastar o controle de altura gera um passo só).
   */
  readonly mergeKey?: string;
}

export interface DispatchResult {
  readonly ok: boolean;
  readonly message?: string;
}

export interface Studio {
  readonly state: () => StudioState;
  readonly robot: () => Robot;
  readonly dispatch: (command: StudioCommand, options?: DispatchOptions) => DispatchResult;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly canUndo: () => boolean;
  readonly canRedo: () => boolean;
  /** Chamado depois de cada mudança de estado (comando, desfazer, refazer). */
  readonly subscribe: (listener: () => void) => () => void;
}

const HISTORY_LIMIT = 100;

function appearanceOf(recipe: RobotRecipe): Appearance {
  return resolveAppearance(recipe.aparencia);
}

function withAppearance(recipe: RobotRecipe, patch: Partial<Appearance>): RobotRecipe {
  return { ...recipe, aparencia: { ...appearanceOf(recipe), ...patch } };
}

function updatePbrScope(
  pbr: PbrConfig,
  slot: SlotId | undefined,
  regiao: PbrRegionScope,
  updater: (current: PbrLayerOverride | undefined) => PbrLayerOverride | null,
): PbrConfig {
  if (slot) {
    const slotMap = { ...(pbr.porEncaixe[slot] ?? {}) };
    const nextLayer = updater(slotMap[regiao]);
    if (nextLayer) slotMap[regiao] = nextLayer;
    else delete slotMap[regiao];
    const porEncaixe = { ...pbr.porEncaixe };
    if (Object.keys(slotMap).length > 0) porEncaixe[slot] = slotMap;
    else delete porEncaixe[slot];
    return resolvePbrConfig({ robo: pbr.robo, porEncaixe });
  }
  const robo = { ...pbr.robo };
  const nextLayer = updater(robo[regiao]);
  if (nextLayer) robo[regiao] = nextLayer;
  else delete robo[regiao];
  return resolvePbrConfig({ robo, porEncaixe: pbr.porEncaixe });
}

/** As pernas andam em par: trocar uma troca a outra pelo modelo espelhado (-PD/-PE). Braços são livres. */
export function pairedSlot(slot: SlotId): SlotId | null {
  if (slot === 'pernaDireita') return 'pernaEsquerda';
  if (slot === 'pernaEsquerda') return 'pernaDireita';
  return null;
}

function pairedModelId(id: string, slot: SlotId): string {
  return slot === 'pernaDireita' ? id.replace(/-PE$/, '-PD') : id.replace(/-PD$/, '-PE');
}

function setPart(recipe: RobotRecipe, slot: SlotId, modelo: string, seed?: string, raridade?: Rarity): RobotRecipe {
  const model = findModel(modelo);
  if (!model || model.encaixe !== slot) return recipe;
  const current = recipe.pecas[slot];
  let next: RobotRecipe = { ...recipe, pecas: { ...recipe.pecas, [slot]: recipeFromModel(model, seed ?? current.seed, raridade ?? current.raridade) } };
  const pair = pairedSlot(slot);
  if (pair) {
    const twin = findModel(pairedModelId(model.id, pair));
    const other = next.pecas[pair];
    if (twin && twin.encaixe === pair) {
      next = { ...next, pecas: { ...next.pecas, [pair]: recipeFromModel(twin, seed ? `${seed}:par` : other.seed, raridade ?? other.raridade) } };
    }
  }
  return next;
}

/** Robô de vitrine de uma família: todas as peças do mesmo motivo, braço esquerdo com a segunda arma. */
export function familyRecipe(familia: VisualFamily, seed: string, raridade: Rarity = 'rara'): RobotRecipe {
  const m = MOTIFS[familia];
  const pecas = {} as Record<SlotId, ReturnType<typeof recipeFromModel>>;
  for (const slot of SLOT_IDS) {
    const options = modelsFor(slot).filter((model) => model.familia === familia);
    const model = options[slot === 'bracoEsquerdo' ? 1 % options.length : 0];
    if (!model) throw new Error(`A família ${familia} não tem peça de ${slot}.`);
    pecas[slot] = recipeFromModel(model, `${seed}:${slot}`, raridade);
  }
  return { nome: m.nome, chassi: m.esguio ? 'esguia' : 'larga', pecas };
}

function randomPalette(seed: string): Palette {
  const rng = createComponentRng(seed, 'cores', GENERATOR_VERSION, 'paleta');
  // Metade das vezes pega uma paleta pronta ou de fábrica (sempre bonita); na outra metade monta uma por cor.
  const factory = VISUAL_FAMILIES.map((f) => MOTIFS[f].paleta);
  const presets = PRESET_PALETTES.map((p) => p.paleta);
  if (rng.nextBoolean(0.5)) return rng.pickOne([...factory, ...presets]);
  const hue = rng.nextRange(0, 360);
  const accentHue = (hue + rng.pickOne([150, 180, 210, 30])) % 360;
  return {
    placa: hslToHex(hue, rng.nextRange(0.45, 0.75), rng.nextRange(0.45, 0.62)),
    acento: hslToHex(accentHue, rng.nextRange(0.7, 0.9), rng.nextRange(0.5, 0.6)),
    junta: hslToHex(hue, 0.12, 0.14),
    emissivo: hslToHex(rng.nextRange(0, 360), 1, 0.65),
  };
}

export function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number): number => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const hex = (v: number): string => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`.toUpperCase();
}

function apply(state: StudioState, command: StudioCommand): StudioState | string {
  const { recipe } = state;
  switch (command.type) {
    case 'robo.sortear': {
      const seed = command.seed?.trim() || state.seed;
      const rolled = rollRobot(seed, recipe.chassi, recipe.nome);
      const pecas = { ...rolled.pecas };
      for (const slot of state.travas) pecas[slot] = recipe.pecas[slot];
      return { ...state, seed, recipe: { ...recipe, pecas } };
    }
    case 'robo.proximaSeed':
      return apply({ ...state, seed: generateNextDeterministicSeed(state.seed, 1) }, { type: 'robo.sortear' });
    case 'robo.familia': {
      const base = familyRecipe(command.familia, state.seed);
      const pecas = { ...base.pecas };
      for (const slot of state.travas) pecas[slot] = recipe.pecas[slot];
      // Trocar de família volta às cores de fábrica e plano humanoide limpo.
      const aparencia = { ...appearanceOf(recipe), cores: {}, coresPorEncaixe: {}, personalizacao: DEFAULT_CUSTOMIZATION };
      return { ...state, recipe: { ...base, pecas, aparencia } };
    }
    case 'robo.nome': {
      const nome = command.nome.trim().slice(0, 40);
      return nome ? { ...state, recipe: { ...recipe, nome } } : 'O nome não pode ficar vazio.';
    }
    case 'robo.armacao':
      return { ...state, recipe: { ...recipe, chassi: command.chassi } };
    case 'robo.raridade': {
      const pecas = { ...recipe.pecas };
      for (const slot of SLOT_IDS) pecas[slot] = { ...pecas[slot], raridade: command.raridade };
      return { ...state, recipe: { ...recipe, pecas } };
    }
    case 'peca.trocar': {
      const model = findModel(command.modelo);
      if (!model) return `A peça ${command.modelo} não existe.`;
      if (model.encaixe !== command.slot) return `A peça ${model.nome} não serve em ${command.slot}.`;
      return { ...state, recipe: setPart(recipe, command.slot, command.modelo) };
    }
    case 'peca.raridade': {
      const pecas = { ...recipe.pecas };
      for (const slot of [command.slot, pairedSlot(command.slot)]) if (slot) pecas[slot] = { ...pecas[slot], raridade: command.raridade };
      return { ...state, recipe: { ...recipe, pecas } };
    }
    case 'peca.travar': {
      const travas = new Set(state.travas);
      for (const slot of [command.slot, pairedSlot(command.slot)]) {
        if (!slot) continue;
        if (command.travada) travas.add(slot);
        else travas.delete(slot);
      }
      return { ...state, travas };
    }
    case 'peca.sortear': {
      const options = modelsFor(command.slot).filter((m) => m.id !== recipe.pecas[command.slot].modelo);
      const rng = createComponentRng(`${state.seed}|${recipe.pecas[command.slot].modelo}`, 'estudio', GENERATOR_VERSION, `peca:${command.slot}`);
      const model = rng.pickOne(options);
      const raridade = rng.pickOne(RARITIES);
      const seed = `${state.seed}:${command.slot}:${hashStringFnv1a(model.id).toString(16)}`;
      return { ...state, recipe: setPart(recipe, command.slot, model.id, seed, raridade) };
    }
    case 'cores.modo':
      return { ...state, recipe: withAppearance(recipe, { modoCores: command.modo }) };
    case 'cores.definir': {
      if (!isHexColor(command.cor)) return `Cor inválida: ${command.cor}. Use #RRGGBB.`;
      const a = appearanceOf(recipe);
      const cor = command.cor.toUpperCase();
      if (command.slot) {
        const current = a.coresPorEncaixe[command.slot] ?? {};
        return { ...state, recipe: withAppearance(recipe, { coresPorEncaixe: { ...a.coresPorEncaixe, [command.slot]: { ...current, [command.regiao]: cor } } }) };
      }
      return { ...state, recipe: withAppearance(recipe, { cores: { ...a.cores, [command.regiao]: cor } }) };
    }
    case 'cores.paleta': {
      const a = appearanceOf(recipe);
      if (command.slot) return { ...state, recipe: withAppearance(recipe, { coresPorEncaixe: { ...a.coresPorEncaixe, [command.slot]: { ...command.paleta } } }) };
      // Paleta no robô inteiro: vale para todas as peças, então limpa as cores por encaixe.
      return { ...state, recipe: withAppearance(recipe, { cores: { ...command.paleta }, coresPorEncaixe: {} }) };
    }
    case 'cores.limpar': {
      const a = appearanceOf(recipe);
      if (command.slot) {
        const coresPorEncaixe = { ...a.coresPorEncaixe };
        delete coresPorEncaixe[command.slot];
        return { ...state, recipe: withAppearance(recipe, { coresPorEncaixe }) };
      }
      return { ...state, recipe: withAppearance(recipe, { cores: {}, coresPorEncaixe: {} }) };
    }
    case 'cores.limparRegiao': {
      const a = appearanceOf(recipe);
      if (command.slot) {
        const current = { ...(a.coresPorEncaixe[command.slot] ?? {}) };
        delete current[command.regiao];
        const coresPorEncaixe = { ...a.coresPorEncaixe, [command.slot]: current };
        if (Object.keys(current).length === 0) delete coresPorEncaixe[command.slot];
        return { ...state, recipe: withAppearance(recipe, { coresPorEncaixe }) };
      }
      const cores = { ...a.cores };
      delete cores[command.regiao];
      return { ...state, recipe: withAppearance(recipe, { cores }) };
    }
    case 'cores.sortear': {
      const seed = command.seed ?? `${state.seed}|${JSON.stringify(appearanceOf(recipe).cores)}`;
      return { ...state, recipe: withAppearance(recipe, { cores: randomPalette(seed), coresPorEncaixe: {} }) };
    }
    case 'acabamento.definir':
      return { ...state, recipe: withAppearance(recipe, { acabamento: command.acabamento }) };
    case 'proporcao.definir': {
      const a = appearanceOf(recipe);
      return { ...state, recipe: withAppearance(recipe, { proporcoes: { ...a.proporcoes, [command.chave]: clampProportion(command.chave, command.valor) } }) };
    }
    case 'proporcao.padrao':
      return { ...state, recipe: withAppearance(recipe, { proporcoes: DEFAULT_APPEARANCE.proporcoes }) };
    case 'proporcao.sortear': {
      const rng = createComponentRng(command.seed ?? `${state.seed}|${JSON.stringify(appearanceOf(recipe).proporcoes)}`, 'estudio', GENERATOR_VERSION, 'proporcoes');
      // Sorteio livre: usa quase toda a faixa de cada proporção, do robô de 3 cabeças ao de 8.
      const near = (key: ProportionKey): number => {
        const [min, max] = PROPORTION_RANGE[key];
        return clampProportion(key, Math.round(rng.nextRange(min + (max - min) * 0.1, max - (max - min) * 0.1) * 100) / 100);
      };
      const proporcoes = {} as Record<ProportionKey, number>;
      for (const key of PROPORTION_KEYS) proporcoes[key] = near(key);
      return { ...state, recipe: withAppearance(recipe, { proporcoes }) };
    }
    case 'personalizacao.definir': {
      const cur = appearanceOf(recipe).personalizacao;
      const p = command.patch;
      const merged = resolveCustomization({
        tronco: p.tronco ? { ...cur.tronco, ...p.tronco } : cur.tronco,
        cabeca: p.cabeca ? { ...cur.cabeca, ...p.cabeca } : cur.cabeca,
        cauda: p.cauda ? { ...cur.cauda, ...p.cauda } : cur.cauda,
        asas: p.asas ? { ...cur.asas, ...p.asas } : cur.asas,
        dorso: p.dorso ? { ...cur.dorso, ...p.dorso } : cur.dorso,
        bracoDireito: p.bracoDireito ? { ...cur.bracoDireito, ...p.bracoDireito } : cur.bracoDireito,
        bracoEsquerdo: p.bracoEsquerdo ? { ...cur.bracoEsquerdo, ...p.bracoEsquerdo } : cur.bracoEsquerdo,
        pernas: p.pernas ? { ...cur.pernas, ...p.pernas } : cur.pernas,
      });
      return { ...state, recipe: withAppearance(recipe, { personalizacao: merged }) };
    }
    case 'personalizacao.preset': {
      const preset = ARCHETYPE_PRESETS.find((item) => item.id === command.id);
      if (!preset) return `Arquétipo "${command.id}" não encontrado.`;
      const base = familyRecipe(preset.familia, state.seed);
      const curApp = appearanceOf(recipe);
      const aparencia: Appearance = {
        ...curApp,
        cores: { ...preset.paleta },
        coresPorEncaixe: {},
        proporcoes: DEFAULT_PROPORTIONS,
        personalizacao: resolveCustomization(preset.personalizacao),
      };
      return { ...state, recipe: { ...base, nome: preset.nome, chassi: 'larga', aparencia } };
    }
    case 'personalizacao.padrao':
      return { ...state, recipe: withAppearance(recipe, { personalizacao: DEFAULT_CUSTOMIZATION }) };
    case 'pbr.definir': {
      const a = appearanceOf(recipe);
      const scope: PbrRegionScope = command.regiao ?? 'todas';
      const nextPbr = updatePbrScope(a.pbr, command.slot, scope, (current) => {
        const merged: Record<string, unknown> = { ...(current ?? {}), ...command.patch };
        if (command.patch.texturaPreset === 'padrao') delete merged['texturaPreset'];
        return cleanPbrLayer(merged);
      });
      return { ...state, recipe: withAppearance(recipe, { pbr: nextPbr }) };
    }
    case 'pbr.imagem': {
      if (command.dataUrl !== null && !isValidPbrImageDataUrl(command.dataUrl)) {
        return 'Imagem PBR inválida. Use PNG, JPG ou WebP (até 1,5 MB).';
      }
      const a = appearanceOf(recipe);
      const scope: PbrRegionScope = command.regiao ?? 'todas';
      const nextPbr = updatePbrScope(a.pbr, command.slot, scope, (current) => {
        const imagens = { ...(current?.imagens ?? {}) };
        if (command.dataUrl) imagens[command.canal] = command.dataUrl;
        else delete imagens[command.canal];
        const next: Record<string, unknown> = { ...(current ?? {}) };
        if (Object.keys(imagens).length > 0) next['imagens'] = imagens;
        else delete next['imagens'];
        return cleanPbrLayer(next);
      });
      return { ...state, recipe: withAppearance(recipe, { pbr: nextPbr }) };
    }
    case 'pbr.preset': {
      const preset = PBR_MATERIAL_PRESETS.find((item) => item.id === command.presetId);
      if (!preset) return `Preset PBR "${command.presetId}" não encontrado.`;
      const a = appearanceOf(recipe);
      const scope: PbrRegionScope = command.regiao ?? 'todas';
      const nextPbr = updatePbrScope(a.pbr, command.slot, scope, (current) =>
        cleanPbrLayer({ ...(current ?? {}), ...preset.patch }),
      );
      return { ...state, recipe: withAppearance(recipe, { pbr: nextPbr }) };
    }
    case 'pbr.limpar': {
      const a = appearanceOf(recipe);
      if (!command.slot && !command.regiao && !command.campo) {
        return { ...state, recipe: withAppearance(recipe, { pbr: DEFAULT_PBR_CONFIG }) };
      }
      if (command.campo) {
        const scope: PbrRegionScope = command.regiao ?? 'todas';
        const nextPbr = updatePbrScope(a.pbr, command.slot, scope, (current) => {
          if (!current) return null;
          const copy: Record<string, unknown> = { ...current };
          delete copy[command.campo!];
          return cleanPbrLayer(copy);
        });
        return { ...state, recipe: withAppearance(recipe, { pbr: nextPbr }) };
      }
      if (command.slot && !command.regiao) {
        const porEncaixe = { ...a.pbr.porEncaixe };
        delete porEncaixe[command.slot];
        return { ...state, recipe: withAppearance(recipe, { pbr: resolvePbrConfig({ robo: a.pbr.robo, porEncaixe }) }) };
      }
      const scope: PbrRegionScope = command.regiao ?? 'todas';
      const nextPbr = updatePbrScope(a.pbr, command.slot, scope, () => null);
      return { ...state, recipe: withAppearance(recipe, { pbr: nextPbr }) };
    }
    case 'receita.carregar': {
      const parsed = parseRecipe(command.json);
      if (!parsed.recipe) return parsed.errors.join(' ');
      return { ...state, recipe: parsed.recipe, travas: new Set() };
    }
  }
}

export function createStudio(initialSeed = '48213', initialRecipe?: RobotRecipe): Studio {
  let state: StudioState = {
    seed: initialSeed,
    recipe: initialRecipe ?? { ...rollRobot(initialSeed, 'larga', 'Robô 48213'), aparencia: DEFAULT_APPEARANCE },
    travas: new Set(),
  };
  let robot = buildRobot(state.recipe);
  const past: { state: StudioState; mergeKey: string | undefined }[] = [];
  const future: StudioState[] = [];
  const listeners = new Set<() => void>();
  let lastMergeKey: string | undefined;

  const commit = (next: StudioState): void => {
    state = next;
    robot = buildRobot(state.recipe);
    for (const listener of listeners) listener();
  };

  return {
    state: () => state,
    robot: () => robot,
    dispatch(command, options = {}) {
      const next = apply(state, command);
      if (typeof next === 'string') return { ok: false, message: next };
      const merging = options.mergeKey !== undefined && options.mergeKey === lastMergeKey && past.length > 0;
      if (!merging) {
        past.push({ state, mergeKey: options.mergeKey });
        if (past.length > HISTORY_LIMIT) past.shift();
      }
      lastMergeKey = options.mergeKey;
      future.length = 0;
      commit(next);
      return { ok: true };
    },
    undo() {
      const previous = past.pop();
      if (!previous) return false;
      future.push(state);
      lastMergeKey = undefined;
      commit(previous.state);
      return true;
    },
    redo() {
      const next = future.pop();
      if (!next) return false;
      past.push({ state, mergeKey: undefined });
      lastMergeKey = undefined;
      commit(next);
      return true;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
