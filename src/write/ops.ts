// ops.ts — edit operations on an EditScore (pure).
//
// Every op takes (score, cursor, …) and returns { score, cursor, error? }. The input
// score is never mutated; untouched tracks and bars are shared by reference.
// An op that can't be done returns the SAME score object plus an `error` the UI
// shows in a toast — never a half-applied edit.
//
// The bar-sum rule: an op never makes a bar longer than its meter. Shortening a
// beat puts rests straight after it (later beats keep their place); lengthening
// one uses up the rests that follow it, and is refused if a note is in the way.

import { formatChordName, parseChordName } from '../chordGrammar/chordGrammar.js';
import { BEND_PRESETS, type BendPresetId } from './bend';
import {
  barCapacity,
  barTicks,
  beatTicks,
  emptyBar,
  isPadding,
  MAX_FRET,
  exactRests,
  FX_ORDER,
  SLIDE_INS,
  SLIDE_OUTS,
  type Cursor,
  type Duration,
  type EditBar,
  type EditBeat,
  type EditScore,
  type EditNote,
  type EditTrack,
  type GraceBeat,
  type SlideIn,
  type SlideOut,
  type Technique,
  type TimeSig,
} from './model';

export interface OpResult {
  score: EditScore;
  cursor: Cursor;
  error?: string;
}

export const ok = (score: EditScore, cursor: Cursor): OpResult => ({ score, cursor });
export const fail = (score: EditScore, cursor: Cursor, error: string): OpResult => ({ score, cursor, error });

// ─── structural helpers (copy-on-write) ────────────────────────────────────

export function withTrack(score: EditScore, ti: number, f: (t: EditTrack) => EditTrack): EditScore {
  return { ...score, tracks: score.tracks.map((t, i) => (i === ti ? f(t) : t)) };
}

export function withBar(score: EditScore, ti: number, bi: number, f: (b: EditBar) => EditBar): EditScore {
  return withTrack(score, ti, (t) => ({ ...t, bars: t.bars.map((b, i) => (i === bi ? f(b) : b)) }));
}

/** Clamp a cursor into the score (after bars or beats were removed). */
export function clampCursor(score: EditScore, c: Cursor): Cursor {
  const track = Math.max(0, Math.min(c.track, score.tracks.length - 1));
  const t = score.tracks[track];
  if (!t) return { track: 0, bar: 0, beat: 0, string: 0 };
  const bar = Math.max(0, Math.min(c.bar, t.bars.length - 1));
  const beats = t.bars[bar]?.beats.length ?? 0;
  const beat = Math.max(0, Math.min(c.beat, Math.max(0, beats - 1)));
  const string = Math.max(0, Math.min(c.string, t.tuning.length - 1));
  return { track, bar, beat, string };
}

export function beatAt(score: EditScore, c: Cursor): EditBeat | undefined {
  return score.tracks[c.track]?.bars[c.bar]?.beats[c.beat];
}

/**
 * Make sure the cursor's bar has a beat to stand on. A bar with no beats (an
 * empty bar from a file) becomes a bar of rests in its meter.
 */
function ensureBeats(score: EditScore, c: Cursor): EditScore {
  const bar = score.tracks[c.track]?.bars[c.bar];
  if (!bar || bar.beats.length > 0) return score;
  return withBar(score, c.track, c.bar, (b) => ({ ...b, beats: emptyBar(b.timeSig).beats }));
}

// ─── notes ─────────────────────────────────────────────────────────────────

/** Put `fret` on the cursor's string (replacing any note there). */
export function setFret(score: EditScore, cursor: Cursor, fret: number): OpResult {
  if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) {
    return fail(score, cursor, `Frets go from 0 to ${MAX_FRET}.`);
  }
  const s = ensureBeats(score, cursor);
  const c = clampCursor(s, cursor);
  const next = withBar(s, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const notes = b.notes.filter((n) => n.string !== c.string);
      notes.push({ string: c.string, fret });
      notes.sort((a, z) => a.string - z.string);
      return { ...b, rest: false, notes };
    }),
  }));
  return ok(next, c);
}

