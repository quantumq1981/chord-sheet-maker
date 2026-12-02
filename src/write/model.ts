// model.ts — the Write place's score model (pure, plain data).
//
// AlphaTab has no editor, so edits happen on this small model and are drawn by
// turning it back into AlphaTex (toAlphaTex.ts). Plain objects only: a snapshot
// is `structuredClone(score)`, which is what undo uses.
//
// Conventions (load-bearing):
//   - string 0 = the LOWEST string (low E on a guitar); `tuning` is MIDI, low → high.
//   - a beat's length is `dur` (1 whole … 64 sixty-fourth), `dots` 0–2 and an
//     optional tuplet (3 = triplet …). Time is counted in TICKS, 960 per quarter.

export type Duration = 1 | 2 | 4 | 8 | 16 | 32 | 64;
export const DURATIONS: readonly Duration[] = [1, 2, 4, 8, 16, 32, 64];

export interface EditNote {
  /** 0 = lowest string. */
  string: number;
  fret: number;
  /** Tied to the previous note on this string (the fret is the same note held on). */
  tie?: boolean;
  /** Dead / muted note (x). */
  dead?: boolean;
  /**
   * Techniques kept from an opened file, as AlphaTex note properties
   * (h, v, pm, lr, g, ac, hac, st, nh). Edited in Phase W2b; carried through until then.
   */
  fx?: string[];
}

export interface EditBeat {
  dur: Duration;
  dots: 0 | 1 | 2;
  /** 0 = no tuplet, else the tuplet size (3 = triplet). */
  tuplet: number;
  /** Normal-note count when it isn't the usual one (a 4:3 tuplet); else omitted. */
  tupletDen?: number;
  rest: boolean;
  notes: EditNote[];
  /** Chord name written above the beat (kept from the file; editable in W2b). */
  chord?: string;
}

export interface TimeSig {
  num: number;
  den: number;
}

export interface EditBar {
  timeSig: TimeSig;
  beats: EditBeat[];
}

export interface EditTrack {
  name: string;
  /** Open-string MIDI pitches, low → high. */
  tuning: number[];
  capo: number;
  bars: EditBar[];
}

export interface EditScore {
  title: string;
  artist: string;
  tempo: number;
  tracks: EditTrack[];
}

export interface Cursor {
  track: number;
  bar: number;
  beat: number;
  /** 0 = lowest string. */
  string: number;
}

export const TICKS_PER_QUARTER = 960;
export const MAX_FRET = 24;

/** Normal-note count for an N-tuplet (3 → 2, 5/6/7 → 4, 9 → 8). */
export function tupletNormal(n: number): number {
  let p = 1;
  while (p * 2 < n) p *= 2;
  return p;
}

/** Length of one beat in ticks. */
export function beatTicks(b: Pick<EditBeat, 'dur' | 'dots' | 'tuplet' | 'tupletDen'>): number {
  let t = (TICKS_PER_QUARTER * 4) / b.dur;
  if (b.dots === 1) t *= 1.5;
  else if (b.dots === 2) t *= 1.75;
  if (b.tuplet > 1) t = (t * (b.tupletDen || tupletNormal(b.tuplet))) / b.tuplet;
  return t;
}

/** Capacity of a bar in ticks, from its meter. */
export function barCapacity(ts: TimeSig): number {
  return (TICKS_PER_QUARTER * 4 * ts.num) / ts.den;
}

export function barTicks(bar: EditBar): number {
  return bar.beats.reduce((s, b) => s + beatTicks(b), 0);
}

export function restBeat(dur: Duration, dots: 0 | 1 | 2 = 0): EditBeat {
  return { dur, dots, tuplet: 0, rest: true, notes: [] };
}

/**
 * Rests that fill `ticks`, longest first, without dots.
 * Ticks that no plain value can express (a leftover from a tuplet) are dropped;
 * use exactRests() when the time must be kept exactly.
 */
export function restsFor(ticks: number): EditBeat[] {
  const out: EditBeat[] = [];
  let left = Math.round(ticks);
  for (const d of DURATIONS) {
    const t = (TICKS_PER_QUARTER * 4) / d;
    while (left >= t) {
      out.push(restBeat(d));
      left -= t;
    }
  }
  return out;
}

/**
 * Rests that fill EXACTLY `ticks`: plain values first, then triplet rests for a
 * leftover from a tuplet. Null when no combination is exact, so an op can refuse
 * instead of moving every later note.
 */
export function exactRests(ticks: number): EditBeat[] | null {
  const total = Math.round(ticks);
  // Plain values are multiples of 60 ticks, triplet values of 40: find the smallest
  // triplet part that leaves a plain remainder, then fill each greedily (exact).
  let tripletPart = -1;
  for (let r = 0; r <= total; r += 40) {
    if ((total - r) % 60 === 0) { tripletPart = r; break; }
  }
  if (tripletPart < 0) return null;
  const out: EditBeat[] = [];
  let plain = total - tripletPart;
  for (const d of DURATIONS) {
    const t = (TICKS_PER_QUARTER * 4) / d;
    while (plain >= t) { out.push(restBeat(d)); plain -= t; }
  }
  let trip = tripletPart;
  for (const d of DURATIONS) {
    const t = ((TICKS_PER_QUARTER * 4) / d) * (2 / 3);
    while (trip >= t) { out.push({ ...restBeat(d), tuplet: 3 }); trip -= t; }
  }
  return plain === 0 && trip === 0 ? out : null;
}

/** An empty bar of rests in the given meter. */
export function emptyBar(ts: TimeSig): EditBar {
  return { timeSig: { ...ts }, beats: restsFor(barCapacity(ts)) };
}

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** MIDI → note name for display ("E2", "Bb3"); family spelling. */
export function midiName(midi: number): string {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Sounding pitch of a note on a track (capo included). */
export function noteMidi(track: EditTrack, n: EditNote): number {
  return track.tuning[n.string] + track.capo + n.fret;
}
