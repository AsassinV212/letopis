import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import { act, think } from '../src/sim/behaviour.ts';
import { Action } from '../src/sim/brain.ts';
import { maxEnergy, type Creature } from '../src/sim/creature.ts';
import { Pact, type Relation } from '../src/sim/diplomacy.ts';
import { jostle, musterRaid, raidOf, weigh } from '../src/sim/feud.ts';
import { Trait } from '../src/sim/genome.ts';
import { learn } from '../src/sim/mind.ts';
import { loadWorld, saveWorld } from '../src/sim/serialize.ts';
import { meet } from '../src/sim/society.ts';
import { Act, Form, Mat, thing, trialKey } from '../src/sim/things.ts';
import { Biome } from '../src/sim/terrain.ts';
import { World } from '../src/sim/world.ts';

const F = CONFIG.feud;
const YEAR = CONFIG.time.ticksPerYear;
const SPEAR = thing(Mat.Stone, Form.Hafted);
const SPARKS = trialKey(Act.Hit, thing(Mat.Flint), thing(Mat.Ore), 0);

/** Two tribes of grown, armed, healthy people on an island without animals, `apart` tiles from each other. */
function rivals(first: number, second: number, apart: number): { w: World; r: Relation; us: Creature[]; them: Creature[] } {
  const w = new World(7, [first, second]);
  for (const c of w.creatures.filter((o) => !o.tribe)) w.kill(c, 'hunger');
  meet(w, w.tribes.get(1)!, w.tribes.get(2)!);
  const { terrain } = w;
  const spots = terrain.landTiles.map((i) => ({ x: (i % terrain.size) + 0.5, y: Math.floor(i / terrain.size) + 0.5 }));
  /** Dry land all the way. */
  const open = (x: number, y: number) => {
    for (let k = -3; k <= apart + 3; k++) for (const dy of [-3, 0, 3]) if (!terrain.isLand(x + k, y + dy)) return false;
    return true;
  };
  const at = spots.find((p) => open(p.x, p.y))!;
  const place = (tribe: number, x: number, y: number) => {
    const all = w.creatures.filter((c) => c.tribe === tribe && c.alive);
    all.forEach((c, i) => {
      Object.assign(c, { x: x + (i % 3) * 0.6, y: y + Math.floor(i / 3) * 0.6, age: c.maturity + 1, health: 1, energy: maxEnergy(c) });
      c.genome[Trait.Social] = 0;
      c.mind!.bag = [SPEAR];
    });
    w.tribes.get(tribe)!.home = { x, y };
    return all;
  };
  const us = place(1, at.x, at.y);
  const them = place(2, at.x + apart, at.y);
  w.grid.rebuild(w.creatures);
  return { w, r: w.relations.of(1, 2)!, us, them };
}

function kinds(w: World): string[] {
  return w.chronicle.map((e) => e.kind);
}

function muster(w: World, c: Creature): void {
  for (let i = 0; i < 2000 && !c.mind!.job; i++) c.mind!.job = musterRaid(w, c);
}

test('those who have no room blame the strangers around, not the ones far away', () => {
  const close = rivals(10, 10, 4);
  jostle(close.w);
  expect(close.r.trust).toBeLessThan(0);
  const far = rivals(10, 10, 40);
  jostle(far.w);
  expect(far.r.trust).toBe(0);
});

test('a heavy grudge turns into enmity, but not while an agreement holds', () => {
  const { w, r, us, them } = rivals(5, 5, 4);
  r.trust = F.from + 1;
  weigh(w);
  expect(r.feud).toBe(0);
  r.trust = F.from - 1;
  r.pact = Pact.Passage;
  w.tick = YEAR;
  weigh(w);
  expect(r.feud).toBe(0);
  r.pact = Pact.None;
  weigh(w);
  expect(r.feud).toBe(YEAR);
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'feud', sign: 'feud', tribe: 1, other: 2 });
  // Enemies have nothing to say to each other.
  learn(w, us[0]!, SPARKS, 'found');
  const before = r.trust;
  for (let i = 0; i < 600; i++) {
    w.tick += CONFIG.creatures.thinkEveryTicks;
    for (const c of us) if (c.alive) think(w, c);
  }
  expect(r.trust).toBe(before);
  expect(them.every((c) => !Object.keys(c.mind!.lore).length)).toBe(true);
});

