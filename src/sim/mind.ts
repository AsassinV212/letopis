import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { Trait } from './genome.ts';
import { opennessTo, parley, type PactId } from './diplomacy.ts';
import type { Sign } from './events.ts';
import { meet, tellOf } from './society.ts';
import { barter, recall } from './trade.ts';
import { Act, Result, trialKey, trialOf, type ActId, type Trial } from './things.ts';
import type { Tribe } from './tribes.ts';
import type { World } from './world.ts';

const P = CONFIG.people;

/** What a person is busy with: walking to a place, then taking something there or working with what is in the bag. */
export interface Job {
  /** Tile to take `a` from; null means a trial or handiwork `act` with `a` and `b`. */
  take: { tile: number } | null;
  act: ActId;
  a: number;
  b: number;
  x: number;
  y: number;
  /** Ticks of work done. */
  done: number;
  /** Tick when the person gives up. */
  until: number;
  /** Curiosity rather than need. */
  trial: boolean;
  /** Done by the hungry instead of grazing; everything else is done while exploring. */
  food: boolean;
  /** A long way to other people, or back from them. */
  trip?: Trip | null;
}

export interface Trip {
  /** What is to be swapped there; null when one merely wants to see how the neighbours are doing. */
  deal: Deal | null;
  /** Where to return to afterwards; null on the way back. */
  back: { x: number; y: number } | null;
  raid?: Raid;
}

/** A raid: people gather at a place, set out together at tick `start` and go for the enemy at (x, y). */
export interface Raid {
  tribe: number;
  x: number;
  y: number;
  start: number;
  /** Stands still until those who have fallen behind come up. */
  halt: boolean;
}

/** Strangers at a place have taken one thing for another before, and may again. */
export interface Deal {
  give: number;
  get: number;
  x: number;
  y: number;
  tribe: number;
}

/** Something a person knows how to do, and what it gives. */
export interface Way extends Trial {
  key: number;
  gives: number;
}

/** Only people have one. */
export interface Mind {
  bag: number[];
  /** Trial -> 1: knows what comes of it, for life. Below 0: believes that nothing does, a doubt that fades. */
  lore: Record<number, number>;
  /** What `waysOf` has made of the lore; undefined when it has to be read anew. Not saved. */
  ways: Way[] | undefined;
  /** Material -> tile where it was last seen. */
  places: Record<number, number>;
  /** Where strangers swap what for what, the latest last. */
  deals: Deal[];
  job: Job | null;
  /** A trip broken off to look for food; it goes on afterwards. */
  pending: Job | null;
  /** Ticks until curiosity wakes again. */
  rest: number;
  /** A hearth is close by. */
  warm: boolean;
  /** Quarters of a year spent away from the rest of the tribe; time at home makes up for it. */
  away: number;
  /** Enemies killed. */
  slain: number;
}

/** What happens to knowledge, to tribes and to kinds of animals. */
export type EventKind = 'found' | 'heard' | 'lost' | 'split' | 'joined' | 'met' | 'gone' | 'pact' | 'broken' | 'lapsed' |
  'settled' | 'merged' | 'deserted' | 'trade' | 'extinct' |
  'feud' | 'raid' | 'peace';

/** A line of the chronicle. `trial` means something only for the first three kinds. */
export interface Entry {
  tick: number;
  kind: EventKind;
  /** 0 when no tribe has to do with it. */
  tribe: number;
  trial: number;
  /** Who did it, 0 when nobody in particular. */
  person: number;
  /** The other tribe: the one split from, joined, met, agreed or traded with. */
  other?: number;
  /** What was agreed on, broken off or forgotten. */
  pact?: PactId;
  /** What `tribe` gave to `other` and what it got for it. */
  goods?: [number, number];
  /** The settlement it happened to, and the one it became part of. */
  place?: number;
  into?: number;
  /** People killed and houses destroyed in a raid or in a whole enmity. */
  dead?: number;
  burnt?: number;
  /** The species that is no more. */
  species?: number;
  /** Where it happened, in tiles; missing when nobody can tell. */
  x?: number;
  y?: number;
  /** Only great events have one: it marks the place on the map. */
  sign?: Sign;
  /** Nobody else on the island knew it before, or nobody knows it any more. */
  wide?: boolean;
}

export function newMind(): Mind {
  return { bag: [], lore: {}, ways: undefined, places: {}, deals: [], job: null, pending: null, rest: 0, warm: false, away: 0, slain: 0 };
}

export function copyMind(m: Mind): Mind {
  return {
    bag: [...m.bag], lore: { ...m.lore }, ways: undefined, places: { ...m.places }, rest: m.rest, warm: m.warm, away: m.away ?? 0, slain: m.slain ?? 0,
    deals: (m.deals ?? []).map((d) => ({ ...d })),
    job: m.job && copyJob(m.job), pending: m.pending ? copyJob(m.pending) : null,
  };
}

function copyJob(job: Job): Job {
  const { take, trip } = job;
  return { ...job, take: take && { ...take }, trip: trip && { ...trip, ...(trip.raid && { raid: { ...trip.raid } }), deal: trip.deal && { ...trip.deal }, back: trip.back && { ...trip.back } } };
}

/** What a person expects from a trial: undefined if they have no idea. */
export function expects(world: World, m: Mind, key: number): number | undefined {
  const strength = m.lore[key];
  return strength === undefined ? undefined : strength < 0 ? Result.Nothing : world.things.resultOf(key);
}

