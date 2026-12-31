import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { canMate } from '../src/sim/behaviour.ts';
import type { Command } from '../src/sim/commands.ts';
import { maxEnergy } from '../src/sim/creature.ts';
import { loadWorld, saveWorld, type Save } from '../src/sim/serialize.ts';
import { World } from '../src/sim/world.ts';

const YEAR = CONFIG.time.ticksPerYear;

function advance(w: World, ticks: number): World {
  for (let i = 0; i < ticks; i++) w.step();
  return w;
}
const print = (w: World) => JSON.stringify(saveWorld(w));
const landPoint = (w: World) => {
  const i = w.terrain.landTiles[Math.floor(w.terrain.landTiles.length / 2)]!;
  return { x: (i % w.terrain.size) + 0.5, y: Math.floor(i / w.terrain.size) + 0.5 };
};

test('same seed and same commands give the same world', () => {
  const play = () => {
    const w = advance(new World(5), 300);
    const p = landPoint(w);
    const orders: Command[] = [
      { type: 'spawn', ...p, count: 10, kind: 'hunter' },
      { type: 'food', ...p, radius: 5 },
      { type: 'fire', ...p },
      { type: 'climate', warmth: 0.2, wetness: -0.3 },
      { type: 'drought' },
    ];
    for (const c of orders) w.command(c);
    return print(advance(w, YEAR));
  };
  expect(play()).toBe(play());
});

test('a loaded world continues exactly like the original', () => {
  const original = advance(new World(3), 777);
  const copy = loadWorld(JSON.parse(print(original)) as Save);
  expect(print(advance(copy, YEAR))).toBe(print(advance(original, YEAR)));
});

test('saves from before a field was added still load', () => {
  const save = JSON.parse(print(advance(new World(3), 60))) as Save;
  for (const c of save.creatures) delete (c as Partial<typeof c>).rivals;
  for (const c of loadWorld(save).creatures) expect(c.rivals).toBe(0);
});

test('people from saves made before things existed start with empty hands and go on living', () => {
  const save = JSON.parse(print(advance(new World(3), 60))) as Save;
  delete save.chronicle;
  delete save.hearths;
  delete save.picked;
  for (const t of save.tribes!) {
    delete (t as Partial<typeof t>).lore;
  }
  for (const c of save.creatures) delete (c as Partial<typeof c>).mind;
  const w = loadWorld(save);
  expect(w.creatures.some((c) => c.mind)).toBe(true);
  for (const c of w.creatures) expect(c.mind?.bag ?? []).toEqual([]);
  advance(w, CONFIG.time.ticksPerYear * 3);
  expect(w.chronicle.length).toBeGreaterThan(0);
});

test('meat eaters do not breed in a crowd, plant eaters do', () => {
  const ready = (kind: 'hunter' | 'grazer', count: number) => {
    const w = new World(6);
    const p = landPoint(w);
    w.command({ type: 'remove', ...p, radius: 500 });
    w.command({ type: 'spawn', ...p, count, kind });
    w.applyCommands();
    for (const c of w.creatures) {
      c.age = c.maturity;
      c.energy = maxEnergy(c);
    }
    advance(w, CONFIG.creatures.thinkEveryTicks);
    return w.creatures.filter((c) => canMate(c) || c.children > 0).length;
  };
  expect(ready('hunter', 12)).toBe(0);
  expect(ready('hunter', 2)).toBe(2);
  expect(ready('grazer', 12)).toBe(12);
});

test('creatures stay on land and within energy bounds', () => {
  const w = new World(8);
  for (let i = 0; i < 20; i++) {
    advance(w, 60);
    for (const c of w.creatures) {
      expect(w.terrain.isLand(c.x, c.y)).toBe(true);
      expect(c.energy).toBeGreaterThan(0);
      expect(c.health).toBeGreaterThan(0);
      expect(c.health).toBeLessThanOrEqual(1);
    }
  }
});

