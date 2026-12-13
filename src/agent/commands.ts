// commands.ts — the Ask agent's command layer (Phase W5 part 2).
//
// Claude never edits the score directly: each tool call it makes is parsed into one
// of these typed commands (tools.ts) and run through the SAME pure op the Write
// place uses (progression, barOps, ops, transpose). So every rule the editor keeps —
// bars sum exactly, keys and repeats on all tracks, nothing off the neck — holds for
// the agent too, and a refusal comes back as the op's own sentence for Claude to act
// on. Pure and headless: (state, command) → new state, never mutating.

import { clampCursor, deleteBar, insertBar } from '../write/ops';
import { setCapo, setKey, setMeter, setRepeatEnd, setSection, setTempo, setTuning, toggleRepeatStart } from '../write/barOps';
import { keyName, METER_DENOMINATORS, MAX_REPEAT, type Cursor, type EditScore, type KeySig } from '../write/model';
import { parseProgression, writeProgression } from '../write/progression';
import type { PatternId } from '../write/patterns';
import { TUNINGS } from '../write/templates';
import { MAX_TRANSPOSE, transposeScore } from '../write/transpose';
import { scoreSummary } from './summary';

/** Tuning presets Claude may name, each pinned to a Write preset label (templates.ts). */
export const TUNING_PRESETS = {
  standard: 'Standard (E A D G B E)',
  'drop-d': 'Drop D (D A D G B E)',
  'half-step-down': 'Half step down (Eb)',
  'whole-step-down': 'Whole step down (D)',
  'open-g': 'Open G (D G D G B D)',
  'open-d': 'Open D (D A D F# A D)',
  'open-e': 'Open E (E B E G# B E)',
  dadgad: 'DADGAD',
  'seven-string': '7-string standard (B E A D G B E)',
  bass: 'Bass standard (E A D G)',
  'bass-drop-d': 'Bass Drop D (D A D G)',
  'bass-five-string': 'Bass 5-string (B E A D G)',
} as const;
export type TuningId = keyof typeof TUNING_PRESETS;
export const TUNING_IDS = Object.keys(TUNING_PRESETS) as TuningId[];

/** The tuning (MIDI, low → high) behind a preset id; null if the preset is gone. */
export function tuningOf(id: TuningId): number[] | null {
  return TUNINGS.find((t) => t.label === TUNING_PRESETS[id])?.tuning.slice() ?? null;
}

export const MAX_INSERT_BARS = 64;
export const MAX_TITLE = 120;

/** Where write_chords starts: the user's cursor bar, a given bar, or after the last bar. */
export type WriteWhere = 'cursor' | 'bar' | 'end';

/**
 * One command per tool. Bar and track numbers are 1-based, as the score summary and
 * the screen show them; `track: 0` means the track the user's cursor is in.
 */
export type AgentCommand =
  | { tool: 'write_chords'; chords: string; pattern: PatternId; where: WriteWhere; bar: number; track: number }
  | { tool: 'set_meter'; bar: number; beats: number; beat_unit: number }
  | { tool: 'set_key'; bar: number; key: string }
  | { tool: 'set_tempo'; bar: number; bpm: number }
  | { tool: 'set_section'; bar: number; name: string }
  | { tool: 'set_repeat'; first_bar: number; last_bar: number; times: number }
  | { tool: 'insert_bars'; after_bar: number; count: number }
  | { tool: 'delete_bars'; first_bar: number; count: number }
  | { tool: 'set_tuning'; track: number; tuning: TuningId }
  | { tool: 'set_capo'; track: number; fret: number }
  | { tool: 'transpose'; semitones: number }
  | { tool: 'set_title'; title: string; artist: string }
  | { tool: 'read_score' };

export type AgentTool = AgentCommand['tool'];

export interface AgentState {
  score: EditScore;
  /** The user's cursor (kept valid as bars come and go). */
  cursor: Cursor;
  /** Bar index the user should land on afterwards (the first bar written), if any. */
  focusBar?: number;
}

