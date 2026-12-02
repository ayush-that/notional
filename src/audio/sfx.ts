// One-shot sounds: footsteps, the desk and its paper, the birds and owls, the guns, the outcome sting.
// Each function schedules its notes at time `t` into `dest` and returns when the sound has finished.

export interface Kit { ctx: BaseAudioContext; white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer }

const R = Math.random;
const rand = (a: number, b: number) => a + R() * (b - a);
const pick = <T>(xs: T[]) => xs[Math.floor(R() * xs.length)];
export const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

interface NoiseOpts {
  buf?: 'white' | 'pink' | 'brown';
  dur: number; gain: number; attack?: number;
  /** Linear fade to silence at the end instead of an exponential-like decay. */
  hold?: boolean;
  type?: BiquadFilterType; freq?: number; freqTo?: number; q?: number;
  hp?: number; pan?: number;
}

export function noise(k: Kit, dest: AudioNode, t: number, o: NoiseOpts): number {
  const { ctx } = k;
  const src = ctx.createBufferSource();
  src.buffer = k[o.buf ?? 'white'];
  src.loop = true;
  let node: AudioNode = src;
  if (o.type) {
    const f = ctx.createBiquadFilter();
    f.type = o.type; f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.freq ?? 1000, t);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t + o.dur);
    node = node.connect(f);
  }
  if (o.hp) {
    const h = ctx.createBiquadFilter();
    h.type = 'highpass'; h.frequency.value = o.hp; h.Q.value = 0.5;
    node = node.connect(h);
  }
  const g = ctx.createGain();
  envelope(g.gain, t, o.gain, o.attack ?? 0.003, o.dur, o.hold);
  node = node.connect(g);
  if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; node = node.connect(p); }
  node.connect(dest);
  src.start(t, R() * (src.buffer!.duration - 0.1));
  src.stop(t + o.dur + 0.05);
  return t + o.dur;
}

interface ToneOpts {
  type?: OscillatorType;
  /** A fixed pitch, or a contour of [time from start, Hz] points joined by exponential glides. */
  f: number | [number, number][];
  dur: number; gain: number; attack?: number; hold?: boolean;
  /** Vibrato: rate in Hz, depth in cents. */
  vib?: [number, number];
  pan?: number;
}

export function tone(k: Kit, dest: AudioNode, t: number, o: ToneOpts): number {
  const { ctx } = k;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  if (typeof o.f === 'number') osc.frequency.setValueAtTime(o.f, t);
  else {
    osc.frequency.setValueAtTime(o.f[0][1], t + o.f[0][0]);
    for (let i = 1; i < o.f.length; i++) osc.frequency.exponentialRampToValueAtTime(o.f[i][1], t + o.f[i][0]);
  }
  if (o.vib) {
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = o.vib[0]; depth.gain.value = o.vib[1];
    lfo.connect(depth).connect(osc.detune);
    lfo.start(t); lfo.stop(t + o.dur + 0.05);
  }
  const g = ctx.createGain();
  envelope(g.gain, t, o.gain, o.attack ?? 0.005, o.dur, o.hold);
  let node: AudioNode = osc.connect(g);
  if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; node = node.connect(p); }
  node.connect(dest);
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
  return t + o.dur;
}

function envelope(p: AudioParam, t: number, peak: number, attack: number, dur: number, hold?: boolean) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  if (hold) { p.setValueAtTime(peak, Math.max(t + attack, t + dur - Math.min(0.03, dur * 0.3))); p.linearRampToValueAtTime(0, t + dur); }
  else p.setTargetAtTime(0, t + attack, Math.max(0.001, (dur - attack) / 5));
}

