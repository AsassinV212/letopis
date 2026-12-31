import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';
import type { Creature } from '../src/sim/creature.ts';
import { Pact, keepWord, parley, trespass, type Relation } from '../src/sim/diplomacy.ts';
import { learn } from '../src/sim/mind.ts';
import { loadWorld, saveWorld, type Save } from '../src/sim/serialize.ts';
import { meet } from '../src/sim/society.ts';
import { Act, Mat, Result, Things, thing, trialKey } from '../src/sim/things.ts';
import { World } from '../src/sim/world.ts';

const D = CONFIG.diplomacy;
const YEAR = CONFIG.time.ticksPerYear;
const SIGNS = trialKey(Act.Join, thing(Mat.Coal), thing(Mat.Stone), 0);

/** Two tribes that have just met, and one speaker of each. */
function neighbours(): { w: World; r: Relation; a: Creature; b: Creature } {
  const w = new World(7, [5, 5]);
  const [first, second] = [...w.tribes.values()];
  meet(w, first!, second!);
  const speaker = (tribe: number) => w.creatures.find((c) => c.tribe === tribe)!;
  return { w, r: w.relations.of(first!.id, second!.id)!, a: speaker(first!.id), b: speaker(second!.id) };
}

function talk(w: World, a: Creature, b: Creature, times: number): void {
  for (let i = 0; i < times; i++) {
    w.tick += YEAR / 4;
    parley(w, a, b);
  }
}

test('coal leaves signs on what is smooth', () => {
  const things = new Things(1);
  const draw = (page: number) => things.result({ act: Act.Join, a: thing(Mat.Coal), b: thing(page), heat: 0 });
  expect(draw(Mat.Stone)).toBe(Result.Sign);
  expect(draw(Mat.Bone)).toBe(Result.Sign);
  expect(draw(Mat.Wood)).toBe(Result.Nothing);
});

test('talks lead to agreements in words, step by step, and no further without signs', () => {
  const { w, r, a, b } = neighbours();
  expect(r.pact).toBe(Pact.None);
  parley(w, a, b);
  expect(r.pact).toBe(Pact.None);
  const seen = new Set<number>();
  for (let i = 0; i < 100; i++) {
    talk(w, a, b, 1);
    seen.add(r.pact);
  }
  expect([...seen]).toEqual([Pact.None, Pact.Passage, Pact.Help]);
  // One side that can write is not enough.
  learn(w, a, SIGNS, 'found');
  talk(w, a, b, 5);
  expect(r.pact).toBe(Pact.Help);
  learn(w, b, SIGNS, 'found');
  talk(w, a, b, 1);
  expect(r.pact).toBe(Pact.Friendship);
  talk(w, a, b, D.patienceYears * 4);
  expect(r.pact).toBe(Pact.Alliance);
  expect(w.chronicle.filter((e) => e.kind === 'pact').map((e) => e.pact)).toEqual([1, 2, 3, 4]);
});

test('a word dies with those who gave it, a treaty outlives them until its term', () => {
  const { w, r, a, b } = neighbours();
  talk(w, a, b, 40);
  expect(r.pact).toBe(Pact.Help);
  w.kill(a, 'age');
  w.byId.delete(a.id);
  keepWord(w);
  expect(r.pact).toBe(Pact.Help);
  w.kill(b, 'age');
  w.byId.delete(b.id);
  keepWord(w);
  expect(r.pact).toBe(Pact.None);
  expect(w.chronicle.at(-1)!.kind).toBe('lapsed');

  Object.assign(r, { pact: Pact.Friendship, trust: 100, until: w.tick + YEAR });
  keepWord(w);
  expect(r.pact).toBe(Pact.Friendship);
  w.tick += 2 * YEAR;
  keepWord(w);
  expect(r.pact).toBe(Pact.Help);
});

test('taking from the land of others is resented if they see it, unless it was agreed on', () => {
  const { w, r, a, b } = neighbours();
  for (let i = 0; i <= CONFIG.people.landClaim; i++) w.land.visit(b.x, b.y, b.tribe);
  expect(w.land.ownerAt(b.x, b.y)).toBe(b.tribe);
  w.grid.rebuild(w.creatures);
  trespass(w, a, b.x, b.y, Pact.Passage);
  expect(r.trust).toBe(-D.offence);
  // On their own land people take what they like.
  trespass(w, b, b.x, b.y, Pact.Passage);
  expect(r.trust).toBe(-D.offence);
  r.pact = Pact.Passage;
  trespass(w, a, b.x, b.y, Pact.Passage);
  expect(r.trust).toBe(-D.offence);
  // A guest may pick berries, but not fell the woods.
  trespass(w, a, b.x, b.y, Pact.Friendship);
  expect(r.trust).toBe(-D.offence * 2);
  r.trust = -D.offence;
  r.pact = Pact.None;
  const { x, y } = b;
  for (const c of w.creatures) if (c.tribe === b.tribe) c.x = c.y = 0;
  w.grid.rebuild(w.creatures);
  trespass(w, a, x, y, Pact.Passage);
  expect(r.trust).toBe(-D.offence);
});

test('an agreement breaks when trust is gone', () => {
  const { w, r, a, b } = neighbours();
  talk(w, a, b, 40);
  r.trust = D.trustFor[Pact.Help]! - D.slack - 1;
  keepWord(w);
  expect(r.pact).toBe(Pact.Passage);
  expect(w.chronicle.at(-1)!.kind).toBe('broken');
});

test('relations are saved whole, and tribes of older saves start as acquaintances', () => {
  const { w, r, a, b } = neighbours();
  talk(w, a, b, 40);
  const save = JSON.parse(JSON.stringify(saveWorld(w))) as Save;
  const same = loadWorld(save);
  expect(same.relations.of(r.a, r.b)).toEqual(r);
  delete save.relations;
  expect(loadWorld(save).relations.of(r.a, r.b)).toMatchObject({ pact: Pact.None, trust: 0 });
});
