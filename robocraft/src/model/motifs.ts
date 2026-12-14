// Motivos visuais: o que dá identidade a cada família de peças.
//
// Regra tirada das referências (Medapedia, Super Sentai, Kamen Rider, super robôs):
// cada robô nasce de UM motivo (um bicho, um mito ou uma profissão) e o motivo aparece
// sempre nos mesmos lugares, nesta ordem de força na silhueta:
//   1. coroa da cabeça (chifre, pinças, orelhas, crista, pluma)
//   2. costas (asas, élitro, cauda, capa)
//   3. ombros (leve, pesado, espinhos)
//   4. rosto (visor, olhos, focinho, bico, mandíbula)
//   5. peito (núcleo, placa em V, emblema, grade)
// Por isso a cabeça e a mochila carregam o motivo, e braço e perna só o acompanham.
//
// Os motivos são genéricos (bichos e arquétipos de domínio público). Nenhum desenho é copiado:
// a tabela guarda traços, não modelos de outras franquias.

import type { Palette, VisualFamily } from './contract.ts';

/** O que sai do topo da cabeça. É o traço mais forte da silhueta. */
export type CrownTrait =
  | 'antenas'
  | 'crista'
  | 'chifre'
  | 'pincas'
  | 'chifres_curvos'
  | 'crista_v'
  | 'orelhas'
  | 'pluma'
  | 'barbatana'
  | 'ferrao_coroa'
  | 'olhos_aranha'
  | 'casco_elmo'
  | 'chifres_dragao'
  | 'faixa_ninja'
  | 'nenhuma';

/** Formato-base do crânio por motivo: redondo (clássico), achatado (predador/veloz), alongado (aerodinâmico). */
export type SkullTrait = 'redondo' | 'achatado' | 'alongado';

/** Como o robô "olha". Tokusatsu usa olhos grandes; mecha usa visor ou fenda. */
export type EyeTrait = 'visor' | 'olhos_duplos' | 'olhos_compostos' | 'monoolho' | 'fenda';

/** Parte de baixo do rosto. */
export type MaskTrait = 'liso' | 'focinho' | 'bico' | 'mandibula';

/** Placa do peito. A placa em V é a marca dos super robôs. */
export type ChestTrait = 'nucleo' | 'v' | 'emblema' | 'grade';

export type ShoulderTrait = 'leve' | 'medio' | 'pesado' | 'espinhos';

/** Costas: o segundo traço mais forte da silhueta, visto de cima na câmera isométrica. */
export type BackTrait =
  | 'asas_inseto'
  | 'tanques'
  | 'elitro'
  | 'asas_ave'
  | 'asas_morcego'
  | 'cauda'
  | 'capa'
  | 'barbatana_dorsal'
  | 'cauda_escorpiao'
  | 'teia_patas'
  | 'casco_tartaruga'
  | 'asas_dragao'
  | 'cachecol_ninja';

export type LegTrait = 'fina' | 'blindada' | 'esporao';

/**
 * Mão. Nas referências do Medarot R a mão é grande e lê de longe:
 * luva = mão de luva lisa na cor de destaque (R-Robby), punho = mão cerrada com placa de nó dos dedos (Gokudo),
 * garra = três garras curvas na ponta da mão (Hanumonkey, feras e aves).
 */
export type HandTrait = 'luva' | 'punho' | 'garra';

