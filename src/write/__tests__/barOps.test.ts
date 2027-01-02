// W2b part 2 — bar marks (meter, key, repeats, endings, sections, tempo) and track settings.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes } from '../../services/scoreExport';
import { barCapacity, barTicks, keyName, type Cursor, type EditScore } from '../model';
import { deleteBar, insertBar, setChord, setDuration, setFret } from '../ops';
import {
  setCapo, setKey, setMeter, setRepeatEnd, setSection, setTempo, setTuning, toggleEnding, toggleRepeatStart,
} from '../barOps';
import { blankScore, TUNINGS, tuningsFor } from '../templates';
import { droppedSummary, fromAlphaTab } from '../fromAlphaTab';
import { alphaTexToScore, editToGpBytes, toAlphaTex } from '../toAlphaTex';

const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const at = (bar: number): Cursor => ({ ...C0, bar });
const roundTrip = (s: EditScore) => fromAlphaTab(alphaTexToScore(toAlphaTex(s))).score;
const viaGp = (s: EditScore) => fromAlphaTab(loadScoreFromBytes(editToGpBytes(s))).score;
/** Guitar + bass, 4 bars of 4/4. */
const band = (): EditScore => {
  const g = blankScore('guitar', { bars: 4 });
  return { ...g, tracks: [g.tracks[0], blankScore('bass', { bars: 4 }).tracks[0]] };
};
const marksOf = (s: EditScore, ti = 0) => s.tracks[ti].bars.map(({ beats: _b, voice2: _v, timeSig: _t, ...m }) => m);

describe('bar marks are score-wide', () => {
  test('every op sets the mark on that bar of every track, never mutating', () => {
    const s = band();
    const before = JSON.stringify(s);
    const steps = [
      (x: EditScore) => setKey(x, at(1), { fifths: -3, minor: true }),
      (x: EditScore) => toggleRepeatStart(x, at(1)),
      (x: EditScore) => setRepeatEnd(x, at(2), 3),
      (x: EditScore) => toggleEnding(x, at(2), 1),
      (x: EditScore) => setSection(x, at(1), '  Verse   1 '),
      (x: EditScore) => setTempo(x, at(3), 96),
    ];
    let r = s;
    for (const f of steps) {
      const o = f(r);
      expect(o.error).toBeUndefined();
      r = o.score;
    }
    expect(JSON.stringify(s)).toBe(before);
    expect(marksOf(r, 0)).toEqual(marksOf(r, 1));
    expect(marksOf(r, 0)).toEqual([
      {},
      { key: { fifths: -3, minor: true }, repeatStart: true, section: { marker: '', text: 'Verse 1' } },
      { key: { fifths: -3, minor: true }, repeatEnd: 3, endings: [1] },
      { key: { fifths: -3, minor: true }, tempo: 96 },
    ]);
  });
  test('all marks round-trip through AlphaTex and Guitar Pro', () => {
    let s = band();
    s = setKey(s, at(0), { fifths: 2 }).score;
    s = setKey(s, at(2), { fifths: 3, minor: true }).score; // a key change
    s = toggleRepeatStart(s, at(0)).score;
    s = setRepeatEnd(s, at(1), 2).score;
    s = toggleEnding(toggleEnding(s, at(1), 1).score, at(1), 2).score;
    s = toggleEnding(s, at(2), 3).score;
    s = setSection(s, at(2), 'Chorus "big"').score;
    s = setTempo(setTempo(s, at(0), 88).score, at(3), 132).score;
    s = setMeter(s, at(3), { num: 6, den: 8 }).score;
    for (const back of [roundTrip(s), viaGp(s)]) {
      expect(marksOf(back, 0)).toEqual(marksOf(s, 0));
      expect(marksOf(back, 1)).toEqual(marksOf(s, 1));
      expect(back.tempo).toBe(88);
      expect(back.tracks[0].bars[3].timeSig).toEqual({ num: 6, den: 8 });
    }
  });
  test('a rehearsal letter from a file is kept when the section is renamed', () => {
    const m = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} \\section ("B" "Bridge") 3.3.1 |')).score;
    expect(m.tracks[0].bars[0].section).toEqual({ marker: 'B', text: 'Bridge' });
    const r = setSection(m, C0, 'Solo').score;
    expect(roundTrip(r).tracks[0].bars[0].section).toEqual({ marker: 'B', text: 'Solo' });
    expect('section' in setSection(m, C0, '').score.tracks[0].bars[0]).toBe(false);
  });
  test('toggles: repeat start, endings sorted; out-of-range values are refused unchanged', () => {
    const s = band();
    const on = toggleRepeatStart(s, at(1)).score;
    expect('repeatStart' in toggleRepeatStart(on, at(1)).score.tracks[0].bars[1]).toBe(false);
    const e = toggleEnding(toggleEnding(s, at(1), 3).score, at(1), 1).score;
    expect(e.tracks[0].bars[1].endings).toEqual([1, 3]);
    expect('endings' in toggleEnding(toggleEnding(e, at(1), 1).score, at(1), 3).score.tracks[0].bars[1]).toBe(false);
    for (const r of [toggleEnding(s, C0, 0), toggleEnding(s, C0, 9), setRepeatEnd(s, C0, 9), setTempo(s, C0, 10), setKey(s, C0, { fifths: 8 }), setSection(s, C0, 'x'.repeat(61))]) {
      expect(r.error).toBeTruthy();
      expect(r.score).toBe(s);
    }
    expect('repeatEnd' in setRepeatEnd(setRepeatEnd(s, C0, 2).score, C0, 0).score.tracks[0].bars[0]).toBe(false);
  });
});

