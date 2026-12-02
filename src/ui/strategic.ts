// The staff map: Normandy and Brittany in August 1944, with the German and Allied formations on it and the
// night's result worked out in arrows. The coast and rivers are hand-placed coordinates, enough to be
// recognised; the point is the story the arrows tell.
import type { MissionDef } from '../sim/missions';
import type { Interpretation } from '../photo/interpreter';
import { INTERPRETER } from '../sim/interpreter.config';

type LL = [number, number];

// Coast, anticlockwise from La Rochelle round the Cotentin to Calais. The closing edges lie off the sheet.
const COAST: LL[] = [
  [-1.2, 45.7], [-1.18, 46.16], [-1.25, 46.35], [-1.35, 46.7], [-1.55, 47.0], [-1.9, 47.15], [-2.15, 47.22],
  [-2.5, 47.28], [-2.85, 47.35], [-3.1, 47.45], [-3.12, 47.55], [-3.25, 47.65], [-3.37, 47.74],
  [-3.6, 47.75], [-3.9, 47.85], [-4.1, 47.8], [-4.37, 47.8], [-4.5, 47.95], [-4.72, 48.04],
  [-4.55, 48.15], [-4.6, 48.25], [-4.45, 48.35], [-4.75, 48.36], [-4.6, 48.5], [-4.4, 48.6], [-4.2, 48.68],
  [-4.06, 48.66], [-3.98, 48.72], [-3.7, 48.78], [-3.44, 48.82], [-3.2, 48.8], [-3.04, 48.78],
  [-3.0, 48.65], [-2.75, 48.53], [-2.55, 48.6], [-2.32, 48.68], [-2.2, 48.6], [-2.02, 48.65],
  [-1.85, 48.68], [-1.6, 48.65], [-1.51, 48.64], [-1.6, 48.8], [-1.62, 48.86], [-1.7, 49.05], [-1.72, 49.3],
  [-1.8, 49.38], [-1.88, 49.52], [-1.95, 49.72], [-1.8, 49.68], [-1.62, 49.65], [-1.3, 49.68], [-1.26, 49.6],
  [-1.27, 49.4], [-1.22, 49.3], [-1.15, 49.35], [-1.0, 49.36], [-0.88, 49.37], [-0.7, 49.34], [-0.55, 49.34],
  [-0.4, 49.34], [-0.25, 49.29], [-0.1, 49.33], [0.05, 49.4], [0.12, 49.5], [0.2, 49.6], [0.2, 49.76],
  [0.5, 49.78], [0.8, 49.85], [1.08, 49.93], [1.37, 50.06], [1.6, 50.2], [1.75, 50.5], [1.6, 50.72],
  [1.8, 50.9], [1.85, 50.98], [2.3, 51.05], [2.9, 51.1], [2.9, 45.7],
];
const ISLANDS: [number, number, number, number][] = [
  [-2.05, 49.21, 0.1, 0.055], // Jersey
  [-2.55, 49.46, 0.07, 0.04], // Guernsey
  [-2.2, 49.7, 0.035, 0.02], // Alderney
  [-3.2, 47.33, 0.07, 0.035], // Belle-Ile
  [-1.45, 46.2, 0.12, 0.05], // Oléron
];
const RIVERS: LL[][] = [
  [[0.13, 49.44], [0.45, 49.43], [0.8, 49.44], [1.1, 49.44], [1.4, 49.32], [1.75, 49.05], [2.1, 48.95], [2.6, 48.75]], // Seine
  [[-0.25, 49.29], [-0.35, 49.15], [-0.3, 48.9], [-0.1, 48.75], [0.1, 48.6], [0.3, 48.45]], // Orne
  [[-1.18, 49.36], [-1.05, 49.2], [-0.98, 49.05], [-1.0, 48.92], [-0.85, 48.78], [-0.8, 48.65], [-0.75, 48.5]], // Vire
  [[-2.15, 47.25], [-1.8, 47.25], [-1.55, 47.22], [-1.2, 47.4], [-0.8, 47.45], [-0.55, 47.45], [-0.3, 47.55], [0.1, 47.4], [0.7, 47.39], [1.2, 47.5]], // Loire
  [[-2.4, 47.55], [-2.0, 47.7], [-1.75, 47.95], [-1.68, 48.11], [-1.6, 48.3], [-1.5, 48.45]], // Vilaine
  [[-2.02, 48.65], [-1.95, 48.5], [-1.8, 48.4], [-1.7, 48.3]], // Rance
];
const TOWNS: [string, number, number][] = [
  ['Cherbourg', -1.62, 49.65], ['Caen', -0.37, 49.18], ['Saint-Lô', -1.09, 49.12], ['Vire', -0.88, 48.84],
  ['Avranches', -1.36, 48.68], ['Mortain', -0.94, 48.65], ['Falaise', -0.19, 48.89], ['Argentan', -0.02, 48.74],
  ['Alençon', 0.09, 48.43], ['Le Mans', 0.2, 48.0], ['Chartres', 1.49, 48.45], ['Évreux', 1.15, 49.02],
  ['Rouen', 1.1, 49.44], ['Dieppe', 1.08, 49.92], ['Le Havre', 0.11, 49.49], ['Vannes', -2.76, 47.66],
  ['Rennes', -1.68, 48.11], ['Saint-Malo', -2.02, 48.65], ['Saint-Brieuc', -2.76, 48.52], ['Brest', -4.49, 48.39],
  ['Quimper', -4.1, 48.0], ['Lorient', -3.37, 47.74], ['Saint-Nazaire', -2.21, 47.27], ['Nantes', -1.55, 47.22],
  ['Dinan', -2.05, 48.45], ['Angers', -0.55, 47.47], ['Tours', 0.68, 47.39], ['Laval', -0.77, 48.07],
  ['Granville', -1.6, 48.84], ['Lisieux', 0.23, 49.15], ['Vernon', 1.49, 49.09],
];
// Formations that are simply part of the picture. kind: a armour, i infantry, p parachute.
const GERMAN: [string, number, number, 'a' | 'i' | 'p'][] = [
  ['21. Pz', -0.22, 49.0, 'a'], ['12. SS', -0.12, 49.3, 'a'], ['2. Pz', -0.8, 48.98, 'a'], ['116. Pz', -1.1, 48.78, 'a'],
  ['17. SS', -3.0, 47.8, 'a'], ['5. FJ', -1.9, 48.2, 'p'], ['3. FJ', -1.55, 48.52, 'p'], ['2. FJ', -4.3, 48.45, 'p'],
  ['9. Pz', -1.3, 48.12, 'a'], ['84. AK', -2.25, 48.42, 'i'],
];
const ALLIED: [string, number, number, 'a' | 'i'][] = [
  ['1st Army', -0.6, 48.85, 'i'], ['3rd Army', 0.05, 48.5, 'i'], ['2nd Arm', -1.35, 48.88, 'a'], ['4th Arm', -2.1, 47.85, 'a'],
  ['29th', -0.55, 49.12, 'i'], ['30th', -0.5, 48.42, 'i'], ['2nd Fr. Arm', 0.25, 48.95, 'a'], ['2nd Br. Army', -0.55, 49.42, 'i'],
  ['1st Cdn', 0.05, 49.25, 'i'], ['6th Arm', -3.4, 48.3, 'a'], ['83rd', -1.95, 48.75, 'i'],
];

