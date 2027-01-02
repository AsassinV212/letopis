import { Action } from '../sim/brain.ts';
import type { World } from '../sim/world.ts';
import type { Camera } from './camera.ts';
import { BRICK, PAPER } from './palette.ts';
import { pathOf } from './signs.ts';

/** Fights closer to each other than this, in pixels, share one pair of swords. */
const APART = 26;

interface Point {
  x: number;
  y: number;
}

/** Enmity the way old maps show campaigns: an arrow from a party to where it goes, swords where people fight. */
export function drawWar(ctx: CanvasRenderingContext2D, camera: Camera, world: World, isSeen: (o: Point) => boolean): void {
  const parties = new Map<string, { people: Point[]; goal: Point }>();
  const fights: Point[] = [];
  for (const c of world.creatures) {
    if (!c.tribe) continue;
    const raid = c.mind!.job?.trip?.raid;
    if (raid && isSeen(c)) {
      const key = `${c.tribe}/${raid.tribe}`;
      const p = parties.get(key);
      if (p) p.people.push(c);
      else parties.set(key, { people: [c], goal: raid });
    }
    if (c.action !== Action.Hunt || c.targetId <= 0 || !world.byId.get(c.targetId)?.tribe || !isSeen(c)) continue;
    const at = { x: camera.toScreenX(c.x), y: camera.toScreenY(c.y) };
    if (fights.every((f) => Math.hypot(f.x - at.x, f.y - at.y) > APART)) fights.push(at);
  }
  if (!parties.size && !fights.length) return;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { people, goal } of parties.values()) arrow(ctx, camera, inTheMidst(people), goal);
  for (const { x, y } of fights) swords(ctx, x, y - Math.max(12, camera.scale * 0.9));
  ctx.restore();
}

/** Whoever is nearest to the middle of the party, so that the arrow never starts where nobody is. */
function inTheMidst(people: Point[]): Point {
  const x = people.reduce((sum, p) => sum + p.x, 0) / people.length;
  const y = people.reduce((sum, p) => sum + p.y, 0) / people.length;
  const off = (p: Point) => Math.hypot(p.x - x, p.y - y);
  return people.reduce((best, p) => (off(p) < off(best) ? p : best));
}

function arrow(ctx: CanvasRenderingContext2D, camera: Camera, from: Point, to: Point): void {
  const ax = camera.toScreenX(from.x);
  const ay = camera.toScreenY(from.y);
  const bx = camera.toScreenX(to.x);
  const by = camera.toScreenY(to.y);
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 24) return;
  const mx = (ax + bx) / 2 + (by - ay) * 0.14;
  const my = (ay + by) / 2 - (bx - ax) * 0.14;
  // The direction at the end of the curve.
  const ex = (bx - mx) / Math.hypot(bx - mx, by - my);
  const ey = (by - my) / Math.hypot(bx - mx, by - my);
  const head = Math.min(13, d * 0.4);
  for (const [color, line] of [[PAPER, 5.5], [BRICK, 2.6]] as const) {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx, my, bx - ex * head * 0.8, by - ey * head * 0.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - ex * head - ey * head * 0.5, by - ey * head + ex * head * 0.5);
    ctx.lineTo(bx - ex * head + ey * head * 0.5, by - ey * head - ex * head * 0.5);
    ctx.closePath();
    ctx.lineWidth = line - 2.6;
    if (ctx.lineWidth > 0.5 && color === PAPER) ctx.stroke();
    ctx.fill();
  }
}

function swords(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const size = 0.8;
  ctx.save();
  ctx.translate(x - 12 * size, y - 12 * size);
  ctx.scale(size, size);
  for (const [color, line] of [[PAPER, 6], [BRICK, 2.4]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = line;
    ctx.stroke(pathOf('raid'));
  }
  ctx.restore();
}
