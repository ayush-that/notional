// Optional real assets.
//
// The game builds everything procedurally and runs with an empty manifest. public/assets/manifest.json lists
// the files that actually exist; anything listed there is fetched at start-up and handed to the systems
// that ask for it by id, and anything not listed keeps its procedural version. Nothing is ever requested
// for an asset that is not in the manifest, so a missing file can never show up as a failed request.
//
// See ASSETS.md for the ids, the formats and the prompts used to generate the files.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface AssetEntry {
  /** The id the game asks for, e.g. `sherman_decoy`. */
  id: string;
  type: 'gltf' | 'texture';
  /** Path relative to public/assets/. */
  url: string;
  /** Uniform scale applied after loading (metres per model unit). */
  scale?: number;
  credit?: string;
  license?: string;
}

export interface AssetManifest {
  version: number;
  assets: AssetEntry[];
}

export class Assets {
  manifest: AssetManifest = { version: 1, assets: [] };
  private models = new Map<string, THREE.Object3D>();
  private textures = new Map<string, THREE.Texture>();
  private clips = new Map<string, THREE.AnimationClip[]>();
  /** Ids that were listed but could not be loaded; the game carries on with the procedural version. */
  failed: string[] = [];

  /** Reads the manifest and loads what it lists. Never throws: a bad entry is reported and skipped. */
  async load(): Promise<this> {
    try {
      const res = await fetch(new URL('assets/manifest.json', document.baseURI).href, { cache: 'no-cache' });
      if (!res.ok) return this;
      const data = await res.json();
      if (data && Array.isArray(data.assets)) this.manifest = { version: Number(data.version) || 1, assets: data.assets };
    } catch {
      return this;
    }
    const base = new URL('assets/', document.baseURI).href;
    const loader = new GLTFLoader();
    // Models may be meshopt-compressed (the extension's own decoder, no wasm file to fetch).
    loader.setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(this.manifest.assets.map(async (entry) => {
      try {
        if (entry.type === 'gltf') {
          const gltf = await loader.loadAsync(base + entry.url);
          const root = gltf.scene;
          if (entry.scale) root.scale.setScalar(entry.scale);
          root.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          this.models.set(entry.id, root);
          this.clips.set(entry.id, gltf.animations);
        } else if (entry.type === 'texture') {
          const tex = await new THREE.TextureLoader().loadAsync(base + entry.url);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = 8;
          this.textures.set(entry.id, tex);
        }
      } catch (error) {
        this.failed.push(entry.id);
        console.warn(`[assets] "${entry.id}" could not be loaded; the procedural version is used instead.`, error);
      }
    }));
    return this;
  }

  has(id: string): boolean {
    return this.models.has(id) || this.textures.has(id);
  }

  /** A fresh copy of a loaded model, or null when the game should build its own. */
  model(id: string): THREE.Object3D | null {
    const found = this.models.get(id);
    return found ? found.clone(true) : null;
  }

  texture(id: string): THREE.Texture | null {
    return this.textures.get(id) ?? null;
  }

  /** Animation clips of a rigged model (the names the game plays, e.g. `walk`), or none. */
  animations(id: string): THREE.AnimationClip[] {
    return this.clips.get(id) ?? [];
  }
}
