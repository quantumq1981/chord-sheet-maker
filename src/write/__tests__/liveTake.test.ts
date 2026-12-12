// W3 part 2: live take from a MIDI keyboard.
import { describe, expect, test } from 'vitest';
import { barMs, clickPlan, MAX_TAKE_BARS, pairTake, recordTake, takeSummary, tempoAt, type TakeEvent } from '../liveTake';
import { takePosition } from '../metronome';
import { barCapacity, barTicks, noteMidi, type Cursor, type EditScore } from '../model';
import { setFret, setDuration } from '../ops';
import { setTempo } from '../barOps';
import { blankScore } from '../templates';
import { alphaTexToScore, toAlphaTex } from '../toAlphaTex';

const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const START = 10000; // ms: the take's first downbeat
const Q = 500; // a quarter at 120 bpm
/** A note played `at` quarters after the downbeat for `len` quarters, `jitter` ms late. */
const play = (midi: number, at: number, len: number, jitter = 0): TakeEvent[] => [
  { kind: 'on', midi, time: START + at * Q + jitter },
  { kind: 'off', midi, time: START + (at + len) * Q + jitter - 20 },
];
const pitches = (s: EditScore, bar: number) =>
  s.tracks[0].bars[bar].beats.filter((b) => !b.rest).map((b) => b.notes.filter((n) => !n.tie).map((n) => noteMidi(s.tracks[0], n)).sort((a, z) => a - z));
const take = (s: EditScore, c: Cursor, ev: TakeEvent[], stop = START + 16 * Q) => recordTake(s, c, ev, { startMs: START, stopMs: stop });

describe('pairing and timing', () => {
  test('ons pair with offs; a key still down at Stop ends there', () => {
    const notes = pairTake([{ kind: 'on', midi: 60, time: 0 }, { kind: 'on', midi: 64, time: 10 }, { kind: 'off', midi: 60, time: 100 }], 500);
    expect(notes).toEqual([{ midi: 60, on: 0, off: 100 }, { midi: 64, on: 10, off: 500 }]);
  });
  test('the tempo in force at a bar', () => {
    const s = setTempo(blankScore('guitar', { bars: 4, tempo: 100 }), { ...C0, bar: 2 }, 80).score;
    expect(tempoAt(s, 0, 1)).toBe(100);
    expect(tempoAt(s, 0, 3)).toBe(80);
  });
  test('take position: count-in bars are 0 and below, beats 1-based', () => {
    const ts = { num: 4, den: 4 };
    expect(takePosition(START - 2000, START, ts, 120)).toEqual({ bar: 0, beat: 1 });
    expect(takePosition(START - 1, START, ts, 120)).toEqual({ bar: 0, beat: 4 });
    expect(takePosition(START, START, ts, 120)).toEqual({ bar: 1, beat: 1 });
    expect(takePosition(START + 2600, START, ts, 120)).toEqual({ bar: 2, beat: 2 });
  });
  test('clicks: quarters in 4/4 and 3/4, eighths in 5/8, dotted quarters in 6/8', () => {
    expect(clickPlan({ num: 4, den: 4 }, 120)).toEqual({ clicks: 4, ms: 500 });
    expect(clickPlan({ num: 3, den: 4 }, 60)).toEqual({ clicks: 3, ms: 1000 });
    expect(clickPlan({ num: 5, den: 8 }, 120)).toEqual({ clicks: 5, ms: 250 });
    expect(clickPlan({ num: 6, den: 8 }, 120)).toEqual({ clicks: 2, ms: 750 });
    expect(barMs({ num: 4, den: 4 }, 120)).toBe(2000);
  });
});

