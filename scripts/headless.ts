/**
 * Runs worlds without graphics and checks the stage 1 acceptance criteria.
 * Usage: npm run headless -- [--years 200] [--seeds 10] [--from 1] [--trace]
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CONFIG } from '../src/config.ts';
import type { Sample } from '../src/sim/history.ts';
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
  /** Living and founding tribes. */
  tribes: [number, number];
  seconds: number;
}

function run(seed: number, years: number): Report {
  const started = performance.now();
  const world = new World(seed);
  const end = years * CONFIG.time.ticksPerYear;
  while (world.tick < end && world.creatures.length > 0) world.step();
  let generation = 0;
  for (const c of world.creatures) if (!c.tribe) generation = Math.max(generation, c.generation);
  return {
    seed, years: world.year, history: world.history, deaths: world.deaths, births: world.births, generation,
    known: world.knowledge.count / world.terrain.size ** 2, seconds: (performance.now() - started) / 1000,
    tribes: [[...world.tribes.values()].filter((t) => t.count > 0).length, world.tribes.size],
  };
}

function judge(r: Report, years: number) {
  const counts = r.history.map((s) => s.count);
  const first = r.history[0]!;
  const last = r.history.at(-1)!;
  const atCap = counts.filter((c) => c >= CONFIG.creatures.maxCount * 0.95).length / counts.length;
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
    console.log(`   shift in initial sd: ${j.shifts.map((s) => `${s.name} ${s.sd >= 0 ? '+' : ''}${s.sd.toFixed(1)}`).join(', ')}`);
    console.log(`   births ${r.births}, deaths ${Object.entries(r.deaths).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (process.argv.includes('--trace')) {
      const step = Math.max(1, Math.floor(r.history.length / 25));
      console.log(`   pop: ${r.history.filter((_, i) => i % step === 0).map((s) => `${s.count}(${s.hunters}h ${s.people ?? 0}p)`).join(' ')}`);
    }
  }
  console.log(`\nPeople alive in ${reports.filter((r) => (r.history.at(-1)!.people ?? 0) > 0).length}, hunters in ${reports.filter((r) => r.history.at(-1)!.hunters > 0).length} of ${total} worlds`);
  const ok = passed >= Math.ceil(total * CRITERIA.worldsNeeded);
  console.log(`\n${passed} of ${total} worlds pass, cap ${CONFIG.creatures.maxCount}: ${ok ? 'ACCEPTED' : 'NOT ACCEPTED'}`);
  process.exitCode = ok ? 0 : 1;
}
