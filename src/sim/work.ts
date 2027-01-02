import { CONFIG } from '../config.ts';
import { Action, type ActionId } from './brain.ts';
import { maxEnergy, type Creature } from './creature.ts';
import { isPlant } from './finds.ts';
import { musterRaid, plunder, raidOf } from './feud.ts';
import { Trait } from './genome.ts';
import { Pact, trespass } from './diplomacy.ts';
import { build, buildingSite, isStanding, nearestHouse } from './houses.ts';
import { doubt, expects, learn, loreKey, notePlace, waysOf, witness, type Deal, type Job, type Mind, type Trip } from './mind.ts';
import {
  Act, Form, LOG, Mat, Result, TREE, burnHeat, burnLength, formOf, hardness, isDigger, materialOf, thing, usedUp, weaponPower, type ActId,
} from './things.ts';
import { exchange, findPartner } from './trade.ts';
import type { Hearth, World } from './world.ts';

const P = CONFIG.people;
const T = CONFIG.trade;
const YEAR = CONFIG.time.ticksPerYear;
/** A weapon is worth the trouble when it is this much better than the own one. */
const BETTER = 1.1;
/** A tile with more trees than this gives wood. */
const WOODED = 0.4;

export function bestWeapon(m: Mind): number {
  let best = -1;
  for (const t of m.bag) if (weaponPower(t) > 0 && (best < 0 || weaponPower(t) > weaponPower(best))) best = t;
  return best;
}

export function weaponOf(c: Creature): number {
  const t = c.mind ? bestWeapon(c.mind) : -1;
  return t < 0 ? 0 : weaponPower(t);
}

/** How many times more a person gets out of plants thanks to the tool in the bag. */
export function diggingOf(c: Creature): number {
  return c.mind?.bag.some(isDigger) ? P.digging : 1;
}

function squared(dx: number, dy: number): number {
  return dx * dx + dy * dy;
}

function drop(m: Mind, t: number): void {
  const i = m.bag.indexOf(t);
  if (i >= 0) m.bag.splice(i, 1);
}

/** Puts a thing into the bag. Out of a full one falls the oldest of the things that mean least to this person. */
export function keep(world: World, c: Creature, t: number): void {
  const m = c.mind!;
  while (m.bag.length >= P.bag) {
    const weapon = bestWeapon(m);
    const uses = usesOf(world, c);
    const worth = m.bag.map((o, i) => {
      if (o === weapon) return Infinity;
      const others = [-1, t, o, ...m.bag.filter((_, k) => k !== i)];
      // The harder a thing that has not been tried out yet, the more it promises.
      return Math.max(uses.get(o) ?? 0, others.some((b) => untried(world, m, null, o, b).length) ? hardness(o) : 0);
    });
    m.bag.splice(worth.indexOf(Math.min(...worth)), 1);
  }
  m.bag.push(t);
}

/** What a digging stick, a log for a house and a stone for a road are worth in the bag, next to the power of weapons (up to 1). */
export const DIGGER_WORTH = 0.3;
const HOUSE_WORTH = 2;
const ROAD_WORTH = 0.15;

/** Thing -> how good the best thing is that this person knows how to make of it: weapons better than their own, tools, a house. */
export function usesOf(world: World, c: Creature): Map<number, number> {
  const m = c.mind!;
  const uses = new Map<number, number>();
  const ways = waysOf(world, m).filter(({ gives }) => gives >= 0 || gives === Result.House || gives === Result.Road);
  for (const { gives } of ways) {
    if (gives === Result.House) uses.set(gives, HOUSE_WORTH);
    else if (gives === Result.Road) uses.set(gives, ROAD_WORTH);
    else if (isDigger(gives)) uses.set(gives, DIGGER_WORTH);
    else if (weaponPower(gives) > weaponOf(c) * BETTER) uses.set(gives, weaponPower(gives));
  }
  let more = true;
  while (more) {
    more = false;
    for (const { a, b, gives } of ways) {
      const power = uses.get(gives) ?? 0;
      for (const t of [a, b]) {
        if (t < 0 || power <= (uses.get(t) ?? 0)) continue;
        uses.set(t, power);
        more = true;
      }
    }
  }
  return uses;
}

type Idea = [ActId, number, number];

