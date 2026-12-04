// The world renderer entry (v1.6, Three.js; design "World renderer"). Loaded only through a dynamic `import()`,
// so `three` lands in its own lazily loaded chunk and the start screen never waits for it. One `WebGLRenderer` and
// one canvas live for the page session; `mount` moves the canvas between hosts. The map scene stays built while a
// fight is shown; `showFight` builds the arena per fight and `onEvents` plays its effects on the arena, the fx pool,
// and the overlay canvas.
import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import type { ClassId, RaceId } from '../../data/schema';
import { relicById, type GameEvent, type RunState } from '../../engine';
import type { GameMap, Pos } from '../../mapgen';
import type { RouteView } from '../map/route-view';
import { clearOverlay, createOverlay, drawOverlay, floatText, sizeOverlay, speechBubble, type Projector } from '../overlay';
import { PACING } from '../pacing';
import type { HeroAct, Renderer } from '../renderer';
import { bonesKey, itemKey, monsterKey, spriteCache } from '../sprites/build';
import type { MonsterName, SpriteName } from '../sprites/grids';
import { heroKey, type HeroFrame } from '../sprites/hero';
import {
  arenaAnchor,
  arenaDeath,
  arenaHeroDown,
  arenaHit,
  arenaPhase2,
  arenaSpecFor,
  arenaStrike,
  buildArena,
  disposeArena,
  RIG_LEAN,
  setArenaAspect,
  tickArena,
  type ArenaScene,
  type RigPose,
} from './arena-scene';
import { setFireflyQuality, setFogQuality, setRigQuality } from './atmosphere';
import { setFacing } from './billboard';
import { burst, clearFx, hitStop, ring, setFxQuality, shake, slash, slowMo, visualDt } from './fx3d';
import {
  anchorOf,
  buildMapScene,
  disposeMapScene,
  heroHop,
  mapBusy,
  pickTile,
  setAspect,
  setHover,
  startRise,
  syncMap,
  tickMap,
  type MapScene,
  type WorldDeps,
} from './map-scene';
import { ambientStill, motionFlags, type MotionFlags } from './motion-flags';
import { drawRatio, frameDue, FrameStats, initialQuality, nextQuality, pixelRatio, QUALITY, shouldSwitchToFlat, WARMUP_FRAMES, type Quality } from './quality';

export type WorldRendererDeps = Partial<WorldDeps> & {
  /** Coarse pointer (phones): antialiasing off and quality `medium` (requirement 25.1). */
  coarse?: boolean;
  /** Software rasterizer (SwiftShader, llvmpipe): antialiasing off and quality `potato` (requirement 25.1). */
  software?: boolean;
  reduced?: boolean;
  /** Called once when the renderer cannot continue (context lost for 3 s, repeated frame errors). */
  onFail?: (reason: string) => void;
  /** Called once when frames stay over 40 ms at `potato`; the caller swaps to the flat renderer for the session. */
  onSlow?: () => void;
};

/** Visual numbers for the perf checks, written into the same object once per second. Never game state. */
export type CqStats = {
  medianMs: number;
  calls: number;
  triangles: number;
  pixelRatio: number;
  quality: Quality;
  geometries: number;
  textures: number;
  scene: 'none' | 'map' | 'teaser' | 'fight';
};

declare global {
  interface Window {
    __cqStats?: Readonly<CqStats>;
  }
}

const CONTEXT_GRACE_MS = 3000;
const TEASER_LOOP_MS = 5200;
const MAX_FRAME_FAILS = 3;
/** Delay from a Perfect dodge to the counter swing (ms). */
const COUNTER_MS = 330;

/** A copy of `src` with each row shifted by `lean × (H − 1 − r) / (H − 1)` px (feet planted), padded on both sides. */
function rigCanvas(src: HTMLCanvasElement, lean: number): HTMLCanvasElement {
  const pad = Math.ceil(Math.abs(lean));
  const c = document.createElement('canvas');
  c.width = src.width + pad * 2;
  c.height = src.height;
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas context unavailable');
  const H = Math.max(2, src.height);
  for (let r = 0; r < src.height; r++) x.drawImage(src, 0, r, src.width, 1, pad + Math.round((lean * (H - 1 - r)) / (H - 1)), r, src.width, 1);
  return c;
}

/**
 * The outlined sprite canvas for a world sprite key, built through the shared sprite cache. Suffixes pick a
 * version: `:white`, `:red`, `:gold` (flash silhouettes) and `:rig:{pose}` (a rig pose, built once).
 */
