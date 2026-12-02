// The trailer, shot by shot, run inside the game page (injected by record.mjs after the game is ready).
// Every frame waits for record.mjs to call __rec.step(), which moves virtual time on by one frame (see
// vtime.js), lets the game step and render, and tells record.mjs whether to keep the frame.
// Everything the game says to its sound engine during kept frames is logged, then replayed through a fresh
// AudioEngine in an OfflineAudioContext, so the soundtrack is the game's own sound at the exact frame times.
(() => {
  const N = window.__notional, g = N.game, V = window.__vt;
  const opts = window.__recOpts ?? {};
  const FPS = opts.fps ?? 30;
  const MISSION = opts.mission ?? 1;
  const ONLY = opts.only ? new Set(opts.only) : null;
  const realSleep = (ms) => new Promise((r) => V.real.setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const fade = (t, a, b, c, d) => (t < a ? 0 : t < b ? (t - a) / (b - a) : t < c ? 1 : t < d ? 1 - (t - c) / (d - c) : 0);

  // ------------------------------------------------------------------------------------------ frame clock
  const rec = { frame: 0, done: false, pending: null, waiting: null, capturing: false, shot: '', log: { states: [], triggers: [] }, cam: null, before: null, starts: {} };
  window.__rec = rec;
  rec.fps = FPS;
  const F = (capture = true) => new Promise((resolve) => { rec.pending = { capture, resolve }; });
  const gpu = async () => {
    const dev = g.renderer.backend?.device;
    if (dev) await dev.queue.onSubmittedWorkDone();
    await Promise.race([new Promise((r) => V.real.raf(() => r())), realSleep(40)]);
  };
  // record.mjs may retry a step after a lost debugger connection: the same seq returns the same result.
  rec.step = (seq) => {
    if (seq !== undefined && seq === rec.seq) return rec.stepping;
    rec.seq = seq;
    rec.stepping = stepOnce();
    return rec.stepping;
  };
  rec.rerender = async () => {
    window.dispatchEvent(new Event('resize'));
    g.render();
    await gpu();
    return [innerWidth, innerHeight];
  };
  const stepOnce = async () => {
    const t0 = V.real.now();
    for (;;) {
      if (rec.waiting) { const w = rec.waiting; rec.waiting = null; w(); }
      while (!rec.pending && !rec.done) await realSleep(0);
      if (rec.done) return { done: true, frame: rec.frame };
      const p = rec.pending; rec.pending = null;
      rec.capturing = p.capture;
      rec.before?.();
      await V.advance((1000 / FPS) * (rec.speed ?? 1));
      rec.waiting = p.resolve;
      if (p.capture) {
        await gpu();
        rec.log.states.push(rec.lastState ? JSON.parse(JSON.stringify(rec.lastState)) : null);
        rec.starts[rec.shot] ??= rec.frame;
        const out = { capture: true, frame: rec.frame, shot: rec.shot, size: [innerWidth, innerHeight] };
        rec.frame++;
        return out;
      }
      if (V.real.now() - t0 > 15000) return { capture: false, frame: rec.frame };
    }
  };
  const now = () => rec.frame / FPS;
  const trigger = (name, ...args) => rec.log.triggers.push([rec.frame, name, args]);

  // ----------------------------------------------------------------------------------- sound log hooks
  // Trailer-only exposure lift: the night reads on a phone screen without touching the game's look.
  const skyUpdate = g.sky.update.bind(g.sky);
  g.sky.update = (...a) => { const p = skyUpdate(...a); p.exposure *= rec.exposure ?? 1; return p; };

  const A = g.audio;
  const origUpdate = A.update.bind(A);
  A.update = (dt, st) => { rec.lastState = st; return origUpdate(dt, st); };
  for (const name of ['key', 'bell', 'carriage', 'pencil', 'shutter', 'stamp', 'paper', 'note', 'click', 'thud', 'pump', 'owl', 'gun', 'bird', 'gust', 'flyover', 'sting']) {
    if (typeof A[name] !== 'function') continue;
    const orig = A[name].bind(A);
    A[name] = (...args) => { if (rec.capturing) trigger(name, ...args.map((a) => (a && typeof a === 'object' ? null : a))); return orig(...args); };
  }

  // ------------------------------------------------------------------------------------------- overlay
  const css = `
  #trailer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: 'Jost', sans-serif; color: #ece6d6; }
  #trailer .black { position: absolute; inset: 0; background: #050608; opacity: 0; }
  #trailer .card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 26px; }
  #trailer .title { font-weight: 400; font-size: 132px; letter-spacing: 0.32em; margin-right: -0.32em; line-height: 1; }
  #trailer .line { font-family: 'Courier Prime', monospace; font-size: 58px; letter-spacing: 0.02em; white-space: pre; }
  #trailer .sub { font-family: 'Courier Prime', monospace; font-size: 36px; color: rgba(236, 230, 214, 0.72); white-space: pre; }
  #trailer .small { font-family: 'Jost', sans-serif; font-weight: 400; font-size: 24px; letter-spacing: 0.42em; margin-right: -0.42em; color: rgba(236, 230, 214, 0.7); text-transform: uppercase; }
  #trailer .caption { position: absolute; left: 0; right: 0; bottom: 92px; text-align: center; font-family: 'Courier Prime', monospace; font-size: 36px; letter-spacing: 0.2em; margin-right: -0.2em; text-transform: uppercase; text-shadow: 0 2px 10px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.9); white-space: pre; }
  #trailer .watchbox { position: absolute; left: 1080px; top: 330px; width: 300px; opacity: 0; filter: drop-shadow(0 10px 30px rgba(0,0,0,0.6)); }
  #trailer .watchbox .watch { position: static !important; width: 300px !important; height: auto !important; transform: none !important; }
  #trailer .watchbox svg { width: 300px; height: auto; }
  #trailer .grain { position: absolute; inset: 0; opacity: 0; }
  body.rec-nocursor, body.rec-nocursor * { cursor: none !important; }
  `;
  const style = document.createElement('style'); style.textContent = css; document.head.append(style);
  document.body.classList.add('rec-nocursor');
  const root = document.createElement('div'); root.id = 'trailer';
  root.innerHTML = '<div class="black"></div><div class="card"></div><div class="caption"></div><div class="watchbox"></div>';
  document.body.append(root);
  const black = root.querySelector('.black'), card = root.querySelector('.card'), caption = root.querySelector('.caption'), watchbox = root.querySelector('.watchbox');
  const setBlack = (v) => { black.style.opacity = String(clamp(v, 0, 1)); };
  const clearText = () => { card.replaceChildren(); caption.textContent = ''; caption.style.opacity = '1'; };

  /** Types `text` into `node` over the frames, with the game's typewriter key on each letter. */
  function typer(node, text, start, cps = 26, sound = true) {
    let shown = -1;
    return (t) => {
      const n = clamp(Math.floor((t - start) * cps), 0, text.length);
      if (n !== shown) {
        if (sound && n > shown && shown >= 0) for (let i = shown; i < n; i++) if (text[i] !== ' ') trigger('key');
        shown = n;
        node.textContent = text.slice(0, n);
      }
    };
  }

  // -------------------------------------------------------------------------------------------- camera
  const P = g.player;
  P.apply = (cam) => {
    const c = rec.cam;
    if (!c) return;
    const [x, y, z] = c.pos, [tx, ty, tz] = c.target;
    cam.position.set(x, g.world.heightAt(x, z) + y, z);
    cam.up.set(0, 1, 0);
    cam.lookAt(tx, g.world.heightAt(tx, tz) + ty, tz);
    cam.fov = c.fov ?? 50;
    cam.updateProjectionMatrix();
    P.x = x; P.z = z; P.top.x = c.focus ? c.focus[0] : x; P.top.z = c.focus ? c.focus[1] : z;
  };
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const dolly = (from, to, fov = [50, 50]) => (t) => ({ pos: lerp3(from.pos, to.pos, ease(t)), target: lerp3(from.target, to.target, ease(t)), fov: lerp(fov[0], fov[1], ease(t)) });

  async function shot(name, seconds, perFrame) {
    rec.shot = name;
    const n = Math.round(seconds * FPS);
    for (let i = 0; i < n; i++) {
      perFrame(i / FPS, i / Math.max(1, n - 1));
      await F(true);
    }
  }
  const settle = async (frames = 10) => { for (let i = 0; i < frames; i++) await F(false); };
  const waitFor = async (test, frames = 900) => { for (let i = 0; i < frames && !test(); i++) await F(false); };

  // ----------------------------------------------------------------------------------------- the night
  const L = () => g.mission.layout;
  const ofType = (t) => g.night.placed.filter((p) => p.type === t);
  const around = (p, dist, angle, h) => [p.x + Math.sin(angle) * dist, h, p.z + Math.cos(angle) * dist];
  /** The angle from which a camera `dist` away sees `p` with no building or tree in the way. */
  function clearAngle(p, dist, prefer = 0) {
    const W = g.world.layout;
    let best = prefer, bestScore = -Infinity;
    for (let i = 0; i < 48; i++) {
      const a = prefer + (i / 48) * Math.PI * 2;
      let score = -Math.abs(Math.atan2(Math.sin(a - prefer), Math.cos(a - prefer))) * 2;
      for (let k = 0; k <= 12; k++) {
        const t = k / 12, x = p.x + Math.sin(a) * dist * t, z = p.z + Math.cos(a) * dist * t;
        for (const b of W.buildings) { const r = Math.max(b.w ?? 10, b.d ?? 10) * 0.75 + 4; if ((b.x - x) ** 2 + (b.z - z) ** 2 < r * r) score -= 30; }
        if (t > 0.15) for (const tr of W.trees) if ((tr.x - x) ** 2 + (tr.z - z) ** 2 < 16) score -= 6;
      }
      if (W.river) for (const [rx, rz] of W.river.pts) { const x = p.x + Math.sin(a) * dist, z = p.z + Math.cos(a) * dist; if ((rx - x) ** 2 + (rz - z) ** 2 < (W.river.half + 6) ** 2) score -= 40; }
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  async function stage() {
    g.save.lessonDone = true; g.save.seenHelp = true;
    g.hud = false; g.ui.setVisible(false);
    g.loadMission(MISSION);
    g.beginNight();
    g.lesson.stop(false);
    g.ui.hideAll?.();
    P.mode = 'fp'; P.frozen = true;
    g.input.unlock?.();
    const staged = g.solve('good');
    g.fastForward(150);
    // Fires, a washing line and a fuel dump by the camp, if the solver did not leave any.
    const camp = L().camp;
    const want = { campfire: 3, laundry: 2, fuel: 1, latrine: 1 };
    for (const [type, count] of Object.entries(want)) {
      for (let k = 0, tries = 0; ofType(type).length < count && tries < 60; tries++, k++) {
        const a = k * 2.399, r = 9 + (k % 5) * 3;
        N.place(type, camp.x + Math.sin(a) * r, camp.z + Math.cos(a) * r, a);
      }
    }
    g.fastForward(40);
    rec.staged = staged;
    return staged;
  }

  /** Bring a vehicle down to a flat heap and have the nearest squad lift it on cue. */
  function heap(p) {
    const n = g.night;
    const sq = n.squads[0];
    p.inflate = 0.03; p.status = 'inflating'; p.pressure = 1;
    const job = { kind: 'inflate', target: p, progress: 0, minutes: 30 };
    sq.job = job; sq.state = 'working'; sq.x = p.x; sq.z = p.z; p.squad = sq.id;
    n.arrangeWorkers(sq, p, 'inflate');
    for (const m of sq.men) { m.x = m.tx; m.z = m.tz; m.yaw = m.tyaw; m.pose = 'lift'; }
    return job;
  }

  // ----------------------------------------------------------------------------------------- the shots
  const shots = [];
  const add = (name, fn) => shots.push({ name, fn });

  // Night shots get a trailer-only exposure lift; the story runs from full night through the blue hour to a
  // golden dawn. Each shot may name the x centre the square cut should keep (rec.focus).
  rec.focus = {};
  const NIGHT = 1.85;
  const nearest = (list, o) => list.slice().sort((p, q) => Math.hypot(p.x - o.x, p.z - o.z) - Math.hypot(q.x - o.x, q.z - o.z));
  const caption1 = (text, t, dur) => { caption.textContent = text; caption.style.opacity = String(fade(t, 0.35, 0.85, dur - 0.7, dur - 0.15)); };

  add('cold', async () => {
    const f = ofType('campfire')[0] ?? L().camp;
    const ang = clearAngle(f, 9, 1.5);
    N.setClock(g.mission.start + 150);
    rec.exposure = NIGHT;
    const cam = dolly({ pos: around(f, 10.5, ang - 0.08, 1.7), target: [f.x, 1.0, f.z] }, { pos: around(f, 8.6, ang + 0.05, 1.55), target: [f.x, 0.8, f.z] }, [43, 42]);
    const lower = document.createElement('div'); lower.className = 'caption'; caption.replaceWith(lower);
    lower.style.textAlign = 'center';
    const text = 'NORMANDY  ·  AUGUST 1944';
    const type = typer(lower, text, 1.4, 22);
    await shot('cold', 4.6, (t, u) => {
      rec.cam = cam(u);
      setBlack(1 - ease(t / 1.2));
      type(t);
      lower.style.opacity = String(1 - ease((t - 3.9) / 0.6));
    });
    lower.replaceWith(caption);
  });

  add('title', async () => {
    clearText();
    const h = document.createElement('div'); h.className = 'title'; h.textContent = 'NOTIONAL';
    card.append(h);
    let stamped = false;
    await shot('title', 2.6, (t) => {
      setBlack(1);
      if (!stamped && t >= 0.25) { stamped = true; trigger('stamp'); }
      h.style.opacity = String(ease((t - 0.25) / 0.6) * (1 - ease((t - 2.1) / 0.5)));
      h.style.letterSpacing = `${lerp(0.36, 0.32, ease(t / 2.6))}em`;
    });
    clearText();
  });

  add('ghost', async () => {
    clearText();
    const a = document.createElement('div'); a.className = 'line';
    const b = document.createElement('div'); b.className = 'sub';
    card.append(a, b);
    const ta = typer(a, 'The Ghost Army.', 0.2, 24);
    const tb = typer(b, 'Rubber tanks. Fake tracks. One night.', 1.1, 32);
    await shot('ghost', 3.3, (t) => {
      setBlack(1);
      ta(t); tb(t);
      card.style.opacity = String(1 - ease((t - 2.8) / 0.5));
    });
    card.style.opacity = '1';
    clearText();
  });

  add('inflate', async () => {
    const s = nearest(ofType('sherman'), L().camp)[0];
    const job = heap(s);
    await settle(4);
    const yaw = s.rot ?? 0;
    const side = clearAngle(s, 12, yaw + Math.PI / 2 + 0.55);
    const a = around(s, 10.5, side, 1.2), b = around(s, 8.2, side + 0.14, 1.5);
    N.setClock(g.mission.start + 150);
    rec.exposure = NIGHT * 1.05;
    const cam = dolly({ pos: a, target: [s.x, 0.8, s.z] }, { pos: b, target: [s.x, 1.3, s.z] }, [42, 40]);
    rec.before = () => { job.progress = clamp(job.progress, 0, job.minutes); };
    await shot('inflate', 5.0, (t, u) => {
      rec.cam = cam(u);
      setBlack(1 - ease(t / 0.3));
      job.progress = job.minutes * ease(clamp((t - 0.2) / 4.0, 0, 1)) * 0.995;
      caption1('Inflate the tanks', t, 5.0);
    });
    rec.before = null;
    job.progress = job.minutes;
    await settle(2);
  });

  add('dozer', async () => {
    const n = g.night, d = n.dozer, W = g.world.layout;
    // A fresh tank out in an open field, well off the road, so the machine has a long cut to make.
    const ph = L().photo;
    let spot = null;
    for (let k = 0; k < 400 && !spot; k++) {
      const a = k * 2.399, r = 20 + (k % 23) * 4.5;
      const x = ph.x + Math.sin(a) * r, z = ph.z + Math.cos(a) * r;
      const road = W.distanceToRoad(x, z).d;
      if (road < 30 || road > 55) continue;
      if (n.placed.some((p) => Math.hypot(p.x - x, p.z - z) < 22)) continue;
      if (n.trails.some((tr) => (tr.points ?? tr.pts ?? []).some?.((q) => Math.hypot((q.x ?? q[0]) - x, (q.z ?? q[1]) - z) < 12))) continue;
      if (W.trees.some((tr) => Math.hypot(tr.x - x, tr.z - z) < 10)) continue;
      const free = ofType('sherman').find((p) => p.squad == null);
      if (free) N.remove(free.id);
      const id = N.place('sherman', x, z, a);
      if (typeof id === 'number') spot = n.byId(id);
    }
    const target = spot;
    target.inflate = 1; target.status = 'up'; target.pressure = 1;
    n.jobs = n.jobs.filter((j) => j.target !== target);
    for (const sq of n.squads) if (sq.job?.target === target) { sq.job = null; sq.state = 'camp'; }
    n.orderTracks(target.id);
    const m0 = g.clock.minutes;
    for (let i = 0; i < 1600 && !(d.target === target && d.leg === 'out' && !W.isHard(d.x, d.z) && Math.hypot(d.x - target.x, d.z - target.z) < 34); i++) { g.fastForward(0.1); g.clock.minutes = m0; }
    rec.dozerInfo = { leg: d.leg, dist: Math.hypot(d.x - target.x, d.z - target.z), log: n.dozerLog.slice(-4) };
    await settle(4);
    N.setClock(g.mission.dawn - 125);
    rec.exposure = 1.5;
    g.timeScale = 2.4;
    // From beside the tank, looking back up the cut: the machine comes on, laying its tracks behind it.
    const back = Math.atan2(d.x - target.x, d.z - target.z);
    const camAng = back + 0.75;
    const pos = around(target, 11, camAng, 2.3);
    let lx = null, lz = null;
    await shot('dozer', 4.4, (t, u) => {
      const tx = lerp(d.x, target.x, 0.42), tz = lerp(d.z, target.z, 0.42);
      lx = lx === null ? tx : lerp(lx, tx, 0.1); lz = lz === null ? tz : lerp(lz, tz, 0.1);
      rec.cam = { pos: [pos[0] + Math.sin(camAng + 1.57) * u * 1.5, pos[1], pos[2] + Math.cos(camAng + 1.57) * u * 1.5], target: [lx, 0.9, lz], fov: 46 };
      caption1('Cut the tracks', t, 4.4);
    });
    g.timeScale = 1;
  });

  add('camp', async () => {
    const f = nearest(ofType('campfire'), L().camp)[1] ?? L().camp;
    const ang = clearAngle(f, 9, 1.5 + Math.PI * 0.6);
    N.setClock(g.mission.dawn - 112);
    rec.exposure = 1.45;
    const cam = dolly({ pos: around(f, 10, ang, 1.7), target: [f.x, 1.0, f.z] }, { pos: around(f, 8.5, ang + 0.2, 1.5), target: [f.x, 0.9, f.z] }, [46, 44]);
    await shot('camp', 4.0, (t, u) => {
      rec.cam = cam(u);
      caption1('Light the fires', t, 4.0);
    });
  });

  add('wide', async () => {
    // The whole fake battalion from the camp side, low, with the sun coming up behind it.
    const vs = g.night.placed.filter((p) => p.kind === 'decoy' && p.status === 'up');
    const cx = vs.reduce((a, p) => a + p.x, 0) / Math.max(1, vs.length), cz = vs.reduce((a, p) => a + p.z, 0) / Math.max(1, vs.length);
    const c = { x: cx, z: cz };
    const camp = L().camp;
    const ang = Math.atan2(camp.x - cx, camp.z - cz);
    N.setClock(g.mission.dawn - 55);
    rec.exposure = 1;
    const cam = dolly({ pos: around(c, 120, ang - 0.12, 34), target: [cx, 0, cz] }, { pos: around(c, 100, ang + 0.06, 26), target: [cx, 0, cz] }, [48, 46]);
    await shot('wide', 4.8, (t, u) => {
      rec.cam = cam(u);
      caption1('By dawn, an armoured division', t, 4.8);
    });
  });

  add('dawn', async () => {
    const { Wristwatch } = await import('/src/ui/watch.ts');
    const w = new Wristwatch();
    watchbox.replaceChildren(w.el);
    const b = g.world.layout.bridges?.[0] ?? L().photo;
    rec.exposure = 1;
    const from = g.mission.dawn - 52, to = g.mission.dawn - 30;
    const cam = dolly({ pos: [b.x - 64, 5.2, b.z + 27], target: [b.x, 2.4, b.z] }, { pos: [b.x - 57, 4.6, b.z + 23], target: [b.x, 2, b.z] }, [45, 43]);
    await shot('dawn', 3.6, (t, u) => {
      const m = lerp(from, to, u);
      N.setClock(m);
      w.set(m, g.mission.dawn);
      rec.cam = cam(u);
      watchbox.style.opacity = String(fade(t, 0.3, 0.8, 3.1, 3.6) * 0.97);
    });
    watchbox.replaceChildren();
    // The poster: the first frames of the dawn shot, before the watch comes in.
    rec.posterFrame = rec.starts.dawn + 3;
  });

  add('flight', async () => {
    rec.exposure = 1;
    g.hud = true; g.ui.setVisible(true);
    N.setClock(g.mission.dawn - 20);
    // One tired tank has gone soft in the night: the interpreter circles it, and still believes the rest.
    ofType('sherman').slice(-1).forEach((p) => { p.pressure = 0.25; });
    g.night.update(0.016, 0.01);
    g.endNight();
    g.cine.t = 5.0;
    trigger('flyover', 9);
    await shot('flight', 6.8, () => { setBlack(0); caption.textContent = ''; });
  });

  add('analysis', async () => {
    await waitFor(() => g.phase === 'analysis', 200);
    const scr = document.getElementById('screen-analysis');
    const table = scr?.querySelector('.table');
    if (table) { const r = table.getBoundingClientRect(); rec.focus.analysis = r.left + r.width / 2; }
    await shot('analysis', 7.4, (t, u) => {
      setBlack(t > 6.9 ? (t - 6.9) / 0.5 : 0);
      if (!scr || !table) return;
      const r = table.getBoundingClientRect();
      scr.style.transformOrigin = `${(rec.focus.analysis ?? 960)}px ${r.top + r.height / 2}px`;
      scr.style.transform = `scale(${lerp(1, 1.06, ease(u))})`;
    });
    if (scr) scr.style.transform = '';
  });

  add('verdict', async () => {
    g.enterOutcome();
    await settle(Math.round(1.0 * FPS));
    trigger('sting', g.score >= 50 ? 'success' : g.score >= 35 ? 'partial' : 0.1);
    rec.speed = 3.2;
    const scr = document.getElementById('screen-outcome');
    let zoomFrom = null;
    await shot('verdict', 6.0, (t) => {
      const cap = scr?.querySelector('.caption');
      const shown = cap && cap.style.display !== 'none';
      if (shown && rec.speed > 1) rec.speed = 1;
      if (shown && zoomFrom === null) zoomFrom = t;
      setBlack(t < 0.3 ? 1 - ease(t / 0.3) : t > 5.5 ? (t - 5.5) / 0.5 : 0);
      if (scr && cap && zoomFrom !== null) {
        // Bring the verdict card to the middle of the frame and close in on it.
        scr.style.transform = '';
        const r = cap.getBoundingClientRect();
        const k = ease((t - zoomFrom - 0.4) / 1.3);
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        scr.style.transformOrigin = `${cx}px ${cy}px`;
        scr.style.transform = `translate(${(960 - cx) * k}px, ${(540 - cy) * k}px) scale(${lerp(1, 1.5, k)})`;
      }
    });
    if (scr) scr.style.transform = '';
    rec.speed = 1;
  });

  add('end', async () => {
    clearText();
    g.ui.setVisible(false);
    const h = document.createElement('div'); h.className = 'title'; h.textContent = 'NOTIONAL';
    const a = document.createElement('div'); a.className = 'line'; a.style.fontSize = '40px';
    const b = document.createElement('div'); b.className = 'small'; b.textContent = 'Play free in your browser';
    card.append(h, a, b);
    const ta = typer(a, 'One night to fake an army.', 0.7, 26);
    await shot('end', 4.8, (t) => {
      setBlack(1);
      h.style.opacity = String(ease(t / 0.7));
      ta(t);
      b.style.opacity = String(ease((t - 2.0) / 0.7));
    });
  });

  // ------------------------------------------------------------------------------------------- running
  rec.shots = shots;
  rec.api = { N, g, P, V, L, F, add, shot, settle, waitFor, stage, heap, ofType, around, clearAngle, dolly, lerp, lerp3, ease, clamp, fade, typer, setBlack, clearText, trigger, card, caption, watchbox, black };
  rec.main = async () => {
    try {
      await (rec.stage ?? stage)();
      await settle(30);
      for (const s of rec.shots) {
        if (ONLY && !ONLY.has(s.name)) continue;
        await s.fn();
      }
    } catch (e) {
      rec.error = String(e?.stack ?? e);
      console.error(e);
    }
    rec.done = true;
  };
  rec.info = () => ({ focus: rec.focus, dozer: rec.dozerInfo, scout: rec.scout, posterFrame: rec.posterFrame, starts: rec.starts, frames: rec.frame, fps: FPS, score: g.score, summary: g.summary?.(), staged: rec.staged, triggers: rec.log.triggers.length, error: rec.error });

  // ----------------------------------------------------------------------------------- the soundtrack
  rec.renderAudio = async (tail = 1.5) => {
    const { AudioEngine } = await import('/src/audio/audio.ts');
    const SR = 48000;
    const frames = rec.log.states.length;
    const ctx = new OfflineAudioContext(2, Math.ceil(SR * (frames / FPS + tail)), SR);
    const e = new AudioEngine();
    e.start(ctx);
    e.setVolume?.(0.85);
    const byFrame = new Map();
    for (const [f, name, args] of rec.log.triggers) { if (!byFrame.has(f)) byFrame.set(f, []); byFrame.get(f).push([name, args]); }
    let last = null;
    const tick = (f) => {
      const st = rec.log.states[f] ?? last;
      if (st) { last = st; e.update(1 / FPS, st); }
      for (const [name, args] of byFrame.get(f) ?? []) { try { e[name](...args); } catch (err) { console.warn(name, err); } }
    };
    tick(0);
    for (let f = 1; f < frames + Math.round(tail * FPS) - 1; f++) {
      void ctx.suspend(f / FPS).then(() => { tick(f); void ctx.resume(); });
    }
    const buf = await ctx.startRendering();
    // 16-bit stereo WAV, kept on the page and read back in chunks.
    const n = buf.length, L0 = buf.getChannelData(0), R0 = buf.getChannelData(1);
    const out = new DataView(new ArrayBuffer(44 + n * 4));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, SR, true);
    out.setUint32(28, SR * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L0[i]) || 0, Math.abs(R0[i]) || 0);
    for (let i = 0; i < n; i++) {
      out.setInt16(44 + i * 4, clamp((L0[i] || 0), -1, 1) * 32767, true);
      out.setInt16(46 + i * 4, clamp((R0[i] || 0), -1, 1) * 32767, true);
    }
    rec.wav = new Uint8Array(out.buffer);
    return { bytes: rec.wav.length, seconds: n / SR, peak };
  };
  rec.wavChunk = (i, size = 1 << 20) => {
    const part = rec.wav.subarray(i * size, (i + 1) * size);
    let s = '';
    for (let k = 0; k < part.length; k += 0x8000) s += String.fromCharCode.apply(null, part.subarray(k, k + 0x8000));
    return btoa(s);
  };
})();
