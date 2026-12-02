// Finding a way across the fields: A* on a coarse grid over the layout's walkability, with an optional
// preference for roads (the bulldozer would rather drive round by road than cut across a field).
import type { Layout } from '../world/layout';
import { HALF } from '../world/layout';

export type Vec2 = [number, number];

export class NavGrid {
  readonly cell: number;
  readonly n: number;
  private blocked: Uint8Array;
  private cost: Float32Array;
  private g: Float32Array;
  private from: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint8Array;
  private search = 0;
  private heap: number[] = [];
  private f: Float32Array;

  /**
   * @param clearance  half-width of the thing travelling, metres: cells closer than this to an obstacle are closed
   * @param offroadCost  cost multiplier for a cell that is not road, yard or ballast (1 = no preference)
   */
  constructor(private layout: Layout, cell = 2, private clearance = 0.6, private offroadCost = 1) {
    this.cell = cell;
    this.n = Math.round((HALF * 2) / cell);
    const n = this.n;
    this.blocked = new Uint8Array(n * n);
    this.cost = new Float32Array(n * n);
    this.g = new Float32Array(n * n);
    this.f = new Float32Array(n * n);
    this.from = new Int32Array(n * n);
    this.stamp = new Uint32Array(n * n);
    this.closed = new Uint8Array(n * n);
    const c = clearance;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -HALF + (i + 0.5) * cell, z = -HALF + (j + 0.5) * cell;
      const k = j * n + i;
      const b = layout.isBlocked(x, z) || layout.isBlocked(x + c, z) || layout.isBlocked(x - c, z) || layout.isBlocked(x, z + c) || layout.isBlocked(x, z - c)
        || layout.isBlocked(x + c * 0.7, z + c * 0.7) || layout.isBlocked(x - c * 0.7, z + c * 0.7) || layout.isBlocked(x + c * 0.7, z - c * 0.7) || layout.isBlocked(x - c * 0.7, z - c * 0.7);
      this.blocked[k] = b ? 1 : 0;
      this.cost[k] = layout.isHard(x, z) ? 1 : offroadCost;
    }
  }

  private idx(x: number, z: number): number {
    const i = Math.max(0, Math.min(this.n - 1, Math.floor((x + HALF) / this.cell)));
    const j = Math.max(0, Math.min(this.n - 1, Math.floor((z + HALF) / this.cell)));
    return j * this.n + i;
  }

  private cx(k: number): number { return -HALF + ((k % this.n) + 0.5) * this.cell; }
  private cz(k: number): number { return -HALF + (Math.floor(k / this.n) + 0.5) * this.cell; }

  isFree(x: number, z: number): boolean {
    return this.blocked[this.idx(x, z)] === 0;
  }

  /** The nearest open cell centre to a point (the point itself if it is open). */
  nearestFree(x: number, z: number, maxR = 30): Vec2 {
    if (this.isFree(x, z)) return [x, z];
    const n = this.n;
    const k0 = this.idx(x, z);
    const i0 = k0 % n, j0 = Math.floor(k0 / n);
    const r = Math.ceil(maxR / this.cell);
    let best = -1, bestD = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const k = j * n + i;
      if (this.blocked[k]) continue;
      const d = (this.cx(k) - x) ** 2 + (this.cz(k) - z) ** 2;
      if (d < bestD) { bestD = d; best = k; }
    }
    return best < 0 ? [x, z] : [this.cx(best), this.cz(best)];
  }

  /** True if a straight walk between two points crosses no closed cell. */
  lineFree(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (this.blocked[this.idx(ax + (bx - ax) * t, az + (bz - az) * t)]) return false;
    }
    return true;
  }

  /** True if a straight drive between two points stays on road, yard or ballast the whole way. */
  lineHard(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (this.cost[this.idx(ax + (bx - ax) * t, az + (bz - az) * t)] !== 1) return false;
    }
    return true;
  }

  /**
   * A path as a short list of waypoints, or null if there is no way. With `hardOnly`, straight runs are
   * allowed only along made-up ground, so a route follows the road instead of cutting across the field.
   * The end points are snapped to open ground.
   */
  findPath(ax: number, az: number, bx: number, bz: number, hardOnly = false): Vec2[] | null {
    const start = this.idx(...this.nearestFree(ax, az));
    const goal = this.idx(...this.nearestFree(bx, bz));
    if (start === goal) return [[bx, bz]];
    const n = this.n;
    const id = ++this.search;
    const { g, f, from, stamp, closed, heap, blocked, cost } = this;
    heap.length = 0;
    const gi = goal % n, gj = Math.floor(goal / n);
    const h = (k: number) => {
      const dx = Math.abs((k % n) - gi), dz = Math.abs(Math.floor(k / n) - gj);
      return (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)) * 1.001;
    };
    const push = (k: number) => {
      heap.push(k);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (f[heap[p]] <= f[heap[i]]) break;
        const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
          if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
          if (m === i) break;
          const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m;
        }
      }
      return top;
    };
    g[start] = 0; f[start] = h(start); from[start] = -1; stamp[start] = id;
    push(start);
    let found = false;
    while (heap.length) {
      const k = pop();
      if (closed[k] === id) continue;
      closed[k] = id;
      if (k === goal) { found = true; break; }
      const i = k % n, j = Math.floor(k / n);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nk = nj * n + ni;
        if (blocked[nk] || closed[nk] === id) continue;
        // No cutting corners past a closed cell.
        if (di && dj && (blocked[j * n + ni] || blocked[nj * n + i])) continue;
        const step = (di && dj ? 1.4142 : 1) * cost[nk];
        const ng = g[k] + step;
        if (stamp[nk] !== id || ng < g[nk]) {
          g[nk] = ng; f[nk] = ng + h(nk); from[nk] = k; stamp[nk] = id;
          push(nk);
        }
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let k = goal; k !== -1; k = from[k]) cells.push(k);
    cells.reverse();
    // String-pull: drop every waypoint the traveller can walk straight past.
    const pts: Vec2[] = cells.map((k) => [this.cx(k), this.cz(k)]);
    const out: Vec2[] = [];
    let a = 0;
    while (a < pts.length - 1) {
      let b = pts.length - 1;
      while (b > a + 1 && !this.lineFree(pts[a][0], pts[a][1], pts[b][0], pts[b][1])) b--;
      if (hardOnly) while (b > a + 1 && !this.lineHard(pts[a][0], pts[a][1], pts[b][0], pts[b][1])) b--;
      out.push(pts[b]);
      a = b;
    }
    // Finish exactly where asked, if that spot is open.
    if (this.isFree(bx, bz)) out[out.length - 1] = [bx, bz];
    return out;
  }
}
