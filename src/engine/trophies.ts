// Trophies (prototype TROPHIES, awardTrophies, renderTrophies, refreshStartTrophies; progression requirement 9).
// Pure: main.ts reads and writes `cq:v1:trophies` and `cq:v1:classwins` and passes today's date in.
// v1.6: Speedrun counts banished monsters (`defeated ≤ TROPHY_SPEED_FIGHTS`), since every route takes `cols` steps.
import { ClassIdSchema, ClassWinsSchema, TrophyHaveSchema, type ClassWins, type TrophyHave } from '../data/schema';
import { TROPHY_SPEED_FIGHTS } from './balance';
import { classDiff } from './difficulty';
import type { Omen, RunState, TrophyId } from './state';

export type { ClassWins, TrophyHave };

export type TrophyFacts = {
  won: boolean;
  raid: boolean;
  source: 'live' | 'cache' | 'demo';
  omen: Omen;
  bossDown: boolean;
  bossDmg: number;
  bossHpLeft: number | null;
  dodges: number;
  crits: number;
  relics: number;
  steps: number;
  defeated: number;
  chests: number;
  classWins: number;
  nightmare: boolean;
};

export type Trophy = { id: TrophyId; name: string; text: string; test: (f: TrophyFacts) => boolean };

/** The 14 trophies in the prototype's order and wording (game-rules.md "Trophies"). */
export const TROPHIES: readonly Trophy[] = [
  { id: 'first', name: 'First Exorcism', text: 'Win a run.', test: (f) => f.won },
  { id: 'self', name: 'Know Thyself', text: 'Win on your own live graph.', test: (f) => f.won && !f.raid && f.source !== 'demo' },
  { id: 'raider', name: 'Graph Raider', text: "Win a raid on a friend's graph.", test: (f) => f.won && f.raid },
  { id: 'blessed', name: 'Shipped Today', text: 'Win with the Commit Blessing.', test: (f) => f.won && f.omen === 'blessed' },
  { id: 'cursed', name: 'Against the Curse', text: 'Win under the Uncommitted Curse.', test: (f) => f.won && f.omen === 'cursed' },
  {
    id: 'flawless',
    name: 'Zero Regressions',
    text: 'Defeat the Phantom without taking damage.',
    test: (f) => f.bossDown && f.bossDmg === 0,
  },
  {
    id: 'close',
    name: 'Hotfix in Prod',
    text: 'Defeat the Phantom with 5 HP or less.',
    test: (f) => f.bossDown && f.bossHpLeft !== null && f.bossHpLeft <= 5,
  },
  { id: 'dodges', name: 'Untouchable', text: '10 perfect dodges in one run.', test: (f) => f.dodges >= 10 },
  { id: 'crits', name: 'Critical Path', text: '10 critical hits in one run.', test: (f) => f.crits >= 10 },
  { id: 'relics', name: 'Dependency Hell', text: 'Hold 4 relics in one run.', test: (f) => f.relics >= 4 },
  {
    id: 'speed',
    name: 'Speedrun',
    text: `Won after banishing ${TROPHY_SPEED_FIGHTS} monsters or fewer, the Phantom included.`,
    test: (f) => f.won && f.defeated <= TROPHY_SPEED_FIGHTS,
  },
  { id: 'nochest', name: 'No Dependencies', text: 'Win without opening a chest.', test: (f) => f.won && f.chests === 0 },
  { id: 'nightmare', name: 'Nightmare Mode', text: 'Win with a Nightmare class.', test: (f) => f.won && f.nightmare },
  { id: 'fullstack', name: 'Full Stack', text: 'Win with all four classes.', test: (f) => f.classWins >= 4 },
];

/** Stored trophies, validated; anything invalid reads as none held. */
export function trophyHave(raw: unknown): TrophyHave {
  const r = TrophyHaveSchema.safeParse(raw);
  return r.success ? r.data : {};
}

/** Stored class wins, validated; anything invalid reads as none. Unknown keys are dropped. */
export function classWinsOf(raw: unknown): ClassWins {
  const r = ClassWinsSchema.safeParse(raw);
  return r.success ? r.data : {};
}

const held = (have: TrophyHave): number => TROPHIES.filter((t) => have[t.id]).length;

/** The facts the trophies test (requirement 9.1); `classWins` counts known class ids in `wins`. */
export function trophyFacts(s: RunState, wins: ClassWins): TrophyFacts {
  const st = s.stats;
  return {
    won: s.status === 'won',
    raid: s.heroSet !== null,
    source: s.set.source,
    omen: s.hero.omen,
    bossDown: s.bossDown,
    bossDmg: st.bossDmg,
    bossHpLeft: st.bossHpLeft,
    dodges: st.dodges,
    crits: st.crits,
    relics: s.hero.relics.length,
    steps: st.steps,
    defeated: st.defeated,
    chests: st.chests,
    classWins: ClassIdSchema.options.filter((c) => wins[c]).length,
    nightmare: classDiff(s.hero.cls).stars === 4,
  };
}

/**
 * Awards trophies at the end of a run (requirements 9.2, 9.3): a win adds the class to the class wins first, then
 * every trophy not yet held whose test passes is added with `today`. Held trophies keep their date. Returns new
 * records and the new ids in trophy order; the inputs are not mutated.
 */
export function awardTrophies(
  s: RunState,
  haveRaw: unknown,
  winsRaw: unknown,
  today: string,
): { have: TrophyHave; wins: ClassWins; fresh: TrophyId[] } {
  const have: TrophyHave = { ...trophyHave(haveRaw) };
  const wins: ClassWins = { ...classWinsOf(winsRaw) };
  if (s.status === 'won') wins[s.hero.cls] = true;
  const facts = trophyFacts(s, wins);
  const fresh: TrophyId[] = [];
  for (const t of TROPHIES)
    if (!have[t.id] && t.test(facts)) {
      have[t.id] = today;
      fresh.push(t.id);
    }
  return { have, wins, fresh };
}

/** The results screen's trophy heading and grid (requirement 9.5). */
export function trophyList(
  haveRaw: unknown,
  fresh: readonly TrophyId[],
): { head: string; items: { id: TrophyId; name: string; text: string; got: boolean; isNew: boolean }[] } {
  const have = trophyHave(haveRaw);
  const k = TROPHIES.filter((t) => fresh.includes(t.id)).length;
  return {
    head: `TROPHIES ${held(have)}/${TROPHIES.length}` + (k > 0 ? ` · ${k} NEW` : ''),
    items: TROPHIES.map((t) => ({ id: t.id, name: t.name, text: t.text, got: !!have[t.id], isNew: fresh.includes(t.id) })),
  };
}

/** The start screen's trophy line (requirement 9.6); empty when none is held. */
export function startTrophyLine(haveRaw: unknown): string {
  const n = held(trophyHave(haveRaw));
  return n ? `Trophies earned in this browser: ${n} of ${TROPHIES.length}` : '';
}
