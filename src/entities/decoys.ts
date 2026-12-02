// The vehicles: rubber decoys (Sherman, half-track, truck, howitzer, Piper Cub) and the two real ones the
// unit owns (the bulldozer and the sound truck). All procedural, built once each and shared by every instance.
//
// Decoys are soft bodies (see soft.ts): rounded, welded panels of rubberised fabric at real dimensions, so
// the silhouette reads as the vehicle from the air while up close the skin is plainly inflated cloth.
//
// A decoy's shape is driven by two numbers kept on the mesh's userData (`uState`): how far it is inflated
// (0 a flat heap of rubber, 1 full size) and how far it has sagged (0 firm, 1 collapsed). The vertex shader
// does the rest, so a hundred tanks cost one material.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, normalGeometry, userData, vec2, vec3, float, mix, smoothstep, sin, select, fract, abs, hash, floor,
  transformNormalToView, normalize, vertexColor, max, dot, length, clamp, sign, mx_noise_float, mx_noise_vec3,
} from 'three/tsl';
import { MeshBuilder, MAT } from '../world/buildings';
import { lin } from '../lib/core.js';
import { SoftShape } from './soft';
import { surface, tri, triNormal, detail } from './textures';
import type { ToolId } from '../sim/missions';
import { withModel, withDefaults, heapMask, type ModelOptions, type ModelId } from './models';

const OD = lin(0x4b5331);
const OD_DARK = lin(0x3a4128);
const TRACK = lin(0x1d1e1b);
const WHEEL = lin(0x242520);
const CANVAS = lin(0x5e6043);
const GLASS = lin(0x0c1118);
const STEEL = lin(0x30312e);
const YELLOW = lin(0x4d5434);

// Rubberised fabric, dyed olive drab: a touch lighter and greener than steel paint, and never quite even.
const R_OD = lin(0x535838);
const R_OD_DARK = lin(0x44482f);
const R_OD_LIGHT = lin(0x5d6240);
const R_GEAR = lin(0x3c3d31);
const R_TYRE = lin(0x2a2b25);
const R_CANVAS = lin(0x6c6a4a);
const R_GLASS = lin(0x1c2226);

// Part tags understood by the decoy shader: 0 body, 1..2.5 a drooping part (the number is how far along it).
const BODY = 0;
const GEAR = 3;
const droop = (t: number) => 1 + t * t * 1.3;

// ---------------------------------------------------------------------------------------------- Sherman
export function buildSherman(): THREE.BufferGeometry {
  const s = new SoftShape();
  const body = { color: R_OD, blend: 0.07 };
  const gear = { color: R_GEAR, blend: 0.04 };
  for (const sx of [-1, 1]) {
    // Track loop: sprocket high at the front, idler at the back, open between the runs so the bogies show.
    s.profile([[-2.82, 0.42], [-2.6, 0.04], [2.3, 0.04], [2.78, 0.52], [2.6, 0.88], [-2.7, 0.8]], sx * 1.08 - 0.22, sx * 1.08 + 0.22, 0.08, gear);
    s.profile([[-2.56, 0.42], [-2.42, 0.17], [2.14, 0.17], [2.5, 0.52], [2.4, 0.7], [-2.5, 0.66]], sx * 1.08 - 0.4, sx * 1.08 + 0.4, 0.06, { color: R_GEAR, sub: true, blend: 0.03 });
    // Three VVSS bogies of two wheels each, a return roller on top of each.
    for (const bz of [-1.62, -0.2, 1.22]) {
      for (const dz of [-0.34, 0.34]) {
        s.wheel([sx * 1.1, 0.3, bz + dz], 0.255, 0.36, 0.07, { color: R_GEAR, blend: 0.02 });
        s.wheel([sx * 1.2, 0.3, bz + dz], 0.12, 0.1, 0.03, { color: R_OD_DARK, blend: 0.02 });
      }
      s.box([sx * 1.04, 0.42, bz], [0.32, 0.34, 0.56], 0.08, { color: R_OD_DARK, blend: 0.05 });
      s.box([sx * 1.04, 0.62, bz + 0.12], [0.16, 0.32, 0.18], 0.06, { color: R_OD_DARK, blend: 0.04 });
      s.wheel([sx * 1.08, 0.6, bz + 0.12], 0.09, 0.26, 0.03, gear);
    }
    s.wheel([sx * 1.08, 0.56, 2.5], 0.3, 0.4, 0.07, gear);
    s.wheel([sx * 1.16, 0.56, 2.5], 0.16, 0.14, 0.04, { color: R_OD_DARK, blend: 0.02 });
    s.wheel([sx * 1.08, 0.42, -2.6], 0.26, 0.38, 0.07, gear);
  }
  // Hull: lower hull between the tracks, upper hull over them with the sloped glacis.
  s.box([0, 0.72, 0], [1.7, 0.6, 5.2], 0.12, body);
  s.profile([[-2.8, 0.9], [-2.82, 1.68], [1.5, 1.72], [2.72, 1.04], [2.72, 0.9]], -1.31, 1.31, 0.08, body);
  // Cast transmission housing (the rounded nose).
  s.wheel([0, 0.92, 2.6], 0.34, 1.9, 0.14, { color: R_OD, blend: 0.1 });
  // Driver's and co-driver's hoods on the glacis.
  for (const sx of [-1, 1]) s.box([sx * 0.45, 1.68, 1.52], [0.56, 0.22, 0.5], 0.09, { color: R_OD, blend: 0.08 }, 0, -0.35);
  // Engine deck: grille and the canvas roll and stowage at the back.
  s.box([0, 1.7, -1.5], [1.7, 0.06, 1.9], 0.03, { color: R_OD, blend: 0.03, decal: { axis: 'y', c: [0, 1.73, -1.55], size: 0.62, ring: true } });
  s.capsule([-0.85, 1.8, -2.55], [0.85, 1.8, -2.55], 0.15, { color: R_CANVAS, blend: 0.05 });
  s.box([0.95, 1.86, -2.1], [0.5, 0.3, 0.7], 0.08, { color: R_CANVAS, blend: 0.05 });
  // Cast turret: low, rounded, a little longer than wide, with the bustle behind.
  const turretDecal = { axis: 'x' as const, c: [0, 2.1, -0.2] as [number, number, number], size: 0.3 };
  s.ellipsoid([0, 1.96, -0.05], [1.0, 0.52, 1.1], { color: R_OD, blend: 0.1, decal: turretDecal });
  s.ellipsoid([0, 1.98, -0.84], [0.76, 0.38, 0.64], { color: R_OD, blend: 0.14 });
  s.box([0, 2.02, -0.35], [1.66, 0.56, 1.64], 0.24, { color: R_OD, blend: 0.18, decal: turretDecal });
  // Mantlet and the cupola, loader's hatch and a periscope guard.
  s.box([0, 2.02, 1.0], [0.8, 0.46, 0.3], 0.1, { color: R_OD, blend: 0.08 });
  s.wheel([0.38, 2.46, -0.4], 0.3, 0.16, 0.05, { color: R_OD, blend: 0.06 }, true);
  s.box([-0.36, 2.45, -0.25], [0.48, 0.08, 0.5], 0.035, { color: R_OD_DARK, blend: 0.04 });
  s.box([-0.3, 2.47, 0.3], [0.14, 0.14, 0.14], 0.04, { color: R_OD_DARK, blend: 0.03 });
  // Gun: a 75 mm barrel that droops more toward the muzzle when the pressure goes.
  const zs = [1.05, 1.6, 2.2, 2.8, 3.4, 3.78, 3.88];
  s.tube(zs.map((z) => [0, 2.02 + (z - 1.05) * 0.012, z] as [number, number, number]), [0.095, 0.08, 0.075, 0.072, 0.07, 0.072, 0.07], 12, R_OD, (t) => droop(t));
  return s.build(0.06);
}

