// Máquina de estados pura para animação de desmontagem (Dismantle / Drop) de peças do robô.
// Permite destacar cada parte individualmente (via UI ou clique 3D) até expor 100% do esqueleto Tinpet,
// além de disparar a ejeção visual no evento de drop de combate.

import type { SlotId, Vec3 } from '../model/contract.ts';

export const DISMANTLE_PART_IDS = [
  'cabeca',
  'tronco',
  'bracoDireito',
  'bracoEsquerdo',
  'pernaDireita',
  'pernaEsquerda',
  'acessorio',
  'backPod',
  'wings',
  'tail',
] as const;

export type DismantlePartId = (typeof DISMANTLE_PART_IDS)[number];

export const DISMANTLE_PART_LABELS: Readonly<Record<DismantlePartId, string>> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoDireito: 'Braço Dir.',
  bracoEsquerdo: 'Braço Esq.',
  pernaDireita: 'Perna Dir.',
  pernaEsquerda: 'Perna Esq.',
  acessorio: 'Dorso',
  backPod: 'Mochila / Canhão',
  wings: 'Asas',
  tail: 'Cauda',
};

export type DismantlePhase = 'attached' | 'unlocking' | 'ejecting' | 'removed' | 'reattaching';

export interface DismantleEntry {
  readonly id: DismantlePartId;
  phase: DismantlePhase;
  elapsed: number;
  delay: number;
  readonly ejectDir: Vec3;
  readonly spinRate: Vec3;
}

export interface DismantleState {
  readonly entries: Record<DismantlePartId, DismantleEntry>;
}

export interface DismantleEvent {
  readonly type: 'unlock' | 'eject' | 'removed' | 'reattach_start' | 'reattach_done';
  readonly id: DismantlePartId;
}

export interface DismantleVisual {
  readonly posOffset: Vec3;
  readonly rotOffset: Vec3;
  readonly scale: number;
  readonly visible: boolean;
  readonly highlight: number;
}

export interface DismantleSnapshot {
  readonly presentIds: readonly DismantlePartId[];
  readonly removedIds: readonly DismantlePartId[];
  readonly busyIds: readonly DismantlePartId[];
  readonly skeletonExposurePct: number;
  readonly isBareSkeleton: boolean;
  readonly phases: Readonly<Record<DismantlePartId, DismantlePhase>>;
}

export const DISMANTLE_UNLOCK_DURATION = 0.18;
export const DISMANTLE_EJECT_DURATION = 0.52;
export const DISMANTLE_REATTACH_DURATION = 0.34;

/** Ordem cinematográfica para "Desmontar tudo": anexos -> armas/braços -> pernas -> cabeça -> tronco. */
const SEQUENTIAL_DISMANTLE_ORDER: readonly DismantlePartId[] = [
  'wings',
  'backPod',
  'acessorio',
  'tail',
  'bracoDireito',
  'bracoEsquerdo',
  'pernaDireita',
  'pernaEsquerda',
  'cabeca',
  'tronco',
];

/** Ordem inversa para "Remontar tudo": tronco -> cabeça -> pernas -> braços -> anexos. */
const SEQUENTIAL_REATTACH_ORDER: readonly DismantlePartId[] = [...SEQUENTIAL_DISMANTLE_ORDER].reverse();

const EJECT_VECTORS: Readonly<Record<DismantlePartId, { readonly dir: Vec3; readonly spin: Vec3 }>> = {
  cabeca: { dir: [0.06, 0.92, 0.24], spin: [-1.4, 2.2, 0.9] },
  tronco: { dir: [0, 0.32, 0.88], spin: [-1.1, 0.6, 0.5] },
  bracoDireito: { dir: [-0.92, 0.26, 0.18], spin: [1.3, -1.8, 2.6] },
  bracoEsquerdo: { dir: [0.92, 0.26, 0.18], spin: [1.3, 1.8, -2.6] },
  pernaDireita: { dir: [-0.74, 0.14, 0.36], spin: [-1.6, -1.2, 2.0] },
  pernaEsquerda: { dir: [0.74, 0.14, 0.36], spin: [-1.6, 1.2, -2.0] },
  acessorio: { dir: [0.05, 0.44, -0.88], spin: [2.1, 0.9, -0.7] },
  backPod: { dir: [-0.08, 0.48, -0.88], spin: [2.2, -0.8, 0.8] },
  wings: { dir: [0, 0.56, -0.84], spin: [1.5, 0.4, 1.4] },
  tail: { dir: [0, 0.18, -0.94], spin: [2.6, 1.1, -0.9] },
};

