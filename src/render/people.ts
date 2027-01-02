import { Action } from '../sim/brain.ts';
import type { Creature } from '../sim/creature.ts';
import { Trait } from '../sim/genome.ts';
import { hash2 } from '../sim/rng.ts';
import { Form, formOf } from '../sim/things.ts';
import { bestWeapon } from '../sim/work.ts';
import type { Pose } from './creatures.ts';
import { INK, ink } from './palette.ts';
import { thingColor } from './things.ts';

/** Dyes for the cloaks: every tribe has its own. As many as `DYES` in the simulation. */
const CLOAKS = [
  '#a4472f', '#3f6e8c', '#c08a2c', '#5d7a3c', '#7c5388', '#3d7f74', '#c47a86', '#5b5f7a', '#8a5a34', '#a3a83c', '#6b2f4a', '#3a3431',
];
const SKINS = ['#e2b88c', '#c99767', '#a87447', '#7d5231'];
const HAIR = ['#2c1b10', '#4b2f1a', '#7a4a22', '#8f8272'];

export function cloak(dye: number): string {
  return CLOAKS[dye]!;
}

/** From afar: a cloak and a head. `height` is the full height in pixels, (x, y) the middle of the body. */
export function drawPersonFigure(ctx: CanvasRenderingContext2D, c: Creature, dye: string, x: number, y: number, height: number): void {
  const h = height * 0.5;
  ctx.fillStyle = dye;
  ctx.beginPath();
  ctx.moveTo(x - h * 0.6, y + h);
  ctx.quadraticCurveTo(x - h * 0.42, y - h * 0.35, x, y - h * 0.4);
  ctx.quadraticCurveTo(x + h * 0.42, y - h * 0.35, x + h * 0.6, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = SKINS[Math.floor(c.genome[Trait.Tone]! * 3.99)]!;
  ctx.beginPath();
  ctx.arc(x, y - h * 0.66, h * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** A spear stands upright in the hand at (x, y), a knife points forward. */
function drawWeapon(ctx: CanvasRenderingContext2D, weapon: number, x: number, y: number, line: number): void {
  const spear = formOf(weapon) === Form.Hafted;
  ctx.strokeStyle = INK;
  if (spear) {
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(x - 0.03, y + 0.36);
    ctx.lineTo(x + 0.04, y - 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = thingColor(weapon);
  ctx.lineWidth = line;
  ctx.beginPath();
  if (spear) {
    ctx.moveTo(x + 0.055, y - 0.66);
    ctx.lineTo(x + 0.085, y - 0.49);
    ctx.lineTo(x + 0.005, y - 0.5);
  } else {
    ctx.moveTo(x + 0.17, y - 0.08);
    ctx.lineTo(x + 0.02, y + 0.03);
    ctx.lineTo(x, y - 0.03);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** Close up: a person in a tribal cloak, built by the genome. */
export function drawPersonSketch(ctx: CanvasRenderingContext2D, c: Creature, dye: string, pose: Pose, x: number, y: number, height: number): void {
  const g = c.genome;
  const child = c.age < c.maturity;
  const old = c.age > c.lifespan * 0.75;
  const resting = c.action === Action.Rest;
  const gathering = !c.hasTarget && (c.action === Action.Graze || (c.action === Action.Explore && !!c.mind?.job));
  const line = Math.max(0.012, 1.1 / height);
  const skin = SKINS[Math.floor(g[Trait.Tone]! * 3.99)]!;
  const hair = old ? HAIR[3]! : HAIR[Math.floor(g[Trait.Hue]! * 2.99)]!;
  const wide = 0.13 + 0.05 * g[Trait.Size]!;
  const head = child ? 0.135 : 0.105;
  const hip = 0.16;
  const foot = 0.5;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height * (pose.face >= 0 ? 1 : -1), height);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.fillStyle = ink(0.16);
  ctx.beginPath();
  ctx.ellipse(0.02, foot, 0.24, 0.035, 0, 0, Math.PI * 2);
  ctx.fill();
  if (resting) ctx.translate(0, 0.2);

  const limb = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, width: number, color: string) => {
    for (const [w, s] of [[width + line * 2, INK], [width, color]] as const) {
      ctx.strokeStyle = s;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(x2, y2, x3, y3);
      ctx.stroke();
    }
  };
  const swing = Math.sin(pose.stride * 0.7) * pose.moving * 0.13;
  if (resting) {
    limb(0, hip, 0.2, hip - 0.02, 0.2, 0.29, 0.055, skin);
    limb(0, hip, 0.26, hip + 0.04, 0.27, 0.29, 0.055, skin);
  } else {
    limb(-0.03, hip, -0.03 - swing * 0.3, 0.33, -0.03 - swing, foot, 0.055, skin);
    limb(0.03, hip, 0.05 + swing * 0.3, 0.33, 0.03 + swing, foot, 0.055, skin);
  }

  // Bends down to pick something up.
  const bend = gathering ? 0.55 : old ? 0.14 : 0;
  ctx.translate(0, hip);
  ctx.rotate(bend);
  ctx.translate(0, -hip);
  const reach = gathering ? 0.3 : 0.08 - swing;
  limb(-0.02, -0.17, -0.06 + swing * 0.5, 0, -0.04 + swing, 0.12, 0.045, skin);

  ctx.beginPath();
  ctx.moveTo(-0.05, -0.24);
  ctx.quadraticCurveTo(-wide - 0.02, -0.18, -wide - 0.03, 0.26);
  ctx.quadraticCurveTo(0, 0.31, wide + 0.03, 0.26);
  ctx.quadraticCurveTo(wide + 0.02, -0.18, 0.05, -0.24);
  ctx.closePath();
  ctx.fillStyle = dye;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Fur trim and pen folds, the same every time for the same person.
  ctx.fillStyle = 'rgba(244,234,208,0.55)';
  ctx.fillRect(-0.3, 0.2, 0.6, 0.12);
  // On a small figure the folds would hide the dye.
  if (height > 48) {
    ctx.strokeStyle = ink(0.5);
    ctx.lineWidth = line * 0.8;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const fx = -wide + k * wide * 0.5 + 0.02 * hash2(k, 7, c.id);
      ctx.moveTo(fx * 0.5, -0.12 + 0.08 * hash2(k, 8, c.id));
      ctx.lineTo(fx * 1.1, 0.24);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = line * 1.4;
  ctx.stroke();
  // Belt.
  ctx.lineWidth = 0.022;
  ctx.beginPath();
  ctx.moveTo(-wide + 0.005, 0.07);
  ctx.quadraticCurveTo(0, 0.1, wide - 0.005, 0.07);
  ctx.stroke();

  const weapon = c.mind ? bestWeapon(c.mind) : -1;
  if (weapon >= 0 && !resting) drawWeapon(ctx, weapon, 0.04 + reach, 0.12, line);
  limb(0.03, -0.17, 0.09 + reach * 0.4, -0.02, 0.04 + reach, 0.12, 0.045, skin);

  // Head: hair behind, face, eye, nose.
  const hy = -0.33;
  ctx.strokeStyle = INK;
  ctx.lineWidth = line * 1.2;
  ctx.fillStyle = hair;
  ctx.beginPath();
  const locks = 0.05 + 0.13 * g[Trait.Social]!;
  ctx.moveTo(head * 0.7, hy - head * 0.75);
  ctx.quadraticCurveTo(-head * 0.6, hy - head * 1.7, -head * 1.25, hy);
  ctx.quadraticCurveTo(-head * 1.35, hy + locks, -head * 0.75, hy + head * 0.5 + locks);
  ctx.lineTo(-head * 0.2, hy + head * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0.015, hy, head, -1.05, Math.PI * 1.15);
  ctx.quadraticCurveTo(-head * 0.4, hy - head * 0.5, head * 0.62, hy - head * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(head + 0.012, hy - 0.02);
  ctx.lineTo(head + 0.04, hy + 0.025);
  ctx.lineTo(head + 0.01, hy + 0.03);
  ctx.fill();
  ctx.stroke();
  const eye = 0.013 + 0.008 * g[Trait.Vision]!;
  ctx.beginPath();
  if (resting) {
    ctx.moveTo(head * 0.35, hy - 0.01);
    ctx.lineTo(head * 0.75, hy - 0.01);
    ctx.stroke();
  } else {
    ctx.fillStyle = INK;
    ctx.arc(head * 0.6, hy - 0.012, eye, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(head * 0.55, hy + head * 0.52);
  ctx.lineTo(head * 0.92, hy + head * 0.46);
  ctx.stroke();
  // A child's body is all head; grown men and women of some lines wear beards.
  if (!child && g[Trait.Curiosity]! * 1000 % 1 > 0.5) {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.moveTo(-head * 0.1, hy + head * 0.7);
    ctx.quadraticCurveTo(head * 0.5, hy + head * 2, head * 0.95, hy + head * 0.65);
    ctx.quadraticCurveTo(head * 0.5, hy + head * 0.85, -head * 0.1, hy + head * 0.7);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
