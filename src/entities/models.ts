// Real downloaded models (public/assets/models/entities, credited in CREDITS-entities.md) for the vehicles and
// props. The simulation still creates a plain Mesh with the procedural geometry; that geometry carries a hook
// which, the first time the mesh is drawn, loads the model and hangs a copy of it under the mesh. Until the
// file arrives, or if it never does, the procedural version is what shows.
//
// Every copy shares the loaded geometry and materials. A decoy's copy reads the same `uState` (inflated, sagged)
// as the procedural heap: the heap is drawn while the rubber fills, the model dissolves in as it reaches full
// size, and a slack decoy slumps in the vertex shader.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { makeLod } from './lod';
import { Fn, positionGeometry, normalGeometry, userData, vec3, float, mix, hash, screenCoordinate, floor, mx_noise_float } from 'three/tsl';

export type ModelId = 'sherman' | 'halftrack' | 'truck' | 'cub' | 'dozer' | 'campfire' | 'outhouse' | 'fueldrums' | 'pup_tent' | 'ammo_crates' | 'sandbags' | 'jerrycan';

interface Part { geometry: THREE.BufferGeometry; source: THREE.Material }
interface Model { parts: Part[]; box: THREE.Box3; materials: Map<string, THREE.Material[]> }

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const loads = new Map<ModelId, Promise<Model | null>>();

