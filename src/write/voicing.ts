// voicing.ts — chord name → a shape on the strings (pure, Phase W5 "Type chords").
//
// A chord is read with the family chord grammar (docs/CHORD-GRAMMAR.md); a voicing
// sounds a run of adjacent strings up to the top string, with the chord's bass (the
// root, or a slash chord's bass) on the lowest sounded string and every REQUIRED
// tone of the formula somewhere. The hand stays inside a four-fret box (open strings
// are free); more than four fretted notes need a barre on the lowest fretted fret.
//
// Costs, smallest wins (tuned so standard tuning gives the familiar open and barre
// shapes — the fixture test pins C, G, D, A, E, Am, Em, Dm, F, B7, Cmaj7):
//   - a muted string, a finger, a barre, the hand's position, a formula tone left out,
//     an open string the bass finger must arch over, open strings high up the neck.
// A progression is voiced by Viterbi over each chord's cheapest shapes, so the hand
// moves as little as it can (a song in barre chords stays up the neck).
//
// Bass tracks get the bass note alone (the root, or the slash bass), low on the neck.

import { parseChordName } from '../chordGrammar/chordGrammar.js';
import { placeChord } from './fingering';
import type { EditTrack } from './model';

export interface VoicedNote {
  /** 0 = lowest string. */
  string: number;
  /** Fret above the capo. */
  fret: number;
  /** Sounding pitch (capo included). */
  midi: number;
}

export interface Voicing {
  /** Low string → high string. */
  notes: VoicedNote[];
  cost: number;
  /** The hand's position: the lowest fretted fret, or 0 when every note is open. */
  position: number;
}

const MUTE_COST = 0.5;
const FINGER_COST = 0.4;
const BARRE_COST = 0.8;
const POSITION_COST = 0.15;
const MISSING_TONE_COST = 0.3;
const MOVE_COST = 0.12;
/** An open string straight above a fretted bass: the bass finger has to arch over it. */
const OPEN_OVER_BASS_COST = 0.7;
/** An open string with the hand at 5th position or higher: rarely what a chart means. */
const OPEN_HIGH_COST = 0.3;
/** The fretted box: a position and the three frets above it. */
const BOX = 3;
/** Highest position searched (shapes above it are rarely what a chart means). */
const MAX_POSITION = 12;
/** Shapes kept per chord, cheapest first. */
const KEEP = 16;

/** A bass part: the name says so, or its lowest string is a bass's (A1 or lower). */
export function isBassTrack(track: Pick<EditTrack, 'name' | 'tuning'>): boolean {
  return /bass/i.test(track.name) || (track.tuning[0] ?? 99) <= 33;
}

interface ChordPcs {
  bassPc: number;
  allowed: Set<number>;
  required: number[];
  optional: number[];
}

function chordPcs(name: string): ChordPcs | null {
  const p = parseChordName(name);
  if (!p.ok) return null;
  const pc = (semi: number) => (p.rootPc + semi) % 12;
  const required = [...new Set(p.formula.required.map(pc))];
  const optional = p.formula.tones.map((t) => pc(t.semi)).filter((x) => !required.includes(x));
  const bassPc = p.bassPc ?? p.rootPc;
  return { bassPc, allowed: new Set([...p.pcs, bassPc]), required, optional: [...new Set(optional)] };
}

const cache = new Map<string, Voicing[]>();

/**
 * Every good shape for a chord on this tuning + capo, cheapest first (at most 16).
 * Empty when the name isn't a chord ("N.C." included) or nothing playable exists.
 */
