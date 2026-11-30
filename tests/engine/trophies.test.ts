// End of a run (requirement 8.1) and trophies (requirements 9.1–9.6).
import { describe, expect, it } from 'vitest';
import { endRun } from '../../src/engine/run';
import { step } from '../../src/engine/step';
import type { RunState } from '../../src/engine/state';
import { legalMoves } from '../../src/engine/explore';
import { makeFightRun, makeTestRun } from '../fixtures/run';
import {
  awardTrophies,
  startTrophyLine,
  TROPHIES,
  trophyFacts,
  trophyList,
  type TrophyFacts,
} from '../../src/engine/trophies';
import { TROPHY_SPEED_FIGHTS } from '../../src/engine/balance';
import type { TrophyId } from '../../src/engine/state';

/** A fight whose next `advance` ends it with `kind`. */
function ending(s: RunState, kind: 'win' | 'lose'): RunState {
  s.combat!.phase = 'wait';
  s.combat!.next = { kind };
  if (kind === 'win') s.combat!.m.hp = 0;
  else s.hero.hp = 0;
  return s;
}

describe('FR-PRO-3: endRun', () => {
  it('a win sets the status and emits won, then runEnded', () => {
    const s = makeTestRun();
    endRun(s, 'won');
    expect([s.status, s.killer]).toEqual(['won', null]);
    expect(s.events).toEqual([{ type: 'won' }, { type: 'runEnded', won: true }]);
  });

  it('a loss keeps the killer and emits lost, then runEnded', () => {
    const s = makeTestRun();
    endRun(s, 'lost', 'Merge Conflict Lich');
    expect([s.status, s.killer]).toEqual(['lost', 'Merge Conflict Lich']);
    expect(s.events).toEqual([{ type: 'lost' }, { type: 'runEnded', won: false }]);
  });

  it('a win never records a killer', () => {
    const s = makeTestRun();
    endRun(s, 'won', 'Nobody');
    expect(s.killer).toBeNull();
  });
});

describe('FR-COM-4: combat-timing ends the run through endRun', () => {
  it('loseFight: the monster that dealt the last hit is the killer', () => {
    const s = step(ending(makeFightRun(4), 'lose'), { type: 'advance' });
    expect([s.status, s.killer]).toEqual(['lost', 'Merge Conflict Lich']);
    expect(s.events.at(-1)).toEqual({ type: 'runEnded', won: false });
  });

  it('v1.6: winFight on the boss wins the run', () => {
    const s = step(ending(makeFightRun(5), 'win'), { type: 'advance' });
    expect([s.status, s.bossDown]).toEqual(['won', true]);
    expect(s.events.slice(-2)).toEqual([{ type: 'won' }, { type: 'runEnded', won: true }]);
  });

  it('v1.6: winFight on any other monster does not end the run', () => {
    const s = step(ending(makeFightRun(4), 'win'), { type: 'advance' });
    expect(s.status).toBe('exploring');
    expect(s.events.some((e) => e.type === 'runEnded')).toBe(false);
  });

  it('a finished run ignores further moves and fight actions', () => {
    const s = makeTestRun();
    endRun(s, 'won');
    const to = legalMoves(s)[0]!;
    for (const a of [{ type: 'move', to }, { type: 'attack' }, { type: 'advance' }] as const) {
      const r = step(s, a);
      expect(r.status).toBe('won');
      expect(r.events).toEqual([]);
    }
  });
});

/** Facts of a lost, empty run: no trophy passes. */
const BASE: TrophyFacts = {
  won: false,
  raid: false,
  source: 'live',
  omen: 'cursed',
  bossDown: false,
  bossDmg: 0,
  bossHpLeft: null,
  dodges: 0,
  crits: 0,
  relics: 0,
  steps: 13,
  defeated: 10,
  chests: 1,
  classWins: 0,
  nightmare: false,
};
const test = (id: TrophyId, f: Partial<TrophyFacts>): boolean => TROPHIES.find((t) => t.id === id)!.test({ ...BASE, ...f });

