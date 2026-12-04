import { describe, expect, it } from 'vitest';
import { CAP_SLACK_MS, drawRatio, FRAME_BUDGET, frameDue, FrameStats, initialQuality, nextQuality, pixelRatio, QUALITY, QUALITY_ORDER, shouldSwitchToFlat, type Quality } from '../../src/render/world/quality';

/** A full window of `n` samples at `ms` each. */
function filled(ms: number, n: number = FRAME_BUDGET.window): FrameStats {
  const s = new FrameStats();
  for (let i = 0; i < n; i++) s.push(ms);
  return s;
}

describe('requirement 25.1: start', () => {
  it('starts at high on a fine pointer and medium on a coarse one', () => {
    expect(initialQuality(false)).toBe('high');
    expect(initialQuality(true)).toBe('medium');
    expect(initialQuality(false, false)).toBe('high');
    expect(initialQuality(true, false)).toBe('medium');
  });

  it('starts at potato on a software renderer, whatever the pointer', () => {
    expect(initialQuality(false, true)).toBe('potato');
    expect(initialQuality(true, true)).toBe('potato');
  });

  it('caps the pixel ratio per level and treats bad ratios as 1', () => {
    expect(pixelRatio(3, 'high')).toBe(2);
    expect(pixelRatio(3, 'medium')).toBe(1.5);
    expect(pixelRatio(3, 'low')).toBe(1);
    expect(pixelRatio(3, 'potato')).toBe(1);
    expect(pixelRatio(1, 'high')).toBe(1);
    expect(pixelRatio(0, 'high')).toBe(1);
    expect(pixelRatio(Number.NaN, 'high')).toBe(1);
  });

  it('matches the quality table in requirement 25.2', () => {
    expect(QUALITY.medium).toMatchObject({ ratioCap: 1.5, shadowMap: 1024, shadows: true });
    expect(QUALITY.low).toMatchObject({ ratioCap: 1, shadows: false, fireflies: 0.5, particles: 0.5 });
  });

  it('keeps high and medium as before and caps low at 30 fps', () => {
    for (const q of ['high', 'medium'] as const)
      expect(QUALITY[q]).toMatchObject({ renderScale: 1, antialias: true, shadows: true, fireflies: 1, particles: 1, ambient: true, pointLights: 4, fogLayers: 3, fpsCap: 0, onDemand: false });
    expect(QUALITY.high).toMatchObject({ ratioCap: 2, shadowMap: 2048 });
    expect(QUALITY.low).toMatchObject({ renderScale: 1, ambient: true, pointLights: 4, fogLayers: 3, fpsCap: 30, onDemand: false });
  });

  it('defines potato as the cheapest level', () => {
    expect(QUALITY.potato).toEqual({
      ratioCap: 1,
      renderScale: 0.5,
      antialias: false,
      shadows: false,
      shadowMap: 0,
      fireflies: 0,
      particles: 0.5,
      ambient: false,
      pointLights: 1,
      fogLayers: 1,
      fpsCap: 30,
      onDemand: true,
    });
    expect(QUALITY_ORDER).toEqual(['high', 'medium', 'low', 'potato']);
    for (const q of QUALITY_ORDER) expect(QUALITY[q].pointLights).toBeLessThanOrEqual(FRAME_BUDGET.pointLights);
  });
});

describe('FrameStats', () => {
  it('keeps the last 120 samples in a fixed buffer', () => {
    const s = new FrameStats();
    const buf = s.times;
    for (let i = 0; i < 300; i++) s.push(i < 180 ? 100 : 10);
    expect(s.count).toBe(120);
    expect(s.times).toBe(buf);
    expect(s.median()).toBe(10);
  });

  it('takes the median of an even and a partial window', () => {
    const s = new FrameStats();
    expect(s.median()).toBe(0);
    for (const v of [5, 1, 9]) s.push(v);
    expect(s.median()).toBe(5);
    s.push(7);
    expect(s.median()).toBe(6);
  });
});

