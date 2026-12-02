// Everything on the paper side of NOTIONAL: the title, the briefing clipboard and field map, the night HUD
// (wristwatch, clipboard of tools, message pad, prompt card), the plane's viewfinder, the light table where
// the photograph is marked up, the staff map, and the after-action report.
import './styles.css';
import './lesson.css';
import { el, add, typeInto, sleep, clockText, spanText } from './dom';
import { Wristwatch } from './watch';
import { drawFieldMap } from './fieldmap';
import { Overlay } from './overlay';
import { StrategicMap } from './strategic';
import { MISSIONS, type MissionDef, type ToolId } from '../sim/missions';
import { TOOLS, TOOL_ORDER } from '../sim/tools';
import { INTERPRETER } from '../sim/interpreter.config';
import type { Layout } from '../world/layout';
import type { Placed, Message } from '../sim/night';
import type { Interpretation } from '../photo/interpreter';
import type { PhotoResult } from '../photo/recon';
import { GreasePencil } from '../photo/greasepencil';
import { RECON_ALTITUDE } from '../photo/recon';
import { showHowTo, howToSeen } from './howto';
import type { AudioEngine } from '../audio/audio';
import { loadSave } from '../core/save';

export interface LessonNote {
  /** 1-based step number, or 0 when the note is not part of a sequence. */
  index: number;
  total: number;
  title: string;
  body: string;
  skippable: boolean;
  /** 'top' over the field, 'side' in the corner beside the light table or the report. */
  place?: 'top' | 'side';
}

export interface UICallbacks {
  onBegin(): void;
  onContinue(): void;
  onPickMission(index: number): void;
  onStartNight(): void;
  onTool(tool: ToolId | null): void;
  onTracksAll(): void;
  onEndNight(): void;
  onAction(action: 'pump' | 'net' | 'redrape' | 'tracks' | 'remove' | 'sound' | 'drive', id: number): void;
  onAnalysisDone(): void;
  onOutcomeDone(): void;
  onNext(): void;
  onRetry(): void;
  onMenu(): void;
  onHelpSeen(): void;
  onSkipLesson(): void;
  onReplayLesson(): void;
  onSettings(settings: { volume: number; sensitivity: number }): void;
}

const EVIDENCE_NAME: Record<string, [string, string]> = {
  campfire: ['campfire', 'campfires'], latrine: ['latrine', 'latrines'], laundry: ['laundry line', 'laundry lines'], fuel: ['fuel dump', 'fuel dumps'],
};

export class UI {
  root: HTMLElement;
  overlay: Overlay;
  watch = new Wristwatch();
  private screens: Record<string, HTMLElement> = {};
  private modal: HTMLElement;
  private hud: HTMLElement;
  private pad: HTMLElement;
  private padList: HTMLElement;
  private padClock: HTMLElement;
  private prompt: HTMLElement;
  private board: HTMLElement;
  private boardTools: HTMLElement;
  private card: HTMLElement;
  private aim: HTMLElement;
  private toastEl: HTMLElement;
  private ff: HTMLElement;
  private help: HTMLElement;
  private viewfinder: HTMLElement;
  private vfSvg: SVGSVGElement;
  private vfCaption: HTMLElement;
  private flashEl: HTMLElement;
  private lesson: HTMLElement;
  private analysis: HTMLElement;
  private outcome: HTMLElement;
  private debrief: HTMLElement;
  private strategic: StrategicMap | null = null;
  private outcomeRaf = 0;
  private analysisAbort: { aborted: boolean } | null = null;
  private toastTimer = 0;
  private lastToolsKey = '';
  private lastCardKey = '';

  constructor(parent: HTMLElement, private audio: AudioEngine, private cb: UICallbacks) {
    this.root = el('div');
    this.root.id = 'ui';
    parent.append(this.root);
    for (const name of ['title', 'briefing', 'analysis', 'outcome', 'debrief']) {
      const s = el('div', 'screen');
      s.id = `screen-${name}`;
      this.screens[name] = s;
      this.root.append(s);
    }
    this.modal = el('div', 'modal');
    this.root.append(this.modal);

    // ---- night HUD
    this.hud = el('div');
    this.hud.id = 'hud';
    const overlayCanvas = el('canvas');
    overlayCanvas.id = 'overlay';
    this.overlay = new Overlay(overlayCanvas);
    this.pad = el('div', 'paper');
    this.pad.id = 'pad';
    const head = el('div', 'head');
    this.padClock = el('div', '', '');
    add(head, this.padClock);
    this.padList = el('div');
    add(this.pad, head, this.padList);
    this.prompt = el('div', 'paper');
    this.prompt.id = 'prompt';
    this.board = el('div', 'clipboard');
    this.board.id = 'board';
    const boardPaper = el('div', 'paper');
    this.boardTools = el('div');
    const orders = el('div', 'orders');
    const tracks = el('button', 'btn', 'Cut tracks to all');
    tracks.title = 'Send the bulldozer to every vehicle standing in the open without tracks (B)';
    tracks.addEventListener('click', () => { this.audio.click(); cb.onTracksAll(); });
    const end = el('button', 'btn primary', 'Call it a night');
    end.title = 'Stop work and wait for the plane (hold Enter)';
    end.addEventListener('click', () => { this.audio.click(); cb.onEndNight(); });
    add(orders, tracks, end);
    add(boardPaper, this.boardTools, orders);
    const fold = el('div', 'fold');
    fold.title = 'Fold the clipboard away (C)';
    fold.addEventListener('click', () => this.board.classList.toggle('folded'));
    add(this.board, boardPaper, fold);
    this.card = el('div', 'paper');
    this.card.id = 'card';
    this.aim = el('div');
    this.aim.id = 'aim';
    this.toastEl = el('div', 'paper');
    this.toastEl.id = 'toast';
    this.ff = el('div', '', '▸▸ TIME RUNNING');
    this.ff.id = 'ff';
    add(this.hud, overlayCanvas, this.pad, this.prompt, this.board, this.card, this.aim, this.toastEl, this.ff, this.watch.el);
    this.root.append(this.hud);

    // ---- help
    this.help = el('div');
    this.help.id = 'help';
    this.root.append(this.help);

    // ---- viewfinder
    this.viewfinder = el('div');
    this.viewfinder.id = 'viewfinder';
    this.vfSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.vfCaption = el('div', 'cap');
    add(this.viewfinder, this.vfSvg, this.vfCaption);
    this.root.append(this.viewfinder);
    this.buildViewfinder();
    addEventListener('resize', () => this.buildViewfinder());

    // ---- the first-night lesson card
    this.lesson = el('div', 'paper');
    this.lesson.id = 'lesson';
    this.root.append(this.lesson);

    // ---- light table
    this.analysis = this.screens.analysis;
    this.outcome = this.screens.outcome;
    this.debrief = this.screens.debrief;

    this.flashEl = el('div');
    this.flashEl.id = 'flash';
    this.root.append(this.flashEl);
  }