describe('FR-TRO-1: trophy conditions', () => {
  it('lists the 14 trophies in the prototype order', () => {
    expect(TROPHIES.map((t) => t.id)).toEqual([
      'first', 'self', 'raider', 'blessed', 'cursed', 'flawless', 'close',
      'dodges', 'crits', 'relics', 'speed', 'nochest', 'nightmare', 'fullstack',
    ]);
  });

  it('no trophy passes for a lost, empty run', () => {
    expect(TROPHIES.filter((t) => t.test(BASE)).map((t) => t.id)).toEqual([]);
  });

  const cases: [TrophyId, Partial<TrophyFacts>, Partial<TrophyFacts>][] = [
    ['first', { won: true }, { won: false }],
    ['self', { won: true }, { won: true, source: 'demo' }],
    ['self', { won: true, source: 'cache' }, { won: true, raid: true }],
    ['raider', { won: true, raid: true }, { won: false, raid: true }],
    ['blessed', { won: true, omen: 'blessed' }, { won: true, omen: 'cursed' }],
    ['cursed', { won: true, omen: 'cursed' }, { won: false, omen: 'cursed' }],
    ['flawless', { bossDown: true, bossDmg: 0 }, { bossDown: true, bossDmg: 1 }],
    ['close', { bossDown: true, bossHpLeft: 5 }, { bossDown: true, bossHpLeft: 6 }],
    ['close', { bossDown: true, bossHpLeft: 1 }, { bossDown: false, bossHpLeft: 1 }],
    ['dodges', { dodges: 10 }, { dodges: 9 }],
    ['crits', { crits: 10 }, { crits: 9 }],
    ['relics', { relics: 4 }, { relics: 3 }],
    ['nochest', { won: true, chests: 0 }, { won: true, chests: 1 }],
    ['nightmare', { won: true, nightmare: true }, { won: false, nightmare: true }],
    ['fullstack', { classWins: 4 }, { classWins: 3 }],
  ];
  for (const [id, yes, no] of cases)
    it(`${id}: ${JSON.stringify(yes)} passes, ${JSON.stringify(no)} does not`, () => {
      expect(test(id, yes)).toBe(true);
      expect(test(id, no)).toBe(false);
    });

  it('v1.6: Speedrun passes at defeated 6 and fails at 7; steps are not used', () => {
    expect(TROPHY_SPEED_FIGHTS).toBe(6);
    expect(test('speed', { won: true, defeated: 6, steps: 999 })).toBe(true);
    expect(test('speed', { won: true, defeated: 7, steps: 1 })).toBe(false);
    expect(test('speed', { won: false, defeated: 5 })).toBe(false);
  });

  it('trophyFacts reads the run', () => {
    const s = makeTestRun({ cls: 'rogue', relics: ['duck', 'linter'], omen: 'cursed' });
    endRun(s, 'won');
    const f = trophyFacts(s, { knight: true, rogue: true });
    expect(f).toMatchObject({ won: true, raid: false, source: 'demo', omen: 'cursed', relics: 2, classWins: 2, nightmare: true });
  });
});

describe('FR-TRO-1: awardTrophies', () => {
  const won = () => {
    const s = makeTestRun({ cls: 'knight', omen: 'blessed', defeated: 8 });
    s.stats.chests = 2;
    endRun(s, 'won');
    return s;
  };

  it('adds the class to the class wins only on a win', () => {
    expect(awardTrophies(won(), {}, {}, '2026-11-27').wins).toEqual({ knight: true });
    const lost = makeTestRun({ cls: 'knight' });
    endRun(lost, 'lost', 'Ghost');
    expect(awardTrophies(lost, {}, { mage: true }, '2026-11-27').wins).toEqual({ mage: true });
  });

  it('classWins ignores unknown keys, and the fourth class gives Full Stack', () => {
    const wins = { wanderer: true, rogue: true, mage: true, bard: true };
    expect(awardTrophies(won(), {}, wins, '2026-11-27').fresh).toContain('fullstack');
    expect(awardTrophies(won(), {}, { wanderer: true, bard: true, lute: true }, '2026-11-27').fresh).not.toContain('fullstack');
  });

  it('returns new ids in order, dated today, and never re-dates held ones', () => {
    const r = awardTrophies(won(), { first: '2026-01-02' }, {}, '2026-11-27');
    expect(r.fresh).toEqual(['blessed']);
    expect(r.have).toEqual({ first: '2026-01-02', blessed: '2026-11-27' });
  });

  it('treats invalid stored records as empty and does not mutate its inputs', () => {
    const have = { first: '2026-01-02' };
    awardTrophies(won(), have, {}, '2026-11-27');
    expect(have).toEqual({ first: '2026-01-02' });
    expect(awardTrophies(won(), 'nope', null, '2026-11-27').fresh).toEqual(['first', 'blessed']);
  });

  it('trophiesAwarded stores the ids in the ended run', () => {
    const s = step(won(), { type: 'trophiesAwarded', ids: ['first'] });
    expect(s.newTrophies).toEqual(['first']);
  });
});

describe('FR-TRO-2, FR-TRO-3: trophy texts', () => {
  it('the heading counts held trophies and the new ones', () => {
    expect(trophyList({}, []).head).toBe('TROPHIES 0/14');
    const l = trophyList({ first: '2026-01-02', crits: '2026-11-27' }, ['crits']);
    expect(l.head).toBe('TROPHIES 2/14 · 1 NEW');
    expect(l.items).toHaveLength(14);
    expect(l.items.find((t) => t.id === 'crits')).toMatchObject({ name: 'Critical Path', got: true, isNew: true });
    expect(l.items.find((t) => t.id === 'first')).toMatchObject({ got: true, isNew: false });
    expect(l.items.find((t) => t.id === 'speed')).toMatchObject({
      got: false,
      text: 'Won after banishing 6 monsters or fewer, the Phantom included.',
    });
  });

  it('the start line is empty with no trophies', () => {
    expect(startTrophyLine({})).toBe('');
    expect(startTrophyLine(null)).toBe('');
    expect(startTrophyLine({ first: '2026-01-02', self: '2026-01-02' })).toBe('Trophies earned in this browser: 2 of 14');
  });
});