export function spriteCanvasFor(key: string): HTMLCanvasElement {
  const rig = /^(.*):rig:(windup|lunge|hurt)$/.exec(key);
  if (rig) {
    const base = rig[1]!;
    const lean = RIG_LEAN[base.startsWith('hero:') ? 'hero' : 'mon'][rig[2] as RigPose];
    return rigCanvas(spriteCanvasFor(base), lean);
  }
  const flash = /^(.*):(white|red|gold)$/.exec(key);
  if (flash) {
    spriteCanvasFor(flash[1]!);
    const s = spriteCache.get(flash[1]!);
    if (!s) throw new Error(`unknown sprite key: ${key}`);
    return s[flash[2] as 'white' | 'red' | 'gold'];
  }
  if (key.startsWith('hero:')) {
    const [, cls, race, frame] = key.split(':');
    heroKey(cls as ClassId, race as RaceId, frame as HeroFrame);
  } else if (key.startsWith('mon:')) monsterKey(key.slice(4) as MonsterName);
  else if (key === 'bones') bonesKey();
  else itemKey(key as SpriteName);
  const s = spriteCache.get(key);
  if (!s) throw new Error(`unknown sprite key: ${key}`);
  return s.base;
}

/** White pixel-font text on a transparent canvas, for ground labels and key letters. */
export function textCanvasFor(text: string): HTMLCanvasElement {
  const px = 32;
  const font = `${px}px "Press Start 2P", monospace`;
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas context unavailable');
  x.font = font;
  c.width = Math.max(1, Math.ceil(x.measureText(text).width) + 4);
  c.height = px + 8;
  x.font = font;
  x.textBaseline = 'middle';
  x.fillStyle = '#ffffff';
  x.fillText(text, 2, c.height / 2);
  return c;
}

const mapKey = (m: GameMap) => `${m.seed}:${m.tiles[0]?.day.date ?? ''}:${m.cols}`;

/**
 * Creates the world renderer (requirements 19.7, 24.2, 25.1–25.6). Throws when the `WebGLRenderer` cannot be
 * created; the caller falls back to the flat renderer (task 13.1).
 */
