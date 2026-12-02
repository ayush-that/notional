// Grass: real blades on the ground around the camera, on top of the terrain's own tuft texture. Tiles of
// instanced blades are grown as the camera approaches and dropped behind it, dense close by and thinning
// (with taller, wider blades) toward a ragged edge where the terrain material takes over, so there is never
// a hard circle. Blades bend in rolling gusts, each with its own phase; the sun and moon shine through them
// when you look toward the light; their roots sit in their own shade and their tips catch a low sun.
//
// Adapted from the world-taste kit's grass (MIT): same blade and lighting model, placement made dynamic.
import * as THREE from 'three/webgpu';
import { bladeGeometry, createBladeMaterial } from '../lib/grass.js';
import { Rng, lin, smoothstep as ss } from '../lib/core.js';
import { Layout, HALF, GRID, CELL } from './layout';

const TILE = 10;
const DENSITY = 46;
// August pasture: green, with straw only where the field is stubble. sRGB hex.
const PALETTE = { root: 0x22301a, mid: 0x58762e, tip: 0xa3b060, dry: 0xa38f50 };
// Blade height range and cover by field kind: pasture, meadow, stubble, mown, forest floor.
const KIND_HEIGHT: [number, number][] = [[0.26, 0.55], [0.42, 0.95], [0.07, 0.16], [0.07, 0.15], [0.18, 0.4]];
const KIND_COVER = [1, 1, 0.92, 0.9, 0.16];

export class GrassField {
  group = new THREE.Group();
  private tiles = new Map<string, THREE.Mesh>();
  private queue: [number, number][] = [];
  private base = bladeGeometry();
  private material: any;
  private focus = { x: 1e9, z: 1e9 };
  private radius = 0;
  /** Cells the bulldozer has driven over, where the blades lie flat; and grown tiles that need regrowing for it. */
  private flat = new Uint8Array(GRID * GRID);
  private stale = new Set<string>();
  count = 0;

