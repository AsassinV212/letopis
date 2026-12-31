import { CONFIG } from '../config.ts';
import { pelt } from '../render/creatures.ts';
import { cloak } from '../render/people.ts';
import { Trait } from '../sim/genome.ts';
import type { World } from '../sim/world.ts';
import { LineChart } from './chart.ts';
import { el, setText } from './dom.ts';

export const TRAIT_NAMES: [number, string][] = [
  [Trait.Size, 'Размер'],
  [Trait.Speed, 'Скорость'],
  [Trait.Vision, 'Зрение'],
  [Trait.Diet, 'Хищность'],
  [Trait.Curiosity, 'Любопытство'],
  [Trait.Social, 'Социальность'],
];

export function dietWord(diet: number): string {
  return diet < 0.35 ? 'травоядное' : diet < 0.6 ? 'всеядное' : 'хищник';
}

const GROUPS = [
  { key: 'grazers', name: 'Травоядные', color: '#7a9a3f' },
  { key: 'omnivores', name: 'Всеядные', color: '#3f8fd0' },
  { key: 'hunters', name: 'Хищники', color: '#cf5f3c' },
  { key: 'people', name: 'Люди', color: '#a576d4' },
] as const;

interface Row {
  id: number;
  color: string;
  name: string;
  count: number;
}

/** Numbers of the whole island: population, species, average genes. */
export class WorldPanel {
  readonly root: HTMLElement;
  private readonly facts = new Map<string, HTMLElement>();
  private readonly population = new LineChart('Численность по годам', 150, (v) => String(Math.round(v)));
  private readonly genes: { trait: number; chart: LineChart; value: HTMLElement }[] = [];
  private readonly speciesList = el('ul', { className: 'list' });
  private readonly tribeList = el('ul', { className: 'list' });
  private readonly noTribes = el('p', { className: 'muted' }, 'Людей на острове нет. Поселить племя можно во вкладке «Бог».');
  private readonly table = el('tbody');
  private readonly details: HTMLDetailsElement;
  private readonly onSpecies: (id: number) => void;
  private readonly onTribe: (id: number) => void;

  constructor(onSpecies: (id: number) => void, onTribe: (id: number) => void) {
    this.onSpecies = onSpecies;
    this.onTribe = onTribe;
    const list = el('dl', { className: 'facts' });
    for (const name of ['Людей', 'Животных', 'Видов животных', 'Старшее поколение', 'Разведано суши', 'Родилось', 'Умерло']) {
      const dd = el('dd');
      this.facts.set(name, dd);
      list.append(el('dt', {}, name), dd);
    }
    const genes = el('div', { className: 'genes' });
    for (const [trait, name] of TRAIT_NAMES) {
      const chart = new LineChart(`Средний ген: ${name}`, 48, (v) => String(Math.round(v * 100)), 1);
      const value = el('span', { className: 'muted' });
      this.genes.push({ trait, chart, value });
      genes.append(el('figure', {}, el('figcaption', {}, el('span', {}, name), value), chart.root));
    }
    this.details = el(
      'details', { ontoggle: () => this.details.open && this.fillTable() },
      el('summary', {}, 'Таблица по годам'),
      el('table', {}, el('thead', {}, el('tr', {}, ...['Год', 'Люди', 'Трав.', 'Всеяд.', 'Хищн.', 'Видов'].map((t) => el('th', {}, t)))), this.table),
    );
    this.root = el(
      'section', {},
      list,
      el('h3', {}, 'Племена'),
      this.tribeList,
      this.noTribes,
      el('h3', {}, 'Численность'),
      el('div', { className: 'legend' }, ...GROUPS.map((g) => {
        const mark = el('i');
        mark.style.background = g.color;
        return el('span', {}, mark, g.name);
      })),
      this.population.root,
      this.details,
      el('h3', {}, 'Средние гены животных, от 0 до 100'),
      genes,
      el('h3', {}, 'Живущие виды животных'),
      this.speciesList,
    );
  }

  private world: World | null = null;

  update(world: World): void {
    this.world = world;
    let generation = 0;
    for (const c of world.creatures) if (c.generation > generation) generation = c.generation;
    const deaths = Object.values(world.deaths).reduce((a, b) => a + b, 0);
    const species = world.species.listed();
    const set = (name: string, value: string) => setText(this.facts.get(name)!, value);
    const people = world.creatures.reduce((sum, c) => sum + (c.tribe ? 1 : 0), 0);
    set('Людей', String(people));
    set('Животных', String(world.creatures.length - people));
    set('Видов животных', String(species.length));
    set('Старшее поколение', String(generation));
    let seen = 0;
    for (const i of world.terrain.landTiles) seen += world.knowledge.known[i]!;
    set('Разведано суши', `${Math.floor((seen / world.terrain.landTiles.length) * 100)}%`);
    set('Родилось', String(world.births));
    set('Умерло', String(deaths));

    const h = world.history;
    const years = h.map((s) => s.tick / CONFIG.time.ticksPerYear);
    this.population.set(years, GROUPS.map((g) => ({ name: g.name, color: g.color, values: h.map((s) => s[g.key] ?? 0) })));
    for (const g of this.genes) {
      const values = h.map((s) => s.means[g.trait]!);
      g.chart.set(years, [{ name: '', color: '#d9a35b', values }]);
      setText(g.value, String(Math.round((values.at(-1) ?? 0) * 100)));
    }

    this.fillList(this.speciesList, this.onSpecies, species.slice(0, 12).map((s) => ({
      id: s.id, color: pelt(s.centre[Trait.Hue]!, s.centre[Trait.Tone]!), name: `${s.name}, ${dietWord(s.centre[Trait.Diet]!)}`, count: s.count,
    })));
    const tribes = [...world.tribes.values()].filter((t) => t.count > 0).sort((a, b) => b.count - a.count || a.id - b.id);
    this.fillList(this.tribeList, this.onTribe, tribes.map((t) => ({ id: t.id, color: cloak(t.id), name: t.name, count: t.count })));
    this.noTribes.hidden = tribes.length > 0;
  }

  /** Reuses rows so that a click is not lost when the numbers change under the cursor. */
  private fillList(list: HTMLElement, onClick: (id: number) => void, rows: Row[]): void {
    while (list.children.length > rows.length) list.lastChild!.remove();
    rows.forEach((r, i) => {
      let item = list.children[i] as HTMLElement | undefined;
      if (!item) {
        const b = el('button', { type: 'button', onclick: () => onClick(Number(b.dataset.id)) }, el('span', { className: 'swatch' }), el('span'), el('span', { className: 'muted' }));
        item = el('li', {}, b);
        list.append(item);
      }
      const b = item.firstChild as HTMLButtonElement;
      b.dataset.id = String(r.id);
      const [swatch, name, count] = b.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      if (swatch.style.background !== r.color) swatch.style.background = r.color;
      setText(name, r.name);
      setText(count, String(r.count));
    });
  }

  private fillTable(): void {
    const h = this.world?.history ?? [];
    const step = Math.max(1, Math.ceil(h.length / 12));
    const rows = h.filter((_, i) => (h.length - 1 - i) % step === 0).reverse();
    this.table.replaceChildren(
      ...rows.map((s) => el('tr', {}, ...[Math.floor(s.tick / CONFIG.time.ticksPerYear), s.people ?? 0, s.grazers, s.omnivores, s.hunters, s.species].map((v) => el('td', {}, String(v))))),
    );
  }
}
