// summary.ts — the compact view of a score that the Ask agent reads (Phase W5 part 2).
//
// Claude doesn't need (and shouldn't pay tokens for) every fret: it needs the shape of
// the song — tracks and tunings, and per bar the meter, key, marks, chord names and
// whether there are notes. Marks are listed only where they change. Long scores list
// their first MAX_SUMMARY_BARS bars and say how many more there are. Pure.

import { isPadding, keyName, midiName, sameKey, type Cursor, type EditBar, type EditScore, type EditTrack } from '../write/model';
import { TUNINGS } from '../write/templates';
import { isBassTrack } from '../write/voicing';

export const MAX_SUMMARY_BARS = 300;

export interface BarSummary {
  bar: number;
  meter?: string;
  key?: string;
  tempo?: number;
  section?: string;
  repeat_start?: true;
  repeat_end?: number;
  endings?: number[];
  /** Chord names in this bar, in order (from the cursor's track, else the first track that has some). */
  chords?: string[];
  /** Notes in the cursor's track. */
  notes: number;
}

export interface ScoreSummary {
  title: string;
  artist: string;
  tempo: number;
  cursor: { track: number; bar: number };
  tracks: { track: number; name: string; strings: number; tuning: string; tuning_preset: string | null; capo: number; bass: boolean }[];
  bar_count: number;
  bars: BarSummary[];
  bars_not_listed?: number;
}

function presetLabel(t: EditTrack): string | null {
  return TUNINGS.find((p) => p.tuning.length === t.tuning.length && p.tuning.every((m, i) => m === t.tuning[i]))?.label ?? null;
}

const chordsOf = (b: EditBar | undefined): string[] => (b ? b.beats.flatMap((x) => (x.chord ? [x.chord] : [])) : []);

/** The summary as an object (tests read this; Claude gets `scoreSummary`'s JSON). */
export function summarize(score: EditScore, cursor: Cursor): ScoreSummary {
  const ti = Math.max(0, Math.min(cursor.track, score.tracks.length - 1));
  const main = score.tracks[ti];
  const n = main?.bars.length ?? 0;
  const bars: BarSummary[] = [];
  const listed = Math.min(n, MAX_SUMMARY_BARS);
  for (let i = 0; i < listed; i++) {
    const b = main.bars[i];
    const prev = i > 0 ? main.bars[i - 1] : undefined;
    const row: BarSummary = { bar: i + 1, notes: b.beats.reduce((s, x) => s + x.notes.length, 0) };
    if (!prev || prev.timeSig.num !== b.timeSig.num || prev.timeSig.den !== b.timeSig.den) row.meter = `${b.timeSig.num}/${b.timeSig.den}`;
    if (!prev ? Boolean(b.key) : !sameKey(prev.key, b.key)) row.key = keyName(b.key);
    if (b.tempo !== undefined && i > 0) row.tempo = b.tempo;
    if (b.section) row.section = [b.section.marker, b.section.text].filter(Boolean).join(' ');
    if (b.repeatStart) row.repeat_start = true;
    if (b.repeatEnd) row.repeat_end = b.repeatEnd;
    if (b.endings?.length) row.endings = [...b.endings];
    let chords = chordsOf(b);
    if (!chords.length) chords = score.tracks.map((t) => chordsOf(t.bars[i])).find((c) => c.length) ?? [];
    if (chords.length) row.chords = chords;
    bars.push(row);
  }
  return {
    title: score.title,
    artist: score.artist,
    tempo: score.tempo,
    cursor: { track: ti + 1, bar: Math.min(cursor.bar, Math.max(0, n - 1)) + 1 },
    tracks: score.tracks.map((t, i) => ({
      track: i + 1,
      name: t.name,
      strings: t.tuning.length,
      tuning: t.tuning.map(midiName).join(' '),
      tuning_preset: presetLabel(t),
      capo: t.capo,
      bass: isBassTrack(t),
    })),
    bar_count: n,
    bars,
    ...(n > listed ? { bars_not_listed: n - listed } : {}),
  };
}

/** True when no track has a note or chord name anywhere (a blank template). */
export function isBlank(score: EditScore): boolean {
  return score.tracks.every((t) => t.bars.every((b) => b.beats.every(isPadding) && !b.voice2));
}

/** Compact JSON for Claude. */
export function scoreSummary(score: EditScore, cursor: Cursor): string {
  return JSON.stringify(summarize(score, cursor));
}
