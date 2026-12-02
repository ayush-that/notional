// The evidence a real unit leaves behind it: campfires, latrines, laundry, fuel, camouflage nets, and the
// tracks the bulldozer cuts. All procedural.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, positionWorld, uv, vec2, vec3, vec4, float, mix, smoothstep, sin, fract, abs, length, max, min, dot,
  userData, time, texture, select, pow, mx_noise_float, vertexColor, hash, floor, step, positionView,
} from 'three/tsl';
import { MeshBuilder, MAT } from '../world/buildings';
import { SoftShape } from './soft';
import { lin, Rng } from '../lib/core.js';
import { withModel } from './models';

const STONE = lin(0x77736a);
const LOG = lin(0x2a211a);
const ASH = lin(0x1a1816);
const WOOD = lin(0x6b5a44);
const WOOD_DARK = lin(0x4a3c2e);
const EARTH = lin(0x5a4632);
const OD = lin(0x4b5331);
const OD_DARK = lin(0x3a4128);
const STEEL = lin(0x2e2f2c);
const CLOTH_WHITE = lin(0xc9c4b4);
const CLOTH_OLIVE = lin(0x5d6242);
const CLOTH_KHAKI = lin(0x8f8160);
const CANVAS_NET = lin(0x3c4426);

// ---------------------------------------------------------------------------------------------- static props
/** The fire's stones and logs, a real model once loaded (models.ts); the flame stays procedural. */
export function buildCampfire(): THREE.BufferGeometry {
  return withModel(buildCampfireShape(), 'campfire', {
    decoy: false, scale: 0.0095,
    also: [
      { id: 'pup_tent', scale: 0.62, copies: [[3.4, -1.6, 0.35]] },
      { id: 'ammo_crates', scale: 1, copies: [[-1.9, 1.3, 0.2], [-1.85, 1.35, 0.25, 0.22], [-1.5, 1.95, 1.5]] },
    ],
  });
}

function buildCampfireShape(): THREE.BufferGeometry {
  const s = new SoftShape();
  const rng = new Rng(7);
  // A ring of field stones, each its own size and lean, half sunk in the ash.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + rng.next() * 0.2;
    const r = 0.52 + rng.next() * 0.06;
    const sz: [number, number, number] = [0.11 + rng.next() * 0.06, 0.08 + rng.next() * 0.05, 0.1 + rng.next() * 0.05];
    const tone = 0.85 + rng.next() * 0.3;
    const col = STONE.map((c) => c * tone * 0.62);
    s.ellipsoid([Math.cos(a) * r, sz[1] * 0.55, Math.sin(a) * r], sz, { color: col, blend: 0.0 }, a + rng.next(), rng.next() * 0.3);
    // A second lobe makes it a lumpy field stone rather than an egg.
    s.ellipsoid([Math.cos(a) * r + (rng.next() - 0.5) * 0.08, sz[1] * 0.75, Math.sin(a) * r + (rng.next() - 0.5) * 0.08], [sz[0] * 0.7, sz[1] * 0.6, sz[2] * 0.75], { color: col, blend: 0.04 }, rng.next() * 3);
  }
  s.ellipsoid([0, -0.02, 0], [0.5, 0.06, 0.5], { color: ASH, blend: 0.0 });
  // Charred logs laid in a star, ends burnt down.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    s.capsule([Math.cos(a) * 0.48, 0.07, Math.sin(a) * 0.48], [Math.cos(a) * 0.06, 0.13, Math.sin(a) * 0.06], 0.055, { color: LOG, blend: 0.0 }, 0.04);
  }
  // Tripod of cut poles with the dixie hanging on its chain.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    s.tube([[Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78], [Math.cos(a) * 0.05, 1.45, Math.sin(a) * 0.05], [-Math.cos(a) * 0.06, 1.55, -Math.sin(a) * 0.06]], [0.028, 0.022, 0.02], 6, WOOD_DARK);
  }
  s.tube([[0, 1.45, 0], [0, 0.88, 0]], [0.006, 0.006], 4, STEEL);
  s.wheel([0, 0.74, 0], 0.17, 0.26, 0.03, { color: STEEL, mat: MAT.metal, blend: 0.0 }, true);
  const handle: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) { const t = (i / 8) * Math.PI; handle.push([Math.cos(t) * 0.17, 0.86 + Math.sin(t) * 0.04, 0]); }
  s.tube(handle, handle.map(() => 0.006), 4, STEEL);
  return s.build(0.022);
}

