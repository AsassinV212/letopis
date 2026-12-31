import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { TRAIT_COUNT, geneticDistance, type Genome } from './genome.ts';
import { hash2 } from './rng.ts';

export interface Species {
  id: number;
  name: string;
  parent: number;
  bornTick: number;
  /** Set when the last member dies. */
  goneTick: number;
  count: number;
  peak: number;
  /** Average traits of the living members, refreshed yearly. */
  centre: number[];
}

const HEADS = ['мур', 'тал', 'бру', 'кес', 'шор', 'вел', 'лоп', 'гри', 'сны', 'хал', 'пор', 'зим', 'дро', 'фур', 'нар', 'туш'];
const MIDDLES = ['а', 'о', 'и', 'у', 'ави', 'оло', 'ира', 'уна', 'ебо', 'ого'];
const TAILS = ['вик', 'рок', 'лень', 'сун', 'гач', 'мыш', 'дух', 'хвост', 'нос', 'зуб', 'лап', 'рыл', 'бок', 'ух'];

export function speciesName(id: number, seed: number): string {
  const pick = (list: string[], salt: number) => list[Math.floor(hash2(id, salt, seed) * list.length)]!;
  const word = pick(HEADS, 1) + pick(MIDDLES, 2) + pick(TAILS, 3);
  return word[0]!.toUpperCase() + word.slice(1);
}

/** Living and past species. Membership is decided at birth by genetic distance. */
export class SpeciesBook {
  readonly all = new Map<number, Species>();
  nextId = 1;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
  }

  get(id: number): Species {
    return this.all.get(id)!;
  }

  create(genome: ArrayLike<number>, tick: number, parent: number): Species {
    const id = this.nextId++;
    const s: Species = {
      id, name: speciesName(id, this.seed), parent, bornTick: tick, goneTick: 0, count: 0, peak: 0,
      centre: Array.from({ length: TRAIT_COUNT }, (_, i) => genome[i]!),
    };
    this.all.set(id, s);
    return s;
  }

  /** The mother's species if close enough, else the nearest living one, else a new one. */
  classify(genome: Genome, mother: number, tick: number): Species {
    const limit = CONFIG.genetics.speciesDistance;
    const own = this.get(mother);
    if (geneticDistance(genome, own.centre) <= limit) return own;
    let best: Species | null = null;
    let bestDistance = limit;
    for (const s of this.all.values()) {
      if (s.goneTick) continue;
      const d = geneticDistance(genome, s.centre);
      if (d <= bestDistance) {
        best = s;
        bestDistance = d;
      }
    }
    return best ?? this.create(genome, tick, mother);
  }

  join(s: Species): void {
    s.count++;
    s.peak = Math.max(s.peak, s.count);
  }

  leave(id: number, tick: number): void {
    const s = this.get(id);
    if (--s.count > 0) return;
    s.goneTick = tick;
    // Short-lived offshoots never became a species worth remembering.
    if (s.peak < CONFIG.genetics.speciesMinMembers) this.all.delete(id);
  }

  recentre(creatures: readonly Creature[]): void {
    const sums = new Map<number, number[]>();
    for (const c of creatures) {
      if (!c.species) continue;
      let sum = sums.get(c.species);
      if (!sum) sums.set(c.species, (sum = new Array<number>(TRAIT_COUNT + 1).fill(0)));
      const centre = this.get(c.species).centre;
      for (let i = 0; i < TRAIT_COUNT; i++) {
        let v = c.genome[i]!;
        // Hue wraps around, so average it near the current centre.
        if (i === 6) v = v - centre[i]! > 0.5 ? v - 1 : v - centre[i]! < -0.5 ? v + 1 : v;
        sum[i]! += v;
      }
      sum[TRAIT_COUNT]!++;
    }
    for (const [id, sum] of sums) {
      const s = this.get(id);
      s.centre = s.centre.map((_, i) => sum[i]! / sum[TRAIT_COUNT]!);
      s.centre[6] = s.centre[6]! - Math.floor(s.centre[6]!);
    }
  }

  /** Living species large enough to be listed, most numerous first. */
  listed(): Species[] {
    return [...this.all.values()]
      .filter((s) => !s.goneTick && s.peak >= CONFIG.genetics.speciesMinMembers)
      .sort((a, b) => b.count - a.count || a.id - b.id);
  }
}
