// Lógica pura de animações de entrada das peças e sistema de partículas 3D (sem Three.js nem DOM).
// Testável diretamente em node:test: garante curvas suaves sem saltos, retorno exato à pose de repouso
// e pool de partículas pré-alocado (zero garbage collection durante a animação).

import type { SlotId, Vec3 } from '../model/contract.ts';

export type AnimationMode = 'none' | 'swap' | 'assemble';

export interface SlotAnimation {
  readonly slot: SlotId;
  /** Atraso inicial em segundos (montagem escalonada). */
  readonly delay: number;
  /** Duração total da entrada em segundos. */
  readonly duration: number;
  /** Deslocamento inicial em espaço do robô, de onde a peça desliza até [0, 0, 0]. */
  readonly startOffset: Vec3;
  /** Escala inicial antes do pop de encaixe (termina sempre em 1). */
  readonly startScale: number;
  /** Rotação inicial sutil em Y (radianos), volta a 0. */
  readonly startRotY: number;
  elapsed: number;
}

export interface SlotTransform {
  readonly offset: Vec3;
  readonly scaleFactor: number;
  readonly rotY: number;
  readonly done: boolean;
}

/** Ordem coreografada de montagem completa: pernas -> tronco -> mochila -> braços -> cabeça (coroa). */
const ASSEMBLE_SPEC: Readonly<Record<SlotId, { delay: number; duration: number; offset: Vec3; rotY: number }>> = {
  pernaDireita: { delay: 0.0, duration: 0.4, offset: [-0.14, -0.22, 0.05], rotY: -0.14 },
  pernaEsquerda: { delay: 0.03, duration: 0.4, offset: [0.14, -0.22, 0.05], rotY: 0.14 },
  tronco: { delay: 0.08, duration: 0.42, offset: [0, 0.28, -0.06], rotY: 0 },
  acessorio: { delay: 0.13, duration: 0.42, offset: [0, 0.06, -0.34], rotY: 0 },
  bracoDireito: { delay: 0.18, duration: 0.44, offset: [-0.36, 0.08, 0.04], rotY: -0.22 },
  bracoEsquerdo: { delay: 0.21, duration: 0.44, offset: [0.36, 0.08, 0.04], rotY: 0.22 },
  cabeca: { delay: 0.26, duration: 0.46, offset: [0, 0.36, 0.04], rotY: 0.18 },
};

/** Direção de encaixe quando o usuário troca apenas 1 ou 2 peças isoladas. */
const SWAP_OFFSET: Readonly<Record<SlotId, Vec3>> = {
  cabeca: [0, 0.28, 0.03],
  tronco: [0, 0.18, 0.06],
  bracoDireito: [-0.28, 0.04, 0.04],
  bracoEsquerdo: [0.28, 0.04, 0.04],
  pernaDireita: [-0.12, -0.18, 0.04],
  pernaEsquerda: [0.12, -0.18, 0.04],
  acessorio: [0, 0.04, -0.28],
};

/**
 * Compara os hashes de cada encaixe antes e depois da troca.
 * - 0 mudanças (ex.: mudou só cor/acabamento/shader): modo 'none' (sem pulo!).
 * - 1 a 2 encaixes mudados (troca de peça ou par de pernas): modo 'swap' (encaixe rápido só nas peças alteradas).
 * - 3+ encaixes mudados (botão Aleatório, família inteira ou abrir receita): modo 'assemble' (montagem coreografada).
 */
export function computeSlotDiff(
  prevHashes: Readonly<Partial<Record<SlotId, string>>>,
  nextHashes: Readonly<Record<SlotId, string>>,
): { readonly mode: AnimationMode; readonly changed: readonly SlotId[] } {
  const prevKeys = Object.keys(prevHashes);
  if (prevKeys.length === 0) return { mode: 'none', changed: [] };
  const changed: SlotId[] = [];
  for (const slot of Object.keys(nextHashes) as SlotId[]) {
    if (prevHashes[slot] !== nextHashes[slot]) changed.push(slot);
  }
  if (changed.length === 0) return { mode: 'none', changed };
  if (changed.length <= 2) return { mode: 'swap', changed };
  return { mode: 'assemble', changed };
}