/** Remove the note on the cursor's string; a beat left with no notes becomes a rest. */
export function clearNote(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const beat = beatAt(score, c);
  if (!beat || !beat.notes.some((n) => n.string === c.string)) return ok(score, c);
  const next = withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const notes = b.notes.filter((n) => n.string !== c.string);
      if (notes.length) return { ...b, notes };
      // A rest never leads in with graces: they go with the beat's last note.
      const { graces: _g, ...rest } = b;
      return { ...rest, notes, rest: true };
    }),
  }));
  return ok(next, c);
}

/** Turn the beat into a rest (its notes and any grace notes into it go), keeping its length. */
export function makeRest(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const beat = beatAt(score, c);
  if (!beat || beat.rest) return ok(score, c);
  const next = withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const { graces: _g, ...rest } = b;
      return { ...rest, rest: true, notes: [] };
    }),
  }));
  return ok(next, c);
}

// ─── techniques ────────────────────────────────────────────────────────────

/** Accent and heavy accent are one mark with two strengths: a note has at most one. */
const EXCLUSIVE: Partial<Record<Technique, Technique>> = { ac: 'hac', hac: 'ac' };

/** The note on the cursor's string, or undefined. */
export function noteAt(score: EditScore, c: Cursor): EditNote | undefined {
  return beatAt(score, c)?.notes.find((n) => n.string === c.string);
}

function withNote(score: EditScore, c: Cursor, f: (n: EditNote) => EditNote): EditScore {
  return withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) =>
      i !== c.beat ? b : { ...b, notes: b.notes.map((n) => (n.string === c.string ? f(n) : n)) }),
  }));
}

const NO_NOTE = 'Put a note on this string first.';

/**
 * Switch a technique on or off for the note on the cursor's string. The list stays
 * in FX_ORDER (the order fromAlphaTab reads it in), so a round trip is unchanged.
 */
export function toggleTechnique(score: EditScore, cursor: Cursor, t: Technique): OpResult {
  if (!FX_ORDER.includes(t)) return fail(score, cursor, `Unknown technique "${t}".`);
  const c = clampCursor(score, cursor);
  const note = noteAt(score, c);
  if (!note) return fail(score, cursor, NO_NOTE);
  const has = new Set(note.fx ?? []);
  if (has.has(t)) has.delete(t);
  else {
    has.add(t);
    const other = EXCLUSIVE[t];
    if (other) has.delete(other);
  }
  const fx = FX_ORDER.filter((x) => has.has(x));
  return ok(withNote(score, c, (n) => {
    const { fx: _old, ...rest } = n;
    return fx.length ? { ...rest, fx } : rest;
  }), c);
}

/** The accent button steps none → accent → heavy accent → none. */
export function nextAccent(note: EditNote | undefined): Technique {
  return note?.fx?.includes('ac') || note?.fx?.includes('hac') ? 'hac' : 'ac';
}

/** Switch the note on the cursor's string between dead (x) and sounding. */
export function toggleDead(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const note = noteAt(score, c);
  if (!note) return fail(score, cursor, NO_NOTE);
  return ok(withNote(score, c, (n) => {
    const { dead: _old, ...rest } = n;
    return n.dead ? rest : { ...rest, dead: true };
  }), c);
}

// ─── bends and slides ──────────────────────────────────────────────────────

/** Put a bend preset on the note on the cursor's string, or remove its bend (null). */
export function setBend(score: EditScore, cursor: Cursor, preset: BendPresetId | null): OpResult {
  const p = preset === null ? null : BEND_PRESETS.find((x) => x.id === preset);
  if (p === undefined) return fail(score, cursor, `Unknown bend "${preset}".`);
  const c = clampCursor(score, cursor);
  const note = noteAt(score, c);
  if (!note) return fail(score, cursor, NO_NOTE);
  if (!p && !note.bend) return ok(score, c);
  return ok(withNote(score, c, (n) => {
    const { bend: _old, ...rest } = n;
    return p ? { ...rest, bend: { kind: p.bend.kind, points: p.bend.points.map((pt) => ({ ...pt })) } } : rest;
  }), c);
}

