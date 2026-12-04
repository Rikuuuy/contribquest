# Kiro journal

A short log of how ContribQuest is built with Kiro, 3–5 lines per working day. Entries are written from `git log`, the merged pull requests, and the files Kiro produced. Dates are commit dates in UTC (WIB is UTC+7).

## Mon 16 Nov 2026: planning and the data-source spike (Kiro Web)

- **Kiro client:** Kiro Web, chat sessions.
- Planned the game and wrote PRD v1.2 (`contribquest-prd-v1.2.md`, outside the repo at first).
- Data-source spike: checked how to read a public contribution calendar without a server or a token, and chose the community API `grubersjoe/github-contributions-api` (see the README's data section).
- Built a first single-file preview with a small balance bot (`bot.js`) and took screenshots to test the idea. No repository yet.

## Tue 17 Nov 2026: the vibe-coded prototype goes into the repo

- **Kiro client:** Kiro Web, vibe coding (prompt → code → screenshot check, no specs).
- `1e57838` committed the design prototype (`prototype/index.html`), PRD v1.2, and the screenshots.
- PR #1 *Add timing tests (QTE) to every combat action*.
- PR #2 *Add sound, lighting, particles, and combat animation*.
- PR #3 *Add monster attack patterns, boss phase 2, and relics*.

## Wed 18 Nov 2026: hero systems and art, still vibe-coded

- **Kiro client:** Kiro Web, vibe coding.
- PR #4 *Add friend raids, daily omen, trophies, and share card*.
- PR #5 *Add hero classes with their own timing tests*.
- PR #6 *Add detailed hero sprites, races, and interactive idle behaviour*.
- PR #7 *Add 24px shaded heroes, class difficulty, and rising timing pressure*. Balance was checked with bots run by hand in the browser, 4 seeds per class. Two bugs (hero missing from the combat stage, a face-row typo) were only caught by screenshots, which showed the limits of one 2,669-line file.

## Thu 19 Nov 2026: build plan, then Phase 0 as a spec-driven agent workflow

- **Kiro client:** Kiro Web, a multi-step agent workflow (one subagent per step, each step committing its own work), chosen to keep credit use down and make each step reviewable.
- PR #8 *Add the build plan from prototype to submission* (`docs/BUILD-PLAN.md`): rebuild as a TypeScript project from Kiro specs, keep the prototype as the reference.
- Phase 0 on branch `phase-0/foundations`: PRD v1.5 (`9cc5542`), steering (`99f294c`), 6 specs (`e41245f`, `ed5685f`), Vite + TypeScript scaffold (`598b2ee`), Pages deploy workflow (`06fe5fd`), then hooks, the `balance-tuner` agent, `docs/build-checklist.json`, and this journal.
- No game code was ported. The prototype is unchanged and still the playable game.
- Compared with the vibe-coded days: every requirement now has a PRD ID, a task, and a verify command before any code exists.

## Thu 26 Nov 2026: Phase 1, the pure game logic ported to TypeScript

- **Kiro client:** Kiro Web, workflow run (one subagent per spec, then a final gate step).
- **Specs and tasks:** all 78 phase-1 items done (see docs/build-checklist.json): data-import 1.1–8.1 (21), map-generation 1.1–6.3 (18), combat-timing 1.1–8.2 (29), progression 1.1–3.2 (9), presentation 1.3.
- **Hooks and agents:** none fired in the web workflow. Each step ran its items' verify commands before marking them done; the final gate re-ran all 37 unique phase-1 verify commands plus `npm run typecheck && npm test && npm run build` (351 of 351 tests in 37 files).
- **Commits / PRs:** `ae2fb87` data import, `ca110f2` map generation, `31ae6a7` combat and timing, `3af4346` progression; PR *Port Phase 1 core logic to TypeScript with tests*.
- **Notes:** golden fixtures recorded by running the prototype's own code in a Node `vm` (demo map, and demo fights for all four classes) match the port exactly, including RNG state. Spec text that disagreed with the prototype (boss entry line) followed the prototype. Rendering is still not ported; `index.html` still redirects to the prototype.

## Fri 27 Nov 2026: Phase 2, the balance simulator's first full run

- **Kiro client:** Kiro Web, workflow run (one subagent per step).
- **Specs and tasks:** progression 11.1 (route bot), 11.2 (simulator), 11.3 (grade-policy regression) done. Progression 11.4 stays `todo`: its verify, `npm run simulate`, exits 1 because two balance targets are missed (below).
- **Hooks and agents:** none fired. The `balance-tuner` agent was not run in this step; the misses are handed to it below.
- **Commits / PRs:** `4a104f8` route bot, `8bf5a62` simulator, `6813e24` regression test, on branch `feature/phase-2-logic`.
- **Notes:** the prototype has no route code (its bots were driven by hand), so `routeAction` follows the PRD v1.2 rule recorded in progression design.md. Balance numbers in `src/engine/balance.ts` were not changed.

`npm run simulate` (200 seeds per cell and graph, race Human, Calm and Auto-timing off), exit code 1, 2 min 28 s:

| Class | σ (ms) | demo | allEmpty | singleActiveDay | veryDense | bestDayFirst | bestDayLast | lastDayZero | Overall | Target | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| knight | 140 | 200/200 | 155/200 | 197/200 | 200/200 | 200/200 | 200/200 | 200/200 | 96.6% | ≥ 90% | PASS |
| wanderer | 100 | 200/200 | 36/200 | 102/200 | 200/200 | 183/200 | 183/200 | 199/200 | 78.8% | ≥ 80% | FAIL |
| mage | 100 | 137/200 | 7/200 | 18/200 | 61/200 | 70/200 | 63/200 | 149/200 | 36.1% | 15–50% | PASS |
| mage | 60 | 194/200 | 74/200 | 109/200 | 193/200 | 171/200 | 164/200 | 198/200 | 78.8% | ≥ 60% | PASS |
| rogue | 60 | 140/200 | 15/200 | 42/200 | 79/200 | 49/200 | 88/200 | 170/200 | 41.6% | ≤ 40% | FAIL |
| rogue | 35 | 193/200 | 130/200 | 142/200 | 195/200 | 164/200 | 193/200 | 198/200 | 86.8% | ≥ 80% | PASS |

Wanderer grade policies on the demo graph (route target: 15–25 steps, 6–10 fights):

| Policy | Expected | Outcome | Steps | Fights | Result |
| --- | --- | --- | --- | --- | --- |
| All Perfect | win | win | 22 | 11 | PASS |
| All Good | win | win | 26 | 10 | PASS |
| Mixed 25/50/25 | win | win | 22 | 11 | PASS |
| All Miss | lose | lose | 6 | 3 | PASS |

**Follow-up for the `balance-tuner` agent** (changes go to `src/engine/balance.ts` and `game-rules.md` only):

- Wanderer σ 100 wins 78.8% overall; the target is at least 80%. The losses come from the all-empty fixture (36/200) and the single-active-day fixture (102/200).
- Rogue σ 60 wins 41.6% overall; the target is at most 40%.
- The demo route is outside the PRD's 15–25 steps and 6–10 fights: All Perfect and Mixed take 11 fights, All Good takes 26 steps. The simulator prints this but does not fail on it.

## Fri 27 Nov 2026: Phase 2 final gate, the rest of the pure game logic ported

- **Kiro client:** Kiro Web, workflow run (one subagent per step, then this final gate step).
- **Specs and tasks:** 25 of 26 phase-2 items done (see docs/build-checklist.json): progression 4.1–4.4 (relics), 5.1–5.2 (races), 6.1–6.2 (Commit Blessing), 7.1–7.4 (save/restore), 8.1 (run end), 9.1–9.2 (views), 11.1–11.3 (route bot, simulator, regression); combat-timing 9.1–9.3 (skill bot, retry), 10.1 (engine purity); map-generation 7.1–7.2 (map independence), 8.1 (module boundaries). Progression 11.4 stays `todo` because `npm run simulate` exits 1 on two balance misses (table below).
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (457 of 457 tests in 49 files) and all 54 unique phase-1 and phase-2 verify commands; every one passed except `npm run simulate` (progression 11.4). The `balance-tuner` agent was not run.
- **Commits / PRs:** `dcf5dc3`, `6184e8e` relics; `a8ec166` races; `57892e5` blessing; `2e0b914`, `d4c5103`, `5814744`, `fda5ee4` save/restore; `88c9d86` run end; `8b126ca`, `2a26e51` views; `65018e6`, `03a9afe`, `f0f302b` skill bot and retry; `c1a0551` engine purity; `0fba217`, `5d0ac01`, `e33298f` map independence and boundaries; `4a104f8`, `8bf5a62`, `6813e24`, `3593c8d` route bot, simulator, regression, balance run; PR *Port Phase 2 game logic to TypeScript with tests*.
- **Notes:** properties P8, P17, P18 (map independence), P19 and the v1.4 relic monotonicity property are covered by fast-check tests. Phase 1 tests were updated where Phase 2 changed behaviour (chests now end in a relic offer, wins and losses now also emit `runEnded`). Balance numbers were not changed; the misses are the same follow-ups for the `balance-tuner` agent as in the entry above.

`npm run simulate` (200 seeds per cell and graph, race Human, Calm and Auto-timing off), exit code 1, re-run in the final gate with identical results:

| Class | σ (ms) | demo | allEmpty | singleActiveDay | veryDense | bestDayFirst | bestDayLast | lastDayZero | Overall | Target | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| knight | 140 | 200/200 | 155/200 | 197/200 | 200/200 | 200/200 | 200/200 | 200/200 | 96.6% | ≥ 90% | PASS |
| wanderer | 100 | 200/200 | 36/200 | 102/200 | 200/200 | 183/200 | 183/200 | 199/200 | 78.8% | ≥ 80% | FAIL |
| mage | 100 | 137/200 | 7/200 | 18/200 | 61/200 | 70/200 | 63/200 | 149/200 | 36.1% | 15–50% | PASS |
| mage | 60 | 194/200 | 74/200 | 109/200 | 193/200 | 171/200 | 164/200 | 198/200 | 78.8% | ≥ 60% | PASS |
| rogue | 60 | 140/200 | 15/200 | 42/200 | 79/200 | 49/200 | 88/200 | 170/200 | 41.6% | ≤ 40% | FAIL |
| rogue | 35 | 193/200 | 130/200 | 142/200 | 195/200 | 164/200 | 193/200 | 198/200 | 86.8% | ≥ 80% | PASS |

## Fri 27 Nov 2026: design-only spec run for v1.6, haunted routes and the Three.js billboard renderer

- **Kiro client:** Kiro Web, workflow run (one subagent per design step, then a PR step), design-only: no game code, and `prototype/`, `src/`, `tests/`, `scripts/`, `.github/` untouched.
- **Specs and tasks:** design items `design-1.6-routes` (0.11) and `design-1.6-renderer` (0.12) done (see docs/build-checklist.json). Decision 1, forward-only branching routes (one floor = one week, no Flee, boss node, shards weaken the boss, 2-week visibility window, at least 4 fights per route, saves `cq:v2:run`): PRD v1.6, `game-rules.md` v1.6, new todo tasks map-generation 9.1–11.1, combat-timing 11.1–12.1, progression 13.1–13.8. Decision 2, Three.js billboard world with a reduced Canvas 2D fallback: `tech.md` (`three` 0.187 as the second runtime dependency), `art-style.md` "3D billboard world", `structure.md` (`src/render/world/`), presentation requirements 19–26 and new todo tasks 11.1–11.9, 12.1–12.2, 13.1–13.2, 14.1–14.3. Superseded: progression 11.4 → 13.8, presentation 3.2 → 11.4, presentation 10.3 → 14.2.
- **Hooks and agents:** none fired. The steps checked that `docs/build-checklist.json` parses, that every new presentation task has the same number and verify command in `tasks.md` and the checklist, and that `tests/engine/balance.test.ts` (which reads `game-rules.md`) still passes (14/14). The P19 property test in `tests/engine/save.prop.test.ts` timed out at 5 s in the sandbox; it reads no changed file, so it is left for CI to confirm.
- **Commits / PRs:** one branch, `feature/haunted-routes-spec` from `bc4f4a6`; one PR for the author to review, opened by the workflow's PR step. Implementation waits for approval.
- **Notes:** the 3D look comes from the sample the author liked (`preview-3d/sample-source.html`, billboard screenshots): its cameras, light rig, fog density, fireflies, and sprite sizes are now steering values. Choices made for the author to confirm are listed in the PR: the edge-column fallback, rest and wisp heals, CI Cache and Speedrun replacements, the shard numbers, the minimum-fights rule, and for the renderer a reduced flat fallback instead of full prototype parity, the Rolldown chunk split, and the quality step-down thresholds. Balance is re-measured after implementation (progression 13.8); class difficulty numbers are unchanged.

## Fri 27 Nov 2026: v1.6 forward-only week routes in the engine

- **Kiro client:** Kiro Web, workflow run (one subagent per spec group, then this balance and final gate step).
- **Specs and tasks:** 30 of 32 in-scope items done (see docs/build-checklist.json): map-generation 9.1–9.7, 10.1–10.5, 11.1; combat-timing 11.1–11.7, 12.1; progression 13.1–13.8, 10.3, 12.1. Progression 10.1 and 10.2 (UI buttons and boot restore) stay `todo`; they belong to the renderer phase.
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (514 of 514 tests in 53 files) and the 82 unique `verify` commands of the 146 done items in all phases; all passed. The full `npm run simulate` exited 0. The `balance-tuner` agent was not run.
- **Commits / PRs:** branch `feature/v16-routes-engine` from `1d02c48`, 33 commits (`92cc9d0` … this entry); PR *Implement forward-only week routes in the engine*.
- **Notes:** properties P20, P21, P22, P23, P24 added; P3 and P4 changed; P10 retired (its shard bounds moved to P23). P19 gained a 20 s timeout and legal-move picks. `src/main.ts` got a typecheck-only edit so the Phase 1 debug text view runs on the v1.6 engine (route keys and buttons, no Flee, boss shown as B, shards n/3); `index.html` still redirects to the prototype. No balance number was changed: every win-rate target passes on the v1.6 rules. The demo route misses the 6–10 fights target (10–12 fights, the boss included), which the simulator prints but does not fail on.

`npm run simulate` (200 seeds per cell and graph, race Human, Calm and Auto-timing off), exit code 0:

| Class | σ (ms) | demo | allEmpty | singleActiveDay | veryDense | bestDayFirst | bestDayLast | lastDayZero | Overall | Target | Result | Avg fights | Avg shards at boss |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| knight | 140 | 200/200 | 200/200 | 200/200 | 200/200 | 200/200 | 200/200 | 200/200 | 100.0% | ≥ 90% | PASS | 12.57 | 2.14 |
| wanderer | 100 | 197/200 | 114/200 | 142/200 | 200/200 | 191/200 | 191/200 | 198/200 | 88.1% | ≥ 80% | PASS | 12.43 | 2.14 |
| mage | 100 | 111/200 | 20/200 | 28/200 | 93/200 | 75/200 | 60/200 | 121/200 | 36.3% | 15–50% | PASS | 10.49 | 1.90 |
| mage | 60 | 186/200 | 96/200 | 111/200 | 198/200 | 169/200 | 157/200 | 186/200 | 78.8% | ≥ 60% | PASS | 12.34 | 2.13 |
| rogue | 60 | 101/200 | 17/200 | 25/200 | 105/200 | 40/200 | 39/200 | 119/200 | 31.9% | ≤ 40% | PASS | 10.27 | 1.84 |
| rogue | 35 | 190/200 | 111/200 | 151/200 | 197/200 | 148/200 | 166/200 | 196/200 | 82.8% | ≥ 80% | PASS | 12.33 | 2.12 |

Wanderer grade policies on the demo graph (route target: 6–10 fights, the boss included; steps always equal cols):

| Policy | Expected | Outcome | Fights | Shards | Steps | Result |
| --- | --- | --- | --- | --- | --- | --- |
| All Perfect | win | win | 12 | 3 | 14 | PASS |
| All Good | win | win | 11 | 3 | 14 | PASS |
| Mixed 25/50/25 | win | win | 11 | 3 | 14 | PASS |
| All Miss | lose | lose | 10 | 3 | 14 | PASS |

**Follow-up for the `balance-tuner` agent:** the demo route takes 11–12 fights in the winning policies (10 for All Miss), above the 6–10 fights target, and the simulator averages 10.3–12.6 fights per run. Fight count is mostly set by the map (`MIN_ROUTE_FIGHTS` and the route shortfall) and the bot's tier-first policy, not by the tuner's v1.6 tunables, so this may need a spec decision rather than tuning. Win rates also moved: Knight 96.6% → 100%, Wanderer 78.8% → 88.1% (now passing), Rogue σ 60 41.6% → 31.9% (now passing).

## Sat 28 Nov 2026: renderer run A, the 3D billboard map with week routes at /next/

- **Kiro client:** Kiro Web, workflow run (four sequential subagent steps: foundations and sprites, the Three.js foundation, map scene and HUD, then routes, map screen, and the final gate).
- **Specs and tasks:** presentation 1.1, 1.2, 2.1, 2.2, 2.3, 11.1, 11.2, 11.3, 11.4, 11.5, 3.3, 4.1, 12.1, 3.4, 12.2 done (see docs/build-checklist.json). Presentation 11.8 stays `todo`: its verify passes, but `showFight` only stops 3D frames until run B adds the arena scene (11.6, 11.7). The progression 14.4 demo-route target was raised to 8–13 fights first (PRD changelog row of 28 Nov).
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (647 of 647 tests in 65 files) and the 94 unique `verify` commands of the 161 done items in all phases; all passed. A headless Chrome run of the built `/contribquest/next/?demo` played a demo run with the keyboard from the start tile to the end screen.
- **Commits / PRs:** branch `feature/render-a-map` from `3d34015`, 20 commits (`5e621b5` … this entry); PR *Render the map in 3D with billboard sprites and week routes*.
- **Notes:** the new build is a second Vite page (`next/index.html`, served at `/contribquest/next/`); the root still redirects to `prototype/`, and `dist/` holds `index.html`, `next/index.html`, and `prototype/index.html`. `three` loads lazily in its own chunk (137 KB gzipped, under the 180 KB budget). The fight, relic, and end screens are plain text panels until runs B and C; live usernames wait for the start and summary screens (5.x). Kiro's 12.1 commit passed its vitest verify but not `tsc` (a literal type on `fogFrom`); a follow-up fix commit caught it before the gate. `next/index.html` loads Press Start 2P from Google Fonts like the prototype, because self-hosting would copy a third-party asset.

## Sat 28 Nov 2026: renderer run B, the battle in a 3D graveyard arena with QTE gauges, effects, and sound

- **Kiro client:** Kiro Web, workflow run (five sequential subagent steps: pacing, gauges, and timing feedback; the combat panel and layout; the arena, fx3d, and renderer host; fx and audio; then the browser check and the final gate).
- **Specs and tasks:** presentation 6.1, 6.2, 6.3, 6.4, 6.5, 11.6, 11.7, 11.8, 11.9, 7.1, 7.2, 7.3, 9.1, 9.2 done (see docs/build-checklist.json). The user had reported a pitch-black fight screen with no QTE bar; the fight now shows the arena, both billboards, the HP bars, and the gauge.
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (739 of 739 tests in 71 files) and the 103 unique `verify` commands of the 175 done items in all phases; all passed. A headless Chrome run (Playwright, the built `dist/` served at `/contribquest/next/?demo`) played the demo with the keyboard through 7 fights, the Phantom included, and won the run. It also won a fight at 390×844 and another with WebGL blocked, where the 2D stage and gauge showed. The gauge was visible with its gold window during all 17 tests of the three sessions. A pixel probe confirmed it moving in 16 of them; in the 17th, a short bar test, both samples landed on the same slow frame. An earlier run confirmed it moving in all 49 of its tests. There were 0 page errors and 0 console errors, apart from the expected "Error creating WebGL context" in the blocked-WebGL session. The root `/contribquest/` still lands on `prototype/`. Screenshots are in `/projects/sandbox/preview-next/` (`b-1-map.png` … `b-6-nowebgl-fight.png`).
- **Commits / PRs:** branch `feature/render-b-battle` from `c1ebb7e`, 16 commits (`c8ff2d1` … this entry); PR *Render the battle in a 3D graveyard arena with QTE gauges, effects, and sound*.
- **Notes:** Kiro left `audio.setMode('menu')` inside the mute toggle in 9.2, so pressing M on the map switched to the menu music; the browser step moved it to mount. The arena path runs 20 units instead of the spec's 14 so its ends stay off the 8:3 stage. Still open: the timing-offset slider and saved offset (5.2), the flat map renderer's map effects (13.x), and the trophy chime (trophies are not built). In the sandbox's software renderer the fight ran at about 7 fps with WebGL and 17 fps without it; the map without WebGL ran at 60 fps. The browser timed key presses from the frame timestamp, so input timing was not affected; frame rate on real GPUs was not measured.

## Mon 30 Nov 2026: renderer run C, the start, summary, relic, and results screens, saves, trophies, and the flat renderer

- **Kiro client:** Kiro Web, workflow run (five sequential subagent steps: the flat renderer; start, summary, and map entry; relic, results, trophies, saves, and buttons; personality and portrait; then the checks, the browser run, and the final gate).
- **Specs and tasks:** presentation 13.1, 3.1, 13.2, 5.1, 5.2, 5.3, 5.4, 8.1, 8.2, 8.3, 10.1, 10.4, 14.3, 14.2, 10.2 and progression 8.2, 8.3, 10.1, 10.2 done (see docs/build-checklist.json). Presentation 14.1 stays `todo`: on the sandbox's SwiftShader WebGL with 4× CPU slowdown the map median frame was 33.2 ms (budget 33 ms) and the fight median could not be measured; draw calls, pixel ratio, memory counts, and both fallbacks passed (`tests/e2e/perf.md`).
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (806 of 806 tests in 74 files) and the 109 unique `verify` commands of the 194 done items in all phases; all passed. Playwright (built `dist/` served at `https://cq.preview/contribquest/next/`) played start → summary (Orc Knight) → map → relic → fights → reload and Continue → boss → results → Play this graph again; `?u=Rikuuuy` and the form against the real API; an unknown name with the error line and demo link; `?renderer=flat` and a WebGL-disabled browser to victory; keyboard-only victory and game over at 1280 and 360 px. 0 page errors; 0 console errors apart from Chrome's own "Failed to load resource: 404" line for the unknown username's API response; 0 audio file requests. Screenshots are in `/projects/sandbox/preview-next/` (`c-1-start.png` … `c-8-phone-summary.png`) and `docs/look/`.
- **Commits / PRs:** branch `feature/render-c-screens` from `e69bdbe`, 21 commits (`ce2d341` … this entry); PR *Add the start, summary, relic, and results screens, saves, and the flat renderer*.
- **Notes:** the browser run found one bug: the teaser canvas stretched its host to twice its 16:7 height, pushing the username form below a 720 px viewport; fixed in CSS. The debug panels are gone. "Copy challenge link" and "Save share card" are visible on the results screen but do nothing until the social spec. The root `/contribquest/` still redirects to the prototype; the cutover is a separate run.

## Fri 4 Dec 2026: low-end PC run, the 3D build light enough for PCs without a GPU

- **Kiro client:** Kiro Web, workflow run (five sequential subagent steps: the baseline measurement on main; software-renderer detection and the `potato` tier; the render reductions; the Graphics setting and the docs; then the after measurement, the browser checks, and the final gate).
- **Specs and tasks:** presentation 14.4 and 14.1 done (see docs/build-checklist.json). 14.1 passes for the first time: every check in `tests/e2e/perf.md`, including the new SwiftShader step for requirement 25.11, passed on the sandbox's SwiftShader renderer.
- **Hooks and agents:** none fired. The final gate ran `npm run typecheck && npm test && npm run build` (841 of 841 tests in 74 files) and the 110 unique command `verify`s of the 196 done items in all phases; all passed. The three manual verifies: `docs/look.md` has no unticked row, `tests/e2e/perf.md` passed in full, and `tests/e2e/smoke.md` was not re-run in full (the browser runs covered `?demo` to victory and to game over, `?renderer=flat`, and WebGL disabled, not the live-API and reload steps).
- **Commits / PRs:** branch `feature/low-end-perf` from `85137ba`, 5 commits (`6417339` … this entry); PR *Make the 3D build light enough for PCs without a GPU*.
- **Notes:** renderer string in both viewports `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`; detected as software, so both start at `potato` (pixel ratio 0.5). Same probe before and after (`/projects/sandbox/preview-next/perf-probe.js`, playwright-core with the brief's routing, no CPU throttling, Auto-timing on). Frame time is the delta between the probe's own rAF callbacks; on the idle map at `potato` the 3D view issues no frames at all, so 16.7 ms there is the page's display rate. CPU cores = all Chrome processes per wall second (8-core sandbox).

  | Viewport | Scene | Median ms before → after | p95 ms | Max ms | CPU cores | Quality |
  |---|---|---|---|---|---|---|
  | 1280×720 | map idle | 99.9 → 16.7 | 100.1 → 16.8 | 100.1 → 16.8 | 7.5 → 1.2 | high → potato |
  | 1280×720 | map moving | 100.1 → 33.3 | 383.3 → 50.0 | 766.6 → 250.0 | 6.1 → 5.9 | high → potato |
  | 1280×720 | fight | 233.4 → 33.3 | 600.0 → 83.4 | 600.0 → 350.0 | 6.3 → 6.0 | high → potato |
  | 390×844 | map idle | 33.4 → 16.7 | 66.6 → 16.8 | 250.0 → 16.8 | 7.1 → 0.5 | medium/low → potato |
  | 390×844 | map moving | 33.3 → 16.7 | 100.1 → 16.8 | 566.6 → 483.3 | 5.6 → 4.1 | low → potato |
  | 390×844 | fight | 66.6 → 16.7 | 133.3 → 16.8 | 250.0 → 66.7 | 6.8 → 5.9 | low → potato |

  The browser step found one more cost: the fight overlay's full-screen `backdrop-filter: blur(2px)` cost about 100 ms a frame on SwiftShader at 1280×720 (steady fight median 116.7 ms with it, 16.7 ms without). A software renderer now sets a `soft-gpu` class that drops the blur. In a full SwiftShader play-through at 1280×720, Auto still switched to the flat view once, during a fight, with the planned console.info line. Zero page errors and zero console errors or warnings in every session; the QTE gauge showed and the demo was won in both viewports. Screenshots at `potato`: `/projects/sandbox/preview-next/perf-map.png`, `perf-fight.png`; the pixel art stays readable. Background processes in the sandbox stop when the tool call returns, which at first looked like page hangs; the 14.1 harness has to run in the foreground.

<!--
Template for future days. Copy the block below, newest day last.

## Ddd DD Mon 2026: <one-line summary>

- **Kiro client:** <Kiro Web / Kiro IDE / CLI>, <vibe / spec tasks / hook / agent>.
- **Specs and tasks:** <spec>-<task ids> done (see docs/build-checklist.json).
- **Hooks and agents:** <what fired, what it caught>.
- **Commits / PRs:** <shas or PR numbers and titles>.
- **Notes:** <what went well, what Kiro got wrong, balance table if the simulator ran>.
-->
