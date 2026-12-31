import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import type { Creature } from '../src/sim/creature.ts';
import { linkedTo, survey } from '../src/sim/settlements.ts';
import { loadWorld, saveWorld, type Save } from '../src/sim/serialize.ts';
import { Biome } from '../src/sim/terrain.ts';
import { World } from '../src/sim/world.ts';

const P = CONFIG.people;
const QUARTERS = CONFIG.settlements.emptyYears * 4;

/** A stretch of land without water `wide` tiles to the east of (x, y). */
function plain(w: World, wide: number): { x: number; y: number } {
  const n = w.terrain.size;
  const i = w.terrain.landTiles.find((t) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= wide; dx++) if (!w.terrain.isLand((t % n) + dx, Math.floor(t / n) + dy)) return false;
    return w.terrain.biome[t] !== Biome.Mountain;
  })!;
  return { x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5 };
}

function village(w: World, x: number, y: number, houses: number, tribe = 1): void {
  for (let k = 0; k < houses; k++) w.houses.push({ x: x + (k % 3) * 2, y: y + Math.floor(k / 3) * 2, tribe, logs: P.houseLogs, place: 0 });
}

function live(c: Creature, at: { x: number; y: number }): void {
  c.x = at.x;
  c.y = at.y;
}

test('houses that stand together become a settlement with a name, lone ones do not', () => {
  const w = new World(3, [4]);
  const at = plain(w, 36);
  village(w, at.x, at.y, 2);
  survey(w);
  expect(w.settlements).toHaveLength(0);
  village(w, at.x, at.y + 2, 1);
  for (const c of w.creatures) if (c.tribe) live(c, at);
  survey(w);
  expect(w.settlements).toHaveLength(1);
  const [s] = w.settlements;
  expect(s).toMatchObject({ id: 1, tribe: 1, houses: 3, people: 4, ended: 0 });
  expect(s!.name.length).toBeGreaterThan(4);
  expect(w.houses.every((h) => h.place === 1)).toBe(true);
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'settled', place: 1, wide: true });
  // It grows and moves, but it is the same place.
  village(w, at.x + 5, at.y, 6);
  survey(w);
  expect(w.settlements).toHaveLength(1);
  expect(s!.houses).toBe(9);
});

test('a settlement that falls apart leaves its name to the larger part, and one that has grown into another is gone', () => {
  const w = new World(3, [4]);
  const at = plain(w, 36);
  village(w, at.x, at.y, 6);
  village(w, at.x + 24, at.y, 3);
  survey(w);
  expect(w.settlements.map((s) => s.houses)).toEqual([6, 3]);
  // Houses fill the gap between the two.
  for (let k = 1; k < 5; k++) w.houses.push({ x: at.x + 4 + k * 4, y: at.y, tribe: 1, logs: P.houseLogs, place: 0 });
  survey(w);
  expect(w.settlements.map((s) => s.houses)).toEqual([13, 0]);
  expect(w.settlements[1]!.ended).toBe(w.tick);
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'merged', place: 2, into: 1 });
  // And they rot away again.
  w.houses = w.houses.filter((h) => h.x < at.x + 6 || h.x >= at.x + 24);
  survey(w);
  expect(w.settlements.map((s) => s.houses)).toEqual([6, 0, 3]);
});

test('a place where nobody lives is deserted, and has its old name when people come back', () => {
  const w = new World(3, [4]);
  const at = plain(w, 36);
  village(w, at.x, at.y, 3);
  const people = w.creatures.filter((c) => c.tribe);
  for (const c of people) live(c, at);
  survey(w);
  for (const c of people) live(c, { x: at.x + 30, y: at.y });
  for (let k = 1; k < QUARTERS; k++) survey(w);
  expect(w.settlements[0]!.ended).toBe(0);
  w.tick = 5000;
  survey(w);
  expect(w.settlements[0]!.ended).toBe(5000);
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'deserted', place: 1 });
  for (const c of people) live(c, at);
  survey(w);
  expect(w.settlements).toHaveLength(1);
  expect(w.settlements[0]!.ended).toBe(0);
});

test('a place belongs to those who live there, not to those who built it, and guests do not count', () => {
  const w = new World(3, [4, 5]);
  const at = plain(w, 36);
  const of = (tribe: number) => w.creatures.filter((c) => c.tribe === tribe);
  for (const c of w.creatures) if (c.tribe) live(c, { x: at.x + 30, y: at.y });
  village(w, at.x, at.y, 4);
  survey(w);
  expect(w.settlements[0]).toMatchObject({ tribe: 1, people: 0 });
  for (const c of of(1)) live(c, at);
  for (const c of of(2).slice(0, 4)) live(c, at);
  survey(w);
  expect(w.settlements[0]).toMatchObject({ tribe: 1, people: 8 });
  for (const c of of(2)) live(c, at);
  survey(w);
  expect(w.settlements[0]).toMatchObject({ tribe: 2, people: 9 });
  // They leave again: the houses are still those of the first.
  for (const c of w.creatures) if (c.tribe) live(c, { x: at.x + 30, y: at.y });
  survey(w);
  survey(w);
  expect(w.settlements[0]).toMatchObject({ tribe: 1, people: 0 });
});

test('a trail links two settlements, half a trail does not', () => {
  const w = new World(3, [4]);
  const at = plain(w, 36);
  village(w, at.x, at.y, 3);
  village(w, at.x + 24, at.y, 3);
  survey(w);
  const [a, b] = w.settlements;
  const row = Math.floor(at.y) * w.terrain.size;
  for (let x = Math.floor(at.x); x < at.x + 14; x++) w.paths.wear[row + x] = CONFIG.paths.trail;
  expect(linkedTo(w, a!)).toEqual([]);
  for (let x = Math.floor(at.x); x < at.x + 24; x++) w.paths.wear[row + x] = CONFIG.paths.trail;
  expect(linkedTo(w, a!)).toEqual([b]);
  expect(linkedTo(w, b!)).toEqual([a]);
});

test('worlds saved before there were settlements and trails still load', () => {
  const w = new World(3, [4]);
  const at = plain(w, 36);
  village(w, at.x, at.y, 3);
  const save = JSON.parse(JSON.stringify(saveWorld(w))) as Save;
  delete save.settlements;
  delete save.paths;
  delete save.swaps;
  for (const h of save.houses!) delete (h as Partial<typeof h>).place;
  for (const c of save.creatures) if (c.mind) { delete (c.mind as Partial<typeof c.mind>).deals; delete (c.mind as Partial<typeof c.mind>).pending; }
  const old = loadWorld(save);
  for (let k = 0; k < 310; k++) old.step();
  expect(old.settlements).toHaveLength(1);
});
