// tools.ts — the Ask agent's tools: one JSON-schema definition per command, and the
// type guard that turns a tool call's input into a typed AgentCommand (Phase W5 part 2).
//
// Schemas are `strict` (every property required, no extras) so Claude's input already
// has the right shape; the guards check it again anyway — a tool call is untrusted
// input, and ranges (bars, BPM, frets) are left to the guards and the ops, because
// strict schemas don't carry numeric limits. One table drives both, so a tool can't
// exist without its guard.

import type Anthropic from '@anthropic-ai/sdk';
import { PATTERNS, isPatternId } from '../write/patterns';
import { MAX_INSERT_BARS, TUNING_IDS, TUNING_PRESETS, type AgentCommand, type AgentTool, type TuningId, type WriteWhere } from './commands';

type Schema = Anthropic.Beta.BetaTool['input_schema'];
type Parsed = { ok: true; cmd: AgentCommand } | { ok: false; error: string };

interface ToolSpec {
  description: string;
  properties: Record<string, Record<string, unknown>>;
  parse: (input: Record<string, unknown>) => Parsed;
}

const int = (description: string) => ({ type: 'integer', description });
const str = (description: string) => ({ type: 'string', description });
const oneOf = (values: readonly string[], description: string) => ({ type: 'string', enum: [...values], description });

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const bad = (error: string): Parsed => ({ ok: false, error });
const good = (cmd: AgentCommand): Parsed => ({ ok: true, cmd });

/** Check that `input` has exactly these fields of these kinds; the reason if not. */
function shape(input: Record<string, unknown>, fields: Record<string, 'int' | 'str'>): string | null {
  for (const [k, kind] of Object.entries(fields)) {
    const v = input[k];
    if (kind === 'int' ? !isInt(v) : !isStr(v)) return `"${k}" must be ${kind === 'int' ? 'a whole number' : 'text'}.`;
  }
  const extra = Object.keys(input).find((k) => !(k in fields));
  return extra ? `"${extra}" isn't a field of this tool.` : null;
}

const WHERE: readonly WriteWhere[] = ['cursor', 'bar', 'end'];
const BAR = 'Bar number, 1-based, as in the score summary.';
const TRACK = 'Track number, 1-based; 0 means the track the user\'s cursor is in.';

const PATTERN_HELP = PATTERNS.map((p) => `${p.id} (${p.label}: ${p.hint})`).join('; ');