test('losses and years wear enmity down, and peace lasts', () => {
  const { w, r } = rivals(5, 5, 4);
  r.trust = -60;
  w.tick = YEAR;
  weigh(w);
  w.tick += 29 * YEAR;
  weigh(w);
  expect(r.feud).toBe(YEAR);
  w.tick += 2 * YEAR;
  weigh(w);
  expect(r).toMatchObject({ feud: 0, trust: F.peace });
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'peace', dead: 0 });
  expect(w.chronicle.at(-1)!.sign).toBeUndefined();
  r.trust = -100;
  weigh(w);
  expect(r.feud).toBe(0);
  w.tick += F.truceYears * YEAR;
  weigh(w);
  expect(r.feud).toBe(w.tick);
  // Small tribes quarrel now and then. Only the first time is worth a mark.
  expect(w.chronicle.filter((e) => e.kind === 'feud').map((e) => e.sign)).toEqual(['feud', undefined]);
  // Most have fallen: that is enough at once.
  r.dead = [0, CONFIG.history.greatLoss];
  weigh(w);
  expect(r.feud).toBe(0);
  expect(w.chronicle.at(-1)).toMatchObject({ kind: 'peace', sign: 'peace', dead: CONFIG.history.greatLoss });
});

test('enemies who meet fight, the dead are counted and children are left alone', () => {
  const { w, r, us, them } = rivals(6, 3, 2);
  r.trust = -50;
  w.tick = YEAR;
  weigh(w);
  const child = them[2]!;
  child.age = child.maturity * 0.3;
  for (let i = 0; i < 4000 && them.slice(0, 2).some((c) => c.alive); i++) {
    w.tick++;
    w.grid.rebuild(w.creatures);
    for (const c of us) {
      if (i % CONFIG.creatures.thinkEveryTicks === 0) think(w, c);
      act(w, c);
      expect(c.targetId).not.toBe(child.id);
    }
  }
  expect(child.alive).toBe(true);
  expect(w.deaths.feud).toBe(2);
  expect(r.dead).toEqual([0, 2]);
  expect(r.trust).toBe(-50 - 2 * F.blood);
  expect(us.reduce((n, c) => n + c.mind!.slain, 0)).toBe(2);
  // Nobody eats them.
  expect(w.carcasses.filter((k) => k.human)).toHaveLength(2);
  for (const c of us) c.energy = maxEnergy(c) * 0.1;
  for (const c of us) think(w, c);
  expect(us.every((c) => c.targetId >= 0)).toBe(true);
});

test('allies of the dead take it amiss', () => {
  const w = new World(7, [5, 5, 5]);
  for (const [a, b] of [[1, 2], [2, 3], [1, 3]]) meet(w, w.tribes.get(a!)!, w.tribes.get(b!)!);
  Object.assign(w.relations.of(2, 3)!, { pact: Pact.Alliance, trust: 90 });
  const feud = w.relations.of(1, 2)!;
  Object.assign(feud, { trust: -60, feud: 1 });
  const [killer, victim] = [1, 2].map((t) => w.creatures.find((c) => c.tribe === t)!);
  Object.assign(killer!, { x: victim!.x, y: victim!.y, age: killer!.maturity + 1, action: Action.Hunt, targetId: victim!.id });
  victim!.health = 1e-6;
  act(w, killer!);
  expect(victim!.alive).toBe(false);
  expect(w.relations.of(1, 3)!.trust).toBeCloseTo(-F.blood * F.sympathy);
});

test('nobody raids alone, and nobody raids friends', () => {
  const few = rivals(3, 5, 20);
  few.r.feud = 1;
  muster(few.w, few.us[0]!);
  expect(few.us.every((c) => !c.mind!.job)).toBe(true);
  const friends = rivals(8, 3, 20);
  muster(friends.w, friends.us[0]!);
  expect(friends.us.every((c) => !c.mind!.job)).toBe(true);
});

