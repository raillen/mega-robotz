// Arquitetura headless do Sistema de Bateria e Consumo de Energia para o HUD Técnico.
// 100% puro e determinístico (sem DOM, sem Three.js, sem Math.random).
// Calcula capacidade da bateria (Wh), potência nominal do reator (W), consumo por subsistema
// (Chassi, Locomoção, Armas, Cabeça/Sensores, Dorso/Propulsão e Sistemas VFX), autonomia estimada,
// taxa de recarga, temperatura operacional e classificação de eficiência.

import type { Appearance } from './appearance.ts';
import { findModel } from './catalog.ts';
import type { ChassisId, PartRecipe, Rarity, SlotId } from './contract.ts';
import {
  effectiveArmMode,
  effectiveLegLocomotion,
  type ArmMode,
  type ArmorTier,
  type BackPodType,
  type LegLocomotion,
  type WingType,
} from './customization.ts';

export type EnergyEfficiencyTier = 'otima' | 'estavel' | 'alerta' | 'critica';
export type EnergySubsystemId = 'chassi' | 'locomocao' | 'armas' | 'cabeca' | 'dorso' | 'vfx';

export interface EnergySubsystemBreakdown {
  readonly id: EnergySubsystemId;
  readonly nome: string;
  readonly consumoW: number;
  readonly percentual: number;
  readonly detalhe: string;
}

export interface RobotEnergyStats {
  /** Capacidade total do banco de baterias (Wh). */
  readonly capacidadeWh: number;
  /** Potência contínua nominal do barramento/reator (W). */
  readonly potenciaMaxW: number;
  /** Consumo total ativo em operação/combate (W). */
  readonly consumoTotalW: number;
  /** Consumo em modo de espera / parado (W). */
  readonly consumoBaseW: number;
  /** Taxa de recarga regenerativa em repouso (W). */
  readonly taxaRecargaW: number;
  /** Uso do barramento de potência (% da potência nominal; >100% = sobrecarga energética). */
  readonly cargaUtilPct: number;
  /** Margem de reserva operacional da bateria (0..100%). */
  readonly reservaPct: number;
  /** Autonomia estimada em operação contínua (minutos). */
  readonly autonomiaMinutos: number;
  /** Temperatura térmica estimada do núcleo/células (°C). */
  readonly temperaturaC: number;
  /** Verdadeiro quando o consumo excede a potência contínua nominal do reator. */
  readonly sobrecarga: boolean;
  readonly eficiencia: EnergyEfficiencyTier;
  readonly eficienciaLabel: string;
  readonly subsistemas: readonly EnergySubsystemBreakdown[];
}

export interface EnergyComputationInput {
  readonly chassi: ChassisId;
  readonly pecas: Readonly<Record<SlotId, PartRecipe>>;
  readonly appearance: Appearance;
  readonly pesoTotalKg?: number;
  readonly sobrecargaPeso?: boolean;
}

const RARITY_CAPACITY_BONUS: Readonly<Record<Rarity, number>> = {
  comum: 0,
  avancada: 14,
  rara: 28,
  epica: 46,
  lendaria: 68,
};

const ARMOR_CAPACITY_WH: Readonly<Record<ArmorTier, number>> = {
  leve: -18,
  padrao: 0,
  reforcada: 34,
  pesada: 62,
};

const ARMOR_DRAW_W: Readonly<Record<ArmorTier, number>> = {
  leve: 32,
  padrao: 44,
  reforcada: 58,
  pesada: 76,
};

const LOCOMOTION_DRAW_W: Readonly<Record<LegLocomotion, number>> = {
  padrao: 62,
  bipede: 62,
  ave_reversa: 66,
  quadrupede: 84,
  aranha: 98,
  centopeia: 112,
  centauro: 96,
  rodas: 54,
  monoroda: 50,
  esteira: 92,
  foguete: 165,
  hidrojato: 128,
  flutuante: 148,
  anel_orbital: 158,
  espiral_energia: 166,
  pods_flutuantes: 152,
  tentaculos: 88,
  cauda_cobra: 74,
  sereia: 92,
  mola: 46,
};

