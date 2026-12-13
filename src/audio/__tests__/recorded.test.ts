// Recorded audio → tab (W6 part 2): tempo guess, chord names, cleanup, notes/chords into a score,
// and the real Basic Pitch model on plucked-string recordings.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { barCapacity, barTicks, noteMidi, type EditBar, type EditScore } from '../../write/model';
import { BP_SAMPLE_RATE, runBasicPitch } from '../basicPitch';
import { chordIn, nameChord, profileOf } from '../chordsFromNotes';
import { audioSummary, audioToEditScore, checkOptions, cleanNotes, splitsInHalf, trackRange, type AudioReadOptions, type HeardNote } from '../notesFromAudio';
import { guessTempo, onsetsOf } from '../tempoGuess';
import { loadTestModel, MODEL_DIR } from './bpModel';
import { plucks, strum } from './pluck';

const GUITAR = [40, 45, 50, 55, 59, 64];
const BASS = [28, 33, 38, 43];
const n = (midi: number, start: number, end: number, amp = 0.7): HeardNote => ({ midi, start, end, amp });
const chord = (midis: number[], start: number, end: number, amp = 0.7) => midis.map((m) => n(m, start, end, amp));
const opts = (o: Partial<AudioReadOptions> = {}): AudioReadOptions => ({
  title: 'Take', bpm: 120, ts: { num: 4, den: 4 }, tuning: GUITAR, capo: 0, mode: 'notes', pattern: 'block', ...o,
});
const onsetPitches = (score: EditScore, bar: EditBar) =>
  bar.beats.filter((b) => b.notes.length).map((b) => b.notes.map((x) => noteMidi(score.tracks[0], x)).sort((a, c) => a - c).join('+'));
const names = (score: EditScore) => score.tracks[0].bars.flatMap((b) => b.beats.filter((x) => x.chord).map((x) => x.chord));

describe('tempo guess', () => {
  const at = (bpm: number, count: number, every = 1, jitter = 0) =>
    Array.from({ length: count }, (_, i) => ({ at: 0.3 + (i * every * 60) / bpm + (i % 3 === 1 ? jitter : i % 3 === 2 ? -jitter : 0), weight: 1 }));
  test('quarter notes at 120, eighths at 90, a jittery 100, a slow 70', () => {
    expect(guessTempo(at(120, 16)).bpm).toBe(120);
    expect(guessTempo(at(90, 24, 0.5)).bpm).toBe(90);
    expect(Math.abs(guessTempo(at(100, 16, 1, 0.012)).bpm - 100)).toBeLessThanOrEqual(2);
    expect(guessTempo(at(70, 12)).bpm).toBe(70);
    expect(guessTempo(at(120, 16)).confidence).toBeGreaterThan(0.5);
  });
  test('too few onsets: 120 with no confidence', () => {
    expect(guessTempo(at(90, 3))).toEqual({ bpm: 120, confidence: 0 });
    expect(guessTempo([])).toEqual({ bpm: 120, confidence: 0 });
  });
  test('a strum is one onset; loudness adds up', () => {
    const o = onsetsOf([n(48, 1, 2, 0.5), n(52, 1.012, 2, 0.5), n(55, 1.024, 2, 0.5), n(60, 1.5, 2, 0.4)]);
    expect(o).toEqual([{ at: 1, weight: 1.5 }, { at: 1.5, weight: 0.4 }]);
  });
});

