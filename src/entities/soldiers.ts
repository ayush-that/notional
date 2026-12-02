// The men. A small crowd of jointed figures drawn as instanced body parts, posed procedurally: walking,
// carrying a rolled decoy on their shoulders, lifting a "40-ton tank" as it fills, pumping, sitting by a fire.
//
// Feet are planted by construction: the walk cycle advances with distance travelled (one stride is 1.5 m),
// so a man never skates. Everything is driven from `SoldierState`, which the simulation owns.
import * as THREE from 'three/webgpu';
import { attribute, vec3, float, mix, smoothstep, positionGeometry, normalGeometry, hash, instanceIndex, vertexColor, select, transformNormalToView } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lin } from '../lib/core.js';
import { surface, triNormal, detail } from './textures';
import { loadPeople, hasPerson, Person } from './people';

export type SoldierKind = 'us' | 'farmer' | 'german';
export type Pose = 'idle' | 'walk' | 'carry' | 'lift' | 'pump' | 'sit';

export interface SoldierState {
  kind: SoldierKind;
  pose: Pose;
  x: number;
  z: number;
  yaw: number;
  /** Walk cycle phase, advanced by distance. */
  phase: number;
  /** Extra lean, for the man leaning into a tank. */
  lean: number;
  /** 0..1 how hard the man is working (faster, bigger motions). */
  effort: number;
  /** True while he is drawn with the lighter figure. */
  far?: boolean;
  /** Set false to hide a man who has left the field. */
  active: boolean;
  /** For 'sit': height of the seat above the ground (a driver's seat); 0 or unset sits on the ground. */
  seat?: number;
}

const UNIFORM: Record<SoldierKind, { cloth: number[]; legs: number[]; hat: number[]; boots: number[]; skin: number[] }> = {
  us: { cloth: lin(0x66623f), legs: lin(0x55523a), hat: lin(0x4a4d33), boots: lin(0x3b2a1e), skin: lin(0xb08466) },
  farmer: { cloth: lin(0x4c5864), legs: lin(0x3a3630), hat: lin(0x23262b), boots: lin(0x2a2420), skin: lin(0xb8906e) },
  german: { cloth: lin(0x5e6557), legs: lin(0x565c50), hat: lin(0x35382f), boots: lin(0x1c1c1a), skin: lin(0xb08a6a) },
};

// Part geometry: smooth shapes with their origin at the joint they turn about (or their centre when noted),
// built once and drawn instanced. Vertex colours carry fixed materials (skin, webbing, leather, wood, steel);
// a red channel above 1.5 means "this man's tint for the part, times the green channel" (cloth, helmet).
type Tint = keyof typeof UNIFORM.us | 'gear' | 'lamp';
interface PartDef { name: string; tint: Tint; build: () => THREE.BufferGeometry }

const SKIN = lin(0xb08466);
const WEBBING = lin(0x7d7552);
const LEATHER = lin(0x3b2a1e);
const WOOD = lin(0x5a3a22);
const GUNMETAL = lin(0x26272a);
const GLASSLAMP = lin(0xffd9a0);
const T = (shade = 1): [number, number, number] => [2, shade, 0];

function piece(g: THREE.BufferGeometry, color: number[], m?: THREE.Matrix4) {
  const geo = (g.index ? g : g) as THREE.BufferGeometry;
  if (m) geo.applyMatrix4(m);
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(color.slice(0, 3), i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') geo.deleteAttribute(k);
  return geo;
}
const M4 = () => new THREE.Matrix4();
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  M4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)) as any) as unknown as THREE.BufferGeometry;
  g.computeBoundingSphere();
  return g;
};
/** A limb hanging from its joint: a capsule from 0 down to -len, tapering from r0 to r1. */
function limb(len: number, r0: number, r1: number, color: number[], seg = 10) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r1, -len + r1 - Math.cos(a) * r1)); }
  for (let i = 0; i <= 6; i++) { const a = Math.PI / 2 + (i / 6) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r0, -r0 * 0.4 - Math.cos(a) * r0)); }
  return piece(new THREE.LatheGeometry(pts, seg), color);
}