/**
 * Set how the note on the cursor's string slides out (null: no slide). A shift or
 * legato slide goes to the next note on the string: with none there AlphaTab draws
 * none (like a hammer-on), so it may be set before that note is typed.
 */
export function setSlide(score: EditScore, cursor: Cursor, slide: SlideOut | null): OpResult {
  if (slide !== null && !SLIDE_OUTS.includes(slide)) return fail(score, cursor, `Unknown slide "${slide}".`);
  const c = clampCursor(score, cursor);
  const note = noteAt(score, c);
  if (!note) return fail(score, cursor, NO_NOTE);
  if ((note.slide ?? null) === slide) return ok(score, c);
  return ok(withNote(score, c, (n) => {
    const { slide: _old, ...rest } = n;
    return slide ? { ...rest, slide } : rest;
  }), c);
}

/** Set how the note on the cursor's string slides in (null: no slide in). */
export function setSlideIn(score: EditScore, cursor: Cursor, slideIn: SlideIn | null): OpResult {
  if (slideIn !== null && !SLIDE_INS.includes(slideIn)) return fail(score, cursor, `Unknown slide "${slideIn}".`);
  const c = clampCursor(score, cursor);
  const note = noteAt(score, c);
  if (!note) return fail(score, cursor, NO_NOTE);
  if ((note.slideIn ?? null) === slideIn) return ok(score, c);
  return ok(withNote(score, c, (n) => {
    const { slideIn: _old, ...rest } = n;
    return slideIn ? { ...rest, slideIn } : rest;
  }), c);
}

// ─── grace notes ───────────────────────────────────────────────────────────

/** The length a new grace note gets (the common one in Guitar Pro files). */
export const GRACE_DUR: Duration = 8;

/**
 * Put a grace note with `fret` on the cursor's string, leading into the cursor's beat.
 * A beat with no grace gets one (an eighth, before the beat); a beat with one grace
 * beat gets the note set in it (its other notes stay). A file's run of several grace
 * beats is left as it is: remove it first. Graces lead into notes, so a rest refuses.
 */
export function setGrace(score: EditScore, cursor: Cursor, fret: number): OpResult {
  if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) {
    return fail(score, cursor, `Frets go from 0 to ${MAX_FRET}.`);
  }
  const c = clampCursor(score, cursor);
  const beat = beatAt(score, c);
  if (!beat || beat.rest) return fail(score, cursor, 'A grace note leads into a note: put a note on this beat first.');
  const graces = beat.graces ?? [];
  if (graces.length > 1) {
    return fail(score, cursor, `This beat has ${graces.length} grace notes in a row: remove them first.`);
  }
  const g: GraceBeat = graces[0] ?? { dur: GRACE_DUR, dots: 0, tuplet: 0, rest: false, notes: [] };
  // The same fret again (a field committed on blur and then by Set): the same score, no undo step.
  if (g.notes.some((n) => n.string === c.string && n.fret === fret)) return ok(score, c);
  const notes = [...g.notes.filter((n) => n.string !== c.string), { string: c.string, fret }]
    .sort((a, z) => a.string - z.string);
  const next = withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => (i === c.beat ? { ...b, graces: [{ ...g, rest: false, notes }] } : b)),
  }));
  return ok(next, c);
}

/**
 * Remove the grace note on the cursor's string (a grace beat left with no notes goes,
 * and so does an empty list). No grace there: the same score. A file's run of 2+
 * graces is refused like setGrace: Remove takes them all.
 */
