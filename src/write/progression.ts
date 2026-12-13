// progression.ts — "Type chords": a typed chord progression → bars (pure, Phase W5).
//
// The text is a chord chart as people type it:
//   | G | Em | C D | G . . D |      bars between |, chords in a bar share it evenly,
//                                   "." or "/" holds the chord before it one more slot
//   G Em C D                         no "|" at all: one chord per bar
//   %                                the previous bar again
//   |: G | C :| x3                   repeat marks (played 3 times; ":|" alone = twice)
//   | G | C | x2                     "xN" after a plain bar: that bar N times in all
//   [Verse] | G | C |                a section starting at the next bar
//   N.C.                             no chord (rests)
// Line breaks are spaces, so a chart pasted from anywhere reads. Chord names are read
// with the family chord grammar and stored in its spelling. Nothing is guessed: a
// token that isn't one of these is an error with its position, and nothing is written
// while there is one.

import { formatChordName, parseChordName } from '../chordGrammar/chordGrammar.js';
import { buildGrids, spellSpan } from './midiFile';
import { clampCursor, fail, ok, type OpResult } from './ops';
import { patternHits, type PatternId } from './patterns';
import { voiceProgression, type Voicing } from './voicing';
import {
  barCapacity,
  barTicks,
  BAR_MARK_KEYS,
  emptyBar,
  exactRests,
  isPadding,
  restBeat,
  type Cursor,
  type EditBar,
  type EditBeat,
  type EditNote,
  type EditScore,
  type KeySig,
  type TimeSig,
} from './model';

/** One slot of a bar: a chord (family spelling), "N.C." (null), or the chord before it held on ("hold"). */
export type ProgChord = string | null | 'hold';

export interface ProgBar {
  /** Each entry is one equal share of the bar; consecutive holds lengthen the chord before. */
  slots: ProgChord[];
  section?: string;
  repeatStart?: true;
  /** Times played in all (2 or more) when a repeat ends here. */
  repeatEnd?: number;
}

export interface ProgError {
  /** Character offset in the text. */
  at: number;
  message: string;
}

export interface Progression {
  bars: ProgBar[];
  errors: ProgError[];
}

/** Most bars one progression may write. */
export const MAX_PROGRESSION_BARS = 512;
const MAX_TIMES = 8;

interface Token { text: string; at: number }

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  // Brackets keep their spaces ("[Verse 1]"); bar lines split even when typed against a
  // chord ("|G", "C:|"): a chord token never takes a ":" that starts ":|".
  const re = /\[[^\]]*\]?|\|\||\|:|:\|\|?|\||(?:[^\s|[\]:]|:(?!\|))+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let t = m[0];
    if (t === '||') t = '|';
    if (t === ':||') t = ':|';
    out.push({ text: t, at: m.index });
  }
  return out;
}

const TIMES = /^[x×](\d+)$/i;