/** What this person has not tried yet with `a`, alone or together with `b`. */
function untried(world: World, m: Mind, hearth: Hearth | null, a: number, b = -1): Idea[] {
  const isNew = (act: ActId, heat = 0) => m.lore[loreKey(world, act, a, b, heat)] === undefined;
  const ideas: Idea[] = [];
  if (b < 0) {
    if (formOf(a) !== Form.Raw && formOf(a) !== Form.Cooked) return ideas;
    if (a !== LOG && isNew(Act.Eat)) ideas.push([Act.Eat, a, b]);
    if (hearth && isNew(Act.Heat, heatOf(hearth))) ideas.push([Act.Heat, a, b]);
  } else if (a === TREE || b === TREE) {
    if (formOf(a === TREE ? b : a) === Form.Edge && isNew(Act.Hit)) ideas.push([Act.Hit, a, b]);
  } else if (a === LOG || b === LOG) {
    // Too heavy to strike with. It can only be laid upon another.
    if (a === b && isNew(Act.Join)) ideas.push([Act.Join, a, b]);
  } else if (Math.min(hardness(a), hardness(b)) >= 0.1 && formOf(a) !== Form.Hafted && formOf(b) !== Form.Hafted) {
    // One feels at once that soft things neither strike nor hold.
    if (isNew(Act.Hit)) ideas.push([Act.Hit, a, b]);
    if (isNew(Act.Join)) ideas.push([Act.Join, a, b]);
  }
  return ideas;
}

