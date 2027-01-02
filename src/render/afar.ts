import type { World } from '../sim/world.ts';
import { growth, type Creature } from '../sim/creature.ts';
import { isStanding, type House } from '../sim/houses.ts';
import type { Camera } from './camera.ts';
import { PALE, isHunter } from './creatures.ts';
import { INK, LAND, ROOF } from './palette.ts';
import { cloak } from './people.ts';

/**
 * Below this many pixels per tile the island is a map and everything on it a sign: creatures are dots, houses are roofs.
 * Signs of one colour go to the canvas as one path, which costs a fraction of drawing them one by one.
 */
export const AFAR = 9;

/** x, y and radius of every dot, by colour. Used over and over. */
const herds = new Map<string, number[]>();
const tribes = new Map<string, number[]>();

function put(dots: Map<string, number[]>, color: string, x: number, y: number, r: number): void {
  let list = dots.get(color);
  if (!list) dots.set(color, (list = []));
  list.push(x, y, r);
}

function drawDots(ctx: CanvasRenderingContext2D, dots: Map<string, number[]>, line: number): void {
  ctx.lineWidth = line;
  for (const [color, list] of dots) {
    if (!list.length) continue;
    ctx.beginPath();
    for (let i = 0; i < list.length; i += 3) {
      const r = list[i + 2]!;
      ctx.moveTo(list[i]! + r, list[i + 1]!);
      ctx.arc(list[i]!, list[i + 1]!, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    list.length = 0;
  }
}

/** Animals as specks, hunters dark and the others pale; people over them as larger dots in the dye of their tribe. */
export function drawCreaturesAfar(ctx: CanvasRenderingContext2D, camera: Camera, world: World, isSeen: (c: Creature) => boolean): void {
  const { width, height, scale } = camera;
  const unit = Math.min(3.2, 1 + scale * 0.27);
  for (const c of world.creatures) {
    const x = camera.toScreenX(c.x);
    const y = camera.toScreenY(c.y);
    if (x < -4 || y < -4 || x > width + 4 || y > height + 4 || !isSeen(c)) continue;
    const grown = 0.6 + 0.4 * growth(c);
    if (c.tribe) put(tribes, cloak(world.tribes.get(c.tribe)!.dye), x, y, unit * grown);
    else put(herds, isHunter(c) ? INK : LAND, x, y, unit * (0.28 + 0.14 * c.size) * grown);
  }
  ctx.strokeStyle = INK;
  ctx.globalAlpha = PALE;
  // A thin line, or a small dot would be nothing but ink.
  drawDots(ctx, herds, unit * 0.15);
  ctx.globalAlpha = 1;
  drawDots(ctx, tribes, unit * 0.23);
}

/** Houses as little roofs, those not finished yet as a square of logs. `s` is the width in pixels. */
export function drawHousesAfar(ctx: CanvasRenderingContext2D, camera: Camera, houses: readonly House[], s: number): void {
  if (!houses.length) return;
  ctx.beginPath();
  for (const h of houses) {
    const x = camera.toScreenX(h.x);
    const y = camera.toScreenY(h.y + 0.4);
    if (!isStanding(h)) {
      ctx.rect(x - s * 0.25, y - s * 0.35, s * 0.5, s * 0.35);
      continue;
    }
    ctx.moveTo(x - s * 0.4, y);
    ctx.lineTo(x - s * 0.4, y - s * 0.4);
    ctx.lineTo(x, y - s * 0.95);
    ctx.lineTo(x + s * 0.4, y - s * 0.4);
    ctx.lineTo(x + s * 0.4, y);
    ctx.closePath();
  }
  ctx.fillStyle = ROOF;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

/** Fires as tongues of flame: x, y and flicker (0..1) of each in `fires`, `s` is their height in pixels. */
export function drawHearthsAfar(ctx: CanvasRenderingContext2D, fires: readonly number[], s: number): void {
  if (!fires.length) return;
  for (const [part, color] of [[1, '#c4602f'], [0.55, '#e6ad4e']] as const) {
    ctx.beginPath();
    for (let i = 0; i < fires.length; i += 3) {
      const x = fires[i]!;
      const y = fires[i + 1]!;
      const flicker = fires[i + 2]!;
      const w = s * 0.4 * part;
      ctx.moveTo(x - w, y);
      ctx.quadraticCurveTo(x - w, y - s * 0.5 * part, x + (flicker - 0.5) * s * 0.3, y - s * (0.75 + 0.35 * flicker) * part);
      ctx.quadraticCurveTo(x + w, y - s * 0.5 * part, x + w, y);
      ctx.closePath();
    }
    ctx.fillStyle = color;
    ctx.fill();
  }
}
