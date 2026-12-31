import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import { isStanding } from '../sim/houses.ts';
import type { Entry } from '../sim/mind.ts';
import { trialOf } from '../sim/things.ts';
import { personName, type Tribe } from '../sim/tribes.ts';
import type { World } from '../sim/world.ts';
import { button, el, plural, setText } from './dom.ts';
import { MILESTONES, dealText, factText, from, relationText, withThem } from './words.ts';

const SHOWN = 60;
const HOW: Partial<Record<Entry['kind'], string>> = { found: 'Открытие', heard: 'Узнали от соседей', lost: 'Утрачено' };

interface Actions {
  /** Look at the island through the eyes of a tribe, 0 for the whole map. */
  look(tribe: number): void;
  goTo(x: number, y: number): void;
  person(id: number): void;
}

/** The tribes, what they know and remember, and how it came about. */
export class TribesPanel {
  readonly root: HTMLElement;
  private readonly list = el('ul', { className: 'list' });
  private readonly nobody = el('p', { className: 'muted' }, 'Людей на острове нет. Поселить племя можно во вкладке «Бог».');
  private readonly all: HTMLElement;
  private readonly skills = el('ul', { className: 'lore' });
  private readonly card: HTMLElement;
  private readonly title = el('h2');
  private readonly origin = el('p', { className: 'muted' });
  private readonly eyes: HTMLButtonElement;
  private readonly home: HTMLButtonElement;
  private readonly facts = new Map<string, HTMLElement>();
  private readonly neighbours = el('ul', { className: 'ties' });
  private readonly known = el('ul', { className: 'facts-known' });
  private readonly missing = el('p', { className: 'muted' });
  private readonly entriesTitle = el('h3');
  private readonly entries = el('ol', { className: 'entries' });
  private readonly empty = el('p', { className: 'muted' }, 'Пока пусто. Люди начинают с нуля и узнают мир на пробах.');
  private readonly actions: Actions;
  private chosen = 0;
  private viewed = 0;
  private seed = -1;
  private newest: Entry | null = null;
  private entriesOf = 0;

  constructor(actions: Actions) {
    this.actions = actions;
    this.eyes = button('Смотреть глазами племени', () => actions.look(this.viewed === this.chosen ? 0 : this.chosen));
    this.home = button('К дому', () => {
      const { x, y } = this.home.dataset;
      if (x && y) actions.goTo(Number(x), Number(y));
    });
    const facts = el('dl', { className: 'facts' });
    for (const name of ['Людей', 'Домов', 'Живут на', 'Помнят карту']) {
      const dd = el('dd');
      this.facts.set(name, dd);
      facts.append(el('dt', {}, name), dd);
    }
    this.all = el('div', { className: 'block' }, el('h3', {}, 'Племена'), this.list, this.nobody, el('h3', {}, 'Что умеют'), this.skills);
    this.card = el(
      'div', { className: 'block', hidden: true },
      el('div', { className: 'row' }, button('Все племена', () => this.choose(0))),
      this.title, this.origin,
      el('div', { className: 'row' }, this.eyes, this.home),
      facts,
      el('h3', {}, 'Соседи и уговоры'), this.neighbours,
      el('h3', {}, 'Умеют'), this.known, this.missing,
    );
    this.root = el('section', {}, this.all, this.card, this.entriesTitle, this.empty, this.entries);
  }

  /** Opens the card of a tribe, 0 for the list of all. */
  choose(tribe: number): void {
    this.chosen = tribe;
    if (tribe === 0 && this.viewed) this.actions.look(0);
    this.root.parentElement?.scrollTo(0, 0);
    if (this.world) this.update(this.world, this.viewed);
  }

  private world: World | null = null;

  update(world: World, viewed: number): void {
    if (world.seed !== this.seed || this.world !== world) {
      this.chosen = 0;
      this.seed = world.seed;
      this.world = world;
    }
    this.viewed = viewed;
    const tribe = world.tribes.get(this.chosen);
    // A tribe that is gone has nothing to show but its past.
    if (this.chosen && (!tribe || tribe.ended)) this.chosen = 0;
    this.all.hidden = this.chosen > 0;
    this.card.hidden = !this.chosen;
    if (this.chosen) this.showCard(world, tribe!);
    else this.showAll(world);
    this.showEntries(world);
  }

  private showAll(world: World): void {
    const living = [...world.tribes.values()].filter((t) => t.count > 0).sort((a, b) => b.count - a.count || a.id - b.id);
    this.nobody.hidden = living.length > 0;
    while (this.list.children.length > living.length) this.list.lastChild!.remove();
    // Rows are reused so that a click is not lost when the numbers change under the cursor.
    living.forEach((t, i) => {
      let b = this.list.children[i]?.firstChild as HTMLButtonElement | undefined;
      if (!b) {
        const fresh = el('button', { type: 'button', onclick: () => this.choose(Number(fresh.dataset.id)) }, el('span', { className: 'swatch' }), el('span'), el('span', { className: 'muted' }));
        this.list.append(el('li', {}, fresh));
        b = fresh;
      }
      b.dataset.id = String(t.id);
      const [swatch, name, count] = b.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      swatch.style.background = cloak(t.dye);
      setText(name, t.name);
      setText(count, String(t.count));
    });
    const key = `${world.seed}/${living.map((t) => `${t.id}:${Object.keys(t.lore).join()}`).join('/')}`;
    if (this.skills.dataset.key === key) return;
    this.skills.dataset.key = key;
    this.skills.replaceChildren(...MILESTONES.map(({ name, reached }) => {
      const who = living.filter((t) => Object.keys(t.lore).some((k) => reached(Number(k), world.things.result(trialOf(Number(k))))));
      const everyone = living.length > 1 && who.length === living.length;
      const text = everyone ? 'все племена' : who.length ? `${who.length} из ${living.length} племён` : 'никто';
      return el('li', {}, el('span', {}, name), who.length && who.length <= 3 && !everyone ? el('span', { className: 'chips' }, ...who.map(chip)) : el('span', { className: 'muted' }, text));
    }));
  }