/** The unit's latrine: a row of three wooden privies once the model arrives. */
export function buildLatrine(): THREE.BufferGeometry {
  return withModel(buildLatrineShape(), 'outhouse', { decoy: false, scale: 1.35, copies: [[-1.45, -0.4, 0], [0, -0.4, 0], [1.45, -0.4, 0]] });
}

function buildLatrineShape(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  // A screen of rough boards in a U, a bench with four seats, and the spoil heap with a shovel.
  const panel = (x: number, z: number, w: number, rot: number) => {
    for (let i = 0; i < 6; i++) {
      const u = -w / 2 + (i + 0.5) * (w / 6);
      const h = 1.75 + ((i * 37) % 5) * 0.03;
      b.box(x + Math.cos(rot) * u, h / 2, z - Math.sin(rot) * u, w / 6 - 0.03, h, 0.04, i % 2 ? WOOD : WOOD_DARK, MAT.wood, 'b', rot);
    }
  };
  panel(0, -1.05, 4.0, 0);
  panel(-2.0, -0.2, 1.7, Math.PI / 2);
  panel(2.0, -0.2, 1.7, Math.PI / 2);
  b.box(0, 0.24, -0.55, 3.7, 0.48, 0.5, WOOD_DARK, MAT.wood);
  for (let i = 0; i < 4; i++) b.box(-1.35 + i * 0.9, 0.485, -0.55, 0.34, 0.01, 0.26, ASH, MAT.wall);
  b.cylinder(3.0, 0, 0.6, 0.9, 0.45, 9, EARTH, MAT.wall, 0.35);
  b.beam([3.2, 0.3, 0.7], [3.5, 1.5, 0.9], 0.04, 0.04, WOOD, MAT.wood);
  b.box(3.18, 0.3, 0.69, 0.22, 0.3, 0.03, STEEL, MAT.metal);
  return b.build();
}

export function buildLaundry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  for (const x of [-2.5, 2.5]) {
    b.cylinder(x, 0, 0, 0.05, 2.2, 7, WOOD_DARK, MAT.wood, 0.04);
    b.beam([x, 0, 0], [x * 1.12, 0.02, 0.55], 0.04, 0.04, WOOD_DARK, MAT.wood);
    b.beam([x, 2.12, 0], [x * 1.18, 0.02, -0.5], 0.015, 0.015, WOOD, MAT.wood);
  }
  // The line sags between the poles.
  const lineY = (x: number) => 2.12 - 0.16 * (1 - (x / 2.5) ** 2);
  for (let i = 0; i < 10; i++) {
    const x0 = -2.5 + i * 0.5, x1 = x0 + 0.5;
    b.beam([x0, lineY(x0), 0], [x1, lineY(x1), 0], 0.012, 0.012, WOOD, MAT.wood);
  }
  // Washing: shirts with their sleeves, trousers, towels and socks, each a sheet of cloth subdivided so the
  // wind can bend it (part tag 1), drawn from both sides.
  const sheet = (x: number, w: number, h: number, c: number[], shape: (u: number, v: number) => boolean) => {
    const nx = Math.max(2, Math.round(w / 0.12)), ny = Math.max(3, Math.round(h / 0.12));
    const top = lineY(x);
    const P = (u: number, v: number): [number, number, number] => {
      const px = x - w / 2 + u * w;
      // Cloth hangs from two pegs: a little belly between them, the hem curling out.
      const belly = Math.sin(u * Math.PI) * 0.03 * (1 - v);
      return [px, top - 0.01 - v * h + belly, Math.sin(v * 2.2 + u * 3) * 0.025 * v];
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u0 = i / nx, u1 = (i + 1) / nx, v0 = j / ny, v1 = (j + 1) / ny;
      if (!shape((u0 + u1) / 2, (v0 + v1) / 2)) continue;
      b.partId = 1;
      b.quad(P(u0, v1), P(u1, v1), P(u1, v0), P(u0, v0), c, MAT.wood);
      b.quad(P(u1, v1), P(u0, v1), P(u0, v0), P(u1, v0), c, MAT.wood);
      b.partId = 0;
    }
    for (const u of [0.08, 0.92]) b.box(x - w / 2 + u * w, top - 0.02, 0, 0.02, 0.07, 0.025, WOOD, MAT.wood);
  };
  const shirt = (u: number, v: number) => v < 0.32 || (u > 0.22 && u < 0.78);
  const trousers = (u: number, v: number) => v < 0.25 || u < 0.45 || u > 0.55;
  const full = () => true;
  sheet(-1.9, 0.8, 0.72, CLOTH_OLIVE, shirt);
  sheet(-1.05, 0.5, 0.95, CLOTH_KHAKI, trousers);
  sheet(-0.4, 0.55, 0.5, CLOTH_WHITE, full);
  sheet(0.35, 0.8, 0.7, CLOTH_WHITE, shirt);
  sheet(1.05, 0.12, 0.3, CLOTH_OLIVE, full);
  sheet(1.25, 0.12, 0.3, CLOTH_OLIVE, full);
  sheet(1.85, 0.52, 0.98, CLOTH_OLIVE, trousers);
  return b.build();
}

