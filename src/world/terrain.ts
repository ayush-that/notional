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
  const slopes = texture(textures.normal);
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

  const albedo = Fn(() => {
    const grass = baked.a;
    const c = mix(farFields, baked.rgb, inside).toVar();
    const n2 = noise.sample(xz.div(2));
    const n8 = noise.sample(xz.div(8));
    const n32 = noise.sample(xz.div(32));
    const n256 = noise.sample(xz.div(256));
    const turnedA = noise.sample(vec2(xz.x.add(xz.y.mul(2)), xz.x.mul(2).sub(xz.y)).div(512));
    const turnedB = noise.sample(vec2(xz.x.mul(3).sub(xz.y), xz.x.add(xz.y.mul(3))).div(256));

    // Broad drifts of tone so no field reads as one flat colour.
    c.mulAssign(n256.r.sub(0.5).mul(0.4).add(1));
    c.mulAssign(n32.g.sub(0.5).mul(0.2).add(1));
    c.mulAssign(turnedB.g.sub(0.5).mul(0.28).add(1));

    // Grass: tufts and shadowed gaps, straw showing through in irregular patches, green in damp hollows.
    const tuft = n8.g.sub(0.5).mul(0.75).add(n2.b.sub(0.5).mul(0.8));
    c.mulAssign(float(1).add(tuft.mul(grass)));
    const strawed = turnedB.r.mul(0.62).add(turnedA.g.mul(0.38));
    c.assign(mix(c, c.mul(vec3(1.34, 1.16, 0.68)), smoothstep(0.5, 0.72, strawed).mul(grass).mul(0.6)));
    const green = smoothstep(0.53, 0.72, turnedA.r).mul(grass).mul(0.5);
    c.assign(mix(c, c.mul(vec3(0.74, 0.9, 0.62)), green));

    // Tussocks and thin places a few metres across, which still read at half a kilometre.
    const tussock = noise.sample(vec2(xz.x.add(xz.y), xz.y.sub(xz.x)).div(64)).b;
    const thin = noise.sample(vec2(xz.x.mul(2).add(xz.y), xz.y.mul(2).sub(xz.x)).div(128)).g;
    c.mulAssign(float(1).add(tussock.sub(0.5).mul(grass).mul(0.55)));
    c.assign(mix(c, c.mul(vec3(0.68, 0.66, 0.55)), smoothstep(0.58, 0.74, thin).mul(grass).mul(0.6)));

    // Hedge banks: bare earth and roots between the shrubs.
    const bankSoil = smoothstep(0.35, 0.75, n8.g.mul(0.6).add(bank.mul(0.6)));
    c.assign(mix(c, vec3(...GROUND.bank).mul(n2.b.add(0.6)), bankSoil.mul(bank).mul(0.75)));

    // Roads: clods and pebbles, wheel ruts darker than the crown.
    const soil = max(road, bank.mul(0.5));
    const pebble = noise.sample(xz.div(4)).a;
    c.mulAssign(mix(float(1), pebble.mul(0.3).add(0.86), soil));
    c.mulAssign(float(1).add(n2.a.sub(0.5).mul(soil).mul(0.4)));

    // Hard standing: cobbles and gravel.
    // Cell borders are the joints (dark), the cell middles are the stones (light).
    const cobble = noise.sample(xz.div(6)).a;
    const stones = smoothstep(0.5, 0.22, cobble);
    c.mulAssign(mix(float(1), stones.mul(0.26).add(0.82), hard));
    c.mulAssign(float(1).add(n8.b.sub(0.5).mul(hard).mul(0.35)));

    // Seen close, the soil between the blades lies in their shade.
    const under = grass.mul(smoothstep(75, 24, positionView.z.negate()));
    c.mulAssign(mix(vec3(1), vec3(0.6, 0.62, 0.5), under));

    c.mulAssign(float(1).sub(wet.mul(0.45)));
    return c;
  })();
  material.colorNode = albedo;
  material.roughnessNode = float(1).sub(wet.mul(0.5));

  material.normalNode = Fn(() => {
    const near = smoothstep(320, 30, positionView.z.negate());
    const a = slopes.sample(xz.div(8)).xy.sub(0.5);
    const b = slopes.sample(xz.div(64)).xy.sub(0.5);
    const rough = float(0.55).add(hard.mul(0.9));
    const n = normalGeometry.toVar();
    n.addAssign(vec3(a.x, 0, a.y).mul(near).mul(rough).add(vec3(b.x, 0, b.y).mul(rough).mul(0.55)));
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
