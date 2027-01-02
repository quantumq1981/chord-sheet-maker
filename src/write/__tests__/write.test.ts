import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes } from '../../services/scoreExport';
import { barCapacity, barTicks, beatTicks, emptyBar, exactRests, restsFor, type Cursor, type EditScore } from '../model';
import {
  clearNote, deleteBar, deleteBeat, insertBar, insertBeat, makeRest, moveCursor, setDuration, setFret,
  toggleDot, typeFretDigit,
} from '../ops';
import { canRedo, canUndo, commit, redo, startHistory, undo } from '../history';
import { blankScore, TEMPLATES } from '../templates';
import { droppedSummary, fromAlphaTab } from '../fromAlphaTab';
import { alphaTexToScore, editToGpBytes, toAlphaTex } from '../toAlphaTex';

const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const fixture = (): EditScore => blankScore('guitar', { bars: 2 });
const frozen = (s: EditScore) => JSON.stringify(s);
const allBarsFit = (s: EditScore) =>
  s.tracks.every((t) => t.bars.every((b) => barTicks(b) <= barCapacity(b.timeSig) + 1e-6));

describe('model', () => {
  test('beat lengths: dots and tuplets', () => {
    expect(beatTicks({ dur: 4, dots: 0, tuplet: 0 })).toBe(960);
    expect(beatTicks({ dur: 4, dots: 1, tuplet: 0 })).toBe(1440);
    expect(beatTicks({ dur: 4, dots: 2, tuplet: 0 })).toBe(1680);
    expect(beatTicks({ dur: 8, dots: 0, tuplet: 3 })).toBe(320);
    expect(beatTicks({ dur: 8, dots: 0, tuplet: 4, tupletDen: 3 })).toBe(360);
  });
  test('rests fill exactly, longest first', () => {
    expect(restsFor(960 * 3).map((b) => b.dur)).toEqual([2, 4]);
    expect(emptyBar({ num: 6, den: 8 }).beats.map((b) => b.dur)).toEqual([2, 4]);
    expect(barTicks(emptyBar({ num: 7, den: 8 }))).toBe(barCapacity({ num: 7, den: 8 }));
  });
});

