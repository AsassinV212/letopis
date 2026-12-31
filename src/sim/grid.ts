const CELL = 8;

/** Spatial index over the square map; rebuilt every tick from the list of its items. */
export class Grid<T extends { x: number; y: number }> {
  private readonly side: number;
  /** Items sorted by cell; those of cell i are at start[i] to start[i + 1]. */
  private readonly start: Int32Array;
  private readonly next: Int32Array;
  private cells = new Int32Array(256);
  private items: T[] = [];

  constructor(worldSize: number) {
    this.side = Math.ceil(worldSize / CELL);
    this.start = new Int32Array(this.side * this.side + 1);
    this.next = new Int32Array(this.side * this.side);
  }

  rebuild(items: readonly T[]): void {
    const { start, next, side } = this;
    const count = items.length;
    if (this.cells.length < count) this.cells = new Int32Array(count * 2);
    const { cells } = this;
    start.fill(0);
    for (let i = 0; i < count; i++) {
      const c = items[i]!;
      const cell = Math.floor(c.y / CELL) * side + Math.floor(c.x / CELL);
      cells[i] = cell;
      start[cell + 1]!++;
    }
    for (let i = 0; i < next.length; i++) {
      next[i] = start[i]!;
      start[i + 1]! += start[i]!;
    }
    this.items.length = count;
    for (let i = 0; i < count; i++) this.items[next[cells[i]!]!++] = items[i]!;
  }

  /** Fills `out` with everyone within the circle, the same order as `near`, and returns how many there are. */
  within(x: number, y: number, radius: number, out: T[]): number {
    const { side, start, items } = this;
    const x0 = Math.max(0, Math.floor((x - radius) / CELL));
    const x1 = Math.min(side - 1, Math.floor((x + radius) / CELL));
    const y0 = Math.max(0, Math.floor((y - radius) / CELL));
    const y1 = Math.min(side - 1, Math.floor((y + radius) / CELL));
    const reach = radius * radius;
    let count = 0;
    for (let cy = y0; cy <= y1; cy++) {
      const end = start[cy * side + x1 + 1]!;
      for (let i = start[cy * side + x0]!; i < end; i++) {
        const o = items[i]!;
        const dx = o.x - x;
        const dy = o.y - y;
        if (dx * dx + dy * dy <= reach) out[count++] = o;
      }
    }
    return count;
  }

  /** Fills `out` with everyone in the cells touched by the circle, near or not, and returns how many there are. */
  around(x: number, y: number, radius: number, out: T[]): number {
    const { side, start, items } = this;
    const x0 = Math.max(0, Math.floor((x - radius) / CELL));
    const x1 = Math.min(side - 1, Math.floor((x + radius) / CELL));
    const y0 = Math.max(0, Math.floor((y - radius) / CELL));
    const y1 = Math.min(side - 1, Math.floor((y + radius) / CELL));
    let count = 0;
    for (let cy = y0; cy <= y1; cy++) {
      const end = start[cy * side + x1 + 1]!;
      for (let i = start[cy * side + x0]!; i < end; i++) out[count++] = items[i]!;
    }
    return count;
  }

  /** Visits everyone in the cells touched by the circle; the caller checks exact distance. */
  near(x: number, y: number, radius: number, visit: (item: T) => void): void {
    const { side, start, items } = this;
    const x0 = Math.max(0, Math.floor((x - radius) / CELL));
    const x1 = Math.min(side - 1, Math.floor((x + radius) / CELL));
    const y0 = Math.max(0, Math.floor((y - radius) / CELL));
    const y1 = Math.min(side - 1, Math.floor((y + radius) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      const end = start[cy * side + x1 + 1]!;
      for (let i = start[cy * side + x0]!; i < end; i++) visit(items[i]!);
    }
  }
}
