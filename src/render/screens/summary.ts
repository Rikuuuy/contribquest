// The summary screen (prototype showSummary, renderRacePick, renderClassPick, refreshCalib; requirements 7.3–7.6,
// 17.5). It renders progression's `summaryView`, the race and class cards as radio buttons with a 2× sprite, the
// Calm and Auto-timing options, the timing offset calibration, and the avatar. The portrait (prototype
// drawPortrait, heroSay, pokePortrait; requirements 7.1, 7.2, 7.4) breathes, follows the pointer with its eyes,
// plays the class flourish, and hops and speaks when poked or after a choice. Every choice goes back to main.ts,
// which dispatches and saves.
import type { ClassId, RaceId } from '../../data/schema';
import type { Graphics } from '../../data/settings';
import { CLASS_INFO, classCardLine, classDiff, RACE_INFO, summaryView, type RunState } from '../../engine';
import { $, esc, sizeCanvas } from '../dom';
import { avgOffset, HIT_METER, offText } from '../hit-meter';
import { starsHtml } from '../hud';
import { REDUCED } from '../motion';
import { BUBBLE, linePool, pickLine, PORTRAIT_HOP_MS } from '../personality';
import { drawSprite, glow, shadow } from '../sprites/draw';
import { heroFrame, heroFX, heroKey } from '../sprites/hero';
import { heroRig } from '../sprites/rig';

export type SummaryOptions = { calm: boolean; assist: boolean };

export type SummaryDeps = {
  onRace(race: RaceId): void;
  onClass(cls: ClassId): void;
  onOptions(opts: SummaryOptions): void;
  /** The offset slider moved (ms). */
  onOffset(ms: number): void;
  /** "Use my average". */
  onCalibrate(): void;
  /** The Graphics select changed (requirement 25.9). */
  onGraphics?(g: Graphics): void;
  onEnter(): void;
  /** "Different username". */
  onBack(): void;
  /** The portrait was clicked or activated with Enter or Space (the `wisp` sound). */
  onPoke?(): void;
};

export type SummaryScreen = {
  /** Renders the summary for a run; the options and calibration come from the current settings. */
  render(state: RunState, opts: SummaryOptions): void;
  /** The offset slider, its value, and the calibration note from the offset and error history. */
  calib(offset: number, hist: readonly number[], note?: string): void;
  /** Focuses the chosen card of a group, after a choice re-rendered it. */
  focusChosen(group: 'race' | 'class'): void;
  /** The portrait hops and says `text` (a race or class choice, requirement 7.4). */
  react(text: string): void;
  /** Shows the Graphics setting; `locked` disables the select because `?renderer=` decides. */
  setGraphics(g: Graphics, locked: boolean): void;
};

export const PORTRAIT_SIZE = 170;
export const PORTRAIT_SCALE = 6;
/** Pointer distance from the portrait centre past which the eyes look aside (px). */
const LOOK_PX = 50;
const CARD_SIZE = 56;
const CARD_SCALE = 2;

/** The calibration note (prototype refreshCalib). */
export function calibNote(hist: readonly number[]): string {
  const need = HIT_METER.minAvg - hist.length;
  if (need > 0) return `Press in ${need} more fight${need === 1 ? '' : 's'} to measure your timing.`;
  return `You press ${offText(avgOffset(hist)).toLowerCase()} on average (${hist.length} presses).`;
}

/** "+15 ms", "0 ms", "-20 ms". */
export function offsetLabel(ms: number): string {
  return `${ms > 0 ? '+' : ''}${ms} ms`;
}

