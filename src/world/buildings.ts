// Buildings and other things that stand on the land: farmhouses, barns, the church, the station, the stone
// bridge, rails and rolling stock, telegraph poles. All procedural, merged into one static mesh per mission.
//
// Vertex colours carry the material; the `aMat` attribute selects a procedural pattern in the shader
// (0 stone wall, 1 slate roof, 2 timber, 3 window glass, 4 lit window, 5 metal).
import * as THREE from 'three/webgpu';
import {
  attribute, positionWorld, fract, floor, hash, mix, smoothstep, float, vec3, vec2, vertexColor, select, max, abs, pow, normalWorld,
  texture, normalize, transformNormalToView, positionView,
} from 'three/tsl';
import { surface, type Surface } from '../render/assets';
import { lin, Rng } from '../lib/core.js';
import { Layout, pointAt, polylineLength, dist2 } from './layout';

export const MAT = { wall: 0, roof: 1, wood: 2, glass: 3, lit: 4, metal: 5 };

const STONE = [0xa59c88, 0x958e7e, 0xb3a892, 0x8d8778, 0xaea58f].map((h) => lin(h));
const PLASTER = [0xcbbfa6, 0xb9ae9a, 0xd4c8b0, 0xc4b79c].map((h) => lin(h));
const SLATE = [0x4b5059, 0x3f444d, 0x565a60, 0x454a52].map((h) => lin(h));
const TILE = [0x7c4c3a, 0x6e4436].map((h) => lin(h));
const SHUTTER = [0x5b6f7a, 0x4f6352, 0x6a5a48, 0x7a4a40].map((h) => lin(h));
const WOOD = lin(0x4a3c2e);
const DOOR = lin(0x3a2e24);
const GLASS = lin(0x0b0f15);
const LIT = lin(0xffc27a);
const IRON = lin(0x2c2a28);
const BALLAST = lin(0x6a655e);
const SLEEPER = lin(0x3c3028);

type V3 = [number, number, number];