/** The fuel dump: clusters of drums under the net's poles once the model arrives. */
export function buildFuel(): THREE.BufferGeometry {
  return withModel(buildFuelShape(), 'fueldrums', { decoy: false, scale: 0.001, copies: [[-1.0, -0.5, 0.3], [0.45, -0.55, 2.1], [1.15, 0.25, 4.0]], extra: buildFuelPoles,
    also: [
      { id: 'jerrycan', scale: 0.011, copies: [[-1.3, 0.5, 0], [-0.95, 0.5, 0.05], [-0.6, 0.52, -0.04], [-1.1, 0.72, 0.1], [-0.8, 0.5, 0, 0.47]] },
      { id: 'sandbags', scale: 0.78, copies: [[0, -1.65, 0]] },
    ] });
}

/** The four poles that carry the net, kept with the real drums. */
function buildFuelPoles(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  for (const [x, z] of [[-1.75, -1.05], [1.75, -1.05], [-1.75, 0.0], [1.75, 0.0]]) b.cylinder(x, 0, z, 0.035, 1.45, 5, WOOD_DARK, MAT.wood);
  return b.build();
}

function buildFuelShape(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  for (let i = 0; i < 5; i++) b.cylinder(-1.3 + i * 0.64, 0, -0.55, 0.29, 0.88, 10, OD, MAT.wall);
  for (let i = 0; i < 5; i++) b.cylinder(-1.3 + i * 0.64, 0.88, -0.55, 0.3, 0.03, 10, STEEL, MAT.metal);
  for (let i = 0; i < 6; i++) b.box(-1.3 + i * 0.4, 0.235, 0.45, 0.34, 0.47, 0.16, i % 3 ? OD_DARK : OD, MAT.wall);
  for (let i = 0; i < 5; i++) b.box(-1.1 + i * 0.4, 0.235, 0.66, 0.34, 0.47, 0.16, OD, MAT.wall);
  for (let i = 0; i < 4; i++) b.box(-0.9 + i * 0.4, 0.705, 0.55, 0.34, 0.47, 0.16, OD_DARK, MAT.wall);
  // A hand pump on a drum.
  b.cylinder(1.3, 0, -0.55, 0.29, 0.88, 10, OD, MAT.wall);
  b.beam([1.3, 0.88, -0.55], [1.3, 1.35, -0.55], 0.04, 0.04, STEEL, MAT.metal);
  b.beam([1.3, 1.33, -0.55], [1.75, 1.2, -0.55], 0.04, 0.04, STEEL, MAT.metal);
  // Four short poles that carry a net over the drums.
  for (const [x, z] of [[-1.75, -1.05], [1.75, -1.05], [-1.75, 0.0], [1.75, 0.0]]) b.cylinder(x, 0, z, 0.035, 1.45, 5, WOOD_DARK, MAT.wood);
  return b.build();
}

