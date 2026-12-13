// notesFromAudio.ts — notes heard in a recording → a tab (pure, Phase W6 part 2).
//
// The heard notes (Basic Pitch, basicPitch.ts) are cleaned first: notes the track can't
// play are left out, so are notes much quieter than the rest (the model's faint guesses)
// and notes an octave, an octave and a fifth or two octaves above a louder note that
// starts with them (overtones heard as notes). Then, as the person chose:
//   - "notes": the notes become a take at the chosen tempo and go through the SAME code
//     as a live take or a MIDI file (liveTake.recordTake → midiFile.notesToBars): the
//     16th / eighth-triplet grid, one voice, string-and-fret choice, ties, a report. Chord
//     names are added where a chord is clearly heard (chordsFromNotes), only where it
//     changes, at the start of each bar or half bar.
//   - "chords": only the chords are kept, one per bar or half bar, and written as a
//     progression in a picked pattern (progression.writeProgression: voicings, names).
// The recording's first note is bar 1, beat 1. Nothing here throws but the sentences of
// `checkOptions` and "nothing was heard".

import { formatChordName } from '../chordGrammar/chordGrammar.js';
import { MAX_MIDI_CAPO, instrumentFor } from '../write/midiFile';
import { recordTake, takeSummary, MAX_TAKE_BARS, type TakeEvent, type TakeReport } from '../write/liveTake';
import { barCapacity, beatTicks, emptyBar, MAX_FRET, TICKS_PER_QUARTER, type Cursor, type EditScore, type TimeSig } from '../write/model';
import { setChord } from '../write/ops';
import { isPatternId, type PatternId } from '../write/patterns';
import { writeProgression, type ProgBar, type ProgChord } from '../write/progression';
import { chordIn } from './chordsFromNotes';
import { MAX_BPM, MIN_BPM } from './tempoGuess';

/** One note heard in a recording; times in seconds, `amp` 0…1. */
export interface HeardNote {
  start: number;
  end: number;
  midi: number;
  amp: number;
}

export interface CleanReport {
  /** Below the lowest open string or above the top string's 24th fret (with the capo). */
  outOfRange: number;
  /** Under QUIET_RATIO of the recording's loud notes. */
  quiet: number;
  /** An octave (or 12th, 2 octaves) over a louder note starting with it. */
  overtones: number;
}

/** A note quieter than this share of the 90th-percentile loudness is a faint guess. */
export const QUIET_RATIO = 0.5;
/** Intervals (semitones) at which a quieter note over a louder one is taken as its overtone. */
export const OVERTONE_STEPS: readonly number[] = [12, 19, 24];
/** Starts this close count as together (a strum's spread). */
const TOGETHER_SEC = 0.06;
/** An overtone is at most this loud relative to the note under it. */
const OVERTONE_RATIO = 0.7;
/** Longest recording read (the model's memory grows with it). */
export const MAX_AUDIO_SECONDS = 300;

/** The notes a track can hold: open strings + capo up to the top string's 24th fret. */
export function trackRange(tuning: readonly number[], capo: number): { minMidi: number; maxMidi: number } {
  return { minMidi: Math.min(...tuning) + capo, maxMidi: Math.max(...tuning) + capo + MAX_FRET };
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
}

export function cleanNotes(notes: readonly HeardNote[], range: { minMidi: number; maxMidi: number }): { notes: HeardNote[]; report: CleanReport } {
  const report: CleanReport = { outOfRange: 0, quiet: 0, overtones: 0 };
  const valid = notes.filter((n) => Number.isFinite(n.start) && Number.isFinite(n.end) && n.end > n.start && Number.isFinite(n.midi));
  const inRange = valid.filter((n) => {
    const ok = n.midi >= range.minMidi && n.midi <= range.maxMidi;
    if (!ok) report.outOfRange++;
    return ok;
  });
  const loud = percentile(inRange.map((n) => n.amp), 0.9);
  const audible = inRange.filter((n) => {
    const ok = n.amp >= QUIET_RATIO * loud;
    if (!ok) report.quiet++;
    return ok;
  });
  const kept = audible.filter((n) => {
    const under = audible.some(
      (m) =>
        m !== n &&
        OVERTONE_STEPS.includes(n.midi - m.midi) &&
        Math.abs(m.start - n.start) <= TOGETHER_SEC &&
        n.amp <= OVERTONE_RATIO * m.amp,
    );
    if (under) report.overtones++;
    return !under;
  });
  return { notes: kept.sort((a, b) => a.start - b.start || a.midi - b.midi), report };
}

