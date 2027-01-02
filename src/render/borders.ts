import { CONFIG } from '../config.ts';
import { Pact, isSigned } from '../sim/diplomacy.ts';
import type { Tribe } from '../sim/tribes.ts';
import type { World } from '../sim/world.ts';
import type { Camera } from './camera.ts';
import { BRICK, INK, PAPER } from './palette.ts';
import { cloak } from './people.ts';
import type { Label } from './places.ts';

/** Tiles between the nodes of the smoothed picture of a territory. */
const STEP = 2;
/** Zoomed in closer than this, in pixels per tile, the names of tribes only get in the way. */
const NAMES_UNTIL = 18;

interface Border {
  tribe: Tribe;
  outline: Path2D;
  /** Where the name goes: the home if the viewer knows it, else the middle of the land. */
  x: number;
  y: number;
}

/** Territories the way old maps show them: a line and a wash of the tribe's dye along its inner side. */
export class Borders {
  private readonly world: World;
  private readonly side: number;
  private list: Border[] = [];
  /** Tribes whose outlines are still to be drawn anew, and those that are done. */
  private waiting: Tribe[] = [];
  private fresh: Border[] = [];
  private drawnAt = -1;
  private drawnFor = -1;

  constructor(world: World) {
    this.world = world;
    this.side = Math.ceil(world.terrain.size / STEP) + 3;
  }

  /** Keeps the outlines fresh. `viewer` is the tribe through whose eyes we look, 0 for the chronicler. */
  update(viewer: number): void {
    const quarter = Math.floor(this.world.tick / (CONFIG.time.ticksPerYear / 4));
    if (quarter !== this.drawnAt || viewer !== this.drawnFor) {
      // The quarterly change may take its time, one tribe a frame. Another pair of eyes needs its map at once.
      const atOnce = viewer !== this.drawnFor;
      if (atOnce || !this.waiting.length) {
        this.drawnAt = quarter;
        this.drawnFor = viewer;
        this.waiting = this.visible(viewer);
        this.fresh = [];
      }
      if (atOnce) while (this.waiting.length) this.trace(viewer);
    }
    if (this.waiting.length) this.trace(viewer);
  }

