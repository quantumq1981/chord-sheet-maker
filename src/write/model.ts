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
   * Techniques as AlphaTex note properties, always in FX_ORDER (so a round trip is
   * a fixed point). Toggled with ops.toggleTechnique.
   */
  fx?: Technique[];
  /** A bend: its kind and its curve, exactly as read or set (bend.ts). */
  bend?: Bend;
  /** How the note slides out of / into itself. */
  slide?: SlideOut;
  slideIn?: SlideIn;
}

/**
 * Bend kinds, by their AlphaTex names. AlphaTab draws each differently ('custom' is
 * a curve it has no name for: most 5-point curves in GP3–5 files read as custom).
 */
export const BEND_KINDS = ['custom', 'bend', 'release', 'bendrelease', 'hold', 'prebend', 'prebendbend', 'prebendrelease'] as const;
export type BendKind = (typeof BEND_KINDS)[number];

/** One point of a bend curve: `at` 0–60 across the note, `q` in quarter tones (4 = a whole step). */
export interface BendPoint {
  at: number;
  q: number;
}

export interface Bend {
  kind: BendKind;
  /** At least two points, `at` never going down. */
  points: BendPoint[];
}

/** Slides out of a note, by their AlphaTex names (shift and legato need a next note on the string). */
export const SLIDE_OUTS = ['ss', 'sl', 'sou', 'sod', 'psd', 'psu'] as const;
export type SlideOut = (typeof SLIDE_OUTS)[number];
/** Slides into a note: from below, from above. */
export const SLIDE_INS = ['sib', 'sia'] as const;
export type SlideIn = (typeof SLIDE_INS)[number];

/**
 * A grace beat: an ornament with no time of its own in the bar, played before (or,
 * `onBeat`, on) the beat that holds it. It is a beat in every other way (notes with
 * techniques, a length that sets how fast it is, dots, tuplets, a chord name).
 */
export interface GraceBeat extends Omit<EditBeat, 'graces'> {
  onBeat?: true;
}

/** Note techniques the model holds; the order is the order they are written in. */
export const FX_ORDER = ['h', 'v', 'pm', 'lr', 'g', 'ac', 'hac', 'st', 'nh'] as const;
export type Technique = (typeof FX_ORDER)[number];

export interface EditBeat {
  dur: Duration;
  dots: 0 | 1 | 2;
  /** 0 = no tuplet, else the tuplet size (3 = triplet). */
  tuplet: number;
  /** Normal-note count when it isn't the usual one (a 4:3 tuplet); else omitted. */
  tupletDen?: number;
  rest: boolean;
  notes: EditNote[];
  /**
   * Chord name written above the beat (rests too). A file's spelling is kept as
   * written; a typed one is stored in the family spelling (ops.setChord).
   */
  chord?: string;
  /**
   * Grace beats that lead into this beat, in playing order. They take no time in the
   * bar (bar sums never count them), and a rest never has any (ops keep it so).
   */
  graces?: GraceBeat[];
}

/**
 * A rest an op may use up as free time. A rest with a chord name over it is content,
 * like a note — and so is anything else a later phase hangs on a beat: add it HERE,
 * not in each op (ops.resizeBeat, ops.insertBeat and barOps.setMeter all ask this).
 */
export function isPadding(b: EditBeat): boolean {
  return b.rest && !b.chord && !b.graces?.length;
}

export interface TimeSig {
  num: number;
  den: number;
}

/** A key signature: −7 (Cb / ab) … +7 (C# / a#) sharps; `minor` for a minor key. */
export interface KeySig {
  fifths: number;
  minor?: true;
}

/** A section mark (rehearsal letter and/or name). */
export interface Section {
  marker: string;
  text: string;
}

/**
 * Bar marks that belong to the whole score at that bar (AlphaTab's master bar):
 * every track's bar at an index holds the same values, and ops set them on all
 * tracks together (as with `timeSig`).
 */
export const BAR_MARK_KEYS = ['key', 'repeatStart', 'repeatEnd', 'endings', 'section', 'tempo'] as const;

/** The score-wide marks of one bar (see BAR_MARK_KEYS). */
export type MasterMarks = Pick<EditBar, (typeof BAR_MARK_KEYS)[number]>;

export interface EditBar {
  timeSig: TimeSig;
  /** Key from this bar on; absent = C major. Held on every bar, like `timeSig`. */
  key?: KeySig;
  /** A repeat starts at this bar. */
  repeatStart?: true;
  /** A repeat ends at this bar, played this many times in all (2 or more). */
  repeatEnd?: number;
  /** Alternate endings this bar belongs to (1-based, sorted). */
  endings?: number[];
  section?: Section;
  /** A tempo change (BPM) at the start of this bar. Bar 1's tempo is the score's `tempo`. */
  tempo?: number;
  beats: EditBeat[];
  /**
   * A second voice from an opened file. Read-only: no op edits it, every op on the
   * bar keeps it as it is (Delete bar removes it with the bar). Omitted when the
   * file's voice 2 has no notes in this bar.
   */
  voice2?: EditBeat[];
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

export const MAX_ENDING = 8;
export const MAX_REPEAT = 8;
export const METER_DENOMINATORS = [1, 2, 4, 8, 16, 32] as const;

const MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_KEYS = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];

/** "G", "Bb", "F#m" — the key's name for the screen. */
export function keyName(k: KeySig | undefined): string {
  const f = Math.max(-7, Math.min(7, Math.round(k?.fifths ?? 0)));
  return k?.minor ? `${MINOR_KEYS[f + 7]}m` : MAJOR_KEYS[f + 7];
}

export function sameKey(a: KeySig | undefined, b: KeySig | undefined): boolean {
  return (a?.fifths ?? 0) === (b?.fifths ?? 0) && Boolean(a?.minor) === Boolean(b?.minor);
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
