// liveTake.ts — a live take from a MIDI keyboard into the Write model (pure, Phase W3 part 2).
//
// Record: a count-in bar of clicks, then the player plays freely with the click; Stop
// turns what was played into bars from the cursor's bar on. The notes go through the
// same code as a MIDI file (midiFile.notesToBars): the same grid (16ths, or eighth
// triplets in a beat played in triplets), one voice, Viterbi strings and frets, ties.
//
// Time: note times are milliseconds on one clock (performance.now(), which Web MIDI's
// event.timeStamp also uses); `startMs` is the take's first downbeat (the end of the
// count-in). The take keeps one tempo: the one in force at the cursor's bar.

import { buildGrids, notesToBars, type BarsReport } from './midiFile';
import { barCapacity, emptyBar, TICKS_PER_QUARTER, type Cursor, type EditBar, type EditScore, type KeySig, type TimeSig } from './model';
import { clampCursor } from './ops';

export interface TakeEvent {
  kind: 'on' | 'off';
  midi: number;
  /** Milliseconds, on the same clock as `startMs`. */
  time: number;
}

export interface TakeReport extends BarsReport {
  /** Bars the take was written into. */
  bars: number;
  /** Notes played during the count-in (left out). */
  early: number;
}

export interface TakeResult {
  score: EditScore;
  cursor: Cursor;
  report: TakeReport;
  error?: string;
}

/** A note played up to this much before the first downbeat counts as on it. */
const EARLY_MS = 120;
/** Longest take, in bars (a forgotten Stop doesn't write a thousand empty bars). */
export const MAX_TAKE_BARS = 256;

/** The tempo in force at a bar: the last bar tempo up to it, else the score's. */
export function tempoAt(score: EditScore, track: number, bar: number): number {
  const bars = score.tracks[track]?.bars ?? [];
  for (let i = Math.min(bar, bars.length - 1); i >= 1; i--) if (bars[i]?.tempo) return bars[i].tempo!;
  return score.tempo || 120;
}

/** Pair note-ons and note-offs into notes (ms); a key still down at `stopMs` ends there. */
export function pairTake(events: TakeEvent[], stopMs: number): { midi: number; on: number; off: number }[] {
  const open = new Map<number, number[]>();
  const out: { midi: number; on: number; off: number }[] = [];
  for (const e of [...events].sort((a, b) => a.time - b.time)) {
    if (e.kind === 'on') {
      if (!open.has(e.midi)) open.set(e.midi, []);
      open.get(e.midi)!.push(out.length);
      out.push({ midi: e.midi, on: e.time, off: NaN });
    } else {
      const i = open.get(e.midi)?.shift();
      if (i !== undefined) out[i].off = e.time;
    }
  }
  for (const n of out) if (!Number.isFinite(n.off)) n.off = Math.max(n.on, stopMs);
  return out;
}

/** Clicks per bar and the click length (ms): beats in simple time, dotted quarters in 6/8, 9/8, 12/8. */
export function clickPlan(ts: TimeSig, bpm: number): { clicks: number; ms: number } {
  const quarterMs = 60000 / bpm;
  const compound = ts.den === 8 && ts.num % 3 === 0 && ts.num > 3;
  if (compound) return { clicks: ts.num / 3, ms: quarterMs * 1.5 };
  return { clicks: ts.num, ms: (quarterMs * 4) / ts.den };
}

/** The bar length in ms. */
export const barMs = (ts: TimeSig, bpm: number) => (barCapacity(ts) / TICKS_PER_QUARTER) * (60000 / bpm);

/**
 * Write a take into the cursor's track from the cursor's bar on: those bars' beats are
 * replaced (their meter, key and other marks stay; a read-only voice 2 there goes),
 * and bars are added to every track when the take runs past the end. One undo step.
 */
