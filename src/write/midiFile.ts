// midiFile.ts — read a Standard MIDI File into the Write model (pure, Phase W3).
//
// AlphaTab reads Guitar Pro, MusicXML and AlphaTex but not MIDI, so MIDI comes in
// here: bytes → parseSmf (events) → midiToEditScore (bars, quantised rhythm, strings
// and frets chosen by fingering.ts). The result goes to Chart the same way Write's
// Done does (as Guitar Pro bytes), so every Share row works on it.
//
// What MIDI can't say, and what this does about it:
//   - Rhythm is played, not written: onsets snap to a 16th grid, or to an eighth-note
//     triplet grid in a beat where that fits clearly better.
//   - Strings and frets: chosen per part by Viterbi (fingering.ts).
//   - One voice per part: a note still sounding when the next chord starts is cut there
//     (counted). Drums (channel 10) have no strings and are left out (counted).
// Every loss is counted in the report and named in the toast, never silent.

import { fingerSequence, playable, type ChordFit } from './fingering';
import {
  barCapacity,
  barTicks,
  emptyBar,
  exactRests,
  MAX_FRET,
  TICKS_PER_QUARTER,
  type EditBar,
  type EditBeat,
  type EditNote,
  type EditScore,
  type EditTrack,
  type KeySig,
  type TimeSig,
} from './model';

// ─── reading the file ─────────────────────────────────────────────────────

export interface SmfNote {
  /** Start and end in the file's ticks. */
  tick: number;
  end: number;
  midi: number;
  velocity: number;
  channel: number;
}

export interface SmfTrack {
  name: string;
  notes: SmfNote[];
  /** First program change per channel. */
  programs: Record<number, number>;
}

export interface Smf {
  format: number;
  /** Ticks per quarter note. */
  ppq: number;
  tracks: SmfTrack[];
  tempos: { tick: number; bpm: number }[];
  meters: { tick: number; num: number; den: number }[];
  keys: { tick: number; fifths: number; minor: boolean }[];
  markers: { tick: number; text: string }[];
}

/** "MThd" at the start. */
export function isMidiBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 14 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
}

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('').trim();

/**
 * Parse a Standard MIDI File (format 0, 1 or 2). Throws a readable Error for a file
 * that isn't MIDI. Running status, SysEx and unknown metas are handled; a note-on
 * with no note-off ends a quarter later; SMPTE timing is read as 480 per quarter.
 */
export function parseSmf(bytes: Uint8Array): Smf {
  if (!isMidiBytes(bytes)) throw new Error('This is not a MIDI file (no MThd header).');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  const hlen = dv.getUint32(4);
  const format = dv.getUint16(8);
  const count = dv.getUint16(10);
  const div = dv.getUint16(12);
  const ppq = div & 0x8000 ? 480 : div || 480;
  const smf: Smf = { format, ppq, tracks: [], tempos: [], meters: [], keys: [], markers: [] };
  let p = 8 + hlen;
  for (let t = 0; t < count && p + 8 <= bytes.length; t++) {
    if (tag(p) !== 'MTrk') break;
    const len = dv.getUint32(p + 4);
    const end = Math.min(bytes.length, p + 8 + len);
    let q = p + 8;
    let tick = 0;
    let status = 0;
    const track: SmfTrack = { name: '', notes: [], programs: {} };
    const open = new Map<number, number[]>();
    const vlq = () => {
      let v = 0;
      let b = 0;
      do { b = bytes[q++] ?? 0; v = v * 128 + (b & 0x7f); } while (b & 0x80 && q < end);
      return v;
    };
    while (q < end) {
      tick += vlq();
      let st = bytes[q];
      if (st & 0x80) { q++; if (st < 0xf0) status = st; } else st = status;
      if (st === 0xff) {
        const type = bytes[q++];
        const n = vlq();
        const d = bytes.subarray(q, q + n);
        q += n;
        if (type === 0x03 && !track.name) track.name = latin1(d);
        else if (type === 0x51 && n === 3) smf.tempos.push({ tick, bpm: 60000000 / ((d[0] << 16) | (d[1] << 8) | d[2] || 500000) });
        else if (type === 0x58 && n >= 2) smf.meters.push({ tick, num: d[0] || 4, den: 2 ** Math.min(6, d[1]) });
        else if (type === 0x59 && n >= 2) smf.keys.push({ tick, fifths: (d[0] << 24) >> 24, minor: d[1] === 1 });
        else if (type === 0x06) smf.markers.push({ tick, text: latin1(d) });
        else if (type === 0x2f) break;
      } else if (st === 0xf0 || st === 0xf7) {
        const n = vlq(); // read the length first: `q += vlq()` would add it to q from before the length bytes
        q += n;
      } else if (st >= 0x80) {
        const kind = st & 0xf0;
        const ch = st & 0x0f;
        const a = bytes[q++];
        const b = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[q++];
        const key = ch * 128 + a;
        if (kind === 0x90 && b > 0) {
          if (!open.has(key)) open.set(key, []);
          open.get(key)!.push(track.notes.length);
          track.notes.push({ tick, end: -1, midi: a, velocity: b, channel: ch });
        } else if (kind === 0x80 || (kind === 0x90 && b === 0)) {
          const started = open.get(key);
          if (started?.length) track.notes[started.shift()!].end = tick;
        } else if (kind === 0xc0 && track.programs[ch] === undefined) {
          track.programs[ch] = a;
        }
      } else {
        q++; // a data byte with no status: skip it
      }
    }
    for (const n of track.notes) if (n.end <= n.tick) n.end = n.tick + ppq;
    smf.tracks.push(track);
    p = p + 8 + len;
  }
  const byTick = <T extends { tick: number }>(a: T[]) => a.sort((x, y) => x.tick - y.tick);
  byTick(smf.tempos);
  byTick(smf.meters);
  byTick(smf.keys);
  byTick(smf.markers);
  return smf;
}

