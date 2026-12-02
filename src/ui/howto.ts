// How to play, in pictures: six real screenshots from the game, one short sentence each, then the keys.
// Arrow keys or clicks move through it; Esc skips. Shown once before the first mission, and from the title.
import './howto.css';
import { el, add } from './dom';

const SEEN = 'notional.howto.seen';

interface Step { img?: string; text: string; keys?: [string, string][] }

const STEPS: Step[] = [
  { img: '1-place', text: 'Put fake rubber tanks in the field.', keys: [['Click', 'put a tank down']] },
  { img: '2-pump', text: 'If a tank goes floppy, walk up and pump it.', keys: [['E', 'pump']] },
  { img: '3-tracks', text: 'Real tanks leave tracks. The bulldozer makes them.', keys: [['B', 'send the bulldozer']] },
  { img: '4-camp', text: 'Add campfires and laundry so it looks lived in.', keys: [['2', 'campfire'], ['4', 'laundry']] },
  { img: '5-plane', text: 'At dawn a German plane takes a photo.', keys: [['Hold Enter', 'when you are done']] },
  { img: '6-analyst', text: 'He circles every fake he spots. Fool him to win.' },
  { text: 'The keys' },
];

const KEYS: [string[], string][] = [
  [['Mouse'], 'look around'],
  [['W', 'A', 'S', 'D'], 'walk'],
  [['Click'], 'put down'],
  [['1', '–', '5'], 'pick a tool'],
  [['R'], 'turn it'],
  [['E'], 'pump a tank'],
  [['B'], 'bulldozer tracks'],
  [['Tab'], 'map from above'],
  [['Hold T'], 'speed up the night'],
  [['Hold Enter'], 'finish the night'],
  [['H'], 'this help'],
];

export function howToSeen(): boolean {
  try { return localStorage.getItem(SEEN) === '1'; } catch { return false; }
}

export interface HowToOptions {
  /** True the first time, before the first mission: the last button says "Start". */
  first: boolean;
  onClose(): void;
  onLesson?: () => void;
  onAllKeys?: () => void;
}

/** Fills `host` (a full-screen overlay that shows with the class "on") with the picture guide. */
export function showHowTo(host: HTMLElement, opts: HowToOptions) {
  let index = 0;
  const root = el('div', 'howto');
  const top = el('div', 'howto-top');
  const count = el('span', 'howto-count');
  const skip = el('button', 'howto-skip', opts.first ? 'Skip' : 'Close');
  add(top, el('span', '', 'HOW TO PLAY'), count, skip);
  const stage = el('div', 'howto-stage');
  const nav = el('div', 'howto-nav');
  const back = el('button', 'howto-btn', '← Back');
  const dots = el('div', 'howto-dots');
  const next = el('button', 'howto-btn primary', 'Next →');
  STEPS.forEach((_, i) => { const d = el('button', 'howto-dot'); d.setAttribute('aria-label', `Step ${i + 1}`); d.addEventListener('click', () => go(i)); dots.append(d); });
  add(nav, back, dots, next);
  add(root, top, stage, nav);
  for (const s of STEPS) if (s.img) new Image().src = `/assets/howto/${s.img}.jpg`;

  const keyRow = (keys: string[], label: string) => {
    const row = el('div', 'howto-key');
    const caps = el('span', 'caps');
    for (const k of keys) add(caps, k === '–' ? el('span', 'to', 'to') : k === 'Mouse' ? mouse() : el('kbd', k.length > 1 ? 'wide' : '', k));
    add(row, caps, el('span', 'what', label));
    return row;
  };

  function render() {
    const s = STEPS[index];
    stage.replaceChildren();
    count.textContent = `${index + 1} / ${STEPS.length}`;
    if (s.img) {
      const fig = el('figure', 'howto-shot');
      const img = el('img');
      img.src = `/assets/howto/${s.img}.jpg`;
      img.alt = s.text;
      img.addEventListener('click', () => go(index + 1));
      const cap = el('figcaption');
      add(cap, el('span', 'num', String(index + 1)), el('span', 'text', s.text));
      add(fig, img, cap);
      if (s.keys) {
        const hint = el('div', 'howto-hint');
        for (const [k, what] of s.keys) add(hint, keyRow([k], what));
        add(fig, hint);
      }
      stage.append(fig);
    } else {
      const sheet = el('div', 'howto-keys');
      add(sheet, el('h2', '', s.text));
      const grid = el('div', 'grid');
      for (const [k, what] of KEYS) grid.append(keyRow(k, what));
      add(sheet, grid);
      const more = el('div', 'more');
      if (opts.onLesson) { const b = el('button', 'howto-link', 'Play the first-night lesson again'); b.addEventListener('click', () => { close(); opts.onLesson!(); }); more.append(b); }
      if (opts.onAllKeys) { const b = el('button', 'howto-link', 'Every key'); b.addEventListener('click', () => { detach(); opts.onAllKeys!(); }); more.append(b); }
      if (more.childElementCount) sheet.append(more);
      stage.append(sheet);
    }
    back.disabled = index === 0;
    next.textContent = index === STEPS.length - 1 ? (opts.first ? 'Start' : 'Done') : 'Next →';
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === index));
  }

  function go(i: number) {
    if (i >= STEPS.length) { close(); return; }
    index = Math.max(0, i);
    render();
  }

  function detach() { removeEventListener('keydown', onKey, true); }
  function close() {
    detach();
    try { localStorage.setItem(SEEN, '1'); } catch { /* private mode */ }
    host.classList.remove('on', 'howto-host');
    opts.onClose();
  }

  function onKey(e: KeyboardEvent) {
    if (!host.classList.contains('on') || !host.contains(root)) { detach(); return; }
    const k = e.code;
    if (k === 'ArrowRight' || k === 'Enter' || k === 'Space') go(index + 1);
    else if (k === 'ArrowLeft') go(index - 1);
    else if (k === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  back.addEventListener('click', () => go(index - 1));
  next.addEventListener('click', () => go(index + 1));
  skip.addEventListener('click', close);
  addEventListener('keydown', onKey, true);
  render();
  host.replaceChildren(root);
  host.classList.add('on', 'howto-host');
}

function mouse(): HTMLElement {
  const m = el('span', 'mouse');
  m.innerHTML = '<svg viewBox="0 0 20 28" width="20" height="28" aria-label="Mouse"><rect x="1" y="1" width="18" height="26" rx="9" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="10" y1="1" x2="10" y2="11" stroke="currentColor" stroke-width="1.6"/></svg>';
  return m;
}
