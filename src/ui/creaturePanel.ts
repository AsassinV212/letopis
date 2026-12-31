import { CONFIG } from '../config.ts';
import { drawSketch, type Pose } from '../render/creatures.ts';
import { PAPER } from '../render/palette.ts';
import { cloak, drawPersonSketch } from '../render/people.ts';
import { drawThing } from '../render/things.ts';
import { Action } from '../sim/brain.ts';
import { maxEnergy, type Creature } from '../sim/creature.ts';
import { Trait } from '../sim/genome.ts';
import { personName } from '../sim/tribes.ts';
import type { World } from '../sim/world.ts';
import { button, el, meter, setText } from './dom.ts';
import { capital, factText, jobText, thingName } from './words.ts';
import { TRAIT_NAMES, dietWord } from './worldPanel.ts';

const DOING: Record<number, string> = {
  [Action.Graze]: 'ищет растения',
  [Action.Hunt]: 'охотится',
  [Action.Flee]: 'убегает',
  [Action.Mate]: 'ищет пару',
  [Action.Rest]: 'отдыхает',
  [Action.Explore]: 'исследует остров',
  [Action.Herd]: 'держится сородичей',
};

/** Card of one creature. */
export class CreaturePanel {
  readonly root: HTMLElement;
  readonly follow: HTMLButtonElement;
  private readonly empty = el('p', { className: 'muted' }, 'Нажмите на человека или животное на карте, чтобы увидеть его карточку.');
  private readonly body: HTMLElement;
  private readonly title = el('h2');
  private readonly status = el('p', { className: 'muted' });
  private readonly portrait = el('canvas', { className: 'portrait' });
  private readonly facts = new Map<string, HTMLElement>();
  private readonly energy = meter('Энергия');
  private readonly health = meter('Здоровье');
  private readonly genes = TRAIT_NAMES.map(([trait, name]) => ({ trait, view: meter(name) }));
  private readonly bag = el('ul', { className: 'bag' });
  private readonly lore = el('ul', { className: 'facts-known' });
  private readonly doubts = el('p', { className: 'muted' });
  private readonly dealsTitle = el('h3', {}, 'Помнит, где меняются');
  private readonly deals = el('ul', { className: 'facts-known' });
  private readonly mind = el('section', { className: 'mind' }, el('h3', {}, 'Несёт с собой'), this.bag, this.dealsTitle, this.deals, el('h3', {}, 'Знает'), this.lore, this.doubts);
  private readonly parents = el('div', { className: 'row' });
  private readonly onSelect: (id: number) => void;
  private shown: Creature | null = null;

  constructor(onSelect: (id: number) => void, onFollow: () => void) {
    this.onSelect = onSelect;
    this.follow = button('Следить', onFollow);
    this.follow.setAttribute('aria-pressed', 'false');
    const list = el('dl', { className: 'facts' });
    for (const name of ['Возраст', 'Поколение', 'Потомков', 'Убито на охоте']) {
      const dd = el('dd');
      this.facts.set(name, dd);
      list.append(el('dt', {}, name), dd);
    }
    this.body = el(
      'section', { hidden: true },
      this.title, this.status, this.portrait,
      el('div', { className: 'row' }, this.follow),
      this.energy.root, this.health.root, list,
      this.mind,
      el('h3', {}, 'Гены, от 0 до 100'),
      ...this.genes.map((g) => g.view.root),
      this.parents,
    );
    this.root = el('section', {}, this.empty, this.body);
    this.body.style.display = 'none';
  }

  show(c: Creature | null): void {
    this.shown = c;
    this.empty.hidden = !!c;
    this.body.hidden = !c;
    this.body.style.display = c ? 'grid' : 'none';
    this.body.style.gap = '12px';
  }