/** Read a typed progression. Never throws; everything it can't read is in `errors`. */
export function parseProgression(text: string): Progression {
  const tokens = tokenize(text);
  const errors: ProgError[] = [];
  const bars: ProgBar[] = [];
  const hasBarLines = tokens.some((t) => t.text === '|' || t.text === '|:' || t.text === ':|');
  let cur: ProgBar | null = null;
  let pendingSection: string | undefined;
  let pendingRepeatStart = false;
  /** The bar a following "xN" applies to, and whether it closed with ":|". */
  type Closed = { bar: ProgBar; repeat: boolean };
  let lastClosed = null as Closed | null;

  const open = (): ProgBar => {
    if (!cur) {
      cur = { slots: [] };
      if (pendingSection) { cur.section = pendingSection; pendingSection = undefined; }
      if (pendingRepeatStart) { cur.repeatStart = true; pendingRepeatStart = false; }
    }
    return cur;
  };
  const close = (repeat: boolean, at: number) => {
    if (cur && cur.slots.length) {
      if (repeat) cur.repeatEnd = 2;
      bars.push(cur);
      lastClosed = { bar: cur, repeat };
    } else if (repeat) {
      const prev = bars[bars.length - 1];
      if (prev) { prev.repeatEnd = 2; lastClosed = { bar: prev, repeat: true }; } else errors.push({ at, message: '":|" ends a repeat, but nothing comes before it.' });
    }
    cur = null;
  };
  const copyPrevious = (at: number) => {
    const prev = bars[bars.length - 1];
    if (!prev) { errors.push({ at, message: '"%" repeats the bar before it, but there is none.' }); return; }
    const bar = open();
    bar.slots.push(...prev.slots);
  };

  for (const tok of tokens) {
    const t = tok.text;
    if (t.startsWith('[')) {
      const name = t.slice(1, t.endsWith(']') ? -1 : undefined).trim().replace(/\s+/g, ' ');
      if (!t.endsWith(']')) errors.push({ at: tok.at, message: 'A section name needs a closing "]".' });
      else if (!name) errors.push({ at: tok.at, message: 'A section name is missing between "[" and "]".' });
      else if (name.length > 60) errors.push({ at: tok.at, message: 'A section name has at most 60 characters.' });
      else if (cur && (cur as ProgBar).slots.length) errors.push({ at: tok.at, message: `"[${name}]" is inside a bar: put it before a "|".` });
      else if (cur) (cur as ProgBar).section = name;
      else pendingSection = name;
      continue;
    }
    if (t === '|') { close(false, tok.at); continue; }
    if (t === '|:') { close(false, tok.at); pendingRepeatStart = true; continue; }
    if (t === ':|') { close(true, tok.at); continue; }
    const times = TIMES.exec(t);
    if (times) {
      const n = Number(times[1]);
      const target = (cur && (cur as ProgBar).slots.length ? null : lastClosed) as Closed | null;
      if (!target) { errors.push({ at: tok.at, message: `"${t}" goes after a bar line, to repeat the bar or repeat before it.` }); continue; }
      if (n < 2 || n > MAX_TIMES) { errors.push({ at: tok.at, message: `Repeat ${t.slice(1)} times? Use x2 to x${MAX_TIMES}.` }); continue; }
      if (target.repeat) target.bar.repeatEnd = n;
      else for (let i = 1; i < n; i++) bars.push({ slots: [...target.bar.slots] });
      lastClosed = null;
      continue;
    }
    if (t === '%') { copyPrevious(tok.at); if (!hasBarLines) close(false, tok.at); continue; }
    if (t === '.' || t === '/' || t === '-') {
      const bar = open();
      const before = bar.slots.length || bars.length;
      if (!before) { errors.push({ at: tok.at, message: `"${t}" holds the chord before it, but there is none yet.` }); continue; }
      bar.slots.push('hold');
      continue;
    }
    const parsed = parseChordName(t);
    if (!parsed.ok && parsed.noChord) {
      open().slots.push(null);
    } else if (parsed.ok) {
      open().slots.push(formatChordName(t) ?? t);
    } else {
      errors.push({
        at: tok.at,
        message: parsed.error === 'UNKNOWN_QUALITY' && parsed.root
          ? `"${t}": "${t.slice(parsed.root.length)}" after ${parsed.root} isn't a chord type.`
          : `"${t}" isn't a chord: a chord starts with a note, A to G.`,
      });
      continue;
    }
    if (!hasBarLines) close(false, tok.at);
  }
  close(false, text.length);
  if (pendingSection) errors.push({ at: text.length, message: `"[${pendingSection}]" has no bars after it.` });
  if (bars.length > MAX_PROGRESSION_BARS) errors.push({ at: 0, message: `That is ${bars.length} bars; one progression writes at most ${MAX_PROGRESSION_BARS}.` });
  return { bars, errors };
}

/** Where a slot sits in its bar, and what sounds there. */
interface Span { start: number; end: number; chord: string | null; named: boolean }