describe('chord names', () => {
  test('triads, sevenths, power chords, family spelling', () => {
    expect(chordIn(chord([48, 52, 55, 60, 64], 0, 1), 0, 1)).toBe('C');
    expect(chordIn(chord([45, 52, 57, 60, 64], 0, 1), 0, 1)).toBe('Am');
    expect(chordIn(chord([43, 47, 50, 53], 0, 1), 0, 1)).toBe('G7');
    expect(chordIn(chord([48, 52, 55, 59], 0, 1), 0, 1)).toBe('Cmaj7');
    expect(chordIn(chord([45, 52, 55, 60], 0, 1), 0, 1)).toBe('Am7');
    expect(chordIn(chord([40, 47, 52], 0, 1), 0, 1)).toBe('E5');
    expect(chordIn(chord([46, 53, 58, 62], 0, 1), 0, 1)).toBe('Bb');
    expect(chordIn(chord([49, 56, 61, 64], 0, 1), 0, 1)).toBe('C#m');
    expect(chordIn(chord([51, 58, 63, 67], 0, 1), 0, 1)).toBe('Eb');
    expect(chordIn(chord([50, 57, 62, 67], 0, 1), 0, 1)).toBe('Dsus4');
  });
  test('a chord tone in the bass makes a slash chord', () => {
    expect(chordIn(chord([52, 55, 60, 64], 0, 1), 0, 1)).toBe('C/E');
  });
  test('no name: a single note, a melody line, nothing sounding', () => {
    expect(chordIn([n(60, 0, 1)], 0, 1)).toBeNull();
    expect(chordIn([n(64, 0, 0.5), n(65, 0.5, 1), n(67, 1, 1.5), n(69, 1.5, 2)], 0, 2)).toBeNull();
    expect(chordIn([n(60, 2, 3)], 0, 1)).toBeNull();
    expect(chordIn(chord([48, 52, 55], 0, 1), 1, 1)).toBeNull();
  });
  test('only the time inside the stretch counts; a faint passing note is dropped', () => {
    const notes = [...chord([48, 52, 55], 0, 1), ...chord([43, 47, 50], 1, 2)];
    expect(chordIn(notes, 0, 1)).toBe('C');
    expect(chordIn(notes, 1, 2)).toBe('G');
    const p = profileOf([...chord([48, 52, 55], 0, 1), n(62, 0.9, 1, 0.5)], 0, 1);
    expect(p.chroma[2]).toBe(0);
    expect(nameChord(p)).toBe('C');
    // A faint passing B doesn't make it Cmaj7; a clear one does.
    expect(chordIn([...chord([48, 52, 55, 60], 0, 1), n(59, 0.7, 1)], 0, 1)).toBe('C');
    expect(chordIn([...chord([48, 52, 55, 60], 0, 1), n(59, 0, 1)], 0, 1)).toBe('Cmaj7');
  });
});

describe('cleanup', () => {
  test('range, faint guesses and overtones are left out and counted', () => {
    const notes = [
      n(64, 0, 1, 0.8), n(76, 0.01, 1, 0.4), // octave above, quieter, together → overtone
      n(48, 1, 2, 0.8), n(60, 1, 2, 0.75), // octave as loud: a real doubled note
      n(55, 2, 3, 0.8), n(67, 2.5, 3, 0.4), // octave above but later: kept
      n(31, 3, 4, 0.8), // below a guitar's low E
      n(66, 4, 5, 0.2), // faint
    ];
    const r = cleanNotes(notes, trackRange(GUITAR, 0));
    expect(r.notes.map((x) => x.midi)).toEqual([64, 48, 60, 55, 67]);
    expect(r.report).toEqual({ outOfRange: 1, quiet: 1, overtones: 1 });
  });
  test('the capo raises the range; a bass reaches low', () => {
    expect(trackRange(GUITAR, 2)).toEqual({ minMidi: 42, maxMidi: 90 });
    expect(cleanNotes([n(31, 0, 1)], trackRange(BASS, 0)).notes).toHaveLength(1);
  });
});

