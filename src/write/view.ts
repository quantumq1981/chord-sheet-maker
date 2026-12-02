// view.ts — small pure helpers for the Write place's screen (no DOM, tested).

import { midiName, type Cursor, type EditScore } from './model';

/** String buttons for the keypad, highest string first (as tab is drawn). */
export function stringLabels(tuning: number[]): { string: number; label: string }[] {
  return tuning
    .map((midi, string) => ({ string, label: midiName(midi).replace(/-?\d+$/, '') }))
    .reverse();
}

/**
 * Which string a tap at `y` hit, given the tab staff's top and bottom line
 * (top = highest string). Clamped to the staff.
 */
export function stringFromY(y: number, topLine: number, bottomLine: number, strings: number): number {
  if (strings <= 1 || bottomLine <= topLine) return 0;
  const step = (bottomLine - topLine) / (strings - 1);
  const fromTop = Math.round((y - topLine) / step);
  return Math.max(0, Math.min(strings - 1, strings - 1 - fromTop));
}

/** "Bar 3 · beat 2 · string G" for the status line and screen readers. */
export function cursorLabel(score: EditScore, c: Cursor): string {
  const t = score.tracks[c.track];
  if (!t) return '';
  const name = midiName(t.tuning[c.string] ?? 0).replace(/-?\d+$/, '');
  return `Bar ${c.bar + 1} · beat ${c.beat + 1} · ${name} string`;
}

const STORE_KEY = 'csm:write:v1';

export interface SavedWrite {
  v: 1;
  score: EditScore;
  cursor: Cursor;
}

export function isSavedWrite(x: unknown): x is SavedWrite {
  const o = x as SavedWrite;
  return Boolean(
    o && o.v === 1 && o.score && Array.isArray(o.score.tracks) && o.score.tracks.length > 0 &&
      o.score.tracks.every((t) => Array.isArray(t.tuning) && Array.isArray(t.bars) && t.bars.length > 0) &&
      o.cursor && typeof o.cursor.bar === 'number',
  );
}

export function loadSaved(storage: Pick<Storage, 'getItem'> | undefined): SavedWrite | null {
  try {
    const raw = storage?.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isSavedWrite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function save(storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined, s: SavedWrite | null): void {
  try {
    if (!storage) return;
    if (s) storage.setItem(STORE_KEY, JSON.stringify(s));
    else storage.removeItem(STORE_KEY);
  } catch {
    /* quota or private mode: the editor still works, it just won't survive a reload */
  }
}
