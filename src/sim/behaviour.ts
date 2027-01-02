import { CONFIG } from '../config.ts';
import { ACTION_COUNT, Action, SENSE_COUNT, Sense, runBrain, type ActionId } from './brain.ts';
import { growth, maxEnergy, type Creature } from './creature.ts';
import { TRAIT_COUNT, Trait, geneticDistance } from './genome.ts';
import { Biome } from './terrain.ts';
import { teach } from './mind.ts';
import { Pact, trespass } from './diplomacy.ts';
import { Stance, march, noteRaid, raidOf, retreat, slay, stanceTo } from './feud.ts';
import { roomAround } from './houses.ts';
import { Mat, materialOf } from './things.ts';
import { cutPiece, diggingOf, doWork, findWork, forage, giveUp, isGone, isSpare, shelterInSight, weaponOf, wearWeapon } from './work.ts';
import type { Carcass, World } from './world.ts';

const C = CONFIG.creatures;
const P = CONFIG.people;
const W = CONFIG.paths;
const senses = new Float64Array(SENSE_COUNT);
const scores = new Float64Array(ACTION_COUNT);
/** Used over and over: whoever stands within reach. */
const around: Creature[] = [];

function fitToMate(c: Creature): boolean {
  return c.age >= c.maturity && c.pause <= 0 && c.energy >= C.matingEnergy * maxEnergy(c);
}

export function canMate(c: Creature): boolean {
  return fitToMate(c) && c.rivals <= (c.tribe ? P.crowd : C.rivals);
}

/** People of any tribes may have children together unless they are enemies, animals only when closely related. */
function compatible(world: World, a: Creature, b: Creature): boolean {
  if (a.tribe || b.tribe) return a.tribe > 0 && b.tribe > 0 && (a.tribe === b.tribe || !world.relations.of(a.tribe, b.tribe)?.feud);
  return geneticDistance(a.genome, b.genome) < CONFIG.genetics.matingDistance;
}

/** People crowd people, meat eaters crowd meat eaters. Below 0 where there are more roofs than people. */
function countRivals(world: World, c: Creature): number {
  const reach = c.tribe ? P.territory : C.territory;
  let rivals = 0;
  const count = world.grid.within(c.x, c.y, reach, around);
  for (let i = 0; i < count; i++) {
    const o = around[i]!;
    if (o === c || !o.alive) continue;
    if (c.tribe ? o.tribe : !o.tribe && o.genome[Trait.Diet]! > C.dangerousDiet) rivals++;
  }
  return c.tribe ? rivals - roomAround(world, c, reach) : rivals;
}

