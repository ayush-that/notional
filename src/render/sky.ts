// The look of the sky, light and haze as a function of the real sun and moon, interpolated from one track of
// keys placed by sun elevation. Everything that depends on the hour lives in the keys, so the sun, sky, haze,
// fill light, exposure and fires always agree. The mission clock drives the sun and moon through astro.ts.
import * as THREE from 'three/webgpu';
import { clamp, lerp, smoothstep } from '../lib/core.js';

const COLOR_KEYS = [
  'sunColor', 'skyZenith', 'skyMid', 'skyHorizonSun', 'skyHorizonAway', 'skyGlow',
  'fogSun', 'fogAway', 'hemiSky', 'hemiGround', 'cloudLit', 'cloudShade', 'moonColor',
] as const;

// Numbers: sunIntensity (direct sun only), hemiIntensity, groundFill, fogDensity, valleyDensity, exposure,
// lamps (fires and lanterns), cloudAmount, glow, stars, moonIntensity (full-moon key), envIntensity.
// `el` is the sun's elevation in degrees.
const KEYS: any[] = [
  {
    el: -18, sunIntensity: 0, hemiIntensity: 2.6, groundFill: 1.0, fogDensity: 0.0011, valleyDensity: 0.0075, exposure: 1.85,
    lamps: 1, cloudAmount: 0.34, glow: 0.25, stars: 1, moonIntensity: 1.35, envIntensity: 0.9,
    sunColor: 0xff8a4a, skyZenith: 0x070b16, skyMid: 0x0f1729, skyHorizonSun: 0x1e2840, skyHorizonAway: 0x161e33,
    skyGlow: 0x2c3c6a, fogSun: 0x1b2236, fogAway: 0x121a2a, hemiSky: 0x5a6c9c, hemiGround: 0x1e2740,
    cloudLit: 0x3d4a74, cloudShade: 0x0b1124, moonColor: 0xc4d2f2,
  },
  {
    el: -12, sunIntensity: 0, hemiIntensity: 2.6, groundFill: 1.0, fogDensity: 0.0011, valleyDensity: 0.008, exposure: 1.8,
    lamps: 1, cloudAmount: 0.34, glow: 0.4, stars: 0.95, moonIntensity: 1.35, envIntensity: 0.9,
    sunColor: 0xff8a4a, skyZenith: 0x080d1a, skyMid: 0x111a2e, skyHorizonSun: 0x283250, skyHorizonAway: 0x182036,
    skyGlow: 0x4a4674, fogSun: 0x1e2640, fogAway: 0x141c2e, hemiSky: 0x5a6c9c, hemiGround: 0x1e2740,
    cloudLit: 0x414e78, cloudShade: 0x0c1226, moonColor: 0xc4d2f2,
  },
  {
    el: -6, sunIntensity: 0, hemiIntensity: 2.4, groundFill: 1.0, fogDensity: 0.0011, valleyDensity: 0.008, exposure: 1.55,
    lamps: 1, cloudAmount: 0.36, glow: 0.9, stars: 0.45, moonIntensity: 1.2, envIntensity: 0.55,
    sunColor: 0xff7a3c, skyZenith: 0x0f1a36, skyMid: 0x22305a, skyHorizonSun: 0x7c5a7c, skyHorizonAway: 0x24304e,
    skyGlow: 0xb0607a, fogSun: 0x4a4668, fogAway: 0x243052, hemiSky: 0x3a4a7e, hemiGround: 0x15161f,
    cloudLit: 0x6a5c84, cloudShade: 0x1c2444, moonColor: 0xc8d4f0,
  },
  {
    el: -3, sunIntensity: 0.12, hemiIntensity: 2.0, groundFill: 1.0, fogDensity: 0.001, valleyDensity: 0.008, exposure: 1.38,
    lamps: 0.9, cloudAmount: 0.38, glow: 1.15, stars: 0.1, moonIntensity: 0.6, envIntensity: 0.6,
    sunColor: 0xff8448, skyZenith: 0x1c3262, skyMid: 0x4c5c8e, skyHorizonSun: 0xe2966a, skyHorizonAway: 0x3e4c7c,
    skyGlow: 0xff9458, fogSun: 0x8c7a8c, fogAway: 0x3c486e, hemiSky: 0x4c5e9a, hemiGround: 0x1d1c26,
    cloudLit: 0xc98a84, cloudShade: 0x343c60, moonColor: 0xd0d8f0,
  },
  {
    el: 0, sunIntensity: 0.8, hemiIntensity: 2.1, groundFill: 0.95, fogDensity: 0.0009, valleyDensity: 0.006, exposure: 1.15,
    lamps: 0.6, cloudAmount: 0.4, glow: 1.35, stars: 0, moonIntensity: 0.3, envIntensity: 0.6,
    sunColor: 0xff8c4c, skyZenith: 0x2c4c86, skyMid: 0x7c88aa, skyHorizonSun: 0xffb070, skyHorizonAway: 0x6c7292,
    skyGlow: 0xff8a40, fogSun: 0xca9c86, fogAway: 0x5c668a, hemiSky: 0x6c7eb2, hemiGround: 0x2b2729,
    cloudLit: 0xffa680, cloudShade: 0x565c80, moonColor: 0xd8dcf0,
  },
  {
    el: 4, sunIntensity: 2.7, hemiIntensity: 1.5, groundFill: 0.8, fogDensity: 0.0007, valleyDensity: 0.0042, exposure: 1.0,
    lamps: 0.2, cloudAmount: 0.42, glow: 1.2, stars: 0, moonIntensity: 0, envIntensity: 0.55,
    sunColor: 0xffb878, skyZenith: 0x3d64a2, skyMid: 0x98a6bc, skyHorizonSun: 0xffca90, skyHorizonAway: 0x9aa0b4,
    skyGlow: 0xffb060, fogSun: 0xe2ba92, fogAway: 0x8c90a6, hemiSky: 0x8c9ec9, hemiGround: 0x4b3d31,
    cloudLit: 0xffd0a0, cloudShade: 0x7c7e98, moonColor: 0xd8dcf0,
  },
  {
    el: 10, sunIntensity: 3.7, hemiIntensity: 1.1, groundFill: 0.66, fogDensity: 0.00055, valleyDensity: 0.0024, exposure: 0.9,
    lamps: 0, cloudAmount: 0.44, glow: 1.0, stars: 0, moonIntensity: 0, envIntensity: 0.55,
    sunColor: 0xffd2a0, skyZenith: 0x4a74b0, skyMid: 0xa8b6c8, skyHorizonSun: 0xf6d8a8, skyHorizonAway: 0xb8bccc,
    skyGlow: 0xffd090, fogSun: 0xe8d0b0, fogAway: 0xa8aebc, hemiSky: 0xa8b8dc, hemiGround: 0x6b5b41,
    cloudLit: 0xffe6c0, cloudShade: 0x93929f, moonColor: 0xd8dcf0,
  },
  {
    el: 35, sunIntensity: 4.6, hemiIntensity: 1.0, groundFill: 0.62, fogDensity: 0.0004, valleyDensity: 0.0012, exposure: 0.82,
    lamps: 0, cloudAmount: 0.46, glow: 0.9, stars: 0, moonIntensity: 0, envIntensity: 0.55,
    sunColor: 0xfff0d8, skyZenith: 0x4f7fc4, skyMid: 0xaec4dc, skyHorizonSun: 0xf2e6cc, skyHorizonAway: 0xc4cfe0,
    skyGlow: 0xffe8c0, fogSun: 0xe6dcc8, fogAway: 0xb4c0d2, hemiSky: 0xa9c4ee, hemiGround: 0x7a6a4c,
    cloudLit: 0xffffff, cloudShade: 0x9a9aa8, moonColor: 0xd8dcf0,
  },
];

