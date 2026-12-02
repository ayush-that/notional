// The German photo interpreter. He is handed the photograph and a plain report of what is on the ground
// (src/sim/night.ts) and works from those alone. Every weight he uses is in interpreter.config.ts.
//
// The method, in order:
//   1. what the camera can see at all (inside the frame, not under a tree or a roof)
//   2. what each visible vehicle gives away: no tracks, a sagging outline, a shadow that is not what the
//      sun's angle calls for (measured on the photograph itself), an impossible position
//   3. tracks that begin or end at nothing, nets that have blown off, the bulldozer in plain view
//   4. the picture as a whole: too little bivouac for the force claimed, no dispersal, parade-ground spacing
//   5. the count becomes an estimate; the tells become a confidence
// It is deterministic: the same scene and the same photograph always give the same report.
import { INTERPRETER as cfg } from '../sim/interpreter.config';
import type { SceneReport, VehicleReport, Occluder } from '../sim/night';
import type { Evidence } from '../sim/tools';

export interface Photo {
  size: number;
  /** Luminance, row by row from the top. */
  gray: Uint8Array;
  /** Ground metres per pixel. */
  metresPerPixel: number;
  /** World position on the ground to pixel coordinates, or null if it is off the photograph. */
  project(x: number, z: number): [number, number] | null;
}

export type TellKind =
  | 'noTracks' | 'sag' | 'shadow' | 'impossible' | 'emptyNet' | 'exposedDozer'
  | 'tracksNowhere' | 'support' | 'dispersal' | 'regularity';

export interface Tell {
  kind: TellKind;
  /** 0..1 */
  severity: number;
  weight: number;
  x: number;
  z: number;
  /** Metres: how big a circle to draw. */
  radius: number;
  /** The note he writes beside the circle. */
  label: string;
  /** What it means, for the debrief. */
  detail: string;
  vehicleId: number | null;
}

export interface Interpretation {
  tells: Tell[];
  counted: Record<string, number>;
  units: { battalions: number; mechCompanies: number; truckCompanies: number; batteries: number; flights: number };
  /** 0..1 */
  confidence: number;
  /** 0..1: how close the estimate is to what the staff was to believe. */
  match: number;
  /** confidence x match, 0..1. */
  deception: number;
  support: { required: Record<Evidence, number>; present: Record<Evidence, number> };
  /** Claimed vehicles the camera could not see. */
  hidden: number;
  shaded: number;
  netted: number;
  sound: boolean;
  shadowsUsable: boolean;
  /** His remarks, typed on the report. */
  notes: string[];
  estimate: string;
  /** Per-vehicle pressure and tracks for the debrief table. */
  vehicles: { id: number; type: string; x: number; z: number; pressure: number; netted: boolean; hasTracks: boolean; counted: boolean }[];
}