export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  mat: number[] = [];
  idx: number[] = [];
  /** Per-vertex part tag: 0 body, 1 a part that droops (gun barrel, boom), 2 running gear (tracks, wheels). */
  part: number[] = [];
  private matrix = new THREE.Matrix4();
  private n = 0;
  /** Tag given to the vertices added from now on. */
  partId = 0;

  /** Everything added from now on is placed in this frame (rotation about Y, then translation). */
  frame(x: number, y: number, z: number, rot = 0) {
    this.matrix.makeRotationY(rot).setPosition(x, y, z);
  }

  private vert(p: V3, nx: number, ny: number, nz: number, c: number[], m: number) {
    const e = this.matrix.elements;
    this.pos.push(e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12], e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13], e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]);
    this.nor.push(e[0] * nx + e[4] * ny + e[8] * nz, e[1] * nx + e[5] * ny + e[9] * nz, e[2] * nx + e[6] * ny + e[10] * nz);
    this.col.push(c[0], c[1], c[2]);
    this.mat.push(m);
    this.part.push(this.partId);
    return this.n++;
  }

  /** Adds a face, flipping it if its normal would point toward `inside`. */
  private face(a: V3, b: V3, c: V3, d: V3, inside: V3, color: number[], m: number) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + c[0]) / 2 - inside[0], my = (a[1] + c[1]) / 2 - inside[1], mz = (a[2] + c[2]) / 2 - inside[2];
    if (nx * mx + ny * my + nz * mz >= 0) this.quad(a, b, c, d, color, m);
    else this.quad(b, a, d, c, color, m);
  }

  /**
   * A side profile ([along, up] pairs, closed polygon) extruded across the vehicle from x0 to x1.
   * Used for hulls, track runs and anything with a sloped plate.
   */
  extrude(profile: [number, number][], x0: number, x1: number, color: number[], m: number, axis: 'z' | 'x' = 'z') {
    let cz = 0, cy = 0;
    for (const [a, b] of profile) { cz += a; cy += b; }
    cz /= profile.length; cy /= profile.length;
    const P = (x: number, p: [number, number]): V3 => (axis === 'z' ? [x, p[1], p[0]] : [p[0], p[1], x]);
    const mid: V3 = axis === 'z' ? [(x0 + x1) / 2, cy, cz] : [cz, cy, (x0 + x1) / 2];
    for (let i = 0; i < profile.length; i++) {
      const p = profile[i], q = profile[(i + 1) % profile.length];
      this.face(P(x0, p), P(x1, p), P(x1, q), P(x0, q), mid, color, m);
    }
    // Caps, fanned from the centroid.
    for (const [x, out] of [[x0, -1], [x1, 1]] as [number, number][]) {
      const c = P(x, [cz, cy]);
      for (let i = 0; i < profile.length; i++) {
        const p = profile[i], q = profile[(i + 1) % profile.length];
        const a = P(x, p), b = P(x, q);
        const ux = b[0] - c[0], uy = b[1] - c[1], uz = b[2] - c[2];
        const vx = a[0] - c[0], vy = a[1] - c[1], vz = a[2] - c[2];
        const n = axis === 'z' ? uy * vz - uz * vy : uz * vx - ux * vz;
        if (n * out >= 0) this.tri(c, b, a, color, m);
        else this.tri(c, a, b, color, m);
      }
    }
  }

  /** Rectangular sections set along Z and skinned together: { z, half width, bottom, top }. */
  loft(sections: { z: number; hw: number; y0: number; y1: number }[], color: number[], m: number, cap = true) {
    const ring = (s: { z: number; hw: number; y0: number; y1: number }): V3[] => [[-s.hw, s.y0, s.z], [s.hw, s.y0, s.z], [s.hw, s.y1, s.z], [-s.hw, s.y1, s.z]];
    for (let i = 0; i < sections.length - 1; i++) {
      const a = sections[i], b = sections[i + 1];
      const ra = ring(a), rb = ring(b);
      const mid: V3 = [0, (a.y0 + a.y1 + b.y0 + b.y1) / 4, (a.z + b.z) / 2];
      for (let k = 0; k < 4; k++) this.face(ra[k], ra[(k + 1) % 4], rb[(k + 1) % 4], rb[k], mid, color, m);
    }
    if (cap) {
      for (const [s, dir] of [[sections[0], -1], [sections[sections.length - 1], 1]] as any[]) {
        const r = ring(s);
        const mid: V3 = [0, (s.y0 + s.y1) / 2, s.z - dir];
        this.face(r[0], r[1], r[2], r[3], mid, color, m);
      }
    }
  }

  /** Round sections along Z: { z, radius x, radius y, centre y }. Fuselages, turrets, barrels. */
  loftRound(sections: { z: number; rx: number; ry: number; cy: number }[], seg: number, color: number[], m: number, cap = true) {
    const ring = (s: { z: number; rx: number; ry: number; cy: number }): V3[] => {
      const out: V3[] = [];
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        out.push([Math.cos(a) * s.rx, s.cy + Math.sin(a) * s.ry, s.z]);
      }
      return out;
    };
    for (let i = 0; i < sections.length - 1; i++) {
      const a = sections[i], b = sections[i + 1];
      const ra = ring(a), rb = ring(b);
      const mid: V3 = [0, (a.cy + b.cy) / 2, (a.z + b.z) / 2];
      for (let k = 0; k < seg; k++) this.face(ra[k], ra[(k + 1) % seg], rb[(k + 1) % seg], rb[k], mid, color, m);
    }
    if (cap) {
      for (const [s, dir] of [[sections[0], -1], [sections[sections.length - 1], 1]] as any[]) {
        const r = ring(s);
        const mid: V3 = [0, s.cy, s.z - dir];
        for (let k = 0; k < seg; k++) this.face([0, s.cy, s.z], r[k], r[(k + 1) % seg], r[(k + 1) % seg], mid, color, m);
      }
    }
  }

  /** A bar between two points, `w` wide and `h` tall (w lies across the bar, h stands up). */
  beam(a: V3, b: V3, w: number, h: number, color: number[], m: number) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const d = [dx / len, dy / len, dz / len];
    // side = up x d, flattened; up2 = d x side.
    let sx = d[2], sz = -d[0];
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-4) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
    const ux = d[1] * sz, uy = d[2] * sx - d[0] * sz, uz = -d[1] * sx;
    const c = (t: number, i: number, j: number): V3 => {
      const o = t === 0 ? a : b;
      return [o[0] + (sx * i * w) / 2 + (ux * j * h) / 2, o[1] + (uy * j * h) / 2, o[2] + (sz * i * w) / 2 + (uz * j * h) / 2];
    };
    const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    this.face(c(0, -1, -1), c(1, -1, -1), c(1, -1, 1), c(0, -1, 1), mid, color, m);
    this.face(c(0, 1, -1), c(1, 1, -1), c(1, 1, 1), c(0, 1, 1), mid, color, m);
    this.face(c(0, -1, -1), c(1, -1, -1), c(1, 1, -1), c(0, 1, -1), mid, color, m);
    this.face(c(0, -1, 1), c(1, -1, 1), c(1, 1, 1), c(0, 1, 1), mid, color, m);
    this.face(c(0, -1, -1), c(0, 1, -1), c(0, 1, 1), c(0, -1, 1), mid, color, m);
    this.face(c(1, -1, -1), c(1, 1, -1), c(1, 1, 1), c(1, -1, 1), mid, color, m);
  }

  /** A wheel or roller lying on its side: a short cylinder whose axle runs across the vehicle (along X). */
  wheel(cx: number, cy: number, cz: number, r: number, width: number, color: number[], m: number, seg = 10) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const y0 = cy + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, y1 = cy + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
      const xa = cx - width / 2, xb = cx + width / 2;
      this.face([xa, y0, z0], [xb, y0, z0], [xb, y1, z1], [xa, y1, z1], [cx, cy, cz], color, m);
      this.face([xb, cy, cz], [xb, y0, z0], [xb, y1, z1], [xb, y1, z1], [cx - 1, cy, cz], color, m);
      this.face([xa, cy, cz], [xa, y0, z0], [xa, y1, z1], [xa, y1, z1], [cx + 1, cy, cz], color, m);
    }
  }


  /** Corners counter-clockwise seen from the front. */
  quad(a: V3, b: V3, c: V3, d: V3, color: number[], m: number) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const i = this.vert(a, nx, ny, nz, color, m);
    this.vert(b, nx, ny, nz, color, m);
    this.vert(c, nx, ny, nz, color, m);
    this.vert(d, nx, ny, nz, color, m);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  tri(a: V3, b: V3, c: V3, color: number[], m: number) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const i = this.vert(a, nx, ny, nz, color, m);
    this.vert(b, nx, ny, nz, color, m);
    this.vert(c, nx, ny, nz, color, m);
    this.idx.push(i, i + 1, i + 2);
  }

  /** Box by centre and size. `skip` drops faces: b bottom, t top, n -z, s +z, w -x, e +x. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, color: number[], m: number, skip = 'b', rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2, z0 = -d / 2, z1 = d / 2;
    if (!skip.includes('t')) this.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), color, m);
    if (!skip.includes('b')) this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), color, m);
    if (!skip.includes('s')) this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), color, m);
    if (!skip.includes('n')) this.quad(P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), color, m);
    if (!skip.includes('e')) this.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), color, m);
    if (!skip.includes('w')) this.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), color, m);
  }

  /** Gable roof with the ridge along X, eaves at y0, gable ends in the wall colour. */
  gable(cx: number, y0: number, cz: number, w: number, d: number, rise: number, roof: number[], wall: number[], overhang = 0.35) {
    const hw = w / 2 + overhang, hd = d / 2 + overhang;
    const y1 = y0 + rise;
    this.quad([cx - hw, y0 - overhang * rise / (d / 2), cz + hd], [cx + hw, y0 - overhang * rise / (d / 2), cz + hd], [cx + hw, y1, cz], [cx - hw, y1, cz], roof, MAT.roof);
    this.quad([cx + hw, y0 - overhang * rise / (d / 2), cz - hd], [cx - hw, y0 - overhang * rise / (d / 2), cz - hd], [cx - hw, y1, cz], [cx + hw, y1, cz], roof, MAT.roof);
    const gw = w / 2, gd = d / 2;
    this.tri([cx + gw, y0, cz + gd], [cx + gw, y0, cz - gd], [cx + gw, y1 - 0.02, cz], wall, MAT.wall);
    this.tri([cx - gw, y0, cz - gd], [cx - gw, y0, cz + gd], [cx - gw, y1 - 0.02, cz], wall, MAT.wall);
  }

  /** Pyramid roof over a w by d rectangle. */
  pyramid(cx: number, y0: number, cz: number, w: number, d: number, h: number, roof: number[]) {
    const hw = w / 2, hd = d / 2, top: V3 = [cx, y0 + h, cz];
    this.tri([cx - hw, y0, cz + hd], [cx + hw, y0, cz + hd], top, roof, MAT.roof);
    this.tri([cx + hw, y0, cz + hd], [cx + hw, y0, cz - hd], top, roof, MAT.roof);
    this.tri([cx + hw, y0, cz - hd], [cx - hw, y0, cz - hd], top, roof, MAT.roof);
    this.tri([cx - hw, y0, cz - hd], [cx - hw, y0, cz + hd], top, roof, MAT.roof);
  }

  /** Upright cylinder (or cone frustum) from y0 up. */
  cylinder(cx: number, y0: number, cz: number, r: number, h: number, seg: number, color: number[], m: number, rTop = r, cap = true) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      this.quad([cx + c0 * r, y0, cz + s0 * r], [cx + c1 * r, y0, cz + s1 * r], [cx + c1 * rTop, y0 + h, cz + s1 * rTop], [cx + c0 * rTop, y0 + h, cz + s0 * rTop], color, m);
      if (cap) this.tri([cx, y0 + h, cz], [cx + c1 * rTop, y0 + h, cz + s1 * rTop], [cx + c0 * rTop, y0 + h, cz + s0 * rTop], color, m);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 1));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------------------------- houses
