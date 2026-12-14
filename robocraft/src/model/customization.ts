// Personalização profunda do Mega Robotz / RoboCraft Studio (100% headless e determinística).
// Regra imutável: apenas 6 slots de loot (cabeça, tronco, braço D/E, perna D/E).
// Todo o resto — planos corporais, coluna, estreitamento de tronco/ombros, subpeças de cabeça,
// cauda no socket pélvico (nunca nas costas!), asas dorsais, pod traseiro, modos de braço
// (serra, bazooka, asa, pata, pinça) e tipos de pé (galinha, ave, macaco, casco, pata) —
// vive aqui dentro como parâmetros serializáveis por robô.

import type { SlotId, VisualFamily } from './contract.ts';
import {
  computeRobotWeightProfile,
  type RobotWeightProfile,
  type WeightComputationInput,
} from './weight-system.ts';

export const LOOT_SLOT_IDS = [
  'cabeca',
  'tronco',
  'bracoDireito',
  'bracoEsquerdo',
  'pernaDireita',
  'pernaEsquerda',
] as const satisfies readonly SlotId[];
export type LootSlotId = (typeof LOOT_SLOT_IDS)[number];

export const BODY_PLANS = [
  'humanoide',
  'ave',
  'quadrupede',
  'aranha',
  'centopeia',
  'centauro',
  'tanque',
  'hover',
] as const;
export type BodyPlan = (typeof BODY_PLANS)[number];

export const SKULL_SHAPES = [
  'padrao',
  'redondo',
  'quadrado',
  'focinho',
  'lobo',
  'tubarao',
  'aguia',
  'dragao',
  'bico',
  'aracnideo',
  'torre',
] as const;
export type SkullShape = (typeof SKULL_SHAPES)[number];

export const EYE_COUNTS = ['padrao', '0', '1', '2', '3', '4', '6', '8'] as const;
export type EyeCountOption = (typeof EYE_COUNTS)[number];

export const EYE_SHAPES = ['padrao', 'visor', 'redondo', 'fenda', 'composto', 'pedunculo'] as const;
export type EyeShape = (typeof EYE_SHAPES)[number];

export const MOUTH_TYPES = [
  'padrao',
  'nenhuma',
  'grade',
  'mandibula',
  'bico_galinha',
  'bico_rapina',
  'presas',
  'queliceras',
  'tromba',
] as const;
export type MouthType = (typeof MOUTH_TYPES)[number];

export const HORN_TYPES = ['padrao', 'nenhum', 'unico', 'duplo', 'curvo', 'besouro', 'pincas', 'galhada'] as const;
export type HornType = (typeof HORN_TYPES)[number];

export const EAR_TYPES = ['padrao', 'nenhuma', 'pontuda', 'redonda', 'grande', 'antena'] as const;
export type EarType = (typeof EAR_TYPES)[number];

export const CREST_TYPES = ['padrao', 'nenhuma', 'crista_galinha', 'moicano', 'juba', 'gola', 'pluma'] as const;
export type CrestType = (typeof CREST_TYPES)[number];

export const TAIL_TYPES = [
  'padrao',
  'nenhuma',
  'felina',
  'reptil',
  'mecanica',
  'escorpiao',
  'leque_penas',
  'preensil',
  'clava',
  'lamina',
] as const;
export type TailType = (typeof TAIL_TYPES)[number];

export const WING_TYPES = ['padrao', 'nenhuma', 'penas', 'membrana', 'inseto', 'elitro', 'jato'] as const;
export type WingType = (typeof WING_TYPES)[number];

export const BACK_POD_TYPES = [
  'padrao',
  'nenhum',
  'mochila',
  'propulsor',
  'tanque',
  'radar',
  'canhao_dorsal',
  'capa',
] as const;
export type BackPodType = (typeof BACK_POD_TYPES)[number];

export const ARM_MODES = [
  'padrao',
  'membro',
  'serra',
  'bazooka',
  'canhao',
  'lamina',
  'martelo',
  'broca',
  'escudo',
  'asa',
  'pinca',
  'pata',
  'pedipalpo',
] as const;
export type ArmMode = (typeof ARM_MODES)[number];

export const HAND_TYPES = ['padrao', 'punho', 'luva', 'garra', 'macaco', 'pinca'] as const;
export type HandType = (typeof HAND_TYPES)[number];

export const WEAPON_LAYOUTS = ['padrao', 'compacta', 'avancada', 'lateral'] as const;
export type WeaponLayout = (typeof WEAPON_LAYOUTS)[number];

export const LEG_LOCOMOTIONS = [
  'padrao',
  'bipede',
  'ave_reversa',
  'quadrupede',
  'aranha',
  'centopeia',
  'centauro',
  'foguete',
  'tentaculos',
  'cauda_cobra',
  'sereia',
  'monoroda',
  'mola',
  'esteira',
  'rodas',
  'hidrojato',
  'flutuante',
  'anel_orbital',
  'espiral_energia',
  'pods_flutuantes',
] as const;
export type LegLocomotion = (typeof LEG_LOCOMOTIONS)[number];

export const ARMOR_TIERS = ['leve', 'padrao', 'reforcada', 'pesada'] as const;
export type ArmorTier = (typeof ARMOR_TIERS)[number];

export const FOOT_TYPES = [
  'padrao',
  'bota',
  'galinha',
  'ave_rapina',
  'palmateado',
  'macaco',
  'pata_fera',
  'casco',
  'garra',
] as const;
export type FootType = (typeof FOOT_TYPES)[number];

export interface TorsoCustom {
  readonly plano: BodyPlan;
  /** Nível de blindagem equipada no chassi: altera massa, resistência (Tank), agilidade e animação. */
  readonly blindagem: ArmorTier;
  /** Largura independente do tronco (0.45..1.6): permite estreitar ("entanguecer") o tronco de verdade. */
  readonly largura: number;
  /** Profundidade Z do tronco (0.55..1.6). */
  readonly profundidade: number;
  /** Inclinação frontal da coluna em graus (-25..65). */
  readonly postura: number;
  /** Afastamento dos ombros em relação ao tronco (0.42..1.5): reduzindo, cola os braços no tronco. */
  readonly aberturaOmbros: number;
  /** Deslocamento vertical dos ombros (-0.12..0.12 m). */
  readonly alturaOmbros: number;
  /** Ângulo de repouso dos braços em graus (-25..35): negativo aproxima do tronco, positivo abre. */
  readonly anguloOmbros: number;
  /** Afastamento lateral dos quadris (0.55..1.5). */
  readonly aberturaQuadris: number;
  /** Número de segmentos da coluna na centopeia (3..7). */
  readonly segmentosColuna: number;
}

