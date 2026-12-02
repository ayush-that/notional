// One atmosphere for everything: the sky dome, the aerial-perspective fog, the environment light and the
// water's sky reflection all call the same functions with the same uniforms, so distant land dissolves into
// exactly the colour of the sky behind it.
//
//   sky dome      gradient keyed to the sun's bearing, wide low-sun glare, cumulus, cirrus, cloud bars lit
//                 from below, a soft sun core, a moon with its phase and halo, stars, artillery flashes
//   fog           aerial perspective: distance haze tinted toward the sun, plus ground mist that pools
//                 below `valleyBase` and thins with height (integrated analytically along each ray)
//   environment   the same sky, PMREM-filtered, as scene.environment; refreshed as the hour moves
//
// Adapted from the world-taste kit's atmosphere (MIT), with the sun's bearing made a live uniform, the moon
// and the horizon flashes added.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, vec4, float, exp, abs, select, max, min, dot, mix, pow, smoothstep, length, normalize,
  positionWorld, positionLocal, cameraPosition, positionWorldDirection, output, texture, time, fract, floor, sin, step,
  cameraProjectionMatrix, modelViewMatrix, cross, sqrt, equirectUV, luminance,
} from 'three/tsl';
import { g } from '../lib/globals.js';
import { loadHDRI } from './assets';

/** Shared with the post chain: 0 by day, 1 deep in the night (drives the scotopic shift and the grain). */
export const LOOK = { night: g(0), boost: g(0) };

