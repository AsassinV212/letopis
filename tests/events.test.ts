import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { learn, recount } from '../src/sim/mind.ts';
import { loadWorld, saveWorld } from '../src/sim/serialize.ts';
import { Act, Mat, Result, Things, thing, trialKey } from '../src/sim/things.ts';
import { World } from '../src/sim/world.ts';

const SPARKS = trialKey(Act.Hit, thing(Mat.Flint), thing(Mat.Ore), 0);
const RUBBING = trialKey(Act.Join, thing(Mat.Wood), thing(Mat.Wood), 0);

function signs(w: World): string[] {
  return w.chronicle.flatMap((e) => e.sign ?? []);
}

test('what happens for the first time is great once, and its place is remembered', () => {
  const things = new Things(1);
  expect([things.resultOf(SPARKS), things.resultOf(RUBBING)]).toEqual([Result.Fire, Result.Fire]);
  const w = new World(7, [5, 5]);
  const [a, b] = [1, 2].map((t) => w.creatures.find((c) => c.tribe === t)!);
  learn(w, a!, SPARKS, 'found');
  learn(w, b!, SPARKS, 'found');
  learn(w, b!, RUBBING, 'found');
  expect(signs(w)).toEqual(['fire']);
  expect(w.chronicle[0]).toMatchObject({ x: Math.floor(a!.x) + 0.5, y: Math.floor(a!.y) + 0.5 });
});

test('a craft is forgotten when nobody on the island knows any way to do it', () => {
  const w = new World(7, [5, 5]);
  const [a, b] = [1, 2].map((t) => w.creatures.find((c) => c.tribe === t)!);
  learn(w, a!, SPARKS, 'found');
  learn(w, b!, RUBBING, 'found');
  const forget = (c: typeof a) => {
    w.kill(c!, 'age');
    recount(w);
  };
  forget(a);
  expect(signs(w)).toEqual(['fire']);
  forget(b);
  expect(signs(w)).toEqual(['fire', 'forgotten']);
});

test('the end of a common species is written down where people have been', () => {
  const end = (known: boolean) => {
    const w = new World(7, [5]);
    const animal = w.creatures.find((c) => !c.tribe)!;
    const kin = w.creatures.filter((c) => c.species === animal.species);
    expect(w.species.get(animal.species).peak).toBeGreaterThanOrEqual(CONFIG.history.commonSpecies);
    if (known) for (const c of kin) w.knowledge.reveal(c.x, c.y, 2);
    for (const c of kin) w.kill(c, 'hunger');
    return w.chronicle.filter((e) => e.kind === 'extinct').map((e) => e.species === animal.species && e.x !== undefined);
  };
  expect(end(false)).toEqual([]);
  expect(end(true)).toEqual([true]);
});

test('great events outlast the others in a full chronicle', () => {
  const w = new World(7, [5]);
  learn(w, w.creatures.find((c) => c.tribe)!, SPARKS, 'found');
  for (let i = 0; i < CONFIG.history.maxEntries + 5; i++) w.note({ tick: i, kind: 'split', tribe: 1, trial: 0, person: 0, other: 1 });
  expect(w.chronicle).toHaveLength(CONFIG.history.maxEntries);
  expect(signs(w)).toEqual(['fire']);
});

test('worlds saved before events had signs get them on loading', () => {
  const w = new World(7, [5]);
  learn(w, w.creatures.find((c) => c.tribe)!, SPARKS, 'found');
  const save = saveWorld(w);
  for (const e of save.chronicle!) {
    delete e.sign;
    delete e.x;
    delete e.y;
  }
  expect(signs(loadWorld(save))).toEqual(['fire']);
});