// ---------------------------------------------------------------------------------------------- half-track
export function buildHalftrack(): THREE.BufferGeometry {
  const s = new SoftShape();
  const body = { color: R_OD, blend: 0.06 };
  for (const sx of [-1, 1]) {
    s.wheel([sx * 0.86, 0.46, 1.95], 0.46, 0.3, 0.11, { color: R_TYRE, blend: 0.02 });
    s.wheel([sx * 0.94, 0.46, 1.95], 0.22, 0.18, 0.05, { color: R_OD_DARK, blend: 0.02 });
    s.profile([[-2.95, 0.4], [-2.72, 0.05], [-0.62, 0.05], [-0.32, 0.42], [-0.5, 0.78], [-2.78, 0.76]], sx * 0.93 - 0.17, sx * 0.93 + 0.17, 0.08, { color: R_GEAR, blend: 0.03 });
    for (const z of [-2.35, -1.75, -1.15]) s.wheel([sx * 0.97, 0.3, z], 0.24, 0.28, 0.05, { color: R_GEAR, blend: 0.03 });
    // Front fender, curved over the tyre.
    s.profile([[1.15, 1.0], [1.45, 1.16], [2.35, 1.16], [2.8, 0.98], [2.8, 0.86], [2.35, 1.04], [1.45, 1.04], [1.15, 0.88]], sx * 0.62, sx * 1.1, 0.04, { color: R_OD, blend: 0.04 });
  }
  s.box([0, 0.78, -0.1], [1.0, 0.24, 5.7], 0.08, { color: R_OD_DARK, blend: 0.04 });
  // Unditching roller on the nose.
  s.wheel([0, 0.62, 3.0], 0.18, 1.6, 0.06, { color: R_OD_DARK, blend: 0.03 });
  // Hood, armoured radiator louvres and headlamps.
  s.profile([[1.2, 0.85], [2.82, 0.85], [2.82, 1.32], [1.2, 1.46]], -0.64, 0.64, 0.07, { ...body, decal: { axis: 'y', c: [0, 1.44, 2.0], size: 0.3, ring: true } });
  s.box([0, 1.1, 2.86], [1.22, 0.58, 0.12], 0.04, { color: R_OD_DARK, blend: 0.03 });
  for (const sx of [-1, 1]) s.ellipsoid([sx * 0.76, 1.24, 2.7], [0.1, 0.1, 0.08], { color: R_OD_DARK, blend: 0.03 });
  // Armoured body: open on top, with the windscreen armour folded down at the front.
  const sideDecal = { axis: 'x' as const, c: [0, 1.5, -1.6] as [number, number, number], size: 0.32 };
  s.box([0, 1.45, -0.85], [2.2, 1.1, 4.3], 0.08, { ...body, decal: sideDecal });
  s.box([0, 1.85, -0.95], [1.96, 1.1, 4.0], 0.05, { color: R_OD_DARK, sub: true, blend: 0.03 });
  s.box([0, 2.05, 1.32], [2.16, 0.5, 0.12], 0.04, { color: R_OD, blend: 0.03 }, 0, -0.18);
  s.box([0, 1.82, 1.4], [1.9, 0.12, 0.3], 0.04, { color: R_GLASS, blend: 0.02 });
  // Seats and the crew's kit inside.
  for (const sx of [-1, 1]) {
    s.box([sx * 0.45, 1.25, 0.5], [0.6, 0.35, 0.5], 0.08, { color: R_OD_DARK, blend: 0.03 });
    s.box([sx * 0.78, 1.15, -1.7], [0.36, 0.3, 2.2], 0.06, { color: R_OD_DARK, blend: 0.03 });
  }
  s.capsule([-0.7, 1.32, -2.6], [0.7, 1.32, -2.6], 0.16, { color: R_CANVAS, blend: 0.03 });
  // Ring mount and its .50 calibre.
  const ring: [number, number, number][] = [];
  for (let i = 0; i <= 16; i++) ring.push([Math.cos((i / 16) * Math.PI * 2) * 0.48, 2.28, 0.4 + Math.sin((i / 16) * Math.PI * 2) * 0.48]);
  s.tube(ring, ring.map(() => 0.04), 6, R_OD_DARK);
  for (const sx of [-1, 1]) s.tube([[sx * 0.46, 1.3, 0.75], [sx * 0.46, 2.28, 0.6]], [0.035, 0.035], 6, R_OD_DARK);
  s.tube([[0, 2.32, 0.6], [0, 2.36, 1.1], [0, 2.38, 1.55]], [0.06, 0.04, 0.03], 8, R_GEAR, (t) => droop(t));
  return s.build(0.06);
}

