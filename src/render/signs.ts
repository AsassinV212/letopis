import type { Sign } from '../sim/events.ts';
import type { Entry } from '../sim/mind.ts';
import { CONFIG } from '../config.ts';
import type { Camera } from './camera.ts';
import { BRICK, INK, PAPER } from './palette.ts';

/** An event without a sign of its own gets a plain dot while it is chosen. */
export type Mark = Sign | 'plain';

/** What events are marked with: strokes on a 24 by 24 sheet. The panel shows the same pictures. */
export const SIGNS: Record<Mark, string> = {
  plain: 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  fire: 'M12.5 3c.6 3.8 5 5.7 5 10.5a5.5 5.5 0 0 1-11 0c0-2.3 1-3.7 2.3-5 .2 1.7.9 2.5 1.8 3C10.6 8.5 11.2 5.5 12.5 3z',
  cooking: 'M4 10h16M6 10c0 6 2.5 9 6 9s6-3 6-9M9 6.5v-2M12 6.5V3.5M15 6.5v-2',
  spear: 'M4.5 19.5 15 9M20.5 3.5 18.5 10.5 13.5 5.5z',
  coal: 'M4 19h16M6 19l2.5-5.5 3.5 1 3-3 3.5 7.5M8 9.5V7M12 9V5M16 8V5.5',
  iron: 'M4 7.5h16c0 3-2.5 4.5-5.5 4.5v3.5L17 19H7l2.5-3.5V12C6.5 12 4 10.5 4 7.5z',
  house: 'M4 11.5 12 5l8 6.5M6.5 10v9h11v-9M10.5 19v-5h3v5',
  writing: 'M6 4h12v16H6zM9 11l1.5-3 1.5 3 1.5-3 1.5 3M9 15h6',
  road: 'M9 4 5 20M15 4l4 16M12 5v2.5M12 11v2.5M12 17v2.5',
  settled: 'M3 13l4.5-4 4.5 4v6H3zM12 13l4.5-4 4.5 4v6h-9',
  trade: 'M4 9h14M14.5 5.5 18 9l-3.5 3.5M20 15H6M9.5 11.5 6 15l3.5 3.5',
  word: 'M4 5h16v10h-8l-4 4v-4H4z',
  treaty: 'M18 11V4H6v16h6M9 8h6M9 11.5h3M16 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  alliance: 'M9 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM15 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z',
  forgotten: 'M7 4h10M7 20h10M8 4c0 5.5 8 6 8 16M16 4c0 5.5-8 6-8 16',
  extinct: 'M6 11a6 6 0 0 1 12 0c0 2-.8 3.3-2 4v3.5H8V15c-1.2-.7-2-2-2-4zM9.5 11v1M14.5 11v1M12 18.5V16',
  raid: 'M5 4l11 11M19 4 8 15M13.5 17.5l4-4M6.5 13.5l4 4M16.5 16l3 3.5M7.5 16l-3 3.5',
  feud: 'M5 4l11 11M19 4 8 15M13.5 17.5l4-4M6.5 13.5l4 4M16.5 16l3 3.5M7.5 16l-3 3.5',
  burnt: 'M3.5 20h17M5.5 20v-5l3-2M18.5 20v-5l-2.5-2M12 20c-2.5 0-4-1.7-4-4 0-2 1.5-3 2-5 1.2.8 1.7 1.6 1.8 2.6C13 12 13.2 9 12.5 6c2.5 2 3.8 5 3.8 8.5 0 3.3-1.6 5.5-4.3 5.5z',
  peace: 'M12 21V9M12 15C7.5 15 4.5 12 4.5 7.5 9 7.5 12 10.5 12 15zM12 11c0-4.5 3-7.5 7.5-7.5C19.5 8 16.5 11 12 11zM8 21h8',
  gone: 'M7 20v-9a5 5 0 0 1 10 0v9M4.5 20h15M10 11h4M10 14h4',
};

const PATHS = new Map<Mark, Path2D>();

export function pathOf(mark: Mark): Path2D {
  let path = PATHS.get(mark);
  if (!path) PATHS.set(mark, (path = new Path2D(SIGNS[mark])));
  return path;
}

/** So many of the signs that come again and again are on the map, the latest; what happened for the first time stays for good. */
const RECENT = 24;
const REPEATED: ReadonlySet<Mark> = new Set<Mark>(['forgotten', 'extinct', 'gone', 'feud', 'burnt', 'peace']);
/** The latest events wear a red ring for so many years, an enmity as long as it lasts. */
const FRESH_YEARS = 2;
/** Free space around the edge of the map, in pixels: the time and the icons float there. */
const EDGE = 76;

type Placed = Entry & { x: number; y: number };

/** Pins on the map where something great happened. */
export class Marks {
  /** The event the player has chosen: always there, and when it is out of sight an arrow at the edge tells where. */
  chosen: Entry | null = null;
  private readonly drawn: { entry: Entry; x: number; y: number; r: number }[] = [];

