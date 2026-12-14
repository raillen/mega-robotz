// Classificação contextual de capacidades anatômicas e arsenal de um robô montado.
// Decide 100% deterministicamente:
// - Qual perfil locomotor o robô usa (humanoide, ave/galinha, macaco, quadrúpede, aranha, centopeia, centauro,
//   tanque/esteira, rodas, foguete, flutuante, tentáculos, cobra/sereia ou molas)
// - Quais armas de fogo (ou canhão dorsal) realmente existem — robôs sem arma de fogo NÃO recebem "Disparo"
// - Qual estilo exato de combate corpo-a-corpo cada braço executa (serra, lâmina, martelo, broca, pinça,
//   escudo, pata feral, asa-braço, pedipalpo, garra ou punho)
// - Quais ataques/ações especiais extras são desbloqueados pelos acessórios reais do robô:
//   * Cauda de escorpião -> "Ataque de Ferrão" (golpe por cima da cabeça com veneno)
//   * Cauda lâmina / clava / chicote -> "Corte de Cauda" / "Golpe de Clava" / "Chicote de Cauda"
//   * Asas, foguetes, propulsor ou flutuante -> "Voo / Pairar"
//   * Bico, presas/quelíceras ou chifres -> "Bicada" / "Mordida Feral" / "Investida de Chifre"
//   * Escudo ou chassi tanque -> "Guarda Blindada"

import type { Robot } from '../generators/robot.ts';
import { findModel, type PartModel } from '../model/catalog.ts';
import {
  effectiveArmMode,
  effectiveFootType,
  effectiveLegLocomotion,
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
  type SkullShape,
  type TailType,
  type WingType,
} from '../model/customization.ts';
import { MOTIFS } from '../model/motifs.ts';

export type AnimationId =
  | 'parado'
  | 'caminhar'
  | 'correr'
  | 'pular'
  | 'combate'
  | 'disparar'
  | 'ataque_cauda'
  | 'voo'
  | 'investida'
  | 'defesa';

export interface AnimationOption {
  readonly id: AnimationId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly badge?: string;
}

export type LocomotionProfile =
  | 'humanoide'
  | 'ave'
  | 'macaco'
  | 'quadrupede'
  | 'aranha'
  | 'centopeia'
  | 'centauro'
  | 'tanque'
  | 'rodas'
  | 'foguete'
  | 'voo_alado'
  | 'flutuante'
  | 'aquatico'
  | 'tentaculos'
  | 'cobra'
  | 'mola'
  | 'palafita';

export type RangedWeaponKind = 'none' | 'bazooka' | 'canhao' | 'rajada' | 'tiro' | 'explosivo' | 'optico' | 'cone' | 'suporte';

export type MeleeWeaponKind =
  | 'punho'
  | 'garra'
  | 'serra'
  | 'lamina'
  | 'martelo'
  | 'broca'
  | 'pinca'
  | 'escudo'
  | 'pata'
  | 'asa'
  | 'pedipalpo';

export type TailAttackKind = 'none' | 'escorpiao' | 'lamina' | 'clava' | 'chicote';
export type HeadAttackKind = 'none' | 'bicada' | 'mordida' | 'investida_chifre' | 'trombada' | 'feixe_visor';
export type FlightMode = 'none' | 'asas' | 'foguete' | 'flutuante';

export interface RigWeightPhysics {
  readonly animSpeedMultiplier: number;
  readonly jumpHeightMultiplier: number;
  readonly meleeImpactMultiplier: number;
  readonly loadRatio: number;
  readonly sobrecarga: boolean;
}

export interface RigContext {
  readonly bodyPlan: BodyPlan;
  readonly locomotion: LegLocomotion;
  readonly footType: FootType;
  readonly leftArmMode: ArmMode;
  readonly rightArmMode: ArmMode;
  readonly locomotionProfile: LocomotionProfile;
  readonly rangedLeft: RangedWeaponKind;
  readonly rangedRight: RangedWeaponKind;
  readonly headWeaponKind?: RangedWeaponKind | undefined;
  readonly backWeaponKind?: RangedWeaponKind | undefined;
  readonly hasDorsalCannon: boolean;
  readonly hasAnyFirearm: boolean;
  readonly meleeLeft: MeleeWeaponKind;
  readonly meleeRight: MeleeWeaponKind;
  readonly tailAttackKind: TailAttackKind;
  readonly hasTail: boolean;
  readonly canFly: boolean;
  readonly flightMode: FlightMode;
  readonly headAttackKind: HeadAttackKind;
  readonly hasShield: boolean;
  readonly profileLabel: string;
  /** Elementos reais equipados na cabeça, mãos, dorso, asas, cauda e blindagem para condicionar 100% das poses. */
  readonly headSkull?: SkullShape | undefined;
  readonly headMouth?: MouthType | undefined;
  readonly headHorn?: HornType | undefined;
  readonly headEar?: EarType | undefined;
  readonly headCrest?: CrestType | undefined;
  readonly headEyeShape?: EyeShape | undefined;
  readonly headEyeCount?: EyeCountOption | undefined;
  readonly leftHandType?: HandType | undefined;
  readonly rightHandType?: HandType | undefined;
  readonly wingType?: WingType | undefined;
  readonly backPodType?: BackPodType | undefined;
  readonly tailType?: TailType | undefined;
  readonly armorTier?: ArmorTier | undefined;
  /** Física derivada do peso do robô (cadência, salto, impacto e sobrecarga). Ausente = multiplicadores neutros (1.0). */
  readonly weightPhysics?: RigWeightPhysics | undefined;
}

function classifyRangedArm(mode: ArmMode, classicModel: PartModel | undefined): RangedWeaponKind {
  if (mode === 'bazooka') return 'bazooka';
  if (mode === 'canhao') return 'canhao';
  // Se o braço foi substituído por qualquer modo não-padrão (serra, lâmina, pata, asa, membro puro, etc.),
  // a arma clássica do catálogo foi substituída e NÃO existe arma de fogo nesse braço!
  if (mode !== 'padrao') return 'none';
  if (!classicModel) return 'none';
  switch (classicModel.categoria) {
    case 'tiro':
      return 'tiro';
    case 'cone':
      return 'cone';
    case 'suporte':
      return 'suporte';
    case 'rajada':
      return 'rajada';
    case 'canhao':
      return 'canhao';
    case 'explosivo':
      return 'explosivo';
    case 'optico':
      return 'optico';
    default:
      return 'none';
  }
}

