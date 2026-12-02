// Progress kept in the browser: which missions are open, the best score on each, and the player's settings.
import { MISSIONS } from '../sim/missions';
import { INTERPRETER } from '../sim/interpreter.config';

export interface MissionRecord {
  best: number;
  last: number;
  rating: string;
  played: number;
}

export interface SaveData {
  version: 1;
  /** Number of missions that can be played (they open in order). */
  unlocked: number;
  missions: Record<string, MissionRecord>;
  settings: { volume: number; sensitivity: number };
  seenHelp: boolean;
  /** The first-night lesson has been finished or skipped. */
  lessonDone: boolean;
}

const KEY = 'notional.save.v1';

function blank(): SaveData {
  return { version: 1, unlocked: 1, missions: {}, settings: { volume: 0.7, sensitivity: 1 }, seenHelp: false, lessonDone: false };
}

let memory: SaveData | null = null;

export function loadSave(): SaveData {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.version === 1) {
        memory = { ...blank(), ...data, settings: { ...blank().settings, ...(data.settings ?? {}) } };
        return memory;
      }
    }
  } catch {
    // Storage unavailable (private browsing, blocked): play on without saving.
  }
  memory = blank();
  return memory;
}

export function writeSave(data: SaveData) {
  memory = data;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Nothing to do: the session keeps its progress in memory.
  }
}

export function resetSave() {
  memory = blank();
  try {
    localStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}

/** Records a result. Returns true if the next mission has just been opened. */
export function recordResult(data: SaveData, missionIndex: number, score: number, rating: string): boolean {
  const m = MISSIONS[missionIndex];
  const prev = data.missions[m.id];
  data.missions[m.id] = {
    best: Math.max(prev?.best ?? 0, score),
    last: score,
    rating: prev && prev.best > score ? prev.rating : rating,
    played: (prev?.played ?? 0) + 1,
  };
  let opened = false;
  if (score >= INTERPRETER.score.pass && data.unlocked < missionIndex + 2 && missionIndex + 1 < MISSIONS.length) {
    data.unlocked = missionIndex + 2;
    opened = true;
  }
  writeSave(data);
  return opened;
}
