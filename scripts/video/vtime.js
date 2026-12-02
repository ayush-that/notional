// Injected before the game loads (Page.addScriptToEvaluateOnNewDocument). Runs on real time until the
// recorder calls __vt.enable(); after that performance.now, Date.now, timers, requestAnimationFrame and
// CSS/WAAPI animations only move when __vt.advance(ms) is called, so every frame is rendered at an exact
// time no matter how long the screenshot takes. Math.random is seeded so every run stages the same night.
(() => {
  // No live sound from the tab: the soundtrack is rendered offline (OfflineAudioContext is untouched).
  const A = window.AudioContext;
  if (A && !A.__muted) {
    class Muted extends A { constructor(...a) { super(...a); this.suspend(); } resume() { return Promise.resolve(); } }
    Muted.__muted = true;
    window.AudioContext = window.webkitAudioContext = Muted;
  }
  let seed = 0x9e3779b9;
  Math.random = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const real = {
    now: performance.now.bind(performance), dateNow: Date.now,
    setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window), clearInterval: window.clearInterval.bind(window),
    raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window),
  };
  const V = { on: false, t: 0, dateBase: 0, timers: new Map(), rafs: new Map(), id: 1 << 24, anims: new WeakMap(), real };
  window.__vt = V;
  performance.now = () => (V.on ? V.t : real.now());
  Date.now = () => (V.on ? V.dateBase + V.t : real.dateNow());
  window.setTimeout = (fn, ms = 0, ...args) => {
    if (!V.on) return real.setTimeout(fn, ms, ...args);
    const id = V.id++;
    V.timers.set(id, { at: V.t + Math.max(0, +ms || 0), fn, args, every: 0 });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    if (!V.on) return real.setInterval(fn, ms, ...args);
    const id = V.id++;
    const every = Math.max(1, +ms || 0);
    V.timers.set(id, { at: V.t + every, fn, args, every });
    return id;
  };
  window.clearTimeout = (id) => { if (V.timers.has(id)) V.timers.delete(id); else real.clearTimeout(id); };
  window.clearInterval = (id) => { if (V.timers.has(id)) V.timers.delete(id); else real.clearInterval(id); };
  window.requestAnimationFrame = (cb) => {
    if (!V.on) return real.raf(cb);
    const id = V.id++;
    V.rafs.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => { if (V.rafs.has(id)) V.rafs.delete(id); else real.caf(id); };

  V.enable = () => {
    if (V.on) return;
    V.t = real.now(); V.dateBase = real.dateNow() - V.t; V.on = true;
  };
  const call = (fn, args) => { try { typeof fn === 'function' ? fn(...args) : (0, eval)(fn); } catch (e) { console.error(e); } };
  const microtasks = () => new Promise((r) => real.setTimeout(r, 0));
  /** Moves time on by `ms`, firing timers in order, then one animation frame, then syncing CSS animations. */
  V.advance = async (ms) => {
    const end = V.t + ms;
    for (let guard = 0; guard < 10000; guard++) {
      let next = null, nextId = 0;
      for (const [id, t] of V.timers) if (t.at <= end && (!next || t.at < next.at)) { next = t; nextId = id; }
      if (!next) break;
      V.t = Math.max(V.t, next.at);
      if (next.every) next.at += next.every; else V.timers.delete(nextId);
      call(next.fn, next.args);
      await microtasks();
    }
    V.t = end;
    const cbs = [...V.rafs.values()];
    V.rafs.clear();
    for (const cb of cbs) call(cb, [V.t]);
    await microtasks();
    for (const a of document.getAnimations()) {
      let start = V.anims.get(a);
      if (start === undefined) { start = V.t - (a.currentTime ?? 0); V.anims.set(a, start); }
      if (a.playState !== 'paused') a.pause();
      a.currentTime = V.t - start;
    }
  };
})();
