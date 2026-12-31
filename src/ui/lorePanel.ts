import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import type { Entry } from '../sim/mind.ts';
import { personName, type Tribe } from '../sim/tribes.ts';
import { trialOf } from '../sim/things.ts';
import type { World } from '../sim/world.ts';
import { el } from './dom.ts';
import { MILESTONES, factText } from './words.ts';

const SHOWN = 60;
const HOW: Record<Entry['kind'], string> = { found: 'Открытие', heard: 'Узнали от соседей', lost: 'Утрачено' };

/** Who knows what, and how it came about. */
export class LorePanel {
  readonly root: HTMLElement;
  private readonly tribes = el('ul', { className: 'lore' });
  private readonly entries = el('ol', { className: 'entries' });
  private readonly empty = el('p', { className: 'muted' }, 'Пока никто ничего не открыл. Люди начинают с нуля и узнают мир на пробах.');
  private readonly onPerson: (id: number) => void;
  private shown = '';
  private newest: Entry | null = null;

  constructor(onPerson: (id: number) => void) {
    this.onPerson = onPerson;
    this.root = el('section', {}, el('h3', {}, 'Что умеют племена'), this.tribes, el('h3', {}, 'Летопись открытий'), this.empty, this.entries);
  }

  update(world: World): void {
    this.showSkills(world);
    this.showEntries(world);
  }

  private showSkills(world: World): void {
    const living = [...world.tribes.values()].filter((t) => t.count > 0).sort((a, b) => a.id - b.id);
    const known = living.map((t) => ({ t, facts: Object.keys(t.lore).map(Number) }));
    const key = `${world.seed}/${known.map(({ t, facts }) => `${t.id}:${facts.join()}`).join('/')}`;
    if (key === this.shown) return;
    this.shown = key;
    this.tribes.replaceChildren(...MILESTONES.map(({ name, reached }) => {
      const who = known.filter(({ facts }) => facts.some((k) => reached(k, world.things.result(trialOf(k))))).map(({ t }) => chip(t));
      const everyone = living.length > 1 && who.length === living.length;
      const list = everyone ? ['все племена'] : who.length ? who : [el('span', { className: 'muted' }, 'никто')];
      return el('li', {}, el('span', {}, name), el('span', { className: 'chips' }, ...list));
    }));
  }

  /** Adds only what is new, so that a click is not lost and the list does not jump under the reader. */
  private showEntries(world: World): void {
    const { chronicle } = world;
    const last = this.newest ? chronicle.lastIndexOf(this.newest) : -1;
    if (last < 0) this.entries.replaceChildren();
    for (const e of chronicle.slice(Math.max(last + 1, chronicle.length - SHOWN))) this.entries.prepend(this.line(world, e));
    while (this.entries.childElementCount > SHOWN) this.entries.lastElementChild!.remove();
    for (const b of this.entries.querySelectorAll('button')) if (!world.byId.has(Number(b.dataset.id))) b.remove();
    this.newest = chronicle.at(-1) ?? null;
    this.empty.hidden = chronicle.length > 0;
  }

  private line(world: World, e: Entry): HTMLElement {
    const tribe = world.tribes.get(e.tribe)!;
    const year = Math.floor(e.tick / CONFIG.time.ticksPerYear);
    const head = el('span', { className: 'muted' }, `Год ${year}. ${HOW[e.kind]}, `, chip(tribe));
    const item = el('li', { className: e.kind }, head, el('span', {}, factText(world, e.trial)));
    if (e.person && world.byId.has(e.person)) {
      const name = el('button', { type: 'button', className: 'link', onclick: () => this.onPerson(e.person) }, personName(e.person, world.seed));
      name.dataset.id = String(e.person);
      item.append(name);
    }
    return item;
  }
}

function chip(t: Tribe): HTMLElement {
  const mark = el('i');
  mark.style.background = cloak(t.id);
  return el('span', { className: 'chip' }, mark, t.name);
}
