// Terrain: one heightfield mesh, dense in the play area and coarse toward the horizon, on the mission's baked
// height grid. The ground never reads as one flat colour: the layout bakes a colour map and a weight map
// (road, hard standing, hedge bank, wet) at half-metre resolution, and the material breaks those up with
// tiling noise at several scales. Beyond the baked area a procedural patchwork of fields and hedgerows
// carries the look to the horizon.
//
// Adapted from the world-taste kit's terrain (MIT): same warped grid and sunlit-ground shading, with the
// baked surface maps in place of the kit's per-vertex weights.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, positionWorld, positionView, cameraPosition, normalGeometry, texture, uv,
  mix, smoothstep, max, min, dot, pow, normalize, transformNormalToView, diffuseColor, step, abs, fract, floor, hash, clamp,
} from 'three/tsl';
import { SunlitGroundMaterial } from '../lib/groundlight.js';
import { lin, smoothstep as ss } from '../lib/core.js';
import { Layout, HALF, GRID, CELL } from './layout';
import { surface, type Surface } from '../render/assets';

const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(srgb(Math.max(0, Math.min(1, v))) * 255)));

export const GROUND = {
  pasture: lin(0x5c7a36),
  meadow: lin(0x6a8a3c),
  stubble: lin(0x9c8850),
  mown: lin(0x8a9652),
  forest: lin(0x2c3820),
  lane: lin(0x9c8664),
  road: lin(0x94897a),
  street: lin(0x7f7c76),
  yard: lin(0x8c8474),
  ballast: lin(0x77736c),
  bank: lin(0x4a442f),
  wet: lin(0x3f3b2c),
};

export interface TerrainMaps {
  color: THREE.DataTexture;
  weights: THREE.DataTexture;
}