const ARM_MODE_DRAW_W: Readonly<Record<ArmMode, number>> = {
  padrao: 36,
  membro: 18,
  escudo: 22,
  pata: 24,
  asa: 38,
  pedipalpo: 26,
  pinca: 32,
  lamina: 34,
  martelo: 46,
  broca: 68,
  serra: 64,
  canhao: 94,
  bazooka: 108,
};

const WING_DRAW_W: Readonly<Record<WingType, number>> = {
  padrao: 0,
  nenhuma: 0,
  penas: 28,
  membrana: 34,
  inseto: 46,
  elitro: 42,
  jato: 118,
};

const BACK_POD_DRAW_W: Readonly<Record<BackPodType, number>> = {
  padrao: 16,
  nenhum: 0,
  mochila: 14,
  capa: 8,
  tanque: 22,
  radar: 42,
  propulsor: 104,
  canhao_dorsal: 92,
};

function catalogWeaponDraw(modelo: string): number {
  const m = findModel(modelo);
  if (!m) return 28;
  switch (m.categoria) {
    case 'optico':
      return 86;
    case 'explosivo':
      return 82;
    case 'canhao':
      return 78;
    case 'cone':
      return 74;
    case 'rajada':
      return 64;
    case 'tiro':
      return 52;
    case 'suporte':
      return 68;
    case 'impacto':
      return 44;
    case 'lamina':
      return 38;
    case 'defesa':
      return 34;
    default:
      return 24;
  }
}

function efficiencyFor(loadPct: number, sobrecargaPeso: boolean): { tier: EnergyEfficiencyTier; label: string } {
  if (loadPct > 100) return { tier: 'critica', label: 'Sobrecarga' };
  if (loadPct >= 82 || sobrecargaPeso) return { tier: 'alerta', label: 'Alto consumo' };
  if (loadPct >= 58) return { tier: 'estavel', label: 'Estável' };
  return { tier: 'otima', label: 'Ótima' };
}