interface HouseLook { wall: number[]; roof: number[]; shutter: number[]; plaster: boolean }

function look(rng: Rng): HouseLook {
  const plaster = rng.chance(0.35);
  return {
    wall: plaster ? rng.pick(PLASTER) : rng.pick(STONE),
    roof: rng.chance(0.82) ? rng.pick(SLATE) : rng.pick(TILE),
    shutter: rng.pick(SHUTTER),
    plaster,
  };
}

/** A window (or door) on a wall: `side` is 's' (+z), 'n' (-z), 'e' (+x) or 'w' (-x); u runs along the wall. */
function opening(b: MeshBuilder, side: string, u: number, y0: number, w: number, h: number, wallHalf: number, color: number[], m: number, shutters: number[] | null) {
  const o = 0.04;
  const P = (uu: number, y: number, off: number): V3 => {
    switch (side) {
      case 's': return [uu, y, wallHalf + off];
      case 'n': return [-uu, y, -wallHalf - off];
      case 'e': return [wallHalf + off, y, -uu];
      default: return [-wallHalf - off, y, uu];
    }
  };
  const a = P(u - w / 2, y0, o), bb = P(u + w / 2, y0, o), c = P(u + w / 2, y0 + h, o), d = P(u - w / 2, y0 + h, o);
  if (side === 's' || side === 'w') b.quad(a, bb, c, d, color, m);
  else b.quad(bb, a, d, c, color, m);
  if (shutters) {
    // A shutter leaf folded back against the wall on each side, and a stone sill.
    for (const s of [-1, 1]) {
      const sw = w * 0.46;
      const a2 = P(u + s * (w / 2 + 0.03), y0, 0.05), b2 = P(u + s * (w / 2 + 0.03 + sw), y0, 0.05), c2 = P(u + s * (w / 2 + 0.03 + sw), y0 + h, 0.05), d2 = P(u + s * (w / 2 + 0.03), y0 + h, 0.05);
      if ((side === 's' || side === 'w') === s > 0) b.quad(a2, b2, c2, d2, shutters, MAT.wood);
      else b.quad(b2, a2, d2, c2, shutters, MAT.wood);
    }
  }
}