function nearestHearth(world: World, c: Creature, reach: number): Hearth | null {
  let best: Hearth | null = null;
  let bestD = reach * reach;
  for (const h of world.hearths) {
    const d = squared(h.x - c.x, h.y - c.y);
    if (d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/** The nearest place in sight that keeps the cold away: a fire or a house. */
export function shelterInSight(world: World, c: Creature): { x: number; y: number } | null {
  const hearth = hearthInSight(world, c);
  const reach = hearth ? Math.sqrt(squared(hearth.x - c.x, hearth.y - c.y)) : c.vision;
  return nearestHouse(world, c, reach, isStanding) ?? hearth;
}

export function hearthInSight(world: World, c: Creature): Hearth | null {
  return world.hearths.length ? nearestHearth(world, c, c.vision) : null;
}

export function heatOf(h: Hearth): number {
  return h.hot > 0 ? CONFIG.materials.coal.burn : CONFIG.materials.wood.burn;
}

/** Used over and over: whoever is around. */
const neighbours: Creature[] = [];

/** Things in sight: material -> nearest tile. Remembers the places as well. */
function lookAround(world: World, c: Creature): Map<number, number> {
  const { finds, tick } = world;
  const { trees, burning } = world.plants;
  const { kind } = finds;
  const n = world.terrain.size;
  const seen = new Map<number, number>();
  const nearest = new Map<number, number>();
  const r = c.vision;
  /** Plants that somebody nearer is already walking to. */
  const taken = new Set<number>();
  const count = world.grid.around(c.x, c.y, r, neighbours);
  for (let k = 0; k < count; k++) {
    const o = neighbours[k]!;
    const job = o.mind ? o.mind.job : null;
    if (!job || !job.take || o === c) continue;
    if (squared(job.x - o.x, job.y - o.y) < squared(job.x - c.x, job.y - c.y)) taken.add(job.take.tile);
  }
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(c.x - r));
  const y1 = Math.min(n - 1, Math.floor(c.y + r));
  const x1 = Math.min(n - 1, Math.floor(c.x + r));
  let woodD = Infinity;
  let wood = -1;
  for (let y = Math.max(0, Math.floor(c.y - r)); y <= y1; y++) {
    const dy = squared(y + 0.5 - c.y, 0);
    for (let x = x0; x <= x1; x++) {
      const i = y * n + x;
      const isFind = kind[i]! > 0;
      if (!isFind && trees[i]! <= WOODED) continue;
      const dx = x + 0.5 - c.x;
      const d = dy + dx * dx;
      if (d >= r2 || burning[i]) continue;
      if (!isFind) {
        if (d < woodD) {
          woodD = d;
          wood = i;
        }
        continue;
      }
      const m = finds.at(i, tick);
      if (m >= 0 && d < (nearest.get(m) ?? Infinity) && !(isPlant(m) && taken.has(i))) {
        nearest.set(m, d);
        seen.set(m, i);
      }
    }
  }
  if (wood >= 0) seen.set(Mat.Wood, wood);
  const tribe = world.tribes.get(c.tribe)!;
  for (const [m, i] of seen) {
    c.mind!.places[m] = i;
    notePlace(world, tribe, m, i);
  }
  return seen;
}

/** Where to find a material: the place this person remembers, else the one marked on the map of the tribe if it is not too far. */
function placeOf(world: World, c: Creature, material: number): number | undefined {
  const own = c.mind!.places[material];
  if (own !== undefined) return own;
  const tile = world.tribes.get(c.tribe)!.places[material];
  if (tile === undefined) return undefined;
  const n = world.terrain.size;
  const reach = c.speed * YEAR * 0.4;
  return squared((tile % n) + 0.5 - c.x, Math.floor(tile / n) + 0.5 - c.y) < reach * reach ? tile : undefined;
}

/** Nothing is there, or no way leads there: strike the place out. */
function forgetPlace(world: World, c: Creature, material: number, tile: number): void {
  delete c.mind!.places[material];
  const { places } = world.tribes.get(c.tribe)!;
  if (places[material] === tile) delete places[material];
}

function takeFrom(world: World, material: number, tile: number, trial: boolean): Job {
  const n = world.terrain.size;
  return {
    take: { tile }, act: Act.Eat, a: thing(material), b: -1,
    x: (tile % n) + 0.5, y: Math.floor(tile / n) + 0.5, done: 0, until: world.tick + YEAR * 0.6, trial, food: false,
  };
}

function workHere(world: World, c: Creature, act: ActId, a: number, b: number, trial: boolean, hearth: Hearth | null = null): Job {
  return { take: null, act, a, b, x: hearth ? hearth.x : c.x, y: hearth ? hearth.y : c.y, done: 0, until: world.tick + YEAR * 0.6, trial, food: false };
}

/** Fells the tree on a tile. */
function fell(world: World, tool: number, tile: number, trial: boolean): Job {
  return { ...takeFrom(world, Mat.Wood, tile, trial), take: null, act: Act.Hit, a: TREE, b: tool };
}

/** The first of the things a trial needs that is not in the bag, or -1. */
function lacks(m: Mind, a: number, b: number): number {
  if (a !== TREE && !m.bag.includes(a)) return a;
  return b >= 0 && (a === b ? m.bag.indexOf(a) === m.bag.lastIndexOf(a) : !m.bag.includes(b)) ? b : -1;
}

/** The next thing to do to get `goal`, using nothing but what this person knows. Null: no idea how. */
function stepTowards(world: World, c: Creature, goal: number, depth = 0): Job | null {
  const m = c.mind!;
  if (depth > 5) return null;
  if (goal >= 0 && formOf(goal) === Form.Raw) {
    const tile = placeOf(world, c, materialOf(goal));
    if (tile !== undefined) return takeFrom(world, materialOf(goal), tile, false);
  }
  for (const { act, a, b, heat, gives } of waysOf(world, m)) {
    if (gives !== goal || act === Act.Eat) continue;
    const missing = lacks(m, a, b);
    let step: Job | null;
    if (missing >= 0) step = missing === goal ? null : stepTowards(world, c, missing, depth + 1);
    else if (a === TREE) {
      const tile = placeOf(world, c, Mat.Wood);
      step = tile === undefined ? null : fell(world, b, tile, false);
    } else if (act !== Act.Heat) step = workHere(world, c, act, a, b, false);
    else {
      const hearth = nearestHearth(world, c, c.vision * 2);
      if (hearth && heatOf(hearth) >= heat) step = workHere(world, c, act, a, b, false, hearth);
      else step = hearth ? feedFire(world, c, hearth, heat) : stepTowards(world, c, Result.Fire, depth + 1);
    }
    if (step) return step;
  }
  // What one cannot come by alone, others may give for something else.
  for (const deal of m.deals) {
    if (deal.get !== goal || deal.give === goal || world.relations.of(c.tribe, deal.tribe)?.feud || squared(deal.x - c.x, deal.y - c.y) > T.reach * T.reach) continue;
    const step = m.bag.includes(deal.give) ? tripFor(world, c, deal) : stepTowards(world, c, deal.give, depth + 1);
    if (step) return step;
  }
  return null;
}

/** Goes to where the thing was to be had before, with what they took for it. */
function tripFor(world: World, c: Creature, deal: Deal): Job {
  return travel(world, deal, { deal: { ...deal }, back: { x: c.x, y: c.y } });
}

function travel(world: World, { x, y }: { x: number; y: number }, trip: Trip): Job {
  return { take: null, act: Act.Join, a: -1, b: -1, x, y, done: 0, until: world.tick + T.tripYears * YEAR, trial: false, food: false, trip };
}

/** With nothing else to do, people now and then go and see how those in the next settlements live. Nobody goes where they are not welcome. */
function visit(world: World, c: Creature): Job | null {
  if (c.age < c.maturity || world.rng.next() >= T.visitChance * 2 * c.genome[Trait.Social]!) return null;
  const near = world.settlements.filter((s) => {
    if (s.ended || (s.tribe !== c.tribe && !world.relations.pact(s.tribe, c.tribe))) return false;
    const d = squared(s.x - c.x, s.y - c.y);
    return d > T.market * T.market && d < T.reach * T.reach;
  });
  if (!near.length) return null;
  near.sort((p, q) => squared(p.x - c.x, p.y - c.y) - squared(q.x - c.x, q.y - c.y) || p.id - q.id);
  return travel(world, near[world.rng.int(Math.min(T.neighbours, near.length))]!, { deal: null, back: { x: c.x, y: c.y } });
}

/** Hotter fuel burns longer as well. */
function burnTicks(fuel: number): number {
  return P.fuelTicks * burnLength(fuel);
}

/** Brings the known fuel that is worth the trip most, among those that burn at least this hot. */
function feedFire(world: World, c: Creature, hearth: Hearth, heat: number): Job | null {
  const m = c.mind!;
  const n = world.terrain.size;
  let best = -1;
  let bestGain = -Infinity;
  for (const { a, gives } of waysOf(world, m)) {
    if (gives !== Result.Fuel || burnHeat(a) < heat) continue;
    let gain = burnTicks(a);
    if (!m.bag.includes(a)) {
      const tile = placeOf(world, c, materialOf(a));
      if (tile === undefined) continue;
      gain -= (2 * Math.sqrt(squared((tile % n) + 0.5 - c.x, Math.floor(tile / n) + 0.5 - c.y))) / c.speed;
    }
    if (gain > bestGain) {
      best = a;
      bestGain = gain;
    }
  }
  if (best < 0) return null;
  if (m.bag.includes(best)) return workHere(world, c, Act.Heat, best, -1, false, hearth);
  return takeFrom(world, materialOf(best), placeOf(world, c, materialOf(best))!, false);
}

/** Night and frost make people want a fire, if they know how to make one. */
function tendFire(world: World, c: Creature): Job | null {
  const hearth = nearestHearth(world, c, c.vision);
  if (hearth) return hearth.fuel < P.fuelTicks * 0.6 ? feedFire(world, c, hearth, 1) : null;
  if (!world.climate.night && world.climate.temperature > 0) return null;
  return stepTowards(world, c, Result.Fire);
}

/** The best weapon this person knows how to come by. */
function betterWeapon(world: World, c: Creature): Job | null {
  const m = c.mind!;
  const own = weaponOf(c);
  const known: number[] = [];
  for (const { gives } of waysOf(world, m)) {
    if (gives >= 0 && weaponPower(gives) > own * BETTER && !known.includes(gives)) known.push(gives);
  }
  for (const { get } of m.deals) if (weaponPower(get) > own * BETTER && !known.includes(get)) known.push(get);
  known.sort((x, y) => weaponPower(y) - weaponPower(x) || x - y);
  for (const t of known) {
    const step = stepTowards(world, c, t);
    if (step) return step;
  }
  return null;
}

/** A roof over the head: for those who have learned what logs are good for. */
function buildHouse(world: World, c: Creature): Job | null {
  if (!waysOf(world, c.mind!).some((w) => w.gives === Result.House)) return null;
  const site = buildingSite(world, c);
  const step = site && stepTowards(world, c, Result.House);
  return step && step.a === LOG && step.b === LOG ? { ...step, x: site.x, y: site.y } : step;
}

/** A stick to dig with, for those who know how to sharpen one. */
function getDigger(world: World, c: Creature): Job | null {
  return c.mind!.bag.some(isDigger) ? null : stepTowards(world, c, thing(Mat.Wood, Form.Edge));
}

/** Where everybody walks the ground turns to mud. Those who know what stones are good for lay them there. */
function pave(world: World, c: Creature): Job | null {
  if (!waysOf(world, c.mind!).some((w) => w.gives === Result.Road)) return null;
  const tile = world.paths.busiest(c.x, c.y, CONFIG.paths.paveReach);
  if (tile < 0) return null;
  const n = world.terrain.size;
  const step = stepTowards(world, c, Result.Road);
  return step && !step.take && step.act === Act.Hit && step.b < 0 ? { ...step, x: (tile % n) + 0.5, y: Math.floor(tile / n) + 0.5 } : step;
}

/** Curiosity: does something with the things at hand that has not been tried yet, or fetches a thing that promises something new. */
function tinker(world: World, c: Creature, seen: Map<number, number>): Job | null {
  const m = c.mind!;
  const { rng } = world;
  const hearth = hearthInSight(world, c);
  const ideas = m.bag.flatMap((a, i) => [
    ...untried(world, m, hearth, a), ...m.bag.slice(i + 1).flatMap((b) => untried(world, m, hearth, a, b)),
  ]);
  if (world.paths.isTrail(tileOf(world, c))) {
    // Ground that has been trodden hard bears a blow.
    for (const t of m.bag) if (formOf(t) === Form.Raw && hardness(t) >= 0.1 && t !== LOG && m.lore[loreKey(world, Act.Hit, t, -1, 0)] === undefined) ideas.push([Act.Hit, t, -1]);
  }
  const tree = seen.get(Mat.Wood);
  if (tree !== undefined) ideas.push(...m.bag.flatMap((tool) => untried(world, m, null, TREE, tool)));
  if (ideas.length) {
    const [act, a, b] = ideas[rng.int(ideas.length)]!;
    if (a === TREE) return fell(world, b, tree!, true);
    return workHere(world, c, act, a, b, true, act === Act.Heat ? hearth : null);
  }
  const fresh = [...seen.keys()].filter((k) => {
    const t = thing(k);
    return untried(world, m, hearth, t).length || m.bag.some((b) => untried(world, m, hearth, t, b).length);
  });
  // One log is only a log. What could two of them be?
  const again = tree !== undefined && m.bag.includes(LOG) && untried(world, m, null, LOG, LOG).length ? stepTowards(world, c, LOG) : null;
  if (again && rng.int(fresh.length + 1) === 0) return again;
  if (fresh.length === 0) return null;
  const material = fresh[rng.int(fresh.length)]!;
  return takeFrom(world, material, seen.get(material)!, true);
}

/** The energy, as a share of the most, below which hunger comes before any plan. Raiders eat their fill before they set out. */
function enduranceOf(c: Creature): number {
  const { trip } = c.mind?.job ?? {};
  if (trip?.raid) return trip.raid.start ? CONFIG.feud.fill : CONFIG.feud.endurance;
  return trip ? T.endurance : P.peckish;
}

/** Whether nothing presses, so that there is time for the things planned. */
export function isSpare(c: Creature, action: ActionId): boolean {
  if (action === Action.Herd) return true;
  // A raid does not fall apart because somebody is in the mood for something else.
  if (raidOf(c) && (action === Action.Mate || action === Action.Hunt)) return true;
  if (action === Action.Rest) return c.health > P.fitForWork;
  // Travellers do not stop at every bush.
  return action === Action.Graze && c.energy > maxEnergy(c) * enduranceOf(c);
}

/** Plans what this person needs or is curious about. False: nothing to do, go and see the island. */
export function findWork(world: World, c: Creature): boolean {
  const m = c.mind!;
  if (m.job && !m.job.food) return true;
  if (m.pending) {
    m.job = m.pending;
    m.pending = null;
    return true;
  }
  if (c.age < c.maturity * 0.5) return false;
  const seen = lookAround(world, c);
  m.job = tendFire(world, c) ?? (weaponOf(c) ? null : betterWeapon(world, c)) ?? buildHouse(world, c) ?? getDigger(world, c) ??
    musterRaid(world, c) ?? betterWeapon(world, c) ?? pave(world, c) ?? (m.rest <= 0 ? tinker(world, c, seen) : null) ?? visit(world, c);
  return m.job !== null;
}

/** A hungry person eats from the bag, goes to food they know, and in need tries the unknown. */
export function forage(world: World, c: Creature): boolean {
  const m = c.mind!;
  if (m.job?.food) return true;
  const share = c.energy / maxEnergy(c);
  if (share > (raidOf(c) ? enduranceOf(c) : P.peckish)) return false;
  const job = findFood(world, c, share < P.desperate);
  if (!job) return false;
  job.food = true;
  if (m.job?.trip) m.pending = m.job;
  m.job = job;
  return true;
}

function findFood(world: World, c: Creature, desperate: boolean): Job | null {
  const m = c.mind!;
  const good = (t: number) => expects(world, m, loreKey(world, Act.Eat, t, -1, 0)) === Result.Food;
  const hearth = hearthInSight(world, c);
  /** Better on the fire: this person knows how to cook it and that it is good then. */
  const cooks = (t: number) => {
    const meal = thing(materialOf(t), Form.Cooked);
    return hearth !== null && good(meal) && expects(world, m, loreKey(world, Act.Heat, t, -1, heatOf(hearth))) === meal;
  };
  for (const t of m.bag) {
    if (cooks(t)) return workHere(world, c, Act.Heat, t, -1, false, hearth);
    if (good(t)) return workHere(world, c, Act.Eat, t, -1, false);
  }
  const seen = lookAround(world, c);
  let unknown = -1;
  for (const [material, tile] of seen) {
    if (!isPlant(material)) continue;
    if (good(thing(material)) || cooks(thing(material))) return takeFrom(world, material, tile, false);
    if (m.lore[loreKey(world, Act.Eat, thing(material), -1, 0)] === undefined) unknown = material;
  }
  if (!desperate || unknown < 0) return null;
  return m.bag.includes(thing(unknown)) ? workHere(world, c, Act.Eat, thing(unknown), -1, true) : takeFrom(world, unknown, seen.get(unknown)!, true);
}

/** Who has eaten from a carcass knows that meat is food, and takes a piece along. */
export function cutPiece(world: World, c: Creature, carcass: { meat: number }): void {
  const m = c.mind!;
  if (carcass.meat < P.meatPiece * 1.2) return;
  const piece = m.bag.includes(thing(Mat.Meat)) ? thing(Mat.Bone) : thing(Mat.Meat);
  if (m.bag.includes(piece)) return;
  carcass.meat -= P.meatPiece;
  keep(world, c, piece);
  learn(world, c, loreKey(world, Act.Eat, thing(Mat.Meat), -1, 0), 'found');
}

function tileOf(world: World, { x, y }: { x: number; y: number }): number {
  return Math.floor(y) * world.terrain.size + Math.floor(x);
}

/** The way is blocked or took too long. */
export function giveUp(world: World, c: Creature): void {
  const { job, deals } = c.mind!;
  if (job?.trip?.deal) {
    // Nobody there wants it any more.
    const { get, tribe } = job.trip.deal;
    c.mind!.deals = deals.filter((d) => d.get !== get || d.tribe !== tribe);
  } else if (job?.take) forgetPlace(world, c, materialOf(job.a), job.take.tile);
  else if (job?.a === TREE) forgetPlace(world, c, Mat.Wood, tileOf(world, job));
  c.mind!.job = null;
}

export function wearWeapon(world: World, c: Creature): void {
  const t = bestWeapon(c.mind!);
  if (world.rng.next() < P.weaponBreak * (1.1 - hardness(t))) drop(c.mind!, t);
}

/** One sees from afar that somebody else was quicker. */
export function isGone(world: World, c: Creature, { take, a, x, y }: Job): boolean {
  if (!take || squared(x - c.x, y - c.y) > c.vision * c.vision) return false;
  return !hasThing(world, materialOf(a), take.tile);
}

function hasThing(world: World, material: number, tile: number): boolean {
  if (material === Mat.Wood) return world.plants.trees[tile]! > WOODED;
  return world.finds.at(tile, world.tick) === material;
}

/** Does the work itself once the person stands at the place. */
export function doWork(world: World, c: Creature): void {
  const m = c.mind!;
  const job = m.job!;
  if (job.trip) {
    arrive(world, c, job, job.trip);
    return;
  }
  if (job.take) {
    m.job = null;
    take(world, c, materialOf(job.a), job.take.tile, job.food);
    // Picked out of hunger: taste it at once.
    if (job.food && job.trial) m.job = { ...workHere(world, c, Act.Eat, job.a, -1, true), food: true };
    return;
  }
  if (++job.done < workTime(job)) return;
  m.job = null;
  tryOut(world, c, job);
}

/** Among the others: walks up to somebody, to swap as planned or just to talk, and goes home in the end. */
function arrive(world: World, c: Creature, job: Job, { deal, back }: Trip): void {
  const m = c.mind!;
  if (raidOf(c)) return plunder(world, c, job);
  if (!back) {
    m.job = null;
    return;
  }
  const home = () => (m.job = travel(world, back, { deal: null, back: null }));
  if (job.done++ > T.stayTicks || (deal && !m.bag.includes(deal.give))) {
    if (deal) giveUp(world, c);
    home();
    return;
  }
  if (job.done % 10 !== 1) return;
  const other = findPartner(world, c, deal);
  if (!other) return;
  if (squared(other.x - c.x, other.y - c.y) > P.talkRange * P.talkRange) {
    job.x = other.x;
    job.y = other.y;
  } else if (deal) {
    exchange(world, c, other, deal.give, deal.get);
    home();
  }
}

function workTime({ act, a, b }: Job): number {
  if (act === Act.Eat) return P.eatTicks;
  if (a === TREE) return P.fellTicks / hardness(b);
  return act === Act.Join && a === LOG && b === LOG ? P.buildTicks : P.workTicks;
}

function take(world: World, c: Creature, material: number, tile: number, food: boolean): void {
  const m = c.mind!;
  if (!hasThing(world, material, tile)) {
    forgetPlace(world, c, material, tile);
    return;
  }
  if (material === Mat.Wood) world.plants.trees[tile]! -= 0.03;
  else world.finds.pick(tile, world.tick);
  trespass(world, c, c.x, c.y, Pact.Passage);
  // What is about to be eaten stays in the hand.
  if (food) m.bag.push(thing(material));
  else keep(world, c, thing(material));
}

function tryOut(world: World, c: Creature, job: Job): void {
  const { act, a, b, trial } = job;
  const m = c.mind!;
  const { rng, climate } = world;
  const hearth = act === Act.Heat ? nearestHearth(world, c, 1.6) : null;
  if (act === Act.Heat && !hearth) return;
  if (lacks(m, a, b) >= 0) return;
  const { trees } = world.plants;
  if (a === TREE && trees[tileOf(world, job)]! <= WOODED) {
    forgetPlace(world, c, Mat.Wood, tileOf(world, job));
    return;
  }
  const heat = hearth ? heatOf(hearth) : 0;
  const key = loreKey(world, act, a, b, heat);
  let result = world.things.result({ act, a, b, heat });
  // Rubbing wood takes luck and dry weather, sparks need only something dry around.
  if (result === Result.Fire) {
    const luck = (act === Act.Join ? P.rubChance : 0.6) * Math.min(1.5, 1 / Math.max(0.3, climate.rain));
    if (rng.next() >= luck) result = Result.Nothing;
  }
  // On loose ground a stone sinks in and is gone.
  if (result === Result.Road && !world.paths.isTrail(tileOf(world, job))) result = Result.Nothing;
  if (trial) m.rest = P.trialPauseYears * YEAR * (1.5 - c.genome[Trait.Curiosity]!);
  const knows = result !== Result.Nothing;
  if (knows) learn(world, c, key, 'found');
  else doubt(c, key);
  if (trial) witness(world, c, key, knows);
  if (!knows) return;

  for (const t of usedUp({ act, a, b, heat }, result)) drop(m, t);
  if (result >= 0) {
    if (a === TREE) {
      trees[tileOf(world, job)]! -= P.felled;
      trespass(world, c, job.x, job.y, Pact.Friendship);
    }
    keep(world, c, result);
  } else if (result === Result.House) {
    build(world, c, 2);
  } else if (result === Result.Road) {
    world.paths.pave(tileOf(world, job));
  } else if (result === Result.Sign) {
    // Lines that mean something to whoever knows them. What they are good for shows when tribes come to terms.
  } else if (result === Result.Fire) {
    world.lightHearth(c.x, c.y);
  } else if (result === Result.Fuel) {
    hearth!.fuel = Math.min(P.hearthMax, hearth!.fuel + burnTicks(a));
    if (burnHeat(a) > CONFIG.materials.wood.burn) hearth!.hot = burnTicks(a);
  } else {
    c.energy = Math.min(maxEnergy(c), c.energy + world.things.foodOf(a) * P.foodEnergy);
    c.health -= world.things.poisonOf(a) * P.poisonHarm;
    if (c.health <= 0) world.kill(c, 'poison');
  }
}