export function bakeTerrainMaps(layout: Layout): TerrainMaps {
  const N = GRID;
  const color = new Uint8Array(N * N * 4);
  const weights = new Uint8Array(N * N * 4);
  const noise = layout.noise;
  const fieldColors = [GROUND.pasture, GROUND.meadow, GROUND.stubble, GROUND.mown, GROUND.forest];
  const grassFactor = [1, 1, 0.4, 0.85, 0.12];
  const tmp = [0, 0, 0];
  for (let j = 0; j < N; j++) {
    const z = -HALF + (j + 0.5) * CELL;
    for (let i = 0; i < N; i++) {
      const x = -HALF + (i + 0.5) * CELL;
      const idx = j * N + i;
      const road = layout.wRoad[idx] / 255, hard = layout.wHard[idx] / 255, bank = layout.wBank[idx] / 255, wet = layout.wWet[idx] / 255;
      let kind = layout.field[idx];
      if (kind !== 3 && layout.forestAt(x, z) > 0.5) kind = 4;
      // Field colours meet in a soft two-metre band, so a boundary without a hedge is a blend and not a step.
      const fc = [0, 0, 0];
      let wsum = 0;
      for (let dj = -3; dj <= 3; dj += 3) for (let di = -3; di <= 3; di += 3) {
        const ii = Math.max(0, Math.min(N - 1, i + di)), jj = Math.max(0, Math.min(N - 1, j + dj));
        let k = layout.field[jj * N + ii];
        if (k !== 3 && layout.forestAt(-HALF + (ii + 0.5) * CELL, -HALF + (jj + 0.5) * CELL) > 0.5) k = 4;
        const w = 1 / (1 + Math.abs(di) + Math.abs(dj));
        for (let c = 0; c < 3; c++) fc[c] += fieldColors[k][c] * w;
        wsum += w;
      }
      for (let c = 0; c < 3; c++) fc[c] /= wsum;
      const broad = 1 + noise.fbm(x / 90, z / 90, 2) * 0.22;
      const fine = 1 + noise.noise2(x / 9, z / 9) * 0.1;
      for (let c = 0; c < 3; c++) {
        let v = fc[c] * broad * fine;
        // Lanes are pale earth, the made-up road greyer; the hard channel covers streets, yards and ballast.
        const isStreet = layout.distanceToRoad(x, z).road?.kind === 'street' && road > 0.3;
        const rc = isStreet ? GROUND.street[c] : GROUND.lane[c];
        v += (rc * (1 + noise.noise2(x / 3, z / 3) * 0.12) - v) * road;
        v += (GROUND.yard[c] * (1 + noise.noise2(x / 2.3 + 7, z / 2.3) * 0.14) - v) * hard;
        v += (GROUND.bank[c] - v) * bank * 0.7;
        v += (GROUND.wet[c] - v) * wet;
        tmp[c] = v;
      }
      const grass = (1 - road) * (1 - hard) * (1 - bank * 0.85) * (1 - wet) * grassFactor[kind];
      color[idx * 4] = toByte(tmp[0]);
      color[idx * 4 + 1] = toByte(tmp[1]);
      color[idx * 4 + 2] = toByte(tmp[2]);
      color[idx * 4 + 3] = Math.round(grass * 255);
      weights[idx * 4] = layout.wRoad[idx];
      weights[idx * 4 + 1] = layout.wHard[idx];
      weights[idx * 4 + 2] = layout.wBank[idx];
      weights[idx * 4 + 3] = layout.wWet[idx];
    }
  }
  const colorTex = new THREE.DataTexture(color, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  const weightsTex = new THREE.DataTexture(weights, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  for (const t of [colorTex, weightsTex]) {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
  }
  return { color: colorTex, weights: weightsTex };
}

export function createTerrain({ layout, textures, atmosphere, size = 2600, segments = 560, detail = 0.12 }: any) {
  const n = segments + 1;
  const half = size / 2;
  const warp = (u: number) => half * (detail * u + (1 - detail) * u * u * u);
  const pos = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    const z = warp((j / segments) * 2 - 1);
    for (let i = 0; i < n; i++) {
      const x = warp((i / segments) * 2 - 1);
      const o = (j * n + i) * 3;
      pos[o] = x; pos[o + 1] = layout.heightAt(x, z); pos[o + 2] = z;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const index = new Uint32Array(segments * segments * 6);
  let k = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      index[k++] = a; index[k++] = c; index[k++] = b;
      index[k++] = b; index[k++] = c; index[k++] = d;
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const maps = bakeTerrainMaps(layout);
  const material = createGroundMaterial({ textures, atmosphere, maps });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return { mesh, material, maps };
}

/** The ground material on its own. */
export function createGroundMaterial({ textures, atmosphere, maps }: any) {
  const u = atmosphere.uniforms;
  const material = new SunlitGroundMaterial({ roughness: 1, metalness: 0 });
  const noise = texture(textures.noise);
  const xz = positionWorld.xz;
  const mapUv = xz.add(HALF).div(HALF * 2);
  const baked = texture(maps.color, mapUv);
  const w = texture(maps.weights, mapUv);
  const road = w.r, hard = w.g, bank = w.b, wet = w.a;
  // 1 inside the baked square, easing to 0 over its last 30 metres.
  const edge = min(min(mapUv.x, float(1).sub(mapUv.x)), min(mapUv.y, float(1).sub(mapUv.y)));
  const inside = smoothstep(0.0, 0.07, edge);
  const sunFlat = u.keyFlat;

  // Beyond the baked square: a patchwork of fields whose boundaries are iso-lines of a broad noise.
  const farFields = Fn(() => {
    const n1 = noise.sample(xz.div(640)).r;
    const id = floor(n1.mul(6));
    const tone = hash(id.mul(17.13).add(3.7));
    const c = mix(vec3(...GROUND.pasture), vec3(...GROUND.meadow), tone).toVar();
    c.assign(mix(c, vec3(...GROUND.stubble), smoothstep(0.72, 0.9, hash(id.mul(5.3).add(9.1)))));
    // Hedgerow lines where the noise crosses a band edge.
    const f = fract(n1.mul(6));
    const gap = smoothstep(0.3, 0.55, noise.sample(xz.div(70)).g);
    const line = smoothstep(0.0, 0.07, abs(f.sub(0.5)).sub(0.41)).mul(gap);
    c.assign(mix(c, vec3(...GROUND.forest).mul(0.8), line.mul(0.85)));
    // Woods on the hills.
    const wood = smoothstep(0.6, 0.68, noise.sample(xz.div(1500).add(vec2(0.31, 0.77))).g);
    return mix(c, vec3(...GROUND.forest), wood);
  })();

  // Photo-scanned ground (assets/manifest.json). Each layer is sampled twice, the second time rotated and
  // shifted, and the two are blended by a broad noise, so no repeat can be seen. Grass and bare field soil
  // are divided by their own average colour and multiplied by the baked field colour: the fields keep their
  // palette (the planning map depends on it) and gain real texture; far off the mips fall back to the palette.
  const layers = {
    grass: surface('grass'), lane: surface('lane'), street: surface('street'), bank: surface('bank'),
  };
  const mask = smoothstep(0.32, 0.68, noise.sample(xz.div(19)).r);
  const rot = (v: any) => vec2(v.x.mul(0.8).sub(v.y.mul(0.6)), v.x.mul(0.6).add(v.y.mul(0.8)));
  const unrot = (v: any) => vec2(v.x.mul(0.8).add(v.y.mul(0.6)), v.y.mul(0.8).sub(v.x.mul(0.6)));
  const uvA = (s: Surface) => xz.div(s.tile);
  const uvB = (s: Surface) => rot(xz.div(s.tile * 1.21)).add(vec2(0.37, 0.71));
  const memo = new Map<any, any>();
  const once = (key: any, make: () => any) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };
  // One texture node per map, sampled through .sample() so both lookups share one binding and one sampler.
  const node = (t: THREE.Texture) => once(t.uuid, () => texture(t));
  const pick = (s: Surface, map: 'diff') => once(s[map], () => mix(node(s[map]).sample(uvA(s)), node(s[map]).sample(uvB(s)), mask));
  const pickNormal = (s: Surface) => once(s.nor, () => {
    const a = node(s.nor).sample(uvA(s)).xy.mul(2).sub(1);
    const b = unrot(node(s.nor).sample(uvB(s)).xy.mul(2).sub(1));
    return mix(a, b, mask);
  });
  const mean = (s: Surface) => s.mean;
  const near = smoothstep(380, 40, positionView.z.negate());

  const albedo = Fn(() => {
    const grass = baked.a;
    const field = mix(farFields, baked.rgb, inside).toVar();
    const n32 = noise.sample(xz.div(32));
    const n256 = noise.sample(xz.div(256));
    const turnedA = noise.sample(vec2(xz.x.add(xz.y.mul(2)), xz.x.mul(2).sub(xz.y)).div(512));
    const turnedB = noise.sample(vec2(xz.x.mul(3).sub(xz.y), xz.x.add(xz.y.mul(3))).div(256));
    // Broad drifts of tone so no field reads as one flat colour.
    field.mulAssign(n256.r.sub(0.5).mul(0.4).add(1));
    field.mulAssign(n32.g.sub(0.5).mul(0.2).add(1));
    field.mulAssign(turnedB.g.sub(0.5).mul(0.28).add(1));
    const strawed = turnedB.r.mul(0.62).add(turnedA.g.mul(0.38));
    field.assign(mix(field, field.mul(vec3(1.3, 1.14, 0.7)), smoothstep(0.5, 0.72, strawed).mul(grass).mul(0.5)));
    const tussock = noise.sample(vec2(xz.x.add(xz.y), xz.y.sub(xz.x)).div(64)).b;
    field.mulAssign(float(1).add(tussock.sub(0.5).mul(grass).mul(0.45)));

    const detail = (s: Surface, k = 1) => mix(vec3(1), pick(s, 'diff').rgb.div(max(mean(s), vec3(0.02))), near.mul(k));
    const turf = field.mul(detail(layers.grass));
    const soil = field.mul(detail(layers.bank, 0.9));
    const c = mix(soil, turf, smoothstep(0.15, 0.75, grass)).toVar();
    // Lanes: real ruts and puddled mud, nudged toward the baked lane colour.
    const lane = mix(pick(layers.lane, 'diff').rgb, baked.rgb.mul(detail(layers.lane)), float(0.45).add(near.oneMinus().mul(0.55)));
    c.assign(mix(c, lane, road));
    const street = mix(pick(layers.street, 'diff').rgb, baked.rgb.mul(detail(layers.street)), float(0.35).add(near.oneMinus().mul(0.65)));
    c.assign(mix(c, street, hard));
    const bankSoil = mix(pick(layers.bank, 'diff').rgb, baked.rgb.mul(detail(layers.bank)), 0.4);
    c.assign(mix(c, bankSoil, bank.mul(0.85)));

    // Seen close, the soil between the blades lies in their shade.
    const under = grass.mul(smoothstep(75, 24, positionView.z.negate()));
    c.mulAssign(mix(vec3(1), vec3(0.62, 0.64, 0.52), under));
    c.mulAssign(float(1).sub(wet.mul(0.45)));
    return c;
  })();
  material.colorNode = albedo;

  material.roughnessNode = float(0.95).sub(wet.mul(0.5));

  material.normalNode = Fn(() => {
    // WebGPU allows 16 samplers per shader and the shadow cascades, sky light and mist take seven, so the
    // lanes borrow the bank's mud normals.
    const t = mix(pickNormal(layers.bank), pickNormal(layers.grass), smoothstep(0.15, 0.75, baked.a).mul(float(1).sub(road)).mul(float(1).sub(hard)));
    const n = normalGeometry.toVar();
    n.addAssign(vec3(t.x, 0, t.y.negate()).mul(near).mul(0.9));
    // Standing grass catches a low sun on its sides, so lean the shading toward it.
    n.addAssign(vec3(sunFlat.x, 0, sunFlat.y).mul(baked.a.mul(0.33)));
    return transformNormalToView(normalize(n));
  })();

  // The low sun catches whatever stands up from the ground.
  material.sunlit.lift = mix(float(0.13), float(0.4), baked.a).mul(float(1).sub(wet.mul(0.6)));
  // Only wet ground keeps a real sheen.
  material.sunlit.specular = mix(float(0.07), float(1), wet);
  // Looking into the sun, grass glows along its edges. It is the sun's own light, so shadows take it away.
  const toEye = normalize(cameraPosition.sub(positionWorld));
  const into = pow(max(dot(toEye.negate(), u.sunDir), 0), 5);
  material.sunlit.glow = diffuseColor.rgb.mul(into.mul(baked.a.mul(0.6)).mul(0.11)).mul(u.sunVisible);

  // Warm light thrown back by the sunlit land all round, so ground in shadow keeps its own colour.
  material.emissiveNode = albedo.mul(u.bounce).mul(0.75).mul(atmosphere.sunlineAt);
  material.aoNode = u.groundFill;
  return material;
}