describe('recording a take', () => {
  test('a slightly loose line becomes clean quarters, then a half note in bar 2', () => {
    const ev = [...play(64, 0, 1, 18), ...play(65, 1, 1, -25), ...play(67, 2, 1, 30), ...play(69, 3, 1, 0), ...play(72, 4, 2, 10)];
    const r = take(blankScore('guitar', { bars: 4 }), C0, ev);
    expect(r.error).toBeUndefined();
    expect(pitches(r.score, 0)).toEqual([[64], [65], [67], [69]]);
    expect(pitches(r.score, 1)).toEqual([[72]]);
    expect(r.score.tracks[0].bars[1].beats[0]).toMatchObject({ dur: 2, rest: false });
    for (const b of r.score.tracks[0].bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
    expect(r.report).toMatchObject({ notes: 5, bars: 2, moved: 0, early: 0 });
    expect(takeSummary(r.report)).toBe('Recorded 5 notes into 2 bars.');
  });
  test('it starts at the cursor\'s bar and keeps the bars before it', () => {
    let s = blankScore('guitar', { bars: 4 });
    s = setFret(setDuration(s, C0, 4).score, C0, 3).score;
    const r = take(s, { ...C0, bar: 2, beat: 3 }, play(60, 0, 4));
    expect(r.score.tracks[0].bars[0]).toBe(s.tracks[0].bars[0]);
    expect(pitches(r.score, 2)).toEqual([[60]]);
    expect(r.cursor).toMatchObject({ bar: 2, beat: 0 });
  });
  test('the tempo of the cursor\'s bar sets the clock', () => {
    const s = setTempo(blankScore('guitar', { bars: 4 }), { ...C0, bar: 1 }, 60).score;
    // At 60 bpm a quarter is 1000 ms: notes played every 1000 ms are quarters.
    const ev: TakeEvent[] = [0, 1, 2, 3].flatMap((i) => [{ kind: 'on' as const, midi: 60 + i, time: START + i * 1000 }, { kind: 'off' as const, midi: 60 + i, time: START + i * 1000 + 900 }]);
    const r = take(s, { ...C0, bar: 1 }, ev, START + 4000);
    expect(pitches(r.score, 1)).toEqual([[60], [61], [62], [63]]);
  });
  test('a chord played together is one beat; a note held under the next is cut and counted', () => {
    const ev = [...play(48, 0, 2, 0), ...play(52, 0, 2, 12), ...play(55, 0, 2, -8), ...play(60, 1, 1)];
    const r = take(blankScore('guitar', { bars: 2 }), C0, ev);
    expect(pitches(r.score, 0)[0]).toEqual([48, 52, 55]);
    expect(r.report.cut).toBe(3);
  });
  test('notes in the count-in are left out; a note a hair early lands on the downbeat', () => {
    const ev = [...play(40, -3, 1), ...play(64, 0, 1, -90)];
    const r = take(blankScore('guitar', { bars: 2 }), C0, ev);
    expect(r.report.early).toBe(1);
    expect(pitches(r.score, 0)[0]).toEqual([64]);
    expect(takeSummary(r.report)).toMatch(/1 played in the count-in/);
  });
  test('a very short last note on a new bar\'s downbeat still gets its bar', () => {
    const ev: TakeEvent[] = [...play(60, 0, 1), { kind: 'on', midi: 64, time: START + 2000 }, { kind: 'off', midi: 64, time: START + 2050 }];
    const r = take(blankScore('guitar', { bars: 1 }), C0, ev, START + 2100);
    expect(r.report.notes).toBe(2);
    expect(pitches(r.score, 1)).toEqual([[64]]);
  });
  test('nothing played → refused, score unchanged', () => {
    const s = blankScore('guitar', { bars: 2 });
    expect(take(s, C0, []).error).toBe('Nothing was played.');
    const only = take(s, C0, play(60, -4, 1));
    expect(only.error).toMatch(/count-in/);
    expect(only.score).toBe(s);
  });
  test('running past the end adds bars to every track, in the last meter and key', () => {
    let s = blankScore('guitar', { bars: 1, timeSig: { num: 3, den: 4 } });
    s = { ...s, tracks: [...s.tracks, { ...s.tracks[0], name: 'Two' }].map((t) => ({ ...t, bars: t.bars.map((b) => ({ ...b, key: { fifths: 2 } })) })) };
    const r = take(s, C0, play(60, 0, 7));
    expect(r.score.tracks[0].bars).toHaveLength(3);
    expect(r.score.tracks[1].bars).toHaveLength(3);
    for (const t of r.score.tracks) for (const b of t.bars) {
      expect(b.timeSig).toEqual({ num: 3, den: 4 });
      expect(b.key).toEqual({ fifths: 2 });
      expect(barTicks(b)).toBe(barCapacity(b.timeSig));
    }
    // Held over two bar lines: tied.
    expect(r.score.tracks[0].bars[1].beats[0].notes[0].tie).toBe(true);
  });
  test('the bar\'s marks stay, a read-only voice 2 there goes; never mutates', () => {
    const s = blankScore('guitar', { bars: 2 });
    s.tracks[0].bars[0] = { ...s.tracks[0].bars[0], section: { marker: '', text: 'Verse' }, voice2: [{ dur: 1, dots: 0, tuplet: 0, rest: false, notes: [{ string: 0, fret: 0 }] }] };
    const copy = JSON.stringify(s);
    const r = take(s, C0, play(64, 0, 1));
    expect(JSON.stringify(s)).toBe(copy);
    expect(r.score.tracks[0].bars[0].section?.text).toBe('Verse');
    expect(r.score.tracks[0].bars[0].voice2).toBeUndefined();
  });
  test('triplets played as triplets are written as triplets', () => {
    const t3 = Q / 3;
    const ev: TakeEvent[] = [0, 1, 2].flatMap((i) => [{ kind: 'on' as const, midi: 60 + i, time: START + i * t3 + 5 }, { kind: 'off' as const, midi: 60 + i, time: START + (i + 1) * t3 - 10 }]);
    const r = take(blankScore('guitar', { bars: 1 }), C0, [...ev, ...play(67, 1, 1)]);
    expect(r.score.tracks[0].bars[0].beats.slice(0, 3).map((b) => [b.dur, b.tuplet])).toEqual([[8, 3], [8, 3], [8, 3]]);
  });
  test('a forgotten Stop can\'t write more than MAX_TAKE_BARS bars', () => {
    const r = recordTake(blankScore('guitar', { bars: 1 }), C0, [{ kind: 'on', midi: 60, time: START }], { startMs: START, stopMs: START + 2000 * 1000 });
    expect(r.report.bars).toBe(MAX_TAKE_BARS);
  });
  test('the result renders (AlphaTex parses it)', () => {
    const r = take(blankScore('bass', { bars: 2 }), C0, [...play(28, 0, 1), ...play(33, 1, 1), ...play(36, 2, 2)]);
    expect(() => alphaTexToScore(toAlphaTex(r.score))).not.toThrow();
    expect(pitches(r.score, 0)).toEqual([[28], [33], [36]]);
  });
});