/** Calcula as estatísticas completas de bateria e consumo de energia para o HUD Técnico. */
export function computeRobotEnergy(input: EnergyComputationInput): RobotEnergyStats {
  const { chassi, pecas, appearance } = input;
  const custom = appearance.personalizacao;
  const p = appearance.proporcoes;
  const vfx = appearance.vfx;

  const torsoRarity = pecas.tronco.raridade;
  const backRarity = pecas.acessorio.raridade;
  const volumeScale = Math.max(0.65, Math.min(2.1, p.altura * p.tronco * custom.tronco.largura * custom.tronco.profundidade));

  // Capacidade do banco de baterias (Wh)
  const baseWh = chassi === 'larga' ? 280 : 225;
  const podBonusWh =
    custom.dorso.tipo === 'tanque'
      ? 95
      : custom.dorso.tipo === 'mochila'
        ? 55
        : custom.dorso.tipo === 'propulsor'
          ? 35
          : 0;
  const capacidadeWh = Math.max(
    140,
    Math.round(
      baseWh * (0.76 + 0.24 * volumeScale) +
        ARMOR_CAPACITY_WH[custom.tronco.blindagem] +
        RARITY_CAPACITY_BONUS[torsoRarity] +
        Math.round(RARITY_CAPACITY_BONUS[backRarity] * 0.5) +
        podBonusWh,
    ),
  );

  // Potência nominal contínua do barramento (W)
  const potenciaMaxW = Math.max(
    320,
    Math.round(
      (chassi === 'larga' ? 540 : 465) +
        RARITY_CAPACITY_BONUS[torsoRarity] * 1.45 +
        (custom.dorso.tipo === 'tanque' ? 85 : custom.dorso.tipo === 'mochila' ? 45 : 0) +
        (custom.tronco.blindagem === 'pesada' ? 40 : custom.tronco.blindagem === 'reforcada' ? 20 : 0),
    ),
  );

  // 1. Chassi & Núcleo
  const brokenPenaltyW = appearance.pecasQuebradas.length * 18;
  const chassiW = Math.round(
    (ARMOR_DRAW_W[custom.tronco.blindagem] + (chassi === 'larga' ? 18 : 10)) * (0.85 + 0.15 * p.altura) +
      brokenPenaltyW,
  );

  // 2. Locomoção
  const loc = effectiveLegLocomotion(custom);
  const weightPenaltyW = input.pesoTotalKg ? Math.max(0, Math.round((input.pesoTotalKg - 70) * 0.35)) : 0;
  const overloadLocW = input.sobrecargaPeso ? 32 : 0;
  const locomocaoW = Math.round(LOCOMOTION_DRAW_W[loc] * (0.85 + 0.15 * p.pernas) + weightPenaltyW + overloadLocW);

  // 3. Armas (braço direito + braço esquerdo + canhão dorsal/armas de cabeça/dorso)
  const rightMode = effectiveArmMode(custom, 'bracoDireito');
  const leftMode = effectiveArmMode(custom, 'bracoEsquerdo');
  const rightArmW =
    rightMode === 'padrao' ? catalogWeaponDraw(pecas.bracoDireito.modelo) : ARM_MODE_DRAW_W[rightMode];
  const leftArmW =
    leftMode === 'padrao' ? catalogWeaponDraw(pecas.bracoEsquerdo.modelo) : ARM_MODE_DRAW_W[leftMode];
  const headModel = findModel(pecas.cabeca.modelo);
  const backModel = findModel(pecas.acessorio.modelo);
  const headWeaponW =
    headModel && (headModel.categoria === 'explosivo' || headModel.categoria === 'optico' || headModel.categoria === 'suporte')
      ? Math.round(catalogWeaponDraw(headModel.id) * 0.72)
      : 0;
  const backWeaponW =
    custom.dorso.tipo === 'canhao_dorsal'
      ? 68
      : backModel &&
          (backModel.categoria === 'canhao' ||
            backModel.categoria === 'explosivo' ||
            backModel.categoria === 'optico' ||
            backModel.categoria === 'suporte')
        ? Math.round(catalogWeaponDraw(backModel.id) * 0.65)
        : 0;
  const armasW = Math.round(rightArmW + leftArmW + headWeaponW + backWeaponW);

  // 4. Cabeça & Sensores
  const eyeCountNum = custom.cabeca.olhosQtd === 'padrao' ? 2 : Number.parseInt(custom.cabeca.olhosQtd, 10) || 2;
  const sensorBonus =
    (custom.cabeca.orelha === 'antena' ? 14 : 0) +
    (custom.cabeca.olhosForma === 'visor' ? 16 : custom.cabeca.olhosForma === 'composto' ? 12 : 6) +
    eyeCountNum * 3;
  const cabecaW = Math.round(24 + sensorBonus);

  // 5. Dorso, Asas & Cauda
  const tailDraw =
    custom.cauda.tipo === 'nenhuma' || custom.cauda.tipo === 'padrao'
      ? 0
      : custom.cauda.tipo === 'escorpiao' || custom.cauda.tipo === 'lamina'
        ? 26
        : 14;
  const dorsoW = Math.round(BACK_POD_DRAW_W[custom.dorso.tipo] + WING_DRAW_W[custom.asas.tipo] + tailDraw);

  // 6. Sistemas VFX (emissores de plasma/partículas ativos)
  const vfxIntensityAvg = (vfx.jatos.intensidade + vfx.armas.intensidade + vfx.passos.intensidade) / 3;
  const customStyleCount =
    (vfx.jatos.estilo !== 'padrao' ? 1 : 0) +
    (vfx.armas.estilo !== 'padrao' ? 1 : 0) +
    (vfx.passos.estilo !== 'padrao' ? 1 : 0);
  const vfxW = Math.round(14 * vfxIntensityAvg + customStyleCount * 5);

  const consumoTotalW = Math.max(1, chassiW + locomocaoW + armasW + cabecaW + dorsoW + vfxW);
  const consumoBaseW = Math.max(25, Math.round(chassiW * 0.55 + cabecaW * 0.8 + vfxW * 0.5));
  const taxaRecargaW = Math.max(
    45,
    Math.round(
      (chassi === 'larga' ? 92 : 84) +
        (custom.dorso.tipo === 'tanque' ? 32 : custom.dorso.tipo === 'mochila' ? 18 : 0) +
        (backModel?.categoria === 'suporte' || headModel?.categoria === 'suporte' ? 28 : 0),
    ),
  );

  const cargaUtilPct = Math.min(180, Math.round((consumoTotalW / potenciaMaxW) * 100));
  const reservaPct = Math.max(0, Math.min(100, Math.round(100 - cargaUtilPct * 0.72)));
  const autonomiaMinutos = Math.round(((capacidadeWh / consumoTotalW) * 60) * 10) / 10;
  const temperaturaC = Math.min(98, Math.max(32, Math.round(33 + (consumoTotalW / potenciaMaxW) * 44 + brokenPenaltyW * 0.25)));
  const sobrecarga = consumoTotalW > potenciaMaxW;
  const eff = efficiencyFor(cargaUtilPct, Boolean(input.sobrecargaPeso));

  const pct = (w: number): number => Math.round((w / consumoTotalW) * 100);
  const subsistemas: EnergySubsystemBreakdown[] = [
    {
      id: 'chassi',
      nome: 'Chassi & Núcleo',
      consumoW: chassiW,
      percentual: pct(chassiW),
      detalhe:
        appearance.pecasQuebradas.length > 0
          ? `Blindagem ${custom.tronco.blindagem} (+fuga em ${appearance.pecasQuebradas.length} peça(s))`
          : `Blindagem ${custom.tronco.blindagem} · armação ${chassi}`,
    },
    {
      id: 'locomocao',
      nome: 'Locomoção',
      consumoW: locomocaoW,
      percentual: pct(locomocaoW),
      detalhe: input.sobrecargaPeso ? `${loc.replace(/_/g, ' ')} (sobrecarga de peso)` : loc.replace(/_/g, ' '),
    },
    {
      id: 'armas',
      nome: 'Arsenal & Armas',
      consumoW: armasW,
      percentual: pct(armasW),
      detalhe:
        headWeaponW + backWeaponW > 0
          ? 'Braços + módulo ofensivo de cabeça/dorso'
          : `${rightMode} / ${leftMode}`,
    },
    {
      id: 'cabeca',
      nome: 'Cabeça & Sensores',
      consumoW: cabecaW,
      percentual: pct(cabecaW),
      detalhe: `${eyeCountNum} olho(s) · visor ${custom.cabeca.olhosForma}`,
    },
    {
      id: 'dorso',
      nome: 'Dorso, Asas & Cauda',
      consumoW: dorsoW,
      percentual: pct(dorsoW),
      detalhe:
        dorsoW > 0
          ? [
              custom.dorso.tipo !== 'nenhum' && custom.dorso.tipo !== 'padrao' ? custom.dorso.tipo : null,
              custom.asas.tipo !== 'nenhuma' && custom.asas.tipo !== 'padrao' ? `asas ${custom.asas.tipo}` : null,
              custom.cauda.tipo !== 'nenhuma' && custom.cauda.tipo !== 'padrao' ? `cauda ${custom.cauda.tipo}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Módulo dorsal padrão'
          : 'Sem propulsor/asa auxiliar',
    },
    {
      id: 'vfx',
      nome: 'Emissores & VFX',
      consumoW: vfxW,
      percentual: pct(vfxW),
      detalhe: `Jatos ${Math.round(vfx.jatos.intensidade * 100)}% · Armas ${Math.round(vfx.armas.intensidade * 100)}% · Passos ${Math.round(vfx.passos.intensidade * 100)}%`,
    },
  ];

  return {
    capacidadeWh,
    potenciaMaxW,
    consumoTotalW,
    consumoBaseW,
    taxaRecargaW,
    cargaUtilPct,
    reservaPct,
    autonomiaMinutos,
    temperaturaC,
    sobrecarga,
    eficiencia: eff.tier,
    eficienciaLabel: eff.label,
    subsistemas,
  };
}
