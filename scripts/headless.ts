/**
 * Runs worlds without graphics, checks the acceptance criteria and reports what people discovered.
 * Usage: npm run headless -- [--years 200] [--seeds 10] [--from 1] [--trace]
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CONFIG } from '../src/config.ts';
import type { Sample } from '../src/sim/history.ts';
import { Act, Form, LOG, Mat, Result, formOf, materialOf, trialOf } from '../src/sim/things.ts';
import { Pact, type Relation } from '../src/sim/diplomacy.ts';
import { isStanding } from '../src/sim/houses.ts';
import { linkedTo } from '../src/sim/settlements.ts';
import type { Entry } from '../src/sim/mind.ts';
import { World, type DeathCause } from '../src/sim/world.ts';

// Fixed before the first run. Do not tune these to make a run pass.
const CRITERIA = {
  /** Share of time the population may spend at 95% of the cap or above. */
  maxTimeAtCap: 0.1,
  /** A trait counts as changed when its mean moved by this many initial standard deviations... */
  minShift: 1,
  /** ...and at least this many traits have to do so. */
  minTraits: 2,
  worldsNeeded: 0.8,
};
const TRAITS = ['size', 'speed', 'vision', 'diet', 'curiosity', 'social', 'hue', 'tone'];

interface Report {
  seed: number;
  years: number;
  history: Sample[];
  deaths: Record<DeathCause, number>;
  births: number;
  generation: number;
  known: number;
  cap: number;
  /** Living and founding tribes. */
  tribes: [number, number];
  /** At the end: share of people on the land of their tribe, and of the whole map an average tribe remembers. */
  society: { atHome: number; remembers: number };
  /** Step of development -> year in which the first tribe reached it. */
  steps: Record<string, number>;
  /** How often tribes discovered, adopted and lost a piece of knowledge, split, united, met and died out. */
  lore: Record<Entry['kind'], number>;
  /** Great events by their signs. */
  signs: Record<string, number>;
  /** What the average living person knows. */
  facts: number;
  /** Step of development -> how many of the living know it at the end. */
  keepers: Record<string, number>;
  /** People with a spear and with something of iron, burning hearths and standing houses at the end. */
  inUse: { spears: number; iron: number; hearths: number; houses: number };
  /** Agreements in force at the end, by number of the pact, and the year of the first of each kind. */
  pacts: { now: number[]; first: number[] };
  /** Settlements at the end, all there ever were, houses in the largest, and how many have a trail to another one. */
  places: { now: number; ever: number; largest: number; linked: number };
  /** Tiles with a trail and with stones at the end. */
  roads: { trails: number; stones: number };
  /** Things swapped in all and between tribes, and the pairs of living tribes that trade. */
  trade: { swaps: number; abroad: number; pairs: number };
  /** Raids that came to blows, people killed and houses destroyed in them, and enmities that last. */
  war: { raids: number; killed: number; burnt: number; now: number };
  /** Year of the first settlement, of the first swap between tribes and of the first enmity. */
  firsts: { settled?: number; trade?: number; feud?: number };
  seconds: number;
}

const STEPS = ['fire', 'spear', 'cooking', 'coal fire', 'IRON', 'iron knife', 'iron spear', 'log', 'house', 'signs', 'paving'];

/** Step of development a piece of knowledge belongs to. */
function stepOf(world: World, key: number): string | null {
  const trial = trialOf(key);
  const result = world.things.result(trial);
  if (result === Result.Fire) return 'fire';
  if (result === Result.Poison) return 'poison';
  if (result === Result.Fuel) return materialOf(trial.a) === Mat.Coal ? 'coal fire' : null;
  if (result === Result.House) return 'house';
  if (result === Result.Sign) return 'signs';
  if (result === Result.Road) return 'paving';
  if (result === LOG) return 'log';
  if (result < 0) return trial.act === Act.Eat && result === Result.Food ? 'food' : null;
  const iron = materialOf(result) === Mat.Iron;
  if (formOf(result) === Form.Raw) return 'IRON';
  if (formOf(result) === Form.Cooked) return 'cooking';
  return (iron ? 'iron ' : '') + (formOf(result) === Form.Edge ? 'knife' : 'spear');
}

