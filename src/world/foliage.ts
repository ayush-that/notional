// Trees and hedgerows: procedural prototypes drawn instanced, with a level of detail that follows the camera.
// Each plant belongs to a bucket (kind, species, variant, tier); when the camera has moved far enough the
// buckets are refilled, so the trees near the player are full leaf-card models, the ones further off are
// sparse cards, and the far ones closed low-poly crowns. From the air (planning view, the recon camera)
// nothing needs the full model.
//
// Crowns shade as one volume (each card's normal points out from the crown's centre), let the sun through
// when you look toward it, and sway a little in the wind, each plant on its own phase.
// Adapted from the world-taste kit's trees (MIT): prototypes and materials reused, placement and level of
// detail rewritten so they follow the player across a 400 m battlefield.
import * as THREE from 'three/webgpu';
import {
  Fn, vec3, vec4, float, attribute, texture, uv, positionLocal, normalize, mix, smoothstep, sin, instanceIndex, hash,
  transformNormalToView, max, fwidth, positionWorld, cameraPosition, dot, pow, normalGeometry, positionGeometry,
  dFdx, dFdy, length, log2,
} from 'three/tsl';
import { ThinMaterial } from '../lib/shading.js';
import { SPECIES, Geo, card, grow, solid, leafTexture, barkMaterial, leafMaterial } from '../lib/trees.js';
import { Rng, lin } from '../lib/core.js';
import { Layout, pointAt } from './layout';
import { surface } from '../render/assets';
import type { FoliageProto } from './models';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const BUSH = { kind: 'broadleaf', leaf: 0x3a4c22, leafDry: 0x66702e, bark: 0x4a3f32 };
const SPECIES_TABLE: Record<string, any> = { ...SPECIES };

// ------------------------------------------------------------------ textures (canvas, once)
function bushTexture(seed: number) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const rng = new Rng(seed);
  x.clearRect(0, 0, size, size);
  // A dense spray of small leaves, darker toward the middle where they shade each other.
  for (let i = 0; i < 620; i++) {
    const r = Math.sqrt(rng.next()) * size * 0.47;
    const a = rng.next() * Math.PI * 2;
    const px = size / 2 + Math.cos(a) * r, py = size / 2 + Math.sin(a) * r;
    const v = Math.round(70 + (r / (size * 0.47)) * 100 + rng.next() * 50);
    x.fillStyle = `rgba(${v},${v},${v},1)`;
    x.save(); x.translate(px, py); x.rotate(rng.next() * Math.PI * 2);
    x.beginPath(); x.ellipse(0, 0, size * 0.042, size * 0.022, 0, 0, Math.PI * 2); x.fill();
    x.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

// ------------------------------------------------------------------ hedge prototypes (unit height, long axis X)
function growBush(seed: number, sparse = 1) {
  const rng = new Rng(seed);
  const leaves = new Geo();
  const enlarge = 1 / Math.sqrt(sparse);
  const balls: [THREE.Vector3, number][] = [];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    balls.push([V(-0.52 + f * 1.04 + (rng.next() - 0.5) * 0.1, 0.4 + rng.next() * 0.16, (rng.next() - 0.5) * 0.18), 0.3 + rng.next() * 0.1]);
  }
  balls.push([V((rng.next() - 0.5) * 0.5, 0.66 + rng.next() * 0.08, 0), 0.27]);
  const crownC = V(0, 0.36, 0);
  for (const [c, r] of balls) {
    const count = Math.max(3, Math.round(r * 48 * sparse));
    for (let k = 0; k < count; k++) {
      const d = V(rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next() * 2 - 1).normalize();
      const p = c.clone().addScaledVector(d, r * Math.cbrt(rng.next()));
      const out = p.clone().sub(crownC).normalize();
      out.y *= 0.85;
      card(leaves, p, out, (0.3 + rng.next() * 0.14) * enlarge, rng, { x: crownC.x, y: crownC.y, z: crownC.z, w: Math.max(0, Math.min(1, p.y)) });
    }
  }
  return leaves.build();
}

