// Sample buffers built in code: noise colours, crickets, fire, engines and the reverb's impulse response.
// Every generator is seeded so the same buffers come out each time, and every loop is built to wrap cleanly.

type Ctx = BaseAudioContext;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buffer(ctx: Ctx, seconds: number, channels = 1): AudioBuffer {
  return ctx.createBuffer(channels, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
}

/** Scales so the loudest sample sits at `peak`. */
function normalize(d: Float32Array, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m;
}

/** Crossfades the tail into the head so a looped buffer has no seam. */
function seamless(d: Float32Array, sr: number, fade = 0.05) {
  const n = Math.min(Math.floor(sr * fade), d.length >> 2);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const j = d.length - n + i;
    d[i] = d[i] * k + d[j] * (1 - k);
  }
  return d.subarray(0, d.length - n);
}

function trimmed(ctx: Ctx, d: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
  return b;
}

export function white(ctx: Ctx, seconds: number, seed: number): AudioBuffer {
  const b = buffer(ctx, seconds);
  const d = b.getChannelData(0);
  const r = rng(seed);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  return b;
}

/** Pink noise (Paul Kellet's filter), the colour of wind in leaves and of most natural hiss. */
export function pink(ctx: Ctx, seconds: number, seed: number): AudioBuffer {
  const b = buffer(ctx, seconds + 0.05);
  const d = b.getChannelData(0);
  const r = rng(seed);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
  normalize(d, 0.95);
  return trimmed(ctx, seamless(d, ctx.sampleRate));
}

/** Brown (red) noise: the low roar of wind and distant engines. */
export function brown(ctx: Ctx, seconds: number, seed: number): AudioBuffer {
  const b = buffer(ctx, seconds + 0.05);
  const d = b.getChannelData(0);
  const r = rng(seed);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
    d[i] = last;
  }
  // Remove the slow drift so the loop has no DC.
  let mean = 0;
  for (let i = 0; i < d.length; i++) mean += d[i];
  mean /= d.length;
  for (let i = 0; i < d.length; i++) d[i] -= mean;
  normalize(d, 0.95);
  return trimmed(ctx, seamless(d, ctx.sampleRate));
}

/** A field cricket (Gryllus): chirps of three or four pulses on a pure carrier near 4.5 kHz, in an uneven rhythm. */
export function fieldCricket(ctx: Ctx, voice: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const seconds = 3.1 + voice * 0.53;
  const b = buffer(ctx, seconds);
  const d = b.getChannelData(0);
  const r = rng(101 + voice * 17);
  const f = 4300 + voice * 260 + r() * 120;
  const pulse = 0.014 + r() * 0.004, gap = 0.019 + r() * 0.004;
  const rate = 2.1 + voice * 0.35 + r() * 0.3;
  for (let t = 0.08 + r() * 0.2; t < seconds - 0.3; t += (1 / rate) * (0.88 + r() * 0.24)) {
    if (r() < 0.08) continue; // a missed chirp now and then
    const pulses = 3 + (r() < 0.35 ? 1 : 0);
    const amp = 0.7 + r() * 0.3;
    for (let p = 0; p < pulses; p++) {
      const start = Math.floor((t + p * (pulse + gap)) * sr);
      const n = Math.floor(pulse * sr);
      // Each pulse rises a little in pitch, as the file-and-scraper does.
      for (let i = 0; i < n && start + i < d.length; i++) {
        const tt = i / sr;
        const e = Math.sin((i / n) * Math.PI) ** 1.5;
        const ff = f * (0.985 + 0.03 * (i / n));
        d[start + i] += Math.sin(2 * Math.PI * ff * tt) * e * amp * (p === pulses - 1 ? 0.8 : 1);
      }
    }
  }
  normalize(d, 0.9);
  return b;
}