// ============================================================================================ the player
export function step(k: Kit, d: AudioNode, t: number, surface: 'grass' | 'dirt' | 'stone', running: boolean, side: number) {
  const g = running ? 1.35 : 1;
  const pan = side * 0.12;
  if (surface === 'grass') {
    // The heel settles, then wet grass brushes the boot.
    noise(k, d, t, { buf: 'brown', dur: 0.09, gain: 0.16 * g, type: 'lowpass', freq: 240, attack: 0.01, pan });
    noise(k, d, t + 0.015, { buf: 'pink', dur: rand(0.16, 0.24), gain: 0.05 * g, type: 'bandpass', freq: rand(2600, 3800), freqTo: rand(1700, 2300), q: 0.6, attack: 0.04, pan });
    if (R() < 0.12) noise(k, d, t + rand(0.02, 0.08), { dur: 0.012, gain: 0.04, type: 'bandpass', freq: rand(1800, 3200), q: 3, pan }); // a dry stalk
  } else if (surface === 'dirt') {
    noise(k, d, t, { buf: 'brown', dur: 0.08, gain: 0.18 * g, type: 'lowpass', freq: 300, attack: 0.006, pan });
    // Grit: a handful of tiny clicks spread over the footfall.
    for (let i = 0; i < 7; i++) noise(k, d, t + rand(0, 0.07), { dur: rand(0.004, 0.01), gain: rand(0.015, 0.04) * g, type: 'bandpass', freq: rand(1400, 3400), q: 2.5, pan });
  } else {
    noise(k, d, t, { dur: 0.03, gain: 0.07 * g, type: 'bandpass', freq: rand(1900, 2500), q: 3.5, pan });
    noise(k, d, t, { buf: 'brown', dur: 0.06, gain: 0.12 * g, type: 'lowpass', freq: 380, pan });
    noise(k, d, t + 0.05, { buf: 'pink', dur: 0.09, gain: 0.025 * g, type: 'bandpass', freq: 3000, q: 1, attack: 0.02, pan });
  }
}

// ============================================================================================ the desk
export function click(k: Kit, d: AudioNode, t: number) {
  noise(k, d, t, { dur: 0.012, gain: 0.07, type: 'bandpass', freq: 2600, q: 2 });
  tone(k, d, t, { f: [[0, 820], [0.02, 600]], dur: 0.025, gain: 0.04 });
}

export function deny(k: Kit, d: AudioNode, t: number) {
  // Two soft knocks on the table: not here.
  for (const dt of [0, 0.11]) {
    tone(k, d, t + dt, { f: [[0, 190], [0.08, 130]], dur: 0.09, gain: 0.09 });
    noise(k, d, t + dt, { buf: 'brown', dur: 0.06, gain: 0.08, type: 'lowpass', freq: 500 });
  }
}

export function paper(k: Kit, d: AudioNode, t: number) {
  // A sheet lifted and laid down: a slide, and a few crinkles.
  noise(k, d, t, { buf: 'pink', dur: 0.32, gain: 0.08, type: 'bandpass', freq: 1400, freqTo: 2600, q: 0.7, attack: 0.08 });
  for (let i = 0; i < 6; i++) noise(k, d, t + rand(0.02, 0.26), { dur: rand(0.015, 0.05), gain: rand(0.02, 0.05), type: 'bandpass', freq: rand(2500, 6500), q: 1.4, attack: 0.004 });
  noise(k, d, t + 0.28, { buf: 'pink', dur: 0.08, gain: 0.04, type: 'lowpass', freq: 1800 });
}

export function stamp(k: Kit, d: AudioNode, t: number) {
  noise(k, d, t, { dur: 0.015, gain: 0.05, type: 'bandpass', freq: 1300, q: 2 }); // the handle
  tone(k, d, t + 0.004, { f: [[0, 120], [0.12, 58]], dur: 0.16, gain: 0.2 }); // the desk
  noise(k, d, t + 0.004, { buf: 'brown', dur: 0.12, gain: 0.2, type: 'lowpass', freq: 420 });
  noise(k, d, t + 0.006, { buf: 'pink', dur: 0.05, gain: 0.04, type: 'bandpass', freq: 3200, q: 0.8 }); // paper under the rubber
}

export function key(k: Kit, d: AudioNode, t: number) {
  const v = rand(0.8, 1.1);
  noise(k, d, t, { dur: 0.004, gain: 0.09 * v, hp: 3500, type: 'bandpass', freq: rand(4000, 5200), q: 1 }); // type bar on the ribbon
  noise(k, d, t + 0.002, { dur: 0.03, gain: 0.08 * v, type: 'bandpass', freq: rand(800, 1050), q: 2.2 }); // the platen
  tone(k, d, t + 0.003, { f: rand(2700, 3300), dur: 0.05, gain: 0.006 * v }); // a little ring in the frame
  noise(k, d, t + rand(0.05, 0.07), { dur: 0.012, gain: 0.025 * v, type: 'bandpass', freq: 1800, q: 2 }); // the key returns
}

