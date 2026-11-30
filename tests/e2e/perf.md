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

## Last run (30 Nov 2026, headless Chromium 151 on SwiftShader, no GPU)

| Check | Result | Status |
| --- | --- | --- |
| Map median frame ≤ 33 ms | 33.2 ms after stepping down to quality `low` | fail |
| Map draw calls ≤ 120 | 61 | pass |
| Pixel ratio ≤ 2 | 1 (quality `low`) | pass |
| Fight median frame ≤ 33 ms | not measured: the stats reset on the scene change and the fight ended before a new median was ready (`medianMs` 0) | fail |
| Fight draw calls ≤ 80 | 18 | pass |
| Point lights ≤ 4 | fixed pool of 4 (unit test) | pass |
| Memory equal after three runs | 37 geometries / 53 textures after runs 1, 2, 3 | pass |
| `?renderer=flat` to victory | 8 fights, "The Phantom is banished." | pass |
| WebGL disabled to victory | 8 fights, "The Phantom is banished." | pass |

The frame-time budget cannot be shown on this machine: WebGL runs on SwiftShader (software rendering on the CPU), and
the 4× slowdown also slows that rasterizer. The check has to be repeated on a machine with a GPU, or on a real phone,
before task 14.1 can be marked done.
