// The flat Canvas 2D renderer (v1.6, requirement 24; design "Renderer selection and the fallback"). It wraps
// `drawMap` (map and teaser) and the reduced stage in `stage.ts` (fights) behind the `Renderer` interface, with one
// canvas that `mount` moves between hosts and one rAF loop. Used with `?renderer=flat`, without WebGL 2, when the
// `three` chunk fails, and after the world renderer gives up. It imports no `three`.
import { heroClass, relicById, type GameEvent, type RunState } from '../engine';
import { tileAt, type GameMap, type Pos } from '../mapgen';
import { fxBurst, fxDraw, fxRing, fxShakeOffset, fxShake, fxText, fxUpdate, makeFx, type Fx } from './fx';
import { layout, mapTileSize, type Layout } from './layout';
import { tileFromPoint } from './input';
import { bossRect, drawMap, posCenter, type MapHero } from './map/draw';
import type { RouteView } from './map/route-view';
import { PACING } from './pacing';
import { BUBBLE, bubbleAlpha } from './personality';
import type { HeroAct, Renderer } from './renderer';
import { rrect } from './sprites/draw';
import {
  drawStage,
  stageBg,
  stageCounter,
  stageHeroHits,
  stageIntro,
  stageMonStrike,
  stagePhase2,
  stageReset,
  STAGE,
  type Stage,
} from './stage';

export type FlatDeps = {
  /** `performance.now()` when the current test started (wind-up and brace poses on the stage). */
  testStart?: () => number;
  reduced?: boolean;
};

const TEASER_LOOP_MS = 5200;
const GAP = 4;
const MAX_TILE = 52;
const MIN_TILE = 8;

type Shown = 'none' | 'teaser' | 'map' | 'fight';

/** The tile size that fits `cols` columns plus the boss node and 7 rows into a `w` × `h` host (requirement 4.1). */
export function flatTileSize(w: number, h: number, cols: number): number {
  const byWidth = Math.floor((w - 38) / (cols + 1)) - GAP;
  const byHeight = Math.floor((h - 26) / 7) - GAP;
  return Math.max(MIN_TILE, Math.min(MAX_TILE, mapTileSize(w, cols), byWidth, byHeight));
}