export function bell(k: Kit, d: AudioNode, t: number) {
  const f = 2093;
  [[1, 0.05, 1.2], [2.76, 0.016, 0.6], [5.4, 0.006, 0.3]].forEach(([m, g, dur]) => tone(k, d, t, { f: f * m, dur, gain: g, attack: 0.002 }));
}

export function carriage(k: Kit, d: AudioNode, t: number) {
  // The ratchet runs fast and slows as the carriage reaches the margin, then knocks home.
  let tt = t;
  for (let i = 0; i < 14; i++) { noise(k, d, tt, { dur: 0.008, gain: 0.035, type: 'bandpass', freq: 2900, q: 3 }); tt += 0.012 + i * 0.0025; }
  noise(k, d, t, { buf: 'pink', dur: tt - t, gain: 0.025, type: 'bandpass', freq: 900, q: 0.8, attack: 0.03 });
  tone(k, d, tt, { f: [[0, 160], [0.1, 90]], dur: 0.12, gain: 0.1 });
  noise(k, d, tt, { dur: 0.04, gain: 0.05, type: 'bandpass', freq: 1500, q: 1.5 });
}

export function pencil(k: Kit, d: AudioNode, t: number, dur: number) {
  // Grease pencil on a glossy print: a waxy drag that sticks and slips.
  const { ctx } = k;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  let tt = t;
  while (tt < t + dur) { g.gain.linearRampToValueAtTime(rand(0.3, 1), tt + 0.03); tt += rand(0.03, 0.09); }
  g.gain.linearRampToValueAtTime(0, t + dur + 0.04);
  g.connect(d);
  noise(k, g, t, { buf: 'pink', dur, gain: 0.07, type: 'bandpass', freq: 1500, q: 2.5, attack: 0.03, hold: true });
  noise(k, g, t, { dur, gain: 0.025, type: 'bandpass', freq: 3800, q: 2, attack: 0.03, hold: true });
  tone(k, g, t, { f: [[0, 1100], [dur, 1240]], dur, gain: 0.004, attack: 0.05, hold: true, vib: [17, 40] });
}

export function shutter(k: Kit, d: AudioNode, t: number) {
  // The aerial camera: the blind runs, the mirror knocks, and the motor winds the film on.
  noise(k, d, t, { dur: 0.012, gain: 0.12, type: 'bandpass', freq: 3200, q: 1.5 });
  noise(k, d, t + 0.02, { dur: 0.025, gain: 0.06, type: 'bandpass', freq: 1800, q: 1.2 });
  tone(k, d, t + 0.02, { f: [[0, 140], [0.08, 80]], dur: 0.1, gain: 0.08 });
  noise(k, d, t + 0.09, { dur: 0.02, gain: 0.08, type: 'bandpass', freq: 2400, q: 2 });
  const m = t + 0.18;
  tone(k, d, m, { type: 'sawtooth', f: [[0, 95], [0.1, 140], [0.38, 120]], dur: 0.42, gain: 0.012, attack: 0.03, hold: true });
  noise(k, d, m, { buf: 'pink', dur: 0.42, gain: 0.03, type: 'bandpass', freq: 1200, q: 1.5, attack: 0.03, hold: true });
  noise(k, d, m + 0.43, { dur: 0.015, gain: 0.05, type: 'bandpass', freq: 2000, q: 2 });
}

export function note(k: Kit, d: AudioNode, t: number) {
  // A message on the pad: two soft wooden notes.
  for (const [dt, m] of [[0, 79], [0.09, 84]] as const) {
    tone(k, d, t + dt, { f: midi(m), dur: 0.35, gain: 0.03, attack: 0.004 });
    tone(k, d, t + dt, { f: midi(m) * 3.98, dur: 0.06, gain: 0.006, attack: 0.002 });
  }
}

// ============================================================================================ the field
export function thud(k: Kit, d: AudioNode, t: number) {
  // A rolled decoy dropped on the grass: a soft rubbery flop and the canvas bag.
  tone(k, d, t, { f: [[0, 95], [0.15, 60]], dur: 0.2, gain: 0.17 });
  noise(k, d, t, { buf: 'brown', dur: 0.16, gain: 0.17, type: 'lowpass', freq: 320 });
  noise(k, d, t + 0.02, { buf: 'pink', dur: 0.22, gain: 0.03, type: 'bandpass', freq: 1800, q: 0.6, attack: 0.02 });
}