function classifyMeleeArm(
  mode: ArmMode,
  handCustom: string,
  classicModel: PartModel | undefined,
): MeleeWeaponKind {
  switch (mode) {
    case 'serra':
      return 'serra';
    case 'lamina':
      return 'lamina';
    case 'martelo':
      return 'martelo';
    case 'broca':
      return 'broca';
    case 'pinca':
      return 'pinca';
    case 'escudo':
      return 'escudo';
    case 'pata':
      return 'pata';
    case 'asa':
      return 'asa';
    case 'pedipalpo':
      return 'pedipalpo';
    case 'bazooka':
    case 'canhao':
      return 'punho';
    case 'membro':
      if (handCustom === 'garra') return 'garra';
      if (handCustom === 'pinca') return 'pinca';
      return 'punho';
    case 'padrao':
    default: {
      if (classicModel?.categoria === 'lamina') return 'lamina';
      if (classicModel?.categoria === 'defesa') return 'escudo';
      if (classicModel?.categoria === 'impacto') {
        if (classicModel.variante === 'martelo') return 'martelo';
        if (classicModel.variante === 'broca') return 'broca';
        return 'punho';
      }
      if (handCustom === 'garra') return 'garra';
      if (handCustom === 'pinca') return 'pinca';
      if (classicModel && MOTIFS[classicModel.familia].mao === 'garra') return 'garra';
      return 'punho';
    }
  }
}

function resolveLocomotionProfile(
  bodyPlan: BodyPlan,
  locomotion: LegLocomotion,
  footType: FootType,
  classicLegLoc: PartModel['locomocao'],
  leftHand: string,
  rightHand: string,
  armLenAvg: number,
  wingType: WingType,
): LocomotionProfile {
  // Locomoções explícitas ou derivadas do plano corporal
  if (locomotion === 'aranha' || bodyPlan === 'aranha') return 'aranha';
  if (locomotion === 'centopeia' || bodyPlan === 'centopeia') return 'centopeia';
  if (locomotion === 'centauro' || bodyPlan === 'centauro') return 'centauro';
  if (locomotion === 'quadrupede' || bodyPlan === 'quadrupede') return 'quadrupede';
  if (locomotion === 'ave_reversa' || bodyPlan === 'ave' || footType === 'galinha' || footType === 'ave_rapina') {
    return wingType !== 'nenhuma' && wingType !== 'padrao' ? 'voo_alado' : 'ave';
  }
  if (locomotion === 'foguete') return 'foguete';
  if (locomotion === 'hidrojato' || locomotion === 'sereia') return 'aquatico';
  if (locomotion === 'tentaculos') return 'tentaculos';
  if (locomotion === 'cauda_cobra') return 'cobra';
  if (locomotion === 'mola') return 'mola';
  if (locomotion === 'esteira' || bodyPlan === 'tanque' || (locomotion === 'padrao' && classicLegLoc === 'esteira')) return 'tanque';
  if (locomotion === 'rodas' || locomotion === 'monoroda' || (locomotion === 'padrao' && classicLegLoc === 'rodas')) return 'rodas';
  if (
    locomotion === 'flutuante' ||
    locomotion === 'anel_orbital' ||
    locomotion === 'espiral_energia' ||
    locomotion === 'pods_flutuantes' ||
    bodyPlan === 'hover' ||
    (locomotion === 'padrao' && classicLegLoc === 'flutuante')
  ) {
    return 'flutuante';
  }
  if (locomotion === 'padrao' && classicLegLoc === 'multipernas') return 'palafita';

  // Primata / Macaco: pés preênseis de macaco ou mãos de macaco com braços alongados
  if (footType === 'macaco' || ((leftHand === 'macaco' || rightHand === 'macaco') && armLenAvg >= 1.12)) {
    return 'macaco';
  }

  // Voador Alado (humanoide equipado com asas dorsais reais voa planando e batendo asas!)
  if (wingType !== 'nenhuma' && wingType !== 'padrao') {
    return 'voo_alado';
  }
  return 'humanoide';
}

const PROFILE_LABELS: Readonly<Record<LocomotionProfile, string>> = {
  humanoide: 'Bípede Humanoide',
  ave: 'Ave / Galinha',
  macaco: 'Primata / Macaco',
  quadrupede: 'Fera Quadrúpede',
  aranha: 'Aracnídeo (8 pernas)',
  centopeia: 'Miriápode / Centopeia',
  centauro: 'Centauro (4 patas + tronco)',
  tanque: 'Blindado / Esteiras',
  rodas: 'Veloz / Rodas',
  foguete: 'Aéreo / Foguetes',
  voo_alado: 'Voador Alado',
  flutuante: 'Antigravidade / Hover',
  aquatico: 'Aquático / Hidrojato',
  tentaculos: 'Abissal / Tentáculos',
  cobra: 'Serpentino / Cobra',
  mola: 'Saltador / Molas',
  palafita: 'Palafita / Pogobol',
};