export function clearGrace(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const beat = beatAt(score, c);
  const graces = beat?.graces ?? [];
  if (!graces.some((g) => g.notes.some((n) => n.string === c.string))) return ok(score, c);
  if (graces.length > 1) {
    return fail(score, cursor, `This beat has ${graces.length} grace notes in a row: remove them first.`);
  }
  const notes = graces[0].notes.filter((n) => n.string !== c.string);
  const next = withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const { graces: _g, ...rest } = b;
      return notes.length ? { ...rest, graces: [{ ...graces[0], notes }] } : rest;
    }),
  }));
  return ok(next, c);
}

/** Remove every grace note leading into the cursor's beat. */
export function clearGraces(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const beat = beatAt(score, c);
  if (!beat?.graces) return ok(score, c);
  const next = withBar(score, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const { graces: _g, ...rest } = b;
      return rest;
    }),
  }));
  return ok(next, c);
}

// ─── chord names ───────────────────────────────────────────────────────────

/**
 * Put a chord name above the cursor's beat, read with the family chord grammar
 * (docs/CHORD-GRAMMAR.md) and stored in its spelling ("am7" → "Am7", "C^" →
 * "Cmaj7"). "N.C." is a chord name too. Empty text removes the name. A name the
 * grammar can't read is refused with the reason, never stored as typed.
 */
export function setChord(score: EditScore, cursor: Cursor, text: string): OpResult {
  const s = ensureBeats(score, cursor);
  const c = clampCursor(s, cursor);
  const beat = beatAt(s, c);
  if (!beat) return ok(score, c);
  const typed = text.trim();
  let chord: string | undefined;
  if (typed) {
    const parsed = parseChordName(typed);
    const formatted = formatChordName(typed);
    if (!formatted || (!parsed.ok && !parsed.noChord)) {
      return fail(score, cursor, !parsed.ok && parsed.error === 'UNKNOWN_QUALITY' && parsed.root
        ? `Not a chord: "${typed.slice(parsed.root.length)}" after ${parsed.root} isn't a chord type.`
        : `Not a chord: "${typed}" should start with a note, A to G.`);
    }
    chord = formatted;
  }
  if ((beat.chord ?? undefined) === chord) return ok(score, c);
  const next = withBar(s, c.track, c.bar, (bar) => ({
    ...bar,
    beats: bar.beats.map((b, i) => {
      if (i !== c.beat) return b;
      const { chord: _old, ...rest } = b;
      return chord ? { ...rest, chord } : rest;
    }),
  }));
  return ok(next, c);
}

// ─── lengths ───────────────────────────────────────────────────────────────

/** A rest an op may use up as free time (model.isPadding: the one rule every op shares). */
const padding = isPadding;

/**
 * Give beat `index` of `bar` a new length, keeping the bar within its meter.
 * Returns null when the longer beat would run into a note.
 */
export function resizeBeat(bar: EditBar, index: number, replacement: EditBeat): EditBar | null {
  const old = bar.beats[index];
  if (!old) return null;
  const delta = beatTicks(replacement) - beatTicks(old);
  const before = bar.beats.slice(0, index);
  let after = bar.beats.slice(index + 1);
  if (delta < 0) {
    const fill = exactRests(-delta);
    if (!fill) return null;
    after = [...fill, ...after];
  } else if (delta > 0) {
    let need = delta;
    // Free room at the end of a short bar counts as rest after the last beat.
    const tailFree = Math.max(0, barCapacity(bar.timeSig) - barTicks(bar));
    const kept: EditBeat[] = [];
    let i = 0;
    while (need > 0 && i < after.length) {
      const b = after[i];
      if (!padding(b)) break;
      const t = beatTicks(b);
      if (t <= need) {
        need -= t;
        i++;
      } else {
        const rest = exactRests(t - need);
        if (!rest) return null;
        kept.push(...rest);
        need = 0;
        i++;
      }
    }
    if (need > 0 && i === after.length && need <= tailFree) need = 0;
    if (need > 0) return null;
    after = [...kept, ...after.slice(i)];
  }
  return { ...bar, beats: [...before, replacement, ...after] };
}

