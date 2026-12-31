import { CONFIG } from '../config.ts';
import type { Rng } from './rng.ts';

/** Weather of the moment. `warmth` and `wetness` are the long-term settings the player can move. */
export class Climate {
  /** -1..1, 0 is the natural climate of the island. */
  warmth = 0;
  wetness = 0;
  droughtUntil = 0;
  yearRain = 1;
  /** Current values, derived every tick. */
  temperature = 0;
  rain = 1;
  night = false;

  update(tick: number, rng: Rng): void {
    const { ticksPerYear, ticksPerDay } = CONFIG.time;
    const c = CONFIG.climate;
    const yearTick = tick % ticksPerYear;
    if (yearTick === 0) this.yearRain = 1 + rng.range(-1, 1) * c.yearlyRainSpread;
    // Blend from the middle of one season to the middle of the next.
    const s = (yearTick / ticksPerYear) * 4 - 0.5;
    const from = Math.floor(s);
    const t = s - from;
    const season = c.seasonTemperature[(from + 4) % 4]! * (1 - t) + c.seasonTemperature[(from + 1) % 4]! * t;
    this.night = tick % ticksPerDay >= ticksPerDay * 0.62;
    this.temperature = season + this.warmth + (this.night ? c.nightTemperature : 0);
    this.rain = this.yearRain * (1 + this.wetness * 0.6) * (tick < this.droughtUntil ? c.droughtRain : 1);
  }

  /** Multiplier for plant growth: best in mild warmth, stops in hard frost. */
  growthFactor(): number {
    const heat = this.temperature;
    const byHeat = heat < 0.35 ? Math.max(0, 1 + (heat - 0.35) * 1.1) : Math.max(0.1, 1 - (heat - 0.35) * 0.9);
    return byHeat * this.rain;
  }
}
