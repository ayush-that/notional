// Small helpers for building the paper side of the game.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export function add<T extends HTMLElement>(parent: T, ...kids: (Node | string | null | undefined | false)[]): T {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    parent.append(k);
  }
  return parent;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Types text into an element a character at a time. Resolves when the last character is down. */
export async function typeInto(node: HTMLElement, text: string, onKey?: (ch: string) => void, cps = 42): Promise<void> {
  node.textContent = '';
  const step = 1000 / cps;
  let next = performance.now();
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    node.textContent += ch;
    if (ch !== ' ' && onKey) onKey(ch);
    next += step * (ch === '.' || ch === ',' ? 3 : ch === ' ' ? 0.6 : 1);
    const wait = next - performance.now();
    if (wait > 0) await sleep(wait);
  }
}

/** 02:35 */
export function clockText(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** 5 h 03 m */
export function spanText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60), r = m % 60;
  return h > 0 ? `${h} h ${String(r).padStart(2, '0')} m` : `${r} min`;
}