// ---------------------------------------------------------------------------------------------- truck
export function buildTruck(): THREE.BufferGeometry {
  const s = new SoftShape();
  const body = { color: R_OD, blend: 0.06 };
  for (const sx of [-1, 1]) {
    s.wheel([sx * 0.86, 0.48, 1.95], 0.48, 0.28, 0.11, { color: R_TYRE, blend: 0.02 });
    for (const z of [-1.05, -2.25]) s.wheel([sx * 0.82, 0.48, z], 0.48, 0.5, 0.12, { color: R_TYRE, blend: 0.02 });
    for (const z of [1.95, -1.05, -2.25]) s.wheel([sx * (z > 0 ? 0.96 : 1.06), 0.48, z], 0.22, 0.12, 0.04, { color: R_OD_DARK, blend: 0.02 });
    s.profile([[1.0, 1.0], [1.35, 1.2], [2.45, 1.2], [2.95, 0.98], [2.95, 0.86], [2.45, 1.08], [1.35, 1.08], [1.0, 0.88]], sx * 0.56, sx * 1.12, 0.04, { color: R_OD, blend: 0.04 });
  }
  s.box([0, 0.8, -0.2], [1.0, 0.24, 6.1], 0.08, { color: R_OD_DARK, blend: 0.04 });
  // Hood, grille, bumper, headlamps.
  s.profile([[1.12, 0.9], [2.9, 0.9], [2.94, 1.58], [1.12, 1.72]], -0.56, 0.56, 0.07, { ...body, decal: { axis: 'y', c: [0, 1.7, 2.05], size: 0.28, ring: true } });
  s.box([0, 1.25, 2.95], [1.02, 0.66, 0.1], 0.04, { color: R_OD_DARK, blend: 0.02 });
  s.box([0, 0.72, 3.1], [2.2, 0.17, 0.17], 0.06, { color: R_OD_DARK, blend: 0.03 });
  for (const sx of [-1, 1]) s.ellipsoid([sx * 0.66, 1.3, 2.86], [0.11, 0.11, 0.09], { color: R_OD_DARK, blend: 0.03 });
  // Cab with its canvas top, painted-on glass.
  const cabDecal = { axis: 'x' as const, c: [0, 1.45, 0.75] as [number, number, number], size: 0.24 };
  s.box([0, 1.45, 0.78], [2.0, 1.05, 0.95], 0.08, { ...body, decal: cabDecal });
  s.box([0, 2.18, 0.72], [1.98, 0.4, 1.05], 0.14, { color: R_CANVAS, blend: 0.05 });
  s.box([0, 2.0, 1.26], [1.8, 0.5, 0.1], 0.04, { color: R_GLASS, blend: 0.02 }, 0, -0.12);
  for (const sx of [-1, 1]) s.box([sx * 0.99, 1.98, 0.8], [0.06, 0.32, 0.55], 0.02, { color: R_GLASS, blend: 0.01 });
  // Cargo bed and the canvas tilt stretched over its bows.
  s.box([0, 1.36, -1.55], [2.26, 0.75, 3.5], 0.06, body);
  s.box([0, 1.62, -1.55], [2.08, 0.6, 3.34], 0.04, { color: R_OD_DARK, sub: true, blend: 0.02 });
  const arch: [number, number][] = [[-1.14, 1.55], [-1.13, 2.4], [-0.82, 2.76], [0, 2.86], [0.82, 2.76], [1.13, 2.4], [1.14, 1.55]];
  s.profileZ(arch, -3.32, 0.18, 0.1, { color: R_CANVAS, blend: 0.05 });
  for (const z of [-2.75, -1.55, -0.35]) {
    s.tube(arch.map(([x, y]) => [x * 1.03, y + 0.025, z] as [number, number, number]), arch.map(() => 0.05), 6, R_CANVAS);
  }
  return s.build(0.06);
}