/** Resolve o contexto anatômico e o arsenal completo de um robô para condicionar animações e VFX. */
export function resolveRobotAnimationProfile(robot: Robot): RigContext {
  const custom = robot.appearance.personalizacao;
  const bodyPlan = custom.tronco.plano;
  const locomotion = effectiveLegLocomotion(custom);
  const footType = effectiveFootType(custom);
  const leftArmMode = effectiveArmMode(custom, 'bracoEsquerdo');
  const rightArmMode = effectiveArmMode(custom, 'bracoDireito');

  const modelL = findModel(robot.recipe.pecas.bracoEsquerdo.modelo);
  const modelR = findModel(robot.recipe.pecas.bracoDireito.modelo);
  const modelLeg = findModel(robot.recipe.pecas.pernaDireita.modelo);
  const modelHead = findModel(robot.recipe.pecas.cabeca.modelo);
  const modelBack = findModel(robot.recipe.pecas.acessorio.modelo);
  const headPart = robot.parts.find((p) => p.slot === 'cabeca');
  const backPart = robot.parts.find((p) => p.slot === 'acessorio');
  const headFam = headPart?.part.recipe.familia ?? 'couraceiro';
  const backFam = backPart?.part.recipe.familia ?? headFam;
  const classicBackActive = backPart ? Object.keys(backPart.part.regions).length > 0 : false;
  const classicBackKind = classicBackActive ? MOTIFS[backFam].costas : null;

  const armLenAvg = (custom.bracoEsquerdo.comprimento + custom.bracoDireito.comprimento) * 0.5;
  const locomotionProfile = resolveLocomotionProfile(
    bodyPlan,
    locomotion,
    footType,
    modelLeg?.locomocao,
    custom.bracoEsquerdo.mao,
    custom.bracoDireito.mao,
    armLenAvg,
    custom.asas.tipo,
  );

  const rangedLeft = classifyRangedArm(leftArmMode, modelL);
  const rangedRight = classifyRangedArm(rightArmMode, modelR);
  const backWeaponKind: RangedWeaponKind =
    custom.dorso.tipo === 'canhao_dorsal'
      ? 'canhao'
      : modelBack?.categoria === 'canhao'
        ? 'canhao'
        : modelBack?.categoria === 'explosivo'
          ? 'explosivo'
          : modelBack?.categoria === 'optico'
            ? 'optico'
            : modelBack?.categoria === 'suporte'
              ? 'suporte'
              : 'none';
  const headWeaponKind: RangedWeaponKind =
    modelHead?.categoria === 'explosivo'
      ? 'explosivo'
      : modelHead?.categoria === 'optico'
        ? 'optico'
        : modelHead?.categoria === 'suporte'
          ? 'suporte'
          : 'none';
  const hasDorsalCannon = backWeaponKind !== 'none' || headWeaponKind !== 'none';
  const hasAnyFirearm = rangedLeft !== 'none' || rangedRight !== 'none' || hasDorsalCannon;

  const meleeLeft = classifyMeleeArm(leftArmMode, custom.bracoEsquerdo.mao, modelL);
  const meleeRight = classifyMeleeArm(rightArmMode, custom.bracoDireito.mao, modelR);

  // Cauda & tipo de ataque caudal (inclui a cauda clássica de escorpião da família Escorpião!)
  const hasTailAttach = robot.attachments.some((a) => a.id === 'tail');
  const hasClassicScorpionTail = classicBackKind === 'cauda_escorpiao';
  const hasClassicTail = classicBackKind === 'cauda' || hasClassicScorpionTail;
  const hasTail = hasTailAttach || hasClassicTail;
  let tailAttackKind: TailAttackKind = 'none';
  if (hasTailAttach) {
    switch (custom.cauda.tipo) {
      case 'escorpiao':
        tailAttackKind = 'escorpiao';
        break;
      case 'lamina':
        tailAttackKind = 'lamina';
        break;
      case 'clava':
        tailAttackKind = 'clava';
        break;
      case 'felina':
      case 'reptil':
      case 'mecanica':
      case 'preensil':
        tailAttackKind = 'chicote';
        break;
      case 'leque_penas':
      default:
        // Leque de penas de galinha é equilíbrio/adorno, não um chicote/ferrão ofensivo
        tailAttackKind = 'none';
        break;
    }
  } else if (hasClassicScorpionTail) {
    tailAttackKind = 'escorpiao';
  } else if (hasClassicTail) {
    tailAttackKind = 'chicote';
  }

  // Voo / Propulsão aérea
  const hasWingAttach = robot.attachments.some((a) => a.id === 'wings');
  const hasClassicWings =
    classicBackKind === 'asas_ave' ||
    classicBackKind === 'asas_morcego' ||
    classicBackKind === 'asas_inseto' ||
    classicBackKind === 'asas_dragao';
  const hasJetBack = custom.dorso.tipo === 'propulsor' || custom.asas.tipo === 'jato';
  const hasWingArms = leftArmMode === 'asa' || rightArmMode === 'asa';
  let flightMode: FlightMode = 'none';
  if (locomotionProfile === 'foguete' || hasJetBack) {
    flightMode = 'foguete';
  } else if (locomotionProfile === 'flutuante') {
    flightMode = 'flutuante';
  } else if (hasWingAttach || hasClassicWings || hasWingArms) {
    flightMode = 'asas';
  }
  const canFly = flightMode !== 'none';

  // Ataque de cabeça (Bicada / Trombada / Mordida / Investida de Chifre / Pulso Óptico de Visor)
  const mouth = custom.cabeca.boca;
  const horn = custom.cabeca.chifre;
  const eyeShape = custom.cabeca.olhosForma;
  const eyeCount = custom.cabeca.olhosQtd;
  const motifHead = MOTIFS[headFam];
  let headAttackKind: HeadAttackKind = 'none';
  if (mouth === 'bico_galinha' || mouth === 'bico_rapina' || (mouth === 'padrao' && motifHead.mascara === 'bico')) {
    headAttackKind = 'bicada';
  } else if (mouth === 'tromba') {
    headAttackKind = 'trombada';
  } else if (
    mouth === 'presas' ||
    mouth === 'queliceras' ||
    mouth === 'mandibula' ||
    (mouth === 'padrao' && (motifHead.mascara === 'focinho' || motifHead.mascara === 'mandibula'))
  ) {
    headAttackKind = 'mordida';
  } else if (
    horn === 'unico' ||
    horn === 'duplo' ||
    horn === 'curvo' ||
    horn === 'besouro' ||
    horn === 'pincas' ||
    horn === 'galhada' ||
    (horn === 'padrao' &&
      (motifHead.coroa === 'chifre' ||
        motifHead.coroa === 'pincas' ||
        motifHead.coroa === 'chifres_curvos' ||
        motifHead.coroa === 'chifres_dragao' ||
        motifHead.coroa === 'ferrao_coroa'))
  ) {
    headAttackKind = 'investida_chifre';
  }
  // Se tiver chifre explícito customizado forte (ex.: Dragão, Besouro, Centauro com chifre), prioriza chifre apenas se não tiver bico/tromba
  if (headAttackKind === 'mordida' && (horn === 'besouro' || horn === 'galhada' || horn === 'unico')) {
    headAttackKind = 'investida_chifre';
  }
  // Se não tiver ataque físico de cabeça mas tiver visor óptico ou mono-olho ciclope, desbloqueia Pulso Óptico
  if (headAttackKind === 'none' && (eyeShape === 'visor' || eyeCount === '1')) {
    headAttackKind = 'feixe_visor';
  }

  const hasShield =
    leftArmMode === 'escudo' ||
    rightArmMode === 'escudo' ||
    meleeLeft === 'escudo' ||
    meleeRight === 'escudo' ||
    modelBack?.categoria === 'defesa' ||
    locomotionProfile === 'tanque' ||
    custom.tronco.blindagem === 'pesada';

  const peso = robot.stats.peso;
  const weightPhysics: RigWeightPhysics = {
    animSpeedMultiplier: peso.fisica.animSpeedMultiplier,
    jumpHeightMultiplier: peso.fisica.jumpHeightMultiplier,
    meleeImpactMultiplier: peso.fisica.meleeImpactMultiplier,
    loadRatio: peso.detalhamento.razaoCarga,
    sobrecarga: peso.sobrecarga,
  };

  const effectiveHeadMouth: MouthType =
    mouth !== 'padrao'
      ? mouth
      : motifHead.mascara === 'bico'
        ? 'bico_rapina'
        : motifHead.mascara === 'focinho'
          ? 'presas'
          : motifHead.mascara === 'mandibula'
            ? 'mandibula'
            : 'padrao';

  const effectiveHeadHorn: HornType =
    horn !== 'padrao'
      ? horn
      : motifHead.coroa === 'chifre'
        ? 'unico'
        : motifHead.coroa === 'pincas'
          ? 'pincas'
          : motifHead.coroa === 'chifres_curvos'
            ? 'curvo'
            : 'nenhum';

  const effectiveHeadEar: EarType =
    custom.cabeca.orelha !== 'padrao'
      ? custom.cabeca.orelha
      : motifHead.coroa === 'antenas'
        ? 'antena'
        : motifHead.coroa === 'orelhas'
          ? 'pontuda'
          : 'nenhuma';

  const effectiveHeadCrest: CrestType =
    custom.cabeca.crista !== 'padrao'
      ? custom.cabeca.crista
      : motifHead.coroa === 'crista' || motifHead.coroa === 'crista_v'
        ? 'moicano'
        : motifHead.coroa === 'pluma'
          ? 'pluma'
          : 'nenhuma';

  const effectiveEyeShape: EyeShape =
    eyeShape !== 'padrao'
      ? eyeShape
      : motifHead.olhos === 'visor'
        ? 'visor'
        : motifHead.olhos === 'fenda'
          ? 'fenda'
          : motifHead.olhos === 'olhos_compostos'
            ? 'composto'
            : 'redondo';

  const effectiveEyeCount: EyeCountOption =
    eyeCount !== 'padrao'
      ? eyeCount
      : motifHead.olhos === 'monoolho'
        ? '1'
        : '2';

  const effectiveWingType: WingType =
    custom.asas.tipo !== 'padrao'
      ? custom.asas.tipo
      : classicBackKind === 'asas_ave'
        ? 'penas'
        : classicBackKind === 'asas_morcego' || classicBackKind === 'asas_dragao'
          ? 'membrana'
          : classicBackKind === 'asas_inseto'
            ? 'inseto'
            : classicBackKind === 'elitro'
              ? 'elitro'
              : 'nenhuma';

  const effectiveBackPodType: BackPodType =
    custom.dorso.tipo !== 'padrao'
      ? custom.dorso.tipo
      : classicBackKind === 'capa'
        ? 'capa'
        : classicBackKind === 'tanques'
          ? 'tanque'
          : 'nenhum';

  const effectiveTailType: TailType =
    custom.cauda.tipo !== 'padrao'
      ? custom.cauda.tipo
      : hasClassicScorpionTail
        ? 'escorpiao'
        : hasTail
          ? backFam === 'hidra'
            ? 'reptil'
            : 'felina'
          : 'nenhuma';

  return {
    bodyPlan,
    locomotion,
    footType,
    leftArmMode,
    rightArmMode,
    locomotionProfile,
    rangedLeft,
    rangedRight,
    headWeaponKind,
    backWeaponKind,
    hasDorsalCannon,
    hasAnyFirearm,
    meleeLeft,
    meleeRight,
    tailAttackKind,
    hasTail,
    canFly,
    flightMode,
    headAttackKind,
    hasShield,
    profileLabel: PROFILE_LABELS[locomotionProfile],
    headSkull: custom.cabeca.cranio,
    headMouth: effectiveHeadMouth,
    headHorn: effectiveHeadHorn,
    headEar: effectiveHeadEar,
    headCrest: effectiveHeadCrest,
    headEyeShape: effectiveEyeShape,
    headEyeCount: effectiveEyeCount,
    leftHandType: custom.bracoEsquerdo.mao,
    rightHandType: custom.bracoDireito.mao,
    wingType: effectiveWingType,
    backPodType: effectiveBackPodType,
    tailType: effectiveTailType,
    armorTier: custom.tronco.blindagem,
    weightPhysics,
  };
}