/** The small net over a fuel dump: a sagging square of netting. */
export function buildFuelNet(): THREE.BufferGeometry {
  return netGrid(3.7, 1.3, 7, 4, () => 1.42, () => 0);
}

// ---------------------------------------------------------------------------------------------- camouflage net
function netTexture(seed: number) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const rng = new Rng(seed);
  x.clearRect(0, 0, size, size);
  // The mesh: diagonal cords.
  x.strokeStyle = 'rgba(70,74,48,1)';
  x.lineWidth = 2.2;
  const step = size / 16;
  for (let i = -16; i <= 32; i++) {
    x.beginPath(); x.moveTo(i * step, 0); x.lineTo(i * step + size, size); x.stroke();
    x.beginPath(); x.moveTo(i * step, 0); x.lineTo(i * step - size, size); x.stroke();
  }
  // Garnish: scraps of cloth in three greens, more of them toward the middle.
  const greens = ['rgba(52,66,34,1)', 'rgba(70,80,40,1)', 'rgba(38,50,30,1)', 'rgba(88,90,50,1)', 'rgba(60,58,36,1)'];
  for (let i = 0; i < 900; i++) {
    const px = rng.next() * size, py = rng.next() * size;
    const v = rng.next();
    x.fillStyle = greens[Math.floor(v * greens.length)];
    x.save(); x.translate(px, py); x.rotate(rng.next() * Math.PI);
    x.beginPath();
    x.moveTo(-9 - rng.next() * 8, -4); x.lineTo(8 + rng.next() * 8, -3 - rng.next() * 4); x.lineTo(6, 5 + rng.next() * 5); x.lineTo(-7, 4);
    x.closePath(); x.fill();
    x.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

function netGrid(sx: number, sz: number, nx: number, nz: number, height: (x: number, z: number) => number, ground: (x: number, z: number) => number) {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [], hang: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = -sx / 2 + (i / nx) * sx, z = -sz / 2 + (j / nz) * sz;
    const g = ground(x, z);
    const h = Math.max(g + 0.03, height(x, z));
    pos.push(x, h, z);
    uvs.push((x / 2.4), (z / 2.4));
    // How far this point is above the ground, 0..1: the parts that hang low are the first to slide.
    hang.push(Math.min(1, (h - g) / 2.4));
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aHang', new THREE.Float32BufferAttribute(hang, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * A net draped loosely over a decoy. The net takes the decoy's shape with a little air under it, then falls
 * away to the ground on every side like a tent, held by four poles. `ground(lx, lz)` gives the ground height
 * in the decoy's own frame so the skirt lies on sloping ground.
 */
export function buildNetOver(geometry: THREE.BufferGeometry, length: number, width: number, ground: (lx: number, lz: number) => number, seed: number) {
  const rng = new Rng(seed);
  // Height of the thing underneath, on a half-metre lattice.
  const cell = 0.5;
  const hx = Math.ceil(length / 2 / cell) + 2, hz = Math.ceil(width / 2 / cell) + 2;
  const map = new Float32Array((hx * 2 + 1) * (hz * 2 + 1));
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const ix = Math.round(p.getX(i) / cell), iz = Math.round(p.getZ(i) / cell);
    if (Math.abs(ix) > hx || Math.abs(iz) > hz) continue;
    const k = (iz + hz) * (hx * 2 + 1) + ix + hx;
    map[k] = Math.max(map[k], p.getY(i));
  }
  const under = (x: number, z: number) => {
    // The highest thing within one cell, so the net clears the shape rather than cutting through it.
    let h = 0;
    const cx = Math.round(x / cell), cz = Math.round(z / cell);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (Math.abs(ix) > hx || Math.abs(iz) > hz) continue;
      h = Math.max(h, map[(iz + hz) * (hx * 2 + 1) + ix + hx] - Math.hypot(dx, dz) * 0.12);
    }
    return h;
  };
  const margin = 2.3;
  const sx = length + margin * 2, sz = width + margin * 2;
  const height = (x: number, z: number) => {
    const ox = Math.max(0, Math.abs(x) - length / 2), oz = Math.max(0, Math.abs(z) - width / 2);
    const out = Math.hypot(ox, oz);
    const u = under(x, z);
    const lump = 0.1 * Math.sin(x * 1.7 + seed) + 0.07 * Math.sin(z * 2.3 + x * 0.6);
    // Loose: over the vehicle it rides 20 to 35 cm clear; beyond it, it falls to the ground.
    return (u > 0.05 ? u + 0.24 + lump : 0) * Math.max(0, 1 - out / margin) ** 0.8 + (u > 0.05 ? 0 : lump * 0.3);
  };
  const net = netGrid(sx, sz, Math.round(sx / 0.55), Math.round(sz / 0.55), height, ground);
  // Poles at the four corners of the vehicle, standing just proud of the net.
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = px * (length / 2 + 0.35), z = pz * (width / 2 + 0.35);
    const g = ground(x, z);
    b.cylinder(x, g - 0.1, z, 0.04, height(x, z) - g + 0.35, 5, WOOD_DARK, MAT.wood, 0.03);
  }
  void rng;
  return { net, poles: b.build() };
}

