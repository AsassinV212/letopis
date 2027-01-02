import { Form, Mat, formOf, materialOf } from '../sim/things.ts';
import { CROWN, INK, WOOD } from './palette.ts';

const COLORS: Record<number, string> = {
  [Mat.Stone]: '#a79d8d', [Mat.Flint]: '#6d6a66', [Mat.Wood]: '#8a5f3c', [Mat.Bone]: '#efe4c8', [Mat.Coal]: '#2d2723',
  [Mat.Ore]: '#a4583a', [Mat.Iron]: '#8795a0', [Mat.Meat]: '#b4553f', [Mat.RedBerry]: '#b23b2e', [Mat.BlueBerry]: '#44618f',
  [Mat.WhiteBerry]: '#efe8d2', [Mat.BrownMushroom]: '#94683c', [Mat.RedMushroom]: '#b8432f', [Mat.Root]: '#c08a4a',
  [Mat.Log]: WOOD, [Mat.Tree]: CROWN,
};

export function thingColor(t: number): string {
  return COLORS[materialOf(t)]!;
}

/** A small ink drawing of a thing around (x, y); `r` is half its size in pixels. */
export function drawThing(ctx: CanvasRenderingContext2D, t: number, x: number, y: number, r: number): void {
  const m = materialOf(t);
  const form = formOf(t);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(0.1, 0.9 / r);
  ctx.fillStyle = COLORS[m]!;
  const shape = (points: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  const dot = (cx: number, cy: number, size: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  const line = (width: number, color: string, ...p: number[]) => {
    ctx.save();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(p[0]!, p[1]!);
    ctx.lineTo(p[2]!, p[3]!);
    ctx.stroke();
    ctx.restore();
  };

  if (form === Form.Hafted) {
    line(0.3, INK, -0.9, 0.9, 0.45, -0.45);
    line(0.14, COLORS[Mat.Wood]!, -0.9, 0.9, 0.45, -0.45);
    shape([0.95, -0.95, 0.7, -0.2, 0.2, -0.7]);
  } else if (form === Form.Edge && m === Mat.Wood) {
    shape([-0.9, 0.65, -0.65, 0.9, 0.95, -0.95]);
  } else if (form === Form.Edge) {
    shape([-0.8, 0.7, -0.35, -0.2, 0.9, -0.85, 0.35, 0.35]);
    line(0.08, INK, -0.35, 0.3, 0.6, -0.55);
  } else if (m === Mat.Wood) {
    line(0.44, INK, -0.85, 0.5, 0.85, -0.45);
    line(0.28, COLORS[m]!, -0.85, 0.5, 0.85, -0.45);
    line(0.14, INK, 0.1, -0.05, 0.25, -0.6);
  } else if (m === Mat.Log) {
    line(0.75, INK, -0.6, 0.3, 0.55, -0.25);
    line(0.58, COLORS[m]!, -0.6, 0.3, 0.55, -0.25);
    ctx.fillStyle = '#e0c08a';
    dot(0.62, -0.28, 0.3);
    dot(0.62, -0.28, 0.12);
  } else if (m === Mat.Bone) {
    line(0.4, INK, -0.55, 0.45, 0.55, -0.45);
    dot(-0.75, 0.35, 0.24);
    dot(-0.5, 0.7, 0.24);
    dot(0.75, -0.35, 0.24);
    dot(0.5, -0.7, 0.24);
    line(0.26, COLORS[m]!, -0.6, 0.5, 0.6, -0.5);
  } else if (m === Mat.Meat) {
    ctx.beginPath();
    ctx.ellipse(-0.1, 0.05, 0.8, 0.55, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS[Mat.Bone]!;
    dot(0.2, -0.1, 0.2);
  } else if (m === Mat.BrownMushroom || m === Mat.RedMushroom) {
    ctx.fillStyle = COLORS[Mat.Bone]!;
    shape([-0.2, 0, 0.2, 0, 0.28, 0.85, -0.28, 0.85]);
    ctx.fillStyle = COLORS[m]!;
    ctx.beginPath();
    ctx.arc(0, 0.05, 0.8, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (m === Mat.Root) {
    line(0.1, '#5d7a3c', 0, -0.4, -0.35, -0.95);
    line(0.1, '#5d7a3c', 0, -0.4, 0.35, -0.95);
    shape([-0.42, -0.35, 0.42, -0.35, 0.2, 0.3, 0, 0.95, -0.2, 0.3]);
  } else if (m >= Mat.RedBerry) {
    line(0.1, '#5d7a3c', 0, 0, 0.1, -0.95);
    dot(-0.42, 0.3, 0.36);
    dot(0.42, 0.25, 0.36);
    dot(0, -0.25, 0.36);
  } else {
    shape([-0.85, 0.55, -0.7, -0.25, -0.1, -0.7, 0.6, -0.4, 0.85, 0.5]);
    line(0.07, m === Mat.Coal ? '#8b8177' : INK, -0.3, -0.35, 0, 0.2);
    // Veins of ore.
    if (m === Mat.Ore) {
      line(0.14, '#d9a35b', -0.5, 0.3, -0.05, 0.05);
      line(0.14, '#d9a35b', 0.1, -0.35, 0.5, 0.15);
    }
  }
  if (form === Form.Cooked) {
    line(0.09, INK, -0.35, 0.35, -0.1, 0.1);
    line(0.09, INK, 0.05, 0.4, 0.3, 0.15);
  }
  ctx.restore();
}

let glow: HTMLCanvasElement | null = null;

/** Light around a fire, up to `r` pixels away. It is painted once and then stamped. */
export function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  if (!glow) {
    glow = document.createElement('canvas');
    glow.width = glow.height = 128;
    const g = glow.getContext('2d')!;
    const light = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    light.addColorStop(0, '#ffd58a');
    light.addColorStop(1, 'rgba(255,190,110,0)');
    g.fillStyle = light;
    g.fillRect(0, 0, 128, 128);
  }
  ctx.drawImage(glow, x - r, y - r, r * 2, r * 2);
}

/** Logs, flames and, in a coal fire, a hotter heart. `flicker` in 0..1. */
export function drawHearth(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, flicker: number, hot: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.05, 1 / s);
  ctx.strokeStyle = '#7c2f1c';
  const flame = (w: number, h: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(-w, 0.05);
    ctx.quadraticCurveTo(-w * 1.1, -h * 0.5, (flicker - 0.5) * 0.25, -h);
    ctx.quadraticCurveTo(w * 1.1, -h * 0.45, w, 0.05);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  const h = 0.7 + 0.3 * flicker;
  flame(0.34, h, '#c4602f');
  ctx.stroke();
  flame(0.19, h * 0.6, hot ? '#fbeec4' : '#e6ad4e');
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(0.13, 1.6 / s);
  ctx.beginPath();
  ctx.moveTo(-0.42, 0.14);
  ctx.lineTo(0.42, -0.02);
  ctx.moveTo(-0.42, -0.02);
  ctx.lineTo(0.42, 0.14);
  ctx.stroke();
  ctx.restore();
}
