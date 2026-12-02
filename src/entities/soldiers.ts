// The men. A small crowd of jointed figures drawn as instanced body parts, posed procedurally: walking,
// carrying a rolled decoy on their shoulders, lifting a "40-ton tank" as it fills, pumping, sitting by a fire.
//
// Feet are planted by construction: the walk cycle advances with distance travelled (one stride is 1.5 m),
// so a man never skates. Everything is driven from `SoldierState`, which the simulation owns.
import * as THREE from 'three/webgpu';
import { attribute, vec3, float, mix, smoothstep, positionGeometry, sin, time, hash, instanceIndex } from 'three/tsl';
import { lin } from '../lib/core.js';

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
  /** Set false to hide a man who has left the field. */
  active: boolean;
}

const UNIFORM: Record<SoldierKind, { cloth: number[]; legs: number[]; hat: number[]; boots: number[]; skin: number[] }> = {
  us: { cloth: lin(0x6a6a44), legs: lin(0x5c5c3a), hat: lin(0x4a4f30), boots: lin(0x3a2c20), skin: lin(0xb48c6c) },
  farmer: { cloth: lin(0x4c5864), legs: lin(0x3a3630), hat: lin(0x23262b), boots: lin(0x2a2420), skin: lin(0xb8906e) },
  german: { cloth: lin(0x5e6557), legs: lin(0x565c50), hat: lin(0x35382f), boots: lin(0x1c1c1a), skin: lin(0xb08a6a) },
};

// Part geometry: a box of the given size, its origin at the joint it turns about (or its centre when noted).
interface PartDef { name: string; w: number; h: number; d: number; joint: boolean; tint: keyof typeof UNIFORM.us | 'gear' | 'lamp' }
const PARTS: PartDef[] = [
  { name: 'torso', w: 0.4, h: 0.6, d: 0.24, joint: false, tint: 'cloth' },
  { name: 'head', w: 0.19, h: 0.22, d: 0.2, joint: false, tint: 'skin' },
  { name: 'helmet', w: 0.27, h: 0.15, d: 0.29, joint: false, tint: 'hat' },
  { name: 'upperArmL', w: 0.11, h: 0.3, d: 0.11, joint: true, tint: 'cloth' },
  { name: 'upperArmR', w: 0.11, h: 0.3, d: 0.11, joint: true, tint: 'cloth' },
  { name: 'foreArmL', w: 0.095, h: 0.3, d: 0.095, joint: true, tint: 'cloth' },
  { name: 'foreArmR', w: 0.095, h: 0.3, d: 0.095, joint: true, tint: 'cloth' },
  { name: 'thighL', w: 0.15, h: 0.44, d: 0.15, joint: true, tint: 'legs' },
  { name: 'thighR', w: 0.15, h: 0.44, d: 0.15, joint: true, tint: 'legs' },
  { name: 'shinL', w: 0.13, h: 0.44, d: 0.13, joint: true, tint: 'legs' },
  { name: 'shinR', w: 0.13, h: 0.44, d: 0.13, joint: true, tint: 'legs' },
  { name: 'bootL', w: 0.14, h: 0.11, d: 0.27, joint: false, tint: 'boots' },
  { name: 'bootR', w: 0.14, h: 0.11, d: 0.27, joint: false, tint: 'boots' },
  { name: 'kit', w: 0.3, h: 0.36, d: 0.15, joint: false, tint: 'gear' },
  { name: 'lamp', w: 0.12, h: 0.18, d: 0.12, joint: false, tint: 'lamp' },
];

const STRIDE = 1.5;

export class Crowd {
  group = new THREE.Group();
  soldiers: SoldierState[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private tints: Float32Array[] = [];
  private capacity: number;
  private t = 0;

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
    // Cloth: a little shade variation per man so a squad is not four copies of one.
    const own = hash(instanceIndex.mul(3.7).add(1.3));
    material.colorNode = tint.mul(own.mul(0.16).add(0.92)).mul(mix(float(0.78), float(1), smoothstep(0.0, 0.5, positionGeometry.y.add(0.3))));
    material.emissiveNode = tint.mul(isLamp.mul(3.2));
    for (const part of PARTS) {
      const g = new THREE.BoxGeometry(part.w, part.h, part.d);
      if (part.joint) g.translate(0, -part.h / 2, 0);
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
    for (const s of this.soldiers) {
      if (!s.active) continue;
      const u = UNIFORM[s.kind];
      const ph = s.phase;
      const sw = Math.sin(ph), cw = Math.cos(ph);
      let hip = 0.94, lean = s.lean, bob = 0;
      let thighL = 0, thighR = 0, kneeL = 0, kneeR = 0;
      let armL = 0.06, armR = 0.06, elbowL = 0.12, elbowR = 0.12, spread = 0.07;
      let headPitch = 0;
      switch (s.pose) {
        case 'walk': {
          const amp = 0.5 + s.effort * 0.25;
          thighL = sw * amp; thighR = -sw * amp;
          kneeL = Math.max(0, -cw) * 0.9 * amp * 1.6; kneeR = Math.max(0, cw) * 0.9 * amp * 1.6;
          armL = -sw * 0.42 * amp * 1.6; armR = sw * 0.42 * amp * 1.6;
          elbowL = elbowR = 0.25 + s.effort * 0.35;
          bob = Math.abs(cw) * 0.03 * (1 + s.effort);
          lean += 0.05 + s.effort * 0.1;
          break;
        }
        case 'carry': {
          thighL = sw * 0.42; thighR = -sw * 0.42;
          kneeL = Math.max(0, -cw) * 0.7; kneeR = Math.max(0, cw) * 0.7;
          armL = armR = 2.75; elbowL = elbowR = 0.55; spread = 0.22;
          bob = Math.abs(cw) * 0.025;
          lean += 0.06;
          break;
        }
        case 'lift': {
          // Hands up on the rubber, heaving it up as it fills.
          const heave = Math.sin(t * 2.1 + ph) * 0.5 + 0.5;
          thighL = 0.32; thighR = -0.28; kneeL = 0.5 - heave * 0.25; kneeR = 0.35 - heave * 0.2;
          armL = 1.75 + heave * 0.45; armR = 1.75 + heave * 0.45; elbowL = elbowR = 0.45 - heave * 0.2; spread = 0.2;
          hip = 0.9 + heave * 0.05;
          lean += 0.22 - heave * 0.1;
          headPitch = -0.35;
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
          hip = 0.5;
          thighL = thighR = 1.45; kneeL = kneeR = 1.45;
          armL = armR = 0.65; elbowL = elbowR = 0.85;
          lean += 0.12;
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
      e.set(lean, s.yaw, 0, 'YXZ');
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
      put(0, at(0, 0.4, 0));
      put(1, m.makeRotationX(-headPitch).setPosition(0, 0.82, 0.01));
      put(2, m.makeRotationX(-headPitch).setPosition(0, 0.95, 0));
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
      if (s.kind === 'us') put(13, at(0, 0.45, -0.19));
      else if (s.kind === 'german') put(13, m.makeRotationZ(0.5).setPosition(-0.05, 0.45, -0.17));
    }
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
