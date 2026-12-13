// patterns.ts — how a chord is played across its time (pure, Phase W5 "Type chords").
//
// A pattern is a list of HITS inside one chord's span of a bar: when a hit starts
// (bar-relative ticks, on the bar's grid so the pattern stays in time when a chord
// changes mid-bar) and which notes of the voicing it plays (indices, low → high;
// 0 = the bass). A hit lasts until the next one or the end of the span. The first
// hit is always at the span's start, so every chord is heard where it is written.

import { barCapacity, TICKS_PER_QUARTER, type TimeSig } from './model';

export const PATTERN_IDS = ['block', 'quarters', 'eighths', 'pop', 'arpeggio', 'bass-chord', 'travis'] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

export const PATTERNS: readonly { id: PatternId; label: string; hint: string }[] = [
  { id: 'block', label: 'Held chords', hint: 'One chord held for its whole length' },
  { id: 'quarters', label: 'Strum on the beat', hint: 'Every beat' },
  { id: 'eighths', label: 'Strum in eighths', hint: 'Every half beat' },
  { id: 'pop', label: 'Pop strum', hint: 'D · D U · U D U' },
  { id: 'arpeggio', label: 'Picked (arpeggio)', hint: 'Bass, then the top strings up and down' },
  { id: 'bass-chord', label: 'Bass and chord', hint: 'Bass note, chord, bass note, chord' },
  { id: 'travis', label: 'Fingerpicked (Travis)', hint: 'Alternating thumb with the top strings' },
];

export const isPatternId = (x: unknown): x is PatternId => typeof x === 'string' && (PATTERN_IDS as readonly string[]).includes(x);

export interface Hit {
  at: number;
  pick: number[];
}

const EIGHTH = TICKS_PER_QUARTER / 2;
/** Pop strum onsets, in eighths of a four-beat cycle: 1, 2, 2&, 3&, 4, 4&. */
const POP = new Set([0, 2, 3, 5, 6, 7]);

/** The beat of a meter: a dotted quarter in 6/8, 9/8, 12/8; else one note of the denominator. */
export function beatLength(ts: TimeSig): number {
  if (ts.den === 8 && ts.num % 3 === 0 && ts.num > 3) return TICKS_PER_QUARTER * 1.5;
  return (TICKS_PER_QUARTER * 4) / ts.den;
}

/** Grid points of `step` (bar-aligned) inside [start, end), the start always first. */
function points(start: number, end: number, step: number): number[] {
  const out = [start];
  for (let t = Math.ceil((start + 1) / step) * step; t < end; t += step) out.push(t);
  return out;
}

/** The hits of `pattern` in the span [start, end) of a bar, for a voicing of `count` notes. */
export function patternHits(pattern: PatternId, ts: TimeSig, start: number, end: number, count: number): Hit[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const uppers = all.slice(1);
  const bass = [0];
  const top = (k: number) => (uppers.length ? [uppers[Math.max(0, uppers.length - k)]] : bass);
  const step = Math.min(EIGHTH, barCapacity(ts));
  switch (pattern) {
    case 'block':
      return [{ at: start, pick: all }];
    case 'quarters':
      return points(start, end, beatLength(ts)).map((at) => ({ at, pick: all }));
    case 'eighths':
      return points(start, end, step).map((at) => ({ at, pick: all }));
    case 'pop':
      return points(start, end, step)
        .filter((at, i) => i === 0 || POP.has(Math.round(at / EIGHTH) % 8))
        .map((at) => ({ at, pick: all }));
    case 'arpeggio': {
      const run = uppers.slice(-3);
      const cycle = run.length >= 2 ? [...run, ...run.slice(1, -1).reverse()] : run;
      return points(start, end, step).map((at, i) => ({ at, pick: i === 0 || !cycle.length ? bass : [cycle[(i - 1) % cycle.length]] }));
    }
    case 'bass-chord':
      return points(start, end, beatLength(ts)).map((at, i) => ({ at, pick: i % 2 === 0 || !uppers.length ? bass : uppers }));
    case 'travis': {
      const second = count > 1 ? [1] : bass;
      return points(start, end, step).map((at, i) => {
        if (i === 0) return { at, pick: count > 1 ? [0, count - 1] : bass };
        if (i % 2 === 0) return { at, pick: (i / 2) % 2 === 0 ? bass : second };
        return { at, pick: ((i - 1) / 2) % 2 === 0 ? top(1) : top(2) };
      });
    }
  }
}
