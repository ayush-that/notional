// Every sound in the game is synthesised here with Web Audio: wind in the hedgerows and poplars, crickets,
// owls, the dawn chorus, distant guns, the hiss of inflating rubber and its compressor, the bulldozer, the
// sound trucks' broadcast of tank engines, campfires, footsteps, the reconnaissance plane, the desk and its
// paper, and the outcome sting. Nothing is loaded from a file.
//
// World sounds are placed in 3D around the camera (HRTF panning, distance, air absorption and a field
// reverb that grows with distance). Browsers only allow audio after a click or key press, so start() is
// called from the first input.
import { clamp } from '../lib/core.js';
import * as S from './synth';
import * as F from './sfx';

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
  /** Listener height above the ground, metres (default 1.6). */
  height?: number;
  hiss: SoundSource[];
  fires: SoundSource[];
  /** `speed` in metres a second; when missing, a running dozer is taken to be moving at a walk. */
  dozer: { x: number; z: number; running: boolean; mounted: boolean; speed?: number };
  trucks: SoundSource[];
  water: number;
  /** 0 in menus (quieter bed), 1 in the field. */
  field: number;
}

export type Outcome = F.Outcome;

interface Listener { x: number; y: number; z: number; fx: number; fz: number }

const SPEED_OF_SOUND = 343;
const R = Math.random;
const rand = (a: number, b: number) => a + R() * (b - a);

function setParam(p: AudioParam | undefined, v: number, now: number, tc: number) {
  if (p) p.setTargetAtTime(v, now, tc);
}

/** A point in the world that a sound comes from: distance, air, direction and a send to the reverb. */
class Spot {
  input: GainNode;
  private air: BiquadFilterNode;
  private level: GainNode;
  private panner: PannerNode;
  private send: GainNode;

  constructor(ctx: BaseAudioContext, out: AudioNode, verb: AudioNode, hrtf: boolean) {
    this.input = ctx.createGain();
    this.air = ctx.createBiquadFilter();
    this.air.type = 'lowpass'; this.air.frequency.value = 18000; this.air.Q.value = 0.5;
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.panner = ctx.createPanner();
    this.panner.panningModel = hrtf ? 'HRTF' : 'equalpower';
    // Distance is handled here rather than by the panner, so it can be shaped per sound.
    this.panner.distanceModel = 'linear';
    this.panner.rolloffFactor = 0;
    this.send = ctx.createGain();
    this.send.gain.value = 0;
    this.input.connect(this.air).connect(this.level).connect(this.panner);
    this.panner.connect(out);
    this.panner.connect(this.send).connect(verb);
  }

  /**
   * Puts the sound at (x, y, z). `ref` is the distance at which it is heard at `gain`; beyond it the level
   * falls with distance. `wet` is how much of it reaches the reverb at a distance.
   */
  place(L: Listener, x: number, y: number, z: number, gain: number, ref: number, wet: number, now: number, tc = 0.08, cutoff?: number) {
    let dx = x - L.x, dy = y - L.y, dz = z - L.z;
    let d = Math.hypot(dx, dy, dz);
    if (d < 0.5) { dx = L.fx * 0.5; dz = L.fz * 0.5; dy = 0; d = 0.5; }
    const att = gain * (ref / Math.max(ref, d));
    setParam(this.level.gain, att, now, tc);
    setParam(this.send.gain, wet * (0.25 + Math.min(1, d / 80)), now, tc);
    setParam(this.air.frequency, cutoff ?? clamp(20000 * Math.exp(-d / 170), 900, 20000), now, tc);
    const p = this.panner;
    if (p.positionX) {
      p.positionX.setTargetAtTime(L.x + dx, now, tc);
      p.positionY.setTargetAtTime(L.y + dy, now, tc);
      p.positionZ.setTargetAtTime(L.z + dz, now, tc);
    } else p.setPosition(L.x + dx, L.y + dy, L.z + dz);
  }

