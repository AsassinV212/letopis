/** What someone has learned about the shared island. For now a single common knower exists. */
export class Knowledge {
  readonly size: number;
  readonly known: Uint8Array;
  count = 0;

  constructor(size: number) {
    this.size = size;
    this.known = new Uint8Array(size * size);
  }

  reveal(x: number, y: number, radius: number): void {
    const n = this.size;
    const r2 = radius * radius;
    const y1 = Math.min(n - 1, Math.floor(y + radius));
    const x1 = Math.min(n - 1, Math.floor(x + radius));
    for (let ty = Math.max(0, Math.floor(y - radius)); ty <= y1; ty++) {
      const dy = ty + 0.5 - y;
      for (let tx = Math.max(0, Math.floor(x - radius)); tx <= x1; tx++) {
        const i = ty * n + tx;
        if (this.known[i]) continue;
        const dx = tx + 0.5 - x;
        if (dx * dx + dy * dy > r2) continue;
        this.known[i] = 1;
        this.count++;
      }
    }
  }

  load(known: Uint8Array): void {
    this.known.set(known);
    this.count = 0;
    for (const k of known) this.count += k;
  }
}
