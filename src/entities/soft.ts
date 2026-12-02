// Soft bodies for the rubber decoys. A decoy is described as signed distance primitives (rounded boxes,
// extruded profiles, ellipsoids, capsules, wheels) blended with a smooth union, then meshed once with naive
// surface nets. The blend gives the welded, pillowy joins of inflated fabric; per-vertex attributes carry the
// colour, the part tag the decoy shader uses (body, drooping part), a crease amount (how deep in a join the
// skin sits, where it wrinkles) and planar decal coordinates for painted markings.
//
// Thin round parts (gun barrels, struts) are added as smooth tubes, which the grid could not resolve.
import * as THREE from 'three/webgpu';

type V3 = [number, number, number];

export interface SoftOpts {
  color: number[];
  /** 0 body, 1..2.5 a drooping part (how far along), 3 running gear. */
  part?: number;
  mat?: number;
  /** Smooth-union radius with what was added before. */
  blend?: number;
  /** Carve this shape out instead of adding it. */
  sub?: boolean;
  /** Painted marking: decal plane facing ±axis, centred at `c`, `size` is the star radius. */
  decal?: { axis: 'x' | 'y'; c: V3; size: number; ring?: boolean };
}

interface Prim {
  f: (x: number, y: number, z: number) => number;
  box: number[];
  o: Required<Omit<SoftOpts, 'decal'>> & { decal?: SoftOpts['decal'] };
}

const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** A rigid transform as a plain function from world to local. */
function frame(c: V3, rotY = 0, rotX = 0, rotZ = 0) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')).setPosition(c[0], c[1], c[2]).invert();
  const e = m.elements;
  return (x: number, y: number, z: number, out: number[]) => {
    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  };
}