  update(world: World): void {
    const c = this.shown;
    if (!c) return;
    const tribe = world.tribes.get(c.tribe);
    if (tribe) {
      setText(this.title, `${personName(c.id, world.seed)}, племя ${tribe.name}`);
      const job = c.mind?.job;
      const busy = job && c.action === (job.food ? Action.Graze : Action.Explore);
      setText(this.status, `Человек, ${!c.alive ? 'жизнь окончена' : busy ? jobText(job) : DOING[c.action]!}`);
    } else {
      setText(this.title, `${world.species.all.get(c.species)?.name ?? 'Исчезнувший вид'} № ${c.id}`);
      setText(this.status, `${dietWord(c.genome[Trait.Diet]!)}, ${c.alive ? DOING[c.action]! : 'умерло'}`);
    }
    const years = (ticks: number) => (ticks / CONFIG.time.ticksPerYear).toFixed(1).replace('.', ',');
    const set = (name: string, value: string) => setText(this.facts.get(name)!, value);
    set('Возраст', `${years(c.age)}${c.age < c.maturity ? (c.tribe ? ', ребёнок' : ', детёныш') : ''}`);
    set('Поколение', String(c.generation));
    set('Потомков', String(c.children));
    set('Убито на охоте', String(c.kills));
    this.energy.set(c.alive ? c.energy / maxEnergy(c) : 0);
    this.health.set(c.alive ? c.health : 0);
    for (const g of this.genes) g.view.set(c.genome[g.trait]!);
    this.showMind(world, c);
    this.showParents(world, c);
    this.paint(c, tribe ? cloak(tribe.dye) : '');
  }

  private showMind(world: World, c: Creature): void {
    this.mind.hidden = !c.mind;
    if (!c.mind) return;
    const { bag, lore, deals } = c.mind;
    const known = Object.keys(lore).map(Number).filter((k) => lore[k]! > 0);
    const key = `${c.id}/${bag.join()}/${known.join()}/${deals.map((d) => `${d.give}-${d.get}-${d.tribe}`).join()}`;
    setText(this.doubts, `Проб без толку, которые ещё помнит: ${Object.keys(lore).length - known.length}`);
    if (this.mind.dataset.key === key) return;
    this.mind.dataset.key = key;
    const nothing = (text: string) => el('li', { className: 'muted' }, text);
    this.bag.replaceChildren(...(bag.length ? bag.map(thingItem) : [nothing('руки пусты')]));
    this.dealsTitle.hidden = this.deals.hidden = !deals.length;
    this.deals.replaceChildren(...deals.map((d) => el('li', {}, `${capital(thingName(d.give))} → ${thingName(d.get)}, племя ${world.tribes.get(d.tribe)!.name}`)));
    this.lore.replaceChildren(...(known.length ? known.map((k) => el('li', {}, factText(world, k))) : [nothing('пока ничего, только пробует')]));
  }

  private showParents(world: World, c: Creature): void {
    const alive = (c.parents ?? []).filter((id) => world.byId.has(id));
    const key = alive.join();
    if (this.parents.dataset.key === key) return;
    this.parents.dataset.key = key;
    this.parents.replaceChildren(...alive.map((id) => button(c.tribe ? `Родитель: ${personName(id, world.seed)}` : `Родитель № ${id}`, () => this.onSelect(id))));
  }

  private paint(c: Creature, dye: string): void {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = this.portrait.clientWidth;
    const h = this.portrait.clientHeight;
    if (!w) return;
    this.portrait.width = w * dpr;
    this.portrait.height = h * dpr;
    const ctx = this.portrait.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, w, h);
    const pose: Pose = { x: 0, y: 0, face: 1, stride: performance.now() / 160, moving: c.alive && c.hasTarget ? 1 : 0, seen: 0 };
    if (c.tribe) drawPersonSketch(ctx, c, dye, pose, w * 0.5, h * 0.5, h * 0.88);
    else drawSketch(ctx, c, pose, w * 0.47, h * 0.5, Math.min(w * 0.42, h * (0.62 + 0.25 * c.genome[Trait.Size]!)));
  }
}

function thingItem(t: number): HTMLElement {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const icon = el('canvas', { width: 26 * dpr, height: 26 * dpr });
  const ctx = icon.getContext('2d')!;
  ctx.scale(dpr, dpr);
  drawThing(ctx, t, 13, 13, 9.5);
  return el('li', {}, icon, el('span', {}, capital(thingName(t))));
}
