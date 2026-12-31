import { CONFIG, type Material } from '../config.ts';
import { hash2 } from './rng.ts';

/** Materials in the order of CONFIG.materials. */
export const Mat = {
  Stone: 0, Flint: 1, Wood: 2, Bone: 3, Coal: 4, Ore: 5, Iron: 6, Meat: 7,
  RedBerry: 8, BlueBerry: 9, WhiteBerry: 10, BrownMushroom: 11, RedMushroom: 12, Root: 13,
  Log: 14, Tree: 15,
} as const;
const PROPERTIES: Material[] = Object.values(CONFIG.materials);
const propertiesOf = (t: number) => PROPERTIES[materialOf(t)]!;

/** What was made of the material. Edge: struck sharp. Hafted: an edge on a shaft. */
export const Form = { Raw: 0, Edge: 1, Hafted: 2, Cooked: 3 } as const;

/** A thing is one small number: material and form. */
export const thing = (material: number, form: number = Form.Raw) => material * 4 + form;
export const materialOf = (t: number) => t >> 2;
export const formOf = (t: number) => t & 3;
/** The one thing that is worked on where it stands. */
export const TREE = thing(Mat.Tree);
export const LOG = thing(Mat.Log);

export const Act = { Eat: 0, Hit: 1, Join: 2, Heat: 3 } as const;
export type ActId = (typeof Act)[keyof typeof Act];

/** Results that are not a new thing. A result of 0 or more is the thing that comes out. */
export const Result = { Nothing: -1, Fire: -2, Fuel: -3, Food: -4, Poison: -5, House: -6, Sign: -7, Road: -8 } as const;

/** Something one can try: act, one or two things, heat of the fire. `b` is -1 where there is only one thing. */
export interface Trial {
  act: ActId;
  a: number;
  b: number;
  heat: number;
}

/** One number per trial, the same for "stone on flint" and "flint on stone". */
export function trialKey(act: number, a: number, b: number, heat: number): number {
  return act + 4 * (Math.max(a, b) + 64 * (Math.min(a, b) + 1 + 64 * heat));
}

export function trialOf(key: number): Trial {
  const rest = Math.floor(key / 4);
  return { act: (key % 4) as ActId, a: rest % 64, b: (Math.floor(rest / 64) % 64) - 1, heat: Math.floor(rest / 4096) };
}

/** Strength of a thing in a fight, 0 for what is no weapon. */
export function weaponPower(t: number): number {
  const form = formOf(t);
  const { hardness } = propertiesOf(t);
  return form === Form.Edge ? hardness * 0.4 : form === Form.Hafted ? hardness : 0;
}

export function hardness(t: number): number {
  return propertiesOf(t).hardness;
}

export function burnHeat(t: number): number {
  return formOf(t) === Form.Raw ? (propertiesOf(t).burn ?? 0) : 0;
}

/** Burning time compared to a stick of wood. */
export function burnLength(t: number): number {
  const { burn = 0, bulk = 1 } = propertiesOf(t);
  return (burn / CONFIG.materials.wood.burn) * bulk;
}

/** A sharp stick is no weapon to speak of, but it digs. */
export function isDigger(t: number): boolean {
  return formOf(t) === Form.Edge && propertiesOf(t).shaft === true;
}

function isBeam(t: number): boolean {
  return formOf(t) === Form.Raw && propertiesOf(t).beam === true;
}

function isShaft(t: number): boolean {
  return formOf(t) === Form.Raw && propertiesOf(t).shaft === true;
}

/** The laws of matter in one world. Nobody inside the world can read them, only try. */
export class Things {
  private readonly poison = new Float64Array(PROPERTIES.length);
  private readonly known = new Map<number, number>();

  constructor(seed: number) {
    const doubtful = [Mat.RedBerry, Mat.BlueBerry, Mat.WhiteBerry, Mat.BrownMushroom, Mat.RedMushroom]
      .map((m) => ({ m, roll: hash2(m, 77, seed) }))
      .sort((a, b) => a.roll - b.roll);
    for (const { m } of doubtful.slice(0, CONFIG.finds.poisonous)) this.poison[m] = 0.7 + 0.3 * hash2(m, 78, seed);
  }

