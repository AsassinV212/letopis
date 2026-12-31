import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import type { Creature } from '../src/sim/creature.ts';
import { loadWorld, saveWorld, type Save } from '../src/sim/serialize.ts';
import { regroup } from '../src/sim/society.ts';
import { World } from '../src/sim/world.ts';

const P = CONFIG.people;
const YEAR = CONFIG.time.ticksPerYear;
const MEMORY = P.mapYears * 4;
/** Quarters of a year after which people who live apart go their own way. */
const PATIENCE = P.apartYears * 4;

/** An island where nobody moves, so that a test decides who lives where. */
function still(sizes: number[]): { w: World; of: (tribe: number) => Creature[]; spots: { x: number; y: number }[] } {
  const w = new World(12, sizes);
  w.tick = YEAR;
  const n = w.terrain.size;
  const spots: { x: number; y: number }[] = [];
  for (const i of w.terrain.landTiles) {
    const p = { x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5 };
    if (spots.every((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 > (P.bandReach * 2) ** 2)) spots.push(p);
  }
  return { w, of: (tribe) => w.creatures.filter((c) => c.tribe === tribe), spots };
}
const put = (people: Creature[], p: { x: number; y: number }) => people.forEach((c) => Object.assign(c, p));
const quarters = (w: World, count: number) => {
  for (let i = 0; i < count; i++) regroup(w);
};

test('a band that lives apart long enough becomes a tribe that knows what its parent knew', () => {
  const { w, of, spots } = still([20]);
  const parent = w.tribes.get(1)!;
  parent.places[3] = 77;
  put(of(1), spots[0]!);
  const leavers = of(1).slice(0, P.newTribe);
  put(leavers, spots[1]!);
  quarters(w, PATIENCE - 1);
  expect(w.tribes.size).toBe(1);
  const map = [...parent.map.known];
  regroup(w);
  const child = w.tribes.get(2)!;
  expect(leavers.every((c) => c.tribe === 2)).toBe(true);
  expect([child.count, parent.count]).toEqual([P.newTribe, 20 - P.newTribe]);
  expect(child.name).not.toBe(parent.name);
  expect(child.dye).not.toBe(parent.dye);
  expect(child.parent).toBe(1);
  expect(child.places[3]).toBe(77);
  expect([child.met, parent.met]).toEqual([[1], [2]]);
  expect([...child.map.known]).toEqual(map.map((k) => Math.max(0, k - 1)));
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'split', tribe: 2, other: 1 });
});

test('those who come back in time stay in the tribe', () => {
  const { w, of, spots } = still([20]);
  put(of(1), spots[0]!);
  const wanderers = of(1).slice(0, P.newTribe);
  for (let year = 0; year < 12; year++) {
    put(wanderers, spots[year % 2]!);
    quarters(w, 4);
  }
  expect(w.tribes.size).toBe(1);
});

test('a few people among strangers become theirs, and their tribe ends', () => {
  const { w, of, spots } = still([3, 12]);
  put([...of(1), ...of(2)], spots[0]!);
  const few = of(1);
  quarters(w, PATIENCE);
  expect(few.every((c) => c.tribe === 2)).toBe(true);
  expect(w.tribes.get(2)!.count).toBe(15);
  expect(w.tribes.get(1)).toMatchObject({ count: 0, met: [2], lore: {} });
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'joined', tribe: 1, other: 2 });
});

test('a few people alone on their land keep their name', () => {
  const { w, of, spots } = still([3, 12]);
  put(of(1), spots[0]!);
  put(of(2), spots[1]!);
  quarters(w, PATIENCE * 2);
  expect([w.tribes.get(1)!.count, w.tribes.get(2)!.count]).toEqual([3, 12]);
});

test('a tribe forgets land nobody has seen for long, the chronicler does not', () => {
  const { w, of, spots } = still([5]);
  const { map } = w.tribes.get(1)!;
  const there = Math.floor(spots[3]!.y) * w.terrain.size + Math.floor(spots[3]!.x);
  map.reveal(spots[3]!.x, spots[3]!.y, 3);
  w.knowledge.reveal(spots[3]!.x, spots[3]!.y, 3);
  put(of(1), spots[0]!);
  quarters(w, MEMORY - 1);
  expect(map.known[there]).toBe(1);
  regroup(w);
  expect(map.known[there]).toBe(0);
  expect(w.knowledge.known[there]).toBe(1);
  expect(map.count).toBe(map.known.filter((k) => k).length);
});

test('living tribes hold land, know different parts of the island and nothing the chronicler does not', () => {
  const w = new World(104);
  while (w.year < 25) w.step();
  const living = [...w.tribes.values()].filter((t) => t.count > 0);
  expect(living.length).toBeGreaterThan(2);
  expect(new Set(living.map((t) => t.dye)).size).toBe(living.length);
  const people = w.creatures.filter((c) => c.tribe);
  for (const t of living) {
    expect(t.count).toBe(people.filter((c) => c.tribe === t.id).length);
    expect(t.map.known.some((k, i) => k > 0 && !w.knowledge.known[i])).toBe(false);
    expect(t.map.count).toBeLessThan(w.knowledge.count);
    if (t.home) expect(w.terrain.isLand(t.home.x, t.home.y)).toBe(true);
  }
  expect(people.filter((c) => w.land.ownerAt(c.x, c.y) === c.tribe).length / people.length).toBeGreaterThan(0.5);

  // The whole society survives saving...
  const copy = loadWorld(JSON.parse(JSON.stringify(saveWorld(w))) as Save);
  for (let i = 0; i < YEAR; i++) {
    w.step();
    copy.step();
  }
  expect(JSON.stringify(saveWorld(copy))).toBe(JSON.stringify(saveWorld(w)));

  // ...and tribes from before they had maps of their own start with the common one.
  const old = JSON.parse(JSON.stringify(saveWorld(w))) as Save;
  delete old.land;
  old.tribes = old.tribes!.filter((t) => !t.ended).map(({ id, name, bornTick, count, lore }) => ({ id, name, bornTick, count, lore }) as NonNullable<Save['tribes']>[0]);
  const loaded = loadWorld(old);
  for (const t of loaded.tribes.values()) expect(t.map.count).toBe(loaded.knowledge.count);
  for (let i = 0; i < YEAR; i++) loaded.step();
  expect(loaded.creatures.some((c) => c.tribe)).toBe(true);
}, 60_000);

test('a full chronicle drops the small news of single tribes before the great events', () => {
  const { w } = still([5]);
  const { maxEntries } = CONFIG.history;
  w.note({ tick: 1, kind: 'found', tribe: 1, trial: 5, person: 0, wide: true });
  for (let i = 0; i < maxEntries * 2; i++) w.note({ tick: 2 + i, kind: 'heard', tribe: 1, trial: 5, person: 0, wide: false });
  expect(w.chronicle).toHaveLength(maxEntries);
  expect(w.chronicle[0]).toMatchObject({ tick: 1, wide: true });
  expect(w.chronicle.at(-1)!.tick).toBe(maxEntries * 2 + 1);
});
