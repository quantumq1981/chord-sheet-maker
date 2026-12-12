// barOps.ts — bar marks and track settings (pure; Phase W2b part 2).
//
// Bar marks (meter, key, repeats, endings, section, tempo change) belong to the
// whole score at that bar: every op here sets them on the bar of EVERY track at
// that index, so tracks never disagree. Like ops.ts: inputs are never mutated,
// and an op that can't be done returns the same score plus an `error`.

import {
  barCapacity,
  beatTicks,
  exactRests,
  MAX_ENDING,
  MAX_FRET,
  MAX_REPEAT,
  METER_DENOMINATORS,
  sameKey,
  type Cursor,
  type EditBar,
  type EditScore,
  type KeySig,
  type TimeSig,
} from './model';
import { clampCursor, fail, ok, withTrack, type OpResult } from './ops';

/** Apply `f` to bar `bi` of every track. */
function onAllTracks(score: EditScore, bi: number, f: (b: EditBar) => EditBar): EditScore {
  return {
    ...score,
    tracks: score.tracks.map((t) => (bi < t.bars.length ? { ...t, bars: t.bars.map((b, i) => (i === bi ? f(b) : b)) } : t)),
  };
}

/** Copy of a bar without one optional mark. */
function without<K extends keyof EditBar>(b: EditBar, k: K): EditBar {
  const copy = { ...b };
  delete copy[k];
  return copy;
}

/** Indexes from `from` on while `same(bar)` holds in track 0 (the run a meter or key change covers). */
function runFrom(score: EditScore, from: number, same: (b: EditBar) => boolean): number[] {
  const bars = score.tracks[0]?.bars ?? [];
  const out: number[] = [];
  for (let i = from; i < bars.length && same(bars[i]); i++) out.push(i);
  return out;
}

// ─── meter ─────────────────────────────────────────────────────────────────

/**
 * Change the meter from the cursor's bar up to the next meter change. A bar that
 * gets longer is filled with rests at its end; a bar whose notes (either voice)
 * would no longer fit refuses the whole change.
 */
export function setMeter(score: EditScore, cursor: Cursor, ts: TimeSig): OpResult {
  if (!Number.isInteger(ts.num) || ts.num < 1 || ts.num > 32) return fail(score, cursor, 'A meter has 1 to 32 beats.');
  if (!(METER_DENOMINATORS as readonly number[]).includes(ts.den)) return fail(score, cursor, 'The beat note is 1, 2, 4, 8, 16 or 32.');
  const c = clampCursor(score, cursor);
  const old = score.tracks[0]?.bars[c.bar]?.timeSig;
  if (!old || (old.num === ts.num && old.den === ts.den)) return ok(score, c);
  const run = runFrom(score, c.bar, (b) => b.timeSig.num === old.num && b.timeSig.den === old.den);
  const cap = barCapacity(ts);
  /**
   * One voice's beats in the new meter: plain rests at the end go while the bar is
   * too long (a note or a chord name in the way refuses), then rests fill it out.
   */
  const refit = (beats: EditBar['beats'], bi: number): EditBar['beats'] | string => {
    const kept = [...beats];
    let total = kept.reduce((t, b) => t + beatTicks(b), 0);
    while (total > cap && kept.length && kept[kept.length - 1].rest && !kept[kept.length - 1].chord) {
      total -= beatTicks(kept.pop()!);
    }
    if (total > cap) return `Bar ${bi + 1} has more than ${ts.num}/${ts.den} in it: delete or shorten a beat first.`;
    const fill = exactRests(cap - total);
    return fill ? [...kept, ...fill] : `Bar ${bi + 1} can't be filled out to ${ts.num}/${ts.den} with rests.`;
  };
  let next = score;
  for (const bi of run) {
    for (let ti = 0; ti < next.tracks.length; ti++) {
      const bar = next.tracks[ti].bars[bi];
      if (!bar) continue;
      const beats = refit(bar.beats, bi);
      if (typeof beats === 'string') return fail(score, cursor, beats);
      let v2: EditBar['beats'] | undefined;
      if (bar.voice2) {
        const r = refit(bar.voice2, bi);
        if (typeof r === 'string') return fail(score, cursor, `${r} (second voice)`);
        v2 = r;
      }
      next = withTrack(next, ti, (t) => ({
        ...t,
        bars: t.bars.map((b, i) => (i === bi ? { ...b, timeSig: { ...ts }, beats, ...(v2 ? { voice2: v2 } : {}) } : b)),
      }));
    }
  }
  return ok(next, clampCursor(next, c));
}

// ─── key ───────────────────────────────────────────────────────────────────

/** Change the key from the cursor's bar up to the next key change. */
export function setKey(score: EditScore, cursor: Cursor, key: KeySig): OpResult {
  if (!Number.isInteger(key.fifths) || key.fifths < -7 || key.fifths > 7) {
    return fail(score, cursor, 'A key has 7 flats to 7 sharps.');
  }
  const c = clampCursor(score, cursor);
  const old = score.tracks[0]?.bars[c.bar]?.key;
  if (sameKey(old, key)) return ok(score, c);
  const norm: KeySig | undefined = key.fifths === 0 && !key.minor ? undefined : key.minor ? { fifths: key.fifths, minor: true } : { fifths: key.fifths };
  let next = score;
  for (const bi of runFrom(score, c.bar, (b) => sameKey(b.key, old))) {
    next = onAllTracks(next, bi, (b) => (norm ? { ...b, key: { ...norm } } : without(b, 'key')));
  }
  return ok(next, c);
}

