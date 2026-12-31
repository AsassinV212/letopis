import { CONFIG } from '../config.ts';
import { Action, type ActionId } from './brain.ts';
import { Trait, type Genome } from './genome.ts';
import type { Mind } from './mind.ts';

/** State that is saved with the world. */
export interface CreatureState {
  id: number;
  /** 0 for people: they are no part of the family tree of animals. */
  species: number;
  /** 0 for animals. */
  tribe: number;
  parents: [number, number] | null;
  generation: number;
  children: number;
  kills: number;
  x: number;
  y: number;
  /** Direction of travel, unit length. */
  hx: number;
  hy: number;
  energy: number;
  /** 0..1 */
  health: number;
  /** Ticks. */
  age: number;
  lifespan: number;
  /** Ticks until it can have offspring again. */
  pause: number;
  action: ActionId;
  /** Where the current action leads; meaningless when hasTarget is false. */
  tx: number;
  ty: number;
  hasTarget: boolean;
  /** Prey or partner being followed, 0 if none. */
  targetId: number;
  /** Remembered feeding place and how good it was. */
  memX: number;
  memY: number;
  memValue: number;
  /** Kin seen at the last look around; they help when attacked. */
  kin: number;
  /** Other meat eaters living around, counted by meat eaters that are ready to breed. */
  rivals: number;
  /** Bag, memory and work of a person; null in animals. */
  mind: Mind | null;
}

export interface Creature extends CreatureState {
  genome: Genome;
  // Body derived from the genome once at birth.
  size: number;
  mass: number;
  speed: number;
  vision: number;
  maturity: number;
  herbSkill: number;
  meatSkill: number;
  basal: number;
  alive: boolean;
}

function lerp(range: readonly number[], t: number): number {
  return range[0]! + (range[1]! - range[0]!) * t;
}

export function embody(state: CreatureState, genome: Genome): Creature {
  const c = CONFIG.creatures;
  const human = state.tribe > 0;
  const build = human ? CONFIG.people : c;
  const size = lerp(build.size, genome[Trait.Size]!);
  const mass = size * size;
  const diet = genome[Trait.Diet]!;
  return {
    ...state,
    genome,
    size,
    mass,
    speed: lerp(build.speed, genome[Trait.Speed]!) / (0.8 + 0.2 * size),
    vision: lerp(build.vision, genome[Trait.Vision]!),
    maturity: lerp(build.maturityYears, genome[Trait.Size]!) * CONFIG.time.ticksPerYear,
    // Every step towards meat is paid for with plants, and the other way round.
    herbSkill: human ? CONFIG.people.herbSkill : 1 - diet,
    meatSkill: human ? CONFIG.people.meatSkill : diet,
    // Metabolism grows as mass^0.75.
    basal: c.basalCost * Math.sqrt(mass) * Math.sqrt(Math.sqrt(mass)) *
      (1 + c.visionCost * genome[Trait.Vision]! + c.speedCost * genome[Trait.Speed]!),
    alive: true,
  };
}

export function lifespanFor(genome: Genome, roll: number, human: boolean): number {
  const c = CONFIG.creatures;
  return lerp(human ? CONFIG.people.lifespanYears : c.lifespanYears, genome[Trait.Size]!) * (1 + c.lifespanSpread * (roll * 2 - 1)) * CONFIG.time.ticksPerYear;
}

export function newState(id: number, x: number, y: number): CreatureState {
  return {
    id, species: 0, tribe: 0, parents: null, generation: 0, children: 0, kills: 0,
    x, y, hx: 1, hy: 0, energy: 0, health: 1, age: 0, lifespan: 0, pause: 0,
    action: Action.Explore, tx: 0, ty: 0, hasTarget: false, targetId: 0,
    memX: 0, memY: 0, memValue: 0, kin: 0, rivals: 0, mind: null,
  };
}

/** 0.45 at birth, 1 when grown up. */
export function growth(c: Creature): number {
  return c.age >= c.maturity ? 1 : 0.45 + 0.55 * (c.age / c.maturity);
}

export function maxEnergy(c: Creature): number {
  const g = growth(c);
  const { energyPerMass, gorging } = CONFIG.creatures;
  return energyPerMass * c.mass * g * g * (1 + gorging * c.meatSkill);
}
