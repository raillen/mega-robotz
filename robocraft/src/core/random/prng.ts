// PRNG determinístico v1, copiado sem mudanças do VehicleCraft (src/core/random/prng.ts), que o portou do PropCraft:
// FNV-1a (32 bits sobre unidades UTF-16) + Mulberry32, com sub-seeds isoladas por componente.

export const FNV1A_OFFSET_BASIS = 0x811c9dc5;
export const FNV1A_PRIME = 0x01000193;

export function hashStringFnv1a(input: string): number {
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < input.length; i += 1) {
    const codeUnit = input.charCodeAt(i);
    hash ^= codeUnit & 0xff;
    hash = Math.imul(hash, FNV1A_PRIME);
    hash ^= (codeUnit >>> 8) & 0xff;
    hash = Math.imul(hash, FNV1A_PRIME);
  }
  return hash >>> 0;
}

export interface DeterministicRng {
  readonly seedInt: number;
  nextFloat(): number;
  nextRange(min: number, max: number): number;
  nextInt(min: number, max: number): number;
  nextTriangular(min: number, max: number, mode: number): number;
  nextBoolean(trueProbability?: number): boolean;
  pickWeighted<T>(items: readonly { readonly value: T; readonly weight?: number }[]): T;
  pickOne<T>(items: readonly T[]): T;
}

export function createMulberry32(initialSeed: number): DeterministicRng {
  let state = initialSeed >>> 0;

  const nextFloat = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextRange = (min: number, max: number): number => {
    if (max <= min) return min;
    return min + (max - min) * nextFloat();
  };

  const nextInt = (min: number, max: number): number => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(nextFloat() * (hi - lo + 1));
  };

  const nextTriangular = (min: number, max: number, mode: number): number => {
    if (max <= min) return min;
    const clampedMode = Math.max(min, Math.min(max, mode));
    const u = nextFloat();
    const split = (clampedMode - min) / (max - min);
    if (u < split) {
      return min + Math.sqrt(u * (max - min) * (clampedMode - min));
    }
    return max - Math.sqrt((1 - u) * (max - min) * (max - clampedMode));
  };

  const nextBoolean = (trueProbability = 0.5): boolean => nextFloat() < trueProbability;

  const pickWeighted = <T>(items: readonly { readonly value: T; readonly weight?: number }[]): T => {
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      throw new RangeError('Cannot pick from an empty weighted list.');
    }
    let totalWeight = 0;
    for (const item of items) {
      totalWeight += Math.max(0, item.weight ?? 1);
    }
    if (totalWeight <= 0) {
      return first.value;
    }
    let cursor = nextFloat() * totalWeight;
    for (const item of items) {
      cursor -= Math.max(0, item.weight ?? 1);
      if (cursor <= 0) {
        return item.value;
      }
    }
    return last.value;
  };

  const pickOne = <T>(items: readonly T[]): T => {
    const first = items[0];
    if (first === undefined) {
      throw new RangeError('Cannot pick from an empty list.');
    }
    const index = Math.min(items.length - 1, Math.floor(nextFloat() * items.length));
    const chosen = items[index];
    return chosen !== undefined ? chosen : first;
  };

  return {
    seedInt: initialSeed >>> 0,
    nextFloat,
    nextRange,
    nextInt,
    nextTriangular,
    nextBoolean,
    pickWeighted,
    pickOne,
  };
}

export function deriveSubSeedInt(
  seed: string,
  familyId: string,
  generatorVersion: number,
  componentKey: string,
): number {
  const canonicalPayload = JSON.stringify([seed, familyId, generatorVersion, componentKey]);
  return hashStringFnv1a(canonicalPayload);
}

export function createComponentRng(
  seed: string,
  familyId: string,
  generatorVersion: number,
  componentKey: string,
): DeterministicRng {
  return createMulberry32(deriveSubSeedInt(seed, familyId, generatorVersion, componentKey));
}

export function generateNextDeterministicSeed(currentSeed: string, counter: number): string {
  const hash = hashStringFnv1a(`${currentSeed}::next::${counter}`);
  const hex = hash.toString(16).padStart(8, '0');
  return `seed-${hex}`;
}