function solidBush(seed: number) {
  const rng = new Rng(seed);
  const leaves = new Geo();
  const cy = 0.47, rx = 0.62, ry = 0.5, rz = 0.44;
  const crown = { x: 0, y: cy, z: 0, w: 0.5 };
  const rows = 5, sides = 10, grid: number[][] = [];
  for (let i = 0; i <= rows; i++) {
    const phi = (i / rows) * Math.PI;
    const row: number[] = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const bulge = k === sides ? 1 : 0.8 + rng.next() * 0.34;
      const d = V(Math.sin(phi) * Math.cos(a), Math.cos(phi), Math.sin(phi) * Math.sin(a));
      const pnt = V(d.x * rx * bulge, cy + d.y * ry * bulge, d.z * rz * bulge);
      row.push(leaves.vert(pnt, d, (k / sides) * 3, (i / rows) * 2, { ...crown, w: Math.max(0, Math.min(1, pnt.y)) }));
    }
    grid.push(row);
  }
  for (let i = 0; i < rows; i++) for (let k = 0; k < sides; k++) {
    const a = grid[i][k], b = grid[i + 1][k], c = grid[i][k + 1], d = grid[i + 1][k + 1];
    leaves.idx.push(a, c, b, c, d, b);
  }
  return leaves.build();
}

function bushMaterial(map: THREE.Texture, atmosphere: any, wind: any, solidCrown = false) {
  const u = atmosphere.uniforms;
  const m = new ThinMaterial({ side: THREE.DoubleSide, roughness: 0.85 });
  const crown = attribute('aCrown', 'vec4');
  const tex = texture(map, uv());
  const leaf = new THREE.Vector3(...lin(BUSH.leaf)), dry = new THREE.Vector3(...lin(BUSH.leafDry));
  const own = hash(instanceIndex.add(11));
  const tint = mix(vec3(leaf), vec3(dry), own.mul(0.55));
  const shade = tex.r.mul(1.1).add(0.22);
  const texel = uv().mul(float((map as any).image.width));
  const mip = max(log2(max(length(dFdx(texel)), length(dFdy(texel)))), 0);
  const a = tex.a.mul(mip.mul(0.25).add(1));
  const alpha = a.sub(0.45).div(max(fwidth(a), 0.03)).add(0.5).saturate();
  m.colorNode = vec4(tint.mul(shade).mul(mix(float(0.42), float(1), smoothstep(0, 0.55, crown.w))), solidCrown ? float(1) : alpha);
  m.alphaTest = solidCrown ? 0 : 0.5;
  m.alphaToCoverage = false;
  if (solidCrown) m.side = THREE.FrontSide;
  m.normalNode = transformNormalToView(normalize(positionGeometry.sub(crown.xyz).normalize().mul(0.8).add(normalGeometry.mul(0.2))));
  m.positionNode = Fn(() => {
    const t = wind.uniforms.time;
    const phase = own.mul(6.28);
    const y = positionGeometry.y;
    const amp = y.mul(y).mul(0.045).mul(wind.uniforms.strength);
    const dx = sin(t.mul(1.3).add(phase)).mul(amp).add(sin(t.mul(3.1).add(phase.mul(3)).add(positionGeometry.x.mul(7))).mul(amp.mul(0.3)));
    return positionLocal.add(vec3(dx.mul(wind.uniforms.dir.x), 0, dx.mul(wind.uniforms.dir.y)));
  })();
  const into = pow(dot(normalize(positionWorld.sub(cameraPosition)), u.sunDir).saturate(), 3);
  m.thin = { transmit: vec3(tint).mul(vec3(1.3, 1.2, 0.6)).mul(0.4).mul(into.mul(0.6).add(0.4)), wrap: 0.2 };
  m.aoNode = mix(float(0.45), float(1), smoothstep(0, 0.7, crown.w));
  return m;
}

// ------------------------------------------------------------------ the system
interface Item {
  x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number;
  species: string; variant: number; bush: boolean;
}

interface Bucket {
  trunk: THREE.InstancedMesh | null;
  leaves: THREE.InstancedMesh;
  /** Real-model parts standing in for trunk and leaves, when loaded. */
  parts: THREE.InstancedMesh[] | null;
  count: number;
}

export class Foliage {
  group = new THREE.Group();
  private items: Item[] = [];
  private buckets = new Map<string, Bucket>();
  private protos = new Map<string, { trunk: THREE.BufferGeometry | null; leaves: THREE.BufferGeometry }>();
  private materials = new Map<string, { bark: any; cards: any; solid: any }>();
  private focus = { x: 1e9, z: 1e9, wide: false };
  private lastFocus = { x: 1e9, z: 1e9 };
  private wide = false;
  counts = { trees: 0, bushes: 0 };

