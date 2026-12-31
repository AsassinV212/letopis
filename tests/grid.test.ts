import { expect, test } from 'vitest';
import { Grid } from '../src/sim/grid.ts';
import { Rng } from '../src/sim/rng.ts';

test('both ways to ask for neighbours agree with counting everybody', () => {
  const rng = new Rng(5);
  const items = Array.from({ length: 400 }, () => ({ x: rng.range(0, 100), y: rng.range(0, 100) }));
  const grid = new Grid<{ x: number; y: number }>(100);
  grid.rebuild(items);
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < 50; k++) {
    const x = rng.range(0, 100);
    const y = rng.range(0, 100);
    const r = rng.range(1, 30);
    const close = (o: { x: number; y: number }) => (o.x - x) ** 2 + (o.y - y) ** 2 <= r * r;
    const visited: typeof items = [];
    grid.near(x, y, r, (o) => {
      if (close(o)) visited.push(o);
    });
    const count = grid.within(x, y, r, out);
    expect(out.slice(0, count)).toEqual(visited);
    expect(new Set(visited)).toEqual(new Set(items.filter(close)));
  }
});
