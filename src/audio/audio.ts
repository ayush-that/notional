// Every sound in the game is synthesised here with Web Audio: wind, crickets, the dawn chorus, distant guns,
// the hiss of an inflator, the bulldozer, the sound trucks' engines, footsteps and the small noises of the
// clipboard and the light table. Nothing is loaded from a file.
//
// Browsers only allow audio after a click or key press, so start() is called from the first input.
import { clamp } from '../lib/core.js';

export interface SoundSource { x: number; z: number; gain?: number }

export interface AudioState {
  /** 1 at night, 0 in daylight. */
  night: number;
  /** 0 calm .. 1.4 gale. */
  wind: number;
  /** 1 just before sunrise, 0 deep night. */
  dawn: number;
  /** Listener. */
  x: number; z: number; yaw: number;
  hiss: SoundSource[];
  fires: SoundSource[];
  dozer: { x: number; z: number; running: boolean; mounted: boolean };
  trucks: SoundSource[];
  water: number;
  /** 0 in menus (quieter bed), 1 in the field. */
  field: number;
}

interface Loop { gain: GainNode; pan: StereoPannerNode }

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private volume = 0.7;
  private noise!: AudioBuffer;
  private windLoop!: Loop;
  private cricketLoops: Loop[] = [];
  private hissLoop!: Loop;
  private dozerLoop!: Loop;
  private truckLoop!: Loop;
  private waterLoop!: Loop;
  private birdTimer = 2;
  private gunTimer = 6;
  private stepToggle = false;
  /** Called when a gun fires, so the sky can flash on the same instant; the sound follows seconds later. */
  onGunFlash: ((bearing: number, strength: number) => void) | null = null;

  get started(): boolean { return this.ctx !== null; }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!Ctor) return;
    const ctx: AudioContext = new Ctor();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);
    this.noise = this.makeNoise(2.5, false);

    // Wind: brown noise through a band-pass that wanders with the gusts.
    this.windLoop = this.loop(this.brown(), 'bandpass', 420, 0.5);
    // Crickets: three voices, each a different pitch and rhythm.
    for (let i = 0; i < 3; i++) this.cricketLoops.push(this.loop(this.cricketBuffer(i), 'none', 0, 0));
    // Inflators.
    this.hissLoop = this.loop(this.noise, 'bandpass', 4200, 0.8);
    // Bulldozer: a slow diesel.
    this.dozerLoop = this.loop(this.dieselBuffer(), 'lowpass', 520, 0.4);
    // Sound trucks: a tank engine, as near as a recording can be got.
    this.truckLoop = this.loop(this.tankEngineBuffer(), 'lowpass', 1600, 0.3);
    // River.
    this.waterLoop = this.loop(this.noise, 'lowpass', 900, 0.4);
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 1);
    if (this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------------------------------------ buffers
  private makeNoise(seconds: number, brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }

  private brown(): AudioBuffer { return this.makeNoise(4, true); }

  /** A field of crickets: chirps of three pulses, repeated at slightly different rates. */
  private cricketBuffer(voice: number): AudioBuffer {
    const ctx = this.ctx!;
    const seconds = 1.6 + voice * 0.37;
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = b.getChannelData(0);
    const f = 4300 + voice * 420;
    const rate = 2.4 + voice * 0.55;
    const period = 1 / rate;
    for (let t = 0.05 + voice * 0.07; t < seconds - 0.2; t += period) {
      const pulses = 3 + (voice % 2);
      for (let p = 0; p < pulses; p++) {
        const start = t + p * 0.034;
        for (let i = 0; i < 0.022 * ctx.sampleRate; i++) {
          const tt = i / ctx.sampleRate;
          const env = Math.sin((i / (0.022 * ctx.sampleRate)) * Math.PI);
          const idx = Math.floor((start + tt) * ctx.sampleRate);
          if (idx < d.length) d[idx] += Math.sin(2 * Math.PI * f * tt) * env * 0.3;
        }
      }
    }
    return b;
  }

  private dieselBuffer(): AudioBuffer {
    const ctx = this.ctx!;
    const seconds = 1.0;
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const t = i / ctx.sampleRate;
      // Firing pulses at 11 a second, each a decaying thump with harmonics.
      const ph = (t * 11) % 1;
      const thump = Math.exp(-ph * 7) * (Math.sin(2 * Math.PI * 46 * t) + 0.5 * Math.sin(2 * Math.PI * 92 * t + 0.4) + 0.25 * Math.sin(2 * Math.PI * 138 * t));
      d[i] = thump * 0.5 + (Math.random() * 2 - 1) * 0.04;
    }
    return b;
  }

  private tankEngineBuffer(): AudioBuffer {
    const ctx = this.ctx!;
    const seconds = 2.0;
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    let low = 0, rattle = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / ctx.sampleRate;
      const w = Math.random() * 2 - 1;
      low = (low + 0.04 * w) / 1.04;
      const track = Math.sin(2 * Math.PI * 23 * t) > 0.72 ? 1 : 0;
      rattle = rattle * 0.9 + track * w * 0.3;
      const whine = Math.sin(2 * Math.PI * 310 * t) * 0.03 + Math.sin(2 * Math.PI * 155 * t) * 0.05;
      d[i] = low * 3.2 + rattle * 0.5 + whine;
    }
    return b;
  }

  private loop(buffer: AudioBuffer, filter: BiquadFilterType | 'none', freq: number, q: number): Loop {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    let node: AudioNode = src;
    if (filter !== 'none') {
      const f = ctx.createBiquadFilter();
      f.type = filter; f.frequency.value = freq; f.Q.value = q;
      node = src.connect(f);
    }
    node.connect(gain).connect(pan).connect(this.master);
    src.start(0, Math.random() * buffer.duration);
    return { gain, pan };
  }

  /** Distance attenuation and left-right placement for a source, relative to the listener. */
  private place(s: SoundSource, st: AudioState, ref: number): { gain: number; pan: number } {
    const dx = s.x - st.x, dz = s.z - st.z;
    const d = Math.hypot(dx, dz);
    const right = -Math.cos(st.yaw), fwd = Math.sin(st.yaw);
    const pan = d > 0.5 ? clamp((dx * right + dz * fwd) / d, -1, 1) * 0.8 : 0;
    return { gain: (s.gain ?? 1) / (1 + (d / ref) * (d / ref)), pan };
  }

  // ------------------------------------------------------------------------------------------ per frame
  update(dt: number, st: AudioState) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const set = (l: Loop, gain: number, pan = 0, tc = 0.15) => {
      l.gain.gain.setTargetAtTime(gain, now, tc);
      l.pan.pan.setTargetAtTime(pan, now, tc);
    };
    const field = st.field;
    set(this.windLoop, (0.05 + st.wind * 0.2) * (0.35 + 0.65 * field));
    const crickets = st.night * (1 - clamp(st.wind * 0.5, 0, 0.7)) * (1 - st.dawn) * 0.11 * (0.3 + 0.7 * field);
    this.cricketLoops.forEach((l, i) => set(l, crickets * (0.6 + i * 0.2), (i - 1) * 0.5, 0.8));
    // The inflators nearest the listener.
    let hiss = 0, hissPan = 0;
    for (const s of st.hiss) { const p = this.place(s, st, 9); if (p.gain > hiss) { hiss = p.gain; hissPan = p.pan; } }
    set(this.hissLoop, hiss * 0.16 * field, hissPan, 0.1);
    const dz = this.place({ x: st.dozer.x, z: st.dozer.z }, st, st.dozer.mounted ? 40 : 12);
    set(this.dozerLoop, st.dozer.running ? dz.gain * (st.dozer.mounted ? 0.32 : 0.42) : 0, dz.pan, 0.2);
    let tr = 0, trPan = 0;
    for (const s of st.trucks) { const p = this.place(s, st, 34); if (p.gain > tr) { tr = p.gain; trPan = p.pan; } }
    set(this.truckLoop, tr * 0.5 * field, trPan, 0.3);
    set(this.waterLoop, st.water * 0.07 * field, 0, 0.5);

    // Birdsong comes up with the dawn.
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 0.5 + Math.random() * (5 - 3.5 * st.dawn);
      if (st.dawn > 0.15) this.bird(st.dawn);
    }
    // The guns never stop, but they are a long way off.
    this.gunTimer -= dt;
    if (this.gunTimer <= 0) {
      this.gunTimer = 7 + Math.random() * 16;
      const bearing = Math.random() * Math.PI * 2;
      const strength = 0.4 + Math.random() * 0.6;
      this.onGunFlash?.(bearing, strength);
      // Sound takes its time to arrive: about three seconds for every kilometre.
      setTimeout(() => this.gun(st), 1500 + Math.random() * 2500);
    }
  }

  // ------------------------------------------------------------------------------------------ one-shots
  private burst(opts: { type?: OscillatorType; freq: number; to?: number; dur: number; gain: number; attack?: number; filter?: BiquadFilterType; cutoff?: number; pan?: number; noise?: boolean; q?: number; delay?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.gain, t + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    const pan = ctx.createStereoPanner();
    pan.pan.value = opts.pan ?? 0;
    const source: AudioScheduledSourceNode = opts.noise
      ? (() => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; return s; })()
      : (() => {
        const o = ctx.createOscillator();
        o.type = opts.type ?? 'sine';
        o.frequency.setValueAtTime(opts.freq, t);
        if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + opts.dur);
        return o;
      })();
    const node = opts.filter
      ? (() => { const f = ctx.createBiquadFilter(); f.type = opts.filter; f.frequency.value = opts.cutoff ?? 1000; f.Q.value = opts.q ?? 0.7; return source.connect(f); })()
      : source;
    node.connect(g).connect(pan).connect(this.master);
    if (opts.noise) (source as AudioBufferSourceNode).start(t, Math.random() * 2);
    else source.start(t);
    source.stop(t + opts.dur + 0.05);
  }

  /** Footfall on grass, a lane or cobbles. */
  step(surface: 'grass' | 'dirt' | 'stone', running: boolean) {
    this.stepToggle = !this.stepToggle;
    const g = running ? 0.13 : 0.08;
    if (surface === 'stone') this.burst({ noise: true, freq: 0, dur: 0.07, gain: g, filter: 'bandpass', cutoff: 1900 + Math.random() * 500, q: 1.4 });
    else if (surface === 'dirt') this.burst({ noise: true, freq: 0, dur: 0.11, gain: g * 1.1, filter: 'bandpass', cutoff: 900 + Math.random() * 300, q: 0.8 });
    else this.burst({ noise: true, freq: 0, dur: 0.16, gain: g, filter: 'bandpass', cutoff: 520 + Math.random() * 260, q: 0.6, attack: 0.02 });
  }

  bird(dawn: number) {
    const n = 1 + Math.floor(Math.random() * 4);
    const base = 2000 + Math.random() * 2200;
    const pan = Math.random() * 1.6 - 0.8;
    for (let i = 0; i < n; i++) {
      this.burst({ freq: base * (1 + Math.random() * 0.1), to: base * (1.15 + Math.random() * 0.4), dur: 0.07 + Math.random() * 0.08, gain: 0.035 * (0.4 + dawn * 0.6), pan, delay: i * (0.1 + Math.random() * 0.08) });
    }
  }

  /** A gun far off: a thud with a long tail. */
  gun(st: AudioState | null) {
    void st;
    const pan = Math.random() * 1.4 - 0.7;
    this.burst({ noise: true, freq: 0, dur: 1.6, gain: 0.16, filter: 'lowpass', cutoff: 140, pan, attack: 0.02 });
    this.burst({ freq: 52, to: 34, dur: 0.9, gain: 0.14, pan, attack: 0.01 });
  }

  click() { this.burst({ freq: 1700, to: 900, dur: 0.03, gain: 0.05, type: 'square' }); }
  deny() { this.burst({ freq: 150, to: 110, dur: 0.14, gain: 0.08, type: 'sawtooth', filter: 'lowpass', cutoff: 500 }); }
  /** Something set down on the ground. */
  thud() {
    this.burst({ noise: true, freq: 0, dur: 0.14, gain: 0.16, filter: 'lowpass', cutoff: 260 });
    this.burst({ noise: true, freq: 0, dur: 0.3, gain: 0.05, filter: 'bandpass', cutoff: 2600, q: 0.5, delay: 0.03 });
  }
  paper() { this.burst({ noise: true, freq: 0, dur: 0.24, gain: 0.07, filter: 'bandpass', cutoff: 3200, q: 0.5, attack: 0.05 }); }
  stamp() {
    this.burst({ noise: true, freq: 0, dur: 0.12, gain: 0.24, filter: 'lowpass', cutoff: 340 });
    this.burst({ freq: 90, to: 60, dur: 0.16, gain: 0.16 });
  }
  /** One key of the typewriter. */
  key() {
    this.burst({ noise: true, freq: 0, dur: 0.035, gain: 0.07, filter: 'bandpass', cutoff: 2400 + Math.random() * 900, q: 2 });
    this.burst({ freq: 220 + Math.random() * 60, dur: 0.03, gain: 0.03, type: 'square' });
  }
  bell() { this.burst({ freq: 2100, dur: 0.7, gain: 0.05 }); this.burst({ freq: 3170, dur: 0.4, gain: 0.02 }); }
  /** The grease pencil on the print. */
  pencil(dur = 0.5) {
    this.burst({ noise: true, freq: 0, dur, gain: 0.05, filter: 'bandpass', cutoff: 2700, q: 1.2, attack: 0.04 });
    this.burst({ noise: true, freq: 0, dur: dur * 0.5, gain: 0.03, filter: 'bandpass', cutoff: 4200, q: 2, attack: 0.02, delay: dur * 0.3 });
  }
  shutter() {
    this.burst({ noise: true, freq: 0, dur: 0.03, gain: 0.3, filter: 'bandpass', cutoff: 3000, q: 1.5 });
    this.burst({ noise: true, freq: 0, dur: 0.05, gain: 0.22, filter: 'bandpass', cutoff: 1400, q: 1.2, delay: 0.09 });
    this.burst({ freq: 120, to: 70, dur: 0.08, gain: 0.1, delay: 0.09 });
  }
  /** A gust coming on. */
  gust(strength: number) { this.burst({ noise: true, freq: 0, dur: 3.5, gain: 0.12 * strength, filter: 'bandpass', cutoff: 500, q: 0.4, attack: 1.4 }); }
  /** The pump: two strokes. */
  pump() {
    this.burst({ noise: true, freq: 0, dur: 0.22, gain: 0.07, filter: 'bandpass', cutoff: 1500, q: 1, attack: 0.05 });
    this.burst({ noise: true, freq: 0, dur: 0.3, gain: 0.06, filter: 'bandpass', cutoff: 3600, q: 0.8, attack: 0.02, delay: 0.25 });
  }
  /** A note coming in on the message pad. */
  note() { this.burst({ freq: 880, dur: 0.12, gain: 0.03, type: 'triangle' }); this.burst({ freq: 1320, dur: 0.18, gain: 0.02, type: 'triangle', delay: 0.07 }); }
}
