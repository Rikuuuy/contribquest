// Engine module: run state, step(), combat, timing tests, balance.
export const MODULE = 'engine';

export * from './balance';
export type * from './state';
export { rand } from './rand';
export { CLASS_INFO, heroClass, applyStats, chooseClass, fightHint, type ClassInfo } from './classes';
export { classDiff, pressure, timingPercent, classCardLine } from './difficulty';
export { modsOf, type Mods } from './mods';
export { TIER_NAMES, makeMonster, makeBoss, bossShardLine, sourceLabel, fightTreasure } from './monsters';
export { strikePlan, patternDamageMult, checkPhase2, STRIKE_LINE } from './patterns';
export { windows, createTest, grade, testDeadline, gradeText, GRADE_LABELS, type TestContext } from './qte';
export {
  startFight,
  startBossFight,
  startStrike,
  resolveStrike,
  startGuard,
  resolveGuard,
  winFight,
  loseFight,
  applyDuck,
} from './combat';
export { step, nextDeadline, resumeFight } from './step';
export { combatKey } from './input';
export { legalMoves, checkMove, applyMove, reveal, isVisible, collectShard, shardStatus, viewAhead, type MoveCheck } from './explore';
export { xpForLevel, levelFor, startingXp, auraTier, gainXp, collectWisp, restDay, openChest } from './progression';
export { makeTrait } from './trait';
export { omenFor, omenLog, enterMap, offerBlessing, BLESSING_TITLE } from './omen';
export { makeHero, newRun, endRun, type RunSettings } from './run';
export { RACE_NAMES, RACE_INFO, chooseRace, type RaceInfo } from './races';
export { RELICS, relicById, offerRelic, pickRelic, CHEST_TITLE, type Relic } from './relics';
export { SavedRunSchema, serialize, restore, continueLabel, type SavedRun } from './save';
export { summaryView, resultsView } from './views';
export {
  TROPHIES,
  trophyHave,
  classWinsOf,
  trophyFacts,
  awardTrophies,
  trophyList,
  startTrophyLine,
  type Trophy,
  type TrophyFacts,
} from './trophies';
export { makeSkillBot, skillGrade, type SkillBot } from './skillbot';
export { routeAction, playRun, MAX_ACTIONS, type Grader, type PlayResult } from './routebot';