  constructor(private layout: Layout, private atmosphere: any, private wind: any) {
    this.group.name = 'grass';
    const pal = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, new THREE.Vector3(...lin(v as number))]));
    this.material = createBladeMaterial({ pal, u: atmosphere.uniforms, wind, lit: atmosphere.sunlineAt });
  }

  /** Where the blades grow: 0..1, from the baked surface weights and the field kind. */
  private cover(x: number, z: number): number {
    const L = this.layout;
    const kind = L.fieldAt(x, z);
    return (1 - L.roadAt(x, z)) * (1 - L.hardAt(x, z)) * (1 - L.bankAt(x, z) * 0.85) * (1 - L.wetAt(x, z)) * KIND_COVER[kind];
  }

  /** Centre the grass on a point. Radius 0 removes it (the planning view and the recon camera need no blades). */
  setFocus(x: number, z: number, radius: number) {
    if (radius <= 0) {
      if (this.radius !== 0) {
        for (const mesh of this.tiles.values()) { this.count -= (mesh.geometry as any).instanceCount; mesh.geometry.dispose(); mesh.removeFromParent(); }
        this.tiles.clear();
        this.queue.length = 0;
      }
      this.radius = 0;
      return;
    }
    if (radius === this.radius && Math.hypot(x - this.focus.x, z - this.focus.z) < 1.5) return;
    this.focus = { x, z };
    this.radius = radius;
    const r = radius + TILE;
    const i0 = Math.floor((x - r) / TILE), i1 = Math.floor((x + r) / TILE);
    const j0 = Math.floor((z - r) / TILE), j1 = Math.floor((z + r) / TILE);
    const wanted = new Set<string>();
    this.queue.length = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = (i + 0.5) * TILE, cz = (j + 0.5) * TILE;
      if (Math.hypot(cx - x, cz - z) > r) continue;
      const key = `${i},${j}`;
      wanted.add(key);
      if (!this.tiles.has(key)) this.queue.push([i, j]);
    }
    // Nearest tiles first.
    this.queue.sort((a, b) => Math.hypot((a[0] + 0.5) * TILE - x, (a[1] + 0.5) * TILE - z) - Math.hypot((b[0] + 0.5) * TILE - x, (b[1] + 0.5) * TILE - z));
    for (const [key, mesh] of this.tiles) {
      if (!wanted.has(key)) {
        this.count -= (mesh.geometry as any).instanceCount;
        mesh.geometry.dispose();
        mesh.removeFromParent();
        this.tiles.delete(key);
      }
    }
  }

  /** The bulldozer has crossed from a to b: lay the blades within r of that line flat. */
  trample(ax: number, az: number, bx: number, bz: number, r: number) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / CELL));
    for (let s = 0; s <= n; s++) {
      const x = ax + ((bx - ax) * s) / n, z = az + ((bz - az) * s) / n;
      const i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), i1 = Math.min(GRID - 1, Math.floor((x + r + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), j1 = Math.min(GRID - 1, Math.floor((z + r + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (Math.hypot(-HALF + (i + 0.5) * CELL - x, -HALF + (j + 0.5) * CELL - z) <= r) this.flat[j * GRID + i] = 1;
      }
    }
    for (let j = Math.floor((Math.min(az, bz) - r) / TILE); j <= Math.floor((Math.max(az, bz) + r) / TILE); j++) {
      for (let i = Math.floor((Math.min(ax, bx) - r) / TILE); i <= Math.floor((Math.max(ax, bx) + r) / TILE); i++) {
        if (this.tiles.has(`${i},${j}`)) this.stale.add(`${i},${j}`);
      }
    }
  }

  private flatAt(x: number, z: number): boolean {
    const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
    return i >= 0 && j >= 0 && i < GRID && j < GRID && this.flat[j * GRID + i] === 1;
  }

  /** Grows a couple of queued tiles per frame so walking never hitches. */
  update(budget = 2) {
    for (const key of this.stale) {
      if (budget <= 0) return;
      this.stale.delete(key);
      const mesh = this.tiles.get(key);
      if (!mesh) continue;
      this.count -= (mesh.geometry as any).instanceCount;
      mesh.geometry.dispose();
      mesh.removeFromParent();
      this.tiles.delete(key);
      const [i, j] = key.split(',').map(Number);
      // Regrown as it was first grown, so only the crushed blades change.
      const [x, z, radius] = mesh.userData.grownAt;
      this.grow(i, j, { x, z }, radius);
      budget--;
    }
    while (budget-- > 0 && this.queue.length) {
      const [i, j] = this.queue.shift()!;
      if (!this.tiles.has(`${i},${j}`)) this.grow(i, j);
    }
  }

  /** Grow every queued tile at once (after a cut or a teleport). */
  flush() {
    while (this.queue.length) this.update(8);
  }

  private grow(i: number, j: number, focus = this.focus, radius = this.radius) {
    const { x: fx, z: fz } = focus;
    const L = this.layout;
    const noise = L.noise;
    const rng = new Rng((i * 73856093) ^ (j * 19349663) ^ (L.spec.seed * 83492791));
    const x0 = i * TILE, z0 = j * TILE;
    const cx = x0 + TILE / 2, cz = z0 + TILE / 2;
    const d = Math.hypot(cx - fx, cz - fz);
    // Fewer blades with distance, each a little bigger so the cover holds.
    const falloff = 1 / (1 + (d / 17) ** 2);
    const want = Math.round(DENSITY * TILE * TILE * Math.max(falloff, 0.06));
    // Cover on a one-metre lattice, read bilinearly.
    const cov: number[] = [];
    for (let b = 0; b <= TILE; b++) for (let a = 0; a <= TILE; a++) cov.push(this.cover(x0 + a, z0 + b));
    const coverAt = (x: number, z: number) => {
      const a = Math.min(TILE - 1e-3, Math.max(0, x - x0)), b = Math.min(TILE - 1e-3, Math.max(0, z - z0));
      const ia = Math.floor(a), ib = Math.floor(b), ta = a - ia, tb = b - ib;
      const k = ib * (TILE + 1) + ia;
      return (cov[k] * (1 - ta) + cov[k + 1] * ta) * (1 - tb) + (cov[k + TILE + 1] * (1 - ta) + cov[k + TILE + 2] * ta) * tb;
    };
    const roots: number[] = [], shapes: number[] = [];
    let minY = Infinity, maxY = -Infinity;
    for (let n = 0; n < want; n++) {
      let x = x0 + rng.next() * TILE, z = z0 + rng.next() * TILE;
      const r = Math.hypot(x - fx, z - fz);
      // Ragged edge: the radius wanders with noise, and blades shrink before they stop.
      const wobble = noise.fbm(x / 30, z / 30, 2) * 0.5;
      const edge = 1 - ss(radius * (0.55 + wobble * 0.5), radius * (0.95 + wobble * 0.3), r);
      const grow = coverAt(x, z) * edge;
      if (grow <= 0.02 || rng.next() > grow * 1.15) continue;
      const kind = L.fieldAt(x, z);
      if (kind === 2) {
        // Stubble stands in drill rows, each field sown its own way.
        const id = L.fieldId[L.index(x, z)];
        const a = ((id * 2.399963) % Math.PI);
        const ca = Math.cos(a), sa = Math.sin(a);
        const across = x * ca + z * sa;
        const row = Math.round(across / 0.26) * 0.26 + (rng.next() - 0.5) * 0.06;
        x += (row - across) * ca;
        z += (row - across) * sa;
      }
      const [h0, h1] = KIND_HEIGHT[kind];
      const clump = noise.fbm(x / 6, z / 6, 2) * 0.5 + 0.5;
      const scale = 1 + Math.min(d / 60, 1) * 0.5;
      // Where the bulldozer has been the blades are crushed: short, bent over and paler.
      const flat = this.flatAt(x, z);
      const hgt = (h0 + (h1 - h0) * clump * rng.next() ** 0.5) * scale * (0.35 + 0.65 * grow) * (flat ? 0.3 : 1);
      const y = L.heightAt(x, z) - 0.04;
      roots.push(x, y, z, rng.next() * Math.PI * 2);
      // Stubble is straw: push its dryness to the top of the range.
      const dry = kind === 2 ? 0.82 + rng.next() * 0.18 : kind === 1 ? 0.3 + rng.next() * 0.6 : 0.15 + rng.next() * 0.55;
      const width = (0.013 + rng.next() * 0.011) * scale, bend = 0.15 + rng.next() * 0.45;
      shapes.push(hgt, width, flat ? bend + 0.9 : bend, flat ? Math.min(1, dry + 0.25) : dry);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y + hgt);
    }
    const count = roots.length / 4;
    if (!count) return;
    const g: any = this.base.clone();
    g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(roots), 4));
    g.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(shapes), 4));
    g.instanceCount = count;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (minY + maxY) / 2, cz), Math.hypot(TILE, TILE, maxY - minY) / 2 + 1);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, minY, z0), new THREE.Vector3(x0 + TILE, maxY, z0 + TILE));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.layers.set(1);
    mesh.userData.grownAt = [fx, fz, radius];
    this.group.add(mesh);
    this.tiles.set(`${i},${j}`, mesh);
    this.count += count;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.tiles.values()) mesh.geometry.dispose();
    this.base.dispose();
    this.material.dispose();
  }
}
