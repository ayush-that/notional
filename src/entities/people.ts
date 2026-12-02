// Real people for the crowd: the downloaded German and farmer (Mixamo rigs) and the American GI, who comes
// without a rig and is given the German's skeleton by copying skin weights from the nearest German vertex.
// Bones are posed procedurally from the crowd's joint angles, so every behaviour keeps its existing motion.
// If a model cannot be loaded the crowd keeps drawing its procedural mannequin for that kind.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeLod, setLod } from './lod';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { SoldierKind } from './soldiers';

/** Joint angles in the crowd's convention (radians; "L" is the man's side at -x). */
export interface Joints {
  lean: number; roll: number; headPitch: number; spread: number;
  thighL: number; thighR: number; kneeL: number; kneeR: number;
  armL: number; armR: number; elbowL: number; elbowR: number;
}

const BONES = ['Hips', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftHand'] as const;
type BoneKey = (typeof BONES)[number];
const key = (name: string) => name.replace(/^mixamorig:?/, '').replace(/_\d+$/, '');

interface Rest { local: THREE.Quaternion; parent: THREE.Quaternion; parentInv: THREE.Quaternion }
interface Template { scene: THREE.Object3D; rest: Map<BoneKey, Rest>; scale: number; hip: number }

const CURL_AXIS = new THREE.Vector3(1, 0, 0);
const HEIGHT: Record<SoldierKind, number> = { us: 1.8, german: 1.8, farmer: 1.74 };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const url = (id: string) => `${import.meta.env.BASE_URL}assets/models/entities/${id}.glb`;

function bonesOf(root: THREE.Object3D) {
  const map = new Map<string, THREE.Bone>();
  root.traverse((o: any) => { if (o.isBone) map.set(key(o.name), o); });
  return map;
}

/** Floats for quantised attributes, so transforms do not clamp. */
function widen(g: THREE.BufferGeometry) {
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a || a.array instanceof Float32Array) continue;
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
  }
  return g;
}

/**
 * Brings the rig to a neutral stance (arms hanging, legs straight) and records each driven bone's rest
 * rotation and its parent's orientation in the model frame, so joint angles can be given in model axes.
 */
function prepare(scene: THREE.Object3D, height: number): Template {
  scene.updateMatrixWorld(true);
  const bones = bonesOf(scene);
  const box = new THREE.Box3().setFromObject(scene);
  const scale = height / (box.max.y - box.min.y);
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const hang = (from: string, to: string) => {
    const bone = bones.get(from), child = bones.get(to);
    if (!bone || !child) return;
    scene.updateMatrixWorld(true);
    bone.getWorldPosition(a); child.getWorldPosition(b);
    const turn = q.setFromUnitVectors(b.sub(a).normalize(), down);
    bone.parent!.getWorldQuaternion(pq);
    const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(turn);
    bone.quaternion.copy(pq.invert().multiply(world));
  };
  for (const side of ['Left', 'Right']) {
    hang(`${side}Arm`, `${side}ForeArm`);
    hang(`${side}ForeArm`, `${side}Hand`);
    hang(`${side}UpLeg`, `${side}Leg`);
    hang(`${side}Leg`, `${side}Foot`);
  }
  // Relaxed hands: every finger joint curled a little, the thumb less.
  for (const [k, bone] of bones) {
    const f = /Hand(Index|Middle|Ring|Pinky|Thumb)[123]$/.exec(k);
    if (f) bone.rotateOnAxis(CURL_AXIS, f[1] === 'Thumb' ? 0.2 : 0.55);
  }
  scene.updateMatrixWorld(true);
  const rest = new Map<BoneKey, Rest>();
  for (const k of BONES) {
    const bone = bones.get(k);
    if (!bone) continue;
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    rest.set(k, { local: bone.quaternion.clone(), parent, parentInv: parent.clone().invert() });
  }
  // Hip height above the soles: the toe joints sit a centimetre or so above the ground.
  const sole = Math.min(...['LeftToeBase', 'RightToeBase'].map((k) => bones.get(k)?.getWorldPosition(b).y ?? box.min.y));
  const hip = (bones.get('Hips')!.getWorldPosition(a).y - sole) * scale + 0.015;
  return { scene, rest, scale, hip };
}

