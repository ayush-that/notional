// The lie of the land for one mission: a baked height grid with roads, sunken lanes, hedge banks, a river
// valley, rails and yards, plus everything that stands on it (hedges, trees, buildings). Generated from a
// mission's hand-placed anchors (roads, farm, river, objective) and a seed, so every mission is the same
// map on every run and can be reasoned about by the photo interpreter.
import { createNoise, Rng, smoothstep, clamp, lerp } from '../lib/core.js';

export type Vec2 = [number, number];
export type FieldKind = 'pasture' | 'meadow' | 'stubble' | 'mown';
export type RoadKind = 'lane' | 'road' | 'street';

export const HALF = 220; // half-extent of the baked grid, metres
export const CELL = 0.5; // grid cell, metres
export const GRID = Math.round((HALF * 2) / CELL); // cells per side
export const PLAY = 160; // half-extent of the area the player may work in

export interface RoadSpec { name: string; pts: Vec2[]; width: number; kind: RoadKind; cut?: number; sideHedges?: boolean }
export interface RiverSpec { pts: Vec2[]; width: number; level?: number }
export interface RailSpec { pts: Vec2[]; kind: 'main' | 'siding' }
export interface YardSpec { x: number; z: number; w: number; d: number; rot?: number; kind: 'yard' | 'square' | 'strip' }
export interface BuildingSpec { type: string; x: number; z: number; rot?: number; scale?: number }
export interface ForestSpec { x: number; z: number; rx: number; rz: number; rot?: number }
export interface ZoneSpec { name: string; x: number; z: number; r: number }

export interface LayoutSpec {
  seed: number;
  /** Metres of rolling relief across the plateau. */
  relief: number;
  roads: RoadSpec[];
  /** Hedged fields: Voronoi cells of about `spacing` metres. */
  fields?: { spacing: number; skip?: (x: number, z: number) => boolean };
  river?: RiverSpec;
  rails?: RailSpec[];
  yards?: YardSpec[];
  buildings: BuildingSpec[];
  forest?: ForestSpec[];
  /** No hedges or trees inside these circles. */
  clearings?: ZoneSpec[];
  spawn: { x: number; z: number; heading: number };
  camp: { x: number; z: number };
  photo: { x: number; z: number; half: number };
  zones: ZoneSpec[];
  /** Bridges over the river: deck rectangles that stay walkable. */
  bridges?: { x: number; z: number; rot: number; length: number; width: number }[];
}

export interface Road { name: string; pts: Vec2[]; half: number; kind: RoadKind; cut: number; length: number; heights: Float32Array }
export interface Hedge { pts: Vec2[]; bank: number; length: number }
export interface TreeInst { x: number; z: number; species: string; scale: number }
export interface Building { type: string; x: number; z: number; rot: number; w: number; d: number; h: number; variant: number; y: number }
export interface Field { id: number; kind: FieldKind; x: number; z: number }

const FIELD_KINDS: FieldKind[] = ['pasture', 'meadow', 'stubble', 'mown'];
const FIELD_INDEX: Record<FieldKind, number> = { pasture: 0, meadow: 1, stubble: 2, mown: 3 };

// ---------------------------------------------------------------------------------------------- geometry
export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx, dz = az - bz;
  return dx * dx + dz * dz;
}

