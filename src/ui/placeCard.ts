import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import { linkedTo, type Settlement } from '../sim/settlements.ts';
import type { World } from '../sim/world.ts';
import { button, el, setText } from './dom.ts';
import { capital, placeWord } from './words.ts';

interface Actions {
  goTo(x: number, y: number): void;
  tribe(id: number): void;
  place(id: number): void;
  close(): void;
}

/** Card of one settlement. */
export class PlaceCard {
  readonly root: HTMLElement;
  private readonly title = el('h2');
  private readonly kind = el('p', { className: 'muted' });
  private readonly owner: HTMLButtonElement;
  private readonly facts = new Map<string, HTMLElement>();
  private readonly roads = el('ul', { className: 'list' });
  private readonly actions: Actions;
  private shown: Settlement | null = null;

  constructor(actions: Actions) {
    this.actions = actions;
    this.owner = button('', () => this.shown && actions.tribe(this.shown.tribe));
    const list = el('dl', { className: 'facts' });
    for (const name of ['Домов', 'Жителей']) {
      const dd = el('dd');
      this.facts.set(name, dd);
      list.append(el('dt', {}, name), dd);
    }
    this.root = el(
      'div', { className: 'block', hidden: true },
      el('div', { className: 'row' }, button('Все племена', () => actions.close())),
      this.title, this.kind,
      el('div', { className: 'row' }, button('Показать', () => this.shown && actions.goTo(this.shown.x, this.shown.y)), this.owner),
      list,
      el('h3', {}, 'Дороги и тропы ведут в'), this.roads,
    );
  }

  update(world: World, s: Settlement): void {
    this.shown = s;
    const tribe = world.tribes.get(s.tribe)!;
    const year = (tick: number) => Math.floor(tick / CONFIG.time.ticksPerYear);
    setText(this.title, s.name);
    this.title.className = 'dyed';
    this.title.style.setProperty('--dye', cloak(tribe.dye));
    setText(this.kind, `${capital(placeWord(s))}, на карте с ${year(s.founded)} года${s.ended ? `, покинуто в ${year(s.ended)} году` : ''}`);
    setText(this.owner, `Племя ${tribe.name}`);
    this.owner.disabled = !!tribe.ended;
    setText(this.facts.get('Домов')!, String(s.houses));
    setText(this.facts.get('Жителей')!, String(s.people));
    const links = s.houses ? linkedTo(world, s) : [];
    const key = `${s.name}/${links.map((o) => `${o.name}:${o.tribe}:${placeWord(o)}`).join()}`;
    if (this.roads.dataset.key === key) return;
    this.roads.dataset.key = key;
    this.roads.replaceChildren(...(links.length ? links.map((o) => placeRow(world, o, () => this.actions.place(o.id))) : [el('li', { className: 'muted' }, 'пока никуда')]));
  }
}

/** A settlement in a list: the dye of its people, its name and its size. */
export function placeRow(world: World, s: Settlement, onclick: () => void): HTMLElement {
  const mark = el('span', { className: 'swatch' });
  mark.style.background = cloak(world.tribes.get(s.tribe)!.dye);
  return el('li', {}, el('button', { type: 'button', onclick }, mark, el('span', {}, s.name), el('span', { className: 'muted' }, placeWord(s))));
}
