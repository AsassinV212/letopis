/** Ink and washes. Kept in one place so the whole map shares one hand. */
export const INK = '#3b2616';
export const PAPER = '#ead9b5';
export const PAPER_RGB = [234, 217, 181] as const;
export const SEA_RGB = [104, 138, 150] as const;
export const MEADOW_RGB = [163, 166, 104] as const;
export const FOREST_RGB = [96, 122, 82] as const;
export const MOUNTAIN_RGB = [158, 138, 112] as const;
export const EARTH_RGB = [178, 140, 92] as const;
export const BEACH_RGB = [222, 196, 140] as const;
export const BRICK = '#9c4a32';

export function ink(alpha: number): string {
  return `rgba(59,38,22,${alpha})`;
}