function run(seed: number, years: number): Report {
  const started = performance.now();
  const world = new World(seed);
  const end = years * CONFIG.time.ticksPerYear;
  const steps: Record<string, number> = {};
  const lore = { found: 0, heard: 0, lost: 0, split: 0, joined: 0, met: 0, gone: 0, pact: 0, broken: 0, lapsed: 0, settled: 0, merged: 0, deserted: 0, trade: 0, extinct: 0, feud: 0, raid: 0, peace: 0 };
  const signs: Record<string, number> = {};
  const firsts: Report['firsts'] = {};
  const firstPacts = [0, 0, 0, 0, 0];
  /** Relations of all tribes that ever traded; those of the dead ones are kept here. */
  const abroad = new Set<Relation>();
  /** What they cost is added to the entries as it happens. */
  const raids: Entry[] = [];
  // Counted as they are written down: the chronicle itself is trimmed, and its ticks may be one ahead of a step.
  const note = world.note.bind(world);
  world.note = (e) => {
    note(e);
    lore[e.kind]++;
    if (e.sign) signs[e.sign] = (signs[e.sign] ?? 0) + 1;
    if (e.kind === 'raid') raids.push(e);
    if (e.kind === 'settled' || e.kind === 'trade' || e.kind === 'feud') firsts[e.kind] ??= Math.floor(world.year);
    if (e.kind === 'trade') abroad.add(world.relations.of(e.tribe, e.other!)!);
    if (e.kind === 'pact') firstPacts[e.pact!] ||= Math.floor(world.year);
    if (e.kind !== 'found' && e.kind !== 'heard') return;
    const step = stepOf(world, e.trial);
    if (step) steps[step] ??= Math.floor(world.year);
  };
  while (world.tick < end && world.creatures.length > 0) world.step();
  const minds = world.creatures.flatMap((c) => (c.mind ? [c.mind] : []));
  const keepers: Record<string, number> = {};
  for (const m of minds) {
    const known = Object.keys(m.lore).map(Number).filter((k) => m.lore[k]! > 0);
    for (const step of new Set(known.map((k) => stepOf(world, k)))) if (step) keepers[step] = (keepers[step] ?? 0) + 1;
  }
  const people = world.creatures.filter((c) => c.tribe);
  const living = [...world.tribes.values()].filter((t) => t.count > 0);
  const having = (test: (t: number) => boolean) => minds.filter((m) => m.bag.some(test)).length;
  const places = world.settlements.filter((s) => s.houses > 0);
  const tiles = world.terrain.landTiles;
  let generation = 0;
  for (const c of world.creatures) if (!c.tribe) generation = Math.max(generation, c.generation);
  return {
    seed, years: world.year, history: world.history, deaths: world.deaths, births: world.births, generation,
    known: world.knowledge.count / world.terrain.size ** 2, cap: world.maxCount, seconds: (performance.now() - started) / 1000,
    steps, lore, signs, facts: minds.reduce((sum, m) => sum + Object.values(m.lore).filter((v) => v > 0).length, 0) / Math.max(1, minds.length),
    tribes: [living.length, world.tribes.size],
    society: {
      atHome: people.filter((c) => world.land.ownerAt(c.x, c.y) === c.tribe).length / Math.max(1, people.length),
      remembers: living.reduce((sum, t) => sum + t.map.count / world.knowledge.count, 0) / Math.max(1, living.length),
    },
    keepers, inUse: { spears: having((t) => formOf(t) === Form.Hafted), iron: having((t) => materialOf(t) === Mat.Iron), hearths: world.hearths.length, houses: world.houses.filter(isStanding).length },
    pacts: { now: Object.values(Pact).map((p) => [...world.relations.all.values()].filter((r) => r.pact === p).length), first: firstPacts },
    places: {
      now: places.length, ever: world.settlements.length, largest: Math.max(0, ...places.map((s) => s.houses)),
      linked: places.filter((s) => linkedTo(world, s).length > 0).length,
    },
    roads: { trails: tiles.filter((i) => world.paths.isTrail(i)).length, stones: world.paths.stones.reduce((n, s) => n + (s ? 1 : 0), 0) },
    trade: { swaps: world.swaps, abroad: [...abroad].reduce((n, r) => n + r.swaps, 0), pairs: [...world.relations.all.values()].filter((r) => r.swaps).length },
    war: {
      raids: raids.length, killed: raids.reduce((n, e) => n + (e.dead ?? 0), 0), burnt: raids.reduce((n, e) => n + (e.burnt ?? 0), 0),
      now: [...world.relations.all.values()].filter((r) => r.feud).length,
    },
    firsts,
  };
}

function judge(r: Report, years: number) {
  const counts = r.history.map((s) => s.count);
  const first = r.history[0]!;
  const last = r.history.at(-1)!;
  const atCap = counts.filter((c) => c >= r.cap * 0.95).length / counts.length;
  // Hue is a circle, so the shift of its plain mean is meaningless and is left out.
  const shifts = TRAITS.map((name, i) => ({ name, sd: (last.means[i]! - first.means[i]!) / first.spreads[i]! })).filter((s) => s.name !== 'hue');
  const changed = shifts.filter((s) => Math.abs(s.sd) >= CRITERIA.minShift);
  // People are not what is judged here: the animal world has to hold on its own.
  const alive = r.years >= years && last.count > (last.people ?? 0);
  return {
    alive, atCap, shifts, changed, last, min: Math.min(...counts), max: Math.max(...counts),
    mean: counts.reduce((a, b) => a + b, 0) / counts.length,
    pass: alive && atCap <= CRITERIA.maxTimeAtCap && changed.length >= CRITERIA.minTraits,
  };
}

function argument(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
}