function house(b: MeshBuilder, w: number, d: number, h: number, rng: Rng, opts: { lit?: boolean; tile?: boolean; stories?: number; door?: boolean; chimney?: boolean } = {}) {
  const L = look(rng);
  if (opts.tile) L.roof = rng.pick(TILE);
  const stories = opts.stories ?? (h > 5.4 ? 2 : 1);
  b.box(0, h / 2, 0, w, h, d, L.wall, MAT.wall);
  const rise = d * (0.36 + rng.next() * 0.1);
  b.gable(0, h, 0, w, d, rise, L.roof, L.wall);
  // Chimneys at the gable ends.
  if (opts.chimney !== false) {
    for (const s of [-1, 1]) {
      if (rng.chance(0.25)) continue;
      const ch = 1.0 + rng.next() * 0.7;
      b.box(s * (w / 2 - 0.55), h + rise * 0.55 + ch / 2, 0, 0.75, ch + rise * 0.4, 0.75, STONE[3], MAT.wall);
      b.box(s * (w / 2 - 0.55), h + rise * 0.55 + ch + rise * 0.2 + 0.08, 0, 0.9, 0.14, 0.9, STONE[1], MAT.wall);
    }
  }
  // Openings on the long sides.
  const cols = Math.max(2, Math.round(w / 3.4));
  for (const side of ['s', 'n']) {
    for (let i = 0; i < cols; i++) {
      const u = -w / 2 + (i + 0.5) * (w / cols);
      for (let s = 0; s < stories; s++) {
        const y = 0.95 + s * (h / stories);
        const isDoor = opts.door !== false && side === 's' && s === 0 && i === Math.floor(cols / 2);
        if (isDoor) {
          opening(b, side, u, 0.02, 1.05, 2.1, d / 2, DOOR, MAT.wood, null);
          continue;
        }
        if (side === 'n' && rng.chance(0.35)) continue;
        const lit = !!opts.lit && s === 0 && rng.chance(0.6);
        opening(b, side, u, y, 0.95, 1.35, d / 2, lit ? LIT : GLASS, lit ? MAT.lit : MAT.glass, L.shutter);
      }
    }
  }
  // One small window in each gable end.
  for (const side of ['e', 'w']) {
    if (rng.chance(0.4)) continue;
    opening(b, side, 0, h > 5.4 ? 3.2 : 1.1, 0.8, 1.0, w / 2, GLASS, MAT.glass, null);
  }
  return L;
}

function barn(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const stone = rng.pick(STONE);
  const roof = rng.pick(SLATE);
  const lower = 2.4;
  b.box(0, lower / 2, 0, w, lower, d, stone, MAT.wall);
  b.box(0, lower + (h - lower) / 2, 0, w - 0.06, h - lower, d - 0.06, WOOD, MAT.wood);
  const rise = d * 0.5;
  b.gable(0, h, 0, w, d, rise, roof, WOOD, 0.45);
  // Big doors on the long side, a loft door in the gable.
  opening(b, 's', 0, 0.02, 3.4, 3.5, d / 2, DOOR, MAT.wood, null);
  opening(b, 'n', w * 0.22, 0.02, 2.6, 3.0, d / 2, DOOR, MAT.wood, null);
  opening(b, 'e', 0, h + 0.2, 1.3, 1.5, w / 2, DOOR, MAT.wood, null);
  for (const u of [-w * 0.32, w * 0.32]) opening(b, 's', u, 3.3, 0.7, 0.6, d / 2, GLASS, MAT.glass, null);
}

function stable(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const L = look(rng);
  b.box(0, h / 2, 0, w, h, d, L.wall, MAT.wall);
  b.gable(0, h, 0, w, d, d * 0.4, L.roof, L.wall);
  const stalls = Math.max(3, Math.round(w / 2.6));
  for (let i = 0; i < stalls; i++) {
    const u = -w / 2 + (i + 0.5) * (w / stalls);
    opening(b, 's', u, 0.02, 1.25, 2.0, d / 2, DOOR, MAT.wood, null);
    opening(b, 's', u, 2.35, 0.6, 0.45, d / 2, GLASS, MAT.glass, null);
  }
}

function church(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const stone = STONE[1];
  const roof = SLATE[1];
  // Nave along X, tower at the west end.
  const naveW = w - 6;
  b.box(2.5, h / 2, 0, naveW, h, d, stone, MAT.wall);
  b.gable(2.5, h, 0, naveW, d, d * 0.5, roof, stone, 0.3);
  const tw = 5.6, th = h + 13;
  b.box(-w / 2 + tw / 2, th / 2, 0, tw, th, tw, stone, MAT.wall);
  b.pyramid(-w / 2 + tw / 2, th, 0, tw + 0.5, tw + 0.5, 9.5, roof);
  // Cross on the spire.
  b.box(-w / 2 + tw / 2, th + 10.1, 0, 0.12, 1.5, 0.12, IRON, MAT.metal);
  b.box(-w / 2 + tw / 2, th + 10.4, 0, 0.12, 0.12, 0.8, IRON, MAT.metal);
  // Buttresses down the nave, tall lancet windows between them.
  const bays = 5;
  for (let i = 0; i <= bays; i++) {
    const u = 2.5 - naveW / 2 + 0.6 + (i * (naveW - 1.2)) / bays;
    for (const s of [-1, 1]) b.box(u, 2.6, s * (d / 2 + 0.35), 0.7, 5.2, 0.9, STONE[3], MAT.wall);
    if (i < bays) {
      const uu = u + (naveW - 1.2) / bays / 2;
      for (const side of ['s', 'n']) {
        opening(b, side, side === 's' ? uu : -uu, 2.4, 0.9, 4.2, d / 2, GLASS, MAT.glass, null);
      }
    }
  }
  // Belfry openings and the west door.
  for (const side of ['s', 'n', 'e', 'w']) {
    const half = side === 's' || side === 'n' ? tw / 2 : tw / 2;
    const u = side === 'e' || side === 'w' ? 0 : (side === 's' ? -w / 2 + tw / 2 : w / 2 - tw / 2);
    opening(b, side, u, th - 4.2, 1.0, 2.4, half, GLASS, MAT.glass, null);
    if (side === 'w') opening(b, side, u, 0.02, 1.7, 3.0, half, DOOR, MAT.wood, null);
  }
}