/** A bar's slots as spans (holds merged), or why the meter can't share it evenly. */
export function barSpans(bar: ProgBar, ts: TimeSig, before: string | null): Span[] | string {
  const cap = barCapacity(ts);
  const n = bar.slots.length;
  const unit = cap / n;
  // A 16th is the finest value the bar is spelled in.
  if (!Number.isInteger(unit) || unit % 240 !== 0) {
    return `${ts.num}/${ts.den} can't be shared into ${n} equal parts; hold a chord with "." (like "C . G .").`;
  }
  const spans: Span[] = [];
  let heard = before;
  bar.slots.forEach((slot, i) => {
    const start = i * unit;
    if (slot === 'hold') {
      const last = spans[spans.length - 1];
      if (last) { last.end = start + unit; return; }
      spans.push({ start, end: start + unit, chord: heard, named: false });
      return;
    }
    spans.push({ start, end: start + unit, chord: slot, named: slot !== heard });
    heard = slot;
  });
  return spans;
}

export interface ProgressionResult extends OpResult {
  /** Bars written (on success). */
  bars?: number;
}

/** Every beat of a bar is a plain rest and the bar holds no score-wide mark other than its key. */
function emptyEverywhere(score: EditScore, bi: number): boolean {
  return score.tracks.every((t) => {
    const b = t.bars[bi];
    if (!b || b.voice2) return false;
    if (BAR_MARK_KEYS.some((k) => k !== 'key' && b[k] !== undefined)) return false;
    return b.beats.every(isPadding);
  });
}

/**
 * Write a typed progression into the cursor's track from bar `fromBar` (default: the
 * cursor's bar; `bars.length` appends). Chords are voiced on the track's tuning and
 * capo (bass tracks: the bass note) and played in `pattern`. Bars past the end are
 * added to every track with the key in force; meters, keys, tempo changes and a file's
 * read-only second voice already there stay; sections and repeats typed go on all tracks. Empty bars left after the
 * progression at the end of the score (a blank template's) are removed. One op, so
 * one undo step.
 */