const PARTS: PartDef[] = [
  { name: 'torso', tint: 'cloth', build: () => {
    // Field jacket over the chest, cinched by the pistol belt, skirt over the hips; collar and canteen.
    const prof = [[0, -0.47], [0.15, -0.46], [0.17, -0.36], [0.165, -0.22], [0.175, -0.05], [0.2, 0.1], [0.205, 0.2], [0.17, 0.27], [0.08, 0.3], [0, 0.31]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    return merge([
      piece(new THREE.LatheGeometry(prof, 14), T(), at(0, 0, 0, 1.06, 1, 0.64)),
      piece(new THREE.CylinderGeometry(0.172, 0.172, 0.055, 14, 1, true), WEBBING, at(0, -0.24, 0, 1.07, 1, 0.66)),
      piece(new THREE.CylinderGeometry(0.075, 0.085, 0.06, 10), T(0.92), at(0, 0.3, 0.0)),
      piece(new THREE.CylinderGeometry(0.048, 0.048, 0.15, 10), lin(0x4a4c34), at(0.15, -0.33, -0.07)),
      piece(new THREE.SphereGeometry(0.03, 8, 6), lin(0x3f412c), at(0.15, -0.25, -0.07)),
      // Suspenders over the shoulders.
      piece(new THREE.BoxGeometry(0.035, 0.42, 0.012), WEBBING, at(-0.09, 0.02, 0.135, 1, 1, 1, -0.12)),
      piece(new THREE.BoxGeometry(0.035, 0.42, 0.012), WEBBING, at(0.09, 0.02, 0.135, 1, 1, 1, -0.12)),
    ]);
  } },
  { name: 'head', tint: 'skin', build: () => merge([
    piece(new THREE.SphereGeometry(0.1, 16, 12), SKIN, at(0, 0.0, 0.0, 0.9, 1.1, 1.0)),
    piece(new THREE.SphereGeometry(0.06, 10, 8), SKIN, at(0, -0.06, 0.035, 1.05, 0.8, 1.0)),
    piece(new THREE.ConeGeometry(0.018, 0.045, 6), SKIN, at(0, -0.005, 0.1, 1, 1, 1, Math.PI / 2 + 0.3)),
    piece(new THREE.SphereGeometry(0.022, 6, 6), SKIN, at(-0.09, -0.005, 0, 0.5, 1, 0.8)),
    piece(new THREE.SphereGeometry(0.022, 6, 6), SKIN, at(0.09, -0.005, 0, 0.5, 1, 0.8)),
    piece(new THREE.CylinderGeometry(0.048, 0.055, 0.12, 10), SKIN, at(0, -0.12, -0.01)),
  ]) },
  { name: 'helmet', tint: 'hat', build: () => merge([
    // M1 steel pot: a deep dome with a rolled rim, the liner's chin strap hanging loose.
    piece(new THREE.SphereGeometry(0.155, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), T(), at(0, -0.095, 0.005, 1, 0.92, 1.1)),
    piece(new THREE.TorusGeometry(0.155, 0.011, 6, 24), T(0.85), at(0, -0.095, 0.005, 1, 1.1, 1, Math.PI / 2)),
    piece(new THREE.RingGeometry(0.155, 0.175, 24), T(0.9), at(0, -0.1, 0.005, 1, 1.1, 1, Math.PI / 2)),
    piece(new THREE.RingGeometry(0.155, 0.175, 24), T(0.8), at(0, -0.1, 0.005, 1, 1.1, 1, -Math.PI / 2)),
    piece(new THREE.TorusGeometry(0.1, 0.006, 4, 12, Math.PI), WEBBING, at(0, -0.1, -0.01, 1, 1.25, 1, Math.PI, Math.PI / 2)),
  ]) },
  { name: 'upperArmL', tint: 'cloth', build: () => limb(0.3, 0.058, 0.05, T()) },
  { name: 'upperArmR', tint: 'cloth', build: () => limb(0.3, 0.058, 0.05, T()) },
  { name: 'foreArmL', tint: 'cloth', build: () => merge([limb(0.25, 0.05, 0.042, T(0.96)), piece(new THREE.SphereGeometry(0.045, 10, 8), SKIN, at(0, -0.29, 0.005, 0.75, 1.15, 0.55))]) },
  { name: 'foreArmR', tint: 'cloth', build: () => merge([limb(0.25, 0.05, 0.042, T(0.96)), piece(new THREE.SphereGeometry(0.045, 10, 8), SKIN, at(0, -0.29, 0.005, 0.75, 1.15, 0.55))]) },
  { name: 'thighL', tint: 'legs', build: () => limb(0.45, 0.082, 0.062, T()) },
  { name: 'thighR', tint: 'legs', build: () => limb(0.45, 0.082, 0.062, T()) },
  // Shin with the canvas legging laced over the boot top.
  { name: 'shinL', tint: 'legs', build: () => merge([limb(0.44, 0.06, 0.048, T()), piece(new THREE.CylinderGeometry(0.058, 0.062, 0.2, 10), LEATHER, at(0, -0.36, 0))]) },
  { name: 'shinR', tint: 'legs', build: () => merge([limb(0.44, 0.06, 0.048, T()), piece(new THREE.CylinderGeometry(0.058, 0.062, 0.2, 10), LEATHER, at(0, -0.36, 0))]) },
  { name: 'bootL', tint: 'boots', build: () => merge([piece(new RoundedBoxGeometry(0.11, 0.09, 0.27, 2, 0.035) as any, LEATHER, at(0, 0, 0.0)), piece(new THREE.BoxGeometry(0.115, 0.02, 0.28), lin(0x1c1712), at(0, -0.045, 0.0))]) },
  { name: 'bootR', tint: 'boots', build: () => merge([piece(new RoundedBoxGeometry(0.11, 0.09, 0.27, 2, 0.035) as any, LEATHER, at(0, 0, 0.0)), piece(new THREE.BoxGeometry(0.115, 0.02, 0.28), lin(0x1c1712), at(0, -0.045, 0.0))]) },
  { name: 'kit', tint: 'gear', build: () => merge([
    // Haversack with the blanket roll on top and the entrenching tool strapped below.
    piece(new RoundedBoxGeometry(0.26, 0.32, 0.11, 2, 0.04) as any, T(1.15), at(0, 0, 0)),
    piece(new THREE.CapsuleGeometry(0.055, 0.26, 4, 10), T(0.95), at(0, 0.19, 0, 1, 1, 1, 0, 0, Math.PI / 2)),
    piece(new RoundedBoxGeometry(0.15, 0.2, 0.05, 1, 0.02) as any, T(0.85), at(0, -0.24, 0.0)),
  ]) },
  { name: 'lamp', tint: 'lamp', build: () => merge([
    piece(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 10), GLASSLAMP, at(0, 0, 0)),
    piece(new THREE.CylinderGeometry(0.03, 0.06, 0.04, 10), T(0.2), at(0, 0.08, 0)),
  ]) },
  { name: 'rifle', tint: 'gear', build: () => merge([
    // Slung rifle: wooden stock and forend, steel barrel, the sling along it.
    piece(new RoundedBoxGeometry(0.045, 0.75, 0.065, 1, 0.015) as any, WOOD, at(0, -0.1, 0)),
    piece(new RoundedBoxGeometry(0.05, 0.25, 0.11, 1, 0.02) as any, WOOD, at(0, -0.55, -0.02)),
    piece(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), GUNMETAL, at(0, 0.42, 0.01)),
    piece(new THREE.BoxGeometry(0.012, 0.9, 0.012), WEBBING, at(0, -0.1, 0.05)),
  ]) },
  { name: 'cap', tint: 'hat', build: () => merge([
    // The farmer's flat cloth cap: a soft crown pulled forward over a short peak.
    piece(new THREE.CylinderGeometry(0.114, 0.106, 0.05, 16), T(), at(0, -0.05, 0.01, 1, 1, 1.1, 0.1)),
    piece(new THREE.SphereGeometry(0.114, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), T(0.95), at(0, -0.026, 0.016, 1.02, 0.4, 1.14, 0.12)),
    piece(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16, 1, false, -Math.PI / 2, Math.PI), T(0.85), at(0, -0.072, 0.1, 1.2, 1, 0.8, 0.2)),
  ]) },
];