// ─── parts and tunings ────────────────────────────────────────────────────

export interface MidiPart {
  name: string;
  notes: SmfNote[];
  program?: number;
}

const GUITAR = [40, 45, 50, 55, 59, 64];
const DROP_D = [38, 45, 50, 55, 59, 64];
const SEVEN = [35, 40, 45, 50, 55, 59, 64];
const BASS4 = [28, 33, 38, 43];
const BASS5 = [23, 28, 33, 38, 43];

/**
 * Pitched parts: one per track, or per channel when a track's channels play different
 * instruments (a format 0 file). Channels with the same program are one part: some
 * exporters (AlphaTab's among them) put a track's bends on a second channel.
 * Channel 10 (drums) is left out.
 */
export function midiParts(smf: Smf): { parts: MidiPart[]; drumParts: number } {
  const parts: MidiPart[] = [];
  let drumParts = 0;
  smf.tracks.forEach((tr, ti) => {
    const channels = [...new Set(tr.notes.map((n) => n.channel))].sort((a, b) => a - b);
    if (channels.includes(9)) drumParts++;
    const groups = new Map<string, number[]>();
    for (const ch of channels) {
      if (ch === 9) continue;
      const key = String(tr.programs[ch] ?? 'none');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(ch);
    }
    const base = tr.name || `Track ${ti + 1}`;
    for (const chs of groups.values()) {
      parts.push({
        name: groups.size > 1 ? `${base} (ch ${chs[0] + 1})` : base,
        notes: tr.notes.filter((n) => chs.includes(n.channel)),
        program: tr.programs[chs[0]],
      });
    }
  });
  return { parts, drumParts };
}

const TUNING_CHOICES = [
  { name: 'Guitar', tuning: GUITAR },
  { name: 'Guitar', tuning: DROP_D },
  { name: 'Guitar', tuning: SEVEN },
  { name: 'Bass', tuning: BASS4 },
  { name: 'Bass', tuning: BASS5 },
];

/**
 * A tuning that plays the part: the first, in order of preference, that reaches every
 * note; else the one that reaches the most. A bass program (GM 33–40) or a track named
 * bass prefers bass tunings; anything else prefers guitar, then Drop D, then 7-string.
 */