/** The GI's meshes, skinned to a copy of the German's skeleton with weights taken from the nearest German vertices. */
function rigGI(gi: THREE.Object3D, german: THREE.Object3D): THREE.Object3D {
  const rig = SkeletonUtils.clone(german);
  rig.updateMatrixWorld(true);
  const skinned: THREE.SkinnedMesh[] = [];
  rig.traverse((o: any) => { if (o.isSkinnedMesh) skinned.push(o); });
  const body = skinned.reduce((x, y) => (x.geometry.attributes.position.count >= y.geometry.attributes.position.count ? x : y));
  const bones = body.skeleton.bones;

  // German source vertices as they stand (A-pose, like the GI), weighted against the body skeleton, in a grid.
  const pts: number[] = [], idx: number[] = [], wts: number[] = [];
  const gbox = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const m of skinned) {
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const map = m.skeleton.bones.map((bone) => Math.max(0, bones.indexOf(bone)));
    for (let i = 0; i < m.geometry.attributes.position.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      pts.push(v.x, v.y, v.z);
      gbox.expandByPoint(v);
      for (let k = 0; k < 4; k++) { idx.push(map[si.getComponent(i, k)]); wts.push(sw.getComponent(i, k)); }
    }
  }
  const cell = (gbox.max.y - gbox.min.y) / 40;
  const grid = new Map<string, number[]>();
  const cellKey = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < pts.length / 3; i++) {
    const k = cellKey(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }

  // Put the GI in the German's place: same height, standing on the same ground, centred.
  gi.updateMatrixWorld(true);
  const ibox = new THREE.Box3().setFromObject(gi);
  const s = (gbox.max.y - gbox.min.y) / (ibox.max.y - ibox.min.y);
  const place = new THREE.Matrix4().makeTranslation((gbox.min.x + gbox.max.x) / 2, gbox.min.y, (gbox.min.z + gbox.max.z) / 2)
    .multiply(new THREE.Matrix4().makeScale(s, s, s))
    .multiply(new THREE.Matrix4().makeTranslation(-(ibox.min.x + ibox.max.x) / 2, -ibox.min.y, -(ibox.min.z + ibox.max.z) / 2));
  // Each bone's skinning matrix in the body's frame; a GI vertex goes back to bind space through the inverse
  // of its blended matrix (the German's file stands in a different pose from the one it was bound in).
  const toBody = body.matrixWorld.clone().invert();
  const skin = bones.map((bone, i) => new THREE.Matrix4().multiplyMatrices(body.bindMatrixInverse, bone.matrixWorld).multiply(body.skeleton.boneInverses[i]).multiply(body.bindMatrix));
  const blend = new THREE.Matrix4(), part = new THREE.Matrix4(), nm = new THREE.Matrix3();

  const near: [number, number][] = [];
  const meshes: THREE.Mesh[] = [];
  gi.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    const g = widen(mesh.geometry.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(place, mesh.matrixWorld));
    const pos = g.attributes.position;
    const skinIndex = new Uint16Array(pos.count * 4), skinWeight = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      near.length = 0;
      for (let r = 1; r <= 4 && near.length < 4; r++) {
        near.length = 0;
        const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
          const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (list) for (const j of list) near.push([j, (pts[j * 3] - x) ** 2 + (pts[j * 3 + 1] - y) ** 2 + (pts[j * 3 + 2] - z) ** 2]);
        }
      }
      near.sort((p, q) => p[1] - q[1]);
      const acc = new Map<number, number>();
      const n = Math.min(4, near.length);
      for (let k = 0; k < n; k++) {
        const [j, d] = near[k];
        const w = 1 / (d + cell * cell * 0.01);
        for (let c = 0; c < 4; c++) acc.set(idx[j * 4 + c], (acc.get(idx[j * 4 + c]) ?? 0) + wts[j * 4 + c] * w);
      }
      const top = [...acc.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
      const sum = top.reduce((t, e) => t + e[1], 0) || 1;
      top.forEach(([bone, w], c) => { skinIndex[i * 4 + c] = bone; skinWeight[i * 4 + c] = w / sum; });
      if (!top.length) skinWeight[i * 4] = 1;
    }
    g.applyMatrix4(toBody);
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      blend.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let c = 0; c < 4; c++) {
        const w = skinWeight[i * 4 + c];
        if (!w) continue;
        part.copy(skin[skinIndex[i * 4 + c]]).multiplyScalar(w);
        for (let e = 0; e < 16; e++) blend.elements[e] += part.elements[e];
      }
      blend.invert();
      v.fromBufferAttribute(pos, i).applyMatrix4(blend);
      pos.setXYZ(i, v.x, v.y, v.z);
      if (nor) { v.fromBufferAttribute(nor, i).applyMatrix3(nm.getNormalMatrix(blend)).normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
    }
    g.computeBoundingSphere();
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    for (const name of Object.keys(g.attributes)) if (/^(uv[1-9]|color_?\d|_)/.test(name)) g.deleteAttribute(name);
    const sm = new THREE.SkinnedMesh(g, mesh.material);
    sm.name = `gi-${mesh.name}`;
    body.parent!.add(sm);
    sm.position.copy(body.position); sm.quaternion.copy(body.quaternion); sm.scale.copy(body.scale);
    sm.updateMatrixWorld(true);
    sm.bind(body.skeleton, body.bindMatrix);
  }
  // The skeleton may hang under one of the German meshes: hide those instead of taking them out.
  for (const m of skinned) { if (m.children.length) m.visible = false; else m.removeFromParent(); }
  return rig;
}

