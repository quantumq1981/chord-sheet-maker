// Phase W5 "Type chords": voicings, the progression grammar, patterns, writing into the score.
import { describe, expect, test } from 'vitest';
import { fromAlphaTab } from '../fromAlphaTab';
import { barCapacity, barTicks, noteMidi, type Cursor, type EditBeat, type EditScore } from '../model';
import { setKey } from '../barOps';
import { patternHits, PATTERN_IDS } from '../patterns';
import { parseProgression, progressionStatus, writeProgression } from '../progression';
import { blankScore } from '../templates';
import { alphaTexToScore, toAlphaTex } from '../toAlphaTex';
import { chordVoicings, isBassTrack, voiceProgression, voicingText } from '../voicing';

const STD = [40, 45, 50, 55, 59, 64];
const at0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const first = (name: string, tuning = STD, capo = 0) => voicingText(chordVoicings(name, tuning, capo)[0], tuning.length);
const named = (beats: EditBeat[]) => beats.filter((b) => b.chord).map((b) => b.chord);
const onsets = (beats: EditBeat[]) => beats.filter((b) => !b.rest && !b.notes.some((n) => n.tie)).length;

describe('voicings', () => {
  test.each([
    ['C', 'x32010'], ['G', '320003'], ['D', 'xx0232'], ['A', 'x02220'], ['E', '022100'],
    ['Am', 'x02210'], ['Em', '022000'], ['Dm', 'xx0231'], ['F', '133211'], ['B7', 'x21202'],
    ['Cmaj7', 'x32000'], ['E7', '020100'], ['A7', 'x02020'], ['D7', 'xx0212'], ['G7', '320001'],
    ['C7', 'x32310'], ['F#m', '244222'], ['Am7', 'x02010'], ['Em7', '020000'], ['Asus4', 'x00230'],
  ])('%s in standard tuning is %s', (name, shape) => {
    expect(first(name)).toBe(shape);
  });

  test('every shape: bass lowest, required tones, inside the box, a barre never over an open string', () => {
    for (const name of ['C', 'F', 'Bb', 'Bm', 'C#m7', 'Ebmaj7', 'G13', 'Abm', 'D/F#', 'E7#9', 'Bdim', 'Caug']) {
      const vs = chordVoicings(name, STD);
      expect(vs.length, name).toBeGreaterThan(0);
      for (const v of vs) {
        const midis = v.notes.map((n) => n.midi);
        expect(Math.min(...midis), name).toBe(midis[0]);
        const strings = v.notes.map((n) => n.string);
        expect(strings[strings.length - 1]).toBe(5); // up to the top string
        strings.forEach((s, i) => i && expect(s).toBe(strings[i - 1] + 1)); // adjacent strings
        const fretted = v.notes.map((n) => n.fret).filter((f) => f > 0);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
        if (fretted.length > 4) {
          const lo = Math.min(...fretted);
          const from = v.notes.find((n) => n.fret > 0)!;
          expect(from.fret).toBe(lo);
          expect(v.notes.some((n) => n.string > from.string && n.fret === 0)).toBe(false);
        }
      }
    }
  });

  test('a slash chord puts its bass lowest; a capo moves the shapes', () => {
    expect(chordVoicings('C/G', STD)[0].notes[0].midi % 12).toBe(7);
    expect(chordVoicings('D/F#', STD)[0].notes[0].midi % 12).toBe(6);
    // Capo 2: "G" sounds as written, so the shape for A is the G shape.
    expect(first('A', STD, 2)).toBe('320003');
  });

  test('not a chord, or nothing playable: no shapes', () => {
    expect(chordVoicings('N.C.', STD)).toEqual([]);
    expect(chordVoicings('Hm', STD)).toEqual([]);
    expect(chordVoicings('C', [])).toEqual([]);
  });

  test('bass tracks play the bass note alone; the progression keeps the hand in one place', () => {
    const bass = { name: 'Bass', tuning: [28, 33, 38, 43], capo: 0 };
    expect(isBassTrack(bass)).toBe(true);
    expect(isBassTrack({ name: 'Guitar', tuning: STD })).toBe(false);
    const r = voiceProgression(['C', 'G/B', null, 'Am'], bass);
    if (!('voicings' in r)) throw new Error('unplayable');
    expect(r.voicings[2]).toBeNull();
    expect(r.voicings.filter(Boolean).map((v) => v!.notes.length)).toEqual([1, 1, 1]);
    expect(r.voicings.filter(Boolean).map((v) => v!.notes[0].midi % 12)).toEqual([0, 11, 9]);
    // Barre chords in a row stay up the neck rather than jumping to an open shape and back.
    const g = voiceProgression(['Bm', 'F#m', 'Bm'], { name: 'Guitar', tuning: STD, capo: 0 });
    if (!('voicings' in g)) throw new Error('unplayable');
    expect(g.voicings.map((v) => v!.position).every((p) => p >= 2)).toBe(true);
    // Alone, Eb is x65046; between two Bb shapes in 1st position the hand stays there.
    expect(first('Eb')).toBe('x65046');
    const b = voiceProgression(['Bb', 'Eb', 'Bb'], { name: 'Guitar', tuning: STD, capo: 0 });
    if (!('voicings' in b)) throw new Error('unplayable');
    expect(voicingText(b.voicings[1]!, 6)).toBe('xx1343');
  });
});