export function createAtmosphere({ renderer, scene, textures, haze = 35 }: any) {
  const u = {
    sunDir: g(new THREE.Vector3(0, 0.15, 1)), // true direction toward the sun (may dip below the horizon)
    lightDir: g(new THREE.Vector3(0, 0.15, 1)), // direction of the key light: sun or moon, never below 1.8 degrees
    sunFlat: g(new THREE.Vector2(0, 1)), // sun bearing on the ground plane (x, z)
    keyFlat: g(new THREE.Vector2(0, 1)), // key light bearing
    sunTan: g(0.15),
    sunColor: g(new THREE.Color()),
    sunIntensity: g(5),
    sunVisible: g(1),
    moonDir: g(new THREE.Vector3(0, -1, 0)),
    moonColor: g(new THREE.Color(0, 0, 0)), // disc colour times brightness
    moonLit: g(new THREE.Vector3(0, 0, 1)), // direction from the moon toward the sun (draws the terminator)
    moonVisible: g(0),
    zenith: g(new THREE.Color()), mid: g(new THREE.Color()),
    horizonSun: g(new THREE.Color()), horizonAway: g(new THREE.Color()),
    glow: g(new THREE.Color()), glowStrength: g(1),
    fogSun: g(new THREE.Color()), fogAway: g(new THREE.Color()),
    fogDensity: g(0.0002), valleyDensity: g(0.0018),
    valleyBase: g(-30), valleyFalloff: g(1 / 19),
    cloudLit: g(new THREE.Color()), cloudShade: g(new THREE.Color()), cloudAmount: g(0.45),
    cloudShift: g(new THREE.Vector2()),
    stars: g(0),
    groundBounce: g(new THREE.Color()),
    bounce: g(new THREE.Color()), // warm light thrown back by the sunlit country (shadow fill)
    groundFill: g(1), // share of the sky light that reaches ground and crop
    lamps: g(0), // 0 in daylight -> 1 when fires and lanterns should show
    hazeScale: g(1),
    // Artillery flashes on the horizon: xz bearing, strength, spread.
    flashA: g(new THREE.Vector4(0, 1, 0, 0.02)),
    flashB: g(new THREE.Vector4(1, 0, 0, 0.02)),
    flashColor: g(new THREE.Color(1.0, 0.82, 0.6)),
    // The sun line: sunlight reaches only above `sunline` metres, rising toward the sun by `sunlineTilt` m per m,
    // over a ragged edge `sunlineSoft` m deep. Off by default (-1e5).
    sunline: g(-1e5), sunlineSoft: g(30), sunlineTilt: g(0),
    // Ground mist: drifts, pools in the low ground and clings to the hedge banks (the world sets the map).
    mistDrift: g(new THREE.Vector2()),
    mistHalf: g(212),
    mistHedge: g(1),
    mistLight: g(new THREE.Color(0, 0, 0)),
  };
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const mistMap = texture(blank);

  /** Colour of the air looking along rd: what distant things fade into. */
  const hazeColor = Fn(([rd]: [any]) => {
    const flat = normalize(rd.xz.add(vec2(1e-5, 0)));
    const toward = max(dot(flat, u.sunFlat), 0).toVar();
    const side = pow(toward, 3);
    const base = mix(u.fogAway, u.fogSun, side).toVar();
    const mu = max(dot(rd, u.sunDir), 0).toVar();
    base.addAssign(u.glow.mul(pow(mu, 14).mul(0.14).add(pow(mu, 48).mul(0.45))).mul(u.glowStrength));
    // A gun flash lights the haze low on its bearing.
    const fa = max(dot(flat, normalize(u.flashA.xy.add(vec2(1e-5, 0)))), 0);
    const fb = max(dot(flat, normalize(u.flashB.xy.add(vec2(1e-5, 0)))), 0);
    base.addAssign(u.flashColor.mul(
      pow(fa, float(1).div(max(u.flashA.w, 1e-3))).mul(u.flashA.z).add(pow(fb, float(1).div(max(u.flashB.w, 1e-3))).mul(u.flashB.z)),
    ).mul(0.35));
    return base;
  });

  /** Optical depth of the ground mist integrated analytically along the view ray. */
  const valleyDepth = Fn(([ro, rd, dist]: [any, any, any]) => {
    const k = u.valleyFalloff;
    const x = max(k.mul(rd.y).mul(dist), -40.0).toVar();
    const flat = abs(x).lessThan(1e-3);
    const safeX = select(flat, float(1.0), x);
    const factor = select(flat, float(1.0).sub(x.mul(0.5)), float(1.0).sub(exp(safeX.negate())).div(safeX));
    const atEye = exp(min(k.negate().mul(ro.y.sub(u.valleyBase)), 2.2));
    return u.valleyDensity.mul(atEye).mul(dist).mul(factor);
  });

  /** Transmittance (rgb) and in-scattered colour between the camera and a world point. */
  const aerialAt = Fn(([world]: [any]) => {
    const v = world.sub(cameraPosition).toVar();
    const dist = length(v).toVar();
    const rd = v.div(max(dist, 1e-4)).toVar();
    const air = max(dist.sub(haze), 0);
    const depth = u.fogDensity.mul(air).add(valleyDepth(cameraPosition, rd, dist).mul(smoothstep(20, 220, dist)));
    const T = exp(vec3(0.9, 1.0, 1.16).mul(depth.mul(u.hazeScale)).negate()).toVar();
    return vec4(hazeColor(rd), dot(T, vec3(1 / 3)));
  });

  const noiseTex = texture(textures.noise);

  /** Patchy mist: slow-drifting banks, thicker along the hedge banks and in the wet ground. */
  const mistPatch = Fn(([p]: [any]) => {
    const q = p.xz.mul(0.0105).add(u.mistDrift);
    const a = noiseTex.sample(q).r;
    const b = noiseTex.sample(q.mul(3.7).add(vec2(0.41, 0.17)).sub(u.mistDrift.mul(1.6))).g;
    const banks = smoothstep(0.32, 0.78, a.mul(0.7).add(b.mul(0.3)));
    const muv = p.xz.div(u.mistHalf.mul(2)).add(0.5);
    const inside = step(abs(muv.x.sub(0.5)), 0.5).mul(step(abs(muv.y.sub(0.5)), 0.5));
    const w = mistMap.sample(muv).level(3.5);
    const hedge = w.b.mul(1.6).add(w.a.mul(1.2)).mul(inside).mul(u.mistHedge);
    return banks.mul(1.25).add(0.18).add(hedge);
  });

  /** Colour of the mist along rd: the haze, plus the key light it scatters (strongest looking toward it). */
  const mistColor = Fn(([rd]: [any]) => {
    const toward = pow(max(dot(rd, u.lightDir), 0), 6).mul(1.6).add(0.7);
    return hazeColor(rd).mul(1.25).add(u.mistLight.mul(toward));
  });

  const fogNode = Fn(() => {
    const v = positionWorld.sub(cameraPosition).toVar();
    const dist = length(v).toVar();
    const rd = v.div(max(dist, 1e-4)).toVar();
    const air = max(dist.sub(haze), 0);
    const Ta = exp(vec3(0.9, 1.0, 1.16).mul(u.fogDensity.mul(air).mul(u.hazeScale)).negate()).toVar();
    const mist = valleyDepth(cameraPosition, rd, dist).mul(smoothstep(2, 38, dist)).mul(mistPatch(positionWorld));
    const Tm = exp(mist.mul(u.hazeScale).negate()).toVar();
    const col = output.rgb.mul(Ta).add(hazeColor(rd).mul(Ta.oneMinus())).toVar();
    col.assign(mix(mistColor(rd), col, Tm));
    return vec4(col, output.a);
  })();

  const cloudDensity = Fn(([p]: [any]) => {
    const a = noiseTex.sample(p).r;
    const b = noiseTex.sample(p.mul(3.17).add(vec2(0.31, 0.77))).g;
    const c = noiseTex.sample(p.mul(9.3)).b;
    return a.mul(0.68).add(b.mul(0.24)).add(c.mul(0.08));
  });

  /**
   * Sky radiance toward rd (linear HDR).
   * disc: draw the sun and moon. clouds: draw clouds. ground: paint the lower hemisphere as lit land (env map).
   */
  const makeSky = ({ disc, clouds, ground }: { disc: boolean; clouds: boolean; ground: boolean }) => Fn(([dirIn]: [any]) => {
    const rd = normalize(dirIn).toVar();
    const el = rd.y.toVar();
    const up = max(el, 0).toVar();
    const flat = normalize(rd.xz.add(vec2(1e-5, 0)));
    const side = pow(max(dot(flat, u.sunFlat).mul(0.5).add(0.5), 0.0), 3.2).toVar();
    const horizon = mix(u.horizonAway, u.horizonSun, side);
    const col = mix(horizon, u.mid, smoothstep(0.0, 0.24, up)).toVar();
    col.assign(mix(col, u.zenith, smoothstep(0.08, 0.78, up)));

    const mu = max(dot(rd, u.sunDir), 0).toVar();
    // The wide soft glare around a low sun, widening into a warm band along the horizon.
    const glare = pow(mu, 5).mul(0.2).add(pow(mu, 28).mul(0.42)).add(pow(mu, 240).mul(1.1));
    col.addAssign(u.glow.mul(glare).mul(u.glowStrength));
    col.addAssign(u.glow.mul(exp(up.mul(-13)).mul(side).mul(0.22)).mul(u.glowStrength));

    if (clouds) {
      // Fair-weather cumulus: shape from broad noise, lit by comparing density a step toward the key light.
      const proj = rd.xz.div(up.add(0.11)).toVar();
      const p = proj.mul(0.115).add(u.cloudShift).toVar();
      const d0 = cloudDensity(p).toVar();
      const d1 = cloudDensity(p.add(u.keyFlat.mul(0.012)));
      const cover = u.cloudAmount;
      const body = smoothstep(float(0.74).sub(cover.mul(0.34)), float(0.9).sub(cover.mul(0.26)), d0).toVar();
      const lit = d0.sub(d1).mul(7).add(0.45).clamp(0, 1);
      const thin = body.mul(body.oneMinus()).mul(4);
      const cumulus = mix(u.cloudShade, u.cloudLit, lit).toVar();
      cumulus.addAssign(u.glow.mul(pow(mu, 10).mul(thin).mul(1.5).add(pow(mu, 3).mul(0.1))));
      // The moon silver-lines the cloud edges on its side.
      const mmu = max(dot(rd, u.moonDir), 0);
      cumulus.addAssign(u.moonColor.mul(pow(mmu, 6).mul(thin).mul(0.5).add(pow(mmu, 2).mul(0.05))).mul(u.moonVisible));
      const fade = smoothstep(0.012, 0.2, up);
      col.assign(mix(col, cumulus, body.mul(fade).mul(0.92)));

      // High streaks of cirrus catch the last light.
      const q = proj.mul(vec2(0.032, 0.115)).add(u.cloudShift.mul(0.4)).add(vec2(0.37, 0.13));
      const streak = noiseTex.sample(q).g.mul(0.7).add(noiseTex.sample(q.mul(4.1)).b.mul(0.3));
      const veil = smoothstep(0.56, 0.86, streak).mul(smoothstep(0.05, 0.3, up)).mul(0.5).mul(body.oneMinus());
      col.assign(mix(col, u.cloudLit.mul(1.08).add(u.glow.mul(pow(mu, 4).mul(0.35))), veil));
    }

    // Meet the haze exactly at the horizon so there is never a seam between land and sky.
    col.assign(mix(hazeColor(rd), col, smoothstep(0.0, 0.075, up)));

    if (ground) {
      col.assign(mix(col, u.groundBounce, smoothstep(0.0, 0.22, el.negate())));
    } else {
      col.assign(mix(col, hazeColor(rd), step(el, 0)));
    }

    if (disc) {
      // Sun: no hard-edged disc, a white-hot core that melts into a wide halo.
      const ang = length(rd.sub(u.sunDir)).toVar();
      const core = exp(ang.mul(ang).mul(-1 / (0.0082 * 0.0082))).mul(24);
      const halo = exp(ang.mul(-1 / 0.019)).mul(2.6).add(exp(ang.mul(-1 / 0.075)).mul(0.42));
      const tint = mix(u.sunColor, vec3(1.0, 0.93, 0.82), exp(ang.mul(-70)).mul(0.55));
      col.addAssign(tint.mul(core.add(halo)).mul(u.sunVisible).mul(smoothstep(-0.004, 0.006, el)));

      // Moon: a small disc with its real phase (the terminator comes from the sun's direction), four times
      // life size so it reads at a normal field of view, inside a wide soft halo.
      const mr = float(0.021);
      const md = rd.sub(u.moonDir).toVar();
      const right = normalize(cross(vec3(0, 1, 0), u.moonDir));
      const upv = cross(u.moonDir, right);
      const px = dot(md, right).div(mr);
      const py = dot(md, upv).div(mr);
      const r2 = px.mul(px).add(py.mul(py));
      const inside = smoothstep(1.0, 0.94, r2);
      const n = right.mul(px).add(upv.mul(py)).add(u.moonDir.mul(sqrt(max(float(1).sub(r2), 0.0))));
      const lit = smoothstep(-0.04, 0.1, dot(n, u.moonLit));
      const maria = noiseTex.sample(vec2(px.mul(0.11).add(0.3), py.mul(0.11).add(0.6))).g.mul(0.5).add(0.72);
      const discCol = u.moonColor.mul(lit.mul(maria).mul(9.0).add(0.012));
      const mang = length(md);
      const mhalo = exp(mang.mul(-1 / 0.035)).mul(0.5).add(exp(mang.mul(-1 / 0.16)).mul(0.12)).add(exp(mang.mul(-1 / 0.6)).mul(0.03));
      col.addAssign(u.moonColor.mul(mhalo).mul(u.moonVisible).mul(smoothstep(-0.02, 0.03, el)));
      col.assign(mix(col, col.add(discCol.mul(u.moonVisible)), inside.mul(smoothstep(-0.02, 0.02, el))));

      // Stars once the sky is deep enough; they thin out near the moon.
      const cell = rd.mul(380).toVar();
      const h = fract(sin(dot(floor(cell), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
      const dotShape = smoothstep(0.38, 0.0, length(fract(cell).sub(0.5)));
      const twinkle = sin(time.mul(2.3).add(h.mul(400))).mul(0.25).add(0.75);
      const starMask = smoothstep(0.06, 0.35, up).mul(float(1).sub(exp(mang.mul(-1 / 0.3)).mul(u.moonVisible)));
      col.addAssign(vec3(0.75, 0.82, 1.0).mul(smoothstep(0.9965, 1.0, h).mul(dotShape).mul(twinkle).mul(u.stars).mul(starMask).mul(1.6)));
    }

    if (disc) {
      // Veiling glare washes back over whatever stands under the sun.
      col.addAssign(u.glow.mul(pow(mu, 60).mul(0.16).add(pow(mu, 12).mul(0.035))).mul(u.glowStrength).mul(u.sunVisible));
    }
    return col;
  });

  const skyVisible = makeSky({ disc: true, clouds: true, ground: false });
  // Water and glossy paint evaluate this per pixel, so it skips the sun and moon discs.
  const skyReflect = makeSky({ disc: false, clouds: true, ground: false });
  const skyEnvironment = makeSky({ disc: false, clouds: true, ground: true });

  // The dome is drawn after the opaque world, so the expensive sky only shades visible pixels.
  const domeMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  domeMaterial.colorNode = skyVisible(positionLocal);
  domeMaterial.vertexNode = Fn(() => {
    const clip = cameraProjectionMatrix.mul(vec4(modelViewMatrix.mul(vec4(positionLocal, 0)).xyz, 1));
    return vec4(clip.xy, clip.w, clip.w);
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), domeMaterial);
  dome.frustumCulled = false;
  dome.renderOrder = 1000;
  dome.name = 'sky';
  scene.add(dome);

  scene.fogNode = fogNode;
  scene.background = new THREE.Color(0x000000);

  // Environment light from the same sky, refreshed as the hour changes.
  // Real skies for the environment light: a starlit night and a dawn HDRI (assets/manifest.json), each
  // scaled to the procedural sky's brightness and turned so its brightest point sits on the sun's bearing.
  // They only add the uneven, photographic radiance a real sky has; the procedural sky stays in charge.
  const hdriBlank = new THREE.DataTexture(new Uint16Array([0, 0, 0, 15360]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  hdriBlank.needsUpdate = true;
  const hdri = {
    night: { node: texture(hdriBlank), mean: 1, peakU: 0.5, weight: g(0), gain: g(0), shift: g(0) },
    dawn: { node: texture(hdriBlank), mean: 1, peakU: 0.5, weight: g(0), gain: g(0), shift: g(0) },
  };
  const hdriSample = (h: typeof hdri.night, dir: any) => {
    const uv0 = equirectUV(dir);
    return h.node.sample(vec2(fract(uv0.x.add(h.shift)), uv0.y)).rgb.mul(h.gain);
  };
  const envScene = new THREE.Scene();
  envScene.backgroundNode = Fn(() => {
    const dir = positionWorldDirection;
    const proc = skyEnvironment(dir).toVar();
    const wn = hdri.night.weight, wd = hdri.dawn.weight;
    return proc.mul(float(1).sub(wn).sub(wd)).add(hdriSample(hdri.night, dir).mul(wn)).add(hdriSample(hdri.dawn, dir).mul(wd));
  })();
  for (const name of ['night', 'dawn'] as const) {
    loadHDRI(name).then((t) => {
      if (!t) return;
      const h = hdri[name];
      const { data, width, height } = t.image as any;
      let sum = 0, n = 0, peak = -1;
      for (let y = 0; y < height; y += 2) {
        // Rows run bottom to top in the decoded data; only the sky half counts.
        const up = y / height;
        for (let x = 0; x < width; x += 2) {
          const i = (y * width + x) * 4;
          const l = 0.2126 * THREE.DataUtils.fromHalfFloat(data[i]) + 0.7152 * THREE.DataUtils.fromHalfFloat(data[i + 1]) + 0.0722 * THREE.DataUtils.fromHalfFloat(data[i + 2]);
          if (up > 0.5) { sum += l; n++; }
          if (up > 0.5 && l > peak) { peak = l; h.peakU = x / width; }
        }
      }
      h.mean = Math.max(1e-4, sum / Math.max(1, n));
      h.node.value = t;
      lastEnvKey = '';
    });
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: any = null;
  let lastEnvKey = '';
  let envCooldown = 0;
  function refreshEnvironment() {
    if (!envTarget) {
      envTarget = pmrem.fromScene(envScene, 0, 0.1, 10, { size: 256 });
      scene.environment = envTarget.texture;
    } else {
      pmrem.fromScene(envScene, 0, 0.1, 10, { size: 256, renderTarget: envTarget });
    }
  }

  const dir = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const v2 = new THREE.Vector2();
  function directionFrom(azimuth: number, elevationDeg: number, out: THREE.Vector3) {
    const el = (elevationDeg * Math.PI) / 180;
    return out.set(Math.sin(azimuth) * Math.cos(el), Math.sin(el), Math.cos(azimuth) * Math.cos(el));
  }

  /**
   * @param p  sky parameters for this instant (see sky.ts): sunAzimuth, sunElevation, keyAzimuth,
   *           keyElevation, moonAzimuth, moonElevation, moonBrightness, plus colours and densities.
   */
  function apply(p: any) {
    directionFrom(p.sunAzimuth, p.sunElevation, dir);
    u.sunDir.value.copy(dir);
    u.sunFlat.value.set(Math.sin(p.sunAzimuth), Math.cos(p.sunAzimuth));
    directionFrom(p.keyAzimuth, Math.max(p.keyElevation, 1.8), u.lightDir.value);
    u.keyFlat.value.set(Math.sin(p.keyAzimuth), Math.cos(p.keyAzimuth));
    u.sunTan.value = Math.tan((p.sunElevation * Math.PI) / 180);
    u.sunColor.value.copy(p.sunColor);
    u.sunIntensity.value = p.sunIntensity;
    u.sunVisible.value = Math.max(0, Math.min(1, (p.sunElevation + 1) / 2));
    directionFrom(p.moonAzimuth, p.moonElevation, u.moonDir.value);
    u.moonVisible.value = Math.max(0, Math.min(1, (p.moonElevation + 1) / 3)) * p.moonBrightness;
    u.moonColor.value.copy(p.moonColor).multiplyScalar(0.5 + p.moonBrightness * 0.5);
    // The lit side of the moon faces the sun.
    u.moonLit.value.copy(u.sunDir.value).sub(u.moonDir.value).normalize();
    u.zenith.value.copy(p.skyZenith);
    u.mid.value.copy(p.skyMid);
    u.horizonSun.value.copy(p.skyHorizonSun).multiplyScalar(1.12);
    u.horizonAway.value.copy(p.skyHorizonAway);
    u.glow.value.copy(p.skyGlow);
    u.glowStrength.value = p.glow;
    u.fogSun.value.copy(p.fogSun);
    u.fogAway.value.copy(p.fogAway);
    u.fogDensity.value = p.fogDensity;
    u.valleyDensity.value = p.valleyDensity;
    u.cloudLit.value.copy(p.cloudLit);
    u.cloudShade.value.copy(p.cloudShade);
    u.cloudAmount.value = p.cloudAmount;
    u.stars.value = p.stars;
    u.lamps.value = p.lamps;
    u.groundBounce.value.copy(p.hemiGround).multiplyScalar(0.8);
    u.bounce.value.copy(p.keyColor).multiplyScalar(p.keyIntensity * 0.036 * Math.min(1, Math.max(0, (p.keyElevation + 1) / 2)));
    u.groundFill.value = p.groundFill;
    u.mistLight.value.copy(p.keyColor).multiplyScalar(p.keyIntensity * (p.keyColor === p.sunColor ? 0.03 : 0.05) * Math.min(1, Math.max(0, (p.keyElevation + 2) / 6)))
      .add(tmpColor.copy(p.hemiSky).multiplyScalar(p.hemiIntensity * 0.018));
    LOOK.boost.value = Math.max(0, Math.min(1, ((p.exposureBoost ?? 1) - 1) / 1.3));
    // HDRI blend: the night sky after dusk, the dawn sky from first light until the sun is well up.
    const el = p.sunElevation;
    tmpColor.copy(p.skyZenith).add(p.skyMid).add(p.skyHorizonAway).multiplyScalar(1 / 3);
    const skyLum = 0.2126 * tmpColor.r + 0.7152 * tmpColor.g + 0.0722 * tmpColor.b;
    hdri.night.weight.value = 0.55 * Math.max(0, Math.min(1, (-6 - el) / 6));
    hdri.dawn.weight.value = 0.5 * Math.max(0, Math.min(1, (el + 7) / 5)) * Math.max(0, Math.min(1, (24 - el) / 12));
    for (const h of [hdri.night, hdri.dawn]) {
      h.gain.value = skyLum / h.mean;
      // Turn the HDRI so its brightest point lies on the key light's bearing (kit azimuth -> equirect u).
      const uTarget = (Math.PI / 2 - p.keyAzimuth) / (Math.PI * 2) + 0.5;
      h.shift.value = h.peakU - uTarget;
    }
    LOOK.night.value = 1 - Math.max(0, Math.min(1, (p.sunElevation + 9) / 10));
  }

  // The sun line as a 0..1 node: 1 where the sun still reaches (above `sunline`), 0 in the far ridge's shade.
  // Off by default (-1e5); the game uses it for the last minutes before sunrise, when only the treetops catch light.
  const sunlineAt = Fn(() => {
    const p = positionWorld;
    const toward = dot(p.xz, normalize(u.lightDir.xz.add(vec2(1e-5, 0))));
    const ragged = sin(p.x.mul(0.011).add(sin(p.z.mul(0.017)).mul(2))).mul(sin(p.z.mul(0.009).sub(p.x.mul(0.004)))).mul(1.6);
    const edge = u.sunline.add(toward.mul(u.sunlineTilt)).add(ragged.mul(u.sunlineSoft));
    return smoothstep(u.sunlineSoft.negate(), u.sunlineSoft, p.y.sub(edge));
  })();

  /** The world hands over its surface weights (b = hedge bank, a = wet) so the mist can find the hedges. */
  function setMistMap(map: THREE.Texture | null, half: number) {
    mistMap.value = map ?? blank;
    u.mistHalf.value = half;
  }

  return {
    uniforms: u,
    setMistMap,
    sunlineAt,
    hazeColor,
    aerialAt,
    skyReflect,
    skyColor: skyVisible,
    fogNode,
    dome,
    apply,
    directionFrom,
    refreshEnvironment,
    /** Re-filters the environment only when the hour has visibly moved. */
    update(dt: number, p: any, force = false) {
      envCooldown -= dt;
      u.cloudShift.value.x += dt * 0.00042;
      u.cloudShift.value.y += dt * 0.00017;
      u.mistDrift.value.x += dt * 0.0011;
      u.mistDrift.value.y += dt * 0.0004;
      // A coarse key of everything that changes the environment's look.
      const key = `${Math.round(p.sunElevation * 2)}|${Math.round(p.keyElevation)}|${Math.round(p.cloudAmount * 20)}|${Math.round(p.moonBrightness * 10)}`;
      if (force || (envCooldown <= 0 && key !== lastEnvKey)) {
        refreshEnvironment();
        lastEnvKey = key;
        envCooldown = 2.5;
      }
    },
  };
}