const templates = new Map<SoldierKind, Template | null>();
let loading: Promise<void> | null = null;

/** Starts loading the three people once; kinds that fail stay procedural. */
export function loadPeople() {
  loading ??= (async () => {
    const get = (id: string) => loader.loadAsync(url(id)).then((g) => g.scene).catch((error) => {
      console.warn(`[entities] person "${id}" could not be loaded; keeping the procedural figure.`, error);
      return null;
    });
    const [gi, german, farmer] = await Promise.all([get('gi'), get('german'), get('farmer')]);
    if (german) {
      templates.set('german', prepare(SkeletonUtils.clone(german), HEIGHT.german));
      if (gi) {
        try { templates.set('us', prepare(rigGI(gi, german), HEIGHT.us)); }
        catch (error) { console.warn('[entities] the GI could not be rigged; keeping the procedural figure.', error); }
      }
    }
    if (farmer) templates.set('farmer', prepare(farmer, HEIGHT.farmer));
    // Lighter versions of each figure, for the men seen across a field.
    for (const t of templates.values()) {
      if (!t) continue;
      const meshes: THREE.Mesh[] = [];
      t.scene.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
      for (const m of meshes) await makeLod(m.geometry, 0.2, 0.03);
    }
  })();
  return loading;
}

export function hasPerson(kind: SoldierKind) {
  return !!templates.get(kind);
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const eu = new THREE.Euler();

/** One posed copy of a person. Geometry and materials are shared with every other copy of the same kind. */
export class Person {
  readonly object = new THREE.Group();
  private bones = new Map<BoneKey, THREE.Bone>();
  private hand = new THREE.Vector3();
  private far = false;

  constructor(readonly kind: SoldierKind, private template: Template) {
    const scene = SkeletonUtils.clone(template.scene);
    const inner = new THREE.Group();
    inner.scale.setScalar(template.scale);
    inner.add(scene);
    this.object.add(inner);
    const all = bonesOf(scene);
    for (const k of BONES) { const b = all.get(k); if (b) this.bones.set(k, b); }
    scene.traverse((o: any) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = o.geometry.attributes.position.count > 1500;
      o.receiveShadow = true;
    });
  }

  static create(kind: SoldierKind) {
    const t = templates.get(kind);
    return t ? new Person(kind, t) : null;
  }

  private turn(k: BoneKey, x: number, z = 0) {
    const bone = this.bones.get(k), rest = this.template.rest.get(k);
    if (!bone || !rest) return;
    qa.setFromEuler(eu.set(x, 0, z, 'XYZ'));
    bone.quaternion.copy(rest.parentInv).multiply(qa).multiply(rest.parent).multiply(rest.local);
  }

  /** Stands the man with his hip joint at `hipY` and sets every joint from the crowd's angles. */
  pose(x: number, hipY: number, z: number, yaw: number, j: Joints) {
    this.object.position.set(x, hipY - this.template.hip, z);
    this.object.rotation.y = yaw;
    qb.setFromEuler(eu.set(j.lean, 0, j.roll, 'XYZ'));
    const hips = this.bones.get('Hips'), rest = this.template.rest.get('Hips');
    if (hips && rest) hips.quaternion.copy(rest.parentInv).multiply(qb).multiply(rest.parent).multiply(rest.local);
    this.turn('Neck', -j.headPitch * 0.4);
    this.turn('Head', -j.headPitch * 0.6);
    // The crowd's "L" side is at -x, which is the model's right.
    this.turn('RightArm', -j.armL, -j.spread);
    this.turn('LeftArm', -j.armR, j.spread);
    this.turn('RightForeArm', -j.elbowL);
    this.turn('LeftForeArm', -j.elbowR);
    this.turn('RightUpLeg', -j.thighL);
    this.turn('LeftUpLeg', -j.thighR);
    this.turn('RightLeg', j.kneeL);
    this.turn('LeftLeg', j.kneeR);
    const flat = (t: number, k: number) => THREE.MathUtils.clamp(-(j.lean - t + k), -0.6, 0.6);
    this.turn('RightFoot', flat(j.thighL, j.kneeL));
    this.turn('LeftFoot', flat(j.thighR, j.kneeR));
  }

  /** Draws the lighter figure when he is far from the camera or the field is seen from the air. */
  setFar(far: boolean) {
    if (far === this.far) return;
    this.far = far;
    setLod(this.object, far);
  }

  /** World position of the lantern hand (the crowd's "R" side, the model's left), valid after `pose`. */
  handPosition() {
    this.object.updateMatrixWorld(true);
    const h = this.bones.get('LeftHand');
    return h ? h.getWorldPosition(this.hand) : this.hand.copy(this.object.position);
  }
}