describe('parseProgression', () => {
  test('no bar lines: one chord per bar, family spelling (a lowercase root is minor)', () => {
    const p = parseProgression('G  em7\nC^  d');
    expect(p.errors).toEqual([]);
    expect(p.bars.map((b) => b.slots)).toEqual([['G'], ['Em7'], ['Cmaj7'], ['Dm']]);
  });

  test('bar lines, shared bars, holds, %, N.C., sections', () => {
    const p = parseProgression('[Verse] | G | Em C/G | D . . A7 |\n%| N.C. |[Chorus]|C||');
    expect(p.errors).toEqual([]);
    expect(p.bars.map((b) => b.slots)).toEqual([['G'], ['Em', 'C/G'], ['D', 'hold', 'hold', 'A7'], ['D', 'hold', 'hold', 'A7'], [null], ['C']]);
    expect(p.bars[0].section).toBe('Verse');
    expect(p.bars[5].section).toBe('Chorus');
    expect(p.bars.filter((b) => b.section)).toHaveLength(2);
  });

  test('repeats: marks with a count, or a plain bar written out', () => {
    const p = parseProgression('|: G | C :| x3 | D | x2');
    expect(p.errors).toEqual([]);
    expect(p.bars.map((b) => b.slots[0])).toEqual(['G', 'C', 'D', 'D']);
    expect(p.bars[0].repeatStart).toBe(true);
    expect(p.bars[1].repeatEnd).toBe(3);
    expect(parseProgression('|:G|C:|').bars[1].repeatEnd).toBe(2);
  });

  test('errors say where and why; nothing is guessed', () => {
    const p = parseProgression('| G | Hm7 | Cxyz | x9 |');
    expect(p.errors.map((e) => e.at)).toEqual([6, 12, 19]);
    expect(p.errors[0].message).toMatch(/starts with a note/);
    expect(p.errors[1].message).toMatch(/xyz.*chord type/);
    expect(p.errors[2].message).toMatch(/x2 to x8/);
    expect(parseProgression('. G').errors[0].message).toMatch(/holds the chord before/);
    expect(parseProgression('% G').errors[0].message).toMatch(/repeats the bar before/);
    expect(parseProgression('[Intro').errors[0].message).toMatch(/closing/);
    expect(parseProgression('| G [Bridge] C |').errors[0].message).toMatch(/inside a bar/);
    expect(progressionStatus(parseProgression(''))).toMatch(/Type chords/);
    expect(progressionStatus(parseProgression('G C'))).toBe('2 bars');
  });
});

