import { CONFIG } from '../config.ts';
import { cloak } from '../render/people.ts';
import type { Settlers } from '../sim/tribes.ts';
import { button, el } from './dom.ts';

const { founders, maxFounders, minTribe, maxTribes } = CONFIG.people;

/** How many people start a new world and how they are split into tribes. */
export class SettlersForm {
  readonly root: HTMLElement;
  private random = true;
  private sizes: number[] = [];
  private total: number = founders;
  private readonly people = el('input', { type: 'range', min: String(minTribe), max: String(maxFounders), value: String(founders) });
  private readonly tribes = el('input', { type: 'range', min: '1', max: '1', value: '3' });
  private readonly peopleText = el('span', { className: 'muted' });
  private readonly tribesText = el('span', { className: 'muted' });
  private readonly byChance = button('Случайно', () => this.setRandom(true));
  private readonly byHand = button('Вручную', () => this.setRandom(false));
  private readonly manual: HTMLElement;
  private readonly rows = el('div', { className: 'field' });

  constructor() {
    this.people.addEventListener('input', () => {
      this.total = Number(this.people.value);
      this.split();
    });
    this.tribes.addEventListener('input', () => this.split());
    this.manual = el(
      'div', { className: 'field' },
      el('label', { className: 'slider' }, el('span', {}, 'Племён', this.tribesText), this.tribes),
      this.rows,
    );
    this.root = el(
      'div', { className: 'field' },
      el('label', { className: 'slider' }, el('span', {}, 'Людей', this.peopleText), this.people),
      el('div', { className: 'row', role: 'group', 'aria-label': 'Деление на племена' }, this.byChance, this.byHand),
      this.manual,
      el('p', { className: 'muted' }, `В племени не меньше ${minTribe} человек, на остров приходит не больше ${maxFounders}.`),
    );
    this.split();
    this.setRandom(true);
  }

  get value(): Settlers {
    return this.random ? this.total : [...this.sizes];
  }

  private setRandom(on: boolean): void {
    this.random = on;
    this.byChance.setAttribute('aria-pressed', String(on));
    this.byHand.setAttribute('aria-pressed', String(!on));
    this.manual.hidden = on;
    this.manual.style.display = on ? 'none' : '';
  }

  /** Evenly, the first tribes take the rest. */
  private split(): void {
    this.tribes.max = String(Math.min(maxTribes, Math.floor(this.total / minTribe)));
    const count = Number(this.tribes.value);
    this.sizes = Array.from({ length: count }, (_, i) => Math.floor(this.total / count) + (i < this.total % count ? 1 : 0));
    this.show();
  }

  private change(i: number, by: number): void {
    const size = this.sizes[i]! + by;
    if (size < minTribe || this.total + by > maxFounders) return;
    this.sizes[i] = size;
    this.total += by;
    this.people.value = String(this.total);
    this.show();
  }

  private show(): void {
    this.peopleText.textContent = String(this.total);
    this.tribesText.textContent = String(this.sizes.length);
    while (this.rows.children.length > this.sizes.length) this.rows.lastChild!.remove();
    this.sizes.forEach((size, i) => {
      let row = this.rows.children[i];
      if (!row) {
        const swatch = el('span', { className: 'swatch' });
        swatch.style.background = cloak(i + 1);
        const less = button('−', () => this.change(i, -1));
        const more = button('+', () => this.change(i, 1));
        less.setAttribute('aria-label', `Убрать человека из племени ${i + 1}`);
        more.setAttribute('aria-label', `Добавить человека в племя ${i + 1}`);
        row = el('div', { className: 'stepper' }, swatch, el('span', {}, `Племя ${i + 1}`), less, el('output'), more);
        this.rows.append(row);
      }
      const [, , less, value, more] = row.children as unknown as [Element, Element, HTMLButtonElement, HTMLElement, HTMLButtonElement];
      value.textContent = String(size);
      less.disabled = size <= minTribe;
      more.disabled = this.total >= maxFounders;
    });
  }
}