// ─── repeats, endings, sections, tempo ─────────────────────────────────────

export function toggleRepeatStart(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const on = Boolean(score.tracks[0]?.bars[c.bar]?.repeatStart);
  return ok(onAllTracks(score, c.bar, (b) => (on ? without(b, 'repeatStart') : { ...b, repeatStart: true })), c);
}

/** End a repeat at the cursor's bar, played `times` in all; 0 (or 1) removes it. */
export function setRepeatEnd(score: EditScore, cursor: Cursor, times: number): OpResult {
  if (!Number.isInteger(times) || times < 0 || times > MAX_REPEAT) {
    return fail(score, cursor, `A repeat is played 2 to ${MAX_REPEAT} times.`);
  }
  const c = clampCursor(score, cursor);
  return ok(onAllTracks(score, c.bar, (b) => (times > 1 ? { ...b, repeatEnd: times } : without(b, 'repeatEnd'))), c);
}

/** Put the cursor's bar in ending `n` (1-based), or take it out. */
export function toggleEnding(score: EditScore, cursor: Cursor, n: number): OpResult {
  if (!Number.isInteger(n) || n < 1 || n > MAX_ENDING) return fail(score, cursor, `Endings go from 1 to ${MAX_ENDING}.`);
  const c = clampCursor(score, cursor);
  const now = score.tracks[0]?.bars[c.bar]?.endings ?? [];
  const set = now.includes(n) ? now.filter((e) => e !== n) : [...now, n].sort((a, z) => a - z);
  return ok(onAllTracks(score, c.bar, (b) => (set.length ? { ...b, endings: [...set] } : without(b, 'endings'))), c);
}

/** Name the section that starts at the cursor's bar; empty text removes it. A rehearsal letter from the file is kept. */
export function setSection(score: EditScore, cursor: Cursor, text: string): OpResult {
  const c = clampCursor(score, cursor);
  const name = text.trim().replace(/\s+/g, ' ');
  if (name.length > 60) return fail(score, cursor, 'A section name has at most 60 characters.');
  const marker = score.tracks[0]?.bars[c.bar]?.section?.marker ?? '';
  return ok(onAllTracks(score, c.bar, (b) => (name ? { ...b, section: { marker, text: name } } : without(b, 'section'))), c);
}

export const MIN_TEMPO = 20;
export const MAX_TEMPO = 400;

/**
 * Tempo at the start of the cursor's bar. On bar 1 it is the score's tempo; on
 * any other bar it is a tempo change, and null removes it.
 */
export function setTempo(score: EditScore, cursor: Cursor, bpm: number | null): OpResult {
  const c = clampCursor(score, cursor);
  if (bpm !== null && (!Number.isFinite(bpm) || Math.round(bpm) < MIN_TEMPO || Math.round(bpm) > MAX_TEMPO)) {
    return fail(score, cursor, `Tempo goes from ${MIN_TEMPO} to ${MAX_TEMPO} BPM.`);
  }
  if (c.bar === 0) {
    if (bpm === null) return fail(score, cursor, 'The first bar always has a tempo.');
    return ok({ ...score, tempo: Math.round(bpm) }, c);
  }
  return ok(onAllTracks(score, c.bar, (b) => (bpm === null ? without(b, 'tempo') : { ...b, tempo: Math.round(bpm) })), c);
}

// ─── track settings ────────────────────────────────────────────────────────

/**
 * Retune a track (MIDI, low → high). The string count must stay the same; notes
 * keep their string and fret, so they sound in the new tuning.
 */
export function setTuning(score: EditScore, cursor: Cursor, tuning: number[]): OpResult {
  const c = clampCursor(score, cursor);
  const t = score.tracks[c.track];
  if (!t) return ok(score, c);
  if (tuning.length !== t.tuning.length) {
    return fail(score, cursor, `This track has ${t.tuning.length} strings: choose a ${t.tuning.length}-string tuning.`);
  }
  if (!tuning.every((m) => Number.isInteger(m) && m >= 0 && m <= 127)) return fail(score, cursor, 'That tuning has a note out of range.');
  if (tuning.every((m, i) => m === t.tuning[i])) return ok(score, c);
  return ok(withTrack(score, c.track, (tr) => ({ ...tr, tuning: [...tuning] })), c);
}

export function setCapo(score: EditScore, cursor: Cursor, fret: number): OpResult {
  if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) return fail(score, cursor, `The capo goes on fret 0 to ${MAX_FRET}.`);
  const c = clampCursor(score, cursor);
  if (score.tracks[c.track]?.capo === fret) return ok(score, c);
  return ok(withTrack(score, c.track, (tr) => ({ ...tr, capo: fret })), c);
}
