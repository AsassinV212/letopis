import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { expects, fade, learn, recount } from '../src/sim/mind.ts';
import { loadWorld, saveWorld } from '../src/sim/serialize.ts';
import { Act, Form, Mat, Result, Things, thing, trialKey, trialOf, weaponPower } from '../src/sim/things.ts';
import { doWork } from '../src/sim/work.ts';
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

  it('is lost to the tribe when nobody remembers it', () => {
    const w = new World(5);
    const c = w.creatures.find((o) => o.mind)!;
    const tribe = w.tribes.get(c.tribe)!;
    const key = trialKey(Act.Eat, thing(Mat.Root), -1, 0);
    learn(w, c, key, 1, 'found', true);
    recount(w);
    expect(tribe.lore[key]).toBe(1);
    let quarters = 0;
    while (c.mind!.lore[key]) {
      fade(c.mind!);
      quarters++;
    }
    // Long enough to pass it on, short enough to matter.
    expect(quarters / 4).toBeGreaterThan(5);
    expect(quarters / 4).toBeLessThan(CONFIG.people.lifespanYears[1]);
    recount(w);
    expect(tribe.lore[key]).toBeUndefined();
    expect(w.chronicle.at(-1)).toMatchObject({ kind: 'lost', tribe: c.tribe, trial: key });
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
  });
});