export function pump(k: Kit, d: AudioNode, t: number) {
  // A hand pump: the push, a squeak of the leather cup, the draw.
  noise(k, d, t, { buf: 'pink', dur: 0.24, gain: 0.07, type: 'bandpass', freq: 900, freqTo: 1900, q: 1, attack: 0.07 });
  tone(k, d, t + 0.05, { f: [[0, 620], [0.12, 760]], dur: 0.12, gain: 0.006, vib: [23, 60] });
  noise(k, d, t + 0.22, { buf: 'brown', dur: 0.06, gain: 0.07, type: 'lowpass', freq: 400 });
  noise(k, d, t + 0.32, { buf: 'pink', dur: 0.26, gain: 0.04, type: 'bandpass', freq: 2600, freqTo: 1600, q: 0.9, attack: 0.05 });
}

export function creak(k: Kit, d: AudioNode, t: number): number {
  // Rubber stretching as a decoy fills: a low squeak that stutters.
  const dur = rand(0.12, 0.4), f = rand(240, 520);
  tone(k, d, t, { type: 'triangle', f: [[0, f], [dur, f * rand(1.1, 1.4)]], dur, gain: 0.02, attack: 0.03, hold: true, vib: [rand(18, 32), 90] });
  return noise(k, d, t, { buf: 'pink', dur, gain: 0.012, type: 'bandpass', freq: f * 3, q: 4, attack: 0.03, hold: true });
}

export function clank(k: Kit, d: AudioNode, t: number, gain: number) {
  noise(k, d, t, { dur: 0.03, gain: 0.5 * gain, type: 'bandpass', freq: rand(900, 2400), q: 1.6 });
  tone(k, d, t, { f: rand(1100, 2600), dur: 0.06, gain: 0.12 * gain, type: 'triangle' });
}

export function gust(k: Kit, d: AudioNode, t: number, strength: number) {
  noise(k, d, t, { buf: 'pink', dur: 3.8, gain: 0.05 * strength, type: 'bandpass', freq: 450, freqTo: 950, q: 0.5, attack: 1.4, pan: rand(-0.5, 0.5) });
  noise(k, d, t + 0.4, { buf: 'pink', dur: 3.2, gain: 0.03 * strength, type: 'bandpass', freq: 2400, freqTo: 3600, q: 0.6, attack: 1.2, pan: rand(-0.6, 0.6) });
}

/** A battery firing far away: the crump, then the long roll of it coming back off the land. */
export function gun(k: Kit, d: AudioNode, t: number, strength: number) {
  tone(k, d, t, { f: [[0, 46], [0.6, 28]], dur: 0.9, gain: 0.22 * strength, attack: 0.015 });
  noise(k, d, t, { buf: 'brown', dur: 0.5, gain: 0.3 * strength, type: 'lowpass', freq: 180, attack: 0.01 });
  noise(k, d, t + 0.01, { buf: 'pink', dur: 0.12, gain: 0.03 * strength, type: 'bandpass', freq: 380, q: 0.8 });
  // The roll: echoes off woods and hills, each a little later and darker.
  for (let i = 0; i < 4; i++) noise(k, d, t + 0.3 + i * rand(0.35, 0.7), { buf: 'brown', dur: rand(1.2, 2.2), gain: (0.14 * strength) / (1 + i * 0.6), type: 'lowpass', freq: 130 - i * 15, attack: 0.15 });
}

