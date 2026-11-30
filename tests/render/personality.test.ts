import { describe, expect, it } from 'vitest';
import type { ClassId, RaceId } from '../../src/data/schema';
import { RACE_INFO } from '../../src/engine';
import {
  bubbleAlpha,
  CLASS_LINES,
  HERO_LINES,
  IDLE,
  idleReset,
  idleStep,
  linePool,
  makeIdle,
  pickLine,
  type IdleAction,
} from '../../src/render/personality';

const CLASSES: ClassId[] = ['wanderer', 'knight', 'rogue', 'mage'];
const RACES: RaceId[] = ['human', 'elf', 'orc', 'skeleton', 'vampire'];

describe('lines', () => {
  it('has the prototype shared pool and class lines', () => {
    expect(HERO_LINES).toEqual([
      'LGTM!',
      'Ship it!',
      'Works on my machine.',
      'It is not a bug, it is a feature.',
      'One more commit...',
      'Who wrote this? Oh. Me.',
      'git push and pray.',
    ]);
    expect(CLASS_LINES).toEqual({
      wanderer: 'My lantern sees every empty day.',
      knight: 'Hold the line. And the shield.',
      rogue: 'Three hits. Zero tests.',
      mage: 'Wait for the charge...',
    });
  });

  for (const cls of CLASSES)
    for (const race of RACES)
      it(`pools the shared lines, the ${race} lines, and the ${cls} line`, () => {
        const pool = linePool({ cls, race });
        expect(pool).toEqual([...HERO_LINES, ...RACE_INFO[race].lines, CLASS_LINES[cls]]);
        expect(pool).toHaveLength(10);
      });

  it('picks by the random number and stays in range', () => {
    const pool = linePool({ cls: 'mage', race: 'orc' });
    expect(pickLine(pool, 0)).toBe('LGTM!');
    expect(pickLine(pool, 0.999999)).toBe('Wait for the charge...');
    expect(pickLine(pool, 1)).toBe('Wait for the charge...');
    expect(pickLine(pool, 0.75)).toBe(pool[7]);
    expect(pickLine([], 0.5)).toBe('');
  });
});

describe('bubbleAlpha', () => {
  it('fades in over 120 ms and out over the last 300 ms of 2.4 s', () => {
    expect(bubbleAlpha(0)).toBe(0);
    expect(bubbleAlpha(60)).toBeCloseTo(0.5);
    expect(bubbleAlpha(120)).toBe(1);
    expect(bubbleAlpha(2100)).toBe(1);
    expect(bubbleAlpha(2250)).toBeCloseTo(0.5);
    expect(bubbleAlpha(2400)).toBe(0);
    expect(bubbleAlpha(-1)).toBe(0);
  });
});

describe('idleStep', () => {
  /** Steps every 100 ms from `from` to `to` and collects the action times. */
  function run(cls: ClassId, from: number, to: number, reduced = false): { t: number; a: IdleAction }[] {
    const idle = makeIdle(0);
    const out: { t: number; a: IdleAction }[] = [];
    for (let t = from; t <= to; t += 100) for (const a of idleStep(idle, t, cls, reduced)) out.push({ t, a });
    return out;
  }

  it('does nothing before 3.5 s without input', () => {
    expect(run('mage', 0, IDLE.fidgetAfter)).toEqual([]);
  });

  it('fidgets after 3.5 s and at most every 4.5 s', () => {
    const fidgets = run('knight', 0, 13000).filter((x) => x.a.kind === 'fidget');
    expect(fidgets.map((x) => x.t)).toEqual([3600, 8200, 12800]);
    expect(fidgets[0]!.a).toEqual({ kind: 'fidget', cls: 'knight' });
  });

  it('shows a "z" after 14 s, every 1.6 s', () => {
    const zs = run('wanderer', 0, 19000).filter((x) => x.a.kind === 'z');
    expect(zs.map((x) => x.t)).toEqual([14100, 15800, 17500]);
  });

  it('records the rogue hop with its fidget', () => {
    const idle = makeIdle(0);
    expect(idleStep(idle, 4000, 'rogue')).toEqual([{ kind: 'fidget', cls: 'rogue' }]);
    expect(idle.hop).toBe(4000);
    const mage = makeIdle(0);
    idleStep(mage, 4000, 'mage');
    expect(mage.hop).toBe(-Infinity);
  });

  it('restarts the timer on input', () => {
    const idle = makeIdle(0);
    idleReset(idle, 3000);
    expect(idleStep(idle, 6000, 'mage')).toEqual([]);
    expect(idleStep(idle, 6600, 'mage')).toEqual([{ kind: 'fidget', cls: 'mage' }]);
  });

  it('does nothing with reduced motion', () => {
    expect(run('rogue', 0, 30000, true)).toEqual([]);
  });
});
