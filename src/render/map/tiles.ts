// Flat tile textures (prototype tileTex, fogTex), seeded with `makeRng` so the noise is stable per day. Used by
// the flat renderer's `drawMap` and the share card. Canvases are cached for the page session.
import { makeRng } from '../../mapgen';
import { rrect } from '../sprites/draw';
import { LEVEL_COLORS, LEVEL_HI } from '../palette';

const TEX = new Map<string, HTMLCanvasElement>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas context unavailable');
  return [c, x];
}

/**
 * The textured rounded square for a day `level` at tile size `T` (CSS px) and variant `v` (0–2, from the date
 * hash): pixel noise, cracks on level 0, brighter grass tufts on levels 1–4, a lit top edge and a dark bottom edge.
 * Drawn at `dpr` so it stays sharp on dense screens.
 */
export function tileTex(level: number, T: number, v: number, dpr: number = globalThis.devicePixelRatio || 1): HTMLCanvasElement {
  const key = `${level}:${T}:${v}:${dpr}`;
  const hit = TEX.get(key);
  if (hit) return hit;
  const [c, x] = canvas(Math.round(T * dpr), Math.round(T * dpr));
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const px = Math.max(2, Math.round(T / 12));
  const r = makeRng(level * 7919 + v * 104729 + T);
  rrect(x, 0, 0, T, T, 6);
  x.save();
  x.clip();
  x.fillStyle = LEVEL_COLORS[level] ?? LEVEL_COLORS[0];
  x.fillRect(0, 0, T, T);
  for (let yy = 0; yy < T; yy += px)
    for (let xx = 0; xx < T; xx += px) {
      const q = r.next();
      if (q < 0.13) {
        x.fillStyle = `rgba(255,255,255,${level ? 0.07 : 0.03})`;
        x.fillRect(xx, yy, px, px);
      } else if (q < 0.25) {
        x.fillStyle = 'rgba(0,0,0,.18)';
        x.fillRect(xx, yy, px, px);
      }
    }
  if (level === 0) {
    x.strokeStyle = 'rgba(0,0,0,.45)';
    x.lineWidth = 1;
    for (let i = 0; i < 2; i++) {
      let cx = r.next() * T;
      let cy = r.next() * T;
      x.beginPath();
      x.moveTo(cx, cy);
      for (let k = 0; k < 3; k++) {
        cx += (r.next() - 0.5) * T * 0.4;
        cy += (r.next() - 0.5) * T * 0.4;
        x.lineTo(cx, cy);
      }
      x.stroke();
    }
  } else {
    x.fillStyle = LEVEL_HI[level] ?? LEVEL_HI[1];
    for (let i = 0; i < 2 + level; i++) {
      const tx = Math.floor((r.next() * (T - px * 2)) / px) * px;
      const ty = Math.floor((r.next() * (T - px * 3)) / px) * px + px;
      x.fillRect(tx, ty, px, px * 2);
      x.fillRect(tx + px, ty + px, px, px);
    }
  }
  x.fillStyle = 'rgba(255,255,255,.10)';
  x.fillRect(0, 0, T, px);
  x.fillStyle = 'rgba(0,0,0,.30)';
  x.fillRect(0, T - px, T, px);
  x.restore();
  TEX.set(key, c);
  return c;
}

let FOG: HTMLCanvasElement | null = null;

/** A 320 × 150 cloud texture of soft pale blobs (prototype fogTex), seeded so it never changes. */
export function fogTex(): HTMLCanvasElement {
  if (FOG) return FOG;
  const [c, x] = canvas(320, 150);
  const r = makeRng(77);
  for (let i = 0; i < 46; i++) {
    const bx = 30 + r.next() * 260;
    const by = r.next() * 150;
    const br = 18 + r.next() * 40;
    const g = x.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, 'rgba(190,200,240,.5)');
    g.addColorStop(1, 'rgba(190,200,240,0)');
    x.fillStyle = g;
    x.fillRect(bx - br, by - br, br * 2, br * 2);
  }
  return (FOG = c);
}
