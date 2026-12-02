// The interpreter's grease pencil: red wax circles, arrows and notes drawn on the photograph by hand, one
// tell at a time. Strokes swell and thin with the pressure of the hand, skip over the grain of the glossy
// paper, and the notes are written in German with the English under them in a smaller hand.
import type { Tell } from './interpreter';
import type { PhotoResult } from './recon';

const HAND = 'Caveat, "Bradley Hand", "Segoe Print", "Marker Felt", cursive';
const WAX = '#d3302a';
if (typeof document !== 'undefined' && document.fonts) {
  void document.fonts.load(`700 50px ${HAND}`);
  void document.fonts.load(`500 40px ${HAND}`);
}

/** What he writes, in German, for each thing he finds. */
const GERMAN: Record<string, string> = {
  'bulldozer': 'Planierraupe!',
  'no tracks': 'keine Spuren!',
  'sagging': 'eingesackt',
  'no shadow': 'kein Schatten?',
  'short shadow': 'Schatten zu kurz',
  'in the water': 'im Wasser?!',
  'on a slope': 'am Hang?',
  'aircraft in a field': 'kein Flugplatz',
  'no prime mover': 'keine Zugmaschine',
  'overlapping': 'übereinander!',
  'packed': 'zu dicht',
  'net adrift': 'Netz verweht',
  'tracks to nowhere': 'Spuren ins Nichts',
  'no bivouac': 'kein Biwak',
  'too compact': 'zu eng',
  'parade ground': 'wie auf dem Exerzierplatz',
};

type Rect = [number, number, number, number];
interface Placement {
  cx: number; cy: number; r: number; lx: number; ly: number; w: number; h: number; de: string; en: string; tilt: number;
  /** For a tell he has already written a note for: the index of that note, and which tally mark this is. */
  ditto: number; tally: number;
}

export class GreasePencil {
  private ctx: CanvasRenderingContext2D;
  private scale: number;
  private layer: HTMLCanvasElement;
  private lc: CanvasRenderingContext2D;
  private tooth: CanvasPattern | null = null;
  private plan: (Placement | null)[] = [];
  private planFor: Tell[] | null = null;