describe('ops', () => {
  test('setFret writes the cursor string and replaces a note there, never mutating', () => {
    const s = fixture();
    const before = frozen(s);
    const r1 = setFret(s, { ...C0, string: 5 }, 3);
    expect(frozen(s)).toBe(before);
    const b = r1.score.tracks[0].bars[0].beats[0];
    expect(b.rest).toBe(false);
    expect(b.notes).toEqual([{ string: 5, fret: 3 }]);
    const r2 = setFret(r1.score, { ...C0, string: 5 }, 7);
    expect(r2.score.tracks[0].bars[0].beats[0].notes).toEqual([{ string: 5, fret: 7 }]);
    const r3 = setFret(r2.score, { ...C0, string: 0 }, 0);
    expect(r3.score.tracks[0].bars[0].beats[0].notes.map((n) => n.string)).toEqual([0, 5]);
    expect(r3.score.tracks[0].bars[1]).toBe(s.tracks[0].bars[1]); // untouched bar shared
  });
  test('setFret refuses frets outside 0–24 and leaves the score as is', () => {
    const s = fixture();
    const r = setFret(s, C0, 25);
    expect(r.error).toBeTruthy();
    expect(r.score).toBe(s);
  });
  test('clearNote: the last note gone → rest; makeRest keeps the length', () => {
    const s = setFret(fixture(), C0, 5).score;
    const r = clearNote(s, C0);
    expect(r.score.tracks[0].bars[0].beats[0].rest).toBe(true);
    const r2 = makeRest(setFret(fixture(), C0, 5).score, C0);
    expect(r2.score.tracks[0].bars[0].beats[0]).toMatchObject({ rest: true, notes: [], dur: 1 });
  });
  test('shortening puts rests right after the beat; the bar still fits', () => {
    const s = setFret(fixture(), C0, 3).score; // whole note
    const r = setDuration(s, C0, 4);
    const beats = r.score.tracks[0].bars[0].beats;
    expect(beats.map((b) => [b.dur, b.rest])).toEqual([[4, false], [2, true], [4, true]]);
    expect(barTicks(r.score.tracks[0].bars[0])).toBe(3840);
  });
  test('lengthening uses following rests and is refused when a note is in the way', () => {
    let s = setDuration(fixture(), C0, 4).score; // q + h + q rests
    s = setFret(s, C0, 3).score;
    const longer = setDuration(s, C0, 2);
    expect(longer.error).toBeUndefined();
    expect(longer.score.tracks[0].bars[0].beats.map((b) => b.dur)).toEqual([2, 4, 4]);
    const blocked = setFret(longer.score, { ...C0, beat: 1 }, 5).score;
    const r = setDuration(blocked, C0, 1);
    expect(r.error).toMatch(/doesn't fit/);
    expect(r.score).toBe(blocked);
    expect(allBarsFit(longer.score)).toBe(true);
  });
  test('a dot splits the following rest exactly', () => {
    const s = setFret(setDuration(fixture(), C0, 4).score, C0, 0).score;
    const r = toggleDot(s, C0);
    expect(r.score.tracks[0].bars[0].beats[0].dots).toBe(1);
    expect(barTicks(r.score.tracks[0].bars[0])).toBe(3840);
    expect(toggleDot(r.score, C0).score.tracks[0].bars[0].beats[0].dots).toBe(0);
  });
  test('insertBeat takes room from the end of the bar; a full bar refuses', () => {
    const s = setDuration(fixture(), C0, 4).score; // q h q
    const r = insertBeat(s, { ...C0, beat: 1 }, 4);
    expect(r.error).toBeUndefined();
    expect(r.score.tracks[0].bars[0].beats.map((b) => b.dur)).toEqual([4, 4, 2]);
    let full = fixture();
    for (let i = 0; i < 4; i++) full = setFret(setDuration(full, { ...C0, beat: i }, 4).score, { ...C0, beat: i }, i).score;
    expect(insertBeat(full, C0, 8).error).toMatch(/full/);
  });
  test('deleteBeat moves later beats up and fills the end with rests', () => {
    let s = setDuration(fixture(), C0, 4).score;
    s = setFret(s, { ...C0, beat: 1 }, 7).score;
    const r = deleteBeat(s, C0);
    const beats = r.score.tracks[0].bars[0].beats;
    expect(beats[0].notes[0].fret).toBe(7);
    expect(barTicks(r.score.tracks[0].bars[0])).toBe(3840);
  });
  test('bars are inserted and deleted in every track; the last bar stays', () => {
    const two: EditScore = { ...fixture(), tracks: [fixture().tracks[0], blankScore('bass', { bars: 2 }).tracks[0]] };
    const r = insertBar(two, C0);
    expect(r.score.tracks.map((t) => t.bars.length)).toEqual([3, 3]);
    expect(r.cursor.bar).toBe(1);
    const d = deleteBar(deleteBar(r.score, C0).score, C0);
    expect(d.score.tracks.map((t) => t.bars.length)).toEqual([1, 1]);
    expect(deleteBar(d.score, C0).error).toBeTruthy();
  });
  test('cursor moves across beats, bars and strings; right at the very end adds a bar', () => {
    const s = setDuration(fixture(), C0, 2).score; // h h in bar 0
    let c = moveCursor(s, C0, 'right').cursor;
    expect(c).toMatchObject({ bar: 0, beat: 1 });
    c = moveCursor(s, c, 'right').cursor;
    expect(c).toMatchObject({ bar: 1, beat: 0 });
    expect(moveCursor(s, c, 'left').cursor).toMatchObject({ bar: 0, beat: 1 });
    const end = moveCursor(s, c, 'right');
    expect(end.score.tracks[0].bars.length).toBe(3);
    expect(moveCursor(s, { ...C0, string: 5 }, 'up').cursor.string).toBe(5);
    expect(moveCursor(s, C0, 'down').cursor.string).toBe(0);
  });
  test('two-digit fret entry within the window', () => {
    let e = { digits: '', at: 0 };
    const a = typeFretDigit(e, 1, 1000);
    expect(a.fret).toBe(1);
    const b = typeFretDigit(a.entry, 2, 1400);
    expect(b.fret).toBe(12);
    const late = typeFretDigit(a.entry, 2, 1700);
    expect(late.fret).toBe(2);
    const big = typeFretDigit(typeFretDigit(e, 3, 0).entry, 5, 100);
    expect(big.fret).toBe(5); // 35 > 24 starts a new fret
    e = b.entry;
    expect(typeFretDigit(e, 4, 1500).fret).toBe(4); // after a two-digit fret, start again
  });
});

describe('history', () => {
  test('undo / redo, no-op edits only move the cursor, limit', () => {
    const s = fixture();
    let h = startHistory(s, C0);
    const r = setFret(s, C0, 5);
    h = commit(h, r);
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.present.score).toBe(s);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present.score).toBe(r.score);
    const moved = commit(h, { score: h.present.score, cursor: { ...C0, beat: 3 } });
    expect(moved.past.length).toBe(h.past.length);
    let big = startHistory(s, C0);
    for (let i = 0; i < 10; i++) big = commit(big, setFret(big.present.score, C0, i), 4);
    expect(big.past.length).toBe(4);
  });
});

