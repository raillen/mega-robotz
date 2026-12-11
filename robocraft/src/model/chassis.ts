// Chassi base no estilo Tinpet: uma armação fixa com 7 encaixes nomeados.
// Toda peça é construída no espaço local do seu encaixe, na convenção do lado ESQUERDO
// (+X aponta para fora do corpo). Peças do lado direito são espelhadas em X.

import type { Bounds, ChassisId, SlotId, Vec3 } from './contract.ts';

/** Altura total do robô de referência, em metros. */
export const ROBOT_HEIGHT = 1.8;

export interface ChassisSpec {
  readonly id: ChassisId;
  readonly label: string;
  /** Posição de cada encaixe no espaço do robô (Y para cima, robô olhando para +Z). */
  readonly sockets: Readonly<Record<SlotId, Vec3>>;
  /** Escala aplicada à largura (X) e à profundidade (Z) das peças. */
  readonly bulk: readonly [number, number];
}

const LARGA_SOCKETS: Record<SlotId, Vec3> = {
  cabeca: [0, 1.49, 0],
  tronco: [0, 0.98, 0],
  bracoDireito: [-0.25, 1.4, 0],
  bracoEsquerdo: [0.25, 1.4, 0],
  pernaDireita: [-0.1, 0.95, 0],
  pernaEsquerda: [0.1, 0.95, 0],
  // Colado nas costas do tronco (o fundo do peito fica em z = -0,135): a mochila encosta, sem vão.
  acessorio: [0, 1.3, -0.14],
};

function scaleSockets(sockets: Record<SlotId, Vec3>, sx: number, sz: number): Record<SlotId, Vec3> {
  const out = {} as Record<SlotId, Vec3>;
  for (const key of Object.keys(sockets) as SlotId[]) {
    const p = sockets[key];
    out[key] = [p[0] * sx, p[1], p[2] * sz];
  }
  return out;
}

export const CHASSIS: Readonly<Record<ChassisId, ChassisSpec>> = {
  larga: { id: 'larga', label: 'Armação larga', sockets: LARGA_SOCKETS, bulk: [1, 1] },
  esguia: {
    id: 'esguia',
    label: 'Armação esguia',
    sockets: scaleSockets(LARGA_SOCKETS, 0.85, 0.9),
    bulk: [0.85, 0.9],
  },
};

/** Lado de cada encaixe. "centro" não espelha. */
export function slotSide(slot: SlotId): 'esquerda' | 'direita' | 'centro' {
  if (slot === 'bracoDireito' || slot === 'pernaDireita') return 'direita';
  if (slot === 'bracoEsquerdo' || slot === 'pernaEsquerda') return 'esquerda';
  return 'centro';
}

/**
 * Envelope de cada encaixe no espaço local, convenção do lado esquerdo e armação larga.
 * Uma peça não pode sair do envelope: é isso que garante que qualquer peça encaixa em qualquer robô.
 */
const ENVELOPES_LEFT: Record<SlotId, Bounds> = {
  // A cabeça ganha espaço acima de 0,31 m para a coroa (chifre, pinças, orelhas, crista) e na frente para bico e focinho.
  cabeca: { min: [-0.16, 0, -0.18], max: [0.16, 0.44, 0.22] },
  tronco: { min: [-0.18, 0, -0.14], max: [0.18, 0.5, 0.15] },
  // Acima do ombro sobra espaço para ombreira pesada e espinhos: em X o braço já está longe da cabeça.
  bracoDireito: { min: [-0.06, -1.1, -0.14], max: [0.14, 0.14, 0.22] },
  bracoEsquerdo: { min: [-0.06, -1.1, -0.14], max: [0.14, 0.14, 0.22] },
  // Coxa e canela mais grossas (versão 3 do gerador): a perna vai até 0,09 para fora, ainda longe do braço.
  pernaDireita: { min: [-0.085, -0.95, -0.13], max: [0.09, 0.02, 0.2] },
  pernaEsquerda: { min: [-0.085, -0.95, -0.13], max: [0.09, 0.02, 0.2] },
  // As costas ficam atrás de tudo (z < -0,16 no robô), então podem descer e ir para trás: cauda, capa, asas.
  acessorio: { min: [-0.3, -0.9, -0.48], max: [0.3, 0.18, 0] },
};

/** Envelope local já espelhado para o lado do encaixe e escalado pela armação. */
export function slotEnvelope(slot: SlotId, chassis: ChassisSpec): Bounds {
  const base = ENVELOPES_LEFT[slot];
  const [sx, sz] = chassis.bulk;
  const min: Vec3 = [base.min[0] * sx, base.min[1], base.min[2] * sz];
  const max: Vec3 = [base.max[0] * sx, base.max[1], base.max[2] * sz];
  if (slotSide(slot) === 'direita') {
    return { min: [-max[0], min[1], min[2]], max: [-min[0], max[1], max[2]] };
  }
  return { min, max };
}

/** Envelope no espaço do robô. */
export function slotEnvelopeWorld(slot: SlotId, chassis: ChassisSpec): Bounds {
  const local = slotEnvelope(slot, chassis);
  const s = chassis.sockets[slot];
  return {
    min: [local.min[0] + s[0], local.min[1] + s[1], local.min[2] + s[2]],
    max: [local.max[0] + s[0], local.max[1] + s[1], local.max[2] + s[2]],
  };
}

/**
 * Altura da cabeça (do pescoço ao topo do crânio), usada na regra de proporção: o robô padrão tem 5,5 a 6 cabeças; com as proporções livres vai de 3 a 8.
 * Chifre, orelhas e crista ficam acima dessa linha e não entram na conta, como nos heróis de tokusatsu.
 */
export const HEAD_HEIGHT = 0.31;

export function headHeight(): number {
  return HEAD_HEIGHT;
}

export function boundsOverlap(a: Bounds, b: Bounds, epsilon = 1e-6): boolean {
  for (let i = 0; i < 3; i += 1) {
    const aMin = a.min[i] ?? 0;
    const aMax = a.max[i] ?? 0;
    const bMin = b.min[i] ?? 0;
    const bMax = b.max[i] ?? 0;
    if (aMax <= bMin + epsilon || bMax <= aMin + epsilon) return false;
  }
  return true;
}

export function boundsInside(inner: Bounds, outer: Bounds, epsilon = 1e-4): boolean {
  for (let i = 0; i < 3; i += 1) {
    if ((inner.min[i] ?? 0) < (outer.min[i] ?? 0) - epsilon) return false;
    if ((inner.max[i] ?? 0) > (outer.max[i] ?? 0) + epsilon) return false;
  }
  return true;
}
