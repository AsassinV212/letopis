import { CONFIG } from '../config.ts';
import { act, think } from './behaviour.ts';
import { Climate } from './climate.ts';
import type { Command, SpawnKind } from './commands.ts';
import { Action } from './brain.ts';
import { embody, growth, lifespanFor, maxEnergy, newState, type Creature } from './creature.ts';
import { Trait, breed, founderGenome, randomStock, type Genome } from './genome.ts';
import { Grid } from './grid.ts';
import { addSample, takeSample, type Sample } from './history.ts';
import { Relations, intermarry, keepWord } from './diplomacy.ts';
import { jostle, weigh } from './feud.ts';
import { signOf } from './events.ts';
import { Finds } from './finds.ts';
import { burnDown, isStanding, nearestHouse, rot, type House } from './houses.ts';
import { Knowledge } from './knowledge.ts';
import { Paths } from './paths.ts';
import { fade, newMind, recount, type Entry } from './mind.ts';
import { Plants } from './plants.ts';
import { Rng } from './rng.ts';
import { survey, type Settlement } from './settlements.ts';
import { SpeciesBook } from './species.ts';
import { Biome, Terrain } from './terrain.ts';
import { Things } from './things.ts';
import { regroup } from './society.ts';
import { Land } from './territory.ts';
import { makeTribe, settle, type Settlers, type Tribe } from './tribes.ts';

const C = CONFIG.creatures;
const P = CONFIG.people;
const YEAR = CONFIG.time.ticksPerYear;

export type DeathCause = 'hunger' | 'age' | 'hunted' | 'wounds' | 'fire' | 'poison' | 'feud' | 'player';

export interface Carcass {
  id: number;
  x: number;
  y: number;
  meat: number;
  /** Of a person: people leave it alone. */
  human?: boolean;
}

/** A fire kept by people. */
export interface Hearth {
  x: number;
  y: number;
  /** Ticks it will still burn, and burn hot. */
  fuel: number;
  hot: number;
}

/** The whole simulation. Knows nothing about the browser. */
export class World {
  readonly seed: number;
  /** Nobody is born beyond this number of creatures. */
  readonly maxCount: number;
  readonly terrain: Terrain;
  readonly plants: Plants;
  readonly climate = new Climate();
  /** The map of the chronicler: everything any tribe has ever charted. */
  readonly knowledge: Knowledge;
  readonly land: Land;
  readonly paths: Paths;
  readonly things: Things;
  readonly finds: Finds;
  /** What the tribes discovered and forgot, oldest first. */
  chronicle: Entry[] = [];
  hearths: Hearth[] = [];
  houses: House[] = [];
  /** Every settlement there ever was; the id is its place in the list, counted from 1. */
  settlements: Settlement[] = [];
  /** Things swapped so far. */
  swaps = 0;
  readonly species: SpeciesBook;
  readonly rng: Rng;
  readonly grid: Grid<Creature>;
  readonly carcassGrid: Grid<Carcass>;
  /** Every tribe that ever lived here, by id. */
  readonly tribes = new Map<number, Tribe>();
  readonly relations = new Relations();
  readonly byId = new Map<number, Creature>();
  readonly history: Sample[] = [];
  readonly deaths: Record<DeathCause, number> = { hunger: 0, age: 0, hunted: 0, wounds: 0, fire: 0, poison: 0, feud: 0, player: 0 };
  creatures: Creature[] = [];
  carcasses: Carcass[] = [];
  tick = 0;
  births = 0;
  nextId = 1;
  private newborn: Creature[] = [];
  private pending: Command[] = [];

