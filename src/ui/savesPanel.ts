import { CONFIG } from '../config.ts';
import type { Settlers } from '../sim/tribes.ts';
import { button, el } from './dom.ts';
import { SettlersForm } from './settlersForm.ts';

export interface SlotInfo {
  key: string;
  seed: number;
  year: number;
  count: number;
  savedAt: number;
}

export interface SaveActions {
  save(): Promise<void>;
  load(key: string): Promise<void>;
  remove(key: string): Promise<void>;
  create(seed: string, settlers: Settlers, size: number): void;
  list(): Promise<SlotInfo[]>;
}

const { size: usual, sizes } = CONFIG.world;
/** Names of `CONFIG.world.sizes`, in the same order. */
const SIZE_NAMES = ['Малый', 'Большой', 'Огромный'];

/** New worlds and the shelf of saved ones. */
export class SavesPanel {
  readonly root: HTMLElement;
  private readonly actions: SaveActions;
  private readonly slots = el('ul', { className: 'list' });
  private readonly seed = el('input', { type: 'text', placeholder: 'случайный', 'aria-label': 'Seed нового мира', maxLength: 40, autocomplete: 'off' });
  private size: number = usual;
  private readonly bySize = sizes.map((s, i) => button(SIZE_NAMES[i]!, () => this.setSize(s)));
  private readonly settlers = new SettlersForm();
  private readonly current = el('p', { className: 'muted' });

  constructor(actions: SaveActions) {
    this.actions = actions;
    this.root = el(
      'section', {},
      this.current,
      button('Сохранить мир', async () => {
        await actions.save();
        await this.refresh();
      }),
      el('p', { className: 'muted' }, 'Мир сам сохраняется раз в минуту в этом браузере.'),
      el('h3', {}, 'Сохранённые миры'),
      this.slots,
      el('h3', {}, 'Новый мир'),
      el('form', {
        onsubmit: (e: Event) => {
          e.preventDefault();
          actions.create(this.seed.value.trim(), this.settlers.value, this.size);
        },
      },
        el('label', { className: 'field' }, el('span', {}, 'Seed острова'), this.seed),
        el('p', { className: 'muted' }, 'Один и тот же seed того же размера всегда даёт один и тот же остров.'),
        el('div', { className: 'row', role: 'group', 'aria-label': 'Размер острова' }, ...this.bySize),
        el('p', { className: 'muted' }, 'На большом острове уживается больше племён, но телефону он тяжелее.'),
        this.settlers.root,
        el('button', { type: 'submit' }, 'Создать мир'),
      ),
    );
    this.setSize(usual);
  }

  private setSize(size: number): void {
    this.size = size;
    this.bySize.forEach((b, i) => b.setAttribute('aria-pressed', String(sizes[i] === size)));
  }

  setSeed(seed: number): void {
    this.current.textContent = `Seed этого мира: ${seed}`;
  }

  async refresh(): Promise<void> {
    const slots = await this.actions.list();
    if (slots.length === 0) {
      this.slots.replaceChildren(el('li', { className: 'muted' }, 'Пока ничего нет.'));
      return;
    }
    this.slots.replaceChildren(
      ...slots.map((s) => {
        const when = new Date(s.savedAt).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const auto = s.key === 'auto';
        const row = el('li', {}, el('p', {}, `${auto ? 'Автосохранение' : `Мир ${s.seed}`}: год ${s.year}, живых ${s.count}`), el('p', { className: 'muted' }, when));
        const buttons = el('div', { className: 'row' }, button('Загрузить', () => void this.actions.load(s.key)));
        if (!auto) {
          let armed = false;
          const del = button('Удалить', async () => {
            if (!armed) {
              armed = true;
              del.textContent = 'Точно удалить?';
              return;
            }
            await this.actions.remove(s.key);
            await this.refresh();
          });
          buttons.append(del);
        }
        row.append(buttons);
        return row;
      }),
    );
  }
}
