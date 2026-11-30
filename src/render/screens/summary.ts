// The summary screen (prototype showSummary, renderRacePick, renderClassPick, refreshCalib; requirements 7.3–7.6,
// 17.5). It renders progression's `summaryView`, the race and class cards as radio buttons with a 2× sprite, the
// Calm and Auto-timing options, the timing offset calibration, and the avatar. The portrait is drawn still here;
// its animation, hop, and lines belong to the personality module. Every choice goes back to main.ts, which
// dispatches and saves.
import type { ClassId, RaceId } from '../../data/schema';
import { CLASS_INFO, classCardLine, classDiff, RACE_INFO, summaryView, type RunState } from '../../engine';
import { $, esc, sizeCanvas } from '../dom';
import { avgOffset, HIT_METER, offText } from '../hit-meter';
import { starsHtml } from '../hud';
import { drawSprite, glow } from '../sprites/draw';
import { heroFX, heroKey } from '../sprites/hero';

export type SummaryOptions = { calm: boolean; assist: boolean };

export type SummaryDeps = {
  onRace(race: RaceId): void;
  onClass(cls: ClassId): void;
  onOptions(opts: SummaryOptions): void;
  /** The offset slider moved (ms). */
  onOffset(ms: number): void;
  /** "Use my average". */
  onCalibrate(): void;
  onEnter(): void;
  /** "Different username". */
  onBack(): void;
};

export type SummaryScreen = {
  /** Renders the summary for a run; the options and calibration come from the current settings. */
  render(state: RunState, opts: SummaryOptions): void;
  /** The offset slider, its value, and the calibration note from the offset and error history. */
  calib(offset: number, hist: readonly number[], note?: string): void;
  /** Focuses the chosen card of a group, after a choice re-rendered it. */
  focusChosen(group: 'race' | 'class'): void;
};

export const PORTRAIT_SIZE = 170;
export const PORTRAIT_SCALE = 6;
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

  avatar.addEventListener('error', () => {
    avatar.hidden = true;
  });
  const opts = () => deps.onOptions({ calm: calm.checked, assist: assist.checked });
  calm.addEventListener('change', opts);
  assist.addEventListener('change', opts);
  offset.addEventListener('input', () => deps.onOffset(Number(offset.value)));
  calibBtn.addEventListener('click', () => deps.onCalibrate());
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

  function drawPortrait(s: RunState): void {
    const ctx = sizeCanvas(portrait, PORTRAIT_SIZE, PORTRAIT_SIZE);
    const c = PORTRAIT_SIZE / 2;
    const h = s.hero;
    if (h.aura) glow(ctx, c, c, 70, 'rgba(157,123,255,A)', 0.18 + 0.06 * h.aura);
    drawSprite(ctx, heroKey(h.cls, h.race), c, c, PORTRAIT_SCALE);
    heroFX(ctx, { cls: h.cls, race: h.race }, c, c, PORTRAIT_SCALE, 0);
  }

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
      drawPortrait(s);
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
  };
  return screen;
}
