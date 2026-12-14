// Estado do estúdio, sem DOM: a interface só chama comandos e redesenha.
// Mesmo desenho do VehicleCraft: toda ação é um comando com nome, o histórico guarda receitas inteiras
// (desfazer e refazer são baratos porque a receita é pequena) e arrastar um controle deslizante vira
// UM passo do histórico, não cem.

import {
  createComponentRng,
  generateNextDeterministicSeed,
  generateRandomEntropySeed,
  hashStringFnv1a,
} from '../core/random/prng.ts';
import { buildRobot, recipeFromModel, rollRobot, type Robot, type RobotRecipe } from '../generators/robot.ts';
import { GENERATOR_VERSION } from '../generators/part.ts';

export { generateRandomEntropySeed };
import {
  DECAL_IDS,
  PAINT_PATTERNS,
  sanitizeChestNumber,
  type DecalId,
  type PaintPattern,
} from '../core/materials/atlas.ts';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PROPORTIONS,
  FINISHES,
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
  type SignatureArmSide,
} from '../model/appearance.ts';
import { findModel, modelsFor } from '../model/catalog.ts';
import {
  RARITIES,
  SLOT_IDS,
  VISUAL_FAMILIES,
  type ChassisId,
  type MaterialRegion,
  type Palette,
  type PartRecipe,
  type Rarity,
  type SlotId,
  type VisualFamily,
} from '../model/contract.ts';
import {
  ARCHETYPE_PRESETS,
  ARMOR_TIERS,
  DEFAULT_CUSTOMIZATION,
  resolveCustomization,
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
  type MouthType,
  type RobotCustomization,
  type RobotCustomizationInput,
  type SkullShape,
  type TailType,
  type WeaponLayout,
  type WingType,
} from '../model/customization.ts';
import {
  DEFAULT_PBR_CONFIG,
  PBR_MATERIAL_PRESETS,
  PBR_TEXTURE_PRESETS,
  cleanPbrLayer,
  isValidPbrImageDataUrl,
  resolvePbrConfig,
  type PbrConfig,
  type PbrLayerOverride,
  type PbrMapChannel,
  type PbrRegionScope,
  type PbrTexturePresetId,
} from '../model/pbr-material.ts';
import { MOTIFS } from '../model/motifs.ts';
import {
  DEFAULT_VFX_CONFIG,
  VFX_CHANNEL_LABELS,
  VFX_STYLES,
  resolveVfxConfig,
  type VfxChannelConfig,
  type VfxChannelId,
  type VfxStyle,
} from '../model/vfx.ts';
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
  | { readonly type: 'robo.gerarAleatorio'; readonly seed?: string }
  | { readonly type: 'robo.restaurar' }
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
  | { readonly type: 'pintura.padrao'; readonly padrao: PaintPattern }
  | { readonly type: 'emblema.definir'; readonly decalque?: DecalId; readonly numeroPeito?: string }
  | { readonly type: 'arma.ladoAssinatura'; readonly lado: SignatureArmSide }
  | { readonly type: 'dano.alternar'; readonly slot: SlotId; readonly quebrada?: boolean }
  | { readonly type: 'dano.limpar' }
  | { readonly type: 'peca.equiparReceita'; readonly peca: PartRecipe }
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
  | { readonly type: 'vfx.definir'; readonly canal: VfxChannelId; readonly patch: Partial<VfxChannelConfig> & { readonly limparCor?: boolean } }
  | { readonly type: 'vfx.padrao'; readonly canal?: VfxChannelId }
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

export interface HistoryEntry {
  readonly index: number;
  readonly label: string;
  readonly current: boolean;
}

