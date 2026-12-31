import { CONFIG } from '../config.ts';
import { hash2 } from '../sim/rng.ts';
import type { Creature } from '../sim/creature.ts';
import type { World } from '../sim/world.ts';
import { Camera } from './camera.ts';
import { bodyLength, drawFigure, drawSketch, type Pose } from './creatures.ts';
import { MapLayer } from './mapLayer.ts';
import { INK } from './palette.ts';
import { drawPersonFigure, drawPersonSketch } from './people.ts';
import { Parchment } from './parchment.ts';

const SKETCH_FROM = 20;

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
  private dpr = 1;
  private frame = 0;
  private darkness = 0;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.camera = new Camera(world.terrain.size);
    this.world = world;
    this.map = this.makeMap();
    this.resize();
    this.camera.fit();
  }

  setWorld(world: World): void {
    this.world = world;
    this.map = this.makeMap();
    this.poses.clear();
    this.selectedId = 0;
    this.camera.fit();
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

  /** Only what stands on charted land is on the map. */
  isSeen(o: { x: number; y: number }): boolean {
    const { knowledge, terrain } = this.world;
    return knowledge.known[Math.floor(o.y) * terrain.size + Math.floor(o.x)] === 1;
  }

  /** `dt` in real seconds, `speed` is the time multiplier (0 when paused). */
  draw(dt: number, speed: number): void {
    const { ctx, camera } = this;
    this.frame++;
    camera.update(dt);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.parchment.draw(ctx, camera);
    this.map.draw(ctx, camera, this.dpr, 7);
    this.drawCarcasses();
    this.drawCreatures(dt, speed);
    this.drawFires();
    this.drawNight(dt, speed);
    this.drawBrush();
  }

  private makeMap(): MapLayer {
    const w = this.world;
    return new MapLayer({ terrain: w.terrain, known: w.knowledge.known, trees: w.plants.trees, herbs: w.plants.herbs });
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
        (c.tribe ? drawPersonSketch : drawSketch)(ctx, c, pose, x, y, length);
      } else {
        ctx.strokeStyle = INK;
        ctx.lineWidth = length < 4 ? 0.5 : length < 8 ? 0.8 : 1.1;
        if (c.tribe) drawPersonFigure(ctx, c, x, y, length);
        else drawFigure(ctx, c, pose, x, y, length);
      }
    }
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
    const { known } = this.world.knowledge;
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
