import { hash2 } from '../sim/rng.ts';
import type { Camera } from './camera.ts';
import { PAPER_RGB } from './palette.ts';

const SIDE = 512;

/** Seamless parchment texture: broad stains, fine fibres, a few specks. */
function makeTexture(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(SIDE, SIDE);
  const noise = (x: number, y: number, cells: number, seed: number) => {
    const fx = (x / SIDE) * cells;
    const fy = (y / SIDE) * cells;
    const xi = Math.floor(fx);
    const yi = Math.floor(fy);
    const u = fx - xi;
    const v = fy - yi;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const at = (a: number, b: number) => hash2(a % cells, b % cells, seed);
    return (at(xi, yi) * (1 - su) + at(xi + 1, yi) * su) * (1 - sv) + (at(xi, yi + 1) * (1 - su) + at(xi + 1, yi + 1) * su) * sv;
  };
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const stain = noise(x, y, 5, 1) * 0.6 + noise(x, y, 13, 2) * 0.4 - 0.5;
      const fibre = noise(x, y * 0.25, 128, 3) - 0.5;
      const grain = hash2(x, y, 4) - 0.5;
      const shade = stain * 22 + fibre * 8 + grain * 7 - (hash2(x, y, 5) > 0.9994 ? 45 : 0);
      const i = (y * SIDE + x) * 4;
      image.data[i] = PAPER_RGB[0] + shade;
      image.data[i + 1] = PAPER_RGB[1] + shade;
      image.data[i + 2] = PAPER_RGB[2] + shade * 1.25;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export class Parchment {
  private readonly texture = makeTexture();
  private pattern: CanvasPattern | null = null;

  draw(ctx: CanvasRenderingContext2D, camera: Camera): void {
    this.pattern ??= ctx.createPattern(this.texture, 'repeat')!;
    // The sheet moves with the map; its grain changes scale only gently when zooming.
    const zoom = Math.sqrt(camera.scale / 6);
    this.pattern.setTransform(new DOMMatrix([zoom, 0, 0, zoom, camera.toScreenX(0), camera.toScreenY(0)]));
    ctx.fillStyle = this.pattern;
    ctx.fillRect(0, 0, camera.width, camera.height);
  }
}
