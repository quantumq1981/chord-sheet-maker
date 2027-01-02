// W2b — voice 2 carried read-only, techniques, chord names.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes } from '../../services/scoreExport';
import { FX_ORDER, type Cursor, type EditScore } from '../model';
import {
  clearNote, deleteBar, deleteBeat, insertBar, insertBeat, makeRest, nextAccent, noteAt, setChord,
  setDuration, setFret, toggleDead, toggleDot, toggleTechnique,
} from '../ops';
import { blankScore } from '../templates';
import { fromAlphaTab } from '../fromAlphaTab';
import { alphaTexToScore, editToGpBytes, toAlphaTex } from '../toAlphaTex';

const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const TWO_VOICES = '\\track "x" \\staff {tabs} \\voice 3.3.4 r.4 5.2.2 | 1.1.1 | 7.4.1 | \\voice 0.6.2 0.6.2 | | r.1 |';
const twoVoices = (): EditScore => fromAlphaTab(alphaTexToScore(TWO_VOICES)).score;
const roundTrip = (s: EditScore) => fromAlphaTab(alphaTexToScore(toAlphaTex(s))).score;

describe('voice 2 is carried, read-only', () => {
  test('read from the file, not counted as left out; a voice 2 of only rests is not kept', () => {
    const r = fromAlphaTab(alphaTexToScore(TWO_VOICES));
    const bars = r.score.tracks[0].bars;
    expect(bars[0].voice2?.map((b) => [b.dur, b.notes])).toEqual([
      [2, [{ string: 0, fret: 0 }]],
      [2, [{ string: 0, fret: 0 }]],
    ]);
    expect(bars[1].voice2).toBeUndefined(); // empty in the file
    expect(bars[2].voice2).toBeUndefined(); // rests only
    expect(r.dropped.voiceNotes).toBe(0);
  });
  test('written back through AlphaTex and Guitar Pro unchanged', () => {
    const s = twoVoices();
    expect(JSON.stringify(roundTrip(s))).toBe(JSON.stringify(s));
    const gp = fromAlphaTab(loadScoreFromBytes(editToGpBytes(s))).score;
    expect(gp.tracks[0].bars[0].voice2).toEqual(s.tracks[0].bars[0].voice2);
  });
  test('a score without voice 2 writes no \\voice (same AlphaTex as before)', () => {
    expect(toAlphaTex(blankScore('guitar'))).not.toMatch(/\\voice/);
  });
  test('every voice-1 op leaves voice 2 untouched (same object)', () => {
    const s = twoVoices();
    const v2 = s.tracks[0].bars[0].voice2;
    const ops = [
      (x: EditScore) => setFret(x, { ...C0, string: 2 }, 9),
      (x: EditScore) => clearNote(x, { ...C0, string: 3 }),
      (x: EditScore) => makeRest(x, C0),
      (x: EditScore) => setDuration(x, C0, 8),
      (x: EditScore) => toggleDot(x, C0),
      (x: EditScore) => insertBeat(deleteBeat(x, C0).score, C0, 4),
      (x: EditScore) => deleteBeat(x, C0),
      (x: EditScore) => toggleTechnique(x, { ...C0, string: 3 }, 'pm'),
      (x: EditScore) => toggleDead(x, { ...C0, string: 3 }),
      (x: EditScore) => setChord(x, C0, 'Am7'),
      (x: EditScore) => insertBar(x, C0),
    ];
    for (const op of ops) {
      const r = op(s);
      expect(r.error).toBeUndefined();
      expect(r.score.tracks[0].bars[0].voice2).toBe(v2);
    }
  });
  test('Delete bar takes the bar\'s voice 2 with it; Insert bar adds none', () => {
    const s = twoVoices();
    expect(deleteBar(s, C0).score.tracks[0].bars.every((b) => !b.voice2)).toBe(true);
    expect(insertBar(s, C0).score.tracks[0].bars[1].voice2).toBeUndefined();
  });
  test('a third voice is still counted as left out', () => {
    const r = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} \\voice 3.3.1 | \\voice 0.6.1 | \\voice 2.2.1 |'));
    expect(r.dropped.voiceNotes).toBe(1);
    expect(r.score.tracks[0].bars[0].voice2).toHaveLength(1);
  });
  test('the repo\'s scores keep their voice 2 through a round trip', () => {
    let carried = 0;
    for (const f of ['Steely Dan - Peg.gp4', 'Charlie Parker - Confirmation.gp', 'band-the_weight.gpx', 'boz-scaggs-lowdown.gpx']) {
      const first = fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`)))).score;
      const back = roundTrip(first);
      first.tracks.forEach((t, ti) => t.bars.forEach((b, bi) => {
        if (!b.voice2) return;
        carried += b.voice2.length;
        expect(back.tracks[ti].bars[bi].voice2?.length, `${f} t${ti} b${bi}`).toBe(b.voice2.length);
      }));
    }
    expect(carried).toBeGreaterThan(0);
  }, 60_000);
});

describe('techniques', () => {
  const withNote = () => setFret(blankScore('guitar', { bars: 1 }), C0, 5).score;
  test('toggle on and off; the list stays in FX_ORDER whatever the order of taps', () => {
    let s = withNote();
    for (const t of ['nh', 'pm', 'h', 'v'] as const) s = toggleTechnique(s, C0, t).score;
    expect(noteAt(s, C0)?.fx).toEqual(['h', 'v', 'pm', 'nh']);
    expect(FX_ORDER.indexOf('h')).toBeLessThan(FX_ORDER.indexOf('nh'));
    for (const t of ['h', 'v', 'pm', 'nh'] as const) s = toggleTechnique(s, C0, t).score;
    expect(noteAt(s, C0)).toEqual({ string: 0, fret: 5 }); // no empty fx left behind
  });
  test('accent and heavy accent exclude each other; the accent button steps through both', () => {
    let s = withNote();
    expect(nextAccent(noteAt(s, C0))).toBe('ac');
    s = toggleTechnique(s, C0, nextAccent(noteAt(s, C0))).score;
    expect(noteAt(s, C0)?.fx).toEqual(['ac']);
    s = toggleTechnique(s, C0, nextAccent(noteAt(s, C0))).score;
    expect(noteAt(s, C0)?.fx).toEqual(['hac']);
    s = toggleTechnique(s, C0, nextAccent(noteAt(s, C0))).score;
    expect(noteAt(s, C0)?.fx).toBeUndefined();
  });
  test('refused, score unchanged, with no note on the string', () => {
    const s = withNote();
    const r = toggleTechnique(s, { ...C0, string: 3 }, 'v');
    expect(r.error).toMatch(/note on this string/);
    expect(r.score).toBe(s);
    expect(toggleDead(s, { ...C0, string: 3 }).score).toBe(s);
  });
  test('dead note toggles and keeps its fret', () => {
    const s = toggleDead(withNote(), C0).score;
    expect(noteAt(s, C0)).toEqual({ string: 0, fret: 5, dead: true });
    expect(noteAt(toggleDead(s, C0).score, C0)).toEqual({ string: 0, fret: 5 });
  });
  test('every technique round-trips through AlphaTex and Guitar Pro', () => {
    // Two quarter notes on one string: a hammer-on needs a note to go to (AlphaTab drops it otherwise).
    let pair = setDuration(withNote(), C0, 4).score;
    pair = setFret(pair, { ...C0, beat: 1 }, 7).score;
    for (const t of FX_ORDER) {
      const s = toggleTechnique(pair, C0, t).score;
      expect(noteAt(roundTrip(s), C0)?.fx, t).toEqual([t]);
      expect(noteAt(fromAlphaTab(loadScoreFromBytes(editToGpBytes(s))).score, C0)?.fx, `${t} (gp)`).toEqual([t]);
    }
  });
  test('re-typing the fret keeps nothing stale: setFret writes a plain note', () => {
    const s = toggleTechnique(withNote(), C0, 'v').score;
    expect(noteAt(setFret(s, C0, 7).score, C0)).toEqual({ string: 0, fret: 7 });
  });
});

describe('chord names (family chord grammar)', () => {
  const blank = () => blankScore('guitar', { bars: 1 });
  test('typed names are stored in the family spelling', () => {
    for (const [typed, stored] of [['am7', 'Am7'], ['C^', 'Cmaj7'], ['Bb7(#9)', 'Bb7#9'], [' G/B ', 'G/B'], ['C7-9', 'C7b9'], ['NC', 'N.C.']]) {
      expect(setChord(blank(), C0, typed).score.tracks[0].bars[0].beats[0].chord, typed).toBe(stored);
    }
  });
  test('a name the grammar can\'t read is refused with the reason; the score is unchanged', () => {
    const s = blank();
    const bad = setChord(s, C0, 'Cxyz');
    expect(bad.error).toBe('Not a chord: "xyz" after C isn\'t a chord type.');
    expect(bad.score).toBe(s);
    expect(setChord(s, C0, 'Hm').error).toMatch(/start with a note, A to G/);
  });
  test('empty text removes the name; setting the same name is a no-op', () => {
    const s = setChord(blank(), C0, 'D').score;
    expect(setChord(s, C0, 'D').score).toBe(s);
    const r = setChord(s, C0, '  ').score.tracks[0].bars[0].beats[0];
    expect('chord' in r).toBe(false);
  });
  test('a chord over a rest round-trips (AlphaTex and Guitar Pro)', () => {
    const s = setChord(blank(), C0, 'N.C.').score;
    expect(s.tracks[0].bars[0].beats[0].rest).toBe(true);
    expect(roundTrip(s).tracks[0].bars[0].beats[0].chord).toBe('N.C.');
    expect(fromAlphaTab(loadScoreFromBytes(editToGpBytes(s))).score.tracks[0].bars[0].beats[0].chord).toBe('N.C.');
  });
  test('a quote in a name read from a file is escaped in AlphaTex', () => {
    const s = blank();
    s.tracks[0].bars[0].beats[0].chord = 'C "add" 9';
    expect(roundTrip(s).tracks[0].bars[0].beats[0].chord).toBe('C "add" 9');
  });
});

describe('a chord on a rest is not padding', () => {
  const quarters = () => setDuration(blankScore('guitar', { bars: 1 }), C0, 4).score; // q h q rests
  test('lengthening the beat before it is refused instead of eating the chord', () => {
    let s = setDuration(quarters(), { ...C0, beat: 1 }, 4).score; // q q q q
    s = setChord(s, { ...C0, beat: 1 }, 'Am7').score;
    const r = setDuration(s, C0, 2);
    expect(r.error).toBeTruthy();
    expect(r.score).toBe(s);
  });
  test('insert beat does not take a chord-bearing rest from the end of the bar', () => {
    let s = setDuration(quarters(), { ...C0, beat: 1 }, 4).score; // q q q q
    s = setChord(s, { ...C0, beat: 3 }, 'N.C.').score;
    const r = insertBeat(s, C0, 4);
    expect(r.error).toBeTruthy();
    expect(r.score).toBe(s);
  });
});
