import { CONFIG } from '../config.ts';
import { isStanding, type House } from './houses.ts';
import { hash2 } from './rng.ts';
import { Biome, type Terrain } from './terrain.ts';
import type { World } from './world.ts';

const S = CONFIG.settlements;

/** Houses standing close together. Nobody founds one: it is there once there are enough of them, and gets a name. */
export interface Settlement {
  id: number;
  name: string;
  /** The house in its middle. */
  x: number;
  y: number;
  /** The tribe most people here belong to; while nobody lives here, the one that built most of the houses. */
  tribe: number;
  /** Tick when it got its name. */
  founded: number;
  /** Standing houses, and people living in and around them. */
  houses: number;
  people: number;
  /** Quarters of a year in a row that nobody has lived here. */
  empty: number;
  /** Tick when it was given up or grew into another one, 0 while it lives. */
  ended: number;
}

const STARTS = ['Ар', 'Бе', 'Да', 'Ил', 'Ка', 'Ло', 'Ма', 'На', 'Ор', 'Ра', 'Са', 'Та', 'Ур', 'Эн', 'Ве', 'Ми', 'Со'];
const MIDS = ['ва', 'ди', 'ко', 'ле', 'ми', 'ра', 'ти', 'ша', 'ни', 'ло', 'ри', 'на'];
/** People call a place after what is around it. */
const ENDS: Record<number, string[]> = {
  [Biome.Beach]: ['брег', 'мыс', 'мор'],
  [Biome.Meadow]: ['дол', 'поль', 'луг'],
  [Biome.Forest]: ['бор', 'лес', 'дуб'],
  [Biome.Mountain]: ['гор', 'камень', 'яр'],
};

/** The rarest kind of land in sight gives the name: everybody has some meadow. */
function endings(terrain: Terrain, x: number, y: number): string[] {
  for (const biome of [Biome.Mountain, Biome.Beach, Biome.Forest]) {
    let count = 0;
    for (let dy = -S.nameReach; dy <= S.nameReach; dy++) {
      for (let dx = -S.nameReach; dx <= S.nameReach; dx++) {
        if (terrain.isLand(x + dx, y + dy) && terrain.biome[Math.floor(y + dy) * terrain.size + Math.floor(x + dx)] === biome) count++;
      }
    }
    if (count >= (S.nameReach * 2 + 1) ** 2 * S.nameShare[biome]!) return ENDS[biome]!;
  }
  return ENDS[Biome.Meadow]!;
}

/** Syllables sometimes fall together into words nobody would live in. */
const AWKWARD = /^(Калека|Кало|Како)/;

function nameFor(world: World, x: number, y: number): string {
  const ends = endings(world.terrain, x, y);
  const id = world.settlements.length + 1;
  for (let salt = 41; ; salt += 3) {
    const pick = (list: string[], k: number) => list[Math.floor(hash2(id, salt + k, world.seed) * list.length)]!;
    const name = pick(STARTS, 0) + pick(MIDS, 1) + pick(ends, 2);
    if (!AWKWARD.test(name) && !world.settlements.some((s) => s.name === name)) return name;
  }
}