function changeLength(score: EditScore, cursor: Cursor, f: (b: EditBeat) => EditBeat): OpResult {
  const s = ensureBeats(score, cursor);
  const c = clampCursor(s, cursor);
  const bar = s.tracks[c.track]?.bars[c.bar];
  const beat = bar?.beats[c.beat];
  if (!bar || !beat) return ok(score, c);
  const replacement = f(beat);
  if (beatTicks(replacement) > barCapacity(bar.timeSig)) {
    return fail(score, cursor, 'That length is longer than the bar.');
  }
  const resized = resizeBeat(bar, c.beat, replacement);
  if (!resized) return fail(score, cursor, 'That length doesn\'t fit here: the next note is in the way, or the gap can\'t be written as rests.');
  return ok(withBar(s, c.track, c.bar, () => resized), c);
}

export function setDuration(score: EditScore, cursor: Cursor, dur: Duration): OpResult {
  return changeLength(score, cursor, (b) => ({ ...b, dur, tuplet: 0 }));
}

/** Cycle dots 0 → 1 → 0. */
export function toggleDot(score: EditScore, cursor: Cursor): OpResult {
  return changeLength(score, cursor, (b) => ({ ...b, dots: b.dots === 0 ? 1 : 0 }));
}

// ─── beats ─────────────────────────────────────────────────────────────────

/**
 * Insert a rest of `dur` before the cursor. The bar must have that much rest
 * at its end (it is taken from there), so nothing is pushed out of the bar.
 */
export function insertBeat(score: EditScore, cursor: Cursor, dur: Duration): OpResult {
  const s = ensureBeats(score, cursor);
  const c = clampCursor(s, cursor);
  const bar = s.tracks[c.track]?.bars[c.bar];
  if (!bar) return ok(score, c);
  const add = (960 * 4) / dur;
  let need = add - Math.max(0, barCapacity(bar.timeSig) - barTicks(bar));
  const beats = [...bar.beats];
  while (need > 0 && beats.length > c.beat + 1) {
    const last = beats[beats.length - 1];
    if (!padding(last)) break;
    const t = beatTicks(last);
    beats.pop();
    if (t > need) {
      const rest = exactRests(t - need);
      if (!rest) return fail(score, cursor, 'The rest at the end of the bar can\'t be split for this length.');
      beats.push(...rest);
      need = 0;
    } else need -= t;
  }
  if (need > 0) return fail(score, cursor, 'The bar is full. Insert a bar, or make room at its end.');
  beats.splice(c.beat, 0, { dur, dots: 0, tuplet: 0, rest: true, notes: [] });
  return ok(withBar(s, c.track, c.bar, (b) => ({ ...b, beats })), c);
}

/** Delete the cursor's beat; later beats move up and rests fill the end. */
export function deleteBeat(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const bar = score.tracks[c.track]?.bars[c.bar];
  const beat = bar?.beats[c.beat];
  if (!bar || !beat) return ok(score, c);
  const fill = exactRests(beatTicks(beat));
  if (!fill) return fail(score, cursor, 'This beat can\'t be deleted on its own: make it a rest instead.');
  const beats = bar.beats.filter((_, i) => i !== c.beat);
  beats.push(...fill);
  const next = withBar(score, c.track, c.bar, (b) => ({ ...b, beats }));
  return ok(next, clampCursor(next, c));
}

// ─── bars ──────────────────────────────────────────────────────────────────

/**
 * Insert an empty bar after the cursor's bar, in every track (bars stay aligned).
 * It keeps the meter and key in force; repeats, endings, sections and tempo
 * changes stay on the bar they were on.
 */
export function insertBar(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const here = score.tracks[c.track]?.bars[c.bar];
  const ts: TimeSig = here?.timeSig ?? { num: 4, den: 4 };
  const key = here?.key;
  const next: EditScore = {
    ...score,
    tracks: score.tracks.map((t) => {
      const bars = [...t.bars];
      bars.splice(c.bar + 1, 0, key ? { ...emptyBar(ts), key: { ...key } } : emptyBar(ts));
      return { ...t, bars };
    }),
  };
  return ok(next, { ...c, bar: c.bar + 1, beat: 0 });
}