test('the species book agrees with the living', () => {
  const w = advance(new World(3), YEAR * 3);
  const counts = new Map<number, number>();
  for (const c of w.creatures) if (c.species) counts.set(c.species, (counts.get(c.species) ?? 0) + 1);
  for (const s of w.species.all.values()) expect(s.count).toBe(counts.get(s.id) ?? 0);
});

test('only people open the map', () => {
  const wild = new World(4, []);
  advance(wild, YEAR);
  expect(wild.creatures.length).toBeGreaterThan(0);
  expect(wild.knowledge.count).toBe(0);
  const w = new World(4);
  const first = w.knowledge.count;
  expect(first).toBeGreaterThan(0);
  advance(w, YEAR);
  expect(w.knowledge.count).toBeGreaterThan(first);
  expect(w.knowledge.count / w.terrain.size ** 2).toBeLessThan(0.8);
});

test('people come in the tribes the player asked for', () => {
  const sizes = (settlers: number[] | number) => {
    const w = new World(7, settlers);
    const living = new Map<number, number>();
    for (const c of w.creatures) if (c.tribe) living.set(c.tribe, (living.get(c.tribe) ?? 0) + 1);
    const counts = [...w.tribes.values()].map((t) => t.count);
    expect([...living.values()]).toEqual(counts);
    return counts;
  };
  const { minTribe, maxTribes, maxFounders } = CONFIG.people;
  expect(sizes([5, 9, 3])).toEqual([5, 9, 3]);
  expect(sizes([1])).toEqual([minTribe]);
  expect(sizes([500, 5])).toEqual([maxFounders]);
  for (const wish of [1, 10, 24, 500]) {
    const split = sizes(wish);
    expect(split.reduce((a, b) => a + b)).toBe(Math.min(maxFounders, Math.max(minTribe, wish)));
    expect(Math.min(...split)).toBeGreaterThanOrEqual(minTribe);
    expect(split.length).toBeLessThanOrEqual(maxTribes);
  }
});

test('people never mix with animals and children are born into the tribe of the mother', () => {
  // Only once a quarter may people change their tribe.
  const since = YEAR / 4 - 1;
  const w = advance(new World(4, 60, 160), YEAR * 3 + since);
  const born = w.creatures.filter((c) => c.tribe && c.parents && c.age < since);
  expect(born.length).toBeGreaterThan(0);
  for (const c of w.creatures) expect(c.tribe > 0).toBe(c.species === 0);
  for (const c of born) {
    const mother = w.byId.get(c.parents![0]);
    if (mother) expect(mother.tribe).toBe(c.tribe);
  }
  for (const t of w.tribes.values()) expect(t.count).toBe(w.creatures.filter((c) => c.tribe === t.id).length);
});

test('player commands change the world', () => {
  const w = advance(new World(9), 10);
  const p = landPoint(w);
  w.command({ type: 'remove', ...p, radius: 500 });
  w.applyCommands();
  expect(w.creatures).toHaveLength(0);
  w.command({ type: 'spawn', ...p, count: 12, kind: 'grazer' });
  w.command({ type: 'food', ...p, radius: 3 });
  w.applyCommands();
  expect(w.creatures).toHaveLength(12);
  const tile = Math.floor(p.y) * w.terrain.size + Math.floor(p.x);
  expect(w.plants.herbs[tile]).toBe(1);
  w.command({ type: 'fire', ...p });
  advance(w, CONFIG.fire.burnTicks + 5);
  expect(w.plants.herbs[tile]).toBeLessThan(0.3);
});

test('the simulation uses no browser, clock, or engine-dependent maths', () => {
  const banned = /Math\.(random|sin|cos|tan|exp|pow|log\w*|tanh|hypot|atan2?|cbrt)\b|\bDate\b|performance\.|document\.|window\.|from '\.\.\/(render|ui|app)/;
  for (const file of readdirSync('src/sim')) expect(readFileSync(`src/sim/${file}`, 'utf8'), file).not.toMatch(banned);
});
