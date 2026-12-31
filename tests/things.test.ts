import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { Action, SENSE_COUNT, Sense } from '../src/sim/brain.ts';
import { TRAIT_COUNT, Trait } from '../src/sim/genome.ts';
import { doubt, expects, fade, learn, recount, waysOf } from '../src/sim/mind.ts';
import { loadWorld, saveWorld } from '../src/sim/serialize.ts';
import { Act, Form, Mat, Result, Things, thing, trialKey, trialOf, weaponPower } from '../src/sim/things.ts';
import { doWork, findWork, forage, isGone, weaponOf } from '../src/sim/work.ts';
import { World } from '../src/sim/world.ts';

const FOODS = [Mat.RedBerry, Mat.BlueBerry, Mat.WhiteBerry, Mat.BrownMushroom, Mat.RedMushroom];
const COAL = CONFIG.materials.coal.burn;
const WOOD = CONFIG.materials.wood.burn;

/** Lets a person finish one piece of work on the spot. */
function work(w: World, act: 0 | 1 | 2 | 3, a: number, b = -1): void {
  const c = w.creatures.find((o) => o.mind && o.alive)!;
  c.mind!.bag = b < 0 ? [a] : [a, b];
  c.mind!.job = { take: null, act, a, b, x: c.x, y: c.y, done: 0, until: Infinity, trial: true, food: false };
  while (c.mind!.job) doWork(w, c);
}

describe('things', () => {
  it('trial keys survive packing and ignore the order of things', () => {
    const a = thing(Mat.Iron, Form.Edge);
    const b = thing(Mat.Wood);
    expect(trialKey(Act.Join, a, b, 0)).toBe(trialKey(Act.Join, b, a, 0));
    expect(trialOf(trialKey(Act.Heat, a, -1, COAL))).toEqual({ act: Act.Heat, a, b: -1, heat: COAL });
  });

  it('poisonous plants differ from island to island', () => {
    const poisonous = (seed: number) => FOODS.filter((m) => new Things(seed).poisonOf(thing(m)) > 0);
    for (let seed = 1; seed <= 20; seed++) expect(poisonous(seed)).toHaveLength(CONFIG.finds.poisonous);
    expect(new Set(Array.from({ length: 20 }, (_, seed) => poisonous(seed).join())).size).toBeGreaterThan(3);
  });

  it('iron comes only from ore and only in a hot enough fire', () => {
    const things = new Things(1);
    const heat = (m: number, fire: number) => things.result({ act: Act.Heat, a: thing(m), b: -1, heat: fire });
    expect(heat(Mat.Ore, WOOD)).toBe(Result.Nothing);
    expect(heat(Mat.Ore, COAL)).toBe(thing(Mat.Iron));
    for (const m of Object.values(Mat)) if (m !== Mat.Ore) expect(heat(m, COAL)).not.toBe(thing(Mat.Iron));
    // No other act gives raw iron either.
    for (const x of Object.values(Mat)) {
      for (const y of Object.values(Mat)) {
        for (const act of [Act.Hit, Act.Join]) expect(things.result({ act, a: thing(x), b: thing(y), heat: 0 })).not.toBe(thing(Mat.Iron));
      }
    }
  });

  it('two things give the same result in either order', () => {
    const things = new Things(1);
    const all = Object.values(Mat).flatMap((m) => Object.values(Form).map((form) => thing(m, form)));
    for (const act of [Act.Hit, Act.Join]) {
      for (const a of all) {
        for (const b of all) expect(things.result({ act, a, b, heat: 0 })).toBe(things.result({ act, a: b, b: a, heat: 0 }));
      }
    }
  });

  it('a harder head makes a better weapon, a shaft makes it better still', () => {
    const power = (m: number, form: number) => weaponPower(thing(m, form));
    expect(power(Mat.Iron, Form.Hafted)).toBeGreaterThan(power(Mat.Flint, Form.Hafted));
    expect(power(Mat.Flint, Form.Hafted)).toBeGreaterThan(power(Mat.Flint, Form.Edge));
    expect(weaponPower(thing(Mat.Flint))).toBe(0);
  });
});