export interface HeadCustom {
  readonly escalaX: number;
  readonly escalaY: number;
  readonly escalaZ: number;
  readonly cranio: SkullShape;
  readonly olhosQtd: EyeCountOption;
  readonly olhosForma: EyeShape;
  readonly olhosTamanho: number;
  readonly olhosAbertura: number;
  readonly boca: MouthType;
  readonly chifre: HornType;
  readonly chifreTamanho: number;
  readonly orelha: EarType;
  readonly crista: CrestType;
}

export interface TailCustom {
  readonly tipo: TailType;
  readonly comprimento: number;
  readonly curva: number;
  /** Espessura/porte da cauda (0.70..1.40) mantendo encaixe no socket pélvico. */
  readonly espessura: number;
}

export interface WingCustom {
  readonly tipo: WingType;
  readonly envergadura: number;
  /** Altura relativa no dorso (-0.10..0.14 m). */
  readonly altura: number;
  /** Inclinação frontal/dorsal em graus (-25..30). */
  readonly inclinacao: number;
}

export interface BackPodCustom {
  readonly tipo: BackPodType;
  /** Escala proporcional do equipamento dorsal (0.72..1.38). */
  readonly escala: number;
  /** Altura relativa no dorso (-0.10..0.16 m). */
  readonly altura: number;
  /** Profundidade/recuo nas costas (-0.10..0.08 m). */
  readonly profundidade: number;
  /** Abertura lateral entre canos/propulsores/tanques gêmeos (0.75..1.45). */
  readonly abertura: number;
  /** Elevação/inclinação em graus (-25..35) dos canhões e propulsores dorsais. */
  readonly inclinacao: number;
}

export interface ArmSideCustom {
  readonly modo: ArmMode;
  readonly mao: HandType;
  readonly comprimento: number;
  readonly grossura: number;
  /** Escala proporcional da arma/escudo acoplado (0.72..1.38). */
  readonly escalaArma: number;
  /** Deslocamento longitudinal ao longo do antebraço/punho (-0.08..0.10 m). */
  readonly deslocamentoArma: number;
  /** Inclinação da arma/escudo em graus (-35..35). */
  readonly anguloArma: number;
  /** Disposição da arma/acessório no braço (padrão, compacta, avançada, lateral). */
  readonly disposicaoArma: WeaponLayout;
}

export interface LegCustom {
  readonly locomocao: LegLocomotion;
  readonly pe: FootType;
  readonly dedos: 2 | 3 | 4 | 5;
  readonly tamanhoGarra: number;
}

export interface RobotCustomization {
  readonly tronco: TorsoCustom;
  readonly cabeca: HeadCustom;
  readonly cauda: TailCustom;
  readonly asas: WingCustom;
  readonly dorso: BackPodCustom;
  readonly bracoDireito: ArmSideCustom;
  readonly bracoEsquerdo: ArmSideCustom;
  readonly pernas: LegCustom;
}

export type RobotCustomizationInput = {
  readonly tronco?: Readonly<Partial<TorsoCustom>>;
  readonly cabeca?: Readonly<Partial<HeadCustom>>;
  readonly cauda?: Readonly<Partial<TailCustom>>;
  readonly asas?: Readonly<Partial<WingCustom>>;
  readonly dorso?: Readonly<Partial<BackPodCustom>>;
  readonly bracoDireito?: Readonly<Partial<ArmSideCustom>>;
  readonly bracoEsquerdo?: Readonly<Partial<ArmSideCustom>>;
  readonly pernas?: Readonly<Partial<LegCustom>>;
};

export const DEFAULT_CUSTOMIZATION: RobotCustomization = {
  tronco: {
    plano: 'humanoide',
    blindagem: 'padrao',
    largura: 1,
    profundidade: 1,
    postura: 0,
    aberturaOmbros: 1,
    alturaOmbros: 0,
    anguloOmbros: 0,
    aberturaQuadris: 1,
    segmentosColuna: 5,
  },
  cabeca: {
    escalaX: 1,
    escalaY: 1,
    escalaZ: 1,
    cranio: 'padrao',
    olhosQtd: 'padrao',
    olhosForma: 'padrao',
    olhosTamanho: 1,
    olhosAbertura: 1,
    boca: 'padrao',
    chifre: 'padrao',
    chifreTamanho: 1,
    orelha: 'padrao',
    crista: 'padrao',
  },
  cauda: {
    tipo: 'padrao',
    comprimento: 1,
    curva: 0,
    espessura: 1,
  },
  asas: {
    tipo: 'padrao',
    envergadura: 1,
    altura: 0,
    inclinacao: 0,
  },
  dorso: {
    tipo: 'padrao',
    escala: 1,
    altura: 0,
    profundidade: 0,
    abertura: 1,
    inclinacao: 0,
  },
  bracoDireito: {
    modo: 'padrao',
    mao: 'padrao',
    comprimento: 1,
    grossura: 1,
    escalaArma: 1,
    deslocamentoArma: 0,
    anguloArma: 0,
    disposicaoArma: 'padrao',
  },
  bracoEsquerdo: {
    modo: 'padrao',
    mao: 'padrao',
    comprimento: 1,
    grossura: 1,
    escalaArma: 1,
    deslocamentoArma: 0,
    anguloArma: 0,
    disposicaoArma: 'padrao',
  },
  pernas: {
    locomocao: 'padrao',
    pe: 'padrao',
    dedos: 3,
    tamanhoGarra: 1,
  },
};

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function pickEnum<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

function resolveArmSide(input: Readonly<Partial<ArmSideCustom>> | undefined): ArmSideCustom {
  const d = DEFAULT_CUSTOMIZATION.bracoDireito;
  return {
    modo: pickEnum(input?.modo, ARM_MODES, d.modo),
    mao: pickEnum(input?.mao, HAND_TYPES, d.mao),
    comprimento: clamp(input?.comprimento, 0.6, 1.65, d.comprimento),
    grossura: clamp(input?.grossura, 0.6, 1.5, d.grossura),
    escalaArma: clamp(input?.escalaArma, 0.72, 1.38, d.escalaArma),
    deslocamentoArma: clamp(input?.deslocamentoArma, -0.08, 0.1, d.deslocamentoArma),
    anguloArma: clamp(input?.anguloArma, -35, 35, d.anguloArma),
    disposicaoArma: pickEnum(input?.disposicaoArma, WEAPON_LAYOUTS, d.disposicaoArma),
  };
}

