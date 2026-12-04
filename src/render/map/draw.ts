// The flat map (prototype drawMap; requirements 4.1–4.8, 23.1–23.4, 24.3, v1.6). Draws a `GameMap` onto a 2D
// context in layout pixels: labels, textured tiles, the rise, contents, visited borders, the unseen cover, the
// legal-tile highlights and "!" alerts from the `RouteView`, the boss node with its shard pips, the best-day flame,
// and the hero with its hop and aura. Used by the flat renderer and the share card. It reads only the map, the
// route view, and each tile's `seen`; it never decides a rule.
import type { ClassId, RaceId } from '../../data/schema';
import { fnv1a, parseDate, type GameMap, type Pos } from '../../mapgen';
import { MONTHS } from '../../mapgen/dates';
import { tileXY, type Layout } from '../layout';
import { LEVEL_COLORS, LEVEL_HI, UI } from '../palette';
import { bonesKey, itemKey, MONSTER_SPRITE, monsterKey } from '../sprites/build';
import { drawSprite, glow, rrect, shadow } from '../sprites/draw';
import { heroFrame, heroFX, heroKey } from '../sprites/hero';
import { heroRig, monRig } from '../sprites/rig';
import { bossFX } from '../stage';
import { easeOutBack, RISE_CONTENT_AT, RISE_MS, riseDelay } from '../world/math';
import type { RouteView } from './route-view';
import { tileTex } from './tiles';

/** The hero on the flat map: where it stands, the last move (140 ms hop), and an idle hop start. */
export type MapHero = {
  pos: Pos;
  cls: ClassId;
  race: RaceId;
  aura: number;
  /** The last move; null before any. */
  anim: { from: Pos; start: number } | null;
  /** Start of a hop in place (hero tap, idle); null when none. */
  idleHop: number | null;
  /** -1 after the Rogue's idle turn until the next move; otherwise the hero faces right. */
  face?: 1 | -1;
};

export type DrawMapOpts = {
  now: number;
  labels: boolean;
  reduced: boolean;
  /** Start of the rise (requirement 4.6); null draws every tile at full size. */
  animStart: number | null;
  hero: MapHero | null;
  /** Highlights, alerts, boss node state, best day; null on the teaser and the share card. */
  view: RouteView | null;
  /** The highlighted target under the pointer or the focused pad button (requirement 23.1). */
  hover?: Pos | null;
  /** Share card: draw every tile as seen. */
  revealAll?: boolean;
  /** Boss banished, when no view is given. */
  bossDown?: boolean;
  /** Shards held, when no view is given. */
  shards?: number;
};

const HOP_MS = 140;
const IDLE_HOP_MS = 320;
const HIGHLIGHT = UI.purplePale;
const PIP_OFF = '#3a3550';
const PIP_ON = UI.gold;
const BEST_FLAME = 'rgba(180,140,255,A)';

const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);
const same = (a: Pos | null | undefined, b: Pos | null | undefined) => !!a && !!b && a.col === b.col && a.row === b.row;

/** Top-left and height of the boss node: 1.5 T tall, centred on its row, kept inside the board. */
export function bossRect(L: Layout, map: Pick<GameMap, 'cols' | 'bossNode'>): { x: number; y: number; w: number; h: number } {
  const [x, ty] = tileXY(L, map.cols, map.bossNode.row);
  const h = Math.round(L.tile * 1.5);
  const top = L.oy;
  const bottom = L.oy + L.rows * (L.tile + L.gap) - L.gap - h;
  const y = Math.max(top, Math.min(bottom, Math.round(ty + L.tile / 2 - h / 2)));
  return { x, y, w: L.tile, h };
}

/** Pixel centre of a map position (a day tile or the boss node). */
export function posCenter(L: Layout, map: Pick<GameMap, 'cols' | 'bossNode'>, p: Pos): [number, number] {
  if (p.col >= map.cols) {
    const b = bossRect(L, map);
    return [b.x + b.w / 2, b.y + b.h / 2];
  }
  const [x, y] = tileXY(L, p.col, p.row);
  return [x + L.tile / 2, y + L.tile / 2];
}