describe('recorded notes into a score', () => {
  test('a quarter-note line from its first note on, with the take report', () => {
    const line = [64, 65, 67, 69, 71].map((m, i) => n(m, 0.4 + i * 0.5, 0.4 + i * 0.5 + 0.45));
    const r = audioToEditScore(line, opts());
    const bars = r.score.tracks[0].bars;
    expect(bars.map((b) => onsetPitches(r.score, b))).toEqual([['64', '65', '67', '69'], ['71']]);
    expect(bars.every((b) => barTicks(b) === barCapacity(b.timeSig))).toBe(true);
    expect(r.score.tempo).toBe(120);
    expect(r).toMatchObject({ mode: 'notes', notes: 5, bars: 2, chords: 0 });
    expect(audioSummary(r)).toBe('Read 5 notes into 2 bars.');
  });
  test('strummed chords get names where they change, on the bar and the half bar', () => {
    const notes = [...chord([48, 52, 55, 60], 0, 1), ...chord([43, 47, 50, 55], 1, 2), ...chord([43, 47, 50, 55], 2, 3), ...chord([45, 52, 57, 60], 3, 4)];
    const r = audioToEditScore(notes, opts());
    expect(names(r.score)).toEqual(['C', 'G', 'Am']);
    // At 120 BPM a 4/4 bar is 2 s: C | G (half bar), G held, Am (half bar of bar 2).
    const [first, second] = r.score.tracks[0].bars;
    expect(first.beats.map((b) => [b.dur, b.chord])).toEqual([[2, 'C'], [2, 'G']]);
    expect(second.beats.map((b) => [b.dur, b.chord])).toEqual([[2, undefined], [2, 'Am']]);
    expect(r.chords).toBe(3);
  });
  test('chords only: one per bar in the chosen pattern, voiced on the tuning', () => {
    const notes = [[48, 52, 55, 60, 64], [43, 47, 50, 55, 59], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60]].flatMap((c, i) => chord(c, 1 + i * 2, 3 + i * 2));
    const r = audioToEditScore(notes, opts({ mode: 'chords', pattern: 'quarters' }));
    expect(names(r.score)).toEqual(['C', 'G', 'Am', 'F']);
    expect(r).toMatchObject({ mode: 'chords', bars: 4, chords: 4, notes: 0 });
    expect(r.score.tracks[0].bars[0].beats.map((b) => b.dur)).toEqual([4, 4, 4, 4]);
    expect(audioSummary(r)).toBe('Read 4 chords into 4 bars.');
  });
  test('chords only on a half-bar change, and in 3/4 one per bar', () => {
    const notes = [...chord([48, 52, 55], 0, 1), ...chord([43, 47, 50], 1, 2)];
    const r = audioToEditScore(notes, opts({ mode: 'chords' }));
    expect(names(r.score)).toEqual(['C', 'G']);
    expect(r.bars).toBe(1);
    const waltz = audioToEditScore([...chord([48, 52, 55], 0, 1.5), ...chord([43, 47, 50], 1.5, 3)], opts({ mode: 'chords', ts: { num: 3, den: 4 } }));
    expect(names(waltz.score)).toEqual(['C', 'G']);
    expect(waltz.bars).toBe(2);
    // 3/4 isn't split in half: a change half way through its bar gives one name, not two.
    const third = audioToEditScore([...chord([48, 52, 55], 0, 0.75), ...chord([43, 47, 50], 0.75, 1.5)], opts({ mode: 'chords', ts: { num: 3, den: 4 } }));
    expect(names(third.score)).toHaveLength(1);
    expect([splitsInHalf({ num: 4, den: 4 }), splitsInHalf({ num: 6, den: 8 }), splitsInHalf({ num: 3, den: 4 })]).toEqual([true, true, false]);
  });
  test('sentences: bad options, nothing heard, nothing playable, no chords', () => {
    expect(checkOptions(opts({ bpm: 20 }))).toBe('The tempo must be 40–240 BPM.');
    expect(checkOptions(opts({ capo: 13 }))).toBe('The capo must be 0–12.');
    expect(checkOptions(opts({ tuning: [40, 45, 50] }))).toBe('Choose a tuning of 4 to 8 strings.');
    expect(checkOptions(opts({ ts: { num: 4, den: 3 } }))).toBe('Choose a meter such as 4/4, 3/4 or 6/8.');
    expect(checkOptions(opts())).toBeNull();
    expect(() => audioToEditScore([], opts())).toThrow('No notes were heard in the recording.');
    expect(() => audioToEditScore([n(20, 0, 1)], opts())).toThrow('Nothing the track can play was heard in the recording.');
    expect(() => audioToEditScore([n(60, 0, 1)], opts({ mode: 'chords' }))).toThrow('No chords were heard');
  });
  test('past 256 bars: the ending is left out and said, in both modes', () => {
    // 2/4 at 120 BPM is 1 s a bar: 300 one-a-bar notes need 300 bars.
    const long = Array.from({ length: 300 }, (_, i) => n(i % 2 ? 64 : 67, i, i + 0.9));
    const r = audioToEditScore(long, opts({ ts: { num: 2, den: 4 } }));
    expect(r).toMatchObject({ bars: 256, notes: 256, pastEnd: 44 });
    expect(audioSummary(r)).toContain('Only the first 256 bars fit: 44 notes after them were left out.');
    const strums = Array.from({ length: 300 }, (_, i) => chord(i % 2 ? [43, 47, 50] : [48, 52, 55], i, i + 0.9)).flat();
    const c = audioToEditScore(strums, opts({ ts: { num: 2, den: 4 }, mode: 'chords' }));
    expect(c.bars).toBe(256);
    expect(c.pastEnd).toBe(44 * 3);
    expect(audioSummary(c)).toContain('Only the first 256 bars fit: 132 notes after them were left out.');
    expect(audioToEditScore(long.slice(0, 10), opts({ ts: { num: 2, den: 4 } })).pastEnd).toBe(0);
  });
  test('the summary names what the cleanup left out', () => {
    const r = audioToEditScore([n(64, 0, 0.5), n(76, 0, 0.5, 0.4), n(20, 0.5, 1)], opts());
    expect(audioSummary(r)).toBe("Read 1 note into 1 bar. Also left out: 1 note out of the track's range.");
    expect(r.clean).toEqual({ outOfRange: 1, quiet: 0, overtones: 1 });
  });
});