export function tuningForPart(part: MidiPart): { name: string; tuning: number[] } {
  const isBass = (part.program !== undefined && part.program >= 32 && part.program <= 39) || /bass/i.test(part.name);
  const order = isBass ? [3, 4, 0, 1, 2] : [0, 1, 2, 3, 4];
  const pitches = part.notes.map((n) => n.midi);
  const missed = (t: number[]) => pitches.filter((m) => m < t[0] || m > t[t.length - 1] + MAX_FRET).length;
  let best = TUNING_CHOICES[order[0]];
  let bestMissed = Infinity;
  for (const i of order) {
    const m = missed(TUNING_CHOICES[i].tuning);
    if (m === 0) return TUNING_CHOICES[i];
    if (m < bestMissed) { bestMissed = m; best = TUNING_CHOICES[i]; }
  }
  return best;
}

// ─── the import plan: which parts, in which tuning ─────────────────────────

/** One pitched part as the picker shows it. */
export interface MidiPartInfo {
  /** Index in midiParts order (what a MidiPartChoice names). */
  index: number;
  name: string;
  program?: number;
  notes: number;
  lowest: number;
  highest: number;
  /** Distinct pitches with how often each sounds (for out-of-range counts per tuning). */
  pitches: [midi: number, count: number][];
  /** The tuning the import picks by itself (tuningForPart). */
  tuning: number[];
}

export interface MidiPlan {
  /** The title the import would give the score. */
  title: string;
  parts: MidiPartInfo[];
  /** Drum parts (channel 10), never imported. */
  drumParts: number;
}

/** A part to import, its tuning and capo (frets are counted from the capo). */
export interface MidiPartChoice {
  part: number;
  tuning: number[];
  capo?: number;
}

const MIN_STRINGS = 4;
const MAX_STRINGS = 8;
/** Highest capo fret the picker offers and the import accepts. */
export const MAX_MIDI_CAPO = 12;

/** What the picker shows before anything is imported. Throws as midiToEditScore does when there is nothing to read. */
export function planMidi(bytes: Uint8Array, opts: { title?: string } = {}): MidiPlan {
  const smf = parseSmf(bytes);
  const { parts, drumParts } = midiParts(smf);
  if (!parts.length) throw new Error(noPartsMessage(drumParts));
  const conductor = smf.format === 1 ? smf.tracks[0]?.name : '';
  const plan: MidiPlan = {
    title: opts.title || conductor || 'Untitled',
    drumParts,
    parts: parts.map((p, index) => {
      const counts = new Map<number, number>();
      for (const n of p.notes) counts.set(n.midi, (counts.get(n.midi) ?? 0) + 1);
      const pitches = [...counts.entries()].sort((a, b) => a[0] - b[0]);
      return {
        index,
        name: p.name,
        ...(p.program !== undefined ? { program: p.program } : {}),
        notes: p.notes.length,
        lowest: pitches[0][0],
        highest: pitches[pitches.length - 1][0],
        pitches,
        tuning: [...tuningForPart(p).tuning],
      };
    }),
  };
  planSources.set(plan, { smf, parts });
  return plan;
}

/** The parsed file behind a plan (kept out of the plan so it stays plain data). */
const planSources = new WeakMap<MidiPlan, { smf: Smf; parts: MidiPart[] }>();

/** What the import leaves out of one chosen part (MidiImportReport's two counts, for that part alone). */
export interface PartFit {
  /** Notes no string of the tuning (with the capo) can play. */
  outOfRange: number;
  /** Notes that are in range but don't fit in the chord's shape: more notes than strings, or past the hand's reach. */
  crowded: number;
}

/**
 * What the import would leave out of each chosen part, in `choices` order. Runs the
 * import's own code (the grid of the chosen parts, one voice, the fingering), so the
 * counts are the import's. Throws on choices the import refuses.
 */
export function partFits(plan: MidiPlan, choices: MidiPartChoice[]): PartFit[] {
  const src = planSources.get(plan);
  if (!src) throw new Error('This MIDI plan did not come from planMidi.');
  const bad = checkChoices(choices, src.parts.length);
  if (bad) throw new Error(bad);
  const { grids, notes } = importLayout(src.smf, choices.map((c) => src.parts[c.part]));
  return choices.map((c, i) => {
    const fit: BarsReport = { outOfRange: 0, crowded: 0, cut: 0, moved: 0, notes: 0 };
    segmentAndFinger(notes[i], grids, c.tuning, c.capo ?? 0, fit);
    return { outOfRange: fit.outOfRange, crowded: fit.crowded };
  });
}

