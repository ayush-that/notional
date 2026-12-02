// Records the NOTIONAL trailer from the real game in a private headless Chrome, frame by frame.
//   node scripts/video/record.mjs [--fps 30] [--mission 1] [--only cold,title] [--every 1] [--url http://127.0.0.1:5190/]
// Frames go to /tmp/notional-trailer/frames/%05d.jpg, the game's own sound (rendered offline) to
// /tmp/notional-trailer/audio.wav, and a summary to /tmp/notional-trailer/info.json. Starts a Vite dev
// server on port 5190 if nothing answers there. Live audio in the tab is muted (see vtime.js).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTab } from './chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const fps = Number(arg('fps', 30));
const mission = Number(arg('mission', 1));
const every = Number(arg('every', 1));
const only = arg('only', '') ? arg('only').split(',') : null;
const url = arg('url', 'http://127.0.0.1:5190/');
const out = arg('out', '/tmp/notional-trailer');
const extra = arg('extra', '');
const noaudio = process.argv.includes('--noaudio');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function up() { try { return (await fetch(url)).ok; } catch { return false; } }
let vite = null;
if (!(await up())) {
  const port = new URL(url).port || '5190';
  vite = spawn('npx', ['vite', '--port', port, '--strictPort'], { cwd: repo, stdio: 'ignore', detached: true });
  for (let i = 0; i < 60 && !(await up()); i++) await sleep(500);
  if (!(await up())) throw new Error(`dev server did not come up at ${url}`);
}

fs.rmSync(path.join(out, 'frames'), { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'frames'), { recursive: true });

const W = 1920, H = 1080;
const tab = await openTab({ width: W, height: H });
const metrics = () => tab.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const log = (...a) => console.log(`[record ${new Date().toISOString().slice(11, 19)}]`, ...a);
let finished = false;
const cleanup = async () => { if (finished) return; finished = true; await tab.close(); if (vite) process.kill(-vite.pid); };
process.on('SIGINT', async () => { await cleanup(); process.exit(130); });

try {
  log('tab', tab.tabId);
  await tab.cdp('Page.enable');
  await metrics();
  await tab.cdp('Page.addScriptToEvaluateOnNewDocument', { source: fs.readFileSync(path.join(here, 'vtime.js'), 'utf8') });
  await tab.cdp('Page.navigate', { url: `${url}?hud=0&mission=${mission}` });
  for (let i = 0; i < 240; i++) {
    await sleep(500);
    try { if (await tab.evaluate('!!(window.__notional && window.__notional.ready) || !!window.__notionalError')) break; } catch {}
  }
  const err = await tab.evaluate('window.__notionalError || null');
  if (err) throw new Error(err);
  const size = await tab.evaluate('[innerWidth, innerHeight, devicePixelRatio, document.visibilityState]');
  log('game ready', JSON.stringify(size));
  await tab.evaluate('document.fonts.ready.then(() => document.fonts.size)');
  await tab.evaluate(`window.__recOpts = ${JSON.stringify({ fps, mission, only })}; __vt.enable(); 0`);
  await tab.evaluate(fs.readFileSync(path.join(here, 'director.js'), 'utf8'));
  if (extra) await tab.evaluate(fs.readFileSync(path.resolve(extra), 'utf8'));
  await tab.evaluate('void __rec.main(); 0');

  const t0 = Date.now();
  let kept = 0;
  for (let seq = 0; ; seq++) {
    const ts = Date.now();
    const r = await tab.evaluate(`__rec.step(${seq})`);
    if (Date.now() - ts > 3000) log(`slow step ${Date.now() - ts} ms at frame ${r.frame} (${r.shot ?? ''})`);
    if (r.done) break;
    if (!r.capture) continue;
    if (r.frame % every === 0) {
      if (r.size[0] !== W || r.size[1] !== H) throw new Error(`viewport is ${r.size.join('x')}`);
      const jpg = await tab.shot('jpeg', 94);
      fs.writeFileSync(path.join(out, 'frames', `${String(kept).padStart(5, '0')}.jpg`), jpg);
      kept++;
    }
    if (r.frame % 60 === 0) log(`frame ${r.frame} (${r.shot}) ${((Date.now() - t0) / 1000 / Math.max(1, r.frame)).toFixed(2)} s/frame`);
  }
  const info = await tab.evaluate('__rec.info()');
  log('done', JSON.stringify({ frames: info.frames, score: info.score, error: info.error }));
  if (info.error) throw new Error(info.error);

  if (noaudio) { fs.writeFileSync(path.join(out, 'info.json'), JSON.stringify({ ...info, every, fps: fps / every, mission }, null, 2)); log(`wrote ${kept} frames to ${out}`); }
  else {
    const audio = await tab.evaluate('__rec.renderAudio()');
    log('audio', JSON.stringify(audio));
    const parts = [];
    for (let i = 0; i * (1 << 20) < audio.bytes; i++) parts.push(Buffer.from(await tab.evaluate(`__rec.wavChunk(${i})`), 'base64'));
    fs.writeFileSync(path.join(out, 'audio.wav'), Buffer.concat(parts));
    await tab.evaluate(fs.readFileSync(path.join(here, 'music.js'), 'utf8'));
    const music = await tab.evaluate('__rec.renderMusic()');
    log('music', JSON.stringify(music));
    const mparts = [];
    for (let i = 0; i * (1 << 20) < music.bytes; i++) mparts.push(Buffer.from(await tab.evaluate(`__rec.wavChunk(${i})`), 'base64'));
    fs.writeFileSync(path.join(out, 'music.wav'), Buffer.concat(mparts));
    fs.writeFileSync(path.join(out, 'info.json'), JSON.stringify({ ...info, every, fps: fps / every, mission, audio }, null, 2));
  log(`wrote ${kept} frames and audio to ${out}`);
  }
} finally {
  await cleanup();
}
process.exit(0);
