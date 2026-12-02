// The vehicles: rubber decoys (Sherman, half-track, truck, howitzer, Piper Cub) and the two real ones the
// unit owns (the bulldozer and the sound truck). All procedural, built once each and shared by every instance.
//
// A decoy's shape is driven by two numbers kept on the mesh's userData (`uState`): how far it is inflated
// (0 a rolled bundle, 1 full size) and how far it has sagged (0 firm, 1 collapsed). The vertex shader does
// the rest, so a hundred tanks cost one material.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, normalGeometry, userData, vec3, float, mix, smoothstep, sin, select, fract, abs, hash, floor,
  transformNormalToView, normalize, vertexColor,
} from 'three/tsl';
import { MeshBuilder, MAT } from '../world/buildings';
import { lin } from '../lib/core.js';
import type { ToolId } from '../sim/missions';

const OD = lin(0x4b5331);
const OD_DARK = lin(0x3a4128);
const OD_LIGHT = lin(0x5b6339);
const TRACK = lin(0x1d1e1b);
const WHEEL = lin(0x242520);
const CANVAS = lin(0x5e6043);
const GLASS = lin(0x0c1118);
const STEEL = lin(0x30312e);
const SANDBAG = lin(0x8a7d5a);
const YELLOW = lin(0x8f7a34);

// Part tags understood by the decoy shader: 0 body, 1..2 a drooping part (the number is how far along it),
// 3 running gear (tracks and wheels, which neither inflate nor sag).
const BODY = 0;
const GEAR = 3;

// ---------------------------------------------------------------------------------------------- Sherman
export function buildSherman(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  b.partId = GEAR;
  const track: [number, number][] = [[-2.75, 0.5], [-2.45, 0.06], [2.4, 0.06], [2.8, 0.5], [2.6, 0.98], [-2.6, 0.98]];
  for (const sx of [-1, 1]) {
    b.extrude(track, sx * 1.07 - 0.22, sx * 1.07 + 0.22, TRACK, MAT.metal);
    for (const z of [-1.55, -0.45, 0.65]) b.wheel(sx * 1.31, 0.36, z, 0.3, 0.08, WHEEL, MAT.metal, 8);
    b.wheel(sx * 1.31, 0.56, 2.3, 0.3, 0.08, WHEEL, MAT.metal, 8);
    b.wheel(sx * 1.31, 0.56, -2.3, 0.3, 0.08, WHEEL, MAT.metal, 8);
    // Sandbagged track guards.
    b.box(sx * 1.07, 1.02, -0.2, 0.5, 0.06, 4.6, OD_DARK, MAT.wall);
  }
  b.partId = BODY;
  b.box(0, 0.85, 0, 1.72, 0.8, 5.3, OD_DARK, MAT.wall);
  // Upper hull: sloped glacis at the front, vertical at the back.
  b.extrude([[-2.7, 1.2], [2.45, 1.2], [2.78, 1.42], [1.95, 1.92], [-2.7, 1.92]], -1.25, 1.25, OD, MAT.wall);
  // Cast turret, a little longer than it is wide, with a bustle.
  b.loftRound([
    { z: -1.45, rx: 0.6, ry: 0.24, cy: 2.2 }, { z: -0.8, rx: 0.98, ry: 0.4, cy: 2.28 }, { z: 0.15, rx: 1.04, ry: 0.44, cy: 2.32 },
    { z: 0.9, rx: 0.86, ry: 0.4, cy: 2.3 }, { z: 1.28, rx: 0.5, ry: 0.27, cy: 2.28 },
  ], 10, OD, MAT.wall);
  b.cylinder(0.42, 2.72, -0.2, 0.3, 0.2, 8, OD_DARK, MAT.wall);
  // .50 cal on the roof.
  b.box(0.42, 3.0, 0.05, 0.09, 0.12, 0.5, STEEL, MAT.metal);
  b.box(0.42, 2.98, 0.6, 0.05, 0.05, 0.7, STEEL, MAT.metal);
  // Driver's hatches and the bow gun.
  b.box(-0.5, 1.84, 1.5, 0.5, 0.1, 0.55, OD_DARK, MAT.wall);
  b.box(0.5, 1.84, 1.5, 0.5, 0.1, 0.55, OD_DARK, MAT.wall);
  b.box(0, 1.55, 2.52, 0.2, 0.2, 0.5, STEEL, MAT.metal);
  // Stowage on the back, sandbags on the nose, headlights.
  b.box(-0.7, 2.05, -2.35, 0.8, 0.3, 0.5, OD_DARK, MAT.wall);
  b.box(0.65, 2.05, -2.35, 0.9, 0.3, 0.5, CANVAS, MAT.wood);
  for (const x of [-0.8, 0, 0.8]) b.box(x, 1.72, 2.25, 0.72, 0.2, 0.34, SANDBAG, MAT.wood);
  b.box(-0.95, 1.5, 2.62, 0.16, 0.16, 0.12, STEEL, MAT.metal);
  b.box(0.95, 1.5, 2.62, 0.16, 0.16, 0.12, STEEL, MAT.metal);
  // Gun: mantlet, then a barrel in four lengths, each drooping more than the last.
  b.box(0, 2.28, 1.38, 0.78, 0.5, 0.36, OD_DARK, MAT.wall);
  const zs = [1.5, 2.1, 2.7, 3.3, 3.9];
  for (let i = 0; i < 4; i++) {
    b.partId = 1 + i * 0.33;
    const r0 = 0.085 - i * 0.005, r1 = 0.085 - (i + 1) * 0.005;
    b.loftRound([{ z: zs[i], rx: r0, ry: r0, cy: 2.28 + i * 0.035 }, { z: zs[i + 1], rx: r1, ry: r1, cy: 2.28 + (i + 1) * 0.035 }], 7, OD_DARK, MAT.wall, i === 3);
  }
  return b.build();
}

