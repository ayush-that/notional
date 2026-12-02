// Real surfaces: CC0 photo-scanned PBR sets and sky HDRIs listed in assets/manifest.json (credits in ASSETS.md).
// Every texture is handed out at once and fills in when its file arrives; if a file is missing the texture
// becomes a neutral 1x1 stand-in, so the procedural shading underneath still reads and nothing turns black.
import * as THREE from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { g } from '../lib/globals.js';
import manifest from '../../assets/manifest.json';

export type SurfaceName = keyof typeof manifest.textures;
export interface Surface {
  diff: THREE.Texture;
  nor: THREE.Texture;
  /** AO, roughness, metalness packed in r, g, b. */
  arm: THREE.Texture;
  /** Metres covered by one repeat of the texture. */
  tile: number;
  /** Average linear colour of the albedo, so shaders can keep the texture's detail but not its tint. */
  mean: any;
  loaded: boolean;
}

function averageColour(img: CanvasImageSource, out: THREE.Color) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data;
  let r = 0, g = 0, b = 0;
  const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  for (let i = 0; i < d.length; i += 4) { r += lin(d[i]); g += lin(d[i + 1]); b += lin(d[i + 2]); }
  const n = d.length / 4;
  out.setRGB(Math.max(0.02, r / n), Math.max(0.02, g / n), Math.max(0.02, b / n), THREE.LinearSRGBColorSpace);
}

const base = (import.meta as any).env?.BASE_URL ?? './';
const loader = new THREE.TextureLoader();
const cache = new Map<string, Surface>();

function standIn(tex: THREE.Texture, rgb: [number, number, number]) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const x = c.getContext('2d')!;
  x.fillStyle = `rgb(${rgb.join(',')})`;
  x.fillRect(0, 0, 1, 1);
  tex.image = c;
  tex.needsUpdate = true;
}

function load(url: string, color: boolean, fallback: [number, number, number], onLoad: () => void) {
  const tex = loader.load(base + url, onLoad, undefined, () => {
    console.warn(`[assets] missing ${url}, using the procedural fallback`);
    standIn(tex, fallback);
  });
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

/** One PBR surface by name, shared by everything that uses it. */
export function surface(name: SurfaceName): Surface {
  let s = cache.get(name);
  if (s) return s;
  const e = manifest.textures[name];
  let pending = 3;
  const done = () => { if (--pending === 0) s!.loaded = true; };
  const mean = g(new THREE.Color(0.22, 0.22, 0.22));
  s = {
    diff: load(e.diff, true, [128, 128, 128], () => { averageColour(s!.diff.image as CanvasImageSource, mean.value); done(); }),
    nor: load(e.nor, false, [128, 128, 255], done),
    arm: load(e.arm, false, [255, 230, 0], done),
    tile: e.tile,
    mean,
    loaded: false,
  };
  cache.set(name, s);
  return s;
}

/** A sky HDRI as an equirectangular texture, or null if the file cannot be had. */
export function loadHDRI(name: keyof typeof manifest.hdri): Promise<THREE.DataTexture | null> {
  return new Promise((resolve) => {
    new HDRLoader().setDataType(THREE.HalfFloatType).load(base + manifest.hdri[name].file, (t: any) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.wrapS = THREE.RepeatWrapping;
      t.colorSpace = THREE.LinearSRGBColorSpace;
      resolve(t);
    }, undefined, () => {
      console.warn(`[assets] missing HDRI ${name}, keeping the procedural sky light`);
      resolve(null);
    });
  });
}
