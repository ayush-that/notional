// Real downloaded models (photo-textured buildings, the stone bridge, goods wagons), loaded once and shared by
// every mission. Each model is normalised on load: baked into metres, long axis along X, centred on its
// footprint, standing on y = 0. The world places them with InstancedMesh; anything that fails to load keeps
// its procedural stand-in. Sources and licences: public/assets/models/CREDITS-world.md.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

interface ModelDef {
  file: string;
  /** Height in metres above the ground point. */
  h?: number;
  /** Or: length of the long axis in metres. */
  len?: number;
  /** Rotation applied before anything else (fixes Z-up exports). */
  fix?: [number, number, number];
  /** Extra turn about Y after the long axis is laid along X (to face the front toward +Z). */
  yaw?: number;
  /** Keep the model's own y = 0 as the ground (it has a plinth or foundation below). */
  keepOrigin?: boolean;
}

export const MODELS: Record<string, ModelDef> = {
  tramain: { file: 'tramain.glb', h: 9.5 },
  fumay: { file: 'fumay.glb', h: 9.5 },
  feluy: { file: 'feluy.glb', h: 9.8 },
  romedenne: { file: 'romedenne.glb', h: 9.6 },
  romeree: { file: 'romeree.glb', h: 9 },
  laval: { file: 'laval.glb', h: 14 },
  moncontour: { file: 'moncontour.glb', h: 13 },
  bourges: { file: 'bourges.glb', h: 13 },
  lemans: { file: 'lemans.glb', h: 12 },
  guingamp: { file: 'guingamp.glb', h: 13.5 },
  chatelaudren: { file: 'chatelaudren.glb', h: 12.5 },
  church: { file: 'fagnolle.glb', h: 23, keepOrigin: true },
  ruin: { file: 'ruin.glb', h: 7.8 },
  station: { file: 'station.glb', h: 10 },
  watertower: { file: 'watertower.glb', h: 14 },
  bridge: { file: 'bridge.glb', len: 40 },
  wagon: { file: 'wagon.glb', len: 8.2, fix: [-Math.PI / 2, 0, 0] },
  flatwagon: { file: 'flatwagon.glb', len: 9, fix: [-Math.PI / 2, 0, 0] },
};

export interface Proto {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  /** Size in metres after normalising: x the long axis, y up. */
  size: THREE.Vector3;
  /** Highest point near the middle of the footprint (the roadway of a bridge). */
  topCentre: number;
}

const base = (import.meta as any).env?.BASE_URL ?? './';
let pending: Promise<Map<string, Proto>> | null = null;

/** Meshopt-quantised attributes (normalised int16) would clamp when transformed: widen them to floats first. */
function floatGeometry(src: THREE.BufferGeometry) {
  const g = src.clone();
  for (const name of ['position', 'normal', 'tangent', 'uv', 'uv1']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a || (a.array instanceof Float32Array && !(a as any).isInterleavedBufferAttribute)) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return g;
}

function normalise(def: ModelDef, root: THREE.Object3D): Proto {
  if (def.fix) root.rotation.set(...def.fix);
  root.updateMatrixWorld(true);
  const parts: Proto['parts'] = [];
  root.traverse((o: any) => {
    if (!o.isMesh) return;
    const geometry = floatGeometry(o.geometry).applyMatrix4(o.matrixWorld);
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      // Whole buildings exported as alpha-blended would sort badly and drop their shadows: cut them out instead.
      if (material.transparent || material.alphaTest > 0) {
        material.transparent = false;
        material.alphaTest = 0.5;
        material.depthWrite = true;
      }
      parts.push({ geometry, material });
    }
  });
  const box = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox!); }
  const size = box.getSize(new THREE.Vector3());
  const m = new THREE.Matrix4();
  const centre = box.getCenter(new THREE.Vector3());
  const ground = def.keepOrigin ? 0 : box.min.y;
  m.makeTranslation(-centre.x, -ground, -centre.z);
  let turn = def.yaw ?? 0;
  if (size.z > size.x) turn += Math.PI / 2;
  const s = def.len ? def.len / Math.max(size.x, size.z) : (def.h ?? 1) / (box.max.y - ground);
  m.premultiply(new THREE.Matrix4().makeRotationY(turn)).premultiply(new THREE.Matrix4().makeScale(s, s, s));
  const out = new THREE.Box3();
  const seen = new Set<THREE.BufferGeometry>();
  for (const p of parts) {
    if (!seen.has(p.geometry)) { p.geometry.applyMatrix4(m); seen.add(p.geometry); }
    p.geometry.computeBoundingBox();
    p.geometry.computeBoundingSphere();
    out.union(p.geometry.boundingBox!);
  }
  const outSize = out.getSize(new THREE.Vector3());
  let topCentre = 0;
  for (const g of seen) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i)) < outSize.x * 0.04 && Math.abs(pos.getZ(i)) < outSize.z * 0.15) topCentre = Math.max(topCentre, pos.getY(i));
    }
  }
  return { parts, size: outSize, topCentre };
}

/** Every world model, loaded once. Models that fail to load are simply absent from the map. */
export function loadWorldModels(): Promise<Map<string, Proto>> {
  if (pending) return pending;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const out = new Map<string, Proto>();
  pending = Promise.all(Object.entries(MODELS).map(([key, def]) =>
    loader.loadAsync(`${base}assets/models/world/${def.file}`)
      .then((gltf) => { out.set(key, normalise(def, gltf.scene)); })
      .catch((e) => console.warn(`[models] ${def.file} failed, keeping the procedural version`, e)),
  )).then(() => out);
  return pending;
}

export interface Placement { key: string; x: number; y: number; z: number; rot: number; scale?: number }

/** One InstancedMesh per model part, holding every placement of that model. */
export function instanceModels(protos: Map<string, Proto>, placements: Placement[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'models';
  const byKey = new Map<string, Placement[]>();
  for (const p of placements) {
    if (!protos.has(p.key)) continue;
    if (!byKey.has(p.key)) byKey.set(p.key, []);
    byKey.get(p.key)!.push(p);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, list] of byKey) {
    for (const part of protos.get(key)!.parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rot);
        s.setScalar(p.scale ?? 1);
        mesh.setMatrixAt(i, m4.compose(v.set(p.x, p.y, p.z), q, s));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.name = key;
      group.add(mesh);
    }
  }
  return group;
}