describe('key', () => {
  test('a key change runs to the next one; C major is no mark', () => {
    let s = band();
    s = setKey(s, at(2), { fifths: -1 }).score; // F from bar 3
    s = setKey(s, at(0), { fifths: 1 }).score; // G for bars 1–2 only (bar 3 already changes)
    expect(s.tracks[0].bars.map((b) => keyName(b.key))).toEqual(['G', 'G', 'F', 'F']);
    // From bar 2 the run of G is bar 2 alone; from bar 1 it is bars 1–2.
    expect(setKey(s, at(1), { fifths: 0 }).score.tracks[0].bars.map((b) => keyName(b.key))).toEqual(['G', 'C', 'F', 'F']);
    s = setKey(s, at(0), { fifths: 0 }).score;
    expect(s.tracks[0].bars.map((b) => keyName(b.key))).toEqual(['C', 'C', 'F', 'F']);
    expect('key' in s.tracks[0].bars[0]).toBe(false);
  });
  test('key names: family spelling, minor with m', () => {
    expect([keyName(undefined), keyName({ fifths: -2 }), keyName({ fifths: 3, minor: true }), keyName({ fifths: -6, minor: true })]).toEqual(['C', 'Bb', 'F#m', 'Ebm']);
  });
  test('Insert bar keeps the key in force, nothing else', () => {
    let s = setKey(band(), at(0), { fifths: 4 }).score;
    s = setSection(toggleRepeatStart(s, at(1)).score, at(1), 'A').score;
    const r = insertBar(s, at(1)).score;
    expect(marksOf(r)[2]).toEqual({ key: { fifths: 4 } });
    expect(roundTrip(r).tracks[0].bars.map((b) => keyName(b.key))).toEqual(['E', 'E', 'E', 'E', 'E']);
  });
});

describe('meter', () => {
  test('a change runs to the next meter change and keeps every bar exactly full', () => {
    let s = band();
    s = setMeter(s, at(2), { num: 7, den: 8 }).score;
    s = setMeter(s, at(0), { num: 3, den: 4 }).score;
    expect(s.tracks[1].bars.map((b) => `${b.timeSig.num}/${b.timeSig.den}`)).toEqual(['3/4', '3/4', '7/8', '7/8']);
    for (const t of s.tracks) for (const b of t.bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
  });
  test('shrinking drops trailing rests but never a note or a chord name: refused, score unchanged', () => {
    let s = setDuration(band(), C0, 4).score; // q h q rests
    s = setFret(s, { ...C0, beat: 1 }, 5).score; // a half note on beats 2–3
    expect(setMeter(s, C0, { num: 3, den: 4 }).error).toBeUndefined();
    const two = setMeter(s, C0, { num: 2, den: 4 });
    expect(two.error).toMatch(/Bar 1 has more than 2\/4/);
    expect(two.score).toBe(s);
    const chorded = setChord(s, { ...C0, beat: 2 }, 'G').score;
    expect(setMeter(chorded, C0, { num: 3, den: 4 }).error).toBeTruthy();
  });
  test('the second voice must fit too', () => {
    const m = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} \\voice r.2 r.2 | \\voice 0.6.4 0.6.4 0.6.4 0.6.4 |')).score;
    const r = setMeter(m, C0, { num: 3, den: 4 });
    expect(r.error).toMatch(/second voice/);
    expect(r.score).toBe(m);
  });
  test('bad meters are refused', () => {
    const s = band();
    for (const ts of [{ num: 0, den: 4 }, { num: 33, den: 4 }, { num: 4, den: 3 }, { num: 2.5, den: 4 }]) expect(setMeter(s, C0, ts).error).toBeTruthy();
  });
});

