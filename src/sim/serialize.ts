import { CONFIG } from '../config.ts';
import { embody, newState, type Creature, type CreatureState } from './creature.ts';
import type { Sample } from './history.ts';
import type { Relation } from './diplomacy.ts';
import { signOld } from './events.ts';
import type { House } from './houses.ts';
import { copyMind, newMind, type Entry } from './mind.ts';
import type { Settlement } from './settlements.ts';
import type { Species } from './species.ts';
import { Knowledge } from './knowledge.ts';
import { DYES, type Tribe } from './tribes.ts';
import { World, type Carcass, type DeathCause, type Hearth } from './world.ts';

export const SAVE_VERSION = 1;
/** Every island had this size once. */
const FIRST_SIZE = 160;

export interface Save {
  version: number;
  seed: number;
  /** Side of the map; missing in worlds saved before islands came in sizes. */
  size?: number;
  tick: number;
  births: number;
  nextId: number;
  nextSpeciesId: number;
  rng: number[];
  climate: { warmth: number; wetness: number; droughtUntil: number; yearRain: number };
  deaths: Record<DeathCause, number>;
  creatures: (CreatureState & { genes: string })[];
  carcasses: Carcass[];
  species: Species[];
  /** Missing in worlds saved before people appeared. */
  tribes?: (Omit<Tribe, 'map'> & { chart?: string })[];
  /** Missing in worlds saved before tribes had land of their own. */
  land?: { owner: string; hold: string };
  /** Missing in worlds saved before things and discoveries appeared. */
  chronicle?: Entry[];
  hearths?: Hearth[];
  houses?: House[];
  /** Missing in worlds saved before houses grew into settlements and feet wore trails. */
  settlements?: Settlement[];
  paths?: { wear: string; stones: string };
  swaps?: number;
  /** Missing in worlds saved before tribes came to terms. */
  relations?: Relation[];
  picked?: [number, number][];
  history: Sample[];
  known: string;
  herbs: string;
  trees: string;
  burning: string;
  fires: number[];
}