const EVIDENCE: Evidence[] = ['campfire', 'latrine', 'laundry', 'fuel'];
const UNIT_KEYS = ['battalions', 'mechCompanies', 'truckCompanies', 'batteries', 'flights'] as const;
const CLASS_UNIT: Record<string, (typeof UNIT_KEYS)[number]> = { tank: 'battalions', mech: 'mechCompanies', truck: 'truckCompanies', gun: 'batteries', air: 'flights' };
const UNIT_NAME: Record<(typeof UNIT_KEYS)[number], [string, string]> = {
  battalions: ['tank battalion', 'tank battalions'],
  mechCompanies: ['mechanised company', 'mechanised companies'],
  truckCompanies: ['truck company', 'truck companies'],
  batteries: ['battery', 'batteries'],
  flights: ['flight', 'flights'],
};
const round2 = (v: number) => Math.round(v * 2) / 2;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function interpret(report: SceneReport, photo: Photo, opts: { sunVisible: boolean }): Interpretation {
  const tells: Tell[] = [];
  const { sun, photo: frame } = report;
  const sunFlat = { x: sun.dirX, z: sun.dirZ };
  const flatLen = Math.hypot(sunFlat.x, sunFlat.z) || 1;
  const sx = sunFlat.x / flatLen, sz = sunFlat.z / flatLen;
  const tanEl = Math.tan(sun.elevation);
  const inFrame = (x: number, z: number, margin = 0) => Math.abs(x - frame.x) < frame.half - margin && Math.abs(z - frame.z) < frame.half - margin;

  // ---- 1. what the camera sees --------------------------------------------------------------------
  const vehicles = report.vehicles.filter((v) => v.inflate > 0.6 && inFrame(v.x, v.z, 2) && !v.underTree && !v.inBuilding);
  const counted = { tank: 0, mech: 0, truck: 0, gun: 0, air: 0, none: 0 };
  for (const v of vehicles) counted[v.cls] = (counted[v.cls] ?? 0) + 1;

  const shaded = (v: VehicleReport): boolean => {
    for (const o of report.occluders as Occluder[]) {
      const dx = o.x - v.x, dz = o.z - v.z;
      const along = dx * sx + dz * sz;
      if (along < 1.2 || along > o.h / tanEl + o.r) continue;
      const across = Math.abs(dx * sz - dz * sx);
      if (across < o.r + 1.2) return true;
    }
    return false;
  };
  const shade = new Map<number, boolean>();
  for (const v of vehicles) shade.set(v.id, shaded(v));

  // ---- tracks --------------------------------------------------------------------------------------
  const nearRoad = (x: number, z: number, r: number) => report.roads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r);
  const vehicleNear = (x: number, z: number, r: number) => vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < r + v.length * 0.3);
  const hasTracks = (v: VehicleReport) => report.trails.some((t) => t.pts.some((p) => Math.hypot(p[0] - v.x, p[1] - v.z) < cfg.tells.noTracks.radius));

  // ---- 2. each vehicle ------------------------------------------------------------------------------
  const shadowsUsable = opts.sunVisible && sun.elevation > (cfg.tells.shadow.minSunElevation * Math.PI) / 180;
  const perVehicle: Tell[] = [];
  const vehicleNotes = new Map<number, { hasTracks: boolean; counted: boolean }>();
  for (const v of vehicles) {
    const def = cfg.tells;
    const tracked = !v.needsTracks || v.onHard || hasTracks(v);
    vehicleNotes.set(v.id, { hasTracks: tracked, counted: v.cls !== 'none' });
    if (v.cls === 'none') {
      if (v.type === 'dozer' && !v.onHard && !shade.get(v.id)) {
        perVehicle.push({
          kind: 'exposedDozer', severity: 1, weight: def.exposedDozer.weight, x: v.x, z: v.z, radius: 4.5, vehicleId: v.id,
          label: 'bulldozer', detail: 'A bulldozer is standing in the open. Real armour does not bring its earthmoving equipment to a bivouac, and the tracks in the field were cut by a blade, not by tank tracks.',
        });
      }
      continue;
    }
    if (!tracked) {
      const by = def.noTracks.byClass[v.cls as keyof typeof def.noTracks.byClass] ?? 0.6;
      if (by > 0) {
        perVehicle.push({
          kind: 'noTracks', severity: by, weight: def.noTracks.weight, x: v.x, z: v.z, radius: Math.max(v.length, v.width) * 0.7 + 1.5, vehicleId: v.id,
          label: 'no tracks', detail: `A ${nameOf(v)} stands in the field with no tracks leading to it. Anything that drove there would have left marks.`,
        });
      }
    }
    if (!v.netted && v.pressure < def.sag.threshold) {
      const sev = Math.min(1, Math.max(0.25, (def.sag.threshold - v.pressure) / (def.sag.threshold - def.sag.full)));
      perVehicle.push({
        kind: 'sag', severity: sev, weight: def.sag.weight, x: v.x, z: v.z, radius: Math.max(v.length, v.width) * 0.6 + 1.2, vehicleId: v.id,
        label: 'sagging', detail: `The outline of this ${nameOf(v)} is slumping (pressure ${Math.round(v.pressure * 100)} per cent). It has gone soft in the cold and has not been pumped up.`,
      });
    }
    if (shadowsUsable && !v.netted && !shade.get(v.id)) {
      const L = v.height / tanEl;
      const px = v.x - sx, pz = v.z - sz;
      const mean = (x: number, z: number) => {
        const p = photo.project(x, z);
        if (!p) return -1;
        let s = 0, n = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const qx = Math.round(p[0]) + dx, qy = Math.round(p[1]) + dy;
          if (qx < 0 || qy < 0 || qx >= photo.size || qy >= photo.size) continue;
          s += photo.gray[qy * photo.size + qx]; n++;
        }
        return n ? s / n : -1;
      };
      // The lit ground beside the vehicle: the brighter of the two flanks is the one in the open.
      const side = v.width / 2 + 4.5;
      const c1 = mean(v.x - sz * side, v.z + sx * side), c2 = mean(v.x + sz * side, v.z - sx * side);
      const control = Math.max(c1, c2);
      let fails = 0, tested = 0;
      if (control > 0) {
        for (const f of def.shadow.samples) {
          const lum = mean(v.x + px * f * L, v.z + pz * f * L);
          if (lum < 0) continue;
          tested++;
          if ((control - lum) / control < def.shadow.minContrast) fails++;
        }
      }
      if (tested === def.shadow.samples.length && fails > 0) {
        const sev = fails >= 2 ? fails / def.shadow.samples.length : 0.35;
        perVehicle.push({
          kind: 'shadow', severity: sev, weight: def.shadow.weight, x: v.x - sx * L * 0.5, z: v.z - sz * L * 0.5, radius: Math.max(4, L * 0.45), vehicleId: v.id,
          label: fails >= 2 ? 'no shadow' : 'short shadow',
          detail: `With the sun ${Math.round((sun.elevation * 180) / Math.PI)} degrees up, a ${nameOf(v)} should throw a shadow ${Math.round(L)} metres long. On the photograph the shadow is ${fails >= 2 ? 'missing or faint' : 'too short'}.`,
        });
      }
    }
    // Impossible placements.
    const imp = def.impossible;
    let impossible: { sev: number; label: string; detail: string } | null = null;
    if (v.inWater) impossible = { sev: 1, label: 'in the water', detail: `A ${nameOf(v)} is standing in the river. No vehicle is there.` };
    else if (v.slope > imp.maxSlope) impossible = { sev: 0.7, label: 'on a slope', detail: `This ${nameOf(v)} sits on ground too steep to park on. It would have slid.` };
    else if (v.cls === 'air' && !v.onStrip) impossible = { sev: 0.8, label: 'aircraft in a field', detail: 'An aircraft is parked in a field with no strip.' };
    else if (v.cls === 'gun' && !vehicles.some((o) => o.cls === 'truck' && Math.hypot(o.x - v.x, o.z - v.z) < imp.primeMoverRadius)) {
      impossible = { sev: 0.6, label: 'no prime mover', detail: 'A howitzer with no truck near it. A gun that has not been towed has not arrived.' };
    } else {
      let closest = Infinity;
      for (const o of vehicles) {
        if (o === v || o.cls === 'none') continue;
        closest = Math.min(closest, Math.hypot(o.x - v.x, o.z - v.z));
      }
      if (closest < imp.overlap) impossible = { sev: 1, label: 'overlapping', detail: `Two vehicles are standing in each other's space. One of them is not real.` };
      else if (closest < imp.minSpacing) impossible = { sev: 0.45, label: 'packed', detail: `This ${nameOf(v)} is parked within ${Math.round(closest)} metres of another. Real units leave room to disperse.` };
    }
    if (impossible) {
      perVehicle.push({ kind: 'impossible', severity: impossible.sev, weight: imp.weight, x: v.x, z: v.z, radius: Math.max(v.length, v.width) * 0.7 + 1.5, vehicleId: v.id, label: impossible.label, detail: impossible.detail });
    }
  }
  tells.push(...perVehicle);

  // ---- 3. nets, tracks, the bulldozer ---------------------------------------------------------------
  for (const n of report.nets) {
    if (n.holds) continue;
    tells.push({
      kind: 'emptyNet', severity: 0.7, weight: cfg.tells.emptyNet.weight, x: n.x, z: n.z, radius: 6, vehicleId: n.id,
      label: 'net adrift', detail: 'A camouflage net has been dragged off and lies beside the vehicle. The wind has been at it, or someone was in a hurry.',
    });
  }
  const tn = cfg.tells.tracksNowhere;
  for (const t of report.trails) {
    if (t.length < tn.minLength || t.pts.length < 2) continue;
    const a = t.pts[0], b = t.pts[t.pts.length - 1];
    const aOk = nearRoad(a[0], a[1], tn.roadRadius) || vehicleNear(a[0], a[1], tn.vehicleRadius);
    const bOk = nearRoad(b[0], b[1], tn.roadRadius) || vehicleNear(b[0], b[1], tn.vehicleRadius);
    if (aOk && bOk) continue;
    const at = !bOk ? b : a;
    tells.push({
      kind: 'tracksNowhere', severity: aOk || bOk ? 0.65 : 1, weight: tn.weight, x: at[0], z: at[1], radius: 5, vehicleId: null,
      label: 'tracks to nowhere', detail: 'Track marks run out into the field and stop at nothing. A vehicle made them, and no vehicle is there.',
    });
  }

  // ---- 4. the picture as a whole ---------------------------------------------------------------------
  const real = vehicles.filter((v) => v.cls !== 'none');
  let cx = 0, cz = 0;
  for (const v of real) { cx += v.x; cz += v.z; }
  if (real.length) { cx /= real.length; cz /= real.length; }
  const required: Record<Evidence, number> = { campfire: 0, latrine: 0, laundry: 0, fuel: 0 };
  for (const key of UNIT_KEYS) {
    const n = report.claim[key];
    for (const e of EVIDENCE) required[e] += n * (cfg.supportPer[key][e] ?? 0);
  }
  const present: Record<Evidence, number> = { campfire: 0, latrine: 0, laundry: 0, fuel: 0 };
  for (const p of report.props) {
    if (!real.length || Math.hypot(p.x - cx, p.z - cz) > cfg.supportRadius) continue;
    const e = p.type as Evidence;
    if (e in present) present[e]++;
  }
  let reqTotal = 0, short = 0;
  for (const e of EVIDENCE) { reqTotal += required[e]; short += Math.max(0, required[e] - present[e]); }
  const shortfall = reqTotal > 0 ? short / reqTotal : 0;
  if (shortfall > 0.05) {
    const missing = EVIDENCE.filter((e) => required[e] > present[e]).map((e) => `${required[e] - present[e]} ${e}${required[e] - present[e] > 1 ? (e === 'laundry' ? ' lines' : e === 'fuel' ? ' dumps' : 's') : ''}`);
    tells.push({
      kind: 'support', severity: shortfall, weight: cfg.supportWeight, x: cx, z: cz, radius: Math.min(70, 18 + real.length * 2.2), vehicleId: null,
      label: 'no bivouac',
      detail: `The vehicles are there, but a force this size camps: it cooks, it digs, it washes and it fuels. The photograph is short of ${missing.join(', ')} for what is claimed.`,
    });
  }
  if (real.length >= cfg.dispersal.minVehicles) {
    let far = 0;
    for (const v of real) far = Math.max(far, Math.hypot(v.x - cx, v.z - cz));
    if (far < cfg.dispersal.radius) {
      tells.push({
        kind: 'dispersal', severity: 0.7, weight: cfg.dispersal.weight, x: cx, z: cz, radius: far + 8, vehicleId: null,
        label: 'too compact', detail: `Every vehicle is inside a circle ${Math.round(far * 2)} metres across. A real battalion spreads itself over the fields.`,
      });
    }
    // Parade-ground spacing: nearest-neighbour distances all alike.
    const nn = real.map((v) => {
      let best = Infinity;
      for (const o of real) if (o !== v) best = Math.min(best, Math.hypot(o.x - v.x, o.z - v.z));
      return best;
    });
    const mean = nn.reduce((s, d) => s + d, 0) / nn.length;
    const sd = Math.sqrt(nn.reduce((s, d) => s + (d - mean) ** 2, 0) / nn.length);
    if (mean > 0 && sd / mean < cfg.regularity.tolerance) {
      tells.push({
        kind: 'regularity', severity: 0.7, weight: cfg.regularity.weight, x: cx, z: cz, radius: far + 14, vehicleId: null,
        label: 'parade ground', detail: `The vehicles are parked at even intervals (${Math.round(mean)} metres apart, every one). A bivouac is never a parade.`,
      });
    }
  }

  // ---- 5. the estimate and the confidence ------------------------------------------------------------
  const units = {
    battalions: round2(counted.tank / cfg.unit.battalions),
    mechCompanies: round2(counted.mech / cfg.unit.mechCompanies),
    truckCompanies: round2(counted.truck / cfg.unit.truckCompanies),
    batteries: round2(counted.gun / cfg.unit.batteries),
    flights: round2(counted.air / cfg.unit.flights),
  };
  const claimedVehicles = UNIT_KEYS.reduce((s, k) => s + report.claim[k] * cfg.unit[k], 0);
  const hidden = Math.max(0, Math.round(claimedVehicles - real.length));
  const shadedCount = real.filter((v) => shade.get(v.id)).length;
  const nettedCount = real.filter((v) => v.netted).length;

  let per = 1;
  for (const t of perVehicle) per *= 1 - t.weight * t.severity;
  per = Math.max(cfg.perVehicleFloor, per);
  let whole = 1;
  for (const t of tells) if (t.vehicleId === null || t.kind === 'emptyNet') whole *= 1 - t.weight * t.severity;
  let confidence = per * whole;
  confidence *= (1 - cfg.shadePenalty) ** shadedCount;
  confidence *= (1 - cfg.netPenalty) ** nettedCount;
  confidence *= (1 - cfg.hiddenPenalty) ** hidden;
  const sound = report.soundTrucks.some((s) => s.active && real.length >= cfg.sound.minVehicles && Math.hypot(s.x - cx, s.z - cz) < cfg.sound.radius);
  if (sound) confidence += cfg.sound.bonus;
  if (report.ground.patrolExposed) confidence *= 1 - cfg.patrol.exposed;
  if (report.ground.farmerExposed) confidence *= 1 - cfg.farmer.rumour;
  confidence = Math.min(0.98, Math.max(0.03, confidence));

  let match = 0;
  for (const key of UNIT_KEYS) {
    const claim = report.claim[key], est = units[key];
    const ratio = claim === 0 ? (est === 0 ? 1 : 0.5) : Math.min(est, claim) / Math.max(est, claim);
    match += cfg.claimWeight[key] * ratio;
  }
  const deception = confidence * match;

  // ---- his remarks -----------------------------------------------------------------------------------
  const notes: string[] = [];
  const parts: string[] = [];
  for (const key of UNIT_KEYS) {
    if (units[key] > 0) parts.push(`${fmt(units[key])} ${UNIT_NAME[key][units[key] === 1 ? 0 : 1]}`);
  }
  const estimate = parts.length ? parts.join(', ') : 'nothing of military value';
  if (!real.length) notes.push('No vehicles identified in the area photographed.');
  else {
    const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
    notes.push(`Vehicles identified: ${n(counted.tank, 'tank', 'tanks')}, ${n(counted.mech, 'half-track', 'half-tracks')}, ${n(counted.truck, 'truck', 'trucks')}, ${n(counted.gun, 'field gun', 'field guns')}, ${counted.air} aircraft.`);
  }
  if (!shadowsUsable) notes.push('Diffuse light: no shadows cast. Shadow analysis not possible.');
  if (nettedCount) notes.push(`${nettedCount} vehicle${nettedCount > 1 ? 's are' : ' is'} under camouflage netting; type judged from the outline.`);
  if (shadedCount) notes.push(`${shadedCount} vehicle${shadedCount > 1 ? 's lie' : ' lies'} in shadow and cannot be examined.`);
  if (hidden) notes.push(`The staff expected ${claimedVehicles} vehicles here. ${hidden} cannot be found.`);
  if (sound) notes.push('Listening posts report engine noise in this area through the night.');
  if (report.ground.patrolExposed) notes.push('A ground patrol reports that the armour here is inflatable. The photograph is not trusted.');
  else if (report.ground.patrolSuspicious) notes.push('A ground patrol heard movement here in the night and is not satisfied.');
  if (report.ground.farmerExposed) notes.push('A farmer of the village says the tanks are made of rubber.');
  if (report.ground.farmerTalked && !report.ground.farmerExposed) notes.push('A farmer of the village says the Americans have many tanks.');

  return {
    tells,
    counted,
    units,
    confidence,
    match,
    deception,
    support: { required, present },
    hidden,
    shaded: shadedCount,
    netted: nettedCount,
    sound,
    shadowsUsable,
    notes,
    estimate,
    vehicles: report.vehicles.map((v) => ({ id: v.id, type: v.type, x: v.x, z: v.z, pressure: v.pressure, netted: v.netted, hasTracks: vehicleNotes.get(v.id)?.hasTracks ?? true, counted: vehicleNotes.get(v.id)?.counted ?? false })),
  };
}

function nameOf(v: VehicleReport): string {
  switch (v.type) {
    case 'sherman': return 'tank';
    case 'halftrack': return 'half-track';
    case 'truck': return 'truck';
    case 'soundtruck': return 'truck';
    case 'howitzer': return 'howitzer';
    case 'cub': return 'aircraft';
    default: return 'vehicle';
  }
}