/** Tree crickets (Oecanthus): a continuous soft trill near 2.8 kHz that swells and fades. Loops exactly. */
export function treeTrill(ctx: Ctx): AudioBuffer {
  const sr = ctx.sampleRate;
  const seconds = 4;
  const b = buffer(ctx, seconds);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    // Whole-cycle rates keep the loop seamless.
    const am = Math.max(0, Math.sin(2 * Math.PI * 46 * t)) ** 2;
    const swell = 0.55 + 0.25 * Math.sin(2 * Math.PI * 0.25 * t) + 0.2 * Math.sin(2 * Math.PI * 0.75 * t + 1);
    const a = Math.sin(2 * Math.PI * 2800 * t), c = Math.sin(2 * Math.PI * 2950 * t + 0.6) * Math.max(0, Math.sin(2 * Math.PI * 41.5 * t + 1)) ** 2;
    d[i] = (a * am + c * 0.6) * swell;
  }
  normalize(d, 0.9);
  return b;
}

/** A campfire: pops and snaps of every size over a soft fizz. */
export function crackle(ctx: Ctx, seed: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const seconds = 6;
  const b = buffer(ctx, seconds + 0.05);
  const d = b.getChannelData(0);
  const r = rng(seed);
  // Fizz of sap and embers.
  let lp = 0;
  for (let i = 0; i < d.length; i++) { lp += 0.3 * ((r() * 2 - 1) - lp); d[i] = lp * 0.05 * (0.6 + 0.4 * Math.sin(i / sr * 1.3)); }
  // Snaps: a sharp click with a short resonant ring.
  for (let k = 0; k < seconds * 14; k++) {
    const at = Math.floor(r() * (d.length - sr * 0.05));
    const big = r() < 0.12;
    const amp = big ? 0.6 + r() * 0.4 : 0.08 + r() * 0.25;
    const f = 900 + r() * 3500;
    const decay = (big ? 0.012 : 0.004) + r() * 0.006;
    const n = Math.floor(decay * 6 * sr);
    for (let i = 0; i < n && at + i < d.length; i++) {
      const t = i / sr;
      d[at + i] += (Math.sin(2 * Math.PI * f * t) * 0.6 + (r() * 2 - 1) * 0.6) * Math.exp(-t / decay) * amp;
    }
    // Big pops come with a little burst of smaller ones.
    if (big) for (let j = 0; j < 4; j++) {
      const at2 = at + Math.floor((0.01 + r() * 0.08) * sr);
      for (let i = 0; i < sr * 0.006 && at2 + i < d.length; i++) d[at2 + i] += (r() * 2 - 1) * Math.exp(-i / (sr * 0.0015)) * 0.2;
    }
  }
  normalize(d, 0.9);
  return trimmed(ctx, seamless(d, sr, 0.03));
}

/**
 * A slow diesel: firing pulses through an exhaust stack, each a little different. `rate` firings a second.
 * Played back faster or slower to follow the revs.
 */
export function diesel(ctx: Ctx, rate: number, seed: number, rough = 1): AudioBuffer {
  const sr = ctx.sampleRate;
  const firings = Math.round(rate * 2);
  const seconds = firings / rate;
  const b = buffer(ctx, seconds);
  const d = b.getChannelData(0);
  const r = rng(seed);
  const amps = Array.from({ length: firings }, () => 0.75 + r() * 0.25 * rough);
  const cols = Array.from({ length: firings }, () => 0.8 + r() * 0.4);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const k = Math.floor(t * rate) % firings;
    const ph = (t * rate) % 1;
    const w = r() * 2 - 1;
    lp += 0.08 * cols[k] * (w - lp);
    lp2 += 0.012 * (w - lp2);
    // A sharp pressure wave, a resonant pipe ring and the breath of the exhaust.
    const pulse = Math.exp(-ph * 9) * amps[k];
    const ring = Math.sin(2 * Math.PI * rate * 2.02 * t) * Math.exp(-ph * 4) * 0.35 + Math.sin(2 * Math.PI * rate * 3.97 * t) * Math.exp(-ph * 6) * 0.18;
    d[i] = pulse * (lp * 2.4 + 0.5 * Math.sin(2 * Math.PI * rate * t)) + ring * amps[k] + lp2 * 1.4 + w * 0.012 * rough;
  }
  normalize(d, 0.9);
  return b;
}