export function resolveCustomization(input?: RobotCustomizationInput | null): RobotCustomization {
  if (!input) return DEFAULT_CUSTOMIZATION;
  const dt = DEFAULT_CUSTOMIZATION.tronco;
  const dh = DEFAULT_CUSTOMIZATION.cabeca;
  const dc = DEFAULT_CUSTOMIZATION.cauda;
  const dw = DEFAULT_CUSTOMIZATION.asas;
  const db = DEFAULT_CUSTOMIZATION.dorso;
  const dl = DEFAULT_CUSTOMIZATION.pernas;
  const dedosRaw = input.pernas?.dedos;
  const dedos: 2 | 3 | 4 | 5 = dedosRaw === 2 || dedosRaw === 3 || dedosRaw === 4 || dedosRaw === 5 ? dedosRaw : dl.dedos;
  return {
    tronco: {
      plano: pickEnum(input.tronco?.plano, BODY_PLANS, dt.plano),
      blindagem: pickEnum(input.tronco?.blindagem, ARMOR_TIERS, dt.blindagem),
      largura: clamp(input.tronco?.largura, 0.45, 1.6, dt.largura),
      profundidade: clamp(input.tronco?.profundidade, 0.55, 1.6, dt.profundidade),
      postura: clamp(input.tronco?.postura, -25, 65, dt.postura),
      aberturaOmbros: clamp(input.tronco?.aberturaOmbros, 0.42, 1.5, dt.aberturaOmbros),
      alturaOmbros: clamp(input.tronco?.alturaOmbros, -0.12, 0.12, dt.alturaOmbros),
      anguloOmbros: clamp(input.tronco?.anguloOmbros, -25, 35, dt.anguloOmbros),
      aberturaQuadris: clamp(input.tronco?.aberturaQuadris, 0.55, 1.5, dt.aberturaQuadris),
      segmentosColuna: Math.round(clamp(input.tronco?.segmentosColuna, 3, 7, dt.segmentosColuna)),
    },
    cabeca: {
      escalaX: clamp(input.cabeca?.escalaX, 0.55, 1.85, dh.escalaX),
      escalaY: clamp(input.cabeca?.escalaY, 0.55, 1.85, dh.escalaY),
      escalaZ: clamp(input.cabeca?.escalaZ, 0.55, 1.85, dh.escalaZ),
      cranio: pickEnum(input.cabeca?.cranio, SKULL_SHAPES, dh.cranio),
      olhosQtd: pickEnum(input.cabeca?.olhosQtd, EYE_COUNTS, dh.olhosQtd),
      olhosForma: pickEnum(input.cabeca?.olhosForma, EYE_SHAPES, dh.olhosForma),
      olhosTamanho: clamp(input.cabeca?.olhosTamanho, 0.6, 1.7, dh.olhosTamanho),
      olhosAbertura: clamp(input.cabeca?.olhosAbertura, 0.5, 1.6, dh.olhosAbertura),
      boca: pickEnum(input.cabeca?.boca, MOUTH_TYPES, dh.boca),
      chifre: pickEnum(input.cabeca?.chifre, HORN_TYPES, dh.chifre),
      chifreTamanho: clamp(input.cabeca?.chifreTamanho, 0.5, 1.8, dh.chifreTamanho),
      orelha: pickEnum(input.cabeca?.orelha, EAR_TYPES, dh.orelha),
      crista: pickEnum(input.cabeca?.crista, CREST_TYPES, dh.crista),
    },
    cauda: {
      tipo: pickEnum(input.cauda?.tipo, TAIL_TYPES, dc.tipo),
      comprimento: clamp(input.cauda?.comprimento, 0.5, 1.8, dc.comprimento),
      curva: clamp(input.cauda?.curva, -1, 1, dc.curva),
      espessura: clamp(input.cauda?.espessura, 0.7, 1.4, dc.espessura),
    },
    asas: {
      tipo: pickEnum(input.asas?.tipo, WING_TYPES, dw.tipo),
      envergadura: clamp(input.asas?.envergadura, 0.6, 1.7, dw.envergadura),
      altura: clamp(input.asas?.altura, -0.1, 0.14, dw.altura),
      inclinacao: clamp(input.asas?.inclinacao, -25, 30, dw.inclinacao),
    },
    dorso: {
      tipo: pickEnum(input.dorso?.tipo, BACK_POD_TYPES, db.tipo),
      escala: clamp(input.dorso?.escala, 0.72, 1.38, db.escala),
      altura: clamp(input.dorso?.altura, -0.1, 0.16, db.altura),
      profundidade: clamp(input.dorso?.profundidade, -0.1, 0.08, db.profundidade),
      abertura: clamp(input.dorso?.abertura, 0.75, 1.45, db.abertura),
      inclinacao: clamp(input.dorso?.inclinacao, -25, 35, db.inclinacao),
    },
    bracoDireito: resolveArmSide(input.bracoDireito),
    bracoEsquerdo: resolveArmSide(input.bracoEsquerdo),
    pernas: {
      locomocao: pickEnum(input.pernas?.locomocao, LEG_LOCOMOTIONS, dl.locomocao),
      pe: pickEnum(input.pernas?.pe, FOOT_TYPES, dl.pe),
      dedos,
      tamanhoGarra: clamp(input.pernas?.tamanhoGarra, 0.4, 1.8, dl.tamanhoGarra),
    },
  };
}

/** Verifica se a personalização de cabeça tem qualquer desvio do padrão da família. */
export function hasHeadOverrides(h: HeadCustom): boolean {
  return (
    h.cranio !== 'padrao' ||
    h.olhosQtd !== 'padrao' ||
    h.olhosForma !== 'padrao' ||
    h.olhosTamanho !== 1 ||
    h.olhosAbertura !== 1 ||
    h.boca !== 'padrao' ||
    h.chifre !== 'padrao' ||
    h.chifreTamanho !== 1 ||
    h.orelha !== 'padrao' ||
    h.crista !== 'padrao'
  );
}

/** Resolve o modo efetivo do braço considerando o plano corporal do tronco. */
export function effectiveArmMode(custom: RobotCustomization, side: 'bracoDireito' | 'bracoEsquerdo'): Exclude<ArmMode, 'padrao'> | 'padrao' {
  const explicit = custom[side].modo;
  if (explicit !== 'padrao') return explicit;
  switch (custom.tronco.plano) {
    case 'quadrupede':
      return 'pata';
    case 'ave':
      return 'asa';
    case 'aranha':
      return 'pedipalpo';
    case 'centopeia':
      return 'pinca';
    default:
      return 'padrao';
  }
}