/** Creates the flat renderer with its canvas in `host`. */
export function createFlatRenderer(host: HTMLElement, deps: FlatDeps = {}): Renderer {
  const canvas = document.createElement('canvas');
  canvas.className = 'flat';
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  let current: HTMLElement = host;
  let reduced = deps.reduced ?? false;
  let shown: Shown = 'none';
  let raf = 0;

  // Map and teaser
  let map: GameMap | null = null;
  let state: RunState | null = null;
  let view: RouteView | null = null;
  let L: Layout | null = null;
  /** Where the layout is drawn inside the canvas, in CSS px. */
  let off = { x: 0, y: 0 };
  let animStart: number | null = null;
  let hero: MapHero | null = null;
  let hoverPos: Pos | null = null;
  let mapFx: Fx = makeFx();
  let lastFrame = 0;
  /** A frame threw since the scene was shown (logged once). */
  let frameErr = false;
  /** Delayed map effects; dropped when the scene changes. */
  let gen = 0;
  /** The hero's map speech bubble (requirement 9.2). */
  let bubble: { text: string; start: number } | null = null;

  // Fight
  let stage: Stage | null = null;
  let bg: HTMLCanvasElement | null = null;
  let fightKey = '';

  const dpr = () => Math.min(2, globalThis.devicePixelRatio || 1);

  /** Sizes the canvas for the current screen: the host's box for the map, 880 × 330 for the stage. */
  function resize(): void {
    if (shown === 'fight') {
      if (canvas.width !== STAGE.w * STAGE.zoom) canvas.width = STAGE.w * STAGE.zoom;
      if (canvas.height !== STAGE.h * STAGE.zoom) canvas.height = STAGE.h * STAGE.zoom;
      return;
    }
    const w = Math.max(1, current.clientWidth);
    const h = Math.max(1, current.clientHeight);
    const r = dpr();
    const bw = Math.round(w * r);
    const bh = Math.round(h * r);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    if (map) {
      L = layout(map, flatTileSize(w, h, map.cols), GAP, true);
      off = { x: Math.max(0, Math.floor((w - L.w) / 2)), y: Math.max(0, Math.floor((h - L.h) / 2)) };
    }
  }

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;

  function drawMapFrame(now: number, dt: number): void {
    if (!map || !L) return;
    if (shown === 'teaser' && !reduced && animStart !== null && now - animStart > TEASER_LOOP_MS) animStart = now;
    const r = dpr();
    ctx!.setTransform(1, 0, 0, 1, 0, 0);
    ctx!.clearRect(0, 0, canvas.width, canvas.height);
    ctx!.imageSmoothingEnabled = false;
    fxUpdate(mapFx, dt, !reduced);
    const [sx, sy] = fxShakeOffset(mapFx);
    ctx!.setTransform(r, 0, 0, r, Math.round((off.x + sx) * r), Math.round((off.y + sy) * r));
    const hc = drawMap(ctx!, map, L, {
      now,
      labels: true,
      reduced,
      animStart,
      hero: shown === 'map' ? hero : null,
      view: shown === 'map' ? view : null,
      hover: hoverPos,
      bossDown: state?.bossDown ?? false,
      shards: state?.shards ?? 0,
    });
    fxDraw(mapFx, ctx!);
    if (shown === 'map' && hc) drawBubble(now, hc.x, hc.y);
  }

  /** The prototype drawMapBubble: above the hero, clamped inside the map, fading in and out. */
  function drawBubble(now: number, hx: number, hy: number): void {
    if (!bubble || !L) return;
    const age = now - bubble.start;
    if (age >= BUBBLE.mapMs) {
      bubble = null;
      return;
    }
    const c = ctx!;
    c.save();
    c.font = '600 12px system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    const w = c.measureText(bubble.text).width + 18;
    const h = 24;
    const x = Math.min(Math.max(hx, w / 2 + 2), Math.max(w / 2 + 2, L.w - w / 2 - 2));
    const y = Math.max(h / 2 + 2, hy - L.tile * 0.95);
    c.globalAlpha = bubbleAlpha(age, BUBBLE.mapMs);
    c.fillStyle = '#05060a';
    rrect(c, x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4, 8);
    c.fill();
    c.fillStyle = '#f4efe0';
    rrect(c, x - w / 2, y - h / 2, w, h, 7);
    c.fill();
    c.beginPath();
    c.moveTo(hx - 5, y + h / 2);
    c.lineTo(hx + 5, y + h / 2);
    c.lineTo(hx, y + h / 2 + 7);
    c.fill();
    c.fillStyle = '#14121c';
    c.fillText(bubble.text, x, y + 1);
    c.restore();
  }

  /** Idle fidgets, the "z", and the hero-tap sparks (prototype idleTick, heroReact). */
  function heroAct(act: HeroAct): void {
    if (!L || !hero || shown !== 'map') return;
    const T = L.tile;
    const [x, y] = at(hero.pos);
    const now = performance.now();
    if (act.kind === 'tap') fxBurst(mapFx, x, y, 8, { color: ['#ffd257', '#fff3b0'], speed: 80, grav: -60, life: 0.7, size: 2, glow: true });
    else if (act.kind === 'z') fxText(mapFx, x + 12, y - T * 0.55, 'z', { color: '#d9c6ff', size: 8 + Math.floor(Math.random() * 4), vy: -26, life: 1.6 });
    else if (act.cls === 'mage') fxBurst(mapFx, x + T * 0.3, y - T * 0.45, 8, { color: ['#9fe7ff', '#5fd0ff'], speed: 30, grav: -60, drag: 1, life: 1, size: 2, glow: true });
    else if (act.cls === 'knight') fxRing(mapFx, x + T * 0.3, y - T * 0.3, { color: '#ffffff', vr: 60, w: 2, life: 0.35 });
    else if (act.cls === 'rogue') {
      hero.face = hero.face === -1 ? 1 : -1;
      hero.idleHop = now;
      fxBurst(mapFx, x, y, 6, { color: '#d8dde6', speed: 90, grav: 100, life: 0.4, size: 2 });
    } else fxBurst(mapFx, x + T * 0.35, y + T * 0.1, 6, { color: ['#ffd27a', '#fff3b0'], speed: 25, grav: -40, life: 1, size: 2, glow: true });
  }

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    try {
      if (shown === 'fight') {
        const s = state;
        const f = s?.combat;
        if (!s || !f || !stage || !bg) return;
        ctx!.setTransform(1, 0, 0, 1, 0, 0);
        const test = f.phase === 'test' ? f.test : null;
        const t0 = deps.testStart?.() ?? now;
        drawStage(ctx!, bg, s, stage, now, reduced, test, now - t0);
      } else drawMapFrame(now, dt);
    } catch (e) {
      // A bad frame must not stop the loop or the run; log it once per scene.
      if (!frameErr) console.error(e);
      frameErr = true;
    }
  }

  function startLoop(): void {
    if (raf || shown === 'none' || document.hidden) return;
    lastFrame = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function stopLoop(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  const onVisibility = () => (document.hidden ? stopLoop() : startLoop());
  document.addEventListener('visibilitychange', onVisibility);

  /** Runs `fn` after `ms` unless the scene changed meanwhile. */
  function later(ms: number, fn: (now: number) => void): void {
    const g = gen;
    setTimeout(() => {
      if (g === gen) fn(performance.now());
    }, ms);
  }

  /** Layout-pixel centre of a map position (tile or boss node). */
  function at(p: Pos): [number, number] {
    return map && L ? posCenter(L, map, p) : [0, 0];
  }

  function text(p: Pos, s: string, color: string, o: { dy?: number; size?: number; life?: number } = {}): void {
    if (!L) return;
    const [x, y] = at(p);
    fxText(mapFx, x, y - L.tile * (0.45 + (o.dy ?? 0)), s, { color, size: o.size ?? 10, ...(o.life ? { life: o.life } : {}) });
  }

  /** Map effects for a step's events (design "Event → sound and effect map", flat column). */
  function mapEffects(s: RunState, events: readonly GameEvent[]): void {
    if (!L) return;
    const T = L.tile;
    const now = performance.now();
    const pos = s.pos;
    const killed = events.some((e) => e.type === 'monsterDown');
    for (const e of events) {
      if (e.type === 'moved') {
        if (e.from.col === e.to.col && e.from.row === e.to.row) {
          if (hero) hero.idleHop = now;
        } else {
          if (hero) {
            hero.anim = { from: { ...e.from }, start: now };
            hero.face = 1;
          }
          const [x, y] = at(e.from);
          fxBurst(mapFx, x, y + T * 0.3, 6, { color: 'rgba(190,190,215,.7)', speed: 40, grav: -20, life: 0.45, size: 2 });
        }
      } else if (e.type === 'wisp') {
        const p = { col: e.col, row: e.row };
        const [x, y] = at(p);
        fxBurst(mapFx, x, y, 12, { color: ['#8dffa0', '#e6fff0'], speed: 80, grav: -60, drag: 3, life: 0.9, size: 2, glow: true });
        text(p, `+${e.xp} XP`, '#8dffa0');
        if (e.healed > 0) later(220, () => text(p, `+${e.healed} HP`, '#ff8a8a', { dy: -0.3 }));
      } else if (e.type === 'rest') {
        const p = { col: e.col, row: e.row };
        const [x, y] = at(p);
        fxBurst(mapFx, x, y, 10, { color: '#8dffa0', speed: 30, grav: -30, drag: 1, life: 1.2, size: 2, jitter: T * 0.4 });
        text(p, e.healed > 0 ? `+${e.healed} HP` : 'RESTED', e.healed > 0 ? '#8dffa0' : '#cfe8d6');
      } else if (e.type === 'chest') {
        const p = { col: e.col, row: e.row };
        const [x, y] = at(p);
        fxBurst(mapFx, x, y, 14, { color: ['#ffd257', '#ffb13c'], speed: 110, angle: -Math.PI / 2, spread: 1.6, grav: 320, life: 0.8, size: 3, shape: 'coin' });
        fxRing(mapFx, x, y, { color: '#ffd257', vr: 90, w: 2, life: 0.45 });
        text(p, `+${e.gold} GOLD`, '#ffd257');
        if (e.healed > 0) later(220, () => text(p, `+${e.healed} HP`, '#ff8a8a', { dy: -0.3 }));
      } else if (e.type === 'heal' && e.source === 'cache') {
        text(pos, `+${e.amount} HP`, '#8dffa0', { dy: 0.2 });
      } else if (e.type === 'levelUp') {
        later(PACING.levelUpFx, () => {
          const [x, y] = at(pos);
          fxRing(mapFx, x, y, { color: '#ffd257', vr: 110, w: 3, life: 0.6 });
          fxBurst(mapFx, x, y, 20, { color: ['#ffd257', '#fff3b0'], speed: 70, grav: -80, drag: 1, life: 1, size: 2, glow: true });
          text(pos, 'LEVEL UP!', '#ffd257', { dy: 0.35, size: 12, life: 1.4 });
        });
      } else if (e.type === 'xp' && killed) {
        const [x, y] = at(pos);
        fxBurst(mapFx, x, y, 14, { color: ['#e7d8ff', '#ffd257'], speed: 60, grav: -70, drag: 1.2, life: 1, size: 2, shape: 'soul' });
        text(pos, `+${e.amount} XP`, '#8fd3ff');
      } else if (e.type === 'timing') {
        later(650, () => text(pos, `TIMING ${e.pct}%`, e.maxed ? '#ff6b6b' : '#ffb38a', { dy: -0.3, size: 9, life: 1.4 }));
      } else if (e.type === 'shard') {
        later(300, () => {
          const [x, y] = at(pos);
          text(pos, `SHARD ${e.have}/${e.max}`, '#d9c6ff', { dy: 0.2, life: 1.3 });
          fxBurst(mapFx, x, y, 12, { color: '#d9c6ff', speed: 90, drag: 2.5, life: 0.8, size: 2, glow: true });
        });
        if (e.bound)
          later(750, () => {
            if (!map) return;
            const [x, y] = at(map.bossNode);
            fxShake(mapFx, 6, reduced);
            fxRing(mapFx, x, y, { color: '#ffd257', vr: 140, w: 3, life: 0.7 });
            fxBurst(mapFx, x, y, 24, { color: '#e7d8ff', speed: 120, grav: 60, life: 0.9, size: 2, glow: true });
            text(map.bossNode, 'PHANTOM BOUND', '#ffd257', { life: 1.6 });
          });
      } else if (e.type === 'relicPicked') {
        const [x, y] = at(pos);
        fxRing(mapFx, x, y, { color: '#ffb13c', vr: 90, w: 2, life: 0.5 });
        fxBurst(mapFx, x, y, 14, { color: '#ffd257', speed: 70, grav: -50, life: 0.8, size: 2, glow: true });
        text(pos, relicById(e.id).name, '#ffb13c', { dy: 0.2, life: 1.4 });
      }
    }
  }

  /** Stage effects for a fight step (requirements 13.1–13.4 on the reduced stage). */
  function fightEffects(s: RunState, events: readonly GameEvent[]): void {
    if (!stage) return;
    const now = performance.now();
    for (const e of events) {
      if (e.type === 'heroHit') stageHeroHits(stage, now, e.grades, e.dmgs, e.killed, heroClass(s.hero).strike, reduced);
      else if (e.type === 'counter') stageCounter(stage, now, e.dmg, e.killed, reduced);
      else if (e.type === 'monsterHit') stageMonStrike(stage, now, e.grade, e.dmg, e.lethal, reduced);
      else if (e.type === 'phase2') stagePhase2(stage, now, reduced);
    }
  }

  /** The source day's level for the ground band: the fight's tile, or the best day for the boss. */
  function sourceLevel(s: RunState): number {
    const f = s.combat;
    if (!f) return 0;
    const tile = f.m.tier === 5 ? s.map.tiles[s.map.bossIdx] : tileAt(s.map, f.col, f.row);
    return tile?.day.level ?? 0;
  }

  function setMap(m: GameMap): void {
    if (map !== m) {
      map = m;
      mapFx = makeFx();
      gen++;
    }
    resize();
  }

  return {
    kind: 'flat',
    mount(el: HTMLElement): void {
      observer?.unobserve(current);
      current = el;
      el.appendChild(canvas);
      observer?.observe(el);
      resize();
    },
    showTeaser(m: GameMap): void {
      stage = null;
      fightKey = '';
      state = null;
      view = null;
      hero = null;
      shown = 'teaser';
      setMap(m);
      animStart = reduced ? null : performance.now();
      startLoop();
    },
    showMap(s: RunState, v: RouteView, opts: { rise: boolean }): void {
      const fromFight = shown === 'fight';
      if (fromFight || shown === 'teaser') gen++;
      stage = null;
      fightKey = '';
      const newRun = !state || state.map !== s.map || s.stats.steps < state.stats.steps;
      state = s;
      view = v;
      shown = 'map';
      setMap(s.map);
      if (newRun) bubble = null;
      if (newRun || !hero) hero = { pos: { ...s.pos }, cls: s.hero.cls, race: s.hero.race, aura: s.hero.aura, anim: null, idleHop: null };
      else {
        hero.pos = { ...s.pos };
        hero.cls = s.hero.cls;
        hero.race = s.hero.race;
        hero.aura = s.hero.aura;
      }
      if (opts.rise) animStart = reduced ? null : performance.now();
      else if (newRun) animStart = null;
      startLoop();
    },
    showFight(s: RunState): void {
      const f = s.combat;
      if (!f) return;
      state = s;
      const key = `${f.col},${f.row},${f.m.name}`;
      const now = performance.now();
      if (!stage || key !== fightKey || s.events.some((e) => e.type === 'fightStart')) {
        fightKey = key;
        gen++;
        stage = stageReset(f.m.tier, f.m.phase2, now);
        stageIntro(stage, now, f.m.tier === 5, reduced);
        bg = stageBg(f.m.tier === 5, sourceLevel(s));
        frameErr = false;
      }
      shown = 'fight';
      resize();
      startLoop();
    },
    onEvents(s: RunState, events: readonly GameEvent[]): void {
      if (shown === 'fight') fightEffects(s, events);
      else if (shown === 'map') mapEffects(s, events);
    },
    say(_s: RunState, line: string): void {
      bubble = { text: line, start: performance.now() };
    },
    heroAct(_s: RunState, act: HeroAct): void {
      heroAct(act);
    },
    pick(clientX: number, clientY: number): Pos | null {
      if (shown !== 'map' || !map || !L || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
      const r = canvas.getBoundingClientRect();
      if (r.width <= 0) return null;
      // CSS px inside the canvas, then layout px.
      const k = current.clientWidth > 0 ? current.clientWidth / r.width : 1;
      const x = (clientX - r.left) * k - off.x;
      const y = (clientY - r.top) * k - off.y;
      const b = bossRect(L, map);
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return { ...map.bossNode };
      const p = tileFromPoint(L, { left: 0, top: 0, width: L.w }, x, y);
      if (!p) return null;
      return tileAt(map, p.col, p.row) ? p : null;
    },
    hover(pos: Pos | null): void {
      hoverPos = pos ? { ...pos } : null;
    },
    setReduced(on: boolean): void {
      reduced = on;
    },
    stop(): void {
      shown = 'none';
      gen++;
      stopLoop();
    },
    dispose(): void {
      stopLoop();
      shown = 'none';
      gen++;
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
      canvas.remove();
    },
  };
}