/** Loads a model once; resolves null (and keeps the procedural version) if it cannot be had. */
export function loadModel(id: ModelId): Promise<Model | null> {
  let p = loads.get(id);
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/entities/${id}.glb`).then(async (gltf) => {
      // Bake every node's transform into its geometry so the shaders see the model in metres, nose at +Z.
      const parts: Part[] = [];
      const meshes: any[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
      for (const o of meshes) {
        if (!o.isMesh) return;
        const g = (o.geometry as THREE.BufferGeometry).clone();
        // Quantised attributes would clamp when transformed: widen them to floats first.
        for (const name of ['position', 'normal', 'tangent']) {
          const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
          if (!a || a.array instanceof Float32Array) continue;
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
          g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
        }
        g.applyMatrix4(o.matrixWorld);
        for (const name of Object.keys(g.attributes)) if (/^(uv[1-9]|color_?\d|_)/.test(name)) g.deleteAttribute(name);
        g.computeBoundingSphere();
        // A lighter index over the same vertices, for when the model is far off or seen from the air.
        await makeLod(g);
        parts.push({ geometry: g, source: o.material });
      }
      const box = new THREE.Box3().setFromObject(gltf.scene);
      return { parts, box, materials: new Map() };
    }).catch((error) => {
      console.warn(`[entities] model "${id}" could not be loaded; keeping the procedural version.`, error);
      return null;
    });
    loads.set(id, p);
  }
  return p;
}

// ---------------------------------------------------------------------------------------------- materials
// The screen-door pattern shared by the heap and the model, so one dissolves exactly where the other appears.
const dither = hash(floor(screenCoordinate.x).add(floor(screenCoordinate.y).mul(117.13)));

/**
 * The model's own textures in a node material. For a decoy the shape follows `uState` like the procedural
 * skin: a little short of full height while it dissolves in, and slumping, listing and bulging as it sags.
 */
function convert(src: THREE.MeshStandardMaterial, decoy: boolean): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = src.name;
  m.color.copy(src.color);
  m.map = src.map;
  m.normalMap = src.normalMap;
  if (src.normalMap) m.normalScale.copy(src.normalScale);
  m.roughness = src.roughness;
  m.metalness = src.metalness;
  // One texture node for the packed roughness/metalness map, read for both channels.
  m.roughnessMap = src.roughnessMap;
  m.metalnessMap = src.metalnessMap;
  m.aoMap = src.aoMap;
  m.emissive.copy(src.emissive ?? new THREE.Color(0));
  m.emissiveMap = src.emissiveMap;
  m.transparent = src.transparent;
  m.opacity = src.opacity;
  m.alphaTest = src.alphaTest;
  m.alphaMap = src.alphaMap;
  // Only the first UV set survives the bake, so every map reads that one.
  for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap, m.alphaMap]) if (t) t.channel = 0;
  m.side = src.side;
  m.depthWrite = src.depthWrite;
  if (!src.map && !src.roughnessMap) {
    // Untextured paint: break up the flat colour with mottling and dust so it does not read as plastic.
    const p = positionGeometry;
    const mottle = mx_noise_float(p.mul(1.9)).mul(0.12).add(mx_noise_float(p.mul(7.3)).mul(0.05)).add(1);
    m.colorNode = vec3(m.color.r, m.color.g, m.color.b).mul(mottle);
    m.roughness = Math.max(m.roughness, 0.75);
    m.metalness = Math.min(m.metalness, 0.2);
  }
  if (decoy) {
    const state = userData('uState', 'vec2');
    const fade = userData('uModel', 'vec2').x;
    const p = positionGeometry;
    const n = normalGeometry;
    const g = state.y.clamp(0, 1);
    const h = p.y.div(2.6).clamp(0, 1);
    // The assignments need a stack, so the whole deformation is one function.
    m.positionNode = Fn(() => {
      const q = p.toVar();
      q.y.mulAssign(mix(float(0.9), float(1), fade));
      q.y.mulAssign(float(1).sub(g.mul(float(0.1).add(h.mul(0.4)))));
      q.y.subAssign(g.mul(h).mul(p.x).mul(0.07));
      q.x.mulAssign(float(1).add(g.mul(h).mul(0.12)));
      // Slack rubber creases.
      q.addAssign(n.mul(mx_noise_float(p.mul(vec3(3.1, 4.2, 2.3))).mul(0.05).mul(g.mul(h).add(g.mul(0.2)))));
      return q;
    })();
    m.maskNode = dither.lessThan(fade);
  }
  return m;
}

function materialsFor(model: Model, decoy: boolean) {
  const key = decoy ? 'decoy' : 'real';
  let mats = model.materials.get(key);
  if (!mats) {
    const seen = new Map<THREE.Material, THREE.Material>();
    mats = model.parts.map((part) => {
      let m = seen.get(part.source);
      if (!m) { m = convert(part.source as THREE.MeshStandardMaterial, decoy); seen.set(part.source, m); }
      return m;
    });
    model.materials.set(key, mats);
  }
  return mats;
}

// ---------------------------------------------------------------------------------------------- the hook
export interface ModelOptions {
  /** Decoys dissolve in as they reach full size and sag with the rubber; real things simply replace. */
  decoy: boolean;
  /** Scale the model so its footprint matches the procedural geometry's (for props of no fixed size). */
  fit?: boolean;
  /** Uniform scale from model units to metres (props come in cm, mm or odd units). */
  scale?: number;
  /** Where copies of the model stand, [x, z, turn]; one at the origin when unset. */
  copies?: [number, number, number][];
  /** Extra procedural pieces drawn with the mesh's own material alongside the model (the sound truck's horns). */
  extra?: () => THREE.BufferGeometry;
  /** Other models set down around this one, standing on the ground: [x, z, turn, height above ground]. */
  also?: { id: ModelId; scale: number; copies: [number, number, number, number?][] }[];
}

interface Instance { group: THREE.Group; fade: THREE.Vector2 }

const ZERO = new THREE.Vector2();

/**
 * Marks a procedural geometry so that meshes drawing it show the model `id` instead. The geometry itself is
 * left as it is (nets, ghosts and the fallback still use it).
 */
export function withModel(geometry: THREE.BufferGeometry, id: ModelId, opts: ModelOptions): THREE.BufferGeometry {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  // Swapped in once the model is fully shown: no triangles, the same bounds, the same hook.
  const hidden = new THREE.BufferGeometry();
  hidden.attributes = geometry.attributes;
  hidden.index = geometry.index;
  hidden.setDrawRange(0, 0);
  hidden.boundingSphere = geometry.boundingSphere;
  hidden.boundingBox = geometry.boundingBox;
  let model: Model | null | undefined;
  let extra: THREE.BufferGeometry | null = null;
  const hook = (mesh: THREE.Mesh, material: THREE.Material) => {
    if (mesh.userData.uModel === undefined) mesh.userData.uModel = ZERO;
    if ((material as any).userData?.ghost || !mesh.parent) return;
    if (model === undefined) {
      model = null;
      loadModel(id).then((m) => { model = m; });
      return;
    }
    if (!model) return;
    let inst = mesh.userData.modelInstance as Instance | undefined;
    if (!inst) {
      const group = new THREE.Group();
      const fade = new THREE.Vector2(opts.decoy ? 0 : 1, 0);
      const mats = materialsFor(model, opts.decoy);
      for (const [x, z, r] of opts.copies ?? [[0, 0, 0]]) {
        const copy = new THREE.Group();
        copy.position.set(x, 0, z);
        copy.rotation.y = r;
        if (opts.scale) copy.scale.setScalar(opts.scale);
        model.parts.forEach((part, i) => {
          const child = new THREE.Mesh(part.geometry, mats[i]);
          child.castShadow = mesh.castShadow;
          child.receiveShadow = true;
          child.userData.uState = mesh.userData.uState ?? ZERO;
          child.userData.uModel = fade;
          copy.add(child);
        });
        group.add(copy);
      }
      if (opts.extra) {
        extra ??= opts.extra();
        const child = new THREE.Mesh(extra, material);
        child.castShadow = mesh.castShadow;
        child.receiveShadow = true;
        child.userData.uState = mesh.userData.uState ?? ZERO;
        child.userData.uModel = ZERO;
        group.add(child);
      }
      if (opts.fit) {
        const pb = geometry.boundingBox!, mb = model.box;
        const s = Math.min((pb.max.x - pb.min.x) / (mb.max.x - mb.min.x), (pb.max.z - pb.min.z) / (mb.max.z - mb.min.z));
        group.scale.setScalar(s);
        group.position.set((pb.max.x + pb.min.x) / 2 - ((mb.max.x + mb.min.x) / 2) * s, 0, (pb.max.z + pb.min.z) / 2 - ((mb.max.z + mb.min.z) / 2) * s);
      }
      for (const a of opts.also ?? []) {
        loadModel(a.id).then((m) => {
          if (!m) return;
          const mats = materialsFor(m, false);
          for (const [x, z, r, y = 0] of a.copies) {
            const copy = new THREE.Group();
            copy.position.set(x, y - m.box.min.y * a.scale, z);
            copy.rotation.y = r;
            copy.scale.setScalar(a.scale);
            m.parts.forEach((part, i) => {
              const child = new THREE.Mesh(part.geometry, mats[i]);
              child.castShadow = mesh.castShadow;
              child.receiveShadow = true;
              child.userData.uState = ZERO;
              child.userData.uModel = ZERO;
              copy.add(child);
            });
            group.add(copy);
          }
        });
      }
      inst = { group, fade };
      mesh.userData.modelInstance = inst;
      mesh.userData.uModel = fade;
      mesh.add(group);
    }
    if (opts.decoy) {
      const s = (mesh.userData.uState as THREE.Vector2 | undefined)?.x ?? 1;
      const t = THREE.MathUtils.clamp((s - 0.72) / 0.25, 0, 1);
      inst.fade.x = t * t * (3 - 2 * t);
    }
    inst.group.visible = inst.fade.x > 0.001;
    const want = inst.fade.x >= 0.999 ? hidden : geometry;
    if (mesh.geometry !== want) mesh.geometry = want;
  };
  geometry.userData.modelHook = hook;
  hidden.userData.modelHook = hook;
  return geometry;
}

/** Gives a geometry drawn with the decoy material the defaults the material reads, for meshes without a model. */
export function withDefaults(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.userData.modelHook = (mesh: THREE.Mesh) => { if (mesh.userData.uModel === undefined) mesh.userData.uModel = ZERO; };
  return geometry;
}

// The renderer calls onBeforeRender on every object it draws, passing the geometry: one property check for
// meshes without a hook.
const proto = THREE.Mesh.prototype as any;
if (!proto.__entityHook) {
  const base = proto.onBeforeRender;
  proto.onBeforeRender = function (this: THREE.Mesh, renderer: any, scene: any, camera: any, geometry: THREE.BufferGeometry, material: THREE.Material, group: any) {
    const hook = geometry?.userData?.modelHook;
    if (hook) hook(this, material);
    base.call(this, renderer, scene, camera, geometry, material, group);
  };
  proto.__entityHook = true;
}

/** True once a decoy material mesh would read `uModel`: the procedural heap's half of the cross-dissolve. */
export function heapMask() {
  return dither.greaterThanEqual(userData('uModel', 'vec2').x);
}