/** Looks around, lets the brain choose an action and aims at its target. */
export function think(world: World, c: Creature): void {
  const { rng, plants, terrain, grid } = world;
  const n = terrain.size;
  const max = maxEnergy(c);
  const energy = c.energy / max;
  const body = c.size * growth(c);

  let threat: Creature | null = null;
  let threatD = Infinity;
  let prey: Creature | null = null;
  let preyD = Infinity;
  /** How far the prey seems; what seems out of sight is left alone. */
  let preyLooks = c.vision;
  let mate: Creature | null = null;
  let mateD = Infinity;
  let friend: Creature | null = null;
  let friendD: number = P.talkRange;
  let kin = 0;
  /** Neighbours of other tribes who have promised to stand by. */
  let helpers = 0;
  let kinX = 0;
  let kinY = 0;
  /** Costly looks around are taken in turns: true once in so many ticks. */
  const turn = (ticks: number) => (world.tick + c.id) % ticks < C.thinkEveryTicks;
  if ((c.tribe || c.genome[Trait.Diet]! > C.dangerousDiet) && (!c.rivals || turn(C.countTicks)) && fitToMate(c)) c.rivals = countRivals(world, c);
  const ready = canMate(c);

  const { x: myX, y: myY, vision, species } = c;
  /** Nobody goes hunting with meat in the bag: it is eaten first. */
  const stocked = c.mind !== null && c.mind.bag.some((t) => materialOf(t) === Mat.Meat);
  const sight2 = vision * vision;
  /** Who stands among trees is not seen from farther than this. */
  const hidden = vision * C.forestCover;
  /** The tribe asked about last, whether it has promised to stand by and whether it is an enemy: neighbours come in groups. */
  let asked = 0;
  let helps = false;
  let hostile = false;
  let foe: Creature | null = null;
  let foeD = Infinity;

  const count = grid.within(myX, myY, vision, around);
  for (let k = 0; k < count; k++) {
    const o = around[k]!;
    if (o === c || !o.alive) continue;
    const dx = o.x - myX;
    const dy = o.y - myY;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > hidden && plants.trees[Math.floor(o.y) * n + Math.floor(o.x)]! > 0.4) continue;
    if (o.species === species) {
      if (o.tribe && d < friendD) {
        friend = o;
        friendD = d;
      }
      // Neighbours from another tribe are neither kin nor prey.
      if (o.tribe === c.tribe) {
        kin++;
        kinX += o.x;
        kinY += o.y;
      } else if (c.tribe) {
        if (o.tribe !== asked) {
          asked = o.tribe;
          const r = world.relations.of(c.tribe, asked);
          helps = (r?.pact ?? Pact.None) >= Pact.Help;
          hostile = !!r?.feud;
        }
        if (helps) helpers++;
        // Children are left out of it.
        else if (hostile && d < foeD && o.age >= o.maturity) {
          foe = o;
          foeD = d;
        }
      }
    } else {
      const other = o.size * growth(o);
      if (o.genome[Trait.Diet]! > C.dangerousDiet && body < other * C.preySizeLimit && d < threatD) {
        threat = o;
        threatD = d;
      }
      const looks = o.tribe ? d * (1 + P.deterrence * o.kin + (o.mind!.warm ? P.fireFear : 0)) : d;
      if (!stocked && other < body * C.preySizeLimit && looks < preyLooks && clearPath(world, c, o.x, o.y)) {
        prey = o;
        preyD = d;
        preyLooks = looks;
      }
    }
    if (ready && d < mateD && canMate(o) && compatible(world, c, o)) {
      mate = o;
      mateD = d;
    }
  }
  c.kin = kin + helpers;
  if (raidOf(c)) march(world, c, around, count);
  if (foe && c.age >= c.maturity) {
    const stance = stanceTo(world, c, foe, foeD, around, count);
    if (stance === Stance.Fight) {
      noteRaid(world, c);
      c.action = Action.Hunt;
      c.targetId = (foe as Creature).id;
      return;
    }
    if (stance === Stance.Avoid) {
      if (raidOf(c)) retreat(world, c);
      if (foeD < threatD) {
        threat = foe;
        threatD = foeD;
      }
    }
  }
  const callRange = C.callRange * (1 + C.howl * c.meatSkill);
  if (ready && !mate) {
    const heard = grid.within(myX, myY, callRange, around);
    for (let k = 0; k < heard; k++) {
      const o = around[k]!;
      const dx = o.x - myX;
      const dy = o.y - myY;
      const d = Math.sqrt(dx * dx + dy * dy);
      // Distance first: it is the cheapest question and turns most of them down.
      if (d >= callRange || d >= mateD || o === c || !o.alive || !canMate(o) || !compatible(world, c, o)) continue;
      mate = o;
      mateD = d;
    }
  }

  // Carrion counts as prey that does not run.
  let carcassId = 0;
  let carcassD = Infinity;
  if (c.meatSkill > 0.05) {
    world.carcassGrid.near(myX, myY, vision, (k) => {
      const dx = k.x - myX;
      const dy = k.y - myY;
      const d2 = dx * dx + dy * dy;
      if (d2 >= sight2 || k.meat <= 0 || (k.human && c.tribe)) return;
      const d = Math.sqrt(d2);
      if (d < carcassD && clearPath(world, c, k.x, k.y)) {
        carcassId = k.id;
        carcassD = d;
      }
    });
  }

  // Plants: the tiles underfoot plus random glances within sight.
  const cx = Math.floor(c.x);
  const cy = Math.floor(c.y);
  const here = plants.herbs[cy * n + cx]!;
  // Food underfoot is worth more than the same food a walk away.
  let bestValue = here * C.targetLoyalty;
  let foodSeen = here;
  let foodX = c.x;
  let foodY = c.y;
  let fireX = 0;
  let fireY = 0;
  let fireD = Infinity;
  if (c.action === Action.Graze && c.hasTarget) {
    // Stick to the tile already chosen unless something clearly better turns up on the way.
    const v = plants.herbs[Math.floor(c.ty) * n + Math.floor(c.tx)]!;
    const value = (v / (1 + distance(c, c.tx, c.ty) * 0.25)) * C.targetLoyalty;
    if (value > bestValue) {
      bestValue = value;
      foodSeen = v;
      foodX = c.tx;
      foodY = c.ty;
    }
  }
  const glances = 14;
  for (let k = 0; k < glances; k++) {
    const reach = k < 6 ? 1.6 : c.vision;
    const x = Math.floor(c.x + rng.range(-reach, reach));
    const y = Math.floor(c.y + rng.range(-reach, reach));
    if (x < 0 || y < 0 || x >= n || y >= n) continue;
    const i = y * n + x;
    if (terrain.biome[i] === Biome.Water) continue;
    const dx = x + 0.5 - c.x;
    const dy = y + 0.5 - c.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (plants.burning[i]) {
      if (d < fireD) {
        fireD = d;
        fireX = x + 0.5;
        fireY = y + 0.5;
      }
      continue;
    }
    const value = plants.herbs[i]! / (1 + d * 0.25);
    if (value > bestValue && clearPath(world, c, x + 0.5, y + 0.5)) {
      bestValue = value;
      foodSeen = plants.herbs[i]!;
      foodX = x + 0.5;
      foodY = y + 0.5;
    }
  }
  c.memValue *= 0.998;
  if (foodSeen > c.memValue) {
    c.memValue = foodSeen;
    c.memX = foodX;
    c.memY = foodY;
  }

  const closeness = (d: number) => (d < c.vision ? 1 - d / c.vision : 0);
  const preyNear = Math.max(closeness(preyD) * 0.8, closeness(carcassD));
  const dangerD = Math.min(threatD, fireD);
  // Food stops being tempting to the well fed.
  const appetite = Math.max(0, 1 - energy * energy);
  senses[Sense.Energy] = Math.min(1, energy) * 2 - 1;
  senses[Sense.FoodHere] = here * c.herbSkill * appetite;
  senses[Sense.FoodSeen] = foodSeen * c.herbSkill * appetite;
  senses[Sense.Prey] = preyNear * c.meatSkill * appetite;
  senses[Sense.Threat] = closeness(dangerD);
  senses[Sense.Kin] = Math.min(1, (kin + helpers) / 8) * 2 - 1;
  senses[Sense.Mate] = mateD < callRange ? 1 - mateD / callRange : 0;
  senses[Sense.Ready] = ready ? 1 : 0;
  senses[Sense.Night] = world.climate.night ? 1 : 0;
  senses[Sense.Injury] = 1 - c.health;
  senses[Sense.Memory] = c.memValue;
  senses[Sense.Bias] = 1;
  runBrain(c.genome, TRAIT_COUNT, senses, scores);
  // Temperament genes tilt the choice, the brain has the final say.
  const taste = (c.genome[Trait.Diet]! - 0.5) * C.dietPull;
  scores[Action.Graze]! -= taste;
  scores[Action.Hunt]! += taste;
  scores[Action.Explore]! += c.genome[Trait.Curiosity]! - 0.5;
  scores[Action.Herd]! += c.genome[Trait.Social]! - 0.5;
  if (c.mind) {
    if (!c.mind.job && turn(P.planTicks)) findWork(world, c);
    if (friend) teach(world, c, friend);
  }

  let action: ActionId = Action.Graze;
  for (let a = 1; a < ACTION_COUNT; a++) if (scores[a]! > scores[action]!) action = a as ActionId;

  // The brain says what is urgent, planned work fills the spare time.
  if (c.mind?.job && !c.mind.job.food && isSpare(c, action)) action = Action.Explore;

  const keepWalking = c.action === action && c.hasTarget;
  c.action = action;
  c.targetId = 0;

  switch (action) {
    case Action.Graze:
      if (c.mind && (c.mind.job?.food || turn(P.forageTicks)) && forage(world, c)) break;
      if (foodSeen > C.herbWorthwhile) aim(c, foodX, foodY);
      else if (c.memValue > C.herbWorthwhile * 1.5 && distance(c, c.memX, c.memY) > 1.5) aim(c, c.memX, c.memY);
      else {
        c.memValue = 0;
        if (!keepWalking) wander(world, c, 12);
      }
      break;
    case Action.Hunt:
      if (carcassId && carcassD <= preyD * 1.5) c.targetId = -carcassId;
      else if (prey) c.targetId = (prey as Creature).id;
      else if (!keepWalking) wander(world, c, 16);
      break;
    case Action.Flee: {
      if (dangerD === Infinity) {
        c.hasTarget = false;
        break;
      }
      const fx = fireD < threatD ? fireX : (threat as unknown as Creature).x;
      const fy = fireD < threatD ? fireY : (threat as unknown as Creature).y;
      const d = Math.max(0.01, dangerD);
      aim(c, c.x + ((c.x - fx) / d) * 6, c.y + ((c.y - fy) / d) * 6);
      break;
    }
    case Action.Mate:
      if (mate) c.targetId = (mate as Creature).id;
      else if (!keepWalking) wander(world, c, 8);
      break;
    case Action.Rest: {
      c.hasTarget = false;
      const shelter = c.mind && !c.mind.warm ? shelterInSight(world, c) : null;
      if (shelter) aim(c, shelter.x, shelter.y);
      break;
    }
    case Action.Explore:
      if (c.mind?.job && !c.mind.job.food) break;
      if (!keepWalking) wander(world, c, 14);
      break;
    case Action.Herd:
      if (kin > 0) {
        const hx = kinX / kin;
        const hy = kinY / kin;
        if (distance(c, hx, hy) > 1.5) aim(c, hx, hy);
        else c.hasTarget = false;
      } else if (!keepWalking && !goHome(world, c)) wander(world, c, 8);
      break;
  }
}