/** Cria um RigContext padrão (útil para testes unitários diretos de poses). */
export function makeRigContext(overrides: Partial<RigContext> = {}): RigContext {
  const base: RigContext = {
    bodyPlan: 'humanoide',
    locomotion: 'padrao',
    footType: 'padrao',
    leftArmMode: 'padrao',
    rightArmMode: 'padrao',
    locomotionProfile: 'humanoide',
    rangedLeft: 'tiro',
    rangedRight: 'tiro',
    hasDorsalCannon: false,
    hasAnyFirearm: true,
    meleeLeft: 'punho',
    meleeRight: 'punho',
    tailAttackKind: 'none',
    hasTail: false,
    canFly: false,
    flightMode: 'none',
    headAttackKind: 'none',
    hasShield: false,
    profileLabel: PROFILE_LABELS.humanoide,
  };
  const merged = { ...base, ...overrides };
  const hasAnyFirearm =
    overrides.hasAnyFirearm ??
    (merged.rangedLeft !== 'none' || merged.rangedRight !== 'none' || merged.hasDorsalCannon);
  return {
    ...merged,
    hasAnyFirearm,
    profileLabel: overrides.profileLabel ?? PROFILE_LABELS[merged.locomotionProfile],
  };
}

function describeCombat(ctx: RigContext): { label: string; shortLabel: string; description: string } {
  const weapons = new Set<MeleeWeaponKind>([ctx.meleeLeft, ctx.meleeRight]);
  if (weapons.has('serra') && weapons.has('escudo')) {
    return {
      label: 'Serra & Escudo',
      shortLabel: 'Serra',
      description: 'Bloqueio com escudo blindado seguido de cortes giratórios da motosserra',
    };
  }
  if (weapons.has('martelo') && weapons.has('escudo')) {
    return {
      label: 'Martelo & Escudo',
      shortLabel: 'Martelo',
      description: 'Guarda pesada com escudo abrindo espaço para esmagamento sísmico',
    };
  }
  if (weapons.has('broca') && weapons.has('escudo')) {
    return {
      label: 'Broca & Escudo',
      shortLabel: 'Broca',
      description: 'Avanço protegido por escudo com perfuração rotativa de alta pressão',
    };
  }
  if (weapons.has('serra')) {
    return {
      label: 'Corte de Serra',
      shortLabel: 'Serra',
      description: 'Vibração de alta rotação e cortes diagonais com chuva de faíscas',
    };
  }
  if (weapons.has('martelo')) {
    return {
      label: 'Esmagar (Martelo)',
      shortLabel: 'Martelo',
      description: 'Impulso elevado e esmagamento pesado com onda de choque no chão',
    };
  }
  if (weapons.has('broca')) {
    return {
      label: 'Perfuração (Broca)',
      shortLabel: 'Broca',
      description: 'Estocada frontal com rotação contínua da broca e faíscas metálicas',
    };
  }
  if (weapons.has('lamina') && weapons.has('escudo')) {
    return {
      label: 'Espada & Escudo',
      shortLabel: 'Combate',
      description: 'Guarda tática com escudo combinada a cortes precisos de lâmina',
    };
  }
  if (weapons.has('lamina')) {
    return {
      label: 'Esgrima / Lâmina',
      shortLabel: 'Lâmina',
      description: 'Combo de cortes diagonais cruzados e estocada rápida',
    };
  }
  if (weapons.has('pinca')) {
    return {
      label: 'Pinças / Esmague',
      shortLabel: 'Pinças',
      description: 'Avanço agarrador com estalo duplo das pinças blindadas',
    };
  }
  if (ctx.locomotionProfile === 'ave' || weapons.has('asa')) {
    return {
      label: 'Ataque de Ave',
      shortLabel: 'Combate',
      description: 'Bater frenético de asas com bicadas rápidas e salto com esporas',
    };
  }
  if (ctx.locomotionProfile === 'macaco') {
    return {
      label: 'Fúria Primata',
      shortLabel: 'Combate',
      description: 'Batida dupla no peito, golpe pesado com braços longos e recuo ágil',
    };
  }
  if (ctx.locomotionProfile === 'quadrupede' || weapons.has('pata')) {
    return {
      label: 'Garras Ferais',
      shortLabel: 'Garras',
      description: 'Bote baixo com patadas alternadas de garra e avanço de mandíbula',
    };
  }
  if (ctx.locomotionProfile === 'aranha' || weapons.has('pedipalpo')) {
    return {
      label: 'Bote Aracnídeo',
      shortLabel: 'Bote',
      description: 'Ergue as patas dianteiras e ataca com pedipalpos e quelíceras',
    };
  }
  if (ctx.locomotionProfile === 'centopeia') {
    return {
      label: 'Ataque Miriápode',
      shortLabel: 'Combate',
      description: 'Corpo erguido em arco com estalo veloz das forcípulas frontais',
    };
  }
  if (weapons.has('garra')) {
    return {
      label: 'Rasgo de Garras',
      shortLabel: 'Garras',
      description: 'Sequência veloz de cortes cruzados com dedos em garra',
    };
  }
  return {
    label: 'Combate Corpo-a-Corpo',
    shortLabel: 'Combate',
    description: 'Sequência de jab, cruzado e gancho com punhos cerrados',
  };
}

