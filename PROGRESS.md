# Progress

What state the game is in, what was checked, and what is still weak. Written 2 December 2026 against the production build on `main`.

## What was checked

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Passes |
| `npm run build` | Passes. One bundle of about 1.3 MB (390 kB gzipped) plus the assets in `public/assets/` |
| `node scripts/sim-test.mjs` | All six missions stage, run the night to dawn and are interpreted without error. Staged scores: 90, 76, 84, 79, 83, 55 |
| All six missions in the browser, WebGPU | Each runs from the briefing to the debrief on the production build with no console errors or warnings. Staged scores: 91, 80, 89, 82, 82, 63 |
| WebGL fallback (`?renderer=webgl`) | Boots, runs mission 1 to the debrief, no console errors or warnings |
| Real keyboard and mouse input, mission 1 | Title, briefing, place a tank in the planning view, pump and tracks orders, walk, place on foot, hold Enter, skip the flight, light table, staff map, debrief. All with real input events |
| Bulldozer by hand | Mount with F, drive with W, dismount with F |
| Save | Progress survives a reload (localStorage) |

Browser checks were run in Chrome 158 on an Apple M4 Pro, at 1920 by 1080.

## What is weak

- **Frame rate.** The 60 fps target is not met on the heavier missions. At 1920 by 1080 with a full staged solution:

  | Mission | First person | Planning view |
  |---|---|---|
  | Crossroads | 47 fps | 53 fps |
  | River | 31 fps | 28 fps |
  | Town | 55 fps | 50 fps |
  | Forest edge | 59 fps | 31 fps |
  | Rail yard | 33 fps | 30 fps |
  | Road to Saint-Malo | 47 fps | 34 fps |

  The cause is geometry, not fill rate: a staged night holds about 2.7 million triangles in decoys and props (roughly 31,000 per placed object), and the shadow passes draw the scene about 2.6 times over. Decoy level of detail and the shadow setup are where to look.

- **Night is dark.** In first person the decoys read as silhouettes more than as objects. The planning view lifts the exposure and reads better.

- **The last mission is not clean.** A staged solution on the road to Saint-Malo still draws one "impossible placement" tell and scores 55 to 63. That passes (50 is the mark) but it is not the clean sweep the other five give.

- **Sound was checked by measurement, not by ear.** All audio is synthesised; nobody has listened through a full night.

- **Balance was tuned with the solver.** The automated solution passes every mission; a person playing freely may find the pacing or the penalties too harsh or too soft.

- **Screenshots only.** There is no recording of the game in motion.

## What has not been checked

- Browsers other than Chrome on macOS.
- Hardware weaker than an M4 Pro.
- A full night played by hand from start to finish without the automation hook.

## Fixed along the way

- Holding Enter did not end the night (the key was read as a single press).
- The how-to card could stay open over the night and swallow clicks in the middle of the field.
- The first model pass logged a TSL error for every decoy material and warnings for missing UV sets.

## Known oddities

- The mouse pointer appears in some browser screenshots. It was painted out of four images in `screenshots/`.
- The decoy deformation on the downloaded models was not applied until the TSL fix above; check the sag and inflate on those models by eye.
