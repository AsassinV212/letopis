import type { Command } from '../sim/commands.ts';
import type { World } from '../sim/world.ts';
import { button, el, setText } from './dom.ts';

export type Tool = 'food' | 'grazer' | 'hunter' | 'random' | 'people' | 'remove' | 'fire';

const TOOLS: [Tool, string][] = [
  ['food', 'Добавить еду'],
  ['grazer', 'Поселить травоядных'],
  ['hunter', 'Поселить хищников'],
  ['random', 'Поселить кого-нибудь'],
  ['people', 'Поселить племя'],
  ['remove', 'Убрать живых'],
  ['fire', 'Разжечь пожар'],
];

/** Optional powers of the player. Everything goes out as commands to the world. */
export class GodPanel {
  readonly root: HTMLElement;
  tool: Tool | null = null;
  private readonly send: (c: Command) => void;
  private readonly changed: () => void;
  private readonly toggle: HTMLButtonElement;
  private readonly powers: HTMLFieldSetElement;
  private readonly toolButtons: HTMLButtonElement[];
  private readonly size = el('input', { type: 'range', min: '1', max: '15', value: '5' });
  private readonly warmth = el('input', { type: 'range', min: '-100', max: '100', step: '5', value: '0' });
  private readonly wetness = el('input', { type: 'range', min: '-100', max: '100', step: '5', value: '0' });
  private readonly warmthText = el('span', { className: 'muted' });
  private readonly wetnessText = el('span', { className: 'muted' });
  private readonly sizeText = el('span', { className: 'muted' });
  private readonly weather = el('p', { className: 'muted' });
  private on = false;

  constructor(send: (c: Command) => void, changed: () => void) {
    this.send = send;
    this.changed = changed;
    this.toggle = button('Включить режим бога', () => this.setOn(!this.on));
    this.toolButtons = TOOLS.map(([tool, name]) => {
      const b = button(name, () => this.choose(this.tool === tool ? null : tool));
      b.dataset.tool = tool;
      return b;
    });
    const climate = () => {
      this.labels();
      this.send({ type: 'climate', warmth: Number(this.warmth.value) / 100, wetness: Number(this.wetness.value) / 100 });
    };
    this.warmth.addEventListener('input', climate);
    this.wetness.addEventListener('input', climate);
    this.size.addEventListener('input', () => this.labels());
    this.powers = el(
      'fieldset', { disabled: true },
      el('p', { className: 'muted' }, 'Выберите действие и нажмите на карту.'),
      el('div', { className: 'tools' }, ...this.toolButtons),
      el('label', { className: 'slider' }, el('span', {}, 'Размер кисти', this.sizeText), this.size),
      el('h3', {}, 'Климат'),
      this.weather,
      el('label', { className: 'slider' }, el('span', {}, 'Тепло', this.warmthText), this.warmth),
      el('label', { className: 'slider' }, el('span', {}, 'Дожди', this.wetnessText), this.wetness),
      button('Вызвать засуху на 3 года', () => this.send({ type: 'drought' })),
    );
    this.root = el('section', {}, this.toggle, this.powers);
    this.labels();
    this.choose(null);
  }

  get radius(): number {
    return this.tool === 'food' || this.tool === 'remove' ? Number(this.size.value) : this.tool === 'fire' ? 0.5 : 3;
  }

  /** What a tap on the map does now, empty if nothing. */
  get toolName(): string {
    return TOOLS.find(([tool]) => tool === this.tool)?.[1] ?? '';
  }

  /** Puts the tool down. */
  drop(): void {
    this.choose(null);
  }

  /** Reads the climate back, for example after a world was loaded. */
  sync(world: World): void {
    this.warmth.value = String(Math.round(world.climate.warmth * 100));
    this.wetness.value = String(Math.round(world.climate.wetness * 100));
    this.labels();
  }

  update(world: World): void {
    const c = world.climate;
    const heat = c.temperature < -0.35 ? 'мороз' : c.temperature < 0 ? 'холодно' : c.temperature < 0.35 ? 'тепло' : 'жарко';
    const rain = world.tick < c.droughtUntil ? 'засуха' : c.rain < 0.85 ? 'сухо' : c.rain < 1.15 ? 'обычные дожди' : 'много дождей';
    setText(this.weather, `Сейчас ${heat}, ${rain}.`);
  }

  useAt(x: number, y: number): void {
    switch (this.tool) {
      case 'food':
        return this.send({ type: 'food', x, y, radius: this.radius });
      case 'remove':
        return this.send({ type: 'remove', x, y, radius: this.radius });
      case 'fire':
        return this.send({ type: 'fire', x, y });
      case 'grazer':
      case 'hunter':
      case 'random':
      case 'people':
        return this.send({ type: 'spawn', x, y, count: this.tool === 'people' ? 8 : 12, kind: this.tool });
    }
  }

  private setOn(on: boolean): void {
    this.on = on;
    this.powers.disabled = !on;
    this.toggle.setAttribute('aria-pressed', String(on));
    this.toggle.textContent = on ? 'Выключить режим бога' : 'Включить режим бога';
    this.choose(null);
  }

  private choose(tool: Tool | null): void {
    this.tool = tool;
    for (const b of this.toolButtons) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    this.changed();
  }

  private labels(): void {
    const signed = (v: string) => (Number(v) > 0 ? `+${v}` : v);
    this.warmthText.textContent = signed(this.warmth.value);
    this.wetnessText.textContent = signed(this.wetness.value);
    this.sizeText.textContent = this.size.value;
  }
}
