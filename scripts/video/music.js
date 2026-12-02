// A quiet score for the trailer, synthesised offline in the page (record.mjs evaluates this after the frames).
// D minor strings, a plucked ostinato under the night montage, held tension under the recon flight, and a
// turn to D major on the verdict, the same key as the game's own success sting. Cues come from the shot
// start frames, so the score follows any re-cut. Kept in its own WAV so edit.sh can set its level.
(() => {
  const R = window.__rec;
  R.renderMusic = async (tail = 1.5) => {
    const FPS = R.fps ?? 30;
    const SR = 48000;
    const total = R.frame / FPS + tail;
    const ctx = new OfflineAudioContext(2, Math.ceil(SR * total), SR);
    const at = (name, fallback) => (R.starts[name] ?? fallback * FPS) / FPS;
    const midi = (m) => 440 * 2 ** ((m - 69) / 12);

    // Room: a generated stereo hall, mostly wet on the pads.
    const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
    const hall = ctx.createConvolver();
    const len = Math.floor(SR * 4.2), ir = ctx.createBuffer(2, len, SR);
    let s = 12345;
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff * 2 - 1; };
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = rnd() * Math.exp(-i / (SR * 1.1)) * (i < SR * 0.02 ? i / (SR * 0.02) : 1); }
    hall.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.42; hall.connect(wet); wet.connect(out);
    const bus = (dry = 0.7, send = 1) => { const g = ctx.createGain(); const d = ctx.createGain(); d.gain.value = dry; const w = ctx.createGain(); w.gain.value = send; g.connect(d); d.connect(out); g.connect(w); w.connect(hall); return g; };
    const strings = bus(0.55, 1), pluck = bus(0.8, 0.5), low = bus(0.9, 0.25), bells = bus(0.5, 1);

    /** A bowed chord: three detuned saws per note through a soft low-pass, slow in and slow out. */
    const chord = (notes, t0, t1, gain = 0.05, cutoff = 1100, attack = 1.6, release = 2.2) => {
      t0 = Math.max(0, t0); if (t1 <= t0) return;
      for (const m of notes) {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.4;
        const env = ctx.createGain(); env.gain.value = 0;
        env.gain.setValueAtTime(0, t0);
        env.gain.linearRampToValueAtTime(gain, t0 + attack);
        env.gain.setValueAtTime(gain, Math.max(t0 + attack, t1));
        env.gain.linearRampToValueAtTime(0, Math.max(t0 + attack, t1) + release);
        lp.connect(env); env.connect(strings);
        for (const cents of [-8, 0, 7]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(m); o.detune.value = cents;
          const vib = ctx.createOscillator(); vib.frequency.value = 4.6 + cents * 0.03; const vg = ctx.createGain(); vg.gain.value = 3; vib.connect(vg); vg.connect(o.detune);
          o.connect(lp); o.start(t0); vib.start(t0); o.stop(t1 + release + 0.1); vib.stop(t1 + release + 0.1);
        }
      }
    };
    const note = (m, t, dur = 0.5, gain = 0.06, type = 'triangle', dest = pluck, cutoff = 1800) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = midi(m);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
      const env = ctx.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(gain, t + 0.006); env.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      o.connect(lp); lp.connect(env); env.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    };
    const bell = (m, t, gain = 0.03) => { note(m, t, 3.2, gain, 'sine', bells, 8000); note(m + 19.02, t, 1.0, gain * 0.25, 'sine', bells, 8000); note(m + 29.2, t, 0.5, gain * 0.1, 'sine', bells, 8000); };
    /** A soft timpani: a falling sine and a puff of low noise. */
    const boom = (t, gain = 0.32) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(41, t + 0.6);
      const env = ctx.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(gain, t + 0.01); env.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
      o.connect(env); env.connect(low); o.start(t); o.stop(t + 2.3);
      const nb = ctx.createBuffer(1, SR, SR), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = rnd();
      const n = ctx.createBufferSource(); n.buffer = nb; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
      const ne = ctx.createGain(); ne.gain.setValueAtTime(gain * 0.5, t); ne.gain.exponentialRampToValueAtTime(0.0005, t + 0.5);
      n.connect(lp); lp.connect(ne); ne.connect(low); n.start(t); n.stop(t + 0.6);
    };
    const drone = (m, t0, t1, gain = 0.07) => {
      t0 = Math.max(0, t0); if (t1 <= t0) return;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = midi(m);
      const env = ctx.createGain(); env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(gain, t0 + 2.5); env.gain.setValueAtTime(gain, t1); env.gain.linearRampToValueAtTime(0, t1 + 2.5);
      o.connect(env); env.connect(low); o.start(t0); o.stop(t1 + 2.6);
    };

    const tTitle = at('title', 4.5), tGhost = at('ghost', 7), tMont = at('inflate', 10), tDawn = at('dawn', 30), tFlight = at('flight', 36);
    const tAnal = at('analysis', 43), tVerdict = at('verdict', 49), tEnd = at('end', 54), tStop = R.frame / FPS;

    // Cold open: a low D and a thin, high string, very quiet.
    drone(38, 0, tMont + 1, 0.06);
    chord([62, 69], 0.8, tTitle, 0.022, 900, 3.0);
    // Title and the Ghost Army card.
    boom(tTitle + 0.35, 0.3);
    chord([50, 57, 62, 65], tTitle + 0.3, tGhost, 0.034, 1000, 1.2);
    chord([46, 53, 62, 65], tGhost, tMont, 0.034, 1000, 1.0);
    // The night's work: i - VI - III - VII, a plucked figure under it, each chord on a shot.
    const prog = [[50, 57, 62, 65], [46, 53, 62, 65], [41, 53, 60, 69], [48, 55, 64, 67]];
    const roots = [[62, 65, 69, 74], [58, 62, 65, 70], [60, 65, 69, 72], [60, 64, 67, 72]];
    const montEnd = tDawn;
    const span = (montEnd - tMont) / Math.max(1, Math.round((montEnd - tMont) / 2.6));
    for (let k = 0, t = tMont; t < montEnd - 0.2; k++, t += span) {
      chord(prog[k % 4], t, Math.min(t + span, montEnd), 0.03 + Math.min(0.012, k * 0.0015), 1100 + k * 60, 0.5, 1.4);
      const fig = roots[k % 4];
      for (let i = 0, step = span / 8; i < 8; i++) note(fig[[0, 2, 1, 3, 0, 2, 1, 2][i]], t + i * step, 0.45, 0.028 + (i === 0 ? 0.012 : 0));
      if (k % 2 === 0) boom(t, 0.12);
    }
    // Dawn: the light comes up, F major opening out.
    chord([41, 53, 60, 65, 69], tDawn, tFlight, 0.036, 1500, 1.0, 1.8);
    bell(81, tDawn + 0.2, 0.02);
    // The plane: a held, uneasy cluster underneath the engines.
    chord([43, 50, 55, 58], tFlight, tAnal, 0.022, 700, 1.5, 1.5);
    drone(31, tFlight, tAnal, 0.05);
    // The light table: quiet D minor and a ticking high note.
    chord([50, 57, 62, 65], tAnal, tVerdict, 0.022, 800, 1.0, 1.0);
    for (let t = tAnal + 0.5; t < tVerdict - 0.3; t += 0.75) note(74, t, 0.3, 0.012, 'sine', pluck, 3000);
    // The verdict: D major, and it carries the end card.
    boom(tVerdict, 0.26);
    chord([38, 50, 57, 62, 66, 69], tVerdict, tStop - 1.2, 0.034, 1300, 1.4, 2.4);
    bell(78, tVerdict + 0.1, 0.02);
    bell(81, tEnd + 0.9, 0.024);
    drone(38, tVerdict, tStop - 1.5, 0.05);

    const buf = await ctx.startRendering();
    const n = buf.length, L0 = buf.getChannelData(0), R0 = buf.getChannelData(1);
    const view = new DataView(new ArrayBuffer(44 + n * 4));
    const w = (o, str) => { for (let i = 0; i < str.length; i++) view.setUint8(o + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, SR, true);
    view.setUint32(28, SR * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); w(36, 'data'); view.setUint32(40, n * 4, true);
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L0[i]), Math.abs(R0[i]));
    const k = peak > 0.89 ? 0.89 / peak : 1;
    for (let i = 0; i < n; i++) {
      view.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L0[i] * k)) * 32767, true);
      view.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R0[i] * k)) * 32767, true);
    }
    R.wav = new Uint8Array(view.buffer);
    return { bytes: R.wav.length, seconds: n / SR, peak };
  };
})();