const TYPE = '"Courier Prime", "Courier New", Courier, monospace';
const HAND = 'Caveat, "Bradley Hand", "Segoe Print", "Marker Felt", cursive';
const STENCIL = '"Stardos Stencil", Impact, "Arial Narrow Bold", sans-serif';

/** A sheet of map paper: warm stock with fibre and the odd foxing spot, made once and reused. */
let paperTile: HTMLCanvasElement | null = null;
function paper(): HTMLCanvasElement {
  if (paperTile) return paperTile;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const n = (Math.random() + Math.random() - 1) * 14;
    img.data[i * 4] = 128 + n; img.data[i * 4 + 1] = 128 + n; img.data[i * 4 + 2] = 128 + n; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 40; k++) {
    g.strokeStyle = `rgba(90,70,40,${0.05 + Math.random() * 0.06})`;
    g.lineWidth = 0.6;
    const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * Math.PI;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); g.stroke();
  }
  paperTile = c;
  return c;
}

export class StrategicMap {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private k = 1;
  /** When the German unit starts to move, and when the verdict is written. */
  readonly moveAt = 6.8;
  readonly verdictAt = 10.4;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private cx = -1.6;
  private cy = 48.6;
  private kFull = 1;
  private kZoom = 1;
  private focus: { lon: number; lat: number } = { lon: -1.6, lat: 48.6 };