export type AudioMode = 'notes' | 'chords';

export interface AudioReadOptions {
  title: string;
  bpm: number;
  ts: TimeSig;
  /** Open strings, MIDI, low → high (4–8 strings). */
  tuning: number[];
  capo: number;
  mode: AudioMode;
  /** How "chords" mode plays them. */
  pattern: PatternId;
}

export interface AudioReadResult {
  score: EditScore;
  cursor: Cursor;
  mode: AudioMode;
  bars: number;
  /** Notes written ("notes" mode). */
  notes: number;
  /** Chord names written. */
  chords: number;
  clean: CleanReport;
  /** Notes starting after the last bar a score may hold (MAX_TAKE_BARS), left out. */
  pastEnd: number;
  /** The take's own report ("notes" mode). */
  take?: TakeReport;
}

/** A sentence for options that can't be used, else null. */
export function checkOptions(o: AudioReadOptions): string | null {
  if (!Number.isFinite(o.bpm) || o.bpm < MIN_BPM || o.bpm > MAX_BPM) return `The tempo must be ${MIN_BPM}–${MAX_BPM} BPM.`;
  if (!Number.isInteger(o.ts.num) || o.ts.num < 1 || o.ts.num > 32 || ![2, 4, 8, 16].includes(o.ts.den)) return 'Choose a meter such as 4/4, 3/4 or 6/8.';
  if (o.tuning.length < 4 || o.tuning.length > 8 || o.tuning.some((m) => !Number.isInteger(m) || m < 0 || m > 127)) return 'Choose a tuning of 4 to 8 strings.';
  if (!Number.isInteger(o.capo) || o.capo < 0 || o.capo > MAX_MIDI_CAPO) return `The capo must be 0–${MAX_MIDI_CAPO}.`;
  if (o.mode !== 'notes' && o.mode !== 'chords') return 'Choose notes or chords.';
  if (!isPatternId(o.pattern)) return 'Choose how the chords are played.';
  return null;
}

/** Seconds per bar at the options' tempo and meter. */
export function barSeconds(ts: TimeSig, bpm: number): number {
  return (barCapacity(ts) / TICKS_PER_QUARTER) * (60 / bpm);
}

/** A bar is named per half when its beats split evenly in two (4/4, 2/4, 6/8, 12/8 …). */
export function splitsInHalf(ts: TimeSig): boolean {
  return ts.num % 2 === 0;
}

function blank(o: AudioReadOptions): EditScore {
  return {
    title: o.title.trim() || 'Untitled',
    artist: '',
    tempo: Math.round(o.bpm),
    tracks: [{ name: instrumentFor(o.tuning), tuning: [...o.tuning], capo: o.capo, bars: [emptyBar(o.ts)] }],
  };
}

/** Chord per bar / half bar, from `start` (seconds) for `bars` bars; null where none is clear. */
function chordsPerSlot(notes: HeardNote[], start: number, bars: number, o: AudioReadOptions): (string | null)[][] {
  const len = barSeconds(o.ts, o.bpm);
  const halves = splitsInHalf(o.ts);
  const out: (string | null)[][] = [];
  for (let b = 0; b < bars; b++) {
    const from = start + b * len;
    out.push(halves ? [chordIn(notes, from, from + len / 2), chordIn(notes, from + len / 2, from + len)] : [chordIn(notes, from, from + len)]);
  }
  return out;
}

/**
 * The heard notes as a one-track score. Throws a sentence for bad options or when
 * nothing the track can play was heard.
 */
