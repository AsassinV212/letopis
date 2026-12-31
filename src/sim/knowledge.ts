/** What somebody has learned about the shared island: a tribe, or the chronicler who hears from all of them. */
export class Knowledge {
  readonly size: number;
  /** Above 0 where the land is charted: quarters of a year until it is forgotten. The chronicler never forgets. */
  readonly known: Uint8Array;
  readonly memory: number;
  count = 0;

  constructor(size: number, memory = 1) {
    this.size = size;
    this.known = new Uint8Array(size * size);
    this.memory = memory;
  }

  reveal(x: number, y: number, radius: number): void {
    const { size: n, known, memory } = this;
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(x - radius));
    const x1 = Math.min(n - 1, Math.floor(x + radius));
    const y1 = Math.min(n - 1, Math.floor(y + radius));
    // Everybody does this at every look around and mostly sees what is charted already.
    for (let ty = Math.max(0, Math.floor(y - radius)); ty <= y1; ty++) {
      const dy = ty + 0.5 - y;
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * n + tx;
        if (known[i]! >= memory) continue;
        const dx = tx + 0.5 - x;
        if (dx * dx + dy * dy <= r2) this.learn(i, memory);
      }
    }
  }

  /** Copies the part of another map around a point, as fresh as it is there. */
  copy(other: Knowledge, x: number, y: number, radius: number): void {
    this.around(x, y, radius, (i) => this.learn(i, other.known[i]!));
  }

  /** Called four times a year by those who can forget. */
  fade(): void {
    for (let i = 0; i < this.known.length; i++) if (this.known[i] && --this.known[i]! === 0) this.count--;
  }

  load(known: Uint8Array): void {
    this.known.set(known);
    this.count = 0;
    for (const k of known) if (k) this.count++;
  }

  private learn(i: number, freshness: number): void {
    const old = this.known[i]!;
    if (freshness <= old) return;
    this.known[i] = freshness;
    if (!old) this.count++;
  }

  private around(x: number, y: number, radius: number, visit: (i: number) => void): void {
    const n = this.size;
    const r2 = radius * radius;
    const y1 = Math.min(n - 1, Math.floor(y + radius));
    const x1 = Math.min(n - 1, Math.floor(x + radius));
    for (let ty = Math.max(0, Math.floor(y - radius)); ty <= y1; ty++) {
      const dy = ty + 0.5 - y;
      for (let tx = Math.max(0, Math.floor(x - radius)); tx <= x1; tx++) {
        const dx = tx + 0.5 - x;
        if (dx * dx + dy * dy <= r2) visit(ty * n + tx);
      }
    }
  }
}