  /** Shows the lesson card, or hides it with null. */
  setLesson(note: LessonNote | null) {
    if (!note) { this.lesson.classList.remove('on'); return; }
    this.lesson.replaceChildren();
    this.lesson.classList.toggle('side', note.place === 'side');
    const head = el('div', 'step');
    add(head, el('span', '', note.total ? `FIRST NIGHT · ${note.index} OF ${note.total}` : 'FIRST NIGHT'));
    if (note.skippable) {
      const skip = el('button', '', 'skip the lesson');
      skip.addEventListener('click', () => { this.audio.click(); this.cb.onSkipLesson(); });
      add(head, skip);
    }
    add(this.lesson, head, el('div', 'title', note.title), el('div', 'body', note.body));
    this.lesson.classList.add('on');
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('hidden', !v);
  }

  hideAll() {
    for (const s of Object.values(this.screens)) s.classList.remove('on');
    this.modal.classList.remove('on');
    this.hud.classList.remove('on');
    this.help.classList.remove('on');
    this.viewfinder.classList.remove('on');
    if (this.analysisAbort) this.analysisAbort.aborted = true;
    cancelAnimationFrame(this.outcomeRaf);
    this.overlay.clear();
  }

  private key(ch: string) { this.audio.key(); void ch; }
  private btn(label: string, cls: string, fn: () => void): HTMLButtonElement {
    const b = el('button', `btn ${cls}`, label);
    b.addEventListener('click', () => { this.audio.click(); fn(); });
    return b;
  }

  // ============================================================================================ title
  showTitle(progress: { unlocked: number; records: Record<string, { best: number; rating: string }>; settings: { volume: number; sensitivity: number } }) {
    this.hideAll();
    const s = this.screens.title;
    s.replaceChildren();
    const block = el('div', 'block');
    add(block, el('h1', '', 'NOTIONAL'));
    add(block, el('div', 'tag', 'One night to make a few hundred men look like an armoured division. Inflate the tanks, cut the tracks, light the fires. At dawn a German camera looks down, and a man with a grease pencil decides what he saw.'));
    const nav = el('nav');
    const started = Object.keys(progress.records).length > 0;
    const finished = (progress.records[MISSIONS[MISSIONS.length - 1].id]?.best ?? 0) >= INTERPRETER.score.pass;
    if (started && !finished) {
      const next = Math.min(progress.unlocked - 1, MISSIONS.length - 1);
      const m = MISSIONS[next];
      const cont = el('button', '', `Continue — ${m.operation}`);
      cont.addEventListener('click', () => { this.audio.paper(); this.cb.onContinue(); });
      add(nav, cont);
    }
    const begin = el('button', '', started ? 'Start the campaign again' : 'Begin the campaign');
    let armed = false;
    begin.addEventListener('click', () => {
      if (started && !armed) { armed = true; begin.textContent = 'Erase the record and start again?'; return; }
      this.audio.paper(); this.cb.onBegin();
    });
    const ops = el('button', '', 'Operations');
    ops.addEventListener('click', () => { this.audio.paper(); this.showMissions(progress); });
    const how = el('button', '', 'How to play');
    how.addEventListener('click', () => { this.audio.paper(); this.showHelp(false); });
    const settings = { ...progress.settings };
    const panel = el('div', 'settings');
    const slider = (label: string, key: 'volume' | 'sensitivity', min: number, max: number) => {
      const row = el('label', '', label);
      const input = el('input');
      Object.assign(input, { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(settings[key]) });
      input.addEventListener('input', () => { settings[key] = Number(input.value); this.cb.onSettings(settings); });
      add(panel, add(row, input));
    };
    slider('Volume', 'volume', 0, 1);
    slider('Mouse', 'sensitivity', 0.25, 2.5);
    const set = el('button', '', 'Settings');
    set.addEventListener('click', () => panel.classList.toggle('on'));
    if (finished) add(nav, ops, begin, how, set);
    else add(nav, begin, ops, how, set);
    add(block, nav, panel);
    add(s, block, el('div', 'foot', 'HEADPHONES RECOMMENDED · THE GAME SAVES ITSELF IN THIS BROWSER'));
    s.classList.add('on');
  }