describe('knowledge', () => {
  it('people start knowing nothing and learn from what they do', () => {
    const w = new World(5);
    expect(w.creatures.every((c) => !c.mind || Object.keys(c.mind.lore).length === 0)).toBe(true);
    const c = w.creatures.find((o) => o.mind)!;
    const key = trialKey(Act.Hit, thing(Mat.Flint), thing(Mat.Stone), 0);
    expect(expects(w, c.mind!, key)).toBeUndefined();
    work(w, Act.Hit, thing(Mat.Flint), thing(Mat.Stone));
    expect(expects(w, c.mind!, key)).toBe(thing(Mat.Flint, Form.Edge));
    expect(c.mind!.bag).toContain(thing(Mat.Flint, Form.Edge));
    expect(w.chronicle.at(-1)).toMatchObject({ kind: 'found', tribe: c.tribe, person: c.id, trial: key });
  });

  it('smelting needs the hearth to be hot', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    w.lightHearth(c.x, c.y);
    work(w, Act.Heat, thing(Mat.Ore));
    expect(c.mind!.bag).toEqual([thing(Mat.Ore)]);
    work(w, Act.Heat, thing(Mat.Coal));
    work(w, Act.Heat, thing(Mat.Ore));
    expect(c.mind!.bag).toEqual([thing(Mat.Iron)]);
  });

  it('is lost to the tribe only when everyone who had it is dead', () => {
    const w = new World(5);
    const [a, b] = w.creatures.filter((o) => o.tribe === 1);
    const tribe = w.tribes.get(1)!;
    const key = trialKey(Act.Eat, thing(Mat.Root), -1, 0);
    learn(w, a!, key, 'found');
    learn(w, b!, key, 'heard');
    // It is one discovery, however many people share it, and no time wipes it out.
    expect(w.chronicle.filter((e) => e.trial === key)).toHaveLength(1);
    for (let quarter = 0; quarter < 200; quarter++) fade(a!.mind!);
    recount(w);
    expect(tribe.lore[key]).toBe(2);
    w.kill(a!, 'age');
    recount(w);
    expect(tribe.lore[key]).toBe(1);
    w.kill(b!, 'age');
    recount(w);
    expect(tribe.lore[key]).toBeUndefined();
    expect(w.chronicle.at(-1)).toMatchObject({ kind: 'lost', tribe: 1, trial: key });
  });

  it('people act on what they have just learned, not on doubts', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    const rub = trialKey(Act.Join, thing(Mat.Wood), thing(Mat.Wood), 0);
    const known = () => waysOf(w, c.mind!).map((way) => way.key);
    doubt(c, rub);
    expect(known()).not.toContain(rub);
    learn(w, c, rub, 'found');
    expect(known()).toContain(rub);
    expect(waysOf(w, c.mind!).find((way) => way.key === rub)).toMatchObject({ act: Act.Join, gives: Result.Fire });
  });

  it('a failure is remembered for some years and never outweighs what is known', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    const key = trialKey(Act.Join, thing(Mat.Wood), thing(Mat.Wood), 0);
    doubt(c, key);
    expect(expects(w, c.mind!, key)).toBe(Result.Nothing);
    let quarters = 0;
    while (c.mind!.lore[key]) {
      fade(c.mind!);
      quarters++;
    }
    expect(quarters / 4).toBeGreaterThan(3);
    expect(quarters / 4).toBeLessThan(8);
    learn(w, c, key, 'found');
    doubt(c, key);
    expect(expects(w, c.mind!, key)).toBe(Result.Fire);
  });

  it('curious people try new things more often', () => {
    const restAfterTrial = (curiosity: number) => {
      const w = new World(5);
      const c = w.creatures.find((o) => o.mind)!;
      c.genome[Trait.Curiosity] = curiosity;
      work(w, Act.Hit, thing(Mat.Flint), thing(Mat.Stone));
      return c.mind!.rest;
    };
    expect(restAfterTrial(0.9)).toBeLessThan(restAfterTrial(0.1) / 2);
  });

  it('hungry people leave a bush to whoever is nearer and see when it is empty', () => {
    const w = new World(5, [3]);
    const { terrain, finds } = w;
    const n = terrain.size;
    // One bush far from all others, two people beside it.
    finds.kind.fill(0);
    const tile = terrain.landTiles.find((i) => [1, 2, 3, 4].every((k) => terrain.isLand((i % n) + k, Math.floor(i / n))))!;
    finds.kind[tile] = Mat.RedBerry + 1;
    const [near, far] = w.creatures.filter((c) => c.mind);
    [near!, far!].forEach((c, i) => {
      c.x = (tile % n) + 1.5 + i * 2;
      c.y = Math.floor(tile / n) + 0.5;
      c.energy = 1;
      learn(w, c, trialKey(Act.Eat, thing(Mat.RedBerry), -1, 0), 'found');
    });
    w.grid.rebuild(w.creatures);
    expect(forage(w, near!)).toBe(true);
    expect(near!.mind!.job!.take).toEqual({ tile });
    expect(forage(w, far!)).toBe(false);
    expect(isGone(w, near!, near!.mind!.job!)).toBe(false);
    finds.pick(tile, w.tick);
    expect(isGone(w, near!, near!.mind!.job!)).toBe(true);
  });

  it('is put to use even by those whose brain does not care to explore', () => {
    const w = new World(5);
    const people = w.creatures.filter((o) => o.mind);
    const knife = thing(Mat.Stone, Form.Edge);
    for (const c of people) {
      c.genome[TRAIT_COUNT + Action.Explore * SENSE_COUNT + Sense.Bias] = -0.6;
      learn(w, c, trialKey(Act.Hit, thing(Mat.Stone), thing(Mat.Stone), 0), 'found');
      learn(w, c, trialKey(Act.Join, thing(Mat.Wood), knife, 0), 'found');
    }
    while (w.year < 2) w.step();
    const armed = people.filter((c) => c.alive && weaponOf(c) > weaponPower(knife)).length;
    expect(armed).toBeGreaterThan(people.length / 3);
  });

  it('curiosity leaves alone what holds nothing new', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    c.age = c.maturity;
    w.plants.trees.fill(0);
    w.finds.kind.fill(0);
    w.finds.kind[Math.floor(c.y) * w.terrain.size + Math.floor(c.x)] = Mat.Stone + 1;
    expect(findWork(w, c)).toBe(true);
    c.mind!.job = null;
    doubt(c, trialKey(Act.Eat, thing(Mat.Stone), -1, 0));
    expect(findWork(w, c)).toBe(false);
  });

  it('decides what falls out of a full bag, and food in the hand pushes nothing out', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    const m = c.mind!;
    const tile = Math.floor(c.y) * w.terrain.size + Math.floor(c.x);
    const pick = (material: number, food: boolean) => {
      w.finds.kind[tile] = material + 1;
      m.job = { take: { tile }, act: Act.Eat, a: thing(material), b: -1, x: c.x, y: c.y, done: 0, until: Infinity, trial: false, food };
      doWork(w, c);
    };
    learn(w, c, trialKey(Act.Hit, thing(Mat.Iron), thing(Mat.Flint), 0), 'found');
    m.bag = [Mat.Iron, Mat.Coal, Mat.Bone, Mat.Flint, Mat.Ore].map((k) => thing(k));
    pick(Mat.Stone, false);
    expect(m.bag).toEqual([Mat.Iron, Mat.Bone, Mat.Flint, Mat.Ore, Mat.Stone].map((k) => thing(k)));
    pick(Mat.RedBerry, true);
    expect(m.bag).toEqual([Mat.Iron, Mat.Bone, Mat.Flint, Mat.Ore, Mat.Stone, Mat.RedBerry].map((k) => thing(k)));
  });

  it('survives saving: a loaded world goes on exactly like the original', () => {
    const w = new World(5);
    while (w.year < 4) w.step();
    expect(w.chronicle.length).toBeGreaterThan(0);
    const copy = loadWorld(structuredClone(saveWorld(w)));
    for (let i = 0; i < 600; i++) {
      w.step();
      copy.step();
    }
    expect(saveWorld(copy)).toEqual(saveWorld(w));
  }, 20_000);
});
