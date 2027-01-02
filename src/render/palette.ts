/** Night ink and washes. Kept in one place so the whole map shares one hand. */
export const INK = '#1c2b36';
export const PAPER = '#ebe5d5';
/** Open land as it looks on the sheet, and the crowns of its trees. */
export const LAND = '#d3d6a6';
export const CROWN = '#739e76';
export const WOOD = '#a47a50';
export const ROOF = '#dcb063';
export const ROAD = '#e6d6ae';
export const TRAIL = '#855a36';
/** The only loud colour: agreements, the chosen one, the brush. */
export const BRICK = '#b8432a';

/** Washes let the paper through, so they are stronger here than they look on the sheet. */
export const PAPER_RGB = [235, 229, 213] as const;
export const SEA_RGB = [91, 141, 162] as const;
export const MEADOW_RGB = [182, 196, 108] as const;
export const FOREST_RGB = [103, 149, 100] as const;
export const MOUNTAIN_RGB = [146, 150, 146] as const;
export const EARTH_RGB = [206, 174, 120] as const;
export const BEACH_RGB = [238, 216, 158] as const;

export function ink(alpha: number): string {
  return `rgba(28,43,54,${alpha})`;
}

/** Lines of water. */
export function seaInk(alpha: number): string {
  return `rgba(24,62,84,${alpha})`;
}