/** Cria o plano de animação por encaixe a partir do diff detectado. */
export function createSlotAnimations(mode: AnimationMode, changed: readonly SlotId[]): SlotAnimation[] {
  if (mode === 'none' || changed.length === 0) return [];
  if (mode === 'swap') {
    return changed.map((slot, i) => ({
      slot,
      delay: i * 0.04,
      duration: 0.42,
      startOffset: SWAP_OFFSET[slot],
      startScale: 0.72,
      startRotY: slot.includes('Direit') ? -0.16 : slot.includes('Esquerd') ? 0.16 : 0.1,
      elapsed: 0,
    }));
  }
  return changed.map((slot) => {
    const spec = ASSEMBLE_SPEC[slot];
    return {
      slot,
      delay: spec.delay,
      duration: spec.duration,
      startOffset: spec.offset,
      startScale: 0.62,
      startRotY: spec.rotY,
      elapsed: 0,
    };
  });
}

/**
 * Curva suave com leve overshoot mecânico (back-out amortecido):
 * t = 0 -> 0, t ~ 0.72 -> ~1.045 (trava tátil de encaixe), t = 1 -> exatamente 1.
 */
export function easeOutBack(t: number, overshoot = 1.15): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped >= 1) return 1;
  const inv = clamped - 1;
  return 1 + (overshoot + 1) * inv * inv * inv + overshoot * inv * inv;
}

/** Curva exponencial suave sem overshoot (para rotação e posição estável). */
export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/** Avalia a transformação atual de uma peça durante sua entrada. */
export function sampleSlotAnimation(anim: SlotAnimation): SlotTransform {
  if (anim.elapsed <= anim.delay) {
    return {
      offset: anim.startOffset,
      scaleFactor: anim.startScale,
      rotY: anim.startRotY,
      done: false,
    };
  }
  const raw = (anim.elapsed - anim.delay) / Math.max(0.001, anim.duration);
  if (raw >= 1) {
    return { offset: [0, 0, 0], scaleFactor: 1, rotY: 0, done: true };
  }
  const posK = 1 - easeOutBack(raw, 0.85);
  const scaleK = easeOutBack(raw, 1.35);
  const rotK = 1 - easeOutCubic(raw);
  return {
    offset: [anim.startOffset[0] * posK, anim.startOffset[1] * posK, anim.startOffset[2] * posK],
    scaleFactor: anim.startScale + (1 - anim.startScale) * scaleK,
    rotY: anim.startRotY * rotK,
    done: false,
  };
}

/** Avança todas as animações em `dt` segundos e retorna quantas ainda estão ativas. */
export function stepSlotAnimations(animations: SlotAnimation[], dt: number): number {
  const step = Math.max(0, Math.min(0.05, dt));
  let active = 0;
  for (const anim of animations) {
    anim.elapsed += step;
    if (anim.elapsed < anim.delay + anim.duration) active += 1;
  }
  return active;
}

// ---------- Pool de partículas 3D (pré-alocado, zero alocações por frame) ----------

export interface BurstOptions {
  readonly origin: Vec3;
  readonly count: number;
  readonly spread: number;
  readonly speedMin: number;
  readonly speedMax: number;
  readonly primaryRgb: readonly [number, number, number];
  readonly secondaryRgb: readonly [number, number, number];
  readonly upwardBias?: number;
}

export interface ConeBurstOptions {
  readonly origin: Vec3;
  readonly direction: Vec3;
  readonly count: number;
  readonly halfAngleRad: number;
  readonly speedMin: number;
  readonly speedMax: number;
  readonly primaryRgb: readonly [number, number, number];
  readonly secondaryRgb: readonly [number, number, number];
  readonly sizeScale?: number;
}