// ---------------------------------------------------------------------------------------------- half-track
export function buildHalftrack(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  b.partId = GEAR;
  const track: [number, number][] = [[-2.95, 0.45], [-2.7, 0.05], [-0.35, 0.05], [-0.1, 0.4], [-0.3, 0.8], [-2.8, 0.8]];
  for (const sx of [-1, 1]) {
    b.wheel(sx * 0.93, 0.45, 2.25, 0.45, 0.26, WHEEL, MAT.metal, 10);
    b.extrude(track, sx * 0.88 - 0.19, sx * 0.88 + 0.19, TRACK, MAT.metal);
    for (const z of [-2.35, -1.5, -0.65]) b.wheel(sx * 1.09, 0.3, z, 0.24, 0.06, WHEEL, MAT.metal, 8);
  }
  b.partId = BODY;
  b.box(0, 0.78, -0.2, 1.5, 0.3, 5.6, OD_DARK, MAT.wall);
  b.loft([{ z: 1.35, hw: 0.62, y0: 0.92, y1: 1.52 }, { z: 2.86, hw: 0.6, y0: 0.92, y1: 1.38 }], OD, MAT.wall);
  b.box(0, 1.16, 2.88, 0.95, 0.42, 0.04, TRACK, MAT.metal);
  b.box(0, 0.72, 3.02, 2.1, 0.12, 0.1, OD_DARK, MAT.wall);
  for (const sx of [-1, 1]) {
    b.box(sx * 0.95, 0.98, 2.25, 0.38, 0.06, 1.05, OD, MAT.wall);
    b.box(sx * 0.8, 1.2, 2.72, 0.14, 0.14, 0.1, STEEL, MAT.metal);
    // Armour skirts over the tracks.
    b.box(sx * 1.09, 1.12, -1.5, 0.04, 0.55, 2.9, OD, MAT.wall);
  }
  // Cab: open-topped, with a windscreen frame.
  b.box(0, 1.42, 0.75, 2.0, 0.9, 1.2, OD, MAT.wall);
  b.box(0, 2.05, 1.32, 1.95, 0.42, 0.06, OD_DARK, MAT.wall);
  b.box(-0.48, 2.05, 1.36, 0.82, 0.3, 0.03, GLASS, MAT.glass);
  b.box(0.48, 2.05, 1.36, 0.82, 0.3, 0.03, GLASS, MAT.glass);
  // Troop compartment with its benches and the rear door.
  b.box(0, 1.33, -1.5, 2.1, 0.82, 2.9, OD, MAT.wall);
  b.box(0, 1.8, -1.5, 1.9, 0.1, 2.7, OD_DARK, MAT.wall);
  b.box(0, 1.3, -2.96, 0.8, 0.75, 0.04, OD_DARK, MAT.wall);
  // Ring mount and .50 cal.
  b.cylinder(0, 1.9, 0.5, 0.42, 0.14, 10, OD_DARK, MAT.wall);
  b.box(0, 2.12, 0.8, 0.09, 0.12, 0.55, STEEL, MAT.metal);
  b.box(0, 2.1, 1.3, 0.05, 0.05, 0.75, STEEL, MAT.metal);
  return b.build();
}

