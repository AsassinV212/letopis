import { Action } from '../sim/brain.ts';
import { growth, type Creature } from '../sim/creature.ts';
import { TRAIT_COUNT, Trait } from '../sim/genome.ts';
import { hash2 } from '../sim/rng.ts';
import { INK, LAND, PAPER, ink } from './palette.ts';

/** Where a creature is shown; follows the simulated position smoothly between steps. */
export interface Pose {
  x: number;
  y: number;
  /** -1 facing left .. 1 facing right. */
  face: number;
  /** Walking phase, advances with distance. */
  stride: number;
  moving: number;
  seen: number;
}

/** What a chronicler could mix: ochre, sienna, brick, mauve, slate, verdigris, sage, olive. */
const PIGMENTS = [
  [199, 158, 88], [186, 124, 78], [168, 96, 76], [148, 108, 120],
  [112, 122, 142], [108, 140, 138], [130, 148, 108], [160, 152, 86],
] as const;

/** People are what one watches: animals are drawn with this much ink, unless the player has chosen one. */
export const PALE = 0.62;
/** The coat of a pale animal is nearly the colour of the land it stands on. */
const LAND_RGB = [211, 214, 166] as const;
const FADE = 0.55;
/** Ink of `PALE` strength on such a coat. Solid, or the legs would show through the body. */
const PALE_INK = '#626c61';

export function isHunter(c: Creature): boolean {
  return !c.tribe && c.genome[Trait.Diet]! >= 0.6;
}