export interface MotifTraits {
  readonly familia: VisualFamily;
  /** Nome que aparece na interface. */
  readonly nome: string;
  /** De onde vem o motivo, em poucas palavras. */
  readonly inspiracao: string;
  /** Volume base. Abaixo de 1 é fino, acima é largo. */
  readonly bulk: number;
  /** true: armas finas e longas (atirador). false: armas grossas e curtas. */
  readonly esguio: boolean;
  /** Formato do crânio de fábrica (redondo, achatado ou alongado). */
  readonly cranio: SkullTrait;
  readonly coroa: CrownTrait;
  readonly olhos: EyeTrait;
  /** 2 = duas cabeças lado a lado no mesmo encaixe. */
  readonly cabecas: 1 | 2;
  readonly mascara: MaskTrait;
  readonly peito: ChestTrait;
  readonly ombro: ShoulderTrait;
  /** O antebraço afina no pulso (rápido) ou alarga (pesado). */
  readonly antebraco: 'afunila' | 'alarga';
  /** Aleta na face externa do antebraço (falcão, tubarão, lobo). */
  readonly aletaBraco: boolean;
  readonly mao: HandTrait;
  readonly costas: BackTrait;
  readonly perna: LegTrait;
  /**
   * Cores de fábrica, como a cor de cada herói de um esquadrão de tokusatsu.
   * placa = cor dominante (a primeira leitura do robô), acento = segunda cor (coroa, peito em V, ombreira),
   * junta = cor do Tinpet aparecendo (cinza metálico, como nas referências do Medarot R), emissivo = olhos e núcleo.
   */
  readonly paleta: Palette;
}