// Colours are written as sRGB hex above; THREE.Color holds them linear, ready to be blended.
for (const key of KEYS) for (const name of COLOR_KEYS) key[name] = new THREE.Color(key[name]);

export interface Weather {
  /** 0 clear .. 1 thick ground mist. */
  fog: number;
  /** 0 clear .. 1 overcast. */
  cloud: number;
  /** 0 calm .. 1 gale. */
  wind: number;
  /** 0 dry .. 1 soaked. */
  wet: number;
}

export const CLEAR: Weather = { fog: 0.15, cloud: 0.2, wind: 0.25, wet: 0 };

export class Sky {
  params: any = {};
  weather: Weather = { ...CLEAR };
  /** Extra exposure multiplier (the top-down view lifts the night so it can be planned on). */
  exposureBoost = 1;

  constructor() {
    for (const name of COLOR_KEYS) this.params[name] = new THREE.Color();
  }

  /**
   * @param sun  { azimuth, elevation } radians
   * @param moon { azimuth, elevation } radians
   * @param moonPhase 0 new .. 1 full
   */
  update(sun: { azimuth: number; elevation: number }, moon: { azimuth: number; elevation: number }, moonPhase: number) {
    const p = this.params;
    const el = (sun.elevation * 180) / Math.PI;
    const mel = (moon.elevation * 180) / Math.PI;
    let i = 0;
    while (i < KEYS.length - 2 && el > KEYS[i + 1].el) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const f = clamp((el - a.el) / (b.el - a.el), 0, 1);
    const eased = lerp(f, smoothstep(0, 1, f), 0.35);
    for (const name of Object.keys(a)) {
      if (name === 'el' || (COLOR_KEYS as readonly string[]).includes(name)) continue;
      p[name] = lerp(a[name], b[name], eased);
    }
    for (const name of COLOR_KEYS) p[name].copy(a[name]).lerp(b[name], eased);

    const w = this.weather;
    // Overcast: the sun is veiled, the sky becomes the light. Mist: more haze, and more of it low down.
    const overcast = smoothstep(0.55, 1.0, w.cloud);
    p.cloudAmount = lerp(p.cloudAmount, 0.95, smoothstep(0.2, 1, w.cloud));
    p.sunIntensity *= 1 - 0.82 * overcast;
    p.hemiIntensity *= 1 + 0.55 * overcast;
    p.stars *= (1 - smoothstep(0.1, 0.7, w.cloud)) * (1 - 0.7 * smoothstep(0.2, 0.9, w.fog));
    p.fogDensity *= 1 + 3.2 * w.fog;
    p.valleyDensity *= 1 + 5.5 * w.fog;
    // game.ts multiplies the exposure by the boost itself; only report it here.
    p.exposureBoost = this.exposureBoost;

    // The key light: the sun once it is near the horizon, otherwise the moon if it is up and bright.
    const moonBrightness = moonPhase * smoothstep(0, 11, mel) * (1 - 0.75 * overcast);
    const moonKey = p.moonIntensity * moonBrightness;
    const useSun = p.sunIntensity > moonKey;
    const sunAz = toKitAzimuth(sun.azimuth);
    const moonAz = toKitAzimuth(moon.azimuth);
    p.sunAzimuth = sunAz;
    p.sunElevation = el;
    p.moonAzimuth = moonAz;
    p.moonElevation = mel;
    p.moonBrightness = moonBrightness * (1 - smoothstep(-7, -2, el) * 0.6);
    if (useSun) {
      p.keyAzimuth = sunAz;
      p.keyElevation = Math.max(el, 0.5);
      p.keyIntensity = p.sunIntensity;
      p.keyColor = p.sunColor;
    } else {
      p.keyAzimuth = moonAz;
      p.keyElevation = Math.max(mel, 0.5);
      p.keyIntensity = moonKey;
      p.keyColor = p.moonColor;
    }
    return p;
  }
}

/** astro.ts azimuth (from north, clockwise) to the kit's convention (from +Z toward +X). North is -Z. */
export function toKitAzimuth(azimuth: number): number {
  return Math.PI - azimuth;
}