let netMat: any = null;

/** Netting: alpha-tested mesh with cloth garnish. `uNet` on each mesh is (loose 0..1, wind x, wind z). */
/** Vertex-coloured props (campfire, latrine, laundry, fuel). Washing on the line stirs in the wind. */
export function createPropMaterial(wind: any) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const part = attribute('aPart', 'float');
  const p = positionGeometry;
  const tone = hash(floor(positionWorld.x.mul(5)).add(floor(positionWorld.y.mul(7)).mul(13)).add(floor(positionWorld.z.mul(5)).mul(29)));
  m.colorNode = vertexColor().rgb.mul(tone.mul(0.14).add(0.93));
  // Washing on the line stirs in the wind.
  m.positionNode = Fn(() => {
    const q = p.toVar();
    const hang = float(2.1).sub(p.y).max(0).mul(part);
    q.x.addAssign(sin(time.mul(1.9).add(p.x.mul(2.3))).mul(0.16).mul(hang).mul(wind.uniforms.strength));
    q.z.addAssign(sin(time.mul(1.3).add(p.x.mul(3.1))).mul(0.1).mul(hang).mul(wind.uniforms.strength));
    return q;
  })();
  return m;
}

export function createNetMaterial() {
  if (netMat) return netMat;
  const tex = netTexture(41);
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
  const state = userData('uNet', 'vec3');
  const hang = attribute('aHang', 'float');
  const loose = state.x.clamp(0, 1);
  // A loose net slides downwind and down: the parts nearest the ground go first.
  const slide = loose.mul(float(1.25).sub(hang.mul(0.8))).toVar();
  m.positionNode = Fn(() => {
    const p = positionGeometry.toVar();
    const drop = min(slide, float(1)).mul(p.y.sub(float(0.04)).max(0));
    p.y.subAssign(drop.mul(0.92));
    p.x.addAssign(state.y.mul(slide).mul(2.4));
    p.z.addAssign(state.z.mul(slide).mul(2.4));
    // The wind works at the slack edges even before it slips.
    const flutter = sin(time.mul(3.1).add(p.x.mul(2.3)).add(p.z.mul(1.7))).mul(0.035).mul(float(1).sub(hang)).mul(loose.mul(2).add(0.3));
    p.y.addAssign(flutter);
    return p;
  })();
  const t = texture(tex, uv());
  m.colorNode = t.rgb.mul(mix(float(0.7), float(1.1), hang));
  m.opacityNode = t.a;
  m.alphaTest = 0.5;
  m.shadowSide = THREE.DoubleSide;
  netMat = m;
  return m;
}

// ---------------------------------------------------------------------------------------------- fire
/**
 * A campfire's flame and smoke. One mesh of crossed cards; the shader makes the flame lick upward and the
 * smoke rise and lean downwind. `uFire` on each mesh is (strength 0..1, wind x, wind z, phase).
 */