function distance(c: Creature, x: number, y: number): number {
  const dx = x - c.x;
  const dy = y - c.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Rough check that no bay lies between a creature and what it wants. */
function clearPath(world: World, c: Creature, x: number, y: number): boolean {
  const dx = x - c.x;
  const dy = y - c.y;
  const { terrain } = world;
  return terrain.isLand(c.x + dx * 0.33, c.y + dy * 0.33) && terrain.isLand(c.x + dx * 0.67, c.y + dy * 0.67);
}

function aim(c: Creature, x: number, y: number): void {
  c.tx = x;
  c.ty = y;
  c.hasTarget = true;
}

/** Who misses their own people goes where they usually are, unless it is crowded there. */
function goHome(world: World, c: Creature): boolean {
  const home = world.tribes.get(c.tribe)?.home;
  if (!home || c.rivals > P.crowd || distance(c, home.x, home.y) < 4 || !clearPath(world, c, home.x, home.y)) return false;
  aim(c, home.x, home.y);
  return true;
}

/** Picks a far point on land; the blank parts of their map attract curious people, the land of others does not. */
function wander(world: World, c: Creature, reach: number): void {
  const { rng, terrain, land } = world;
  const known = world.tribes.get(c.tribe)?.map.known;
  let best = -Infinity;
  for (let k = 0; k < 4; k++) {
    const x = c.x + rng.range(-reach, reach) + c.hx * reach * 0.5;
    const y = c.y + rng.range(-reach, reach) + c.hy * reach * 0.5;
    if (!terrain.isLand(x, y)) continue;
    let score = rng.next();
    if (known) {
      if (!known[Math.floor(y) * terrain.size + Math.floor(x)]) score += c.genome[Trait.Curiosity]! * 2;
      const owner = land.ownerAt(x, y);
      if (owner && owner !== c.tribe) {
        const r = world.relations.of(owner, c.tribe);
        if (!r?.pact) score -= r?.feud ? P.respect * 3 : P.respect;
      }
      score += W.pull * world.paths.ease(Math.floor(y) * terrain.size + Math.floor(x));
    }
    if (score > best) {
      best = score;
      aim(c, x, y);
    }
  }
  if (best === -Infinity) aim(c, c.x - c.hx * 4, c.y - c.hy * 4);
}

/** Carries out the chosen action for one tick. */
export function act(world: World, c: Creature): void {
  const { plants, terrain } = world;
  const n = terrain.size;
  const body = c.size * growth(c);

  if (c.mind?.job && c.action === (c.mind.job.food ? Action.Graze : Action.Explore)) {
    const { x, y, trip } = c.mind.job;
    if (trip?.raid?.halt && world.tick < c.mind.job.until) {
      c.hasTarget = false;
      return;
    }
    if (distance(c, x, y) < 0.8) {
      c.hasTarget = false;
      doWork(world, c);
      return;
    }
    aim(c, x, y);
    if (isGone(world, c, c.mind.job) || !walk(world, c, x, y, 1) || world.tick > c.mind.job.until) {
      c.hasTarget = false;
      giveUp(world, c);
    }
    return;
  }

  switch (c.action) {
    case Action.Graze: {
      const i = Math.floor(c.y) * n + Math.floor(c.x);
      const arrived = !c.hasTarget || distance(c, c.tx, c.ty) < 0.45;
      if (!arrived) {
        walk(world, c, c.tx, c.ty, 1);
        break;
      }
      const room = Math.max(0, maxEnergy(c) - c.energy);
      const skill = Math.max(0.01, c.herbSkill);
      const grass = Math.max(0, plants.herbs[i]! - C.herbRoots);
      const pace = grass / (grass + C.herbHalfSpeed);
      const digging = diggingOf(c);
      const share = c.tribe ? P.picking / digging : 1;
      const bite = Math.min(grass, C.biteHerb * body * Math.sqrt(body) * pace * share * digging, (room * share) / (C.herbEnergy * skill));
      if (bite > 0) {
        plants.herbs[i] = Math.max(0, plants.herbs[i]! - bite);
        c.energy += (bite * C.herbEnergy * c.herbSkill) / share;
      } else {
        c.hasTarget = false;
      }
      break;
    }
    case Action.Hunt:
      if (c.targetId < 0) scavenge(world, c, body);
      else if (c.targetId > 0) attack(world, c, body);
      else if (c.hasTarget) walkOrStop(world, c);
      break;
    case Action.Mate: {
      const partner = c.targetId ? world.byId.get(c.targetId) : undefined;
      if (!partner?.alive) {
        if (c.hasTarget) walkOrStop(world, c);
        break;
      }
      if (distance(c, partner.x, partner.y) > 0.9) walk(world, c, partner.x, partner.y, 1);
      else if (canMate(c) && canMate(partner)) world.giveBirth(c, partner);
      break;
    }
    case Action.Flee:
      if (c.hasTarget) walk(world, c, c.tx, c.ty, C.sprint);
      break;
    default:
      if (c.hasTarget) walkOrStop(world, c);
  }
}

function walkOrStop(world: World, c: Creature): void {
  if (distance(c, c.tx, c.ty) < 0.4) c.hasTarget = false;
  else walk(world, c, c.tx, c.ty, 1);
}

function scavenge(world: World, c: Creature, body: number): void {
  let carcass: Carcass | null = null;
  world.carcassGrid.near(c.x, c.y, c.vision, (k) => {
    if (k.id === -c.targetId) carcass = k;
  });
  if (!carcass) return;
  feedOn(world, c, body, carcass);
}

function feedOn(world: World, c: Creature, body: number, carcass: Carcass): void {
  if (distance(c, carcass.x, carcass.y) > 0.6) {
    walk(world, c, carcass.x, carcass.y, 1);
    return;
  }
  const room = Math.max(0, maxEnergy(c) - c.energy);
  const bite = Math.min(carcass.meat, C.biteMeat * body * Math.sqrt(body), room / Math.max(0.01, c.meatSkill));
  carcass.meat -= bite;
  c.energy += bite * c.meatSkill;
  if (c.mind) cutPiece(world, c, carcass);
}

function attack(world: World, c: Creature, body: number): void {
  const prey = world.byId.get(c.targetId);
  if (!prey?.alive) return;
  const preyBody = prey.size * growth(prey);
  const foe = c.tribe > 0 && prey.tribe > 0;
  if (distance(c, prey.x, prey.y) > 0.35 + 0.3 * (body + preyBody)) {
    walk(world, c, prey.x, prey.y, foe ? CONFIG.feud.pursuit : C.chase);
    return;
  }
  const force = C.attack * body * (0.3 + 0.7 * c.genome[Trait.Diet]!);
  const weapon = weaponOf(c);
  const help = 1 + (prey.tribe ? P.defence : C.herdProtection) * prey.kin + P.weaponGuard * weaponOf(prey);
  prey.health -= (force * (1 + P.weaponBlow * weapon)) / (preyBody * preyBody) / help;
  // Prey struggles. An enemy strikes back on their own account.
  if (!foe) c.health -= (C.attack * 0.25 * preyBody) / (body * body) / (1 + P.weaponGuard * weapon);
  if (prey.health <= 0) {
    world.kill(prey, foe ? 'feud' : 'hunted');
    if (foe) slay(world, c, prey);
    else c.kills++;
    if (c.tribe && !foe) trespass(world, c, prey.x, prey.y, Pact.Friendship);
    if (weapon) wearWeapon(world, c);
    c.targetId = 0;
  }
}

/** Cosine and sine of the turns people consider when they look for a trail that leads their way. */
const TURNS = [[0.92, 0.392], [0.92, -0.392], [0.72, 0.694], [0.72, -0.694]] as const;

/** Turns a heading towards a trail, if one goes roughly the same way. */
function followTrail(world: World, c: Creature, dx: number, dy: number): [number, number] {
  const { paths, terrain } = world;
  const n = terrain.size;
  const ahead = W.lookAhead;
  const easeAt = (hx: number, hy: number) => {
    const x = c.x + hx * ahead;
    const y = c.y + hy * ahead;
    return x < 0 || y < 0 || x >= n || y >= n ? 0 : paths.ease(Math.floor(y) * n + Math.floor(x));
  };
  let best = 1 + W.pull * easeAt(dx, dy);
  let hx = dx;
  let hy = dy;
  for (const [cos, sin] of TURNS) {
    const tx = dx * cos - dy * sin;
    const ty = dx * sin + dy * cos;
    const score = cos + W.pull * easeAt(tx, ty);
    if (score <= best) continue;
    best = score;
    hx = tx;
    hy = ty;
  }
  return [hx, hy];
}

/** False when something blocks the way. */
function walk(world: World, c: Creature, tx: number, ty: number, pace: number): boolean {
  const { terrain } = world;
  const dx = tx - c.x;
  const dy = ty - c.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) return true;
  const g = growth(c);
  let speed = c.speed * pace * (0.6 + 0.4 * g);
  const from = Math.floor(c.y) * terrain.size + Math.floor(c.x);
  if (terrain.biome[from] === Biome.Mountain) speed *= C.mountainSlowdown;
  c.hx = dx / d;
  c.hy = dy / d;
  if (c.tribe && pace === 1) {
    speed *= 1 + W.faster * world.paths.ease(from);
    if (d > W.straight) [c.hx, c.hy] = followTrail(world, c, c.hx, c.hy);
  }
  const step = Math.min(speed, d);
  const x = c.x + c.hx * step;
  const y = c.y + c.hy * step;
  if (terrain.isLand(x, y)) {
    c.x = x;
    c.y = y;
  } else if (terrain.isLand(x, c.y) && Math.abs(c.hx) > 0.1) {
    c.x = x;
  } else if (terrain.isLand(c.x, y) && Math.abs(c.hy) > 0.1) {
    c.y = y;
  } else {
    c.hasTarget = false;
    c.hx = -c.hx;
    c.hy = -c.hy;
    return false;
  }
  if (c.tribe) {
    const to = Math.floor(c.y) * terrain.size + Math.floor(c.x);
    // Picking berries here and there leaves no trail, going somewhere does.
    if (to !== from && d > W.straight) world.paths.tread(to);
  }
  // Running costs more than walking the same distance.
  c.energy -= C.moveCost * c.mass * g * g * step * pace * (0.5 + c.speed * 12);
  return true;
}