/** The "!" alert over a monster on a legal tile (prototype drawAlert). */
function drawAlert(ctx: CanvasRenderingContext2D, x: number, y: number, now: number, reduced: boolean): void {
  const s = reduced ? 1 : 1 + 0.15 * Math.sin(now / 90);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + 6));
  ctx.scale(s, s);
  ctx.fillStyle = '#05060a';
  ctx.fillRect(-4, -9, 8, 15);
  ctx.fillStyle = UI.red;
  ctx.fillRect(-2, -7, 4, 7);
  ctx.fillRect(-2, 2, 4, 3);
  ctx.restore();
}

/** The weekday and month labels, as GitHub draws them (requirement 4.2). */
function drawLabels(ctx: CanvasRenderingContext2D, map: GameMap, L: Layout): void {
  const T = L.tile;
  ctx.fillStyle = UI.muted;
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const [r, s] of [
    [1, 'Mon'],
    [3, 'Wed'],
    [5, 'Fri'],
  ] as const) {
    const [, y] = tileXY(L, 0, r);
    ctx.fillText(s, 4, y + T / 2);
  }
  let lastMonth = -1;
  for (let c = 0; c < map.cols; c++) {
    let first: GameMap['tiles'][number] | undefined;
    for (const t of map.tiles) if (t.col === c && (!first || t.row < first.row)) first = t;
    if (!first) continue;
    const d = parseDate(first.day.date);
    const m = d.getUTCMonth();
    if (c === 0 || (m !== lastMonth && d.getUTCDate() <= 7)) {
      const [x] = tileXY(L, c, 0);
      ctx.fillText(MONTHS[m] ?? '', x, 11);
      lastMonth = m;
    }
  }
}

/** The small purple flame on the best-day tile (art-style "v1.6 routes (flat)"); drawn above the fog cover. */
function drawBestFlame(ctx: CanvasRenderingContext2D, cx: number, cy: number, T: number, now: number, reduced: boolean): void {
  const f = reduced ? 1 : 1 + 0.08 * Math.sin(now / 110) + 0.05 * Math.sin(now / 47);
  const x = cx + T * 0.3;
  const y = cy - T * 0.28;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, T * 0.24 * f, BEST_FLAME, 0.75);
  ctx.restore();
  const h = Math.max(4, Math.round(T * 0.16 * f));
  const w = Math.max(2, Math.round(T * 0.08));
  ctx.fillStyle = UI.purple;
  ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h);
  ctx.fillStyle = UI.purpleLight;
  ctx.fillRect(Math.round(x - w / 4), Math.round(y), Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
}

