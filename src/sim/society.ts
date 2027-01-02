import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { endTribe, type Tribe } from './tribes.ts';
import type { World } from './world.ts';

const P = CONFIG.people;

interface Point {
  x: number;
  y: number;
}

function squared(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function near(a: Point, b: Point): boolean {
  return squared(a, b) < P.bandReach * P.bandReach;
}

/** Splits people into bands: those who can reach each other from one to the next. */
function bandsOf(people: Creature[]): Creature[][] {
  const left = new Set(people);
  const bands: Creature[][] = [];
  for (const first of people) {
    if (!left.delete(first)) continue;
    const band = [first];
    for (let i = 0; i < band.length; i++) {
      for (const o of left) {
        if (!near(band[i]!, o)) continue;
        left.delete(o);
        band.push(o);
      }
    }
    bands.push(band);
  }
  return bands;
}

/** The band that keeps the old home: with somebody nearest to it, or the largest while there is no home. */
function mainBand(bands: Creature[][], home: Tribe['home']): Creature[] {
  let best = bands[0]!;
  let bestScore = -Infinity;
  for (const band of bands) {
    const score = home ? -Math.min(...band.map((c) => squared(c, home))) : band.length;
    if (score <= bestScore) continue;
    best = band;
    bestScore = score;
  }
  return best;
}

/** The tribe most of the strangers around belong to, when they outnumber the band. Nobody goes over to an enemy. */
function hosts(world: World, people: Creature[], band: Creature[]): number {
  const counts = new Map<number, number>();
  for (const o of people) {
    if (o.tribe !== band[0]!.tribe && !world.relations.of(o.tribe, band[0]!.tribe)?.feud && band.some((c) => near(c, o))) counts.set(o.tribe, (counts.get(o.tribe) ?? 0) + 1);
  }
  let best = 0;
  for (const [tribe, count] of counts) if (count > band.length && count > (counts.get(best) ?? 0)) best = tribe;
  return best;
}

/**
 * Called four times a year. Nobody decides that a tribe splits: a band that has long lived out of reach
 * of the others is a tribe of its own, and a few people who have long lived among strangers become theirs.
 */
export function regroup(world: World): void {
  const people = world.creatures.filter((c) => c.tribe && c.alive);
  for (const t of world.tribes.values()) t.map.fade();
  for (const tribe of [...world.tribes.values()]) {
    if (tribe.ended) continue;
    const members = people.filter((c) => c.tribe === tribe.id);
    if (members.length) {
      const bands = bandsOf(members);
      const main = mainBand(bands, tribe.home);
      for (const band of bands) settleBand(world, tribe, band, band === main, people);
    }
    if (tribe.count === 0) {
      if (!tribe.ended) world.note({ tick: world.tick, kind: 'gone', tribe: tribe.id, trial: 0, person: 0 });
      endTribe(tribe, world.tick);
      world.relations.end(tribe.id);
    } else tribe.home = world.homeOf(tribe.id);
  }
}

function settleBand(world: World, tribe: Tribe, band: Creature[], main: boolean, people: Creature[]): void {
  const few = band.length < P.fewest;
  const host = few ? hosts(world, people, band) : 0;
  let apart = 0;
  for (const c of band) {
    const m = c.mind!;
    m.away = main && !host ? Math.max(0, m.away - 2) : m.away + 1;
    apart += m.away / band.length;
  }
  if (apart < P.apartYears * 4) return;
  if (host) join(world, tribe, world.tribes.get(host)!, band);
  else if (!main && band.length >= P.newTribe) branchOff(world, tribe, band);
}

function branchOff(world: World, parent: Tribe, band: Creature[]): void {
  const child = world.newTribe(parent);
  for (const id of child.met) {
    const trust = id === parent.id ? CONFIG.diplomacy.kinship : (world.relations.of(id, parent.id)?.trust ?? 0) * CONFIG.diplomacy.inherited;
    if (!world.tribes.get(id)!.ended) world.relations.start(child.id, id, trust, world.tick);
  }
  const gone = new Set(band);
  const rest = world.creatures.filter((c) => c.tribe === parent.id && c.alive && !gone.has(c));
  move(band, parent, child);
  // The land goes to those who live closer to it.
  const { land } = world;
  const closest = (list: Creature[], p: Point) => list.reduce((d, c) => Math.min(d, squared(c, p)), Infinity);
  for (let i = 0; i < land.owner.length; i++) {
    if (land.owner[i] === parent.id && closest(band, land.middle(i)) < closest(rest, land.middle(i))) land.owner[i] = child.id;
  }
  for (const h of world.houses) if (h.tribe === parent.id && closest(band, h) < closest(rest, h)) h.tribe = child.id;
  child.home = world.homeOf(child.id);
  world.note({ tick: world.tick, kind: 'split', tribe: child.id, trial: 0, person: 0, other: parent.id });
}

/** Newcomers tell about the places they remember. */
function join(world: World, from: Tribe, to: Tribe, band: Creature[]): void {
  move(band, from, to);
  for (const c of band) for (const tile of Object.values(c.mind!.places)) tellOf(world, from, to, tile);
  meet(world, from, to);
  if (from.count > 0) return;
  const { land } = world;
  for (let i = 0; i < land.owner.length; i++) if (land.owner[i] === from.id) land.owner[i] = to.id;
  for (const h of world.houses) if (h.tribe === from.id) h.tribe = to.id;
  world.note({ tick: world.tick, kind: 'joined', tribe: from.id, trial: 0, person: 0, other: to.id });
  endTribe(from, world.tick);
  world.relations.end(from.id);
}

function move(band: Creature[], from: Tribe, to: Tribe): void {
  for (const c of band) {
    c.tribe = to.id;
    c.mind!.away = 0;
    from.count--;
    to.count++;
  }
}

/** One tribe describes a place to another, as well as they remember it. */
export function tellOf(world: World, from: Tribe, to: Tribe, tile: number): void {
  const n = world.terrain.size;
  to.map.copy(from.map, (tile % n) + 0.5, Math.floor(tile / n) + 0.5, P.hearsay);
}

/** Two tribes learn of each other, from `person` if anybody in particular. */
export function meet(world: World, a: Tribe, b: Tribe, person = 0): void {
  if (a.met.includes(b.id)) return;
  a.met.push(b.id);
  b.met.push(a.id);
  world.relations.start(a.id, b.id, 0, world.tick);
  world.note({ tick: world.tick, kind: 'met', tribe: a.id, trial: 0, person, other: b.id });
}
