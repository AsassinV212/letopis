import { CONFIG } from '../config.ts';
import { maxEnergy, type Creature } from './creature.ts';
import { befriend } from './diplomacy.ts';
import { roofsShort } from './houses.ts';
import { expects, loreKey, type Deal } from './mind.ts';
import { nearestSettlement } from './settlements.ts';
import { Act, LOG, Result, isDigger, weaponPower } from './things.ts';
import { DIGGER_WORTH, usesOf } from './work.ts';
import type { World } from './world.ts';

const T = CONFIG.trade;
/** Used over and over: whoever stands within reach. */
const around: Creature[] = [];

function squared(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** What someone thinks of things. It depends on what they know, carry and lack, so no two people agree on a price. */
interface Taste {
  /** Thing -> worth of the best thing they could make of it. */
  uses: Map<number, number>;
  /** Food worth of a thing, 0 for what they would not eat. */
  food: Map<number, number>;
  hunger: number;
  /** Whether they need logs; undefined until it matters. */
  builds: boolean | undefined;
}

function tasteOf(world: World, c: Creature): Taste {
  return { uses: usesOf(world, c), food: new Map(), hunger: Math.max(0, 1 - c.energy / maxEnergy(c)), builds: undefined };
}

function foodOf(world: World, c: Creature, taste: Taste, t: number): number {
  let food = taste.food.get(t);
  if (food === undefined) {
    food = expects(world, c.mind!, loreKey(world, Act.Eat, t, -1, 0)) === Result.Food ? world.things.foodOf(t) : 0;
    taste.food.set(t, food);
  }
  return food * (T.foodFull + (T.foodHungry - T.foodFull) * taste.hunger * taste.hunger);
}

/** What a bag is worth to somebody. Only the best weapon and one digging stick count, for one has but two hands. */
function worthOf(world: World, c: Creature, taste: Taste, bag: readonly number[]): number {
  let weapon = 0;
  let digger = 0;
  let sum = 0;
  let logs = 0;
  for (let i = 0; i < bag.length; i++) {
    const t = bag[i]!;
    weapon = Math.max(weapon, weaponPower(t));
    if (isDigger(t)) digger = DIGGER_WORTH;
    sum += foodOf(world, c, taste, t);
    if (t === LOG) {
      // One log is no wall.
      taste.builds ??= roofsShort(world, c);
      if (taste.builds && logs++ < 2) sum += T.parts * logs;
    } else if (bag.indexOf(t) === i) sum += T.parts * Math.min(1, taste.uses.get(t) ?? 0);
  }
  return weapon + digger + sum;
}

/** The bag after giving `give` away for `get`. */
function swapped(bag: readonly number[], give: number, get: number): number[] {
  const out = [...bag];
  out[out.indexOf(give)] = get;
  return out;
}

/** The swap that leaves both better off, judged by the one who gains less; null if there is none. Either thing can be fixed. */
function bargain(world: World, c: Creature, o: Creature, wantGive = -1, wantGet = -1): { give: number; get: number } | null {
  const mine = c.mind!.bag;
  const theirs = o.mind!.bag;
  if (!mine.length || !theirs.length) return null;
  const myTaste = tasteOf(world, c);
  const myWorth = worthOf(world, c, myTaste, mine);
  let theirTaste: Taste | null = null;
  let theirWorth = 0;
  let best: { give: number; get: number } | null = null;
  let bestGain: number = T.gain;
  for (const give of new Set(mine)) {
    if (wantGive >= 0 && give !== wantGive) continue;
    for (const get of new Set(theirs)) {
      if (get === give || (wantGet >= 0 && get !== wantGet)) continue;
      const myGain = worthOf(world, c, myTaste, swapped(mine, give, get)) - myWorth;
      if (myGain < bestGain) continue;
      // Mostly there is nothing one would want, and no need to ask the other.
      if (!theirTaste) {
        theirTaste = tasteOf(world, o);
        theirWorth = worthOf(world, o, theirTaste, theirs);
      }
      const gain = Math.min(myGain, worthOf(world, o, theirTaste, swapped(theirs, get, give)) - theirWorth);
      if (gain < bestGain) continue;
      best = { give, get };
      bestGain = gain;
    }
  }
  return best;
}

/** Both hand over what they agreed on. Strangers remember where a thing can be had and for what. */
export function exchange(world: World, c: Creature, o: Creature, give: number, get: number): void {
  const mine = c.mind!;
  const theirs = o.mind!;
  mine.bag = swapped(mine.bag, give, get);
  theirs.bag = swapped(theirs.bag, get, give);
  world.swaps++;
  if (c.tribe === o.tribe) return;
  recall(mine.deals, { give, get, tribe: o.tribe, ...placeOf(world, o) });
  recall(theirs.deals, { give: get, get: give, tribe: c.tribe, ...placeOf(world, c) });
  befriend(world, c, o, give, get);
}

/** Where to look for somebody like that again: the settlement of their people nearest to here, or just here. */
function placeOf(world: World, c: Creature): { x: number; y: number } {
  const { x, y } = nearestSettlement(world, c.tribe, c) ?? c;
  return { x, y };
}

/** Remembers a deal, the latest last. A better known place for the same thing takes the place of the old one. */
export function recall(deals: Deal[], deal: Deal): void {
  const old = deals.findIndex((d) => d.get === deal.get && d.tribe === deal.tribe);
  if (old >= 0) deals.splice(old, 1);
  deals.push(deal);
  if (deals.length > T.remembered) deals.shift();
}

/** Two people talk: if each has what the other would rather have, they swap. */
export function barter(world: World, c: Creature, o: Creature): void {
  if (c.tribe !== o.tribe && (world.relations.of(c.tribe, o.tribe)?.trust ?? 0) < T.grudge) return;
  const deal = bargain(world, c, o);
  if (deal) exchange(world, c, o, deal.give, deal.get);
}

/** Looks around a settlement for somebody who would swap as agreed before, or with no deal in mind for anybody to talk to. */
export function findPartner(world: World, c: Creature, deal: Deal | null): Creature | null {
  let best: Creature | null = null;
  const count = world.grid.within(c.x, c.y, T.market, around);
  for (let i = 0; i < count; i++) {
    const o = around[i]!;
    if (o === c || !o.alive || !o.mind || (deal && !o.mind.bag.includes(deal.get))) continue;
    if (best && squared(o, c) >= squared(best, c)) continue;
    if (!deal || bargain(world, c, o, deal.give, deal.get)) best = o;
  }
  return best;
}

/** What one side brings and the other gives lately: goods by how many, the most common first. */
export function goodsOf(flow: Record<number, number>, sign: 1 | -1): number[] {
  return Object.keys(flow).map(Number).filter((t) => flow[t]! * sign >= 0.5).sort((a, b) => (flow[b]! - flow[a]!) * sign || a - b);
}