/** Distance from a point to a segment, with the parameter along it. */
export function distSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number, out: { t: number }): number {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out.t = t;
  const ex = px - (ax + dx * t), ez = pz - (az + dz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

export function polylineLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.sqrt(dist2(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return len;
}

/** Catmull-Rom through the control points, resampled about every `step` metres. */
export function spline(ctrl: Vec2[], step = 2): Vec2[] {
  const out: Vec2[] = [];
  if (ctrl.length < 2) return ctrl.slice();
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(1, Math.round(Math.sqrt(dist2(p1[0], p1[1], p2[0], p2[1])) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  out.push(ctrl[ctrl.length - 1].slice() as Vec2);
  return out;
}

/** Point and heading at arc length s along a polyline. */
export function pointAt(pts: Vec2[], s: number): { x: number; z: number; heading: number } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.sqrt(dist2(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    if (acc + seg >= s || i === pts.length - 1) {
      const t = seg > 0 ? clamp((s - acc) / seg, 0, 1) : 0;
      return {
        x: lerp(pts[i - 1][0], pts[i][0], t),
        z: lerp(pts[i - 1][1], pts[i][1], t),
        heading: Math.atan2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
      };
    }
    acc += seg;
  }
  return { x: pts[0][0], z: pts[0][1], heading: 0 };
}

export function distToPolyline(x: number, z: number, pts: Vec2[]): number {
  let best = Infinity;
  const t = { t: 0 };
  for (let i = 1; i < pts.length; i++) {
    const d = distSegment(x, z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], t);
    if (d < best) best = d;
  }
  return best;
}

function chaikin(pts: Vec2[], iterations = 2): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) return cur;
    const next: Vec2[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

function resample(pts: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.sqrt(dist2(a[0], a[1], b[0], b[1]));
    let s = step - carry;
    while (s <= seg) {
      const t = s / seg;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
      s += step;
    }
    carry = seg - (s - step);
  }
  const last = pts[pts.length - 1], tail = out[out.length - 1];
  if (dist2(last[0], last[1], tail[0], tail[1]) > step * step * 0.25) out.push(last);
  return out;
}

/** Signed distance to a rotated rectangle (negative inside). */
export function sdRect(x: number, z: number, cx: number, cz: number, w: number, d: number, rot: number): number {
  const c = Math.cos(rot), s = Math.sin(rot);
  const lx = (x - cx) * c - (z - cz) * s;
  const lz = (x - cx) * s + (z - cz) * c;
  const qx = Math.abs(lx) - w / 2, qz = Math.abs(lz) - d / 2;
  const ox = Math.max(qx, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0);
}

// ---------------------------------------------------------------------------------------------- building sizes
const BUILDING_SIZES: Record<string, { w: number; d: number; h: number }> = {
  house: { w: 9, d: 6.5, h: 6.2 },
  longhouse: { w: 14, d: 6.5, h: 6.0 },
  cottage: { w: 7, d: 5.5, h: 4.6 },
  barn: { w: 16, d: 9, h: 7.5 },
  stable: { w: 12, d: 6, h: 4.8 },
  church: { w: 24, d: 11, h: 9 },
  cafe: { w: 11, d: 8, h: 6.8 },
  shed: { w: 30, d: 10, h: 7 },
  watertower: { w: 5, d: 5, h: 12 },
  signalbox: { w: 5, d: 3.5, h: 6.5 },
  ruin: { w: 9, d: 6.5, h: 4.5 },
  hangar: { w: 12, d: 10, h: 4.2 },
};

// ---------------------------------------------------------------------------------------------- layout
export class Layout {
  spec: LayoutSpec;
  noise: any;
  rng: Rng;

  heights = new Float32Array(GRID * GRID);
  /** Per cell weights 0..255: road, hard standing, hedge bank, wet. */
  wRoad = new Uint8Array(GRID * GRID);
  wHard = new Uint8Array(GRID * GRID);
  wBank = new Uint8Array(GRID * GRID);
  wWet = new Uint8Array(GRID * GRID);
  /** 0 pasture, 1 meadow, 2 stubble, 3 mown, 4 forest floor. */
  field = new Uint8Array(GRID * GRID);
  fieldId = new Int16Array(GRID * GRID).fill(-1);

  roads: Road[] = [];
  hedges: Hedge[] = [];
  trees: TreeInst[] = [];
  buildings: Building[] = [];
  fields: Field[] = [];
  rails: { pts: Vec2[]; kind: string }[] = [];
  river: { pts: Vec2[]; half: number; level: number } | null = null;
  bridges: { x: number; z: number; rot: number; length: number; width: number; level: number }[] = [];
  /** 1 m walkability grid: 1 = blocked. */
  blocked = new Uint8Array((HALF * 2) * (HALF * 2));
  minY = 0;
  maxY = 0;

  private tmpD = new Float32Array(GRID * GRID).fill(Infinity);
  private alongArr = new Float32Array(GRID * GRID);
  private touched: number[] = [];

  constructor(spec: LayoutSpec) {
    this.spec = spec;
    this.noise = createNoise(spec.seed);
    this.rng = new Rng(spec.seed * 7919 + 13);
  }

  // ------------------------------------------------------------------------------------------ base terrain
  /** The plateau before anything is cut into it. */
  baseAt(x: number, z: number): number {
    const n = this.noise;
    const r = Math.hypot(x, z);
    const rolling = n.fbm(x / 250 + 3.1, z / 250 - 1.7, 3) * this.spec.relief * 2;
    const bumps = n.fbm(x / 62, z / 62, 2) * 0.9;
    // Far hills close the horizon: they start beyond the play area and rise with distance.
    const far = smoothstep(260, 1100, r) * (n.fbm(x / 900 + 9.2, z / 900 + 4.4, 3) * 0.5 + 0.5) * 95;
    return rolling + bumps + far + 20;
  }

  // ------------------------------------------------------------------------------------------ raster helpers
  private cellX(i: number): number { return -HALF + (i + 0.5) * CELL; }

  /** Calls cb(index, distance) for every cell within `radius` of the polyline, once, at its nearest point. */
  private band(pts: Vec2[], radius: number, cb: (index: number, d: number) => void) {
    const tmp = this.tmpD;
    const touched = this.touched;
    touched.length = 0;
    const t = { t: 0 };
    for (let s = 1; s < pts.length; s++) {
      const a = pts[s - 1], b = pts[s];
      const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - radius + HALF) / CELL));
      const i1 = Math.min(GRID - 1, Math.ceil((Math.max(a[0], b[0]) + radius + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - radius + HALF) / CELL));
      const j1 = Math.min(GRID - 1, Math.ceil((Math.max(a[1], b[1]) + radius + HALF) / CELL));
      for (let j = j0; j <= j1; j++) {
        const z = this.cellX(j);
        for (let i = i0; i <= i1; i++) {
          const d = distSegment(this.cellX(i), z, a[0], a[1], b[0], b[1], t);
          if (d > radius) continue;
          const idx = j * GRID + i;
          if (tmp[idx] === Infinity) touched.push(idx);
          if (d < tmp[idx]) tmp[idx] = d;
        }
      }
    }
    for (const idx of touched) {
      cb(idx, tmp[idx]);
      tmp[idx] = Infinity;
    }
  }

  /** Like band(), but also reports arc length along the polyline for each cell (slower: used for roads and rails). */
  private bandAlong(pts: Vec2[], radius: number, cb: (index: number, d: number, along: number) => void) {
    const tmp = this.tmpD;
    const along = this.alongArr;
    const touched = this.touched;
    touched.length = 0;
    const t = { t: 0 };
    let acc = 0;
    for (let s = 1; s < pts.length; s++) {
      const a = pts[s - 1], b = pts[s];
      const seg = Math.sqrt(dist2(a[0], a[1], b[0], b[1]));
      const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - radius + HALF) / CELL));
      const i1 = Math.min(GRID - 1, Math.ceil((Math.max(a[0], b[0]) + radius + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - radius + HALF) / CELL));
      const j1 = Math.min(GRID - 1, Math.ceil((Math.max(a[1], b[1]) + radius + HALF) / CELL));
      for (let j = j0; j <= j1; j++) {
        const z = this.cellX(j);
        for (let i = i0; i <= i1; i++) {
          const d = distSegment(this.cellX(i), z, a[0], a[1], b[0], b[1], t);
          if (d > radius) continue;
          const idx = j * GRID + i;
          if (tmp[idx] === Infinity) touched.push(idx);
          if (d < tmp[idx]) {
            tmp[idx] = d;
            along[idx] = acc + seg * t.t;
          }
        }
      }
      acc += seg;
    }
    for (const idx of touched) {
      cb(idx, tmp[idx], along[idx]);
      tmp[idx] = Infinity;
    }
  }

  index(x: number, z: number): number {
    const i = clamp(Math.floor((x + HALF) / CELL), 0, GRID - 1);
    const j = clamp(Math.floor((z + HALF) / CELL), 0, GRID - 1);
    return j * GRID + i;
  }

  private sampleGrid(arr: Float32Array, x: number, z: number): number {
    const fx = (x + HALF) / CELL - 0.5, fz = (z + HALF) / CELL - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= GRID - 1 || j >= GRID - 1) return arr[this.index(x, z)];
    const tx = fx - i, tz = fz - j;
    const a = arr[j * GRID + i], b = arr[j * GRID + i + 1], c = arr[(j + 1) * GRID + i], d = arr[(j + 1) * GRID + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }

  private sampleByte(arr: Uint8Array, x: number, z: number): number {
    return arr[this.index(x, z)] / 255;
  }

  // ------------------------------------------------------------------------------------------ queries
  inside(x: number, z: number): boolean {
    return x > -HALF + 1 && x < HALF - 1 && z > -HALF + 1 && z < HALF - 1;
  }

  /** Ground height: bilinear inside the baked grid, the bare plateau beyond it, the bridge deck over the river. */
  heightAt(x: number, z: number): number {
    if (!this.inside(x, z)) return this.baseAt(x, z);
    const h = this.sampleGrid(this.heights, x, z);
    for (const br of this.bridges) {
      const c = Math.cos(br.rot), s = Math.sin(br.rot);
      const dx = x - br.x, dz = z - br.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= br.width / 2 && Math.abs(lz) <= br.length / 2) {
        return Math.max(h, br.level + 0.95 + 0.5 * (1 - (2 * lz / br.length) ** 2));
      }
    }
    return h;
  }

  /** Slope as 1 - normal.y (0 flat, about 0.3 at 45 degrees). */
  slopeAt(x: number, z: number): number {
    const e = 1.2;
    const dx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const dz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const len = Math.hypot(dx, 2 * e, dz);
    return 1 - (2 * e) / len;
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }) {
    const e = 1.0;
    const dx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const dz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const len = Math.hypot(dx, 2 * e, dz);
    out.x = dx / len; out.y = (2 * e) / len; out.z = dz / len;
    return out;
  }

  roadAt(x: number, z: number): number { return this.inside(x, z) ? this.sampleByte(this.wRoad, x, z) : 0; }
  hardAt(x: number, z: number): number { return this.inside(x, z) ? this.sampleByte(this.wHard, x, z) : 0; }
  bankAt(x: number, z: number): number { return this.inside(x, z) ? this.sampleByte(this.wBank, x, z) : 0; }
  wetAt(x: number, z: number): number { return this.inside(x, z) ? this.sampleByte(this.wWet, x, z) : 0; }
  fieldAt(x: number, z: number): number { return this.inside(x, z) ? this.field[this.index(x, z)] : 0; }

  /** True where water stands (river bed, pond). */
  isWater(x: number, z: number): boolean {
    if (!this.river || !this.inside(x, z)) return false;
    return this.heightAt(x, z) < this.river.level - 0.05;
  }

  /** True on a road, street, yard or rail ballast: ground a vehicle can stand on without leaving marks. */
  isHard(x: number, z: number): boolean {
    return this.roadAt(x, z) > 0.5 || this.hardAt(x, z) > 0.5;
  }

  /** Nearest road centreline distance, for tracks that must start from a road. */
  distanceToRoad(x: number, z: number): { d: number; road: Road | null; px: number; pz: number } {
    let best = Infinity, road: Road | null = null, bx = 0, bz = 0;
    const t = { t: 0 };
    for (const r of this.roads) {
      for (let i = 1; i < r.pts.length; i++) {
        const d = distSegment(x, z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1], t);
        if (d < best) {
          best = d; road = r;
          bx = lerp(r.pts[i - 1][0], r.pts[i][0], t.t); bz = lerp(r.pts[i - 1][1], r.pts[i][1], t.t);
        }
      }
    }
    return { d: best, road, px: bx, pz: bz };
  }

  isBlocked(x: number, z: number): boolean {
    if (x < -HALF + 2 || x > HALF - 2 || z < -HALF + 2 || z > HALF - 2) return true;
    return this.blocked[Math.floor(z + HALF) * (HALF * 2) + Math.floor(x + HALF)] === 1;
  }

  // ------------------------------------------------------------------------------------------ build
  build(): this {
    const spec = this.spec;
    const n = this.noise;
    const rng = this.rng;

    // 1. Plateau.
    for (let j = 0; j < GRID; j++) {
      const z = this.cellX(j);
      for (let i = 0; i < GRID; i++) this.heights[j * GRID + i] = this.baseAt(this.cellX(i), z);
    }

    // 2. Fields and hedgerows.
    this.buildFields();

    // 3. Roads: flatten across, sink the lanes.
    for (const r of spec.roads) {
      const pts = spline(r.pts, 2);
      const half = r.width / 2;
      const cut = r.cut ?? (r.kind === 'lane' ? 0.55 : 0);
      // Height along the centreline, smoothed so the road has no dips.
      const raw = pts.map((p) => this.baseAt(p[0], p[1]));
      const smooth = raw.map((_, i) => {
        let s = 0, c = 0;
        for (let k = -6; k <= 6; k++) {
          const v = raw[clamp(i + k, 0, raw.length - 1)];
          s += v; c++;
        }
        return s / c;
      });
      const heights = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) heights[i] = smooth[i] - cut;
      const road: Road = { name: r.name, pts, half, kind: r.kind, cut, length: polylineLength(pts), heights };
      this.roads.push(road);
      const verge = r.kind === 'street' ? 1.6 : 3.2;
      this.bandAlong(pts, half + verge + 0.5, (idx, d, along) => {
        const k = clamp(Math.round(along / 2), 0, pts.length - 1);
        const w = smoothstep(half + verge, half, d);
        this.heights[idx] = lerp(this.heights[idx], heights[k], w);
        const wr = smoothstep(half + 0.7, half - 0.3, d);
        if (wr * 255 > this.wRoad[idx]) this.wRoad[idx] = Math.round(wr * 255);
      });
    }

    // 4. Rails on a low embankment of ballast.
    for (const r of spec.rails ?? []) {
      const pts = spline(r.pts, 2);
      this.rails.push({ pts, kind: r.kind });
      const raw = pts.map((p) => this.baseAt(p[0], p[1]));
      this.bandAlong(pts, 5, (idx, d, along) => {
        const k = clamp(Math.round(along / 2), 0, pts.length - 1);
        const w = smoothstep(4.4, 2.2, d);
        this.heights[idx] = lerp(this.heights[idx], raw[k] + 0.55, w);
        const wh = smoothstep(3.0, 2.2, d);
        if (wh * 255 > this.wHard[idx]) this.wHard[idx] = Math.round(wh * 255);
      });
    }

    // 5. Yards, squares and the airstrip: level ground.
    for (const y of spec.yards ?? []) {
      const rot = y.rot ?? 0;
      const h = this.baseAt(y.x, y.z);
      const reach = Math.hypot(y.w, y.d) / 2 + 6;
      const i0 = Math.max(0, Math.floor((y.x - reach + HALF) / CELL)), i1 = Math.min(GRID - 1, Math.ceil((y.x + reach + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((y.z - reach + HALF) / CELL)), j1 = Math.min(GRID - 1, Math.ceil((y.z + reach + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const sd = sdRect(this.cellX(i), this.cellX(j), y.x, y.z, y.w, y.d, rot);
        const idx = j * GRID + i;
        this.heights[idx] = lerp(this.heights[idx], h, smoothstep(5, 0, sd));
        if (y.kind === 'strip') {
          if (sd < 0.5) this.field[idx] = 3;
        } else {
          const wh = smoothstep(0.9, -0.5, sd);
          if (wh * 255 > this.wHard[idx]) this.wHard[idx] = Math.round(wh * 255);
        }
      }
    }

    // 6. Buildings: a pad under each.
    for (const b of spec.buildings) {
      const size = BUILDING_SIZES[b.type] ?? BUILDING_SIZES.house;
      const rot = b.rot ?? 0;
      const scale = b.scale ?? 1;
      const w = size.w * scale, d = size.d * scale, h = size.h * scale;
      const y = this.baseAt(b.x, b.z);
      const reach = Math.hypot(w, d) / 2 + 5;
      const i0 = Math.max(0, Math.floor((b.x - reach + HALF) / CELL)), i1 = Math.min(GRID - 1, Math.ceil((b.x + reach + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((b.z - reach + HALF) / CELL)), j1 = Math.min(GRID - 1, Math.ceil((b.z + reach + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const sd = sdRect(this.cellX(i), this.cellX(j), b.x, b.z, w, d, rot);
        const idx = j * GRID + i;
        this.heights[idx] = lerp(this.heights[idx], y, smoothstep(3.5, 0, sd));
      }
      this.buildings.push({ type: b.type, x: b.x, z: b.z, rot, w, d, h, variant: rng.int(0, 2), y });
    }

    // 7. River: flatten the valley floor, then cut the bed.
    if (spec.river) {
      const pts = spline(spec.river.pts, 2);
      const half = spec.river.width / 2;
      let sum = 0;
      for (const p of pts) sum += this.baseAt(p[0], p[1]);
      const level = spec.river.level ?? sum / pts.length - 1.4;
      this.river = { pts, half, level };
      this.bridges = (spec.bridges ?? []).map((b) => ({ ...b, level }));
      this.band(pts, half + 240, (idx, d) => {
        let h = this.heights[idx];
        h = lerp(h, level + 0.9, smoothstep(half + 55, half + 6, d) * 0.92);
        // No field beside the river lies lower than the water: nothing floods but the bed.
        if (d > half + 1.5) {
          const floor = level + 0.55;
          if (h < floor) h = lerp(h, floor, smoothstep(half + 1.5, half + 9, d));
        }
        h = lerp(h, level - 2.6, smoothstep(half + 1.5, half - 6, d));
        this.heights[idx] = h;
        const wet = smoothstep(half + 3.5, half + 0.4, d);
        if (wet * 255 > this.wWet[idx]) this.wWet[idx] = Math.round(wet * 255);
        if (d < half + 2) {
          this.wRoad[idx] = 0; this.wHard[idx] = 0;
        }
      });
    }

    // 8. Hedge banks, last, so they sit on top of everything.
    for (const hedge of this.hedges) {
      this.band(hedge.pts, 3.4, (idx, d) => {
        const vary = 1 + 0.25 * n.noise2(this.cellX(idx % GRID) / 9, this.cellX(Math.floor(idx / GRID)) / 9);
        this.heights[idx] += hedge.bank * vary * smoothstep(3.2, 0.9, d);
        const wb = smoothstep(2.4, 1.2, d);
        if (wb * 255 > this.wBank[idx]) this.wBank[idx] = Math.round(wb * 255);
      });
    }

    // 9. Trees: on the hedges, along the roads, in the woods, a few alone in the fields.
    this.placeTrees();

    // 10. What can be walked on.
    this.buildBlocked();

    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < this.heights.length; i++) {
      const h = this.heights[i];
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }
    this.minY = minY;
    this.maxY = maxY;
    return this;
  }

  // ------------------------------------------------------------------------------------------ fields
  private buildFields() {
    const spec = this.spec;
    const rng = this.rng;
    const n = this.noise;
    const f = spec.fields;
    const step = 2;
    const B = 240;
    const size = Math.round((B * 2) / step);
    const ids = new Int16Array(size * size).fill(-1);
    const seeds: Vec2[] = [];
    if (f) {
      const S = f.spacing;
      const count = Math.ceil((B * 2) / S) + 1;
      for (let j = 0; j < count; j++) for (let i = 0; i < count; i++) {
        const x = -B + (i + 0.5 + (rng.next() - 0.5) * 0.8) * S;
        const z = -B + (j + 0.5 + (rng.next() - 0.5) * 0.8) * S;
        if (f.skip && f.skip(x, z)) continue;
        seeds.push([x, z]);
      }
    }
    for (let j = 0; j < size; j++) {
      const z = -B + (j + 0.5) * step;
      for (let i = 0; i < size; i++) {
        const x = -B + (i + 0.5) * step;
        let best = Infinity, id = -1;
        for (let s = 0; s < seeds.length; s++) {
          const d = dist2(x, z, seeds[s][0], seeds[s][1]);
          if (d < best) { best = d; id = s; }
        }
        ids[j * size + i] = id;
      }
    }
    // Spread the coarse field map over the fine grid (each coarse cell covers four by four fine cells).
    for (let j = 0; j < GRID; j++) {
      const cj = Math.floor((this.cellX(j) + B) / step);
      if (cj < 0 || cj >= size) continue;
      for (let i = 0; i < GRID; i++) {
        const ci = Math.floor((this.cellX(i) + B) / step);
        if (ci < 0 || ci >= size) continue;
        const id = ids[cj * size + ci];
        if (id >= 0) this.fieldId[j * GRID + i] = id;
      }
    }
    // Field kinds.
    const kinds: FieldKind[] = seeds.map(() => {
      const r = rng.next();
      return r < 0.52 ? 'pasture' : r < 0.76 ? 'meadow' : 'stubble';
    });
    seeds.forEach((s, id) => this.fields.push({ id, kind: kinds[id], x: s[0], z: s[1] }));
    for (let idx = 0; idx < this.fieldId.length; idx++) {
      const id = this.fieldId[idx];
      this.field[idx] = id >= 0 ? FIELD_INDEX[kinds[id]] : 0;
    }

    // Hedgerows along the Voronoi edges.
    if (!f) return;
    // A boundary point sits on the shared edge of two neighbouring coarse cells.
    interface Node { x: number; z: number; a: number; b: number; link: number[]; index: number }
    const nodes: Node[] = [];
    const hMap = new Map<string, number>(); // horizontal edges (between (i,j) and (i+1,j))
    const vMap = new Map<string, number>(); // vertical edges (between (i,j) and (i,j+1))
    const idAt = (i: number, j: number) => (i < 0 || j < 0 || i >= size || j >= size ? -2 : ids[j * size + i]);
    const push = (x: number, z: number, a: number, b: number) => {
      nodes.push({ x, z, a, b, link: [], index: nodes.length });
      return nodes.length - 1;
    };
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const a = idAt(i, j);
      const b = idAt(i + 1, j);
      if (a !== b && a >= 0 && b >= 0) hMap.set(`${i},${j}`, push(-B + (i + 1) * step, -B + (j + 0.5) * step, a, b));
      const c = idAt(i, j + 1);
      if (a !== c && a >= 0 && c >= 0) vMap.set(`${i},${j}`, push(-B + (i + 0.5) * step, -B + (j + 1) * step, a, c));
    }
    const same = (p: Node, q: Node) => (p.a === q.a && p.b === q.b) || (p.a === q.b && p.b === q.a);
    // At each lattice corner the four edge midpoints around it: join the ones that separate the same two fields.
    for (let j = 0; j <= size; j++) for (let i = 0; i <= size; i++) {
      // The two cell edges above and below this corner (h) and the two left and right of it (v).
      const around = [hMap.get(`${i - 1},${j - 1}`), hMap.get(`${i - 1},${j}`), vMap.get(`${i - 1},${j - 1}`), vMap.get(`${i},${j - 1}`)]
        .filter((v): v is number => v !== undefined)
        .map((v) => nodes[v]);
      for (let p = 0; p < around.length; p++) for (let q = p + 1; q < around.length; q++) {
        if (same(around[p], around[q])) {
          around[p].link.push(around[q].index);
          around[q].link.push(around[p].index);
        }
      }
    }
    const used = new Uint8Array(nodes.length);
    const chains: Vec2[][] = [];
    const walk = (start: number) => {
      const chain: Vec2[] = [];
      let cur = start, prev = -1;
      while (cur >= 0 && !used[cur]) {
        used[cur] = 1;
        chain.push([nodes[cur].x, nodes[cur].z]);
        const next = nodes[cur].link.find((v) => v !== prev && !used[v]);
        prev = cur;
        cur = next ?? -1;
      }
      if (chain.length >= 4) chains.push(chain);
    };
    for (let i = 0; i < nodes.length; i++) if (!used[i] && nodes[i].link.length !== 2) walk(i);
    for (let i = 0; i < nodes.length; i++) if (!used[i]) walk(i);

    // Smooth, wobble, and cut the chains where roads, buildings and clearings leave no room.
    const blockers = (x: number, z: number): boolean => {
      for (const r of spec.roads) {
        const pts = r.pts;
        // Cheap reject using control points before the exact test.
        let near = false;
        for (const p of pts) if (dist2(x, z, p[0], p[1]) < 60 * 60) { near = true; break; }
        if (near && distToPolyline(x, z, pts) < r.width / 2 + 5.5) return true;
      }
      for (const b of this.buildings) {
        const size2 = BUILDING_SIZES[b.type] ?? BUILDING_SIZES.house;
        if (sdRect(x, z, b.x, b.z, size2.w + 16, size2.d + 16, b.rot ?? 0) < 0) return true;
      }
      for (const y of spec.yards ?? []) if (sdRect(x, z, y.x, y.z, y.w + 8, y.d + 8, y.rot ?? 0) < 0) return true;
      for (const c of spec.clearings ?? []) if (dist2(x, z, c.x, c.z) < c.r * c.r) return true;
      if (spec.river) {
        let near = false;
        for (const p of spec.river.pts) if (dist2(x, z, p[0], p[1]) < 70 * 70) { near = true; break; }
        if (near && distToPolyline(x, z, spline(spec.river.pts, 6)) < spec.river.width / 2 + 9) return true;
      }
      for (const r of spec.rails ?? []) if (distToPolyline(x, z, spline(r.pts, 6)) < 7) return true;
      if (dist2(x, z, spec.spawn.x, spec.spawn.z) < 64) return true;
      return false;
    };
    for (const chain of chains) {
      let pts = resample(chaikin(chain, 2), 2);
      // Wobble across the line so no hedge is ruler-straight.
      pts = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        const tx = b[0] - a[0], tz = b[1] - a[1];
        const len = Math.hypot(tx, tz) || 1;
        const w = n.noise2(p[0] / 23, p[1] / 23) * 2.6 + n.noise2(p[0] / 7 + 5, p[1] / 7) * 0.8;
        return [p[0] + (-tz / len) * w, p[1] + (tx / len) * w] as Vec2;
      });
      pts = resample(pts, 2);
      // Split at blockers.
      let run: Vec2[] = [];
      const flush = () => {
        if (run.length >= 8) {
          // Trim the ends so every corner is a gateway.
          const trimmed = run.slice(2, run.length - 2);
          const length = polylineLength(trimmed);
          if (length >= 16) {
            // A field gate somewhere along most hedges.
            let pieces = [trimmed];
            if (rng.chance(0.55) && trimmed.length > 24) {
              const cut = rng.int(8, trimmed.length - 9);
              pieces = [trimmed.slice(0, cut - 2), trimmed.slice(cut + 3)];
            }
            for (const piece of pieces) {
              if (piece.length >= 8) this.hedges.push({ pts: piece, bank: 1.1 + rng.next() * 0.5, length: polylineLength(piece) });
            }
          }
        }
        run = [];
      };
      for (const p of pts) {
        if (blockers(p[0], p[1])) flush();
        else run.push(p);
      }
      flush();
    }

    // Sunken lanes get a hedge on each side, in stretches with gateways between.
    for (const r of spec.roads) {
      if (!r.sideHedges) continue;
      const road = this.roads.find((q) => q.name === r.name);
      if (!road) continue;
      for (const side of [-1, 1]) {
        let run: Vec2[] = [];
        const flush = () => {
          if (run.length >= 10) this.hedges.push({ pts: run, bank: 1.0 + rng.next() * 0.4, length: polylineLength(run) });
          run = [];
        };
        const s0 = rng.range(20, 60);
        const total = road.length;
        for (let s = s0; s < total - 20; s += 2) {
          const p = pointAt(road.pts, s);
          const off = road.half + 4.2;
          const x = p.x + Math.cos(p.heading) * off * side;
          const z = p.z - Math.sin(p.heading) * off * side;
          const gate = Math.floor(s / 90) !== Math.floor((s - 2) / 90); // a gateway every 90 m
          const blocked = blockers(x, z) || this.nearHedge(x, z, 7);
          if (gate || blocked || Math.abs(x) > HALF - 12 || Math.abs(z) > HALF - 12) flush();
          else run.push([x, z]);
        }
        flush();
      }
    }
  }

  private nearHedge(x: number, z: number, r: number): boolean {
    for (const h of this.hedges) {
      for (let i = 0; i < h.pts.length; i += 3) {
        if (dist2(x, z, h.pts[i][0], h.pts[i][1]) < r * r) return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------------------------------ trees
  private placeTrees() {
    const rng = this.rng;
    const spec = this.spec;
    const add = (x: number, z: number, species: string, scale = 1) => {
      if (!this.inside(x, z) || Math.abs(x) > HALF - 6 || Math.abs(z) > HALF - 6) return;
      for (const b of this.buildings) if (dist2(x, z, b.x, b.z) < 100) return;
      const near = this.distanceToRoad(x, z);
      if (near.d < near.road!.half + 2.2) return;
      this.trees.push({ x, z, species, scale });
    };
    // Along the hedges: an oak or beech every so often, the odd poplar.
    for (const h of this.hedges) {
      let s = rng.range(4, 22);
      while (s < h.length - 4) {
        const p = pointAt(h.pts, s);
        const r = rng.next();
        add(p.x + rng.range(-0.6, 0.6), p.z + rng.range(-0.6, 0.6), r < 0.55 ? 'oak' : r < 0.85 ? 'beech' : 'poplar', rng.range(0.8, 1.25));
        s += rng.range(13, 44);
      }
    }
    // Poplars in a row along the main road, the way French roads were planted.
    for (const road of this.roads) {
      if (road.kind !== 'road') continue;
      for (const side of [-1, 1]) {
        for (let s = rng.range(10, 30); s < road.length - 10; s += rng.range(15, 21)) {
          if (rng.chance(0.3)) continue;
          const p = pointAt(road.pts, s);
          const off = road.half + 5.5;
          add(p.x + Math.cos(p.heading) * off * side, p.z - Math.sin(p.heading) * off * side, 'poplar', rng.range(0.9, 1.15));
        }
      }
    }
    // Woods.
    for (const f of spec.forest ?? []) {
      const rot = f.rot ?? 0;
      const c = Math.cos(rot), s = Math.sin(rot);
      const reach = Math.max(f.rx, f.rz) + 6;
      for (let z = f.z - reach; z < f.z + reach; z += 7.5) for (let x = f.x - reach; x < f.x + reach; x += 7.5) {
        const px = x + rng.range(-3.6, 3.6), pz = z + rng.range(-3.6, 3.6);
        const lx = ((px - f.x) * c - (pz - f.z) * s) / f.rx, lz = ((px - f.x) * s + (pz - f.z) * c) / f.rz;
        const d = Math.sqrt(lx * lx + lz * lz) + this.noise.noise2(px / 40, pz / 40) * 0.22;
        if (d > 1 || rng.next() > 0.92) continue;
        if (this.bankAt(px, pz) > 0.3 || this.hardAt(px, pz) > 0.2 || this.roadAt(px, pz) > 0.2 || this.wetAt(px, pz) > 0.2) continue;
        for (const cl of spec.clearings ?? []) if (dist2(px, pz, cl.x, cl.z) < cl.r * cl.r) continue;
        const r = rng.next();
        add(px, pz, r < 0.5 ? 'oak' : r < 0.8 ? 'beech' : r < 0.9 ? 'birch' : 'pine', rng.range(0.85, 1.35));
      }
    }
    // A few alone in the fields and by the farm.
    for (let i = 0; i < 46; i++) {
      const x = rng.range(-HALF + 20, HALF - 20), z = rng.range(-HALF + 20, HALF - 20);
      if (this.roadAt(x, z) > 0 || this.hardAt(x, z) > 0 || this.wetAt(x, z) > 0 || this.bankAt(x, z) > 0.1) continue;
      for (const cl of spec.clearings ?? []) if (dist2(x, z, cl.x, cl.z) < cl.r * cl.r) continue;
      if (this.nearHedge(x, z, 9)) continue;
      add(x, z, rng.chance(0.7) ? 'oak' : 'birch', rng.range(0.9, 1.3));
    }
  }

  /** 0..1: how wooded a spot is (used to paint the far hills as forest and to keep grass out of the woods). */
  forestAt(x: number, z: number): number {
    let w = 0;
    for (const f of this.spec.forest ?? []) {
      const rot = f.rot ?? 0;
      const c = Math.cos(rot), s = Math.sin(rot);
      const lx = ((x - f.x) * c - (z - f.z) * s) / f.rx, lz = ((x - f.x) * s + (z - f.z) * c) / f.rz;
      const d = Math.sqrt(lx * lx + lz * lz) + this.noise.noise2(x / 40, z / 40) * 0.22;
      w = Math.max(w, smoothstep(1.02, 0.9, d));
    }
    return w;
  }

  // ------------------------------------------------------------------------------------------ walkability
  private buildBlocked() {
    const size = HALF * 2;
    const blocked = this.blocked;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = -HALF + i + 0.5, z = -HALF + j + 0.5;
      let b = 0;
      if (this.isWater(x, z)) b = 1;
      if (this.slopeAt(x, z) > 0.22) b = 1;
      blocked[j * size + i] = b;
    }
    const block = (x: number, z: number, r: number) => {
      const i0 = Math.floor(x - r + HALF), i1 = Math.floor(x + r + HALF);
      const j0 = Math.floor(z - r + HALF), j1 = Math.floor(z + r + HALF);
      for (let j = Math.max(0, j0); j <= Math.min(size - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(size - 1, i1); i++) {
        const cx = -HALF + i + 0.5, cz = -HALF + j + 0.5;
        if (dist2(cx, cz, x, z) <= r * r) blocked[j * size + i] = 1;
      }
    };
    for (const h of this.hedges) for (const p of h.pts) block(p[0], p[1], 1.7);
    for (const t of this.trees) block(t.x, t.z, 0.7);
    for (const b of this.buildings) {
      const c = Math.cos(b.rot), s = Math.sin(b.rot);
      const reach = Math.hypot(b.w, b.d) / 2 + 1;
      for (let dz = -reach; dz <= reach; dz += 0.5) for (let dx = -reach; dx <= reach; dx += 0.5) {
        const lx = dx * c + dz * s, lz = -dx * s + dz * c;
        if (Math.abs(lx) <= b.w / 2 + 0.45 && Math.abs(lz) <= b.d / 2 + 0.45) blocked[Math.floor(b.z + dz + HALF) * size + Math.floor(b.x + dx + HALF)] = 1;
      }
    }
    // Bridge decks carry you over the water.
    for (const br of this.bridges) {
      const c = Math.cos(br.rot), s = Math.sin(br.rot);
      for (let dz = -br.length / 2 - 3; dz <= br.length / 2 + 3; dz += 0.5) for (let dx = -br.width / 2; dx <= br.width / 2; dx += 0.5) {
        const lx = dx * c + dz * s, lz = -dx * s + dz * c;
        if (Math.abs(lx) <= br.width / 2 && Math.abs(lz) <= br.length / 2 + 3) {
          const i = Math.floor(br.x + dx + HALF), j = Math.floor(br.z + dz + HALF);
          if (i >= 0 && j >= 0 && i < size && j < size) blocked[j * size + i] = 0;
        }
      }
    }
  }

  /** True where a vehicle or a prop may be put: on the field, not in the hedge, water, a building or the road. */
  canPlace(x: number, z: number, radius = 2.5): { ok: boolean; reason: string } {
    if (Math.abs(x) > PLAY || Math.abs(z) > PLAY) return { ok: false, reason: 'Outside the area of operations' };
    if (this.isWater(x, z) || this.wetAt(x, z) > 0.5) return { ok: false, reason: 'In the water' };
    if (this.slopeAt(x, z) > 0.16) return { ok: false, reason: 'Too steep' };
    for (const b of this.buildings) {
      if (sdRect(x, z, b.x, b.z, b.w + radius * 2, b.d + radius * 2, b.rot) < 0) return { ok: false, reason: 'Inside a building' };
    }
    const size = HALF * 2;
    for (let a = 0; a < 8; a++) {
      const px = x + Math.cos((a / 8) * Math.PI * 2) * radius, pz = z + Math.sin((a / 8) * Math.PI * 2) * radius;
      if (this.bankAt(px, pz) > 0.45) return { ok: false, reason: 'In the hedgerow' };
      const idx = Math.floor(pz + HALF) * size + Math.floor(px + HALF);
      if (this.blocked[idx]) return { ok: false, reason: 'Blocked' };
    }
    return { ok: true, reason: '' };
  }
}
