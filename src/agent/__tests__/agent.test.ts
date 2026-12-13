// Phase W5 part 2 "Ask": transpose, the command layer, tool schemas + guards, the score
// summary, the tool-use loop (scripted transport) and the key settings — all headless.
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import { emptyBar, keyName, type Cursor, type EditBeat, type EditScore } from '../../write/model';
import { blankScore } from '../../write/templates';
import { keyTonicPc, transposeChordName, transposeKey, transposeScore } from '../../write/transpose';
import { runAgent, runSummary, MAX_TURNS, type AgentMessage, type AgentReply } from '../agent';
import { AI_SETTINGS_KEY, DEFAULT_MODEL, keyProblem, parseAiSettings } from '../aiSettings';
import { statusSentence } from '../client';
import { applyCommand, parseKeyName, TUNING_IDS, tuningOf, type AgentCommand, type AgentState } from '../commands';
import { MAX_SUMMARY_BARS, summarize } from '../summary';
import { parseToolCall, TOOL_DEFS, TOOL_NAMES, TOOL_SPECS } from '../tools';

const at0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const note = (string: number, fret: number) => ({ string, fret });
const beat = (notes: { string: number; fret: number }[], extra: Partial<EditBeat> = {}): EditBeat =>
  ({ dur: 4, dots: 0, tuplet: 1, rest: notes.length === 0, notes, ...extra }) as EditBeat;

/** A one-bar guitar riff with a chord name, a grace note and a second voice. */
function riff(): EditScore {
  const s = blankScore('guitar', { bars: 2 });
  const bar = {
    ...emptyBar({ num: 4, den: 4 }),
    key: { fifths: 1 },
    beats: [
      beat([note(1, 3)], { chord: 'Am7' }),
      beat([note(2, 2)], { graces: [{ ...beat([note(2, 0)]), dur: 8, onBeat: false } as never] }),
      beat([note(3, 5)], { chord: 'D/F#' }),
      beat([]),
    ],
    voice2: [beat([note(0, 3)]), beat([]), beat([]), beat([])],
  };
  return { ...s, tracks: [{ ...s.tracks[0], bars: [bar, s.tracks[0].bars[1]] }] };
}

const state = (score: EditScore, cursor: Cursor = at0): AgentState => ({ score, cursor });
function run(s: AgentState, cmd: AgentCommand): AgentState {
  const o = applyCommand(s, cmd);
  if (!o.ok) throw new Error(o.error);
  return o.state;
}
function refused(s: AgentState, cmd: AgentCommand): string {
  const o = applyCommand(s, cmd);
  if (o.ok) throw new Error('expected a refusal');
  return o.error;
}
const chordsIn = (s: EditScore, ti = 0) => s.tracks[ti].bars.map((b) => b.beats.filter((x) => x.chord).map((x) => x.chord).join(' '));
const write = (chords: string, where: 'cursor' | 'bar' | 'end' = 'bar', bar = 1, pattern = 'block' as const, track = 0): AgentCommand =>
  ({ tool: 'write_chords', chords, pattern, where, bar, track });

// ─── transpose ──────────────────────────────────────────────────────────────

