// fingering.ts — choose a string and fret for each pitch (pure, Phase W3).
//
// Used by MIDI step entry (one chord at a time, near where the hand already is) and
// by MIDI file import (a whole part at once, by Viterbi over chord shapes).
//
// A SHAPE puts every pitch of one chord on its own string. The hand span is a hard
// limit (frets 1 and up within MAX_SPAN of each other; open strings are free), so
// every shape written is playable. Costs, smallest wins:
//   - position: a little per fret of the hand's position (low positions read easier),
//   - span: stretching wider than three frets,
//   - movement: the hand moving from the previous shape (Viterbi only),
//   - string preference: the string the cursor is on, for a single note.
// Pitches no string can play (below the lowest open string, above fret MAX_FRET) are
// left out and counted, never moved an octave: an octave move changes the music.

import { MAX_FRET, type EditNote } from './model';

export const MAX_SPAN = 4;

export interface Shape {
  /** One per pitch: string (0 = lowest) and fret. */
  notes: { string: number; fret: number; midi: number }[];
  /** The hand's position: the lowest fret above 0, or null when every note is open. */
  hand: number | null;
  /** The highest fret above 0 (null when every note is open). */
  top: number | null;
  /** Cost of the shape on its own. */
  cost: number;
}

export interface FingerOptions {
  /** Highest fret to use (default MAX_FRET). */
  maxFret?: number;
  /** The string the cursor is on: a single note lands there when that costs little. */
  preferString?: number;
  /** The hand's position before this chord (step entry). */
  hand?: number | null;
}

const POSITION_COST = 0.06;
const SPAN_COST = 0.6;
const MOVE_COST = 0.35;
const PREFER_BONUS = 0.5;
/** Cap on shapes kept per chord (cheapest first), so a big chord stays quick. */
const SHAPES_PER_EVENT = 48;

/** Frets a pitch can be played at on each string (-1 = not on that string). */
function fretsFor(midi: number, tuning: number[], capo: number, maxFret: number): number[] {
  return tuning.map((open) => {
    const f = midi - open - capo;
    return f >= 0 && f <= maxFret ? f : -1;
  });
}

/** Whether any string can play this pitch. */
export function playable(midi: number, tuning: number[], capo = 0, maxFret = MAX_FRET): boolean {
  return fretsFor(midi, tuning, capo, maxFret).some((f) => f >= 0);
}

function staticCost(notes: Shape['notes'], preferString?: number): { cost: number; hand: number | null; top: number | null } | null {
  const fretted = notes.map((n) => n.fret).filter((f) => f > 0);
  const lo = fretted.length ? Math.min(...fretted) : null;
  const hi = fretted.length ? Math.max(...fretted) : null;
  const span = lo === null || hi === null ? 0 : hi - lo;
  if (span > MAX_SPAN) return null;
  let cost = (lo ?? 0) * POSITION_COST + Math.max(0, span - 3) * SPAN_COST;
  if (preferString !== undefined && notes.length === 1 && notes[0].string === preferString) cost -= PREFER_BONUS;
  return { cost, hand: lo, top: hi };
}

/**
 * Every playable shape for a chord, cheapest first (at most SHAPES_PER_EVENT).
 * Empty when the pitches can't all sound together (more pitches than strings, or
 * no assignment within the hand span).
 */
export function shapesFor(midis: number[], tuning: number[], capo = 0, opts: FingerOptions = {}): Shape[] {
  const maxFret = opts.maxFret ?? MAX_FRET;
  const pitches = [...new Set(midis)].sort((a, b) => b - a);
  if (!pitches.length || pitches.length > tuning.length) return [];
  const options = pitches.map((m) => fretsFor(m, tuning, capo, maxFret));
  const out: Shape[] = [];
  const used = new Set<number>();
  const cur: Shape['notes'] = [];
  const walk = (i: number) => {
    if (out.length > 2000) return;
    if (i === pitches.length) {
      const c = staticCost(cur, opts.preferString);
      if (c) out.push({ notes: [...cur].sort((a, b) => a.string - b.string), hand: c.hand, top: c.top, cost: c.cost });
      return;
    }
    options[i].forEach((fret, string) => {
      if (fret < 0 || used.has(string)) return;
      // Pitches go high → low, so strings must too (a lower pitch on a higher string crosses).
      if (cur.length && string > cur[cur.length - 1].string) return;
      used.add(string);
      cur.push({ string, fret, midi: pitches[i] });
      walk(i + 1);
      cur.pop();
      used.delete(string);
    });
  };
  walk(0);
  out.sort((a, b) => a.cost - b.cost);
  return out.slice(0, SHAPES_PER_EVENT);
}

/** Frets a hand covers without moving: its position and the three above. */
const REACH = 3;

/**
 * Where the hand goes for a shape, from position `from`: it stays if the shape's frets
 * fit its reach, else it moves as little as it can. An all-open shape leaves it there.
 */
