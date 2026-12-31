import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { act } from '../src/sim/behaviour.ts';
import { Action } from '../src/sim/brain.ts';
import type { Creature } from '../src/sim/creature.ts';
import { learn } from '../src/sim/mind.ts';
import { Paths } from '../src/sim/paths.ts';
import { Biome } from '../src/sim/terrain.ts';
import { Act, Form, Mat, Result, Things, thing, trialKey } from '../src/sim/things.ts';
import { doWork, findWork } from '../src/sim/work.ts';
import { World } from '../src/sim/world.ts';

const W = CONFIG.paths;
const STONE = thing(Mat.Stone);

/** A grown person at the western end of a meadow `wide` tiles long, with nothing in sight to do. */
function walker(wide = 24): { w: World; c: Creature; n: number; x0: number; y0: number } {
  const w = new World(5, [3]);
  const n = w.terrain.size;
  const i = w.terrain.landTiles.find((t) => {
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -1; dx <= wide; dx++) {
        const x = (t % n) + dx;
        const y = Math.floor(t / n) + dy;
        if (!w.terrain.isLand(x, y) || w.terrain.biome[y * n + x] === Biome.Mountain) return false;
      }
    }
    return true;
  })!;
  const c = w.creatures.find((o) => o.mind)!;
  c.age = c.maturity * 2;
  return { w, c, n, x0: i % n, y0: Math.floor(i / n) };
}

/** Walks from west to east and returns the ticks it took and the tiles stepped on. */
function cross(w: World, c: Creature, from: { x: number; y: number }, to: { x: number; y: number }): { ticks: number; tiles: Set<number> } {
  Object.assign(c, from, { action: Action.Explore, tx: to.x, ty: to.y, hasTarget: true, energy: 1e6 });
  const tiles = new Set<number>();
  let ticks = 0;
  while (c.hasTarget && ticks < 5000) {
    act(w, c);
    tiles.add(Math.floor(c.y) * w.terrain.size + Math.floor(c.x));
    ticks++;
  }
  expect(Math.hypot(c.x - to.x, c.y - to.y)).toBeLessThan(0.5);
  return { ticks, tiles };
}

test('feet wear trails, which fade when nobody walks there', () => {
  const { w, c, n, x0, y0 } = walker();
  const from = { x: x0 + 0.5, y: y0 + 0.5 };
  const to = { x: x0 + 20.5, y: y0 + 0.5 };
  for (let k = 0; k < W.trail; k++) cross(w, c, from, to);
  const middle = y0 * n + x0 + 10;
  expect(w.paths.isTrail(middle)).toBe(true);
  for (let k = 0; k < 40; k++) w.paths.fade();
  expect(w.paths.wear[middle]).toBe(0);
});

test('people turn aside for a trail that leads their way, and walk faster on it', () => {
  const { w, c, n, x0, y0 } = walker();
  const from = { x: x0 + 0.5, y: y0 + 0.5 };
  const to = { x: x0 + 20.5, y: y0 + 0.5 };
  const wild = cross(w, c, from, to);
  w.paths.wear.fill(0);
  for (let x = 0; x < 21; x++) w.paths.wear[(y0 + 2) * n + x0 + x] = W.full;
  const eased = cross(w, c, from, to);
  const onTrail = [...eased.tiles].filter((i) => Math.floor(i / n) === y0 + 2).length;
  expect(onTrail).toBeGreaterThan(10);
  expect([...wild.tiles].every((i) => Math.floor(i / n) === y0)).toBe(true);
  expect(eased.ticks).toBeLessThan(wild.ticks);
});

test('only a hard stone with a flat side makes a road, and only on trodden ground', () => {
  const things = new Things(1);
  const ram = (t: number) => things.result({ act: Act.Hit, a: t, b: -1, heat: 0 });
  expect(ram(STONE)).toBe(Result.Road);
  for (const t of [thing(Mat.Flint), thing(Mat.Bone), thing(Mat.Wood), thing(Mat.Coal), thing(Mat.Iron), thing(Mat.Stone, Form.Edge)]) expect(ram(t)).toBe(Result.Nothing);

  const { w, c, n, x0, y0 } = walker();
  c.x = x0 + 3.5;
  c.y = y0 + 0.5;
  c.health = 1;
  const m = c.mind!;
  const here = y0 * n + x0 + 3;
  learn(w, c, trialKey(Act.Hit, STONE, -1, 0), 'found');
  m.bag = [thing(Mat.Iron, Form.Hafted), thing(Mat.Wood, Form.Edge), STONE];
  m.rest = 1e9;
  findWork(w, c);
  expect(m.job?.act === Act.Hit && m.job.a === STONE).toBe(false);
  m.job = null;
  w.paths.wear[here] = W.paveFrom;
  findWork(w, c);
  expect(m.job).toMatchObject({ act: Act.Hit, a: STONE, b: -1 });
  for (let k = 0; k <= CONFIG.people.workTicks; k++) if (m.job) doWork(w, c);
  expect(w.paths.stones[here]).toBeGreaterThan(0);
  expect(m.bag).not.toContain(STONE);
});

test('a road that has been begun is carried on along the trail, and unused stones disappear in the end', () => {
  const p = new Paths(20);
  const at = (x: number, y: number) => y * 20 + x;
  for (let x = 2; x < 12; x++) p.wear[at(x, 5)] = W.trail + 2;
  expect(p.busiest(6, 5, 5)).toBe(-1);
  p.pave(at(5, 5));
  expect([at(4, 5), at(6, 5)]).toContain(p.busiest(6, 5, 5));
  p.pave(at(6, 5));
  expect([at(4, 5), at(7, 5)]).toContain(p.busiest(6, 5, 5));
  p.wear.fill(0);
  for (let k = 0; k < W.stoneYears * 4; k++) p.fade();
  expect(p.stones[at(5, 5)]).toBe(0);
});
