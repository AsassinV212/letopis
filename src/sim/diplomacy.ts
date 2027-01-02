import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { waysOf } from './mind.ts';
import { Result } from './things.ts';
import type { World } from './world.ts';

const D = CONFIG.diplomacy;
const YEAR = CONFIG.time.ticksPerYear;

/** What two tribes have agreed on. Every step includes the ones before it. */
export const Pact = { None: 0, Passage: 1, Help: 2, Friendship: 3, Alliance: 4 } as const;
export type PactId = (typeof Pact)[keyof typeof Pact];

/** How two tribes stand to each other. */
export interface Relation {
  /** Tribe ids, the smaller first. */
  a: number;
  b: number;
  /** -100..100. Grows from talks and common children, falls when one is caught taking what is on the land of the other. */
  trust: number;
  pact: PactId;
  /** Those who last gave their word. A deal in words lives as long as one of them. */
  speakers: [number, number];
  /** Tick of the present agreement, and when a signed one runs out. */
  since: number;
  until: number;
  /** Things swapped between their people so far. */
  swaps: number;
  /** Goods lately: thing -> how many more of them went from `a` to `b` than back. */
  flow: Record<number, number>;
  /** Tick since when they are enemies, 0 if they are not. */
  feud: number;
  /** People of `a` and of `b` killed by the other side in this enmity. */
  dead: [number, number];
  /** Tick when the last raid set out, 0 if none has, and until when nobody starts an enmity again. */
  raid: number;
  truce: number;
}

export function isSigned(pact: PactId): boolean {
  return pact >= Pact.Friendship;
}

const keyOf = (a: number, b: number) => Math.min(a, b) * 65536 + Math.max(a, b);

/** All relations of the island, by pair of tribes. Only tribes that have met have one. */
export class Relations {
  readonly all = new Map<number, Relation>();

  of(a: number, b: number): Relation | undefined {
    return this.all.get(keyOf(a, b));
  }

  pact(a: number, b: number): PactId {
    return this.all.get(keyOf(a, b))?.pact ?? Pact.None;
  }

  /** Enemies of a tribe, and those in alliance with it. */
  foesOf(tribe: number): [number, Relation][] {
    return this.those(tribe, (r) => r.feud > 0);
  }

  friendsOf(tribe: number): [number, Relation][] {
    return this.those(tribe, (r) => r.pact === Pact.Alliance);
  }

  private those(tribe: number, fits: (r: Relation) => boolean): [number, Relation][] {
    const list: [number, Relation][] = [];
    for (const r of this.all.values()) if ((r.a === tribe || r.b === tribe) && fits(r)) list.push([r.a === tribe ? r.b : r.a, r]);
    return list;
  }

  start(a: number, b: number, trust: number, tick: number): void {
    this.all.set(keyOf(a, b), { a: Math.min(a, b), b: Math.max(a, b), trust, pact: Pact.None, speakers: [0, 0], since: tick, until: 0, swaps: 0, flow: {}, feud: 0, dead: [0, 0], raid: 0, truce: 0 });
  }

  /** A tribe is no more. */
  end(tribe: number): void {
    for (const [key, r] of this.all) if (r.a === tribe || r.b === tribe) this.all.delete(key);
  }
}

function change(r: Relation, by: number): void {
  r.trust = Math.min(100, Math.max(-100, r.trust + by));
}

export function resent(r: Relation, by: number): void {
  change(r, -by);
}

function canSign(world: World, c: Creature): boolean {
  return waysOf(world, c.mind!).some((w) => w.gives === Result.Sign);
}

/** How freely people of two tribes talk; 1 is as among their own. Those in a grudge have little to say to each other, enemies nothing. */
export function opennessTo(r: Relation | undefined): number {
  if (r?.feud) return 0;
  return D.openness[r?.pact ?? Pact.None]! * Math.min(1, 1 + (r?.trust ?? 0) / 100);
}