/** A tawny owl. The male's long quavering hoot, or now and then the female's sharp ke-wick. */
export function owl(k: Kit, d: AudioNode, t: number): number {
  if (R() < 0.3) {
    const f = rand(1500, 1700);
    tone(k, d, t, { type: 'triangle', f: [[0, f * 0.85], [0.08, f * 1.08], [0.3, f * 0.92]], dur: 0.3, gain: 0.05, attack: 0.02 });
    tone(k, d, t + 0.33, { type: 'triangle', f: [[0, f * 1.05], [0.12, f * 0.95]], dur: 0.16, gain: 0.04, attack: 0.01 });
    return t + 0.5;
  }
  const f = rand(400, 460);
  const hoot = (at: number, dur: number, g: number, wavy = false) => {
    tone(k, d, at, { f: [[0, f * 0.97], [0.06, f * 1.03], [dur, f * 0.9]], dur, gain: g, attack: 0.05, hold: true, vib: wavy ? [7, 45] : undefined });
    tone(k, d, at, { f: [[0, f * 2], [dur, f * 1.8]], dur, gain: g * 0.08, attack: 0.05, hold: true });
    noise(k, d, at, { buf: 'pink', dur, gain: g * 0.12, type: 'bandpass', freq: f, q: 6, attack: 0.05, hold: true });
  };
  hoot(t, 0.8, 0.07);
  const t2 = t + rand(2.6, 3.6);
  hoot(t2, 0.13, 0.04);
  hoot(t2 + 0.28, 0.1, 0.035);
  hoot(t2 + 0.5, 0.1, 0.04);
  hoot(t2 + 0.75, 1.2, 0.065, true);
  return t2 + 2;
}

// ============================================================================================ birds
export type Bird = 'blackbird' | 'robin' | 'chaffinch' | 'pigeon' | 'wren' | 'crow';

export function bird(k: Kit, d: AudioNode, t: number, kind: Bird): number {
  switch (kind) {
    case 'blackbird': {
      // Low fluting notes, then a soft high twitter.
      let tt = t;
      const n = 3 + Math.floor(R() * 4);
      for (let i = 0; i < n; i++) {
        const f = rand(1500, 2900), dur = rand(0.09, 0.25);
        const to = f * rand(0.82, 1.25);
        tone(k, d, tt, { f: [[0, f], [dur * 0.6, to], [dur, to * rand(0.9, 1.05)]], dur, gain: 0.045, attack: 0.015, hold: true, vib: [rand(20, 35), 25] });
        tone(k, d, tt, { f: [[0, f * 2], [dur, to * 2]], dur, gain: 0.005, attack: 0.015, hold: true });
        tt += dur + rand(0.02, 0.09);
      }
      for (let i = 0; i < 3 + R() * 5; i++) { tone(k, d, tt, { f: [[0, rand(5000, 7500)], [0.03, rand(4000, 6000)]], dur: 0.03, gain: 0.012, attack: 0.004 }); tt += 0.04; }
      return tt;
    }
    case 'robin': {
      // Thin, high and liquid, rising and falling quickly.
      let tt = t;
      for (let i = 0; i < 4 + R() * 6; i++) {
        const f = rand(3200, 7200), dur = rand(0.04, 0.14);
        tone(k, d, tt, { f: [[0, f], [dur, f * rand(0.7, 1.35)]], dur, gain: 0.022, attack: 0.008, hold: true });
        if (R() < 0.3) for (let j = 0; j < 5; j++) tone(k, d, tt + dur + j * 0.022, { f: [[0, f * 1.1], [0.016, f * 0.8]], dur: 0.016, gain: 0.014, attack: 0.003 });
        tt += dur + rand(0.03, 0.12);
      }
      return tt;
    }
    case 'chaffinch': {
      // A rattling run that falls and speeds up, ending in a flourish.
      let tt = t, f = rand(4800, 5600), gap = 0.085;
      for (let i = 0; i < 11; i++) { tone(k, d, tt, { f: [[0, f], [0.025, f * 0.82]], dur: 0.03, gain: 0.02, attack: 0.004 }); tt += gap; gap *= 0.93; f *= 0.965; }
      tone(k, d, tt + 0.03, { f: [[0, 2600], [0.08, 4200], [0.2, 2300]], dur: 0.22, gain: 0.026, attack: 0.01, hold: true });
      return tt + 0.3;
    }
    case 'pigeon': {
      // Wood pigeon: coo-COO-coo, coo-coo.
      const f = rand(420, 470);
      let tt = t;
      for (const [dur, g, gap] of [[0.3, 0.6, 0.12], [0.45, 1, 0.12], [0.25, 0.6, 0.35], [0.28, 0.7, 0.1], [0.3, 0.6, 0]]) {
        tone(k, d, tt, { f: [[0, f * 0.9], [dur * 0.4, f], [dur, f * 0.85]], dur, gain: 0.05 * g, attack: 0.05, hold: true });
        tone(k, d, tt, { f: [[0, f * 1.8], [dur, f * 1.7]], dur, gain: 0.006 * g, attack: 0.05, hold: true });
        tt += dur + gap;
      }
      return tt;
    }
    case 'wren': {
      // Small bird, loud song: a fast trill of high notes.
      let tt = t;
      for (let i = 0; i < 18 + R() * 10; i++) { const f = rand(4500, 8000); tone(k, d, tt, { f: [[0, f], [0.02, f * 0.85]], dur: 0.022, gain: 0.016, attack: 0.003 }); tt += 0.03 + (i % 6 === 5 ? 0.06 : 0); }
      return tt;
    }
    case 'crow': {
      // Far off over the trees.
      let tt = t;
      for (let i = 0; i < 2 + R() * 2; i++) {
        tone(k, d, tt, { type: 'sawtooth', f: [[0, 520], [0.12, 680], [0.3, 470]], dur: 0.32, gain: 0.008, attack: 0.03, hold: true });
        noise(k, d, tt, { buf: 'pink', dur: 0.32, gain: 0.02, type: 'bandpass', freq: 1300, q: 3, attack: 0.03, hold: true });
        tt += rand(0.45, 0.7);
      }
      return tt;
    }
  }
}