function polySdf(poly: [number, number][], px: number, py: number) {
  let d = Infinity, s = 1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    const ex = bx - ax, ey = by - ay, wx = px - ax, wy = py - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const dx = wx - ex * t, dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    const c1 = py >= ay, c2 = py < by, c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

export class SoftShape {
  prims: Prim[] = [];
  private tubes: { pos: number[]; nor: number[]; col: number[]; mat: number[]; part: number[]; idx: number[] } = { pos: [], nor: [], col: [], mat: [], part: [], idx: [] };

  private add(f: Prim['f'], box: number[], o: SoftOpts) {
    const k = o.blend ?? 0.06;
    this.prims.push({ f, box, o: { color: o.color, part: o.part ?? 0, mat: o.mat ?? 0, blend: k, sub: o.sub ?? false, decal: o.decal } });
  }

  /** Rounded box by centre and full size, turned by rotY (about Y) then pitched by rotX. */
  box(c: V3, size: V3, r: number, o: SoftOpts, rotY = 0, rotX = 0, rotZ = 0) {
    const hx = size[0] / 2 - r, hy = size[1] / 2 - r, hz = size[2] / 2 - r;
    const T = frame(c, rotY, rotX, rotZ), q = [0, 0, 0];
    const f = (x: number, y: number, z: number) => {
      T(x, y, z, q);
      const ax = Math.abs(q[0]) - hx, ay = Math.abs(q[1]) - hy, az = Math.abs(q[2]) - hz;
      const mx = Math.max(ax, 0), my = Math.max(ay, 0), mz = Math.max(az, 0);
      return Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(ax, ay, az), 0) - r;
    };
    const ext = Math.hypot(size[0], size[1], size[2]) / 2;
    const tilted = rotY || rotX || rotZ;
    this.add(f, tilted ? [c[0] - ext, c[1] - ext, c[2] - ext, c[0] + ext, c[1] + ext, c[2] + ext]
      : [c[0] - size[0] / 2, c[1] - size[1] / 2, c[2] - size[2] / 2, c[0] + size[0] / 2, c[1] + size[1] / 2, c[2] + size[2] / 2], o);
  }

  /** A side profile ([z, y] pairs) extruded across X from x0 to x1, rounded by r. */
  profile(poly: [number, number][], x0: number, x1: number, r: number, o: SoftOpts) {
    const xc = (x0 + x1) / 2, h = (x1 - x0) / 2 - r;
    const f = (x: number, y: number, z: number) => {
      const d = polySdf(poly, z, y) + r;
      const w = Math.abs(x - xc) - h;
      const a = Math.max(d, 0), b = Math.max(w, 0);
      return Math.min(Math.max(d, w), 0) + Math.sqrt(a * a + b * b) - r;
    };
    let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [z, y] of poly) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this.add(f, [x0, y0, z0, x1, y1, z1], o);
  }

  /** A front profile ([x, y] pairs) extruded along Z from z0 to z1, rounded by r. */
  profileZ(poly: [number, number][], z0: number, z1: number, r: number, o: SoftOpts) {
    const zc = (z0 + z1) / 2, h = (z1 - z0) / 2 - r;
    const f = (x: number, y: number, z: number) => {
      const d = polySdf(poly, x, y) + r;
      const w = Math.abs(z - zc) - h;
      const a = Math.max(d, 0), b = Math.max(w, 0);
      return Math.min(Math.max(d, w), 0) + Math.sqrt(a * a + b * b) - r;
    };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this.add(f, [x0, y0, z0, x1, y1, z1], o);
  }

  ellipsoid(c: V3, r: V3, o: SoftOpts, rotY = 0, rotX = 0) {
    const T = frame(c, rotY, rotX), q = [0, 0, 0];
    const f = (x: number, y: number, z: number) => {
      T(x, y, z, q);
      const a = q[0] / r[0], b = q[1] / r[1], cc = q[2] / r[2];
      const k0 = Math.sqrt(a * a + b * b + cc * cc);
      const k1 = Math.sqrt((a / r[0]) ** 2 + (b / r[1]) ** 2 + (cc / r[2]) ** 2);
      return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
    };
    const m = Math.max(r[0], r[1], r[2]);
    this.add(f, rotY || rotX ? [c[0] - m, c[1] - m, c[2] - m, c[0] + m, c[1] + m, c[2] + m] : [c[0] - r[0], c[1] - r[1], c[2] - r[2], c[0] + r[0], c[1] + r[1], c[2] + r[2]], o);
  }

  capsule(a: V3, b: V3, r: number, o: SoftOpts, rb = r) {
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    const ll = ex * ex + ey * ey + ez * ez || 1;
    const f = (x: number, y: number, z: number) => {
      const wx = x - a[0], wy = y - a[1], wz = z - a[2];
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / ll));
      const dx = wx - ex * t, dy = wy - ey * t, dz = wz - ez * t;
      return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r + (rb - r) * t);
    };
    const m = Math.max(r, rb);
    this.add(f, [Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.min(a[2], b[2]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m, Math.max(a[2], b[2]) + m], o);
  }

  /** A rounded cylinder (a tyre, a road wheel) with its axle along X, or along Y when `upright`. */
  wheel(c: V3, radius: number, width: number, r: number, o: SoftOpts, upright = false) {
    const h = width / 2 - r, rr = radius - r;
    const f = (x: number, y: number, z: number) => {
      const lx = x - c[0], ly = y - c[1], lz = z - c[2];
      const radial = upright ? Math.hypot(lx, lz) : Math.hypot(ly, lz);
      const axial = upright ? ly : lx;
      const dx = radial - rr, dy = Math.abs(axial) - h;
      const a = Math.max(dx, 0), b = Math.max(dy, 0);
      return Math.min(Math.max(dx, dy), 0) + Math.sqrt(a * a + b * b) - r;
    };
    const w = width / 2;
    this.add(f, upright ? [c[0] - radius, c[1] - w, c[2] - radius, c[0] + radius, c[1] + w, c[2] + radius] : [c[0] - w, c[1] - radius, c[2] - radius, c[0] + w, c[1] + radius, c[2] + radius], o);
  }

  /**
   * A smooth tube through points, with a radius per point. `part` may be a function of the position along
   * the tube (0..1), for barrels that droop more toward the muzzle.
   */
  tube(path: V3[], radii: number[], seg: number, color: number[], part: number | ((t: number) => number) = 0, mat = 0) {
    const T = this.tubes;
    const base = T.pos.length / 3;
    const n = path.length;
    let total = 0;
    const along = [0];
    for (let i = 1; i < n; i++) { total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]); along.push(total); }
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), ref = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
      tan.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (Math.abs(tan.dot(ref)) > 0.95) ref.set(1, 0, 0);
      side.crossVectors(tan, ref).normalize();
      up.crossVectors(side, tan).normalize();
      const pt = typeof part === 'function' ? part(along[i] / (total || 1)) : part;
      for (let k = 0; k < seg; k++) {
        const ang = (k / seg) * Math.PI * 2;
        const cx = Math.cos(ang), cy = Math.sin(ang);
        const nx = side.x * cx + up.x * cy, ny = side.y * cx + up.y * cy, nz = side.z * cx + up.z * cy;
        T.pos.push(path[i][0] + nx * radii[i], path[i][1] + ny * radii[i], path[i][2] + nz * radii[i]);
        T.nor.push(nx, ny, nz);
        T.col.push(color[0], color[1], color[2]);
        T.mat.push(mat);
        T.part.push(pt);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) {
      const a = base + i * seg + k, b = base + i * seg + ((k + 1) % seg), c = a + seg, d = b + seg;
      T.idx.push(a, c, b, b, c, d);
    }
    // End caps: a small dome at each end.
    for (const end of [0, n - 1]) {
      const p = path[end];
      const q = path[end === 0 ? 1 : n - 2];
      const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], dl = Math.hypot(dx, dy, dz) || 1;
      const ci = T.pos.length / 3;
      T.pos.push(p[0] + (dx / dl) * radii[end] * 0.4, p[1] + (dy / dl) * radii[end] * 0.4, p[2] + (dz / dl) * radii[end] * 0.4);
      T.nor.push(dx / dl, dy / dl, dz / dl);
      T.col.push(color[0], color[1], color[2]);
      T.mat.push(mat);
      T.part.push(typeof part === 'function' ? part(end === 0 ? 0 : 1) : part);
      const ring = base + end * seg;
      for (let k = 0; k < seg; k++) {
        const a = ring + k, b = ring + ((k + 1) % seg);
        if (end === 0) T.idx.push(ci, a, b); else T.idx.push(ci, b, a);
      }
    }
  }

  /** The signed distance at a point, and which primitive is nearest (for colour) and how deep in a join it sits. */
  private evaluate(x: number, y: number, z: number, info?: { best: number; crease: number }) {
    let d = 1e9, hard = 1e9, best = -1, bestD = 1e9;
    const P = this.prims;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], b = p.box, k = p.o.blend + 0.12;
      const ox = Math.max(b[0] - k - x, 0, x - b[3] - k), oy = Math.max(b[1] - k - y, 0, y - b[4] - k), oz = Math.max(b[2] - k - z, 0, z - b[5] - k);
      if (p.o.sub) {
        if (ox > 0 || oy > 0 || oz > 0) continue;
        d = smax(d, -p.f(x, y, z), p.o.blend);
        continue;
      }
      const di = ox > 0 || oy > 0 || oz > 0 ? Math.sqrt(ox * ox + oy * oy + oz * oz) + 0.12 : p.f(x, y, z);
      if (di < bestD) { bestD = di; best = i; }
      d = smin(d, di, p.o.blend);
      hard = Math.min(hard, di);
    }
    if (info) { info.best = best; info.crease = Math.min(1, Math.max(0, (hard - d) / 0.04)); }
    return d;
  }

  /** Meshes the shape on a grid of `cell` metres and appends the tubes. */
  build(cell = 0.055): THREE.BufferGeometry {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const p of this.prims) {
      if (p.o.sub) continue;
      x0 = Math.min(x0, p.box[0]); y0 = Math.min(y0, p.box[1]); z0 = Math.min(z0, p.box[2]);
      x1 = Math.max(x1, p.box[3]); y1 = Math.max(y1, p.box[4]); z1 = Math.max(z1, p.box[5]);
    }
    const pad = cell * 2 + 0.05;
    x0 -= pad; y0 = Math.max(y0 - pad, -cell * 1.5); z0 -= pad; x1 += pad; y1 += pad; z1 += pad;
    const nx = Math.ceil((x1 - x0) / cell) + 1, ny = Math.ceil((y1 - y0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
    const field = new Float32Array(nx * ny * nz);
    const I = (i: number, j: number, k: number) => i + nx * (j + ny * k);
    // A coarse pass first: far from the surface the sign is all that matters, and it cannot change within a
    // coarse cell of a sample that is further than that from the surface.
    const S = 4, cx = Math.ceil(nx / S) + 1, cy = Math.ceil(ny / S) + 1, cz = Math.ceil(nz / S) + 1;
    const coarse = new Float32Array(cx * cy * cz);
    for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
      const y = y0 + j * S * cell;
      coarse[i + cx * (j + cy * k)] = Math.max(this.evaluate(x0 + i * S * cell, y, z0 + k * S * cell), -y);
    }
    const safe = S * cell * 0.9 + cell;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = coarse[Math.round(i / S) + cx * (Math.round(j / S) + cy * Math.round(k / S))];
      if (Math.abs(c) > safe) { field[I(i, j, k)] = c; continue; }
      const y = y0 + j * cell;
      // The ground closes the shape from below, so nothing is meshed under it.
      field[I(i, j, k)] = Math.max(this.evaluate(x0 + i * cell, y, z0 + k * cell), -y);
    }
    const cellIndex = new Int32Array(nx * ny * nz).fill(-1);
    const pos: number[] = [];
    const corner = [0, 0, 0, 0, 0, 0, 0, 0];
    const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const off = (c: number) => [c & 1, (c >> 1) & 1, (c >> 2) & 1];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) {
        const [a, b, e] = off(c);
        corner[c] = field[I(i + a, j + b, k + e)];
        if (corner[c] < 0) mask |= 1 << c;
      }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const [ca, cb] of EDGES) {
        const da = corner[ca], db = corner[cb];
        if ((da < 0) === (db < 0)) continue;
        const t = da / (da - db);
        const A = off(ca), B = off(cb);
        sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t;
        cnt++;
      }
      cellIndex[I(i, j, k)] = pos.length / 3;
      pos.push(x0 + (i + sx / cnt) * cell, y0 + (j + sy / cnt) * cell, z0 + (k + sz / cnt) * cell);
    }
    // Normals from the field's gradient, then one step onto the true surface.
    const vCount = pos.length / 3;
    const nor = new Float32Array(vCount * 3);
    const e = cell * 0.5;
    const D = (x: number, y: number, z: number) => Math.max(this.evaluate(x, y, z), -y);
    for (let v = 0; v < vCount; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const d = D(x, y, z);
      let gx = D(x + e, y, z) - d, gy = D(x, y + e, z) - d, gz = D(x, y, z + e) - d;
      const gl = Math.hypot(gx, gy, gz) || 1;
      gx /= gl; gy /= gl; gz /= gl;
      if (Math.abs(d) < cell) { pos[v * 3] = x - gx * d; pos[v * 3 + 1] = y - gy * d; pos[v * 3 + 2] = z - gz * d; }
      nor[v * 3] = gx; nor[v * 3 + 1] = gy; nor[v * 3 + 2] = gz;
    }
    const idx: number[] = [];
    const quad = (a: number, b: number, c: number, d: number) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      // Face the quad along the surface normal.
      const ux = pos[c * 3] - pos[a * 3], uy = pos[c * 3 + 1] - pos[a * 3 + 1], uz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[d * 3] - pos[b * 3], vy = pos[d * 3 + 1] - pos[b * 3 + 1], vz = pos[d * 3 + 2] - pos[b * 3 + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const n = fx * (nor[a * 3] + nor[c * 3]) + fy * (nor[a * 3 + 1] + nor[c * 3 + 1]) + fz * (nor[a * 3 + 2] + nor[c * 3 + 2]);
      if (n < 0) { const t = b; b = d; d = t; }
      const dac = ux * ux + uy * uy + uz * uz, dbd = vx * vx + vy * vy + vz * vz;
      if (dac < dbd) idx.push(a, b, c, a, c, d);
      else idx.push(a, b, d, b, c, d);
    };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const inside = field[I(i, j, k)] < 0;
      if (inside !== field[I(i + 1, j, k)] < 0) quad(cellIndex[I(i, j - 1, k - 1)], cellIndex[I(i, j, k - 1)], cellIndex[I(i, j, k)], cellIndex[I(i, j - 1, k)]);
      if (inside !== field[I(i, j + 1, k)] < 0) quad(cellIndex[I(i - 1, j, k - 1)], cellIndex[I(i, j, k - 1)], cellIndex[I(i, j, k)], cellIndex[I(i - 1, j, k)]);
      if (inside !== field[I(i, j, k + 1)] < 0) quad(cellIndex[I(i - 1, j - 1, k)], cellIndex[I(i, j - 1, k)], cellIndex[I(i, j, k)], cellIndex[I(i - 1, j, k)]);
    }
    // Drop the faces that only close the shape against the ground.
    const keep: number[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if (pos[a * 3 + 1] < 0.012 && pos[b * 3 + 1] < 0.012 && pos[c * 3 + 1] < 0.012) continue;
      keep.push(a, b, c);
    }
    // Per-vertex colour, part, crease and decal from the nearest primitive.
    const col = new Float32Array(vCount * 3), mat = new Float32Array(vCount), part = new Float32Array(vCount), crease = new Float32Array(vCount), decal = new Float32Array(vCount * 3);
    const info = { best: 0, crease: 0 };
    for (let v = 0; v < vCount; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      this.evaluate(x, y, z, info);
      const p = this.prims[Math.max(0, info.best)];
      col.set(p.o.color, v * 3);
      mat[v] = p.o.mat; part[v] = p.o.part; crease[v] = info.crease;
      const dc = p.o.decal;
      if (dc) {
        const n = dc.axis === 'x' ? nor[v * 3] * Math.sign(x) : nor[v * 3 + 1];
        if (n > 0.55) {
          const u = dc.axis === 'x' ? (z - dc.c[2]) / dc.size : (x - dc.c[0]) / dc.size;
          const w = dc.axis === 'x' ? (y - dc.c[1]) / dc.size : -(z - dc.c[2]) / dc.size;
          decal[v * 3] = u; decal[v * 3 + 1] = w; decal[v * 3 + 2] = dc.ring ? 2 : 1;
        }
      }
    }
    // Merge with the tubes.
    const T = this.tubes, tv = T.pos.length / 3;
    const P = new Float32Array((vCount + tv) * 3), N = new Float32Array((vCount + tv) * 3), C = new Float32Array((vCount + tv) * 3);
    const M = new Float32Array(vCount + tv), Pa = new Float32Array(vCount + tv), Cr = new Float32Array(vCount + tv), De = new Float32Array((vCount + tv) * 3);
    P.set(pos); P.set(T.pos, vCount * 3);
    N.set(nor); N.set(T.nor, vCount * 3);
    C.set(col); C.set(T.col, vCount * 3);
    M.set(mat); M.set(T.mat, vCount);
    Pa.set(part); Pa.set(T.part, vCount);
    Cr.set(crease);
    De.set(decal);
    for (const i of T.idx) keep.push(i + vCount);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(M, 1));
    g.setAttribute('aPart', new THREE.BufferAttribute(Pa, 1));
    g.setAttribute('aCrease', new THREE.BufferAttribute(Cr, 1));
    g.setAttribute('aDecal', new THREE.BufferAttribute(De, 3));
    g.setIndex(keep);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
