// Entry point. Until the cutover, index.html redirects visitors to the prototype and this build runs at /next/.
// This file wires input and timers to the engine (v1.6: moves go through the route view, presentation 12.2).
import { musicModeFor, soundsFor, type ScreenId } from './audio/events';
import { createAudio } from './audio/sfx';
import { loadDemo } from './data/demo';
import { parseLaunch } from './data/launch';
import { loadingText, loadRun, type LoadDeps, type RunData } from './data/load';
import { clearRun, readClassWins, readRun, readTrophies, writeClassWins, writeRun, writeTrophies } from './data/runstore';
import { cleanUsername, validateUsername } from './data/username';
import { loadSettings, saveSettings, type Graphics } from './data/settings';
import {
  awardTrophies,
  combatKey,
  continueLabel,
  newRun,
  RACE_INFO,
  nextDeadline,
  restore,
  resultsView,
  serialize,
  startTrophyLine,
  step,
  trophyList,
  type Action,
  type InputEvent,
  type Mode,
  type RunState,
} from './engine';
import { createBackground } from './render/background';
import { $, show } from './render/dom';
import { whiteOut } from './render/fx';
import { calibratedOffset, pressError, recordHit, type HitLog } from './render/hit-meter';
import { hudView } from './render/hud';
import { isArrowKey, isMuteKey, relicKey, routeKey } from './render/input';
import { routeView, targetFor } from './render/map/route-view';
import { onReducedChange, REDUCED } from './render/motion';
import { PACING, Pacer, resolvedKind } from './render/pacing';
import { CLASS_LINES } from './render/personality';
import { allowsFlatSwitch, parseRendererParam, pickRenderer, probeGL } from './render/caps';
import { createFlatRenderer } from './render/flat';
import { createRenderer, type Renderer, type WorldModule } from './render/renderer';
import { createCombatScreen } from './render/screens/combat';
import { createMapScreen } from './render/screens/map';
import { createRelicOverlay } from './render/screens/relic';
import { renderResults } from './render/screens/results';
import { createStartScreen } from './render/screens/start';
import { createSummaryScreen } from './render/screens/summary';

let state: RunState | null = null;
/** `performance.now()` when the current test (by `testId`) was first rendered. */
let testStart = 0;
let testId = 0;
const timers: { deadline: ReturnType<typeof setTimeout> | null; advance: ReturnType<typeof setTimeout> | null } = {
  deadline: null,
  advance: null,
};
const listeners = new Set<(s: RunState) => void>();
/** True while the map screen is shown: movement, combat, and relic keys reach the run only then. */
let keysLive = false;
/** The mode of the test the last step's press went to (the charge sound); null when the step was no press. */
let lastPress: Mode | null = null;
const pacer = new Pacer();
/**
 * Timing feedback (requirement 17): the offset in ms subtracted from every press and release time (set by the
 * summary's slider and saved in settings), the hit-error history, and the error of the input the last step graded
 * against a target (null when it graded none).
 */
const timing: { offset: number; hits: HitLog; lastError: number | null } = {
  offset: 0,
  hits: { log: [], hist: [] },
  lastError: null,
};

/** Writes the run save; set by the page once storage is known (progression requirement 10.1). */
let saveRun: ((s: RunState) => void) | null = null;

/** Drops the run from memory and stops its timers. */
function dropRun(): void {
  clearTimers();
  state = null;
}

/** Starts driving a run (called by the screens once a run exists) and saves it. */
export function setRun(s: RunState): void {
  state = s;
  testId = -1;
  lastPress = null;
  saveRun?.(s);
  afterStep();
}