  silence(now: number, tc = 0.2) { setParam(this.level.gain, 0, now, tc); setParam(this.send.gain, 0, now, tc); }

  dispose() { this.panner.disconnect(); this.send.disconnect(); }
}

interface Bed { gain: GainNode }

export class AudioEngine {
  private ctx: BaseAudioContext | null = null;
  private volumeNode!: GainNode;
  private volume = 0.7;
  private meter!: AnalyserNode;
  private kit!: F.Kit;
  private ambBus!: GainNode;
  private worldBus!: GainNode;
  private uiBus!: GainNode;
  private musicBus!: GainNode;
  private verb!: GainNode;
  private L: Listener = { x: 0, y: 1.6, z: 0, fx: 0, fz: 1 };

  // Beds.
  private windLow!: Bed;
  private windLowFilter!: BiquadFilterNode;
  private leavesL!: Bed; private leavesR!: Bed;
  private leafFilters: BiquadFilterNode[] = [];
  private poplar!: Bed;
  private poplarPan!: StereoPannerNode;
  private trill!: Bed;
  private front!: Bed;
  private water!: Bed;

  // World voices.
  private crickets: { spot: Spot; off: [number, number]; level: number }[] = [];
  private hiss: Spot[] = [];
  private comp!: Spot;
  private dozer!: Spot;
  private dozerEngine!: AudioBufferSourceNode;
  private dozerWhine!: OscillatorNode;
  private dozerWhineGain!: GainNode;
  private dozerSqueal!: GainNode;
  private trucks: Spot[] = [];
  private fires: Spot[] = [];
  private planeSpot!: Spot;
  private planeDetune!: ConstantSourceNode;
  private planeGain!: GainNode;
  private plane: { tc: number; ax: number; az: number; dx: number; dz: number; off: number; alt: number; speed: number; end: number } | null = null;

  // Timers and state.
  private wind = 0;
  private gustBoost = 0;
  private flutter = 0;
  private dozerIdle = 0;
  private clankPhase = 0;
  private creakTimer = 1;
  private birdTimer = 2;
  private owlTimer = 12;
  private gunTimer = 6;
  private stepSide = 1;
  /** Random events (guns, owls, birds). Off for offline measurement. */
  autoEvents = true;
  /** Called when a gun fires, so the sky can flash on the same instant; the sound follows seconds later. */
  onGunFlash: ((bearing: number, strength: number) => void) | null = null;

  get started(): boolean { return this.ctx !== null; }
  get context(): BaseAudioContext | null { return this.ctx; }

