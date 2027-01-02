import { CONFIG } from '../config.ts';
import { Pact, isSigned, type Relation } from '../sim/diplomacy.ts';
import type { Sign } from '../sim/events.ts';
import type { Entry, Job } from '../sim/mind.ts';
import { Act, Form, LOG, Mat, Result, TREE, formOf, materialOf, thing, trialOf } from '../sim/things.ts';
import type { Settlement } from '../sim/settlements.ts';
import { goodsOf } from '../sim/trade.ts';
import type { World } from '../sim/world.ts';
import { plural } from './dom.ts';

const RAW: Record<number, string> = {
  [Mat.Stone]: 'камень', [Mat.Flint]: 'кремень', [Mat.Wood]: 'палка', [Mat.Bone]: 'кость', [Mat.Coal]: 'уголь',
  [Mat.Ore]: 'руда', [Mat.Iron]: 'железо', [Mat.Meat]: 'мясо', [Mat.RedBerry]: 'красные ягоды', [Mat.BlueBerry]: 'синие ягоды',
  [Mat.WhiteBerry]: 'белые ягоды', [Mat.BrownMushroom]: 'бурые грибы', [Mat.RedMushroom]: 'красные грибы', [Mat.Root]: 'коренья',
  [Mat.Log]: 'бревно', [Mat.Tree]: 'дерево',
};
const EDGE: Record<number, string> = {
  [Mat.Stone]: 'каменный нож', [Mat.Flint]: 'кремнёвый нож', [Mat.Wood]: 'заострённая палка', [Mat.Bone]: 'костяной нож', [Mat.Iron]: 'железный нож',
};
const HAFTED: Record<number, string> = {
  [Mat.Stone]: 'копьё с каменным наконечником', [Mat.Flint]: 'копьё с кремнёвым наконечником',
  [Mat.Bone]: 'копьё с костяным наконечником', [Mat.Iron]: 'копьё с железным наконечником',
};

export function thingName(t: number): string {
  const m = materialOf(t);
  const form = formOf(t);
  if (form === Form.Edge) return EDGE[m]!;
  if (form === Form.Hafted) return HAFTED[m]!;
  if (form === Form.Cooked) return m === Mat.Meat ? 'жареное мясо' : `печёные ${RAW[m]!}`;
  return RAW[m]!;
}

/** As the object of a verb: gives what, takes what. */
export function objectName(t: number): string {
  return thingName(t).replace('заострённая', 'заострённую').replace(/^(.*палк|руд)а$/, '$1у');
}

export function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Names of tribes are plurals in -ы or -и: от Орюров. */
export function from(name: string): string {
  return `от ${name.slice(0, -1)}ов`;
}

/** На Орюров. */
export function against(name: string): string {
  return `на ${name.slice(0, -1)}ов`;
}

/** С Орюрами. */
export function withThem(name: string): string {
  return `с ${name.slice(0, -1)}ами`;
}

export function placeWord({ houses }: Settlement): string {
  return houses < 1 ? 'развалины' : houses < 3 ? 'хутор' : houses < 10 ? 'деревня' : houses < 25 ? 'село' : 'город';
}

/** What people of tribe `id` swap with the others, empty if they never have. */
export function tradeText({ a, swaps, flow }: Relation, id: number): string {
  if (!swaps) return '';
  const own = a === id ? 1 : -1;
  const list = (goods: number[]) => goods.slice(0, 2).map(objectName).join(', ');
  const out = list(goodsOf(flow, own as 1 | -1));
  const back = list(goodsOf(flow, -own as 1 | -1));
  return `Обменов: ${swaps}${out ? `. Отдают: ${out}` : ''}${back ? `. Получают: ${back}` : ''}`;
}

const DEALS: Record<number, string> = {
  [Pact.Passage]: 'уговор о проходе', [Pact.Help]: 'уговор о помощи', [Pact.Friendship]: 'договор о дружбе', [Pact.Alliance]: 'союз',
};
const STRUCK: Record<number, string> = {
  [Pact.Passage]: 'договорились пускать друг друга на свою землю', [Pact.Help]: 'дали слово помогать друг другу',
  [Pact.Friendship]: 'подписали договор о дружбе', [Pact.Alliance]: 'подписали союз',
};
/** Trust below which neighbours bear a grudge. */
const GRUDGE = -15;

/** How things stand between two tribes, empty if they merely know each other. */
export function relationText({ pact, trust, until, feud, dead }: Relation): string {
  const year = (tick: number) => Math.floor(tick / CONFIG.time.ticksPerYear);
  if (feud) return `враждуют с ${year(feud)} года${lossText(dead[0] + dead[1])}`;
  if (!pact) return trust < GRUDGE ? 'в обиде друг на друга' : '';
  return isSigned(pact) ? `${DEALS[pact]!} до ${year(until)} года` : `${DEALS[pact]!}, на словах`;
}

/** What an enmity or a raid has cost, to go after what it is about. */
export function lossText(dead: number, burnt = 0): string {
  const killed = dead ? `${plural(dead, 'погиб', 'погибли', 'погибло')} ${dead} ${plural(dead, 'человек', 'человека', 'человек')}` : '';
  const razed = burnt ? `${plural(burnt, 'разорён', 'разорены', 'разорено')} ${burnt} ${plural(burnt, 'дом', 'дома', 'домов')}` : '';
  return [killed, razed].filter(Boolean).map((s) => `, ${s}`).join('');
}