export function createDismantleState(): DismantleState {
  const entries = {} as Record<DismantlePartId, DismantleEntry>;
  for (const id of DISMANTLE_PART_IDS) {
    const vec = EJECT_VECTORS[id];
    entries[id] = {
      id,
      phase: 'attached',
      elapsed: 0,
      delay: 0,
      ejectDir: vec.dir,
      spinRate: vec.spin,
    };
  }
  return { entries };
}

export function resetDismantleState(state: DismantleState): void {
  for (const id of DISMANTLE_PART_IDS) {
    const e = state.entries[id];
    e.phase = 'attached';
    e.elapsed = 0;
    e.delay = 0;
  }
}

export function isDismantleSlot(id: DismantlePartId): id is SlotId {
  return (
    id === 'cabeca' ||
    id === 'tronco' ||
    id === 'bracoDireito' ||
    id === 'bracoEsquerdo' ||
    id === 'pernaDireita' ||
    id === 'pernaEsquerda' ||
    id === 'acessorio'
  );
}

/** Inicia a desmontagem de uma parte (com delay opcional para cascata). */
export function detachPart(state: DismantleState, id: DismantlePartId, delay = 0): boolean {
  const entry = state.entries[id];
  if (!entry) return false;
  if (entry.phase === 'unlocking' || entry.phase === 'ejecting' || entry.phase === 'removed') {
    return false;
  }
  entry.phase = 'unlocking';
  entry.elapsed = 0;
  entry.delay = Math.max(0, delay);
  return true;
}

/** Inicia a remontagem magnética reversa de uma parte desmontada. */
export function reattachPart(state: DismantleState, id: DismantlePartId, delay = 0): boolean {
  const entry = state.entries[id];
  if (!entry) return false;
  if (entry.phase === 'attached' || entry.phase === 'reattaching') {
    return false;
  }
  entry.phase = 'reattaching';
  entry.elapsed = 0;
  entry.delay = Math.max(0, delay);
  return true;
}

/** Alterna entre desmontar e remontar uma parte. */
export function toggleDismantlePart(state: DismantleState, id: DismantlePartId): 'detaching' | 'reattaching' | 'noop' {
  const entry = state.entries[id];
  if (!entry) return 'noop';
  if (entry.phase === 'attached' || entry.phase === 'reattaching') {
    return detachPart(state, id) ? 'detaching' : 'noop';
  }
  return reattachPart(state, id) ? 'reattaching' : 'noop';
}

/** Desmonta todas as peças presentes em cascata sequencial até expor 100% do esqueleto Tinpet. */
export function dismantleAllSequential(
  state: DismantleState,
  presentIds: readonly DismantlePartId[] = DISMANTLE_PART_IDS,
  staggerSec = 0.095,
): number {
  const presentSet = new Set(presentIds);
  let count = 0;
  for (const id of SEQUENTIAL_DISMANTLE_ORDER) {
    if (!presentSet.has(id)) continue;
    const entry = state.entries[id];
    if (entry.phase === 'attached' || entry.phase === 'reattaching') {
      detachPart(state, id, count * staggerSec);
      count += 1;
    }
  }
  return count;
}

