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
    const defs = svg('defs', {});
    const grad = (id: string, stops: [number, string][], radial = false, attrs: Record<string, string | number> = {}) => {
      const g = svg(radial ? 'radialGradient' : 'linearGradient', { id, ...attrs });
      for (const [o, c] of stops) g.append(svg('stop', { offset: o, 'stop-color': c }));
      defs.append(g);
    };
    grad('wcase', [[0, '#e1e3df'], [0.45, '#8f928d'], [1, '#4b4e4b']], false, { x1: 0, y1: 0, x2: 1, y2: 1 });
    grad('wdial', [[0, '#22251f'], [1, '#0b0c0a']], true, { cx: 0.45, cy: 0.4, r: 0.65 });
    grad('wstrap', [[0, '#2f3322'], [0.5, '#474c33'], [1, '#2f3322']], false, { x1: 0, y1: 0, x2: 1, y2: 0 });
    root.append(defs);
    // Webbing strap, with its weave, stitching and the holes worn by the buckle.
    for (const y of [0, 172]) {
      root.append(svg('rect', { x: 71, y, width: 58, height: 48, rx: 3, fill: 'url(#wstrap)' }));
      for (let k = 0; k < 12; k++) root.append(svg('line', { x1: 71, y1: y + 2 + k * 4, x2: 129, y2: y + 2 + k * 4, stroke: '#23261a', 'stroke-width': 0.6, opacity: 0.6 }));
      root.append(svg('line', { x1: 75, y1: y, x2: 75, y2: y + 48, stroke: '#6b6f4f', 'stroke-width': 0.8, 'stroke-dasharray': '2 2' }));
      root.append(svg('line', { x1: 125, y1: y, x2: 125, y2: y + 48, stroke: '#6b6f4f', 'stroke-width': 0.8, 'stroke-dasharray': '2 2' }));
    }
    for (const y of [190, 204]) root.append(svg('ellipse', { cx: 100, cy: y, rx: 2.6, ry: 2, fill: '#15170f' }));
    // Lugs and the winding crown.
    for (const [x, y] of [[66, 38], [122, 38], [66, 150], [122, 150]]) root.append(svg('rect', { x, y, width: 12, height: 12, rx: 3, fill: 'url(#wcase)' }));
    root.append(svg('rect', { x: 174, y: 91, width: 13, height: 18, rx: 2.5, fill: 'url(#wcase)' }));
    for (let k = 0; k < 5; k++) root.append(svg('line', { x1: 177 + k * 2.2, y1: 92, x2: 177 + k * 2.2, y2: 108, stroke: '#3c3e3c', 'stroke-width': 0.7 }));
    root.append(svg('circle', { cx: 100, cy: 100, r: 77, fill: 'url(#wcase)' }));
    root.append(svg('circle', { cx: 100, cy: 100, r: 72.5, fill: '#5c5f5c' }));
    // Bezel knurling.
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      root.append(svg('line', { x1: 100 + Math.sin(a) * 76, y1: 100 - Math.cos(a) * 76, x2: 100 + Math.sin(a) * 73, y2: 100 - Math.cos(a) * 73, stroke: '#3f423f', 'stroke-width': 1 }));
    }
    root.append(svg('circle', { cx: 100, cy: 100, r: 66, fill: 'url(#wdial)', stroke: '#2e302d', 'stroke-width': 1.5 }));
    // The inner 24-hour track, small and red, as on the service dial.
    for (let hh = 13; hh <= 24; hh++) {
      const a = ((hh - 12) / 12) * Math.PI * 2;
      const t = svg('text', { x: 100 + Math.sin(a) * 31, y: 100 - Math.cos(a) * 31 + 2.6, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Courier Prime, Courier New, monospace', fill: '#b5483a' });
      t.textContent = String(hh);
      root.append(t);
    }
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
    // Glass: a soft reflection of the sky and a hard little highlight.
    root.append(svg('ellipse', { cx: 82, cy: 72, rx: 46, ry: 28, fill: '#ffffff', opacity: 0.07, transform: 'rotate(-28 82 72)' }));
    root.append(svg('path', { d: 'M52 78 A50 50 0 0 1 96 46', stroke: '#ffffff', 'stroke-width': 2.2, fill: 'none', opacity: 0.16, 'stroke-linecap': 'round' }));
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
