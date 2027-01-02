import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import type { Entry } from '../sim/mind.ts';
import { personName, type Tribe } from '../sim/tribes.ts';
import type { World } from '../sim/world.ts';
import { button, el, setText } from './dom.ts';
import { signIcon } from './icons.ts';
import { GREAT, against, dealText, factText, from, lossText, objectName, withThem } from './words.ts';

const SHOWN = 60;
const HOW: Partial<Record<Entry['kind'], string>> = { found: 'Открытие', heard: 'Узнали от соседей', lost: 'Утрачено' };

export interface ChronicleActions {
  person(id: number): void;
  /** Show where it happened. */
  event(e: Entry): void;
}

/** Entries of the chronicle about one subject, the latest first. */
export class ChronicleList {
  readonly root: HTMLElement;
  private readonly title = el('h3');
  private readonly empty = el('p', { className: 'muted' }, 'Пока пусто. Люди начинают с нуля и узнают мир на пробах.');
  private readonly entries = el('ol', { className: 'entries' });
  private readonly actions: ChronicleActions;
  private readonly lines = new WeakMap<Entry, HTMLElement>();
  /** Raids in the list: their cost is not known at once. */
  private raids: [Entry, HTMLElement][] = [];
  private newest: Entry | null = null;
  private subject = '';

  constructor(actions: ChronicleActions) {
    this.actions = actions;
    this.root = el('div', { className: 'block' }, this.title, this.empty, this.entries);
  }

  /** Another world: nothing of the old one may stay. */
  clear(): void {
    this.newest = null;
  }

  /** `subject` tells one list from another. Adds only what is new, so that a click is not lost and the list does not jump under the reader. */
  update(world: World, subject: string, title: string, mine: (e: Entry) => boolean): void {
    setText(this.title, title);
    const { chronicle } = world;
    if (this.subject !== subject) this.newest = null;
    this.subject = subject;
    const last = this.newest ? chronicle.lastIndexOf(this.newest) : -1;
    if (last < 0) {
      this.entries.replaceChildren();
      this.raids = [];
    }
    for (const e of chronicle.slice(last + 1).filter(mine).slice(-SHOWN)) this.entries.prepend(this.line(world, e));
    while (this.entries.childElementCount > SHOWN) this.entries.lastElementChild!.remove();
    for (const b of this.entries.querySelectorAll<HTMLButtonElement>('button[data-id]')) if (!world.byId.has(Number(b.dataset.id))) b.remove();
    for (const [e, text] of this.raids) setText(text, textOf(world, e));
    this.newest = chronicle.at(-1) ?? null;
    this.empty.hidden = this.entries.childElementCount > 0;
  }

  /** Marks the line of an event the player has chosen and brings it into view. */
  choose(e: Entry | null): void {
    this.entries.querySelector('.chosen')?.classList.remove('chosen');
    const item = e && this.lines.get(e);
    if (!item?.isConnected) return;
    item.classList.add('chosen');
    item.scrollIntoView({ block: 'nearest' });
  }

  private line(world: World, e: Entry): HTMLElement {
    const tribe = world.tribes.get(e.tribe);
    const how = HOW[e.kind];
    const head = el('span', { className: 'muted' }, `Год ${Math.floor(e.tick / CONFIG.time.ticksPerYear)}`);
    if (e.sign) head.append('. ', el('b', {}, GREAT[e.sign]));
    if (how && tribe) head.append(e.sign ? ', ' : `. ${how}, `, chip(tribe));
    const where = e.x === undefined ? el('i') : button('', () => this.actions.event(e));
    if (e.x !== undefined) {
      where.className = 'where';
      where.title = where.ariaLabel = 'Показать на карте';
      where.append(signIcon(e.sign ?? 'plain'));
    }
    const text = el('span', {}, textOf(world, e));
    if (e.kind === 'raid') this.raids.push([e, text]);
    const item = el('li', { className: e.kind }, where, head, text);
    this.lines.set(e, item);
    if (how && e.person && world.byId.has(e.person)) {
      const name = el('button', { type: 'button', className: 'link', onclick: () => this.actions.person(e.person) }, personName(e.person, world.seed));
      name.dataset.id = String(e.person);
      item.append(name);
    }
    return item;
  }
}