if (!isMainThread) {
  const { seed, years } = workerData as { seed: number; years: number };
  parentPort!.postMessage(run(seed, years));
} else {
  const years = argument('years', 200);
  const from = argument('from', 1);
  const queue = Array.from({ length: argument('seeds', 10) }, (_, i) => from + i);
  const total = queue.length;
  const reports: Report[] = [];
  const next = async (): Promise<void> => {
    const seed = queue.shift();
    if (seed === undefined) return;
    const report = await new Promise<Report>((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { seed, years } });
      w.once('message', resolve);
      w.once('error', reject);
    });
    reports.push(report);
    console.error(`finished seed ${seed} in ${report.seconds.toFixed(0)}s (${reports.length} of ${total})`);
    return next();
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(total, availableParallelism() - 2)) }, next));
  reports.sort((a, b) => a.seed - b.seed);

  let passed = 0;
  for (const r of reports) {
    const j = judge(r, years);
    if (j.pass) passed++;
    const l = j.last;
    console.log(
      `seed ${r.seed}: ${j.pass ? 'PASS' : 'FAIL'} | years ${r.years.toFixed(0)} | pop end ${l.count}, min ${j.min}, mean ${j.mean.toFixed(0)}, max ${j.max} | at cap ${(j.atCap * 100).toFixed(1)}%` +
        ` | graze/omni/hunt ${l.grazers}/${l.omnivores}/${l.hunters} | species ${l.species} | gen ${r.generation} | known ${(r.known * 100).toFixed(0)}% | ${r.seconds.toFixed(0)}s`,
    );
    const people = r.history.map((s) => s.people ?? 0);
    console.log(`   people end ${people.at(-1)}, min ${Math.min(...people)}, max ${Math.max(...people)} | tribes ${r.tribes[0]} of ${r.tribes[1]}`);
    const { split, joined, gone, met } = r.lore;
    console.log(`   tribes: split ${split}, united ${joined}, died out ${gone}, met ${met} | on own land ${(r.society.atHome * 100).toFixed(0)}%, a tribe remembers ${(r.society.remembers * 100).toFixed(0)}% of the map`);
    console.log(`   first years: ${Object.entries(r.steps).map(([k, v]) => `${k} ${v}`).join(', ')} | found ${r.lore.found}, heard ${r.lore.heard}, lost ${r.lore.lost} | ${r.facts.toFixed(1)} facts per person`);
    const [strangers, passage, help, friends, allies] = r.pacts.now;
    console.log(`   agreements at the end: none ${strangers}, passage ${passage}, help ${help}, friendship ${friends}, alliance ${allies} | first in year ${r.pacts.first.slice(1).map((y) => y || '-').join(', ')} | made ${r.lore.pact}, broken ${r.lore.broken}, lapsed ${r.lore.lapsed}`);
    const { spears, iron, hearths, houses } = r.inUse;
    console.log(`   at the end: known to ${STEPS.map((k) => `${k} ${r.keepers[k] ?? 0}`).join(', ')} | people with a spear ${spears}, with iron ${iron}, hearths ${hearths}, houses ${houses}`);
    console.log(`   settlements ${r.places.now} of ${r.places.ever}, largest ${r.places.largest} houses, with a trail to another ${r.places.linked}, first in year ${r.firsts.settled ?? '-'}, merged ${r.lore.merged}, deserted ${r.lore.deserted} | tiles with trails ${r.roads.trails}, with stones ${r.roads.stones}`);
    console.log(`   swaps ${r.trade.swaps}, between tribes ${r.trade.abroad}, first in year ${r.firsts.trade ?? '-'}, pairs trading ${r.trade.pairs}`);
    console.log(`   enmities ${r.lore.feud}, first in year ${r.firsts.feud ?? '-'}, lasting ${r.war.now}, peace made ${r.lore.peace} | killed ${r.deaths.feud}, of them ${r.war.killed} in ${r.war.raids} raids, houses destroyed ${r.war.burnt}`);
    console.log(`   great events ${Object.values(r.signs).reduce((a, b) => a + b, 0)}: ${Object.entries(r.signs).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    console.log(`   shift in initial sd: ${j.shifts.map((s) => `${s.name} ${s.sd >= 0 ? '+' : ''}${s.sd.toFixed(1)}`).join(', ')}`);
    console.log(`   births ${r.births}, deaths ${Object.entries(r.deaths).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (process.argv.includes('--trace')) {
      const step = Math.max(1, Math.floor(r.history.length / 25));
      console.log(`   pop: ${r.history.filter((_, i) => i % step === 0).map((s) => `${s.count}(${s.hunters}h ${s.people ?? 0}p)`).join(' ')}`);
    }
  }
  console.log(`\nPeople alive in ${reports.filter((r) => (r.history.at(-1)!.people ?? 0) > 0).length}, hunters in ${reports.filter((r) => r.history.at(-1)!.hunters > 0).length} of ${total} worlds`);
  for (const step of STEPS) {
    const when = reports.flatMap((r) => r.steps[step] ?? []).sort((a, b) => a - b);
    console.log(`${step}: in ${when.length} of ${total} worlds${when.length ? `, years ${when.join(', ')}` : ''}`);
  }
  const ok = passed >= Math.ceil(total * CRITERIA.worldsNeeded);
  console.log(`\n${passed} of ${total} worlds pass, cap ${reports[0]!.cap}: ${ok ? 'ACCEPTED' : 'NOT ACCEPTED'}`);
  process.exitCode = ok ? 0 : 1;
}