// ---------------------------------------------------------------------------------------------- howitzer
export function buildHowitzer(): THREE.BufferGeometry {
  const s = new SoftShape();
  const body = { color: R_OD, blend: 0.05 };
  for (const sx of [-1, 1]) {
    s.wheel([sx * 0.9, 0.5, 0.2], 0.5, 0.26, 0.11, { color: R_TYRE, blend: 0.02 });
    s.wheel([sx * 0.99, 0.5, 0.2], 0.24, 0.12, 0.04, { color: R_OD_DARK, blend: 0.02 });
    // Split trails opened out, each ending in a spade dug in.
    s.capsule([sx * 0.22, 0.58, 0.0], [sx * 1.05, 0.14, -3.05], 0.12, { color: R_OD, blend: 0.05 }, 0.09);
    s.box([sx * 1.04, 0.2, -3.02], [0.42, 0.36, 0.12], 0.04, { color: R_OD_DARK, blend: 0.04 }, -sx * 0.3);
    // Shield panels angled back on each side of the barrel.
    s.box([sx * 0.64, 1.08, 0.62], [0.78, 1.12, 0.12], 0.04, { color: R_OD, blend: 0.03 }, sx * 0.18, -0.08);
  }
  s.box([0, 0.5, 0.2], [1.7, 0.16, 0.18], 0.07, { color: R_OD_DARK, blend: 0.03 });
  s.box([0, 1.58, 0.66], [0.56, 0.22, 0.12], 0.04, { color: R_OD, blend: 0.03 }, 0, -0.08);
  s.box([0, 0.72, 0.66], [0.56, 0.32, 0.12], 0.04, { color: R_OD, blend: 0.03 });
  // Carriage, cradle and the recoil cylinders under the barrel; the breech at the back.
  s.box([0, 0.82, 0.05], [0.5, 0.32, 0.7], 0.08, body);
  s.capsule([0, 1.04, -0.55], [0, 1.08, 1.35], 0.13, { color: R_OD, blend: 0.05 });
  s.box([0, 1.22, -0.78], [0.36, 0.36, 0.44], 0.06, { color: R_OD_DARK, blend: 0.04 });
  s.box([0, 0.94, 0.15], [0.62, 0.22, 0.36], 0.06, { color: R_OD_DARK, blend: 0.04 });
  const zs = [-0.6, 0.2, 1.0, 1.8, 2.45, 2.6];
  s.tube(zs.map((z) => [0, 1.24 + (z + 0.6) * 0.04, z] as [number, number, number]), [0.11, 0.095, 0.088, 0.085, 0.085, 0.09], 12, R_OD, (t) => droop(t));
  return s.build(0.05);
}

// ---------------------------------------------------------------------------------------------- Piper Cub
export function buildCub(): THREE.BufferGeometry {
  const s = new SoftShape();
  const body = { color: R_OD, blend: 0.12 };
  // Fuselage: the boxy cabin tapering to the tail post, the cowling at the nose.
  s.box([0, 1.32, 0.9], [0.74, 1.0, 1.7], 0.26, { ...body, decal: undefined });
  s.capsule([0, 1.3, 0.2], [0, 1.42, -3.55], 0.42, { ...body, decal: { axis: 'x', c: [0, 1.36, -1.7], size: 0.24 } }, 0.07);
  s.box([0, 1.25, 1.95], [0.66, 0.66, 0.6], 0.22, { color: R_OD, blend: 0.1 });
  for (const sx of [-1, 1]) s.box([sx * 0.33, 1.42, 1.85], [0.12, 0.14, 0.3], 0.05, { color: R_OD_DARK, blend: 0.04 });
  // Cabin glazing, painted dark.
  for (const sx of [-1, 1]) s.box([sx * 0.36, 1.58, 0.75], [0.04, 0.42, 1.0], 0.02, { color: R_GLASS, blend: 0.0 });
  s.box([0, 1.68, 1.62], [0.62, 0.36, 0.06], 0.02, { color: R_GLASS, blend: 0.0 }, 0, -0.5);
  // High wing, rounded tips, a star on each.
  const wing: [number, number][] = [[1.3, 1.98], [1.22, 2.08], [0.9, 2.14], [0.3, 2.14], [-0.3, 2.09], [-0.3, 2.0], [0.6, 1.97]];
  for (const sx of [-1, 1]) {
    s.profile(wing, sx > 0 ? 0.02 : -5.37, sx > 0 ? 5.37 : -0.02, 0.05, { color: R_OD_LIGHT, blend: 0.08, decal: { axis: 'y', c: [sx * 3.5, 2.14, 0.5], size: 0.48, ring: true } });
    // Lift struts.
    s.tube([[sx * 0.36, 0.95, 1.1], [sx * 2.5, 2.0, 1.05]], [0.035, 0.035], 6, R_OD_DARK);
    s.tube([[sx * 0.36, 0.95, 1.0], [sx * 2.5, 2.0, 0.05]], [0.035, 0.035], 6, R_OD_DARK);
    // Undercarriage.
    s.wheel([sx * 0.86, 0.26, 1.15], 0.26, 0.14, 0.06, { color: R_TYRE, blend: 0.02 });
    s.tube([[sx * 0.84, 0.26, 1.15], [sx * 0.3, 0.92, 1.35]], [0.04, 0.04], 6, R_OD_DARK);
    s.tube([[sx * 0.84, 0.26, 1.15], [sx * 0.3, 0.92, 0.6]], [0.04, 0.04], 6, R_OD_DARK);
  }
  s.tube([[-0.86, 0.26, 1.15], [0.86, 0.26, 1.15]], [0.03, 0.03], 6, R_OD_DARK);
  // Tail: stabiliser, fin and rudder, tail wheel.
  s.box([0, 1.42, -3.35], [3.0, 0.11, 0.85], 0.05, { color: R_OD_LIGHT, blend: 0.05 });
  s.profile([[-3.88, 1.38], [-3.05, 1.42], [-3.3, 1.95], [-3.62, 2.08], [-3.88, 2.0]], -0.06, 0.06, 0.05, { color: R_OD_LIGHT, blend: 0.05 });
  s.ellipsoid([0, 0.12, -3.6], [0.06, 0.1, 0.1], { color: R_TYRE, blend: 0.02 });
  s.tube([[0, 0.14, -3.6], [0, 1.2, -3.5]], [0.03, 0.03], 6, R_OD_DARK);
  // Propeller, two blades, and the spinner.
  s.tube([[0, 0.42, 2.3], [0, 1.25, 2.33], [0, 2.08, 2.3]], [0.045, 0.06, 0.045], 6, R_OD_DARK);
  s.ellipsoid([0, 1.25, 2.28], [0.12, 0.12, 0.14], { color: R_OD_DARK, blend: 0.03 });
  return s.build(0.065);
}

