import { CONFIG } from '../config.ts';
import { maxEnergy, type Creature } from './creature.ts';
import { resent, type Relation } from './diplomacy.ts';
import { Trait } from './genome.ts';
import { nearestHouse, roomAround, type House } from './houses.ts';
import { waysOf, type Entry, type Job, type Trip } from './mind.ts';
import { nearestSettlement } from './settlements.ts';
import { Act, Result } from './things.ts';
import { keep, weaponOf } from './work.ts';
import type { World } from './world.ts';

const F = CONFIG.feud;
const P = CONFIG.people;
const YEAR = CONFIG.time.ticksPerYear;
/** Used over and over: whoever stands within reach. */
const around: Creature[] = [];

function isGrown(c: Creature): boolean {
  return c.age >= c.maturity;
}

/** The tribe this person is on the way to raid, 0 if none. */
export function raidOf(c: Creature): number {
  return c.mind?.job?.trip?.raid?.tribe ?? 0;
}

/** Called four times a year: those who would have children but have no room for them blame the strangers around. */
export function jostle(world: World): void {
  /** Tribe -> the others who crowd it -> the sum of their shares among the neighbours of everyone who feels crowded. */
  const shares = new Map<number, Map<number, number>>();
  const counts = new Map<number, number>();
  for (const c of world.creatures) {
    if (!c.tribe || !c.alive || !isGrown(c)) continue;
    counts.clear();
    let all = 0;
    const count = world.grid.within(c.x, c.y, P.territory, around);
    for (let i = 0; i < count; i++) {
      const { tribe, alive } = around[i]!;
      if (!tribe || !alive || around[i] === c) continue;
      all++;
      if (tribe !== c.tribe) counts.set(tribe, (counts.get(tribe) ?? 0) + 1);
    }
    if (!counts.size || all - roomAround(world, c, P.territory) <= P.crowd) continue;
    let mine = shares.get(c.tribe);
    if (!mine) shares.set(c.tribe, (mine = new Map()));
    for (const [tribe, n] of counts) mine.set(tribe, (mine.get(tribe) ?? 0) + n / all);
  }
  for (const [tribe, others] of shares) {
    const { count } = world.tribes.get(tribe)!;
    for (const [other, share] of others) {
      const r = world.relations.of(tribe, other);
      if (r) resent(r, (F.crowding * share) / count);
    }
  }
}

/** Called four times a year: grudges that have grown too heavy turn into enmity, losses and years wear it down. */
export function weigh(world: World): void {
  const { tick } = world;
  for (const r of world.relations.all.values()) {
    if (!r.feud) {
      if (r.trust > F.from || r.pact || tick < r.truce) continue;
      r.feud = tick;
      r.dead = [0, 0];
      world.note({ tick, kind: 'feud', tribe: r.a, trial: 0, person: 0, other: r.b, ...between(world, r) });
      continue;
    }
    const lost = (side: 0 | 1) => r.dead[side] / (r.dead[side] + world.tribes.get(side ? r.b : r.a)!.count);
    const weary = F.weary * Math.max(lost(0), lost(1)) + (F.wearyYear * (tick - r.feud)) / YEAR;
    if (weary < -r.trust) continue;
    world.note({ tick, kind: 'peace', tribe: r.a, trial: 0, person: 0, other: r.b, dead: r.dead[0] + r.dead[1], ...between(world, r) });
    r.feud = 0;
    r.trust = F.peace;
    r.truce = tick + F.truceYears * YEAR;
  }
}

/** Halfway between two homes, if that is dry land. */
function between(world: World, r: Relation): { x: number; y: number } | null {
  const a = world.tribes.get(r.a)!.home;
  const b = world.tribes.get(r.b)!.home;
  if (!a || !b) return null;
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  return world.terrain.isLand(x, y) ? { x, y } : null;
}

/** What somebody is worth in a fight. */
function might(c: Creature): number {
  return c.health * c.size * (1 + P.weaponBlow * weaponOf(c));
}

export const Stance = { Ignore: 0, Fight: 1, Avoid: 2 } as const;
export type StanceId = (typeof Stance)[keyof typeof Stance];