export type CommandOutcome =
  | { ok: true; state: AgentState; /** Sent back to Claude. */ result: string; /** A change for the user's list; absent for reads. */ change?: string }
  | { ok: false; error: string };

const refuse = (error: string): CommandOutcome => ({ ok: false, error });

const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
const MINOR_FIFTHS = [-3, 4, -1, -6, 1, -4, 3, -2, 5, 0, -5, 2];

/**
 * A key name → key signature: "A", "F#m", "Bb major", "c# minor", "Ebm". The spelling
 * typed is kept when a signature has it (Gb = 6 flats, F# = 6 sharps); otherwise
 * the family spelling of that pitch (A# → Bb). Null when it isn't a key.
 */
export function parseKeyName(text: string): KeySig | null {
  const m = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(m|min|minor|maj|major)?\s*$/.exec(text);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2];
  const minor = m[3] !== undefined && /^m(in(or)?)?$/.test(m[3]);
  const name = `${letter}${acc}${minor ? 'm' : ''}`;
  for (let f = -7; f <= 7; f++) {
    const k: KeySig = minor ? { fifths: f, minor: true } : { fifths: f };
    if (keyName(k) === name) return k;
  }
  const pc = (((NOTE_PC[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0)) % 12) + 12) % 12;
  return minor ? { fifths: MINOR_FIFTHS[pc], minor: true } : { fifths: MAJOR_FIFTHS[pc] };
}

function barCount(s: AgentState): number {
  return s.score.tracks[0]?.bars.length ?? 0;
}

/** A 1-based bar number → index, or the reason it isn't a bar. */
function barIndex(s: AgentState, bar: number, allowAfterLast = false): number | string {
  const n = barCount(s);
  const max = allowAfterLast ? n + 1 : n;
  if (!Number.isInteger(bar) || bar < 1 || bar > max) {
    return `There is no bar ${bar}: the score has ${n} ${n === 1 ? 'bar' : 'bars'}${allowAfterLast ? ` (use ${n + 1} to add after the last one)` : ''}.`;
  }
  return bar - 1;
}

/** A 1-based track number (0 = the cursor's) → index, or the reason it isn't a track. */
function trackIndex(s: AgentState, track: number): number | string {
  if (track === 0) return s.cursor.track;
  const n = s.score.tracks.length;
  if (!Number.isInteger(track) || track < 0 || track > n) return `There is no track ${track}: the score has ${n}.`;
  return track - 1;
}

const at = (s: AgentState, bar: number, track = s.cursor.track): Cursor => ({ ...s.cursor, track, bar, beat: 0 });