export interface Studio {
  readonly state: () => StudioState;
  readonly robot: () => Robot;
  readonly dispatch: (command: StudioCommand, options?: DispatchOptions) => DispatchResult;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly canUndo: () => boolean;
  readonly canRedo: () => boolean;
  readonly undoLabel: () => string | null;
  readonly redoLabel: () => string | null;
  readonly history: () => readonly HistoryEntry[];
  readonly historyIndex: () => number;
  readonly jumpToHistory: (index: number) => boolean;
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

/** Robô de vitrine de uma família: todas as peças do mesmo motivo, respeitando o lado da arma de assinatura. */
export function familyRecipe(
  familia: VisualFamily,
  seed: string,
  raridade: Rarity = 'rara',
  ladoArmaAssinatura: SignatureArmSide = 'direito',
): RobotRecipe {
  const m = MOTIFS[familia];
  const pecas = {} as Record<SlotId, ReturnType<typeof recipeFromModel>>;
  const secondaryArm: SlotId = ladoArmaAssinatura === 'esquerdo' ? 'bracoDireito' : 'bracoEsquerdo';
  for (const slot of SLOT_IDS) {
    const options = modelsFor(slot).filter((model) => model.familia === familia);
    const model = options[slot === secondaryArm ? 1 % options.length : 0];
    if (!model) throw new Error(`A família ${familia} não tem peça de ${slot}.`);
    pecas[slot] = recipeFromModel(model, `${seed}:${slot}`, raridade);
  }
  return { nome: m.nome, chassi: m.esguio ? 'esguia' : 'larga', pecas };
}

function mirrorArmModelId(id: string, targetSlot: 'bracoDireito' | 'bracoEsquerdo'): string {
  return targetSlot === 'bracoDireito' ? id.replace(/-BE$/, '-BD') : id.replace(/-BD$/, '-BE');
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

function rollRandomCustomization(
  seed: string,
  current: RobotCustomization,
  travas: ReadonlySet<SlotId>,
): { readonly custom: RobotCustomization; readonly archetypeLabel: string } {
  const rng = createComponentRng(seed, 'estudio', GENERATOR_VERSION, 'aleatorio-custom');
  const round2 = (v: number): number => Math.round(v * 100) / 100;

  const weightedPlans: readonly { readonly value: BodyPlan; readonly weight: number }[] = [
    { value: 'humanoide', weight: current.tronco.plano === 'humanoide' ? 1.1 : 2.6 },
    { value: 'ave', weight: current.tronco.plano === 'ave' ? 0.25 : 1.3 },
    { value: 'quadrupede', weight: current.tronco.plano === 'quadrupede' ? 0.25 : 1.5 },
    { value: 'aranha', weight: current.tronco.plano === 'aranha' ? 0.2 : 1.1 },
    { value: 'centopeia', weight: current.tronco.plano === 'centopeia' ? 0.2 : 0.9 },
    { value: 'centauro', weight: current.tronco.plano === 'centauro' ? 0.2 : 1.0 },
    { value: 'tanque', weight: current.tronco.plano === 'tanque' ? 0.25 : 1.15 },
    { value: 'hover', weight: current.tronco.plano === 'hover' ? 0.25 : 1.2 },
  ];
  const plano: BodyPlan = travas.has('tronco') ? current.tronco.plano : rng.pickWeighted(weightedPlans);

  let locomocao: LegLocomotion;
  let pe: FootType;
  if (travas.has('pernaEsquerda') || travas.has('pernaDireita')) {
    locomocao = current.pernas.locomocao;
    pe = current.pernas.pe;
  } else if (plano === 'humanoide') {
    locomocao = rng.pickOne<LegLocomotion>([
      'bipede',
      'bipede',
      'rodas',
      'hidrojato',
      'foguete',
      'tentaculos',
      'cauda_cobra',
      'sereia',
      'mola',
      'monoroda',
      'ave_reversa',
    ]);
    pe =
      locomocao === 'ave_reversa'
        ? rng.pickOne<FootType>(['galinha', 'ave_rapina', 'garra'])
        : locomocao === 'hidrojato'
          ? rng.pickOne<FootType>(['palmateado', 'bota'])
          : rng.pickOne<FootType>(['bota', 'garra', 'macaco', 'pata_fera', 'casco', 'palmateado']);
  } else if (plano === 'hover') {
    locomocao = rng.pickOne<LegLocomotion>(['flutuante', 'anel_orbital', 'espiral_energia', 'pods_flutuantes']);
    pe = 'bota';
  } else if (plano === 'tanque') {
    locomocao = rng.pickOne<LegLocomotion>(['esteira', 'rodas']);
    pe = 'bota';
  } else if (plano === 'ave') {
    locomocao = 'ave_reversa';
    pe = rng.pickOne<FootType>(['galinha', 'ave_rapina', 'palmateado', 'garra']);
  } else if (plano === 'quadrupede') {
    locomocao = 'quadrupede';
    pe = rng.pickOne<FootType>(['pata_fera', 'garra', 'casco']);
  } else if (plano === 'aranha') {
    locomocao = 'aranha';
    pe = 'garra';
  } else if (plano === 'centopeia') {
    locomocao = 'centopeia';
    pe = 'garra';
  } else {
    locomocao = 'centauro';
    pe = rng.pickOne<FootType>(['casco', 'pata_fera', 'garra']);
  }

  const segmentosColuna =
    plano === 'centopeia'
      ? travas.has('tronco')
        ? current.tronco.segmentosColuna
        : rng.nextInt(3, 7)
      : 5;

  const blindagemPool: readonly ArmorTier[] =
    plano === 'tanque'
      ? ['reforcada', 'pesada', 'pesada']
      : plano === 'ave' || plano === 'hover' || locomocao === 'foguete' || locomocao === 'rodas'
        ? ['leve', 'leve', 'padrao', 'reforcada']
        : ARMOR_TIERS;
  const blindagem: ArmorTier = travas.has('tronco') ? current.tronco.blindagem : rng.pickOne(blindagemPool);

  const torsoCustom = travas.has('tronco')
    ? current.tronco
    : {
        plano,
        blindagem,
        largura: round2(rng.nextRange(0.78, 1.24)),
        profundidade: round2(rng.nextRange(0.82, 1.22)),
        postura: plano === 'ave' ? rng.nextInt(6, 26) : plano === 'humanoide' ? rng.nextInt(-10, 16) : 0,
        aberturaOmbros: round2(plano === 'centopeia' ? 0.72 : rng.nextRange(0.78, 1.22)),
        alturaOmbros: round2(rng.nextRange(-0.04, 0.05)),
        anguloOmbros: rng.nextInt(-10, 14),
        aberturaQuadris: round2(rng.nextRange(0.82, 1.2)),
        segmentosColuna,
      };

  const pickWeaponArm = (): {
    readonly modo: ArmMode;
    readonly mao: HandType;
    readonly comprimento: number;
    readonly grossura: number;
    readonly escalaArma: number;
    readonly deslocamentoArma: number;
    readonly anguloArma: number;
    readonly disposicaoArma: WeaponLayout;
  } => {
    const modo = rng.pickOne<ArmMode>([
      'padrao',
      'lamina',
      'serra',
      'bazooka',
      'canhao',
      'martelo',
      'broca',
      'escudo',
      'pinca',
      'membro',
      'asa',
      'pedipalpo',
    ]);
    const mao = rng.pickOne<HandType>(['padrao', 'punho', 'luva', 'garra', 'macaco', 'pinca']);
    const disposicaoArma = rng.pickWeighted<WeaponLayout>([
      { value: 'padrao', weight: 2.2 },
      { value: 'avancada', weight: 1.1 },
      { value: 'compacta', weight: 0.9 },
      { value: 'lateral', weight: 1.0 },
    ]);
    return {
      modo,
      mao,
      comprimento: round2(rng.nextRange(0.86, 1.24)),
      grossura: round2(rng.nextRange(0.84, 1.24)),
      escalaArma: round2(rng.nextRange(0.84, 1.24)),
      deslocamentoArma: round2(rng.nextRange(-0.04, 0.06)),
      anguloArma: rng.nextInt(-16, 18),
      disposicaoArma,
    };
  };

  let bracoDireito = current.bracoDireito;
  let bracoEsquerdo = current.bracoEsquerdo;
  if (!travas.has('bracoDireito') || !travas.has('bracoEsquerdo')) {
    let pairR = pickWeaponArm();
    // 62% assimétrico para combinações criativas (ex.: lâmina + escudo, canhão + pinça)
    let pairL = rng.nextBoolean(0.38) ? pairR : pickWeaponArm();
    if (plano === 'quadrupede') {
      pairR = {
        modo: 'pata',
        mao: 'padrao',
        comprimento: round2(rng.nextRange(0.92, 1.12)),
        grossura: round2(rng.nextRange(0.92, 1.16)),
        escalaArma: 1,
        deslocamentoArma: 0,
        anguloArma: 0,
        disposicaoArma: 'padrao',
      };
      pairL = pairR;
    } else if (plano === 'aranha') {
      const m = rng.pickOne<ArmMode>(['pedipalpo', 'pinca']);
      pairR = {
        modo: m,
        mao: m === 'pinca' ? 'pinca' : 'padrao',
        comprimento: round2(rng.nextRange(0.82, 1.06)),
        grossura: round2(rng.nextRange(0.86, 1.1)),
        escalaArma: 1,
        deslocamentoArma: 0,
        anguloArma: 0,
        disposicaoArma: 'padrao',
      };
      pairL = pairR;
    } else if (plano === 'centopeia') {
      const m = rng.pickOne<ArmMode>(['pinca', 'pedipalpo']);
      pairR = {
        modo: m,
        mao: m === 'pinca' ? 'pinca' : 'padrao',
        comprimento: round2(rng.nextRange(0.82, 0.98)),
        grossura: round2(rng.nextRange(0.88, 1.08)),
        escalaArma: 1,
        deslocamentoArma: 0,
        anguloArma: 0,
        disposicaoArma: 'padrao',
      };
      pairL = pairR;
    } else if (plano === 'ave' && rng.nextBoolean(0.6)) {
      pairR = {
        modo: 'asa',
        mao: 'padrao',
        comprimento: round2(rng.nextRange(0.92, 1.2)),
        grossura: 1,
        escalaArma: 1,
        deslocamentoArma: 0,
        anguloArma: 0,
        disposicaoArma: 'padrao',
      };
      pairL = pairR;
    }
    if (!travas.has('bracoDireito')) bracoDireito = pairR;
    if (!travas.has('bracoEsquerdo')) bracoEsquerdo = pairL;
  }

  const headCustom = travas.has('cabeca')
    ? current.cabeca
    : (() => {
        const isAquatic = locomocao === 'hidrojato' || locomocao === 'sereia';
        const skullPool: readonly SkullShape[] =
          plano === 'aranha' || plano === 'centopeia'
            ? ['aracnideo', 'aracnideo', 'redondo', 'quadrado']
            : plano === 'ave'
              ? ['aguia', 'aguia', 'bico', 'dragao']
              : plano === 'quadrupede'
                ? ['lobo', 'lobo', 'dragao', 'focinho', 'quadrado']
                : isAquatic
                  ? ['tubarao', 'tubarao', 'dragao', 'redondo']
                  : [
                      'padrao',
                      'redondo',
                      'quadrado',
                      'focinho',
                      'bico',
                      'torre',
                      'aracnideo',
                      'lobo',
                      'lobo',
                      'tubarao',
                      'tubarao',
                      'aguia',
                      'aguia',
                      'dragao',
                      'dragao',
                    ];
        const filteredSkulls = skullPool.filter((s) => s !== current.cabeca.cranio);
        const cranio = rng.pickOne(filteredSkulls.length > 0 ? filteredSkulls : skullPool);
        const isSculptedAnimal = cranio === 'lobo' || cranio === 'tubarao' || cranio === 'aguia' || cranio === 'dragao';
        const olhosQtd =
          plano === 'aranha'
            ? rng.pickOne<EyeCountOption>(['6', '8'])
            : plano === 'centopeia'
              ? rng.pickOne<EyeCountOption>(['4', '6'])
              : isSculptedAnimal
                ? '2'
                : rng.pickOne<EyeCountOption>(['0', '1', '2', '2', '3', '4', '6', '8']);
        const olhosForma =
          plano === 'aranha' || plano === 'centopeia'
            ? rng.pickOne<EyeShape>(['composto', 'redondo', 'pedunculo'])
            : isSculptedAnimal
              ? rng.pickOne<EyeShape>(['fenda', 'redondo', 'visor'])
              : rng.pickOne<EyeShape>(['visor', 'redondo', 'fenda', 'composto', 'pedunculo']);
        const boca = isSculptedAnimal
          ? 'nenhuma'
          : cranio === 'bico'
            ? rng.pickOne<MouthType>(['bico_galinha', 'bico_rapina'])
            : plano === 'aranha' || plano === 'centopeia'
              ? 'queliceras'
              : cranio === 'focinho'
                ? rng.pickOne<MouthType>(['presas', 'mandibula', 'tromba'])
                : rng.pickOne<MouthType>(['grade', 'mandibula', 'presas', 'nenhuma', 'tromba', 'bico_rapina', 'bico_galinha']);
        const chifre =
          cranio === 'lobo' || cranio === 'tubarao' || cranio === 'aguia'
            ? 'nenhum'
            : cranio === 'dragao'
              ? rng.pickOne<HornType>(['curvo', 'duplo', 'nenhum'])
              : plano === 'aranha' || plano === 'centopeia'
                ? rng.pickOne<HornType>(['nenhum', 'pincas'])
                : rng.pickOne<HornType>(['nenhum', 'nenhum', 'unico', 'duplo', 'curvo', 'besouro', 'pincas', 'galhada']);
        const orelha =
          cranio === 'tubarao' || cranio === 'aguia'
            ? 'nenhuma'
            : cranio === 'lobo'
              ? 'nenhuma'
              : plano === 'aranha' || plano === 'centopeia'
                ? rng.pickOne<EarType>(['antena', 'nenhuma'])
                : rng.pickOne<EarType>(['nenhuma', 'pontuda', 'redonda', 'grande', 'antena']);
        const crista =
          cranio === 'tubarao' || cranio === 'lobo'
            ? 'nenhuma'
            : cranio === 'aguia'
              ? rng.pickOne<CrestType>(['nenhuma', 'pluma'])
              : plano === 'ave'
                ? rng.pickOne<CrestType>(['crista_galinha', 'pluma', 'moicano'])
                : plano === 'aranha' || plano === 'centopeia'
                  ? 'nenhuma'
                  : rng.pickOne<CrestType>(['nenhuma', 'nenhuma', 'moicano', 'juba', 'gola', 'pluma', 'crista_galinha']);
        return {
          escalaX: round2(rng.nextRange(0.88, 1.18)),
          escalaY: round2(rng.nextRange(plano === 'centopeia' || plano === 'aranha' ? 0.78 : 0.88, 1.16)),
          escalaZ: round2(rng.nextRange(0.9, 1.18)),
          cranio,
          olhosQtd,
          olhosForma,
          olhosTamanho: round2(rng.nextRange(0.84, 1.24)),
          olhosAbertura: round2(rng.nextRange(0.86, 1.22)),
          boca,
          chifre,
          chifreTamanho: round2(rng.nextRange(0.84, 1.32)),
          orelha,
          crista,
        };
      })();

  const isSerpentine = locomocao === 'cauda_cobra' || locomocao === 'sereia';
  const accessoryLocked = travas.has('acessorio');
  const tailCustom = accessoryLocked
    ? current.cauda
    : {
        tipo: isSerpentine
          ? ('nenhuma' as TailType)
          : plano === 'ave'
            ? rng.pickOne<TailType>(['leque_penas', 'nenhuma'])
            : plano === 'aranha'
              ? rng.pickOne<TailType>(['nenhuma', 'escorpiao'])
              : plano === 'centopeia'
                ? rng.pickOne<TailType>(['lamina', 'escorpiao', 'mecanica'])
                : headCustom.cranio === 'lobo'
                  ? rng.pickOne<TailType>(['felina', 'mecanica'])
                  : headCustom.cranio === 'dragao'
                    ? rng.pickOne<TailType>(['reptil', 'lamina', 'clava'])
                    : headCustom.cranio === 'tubarao'
                      ? rng.pickOne<TailType>(['lamina', 'reptil', 'nenhuma'])
                      : rng.nextBoolean(0.68)
                        ? rng.pickOne<TailType>(['felina', 'reptil', 'mecanica', 'escorpiao', 'preensil', 'clava', 'lamina', 'leque_penas'])
                        : ('nenhuma' as TailType),
        comprimento: round2(rng.nextRange(0.76, 1.4)),
        curva: round2(rng.nextRange(-0.4, 0.72)),
        espessura: round2(rng.nextRange(0.82, 1.24)),
      };

  const wingChance = plano === 'ave' || locomocao === 'foguete' || plano === 'hover' || headCustom.cranio === 'dragao' || headCustom.cranio === 'aguia'
    ? 0.62
    : plano === 'aranha' || plano === 'centopeia' || plano === 'tanque'
      ? 0.1
      : 0.34;
  const wingsCustom = accessoryLocked
    ? current.asas
    : {
        tipo: rng.nextBoolean(wingChance)
          ? headCustom.cranio === 'dragao'
            ? rng.pickOne<WingType>(['membrana', 'jato'])
            : headCustom.cranio === 'aguia'
              ? rng.pickOne<WingType>(['penas', 'jato'])
              : rng.pickOne<WingType>(['penas', 'membrana', 'inseto', 'elitro', 'jato'])
          : ('nenhuma' as WingType),
        envergadura: round2(rng.nextRange(0.84, 1.42)),
        altura: round2(rng.nextRange(-0.05, 0.08)),
        inclinacao: rng.nextInt(-10, 16),
      };

  const podChance = plano === 'aranha' || plano === 'centopeia' ? 0.14 : 0.68;
  const podTipo: BackPodType = rng.nextBoolean(podChance)
    ? rng.pickOne<BackPodType>(['mochila', 'propulsor', 'tanque', 'radar', 'canhao_dorsal', 'capa'])
    : 'nenhum';
  const dorsoCustom = accessoryLocked
    ? current.dorso
    : {
        tipo: podTipo,
        escala: round2(rng.nextRange(0.84, 1.2)),
        altura: round2(podTipo === 'canhao_dorsal' ? rng.nextRange(0.01, 0.1) : rng.nextRange(-0.04, 0.08)),
        profundidade: round2(rng.nextRange(-0.04, 0.04)),
        abertura: round2(rng.nextRange(0.88, 1.24)),
        inclinacao: podTipo === 'canhao_dorsal' ? rng.nextInt(4, 22) : rng.nextInt(-8, 12),
      };

  const pernasCustom =
    travas.has('pernaEsquerda') || travas.has('pernaDireita')
      ? current.pernas
      : {
          locomocao,
          pe,
          dedos: rng.pickOne([2, 3, 4, 5] as const),
          tamanhoGarra: round2(rng.nextRange(0.82, 1.38)),
        };

  const labelBySkull: Partial<Record<SkullShape, string>> = {
    lobo: 'Lobo',
    tubarao: 'Tubarão',
    aguia: 'Águia',
    dragao: 'Dragão',
  };
  const labelByLoc: Partial<Record<LegLocomotion, string>> = {
    cauda_cobra: 'Serpente',
    sereia: 'Tritão',
    hidrojato: 'Submarino',
    tentaculos: 'Kraken',
    foguete: 'Valkíria',
    mola: 'Saltador',
    monoroda: 'Ciclone',
    flutuante: 'Espectro',
    anel_orbital: 'Orbe',
    espiral_energia: 'Vórtice',
    pods_flutuantes: 'Drone',
    esteira: 'Blindado',
    rodas: 'Interceptor',
  };
  const labelByPlan: Record<BodyPlan, string> = {
    humanoide: 'Mecha',
    ave: 'Ave',
    quadrupede: 'Fera',
    aranha: 'Aracno',
    centopeia: 'Miriápode',
    centauro: 'Centauro',
    tanque: 'Tanque',
    hover: 'Hover',
  };
  const skullTag = labelBySkull[headCustom.cranio];
  const baseTag = labelByLoc[locomocao] ?? labelByPlan[plano];
  const archetypeLabel = skullTag && skullTag !== baseTag ? `${skullTag} ${baseTag}` : baseTag;

  return {
    archetypeLabel,
    custom: resolveCustomization({
      tronco: torsoCustom,
      cabeca: headCustom,
      cauda: tailCustom,
      asas: wingsCustom,
      dorso: dorsoCustom,
      bracoDireito,
      bracoEsquerdo,
      pernas: pernasCustom,
    }),
  };
}

function rollRandomPbr(
  seed: string,
  currentPbr: PbrConfig,
  travas: ReadonlySet<SlotId>,
): PbrConfig {
  const rng = createComponentRng(seed, 'estudio', GENERATOR_VERSION, 'aleatorio-pbr');
  const round2 = (v: number): number => Math.round(v * 100) / 100;

  const porEncaixe: Partial<Record<SlotId, Partial<Record<PbrRegionScope, PbrLayerOverride>>>> = {};
  for (const slot of travas) {
    const kept = currentPbr.porEncaixe[slot];
    if (kept) porEncaixe[slot] = kept;
  }

  // ~20% mantém material PBR padrão de fábrica (ainda preservando overrides de peças travadas)
  if (rng.nextBoolean(0.2)) {
    return Object.keys(porEncaixe).length > 0
      ? resolvePbrConfig({ robo: {}, porEncaixe })
      : DEFAULT_PBR_CONFIG;
  }

  const robo: Partial<Record<PbrRegionScope, PbrLayerOverride>> = {};

  // ~40% parte de um preset PBR curado (cromo, fibra, titânio, bronze, etc.) + variações
  if (rng.nextBoolean(0.42) && PBR_MATERIAL_PRESETS.length > 0) {
    const preset = rng.pickOne(PBR_MATERIAL_PRESETS);
    const weathered = rng.nextBoolean(0.4);
    const layer = cleanPbrLayer({
      ...preset.patch,
      ...(rng.nextBoolean(0.55) ? { forcaNormal: round2(rng.nextRange(0.5, 1.65)) } : {}),
      ...(rng.nextBoolean(0.55) ? { escalaTextura: round2(rng.nextRange(0.65, 2.2)) } : {}),
      ...(weathered
        ? {
            desgaste: round2(rng.nextRange(0.1, 0.55)),
            ferrugem: rng.nextBoolean(0.45) ? round2(rng.nextRange(0.06, 0.4)) : 0,
            amassado: rng.nextBoolean(0.45) ? round2(rng.nextRange(0.08, 0.45)) : 0,
          }
        : {}),
    });
    if (layer) robo.todas = layer;
  } else {
    const texturaPreset = rng.pickOne<PbrTexturePresetId>(PBR_TEXTURE_PRESETS);
    const weathered = rng.nextBoolean(0.45);
    const layer = cleanPbrLayer({
      ...(texturaPreset !== 'padrao' ? { texturaPreset } : {}),
      ...(rng.nextBoolean(0.7) ? { rugosidade: round2(rng.nextRange(0.12, 0.88)) } : {}),
      ...(rng.nextBoolean(0.7) ? { metalicidade: round2(rng.nextRange(0.05, 0.95)) } : {}),
      ...(rng.nextBoolean(0.65) ? { brilho: round2(rng.nextRange(0.05, 0.92)) } : {}),
      ...(rng.nextBoolean(0.6) ? { forcaNormal: round2(rng.nextRange(0.45, 1.75)) } : {}),
      ...(rng.nextBoolean(0.6) ? { escalaTextura: round2(rng.nextRange(0.6, 2.4)) } : {}),
      ...(weathered
        ? {
            desgaste: round2(rng.nextRange(0.12, 0.62)),
            ferrugem: rng.nextBoolean(0.5) ? round2(rng.nextRange(0.08, 0.48)) : 0,
            amassado: rng.nextBoolean(0.5) ? round2(rng.nextRange(0.08, 0.48)) : 0,
          }
        : {}),
    });
    if (layer) robo.todas = layer;
  }

  // ~45% diferencia uma região específica (ex.: juntas mais metálicas ou acentos mais brilhantes)
  if (rng.nextBoolean(0.45)) {
    const region = rng.pickOne<PbrRegionScope>(['placa', 'acento', 'junta']);
    const regLayer = cleanPbrLayer({
      rugosidade: round2(rng.nextRange(0.14, 0.82)),
      metalicidade: round2(rng.nextRange(0.1, 0.94)),
      brilho: round2(rng.nextRange(0.1, 0.88)),
    });
    if (regLayer) robo[region] = regLayer;
  }

  // ~40% aplica destaque PBR em 1 encaixe destravado (ex.: cabeça ou arma com acabamento contrastante)
  const unlockedSlots = SLOT_IDS.filter((s) => !travas.has(s) && s !== 'acessorio');
  if (rng.nextBoolean(0.4) && unlockedSlots.length > 0 && PBR_MATERIAL_PRESETS.length > 0) {
    const accentSlot = rng.pickOne(unlockedSlots);
    const slotPreset = rng.pickOne(PBR_MATERIAL_PRESETS);
    const slotLayer = cleanPbrLayer({ ...slotPreset.patch });
    if (slotLayer) porEncaixe[accentSlot] = { todas: slotLayer };
  }

  return resolvePbrConfig({ robo, porEncaixe });
}

function apply(state: StudioState, command: StudioCommand, defaultState: StudioState): StudioState | string {
  const { recipe } = state;
  switch (command.type) {
    case 'robo.restaurar': {
      const pecas = {} as Record<SlotId, RobotRecipe['pecas'][SlotId]>;
      for (const slot of SLOT_IDS) {
        pecas[slot] = { ...defaultState.recipe.pecas[slot] };
      }
      const baseAppearance = resolveAppearance(defaultState.recipe.aparencia ?? DEFAULT_APPEARANCE);
      return {
        seed: defaultState.seed,
        recipe: {
          ...defaultState.recipe,
          pecas,
          aparencia: {
            ...baseAppearance,
            cores: { ...baseAppearance.cores },
            coresPorEncaixe: {},
            padraoPintura: baseAppearance.padraoPintura,
            decalque: baseAppearance.decalque,
            numeroPeito: baseAppearance.numeroPeito,
            ladoArmaAssinatura: baseAppearance.ladoArmaAssinatura,
            pecasQuebradas: [...baseAppearance.pecasQuebradas],
            proporcoes: { ...baseAppearance.proporcoes },
            personalizacao: resolveCustomization(baseAppearance.personalizacao),
            pbr: DEFAULT_PBR_CONFIG,
            vfx: DEFAULT_VFX_CONFIG,
          },
        },
        travas: new Set(),
      };
    }
    case 'robo.sortear': {
      const seed = command.seed?.trim() || state.seed;
      const rolled = rollRobot(seed, recipe.chassi, recipe.nome);
      const pecas = { ...rolled.pecas };
      for (const slot of state.travas) pecas[slot] = recipe.pecas[slot];
      return { ...state, seed, recipe: { ...recipe, pecas } };
    }
    case 'robo.proximaSeed':
      return apply({ ...state, seed: generateNextDeterministicSeed(state.seed, 1) }, { type: 'robo.sortear' }, defaultState);
    case 'robo.gerarAleatorio': {
      const seed = command.seed?.trim() || generateNextDeterministicSeed(state.seed, 1);
      const rng = createComponentRng(seed, 'estudio', GENERATOR_VERSION, 'aleatorio-chassi');
      const curApp = appearanceOf(recipe);
      const { custom, archetypeLabel } = rollRandomCustomization(seed, curApp.personalizacao, state.travas);
      const slimEligible =
        custom.tronco.plano === 'humanoide' ||
        custom.tronco.plano === 'ave' ||
        custom.tronco.plano === 'hover' ||
        custom.tronco.plano === 'quadrupede' ||
        custom.tronco.plano === 'centauro';
      const chassi: ChassisId = slimEligible ? rng.pickOne<ChassisId>(['larga', 'esguia']) : 'larga';
      const nome = `${archetypeLabel} #${seed.slice(-4)}`;
      const rolled = rollRobot(seed, chassi, nome);
      const pecas = { ...rolled.pecas };
      for (const slot of state.travas) pecas[slot] = recipe.pecas[slot];
      const nearProp = (key: ProportionKey): number => {
        const [min, max] = PROPORTION_RANGE[key];
        const span = max - min;
        const center = DEFAULT_PROPORTIONS[key];
        return clampProportion(key, Math.round((center + rng.nextRange(-span * 0.24, span * 0.24)) * 100) / 100);
      };
      const proporcoes = {} as Record<ProportionKey, number>;
      for (const key of PROPORTION_KEYS) proporcoes[key] = nearProp(key);
      const acabamento: Finish = rng.pickOne(FINISHES);
      const modoCores: PaletteMode = rng.pickOne<PaletteMode>(['por_peca', 'unica']);
      const padraoPintura: PaintPattern = rng.nextBoolean(0.45) ? 'solido' : rng.pickOne(PAINT_PATTERNS);
      const decalque: DecalId = rng.nextBoolean(0.45) ? 'nenhum' : rng.pickOne(DECAL_IDS);
      const numeroPeito = rng.nextBoolean(0.45) ? String(rng.nextInt(1, 99)).padStart(2, '0') : '';

      // Preserva cores individuais de encaixes travados e usa corretamente por_peca vs unica + pintura por encaixe!
      const coresPorEncaixe: Partial<Record<SlotId, Partial<Palette>>> = {};
      for (const slot of state.travas) {
        const kept = curApp.coresPorEncaixe[slot];
        if (kept) coresPorEncaixe[slot] = { ...kept };
      }
      const unlockedSlots = SLOT_IDS.filter((s) => !state.travas.has(s) && s !== 'acessorio');
      let cores: Partial<Palette> = {};
      if (modoCores === 'unica') {
        cores = randomPalette(seed);
        if (rng.nextBoolean(0.4) && unlockedSlots.length > 0) {
          const accentSlot = rng.pickOne(unlockedSlots);
          const accentPal = randomPalette(`${seed}:slot:${accentSlot}`);
          coresPorEncaixe[accentSlot] = { acento: accentPal.acento, emissivo: accentPal.emissivo };
        }
      } else {
        // No modo 'por_peca', mantém cores globais livres para cada peça exibir sua paleta de família,
        // e aplica destaques personalizados por encaixe em 1–2 peças destravadas!
        if (rng.nextBoolean(0.7) && unlockedSlots.length > 0) {
          const count = Math.min(unlockedSlots.length, rng.nextInt(1, 2));
          for (let i = 0; i < count; i += 1) {
            const slot = rng.pickOne(unlockedSlots);
            const slotPal = randomPalette(`${seed}:peca:${slot}:${i}`);
            coresPorEncaixe[slot] = rng.nextBoolean(0.5)
              ? { placa: slotPal.placa, acento: slotPal.acento }
              : { acento: slotPal.acento, emissivo: slotPal.emissivo };
          }
        }
      }

      const aparencia: Appearance = {
        ...curApp,
        modoCores,
        acabamento,
        padraoPintura,
        decalque,
        numeroPeito,
        pecasQuebradas: [],
        cores,
        coresPorEncaixe,
        proporcoes,
        personalizacao: custom,
        pbr: rollRandomPbr(seed, curApp.pbr, state.travas),
        vfx: resolveVfxConfig({
          jatos: {
            estilo: rng.nextBoolean(0.35) ? 'padrao' : rng.pickOne<VfxStyle>(VFX_STYLES),
            intensidade: Math.round(rng.nextRange(0.95, 1.55) * 100) / 100,
          },
          armas: {
            estilo: rng.nextBoolean(0.35) ? 'padrao' : rng.pickOne<VfxStyle>(VFX_STYLES),
            intensidade: Math.round(rng.nextRange(0.95, 1.55) * 100) / 100,
          },
          passos: {
            estilo: rng.nextBoolean(0.45) ? 'padrao' : rng.pickOne<VfxStyle>(VFX_STYLES),
            intensidade: Math.round(rng.nextRange(0.9, 1.45) * 100) / 100,
          },
        }),
      };
      return { ...state, seed, recipe: { ...rolled, nome, chassi, pecas, aparencia } };
    }
    case 'robo.familia': {
      const curApp = appearanceOf(recipe);
      const base = familyRecipe(command.familia, state.seed, 'rara', curApp.ladoArmaAssinatura);
      const pecas = { ...base.pecas };
      for (const slot of state.travas) pecas[slot] = recipe.pecas[slot];
      // Trocar de família volta às cores de fábrica e plano humanoide limpo.
      const aparencia: Appearance = {
        ...curApp,
        cores: {},
        coresPorEncaixe: {},
        pecasQuebradas: [],
        personalizacao: DEFAULT_CUSTOMIZATION,
      };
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
    case 'pintura.padrao':
      return { ...state, recipe: withAppearance(recipe, { padraoPintura: command.padrao }) };
    case 'emblema.definir': {
      const a = appearanceOf(recipe);
      return {
        ...state,
        recipe: withAppearance(recipe, {
          decalque: command.decalque ?? a.decalque,
          numeroPeito: command.numeroPeito !== undefined ? sanitizeChestNumber(command.numeroPeito) : a.numeroPeito,
        }),
      };
    }
    case 'arma.ladoAssinatura': {
      const a = appearanceOf(recipe);
      if (command.lado === a.ladoArmaAssinatura) return state;
      const rightModel = findModel(mirrorArmModelId(recipe.pecas.bracoEsquerdo.modelo, 'bracoDireito'));
      const leftModel = findModel(mirrorArmModelId(recipe.pecas.bracoDireito.modelo, 'bracoEsquerdo'));
      const nextPecas = { ...recipe.pecas };
      if (rightModel && leftModel) {
        nextPecas.bracoDireito = recipeFromModel(
          rightModel,
          recipe.pecas.bracoEsquerdo.seed,
          recipe.pecas.bracoEsquerdo.raridade,
          recipe.pecas.bracoEsquerdo.origem,
        );
        nextPecas.bracoEsquerdo = recipeFromModel(
          leftModel,
          recipe.pecas.bracoDireito.seed,
          recipe.pecas.bracoDireito.raridade,
          recipe.pecas.bracoDireito.origem,
        );
      }
      const nextCustom = resolveCustomization({
        ...a.personalizacao,
        bracoDireito: a.personalizacao.bracoEsquerdo,
        bracoEsquerdo: a.personalizacao.bracoDireito,
      });
      return {
        ...state,
        recipe: {
          ...recipe,
          pecas: nextPecas,
          aparencia: {
            ...a,
            ladoArmaAssinatura: command.lado,
            personalizacao: nextCustom,
          },
        },
      };
    }
    case 'dano.alternar': {
      const a = appearanceOf(recipe);
      const set = new Set<SlotId>(a.pecasQuebradas);
      const shouldBreak = command.quebrada ?? !set.has(command.slot);
      if (shouldBreak) set.add(command.slot);
      else set.delete(command.slot);
      return {
        ...state,
        recipe: withAppearance(recipe, { pecasQuebradas: SLOT_IDS.filter((s) => set.has(s)) }),
      };
    }
    case 'dano.limpar':
      return { ...state, recipe: withAppearance(recipe, { pecasQuebradas: [] }) };
    case 'peca.equiparReceita': {
      const model = findModel(command.peca.modelo);
      if (!model || model.encaixe !== command.peca.encaixe) {
        return `A peça ${command.peca.modelo} não pôde ser equipada.`;
      }
      let next = setPart(recipe, model.encaixe, model.id, command.peca.seed, command.peca.raridade);
      next = {
        ...next,
        pecas: {
          ...next.pecas,
          [model.encaixe]: recipeFromModel(model, command.peca.seed, command.peca.raridade, command.peca.origem),
        },
      };
      return { ...state, recipe: next };
    }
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
    case 'vfx.definir': {
      const a = appearanceOf(recipe);
      const curChan = a.vfx[command.canal];
      const merged: Partial<VfxChannelConfig> = {
        ...curChan,
        ...command.patch,
      };
      if (command.patch.limparCor) {
        delete (merged as { cor?: string }).cor;
      }
      const nextVfx = resolveVfxConfig({
        ...a.vfx,
        [command.canal]: merged,
      });
      return { ...state, recipe: withAppearance(recipe, { vfx: nextVfx }) };
    }
    case 'vfx.padrao': {
      const a = appearanceOf(recipe);
      if (!command.canal) {
        return { ...state, recipe: withAppearance(recipe, { vfx: DEFAULT_VFX_CONFIG }) };
      }
      return {
        ...state,
        recipe: withAppearance(recipe, {
          vfx: resolveVfxConfig({ ...a.vfx, [command.canal]: DEFAULT_VFX_CONFIG[command.canal] }),
        }),
      };
    }
    case 'receita.carregar': {
      const parsed = parseRecipe(command.json);
      if (!parsed.recipe) return parsed.errors.join(' ');
      return { ...state, recipe: parsed.recipe, travas: new Set() };
    }
  }
}

const COMMAND_SLOT_NAMES: Readonly<Record<SlotId, string>> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoDireito: 'Braço direito',
  bracoEsquerdo: 'Braço esquerdo',
  pernaDireita: 'Perna direita',
  pernaEsquerda: 'Perna esquerda',
  acessorio: 'Dorso',
};

const PATTERN_NAMES: Readonly<Record<PaintPattern, string>> = {
  solido: 'Sólido',
  listras: 'Listras',
  camuflagem: 'Camuflagem',
  meio_a_meio: 'Meio a meio',
};

const FINISH_NAMES: Readonly<Record<Finish, string>> = {
  fosco: 'Fosco',
  acetinado: 'Acetinado',
  metalico: 'Metálico',
};

export function describeCommand(command: StudioCommand): string {
  switch (command.type) {
    case 'robo.restaurar':
      return 'Restaurar padrão';
    case 'robo.sortear':
      return command.seed ? `Sortear seed ${command.seed}` : 'Sortear peças';
    case 'robo.proximaSeed':
      return 'Próxima seed';
    case 'robo.gerarAleatorio':
      return 'Robô aleatório';
    case 'robo.familia':
      return `Família: ${MOTIFS[command.familia].nome}`;
    case 'robo.nome':
      return `Renomear: ${command.nome.trim().slice(0, 20)}`;
    case 'robo.armacao':
      return `Armação: ${command.chassi === 'esguia' ? 'Esguia' : 'Larga'}`;
    case 'robo.raridade':
      return `Raridade: ${command.raridade}`;
    case 'peca.trocar': {
      const m = findModel(command.modelo);
      return `Peça (${COMMAND_SLOT_NAMES[command.slot]}): ${m?.nome ?? command.modelo}`;
    }
    case 'peca.raridade':
      return `Raridade (${COMMAND_SLOT_NAMES[command.slot]}): ${command.raridade}`;
    case 'peca.travar':
      return `${command.travada ? 'Travar' : 'Destravar'} ${COMMAND_SLOT_NAMES[command.slot]}`;
    case 'peca.sortear':
      return `Sortear ${COMMAND_SLOT_NAMES[command.slot]}`;
    case 'peca.equiparReceita':
      return `Equipar drop (${COMMAND_SLOT_NAMES[command.peca.encaixe]})`;
    case 'cores.modo':
      return `Cores: ${command.modo === 'unica' ? 'Cor única' : 'Por peça'}`;
    case 'cores.definir':
      return command.slot ? `Cor (${COMMAND_SLOT_NAMES[command.slot]})` : `Cor (${command.regiao})`;
    case 'cores.paleta':
      return command.slot ? `Paleta (${COMMAND_SLOT_NAMES[command.slot]})` : 'Aplicar paleta';
    case 'cores.limpar':
    case 'cores.limparRegiao':
      return 'Limpar cores';
    case 'cores.sortear':
      return 'Cores aleatórias';
    case 'acabamento.definir':
      return `Acabamento: ${FINISH_NAMES[command.acabamento]}`;
    case 'pintura.padrao':
      return `Padrão: ${PATTERN_NAMES[command.padrao]}`;
    case 'emblema.definir':
      return command.decalque !== undefined ? `Decalque: ${command.decalque}` : `Número no peito: ${command.numeroPeito || 'nenhum'}`;
    case 'arma.ladoAssinatura':
      return `Assinatura: braço ${command.lado}`;
    case 'dano.alternar':
      return `Dano: ${COMMAND_SLOT_NAMES[command.slot]}`;
    case 'dano.limpar':
      return 'Reparar peças';
    case 'proporcao.definir':
      return `Proporção: ${command.chave}`;
    case 'proporcao.padrao':
      return 'Proporções padrão';
    case 'proporcao.sortear':
      return 'Proporções aleatórias';
    case 'personalizacao.definir': {
      const p = command.patch;
      if (p.tronco?.plano) return `Plano: ${p.tronco.plano}`;
      if (p.pernas?.locomocao) return `Locomoção: ${p.pernas.locomocao}`;
      if (p.cabeca) return 'Personalizar cabeça';
      if (p.cauda) return 'Personalizar cauda';
      if (p.asas) return 'Personalizar asas';
      if (p.dorso) return 'Personalizar dorso';
      if (p.bracoDireito || p.bracoEsquerdo) return 'Personalizar braços';
      return 'Personalizar corpo';
    }
    case 'personalizacao.preset': {
      const preset = ARCHETYPE_PRESETS.find((item) => item.id === command.id);
      return `Arquétipo: ${preset?.nome ?? command.id}`;
    }
    case 'personalizacao.padrao':
      return 'Corpo padrão';
    case 'pbr.definir':
      return 'Ajustar material PBR';
    case 'pbr.imagem':
      return `Mapa PBR (${command.canal})`;
    case 'pbr.preset': {
      const preset = PBR_MATERIAL_PRESETS.find((item) => item.id === command.presetId);
      return `Material PBR: ${preset?.nome ?? command.presetId}`;
    }
    case 'pbr.limpar':
      return 'Limpar PBR';
    case 'vfx.definir':
      return `Partículas (${VFX_CHANNEL_LABELS[command.canal].label})`;
    case 'vfx.padrao':
      return command.canal ? `Restaurar VFX (${VFX_CHANNEL_LABELS[command.canal].label})` : 'Restaurar partículas VFX';
    case 'receita.carregar':
      return 'Carregar receita';
  }
}

/**
 * Gera uma receita inicial completa e rica para uma seed (usada na inicialização aleatória do estúdio,
 * sem adicionar entrada extra no histórico de desfazer).
 */
export function createRandomInitialRecipe(seed: string): RobotRecipe {
  const baseState: StudioState = {
    seed,
    recipe: { ...rollRobot(seed, 'larga', `Robô ${seed}`), aparencia: DEFAULT_APPEARANCE },
    travas: new Set(),
  };
  const rolled = apply(baseState, { type: 'robo.gerarAleatorio', seed }, baseState);
  return typeof rolled === 'string' ? baseState.recipe : rolled.recipe;
}

export function createStudio(initialSeed = '48213', initialRecipe?: RobotRecipe): Studio {
  const defaultState: StudioState = {
    seed: initialSeed,
    recipe: initialRecipe ?? { ...rollRobot(initialSeed, 'larga', `Robô ${initialSeed}`), aparencia: DEFAULT_APPEARANCE },
    travas: new Set(),
  };
  let state: StudioState = defaultState;
  let robot = buildRobot(state.recipe);
  const timeline: { state: StudioState; label: string; mergeKey: string | undefined }[] = [
    { state: defaultState, label: 'Estado inicial', mergeKey: undefined },
  ];
  let cursor = 0;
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
      const next = apply(state, command, defaultState);
      if (typeof next === 'string') return { ok: false, message: next };
      const label = describeCommand(command);
      const merging =
        options.mergeKey !== undefined &&
        options.mergeKey === lastMergeKey &&
        cursor > 0 &&
        cursor === timeline.length - 1;
      if (merging) {
        timeline[cursor] = { state: next, label, mergeKey: options.mergeKey };
      } else {
        timeline.length = cursor + 1;
        timeline.push({ state: next, label, mergeKey: options.mergeKey });
        if (timeline.length > HISTORY_LIMIT + 1) timeline.shift();
        cursor = timeline.length - 1;
      }
      lastMergeKey = options.mergeKey;
      commit(next);
      return { ok: true };
    },
    undo() {
      if (cursor <= 0) return false;
      cursor -= 1;
      lastMergeKey = undefined;
      commit(timeline[cursor]!.state);
      return true;
    },
    redo() {
      if (cursor >= timeline.length - 1) return false;
      cursor += 1;
      lastMergeKey = undefined;
      commit(timeline[cursor]!.state);
      return true;
    },
    canUndo: () => cursor > 0,
    canRedo: () => cursor < timeline.length - 1,
    undoLabel: () => (cursor > 0 ? timeline[cursor]!.label : null),
    redoLabel: () => (cursor < timeline.length - 1 ? timeline[cursor + 1]!.label : null),
    history: () => timeline.map((entry, index) => ({ index, label: entry.label, current: index === cursor })),
    historyIndex: () => cursor,
    jumpToHistory(index: number) {
      if (!Number.isInteger(index) || index < 0 || index >= timeline.length || index === cursor) return false;
      cursor = index;
      lastMergeKey = undefined;
      commit(timeline[cursor]!.state);
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