/** The hue gene walks around the ring of pigments, the tone gene darkens the coat. `pale` washes it out. */
export function pelt(hue: number, tone: number, lightness = 0, pale = false): string {
  const p = hue * PIGMENTS.length;
  const from = PIGMENTS[Math.floor(p) % PIGMENTS.length]!;
  const to = PIGMENTS[(Math.floor(p) + 1) % PIGMENTS.length]!;
  const t = p - Math.floor(p);
  const shade = 1.18 - tone * 0.36 + lightness / 60;
  const fade = pale ? FADE : 0;
  const mix = (i: 0 | 1 | 2) => Math.round(Math.min(245, (from[i] * (1 - t) + to[i] * t) * shade) * (1 - fade) + LAND_RGB[i] * fade);
  return `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
}

/** Length of an animal, height of a person, in pixels. */
export function bodyLength(c: Creature, scale: number): number {
  const real = c.size * growth(c) * (c.tribe ? 0.95 : 0.42) * scale;
  // Seen from afar a creature is a sign on the map, not a speck to scale. On a small screen the signs shrink too.
  const sign = (c.tribe ? 3.5 + 4.5 * c.size * growth(c) : 2.3 + 1.4 * c.size * growth(c)) * Math.min(1, 0.35 + scale * 0.11);
  return Math.max(sign, real);
}

/** A small ink figure: body, head, legs. Hunters have a pointed head and a long tail. */
export function drawFigure(ctx: CanvasRenderingContext2D, c: Creature, pose: Pose, x: number, y: number, length: number, pale: boolean): void {
  const g = c.genome;
  const f = pose.face >= 0 ? 1 : -1;
  const half = length * 0.5;
  const thick = length * 0.3;
  const hunter = isHunter(c);
  ctx.globalAlpha = pale ? PALE : 1;
  ctx.fillStyle = pale ? (hunter ? PALE_INK : LAND) : pelt(g[Trait.Hue]!, g[Trait.Tone]!);
  ctx.beginPath();
  ctx.ellipse(x, y, half, hunter ? thick * 0.8 : thick, 0, 0, Math.PI * 2);
  if (hunter) {
    ctx.moveTo(x + f * half * 0.7, y - thick * 1.5);
    ctx.lineTo(x + f * half * 1.75, y - thick * 0.6);
    ctx.lineTo(x + f * half * 0.8, y - thick * 0.1);
    ctx.closePath();
  } else {
    ctx.moveTo(x + f * half * 1.45, y - thick);
    ctx.arc(x + f * half * 1.1, y - thick, half * 0.42, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (length < 4) {
    ctx.globalAlpha = 1;
    return;
  }
  const swing = Math.sin(pose.stride) * pose.moving * length * 0.12;
  ctx.beginPath();
  ctx.moveTo(x - half * 0.5, y + thick * 0.8);
  ctx.lineTo(x - half * 0.5 + swing, y + thick * 2);
  ctx.moveTo(x + half * 0.5, y + thick * 0.8);
  ctx.lineTo(x + half * 0.5 - swing, y + thick * 2);
  if (hunter) {
    ctx.moveTo(x - f * half * 0.9, y - thick * 0.2);
    ctx.quadraticCurveTo(x - f * half * 1.5, y, x - f * half * 1.8, y - thick * 1.3);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A naturalist's sketch in side view. Every proportion comes from the genome. */
export function drawSketch(ctx: CanvasRenderingContext2D, c: Creature, pose: Pose, x: number, y: number, length: number, pale: boolean): void {
  const pen = pale ? PALE_INK : INK;
  const g = c.genome;
  const speed = g[Trait.Speed]!;
  const vision = g[Trait.Vision]!;
  const diet = g[Trait.Diet]!;
  const curiosity = g[Trait.Curiosity]!;
  const social = g[Trait.Social]!;
  const hue = g[Trait.Hue]!;
  const tone = g[Trait.Tone]!;
  const resting = c.action === Action.Rest;
  const eating = c.action === Action.Graze && !c.hasTarget;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(length * (pose.face >= 0 ? 1 : -1), length);
  ctx.lineCap = ctx.lineJoin = 'round';
  const line = Math.max(0.018, 1.1 / length);

  const bodyRy = 0.2 + 0.09 * g[Trait.Size]! + 0.05 * (1 - speed);
  const legLength = 0.16 + 0.3 * speed;
  const legWidth = 0.075 - 0.03 * speed + 0.02 * g[Trait.Size]!;
  const sink = resting ? legLength * 0.75 : 0;
  const fill = pelt(hue, tone, 0, pale);
  const dark = pelt(hue, tone, -16, pale);
  const light = pelt(hue, tone, 13, pale);

  // Shadow on the ground.
  ctx.fillStyle = ink(0.14);
  ctx.beginPath();
  ctx.ellipse(0.03, bodyRy + legLength, 0.55, 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(0, sink);

  const leg = (hip: number, phase: number, color: string) => {
    const swing = Math.sin(pose.stride + phase) * pose.moving * 0.16;
    const lift = Math.max(0, Math.cos(pose.stride + phase)) * pose.moving * 0.05;
    const footY = bodyRy + legLength - lift - sink;
    const kneeX = hip + swing * 0.4 + 0.03;
    const kneeY = bodyRy * 0.6 + legLength * 0.45 - sink * 0.4;
    const limb = () => {
      ctx.beginPath();
      ctx.moveTo(hip, bodyRy * 0.45);
      ctx.quadraticCurveTo(kneeX, kneeY, hip + swing, footY);
      ctx.lineTo(hip + swing + 0.06, footY);
      ctx.stroke();
    };
    ctx.strokeStyle = pen;
    ctx.lineWidth = legWidth + line * 2;
    limb();
    ctx.strokeStyle = color;
    ctx.lineWidth = legWidth;
    limb();
    if (diet > 0.55) {
      ctx.strokeStyle = pen;
      ctx.lineWidth = line;
      ctx.beginPath();
      ctx.moveTo(hip + swing + 0.07, footY);
      ctx.lineTo(hip + swing + 0.13, footY + 0.025);
      ctx.stroke();
    }
  };
  leg(-0.24, Math.PI, dark);
  leg(0.33, 0, dark);

  // Tail: a tuft for slow bodies, a long rudder for fast ones.
  const tail = 0.14 + 0.38 * speed;
  ctx.strokeStyle = pen;
  ctx.lineWidth = 0.05 + line * 2;
  const wag = Math.sin(pose.stride * 0.5) * 0.05 * pose.moving;
  const tailPath = () => {
    ctx.beginPath();
    ctx.moveTo(-0.44, -bodyRy * 0.3);
    ctx.quadraticCurveTo(-0.5 - tail * 0.6, -bodyRy * 0.4 + 0.1, -0.48 - tail, -bodyRy - 0.08 + wag);
    ctx.stroke();
  };
  tailPath();
  ctx.strokeStyle = fill;
  ctx.lineWidth = 0.05;
  tailPath();

  // Body.
  ctx.beginPath();
  ctx.moveTo(-0.5, 0);
  ctx.bezierCurveTo(-0.5, -bodyRy * 1.25, 0.1, -bodyRy * 1.05, 0.38, -bodyRy * 1.15);
  ctx.bezierCurveTo(0.58, -bodyRy * 0.9, 0.55, bodyRy * 0.7, 0.3, bodyRy * 0.85);
  ctx.bezierCurveTo(0, bodyRy * 1.15, -0.5, bodyRy * 1.15, -0.5, 0);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.ellipse(0.02, bodyRy * 1.1, 0.5, bodyRy * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  // Coat: stripes on dark tones, spots on lighter ones; the layout is stable for a genome.
  const mark = Math.floor(g[TRAIT_COUNT]! * 1000);
  ctx.strokeStyle = ctx.fillStyle = dark;
  if (tone > 0.5) {
    ctx.lineWidth = 0.035 + 0.03 * tone;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const sx = -0.36 + k * 0.17 + hash2(k, 1, mark) * 0.04;
      ctx.moveTo(sx, -bodyRy * 1.2);
      ctx.quadraticCurveTo(sx - 0.05, -bodyRy * 0.4, sx + 0.02, bodyRy * (0.1 + 0.3 * hash2(k, 2, mark)));
    }
    ctx.stroke();
  } else {
    for (let k = 0; k < 9; k++) {
      ctx.beginPath();
      ctx.arc(-0.42 + 0.8 * hash2(k, 3, mark), -bodyRy + bodyRy * 1.2 * hash2(k, 4, mark), 0.02 + 0.035 * hash2(k, 5, mark), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Pen hatching under the belly.
  ctx.strokeStyle = ink(pale ? 0.3 : 0.5);
  ctx.lineWidth = line * 0.8;
  ctx.beginPath();
  for (let k = 0; k < 9; k++) {
    const hx = -0.42 + k * 0.1;
    ctx.moveTo(hx, bodyRy * 1.05);
    ctx.lineTo(hx + 0.07, bodyRy * 0.45);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = pen;
  ctx.lineWidth = line * 1.4;
  ctx.stroke();

  leg(-0.32, 0, fill);
  leg(0.24, Math.PI, fill);

  // Head: long and toothed for hunters, blunt for grazers.
  const headR = 0.17 + 0.03 * vision;
  ctx.translate(0.52, eating ? bodyRy * 0.55 : -bodyRy - 0.06);
  ctx.rotate(eating ? 0.55 : 0);
  const snout = 0.14 + 0.16 * diet;
  const snoutH = 0.12 - 0.045 * diet;
  const ear = 0.08 + 0.17 * curiosity;
  ctx.fillStyle = dark;
  ctx.lineWidth = line * 1.2;
  ctx.beginPath();
  ctx.moveTo(-headR * 0.75, -headR * 0.5);
  // Pointed ears on the wary, round on the sociable.
  ctx.quadraticCurveTo(-headR * (0.9 + social * 0.7), -headR - ear * 0.9, -headR * 0.3, -headR - ear);
  ctx.quadraticCurveTo(headR * 0.2 * social, -headR - ear * 0.6, headR * 0.1, -headR * 0.85);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0.9, Math.PI * 2 - 0.75);
  ctx.quadraticCurveTo(headR + snout * 0.7, -snoutH, headR + snout, 0.02);
  ctx.quadraticCurveTo(headR + snout, snoutH + 0.03, headR * 0.6, headR * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pen;
  ctx.beginPath();
  ctx.arc(headR + snout - 0.015, 0.02, 0.028, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = line;
  ctx.beginPath();
  ctx.moveTo(headR + snout * 0.85, 0.075);
  ctx.quadraticCurveTo(headR * 0.9, 0.1, headR * 0.55, 0.07);
  ctx.stroke();
  if (diet > 0.45) {
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const tx = headR + snout * (0.75 - k * 0.25);
      ctx.moveTo(tx - 0.018, 0.08);
      ctx.lineTo(tx, 0.08 + 0.03 + 0.03 * diet);
      ctx.lineTo(tx + 0.018, 0.08);
    }
    ctx.fill();
    ctx.stroke();
  }
  const eye = 0.032 + 0.055 * vision;
  if (resting) {
    ctx.beginPath();
    ctx.arc(headR * 0.3, -headR * 0.25, eye, 0.2, Math.PI - 0.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(headR * 0.3, -headR * 0.25, eye, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pen;
    ctx.beginPath();
    ctx.arc(headR * 0.3 + eye * 0.25, -headR * 0.25, eye * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
