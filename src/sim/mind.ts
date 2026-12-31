import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { Trait } from './genome.ts';
import { Act, Result, trialKey, trialOf, type ActId } from './things.ts';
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
}

/** Only people have one. */
export interface Mind {
  bag: number[];
  /** Trial -> 1: knows what comes of it, for life. Below 0: believes that nothing does, a doubt that fades. */
  lore: Record<number, number>;
  /** Material -> tile where it was last seen. */
  places: Record<number, number>;
  job: Job | null;
  /** Ticks until curiosity wakes again. */
  rest: number;
  /** A hearth is close by. */
  warm: boolean;
}

export type EventKind = 'found' | 'heard' | 'lost';

/** A line of the chronicle: a tribe discovered, adopted or forgot something. */
export interface Entry {
  tick: number;
  kind: EventKind;
  tribe: number;
  trial: number;
  /** Who did it, 0 when nobody in particular. */
  person: number;
}

export function newMind(): Mind {
  return { bag: [], lore: {}, places: {}, job: null, rest: 0, warm: false };
}

export function copyMind(m: Mind): Mind {
  return {
    bag: [...m.bag], lore: { ...m.lore }, places: { ...m.places }, rest: m.rest, warm: m.warm,
    job: m.job && { ...m.job, take: m.job.take && { ...m.job.take } },
  };
}

/** What a person expects from a trial: undefined if they have no idea. */
export function expects(world: World, m: Mind, key: number): number | undefined {
  const strength = m.lore[key];
  return strength === undefined ? undefined : strength < 0 ? Result.Nothing : world.things.result(trialOf(key));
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
  c.mind!.lore[key] = 1;
  const tribe = world.tribes.get(c.tribe)!;
  if (tribe.lore[key]) return;
  tribe.lore[key] = 1;
  world.note({ tick: world.tick, kind, tribe: c.tribe, trial: key, person: c.id });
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

/** A person tells a neighbour one thing they know. Sociable people talk more. */
export function teach(world: World, c: Creature, pupil: Creature): void {
  const chance = P.teachChance * 2 * c.genome[Trait.Social]! * (pupil.tribe === c.tribe ? 1 : P.strangerTalk);
  if (world.rng.next() >= chance) return;
  const known: number[] = [];
  for (const key in c.mind!.lore) if (c.mind!.lore[key]! > 0) known.push(Number(key));
  if (known.length === 0) return;
  learn(world, pupil, known[world.rng.int(known.length)]!, 'heard');
}

/** Called four times a year: doubts fade, so what failed once is tried again some day. */
export function fade(m: Mind): void {
  for (const k of Object.keys(m.lore)) {
    const key = Number(k);
    if (m.lore[key]! > 0) continue;
    m.lore[key]! *= P.doubtMemory;
    if (m.lore[key]! > -P.forgotten) delete m.lore[key];
  }
}

/** Counts who still knows what. Knowledge that died with its last keeper is lost to the tribe. */
export function recount(world: World): void {
  for (const t of world.tribes.values()) for (const k of Object.keys(t.lore)) t.lore[Number(k)] = 0;
  for (const c of world.creatures) {
    if (!c.mind || !c.alive) continue;
    const { lore } = world.tribes.get(c.tribe)!;
    for (const k of Object.keys(c.mind.lore)) {
      const key = Number(k);
      if (c.mind.lore[key]! > 0) lore[key] = (lore[key] ?? 0) + 1;
    }
  }
  for (const t of world.tribes.values()) {
    for (const k of Object.keys(t.lore)) {
      const key = Number(k);
      if (t.lore[key]) continue;
      delete t.lore[key];
      if (t.count > 0) world.note({ tick: world.tick, kind: 'lost', tribe: t.id, trial: key, person: 0 });
    }
  }
}
