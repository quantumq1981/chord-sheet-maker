// view.ts — small pure helpers for the Write place's screen (no DOM, tested).

import { bendLabel } from './bend';
import { beatTicks, midiName, type Cursor, type EditBar, type EditNote, type EditScore, type SlideIn, type SlideOut } from './model';

// ─── model beat ↔ AlphaTab beat ────────────────────────────────────────────
// The view is drawn from the model's AlphaTex, so voice 1 has the model's beats in
// order — plus each beat's grace beats written just before it. These map between
// the two; a tap on a grace lands on the beat it leads into.

/** What the index mapping needs of a bar: how many graces lead into each beat. */
export interface GraceRuns { beats: readonly { graces?: readonly unknown[] }[] }

/**
 * The grace runs of a voice as AlphaTab drew it (grace types in order, 0 = a main
 * beat): map against the DRAWN score, which lags the model by a render after an edit.
 */
export function drawnGraceRuns(graceTypes: readonly number[]): GraceRuns {
  const beats: { graces?: unknown[] }[] = [];
  let run: unknown[] = [];
  for (const t of graceTypes) {
    if (t > 0) { run.push(t); continue; }
    beats.push(run.length ? { graces: run } : {});
    run = [];
  }
  return { beats };
}

/** Index in AlphaTab's voice-1 beat list of model beat `beat`. */
export function alphaTabBeatIndex(bar: GraceRuns | undefined, beat: number): number {
  if (!bar) return beat;
  let i = 0;
  for (let k = 0; k < beat && k < bar.beats.length; k++) i += 1 + (bar.beats[k].graces?.length ?? 0);
  return i + (bar.beats[beat]?.graces?.length ?? 0);
}

/** Model beat of AlphaTab voice-1 beat `index` (a grace → the beat it leads into). */
export function modelBeatIndex(bar: GraceRuns | undefined, index: number): number {
  if (!bar) return index;
  let i = 0;
  for (let k = 0; k < bar.beats.length; k++) {
    i += 1 + (bar.beats[k].graces?.length ?? 0);
    if (index < i) return k;
  }
  return Math.max(0, bar.beats.length - 1);
}

/** Model beat sounding at `tick` from the bar's start (for a tap on a voice-2 beat). */
export function beatAtTick(bar: EditBar | undefined, tick: number): number {
  if (!bar) return 0;
  let start = 0;
  for (let k = 0; k < bar.beats.length; k++) {
    const end = start + beatTicks(bar.beats[k]);
    if (tick < end - 0.5) return k;
    start = end;
  }
  return Math.max(0, bar.beats.length - 1);
}

const SLIDE_OUT_WORDS: Record<SlideOut, string> = {
  ss: 'shift slide', sl: 'legato slide', sou: 'slide out up', sod: 'slide out down', psd: 'pick slide down', psu: 'pick slide up',
};
const SLIDE_IN_WORDS: Record<SlideIn, string> = { sib: 'slide in from below', sia: 'slide in from above' };

export const slideOutWords = (s: SlideOut) => SLIDE_OUT_WORDS[s];
export const slideInWords = (s: SlideIn) => SLIDE_IN_WORDS[s];

/** "bend full · shift slide" — what the cursor's note carries beyond its fret. */
export function noteDetail(n: EditNote | undefined): string {
  if (!n) return '';
  const parts: string[] = [];
  if (n.bend) parts.push(bendLabel(n.bend));
  if (n.slideIn) parts.push(SLIDE_IN_WORDS[n.slideIn]);
  if (n.slide) parts.push(SLIDE_OUT_WORDS[n.slide]);
  return parts.join(' · ');
}

/** "grace 5" / "grace 5, 7" / "3 grace notes" — what leads into a beat. */
export function graceDetail(bar: EditBar | undefined, beat: number): string {
  const gs = bar?.beats[beat]?.graces;
  if (!gs?.length) return '';
  if (gs.length > 1) return `${gs.reduce((k, g) => k + g.notes.length, 0)} grace notes`;
  const frets = gs[0].notes.map((n) => n.fret).join(', ');
  return `grace ${frets}${gs[0].onBeat ? ' (on the beat)' : ''}`;
}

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
  /** The Library song this work is (W4); absent in work saved before the Library. */
  id?: string;
}

export function isSavedWrite(x: unknown): x is SavedWrite {
  const o = x as SavedWrite;
  return Boolean(
    o && o.v === 1 && o.score && Array.isArray(o.score.tracks) && o.score.tracks.length > 0 &&
      o.score.tracks.every((t) => Array.isArray(t.tuning) && Array.isArray(t.bars) && t.bars.length > 0) &&
      o.cursor && typeof o.cursor.bar === 'number' &&
      (o.id === undefined || (typeof o.id === 'string' && o.id.length > 0)),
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
