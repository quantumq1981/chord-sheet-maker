// transpose.ts — move a whole score up or down by semitones (Phase W5 part 2, Ask).
//
// Tab is transposed by moving every fret (both voices, grace notes too): shapes and
// strings stay, which is what a player expects of a riff or a melody. Chord names
// and key signatures move with it, spelled the family way (Bb C# Eb F# Ab). A note
// that would leave the neck (below the open string, past fret 24) refuses the whole
// op, naming the bar — never an octave jump or a different string behind the
// user's back. Pure: never mutates, the same score back with an error on refusal.

import { cgNotePc, formatChordName, splitChordName } from '../chordGrammar/chordGrammar.js';
import type { EditBeat, EditScore, KeySig } from './model';
import { MAX_FRET } from './model';

/** Semitones a transpose may move: an octave either way. */
export const MAX_TRANSPOSE = 12;

const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Major-key signature for each tonic pitch class (family spelling: Db, Eb, F#, Ab, Bb). */
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
/** Minor-key signature for each tonic pitch class (bbm, c#m, ebm, f#m, g#m). */
const MINOR_FIFTHS = [-3, 4, -1, -6, 1, -4, 3, -2, 5, 0, -5, 2];

/** Tonic pitch class of a key signature. */
export function keyTonicPc(k: KeySig | undefined): number {
  const f = k?.fifths ?? 0;
  return mod12(f * 7 + (k?.minor ? 9 : 0));
}

/** The key `semitones` away, as the family spells it. */
export function transposeKey(k: KeySig | undefined, semitones: number): KeySig | undefined {
  const pc = mod12(keyTonicPc(k) + semitones);
  if (k?.minor) return { fifths: MINOR_FIFTHS[pc], minor: true };
  const fifths = MAJOR_FIFTHS[pc];
  return fifths === 0 ? undefined : { fifths };
}

/**
 * A chord name `semitones` away ("Am7" +2 → "Bm7", "A/C#" +1 → "Bb/D"). N.C. stays;
 * a name the grammar can't read is returned unchanged (a file's own text).
 */
export function transposeChordName(name: string, semitones: number): string {
  const split = splitChordName(name);
  if (!split || 'noChord' in split) return name;
  const root = PC_NAMES[mod12(split.rootPc + semitones)];
  const bassPc = split.bass ? cgNotePc(split.bass) : null;
  const bass = bassPc === null ? '' : `/${PC_NAMES[mod12(bassPc + semitones)]}`;
  return formatChordName(`${root}${split.written}${bass}`) ?? name;
}

export interface TransposeResult {
  score: EditScore;
  error?: string;
}

/** Move a beat's notes and chord name; null when a note leaves the neck. */
function moveBeat(b: EditBeat, n: number): EditBeat | null {
  const notes = b.notes.map((x) => ({ ...x, fret: x.fret + n }));
  if (notes.some((x) => x.fret < 0 || x.fret > MAX_FRET)) return null;
  let graces = b.graces;
  if (graces?.length) {
    const moved = graces.map((g) => ({ ...g, notes: g.notes.map((x) => ({ ...x, fret: x.fret + n })) }));
    if (moved.some((g) => g.notes.some((x) => x.fret < 0 || x.fret > MAX_FRET))) return null;
    graces = moved;
  }
  const out: EditBeat = { ...b, notes };
  if (graces) out.graces = graces;
  if (b.chord) out.chord = transposeChordName(b.chord, n);
  return out;
}

/** Transpose every track by `semitones` (−12 … 12; 0 is no change). */
export function transposeScore(score: EditScore, semitones: number): TransposeResult {
  if (!Number.isInteger(semitones) || Math.abs(semitones) > MAX_TRANSPOSE) {
    return { score, error: `Transpose by −${MAX_TRANSPOSE} to ${MAX_TRANSPOSE} semitones.` };
  }
  if (semitones === 0) return { score };
  const tracks = [];
  for (const t of score.tracks) {
    const bars = [];
    for (let bi = 0; bi < t.bars.length; bi++) {
      const bar = t.bars[bi];
      const beats: EditBeat[] = [];
      for (const b of bar.beats) {
        const m = moveBeat(b, semitones);
        if (!m) return { score, error: refusal(t.name, bi, semitones) };
        beats.push(m);
      }
      let voice2 = bar.voice2;
      if (voice2) {
        const moved: EditBeat[] = [];
        for (const b of voice2) {
          const m = moveBeat(b, semitones);
          if (!m) return { score, error: refusal(t.name, bi, semitones) };
          moved.push(m);
        }
        voice2 = moved;
      }
      const { key: _key, ...rest } = bar;
      const key = transposeKey(bar.key, semitones);
      const next = { ...rest, beats, ...(key ? { key } : {}) };
      if (voice2) next.voice2 = voice2;
      bars.push(next);
    }
    tracks.push({ ...t, bars });
  }
  return { score: { ...score, tracks } };
}

function refusal(track: string, bar: number, n: number): string {
  return n < 0
    ? `${track}, bar ${bar + 1}: a note would go below the open string. Transpose up instead, or write the chords again in the new key.`
    : `${track}, bar ${bar + 1}: a note would go past fret ${MAX_FRET}. Transpose down instead, or write the chords again in the new key.`;
}
