import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { TRAIT_COUNT, Trait, breed, founderGenome, geneticDistance, randomStock } from '../src/sim/genome.ts';
import { Rng } from '../src/sim/rng.ts';
import { SpeciesBook } from '../src/sim/species.ts';

test('traits stay within 0..1 over many generations of mutation', () => {
  const rng = new Rng(1);
  let g = founderGenome(randomStock(rng, [0, 1]), rng);
  for (let i = 0; i < 2000; i++) {
    g = breed(g, g, rng);
    for (let t = 0; t < TRAIT_COUNT; t++) {
      expect(g[t]).toBeGreaterThanOrEqual(0);
      expect(g[t]).toBeLessThanOrEqual(1);
    }
  }
});

test('hue distance goes around the circle', () => {
  const a = new Array<number>(TRAIT_COUNT).fill(0.5);
  const b = [...a];
  a[Trait.Hue] = 0.02;
  b[Trait.Hue] = 0.98;
  expect(geneticDistance(a, b)).toBeLessThan(0.05);
});

test('a distant newborn founds a species, a close one joins its mother', () => {
  const rng = new Rng(2);
  const book = new SpeciesBook(2);
  const mother = founderGenome(new Array<number>(TRAIT_COUNT).fill(0.5), rng);
  const s = book.create(mother, 0, 0);
  book.join(s);
  expect(book.classify(mother, s.id, 1).id).toBe(s.id);
  const far = mother.slice();
  far[Trait.Size] = far[Trait.Size]! + CONFIG.genetics.speciesDistance + 0.1;
  expect(book.classify(far, s.id, 1).id).not.toBe(s.id);
});
