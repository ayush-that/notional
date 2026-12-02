// The field map: a pencilled survey sheet of the mission area, drawn from the same layout the 3D world is
// built from, with the intelligence marked on it in red pencil.
import type { Layout } from '../world/layout';
import type { MissionDef } from '../sim/missions';
import { clockText } from './dom';

const HAND = 'Caveat, "Bradley Hand", "Segoe Print", "Marker Felt", cursive';
const TYPE = '"Courier Prime", "Courier New", Courier, monospace';

let fontTried = false;

export function drawFieldMap(canvas: HTMLCanvasElement, layout: Layout, mission: MissionDef) {
  // Draw again once the handwriting font has arrived, if it had not yet.
  if (!fontTried && document.fonts && !document.fonts.check(`700 22px ${HAND}`)) {
    fontTried = true;
    void Promise.all([document.fonts.load(`700 22px ${HAND}`), document.fonts.load(`10px ${TYPE}`)]).then(() => {
      if (canvas.isConnected) drawFieldMap(canvas, layout, mission);
    });
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 600, h = canvas.clientHeight || 500;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const span = 392;
  const s = Math.min(w, h) / span;
  const X = (x: number) => w / 2 + x * s;
  const Y = (z: number) => h / 2 + z * s;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#d9cead';
  ctx.fillRect(0, 0, w, h);
  // The sheet: grain of the paper and a soft tea stain where a mug stood on it.
  const tooth = document.createElement('canvas');
  tooth.width = tooth.height = 128;
  const tc = tooth.getContext('2d')!;
  const ti = tc.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) { const n = 128 + (Math.random() + Math.random() - 1) * 22; ti.data[i * 4] = ti.data[i * 4 + 1] = ti.data[i * 4 + 2] = n; ti.data[i * 4 + 3] = 255; }
  tc.putImageData(ti, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = ctx.createPattern(tooth, 'repeat')!;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  ctx.strokeStyle = 'rgba(140, 100, 50, 0.09)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(w * 0.84, h * 0.86, Math.min(w, h) * 0.07, 0.3, Math.PI * 1.85); ctx.stroke();

  // Grid: hundred-metre squares, lettered west to east and numbered north to south.
  ctx.strokeStyle = 'rgba(45, 74, 110, 0.28)';
  ctx.lineWidth = 0.7;
  ctx.font = `10px ${TYPE}`;
  ctx.fillStyle = 'rgba(45, 74, 110, 0.7)';
  for (let g = -200; g <= 200; g += 100) {
    ctx.beginPath(); ctx.moveTo(X(g), Y(-200)); ctx.lineTo(X(g), Y(200)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(-200), Y(g)); ctx.lineTo(X(200), Y(g)); ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    ctx.fillText('ABCD'[i], X(-150 + i * 100) - 3, Y(-200) + 11);
    ctx.fillText(String(i + 1), X(-200) + 3, Y(-150 + i * 100) + 3);
  }

  // Woods and trees.
  ctx.fillStyle = 'rgba(61, 90, 52, 0.5)';
  for (const t of layout.trees) {
    ctx.beginPath();
    ctx.arc(X(t.x), Y(t.z), (layout.forestAt(t.x, t.z) > 0.5 ? 4.2 : 2.6) * t.scale * Math.max(0.7, s * 1.1), 0, Math.PI * 2);
    ctx.fill();
  }

  // River.
  if (layout.river) {
    const pts = layout.river.pts;
    const path = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = '#6f8a94'; ctx.lineWidth = layout.river.half * 2 * s + 1.5; path(); ctx.stroke();
    ctx.strokeStyle = '#9db6be'; ctx.lineWidth = layout.river.half * 2 * s - 1; path(); ctx.stroke();
  }

  // Yards and the square.
  for (const y of layout.spec.yards ?? []) {
    ctx.save();
    ctx.translate(X(y.x), Y(y.z));
    ctx.rotate(-(y.rot ?? 0));
    ctx.fillStyle = y.kind === 'strip' ? 'rgba(120, 140, 80, 0.35)' : 'rgba(120, 108, 88, 0.3)';
    ctx.fillRect((-y.w / 2) * s, (-y.d / 2) * s, y.w * s, y.d * s);
    if (y.kind === 'strip') {
      ctx.strokeStyle = 'rgba(61, 90, 52, 0.7)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 0.8;
      ctx.strokeRect((-y.w / 2) * s, (-y.d / 2) * s, y.w * s, y.d * s);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Roads: a light fill between dark casings.
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const r of layout.roads) {
    const path = () => { ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); };
    ctx.strokeStyle = '#4a3f32'; ctx.lineWidth = r.half * 2 * s + 1.6; path(); ctx.stroke();
  }
  for (const r of layout.roads) {
    const path = () => { ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); };
    ctx.strokeStyle = '#efe7cf'; ctx.lineWidth = Math.max(1.2, r.half * 2 * s); path(); ctx.stroke();
  }

  // Rails.
  for (const r of layout.rails) {
    const path = () => { ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); };
    ctx.strokeStyle = '#2a251f'; ctx.lineWidth = 1.2; path(); ctx.stroke();
    ctx.lineWidth = 5; ctx.setLineDash([1, 4]); ctx.lineCap = 'butt'; path(); ctx.stroke();
    ctx.setLineDash([]); ctx.lineCap = 'round';
  }

  // Hedgerows: a dotted green line, like the tree symbols on a survey sheet.
  ctx.strokeStyle = '#35502f';
  ctx.lineWidth = Math.max(2.6, 3.2 * s * 1.1);
  ctx.setLineDash([0.6, 3.4]);
  for (const hdg of layout.hedges) {
    ctx.beginPath();
    hdg.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Buildings.
  ctx.fillStyle = '#2a251f';
  for (const b of layout.buildings) {
    ctx.save();
    ctx.translate(X(b.x), Y(b.z));
    ctx.rotate(-b.rot);
    ctx.fillRect((-b.w / 2) * s, (-b.d / 2) * s, b.w * s, b.d * s);
    ctx.restore();
  }

  // The area the camera will photograph.
  const ph = layout.spec.photo;
  ctx.strokeStyle = '#2d4a6e';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([7, 4]);
  ctx.strokeRect(X(ph.x - ph.half), Y(ph.z - ph.half), ph.half * 2 * s, ph.half * 2 * s);
  ctx.setLineDash([]);
  ctx.fillStyle = '#2d4a6e';
  ctx.font = `10px ${TYPE}`;
  ctx.fillText('RECONNAISSANCE FRAME', X(ph.x - ph.half) + 4, Y(ph.z - ph.half) - 4);

  // The objective, in red pencil.
  for (const z of layout.spec.zones) {
    ctx.strokeStyle = 'rgba(169, 48, 42, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let a = 0; a <= 6.5; a += 0.08) {
      const rr = z.r * s * (1 + 0.025 * Math.sin(a * 3 + 1) + 0.02 * Math.sin(a * 7));
      const px = X(z.x) + Math.cos(a - 1) * rr * 1.03, py = Y(z.z) + Math.sin(a - 1) * rr * 0.97;
      if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(169, 48, 42, 0.92)';
    ctx.font = `700 22px ${HAND}`;
    ctx.fillText(z.name, X(z.x) - ctx.measureText(z.name).width / 2, Y(z.z) - z.r * s - 6);
  }

  // Intelligence: where the patrol walks, and where the farmer crosses.
  const hz = mission.hazards;
  if (hz.patrol) {
    ctx.strokeStyle = '#7a1f1a';
    ctx.fillStyle = '#7a1f1a';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    hz.patrol.route.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.stroke();
    ctx.setLineDash([]);
    const a = hz.patrol.route[0], b = hz.patrol.route[1];
    arrowHead(ctx, X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), 7);
    ctx.font = `600 16px ${HAND}`;
    const text = `patrol ${hz.patrol.times.map((t) => clockText(t)).join(', ')}`;
    ctx.fillText(text, X(a[0]) + 8, Y(a[1]) - 8);
  }
  if (hz.farmer) {
    ctx.strokeStyle = '#2d4a6e';
    ctx.fillStyle = '#2d4a6e';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(X(hz.farmer.from[0]), Y(hz.farmer.from[1]));
    ctx.lineTo(X(hz.farmer.to[0]), Y(hz.farmer.to[1]));
    ctx.stroke();
    ctx.setLineDash([]);
    arrowHead(ctx, X(hz.farmer.from[0]), Y(hz.farmer.from[1]), X(hz.farmer.to[0]), Y(hz.farmer.to[1]), 7);
    ctx.font = `600 16px ${HAND}`;
    ctx.fillText(`farmer ${clockText(hz.farmer.at)}`, X(hz.farmer.from[0]) - 40, Y(hz.farmer.from[1]) - 8);
  }

  // The camp and where you start.
  const camp = layout.spec.camp, sp = layout.spec.spawn;
  ctx.fillStyle = '#2a251f';
  ctx.beginPath();
  ctx.moveTo(X(camp.x), Y(camp.z) - 7); ctx.lineTo(X(camp.x) + 7, Y(camp.z) + 5); ctx.lineTo(X(camp.x) - 7, Y(camp.z) + 5);
  ctx.closePath(); ctx.fill();
  ctx.font = `10px ${TYPE}`;
  ctx.fillText('CAMP', X(camp.x) + 10, Y(camp.z) + 4);
  ctx.beginPath(); ctx.arc(X(sp.x), Y(sp.z), 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillText('YOU', X(sp.x) + 6, Y(sp.z) + 12);

  // Fold creases: the sheet has lived in a map case.
  ctx.strokeStyle = 'rgba(255, 250, 235, 0.4)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(w / 2 + 0.6, 0); ctx.lineTo(w / 2 + 0.6, h); ctx.moveTo(0, h / 2 + 0.6); ctx.lineTo(w, h / 2 + 0.6); ctx.stroke();
  ctx.strokeStyle = 'rgba(70, 52, 28, 0.2)';
  ctx.beginPath(); ctx.moveTo(w / 2 - 0.6, 0); ctx.lineTo(w / 2 - 0.6, h); ctx.moveTo(0, h / 2 - 0.6); ctx.lineTo(w, h / 2 - 0.6); ctx.stroke();
  ctx.fillStyle = 'rgba(42, 37, 31, 0.7)';
  ctx.font = `9px ${TYPE}`;
  ctx.textAlign = 'right';
  ctx.fillText('Traced by S-2 from air cover · not to be taken forward', w - 10, h - 6);
  ctx.textAlign = 'left';

  // Compass and scale.
  const cx = w - 30, cy = 34;
  ctx.strokeStyle = '#2a251f'; ctx.fillStyle = '#2a251f'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, cy + 16); ctx.lineTo(cx, cy - 16); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - 20); ctx.lineTo(cx + 5, cy - 8); ctx.lineTo(cx - 5, cy - 8); ctx.closePath(); ctx.fill();
  ctx.font = `bold 11px ${TYPE}`;
  ctx.fillText('N', cx - 4, cy - 23);
  const bx = 16, by = h - 16, len = 200 * s;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + len, by); ctx.stroke();
  for (let i = 0; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(bx + (len / 2) * i, by - 5); ctx.lineTo(bx + (len / 2) * i, by); ctx.stroke();
    ctx.font = `10px ${TYPE}`;
    ctx.fillText(String(i * 100), bx + (len / 2) * i - 6, by - 8);
  }
  ctx.fillText('m', bx + len + 6, by);
}

function arrowHead(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, size: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a - 0.4) * size, y1 - Math.sin(a - 0.4) * size);
  ctx.lineTo(x1 - Math.cos(a + 0.4) * size, y1 - Math.sin(a + 0.4) * size);
  ctx.closePath();
  ctx.fill();
}
