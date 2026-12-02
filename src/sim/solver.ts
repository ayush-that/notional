// Stages a competent solution to a mission's claim: the vehicles spread about the objective, the bivouac a
// force of that size leaves, nets over some of the armour, and the bulldozer sent to everything that stands
// in the open. Used by the debug hook to play a mission end to end without a person, and by the headless
// simulation check (scripts/sim-test.mts). A person would do better, and with more care.
import type { MissionDef, ToolId } from './missions';
import type { Night, Placed } from './night';
import { INTERPRETER } from './interpreter.config';
import { Rng, clamp } from '../lib/core.js';
import type { Layout } from '../world/layout';

export interface SolveResult {
  placed: number;
  missing: string[];
  /** Why candidate spots were refused, by reason (for tuning the staging). */
  refused: Record<string, number>;
}

export function solveMission(night: Night, mission: MissionDef, layout: Layout, quality: 'good' | 'sloppy' = 'good'): SolveResult {
  const rng = new Rng(mission.layout.seed * 13 + 1);
  const missing: string[] = [];
  const refused: Record<string, number> = {};
  const refuse = (why: string) => { refused[why] = (refused[why] ?? 0) + 1; };
  const zone = mission.layout.zones[0];
  const route = mission.hazards.patrol?.route ?? [];
  const distToRoute = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 1; i < route.length; i++) {
      const ax = route[i - 1][0], az = route[i - 1][1], bx = route[i][0], bz = route[i][1];
      const dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  const want: ToolId[] = [];
  const c = mission.claim;
  for (let i = 0; i < c.battalions * INTERPRETER.unit.battalions; i++) want.push('sherman');
  for (let i = 0; i < c.mechCompanies * INTERPRETER.unit.mechCompanies; i++) want.push('halftrack');
  for (let i = 0; i < c.truckCompanies * INTERPRETER.unit.truckCompanies; i++) want.push('truck');
  for (let i = 0; i < c.batteries * INTERPRETER.unit.batteries; i++) want.push('howitzer');
  for (let i = 0; i < c.flights * INTERPRETER.unit.flights; i++) want.push('cub');
  // A little more than the claim, as a commander would.
  const extra = quality === 'good' ? 2 : 0;
  for (let i = 0; i < extra; i++) want.push('sherman');
  const placed: Placed[] = [];
  const spread = quality === 'good' ? 13 : 8;
  // Under a tree the camera sees nothing: keep the vehicles in the open.
  const open = (x: number, z: number) => !layout.trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 30);
  const farmer = mission.hazards.farmer;
  const offLimits = (x: number, z: number, margin: number) => {
    if (route.length && distToRoute(x, z) < margin) return true;
    if (!farmer) return false;
    const dx = farmer.to[0] - farmer.from[0], dz = farmer.to[1] - farmer.from[1];
    const t = clamp(((x - farmer.from[0]) * dx + (z - farmer.from[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(x - farmer.from[0] - dx * t, z - farmer.from[1] - dz * t) < margin + 4;
  };
  const placeNear = (type: ToolId, cx: number, cz: number, r: number, tries = 220, gap = spread): Placed | null => {
    for (let i = 0; i < tries; i++) {
      const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * r;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const rot = rng.next() * Math.PI * 2;
      const check = night.canPlace(type, x, z, rot);
      if (!check.ok) { refuse(check.reason); continue; }
      if (!open(x, z)) { refuse('under a tree'); continue; }
      if (offLimits(x, z, 11)) { refuse('on a patrol or farmer route'); continue; }
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < gap)) { refuse('crowded'); continue; }
      const p = night.place(type, x, z, rot);
      if (p) { placed.push(p); return p; }
    }
    return null;
  };
  // Sound trucks near the middle of it all: they drown the inflators.
  for (let i = 0; i < (mission.inventory.soundtruck ?? 0); i++) placeNear('soundtruck', zone.x, zone.z, 30, 160, 6);
  // Trucks first: howitzers go beside them.
  for (const type of ['truck', 'sherman', 'halftrack', 'howitzer', 'cub'] as ToolId[]) {
    for (const t of want.filter((w) => w === type)) {
      if (night.left(type) <= 0) { missing.push(type); continue; }
      let spot: { x: number; z: number } | null = null;
      if (type === 'cub') {
        const strip = mission.layout.yards?.find((y) => y.kind === 'strip');
        if (strip) spot = { x: strip.x + (rng.next() - 0.5) * (strip.w - 24), z: strip.z + (rng.next() - 0.5) * (strip.d - 12) };
      } else if (type === 'howitzer' && placed.some((p) => p.type === 'truck')) {
        // Beside a truck, which is what towed it here.
        const trucks = placed.filter((p) => p.type === 'truck');
        for (let k = 0; k < 24 && !spot; k++) {
          const near = trucks[Math.floor(rng.next() * trucks.length)];
          const a = rng.next() * Math.PI * 2, dist = 7 + rng.next() * 7;
          const x = near.x + Math.cos(a) * dist, z = near.z + Math.sin(a) * dist;
          // Close to its own truck, but not crowding anything else.
          if (night.canPlace(type, x, z, 0).ok && open(x, z) && !offLimits(x, z, 11) && !placed.some((q) => q !== near && Math.hypot(q.x - x, q.z - z) < spread)) spot = { x, z };
        }
      } else if (type === 'truck' || type === 'halftrack') {
        // On the road or the square, where a column would stand.
        const road = layout.roads[Math.floor(rng.next() * layout.roads.length)];
        const k = Math.floor(road.pts.length * (0.25 + rng.next() * 0.5));
        spot = { x: road.pts[k][0] + (rng.next() - 0.5) * 3, z: road.pts[k][1] + (rng.next() - 0.5) * 3 };
        if (Math.hypot(spot.x - zone.x, spot.z - zone.z) > zone.r) spot = null;
      }
      const rot = rng.next() * Math.PI * 2;
      const direct = spot && night.canPlace(type, spot.x, spot.z, rot).ok && open(spot.x, spot.z) && !offLimits(spot.x, spot.z, 8) && !placed.some((q) => Math.hypot(q.x - spot!.x, q.z - spot!.z) < spread);
      const p = direct ? night.place(type, spot!.x, spot!.z, rot) : null;
      if (p) placed.push(p);
      else if (!placeNear(type, zone.x, zone.z, zone.r * (type === 'sherman' ? 0.85 : 0.6))) missing.push(type);
    }
  }
  // The bivouac.
  const need: Record<string, number> = { campfire: 0, latrine: 0, laundry: 0, fuel: 0 };
  for (const key of ['battalions', 'mechCompanies', 'truckCompanies', 'batteries', 'flights'] as const) {
    for (const e of Object.keys(need)) need[e] += c[key] * ((INTERPRETER.supportPer[key] as any)[e] ?? 0);
  }
  for (const e of Object.keys(need)) {
    // A little more than the claim, if the store has it (counted once: the store shrinks as things are put down).
    const count = Math.min(need[e] + (quality === 'good' ? 1 : 0), night.left(e as ToolId));
    for (let i = 0; i < count; i++) {
      if (night.left(e as ToolId) <= 0) { missing.push(e); continue; }
      if (!placeNear(e as ToolId, zone.x, zone.z, zone.r * 0.7, 160, 0)) missing.push(e);
    }
  }
  // Every gun needs a truck in sight beside it: park one by any that lacks one.
  for (const gun of placed.filter((p) => p.type === 'howitzer')) {
    if (placed.some((p) => p.type === 'truck' && Math.hypot(p.x - gun.x, p.z - gun.z) < 26)) continue;
    for (let k = 0; k < 40 && night.left('truck') > 0; k++) {
      const a = rng.next() * Math.PI * 2, dist = 8 + rng.next() * 10;
      const x = gun.x + Math.cos(a) * dist, z = gun.z + Math.sin(a) * dist;
      const rot = rng.next() * Math.PI * 2;
      if (!night.canPlace('truck', x, z, rot).ok || !open(x, z) || offLimits(x, z, 11)) continue;
      if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 8)) continue;
      const p = night.place('truck', x, z, rot);
      if (p) { placed.push(p); break; }
    }
  }
  night.orderTracksAll();
  return { placed: placed.length, missing, refused };
}

/**
 * The orders that can only be given once the vehicles are up: nets over some of the armour, and the
 * bulldozer to anything that was not on its list before (a decoy can be netted only once it stands).
 */
export function solveFollowUp(night: Night, quality: 'good' | 'sloppy' = 'good'): { nets: number; tracks: number } {
  let nets = 0;
  if (quality === 'good') {
    for (const p of night.placed) {
      if (p.type === 'sherman' && !p.netted && p.status === 'up' && p.id % 3 === 0 && night.orderNet(p.id)) nets++;
    }
  }
  return { nets, tracks: night.orderTracksAll() };
}
