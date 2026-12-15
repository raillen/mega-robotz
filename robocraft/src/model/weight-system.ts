// Arquitetura headless do Sistema de Peso, Classes Locomotoras (7 estilos Medabots) e Atributos de Desempenho.
// 100% puro e determinístico (sem DOM, sem Three.js, sem Math.random).
// Traduz massa real das peças, proporções, armas, módulos e acabamento em agilidade, força, blindagem (Tank),
// evasão, estabilidade, afinidade de terreno, vulnerabilidades e multiplicadores físicos para animação e combate.

import type { Appearance, Finish } from './appearance.ts';
import { findModel, type Locomotion as CatalogLocomotion, type PartModel } from './catalog.ts';
import type { ChassisId, PartRecipe, SlotId } from './contract.ts';
import {
  effectiveArmMode,
  effectiveLegLocomotion,
  type ArmMode,
  type ArmorTier,
  type BackPodType,
  type FootType,
  type LegLocomotion,
  type RobotCustomization,
  type SkullShape,
  type TailType,
  type WingType,
} from './customization.ts';

/** Os 7 arquétipos clássicos de perna/locomoção (tabela de referência Medabots). */
export const LOCOMOTION_ARCHETYPES = [
  'bipede',
  'multipodal',
  'rodas',
  'tanque',
  'flutuante',
  'voador',
  'aquatico',
] as const;
export type LocomotionArchetype = (typeof LOCOMOTION_ARCHETYPES)[number];

export type VulnerabilityId = 'antiaereo' | 'antimar' | 'terreno_acidentado';

export interface LocomotionArchetypeSpec {
  readonly id: LocomotionArchetype;
  readonly nome: string;
  readonly nomeEn: string;
  readonly estiloMovimento: string;
  readonly terrenoFavoravel: string;
  readonly vantagem: string;
  readonly vulnerabilidades: readonly VulnerabilityId[];
  /** Capacidade base de carga útil em kg (antes do modificador das pernas/escala). */
  readonly baseCarryKg: number;
  /** Massa estrutural base do trem locomotor em kg. */
  readonly baseLegMassKg: number;
  /** Perfis base (0..100) do arquétipo antes do efeito do peso total. */
  readonly baseAgilidade: number;
  readonly baseVelocidade: number;
  readonly baseForca: number;
  readonly baseBlindagem: number;
  readonly baseEvasao: number;
  readonly baseEstabilidade: number;
}

export const VULNERABILITY_LABELS: Readonly<Record<VulnerabilityId, string>> = {
  antiaereo: 'Antiaéreo',
  antimar: 'Antimar',
  terreno_acidentado: 'Terreno acidentado',
};