// ---------------------------------------------------------------------------------------------- real vehicles
function truckChassis(b: MeshBuilder, canvas: boolean) {
  b.partId = GEAR;
  for (const sx of [-1, 1]) {
    b.wheel(sx * 0.95, 0.48, 2.2, 0.48, 0.26, WHEEL, MAT.metal, 10);
    for (const z of [-1.25, -2.35]) b.wheel(sx * 0.92, 0.48, z, 0.48, 0.48, WHEEL, MAT.metal, 10);
  }
  b.partId = BODY;
  b.box(0, 0.82, -0.2, 1.0, 0.24, 6.0, OD_DARK, MAT.wall);
  b.loft([{ z: 1.5, hw: 0.72, y0: 0.95, y1: 1.78 }, { z: 3.0, hw: 0.68, y0: 0.95, y1: 1.6 }], OD, MAT.wall);
  b.box(0, 1.3, 3.02, 1.0, 0.56, 0.04, TRACK, MAT.metal);
  b.box(0, 0.76, 3.16, 2.2, 0.14, 0.1, OD_DARK, MAT.wall);
  for (const sx of [-1, 1]) {
    b.box(sx * 0.98, 1.05, 2.2, 0.4, 0.06, 1.1, OD, MAT.wall);
    b.box(sx * 0.82, 1.28, 2.98, 0.16, 0.16, 0.1, STEEL, MAT.metal);
  }
  // Cab.
  b.box(0, 1.7, 0.85, 2.0, 1.5, 1.35, OD, MAT.wall);
  b.box(0, 2.49, 0.82, 1.92, 0.08, 1.25, OD_DARK, MAT.wall);
  b.box(-0.48, 2.05, 1.535, 0.84, 0.42, 0.03, GLASS, MAT.glass);
  b.box(0.48, 2.05, 1.535, 0.84, 0.42, 0.03, GLASS, MAT.glass);
  b.box(-1.01, 2.0, 0.85, 0.03, 0.4, 0.7, GLASS, MAT.glass);
  b.box(1.01, 2.0, 0.85, 0.03, 0.4, 0.7, GLASS, MAT.glass);
  // Cargo bed.
  b.box(0, 1.25, -1.75, 2.3, 0.5, 3.7, OD, MAT.wall);
  for (const sx of [-1, 1]) b.box(sx * 1.13, 1.72, -1.75, 0.05, 0.5, 3.7, OD_DARK, MAT.wall);
  b.box(0, 1.72, -3.58, 2.3, 0.5, 0.05, OD_DARK, MAT.wall);
  if (canvas) {
    // Canvas tilt: an arch over the bed.
    const arch: [number, number][] = [[-1.16, 1.9], [-1.1, 2.45], [-0.75, 2.8], [0, 2.96], [0.75, 2.8], [1.1, 2.45], [1.16, 1.9]];
    b.extrude(arch, -3.5, 0.0, CANVAS, MAT.wood, 'x');
  }
}

export function buildSoundTruck(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  truckChassis(b, false);
  // Rack and three horns, facing up and back.
  b.box(0, 1.62, -1.75, 2.0, 0.24, 3.2, OD_DARK, MAT.wall);
  for (const x of [-0.65, 0, 0.65]) {
    b.box(x, 2.1, -1.9, 0.06, 0.9, 0.06, STEEL, MAT.metal);
    b.loftRound([{ z: -1.9, rx: 0.1, ry: 0.1, cy: 2.55 }, { z: -1.35, rx: 0.34, ry: 0.34, cy: 2.9 }], 8, STEEL, MAT.metal, false);
    b.box(x, 2.2, -2.1, 0.5, 0.7, 0.5, lin(0x3d4430), MAT.wall);
  }
  b.box(0, 1.9, -3.2, 1.6, 0.5, 0.5, lin(0x3d4430), MAT.wall);
  return b.build();
}

