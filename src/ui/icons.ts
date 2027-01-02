import { SIGNS, type Mark } from '../render/signs.ts';

/** Icons of the panel: strokes on a 24 by 24 sheet, drawn with the colour of the text around them. */
const PATHS = {
  tribes: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20v-1.5A4.5 4.5 0 0 1 7.5 14h3a4.5 4.5 0 0 1 4.5 4.5V20M16 4.3a3.5 3.5 0 0 1 0 6.5M17.5 14.2A4.5 4.5 0 0 1 21 18.5V20',
  chronicle: 'M12 6.5C10 5 7 4.5 3.5 4.5v13.5c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4.5C17 4.5 14 5 12 6.5zM12 6.5V20',
  island: 'M3 20h18M4.5 20 10 8l3.5 7 2.2-3.5L20 20M8.3 11.7l1.7 1.3 1.5-1.8',
  layers: 'M12 4 3.5 8.5 12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5',
  god: 'M13 3 5 13.5h6L10.5 21 19 10.5h-6z',
  saves: 'M5 4.5h11l3.5 3.5v11.5h-15zM8 4.5V9h6.5V4.5M12 17.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  hide: 'M4 4l16 16M10 5.7A9.5 9.5 0 0 1 12 5.5c4 0 7 2.3 9 6.5a14 14 0 0 1-2.3 3.4M16 16.7a9 9 0 0 1-4 1.8c-4 0-7-2.3-9-6.5 1.2-2.4 2.7-4.2 4.6-5.3M10 10a2.8 2.8 0 0 0 4 4',
  show: 'M3 12c2-4.2 5-6.5 9-6.5s7 2.3 9 6.5c-2 4.2-5 6.5-9 6.5S5 16.2 3 12zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z',
  close: 'M6 6l12 12M18 6 6 18',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
} as const;

export type IconName = keyof typeof PATHS;

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name: IconName): SVGSVGElement {
  return drawn(PATHS[name]);
}

/** The same picture as on the map. */
export function signIcon(mark: Mark): SVGSVGElement {
  return drawn(SIGNS[mark]);
}

function drawn(strokes: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', strokes);
  svg.append(path);
  return svg;
}
