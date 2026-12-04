// The relic overlay (prototype showRelicOffer; requirement 12.4). An offer is shown 380 ms after it is made, with
// one card per relic (icon, "n. Name", text); the first card is focused, and the overlay hides as soon as the run
// leaves the offer. Keys 1–3 are handled in main.ts; a click sends the same pick. The chest sound is `soundsFor`'s.
import { relicById, type RunState } from '../../engine';
import { esc, sizeCanvas } from '../dom';
import { PACING } from '../pacing';
import { itemKey } from '../sprites/build';
import { drawSprite, glow } from '../sprites/draw';

export type RelicOverlay = {
  /** Shows, schedules, or hides the overlay for a state. */
  update(s: RunState): void;
};

/** Mounts the overlay on `#relic`; `pick(i)` sends `pickRelic`. */
export function createRelicOverlay(pick: (i: number) => void, root: ParentNode = document): RelicOverlay {
  const box = root.querySelector<HTMLElement>('#relic');
  const title = root.querySelector<HTMLElement>('#relic-title');
  const cards = root.querySelector<HTMLElement>('#relic-cards');
  /** The offer drawn or waiting to be drawn, as "ids|title"; null when none. */
  let current: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function hide(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    current = null;
    if (box) box.hidden = true;
  }

  function draw(s: RunState): void {
    if (!box || !cards || !s.relicOffer) return;
    if (title) title.textContent = s.relicTitle || 'The chest holds a relic. Choose one.';
    cards.innerHTML = '';
    s.relicOffer.forEach((id, i) => {
      const r = relicById(id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'relic-card';
      b.innerHTML = `<canvas aria-hidden="true"></canvas><span class="rn">${i + 1}. ${esc(r.name)}</span><span class="rt">${esc(r.text)}</span>`;
      const cv = b.querySelector('canvas');
      if (cv) {
        const ctx = sizeCanvas(cv, 64, 52);
        glow(ctx, 32, 26, 30, 'rgba(255,210,87,A)', 0.25);
        drawSprite(ctx, itemKey(`r_${id}`), 32, 26, 4);
      }
      b.addEventListener('click', () => pick(i));
      cards.appendChild(b);
    });
    box.hidden = false;
    cards.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  return {
    update(s: RunState): void {
      if (s.status !== 'relic' || !s.relicOffer) return hide();
      const key = `${s.relicOffer.join(',')}|${s.relicTitle ?? ''}`;
      if (key === current) return;
      hide();
      current = key;
      timer = setTimeout(() => {
        timer = null;
        draw(s);
      }, PACING.relicShow);
    },
  };
}