/** A chevron at (`x`, `y`) pointing along (`dx`, `dy`), with the key letter beside it (requirement 23.1). */
function drawChevron(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number, key: string, alpha: number): void {
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const px = -uy;
  const py = ux;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = HIGHLIGHT;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(x - ux * size + px * size, y - uy * size + py * size);
  ctx.lineTo(x, y);
  ctx.lineTo(x - ux * size - px * size, y - uy * size - py * size);
  ctx.stroke();
  ctx.font = `${Math.max(7, Math.round(size * 1.3))}px "Press Start 2P", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#05060a';
  const lx = Math.round(x - ux * size * 2.6);
  const ly = Math.round(y - uy * size * 2.6);
  ctx.fillText(key, lx + 1, ly + 1);
  ctx.fillStyle = HIGHLIGHT;
  ctx.fillText(key, lx, ly);
  ctx.restore();
}

/** The boss node: a rounded square 1.5 T tall with the phantom (bones once banished) and three shard pips. */
function drawBossNode(
  ctx: CanvasRenderingContext2D,
  map: GameMap,
  L: Layout,
  now: number,
  a: number,
  banished: boolean,
  shards: number,
  bound: boolean,
  reduced: boolean,
): void {
  const T = L.tile;
  const b = bossRect(L, map);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = '#1c1a26';
  rrect(ctx, b.x, b.y, b.w, b.h, 6);
  ctx.fill();
  ctx.strokeStyle = UI.purpleDark;
  ctx.lineWidth = 2;
  rrect(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, 6);
  ctx.stroke();
  ctx.restore();
  const mss = Math.max(1, Math.floor(T / 18));
  if (banished) drawSprite(ctx, bonesKey(), cx, cy, Math.max(1, Math.floor(T / 14)), 0.8 * a);
  else {
    const bob = reduced ? 0 : Math.sin(now / 380) * 1.5;
    const breathe = reduced ? 1 : 1 + 0.05 * Math.sin(now / 260);
    glow(ctx, cx, cy, T * 0.8, 'rgba(157,123,255,A)', (0.45 + (reduced ? 0 : 0.15 * Math.sin(now / 400))) * a);
    shadow(ctx, cx, cy + T * 0.42, T * 0.6);
    const rig = monRig(5, now, { seed: 397 }, reduced);
    const y = cy + bob - mss * 2 - T * 0.08;
    drawSprite(ctx, monsterKey('phantom'), cx, y, mss, a, { sy: breathe, rig });
    bossFX(ctx, cx, y, mss, now, false, a, rig, breathe, reduced);
  }
  // Three shard pips under the phantom, lit gold for each shard held.
  const pip = Math.max(3, Math.round(T / 10));
  const py = Math.round(b.y + b.h - pip - 4);
  for (let i = 0; i < 3; i++) {
    const px = Math.round(cx + (i - 1) * (pip + 3) - pip / 2);
    ctx.fillStyle = '#05060a';
    ctx.fillRect(px - 1, py - 1, pip + 2, pip + 2);
    ctx.fillStyle = i < shards ? PIP_ON : PIP_OFF;
    ctx.fillRect(px, py, pip, pip);
  }
  if (bound && !banished) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,210,87,${reduced ? 0.85 : 0.75 + 0.2 * Math.sin(now / 240)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, b.w * 0.62, b.h * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Draws the map into `ctx` in layout pixels (the caller sets any scale). Returns the hero's pixel centre, or null
 * without a hero (for the speech bubble and effects).
 */
export function drawMap(ctx: CanvasRenderingContext2D, map: GameMap, L: Layout, o: DrawMapOpts): { x: number; y: number } | null {
  const { now, reduced } = o;
  const T = L.tile;
  const ss = Math.max(1, Math.floor(T / 14));
  const mss = Math.max(1, Math.floor(T / 18));
  ctx.clearRect(0, 0, L.w, L.h);
  ctx.fillStyle = UI.map;
  rrect(ctx, 0, 0, L.w, L.h, 10);
  ctx.fill();
  if (o.labels) drawLabels(ctx, map, L);

  const view = o.view;
  const heroPos = o.hero?.pos ?? null;
  const targets = view?.targets ?? [];
  const progress = (col: number, row: number) =>
    o.animStart === null || reduced ? 1 : clamp01((now - o.animStart - riseDelay(col, row)) / RISE_MS);

  for (const t of map.tiles) {
    const [x, y] = tileXY(L, t.col, t.row);
    const p = progress(t.col, t.row);
    if (p < 1) {
      const e = easeOutBack(p);
      const size = T * (0.34 + 0.66 * e);
      const off = (T - size) / 2;
      ctx.fillStyle = LEVEL_COLORS[t.day.level] ?? LEVEL_COLORS[0];
      rrect(ctx, x + off, y + off, size, size, 3 + 3 * p);
      ctx.fill();
      if (p > 0.55 && p < 0.9 && t.day.level > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (0.9 - p) * 2;
        ctx.fillStyle = LEVEL_HI[t.day.level] ?? LEVEL_HI[1];
        rrect(ctx, x + off, y + off, size, size, 6);
        ctx.fill();
        ctx.restore();
      }
      if (p < RISE_CONTENT_AT) continue;
    } else {
      ctx.drawImage(tileTex(t.day.level, T, fnv1a(t.day.date) % 3), x, y, T, T);
      if (t.visited) {
        ctx.strokeStyle = 'rgba(255,236,190,.22)';
        ctx.lineWidth = 2;
        rrect(ctx, x + 1, y + 1, T - 2, T - 2, 6);
        ctx.stroke();
      }
    }
    const a = clamp01((p - RISE_CONTENT_AT) / (1 - RISE_CONTENT_AT));
    const cx = x + T / 2;
    const cy = y + T / 2;
    const bob = reduced ? 0 : Math.sin(now / 380 + t.idx) * 1.5;
    const breathe = reduced ? 1 : 1 + 0.05 * Math.sin(now / 260 + t.idx);
    const hidden = !o.revealAll && !t.seen && t.kind !== 'start';
    if (t.kind === 'start') {
      shadow(ctx, cx, cy + T * 0.32, T * 0.5);
      drawSprite(ctx, itemKey('coffin'), cx, cy, ss, a);
    } else if (hidden) {
      // The fog keeps its secret (requirement 4.5).
    } else if (t.kind === 'monster') {
      if (!t.resolved && t.tier > 0) {
        const tier = t.tier as 1 | 2 | 3 | 4;
        shadow(ctx, cx, cy + T * 0.34, T * 0.5);
        drawSprite(ctx, monsterKey(MONSTER_SPRITE[tier]), cx, cy + bob, mss, a * (tier === 1 ? 0.85 : 1), {
          sy: breathe,
          flip: !!heroPos && heroPos.col < t.col,
          rig: monRig(tier, now, { seed: t.idx * 397 }, reduced),
        });
      } else drawSprite(ctx, bonesKey(), cx, cy, ss, 0.7 * a);
    } else if (t.kind === 'chest') {
      if (!t.resolved) {
        shadow(ctx, cx, cy + T * 0.3, T * 0.55);
        drawSprite(ctx, itemKey('chest'), cx, cy, ss, a);
        if (!reduced && Math.sin(now / 500 + t.idx * 3) > 0.96) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(Math.round(cx + T * 0.18), Math.round(cy - T * 0.2), 2, 2);
        }
      } else drawSprite(ctx, itemKey('chest'), cx, cy, ss, a * 0.3);
    } else if (t.kind === 'wisp' && !t.resolved) {
      glow(ctx, cx, cy + bob, T * 0.36, 'rgba(140,255,200,A)', 0.9 * a);
      ctx.fillStyle = `rgba(230,255,240,${a})`;
      ctx.beginPath();
      ctx.arc(cx, cy + bob, T * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(160,255,210,${0.6 * a})`;
      for (let i = 0; i < 3; i++) {
        const an = (reduced ? 0 : now / 300) + i * 2.09;
        ctx.fillRect(Math.round(cx + Math.cos(an) * T * 0.2 - 1), Math.round(cy + bob + Math.sin(an) * T * 0.2 - 1), 2, 2);
      }
    } else if (t.kind === 'fog' && t.deco) {
      shadow(ctx, cx, cy + T * 0.34, T * 0.5, 0.25);
      drawSprite(ctx, itemKey('grave'), cx, cy + 2, ss, 0.8 * a);
    }
    if (hidden) {
      ctx.fillStyle = 'rgba(6,8,16,.55)';
      rrect(ctx, x, y, T, T, 6);
      ctx.fill();
    }
    if (t.bestDay && !map.emptyQuarter && a > 0) drawBestFlame(ctx, cx, cy, T, now, reduced);
  }

  // The boss node, never fogged (requirement 23.3); it rises with the last column.
  const bp = progress(map.cols, map.bossNode.row);
  if (bp >= RISE_CONTENT_AT) {
    drawBossNode(
      ctx,
      map,
      L,
      now,
      clamp01((bp - RISE_CONTENT_AT) / (1 - RISE_CONTENT_AT)),
      view?.banished ?? o.bossDown ?? false,
      view?.shards ?? o.shards ?? 0,
      view?.bound ?? (o.shards ?? 0) >= 3,
      reduced,
    );
  }

  // Legal-tile highlights, chevrons, and alerts (requirements 4.7, 23.1, 23.2).
  if (heroPos && targets.length) {
    const pulse = reduced ? 0.85 : 0.7 + 0.3 * Math.sin(now / 260);
    const [hx, hy] = posCenter(L, map, heroPos);
    for (const tg of targets) {
      const hot = same(o.hover, tg.to);
      const alpha = hot ? 1 : pulse * 0.8;
      let rx: number;
      let ry: number;
      let rw: number;
      let rh: number;
      if (tg.boss) ({ x: rx, y: ry, w: rw, h: rh } = bossRect(L, map));
      else {
        [rx, ry] = tileXY(L, tg.to.col, tg.to.row);
        rw = rh = T;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = HIGHLIGHT;
      ctx.lineWidth = hot ? 3 : 2;
      rrect(ctx, rx + 2, ry + 2, rw - 4, rh - 4, 5);
      ctx.stroke();
      if (hot) {
        ctx.fillStyle = 'rgba(217,198,255,.12)';
        rrect(ctx, rx + 2, ry + 2, rw - 4, rh - 4, 5);
        ctx.fill();
      }
      ctx.restore();
      const tx = rx + rw / 2;
      const ty = ry + rh / 2;
      const dx = tx - hx;
      const dy = ty - hy;
      const l = Math.hypot(dx, dy) || 1;
      const size = Math.max(3, Math.round(T * 0.12));
      const cxv = tx - (dx / l) * (rw / 2 - size - 1);
      const cyv = ty - (dy / l) * (Math.min(rw, rh) / 2 - size - 1);
      drawChevron(ctx, cxv, cyv, dx, dy, size, tg.boss ? 'Boss' : tg.key, alpha);
      if (tg.monster && !tg.boss) drawAlert(ctx, rx + T * 0.82, ry + 2, now, reduced);
    }
  }

  if (!o.hero) return null;
  const h = o.hero;
  let k = 1;
  let [cx, cy] = posCenter(L, map, h.pos);
  if (h.anim && !reduced) {
    k = clamp01((now - h.anim.start) / HOP_MS);
    const [fx, fy] = posCenter(L, map, h.anim.from);
    cx = fx + (cx - fx) * k;
    cy = fy + (cy - fy) * k;
  }
  const ik = h.idleHop !== null && !reduced ? clamp01((now - h.idleHop) / IDLE_HOP_MS) : 1;
  const hop = reduced ? 0 : Math.sin(Math.PI * k) * T * 0.2 + Math.sin(Math.PI * ik) * T * 0.16;
  const hss = T >= 40 ? 2 : 1;
  const landed = h.anim ? now - h.anim.start - HOP_MS : Infinity;
  const squash = reduced || !h.anim || k < 1 ? 1 : 1 - 0.12 * Math.max(0, 1 - landed / 120);
  if (h.aura > 0) glow(ctx, cx, cy, T * (0.55 + 0.08 * h.aura), 'rgba(180,140,255,A)', 0.25 + 0.12 * h.aura + (reduced ? 0 : 0.08 * Math.sin(now / 250)));
  shadow(ctx, cx, cy + T * 0.34, T * (0.5 - (hop / T) * 0.6));
  const hy = cy - hop - T * 0.12 + (reduced ? 0 : Math.sin(now / 300));
  const moving = k < 1 || ik < 1;
  const rig = heroRig(now, { moving, land: squash < 1 ? 1 : 0, cls: h.cls }, reduced);
  const key = heroKey(h.cls, h.race, heroFrame(now, { moving: k < 1, reduced }));
  // Every move goes one column right, so the hero faces right (requirement 4.8) except after the Rogue's idle turn.
  const flip = h.face === -1;
  drawSprite(ctx, key, cx, hy, hss, 1, { sy: squash * (reduced ? 1 : 1 + 0.02 * Math.sin(now / 420)), sx: 2 - squash, rig, flip });
  heroFX(ctx, h, cx, hy, hss, now, flip, 1, reduced);
  const motes = Math.round(h.aura * 2);
  for (let i = 0; i < motes; i++) {
    const an = (reduced ? 0 : now / 600) + (i * Math.PI * 2) / motes;
    const rr = T * 0.48;
    ctx.fillStyle = 'rgba(210,180,255,.85)';
    ctx.fillRect(Math.round(cx + Math.cos(an) * rr - 1.5), Math.round(cy - hop + Math.sin(an) * rr * 0.5 - 1.5), 3, 3);
  }
  return { x: cx, y: cy };
}