  foodOf(t: number): number {
    const form = formOf(t);
    if (form !== Form.Raw && form !== Form.Cooked) return 0;
    return (propertiesOf(t).food ?? 0) * (form === Form.Cooked ? CONFIG.finds.cookedFood : 1);
  }

  poisonOf(t: number): number {
    return this.poison[materialOf(t)]! * (formOf(t) === Form.Cooked ? CONFIG.finds.cookedPoison : 1);
  }

  /** What comes of it. Everything follows from the properties, there is no list of recipes. */
  /** The same by the key of the trial, remembered: people think of what they know all the time. */
  resultOf(key: number): number {
    let result = this.known.get(key);
    if (result === undefined) this.known.set(key, (result = this.result(trialOf(key))));
    return result;
  }

  result({ act, a, b, heat }: Trial): number {
    if (act === Act.Eat) return this.poisonOf(a) > 0.3 ? Result.Poison : this.foodOf(a) > 0 ? Result.Food : Result.Nothing;
    if (act === Act.Heat) return this.heated(a, heat);
    if (act === Act.Hit) return this.struck(a, b);
    return this.joined(a, b);
  }

  private heated(t: number, heat: number): number {
    if (formOf(t) !== Form.Raw) return Result.Nothing;
    const { burn, melt, food } = propertiesOf(t);
    if (burn) return Result.Fuel;
    if (melt && heat >= melt) return thing(Mat.Iron);
    return food ? thing(materialOf(t), Form.Cooked) : Result.Nothing;
  }

  private struck(a: number, b: number): number {
    // Driven into trodden ground, a hard stone with a flat side stays where it is.
    if (b < 0) return formOf(a) === Form.Raw && propertiesOf(a).smooth && hardness(a) >= 0.5 ? Result.Road : Result.Nothing;
    const [hard, soft] = hardness(a) >= hardness(b) ? [a, b] : [b, a];
    if (propertiesOf(hard).stands) return Result.Nothing;
    if (propertiesOf(soft).stands) return formOf(hard) === Form.Edge && hardness(hard) > hardness(soft) ? LOG : Result.Nothing;
    if (propertiesOf(soft).sparks && hardness(hard) >= 0.6) return Result.Fire;
    // A blow splits what is not much harder than the hammer. The harder of the two gives the better edge.
    for (const [target, hammer] of [[hard, soft], [soft, hard]] as const) {
      if (formOf(target) === Form.Raw && propertiesOf(target).flakes && hardness(hammer) >= hardness(target) * 0.6) {
        return thing(materialOf(target), Form.Edge);
      }
    }
    // A harder edge sharpens a stick.
    if (isShaft(soft) && formOf(hard) === Form.Edge && hardness(hard) > hardness(soft)) return thing(materialOf(soft), Form.Edge);
    return Result.Nothing;
  }

  private joined(a: number, b: number): number {
    if (isBeam(a) && isBeam(b)) return Result.House;
    const [pen, page] = propertiesOf(a).marks ? [a, b] : [b, a];
    if (propertiesOf(pen).marks) return propertiesOf(page).smooth && formOf(page) === Form.Raw ? Result.Sign : Result.Nothing;
    // Two dry sticks rubbed against each other take fire.
    if (isShaft(a) && isShaft(b)) return burnHeat(a) && burnHeat(b) ? Result.Fire : Result.Nothing;
    const [shaft, head] = isShaft(a) ? [a, b] : [b, a];
    if (!isShaft(shaft) || formOf(head) !== Form.Edge || hardness(head) <= hardness(shaft)) return Result.Nothing;
    return thing(materialOf(head), Form.Hafted);
  }
}

/** Things that are gone once `result` came of a trial. */
export function usedUp(trial: Trial, result: number): number[] {
  if (trial.act === Act.Join) return result >= 0 || result === Result.House ? [trial.a, trial.b] : result === Result.Fire ? [trial.a] : [];
  if (trial.act === Act.Hit && result === Result.Road) return [trial.a];
  if (trial.act === Act.Hit) return result >= 0 && result !== LOG ? [thing(materialOf(result))] : [];
  if (trial.act === Act.Heat) return result === Result.Nothing ? [] : [trial.a];
  return result === Result.Nothing ? [] : [trial.a];
}