/** Resolve o tipo locomotor efetivo das pernas considerando o plano corporal. */
export function effectiveLegLocomotion(custom: RobotCustomization): LegLocomotion {
  if (custom.pernas.locomocao !== 'padrao') return custom.pernas.locomocao;
  switch (custom.tronco.plano) {
    case 'ave':
      return 'ave_reversa';
    case 'quadrupede':
      return 'quadrupede';
    case 'aranha':
      return 'aranha';
    case 'centopeia':
      return 'centopeia';
    case 'centauro':
      return 'centauro';
    case 'tanque':
      return 'esteira';
    case 'hover':
      return 'flutuante';
    default:
      return 'padrao';
  }
}

/** Resolve o tipo de pé efetivo considerando o plano corporal. */
export function effectiveFootType(custom: RobotCustomization): FootType {
  if (custom.pernas.pe !== 'padrao') return custom.pernas.pe;
  switch (custom.tronco.plano) {
    case 'ave':
      return 'galinha';
    case 'quadrupede':
      return 'pata_fera';
    case 'centauro':
      return 'casco';
    default:
      return 'padrao';
  }
}

/** Etiquetas legíveis em português para o editor. */
export const BODY_PLAN_LABELS: Readonly<Record<BodyPlan, string>> = {
  humanoide: 'Humanoide',
  ave: 'Ave',
  quadrupede: 'Quadrúpede',
  aranha: 'Aranha',
  centopeia: 'Centopeia',
  centauro: 'Centauro',
  tanque: 'Tanque',
  hover: 'Flutuante',
};

export const ARM_MODE_LABELS: Readonly<Record<ArmMode, string>> = {
  padrao: 'Da peça',
  membro: 'Braço + mão',
  serra: 'Serra elétrica',
  bazooka: 'Bazooka',
  canhao: 'Canhão pesado',
  lamina: 'Braço-lâmina',
  martelo: 'Martelo',
  broca: 'Broca',
  escudo: 'Escudo',
  asa: 'Asa-braço',
  pinca: 'Pinça',
  pata: 'Pata dianteira',
  pedipalpo: 'Pedipalpo',
};

export const HAND_TYPE_LABELS: Readonly<Record<HandType, string>> = {
  padrao: 'Da família',
  punho: 'Punho',
  luva: 'Luva',
  garra: 'Garra',
  macaco: 'Mão macaco',
  pinca: 'Pinça',
};

export const WEAPON_LAYOUT_LABELS: Readonly<Record<WeaponLayout, string>> = {
  padrao: 'Padrão',
  compacta: 'Compacta',
  avancada: 'Avançada',
  lateral: 'Lateral',
};

export const LEG_LOCOMOTION_LABELS: Readonly<Record<LegLocomotion, string>> = {
  padrao: 'Do plano',
  bipede: 'Bípede',
  ave_reversa: 'Ave / galinha',
  quadrupede: 'Quadrúpede',
  aranha: 'Aranha (8)',
  centopeia: 'Centopeia',
  centauro: 'Centauro (4)',
  foguete: 'Foguetes (voo)',
  tentaculos: 'Tentáculos (8)',
  cauda_cobra: 'Cauda cobra',
  sereia: 'Cauda sereia',
  monoroda: 'Monorroda',
  mola: 'Molas (salto)',
  esteira: 'Esteira',
  rodas: 'Rodas',
  hidrojato: 'Hidrojato (mar)',
  flutuante: 'Saia antigrav',
  anel_orbital: 'Anel orbital',
  espiral_energia: 'Espectro plasma',
  pods_flutuantes: 'Tríade reatores',
};

export const ARMOR_TIER_LABELS: Readonly<Record<ArmorTier, string>> = {
  leve: 'Leve (Titânio)',
  padrao: 'Padrão (Liga)',
  reforcada: 'Reforçada (Aço)',
  pesada: 'Pesada (Tank)',
};

export const FOOT_TYPE_LABELS: Readonly<Record<FootType, string>> = {
  padrao: 'Padrão',
  bota: 'Bota',
  galinha: 'Galinha',
  ave_rapina: 'Ave rapina',
  palmateado: 'Palmateado',
  macaco: 'Pé macaco',
  pata_fera: 'Pata fera',
  casco: 'Casco',
  garra: 'Garra raptor',
};

export const TAIL_TYPE_LABELS: Readonly<Record<TailType, string>> = {
  padrao: 'Automática',
  nenhuma: 'Nenhuma',
  felina: 'Felina',
  reptil: 'Réptil',
  mecanica: 'Mecânica',
  escorpiao: 'Escorpião',
  leque_penas: 'Leque penas',
  preensil: 'Preênsil',
  clava: 'Clava',
  lamina: 'Lâmina',
};

export const WING_TYPE_LABELS: Readonly<Record<WingType, string>> = {
  padrao: 'Automática',
  nenhuma: 'Nenhuma',
  penas: 'Penas',
  membrana: 'Morcego',
  inseto: 'Inseto',
  elitro: 'Élitro',
  jato: 'Asa-jato',
};

export const BACK_POD_LABELS: Readonly<Record<BackPodType, string>> = {
  padrao: 'Automático',
  nenhum: 'Nenhum',
  mochila: 'Mochila',
  propulsor: 'Propulsor',
  tanque: 'Tanques',
  radar: 'Radar',
  canhao_dorsal: 'Canhão dorsal',
  capa: 'Capa',
};

export const SKULL_SHAPE_LABELS: Readonly<Record<SkullShape, string>> = {
  padrao: 'Da família',
  redondo: 'Redondo',
  quadrado: 'Quadrado',
  focinho: 'Focinho',
  lobo: 'Lobo',
  tubarao: 'Tubarão',
  aguia: 'Águia',
  dragao: 'Dragão',
  bico: 'Bico',
  aracnideo: 'Aracnídeo',
  torre: 'Torre',
};

export const EYE_SHAPE_LABELS: Readonly<Record<EyeShape, string>> = {
  padrao: 'Da família',
  visor: 'Visor',
  redondo: 'Redondos',
  fenda: 'Fenda',
  composto: 'Compostos',
  pedunculo: 'Pedúnculo',
};

export const MOUTH_TYPE_LABELS: Readonly<Record<MouthType, string>> = {
  padrao: 'Da família',
  nenhuma: 'Sem boca',
  grade: 'Grade',
  mandibula: 'Mandíbula',
  bico_galinha: 'Bico galinha',
  bico_rapina: 'Bico rapina',
  presas: 'Presas',
  queliceras: 'Quelíceras',
  tromba: 'Tromba',
};

