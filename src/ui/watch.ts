// The wristwatch: an American A-11 field watch, luminous, with a red triangle on the bezel where dawn falls.
// The hands show local time; the thin red hand sweeps once a game minute.
import { el, add, clockText, spanText } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export class Wristwatch {
  el: HTMLElement;
  private hour: SVGElement;
  private minute: SVGElement;
  private second: SVGElement;
  private note: HTMLElement;
  private dawnMark: SVGElement;

  constructor() {
    this.el = el('div', 'watch');
    const root = svg('svg', { viewBox: '0 0 200 220' });
    // Webbing strap.
    for (const y of [0, 178]) {
      root.append(svg('rect', { x: 72, y, width: 56, height: 42, rx: 3, fill: '#3a3e2a' }));
      root.append(svg('rect', { x: 72, y: y + 4, width: 56, height: 2, fill: '#2a2d1e' }));
      root.append(svg('rect', { x: 72, y: y + 34, width: 56, height: 2, fill: '#2a2d1e' }));
    }
    root.append(svg('rect', { x: 174, y: 91, width: 12, height: 18, rx: 2, fill: '#7d807c' }));
    root.append(svg('circle', { cx: 100, cy: 100, r: 76, fill: '#8b8e8a' }));
    root.append(svg('circle', { cx: 100, cy: 100, r: 72, fill: '#5c5f5c' }));
    root.append(svg('circle', { cx: 100, cy: 100, r: 65, fill: '#121411' }));
    // Minute track and hour numerals, luminous.
    const lume = svg('g', { class: 'lume' });
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const r0 = i % 5 === 0 ? 57 : 60;
      lume.append(svg('line', {
        x1: 100 + Math.sin(a) * r0, y1: 100 - Math.cos(a) * r0, x2: 100 + Math.sin(a) * 62.5, y2: 100 - Math.cos(a) * 62.5,
        stroke: '#d6e4c4', 'stroke-width': i % 5 === 0 ? 2 : 0.8, opacity: i % 5 === 0 ? 1 : 0.6,
      }));
    }
    for (let h = 1; h <= 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      const t = svg('text', { x: 100 + Math.sin(a) * 45, y: 100 - Math.cos(a) * 45 + 5, 'text-anchor': 'middle', 'font-size': 15, 'font-family': 'Courier New, monospace', 'font-weight': 'bold', fill: '#d6e4c4' });
      t.textContent = String(h);
      lume.append(t);
    }
    root.append(lume);
    // The dawn mark on the bezel.
    this.dawnMark = svg('path', { d: 'M100 30 l6 11 h-12 z', fill: '#c8422f', stroke: '#121411', 'stroke-width': 0.6 });
    root.append(this.dawnMark);
    // Hands.
    const hands = svg('g', { class: 'lume' });
    this.hour = svg('line', { x1: 100, y1: 108, x2: 100, y2: 64, stroke: '#d6e4c4', 'stroke-width': 5, 'stroke-linecap': 'round' });
    this.minute = svg('line', { x1: 100, y1: 110, x2: 100, y2: 46, stroke: '#d6e4c4', 'stroke-width': 3.4, 'stroke-linecap': 'round' });
    this.second = svg('line', { x1: 100, y1: 116, x2: 100, y2: 40, stroke: '#c8422f', 'stroke-width': 1.2, 'stroke-linecap': 'round' });
    hands.append(this.hour, this.minute);
    root.append(hands, this.second);
    root.append(svg('circle', { cx: 100, cy: 100, r: 4, fill: '#8b8e8a' }));
    // Glass.
    root.append(svg('ellipse', { cx: 82, cy: 74, rx: 46, ry: 30, fill: '#ffffff', opacity: 0.05, transform: 'rotate(-24 82 74)' }));
    this.note = el('div', 'watch-note');
    add(this.el, root, this.note);
  }

  /**
   * @param minutes  local time, minutes after midnight
   * @param dawn     local time of the recon flight
   * @param showNote  whether to print the time and the wait under the watch
   */
  set(minutes: number, dawn: number, showNote = true) {
    const m = ((minutes % 720) + 720) % 720;
    this.hour.setAttribute('transform', `rotate(${(m / 720) * 360} 100 100)`);
    this.minute.setAttribute('transform', `rotate(${((m % 60) / 60) * 360} 100 100)`);
    // The sweep hand makes one turn a game hour, so a glance says how fast the night is going.
    this.second.setAttribute('transform', `rotate(${((minutes % 60) / 60) * 360} 100 100)`);
    this.dawnMark.setAttribute('transform', `rotate(${(((dawn % 720) + 720) % 720 / 720) * 360} 100 100)`);
    this.note.textContent = showNote ? `${clockText(minutes)} · plane in ${spanText(dawn - minutes)}` : '';
  }
}