export function buildDozer(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  const track: [number, number][] = [[-1.7, 0.45], [-1.45, 0.05], [1.5, 0.05], [1.75, 0.5], [1.5, 0.85], [-1.5, 0.85]];
  for (const sx of [-1, 1]) {
    b.extrude(track, sx * 0.74 - 0.2, sx * 0.74 + 0.2, TRACK, MAT.metal);
    for (const z of [-0.95, 0, 0.95]) b.wheel(sx * 0.96, 0.3, z, 0.25, 0.06, WHEEL, MAT.metal, 8);
    b.box(sx * 0.74, 0.92, -0.6, 0.46, 0.05, 1.7, YELLOW, MAT.wall);
    // Push arms out to the blade.
    b.beam([sx * 0.98, 0.42, 0.5], [sx * 1.02, 0.42, 2.1], 0.1, 0.14, YELLOW, MAT.wall);
  }
  b.box(0, 0.72, 0, 1.08, 0.42, 3.0, lin(0x434a2e), MAT.wall);
  b.loft([{ z: 0.15, hw: 0.46, y0: 0.92, y1: 1.66 }, { z: 1.55, hw: 0.43, y0: 0.92, y1: 1.56 }], YELLOW, MAT.wall);
  b.box(0, 1.25, 1.57, 0.74, 0.5, 0.04, TRACK, MAT.metal);
  b.cylinder(0.24, 1.62, 0.85, 0.06, 0.75, 6, STEEL, MAT.metal);
  b.cylinder(-0.2, 1.62, 0.5, 0.1, 0.3, 8, STEEL, MAT.metal);
  // The driver's seat and levers, out in the open.
  b.box(0, 1.22, -0.78, 0.52, 0.12, 0.5, lin(0x3a3226), MAT.wood);
  b.box(0, 1.5, -1.02, 0.52, 0.5, 0.1, lin(0x3a3226), MAT.wood);
  b.box(0, 0.98, -0.75, 0.9, 0.1, 1.1, lin(0x434a2e), MAT.wall);
  for (const sx of [-1, 1]) b.box(sx * 0.22, 1.45, -0.4, 0.04, 0.75, 0.04, STEEL, MAT.metal);
  // The blade: a curved plate with wings, and the ram that lifts it.
  b.box(0, 0.5, 2.2, 2.4, 0.85, 0.1, lin(0x515639), MAT.metal);
  b.box(0, 0.98, 2.12, 2.4, 0.14, 0.24, lin(0x515639), MAT.metal);
  b.box(0, 0.1, 2.3, 2.4, 0.1, 0.26, STEEL, MAT.metal);
  for (const sx of [-1, 1]) b.box(sx * 1.2, 0.55, 2.32, 0.06, 0.9, 0.36, lin(0x515639), MAT.metal);
  b.beam([0, 1.5, 1.3], [0, 0.75, 2.05], 0.12, 0.12, STEEL, MAT.metal);
  return b.build();
}

/** A rolled decoy as the squad carries it: a fat roll of rubberised canvas with straps. */
export function buildBundle(length: number): THREE.BufferGeometry {
  const s = new SoftShape();
  const r = 0.3, h = length * 0.36;
  s.capsule([0, 0.32, -h], [0, 0.32, h], r, { color: R_OD_DARK, blend: 0.02 });
  // The rolled edge spiralling along the outside, and the straps.
  s.capsule([0.2, 0.52, -h], [0.2, 0.52, h], 0.09, { color: R_OD, blend: 0.05 });
  for (const z of [-h * 0.6, 0, h * 0.6]) s.wheel([0, 0.32, z], r + 0.025, 0.07, 0.02, { color: TRACK, blend: 0.0 });
  const g = s.build(0.06);
  // Fully inflated as far as the decoy shader is concerned: a bundle never changes shape.
  return g;
}

// ---------------------------------------------------------------------------------------------- materials
// Five-pointed star, signed distance (Inigo Quilez's sdStar5), in decal units.
const star5 = Fn(([pIn, r, rf]: any) => {
  const k1 = vec2(0.809016994375, -0.587785252292);
  const k2 = vec2(-0.809016994375, -0.587785252292);
  const p = vec2(abs(pIn.x), pIn.y).toVar();
  p.subAssign(k1.mul(max(dot(k1, p), 0).mul(2)));
  p.subAssign(k2.mul(max(dot(k2, p), 0).mul(2)));
  p.x.assign(abs(p.x));
  p.y.subAssign(r);
  const ba = vec2(k1.y.negate(), k1.x).mul(rf).sub(vec2(0, 1));
  const h = clamp(dot(p, ba).div(dot(ba, ba)), 0, r);
  return length(p.sub(ba.mul(h))).mul(sign(p.y.mul(ba.x).sub(p.x.mul(ba.y))));
});

/**
 * Rubberised fabric. `uState` on each mesh is (inflated 0..1, sag 0..1). An uninflated decoy is a crumpled
 * heap of rubber spread on the ground; as it fills, the low panels rise first and the turret last, and the
 * wrinkles pull out. As it sags the top slumps and lists, the sides bulge, the gun droops and the skin creases.
 */