function shed(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const L = look(rng);
  L.plaster = false;
  b.box(0, h / 2, 0, w, h, d, L.wall, MAT.wall);
  b.gable(0, h, 0, w, d, d * 0.32, L.roof, L.wall, 0.6);
  for (let i = 0; i < 4; i++) opening(b, 's', -w / 2 + (i + 0.5) * (w / 4), 0.9, 3.2, 3.6, d / 2, DOOR, MAT.wood, null);
  // Loading dock along the front.
  b.box(0, 0.45, d / 2 + 1.1, w, 0.9, 2.2, STONE[3], MAT.wall);
  for (let i = 0; i < 6; i++) opening(b, 'n', -w / 2 + (i + 0.5) * (w / 6), 2.2, 1.4, 1.6, d / 2, GLASS, MAT.glass, null);
}

function watertower(b: MeshBuilder, rng: Rng) {
  const stone = STONE[3];
  b.cylinder(0, 0, 0, 2.3, 8.2, 12, stone, MAT.wall, 2.0);
  b.cylinder(0, 8.2, 0, 3.3, 3.4, 14, lin(0x3b3f3c), MAT.metal);
  b.cylinder(0, 11.6, 0, 3.5, 1.7, 14, SLATE[1], MAT.roof, 0.05);
  b.box(2.5, 4.2, 0, 0.08, 8.4, 0.5, IRON, MAT.metal);
}

function signalbox(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const brick = lin(0x7a5a4a);
  b.box(0, 1.6, 0, w, 3.2, d, brick, MAT.wall);
  b.box(0, 3.2 + (h - 3.2) / 2, 0, w + 0.3, h - 3.2, d + 0.3, PLASTER[1], MAT.wood);
  for (const side of ['s', 'n', 'e', 'w']) {
    const len = side === 's' || side === 'n' ? w : d;
    const half = side === 's' || side === 'n' ? (d + 0.3) / 2 : (w + 0.3) / 2;
    for (const u of [-len * 0.28, 0, len * 0.28]) opening(b, side, u, 3.6, len * 0.22, 1.5, half, GLASS, MAT.glass, null);
  }
  b.pyramid(0, h, 0, w + 1.0, d + 1.0, 1.9, SLATE[0]);
}

function ruin(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  const stone = STONE[3];
  const t = 0.5;
  // Broken walls: runs of stone of uneven height, with gaps.
  const wallRun = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 1.1);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const hh = Math.max(0.4, h * (0.25 + 0.75 * Math.abs(Math.sin(f * 5.1 + x0))) * (0.6 + rng.next() * 0.5));
      if (rng.chance(0.12)) continue;
      b.box(x0 + (x1 - x0) * f, hh / 2, z0 + (z1 - z0) * f, 1.12, hh, t, stone, MAT.wall, 'b', Math.atan2(-(z1 - z0), x1 - x0));
    }
  };
  wallRun(-w / 2, -d / 2, w / 2, -d / 2);
  wallRun(-w / 2, d / 2, w / 2, d / 2);
  wallRun(-w / 2, -d / 2, -w / 2, d / 2);
  wallRun(w / 2, -d / 2, w / 2, d / 2);
  // Rubble and a fallen beam.
  for (let i = 0; i < 9; i++) b.box((rng.next() - 0.5) * w * 0.8, 0.2 + rng.next() * 0.3, (rng.next() - 0.5) * d * 0.8, 0.8 + rng.next() * 1.4, 0.4 + rng.next() * 0.5, 0.7 + rng.next() * 1.1, STONE[i % 5], MAT.wall, 'b', rng.next() * 3);
  b.box(0.5, 1.1, 0.3, 6.5, 0.24, 0.24, WOOD, MAT.wood, '', 0.5);
  b.box(-1, 0.5, -1.5, 4.2, 0.24, 0.24, WOOD, MAT.wood, '', -0.9);
}

function hangar(b: MeshBuilder, w: number, d: number, h: number, rng: Rng) {
  // A canvas hangar: a half barrel on its side, open at the front (+x).
  const canvas = lin(0x55563c);
  const seg = 10, len = w, r = d / 2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
    const p0: V3 = [-len / 2, Math.sin(a0) * r * (h / r), Math.cos(a0) * r], p1: V3 = [-len / 2, Math.sin(a1) * r * (h / r), Math.cos(a1) * r];
    const q0: V3 = [len / 2, p0[1], p0[2]], q1: V3 = [len / 2, p1[1], p1[2]];
    b.quad(q0, p0, p1, q1, canvas, MAT.wood);
  }
  // Back wall and the dark mouth.
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
    b.tri([-len / 2, 0, 0], [-len / 2, Math.sin(a1) * r * (h / r), Math.cos(a1) * r], [-len / 2, Math.sin(a0) * r * (h / r), Math.cos(a0) * r], canvas, MAT.wood);
    b.tri([len / 2 - 0.3, 0, 0], [len / 2 - 0.3, Math.sin(a0) * r * (h / r) * 0.96, Math.cos(a0) * r * 0.96], [len / 2 - 0.3, Math.sin(a1) * r * (h / r) * 0.96, Math.cos(a1) * r * 0.96], GLASS, MAT.glass);
  }
}

