// Offline measurement of the sound: renders each sound through the full engine and master chain in an
// OfflineAudioContext and reports its levels. Not imported by the game; load it from the console in dev:
//   const { probe } = await import('/src/audio/probe.ts'); console.table(await probe());
import { AudioEngine, type AudioState } from './audio';

export interface ProbeResult {
  name: string; seconds: number;
  peakDb: number; rmsDb: number; loudestDb: number;
  nan: number; clipped: number; dc: number;
  /** Share of the energy above 6 kHz, in dB: a measure of harshness. */
  hfDb: number;
}

/** RBJ high-pass biquad, run twice (24 dB/octave). */
function highpassEnergy(d: Float32Array, sr: number, f0: number): number {
  const w = (2 * Math.PI * f0) / sr, cw = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + al, b0 = (1 + cw) / 2 / a0, b1 = -(1 + cw) / a0, b2 = b0, a1 = (-2 * cw) / a0, a2 = (1 - al) / a0;
  let x = Float32Array.from(d, (v) => (Number.isFinite(v) ? v : 0));
  for (let pass = 0; pass < 2; pass++) {
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const o = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = o; y[i] = o;
    }
    x = y;
  }
  let e = 0;
  for (const v of x) e += v * v;
  return e;
}

type Trigger = [number, (e: AudioEngine) => void];
interface Case { name: string; seconds: number; state?: (t: number) => Partial<AudioState>; triggers?: Trigger[] }

const SR = 48000;
const TICK = (128 * 19) / SR;

const base = (): AudioState => ({
  night: 1, wind: 0.4, dawn: 0, x: 0, z: 0, yaw: 0, height: 1.6,
  hiss: [], fires: [], dozer: { x: 0, z: 0, running: false, mounted: false }, trucks: [], water: 0, field: 1,
});
const silent: Partial<AudioState> = { night: 0, wind: 0, dawn: 0 };
const every = (t0: number, t1: number, dt: number, fn: (e: AudioEngine) => void): Trigger[] => {
  const out: Trigger[] = [];
  for (let t = t0; t < t1; t += dt) out.push([t, fn]);
  return out;
};