  draw(ctx: CanvasRenderingContext2D, camera: Camera): void {
    ctx.save();
    ctx.translate(camera.toScreenX(0), camera.toScreenY(0));
    ctx.scale(camera.scale, camera.scale);
    ctx.lineJoin = 'round';
    const pixel = 1 / camera.scale;
    for (const { tribe, outline } of this.list) {
      ctx.save();
      ctx.clip(outline);
      ctx.strokeStyle = cloak(tribe.dye);
      ctx.globalAlpha = 0.3;
      // Close up a wide band would look like a river. Only its inner half is visible.
      ctx.lineWidth = Math.min(14, Math.max(9, 2.2 * camera.scale)) * pixel;
      ctx.stroke(outline);
      ctx.restore();
      ctx.strokeStyle = cloak(tribe.dye);
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.6 * pixel;
      ctx.setLineDash([7 * pixel, 3.5 * pixel]);
      ctx.stroke(outline);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /** Agreements as threads from home to home: signed ones with a seal, words as dots. The chronicler shows only what is signed. */
  drawTies(ctx: CanvasRenderingContext2D, camera: Camera, viewer: number): void {
    if (camera.scale > NAMES_UNTIL) return;
    const spots = new Map(this.list.map((b) => [b.tribe.id, b]));
    ctx.save();
    ctx.lineCap = 'round';
    for (const r of this.world.relations.all.values()) {
      if (!r.pact || (viewer ? r.a !== viewer && r.b !== viewer : !isSigned(r.pact))) continue;
      const from = spots.get(r.a);
      const to = spots.get(r.b);
      if (!from || !to) continue;
      const ax = camera.toScreenX(from.x);
      const ay = camera.toScreenY(from.y);
      const bx = camera.toScreenX(to.x);
      const by = camera.toScreenY(to.y);
      const mx = (ax + bx) / 2 + (by - ay) * 0.12;
      const my = (ay + by) / 2 - (bx - ax) * 0.12;
      const thread = () => {
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(mx, my, bx, by);
        ctx.stroke();
      };
      const signed = isSigned(r.pact);
      ctx.setLineDash(signed ? [] : [1, 6]);
      ctx.strokeStyle = signed ? BRICK : INK;
      ctx.globalAlpha = signed ? 0.75 : 0.6;
      ctx.lineWidth = r.pact === Pact.Alliance ? 3.2 : 1.4;
      thread();
      if (r.pact === Pact.Alliance) {
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 1.2;
        thread();
      }
      if (!signed) continue;
      ctx.globalAlpha = 1;
      ctx.fillStyle = BRICK;
      ctx.beginPath();
      ctx.arc((ax + 2 * mx + bx) / 4, (ay + 2 * my + by) / 4, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Returns where the names are, so that nothing is written over them. */
  drawNames(ctx: CanvasRenderingContext2D, camera: Camera): Label[] {
    const labels: Label[] = [];
    const alpha = Math.min(1, (NAMES_UNTIL - camera.scale) / 4);
    if (alpha <= 0) return labels;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const size = Math.round(Math.min(20, Math.max(13, camera.scale * 2)));
    ctx.font = `italic ${size}px Georgia, 'Times New Roman', serif`;
    for (const { tribe, x, y } of this.list) {
      const sx = camera.toScreenX(x);
      const sy = camera.toScreenY(y);
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 3.5;
      ctx.strokeText(tribe.name, sx, sy);
      ctx.fillStyle = INK;
      ctx.fillText(tribe.name, sx, sy);
      const half = ctx.measureText(tribe.name).width / 2;
      labels.push([sx - half, sy - size * 0.55, sx + half, sy + size * 0.55]);
    }
    ctx.restore();
    return labels;
  }

  private visible(viewer: number): Tribe[] {
    const { tribes } = this.world;
    const eyes = tribes.get(viewer);
    return [...tribes.values()].filter((t) => !t.ended && (!eyes || eyes === t || eyes.met.includes(t.id)));
  }

  /** Draws the outline of the next tribe. When all are done, they take the place of the old ones. */
  private trace(viewer: number): void {
    const tribe = this.waiting.shift()!;
    const border = this.outline(tribe, this.world.tribes.get(viewer));
    if (border) this.fresh.push(border);
    if (!this.waiting.length) this.list = this.fresh;
  }

  private outline(tribe: Tribe, eyes: Tribe | undefined): Border | null {
    const { land, terrain } = this.world;
    const n = this.side;
    let field = new Float32Array(n * n);
    let sx = 0;
    let sy = 0;
    let sum = 0;
    // Node (1, 1) lies on the corner of the map; the empty rim around closes every outline.
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const wx = (x - 1) * STEP;
        const wy = (y - 1) * STEP;
        if (wx >= terrain.size || wy >= terrain.size || land.ownerAt(wx, wy) !== tribe.id) continue;
        if (eyes && !eyes.map.known[wy * terrain.size + wx]) continue;
        field[y * n + x] = 1;
        sx += wx;
        sy += wy;
        sum++;
      }
    }
    if (sum < 4) return null;
    for (let pass = 0; pass < 2; pass++) {
      const next = new Float32Array(n * n);
      for (let y = 1; y < n - 1; y++) {
        for (let x = 1; x < n - 1; x++) {
          const i = y * n + x;
          next[i] = (field[i]! * 4 + (field[i - 1]! + field[i + 1]! + field[i - n]! + field[i + n]!) * 2 +
            field[i - n - 1]! + field[i - n + 1]! + field[i + n - 1]! + field[i + n + 1]!) / 16;
        }
      }
      field = next;
    }
    const { home } = tribe;
    const atHome = home && (!eyes || eyes.map.known[Math.floor(home.y) * terrain.size + Math.floor(home.x)]);
    return { tribe, outline: loops(field, n), x: atHome ? home.x : sx / sum, y: atHome ? home.y : sy / sum };
  }
}

/** Closed smooth outlines around everything above one half, in tiles. */
function loops(field: Float32Array, n: number): Path2D {
  // Every piece of an outline runs from one edge of the grid to the next with the land on its left.
  const next = new Map<number, number>();
  const spot = new Map<number, [number, number]>();
  const cut = (a: number, b: number) => (field[a]! - 0.5) / (field[a]! - field[b]!);
  const edge = (x: number, y: number, down: boolean) => {
    const key = (y * n + x) * 2 + (down ? 1 : 0);
    if (!spot.has(key)) {
      const i = y * n + x;
      const t = cut(i, down ? i + n : i + 1);
      spot.set(key, [(x + (down ? 0 : t) - 1) * STEP, (y + (down ? t : 0) - 1) * STEP]);
    }
    return key;
  };
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const i = y * n + x;
      const corners = [field[i]! > 0.5, field[i + 1]! > 0.5, field[i + n + 1]! > 0.5, field[i + n]! > 0.5];
      const sides = [() => edge(x, y, false), () => edge(x + 1, y, true), () => edge(x, y + 1, false), () => edge(x, y, true)];
      // Walking clockwise, the outline leaves where land begins and comes from where it ends.
      for (let k = 0; k < 4; k++) {
        if (corners[k] || !corners[(k + 1) % 4]) continue;
        let e = (k + 1) % 4;
        while (corners[(e + 1) % 4]) e = (e + 1) % 4;
        next.set(sides[e]!(), sides[k]!());
      }
    }
  }
  const path = new Path2D();
  while (next.size) {
    const points: [number, number][] = [];
    let at = next.keys().next().value!;
    while (next.has(at)) {
      points.push(spot.get(at)!);
      const to = next.get(at)!;
      next.delete(at);
      at = to;
    }
    const middle = (i: number) => {
      const [ax, ay] = points[i % points.length]!;
      const [bx, by] = points[(i + 1) % points.length]!;
      return [(ax + bx) / 2, (ay + by) / 2] as const;
    };
    path.moveTo(...middle(0));
    for (let i = 1; i <= points.length; i++) path.quadraticCurveTo(...points[i % points.length]!, ...middle(i));
    path.closePath();
  }
  return path;
}