export function createWorldRenderer(host: HTMLElement, deps: WorldRendererDeps = {}): Renderer {
  const coarse = deps.coarse ?? false;
  const software = deps.software ?? false;
  const world: WorldDeps = { spriteCanvas: deps.spriteCanvas ?? spriteCanvasFor, textCanvas: deps.textCanvas ?? textCanvasFor };
  const canvas = document.createElement('canvas');
  canvas.className = 'world';
  let quality: Quality = initialQuality(coarse, software);
  // Antialiasing is fixed at creation: off on phones, software rasterizers, and a `potato` start.
  const gl = new WebGLRenderer({ canvas, antialias: !coarse && !software && QUALITY[quality].antialias, powerPreference: 'high-performance' });
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.15;
  gl.shadowMap.type = PCFShadowMap;

  let flags: Readonly<MotionFlags> = motionFlags(deps.reduced ?? false);
  /** The flags `tickMap` and `tickArena` get: ambient motion frozen on the map and petals off at `potato`. */
  let mapFlags = flags;
  let arenaFlags = flags;
  const tickFlags = () => {
    const Q = QUALITY[quality];
    mapFlags = Q.onDemand ? ambientStill(flags) : flags;
    arenaFlags = Q.ambient || !flags.petals ? flags : Object.freeze({ ...flags, petals: false });
  };
  let ms: MapScene | null = null;
  let msKey = '';
  let arena: ArenaScene | null = null;
  let arenaKey = '';
  /** Fight generation: delayed effects from an earlier fight are dropped. */
  let gen = 0;
  const overlay = createOverlay();
  const _p = new Vector3();
  const _a = new Vector3();
  const project: Projector = (x, y, z, out) => {
    const cam = shown === 'fight' ? arena?.camera : ms?.camera;
    if (!cam) return false;
    _p.set(x, y, z).project(cam);
    if (_p.z > 1) return false;
    out.x = ((_p.x + 1) / 2) * overlay.w;
    out.y = ((1 - _p.y) / 2) * overlay.h;
    return true;
  };
  let lastSteps = 0;
  let shown: CqStats['scene'] = 'none';
  let teaserAt = 0;
  let raf = 0;
  let running = false;
  /** Render-on-demand (`potato`): the loop stopped because nothing moves; `wake` resumes it. */
  let idle = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Draw the next callback even under the fps cap (the first frame after a wake). */
  let force = false;
  /** Callback time of the last drawn frame until the next callback measures its cost, else −1. */
  let pending = -1;
  let lost = false;
  let failed = false;
  let lostTimer: ReturnType<typeof setTimeout> | null = null;
  let last = 0;
  let fails = 0;
  let warm = 0;
  let lastChange = -Infinity;
  let statsAt = 0;
  let current: HTMLElement = host;
  const frames = new FrameStats();
  const stats: CqStats = { medianMs: 0, calls: 0, triangles: 0, pixelRatio: 1, quality, geometries: 0, textures: 0, scene: 'none' };
  window.__cqStats = stats;

  const fail = (reason: string) => {
    if (failed) return;
    failed = true;
    stopLoop();
    clearIdle();
    // The 2D stage under the canvas shows again (requirement 24).
    canvas.remove();
    overlay.canvas.remove();
    console.warn(`3D view unavailable (${reason}), using the simple view.`);
    deps.onFail?.(reason);
  };

  /** Hands over to the flat renderer for the session when even `potato` is too slow (not a failure). */
  const tooSlow = () => {
    if (failed) return;
    failed = true;
    stopLoop();
    clearIdle();
    canvas.remove();
    overlay.canvas.remove();
    console.info('3D view too slow on this device, using the simple view.');
    deps.onSlow?.();
  };

  function applyQuality(q: Quality): void {
    quality = q;
    const Q = QUALITY[q];
    // `potato` draws at half the CSS size; CSS upscales the canvas with hard pixel edges.
    gl.setPixelRatio(drawRatio(globalThis.devicePixelRatio, q));
    canvas.style.imageRendering = Q.renderScale < 1 ? 'pixelated' : '';
    gl.shadowMap.enabled = Q.shadows;
    tickFlags();
    if (ms) {
      const shadow = ms.rig.moon.shadow;
      shadow.map?.dispose();
      shadow.map = null;
      setRigQuality(ms.rig, q);
      setFireflyQuality(ms.fireflies, q);
      setFxQuality(ms.fx, q);
      setFogQuality(ms.fog, q);
      ms.aura.visible = Q.ambient;
    }
    if (arena) {
      const shadow = arena.rig.moon.shadow;
      shadow.map?.dispose();
      shadow.map = null;
      setRigQuality(arena.rig, q);
      setFireflyQuality(arena.fireflies, q);
      setFxQuality(arena.fx, q);
    }
    stats.quality = q;
    resize();
    wake();
  }

  function resize(): void {
    const w = current.clientWidth;
    const h = current.clientHeight;
    if (w < 1 || h < 1) return;
    gl.setSize(w, h, false);
    // The overlay text keeps the full ratio, so it stays sharp when the 3D view is drawn at a lower scale.
    sizeOverlay(overlay, w, h, pixelRatio(globalThis.devicePixelRatio, quality));
    if (ms && shown !== 'fight') setAspect(ms, w / h);
    if (arena) setArenaAspect(arena, w / h);
    wake();
  }

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;

  /**
   * One animation-frame callback. The cost of a drawn frame is the time to the next callback, so capped and
   * skipped callbacks do not count; the 30 fps cap at `low` and `potato` skips callbacks until `frameDue`.
   */
  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    try {
      if (pending >= 0) {
        const cost = Math.min(50, Math.max(0, now - pending));
        pending = -1;
        if (measure(now, cost)) return;
      }
      if (!force && !frameDue(now, last, quality)) return;
      force = false;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (shown === 'fight' && arena) {
        tickArena(arena, now, visualDt(arena.clock, now, dt), arenaFlags);
        gl.render(arena.scene, arena.camera);
        drawOverlay(overlay, now, project, flags.textRise);
      } else {
        if (!ms) return;
        drawOverlay(overlay, now, project, flags.textRise);
        renderMap(now, dt);
      }
      pending = now;
      afterFrame(now);
      fails = 0;
      if (QUALITY[quality].onDemand && shown !== 'fight' && ms && !overlay.dirty && !mapBusy(ms, now, mapFlags)) goIdle(now);
    } catch (e) {
      if (fails === 0) console.error(e);
      if (++fails >= MAX_FRAME_FAILS) fail('frame errors');
    }
  }

  function renderMap(now: number, dt: number): void {
    if (!ms) return;
    if (shown === 'teaser' && flags.rise && now - teaserAt > TEASER_LOOP_MS) {
      teaserAt = now;
      startRise(ms, now, flags);
    }
    tickMap(ms, now, dt, mapFlags);
    gl.render(ms.scene, ms.camera);
  }

  /** Records one drawn frame's cost and applies the step-down; true when the renderer handed over to flat. */
  function measure(now: number, cost: number): boolean {
    if (++warm > WARMUP_FRAMES) frames.push(cost);
    if (deps.onSlow && shouldSwitchToFlat(frames, quality)) {
      tooSlow();
      return true;
    }
    const q = nextQuality(frames, quality, now, lastChange);
    if (q !== quality) {
      lastChange = now;
      frames.reset();
      warm = 0;
      applyQuality(q);
    }
    return false;
  }

  /** The once-a-second `__cqStats` update. */
  function afterFrame(now: number): void {
    if (now - statsAt >= 1000) {
      statsAt = now;
      stats.medianMs = frames.median();
      stats.calls = gl.info.render.calls;
      stats.triangles = gl.info.render.triangles;
      stats.pixelRatio = gl.getPixelRatio();
      stats.geometries = gl.info.memory.geometries;
      stats.textures = gl.info.memory.textures;
      stats.scene = shown;
    }
  }

  function startLoop(): void {
    if (running || lost || failed || document.hidden || (!ms && !arena)) return;
    running = true;
    last = performance.now();
    pending = -1;
    // A wake from render-on-demand keeps the warm-up count and draws its first callback at once.
    if (idle) force = true;
    else warm = 0;
    idle = false;
    clearTimer();
    raf = requestAnimationFrame(frame);
  }

  /**
   * Render-on-demand: stops issuing frames until `wake` (a state change, an effect, input, a resize). The teaser
   * still loops its rise, so a timer wakes it for the next one.
   */
  function goIdle(now: number): void {
    stopLoop();
    pending = -1;
    idle = true;
    if (shown === 'teaser' && mapFlags.rise) idleTimer = setTimeout(wake, Math.max(0, teaserAt + TEASER_LOOP_MS - now) + 1);
  }

  /** Resumes frames after render-on-demand stopped them (no-op otherwise). */
  function wake(): void {
    if (idle && shown !== 'none') startLoop();
  }

  function clearTimer(): void {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  }

  function clearIdle(): void {
    idle = false;
    clearTimer();
  }

  function stopLoop(): void {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
  }

  const onVisibility = () => (document.hidden ? stopLoop() : shown !== 'none' ? startLoop() : undefined);
  document.addEventListener('visibilitychange', onVisibility);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
    stopLoop();
    console.warn('WebGL context lost.');
    lostTimer = setTimeout(() => fail('context lost'), CONTEXT_GRACE_MS);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (lostTimer !== null) clearTimeout(lostTimer);
    lostTimer = null;
    lost = false;
    // three re-uploads geometries, textures, and programs on the next render after a restore.
    if (shown !== 'none') startLoop();
  });

  /** The map scene for `map`, rebuilt for a new map or a new run on the same map. */
  function sceneFor(map: GameMap, steps: number): MapScene {
    const key = mapKey(map);
    if (!ms || key !== msKey || steps < lastSteps) {
      if (ms) disposeMapScene(ms);
      ms = buildMapScene(map, world, quality, current.clientWidth / Math.max(1, current.clientHeight));
      msKey = key;
    }
    lastSteps = steps;
    return ms;
  }

  /** Disposes the arena after a fight; delayed effects of that fight are dropped. */
  function dropArena(): void {
    if (!arena) return;
    disposeArena(arena);
    arena = null;
    arenaKey = '';
    gen++;
    clearOverlay(overlay);
  }

  /** Runs `fn` after `ms` unless the fight changed meanwhile. */
  function later(ms: number, fn: (a: ArenaScene, now: number) => void): void {
    const g = gen;
    setTimeout(() => {
      if (g === gen && arena) fn(arena, performance.now());
      wake();
    }, ms);
  }

  /** Text at a fighter's anchor (requirements 13.1, 13.2, 22.5). */
  function text(a: ArenaScene, who: 'hero' | 'foe', s: string, now: number, color: string, size = 10): void {
    arenaAnchor(a, who, _a);
    floatText(overlay, s, _a.x, _a.y + 0.5, _a.z, now, { color, size });
  }

  /** The hero's hit on the foe, 100 ms after the attack starts (requirement 13.1). */
  function heroImpact(a: ArenaScene, now: number, grade: 'perfect' | 'good' | 'miss', dmg: number, label: string): void {
    const at = arenaAnchor(a, 'foe', _a);
    if (grade === 'perfect') {
      slash(a.fx, at.x, at.y, at.z, { color: '#ffd257', r: 1.3 });
      burst(a.fx, at.x, at.y, at.z, { n: 26, color: '#ffd257', speed: 4, up: 1 });
      ring(a.fx, at.x, at.y, at.z, { color: '#ffe9a0' });
      shake(a.fx, 9, flags);
      hitStop(a.clock, now, 90, flags);
      arenaHit(a, 'foe', now, 'gold', flags);
      text(a, 'foe', `${label}CRIT ${dmg}`, now, '#ffd257', 14);
    } else if (grade === 'good') {
      slash(a.fx, at.x, at.y, at.z, { color: '#ffffff' });
      burst(a.fx, at.x, at.y, at.z, { n: 12, color: '#ffffff', speed: 3 });
      arenaHit(a, 'foe', now, 'white', flags);
      text(a, 'foe', `${label}${dmg}`, now, '#ffffff', 11);
    } else {
      burst(a.fx, at.x, at.y, at.z, { n: 8, color: '#8b98ab', speed: 1.5, grav: 1 });
      if (dmg > 0) arenaHit(a, 'foe', now, 'white', flags);
      text(a, 'foe', dmg > 0 ? `${label}${dmg}` : 'GLANCE', now, '#9aa4b8', 9);
    }
  }

  /** The foe's death burst, 150 ms after the killing hit. */
  function death(a: ArenaScene, now: number): void {
    const at = arenaAnchor(a, 'foe', _a);
    burst(a.fx, at.x, at.y, at.z, { n: a.spec.boss ? 60 : 36, color: a.spec.boss ? '#b48cff' : '#d9c6ff', speed: 4.5, up: 1.5, life: 0.9 });
    ring(a.fx, at.x, at.y, at.z, { color: '#ffffff', vr: 7, life: 0.5 });
    shake(a.fx, a.spec.boss ? 14 : 6, flags);
    arenaDeath(a, now);
  }

  /** Arena effects for a step's events (requirements 13.1–13.4, 22.3, 22.4). */
  function fightEffects(events: readonly GameEvent[]): void {
    if (!arena) return;
    const a = arena;
    const now = performance.now();
    for (const e of events) {
      if (e.type === 'fightStart') {
        later(PACING.fightDust, (x) => {
          burst(x.fx, x.foe.home.x, 0.25, x.foe.home.z, { n: 24, color: '#6b6878', speed: 2.5, up: 1, grav: 3, jitter: 1 });
          shake(x.fx, e.boss ? 12 : 5, flags);
        });
      } else if (e.type === 'heroHit') {
        e.grades.forEach((g, i) => {
          const start = i * PACING.comboGap;
          later(start, (x, t) => arenaStrike(x, 'hero', t));
          later(start + 100, (x, t) => heroImpact(x, t, g, e.dmgs[i] ?? 0, ''));
        });
        if (e.killed) later((e.grades.length - 1) * PACING.comboGap + 250, death);
        if (!e.grades.length) arenaStrike(a, 'hero', now);
      } else if (e.type === 'counter') {
        // The counter swing follows the dodge by 330 ms (prototype resolveDefend), as on the flat stage and in audio.
        later(COUNTER_MS, (x, t) => arenaStrike(x, 'hero', t));
        later(COUNTER_MS + 100, (x, t) => heroImpact(x, t, 'good', e.dmg, 'COUNTER '));
        if (e.killed) later(COUNTER_MS + 250, death);
      } else if (e.type === 'monsterHit') {
        arenaStrike(a, 'foe', now);
        later(PACING.hpBarDelay, (x, t) => {
          const at = arenaAnchor(x, 'hero', _a);
          if (e.grade === 'perfect') {
            ring(x.fx, at.x, at.y, at.z, { color: '#ffd257' });
            ring(x.fx, at.x, at.y, at.z, { color: '#ffffff', r: 0.05, vr: 3.5, life: 0.5 });
            slowMo(x.clock, t, 340, 0.3, flags);
            arenaHit(x, 'hero', t, 'gold', flags);
            text(x, 'hero', 'PERFECT!', t, '#ffd257', 12);
          } else if (e.grade === 'good') {
            burst(x.fx, at.x, at.y, at.z, { n: 14, color: '#7cc8ff', speed: 3 });
            shake(x.fx, 3, flags);
            arenaHit(x, 'hero', t, 'white', flags);
            text(x, 'hero', `-${e.dmg}`, t, '#9fd8ff', 11);
          } else {
            burst(x.fx, at.x, at.y, at.z, { n: 22, color: '#ff4a5a', speed: 3.5 });
            shake(x.fx, 10, flags);
            arenaHit(x, 'hero', t, 'red', flags);
            text(x, 'hero', `-${e.dmg}`, t, '#ff5a6a', 12);
          }
          if (e.lethal) arenaHeroDown(x);
        });
      } else if (e.type === 'heal' && e.source === 'cache') {
        later(PACING.hpBarDelay, (x, t) => text(x, 'hero', `+${e.amount} HP`, t, '#8dffa0', 10));
      } else if (e.type === 'phase2') {
        arenaPhase2(a, now, flags);
        later(PACING.phase2Fx, (x) => {
          const at = arenaAnchor(x, 'foe', _a);
          shake(x.fx, 14, flags);
          ring(x.fx, at.x, at.y, at.z, { color: '#ff3a3a', vr: 6, life: 0.6 });
          burst(x.fx, at.x, at.y, at.z, { n: 40, color: '#ff3a3a', speed: 4 });
          text(x, 'foe', 'PHASE 2', performance.now(), '#ff5a6a', 16);
        });
      }
    }
  }

  /** Runs `fn` after `ms` while the same map scene is still shown (map effects of a closed scene are dropped). */
  function mapLater(delay: number, fn: (m: MapScene, now: number) => void): void {
    const scene = ms;
    setTimeout(() => {
      if (scene && ms === scene && shown !== 'fight') fn(scene, performance.now());
      wake();
    }, delay);
  }

  /** Map text size in overlay units (the overlay scales sizes from a 440 px stage). */
  const MAP_TEXT = 5.5;

  /** Floating text above a map position (tile or boss node). */
  function mapText(m: MapScene, at: Pos, s: string, now: number, color: string, o: { dy?: number; size?: number; life?: number; icon?: HTMLCanvasElement | null } = {}): void {
    anchorOf(m, at, _a);
    floatText(overlay, s, _a.x, _a.y + 0.75 + (o.dy ?? 0), _a.z, now, { color, size: o.size ?? MAP_TEXT, life: o.life ?? 1.1, icon: o.icon ?? null });
  }

  /** A particle burst at a map position, `dy` above its slab top. */
  function mapBurst(m: MapScene, at: Pos, dy: number, o: Parameters<typeof burst>[4]): void {
    anchorOf(m, at, _a);
    burst(m.fx, _a.x, _a.y + dy, _a.z, o);
  }

  function mapRing(m: MapScene, at: Pos, o: Parameters<typeof ring>[4]): void {
    anchorOf(m, at, _a);
    ring(m.fx, _a.x, _a.y + 0.35, _a.z, o);
  }

  /** An icon canvas for floating text, or null when the sprite is unavailable. */
  function iconFor(key: string): HTMLCanvasElement | null {
    try {
      return spriteCanvasFor(key);
    } catch {
      return null;
    }
  }

  /** Map effects for a step's events (requirement 13.5, design "Event → sound and effect map"). */
  function mapEffects(m: MapScene, state: RunState, events: readonly GameEvent[]): void {
    const now = performance.now();
    const hero = state.pos;
    const killed = events.some((e) => e.type === 'monsterDown');
    for (const e of events) {
      if (e.type === 'moved') {
        if (e.from.col !== e.to.col || e.from.row !== e.to.row) setFacing(m.hero, 1);
        heroHop(m, e.from, e.to, now, flags);
        if (e.from.col !== e.to.col || e.from.row !== e.to.row) mapBurst(m, e.from, 0.08, { n: 6, color: '#bebed7', speed: 0.6, up: 0.4, grav: -0.3, life: 0.45, jitter: 0.25 });
      } else if (e.type === 'wisp') {
        const at = { col: e.col, row: e.row };
        mapBurst(m, at, 0.35, { n: 10, color: '#8dffa0', speed: 1.4, up: 1, grav: -1.5, drag: 3, life: 1 });
        mapBurst(m, at, 0.35, { n: 4, color: '#e6fff0', speed: 1, up: 1, grav: -1.5, drag: 3, life: 1 });
        mapText(m, at, `+${e.xp} XP`, now, '#8dffa0');
        if (e.healed > 0) mapLater(220, (x, t) => mapText(x, at, `+${e.healed} HP`, t, '#ff8a8a', { dy: -0.18 }));
      } else if (e.type === 'rest') {
        const at = { col: e.col, row: e.row };
        mapBurst(m, at, 0.2, { n: 12, color: '#8dffa0', speed: 0.4, up: 0.6, grav: -0.4, drag: 1, life: 1.4, jitter: 0.5 });
        mapText(m, at, e.healed > 0 ? `+${e.healed} HP` : 'RESTED', now, e.healed > 0 ? '#8dffa0' : '#cfe8d6');
      } else if (e.type === 'chest') {
        const at = { col: e.col, row: e.row };
        mapBurst(m, at, 0.3, { n: 10, color: '#ffd257', speed: 1.6, up: 2.2, grav: 7, life: 0.9 });
        mapBurst(m, at, 0.3, { n: 6, color: '#ffb13c', speed: 1.6, up: 2.2, grav: 7, life: 0.9 });
        mapRing(m, at, { color: '#ffd257', r: 0.1, vr: 1.6, life: 0.45 });
        mapText(m, at, `+${e.gold} GOLD`, now, '#ffd257');
        if (e.healed > 0) mapLater(220, (x, t) => mapText(x, at, `+${e.healed} HP`, t, '#ff8a8a', { dy: -0.18 }));
      } else if (e.type === 'heal' && e.source === 'cache') {
        mapText(m, hero, `+${e.amount} HP`, now, '#8dffa0', { dy: 0.2, icon: iconFor('r_cache') });
      } else if (e.type === 'levelUp') {
        mapLater(PACING.levelUpFx, (x, t) => {
          mapRing(x, hero, { color: '#ffd257', r: 0.1, vr: 1.8, life: 0.6 });
          mapLater(150, (y) => mapRing(y, hero, { color: '#fff3b0', r: 0.1, vr: 1.3, life: 0.5 }));
          mapBurst(x, hero, 0.4, { n: 24, color: '#ffd257', speed: 1, up: 0.6, grav: -1.6, drag: 1, life: 1.1, jitter: 0.3 });
          mapText(x, hero, 'LEVEL UP!', t, '#ffd257', { dy: 0.35, size: MAP_TEXT * 1.25, life: 1.4 });
        });
      } else if (e.type === 'xp' && killed) {
        mapBurst(m, hero, 0.4, { n: 16, color: '#e7d8ff', speed: 0.7, up: 0.3, grav: -1.8, drag: 1.2, life: 1.2, jitter: 0.25 });
        mapBurst(m, hero, 0.3, { n: 10, color: '#ffd257', speed: 1.6, up: 2, grav: 7, life: 0.8 });
        mapText(m, hero, `+${e.amount} XP`, now, '#8fd3ff');
      } else if (e.type === 'timing') {
        mapLater(650, (x, t) => mapText(x, hero, `TIMING ${e.pct}%`, t, e.maxed ? '#ff6b6b' : '#ffb38a', { dy: -0.2, size: MAP_TEXT * 0.9, life: 1.4 }));
      } else if (e.type === 'shard') {
        mapLater(300, (x, t) => {
          mapText(x, hero, `SHARD ${e.have}/${e.max}`, t, '#d9c6ff', { dy: 0.2, life: 1.3 });
          mapBurst(x, hero, 0.4, { n: 14, color: '#d9c6ff', speed: 2, drag: 2.5, grav: 0, life: 0.8 });
        });
        if (e.bound)
          mapLater(750, (x, t) => {
            const boss = state.map.bossNode;
            shake(x.fx, 6, flags);
            mapRing(x, boss, { color: '#ffd257', r: 0.1, vr: 3, life: 0.7 });
            mapBurst(x, boss, 0.5, { n: 30, color: '#e7d8ff', speed: 2.6, grav: 2.5, life: 0.9 });
            mapText(x, boss, 'PHANTOM BOUND', t, '#ffd257', { life: 1.6 });
          });
      } else if (e.type === 'relicPicked') {
        mapRing(m, hero, { color: '#ffb13c', r: 0.1, vr: 1.6, life: 0.5 });
        mapBurst(m, hero, 0.45, { n: 16, color: '#ffd257', speed: 1.4, up: 0.5, grav: -1, life: 0.8 });
        mapText(m, hero, relicById(e.id).name, now, '#ffb13c', { dy: 0.2, life: 1.4 });
      }
    }
  }

  /** Idle fidgets, the "z", and the hero-tap sparks on the map (prototype idleTick, heroReact). */
  function heroAct(m: MapScene, state: RunState, act: HeroAct): void {
    const now = performance.now();
    const at = state.pos;
    if (act.kind === 'tap') {
      mapBurst(m, at, 0.45, { n: 6, color: '#ffd257', speed: 1.2, up: 0.8, grav: -1, life: 0.7 });
      mapBurst(m, at, 0.45, { n: 3, color: '#fff3b0', speed: 1.2, up: 0.8, grav: -1, life: 0.7 });
    } else if (act.kind === 'z') {
      anchorOf(m, at, _a);
      floatText(overlay, 'z', _a.x + 0.2, _a.y + 0.85, _a.z, now, { color: '#d9c6ff', size: MAP_TEXT * (0.8 + Math.random() * 0.4), life: 1.6 });
    } else if (act.cls === 'mage') {
      mapBurst(m, at, 0.7, { n: 5, color: '#9fe7ff', speed: 0.4, up: 0.5, grav: -1, drag: 1, life: 1 });
      mapBurst(m, at, 0.7, { n: 3, color: '#5fd0ff', speed: 0.4, up: 0.5, grav: -1, drag: 1, life: 1 });
    } else if (act.cls === 'knight') mapRing(m, at, { color: '#ffffff', r: 0.05, vr: 1.2, life: 0.35 });
    else if (act.cls === 'rogue') {
      setFacing(m.hero, m.hero.mesh.scale.x < 0 ? 1 : -1);
      heroHop(m, at, at, now, flags);
      mapBurst(m, at, 0.3, { n: 6, color: '#d8dde6', speed: 1.4, up: 0.6, grav: 4, life: 0.4 });
    } else {
      mapBurst(m, at, 0.4, { n: 4, color: '#ffd27a', speed: 0.3, up: 0.4, grav: -0.8, life: 1, jitter: 0.2 });
      mapBurst(m, at, 0.4, { n: 2, color: '#fff3b0', speed: 0.3, up: 0.4, grav: -0.8, life: 1, jitter: 0.2 });
    }
  }

  applyQuality(quality);

  return {
    kind: 'world',
    mount(el: HTMLElement): void {
      observer?.unobserve(current);
      current = el;
      el.appendChild(canvas);
      el.appendChild(overlay.canvas);
      observer?.observe(el);
      resize();
    },
    showTeaser(map: GameMap): void {
      dropArena();
      const s = sceneFor(map, 0);
      shown = 'teaser';
      teaserAt = performance.now();
      startRise(s, teaserAt, flags);
      startLoop();
    },
    showMap(state: RunState, view: RouteView, opts: { rise: boolean }): void {
      dropArena();
      const s = sceneFor(state.map, state.stats.steps);
      const now = performance.now();
      if (shown === 'teaser') s.rise = null;
      syncMap(s, state, view, now, flags);
      if (opts.rise) startRise(s, now, flags);
      const fromFight = shown === 'fight';
      shown = 'map';
      if (fromFight) resize();
      startLoop();
    },
    showFight(state: RunState): void {
      // The map scene stays built (stopped) for the return; the arena is built once per fight.
      const spec = arenaSpecFor(state);
      const f = state.combat;
      if (!spec || !f) return;
      const key = `${f.col},${f.row},${f.m.name}`;
      if (!arena || key !== arenaKey || state.events.some((e) => e.type === 'fightStart')) {
        dropArena();
        arena = buildArena(spec, world, quality, current.clientWidth / Math.max(1, current.clientHeight) || 8 / 3);
        arenaKey = key;
        // Joined mid-fight (renderer swap or reload): show the phase-2 tint at once.
        if (f.m.phase2) arenaPhase2(arena, performance.now(), motionFlags(true));
        clearFx(arena.fx);
        warm = 0;
        frames.reset();
      }
      shown = 'fight';
      resize();
      startLoop();
    },
    onEvents(state: RunState, events: readonly GameEvent[]): void {
      if (shown === 'fight') return fightEffects(events);
      if (ms) mapEffects(ms, state, events);
      wake();
    },
    say(state: RunState, text: string): void {
      if (!ms || shown !== 'map') return;
      anchorOf(ms, state.pos, _a);
      speechBubble(overlay, text, _a.x, _a.y + 1.05, _a.z, performance.now());
      wake();
    },
    heroAct(state: RunState, act: HeroAct): void {
      if (ms && shown === 'map') heroAct(ms, state, act);
      wake();
    },
    pick(clientX: number, clientY: number): Pos | null {
      if (!ms || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
      const r = canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      const x = ((clientX - r.left) / r.width) * 2 - 1;
      const y = -((clientY - r.top) / r.height) * 2 + 1;
      if (x < -1 || x > 1 || y < -1 || y > 1) return null;
      return pickTile(ms, x, y);
    },
    hover(pos: Pos | null): void {
      if (ms) setHover(ms, pos);
      wake();
    },
    setReduced(on: boolean): void {
      flags = motionFlags(on);
      tickFlags();
      wake();
    },
    stop(): void {
      shown = 'none';
      stopLoop();
      clearIdle();
    },
    dispose(): void {
      stopLoop();
      clearIdle();
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
      if (lostTimer !== null) clearTimeout(lostTimer);
      dropArena();
      if (ms) disposeMapScene(ms);
      ms = null;
      gl.dispose();
      canvas.remove();
      overlay.canvas.remove();
    },
  };
}