export const LOCOMOTION_ARCHETYPE_SPECS: Readonly<Record<LocomotionArchetype, LocomotionArchetypeSpec>> = {
  bipede: {
    id: 'bipede',
    nome: 'Bípede',
    nomeEn: 'Two-Legged',
    estiloMovimento: 'Anda e corre sobre duas pernas',
    terrenoFavoravel: 'Campos gramados e terreno misto',
    vantagem: 'Equilibrado; versátil em quase qualquer missão',
    vulnerabilidades: [],
    baseCarryKg: 96,
    baseLegMassKg: 14,
    baseAgilidade: 72,
    baseVelocidade: 70,
    baseForca: 62,
    baseBlindagem: 56,
    baseEvasao: 68,
    baseEstabilidade: 66,
  },
  multipodal: {
    id: 'multipodal',
    nome: 'Multipodal',
    nomeEn: 'Multi-Leg',
    estiloMovimento: 'Caminha sobre quatro ou mais pernas',
    terrenoFavoravel: 'Terrenos acidentados e rochosos',
    vantagem: 'Alta estabilidade e resistência a recuo',
    vulnerabilidades: [],
    baseCarryKg: 138,
    baseLegMassKg: 24,
    baseAgilidade: 62,
    baseVelocidade: 66,
    baseForca: 76,
    baseBlindagem: 70,
    baseEvasao: 52,
    baseEstabilidade: 90,
  },
  rodas: {
    id: 'rodas',
    nome: 'Rodas',
    nomeEn: 'Wheeled',
    estiloMovimento: 'Desliza rapidamente sobre rodas',
    terrenoFavoravel: 'Áreas urbanas e pisos planos',
    vantagem: 'Muito veloz em superfícies regulares',
    vulnerabilidades: ['terreno_acidentado'],
    baseCarryKg: 106,
    baseLegMassKg: 16,
    baseAgilidade: 82,
    baseVelocidade: 92,
    baseForca: 60,
    baseBlindagem: 52,
    baseEvasao: 74,
    baseEstabilidade: 62,
  },
  tanque: {
    id: 'tanque',
    nome: 'Tanque',
    nomeEn: 'Tank',
    estiloMovimento: 'Movimenta-se com esteiras blindadas',
    terrenoFavoravel: 'Ignora penalidades na maioria dos terrenos',
    vantagem: 'Blindagem pesada e maior capacidade de carga',
    vulnerabilidades: [],
    baseCarryKg: 228,
    baseLegMassKg: 34,
    baseAgilidade: 34,
    baseVelocidade: 42,
    baseForca: 88,
    baseBlindagem: 92,
    baseEvasao: 26,
    baseEstabilidade: 96,
  },
  flutuante: {
    id: 'flutuante',
    nome: 'Flutuante',
    nomeEn: 'Hover',
    estiloMovimento: 'Levita logo acima do solo',
    terrenoFavoravel: 'Múltiplos terrenos, incluindo água rasa e areia',
    vantagem: 'Boa mobilidade sem atrito em vários pisos',
    vulnerabilidades: [],
    baseCarryKg: 102,
    baseLegMassKg: 13,
    baseAgilidade: 80,
    baseVelocidade: 82,
    baseForca: 54,
    baseBlindagem: 50,
    baseEvasao: 78,
    baseEstabilidade: 68,
  },
  voador: {
    id: 'voador',
    nome: 'Voador',
    nomeEn: 'Flying',
    estiloMovimento: 'Voa pelos céus',
    terrenoFavoravel: 'Espaço aéreo e qualquer relevo',
    vantagem: 'Altíssima velocidade e evasão aérea',
    vulnerabilidades: ['antiaereo'],
    baseCarryKg: 94,
    baseLegMassKg: 12,
    baseAgilidade: 94,
    baseVelocidade: 96,
    baseForca: 50,
    baseBlindagem: 40,
    baseEvasao: 94,
    baseEstabilidade: 60,
  },
  aquatico: {
    id: 'aquatico',
    nome: 'Aquático',
    nomeEn: 'Aquatic',
    estiloMovimento: 'Nada sob a água',
    terrenoFavoravel: 'Cenários aquáticos e submersos',
    vantagem: 'Máximo desempenho na água',
    vulnerabilidades: ['antimar'],
    baseCarryKg: 122,
    baseLegMassKg: 20,
    baseAgilidade: 70,
    baseVelocidade: 78,
    baseForca: 72,
    baseBlindagem: 68,
    baseEvasao: 64,
    baseEstabilidade: 84,
  },
};

/** 5 classes de peso baseadas na razão de carga (massa total / capacidade útil das pernas). */
export const WEIGHT_CLASSES = ['leve', 'medio', 'pesado', 'superpesado', 'sobrecarregado'] as const;
export type WeightClass = (typeof WEIGHT_CLASSES)[number];

export interface WeightClassSpec {
  readonly id: WeightClass;
  readonly nome: string;
  readonly papel: string;
  readonly resumo: string;
  /** Limite superior exclusivo da razão de carga (totalKg / capacidadeCargaKg). */
  readonly maxLoadRatio: number;
}

