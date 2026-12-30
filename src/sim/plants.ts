import { CONFIG } from '../config.ts';
import type { Climate } from './climate.ts';
import type { Rng } from './rng.ts';
import { Biome, type Terrain } from './terrain.ts';

/** Grass, trees and the fire that eats them. */
export class Plants {
  readonly herbs: Float32Array;
  readonly trees: Float32Array;
  /** Ticks a tile will keep burning. */
  readonly burning: Uint8Array;
  readonly fires: number[] = [];
  private readonly terrain: Terrain;

  constructor(terrain: Terrain) {
    this.terrain = terrain;
    const cells = terrain.size ** 2;
    this.herbs = new Float32Array(cells);
    this.trees = new Float32Array(cells);
    this.burning = new Uint8Array(cells);
  }

  seed(rng: Rng): void {
    for (const i of this.terrain.landTiles) {
      if (this.terrain.biome[i] === Biome.Forest) this.trees[i] = this.treeCapacity(i, 0) * rng.range(0.5, 1);
      this.herbs[i] = this.herbCapacity(i) * rng.range(0.4, 0.9);
    }
  }

  grow(tick: number, climate: Climate, rng: Rng): void {
    const p = CONFIG.plants;
    const n = this.terrain.size;
    const { herbs, trees } = this;
    const land = this.terrain.landTiles;
    const years = p.slices / CONFIG.time.ticksPerYear;
    const factor = climate.growthFactor();
    for (let k = tick % p.slices; k < land.length; k += p.slices) {
      const i = land[k]!;
      if (this.burning[i]) continue;
      const capacity = this.herbCapacity(i);
      const around = (herbs[i - 1]! + herbs[i + 1]! + herbs[i - n]! + herbs[i + n]!) / 4;
      const h = herbs[i]!;
      const grown = h + factor * years * (p.herbGrowthPerYear * h * (1 - h / capacity) + p.herbSpreadPerYear * around * Math.max(0, 1 - h / capacity));
      herbs[i] = Math.max(0, grown);

      const room = this.treeCapacity(i, climate.rain - 1);
      const t = trees[i]!;
      if (t > 0) {
        const change = t < room ? p.treeGrowthPerYear * (0.15 + t) * (1 - t / room) * factor : -p.treeGrowthPerYear * (t - room);
        trees[i] = Math.max(0, t + change * years);
      } else if (room > 0.2) {
        const woods = (trees[i - 1]! + trees[i + 1]! + trees[i - n]! + trees[i + n]!) / 4;
        if (rng.next() < woods * p.treeSpreadPerYear * years * factor) trees[i] = 0.05;
      }
    }
  }

  burn(climate: Climate, rng: Rng): void {
    const f = CONFIG.fire;
    if (climate.temperature > 0.3 && climate.rain < 0.95 && rng.next() < f.lightningPerTick) {
      this.ignite(this.terrain.landTiles[rng.int(this.terrain.landTiles.length)]!);
    }
    const n = this.terrain.size;
    const dry = Math.max(0.1, 1.6 - climate.rain);
    let kept = 0;
    const count = this.fires.length;
    for (let k = 0; k < count; k++) {
      const i = this.fires[k]!;
      const side = rng.int(4);
      const j = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - n : i + n;
      const fuel = this.trees[j]! + this.herbs[j]! * 0.35;
      if (!this.burning[j] && rng.next() < f.spreadChance * fuel * dry) this.ignite(j);
      this.burning[i]!--;
      if (this.burning[i]! > 0) {
        this.fires[kept++] = i;
      } else {
        this.trees[i] = this.trees[i]! * 0.08;
        this.herbs[i] = this.herbs[i]! * 0.1;
      }
    }
    // Tiles ignited during this pass sit after the old ones.
    for (let k = count; k < this.fires.length; k++) this.fires[kept++] = this.fires[k]!;
    this.fires.length = kept;
  }

  ignite(i: number): void {
    if (this.burning[i] || this.terrain.biome[i] === Biome.Water) return;
    if (this.trees[i]! + this.herbs[i]! < 0.1) return;
    this.burning[i] = CONFIG.fire.burnTicks;
    this.fires.push(i);
  }

  feed(x: number, y: number, radius: number): void {
    const n = this.terrain.size;
    for (let ty = Math.max(0, Math.floor(y - radius)); ty <= Math.min(n - 1, y + radius); ty++) {
      for (let tx = Math.max(0, Math.floor(x - radius)); tx <= Math.min(n - 1, x + radius); tx++) {
        const i = ty * n + tx;
        const dx = tx + 0.5 - x;
        const dy = ty + 0.5 - y;
        if (this.terrain.biome[i] !== Biome.Water && dx * dx + dy * dy <= radius * radius) this.herbs[i] = 1;
      }
    }
  }

  private herbCapacity(i: number): number {
    const base = CONFIG.plants.herbCapacity[this.terrain.biome[i]!]!;
    return base * (0.5 + this.terrain.moisture[i]!) * (1 - CONFIG.plants.shade * this.trees[i]!);
  }

  /** Woods want moisture: with more rain they can climb out onto the meadows. */
  private treeCapacity(i: number, extraRain: number): number {
    const biome = this.terrain.biome[i];
    if (biome !== Biome.Forest && biome !== Biome.Meadow) return 0;
    const v = (this.terrain.moisture[i]! - this.terrain.forestFrom + 0.05 + extraRain * 0.06) * 9;
    return Math.min(1, Math.max(0, v));
  }
}