/** Remonta todas as peças removidas em ordem estrutural (tronco -> cabeça -> membros -> anexos). */
export function reattachAllSequential(
  state: DismantleState,
  presentIds: readonly DismantlePartId[] = DISMANTLE_PART_IDS,
  staggerSec = 0.075,
): number {
  const presentSet = new Set(presentIds);
  let count = 0;
  for (const id of SEQUENTIAL_REATTACH_ORDER) {
    if (!presentSet.has(id)) continue;
    const entry = state.entries[id];
    if (entry.phase !== 'attached') {
      reattachPart(state, id, count * staggerSec);
      count += 1;
    }
  }
  return count;
}

/** Avança a simulação de desmontagem/remontagem e retorna eventos disparados no frame. */
export function stepDismantle(state: DismantleState, dt: number): DismantleEvent[] {
  const step = Math.max(0, Math.min(0.1, dt));
  const events: DismantleEvent[] = [];

  for (const id of DISMANTLE_PART_IDS) {
    const entry = state.entries[id];
    if (entry.phase === 'attached' || entry.phase === 'removed') continue;

    if (entry.delay > 0) {
      const prevDelay = entry.delay;
      entry.delay = Math.max(0, entry.delay - step);
      if (entry.delay > 0) continue;
      // Acabou o atraso de cascata: dispara o evento inicial da fase!
      if (prevDelay > 0) {
        if (entry.phase === 'unlocking') events.push({ type: 'unlock', id });
        else if (entry.phase === 'reattaching') events.push({ type: 'reattach_start', id });
      }
      continue;
    }

    if (entry.elapsed === 0) {
      if (entry.phase === 'unlocking') events.push({ type: 'unlock', id });
      else if (entry.phase === 'reattaching') events.push({ type: 'reattach_start', id });
    }

    entry.elapsed += step;

    if (entry.phase === 'unlocking' && entry.elapsed >= DISMANTLE_UNLOCK_DURATION) {
      entry.phase = 'ejecting';
      entry.elapsed = 0;
      events.push({ type: 'eject', id });
    } else if (entry.phase === 'ejecting' && entry.elapsed >= DISMANTLE_EJECT_DURATION) {
      entry.phase = 'removed';
      entry.elapsed = 0;
      events.push({ type: 'removed', id });
    } else if (entry.phase === 'reattaching' && entry.elapsed >= DISMANTLE_REATTACH_DURATION) {
      entry.phase = 'attached';
      entry.elapsed = 0;
      events.push({ type: 'reattach_done', id });
    }
  }

  return events;
}

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.65;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

