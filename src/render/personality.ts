// The hero's personality (prototype HERO_LINES, CLASS_LINES, heroLine, idleTick; requirements 9.1, 9.2, 10.1–10.3).
// Line pools and the idle schedule are pure: the caller passes the time, the random number, and reduced motion,
// and draws the result. The idle state is visual only and never touches `RunState`.
import type { ClassId, RaceId } from '../data/schema';
import { RACE_INFO } from '../engine';

/** The shared pool (requirement 9.1). */
export const HERO_LINES: readonly string[] = [
  'LGTM!',
  'Ship it!',
  'Works on my machine.',
  'It is not a bug, it is a feature.',
  'One more commit...',
  'Who wrote this? Oh. Me.',
  'git push and pray.',
];

/** One line per class, said when the class is chosen (requirement 7.4). */
export const CLASS_LINES: Readonly<Record<ClassId, string>> = {
  wanderer: 'My lantern sees every empty day.',
  knight: 'Hold the line. And the shield.',
  rogue: 'Three hits. Zero tests.',
  mage: 'Wait for the charge...',
};

/** Bubble times (ms): portrait and map lifetimes, map fade in and fade out (requirement 9.2). */
export const BUBBLE = { portraitMs: 2200, mapMs: 2400, fadeInMs: 120, fadeOutMs: 300 } as const;

/** Idle timing (ms, requirements 10.1, 10.2). */
export const IDLE = { fidgetAfter: 3500, fidgetEvery: 4500, zAfter: 14000, zEvery: 1600 } as const;

/** Hop length on the summary portrait (ms, requirement 7.2). */
export const PORTRAIT_HOP_MS = 380;

/** The shared lines, the race's two lines, and the class line. */
export function linePool(hero: { cls: ClassId; race: RaceId }): string[] {
  return [...HERO_LINES, ...RACE_INFO[hero.race].lines, CLASS_LINES[hero.cls]].filter(Boolean);
}

/** A line from `pool` for a random number `r` in [0, 1). */
export function pickLine(pool: readonly string[], r: number): string {
  if (!pool.length) return '';
  const i = Math.min(pool.length - 1, Math.max(0, Math.floor(r * pool.length)));
  return pool[i]!;
}

/** Map bubble alpha at `age` ms of a `max` ms bubble: fades in over 120 ms and out over the last 300 ms. */
export function bubbleAlpha(age: number, max: number = BUBBLE.mapMs): number {
  if (age < 0 || age >= max) return 0;
  if (age > max - BUBBLE.fadeOutMs) return (max - age) / BUBBLE.fadeOutMs;
  return Math.min(1, age / BUBBLE.fadeInMs);
}

/** Last input, last fidget, last "z", and the last idle hop (ms). */
export type IdleState = { last: number; action: number; z: number; hop: number };
export type IdleAction = { kind: 'fidget'; cls: ClassId } | { kind: 'z' };

export function makeIdle(now: number): IdleState {
  return { last: now, action: -Infinity, z: -Infinity, hop: -Infinity };
}

/** Any key or pointer input restarts the idle timer (requirement 10.3). */
export function idleReset(idle: IdleState, now: number): void {
  idle.last = now;
}

/**
 * The idle actions due at `now` while exploring: the class fidget after 3.5 s without input, at most every 4.5 s,
 * and a "z" after 14 s, every 1.6 s. Records their times in `idle`. Nothing with reduced motion.
 */
export function idleStep(idle: IdleState, now: number, cls: ClassId, reduced = false): IdleAction[] {
  if (reduced) return [];
  const out: IdleAction[] = [];
  const quiet = now - idle.last;
  if (quiet > IDLE.fidgetAfter && now - idle.action > IDLE.fidgetEvery) {
    idle.action = now;
    if (cls === 'rogue') idle.hop = now;
    out.push({ kind: 'fidget', cls });
  }
  if (quiet > IDLE.zAfter && now - idle.z > IDLE.zEvery) {
    idle.z = now;
    out.push({ kind: 'z' });
  }
  return out;
}