test('nobody sets out for where a bay lies in between', () => {
  const { w, r, us } = rivals(9, 2, 20);
  Object.assign(r, { trust: -90, feud: 1 });
  const { terrain } = w;
  const home = w.tribes.get(1)!.home!;
  const middle = Math.floor(home.x + 10);
  for (let y = 0; y < terrain.size; y++) for (let x = middle; x < middle + 4; x++) terrain.biome[y * terrain.size + x] = Biome.Water;
  muster(w, us[0]!);
  expect(us.every((c) => !c.mind!.job)).toBe(true);
});

test('a raid gathers, goes there, burns an empty house and comes home; it survives saving on the way', () => {
  const start = rivals(9, 2, 20);
  const { r, them } = start;
  let { w, us } = start;
  Object.assign(r, { trust: -90, feud: 1 });
  const goal = { ...w.tribes.get(2)!.home! };
  for (const c of them) Object.assign(c, { x: w.tribes.get(1)!.home!.x, y: w.tribes.get(1)!.home!.y, age: 1 });
  w.grid.rebuild(w.creatures);
  for (let k = 0; k < 4; k++) w.houses.push({ x: goal.x + k, y: goal.y + 1, tribe: 2, logs: CONFIG.people.houseLogs, place: 0 });
  for (const c of us) learn(w, c, SPARKS, 'found');
  w.tick = YEAR;
  muster(w, us[0]!);
  const party = us.filter((c) => raidOf(c) === 2).length;
  expect(party).toBeGreaterThanOrEqual(F.party);
  expect(r.raid).toBe(YEAR);
  let came = 0;
  for (let i = 0; i < 4 * YEAR && us.some((c) => c.mind!.job?.trip); i++) {
    if (i === F.gatherTicks + 200) {
      expect(us.some((c) => raidOf(c) && !c.mind!.job!.trip!.raid!.start)).toBe(true);
      const ids = us.map((c) => c.id);
      w = loadWorld(JSON.parse(JSON.stringify(saveWorld(w))));
      expect(w.creatures.filter((c) => raidOf(c)).length).toBe(us.filter((c) => raidOf(c)).length);
      us = ids.map((id) => w.byId.get(id)!);
    }
    w.tick++;
    w.grid.rebuild(w.creatures);
    for (const c of us) {
      // Well fed and in good health: this is about the way there and back.
      c.energy = maxEnergy(c);
      if (i % CONFIG.creatures.thinkEveryTicks === 0) think(w, c);
      act(w, c);
      if (Math.hypot(c.x - goal.x, c.y - goal.y) < 6) came++;
    }
  }
  expect(came).toBeGreaterThan(0);
  expect(w.houses.length).toBeLessThan(4);
  expect(w.hearths.length).toBeGreaterThan(0);
  const raid = w.chronicle.find((e) => e.kind === 'raid')!;
  expect(raid).toMatchObject({ tribe: 1, other: 2, burnt: 4 - w.houses.length });
  expect(raid.sign).toBe('raid');
  expect(kinds(w).filter((k) => k === 'raid')).toHaveLength(1);
});

test('a world at war continues after loading exactly like the original', () => {
  const { w, r } = rivals(12, 8, 6);
  Object.assign(r, { trust: -80, feud: 1 });
  for (let i = 0; i < 300; i++) w.step();
  const copy = loadWorld(JSON.parse(JSON.stringify(saveWorld(w))));
  for (let i = 0; i < 900; i++) {
    w.step();
    copy.step();
  }
  expect(JSON.stringify(saveWorld(copy))).toBe(JSON.stringify(saveWorld(w)));
});

test('relations saved before there were enemies load as peaceful', () => {
  const { w } = rivals(5, 5, 4);
  const save = JSON.parse(JSON.stringify(saveWorld(w)));
  for (const r of save.relations) for (const k of ['feud', 'dead', 'raid', 'truce']) delete r[k];
  expect(loadWorld(save).relations.of(1, 2)).toMatchObject({ feud: 0, dead: [0, 0], raid: 0, truce: 0 });
});