export function writeProgression(
  score: EditScore,
  cursor: Cursor,
  prog: Progression,
  pattern: PatternId,
  fromBar?: number,
): ProgressionResult {
  if (prog.errors.length) return fail(score, cursor, prog.errors[0].message);
  if (!prog.bars.length) return fail(score, cursor, 'Type some chords first.');
  const c = clampCursor(score, { ...cursor, beat: 0 });
  const track = score.tracks[c.track];
  if (!track || !track.tuning.length) return fail(score, cursor, 'There is no tab track to write into.');
  const first = Math.max(0, Math.min(fromBar ?? c.bar, track.bars.length));

  // Meters: the bars' own, the last one past the end.
  const meters: TimeSig[] = [];
  let ts = track.bars[Math.min(first, track.bars.length - 1)].timeSig;
  for (let i = 0; i < prog.bars.length; i++) {
    ts = track.bars[first + i]?.timeSig ?? ts;
    meters.push(ts);
  }

  // Spans per bar; the chord heard carries across bar lines.
  const spansPerBar: Span[][] = [];
  let heard: string | null = null;
  for (let i = 0; i < prog.bars.length; i++) {
    const s = barSpans(prog.bars[i], meters[i], heard);
    if (typeof s === 'string') return fail(score, cursor, `Bar ${first + i + 1}: ${s}`);
    spansPerBar.push(s);
    // An explicit N.C. (null) is a chord heard too: a hold after it stays silent.
    if (s.length) heard = s[s.length - 1].chord;
  }

  // Voice every chord span together (so the hand moves as little as it can).
  const flat = spansPerBar.flat();
  const voiced = voiceProgression(flat.map((s) => s.chord), track);
  if ('unplayable' in voiced) return fail(score, cursor, `No playable shape for ${voiced.unplayable} on this track's strings.`);
  let k = 0;
  const written: EditBar[] = spansPerBar.map((spans, i) => {
    const meter = meters[i];
    const beats: EditBeat[] = [];
    for (const span of spans) beats.push(...spanBeats(span, voiced.voicings[k++], meter, pattern));
    const short = barCapacity(meter) - barTicks({ timeSig: meter, beats });
    if (short > 0) beats.push(...(exactRests(short) ?? []));
    return { timeSig: { ...meter }, beats };
  });

  // Into the score.
  const need = first + written.length;
  const keyAt = (bars: EditBar[], i: number): KeySig | undefined => bars[Math.min(i, bars.length - 1)]?.key;
  let tracks = score.tracks.map((tr, ti) => {
    const bars = [...tr.bars];
    while (bars.length < need) {
      const i = bars.length;
      const key = keyAt(bars, i - 1);
      const meter = meters[i - first] ?? bars[i - 1].timeSig;
      bars.push(key ? { ...emptyBar(meter), key: { ...key } } : emptyBar(meter));
    }
    prog.bars.forEach((pb, i) => {
      const bi = first + i;
      let bar: EditBar = bars[bi];
      // A file's second voice is read-only and stays (the meter, which it fills, is unchanged).
      if (ti === c.track) bar = { ...bar, beats: written[i].beats };
      if (pb.section) bar = { ...bar, section: { marker: bar.section?.marker ?? '', text: pb.section } };
      if (pb.repeatStart) bar = { ...bar, repeatStart: true };
      if (pb.repeatEnd) bar = { ...bar, repeatEnd: pb.repeatEnd };
      bars[bi] = bar;
    });
    return { ...tr, bars };
  });
  let next: EditScore = { ...score, tracks };
  // A blank template's empty bars after the progression go.
  const total = next.tracks[0].bars.length;
  let drop = 0;
  while (total - drop > need && emptyEverywhere(next, total - drop - 1)) drop++;
  if (drop) {
    tracks = next.tracks.map((tr) => ({ ...tr, bars: tr.bars.slice(0, total - drop) }));
    next = { ...next, tracks };
  }
  return { ...ok(next, clampCursor(next, { ...c, bar: first, beat: 0 })), bars: written.length };
}

/** One chord span as beats: the pattern's hits, each spelled in the bar's grid; a long hit is tied. */
function spanBeats(span: Span, v: Voicing | null, ts: TimeSig, pattern: PatternId): EditBeat[] {
  const grid = buildGrids([{ tick: 0, ts }], [])[0];
  const out: EditBeat[] = [];
  if (!v || span.chord === null) {
    spellSpan(grid, span.start, span.end).forEach((val, i) => {
      const b: EditBeat = { ...restBeat(val.dur, val.dots), tuplet: val.tuplet };
      if (i === 0 && span.named) b.chord = 'N.C.';
      out.push(b);
    });
    return out;
  }
  const hits = patternHits(pattern, ts, span.start, span.end, v.notes.length);
  hits.forEach((hit, h) => {
    const end = hits[h + 1]?.at ?? span.end;
    const notes: EditNote[] = hit.pick.map((i) => ({ string: v.notes[i].string, fret: v.notes[i].fret }));
    spellSpan(grid, hit.at, end).forEach((val, i) => {
      const b: EditBeat = { dur: val.dur, dots: val.dots, tuplet: val.tuplet, rest: false, notes: i === 0 ? notes : notes.map((n) => ({ ...n, tie: true })) };
      if (h === 0 && i === 0 && span.named && span.chord) b.chord = span.chord;
      out.push(b);
    });
  });
  return out;
}

/** "12 bars" / the first problem, for the sheet's status line. */
export function progressionStatus(p: Progression): string {
  if (p.errors.length) return `${p.errors.length === 1 ? '1 problem' : `${p.errors.length} problems`}: ${p.errors[0].message}`;
  if (!p.bars.length) return 'Type chords, like  | G | Em | C | D |';
  const n = p.bars.length;
  return `${n} ${n === 1 ? 'bar' : 'bars'}`;
}