function describeFire(ctx: RigContext): { label: string; shortLabel: string; description: string } {
  const hasBaz = ctx.rangedLeft === 'bazooka' || ctx.rangedRight === 'bazooka';
  const hasCan = ctx.rangedLeft === 'canhao' || ctx.rangedRight === 'canhao';
  const hasBurst = ctx.rangedLeft === 'rajada' || ctx.rangedRight === 'rajada';
  const hasLaser = ctx.rangedLeft === 'optico' || ctx.rangedRight === 'optico';
  const hasMissile = ctx.rangedLeft === 'explosivo' || ctx.rangedRight === 'explosivo';
  const hasCone = ctx.rangedLeft === 'cone' || ctx.rangedRight === 'cone';
  const hasSupport =
    ctx.rangedLeft === 'suporte' ||
    ctx.rangedRight === 'suporte' ||
    ctx.headWeaponKind === 'suporte' ||
    ctx.backWeaponKind === 'suporte';

  if (ctx.hasDorsalCannon && ctx.rangedLeft === 'none' && ctx.rangedRight === 'none') {
    if (ctx.headWeaponKind === 'suporte' || ctx.backWeaponKind === 'suporte') {
      return {
        label: 'Pulso de Suporte',
        shortLabel: 'Suporte',
        description: 'Emite campo regenerativo de partículas pelo módulo de suporte equipado',
      };
    }
    return {
      label: ctx.headWeaponKind && ctx.headWeaponKind !== 'none' ? 'Disparo de Cabeça/Dorso' : 'Canhão Dorsal',
      shortLabel: 'Canhão',
      description: 'Patas firmadas no chão enquanto as armas da cabeça e das costas disparam',
    };
  }
  if (hasCone) {
    return {
      label: 'Jato em Cone',
      shortLabel: 'Cone',
      description: 'Projeta leque contínuo de chamas/plasma em cone de alta dispersão',
    };
  }
  if (hasSupport && !hasBaz && !hasCan && !hasBurst && !hasMissile && !hasLaser) {
    return {
      label: 'Pulso de Suporte',
      shortLabel: 'Suporte',
      description: 'Ativa onda restauradora e aura de partículas de suporte ao redor do chassi',
    };
  }
  if (hasBaz) {
    return {
      label: 'Disparo de Bazooka',
      shortLabel: 'Bazooka',
      description: 'Mira pesada no ombro com foguetes, clarão intenso e recuo firme',
    };
  }
  if (hasBurst) {
    return {
      label: 'Rajada Contínua',
      shortLabel: 'Rajada',
      description: 'Cadência rápida de projéteis com vibração nos canos',
    };
  }
  if (hasMissile) {
    return {
      label: 'Salva de Mísseis',
      shortLabel: 'Mísseis',
      description: 'Lançamento ritmado de foguetes dos casulos de braço',
    };
  }
  if (hasLaser) {
    return {
      label: 'Feixe Óptico',
      shortLabel: 'Laser',
      description: 'Mira estabilizada com disparos de alta energia',
    };
  }
  if (hasCan) {
    return {
      label: 'Canhão Pesado',
      shortLabel: 'Canhão',
      description: 'Tiro de alto calibre com forte recuo nos ombros e tronco',
    };
  }
  return {
    label: 'Disparo Tático',
    shortLabel: 'Disparar',
    description: 'Mira precisa com recuo das armas de fogo e projéteis ao vivo',
  };
}