/** The sound trucks' record: a column of Shermans, engines, idler squeal and track clatter, all at once. */
export function tankColumn(ctx: Ctx): AudioBuffer {
  const sr = ctx.sampleRate;
  const seconds = 8;
  const b = buffer(ctx, seconds + 0.06);
  const d = b.getChannelData(0);
  const r = rng(777);
  const tanks = [
    { f: 48, ph: 0, clank: 9.5 }, { f: 51.5, ph: 1.3, clank: 10.8 }, { f: 45.5, ph: 2.1, clank: 8.7 },
  ];
  const lps = tanks.map(() => 0);
  let roar = 0, squealPh = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    let s = 0;
    tanks.forEach((tk, n) => {
      const wob = 1 + 0.03 * Math.sin(2 * Math.PI * 0.13 * t + tk.ph);
      const ph = (t * tk.f * wob) % 1;
      lps[n] += 0.06 * ((r() * 2 - 1) - lps[n]);
      s += Math.exp(-ph * 6) * (lps[n] * 2 + 0.4 * Math.sin(2 * Math.PI * tk.f * wob * t)) * 0.6;
      s += 0.12 * Math.sin(2 * Math.PI * tk.f * 3 * wob * t + tk.ph);
    });
    roar += 0.02 * ((r() * 2 - 1) - roar);
    s += roar * 3;
    // Running gear: a faint idler squeal that wanders.
    squealPh += (2 * Math.PI * (1250 + 180 * Math.sin(2 * Math.PI * 0.21 * t))) / sr;
    s += Math.sin(squealPh) * 0.035 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.37 * t)) ** 3;
    d[i] = s;
  }
  // Track links meeting the sprockets.
  tanks.forEach((tk) => {
    for (let t = r() * 0.1; t < seconds; t += (1 / tk.clank) * (0.8 + r() * 0.4)) {
      const at = Math.floor(t * sr), f = 700 + r() * 1400, amp = 0.15 + r() * 0.25;
      for (let i = 0; i < sr * 0.04 && at + i < d.length; i++) {
        const tt = i / sr;
        d[at + i] += (Math.sin(2 * Math.PI * f * tt) * 0.5 + (r() * 2 - 1) * 0.5) * Math.exp(-tt / 0.008) * amp;
      }
    }
  });
  normalize(d, 0.9);
  return trimmed(ctx, seamless(d, sr, 0.06));
}

/** The pull-start air compressor: a small single-cylinder petrol engine with the pump's knock. */
export function compressor(ctx: Ctx): AudioBuffer {
  const sr = ctx.sampleRate;
  const rate = 26; // firings a second
  const seconds = 52 / rate;
  const b = buffer(ctx, seconds);
  const d = b.getChannelData(0);
  const r = rng(55);
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const ph = (t * rate) % 1;
    const knock = ((t * rate * 0.5) % 1);
    const w = r() * 2 - 1;
    lp += 0.18 * (w - lp);
    d[i] = Math.exp(-ph * 12) * (lp * 1.6 + 0.5 * Math.sin(2 * Math.PI * rate * 2 * t)) + Math.exp(-knock * 30) * Math.sin(2 * Math.PI * 610 * t) * 0.25 + w * 0.05;
  }
  normalize(d, 0.9);
  return b;
}

/** A stereo impulse response for an open field at night: early bounces off the hedges, then a dark tail. */
export function fieldImpulse(ctx: Ctx, seconds = 3.2): AudioBuffer {
  const sr = ctx.sampleRate;
  const b = buffer(ctx, seconds, 2);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    const r = rng(900 + c);
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      // The tail darkens as it decays: the filter closes with time.
      const k = 0.5 * Math.exp(-t * 1.6) + 0.04;
      lp += k * ((r() * 2 - 1) - lp);
      const pre = Math.min(1, t / 0.02);
      d[i] = lp * Math.exp(-t * 2.3) * pre;
    }
    // Discrete reflections from hedgerows and the farm buildings.
    for (const [ms, g] of [[23, 0.5], [41, 0.35], [67, 0.3], [110, 0.22], [173, 0.16], [260, 0.1]]) {
      const at = Math.floor(((ms + c * 3.7) / 1000) * sr);
      for (let i = 0; i < sr * 0.006 && at + i < d.length; i++) d[at + i] += (r() * 2 - 1) * g * Math.exp(-i / (sr * 0.0015));
    }
    normalize(d, 0.5);
  }
  return b;
}
