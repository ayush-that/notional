Build NOTIONAL, a complete, polished browser game in Three.js, entirely on your own. Do not stop to ask me anything. Make every decision yourself and keep improving the game until it is genuinely great. This is a showcase of what you can build: judge it against the best Three.js work on the web, not against "it runs". Use the world-taste skill in this repo for visual direction.

THE GAME
August 1944, Normandy and Brittany. You command a WWII deception unit (inspired by the real US 23rd Headquarters Special Troops, the "Ghost Army"). Each mission you get one night to make a few hundred men look like an armoured division to German aerial reconnaissance.
- Briefing: map, objective (e.g. "make them believe 2 tank battalions are massing at this crossroads"), inventory, hours until dawn.
- Night (real-time, with a clock): walk the field in first person or plan from a top-down view. Inflate and place rubber decoys (Sherman, half-track, truck, howitzer, Piper Cub). Drive a bulldozer to cut track marks to every vehicle. Add the evidence a real unit leaves: campfires, latrines, laundry, fuel dumps, loosely draped camo netting (perfect camouflage hides what you want seen), and sound trucks broadcasting engine noise.
- Complications: decoys sag as the night cools, wind pulls netting loose, a farmer wanders in, a German patrol probes the perimeter.
- Dawn: a recon plane flies over and the game renders a real aerial photo of the scene from its camera (grainy black and white, vignette, film scratches). A cinematic transition takes the camera from the field up into the plane's viewfinder.
- Analysis: a deterministic photo-interpreter system inspects the real scene state (visible vehicles, decoys with no tracks, sagging silhouettes, tracks to nowhere, too little support evidence for the claimed unit size, impossible placements, wrong shadows for the sun angle). It circles the tells in grease pencil on the photo and gives a strength estimate and confidence. Keep its weights in one config file.
- Outcome on the strategic map, then a score and a debrief explaining every tell.
- Campaign of 5+ missions (bocage, river crossing, town square, forest edge, rail yard) with escalating objectives, weather, lighting and unlockable tools. Progress saved in localStorage.
- Atmosphere is the priority: moonlight, hedgerow fog, distant artillery flashes, crickets, wind, inflating rubber hiss, soldiers lifting a "40-ton tank" by hand. Real sun direction so shadows matter. Diegetic UI (clipboard, wristwatch, field map). 60 fps on a recent laptop.

TECH
Vite + TypeScript + Three.js, WebGPU with WebGL fallback. Procedural geometry, textures and audio where they look good. Where a real asset would look much better, load it from public/assets/ via assets/manifest.json with a procedural fallback, and list it in ASSETS.md with an exact generation prompt and format so I can generate it later with other models. Expose a debug hook (window.__notional) that can jump to any phase, place objects, and fast-forward time, so you can test the whole game automatically.

HOW TO WORK
Run this loop until the game is finished and you cannot find anything worth improving:
1. Pick the most valuable thing to improve: a missing feature, a bug, or whatever looks or feels worst right now.
2. Build it.
3. Run `npm run build` and fix every error. Start the dev server in the background.
4. Open the game with the agent-browser tools. Play it through the debug hook and real input, take screenshots of every phase, and save them to screenshots/. LOOK at the screenshots yourself and critique them hard: composition, lighting, readability, does it feel like 1944 at night, would this impress someone on Twitter? Check the browser console for errors.
5. Write what you found and what is next in PROGRESS.md (a short running log), then go back to step 1.

Order of priorities: first a complete playable mission start to finish, then visual and audio quality, then the full campaign, then polish (menus, settings, onboarding, performance). Never leave the game broken at the end of an iteration. Commit to git after each working iteration with a one-line message.

You are done only when: all 5+ missions are playable start to finish, there are no console errors, the build passes, every phase has a screenshot you would be proud to post, and PROGRESS.md ends with an honest summary of what is finished and what is weak.
