import { CONFIG } from '../config.ts';
import { hash2 } from './rng.ts';

export const Biome = { Water: 0, Beach: 1, Meadow: 2, Forest: 3, Mountain: 4 } as const;
export type BiomeId = (typeof Biome)[keyof typeof Biome];

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash2(xi, yi, seed) * (1 - u) + hash2(xi + 1, yi, seed) * u;
  const bottom = hash2(xi, yi + 1, seed) * (1 - u) + hash2(xi + 1, yi + 1, seed) * u;
  return top * (1 - v) + bottom * v;
}

function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x, y, seed + i * 101);
    total += amp;
    amp *= 0.5;
    // Rotating each octave hides the noise lattice, which otherwise shows as straight coasts.
    const rx = (x * 0.8 - y * 0.6) * 2.03;
    y = (x * 0.6 + y * 0.8) * 2.03;
    x = rx;
  }
  return sum / total;
}

/** The island itself. Fully derived from the seed, never changes afterwards. */
export class Terrain {
  readonly seed: number;
  readonly size: number;
  readonly biome: Uint8Array;
  /** Height above sea level at tile centres; negative is water. */
  readonly height: Float32Array;
  /** 0..1, decides where plants do well. */
  readonly moisture: Float32Array;
  readonly landTiles: number[] = [];
  /** Moisture above which the original forest stands. */
  readonly forestFrom: number;
  private seaLevel = 0;

  constructor(seed: number, size: number = CONFIG.world.size) {
    this.seed = seed;
    this.size = size;
    const n = size;
    this.biome = new Uint8Array(n * n);
    this.height = new Float32Array(n * n);
    this.moisture = new Float32Array(n * n);

    const raw = new Float64Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) raw[y * n + x] = this.rawHeight(x + 0.5, y + 0.5);
    }
    const { landShare, mountainShare, forestShare } = CONFIG.world;
    this.seaLevel = Float64Array.from(raw).sort()[Math.floor(n * n * (1 - landShare))]!;

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        this.height[i] = raw[i]! - this.seaLevel;
        this.moisture[i] = fbm(x * 0.045, y * 0.045, seed + 7000, 4);
        if (this.height[i]! > 0) this.landTiles.push(i);
      }
    }

    const byHeight = Float32Array.from(this.landTiles, (i) => this.height[i]!).sort();
    const mountainFrom = byHeight[Math.floor(byHeight.length * (1 - mountainShare))]!;
    const lowland = this.landTiles.filter((i) => this.height[i]! < mountainFrom);
    const byMoisture = Float32Array.from(lowland, (i) => this.moisture[i]!).sort();
    this.forestFrom = byMoisture[Math.floor(byMoisture.length * (1 - forestShare))]!;

    for (const i of this.landTiles) {
      if (this.height[i]! >= mountainFrom) this.biome[i] = Biome.Mountain;
      else if (this.touchesWater(i)) this.biome[i] = Biome.Beach;
      else this.biome[i] = this.moisture[i]! >= this.forestFrom ? Biome.Forest : Biome.Meadow;
    }
  }

  /** Height above sea level at any point, for smooth coastlines. */
  elevation(x: number, y: number): number {
    return this.rawHeight(x, y) - this.seaLevel;
  }

  isLand(x: number, y: number): boolean {
    const n = this.size;
    if (x < 0 || y < 0 || x >= n || y >= n) return false;
    return this.biome[Math.floor(y) * n + Math.floor(x)] !== Biome.Water;
  }

  private touchesWater(i: number): boolean {
    const n = this.size;
    return (
      this.height[i - 1]! <= 0 ||
      this.height[i + 1]! <= 0 ||
      this.height[i - n]! <= 0 ||
      this.height[i + n]! <= 0
    );
  }

  private rawHeight(x: number, y: number): number {
    const n = this.size;
    const s = this.seed;
    const warpX = (fbm(x * 0.03, y * 0.03, s + 11, 3) - 0.5) * 50;
    const warpY = (fbm(x * 0.03, y * 0.03, s + 23, 3) - 0.5) * 50;
    const dx = ((x + warpX) / n - 0.5) * 2;
    const dy = ((y + warpY) / n - 0.5) * 2;
    const shape = 1 - (dx * dx + dy * dy) * 1.55;
    const rough = fbm(x * 0.035, y * 0.035, s + 37, 5) - 0.5;
    const ridge = 1 - Math.abs(2 * fbm(x * 0.022, y * 0.022, s + 51, 4) - 1);
    // Push the outermost tiles under water so the island never touches the frame.
    const edge = Math.min(x, y, n - x, n - y);
    const margin = 6 + 22 * valueNoise(x * 0.07, y * 0.07, s + 77);
    const frame = Math.max(0, margin - edge) * 0.045 + Math.max(0, 5 - edge) * 0.5;
    return shape * 0.8 + rough * 1.3 + Math.max(0, ridge - 0.72) * Math.max(0, shape) * 2.6 - frame;
  }
}
