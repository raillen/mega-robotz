// Motor de efeitos sonoros 100% procedurais via Web Audio API (zero arquivos externos).
// Sintetiza passos condicionados à locomoção, propulsores, disparos por tipo de arma,
// golpes corpo a corpo / cauda / cabeça e respostas táteis de interface (menu, abas, sliders).

import type {
  AnimationId,
  HeadAttackKind,
  LocomotionProfile,
  MeleeWeaponKind,
  RangedWeaponKind,
  TailAttackKind,
} from './rig-capabilities.ts';

export type FootstepAudioKind = 'heavy' | 'light' | 'skitter' | 'hoof' | 'slither';
export type ThrusterAudioMode = 'jet' | 'hover' | 'tank' | 'off';
export type WeaponFireAudioKind = RangedWeaponKind | 'dorsal';
export type MeleeAudioKind = MeleeWeaponKind | TailAttackKind | HeadAttackKind;

export interface SoundState {
  readonly muted: boolean;
  readonly volume: number;
  readonly initialized: boolean;
  readonly contextState: string;
  readonly eventCount: number;
  readonly recentEvents: readonly string[];
}

export interface SoundEngine {
  readonly unlock: () => void;
  readonly isMuted: () => boolean;
  readonly setMuted: (muted: boolean) => void;
  readonly toggleMuted: () => boolean;
  readonly setVolume: (volume: number) => void;
  readonly getState: () => SoundState;
  readonly playUiClick: () => void;
  readonly playUiHover: () => void;
  readonly playTabSwitch: () => void;
  readonly playPartSwap: () => void;
  readonly playPartSnap: (slot?: string) => void;
  readonly playPresetPick: () => void;
  readonly playRandomize: () => void;
  readonly playSliderTick: () => void;
  readonly playFootstep: (kind: FootstepAudioKind) => void;
  readonly playJump: () => void;
  readonly playLand: (heavy?: boolean) => void;
  readonly updateThruster: (intensity: number, mode: ThrusterAudioMode) => void;
  readonly playWeaponFire: (kind: WeaponFireAudioKind) => void;
  readonly playMeleeImpact: (kind: MeleeAudioKind) => void;
  readonly playDismantleUnlock: (partId?: string) => void;
  readonly playDismantleEject: (partId?: string) => void;
  readonly playDismantleReattach: (partId?: string) => void;
  readonly dispose: () => void;
}

/** Classifica o som de passo ideal para o perfil de locomoção do robô. */
export function classifyFootstepKind(profile: LocomotionProfile): FootstepAudioKind {
  switch (profile) {
    case 'aranha':
    case 'centopeia':
      return 'skitter';
    case 'centauro':
    case 'palafita':
      return 'hoof';
    case 'cobra':
    case 'tentaculos':
    case 'aquatico':
      return 'slither';
    case 'ave':
    case 'quadrupede':
    case 'voo_alado':
      return 'light';
    case 'humanoide':
    case 'macaco':
    default:
      return 'heavy';
  }
}

/** Determina o som contínuo de propulsor/esteira para o perfil + animação atual. */
export function classifyThrusterMode(
  profile: LocomotionProfile,
  hasWings: boolean,
  animation: AnimationId,
): ThrusterAudioMode {
  if (animation === 'parado') return 'off';
  if (animation === 'voo' || profile === 'foguete' || profile === 'voo_alado') return 'jet';
  if (profile === 'flutuante' || profile === 'aquatico') return 'hover';
  if (profile === 'tanque') return 'tank';
  if (hasWings && animation === 'pular') return 'jet';
  return 'off';
}

const SOUND_STORAGE_KEY = 'robocraft.som';

function readInitialMuted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(SOUND_STORAGE_KEY) === 'mudo';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SOUND_STORAGE_KEY, muted ? 'mudo' : 'ativo');
    }
  } catch {
    // ignora restrições de armazenamento privado
  }
}

