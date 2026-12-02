// Level of detail for the downloaded models. A model keeps its full mesh only near the camera; farther off, and
// from the air, it is drawn with a lighter index over the same vertices. A field full of vehicles then costs a
// fraction of the triangles in the main view and in every shadow pass.
import * as THREE from 'three/webgpu';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const lods = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Builds a lighter version of `g`: the same vertices and attributes, fewer triangles. Returns null when the
 * geometry is already small or does not simplify usefully.
 * @param ratio  share of the triangles to aim for
 * @param error  largest allowed deviation, as a share of the model's size
 */
export async function makeLod(g: THREE.BufferGeometry, ratio = 0.14, error = 0.03): Promise<THREE.BufferGeometry | null> {
  const pos = g.getAttribute('position');
  if (!pos || !g.index || g.index.count < 3000) return null;
  let positions: Float32Array;
  if (!(pos as any).isInterleavedBufferAttribute && pos.array instanceof Float32Array && pos.itemSize === 3) positions = pos.array;
  else {
    positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { positions[i * 3] = pos.getX(i); positions[i * 3 + 1] = pos.getY(i); positions[i * 3 + 2] = pos.getZ(i); }
  }
  const indices = new Uint32Array(g.index.array as ArrayLike<number>);
  await MeshoptSimplifier.ready;
  const target = Math.max(300, Math.floor((indices.length * ratio) / 3) * 3);
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error, ['Prune']);
  if (out.length > indices.length * 0.7) return null;
  const lod = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) lod.setAttribute(name, g.attributes[name]);
  lod.setIndex(new THREE.BufferAttribute(out, 1));
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  lod.boundingSphere = g.boundingSphere;
  lod.boundingBox = g.boundingBox;
  lods.set(g, lod);
  return lod;
}

/** The lighter version of a geometry, if one was made for it. */
export function lodOf(g: THREE.BufferGeometry): THREE.BufferGeometry | undefined {
  return lods.get(g);
}

/** Swaps every mesh under `root` whose geometry has a lighter version. */
export function setLod(root: THREE.Object3D, far: boolean) {
  root.traverse((o: any) => {
    if (!o.isMesh) return;
    const full = o.geometry as THREE.BufferGeometry;
    const lod = lods.get(full);
    if (!lod) return;
    const want = far ? lod : full;
    if (o.geometry !== want) o.geometry = want;
  });
}