export function onState(fn: (s: RunState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function dispatch(action: Action): void {
  if (!state) return;
  const before = state.combat;
  state = step(state, action);
  timing.lastError = null;
  lastPress = action.type === 'press' && before?.phase === 'test' && before.test ? before.test.mode : null;
  if ((action.type === 'press' || action.type === 'release') && before?.phase === 'test' && before.test) {
    const e: InputEvent = { type: action.type === 'press' ? 'down' : 'up', t: action.t, key: action.key };
    const off = pressError(before.test, before.events, e);
    if (off !== null) {
      timing.hits = recordHit(timing.hits, { off, P: before.test.P, G: before.test.G });
      timing.lastError = off;
    }
  }
  // Every action except the timing inputs is saved: tiles, relic picks, fight ends, the run end (requirement 10.1).
  if (action.type !== 'press' && action.type !== 'release' && action.type !== 'timeout') saveRun?.(state);
  afterStep();
}

function afterStep(): void {
  if (!state) return;
  const c = state.combat;
  if (state.events.some((e) => e.type === 'fightStart')) pacer.reset();
  if (c && c.phase === 'test' && c.testId !== testId) {
    testId = c.testId;
    testStart = performance.now();
  }
  schedule();
  for (const fn of listeners) fn(state);
}

function clearTimers(): void {
  if (timers.deadline !== null) clearTimeout(timers.deadline);
  if (timers.advance !== null) clearTimeout(timers.advance);
  timers.deadline = timers.advance = null;
}

/**
 * During a test: sends `timeout` when the engine's next deadline passes, in test time (requirement 11.5).
 * In `wait`: sends `advance` after the pacing delay (requirement 12.1). A timer whose fight changed before it
 * fires sends nothing (requirement 12.3).
 */
function schedule(): void {
  clearTimers();
  const f = state?.combat;
  if (!state || state.status !== 'combat' || !f) return;
  const id = f.testId;
  if (f.phase === 'test') {
    const d = nextDeadline(state);
    if (!d) return;
    timers.deadline = setTimeout(
      () => {
        timers.deadline = null;
        if (state?.combat?.testId === id && state.combat.phase === 'test') dispatch(d.action);
      },
      Math.max(0, testStart + d.t - performance.now()),
    );
  } else if (f.phase === 'wait') {
    const ms = pacer.delayFor({ fight: f, events: state.events, resolved: resolvedKind(state.events, f.next) });
    timers.advance = setTimeout(() => {
      timers.advance = null;
      if (state?.status === 'combat' && state.combat?.testId === id && state.combat.phase === 'wait') dispatch({ type: 'advance' });
    }, ms);
  }
}

const inTest = (): boolean => state?.status === 'combat' && state.combat?.phase === 'test';
/** Test time of an input, after the timing offset (requirement 17.5). */
const testTime = (timeStamp: number): number => timeStamp - testStart - timing.offset;

/** True while typing in a text field, where letter keys must reach the field. */
function typing(t: EventTarget | null): boolean {
  const el = t as { tagName?: unknown; isContentEditable?: unknown } | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true);
}

/**
 * Combat keys go through `combatKey` while a fight is shown and movement keys are ignored (FR-COM-6). While a
 * relic offer is open, 1, 2, 3 pick a relic. Otherwise Arrow keys and W, D, S pick a branch through `routeKey`
 * and `targetFor`; a branch with no legal move sends nothing (FR-MOV-1, FR-MOV-8).
 */
function onKeyDown(e: KeyboardEvent): void {
  if (!state || !keysLive || typing(e.target)) return;
  if (state.status === 'combat') {
    const k = combatKey(e.key);
    if (!k) return;
    e.preventDefault();
    if (e.repeat) return;
    if (inTest()) {
      if (k === 'hit') dispatch({ type: 'press', t: testTime(e.timeStamp), key: e.key.toLowerCase() });
    } else if (state.combat?.phase === 'choose') dispatch({ type: 'attack' });
    return;
  }
  if (state.status === 'relic') {
    const i = relicKey(e.key);
    if (i !== null) {
      e.preventDefault();
      dispatch({ type: 'pickRelic', i });
    }
    return;
  }
  if (state.status !== 'exploring') return;
  if (isArrowKey(e.key)) e.preventDefault();
  const branch = routeKey(e.key);
  const to = branch ? targetFor(routeView(state), branch) : null;
  if (to) {
    e.preventDefault();
    dispatch({ type: 'move', to });
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (!keysLive || !inTest() || combatKey(e.key) !== 'hit') return;
  dispatch({ type: 'release', t: testTime(e.timeStamp), key: e.key.toLowerCase() });
}

/** Pointer input on the "Now!" button or the test area. */
export function bindPointer(el: HTMLElement): void {
  el.addEventListener('pointerdown', (e) => {
    if (!inTest()) return;
    e.preventDefault();
    dispatch({ type: 'press', t: testTime(e.timeStamp), key: 'pointer' });
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const)
    el.addEventListener(ev, (e) => {
      if (inTest()) dispatch({ type: 'release', t: testTime(e.timeStamp), key: 'pointer' });
    });
}

document.addEventListener('keydown', onKeyDown);
document.addEventListener('keyup', onKeyUp);

/** Loads the world renderer chunk (and `three`) on demand; the start screen never waits for it (requirement 25.7). */
export function loadWorld(): Promise<WorldModule> {
  return import('./render/world/index');
}

// ---------- The /next/ page (presentation spec, v1.6) ----------

/**
 * Wires the /next/ page: a run starts from a live username (through `loadRun`), "Play the demo", or the launch URL
 * (`?demo`, `?u=`); the map screen, the combat panel, the relic overlay, and the results screen draw every state. The flat renderer draws
 * at once; the world renderer loads in the background and replaces it unless `?renderer=flat` or no WebGL 2
 * (requirement 24.1). A failing world renderer swaps back to flat with the same state (requirement 24.2).
 */
function mountNext(): void {
  const settings = loadSettings(globalThis.localStorage ?? null);
  timing.offset = settings.offset ?? 0;
  timing.hits = { log: [], hist: [...(settings.hist ?? [])] };
  const screen = createMapScreen({
    dispatch,
    onHeroTap: () => audio.play('wisp'),
    onIdle: (act) => {
      if (act.kind === 'fidget' && act.cls === 'knight') audio.play('block');
    },
  });
  const combat = createCombatScreen({
    dispatch,
    testStart: () => testStart,
    offset: () => timing.offset,
    hits: () => timing.hits,
  });
  const relic = createRelicOverlay((i) => dispatch({ type: 'pickRelic', i }));
  let fresh = false;
  /** Whether the current map entry plays the rise (requirement 1.6). */
  let entryRise = false;
  let blessing: ReturnType<typeof setTimeout> | null = null;
  let raceLine: ReturnType<typeof setTimeout> | null = null;
  const teaser = document.getElementById('teaser');
  const bgCanvas = document.getElementById('bg');
  const background = bgCanvas instanceof HTMLCanvasElement ? createBackground(bgCanvas) : null;
  const storage = globalThis.localStorage ?? null;
  saveRun = (s) => writeRun(storage, serialize(s));
  const audio = createAudio(() => settings.mute);
  const soundBtn = document.getElementById('btn-sound');
  let screenId: ScreenId = 'start';

  /** Shows a screen and sets its music (requirement 14.2). */
  function showScreen(id: ScreenId): void {
    screenId = id;
    keysLive = id === 'map';
    show(`screen-${id}`);
    audio.setMode(musicModeFor(id, state));
    if (id !== 'map') audio.setLowHp(false);
  }

  function refreshSoundBtn(): void {
    if (!soundBtn) return;
    soundBtn.textContent = `Sound: ${settings.mute ? 'off' : 'on'} (M)`;
    soundBtn.setAttribute('aria-pressed', String(!settings.mute));
  }

  /** Toggles mute, ramps the master gain, and saves the setting (requirement 14.5). */
  function toggleMute(): void {
    audio.init();
    settings.mute = !settings.mute;
    audio.setMute(settings.mute);
    saveSettings(storage, settings);
    refreshSoundBtn();
  }

  // Audio starts on the first key or pointer input (requirement 14.4); later inputs resume a suspended context.
  for (const ev of ['pointerdown', 'keydown'] as const) addEventListener(ev, () => audio.init(), { capture: true });
  soundBtn?.addEventListener('click', toggleMute);
  document.addEventListener('keydown', (e) => {
    if (!e.repeat && isMuteKey(e)) toggleMute();
  });
  document.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest?.('button');
    if (b && b.id !== 'btn-qte' && b.id !== 'btn-sound') audio.play('ui');
  });
  refreshSoundBtn();
  audio.setMode('menu');
  const demoMap = newRun(loadDemo(() => Date.now()), null, settings);

  const makeFlat = (host: HTMLElement): Renderer => createFlatRenderer(host, { testStart: () => testStart, reduced: REDUCED });
  let renderer: Renderer = makeFlat(teaser ?? $('#map-host'));

  /** Shows the current renderer on the visible screen: the map or fight, or the start screen's teaser. */
  function showRenderer(): void {
    if (state && !$('#screen-map').hidden) screen.setRenderer(renderer);
    else if (teaser && demoMap.ok && !$('#screen-start').hidden) {
      renderer.mount(teaser);
      renderer.showTeaser(demoMap.value.map);
    }
  }

  /** Replaces the renderer; the run state is untouched and the new one is shown with it. */
  function useRenderer(r: Renderer, disposeOld = true): void {
    if (r === renderer) return;
    if (disposeOld) renderer.dispose();
    renderer = r;
    r.setReduced(REDUCED);
    showRenderer();
  }

  onReducedChange((on) => renderer.setReduced(on));
  showRenderer();
  const glProbe = probeGL();
  // A software renderer also composites the page on the CPU: the fight overlay's backdrop blur alone cost about
  // 100 ms a frame on SwiftShader at 1280x720, so style.css drops it under this class (requirement 25.11).
  document.documentElement.classList.toggle('soft-gpu', glProbe.software);
  const param = parseRendererParam(location.search);
  /** Bumped by every renderer pick, so a world renderer that finishes loading after a newer pick is dropped. */
  let pickId = 0;

  /**
   * Applies the renderer choice (requirements 24.1, 25.9): `?renderer=` wins over the Graphics setting. "Simple 2D"
   * shows the flat renderer at once; Auto and "3D" load the world renderer in the background, and only Auto lets a
   * too-slow world renderer hand over to flat.
   */
  function pickGraphics(): void {
    const id = ++pickId;
    const kind = pickRenderer({ param, webgl2: glProbe.webgl2, setting: settings.graphics });
    if (kind === 'flat') {
      if (renderer.kind !== 'flat') useRenderer(makeFlat(teaser ?? $('#map-host')));
      return;
    }
    void createRenderer('world', {
      host: teaser ?? $('#map-host'),
      createFlat: makeFlat,
      coarse: globalThis.matchMedia?.('(pointer: coarse)').matches ?? false,
      software: glProbe.software,
      reduced: REDUCED,
      flatSwitch: allowsFlatSwitch(param, settings.graphics),
      loadWorld,
      // The failed world renderer is already disposed by createRenderer.
      onSwap: (flat) => (id === pickId ? useRenderer(flat, false) : flat.dispose()),
      onNotice: (line) => screen.notice(line),
    }).then((r) => (r.kind === 'world' && id === pickId ? useRenderer(r) : r.dispose()));
  }

  /** The Graphics setting changed on the start screen or the summary: save it, show it on both, re-pick. */
  function setGraphics(g: Graphics): void {
    if (g === settings.graphics) return;
    settings.graphics = g;
    saveSettings(storage, settings);
    refreshGraphics();
    pickGraphics();
  }

  function refreshGraphics(): void {
    startScreen.setGraphics(settings.graphics, param !== null);
    summary.setGraphics(settings.graphics, param !== null);
  }

  /** Shows the start screen with the trophy line and, when a valid save exists, the Continue button (15.2). */
  function showStart(error: string | null = null, demoLink = true): void {
    startScreen.error(error, demoLink);
    const saved = restore(readRun(storage));
    startScreen.setContinue(saved ? continueLabel(serialize(saved)) : null);
    startScreen.setTrophyLine(startTrophyLine(readTrophies(storage)));
    showScreen('start');
    showRenderer();
  }

  /** Builds the run for loaded data; a map that fails validation returns to the start screen (requirement 1.4). */
  function begin(data: RunData): void {
    const r = newRun(data.set, data.heroSet, settings);
    if (!r.ok) return showStart(r.error.message);
    showSummary(r.value);
  }

  const runOptions = () => ({ calm: settings.calm, assist: settings.assist });
  const refreshCalib = (note?: string) => summary.calib(timing.offset, timing.hits.hist, note);

  /** The summary for a new run (requirement 7.3); the run is driven, but the map screen is not drawn yet. */
  function showSummary(run: RunState): void {
    showScreen('summary');
    setRun(run);
    refreshCalib();
    $('#btn-enter').focus({ preventScroll: true });
  }

  const summary = createSummaryScreen({
    onRace: (race) => {
      if (!state || state.stats.steps > 0) return;
      settings.heroRace = race;
      saveSettings(storage, settings);
      dispatch({ type: 'chooseRace', race });
      summary.react(RACE_INFO[race].lines[0]);
      summary.focusChosen('race');
    },
    onClass: (cls) => {
      if (!state || state.stats.steps > 0) return;
      settings.heroClass = cls;
      saveSettings(storage, settings);
      dispatch({ type: 'chooseClass', cls });
      summary.react(CLASS_LINES[cls]);
      audio.play('levelup');
      summary.focusChosen('class');
    },
    onOptions: (o) => {
      settings.calm = o.calm;
      settings.assist = o.assist;
      saveSettings(storage, settings);
      dispatch({ type: 'setOptions', opts: o });
    },
    onOffset: (ms) => {
      settings.offset = ms;
      timing.offset = ms;
      saveSettings(storage, settings);
      refreshCalib();
    },
    onCalibrate: () => {
      const v = calibratedOffset(timing.offset, timing.hits.hist);
      if (v === null) return refreshCalib();
      timing.offset = settings.offset = v;
      timing.hits = { log: timing.hits.log, hist: [] };
      settings.hist = [];
      saveSettings(storage, settings);
      refreshCalib('Calibrated. Your presses are now measured against your own timing.');
    },
    onEnter: () => {
      if (state) enter(true);
    },
    onBack: leaveRun,
    onPoke: () => audio.play('wisp'),
    onGraphics: setGraphics,
  });

  /**
   * "New username" and "Different username" (requirement 11.2): removes the v2 save, drops the run, and shows the
   * start screen (without the Continue button) with the username field focused.
   */
  function leaveRun(): void {
    clearRun(storage);
    dropRun();
    showStart();
    startScreen.focus();
  }

  function startDemo(): void {
    begin({ set: loadDemo(() => Date.now()), heroSet: null });
  }

  const loadDeps: LoadDeps = { fetch: (...a) => globalThis.fetch(...a), storage, now: () => Date.now() };
  /** Bumped by every load, so a load the player has left behind is dropped when it finishes. */
  let loadId = 0;

  /**
   * Live usernames (requirements 1.3, 1.4): invalid names stay on the start screen with their error; otherwise the
   * loading screen shows `loadingText` until `loadRun` resolves, and a failure returns with the error and demo link.
   */
  async function startLive(rawName: string, rawFriend: string): Promise<void> {
    const name = validateUsername(rawName, 'self');
    if (!name.ok) return startScreen.error(name.error.message, false);
    const friendRaw = cleanUsername(rawFriend);
    if (friendRaw) {
      const f = validateUsername(friendRaw, 'friend');
      if (!f.ok) return startScreen.error(f.error.message, false);
    }
    const friend = friendRaw && friendRaw.toLowerCase() !== name.value.toLowerCase() ? friendRaw : null;
    const id = ++loadId;
    startScreen.error(null);
    startScreen.setLoading(loadingText(name.value, friend));
    showScreen('loading');
    const r = await loadRun(name.value, friend, loadDeps);
    if (id !== loadId || screenId !== 'loading') return;
    if (!r.ok) return showStart(r.error.message);
    begin(r.value);
  }

  const startScreen = createStartScreen({
    onSubmit: (u, f) => void startLive(u, f),
    onDemo: startDemo,
    onContinue: () => {
      const s = restore(readRun(storage));
      if (!s) return showStart();
      // A finished run opens its results; any other continues on the map without the rise (FR-SAV-1).
      if (s.status === 'won' || s.status === 'lost') setRun(s);
      else enter(false, () => setRun(s));
    },
    onGraphics: setGraphics,
  });

  /**
   * Map entry (requirements 1.6, 9.3): shows the map, runs `prep` (which may start or reset the run), dispatches
   * `enterMap`, plays the rise unless reduced motion is on or `animate` is false (a continued run), focuses the map,
   * and after the rise has the hero say the race's first line if the run is still exploring.
   */
  function enter(animate: boolean, prep?: () => void): void {
    if (raceLine !== null) clearTimeout(raceLine);
    raceLine = null;
    showScreen('map');
    fresh = true;
    entryRise = animate && !REDUCED;
    screen.setRenderer(renderer, entryRise);
    if (entryRise) audio.play('rise');
    prep?.();
    dispatch({ type: 'enterMap' });
    $('#map-host').focus({ preventScroll: true });
    if (animate)
      raceLine = setTimeout(() => {
        raceLine = null;
        if (state?.status === 'exploring' && screenId === 'map') screen.say(RACE_INFO[state.hero.race].lines[0]);
      }, PACING.raceLine);
  }

  onState((s) => {
    if (timing.lastError !== null) {
      settings.hist = [...timing.hits.hist];
      saveSettings(storage, settings);
    }
    if (screenId === 'summary') return summary.render(s, runOptions());
    // Trophies once, on the step that ends the run (requirements 9.2–9.4); the only clock read is today's date.
    const end = s.events.find((e) => e.type === 'runEnded');
    const award = end ? awardTrophies(s, readTrophies(storage), readClassWins(storage), new Date().toISOString().slice(0, 10)) : null;
    if (award) {
      writeTrophies(storage, award.have);
      writeClassWins(storage, award.wins);
    }
    // Sounds for the step's events, on their effect timing; the music follows the screen and fight.
    const ctx = { test: s.combat?.test ?? null, press: lastPress, newTrophies: award?.fresh.length ?? 0 };
    for (const c of soundsFor(s.events, ctx))
      if (c.at > 0) setTimeout(() => audio.play(c.name, c.gain), c.at);
      else audio.play(c.name, c.gain);
    if (screenId === 'map') audio.setMode(musicModeFor('map', s));
    audio.setLowHp(s.status === 'exploring' && hudView(s).lowHp);
    if (s.status === 'won' || s.status === 'lost') {
      // End effects once, on the step that ends the run: white-out and confetti, or falling ash.
      if (end) {
        if (end.won) whiteOut(REDUCED);
        background?.celebrate(end.won, REDUCED);
      }
      combat.update(s);
      relic.update(s);
      renderResults(resultsView(s), trophyList(award?.have ?? readTrophies(storage), award?.fresh ?? s.newTrophies));
      showScreen('end');
      renderer.stop();
      if (award) dispatch({ type: 'trophiesAwarded', ids: award.fresh });
      return;
    }
    screen.update(s, fresh, fresh && entryRise);
    fresh = false;
    combat.update(s, timing.lastError);
    relic.update(s);
    if (s.events.some((e) => e.type === 'relicPicked')) $('#map-host').focus({ preventScroll: true });
    if (s.events.some((e) => e.type === 'blessingDue')) {
      if (blessing !== null) clearTimeout(blessing);
      blessing = setTimeout(
        () => {
          blessing = null;
          if (screenId === 'map') dispatch({ type: 'offerBlessing' });
        },
        entryRise ? PACING.blessingRise : PACING.blessingNoRise,
      );
    }
  });

  bindPointer($('#btn-qte'));
  // "Play this graph again" (requirement 11.1): a new run on the same sets from memory, saved, entered with the rise.
  $('#btn-again').addEventListener('click', () => enter(true, () => dispatch({ type: 'retry' })));
  $('#btn-new').addEventListener('click', leaveRun);
  const launch = parseLaunch(location.search);
  refreshGraphics();
  pickGraphics();
  showStart();
  if (launch.kind === 'demo') startDemo();
  else if (launch.kind === 'user') {
    startScreen.fill(launch.username, launch.friend);
    void startLive(launch.username, launch.friend ?? '');
  } else if (launch.kind === 'challenge') startScreen.fill('', launch.friend);
}

if (document.getElementById('map-host')) mountNext();