  constructor(private layout: Layout, private atmosphere: any, private wind: any) {
    this.group.name = 'foliage';
    const rng = new Rng(layout.spec.seed * 31 + 7);
    const seed = layout.spec.seed;

    // Trees from the layout.
    for (const t of layout.trees) {
      const spec = SPECIES_TABLE[t.species] ?? SPECIES_TABLE.oak;
      const h = (spec.height[0] + (spec.height[1] - spec.height[0]) * rng.next()) * t.scale;
      const w = h * (0.85 + rng.next() * 0.3);
      this.items.push({ x: t.x, y: layout.heightAt(t.x, t.z) - 0.15, z: t.z, yaw: rng.next() * Math.PI * 2, sx: w, sy: h, sz: w, species: t.species, variant: rng.int(0, 2), bush: false });
    }
    this.counts.trees = layout.trees.length;

    // Hedgerows: a bush every couple of metres along each hedge, its height wandering so the top is never level.
    for (const h of layout.hedges) {
      for (let s = 0.8; s < h.length; s += 1.75) {
        const p = pointAt(h.pts, s);
        const x = p.x + (rng.next() - 0.5) * 0.6, z = p.z + (rng.next() - 0.5) * 0.6;
        if (Math.abs(x) > 212 || Math.abs(z) > 212) continue;
        const swell = 1 + 0.28 * layout.noise.noise2(x / 19, z / 19) + 0.1 * (rng.next() - 0.5);
        const tall = 2.7 + 1.5 * (0.5 + 0.5 * layout.noise.noise2(x / 37 + 4, z / 37)) + rng.next() * 0.5;
        this.items.push({
          x, y: layout.heightAt(x, z) - 0.25, z, yaw: -p.heading + (rng.next() - 0.5) * 0.5,
          sx: 3.1 * swell * (0.92 + rng.next() * 0.2), sy: tall, sz: 2.8 * (0.9 + rng.next() * 0.3),
          species: 'bush', variant: rng.int(0, 2), bush: true,
        });
      }
    }
    this.counts.bushes = this.items.length - this.counts.trees;

    // Materials and prototypes.
    const treeMaps = { conifer: leafTexture('conifer', seed + 1), broadleaf: leafTexture('broadleaf', seed + 2) };
    const bushMap = bushTexture(seed + 3);
    const bark = surface('bark');
    for (const [name, spec] of Object.entries(SPECIES_TABLE)) {
      this.materials.set(name, {
        bark: barkMaterial(spec, bark),
        cards: leafMaterial(spec, treeMaps[spec.kind === 'conifer' ? 'conifer' : 'broadleaf'], atmosphere, wind),
        solid: leafMaterial(spec, treeMaps[spec.kind === 'conifer' ? 'conifer' : 'broadleaf'], atmosphere, wind, true),
      });
    }
    this.materials.set('bush', { bark: null, cards: bushMaterial(bushMap, atmosphere, wind), solid: bushMaterial(bushMap, atmosphere, wind, true) });

    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = V(0, 1, 0);
    const capacities = new Map<string, number>();
    for (const it of this.items) {
      const key = `${it.bush ? 'b' : 't'}:${it.species}:${it.variant}`;
      capacities.set(key, (capacities.get(key) ?? 0) + 1);
    }
    for (const [key, capacity] of capacities) {
      const [, species, variant] = key.split(':');
      const isBush = key.startsWith('b');
      for (const tier of [0, 1, 2]) {
        const proto = this.proto(species, Number(variant), tier, isBush, seed);
        const mats = this.materials.get(species)!;
        const leaves = new THREE.InstancedMesh(proto.leaves, tier === 2 ? mats.solid : mats.cards, capacity);
        let trunk: THREE.InstancedMesh | null = null;
        if (proto.trunk) trunk = new THREE.InstancedMesh(proto.trunk, mats.bark, capacity);
        for (const mesh of [leaves, trunk]) {
          if (!mesh) continue;
          mesh.count = 0;
          mesh.receiveShadow = true;
          mesh.frustumCulled = true;
          this.group.add(mesh);
        }
        this.buckets.set(`${key}:${tier}`, { trunk, leaves, parts: null, count: 0 });
      }
    }
    void m4; void q; void s; void p; void up;
  }

  private proto(species: string, variant: number, tier: number, bush: boolean, seed: number) {
    const key = `${species}:${variant}:${tier}`;
    let proto = this.protos.get(key);
    if (!proto) {
      const s = seed * 101 + variant * 17 + species.length * 7;
      if (bush) {
        proto = { trunk: null, leaves: tier === 2 ? solidBush(s) : growBush(s, tier === 1 ? 0.4 : 1) };
      } else {
        const spec = SPECIES_TABLE[species];
        const built: any = tier === 2 ? solid(spec, s) : grow(spec, s, tier === 1 ? 0.45 : 1);
        proto = { trunk: built.trunk, leaves: built.leaves };
      }
      this.protos.set(key, proto);
    }
    return proto;
  }

