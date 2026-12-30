import { attachInput } from './app/input.ts';
import { Camera } from './render/camera.ts';
import { MapLayer } from './render/mapLayer.ts';
import { Parchment } from './render/parchment.ts';
import { seedFromText } from './sim/rng.ts';
import { Biome, Terrain } from './sim/terrain.ts';

// Preview of the island alone; creatures and their fog arrive with the next part.
const seed = seedFromText(new URLSearchParams(location.search).get('seed') ?? '1');
const terrain = new Terrain(seed);
const cells = terrain.size ** 2;
const map = new MapLayer({
  terrain,
  known: new Uint8Array(cells).fill(1),
  trees: Float32Array.from(terrain.biome, (b, i) => (b === Biome.Forest ? terrain.moisture[i]! * 1.2 : 0)),
  herbs: Float32Array.from(terrain.biome, (b) => (b === Biome.Meadow ? 0.6 : 0.2)),
});
const parchment = new Parchment();
const camera = new Camera(terrain.size);
const canvas = document.querySelector<HTMLCanvasElement>('#map')!;
const ctx = canvas.getContext('2d')!;
let dpr = 1;

function resize(): void {
  dpr = Math.min(2, devicePixelRatio);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  camera.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();
camera.fit();
attachInput(canvas, camera, { tap() {} });

function frame(): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  parchment.draw(ctx, camera);
  map.draw(ctx, camera, dpr, 8);
  requestAnimationFrame(frame);
}
frame();
