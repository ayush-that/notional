// The planner's marks over the field seen from above: a grid, the reconnaissance frame, the objective, and a
// map symbol for everything that has been put down, with its state (filling, pressure, netted).
import * as THREE from 'three/webgpu';
import type { Layout } from '../world/layout';
import type { MissionDef } from '../sim/missions';
import type { Placed } from '../sim/night';
import { TOOLS } from '../sim/tools';

export interface OverlayState {
  camera: THREE.PerspectiveCamera;
  layout: Layout;
  mission: MissionDef;
  placed: Placed[];
  squads: { x: number; z: number; busy: boolean }[];
  dozer: { x: number; z: number };
  selected: Placed | null;
  hovered: Placed | null;
  ghost: { type: string; x: number; z: number; rot: number; ok: boolean } | null;
  cursor: { x: number; y: number } | null;
  /** Camera height above the ground, for sizing the symbols. */
  height: number;
}

const TYPE = '"Courier Prime", "Courier New", Courier, monospace';
const PAPER = '#e9e0c8';

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private v = new THREE.Vector3();
  private w = 0;
  private h = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0);
    return { w, h };
  }

  clear() {
    this.size();
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  private project(st: OverlayState, x: number, z: number, lift = 0): [number, number] {
    this.v.set(x, st.layout.heightAt(x, z) + lift, z).project(st.camera);
    return [(this.v.x * 0.5 + 0.5) * this.w, (1 - (this.v.y * 0.5 + 0.5)) * this.h];
  }

  draw(st: OverlayState) {
    const { w, h } = this.size();
    const c = this.ctx;
    c.clearRect(0, 0, w, h);
    const k = Math.max(0.6, Math.min(1.7, (150 / st.height) * (h / 900)));

    // Grid, fifty-metre squares.
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(233, 224, 200, 0.13)';
    c.fillStyle = 'rgba(233, 224, 200, 0.55)';
    c.font = `11px ${TYPE}`;
    for (let g = -200; g <= 200; g += 50) {
      const a = this.project(st, g, -200), b = this.project(st, g, 200);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      const d = this.project(st, -200, g), e = this.project(st, 200, g);
      c.beginPath(); c.moveTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.stroke();
      if (g % 100 === 0) {
        c.fillText('ABCDEFGH'[(g + 200) / 100], a[0] - 3, Math.max(14, a[1] - 4));
        c.fillText(String((g + 200) / 100 + 1), Math.max(4, d[0] + 4), d[1] + 4);
      }
    }

    // The objective and the camera's frame.
    for (const z of st.mission.layout.zones) {
      c.strokeStyle = 'rgba(226, 87, 76, 0.75)';
      c.setLineDash([8, 6]);
      c.lineWidth = 1.6;
      c.beginPath();
      for (let a = 0; a <= 64; a++) {
        const p = this.project(st, z.x + Math.cos((a / 64) * Math.PI * 2) * z.r, z.z + Math.sin((a / 64) * Math.PI * 2) * z.r, 1);
        if (a === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]);
      }
      c.stroke();
      c.setLineDash([]);
      const top = this.project(st, z.x, z.z - z.r, 2);
      c.fillStyle = 'rgba(240, 150, 140, 0.9)';
      c.fillText(z.name.toUpperCase(), top[0] - c.measureText(z.name.toUpperCase()).width / 2, top[1] - 6);
    }
    const ph = st.mission.layout.photo;
    c.strokeStyle = 'rgba(233, 224, 200, 0.6)';
    c.setLineDash([3, 5]);
    c.lineWidth = 1.4;
    c.beginPath();
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => this.project(st, ph.x + sx * ph.half, ph.z + sz * ph.half, 1));
    corners.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.closePath(); c.stroke();
    c.setLineDash([]);
    c.fillStyle = 'rgba(233, 224, 200, 0.75)';
    c.fillText('RECONNAISSANCE FRAME', corners[0][0] + 6, corners[0][1] + 14);

    // Squads and the bulldozer.
    for (const s of st.squads) {
      const p = this.project(st, s.x, s.z, 1.5);
      c.fillStyle = s.busy ? 'rgba(255, 255, 255, 0.95)' : 'rgba(233, 224, 200, 0.7)';
      for (const [dx, dy] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) c.fillRect(p[0] + dx * k - 1, p[1] + dy * k - 1, 2.2 * k, 2.2 * k);
    }
    {
      const p = this.project(st, st.dozer.x, st.dozer.z, 2);
      c.fillStyle = '#e6c34a'; c.strokeStyle = '#1c1a17'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(p[0], p[1] - 6 * k); c.lineTo(p[0] + 5 * k, p[1] + 5 * k); c.lineTo(p[0] - 5 * k, p[1] + 5 * k); c.closePath(); c.fill(); c.stroke();
    }

    // Everything put down.
    for (const p of st.placed) this.symbol(st, p.type, p.x, p.z, p.rot, k, p, p === st.selected, p === st.hovered);
    if (st.ghost) {
      c.globalAlpha = 0.8;
      this.symbol(st, st.ghost.type, st.ghost.x, st.ghost.z, st.ghost.rot, k, null, false, false, st.ghost.ok);
      c.globalAlpha = 1;
    }
    if (st.cursor) {
      const gx = (st.cursor.x - w / 2) / (w / 2), gz = (st.cursor.y - h / 2) / (h / 2);
      void gx; void gz;
    }
  }

  private symbol(st: OverlayState, type: string, x: number, z: number, rot: number, k: number, p: Placed | null, selected: boolean, hovered: boolean, ghostOk = true) {
    const c = this.ctx;
    const [sx, sy] = this.project(st, x, z, 1.5);
    const [fx, fy] = this.project(st, x + Math.sin(rot) * 2, z + Math.cos(rot) * 2, 1.5);
    const ang = Math.atan2(fy - sy, fx - sx);
    const stroke = ghostOk ? '#1c1a17' : '#a9302a';
    c.save();
    c.translate(sx, sy);
    // State ring, under the symbol.
    if (p && p.kind === 'decoy') {
      const r = 12 * k;
      c.lineWidth = 2.2 * k;
      if (p.status === 'ordered') {
        c.strokeStyle = 'rgba(233, 224, 200, 0.7)'; c.setLineDash([2 * k, 3 * k]);
        c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      } else if (p.status === 'inflating') {
        c.strokeStyle = 'rgba(233, 224, 200, 0.3)';
        c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = '#ffffff';
        c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + p.inflate * Math.PI * 2); c.stroke();
      } else {
        const col = p.found ? '#e2574c' : p.pressure >= 0.8 ? '#9ad68f' : p.pressure >= 0.6 ? '#e6b84a' : '#e2574c';
        c.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = col;
        c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.max(0.02, p.pressure) * Math.PI * 2); c.stroke();
      }
      if (p.netted) {
        c.strokeStyle = p.netOff ? '#e2574c' : '#7fb36a'; c.lineWidth = 1.4 * k; c.setLineDash([3 * k, 2.5 * k]);
        c.beginPath(); c.arc(0, 0, r + 3.5 * k, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      }
    }
    if (selected || hovered) {
      c.strokeStyle = selected ? '#ffffff' : 'rgba(255, 255, 255, 0.5)';
      c.lineWidth = selected ? 2 : 1.2;
      c.beginPath(); c.arc(0, 0, 17 * k, 0, Math.PI * 2); c.stroke();
    }
    c.rotate(ang);
    c.fillStyle = p ? PAPER : ghostOk ? 'rgba(154, 214, 143, 0.75)' : 'rgba(226, 87, 76, 0.75)';
    c.strokeStyle = stroke;
    c.lineWidth = 1.2;
    const box = (w: number, h: number, fill = true) => {
      c.beginPath(); c.rect((-w / 2) * k, (-h / 2) * k, w * k, h * k);
      if (fill) c.fill();
      c.stroke();
    };
    switch (type) {
      case 'sherman':
        box(14, 8);
        c.beginPath(); c.moveTo(2 * k, 0); c.lineTo(13 * k, 0); c.stroke();
        c.beginPath(); c.arc(0, 0, 2.6 * k, 0, Math.PI * 2); c.fillStyle = stroke; c.fill();
        break;
      case 'halftrack':
        c.beginPath(); c.moveTo(-7 * k, -3.5 * k); c.lineTo(4 * k, -3.5 * k); c.lineTo(7 * k, 0); c.lineTo(4 * k, 3.5 * k); c.lineTo(-7 * k, 3.5 * k); c.closePath(); c.fill(); c.stroke();
        break;
      case 'truck':
        box(13, 7);
        c.beginPath(); c.moveTo(3 * k, -3.5 * k); c.lineTo(3 * k, 3.5 * k); c.stroke();
        break;
      case 'soundtruck':
        box(13, 7);
        if (!p || p.active) {
          c.strokeStyle = '#ffffff'; c.lineWidth = 1.4;
          for (const r of [5, 8]) { c.beginPath(); c.arc(-2 * k, 0, r * k, -0.7, 0.7); c.stroke(); c.beginPath(); c.arc(-2 * k, 0, r * k, Math.PI - 0.7, Math.PI + 0.7); c.stroke(); }
        }
        break;
      case 'howitzer':
        c.beginPath(); c.arc(0, 0, 3.6 * k, 0, Math.PI * 2); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(0, 0); c.lineTo(10 * k, 0); c.moveTo(0, 0); c.lineTo(-7 * k, -3.5 * k); c.moveTo(0, 0); c.lineTo(-7 * k, 3.5 * k); c.stroke();
        break;
      case 'cub':
        c.beginPath(); c.moveTo(-7 * k, 0); c.lineTo(7 * k, 0); c.moveTo(1 * k, -8 * k); c.lineTo(1 * k, 8 * k); c.moveTo(-6 * k, -3 * k); c.lineTo(-6 * k, 3 * k); c.stroke();
        c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(-7 * k, 0); c.lineTo(7 * k, 0); c.moveTo(1 * k, -8 * k); c.lineTo(1 * k, 8 * k); c.stroke();
        break;
      case 'campfire':
        c.fillStyle = '#ff9a3c';
        c.beginPath(); c.arc(0, 0, 3.4 * k, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255, 190, 110, 0.7)';
        for (let a = 0; a < 8; a++) { c.beginPath(); c.moveTo(Math.cos(a * 0.785) * 5 * k, Math.sin(a * 0.785) * 5 * k); c.lineTo(Math.cos(a * 0.785) * 7.5 * k, Math.sin(a * 0.785) * 7.5 * k); c.stroke(); }
        break;
      case 'latrine':
        box(9, 5, false);
        c.beginPath(); c.moveTo(-4.5 * k, 0); c.lineTo(4.5 * k, 0); c.stroke();
        break;
      case 'laundry':
        c.beginPath(); c.moveTo(-6 * k, 0);
        for (let i = 1; i <= 6; i++) c.lineTo((-6 + i * 2) * k, (i % 2 ? -2 : 2) * k);
        c.stroke();
        break;
      case 'fuel':
        for (const [dx, dy] of [[-3, -2], [3, -2], [0, 3]]) { c.beginPath(); c.arc(dx * k, dy * k, 2.6 * k, 0, Math.PI * 2); c.fill(); c.stroke(); }
        break;
      default:
        box(8, 6);
    }
    c.restore();
    if (p && p.netOff) {
      c.fillStyle = '#e2574c'; c.font = `bold ${Math.round(13 * k)}px ${TYPE}`;
      c.fillText('!', sx + 9 * k, sy - 8 * k);
    }
    if (ghostOk && !p && st.ghost) {
      c.fillStyle = PAPER; c.font = `${Math.round(11 * k)}px ${TYPE}`;
      const name = TOOLS[st.ghost.type as keyof typeof TOOLS]?.short ?? '';
      c.fillText(name, sx + 16 * k, sy + 4 * k);
    }
  }
}
