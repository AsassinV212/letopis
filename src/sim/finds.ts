import { CONFIG } from '../config.ts';
import { hash2 } from './rng.ts';
import { Biome, type Terrain } from './terrain.ts';
import { Mat } from './things.ts';

const { RedBerry, BlueBerry, WhiteBerry, BrownMushroom, RedMushroom, Root, Stone, Flint, Coal, Ore } = Mat;
/** What patches of each biome may hold; repeated entries are more common. */
const HOLDS: Record<number, number[]> = {
  [Biome.Beach]: [Stone, Flint],
  [Biome.Meadow]: [RedBerry, BlueBerry, Root, Root, Stone],
  [Biome.Forest]: [RedBerry, BlueBerry, WhiteBerry, WhiteBerry, BrownMushroom, RedMushroom],
  [Biome.Mountain]: [Stone, Stone, Flint, Flint, Coal, Ore],
};

export function isPlant(material: number): boolean {
  return material >= Mat.RedBerry && material <= Mat.Root;
}

/** Things lying about the island. Where they are follows from the seed; only picked plants are state. */
export class Finds {
  /** Material + 1 per tile, 0 where there is nothing. */
  readonly kind: Uint8Array;
  /** Tile -> tick when a picked plant bears again. */
  readonly bare = new Map<number, number>();

  constructor(terrain: Terrain, seed: number) {
    const { patch, patches, density } = CONFIG.finds;
    const n = terrain.size;
    this.kind = new Uint8Array(n * n);
    for (const i of terrain.landTiles) {
      const x = i % n;
      const y = Math.floor(i / n);
      const biome = terrain.biome[i]!;
      const px = Math.floor(x / patch);
      const py = Math.floor(y / patch);
      const holds = HOLDS[biome];
      if (!holds || hash2(px, py, seed + 501) > patches[biome]! || hash2(x, y, seed + 502) > density[biome]!) continue;
      this.kind[i] = holds[Math.floor(hash2(px, py, seed + 503 + biome) * holds.length)]! + 1;
    }
  }

  /** The material that can be taken from a tile now, or -1. */
  at(i: number, tick: number): number {
    const k = this.kind[i]!;
    if (!k) return -1;
    if (this.bare.size && isPlant(k - 1) && (this.bare.get(i) ?? 0) > tick) return -1;
    return k - 1;
  }

  /** Rocks are endless, plants need time to bear again. */
  pick(i: number, tick: number): void {
    if (isPlant(this.kind[i]! - 1)) this.bare.set(i, tick + CONFIG.finds.regrowYears * CONFIG.time.ticksPerYear);
  }

  forgetOld(tick: number): void {
    for (const [i, until] of this.bare) if (until <= tick) this.bare.delete(i);
  }
}