/** What the import does when nobody chooses: the first MAX_MIDI_PARTS parts, each in its own tuning, no capo. */
export function defaultChoices(plan: MidiPlan): MidiPartChoice[] {
  return plan.parts.slice(0, MAX_MIDI_PARTS).map((p) => ({ part: p.index, tuning: [...p.tuning], capo: 0 }));
}

/** "Guitar" or "Bass", from the strings (the track name when the file gives none). */
export function instrumentFor(tuning: number[]): 'Guitar' | 'Bass' {
  return tuning.length <= 5 && tuning[0] < 34 ? 'Bass' : 'Guitar';
}

const GM_FAMILIES = [
  'Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects',
];

/** The General MIDI instrument family of a program (0-based), e.g. 25 → "Guitar"; undefined when unknown. */
export function gmFamily(program: number | undefined): string | undefined {
  if (program === undefined || !Number.isInteger(program) || program < 0 || program > 127) return undefined;
  return GM_FAMILIES[program >> 3];
}

function noPartsMessage(drumParts: number): string {
  return drumParts ? 'This MIDI file has only drums: there are no strings to write tab for.' : 'This MIDI file has no notes.';
}

/** A choice list the import can run, or the reason it can't (a programming error: the picker never sends these). */
function checkChoices(choices: MidiPartChoice[], partCount: number): string | null {
  if (!choices.length) return 'Choose at least one part to open.';
  if (choices.length > MAX_MIDI_PARTS) return `At most ${MAX_MIDI_PARTS} parts can be opened at once.`;
  const seen = new Set<number>();
  for (const c of choices) {
    if (!Number.isInteger(c.part) || c.part < 0 || c.part >= partCount) return `There is no part ${c.part + 1} in this file.`;
    if (seen.has(c.part)) return `Part ${c.part + 1} is chosen twice.`;
    seen.add(c.part);
    const t = c.tuning;
    if (!Array.isArray(t) || t.length < MIN_STRINGS || t.length > MAX_STRINGS
      || t.some((m, i) => !Number.isInteger(m) || m < 0 || m > 127 || (i > 0 && m < t[i - 1]))) {
      return `Part ${c.part + 1} needs a tuning of ${MIN_STRINGS} to ${MAX_STRINGS} strings, low to high.`;
    }
    const capo = c.capo ?? 0;
    if (!Number.isInteger(capo) || capo < 0 || capo > MAX_MIDI_CAPO) return `The capo goes on fret 0 to ${MAX_MIDI_CAPO}.`;
  }
  return null;
}

// ─── rhythm ───────────────────────────────────────────────────────────────

const STRAIGHT = TICKS_PER_QUARTER / 4; // a 16th
const TRIPLET = TICKS_PER_QUARTER / 3; // an eighth-note triplet

export interface BarGrid {
  start: number;
  ts: TimeSig;
  capacity: number;
  /** Chunks of the bar (quarters; dotted quarters in compound meters) and their grid step. */
  chunks: { start: number; len: number; step: number }[];
}

const isCompound = (ts: TimeSig) => ts.den === 8 && ts.num % 3 === 0 && ts.num > 3;

/** Snap points of a bar: its chunks' grid points (absolute ticks, bar end included). */
function gridPoints(g: BarGrid): number[] {
  const pts: number[] = [];
  for (const c of g.chunks) for (let o = 0; o < c.len; o += c.step) pts.push(g.start + c.start + o);
  pts.push(g.start + g.capacity);
  return pts;
}

/** The first point after `t`. */
const after = (pts: number[], t: number) => pts.find((x) => x > t) ?? t + STRAIGHT;

const nearest = (pts: number[], t: number) => {
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid] < t) lo = mid + 1; else hi = mid;
  }
  const a = pts[Math.max(0, lo - 1)];
  const b = pts[lo];
  return Math.abs(t - a) <= Math.abs(b - t) ? a : b;
};

/**
 * The bars, and per beat a straight 16th or an eighth-triplet grid: triplets where
 * the onsets in that beat sit clearly closer to a triplet grid (at least two of them).
 */
