// The reconnaissance flight: where the plane's camera is, and the photograph it takes. The photograph is a
// real render of the scene through that camera, with the film look applied by the post chain (grain,
// vignette, scratches, orthochromatic black and white), grabbed straight off the canvas.
import * as THREE from 'three/webgpu';

export interface PhotoResult {
  canvas: HTMLCanvasElement;
  gray: Uint8Array;
  size: number;
  metresPerPixel: number;
  project(x: number, z: number): [number, number] | null;
  camera: THREE.PerspectiveCamera;
}

export interface PrintInfo {
  /** Exposure number on the roll, e.g. '18'. */
  frame?: string;
  /** Local time of the exposure, e.g. '07.38'. */
  time?: string;
  /** Date as the Luftwaffe wrote it, e.g. '6.8.44'. */
  date?: string;
  /** Sortie or film number, e.g. 'F 7 / 1123'. */
  film?: string;
}

/** Height of the camera above the ground at the centre of the photograph, metres. */
export const RECON_ALTITUDE = 330;

export class Recon {
  altitude = RECON_ALTITUDE;
  /** Pixels along each side of the photograph. */
  size = 2048;
  /** Things that must not appear in the photograph (the placement ghost, map markers). */
  hide: THREE.Object3D[] = [];
  /** What the darkroom prints along the frame edge. Set before `capture` for a dated print. */
  info: PrintInfo = {};

  constructor(private renderer: any, private scene: THREE.Scene, private post: any, private lighting: any, private world: any) {}

  private fov(): number {
    const ph = this.world.layout.spec.photo;
    return (2 * Math.atan((ph.half * 1.04) / this.altitude) * 180) / Math.PI;
  }

  /** Where the camera is and what it looks at: straight down, leaning a touch north. */
  frame(): { position: THREE.Vector3; target: THREE.Vector3; fov: number } {
    const ph = this.world.layout.spec.photo;
    const gy = this.world.heightAt(ph.x, ph.z);
    return {
      position: new THREE.Vector3(ph.x, gy + this.altitude, ph.z + this.altitude * 0.06),
      target: new THREE.Vector3(ph.x, gy, ph.z),
      fov: this.fov(),
    };
  }