export const WEIGHT_CLASS_SPECS: Readonly<Record<WeightClass, WeightClassSpec>> = {
  leve: {
    id: 'leve',
    nome: 'Leve',
    papel: 'Batedor / Veloz',
    resumo: 'Máxima agilidade e evasão; absorção de impacto reduzida.',
    maxLoadRatio: 0.62,
  },
  medio: {
    id: 'medio',
    nome: 'Médio',
    papel: 'Equilibrado',
    resumo: 'Faixa ideal de desempenho sem penalidades de mobilidade.',
    maxLoadRatio: 0.82,
  },
  pesado: {
    id: 'pesado',
    nome: 'Pesado',
    papel: 'Assalto / Tank',
    resumo: 'Força de impacto e blindagem elevadas ao custo de agilidade.',
    maxLoadRatio: 0.98,
  },
  superpesado: {
    id: 'superpesado',
    nome: 'Superpesado',
    papel: 'No limite',
    resumo: 'No limite da carga útil: forte impacto e presença, mas evasão e cadência reduzidas.',
    maxLoadRatio: 1.12,
  },
  sobrecarregado: {
    id: 'sobrecarregado',
    nome: 'Sobrecarregado',
    papel: 'Excesso de carga',
    resumo: 'Acima da capacidade das pernas: severa queda em agilidade, evasão e salto.',
    maxLoadRatio: Infinity,
  },
};

export interface WeightBreakdown {
  readonly troncoKg: number;
  readonly cabecaKg: number;
  readonly bracoDireitoKg: number;
  readonly bracoEsquerdoKg: number;
  readonly pernasKg: number;
  readonly modulosKg: number;
  readonly subtotalKg: number;
  readonly fatorMaterial: number;
  readonly totalKg: number;
  readonly capacidadeCargaKg: number;
  /** Razão totalKg / capacidadeCargaKg (1.00 = 100% da capacidade). */
  readonly razaoCarga: number;
  /** Margem livre em kg (negativa quando sobrecarregado). */
  readonly margemKg: number;
}

export interface CombatAttributes {
  /** 0..100 — resposta, aceleração, giro e cadência. */
  readonly agilidade: number;
  /** 0..100 — velocidade máxima em terreno favorável. */
  readonly velocidade: number;
  /** 0..100 — potência física, impacto corpo a corpo e controle de recuo. */
  readonly forca: number;
  /** 0..100 — resistência estrutural / "o quão tank ele é". */
  readonly blindagem: number;
  /** 0..100 — esquiva e dificuldade de acerto. */
  readonly evasao: number;
  /** 0..100 — resistência a empurrão, queda e recuo pesado. */
  readonly estabilidade: number;
}

export interface PhysicsModifiers {
  /** Multiplicador de cadência para animações 3D (0.76..1.16). */
  readonly animSpeedMultiplier: number;
  /** Resistência a knockback (0.20..0.98). */
  readonly knockbackResistance: number;
  /** Multiplicador de dano/impulso em golpes físicos (0.75..1.55). */
  readonly meleeImpactMultiplier: number;
  /** Redução efetiva de dano por blindagem (0.05..0.55). */
  readonly damageReduction: number;
  /** Custo relativo de energia ao correr/esquivar (0.78..1.65). */
  readonly dashEnergyMultiplier: number;
  /** Multiplicador de altura de salto/impulso (0.55..1.25). */
  readonly jumpHeightMultiplier: number;
}

export interface RobotWeightProfile {
  readonly classeLocomocao: LocomotionArchetype;
  readonly locomocaoSpec: LocomotionArchetypeSpec;
  readonly classePeso: WeightClass;
  readonly classePesoSpec: WeightClassSpec;
  readonly detalhamento: WeightBreakdown;
  readonly atributos: CombatAttributes;
  readonly fisica: PhysicsModifiers;
  readonly sobrecarga: boolean;
}

