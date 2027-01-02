import { hash2 } from '../sim/rng.ts';
import { Biome, type Terrain } from '../sim/terrain.ts';
import type { Camera } from './camera.ts';
import { buildCoast, type Coast, type Segments } from './contours.ts';
import {
  BEACH_RGB, CROWN, EARTH_RGB, FOREST_RGB, INK, MEADOW_RGB, MOUNTAIN_RGB, SEA_RGB, ink, seaInk,
} from './palette.ts';
import { RoadLines, roadLevel } from './roads.ts';

const CHUNK = 16;
/** Tiles drawn beyond a chunk so that features crossing its edge join up. */
const MARGIN = 3;
/** Available resolutions, device pixels per tile. */
const DETAIL = [8, 16, 32, 64];
const MAX_CACHED_PIXELS = 40_000_000;

/** What the map needs to know about the living world. */
export interface MapSource {
  terrain: Terrain;
  /** Above 0 where the land is charted, up to `memory` where it is fresh in memory. */
  known: Uint8Array;
  memory: number;
  /** Tree cover 0..1. */
  trees: Float32Array;
  /** Grass and berries 0..1. */
  herbs: Float32Array;
  /** How worn the ground is, and where stones lie. */
  wear: Float32Array;
  stones: Uint8Array;
}

interface Chunk {
  canvas: HTMLCanvasElement;
  detail: number;
  /** Fingerprint of the tiles at drawing time. */
  look: number;
  lastUsed: number;
  /** When it was drawn, in ms. */
  drawnAt: number;
}

/**
 * The static drawing: coast, hills, woods, roads. Kept as cached chunks; a chunk is redrawn
 * only when the tiles it shows have visibly changed.
 */
export class MapLayer {
  private readonly source: MapSource;
  private readonly perSide: number;
  /** Follows from the terrain alone, so another map of the same island can use it. */
  readonly coast: Coast;
  private readonly roads: RoadLines;
  private readonly chunks = new Map<number, Chunk>();
  private readonly looks: Uint32Array;
  private readonly blank: Uint8Array;
  private scan = 0;
  private frame = 0;

  constructor(source: MapSource, coast?: Coast) {
    this.source = source;
    this.perSide = Math.ceil(source.terrain.size / CHUNK);
    this.coast = coast ?? buildCoast(source.terrain, CHUNK, this.perSide);
    this.roads = new RoadLines(source.terrain.size, source.wear, source.stones);
    this.looks = new Uint32Array(this.perSide ** 2);
    this.blank = new Uint8Array(this.perSide ** 2);
    for (let i = 0; i < this.looks.length; i++) this.refreshLook(i);
  }