export function buildGrids(barStarts: { tick: number; ts: TimeSig }[], onsets: number[]): BarGrid[] {
  const sorted = [...onsets].sort((a, b) => a - b);
  return barStarts.map(({ tick, ts }) => {
    const capacity = barCapacity(ts);
    const chunkLen = isCompound(ts) ? TICKS_PER_QUARTER * 1.5 : TICKS_PER_QUARTER;
    const chunks: BarGrid['chunks'] = [];
    for (let s = 0; s < capacity; s += chunkLen) {
      const len = Math.min(chunkLen, capacity - s);
      let step = STRAIGHT;
      if (len === TICKS_PER_QUARTER) {
        const a = tick + s - STRAIGHT / 2;
        const b = tick + s + len - STRAIGHT / 2;
        const inside = sorted.filter((t) => t >= a && t < b);
        if (inside.length >= 2) {
          const err = (st: number) => inside.reduce((e, t) => { const o = t - tick - s; return e + Math.abs(o - Math.round(o / st) * st); }, 0);
          const offGrid = inside.some((t) => { const o = ((t - tick - s) % STRAIGHT + STRAIGHT) % STRAIGHT; return o > STRAIGHT / 4 && o < STRAIGHT * 3 / 4; });
          if (offGrid && err(TRIPLET) < err(STRAIGHT) * 0.6) step = TRIPLET;
        }
      }
      chunks.push({ start: s, len, step });
    }
    return { start: tick, ts, capacity, chunks };
  });
}

/** A segment of one part's single voice: a chord (or a rest) from `start` to `end`. */
interface Segment { start: number; end: number; midis: number[] }

/** Which chunk of the bar holds bar-relative position `p`. */
const chunkAt = (g: BarGrid, p: number) => g.chunks.find((c) => p >= c.start && p < c.start + c.len) ?? g.chunks[g.chunks.length - 1];

/** A plain (non-triplet) value may start or end at `p`: a chunk start, or a 16th point of a straight chunk. */
function straightPoint(g: BarGrid, p: number): boolean {
  if (p === g.capacity) return true;
  const c = chunkAt(g, p);
  if (p === c.start) return true;
  return c.step === STRAIGHT && (p - c.start) % STRAIGHT === 0;
}

/** Plain values, longest first, as [ticks, dur, dots]. */
const PLAIN: [number, EditBeat['dur'], 0 | 1][] = [
  [3840, 1, 0], [2880, 2, 1], [1920, 2, 0], [1440, 4, 1], [960, 4, 0], [720, 8, 1], [480, 8, 0], [240, 16, 0],
];

/**
 * Spell bar-relative [p, e) as note values: the longest that starts and ends on a
 * point of the grid and doesn't cross a beat unless it starts on one; inside a
 * triplet beat, triplet quarters and eighths.
 */
export function spellSpan(g: BarGrid, p0: number, e: number): Pick<EditBeat, 'dur' | 'dots' | 'tuplet'>[] {
  const out: Pick<EditBeat, 'dur' | 'dots' | 'tuplet'>[] = [];
  let p = p0;
  let guard = 0;
  while (p < e && guard++ < 200) {
    const c = chunkAt(g, p);
    const nextBeat = c.start + c.len;
    let placed = false;
    if (straightPoint(g, p)) {
      for (const [ticks, dur, dots] of PLAIN) {
        const q = p + ticks;
        if (q > e || !straightPoint(g, q)) continue;
        if (p !== c.start && q > nextBeat) continue;
        // A dotted value must start on a beat or on its own value's half.
        if (dots && p !== c.start && (p - c.start) % (ticks / 3) !== 0) continue;
        out.push({ dur, dots, tuplet: 0 });
        p = q;
        placed = true;
        break;
      }
    }
    if (!placed && c.step === TRIPLET) {
      const rel = p - c.start;
      const two = rel === 0 && p + 2 * TRIPLET <= e;
      out.push({ dur: two ? 4 : 8, dots: 0, tuplet: 3 });
      p += two ? 2 * TRIPLET : TRIPLET;
      placed = true;
    }
    // Off the grid (snapped times never are): stop; the caller fills the bar with exact rests.
    if (!placed) break;
  }
  return out;
}

// ─── the import ───────────────────────────────────────────────────────────