export function createDecoyMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
  const state = userData('uState', 'vec2');
  const part = attribute('aPart', 'float');
  const crease = attribute('aCrease', 'float');
  const decal = attribute('aDecal', 'vec3');
  const p = positionGeometry;
  const n = normalGeometry;
  const s = state.x.clamp(0, 1);
  const g = state.y.clamp(0, 1);
  const h = p.y.div(2.4).clamp(0, 1);
  // How far this bit of skin has filled: low panels first.
  const lag = h.mul(0.5);
  const fill = smoothstep(lag, lag.add(0.5), s);
  const droopAmt = select(part.greaterThan(0.5).and(part.lessThan(2.5)), part.sub(1), float(0));
  const heapN = mx_noise_float(vec3(p.x.mul(0.9), p.y.mul(0.7), p.z.mul(0.9)));
  const heapF = mx_noise_vec3(vec3(p.x.mul(0.5), p.y.mul(0.9), p.z.mul(0.5)));
  const shape = Fn(() => {
    // The heap: the skin lies spread out, folded over itself, a hand's depth of rubber.
    const ridge = float(1).sub(abs(heapN)).pow(3);
    const heapY = ridge.mul(0.26).add(0.035).add(h.mul(0.07));
    const heap = vec3(p.x.mul(0.78).add(heapF.x.mul(0.3)), heapY, p.z.mul(mix(float(0.9), float(0.55), droopAmt.min(1))).add(heapF.z.mul(0.3)));
    const f = fill.mul(fill).mul(float(3).sub(fill.mul(2)));
    const q = mix(heap, p, f).toVar();
    // Sagging: the top comes down most and lists to one side, the middle bulges, the barrel hangs.
    const slump = g.mul(float(0.12).add(h.mul(0.42)));
    q.y.mulAssign(float(1).sub(slump));
    q.y.subAssign(g.mul(h).mul(p.x).mul(0.07));
    const bulge = float(1).add(g.mul(h).mul(0.12));
    q.x.mulAssign(bulge);
    q.z.mulAssign(float(1).add(g.mul(h).mul(0.04)));
    q.y.subAssign(droopAmt.mul(g).mul(0.7));
    // Wrinkles: deep while filling, spreading as the pressure goes, always a little in the joins.
    const wr = mx_noise_float(p.mul(vec3(3.1, 4.2, 2.3))).mul(0.06).add(mx_noise_float(p.mul(9.0)).mul(0.018));
    const amp = float(1).sub(f).mul(0.9).add(0.12).add(g.mul(h).mul(0.8)).add(crease.mul(0.15)).add(g.mul(0.15));
    q.addAssign(n.mul(wr.mul(amp)));
    // Each panel pillows out between its seams, pinched in where it is cemented to the next.
    const uz = fract(p.z.div(1.3).add(0.5)), uy = fract(p.y.sub(0.2).div(0.7).add(0.5));
    const pz = mix(float(1), uz.mul(uz.oneMinus()).mul(4), float(1).sub(abs(n.z)));
    const py = mix(float(1), uy.mul(uy.oneMinus()).mul(4), float(1).sub(abs(n.y)));
    q.addAssign(n.mul(pz.mul(py).sqrt().sub(0.75).mul(0.05).mul(f).mul(select(part.greaterThan(0.5), float(0), float(1)))));
    return q;
  })();
  m.positionNode = shape;

  // Panels of fabric cemented together: seams every 85 cm along the length and in bands up the sides.
  const dz = abs(fract(p.z.div(1.3).add(0.5)).sub(0.5)).mul(1.3);
  const dy = abs(fract(p.y.sub(0.2).div(0.7).add(0.5)).sub(0.5)).mul(0.7);
  const wz = float(1).sub(abs(n.z)), wy = float(1).sub(abs(n.y));
  const seam = max(smoothstep(0.012, 0.004, dz).mul(wz), smoothstep(0.012, 0.004, dy).mul(wy));
  const tape = max(smoothstep(0.04, 0.025, dz).mul(wz), smoothstep(0.04, 0.025, dy).mul(wy));
  const panel = hash(floor(p.z.div(1.3).add(0.5)).mul(7.7).add(floor(p.y.sub(0.2).div(0.7).add(0.5)).mul(3.1)).add(floor(p.x.mul(0.6)).mul(1.9)));
  const grime = smoothstep(0.55, 0.0, p.y);
  const mottle = mx_noise_float(p.mul(1.7)).mul(0.07);
  // Painted markings: a dull white star, ringed on the decks the aircraft see.
  const dc = vec2(decal.x, decal.y);
  const starD = star5(dc, float(1), float(0.42));
  const ringD = abs(length(dc).sub(1.28)).sub(0.07);
  const markD = select(decal.z.greaterThan(1.5), starD.min(ringD), starD);
  const mark = smoothstep(0.03, -0.03, markD).mul(smoothstep(0.98, 1.0, select(decal.z.greaterThan(1.5), float(1), decal.z)));
  const markWorn = mark.mul(mx_noise_float(p.mul(14)).mul(0.25).add(0.8)).clamp(0, 1);
  const base = vertexColor().rgb.mul(panel.mul(0.08).add(0.96)).mul(mottle.add(1));
  const skin = base
    .mul(float(1).sub(seam.mul(0.3)))
    .mul(float(1).add(tape.sub(seam).max(0).mul(0.05)))
    .mul(float(1).sub(crease.mul(0.3)))
    .mul(mix(float(1), float(0.72), grime))
    .mul(mix(float(1), float(0.86), g.mul(h)));
  // The photographed coating: fine creases, grain and the odd scuff, scaled so a crease is a few centimetres.
  const rub = surface('rubber');
  const arm = tri(rub.arm, p, n, 0.9);
  const grain = mix(float(1), detail(rub.diff, p, n, 0.9).clamp(0.6, 1.4), rub.ready.mul(0.55));
  const ao = mix(float(1), arm.r, rub.ready.mul(0.7));
  m.colorNode = mix(skin.mul(grain).mul(ao), vec3(0.42, 0.41, 0.34), markWorn.mul(float(1).sub(grime.mul(0.5))));
  // Taut rubber has a soft sheen; slack, wrinkled or muddy skin goes matte.
  m.roughnessNode = mix(float(0.56), arm.g.mul(0.55).add(0.3), rub.ready.mul(0.6)).add(fill.oneMinus().mul(0.2)).add(g.mul(0.12)).add(grime.mul(0.25)).add(seam.mul(0.2)).sub(tape.mul(0.06)).add(markWorn.mul(0.12)).clamp(0.3, 1);
  // Shading: the heap faces the sky; the skin carries fine creases everywhere, deep ones when slack.
  const crumple = mx_noise_vec3(p.mul(vec3(3.1, 4.2, 2.3))).mul(fill.oneMinus().mul(0.9).add(0.1).add(g.mul(0.55)).add(crease.mul(0.35)));
  const weave = mx_noise_vec3(p.mul(38)).mul(0.035);
  const seamBend = vec3(0, 0, 0).add(n.mul(-0.4).mul(seam));
  const nn = normalize(mix(vec3(0, 1, 0), n, fill.mul(0.85).add(0.15)).add(crumple).add(weave).add(seamBend));
  m.normalNode = transformNormalToView(triNormal(rub.nor, p, nn, 0.9, rub.ready.mul(0.9)));
  // Dissolves out where the real model dissolves in (models.ts).
  m.maskNode = heapMask();
  return m;
}

