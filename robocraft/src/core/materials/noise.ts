// Ruído determinístico e periódico para assar texturas na CPU.
// Portado do VehicleCraft (src/core/materials/noise.ts, MIT, © 2026 Raillen), que por sua vez adapta o hash e o
// ruído de valor de GLSL Studies (MIT, © 2026 Gökay Aydoğan, wear/lib/01 e wear/lib/12).
// Sem sin(): o resultado é igual bit a bit em qualquer motor JS. O ruído dá a volta na grade, então a textura
// repete sem costura.

/** Número uniforme em [0, 1) para uma célula inteira da grade. */
export function hash2(cellX: number, cellY: number, seed: number): number {
  let h = Math.imul((cellX + 731) | 0, 15485863) ^ Math.imul((cellY + 1871) | 0, 32452843) ^ Math.imul(seed | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 13), 49979687);
  h = Math.imul(h ^ (h >>> 16), 67867967);
  return ((h ^ (h >>> 11)) >>> 8) / 16777216;
}

function wrap(value: number, period: number): number {
  return period > 0 ? ((value % period) + period) % period : value;
}

/** Ruído de valor em [0, 1], periódico em `period` células. */
export function valueNoise(x: number, y: number, seed: number, periodX = 0, periodY = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = wrap(ix, periodX);
  const x1 = wrap(ix + 1, periodX);
  const y0 = wrap(iy, periodY);
  const y1 = wrap(iy + 1, periodY);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** fbm periódico em [0, ~1]: cada oitava dobra a frequência e troca a semente. */
export function fbm(u: number, v: number, baseFrequency: number, seed: number, octaves = 4): number {
  let value = 0;
  let weight = 0.53;
  let frequency = baseFrequency;
  for (let octave = 0; octave < octaves; octave += 1) {
    value += weight * valueNoise(u * frequency, v * frequency, seed + octave * 101, frequency, frequency);
    frequency *= 2;
    weight *= 0.5;
  }
  return value;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function gauss(x: number, width: number): number {
  return Math.exp(-(x * x) / (width * width));
}
