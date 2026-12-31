import { CONFIG } from '../config.ts';
import { INK } from './palette.ts';

const W = CONFIG.paths;

/** 1: trodden grass, 2: a trail, 3: a road, 4: a road laid with stones. */
export function roadLevel(wear: number, stones: number): number {
  return stones ? 4 : wear >= W.full ? 3 : wear >= W.trail ? 2 : wear >= W.trail * 0.6 ? 1 : 0;
}

/** Steps to the eight neighbours; opposite ones are four apart. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
/** A trail stands out against the ground on both sides of it, by this share of its wear. */
const CREST = 0.86;

/** The network of trails as one sees it: lines along the crests of wear, not every trodden tile. */
export class RoadLines {
  private readonly n: number;
  private readonly wear: Float32Array;
  private readonly stones: Uint8Array;

  constructor(n: number, wear: Float32Array, stones: Uint8Array) {
    this.n = n;
    this.wear = wear;
    this.stones = stones;
  }

  level(i: number): number {
    return roadLevel(this.wear[i]!, this.stones[i]!);
  }

  private at(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.n || y >= this.n ? 0 : this.wear[y * this.n + x]!;
  }

  private isCrest(x: number, y: number): boolean {
    const own = this.at(x, y) * CREST;
    for (let k = 0; k < 4; k++) if (this.at(x + DX[k]!, y + DY[k]!) < own && this.at(x - DX[k]!, y - DY[k]!) < own) return true;
    return false;
  }

  /** Where exactly the line runs through a tile: drawn towards its trodden neighbours. */
  private spot(x: number, y: number): [number, number] {
    let sx = 0;
    let sy = 0;
    let sum = this.at(x, y);
    for (let k = 0; k < 8; k++) {
      const w = this.at(x + DX[k]!, y + DY[k]!);
      sx += DX[k]! * w;
      sy += DY[k]! * w;
      sum += w;
    }
    return [x + 0.5 + (sx / sum) * 0.9, y + 0.5 + (sy / sum) * 0.9];
  }

  /** Calls `line` for every stretch from a tile to the one the trail goes on to, to both sides. */
  private trace(x: number, y: number, line: (level: number, ax: number, ay: number, bx: number, by: number) => void): void {
    const own = this.level(y * this.n + x);
    if (own < 2 || !this.isCrest(x, y)) return;
    const [ax, ay] = this.spot(x, y);
    let first = -1;
    for (let side = 0; side < 2; side++) {
      let best = -1;
      let most = W.trail * 0.8;
      for (let k = 0; k < 8; k++) {
        // The second stretch leads away from the first.
        const turn = Math.abs(((k - first + 12) % 8) - 4);
        if (side && turn > 1) continue;
        const w = this.at(x + DX[k]!, y + DY[k]!);
        if (w <= most) continue;
        best = k;
        most = w;
      }
      if (best < 0) return;
      if (!side) first = best;
      const bx = x + DX[best]!;
      const by = y + DY[best]!;
      line(Math.max(2, Math.min(own, this.level(by * this.n + bx))), ax, ay, ...this.spot(bx, by));
    }
  }

  /** `tiles` visits the tiles to draw, `detail` is pixels per tile. */
  paint(ctx: CanvasRenderingContext2D, detail: number, tiles: (visit: (x: number, y: number) => void) => void): void {
    const trails = new Path2D();
    const roads = new Path2D();
    const paved = new Path2D();
    const joints = new Path2D();
    let any = 0;
    tiles((x, y) => this.trace(x, y, (level, ax, ay, bx, by) => {
      const path = level === 2 ? trails : roads;
      any |= level === 2 ? 1 : 2;
      path.moveTo(ax, ay);
      path.lineTo(bx, by);
      if (level < 4) return;
      any |= 4;
      paved.moveTo(ax, ay);
      paved.lineTo(bx, by);
      // Joints between the stones, across the road.
      const px = (ay - by) * 0.13;
      const py = (bx - ax) * 0.13;
      for (const t of [0.2, 0.5, 0.8]) {
        const mx = ax + (bx - ax) * t;
        const my = ay + (by - ay) * t;
        joints.moveTo(mx - px, my - py);
        joints.lineTo(mx + px, my + py);
      }
    }));
    if (!any) return;
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    const far = detail < 16;
    if (any & 1) {
      ctx.strokeStyle = far ? 'rgba(104,58,28,0.95)' : 'rgba(96,60,32,0.85)';
      ctx.lineWidth = far ? 0.27 : 0.1;
      ctx.setLineDash(far ? [0.6, 0.55] : [0.34, 0.3]);
      ctx.stroke(trails);
      ctx.setLineDash([]);
    }
    if (any & 2) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = far ? 0.72 : 0.4;
      ctx.stroke(roads);
      ctx.strokeStyle = far ? '#efdcae' : '#dcc291';
      ctx.lineWidth = far ? 0.38 : 0.28;
      ctx.stroke(roads);
    }
    if (any & 4) {
      ctx.strokeStyle = '#b5aa9a';
      ctx.stroke(paved);
      if (!far) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(0.035, 0.8 / detail);
        ctx.stroke(joints);
      }
    }
    ctx.restore();
  }
}