export function audioToEditScore(heard: readonly HeardNote[], o: AudioReadOptions): AudioReadResult {
  const bad = checkOptions(o);
  if (bad) throw new Error(bad);
  const { notes: cleaned, report: clean } = cleanNotes(heard, trackRange(o.tuning, o.capo));
  if (!cleaned.length) {
    throw new Error(heard.length ? 'Nothing the track can play was heard in the recording.' : 'No notes were heard in the recording.');
  }
  const start = cleaned[0].start;
  const cursor: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
  // At most MAX_TAKE_BARS bars (a long recording at a fast tempo or in a short meter can
  // need more): notes starting after them are left out and counted, never silently.
  const capEnd = start + MAX_TAKE_BARS * barSeconds(o.ts, o.bpm);
  const notes = cleaned.filter((n) => n.start < capEnd).map((n) => ({ ...n, end: Math.min(n.end, capEnd) }));
  const pastEnd = cleaned.length - notes.length;
  const lastEnd = Math.max(...notes.map((n) => n.end));
  const barsHeard = Math.min(MAX_TAKE_BARS, Math.max(1, Math.ceil((lastEnd - start) / barSeconds(o.ts, o.bpm) - 1e-6)));

  if (o.mode === 'chords') {
    const slots = chordsPerSlot(notes, start, barsHeard, o);
    let last = -1;
    slots.forEach((s, i) => { if (s.some((c) => c)) last = i; });
    if (last < 0) throw new Error('No chords were heard: try "Notes and chords".');
    const progBars: ProgBar[] = [];
    let prev: string | null = null;
    for (const s of slots.slice(0, last + 1)) {
      // A new chord where one is heard; otherwise the one before goes on (N.C. before the first).
      progBars.push({ slots: s.map((c): ProgChord => (c && c !== prev ? (prev = c) : prev === null ? null : 'hold')) });
    }
    const r = writeProgression(blank(o), cursor, { bars: progBars, errors: [] }, o.pattern, 0);
    if (r.error) throw new Error(r.error);
    const named = r.score.tracks[0].bars.reduce((k, bar) => k + bar.beats.filter((b) => b.chord && b.chord !== 'N.C.').length, 0);
    return { score: r.score, cursor: { ...cursor }, mode: 'chords', bars: r.score.tracks[0].bars.length, notes: 0, chords: named, clean, pastEnd };
  }

  // Notes: a take whose first downbeat is the first note.
  const events: TakeEvent[] = notes.flatMap((n) => [
    { kind: 'on' as const, midi: n.midi, time: n.start * 1000 },
    { kind: 'off' as const, midi: n.midi, time: n.end * 1000 },
  ]);
  const take = recordTake(blank(o), cursor, events, { startMs: start * 1000, stopMs: lastEnd * 1000, bpm: o.bpm });
  if (take.error) throw new Error(take.error);
  let score = take.score;
  let chords = 0;
  let prev: string | null = null;
  const slots = chordsPerSlot(notes, start, score.tracks[0].bars.length, o);
  slots.forEach((s, bi) => {
    const bar = score.tracks[0].bars[bi];
    const half = barCapacity(bar.timeSig) / 2;
    s.forEach((name, si) => {
      if (!name || name === prev) return;
      // The beat that starts the slot (a half bar with no beat starting on it gets no name).
      let tick = 0;
      let beat = -1;
      for (let j = 0; j < bar.beats.length; j++) {
        if (tick === si * half) { beat = j; break; }
        tick += beatTicks(bar.beats[j]);
      }
      if (beat < 0) return;
      const r = setChord(score, { track: 0, bar: bi, beat, string: 0 }, formatChordName(name) ?? name);
      if (r.error) return;
      score = r.score;
      prev = name;
      chords++;
    });
  });
  return { score, cursor: { ...cursor }, mode: 'notes', bars: take.report.bars, notes: take.report.notes, chords, clean, pastEnd, take: take.report };
}

/** One line for the toast. */
export function audioSummary(r: AudioReadResult): string {
  // Overtones and faint guesses are the model's noise, not the player's notes: not named.
  const n = r.clean.outOfRange;
  const range = n ? ` Also left out: ${n} note${n === 1 ? '' : 's'} out of the track's range.` : '';
  const past = r.pastEnd ? ` Only the first ${MAX_TAKE_BARS} bars fit: ${r.pastEnd} note${r.pastEnd === 1 ? '' : 's'} after them ${r.pastEnd === 1 ? 'was' : 'were'} left out.` : '';
  const heard = range + past;
  if (r.mode === 'chords') {
    return `Read ${r.chords} chord${r.chords === 1 ? '' : 's'} into ${r.bars} bar${r.bars === 1 ? '' : 's'}.${heard}`;
  }
  const names = r.chords ? ` Named ${r.chords} chord${r.chords === 1 ? '' : 's'}.` : '';
  return `${r.take ? takeSummary(r.take) : `Read ${r.notes} notes.`}${names}${heard}`.replace(/^Recorded/, 'Read');
}