export function createFireMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const state = userData('uFire', 'vec4');
  const kind = attribute('aKind', 'float'); // 0 flame, 1 smoke, 2 embers
  const strength = state.x;
  const t = time.add(state.w.mul(10));
  const p = positionGeometry;
  const up = uv().y;
  const isSmoke = kind.greaterThan(0.5).and(kind.lessThan(1.5));
  const isEmber = kind.greaterThan(1.5);
  m.positionNode = Fn(() => {
    // Smoke: rises, spreads, leans with the wind. Flame: a quick shiver, strongest at the tip.
    const rise = fract(t.mul(0.09).add(uv().x.mul(0.37)).add(state.w)).mul(5.5);
    const smoke = vec3(
      state.y.mul(rise).mul(0.9).add(sin(t.mul(0.7).add(uv().x.mul(9))).mul(0.12).mul(rise)),
      rise,
      state.z.mul(rise).mul(0.9),
    );
    const flame = vec3(sin(t.mul(9).add(p.y.mul(7))).mul(0.05).mul(up), 0, sin(t.mul(11).add(p.y.mul(5))).mul(0.05).mul(up));
    return p.add(select(isSmoke, smoke, select(isEmber, vec3(0, 0, 0), flame.mul(strength))));
  })();
  // Flame: a turbulent tongue, white-yellow at the root, orange, then red where it tears off into the dark.
  const turb = mx_noise_float(vec3(uv().x.mul(3.2), up.mul(2.2).sub(t.mul(2.6)), state.w.mul(7).add(p.x.add(p.z).mul(2))));
  const width = float(0.46).mul(pow(float(1).sub(up).max(0.001), 0.65));
  const dx = abs(uv().x.sub(0.5).add(turb.mul(0.16).mul(up)));
  const tongue = smoothstep(width, width.mul(0.25), dx).mul(smoothstep(0.0, 0.07, up)).mul(float(1).sub(smoothstep(0.35, 0.95, up.add(turb.mul(0.3)))));
  const core = smoothstep(0.45, 0.0, up).mul(smoothstep(width.mul(0.7), 0.0, dx));
  const flicker = sin(t.mul(13)).mul(0.1).add(sin(t.mul(7.3)).mul(0.08)).add(mx_noise_float(vec3(t.mul(3.1), state.w, 0)).mul(0.15)).add(0.85);
  const flameCol = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.82, 0.45), core).mul(mix(float(0.6), float(1), smoothstep(0.9, 0.2, up))).mul(4.2);
  // Embers: a glowing bed that breathes, hottest in the middle.
  const r = length(uv().sub(vec2(0.5, 0.5))).mul(2);
  const ember = smoothstep(1.0, 0.15, r).mul(mx_noise_float(vec3(uv().mul(9), t.mul(0.6))).mul(0.5).add(0.6)).clamp(0, 1);
  const emberCol = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.5, 0.12), ember).mul(2.4);
  const smokeAge = fract(t.mul(0.09).add(uv().x.mul(0.37)).add(state.w));
  const puff = smoothstep(0.5, 0.1, length(uv().sub(vec2(0.5, 0.5)))).mul(float(1).sub(smokeAge)).mul(smoothstep(0.0, 0.12, smokeAge));
  // Smoke shows by day (when it is what the camera sees) and thins at night.
  const smoke = vec3(0.5, 0.5, 0.52).mul(puff).mul(0.5).mul(float(1.25).sub(strength));
  m.colorNode = select(isSmoke, smoke, select(isEmber, emberCol.mul(strength.mul(0.8).add(0.2)), flameCol.mul(flicker).mul(strength)));
  m.opacityNode = select(isSmoke, puff.mul(0.55).mul(float(1.25).sub(strength)).clamp(0, 1),
    select(isEmber, ember.mul(strength.mul(0.7).add(0.3)).clamp(0, 1), tongue.mul(flicker).mul(strength).clamp(0, 1)));
  m.blending = THREE.NormalBlending;
  return m;
}

