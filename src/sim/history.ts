import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { TRAIT_COUNT, Trait } from './genome.ts';

export interface Sample {
  tick: number;
  count: number;
  grazers: number;
  omnivores: number;
  hunters: number;
  /** Missing in worlds saved before people appeared. */
  people?: number;
  species: number;
  /** Average of every visible trait over the animals. */
  means: number[];
  /** Standard deviation of every visible trait. */
  spreads: number[];
}

export function takeSample(tick: number, creatures: readonly Creature[], species: number): Sample {
  let people = 0;
  for (const c of creatures) if (c.tribe) people++;
  const n = Math.max(1, creatures.length - people);
  const s: Sample = {
    tick, count: creatures.length, grazers: 0, omnivores: 0, hunters: 0, people, species,
    means: new Array<number>(TRAIT_COUNT).fill(0),
    spreads: new Array<number>(TRAIT_COUNT).fill(0),
  };
  for (const c of creatures) {
    if (c.tribe) continue;
    const diet = c.genome[Trait.Diet]!;
    if (diet < 0.35) s.grazers++;
    else if (diet < 0.6) s.omnivores++;
    else s.hunters++;
    for (let i = 0; i < TRAIT_COUNT; i++) s.means[i]! += c.genome[i]! / n;
  }
  for (const c of creatures) {
    if (c.tribe) continue;
    for (let i = 0; i < TRAIT_COUNT; i++) s.spreads[i]! += (c.genome[i]! - s.means[i]!) ** 2 / n;
  }
  s.spreads = s.spreads.map(Math.sqrt);
  return s;
}

/** Keeps the whole past at a coarser step instead of forgetting its beginning. */
export function addSample(history: Sample[], sample: Sample): void {
  history.push(sample);
  if (history.length <= CONFIG.history.maxSamples) return;
  let kept = 0;
  for (let i = 0; i < history.length; i += 2) history[kept++] = history[i]!;
  history.length = kept;
}