function nextPosition(from: number | null | undefined, s: Pick<Shape, 'hand' | 'top'>): number | null {
  if (s.hand === null || s.top === null) return from ?? null;
  if (from === null || from === undefined) return s.hand;
  return Math.min(s.hand, Math.max(from, s.top - REACH));
}

/**
 * Moving the hand. An all-open shape is free near the nut but costs from higher up:
 * in 7th position the hand plays E4 on the B string, not the open e.
 */
function moveCost(from: number | null | undefined, s: Pick<Shape, 'hand' | 'top'>): number {
  if (from === null || from === undefined) return 0;
  if (s.hand === null) return Math.max(0, from - REACH) * MOVE_COST;
  return Math.abs((nextPosition(from, s) ?? from) - from) * MOVE_COST;
}

export interface ChordFit {
  notes: EditNote[];
  /** Pitches that couldn't be placed (out of range, or more than the strings can hold). */
  left: number[];
  hand: number | null;
}

/**
 * Reduce a chord until it fits: out-of-range pitches go first; then, while no shape
 * exists, an inner pitch goes (the top and bass are what a listener hears most).
 */
function reducible(midis: number[], tuning: number[], capo: number, opts: FingerOptions): { keep: number[]; left: number[]; shapes: Shape[] } {
  const maxFret = opts.maxFret ?? MAX_FRET;
  const unique = [...new Set(midis)].sort((a, b) => a - b);
  const left = unique.filter((m) => !playable(m, tuning, capo, maxFret));
  let keep = unique.filter((m) => playable(m, tuning, capo, maxFret));
  for (;;) {
    const shapes = shapesFor(keep, tuning, capo, opts);
    if (shapes.length || keep.length <= 1) return { keep, left, shapes };
    // Drop the inner pitch nearest the middle.
    const mid = Math.floor(keep.length / 2);
    left.push(keep[mid]);
    keep = keep.filter((_, i) => i !== mid);
  }
}

/** Place one chord (step entry): the cheapest shape near `opts.hand`. */
export function placeChord(midis: number[], tuning: number[], capo = 0, opts: FingerOptions = {}): ChordFit {
  const { left, shapes } = reducible(midis, tuning, capo, opts);
  if (!shapes.length) return { notes: [], left: [...new Set(midis)].sort((a, b) => a - b), hand: opts.hand ?? null };
  let best = shapes[0];
  let bestCost = Infinity;
  for (const s of shapes) {
    const c = s.cost + moveCost(opts.hand, s);
    if (c < bestCost) { bestCost = c; best = s; }
  }
  return { notes: best.notes.map(({ string, fret }) => ({ string, fret })), left: left.sort((a, b) => a - b), hand: nextPosition(opts.hand, best) };
}

/**
 * Finger a whole part: Viterbi over each chord's shapes, so the hand moves as little
 * as it can. `events[i]` is the chord at step i (an empty array = a rest, which
 * leaves the hand where it was). Returns one fit per event.
 */
export function fingerSequence(events: number[][], tuning: number[], capo = 0, opts: FingerOptions = {}): ChordFit[] {
  const prepared = events.map((m) => (m.length ? reducible(m, tuning, capo, opts) : { keep: [], left: [], shapes: [] as Shape[] }));
  // States: the shapes of each non-empty event. Rests carry the previous best on.
  type Cell = { cost: number; from: number; hand: number | null };
  const tables: (Cell[] | null)[] = [];
  let prev: { shapes: Shape[]; cells: Cell[] } | null = null;
  for (const p of prepared) {
    if (!p.shapes.length) { tables.push(null); continue; }
    const cells: Cell[] = p.shapes.map((s) => {
      if (!prev) return { cost: s.cost, from: -1, hand: s.hand };
      let best = Infinity;
      let from = 0;
      prev.cells.forEach((pc, j) => {
        const c = pc.cost + moveCost(pc.hand, s);
        if (c < best) { best = c; from = j; }
      });
      return { cost: best + s.cost, from, hand: nextPosition(prev.cells[from].hand, s) };
    });
    tables.push(cells);
    prev = { shapes: p.shapes, cells };
  }
  // Back-track.
  const choice: number[] = new Array(events.length).fill(-1);
  let next = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    const cells = tables[i];
    if (!cells) continue;
    if (next < 0) {
      let best = Infinity;
      cells.forEach((c, j) => { if (c.cost < best) { best = c.cost; next = j; } });
    }
    choice[i] = next;
    next = cells[next].from;
  }
  return prepared.map((p, i) => {
    const s = choice[i] >= 0 ? p.shapes[choice[i]] : undefined;
    const allLeft = events[i].length && !s ? [...new Set(events[i])].sort((a, b) => a - b) : p.left.sort((a, b) => a - b);
    return {
      notes: s ? s.notes.map(({ string, fret }) => ({ string, fret })) : [],
      left: allLeft,
      hand: choice[i] >= 0 ? tables[i]![choice[i]].hand : null,
    };
  });
}
