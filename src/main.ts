// NOTIONAL: start the game and expose the debug hook (window.__notional) that lets the whole thing be
// driven from a script: jump to any phase, put things down, run the clock on, stage a solution, read state.
import { Game, type Phase } from './game';
import { MISSIONS, type ToolId } from './sim/missions';
import { TOOLS } from './sim/tools';
import { solveFollowUp } from './sim/solver';

const game = new Game();
const params = new URLSearchParams(location.search);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(test: () => boolean, timeout = 30000): Promise<boolean> {
  const t0 = performance.now();
  while (!test()) {
    if (performance.now() - t0 > timeout) return false;
    await wait(100);
  }
  return true;
}

const hook = {
  ready: false,
  game,
  stats: () => game.stats(),
  assets: () => ({ listed: game.assets.manifest.assets.map((a) => a.id), failed: game.assets.failed }),
  animations: (id: string) => game.assets.animations(id).map((c) => c.name),
  get bootMs() { return game.bootMs; },

  /** Jumps to a phase. `mission` loads that mission first. */
  async phase(name: Phase, mission?: number) {
    if (mission !== undefined && mission !== game.missionIndex) game.loadMission(mission);
    switch (name) {
      case 'title': game.enterTitle(); break;
      case 'briefing': game.enterBriefing(); break;
      case 'night': game.beginNight(); break;
      case 'dawn': if (game.phase !== 'night') game.beginNight(); game.endNight(); break;
      case 'analysis':
        if (game.phase !== 'dawn') { if (game.phase !== 'night') game.beginNight(); game.endNight(); }
        game.skipDawn();
        await until(() => game.phase === 'analysis');
        break;
      case 'outcome': if (game.phase !== 'analysis') await hook.phase('analysis'); game.enterOutcome(); break;
      case 'debrief': if (game.phase !== 'outcome') await hook.phase('outcome'); game.enterDebrief(); break;
    }
    return game.phase;
  },

  mission: (i: number) => { game.loadMission(i); game.enterBriefing(); },
  startNight: () => game.beginNight(),
  endNight: () => game.endNight(),
  skipDawn: () => game.skipDawn(),

  /** Puts a tool down. Returns the id of the thing placed, or null with the reason. */
  place(type: ToolId, x: number, z: number, rot = 0) {
    const p = game.night.place(type, x, z, rot);
    return p ? p.id : game.night.canPlace(type, x, z, rot).reason;
  },
  places: () => game.night.placed.map((p) => ({ id: p.id, type: p.type, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, rot: Math.round(p.rot * 100) / 100, status: p.status, inflate: Math.round(p.inflate * 100) / 100, pressure: Math.round(p.pressure * 100) / 100, netted: p.netted, netOff: p.netOff, found: p.found })),
  remove: (id: number) => { const p = game.night.byId(id); if (p) game.night.remove(p); },
  orderTracks: (id: number) => game.night.orderTracks(id),
  orderTracksAll: () => game.night.orderTracksAll(),
  orderNet: (id: number) => game.night.orderNet(id),
  orderPump: (id: number) => game.night.orderPump(id),
  setTool: (t: ToolId | null) => game.setTool(t),
  /** Starts (or stops, with false) the first-night lesson. */
  lesson: (on = true, step = 0) => { if (on) game.lesson.start(step); else game.lesson.stop(false); },
  inventory: () => ({ ...game.night.inventory }),

  setClock: (minutes: number) => { game.clock.minutes = minutes; },
  fastForward: (minutes: number) => game.fastForward(minutes),
  /** Stages a solution for the claim, runs the night to dawn and returns when the debrief is up. */
  async solve(quality: 'good' | 'sloppy' = 'good', mission?: number) {
    if (mission !== undefined) game.loadMission(mission);
    game.beginNight();
    const staged = game.solve(quality);
    game.fastForward(120);
    const followUp = solveFollowUp(game.night, quality);
    game.fastForward(game.mission.dawn - game.clock.minutes);
    game.endNight();
    game.skipDawn();
    await until(() => game.phase === 'analysis');
    await wait(400);
    const summary = game.summary();
    game.enterOutcome();
    await wait(400);
    game.enterDebrief();
    return { staged, followUp, summary, score: game.score };
  },

  state() {
    const n = game.night;
    return {
      ...game.stats(),
      inventory: { ...n.inventory },
      placed: n.placed.length,
      up: n.placed.filter((p) => p.status === 'up').length,
      trails: n.trails.length,
      temperature: Math.round(n.temperature * 10) / 10,
      gust: Math.round(n.gust * 100) / 100,
      farmer: n.farmer.state, patrol: n.patrol.state,
      dozer: { x: Math.round(n.dozer.x), z: Math.round(n.dozer.z), state: n.dozer.state, queue: n.dozer.queue.length },
      messages: n.messages.slice(-6).map((m) => `${String(Math.floor((m.at % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(m.at % 60)).padStart(2, '0')} ${m.text}`),
    };
  },
  summary: () => game.summary(),
  missions: () => MISSIONS.map((m, i) => ({ index: i, id: m.id, operation: m.operation, tools: m.tools, claim: m.claim })),
  tools: () => TOOLS,

  view: (mode: 'fp' | 'top') => { game.player.mode = mode; },
  freeze: (v = true) => { game.player.frozen = v; },
  teleport(x: number, z: number, yaw?: number, pitch?: number) {
    const p = game.player;
    p.x = x; p.z = z; p.top.x = x; p.top.z = z;
    if (yaw !== undefined) p.yaw = yaw;
    if (pitch !== undefined) p.pitch = pitch;
    game.world.setFocus(x, z, game.player.mode === 'top');
    game.world.settle();
  },
  lookAt(x: number, z: number, y = 1.5) {
    const p = game.player;
    const dx = x - p.x, dz = z - p.z;
    p.yaw = Math.atan2(dx, dz);
    p.pitch = Math.atan2(y - 1.7, Math.hypot(dx, dz));
  },
  top(x: number, z: number, height?: number) { const p = game.player; p.mode = 'top'; p.top.x = x; p.top.z = z; if (height) p.top.height = height; },
  setTimeScale: (s: number) => { game.timeScale = s; },
  pause: (v = true) => { game.paused = v; },
  select: (id: number) => { game.selected = game.night.byId(id) ?? null; },
};

(window as any).__notional = hook;

const loading = document.getElementById('loading');
const bar = loading?.querySelector('i');
game.onProgress = (f) => { if (bar) bar.style.width = `${Math.round(f * 100)}%`; };

game.init().then(() => {
  hook.ready = true;
  loading?.classList.add('done');
  setTimeout(() => loading?.remove(), 700);
  if (params.has('phase')) void hook.phase(params.get('phase') as Phase, params.has('mission') ? Number(params.get('mission')) : undefined);
}).catch((error) => {
  loading?.remove();
  console.error(error);
  (window as any).__notionalError = String(error?.stack ?? error);
  const box = document.createElement('div');
  box.id = 'failure';
  box.innerHTML = '<h1>NOTIONAL could not start</h1><p></p>';
  box.querySelector('p')!.textContent = `${error.message}. A current Chrome, Edge or Safari with WebGPU (or WebGL2) is needed.`;
  document.body.appendChild(box);
});
