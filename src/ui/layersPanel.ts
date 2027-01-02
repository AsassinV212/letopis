import type { Layers } from '../render/layers.ts';
import { button, el } from './dom.ts';

const ANIMALS: [Layers['animals'], string][] = [['all', 'Все'], ['hunters', 'Хищники'], ['none', 'Никого']];

type Switch = Exclude<keyof Layers, 'animals'>;

/** Each with a word on what it looks like: this is the legend of the map too. */
const SWITCHES: [Switch, string, string][] = [
  ['borders', 'Границы племён', 'Пунктир и полоса цвета племени по краю его земли.'],
  ['treaties', 'Договоры', 'Дружба красной нитью, союз двойной. Глазами племени видны и уговоры на словах, точками. С дорогами и торговлей эти линии не связаны.'],
  ['war', 'Вражда', 'Красная стрела ведёт отряд к цели, мечи стоят там, где дерутся.'],
  ['trails', 'Тропы и дороги', 'Тропа пунктиром, дорога светлой лентой, мощёная серой.'],
  ['names', 'Имена', 'Названия племён и поселений.'],
  ['marks', 'Пометки событий', 'Где случилось важное из летописи. Нажмите на пометку, чтобы прочитать.'],
];

/** What is drawn on the map. Nothing here touches the life of the island. */
export class LayersPanel {
  readonly root: HTMLElement;
  private readonly animals: HTMLButtonElement[];
  private readonly switches: { key: Switch; button: HTMLButtonElement }[];
  private readonly changed: (layers: Layers) => void;
  private layers: Layers;

  constructor(layers: Layers, changed: (layers: Layers) => void) {
    this.layers = layers;
    this.changed = changed;
    this.animals = ANIMALS.map(([kind, name]) => button(name, () => this.set({ animals: kind })));
    this.switches = SWITCHES.map(([key, name, hint]) => {
      const b = button('', () => this.set({ [key]: !this.layers[key] }));
      b.className = 'switch';
      b.setAttribute('role', 'switch');
      b.append(el('span', {}, name), el('i'), el('span', { className: 'muted' }, hint));
      return { key, button: b };
    });
    this.root = el(
      'section', {},
      el('div', { className: 'block' },
        el('h3', { id: 'animals-title' }, 'Животные'),
        el('div', { className: 'row segments', role: 'group', 'aria-labelledby': 'animals-title' }, ...this.animals),
        el('p', { className: 'muted small' }, 'Хищники тёмные, с острой мордой и длинным хвостом, остальные светлые.')),
      el('div', { className: 'list' }, ...this.switches.map((s) => s.button)),
    );
    this.show();
  }

  private set(change: Partial<Layers>): void {
    this.layers = { ...this.layers, ...change };
    this.show();
    this.changed(this.layers);
  }

  private show(): void {
    this.animals.forEach((b, i) => b.setAttribute('aria-pressed', String(ANIMALS[i]![0] === this.layers.animals)));
    for (const { key, button: b } of this.switches) b.setAttribute('aria-checked', String(this.layers[key]));
  }
}