export interface MidiImportReport {
  parts: number;
  /** Drum parts left out (no strings). */
  drumParts: number;
  /** Pitched parts past MAX_MIDI_PARTS left out when nobody chose the parts. */
  partsOver: number;
  /** Notes no string of the chosen tuning could play. */
  outOfRange: number;
  /** Notes in range that didn't fit in their chord's shape (more notes than strings, or past the hand's reach). */
  crowded: number;
  /** Notes cut short because the next chord started while they sounded (one voice per part). */
  cut: number;
  /** Notes whose start moved more than a 32nd to reach the grid. */
  moved: number;
  /** Tempo changes not at a bar start (the model holds one per bar). */
  tempoMidBar: number;
  notes: number;
}

export interface MidiImportResult {
  score: EditScore;
  report: MidiImportReport;
}

export const MAX_MIDI_BARS = 2000;
export const MAX_MIDI_PARTS = 16;

const toModel = (tick: number, ppq: number) => Math.round((tick * TICKS_PER_QUARTER) / ppq);

/**
 * The bars of the chosen parts and their notes in model ticks: bars from the meter
 * changes (a change starts a new bar) up to the end of the chosen parts, each beat's
 * grid from their onsets. The picker's counts and the import share it.
 */
function importLayout(smf: Smf, parts: MidiPart[]): { grids: BarGrid[]; notes: { start: number; end: number; midi: number }[][] } {
  const ppq = smf.ppq;
  const lastEnd = Math.max(1, ...parts.flatMap((pt) => pt.notes.map((n) => toModel(n.end, ppq))));
  const meters = smf.meters.map((m) => ({ tick: toModel(m.tick, ppq), ts: { num: m.num, den: m.den } }));
  const barStarts: { tick: number; ts: TimeSig }[] = [];
  let t = 0;
  let ts: TimeSig = { num: 4, den: 4 };
  let mi = 0;
  while (t < lastEnd && barStarts.length < MAX_MIDI_BARS) {
    while (mi < meters.length && meters[mi].tick <= t) ts = meters[mi++].ts;
    barStarts.push({ tick: t, ts });
    // A meter change inside a bar takes effect at the next bar line.
    t += barCapacity(ts);
  }
  if (!barStarts.length) barStarts.push({ tick: 0, ts });
  const onsets = parts.flatMap((pt) => pt.notes.map((n) => toModel(n.tick, ppq)));
  return {
    grids: buildGrids(barStarts, onsets),
    notes: parts.map((pt) => pt.notes.map((n) => ({ start: toModel(n.tick, ppq), end: toModel(n.end, ppq), midi: n.midi }))),
  };
}

/**
 * A MIDI file as a Write score: one tab track per pitched part (up to MAX_MIDI_PARTS),
 * bars from the file's meter, its key and tempo, markers as sections.
 */