/** Keep the user's cursor on a real bar after bars come and go. */
function settle(state: AgentState, score: EditScore): AgentState {
  const cursor = clampCursor(score, state.cursor);
  const n = score.tracks[0]?.bars.length ?? 0;
  const focusBar = state.focusBar === undefined ? undefined : Math.min(state.focusBar, Math.max(0, n - 1));
  return { score, cursor, ...(focusBar === undefined ? {} : { focusBar }) };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Run one command on the state. A refusal leaves the state as it was. */
export function applyCommand(state: AgentState, cmd: AgentCommand): CommandOutcome {
  switch (cmd.tool) {
    case 'read_score':
      return { ok: true, state, result: scoreSummary(state.score, state.cursor) };

    case 'write_chords': {
      const ti = trackIndex(state, cmd.track);
      if (typeof ti === 'string') return refuse(ti);
      const prog = parseProgression(cmd.chords);
      if (prog.errors.length) {
        const e = prog.errors[0];
        const near = cmd.chords.slice(e.at, e.at + 12).trim();
        return refuse(`${e.message}${near ? ` (at "${near}")` : ''}`);
      }
      let from: number;
      if (cmd.where === 'cursor') from = state.cursor.bar;
      else if (cmd.where === 'end') from = barCount(state);
      else {
        const bi = barIndex(state, cmd.bar, true);
        if (typeof bi === 'string') return refuse(bi);
        from = bi;
      }
      const r = writeProgression(state.score, at(state, Math.min(from, Math.max(0, barCount(state) - 1)), ti), prog, cmd.pattern, from);
      if (r.error) return refuse(r.error);
      const n = r.bars ?? prog.bars.length;
      const track = r.score.tracks[ti]?.name ?? `track ${ti + 1}`;
      const next = settle({ ...state, focusBar: state.focusBar ?? from }, r.score);
      const change = `Wrote ${plural(n, 'bar')} of chords from bar ${from + 1} (${track}).`;
      return { ok: true, state: next, change, result: `${change} The score now has ${plural(barCount(next), 'bar')}.` };
    }

    case 'set_meter': {
      const bi = barIndex(state, cmd.bar);
      if (typeof bi === 'string') return refuse(bi);
      if (!(METER_DENOMINATORS as readonly number[]).includes(cmd.beat_unit)) return refuse('The beat unit is 1, 2, 4, 8, 16 or 32.');
      const r = setMeter(state.score, at(state, bi), { num: cmd.beats, den: cmd.beat_unit });
      if (r.error) return refuse(r.error);
      const change = `Meter ${cmd.beats}/${cmd.beat_unit} from bar ${cmd.bar}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'set_key': {
      const bi = barIndex(state, cmd.bar);
      if (typeof bi === 'string') return refuse(bi);
      const key = parseKeyName(cmd.key);
      if (!key) return refuse(`"${cmd.key}" isn't a key: write it like A, F#m, Bb or C minor.`);
      const r = setKey(state.score, at(state, bi), key);
      if (r.error) return refuse(r.error);
      const change = `Key ${keyName(key)} from bar ${cmd.bar}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'set_tempo': {
      const bi = barIndex(state, cmd.bar);
      if (typeof bi === 'string') return refuse(bi);
      const r = setTempo(state.score, at(state, bi), cmd.bpm);
      if (r.error) return refuse(r.error);
      const change = bi === 0 ? `Tempo ${Math.round(cmd.bpm)} BPM.` : `Tempo ${Math.round(cmd.bpm)} BPM from bar ${cmd.bar}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'set_section': {
      const bi = barIndex(state, cmd.bar);
      if (typeof bi === 'string') return refuse(bi);
      const r = setSection(state.score, at(state, bi), cmd.name);
      if (r.error) return refuse(r.error);
      const name = cmd.name.trim();
      const change = name ? `Section "${name}" at bar ${cmd.bar}.` : `Removed the section at bar ${cmd.bar}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'set_repeat': {
      const a = barIndex(state, cmd.first_bar);
      if (typeof a === 'string') return refuse(a);
      const b = barIndex(state, cmd.last_bar);
      if (typeof b === 'string') return refuse(b);
      if (b < a) return refuse('A repeat ends on or after the bar it starts on.');
      if (!Number.isInteger(cmd.times) || cmd.times === 1 || cmd.times < 0 || cmd.times > MAX_REPEAT) {
        return refuse(`A repeat is played 2 to ${MAX_REPEAT} times (0 removes it).`);
      }
      const startOn = Boolean(state.score.tracks[0]?.bars[a]?.repeatStart);
      let score = state.score;
      if (cmd.times > 0 ? !startOn : startOn) score = toggleRepeatStart(score, at(state, a)).score;
      const r = setRepeatEnd(score, at(state, b), cmd.times);
      if (r.error) return refuse(r.error);
      const change = cmd.times > 0
        ? `Repeat bars ${cmd.first_bar}–${cmd.last_bar}, played ${cmd.times} times.`
        : `Removed the repeat over bars ${cmd.first_bar}–${cmd.last_bar}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'insert_bars': {
      const bi = barIndex(state, cmd.after_bar);
      if (typeof bi === 'string') return refuse(bi);
      if (!Number.isInteger(cmd.count) || cmd.count < 1 || cmd.count > MAX_INSERT_BARS) {
        return refuse(`Insert 1 to ${MAX_INSERT_BARS} bars at a time.`);
      }
      let score = state.score;
      for (let i = 0; i < cmd.count; i++) score = insertBar(score, at(state, bi)).score;
      const change = `Inserted ${plural(cmd.count, 'empty bar')} after bar ${cmd.after_bar}.`;
      const shifted = state.cursor.bar > bi ? { ...state.cursor, bar: state.cursor.bar + cmd.count } : state.cursor;
      return { ok: true, state: settle({ ...state, cursor: shifted }, score), change, result: change };
    }

    case 'delete_bars': {
      const bi = barIndex(state, cmd.first_bar);
      if (typeof bi === 'string') return refuse(bi);
      const n = barCount(state);
      if (!Number.isInteger(cmd.count) || cmd.count < 1 || bi + cmd.count > n) {
        return refuse(`Bars ${cmd.first_bar}–${cmd.first_bar + cmd.count - 1} aren't all there: the score has ${plural(n, 'bar')}.`);
      }
      if (cmd.count >= n) return refuse('A score needs at least one bar.');
      let score = state.score;
      for (let i = 0; i < cmd.count; i++) {
        const r = deleteBar(score, at(state, bi));
        if (r.error) return refuse(r.error);
        score = r.score;
      }
      const c = state.cursor;
      const cursorBar = c.bar < bi ? c.bar : c.bar >= bi + cmd.count ? c.bar - cmd.count : bi;
      const change = cmd.count === 1 ? `Deleted bar ${cmd.first_bar}.` : `Deleted bars ${cmd.first_bar}–${cmd.first_bar + cmd.count - 1}.`;
      return { ok: true, state: settle({ ...state, cursor: { ...c, bar: cursorBar, beat: 0 } }, score), change, result: change };
    }

    case 'set_tuning': {
      const ti = trackIndex(state, cmd.track);
      if (typeof ti === 'string') return refuse(ti);
      const tuning = tuningOf(cmd.tuning);
      if (!tuning) return refuse(`There is no "${cmd.tuning}" tuning.`);
      const r = setTuning(state.score, { ...at(state, 0, ti) }, tuning);
      if (r.error) return refuse(r.error);
      const change = `${r.score.tracks[ti].name}: tuning ${TUNING_PRESETS[cmd.tuning]}. Frets stay, so the notes sound in the new tuning.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'set_capo': {
      const ti = trackIndex(state, cmd.track);
      if (typeof ti === 'string') return refuse(ti);
      const r = setCapo(state.score, at(state, 0, ti), cmd.fret);
      if (r.error) return refuse(r.error);
      const change = `${r.score.tracks[ti].name}: ${cmd.fret ? `capo on fret ${cmd.fret}` : 'no capo'}.`;
      return { ok: true, state: settle(state, r.score), change, result: change };
    }

    case 'transpose': {
      if (!Number.isInteger(cmd.semitones) || Math.abs(cmd.semitones) > MAX_TRANSPOSE) {
        return refuse(`Transpose by −${MAX_TRANSPOSE} to ${MAX_TRANSPOSE} semitones.`);
      }
      const r = transposeScore(state.score, cmd.semitones);
      if (r.error) return refuse(r.error);
      const n = cmd.semitones;
      const change = n === 0 ? 'Nothing to transpose.' : `Transposed ${n > 0 ? 'up' : 'down'} ${plural(Math.abs(n), 'semitone')}.`;
      return { ok: true, state: settle(state, r.score), ...(n === 0 ? {} : { change }), result: change };
    }

    case 'set_title': {
      const title = cmd.title.trim().replace(/\s+/g, ' ');
      const artist = cmd.artist.trim().replace(/\s+/g, ' ');
      if (!title) return refuse('A title needs some text.');
      if (title.length > MAX_TITLE || artist.length > MAX_TITLE) return refuse(`Titles and artists have at most ${MAX_TITLE} characters.`);
      const change = artist ? `Title "${title}", by ${artist}.` : `Title "${title}".`;
      return { ok: true, state: { ...state, score: { ...state.score, title, artist } }, change, result: change };
    }
  }
}
