# Smoke check (presentation task 10.2)

Run with the Playwright power (`browser_run_code_unsafe`) or a Node script on `playwright-core`, after `npm run build`.
Do not start a dev server: serve `dist/` through request routing.

## Setup

- Route `https://cq.preview/contribquest/**` to files under `dist/`: strip the `/contribquest/` prefix, map a URL
  ending in `/` to its `index.html`, and set `text/javascript`, `text/css`, `text/html`, `image/png` content types.
- Let `https://github-contributions-api.jogruber.de/**` and `github.com` / `githubusercontent.com` (avatars) through
  to the network. Answer other hosts with an empty 204 (fonts: an empty stylesheet).
- Record every request ending in `.mp3`, `.ogg`, `.wav`, `.m4a`, or `.flac`. Expect none.
- Collect `pageerror` events and `console` messages of type `error`. Expect none. The one allowed exception is the
  browser's own "Failed to load resource: 404" line while the unknown-username step is loading.
- Timing bot for fights: the harness hooks the gauge draw function in its served copy of the `next-*.js` bundle
  (`function X(e,t,n,r){if(e.clearRect(0,0,Y.w,Y.h)` gets `window.__cqHook&&window.__cqHook(t,n);` prepended), reads
  the current test's target, and presses Space through `page.keyboard` on the target time. For a game-over run the bot
  is switched off (`window.__cqNoBot = true`), so every test times out.
- Play loop, keyboard only: on the map press ArrowRight, ArrowUp, ArrowDown in turn (300 ms apart); with a relic offer
  open press `1`; in a fight press `a` at the choice and let the bot press Space; stop when `#screen-end` is shown.

## Steps

1. 1280 × 720, `/contribquest/next/`: the start screen shows the title, the teaser canvas, and the form above the
   fold. Click "Play the demo": the summary shows 5 race and 4 class cards; pick a race and a class; the portrait says a
   line. "Enter the graph": the map shows after the rise; the Commit Blessing relic offer opens with three cards.
2. Play two fights, reload the page: the start screen offers "Continue demo-necromancer's run"; Continue restores the
   map with the same HUD text. Play on through the boss: the results screen shows "The Phantom is banished…", both
   tables, the today line, and the trophy grid (14 trophies, new ones marked).
3. Reload: Continue on the finished run opens the results. "Play this graph again" enters the map with a fresh run
   (Week 1/14) and fights work.
4. `?u=Rikuuuy`: the loading screen says "Summoning Rikuuuy's graph…", then the summary for Rikuuuy with live data and
   the avatar; Enter (keyboard) enters the map; one fight.
5. The form: type `Rikuuuy`, Enter: summary. "Different username": start screen, username field focused, no Continue.
   An unknown name shows "No GitHub user called … was found. You can still play the demo." with the link; the link
   opens the demo summary. `bad name!` shows "That is not a valid GitHub username."
6. Keyboard only at 1280 × 720 and 360 × 740: `?demo`, Enter on the focused "Enter the graph", play to victory; and
   with the bot off, play to game over ("You became part of the graph.").
7. 390 × 844: the summary has no horizontal overflow.
8. `/contribquest/` redirects to `/contribquest/prototype/`, which loads ("ContribQuest: The Haunted Graph (preview)").

## Last run (30 Nov 2026, branch `feature/render-c-screens`)

All steps passed: victory at 1280 and 360 px by keyboard, game over at 1280 and 360 px by keyboard, Continue after a
reload mid-run and after the end, Play this graph again, live `?u=Rikuuuy` and the form against the real API, the
unknown-username error with the demo link, zero page errors, zero console errors, zero audio file requests.
Screenshots: `/projects/sandbox/preview-next/c-1-start.png` … `c-9-gameover-360.png`.
