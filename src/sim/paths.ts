import { CONFIG } from '../config.ts';

const W = CONFIG.paths;

/** The ground remembers feet. Where many walk the same way it becomes a trail, and trails are easier to walk. */
export class Paths {
  readonly size: number;
  /** How worn the ground of every tile is. */
  readonly wear: Float32Array;
  /** Quarters of a year that laid stones will hold without being walked on; 0 where there are none. */
  readonly stones: Uint8Array;

  constructor(size: number) {
    this.size = size;
    this.wear = new Float32Array(size * size);
    this.stones = new Uint8Array(size * size);
  }

  /** Somebody steps onto a tile. */
  tread(i: number): void {
    this.wear[i]!++;
  }

  /** How well one walks here: 0 for untouched ground, 1 for a trail as good as they get, more on stones. */
  ease(i: number): number {
    const worn = Math.min(1, this.wear[i]! / W.full);
    return this.stones[i] ? 1 + W.stoneEase : worn;
  }

  isTrail(i: number): boolean {
    return this.wear[i]! >= W.trail || this.stones[i]! > 0;
  }

  pave(i: number): void {
    this.stones[i] = W.stoneYears * 4;
  }

  /** The most worn bare tile around a point that is worth paving, or -1. Where a road has been begun, less wear will do to carry it on. */
  busiest(x: number, y: number, reach: number): number {
    const { size: n, wear, stones } = this;
    let best = -1;
    let most = 0;
    const y1 = Math.min(n - 1, Math.floor(y + reach));
    const x1 = Math.min(n - 1, Math.floor(x + reach));
    for (let ty = Math.max(0, Math.floor(y - reach)); ty <= y1; ty++) {
      for (let tx = Math.max(0, Math.floor(x - reach)); tx <= x1; tx++) {
        const i = ty * n + tx;
        if (wear[i]! <= most || stones[i] || wear[i]! < W.trail) continue;
        if (wear[i]! < W.paveFrom && !this.isRoadEnd(tx, ty)) continue;
        best = i;
        most = wear[i]!;
      }
    }
    return best;
  }

  /** Next to the end of a paved stretch, not beside its middle. */
  private isRoadEnd(x: number, y: number): boolean {
    const { size: n, stones } = this;
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < n && y + dy < n && stones[(y + dy) * n + x + dx]) count++;
    }
    return count === 1;
  }

  /** Called four times a year: grass comes back where nobody walks, and later it covers the stones as well. */
  fade(): void {
    const { wear, stones } = this;
    for (let i = 0; i < wear.length; i++) {
      if (stones[i]) stones[i] = wear[i]! >= W.trail ? W.stoneYears * 4 : stones[i]! - 1;
      if (!wear[i]) continue;
      wear[i]! *= W.memory;
      if (wear[i]! < 0.5) wear[i] = 0;
    }
  }
}
