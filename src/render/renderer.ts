import { CONFIG } from '../config.ts';
import { hash2 } from '../sim/rng.ts';
import type { Creature } from '../sim/creature.ts';
import { thing } from '../sim/things.ts';
import type { World } from '../sim/world.ts';
import type { Knowledge } from '../sim/knowledge.ts';
import { AFAR, drawCreaturesAfar, drawHearthsAfar, drawHousesAfar } from './afar.ts';
import { Borders } from './borders.ts';
import { Camera } from './camera.ts';
import { bodyLength, drawFigure, drawSketch, isHunter, type Pose } from './creatures.ts';
import { USUAL_LAYERS, type Layers } from './layers.ts';
import { MapLayer } from './mapLayer.ts';
import { BRICK, INK, PAPER, ink } from './palette.ts';
import { cloak, drawPersonFigure, drawPersonSketch } from './people.ts';
import { drawHouse } from './houses.ts';
import { Parchment } from './parchment.ts';
import { drawPlaces, type Label } from './places.ts';
import { Marks } from './signs.ts';
import { drawWar } from './war.ts';
import { drawGlow, drawHearth, drawThing } from './things.ts';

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
  /** The settlement the player has chosen. */
  selectedPlace = 0;
  readonly marks = new Marks();
  brush: Brush | null = null;
  private shown: Layers = USUAL_LAYERS;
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
    this.selectedId = this.selectedPlace = 0;
    this.marks.chosen = null;
    this.camera.setWorld(world.terrain.size);
  }

  resize(): void {
    const box = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(box.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(box.height * this.dpr));
    this.camera.resize(box.width, box.height);
  }

  /** The creature under a point of the canvas, with some slack for fingers. Of two as near, the person is meant. */
  pick(sx: number, sy: number): Creature | null {
    let best: Creature | null = null;
    let bestDistance = Infinity;
    for (const c of this.world.creatures) {
      if (!this.isShown(c)) continue;
      const p = this.poses.get(c.id) ?? c;
      const d = Math.hypot(this.camera.toScreenX(p.x) - sx, this.camera.toScreenY(p.y) - sy);
      if (d >= Math.max(14, bodyLength(c, this.camera.scale) * 0.8)) continue;
      const distance = c.tribe ? d : d * 1.6;
      if (distance < bestDistance) {
        best = c;
        bestDistance = distance;
      }
    }
    return best;
  }

  get viewedTribe(): number {
    return this.viewer;
  }

  get layers(): Layers {
    return this.shown;
  }

  set layers(layers: Layers) {
    const turned = layers.trails !== this.shown.trails;
    this.shown = layers;
    if (turned) this.turnMap();
  }

  /** Shows the island as a tribe knows it, or with 0 as the chronicler does. */
  lookAs(tribe: number): void {
    if (tribe === this.viewer) return;
    this.viewer = tribe;
    this.turnMap();
    this.gatherWatchers();
  }

  private turnMap(): void {
    this.former = { map: this.map, left: TURN };
    this.map = this.makeMap(this.map);
  }

  private get chart(): Knowledge {
    return this.world.tribes.get(this.viewer)?.map ?? this.world.knowledge;
  }

  /** Living things and fires are on the map only on charted land, and a tribe has to have them in sight. */
  isSeen(o: { x: number; y: number }): boolean {
    if (!this.isCharted(o)) return false;
    if (!this.viewer) return true;
    return this.watchers.some((w) => (w.x - o.x) ** 2 + (w.y - o.y) ** 2 <= w.vision ** 2);
  }

  /** Seen and not switched off. The chosen one always stays. */
  private isShown(c: Creature): boolean {
    const { animals } = this.shown;
    if (!c.tribe && animals !== 'all' && c.id !== this.selectedId && (animals === 'none' || !isHunter(c))) return false;
    return this.isSeen(c);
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
    this.drawMap(dt, speed);
    this.borders.update(this.viewer);
    if (this.shown.borders) this.borders.draw(ctx, camera);
    this.drawFinds();
    this.drawNotes();
    this.drawCarcasses();
    this.drawHouses();
    this.drawHearths();
    this.drawCreatures(dt, speed);
    this.drawFires();
    if (this.shown.treaties) this.borders.drawTies(ctx, camera, this.viewer);
    this.drawPlaces(this.shown.names ? this.borders.drawNames(ctx, camera) : []);
    if (this.shown.war) drawWar(ctx, camera, this.world, (o) => this.isSeen(o));
    this.drawMarks();
    this.drawNight(dt, speed);
    this.drawGlow();
    this.drawBrush();
  }

  private makeMap(former?: MapLayer): MapLayer {
    const { terrain, plants, paths } = this.world;
    const { known, memory } = this.chart;
    const { wear, stones } = this.shown.trails ? paths : { wear: new Float32Array(paths.wear.length), stones: new Uint8Array(paths.stones.length) };
    return new MapLayer({ terrain, known, memory, trees: plants.trees, herbs: plants.herbs, wear, stones }, former?.coast);
  }

  private drawMap(dt: number, speed: number): void {
    const { ctx, camera, former } = this;
    // A new map has to be there at once, later there is time to touch it up. When years fly by, grass may lag behind.
    const pause = speed > 5 ? 1.5 : 0;
    this.map.draw(ctx, camera, this.dpr, former?.left === TURN ? 150 : 7, pause);
    if (!former) return;
    ctx.globalAlpha = former.left / TURN;
    former.map.draw(ctx, camera, this.dpr, 0);
    ctx.globalAlpha = 1;
    former.left -= Math.max(dt, 0.016);
    if (former.left <= 0) this.former = null;
  }

  private drawCreatures(dt: number, speed: number): void {
    const { ctx, camera } = this;
    if (camera.scale < AFAR) {
      // Nobody can tell a step from here. Up close everyone starts from where they really are.
      this.poses.clear();
      drawCreaturesAfar(ctx, camera, this.world, (c) => this.isShown(c));
      this.drawSelected();
      return;
    }
    const follow = 1 - Math.exp(-dt * 14 * Math.max(1, speed));
    const turn = 1 - Math.exp(-dt * 9);
    const visible: { c: Creature; pose: Pose }[] = [];
    const margin = 60;
    for (const c of this.world.creatures) {
      const cx = camera.toScreenX(c.x);
      const cy = camera.toScreenY(c.y);
      if (cx < -margin || cy < -margin || cx > camera.width + margin || cy > camera.height + margin || !this.isShown(c)) continue;
      let p = this.poses.get(c.id);
      if (!p || p.seen < this.frame - 1) this.poses.set(c.id, (p = this.poseOf(c)));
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
      visible.push({ c, pose: p });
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
      const chosen = c.id === this.selectedId;
      if (chosen) this.drawRing(x, y, length);
      if (length >= SKETCH_FROM) {
        if (c.tribe) drawPersonSketch(ctx, c, this.dyeOf(c), pose, x, y, length);
        else drawSketch(ctx, c, pose, x, y, length, !chosen);
      } else {
        ctx.strokeStyle = INK;
        ctx.lineWidth = length < 4 ? 0.6 : length < 7 ? 1 : 1.1;
        if (c.tribe) drawPersonFigure(ctx, c, this.dyeOf(c), x, y, length);
        else drawFigure(ctx, c, pose, x, y, length, !chosen);
      }
    }
  }

  private poseOf(c: Creature): Pose {
    return { x: c.x, y: c.y, face: c.hx < 0 ? -1 : 1, stride: c.id, moving: 0, seen: 0 };
  }

  /** The one the player has chosen stays a figure among the dots. */
  private drawSelected(): void {
    const c = this.world.byId.get(this.selectedId);
    if (!c || !this.isSeen(c)) return;
    const { ctx, camera } = this;
    const x = camera.toScreenX(c.x);
    const y = camera.toScreenY(c.y);
    const length = bodyLength(c, camera.scale);
    this.drawRing(x, y, length);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    if (c.tribe) drawPersonFigure(ctx, c, this.dyeOf(c), x, y, length);
    else drawFigure(ctx, c, this.poseOf(c), x, y, length, false);
  }

  private dyeOf(c: Creature): string {
    return cloak(this.world.tribes.get(c.tribe)!.dye);
  }

  private drawRing(x: number, y: number, length: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y + length * 0.1, Math.max(13, length * 1.05), Math.max(11, length * 0.85), 0, 0, Math.PI * 2);
    // Pale underneath, or the dashes would be lost among woods and borders.
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = BRICK;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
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
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = cloak(tribe.dye);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      drawThing(ctx, thing(Number(material)), x, y, r * 0.65);
    }
  }

  /** The settlement whose house is under a point of the canvas, 0 if there is none. */
  pickPlace(sx: number, sy: number): number {
    const { camera } = this;
    let place = 0;
    let best = Math.max(12, camera.scale * 1.1);
    for (const h of this.world.houses) {
      const d = Math.hypot(camera.toScreenX(h.x) - sx, camera.toScreenY(h.y) - sy);
      if (!h.place || d >= best || !this.isCharted(h)) continue;
      place = h.place;
      best = d;
    }
    return place;
  }

  private isCharted(o: { x: number; y: number }): boolean {
    return this.chart.known[Math.floor(o.y) * this.world.terrain.size + Math.floor(o.x)]! > 0;
  }

  private drawPlaces(taken: Label[]): void {
    drawPlaces(this.ctx, this.camera, this.world.settlements.filter((s) => s.houses && (this.shown.names || s.id === this.selectedPlace) && this.isCharted(s)), this.selectedPlace, taken);
  }

  /** A tribe remembers only what it had to do with. */
  private drawMarks(): void {
    const { viewer, world } = this;
    this.marks.draw(this.ctx, this.camera, world.chronicle, world.tick, this.shown.marks,
      (e) => (!viewer || e.tribe === viewer || e.other === viewer) && this.isCharted(e),
      (e) => e.kind === 'feud' && world.relations.of(e.tribe, e.other!)?.feud === e.tick);
  }

  private drawHouses(): void {
    const { ctx, camera } = this;
    const s = Math.max(6, camera.scale * 1.7);
    const rows = this.world.houses.filter((h) => {
      if (!this.isCharted(h)) return false;
      const x = camera.toScreenX(h.x);
      const y = camera.toScreenY(h.y);
      return x > -s && y > -s && x < camera.width + s && y < camera.height + s;
    });
    if (camera.scale < AFAR) {
      drawHousesAfar(ctx, camera, rows, s);
      return;
    }
    rows.sort((a, b) => a.y - b.y);
    for (const h of rows) {
      drawHouse(ctx, h, cloak(this.world.tribes.get(h.tribe)!.dye), camera.toScreenX(h.x), camera.toScreenY(h.y + 0.4), s);
    }
  }

  private drawHearths(): void {
    const { ctx, camera } = this;
    const s = Math.max(5, camera.scale * 0.8);
    const afar: number[] = [];
    for (const h of this.world.hearths) {
      if (!this.isSeen(h)) continue;
      const flicker = hash2(Math.floor(h.x * 8), Math.floor(h.y * 8), Math.floor(this.frame / 7));
      const x = camera.toScreenX(h.x);
      const y = camera.toScreenY(h.y);
      if (camera.scale < AFAR) afar.push(x, y, flicker);
      else drawHearth(ctx, x, y, s, flicker, h.hot > 0);
    }
    drawHearthsAfar(ctx, afar, s);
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
      drawGlow(ctx, camera.toScreenX(h.x), camera.toScreenY(h.y), CONFIG.people.hearthReach * camera.scale);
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
    ctx.strokeStyle = ink(0.6);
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
    ctx.strokeStyle = BRICK;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(6, b.radius * camera.scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