/** Two strangers have talked: they trust each other a little more and may come to terms for their tribes. */
export function parley(world: World, c: Creature, o: Creature): void {
  const r = world.relations.of(c.tribe, o.tribe);
  if (!r) return;
  // The closer they are already, the less one more talk adds.
  change(r, D.talk * (1 - r.trust / 100));
  const next = (r.pact + 1) as PactId;
  const signs = canSign(world, c) && canSign(world, o);
  if (next <= Pact.Alliance && r.trust >= D.trustFor[next]! && (!isSigned(next) || signs) && world.tick - r.since >= (r.pact ? D.patienceYears * YEAR : 0)) {
    r.pact = next;
    r.since = world.tick;
    r.until = isSigned(next) ? world.tick + D.termYears * YEAR : 0;
    r.speakers = [c.id, o.id];
    const first = ![...world.relations.all.values()].some((q) => q !== r && q.pact);
    world.note({ tick: world.tick, kind: 'pact', tribe: c.tribe, trial: 0, person: c.id, other: o.tribe, pact: next, wide: isSigned(next) || first });
  } else if (r.pact && !isSigned(r.pact)) {
    // Whoever talks to the neighbours now knows what was agreed on and passes it on.
    r.speakers = [c.id, o.id];
  } else if (r.pact && signs && r.until - world.tick < D.renewYears * YEAR) {
    r.until = world.tick + D.termYears * YEAR;
    r.speakers = [c.id, o.id];
  }
}

/** People of two tribes have swapped `give` for `get`, and both are content. */
export function befriend(world: World, c: Creature, o: Creature, give: number, get: number): void {
  const r = world.relations.of(c.tribe, o.tribe);
  if (!r) return;
  change(r, CONFIG.trade.trust * (1 - r.trust / 100));
  const way = c.tribe === r.a ? 1 : -1;
  r.flow[give] = (r.flow[give] ?? 0) + way;
  r.flow[get] = (r.flow[get] ?? 0) - way;
  if (r.swaps++) return;
  const first = ![...world.relations.all.values()].some((q) => q !== r && q.swaps);
  world.note({ tick: world.tick, kind: 'trade', tribe: c.tribe, trial: 0, person: c.id, other: o.tribe, goods: [give, get], wide: first });
}

/** A child of parents from two tribes makes them kin. */
export function intermarry(world: World, a: number, b: number): void {
  const r = a !== b && world.relations.of(a, b);
  if (r) change(r, D.child);
}

/**
 * Somebody takes what grows, stands or runs on the land of others. It is resented if one of the owners sees it,
 * unless they have at least agreed on `allowed`: guests may pick, but only friends may hunt and fell trees.
 */
export function trespass(world: World, c: Creature, x: number, y: number, allowed: PactId): void {
  const owner = world.land.ownerAt(x, y);
  if (!owner || owner === c.tribe) return;
  const r = world.relations.of(owner, c.tribe);
  if (!r || r.pact >= allowed) return;
  let seen = false;
  world.grid.near(x, y, D.watchful, (o) => {
    if (!seen && o.tribe === owner && o.alive) seen = (o.x - x) ** 2 + (o.y - y) ** 2 < D.watchful ** 2;
  });
  if (seen) change(r, -D.offence);
}

/** Called four times a year: feelings cool, words die with those who gave them, papers run out. */
export function keepWord(world: World): void {
  for (const r of world.relations.all.values()) {
    r.trust *= D.cooling;
    for (const t of Object.keys(r.flow).map(Number)) {
      r.flow[t]! *= CONFIG.trade.memory;
      if (Math.abs(r.flow[t]!) < 0.2) delete r.flow[t];
    }
    if (!r.pact) continue;
    const forgotten = isSigned(r.pact) ? world.tick > r.until : !r.speakers.some((id) => world.byId.has(id));
    if (!forgotten && r.trust >= D.trustFor[r.pact]! - D.slack) continue;
    world.note({
      tick: world.tick, kind: forgotten ? 'lapsed' : 'broken', tribe: r.a, trial: 0, person: 0, other: r.b, pact: r.pact, wide: isSigned(r.pact),
    });
    // Broken trust costs one step, a forgotten deal has to be made anew.
    r.pact = forgotten && !isSigned(r.pact) ? Pact.None : ((r.pact - 1) as PactId);
    r.since = world.tick;
    r.until = isSigned(r.pact) ? world.tick + D.termYears * YEAR : 0;
    if (!isSigned(r.pact) && r.pact) {
      // What is left is as good as a word given today, by the oldest of each side.
      r.speakers = [elder(world, r.a), elder(world, r.b)];
    }
  }
}

function elder(world: World, tribe: number): number {
  let best: Creature | null = null;
  for (const c of world.creatures) if (c.alive && c.tribe === tribe && (!best || c.age > best.age)) best = c;
  return best?.id ?? 0;
}
