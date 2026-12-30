type Child = Node | string;

/** Tiny element builder: el('button', { type: 'button' }, 'Text'). */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value as EventListener);
    else if (key in node && key !== 'role') (node as unknown as Record<string, unknown>)[key] = value;
    else node.setAttribute(key, String(value));
  }
  node.append(...children);
  return node;
}

export function button(text: string, onclick: () => void): HTMLButtonElement {
  return el('button', { type: 'button', onclick }, text);
}

/** Avoids needless layout work for values refreshed several times a second. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function meter(label: string): { root: HTMLElement; set(v: number): void } {
  const fill = el('i');
  const value = el('span');
  const root = el('div', { className: 'meter' }, el('span', {}, label), el('b', {}, fill), value);
  return {
    root,
    set(v) {
      const percent = Math.round(Math.min(1, Math.max(0, v)) * 100);
      fill.style.width = `${percent}%`;
      setText(value, String(percent));
    },
  };
}

/** 1 год, 2 года, 5 лет. */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}