// ---------------------------------------------------------------------------------------------- bridge
function bridge(b: MeshBuilder, length: number, width: number, level: number) {
  const stone = STONE[1];
  const deck = (z: number) => 0.95 + 0.5 * (1 - (2 * z / length) ** 2);
  const yAt = (z: number) => level + deck(z);
  const hw = width / 2;
  const spans = 3, spanLen = (length - 2 * 2.4) / spans;
  const seg = 10;
  for (let s = 0; s < spans; s++) {
    const z0 = -length / 2 + 2.4 + s * spanLen, z1 = z0 + spanLen;
    const mid = (z0 + z1) / 2;
    for (let i = 0; i < seg; i++) {
      const f0 = i / seg, f1 = (i + 1) / seg;
      const za = z0 + spanLen * f0, zb = z0 + spanLen * f1;
      const ya = level + 0.15 + 1.75 * Math.sqrt(Math.max(0, 1 - (2 * f0 - 1) ** 2));
      const yb = level + 0.15 + 1.75 * Math.sqrt(Math.max(0, 1 - (2 * f1 - 1) ** 2));
      // Spandrel walls on both faces, and the underside of the arch.
      b.quad([hw, ya, za], [hw, yb, zb], [hw, yAt(zb), zb], [hw, yAt(za), za], stone, MAT.wall);
      b.quad([-hw, yb, zb], [-hw, ya, za], [-hw, yAt(za), za], [-hw, yAt(zb), zb], stone, MAT.wall);
      b.quad([-hw, ya, za], [hw, ya, za], [hw, yb, zb], [-hw, yb, zb], STONE[3], MAT.wall);
    }
    void mid;
  }
  // Piers with cutwaters, the roadway and the parapets.
  for (let s = 0; s <= spans; s++) {
    const z = -length / 2 + 2.4 + s * spanLen;
    const base = level - 3;
    b.box(0, (base + level + 0.4) / 2, z, width + 0.8, level + 0.4 - base, 2.4, STONE[3], MAT.wall);
    for (const sx of [-1, 1]) b.box(sx * (hw + 0.9), (base + level + 0.4) / 2, z, 1.6, level + 0.4 - base, 1.6, STONE[3], MAT.wall, 'b', Math.PI / 4);
  }
  const n = 14;
  for (let i = 0; i < n; i++) {
    const za = -length / 2 + (i / n) * length, zb = -length / 2 + ((i + 1) / n) * length;
    b.quad([-hw, yAt(za), za], [-hw, yAt(zb), zb], [hw, yAt(zb), zb], [hw, yAt(za), za], BALLAST, MAT.wall);
    for (const sx of [-1, 1]) {
      const x = sx * (hw - 0.2);
      const a: V3 = [x - 0.2, yAt(za), za], bb: V3 = [x - 0.2, yAt(zb), zb], c: V3 = [x - 0.2, yAt(zb) + 0.95, zb], d: V3 = [x - 0.2, yAt(za) + 0.95, za];
      const e: V3 = [x + 0.2, yAt(za), za], f: V3 = [x + 0.2, yAt(zb), zb], g: V3 = [x + 0.2, yAt(zb) + 0.95, zb], h: V3 = [x + 0.2, yAt(za) + 0.95, za];
      b.quad(a, bb, c, d, stone, MAT.wall);
      b.quad(f, e, h, g, stone, MAT.wall);
      b.quad(d, c, g, h, STONE[0], MAT.wall);
    }
  }
}

// ---------------------------------------------------------------------------------------------- rails and stock
function rails(b: MeshBuilder, layout: Layout) {
  for (const r of layout.rails) {
    const len = polylineLength(r.pts);
    for (let s = 0.5; s < len - 0.5; s += 0.72) {
      const p = pointAt(r.pts, s);
      const y = layout.heightAt(p.x, p.z);
      b.box(p.x, y + 0.07, p.z, 2.5, 0.14, 0.24, SLEEPER, MAT.wood, 'b', -p.heading);
    }
    for (let s = 0; s < len - 2; s += 2) {
      const p0 = pointAt(r.pts, s), p1 = pointAt(r.pts, s + 2);
      for (const side of [-1, 1]) {
        const o = 0.72 * side;
        const ax = p0.x + Math.cos(p0.heading) * o, az = p0.z - Math.sin(p0.heading) * o;
        const bx = p1.x + Math.cos(p1.heading) * o, bz = p1.z - Math.sin(p1.heading) * o;
        const ya = layout.heightAt(ax, az) + 0.2, yb = layout.heightAt(bx, bz) + 0.2;
        const w = 0.035;
        const nx = Math.cos(p0.heading), nz = -Math.sin(p0.heading);
        b.quad([ax - nx * w, ya, az - nz * w], [ax + nx * w, ya, az + nz * w], [bx + nx * w, yb, bz + nz * w], [bx - nx * w, yb, bz - nz * w], IRON, MAT.metal);
        b.quad([ax + nx * w, ya - 0.07, az + nz * w], [bx + nx * w, yb - 0.07, bz + nz * w], [bx + nx * w, yb, bz + nz * w], [ax + nx * w, ya, az + nz * w], IRON, MAT.metal);
        b.quad([bx - nx * w, yb - 0.07, bz - nz * w], [ax - nx * w, ya - 0.07, az - nz * w], [ax - nx * w, ya, az - nz * w], [bx - nx * w, yb, bz - nz * w], IRON, MAT.metal);
      }
    }
  }
}

