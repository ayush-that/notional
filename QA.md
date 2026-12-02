# QA log

Full playthrough with input sent to the page. Each row: bug, how to reproduce, fix commit.

| # | Bug | Repro | Fix |
|---|---|---|---|
| 1 | Holding Enter never ends the night. The hold timer used `input.hit` (true for one frame) so it reset every frame. The lesson and the help both tell the player to hold Enter. | Night, hold Enter for 2 s: nothing happens. | `input.down('Enter')` in `src/game.ts` |