function createAudioContextSafe(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/** Cria o sintetizador procedural Web Audio API (seguro também em ambientes headless/Node). */
export function createSoundEngine(): SoundEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;

  // Nós contínuos para propulsor / antigravidade / esteiras de tanque
  let droneOsc: OscillatorNode | null = null;
  let droneNoise: AudioBufferSourceNode | null = null;
  let droneFilter: BiquadFilterNode | null = null;
  let droneGain: GainNode | null = null;

  let muted = readInitialMuted();
  let volume = 0.52;
  let disposed = false;
  let lastSliderTickAt = 0;
  let lastHoverAt = 0;
  let lastStepAt = 0;
  let eventCount = 0;
  const recentEvents: string[] = [];

  function logEvent(tag: string): void {
    eventCount += 1;
    recentEvents.push(tag);
    if (recentEvents.length > 16) recentEvents.shift();
  }

  function ensureContext(): AudioContext | null {
    if (disposed) return null;
    if (!ctx) {
      ctx = createAudioContextSafe();
      if (!ctx) return null;
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;

      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      compressor.connect(master);
      master.connect(ctx.destination);

      // Buffer de ruído branco determinístico (1 segundo) reaproveitado em todos os impactos/explosões.
      const len = Math.max(4096, Math.floor(ctx.sampleRate));
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let s = 1337;
      for (let i = 0; i < len; i += 1) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        data[i] = (s / 4294967295) * 2 - 1;
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function syncMasterGain(): void {
    if (!ctx || !master) return;
    const target = muted ? 0 : volume;
    master.gain.setTargetAtTime(target, ctx.currentTime, 0.02);
  }

  function readyOut(): { ac: AudioContext; out: AudioNode; now: number } | null {
    if (muted || disposed) return null;
    const ac = ensureContext();
    if (!ac || !compressor || ac.state !== 'running') return null;
    return { ac, out: compressor, now: ac.currentTime };
  }

  function tone(
    ac: AudioContext,
    out: AudioNode,
    opts: {
      type: OscillatorType;
      f0: number;
      f1?: number;
      start: number;
      dur: number;
      gain: number;
      attack?: number;
      expFreq?: boolean;
    },
  ): void {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(20, opts.f0), opts.start);
    if (opts.f1 !== undefined && opts.f1 !== opts.f0) {
      if (opts.expFreq !== false && opts.f0 > 0 && opts.f1 > 0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), opts.start + opts.dur);
      } else {
        osc.frequency.linearRampToValueAtTime(Math.max(20, opts.f1), opts.start + opts.dur);
      }
    }
    const atk = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(opts.gain, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);
    osc.connect(g);
    g.connect(out);
    osc.start(opts.start);
    osc.stop(opts.start + opts.dur + 0.015);
  }

  function noiseBurst(
    ac: AudioContext,
    out: AudioNode,
    opts: {
      start: number;
      dur: number;
      gain: number;
      filterType: BiquadFilterType;
      freq0: number;
      freq1?: number;
      q?: number;
      attack?: number;
    },
  ): void {
    if (!noiseBuffer) return;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const filter = ac.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.value = opts.q ?? 1.2;
    filter.frequency.setValueAtTime(Math.max(30, opts.freq0), opts.start);
    if (opts.freq1 !== undefined && opts.freq1 !== opts.freq0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freq1), opts.start + opts.dur);
    }
    const g = ac.createGain();
    const atk = opts.attack ?? 0.003;
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(opts.gain, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(opts.start, (eventCount * 0.13) % 0.7);
    src.stop(opts.start + opts.dur + 0.02);
  }

  function ensureDrone(ac: AudioContext, out: AudioNode): void {
    if (droneGain || !noiseBuffer) return;
    droneOsc = ac.createOscillator();
    droneOsc.type = 'sawtooth';
    droneOsc.frequency.value = 64;

    const oscGain = ac.createGain();
    oscGain.gain.value = 0.25;

    droneNoise = ac.createBufferSource();
    droneNoise.buffer = noiseBuffer;
    droneNoise.loop = true;

    droneFilter = ac.createBiquadFilter();
    droneFilter.type = 'bandpass';
    droneFilter.frequency.value = 280;
    droneFilter.Q.value = 1.6;

    droneGain = ac.createGain();
    droneGain.gain.value = 0;

    droneOsc.connect(oscGain);
    oscGain.connect(droneFilter);
    droneNoise.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(out);

    droneOsc.start();
    droneNoise.start();
  }

  function stopDrone(): void {
    if (droneGain && ctx) {
      droneGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    }
  }

  // Desbloqueio automático na primeira interação do usuário no navegador
  if (typeof window !== 'undefined') {
    const onGesture = (): void => {
      if (!muted) ensureContext();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true, once: true });
    window.addEventListener('keydown', onGesture, { passive: true, once: true });
  }

  const engine: SoundEngine = {
    unlock() {
      if (!muted) ensureContext();
    },

    isMuted: () => muted,

    setMuted(next) {
      muted = next;
      saveMuted(muted);
      if (muted) stopDrone();
      else ensureContext();
      syncMasterGain();
    },

    toggleMuted() {
      engine.setMuted(!muted);
      if (!muted) engine.playUiClick();
      return muted;
    },

    setVolume(next) {
      volume = Math.min(1, Math.max(0, next));
      syncMasterGain();
    },

    getState(): SoundState {
      return {
        muted,
        volume,
        initialized: ctx !== null,
        contextState: ctx?.state ?? 'uninitialized',
        eventCount,
        recentEvents: [...recentEvents],
      };
    },

    playUiClick() {
      logEvent('ui:click');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'triangle', f0: 920, f1: 1380, start: r.now, dur: 0.036, gain: 0.14 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.016, gain: 0.04, filterType: 'highpass', freq0: 2800 });
    },

    playUiHover() {
      const nowMs = Date.now();
      if (nowMs - lastHoverAt < 58) return;
      lastHoverAt = nowMs;
      logEvent('ui:hover');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'sine', f0: 1460, f1: 1720, start: r.now, dur: 0.02, gain: 0.038, attack: 0.002 });
    },

    playTabSwitch() {
      logEvent('ui:tab');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'sine', f0: 520, f1: 760, start: r.now, dur: 0.055, gain: 0.13 });
      tone(r.ac, r.out, { type: 'triangle', f0: 1040, f1: 1240, start: r.now + 0.025, dur: 0.042, gain: 0.08 });
    },

    playPartSwap() {
      engine.playPartSnap();
    },

    playPartSnap(slot) {
      logEvent(slot ? `ui:snap:${slot}` : 'ui:snap');
      const r = readyOut();
      if (!r) return;
      const pitchShift =
        slot === 'cabeca'
          ? 1.16
          : slot === 'tronco'
            ? 0.86
            : slot === 'pernaDireita' || slot === 'pernaEsquerda'
              ? 0.92
              : slot === 'acessorio'
                ? 1.08
                : 1.0;
      // Encaixe magnético mecha em 3 camadas: impacto sub-grave + trava metálica + pulso de servo
      tone(r.ac, r.out, { type: 'sine', f0: 185 * pitchShift, f1: 68 * pitchShift, start: r.now, dur: 0.09, gain: 0.26 });
      tone(r.ac, r.out, { type: 'triangle', f0: 1680 * pitchShift, f1: 2320 * pitchShift, start: r.now + 0.018, dur: 0.048, gain: 0.12 });
      tone(r.ac, r.out, { type: 'sine', f0: 620 * pitchShift, f1: 940 * pitchShift, start: r.now + 0.032, dur: 0.055, gain: 0.08 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.048, gain: 0.1, filterType: 'bandpass', freq0: 2100 * pitchShift, q: 2.4 });
    },

    playPresetPick() {
      logEvent('ui:preset');
      const r = readyOut();
      if (!r) return;
      const notes = [330, 440, 660];
      notes.forEach((f, idx) => {
        tone(r.ac, r.out, { type: 'triangle', f0: f, start: r.now + idx * 0.038, dur: 0.09, gain: 0.12 });
      });
    },

    playRandomize() {
      logEvent('ui:random');
      const r = readyOut();
      if (!r) return;
      const seq = [420, 620, 510, 840];
      seq.forEach((f, idx) => {
        tone(r.ac, r.out, { type: 'square', f0: f, start: r.now + idx * 0.032, dur: 0.04, gain: 0.06 });
      });
    },

    playSliderTick() {
      const nowMs = Date.now();
      if (nowMs - lastSliderTickAt < 75) return;
      lastSliderTickAt = nowMs;
      logEvent('ui:slider');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'sine', f0: 1180, f1: 960, start: r.now, dur: 0.018, gain: 0.055, attack: 0.002 });
    },

    playFootstep(kind) {
      const nowMs = Date.now();
      if (nowMs - lastStepAt < 65) return;
      lastStepAt = nowMs;
      logEvent(`step:${kind}`);
      const r = readyOut();
      if (!r) return;
      const jitter = 0.92 + ((eventCount * 37) % 17) * 0.01;
      if (kind === 'heavy') {
        tone(r.ac, r.out, { type: 'sine', f0: 118 * jitter, f1: 38, start: r.now, dur: 0.105, gain: 0.28 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.065, gain: 0.14, filterType: 'lowpass', freq0: 680, freq1: 180 });
      } else if (kind === 'light') {
        tone(r.ac, r.out, { type: 'triangle', f0: 360 * jitter, f1: 145, start: r.now, dur: 0.055, gain: 0.16 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.035, gain: 0.1, filterType: 'bandpass', freq0: 1450, q: 2.0 });
      } else if (kind === 'skitter') {
        tone(r.ac, r.out, { type: 'triangle', f0: 1120 * jitter, f1: 520, start: r.now, dur: 0.032, gain: 0.11, attack: 0.002 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.028, gain: 0.12, filterType: 'bandpass', freq0: 2600 * jitter, q: 2.8 });
      } else if (kind === 'hoof') {
        tone(r.ac, r.out, { type: 'sine', f0: 210 * jitter, f1: 82, start: r.now, dur: 0.065, gain: 0.2 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.042, gain: 0.16, filterType: 'bandpass', freq0: 980 * jitter, q: 3.6 });
      } else {
        // slither
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.13, gain: 0.1, filterType: 'bandpass', freq0: 380, freq1: 720, q: 1.8, attack: 0.025 });
      }
    },

    playJump() {
      logEvent('move:jump');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'sawtooth', f0: 140, f1: 520, start: r.now, dur: 0.18, gain: 0.14 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.17, gain: 0.14, filterType: 'bandpass', freq0: 420, freq1: 1850, q: 1.4 });
    },

    playLand(heavy = true) {
      logEvent('move:land');
      const r = readyOut();
      if (!r) return;
      tone(r.ac, r.out, { type: 'sine', f0: heavy ? 115 : 155, f1: 30, start: r.now, dur: heavy ? 0.18 : 0.12, gain: heavy ? 0.36 : 0.24 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.14, gain: heavy ? 0.22 : 0.14, filterType: 'lowpass', freq0: 920, freq1: 160 });
    },

    updateThruster(intensity, mode) {
      if (muted || disposed || mode === 'off' || intensity <= 0.04) {
        stopDrone();
        return;
      }
      const r = readyOut();
      if (!r) return;
      ensureDrone(r.ac, r.out);
      if (!droneGain || !droneOsc || !droneFilter) return;
      const lvl = Math.min(1, Math.max(0, intensity));
      if (mode === 'jet') {
        droneOsc.type = 'sawtooth';
        droneOsc.frequency.setTargetAtTime(84 + lvl * 52, r.now, 0.05);
        droneFilter.frequency.setTargetAtTime(520 + lvl * 680, r.now, 0.05);
        droneFilter.Q.setTargetAtTime(1.1, r.now, 0.05);
        droneGain.gain.setTargetAtTime(0.06 + lvl * 0.08, r.now, 0.06);
      } else if (mode === 'hover') {
        droneOsc.type = 'sine';
        droneOsc.frequency.setTargetAtTime(112 + lvl * 28, r.now, 0.06);
        droneFilter.frequency.setTargetAtTime(360 + lvl * 240, r.now, 0.06);
        droneFilter.Q.setTargetAtTime(2.6, r.now, 0.06);
        droneGain.gain.setTargetAtTime(0.045 + lvl * 0.05, r.now, 0.06);
      } else {
        // tank tread rumble
        droneOsc.type = 'triangle';
        droneOsc.frequency.setTargetAtTime(48 + lvl * 22, r.now, 0.05);
        droneFilter.frequency.setTargetAtTime(190 + lvl * 140, r.now, 0.05);
        droneFilter.Q.setTargetAtTime(1.8, r.now, 0.05);
        droneGain.gain.setTargetAtTime(0.055 + lvl * 0.065, r.now, 0.06);
      }
    },

    playWeaponFire(kind) {
      logEvent(`fire:${kind}`);
      const r = readyOut();
      if (!r) return;
      if (kind === 'bazooka' || kind === 'explosivo') {
        tone(r.ac, r.out, { type: 'sine', f0: 155, f1: 28, start: r.now, dur: 0.34, gain: 0.42 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.32, gain: 0.32, filterType: 'lowpass', freq0: 950, freq1: 110 });
      } else if (kind === 'optico') {
        tone(r.ac, r.out, { type: 'sawtooth', f0: 2250, f1: 310, start: r.now, dur: 0.2, gain: 0.16 });
        tone(r.ac, r.out, { type: 'sine', f0: 3200, f1: 680, start: r.now, dur: 0.16, gain: 0.1 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.12, gain: 0.08, filterType: 'highpass', freq0: 2600 });
      } else if (kind === 'rajada') {
        tone(r.ac, r.out, { type: 'square', f0: 270, f1: 82, start: r.now, dur: 0.068, gain: 0.16 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.062, gain: 0.2, filterType: 'bandpass', freq0: 1550, q: 1.5 });
      } else if (kind === 'cone') {
        // Lança-chamas / jato em cone de plasma
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.34, gain: 0.28, filterType: 'bandpass', freq0: 720, freq1: 1850, q: 0.9, attack: 0.02 });
        tone(r.ac, r.out, { type: 'sawtooth', f0: 160, f1: 95, start: r.now, dur: 0.28, gain: 0.11 });
      } else if (kind === 'suporte') {
        // Pulso harmônico restaurador de suporte
        tone(r.ac, r.out, { type: 'sine', f0: 523, f1: 784, start: r.now, dur: 0.22, gain: 0.13 });
        tone(r.ac, r.out, { type: 'triangle', f0: 784, f1: 1046, start: r.now + 0.045, dur: 0.24, gain: 0.1 });
        tone(r.ac, r.out, { type: 'sine', f0: 1046, f1: 1568, start: r.now + 0.09, dur: 0.26, gain: 0.08 });
      } else if (kind === 'canhao' || kind === 'dorsal') {
        tone(r.ac, r.out, { type: 'sine', f0: 195, f1: 42, start: r.now, dur: 0.25, gain: 0.36 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.22, gain: 0.26, filterType: 'lowpass', freq0: 1400, freq1: 180 });
      } else {
        // tiro padrão (blaster)
        tone(r.ac, r.out, { type: 'triangle', f0: 1180, f1: 210, start: r.now, dur: 0.125, gain: 0.22 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.075, gain: 0.14, filterType: 'bandpass', freq0: 2100, q: 1.3 });
      }
    },

    playMeleeImpact(kind) {
      logEvent(`melee:${kind}`);
      const r = readyOut();
      if (!r) return;
      if (kind === 'serra') {
        tone(r.ac, r.out, { type: 'sawtooth', f0: 98, f1: 210, start: r.now, dur: 0.11, gain: 0.18 });
        tone(r.ac, r.out, { type: 'sawtooth', f0: 210, f1: 120, start: r.now + 0.1, dur: 0.13, gain: 0.16 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.22, gain: 0.16, filterType: 'bandpass', freq0: 1350, freq1: 2100, q: 2.2 });
      } else if (kind === 'lamina') {
        // Corte metálico afiado (shing + whoosh de lâmina)
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.16, gain: 0.22, filterType: 'bandpass', freq0: 3200, freq1: 950, q: 1.8 });
        tone(r.ac, r.out, { type: 'sine', f0: 2180, f1: 1640, start: r.now + 0.01, dur: 0.18, gain: 0.14 });
        tone(r.ac, r.out, { type: 'triangle', f0: 3420, f1: 2880, start: r.now + 0.015, dur: 0.14, gain: 0.09 });
      } else if (kind === 'martelo' || kind === 'clava') {
        // Impacto sísmico pesado
        tone(r.ac, r.out, { type: 'sine', f0: 145, f1: 28, start: r.now, dur: 0.29, gain: 0.42 });
        tone(r.ac, r.out, { type: 'triangle', f0: 640, f1: 420, start: r.now, dur: 0.18, gain: 0.15 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.24, gain: 0.28, filterType: 'lowpass', freq0: 1200, freq1: 150 });
      } else if (kind === 'broca') {
        tone(r.ac, r.out, { type: 'sawtooth', f0: 170, f1: 520, start: r.now, dur: 0.14, gain: 0.16 });
        tone(r.ac, r.out, { type: 'square', f0: 340, f1: 220, start: r.now + 0.08, dur: 0.14, gain: 0.1 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.2, gain: 0.14, filterType: 'bandpass', freq0: 1800, q: 2.5 });
      } else if (kind === 'escorpiao' || kind === 'chicote') {
        // Estalo de chicote + ferrão venenoso
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.09, gain: 0.26, filterType: 'highpass', freq0: 2400 });
        tone(r.ac, r.out, { type: 'sawtooth', f0: 1750, f1: 380, start: r.now + 0.02, dur: 0.17, gain: 0.17 });
      } else if (kind === 'pinca' || kind === 'pedipalpo' || kind === 'mordida') {
        tone(r.ac, r.out, { type: 'triangle', f0: 940, f1: 220, start: r.now, dur: 0.085, gain: 0.24 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.06, gain: 0.18, filterType: 'bandpass', freq0: 2200, q: 2.0 });
      } else if (kind === 'escudo') {
        tone(r.ac, r.out, { type: 'triangle', f0: 440, f1: 390, start: r.now, dur: 0.22, gain: 0.2 });
        tone(r.ac, r.out, { type: 'sine', f0: 695, f1: 660, start: r.now, dur: 0.19, gain: 0.14 });
        noiseBurst(r.ac, r.out, { start: r.now, dur: 0.11, gain: 0.18, filterType: 'bandpass', freq0: 1100, q: 1.6 });
      } else {
        // punho, pata, garra, asa, bicada, investida_chifre
        const isLight = kind === 'bicada' || kind === 'asa' || kind === 'garra';
        tone(r.ac, r.out, {
          type: isLight ? 'triangle' : 'sine',
          f0: isLight ? 420 : 185,
          f1: isLight ? 140 : 48,
          start: r.now,
          dur: isLight ? 0.1 : 0.16,
          gain: isLight ? 0.22 : 0.3,
        });
        noiseBurst(r.ac, r.out, {
          start: r.now,
          dur: isLight ? 0.09 : 0.13,
          gain: 0.18,
          filterType: 'bandpass',
          freq0: isLight ? 2100 : 900,
          freq1: isLight ? 800 : 280,
          q: 1.4,
        });
      }
    },

    playDismantleUnlock(partId) {
      logEvent(partId ? `dismantle:unlock:${partId}` : 'dismantle:unlock');
      const r = readyOut();
      if (!r) return;
      // Destrave hidráulico + clique metálico duplo
      tone(r.ac, r.out, { type: 'triangle', f0: 1480, f1: 740, start: r.now, dur: 0.055, gain: 0.14 });
      tone(r.ac, r.out, { type: 'square', f0: 880, f1: 520, start: r.now + 0.032, dur: 0.045, gain: 0.07 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.09, gain: 0.12, filterType: 'highpass', freq0: 2600, freq1: 1200 });
    },

    playDismantleEject(partId) {
      logEvent(partId ? `dismantle:eject:${partId}` : 'dismantle:eject');
      const r = readyOut();
      if (!r) return;
      const heavy = partId === 'tronco' || partId === 'pernaDireita' || partId === 'pernaEsquerda';
      // Pop pneumático + whoosh descendente de ejeção
      tone(r.ac, r.out, { type: 'sine', f0: heavy ? 220 : 320, f1: heavy ? 58 : 92, start: r.now, dur: 0.19, gain: 0.28 });
      tone(r.ac, r.out, { type: 'sawtooth', f0: 680, f1: 185, start: r.now + 0.02, dur: 0.22, gain: 0.09 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.22, gain: 0.18, filterType: 'bandpass', freq0: 1900, freq1: 420, q: 1.5 });
    },

    playDismantleReattach(partId) {
      logEvent(partId ? `dismantle:reattach:${partId}` : 'dismantle:reattach');
      const r = readyOut();
      if (!r) return;
      // Atração magnética ascendente + trava
      tone(r.ac, r.out, { type: 'sine', f0: 260, f1: 980, start: r.now, dur: 0.18, gain: 0.14 });
      noiseBurst(r.ac, r.out, { start: r.now, dur: 0.14, gain: 0.09, filterType: 'bandpass', freq0: 700, freq1: 2400, q: 2.0 });
    },

    dispose() {
      disposed = true;
      stopDrone();
      try {
        droneOsc?.stop();
        droneNoise?.stop();
      } catch {
        // já parado
      }
      droneOsc = null;
      droneNoise = null;
      droneFilter = null;
      droneGain = null;
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
      master = null;
      compressor = null;
      noiseBuffer = null;
    },
  };

  return engine;
}