function wagon(b: MeshBuilder, rng: Rng, kind: 'box' | 'flat') {
  const len = 7.6, w = 2.6;
  b.box(0, 0.95, 0, len, 0.22, w - 0.3, IRON, MAT.metal);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    // Wheels as short upright cylinders: an octagon on each axle end.
    const cx = sx * 2.3, cz = sz * 0.72;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
      const r = 0.46;
      b.quad([cx + Math.cos(a0) * r, 0.46 + Math.sin(a0) * r, cz + sz * 0.07], [cx + Math.cos(a1) * r, 0.46 + Math.sin(a1) * r, cz + sz * 0.07], [cx + Math.cos(a1) * r, 0.46 + Math.sin(a1) * r, cz - sz * 0.07], [cx + Math.cos(a0) * r, 0.46 + Math.sin(a0) * r, cz - sz * 0.07], IRON, MAT.metal);
      if (sz > 0) b.tri([cx, 0.46, cz + 0.07], [cx + Math.cos(a1) * r, 0.46 + Math.sin(a1) * r, cz + 0.07], [cx + Math.cos(a0) * r, 0.46 + Math.sin(a0) * r, cz + 0.07], IRON, MAT.metal);
      else b.tri([cx, 0.46, cz - 0.07], [cx + Math.cos(a0) * r, 0.46 + Math.sin(a0) * r, cz - 0.07], [cx + Math.cos(a1) * r, 0.46 + Math.sin(a1) * r, cz - 0.07], IRON, MAT.metal);
    }
  }
  if (kind === 'box') {
    const body = rng.pick([lin(0x5a3a30), lin(0x4a5048), lin(0x55483a)]);
    b.box(0, 1.06 + 1.3, 0, len - 0.3, 2.6, w, body, MAT.wood);
    // A low-pitched roof and a sliding door on each side.
    b.gable(0, 3.66, 0, len - 0.2, w, 0.35, lin(0x3a3d40), body, 0.05);
    for (const side of ['s', 'n']) opening(b, side, 0, 1.1, 2.2, 2.3, w / 2, lin(0x3a2c24), MAT.wood, null);
  } else {
    b.box(0, 1.12, 0, len - 0.3, 0.14, w, WOOD, MAT.wood);
    // A load under a tarpaulin.
    const tarp = lin(0x56563e);
    b.box(0, 1.9, 0, len - 1.4, 1.4, w - 0.5, tarp, MAT.wood);
    b.gable(0, 2.6, 0, len - 1.4, w - 0.5, 0.5, tarp, tarp, 0);
  }
}

// ---------------------------------------------------------------------------------------------- material
export function createStructureMaterial(atmosphere: any) {
  const u = atmosphere.uniforms;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const mat = attribute('aMat', 'float');
  const p = positionWorld;
  const along = p.x.add(p.z);
  const isWall = mat.lessThan(0.5);
  const isRoof = mat.greaterThan(0.5).and(mat.lessThan(1.5));
  const isWood = mat.greaterThan(1.5).and(mat.lessThan(2.5));
  const isGlass = mat.greaterThan(2.5).and(mat.lessThan(3.5));
  const isLit = mat.greaterThan(3.5).and(mat.lessThan(4.5));
  const isMetal = mat.greaterThan(4.5);

  // Stone courses: 37 cm blocks with staggered joints, each block a slightly different tone.
  const course = p.y.mul(2.7);
  const block = floor(course);
  const jointA = along.mul(1.25).add(block.mul(0.5));
  const stone = smoothstep(0.0, 0.1, fract(course)).mul(smoothstep(0.0, 0.06, fract(jointA)));
  const blockTone = hash(block.mul(13.7).add(floor(jointA).mul(7.3)));
  const wallDetail = mix(float(0.8), float(1), stone).mul(blockTone.mul(0.22).add(0.89));
  // Slate: smaller courses, darker, a little sheen.
  const row = p.y.mul(4.2);
  const slateJoint = along.mul(2.6).add(floor(row).mul(0.5));
  const slate = smoothstep(0.0, 0.14, fract(row)).mul(smoothstep(0.0, 0.08, fract(slateJoint)));
  const roofDetail = mix(float(0.78), float(1), slate).mul(hash(floor(row).mul(3.1).add(floor(slateJoint).mul(5.7))).mul(0.2).add(0.9));
  // Timber: boards running up the wall.
  const boards = smoothstep(0.0, 0.08, fract(along.mul(4.5)));
  const woodDetail = mix(float(0.72), float(1), boards).mul(hash(floor(along.mul(4.5))).mul(0.25).add(0.85));
  // Real stone and slate (assets/manifest.json), projected from three sides so no UVs are needed. Each is
  // divided by its own average colour, so the vertex colours still set each building's tone.
  const stoneSet = surface('stone'), slateSet = surface('roof');
  const nw = normalWorld;
  const tw4 = pow(abs(nw), vec3(4));
  const tw = tw4.div(tw4.x.add(tw4.y).add(tw4.z));
  const nodes = new Map<THREE.Texture, any>();
  const tri = (s: Surface, map: 'diff' | 'nor') => {
    const q = p.div(s.tile);
    const t = s[map];
    if (!nodes.has(t)) nodes.set(t, texture(t));
    const base = nodes.get(t);
    const x = base.sample(vec2(q.z, q.y)), y = base.sample(vec2(q.x, q.z)), z = base.sample(vec2(q.x, q.y));
    return { x, y, z, mixed: x.mul(tw.x).add(y.mul(tw.y)).add(z.mul(tw.z)) };
  };
  const meanOf = (s: Surface) => s.mean;
  const near = smoothstep(260, 25, positionView.z.negate());
  const stoneD = tri(stoneSet, 'diff').mixed.rgb.div(meanOf(stoneSet));
  const slateD = tri(slateSet, 'diff').mixed.rgb.div(meanOf(slateSet));
  const wallTex = mix(vec3(wallDetail), stoneD.mul(blockTone.mul(0.1).add(0.95)), near);
  const roofTex = mix(vec3(roofDetail), slateD, near);
  const detail = select(isWall, wallTex, select(isRoof, roofTex, select(isWood, vec3(woodDetail), vec3(1))));

  const base = vertexColor().rgb;
  m.colorNode = select(isLit, base.mul(0.25), base.mul(detail));
  // Crevices and joints are darker and rougher: take cavity from the albedo's own shading.
  const cavity = (d: any) => d.x.add(d.y).add(d.z).div(3).clamp(0.4, 1.4);
  m.roughnessNode = select(isRoof, mix(float(0.62), float(0.78).sub(cavity(slateD).mul(0.14)), near), select(isGlass, float(0.12), select(isMetal, float(0.5), float(0.93))));
  m.aoNode = select(isWall, mix(float(1), cavity(stoneD).mul(0.6).add(0.4).min(1), near), select(isRoof, mix(float(1), cavity(slateD).mul(0.5).add(0.5).min(1), near), float(1)));
  const bump = (s: Surface) => {
    const t = tri(s, 'nor');
    const fx = t.x.xy.mul(2).sub(1), fy = t.y.xy.mul(2).sub(1), fz = t.z.xy.mul(2).sub(1);
    return vec3(0, fx.y, fx.x).mul(tw.x).add(vec3(fy.x, 0, fy.y).mul(tw.y)).add(vec3(fz.x, fz.y, 0).mul(tw.z));
  };
  const perturb = select(isWall, bump(stoneSet), select(isRoof, bump(slateSet), vec3(0)));
  m.normalNode = transformNormalToView(normalize(nw.add(perturb.mul(near).mul(0.85))));
  m.metalnessNode = select(isMetal, float(0.6), float(0));
  // Lit windows glow after dark; by day they are only pale glass.
  m.emissiveNode = select(isLit, base.mul(u.lamps.mul(2.2)), vec3(0));
  return m;
}