function locomotionCopy(p: LocomotionProfile): {
  idle: string;
  walkLabel: string;
  walkDesc: string;
  runLabel: string;
  runDesc: string;
  jumpLabel: string;
  jumpDesc: string;
} {
  switch (p) {
    case 'ave':
      return {
        idle: 'Cabeça em alertas rápidos, asas recolhidas e equilíbrio em pé de ave',
        walkLabel: 'Passo de Ave',
        walkDesc: 'Passada digitígrada com ciscar, balanço de pescoço (head-bob) e asas dobradas',
        runLabel: 'Disparada de Ave',
        runDesc: 'Corrida inclinada para frente com asas batendo e pescoço esticado',
        jumpLabel: 'Voo Rasante',
        jumpDesc: 'Impulso das garras com batimento frenético de asas no ar',
      };
    case 'macaco':
      return {
        idle: 'Postura primata curvada, braços soltos e cauda preênsil oscilando',
        walkLabel: 'Marcha Primata',
        walkDesc: 'Caminhada curvada apoiando os braços longos (knuckle-walk) e balanço lateral',
        runLabel: 'Galope Primata',
        runDesc: 'Corrida em saltos baixos usando braços longos e pés preênseis',
        jumpLabel: 'Salto Acrobático',
        jumpDesc: 'Impulso elástico recolhendo joelhos e equilibrando com a cauda',
      };
    case 'quadrupede':
      return {
        idle: 'Respiração de predador nas 4 patas, foco frontal e cauda alerta',
        walkLabel: 'Passo Quadrúpede',
        walkDesc: 'Passo em sequência lateral de 4 tempos (TE→DE→TD→DD) com transferência de peso',
        runLabel: 'Galope Feral',
        runDesc: 'Galope rotativo com flexão/extensão da coluna, fase aérea e cabeça estabilizada',
        jumpLabel: 'Bote Predatório',
        jumpDesc: 'Agachamento de caça e bote longo projetando as 4 patas',
      };
    case 'aranha':
      return {
        idle: 'Corpo baixo sobre 8 patas com pedipalpos tateando o terreno',
        walkLabel: 'Passo Aracnídeo',
        walkDesc: 'Passada alternada de 8 patas em tetrapodia com corpo rente ao chão',
        runLabel: 'Arrancada Aracnídea',
        runDesc: 'Disparada veloz e baixa em cadência alternada das 8 pernas',
        jumpLabel: 'Salto Aracnídeo',
        jumpDesc: 'Bote súbito de aranha caçadora estendendo todas as patas no ar',
      };
    case 'centopeia':
      return {
        idle: 'Postura rente ao solo com forcípulas atentas e leve respiração nos segmentos',
        walkLabel: 'Onda Metacrônica',
        walkDesc: 'Tronco estável com onda retrógrada real pelas pernas formando grupos de apoio',
        runLabel: 'Arrancada Sinuosa',
        runDesc: 'Corrida veloz em onda S lateral ao longo dos segmentos com cabeça estabilizada',
        jumpLabel: 'Bote Erguido',
        jumpDesc: 'Ergue os segmentos dianteiros em arco e projeta o corpo para frente',
      };
    case 'centauro':
      return {
        idle: 'Base equina firme nas 4 patas enquanto o tronco humanoide observa',
        walkLabel: 'Trote de Centauro',
        walkDesc: 'Trote de 4 patas embaixo mantendo o tronco superior ereto e armado',
        runLabel: 'Carga de Centauro',
        runDesc: 'Galope equino veloz com tronco inclinado pronto para investir',
        jumpLabel: 'Salto Equino',
        jumpDesc: 'Empinada dianteira e salto amplo sobre obstáculos',
      };
    case 'tanque':
      return {
        idle: 'Chassi firme nas esteiras com varredura mecânica da torre/tronco',
        walkLabel: 'Avanço em Esteira',
        walkDesc: 'Deslocamento suave sobre esteiras com leve vibração e giro de torre',
        runLabel: 'Carga Blindada',
        runDesc: 'Aceleração pesada inclinando o chassi com forte arrasto de ar',
        jumpLabel: 'Impacto Hidráulico',
        jumpDesc: 'Trava as esteiras, ergue a suspensão e crava o peso no solo',
      };
    case 'rodas':
      return {
        idle: 'Suspensão ativa sobre rodas pronta para arrancar',
        walkLabel: 'Rodagem',
        walkDesc: 'Deslizamento fluido inclinando nas curvas sem passos',
        runLabel: 'Turbo em Rodas',
        runDesc: 'Postura aerodinâmica baixa em alta velocidade sobre rodas',
        jumpLabel: 'Salto com Impulso',
        jumpDesc: 'Compressão da suspensão e salto acrobático sobre rodas',
      };
    case 'foguete':
      return {
        idle: 'Pairando suavemente sobre os propulsores das pernas',
        walkLabel: 'Cruzeiro Aéreo',
        walkDesc: 'Deslocamento flutuante inclinado para frente com jatos estáveis',
        runLabel: 'Arrancada Jato',
        runDesc: 'Inclinação supersônica horizontal com propulsão máxima',
        jumpLabel: 'Impulso Vertical',
        jumpDesc: 'Ignição intensa dos foguetes elevando o robô bem alto',
      };
    case 'voo_alado':
      return {
        idle: 'Pairando no ar com batimento cadenciado das asas dorsais',
        walkLabel: 'Voo Planado',
        walkDesc: 'Navegação aérea inclinada à frente com batimentos amplos e pernas aerodinâmicas',
        runLabel: 'Mergulho Aéreo',
        runDesc: 'Voo rasante em alta velocidade com asas anguladas e alta evasão',
        jumpLabel: 'Ascensão Vertical',
        jumpDesc: 'Bate forte as asas para ganhar altitude súbita no céu',
      };
    case 'flutuante':
      return {
        idle: 'Levitando em estabilidade antigravitacional',
        walkLabel: 'Deslize Hover',
        walkDesc: 'Navegação suave suspensa sobre o campo antigravidade',
        runLabel: 'Avanço Antigravidade',
        runDesc: 'Inclinação frontal rápida pairando sobre o terreno',
        jumpLabel: 'Elevação de Campo',
        jumpDesc: 'Pulso de altitude seguido de descida amortecida',
      };
    case 'aquatico':
      return {
        idle: 'Flutuação submersa estabilizada pelos hidro-estabilizadores',
        walkLabel: 'Nado Submarino',
        walkDesc: 'Nado hidrodinâmico com propulsão das turbinas e batida suave das pernas/cauda',
        runLabel: 'Torpedo Hidrojato',
        runDesc: 'Arrancada horizontal subaquática em modo torpedo com jatos de água no máximo',
        jumpLabel: 'Salto de Superfície',
        jumpDesc: 'Impulso vertical das turbinas hidrojato rompendo a linha d’água',
      };
    case 'tentaculos':
      return {
        idle: 'Flutuação abissal com respiração do manto e pontas exploratórias independentes',
        walkLabel: 'Rastejo Polipodal',
        walkDesc: 'Propagação de curvatura pelos 8 tentáculos (base→ponta) com ventosas alternadas puxando o manto',
        runLabel: 'Propulsão a Jato',
        runDesc: 'Pulso do sifão em postura de torpedo com todos os 8 tentáculos alinhados para trás',
        jumpLabel: 'Impulso de Sifão',
        jumpDesc: 'Abre os tentáculos em guarda-chuva, dispara jato vertical e desce planando',
      };
    case 'cobra':
      return {
        idle: 'Corpo serpentino enrolado em S rente ao solo com chocalho alerta',
        walkLabel: 'Deslize Serpente',
        walkDesc: 'Ondulação lateral viajante (cabeça → cauda) no plano do solo com cabeça estabilizada',
        runLabel: 'Investida Ofídica',
        runDesc: 'Serpenteio rápido e amplo rente ao solo em ataque baixo com chocalho vibrante',
        jumpLabel: 'Bote de Serpente',
        jumpDesc: 'Enrola a cauda como mola e desenrola o corpo em bote veloz',
      };
    case 'mola':
      return {
        idle: 'Molas vibrando em tensão elástica pronta para saltar',
        walkLabel: 'Passos Elásticos',
        walkDesc: 'Pequenos quiques rítmicos alternando as pernas de mola',
        runLabel: 'Saltos em Sequência',
        runDesc: 'Quiques longos e velozes com grande impulsão vertical',
        jumpLabel: 'Super Salto (Mola)',
        jumpDesc: 'Compressão máxima das molas lançando o robô às alturas',
      };
    case 'palafita':
      return {
        idle: 'Equilíbrio alto sobre hastes-palafita com leve amortecimento pneumático e braços em contrapeso',
        walkLabel: 'Passo de Palafita',
        walkDesc: 'Marcha alta em pernas de pau com pêndulo rígido, transferência lateral de peso e contrapeso dos braços',
        runLabel: 'Saltos Pogobol',
        runDesc: 'Quiques rítmicos de pogobol com compressão pneumática das hastes, impulso vertical e voo elástico',
        jumpLabel: 'Super Quique',
        jumpDesc: 'Compressão funda das hastes, disparo vertical reto em pogobol e aterrissagem com duplo quique amortecido',
      };
    case 'humanoide':
    default:
      return {
        idle: 'Respiração, varredura de sensores, cauda e capa ao vento',
        walkLabel: 'Caminhada',
        walkDesc: 'Passo bípede coordenado com balanço oposto de braços e dedos',
        runLabel: 'Corrida',
        runDesc: 'Arrancada bípede inclinada para frente com punhos cerrados',
        jumpLabel: 'Pulo',
        jumpDesc: 'Agachamento, impulso vertical, recolhimento e aterrissagem',
      };
  }
}