export interface AuraBurstOptions {
  readonly origin: Vec3;
  readonly radius: number;
  readonly count: number;
  readonly riseSpeed: number;
  readonly expandSpeed: number;
  readonly primaryRgb: readonly [number, number, number];
  readonly secondaryRgb: readonly [number, number, number];
}

export class ParticlePool {
  readonly capacity: number;
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly sizes: Float32Array;
  readonly alphas: Float32Array;
  private readonly velocities: Float32Array;
  private readonly baseColors: Float32Array;
  private readonly ages: Float32Array;
  private readonly lifetimes: Float32Array;
  private readonly baseSizes: Float32Array;
  private cursor = 0;
  private rngState = 0x5f3759df;
  activeCount = 0;

  constructor(capacity = 180) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    this.velocities = new Float32Array(capacity * 3);
    this.baseColors = new Float32Array(capacity * 3);
    this.ages = new Float32Array(capacity);
    this.lifetimes = new Float32Array(capacity);
    this.baseSizes = new Float32Array(capacity);
    // Esconde slots inativos longe da câmera.
    for (let i = 0; i < capacity; i += 1) {
      this.positions[i * 3 + 1] = -999;
      this.alphas[i] = 0;
    }
  }

  /** PRNG rápido e determinístico (xorshift32) para não depender de Math.random nos testes. */
  private next(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 100000) / 100000;
  }

  burst(opts: BurstOptions): void {
    const upward = opts.upwardBias ?? 0.55;
    for (let i = 0; i < opts.count; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      const theta = this.next() * Math.PI * 2;
      const elev = (this.next() - 0.35) * Math.PI * 0.72;
      const radius = this.next() * opts.spread;
      const dx = Math.cos(theta) * Math.cos(elev);
      const dy = Math.sin(elev) + upward;
      const dz = Math.sin(theta) * Math.cos(elev);
      const inv = 1 / (Math.hypot(dx, dy, dz) || 1);
      const speed = opts.speedMin + this.next() * (opts.speedMax - opts.speedMin);

      const i3 = idx * 3;
      this.positions[i3] = opts.origin[0] + dx * radius;
      this.positions[i3 + 1] = Math.max(0.02, opts.origin[1] + dy * radius * 0.6);
      this.positions[i3 + 2] = opts.origin[2] + dz * radius;

      this.velocities[i3] = dx * inv * speed;
      this.velocities[i3 + 1] = dy * inv * speed;
      this.velocities[i3 + 2] = dz * inv * speed;

      // Mistura faíscas brilhantes (branco quente), cor emissiva e destaque luminoso do robô.
      const pick = this.next();
      const rgb =
        pick > 0.72
          ? ([1, 0.99, 0.94] as const)
          : pick > 0.32
            ? opts.primaryRgb
            : opts.secondaryRgb;
      this.baseColors[i3] = rgb[0];
      this.baseColors[i3 + 1] = rgb[1];
      this.baseColors[i3 + 2] = rgb[2];
      this.colors[i3] = rgb[0];
      this.colors[i3 + 1] = rgb[1];
      this.colors[i3 + 2] = rgb[2];

      this.ages[idx] = 0;
      this.lifetimes[idx] = 0.45 + this.next() * 0.52;
      const sz = 0.65 + this.next() * 0.85;
      this.baseSizes[idx] = sz;
      this.sizes[idx] = sz;
      this.alphas[idx] = 1;
    }
    this.activeCount = Math.min(this.capacity, this.activeCount + opts.count);
  }

  /** Emissão direcional em cone (armas de chama/plasma em cone e jatos direcionados). */
  burstCone(opts: ConeBurstOptions): void {
    const dLen = Math.hypot(opts.direction[0], opts.direction[1], opts.direction[2]) || 1;
    const fx = opts.direction[0] / dLen;
    const fy = opts.direction[1] / dLen;
    const fz = opts.direction[2] / dLen;

    // Base ortonormal (right, up) perpendicular a direction
    const refX = Math.abs(fy) < 0.9 ? 0 : 1;
    const refY = Math.abs(fy) < 0.9 ? 1 : 0;
    const refZ = 0;
    let rx = fy * refZ - fz * refY;
    let ry = fz * refX - fx * refZ;
    let rz = fx * refY - fy * refX;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const sizeMult = opts.sizeScale ?? 1.15;
    for (let i = 0; i < opts.count; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      const phi = this.next() * Math.PI * 2;
      const angle = Math.sqrt(this.next()) * opts.halfAngleRad;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const vxDir = fx * cosA + (rx * Math.cos(phi) + ux * Math.sin(phi)) * sinA;
      const vyDir = fy * cosA + (ry * Math.cos(phi) + uy * Math.sin(phi)) * sinA;
      const vzDir = fz * cosA + (rz * Math.cos(phi) + uz * Math.sin(phi)) * sinA;
      const speed = opts.speedMin + this.next() * (opts.speedMax - opts.speedMin);

      const i3 = idx * 3;
      const jitter = this.next() * 0.04;
      this.positions[i3] = opts.origin[0] + vxDir * jitter;
      this.positions[i3 + 1] = Math.max(0.02, opts.origin[1] + vyDir * jitter);
      this.positions[i3 + 2] = opts.origin[2] + vzDir * jitter;

      this.velocities[i3] = vxDir * speed;
      this.velocities[i3 + 1] = vyDir * speed;
      this.velocities[i3 + 2] = vzDir * speed;

      const pick = this.next();
      const rgb = pick > 0.78 ? ([1, 0.98, 0.9] as const) : pick > 0.34 ? opts.primaryRgb : opts.secondaryRgb;
      this.baseColors[i3] = rgb[0];
      this.baseColors[i3 + 1] = rgb[1];
      this.baseColors[i3 + 2] = rgb[2];
      this.colors[i3] = rgb[0];
      this.colors[i3 + 1] = rgb[1];
      this.colors[i3 + 2] = rgb[2];

      this.ages[idx] = 0;
      this.lifetimes[idx] = 0.34 + this.next() * 0.38;
      const sz = (0.75 + this.next() * 0.95) * sizeMult;
      this.baseSizes[idx] = sz;
      this.sizes[idx] = sz;
      this.alphas[idx] = 1;
    }
    this.activeCount = Math.min(this.capacity, this.activeCount + opts.count);
  }

  /** Emissão em anel ascendente (armas de suporte/cura e ondas de impacto de passos). */
  burstAura(opts: AuraBurstOptions): void {
    for (let i = 0; i < opts.count; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      const theta = (i / Math.max(1, opts.count)) * Math.PI * 2 + this.next() * 0.25;
      const rad = opts.radius * (0.75 + this.next() * 0.45);
      const cx = Math.cos(theta);
      const cz = Math.sin(theta);

      const i3 = idx * 3;
      this.positions[i3] = opts.origin[0] + cx * rad;
      this.positions[i3 + 1] = Math.max(0.02, opts.origin[1] + this.next() * 0.08);
      this.positions[i3 + 2] = opts.origin[2] + cz * rad;

      this.velocities[i3] = cx * opts.expandSpeed * (0.75 + this.next() * 0.5);
      this.velocities[i3 + 1] = opts.riseSpeed * (0.7 + this.next() * 0.6);
      this.velocities[i3 + 2] = cz * opts.expandSpeed * (0.75 + this.next() * 0.5);

      const pick = this.next();
      const rgb = pick > 0.72 ? ([0.95, 1, 0.98] as const) : pick > 0.3 ? opts.primaryRgb : opts.secondaryRgb;
      this.baseColors[i3] = rgb[0];
      this.baseColors[i3 + 1] = rgb[1];
      this.baseColors[i3 + 2] = rgb[2];
      this.colors[i3] = rgb[0];
      this.colors[i3 + 1] = rgb[1];
      this.colors[i3 + 2] = rgb[2];

      this.ages[idx] = 0;
      this.lifetimes[idx] = 0.52 + this.next() * 0.48;
      const sz = 0.7 + this.next() * 0.75;
      this.baseSizes[idx] = sz;
      this.sizes[idx] = sz;
      this.alphas[idx] = 1;
    }
    this.activeCount = Math.min(this.capacity, this.activeCount + opts.count);
  }

  step(dt: number): boolean {
    const h = Math.max(0, Math.min(0.05, dt));
    const drag = Math.pow(0.18, h);
    let alive = 0;
    for (let i = 0; i < this.capacity; i += 1) {
      const life = this.lifetimes[i] ?? 0;
      if (life <= 0) continue;
      const age = (this.ages[i] ?? 0) + h;
      this.ages[i] = age;
      const i3 = i * 3;
      if (age >= life) {
        this.lifetimes[i] = 0;
        this.positions[i3 + 1] = -999;
        this.sizes[i] = 0;
        this.alphas[i] = 0;
        continue;
      }
      alive += 1;
      const vx = (this.velocities[i3] ?? 0) * drag;
      const vy = (this.velocities[i3 + 1] ?? 0) * drag - 0.65 * h;
      const vz = (this.velocities[i3 + 2] ?? 0) * drag;
      this.velocities[i3] = vx;
      this.velocities[i3 + 1] = vy;
      this.velocities[i3 + 2] = vz;

      const ny = (this.positions[i3 + 1] ?? 0) + vy * h;
      this.positions[i3] = (this.positions[i3] ?? 0) + vx * h;
      this.positions[i3 + 1] = ny < 0.015 ? 0.015 : ny;
      this.positions[i3 + 2] = (this.positions[i3 + 2] ?? 0) + vz * h;
      if (ny < 0.015 && vy < 0) this.velocities[i3 + 1] = -vy * 0.35;

      const t = age / life;
      // Pop-in rápido no início e fade-out suave em alpha (mantém cor vibrante, nunca escurece!).
      const fade = t < 0.1 ? t / 0.1 : Math.pow(1 - (t - 0.1) / 0.9, 1.45);
      this.colors[i3] = this.baseColors[i3] ?? 1;
      this.colors[i3 + 1] = this.baseColors[i3 + 1] ?? 1;
      this.colors[i3 + 2] = this.baseColors[i3 + 2] ?? 1;
      this.alphas[i] = fade;
      this.sizes[i] = (this.baseSizes[i] ?? 1) * (0.45 + 0.55 * fade);
    }
    this.activeCount = alive;
    return alive > 0;
  }
}