export const CASES: Case[] = [
  { name: 'night ambience (light wind)', seconds: 8 },
  { name: 'night ambience (gale)', seconds: 8, state: () => ({ wind: 1.35 }) },
  { name: 'owl', seconds: 7, state: () => silent, triggers: [[0.2, (e) => e.owl()]] },
  { name: 'distant gun', seconds: 6, state: () => silent, triggers: [[0.2, (e) => e.gun(null)]] },
  { name: 'dawn chorus', seconds: 10, state: () => ({ night: 0.4, dawn: 0.9, wind: 0.2 }), triggers: every(0.2, 9, 0.45, (e) => e.bird(0.9)) },
  { name: 'inflation at 3 m (hiss, compressor, rubber)', seconds: 6, state: () => ({ ...silent, hiss: [{ x: 2, z: 2 }, { x: -6, z: 9 }] }) },
  { name: 'hand pump', seconds: 3, state: () => silent, triggers: every(0.2, 2.5, 0.7, (e) => e.pump()) },
  { name: 'bulldozer moving at 10 m', seconds: 6, state: () => ({ ...silent, dozer: { x: 8, z: 6, running: true, mounted: false, speed: 2.2 } }) },
  { name: 'bulldozer mounted', seconds: 6, state: () => ({ ...silent, dozer: { x: 0, z: 0, running: true, mounted: true, speed: 3 } }) },
  { name: 'bulldozer idling at 10 m', seconds: 5, state: (t) => ({ ...silent, dozer: { x: 8, z: 6, running: t < 0.1, mounted: false, speed: 0 } }) },
  { name: 'sound truck at 40 m', seconds: 8, state: () => ({ ...silent, trucks: [{ x: 30, z: 26 }] }) },
  { name: 'sound truck at 150 m', seconds: 8, state: () => ({ ...silent, trucks: [{ x: -100, z: 112 }] }) },
  { name: 'campfire at 3 m', seconds: 6, state: () => ({ ...silent, fires: [{ x: 2, z: -2 }] }) },
  { name: 'river', seconds: 4, state: () => ({ ...silent, water: 1 }) },
  { name: 'recon plane flyover', seconds: 18, state: () => silent, triggers: [[0.1, (e) => e.flyover(7)]] },
  { name: 'footsteps on grass', seconds: 3, state: () => silent, triggers: every(0.1, 2.8, 0.5, (e) => e.step('grass', false)) },
  { name: 'footsteps on dirt (running)', seconds: 3, state: () => silent, triggers: every(0.1, 2.8, 0.33, (e) => e.step('dirt', true)) },
  { name: 'footsteps on cobbles', seconds: 3, state: () => silent, triggers: every(0.1, 2.8, 0.5, (e) => e.step('stone', false)) },
  { name: 'ui: click', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.click()]] },
  { name: 'ui: deny', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.deny()]] },
  { name: 'ui: paper', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.paper()]] },
  { name: 'ui: stamp', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.stamp()]] },
  { name: 'ui: typewriter line', seconds: 3, state: () => silent, triggers: [...every(0.1, 1.9, 0.11, (e) => e.key()), [2.0, (e) => e.bell()], [2.3, (e) => e.carriage()]] },
  { name: 'ui: grease pencil', seconds: 1.5, state: () => silent, triggers: [[0.1, (e) => e.pencil(0.8)]] },
  { name: 'ui: shutter (with plane)', seconds: 4, state: () => silent, triggers: [[0.1, (e) => e.shutter()]] },
  { name: 'ui: note', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.note()]] },
  { name: 'decoy set down (thud)', seconds: 1, state: () => silent, triggers: [[0.1, (e) => e.thud()]] },
  { name: 'gust', seconds: 5, state: () => ({ ...silent, wind: 0.3 }), triggers: [[0.1, (e) => e.gust(1)]] },
  { name: 'sting: success', seconds: 6.5, state: () => silent, triggers: [[0.1, (e) => e.sting('success')]] },
  { name: 'sting: partial', seconds: 6.5, state: () => silent, triggers: [[0.1, (e) => e.sting('partial')]] },
  { name: 'sting: failure', seconds: 6.5, state: () => silent, triggers: [[0.1, (e) => e.sting(0.1)]] },
  {
    name: 'busy night (everything at once)', seconds: 10,
    state: () => ({ wind: 0.8, hiss: [{ x: 3, z: 1 }], fires: [{ x: -3, z: 4 }], trucks: [{ x: 25, z: -20 }], dozer: { x: 6, z: -4, running: true, mounted: false, speed: 2 } }),
    triggers: [[0.5, (e) => e.gun(null)], [1, (e) => e.owl()], ...every(0.3, 9.5, 0.5, (e) => e.step('grass', false)), [3, (e) => e.thud()], [4, (e) => e.paper()], [5, (e) => e.stamp()]],
  },
];

function stats(name: string, buf: AudioBuffer): ProbeResult {
  let peak = 0, sum = 0, nan = 0, clipped = 0, dc = 0, loudest = 0;
  const win = Math.floor(0.4 * buf.sampleRate);
  const n = buf.length * buf.numberOfChannels;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let w = 0;
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      if (!Number.isFinite(v)) { nan++; continue; }
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      sum += v * v; dc += v; w += v * v;
      if (i >= win) { const o = d[i - win]; if (Number.isFinite(o)) w -= o * o; }
      if (i >= win && w / win > loudest) loudest = w / win;
    }
  }
  const db = (x: number) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity);
  let hf = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) hf += highpassEnergy(buf.getChannelData(c), buf.sampleRate, 6000);
  const hfDb = sum > 0 ? Math.round(10 * Math.log10(Math.max(hf, 1e-20) / sum) * 10) / 10 : -Infinity;
  return { hfDb, name, seconds: buf.duration, peakDb: db(peak), rmsDb: db(Math.sqrt(sum / n)), loudestDb: db(Math.sqrt(loudest)), nan, clipped, dc: Math.round((dc / n) * 1e5) / 1e5 };
}

export async function render(c: Case): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * c.seconds), SR);
  const e = new AudioEngine();
  e.autoEvents = false;
  e.start(ctx);
  const state = (t: number) => ({ ...base(), ...(c.state?.(t) ?? {}) });
  e.update(TICK, state(0));
  const pending = [...(c.triggers ?? [])].sort((a, b) => a[0] - b[0]);
  for (let k = 1; k * TICK < c.seconds - TICK; k++) {
    const t = k * TICK;
    void ctx.suspend(t).then(() => {
      e.update(TICK, state(t));
      while (pending.length && pending[0][0] <= t) pending.shift()![1](e);
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

export async function probe(names?: string[]): Promise<ProbeResult[]> {
  const out: ProbeResult[] = [];
  for (const c of CASES) if (!names || names.includes(c.name)) out.push(stats(c.name, await render(c)));
  return out;
}