  /** Drawing anew may take `budgetMs`; what is drawn already stays as it is for at least `pause` seconds. */
  draw(ctx: CanvasRenderingContext2D, camera: Camera, dpr: number, budgetMs: number, pause = 0): void {
    this.frame++;
    // Re-check a slice of the map each frame; the whole map takes about a third of a second.
    for (let k = 0; k < 5; k++) {
      this.refreshLook(this.scan);
      this.scan = (this.scan + 1) % this.looks.length;
    }

    const wanted = camera.scale * dpr;
    const level = Math.max(0, DETAIL.findIndex((d) => d >= wanted * 0.8));
    const detail = wanted * 0.8 > DETAIL.at(-1)! ? DETAIL.at(-1)! : DETAIL[level]!;
    const n = this.perSide;
    const x0 = Math.max(0, Math.floor(camera.toWorldX(0) / CHUNK));
    const y0 = Math.max(0, Math.floor(camera.toWorldY(0) / CHUNK));
    const x1 = Math.min(n - 1, Math.floor(camera.toWorldX(camera.width) / CHUNK));
    const y1 = Math.min(n - 1, Math.floor(camera.toWorldY(camera.height) / CHUNK));
    const started = performance.now();

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const index = cy * n + cx;
        // Newly walked land must show at once, even when frames are rare.
        if (this.blank[index]) this.refreshLook(index);
        if (this.blank[index]) continue;
        const key = index * DETAIL.length + DETAIL.indexOf(detail);
        let chunk = this.chunks.get(key);
        const stale = !chunk || (chunk.look !== this.looks[index] && started - chunk.drawnAt > pause * 1000);
        if (stale && performance.now() - started < budgetMs) {
          chunk = this.paint(cx, cy, detail, chunk);
          this.chunks.set(key, chunk);
        }
        chunk ??= this.substitute(index);
        if (!chunk) continue;
        chunk.lastUsed = this.frame;
        // Snap to device pixels so neighbouring chunks meet without a seam.
        const sx = Math.round(camera.toScreenX(cx * CHUNK) * dpr) / dpr;
        const sy = Math.round(camera.toScreenY(cy * CHUNK) * dpr) / dpr;
        const ex = Math.round(camera.toScreenX((cx + 1) * CHUNK) * dpr) / dpr;
        const ey = Math.round(camera.toScreenY((cy + 1) * CHUNK) * dpr) / dpr;
        ctx.drawImage(chunk.canvas, sx, sy, ex - sx, ey - sy);
      }
    }
    this.evict();
  }

  /** Any other resolution is better than a hole while the right one is being drawn. */
  private substitute(index: number): Chunk | undefined {
    for (let d = DETAIL.length - 1; d >= 0; d--) {
      const c = this.chunks.get(index * DETAIL.length + d);
      if (c) return c;
    }
    return undefined;
  }

  private evict(): void {
    let pixels = 0;
    for (const c of this.chunks.values()) pixels += c.canvas.width * c.canvas.height;
    if (pixels <= MAX_CACHED_PIXELS) return;
    const old = [...this.chunks].filter(([, c]) => c.lastUsed < this.frame).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, c] of old) {
      this.chunks.delete(key);
      pixels -= c.canvas.width * c.canvas.height;
      if (pixels <= MAX_CACHED_PIXELS) return;
    }
  }

  private refreshLook(index: number): void {
    const { known, memory, trees, herbs, wear, stones, terrain } = this.source;
    const n = terrain.size;
    const cx = (index % this.perSide) * CHUNK;
    const cy = Math.floor(index / this.perSide) * CHUNK;
    let look = 17;
    let any = 0;
    for (let y = Math.max(0, cy - MARGIN); y < Math.min(n, cy + CHUNK + MARGIN); y++) {
      for (let x = Math.max(0, cx - MARGIN); x < Math.min(n, cx + CHUNK + MARGIN); x++) {
        const i = y * n + x;
        const k = known[i]!;
        any |= k;
        const v = k ? (treeLevel(trees[i]!) * 3 + herbLevel(herbs[i]!)) * 4 + freshness(k, memory) + roadLevel(wear[i]!, stones[i]!) * 64 : 0;
        look = (Math.imul(look, 31) + v) >>> 0;
      }
    }
    this.looks[index] = look;
    this.blank[index] = any ? 0 : 1;
  }

  private paint(cx: number, cy: number, detail: number, reuse?: Chunk): Chunk {
    const canvas = reuse?.canvas ?? document.createElement('canvas');
    canvas.width = canvas.height = CHUNK * detail;
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(detail, detail);
    ctx.translate(-cx * CHUNK, -cy * CHUNK);
    ctx.lineCap = ctx.lineJoin = 'round';

    this.paintWash(ctx, cx, cy);
    this.paintSea(ctx, cx, cy, detail);
    this.paintLand(ctx, cx, cy, detail);
    this.roads.paint(ctx, detail, (visit) => this.eachTile(cx, cy, visit));

    ctx.globalCompositeOperation = 'destination-in';
    this.paintKnownMask(ctx, cx, cy);
    ctx.restore();
    return { canvas, detail, look: this.looks[cy * this.perSide + cx]!, lastUsed: this.frame, drawnAt: performance.now() };
  }

  /** One pixel per tile, stretched: reads as watercolour bleeding between areas. */
  private stretch(ctx: CanvasRenderingContext2D, cx: number, cy: number, pixel: (x: number, y: number, out: number[]) => void): void {
    const side = CHUNK + MARGIN * 2;
    const small = document.createElement('canvas');
    small.width = small.height = side;
    const sctx = small.getContext('2d')!;
    const image = sctx.createImageData(side, side);
    const rgba = [0, 0, 0, 0];
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        pixel(cx * CHUNK - MARGIN + x, cy * CHUNK - MARGIN + y, rgba);
        image.data.set(rgba, (y * side + x) * 4);
      }
    }
    sctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, cx * CHUNK - MARGIN, cy * CHUNK - MARGIN, side, side);
  }

  private paintKnownMask(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const { known, memory, terrain } = this.source;
    const n = terrain.size;
    const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < n && y < n ? known[y * n + x]! : 0);
    this.stretch(ctx, cx, cy, (x, y, out) => {
      const k = at(x, y);
      // Ink pales with the memory.
      out[3] = k ? 90 + 55 * (freshness(k, memory) - 1) : 0;
      if (!k || terrain.biome[y * n + x] !== Biome.Water) return;
      // Open water runs out into the paper instead of breaking off.
      let round = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (at(x + dx, y + dy)) round++;
      out[3] *= Math.max(0, (round - 7) / 18);
    });
  }

  private paintWash(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const { terrain, trees, herbs } = this.source;
    const n = terrain.size;
    this.stretch(ctx, cx, cy, (x, y, out) => {
      if (x < 0 || y < 0 || x >= n || y >= n) {
        out[3] = 0;
        return;
      }
      const i = y * n + x;
      const blot = 0.8 + 0.4 * hash2(x, y, terrain.seed + 5);
      let rgb: readonly number[];
      let alpha: number;
      const biome = terrain.biome[i];
      if (biome === Biome.Water) {
        rgb = SEA_RGB;
        const d = this.seaDistance(x, y);
        const edge = Math.min(x, y, n - 1 - x, n - 1 - y);
        alpha = (0.55 * Math.max(0, 1 - d / 9) + 0.35 * Math.max(0, 1 - d / 26)) * Math.min(1, edge / 6);
      } else if (biome === Biome.Mountain) {
        rgb = MOUNTAIN_RGB;
        alpha = 0.5 * blot;
      } else if (biome === Biome.Beach) {
        rgb = BEACH_RGB;
        alpha = 0.6;
      } else {
        const wood = trees[i]!;
        rgb = wood > 0.35 ? FOREST_RGB : MEADOW_RGB;
        alpha = (wood > 0.35 ? 0.5 : 0.18 + 0.4 * herbs[i]!) * blot;
      }
      // Bare earth shows where many feet have been.
      const bare = Math.min(3, this.roads.level(i)) * 0.24;
      if (bare) {
        rgb = rgb.map((c, k) => c + (EARTH_RGB[k]! - c) * bare);
        alpha = Math.max(alpha, 0.3 + bare * 0.4);
      }
      out[0] = rgb[0]!;
      out[1] = rgb[1]!;
      out[2] = rgb[2]!;
      out[3] = alpha * 255;
    });
  }

  private seaDistance(x: number, y: number): number {
    const g = this.coast.gridSize;
    return this.coast.distance[(y * 2 + 1) * g + x * 2 + 1]!;
  }

  private strokeSegments(ctx: CanvasRenderingContext2D, segments: Segments, cx: number, cy: number): void {
    ctx.beginPath();
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (x < 0 || y < 0 || x >= this.perSide || y >= this.perSide) continue;
        const s = segments.get(y * this.perSide + x);
        if (!s) continue;
        for (let i = 0; i < s.length; i += 4) {
          ctx.moveTo(s[i]!, s[i + 1]!);
          ctx.lineTo(s[i + 2]!, s[i + 3]!);
        }
      }
    }
    ctx.stroke();
  }

  private paintSea(ctx: CanvasRenderingContext2D, cx: number, cy: number, detail: number): void {
    const { terrain } = this.source;
    const n = terrain.size;
    const hair = Math.max(0.045, 0.8 / detail);
    this.coast.echoes.forEach((echo, k) => {
      ctx.lineWidth = hair;
      ctx.strokeStyle = seaInk(0.6 - k * 0.14);
      this.strokeSegments(ctx, echo, cx, cy);
    });

    // Short horizontal hatching hugging the shore, and rare wave marks further out.
    ctx.beginPath();
    this.eachTile(cx, cy, (x, y, i) => {
      if (terrain.biome[i] !== Biome.Water) return;
      const d = this.seaDistance(x, y);
      if (d < 1.5) {
        for (let k = 0; k < 3; k++) {
          const yy = y + (k + 0.5) / 3;
          const h = hash2(x * 3 + k, y, terrain.seed + 9);
          const left = x + h * 0.3;
          const right = x + 0.65 + h * 0.3;
          if (terrain.elevation(left, yy) > 0 || terrain.elevation(right, yy) > 0) continue;
          ctx.moveTo(left, yy);
          ctx.lineTo(right, yy);
        }
      } else if (d > 5 && x < n - 2 && hash2(x, y, terrain.seed + 13) < 0.018) {
        ctx.moveTo(x, y + 0.5);
        ctx.quadraticCurveTo(x + 0.35, y + 0.1, x + 0.7, y + 0.5);
        ctx.quadraticCurveTo(x + 1.05, y + 0.1, x + 1.4, y + 0.5);
      }
    });
    ctx.lineWidth = hair;
    ctx.strokeStyle = seaInk(0.42);
    ctx.stroke();

    ctx.lineWidth = Math.max(0.12, 1.5 / detail);
    ctx.strokeStyle = INK;
    this.strokeSegments(ctx, this.coast.shore, cx, cy);
  }

  private paintLand(ctx: CanvasRenderingContext2D, cx: number, cy: number, detail: number): void {
    const { terrain, trees, herbs } = this.source;
    const seed = terrain.seed;
    const line = Math.max(0.05, 0.9 / detail);

    // Sand dots and grass first: they lie flat, everything tall is drawn over them.
    ctx.fillStyle = ink(0.4);
    ctx.strokeStyle = 'rgba(78,104,58,0.75)';
    ctx.lineWidth = line;
    ctx.beginPath();
    this.eachTile(cx, cy, (x, y, i) => {
      const biome = terrain.biome[i];
      if (biome === Biome.Beach) {
        for (let k = 0; k < 3; k++) {
          const r = line * 0.6;
          ctx.fillRect(x + hash2(x, y, seed + 60 + k), y + hash2(x, y, seed + 70 + k), r * 2, r * 2);
        }
      } else if (biome === Biome.Meadow || biome === Biome.Forest) {
        const tufts = detail < 16 ? (hash2(x, y, seed + 3) < 0.3 ? herbLevel(herbs[i]!) - 1 : 0) : Math.max(herbLevel(herbs[i]!), hash2(x, y, seed + 4) < 0.3 ? 1 : 0);
        for (let k = 0; k < tufts; k++) {
          const gx = x + 0.15 + 0.7 * hash2(x, y, seed + 80 + k);
          const gy = y + 0.25 + 0.7 * hash2(x, y, seed + 90 + k);
          const h = 0.16 + 0.1 * hash2(x, y, seed + 95 + k);
          ctx.moveTo(gx - 0.1, gy - h * 0.7);
          ctx.lineTo(gx, gy);
          ctx.lineTo(gx + 0.01, gy - h * 1.3);
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + 0.12, gy - h * 0.8);
        }
      }
    });
    ctx.stroke();

    // Back to front, so nearer woods and hills cover the ones behind.
    this.eachTile(cx, cy, (x, y, i) => {
      if (terrain.biome[i] === Biome.Mountain) {
        if (hash2(x, y, seed + 21) < 0.3) this.paintPeak(ctx, x, y, i, line);
        return;
      }
      const far = detail < 16;
      // A road through the woods is a clearing.
      const level = this.roads.level(i) > 2 ? 0 : treeLevel(trees[i]!);
      // From afar one larger crown stands for the whole tile, otherwise woods turn into black blots.
      const count = far ? (level > 0 && hash2(x, y, seed + 31) < 0.25 + level * 0.18 ? 1 : 0) : level;
      for (let k = 0; k < count; k++) {
        const tx = x + (k + 0.5) / count + (hash2(x, y, seed + 30 + k) - 0.5) * 0.35;
        const ty = y + 0.3 + 0.6 * hash2(x, y, seed + 40 + k);
        const r = (0.24 + 0.14 * hash2(x, y, seed + 50 + k)) * (far ? 1.7 : 1);
        this.paintTree(ctx, tx, ty, r, line, detail);
      }
    });
  }

  private paintTree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, line: number, detail: number): void {
    ctx.strokeStyle = INK;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 1.7);
    ctx.lineTo(x, y + r * 0.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = CROWN;
    ctx.fill();
    ctx.stroke();
    if (detail < 16) return;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.65, -0.3, 1.3);
    ctx.moveTo(x + r * 0.3, y - r * 0.1);
    ctx.arc(x, y, r * 0.3, 0, 1.2);
    ctx.strokeStyle = ink(0.6);
    ctx.stroke();
  }

  private paintPeak(ctx: CanvasRenderingContext2D, x: number, y: number, i: number, line: number): void {
    const { terrain } = this.source;
    const seed = terrain.seed;
    const a = hash2(x, y, seed + 22);
    const b = hash2(x, y, seed + 23);
    const h = 1.1 + Math.min(1.1, terrain.height[i]! * 1.1) * (0.7 + 0.6 * a);
    const w = h * (0.62 + 0.2 * b);
    const px = x + 0.5 + (a - 0.5) * 0.4;
    const base = y + 1;
    const top = base - h;
    ctx.beginPath();
    ctx.moveTo(px - w, base);
    ctx.quadraticCurveTo(px - w * 0.45, base - h * 0.45, px - w * 0.12, top + h * 0.06);
    ctx.lineTo(px + w * 0.05, top);
    ctx.quadraticCurveTo(px + w * 0.3, base - h * 0.62, px + w, base);
    // Opaque at the summit to hide what is behind, dissolving into the ground at the foot.
    const body = ctx.createLinearGradient(0, top, 0, base);
    body.addColorStop(0, '#dcdcd2');
    body.addColorStop(0.6, '#c3c6bf');
    body.addColorStop(1, 'rgba(195,198,191,0)');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = line * 1.3;
    ctx.stroke();
    // Shadow strokes down the eastern side.
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const t = 0.1 + k * 0.14;
      const sx = px + w * (0.08 + t * 0.72);
      const sy = top + h * (0.1 + t * 0.82);
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - w * 0.16 - w * 0.12 * b, Math.min(base, sy + h * 0.34));
    }
    ctx.lineWidth = line;
    ctx.strokeStyle = ink(0.7);
    ctx.stroke();
  }

  private eachTile(cx: number, cy: number, visit: (x: number, y: number, i: number) => void): void {
    const n = this.source.terrain.size;
    const { known } = this.source;
    for (let y = Math.max(0, cy * CHUNK - MARGIN); y < Math.min(n, (cy + 1) * CHUNK + MARGIN); y++) {
      for (let x = Math.max(0, cx * CHUNK - MARGIN); x < Math.min(n, (cx + 1) * CHUNK + MARGIN); x++) {
        const i = y * n + x;
        if (known[i]) visit(x, y, i);
      }
    }
  }
}

/** 1 for land about to be forgotten, 4 for land seen lately. */
function freshness(known: number, memory: number): number {
  return Math.ceil((known / memory) * 4);
}

function treeLevel(v: number): number {
  return v < 0.12 ? 0 : v < 0.35 ? 1 : v < 0.65 ? 2 : 3;
}

function herbLevel(v: number): number {
  return v < 0.12 ? 0 : v < 0.45 ? 1 : 2;
}