export function buildFire(): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [], kind: number[] = [], idx: number[] = [];
  let n = 0;
  const card = (kindId: number, x: number, y: number, z: number, w: number, h: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
    for (const [u, v] of corners) {
      pos.push(x + c * u * w, y + v * h, z + s * u * w);
      uvs.push(u + 0.5, v);
      kind.push(kindId);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    n += 4;
  };
  // The ember bed, lying on the ash.
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push((u - 0.5) * 1.0, 0.07, (v - 0.5) * 1.0); uvs.push(u, v); kind.push(2); }
  idx.push(n, n + 2, n + 1, n, n + 3, n + 2); n += 4;
  // Five flame tongues crossed at the centre, of different heights, and a couple of small ones off-centre.
  for (let i = 0; i < 5; i++) card(0, 0, 0.06, 0, 0.62 - (i % 2) * 0.12, 0.95 - (i % 3) * 0.15, (i / 5) * Math.PI);
  card(0, 0.18, 0.06, 0.08, 0.3, 0.45, 0.7);
  card(0, -0.15, 0.06, -0.12, 0.28, 0.4, 2.1);
  // Six smoke puffs, each its own card, rising in turn.
  for (let i = 0; i < 6; i++) card(1, 0, 0.5, 0, 1.1, 1.1, (i / 6) * Math.PI);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3, 0), 7);
  return g;
}

// ---------------------------------------------------------------------------------------------- tracks
/**
 * The marks the bulldozer leaves. A ribbon of two tread strips laid on the ground, built up as the machine
 * moves: `begin` at a point off the road, `add` as it goes, `end` when it reaches a road again.
 */
export class TrackRibbon {
  mesh: THREE.Mesh;
  private positions: Float32Array;
  private normals: Float32Array;
  private uvs: Float32Array;
  private geometry: THREE.BufferGeometry;
  private count = 0;
  private along = 0;
  private last: { x: number; z: number } | null = null;
  private side: { x: number; z: number } | null = null;
  private readonly capacity: number;
  /** Polyline of the centre line, for the interpreter. */
  points: [number, number][] = [];
  static material: any = null;
  /** Each step lays three strips: the trampled band under the machine, then the two ruts (offset, half width, u start). */
  private static readonly STRIPS: [number, number, number][] = [[0, 1.3, 2], [-0.95, 0.3, 0], [0.95, 0.3, 0]];

  constructor(private layout: { heightAt: (x: number, z: number) => number }, capacity = 2400) {
    this.capacity = capacity;
    const verts = capacity * 3 * 4;
    this.positions = new Float32Array(verts * 3);
    this.normals = new Float32Array(verts * 3);
    this.uvs = new Float32Array(verts * 2);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let s = 0; s < capacity * 3; s++) {
      const v = s * 4;
      index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 400);
    if (!TrackRibbon.material) TrackRibbon.material = createTrackMaterial();
    this.mesh = new THREE.Mesh(this.geometry, TrackRibbon.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'tracks';
  }

  begin(x: number, z: number) {
    this.last = { x, z };
    this.side = null;
    this.points = [[x, z]];
  }

  add(x: number, z: number) {
    const l = this.last;
    if (!l) { this.begin(x, z); return; }
    const d = Math.hypot(x - l.x, z - l.z);
    if (d < 0.7) return;
    // Long steps (a fast-forwarded clock) are cut into short pieces so the strips follow the ground.
    const n = Math.ceil(d / 1.2);
    const x0 = l.x, z0 = l.z;
    for (let i = 1; i <= n; i++) this.step(x0 + ((x - x0) * i) / n, z0 + ((z - z0) * i) / n);
    this.geometry.setDrawRange(0, this.count * 18);
    for (const a of ['position', 'normal', 'uv']) this.geometry.attributes[a].needsUpdate = true;
  }

  private step(x: number, z: number) {
    const l = this.last!;
    if (this.count >= this.capacity) return;
    const d = Math.hypot(x - l.x, z - l.z);
    const nx = -(z - l.z) / d, nz = (x - l.x) / d;
    // Mitre the joint with the previous step, so a bend neither overlaps nor gapes.
    let sx = nx, sz = nz;
    if (this.side && this.count > 0) {
      const mx = nx + this.side.x, mz = nz + this.side.z, k = Math.hypot(mx, mz);
      if (k > 0.6) {
        sx = mx / k; sz = mz / k;
        for (let s = 0; s < 3; s++) this.strip((this.count - 1) * 3 + s, 2, l.x, l.z, sx, sz, s, this.along);
      }
    }
    for (let s = 0; s < 3; s++) {
      const q = this.count * 3 + s;
      this.strip(q, 0, l.x, l.z, sx, sz, s, this.along);
      this.strip(q, 2, x, z, nx, nz, s, this.along + d);
    }
    this.count++;
    this.along += d;
    this.side = { x: nx, z: nz };
    this.last = { x, z };
    this.points.push([x, z]);
  }