describe('transpose', () => {
  test.each([
    ['Am7', 2, 'Bm7'], ['A/C#', 1, 'Bb/D'], ['C', -1, 'B'], ['F#m7b5', 1, 'Gm7b5'], ['Bbmaj7/D', 2, 'Cmaj7/E'],
    ['g/b', 2, 'Am/C#'], ['N.C.', 5, 'N.C.'], ['Eb', 12, 'Eb'], ['C^', 1, 'C#maj7'],
  ])('chord %s %+d → %s', (name, n, want) => {
    expect(transposeChordName(name, n as number)).toBe(want);
  });

  test('a name the grammar cannot read stays as written', () => {
    expect(transposeChordName('Riff', 3)).toBe('Riff');
  });

  test('keys move with the family spelling, major and minor', () => {
    expect(transposeKey({ fifths: 1 }, 2)).toEqual({ fifths: 3 }); // G → A
    expect(transposeKey(undefined, 1)).toEqual({ fifths: -5 }); // C → Db
    expect(transposeKey(undefined, 6)).toEqual({ fifths: 6 }); // C → F#
    expect(transposeKey({ fifths: -2 }, 2)).toBeUndefined(); // Bb → C (absent = C major)
    expect(transposeKey({ fifths: 0, minor: true }, 3)).toEqual({ fifths: -3, minor: true }); // Am → Cm
    expect(transposeKey({ fifths: 0, minor: true }, 0)).toEqual({ fifths: 0, minor: true });
    for (let f = -7; f <= 7; f++) {
      for (const minor of [false, true]) {
        const k = minor ? { fifths: f, minor: true as const } : { fifths: f };
        for (let n = -12; n <= 12; n++) {
          expect(keyTonicPc(transposeKey(k, n))).toBe((((keyTonicPc(k) + n) % 12) + 12) % 12);
        }
      }
    }
  });

  test('keys are spelled the family way (flats Db Eb Ab Bb, sharps F#; minor keys by their usual signature)', () => {
    const names = (minor: boolean) => Array.from({ length: 12 }, (_, n) => keyName(transposeKey(minor ? { fifths: 0, minor: true } : undefined, n)));
    expect(names(false)).toEqual(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']);
    expect(names(true)).toEqual(['Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m']);
  });

  test('every fret moves: both voices, graces, chord names and the key', () => {
    const s = riff();
    const r = transposeScore(s, 2);
    expect(r.error).toBeUndefined();
    const bar = r.score.tracks[0].bars[0];
    expect(bar.beats.map((b) => b.notes.map((n) => n.fret))).toEqual([[5], [4], [7], []]);
    expect(bar.beats[1].graces?.[0].notes[0].fret).toBe(2);
    expect(bar.voice2?.[0].notes[0].fret).toBe(5);
    // Family spelling is fixed (Bb C# Eb F# Ab whatever the key), so the bass of D/F# + 2 is Ab.
    expect(bar.beats.map((b) => b.chord ?? '')).toEqual(['Bm7', '', 'E/Ab', '']);
    expect(bar.key).toEqual({ fifths: 3 });
    expect(s.tracks[0].bars[0].beats[0].notes[0].fret).toBe(3); // not mutated
  });

  test('up then down is the score again', () => {
    const s = riff();
    expect(transposeScore(transposeScore(s, 5).score, -5).score).toEqual(s);
  });

  test('a note leaving the neck refuses the whole op, naming the bar; 0 and bad input', () => {
    const s = riff();
    const down = transposeScore(s, -1); // the grace on fret 0
    expect(down.score).toBe(s);
    expect(down.error).toMatch(/Guitar, bar 1: .*below the open string/);
    const high = { ...s, tracks: [{ ...s.tracks[0], bars: [s.tracks[0].bars[0], { ...s.tracks[0].bars[1], beats: [beat([note(5, 20)]), beat([]), beat([]), beat([])] }] }] };
    expect(transposeScore(high, 5).error).toMatch(/bar 2: .*past fret 24/);
    expect(transposeScore(s, 0).score).toBe(s);
    expect(transposeScore(s, 13).error).toMatch(/−12 to 12/);
    expect(transposeScore(s, 1.5).error).toBeDefined();
  });
});

// ─── commands ───────────────────────────────────────────────────────────────

describe('parseKeyName', () => {
  test.each([
    ['A', { fifths: 3 }], ['F#m', { fifths: 3, minor: true }], ['Gb', { fifths: -6 }], ['F#', { fifths: 6 }],
    ['A#', { fifths: -2 }], ['C minor', { fifths: -3, minor: true }], ['Bb major', { fifths: -2 }],
    ['ebm', { fifths: -6, minor: true }], ['C', { fifths: 0 }], ['D♭', { fifths: -5 }], ['G#m', { fifths: 5, minor: true }],
  ])('%s', (text, want) => {
    expect(parseKeyName(text)).toEqual(want);
  });
  test.each(['H', 'Am7', '', 'C dorian', 'Cmajor7'])('%s is not a key', (text) => {
    expect(parseKeyName(text)).toBeNull();
  });
});

describe('applyCommand', () => {
  test('every tuning preset id resolves to a Write preset', () => {
    for (const id of TUNING_IDS) expect(tuningOf(id)).not.toBeNull();
  });

  test('write_chords from bar 1 fills a blank tab (the empty bars after it go)', () => {
    const s = run(state(blankScore('guitar', { bars: 8 })), write('| G | Em | C | D |'));
    expect(s.score.tracks[0].bars).toHaveLength(4);
    expect(chordsIn(s.score)).toEqual(['G', 'Em', 'C', 'D']);
    expect(s.focusBar).toBe(0);
  });

  test('write_chords at the end appends; from the cursor writes over', () => {
    let s = run(state(blankScore('guitar', { bars: 2 })), write('A D', 'bar', 1));
    s = run(s, write('E', 'end'));
    expect(chordsIn(s.score)).toEqual(['A', 'D', 'E']);
    s = run({ ...s, cursor: { ...at0, bar: 1 } }, write('Bm', 'cursor'));
    expect(chordsIn(s.score)).toEqual(['A', 'Bm', 'E']);
  });

  test('write_chords refusals leave the state alone and say why', () => {
    const s0 = state(blankScore('guitar', { bars: 2 }));
    expect(refused(s0, write('| G | Hm7 |'))).toMatch(/Hm7|chord/i);
    expect(refused(s0, write('G', 'bar', 9))).toMatch(/no bar 9: the score has 2 bars \(use 3/);
    expect(refused(s0, write('G', 'bar', 1, 'block', 4))).toMatch(/no track 4/);
  });

  test('marks: key, tempo, section, meter', () => {
    let s = state(blankScore('guitar', { bars: 4 }));
    s = run(s, { tool: 'set_key', bar: 2, key: 'E minor' });
    expect(s.score.tracks[0].bars.map((b) => b.key)).toEqual([undefined, { fifths: 1, minor: true }, { fifths: 1, minor: true }, { fifths: 1, minor: true }]);
    s = run(s, { tool: 'set_tempo', bar: 1, bpm: 96 });
    expect(s.score.tempo).toBe(96);
    s = run(s, { tool: 'set_tempo', bar: 3, bpm: 140 });
    expect(s.score.tracks[0].bars[2].tempo).toBe(140);
    s = run(s, { tool: 'set_section', bar: 1, name: 'Intro' });
    expect(s.score.tracks[0].bars[0].section?.text).toBe('Intro');
    s = run(s, { tool: 'set_meter', bar: 1, beats: 3, beat_unit: 4 });
    expect(s.score.tracks[0].bars[0].timeSig).toEqual({ num: 3, den: 4 });
    expect(refused(s, { tool: 'set_key', bar: 1, key: 'Q' })).toMatch(/isn't a key/);
    expect(refused(s, { tool: 'set_tempo', bar: 1, bpm: 900 })).toMatch(/20 to 400/);
    expect(refused(s, { tool: 'set_meter', bar: 1, beats: 4, beat_unit: 3 })).toMatch(/1, 2, 4, 8, 16 or 32/);
  });

  test('set_repeat sets both signs, and 0 takes them away', () => {
    let s = state(blankScore('guitar', { bars: 4 }));
    s = run(s, { tool: 'set_repeat', first_bar: 2, last_bar: 3, times: 3 });
    expect(s.score.tracks[0].bars[1].repeatStart).toBe(true);
    expect(s.score.tracks[0].bars[2].repeatEnd).toBe(3);
    s = run(s, { tool: 'set_repeat', first_bar: 2, last_bar: 3, times: 2 }); // start stays on (not toggled off)
    expect(s.score.tracks[0].bars[1].repeatStart).toBe(true);
    s = run(s, { tool: 'set_repeat', first_bar: 2, last_bar: 3, times: 0 });
    expect(s.score.tracks[0].bars[1].repeatStart).toBeUndefined();
    expect(s.score.tracks[0].bars[2].repeatEnd).toBeUndefined();
    expect(refused(s, { tool: 'set_repeat', first_bar: 2, last_bar: 3, times: 1 })).toMatch(/2 to 8/);
    expect(refused(s, { tool: 'set_repeat', first_bar: 3, last_bar: 2, times: 2 })).toMatch(/on or after/);
  });

  test('insert and delete bars keep the cursor on its bar', () => {
    let s = state(blankScore('guitar', { bars: 4 }), { ...at0, bar: 2 });
    s = run(s, { tool: 'insert_bars', after_bar: 1, count: 3 });
    expect(s.score.tracks[0].bars).toHaveLength(7);
    expect(s.cursor.bar).toBe(5);
    s = run(s, { tool: 'delete_bars', first_bar: 2, count: 3 });
    expect(s.score.tracks[0].bars).toHaveLength(4);
    expect(s.cursor.bar).toBe(2);
    expect(refused(s, { tool: 'delete_bars', first_bar: 1, count: 4 })).toMatch(/at least one bar/);
    expect(refused(s, { tool: 'delete_bars', first_bar: 3, count: 3 })).toMatch(/aren't all there/);
    expect(refused(s, { tool: 'insert_bars', after_bar: 1, count: 0 })).toMatch(/1 to 64/);
  });

  test('tuning, capo, title; a 6-string preset on a bass is refused', () => {
    let s = state(blankScore('guitar', { bars: 1 }));
    s = run(s, { tool: 'set_tuning', track: 1, tuning: 'drop-d' });
    expect(s.score.tracks[0].tuning).toEqual([38, 45, 50, 55, 59, 64]);
    s = run(s, { tool: 'set_capo', track: 0, fret: 2 });
    expect(s.score.tracks[0].capo).toBe(2);
    s = run(s, { tool: 'set_title', title: '  Blue   Sky ', artist: 'Me' });
    expect([s.score.title, s.score.artist]).toEqual(['Blue Sky', 'Me']);
    expect(refused(s, { tool: 'set_title', title: ' ', artist: '' })).toMatch(/title/);
    const bass = state(blankScore('bass', { bars: 1 }));
    expect(refused(bass, { tool: 'set_tuning', track: 1, tuning: 'standard' })).toMatch(/4 strings/);
  });

  test('read_score changes nothing; transpose reports a refusal', () => {
    const s = state(riff());
    const o = applyCommand(s, { tool: 'read_score' });
    expect(o.ok && o.state).toBe(s);
    expect(o.ok && o.change).toBeUndefined();
    expect(o.ok && JSON.parse(o.result).bar_count).toBe(2);
    expect(refused(s, { tool: 'transpose', semitones: -1 })).toMatch(/below the open string/);
    expect(run(s, { tool: 'transpose', semitones: 2 }).score.tracks[0].bars[0].beats[0].chord).toBe('Bm7');
  });
});

// ─── tools ──────────────────────────────────────────────────────────────────

describe('tools', () => {
  test('every tool is strict: all properties required, no others', () => {
    expect(TOOL_DEFS.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const t of TOOL_DEFS) {
      expect(t.strict).toBe(true);
      const schema = t.input_schema as unknown as { properties: object; required: string[]; additionalProperties: boolean };
      expect(schema.additionalProperties).toBe(false);
      expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort());
      expect(t.description?.length).toBeGreaterThan(20);
    }
  });

  test('a good call parses into its command', () => {
    expect(parseToolCall('write_chords', { chords: 'G C', pattern: 'pop', where: 'end', bar: 1, track: 0 }))
      .toEqual({ ok: true, cmd: { tool: 'write_chords', chords: 'G C', pattern: 'pop', where: 'end', bar: 1, track: 0 } });
    expect(parseToolCall('read_score', {})).toEqual({ ok: true, cmd: { tool: 'read_score' } });
    expect(parseToolCall('set_tuning', { track: 0, tuning: 'dadgad' }).ok).toBe(true);
  });

  test.each([
    ['nope', {}, /no tool "nope"/],
    ['set_tempo', null, /must be an object/],
    ['set_tempo', [1], /must be an object/],
    ['set_tempo', { bar: 1 }, /"bpm" must be a whole number/],
    ['set_tempo', { bar: 1, bpm: 96.5 }, /"bpm" must be a whole number/],
    ['set_tempo', { bar: '1', bpm: 96 }, /"bar" must be a whole number/],
    ['set_tempo', { bar: 1, bpm: 96, x: 1 }, /"x" isn't a field/],
    ['set_key', { bar: 1, key: 5 }, /"key" must be text/],
    ['write_chords', { chords: 'G', pattern: 'shuffle', where: 'end', bar: 1, track: 0 }, /isn't a pattern/],
    ['write_chords', { chords: 'G', pattern: 'pop', where: 'top', bar: 1, track: 0 }, /cursor, bar or end/],
    ['write_chords', { chords: '  ', pattern: 'pop', where: 'end', bar: 1, track: 0 }, /some chords/],
    ['set_tuning', { track: 0, tuning: 'nashville' }, /isn't a tuning preset/],
    ['read_score', { a: 1 }, /"a" isn't a field/],
  ])('%s %j is refused', (name, input, want) => {
    const r = parseToolCall(name, input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(want);
  });

  test('every spec parses the input its own schema describes', () => {
    const sample: Record<string, unknown> = { chords: 'G', pattern: 'pop', where: 'end', bar: 1, track: 0, beats: 4, beat_unit: 4,
      key: 'G', bpm: 90, name: 'A', first_bar: 1, last_bar: 1, times: 2, after_bar: 1, count: 1, tuning: 'standard', fret: 0,
      semitones: 1, title: 'T', artist: '' };
    for (const name of TOOL_NAMES) {
      const input = Object.fromEntries(Object.keys(TOOL_SPECS[name].properties).map((k) => [k, sample[k]]));
      expect(parseToolCall(name, input).ok, name).toBe(true);
    }
  });
});

// ─── summary ────────────────────────────────────────────────────────────────

describe('summary', () => {
  test('marks only where they change; chords and notes per bar; 1-based numbers', () => {
    let s = state(blankScore('guitar', { bars: 3 }), { ...at0, bar: 1 });
    s = run(s, write('| G | Em |'));
    s = run(s, { tool: 'set_key', bar: 2, key: 'G' });
    const sum = summarize(s.score, s.cursor);
    expect(sum.cursor).toEqual({ track: 1, bar: 2 });
    expect(sum.tracks[0]).toMatchObject({ track: 1, name: 'Guitar', strings: 6, tuning: 'E2 A2 D3 G3 B3 E4', tuning_preset: 'Standard (E A D G B E)', bass: false });
    expect(sum.bars[0]).toMatchObject({ bar: 1, meter: '4/4', chords: ['G'] });
    expect(sum.bars[0].key).toBeUndefined();
    expect(sum.bars[1]).toMatchObject({ bar: 2, key: 'G', chords: ['Em'] });
    expect(sum.bars[1].meter).toBeUndefined();
    expect(sum.bars[0].notes).toBeGreaterThan(0);
  });

  test('a long score lists the first bars and counts the rest', () => {
    const sum = summarize(blankScore('guitar', { bars: MAX_SUMMARY_BARS + 5 }), at0);
    expect(sum.bars).toHaveLength(MAX_SUMMARY_BARS);
    expect(sum.bars_not_listed).toBe(5);
    expect(sum.bar_count).toBe(MAX_SUMMARY_BARS + 5);
  });

  test('a bass track says so', () => {
    expect(summarize(blankScore('bass'), at0).tracks[0]).toMatchObject({ bass: true, tuning_preset: 'Bass standard (E A D G)' });
  });
});

// ─── the loop ───────────────────────────────────────────────────────────────

type Block = Anthropic.Beta.BetaContentBlock;
const text = (t: string) => ({ type: 'text', text: t, citations: null }) as Block;
const use = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input }) as Block;
const reply = (stop: AgentReply['stop_reason'], ...content: Block[]): AgentReply => ({ stop_reason: stop, content });

/** A transport that plays scripted replies and records what it was sent. */
function scripted(...replies: (AgentReply | Error)[]) {
  const sent: AgentMessage[][] = [];
  const send = async (messages: AgentMessage[]) => {
    sent.push(structuredClone(messages));
    const r = replies.shift();
    if (!r) throw new Error('no more replies');
    if (r instanceof Error) throw r;
    return r;
  };
  return { send, sent };
}
const resultsIn = (m: AgentMessage) => (m.content as Anthropic.Beta.BetaToolResultBlockParam[]);

describe('runAgent', () => {
  test('tool calls are applied in order, results go back, the closing words end it', async () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'sig' } as Block;
    const t = scripted(
      reply('tool_use', thinking, use('a', 'write_chords', { chords: '| G | C | D | G |', pattern: 'pop', where: 'bar', bar: 1, track: 0 }),
        use('b', 'set_tempo', { bar: 1, bpm: 96 })),
      reply('end_turn', text('Wrote four bars of G C D G in a pop strum at 96 BPM.')),
    );
    const r = await runAgent({ prompt: 'G C D G, pop, 96', score: blankScore('guitar'), cursor: at0, send: t.send });
    expect(r.error).toBeUndefined();
    expect(r.changes).toEqual(['Wrote 4 bars of chords from bar 1 (Guitar).', 'Tempo 96 BPM.']);
    expect(r.reply).toMatch(/four bars/);
    expect(chordsIn(r.score)).toEqual(['G', 'C', 'D', 'G']);
    expect(r.score.tempo).toBe(96);
    expect(r.cursor.bar).toBe(0);
    // Append-only: the second request starts with the first one's messages, the reply's blocks unchanged.
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1].slice(0, 1)).toEqual(t.sent[0]);
    expect(t.sent[1][1]).toEqual({ role: 'assistant', content: [thinking, ...[use('a', 'write_chords', { chords: '| G | C | D | G |', pattern: 'pop', where: 'bar', bar: 1, track: 0 }), use('b', 'set_tempo', { bar: 1, bpm: 96 })]] });
    // Both results in ONE user message, in order.
    expect(resultsIn(t.sent[1][2]).map((x) => [x.tool_use_id, x.is_error ?? false])).toEqual([['a', false], ['b', false]]);
    // The first message carries the score summary and the request.
    const first = (t.sent[0][0].content as { text: string }[])[0].text;
    expect(first).toMatch(/^Score summary \(JSON\):\n\{"title":"Untitled"/);
    expect(first).toMatch(/Request: G C D G, pop, 96$/);
  });

  test('a refused call goes back as an error and Claude can fix it', async () => {
    const t = scripted(
      reply('tool_use', use('a', 'write_chords', { chords: '| G | Hm |', pattern: 'pop', where: 'bar', bar: 1, track: 0 })),
      reply('tool_use', use('b', 'write_chords', { chords: '| G | Bm |', pattern: 'pop', where: 'bar', bar: 1, track: 0 })),
      reply('end_turn', text('Done.')),
    );
    const r = await runAgent({ prompt: 'G Bm', score: blankScore('guitar'), cursor: at0, send: t.send });
    const bad = resultsIn(t.sent[1][2])[0];
    expect(bad.is_error).toBe(true);
    expect(String(bad.content)).toMatch(/Nothing was changed by this call\.$/);
    expect(r.changes).toHaveLength(1);
    expect(chordsIn(r.score)).toEqual(['G', 'Bm']);
  });

  test('a malformed tool input is an error result, not a crash', async () => {
    const t = scripted(reply('tool_use', use('a', 'set_tempo', { bar: 1 })), reply('end_turn', text('Sorry.')));
    const r = await runAgent({ prompt: 'tempo', score: blankScore('guitar'), cursor: at0, send: t.send });
    expect(resultsIn(t.sent[1][2])[0]).toMatchObject({ is_error: true });
    expect(r.changes).toEqual([]);
  });

  test('a refusal stops the run, keeping what was done; nothing asked of the user is lost', async () => {
    const t = scripted(
      reply('tool_use', use('a', 'set_tempo', { bar: 1, bpm: 80 })),
      reply('refusal'),
    );
    const r = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0, send: t.send });
    expect(r.error).toBe('Claude declined this request.');
    expect(r.score.tempo).toBe(80);
    expect(r.changes).toEqual(['Tempo 80 BPM.']);
  });

  test('max_tokens is reported; too many turns stop the run', async () => {
    const cut = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0, send: scripted(reply('max_tokens', text('…'))).send });
    expect(cut.error).toMatch(/cut off/);
    const loop = Array.from({ length: MAX_TURNS }, (_, i) => reply('tool_use', use(`r${i}`, 'read_score', {})));
    const t = scripted(...loop);
    const r = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0, send: t.send });
    expect(r.error).toMatch(new RegExp(`more than ${MAX_TURNS} steps`));
    expect(t.sent).toHaveLength(MAX_TURNS);
  });

  test('a transport error becomes a sentence; Stop cancels', async () => {
    const r = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0,
      send: scripted(new Error('boom')).send, describeError: () => 'Claude is busy right now.' });
    expect(r.error).toBe('Claude is busy right now.');
    const ac = new AbortController();
    ac.abort();
    const t = scripted(reply('end_turn', text('hi')));
    const c = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0, send: t.send, signal: ac.signal });
    expect(c.cancelled).toBe(true);
    expect(t.sent).toHaveLength(0);
  });

  test('an empty or overlong request is refused before anything is sent', async () => {
    const t = scripted();
    expect((await runAgent({ prompt: '  ', score: blankScore('guitar'), cursor: at0, send: t.send })).error).toMatch(/Type what/);
    expect((await runAgent({ prompt: 'x'.repeat(2001), score: blankScore('guitar'), cursor: at0, send: t.send })).error).toMatch(/under 2000/);
    expect(t.sent).toHaveLength(0);
  });

  test('pause_turn continues without a user message', async () => {
    const t = scripted(reply('pause_turn', text('…')), reply('end_turn', text('ok')));
    const r = await runAgent({ prompt: 'x', score: blankScore('guitar'), cursor: at0, send: t.send });
    expect(r.reply).toBe('ok');
    expect(t.sent[1].map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  test('runSummary: the reply, else the changes', () => {
    const base = { score: blankScore('guitar'), cursor: at0 };
    expect(runSummary({ ...base, changes: ['A.'], reply: 'Done it.' })).toBe('Done it.');
    expect(runSummary({ ...base, changes: ['A.', 'B.', 'C.'], reply: '' })).toBe('A. And 2 more changes.');
    expect(runSummary({ ...base, changes: [], reply: '' })).toBe('Nothing was changed.');
  });
});

// ─── settings and errors ────────────────────────────────────────────────────

describe('aiSettings', () => {
  const KEY = `sk-ant-api03-${'x'.repeat(40)}`;
  test('key checks', () => {
    expect(keyProblem(KEY)).toBeNull();
    expect(keyProblem(` ${KEY}\n`)).toBeNull();
    expect(keyProblem('')).toMatch(/Paste/);
    expect(keyProblem('sk-ant- abc')).toMatch(/no spaces/);
    expect(keyProblem('sk-proj-abcdefabcdefabcdefabcdef')).toMatch(/start with sk-ant-/);
    expect(keyProblem('sk-ant-abc')).toMatch(/too short/);
  });
  test('stored settings are read defensively', () => {
    expect(AI_SETTINGS_KEY).toBe('csm:ai:v1');
    expect(parseAiSettings(JSON.stringify({ v: 1, apiKey: KEY, model: 'claude-haiku-5-5' }))).toEqual({ v: 1, apiKey: KEY, model: 'claude-haiku-5-5' });
    expect(parseAiSettings(JSON.stringify({ v: 1, apiKey: KEY, model: 'gpt' }))?.model).toBe(DEFAULT_MODEL);
    for (const bad of [null, '', '{', '[]', '"x"', JSON.stringify({ v: 2, apiKey: KEY }), JSON.stringify({ v: 1, apiKey: 'nope' })]) {
      expect(parseAiSettings(bad)).toBeNull();
    }
  });
  test('API errors become sentences', () => {
    expect(statusSentence(401)).toMatch(/key wasn't accepted/);
    expect(statusSentence(429)).toMatch(/Wait a moment/);
    expect(statusSentence(529)).toMatch(/busy/);
    expect(statusSentence(400, 'bad thing')).toBe('Claude couldn\'t take this request: bad thing');
    expect(statusSentence(undefined)).toBe('Claude couldn\'t answer.');
  });
});
