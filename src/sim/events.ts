import { CONFIG } from '../config.ts';
import { Pact, isSigned } from './diplomacy.ts';
import type { Entry } from './mind.ts';
import { Form, Mat, Result, formOf, materialOf, thing, trialOf } from './things.ts';
import type { World } from './world.ts';

/** What the island sees for the first time is great only once. */
const FIRSTS = ['fire', 'cooking', 'spear', 'coal', 'iron', 'house', 'writing', 'road', 'settled', 'trade', 'word', 'treaty', 'alliance', 'raid'] as const;

/** The sign a great event is marked with on the map. */
export type Sign = (typeof FIRSTS)[number] | 'forgotten' | 'extinct' | 'gone' | 'feud' | 'burnt' | 'peace';

/** The craft a piece of knowledge belongs to, if it is one that changes life. */
export function craftOf(world: World, key: number): Sign | undefined {
  const result = world.things.resultOf(key);
  if (result === Result.Fire) return 'fire';
  if (result === Result.House) return 'house';
  if (result === Result.Sign) return 'writing';
  if (result === Result.Road) return 'road';
  if (result === Result.Fuel) return materialOf(trialOf(key).a) === Mat.Coal ? 'coal' : undefined;
  if (result === thing(Mat.Iron)) return 'iron';
  if (result < 0) return undefined;
  return formOf(result) === Form.Hafted ? 'spear' : formOf(result) === Form.Cooked ? 'cooking' : undefined;
}

const H = CONFIG.history;

function isKnown(world: World, craft: Sign): boolean {
  for (const t of world.tribes.values()) {
    for (const key in t.lore) if (t.lore[key] && craftOf(world, Number(key)) === craft) return true;
  }
  return false;
}

function candidate(world: World, e: Entry): Sign | undefined {
  switch (e.kind) {
    case 'found':
      return e.wide ? craftOf(world, e.trial) : undefined;
    case 'lost': {
      const craft = e.wide ? craftOf(world, e.trial) : undefined;
      return craft && !isKnown(world, craft) ? 'forgotten' : undefined;
    }
    case 'pact':
      return !isSigned(e.pact!) ? 'word' : e.pact === Pact.Friendship ? 'treaty' : 'alliance';
    case 'settled':
    case 'trade':
    case 'gone':
    case 'raid':
    case 'extinct':
      return e.kind;
    case 'feud': {
      const isSmall = [e.tribe, e.other!].some((id) => world.tribes.get(id)!.count < H.greatTribe);
      return isSmall && world.chronicle.some((o) => o.sign === 'feud') ? undefined : 'feud';
    }
    case 'peace':
      return e.dead! >= H.greatLoss ? 'peace' : undefined;
    default:
      return undefined;
  }
}

/** The sign of an event that is about to enter the chronicle, if it is a great one. */
export function signOf(world: World, e: Entry): Sign | undefined {
  const sign = candidate(world, e);
  const first = (FIRSTS as readonly string[]).includes(sign!);
  return first && world.chronicle.some((o) => o.sign === sign) ? undefined : sign;
}

/** Worlds saved before events had signs: finds the first of everything. What was forgotten by all cannot be told any more. */
export function signOld(world: World): void {
  if (world.chronicle.some((e) => e.sign)) return;
  for (const e of world.chronicle) {
    const sign = e.kind === 'lost' ? undefined : signOf(world, e);
    if (sign) e.sign = sign;
  }
}