/** Paint and canvas for the unit's real vehicles: worn olive drab over steel, chipped at the edges, mud below. */
export function createVehicleMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
  const mat = attribute('aMat', 'float');
  const p = positionGeometry;
  const n = normalGeometry;
  const paint = surface('paint');
  const steel = mat.greaterThan(4.5);
  const glass = mat.greaterThan(2.5).and(mat.lessThan(3.5));
  const arm = tri(paint.arm, p, n, 0.6);
  const grain = mix(float(1), detail(paint.diff, p, n, 0.6).clamp(0.5, 1.6), paint.ready.mul(0.7));
  const mud = smoothstep(0.9, 0.05, p.y).mul(mx_noise_float(p.mul(2.5)).mul(0.5).add(0.6)).clamp(0, 1);
  const wear = hash(floor(p.x.mul(3.1)).add(floor(p.y.mul(4.3)).mul(17)).add(floor(p.z.mul(2.7)).mul(31))).mul(0.1).add(0.95);
  const base = vertexColor().rgb.mul(wear).mul(select(glass, float(1), grain));
  m.colorNode = mix(base, vec3(0.075, 0.06, 0.042), mud.mul(0.75));
  m.roughnessNode = select(glass, float(0.15), mix(float(0.68), arm.g.mul(0.5).add(0.35), paint.ready)).add(mud.mul(0.25)).clamp(0, 1);
  m.metalnessNode = select(steel, float(0.55), float(0.0)).mul(float(1).sub(mud));
  m.normalNode = transformNormalToView(triNormal(paint.nor, p, n, 0.6, select(glass, float(0), paint.ready.mul(0.8))));
  return m;
}

// ---------------------------------------------------------------------------------------------- prototypes
export type VehicleKind = ToolId | 'dozer';

export interface Prototype {
  geometry: THREE.BufferGeometry;
  /** The material that draws it: decoys deform, real vehicles do not. */
  decoy: boolean;
}

/** The sound truck's loudspeaker rack and horns, to stand in the bed of the real truck. */
function buildHorns(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  b.box(0, 1.42, -1.75, 1.9, 0.2, 2.6, OD_DARK, MAT.wall);
  for (const x of [-0.6, 0, 0.6]) {
    b.box(x, 1.95, -1.9, 0.06, 0.9, 0.06, STEEL, MAT.metal);
    b.loftRound([{ z: -1.9, rx: 0.1, ry: 0.1, cy: 2.45 }, { z: -1.3, rx: 0.36, ry: 0.36, cy: 2.8 }], 10, STEEL, MAT.metal, false);
    b.box(x, 1.85, -2.15, 0.5, 0.65, 0.5, lin(0x3d4430), MAT.wall);
  }
  b.box(0, 1.8, -3.0, 1.6, 0.5, 0.5, lin(0x3d4430), MAT.wall);
  return b.build();
}

const BUILDERS: [VehicleKind, () => THREE.BufferGeometry, boolean, ModelId | null, ModelOptions?][] = [
  ['sherman', buildSherman, true, 'sherman', { decoy: true }],
  ['halftrack', buildHalftrack, true, 'halftrack', { decoy: true }],
  ['truck', buildTruck, true, 'truck', { decoy: true }],
  ['howitzer', buildHowitzer, true, null],
  ['cub', buildCub, true, 'cub', { decoy: true }],
  ['soundtruck', buildSoundTruck, false, 'truck', { decoy: false, extra: buildHorns }],
  ['dozer', buildDozer, false, 'dozer', { decoy: false }],
];

let cache: Map<VehicleKind, Prototype> | null = null;

/** Every vehicle's geometry, each meshed the first time it is asked for, showing its real model once loaded. */
export function prototypes(): Map<VehicleKind, Prototype> {
  if (!cache) {
    cache = new Map();
    for (const [kind, build, decoy, model, opts] of BUILDERS) {
      let geometry: THREE.BufferGeometry | null = null;
      const make = () => (model && opts ? withModel(build(), model, opts) : withDefaults(build()));
      cache.set(kind, { decoy, get geometry() { return (geometry ??= make()); } });
    }
  }
  return cache;
}
