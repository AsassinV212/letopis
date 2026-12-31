import { CONFIG } from '../config.ts';

const P = CONFIG.people;

/** Whose land it is: the one of those who spend the most time there. Counted in square cells. */
export class Land {
  readonly side: number;
  /** Tribe with the strongest hold on a cell, 0 if none. */
  readonly owner: Uint16Array;
  /** How much longer than others the owner has lately been there. */
  readonly hold: Float32Array;

  constructor(size: number) {
    this.side = Math.ceil(size / P.landCell);
    this.owner = new Uint16Array(this.side ** 2);
    this.hold = new Float32Array(this.side ** 2);
  }

  private at(x: number, y: number): number {
    return Math.floor(y / P.landCell) * this.side + Math.floor(x / P.landCell);
  }

  /** Somebody of a tribe is here. Strangers wear the owner's hold down before the land becomes theirs. */
  visit(x: number, y: number, tribe: number): void {
    const i = this.at(x, y);
    if (this.owner[i] === tribe) this.hold[i]!++;
    else if (this.hold[i]! >= 1) this.hold[i]!--;
    else {
      this.owner[i] = tribe;
      this.hold[i] = 1;
    }
  }

  /** The tribe that lives here; land merely walked across is nobody's. */
  ownerAt(x: number, y: number): number {
    const i = this.at(x, y);
    return this.hold[i]! >= P.landClaim ? this.owner[i]! : 0;
  }

  /** Called four times a year: land left behind becomes free again. */
  fade(): void {
    for (let i = 0; i < this.hold.length; i++) {
      this.hold[i]! *= P.landMemory;
      if (this.hold[i]! < 1) this.hold[i] = this.owner[i] = 0;
    }
  }

  /** Where a tribe spends most of its time: the middle of a cell in tiles, or null. */
  heart(tribe: number): { x: number; y: number } | null {
    let best = -1;
    for (let i = 0; i < this.hold.length; i++) {
      if (this.owner[i] === tribe && (best < 0 || this.hold[i]! > this.hold[best]!)) best = i;
    }
    return best < 0 ? null : this.middle(best);
  }

  middle(cell: number): { x: number; y: number } {
    return { x: ((cell % this.side) + 0.5) * P.landCell, y: (Math.floor(cell / this.side) + 0.5) * P.landCell };
  }
}
