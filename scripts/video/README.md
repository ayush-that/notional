# Trailer pipeline

```
node scripts/video/record.mjs && bash scripts/video/edit.sh
```

- `record.mjs` starts Vite on port 5190 if needed, launches a private headless Chrome at 1920x1080, loads the game and runs `director.js` inside it. Frames go to `/tmp/notional-trailer/frames`, the soundtrack to `/tmp/notional-trailer/audio.wav`.
- `vtime.js` is injected before the game loads. It replaces the page clock, timers, `requestAnimationFrame` and CSS animations with a virtual clock that moves exactly one frame per capture, seeds `Math.random`, and mutes live audio.
- `director.js` is the shot list (cards, captions and camera moves). It drives the game through `window.__notional` and the `Game` object. It logs every call the game makes to its sound engine during kept frames, then replays them through a fresh `AudioEngine` in an `OfflineAudioContext`, so the soundtrack is the game's own procedural sound at the frame times.
- `music.js` is evaluated after the frames: a quiet D minor score synthesised in an `OfflineAudioContext`, cued from the shot start frames, written to `/tmp/notional-trailer/music.wav`.
- The director lifts the exposure for night shots only (`rec.exposure`, multiplied into the sky's exposure); the game's look is untouched.
- `edit.sh` mixes the game sound and the score (the recon plane is held down), normalises to -16 LUFS, and encodes `video/notional-trailer-1080p.mp4`, the 1080x1080 `video/notional-trailer-square.mp4` (reframed per shot from `focus` in info.json, e.g. on the light table), and `video/poster.jpg`.

Options: `--mission 1`, `--fps 30`, `--only cold,inflate` (render some shots only), `--every 10` (keep every 10th frame for a quick look), `--noaudio` (skip the sound, much faster), `--extra file.js` (evaluated after the director; may replace `__rec.shots` to scout framings), `--url` and `--out`.