/** What to do about the nearest grown enemy in sight, `d` tiles away. `seen` holds `count` creatures within sight. */
export function stanceTo(world: World, c: Creature, foe: Creature, d: number, seen: readonly Creature[], count: number): StanceId {
  const raids = raidOf(c) > 0;
  const atHome = world.land.ownerAt(c.x, c.y) === c.tribe;
  // Neighbours who mind their own business are let alone unless they come close, and who pulls down a house looks at little else.
  const busy = raids && c.mind!.job?.trip && c.mind!.job.done > 0;
  const reach = busy ? F.brush : raids || raidOf(foe) ? c.vision : atHome ? F.watch : F.brush;
  if (d > reach) return Stance.Ignore;
  if (c.health < F.faint) return Stance.Avoid;
  let mine = might(c);
  let theirs = 0;
  for (let i = 0; i < count; i++) {
    const o = seen[i]!;
    if (o === c || !o.tribe || !o.alive || !isGrown(o)) continue;
    if (o.tribe === c.tribe) mine += might(o);
    else if (o.tribe === foe.tribe) theirs += might(o);
  }
  const nerve = (raids || atHome ? F.nerve : 1) * (1.5 - c.genome[Trait.Social]!);
  return mine * nerve >= theirs ? Stance.Fight : Stance.Avoid;
}

/** The raid that is going on between two tribes. */
function raidNow(world: World, r: Relation): Entry | undefined {
  const { chronicle, tick } = world;
  if (!r.raid || tick - r.raid > 2 * F.raidYears * YEAR) return undefined;
  for (let i = chronicle.length - 1; i >= 0 && chronicle[i]!.tick >= r.raid; i--) {
    const e = chronicle[i]!;
    if (e.kind === 'raid' && ((e.tribe === r.a && e.other === r.b) || (e.tribe === r.b && e.other === r.a))) return e;
  }
  return undefined;
}

/** The first clash of a raid puts it into the chronicle. */
export function noteRaid(world: World, c: Creature): Entry | undefined {
  const enemy = raidOf(c);
  const r = world.relations.of(c.tribe, enemy);
  if (!r?.feud) return undefined;
  const known = raidNow(world, r);
  if (known) return known;
  const place = nearestSettlement(world, enemy, c);
  const raid: Entry = { tick: world.tick, kind: 'raid', tribe: c.tribe, trial: 0, person: c.id, other: enemy, wide: false };
  if (place && squared(place, c) < 4 * CONFIG.settlements.living ** 2) raid.place = place.id;
  world.note(raid);
  return raid;
}

/** Somebody has killed an enemy: takes what they carried, and the dead are not forgotten, by their friends neither. */
export function slay(world: World, c: Creature, foe: Creature): void {
  c.mind!.slain++;
  for (const t of foe.mind!.bag) keep(world, c, t);
  foe.mind!.bag = [];
  const r = world.relations.of(c.tribe, foe.tribe);
  if (!r) return;
  r.dead[foe.tribe === r.a ? 0 : 1]++;
  resent(r, F.blood);
  const raid = raidNow(world, r);
  if (raid) raid.dead = (raid.dead ?? 0) + 1;
  for (const [friend, tie] of world.relations.friendsOf(foe.tribe)) {
    const other = friend === c.tribe ? undefined : world.relations.of(friend, c.tribe);
    if (other && tie.trust > other.trust) resent(other, F.blood * F.sympathy);
  }
}

function travel(world: World, at: { x: number; y: number }, trip: Trip): Job {
  return { take: null, act: Act.Join, a: -1, b: -1, x: at.x, y: at.y, done: 0, until: world.tick + F.raidYears * YEAR, trial: false, food: false, trip };
}