  private X(lon: number): number { return this.w * 0.5 + (lon - this.cx) * this.k * 0.656; }
  private Y(lat: number): number { return this.h * 0.5 - (lat - this.cy) * this.k; }

  private resize(mission: MissionDef) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      // The whole theatre: 7.4 degrees of longitude by 5 of latitude.
      this.kFull = Math.min((w * 0.94) / (7.4 * 0.656), (h * 0.9) / 5.0);
    }
    // And the stretch of country this mission is fought over.
    const st = mission.strategic;
    const pts = [st.german, st.phantom, st.real, st.allied];
    const lon0 = Math.min(...pts.map((p) => p[0])), lon1 = Math.max(...pts.map((p) => p[0]));
    const lat0 = Math.min(...pts.map((p) => p[1])), lat1 = Math.max(...pts.map((p) => p[1]));
    this.focus = { lon: (lon0 + lon1) / 2, lat: (lat0 + lat1) / 2 - 0.04 };
    this.kZoom = Math.min((w * 0.62) / ((lon1 - lon0 + 0.5) * 0.656), (h * 0.6) / (lat1 - lat0 + 0.35));
  }

  private drawBase(c: CanvasRenderingContext2D) {
    const { w, h } = this;
    // Sea: a cool wash with fine engraved ruling.
    const sea = '#b7c3be';
    c.fillStyle = sea;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(60, 84, 92, 0.16)';
    c.lineWidth = 0.7;
    for (let y = 3; y < h; y += 5) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    const land = () => {
      c.beginPath();
      this.smooth(c, COAST, true);
      for (const [lon, lat, rx, ry] of ISLANDS) {
        c.moveTo(this.X(lon) + rx * this.k * 0.656, this.Y(lat));
        c.ellipse(this.X(lon), this.Y(lat), rx * this.k * 0.656, ry * this.k, 0, 0, Math.PI * 2);
      }
    };
    c.lineJoin = 'round';
    // Water-lining: the coast echoed out to sea in fading rings, as on a printed staff map.
    for (let i = 7; i >= 1; i--) {
      land(); c.strokeStyle = `rgba(52, 76, 86, ${0.32 - i * 0.035})`; c.lineWidth = i * 7; c.stroke();
      land(); c.strokeStyle = sea; c.lineWidth = i * 7 - 1.4; c.stroke();
    }
    land(); c.fillStyle = '#ddd1b2'; c.fill();
    land(); c.strokeStyle = '#3a3428'; c.lineWidth = 1.6; c.stroke();
    // Graticule.
    c.strokeStyle = 'rgba(45, 74, 110, 0.18)'; c.lineWidth = 0.7;
    for (let lon = -5; lon <= 2; lon++) { c.beginPath(); c.moveTo(this.X(lon), 0); c.lineTo(this.X(lon), h); c.stroke(); }
    for (let lat = 46; lat <= 51; lat++) { c.beginPath(); c.moveTo(0, this.Y(lat)); c.lineTo(w, this.Y(lat)); c.stroke(); }
    // Rivers.
    c.strokeStyle = '#6f8a94'; c.lineWidth = 1.8; c.lineCap = 'round';
    for (const r of RIVERS) {
      c.beginPath();
      this.smooth(c, r);
      c.stroke();
    }
    c.fillStyle = '#6f8a94'; c.font = `italic 11px ${TYPE}`;
    c.fillText('Seine', this.X(0.55), this.Y(49.5)); c.fillText('Loire', this.X(-1.05), this.Y(47.52)); c.fillText('Vire', this.X(-0.8), this.Y(48.72));
    // Towns.
    c.font = `11px ${TYPE}`;
    for (const [name, lon, lat] of TOWNS) {
      c.fillStyle = '#2a251f';
      c.beginPath(); c.arc(this.X(lon), this.Y(lat), 2.2, 0, Math.PI * 2); c.fill();
      c.fillText(name, this.X(lon) + 5, this.Y(lat) + 4);
    }
    // Formations, small, with their labels placed clear of one another.
    this.labelRects = [];
    for (const [name, lon, lat, kind] of GERMAN) this.unit(c, name, this.X(lon), this.Y(lat), kind, '#a8382f', 0.9);
    for (const [name, lon, lat, kind] of ALLIED) this.unit(c, name, this.X(lon), this.Y(lat), kind, '#3a6591', 0.9);
    // Paper over everything: the tooth of the sheet and a soft darkening towards the edges.
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.5;
    c.fillStyle = c.createPattern(paper(), 'repeat')!;
    c.fillRect(0, 0, w, h);
    c.restore();
    const edge = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.max(w, h) * 0.75);
    edge.addColorStop(0, 'rgba(80,60,30,0)');
    edge.addColorStop(1, 'rgba(80,60,30,0.28)');
    c.fillStyle = edge;
    c.fillRect(0, 0, w, h);
    // Fold lines: the sheet has been folded in four to fit a map case.
    c.strokeStyle = 'rgba(255,250,235,0.35)'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(w / 2 + 0.5, 0); c.lineTo(w / 2 + 0.5, h); c.moveTo(0, h / 2 + 0.5); c.lineTo(w, h / 2 + 0.5); c.stroke();
    c.strokeStyle = 'rgba(60,45,25,0.18)';
    c.beginPath(); c.moveTo(w / 2 - 0.8, 0); c.lineTo(w / 2 - 0.8, h); c.moveTo(0, h / 2 - 0.8); c.lineTo(w, h / 2 - 0.8); c.stroke();
    // Title cartouche.
    c.fillStyle = 'rgba(226, 216, 190, 0.92)';
    c.fillRect(18, 16, 380, 66);
    c.strokeStyle = '#2a251f'; c.lineWidth = 1.6; c.strokeRect(18, 16, 380, 66);
    c.lineWidth = 0.7; c.strokeRect(22, 20, 372, 58);
    c.fillStyle = '#2a251f';
    c.font = `bold 23px ${STENCIL}`;
    c.fillText('NORMANDY AND BRITTANY', 32, 46);
    c.font = `12px ${TYPE}`;
    c.fillText('Situation map · German and Allied dispositions', 32, 64);
    c.fillText('August 1944 · SECRET', 32, 76);
    // Scale: 100 km, or 20 when the map has closed in.
    const km = ((this.k > 500 ? 20 : 100) / 111.2) * this.k;
    c.lineWidth = 1.5; c.strokeStyle = '#2a251f';
    c.beginPath(); c.moveTo(w - 40 - km, h - 26); c.lineTo(w - 40, h - 26); c.stroke();
    c.fillText(this.k > 500 ? '20 km' : '100 km', w - 40 - km / 2 - 16, h - 32);
  }

  private labelRects: [number, number, number, number][] = [];

  /** A smooth line through the points, the way a draughtsman inks a coast. */
  private smooth(c: CanvasRenderingContext2D, pts: LL[], close = false) {
    const P = pts.map(([lon, lat]) => [this.X(lon), this.Y(lat)]);
    c.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) {
      const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
      c.quadraticCurveTo(P[i][0], P[i][1], mx, my);
    }
    c.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    if (close) c.closePath();
  }

  private unit(c: CanvasRenderingContext2D, name: string, x: number, y: number, kind: 'a' | 'i' | 'p', color: string, alpha: number, big = false) {
    const s = big ? 1.7 : 0.82;
    const w = 26 * s, h = 17 * s;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color; c.strokeStyle = '#efe7cf'; c.lineWidth = 1.2;
    c.fillRect(x - w / 2, y - h / 2, w, h);
    c.strokeRect(x - w / 2, y - h / 2, w, h);
    c.strokeStyle = '#efe7cf'; c.lineWidth = 1.3;
    if (kind === 'a') { c.beginPath(); c.ellipse(x, y, w * 0.32, h * 0.3, 0, 0, Math.PI * 2); c.stroke(); }
    else {
      c.beginPath(); c.moveTo(x - w / 2, y - h / 2); c.lineTo(x + w / 2, y + h / 2); c.moveTo(x + w / 2, y - h / 2); c.lineTo(x - w / 2, y + h / 2); c.stroke();
      if (kind === 'p') { c.beginPath(); c.moveTo(x - w / 2, y - h / 2 + 3 * s); c.lineTo(x + w / 2, y - h / 2 + 3 * s); c.stroke(); }
    }
    c.fillStyle = '#2a251f'; c.font = `${big ? 13 : 10}px ${TYPE}`;
    c.textAlign = 'left';
    const tw = c.measureText(name).width;
    // Try the four sides of the counter and keep the first label box that is clear of the others.
    const boxes: [number, number, number, number][] = [
      [x + w / 2 + 3, y - 6, tw, 11], [x - w / 2 - 3 - tw, y - 6, tw, 11], [x - tw / 2, y + h / 2 + 2, tw, 11], [x - tw / 2, y - h / 2 - 12, tw, 11],
    ];
    const hit = (b: [number, number, number, number]) => this.labelRects.some((r) => b[0] < r[0] + r[2] + 2 && b[0] + b[2] + 2 > r[0] && b[1] < r[1] + r[3] + 1 && b[1] + b[3] + 1 > r[1]);
    const box = boxes.find((b) => !hit(b)) ?? boxes[0];
    this.labelRects.push(box);
    c.fillText(name, box[0], box[1] + 9);
    c.restore();
  }

  /** A staff officer's arrow in coloured pencil: a sweeping curve that grows from its tail, with a broad head. */
  private arrow(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, p: number, width: number, dash: number[] = []) {
    if (p <= 0) return;
    width *= 1.7;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const bend = 0.16;
    const mx = (x0 + x1) / 2 + (y1 - y0) * bend, my = (y0 + y1) / 2 - (x1 - x0) * bend;
    const at = (t: number): [number, number] => [(1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1];
    const head = Math.max(16, width * 3.4);
    const tEnd = p * Math.max(0, 1 - (head * 0.55) / Math.max(len, 1));
    c.save();
    c.strokeStyle = color; c.fillStyle = color; c.lineCap = 'round'; c.lineJoin = 'round';
    c.setLineDash(dash);
    // Two passes of the pencil, one a little off the other, so the line has body.
    for (const [off, alpha, wmul] of [[0, 0.9, 1], [1.1, 0.45, 0.6]] as [number, number, number][]) {
      c.globalAlpha = alpha;
      c.lineWidth = width * wmul;
      c.beginPath();
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * tEnd;
        const [x, y] = at(t);
        const taper = 0.55 + 0.45 * Math.min(1, t * 4);
        if (i === 0) c.moveTo(x + off, y + off); else { c.lineWidth = width * wmul * taper; c.lineTo(x + off, y + off); }
      }
      c.stroke();
    }
    c.setLineDash([]);
    c.globalAlpha = 0.92;
    const [xe, ye] = at(p);
    const [xb, yb] = at(Math.max(0, p - 0.02));
    const a = Math.atan2(ye - yb, xe - xb);
    c.beginPath();
    c.moveTo(xe + Math.cos(a) * 2, ye + Math.sin(a) * 2);
    c.lineTo(xe - Math.cos(a - 0.42) * head, ye - Math.sin(a - 0.42) * head);
    c.lineTo(xe - Math.cos(a) * head * 0.62, ye - Math.sin(a) * head * 0.62);
    c.lineTo(xe - Math.cos(a + 0.42) * head, ye - Math.sin(a + 0.42) * head);
    c.closePath(); c.fill();
    c.restore();
  }

  /**
   * @param t  seconds since the map came up
   * @returns  true once the German unit has arrived and the verdict can be shown
   */
  draw(mission: MissionDef, result: Interpretation, t: number): boolean {
    this.resize(mission);
    const dpr = this.canvas.width / this.w;
    const c = this.ctx;
    const ease = (v: number) => { const k = Math.max(0, Math.min(1, v)); return k * k * (3 - 2 * k); };
    // Open on the whole theatre, then close in on the country this mission is about.
    const z = ease((t - 1.4) / 2.4);
    this.cx = -1.6 + (this.focus.lon + 1.6) * z;
    this.cy = 48.6 + (this.focus.lat - 48.6) * z;
    this.k = this.kFull * Math.pow(this.kZoom / this.kFull, z);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = Math.min(1, t / 0.8);
    this.drawBase(c);
    c.globalAlpha = 1;
    const st = mission.strategic;
    const believed = result.deception * 100 >= INTERPRETER.score.pass;
    const ax = this.X(st.allied[0]), ay = this.Y(st.allied[1]);
    const rx = this.X(st.real[0]), ry = this.Y(st.real[1]);
    const px = this.X(st.phantom[0]), py = this.Y(st.phantom[1]);
    const gx = this.X(st.german[0]), gy = this.Y(st.german[1]);

    // The real blow.
    const pa = ease((t - 4.0) / 2.0);
    this.arrow(c, ax, ay, rx, ry, '#2f5f93', pa, 5);
    if (pa > 0.9) {
      c.font = `600 20px ${HAND}`; c.fillStyle = '#2f5f93';
      c.fillText(`${st.alliedName} attacks`, ax - 20, ay - 22);
    }
    // The lie.
    const pp = ease((t - 5.4) / 1.2);
    if (pp > 0) {
      c.save();
      c.globalAlpha = pp * (0.65 + 0.35 * Math.sin(t * 3.2));
      c.strokeStyle = '#a9302a'; c.lineWidth = 2.4; c.setLineDash([6, 5]);
      c.beginPath(); c.arc(px, py, 26, 0, Math.PI * 2); c.stroke();
      c.restore();
      c.font = `bold 20px ${TYPE}`; c.fillStyle = '#a9302a'; c.textAlign = 'center';
      c.fillText('?', px, py + 7);
      c.textAlign = 'left';
      c.font = `600 21px ${HAND}`;
      c.fillText('what they were led to expect', px + 34, py - 22);
    }
    // The German answer.
    const pm = ease((t - this.moveAt) / 2.8);
    const tx = believed ? px : rx, ty = believed ? py : ry;
    this.arrow(c, gx, gy, tx, ty, '#a9302a', pm, 4.5, believed ? [] : [10, 6]);
    const ux = gx + (tx - gx) * pm, uy = gy + (ty - gy) * pm;
    this.unit(c, mission.enemy.short, ux, uy, mission.enemy.unit.includes('Fallschirm') ? 'p' : mission.enemy.unit.includes('Panzer') ? 'a' : 'i', '#a8382f', 1, true);
    return t >= this.verdictAt;
  }
}
