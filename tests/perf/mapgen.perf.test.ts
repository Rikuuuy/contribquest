// Requirement 16.1: a 91-day map is generated in under 50 ms (median of 20 runs).
import { describe, expect, it } from 'vitest';
import { buildSet, parseApiResponse } from '../../src/data/normalize';
import { generateMap } from '../../src/mapgen/generate';
import { FIXTURES } from '../fixtures/profiles';

const RUNS = 20;
const BUDGET_MS = 50;

describe('mapgen performance', () => {
  it(`generates the dense fixture map with a median under ${BUDGET_MS} ms over ${RUNS} runs`, () => {
    const parsed = parseApiResponse(FIXTURES.veryDense!());
    if (!parsed.ok) throw new Error(parsed.error.message);
    const set = buildSet('veryDense', 'live', parsed.value.days, parsed.value.total, '2026-11-16T12:00:00.000Z');

    expect(generateMap(set).ok).toBe(true); // warm-up
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      const r = generateMap(set);
      times.push(performance.now() - t0);
      expect(r.ok).toBe(true);
    }
    times.sort((a, b) => a - b);
    const median = (times[RUNS / 2 - 1]! + times[RUNS / 2]!) / 2;
    expect(median).toBeLessThan(BUDGET_MS);
  });
});
