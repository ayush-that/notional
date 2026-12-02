// Renderer and post-processing. WebGPU when the browser has it, WebGL2 otherwise (three's WebGPURenderer falls
// back on its own; `?renderer=webgl` forces it so the fallback can be tested).
//
// Post chain: scene (4x MSAA) -> bloom on real light only -> ACES tone mapping + sRGB -> colour grade ->
// optional film look (the recon plane's viewfinder: orthochromatic black and white, grain, vignette).
import * as THREE from 'three/webgpu';
import {
  pass, uniform, vec2, vec3, vec4, float, luminance, smoothstep, mix, min, max, renderOutput, Fn, pow, hash,
  screenCoordinate, screenSize, dot, floor, fract, sin, abs, length, time, clamp,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { g } from '../lib/globals.js';
import { LOOK } from './atmosphere';

const PIXEL_BUDGET = 2560 * 1440;

export interface RendererInfo {
  backend: 'webgpu' | 'webgl';
  adapter: string;
}

export async function createRenderer({ forceWebGL = false }: { forceWebGL?: boolean } = {}) {
  // Photo-scanned ground blends several texture sets on top of four shadow cascades; ask for the adapter's real
  // sampler limit (most GPUs give 32 to 48) instead of the WebGPU default of 16.
  const requiredLimits: Record<string, number> = {};
  try {
    const adapter = !forceWebGL && await (navigator as any).gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (adapter) requiredLimits.maxSampledTexturesPerShaderStage = Math.min(48, adapter.limits.maxSampledTexturesPerShaderStage);
  } catch { /* the defaults will do */ }
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', forceWebGL, requiredLimits } as any);
  await renderer.init();
  const isWebGPU = (renderer.backend as any).isWebGPUBackend === true;
  const adapterInfo = (renderer.backend as any).device?.adapterInfo;
  const info: RendererInfo = {
    backend: isWebGPU ? 'webgpu' : 'webgl',
    adapter: isWebGPU
      ? `${adapterInfo?.vendor ?? 'unknown'} ${adapterInfo?.architecture ?? ''}`.trim()
      : 'WebGL2 fallback',
  };
  console.log(`[gpu] ${info.backend} ${info.adapter}`);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return { renderer, info };
}

/** Device pixel ratio capped at 2, trimmed toward 1 on very large windows, never below 1. */
export function pixelRatioFor(width: number, height: number): number {
  const wanted = Math.min(window.devicePixelRatio || 1, 2);
  const budget = Math.sqrt(PIXEL_BUDGET / Math.max(1, width * height));
  return Math.max(1, Math.min(wanted, budget));
}

/**
 * Keeps renderer and camera matched to the window. The canvas is sized by CSS (100vw x 100vh) and only the
 * drawing buffer follows the window, so a missed resize event (a tab opened in the background, a zoom change)
 * can never leave the picture covering part of the screen. A cheap per-frame check catches those cases too.
 * Returns the resize function.
 */
export function fitToWindow(renderer: any, camera: THREE.PerspectiveCamera, onResize?: () => void) {
  const canvas = renderer.domElement as HTMLCanvasElement;
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  let last = '';
  const resize = () => {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    const key = `${w}x${h}@${window.devicePixelRatio}`;
    if (key === last) return;
    last = key;
    renderer.setPixelRatio(pixelRatioFor(w, h));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    onResize?.();
  };
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', resize);
  new ResizeObserver(resize).observe(document.documentElement);
  const watch = () => { resize(); requestAnimationFrame(watch); };
  requestAnimationFrame(watch);
  resize();
  return () => { last = ''; resize(); };
}

// Bloom at rest: only HDR values well above white bloom (the moon, fires, the sun core), and only a little.
const BLOOM = { strength: 0.22, radius: 0.55, threshold: 1.3 };
const GRADE = { saturation: 1.0, contrast: 1.0, lift: [0, 0, 0], gain: [1, 1, 1] };

/**
 * The recon camera's film look, applied to a display-space colour. `amount` blends it in (0 = colour, 1 = film).
 * Orthochromatic stock: blue and green sensitive, red nearly blind, which is why grass and water read bright
 * and roofs and brick go dark. `seed` makes the grain and scratches repeatable for a given exposure.
 */
export const filmLook = Fn(([color, amount, seed]: [any, any, any]) => {
  const c = color.rgb.toVar();
  const lum = c.r.mul(0.16).add(c.g.mul(0.56)).add(c.b.mul(0.28));
  // Film curve: a firm toe, a soft shoulder.
  const curved = lum.sub(0.5).mul(1.42).add(0.5).clamp(0.0, 1.0);
  const toned = pow(curved, 1.08).mul(0.93).add(0.035);
  const uv = screenCoordinate.div(screenSize);
  const d = uv.sub(0.5);
  const r2 = dot(d, d);
  // Lens vignette: the corners fall off, unevenly, as they do on a wide aerial lens.
  const vig = float(1).sub(r2.mul(1.55)).sub(pow(r2, 2).mul(2.2)).clamp(0.28, 1);
  // Grain: clumps of a few pixels, heavier in the mid-tones than in the highlights.
  const px = floor(screenCoordinate.div(1.5));
  const grain = hash(px.x.mul(12.9898).add(px.y.mul(78.233)).add(seed.mul(37.719))).sub(0.5);
  const grainAmt = float(0.13).mul(float(1).sub(curved.mul(0.55)));
  // Scratches and dust: a few vertical hairlines, and specks.
  const col = floor(uv.x.mul(screenSize.x.div(2.2)));
  const scratchLine = hash(col.mul(91.7).add(seed.mul(13.1)));
  const scratch = smoothstep(0.9978, 1.0, scratchLine).mul(hash(floor(uv.y.mul(7)).add(col)).mul(0.5).add(0.5));
  const speck = smoothstep(0.9993, 1.0, hash(floor(screenCoordinate.div(3)).x.mul(3.1).add(floor(screenCoordinate.div(3)).y.mul(17.3)).add(seed)));
  const v = toned.mul(vig).add(grain.mul(grainAmt)).add(scratch.mul(0.22)).sub(speck.mul(0.5)).clamp(0, 1);
  const film = vec3(v).mul(vec3(1.0, 0.985, 0.95));
  return vec4(mix(c, film, amount), color.a);
});

export interface Post {
  pipeline: any;
  scenePass: any;
  bloom: any;
  grade: {
    saturation: any; contrast: any; lift: any; gain: any;
  };
  /** 0 = colour, 1 = the plane's viewfinder film. */
  film: any;
  filmSeed: any;
  /** Darkens and closes the frame for a cut or a fade (1 = open). */
  fade: any;
  render: () => void;
  setFilm: (v: number) => void;
}

export function createPost({ renderer, scene, camera, grade: gradeOptions = {} }: any): Post {
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera, { samples: 4 });
  const color = scenePass.getTextureNode('output');
  const glow = bloom(color, BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  // Caps how much one pixel may give to the bloom, so a few white-hot pixels never blossom into discs.
  const cap = uniform(40);
  glow.highPassFn = ({ input, threshold, smoothWidth }: any) => {
    const v = luminance(input.rgb);
    const keep = min(float(1), cap.div(max(v, 1e-4)));
    return mix(vec4(0), vec4(input.rgb.mul(keep), input.a), smoothstep(threshold, threshold.add(smoothWidth), v));
  };

  const gOpt = { ...GRADE, ...gradeOptions };
  const grade = {
    saturation: uniform(gOpt.saturation),
    contrast: uniform(gOpt.contrast),
    lift: uniform(new THREE.Vector3(...gOpt.lift)),
    gain: uniform(new THREE.Vector3(...gOpt.gain)),
  };
  const film = uniform(0);
  const filmSeed = uniform(1);
  const fade = uniform(1);

  const mapped = renderOutput(color.add(glow));
  const graded = Fn(() => {
    const c = mapped.rgb.toVar();
    const shadows = pow(float(1).sub(luminance(c)).clamp(0, 1), 2);
    c.assign(c.mul(mix(vec3(1), vec3(grade.gain), luminance(c).clamp(0, 1))).add(vec3(grade.lift).mul(shadows)));
    c.assign(c.sub(0.5).mul(grade.contrast).add(0.5));
    c.assign(mix(vec3(luminance(c)), c, grade.saturation));
    // Night vision: the eye loses colour in the dark and sees blue-grey (the Purkinje shift). Only the dim
    // tones go; firelight, lamps and the moon keep their colour.
    const night = LOOK.night;
    const lum = luminance(c).toVar();
    const scotopic = vec3(0.62, 0.74, 1.0).mul(lum).mul(1.04);
    const keepColour = smoothstep(0.18, 0.7, lum);
    // The lifted planning view is still night: it keeps the moonlit cast instead of turning into day.
    const shift = mix(float(1).sub(keepColour).mul(0.72), float(0.62), LOOK.boost);
    c.assign(mix(c, scotopic, night.mul(shift)));
    // A soft lens falloff and a fine, living grain, a little heavier in the dark.
    const uv = screenCoordinate.div(screenSize);
    const d = uv.sub(0.5).mul(vec2(screenSize.x.div(screenSize.y).mul(0.8), 1));
    c.mulAssign(float(1).sub(dot(d, d).mul(mix(float(0.3), float(0.46), night))).clamp(0.5, 1));
    const px = floor(screenCoordinate);
    const n = hash(px.x.mul(1.37).add(px.y.mul(113.1)).add(fract(time.mul(7.13)).mul(9137.1))).sub(0.5);
    c.addAssign(n.mul(mix(float(0.022), float(0.04), night)).mul(float(1).sub(lum.mul(0.7))));
    return vec4(c.max(0), mapped.a);
  })();
  const filmed = filmLook(graded, film, filmSeed);
  const out = vec4(filmed.rgb.mul(fade), filmed.a);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = out;

  return {
    pipeline,
    scenePass,
    bloom: glow,
    grade,
    film,
    filmSeed,
    fade,
    render: () => pipeline.render(),
    setFilm: (v: number) => { film.value = v; },
  };
}