function squared(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Standing houses, sorted into groups where one is within reach of the next. */
function groupsOf(houses: House[]): House[][] {
  const left = new Set(houses);
  const groups: House[][] = [];
  for (const first of houses) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (let i = 0; i < group.length; i++) {
      for (const h of left) {
        if (squared(group[i]!, h) > S.reach * S.reach) continue;
        left.delete(h);
        group.push(h);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** The most common value, of equals the one seen first; `skip` does not count. */
function most(values: number[], skip = -1): number {
  const counts = new Map<number, number>();
  for (const v of values) if (v !== skip) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = 0;
  let bestCount = 0;
  for (const [v, count] of counts) {
    if (count <= bestCount) continue;
    best = v;
    bestCount = count;
  }
  return best;
}

/** The house with the shortest way to all others. */
function middleOf(group: House[]): House {
  let best = group[0]!;
  let bestSum = Infinity;
  for (const h of group) {
    let sum = 0;
    for (const o of group) sum += squared(h, o);
    if (sum >= bestSum) continue;
    best = h;
    bestSum = sum;
  }
  return best;
}

/** Called four times a year: finds the settlements among the houses, names new ones, notices what has become of the old. */
export function survey(world: World): void {
  const { settlements, tick } = world;
  const standing = world.houses.filter(isStanding);
  const groups = groupsOf(standing).sort((a, b) => b.length - a.length);
  const present = new Set<number>();
  /** Settlement that is no more -> the one its houses belong to now. */
  const swallowed = new Map<number, number>();
  for (const group of groups) {
    // Houses remember the name of the place. When a place falls apart, the larger part keeps the name.
    let id = most(group.map((h) => h.place), 0);
    if (present.has(id)) id = 0;
    const { x, y } = middleOf(group);
    const tribe = most(group.map((h) => h.tribe));
    if (!id) {
      if (group.length < S.least) {
        for (const h of group) h.place = 0;
        continue;
      }
      id = settlements.length + 1;
      settlements.push({ id, name: nameFor(world, x, y), x, y, tribe, founded: tick, houses: 0, people: 0, empty: 0, ended: 0 });
    }
    present.add(id);
    for (const h of group) {
      if (h.place && h.place !== id) swallowed.set(h.place, id);
      h.place = id;
    }
    const s = settlements[id - 1]!;
    Object.assign(s, { x, y, houses: group.length });
    if (!s.people) s.tribe = tribe;
  }
  countPeople(world, standing);
  for (const s of settlements) {
    if (!present.has(s.id)) {
      if (!s.ended) end(world, s, swallowed.get(s.id));
      s.houses = s.people = 0;
      continue;
    }
    s.empty = s.people ? 0 : s.empty + 1;
    if (s.founded === tick) world.note({ tick, kind: 'settled', tribe: s.tribe, trial: 0, person: 0, place: s.id, wide: s.id === 1 });
    if (!s.ended && s.empty >= S.emptyYears * 4) end(world, s);
    else if (s.ended && s.people) {
      // Somebody has moved into the empty houses, and the place has its old name.
      s.ended = 0;
      world.note({ tick, kind: 'settled', tribe: s.tribe, trial: 0, person: 0, place: s.id, wide: false });
    }
  }
}

function end(world: World, s: Settlement, into?: number): void {
  s.ended = world.tick;
  world.note({ tick: world.tick, kind: into ? 'merged' : 'deserted', tribe: s.tribe, trial: 0, person: 0, place: s.id, ...(into && { into }), wide: false });
}

/** Everybody belongs to the nearest house, and the place to those who are most there, whoever built it. */
function countPeople(world: World, standing: House[]): void {
  const tribes = new Map<number, number[]>();
  for (const c of world.creatures) {
    if (!c.tribe || !c.alive) continue;
    let best: House | null = null;
    let bestD = S.living * S.living;
    for (const h of standing) {
      const d = squared(h, c);
      if (d >= bestD) continue;
      best = h;
      bestD = d;
    }
    if (!best?.place) continue;
    const here = tribes.get(best.place);
    if (here) here.push(c.tribe);
    else tribes.set(best.place, [c.tribe]);
  }
  for (const s of world.settlements) {
    const here = tribes.get(s.id) ?? [];
    s.people = here.length;
    if (!s.people) continue;
    // As many guests as hosts do not make it theirs.
    const tribe = most(here);
    const count = (t: number) => here.filter((o) => o === t).length;
    if (count(tribe) > count(s.tribe)) s.tribe = tribe;
  }
}

/** The settlement of a tribe nearest to a point, or null. */
export function nearestSettlement(world: World, tribe: number, p: { x: number; y: number }): Settlement | null {
  let best: Settlement | null = null;
  for (const s of world.settlements) if (!s.ended && s.tribe === tribe && (!best || squared(s, p) < squared(best, p))) best = s;
  return best;
}

/** Settlements that trails lead to from here without passing through another one. */
export function linkedTo(world: World, from: Settlement): Settlement[] {
  const { paths, houses } = world;
  const n = paths.size;
  const places = new Map<number, number>();
  for (const h of houses) {
    if (!h.place) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) places.set((Math.floor(h.y) + dy) * n + Math.floor(h.x) + dx, h.place);
  }
  const queue = [...places].filter(([, place]) => place === from.id).map(([i]) => i);
  const seen = new Set(queue);
  const found = new Set<number>();
  for (let k = 0; k < queue.length; k++) {
    for (const step of [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1]) {
      const i = queue[k]! + step;
      if (seen.has(i) || i < 0 || i >= n * n) continue;
      seen.add(i);
      const place = places.get(i);
      if (place && place !== from.id) found.add(place);
      else if (place || paths.isTrail(i)) queue.push(i);
    }
  }
  return world.settlements.filter((s) => found.has(s.id));
}