  /** Writes one end (vertex 0 or 2) of a strip: its two corners across the track at (x, z). */
  private strip(q: number, end: number, x: number, z: number, nx: number, nz: number, s: number, v: number) {
    const [o, half, u0] = TrackRibbon.STRIPS[s];
    const lift = s ? 0.035 : 0.025;
    const h = (a: number, b: number) => this.layout.heightAt(a, b);
    for (let c = 0; c < 2; c++) {
      const w = o + (c ? half : -half);
      const px = x + nx * w, pz = z + nz * w;
      const i = q * 4 + end + c;
      const gx = h(px + 0.4, pz) - h(px - 0.4, pz), gz = h(px, pz + 0.4) - h(px, pz - 0.4);
      const k = 1 / Math.hypot(gx, 0.8, gz);
      this.positions.set([px, h(px, pz) + lift, pz], i * 3);
      this.normals.set([-gx * k, 0.8 * k, -gz * k], i * 3);
      this.uvs.set([u0 + c, v], i * 2);
    }
  }

  get length(): number {
    let len = 0;
    for (let i = 1; i < this.points.length; i++) len += Math.hypot(this.points[i][0] - this.points[i - 1][0], this.points[i][1] - this.points[i - 1][1]);
    return len;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
  }
}

function createTrackMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const u = uv();
  // u.x is 0..1 across a rut and 2..3 across the trampled band; u.y is metres along the track.
  const band = step(1.5, u.x);
  const x = u.x.sub(band.mul(2));
  const ragged = mx_noise_float(positionWorld.xz.mul(2.3)).mul(0.5).add(0.5);
  // Grouser bars pressed across the rut every 20 cm, faded out with distance so the photograph shows a clean dark line.
  const near = smoothstep(45, 12, positionView.z.negate());
  const bar = smoothstep(0.18, 0.32, abs(fract(u.y.mul(5)).sub(0.5))).mul(near);
  const rutEdge = smoothstep(0.0, 0.2, x).mul(smoothstep(1.0, 0.8, x));
  const lip = smoothstep(0.0, 0.12, x).mul(smoothstep(0.32, 0.12, x)).add(smoothstep(0.68, 0.88, x).mul(smoothstep(1.0, 0.88, x)));
  const soil = vec3(0.075, 0.055, 0.036).mul(float(0.8).add(ragged.mul(0.4)));
  const rutColor = mix(soil.mul(0.9), soil.mul(1.1), bar).add(vec3(0.03, 0.025, 0.018).mul(lip));
  // The band between and beside the ruts: grass pressed flat, darker and duller than the standing field.
  const bandEdge = smoothstep(0.0, 0.35, x).mul(smoothstep(1.0, 0.65, x));
  const bandColor = vec3(0.045, 0.05, 0.026).mul(float(0.85).add(ragged.mul(0.3)));
  m.colorNode = mix(rutColor, bandColor, band);
  m.opacityNode = mix(rutEdge.mul(float(0.8).add(ragged.mul(0.2))), bandEdge.mul(float(0.16).add(ragged.mul(0.14))), band);
  // Churned wet earth keeps a faint sheen in moonlight and at dawn.
  m.roughnessNode = mix(mix(float(0.84), float(0.92), bar), float(0.97), band);
  return m;
}

// ---------------------------------------------------------------------------------------------- placement ghost
/** The see-through preview shown where a tool will be put. `uTint` on the mesh is the colour (green or red). */
export function createGhostMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const tint = userData('uTint', 'vec3');
  m.colorNode = tint;
  m.opacityNode = float(0.34).add(sin(positionWorld.y.mul(9).sub(time.mul(4))).mul(0.08));
  m.userData.ghost = true;
  return m;
}
