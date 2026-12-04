// The results screen (prototype showEnd, renderTrophies; requirement 15.1): progression's `resultsView` (title in
// win or lose style, the line, the "IN THE GRAPH" and GitHub rows, the today line) and the trophy heading and grid
// from `trophyList`, with held and new trophies marked. Every value is escaped. The buttons are wired in main.ts.
import type { ResultsView } from '../../engine';
import { $, esc } from '../dom';

/** The shape of progression's `trophyList`. */
export type TrophyGrid = {
  head: string;
  items: readonly { id: string; name: string; text: string; got: boolean; isNew: boolean }[];
};

const rows = (list: readonly [string, string][]): string =>
  list.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');

/** Fills `#screen-end`; a null grid hides the trophy section. */
export function renderResults(v: ResultsView, trophies: TrophyGrid | null, root: ParentNode = document): void {
  const title = $('#end-title', root);
  title.textContent = v.title;
  title.className = v.won ? 'win' : 'lose';
  $('#end-sub', root).textContent = v.sub;
  $('#end-game', root).innerHTML = rows(v.game);
  const gh = $('#end-gh', root);
  gh.innerHTML = rows(v.gh);
  const ghHead = gh.closest('.card')?.querySelector('h3');
  if (ghHead) ghHead.textContent = v.ghTitle;
  $('#end-today', root).textContent = v.today;
  const wrap = $('#end-trophies-wrap', root);
  wrap.hidden = !trophies;
  $('#end-trophy-head', root).textContent = trophies?.head ?? '';
  $('#end-trophies', root).innerHTML = (trophies?.items ?? [])
    .map(
      (t) =>
        `<div class="trophy${t.got ? ' got' : ''}${t.isNew ? ' new' : ''}"><b>${esc(t.name)}</b>${esc(t.text)}</div>`,
    )
    .join('');
}
