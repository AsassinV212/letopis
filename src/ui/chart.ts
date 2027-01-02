import { el } from './dom.ts';

/** `--line` and `--muted` of the style sheet. */
const GRID = '#2f4757';
const MUTED = '#9ab0bc';

export interface Series {
  name: string;
  color: string;
  values: number[];
}

/** Line chart with a crosshair. One y axis, thin lines, recessive grid. */
export class LineChart {
  readonly root: HTMLElement;
  private readonly canvas = el('canvas');
  private readonly tip = el('div', { className: 'tip', hidden: true });
  private readonly height: number;
  private readonly fixedMax: number | undefined;
  private readonly format: (v: number) => string;
  private years: number[] = [];
  private series: Series[] = [];
  private hover: number | null = null;

  constructor(label: string, height: number, format: (v: number) => string, fixedMax?: number) {
    this.height = height;
    this.format = format;
    this.fixedMax = fixedMax;
    this.canvas.style.height = `${height}px`;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', label);
    this.root = el('div', { className: 'chart' }, this.canvas, this.tip);
    const move = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      this.hover = (e.clientX - r.left) / r.width;
      this.draw();
    };
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerdown', move);
    this.canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.draw();
    });
  }

  set(years: number[], series: Series[]): void {
    this.years = years;
    this.series = series;
    this.draw();
  }

  private draw(): void {
    const width = this.canvas.clientWidth;
    if (width === 0) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = width * dpr;
    this.canvas.height = this.height * dpr;
    const ctx = this.canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const compact = this.height < 80;
    const top = 6;
    const bottom = this.height - (compact ? 4 : 20);
    const last = this.years.length - 1;
    const from = this.years[0] ?? 0;
    const span = Math.max(0.001, (this.years[last] ?? 1) - from);
    const peak = this.fixedMax ?? niceMax(Math.max(1, ...this.series.map((s) => s.values.reduce((a, b) => Math.max(a, b), 0))));
    const X = (i: number) => 2 + ((this.years[i]! - from) / span) * (width - 4);
    const Y = (v: number) => bottom - (v / peak) * (bottom - top);

    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const part of compact ? [0, 1] : [0, 0.5, 1]) {
      const y = Math.round(Y(peak * part)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    ctx.lineWidth = compact ? 1.5 : 2;
    ctx.lineJoin = 'round';
    // More points than pixels only slow the drawing down.
    const step = Math.max(1, Math.floor(this.years.length / width));
    for (const s of this.series) {
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      for (let i = 0; i <= last; i += step) {
        if (i === 0) ctx.moveTo(X(i), Y(s.values[i]!));
        else ctx.lineTo(X(i), Y(s.values[i]!));
      }
      if (last > 0) ctx.lineTo(X(last), Y(s.values[last]!));
      ctx.stroke();
    }

    if (!compact) {
      ctx.fillStyle = MUTED;
      ctx.font = '12px Georgia, serif';
      ctx.fillText(this.format(peak), 2, Y(peak) + 13);
      ctx.fillText(`год ${Math.floor(from)}`, 2, this.height - 4);
      ctx.textAlign = 'right';
      ctx.fillText(`год ${Math.floor(from + span)}`, width - 2, this.height - 4);
    }

    if (this.hover === null || last < 0) {
      this.tip.hidden = true;
      return;
    }
    const year = from + this.hover * span;
    let i = 0;
    while (i < last && this.years[i]! < year) i++;
    ctx.strokeStyle = MUTED;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(i), top);
    ctx.lineTo(X(i), bottom);
    ctx.stroke();
    for (const s of this.series) {
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(X(i), Y(s.values[i]!), 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const lines = this.series.map((s) => (this.series.length > 1 ? `${s.name}: ${this.format(s.values[i]!)}` : this.format(s.values[i]!)));
    this.tip.textContent = [`Год ${Math.floor(this.years[i]!)}`, ...lines].join(compact ? ': ' : '\n');
    this.tip.hidden = false;
    const w = this.tip.offsetWidth;
    this.tip.style.left = `${X(i) + 10 + w > width ? Math.max(0, X(i) - w - 10) : X(i) + 10}px`;
  }
}

function niceMax(v: number): number {
  const base = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m * base >= v) return m * base;
  return 10 * base;
}
