// Famílias de arma no estilo Medabots, adaptadas ao grid 12×12 com distância de Chebyshev.
// Fonte: doc "Robôs modulares", seção "Tipos de arma (estilo Medabots) adaptados ao grid".

import type { MountMode, SlotId, WeaponCategory } from './contract.ts';

export interface WeaponCategorySpec {
  readonly id: WeaponCategory;
  readonly label: string;
  /** Alcance em casas (Chebyshev), como no doc. [0, 0] = sem alcance de ataque. */
  readonly range: readonly [number, number];
  readonly mounts: readonly MountMode[];
  /** Encaixes que aceitam essa família. */
  readonly slots: readonly SlotId[];
  /** Prefixo do ponto nomeado obrigatório. Termina em "_" quando há vários (tubo_missil_1, _2…). */
  readonly requiredPoint: string;
  /** Regra de grid em uma frase, para a interface e para o doc. */
  readonly gridRule: string;
  /** Pista de silhueta: o jogador precisa ler a arma de longe, na câmera isométrica. */
  readonly silhouette: string;
  /** true quando já existe gerador. */
  readonly implemented: boolean;
}

const ARMS: readonly SlotId[] = ['bracoDireito', 'bracoEsquerdo'];

export const WEAPON_SPECS: Readonly<Record<WeaponCategory, WeaponCategorySpec>> = {
  lamina: {
    id: 'lamina',
    label: 'Lâmina',
    range: [1, 2],
    mounts: ['mao', 'antebraco'],
    slots: ARMS,
    requiredPoint: 'ponta_lamina',
    gridRule: 'Espada tem crítico alto; garra dá 2 golpes menores; lança alcança 2 casas.',
    silhouette: 'Lâmina maior que o antebraço.',
    implemented: true,
  },
  impacto: {
    id: 'impacto',
    label: 'Impacto',
    range: [1, 1],
    mounts: ['mao'],
    slots: ARMS,
    requiredPoint: 'ponto_impacto',
    gridRule: 'Ignora escudo e defesa, como o Hammer de Medabots; empurra o alvo 1 casa.',
    silhouette: 'Peso grande na ponta.',
    implemented: false,
  },
  tiro: {
    id: 'tiro',
    label: 'Tiro',
    range: [4, 9],
    mounts: ['mao'],
    slots: ARMS,
    requiredPoint: 'saida_disparo',
    gridRule: 'Rifle é preciso; sniper (6–9) mira 1 turno, tem zona morta e não move e atira.',
    silhouette: 'Cano longo e fino com mira.',
    implemented: true,
  },
  rajada: {
    id: 'rajada',
    label: 'Rajada',
    range: [3, 6],
    mounts: ['antebraco'],
    slots: ARMS,
    requiredPoint: 'saida_disparo',
    gridRule: 'Vários disparos fracos, cada um acerta uma peça sorteada.',
    silhouette: 'Feixe de canos.',
    implemented: false,
  },
  canhao: {
    id: 'canhao',
    label: 'Canhão',
    range: [4, 7],
    mounts: ['antebraco', 'ombro'],
    slots: [...ARMS, 'acessorio'],
    requiredPoint: 'saida_disparo',
    gridRule: 'Área, destrói cobertura, erra de perto.',
    silhouette: 'Cano grosso com recuo.',
    implemented: false,
  },
  explosivo: {
    id: 'explosivo',
    label: 'Explosivo (mísseis)',
    range: [3, 8],
    mounts: ['antebraco', 'cabeca', 'ombro'],
    slots: [...ARMS, 'cabeca', 'acessorio'],
    requiredPoint: 'tubo_missil_',
    gridRule: 'Míssil cai em arco por cima da cobertura, mas precisa de alvo revelado e tem munição curta.',
    silhouette: 'Caixa com grade de tubos.',
    implemented: true,
  },
  optico: {
    id: 'optico',
    label: 'Óptico (laser)',
    range: [5, 9],
    mounts: ['antebraco', 'cabeca', 'ombro'],
    slots: [...ARMS, 'cabeca', 'acessorio'],
    requiredPoint: 'emissor',
    gridRule: 'Em linha reta. Laser carrega 1 turno e dobra o dano; feixe atravessa e acerta tudo na linha.',
    silhouette: 'Lente brilhante com aletas de calor.',
    implemented: true,
  },
  cone: {
    id: 'cone',
    label: 'Cone',
    range: [1, 3],
    mounts: ['mao'],
    slots: ARMS,
    requiredPoint: 'saida_disparo',
    gridRule: 'Cone de até 3 casas. Dano alto de perto; choque atrasa a próxima ação do alvo.',
    silhouette: 'Bocal largo.',
    implemented: false,
  },
  defesa: {
    id: 'defesa',
    label: 'Defesa',
    range: [0, 0],
    mounts: ['antebraco', 'ombro'],
    slots: ['bracoEsquerdo', 'acessorio'],
    requiredPoint: 'centro_escudo',
    gridRule: 'Cada escudo bloqueia uma família: físico para tiro, espelho para óptico, blindagem para explosivo.',
    silhouette: 'Placa grande na frente.',
    implemented: false,
  },
  suporte: {
    id: 'suporte',
    label: 'Suporte',
    range: [0, 0],
    mounts: ['antebraco', 'cabeca', 'ombro'],
    slots: [...ARMS, 'cabeca', 'acessorio'],
    requiredPoint: 'ferramenta',
    gridRule: 'Repara peça, revela o mapa, devolve energia.',
    silhouette: 'Antena, braço com ferramenta.',
    implemented: false,
  },
};

/** Conta quantos pontos obrigatórios a família exige para uma peça. */
export function requiredPointIds(category: WeaponCategory, ammo: number): string[] {
  const spec = WEAPON_SPECS[category];
  if (spec.requiredPoint.endsWith('_')) {
    const out: string[] = [];
    for (let i = 1; i <= ammo; i += 1) out.push(`${spec.requiredPoint}${i}`);
    return out;
  }
  return [spec.requiredPoint];
}
