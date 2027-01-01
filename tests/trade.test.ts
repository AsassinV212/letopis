import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { maxEnergy, type Creature } from '../src/sim/creature.ts';
import { learn, waysOf } from '../src/sim/mind.ts';
import { loadWorld, saveWorld } from '../src/sim/serialize.ts';
import { meet } from '../src/sim/society.ts';
import { Act, Form, Mat, thing, trialKey } from '../src/sim/things.ts';
import { barter, recall } from '../src/sim/trade.ts';
import { doWork, findWork, forage } from '../src/sim/work.ts';
import { World } from '../src/sim/world.ts';

const SPEAR = thing(Mat.Flint, Form.Hafted);
const KNIFE = thing(Mat.Flint, Form.Edge);
const DIGGER = thing(Mat.Wood, Form.Edge);
const MEAT = thing(Mat.Meat);

/** One grown person of each of two tribes that have met. */
function pair(): { w: World; a: Creature; b: Creature } {
  const w = new World(11, [3, 3]);
  meet(w, w.tribes.get(1)!, w.tribes.get(2)!);
  const [a, b] = [1, 2].map((id) => w.creatures.find((c) => c.tribe === id)!);
  for (const c of [a!, b!]) {
    c.age = c.maturity * 2;
    c.energy = maxEnergy(c) * 0.9;
    c.mind!.rest = 1e9;
  }
  b!.x = a!.x;
  b!.y = a!.y;
  w.grid.rebuild(w.creatures);
  return { w, a: a!, b: b! };
}

test('people swap when both are better off, and only then', () => {
  const { w, a, b } = pair();
  a.mind!.bag = [SPEAR, SPEAR];
  b.mind!.bag = [DIGGER, DIGGER];
  barter(w, a, b);
  expect(a.mind!.bag.sort()).toEqual([SPEAR, DIGGER].sort());
  expect(b.mind!.bag.sort()).toEqual([SPEAR, DIGGER].sort());
  expect(w.swaps).toBe(1);
  // Now each has what they need.
  barter(w, a, b);
  expect(w.swaps).toBe(1);
  // Nobody gives their only spear for a knife.
  a.mind!.bag = [SPEAR];
  b.mind!.bag = [KNIFE];
  barter(w, a, b);
  expect(w.swaps).toBe(1);
});

test('the price depends on who asks: the hungry give a tool for meat, the well fed do not', () => {
  const { w, a, b } = pair();
  for (const c of [a, b]) learn(w, c, trialKey(Act.Eat, MEAT, -1, 0), 'found');
  a.mind!.bag = [SPEAR, DIGGER];
  b.mind!.bag = [MEAT, MEAT];
  barter(w, a, b);
  expect(w.swaps).toBe(0);
  a.energy = maxEnergy(a) * 0.1;
  barter(w, a, b);
  expect(w.swaps).toBe(1);
  expect(a.mind!.bag).toContain(MEAT);
  expect(a.mind!.bag).toContain(SPEAR);
});

test('trade between tribes builds trust, enters the chronicle once and is remembered by both', () => {
  const { w, a, b } = pair();
  const r = w.relations.of(1, 2)!;
  a.mind!.bag = [SPEAR, SPEAR];
  b.mind!.bag = [DIGGER, DIGGER];
  barter(w, a, b);
  expect(r.trust).toBeGreaterThan(0);
  expect(r).toMatchObject({ swaps: 1, flow: { [SPEAR]: 1, [DIGGER]: -1 } });
  expect(w.chronicle.filter((e) => e.kind === 'trade')).toHaveLength(1);
  expect(a.mind!.deals).toMatchObject([{ give: SPEAR, get: DIGGER, tribe: 2 }]);
  expect(b.mind!.deals).toMatchObject([{ give: DIGGER, get: SPEAR, tribe: 1 }]);
  // Those who bear a grudge do not deal.
  r.trust = CONFIG.trade.grudge - 1;
  a.mind!.bag = [SPEAR, SPEAR];
  b.mind!.bag = [DIGGER, DIGGER];
  barter(w, a, b);
  expect(r.swaps).toBe(1);
});

test('who cannot make a thing goes where it was to be had, swaps and walks home', () => {
  const { w, a, b } = pair();
  const m = a.mind!;
  const home = { x: a.x, y: a.y };
  const there = w.terrain.landTiles.map((i) => ({ x: (i % w.terrain.size) + 0.5, y: Math.floor(i / w.terrain.size) + 0.5 }))
    .find((p) => Math.hypot(p.x - a.x, p.y - a.y) > 15 && Math.hypot(p.x - a.x, p.y - a.y) < 25)!;
  Object.assign(b, there);
  w.grid.rebuild(w.creatures);
  m.bag = [DIGGER, DIGGER];
  b.mind!.bag = [SPEAR, SPEAR];
  findWork(w, a);
  expect(m.job?.trip ?? null).toBeNull();
  m.job = null;
  recall(m.deals, { give: DIGGER, get: SPEAR, tribe: 2, ...there });
  expect(waysOf(w, m)).toHaveLength(0);
  findWork(w, a);
  expect(m.job).toMatchObject({ ...there, trip: { deal: { give: DIGGER, get: SPEAR }, back: home } });
  // Hunger breaks the trip off, but it is not forgotten. Neither is it when the world is saved.
  const trip = m.job;
  learn(w, a, trialKey(Act.Eat, MEAT, -1, 0), 'found');
  m.bag.push(MEAT);
  a.energy = maxEnergy(a) * 0.5;
  forage(w, a);
  expect(m.job).toMatchObject({ act: Act.Eat, food: true });
  expect(loadWorld(JSON.parse(JSON.stringify(saveWorld(w)))).byId.get(a.id)!.mind!.pending).toEqual(trip);
  m.job = null;
  findWork(w, a);
  expect(m.job).toEqual(trip);
  Object.assign(a, there);
  w.grid.rebuild(w.creatures);
  doWork(w, a);
  expect(m.bag).toContain(SPEAR);
  expect(m.job).toMatchObject({ ...home, trip: { deal: null, back: null } });
  Object.assign(a, home);
  doWork(w, a);
  expect(m.job).toBeNull();
});

test('a deal nobody wants any more is forgotten', () => {
  const { w, a, b } = pair();
  const m = a.mind!;
  m.bag = [DIGGER, DIGGER];
  b.mind!.bag = [];
  recall(m.deals, { give: DIGGER, get: SPEAR, tribe: 2, x: a.x, y: a.y });
  findWork(w, a);
  for (let k = 0; k < CONFIG.trade.stayTicks + 5; k++) if (m.job?.trip?.deal) doWork(w, a);
  expect(m.deals).toEqual([]);
});