  showMissions(progress: { unlocked: number; records: Record<string, { best: number; rating: string }> }) {
    const clip = el('div', 'clipboard');
    const paper = el('div', 'paper');
    add(paper, el('h2', '', 'OPERATIONS'), el('div', 'rule thick'));
    const table = el('table', 'ops');
    MISSIONS.forEach((m, i) => {
      const open = i < progress.unlocked;
      const rec = progress.records[m.id];
      const tr = el('tr', open ? 'pick' : 'locked');
      tr.tabIndex = open ? 0 : -1;
      add(tr, el('td', 'num', String(i + 1)));
      const mid = el('td');
      add(mid, el('div', 'op', m.operation), el('div', 'where', `${m.title} · ${m.subtitle}`));
      add(tr, mid);
      add(tr, el('td', '', open ? (rec ? `${rec.best} / 100 · ${rec.rating}` : 'not yet attempted') : 'sealed'));
      if (open) {
        const pick = () => { this.audio.paper(); this.modal.classList.remove('on'); this.cb.onPickMission(i); };
        tr.addEventListener('click', pick);
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); });
      }
      add(table, tr);
    });
    add(paper, table);
    const foot = el('div', 'debrief-foot');
    add(foot, this.btn('Close', '', () => this.modal.classList.remove('on')));
    add(paper, foot);
    add(clip, paper);
    this.modal.replaceChildren(clip);
    this.modal.classList.add('on');
  }

  showHelp(first: boolean, full = false) {
    if (first && howToSeen()) return this.cb.onHelpSeen();
    if (!full) return showHowTo(this.help, { first, onClose: () => this.cb.onHelpSeen(), onLesson: first ? undefined : () => this.cb.onReplayLesson(), onAllKeys: () => this.showHelp(first, true) });
    const clip = el('div', 'clipboard');
    const paper = el('div', 'paper');
    add(paper, el('h2', '', 'HOW TO PLAY'), el('div', 'rule thick'));
    add(paper, el('p', '', 'You command a deception unit. Each mission gives you one night and a lie to tell: that an armoured force is massing somewhere. The lie is told with rubber and staging. At dawn a German reconnaissance plane photographs the area, and a photo interpreter marks what he sees.'));
    add(paper, el('p', '', 'He is not fooled by the tanks alone. He looks for tracks leading to every vehicle, for firm silhouettes, for shadows that fit the sun, for the bivouac a real unit leaves (fires, latrines, laundry, fuel) and for anything impossible. Each thing he circles costs you confidence. Confidence times how well his estimate matches the claim is your score.'));
    const keys = el('div', 'keys');
    const rows: [string, string][] = [
      ['W A S D · Shift', 'walk, run (or pan the map from above)'],
      ['Mouse', 'look around'],
      ['1 – 9', 'pick a tool from the clipboard; R or the wheel turns it'],
      ['Click', 'put the tool down where you are looking'],
      ['E', 'by hand: pump a decoy, peg a net, talk to the farmer, switch a sound truck'],
      ['B', 'send the bulldozer to cut tracks to the vehicle you are looking at, or to all of them'],
      ['F', 'climb on or off the bulldozer'],
      ['Tab', 'switch between walking the field and planning from above'],
      ['T (hold)', 'let the night run on quickly'],
      ['C', 'fold the clipboard away'],
      ['P / N', 'from above, with a vehicle selected: send a squad to pump it, or to net it'],
      ['Enter (hold)', 'call it a night and wait for the plane'],
      ['H', 'this card'],
    ];
    for (const [k, v] of rows) { add(keys, el('kbd', '', k), el('span', '', v)); }
    add(paper, keys);
    const foot = el('div', 'debrief-foot');
    if (!first) add(foot, this.btn('Show the first-night lesson', '', () => { this.help.classList.remove('on'); this.cb.onReplayLesson(); }));
    add(foot, this.btn(first ? 'Take the field' : 'Close', 'primary', () => { this.help.classList.remove('on'); this.cb.onHelpSeen(); }));
    add(paper, foot);
    add(clip, paper);
    this.help.replaceChildren(clip);
    this.help.classList.add('on');
  }

  // ============================================================================================ briefing
  showBriefing(mission: MissionDef, layout: Layout, sun: { sunrise: string; flight: string; elevation: number; azimuth: number }) {
    this.hideAll();
    const s = this.screens.briefing;
    s.replaceChildren();
    const left = el('div', 'left');
    const clip = el('div', 'clipboard');
    const paper = el('div', 'paper');
    const head = el('div', 'brief-head');
    const hleft = el('div');
    add(hleft, el('div', 'hq', 'HEADQUARTERS, 23RD SPECIAL TROOPS'), el('div', 'op', mission.operation), el('div', 'sub', `${mission.title} · ${mission.subtitle} · ${mission.place.name}`));
    add(head, hleft, el('div', 'stamp', 'Confidential'));
    add(paper, head, el('div', 'rule thick'));
    const sec = (label: string, text: string) => {
      const row = el('div', 'brief-sec');
      add(row, el('div', 'lab', label), el('div', '', text));
      add(paper, row);
    };
    sec('1. SITUATION', mission.briefing.situation);
    sec('2. MISSION', mission.briefing.mission);
    sec('3. EXECUTION', mission.briefing.execution);
    const notes = el('ul', 'brief-notes');
    for (const n of mission.briefing.notes) add(notes, el('li', '', n));
    const nsec = el('div', 'brief-sec');
    add(nsec, el('div', 'lab', 'NOTES'), notes);
    add(paper, nsec);
    // What the enemy is to believe, and the yardstick it will be measured with.
    const claim = el('div', 'claim');
    add(claim, el('div', 'lab', 'THE ENEMY MUST BELIEVE'));
    add(claim, el('div', 'what', mission.claim.headline));
    const parts: string[] = [];
    const c = mission.claim;
    if (c.battalions) parts.push(`${c.battalions * INTERPRETER.unit.battalions} Shermans`);
    if (c.mechCompanies) parts.push(`${c.mechCompanies * INTERPRETER.unit.mechCompanies} half-tracks`);
    if (c.truckCompanies) parts.push(`${c.truckCompanies * INTERPRETER.unit.truckCompanies} trucks`);
    if (c.batteries) parts.push(`${c.batteries * INTERPRETER.unit.batteries} howitzers`);
    if (c.flights) parts.push(`${c.flights * INTERPRETER.unit.flights} Piper Cubs`);
    const need: Record<string, number> = { campfire: 0, latrine: 0, laundry: 0, fuel: 0 };
    for (const key of ['battalions', 'mechCompanies', 'truckCompanies', 'batteries', 'flights'] as const) {
      const n = c[key];
      for (const e of Object.keys(need)) need[e] += n * ((INTERPRETER.supportPer[key] as any)[e] ?? 0);
    }
    for (const e of Object.keys(need)) if (need[e] > 0) parts.push(`${need[e]} ${EVIDENCE_NAME[e][need[e] === 1 ? 0 : 1]}`);
    add(claim, el('div', 'yard', `That is: ${parts.join(' · ')}.`));
    add(paper, claim);
    const foot = el('div', 'brief-foot');
    add(foot, el('div', 'small', `Sunrise ${sun.sunrise} · the plane flies at ${sun.flight} with the sun ${Math.round(sun.elevation)}° up in the ${compass(sun.azimuth)}.`));
    add(foot, this.btn('Take the field', 'primary', () => { this.audio.stamp(); this.cb.onStartNight(); }));
    add(paper, foot);
    add(clip, paper);
    add(left, clip);

    const right = el('div', 'right');
    const map = el('div', 'paper map');
    const cap = el('div', 'cap');
    add(cap, el('span', '', `FIELD MAP · ${mission.place.name.toUpperCase()}`), el('span', '', 'GRID: 100 METRES'));
    const canvas = el('canvas');
    add(map, cap, canvas);
    const side = el('div', 'side');
    const inv = el('div', 'paper');
    add(inv, el('div', 'title small', 'INVENTORY'));
    const grid = el('div', 'inv');
    for (const t of mission.tools) add(grid, el('span', '', TOOLS[t].name), el('b', '', String(mission.inventory[t] ?? 0)));
    if (mission.inventory.dozer) add(grid, el('span', '', 'Bulldozer'), el('b', '', String(mission.inventory.dozer)));
    add(inv, grid);
    const wx = el('div', 'paper');
    add(wx, el('div', 'title small', 'WEATHER'));
    add(wx, el('div', '', mission.weather.label));
    add(wx, el('div', 'small', `Wind from the ${compass((mission.weather.windBearing * Math.PI) / 180)}, force ${Math.round(mission.weather.wind * 10)}.`));
    add(wx, el('div', 'small', `At dawn: ${mission.weather.dawnLabel.toLowerCase()}.`));
    add(side, this.watch.el, inv, wx);
    add(right, map, side);
    add(s, left, right);
    s.classList.add('on');
    this.watch.set(mission.start, mission.dawn);
    requestAnimationFrame(() => drawFieldMap(canvas, layout, mission));
    if (!howToSeen()) this.showHelp(true);
  }

  // ============================================================================================ night HUD
  showHud(mission: MissionDef) {
    this.hideAll();
    this.padList.replaceChildren();
    this.padClock.textContent = '';
    this.lastToolsKey = '';
    this.lastCardKey = '';
    this.card.classList.remove('on');
    this.prompt.classList.remove('on');
    this.board.classList.remove('folded');
    this.hud.classList.add('on');
    this.aim.classList.add('on');
    // The briefing borrows the watch for its side column; it goes back on the wrist for the night.
    this.hud.append(this.watch.el);
    // The how-to card may still be open from the title; it would cover the middle of the field.
    if (this.help.classList.contains('on')) { this.help.classList.remove('on'); this.cb.onHelpSeen(); }
    void mission;
  }

  setWatch(minutes: number, dawn: number) {
    this.watch.set(minutes, dawn);
    this.padClock.textContent = clockText(minutes);
  }

  setTools(mission: MissionDef, inventory: Record<string, number>, selected: ToolId | null) {
    const key = `${mission.id}|${selected}|${mission.tools.map((t) => inventory[t] ?? 0).join(',')}|${inventory.net ?? 0}`;
    if (key === this.lastToolsKey) return;
    this.lastToolsKey = key;
    this.boardTools.replaceChildren();
    mission.tools.forEach((t, i) => {
      const def = TOOLS[t];
      const n = inventory[t] ?? 0;
      const row = el('div', `tool${t === selected ? ' sel' : ''}${n <= 0 ? ' out' : ''}`);
      row.title = def.note;
      add(row, el('span', 'k', i < 9 ? String(i + 1) : i === 9 ? '0' : '-'));
      const name = el('span', 'n', def.short);
      if (t === selected) add(name, el('small', '', def.note));
      add(row, name, el('span', 'c', String(n)));
      row.addEventListener('click', () => { this.audio.click(); this.cb.onTool(t === selected ? null : t); });
      add(this.boardTools, row);
    });
  }

  setPrompt(html: string | null, bad = false) {
    if (!html) { this.prompt.classList.remove('on'); return; }
    if (this.prompt.dataset.html !== html) {
      this.prompt.dataset.html = html;
      this.prompt.innerHTML = html;
    }
    this.prompt.classList.toggle('bad', bad);
    this.prompt.classList.add('on');
  }

  pushMessage(m: Message) {
    const row = el('div', `msg ${m.tone}`);
    add(row, el('span', 't', clockText(m.at)), el('span', '', m.text));
    add(this.padList, row);
    const rows = Array.from(this.padList.children) as HTMLElement[];
    while (rows.length > 5) { rows.shift()!.remove(); }
    rows.forEach((r, i) => r.classList.toggle('old', i < rows.length - 2));
    this.audio.note();
  }

  toast(text: string, tone: 'note' | 'warn' | 'good' = 'note') {
    this.toastEl.textContent = text;
    this.toastEl.className = `paper on ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 2600);
  }

  setFastForward(on: boolean) { this.ff.classList.toggle('on', on); }
  setAim(on: boolean) { this.aim.classList.toggle('on', on); }
  foldBoard() { this.board.classList.toggle('folded'); }

  /** The card describing the selected thing, with the orders that can be given for it. */
  setCard(p: Placed | null, info: { pressure: number; hasTracks: boolean; onHard: boolean; netsLeft: number; busy: string }) {
    if (!p) { this.card.classList.remove('on'); this.lastCardKey = ''; return; }
    const def = TOOLS[p.type];
    const key = `${p.id}|${p.status}|${Math.round(p.inflate * 20)}|${Math.round(info.pressure * 20)}|${p.netted}|${p.netOff}|${Math.round(p.netLoose * 10)}|${info.hasTracks}|${info.netsLeft}|${p.active}|${info.busy}`;
    if (key === this.lastCardKey) return;
    this.lastCardKey = key;
    this.card.replaceChildren();
    add(this.card, el('div', 'name', def.name.toUpperCase()));
    let state = '';
    if (p.kind === 'decoy') {
      if (p.found) state = 'Found by the patrol. Flat.';
      else if (p.status === 'ordered') state = info.busy || 'Waiting for a squad to bring it.';
      else if (p.status === 'inflating') state = info.busy || `Inflating: ${Math.round(p.inflate * 100)} per cent.`;
      else {
        state = `Pressure ${Math.round(info.pressure * 100)} per cent${p.pressure < 0.72 ? ' (sagging)' : ''}. `;
        state += p.netOff ? 'Net blown off. ' : p.netted ? `Netted${p.netLoose > 0.3 ? `, working loose (${Math.round(p.netLoose * 100)} per cent)` : ''}. ` : 'Not netted. ';
        state += def.needsTracks ? (info.onHard ? 'On the road.' : info.hasTracks ? 'Tracks lead to it.' : 'No tracks.') : '';
      }
    } else if (p.type === 'soundtruck') {
      state = `${p.active ? 'Broadcasting' : 'Silent'}. ${info.onHard ? 'On the road.' : info.hasTracks ? 'Tracks lead to it.' : 'No tracks.'}`;
    } else {
      state = def.note;
    }
    add(this.card, el('div', 'state', state));
    const acts = el('div', 'acts');
    const act = (label: string, a: Parameters<UICallbacks['onAction']>[0], keyHint: string) => {
      const b = el('button', 'btn', label);
      b.title = keyHint;
      b.addEventListener('click', () => { this.audio.click(); this.cb.onAction(a, p.id); });
      add(acts, b);
    };
    if (p.kind === 'decoy' && p.status === 'up' && !p.found) {
      if (info.pressure < 0.95) act('Pump', 'pump', 'Send a squad with the pump (P)');
      if (!p.netted && info.netsLeft > 0) act('Net', 'net', 'Drape a camouflage net over it (N)');
      if (p.netOff) act('Re-drape', 'redrape', 'Send a squad to put the net back (N)');
    }
    if (def.needsTracks && !info.onHard && !info.hasTracks && p.status !== 'ordered') act('Tracks', 'tracks', 'Send the bulldozer (B)');
    if (p.type === 'soundtruck') act(p.active ? 'Silence' : 'Broadcast', 'sound', 'Switch the engines on or off');
    act('Remove', 'remove', 'Take it away and put it back in store (Del)');
    add(this.card, acts);
    this.card.classList.add('on');
  }

  // ============================================================================================ viewfinder
  private buildViewfinder() {
    const w = innerWidth, h = innerHeight;
    const side = Math.min(w, h) * 0.86;
    const x = (w - side) / 2, y = (h - side) / 2;
    const svg = this.vfSvg;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (tag: string, attrs: Record<string, string | number>) => {
      const e = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    svg.replaceChildren();
    const defs = mk('defs', {});
    const mask = mk('mask', { id: 'vfmask' });
    mask.append(mk('rect', { x: 0, y: 0, width: w, height: h, fill: 'white' }), mk('rect', { x, y, width: side, height: side, fill: 'black' }));
    defs.append(mask);
    svg.append(defs);
    svg.append(mk('rect', { x: 0, y: 0, width: w, height: h, fill: '#000', opacity: 0.62, mask: 'url(#vfmask)' }));
    const ink = '#e9e0c8';
    svg.append(mk('rect', { x, y, width: side, height: side, fill: 'none', stroke: ink, 'stroke-width': 1.5, opacity: 0.85 }));
    // Fiducial marks: a cross and ticks at every tenth.
    for (let i = 1; i < 10; i++) {
      const len = i === 5 ? 22 : 9;
      svg.append(mk('line', { x1: x + (side * i) / 10, y1: y, x2: x + (side * i) / 10, y2: y + len, stroke: ink, 'stroke-width': 1.2 }));
      svg.append(mk('line', { x1: x + (side * i) / 10, y1: y + side - len, x2: x + (side * i) / 10, y2: y + side, stroke: ink, 'stroke-width': 1.2 }));
      svg.append(mk('line', { x1: x, y1: y + (side * i) / 10, x2: x + len, y2: y + (side * i) / 10, stroke: ink, 'stroke-width': 1.2 }));
      svg.append(mk('line', { x1: x + side - len, y1: y + (side * i) / 10, x2: x + side, y2: y + (side * i) / 10, stroke: ink, 'stroke-width': 1.2 }));
    }
    svg.append(mk('line', { x1: w / 2 - 30, y1: h / 2, x2: w / 2 + 30, y2: h / 2, stroke: ink, 'stroke-width': 1.2 }));
    svg.append(mk('line', { x1: w / 2, y1: h / 2 - 30, x2: w / 2, y2: h / 2 + 30, stroke: ink, 'stroke-width': 1.2 }));
    // The level: a spirit bubble in a tube.
    const lx = w / 2, ly = y + side + 22;
    svg.append(mk('rect', { x: lx - 70, y: ly - 7, width: 140, height: 14, rx: 7, fill: 'none', stroke: ink, 'stroke-width': 1.2 }));
    svg.append(mk('circle', { cx: lx + 3, cy: ly, r: 5, fill: ink, opacity: 0.8 }));
    svg.append(mk('line', { x1: lx - 12, y1: ly - 7, x2: lx - 12, y2: ly + 7, stroke: ink, 'stroke-width': 1 }), mk('line', { x1: lx + 12, y1: ly - 7, x2: lx + 12, y2: ly + 7, stroke: ink, 'stroke-width': 1 }));
    const text = (tx: number, ty: number, str: string, anchor = 'start') => {
      const t = mk('text', { x: tx, y: ty, class: 'txt', 'text-anchor': anchor });
      t.textContent = str;
      svg.append(t);
    };
    text(x, y - 12, 'BILD 18 / 36');
    text(x + side, y - 12, 'f = 150 mm · 1/500 s', 'end');
    text(x + side, y + side + 22, `HÖHE ${Math.round(RECON_ALTITUDE)} m`, 'end');
  }

  /** @param alpha 0 hides the viewfinder, 1 shows it fully. */
  setViewfinder(alpha: number, caption = '') {
    this.viewfinder.classList.toggle('on', alpha > 0.01);
    this.viewfinder.style.opacity = String(alpha);
    if (caption) this.vfCaption.textContent = caption;
  }

  flash() {
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('go');
  }

  // ============================================================================================ light table
  /** Shows the photograph on the light table and marks it up. Resolves when the player is done looking. */
  showAnalysis(photo: PhotoResult, result: Interpretation, mission: MissionDef): Promise<void> {
    this.hideAll();
    const s = this.analysis;
    s.replaceChildren();
    const table = el('div', 'table');
    photo.canvas.classList.add('print');
    const marks = el('canvas');
    marks.width = photo.size; marks.height = photo.size;
    add(table, photo.canvas, marks);
    const pencil = new GreasePencil(marks, photo);

    const report = el('div', 'paper report');
    add(report, el('h2', '', 'LUFTBILDAUSWERTUNG'), el('div', 'no', `BILD 18/36 · ${clockText(mission.dawn)} · ${mission.place.name.toUpperCase()}`), el('div', 'rule'));
    add(report, el('div', 'lab', 'BEURTEILUNG'));
    const est = el('div', 'est');
    add(report, est);
    add(report, el('div', 'lab', 'SICHERHEIT'));
    const conf = el('div', 'conf');
    const bar = el('div', 'bar');
    const fill = el('i');
    add(bar, fill);
    const pct = el('div', 'pct');
    add(conf, bar, pct);
    add(report, conf);
    const notes = el('div');
    add(report, notes);

    const side = el('div', 'side');
    add(side, el('div', '', 'Tells circled on the print'));
    const count = el('div', 'count', '0');
    add(side, count);
    const hint = el('div', '', 'Each circle is a reason the interpreter doubts what he sees. Move the glass over the print to look closer.');
    add(side, hint);
    const skip = this.btn('Skip', '', () => { if (this.analysisAbort) this.analysisAbort.aborted = true; });
    const next = this.btn('To the staff map', '', () => this.cb.onAnalysisDone());
    next.style.display = 'none';
    add(side, skip, next);

    const loupe = el('div', 'loupe');
    const url = photo.canvas.toDataURL('image/jpeg', 0.88);
    loupe.style.backgroundImage = `url(${url})`;
    table.addEventListener('mousemove', (e) => {
      const r = table.getBoundingClientRect();
      const px = (e.clientX - r.left - 12) / (r.width - 24), py = (e.clientY - r.top - 12) / (r.height - 24);
      if (px < 0 || py < 0 || px > 1 || py > 1) { loupe.classList.remove('on'); return; }
      const zoom = 2.6;
      loupe.classList.add('on');
      loupe.style.left = `${e.clientX - r.left - 95}px`;
      loupe.style.top = `${e.clientY - r.top - 95}px`;
      loupe.style.backgroundSize = `${(r.width - 24) * zoom}px ${(r.height - 24) * zoom}px`;
      loupe.style.backgroundPosition = `${-(px * (r.width - 24) * zoom - 95)}px ${-(py * (r.height - 24) * zoom - 95)}px`;
    });
    table.addEventListener('mouseleave', () => loupe.classList.remove('on'));
    add(table, loupe);
    add(s, table, report, side);
    s.classList.add('on');

    // The reveal: circle each tell, then type the estimate.
    const token = { aborted: false };
    this.analysisAbort = token;
    const done = () => new Promise<void>((resolve) => {
      // No focus on the button: a stray key press must not carry the player past the print.
      // The reveal only brings up the button. The player decides when to leave the print.
      const finish = () => { next.style.display = ''; skip.style.display = 'none'; };
      // If the reveal is skipped or cut short, jump to the finished state.
      (token as any).finish = () => {
        pencil.draw(result.tells, result.tells.length);
        count.textContent = String(result.tells.length);
        est.textContent = result.estimate;
        fill.style.width = `${Math.round(result.confidence * 100)}%`;
        pct.textContent = `${Math.round(result.confidence * 100)}%`;
        notes.replaceChildren();
        for (const n of result.notes) add(notes, el('div', 'note', n));
        finish();
      };
      next.addEventListener('click', () => { token.aborted = true; resolve(); }, { once: true });
    });
    const run = async () => {
      await sleep(900);
      for (let i = 0; i < result.tells.length && !token.aborted; i++) {
        this.audio.pencil(0.6);
        const t0 = performance.now();
        while (!token.aborted && performance.now() - t0 < 620) {
          pencil.draw(result.tells, i + (performance.now() - t0) / 620);
          await sleep(16);
        }
        count.textContent = String(i + 1);
        await sleep(160);
      }
      if (token.aborted) return;
      pencil.draw(result.tells, result.tells.length);
      count.textContent = String(result.tells.length);
      await typeInto(est, result.estimate, (ch) => this.key(ch), 34);
      this.audio.bell();
      if (token.aborted) return;
      fill.style.width = `${Math.round(result.confidence * 100)}%`;
      this.audio.stamp();
      await sleep(700);
      pct.textContent = `${Math.round(result.confidence * 100)}%`;
      for (const n of result.notes) {
        if (token.aborted) return;
        this.audio.carriage();
        add(notes, el('div', 'note', n));
        this.audio.key();
        await sleep(420);
      }
      if (!token.aborted) (token as any).finish();
    };
    void run();
    // Skipping jumps straight to the end; the promise still resolves on the button.
    skip.addEventListener('click', () => { token.aborted = true; (token as any).finish(); }, { once: true });
    return done();
  }

  // ============================================================================================ staff map
  showOutcome(mission: MissionDef, result: Interpretation): Promise<void> {
    this.hideAll();
    const s = this.outcome;
    s.replaceChildren();
    const canvas = el('canvas');
    const caption = el('div', 'paper caption');
    caption.style.display = 'none';
    const believed = result.deception * 100 >= INTERPRETER.score.pass;
    add(caption, el('h2', '', mission.enemy.unit));
    add(caption, el('div', 'verdict', believed ? 'holds its position against the phantom' : 'turns on the real threat'));
    add(caption, el('div', '', believed ? mission.enemy.resultGood : mission.enemy.resultBad));
    add(caption, el('div', 'small', `Expected: ${mission.enemy.held}. The real blow: ${mission.enemy.realThreat}.`));
    const next = this.btn('After-action report', 'primary', () => this.cb.onOutcomeDone());
    add(caption, next);
    add(s, canvas, caption);
    s.classList.add('on');
    this.strategic = new StrategicMap(canvas);
    const t0 = performance.now();
    return new Promise<void>((resolve) => {
      next.addEventListener('click', () => { cancelAnimationFrame(this.outcomeRaf); resolve(); }, { once: true });
      const frame = () => {
        const t = (performance.now() - t0) / 1000;
        const arrived = this.strategic!.draw(mission, result, t);
        if (arrived && caption.style.display === 'none') { caption.style.display = ''; this.audio.stamp(); }
        this.outcomeRaf = requestAnimationFrame(frame);
      };
      frame();
    });
  }

  // ============================================================================================ debrief
  showDebrief(mission: MissionDef, result: Interpretation, score: number, opened: boolean, isLast: boolean) {
    this.hideAll();
    const s = this.debrief;
    s.replaceChildren();
    const clip = el('div', 'clipboard');
    const paper = el('div', 'paper');
    const band = INTERPRETER.score.bands.find((b) => score >= b.min) ?? INTERPRETER.score.bands[INTERPRETER.score.bands.length - 1];
    const head = el('div', 'debrief-head');
    const hl = el('div');
    add(hl, el('div', 'small', 'AFTER-ACTION REPORT'), el('div', 'op', mission.operation), el('div', 'small', `${mission.title} · ${mission.subtitle}`));
    add(head, hl, el('div', 'stamp', band.name));
    add(paper, head, el('div', 'rule thick'));
    const sc = el('div', 'score');
    const num = el('div', 'num', String(score));
    add(num, el('small', '', ' / 100'));
    const bandEl = el('div');
    add(bandEl, el('div', 'band', band.name), el('div', 'medal', band.medal));
    add(sc, num, bandEl);
    add(paper, sc);
    const ledger = el('div', 'ledger');
    const row = (k: string, v: string, cls = '') => { add(ledger, el('span', cls, k), el('b', cls, v)); };
    row('What the interpreter reported', result.estimate);
    row('What he was meant to report', mission.claim.headline);
    row('Estimate against the claim', `${Math.round(result.match * 100)} %`);
    row('His confidence', `${Math.round(result.confidence * 100)} %`);
    const sup = (['campfire', 'latrine', 'laundry', 'fuel'] as const).filter((e) => result.support.required[e] > 0).map((e) => `${EVIDENCE_NAME[e][1]} ${result.support.present[e]}/${result.support.required[e]}`);
    if (sup.length) row('Bivouac evidence', sup.join(' · '));
    row('Listening posts', result.sound ? 'engine noise reported' : 'nothing heard');
    const said = (text: string) => result.notes.some((n) => n.includes(text));
    const ground = [
      mission.hazards.patrol && (said('patrol') ? 'patrol suspicious' : 'patrol found nothing'),
      mission.hazards.farmer && (said('made of rubber') ? 'farmer talks' : said('many tanks') ? 'farmer believes it' : 'farmer saw nothing'),
    ].filter(Boolean).join(', ');
    row('Ground reports', ground || 'none');
    row('Deception achieved', `${Math.round(result.deception * 100)} %`, 'tot');
    add(paper, ledger);
    add(paper, el('div', 'rule'));
    add(paper, el('div', 'small', result.tells.length ? `TELLS (${result.tells.length})` : 'NO TELLS'));
    if (!result.tells.length) add(paper, el('div', 'hand', 'Nothing was circled. The print shows exactly what it was meant to show.'));
    const list = el('ul', 'tells');
    const order = [...result.tells].sort((a, b) => b.weight * b.severity - a.weight * a.severity);
    order.forEach((t, i) => {
      const li = el('li');
      const body = el('div');
      add(body, el('span', 'red hand', `${t.label}. `), el('span', '', t.detail));
      add(body, el('div', 'w', `Costs about ${Math.round(t.weight * t.severity * 100)} points of confidence.`));
      add(li, el('span', 'n', String(i + 1)), body);
      add(list, li);
    });
    add(paper, list);
    const foot = el('div', 'debrief-foot');
    if (opened && mission.unlocks.length) {
      const names = mission.unlocks.map((t) => TOOLS[t].name.toLowerCase()).join(', ');
      add(foot, el('div', 'unlock', `New in store for the next operation: ${names}.`));
    } else if (score < INTERPRETER.score.pass) {
      add(foot, el('div', 'unlock red', 'The next operation stays sealed until this one is believed (50 or better).'));
    }
    add(foot, this.btn('Return to camp', '', () => this.cb.onMenu()));
    add(foot, this.btn('Repeat this night', '', () => this.cb.onRetry()));
    if (score >= INTERPRETER.score.pass && !isLast) add(foot, this.btn('Next operation', 'primary', () => this.cb.onNext()));
    if (score >= INTERPRETER.score.pass && isLast) add(foot, this.btn('End of the campaign', 'primary', () => this.showEnding()));
    add(paper, foot);
    add(clip, paper);
    add(s, clip);
    s.classList.add('on');
  }

  /** The last page of the campaign: every operation's best night, and thanks. */
  private showEnding() {
    const s = this.debrief;
    s.replaceChildren();
    const clip = el('div', 'clipboard');
    const paper = el('div', 'paper');
    const head = el('div', 'debrief-head');
    const hl = el('div');
    add(hl, el('div', 'small', 'HEADQUARTERS, 23RD SPECIAL TROOPS'), el('div', 'op', 'The campaign is over'), el('div', 'small', 'Normandy and Brittany · August 1944'));
    add(head, hl, el('div', 'stamp', 'Complete'));
    add(paper, head, el('div', 'rule thick'));
    add(paper, el('p', '', 'Six nights, six photographs. A few hundred men with rubber, paint and loudspeakers stood in for divisions that were somewhere else, and the Germans moved their reserves to meet them.'));
    const ledger = el('div', 'ledger');
    const records = loadSave().missions;
    for (const m of MISSIONS) {
      const r = records[m.id];
      add(ledger, el('span', '', m.operation), el('b', '', r ? `${r.best} · ${r.rating}` : 'not played'));
    }
    add(paper, ledger, el('div', 'hand', 'Thank you for playing NOTIONAL.'));
    const foot = el('div', 'debrief-foot');
    add(foot, this.btn('Return to camp', 'primary', () => this.cb.onMenu()));
    add(paper, foot);
    add(clip, paper);
    add(s, clip);
    s.classList.add('on');
  }
}

/** A bearing in radians (from north, clockwise) as a compass point. */
export function compass(radians: number): string {
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const b = ((radians % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return names[Math.round(b / (Math.PI / 4)) % 8];
}

export { TOOL_ORDER };