function squared(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function isFit(c: Creature): boolean {
  return isGrown(c) && c.health > F.fit && c.energy > F.fed * maxEnergy(c) && weaponOf(c) > 0 && !c.mind!.job?.trip;
}

/**
 * Nobody commands. Somebody with a weapon and a grudge wants to go and calls those around, and who feels like it comes along.
 * They go for the nearest place of the enemy that so many can take, or stay at home.
 */
export function musterRaid(world: World, c: Creature): Job | null {
  const { rng, tick } = world;
  const foes = world.relations.foesOf(c.tribe);
  if (!foes.length || !isFit(c) || rng.next() >= F.raidChance * (1.5 - c.genome[Trait.Social]!)) return null;
  const party: Creature[] = [];
  const count = world.grid.within(c.x, c.y, F.call, around);
  for (let i = 0; i < count; i++) {
    const o = around[i]!;
    if (o !== c && o.alive && o.tribe === c.tribe && isFit(o) && rng.next() < 1.3 - o.genome[Trait.Social]!) party.push(o);
  }
  const force = party.length + 1;
  if (force < F.party) return null;
  let goal: { x: number; y: number } | null = null;
  let feud: Relation | null = null;
  let enemy = 0;
  for (const [tribe, r] of foes) {
    if (r.raid && tick - r.raid < F.pauseYears * YEAR) continue;
    for (const at of placesOf(world, tribe)) {
      if (at.people > force * F.dare || squared(at, c) > F.reach * F.reach || (goal && squared(goal, c) <= squared(at, c)) || !isDryWay(world, c, at)) continue;
      goal = at;
      feud = r;
      enemy = tribe;
    }
  }
  if (!goal) return null;
  feud!.raid = tick;
  const { x, y } = goal;
  const join = (o: Creature) => travel(world, c, { deal: null, back: { x: o.x, y: o.y }, raid: { tribe: enemy, x, y, start: tick + F.gatherTicks, halt: false } });
  for (const o of party) {
    o.mind!.job = join(o);
    o.mind!.pending = null;
  }
  return join(c);
}

/** On the way raiders keep together: whoever is ahead waits for those in sight who have fallen behind. Once a house of the enemy is in sight, they make for it. */
export function march(world: World, c: Creature, seen: readonly Creature[], count: number): void {
  const job = c.mind!.job;
  const raid = job?.trip?.raid;
  if (!raid) return;
  raid.halt = false;
  if (raid.start || job.done) return;
  const house = targetFor(world, c, raid.tribe, c.vision);
  if (house) {
    job.x = house.x;
    job.y = house.y;
    job.done = 1;
    return;
  }
  const mine = Math.sqrt(squared(raid, c));
  for (let i = 0; i < count && !raid.halt; i++) {
    const o = seen[i]!;
    raid.halt = o.tribe === c.tribe && o.alive && raidOf(o) === raid.tribe && Math.sqrt(squared(raid, o)) > mine + F.straggle;
  }
}

/** The nearest house of the enemy. In a settlement it does not matter who built it but who lives there. */
function targetFor(world: World, c: Creature, enemy: number, reach: number): House | null {
  return nearestHouse(world, c, reach, (h) => (world.settlements[h.place - 1] ?? h).tribe === enemy);
}

/** Nobody has boats: with a bay in between a party would only stand on the shore. Cutting a corner of the coast does no harm. */
function isDryWay(world: World, from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  const steps = Math.ceil(Math.sqrt(squared(from, to)));
  let wet = 0;
  for (let k = 1; k < steps; k++) {
    if (!world.terrain.isLand(from.x + ((to.x - from.x) * k) / steps, from.y + ((to.y - from.y) * k) / steps)) wet++;
  }
  return wet < 2;
}

/** Where a tribe lives and how many are there: its settlements, or its home while it has none. */
function placesOf(world: World, tribe: number): { x: number; y: number; people: number }[] {
  const places = world.settlements.filter((s) => s.tribe === tribe && !s.ended && s.people);
  const { home, count } = world.tribes.get(tribe)!;
  return places.length ? places : home ? [{ ...home, people: count }] : [];
}

/** Turns a raider back home. */
export function retreat(world: World, c: Creature): void {
  const back = c.mind!.job?.trip?.back;
  c.mind!.job = back ? travel(world, back, { deal: null, back: null }) : null;
}

/** At the gathering place raiders wait for each other. Among the houses of the enemy, with nobody left to fight, each brings one down and goes home. */
export function plunder(world: World, c: Creature, job: Job): void {
  const { tribe: enemy, x, y, start } = job.trip!.raid!;
  if (start) {
    if (world.tick < start) return;
    // Who comes too late stays at home.
    if (world.tick > start + F.gatherTicks / 2) return retreat(world, c);
    job.trip!.raid!.start = 0;
    job.x = x;
    job.y = y;
    return;
  }
  const raid = noteRaid(world, c);
  if (!raid || ++job.done > F.stayTicks) return retreat(world, c);
  const house = targetFor(world, c, enemy, F.razeReach);
  if (!house) {
    if (job.done > F.razeTicks) retreat(world, c);
  } else if (squared(house, c) > 1.5) {
    job.x = house.x;
    job.y = house.y;
  } else if (job.done >= F.razeTicks) {
    raze(world, c, house);
    raid.burnt = (raid.burnt ?? 0) + 1;
    raid.sign ??= 'burnt';
    retreat(world, c);
  }
}

function raze(world: World, c: Creature, house: House): void {
  world.houses = world.houses.filter((h) => h !== house);
  if (waysOf(world, c.mind!).some((w) => w.gives === Result.Fire)) world.lightHearth(house.x, house.y);
}