  /** Sets the main camera to the plane's camera. The cinematic ends here, and the photograph is taken here. */
  poseMainCamera(camera: THREE.PerspectiveCamera) {
    const f = this.frame();
    camera.position.copy(f.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(f.target);
    camera.fov = f.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return f;
  }

  /**
   * Takes the photograph: the scene is rendered square, through the plane's camera, in film, and copied to a
   * 2D canvas. The renderer is put back exactly as it was.
   */
  capture(camera: THREE.PerspectiveCamera, seed: number): PhotoResult {
    const size = this.size;
    const ph = this.world.layout.spec.photo;
    const saved = {
      aspect: camera.aspect, fov: camera.fov, near: camera.near, far: camera.far,
      position: camera.position.clone(), quaternion: camera.quaternion.clone(),
      film: this.post.film.value, seed: this.post.filmSeed.value,
      ratio: this.renderer.getPixelRatio(), width: this.renderer.domElement.width, height: this.renderer.domElement.height,
    };
    const hidden = this.hide.filter((o) => o.visible);
    for (const o of hidden) o.visible = false;

    this.lighting.setMode('wide');
    this.lighting.setWideFocus(ph.x, ph.z, ph.half * 2 + 90, this.world.bounds.minY, this.world.bounds.maxY + 20);
    this.world.setFocus(ph.x, ph.z, true);
    this.poseMainCamera(camera);
    camera.aspect = 1;
    // Near and far bracket the ground from this height, so depth precision is spent where the ground is.
    camera.near = this.altitude - 60;
    camera.far = this.altitude + 90;
    camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.post.film.value = 1;
    this.post.filmSeed.value = seed;
    this.lighting.beforeRender();
    this.post.render();

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(this.renderer.domElement, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const gray = new Uint8Array(size * size);
    for (let i = 0; i < gray.length; i++) gray[i] = Math.round(data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);

    // The darkroom: the print is made from the negative after the interpreter's measurements are taken.
    develop(canvas, seed, this.info, this.altitude);

    // A record of the camera for the interpreter's measurements.
    const cam = camera.clone();
    const v = new THREE.Vector3();
    const ground = this.world.heightAt(ph.x, ph.z);
    const project = (x: number, z: number): [number, number] | null => {
      v.set(x, this.world.heightAt(x, z), z).project(cam);
      const px = (v.x * 0.5 + 0.5) * size, py = (1 - (v.y * 0.5 + 0.5)) * size;
      if (px < 0 || py < 0 || px >= size || py >= size || v.z > 1) return null;
      return [px, py];
    };

    // Put everything back.
    for (const o of hidden) o.visible = true;
    this.post.film.value = saved.film;
    this.post.filmSeed.value = saved.seed;
    this.renderer.setPixelRatio(saved.ratio);
    this.renderer.setSize(saved.width / saved.ratio, saved.height / saved.ratio, false);
    camera.aspect = saved.aspect; camera.fov = saved.fov; camera.near = saved.near; camera.far = saved.far;
    camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.lighting.cameraChanged();

    return { canvas, gray, size, metresPerPixel: (ph.half * 2.08) / size, project, camera: cam };
  }
}

// ============================================================================================ the darkroom
// What happens between the negative and the print the interpreter is handed: the printer picks a paper
// grade and an exposure for this negative, the developer works unevenly across the sheet, silver grain
// shows, highlights bleed (halation), the negative carries dust, hairs and transport scratches, and the
// camera's frame mask leaves a black rebate with fiducial marks and the data strip burned in.

const NUMERALS = 'Jost, Futura, "Helvetica Neue", sans-serif';
const MONO = '"Courier Prime", "Courier New", monospace';
if (typeof document !== 'undefined' && document.fonts) {
  void document.fonts.load(`26px ${MONO}`);
  void document.fonts.load(`500 60px ${NUMERALS}`);
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function develop(canvas: HTMLCanvasElement, seed: number, info: PrintInfo, altitude: number) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const rand = mulberry(seed * 7919 + 13);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;

  // The printer's choice: black and white points from the middle of the negative, so the print has a full
  // scale from the hedgerow shadows to the chalk of the roads, as a contrasty grade 3 paper gives.
  const hist = new Uint32Array(256);
  const m0 = Math.floor(size * 0.22), m1 = Math.floor(size * 0.78);
  for (let y = m0; y < m1; y += 2) for (let x = m0; x < m1; x += 2) hist[d[(y * size + x) * 4]]++;
  let total = 0;
  for (let i = 0; i < 256; i++) total += hist[i];
  const pct = (p: number) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * p) return i; } return 255; };
  const lo = pct(0.006), hi = Math.max(lo + 24, pct(0.997));

  // Uneven development: a coarse density map (blotches where the developer pooled or ran thin, and a surge
  // along the edge the sheet was lifted by), sampled smoothly.
  const G = 48;
  const dens = new Float32Array((G + 1) * (G + 1));
  const blobs = Array.from({ length: 7 }, () => ({ x: rand(), y: rand(), r: 0.12 + rand() * 0.3, a: (rand() - 0.5) * 0.16 }));
  const edge = Math.floor(rand() * 4);
  for (let gy = 0; gy <= G; gy++) for (let gx = 0; gx <= G; gx++) {
    const u = gx / G, v = gy / G;
    let k = 1;
    for (const b of blobs) k += b.a * Math.exp(-((u - b.x) ** 2 + (v - b.y) ** 2) / (b.r * b.r));
    const e = [v, 1 - u, 1 - v, u][edge];
    k += 0.07 * Math.exp(-e * 9) * (0.6 + 0.4 * Math.sin(u * 31 + v * 17));
    dens[gy * (G + 1) + gx] = k;
  }
  // Grain: silver clumps of one and two pixels.
  const coarse = new Float32Array((size >> 1) * (size >> 1) + size);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rand() - 0.5;
  const half = size >> 1;
  const dark = [17, 16, 15], light = [242, 238, 226];
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * G, iy = Math.min(G - 1, Math.floor(fy)), ty = fy - iy;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Take most of the viewfinder's lens fall-off back out first; the print gets its own, gentler one.
      const ux = x / size - 0.5, uy = y / size - 0.5, r2 = ux * ux + uy * uy;
      const fall = Math.max(0.28, 1 - r2 * 1.55 - r2 * r2 * 2.2);
      let v = (d[i] / (1 - (1 - fall) * 0.8) - lo) / (hi - lo);
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      // A firm S: deep blacks, open mid-tones, highlights that hold a little detail.
      v = v + (v * v * (3 - 2 * v) - v) * 0.6;
      v = Math.pow(v, 0.92);
      const fx = (x / size) * G, ix = Math.min(G - 1, Math.floor(fx)), tx = fx - ix;
      const a = dens[iy * (G + 1) + ix], b = dens[iy * (G + 1) + ix + 1], c = dens[(iy + 1) * (G + 1) + ix], e2 = dens[(iy + 1) * (G + 1) + ix + 1];
      v *= (a + (b - a) * tx) + ((c + (e2 - c) * tx) - (a + (b - a) * tx)) * ty;
      const mid = 1 - Math.abs(v * 2 - 1) * 0.7;
      v += ((rand() - 0.5) * 0.045 + coarse[(y >> 1) * half + (x >> 1)] * 0.05) * mid;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      d[i] = dark[0] + (light[0] - dark[0]) * v;
      d[i + 1] = dark[1] + (light[1] - dark[1]) * v;
      d[i + 2] = dark[2] + (light[2] - dark[2]) * v;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Halation: the brightest ground bleeds a soft glow into its neighbours.
  const copy = document.createElement('canvas');
  copy.width = copy.height = size;
  const cc = copy.getContext('2d')!;
  cc.filter = 'blur(6px) contrast(2.2) brightness(0.9)';
  cc.drawImage(canvas, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.16;
  ctx.drawImage(copy, 0, 0);
  ctx.restore();

  // Lens fall-off, a little off centre, as wide aerial lenses have.
  const vx = size * (0.5 + (rand() - 0.5) * 0.06), vy = size * (0.5 + (rand() - 0.5) * 0.06);
  const vig = ctx.createRadialGradient(vx, vy, size * 0.25, vx, vy, size * 0.78);
  vig.addColorStop(0, 'rgba(255,255,255,1)');
  vig.addColorStop(0.6, 'rgba(228,225,218,1)');
  vig.addColorStop(1, 'rgba(150,146,138,1)');
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Scratches along the direction the film ran through the camera, and the odd one across the print.
  ctx.save();
  ctx.lineCap = 'round';
  const nScr = 2 + Math.floor(rand() * 3);
  for (let s = 0; s < nScr; s++) {
    // A scratch is never one clean line: it skips where the grit lifted off the film.
    let x = rand() * size, y = rand() * size * 0.5;
    const end = y + size * (0.15 + rand() * 0.5), drift = (rand() - 0.5) * 0.02;
    const dark = s === 0 && rand() < 0.5;
    ctx.lineWidth = 0.7 + rand() * 0.9;
    while (y < end) {
      const seg = 20 + rand() * 160;
      ctx.strokeStyle = dark ? `rgba(20,18,16,${0.2 + rand() * 0.25})` : `rgba(250,248,240,${0.12 + rand() * 0.3})`;
      ctx.beginPath(); ctx.moveTo(x, y);
      x += drift * seg + (rand() - 0.5) * 1.2; y += seg;
      ctx.lineTo(x, y); ctx.stroke();
      y += rand() < 0.4 ? rand() * 60 : 0;
    }
  }
  // Dust on the negative prints white; dust on the paper prints dark.
  for (let s = 0; s < 140; s++) {
    const x = rand() * size, y = rand() * size, r = 0.6 + Math.pow(rand(), 3) * 3.4;
    const white = rand() < 0.75;
    ctx.fillStyle = white ? `rgba(248,246,238,${0.45 + rand() * 0.5})` : `rgba(18,16,14,${0.35 + rand() * 0.4})`;
    ctx.beginPath();
    const n = 5 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, rr = r * (0.55 + rand() * 0.7);
      if (k) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
  }
  // Hairs and fibres caught in the enlarger.
  for (let s = 0; s < 3; s++) {
    let x = rand() * size, y = rand() * size, a = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(246,244,236,${0.5 + rand() * 0.3})`;
    ctx.lineWidth = 1 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const len = 30 + rand() * 90;
    for (let t = 0; t < len; t += 3) { a += (rand() - 0.5) * 0.5; x += Math.cos(a) * 3; y += Math.sin(a) * 3; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();

  // The frame mask: a black rebate, its inner edge a touch soft, with a fiducial notch at the middle of each side.
  const b = Math.round(size * 0.03);
  ctx.save();
  ctx.fillStyle = '#0e0d0c';
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.moveTo(b, b); ctx.lineTo(b, size - b); ctx.lineTo(size - b, size - b); ctx.lineTo(size - b, b); ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 5;
  ctx.fill('evenodd');
  ctx.shadowBlur = 0;
  // Fiducials: clear triangles in the mask, pointing at the principal point.
  ctx.fillStyle = 'rgba(232,228,216,0.92)';
  const tri = (x: number, y: number, dx: number, dy: number) => {
    const s = b * 0.55;
    ctx.beginPath();
    ctx.moveTo(x + dx * s * 0.9, y + dy * s * 0.9);
    ctx.lineTo(x - dy * s * 0.5, y - dx * s * 0.5 + 0);
    ctx.lineTo(x + dy * s * 0.5, y + dx * s * 0.5);
    ctx.closePath();
    ctx.fill();
  };
  tri(size / 2, b * 0.25, 0, 1); tri(size / 2, size - b * 0.25, 0, -1); tri(b * 0.25, size / 2, 1, 0); tri(size - b * 0.25, size / 2, -1, 0);
  // Corner crosses inside the image, printed from the reseau plate.
  ctx.strokeStyle = 'rgba(16,15,14,0.75)';
  ctx.lineWidth = 2;
  for (const [cx, cy] of [[b * 2.2, b * 2.2], [size - b * 2.2, b * 2.2], [b * 2.2, size - b * 2.2], [size - b * 2.2, size - b * 2.2]]) {
    ctx.beginPath(); ctx.moveTo(cx - 9, cy); ctx.lineTo(cx + 9, cy); ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy + 9); ctx.stroke();
  }

  // The data strip, burned into the rebate in the camera: a clock, a level bubble, the counter and the
  // altimeter, and the film details scratched on the negative by hand.
  ctx.filter = 'blur(0.6px)';
  ctx.fillStyle = 'rgba(226,222,208,0.9)';
  ctx.strokeStyle = 'rgba(226,222,208,0.9)';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(b * 0.5)}px ${MONO}`;
  const by = size - b / 2;
  const frame = info.frame ?? '18';
  const left = `Rb 50/30  f = 15 cm  ${info.film ?? 'F 7/1123'}`;
  ctx.textAlign = 'left';
  ctx.fillText(left, b * 1.4, by);
  ctx.textAlign = 'right';
  const right = [info.date, info.time, `H ${Math.round(altitude)} m`].filter(Boolean).join('   ');
  ctx.fillText(right, size - b * 4.2, by);
  // Clock dial.
  const cx = size - b * 2.6, r = b * 0.36;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, by, r, 0, Math.PI * 2); ctx.stroke();
  const tm = /(\d+)\D(\d+)/.exec(info.time ?? '07.38');
  const hh = tm ? Number(tm[1]) : 7, mm = tm ? Number(tm[2]) : 38;
  const hand = (ang: number, len: number) => { ctx.beginPath(); ctx.moveTo(cx, by); ctx.lineTo(cx + Math.sin(ang) * len, by - Math.cos(ang) * len); ctx.stroke(); };
  hand(((hh % 12) + mm / 60) / 12 * Math.PI * 2, r * 0.55);
  hand((mm / 60) * Math.PI * 2, r * 0.85);
  // Level bubble.
  const lx = size - b * 1.25;
  ctx.beginPath(); ctx.arc(lx, by, r * 0.8, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(lx + (rand() - 0.5) * r * 0.4, by + (rand() - 0.5) * r * 0.4, r * 0.28, 0, Math.PI * 2); ctx.fill();
  // The counter along the top edge.
  ctx.textAlign = 'left';
  ctx.fillText(`${frame.padStart(2, '0')}`, b * 1.4, b / 2);
  ctx.textAlign = 'right';
  ctx.fillText('LUFTBILD  GEHEIM', size - b * 1.4, b / 2);
  // The frame number written large on the negative, reading white on the print, as the film was numbered.
  ctx.filter = 'blur(0.8px)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 ${Math.round(size * 0.034)}px ${NUMERALS}`;
  ctx.fillStyle = 'rgba(240,236,224,0.88)';
  ctx.fillText(frame.padStart(4, '0'), b * 2.1, size - b * 1.6);
  ctx.restore();
}
