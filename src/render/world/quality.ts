// Quality levels and the frame-time step-down for the world renderer (v1.6, pure; requirement 25). No `three`
// import, so it is unit tested in Node.

export type Quality = 'high' | 'medium' | 'low' | 'potato';

/** Quality levels from best to worst; the step-down only moves right. */
export const QUALITY_ORDER: readonly Quality[] = ['high', 'medium', 'low', 'potato'];

/**
 * Per-level settings. `renderScale` scales the draw buffer against the CSS size (CSS upscales it, pixelated);
 * `antialias` only counts at renderer creation; `pointLights` is the used part of the light pool (1 = the lantern);
 * `fogLayers` is the number of fog-bank layers drawn; `ambient` turns the hero aura motes and other idle particles
 * on; `fpsCap` limits frames per second (0 = every animation frame); `onDemand` stops frames while nothing moves.
 * `potato` is for software renderers (SwiftShader, llvmpipe) and very slow devices.
 */
export const QUALITY = {
  high: { ratioCap: 2, renderScale: 1, antialias: true, shadows: true, shadowMap: 2048, fireflies: 1, particles: 1, ambient: true, pointLights: 4, fogLayers: 3, fpsCap: 0, onDemand: false },
  medium: { ratioCap: 1.5, renderScale: 1, antialias: true, shadows: true, shadowMap: 1024, fireflies: 1, particles: 1, ambient: true, pointLights: 4, fogLayers: 3, fpsCap: 0, onDemand: false },
  low: { ratioCap: 1, renderScale: 1, antialias: true, shadows: false, shadowMap: 0, fireflies: 0.5, particles: 0.5, ambient: true, pointLights: 4, fogLayers: 3, fpsCap: 30, onDemand: false },
  potato: { ratioCap: 1, renderScale: 0.5, antialias: false, shadows: false, shadowMap: 0, fireflies: 0, particles: 0.5, ambient: false, pointLights: 1, fogLayers: 1, fpsCap: 30, onDemand: true },
} as const satisfies Record<Quality, unknown>;

export const FRAME_BUDGET = {
  window: 120,
  slowMs: 22,
  minGapMs: 5000,
  mapCalls: 120,
  arenaCalls: 80,
  pointLights: 4,
  poolMap: 256,
  poolArena: 384,
  threeGzipKb: 180,
  phoneMedianMs: 33,
  /** Measured frames (after the warm-up) for the fast step-down check. */
  fastFrames: 60,
  /** Median over `fastFrames` above which quality drops straight to `low` (or `potato` from `low`). */
  fastMs: 33,
  /** Median over a full window at `potato` above which the session switches to the flat renderer. */
  flatMs: 40,
} as const;

/** Frames ignored after a scene is shown (shader compile and texture upload spikes). */
export const WARMUP_FRAMES = 60;

/** `potato` on a software renderer, else `medium` on a coarse pointer and `high` on a fine one (requirement 25.1). */
export function initialQuality(coarse: boolean, software = false): Quality {
  return software ? 'potato' : coarse ? 'medium' : 'high';
}

/** `min(devicePixelRatio, ratioCap)`; a ratio ≤ 0 or NaN counts as 1. */
export function pixelRatio(dpr: number, quality: Quality): number {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return Math.min(d, QUALITY[quality].ratioCap);
}

/** The draw-buffer ratio, `pixelRatio × renderScale`: 0.5 at `potato`, so the buffer is half the CSS size and CSS upscales it. */
export function drawRatio(dpr: number, quality: Quality): number {
  return pixelRatio(dpr, quality) * QUALITY[quality].renderScale;
}

/** Slack under the capped frame interval, so a 60 Hz display lands on every second callback at a 30 fps cap. */
export const CAP_SLACK_MS = 4;

/** True when a frame is due at `now` (ms) after the last drawn frame at `last` under the level's `fpsCap`. */
export function frameDue(now: number, last: number, quality: Quality): boolean {
  const cap = QUALITY[quality].fpsCap;
  return cap <= 0 || now - last >= 1000 / cap - CAP_SLACK_MS;
}

/** A fixed ring buffer of the last 120 frame times in ms. Once full, `median` sorts a preallocated copy (no allocation). */
export class FrameStats {
  readonly times = new Float32Array(FRAME_BUDGET.window);
  private readonly scratch = new Float32Array(FRAME_BUDGET.window);
  private next = 0;
  count = 0;

  push(ms: number): void {
    this.times[this.next] = ms;
    this.next = (this.next + 1) % this.times.length;
    if (this.count < this.times.length) this.count++;
  }

  /** Median of the stored samples (0 when empty). */
  median(): number {
    const n = this.count;
    if (n === 0) return 0;
    let s = this.scratch;
    if (n === this.times.length) {
      s.set(this.times);
      s.sort();
    } else s = this.times.slice(0, n).sort(); // only before the window fills (stats readout, not the frame check)
    return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
  }

  reset(): void {
    this.next = 0;
    this.count = 0;
  }
}

const DOWN: Readonly<Record<Quality, Quality>> = { high: 'medium', medium: 'low', low: 'potato', potato: 'potato' };
const FAST_DOWN: Readonly<Record<Quality, Quality>> = { high: 'low', medium: 'low', low: 'potato', potato: 'potato' };

/**
 * The quality for the next frame (requirement 25.2). Fast rule: when exactly the first 60 measured frames after a
 * reset are in and their median is over 33 ms, drop straight to `low` (`potato` from `low`), without the 5 s gap.
 * Gradual rule: one step down when the window is full, its median is over 22 ms, and at least 5 s passed since the
 * last change. Otherwise `current`; never steps up and never goes below `potato`.
 */
export function nextQuality(stats: FrameStats, current: Quality, now: number, lastChange: number): Quality {
  if (stats.count === FRAME_BUDGET.fastFrames && stats.median() > FRAME_BUDGET.fastMs) return FAST_DOWN[current];
  if (stats.count < FRAME_BUDGET.window) return current;
  if (now - lastChange < FRAME_BUDGET.minGapMs) return current;
  return stats.median() > FRAME_BUDGET.slowMs ? DOWN[current] : current;
}

/** True when `potato` still has a median over 40 ms across a full window: use the flat renderer for the session. */
export function shouldSwitchToFlat(stats: FrameStats, current: Quality): boolean {
  return current === 'potato' && stats.count >= FRAME_BUDGET.window && stats.median() > FRAME_BUDGET.flatMs;
}
