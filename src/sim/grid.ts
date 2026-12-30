import type { Creature } from './creature.ts';

const CELL = 8;

/** Spatial hash over the square map; rebuilt every tick from the creature list. */
export class Grid {
  private readonly side: number;
  private readonly cells: Creature[][];

  constructor(worldSize: number) {
    this.side = Math.ceil(worldSize / CELL);
    this.cells = Array.from({ length: this.side * this.side }, () => []);
  }

  rebuild(creatures: readonly Creature[]): void {
    for (const cell of this.cells) cell.length = 0;
    for (const c of creatures) this.cells[Math.floor(c.y / CELL) * this.side + Math.floor(c.x / CELL)]!.push(c);
  }

  /** Visits everyone in the cells touched by the circle; the caller checks exact distance. */
  near(x: number, y: number, radius: number, visit: (c: Creature) => void): void {
    const x0 = Math.max(0, Math.floor((x - radius) / CELL));
    const x1 = Math.min(this.side - 1, Math.floor((x + radius) / CELL));
    const y0 = Math.max(0, Math.floor((y - radius) / CELL));
    const y1 = Math.min(this.side - 1, Math.floor((y + radius) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const cell = this.cells[cy * this.side + cx]!;
        for (let i = 0; i < cell.length; i++) visit(cell[i]!);
      }
    }
  }
}
