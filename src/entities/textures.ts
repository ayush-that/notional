// Photographed surface detail (CC0 PBR sets, see ASSETS.md and assets/manifest.json) for the things in this
// folder, sampled in object space so the procedural meshes need no UVs. Until (unless) the files arrive the
// shaders leave the photographed detail out, so the procedural look is the fallback.
import * as THREE from 'three/webgpu';
import { texture, vec2, vec3, abs, pow, normalize, float, uniform } from 'three/tsl';
import manifest from '../../assets/manifest.json';

export type SurfaceId = keyof typeof manifest.entities;

export interface Surface {
  diff: THREE.Texture; nor: THREE.Texture; arm: THREE.Texture;
  /** 0 until all three maps have arrived; shaders scale the photographed detail by it. */
  ready: any;
}

const cache = new Map<SurfaceId, Surface>();
const loader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' });

function load(url: string, srgb: boolean, done: () => void) {
  // No image until it loads: the renderer draws a default texture meanwhile, and `ready` keeps it unused.
  const t = new THREE.Texture();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  loader.load(`${import.meta.env.BASE_URL}${url}`, (bitmap) => {
    t.image = bitmap;
    t.needsUpdate = true;
    done();
  }, undefined, () => { /* keep the procedural look */ });
  return t;
}

export function surface(id: SurfaceId): Surface {
  let s = cache.get(id);
  if (!s) {
    const f = manifest.entities[id].files;
    const ready = uniform(0);
    let n = 0;
    const done = () => { if (++n === 3) ready.value = 1; };
    s = { diff: load(f.diff, true, done), nor: load(f.nor, false, done), arm: load(f.arm, false, done), ready };
    cache.set(id, s);
  }
  return s;
}

/** Triplanar weights from an object-space normal: sharp, so each face takes one projection. */
function weights(n: any) {
  const w = pow(abs(n), vec3(4));
  return w.div(w.x.add(w.y).add(w.z));
}

/** A map sampled from three sides in object space, `scale` repeats per metre. */
export function tri(tex: THREE.Texture, p: any, n: any, scale: number) {
  const w = weights(n);
  const q = p.mul(scale);
  return texture(tex, vec2(q.z, q.y)).mul(w.x).add(texture(tex, vec2(q.x, q.z)).mul(w.y)).add(texture(tex, vec2(q.x, q.y)).mul(w.z));
}

/**
 * The surface normal bent by a tangent-space normal map projected from three sides: each projection's
 * x and y lean the normal along that face's two axes.
 */
export function triNormal(tex: THREE.Texture, p: any, n: any, scale: number, strength: any) {
  const w = weights(n);
  const q = p.mul(scale);
  const tx = texture(tex, vec2(q.z, q.y)).xy.mul(2).sub(1);
  const ty = texture(tex, vec2(q.x, q.z)).xy.mul(2).sub(1);
  const tz = texture(tex, vec2(q.x, q.y)).xy.mul(2).sub(1);
  const bend = vec3(0, tx.y, tx.x).mul(w.x).add(vec3(ty.x, 0, ty.y).mul(w.y)).add(vec3(tz.x, tz.y, 0).mul(w.z));
  return normalize(n.add(bend.mul(strength)));
}

/**
 * A diffuse map's brightness relative to its own average (read from its smallest mip), around 1: modulates a
 * vertex colour with the photographed variation without changing its hue.
 */
export function detail(tex: THREE.Texture, p: any, n: any, scale: number) {
  const c = tri(tex, p, n, scale);
  const avg = texture(tex, vec2(0.5, 0.5)).level(12);
  const lum = (v: any) => v.r.mul(0.2126).add(v.g.mul(0.7152)).add(v.b.mul(0.0722));
  return lum(c).div(lum(avg).max(0.001));
}