export interface WeightComputationInput {
  readonly custom: RobotCustomization;
  readonly chassi?: ChassisId | undefined;
  readonly acabamento?: Finish | undefined;
  readonly proporcoes?: Appearance['proporcoes'] | undefined;
  readonly pecas?: Readonly<Partial<Record<SlotId, PartRecipe>>> | undefined;
}

const FINISH_MASS_FACTOR: Readonly<Record<Finish, number>> = {
  metalico: 1.14,
  acetinado: 1.0,
  fosco: 0.94,
};

const FINISH_ARMOR_BONUS: Readonly<Record<Finish, number>> = {
  metalico: 12,
  acetinado: 2,
  fosco: -3,
};

const ARMOR_TIER_MASS_MULT: Readonly<Record<ArmorTier, number>> = {
  leve: 0.84,
  padrao: 1.0,
  reforcada: 1.18,
  pesada: 1.38,
};

const ARMOR_TIER_STATS: Readonly<
  Record<
    ArmorTier,
    { readonly blindagem: number; readonly forca: number; readonly estabilidade: number; readonly agilidade: number; readonly evasao: number }
  >
> = {
  leve: { blindagem: -11, forca: -4, estabilidade: -4, agilidade: 8, evasao: 9 },
  padrao: { blindagem: 0, forca: 0, estabilidade: 0, agilidade: 0, evasao: 0 },
  reforcada: { blindagem: 14, forca: 6, estabilidade: 6, agilidade: -6, evasao: -7 },
  pesada: { blindagem: 26, forca: 12, estabilidade: 12, agilidade: -14, evasao: -16 },
};

const ARM_MODE_KG: Readonly<Record<ArmMode, number>> = {
  padrao: 7.5,
  membro: 6.5,
  asa: 5.5,
  pata: 8.5,
  pedipalpo: 7.0,
  pinca: 10.5,
  lamina: 9.5,
  serra: 12.5,
  broca: 13.5,
  martelo: 15.5,
  escudo: 14.5,
  canhao: 14.0,
  bazooka: 16.0,
};

const SKULL_KG: Readonly<Record<SkullShape, number>> = {
  padrao: 6.5,
  redondo: 6.0,
  quadrado: 8.0,
  focinho: 7.2,
  bico: 5.4,
  aracnideo: 6.8,
  torre: 9.2,
  lobo: 7.2,
  tubarao: 8.6,
  aguia: 6.2,
  dragao: 9.4,
};

const TAIL_KG: Readonly<Record<TailType, number>> = {
  padrao: 2.0,
  nenhuma: 0,
  leque_penas: 2.2,
  felina: 3.4,
  preensil: 3.8,
  reptil: 5.2,
  mecanica: 5.8,
  lamina: 7.4,
  escorpiao: 9.2,
  clava: 10.4,
};

const WING_KG: Readonly<Record<WingType, number>> = {
  padrao: 0,
  nenhuma: 0,
  inseto: 3.4,
  penas: 5.0,
  membrana: 6.2,
  elitro: 8.6,
  jato: 10.8,
};

const BACK_POD_KG: Readonly<Record<BackPodType, number>> = {
  padrao: 0,
  nenhum: 0,
  capa: 2.2,
  radar: 4.8,
  mochila: 6.4,
  propulsor: 8.2,
  tanque: 10.5,
  canhao_dorsal: 14.2,
};