describe('tempo', () => {
  test('bar 1 sets the score tempo; later bars hold changes that can be removed', () => {
    const s = band();
    expect(setTempo(s, C0, 140).score.tempo).toBe(140);
    expect(setTempo(s, C0, null).error).toBeTruthy();
    const ch = setTempo(s, at(2), 100).score;
    expect(ch.tracks[1].bars[2].tempo).toBe(100);
    expect('tempo' in setTempo(ch, at(2), null).score.tracks[0].bars[2]).toBe(false);
  });
  test('deleting bar 1 promotes a change in bar 2 to the score tempo (it would not be written otherwise)', () => {
    const s = setTempo(band(), at(1), 90).score;
    const d = deleteBar(s, C0).score;
    expect(d.tempo).toBe(90);
    for (const t of d.tracks) expect('tempo' in t.bars[0]).toBe(false);
    expect(roundTrip(d).tempo).toBe(90);
    expect(viaGp(d).tempo).toBe(90);
    // No change in the new first bar: the score tempo stays as it was.
    expect(deleteBar(band(), C0).score.tempo).toBe(band().tempo);
    // Deleting a later bar leaves the score tempo alone.
    expect(deleteBar(s, at(2)).score.tempo).toBe(s.tempo);
  });
  test('a tempo change inside a bar is counted as left out, not dropped silently', () => {
    // AlphaTab stores a beat's tempo as a master-bar automation part-way through the bar.
    const r = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} \\tempo 100 3.3.4 3.3.4 3.3.4 {tempo 80} 3.3.4 | 3.3.1 |'));
    expect(r.dropped.tempoChanges).toBe(1);
    expect(r.score.tempo).toBe(100);
    expect(r.score.tracks[0].bars.some((b) => b.tempo)).toBe(false);
    expect(droppedSummary({ tracks: 0, voiceNotes: 0, techniques: 0, graces: 0, durations: 0, tempoChanges: 2 })).toMatch(/2 tempo changes inside a bar/);
  });
});

describe('track settings', () => {
  test('retuning keeps every fret; the string count can\'t change', () => {
    const s = setFret(band(), { ...C0, string: 5 }, 3).score;
    const dropD = TUNINGS.find((t) => t.label.startsWith('Drop D'))!.tuning;
    const r = setTuning(s, C0, dropD);
    expect(r.score.tracks[0].tuning).toEqual(dropD);
    expect(r.score.tracks[0].bars).toBe(s.tracks[0].bars);
    expect(setTuning(s, C0, [28, 33, 38, 43]).error).toMatch(/6 strings/);
    expect(roundTrip(r.score).tracks[0].tuning).toEqual(dropD);
    expect(tuningsFor(4).every((t) => t.tuning.length === 4)).toBe(true);
    expect(tuningsFor(6).length).toBeGreaterThan(5);
  });
  test('capo 0–24, round-trips', () => {
    const s = band();
    const r = setCapo(s, { ...C0, track: 1 }, 2).score;
    expect(r.tracks.map((t) => t.capo)).toEqual([0, 2]);
    expect(roundTrip(r).tracks[1].capo).toBe(2);
    expect(setCapo(s, C0, 25).error).toBeTruthy();
  });
  test('every preset is a valid AlphaTab tuning', () => {
    for (const t of TUNINGS) {
      const s: EditScore = { ...blankScore('guitar', { bars: 1 }), tracks: [{ name: 'x', tuning: t.tuning, capo: 0, bars: blankScore('guitar', { bars: 1 }).tracks[0].bars }] };
      expect(roundTrip(s).tracks[0].tuning, t.label).toEqual(t.tuning);
    }
  });
});

test('Delete bar takes its marks; the repo\'s scores keep every mark through a round trip', () => {
  const s = setSection(band(), at(1), 'Verse').score;
  expect(deleteBar(s, at(1)).score.tracks[0].bars.some((b) => b.section)).toBe(false);
  const count = { key: 0, repeatStart: 0, repeatEnd: 0, endings: 0, section: 0, tempo: 0 };
  for (const f of readdirSync('tests/fixtures/songs').filter((x) => /\.(gp[345x]?)$/i.test(x))) {
    const first = fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`)))).score;
    if (!first.tracks.length) continue;
    const back = roundTrip(first);
    expect(back.tempo, f).toBe(first.tempo);
    first.tracks.forEach((_t, ti) => expect(marksOf(back, ti), `${f} track ${ti}`).toEqual(marksOf(first, ti)));
    for (const m of marksOf(first)) for (const k of Object.keys(m) as (keyof typeof count)[]) count[k]++;
  }
  // From the measured corpus: 13 repeat starts, 14 ends, 8 endings, 75 sections, 31 tempo marks.
  expect(count.repeatStart).toBeGreaterThan(0);
  expect(count.repeatEnd).toBeGreaterThan(0);
  expect(count.endings).toBeGreaterThan(0);
  expect(count.section).toBeGreaterThan(0);
  expect(count.key).toBeGreaterThan(0);
  expect(count.tempo).toBeGreaterThan(0);
}, 60_000);