const STRIDE = 1.5;

export class Crowd {
  group = new THREE.Group();
  soldiers: SoldierState[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private tints: Float32Array[] = [];
  private capacity: number;
  private t = 0;
  /** Real figures by kind, reused frame to frame; kinds whose model has not loaded stay procedural. */
  private people = new Map<SoldierKind, Person[]>();
  /** Where the camera is, so far figures can be drawn lighter. Set by the game each frame. */
  eye: { x: number; z: number; far: boolean } | null = null;

  // Scratch objects, reused every frame.
  private root = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private rot = new THREE.Matrix4();
  private tmp = new THREE.Matrix4();

  constructor(capacity = 40) {
    this.capacity = capacity;
    this.group.name = 'crowd';
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    const tint = attribute('aTint', 'vec3');
    const isLamp = attribute('aLamp', 'float');
    const vc = vertexColor().rgb;
    const tinted = vc.r.greaterThan(1.5);
    // Cloth: a little shade variation per man so a squad is not four copies of one, faded and muddy below.
    const own = hash(instanceIndex.mul(3.7).add(1.3));
    const wool = surface('wool');
    const p = positionGeometry, n = normalGeometry;
    const weave = mix(float(1), detail(wool.diff, p, n, 5.0).clamp(0.6, 1.4), wool.ready.mul(0.6));
    const cloth = tint.mul(vc.g).mul(own.mul(0.16).add(0.92)).mul(weave);
    material.colorNode = select(tinted, cloth, vc).mul(mix(float(0.8), float(1), smoothstep(-0.4, 0.3, p.y)));
    material.roughnessNode = select(tinted, float(0.95), select(vc.g.greaterThan(0.5), float(0.6), float(0.7)));
    material.normalNode = transformNormalToView(triNormal(wool.nor, p, n, 5.0, select(tinted, wool.ready.mul(0.7), float(0))));
    material.emissiveNode = tint.mul(isLamp.mul(3.2)).mul(select(tinted, float(0), float(1)));
    for (const part of PARTS) {
      const g = part.build();
      const tints = new Float32Array(capacity * 3);
      const lamp = new Float32Array(capacity);
      g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 3));
      g.setAttribute('aLamp', new THREE.InstancedBufferAttribute(lamp, 1));
      const mesh = new THREE.InstancedMesh(g, material, capacity);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      this.tints.push(tints);
      this.group.add(mesh);
    }
    void loadPeople();
  }

  add(kind: SoldierKind, pose: Pose, x: number, z: number, yaw: number): SoldierState {
    const s: SoldierState = { kind, pose, x, z, yaw, phase: Math.random() * 6, lean: 0, effort: 0.5, active: true };
    this.soldiers.push(s);
    if (this.soldiers.length > this.capacity) this.soldiers.length = this.capacity;
    return s;
  }

  clear() {
    this.soldiers.length = 0;
  }

  /** Moves a man forward by `dist` metres, keeping his feet in step with the ground. */
  static advance(s: SoldierState, dist: number) {
    s.phase += (dist / STRIDE) * Math.PI * 2;
  }

  update(dt: number, heightAt: (x: number, z: number) => number) {
    this.t += dt;
    const t = this.t;
    const counts = new Array(PARTS.length).fill(0);
    const root = this.root, m = this.m, m2 = this.m2, rot = this.rot, tmp = this.tmp;
    const e = new THREE.Euler();
    const used = new Map<SoldierKind, number>();
    for (const s of this.soldiers) {
      if (!s.active) continue;
      const u = UNIFORM[s.kind];
      const ph = s.phase;
      const sw = Math.sin(ph), cw = Math.cos(ph);
      let hip = 0.94, lean = s.lean, bob = 0;
      let thighL = 0, thighR = 0, kneeL = 0, kneeR = 0;
      let armL = 0.06, armR = 0.06, elbowL = 0.12, elbowR = 0.12, spread = 0.07;
      let headPitch = 0, roll = 0;
      switch (s.pose) {
        case 'walk': {
          const amp = 0.5 + s.effort * 0.25;
          thighL = sw * amp; thighR = -sw * amp;
          kneeL = Math.max(0, -cw) * 0.9 * amp * 1.6; kneeR = Math.max(0, cw) * 0.9 * amp * 1.6;
          armL = -sw * 0.42 * amp * 1.6; armR = sw * 0.42 * amp * 1.6;
          elbowL = elbowR = 0.25 + s.effort * 0.35;
          bob = Math.abs(cw) * 0.03 * (1 + s.effort);
          lean += 0.05 + s.effort * 0.1;
          roll = sw * 0.035;
          headPitch = -0.04 - s.effort * 0.08;
          break;
        }
        case 'carry': {
          thighL = sw * 0.42; thighR = -sw * 0.42;
          kneeL = Math.max(0, -cw) * 0.7; kneeR = Math.max(0, cw) * 0.7;
          armL = armR = 2.75; elbowL = elbowR = 0.55; spread = 0.22;
          bob = Math.abs(cw) * 0.025;
          lean += 0.06;
          roll = sw * 0.045;
          break;
        }
        case 'lift': {
          // Stooped over the rubber, hands under the skin, easing it up and out as it fills.
          const heave = Math.sin(t * 1.7 + ph) * 0.5 + 0.5;
          thighL = 0.55; thighR = -0.1; kneeL = 0.75 - heave * 0.2; kneeR = 0.3;
          armL = 1.15 + heave * 0.35; armR = 1.05 + heave * 0.4; elbowL = 0.55 - heave * 0.2; elbowR = 0.6 - heave * 0.25; spread = 0.16;
          hip = 0.86 + heave * 0.04;
          lean += 0.42 - heave * 0.14;
          headPitch = -0.25;
          break;
        }
        case 'pump': {
          const stroke = Math.sin(t * 5.2 + ph);
          hip = 0.62;
          thighL = 1.35; kneeL = 1.5; thighR = 0.1; kneeR = 1.55;
          armL = 1.0 + stroke * 0.4; armR = 1.0 + stroke * 0.4; elbowL = elbowR = 0.9 - stroke * 0.35;
          lean += 0.3 + stroke * 0.08;
          headPitch = 0.2;
          break;
        }
        case 'sit': {
          if (s.seat && s.seat > 0) {
            // On a seat: thighs level, hands forward on the levers.
            hip = s.seat + 0.08;
            thighL = thighR = 1.45; kneeL = kneeR = 1.45;
            armL = armR = 0.75; elbowL = elbowR = 0.7;
            lean += 0.08;
          } else {
            // On the ground, knees up, forearms on the knees; every other man stretches a leg out.
            hip = 0.24;
            thighL = 1.95; kneeL = 1.4;
            const stretch = Math.sin(ph * 12.9898) > 0;
            thighR = stretch ? 1.5 : 1.85; kneeR = stretch ? 0.12 : 1.3;
            armL = armR = 0.85; elbowL = elbowR = 0.75; spread = 0.12;
            lean -= 0.12;
          }
          headPitch = 0.1 + Math.sin(t * 0.4 + ph) * 0.06;
          break;
        }
        default: {
          // Standing: never quite still.
          const breathe = Math.sin(t * 1.3 + ph);
          armL = 0.05 + breathe * 0.02; armR = 0.05 - breathe * 0.02;
          lean += breathe * 0.012;
          headPitch = Math.sin(t * 0.5 + ph * 2) * 0.08;
        }
      }
      const y = heightAt(s.x, s.z);
      // Root: at the hips, turned to face `yaw`, leaning forward.
      e.set(lean, s.yaw, roll, 'YXZ');
      rot.makeRotationFromEuler(e);
      root.makeTranslation(s.x, y + hip + bob, s.z).multiply(rot);
      const put = (index: number, local: THREE.Matrix4, lamp = 0) => {
        const mesh = this.meshes[index];
        const i = counts[index]++;
        m2.multiplyMatrices(root, local);
        mesh.setMatrixAt(i, m2);
        const c = PARTS[index].tint;
        const col = c === 'gear' ? u.hat : c === 'lamp' ? LAMP : u[c as keyof typeof u];
        this.tints[index][i * 3] = col[0]; this.tints[index][i * 3 + 1] = col[1]; this.tints[index][i * 3 + 2] = col[2];
        (mesh.geometry.attributes.aLamp as THREE.InstancedBufferAttribute).array[i] = lamp;
      };
      const at = (x: number, yy: number, z: number) => tmp.makeTranslation(x, yy, z);
      const rx = (a: number) => rot.makeRotationX(-a);
      if (hasPerson(s.kind)) {
        const n = used.get(s.kind) ?? 0;
        used.set(s.kind, n + 1);
        let pool = this.people.get(s.kind);
        if (!pool) this.people.set(s.kind, (pool = []));
        let person = pool[n];
        if (!person) { person = Person.create(s.kind)!; pool.push(person); this.group.add(person.object); }
        person.pose(s.x, y + hip + bob, s.z, s.yaw, { lean, roll, headPitch, spread, thighL, thighR, kneeL, kneeR, armL, armR, elbowL, elbowR });
        if (this.eye) {
          const d = this.eye.far ? 1e9 : Math.hypot(s.x - this.eye.x, s.z - this.eye.z);
          person.setFar(s.far ? d > 24 : d > 28);
          s.far = d > 24;
        }
        if (s.kind !== 'us' && (s.pose === 'walk' || s.pose === 'idle')) {
          const h = person.handPosition();
          m.makeRotationY(s.yaw).setPosition(h.x, h.y - 0.13, h.z);
          put(14, m.premultiply(m2.copy(root).invert()), s.kind === 'farmer' ? 1 : 0.6);
        }
        // A sitting man has put his rifle down.
        if (s.pose === 'sit') continue;
        if (s.kind === 'us') put(15, m.makeRotationZ(0.42).setPosition(0.02, 0.42, -0.22));
        else if (s.kind === 'german') put(15, m.makeRotationZ(0.5).setPosition(-0.05, 0.42, -0.2));
        continue;
      }
      put(0, at(0, 0.4, 0));
      put(1, m.makeRotationX(-headPitch).setPosition(0, 0.82, 0.01));
      put(s.kind === 'farmer' ? 16 : 2, m.makeRotationX(-headPitch).setPosition(0, 0.95, 0));
      // Arms.
      for (const side of [-1, 1]) {
        const L = side < 0;
        const sh = at(side * 0.245, 0.66, 0);
        m.multiplyMatrices(sh, m2.makeRotationZ(side * spread)).multiply(rx(L ? armL : armR));
        put(L ? 3 : 4, m);
        // Forearm hangs from the elbow, bent forward.
        m.multiply(at(0, -0.3, 0)).multiply(rx(L ? elbowL : elbowR));
        put(L ? 5 : 6, m);
        if (s.kind !== 'us' && (s.pose === 'walk' || s.pose === 'idle')) {
          // The lantern, carried low in the right hand.
          if (!L) put(14, m.multiply(at(0, -0.42, 0.02)), s.kind === 'farmer' ? 1 : 0.6);
        }
      }
      // Legs.
      for (const side of [-1, 1]) {
        const L = side < 0;
        m.multiplyMatrices(at(side * 0.1, -0.06, 0), rx(L ? thighL : thighR));
        put(L ? 7 : 8, m);
        m.multiply(at(0, -0.44, 0)).multiply(rx(-(L ? kneeL : kneeR)));
        put(L ? 9 : 10, m);
        put(L ? 11 : 12, m.multiply(at(0, -0.47, 0.06)));
      }
      // Kit: a pack on the back for the Americans, a slung rifle for the Germans, nothing for the farmer.
      if (s.kind === 'us') {
        put(13, at(0, 0.42, -0.2));
        put(15, m.makeRotationZ(0.42).setPosition(0.02, 0.4, -0.29));
      } else if (s.kind === 'german') put(15, m.makeRotationZ(0.5).setPosition(-0.05, 0.42, -0.17));
    }
    for (const [kind, pool] of this.people) pool.forEach((p, i) => { p.object.visible = i < (used.get(kind) ?? 0); });
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      mesh.count = counts[i];
      mesh.instanceMatrix.needsUpdate = true;
      (mesh.geometry.attributes.aTint as THREE.InstancedBufferAttribute).needsUpdate = true;
      (mesh.geometry.attributes.aLamp as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.geometry.dispose();
    (this.meshes[0].material as THREE.Material).dispose();
  }
}

const LAMP = lin(0xffc878);
