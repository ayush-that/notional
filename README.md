# NOTIONAL

One night to make a few hundred men look like an armoured division. A Second World War deception game for the browser, built with Three.js.

You command a deception unit in Normandy and Brittany, August 1944. Each mission gives you one night to stage a phantom force with inflatable tanks, cut tracks to every vehicle with a bulldozer, and leave the evidence a real unit leaves behind. At dawn a German reconnaissance plane photographs the field, and a photo interpreter circles every reason to doubt what he sees.

**Play it free in your browser: https://notional.shydev.workers.dev**

[![Watch the trailer](video/poster.jpg)](video/notional-trailer-1080p.mp4)

[Watch the trailer](video/notional-trailer-1080p.mp4) (57 s, 1080p) · [square cut](video/notional-trailer-square.mp4)

![The crossroads at Saint-Lô, 00:32](screenshots/03-night-first-person.jpg)

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # type check, then production build into dist/
npm run preview  # serve the production build
```

Needs Node 20 or newer and a browser with WebGPU or WebGL 2. Add `?renderer=webgl` to the address to force the WebGL fallback. Progress is saved in the browser (localStorage, key `notional.save.v1`).

## How a night goes

1. **Briefing.** A clipboard with the situation, the claim you must sell, the map, your inventory and the time the plane flies.
2. **Night.** Real time against the clock. Walk the field in first person or plan from above. Put down decoys, have squads inflate and pump them, drive or send the bulldozer to cut tracks, net what should be hidden, light fires, dig latrines, hang washing, park fuel, and run sound trucks. Rubber sags as the air cools, wind works netting loose, a farmer crosses the fields, a German patrol probes the perimeter.
3. **Dawn.** The camera rises from the field into the plane's viewfinder and the shutter fires. The photograph is a real render of the scene from that camera, developed as grainy black and white film.
4. **Analysis.** A deterministic interpreter reads the scene and the photograph, circles each tell in grease pencil, and gives a strength estimate and a confidence.
5. **Outcome.** The staff map shows what the German command did with the report.
6. **Debrief.** The score, every tell with its cost, and the tools unlocked for the next operation.

## Controls

| Input | Action |
|---|---|
| W A S D, Shift | Walk, run (or pan the map from above) |
| Mouse | Look around (click the field to capture the pointer) |
| 1 to 9 | Pick a tool from the clipboard; R or the wheel turns it |
| Click | Put the tool down where you are looking |
| E | By hand: pump a decoy, peg a net, talk to the farmer, switch a sound truck |
| B | Send the bulldozer to cut tracks to the vehicle you are looking at, or to all of them |
| F | Climb on or off the bulldozer |
| Tab | Switch between walking the field and planning from above |
| T (hold) | Let the night run on quickly |
| C | Fold the clipboard away |
| P, N | From above, with a vehicle selected: send a squad to pump it, or to net it |
| Enter (hold) | Call it a night and wait for the plane |
| H | The how-to card |

The first night teaches itself with a short lesson that can be skipped or replayed from the how-to card.

## The campaign

| # | Operation | Place | Night | The claim | New tools | Weather |
|---|---|---|---|---|---|---|
| 1 | PAPER MOON | Crossroads at Saint-Lô | 5/6 August 1944 | One tank battalion is massing at the crossroads | Sherman, campfire, latrine, laundry, fuel | Clear, full moon |
| 2 | NIGHT SHADE | Vire valley | 10/11 August 1944 | Two tank battalions and a supply column at the bridge | Half-track, truck, camouflage net | Mist, waning moon |
| 3 | TIN TOWN | Morbihan, Brittany | 14/15 August 1944 | A regimental group with a tank battalion halted in the town | Sound truck | Overcast, last-quarter moon |
| 4 | DARK WOOD | Mortain | 18/19 August 1944 | An artillery park and a tank battalion at the forest edge, with air support | Howitzer, Piper Cub | No moon, strong wind |
| 5 | RAILHEAD | Avranches | 22/23 August 1944 | A railhead is unloading two tank battalions with a supply column | None | Wet ground, no moon |
| 6 | FERDINAND | Côtes-d'Armor, Brittany | 27/28 August 1944 | An armoured division is concentrated on the road to Saint-Malo | None | Half moon setting, fresh wind |

A score of 50 or more passes an operation and unlocks the next.

## What the interpreter looks for

Vehicles standing in the open with no tracks, tracks that lead nowhere, silhouettes that sag, shadows that do not fit the sun, too little bivouac evidence for the claimed size, vehicles packed too close or in a neat line, nets over nothing, a bulldozer left in the open, and placements that could not exist. Each tell costs confidence; confidence times how well the estimate matches the claim is the score. Every weight is in `src/sim/interpreter.config.ts`.

## How it is built

- **Vite, TypeScript, Three.js 0.187.** WebGPU renderer with an automatic WebGL fallback, and a node-based post chain (bloom, filmic tone mapping, grading, grain).
- **Real sun and moon.** `src/core/astro.ts` computes sun and moon position and phase for each mission's date and coordinates. The light, the shadows and the interpreter's shadow test all come from it.
- **Seeded layouts.** Terrain, roads, hedges, buildings and hazards are generated from each mission's seed, so every run of a mission is the same field.
- **Procedural first.** Models, textures and sound are generated in code. CC0 photo-scanned textures and skies from Poly Haven are layered on top; `ASSETS.md` lists every shipped file and the models that could be generated later.
- **Optional real models.** `public/assets/manifest.json` lists glTF files (meshopt-compressed, with animation clips) that `src/core/assets.ts` loads at start-up. Anything not listed keeps its procedural version.

## Testing and automation

```
node scripts/sim-test.mjs            # every mission, headless
node scripts/sim-test.mjs 3 --verbose
```

The headless check stages a solution for each mission, runs the night to dawn and prints what the interpreter made of it.

In the browser, `window.__notional` drives the game:

| Call | Effect |
|---|---|
| `phase(name, mission?)` | Jump to `title`, `briefing`, `night`, `dawn`, `analysis`, `outcome` or `debrief` |
| `mission(i)`, `startNight()`, `endNight()`, `skipDawn()` | Load a mission, start or end the night, cut the flight short |
| `place(type, x, z, rot?)`, `places()`, `remove(id)` | Put down, list and remove objects |
| `orderTracks(id)`, `orderTracksAll()`, `orderNet(id)`, `orderPump(id)` | Give the bulldozer and the squads orders |
| `setClock(minutes)`, `fastForward(minutes)`, `setTimeScale(s)`, `pause(v)` | Control time |
| `solve('good' \| 'sloppy', mission?)` | Stage a solution, run the night and return at the debrief |
| `view('fp' \| 'top')`, `teleport(x, z, yaw, pitch)`, `lookAt(x, z)`, `top(x, z, height)` | Move the camera |
| `state()`, `summary()`, `stats()`, `inventory()`, `missions()`, `tools()` | Read the game state |
| `lesson(on, step)`, `setTool(t)`, `select(id)`, `freeze(v)` | Lesson and selection |

Address parameters: `?mission=N` starts at a mission, `?phase=night` jumps straight into it, `?renderer=webgl` forces WebGL, `?hud=0` hides the HUD.

## Screenshots

| | |
|---|---|
| ![Title](screenshots/01-title.jpg) Title | ![Briefing](screenshots/02-briefing.jpg) Briefing |
| ![Night, first person](screenshots/03-night-first-person.jpg) Night, first person | ![Night, moonlit](screenshots/03b-night-moonlit.jpg) Night, moon behind the camera |
| ![Planning view](screenshots/04-night-planning.jpg) Planning from above | ![Dawn](screenshots/05-dawn-viewfinder.jpg) Dawn, the plane's viewfinder |
| ![Analysis](screenshots/06-analysis.jpg) The light table | ![Tells](screenshots/06b-analysis-tells.jpg) Tells circled in grease pencil |
| ![Outcome](screenshots/07-outcome.jpg) The staff map | ![Debrief](screenshots/08-debrief.jpg) Debrief |

The six operations at first light, from the planning view:

| | |
|---|---|
| ![Crossroads](screenshots/mission-1-crossroads.jpg) Crossroads | ![River](screenshots/mission-2-river.jpg) River crossing |
| ![Town](screenshots/mission-3-town.jpg) Town square | ![Forest](screenshots/mission-4-forest.jpg) Forest edge |
| ![Rail yard](screenshots/mission-5-railyard.jpg) Rail yard | ![Saint-Malo](screenshots/mission-6-saint-malo.jpg) Road to Saint-Malo |

## Project layout

```
src/core/      astronomy, input, save, optional asset loader
src/render/    renderer and post chain, sky, atmosphere, lighting
src/world/     seeded layout, terrain, foliage, grass, buildings
src/sim/       missions, tools, clock, navigation, the night, the solver
src/entities/  decoys, props, soldiers
src/photo/     recon capture, interpreter, grease pencil
src/audio/     synthesised sound
src/ui/        clipboard, map, watch, light table, staff map, debrief
src/lib/       world-taste rendering kit (MIT, see src/lib/LICENSE)
scripts/       headless check, layout statistics, TSL typings
```

## Credits

- [three.js](https://threejs.org) (MIT).
- The world-taste rendering kit (MIT), copied into `src/lib` with its licence.
- Textures and skies from [Poly Haven](https://polyhaven.com) (CC0), paper from ambientCG (CC0), fonts Jost, Courier Prime and Caveat (SIL OFL 1.1). Details in `ASSETS.md`.
- Reference photographs in `refs/` were used for looking only and are not shipped; see `refs/CREDITS.md`.
