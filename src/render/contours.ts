import type { Terrain } from '../sim/terrain.ts';

/** Line segments x1,y1,x2,y2 in tile units, binned by map chunk. */
export type Segments = Map<number, number[]>;

export interface Coast {
  shore: Segments;
  /** Lines that echo the shore out into the water, nearest first. */
  echoes: Segments[];
  /** Signed distance to the shore on the half-tile grid, positive in water. */
  distance: Float32Array;
  gridSize: number;
}

const STEP = 0.5;
const ECHO_DISTANCES = [0.75, 1.6, 2.6, 3.8];

/** Marching squares over a square grid whose nodes are STEP tiles apart. */
function trace(field: Float32Array, n: number, level: number, chunkTiles: number, chunksPerSide: number): Segments {
  const out: Segments = new Map();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const cx = Math.min(chunksPerSide - 1, Math.floor(((x1 + x2) / 2) * STEP / chunkTiles));
    const cy = Math.min(chunksPerSide - 1, Math.floor(((y1 + y2) / 2) * STEP / chunkTiles));
    const key = cy * chunksPerSide + cx;
    let list = out.get(key);
    if (!list) out.set(key, (list = []));
    list.push(x1 * STEP, y1 * STEP, x2 * STEP, y2 * STEP);
  };
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const a = field[y * n + x]! - level;
      const b = field[y * n + x + 1]! - level;
      const c = field[(y + 1) * n + x + 1]! - level;
      const d = field[(y + 1) * n + x]! - level;
      const pts: number[] = [];
      if (a > 0 !== b > 0) pts.push(x + a / (a - b), y);
      if (b > 0 !== c > 0) pts.push(x + 1, y + b / (b - c));
      if (d > 0 !== c > 0) pts.push(x + d / (d - c), y + 1);
      if (a > 0 !== d > 0) pts.push(x, y + a / (a - d));
      if (pts.length >= 4) add(pts[0]!, pts[1]!, pts[2]!, pts[3]!);
      if (pts.length === 8) add(pts[4]!, pts[5]!, pts[6]!, pts[7]!);
    }
  }
  return out;
}

export function buildCoast(terrain: Terrain, chunkTiles: number, chunksPerSide: number): Coast {
  const n = Math.round(terrain.size / STEP) + 1;
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) height[y * n + x] = terrain.elevation(x * STEP, y * STEP);
  }

  // Two-pass chamfer distance from land, in tiles.
  const distance = new Float32Array(n * n);
  for (let i = 0; i < distance.length; i++) distance[i] = height[i]! > 0 ? 0 : 1e6;
  const straight = STEP;
  const diagonal = STEP * Math.SQRT2;
  const relax = (i: number, j: number, cost: number) => {
    if (distance[j]! + cost < distance[i]!) distance[i] = distance[j]! + cost;
  };
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      relax(i, i - 1, straight);
      relax(i, i - n, straight);
      relax(i, i - n - 1, diagonal);
      relax(i, i - n + 1, diagonal);
    }
  }
  for (let y = n - 2; y > 0; y--) {
    for (let x = n - 2; x > 0; x--) {
      const i = y * n + x;
      relax(i, i + 1, straight);
      relax(i, i + n, straight);
      relax(i, i + n + 1, diagonal);
      relax(i, i + n - 1, diagonal);
    }
  }
  // Smoothing rounds the echoes the way a hand would.
  let smooth = distance;
  for (let pass = 0; pass < 3; pass++) {
    const next = Float32Array.from(smooth);
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x;
        next[i] =
          (smooth[i]! * 4 +
            (smooth[i - 1]! + smooth[i + 1]! + smooth[i - n]! + smooth[i + n]!) * 2 +
            smooth[i - n - 1]! + smooth[i - n + 1]! + smooth[i + n - 1]! + smooth[i + n + 1]!) / 16;
      }
    }
    smooth = next;
  }

  return {
    shore: trace(height, n, 0, chunkTiles, chunksPerSide),
    echoes: ECHO_DISTANCES.map((d) => trace(smooth, n, d, chunkTiles, chunksPerSide)),
    distance: smooth,
    gridSize: n,
  };
}