function pack(a: Float32Array | Uint16Array | Uint8Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

function unpack(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

function unpackFloats(text: string): Float32Array {
  return new Float32Array(unpack(text).buffer);
}

function tribeState({ map, ...t }: Tribe): Omit<Tribe, 'map'> & { chart: string } {
  return { ...t, lore: { ...t.lore }, places: { ...t.places }, home: t.home && { ...t.home }, met: [...t.met], chart: pack(map.known) };
}

function stateOf(c: Creature): CreatureState & { genes: string } {
  const { genome, size, mass, speed, vision, maturity, herbSkill, meatSkill, basal, alive, ...state } = c;
  void [size, mass, speed, vision, maturity, herbSkill, meatSkill, basal, alive];
  return { ...state, mind: c.mind && copyMind(c.mind), genes: pack(genome) };
}

/** Call between steps. Terrain is not stored: it follows from the seed. */
export function saveWorld(w: World): Save {
  w.applyCommands();
  const { warmth, wetness, droughtUntil, yearRain } = w.climate;
  return {
    version: SAVE_VERSION,
    seed: w.seed,
    size: w.terrain.size,
    tick: w.tick,
    births: w.births,
    nextId: w.nextId,
    nextSpeciesId: w.species.nextId,
    rng: w.rng.getState(),
    climate: { warmth, wetness, droughtUntil, yearRain },
    deaths: { ...w.deaths },
    creatures: w.creatures.map(stateOf),
    carcasses: w.carcasses.map((k) => ({ ...k })),
    species: [...w.species.all.values()].map((s) => ({ ...s, centre: [...s.centre] })),
    tribes: [...w.tribes.values()].map(tribeState),
    land: { owner: pack(w.land.owner), hold: pack(w.land.hold) },
    chronicle: w.chronicle.map((e) => ({ ...e })),
    hearths: w.hearths.map((h) => ({ ...h })),
    houses: w.houses.map((h) => ({ ...h })),
    settlements: w.settlements.map((s) => ({ ...s })),
    paths: { wear: pack(w.paths.wear), stones: pack(w.paths.stones) },
    swaps: w.swaps,
    relations: [...w.relations.all.values()].map((r) => ({ ...r, speakers: [...r.speakers], flow: { ...r.flow }, dead: [...r.dead] })),
    picked: [...w.finds.bare],
    history: w.history.slice(),
    known: pack(w.knowledge.known),
    herbs: pack(w.plants.herbs),
    trees: pack(w.plants.trees),
    burning: pack(w.plants.burning),
    fires: [...w.plants.fires],
  };
}

export function loadWorld(save: Save): World {
  if (save.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${save.version}`);
  const w = new World(save.seed, null, save.size ?? FIRST_SIZE);
  w.tick = save.tick;
  w.births = save.births;
  w.nextId = save.nextId;
  w.rng.setState(save.rng);
  Object.assign(w.climate, save.climate);
  Object.assign(w.deaths, save.deaths);
  w.species.nextId = save.nextSpeciesId;
  for (const s of save.species) w.species.all.set(s.id, { ...s, centre: [...s.centre] });
  w.chronicle = (save.chronicle ?? []).map((e) => ({ ...e }));
  w.hearths = (save.hearths ?? []).map((h) => ({ ...h }));
  w.houses = (save.houses ?? []).map((h) => ({ ...h, place: h.place ?? 0 }));
  w.settlements = (save.settlements ?? []).map((s) => ({ ...s }));
  w.swaps = save.swaps ?? 0;
  if (save.paths) {
    w.paths.wear.set(unpackFloats(save.paths.wear));
    w.paths.stones.set(unpack(save.paths.stones));
  }
  for (const [tile, until] of save.picked ?? []) w.finds.bare.set(tile, until);
  for (const { genes, ...state } of save.creatures) {
    // Saves made before a field existed get its starting value.
    const c = embody({ ...newState(state.id, state.x, state.y), ...state }, unpackFloats(genes));
    if (c.tribe) c.mind = c.mind ? copyMind(c.mind) : newMind();
    w.creatures.push(c);
    w.byId.set(c.id, c);
  }
  w.carcasses = save.carcasses.map((k) => ({ ...k }));
  w.history.push(...save.history);
  w.knowledge.load(unpack(save.known));
  if (save.land) {
    w.land.owner.set(new Uint16Array(unpack(save.land.owner).buffer));
    w.land.hold.set(unpackFloats(save.land.hold));
  }
  for (const t of save.tribes ?? []) {
    const memory = CONFIG.people.mapYears * 4;
    const ended = t.ended ?? (t.count ? 0 : save.tick);
    const map = new Knowledge(ended ? 0 : w.terrain.size, memory);
    // Before tribes had maps of their own they shared the common one.
    if (!ended) map.load(t.chart === undefined ? w.knowledge.known.map((k) => k * memory) : unpack(t.chart));
    const others = save.tribes!.map((o) => o.id).filter((id) => id !== t.id);
    w.tribes.set(t.id, {
      id: t.id, name: t.name, bornTick: t.bornTick, ended, parent: t.parent ?? 0, dye: t.dye ?? (t.id - 1) % DYES, count: t.count,
      lore: { ...t.lore }, map, places: { ...t.places }, home: t.home ? { ...t.home } : null, met: [...(t.met ?? others)],
    });
  }
  if (save.relations) {
    for (const r of save.relations) {
      w.relations.start(r.a, r.b, 0, 0);
      Object.assign(w.relations.of(r.a, r.b)!, { ...r, speakers: [...r.speakers], swaps: r.swaps ?? 0, flow: { ...r.flow }, dead: [...(r.dead ?? [0, 0])] });
    }
  } else {
    // Acquaintances of old worlds start from scratch.
    for (const t of w.tribes.values()) for (const id of t.met) if (t.id < id && !t.ended && !w.tribes.get(id)!.ended) w.relations.start(t.id, id, 0, w.tick);
  }
  w.plants.herbs.set(unpackFloats(save.herbs));
  w.plants.trees.set(unpackFloats(save.trees));
  w.plants.burning.set(unpack(save.burning));
  w.plants.fires.push(...save.fires);
  signOld(w);
  return w;
}