  /** Starts sound. A context may be passed in (an OfflineAudioContext for measurement). */
  start(given?: BaseAudioContext) {
    if (this.ctx) {
      if (this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    let ctx: BaseAudioContext | null = given ?? null;
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
      if (!Ctor) return;
      ctx = new Ctor({ latencyHint: 'interactive' }) as AudioContext;
    }
    this.ctx = ctx;
    this.build(ctx);
  }

  /** Output level over the last ~0.17 s, in dBFS: for checking the mix in a running game. */
  levels(): { peakDb: number; rmsDb: number } | null {
    if (!this.meter) return null;
    const d = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(d);
    let peak = 0, sum = 0;
    for (const v of d) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    const db = (x: number) => (x > 0 ? Math.round(200 * Math.log10(x)) / 10 : -Infinity);
    return { peakDb: db(peak), rmsDb: db(Math.sqrt(sum / d.length)) };
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 1);
    if (this.ctx) this.volumeNode.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  // ============================================================================================ graph
  private build(ctx: BaseAudioContext) {
    // Master: a gentle glue compressor, a safety limiter, then the volume.
    const mix = ctx.createGain();
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 8500; shelf.gain.value = -2.5;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20; glue.knee.value = 12; glue.ratio.value = 2.5; glue.attack.value = 0.015; glue.release.value = 0.3;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.12;
    this.volumeNode = ctx.createGain();
    this.volumeNode.gain.value = this.volume;
    mix.connect(shelf).connect(glue).connect(limit).connect(this.volumeNode).connect(ctx.destination);
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 8192;
    this.volumeNode.connect(this.meter);

    const conv = ctx.createConvolver();
    conv.buffer = S.fieldImpulse(ctx);
    this.verb = ctx.createGain();
    const verbOut = ctx.createGain();
    verbOut.gain.value = 0.7;
    this.verb.connect(conv).connect(verbOut).connect(mix);

    const bus = (g: number) => { const b = ctx.createGain(); b.gain.value = g; b.connect(mix); return b; };
    this.ambBus = bus(1);
    this.worldBus = bus(1);
    this.uiBus = bus(0.9);
    this.musicBus = bus(0.8);
    const musicSend = ctx.createGain();
    musicSend.gain.value = 0.45;
    this.musicBus.connect(musicSend).connect(this.verb);

    this.kit = { ctx, white: S.white(ctx, 3, 1), pink: S.pink(ctx, 4, 2), brown: S.brown(ctx, 4, 3) };
    const pinkB = S.pink(ctx, 5, 12), brownB = S.brown(ctx, 5, 13);

    // Wind: a low stereo roar, leaves in the hedgerows left and right, and the poplars' flutter.
    {
      const merge = ctx.createChannelMerger(2);
      this.windLowFilter = ctx.createBiquadFilter();
      this.windLowFilter.type = 'lowpass'; this.windLowFilter.frequency.value = 260; this.windLowFilter.Q.value = 0.4;
      this.loopSrc(this.kit.brown).connect(merge, 0, 0);
      this.loopSrc(brownB).connect(merge, 0, 1);
      const g = ctx.createGain(); g.gain.value = 0;
      merge.connect(this.windLowFilter).connect(g).connect(this.ambBus);
      this.windLow = { gain: g };
    }
    const leaves = (buf: AudioBuffer, pan: number): Bed => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.55;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 600;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      this.loopSrc(buf).connect(f).connect(hp).connect(g).connect(p).connect(this.ambBus);
      this.leafFilters.push(f);
      return { gain: g };
    };
    this.leavesL = leaves(this.kit.pink, -0.75);
    this.leavesR = leaves(pinkB, 0.75);
    {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 3600; f.Q.value = 1.1;
      const g = ctx.createGain(); g.gain.value = 0;
      this.poplarPan = ctx.createStereoPanner();
      this.loopSrc(this.kit.white).connect(f).connect(g).connect(this.poplarPan).connect(this.ambBus);
      this.poplar = { gain: g };
    }
    // Tree crickets everywhere, soft and wide.
    {
      const trill = S.treeTrill(ctx);
      const merge = ctx.createChannelMerger(2);
      this.loopSrc(trill, 1).connect(merge, 0, 0);
      this.loopSrc(trill, 0.985).connect(merge, 0, 1);
      const g = ctx.createGain(); g.gain.value = 0;
      merge.connect(g).connect(this.ambBus);
      this.trill = { gain: g };
    }
    // The front: a rumble below hearing, more felt than heard.
    {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 75;
      const g = ctx.createGain(); g.gain.value = 0;
      this.loopSrc(brownB, 0.5).connect(f).connect(g).connect(this.ambBus);
      this.front = { gain: g };
    }
    // The river.
    {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.35;
      const g = ctx.createGain(); g.gain.value = 0;
      this.loopSrc(pinkB, 0.9).connect(f).connect(g).connect(this.ambBus);
      this.water = { gain: g };
    }

    const spot = (hrtf = true) => new Spot(ctx, this.worldBus, this.verb, hrtf);

    // Field crickets placed around the listener.
    for (let i = 0; i < 5; i++) {
      const s = spot(false);
      this.loopSrc(S.fieldCricket(ctx, i)).connect(s.input);
      const a = (i / 5) * Math.PI * 2 + rand(-0.4, 0.4), r = rand(7, 22);
      this.crickets.push({ spot: s, off: [Math.cos(a) * r, Math.sin(a) * r], level: rand(0.6, 1) });
    }

    // Inflators: air rushing through a hose into rubber.
    for (let i = 0; i < 2; i++) {
      const s = spot();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 2800; bp.gain.value = 5; bp.Q.value = 0.9;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0.7;
      this.loopSrc(this.kit.pink).connect(hp).connect(bp).connect(lp).connect(g).connect(s.input);
      const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 450;
      const g2 = ctx.createGain(); g2.gain.value = 0.6;
      this.loopSrc(this.kit.brown).connect(lp2).connect(g2).connect(s.input);
      this.hiss.push(s);
    }
    {
      this.comp = spot();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      this.loopSrc(S.compressor(ctx)).connect(lp).connect(this.comp.input);
    }

    // The bulldozer: a four-cylinder diesel, its transmission whine, idler squeal and track links.
    {
      this.dozer = spot();
      this.dozerEngine = this.loopSrc(S.diesel(ctx, 30, 7));
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700; lp.Q.value = 0.6;
      this.dozerEngine.connect(lp).connect(this.dozer.input);
      this.dozerWhine = ctx.createOscillator();
      this.dozerWhine.type = 'triangle'; this.dozerWhine.frequency.value = 320;
      this.dozerWhineGain = ctx.createGain(); this.dozerWhineGain.gain.value = 0;
      this.dozerWhine.connect(this.dozerWhineGain).connect(this.dozer.input);
      this.dozerWhine.start();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300; bp.Q.value = 6;
      this.dozerSqueal = ctx.createGain(); this.dozerSqueal.gain.value = 0;
      this.loopSrc(this.kit.white).connect(bp).connect(this.dozerSqueal).connect(this.dozer.input);
    }

    // Sound trucks: a recording of tanks through a horn loudspeaker, carrying across the field.
    const column = S.tankColumn(ctx);
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
    for (let i = 0; i < 3; i++) {
      const s = spot();
      const src = this.loopSrc(column);
      const wow = ctx.createOscillator(); wow.frequency.value = 0.4 + i * 0.07;
      const wowDepth = ctx.createGain(); wowDepth.gain.value = 0.004;
      wow.connect(wowDepth).connect(src.playbackRate);
      wow.start();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140; hp.Q.value = 0.7;
      const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1700; pk.gain.value = 5; pk.Q.value = 1;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4800;
      const sh = ctx.createWaveShaper(); sh.curve = curve; sh.oversample = '2x';
      const pre = ctx.createGain(); pre.gain.value = 0.9;
      src.connect(hp).connect(pk).connect(pre).connect(sh).connect(lp).connect(s.input);
      this.trucks.push(s);
    }

    // Campfires: crackle over a low roar.
    for (let i = 0; i < 4; i++) {
      const s = spot();
      this.loopSrc(S.crackle(ctx, 40 + i)).connect(s.input);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 280;
      const g = ctx.createGain(); g.gain.value = 0.5;
      this.loopSrc(this.kit.brown).connect(lp).connect(g).connect(s.input);
      this.fires.push(s);
    }

    // The reconnaissance plane: two engines a little out of step, propellers and the rush of air.
    {
      this.planeSpot = spot();
      this.planeGain = ctx.createGain(); this.planeGain.gain.value = 0;
      this.planeGain.connect(this.planeSpot.input);
      this.planeDetune = ctx.createConstantSource();
      this.planeDetune.offset.value = 0;
      this.planeDetune.start();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.7;
      lp.connect(this.planeGain);
      for (const [f, type, g] of [[76, 'sawtooth', 0.22], [78.4, 'sawtooth', 0.2], [38.2, 'sine', 0.25], [229, 'sine', 0.05], [236, 'sine', 0.04]] as const) {
        const o = ctx.createOscillator();
        o.type = type; o.frequency.value = f;
        this.planeDetune.connect(o.detune);
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og).connect(lp);
        o.start();
      }
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.5;
      const ng = ctx.createGain(); ng.gain.value = 0.35;
      this.loopSrc(this.kit.pink).connect(bp).connect(ng).connect(this.planeGain);
    }
  }

  private loopSrc(buf: AudioBuffer, rate = 1): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(0, R() * buf.duration);
    return src;
  }

  /** A temporary point source for a one-shot; it is taken apart once the sound has finished. */
  private oneShot(x: number, y: number, z: number, gain: number, ref: number, wet: number, cutoff?: number): { input: AudioNode; done: (end: number) => void } {
    const ctx = this.ctx!;
    const s = new Spot(ctx, this.worldBus, this.verb, true);
    s.place(this.L, x, y, z, gain, ref, wet, ctx.currentTime, 0.001, cutoff);
    return {
      input: s.input,
      done: (end) => {
        const timer = ctx.createConstantSource();
        timer.offset.value = 0;
        timer.connect(s.input);
        timer.onended = () => s.dispose();
        timer.start();
        timer.stop(end + 0.5);
      },
    };
  }

  /** Somewhere around the listener, `near` to `far` metres away. */
  private around(near: number, far: number): [number, number] {
    const a = R() * Math.PI * 2, r = rand(near, far);
    return [this.L.x + Math.cos(a) * r, this.L.z + Math.sin(a) * r];
  }

  // ============================================================================================ per frame
  update(dt: number, st: AudioState) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    dt = Math.min(dt, 0.25);
    const L = this.L;
    L.x = st.x; L.z = st.z; L.y = st.height ?? 1.6;
    L.fx = Math.sin(st.yaw); L.fz = Math.cos(st.yaw);
    const lis = ctx.listener;
    if (lis.positionX) {
      lis.positionX.setTargetAtTime(L.x, now, 0.03); lis.positionY.setTargetAtTime(L.y, now, 0.03); lis.positionZ.setTargetAtTime(L.z, now, 0.03);
      lis.forwardX.setTargetAtTime(L.fx, now, 0.03); lis.forwardY.setTargetAtTime(0, now, 0.03); lis.forwardZ.setTargetAtTime(L.fz, now, 0.03);
      lis.upX.setValueAtTime(0, now); lis.upY.setValueAtTime(1, now); lis.upZ.setValueAtTime(0, now);
    } else {
      lis.setPosition(L.x, L.y, L.z);
      lis.setOrientation(L.fx, 0, L.fz, 0, 1, 0);
    }

    const field = st.field;
    const bed = 0.35 + 0.65 * field;
    // Up in the planning view the ground sounds thin out, but never vanish.
    const high = clamp((L.y - 3) / 120, 0, 0.7);

    // ------------------------------------------------------------------ wind
    this.gustBoost *= Math.exp(-dt / 2.5);
    this.wind += (clamp(st.wind, 0, 1.4) + this.gustBoost - this.wind) * Math.min(1, dt * 0.8);
    const w = this.wind * (0.85 + 0.15 * Math.sin(now * 0.37) * Math.sin(now * 0.13 + 1));
    setParam(this.windLow.gain.gain, (0.035 + 0.13 * w) * bed, now, 0.4);
    setParam(this.windLowFilter.frequency, 180 + 160 * w, now, 0.4);
    const leaf = (0.014 + 0.14 * Math.pow(w, 1.4)) * bed;
    setParam(this.leavesL.gain.gain, leaf * (0.8 + 0.2 * Math.sin(now * 0.29)), now, 0.3);
    setParam(this.leavesR.gain.gain, leaf * (0.8 + 0.2 * Math.sin(now * 0.23 + 2)), now, 0.3);
    this.leafFilters.forEach((f, i) => setParam(f.frequency, 1300 + 1300 * w + i * 200, now, 0.4));
    // Poplar leaves flutter on their flat stalks: a quick, uneven shimmer.
    this.flutter += (R() - this.flutter) * Math.min(1, dt * 6);
    setParam(this.poplar.gain.gain, 0.035 * w * (0.4 + this.flutter) * bed, now, 0.06);
    setParam(this.poplarPan.pan, 0.5 * Math.sin(now * 0.05), now, 0.5);

    // ------------------------------------------------------------------ night creatures
    const chorus = Math.max(st.dawn, (1 - st.night) * 0.35);
    const crick = st.night * (1 - st.dawn * 0.85) * (1 - Math.min(0.6, this.wind * 0.45)) * bed;
    setParam(this.trill.gain.gain, 0.014 * crick * (1 - high * 0.5), now, 0.8);
    for (const c of this.crickets) c.spot.place(L, L.x + c.off[0], 0.1, L.z + c.off[1], 0.05 * c.level * crick, 6, 0.15, now, 0.3);
    setParam(this.front.gain.gain, 0.05 * st.night * bed, now, 1);
    setParam(this.water.gain.gain, 0.05 * st.water * bed, now, 0.5);

    // ------------------------------------------------------------------ inflators and compressor
    const byDistance = (xs: SoundSource[]) => xs.map((s) => ({ s, d: Math.hypot(s.x - L.x, s.z - L.z) })).sort((a, b) => a.d - b.d);
    const hissing = byDistance(st.hiss);
    this.hiss.forEach((sp, i) => {
      const h = hissing[i];
      if (h) sp.place(L, h.s.x, 0.6, h.s.z, 0.05 * (h.s.gain ?? 1) * field, 2.5, 0.2, now);
      else sp.silence(now, 0.15);
    });
    if (hissing.length) {
      const h = hissing[0].s;
      this.comp.place(L, h.x + 3, 0.5, h.z - 2, 0.06 * field, 4, 0.25, now);
      this.creakTimer -= dt;
      if (this.creakTimer <= 0 && hissing[0].d < 30) {
        this.creakTimer = rand(0.8, 3);
        const o = this.oneShot(h.x, 0.8, h.z, 0.5 * field, 2.5, 0.2);
        o.done(F.creak(this.kit, o.input, now + 0.02) + 0.1);
      }
    } else this.comp.silence(now, 0.6);

    // ------------------------------------------------------------------ bulldozer
    const dz = st.dozer;
    const speed = dz.running ? Math.abs(dz.speed ?? 1.5) : 0;
    if (dz.running) this.dozerIdle = 25; else this.dozerIdle = Math.max(0, this.dozerIdle - dt);
    const engineOn = dz.running ? 1 : this.dozerIdle > 0 ? 0.55 : 0;
    const load = clamp(speed / 3, 0, 1);
    setParam(this.dozerEngine.playbackRate, dz.running ? 0.92 + 0.3 * load : 0.72, now, 0.6);
    this.dozer.place(L, dz.x, 1.5, dz.z, 0.32 * engineOn * (dz.mounted ? 0.85 : 1), 5, 0.3, now, 0.08);
    setParam(this.dozerWhineGain.gain, 0.05 * load, now, 0.3);
    setParam(this.dozerWhine.frequency, 260 + 220 * load, now, 0.3);
    setParam(this.dozerSqueal.gain, 0.05 * load * (0.5 + 0.5 * Math.sin(now * 0.9) ** 2), now, 0.2);
    if (speed > 0.15) {
      this.clankPhase += speed * dt * 4.5;
      while (this.clankPhase >= 1) { this.clankPhase -= 1; F.clank(this.kit, this.dozer.input, now + R() * dt, rand(0.4, 0.8)); }
    }

    // ------------------------------------------------------------------ sound trucks and fires
    const trucks = byDistance(st.trucks);
    this.trucks.forEach((sp, i) => {
      const t = trucks[i];
      if (t) sp.place(L, t.s.x, 2.2, t.s.z, 0.09 * (t.s.gain ?? 1) * field, 22, 0.6, now, 0.1);
      else sp.silence(now, 0.4);
    });
    const fires = byDistance(st.fires);
    this.fires.forEach((sp, i) => {
      const f = fires[i];
      if (f) sp.place(L, f.s.x, 0.3, f.s.z, 0.09 * (f.s.gain ?? 1) * field, 2.5, 0.15, now);
      else sp.silence(now, 0.3);
    });

    // ------------------------------------------------------------------ plane
    this.updatePlane(now);

    // ------------------------------------------------------------------ events
    if (!this.autoEvents) return;
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = (5 - 4.6 * chorus) * rand(0.5, 1.5);
      if (chorus > 0.12) this.bird(chorus);
    }
    this.owlTimer -= dt;
    if (this.owlTimer <= 0) {
      this.owlTimer = rand(18, 50);
      if (st.night > 0.6 && st.dawn < 0.4) this.owl(field);
    }
    // The guns never stop, but they are a long way off.
    this.gunTimer -= dt;
    if (this.gunTimer <= 0) {
      this.gunTimer = rand(9, 28);
      const bearing = R() * Math.PI * 2;
      const strength = rand(0.4, 1);
      this.onGunFlash?.(bearing, strength);
      // Sound takes its time to arrive: about three seconds for every kilometre.
      this.gunAt(bearing, strength, now + rand(2.5, 6), bed);
    }
  }

  private updatePlane(now: number) {
    const p = this.plane;
    if (!p) return;
    const L = this.L;
    const s = (now - p.tc) * p.speed;
    const x = p.ax + p.dx * s - p.dz * p.off, z = p.az + p.dz * s + p.dx * p.off, y = p.alt;
    const rx = x - L.x, ry = y - L.y, rz = z - L.z;
    const d = Math.hypot(rx, ry, rz);
    // Doppler: the pitch falls as the plane goes over and away.
    const vr = (p.dx * rx + p.dz * rz) * p.speed / d;
    const cents = 1200 * Math.log2(SPEED_OF_SOUND / (SPEED_OF_SOUND + vr));
    setParam(this.planeDetune.offset, cents, now, 0.05);
    const fade = clamp((p.end - now) / 4, 0, 1);
    const buffet = 0.9 + 0.1 * Math.sin(now * 2.3) * Math.sin(now * 0.7);
    setParam(this.planeGain.gain, buffet, now, 0.1);
    this.planeSpot.place(L, x, y, z, 0.55 * fade, 260, 0.35, now, 0.05, clamp(9000 * Math.exp(-d / 500), 500, 9000));
    if (now > p.end) { this.planeSpot.silence(now, 0.5); this.plane = null; }
  }

  // ============================================================================================ public one-shots
  /**
   * The reconnaissance plane passes overhead, closest in `seconds`. Call it as the dawn flight begins so the
   * engines are heard growing before the shutter fires.
   */
  flyover(seconds = 13) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const a = R() * Math.PI * 2;
    this.plane = { tc: now + seconds, ax: this.L.x, az: this.L.z, dx: Math.cos(a), dz: Math.sin(a), off: rand(-180, 180), alt: rand(550, 800), speed: rand(85, 105), end: now + seconds + 26 };
  }

  /** The verdict: a short phrase for a success, a mixed result, or a failure. A number is the deception, 0..1. */
  sting(outcome: Outcome | number) {
    if (!this.ctx) return;
    const o: Outcome = typeof outcome === 'number' ? (outcome >= 0.66 ? 'success' : outcome >= 0.4 ? 'partial' : 'failure') : outcome;
    F.sting(this.kit, this.musicBus, this.ctx.currentTime + 0.05, o);
  }

  /** Footfall on grass, a lane or cobbles. */
  step(surface: 'grass' | 'dirt' | 'stone', running: boolean) {
    if (!this.ctx) return;
    this.stepSide = -this.stepSide;
    F.step(this.kit, this.worldBus, this.ctx.currentTime, surface, running, this.stepSide);
  }

  /** A songbird somewhere in the hedgerows; more and more of them as `dawn` rises. */
  bird(dawn: number) {
    if (!this.ctx) return;
    const kinds: F.Bird[] = dawn < 0.35 ? ['blackbird', 'blackbird', 'robin', 'robin', 'wren'] : ['blackbird', 'robin', 'chaffinch', 'chaffinch', 'wren', 'pigeon', 'crow'];
    const kind = kinds[Math.floor(R() * kinds.length)];
    const far = kind === 'crow' ? [120, 260] : kind === 'pigeon' ? [30, 90] : [12, 70];
    const [x, z] = this.around(far[0], far[1]);
    const o = this.oneShot(x, rand(3, 9), z, (0.5 + 0.5 * dawn) * 0.9, 12, 0.35);
    o.done(F.bird(this.kit, o.input, this.ctx.currentTime + 0.02, kind));
  }

  /** A tawny owl somewhere across the fields. */
  owl(level = 1) {
    if (!this.ctx) return;
    const [x, z] = this.around(70, 190);
    const o = this.oneShot(x, 10, z, 0.9 * level, 40, 0.7);
    o.done(F.owl(this.kit, o.input, this.ctx.currentTime + 0.02));
  }

  /** A gun far off: a thud with a long roll. */
  gun(st: AudioState | null) {
    void st;
    if (!this.ctx) return;
    this.gunAt(R() * Math.PI * 2, rand(0.5, 1), this.ctx.currentTime + 0.02, 1);
  }

  private gunAt(bearing: number, strength: number, t: number, level: number) {
    const L = this.L;
    const o = this.oneShot(L.x + Math.sin(bearing) * 2000, 0, L.z - Math.cos(bearing) * 2000, 0.5 * level, 2000, 0.9, 700);
    F.gun(this.kit, o.input, t, strength);
    o.done(t + 4);
  }

  private desk(fn: (k: F.Kit, d: AudioNode, t: number) => void) {
    if (this.ctx) fn(this.kit, this.uiBus, this.ctx.currentTime);
  }

  click() { this.desk(F.click); }
  deny() { this.desk(F.deny); }
  /** Something set down on the ground. */
  thud() { if (this.ctx) F.thud(this.kit, this.worldBus, this.ctx.currentTime); }
  paper() { this.desk(F.paper); }
  stamp() { this.desk(F.stamp); }
  /** One key of the typewriter. */
  key() { this.desk(F.key); }
  /** The typewriter's end-of-line bell. */
  bell() { this.desk(F.bell); }
  /** The typewriter's carriage return. */
  carriage() { this.desk(F.carriage); }
  /** The grease pencil on the print. */
  pencil(dur = 0.5) { if (this.ctx) F.pencil(this.kit, this.uiBus, this.ctx.currentTime, dur); }
  /** The aerial camera. Brings the plane over if nothing has called flyover(). */
  shutter() {
    if (!this.ctx) return;
    if (!this.plane) this.flyover(0.8);
    F.shutter(this.kit, this.uiBus, this.ctx.currentTime);
  }
  /** A gust coming on. */
  gust(strength: number) {
    if (!this.ctx) return;
    this.gustBoost = Math.max(this.gustBoost, clamp(strength, 0, 1.2) * 0.6);
    F.gust(this.kit, this.ambBus, this.ctx.currentTime, strength);
  }
  /** The hand pump: two strokes. */
  pump() { if (this.ctx) F.pump(this.kit, this.worldBus, this.ctx.currentTime); }
  /** A note coming in on the message pad. */
  note() { this.desk(F.note); }
}
