import { CONFIG } from '../config.ts';
import { hash2 } from '../sim/rng.ts';
import type { Creature } from '../sim/creature.ts';
import { thing } from '../sim/things.ts';
import type { World } from '../sim/world.ts';
import type { Knowledge } from '../sim/knowledge.ts';
import { Borders } from './borders.ts';
import { Camera } from './camera.ts';
import { bodyLength, drawFigure, drawSketch, type Pose } from './creatures.ts';
import { MapLayer } from './mapLayer.ts';
import { INK } from './palette.ts';
import { cloak, drawPersonFigure, drawPersonSketch } from './people.ts';
import { drawHouse } from './houses.ts';
import { Parchment } from './parchment.ts';
import { drawHearth, drawThing } from './things.ts';

const SKETCH_FROM = 20;
/** Pixels per tile from which things on the ground are drawn. */
const FINDS_FROM = 11;
/** Seconds it takes one map to give way to another. */
const TURN = 0.35;

/** Circle under the pointer while a god-mode tool is chosen. */
export interface Brush {
  x: number;
  y: number;
  radius: number;
}

export class Renderer {
  readonly camera: Camera;
  readonly canvas: HTMLCanvasElement;
  selectedId = 0;
  brush: Brush | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly parchment = new Parchment();
  private readonly poses = new Map<number, Pose>();
  private world: World;
  private map: MapLayer;
  private borders: Borders;
  /** Tribe through whose eyes the island is shown, 0 for the chronicler who knows everything. */
  private viewer = 0;
  private watchers: Creature[] = [];
  /** The map shown before, while it fades out. */
  private former: { map: MapLayer; left: number } | null = null;
  private dpr = 1;
  private frame = 0;
  private darkness = 0;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.camera = new Camera(world.terrain.size);
    this.world = world;
    this.map = this.makeMap();
    this.borders = new Borders(world);
    this.resize();
    this.camera.fit();
  }

  setWorld(world: World): void {
    this.world = world;
    this.viewer = 0;
    this.former = null;
    this.watchers = [];
    this.map = this.makeMap();
    this.borders = new Borders(world);
    this.poses.clear();
    this.selectedId = 0;
    this.camera.setWorld(world.terrain.size);
  }

  resize(): void {
    const box = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(box.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(box.height * this.dpr));
    this.camera.resize(box.width, box.height);
  }

  /** The creature under a point of the canvas, with some slack for fingers. */
  pick(sx: number, sy: number): Creature | null {
    let best: Creature | null = null;
    let bestDistance = Infinity;
    for (const c of this.world.creatures) {
      if (!this.isSeen(c)) continue;
      const p = this.poses.get(c.id) ?? c;
      const d = Math.hypot(this.camera.toScreenX(p.x) - sx, this.camera.toScreenY(p.y) - sy);
      if (d < Math.max(14, bodyLength(c, this.camera.scale) * 0.8) && d < bestDistance) {
        best = c;
        bestDistance = d;
      }
    }
    return best;
  }

  get viewedTribe(): number {
    return this.viewer;
  }

  /** Shows the island as a tribe knows it, or with 0 as the chronicler does. */
  lookAs(tribe: number): void {
    if (tribe === this.viewer) return;
    this.viewer = tribe;
    this.former = { map: this.map, left: TURN };
    this.map = this.makeMap(this.map);
    this.gatherWatchers();
  }

  private get chart(): Knowledge {
    return this.world.tribes.get(this.viewer)?.map ?? this.world.knowledge;
  }

  /** Living things and fires are on the map only on charted land, and a tribe has to have them in sight. */
  isSeen(o: { x: number; y: number }): boolean {
    if (!this.chart.known[Math.floor(o.y) * this.world.terrain.size + Math.floor(o.x)]) return false;
    if (!this.viewer) return true;
    return this.watchers.some((w) => (w.x - o.x) ** 2 + (w.y - o.y) ** 2 <= w.vision ** 2);
  }

  private gatherWatchers(): void {
    this.watchers = this.viewer ? this.world.creatures.filter((c) => c.tribe === this.viewer) : [];
  }

  /** `dt` in real seconds, `speed` is the time multiplier (0 when paused). */
  draw(dt: number, speed: number): void {
    const { ctx, camera } = this;
    this.frame++;
    camera.update(dt);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.parchment.draw(ctx, camera);
    this.gatherWatchers();
    this.drawMap(dt);
    this.borders.draw(ctx, camera, this.viewer);
    this.drawFinds();
    this.drawNotes();
    this.drawCarcasses();
    this.drawHouses();
    this.drawHearths();
    this.drawCreatures(dt, speed);
    this.drawFires();
    this.borders.drawTies(ctx, camera, this.viewer);
    this.borders.drawNames(ctx, camera);
    this.drawNight(dt, speed);
    this.drawGlow();
    this.drawBrush();
  }

  private makeMap(former?: MapLayer): MapLayer {
    const { terrain, plants } = this.world;
    const { known, memory } = this.chart;
    return new MapLayer({ terrain, known, memory, trees: plants.trees, herbs: plants.herbs }, former?.coast);
  }

  private drawMap(dt: number): void {
    const { ctx, camera, former } = this;
    // A new map has to be there at once, later there is time to touch it up.
    this.map.draw(ctx, camera, this.dpr, former?.left === TURN ? 150 : 7);
    if (!former) return;
    ctx.globalAlpha = former.left / TURN;
    former.map.draw(ctx, camera, this.dpr, 0);
    ctx.globalAlpha = 1;
    former.left -= Math.max(dt, 0.016);
    if (former.left <= 0) this.former = null;
  }

  private drawCreatures(dt: number, speed: number): void {
    const { ctx, camera } = this;
    const follow = 1 - Math.exp(-dt * 14 * Math.max(1, speed));
    const turn = 1 - Math.exp(-dt * 9);
    const visible: { c: Creature; pose: Pose }[] = [];
    const margin = 60;
    for (const c of this.world.creatures) {
      let p = this.poses.get(c.id);
      if (!p) this.poses.set(c.id, (p = { x: c.x, y: c.y, face: c.hx < 0 ? -1 : 1, stride: c.id, moving: 0, seen: 0 }));
      p.seen = this.frame;
      const dx = (c.x - p.x) * follow;
      const dy = (c.y - p.y) * follow;
      p.x += dx;
      p.y += dy;
      const moved = Math.sqrt(dx * dx + dy * dy);
      p.stride += Math.min(0.5, (moved * 9) / c.size);
      const walking = dt > 0 && moved / dt > 0.15 ? 1 : 0;
      p.moving += (walking - p.moving) * turn;
      if (walking && Math.abs(c.hx) > 0.15) p.face += (Math.sign(c.hx) - p.face) * turn;
      const sx = camera.toScreenX(p.x);
      const sy = camera.toScreenY(p.y);
      if (this.isSeen(c) && sx > -margin && sy > -margin && sx < camera.width + margin && sy < camera.height + margin) visible.push({ c, pose: p });
    }
    if (this.frame % 120 === 0) {
      for (const [id, p] of this.poses) if (p.seen !== this.frame) this.poses.delete(id);
    }

    visible.sort((a, b) => a.pose.y - b.pose.y);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    for (const { c, pose } of visible) {
      const x = camera.toScreenX(pose.x);
      const y = camera.toScreenY(pose.y);
      const length = bodyLength(c, camera.scale);
      if (c.id === this.selectedId) this.drawRing(x, y, length);
      if (length >= SKETCH_FROM) {
        if (c.tribe) drawPersonSketch(ctx, c, this.dyeOf(c), pose, x, y, length);
        else drawSketch(ctx, c, pose, x, y, length);
      } else {
        ctx.strokeStyle = INK;
        ctx.lineWidth = length < 4 ? 0.5 : length < 8 ? 0.8 : 1.1;
        if (c.tribe) drawPersonFigure(ctx, c, this.dyeOf(c), x, y, length);
        else drawFigure(ctx, c, pose, x, y, length);
      }
    }
  }

  private dyeOf(c: Creature): string {
    return cloak(this.world.tribes.get(c.tribe)!.dye);
  }

  private drawRing(x: number, y: number, length: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = '#9c4a32';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(x, y + length * 0.1, Math.max(13, length * 1.05), Math.max(11, length * 0.85), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Berries, mushrooms and stones lying about, once one looks closely enough. */
  private drawFinds(): void {
    const { ctx, camera } = this;
    if (camera.scale < FINDS_FROM) return;
    const { terrain, finds, tick } = this.world;
    const { known } = this.chart;
    const n = terrain.size;
    const x1 = Math.min(n - 1, Math.floor(camera.toWorldX(camera.width)));
    const y1 = Math.min(n - 1, Math.floor(camera.toWorldY(camera.height)));
    const r = Math.min(11, camera.scale * 0.2);
    for (let y = Math.max(0, Math.floor(camera.toWorldY(0))); y <= y1; y++) {
      for (let x = Math.max(0, Math.floor(camera.toWorldX(0))); x <= x1; x++) {
        const i = y * n + x;
        if (!finds.kind[i] || !known[i]) continue;
        const m = finds.at(i, tick);
        if (m >= 0) drawThing(ctx, thing(m), camera.toScreenX(x + 0.5), camera.toScreenY(y + 0.5), r);
      }
    }
  }

  /** What the tribe has marked on its map: the place to go for each thing. */
  private drawNotes(): void {
    const tribe = this.world.tribes.get(this.viewer);
    if (!tribe) return;
    const { ctx, camera } = this;
    const n = this.world.terrain.size;
    const r = Math.min(11, Math.max(6.5, camera.scale * 2));
    for (const [material, tile] of Object.entries(tribe.places)) {
      const x = camera.toScreenX((tile % n) + 0.5);
      const y = camera.toScreenY(Math.floor(tile / n) + 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(234,217,181,0.85)';
      ctx.fill();
      ctx.strokeStyle = cloak(tribe.dye);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      drawThing(ctx, thing(Number(material)), x, y, r * 0.65);
    }
  }

  private drawHouses(): void {
    const { ctx, camera } = this;
    const s = Math.max(6, camera.scale * 1.7);
    const { known } = this.chart;
    const n = this.world.terrain.size;
    const rows = this.world.houses.filter((h) => {
      if (!known[Math.floor(h.y) * n + Math.floor(h.x)]) return false;
      const x = camera.toScreenX(h.x);
      const y = camera.toScreenY(h.y);
      return x > -s && y > -s && x < camera.width + s && y < camera.height + s;
    });
    rows.sort((a, b) => a.y - b.y);
    for (const h of rows) {
      drawHouse(ctx, h, cloak(this.world.tribes.get(h.tribe)!.dye), camera.toScreenX(h.x), camera.toScreenY(h.y + 0.4), s);
    }
  }

  private drawHearths(): void {
    const { ctx, camera } = this;
    const s = Math.max(5, camera.scale * 0.8);
    for (const h of this.world.hearths) {
      if (!this.isSeen(h)) continue;
      const flicker = hash2(Math.floor(h.x * 8), Math.floor(h.y * 8), Math.floor(this.frame / 7));
      drawHearth(ctx, camera.toScreenX(h.x), camera.toScreenY(h.y), s, flicker, h.hot > 0);
    }
  }

  /** Fires shine through the night. */
  private drawGlow(): void {
    if (this.darkness < 0.05 || !this.world.hearths.length) return;
    const { ctx, camera } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = this.darkness;
    for (const h of this.world.hearths) {
      if (!this.isSeen(h)) continue;
      const x = camera.toScreenX(h.x);
      const y = camera.toScreenY(h.y);
      const r = CONFIG.people.hearthReach * camera.scale;
      const light = ctx.createRadialGradient(x, y, 0, x, y, r);
      light.addColorStop(0, '#ffd58a');
      light.addColorStop(1, 'rgba(255,190,110,0)');
      ctx.fillStyle = light;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  /** Bones: two crossed strokes and a rib or two. */
  private drawCarcasses(): void {
    const { ctx, camera } = this;
    if (camera.scale < 9) return;
    ctx.beginPath();
    for (const k of this.world.carcasses) {
      if (!this.isSeen(k)) continue;
      const x = camera.toScreenX(k.x);
      const y = camera.toScreenY(k.y);
      if (x < 0 || y < 0 || x > camera.width || y > camera.height) continue;
      const r = Math.min(12, camera.scale * 0.16);
      ctx.moveTo(x - r, y - r * 0.6);
      ctx.lineTo(x + r, y + r * 0.6);
      ctx.moveTo(x - r, y + r * 0.6);
      ctx.lineTo(x + r, y - r * 0.6);
    }
    ctx.strokeStyle = 'rgba(59,38,22,0.6)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  private drawFires(): void {
    const { ctx, camera } = this;
    const n = this.world.terrain.size;
    const { known } = this.chart;
    const s = Math.max(3, camera.scale);
    for (const i of this.world.plants.fires) {
      if (!known[i]) continue;
      const tx = i % n;
      const ty = Math.floor(i / n);
      const x = camera.toScreenX(tx + 0.5);
      const y = camera.toScreenY(ty + 1);
      if (x < -s || y < -s || x > camera.width + s || y > camera.height + s) continue;
      const lick = 0.7 + 0.5 * hash2(tx, ty, Math.floor(this.frame / 6));
      ctx.beginPath();
      ctx.moveTo(x - s * 0.4, y);
      ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.5, x + s * (lick - 0.95) * 0.4, y - s * 1.1 * lick);
      ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.4, x + s * 0.4, y);
      ctx.fillStyle = 'rgba(190,84,42,0.8)';
      ctx.fill();
      ctx.strokeStyle = '#7c2f1c';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawNight(dt: number, speed: number): void {
    const { ticksPerDay } = CONFIG.time;
    const t = (this.world.tick % ticksPerDay) / ticksPerDay;
    // Matches Climate: night starts at 0.62 of the day. Dusk and dawn are blended.
    const ramp = (a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
    let target = t < 0.1 ? 1 - ramp(0, 0.08) : ramp(0.56, 0.68);
    // At high speed days flash by, so keep the contrast low.
    if (speed > 5) target *= 0.35;
    this.darkness += (target - this.darkness) * (1 - Math.exp(-dt * 5));
    if (this.darkness < 0.01) return;
    const { ctx, camera } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = this.darkness * 0.72;
    ctx.fillStyle = '#4a5270';
    ctx.fillRect(0, 0, camera.width, camera.height);
    ctx.restore();
  }

  private drawBrush(): void {
    const b = this.brush;
    if (!b) return;
    const { ctx, camera } = this;
    ctx.save();
    ctx.strokeStyle = '#9c4a32';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(6, b.radius * camera.scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