  constructor(private canvas: HTMLCanvasElement, private photo: PhotoResult) {
    this.ctx = canvas.getContext('2d')!;
    this.scale = canvas.width / 1536;
    this.layer = document.createElement('canvas');
    this.layer.width = canvas.width;
    this.layer.height = canvas.height;
    this.lc = this.layer.getContext('2d')!;
    // The tooth of the paper: where the wax skips. Specks and short streaks along the stroke direction.
    const t = document.createElement('canvas');
    t.width = t.height = 128;
    const tc = t.getContext('2d')!;
    const img = tc.createImageData(128, 128);
    for (let i = 0; i < 128 * 128; i++) {
      const r = Math.random();
      img.data[i * 4 + 3] = r > 0.82 ? 255 : r > 0.6 ? 110 : 0;
    }
    tc.putImageData(img, 0, 0);
    this.tooth = this.lc.createPattern(t, 'repeat');
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * @param progress  how far through the tells: 0..tells.length. A whole number has all the tells before it
   *                  finished; the fraction is how far the current one has been drawn.
   */
  draw(tells: Tell[], progress: number) {
    if (this.planFor !== tells) this.layout(tells);
    const lc = this.lc;
    lc.clearRect(0, 0, this.layer.width, this.layer.height);
    tells.forEach((tell, i) => {
      const p = Math.max(0, Math.min(1, progress - i));
      const pl = this.plan[i];
      if (p <= 0 || !pl) return;
      const seed = i * 7.31 + tell.x * 0.013 + tell.z * 0.029;
      if (pl.ditto >= 0) {
        // The same thing again: circle it and add a tally mark beside the note he already wrote.
        this.circle(pl.cx, pl.cy, pl.r, Math.min(1, p / 0.6), seed, tell.severity);
        if (p > 0.6) this.tallyMark(this.plan[pl.ditto]!, pl.tally, (p - 0.6) / 0.4);
        return;
      }
      this.circle(pl.cx, pl.cy, pl.r, Math.min(1, p / 0.42), seed, tell.severity);
      if (p > 0.36) this.leader(pl, Math.min(1, (p - 0.36) / 0.14), seed);
      if (p > 0.45) this.note(pl, (p - 0.45) / 0.55);
    });
    // Break the wax up over the grain of the print, then lay it down.
    lc.save();
    lc.globalCompositeOperation = 'destination-out';
    lc.globalAlpha = 0.28;
    lc.fillStyle = this.tooth!;
    lc.fillRect(0, 0, this.layer.width, this.layer.height);
    lc.restore();
    this.clear();
    this.ctx.drawImage(this.layer, 0, 0);
  }

  /** Where each circle and its note go, worked out once so the notes keep clear of one another. */
  private layout(tells: Tell[]) {
    this.planFor = tells;
    const s = this.scale, W = this.canvas.width;
    const taken: Rect[] = [];
    const ctx = this.lc;
    const margin = 60 * s;
    for (const tell of tells) {
      const at = this.photo.project(tell.x, tell.z);
      if (!at) continue;
      const r = Math.max(tell.radius, 8) / this.photo.metresPerPixel + 14 * s;
      taken.push([at[0] - r, at[1] - r, r * 2, r * 2]);
    }
    const first: Record<string, number> = {};
    const tallies: Record<string, number> = {};
    this.plan = tells.map((tell, i) => {
      const at = this.photo.project(tell.x, tell.z);
      if (!at) return null;
      const r = Math.max(tell.radius, 8) / this.photo.metresPerPixel;
      if (first[tell.label] !== undefined) {
        tallies[tell.label] = (tallies[tell.label] ?? 0) + 1;
        return { cx: at[0], cy: at[1], r, lx: 0, ly: 0, w: 0, h: 0, de: '', en: '', tilt: 0, ditto: first[tell.label], tally: tallies[tell.label] };
      }
      first[tell.label] = i;
      const de = GERMAN[tell.label] ?? tell.label;
      const en = GERMAN[tell.label] ? tell.label : '';
      ctx.font = `700 ${56 * s}px ${HAND}`;
      const w1 = ctx.measureText(de).width;
      ctx.font = `600 ${42 * s}px ${HAND}`;
      const w2 = en ? ctx.measureText(en).width : 0;
      const dupes = tells.filter((t) => t.label === tell.label).length - 1;
      const w = Math.max(w1, w2 + 14 * s) + (dupes ? 30 * s + Math.min(dupes, 9) * 13 * s : 0), h = (en ? 100 : 60) * s;
      const gap = 34 * s;
      const cands: [number, number][] = [
        [at[0] + r + gap, at[1] - r * 0.55 - h], [at[0] + r + gap, at[1] + r * 0.35],
        [at[0] - r - gap - w, at[1] - r * 0.55 - h], [at[0] - r - gap - w, at[1] + r * 0.35],
        [at[0] - w / 2, at[1] - r - gap - h], [at[0] - w / 2, at[1] + r + gap],
        [at[0] + r + gap * 3, at[1] - h / 2], [at[0] - r - gap * 3 - w, at[1] - h / 2],
      ];
      const fits = (x: number, y: number) => x > margin && y > margin && x + w < W - margin && y + h < W - margin;
      const clear = (x: number, y: number) => !taken.some((t) => x < t[0] + t[2] && x + w > t[0] && y < t[1] + t[3] && y + h > t[1]);
      let pick = cands.find(([x, y]) => fits(x, y) && clear(x, y)) ?? cands.find(([x, y]) => fits(x, y));
      if (!pick) pick = [Math.min(W - margin - w, Math.max(margin, at[0] + r + gap)), Math.min(W - margin - h, Math.max(margin, at[1]))];
      taken.push([pick[0] - 8 * s, pick[1] - 8 * s, w + 16 * s, h + 16 * s]);
      return { cx: at[0], cy: at[1], r, lx: pick[0], ly: pick[1], w, h, de, en, tilt: (((i * 37) % 7) - 3) * 0.012 - 0.02, ditto: -1, tally: 0 };
    });
  }

  /** One stroke of wax along a path, swelling and thinning with the pressure of the hand. */
  private stroke(pts: [number, number][], width: number, alpha = 0.95) {
    const lc = this.lc;
    lc.lineCap = 'round';
    lc.lineJoin = 'round';
    lc.strokeStyle = WAX;
    const n = pts.length;
    for (let i = 1; i < n; i++) {
      const t = i / (n - 1);
      const press = Math.min(1, t * 6) * (1 - Math.max(0, t - 0.8) * 2.2) * (0.86 + 0.14 * Math.sin(i * 0.9));
      lc.globalAlpha = alpha * (0.7 + 0.3 * press);
      lc.lineWidth = width * (0.45 + 0.55 * press);
      lc.beginPath();
      lc.moveTo(pts[i - 1][0], pts[i - 1][1]);
      lc.lineTo(pts[i][0], pts[i][1]);
      lc.stroke();
    }
    lc.globalAlpha = 1;
  }

  private circle(cx: number, cy: number, r: number, p: number, seed: number, severity: number) {
    const s = this.scale;
    const a0 = -2.1 + Math.sin(seed) * 0.9;
    // A loop and a bit: the hand goes round once, overshoots, and lifts off a little outside where it began.
    const sweep = Math.PI * 2 * (1.12 + 0.05 * Math.sin(seed * 3));
    const steps = Math.max(36, Math.round(r * 0.7));
    const tilt = Math.sin(seed * 1.7) * 0.5;
    const ex = 1.08 + 0.06 * Math.sin(seed * 2.3), ey = 0.94;
    const pts: [number, number][] = [];
    const n = Math.floor(steps * p);
    for (let i = 0; i <= n; i++) {
      const t = i / steps, th = a0 + t * sweep;
      const rr = r * (1 + 0.045 * Math.sin(2 * th + seed) + 0.025 * Math.sin(5 * th + seed * 2) + 0.1 * Math.max(0, t - 0.85) / 0.15 * 0.7) + 6 * s;
      const x0 = Math.cos(th) * rr * ex, y0 = Math.sin(th) * rr * ey;
      pts.push([cx + x0 * Math.cos(tilt) - y0 * Math.sin(tilt), cy + x0 * Math.sin(tilt) + y0 * Math.cos(tilt)]);
    }
    if (pts.length > 1) this.stroke(pts, (severity > 0.75 ? 9 : 7.5) * s);
    // A bad one gets gone round twice.
    if (severity > 0.75 && p > 0.6) {
      const k = (p - 0.6) / 0.4;
      const pts2: [number, number][] = [];
      for (let i = 0; i <= Math.floor(steps * 0.7 * k); i++) {
        const th = a0 + 1.4 + (i / steps) * Math.PI * 2;
        const rr = r * (1.06 + 0.04 * Math.sin(3 * th + seed)) + 10 * s;
        const x0 = Math.cos(th) * rr * ex, y0 = Math.sin(th) * rr * ey;
        pts2.push([cx + x0 * Math.cos(tilt) - y0 * Math.sin(tilt), cy + x0 * Math.sin(tilt) + y0 * Math.cos(tilt)]);
      }
      if (pts2.length > 1) this.stroke(pts2, 4 * s, 0.8);
    }
  }

  /** A quick curved arrow from the note to the circle. */
  private leader(pl: Placement, p: number, seed: number) {
    const s = this.scale;
    const nx = pl.lx + pl.w / 2, ny = pl.ly + pl.h / 2;
    // Start at the note's nearest edge, end just outside the circle, pointing at its centre.
    const sx = nx < pl.cx ? pl.lx + pl.w + 6 * s : nx > pl.cx + pl.r ? pl.lx - 6 * s : nx;
    const sy = sx === nx ? (ny < pl.cy ? pl.ly + pl.h + 4 * s : pl.ly - 4 * s) : pl.ly + (pl.en ? 30 : 28) * s;
    const ang = Math.atan2(sy - pl.cy, sx - pl.cx);
    const ex = pl.cx + Math.cos(ang) * (pl.r * 1.12 + 16 * s), ey = pl.cy + Math.sin(ang) * (pl.r * 1.0 + 16 * s);
    const mx = (sx + ex) / 2 + (ey - sy) * 0.18 * Math.sign(Math.sin(seed) || 1), my = (sy + ey) / 2 - (ex - sx) * 0.18 * Math.sign(Math.sin(seed) || 1);
    const pts: [number, number][] = [];
    const n = 18;
    for (let i = 0; i <= Math.round(n * p); i++) {
      const t = i / n;
      pts.push([(1 - t) * (1 - t) * sx + 2 * (1 - t) * t * mx + t * t * ex, (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * my + t * t * ey]);
    }
    if (pts.length > 1) this.stroke(pts, 3.6 * s, 0.9);
    if (p >= 1) {
      const dir = Math.atan2(ey - my, ex - mx), hl = 20 * s;
      this.stroke([[ex - Math.cos(dir - 0.45) * hl, ey - Math.sin(dir - 0.45) * hl], [ex, ey]], 3.6 * s, 0.9);
      this.stroke([[ex, ey], [ex - Math.cos(dir + 0.5) * hl, ey - Math.sin(dir + 0.5) * hl]], 3.6 * s, 0.9);
    }
  }

  /** Tally marks after the note: four strokes and a fifth across them. */
  private tallyMark(pl: Placement, n: number, p: number) {
    const s = this.scale, lc = this.lc;
    lc.font = `700 ${56 * s}px ${HAND}`;
    const x0 = pl.lx + lc.measureText(pl.de).width + 22 * s, y = pl.ly + 6 * s;
    for (let k = 1; k <= n; k++) {
      const q = k === n ? p : 1;
      const group = Math.floor((k - 1) / 5), j = (k - 1) % 5;
      const gx = x0 + group * 78 * s;
      if (j < 4) {
        const x = gx + j * 13 * s + Math.sin(k * 2.1) * 2 * s;
        this.stroke([[x, y], [x + 2 * s * q, y + 42 * s * q]], 3.6 * s, 0.9);
      } else {
        this.stroke([[gx - 8 * s, y + 34 * s], [gx - 8 * s + 64 * s * q, y + 34 * s - 26 * s * q]], 3.6 * s, 0.9);
      }
    }
  }

  /** The note, written left to right: German first, then the English under it in a smaller hand. */
  private note(pl: Placement, p: number) {
    const lc = this.lc, s = this.scale;
    lc.save();
    lc.translate(pl.lx, pl.ly);
    lc.rotate(pl.tilt);
    // The pen moves across the line: reveal it from the left.
    const lines: [string, string, number, number][] = [[pl.de, `700 ${56 * s}px ${HAND}`, 46 * s, 1]];
    if (pl.en) lines.push([pl.en, `600 ${42 * s}px ${HAND}`, 88 * s, 0.9]);
    const per = 1 / lines.length;
    lc.fillStyle = WAX;
    lc.textBaseline = 'alphabetic';
    lines.forEach(([text, font, y, alpha], i) => {
      const k = Math.max(0, Math.min(1, (p - i * per) / per));
      if (k <= 0) return;
      lc.font = font;
      const w = lc.measureText(text).width;
      lc.save();
      lc.beginPath();
      lc.rect(-10 * s, y - 60 * s, (w + 20 * s) * k, 80 * s);
      lc.clip();
      lc.globalAlpha = 0.95 * alpha;
      const x = i ? 14 * s : 0;
      lc.fillText(text, x, y);
      // Wax builds up at the edges of each letter.
      lc.strokeStyle = WAX;
      lc.lineWidth = 1.2 * s;
      lc.globalAlpha = 0.5 * alpha;
      lc.strokeText(text, x, y);
      lc.restore();
      // He underlines the German once it is written.
      if (i === 0 && k >= 1 && p > per * 0.9) {
        const u = Math.min(1, (p - per * 0.9) / 0.15);
        const pts: [number, number][] = [];
        for (let j = 0; j <= 10 * u; j++) pts.push([-4 * s + (w + 10 * s) * (j / 10), y + 9 * s + Math.sin(j * 0.7) * 1.5 * s + j * 0.4 * s]);
        if (pts.length > 1) this.stroke(pts, 3.2 * s, 0.85);
      }
    });
    lc.restore();
  }
}