// ---------------------------------------------------------------------------------------------- truck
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

export function buildTruck(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  truckChassis(b, true);
  return b.build();
}

/** The unit's own truck with a rack of horn loudspeakers on the bed. */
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

// ---------------------------------------------------------------------------------------------- howitzer
export function buildHowitzer(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  b.partId = GEAR;
  for (const sx of [-1, 1]) b.wheel(sx * 1.0, 0.62, 0.3, 0.62, 0.22, WHEEL, MAT.metal, 12);
  b.partId = BODY;
  b.box(0, 0.62, 0.3, 2.0, 0.14, 0.14, OD_DARK, MAT.wall);
  b.box(0, 1.02, 0.15, 0.42, 0.36, 1.4, OD, MAT.wall);
  // Shield with a slot for the barrel.
  for (const sx of [-1, 1]) b.box(sx * 0.68, 1.25, 0.78, 0.78, 1.35, 0.05, OD, MAT.wall);
  b.box(0, 1.76, 0.78, 0.6, 0.34, 0.05, OD, MAT.wall);
  b.box(0, 0.72, 0.78, 0.6, 0.3, 0.05, OD, MAT.wall);
  // Breech and recoil cylinder.
  b.box(0, 1.3, -1.05, 0.34, 0.34, 0.42, STEEL, MAT.metal);
  b.loftRound([{ z: -0.3, rx: 0.07, ry: 0.07, cy: 1.12 }, { z: 1.25, rx: 0.07, ry: 0.07, cy: 1.16 }], 6, OD_DARK, MAT.wall);
  // Split trails with spades.
  for (const sx of [-1, 1]) {
    b.beam([sx * 0.32, 0.62, 0.1], [sx * 0.9, 0.14, -2.65], 0.14, 0.16, OD, MAT.wall);
    b.box(sx * 0.92, 0.16, -2.72, 0.36, 0.3, 0.06, OD_DARK, MAT.wall);
  }
  // Barrel, in drooping lengths.
  const zs = [-0.9, 0.1, 1.0, 1.9, 2.7];
  for (let i = 0; i < 4; i++) {
    b.partId = 1 + i * 0.3;
    b.loftRound([{ z: zs[i], rx: 0.1 - i * 0.004, ry: 0.1 - i * 0.004, cy: 1.3 + i * 0.03 }, { z: zs[i + 1], rx: 0.1 - (i + 1) * 0.004, ry: 0.1 - (i + 1) * 0.004, cy: 1.3 + (i + 1) * 0.03 }], 7, OD_DARK, MAT.wall, i === 3);
  }
  return b.build();
}

// ---------------------------------------------------------------------------------------------- Piper Cub
export function buildCub(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  b.partId = BODY;
  b.loftRound([
    { z: 2.0, rx: 0.42, ry: 0.45, cy: 1.3 }, { z: 1.0, rx: 0.5, ry: 0.56, cy: 1.3 }, { z: 0.2, rx: 0.5, ry: 0.62, cy: 1.3 },
    { z: -0.8, rx: 0.36, ry: 0.45, cy: 1.3 }, { z: -3.6, rx: 0.08, ry: 0.14, cy: 1.36 },
  ], 8, OD, MAT.wall);
  // Cabin glazing.
  for (const sx of [-1, 1]) {
    b.box(sx * 0.49, 1.55, 0.45, 0.03, 0.4, 0.95, GLASS, MAT.glass);
    // Wing halves with dihedral, and their struts.
    b.beam([sx * 0.4, 1.95, 0.45], [sx * 5.35, 2.22, 0.45], 1.5, 0.13, OD_LIGHT, MAT.wall);
    b.beam([sx * 0.5, 0.88, 0.95], [sx * 2.3, 2.0, 0.95], 0.05, 0.05, OD_DARK, MAT.wall);
    b.beam([sx * 0.5, 0.88, 0.0], [sx * 2.3, 2.0, 0.0], 0.05, 0.05, OD_DARK, MAT.wall);
  }
  b.box(0, 1.58, 1.05, 0.8, 0.34, 0.03, GLASS, MAT.glass);
  // Tail.
  b.box(0, 1.42, -3.4, 3.2, 0.07, 0.9, OD_LIGHT, MAT.wall);
  b.extrude([[-3.9, 1.4], [-2.9, 1.4], [-3.2, 2.5], [-3.75, 2.5]], -0.04, 0.04, OD_LIGHT, MAT.wall);
  // Propeller.
  b.box(0, 1.3, 2.07, 0.14, 1.9, 0.04, STEEL, MAT.metal);
  b.box(0, 1.3, 2.07, 1.9, 0.14, 0.04, STEEL, MAT.metal);
  b.loftRound([{ z: 2.0, rx: 0.16, ry: 0.16, cy: 1.3 }, { z: 2.22, rx: 0.03, ry: 0.03, cy: 1.3 }], 6, OD_DARK, MAT.wall);
  // Undercarriage.
  b.partId = GEAR;
  for (const sx of [-1, 1]) {
    b.wheel(sx * 1.05, 0.3, 1.1, 0.3, 0.14, WHEEL, MAT.metal, 10);
    b.beam([sx * 1.05, 0.3, 1.1], [sx * 0.42, 0.95, 1.0], 0.06, 0.06, OD_DARK, MAT.wall);
  }
  b.wheel(0, 0.13, -3.3, 0.12, 0.06, WHEEL, MAT.metal, 8);
  return b.build();
}

