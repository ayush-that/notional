# NOTIONAL audio report

Every sound below was rendered offline through the full engine and master chain (glue compressor, -3 dBFS limiter, volume 0.7) in Chrome's `OfflineAudioContext` at 48 kHz stereo.

Re-run it from the dev server console:

```js
const { probe } = await import('/src/audio/probe.ts'); console.table(await probe());
```

Columns: true peak and whole-clip RMS in dBFS; "loudest" is the loudest 400 ms RMS window; "HF" is the share of energy above 6 kHz (a 24 dB/oct high-pass), where lower means less harsh. Every case had **0 NaN samples, 0 clipped samples (|x| >= 0.999)** and |DC| below 0.0006.

| Sound | Peak | RMS | Loudest | HF |
|---|---:|---:|---:|---:|
| night ambience (light wind) | -17.8 | -30.9 | -29.0 | -21.7 |
| night ambience (gale) | -9.9 | -23.9 | -21.9 | -18.3 |
| owl (tawny, 70-190 m) | -20.2 | -35.1 | -28.5 | -36.2 |
| distant gun (2 km, with roll) | -16.9 | -37.9 | -30.4 | -33.4 |
| dawn chorus (bird every 0.45 s) | -19.6 | -34.5 | -32.7 | -26.2 |
| inflation at 3 m (hiss, compressor, rubber) | -20.9 | -35.9 | -33.9 | -25.5 |
| hand pump | -26.3 | -40.0 | -38.2 | -28.5 |
| bulldozer moving at 10 m | -12.7 | -31.1 | -28.4 | -37.7 |
| bulldozer mounted | -10.5 | -26.8 | -25.3 | -39.1 |
| bulldozer idling at 10 m | -17.3 | -36.0 | -33.4 | -35.2 |
| sound truck at 40 m | -14.9 | -27.9 | -25.1 | -33.0 |
| sound truck at 150 m | -23.0 | -36.6 | -34.9 | -32.0 |
| campfire at 3 m | -21.3 | -36.3 | -34.9 | -30.1 |
| river | -24.5 | -38.0 | -36.6 | -24.8 |
| recon plane flyover (doppler) | -11.1 | -26.5 | -23.6 | -45.9 |
| footsteps on grass | -21.9 | -39.3 | -37.0 | -28.1 |
| footsteps on dirt (running) | -18.5 | -38.0 | -36.0 | -31.9 |
| footsteps on cobbles | -23.7 | -40.1 | -38.5 | -30.3 |
| ui: click | -25.2 | -42.4 | -40.2 | -29.3 |
| ui: deny | -17.4 | -37.7 | -34.7 | -35.4 |
| ui: paper | -28.4 | -42.0 | -40.2 | -20.4 |
| ui: stamp | -12.6 | -32.1 | -28.4 | -40.2 |
| ui: typewriter line (keys, bell, carriage) | -17.7 | -36.2 | -30.9 | -20.5 |
| ui: grease pencil | -27.5 | -40.8 | -39.3 | -24.7 |
| ui: shutter (brings the plane over) | -11.2 | -25.0 | -22.8 | -43.0 |
| ui: note | -24.8 | -39.6 | -37.7 | -32.9 |
| decoy set down (thud) | -12.9 | -31.9 | -28.2 | -40.1 |
| gust | -16.7 | -30.7 | -28.5 | -22.7 |
| sting: success | -14.7 | -28.7 | -24.5 | -42.1 |
| sting: partial | -17.6 | -30.7 | -25.7 | -40.6 |
| sting: failure | -17.3 | -31.0 | -26.7 | -40.3 |
| busy night (everything at once) | -8.3 | -23.1 | -20.9 | -19.4 |

## Live check in the running game

Real `AudioContext` started by the game's own `start()`, phase `night`, mission 0: context `running`, output -35.2 dBFS RMS / -23.3 peak on the night bed; with `flyover(2)` and `sting('success')` playing over it, -21 to -24 RMS and -10 to -13 peak. No console errors or warnings from audio.

## Tuning history

- First pass: plane (-18 loudest), sound truck at 40 m (-19), gale (-19) and distant gun (-22) were too loud for a calm mix. Each was cut by 3-6 dB.
- The inflator hiss had -9 dB of its energy above 6 kHz (harsh). It now uses filtered pink noise peaked at 2.8 kHz and low-passed at 5.2 kHz: -25.5 dB.