/** The chronicle of the whole island: the great events, or more. */
export class ChroniclePanel {
  readonly root: HTMLElement;
  private readonly list: ChronicleList;
  private readonly views: HTMLButtonElement[];
  private great = true;
  private world: World | null = null;

  constructor(actions: ChronicleActions) {
    this.list = new ChronicleList(actions);
    this.views = [true, false].map((great) => button(great ? 'Главное' : 'Подробно', () => this.show(great)));
    this.root = el('section', {}, el('div', { className: 'row segments', role: 'group', 'aria-label': 'Что показывать' }, ...this.views), this.list.root);
    this.show(true);
  }

  private show(great: boolean): void {
    this.great = great;
    this.views.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 0) === great)));
    if (this.world) this.update(this.world);
  }

  setWorld(): void {
    this.list.clear();
  }

  choose(e: Entry | null): void {
    if (e && !e.sign) this.show(false);
    this.list.choose(e);
  }

  update(world: World): void {
    this.world = world;
    if (this.great) this.list.update(world, 'great', 'Последнее сверху', (e) => !!e.sign);
    // Not every tribe that learns what others knew before is worth a line even here.
    else this.list.update(world, 'island', 'Последнее сверху', (e) => e.wide !== false || !!e.sign);
  }
}

function textOf(world: World, e: Entry): string {
  const one = world.tribes.get(e.tribe)?.name ?? '';
  const other = world.tribes.get(e.other ?? 0)?.name ?? '';
  if (e.kind === 'raid') return `${one} напали ${against(other)}${e.place ? `, поселение ${world.settlements[e.place - 1]!.name}` : ''}${lossText(e.dead ?? 0, e.burnt)}`;
  if (e.goods) return swapText(one, other, e.goods);
  if (e.place) return placeText(world, e);
  if (e.pact) return dealText(e.kind, e.pact, one, other);
  switch (e.kind) {
    case 'split':
      return `${one} отделились ${from(other)}`;
    case 'joined':
      return `${one} влились в племя ${other}`;
    case 'met':
      return `${one} встретились ${withThem(other)}`;
    case 'feud':
      return `${one} и ${other} стали врагами`;
    case 'peace':
      return `${one} и ${other} помирились${e.dead ? `. За время вражды${lossText(e.dead).slice(1)}` : ''}`;
    case 'gone':
      return `${one}: умер последний человек племени`;
    case 'extinct':
      return `${world.species.all.get(e.species!)?.name ?? 'Вид'}: последнее животное этого вида умерло`;
    default:
      return e.sign === 'forgotten' ? `На острове больше никто этого не умеет. ${factText(world, e.trial)}` : factText(world, e.trial);
  }
}

function swapText(one: string, other: string, [gave, got]: [number, number]): string {
  return `${one} и ${other} впервые поменялись вещами: ${objectName(gave)} на ${objectName(got)}`;
}

/** What became of a settlement. */
function placeText(world: World, { kind, place, into, tribe, tick }: Entry): string {
  const s = world.settlements[place! - 1]!;
  if (kind === 'merged') return `${s.name}: дома слились с соседним поселением ${world.settlements[into! - 1]!.name}`;
  if (kind === 'deserted') return `${s.name}: последние жители ушли, поселение опустело`;
  const who = world.tribes.get(tribe)!.name;
  return tick > s.founded ? `${s.name}: в пустые дома снова пришли люди, ${who}` : `${who}: на карте появилось поселение ${s.name}`;
}

export function chip(t: Tribe): HTMLElement {
  const mark = el('i');
  mark.style.background = cloak(t.dye);
  return el('span', { className: 'chip' }, mark, t.name);
}