export const HORN_TYPE_LABELS: Readonly<Record<HornType, string>> = {
  padrao: 'Da família',
  nenhum: 'Nenhum',
  unico: 'Nasal único',
  duplo: 'Duplo',
  curvo: 'Curvo',
  besouro: 'Besouro',
  pincas: 'Pinças',
  galhada: 'Galhada',
};

export const EAR_TYPE_LABELS: Readonly<Record<EarType, string>> = {
  padrao: 'Da família',
  nenhuma: 'Nenhuma',
  pontuda: 'Pontuda',
  redonda: 'Redonda',
  grande: 'Grande',
  antena: 'Antenas',
};

export const CREST_TYPE_LABELS: Readonly<Record<CrestType, string>> = {
  padrao: 'Da família',
  nenhuma: 'Nenhuma',
  crista_galinha: 'Crista galinha',
  moicano: 'Moicano',
  juba: 'Juba',
  gola: 'Gola',
  pluma: 'Pluma',
};

/** Arquétipos prontos de 1 clique (provam todos os planos corporais, sockets e subpeças sem nenhum slot novo!). */
export interface ArchetypePreset {
  readonly id: string;
  readonly nome: string;
  readonly subtitulo: string;
  readonly familia: VisualFamily;
  readonly paleta: Readonly<{ placa: string; acento: string; junta: string; emissivo: string }>;
  readonly personalizacao: RobotCustomizationInput;
}