/** Delete the cursor's bar from every track. The last bar can't go. */
export function deleteBar(score: EditScore, cursor: Cursor): OpResult {
  const c = clampCursor(score, cursor);
  const count = score.tracks[c.track]?.bars.length ?? 0;
  if (count <= 1) return fail(score, cursor, 'A score needs at least one bar.');
  // Bar 1's tempo is the score's tempo, never a bar mark (toAlphaTex writes no `\tempo` there). So when
  // bar 1 goes and bar 2 held a change, that change becomes the score tempo and leaves the bar.
  const promoted = c.bar === 0 ? score.tracks[c.track]?.bars[1]?.tempo : undefined;
  const next: EditScore = {
    ...score,
    ...(promoted !== undefined ? { tempo: promoted } : {}),
    tracks: score.tracks.map((t) => {
      const bars = t.bars.filter((_, i) => i !== c.bar);
      if (promoted !== undefined && bars[0] && 'tempo' in bars[0]) {
        const { tempo: _t, ...first } = bars[0];
        bars[0] = first;
      }
      return { ...t, bars };
    }),
  };
  return ok(next, clampCursor(next, { ...c, beat: 0 }));
}

// ─── cursor ────────────────────────────────────────────────────────────────

export type Move = 'left' | 'right' | 'up' | 'down' | 'nextBar' | 'prevBar';

/**
 * Move the cursor. `up` = a higher string. Moving right off the last beat of the
 * last bar adds a new empty bar (so a part can be written straight through).
 */
export function moveCursor(score: EditScore, cursor: Cursor, move: Move): OpResult {
  const c = clampCursor(score, cursor);
  const t = score.tracks[c.track];
  if (!t) return ok(score, c);
  const beatsIn = (bi: number) => Math.max(1, t.bars[bi]?.beats.length ?? 0);
  switch (move) {
    case 'up':
      return ok(score, { ...c, string: Math.min(t.tuning.length - 1, c.string + 1) });
    case 'down':
      return ok(score, { ...c, string: Math.max(0, c.string - 1) });
    case 'left':
      if (c.beat > 0) return ok(score, { ...c, beat: c.beat - 1 });
      if (c.bar > 0) return ok(score, { ...c, bar: c.bar - 1, beat: beatsIn(c.bar - 1) - 1 });
      return ok(score, c);
    case 'right':
      if (c.beat < beatsIn(c.bar) - 1) return ok(score, { ...c, beat: c.beat + 1 });
      if (c.bar < t.bars.length - 1) return ok(score, { ...c, bar: c.bar + 1, beat: 0 });
      return insertBar(score, c);
    case 'nextBar':
      if (c.bar < t.bars.length - 1) return ok(score, { ...c, bar: c.bar + 1, beat: 0 });
      return insertBar(score, c);
    case 'prevBar':
      return ok(score, { ...c, bar: Math.max(0, c.bar - 1), beat: 0 });
  }
}

// ─── fret entry (two-digit frets from single keys) ─────────────────────────

export interface FretEntry {
  /** The digits typed so far for the current note, or '' after a commit. */
  digits: string;
  /** When the last digit was typed (ms). */
  at: number;
}

export const FRET_ENTRY_WINDOW_MS = 600;

/**
 * A digit typed at `now`. Typing 1 then 2 within the window gives fret 12; a
 * second digit that would make a fret over MAX_FRET starts a new fret instead.
 */
export function typeFretDigit(
  entry: FretEntry,
  digit: number,
  now: number,
  windowMs = FRET_ENTRY_WINDOW_MS,
): { fret: number; entry: FretEntry } {
  const d = String(Math.max(0, Math.min(9, Math.floor(digit))));
  if (entry.digits.length === 1 && now - entry.at <= windowMs) {
    const two = Number(entry.digits + d);
    if (two <= MAX_FRET) return { fret: two, entry: { digits: '', at: now } };
  }
  return { fret: Number(d), entry: { digits: d, at: now } };
}
