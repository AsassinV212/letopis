import type { Settlement } from '../sim/settlements.ts';
import type { Camera } from './camera.ts';
import { BRICK, INK, PAPER } from './palette.ts';

/** Pixels per tile from which even the smallest settlement has its name on the map, and houses that earn it at any distance. */
const NAMES_FROM = 5;
const GREAT = 12;
/** Closer than this one stands among the houses. */
const NAMES_UNTIL = 40;

/** Corners of a label on the screen. */
export type Label = [number, number, number, number];

/** Names of settlements, under their houses. The larger ones come first, those that would cover another name are left out. */
export function drawPlaces(ctx: CanvasRenderingContext2D, camera: Camera, places: readonly Settlement[], chosen: number, taken: Label[]): void {
  const { scale, width, height } = camera;
  if (scale > NAMES_UNTIL) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const shown = places.filter((s) => s.id === chosen || scale >= NAMES_FROM || (s.houses >= GREAT && scale >= NAMES_FROM * 0.6));
  shown.sort((a, b) => (b.id === chosen ? 1 : 0) - (a.id === chosen ? 1 : 0) || b.houses - a.houses || a.id - b.id);
  for (const s of shown) {
    const size = Math.round(Math.min(17, 10.5 + Math.min(scale, 16) * 0.16 + Math.min(20, s.houses) * 0.14));
    const x = camera.toScreenX(s.x);
    const y = camera.toScreenY(s.y + 1.1) + size * 0.8;
    if (x < -60 || y < -20 || x > width + 60 || y > height + 20) continue;
    ctx.font = `${size}px Georgia, 'Times New Roman', serif`;
    const half = ctx.measureText(s.name).width / 2 + 2;
    const label: Label = [x - half, y - size * 0.6, x + half, y + size * 0.6];
    if (taken.some((t) => label[0] < t[2] && label[2] > t[0] && label[1] < t[3] && label[3] > t[1])) continue;
    taken.push(label);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 3.5;
    ctx.strokeText(s.name, x, y);
    ctx.fillStyle = s.id === chosen ? BRICK : INK;
    ctx.fillText(s.name, x, y);
  }
  ctx.restore();
}