export function recordTake(score: EditScore, cursor: Cursor, events: TakeEvent[], opts: { startMs: number; stopMs: number; bpm?: number }): TakeResult {
  const c = clampCursor(score, { ...cursor, beat: 0 });
  const empty: TakeReport = { bars: 0, early: 0, notes: 0, moved: 0, cut: 0, outOfRange: 0, crowded: 0 };
  const track = score.tracks[c.track];
  if (!track) return { score, cursor: c, report: empty, error: 'There is no track to record into.' };
  const bpm = opts.bpm ?? tempoAt(score, c.track, c.bar);
  const toTicks = (ms: number) => ((ms - opts.startMs) / 60000) * bpm * TICKS_PER_QUARTER;

  const report: TakeReport = { ...empty };
  const notes: { start: number; end: number; midi: number }[] = [];
  for (const n of pairTake(events, opts.stopMs)) {
    if (n.on < opts.startMs - EARLY_MS) { report.early++; continue; }
    const start = Math.max(0, toTicks(n.on));
    notes.push({ start, end: Math.max(start + 1, toTicks(n.off)), midi: n.midi });
  }
  if (!notes.length) {
    return { score, cursor: c, report, error: report.early ? 'Only the count-in had notes: play after it.' : 'Nothing was played.' };
  }

  // Bars from the cursor's bar on, in their own meters (the last meter past the end).
  // Enough bars for every note's start, and for its end unless that only grazes a bar line.
  const needTo = Math.max(Math.max(...notes.map((n) => n.end)) - TICKS_PER_QUARTER / 8, Math.max(...notes.map((n) => n.start)) + 1);
  const barStarts: { tick: number; ts: TimeSig }[] = [];
  let t = 0;
  let ts = track.bars[c.bar].timeSig;
  for (let i = 0; t < needTo && i < MAX_TAKE_BARS; i++) {
    ts = track.bars[c.bar + i]?.timeSig ?? ts;
    barStarts.push({ tick: t, ts });
    t += barCapacity(ts);
  }
  if (!barStarts.length) barStarts.push({ tick: 0, ts });
  const songEnd = barStarts[barStarts.length - 1].tick + barCapacity(barStarts[barStarts.length - 1].ts);
  const kept = notes.filter((n) => n.start < songEnd).map((n) => ({ ...n, end: Math.min(n.end, songEnd) }));
  const grids = buildGrids(barStarts, kept.map((n) => n.start));
  const written = notesToBars(kept, grids, track.tuning, track.capo, report);
  report.bars = written.length;

  // Into the score: replace the cursor track's bars, add bars to every track past the end.
  const need = c.bar + written.length;
  const keyAt = (bars: EditBar[], i: number): KeySig | undefined => bars[Math.min(i, bars.length - 1)]?.key;
  const tracks = score.tracks.map((tr, ti) => {
    const bars = [...tr.bars];
    while (bars.length < need) {
      const i = bars.length;
      const key = keyAt(bars, i - 1);
      const meter = grids[i - c.bar]?.ts ?? bars[i - 1].timeSig;
      bars.push(key ? { ...emptyBar(meter), key: { ...key } } : emptyBar(meter));
    }
    if (ti === c.track) {
      written.forEach((w, i) => {
        const { voice2: _v2, ...old } = bars[c.bar + i];
        bars[c.bar + i] = { ...old, beats: w.beats };
      });
    }
    return { ...tr, bars };
  });
  return { score: { ...score, tracks }, cursor: c, report };
}

/** One line for the toast. */
export function takeSummary(r: TakeReport): string {
  let s = `Recorded ${r.notes} note${r.notes === 1 ? '' : 's'} into ${r.bars} bar${r.bars === 1 ? '' : 's'}`;
  const left: string[] = [];
  if (r.early) left.push(`${r.early} played in the count-in`);
  if (r.outOfRange) left.push(`${r.outOfRange} out of the track's range`);
  if (r.crowded) left.push(`${r.crowded} that couldn't be fingered with the rest of the chord`);
  if (r.cut) left.push(`${r.cut} held note${r.cut === 1 ? '' : 's'} cut where the next chord starts`);
  if (left.length) s += `. Left out: ${left.join(', ')}`;
  if (r.moved) s += `. ${r.moved} moved to the nearest 16th or triplet`;
  return `${s}.`;
}
