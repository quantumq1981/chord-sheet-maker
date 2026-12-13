// chordsFromNotes.ts — chord names from the notes heard in a stretch of time (pure, W6 part 2).
//
// The notes sounding in [from, to) make a pitch-class profile (each note weighs its
// time inside the stretch × its loudness; a class with half the strongest's weight or
// more counts 1, weaker ones in proportion, and under a tenth they are dropped as
// passing noise). Every root × quality below
// is scored: tones in the chord count for, tones outside count against, a chord tone not
// heard at all costs 0.6, richer qualities cost a little, and the lowest note being the
// root earns 0.5. A seventh chord needs its seventh at 0.5 or more. The best chord needs a score of 2 (about a clear triad), so a melody
// line or a single note gets no name. A lowest note that is a chord tone but not the
// root makes a slash chord (C/E). Roots use the family spelling (Bb C# Eb F# Ab).

export interface TimedNote {
  start: number;
  end: number;
  midi: number;
  amp: number;
}

export const ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

interface Quality {
  suffix: string;
  tones: readonly number[];
  cost: number;
}

export const QUALITIES: readonly Quality[] = [
  { suffix: '', tones: [0, 4, 7], cost: 0 },
  { suffix: 'm', tones: [0, 3, 7], cost: 0 },
  { suffix: '7', tones: [0, 4, 7, 10], cost: 0.15 },
  { suffix: 'maj7', tones: [0, 4, 7, 11], cost: 0.15 },
  { suffix: 'm7', tones: [0, 3, 7, 10], cost: 0.15 },
  { suffix: 'sus4', tones: [0, 5, 7], cost: 0.2 },
  { suffix: 'sus2', tones: [0, 2, 7], cost: 0.2 },
  { suffix: 'dim', tones: [0, 3, 6], cost: 0.25 },
  { suffix: '5', tones: [0, 7], cost: 0.1 },
];

/** Lowest score a chord needs to be named. */
export const MIN_CHORD_SCORE = 2;
const FLOOR = 0.1;
/** A class at least this share of the strongest counts fully (an octave-doubled root doesn't hide the fifth). */
const FULL = 0.5;
const MISSING_COST = 0.6;
const ROOT_IN_BASS = 0.5;
/** A seventh chord's seventh must be at least this strong. */
const SEVENTH_MIN = 0.5;

export interface Profile {
  /** 12 pitch classes, C first, 0…1 (all 0 when nothing sounds). */
  chroma: number[];
  /** The pitch class of the lowest note that sounds through a good part of the stretch. */
  bass: number | null;
}

const pc = (midi: number) => ((Math.round(midi) % 12) + 12) % 12;

export function profileOf(notes: readonly TimedNote[], from: number, to: number): Profile {
  const chroma = new Array<number>(12).fill(0);
  const len = to - from;
  if (!(len > 0)) return { chroma, bass: null };
  let bassMidi = Infinity;
  for (const n of notes) {
    const overlap = Math.min(n.end, to) - Math.max(n.start, from);
    if (overlap <= 0) continue;
    chroma[pc(n.midi)] += overlap * Math.max(0, n.amp);
    if (overlap >= 0.25 * len && n.midi < bassMidi) bassMidi = n.midi;
  }
  const max = Math.max(...chroma);
  if (max <= 0) return { chroma: chroma.fill(0), bass: null };
  const scaled = chroma.map((v) => (v / max < FLOOR ? 0 : Math.min(1, v / (FULL * max))));
  return { chroma: scaled, bass: Number.isFinite(bassMidi) ? pc(bassMidi) : null };
}

/** The best chord for a profile, or null (too few tones / nothing clear). */
export function nameChord(p: Profile): string | null {
  if (p.chroma.filter((v) => v > 0).length < 2) return null;
  let best: { score: number; name: string } | null = null;
  for (let root = 0; root < 12; root++) {
    if (p.chroma[root] <= 0) continue;
    for (const q of QUALITIES) {
      // A seventh chord needs its seventh clearly heard, not a passing note.
      if (q.tones.length > 3 && p.chroma[(root + q.tones[3]) % 12] < SEVENTH_MIN) continue;
      const set = new Set(q.tones.map((t) => (root + t) % 12));
      let inside = 0;
      let outside = 0;
      let missing = 0;
      for (let k = 0; k < 12; k++) {
        if (set.has(k)) {
          inside += p.chroma[k];
          if (p.chroma[k] <= 0) missing++;
        } else outside += p.chroma[k];
      }
      let score = inside - outside - MISSING_COST * missing - q.cost;
      if (p.bass === root) score += ROOT_IN_BASS;
      let name = `${ROOT_NAMES[root]}${q.suffix}`;
      if (p.bass !== null && p.bass !== root && set.has(p.bass)) name += `/${ROOT_NAMES[p.bass]}`;
      if (!best || score > best.score + 1e-9) best = { score, name };
    }
  }
  return best && best.score >= MIN_CHORD_SCORE ? best.name : null;
}

/** The chord heard in [from, to), or null. */
export function chordIn(notes: readonly TimedNote[], from: number, to: number): string | null {
  return nameChord(profileOf(notes, from, to));
}