const FOOT_KG: Readonly<Record<FootType, number>> = {
  padrao: 3.0,
  galinha: 2.2,
  ave_rapina: 2.6,
  palmateado: 2.5,
  macaco: 2.8,
  garra: 3.4,
  pata_fera: 3.8,
  casco: 4.2,
  bota: 4.6,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function partModelFor(pecas: WeightComputationInput['pecas'], slot: SlotId): PartModel | undefined {
  const recipe = pecas?.[slot];
  return recipe ? findModel(recipe.modelo) : undefined;
}

/**
 * Classifica o robô em um dos 7 estilos locomotores clássicos (Medabots):
 * Bípede, Multipodal, Rodas, Tanque, Flutuante, Voador ou Aquático.
 */
export function classifyLocomotionArchetype(
  custom: RobotCustomization,
  catalogLegLocomotion?: CatalogLocomotion,
): LocomotionArchetype {
  const plano = custom.tronco.plano;
  const loc: LegLocomotion = effectiveLegLocomotion(custom);

  // 1. Tanque / Esteiras
  if (plano === 'tanque' || loc === 'esteira' || (custom.pernas.locomocao === 'padrao' && catalogLegLocomotion === 'esteira')) {
    return 'tanque';
  }
  // 2. Rodas / Monoroda
  if (loc === 'rodas' || loc === 'monoroda' || (custom.pernas.locomocao === 'padrao' && catalogLegLocomotion === 'rodas')) {
    return 'rodas';
  }
  // 3. Aquático (tentáculos abissais, sereia ou hidrojato submarino)
  if (loc === 'tentaculos' || loc === 'sereia' || loc === 'hidrojato') {
    return 'aquatico';
  }
  // 4. Voador (pernas foguete ou asas de voo combinadas com propulsão/hover/ave)
  const hasRealWings = custom.asas.tipo !== 'nenhuma' && custom.asas.tipo !== 'padrao';
  const hasThruster = custom.dorso.tipo === 'propulsor';
  if (loc === 'foguete' || (hasRealWings && (custom.asas.tipo === 'jato' || hasThruster || plano === 'hover' || plano === 'ave'))) {
    return 'voador';
  }
  // 5. Flutuante (hover sem asas de voo)
  if (
    plano === 'hover' ||
    loc === 'flutuante' ||
    loc === 'anel_orbital' ||
    loc === 'espiral_energia' ||
    loc === 'pods_flutuantes' ||
    (custom.pernas.locomocao === 'padrao' && catalogLegLocomotion === 'flutuante')
  ) {
    return 'flutuante';
  }
  // 6. Multipodal (4+ patas ou corpo serpentino todo-terreno)
  if (
    plano === 'quadrupede' ||
    plano === 'aranha' ||
    plano === 'centopeia' ||
    plano === 'centauro' ||
    loc === 'quadrupede' ||
    loc === 'aranha' ||
    loc === 'centopeia' ||
    loc === 'centauro' ||
    loc === 'cauda_cobra' ||
    (custom.pernas.locomocao === 'padrao' && catalogLegLocomotion === 'multipernas')
  ) {
    return 'multipodal';
  }
  // 7. Bípede (humanoide, ave, mola)
  return 'bipede';
}

/** Determina a classe de peso a partir da razão de carga (massa total / capacidade útil). */
export function classifyWeightClass(loadRatio: number): WeightClass {
  if (loadRatio <= WEIGHT_CLASS_SPECS.leve.maxLoadRatio) return 'leve';
  if (loadRatio <= WEIGHT_CLASS_SPECS.medio.maxLoadRatio) return 'medio';
  if (loadRatio <= WEIGHT_CLASS_SPECS.pesado.maxLoadRatio) return 'pesado';
  if (loadRatio <= WEIGHT_CLASS_SPECS.superpesado.maxLoadRatio) return 'superpesado';
  return 'sobrecarregado';
}

/**
 * Calcula o perfil físico completo de peso, classe locomotora, atributos de combate/mobilidade
 * e multiplicadores físicos para animação 3D e regras futuras de batalha.
 */
export function computeRobotWeightProfile(input: WeightComputationInput): RobotWeightProfile {
  const { custom } = input;
  const chassi: ChassisId = input.chassi ?? 'larga';
  const acabamento: Finish = input.acabamento ?? 'acetinado';
  const prop = input.proporcoes ?? { altura: 1, tronco: 1, cabeca: 1, bracos: 1, pernas: 1 };

  const headModel = partModelFor(input.pecas, 'cabeca');
  const torsoModel = partModelFor(input.pecas, 'tronco');
  const armRModel = partModelFor(input.pecas, 'bracoDireito');
  const armLModel = partModelFor(input.pecas, 'bracoEsquerdo');
  const legRModel = partModelFor(input.pecas, 'pernaDireita');
  const legLModel = partModelFor(input.pecas, 'pernaEsquerda');

  const classeLocomocao = classifyLocomotionArchetype(custom, legRModel?.locomocao);
  const locSpec = LOCOMOTION_ARCHETYPE_SPECS[classeLocomocao];
  const loc = effectiveLegLocomotion(custom);
  const armR = effectiveArmMode(custom, 'bracoDireito');
  const armL = effectiveArmMode(custom, 'bracoEsquerdo');

  // 1. Massa por componente (kg físicos realistas para robôs de ~1.5–2.2 m)
  const armorTier = custom.tronco.blindagem;
  const armorMassMult = ARMOR_TIER_MASS_MULT[armorTier];
  const armorStats = ARMOR_TIER_STATS[armorTier];
  const chassisFactor = chassi === 'larga' ? 1.12 : 0.92;
  const heightVol = 0.68 + 0.32 * prop.altura;
  const torsoPartWeight = torsoModel?.peso ?? 3;
  const spineExtra =
    custom.tronco.plano === 'centopeia' || loc === 'centopeia'
      ? Math.max(0, custom.tronco.segmentosColuna - 3) * 5.2
      : custom.tronco.plano === 'centauro' || loc === 'centauro'
        ? 11.5
        : 0;
  const troncoKg =
    ((22 + torsoPartWeight * 3.8) *
      chassisFactor *
      (0.45 + 0.55 * custom.tronco.largura * custom.tronco.profundidade) *
      prop.tronco *
      heightVol +
      spineExtra) *
    armorMassMult;

  const headPartWeight = headModel?.peso ?? 2;
  const headScaleVol = Math.cbrt(custom.cabeca.escalaX * custom.cabeca.escalaY * custom.cabeca.escalaZ);
  const headExtrasKg =
    (custom.cabeca.chifre !== 'nenhum' && custom.cabeca.chifre !== 'padrao' ? 1.8 * custom.cabeca.chifreTamanho : 0) +
    (custom.cabeca.crista !== 'nenhuma' && custom.cabeca.crista !== 'padrao' ? 1.1 : 0);
  const cabecaKg =
    (SKULL_KG[custom.cabeca.cranio] + headPartWeight * 1.4 + headExtrasKg) *
    headScaleVol *
    prop.cabeca *
    (0.5 + 0.5 * armorMassMult);

  const computeArmKg = (mode: ArmMode, armCfg: RobotCustomization['bracoDireito'], model?: PartModel): number => {
    const partBonus = (model?.peso ?? 3) * 1.6;
    const geomScale = (0.55 + 0.45 * armCfg.comprimento) * (0.45 + 0.55 * armCfg.grossura * armCfg.grossura);
    return (ARM_MODE_KG[mode] + partBonus) * geomScale * prop.bracos * (0.65 + 0.35 * armorMassMult);
  };
  const bracoDireitoKg = computeArmKg(armR, custom.bracoDireito, armRModel);
  const bracoEsquerdoKg = computeArmKg(armL, custom.bracoEsquerdo, armLModel);

  const avgLegPartWeight = ((legRModel?.peso ?? 3) + (legLModel?.peso ?? 3)) * 0.5;
  const footMass = FOOT_KG[custom.pernas.pe] * 2;
  const multiLegBonus =
    loc === 'aranha' ? 8 : loc === 'centopeia' ? custom.tronco.segmentosColuna * 2.2 : loc === 'centauro' ? 7 : 0;
  const pernasKg =
    (locSpec.baseLegMassKg + avgLegPartWeight * 2.6 + footMass * 0.65 + multiLegBonus) *
    prop.pernas *
    (0.6 + 0.4 * armorMassMult);

  const tailKg = TAIL_KG[custom.cauda.tipo] * (0.65 + 0.35 * custom.cauda.comprimento);
  const wingsKg = WING_KG[custom.asas.tipo] * (0.6 + 0.4 * custom.asas.envergadura);
  const backPodKg = BACK_POD_KG[custom.dorso.tipo];
  const modulosKg = tailKg + wingsKg + backPodKg;

  const subtotalKg = troncoKg + cabecaKg + bracoDireitoKg + bracoEsquerdoKg + pernasKg + modulosKg;
  const fatorMaterial = FINISH_MASS_FACTOR[acabamento];
  const totalKg = round1(subtotalKg * fatorMaterial);

  // 2. Capacidade de carga útil das pernas / propulsão
  let capacidadeCargaKg = locSpec.baseCarryKg;
  capacidadeCargaKg += (avgLegPartWeight - 2.5) * 7.5;
  capacidadeCargaKg *= 0.8 + 0.2 * prop.pernas;
  if (chassi === 'larga') capacidadeCargaKg += 8;
  if (loc === 'centopeia') capacidadeCargaKg += (custom.tronco.segmentosColuna - 3) * 9;
  if (loc === 'pods_flutuantes') capacidadeCargaKg += 10;
  if (loc === 'hidrojato') capacidadeCargaKg += 12;
  if (custom.dorso.tipo === 'propulsor') capacidadeCargaKg += 12;
  if (custom.asas.tipo === 'jato') capacidadeCargaKg += 10;
  capacidadeCargaKg = Math.round(capacidadeCargaKg);

  const razaoCarga = Math.round((totalKg / Math.max(1, capacidadeCargaKg)) * 100) / 100;
  const margemKg = round1(capacidadeCargaKg - totalKg);
  const classePeso = classifyWeightClass(razaoCarga);
  const classePesoSpec = WEIGHT_CLASS_SPECS[classePeso];
  const sobrecarga = classePeso === 'sobrecarregado';

  // 3. Curvas de desempenho (trade-off real entre leve/ágil vs pesado/tank)
  const loadDelta = razaoCarga - 0.72;
  const overloadExcess = Math.max(0, razaoCarga - 1.0);

  let meleeBonus = 0;
  let shieldArmorBonus = 0;
  let wingMobilityBonus = 0;
  for (const mode of [armR, armL]) {
    if (mode === 'martelo' || mode === 'broca') meleeBonus += 12;
    else if (mode === 'serra' || mode === 'lamina' || mode === 'pinca') meleeBonus += 8;
    else if (mode === 'escudo') {
      shieldArmorBonus += 14;
      meleeBonus += 4;
    } else if (mode === 'bazooka' || mode === 'canhao') {
      meleeBonus += 5;
    } else if (mode === 'asa') {
      wingMobilityBonus += 7;
    }
  }
  if (custom.cauda.tipo === 'clava' || custom.cauda.tipo === 'escorpiao' || custom.cauda.tipo === 'lamina') {
    meleeBonus += 7;
  }
  if (custom.asas.tipo !== 'nenhuma' && custom.asas.tipo !== 'padrao') {
    wingMobilityBonus += custom.asas.tipo === 'jato' ? 10 : 6;
  }
  if (custom.dorso.tipo === 'propulsor') wingMobilityBonus += 7;
  if (custom.dorso.tipo === 'capa') shieldArmorBonus += 3;
  if (custom.dorso.tipo === 'tanque') shieldArmorBonus += 6;

  const avgArmMass = (bracoDireitoKg + bracoEsquerdoKg) * 0.5;
  const structuralMassBonus = clamp((totalKg - 75) * 0.24, -12, 26);

  const agilidade = clamp(
    Math.round(locSpec.baseAgilidade + armorStats.agilidade + wingMobilityBonus - loadDelta * 46 - overloadExcess * 68),
    12,
    100,
  );

  const velocidade = clamp(
    Math.round(
      locSpec.baseVelocidade +
        armorStats.agilidade * 0.55 +
        (loc === 'ave_reversa' ? 14 : loc === 'monoroda' ? 6 : loc === 'hidrojato' ? 8 : 0) +
        wingMobilityBonus * 0.85 -
        Math.max(0, loadDelta) * 38 -
        overloadExcess * 58,
    ),
    15,
    100,
  );

  const evasao = clamp(
    Math.round(
      locSpec.baseEvasao +
        armorStats.evasao +
        wingMobilityBonus * 0.7 -
        loadDelta * 54 -
        overloadExcess * 70 -
        (chassi === 'larga' ? 5 : -4),
    ),
    10,
    100,
  );

  const forca = clamp(
    Math.round(
      locSpec.baseForca +
        armorStats.forca +
        meleeBonus +
        structuralMassBonus * 0.72 +
        (avgArmMass - 11) * 0.9 +
        (chassi === 'larga' ? 6 : -3) -
        overloadExcess * 18,
    ),
    20,
    100,
  );

  const torsoArmorBonus = (custom.tronco.largura * custom.tronco.profundidade - 1) * 18 + (torsoPartWeight - 3) * 4;
  const blindagem = clamp(
    Math.round(
      locSpec.baseBlindagem +
        armorStats.blindagem +
        structuralMassBonus +
        torsoArmorBonus +
        shieldArmorBonus +
        FINISH_ARMOR_BONUS[acabamento] +
        (chassi === 'larga' ? 8 : -5),
    ),
    18,
    100,
  );

  const estabilidade = clamp(
    Math.round(
      locSpec.baseEstabilidade +
        armorStats.estabilidade +
        (custom.tronco.aberturaQuadris - 1) * 16 +
        shieldArmorBonus * 0.45 +
        clamp(loadDelta * 14, -8, 10) -
        overloadExcess * 42,
    ),
    15,
    100,
  );

  // 4. Multiplicadores físicos para engine de jogo + velocidade do rig 3D
  const animSpeedMultiplier = Math.round(clamp(1.12 - loadDelta * 0.34 - overloadExcess * 0.45, 0.76, 1.16) * 100) / 100;
  const knockbackResistance = Math.round(clamp(0.22 + (blindagem * 0.0042) + (estabilidade * 0.0038), 0.2, 0.98) * 100) / 100;
  const meleeImpactMultiplier = Math.round(clamp(0.75 + (forca / 100) * 0.72 + Math.max(0, loadDelta) * 0.14, 0.75, 1.55) * 100) / 100;
  const damageReduction = Math.round(clamp(0.05 + (blindagem / 100) * 0.48, 0.05, 0.55) * 100) / 100;
  const dashEnergyMultiplier = Math.round(clamp(0.84 + Math.max(-0.1, loadDelta) * 0.65 + overloadExcess * 1.15, 0.78, 1.65) * 100) / 100;
  const jumpHeightMultiplier = Math.round(clamp(1.12 - loadDelta * 0.48 - overloadExcess * 0.75, 0.55, 1.25) * 100) / 100;

  return {
    classeLocomocao,
    locomocaoSpec: locSpec,
    classePeso,
    classePesoSpec,
    detalhamento: {
      troncoKg: round1(troncoKg),
      cabecaKg: round1(cabecaKg),
      bracoDireitoKg: round1(bracoDireitoKg),
      bracoEsquerdoKg: round1(bracoEsquerdoKg),
      pernasKg: round1(pernasKg),
      modulosKg: round1(modulosKg),
      subtotalKg: round1(subtotalKg),
      fatorMaterial,
      totalKg,
      capacidadeCargaKg,
      razaoCarga,
      margemKg,
    },
    atributos: {
      agilidade,
      velocidade,
      forca,
      blindagem,
      evasao,
      estabilidade,
    },
    fisica: {
      animSpeedMultiplier,
      knockbackResistance,
      meleeImpactMultiplier,
      damageReduction,
      dashEnergyMultiplier,
      jumpHeightMultiplier,
    },
    sobrecarga,
  };
}
