import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import type { Entry } from '../sim/mind.ts';
import { personName, type Tribe } from '../sim/tribes.ts';
import type { World } from '../sim/world.ts';
import { el, setText } from './dom.ts';
import { dealText, factText, from, objectName, withThem } from './words.ts';

const SHOWN = 60;
const HOW: Partial<Record<Entry['kind'], string>> = { found: 'Открытие', heard: 'Узнали от соседей', lost: 'Утрачено' };

/** Entries of the chronicle about one subject, the latest first. */
export class ChronicleList {
  readonly root: HTMLElement;
  private readonly title = el('h3');
  private readonly empty = el('p', { className: 'muted' }, 'Пока пусто. Люди начинают с нуля и узнают мир на пробах.');
  private readonly entries = el('ol', { className: 'entries' });
  private readonly person: (id: number) => void;
  private newest: Entry | null = null;
  private subject = '';

  constructor(person: (id: number) => void) {
    this.person = person;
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
    if (last < 0) this.entries.replaceChildren();
    for (const e of chronicle.slice(last + 1).filter(mine).slice(-SHOWN)) this.entries.prepend(this.line(world, e));
    while (this.entries.childElementCount > SHOWN) this.entries.lastElementChild!.remove();
    for (const b of this.entries.querySelectorAll('button')) if (!world.byId.has(Number(b.dataset.id))) b.remove();
    this.newest = chronicle.at(-1) ?? null;
    this.empty.hidden = this.entries.childElementCount > 0;
  }

  private line(world: World, e: Entry): HTMLElement {
    const tribe = world.tribes.get(e.tribe)!;
    const other = world.tribes.get(e.other ?? 0);
    const year = `Год ${Math.floor(e.tick / CONFIG.time.ticksPerYear)}. `;
    const how = HOW[e.kind];
    if (e.place || e.goods) return el('li', { className: 'event' }, el('span', { className: 'muted' }, year), el('span', {}, e.goods ? swapText(tribe.name, other?.name ?? '', e.goods) : placeText(world, e)));
    if (e.pact) return el('li', { className: 'event' }, el('span', { className: 'muted' }, year), el('span', {}, dealText(e.kind, e.pact, tribe.name, other?.name ?? '')));
    if (!how) {
      const text = {
        split: `${tribe.name} отделились ${from(other?.name ?? '')}`,
        joined: `${tribe.name} влились в племя ${other?.name ?? ''}`,
        met: `${tribe.name} встретились ${withThem(other?.name ?? '')}`,
        gone: `${tribe.name}: умер последний человек племени`,
      }[e.kind as 'split' | 'joined' | 'met' | 'gone'];
      return el('li', { className: 'event' }, el('span', { className: 'muted' }, year), el('span', {}, text));
    }
    const head = el('span', { className: 'muted' }, `${year}${how}, `, chip(tribe));
    const item = el('li', { className: e.kind }, head, el('span', {}, factText(world, e.trial)));
    if (e.person && world.byId.has(e.person)) {
      const name = el('button', { type: 'button', className: 'link', onclick: () => this.person(e.person) }, personName(e.person, world.seed));
      name.dataset.id = String(e.person);
      item.append(name);
    }
    return item;
  }
}

/** The chronicle of the whole island. */
export class ChroniclePanel {
  readonly root: HTMLElement;
  private readonly list: ChronicleList;

  constructor(person: (id: number) => void) {
    this.list = new ChronicleList(person);
    this.root = el('section', {}, this.list.root);
  }

  setWorld(): void {
    this.list.clear();
  }

  update(world: World): void {
    // Worth a line here. Not every tribe that learns what others knew before is.
    this.list.update(world, 'island', 'Всё важное, последнее сверху', (e) => e.wide !== false);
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
