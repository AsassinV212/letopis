import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import type { Creature } from '../src/sim/creature.ts';
import { roomAround } from '../src/sim/houses.ts';
import { expects, learn } from '../src/sim/mind.ts';
import { loadWorld, saveWorld, type Save } from '../src/sim/serialize.ts';
import { Act, Form, LOG, Mat, Result, TREE, Things, thing, trialKey } from '../src/sim/things.ts';
import { doWork, findWork } from '../src/sim/work.ts';
import { World } from '../src/sim/world.ts';

const P = CONFIG.people;
const KNIFE = thing(Mat.Flint, Form.Edge);
const tileOf = (w: World, p: { x: number; y: number }) => Math.floor(p.y) * w.terrain.size + Math.floor(p.x);

/** One person with a knife in the woods who knows how to fell trees and to build. */
function builder(seed = 7): { w: World; c: Creature } {
  const w = new World(seed, [3]);
  const c = w.creatures.find((o) => o.mind)!;
  const n = w.terrain.size;
  const woods = w.terrain.landTiles.find((i) => w.plants.trees[i]! > 0.7 && w.plants.trees[i + 1]! > 0.7 && w.plants.trees[i + n]! > 0.7)!;
  c.x = (woods % n) + 0.5;
  c.y = Math.floor(woods / n) + 0.5;
  learn(w, c, trialKey(Act.Hit, TREE, KNIFE, 0), 'found');
  learn(w, c, trialKey(Act.Join, LOG, LOG, 0), 'found');
  c.mind!.bag = [thing(Mat.Flint, Form.Hafted), thing(Mat.Wood, Form.Edge), KNIFE];
  return { w, c };
}

/** Goes from job to job, skipping the walks. */
function toil(w: World, c: Creature, enough: () => boolean): void {
  for (let i = 0; i < 40 && !enough(); i++) {
    findWork(w, c);
    const job = c.mind!.job;
    if (!job) continue;
    c.x = job.x;
    c.y = job.y;
    for (let k = 0; k < 2000 && c.mind!.job === job; k++) doWork(w, c);
  }
}

test('only an edge harder than wood fells a tree, and a spear is no axe', () => {
  const things = new Things(1);
  const hit = (tool: number) => things.result({ act: Act.Hit, a: TREE, b: tool, heat: 0 });
  for (const m of [Mat.Flint, Mat.Stone, Mat.Iron, Mat.Bone]) expect(hit(thing(m, Form.Edge))).toBe(LOG);
  for (const t of [thing(Mat.Wood, Form.Edge), thing(Mat.Flint), thing(Mat.Flint, Form.Hafted), TREE]) expect(hit(t)).toBe(Result.Nothing);
  expect(things.result({ act: Act.Join, a: LOG, b: LOG, heat: 0 })).toBe(Result.House);
  expect(things.result({ act: Act.Join, a: LOG, b: thing(Mat.Wood), heat: 0 })).toBe(Result.Nothing);
});

test('those who know how fell trees and put up a house, and the woods get thinner', () => {
  const { w, c } = builder();
  const before = w.plants.trees.reduce((a, b) => a + b, 0);
  toil(w, c, () => w.houses.some((h) => h.logs === P.houseLogs));
  expect(w.houses).toHaveLength(1);
  expect(w.houses[0]!.tribe).toBe(c.tribe);
  expect(w.plants.trees.reduce((a, b) => a + b, 0)).toBeLessThan(before - P.felled * 4);
  // One roof is enough for three people.
  toil(w, c, () => w.houses.length > 1);
  expect(w.houses).toHaveLength(1);
});

test('nobody builds without having learned what logs are good for', () => {
  const { w, c } = builder();
  delete c.mind!.lore[trialKey(Act.Join, LOG, LOG, 0)];
  c.mind!.ways = undefined;
  c.mind!.rest = Infinity;
  expect(expects(w, c.mind!, trialKey(Act.Join, LOG, LOG, 0))).not.toBe(Result.House);
  toil(w, c, () => w.houses.length > 0);
  expect(w.houses).toHaveLength(0);
});

/** Long enough for everybody to look around once. */
function live(w: World): void {
  for (let i = 0; i < CONFIG.creatures.thinkEveryTicks; i++) w.step();
}

test('a house gives room and warmth until it has rotted, and burns with the woods', () => {
  const { w, c } = builder();
  const house = { x: c.x, y: c.y, tribe: c.tribe, logs: P.houseLogs, place: 0 };
  w.houses = [house];
  expect(roomAround(w, c, 10)).toBe(P.houseRoom);
  live(w);
  expect(c.mind!.warm).toBe(true);
  house.logs = P.houseFrame - 0.1;
  expect(roomAround(w, c, 10)).toBe(0);
  live(w);
  expect(c.mind!.warm).toBe(false);

  house.logs = P.houseLogs;
  w.plants.ignite(tileOf(w, house));
  w.step();
  expect(w.houses).toHaveLength(0);
});

test('worlds with houses are saved whole, and older saves have none', () => {
  const { w, c } = builder();
  w.houses = [{ x: c.x, y: c.y, tribe: c.tribe, logs: 4, place: 0 }];
  const save = JSON.parse(JSON.stringify(saveWorld(w))) as Save;
  expect(loadWorld(save).houses).toEqual(w.houses);
  delete save.houses;
  expect(loadWorld(save).houses).toEqual([]);
});