// ---------------------------------------------------------------------------------------------- build
/** Where goods wagons stand on the sidings, and which kind each is. */
export function wagonSlots(layout: Layout) {
  const rng = new Rng(layout.spec.seed * 59 + 11);
  const out: { x: number; y: number; z: number; rot: number; kind: 'box' | 'flat'; seed: number }[] = [];
  for (const r of layout.rails.filter((r) => r.kind === 'siding')) {
    const len = polylineLength(r.pts);
    for (let s = 14 + rng.next() * 10; s < len - 60; s += 9.2 + rng.next() * 16) {
      if (rng.chance(0.3)) continue;
      const p = pointAt(r.pts, s);
      out.push({ x: p.x, y: layout.heightAt(p.x, p.z), z: p.z, rot: -p.heading + Math.PI / 2, kind: rng.chance(0.6) ? 'box' : 'flat', seed: rng.int(0, 1e6) });
    }
  }
  return out;
}

/**
 * Everything procedural in one merged mesh. `skip` leaves out buildings (by index) and, optionally, the
 * bridges and wagons, where real models stand instead.
 */
export function buildStructures(layout: Layout, atmosphere: any, skip: { buildings?: Set<number>; bridges?: boolean; wagons?: boolean } = {}) {
  const b = new MeshBuilder();
  const rng = new Rng(layout.spec.seed * 53 + 3);
  const L = layout;

  for (const [i, bd] of L.buildings.entries()) {
    if (skip.buildings?.has(i)) continue;
    // Sink the walls a little so nothing floats on sloping ground.
    b.frame(bd.x, bd.y - 0.5, bd.z, bd.rot);
    const h = bd.h + 0.5;
    switch (bd.type) {
      case 'barn': barn(b, bd.w, bd.d, h, rng); break;
      case 'stable': stable(b, bd.w, bd.d, h, rng); break;
      case 'church': church(b, bd.w, bd.d, h, rng); break;
      case 'cafe': house(b, bd.w, bd.d, h, rng, { lit: true, stories: 2 }); b.box(0, 2.75, bd.d / 2 + 0.7, bd.w * 0.8, 0.08, 1.4, lin(0x6a3a30), MAT.wood, ''); break;
      case 'shed': shed(b, bd.w, bd.d, h, rng); break;
      case 'watertower': watertower(b, rng); break;
      case 'signalbox': signalbox(b, bd.w, bd.d, h, rng); break;
      case 'ruin': ruin(b, bd.w, bd.d, h, rng); break;
      case 'hangar': hangar(b, bd.w, bd.d, h, rng); break;
      case 'longhouse': house(b, bd.w, bd.d, h, rng, { stories: 2 }); break;
      case 'cottage': house(b, bd.w, bd.d, h, rng, { stories: 1 }); break;
      default: house(b, bd.w, bd.d, h, rng, {});
    }
  }

  if (L.river && !skip.bridges) {
    for (const br of L.bridges) {
      b.frame(br.x, 0, br.z, br.rot);
      bridge(b, br.length, br.width, L.river.level);
    }
  }

  if (L.rails.length) {
    b.frame(0, 0, 0, 0);
    rails(b, L);
    // Rolling stock standing on the sidings.
    if (!skip.wagons) {
      for (const w of wagonSlots(L)) {
        b.frame(w.x, w.y + 0.28, w.z, w.rot);
        wagon(b, new Rng(w.seed), w.kind);
      }
    }
  }

  // Telegraph poles along the made-up roads.
  b.frame(0, 0, 0, 0);
  for (const road of L.roads) {
    if (road.kind === 'lane') continue;
    for (let s = rng.range(8, 30); s < road.length - 8; s += rng.range(38, 46)) {
      const p = pointAt(road.pts, s);
      const x = p.x + Math.cos(p.heading) * (road.half + 1.6), z = p.z - Math.sin(p.heading) * (road.half + 1.6);
      if (Math.abs(x) > 205 || Math.abs(z) > 205 || L.wetAt(x, z) > 0.3 || L.isWater(x, z)) continue;
      let clear = true;
      for (const bd of L.buildings) if (dist2(x, z, bd.x, bd.z) < 80) clear = false;
      if (!clear) continue;
      const y = L.heightAt(x, z);
      b.cylinder(x, y - 0.3, z, 0.11, 7.6, 6, WOOD, MAT.wood, 0.08);
      b.box(x, y + 6.6, z, 1.5, 0.09, 0.09, WOOD, MAT.wood, '', -p.heading);
      b.box(x, y + 6.1, z, 1.1, 0.09, 0.09, WOOD, MAT.wood, '', -p.heading);
    }
  }

  const mesh = new THREE.Mesh(b.build(), createStructureMaterial(atmosphere));
  mesh.name = 'structures';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