describe('the Basic Pitch model on plucked strings', () => {
  test('the model files are the package\'s, unchanged', () => {
    const pkg = resolve(__dirname, '../../../node_modules/@spotify/basic-pitch/model');
    for (const f of ['model.json', 'group1-shard1of1.bin']) {
      const h = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
      expect(h(resolve(MODEL_DIR, f))).toBe(h(resolve(pkg, f)));
    }
  });
  test('a melody comes back note for note; strummed chords come back as C G Am F at 120 BPM', async () => {
    const q = 0.5;
    const melody = [64, 65, 67, 69, 71, 72, 74, 76].map((m, i) => ({ midi: m, at: 0.2 + i * q, len: q * 0.95 }));
    const shapes = [[48, 52, 55, 60, 64], [43, 47, 50, 55, 59, 67], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60, 65]];
    const strums = shapes.flatMap((c, i) => [0, 1, 2, 3].flatMap((k) => strum(c, 4.2 + i * 2 + k * q, q)));
    const heard = await runBasicPitch(loadTestModel(), plucks(13, BP_SAMPLE_RATE, [...melody, ...strums]));

    const tune = cleanNotes(heard.filter((x) => x.start < 4.1), trackRange(GUITAR, 0)).notes;
    expect(tune.map((x) => x.midi)).toEqual([64, 65, 67, 69, 71, 72, 74, 76]);
    tune.forEach((x, i) => expect(Math.abs(x.start - melody[i].at)).toBeLessThan(0.03));
    expect(guessTempo(onsetsOf(cleanNotes(heard, trackRange(GUITAR, 0)).notes)).bpm).toBe(120);

    const strummed = heard.filter((x) => x.start > 4.1).map((x) => ({ ...x, start: x.start - 4.2, end: x.end - 4.2 }));
    const r = audioToEditScore(strummed, opts({ mode: 'chords' }));
    expect(names(r.score)).toEqual(['C', 'G', 'Am', 'F']);
    const notes = audioToEditScore(heard, opts());
    expect(onsetPitches(notes.score, notes.score.tracks[0].bars[0])).toEqual(['64', '65', '67', '69']);
    expect(onsetPitches(notes.score, notes.score.tracks[0].bars[1])).toEqual(['71', '72', '74', '76']);
  }, 120_000);
});
