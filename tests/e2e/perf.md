# Phone performance and fallback check (presentation task 14.1)

Run after `npm run build` with the same routing and play loop as `tests/e2e/smoke.md`.

## Steps

1. Context 390 × 844, `deviceScaleFactor: 3`, `isMobile: true`, `hasTouch: true` (coarse pointer). Open `?demo`, tick
   Auto-timing, set 4× CPU slowdown (`Emulation.setCPUThrottlingRate { rate: 4 }` over CDP), focus "Enter the graph" and
   press Enter, pick the relic with `1`.
2. Wait 20 s on the map, then read `window.__cqStats`: `medianMs` ≤ 33, `calls` ≤ 120, `pixelRatio` ≤ 2.
3. Play one full fight, reading `window.__cqStats` once a second while `scene` is `fight`: median of `medianMs` ≤ 33,
   `calls` ≤ 80.
4. Point lights ≤ 4: the world renderer keeps a fixed pool of four (`src/render/world/atmosphere.ts`, checked by
   `tests/render/atmosphere.test.ts`); `__cqStats` does not expose a light count.
5. Memory: without throttling, play three runs (bot off, game over) with "Play this graph again" and read
   `geometries` and `textures` on the map after each entry. The counts after runs 1, 2, and 3 must be equal (the first
   entry is lower because the sprite texture cache fills during the first run; cached sprite textures are excepted by
   requirement 25.5).
6. `?demo&renderer=flat`: no WebGL canvas; play to victory.
7. A browser launched with `--disable-webgl --disable-3d-apis`: the flat renderer is used; play to victory.
8. Requirement 25.11: Chrome with SwiftShader (`--use-angle=swiftshader`, no GPU), 1280 × 720, DPR 1, no throttling.
   Open `?demo`, tick Auto-timing, enter the map, wait 20 s: `__cqStats.quality` is `potato`, `pixelRatio` 0.5, and the
   map median frame (rAF deltas and `medianMs`) ≤ 33 ms, or the renderer has switched to flat with the console.info
   "3D view too slow on this device, using the simple view.". Then play to victory with zero page and console errors.

Harness notes: wait on the Node side (`setTimeout`), not with `page.waitForTimeout`, under the CPU slowdown, and run the
script in the foreground; a background process in the Kiro sandbox is stopped when the tool call returns.

## Last run (4 Dec 2026, branch `feature/low-end-perf`, headless Chromium 1232 on SwiftShader, no GPU)

| Check | Result | Status |
| --- | --- | --- |
| Map median frame ≤ 33 ms (390 × 844, DPR 3, 4× slowdown) | 16.7 ms at quality `potato` (861 frames) | pass |
| Map draw calls ≤ 120 | 58 | pass |
| Pixel ratio ≤ 2 | 0.5 (quality `potato`) | pass |
| Fight median frame ≤ 33 ms | 16.7 ms (`medianMs` and rAF deltas, 190 frames) | pass |
| Fight draw calls ≤ 80 | 17 | pass |
| Point lights ≤ 4 | fixed pool of 4, only the lantern drawn at `potato` (unit test) | pass |
| Memory equal after three runs | 72 geometries / 58 textures after runs 1, 2, 3 (41 / 29 on first entry) | pass |
| `?renderer=flat` to victory | 8 fights, "The Phantom is banished." | pass |
| WebGL disabled to victory | 8 fights, "The Phantom is banished." | pass |
| SwiftShader 1280 × 720 (25.11) | quality `potato`, map median 16.7 ms (1201 frames); later in the run Auto switched to flat with the console.info line; victory in 8 fights | pass |

Zero page errors and zero console errors or warnings in every session. The run drove playwright-core directly with
the routing of `tests/e2e/smoke.md`, because the Playwright MCP tool could not be loaded in that session.