describe('patterns', () => {
  const ts = { num: 4, den: 4 };
  test('hits per 4/4 bar', () => {
    const n = (id: (typeof PATTERN_IDS)[number]) => patternHits(id, ts, 0, 3840, 6).length;
    expect([n('block'), n('quarters'), n('eighths'), n('pop'), n('arpeggio'), n('bass-chord'), n('travis')]).toEqual([1, 4, 8, 6, 8, 4, 8]);
    expect(patternHits('pop', ts, 0, 3840, 6).map((h) => h.at / 480)).toEqual([0, 2, 3, 5, 6, 7]);
  });

  test('a span starting mid-bar is hit at its start and stays on the bar grid', () => {
    expect(patternHits('pop', ts, 1920, 3840, 6).map((h) => h.at / 480)).toEqual([4, 5, 6, 7]);
    expect(patternHits('quarters', { num: 6, den: 8 }, 0, 2880, 5).map((h) => h.at)).toEqual([0, 1440]);
    // A chord coming in on an off-beat strums the following beats, not beats counted from it.
    expect(patternHits('quarters', ts, 1440, 3840, 6).map((h) => h.at)).toEqual([1440, 1920, 2880]);
  });

  test('arpeggio and travis pick single strings; bass-chord alternates', () => {
    const arp = patternHits('arpeggio', ts, 0, 3840, 5).map((h) => h.pick);
    expect(arp).toEqual([[0], [2], [3], [4], [3], [2], [3], [4]]);
    const bc = patternHits('bass-chord', ts, 0, 3840, 4).map((h) => h.pick);
    expect(bc).toEqual([[0], [1, 2, 3], [0], [1, 2, 3]]);
    const tr = patternHits('travis', ts, 0, 3840, 6).map((h) => h.pick);
    expect(tr.slice(0, 4)).toEqual([[0, 5], [5], [1], [4]]);
    // A one-note voicing (a bass track) never picks a string it doesn't have.
    for (const id of PATTERN_IDS) for (const h of patternHits(id, ts, 0, 3840, 1)) expect(h.pick).toEqual([0]);
  });
});