/** What became of an agreement. */
export function dealText(kind: Entry['kind'], pact: number, one: string, other: string): string {
  if (kind === 'pact') return `${one} и ${other} ${STRUCK[pact]!}`;
  if (kind === 'broken') return `${one} и ${other} охладели друг к другу, ${DEALS[pact]!} расторгнут`;
  return isSigned(pact as Relation['pact']) ? `${one} и ${other}: вышел срок, ${DEALS[pact]!} не продлён` : `${one} и ${other}: ${DEALS[pact]!} забыт, никого из давших слово нет в живых`;
}

/** Headlines of great events. */
export const GREAT: Record<Sign, string> = {
  fire: 'Первый огонь', cooking: 'Первая еда на огне', spear: 'Первое копьё', coal: 'Первый жаркий огонь', iron: 'Первое железо',
  house: 'Первый дом', writing: 'Первые знаки', road: 'Первая мощёная дорога', settled: 'Первое поселение', trade: 'Первый обмен',
  word: 'Первый уговор', treaty: 'Первый договор', alliance: 'Первый союз', forgotten: 'Забытое ремесло', extinct: 'Гибель вида',
  gone: 'Конец племени', feud: 'Вражда', raid: 'Первый набег', burnt: 'Разорённые дома', peace: 'Мир',
};

/** What is known, in one line. */
export function factText(world: World, key: number): string {
  const trial = trialOf(key);
  const { act, a, b, heat } = trial;
  const result = world.things.result(trial);
  const one = materialOf(a) === Mat.Meat;
  if (result === Result.Food) return capital(`${thingName(a)} ${one ? 'съедобно' : 'съедобны'}`);
  if (result === Result.Poison) return capital(`${thingName(a)} ${one ? 'ядовито' : 'ядовиты'}`);
  if (result === Result.Fuel) return capital(`${thingName(a)} ${materialOf(a) === Mat.Coal ? 'горит, и огонь от него жарче' : 'горит в костре'}`);
  const makes = result === Result.Fire ? 'огонь' : result === Result.House ? 'дом' : thingName(result);
  if (result === Result.Sign) return `Чертить углём: ${thingName(b)} → знаки`;
  if (result === Result.Road) return `Вбить в утоптанную землю: ${thingName(a)} → мощёная дорога`;
  if (a === TREE) return `Рубить дерево: ${thingName(b)} → ${makes}`;
  if (act === Act.Heat) return `Нагреть${heat > CONFIG.materials.wood.burn ? ' в жарком огне' : ''}: ${thingName(a)} → ${makes}`;
  return `${act === Act.Hit ? 'Ударить' : result === Result.Fire ? 'Тереть' : 'Соединить'}: ${thingName(a)} и ${thingName(b)} → ${makes}`;
}

/** What a person is doing right now. */
export function jobText({ take, act, a, b, trial, trip }: Job): string {
  if (trip?.raid) return trip.raid.start ? 'собирается в набег' : 'идёт в набег';
  if (trip?.deal) return `идёт меняться: отдаст ${objectName(trip.deal.give)}, хочет ${objectName(trip.deal.get)}`;
  if (trip) return trip.back ? 'идёт в гости к соседям' : 'возвращается домой';
  if (take) return `идёт за находкой: ${thingName(a)}`;
  if (a === TREE) return `рубит дерево: ${thingName(b)}`;
  if (!trial && act === Act.Join && a === LOG && b === LOG) return 'строит дом';
  if (act === Act.Hit && b < 0) return trial ? `пробует вбить в землю: ${thingName(a)}` : 'мостит дорогу';
  const what = b < 0 ? thingName(a) : `${thingName(a)} и ${thingName(b)}`;
  if (trial) return `${['пробует на вкус', 'пробует ударить', 'пробует соединить', 'пробует нагреть'][act]}: ${what}`;
  return `${['ест', 'мастерит', 'мастерит', 'у костра'][act]}: ${what}`;
}

/** The discoveries that change the life of a tribe, from simple to difficult. */
export const MILESTONES: { name: string; reached: (key: number, result: number) => boolean }[] = [
  { name: 'Съедобные растения', reached: (key, r) => r === Result.Food && materialOf(trialOf(key).a) !== Mat.Meat },
  { name: 'Яды', reached: (_, r) => r === Result.Poison },
  { name: 'Острый нож', reached: (_, r) => r >= 0 && formOf(r) === Form.Edge && materialOf(r) !== Mat.Wood },
  { name: 'Копьё', reached: (_, r) => r >= 0 && formOf(r) === Form.Hafted },
  { name: 'Добыча огня', reached: (_, r) => r === Result.Fire },
  { name: 'Готовка на огне', reached: (_, r) => r >= 0 && formOf(r) === Form.Cooked },
  { name: 'Жаркий угольный огонь', reached: (key, r) => r === Result.Fuel && materialOf(trialOf(key).a) === Mat.Coal },
  { name: 'Железо из руды', reached: (_, r) => r === thing(Mat.Iron) },
  { name: 'Рубка деревьев', reached: (_, r) => r === LOG },
  { name: 'Дома из брёвен', reached: (_, r) => r === Result.House },
  { name: 'Знаки углём', reached: (_, r) => r === Result.Sign },
  { name: 'Мощёные дороги', reached: (_, r) => r === Result.Road },
];