// ============================================================================================ music
/** A brass-like note: a sawtooth whose brightness opens with the attack. */
function horn(k: Kit, d: AudioNode, t: number, m: number, dur: number, gain: number, bright = 1) {
  const { ctx } = k;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(midi(m) * 1.2, t);
  f.frequency.linearRampToValueAtTime(midi(m) * 3.5 * bright, t + 0.12);
  f.frequency.setTargetAtTime(midi(m) * 2.2 * bright, t + 0.15, 0.4);
  f.connect(d);
  tone(k, f, t, { type: 'sawtooth', f: midi(m), dur, gain, attack: 0.09, hold: true, vib: [5, 7] });
  tone(k, f, t, { type: 'sawtooth', f: midi(m) * 1.003, dur, gain: gain * 0.6, attack: 0.11, hold: true });
}

/** Strings or a soft organ: three detuned saws, slow in and slow out. */
function pad(k: Kit, d: AudioNode, t: number, notes: number[], dur: number, gain: number, cutoff = 1100) {
  const { ctx } = k;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + Math.min(0.9, dur * 0.3));
  g.gain.setValueAtTime(gain, t + dur * 0.55);
  g.gain.linearRampToValueAtTime(0, t + dur);
  f.connect(g).connect(d);
  for (const m of notes) for (const det of [-7, 0, 6]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = midi(m); o.detune.value = det;
    const og = ctx.createGain(); og.gain.value = 0.33 / notes.length;
    o.connect(og).connect(f);
    o.start(t); o.stop(t + dur + 0.05);
  }
}

export type Outcome = 'success' | 'partial' | 'failure';

/** A few bars for the verdict: a horn call over strings. */
export function sting(k: Kit, d: AudioNode, t: number, outcome: Outcome): number {
  if (outcome === 'success') {
    pad(k, d, t, [50, 57, 66, 76], 5.2, 0.16);
    [[57, 0, 0.32], [62, 0.32, 0.32], [66, 0.64, 0.4], [69, 1.04, 2.8]].forEach(([m, at, dur]) => horn(k, d, t + at, m, dur, 0.05));
    tone(k, d, t + 1.04, { f: midi(81), dur: 2.2, gain: 0.012, attack: 0.002 });
    tone(k, d, t + 1.04, { f: midi(81) * 2.76, dur: 0.6, gain: 0.003, attack: 0.002 });
    return t + 5.3;
  }
  if (outcome === 'partial') {
    pad(k, d, t, [50, 57, 64, 67], 5, 0.14, 900);
    [[62, 0, 0.5], [64, 0.5, 0.5], [57, 1.0, 2.6]].forEach(([m, at, dur]) => horn(k, d, t + at, m, dur, 0.045, 0.85));
    return t + 5.1;
  }
  pad(k, d, t, [38, 45, 50, 53], 5.4, 0.15, 700);
  [[69, 0, 0.55], [65, 0.55, 0.55], [62, 1.1, 0.45], [61, 1.55, 0.45], [62, 2.0, 2.4]].forEach(([m, at, dur]) => horn(k, d, t + at, m, dur, 0.04, 0.6));
  return t + 5.5;
}