describe('writeProgression', () => {
  const guitar = () => blankScore('guitar', { bars: 8 });

  test('writes exact bars, names only where the chord changes, trims the template bars after it', () => {
    const s = guitar();
    const r = writeProgression(s, at0, parseProgression('| G | G | Em C | D . . G |'), 'pop');
    expect(r.error).toBeUndefined();
    expect(r.bars).toBe(4);
    const bars = r.score.tracks[0].bars;
    expect(bars).toHaveLength(4);
    for (const b of bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
    expect(bars.map((b) => named(b.beats))).toEqual([['G'], [], ['Em', 'C'], ['D', 'G']]);
    expect(onsets(bars[0].beats)).toBe(6);
    // The voicing is the familiar shape.
    const g = bars[0].beats[0].notes.map((n) => noteMidi(r.score.tracks[0], n));
    expect(g).toEqual([43, 47, 50, 55, 59, 67]);
    expect(s.tracks[0].bars).toHaveLength(8); // never mutates
    expect(r.cursor.bar).toBe(0);
  });

  test('a long hit is tied; N.C. is a named rest; holds lengthen the chord', () => {
    const r = writeProgression(guitar(), at0, parseProgression('| C . . G | N.C. |'), 'block');
    const [b1, b2] = r.score.tracks[0].bars;
    // C for 3 beats = a dotted half; G a quarter.
    expect(b1.beats.map((b) => [b.dur, b.dots])).toEqual([[2, 1], [4, 0]]);
    expect(b2.beats[0]).toMatchObject({ rest: true, chord: 'N.C.' });
    const r2 = writeProgression(guitar(), at0, parseProgression('| G . . . . . . . |'), 'block');
    // 8 eighths of one chord = a whole note, nothing to tie.
    expect(r2.score.tracks[0].bars[0].beats).toHaveLength(1);
    const r3 = writeProgression(blankScore('guitar', { timeSig: { num: 5, den: 4 } }), at0, parseProgression('C'), 'block');
    const beats = r3.score.tracks[0].bars[0].beats;
    expect(beats.length).toBeGreaterThan(1);
    expect(beats.slice(1).every((b) => b.notes.every((n) => n.tie))).toBe(true);
  });

  test('N.C. carries across a bar line: a hold after it stays a rest', () => {
    const r = writeProgression(guitar(), at0, parseProgression('| G | N.C. | . |'), 'block');
    const bars = r.score.tracks[0].bars;
    expect(bars[2].beats.every((b) => b.rest)).toBe(true);
    expect(named(bars[2].beats)).toEqual([]);
  });

  test("a file's read-only second voice is kept under the written chords", () => {
    const s = guitar();
    const voice2: EditBeat[] = [{ dur: 1, dots: 0, tuplet: 0, rest: false, notes: [{ string: 0, fret: 3 }] }];
    s.tracks[0].bars[0] = { ...s.tracks[0].bars[0], voice2 };
    const r = writeProgression(s, at0, parseProgression('| C |'), 'block');
    expect(r.score.tracks[0].bars[0].voice2).toEqual(voice2);
    expect(named(r.score.tracks[0].bars[0].beats)).toEqual(['C']);
  });

  test('refusals return the same score with the reason', () => {
    const s = guitar();
    const three = writeProgression(s, at0, parseProgression('| C D E |'), 'block');
    expect(three.score).toBe(s);
    expect(three.error).toMatch(/Bar 1: 4\/4 can't be shared into 3/);
    expect(writeProgression(s, at0, parseProgression('| Hm |'), 'block').error).toMatch(/starts with a note/);
    expect(writeProgression(s, at0, parseProgression(''), 'block').error).toMatch(/Type some chords/);
    const ukeLike: EditScore = { ...s, tracks: [{ ...s.tracks[0], tuning: [67, 60, 64] }] };
    expect(writeProgression(ukeLike, at0, parseProgression('G13'), 'block').error).toMatch(/No playable shape for G13/);
  });

  test('3/4 shares into 3; appends to every track with the key in force; sections and repeats on all tracks', () => {
    let s = blankScore('guitar', { bars: 2, timeSig: { num: 3, den: 4 } });
    s = { ...s, tracks: [...s.tracks, { ...s.tracks[0], name: 'Bass', tuning: [28, 33, 38, 43] }] };
    s = setKey(s, at0, { fifths: 1 }).score;
    // The second bar holds a note on track 2, so nothing is trimmed there.
    s.tracks[1].bars[1].beats[0] = { dur: 4, dots: 0, tuplet: 0, rest: false, notes: [{ string: 0, fret: 3 }] };
    const r = writeProgression(s, { ...at0, bar: 1 }, parseProgression('[Verse] |: G D Em :| x2 | C |'), 'quarters');
    expect(r.error).toBeUndefined();
    const [gt, bt] = r.score.tracks;
    expect(gt.bars).toHaveLength(3);
    expect(bt.bars).toHaveLength(3);
    expect(bt.bars[1].beats[0].notes[0].fret).toBe(3); // the other track's bar is kept
    expect(bt.bars[2].key).toEqual({ fifths: 1 });
    expect(bt.bars[2].timeSig).toEqual({ num: 3, den: 4 });
    for (const t of [gt, bt]) {
      expect(t.bars[1].section?.text).toBe('Verse');
      expect(t.bars[1].repeatStart).toBe(true);
      expect(t.bars[1].repeatEnd).toBe(2);
    }
    expect(named(gt.bars[1].beats)).toEqual(['G', 'D', 'Em']);
    expect(r.cursor.bar).toBe(1);
  });

  test('writes into a bass track as bass notes; appending after the last bar', () => {
    const s = blankScore('bass', { bars: 1 });
    const r = writeProgression(s, at0, parseProgression('| A | D |'), 'bass-chord', 1);
    const bars = r.score.tracks[0].bars;
    expect(bars).toHaveLength(3);
    expect(bars[1].beats.every((b) => b.notes.length === 1)).toBe(true);
    expect(noteMidi(r.score.tracks[0], bars[1].beats[0].notes[0]) % 12).toBe(9);
  });

  test('every pattern round-trips through AlphaTex unchanged', () => {
    for (const id of PATTERN_IDS) {
      const r = writeProgression(guitar(), at0, parseProgression('[A] | G | Em7 C/G | D . . A7sus4 | N.C. | Bm F#m |'), id);
      expect(r.error, id).toBeUndefined();
      const back = fromAlphaTab(alphaTexToScore(toAlphaTex(r.score))).score;
      expect(back.tracks[0].bars.map((b) => b.beats), id).toEqual(r.score.tracks[0].bars.map((b) => b.beats));
    }
  });
});
