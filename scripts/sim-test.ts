// Headless check of the night simulation and the photo interpreter for every mission: stages a solution,
// runs the night to dawn, and prints what the interpreter would make of it (the pixel-based shadow test is
// skipped here, since there is no photograph without a renderer).
//
//   node scripts/sim-test.mjs [missionIndex] [--verbose]
//
// Exits non-zero if any mission cannot be staged or throws.
import * as THREE from 'three/webgpu';
import { Layout } from '../src/world/layout';
import { MISSIONS } from '../src/sim/missions';
import { MissionClock } from '../src/sim/clock';
import { Night } from '../src/sim/night';
import { Crowd } from '../src/entities/soldiers';
import { solveMission, solveFollowUp } from '../src/sim/solver';
import { interpret } from '../src/photo/interpreter';

// The simulation builds canvas textures for the camouflage net; give it a blank stand-in.
const blankContext = new Proxy({}, { get: (_t, key) => (key === 'measureText' ? () => ({ width: 10 }) : key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
(globalThis as any).document = {
  createElement: (tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => blankContext } : {}),
  createElementNS: () => ({ setAttribute() {}, append() {}, style: {} }),
};

const only = process.argv[2] !== undefined && !process.argv[2].startsWith('-') ? Number(process.argv[2]) : -1;
const verbose = process.argv.includes('--verbose');
let failed = false;

for (let i = 0; i < MISSIONS.length; i++) {
  if (only >= 0 && i !== only) continue;
  const mission = MISSIONS[i];
  const t0 = performance.now();
  const layout = new Layout(mission.layout).build();
  const world = { layout, heightAt: (x: number, z: number) => layout.heightAt(x, z) };
  const clock = new MissionClock(mission);
  const wind = { uniforms: { strength: { value: 0.3 }, time: { value: 0 } } };
  const crowd = new Crowd(48);
  const night = new Night(mission, world as any, new THREE.Scene(), crowd, wind as any, clock, {});
  night.live = true;
  const staged = solveMission(night, mission, layout, 'good');
  let inUpdate = 0;
  const step = night.update.bind(night);
  night.update = (dt: number, minutes: number) => { const t = performance.now(); step(dt, minutes); inUpdate += performance.now() - t; };
  const run = (minutes: number) => {
    for (let m = 0; m < minutes && clock.minutes < mission.dawn; m += 0.25) {
      const dt = 0.25 / mission.pace;
      clock.minutes = Math.min(mission.dawn, clock.minutes + 0.25);
      night.update(dt, 0.25);
      crowd.update(dt, world.heightAt);
    }
  };
  try {
    const softNow = () => night.placed.filter((p) => p.kind === 'decoy' && p.status === 'up' && p.pressure < 0.72).length;
    const hourly: string[] = [];
    const runHour = () => { run(60); hourly.push(`${String(Math.floor((clock.minutes % 1440) / 60)).padStart(2, '0')}h up ${night.placed.filter((p) => p.status === 'up').length} soft ${softNow()} jobs ${JSON.stringify(night.tally)} squads ${night.squads.map((s) => s.state[0] + (s.job ? s.job.kind[0] : '')).join('')}`); };
    run(120);
    const second = solveFollowUp(night, 'good');
    while (clock.minutes < mission.dawn) runHour();
    const sun = { azimuth: 1.2, elevation: 0.14 };
    const report = night.report(sun);
    const photo = { size: 1, gray: new Uint8Array(1), metresPerPixel: 0.22, project: () => null };
    const result = interpret(report, photo as any, { sunVisible: false });
    const kinds: Record<string, number> = {};
    for (const t of result.tells) kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
    const soft = night.placed.filter((p) => p.kind === 'decoy' && p.status === 'up' && p.pressure < 0.72).length;
    console.log(`${i + 1} ${mission.id.padEnd(10)} ${String(Math.round(performance.now() - t0)).padStart(5)} ms  placed ${String(staged.placed).padStart(3)}  up ${night.placed.filter((p) => p.status === 'up').length}/${night.placed.filter((p) => p.kind === 'decoy').length} decoys  soft ${soft}  trails ${report.trails.length}  nets ${second.nets}, tracks late ${second.tracks}  farmer ${night.farmerExposed ? 'EXPOSED' : night.farmerTalked ? 'talked' : night.farmer.state}  patrol ${night.patrolExposed ? 'EXPOSED' : night.patrolSuspicious ? 'suspicious' : night.patrol.state}`);
    if (verbose) console.log(`    refused ${JSON.stringify(staged.refused)}`);
    if (verbose) { const by: Record<string, number> = {}; for (const p of night.placed) by[p.type] = (by[p.type] ?? 0) + 1; console.log(`    on the ground ${JSON.stringify(by)} of ${JSON.stringify(mission.inventory)}`); }
    if (verbose) console.log(`    time in night.update ${Math.round(inUpdate)} ms`);
    console.log(`    dozer ${night.dozer.state} queue ${night.dozer.queue.length} at ${Math.round(night.dozer.x)},${Math.round(night.dozer.z)}  nets ${night.placed.filter((p) => p.netted).length} (${night.placed.filter((p) => p.netOff).length} blown off)  sound trucks ${night.placed.filter((p) => p.type === 'soundtruck' && p.active).length}`);
    console.log(`    estimate "${result.estimate}"  match ${Math.round(result.match * 100)}%  confidence ${Math.round(result.confidence * 100)}%  score ${Math.round(result.deception * 100)}  tells ${JSON.stringify(kinds)}${staged.missing.length ? '  MISSING ' + staged.missing.join(',') : ''}`);
    if (verbose) {
      for (const t of result.tells) console.log(`      - ${t.label} (${Math.round(t.severity * 100)}%) at ${Math.round(t.x)},${Math.round(t.z)}: ${t.detail}`);
      for (const m of night.messages.slice(-8)) console.log(`      [${Math.floor((m.at % 1440) / 60)}:${String(Math.floor(m.at % 60)).padStart(2, '0')}] ${m.text}`);
      for (const l of night.dozerLog) console.log(`      dozer ${l}`);
      for (const h of hourly) console.log(`      ${h}`);
    }
    if (staged.missing.length) failed = true;
  } catch (error) {
    failed = true;
    console.log(`${i + 1} ${mission.id}: THREW ${(error as Error).stack ?? error}`);
  }
}
process.exit(failed ? 1 : 0);
