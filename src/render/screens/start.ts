// The start and loading screens (prototype startUser, refreshContinue; requirements 1.1–1.4, 15.2). The teaser
// loop belongs to the renderer (`showTeaser`); this module owns the form, the error line with its demo link, the
// Continue button, the trophy line, and the loading text. It never loads anything: main.ts calls the data layer.
import type { Graphics } from '../../data/settings';
import { $, esc } from '../dom';

export type StartScreenDeps = {
  /** "Raise my graph" with the raw field values; main.ts validates and loads them. */
  onSubmit(username: string, friend: string): void;
  /** "Play the demo", from the button or the error line's link. */
  onDemo(): void;
  /** The Continue button. */
  onContinue(): void;
  /** The Graphics select changed (requirement 25.9); main.ts saves it and swaps the renderer. */
  onGraphics?(g: Graphics): void;
};

export type StartScreen = {
  /** Shows a load or map error followed by the demo link (requirement 1.4); null hides the line. */
  error(message: string | null, demoLink?: boolean): void;
  /** The Continue button with its label (`continueLabel`), or hidden for null (requirement 15.2). */
  setContinue(label: string | null): void;
  /** The trophy line under the form (`startTrophyLine`); empty hides nothing but shows no text. */
  setTrophyLine(text: string): void;
  /** The loading screen's text (`loadingText`, requirement 1.3). */
  setLoading(text: string): void;
  /** Fills the form fields, e.g. from `?u=` and `?vs=`. */
  fill(username: string, friend?: string | null): void;
  /** Focuses the username field. */
  focus(): void;
  /** Shows the Graphics setting; `locked` disables the select because `?renderer=` decides. */
  setGraphics(g: Graphics, locked: boolean): void;
};

/** The error line's markup: the escaped message, then the demo link (prototype wording). */
export function errorHtml(message: string, demoLink = true): string {
  const msg = esc(message);
  return demoLink ? `${msg} You can still <a href="#" id="err-demo">play the demo</a>.` : msg;
}

/** Mounts the start and loading screens on the page markup. */
export function createStartScreen(deps: StartScreenDeps, root: ParentNode = document): StartScreen {
  const form = $<HTMLFormElement>('#form', root);
  const user = $<HTMLInputElement>('#username', root);
  const vs = root.querySelector<HTMLInputElement>('#vs');
  const err = $('#start-error', root);
  const contRow = $('#continue-row', root);
  const contBtn = $<HTMLButtonElement>('#btn-continue', root);
  const trophies = $('#start-trophies', root);
  const loading = $('#loading-text', root);
  const gfx = root.querySelector<HTMLSelectElement>('#opt-gfx-start');

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    deps.onSubmit(user.value, vs?.value ?? '');
  });
  $('#btn-demo', root).addEventListener('click', () => deps.onDemo());
  contBtn.addEventListener('click', () => deps.onContinue());
  err.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('#err-demo');
    if (!a) return;
    e.preventDefault();
    deps.onDemo();
  });
  gfx?.addEventListener('change', () => deps.onGraphics?.(gfx.value as Graphics));

  return {
    error(message: string | null, demoLink = true): void {
      err.hidden = message === null;
      err.innerHTML = message === null ? '' : errorHtml(message, demoLink);
    },
    setContinue(label: string | null): void {
      contRow.hidden = label === null;
      contBtn.textContent = label ?? '';
    },
    setTrophyLine(text: string): void {
      trophies.textContent = text;
    },
    setLoading(text: string): void {
      loading.textContent = text;
    },
    fill(username: string, friend: string | null = null): void {
      user.value = username;
      if (vs && friend !== null) vs.value = friend;
    },
    focus(): void {
      user.focus({ preventScroll: true });
    },
    setGraphics(g: Graphics, locked: boolean): void {
      if (!gfx) return;
      gfx.value = g;
      gfx.disabled = locked;
      gfx.title = locked ? 'Set by ?renderer= in the address' : '';
    },
  };
}