export function midiToEditScore(
  bytes: Uint8Array,
  opts: { title?: string; parts?: MidiPartChoice[] } = {},
): MidiImportResult {
  const smf = parseSmf(bytes);
  const { parts: allParts, drumParts } = midiParts(smf);
  if (!allParts.length) throw new Error(noPartsMessage(drumParts));
  const choices = opts.parts ?? allParts.slice(0, MAX_MIDI_PARTS).map((p, i) => ({ part: i, tuning: tuningForPart(p).tuning, capo: 0 }));
  const bad = checkChoices(choices, allParts.length);
  if (bad) throw new Error(bad);
  const parts = choices.map((c) => allParts[c.part]);
  const partsOver = opts.parts ? 0 : allParts.length - parts.length;
  const { grids, notes } = importLayout(smf, parts);
  const ppq = smf.ppq;
  const report: MidiImportReport = { parts: parts.length, drumParts, partsOver, outOfRange: 0, crowded: 0, cut: 0, moved: 0, tempoMidBar: 0, notes: 0 };

  const tracks: EditTrack[] = parts.map((part, i) => {
    const { tuning } = choices[i];
    const capo = choices[i].capo ?? 0;
    const bars = notesToBars(notes[i], grids, tuning, capo, report);
    const name = part.name && !/^Track \d+$/.test(part.name) ? part.name : instrumentFor(tuning);
    return { name, tuning: [...tuning], capo, bars };
  });

  // Score-wide marks on every track's bars: key, tempo changes, markers as sections.
  const barIndexAt = (tick: number) => {
    let i = 0;
    while (i + 1 < grids.length && grids[i + 1].start <= tick) i++;
    return i;
  };
  const keys: (KeySig | undefined)[] = grids.map(() => undefined);
  let key: KeySig | undefined;
  let ki = 0;
  const keyEvents = smf.keys.map((k) => ({ tick: toModel(k.tick, ppq), key: k }));
  grids.forEach((g, i) => {
    while (ki < keyEvents.length && keyEvents[ki].tick < g.start + g.capacity) {
      const k = keyEvents[ki++].key;
      key = k.fifths === 0 && !k.minor ? undefined : { fifths: Math.max(-7, Math.min(7, k.fifths)), ...(k.minor ? { minor: true as const } : {}) };
    }
    keys[i] = key;
  });
  let tempo = 120;
  const tempoAt: (number | undefined)[] = grids.map(() => undefined);
  for (const tp of smf.tempos) {
    const tick = toModel(tp.tick, ppq);
    const bpm = Math.round(tp.bpm * 10) / 10;
    const i = barIndexAt(tick);
    if (tick === 0) { tempo = bpm; continue; }
    if (tick === grids[i].start) tempoAt[i] = bpm;
    else report.tempoMidBar++;
  }
  const sections: (string | undefined)[] = grids.map(() => undefined);
  for (const m of smf.markers) if (m.text) sections[barIndexAt(toModel(m.tick, ppq))] ??= m.text;

  let prevTempo = tempo;
  const tempoMarks = tempoAt.map((bpm) => {
    if (bpm === undefined || bpm === prevTempo) return undefined;
    prevTempo = bpm;
    return bpm;
  });
  for (const tr of tracks) {
    tr.bars = tr.bars.map((b, i) => ({
      ...b,
      ...(keys[i] ? { key: { ...keys[i]! } } : {}),
      ...(i > 0 && tempoMarks[i] !== undefined ? { tempo: tempoMarks[i] } : {}),
      ...(sections[i] ? { section: { marker: '', text: sections[i]! } } : {}),
    }));
  }

  const conductor = smf.format === 1 ? smf.tracks[0]?.name : '';
  return {
    score: { title: opts.title || conductor || 'Untitled', artist: '', tempo, tracks },
    report,
  };
}

/** What turning notes into bars counted (part of MidiImportReport). */
export type BarsReport = Pick<MidiImportReport, 'outOfRange' | 'crowded' | 'cut' | 'moved' | 'notes'>;

/**
 * Notes (model ticks from the first grid's start) → one voice of tab bars on `grids`:
 * onsets and ends snapped to the grid, chords grouped by start, a note still sounding at
 * the next chord cut there, strings and frets by Viterbi, values spelled per bar, notes
 * over a beat or bar line tied, every bar filled exactly. Shared by MIDI files and live takes.
 */
export function notesToBars(
  notes: { start: number; end: number; midi: number }[],
  grids: BarGrid[],
  tuning: number[],
  capo: number,
  report: BarsReport,
): EditBar[] {
  const { segs, fits } = segmentAndFinger(notes, grids, tuning, capo, report);
  return spellBars(segs, fits, grids);
}

/**
 * Snap the notes to the grid, group them into one voice of chords and rests, and
 * finger the whole part (Viterbi). Counts what is moved, cut and left out.
 */
