# QA log

Playthrough of the dev build in the shared signed-in Chrome. Screenshots are in `screenshots/qa-m{N}-{phase}.jpg`.

## Bugs

| # | Bug | Repro | Status |
|---|---|---|---|
| 1 | Holding Enter never ends the night. The hold timer used `input.hit('Enter')`, which is true for one frame, so it reset every frame. The lesson and the help both tell the player to hold Enter. | Night, hold Enter for 2 s: nothing happens. | Fixed in `src/game.ts` (`input.down('Enter')`). Rechecked: night ends after 1.1 s. |
| 2 | No settings screen. The save has `volume` and `sensitivity`, but nothing in the UI changes them, and `sensitivity` is never applied to the player. | Title has only Begin, Operations, How to play. | Open (needs a small new screen; owner: gameplay/UI). |
| 3 | At 1600x900 the old how-to-play card was taller than the screen and its "Take the field" button was hidden until the paper was scrolled. The first-night lesson card also covered the card's title. | First night with `seenHelp` false at 1600x900. | Superseded by the new picture how-to-play on main (not rechecked). |
| 4 | The first-night lesson card overlaps the top-left message log ("The plane flies at 07:..." is cut). | Night 1, lesson on. | Open, cosmetic. Main has since enlarged the lesson card, so it may be worse. |

## What was checked

| Area | Result |
|---|---|
| Title, How to play, Operations list (1 open, 5 sealed) | Works |
| Briefing (readable, map, inventory, weather) | Works |
| Night 1 lesson, steps 1 to 7 (walk, place, inflate, B tracks, camp evidence, fill frame, wait) | Works, each step advances on its action |
| Skip the lesson button | Works, sets `lessonDone` |
| Placing Shermans, campfire, latrine, laundry, fuel with the mouse in the top view; R/1-5/Esc; refusals (too close, too steep) | Works |
| Inflation, sagging overnight, hand pumping with E (0.87 to 0.98) | Works |
| Bulldozer: B on a tank, Cut tracks to all, climbing on with F and driving | Works |
| T fast-forward | Works |
| End night by holding Enter | Broken, fixed (bug 1) |
| Dawn flight cinematic | Works |
| Analysis, Skip, To the staff map | Works |
| Debrief good night (M1): 91, Master of deception, unlocks M2, saved to localStorage | Works |
| Debrief bad night (M2, nothing placed): 7, "nothing of military value", next operation stays sealed | Works, outcome makes sense |
| Next operation, Repeat, Return to camp buttons present | Works |
| Console errors or warnings from the game | None seen |
| `npx tsc --noEmit`, `npm run build`, `vite preview` serves index, JS, CSS and the asset manifest | Pass |

## Not covered (environment)

The shared Chrome window was occupied by the user's fullscreen movie and by other agents' tabs. Agent tabs were therefore hidden, so `requestAnimationFrame` did not run, emulation overrides kept being reset, and one tab was closed under me. After the first part of mission 1 (title to lesson step 7, driven with real CDP mouse and key events), input was sent as DOM events and frames were stepped by hand through `game.step`.

- Missions 3 to 6 were not played. Mission 2 was only played as a bad night.
- Mouse look (pointer lock) could not be tested; it needs a focused window.
- The recon print looked like the oblique dawn view rather than the vertical photo. That is most likely a stale canvas from rendering in a hidden tab, not a game bug, but it needs a recheck in a visible tab.
- The outcome map animates with `requestAnimationFrame`, so its caption never appeared in the hidden tab; debrief was reached through the hook.
- Frame rate: 38 to 60 fps in the visible tab at the start, at 1600x900 on WebGPU (Apple Metal). Boot took about 28 s.
- Reload mid-campaign: the save survived two page reloads (`seenHelp` was kept), but both reloads happened before a mission was finished, so a reload with a mission record, and Continue after it, were not tested.
