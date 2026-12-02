// The interpreter's grease pencil: red wax circles and notes drawn on the photograph, one tell at a time.
import type { Tell } from './interpreter';
import type { PhotoResult } from './recon';

const HAND = '"Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
const RED = '#c9302a';

export class GreasePencil {
  private ctx: CanvasRenderingContext2D;
  private scale: number;

  constructor(private canvas: HTMLCanvasElement, private photo: PhotoResult) {
    this.ctx = canvas.getContext('2d')!;
    this.scale = canvas.width / 1536;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * @param progress  how far through the tells: 0..tells.length. A whole number has all the tells before it
   *                  finished; the fraction is how far the current one has been drawn.
   */
  draw(tells: Tell[], progress: number) {
    this.clear();
    tells.forEach((tell, i) => {
      const p = Math.max(0, Math.min(1, progress - i));
      if (p <= 0) return;
      const at = this.photo.project(tell.x, tell.z);
      if (!at) return;
      const r = Math.max(tell.radius, 8) / this.photo.metresPerPixel;
      this.circle(at[0], at[1], r, Math.min(1, p / 0.7), i);
      if (p > 0.55) this.label(tell.label, at[0], at[1], r, (p - 0.55) / 0.45, i);
    });
  }

  private circle(cx: number, cy: number, r: number, p: number, seed: number) {
    const ctx = this.ctx, s = this.scale;
    const a0 = -2.2 + seed * 0.83;
    const sweep = Math.PI * 2 * 1.08;
    const steps = Math.max(24, Math.round(r * 0.9));
    const point = (t: number, wob: number) => {
      const th = a0 + t * sweep;
      const rr = r * (1 + 0.05 * Math.sin(3 * th + seed) + 0.03 * Math.sin(7 * th + seed * 2) + 0.035 * t) + wob;
      return [cx + Math.cos(th) * rr * 1.04, cy + Math.sin(th) * rr * 0.96] as [number, number];
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [width, alpha, wob] of [[5.2, 0.85, 0], [2.2, 0.55, 1.6]] as [number, number, number][]) {
      ctx.strokeStyle = RED;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width * s;
      ctx.beginPath();
      for (let i = 0; i <= steps * p; i++) {
        const [x, y] = point(i / steps, wob * Math.sin(i * 1.7));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private label(text: string, cx: number, cy: number, r: number, p: number, seed: number) {
    const ctx = this.ctx, s = this.scale;
    const size = 50 * s;
    ctx.font = `${size}px ${HAND}`;
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    // Beside the circle, on whichever side has room.
    const right = cx + r + w + 40 * s < this.canvas.width;
    const lx = right ? cx + r + 26 * s : cx - r - 26 * s - w;
    const ly = cy + (seed % 2 ? -1 : 1) * (r * 0.7 + 20 * s);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(-0.045);
    ctx.globalAlpha = Math.min(1, p * 1.6) * 0.92;
    ctx.fillStyle = RED;
    ctx.fillText(text.slice(0, Math.ceil(text.length * Math.min(1, p * 1.3))), 0, 0);
    // The stroke under the note, as a hand underlines it.
    if (p > 0.7) {
      ctx.strokeStyle = RED;
      ctx.lineWidth = 2.2 * s;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(-2 * s, size * 0.52);
      ctx.lineTo(-2 * s + (w + 6 * s) * ((p - 0.7) / 0.3), size * 0.5 + 2 * s);
      ctx.stroke();
    }
    ctx.restore();
    // A leader from the circle to the note.
    ctx.globalAlpha = Math.min(1, p * 2) * 0.7;
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(right ? cx + r * 0.82 : cx - r * 0.82, cy + (seed % 2 ? -1 : 1) * r * 0.5);
    ctx.lineTo(right ? lx - 6 * s : lx + w + 6 * s, ly + 4 * s);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