// ---------------------------------------------------------------------------------------------- bulldozer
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
  b.box(0, 0.72, 0, 1.08, 0.42, 3.0, lin(0x7a682c), MAT.wall);
  b.loft([{ z: 0.15, hw: 0.46, y0: 0.92, y1: 1.66 }, { z: 1.55, hw: 0.43, y0: 0.92, y1: 1.56 }], YELLOW, MAT.wall);
  b.box(0, 1.25, 1.57, 0.74, 0.5, 0.04, TRACK, MAT.metal);
  b.cylinder(0.24, 1.62, 0.85, 0.06, 0.75, 6, STEEL, MAT.metal);
  b.cylinder(-0.2, 1.62, 0.5, 0.1, 0.3, 8, STEEL, MAT.metal);
  // The driver's seat and levers, out in the open.
  b.box(0, 1.22, -0.78, 0.52, 0.12, 0.5, lin(0x3a3226), MAT.wood);
  b.box(0, 1.5, -1.02, 0.52, 0.5, 0.1, lin(0x3a3226), MAT.wood);
  b.box(0, 0.98, -0.75, 0.9, 0.1, 1.1, lin(0x7a682c), MAT.wall);
  for (const sx of [-1, 1]) b.box(sx * 0.22, 1.45, -0.4, 0.04, 0.75, 0.04, STEEL, MAT.metal);
  // The blade: a curved plate with wings, and the ram that lifts it.
  b.box(0, 0.5, 2.2, 2.4, 0.85, 0.1, lin(0x9a8640), MAT.metal);
  b.box(0, 0.98, 2.12, 2.4, 0.14, 0.24, lin(0x9a8640), MAT.metal);
  b.box(0, 0.1, 2.3, 2.4, 0.1, 0.26, STEEL, MAT.metal);
  for (const sx of [-1, 1]) b.box(sx * 1.2, 0.55, 2.32, 0.06, 0.9, 0.36, lin(0x9a8640), MAT.metal);
  b.beam([0, 1.5, 1.3], [0, 0.75, 2.05], 0.12, 0.12, STEEL, MAT.metal);
  return b.build();
}

/** A rolled decoy as the squad carries it: a fat canvas roll with straps. */
export function buildBundle(length: number): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frame(0, 0, 0, 0);
  const r = 0.3, h = length * 0.36;
  b.loftRound([{ z: -h, rx: r, ry: r, cy: 0.32 }, { z: h, rx: r, ry: r, cy: 0.32 }], 8, OD_DARK, MAT.wood);
  for (const z of [-h * 0.6, 0, h * 0.6]) b.loftRound([{ z: z - 0.05, rx: r + 0.02, ry: r + 0.02, cy: 0.32 }, { z: z + 0.05, rx: r + 0.02, ry: r + 0.02, cy: 0.32 }], 8, TRACK, MAT.wood, false);
  return b.build();
}

// ---------------------------------------------------------------------------------------------- materials
/**
 * Rubberised fabric. `uState` on each mesh is (inflated 0..1, sag 0..1). An uninflated decoy is a flat roll
 * on the ground; as it fills it rises and spreads; as it sags the top slumps, the sides bulge, the gun
 * droops and wrinkles appear.
 */