/** Onda de choque anelar no chão/encaixe ao montar ou trocar peças. */
export interface ShockwaveState {
  active: boolean;
  age: number;
  duration: number;
  origin: Vec3;
  maxScale: number;
  colorHex: string;
}

export function createShockwave(): ShockwaveState {
  return { active: false, age: 0, duration: 0.55, origin: [0, 0.012, 0], maxScale: 1.35, colorHex: '#14b8a6' };
}

export function triggerShockwave(wave: ShockwaveState, origin: Vec3, maxScale: number, colorHex: string): void {
  wave.active = true;
  wave.age = 0;
  wave.duration = 0.52;
  wave.origin = origin;
  wave.maxScale = maxScale;
  wave.colorHex = colorHex;
}

export function stepShockwave(wave: ShockwaveState, dt: number): { scale: number; opacity: number; active: boolean } {
  if (!wave.active) return { scale: 0.01, opacity: 0, active: false };
  wave.age += Math.max(0, Math.min(0.05, dt));
  const t = wave.age / wave.duration;
  if (t >= 1) {
    wave.active = false;
    return { scale: 0.01, opacity: 0, active: false };
  }
  const eased = easeOutCubic(t);
  return {
    scale: 0.18 + eased * wave.maxScale,
    opacity: Math.pow(1 - t, 1.4) * 0.72,
    active: true,
  };
}
