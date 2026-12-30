import { expect, test } from 'vitest';
import { CONFIG } from '../src/config.ts';

test('a year is a whole number of days', () => {
  expect(CONFIG.time.ticksPerYear % CONFIG.time.ticksPerDay).toBe(0);
});