export const MOTIFS: Readonly<Record<VisualFamily, MotifTraits>> = {
  vespa: {
    familia: 'vespa',
    nome: 'Vespa',
    inspiracao: 'Inseto que pica: fino, antenas, ferrão',
    bulk: 0.82,
    esguio: true,
    cranio: 'alongado',
    coroa: 'antenas',
    olhos: 'visor',
    cabecas: 1,
    mascara: 'liso',
    peito: 'nucleo',
    ombro: 'leve',
    antebraco: 'afunila',
    mao: 'luva',
    aletaBraco: false,
    costas: 'asas_inseto',
    perna: 'fina',
    paleta: { placa: '#A6D63F', acento: '#F4F6EE', junta: '#8E959E', emissivo: '#FF5C5C' },
  },
  couraceiro: {
    familia: 'couraceiro',
    nome: 'Couraceiro',
    inspiracao: 'Blindado de capacete: crista e tanques',
    bulk: 1.12,
    esguio: false,
    cranio: 'redondo',
    coroa: 'crista',
    olhos: 'visor',
    cabecas: 1,
    mascara: 'liso',
    peito: 'nucleo',
    ombro: 'medio',
    antebraco: 'alarga',
    mao: 'punho',
    aletaBraco: false,
    costas: 'tanques',
    perna: 'blindada',
    paleta: { placa: '#6B7787', acento: '#FF7A1A', junta: '#7D858F', emissivo: '#FFD34D' },
  },
  besouro: {
    familia: 'besouro',
    nome: 'Besouro',
    inspiracao: 'Besouro-rinoceronte: chifre único e casco',
    bulk: 1.08,
    esguio: false,
    cranio: 'redondo',
    coroa: 'chifre',
    olhos: 'olhos_duplos',
    cabecas: 1,
    mascara: 'mandibula',
    peito: 'v',
    ombro: 'pesado',
    antebraco: 'alarga',
    mao: 'punho',
    aletaBraco: false,
    costas: 'elitro',
    perna: 'blindada',
    paleta: { placa: '#F2C230', acento: '#E0482E', junta: '#8A919A', emissivo: '#5CE6FF' },
  },
  lucano: {
    familia: 'lucano',
    nome: 'Lucano',
    inspiracao: 'Besouro-veado: pinças e olhos de inseto',
    bulk: 0.94,
    esguio: true,
    cranio: 'alongado',
    coroa: 'pincas',
    olhos: 'olhos_compostos',
    cabecas: 1,
    mascara: 'liso',
    peito: 'emblema',
    ombro: 'medio',
    antebraco: 'afunila',
    mao: 'luva',
    aletaBraco: false,
    costas: 'elitro',
    perna: 'fina',
    paleta: { placa: '#2F62D6', acento: '#E3E8EE', junta: '#858D98', emissivo: '#FFD34D' },
  },
  falcao: {
    familia: 'falcao',
    nome: 'Falcão',
    inspiracao: 'Ave de rapina: crista em V, bico, asas',
    bulk: 0.86,
    esguio: true,
    cranio: 'alongado',
    coroa: 'crista_v',
    olhos: 'fenda',
    cabecas: 1,
    mascara: 'bico',
    peito: 'v',
    ombro: 'leve',
    antebraco: 'afunila',
    mao: 'garra',
    aletaBraco: true,
    costas: 'asas_ave',
    perna: 'esporao',
    paleta: { placa: '#EEF0F2', acento: '#E23B3B', junta: '#949BA4', emissivo: '#4DE3FF' },
  },
  lobo: {
    familia: 'lobo',
    nome: 'Lobo',
    inspiracao: 'Fera: orelhas, focinho, garras e cauda',
    bulk: 0.96,
    esguio: false,
    cranio: 'achatado',
    coroa: 'orelhas',
    olhos: 'olhos_duplos',
    cabecas: 1,
    mascara: 'focinho',
    peito: 'grade',
    ombro: 'espinhos',
    antebraco: 'afunila',
    mao: 'garra',
    aletaBraco: true,
    costas: 'cauda',
    perna: 'esporao',
    paleta: { placa: '#7C8CA1', acento: '#E6ECF2', junta: '#7B828C', emissivo: '#FF3B3B' },
  },
  demonio: {
    familia: 'demonio',
    nome: 'Demônio',
    inspiracao: 'Mito: chifres curvos e asas de morcego',
    bulk: 0.9,
    esguio: true,
    cranio: 'alongado',
    coroa: 'chifres_curvos',
    olhos: 'fenda',
    cabecas: 1,
    mascara: 'mandibula',
    peito: 'v',
    ombro: 'espinhos',
    antebraco: 'afunila',
    mao: 'garra',
    aletaBraco: false,
    costas: 'asas_morcego',
    perna: 'esporao',
    paleta: { placa: '#5B4785', acento: '#C77DFF', junta: '#7A7686', emissivo: '#FF4D7A' },
  },
  cavaleiro: {
    familia: 'cavaleiro',
    nome: 'Cavaleiro',
    inspiracao: 'Armadura: pluma, viseira em fenda, capa',
    bulk: 1.1,
    esguio: false,
    cranio: 'redondo',
    coroa: 'pluma',
    olhos: 'fenda',
    cabecas: 1,
    mascara: 'liso',
    peito: 'emblema',
    ombro: 'pesado',
    antebraco: 'alarga',
    mao: 'punho',
    aletaBraco: false,
    costas: 'capa',
    perna: 'blindada',
    paleta: { placa: '#D5DBE2', acento: '#C8203A', junta: '#8C939C', emissivo: '#FFC93D' },
  },
  hidra: {
    familia: 'hidra',
    nome: 'Hidra',
    inspiracao: 'Serpente de duas cabeças: monoolhos e cauda',
    bulk: 1.0,
    esguio: false,
    cranio: 'alongado',
    coroa: 'nenhuma',
    olhos: 'monoolho',
    cabecas: 2,
    mascara: 'focinho',
    peito: 'grade',
    ombro: 'medio',
    antebraco: 'alarga',
    mao: 'luva',
    aletaBraco: true,
    costas: 'cauda',
    perna: 'blindada',
    paleta: { placa: '#1E8F77', acento: '#F0C04A', junta: '#7F8A8A', emissivo: '#FF8A3D' },
  },
  tubarao: {
    familia: 'tubarao',
    nome: 'Tubarão',
    inspiracao: 'Predador marinho: barbatana dorsal, mandíbula e hidro-aletas',
    bulk: 1.04,
    esguio: false,
    cranio: 'achatado',
    coroa: 'barbatana',
    olhos: 'visor',
    cabecas: 1,
    mascara: 'mandibula',
    peito: 'grade',
    ombro: 'medio',
    antebraco: 'alarga',
    mao: 'garra',
    aletaBraco: true,
    costas: 'barbatana_dorsal',
    perna: 'blindada',
    paleta: { placa: '#3D7BA6', acento: '#E8F1F8', junta: '#697B8C', emissivo: '#2EF2E2' },
  },
  escorpiao: {
    familia: 'escorpiao',
    nome: 'Escorpião',
    inspiracao: 'Aracnídeo blindado: pinças, carapaça baixa e ferrão dorsal',
    bulk: 0.98,
    esguio: false,
    cranio: 'achatado',
    coroa: 'ferrao_coroa',
    olhos: 'olhos_compostos',
    cabecas: 1,
    mascara: 'mandibula',
    peito: 'emblema',
    ombro: 'espinhos',
    antebraco: 'alarga',
    mao: 'garra',
    aletaBraco: false,
    costas: 'cauda_escorpiao',
    perna: 'esporao',
    paleta: { placa: '#B8332A', acento: '#F2B938', junta: '#645A58', emissivo: '#A6FF2E' },
  },
  aranha: {
    familia: 'aranha',
    nome: 'Aranha',
    inspiracao: 'Caçadora ágil: múltiplos olhos sensores e patas dorsais',
    bulk: 0.88,
    esguio: true,
    cranio: 'redondo',
    coroa: 'olhos_aranha',
    olhos: 'olhos_compostos',
    cabecas: 1,
    mascara: 'mandibula',
    peito: 'nucleo',
    ombro: 'leve',
    antebraco: 'afunila',
    mao: 'garra',
    aletaBraco: false,
    costas: 'teia_patas',
    perna: 'fina',
    paleta: { placa: '#394052', acento: '#E03E52', junta: '#6E7585', emissivo: '#FF3864' },
  },
  tartaruga: {
    familia: 'tartaruga',
    nome: 'Tartaruga',
    inspiracao: 'Fortaleza móvel: elmo casco e carapaça hexagonal nas costas',
    bulk: 1.18,
    esguio: false,
    cranio: 'redondo',
    coroa: 'casco_elmo',
    olhos: 'visor',
    cabecas: 1,
    mascara: 'liso',
    peito: 'emblema',
    ombro: 'pesado',
    antebraco: 'alarga',
    mao: 'punho',
    aletaBraco: false,
    costas: 'casco_tartaruga',
    perna: 'blindada',
    paleta: { placa: '#3C7A57', acento: '#D9A74A', junta: '#6E7872', emissivo: '#6BFFB8' },
  },
  dragao: {
    familia: 'dragao',
    nome: 'Dragão',
    inspiracao: 'Fera lendária: chifres dracônicos, focinho e grandes asas',
    bulk: 1.06,
    esguio: false,
    cranio: 'alongado',
    coroa: 'chifres_dragao',
    olhos: 'olhos_duplos',
    cabecas: 1,
    mascara: 'focinho',
    peito: 'v',
    ombro: 'espinhos',
    antebraco: 'alarga',
    mao: 'garra',
    aletaBraco: true,
    costas: 'asas_dragao',
    perna: 'esporao',
    paleta: { placa: '#C9382B', acento: '#F5C443', junta: '#726C70', emissivo: '#FFB703' },
  },
  ninja: {
    familia: 'ninja',
    nome: 'Ninja',
    inspiracao: 'Infiltrador veloz: faixa frontal, fenda precisa e cachecol',
    bulk: 0.84,
    esguio: true,
    cranio: 'achatado',
    coroa: 'faixa_ninja',
    olhos: 'fenda',
    cabecas: 1,
    mascara: 'liso',
    peito: 'v',
    ombro: 'leve',
    antebraco: 'afunila',
    mao: 'luva',
    aletaBraco: true,
    costas: 'cachecol_ninja',
    perna: 'fina',
    paleta: { placa: '#2A3548', acento: '#E63946', junta: '#687387', emissivo: '#38E8FF' },
  },
};

export function motif(familia: VisualFamily): MotifTraits {
  return MOTIFS[familia];
}