  /**
   * Swap procedural prototypes for real models. `pick` names the model for a bucket (kind, species, variant,
   * tier), or null to keep the procedural one. Model geometry is already normalised to the unit prototype.
   */
  useModels(pick: (bush: boolean, species: string, variant: number, tier: number) => FoliageProto | null) {
    const stretched = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    // Hedge bushes overlap their neighbours along the hedge, so the row closes into one bank of leaves.
    const stretch = (g: THREE.BufferGeometry) => {
      if (!stretched.has(g)) stretched.set(g, g.clone().scale(1.5, 1, 1.15));
      return stretched.get(g)!;
    };
    for (const [key, b] of this.buckets) {
      const [kind, species, variant, tier] = key.split(':');
      const bush = kind === 'b';
      const proto = pick(bush, species, Number(variant), Number(tier));
      if (!proto) continue;
      const capacity = b.leaves.instanceMatrix.count;
      b.trunk?.removeFromParent();
      const meshes: THREE.InstancedMesh[] = proto.parts.map((part) => {
        const mesh = new THREE.InstancedMesh(bush ? stretch(part.geometry) : part.geometry, part.material, capacity);
        mesh.count = 0;
        mesh.receiveShadow = true;
        mesh.castShadow = b.leaves.castShadow;
        this.group.add(mesh);
        return mesh;
      });
      if (bush && tier === '1') {
        // Thinned cards at a distance, round a dense crown so the hedge still reads as a dark wall from the air.
        b.leaves.geometry = this.proto(species, Number(variant), 2, true, this.layout.spec.seed).leaves;
        b.leaves.material = this.materials.get(species)!.solid;
        meshes.push(b.leaves);
      } else {
        b.leaves.removeFromParent();
      }
      b.parts = meshes;
    }
    this.lastFocus = { x: 1e9, z: 1e9 };
    this.setFocus(this.focus.x, this.focus.z, this.focus.wide);
    this.setShadowMode(this.focus.wide);
  }

  private meshes(b: Bucket) {
    return b.parts ?? [b.leaves, b.trunk];
  }

  /** Move the level-of-detail focus. `wide` is the view from the air, where nothing needs the full model. */
  setFocus(x: number, z: number, wide: boolean) {
    if (wide === this.wide && Math.hypot(x - this.lastFocus.x, z - this.lastFocus.z) < 22) return;
    this.lastFocus = { x, z };
    this.wide = wide;
    this.focus = { x, z, wide };
    for (const b of this.buckets.values()) b.count = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const R0 = wide ? 0 : 78, R1 = wide ? 250 : 185;
    for (const it of this.items) {
      const d = Math.hypot(it.x - x, it.z - z);
      const tier = d < R0 ? 0 : d < R1 ? 1 : 2;
      const b = this.buckets.get(`${it.bush ? 'b' : 't'}:${it.species}:${it.variant}:${tier}`)!;
      p.set(it.x, it.y, it.z);
      q.setFromAxisAngle(up, it.yaw);
      s.set(it.sx, it.sy, it.sz);
      m4.compose(p, q, s);
      for (const mesh of this.meshes(b)) mesh?.setMatrixAt(b.count, m4);
      b.count++;
    }
    for (const b of this.buckets.values()) {
      for (const mesh of this.meshes(b)) {
        if (!mesh) continue;
        mesh.count = b.count;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.visible = b.count > 0;
        if (b.count > 0) mesh.computeBoundingSphere();
      }
    }
  }

  /** Which meshes throw shadows: near the camera only the full models do; from the air everything does. */
  setShadowMode(wide: boolean) {
    for (const [key, b] of this.buckets) {
      const tier = Number(key.split(':')[3]);
      const cast = wide || tier === 0 || tier === 2;
      b.leaves.castShadow = cast;
      if (b.trunk) b.trunk.castShadow = wide || tier === 0;
      // Distant hedges throw their shadow from the closed crown inside; the thinned cards would only add cost.
      const cards = key.startsWith('b') && tier === 1;
      for (const m of b.parts ?? []) m.castShadow = cast && !(cards && m !== b.leaves);
    }
  }

  /** Detach the shared real-model parts so disposing the world leaves their geometry and materials alone. */
  releaseModels() {
    for (const b of this.buckets.values()) {
      for (const m of b.parts ?? []) if (m !== b.leaves) { m.removeFromParent(); m.dispose(); }
      b.parts = null;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const proto of this.protos.values()) {
      proto.leaves.dispose();
      proto.trunk?.dispose();
    }
    for (const mats of this.materials.values()) {
      mats.bark?.dispose(); mats.cards.dispose(); mats.solid.dispose();
    }
  }
}