  /** With `settlers` null the world stays empty, ready to be filled from a save. */
  constructor(seed: number, settlers: Settlers | null = P.founders, size: number = CONFIG.world.size) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.terrain = new Terrain(seed, size);
    this.maxCount = Math.floor(size * size * C.maxPerTile);
    this.plants = new Plants(this.terrain);
    this.knowledge = new Knowledge(this.terrain.size);
    this.land = new Land(this.terrain.size);
    this.paths = new Paths(this.terrain.size);
    this.species = new SpeciesBook(seed);
    this.things = new Things(seed);
    this.finds = new Finds(this.terrain, seed);
    this.grid = new Grid(this.terrain.size);
    this.carcassGrid = new Grid(this.terrain.size);
    if (settlers === null) return;
    this.plants.seed(this.rng);
    const herds = this.placeFounders();
    this.placePeople(settlers, herds);
    this.sweep();
    this.record();
  }

  get year(): number {
    return this.tick / YEAR;
  }

  /** The only way to change the world from outside. Takes effect at the start of the next step. */
  command(c: Command): void {
    this.pending.push(c);
  }

  /** Applies waiting commands now, so that edits are visible while the game is paused. */
  applyCommands(): void {
    if (this.pending.length === 0) return;
    const commands = this.pending;
    this.pending = [];
    for (const c of commands) this.apply(c);
    this.sweep();
  }

  step(): void {
    this.applyCommands();
    const { rng, climate, plants } = this;
    climate.update(this.tick, rng);
    plants.grow(this.tick, climate, rng);
    plants.burn(climate, rng);
    burnDown(this);
    this.grid.rebuild(this.creatures);
    this.carcassGrid.rebuild(this.carcasses);

    const cold = Math.max(0, -climate.temperature) * C.coldCost;
    for (const c of this.creatures) if (c.alive) this.live(c, cold);

    const decay = 1 - CONFIG.creatures.meatDecayPerYear / YEAR;
    for (const k of this.carcasses) k.meat = k.meat * decay - 0.005;
    this.carcasses = this.carcasses.filter((k) => k.meat > C.meatLeftovers);
    this.sweep();
    for (const h of this.hearths) {
      h.fuel--;
      h.hot--;
    }
    if (this.hearths.some((h) => h.fuel <= 0)) this.hearths = this.hearths.filter((h) => h.fuel > 0);

    this.tick++;
    if (this.tick % (YEAR / 4) === 0) this.remember();
    if (this.tick % YEAR === 0) this.species.recentre(this.creatures);
    if (this.tick % (YEAR / CONFIG.history.samplesPerYear) === 0) this.record();
  }

  note(entry: Entry): void {
    const { chronicle } = this;
    const sign = signOf(this, entry);
    if (sign) entry.sign = sign;
    const at = entry.x === undefined ? this.placeOf(entry) : null;
    if (at) Object.assign(entry, { x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 });
    chronicle.push(entry);
    if (chronicle.length <= CONFIG.history.maxEntries) return;
    // What concerned a single tribe is forgotten before what concerned the island, great events last.
    let least = chronicle.findIndex((e) => e.wide === false && !e.sign);
    if (least < 0) least = chronicle.findIndex((e) => !e.sign);
    chronicle.splice(Math.max(0, least), 1);
  }

  /** Where an event happened: in the settlement, where the one who did it stands, or at the home of the tribe. */
  private placeOf({ place, person, tribe }: Entry): { x: number; y: number } | null {
    return (place && this.settlements[place - 1]) || this.byId.get(person) || this.tribes.get(tribe)?.home || null;
  }

  lightHearth(x: number, y: number): void {
    this.hearths.push({ x, y, fuel: P.hearthTicks, hot: 0 });
  }

  /** Memories fade, tribes find out what they have lost. */
  private remember(): void {
    this.finds.forgetOld(this.tick);
    for (const c of this.creatures) if (c.mind) fade(c.mind);
    regroup(this);
    jostle(this);
    keepWord(this);
    weigh(this);
    rot(this);
    survey(this);
    this.land.fade();
    this.paths.fade();
    recount(this);
  }

  newTribe(parent: Tribe | null): Tribe {
    return makeTribe(this.tribes, this.seed, this.tick, this.terrain.size, parent);
  }

  /** The place a tribe calls home: dry land where its people have lately spent most of their time. */
  homeOf(tribe: number): { x: number; y: number } | null {
    const p = this.land.heart(tribe);
    if (!p || this.terrain.isLand(p.x, p.y)) return p;
    const half = P.landCell / 2;
    for (let y = p.y - half + 0.5; y < p.y + half; y++) {
      for (let x = p.x - half + 0.5; x < p.x + half; x++) if (this.terrain.isLand(x, y)) return { x, y };
    }
    return null;
  }

  /** What a person sees goes on the map of the tribe, and the chronicler copies it. */
  private chart(c: Creature): void {
    const reach = c.vision * P.mapping;
    this.tribes.get(c.tribe)!.map.reveal(c.x, c.y, reach);
    this.knowledge.reveal(c.x, c.y, reach);
  }

  private warmed(c: Creature): boolean {
    for (const h of this.hearths) {
      const dx = h.x - c.x;
      const dy = h.y - c.y;
      if (dx * dx + dy * dy < P.hearthReach * P.hearthReach) return true;
    }
    return nearestHouse(this, c, P.houseReach, isStanding) !== null;
  }

  kill(c: Creature, cause: DeathCause): void {
    if (!c.alive) return;
    c.alive = false;
    this.deaths[cause]++;
    this.byId.delete(c.id);
    if (c.tribe) this.tribes.get(c.tribe)!.count--;
    else this.leaveSpecies(c);
    if (cause === 'player') return;
    const g = growth(c);
    this.carcasses.push({ id: this.nextId++, x: c.x, y: c.y, meat: C.meatPerMass * c.mass * g * g + Math.max(0, c.energy) * 0.5, ...(c.tribe && { human: true }) });
  }

  /** The end of a kind that was once common enters the chronicle if people have been where its last one died. */
  private leaveSpecies({ species, x, y }: Creature): void {
    const s = this.species.get(species);
    this.species.leave(species, this.tick);
    if (s.count || s.peak < CONFIG.history.commonSpecies || !this.knowledge.known[Math.floor(y) * this.terrain.size + Math.floor(x)]) return;
    this.note({ tick: this.tick, kind: 'extinct', tribe: 0, trial: 0, person: 0, species, x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 });
  }

  giveBirth(mother: Creature, father: Creature): void {
    if (this.byId.size >= this.maxCount) return;
    const genome = breed(mother.genome, father.genome, this.rng);
    const cost = C.birthCost * maxEnergy(mother);
    const share = C.partnerCost * maxEnergy(father);
    mother.energy -= cost;
    father.energy -= share;
    const pause = (mother.tribe ? P : C).birthPauseYears * YEAR;
    mother.pause = pause;
    father.pause = pause * 0.5;
    mother.children++;
    father.children++;
    const child = this.settle(genome, mother.x, mother.y, mother.species, mother.tribe);
    // Everything the parents gave stays with the child: a reserve for its first weeks.
    child.energy = cost + share;
    child.parents = [mother.id, father.id];
    child.generation = Math.max(mother.generation, father.generation) + 1;
    child.memX = mother.memX;
    child.memY = mother.memY;
    child.memValue = mother.memValue;
    this.births++;
    if (mother.tribe) intermarry(this, mother.tribe, father.tribe);
    this.newborn.push(child);
  }

  private live(c: Creature, cold: number): void {
    c.age++;
    if (c.pause > 0) c.pause--;
    if ((this.tick + c.id) % C.thinkEveryTicks === 0) {
      if (c.mind) c.mind.warm = this.warmed(c);
      think(this, c);
      if (c.tribe) {
        this.chart(c);
        this.land.visit(c.x, c.y, c.tribe);
      }
    }
    act(this, c);
    if (!c.alive) return;
    if (c.mind && c.mind.rest > 0) c.mind.rest--;
    const g = growth(c);
    const resting = c.action === Action.Rest;
    const fast = 1 - C.fasting * c.meatSkill * Math.max(0, 1 - c.energy / maxEnergy(c));
    c.energy -= c.basal * g * (1 + (c.mind?.warm ? 0 : cold) / c.size) * (resting ? C.restSaving : 1) * fast;
    if (c.health < 1 && c.energy > 0) c.health = Math.min(1, c.health + C.healPerTick * (resting ? 3 : 1));
    const tile = Math.floor(c.y) * this.terrain.size + Math.floor(c.x);
    if (this.plants.burning[tile]) {
      c.health -= CONFIG.fire.damagePerTick;
      if (c.health <= 0) this.kill(c, 'fire');
    }
    if (c.energy <= 0) this.kill(c, 'hunger');
    else if (c.health <= 0) this.kill(c, 'wounds');
    else if (c.age > c.lifespan) this.kill(c, 'age');
  }

  /** Drops the dead and lets in the newborn. */
  private sweep(): void {
    this.creatures = this.creatures.filter((c) => c.alive);
    if (this.newborn.length) this.creatures.push(...this.newborn);
    this.newborn = [];
  }

  private record(): void {
    addSample(this.history, takeSample(this.tick, this.creatures, this.species.listed().length));
  }

  /** Gives a genome a body and a species or a tribe. The caller adds it to `newborn`. */
  private settle(genome: Genome, x: number, y: number, motherSpecies: number, tribe = 0): Creature {
    const state = newState(this.nextId++, x, y);
    state.tribe = tribe;
    state.lifespan = lifespanFor(genome, this.rng.next(), tribe > 0);
    const c = embody(state, genome);
    if (tribe) {
      c.mind = newMind();
      this.tribes.get(tribe)!.count++;
    } else {
      const s = motherSpecies ? this.species.classify(genome, motherSpecies, this.tick) : this.species.create(genome, this.tick, 0);
      c.species = s.id;
      this.species.join(s);
    }
    this.byId.set(c.id, c);
    return c;
  }

  /** Returns where the herds live. */
  private placeFounders(): { x: number; y: number }[] {
    const n = this.terrain.size;
    const home = this.homes();
    const herds = Array.from({ length: Math.round((n * n) / C.tilesPerHerd) }, (_, k) => {
      const diet = C.founderGrazerDiets[k % C.founderGrazerDiets.length]!;
      const i = home[this.rng.int(home.length)]!;
      const place = { x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5 };
      this.placeStock(place.x, place.y, C.foundersPerHerd, randomStock(this.rng, diet), 9);
      return place;
    });
    const pack = randomStock(this.rng, C.founderHunterDiet);
    // A slow or short-sighted hunter would not have made it to the island at all.
    for (const t of [Trait.Speed, Trait.Vision]) pack[t] = Math.max(pack[t]!, this.rng.range(...C.founderHunterSenses));
    let species = 0;
    for (const { x, y } of herds) species = this.placeStock(x, y, C.huntersPerHerd, pack, 9, species);
    return herds;
  }

  /** Tiles where one can live. */
  private homes(): number[] {
    return this.terrain.landTiles.filter((i) => {
      const b = this.terrain.biome[i];
      return b === Biome.Meadow || b === Biome.Forest;
    });
  }

  /** Tribes land away from each other and from the herds with their hunters. */
  private placePeople(settlers: Settlers, taken: { x: number; y: number }[]): void {
    const n = this.terrain.size;
    const home = this.homes();
    for (const size of settle(settlers, this.rng)) {
      let best = { x: 0, y: 0 };
      let bestDistance = -1;
      for (let k = 0; k < 10; k++) {
        const i = home[this.rng.int(home.length)]!;
        const x = (i % n) + 0.5;
        const y = Math.floor(i / n) + 0.5;
        let nearest = Infinity;
        for (const t of taken) nearest = Math.min(nearest, (t.x - x) * (t.x - x) + (t.y - y) * (t.y - y));
        if (nearest > bestDistance) {
          best = { x, y };
          bestDistance = nearest;
        }
      }
      taken.push(best);
      this.foundTribe(best.x, best.y, size);
    }
  }

  private foundTribe(x: number, y: number, size: number): void {
    const { id } = this.newTribe(null);
    const traits = P.traits.map(([low, high]) => this.rng.range(low, high));
    const from = this.newborn.length;
    this.placeStock(x, y, size, traits, 3, 0, id);
    for (const c of this.newborn.slice(from)) this.chart(c);
  }

  /** Scatters relatives around a point. Returns their species. */
  private placeStock(x: number, y: number, count: number, traits: readonly number[], spread: number, species = 0, tribe = 0): number {
    for (let k = 0; k < count && this.byId.size < this.maxCount; k++) {
      let px = x;
      let py = y;
      for (let t = 0; t < 8; t++) {
        const qx = x + this.rng.range(-spread, spread);
        const qy = y + this.rng.range(-spread, spread);
        if (this.terrain.isLand(qx, qy)) {
          px = qx;
          py = qy;
          break;
        }
      }
      const c = this.settle(founderGenome(traits, this.rng), px, py, species, tribe);
      species ||= c.species;
      c.age = Math.floor(this.rng.next() * c.lifespan * 0.6);
      c.energy = maxEnergy(c) * 0.8;
      this.newborn.push(c);
    }
    return species;
  }

  private apply(c: Command): void {
    const n = this.terrain.size;
    switch (c.type) {
      case 'food':
        this.plants.feed(c.x, c.y, c.radius);
        break;
      case 'spawn': {
        if (!this.terrain.isLand(c.x, c.y)) break;
        if (c.kind === 'people') {
          this.foundTribe(c.x, c.y, Math.max(P.minTribe, c.count));
          break;
        }
        const diets: Record<Exclude<SpawnKind, 'people'>, [number, number]> = { grazer: [0.05, 0.25], hunter: [0.7, 0.9], random: [0, 1] };
        this.placeStock(c.x, c.y, c.count, randomStock(this.rng, diets[c.kind]), 3);
        break;
      }
      case 'remove':
        for (const o of this.creatures) {
          const dx = o.x - c.x;
          const dy = o.y - c.y;
          if (dx * dx + dy * dy <= c.radius * c.radius) this.kill(o, 'player');
        }
        break;
      case 'climate':
        this.climate.warmth = Math.min(1, Math.max(-1, c.warmth));
        this.climate.wetness = Math.min(1, Math.max(-1, c.wetness));
        break;
      case 'drought':
        this.climate.droughtUntil = this.tick + CONFIG.climate.droughtYears * YEAR;
        break;
      case 'fire': {
        if (c.x >= 0 && c.y >= 0 && c.x < n && c.y < n) this.plants.ignite(Math.floor(c.y) * n + Math.floor(c.x));
        break;
      }
    }
  }

}
