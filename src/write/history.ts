// history.ts — undo / redo as a snapshot stack (pure).
//
// Snapshots are the immutable EditScore values the ops return, so keeping one
// costs only the parts that changed (ops share untouched tracks and bars).

import type { Cursor, EditScore } from './model';

export interface Snapshot {
  score: EditScore;
  cursor: Cursor;
}

export interface History {
  past: Snapshot[];
  present: Snapshot;
  future: Snapshot[];
}

export const HISTORY_LIMIT = 200;

export function startHistory(score: EditScore, cursor: Cursor): History {
  return { past: [], present: { score, cursor }, future: [] };
}

/** Record a new state. A no-op edit (same score object) only moves the cursor. */
export function commit(h: History, next: Snapshot, limit = HISTORY_LIMIT): History {
  if (next.score === h.present.score) return { ...h, present: next };
  const past = [...h.past, h.present];
  if (past.length > limit) past.splice(0, past.length - limit);
  return { past, present: next, future: [] };
}

export function canUndo(h: History): boolean {
  return h.past.length > 0;
}

export function canRedo(h: History): boolean {
  return h.future.length > 0;
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  const prev = h.past[h.past.length - 1];
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  if (!h.future.length) return h;
  const [next, ...rest] = h.future;
  return { past: [...h.past, h.present], present: next, future: rest };
}
