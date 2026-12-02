# Trailer pipeline

```
node scripts/video/record.mjs && bash scripts/video/edit.sh
```

- `record.mjs` starts Vite on port 5190 if needed, launches a private headless Chrome at 1920x1080, loads the game and runs `director.js` inside it. Frames go to `/tmp/notional-trailer/frames`, the soundtrack to `/tmp/notional-trailer/audio.wav`.
- `vtime.js` is injected before the game loads. It replaces the page clock, timers, `requestAnimationFrame` and CSS animations with a virtual clock that moves exactly one frame per capture, seeds `Math.random`, and mutes live audio.
- `director.js` is the shot list (cards, captions and camera moves). It drives the game through `window.__notional` and the `Game` object. It logs every call the game makes to its sound engine during kept frames, then replays them through a fresh `AudioEngine` in an `OfflineAudioContext`, so the soundtrack is the game's own procedural sound at the frame times.
- `edit.sh` encodes `video/notional-trailer-1080p.mp4`, the 1080x1080 centre crop `video/notional-trailer-square.mp4`, and `video/poster.jpg`.

Options: `--mission 1`, `--fps 30`, `--only cold,inflate` (render some shots only), `--every 10` (keep every 10th frame for a quick look).