export function createDecoyMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0 });
  const state = userData('uState', 'vec2');
  const part = attribute('aPart', 'float');
  const mat = attribute('aMat', 'float');
  const p = positionGeometry;
  const s = state.x.clamp(0, 1);
  const g = state.y.clamp(0, 1);
  const h = p.y.div(3.0).clamp(0, 1);
  const droop = select(part.greaterThan(0.5).and(part.lessThan(2.5)), part.sub(1), float(0));
  const gear = part.greaterThan(2.5);
  const shape = Fn(() => {
    // Filling: the roll rises and spreads. Running gear is already there.
    const rise = mix(float(0.05), float(1), s.mul(s).mul(3).sub(s.mul(s).mul(2))).toVar();
    const spread = mix(float(0.42), float(1), s);
    const q = vec3(p.x.mul(spread), p.y.mul(rise), p.z.mul(spread)).toVar();
    q.y.assign(select(gear, p.y, q.y));
    // Sagging: the top comes down most, the middle bulges, the barrel hangs.
    const slump = g.mul(float(0.14).add(h.mul(0.44)));
    q.y.mulAssign(float(1).sub(slump));
    const bulge = float(1).add(g.mul(h).mul(0.16));
    q.x.mulAssign(bulge);
    q.z.mulAssign(bulge);
    q.y.subAssign(droop.mul(g).mul(0.75));
    // Wrinkles in the skin.
    const wr = sin(p.x.mul(5.1).add(p.z.mul(4.3)).add(p.y.mul(6.7))).mul(0.02).add(sin(p.z.mul(11.3).sub(p.x.mul(9.1))).mul(0.012));
    q.addAssign(normalGeometry.mul(wr.mul(g).mul(1.6)));
    return q;
  })();
  m.positionNode = shape;
  // Panel seams and a slightly uneven dye lot.
  const seam = smoothstep(0.03, 0.0, abs(fract(p.y.mul(1.6).add(p.x.mul(0.25))).sub(0.5)).sub(0.47));
  const dye = hash(floor(p.y.mul(1.6).add(p.x.mul(0.25))).mul(7.7).add(floor(p.z.mul(0.9)).mul(3.1))).mul(0.12).add(0.94);
  m.colorNode = vertexColor().rgb.mul(dye).mul(float(1).sub(seam.mul(0.28))).mul(mix(float(1), float(0.82), g.mul(h)));
  m.roughnessNode = select(mat.greaterThan(4.5), float(0.95), float(0.74));
  // The skin of a slack decoy catches the light unevenly.
  m.normalNode = transformNormalToView(normalize(normalGeometry.add(vec3(sin(p.z.mul(9.0)), sin(p.x.mul(7.0).add(p.z.mul(5.0))), sin(p.x.mul(8.0))).mul(g.mul(0.22).add(0.03)))));
  return m;
}

/** Paint and canvas for the unit's real vehicles: worn, dusty below. */
export function createVehicleMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
  const mat = attribute('aMat', 'float');
  const p = positionGeometry;
  const dust = smoothstep(1.1, 0.0, p.y).mul(0.35);
  const wear = hash(floor(p.x.mul(3.1)).add(floor(p.y.mul(4.3)).mul(17)).add(floor(p.z.mul(2.7)).mul(31))).mul(0.14).add(0.93);
  m.colorNode = vertexColor().rgb.mul(wear).mul(float(1).sub(dust.mul(0.45)));
  m.roughnessNode = select(mat.greaterThan(4.5), float(0.55), float(0.68));
  m.metalnessNode = select(mat.greaterThan(4.5), float(0.5), float(0.05));
  return m;
}

// ---------------------------------------------------------------------------------------------- prototypes
export type VehicleKind = ToolId | 'dozer';

export interface Prototype {
  geometry: THREE.BufferGeometry;
  /** The material that draws it: decoys deform, real vehicles do not. */
  decoy: boolean;
}

let cache: Map<VehicleKind, Prototype> | null = null;

export function prototypes(): Map<VehicleKind, Prototype> {
  if (!cache) {
    cache = new Map<VehicleKind, Prototype>([
      ['sherman', { geometry: buildSherman(), decoy: true }],
      ['halftrack', { geometry: buildHalftrack(), decoy: true }],
      ['truck', { geometry: buildTruck(), decoy: true }],
      ['howitzer', { geometry: buildHowitzer(), decoy: true }],
      ['cub', { geometry: buildCub(), decoy: true }],
      ['soundtruck', { geometry: buildSoundTruck(), decoy: false }],
      ['dozer', { geometry: buildDozer(), decoy: false }],
    ]);
  }
  return cache;
}