function segmentAndFinger(
  notes: { start: number; end: number; midi: number }[],
  grids: BarGrid[],
  tuning: number[],
  capo: number,
  report: BarsReport,
): { segs: Segment[]; fits: ChordFit[] } {
  const points = grids.flatMap(gridPoints);
  const songStart = grids[0].start;
  const songEnd = grids[grids.length - 1].start + grids[grids.length - 1].capacity;
  const snapped = notes
    .map((n) => {
      let s = nearest(points, n.start);
      // A note rounding onto the last bar line starts on the grid point before it instead.
      if (s >= songEnd) s = [...points].reverse().find((x) => x < songEnd) ?? songStart;
      if (Math.abs(s - n.start) > TICKS_PER_QUARTER / 8) report.moved++;
      let e = nearest(points, n.end);
      if (e <= s) e = after(points, s);
      return { start: s, end: Math.min(e, songEnd), midi: n.midi };
    })
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  report.notes += snapped.length;
  const starts = [...new Set(snapped.map((n) => n.start))];
  const segs: Segment[] = [];
  let cursor = songStart;
  starts.forEach((s, i) => {
    const next = starts[i + 1] ?? songEnd;
    const here = snapped.filter((n) => n.start === s);
    let end = Math.max(...here.map((n) => n.end));
    if (end > next) { report.cut += here.filter((n) => n.end > next).length; end = next; }
    if (s > cursor) segs.push({ start: cursor, end: s, midis: [] });
    segs.push({ start: s, end, midis: [...new Set(here.map((n) => n.midi))] });
    cursor = end;
  });
  if (cursor < songEnd) segs.push({ start: cursor, end: songEnd, midis: [] });

  // Strings and frets for the whole part at once.
  const fits = fingerSequence(segs.map((x) => x.midis), tuning, capo);
  fits.forEach((f, i) => {
    const unplayable = f.left.filter((m) => !playable(m, tuning, capo)).length;
    report.outOfRange += unplayable;
    report.crowded += f.left.length - unplayable;
    if (f.notes.length === 0 && segs[i].midis.length) segs[i] = { ...segs[i], midis: [] };
  });
  return { segs, fits };
}

/** Segments as bars: each split at bar lines, spelled into beats; a continued note is tied; every bar filled exactly. */
function spellBars(segs: Segment[], fits: ChordFit[], grids: BarGrid[]): EditBar[] {
  // Bars: each segment split at bar lines, spelled into beats; a continued note is tied.
  const bars: EditBar[] = grids.map((g) => ({ timeSig: { ...g.ts }, beats: [] }));
  segs.forEach((seg, si) => {
    const fitted = fits[si].notes;
    let first = true;
    grids.forEach((g, bi) => {
      const a = Math.max(seg.start, g.start);
      const b = Math.min(seg.end, g.start + g.capacity);
      if (a >= b) return;
      for (const v of spellSpan(g, a - g.start, b - g.start)) {
        const beat: EditBeat = { ...v, rest: fitted.length === 0, notes: [] };
        if (fitted.length) beat.notes = fitted.map((n): EditNote => (first ? { ...n } : { ...n, tie: true }));
        bars[bi].beats.push(beat);
        first = false;
      }
    });
  });
  for (const b of bars) {
    if (!b.beats.length) b.beats = emptyBar(b.timeSig).beats;
    const short = barCapacity(b.timeSig) - barTicks(b);
    if (short > 0) b.beats.push(...(exactRests(short) ?? []));
  }
  return bars;
}

/** One line for the toast: what was read and what was left out. */
export function midiImportSummary(r: MidiImportReport): string {
  const parts = [`Read ${r.parts} part${r.parts === 1 ? '' : 's'} from MIDI as tab`];
  const left: string[] = [];
  if (r.drumParts) left.push(`${r.drumParts} drum part${r.drumParts === 1 ? '' : 's'} (no strings)`);
  if (r.partsOver) left.push(`${r.partsOver} more part${r.partsOver === 1 ? '' : 's'} (${MAX_MIDI_PARTS} are read at most)`);
  if (r.outOfRange) left.push(`${r.outOfRange} note${r.outOfRange === 1 ? '' : 's'} out of the instrument's range`);
  if (r.crowded) left.push(`${r.crowded} note${r.crowded === 1 ? '' : 's'} that couldn't be fingered with the rest of the chord`);
  if (r.cut) left.push(`${r.cut} held note${r.cut === 1 ? '' : 's'} cut where the next chord starts`);
  if (r.tempoMidBar) left.push(`${r.tempoMidBar} tempo change${r.tempoMidBar === 1 ? '' : 's'} inside a bar`);
  let s = parts[0];
  if (left.length) s += `. Left out: ${left.join(', ')}`;
  if (r.moved) s += `. ${r.moved} note${r.moved === 1 ? '' : 's'} moved to the nearest 16th or triplet`;
  return `${s}.`;
}