  /** `seen` tells whether the place is on the map of whoever looks. */
  draw(ctx: CanvasRenderingContext2D, camera: Camera, chronicle: readonly Entry[], tick: number, shown: boolean, seen: (e: Placed) => boolean, lasts: (e: Entry) => boolean): void {
    this.drawn.length = 0;
    const { chosen } = this;
    const list = shown ? this.pick(chronicle.filter((e): e is Placed => !!e.sign && e !== chosen && e.x !== undefined && seen(e as Placed))) : [];
    const r = Math.min(12, 7.5 + camera.scale * 0.25);
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const e of list) {
      const spot = this.free(camera.toScreenX(e.x), camera.toScreenY(e.y), r);
      if (!spot || spot.x < -r || spot.y < -r || spot.x > camera.width + r || spot.y > camera.height + r * 2) continue;
      this.drawn.push({ entry: e, ...spot, r });
      pin(ctx, camera.toScreenX(e.x), camera.toScreenY(e.y), spot.x, spot.y, r, e.sign!, tick - e.tick < FRESH_YEARS * CONFIG.time.ticksPerYear || lasts(e));
    }
    if (chosen?.x !== undefined) this.drawChosen(ctx, camera, chosen as Placed, r * 1.3);
    ctx.restore();
  }

  /** The event whose pin is under a point of the canvas. */
  at(x: number, y: number): Entry | null {
    let best: Entry | null = null;
    let bestD = Infinity;
    for (const p of this.drawn) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > p.r + 3 || d >= bestD) continue;
      best = p.entry;
      bestD = d;
    }
    return best;
  }

  private pick(all: Placed[]): Placed[] {
    const repeated = all.filter((e) => REPEATED.has(e.sign!));
    const old = new Set(repeated.slice(0, Math.max(0, repeated.length - RECENT)));
    return all.filter((e) => !old.has(e));
  }

  /** Where the head of a pin goes: over its place, or beside it when another one is there already. */
  private free(x: number, y: number, r: number): { x: number; y: number } | null {
    const up = r * 1.75;
    for (const [dx, dy] of [[0, 0], [2.1, 0], [-2.1, 0], [0, -2.1], [2.1, -2.1], [-2.1, -2.1], [4.2, 0], [-4.2, 0]] as const) {
      const px = x + dx * r;
      const py = y - up + dy * r;
      if (this.drawn.every((p) => Math.hypot(p.x - px, p.y - py) >= r * 2)) return { x: px, y: py };
    }
    return null;
  }

  private drawChosen(ctx: CanvasRenderingContext2D, camera: Camera, e: Placed, r: number): void {
    const x = camera.toScreenX(e.x);
    const y = camera.toScreenY(e.y);
    const mark = e.sign ?? 'plain';
    const { freeWidth: width, freeHeight: height } = camera;
    if (x > r && y > EDGE && x < width - r && y < height) {
      pin(ctx, x, y, x, y - r * 1.75, r, mark, true);
      return;
    }
    // Out of sight: the sign waits at the edge, with an arrow towards its place.
    const cx = Math.min(width - EDGE, Math.max(EDGE, x));
    const cy = Math.min(height - r * 2.2, Math.max(EDGE + r, y));
    const way = Math.atan2(y - cy, x - cx);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(way);
    ctx.fillStyle = BRICK;
    ctx.beginPath();
    ctx.moveTo(r * 1.95, 0);
    ctx.lineTo(r * 1.2, r * 0.6);
    ctx.lineTo(r * 1.2, -r * 0.6);
    ctx.fill();
    ctx.restore();
    head(ctx, cx, cy, r, mark, true);
  }
}

/** A pin with its point at (x, y) and its head at (hx, hy). */
function pin(ctx: CanvasRenderingContext2D, x: number, y: number, hx: number, hy: number, r: number, mark: Mark, fresh: boolean): void {
  ctx.strokeStyle = INK;
  ctx.fillStyle = PAPER;
  ctx.lineWidth = 1.2;
  const dx = x - hx;
  const dy = y - hy;
  const d = Math.hypot(dx, dy);
  const nx = (-dy / d) * r * 0.45;
  const ny = (dx / d) * r * 0.45;
  ctx.beginPath();
  ctx.moveTo(hx + nx, hy + ny);
  ctx.lineTo(x, y);
  ctx.lineTo(hx - nx, hy - ny);
  ctx.fill();
  ctx.stroke();
  head(ctx, hx, hy, r, mark, fresh);
}

function head(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, mark: Mark, fresh: boolean): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.strokeStyle = fresh ? BRICK : INK;
  ctx.lineWidth = fresh ? 2.2 : 1.2;
  ctx.stroke();
  const size = (r * 1.45) / 24;
  ctx.save();
  ctx.translate(x - 12 * size, y - 12 * size);
  ctx.scale(size, size);
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.min(2.6, 1.15 / size);
  ctx.stroke(pathOf(mark));
  ctx.restore();
}