describe('AlphaTex', () => {
  test('templates parse in AlphaTab with their tuning, low string first', () => {
    for (const t of TEMPLATES) {
      const sc = alphaTexToScore(toAlphaTex(blankScore(t.id)));
      const staff = sc.tracks[0].staves[0];
      expect([...staff.tuning].reverse()).toEqual(t.tuning);
      expect(staff.bars.length).toBe(8);
    }
  });
  test('model string 0 is the lowest string in AlphaTab (string 1)', () => {
    const s = setFret(fixture(), C0, 3).score;
    const n = alphaTexToScore(toAlphaTex(s)).tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
    expect(n.string).toBe(1);
    expect(n.realValue).toBe(43);
  });
  test('an edited score exports as Guitar Pro and reads back', () => {
    const s = setFret(setDuration(fixture(), C0, 4).score, { ...C0, string: 2 }, 9).score;
    const bytes = editToGpBytes(s);
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    const back = fromAlphaTab(loadScoreFromBytes(bytes)).score;
    expect(back.tracks[0].bars[0].beats[0]).toMatchObject({ dur: 4, notes: [{ string: 2, fret: 9 }] });
  });
  test('every score file in the repo round-trips through the model', () => {
    const files = readdirSync('tests/fixtures/songs').filter((f) => /\.(gp[345x]?)$/i.test(f));
    expect(files.length).toBeGreaterThan(10);
    let total = 0;
    let same = 0;
    for (const f of files) {
      const first = fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`))));
      const back = fromAlphaTab(alphaTexToScore(toAlphaTex(first.score)));
      expect(back.score.tracks.length, f).toBe(first.score.tracks.length);
      first.score.tracks.forEach((t, ti) => {
        expect(back.score.tracks[ti].bars.length, f).toBe(t.bars.length);
        expect(back.score.tracks[ti].tuning, f).toEqual(t.tuning);
        t.bars.forEach((b, bi) => {
          const there = back.score.tracks[ti].bars[bi];
          // Voice 1 and the carried voice 2 both count.
          const pairs = [...b.beats.map((be, k) => [be, there.beats[k]]), ...(b.voice2 ?? []).map((be, k) => [be, there.voice2?.[k]])];
          pairs.forEach(([be, got]) => {
            total++;
            // AlphaTab writes a tied note's fret from the note it is tied to.
            const strip = (x: unknown) => JSON.stringify(x, (key, v) => (key === 'fret' ? undefined : v));
            if (strip(got) === strip(be)) same++;
          });
        });
      });
      // Second trip is exact: the model is a fixed point after one normalisation.
      const again = fromAlphaTab(alphaTexToScore(toAlphaTex(back.score)));
      expect(JSON.stringify(again.score), f).toBe(JSON.stringify(back.score));
    }
    // One tie in the corpus has no note to tie to on the reload and AlphaTab drops it.
    expect(total - same).toBeLessThanOrEqual(1);
    expect(total).toBeGreaterThan(50000);
  }, 60_000); // whole-corpus test: ~5 s on CI runners, over vitest's 5 s default
  test('what editing leaves out is counted, not hidden', () => {
    const r = fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync('tests/fixtures/songs/Steely Dan - Peg.gp4'))));
    expect(r.dropped.tracks).toBe(1);
    expect(droppedSummary(r.dropped)).toMatch(/track without strings/);
    expect(droppedSummary({ tracks: 0, voiceNotes: 0, techniques: 0, graces: 0, durations: 0, tempoChanges: 0 })).toBe('');
  });
});

test('the written AlphaTex hides dynamics (the model has none)', () => {
  const sc = alphaTexToScore(toAlphaTex(blankScore('guitar')));
  expect(sc.stylesheet.hideDynamics).toBe(true);
});

describe('review fixes', () => {
  test('a full-bar rest outside 4/4 fills only its bar, and writing on it stays inside the meter', () => {
    const m = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} \\ts (3 4) r.1 | 3.1.4 r.2 |')).score;
    const bar = m.tracks[0].bars[0];
    expect(barTicks(bar)).toBe(barCapacity(bar.timeSig));
    const r = setFret(m, C0, 5);
    expect(barTicks(r.score.tracks[0].bars[0])).toBeLessThanOrEqual(2880);
  });
  test('tuplet time is kept exactly, or the op is refused without changing anything', () => {
    expect(exactRests(80)?.map((b) => [b.dur, b.tuplet])).toEqual([[32, 3]]);
    expect(exactRests(20)).toBeNull();
    // A triplet eighth (320) shortened to a sixteenth (240): an exact 80-tick triplet rest follows.
    const s: EditScore = {
      ...fixture(),
      tracks: [{ ...fixture().tracks[0], bars: [{ timeSig: { num: 4, den: 4 }, beats: [
        { dur: 8, dots: 0, tuplet: 3, rest: false, notes: [{ string: 0, fret: 3 }] },
        { dur: 8, dots: 0, tuplet: 3, rest: true, notes: [] },
        { dur: 8, dots: 0, tuplet: 3, rest: false, notes: [{ string: 0, fret: 5 }] },
        ...restsFor(2880),
      ] }] }],
    };
    const before = barTicks(s.tracks[0].bars[0]);
    const r = setDuration(s, C0, 16);
    expect(r.error).toBeUndefined();
    const beats = r.score.tracks[0].bars[0].beats;
    expect(barTicks(r.score.tracks[0].bars[0])).toBe(before);
    // The note after keeps its place: everything before it still adds up to 640 ticks.
    const at = beats.findIndex((b) => b.notes.some((n) => n.fret === 5));
    expect(beats.slice(0, at).reduce((t, b) => t + beatTicks(b), 0)).toBe(640);
    // Undotting a dotted 64th (90 → 60 ticks) leaves 30 ticks no rest can write: refused, score untouched.
    const odd: EditScore = { ...s, tracks: [{ ...s.tracks[0], bars: [{ timeSig: { num: 4, den: 4 }, beats: [
      { dur: 64, dots: 1, tuplet: 0, rest: false, notes: [{ string: 0, fret: 1 }] },
      { dur: 64, dots: 1, tuplet: 0, rest: false, notes: [{ string: 0, fret: 2 }] },
      ...restsFor(3840 - 180),
    ] }] }] };
    const bad = toggleDot(odd, C0);
    expect(bad.error).toBeTruthy();
    expect(bad.score).toBe(odd);
  });
  test('frets above 24 in a file are kept as written', () => {
    const m = fromAlphaTab(alphaTexToScore('\\track "x" \\staff {tabs} 27.1.1 |')).score;
    expect(m.tracks[0].bars[0].beats[0].notes[0].fret).toBe(27);
  });
});