export function chordVoicings(name: string, tuning: number[], capo = 0): Voicing[] {
  const key = `${name}|${tuning.join(',')}|${capo}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = searchVoicings(name, tuning, capo);
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

function searchVoicings(name: string, tuning: number[], capo: number): Voicing[] {
  const ch = chordPcs(name);
  const n = tuning.length;
  if (!ch || n === 0) return [];
  const open = tuning.map((t) => t + capo);
  const minStrings = Math.min(n, Math.max(3, Math.min(4, ch.required.length + 1)));
  const found = new Map<string, Voicing>();

  for (let pos = 1; pos <= MAX_POSITION; pos++) {
    // Per string: open (if it's a chord tone) and every fret of the box that is one.
    const options = open.map((o) => {
      const frets: number[] = [];
      if (ch.allowed.has(o % 12)) frets.push(0);
      for (let f = pos; f <= pos + BOX; f++) if (ch.allowed.has((o + f) % 12)) frets.push(f);
      return frets;
    });
    for (let low = 0; low <= n - minStrings; low++) {
      const bassFrets = options[low].filter((f) => (open[low] + f) % 12 === ch.bassPc);
      for (const bf of bassFrets) {
        const frets: number[] = new Array(n).fill(-1);
        frets[low] = bf;
        const walk = (s: number) => {
          if (s === n) { consider(frets, low); return; }
          for (const f of options[s]) { frets[s] = f; walk(s + 1); }
          frets[s] = -1;
        };
        walk(low + 1);
      }
    }
  }

  function consider(frets: number[], low: number) {
    const notes: VoicedNote[] = [];
    frets.forEach((f, s) => { if (f >= 0) notes.push({ string: s, fret: f, midi: open[s] + f }); });
    const bassMidi = notes[0].midi;
    if (notes.some((x, i) => i > 0 && x.midi <= bassMidi)) return; // the bass must be the lowest pitch
    const sounding = new Set(notes.map((x) => x.midi % 12));
    if (!ch!.required.every((r) => sounding.has(r))) return;
    const fretted = notes.map((x) => x.fret).filter((f) => f > 0);
    const lo = fretted.length ? Math.min(...fretted) : 0;
    const hi = fretted.length ? Math.max(...fretted) : 0;
    if (hi - lo > BOX) return;
    let fingers = fretted.length;
    let barre = false;
    if (fingers > 4) {
      fingers = 1 + fretted.filter((f) => f > lo).length;
      barre = true;
      if (fingers > 4) return;
      // A barre lies across every string from its lowest one to the top: none of them can ring open.
      // It starts on the lowest fretted string (fingers behind it on lower strings can't reach).
      const from = notes.find((x) => x.fret > 0)!;
      if (from.fret !== lo) return;
      if (notes.some((x) => x.string > from.string && x.fret === 0)) return;
    }
    const openOverBass = notes[0].fret > 0 && notes[1]?.fret === 0 ? OPEN_OVER_BASS_COST : 0;
    const openHigh = lo >= 5 ? notes.filter((x) => x.fret === 0).length * OPEN_HIGH_COST : 0;
    const missing = ch!.optional.filter((x) => !sounding.has(x)).length;
    const cost = low * MUTE_COST + fingers * FINGER_COST + (barre ? BARRE_COST : 0) + lo * POSITION_COST + missing * MISSING_TONE_COST + openOverBass + openHigh;
    const id = frets.join(',');
    const prev = found.get(id);
    if (!prev || prev.cost > cost) found.set(id, { notes, cost, position: lo });
  }

  return [...found.values()].sort((a, b) => a.cost - b.cost || a.position - b.position).slice(0, KEEP);
}

/** The bass note alone, as a one-note voicing (bass tracks), near the nut. */
function bassVoicing(name: string, tuning: number[], capo: number, hand: number | null): Voicing | null {
  const ch = chordPcs(name);
  if (!ch) return null;
  const lowest = tuning[0] + capo;
  let midi = lowest + ((ch.bassPc - (lowest % 12) + 12) % 12);
  const fit = placeChord([midi], tuning, capo, { hand, maxFret: 12 });
  if (!fit.notes.length) return null;
  const n = fit.notes[0];
  midi = tuning[n.string] + capo + n.fret;
  return { notes: [{ string: n.string, fret: n.fret, midi }], cost: 0, position: n.fret };
}

/** Shape tables in the fixture's notation, low → high ("x32010"). Frets over 9 in brackets. */
export function voicingText(v: Voicing, strings: number): string {
  const frets: string[] = new Array(strings).fill('x');
  for (const n of v.notes) frets[n.string] = n.fret > 9 ? `(${n.fret})` : String(n.fret);
  return frets.join('');
}

/**
 * Voice a progression: one voicing per chord name (null for "no chord"), chosen
 * together so the hand moves as little as it can. Returns the first chord name that
 * has no playable shape on this track instead, so the caller can say which.
 */
export function voiceProgression(
  names: (string | null)[],
  track: Pick<EditTrack, 'name' | 'tuning' | 'capo'>,
): { voicings: (Voicing | null)[] } | { unplayable: string } {
  const { tuning, capo } = track;
  if (isBassTrack(track)) {
    let hand: number | null = null;
    const voicings: (Voicing | null)[] = [];
    for (const name of names) {
      if (name === null) { voicings.push(null); continue; }
      const v = bassVoicing(name, tuning, capo, hand);
      if (!v) return { unplayable: name };
      hand = v.position || hand;
      voicings.push(v);
    }
    return { voicings };
  }
  const options = names.map((name) => (name === null ? [] : chordVoicings(name, tuning, capo)));
  const bad = names.findIndex((name, i) => name !== null && options[i].length === 0);
  if (bad >= 0) return { unplayable: names[bad]! };

  // Viterbi over the chords' shapes; "no chord" steps leave the hand where it was.
  type Cell = { cost: number; from: number };
  const tables: (Cell[] | null)[] = [];
  let prev: { shapes: Voicing[]; cells: Cell[] } | null = null;
  for (const shapes of options) {
    if (!shapes.length) { tables.push(null); continue; }
    const cells = shapes.map((s): Cell => {
      if (!prev) return { cost: s.cost, from: -1 };
      let best = Infinity;
      let from = 0;
      prev.cells.forEach((pc, j) => {
        const c = pc.cost + Math.abs(prev!.shapes[j].position - s.position) * MOVE_COST;
        if (c < best) { best = c; from = j; }
      });
      return { cost: best + s.cost, from };
    });
    tables.push(cells);
    prev = { shapes, cells };
  }
  const choice: number[] = new Array(names.length).fill(-1);
  let next = -1;
  for (let i = names.length - 1; i >= 0; i--) {
    const cells = tables[i];
    if (!cells) continue;
    if (next < 0) {
      let best = Infinity;
      cells.forEach((c, j) => { if (c.cost < best) { best = c.cost; next = j; } });
    }
    choice[i] = next;
    next = cells[next].from;
  }
  return { voicings: options.map((shapes, i) => (choice[i] >= 0 ? shapes[choice[i]] : null)) };
}
