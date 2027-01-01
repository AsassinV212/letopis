import { CONFIG } from '../config.ts';
import type { Creature } from './creature.ts';
import { Pact } from './diplomacy.ts';
import { Biome } from './terrain.ts';
import type { World } from './world.ts';

const P = CONFIG.people;
/** Two houses never stand closer than this, in tiles. */
const APART = 1.7;

/** Logs put together. It gives shelter while enough of them hold, and rots unless somebody mends it. */
export interface House {
  x: number;
  y: number;
  tribe: number;
  logs: number;
  /** The settlement it belongs to, 0 if it stands alone. */
  place: number;
}

export function isStanding(h: House): boolean {
  return h.logs >= P.houseFrame;
}

function squared(h: House, p: { x: number; y: number }): number {
  const dx = h.x - p.x;
  const dy = h.y - p.y;
  return dx * dx + dy * dy;
}

export function nearestHouse(world: World, p: { x: number; y: number }, reach: number, fits: (h: House) => boolean): House | null {
  let best: House | null = null;
  let bestD = reach * reach;
  const { x, y } = p;
  const { houses } = world;
  for (let i = 0; i < houses.length; i++) {
    const h = houses[i]!;
    const dy = h.y - y;
    // Most houses are far away, and half of the distance tells it.
    if (dy * dy >= bestD) continue;
    const dx = h.x - x;
    const d = dx * dx + dy * dy;
    if (d >= bestD || !fits(h)) continue;
    best = h;
    bestD = d;
  }
  return best;
}

/** How many more people than usual put up with each other around here, because they live under roofs. */
export function roomAround(world: World, c: Creature, reach: number): number {
  let room = 0;
  for (const h of world.houses) if (isStanding(h) && squared(h, c) < reach * reach) room += P.houseRoom;
  return Math.min(room, P.houseRoomMost);
}

function unfinishedNear(world: World, c: Creature): House | null {
  return nearestHouse(world, c, P.buildReach, (h) => h.logs <= P.houseLogs - 2 && (h.tribe === c.tribe || world.relations.pact(h.tribe, c.tribe) === Pact.Alliance));
}

/** The tribe has fewer places under its roofs than people. */
function isCrowded(world: World, tribe: number): boolean {
  let roofs = 0;
  for (const h of world.houses) if (h.tribe === tribe) roofs++;
  return roofs * P.houseRoom < world.tribes.get(tribe)!.count;
}

/** Whether this person has a use for logs. */
export function roofsShort(world: World, c: Creature): boolean {
  return isCrowded(world, c.tribe) || unfinishedNear(world, c) !== null;
}

/** Where this person would put logs: on an unfinished or rotten house of their own or of allies, or on a new one if roofs are short. Null: no need. */
export function buildingSite(world: World, c: Creature): { x: number; y: number } | null {
  const { terrain, plants, rng } = world;
  const unfinished = unfinishedNear(world, c);
  if (unfinished) return { x: unfinished.x, y: unfinished.y };
  if (!isCrowded(world, c.tribe)) return null;
  const tribe = world.tribes.get(c.tribe)!;
  // Beside the neighbours, else near the fireplace of the tribe, else where they are.
  let base: { x: number; y: number } = nearestHouse(world, c, P.buildReach, (h) => h.tribe === c.tribe) ?? c;
  if (base === c && tribe.home && (tribe.home.x - c.x) ** 2 + (tribe.home.y - c.y) ** 2 < P.buildReach ** 2) base = tribe.home;
  for (let k = 0; k < 8; k++) {
    const x = Math.floor(base.x + rng.range(-3.5, 3.5)) + 0.5;
    const y = Math.floor(base.y + rng.range(-3.5, 3.5)) + 0.5;
    if (!terrain.isLand(x, y)) continue;
    const i = Math.floor(y) * terrain.size + Math.floor(x);
    if (terrain.biome[i] === Biome.Mountain || plants.trees[i]! > 0.4) continue;
    if (!nearestHouse(world, { x, y }, APART, () => true)) return { x, y };
  }
  return null;
}

/** Puts logs onto the house that is being built here, or starts one. */
export function build(world: World, c: Creature, logs: number): void {
  const site = nearestHouse(world, c, 1.3, () => true);
  if (site) site.logs = Math.min(P.houseLogs, site.logs + logs);
  else world.houses.push({ x: Math.floor(c.x) + 0.5, y: Math.floor(c.y) + 0.5, tribe: c.tribe, logs, place: 0 });
}

/** Called four times a year. Houses of those who are gone stand until they rot. */
export function rot(world: World): void {
  for (const h of world.houses) h.logs -= P.houseWear;
  world.houses = world.houses.filter((h) => h.logs > 0.5);
}

/** Fire takes a house at once. */
export function burnDown(world: World): void {
  if (!world.plants.fires.length || !world.houses.length) return;
  const n = world.terrain.size;
  world.houses = world.houses.filter((h) => !world.plants.burning[Math.floor(h.y) * n + Math.floor(h.x)]);
}
