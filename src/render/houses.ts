import { CONFIG } from '../config.ts';
import type { House } from '../sim/houses.ts';
import { INK } from './palette.ts';

const WALL = '#a67c4d';
export const ROOF = '#c9a25c';

/** A log house with a gable roof, or as much of it as there are logs. (x, y) is the middle of its foot, `s` its width in pixels. */
export function drawHouse(ctx: CanvasRenderingContext2D, h: House, dye: string, x: number, y: number, s: number): void {
  const share = h.logs / CONFIG.people.houseLogs;
  const done = h.logs >= CONFIG.people.houseFrame;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(0.03, 1 / s);
  const wall = done ? 0.42 : 0.12 + 0.3 * share;
  if (s > 12) {
    ctx.fillStyle = 'rgba(59,38,22,0.18)';
    ctx.beginPath();
    ctx.ellipse(0.04, 0.02, 0.6, 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = WALL;
  ctx.fillRect(-0.42, -wall, 0.84, wall);
  ctx.strokeRect(-0.42, -wall, 0.84, wall);
  if (s > 14) {
    // Log by log.
    ctx.beginPath();
    for (let k = 1; k * 0.105 < wall; k++) {
      ctx.moveTo(-0.47, -k * 0.105);
      ctx.lineTo(0.47, -k * 0.105);
    }
    ctx.stroke();
  }
  if (done) {
    ctx.fillStyle = ROOF;
    ctx.beginPath();
    ctx.moveTo(-0.56, -0.38);
    ctx.lineTo(-0.3, -0.86);
    ctx.lineTo(0.3, -0.86);
    ctx.lineTo(0.56, -0.38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (s > 14) {
      ctx.beginPath();
      for (let k = -2; k <= 2; k++) {
        ctx.moveTo(k * 0.12, -0.84);
        ctx.lineTo(k * 0.2, -0.42);
      }
      // A roof that lets the rain in.
      if (share < 0.75) {
        ctx.moveTo(0.12, -0.72);
        ctx.lineTo(0.3, -0.52);
        ctx.moveTo(0.28, -0.72);
        ctx.lineTo(0.16, -0.5);
      }
      ctx.lineWidth *= 0.7;
      ctx.stroke();
    }
    // The door hanging is dyed like the cloaks of those who live here.
    ctx.fillStyle = dye;
    ctx.fillRect(-0.11, -0.3, 0.22, 0.3);
    if (s > 14) ctx.strokeRect(-0.11, -0.3, 0.22, 0.3);
  } else if (s > 9) {
    ctx.beginPath();
    ctx.moveTo(-0.42, 0);
    ctx.lineTo(-0.3, -0.7);
    ctx.moveTo(0.42, 0);
    ctx.lineTo(0.3, -0.7);
    ctx.stroke();
  }
  ctx.restore();
}