export const TOOL_SPECS: Record<AgentTool, ToolSpec> = {
  write_chords: {
    description:
      'Write a chord progression as tab: every chord is voiced on the track\'s strings and played in the pattern. ' +
      'This is how to write music — chords, grooves, whole song forms. Bars past the end of the score are added; ' +
      'bars it lands on are replaced in that track. Text grammar: bars between | ("| G | Em C | D |", two chords share a bar evenly); ' +
      'no | at all = one chord a bar ("G Em C D"); "." holds the chord a beat longer ("| C . . G |" = 3 beats C, 1 beat G); ' +
      '"%" repeats the bar before; "| D | x2" writes that bar twice; "|: G | C :| x3" is a repeat sign played 3 times; ' +
      '"[Chorus]" names the section starting at the next bar; "N.C." is no chord. Write chord names with an uppercase root ' +
      '(Am, F#m7, Bb, C/G): a lowercase root means minor.',
    properties: {
      chords: str('The progression, in the grammar above.'),
      pattern: oneOf(PATTERNS.map((p) => p.id), `How each chord is played: ${PATTERN_HELP}.`),
      where: oneOf(WHERE, '"cursor" = from the bar the user\'s cursor is on; "bar" = from `bar`; "end" = after the last bar.'),
      bar: int('First bar to write when where is "bar" (1-based; the bar count + 1 appends). Ignored otherwise: send 1.'),
      track: int(TRACK),
    },
    parse(i) {
      const e = shape(i, { chords: 'str', pattern: 'str', where: 'str', bar: 'int', track: 'int' });
      if (e) return bad(e);
      if (!isPatternId(i.pattern)) return bad(`"${String(i.pattern)}" isn't a pattern.`);
      if (!WHERE.includes(i.where as WriteWhere)) return bad('"where" is cursor, bar or end.');
      if (!(i.chords as string).trim()) return bad('Send some chords.');
      return good({ tool: 'write_chords', chords: i.chords as string, pattern: i.pattern, where: i.where as WriteWhere, bar: i.bar as number, track: i.track as number });
    },
  },
  set_meter: {
    description: 'Change the time signature from a bar on, up to the next meter change. Refused if notes would not fit.',
    properties: { bar: int(BAR), beats: int('Beats per bar, 1–32 (the top number).'), beat_unit: int('Beat note: 1, 2, 4, 8, 16 or 32 (the bottom number).') },
    parse(i) {
      const e = shape(i, { bar: 'int', beats: 'int', beat_unit: 'int' });
      return e ? bad(e) : good({ tool: 'set_meter', bar: i.bar as number, beats: i.beats as number, beat_unit: i.beat_unit as number });
    },
  },
  set_key: {
    description: 'Set the key signature from a bar on, up to the next key change. It changes no notes.',
    properties: { bar: int(BAR), key: str('Key name: "A", "F#m", "Bb", "C minor".') },
    parse(i) {
      const e = shape(i, { bar: 'int', key: 'str' });
      return e ? bad(e) : good({ tool: 'set_key', bar: i.bar as number, key: i.key as string });
    },
  },
  set_tempo: {
    description: 'Set the tempo in BPM (20–400). At bar 1 it is the song\'s tempo; at a later bar it is a tempo change there.',
    properties: { bar: int(BAR), bpm: int('Beats per minute, 20–400.') },
    parse(i) {
      const e = shape(i, { bar: 'int', bpm: 'int' });
      return e ? bad(e) : good({ tool: 'set_tempo', bar: i.bar as number, bpm: i.bpm as number });
    },
  },
  set_section: {
    description: 'Name the section starting at a bar ("Verse", "Chorus", "Solo"); an empty name removes it.',
    properties: { bar: int(BAR), name: str('Section name, at most 60 characters, or "" to remove.') },
    parse(i) {
      const e = shape(i, { bar: 'int', name: 'str' });
      return e ? bad(e) : good({ tool: 'set_section', bar: i.bar as number, name: i.name as string });
    },
  },
  set_repeat: {
    description: 'Put repeat signs around bars first_bar…last_bar, played `times` in all (2–8); times 0 removes them.',
    properties: { first_bar: int(BAR), last_bar: int(BAR), times: int('Times played in all, 2–8; 0 removes the repeat.') },
    parse(i) {
      const e = shape(i, { first_bar: 'int', last_bar: 'int', times: 'int' });
      return e ? bad(e) : good({ tool: 'set_repeat', first_bar: i.first_bar as number, last_bar: i.last_bar as number, times: i.times as number });
    },
  },
  insert_bars: {
    description: `Insert empty bars (rests) after a bar, in every track, keeping its meter and key. 1–${MAX_INSERT_BARS} at a time.`,
    properties: { after_bar: int(BAR), count: int(`How many bars, 1–${MAX_INSERT_BARS}.`) },
    parse(i) {
      const e = shape(i, { after_bar: 'int', count: 'int' });
      return e ? bad(e) : good({ tool: 'insert_bars', after_bar: i.after_bar as number, count: i.count as number });
    },
  },
  delete_bars: {
    description: 'Delete bars from every track, starting at first_bar. At least one bar must stay.',
    properties: { first_bar: int(BAR), count: int('How many bars.') },
    parse(i) {
      const e = shape(i, { first_bar: 'int', count: 'int' });
      return e ? bad(e) : good({ tool: 'delete_bars', first_bar: i.first_bar as number, count: i.count as number });
    },
  },
  set_tuning: {
    description: 'Retune a track. The string count must stay the same. Frets are kept, so existing notes change pitch: ' +
      'set the tuning BEFORE writing chords for it.',
    properties: {
      track: int(TRACK),
      tuning: oneOf(TUNING_IDS, `Preset: ${TUNING_IDS.map((id) => `${id} = ${TUNING_PRESETS[id]}`).join('; ')}.`),
    },
    parse(i) {
      const e = shape(i, { track: 'int', tuning: 'str' });
      if (e) return bad(e);
      if (!(TUNING_IDS as string[]).includes(i.tuning as string)) return bad(`"${String(i.tuning)}" isn't a tuning preset.`);
      return good({ tool: 'set_tuning', track: i.track as number, tuning: i.tuning as TuningId });
    },
  },
  set_capo: {
    description: 'Put a capo on a fret (0 removes it). Chords written afterwards are voiced with the capo; frets already written stay.',
    properties: { track: int(TRACK), fret: int('Capo fret, 0–24.') },
    parse(i) {
      const e = shape(i, { track: 'int', fret: 'int' });
      return e ? bad(e) : good({ tool: 'set_capo', track: i.track as number, fret: i.fret as number });
    },
  },
  transpose: {
    description: 'Move the whole score up or down by semitones (−12…12): every fret, chord name and key signature. ' +
      'Shapes stay, so it suits riffs and melodies; to change the key of chords you wrote, write them again in the new key instead. ' +
      'Refused if a note would leave the neck.',
    properties: { semitones: int('Semitones, −12…12; positive is up.') },
    parse(i) {
      const e = shape(i, { semitones: 'int' });
      return e ? bad(e) : good({ tool: 'transpose', semitones: i.semitones as number });
    },
  },
  set_title: {
    description: 'Set the song\'s title and artist.',
    properties: { title: str('Title.'), artist: str('Artist, or "".') },
    parse(i) {
      const e = shape(i, { title: 'str', artist: 'str' });
      return e ? bad(e) : good({ tool: 'set_title', title: i.title as string, artist: i.artist as string });
    },
  },
  read_score: {
    description: 'Read the score summary again (tracks, and per bar: meter, key, marks, chord names, note count) after changes.',
    properties: {},
    parse(i) {
      const e = shape(i, {});
      return e ? bad(e) : good({ tool: 'read_score' });
    },
  },
};

export const TOOL_NAMES = Object.keys(TOOL_SPECS) as AgentTool[];

export const isToolName = (x: unknown): x is AgentTool => typeof x === 'string' && x in TOOL_SPECS;

/** The tool definitions sent to Claude (strict JSON schemas). */
export const TOOL_DEFS: Anthropic.Beta.BetaTool[] = TOOL_NAMES.map((name) => {
  const spec = TOOL_SPECS[name];
  const input_schema: Schema = {
    type: 'object',
    properties: spec.properties,
    required: Object.keys(spec.properties),
    additionalProperties: false,
  };
  return { name, description: spec.description, input_schema, strict: true };
});

/** A tool call's name and input → a typed command, or the reason it isn't one. */
export function parseToolCall(name: string, input: unknown): Parsed {
  if (!isToolName(name)) return bad(`There is no tool "${name}".`);
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return bad('The tool input must be an object.');
  return TOOL_SPECS[name].parse(input as Record<string, unknown>);
}
