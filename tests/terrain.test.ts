import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { Biome, Terrain } from '../src/sim/terrain.ts';
import { Rng } from '../src/sim/rng.ts';

test('same seed gives the same island, another seed a different one', () => {
  const a = new Terrain(42);
  expect(new Terrain(42).biome).toEqual(a.biome);
  expect(new Terrain(43).biome).not.toEqual(a.biome);
});

test.each([1, 2, 3, 4, 5])('island %i has every biome and is surrounded by water', (seed) => {
  const t = new Terrain(seed);
  const n = t.size;
  expect(new Set(t.biome).size).toBe(5);
  expect(t.landTiles.length / (n * n)).toBeCloseTo(CONFIG.world.landShare, 1);
  for (let i = 0; i < n; i++) {
    for (const edge of [i, (n - 1) * n + i, i * n, i * n + n - 1]) expect(t.biome[edge]).toBe(Biome.Water);
  }
});

test('generator state can be saved and restored', () => {
  const a = new Rng(7);
  a.next();
  const b = new Rng(0);
  b.setState(a.getState());
  expect([b.next(), b.next()]).toEqual([a.next(), a.next()]);
});
