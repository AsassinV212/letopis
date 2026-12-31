import { CONFIG } from '../config.ts';
import { hash2, type Rng } from './rng.ts';

export interface Tribe {
  id: number;
  name: string;
  bornTick: number;
  count: number;
  /** Trial -> how many members know what comes of it. */
  lore: Record<number, number>;
  /** Someone here knows how to make fire. */
  fire: boolean;
}

/** Who settles the island first: exact tribe sizes, or a number of people to split by chance. */
export type Settlers = number[] | number;

const STARTS = ['Ар', 'Бе', 'Во', 'Га', 'Да', 'Ил', 'Ка', 'Ло', 'Ма', 'На', 'Ор', 'Ра', 'Са', 'Та', 'Ур', 'Эн'];
const MIDS = ['ва', 'ди', 'ко', 'ле', 'ми', 'но', 'ра', 'ти', 'ша', 'ю'];
const ENDS = ['ры', 'ны', 'ки', 'ты', 'лы', 'мы'];
const NAME_ENDS = ['', 'н', 'р', 'с', 'л', 'м', 'я', 'к'];

function word(id: number, seed: number, lists: string[][], salt: number): string {
  return lists.map((list, i) => list[Math.floor(hash2(id, salt + i, seed) * list.length)]!).join('');
}

export function tribeName(id: number, seed: number): string {
  return word(id, seed, [STARTS, MIDS, ENDS], 11);
}

export function personName(id: number, seed: number): string {
  return word(id, seed, [STARTS, MIDS, NAME_ENDS], 21);
}

/** Forces a wish of the player into the limits of the config. */
export function settle(settlers: Settlers, rng: Rng): number[] {
  const { minTribe, maxTribes, maxFounders } = CONFIG.people;
  if (typeof settlers === 'number') {
    const total = Math.floor(Math.min(maxFounders, Math.max(minTribe, settlers)));
    const sizes = new Array<number>(1 + rng.int(Math.min(maxTribes, Math.floor(total / minTribe)))).fill(minTribe);
    for (let left = total - sizes.length * minTribe; left > 0; left--) sizes[rng.int(sizes.length)]!++;
    return sizes;
  }
  let room = maxFounders;
  const sizes: number[] = [];
  for (const wish of settlers.slice(0, maxTribes)) {
    const size = Math.min(room, Math.max(minTribe, Math.floor(wish)));
    if (size < minTribe) break;
    sizes.push(size);
    room -= size;
  }
  return sizes;
}
