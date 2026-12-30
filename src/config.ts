/** Every balance parameter of the simulation lives in this file. */
export const CONFIG = {
  time: {
    ticksPerSecond: 30,
    ticksPerYear: 1200,
    ticksPerDay: 600,
    speeds: [1, 5, 20],
  },

  world: {
    /** Side of the square map in tiles. */
    size: 160,
    /** Share of tiles above sea level. */
    landShare: 0.46,
    /** Share of land that is mountain. */
    mountainShare: 0.13,
    /** Share of the remaining land that is forest. */
    forestShare: 0.4,
  },
};