/** Constrói a lista dinâmica de animações válidas e rotuladas para o robô atual. */
export function buildAvailableAnimations(ctx: RigContext): readonly AnimationOption[] {
  const loco = locomotionCopy(ctx.locomotionProfile);
  const combat = describeCombat(ctx);

  const list: AnimationOption[] = [
    {
      id: 'parado',
      label: 'Parado',
      shortLabel: 'Parado',
      description: loco.idle,
    },
    {
      id: 'caminhar',
      label: loco.walkLabel,
      shortLabel: 'Mover',
      description: loco.walkDesc,
    },
    {
      id: 'correr',
      label: loco.runLabel,
      shortLabel: 'Correr',
      description: loco.runDesc,
    },
    {
      id: 'pular',
      label: loco.jumpLabel,
      shortLabel: 'Saltar',
      description: loco.jumpDesc,
    },
    {
      id: 'combate',
      label: combat.label,
      shortLabel: combat.shortLabel,
      description: combat.description,
    },
  ];

  // Só oferece Disparo se o robô REALMENTE possui arma de fogo ou canhão dorsal!
  if (ctx.hasAnyFirearm) {
    const fire = describeFire(ctx);
    list.push({
      id: 'disparar',
      label: fire.label,
      shortLabel: fire.shortLabel,
      description: fire.description,
      badge: 'Arma',
    });
  }

  // Ataque extra de cauda (escorpião, lâmina, clava ou chicote)
  if (ctx.tailAttackKind === 'escorpiao') {
    list.push({
      id: 'ataque_cauda',
      label: 'Ataque de Ferrão',
      shortLabel: 'Ferrão',
      description: 'Arco de escorpião por cima da cabeça com picada venenosa de alta velocidade',
      badge: 'Cauda',
    });
  } else if (ctx.tailAttackKind === 'lamina') {
    list.push({
      id: 'ataque_cauda',
      label: 'Corte de Cauda',
      shortLabel: 'Cauda',
      description: 'Giro corporal ágil com varredura cortante da lâmina caudal',
      badge: 'Cauda',
    });
  } else if (ctx.tailAttackKind === 'clava') {
    list.push({
      id: 'ataque_cauda',
      label: 'Golpe de Clava',
      shortLabel: 'Clava',
      description: 'Chicote pesado da cauda-clava com impacto sísmico no solo',
      badge: 'Cauda',
    });
  } else if (ctx.tailAttackKind === 'chicote') {
    list.push({
      id: 'ataque_cauda',
      label: 'Chicote de Cauda',
      shortLabel: 'Cauda',
      description: 'Varredura articulada pelas 5 vértebras da cauda para repelir alvos',
      badge: 'Cauda',
    });
  }

  // Ação extra de voo para robôs com asas, foguetes ou flutuante (condicionada ao tipo real de asa/propulsão)
  if (ctx.canFly) {
    const wt = ctx.wingType;
    const flightLabel =
      ctx.flightMode === 'foguete'
        ? wt === 'jato'
          ? 'Voo Supersônico'
          : 'Voo Propulsivo'
        : ctx.flightMode === 'flutuante'
          ? 'Pairar Alto'
          : wt === 'inseto'
            ? 'Voo Zumbido'
            : wt === 'elitro'
              ? 'Voo Élitros'
              : wt === 'membrana'
                ? 'Voo Dracônico'
                : 'Voo com Asas';
    const flightDesc =
      ctx.flightMode === 'foguete'
        ? 'Decolagem com jatos ativos e manobra aérea estabilizada'
        : ctx.flightMode === 'flutuante'
          ? 'Levitação elevada com varredura tática do campo'
          : wt === 'inseto' || wt === 'elitro'
            ? 'Batimento ultrarrápido de alta frequência sustentando voo estacionário'
            : wt === 'membrana'
              ? 'Batidas amplas e pesadas de asas de membrana no ar'
              : 'Batimento contínuo das asas sustentando o robô no ar';
    list.push({
      id: 'voo',
      label: flightLabel,
      shortLabel: 'Voar',
      description: flightDesc,
      badge: 'Aéreo',
    });
  }

  // Ação extra de cabeça (Bicada, Trombada, Mordida, Investida de Chifre ou Pulso Óptico)
  if (ctx.headAttackKind === 'bicada') {
    list.push({
      id: 'investida',
      label: 'Bicada Furiosa',
      shortLabel: 'Bicada',
      description: 'Estocadas rápidas do pescoço e bico com equilíbrio de asas',
      badge: 'Cabeça',
    });
  } else if (ctx.headAttackKind === 'trombada') {
    list.push({
      id: 'investida',
      label: 'Golpe de Tromba',
      shortLabel: 'Tromba',
      description: 'Chicotada frontal pesada erguendo a cabeça e varrendo com a tromba',
      badge: 'Cabeça',
    });
  } else if (ctx.headAttackKind === 'mordida') {
    list.push({
      id: 'investida',
      label: 'Mordida Feral',
      shortLabel: 'Mordida',
      description: 'Avanço frontal veloz cravando presas ou quelíceras no alvo',
      badge: 'Cabeça',
    });
  } else if (ctx.headAttackKind === 'investida_chifre') {
    list.push({
      id: 'investida',
      label: 'Investida de Chifre',
      shortLabel: 'Investida',
      description: 'Cabeça abaixada em aríete com chifres apontados e onda de impacto',
      badge: 'Cabeça',
    });
  } else if (ctx.headAttackKind === 'feixe_visor') {
    list.push({
      id: 'investida',
      label: 'Pulso de Visor',
      shortLabel: 'Visor',
      description: 'Trava óptica do visor/mono-olho com disparo focado de energia frontal',
      badge: 'Cabeça',
    });
  }

  // Ação extra de defesa para escudo, tanque ou blindagem pesada (Tank)
  if (ctx.hasShield) {
    const hasArmShield = ctx.leftArmMode === 'escudo' || ctx.rightArmMode === 'escudo';
    list.push({
      id: 'defesa',
      label: hasArmShield ? 'Guarda de Escudo' : 'Guarda Blindada',
      shortLabel: 'Defesa',
      description: hasArmShield
        ? 'Ergue o escudo blindado à frente absorvendo impactos diretos'
        : 'Trava a base e fecha a couraça pesada (Tank) para mitigar dano',
      badge: hasArmShield ? 'Escudo' : 'Tank',
    });
  }

  return list;
}

/** Garante que a animação ativa existe no robô atual (caso contrário volta para 'parado'). */
export function ensureValidAnimation(
  current: AnimationId,
  available: readonly AnimationOption[],
): AnimationId {
  if (available.some((a) => a.id === current)) return current;
  return 'parado';
}