/** Everything this person knows how to do. They think of it all the time, so it is kept ready. */
export function waysOf(world: World, m: Mind): Way[] {
  if (m.ways) return m.ways;
  m.ways = [];
  for (const k in m.lore) {
    const key = Number(k);
    if (m.lore[key]! > 0) m.ways.push({ ...trialOf(key), key, gives: world.things.resultOf(key) });
  }
  return m.ways;
}

/** Knowing that meat cooks in a wood fire is the same as knowing it for a hotter one. */
export function loreKey(world: World, act: ActId, a: number, b: number, heat: number): number {
  if (act === Act.Heat) {
    const mild = CONFIG.materials.wood.burn;
    if (heat > mild && world.things.result({ act, a, b, heat: mild }) !== Result.Nothing) return trialKey(act, a, b, mild);
    return trialKey(act, a, b, heat);
  }
  return trialKey(act, a, b, 0);
}

/** Remembers that something comes of a trial. The first of a tribe to know enters the chronicle. */
export function learn(world: World, c: Creature, key: number, kind: 'found' | 'heard'): void {
  const m = c.mind!;
  if (!(m.lore[key]! > 0)) m.ways = undefined;
  m.lore[key] = 1;
  const tribe = world.tribes.get(c.tribe)!;
  if (tribe.lore[key]) return;
  const wide = !isKnown(world, key);
  tribe.lore[key] = 1;
  world.note({ tick: world.tick, kind, tribe: c.tribe, trial: key, person: c.id, wide });
}

function isKnown(world: World, key: number): boolean {
  for (const t of world.tribes.values()) if (t.lore[key]) return true;
  return false;
}

/** Remembers that nothing came of it. One failure does not shake what someone has seen work. */
export function doubt(c: Creature, key: number): void {
  const { lore } = c.mind!;
  if (!(lore[key]! > 0)) lore[key] = -1;
}

/** Everyone of the tribe who stands near sees what came of a trial. */
export function witness(world: World, c: Creature, key: number, knows: boolean): void {
  world.grid.near(c.x, c.y, P.talkRange, (o) => {
    if (o === c || !o.alive || !o.mind || o.tribe !== c.tribe) return;
    const dx = o.x - c.x;
    const dy = o.y - c.y;
    if (dx * dx + dy * dy > P.talkRange * P.talkRange) return;
    if (knows) learn(world, o, key, 'found');
    else doubt(o, key);
  });
}

/** A person tells a neighbour one thing they know, and they swap things if it suits both. Sociable people talk more. */
export function teach(world: World, c: Creature, pupil: Creature): void {
  const openness = pupil.tribe === c.tribe ? 1 : opennessTo(world.relations.of(c.tribe, pupil.tribe));
  const chance = P.teachChance * 2 * c.genome[Trait.Social]! * openness;
  if (world.rng.next() >= chance) return;
  const known = waysOf(world, c.mind!);
  if (c.tribe !== pupil.tribe) {
    describe(world, world.tribes.get(c.tribe)!, world.tribes.get(pupil.tribe)!, c.id);
    parley(world, c, pupil);
  }
  barter(world, c, pupil);
  const { deals } = c.mind!;
  if (known.length + deals.length === 0) return;
  const topic = world.rng.int(known.length + deals.length);
  if (topic < known.length) learn(world, pupil, known[topic]!.key, 'heard');
  else if (deals[topic - known.length]!.tribe !== pupil.tribe) recall(pupil.mind!.deals, { ...deals[topic - known.length]! });
}

/** Strangers tell each other where on the island to find something, and what the land looks like there. */
function describe(world: World, from: Tribe, to: Tribe, person: number): void {
  meet(world, from, to, person);
  const materials = Object.keys(from.places).map(Number);
  if (materials.length === 0) return;
  const m = materials[world.rng.int(materials.length)]!;
  const tile = from.places[m]!;
  tellOf(world, from, to, tile);
  notePlace(world, to, m, tile);
}

/** Marks a find on the map of the tribe unless one closer to home is marked already. */
export function notePlace(world: World, tribe: Tribe, material: number, tile: number): void {
  const old = tribe.places[material];
  if (old === tile) return;
  const n = world.terrain.size;
  const far = (i: number) => (tribe.home ? ((i % n) + 0.5 - tribe.home.x) ** 2 + (Math.floor(i / n) + 0.5 - tribe.home.y) ** 2 : 0);
  if (old === undefined || far(tile) < far(old)) tribe.places[material] = tile;
}

/** Called four times a year: doubts fade, so what failed once is tried again some day. */
export function fade(m: Mind): void {
  const { lore } = m as { lore: Record<string, number> };
  for (const key in lore) {
    if (lore[key]! > 0) continue;
    lore[key]! *= P.doubtMemory;
    if (lore[key]! > -P.forgotten) delete lore[key];
  }
}

/** Counts who still knows what. Knowledge that died with its last keeper is lost to the tribe. */
export function recount(world: World): void {
  for (const t of world.tribes.values()) for (const k of Object.keys(t.lore)) t.lore[Number(k)] = 0;
  for (const c of world.creatures) {
    if (!c.mind || !c.alive) continue;
    const { lore } = world.tribes.get(c.tribe)!;
    for (const { key } of waysOf(world, c.mind)) lore[key] = (lore[key] ?? 0) + 1;
  }
  for (const t of world.tribes.values()) {
    for (const k of Object.keys(t.lore)) {
      const key = Number(k);
      if (t.lore[key]) continue;
      delete t.lore[key];
      if (t.count > 0) world.note({ tick: world.tick, kind: 'lost', tribe: t.id, trial: key, person: 0, wide: !isKnown(world, key) });
    }
  }
}