export const ARCHETYPE_PRESETS: readonly ArchetypePreset[] = [
  {
    id: 'galinha_guerra',
    nome: 'Galinha de Guerra',
    subtitulo: 'Ave · crista, bico, pé 3+1, leque na garupa',
    familia: 'falcao',
    paleta: { placa: '#F1EFEA', acento: '#D92B2B', junta: '#3B3F46', emissivo: '#FFB82E' },
    personalizacao: {
      tronco: { plano: 'ave', largura: 0.78, profundidade: 1.15, postura: 8, aberturaOmbros: 0.72, aberturaQuadris: 0.9 },
      cabeca: { escalaX: 0.95, escalaY: 1.0, escalaZ: 1.08, cranio: 'bico', olhosQtd: '2', olhosForma: 'redondo', boca: 'bico_galinha', chifre: 'nenhum', orelha: 'nenhuma', crista: 'crista_galinha' },
      cauda: { tipo: 'leque_penas', comprimento: 1.05, curva: 0.35 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'asa', mao: 'padrao', comprimento: 0.95, grossura: 0.9 },
      bracoEsquerdo: { modo: 'asa', mao: 'padrao', comprimento: 0.95, grossura: 0.9 },
      pernas: { locomocao: 'ave_reversa', pe: 'galinha', dedos: 3, tamanhoGarra: 0.9 },
    },
  },
  {
    id: 'macaco_mecanico',
    nome: 'Macaco Mecânico',
    subtitulo: 'Primata · pés preênseis, braços longos, cauda pélvica',
    familia: 'lobo',
    paleta: { placa: '#A86E44', acento: '#E8C38D', junta: '#2C2623', emissivo: '#48E5C2' },
    personalizacao: {
      tronco: { plano: 'humanoide', largura: 0.76, profundidade: 0.95, postura: 14, aberturaOmbros: 0.74, anguloOmbros: -6, aberturaQuadris: 0.9 },
      cabeca: { escalaX: 1.02, escalaY: 0.98, escalaZ: 1.04, cranio: 'redondo', olhosQtd: '2', olhosForma: 'redondo', boca: 'mandibula', chifre: 'nenhum', orelha: 'redonda', crista: 'nenhuma' },
      cauda: { tipo: 'preensil', comprimento: 1.4, curva: 0.55 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'membro', mao: 'macaco', comprimento: 1.32, grossura: 0.95 },
      bracoEsquerdo: { modo: 'membro', mao: 'macaco', comprimento: 1.32, grossura: 0.95 },
      pernas: { locomocao: 'bipede', pe: 'macaco', dedos: 5, tamanhoGarra: 0.8 },
    },
  },
  {
    id: 'aranha_cacadora',
    nome: 'Aranha Caçadora',
    subtitulo: 'Aracnídeo · 8 pernas em arco, 6 olhos, quelíceras',
    familia: 'vespa',
    paleta: { placa: '#292D38', acento: '#E03E52', junta: '#151820', emissivo: '#39FF88' },
    personalizacao: {
      tronco: { plano: 'aranha', largura: 1.05, profundidade: 1.15, postura: 0, aberturaOmbros: 0.68, aberturaQuadris: 1.1 },
      cabeca: { escalaX: 1.05, escalaY: 0.82, escalaZ: 1.05, cranio: 'aracnideo', olhosQtd: '6', olhosForma: 'redondo', olhosTamanho: 1.1, boca: 'queliceras', chifre: 'nenhum', orelha: 'nenhuma', crista: 'nenhuma' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'pedipalpo', mao: 'padrao', comprimento: 0.85, grossura: 0.9 },
      bracoEsquerdo: { modo: 'pedipalpo', mao: 'padrao', comprimento: 0.85, grossura: 0.9 },
      pernas: { locomocao: 'aranha', pe: 'garra', dedos: 2, tamanhoGarra: 1.2 },
    },
  },
  {
    id: 'centopeia_blindada',
    nome: 'Centopeia Blindada',
    subtitulo: 'Miriápode · coluna segmentada, 10 pernas, forcípulas',
    familia: 'besouro',
    paleta: { placa: '#D6492A', acento: '#F2B830', junta: '#22262E', emissivo: '#6BFFDF' },
    personalizacao: {
      tronco: { plano: 'centopeia', largura: 0.95, profundidade: 1.0, postura: 0, aberturaOmbros: 0.72, segmentosColuna: 5 },
      cabeca: { escalaX: 0.98, escalaY: 0.78, escalaZ: 1.05, cranio: 'aracnideo', olhosQtd: '4', olhosForma: 'composto', boca: 'queliceras', chifre: 'nenhum', orelha: 'antena', crista: 'nenhuma' },
      cauda: { tipo: 'lamina', comprimento: 0.8, curva: 0.1 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'pinca', mao: 'pinca', comprimento: 0.88, grossura: 0.95 },
      bracoEsquerdo: { modo: 'pinca', mao: 'pinca', comprimento: 0.88, grossura: 0.95 },
      pernas: { locomocao: 'centopeia', pe: 'garra', dedos: 2, tamanhoGarra: 1.1 },
    },
  },
  {
    id: 'centauro_aco',
    nome: 'Centauro de Aço',
    subtitulo: 'Coluna dupla · 4 pernas com cascos + braços livres',
    familia: 'cavaleiro',
    paleta: { placa: '#DCE2EC', acento: '#2563EB', junta: '#242A36', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'centauro', largura: 0.88, profundidade: 1.05, postura: 0, aberturaOmbros: 0.82, aberturaQuadris: 1.0 },
      cabeca: { escalaX: 1, escalaY: 1, escalaZ: 1, cranio: 'padrao', olhosQtd: 'padrao', olhosForma: 'visor', boca: 'grade', chifre: 'unico', chifreTamanho: 1.15, orelha: 'pontuda', crista: 'pluma' },
      cauda: { tipo: 'felina', comprimento: 1.15, curva: -0.2 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'capa' },
      bracoDireito: { modo: 'lamina', mao: 'punho', comprimento: 1.0, grossura: 1.0 },
      bracoEsquerdo: { modo: 'escudo', mao: 'punho', comprimento: 1.0, grossura: 1.0 },
      pernas: { locomocao: 'centauro', pe: 'casco', dedos: 2, tamanhoGarra: 1 },
    },
  },
  {
    id: 'lobo_quadrupede',
    nome: 'Lobo Quadrúpede',
    subtitulo: 'Fera Zoid · coluna horizontal, 4 patas, canhão dorsal',
    familia: 'lobo',
    paleta: { placa: '#3A4B63', acento: '#F59E0B', junta: '#1D232E', emissivo: '#38F9D7' },
    personalizacao: {
      tronco: { plano: 'quadrupede', largura: 0.9, profundidade: 1.15, postura: 0, aberturaOmbros: 0.86, aberturaQuadris: 0.92 },
      cabeca: { escalaX: 0.96, escalaY: 0.94, escalaZ: 1.18, cranio: 'lobo', olhosQtd: '2', olhosForma: 'fenda', boca: 'presas', chifre: 'nenhum', orelha: 'pontuda', crista: 'juba' },
      cauda: { tipo: 'felina', comprimento: 1.25, curva: 0.25 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'canhao_dorsal' },
      bracoDireito: { modo: 'pata', mao: 'garra', comprimento: 1.0, grossura: 1.0 },
      bracoEsquerdo: { modo: 'pata', mao: 'garra', comprimento: 1.0, grossura: 1.0 },
      pernas: { locomocao: 'quadrupede', pe: 'pata_fera', dedos: 4, tamanhoGarra: 1.2 },
    },
  },
  {
    id: 'serra_bazooka',
    nome: 'Serra & Bazooka',
    subtitulo: 'Tronco estreito · braços colados, serra D + bazooka E',
    familia: 'couraceiro',
    paleta: { placa: '#E5E7EB', acento: '#F97316', junta: '#1F242C', emissivo: '#22D3EE' },
    personalizacao: {
      tronco: { plano: 'humanoide', largura: 0.62, profundidade: 0.9, postura: 0, aberturaOmbros: 0.56, anguloOmbros: -8, aberturaQuadris: 0.85 },
      cabeca: { escalaX: 1.05, escalaY: 1.05, escalaZ: 1.05, cranio: 'quadrado', olhosQtd: '1', olhosForma: 'redondo', olhosTamanho: 1.25, boca: 'grade', chifre: 'duplo', chifreTamanho: 1.1, orelha: 'nenhuma', crista: 'moicano' },
      cauda: { tipo: 'escorpiao', comprimento: 1.25, curva: 0.65 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'propulsor' },
      bracoDireito: { modo: 'serra', mao: 'padrao', comprimento: 1.05, grossura: 1.05 },
      bracoEsquerdo: { modo: 'bazooka', mao: 'padrao', comprimento: 1.05, grossura: 1.08 },
      pernas: { locomocao: 'bipede', pe: 'bota', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'dragao_alado',
    nome: 'Dragão Alado',
    subtitulo: 'Quadrúpede + asas dorsais + cauda lâmina na garupa',
    familia: 'demonio',
    paleta: { placa: '#8C1D2C', acento: '#F59E0B', junta: '#1A1C24', emissivo: '#FFE066' },
    personalizacao: {
      tronco: { plano: 'quadrupede', largura: 0.96, profundidade: 1.18, postura: 0, aberturaOmbros: 0.9, aberturaQuadris: 0.95 },
      cabeca: { escalaX: 1.02, escalaY: 0.96, escalaZ: 1.22, cranio: 'dragao', olhosQtd: '2', olhosForma: 'fenda', boca: 'presas', chifre: 'curvo', chifreTamanho: 1.35, orelha: 'nenhuma', crista: 'gola' },
      cauda: { tipo: 'lamina', comprimento: 1.45, curva: 0.2 },
      asas: { tipo: 'membrana', envergadura: 1.45 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'pata', mao: 'garra', comprimento: 1.0, grossura: 1.0 },
      bracoEsquerdo: { modo: 'pata', mao: 'garra', comprimento: 1.0, grossura: 1.0 },
      pernas: { locomocao: 'quadrupede', pe: 'garra', dedos: 3, tamanhoGarra: 1.45 },
    },
  },
  {
    id: 'falcao_foguete',
    nome: 'Falcão Foguete',
    subtitulo: 'Voo · pernas foguete, asas-jato e canhões gêmeos',
    familia: 'falcao',
    paleta: { placa: '#E8EEF5', acento: '#EF4444', junta: '#1E2532', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'humanoide', largura: 0.78, profundidade: 0.92, postura: 6, aberturaOmbros: 0.78, anguloOmbros: 6, aberturaQuadris: 0.94 },
      cabeca: { escalaX: 0.96, escalaY: 1.0, escalaZ: 1.12, cranio: 'aguia', olhosQtd: '2', olhosForma: 'visor', boca: 'bico_rapina', chifre: 'nenhum', orelha: 'antena', crista: 'moicano' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'jato', envergadura: 1.35 },
      dorso: { tipo: 'propulsor' },
      bracoDireito: { modo: 'canhao', mao: 'padrao', comprimento: 1.0, grossura: 0.95 },
      bracoEsquerdo: { modo: 'bazooka', mao: 'padrao', comprimento: 0.98, grossura: 0.95 },
      pernas: { locomocao: 'foguete', pe: 'padrao', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'kraken_abissal',
    nome: 'Kraken Abissal',
    subtitulo: 'Abissal · 8 tentáculos, 4 olhos compostos, pinças',
    familia: 'hidra',
    paleta: { placa: '#2B3A67', acento: '#14B8A6', junta: '#141A29', emissivo: '#5EEAD4' },
    personalizacao: {
      tronco: { plano: 'humanoide', largura: 0.92, profundidade: 1.05, postura: 0, aberturaOmbros: 0.88, anguloOmbros: 4, aberturaQuadris: 0.9 },
      cabeca: { escalaX: 1.12, escalaY: 1.08, escalaZ: 1.08, cranio: 'redondo', olhosQtd: '4', olhosForma: 'composto', olhosTamanho: 1.15, boca: 'queliceras', chifre: 'nenhum', orelha: 'nenhuma', crista: 'gola' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'tanque' },
      bracoDireito: { modo: 'pinca', mao: 'pinca', comprimento: 1.08, grossura: 1.04 },
      bracoEsquerdo: { modo: 'pinca', mao: 'pinca', comprimento: 1.08, grossura: 1.04 },
      pernas: { locomocao: 'tentaculos', pe: 'padrao', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'naga_serpente',
    nome: 'Naga Serpente',
    subtitulo: 'Serpentino · cauda de cobra espiral, presas, lâminas',
    familia: 'hidra',
    paleta: { placa: '#1E6B52', acento: '#F59E0B', junta: '#16201D', emissivo: '#A3E635' },
    personalizacao: {
      tronco: { plano: 'humanoide', largura: 0.68, profundidade: 0.88, postura: 4, aberturaOmbros: 0.68, anguloOmbros: -4, aberturaQuadris: 0.85 },
      cabeca: { escalaX: 0.96, escalaY: 0.92, escalaZ: 1.18, cranio: 'focinho', olhosQtd: '2', olhosForma: 'fenda', olhosTamanho: 1.15, boca: 'presas', chifre: 'duplo', chifreTamanho: 1.05, orelha: 'nenhuma', crista: 'gola' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'lamina', mao: 'padrao', comprimento: 1.04, grossura: 0.92 },
      bracoEsquerdo: { modo: 'lamina', mao: 'padrao', comprimento: 1.04, grossura: 0.92 },
      pernas: { locomocao: 'cauda_cobra', pe: 'padrao', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'espectro_orbital',
    nome: 'Espectro Orbital',
    subtitulo: 'Flutuante sem pernas · anel orbital, lâmina + canhão',
    familia: 'cavaleiro',
    paleta: { placa: '#E2E8F0', acento: '#6366F1', junta: '#1E2433', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'hover', largura: 0.84, profundidade: 0.94, postura: 4, aberturaOmbros: 0.82, anguloOmbros: 4, aberturaQuadris: 0.9 },
      cabeca: { escalaX: 1.0, escalaY: 1.04, escalaZ: 1.02, cranio: 'padrao', olhosQtd: 'padrao', olhosForma: 'visor', boca: 'nenhuma', chifre: 'curvo', chifreTamanho: 1.15, orelha: 'antena', crista: 'moicano' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'jato', envergadura: 1.18 },
      dorso: { tipo: 'propulsor' },
      bracoDireito: { modo: 'lamina', mao: 'padrao', comprimento: 1.02, grossura: 0.96 },
      bracoEsquerdo: { modo: 'canhao', mao: 'padrao', comprimento: 0.98, grossura: 0.96 },
      pernas: { locomocao: 'anel_orbital', pe: 'padrao', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'tanque_blindado',
    nome: 'Tanque Blindado',
    subtitulo: 'Tanque · esteiras pesadas, blindagem máxima, bazooka + escudo',
    familia: 'couraceiro',
    paleta: { placa: '#4A5548', acento: '#D97706', junta: '#1F2421', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'tanque', blindagem: 'pesada', largura: 1.22, profundidade: 1.24, postura: 0, aberturaOmbros: 1.08, aberturaQuadris: 1.1 },
      cabeca: { escalaX: 1.08, escalaY: 0.94, escalaZ: 1.12, cranio: 'torre', olhosQtd: '1', olhosForma: 'visor', boca: 'grade', chifre: 'nenhum', orelha: 'antena', crista: 'nenhuma' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'canhao_dorsal' },
      bracoDireito: { modo: 'bazooka', mao: 'padrao', comprimento: 1.04, grossura: 1.14 },
      bracoEsquerdo: { modo: 'escudo', mao: 'punho', comprimento: 1.0, grossura: 1.12 },
      pernas: { locomocao: 'esteira', pe: 'bota', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'corredor_urbano',
    nome: 'Corredor Urbano',
    subtitulo: 'Rodas · velocidade urbana extrema, blindagem leve e propulsor',
    familia: 'lobo',
    paleta: { placa: '#F1F5F9', acento: '#0EA5E9', junta: '#1E293B', emissivo: '#22D3EE' },
    personalizacao: {
      tronco: { plano: 'humanoide', blindagem: 'leve', largura: 0.8, profundidade: 0.92, postura: 10, aberturaOmbros: 0.8, anguloOmbros: 4, aberturaQuadris: 0.94 },
      cabeca: { escalaX: 0.96, escalaY: 0.96, escalaZ: 1.15, cranio: 'bico', olhosQtd: '2', olhosForma: 'visor', boca: 'grade', chifre: 'nenhum', orelha: 'antena', crista: 'moicano' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'propulsor' },
      bracoDireito: { modo: 'lamina', mao: 'padrao', comprimento: 0.98, grossura: 0.9 },
      bracoEsquerdo: { modo: 'canhao', mao: 'padrao', comprimento: 0.96, grossura: 0.9 },
      pernas: { locomocao: 'rodas', pe: 'padrao', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'submarino_hidrojato',
    nome: 'Tubarão Hidrojato',
    subtitulo: 'Aquático · crânio de tubarão, turbinas hidrojato, broca + canhão',
    familia: 'tubarao',
    paleta: { placa: '#0F4C5C', acento: '#F59E0B', junta: '#10212B', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'humanoide', blindagem: 'reforcada', largura: 0.96, profundidade: 1.08, postura: 6, aberturaOmbros: 0.92, aberturaQuadris: 0.96 },
      cabeca: { escalaX: 1.04, escalaY: 1.0, escalaZ: 1.12, cranio: 'tubarao', olhosQtd: '2', olhosForma: 'fenda', olhosTamanho: 1.08, boca: 'presas', chifre: 'nenhum', orelha: 'nenhuma', crista: 'nenhuma' },
      cauda: { tipo: 'nenhuma', comprimento: 1, curva: 0 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'tanque' },
      bracoDireito: { modo: 'broca', mao: 'padrao', comprimento: 1.04, grossura: 1.06 },
      bracoEsquerdo: { modo: 'canhao', mao: 'padrao', comprimento: 1.0, grossura: 1.02 },
      pernas: { locomocao: 'hidrojato', pe: 'palmateado', dedos: 3, tamanhoGarra: 1 },
    },
  },
  {
    id: 'serafim_alado',
    nome: 'Serafim Alado',
    subtitulo: 'Voador Alado · voo com asas de penas, lâmina + escudo, evasão máxima',
    familia: 'falcao',
    paleta: { placa: '#F8FAFC', acento: '#EAB308', junta: '#334155', emissivo: '#38BDF8' },
    personalizacao: {
      tronco: { plano: 'ave', blindagem: 'leve', largura: 0.8, profundidade: 0.94, postura: 6, aberturaOmbros: 0.84, aberturaQuadris: 0.9 },
      cabeca: { escalaX: 0.96, escalaY: 1.02, escalaZ: 1.08, cranio: 'aguia', olhosQtd: '2', olhosForma: 'visor', boca: 'bico_rapina', chifre: 'unico', chifreTamanho: 1.05, orelha: 'pontuda', crista: 'pluma' },
      cauda: { tipo: 'leque_penas', comprimento: 1.1, curva: 0.2 },
      asas: { tipo: 'penas', envergadura: 1.52 },
      dorso: { tipo: 'propulsor' },
      bracoDireito: { modo: 'lamina', mao: 'punho', comprimento: 1.04, grossura: 0.92 },
      bracoEsquerdo: { modo: 'escudo', mao: 'punho', comprimento: 0.96, grossura: 0.92 },
      pernas: { locomocao: 'ave_reversa', pe: 'ave_rapina', dedos: 3, tamanhoGarra: 1.15 },
    },
  },
  {
    id: 'escorpiao_blindado',
    nome: 'Escorpião Blindado',
    subtitulo: 'Multipodal · 8 patas, cauda de ferrão elevada e pinças duplas',
    familia: 'lucano',
    paleta: { placa: '#3B1D5A', acento: '#A3E635', junta: '#18181B', emissivo: '#4ADE80' },
    personalizacao: {
      tronco: { plano: 'aranha', blindagem: 'reforcada', largura: 1.08, profundidade: 1.16, postura: 0, aberturaOmbros: 0.86, aberturaQuadris: 1.12 },
      cabeca: { escalaX: 1.04, escalaY: 0.84, escalaZ: 1.08, cranio: 'aracnideo', olhosQtd: '6', olhosForma: 'composto', boca: 'queliceras', chifre: 'pincas', chifreTamanho: 1.15, orelha: 'nenhuma', crista: 'nenhuma' },
      cauda: { tipo: 'escorpiao', comprimento: 1.32, curva: 0.72 },
      asas: { tipo: 'nenhuma', envergadura: 1 },
      dorso: { tipo: 'nenhum' },
      bracoDireito: { modo: 'pinca', mao: 'pinca', comprimento: 1.14, grossura: 1.1 },
      bracoEsquerdo: { modo: 'pinca', mao: 'pinca', comprimento: 1.14, grossura: 1.1 },
      pernas: { locomocao: 'aranha', pe: 'garra', dedos: 2, tamanhoGarra: 1.2 },
    },
  },
];

/** Orçamentos e perfil completo de peso / combate derivados ao vivo. */
export interface RobotStats {
  readonly massa: number;
  readonly capacidadeCarga: number;
  readonly energiaUsada: number;
  readonly energiaMax: number;
  readonly velocidade: number;
  readonly estabilidade: number;
  readonly powerScore: number;
  readonly sobrecarga: boolean;
  readonly peso: RobotWeightProfile;
}

export function computeRobotStats(
  custom: RobotCustomization,
  triangleCount: number,
  context?: Omit<WeightComputationInput, 'custom'>,
): RobotStats {
  const plano = custom.tronco.plano;
  const loc = effectiveLegLocomotion(custom);
  const armR = effectiveArmMode(custom, 'bracoDireito');
  const armL = effectiveArmMode(custom, 'bracoEsquerdo');

  const peso = computeRobotWeightProfile({
    custom,
    chassi: context?.chassi,
    acabamento: context?.acabamento,
    proporcoes: context?.proporcoes,
    pecas: context?.pecas,
  });

  let energiaMax = 100;
  let energiaUsada = 18;

  if (loc === 'foguete') {
    energiaUsada += 24;
    energiaMax += 25;
  } else if (loc === 'sereia') {
    energiaUsada += 10;
  } else if (
    plano === 'hover' ||
    loc === 'flutuante' ||
    loc === 'anel_orbital' ||
    loc === 'espiral_energia' ||
    loc === 'pods_flutuantes'
  ) {
    energiaUsada += 20;
    energiaMax += 15;
  }

  for (const mode of [armR, armL]) {
    if (mode === 'bazooka' || mode === 'canhao') {
      energiaUsada += 18;
    } else if (mode === 'serra' || mode === 'broca' || mode === 'martelo') {
      energiaUsada += 12;
    } else if (mode === 'asa') {
      energiaUsada += 8;
    } else if (mode !== 'escudo') {
      energiaUsada += 6;
    }
  }

  if (custom.asas.tipo !== 'nenhuma' && custom.asas.tipo !== 'padrao') {
    energiaUsada += 16;
  }
  if (custom.dorso.tipo === 'canhao_dorsal') {
    energiaUsada += 18;
  } else if (custom.dorso.tipo === 'propulsor' || custom.dorso.tipo === 'tanque') {
    energiaMax += 25;
  }
  if (custom.cauda.tipo === 'escorpiao' || custom.cauda.tipo === 'clava' || custom.cauda.tipo === 'lamina') {
    energiaUsada += 6;
  }

  const massaRound = Math.round(peso.detalhamento.totalKg);
  const cargaRound = Math.round(peso.detalhamento.capacidadeCargaKg);
  const energiaUsadaRound = Math.round(energiaUsada * (peso.sobrecarga ? 1.15 : 1));
  const energiaMaxRound = Math.round(energiaMax);
  const sobrecarga = peso.sobrecarga || energiaUsadaRound > energiaMaxRound;
  const attrs = peso.atributos;
  const powerScore = Math.round(
    140 +
      attrs.agilidade * 1.1 +
      attrs.velocidade * 1.1 +
      attrs.forca * 1.35 +
      attrs.blindagem * 1.35 +
      attrs.evasao * 0.9 +
      attrs.estabilidade * 1.1 +
      Math.min(120, triangleCount / 320),
  );

  return {
    massa: massaRound,
    capacidadeCarga: cargaRound,
    energiaUsada: energiaUsadaRound,
    energiaMax: energiaMaxRound,
    velocidade: attrs.velocidade,
    estabilidade: attrs.estabilidade,
    powerScore,
    sobrecarga,
    peso,
  };
}
