import { CONFIG } from '../config.ts';
import { Knowledge } from './knowledge.ts';
import { hash2, type Rng } from './rng.ts';

export interface Tribe {
  id: number;
  name: string;
  bornTick: number;
  /** Tick when the last of them died or joined another tribe, 0 while they live. */
  ended: number;
  /** The tribe they split off from, 0 for settlers. */
  parent: number;
  /** Number of the cloth dye; two living tribes share one only when there are too many of them. */
  dye: number;
  count: number;
  /** Trial -> how many members know what comes of it. */
  lore: Record<number, number>;
  /** Their own map of the island and the notes on it: material -> tile of the find nearest to home. */
  map: Knowledge;
  places: Record<number, number>;
  home: { x: number; y: number } | null;
  /** Tribes they know of. */
  met: number[];
}

export const DYES = 12;

/** Who settles the island first: exact tribe sizes, or a number of people to split by chance. */
export type Settlers = number[] | number;

const STARTS = ['Ар', 'Бе', 'Во', 'Га', 'Да', 'Ил', 'Ка', 'Ло', 'Ма', 'На', 'Ор', 'Ра', 'Са', 'Та', 'Ур', 'Эн'];
const MIDS = ['ва', 'ди', 'ко', 'ле', 'ми', 'но', 'ра', 'ти', 'ша', 'ю'];
const ENDS = ['ры', 'ны', 'ки', 'ты', 'лы', 'мы'];
/** Syllables sometimes fall together into words nobody would call themselves. */
const AWKWARD = ['Калеки', 'Гадины', 'Гадики', 'Урюки'];
const NAME_ENDS = ['', 'н', 'р', 'с', 'л', 'м', 'я', 'к'];

function word(id: number, seed: number, lists: string[][], salt: number): string {
  return lists.map((list, i) => list[Math.floor(hash2(id, salt + i, seed) * list.length)]!).join('');
}

/** Makes a tribe without people. A branch starts with everything its parent knows of the island. */
export function makeTribe(tribes: Map<number, Tribe>, seed: number, tick: number, size: number, parent: Tribe | null): Tribe {
  const id = tribes.size + 1;
  const all = [...tribes.values()];
  let name = '';
  for (let salt = 11; !name || AWKWARD.includes(name) || all.some((t) => t.name === name); salt += 30) name = word(id, seed, [STARTS, MIDS, ENDS], salt);
  const worn = new Array<number>(DYES).fill(0);
  for (const t of all) if (!t.ended) worn[t.dye]!++;
  const map = new Knowledge(size, CONFIG.people.mapYears * 4);
  if (parent) map.load(parent.map.known);
  const tribe: Tribe = {
    id, name, bornTick: tick, ended: 0, parent: parent?.id ?? 0, dye: worn.indexOf(Math.min(...worn)), count: 0,
    lore: {}, map, places: { ...parent?.places }, home: null, met: [],
  };
  if (parent) {
    tribe.met = [...parent.met, parent.id];
    for (const m of tribe.met) tribes.get(m)!.met.push(id);
  }
  tribes.set(id, tribe);
  return tribe;
}

/** Their name stays in the chronicle, their map and knowledge are gone. */
export function endTribe(t: Tribe, tick: number): void {
  t.ended = tick;
  t.lore = {};
  t.places = {};
  t.map = new Knowledge(0);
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