/** Mounts the summary screen on the page markup. */
export function createSummaryScreen(deps: SummaryDeps, root: ParentNode = document): SummaryScreen {
  const raceBox = $('#race-pick', root);
  const classBox = $('#class-pick', root);
  const calm = $<HTMLInputElement>('#opt-calm', root);
  const assist = $<HTMLInputElement>('#opt-assist', root);
  const offset = $<HTMLInputElement>('#opt-offset', root);
  const offsetV = $('#opt-offset-v', root);
  const calibBtn = $<HTMLButtonElement>('#btn-calib', root);
  const calibText = $('#calib-note', root);
  const avatar = $<HTMLImageElement>('#sum-avatar', root);
  const portrait = $<HTMLCanvasElement>('#hero-portrait', root);
  const gfx = root.querySelector<HTMLSelectElement>('#opt-gfx');

  avatar.addEventListener('error', () => {
    avatar.hidden = true;
  });
  const opts = () => deps.onOptions({ calm: calm.checked, assist: assist.checked });
  calm.addEventListener('change', opts);
  assist.addEventListener('change', opts);
  offset.addEventListener('input', () => deps.onOffset(Number(offset.value)));
  calibBtn.addEventListener('click', () => deps.onCalibrate());
  gfx?.addEventListener('change', () => deps.onGraphics?.(gfx.value as Graphics));
  $('#btn-enter', root).addEventListener('click', () => deps.onEnter());
  $('#btn-back', root).addEventListener('click', () => deps.onBack());

  const set = (sel: string, text: string) => {
    $(sel, root).textContent = text;
  };

  function card(box: HTMLElement, checked: boolean, disabled: boolean, html: string, cls: ClassId, race: RaceId, pick: () => void): void {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'class-card';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(checked));
    b.disabled = disabled;
    b.innerHTML = `<canvas aria-hidden="true"></canvas>${html}`;
    const ctx = sizeCanvas($<HTMLCanvasElement>('canvas', b), CARD_SIZE, CARD_SIZE);
    const c = CARD_SIZE / 2;
    drawSprite(ctx, heroKey(cls, race), c, c, CARD_SCALE);
    heroFX(ctx, { cls, race }, c, c, CARD_SCALE, 0);
    b.addEventListener('click', pick);
    box.appendChild(b);
  }

  // Portrait animation: the run shown, the last hop, the pointer x, and the bubble timer.
  const pt = { run: null as RunState | null, ctx: null as CanvasRenderingContext2D | null, hop: -Infinity, mx: null as number | null, raf: 0 };
  const bubble = root.querySelector<HTMLElement>('#portrait-bubble');
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  const summaryEl = portrait.closest<HTMLElement>('.screen');

  function say(text: string): void {
    if (!bubble || !text) return;
    bubble.textContent = text;
    bubble.hidden = false;
    if (bubbleTimer !== null) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => {
      bubbleTimer = null;
      bubble.hidden = true;
    }, BUBBLE.portraitMs);
  }

  /** The prototype drawPortrait at time `now`. */
  function drawPortrait(now: number): void {
    const ctx = pt.ctx;
    const s = pt.run;
    if (!ctx || !s) return;
    const h = s.hero;
    const reduced = REDUCED;
    const c = PORTRAIT_SIZE / 2;
    ctx.clearRect(0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    if (h.aura) glow(ctx, c, 90, 82, 'rgba(180,140,255,A)', 0.18 + 0.1 * h.aura + (reduced ? 0 : 0.05 * Math.sin(now / 400)));
    let look: -1 | 0 | 1 = 0;
    if (pt.mx !== null) {
      const r = portrait.getBoundingClientRect();
      const dx = pt.mx - (r.left + r.width / 2);
      look = dx < -LOOK_PX ? -1 : dx > LOOK_PX ? 1 : 0;
    }
    const hk = Math.min(1, Math.max(0, (now - pt.hop) / PORTRAIT_HOP_MS));
    const hop = reduced ? 0 : Math.sin(Math.PI * hk) * 18;
    const breathe = reduced ? 1 : 1 + 0.025 * Math.sin(now / 450);
    shadow(ctx, c, 160, 90 - hop, 0.4);
    const rig = heroRig(now, { look, land: hk > 0.8 && hk < 1 ? 1 : 0, cls: h.cls }, reduced);
    const y = 86 - hop;
    drawSprite(ctx, heroKey(h.cls, h.race, heroFrame(now, { look, reduced })), c, y, PORTRAIT_SCALE, 1, { sy: breathe, rig });
    heroFX(ctx, h, c, y, PORTRAIT_SCALE, now, false, 1, reduced);
    if (reduced) return;
    // The class flourish, once per 4 s cycle.
    const ph = (now / 1000) % 4;
    if (h.cls === 'mage' && ph < 1.2) {
      ctx.fillStyle = `rgba(159,231,255,${0.8 - ph * 0.6})`;
      for (let i = 0; i < 3; i++) ctx.fillRect(140 + Math.sin(now / 200 + i) * 6, 40 - ph * 20 - i * 6, 3, 3);
    } else if (h.cls === 'wanderer' && ph < 1.4) glow(ctx, 136, 108, 16, 'rgba(255,210,122,A)', 0.6 - ph * 0.4);
    else if (h.cls === 'knight' && ph > 3.6) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(130, 40 + ((ph - 3.6) / 0.4) * 40, 4, 4);
    } else if (h.cls === 'rogue' && ph > 3.5) {
      ctx.fillStyle = '#d8dde6';
      const a = (ph - 3.5) * 12;
      ctx.fillRect(22 + Math.cos(a) * 6, 112 + Math.sin(a) * 6, 3, 3);
      ctx.fillRect(148 - Math.cos(a) * 6, 112 + Math.sin(a) * 6, 3, 3);
    }
  }

  /** Runs while the summary is visible; `render` restarts it. */
  function portraitFrame(now: number): void {
    pt.raf = 0;
    if (!pt.run || summaryEl?.hidden) return;
    try {
      drawPortrait(now);
    } catch (e) {
      console.error(e);
      return;
    }
    pt.raf = requestAnimationFrame(portraitFrame);
  }

  function poke(): void {
    if (!pt.run) return;
    pt.hop = performance.now();
    say(pickLine(linePool(pt.run.hero), Math.random()));
    deps.onPoke?.();
  }
  portrait.addEventListener('click', poke);
  portrait.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    poke();
  });
  addEventListener('pointermove', (e) => {
    pt.mx = e.clientX;
  });

  const screen: SummaryScreen = {
    render(s: RunState, o: SummaryOptions): void {
      const v = summaryView(s);
      const h = s.hero;
      $('#sum-title', root).innerHTML = esc(v.title).replace(
        esc(s.set.username),
        `<span id="sum-name">${esc(s.set.username)}</span>`,
      );
      set('#sum-range', v.range);
      set('#sum-identity', v.identity);
      set('#sum-aura', v.aura);
      if (v.avatarUrl) {
        avatar.hidden = false;
        if (avatar.getAttribute('src') !== v.avatarUrl) avatar.src = v.avatarUrl;
      } else {
        avatar.hidden = true;
        avatar.removeAttribute('src');
      }
      $('#sum-stats', root).innerHTML = v.stats
        .map((x) => `<div class="stat"><div class="k">${esc(x.k)}</div><div class="v">${esc(x.v)} <small>${esc(x.sub)}</small></div></div>`)
        .join('');
      set('#sum-trait', v.trait.name);
      set('#sum-trait-text', v.trait.text);
      const quiet = $('#sum-quiet', root);
      quiet.hidden = v.quiet === null;
      if (v.quiet !== null) quiet.textContent = v.quiet;
      $('#sum-omen', root).className = `stat omen ${v.omen.kind}`;
      set('#sum-omen-k', v.omen.k);
      set('#sum-omen-v', v.omen.v);
      set('#sum-omen-t', v.omen.text);
      $('#sum-xp', root).innerHTML =
        'XP per level: ' + v.xpTable.map((r) => `<span class="${r.current ? 'on' : ''}">L${r.level} ${r.xp}</span>`).join('');

      const locked = s.stats.steps > 0;
      raceBox.innerHTML = '';
      for (const [id, R] of Object.entries(RACE_INFO) as [RaceId, (typeof RACE_INFO)[RaceId]][]) {
        card(raceBox, h.race === id, locked && h.race !== id, `<span class="cn">${esc(R.name)}</span><span class="ct">${esc(R.text)}</span>`, h.cls, id, () =>
          deps.onRace(id),
        );
      }
      classBox.innerHTML = '';
      for (const [id, C] of Object.entries(CLASS_INFO) as [ClassId, (typeof CLASS_INFO)[ClassId]][]) {
        const D = classDiff(id);
        const html =
          `<span class="cn">${esc(C.name)}</span><span class="cd d${D.stars}">${starsHtml(D.stars)} ${esc(D.label.toUpperCase())}</span>` +
          `<span class="ct">${esc(C.text)}</span><span class="ct cdx">${esc(classCardLine(id))}</span>`;
        card(classBox, h.cls === id, locked && h.cls !== id, html, id, h.race, () => deps.onClass(id));
      }
      calm.checked = o.calm;
      assist.checked = o.assist;
      if (!pt.ctx) pt.ctx = sizeCanvas(portrait, PORTRAIT_SIZE, PORTRAIT_SIZE);
      pt.run = s;
      drawPortrait(performance.now());
      if (!pt.raf && typeof requestAnimationFrame === 'function') pt.raf = requestAnimationFrame(portraitFrame);
    },
    calib(ms: number, hist: readonly number[], note?: string): void {
      offset.value = String(ms);
      offsetV.textContent = offsetLabel(ms);
      calibBtn.disabled = hist.length < HIT_METER.minAvg;
      calibText.textContent = note ?? calibNote(hist);
    },
    focusChosen(group: 'race' | 'class'): void {
      const box = group === 'race' ? raceBox : classBox;
      box.querySelector<HTMLElement>('.class-card[aria-checked="true"]')?.focus();
    },
    react(text: string): void {
      pt.hop = performance.now();
      say(text);
    },
    setGraphics(g: Graphics, locked: boolean): void {
      if (!gfx) return;
      gfx.value = g;
      gfx.disabled = locked;
      gfx.title = locked ? 'Set by ?renderer= in the address' : '';
    },
  };
  return screen;
}
