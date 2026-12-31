/** Maps world tiles to CSS pixels. */
export class Camera {
  x: number;
  y: number;
  /** CSS pixels per tile. */
  scale = 6;
  width = 1;
  height = 1;
  private worldSize: number;
  private flight: { x: number; y: number; scale: number } | null = null;

  constructor(worldSize: number) {
    this.worldSize = worldSize;
    this.x = worldSize / 2;
    this.y = worldSize / 2;
  }

  get minScale(): number {
    return (Math.min(this.width, this.height) / this.worldSize) * 0.9;
  }

  readonly maxScale = 110;

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.clamp();
  }

  setWorld(size: number): void {
    this.worldSize = size;
    this.flight = null;
    this.fit();
  }

  /** Shows the whole island. */
  fit(): void {
    this.x = this.y = this.worldSize / 2;
    this.scale = Math.min(this.width, this.height) / this.worldSize;
  }

  toScreenX(x: number): number {
    return (x - this.x) * this.scale + this.width / 2;
  }

  toScreenY(y: number): number {
    return (y - this.y) * this.scale + this.height / 2;
  }

  toWorldX(sx: number): number {
    return (sx - this.width / 2) / this.scale + this.x;
  }

  toWorldY(sy: number): number {
    return (sy - this.height / 2) / this.scale + this.y;
  }

  pan(dx: number, dy: number): void {
    this.flight = null;
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.clamp();
  }

  /** Zooms while keeping the point under the cursor or fingers in place. */
  zoomAt(sx: number, sy: number, factor: number): void {
    this.flight = null;
    const wx = this.toWorldX(sx);
    const wy = this.toWorldY(sy);
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    this.x = wx - (sx - this.width / 2) / this.scale;
    this.y = wy - (sy - this.height / 2) / this.scale;
    this.clamp();
  }

  flyTo(x: number, y: number, scale = this.scale): void {
    this.flight = { x, y, scale };
  }

  update(dt: number): void {
    const f = this.flight;
    if (!f) return;
    const k = 1 - Math.exp(-dt * 6);
    this.x += (f.x - this.x) * k;
    this.y += (f.y - this.y) * k;
    this.scale *= Math.pow(f.scale / this.scale, k);
    if (Math.abs(f.x - this.x) + Math.abs(f.y - this.y) < 0.02 && Math.abs(f.scale / this.scale - 1) < 0.01) {
      this.flight = null;
    }
  }

  private clamp(): void {
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
    this.x = Math.min(this.worldSize, Math.max(0, this.x));
    this.y = Math.min(this.worldSize, Math.max(0, this.y));
  }
}