/** Calcula deslocamento, rotação, escala e visibilidade procedural da peça no frame atual. */
export function sampleDismantleVisual(state: DismantleState, id: DismantlePartId): DismantleVisual {
  const entry = state.entries[id];
  if (!entry || entry.phase === 'attached') {
    return { posOffset: [0, 0, 0], rotOffset: [0, 0, 0], scale: 1, visible: true, highlight: 0 };
  }
  if (entry.phase === 'removed') {
    return { posOffset: [0, 0, 0], rotOffset: [0, 0, 0], scale: 0.001, visible: false, highlight: 0 };
  }

  const [dx, dy, dz] = entry.ejectDir;
  const [sx, sy, sz] = entry.spinRate;

  if (entry.phase === 'unlocking') {
    if (entry.delay > 0) {
      return { posOffset: [0, 0, 0], rotOffset: [0, 0, 0], scale: 1, visible: true, highlight: 0 };
    }
    const u = Math.min(1, entry.elapsed / DISMANTLE_UNLOCK_DURATION);
    // Vibração mecânica de destrave + leve afastamento pneumático
    const jitter = Math.sin(u * Math.PI * 10) * 0.012 * (1 - u * 0.4);
    const pop = easeOutCubic(u) * 0.085;
    return {
      posOffset: [dx * pop + jitter, dy * pop + Math.abs(jitter) * 0.5, dz * pop - jitter * 0.6],
      rotOffset: [sx * 0.03 * u, sy * 0.03 * u, sz * 0.04 * u],
      scale: 1 + Math.sin(u * Math.PI) * 0.035,
      visible: true,
      highlight: Math.sin(u * Math.PI),
    };
  }

  if (entry.phase === 'ejecting') {
    const u = Math.min(1, entry.elapsed / DISMANTLE_EJECT_DURATION);
    const travel = 0.085 + easeOutCubic(u) * 1.18;
    // Arco parabólico com gravidade leve para sensação física real
    const gravityDrop = -0.36 * u * u;
    const spinT = easeInOutQuad(u) * 1.45;
    // Mantém tamanho cheio por 65% do voo e encolhe rápido no final ao desaparecer
    const scale = u < 0.65 ? 1 : Math.max(0.02, 1 - easeInOutQuad((u - 0.65) / 0.35));
    return {
      posOffset: [dx * travel, dy * travel + gravityDrop, dz * travel],
      rotOffset: [sx * spinT, sy * spinT, sz * spinT],
      scale,
      visible: scale > 0.03,
      highlight: Math.max(0, 1 - u * 2.2),
    };
  }

  // reattaching
  if (entry.delay > 0) {
    return { posOffset: [0, 0, 0], rotOffset: [0, 0, 0], scale: 0.001, visible: false, highlight: 0 };
  }
  const u = Math.min(1, entry.elapsed / DISMANTLE_REATTACH_DURATION);
  const inv = 1 - easeOutBack(u);
  const dist = Math.max(0, inv) * 0.82;
  const spinT = Math.max(0, 1 - easeOutCubic(u)) * 0.9;
  const scale = Math.min(1.04, Math.max(0.18, easeOutCubic(Math.min(1, u * 1.45))));
  return {
    posOffset: [dx * dist, dy * dist, dz * dist],
    rotOffset: [sx * spinT, sy * spinT, sz * spinT],
    scale,
    visible: true,
    highlight: u > 0.78 ? (1 - (u - 0.78) / 0.22) : 0.25,
  };
}

/** Verifica se pelo menos uma peça está desmontada ou em transição (para revelar o esqueleto Tinpet). */
export function hasAnyDismantledPart(state: DismantleState): boolean {
  for (const id of DISMANTLE_PART_IDS) {
    if (state.entries[id].phase !== 'attached') return true;
  }
  return false;
}

/** Gera um snapshot imutável para HUD/painel com % do esqueleto exposto. */
export function getDismantleSnapshot(
  state: DismantleState,
  presentIds: readonly DismantlePartId[] = DISMANTLE_PART_IDS,
): DismantleSnapshot {
  const uniquePresent: DismantlePartId[] = [];
  const seen = new Set<DismantlePartId>();
  for (const id of presentIds) {
    if (!seen.has(id)) {
      seen.add(id);
      uniquePresent.push(id);
    }
  }
  const removedIds: DismantlePartId[] = [];
  const busyIds: DismantlePartId[] = [];
  const phases = {} as Record<DismantlePartId, DismantlePhase>;

  for (const id of DISMANTLE_PART_IDS) {
    phases[id] = state.entries[id].phase;
  }

  let exposedWeight = 0;
  for (const id of uniquePresent) {
    const phase = state.entries[id].phase;
    if (phase === 'removed') {
      removedIds.push(id);
      exposedWeight += 1;
    } else if (phase === 'unlocking' || phase === 'ejecting' || phase === 'reattaching') {
      busyIds.push(id);
      exposedWeight += phase === 'ejecting' ? 0.65 : 0.25;
    }
  }

  const total = Math.max(1, uniquePresent.length);
  const skeletonExposurePct = Math.round(Math.min(100, Math.max(0, (exposedWeight / total) * 100)));
  const isBareSkeleton = uniquePresent.length > 0 && removedIds.length === uniquePresent.length;

  return {
    presentIds: uniquePresent,
    removedIds,
    busyIds,
    skeletonExposurePct,
    isBareSkeleton,
    phases,
  };
}