describe('requirement 25.2: step-down', () => {
  it('does not change before 120 samples', () => {
    expect(nextQuality(filled(40, 119), 'high', 10_000, -Infinity)).toBe('high');
  });

  it('does not change within 5 s of the last change', () => {
    expect(nextQuality(filled(40), 'high', 10_000, 5_001)).toBe('high');
    expect(nextQuality(filled(40), 'high', 10_000, 5_000)).toBe('medium');
  });

  it('steps down one level when the median is 23 ms, not at 22 ms', () => {
    expect(nextQuality(filled(23), 'high', 10_000, -Infinity)).toBe('medium');
    expect(nextQuality(filled(23), 'medium', 10_000, -Infinity)).toBe('low');
    expect(nextQuality(filled(22), 'high', 10_000, -Infinity)).toBe('high');
  });

  it('steps from low to potato and never goes below potato', () => {
    expect(nextQuality(filled(23), 'low', 10_000, -Infinity)).toBe('potato');
    expect(nextQuality(filled(80), 'potato', 10_000, -Infinity)).toBe('potato');
  });

  it('never steps up', () => {
    const levels: Quality[] = ['high', 'medium', 'low', 'potato'];
    for (const q of levels) expect(nextQuality(filled(1), q, 10_000, -Infinity)).toBe(q);
  });
});

describe('requirement 25.2: fast step-down', () => {
  const fast = FRAME_BUDGET.fastFrames;

  it('drops straight to low when the first 60 measured frames have a median over 33 ms', () => {
    expect(nextQuality(filled(34, fast), 'high', 10_000, -Infinity)).toBe('low');
    expect(nextQuality(filled(34, fast), 'medium', 10_000, -Infinity)).toBe('low');
  });

  it('drops from low to potato and stays at potato', () => {
    expect(nextQuality(filled(34, fast), 'low', 10_000, -Infinity)).toBe('potato');
    expect(nextQuality(filled(34, fast), 'potato', 10_000, -Infinity)).toBe('potato');
  });

  it('does not wait for the 5 s gap', () => {
    expect(nextQuality(filled(34, fast), 'high', 10_000, 9_999)).toBe('low');
  });

  it('keeps the level at 33 ms or before 60 frames', () => {
    expect(nextQuality(filled(33, fast), 'high', 10_000, -Infinity)).toBe('high');
    expect(nextQuality(filled(80, fast - 1), 'high', 10_000, -Infinity)).toBe('high');
  });

  it('checks only at the 60th frame; later frames use the gradual rule', () => {
    expect(nextQuality(filled(34, fast + 1), 'high', 10_000, -Infinity)).toBe('high');
    expect(nextQuality(filled(34), 'high', 10_000, -Infinity)).toBe('medium');
  });
});

describe('flat switch', () => {
  it('switches when potato has a median over 40 ms across a full window', () => {
    expect(shouldSwitchToFlat(filled(41), 'potato')).toBe(true);
  });

  it('does not switch at 40 ms, before a full window, or above potato', () => {
    expect(shouldSwitchToFlat(filled(40), 'potato')).toBe(false);
    expect(shouldSwitchToFlat(filled(80, FRAME_BUDGET.window - 1), 'potato')).toBe(false);
    for (const q of ['high', 'medium', 'low'] as const) expect(shouldSwitchToFlat(filled(80), q)).toBe(false);
  });
});

describe('render scale and frame cap', () => {
  it('draws potato at half the capped ratio and the others at the full ratio', () => {
    expect(drawRatio(2, 'potato')).toBe(0.5);
    expect(drawRatio(1, 'potato')).toBe(0.5);
    expect(drawRatio(3, 'high')).toBe(2);
    expect(drawRatio(3, 'medium')).toBe(1.5);
    expect(drawRatio(3, 'low')).toBe(1);
  });

  it('draws every callback at high and medium', () => {
    for (const q of ['high', 'medium'] as const) expect(frameDue(1, 0, q)).toBe(true);
  });

  it('caps low and potato at 30 fps, every second callback on a 60 Hz display', () => {
    for (const q of ['low', 'potato'] as const) {
      expect(frameDue(1000 / 60, 0, q)).toBe(false);
      expect(frameDue(1000 / 30 - CAP_SLACK_MS, 0, q)).toBe(true);
      expect(frameDue((2 * 1000) / 60 - 0.5, 0, q)).toBe(true);
    }
  });
});