  private showCard(world: World, t: Tribe): void {
    setText(this.title, t.name);
    this.title.style.setProperty('--dye', cloak(t.dye));
    this.title.className = 'dyed';
    const year = Math.floor(t.bornTick / CONFIG.time.ticksPerYear);
    const parent = world.tribes.get(t.parent);
    setText(this.origin, parent ? `Отделились ${from(parent.name)} в ${year} году` : year ? `Пришли на остров в ${year} году` : 'Пришли на остров первыми');
    const looking = this.viewed === t.id;
    this.eyes.setAttribute('aria-pressed', String(looking));
    this.home.disabled = !t.home;
    if (t.home) Object.assign(this.home.dataset, t.home);
    let children = 0;
    for (const c of world.creatures) if (c.tribe === t.id && c.age < c.maturity) children++;
    let cells = 0;
    for (let i = 0; i < world.land.owner.length; i++) if (world.land.owner[i] === t.id && world.land.hold[i]! >= CONFIG.people.landClaim) cells++;
    let charted = 0;
    for (const i of world.terrain.landTiles) if (t.map.known[i]) charted++;
    const share = (n: number) => `${Math.round((100 * n) / world.terrain.landTiles.length)}% суши`;
    const set = (name: string, value: string) => setText(this.facts.get(name)!, value);
    set('Людей', children ? `${t.count}, из них ${children} ${plural(children, 'ребёнок', 'ребёнка', 'детей')}` : String(t.count));
    set('Домов', String(world.houses.filter((h) => h.tribe === t.id && isStanding(h)).length));
    set('Живут на', share(cells * CONFIG.people.landCell ** 2));
    set('Помнят карту', share(charted));

    const met = t.met.map((id) => ({ o: world.tribes.get(id)!, r: world.relations.of(t.id, id) })).filter(({ o, r }) => !o.ended && r);
    met.sort((a, b) => b.r!.pact - a.r!.pact || b.r!.trust - a.r!.trust);
    const friends = `${t.id}/${met.map(({ o }) => o.id).join()}`;
    if (this.neighbours.dataset.key !== friends) {
      this.neighbours.dataset.key = friends;
      this.neighbours.replaceChildren(...(met.length ? met.map(({ o }) => {
        const b = button('', () => this.choose(o.id));
        b.append(chip(o), el('span', { className: 'muted' }), el('span', { className: 'muted' }));
        return el('li', {}, b);
      }) : [el('li', { className: 'muted' }, 'пока никого не встретили')]));
    }
    met.forEach(({ r }, i) => {
      const [, trust, deal] = this.neighbours.children[i]!.firstElementChild!.children as unknown as HTMLElement[];
      setText(trust!, `доверие ${String(Math.round(r!.trust)).replace('-', '−')}`);
      setText(deal!, relationText(r!));
    });
    const facts = Object.keys(t.lore).map(Number);
    const key = `${t.id}/${facts.join()}`;
    if (this.known.dataset.key === key) return;
    this.known.dataset.key = key;
    const can = MILESTONES.filter(({ reached }) => facts.some((k) => reached(k, world.things.result(trialOf(k)))));
    this.known.replaceChildren(...(can.length ? can.map(({ name }) => el('li', {}, name)) : [el('li', { className: 'muted' }, 'пока ничего')]));
    const rest = MILESTONES.filter((m) => !can.includes(m)).map((m) => m.name.toLowerCase());
    this.missing.hidden = !rest.length;
    setText(this.missing, `Не умеют: ${rest.join(', ')}`);
  }

  /** Adds only what is new, so that a click is not lost and the list does not jump under the reader. */
  private showEntries(world: World): void {
    setText(this.entriesTitle, this.chosen ? 'Летопись племени' : 'Летопись острова');
    const mine = (e: Entry) => (this.chosen ? e.tribe === this.chosen || e.other === this.chosen : isBig(e));
    const { chronicle } = world;
    if (this.entriesOf !== this.chosen) this.newest = null;
    this.entriesOf = this.chosen;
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
      const name = el('button', { type: 'button', className: 'link', onclick: () => this.actions.person(e.person) }, personName(e.person, world.seed));
      name.dataset.id = String(e.person);
      item.append(name);
    }
    return item;
  }
}

/** Worth a line in the chronicle of the island. Not every tribe that learns what others knew before is. */
function isBig(e: Entry): boolean {
  return e.wide !== false;
}

function chip(t: Tribe): HTMLElement {
  const mark = el('i');
  mark.style.background = cloak(t.dye);
  return el('span', { className: 'chip' }, mark, t.name);
}
