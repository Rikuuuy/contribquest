# Look check (presentation task 14.2)

Screenshots of the new build at `/contribquest/next/`, taken on 30 Nov 2026 with Playwright (headless Chromium 151,
SwiftShader WebGL 2) from `npm run build` output, next to the 3D sample screenshots from
`/projects/sandbox/preview-3d/` (`3d-map-billboard.png`, `3d-battle-billboard.png`) and the prototype screenshots in
`docs/screenshots/`. All images are in `docs/look/`.

The harness served `dist/` itself and answered the Google Fonts request with an empty stylesheet, so the shots show the
fallback fonts instead of "Press Start 2P". The prototype screenshots show the pixel font; the difference is only the
font, not layout or colour.

A row is ticked when the new screenshot shows the listed element and matches the reference in layout, palette, and
style. Sprite sizes are smaller than in the sample by design (runs A and B, `art-style.md` "Slim proportions").

## 3D world against the sample

| Done | Screen | New build | Reference | Notes |
| --- | --- | --- | --- | --- |
| [x] | Map, 1280 × 720 | `look/3d-1280-map.png` | `look/3d-map-billboard.png` | Tile slabs by level, moonlight, lantern glows, fireflies, billboard sprites facing the camera. |
| [x] | Map, 390 × 844 | `look/3d-390-map.png` | `look/3d-map-billboard.png` | Same scene in the portrait frame; HUD wraps above it. |
| [x] | Boss fight, 1280 × 720 | `look/3d-1280-boss.png` | `look/3d-battle-billboard.png` | Graveyard arena: purple trees, fence, gravestones, stone path, moon glow; Phantom billboard and hero; timing gauge visible over the stage. |
| [x] | Boss fight, 390 × 844 | `look/3d-390-boss.png` | `look/3d-battle-billboard.png` | Arena in the narrow stage slot; gauge below the stage. |

## Map details

| Done | Element | Shot | Notes |
| --- | --- | --- | --- |
| [x] | Legal-tile highlight | `look/3d-1280-map.png`, `look/flat-1280-map.png` | Pale frames with W, D, S key letters on the three next tiles; "!" alerts on monster tiles in the flat view. |
| [x] | Fog columns | `look/3d-1280-map.png`, `look/flat-1280-map.png` | 3D: the fog bank over the columns past the visibility window. Flat: unseen tiles drawn as covered shades. |
| [x] | Boss node | `look/3d-1280-map-late.png`, `look/flat-1280-map.png` | Altar after the last week with the Phantom, "Boss" label, and shard pips. |
| [x] | Best-day marker | `look/3d-1280-map-after-4.png`, `look/flat-1280-map.png` | Purple flame on the 3 Nov tile (the best day), shown even in fog. |
| [x] | Hidden passed columns | `look/3d-1280-map-after-5.png` | Columns behind the hero are hidden; visited tiles keep frames and crossed bones. |

## Flat renderer and reduced motion

| Done | Screen | Shot | Notes |
| --- | --- | --- | --- |
| [x] | Flat map (`?renderer=flat`) | `look/flat-1280-map.png` | Canvas 2D grid with month and weekday labels, highlights, boss node. No WebGL canvas on the page. |
| [x] | Flat boss fight | `look/flat-1280-boss.png` | Gradient sky, moon, ground band in the fight day's green, path, sprites at the stage scales, gauge visible. |
| [x] | Reduced motion (`prefers-reduced-motion: reduce`) | `look/reduced-1280-map.png` | Map shown without the rise; same final layout as the animated entry. |

## HTML screens against `docs/screenshots/`

| Done | Screen | New build | Prototype | Notes |
| --- | --- | --- | --- | --- |
| [x] | Start | `look/html-start.png` | `screenshots/01-start.png` | Title, tagline, teaser, form with "Raise my graph" and "Play the demo", raid field, the how-to cards. The teaser is the 3D graph instead of the prototype's flat grid (v1.6). |
| [x] | Summary | `look/html-summary.png`, `look/html-phone-summary.png` | `screenshots/02-hero-summary.png`, `screenshots/35-race-class-pick.png` | Portrait with speech bubble and aura, stat cards, trait, today's tile, race and class cards with stars. |
| [x] | Relic offer | `look/html-relic.png` | `screenshots/24-relic-pick.png` | Gold-bordered overlay, three cards with icon, "n. Name", text, and the key hint. |
| [x] | Results | `look/html-results.png`, `look/html-gameover-360.png` | `screenshots/06-results.png`, `screenshots/28-trophies.png` | Win or lose title, the two tables, today line, trophy heading and grid with new trophies marked. |

## Text contrast (4.5:1)

Ratios use the WCAG relative-luminance formula on the colours in `src/style.css`.

| Done | Text | Background | Ratio |
| --- | --- | --- | --- |
| [x] | text `#e6edf3` | bg `#0b0e14` | 16.35:1 |
| [x] | text `#e6edf3` | panel `#121722` | 15.17:1 |
| [x] | muted `#8b98ab` | bg `#0b0e14` | 6.60:1 |
| [x] | muted `#8b98ab` | panel `#121722` | 6.13:1 |
| [x] | purple `#b48cff` | bg `#0b0e14` | 7.48:1 |
| [x] | purple `#b48cff` | panel `#121722` | 6.95:1 |
| [x] | orange `#ff9a3c` | panel `#121722` | 8.49:1 |
| [x] | green `#39d353` | panel `#121722` | 9.06:1 |
| [x] | red `#ff6b6b` | panel `#121722` | 6.46:1 |
| [x] | gold `#ffd257` | panel `#121722` | 12.47:1 |
| [x] | button text `#04120a` | green `#26a641` | 6.03:1 |
| [x] | Continue button `#1d0c00` | orange `#ff9a3c` | 9.00:1 |
| [x] | tab `#c8d0e0` | tab `#1a2033` | 10.44:1 |
| [x] | input text `#e6edf3` | input `#0d1117` | 16.02:1 |
| [x] | chip `#ffb38a` | panel `#121722` | 10.30:1 |
| [x] | chip `#ff7a9a` | panel `#121722` | 7.26:1 |
| [x] | blue `#9fd8ff` | panel `#121722` | 11.73:1 |
| [x] | light green `#8dffa0` | panel `#121722` | 14.47:1 |
