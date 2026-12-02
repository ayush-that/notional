// The key light (sun by day, moon by night) and the sky fill. One light direction feeds the sky dome, the
// fog tint, the shadows and every highlight, because they all read the same vector.
//
// Two shadow setups share that direction:
//   near  four cascaded shadow maps around the first-person camera (the kit's CSMShadowNode)
//   wide  one large map over a square of ground, for the top-down planning view and the recon photograph,
//         where the camera is hundreds of metres up and a cascade would be wasted on thin air
// Adapted from the world-taste kit's lighting (MIT).
import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { LAYER } from '../lib/globals.js';

export type ShadowMode = 'near' | 'wide';

export function createLighting({ scene, camera, renderer, atmosphere, splits = [14, 48, 150, 480], mapSize = 2048, margin = 750 }: any) {
  const SPLITS = splits;
  const MAX_FAR = splits[splits.length - 1];

  const near = new THREE.DirectionalLight(0xffffff, 5);
  near.castShadow = true;
  near.shadow.mapSize.set(mapSize, mapSize);
  near.shadow.camera.near = 1;
  near.shadow.camera.far = 3200;
  near.shadow.bias = -0.000018;
  near.shadow.normalBias = 0;
  near.shadow.radius = 1.6;
  near.shadow.camera.layers.enable(LAYER.NO_REFLECT);
  scene.add(near, near.target);

  const csm = new CSMShadowNode(near, {
    cascades: SPLITS.length,
    maxFar: MAX_FAR,
    mode: 'custom',
    lightMargin: margin,
    customSplitsCallback: (count: number, nearP: number, far: number, target: number[]) => {
      for (const split of SPLITS) target.push(Math.min(1, split / far));
    },
  });
  csm.fade = true;
  (csm as any)._init({ camera, renderer });
  near.shadow.shadowNode = csm;
  for (const light of csm.lights) light.shadow.autoUpdate = false;
  // Long low-sun shadows are cast from far off, so the cascades that carry them get a softer edge.
  csm.lights.forEach((light: any, i: number) => { light.shadow.radius = [1.6, 2.6, 2.4, 2.5][i] ?? 2.5; });

  const wide = new THREE.DirectionalLight(0xffffff, 5);
  wide.castShadow = true;
  wide.shadow.mapSize.set(4096, 4096);
  wide.shadow.camera.near = 1;
  wide.shadow.camera.far = 1800;
  wide.shadow.bias = -0.0002;
  wide.shadow.normalBias = 0.02;
  wide.shadow.radius = 1.4;
  wide.visible = false;
  scene.add(wide, wide.target);

  const hemi = new THREE.HemisphereLight(0x9db8de, 0x8c6e48, 0.9);
  scene.add(hemi);

  let mode: ShadowMode = 'near';
  const offset = new THREE.Vector3();
  const lightDir = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const lightQuat = new THREE.Quaternion();
  const lightMat = new THREE.Matrix4();
  const lightUp = new THREE.Vector3(0, 1, 0);
  let focus = { x: 0, z: 0, size: 400, minY: -5, maxY: 25 };

  return {
    near,
    wide,
    csm,
    hemi,
    get mode() { return mode; },
    apply(p: any) {
      lightDir.copy(atmosphere.uniforms.lightDir.value);
      offset.copy(lightDir).multiplyScalar(600);
      for (const light of [near, wide]) {
        light.position.copy(offset);
        light.target.position.set(0, 0, 0);
        light.color.copy(p.keyColor);
        light.intensity = p.keyIntensity;
      }
      hemi.color.copy(p.hemiSky);
      hemi.groundColor.copy(p.hemiGround);
      hemi.intensity = p.hemiIntensity;
      scene.environmentIntensity = p.envIntensity ?? 0.55;
      if (mode === 'wide') this.placeWide();
    },
    /** Which shadow setup is live. Switching recompiles lit materials, so warm both during loading. */
    setMode(next: ShadowMode) {
      if (next === mode) return;
      mode = next;
      near.visible = next === 'near';
      wide.visible = next === 'wide';
      if (next === 'wide') this.placeWide();
      for (const light of csm.lights) light.shadow.needsUpdate = true;
    },
    /** The square of ground the wide map covers: centre, edge length, and the height range of its contents. */
    setWideFocus(x: number, z: number, size: number, minY: number, maxY: number) {
      focus = { x, z, size, minY, maxY };
      if (mode === 'wide') this.placeWide();
    },
    placeWide() {
      // Fit the shadow camera to the light's view of the ground box, so no texels are spent on empty air.
      const c = wide.shadow.camera;
      const h = focus.size / 2;
      lightMat.lookAt(lightDir, new THREE.Vector3(0, 0, 0), lightUp);
      lightQuat.setFromRotationMatrix(lightMat);
      const inv = lightQuat.clone().invert();
      let minX = Infinity, maxX = -Infinity, minYl = Infinity, maxYl = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [focus.minY - 1, focus.maxY + 1]) {
        corner.set(focus.x + sx * h, y, focus.z + sz * h).sub(wide.target.position).applyQuaternion(inv);
        minX = Math.min(minX, corner.x); maxX = Math.max(maxX, corner.x);
        minYl = Math.min(minYl, corner.y); maxYl = Math.max(maxYl, corner.y);
        minZ = Math.min(minZ, corner.z); maxZ = Math.max(maxZ, corner.z);
      }
      c.left = minX; c.right = maxX; c.bottom = minYl; c.top = maxYl;
      c.updateProjectionMatrix();
      wide.position.copy(lightDir).multiplyScalar(900);
      wide.target.position.set(0, 0, 0);
      wide.target.updateMatrixWorld();
      wide.shadow.needsUpdate = true;
    },
    /** Once per frame, before rendering, so the cascades follow the camera. */
    beforeRender() {
      for (const light of csm.lights) light.shadow.needsUpdate = true;
    },
    /** Call after the camera's fov, aspect or near/far change (a cut, a resize). */
    cameraChanged() {
      csm.updateFrustums();
    },
  };
}
