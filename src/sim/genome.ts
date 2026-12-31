import { CONFIG } from '../config.ts';
import { WEIGHT_COUNT, instinctWeights } from './brain.ts';
import type { Rng } from './rng.ts';

/** Positions of the visible traits in a genome. Every trait is stored as 0..1. */
export const Trait = {
  Size: 0, Speed: 1, Vision: 2, Diet: 3, Curiosity: 4, Social: 5, Hue: 6, Tone: 7,
} as const;
export const TRAIT_COUNT = 8;

/** Traits followed by brain weights. */
export type Genome = Float32Array;

function reflect(v: number): number {
  if (v < 0) return Math.min(1, -v);
  if (v > 1) return Math.max(0, 2 - v);
  return v;
}

function setTrait(g: Genome, i: number, v: number): void {
  // Hue is a circle, the other traits have ends.
  g[i] = i === Trait.Hue ? v - Math.floor(v) : reflect(v);
}

export function founderGenome(traits: ArrayLike<number>, rng: Rng): Genome {
  const { founderTraitSpread, founderWeightSpread } = CONFIG.genetics;
  const g = new Float32Array(TRAIT_COUNT + WEIGHT_COUNT);
  for (let i = 0; i < TRAIT_COUNT; i++) setTrait(g, i, traits[i]! + rng.normal() * founderTraitSpread);
  const instinct = instinctWeights();
  for (let i = 0; i < WEIGHT_COUNT; i++) g[TRAIT_COUNT + i] = instinct[i]! + rng.normal() * founderWeightSpread;
  return g;
}

export function randomStock(rng: Rng, diet: readonly [number, number]): number[] {
  const t = Array.from({ length: TRAIT_COUNT }, () => rng.range(0.15, 0.85));
  t[Trait.Diet] = rng.range(diet[0], diet[1]);
  return t;
}

export function breed(a: Genome, b: Genome, rng: Rng): Genome {
  const c = CONFIG.genetics;
  const g = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let v = rng.next() < 0.5 ? a[i]! : b[i]!;
    if (i < TRAIT_COUNT) {
      if (rng.next() < c.traitMutationChance) v += rng.normal() * c.traitMutationSize;
      setTrait(g, i, v);
    } else {
      if (rng.next() < c.weightMutationChance) v += rng.normal() * c.weightMutationSize;
      g[i] = v;
    }
  }
  return g;
}

/** Distance over visible traits; colour counts for half. */
export function geneticDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < TRAIT_COUNT; i++) {
    let d = Math.abs(a[i]! - b[i]!);
    if (i === Trait.Hue && d > 0.5) d = 1 - d;
    sum += i >= Trait.Hue ? d * d * 0.5 : d * d;
  }
  return Math.sqrt(sum);
}
