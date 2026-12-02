Build a complete, polished browser game called NOTIONAL in Three.js. This is a showcase of what you can build, so aim for a finished game with real depth, not a tech demo. Use the world-taste skill in this repo for visual direction.

## The game
August 1944, Normandy and Brittany. You command a WWII deception unit (inspired by the real US 23rd Headquarters Special Troops, the "Ghost Army"). Each mission, you get one night to make a few hundred men look like an armoured division to German aerial reconnaissance. At dawn a recon plane photographs your area. A German photo interpreter studies that photo, and his estimate decides whether the enemy moves its reserves where you want them.

Core loop per mission:
1. Briefing: a map, your objective (e.g. "make them believe 2 tank battalions are massing at this crossroads"), your truckload of inventory, and the hours until dawn.
2. Night phase (real-time, with a clock): walk the field in first person, or switch to a top-down planning view. Place and inflate rubber decoys (Sherman tank, half-track, 2.5-ton truck, 105mm howitzer, Piper Cub). Drive a bulldozer to cut track marks into the ground leading into hedgerows and to each vehicle. Add the evidence real units leave behind: campfires, latrines, laundry lines, fuel dumps, tank shadows, camouflage netting (draped loosely, because perfect camouflage hides what you want seen). Park sound trucks that broadcast engine and construction noise toward the enemy lines.
3. Complications during the night: decoys slowly sag as the air cools and need re-inflating. Wind pulls netting loose. A French farmer wanders in. A German patrol probes the perimeter and you have to stay hidden or push it back.
4. Dawn: the recon plane flies over. Render an actual aerial photo of the scene from the plane's camera (grainy, high-contrast black and white, vignetted, with film scratches).
5. Analysis: an in-game photo interpreter, implemented as a deterministic system, examines the real scene state. Visible vehicle count, decoys with no tracks leading to them, sagging or misshapen silhouettes, tracks that end nowhere, too few support signs for the unit size, vehicles in impossible spots, shadows that do not match the sun angle. He annotates the photo with grease-pencil circles and notes, then gives a strength estimate and a confidence level.
6. Outcome: show the consequence on the strategic map, with a score and a debrief that explains each tell he caught.

Campaign: 5+ missions with escalating objectives, terrain (hedgerow bocage, river crossing, town square, forest edge, rail yard), weather and lighting, plus new tools unlocked along the way. Save progress in localStorage.

## Feel and presentation
- Atmosphere matters most: moonlit fields, fog in the hedgerows, distant artillery flashes, crickets, wind, the hiss of inflating rubber, men lifting a "40-ton tank" by hand.
- Real day/night cycle with the sun rising in the right direction for the map, so shadows are part of the puzzle.
- Diegetic UI where possible: clipboard inventory, wristwatch clock, field map.
- A cinematic dawn transition: the camera rises from the field into the recon plane's viewfinder.
- Smooth 60 fps on a recent laptop. Use instancing for grass and hedgerows, and LOD where it helps.

## Technical
- Vite + TypeScript + Three.js. Use WebGPU when available, with a WebGL fallback.
- Generate geometry procedurally where it looks good. Where a real asset would look much better (vehicle models, character models, textures, ambient audio), load it from `/public/assets/` through a manifest (`assets/manifest.json`) and include a procedural fallback so the game runs before assets exist. Write `ASSETS.md` listing every asset you want, with a precise generation prompt and the format for each, so I can generate them with other models and drop them in.
- Deterministic interpreter logic, with tunable weights in one config file, so outcomes are fair and explainable.
- Start by writing a short design doc and milestone plan in `DESIGN.md`, then build milestone by milestone. Keep the game playable at the end of every milestone. Verify each milestone in a real browser with screenshots in `screenshots/`.

First milestone: one complete mission (bocage field) playable start to finish, including briefing, night phase with inflating, bulldozer tracks and sagging, the dawn photo, the annotated analysis and the outcome screen.
