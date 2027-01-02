// W2b part 3: bends, slides, grace notes (and the tempo-count fix found on the way).
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes } from '../../services/scoreExport';
import { BEND_PRESETS, bendLabel, gpBendPoints, presetOf, sameBend, stepsLabel } from '../bend';
import { fromAlphaTab } from '../fromAlphaTab';
import {
  barCapacity, barTicks, isPadding, SLIDE_INS, SLIDE_OUTS,
  type BendPoint, type Cursor, type EditBeat, type EditNote, type EditScore,
} from '../model';
import {
  clearGrace, clearGraces, clearNote, deleteBeat, insertBeat, makeRest, setBend, setDuration, setFret, setGrace, setSlide, setSlideIn,
  toggleDead, toggleTechnique,
} from '../ops';
import { blankScore } from '../templates';
import { alphaTexToScore, editToGpBytes, gpForm, toAlphaTex } from '../toAlphaTex';
import { alphaTabBeatIndex, beatAtTick, drawnGraceRuns, graceDetail, modelBeatIndex, noteDetail } from '../view';

const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 3 };
const at = (beat: number, string = 3): Cursor => ({ ...C0, beat, string });
const pts = (...xs: number[]): BendPoint[] => xs.reduce<BendPoint[]>((a, x, i) => (i % 2 ? [...a.slice(0, -1), { ...a[a.length - 1], q: x }] : [...a, { at: x, q: 0 }]), []);
const tex = (body: string) => fromAlphaTab(alphaTexToScore(`\\track "x" \\staff {tabs} ${body}`));
const viaTex = (s: EditScore) => fromAlphaTab(alphaTexToScore(toAlphaTex(s))).score;
const viaGp = (s: EditScore) => fromAlphaTab(loadScoreFromBytes(editToGpBytes(s))).score;
/** A bar of four quarter notes, fret 5 on string 3 (G). */
const four = (): EditScore => {
  let s = blankScore('guitar', { bars: 2 });
  for (let i = 0; i < 4; i++) s = setFret(setDuration(s, at(i), 4).score, at(i), 5).score;
  return s;
};
const firstBeats = (s: EditScore) => s.tracks[0].bars[0].beats;

describe('bend curves', () => {
  test('a curve GP7 can hold is kept as it is', () => {
    for (const p of [pts(0, 0, 60, 4), pts(0, 4, 60, 0), pts(0, 0, 30, 4, 60, 0), pts(0, 0, 15, 4, 30, 4, 60, 0)]) {
      expect(gpBendPoints(p)).toEqual(p);
    }
  });
  test('longer curves become the nearest GP7 shape: origin, the peak (and its plateau), the end', () => {
    // Bend and release from a GP3–5 file: the flat tail ends where it starts.
    expect(gpBendPoints(pts(0, 0, 15, 4, 30, 4, 45, 0, 60, 0))).toEqual(pts(0, 0, 15, 4, 30, 4, 45, 0));
    // Pre-bend, hold, release: two different middle values → the tail is trimmed.
    expect(gpBendPoints(pts(0, 4, 20, 4, 40, 0, 60, 0))).toEqual(pts(0, 4, 20, 4, 40, 0));
    // A bend with vibrato on top: origin, the first peak, the end.
    expect(gpBendPoints(pts(0, 0, 15, 4, 23, 3, 30, 4, 38, 3, 45, 4, 60, 0))).toEqual(pts(0, 0, 15, 4, 60, 0));
    // Interior points of a flat run go first.
    expect(gpBendPoints(pts(0, 0, 10, 4, 20, 4, 30, 4, 60, 0))).toEqual(pts(0, 0, 10, 4, 30, 4, 60, 0));
  });
  test('never mutates its input', () => {
    const p = pts(0, 0, 15, 4, 30, 4, 45, 0, 60, 0);
    const before = JSON.stringify(p);
    gpBendPoints(p)[0].q = 9;
    expect(JSON.stringify(p)).toBe(before);
  });
  test('every preset survives GP7 exactly (what is typed is what Done keeps)', () => {
    for (const p of BEND_PRESETS) {
      const s = setBend(four(), at(1), p.id).score;
      const back = viaGp(s).tracks[0].bars[0].beats[1].notes[0].bend;
      expect(back?.points, p.id).toEqual(p.bend.points);
      expect(presetOf(back), p.id).toBe(p.id);
      expect(viaTex(s).tracks[0].bars[0].beats[1].notes[0].bend, p.id).toEqual(p.bend);
    }
  });
  test('labels', () => {
    expect(stepsLabel(2)).toBe('½');
    expect(stepsLabel(4)).toBe('full');
    expect(stepsLabel(6)).toBe('1½');
    expect(stepsLabel(8)).toBe('2');
    expect(stepsLabel(1)).toBe('¼');
    expect(bendLabel(BEND_PRESETS[1].bend)).toBe('bend full');
    expect(bendLabel({ kind: 'custom', points: pts(0, 0, 15, 4, 30, 4, 45, 0, 60, 0) })).toBe('bend full (curve)');
    expect(sameBend(undefined, undefined)).toBe(true);
  });
});

describe('reading and writing', () => {
  test('bends keep their kind and exact curve through AlphaTex, fractions included', () => {
    const r = tex('3.3{be custom (0 0 59.4 1)}.4 3.3{be bendrelease (0 0 15 4 30 4 45 0 60 0)}.4 3.3{be hold (0 4 60 4)}.2 |');
    expect(r.dropped.techniques).toBe(0);
    const b = r.score.tracks[0].bars[0].beats.map((x) => x.notes[0].bend);
    // AlphaTab names a 2-point rise a plain bend whatever the file called it.
    expect(b[0]).toEqual({ kind: 'bend', points: pts(0, 0, 59.4, 1) });
    expect(b[1]).toEqual({ kind: 'bendrelease', points: pts(0, 0, 15, 4, 30, 4, 45, 0, 60, 0) });
    expect(b[2]?.kind).toBe('hold');
    expect(viaTex(r.score)).toEqual(r.score);
  });
  test('a bend on a tied note is kept', () => {
    const r = tex('3.3{be bend (0 0 60 4)}.2 3.3{- be hold (0 4 60 4)}.2 |');
    const n = r.score.tracks[0].bars[0].beats[1].notes[0];
    expect(n.tie).toBe(true);
    expect(n.bend?.kind).toBe('hold');
  });
  test('every slide out and in round-trips through AlphaTex and GP7', () => {
    let s = four();
    SLIDE_OUTS.slice(0, 4).forEach((so, i) => { s = setSlide(s, at(i), so).score; });
    s = setSlideIn(s, at(0), 'sib').score;
    s = setSlideIn(s, at(1), 'sia').score;
    // psd / psu in the second bar.
    s = setFret(setDuration(s, { ...C0, bar: 1, beat: 0 }, 2).score, { ...C0, bar: 1, beat: 0 }, 7).score;
    s = setFret(setDuration(s, { ...C0, bar: 1, beat: 1 }, 2).score, { ...C0, bar: 1, beat: 1 }, 7).score;
    s = setSlide(setSlide(s, { ...C0, bar: 1, beat: 0 }, 'psd').score, { ...C0, bar: 1, beat: 1 }, 'psu').score;
    for (const back of [viaTex(s), viaGp(s)]) {
      expect(back.tracks[0].bars[0].beats.map((b) => b.notes[0].slide)).toEqual(['ss', 'sl', 'sou', 'sod']);
      expect(back.tracks[0].bars[0].beats.map((b) => b.notes[0].slideIn)).toEqual(['sib', 'sia', undefined, undefined]);
      expect(back.tracks[0].bars[1].beats.map((b) => b.notes[0]?.slide)).toEqual(['psd', 'psu']);
    }
    expect(SLIDE_INS).toEqual(['sib', 'sia']);
  });
  test('grace beats attach to the beat they lead into and take no time in the bar', () => {
    const r = tex('2.3.8{gr} 3.3.4 (2.3 2.2).16{gr ob ch "A"} 3.3.4 2.3{ss}.8{gr} 4.3.4 3.3.4 |');
    expect(r.dropped.techniques).toBe(0);
    const bar = r.score.tracks[0].bars[0];
    expect(bar.beats).toHaveLength(4);
    expect(barTicks(bar)).toBe(barCapacity(bar.timeSig));
    expect(bar.beats[0].graces).toEqual([{ dur: 8, dots: 0, tuplet: 0, rest: false, notes: [{ string: 3, fret: 2 }] }]);
    // AlphaTab draws a lone grace beat as an eighth, whatever length it was written with.
    expect(bar.beats[1].graces?.[0]).toMatchObject({ onBeat: true, dur: 8, chord: 'A', notes: [{ string: 3, fret: 2 }, { string: 4, fret: 2 }] });
    expect(bar.beats[2].graces?.[0].notes[0].slide).toBe('ss');
    expect(bar.beats[3].graces).toBeUndefined();
    expect(viaTex(r.score)).toEqual(r.score);
    expect(viaGp(r.score)).toEqual(r.score);
  });
  test('graces with nothing to lead into are counted as left out, never attached to a rest', () => {
    // A grace REST leading into a note is carried (only a rest can't be led into).
    const graceRest = tex('r.8{gr} 3.3.4 3.3.2. |');
    expect(graceRest.score.tracks[0].bars[0].beats[0].graces?.[0].rest).toBe(true);
    expect(viaTex(graceRest.score)).toEqual(graceRest.score);
    const beforeRest = tex('2.3.8{gr} r.4 3.3.2. |');
    expect(beforeRest.dropped.graces).toBe(1);
    expect(beforeRest.score.tracks[0].bars[0].beats[0].graces).toBeUndefined();
    // A grace at a bar's very end leads into nothing in its bar.
    const trailing = tex('3.3.4 3.3.4 3.3.4 3.3.4 2.3.8{gr} | 3.3.1 |');
    expect(trailing.dropped.graces).toBe(1);
    expect(trailing.score.tracks[0].bars.flatMap((b) => b.beats).some((b) => b.graces)).toBe(false);
    // A bend-grace becomes a real beat in GP7 (too long for the bar): left out.
    const bendGrace = tex('2.3.32{gr b} 3.3.4 3.3.2. |');
    expect(bendGrace.dropped.graces).toBe(1);
    expect(bendGrace.score.tracks[0].bars[0].beats[0].graces).toBeUndefined();
  });
  test('a bend with no curve to hold is counted, not lost silently', () => {
    const sc = alphaTexToScore('\\track "x" \\staff {tabs} 3.3{be bend (0 0 60 4)}.4 3.3.2. |');
    const note = sc.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
    note.bendPoints = note.bendPoints!.slice(0, 1);
    expect(note.hasBend).toBe(true);
    const r = fromAlphaTab(sc);
    expect(r.dropped.techniques).toBe(1);
    expect(r.score.tracks[0].bars[0].beats[0].notes[0].bend).toBeUndefined();
  });
  test('whammy and fades are counted (they used to vanish without a word)', () => {
    expect(tex('3.3.4{tb (0 -4 0)} 3.3.4 3.3.2 |').dropped.techniques).toBe(1);
    expect(tex('3.3.4{f} 3.3.4 3.3.2 |').dropped.techniques).toBe(1);
    // Counted once per beat, not once per note.
    expect(tex('(3.3 3.2).4{tp 8} 3.3.4 3.3.2 |').dropped.techniques).toBe(1);
  });
});

describe('tempo at a bar start', () => {
  test('several changes at a bar start: the last one counts and none is "left out"', () => {
    // A beat tempo on a bar's first beat is a second change at the bar's start.
    const r = tex('\\tempo 100 3.3.1 | \\tempo 90 3.3.4{tempo 80} 3.3.4 3.3.2 |');
    expect(r.dropped.tempoChanges).toBe(0);
    expect(r.score.tempo).toBe(100);
    expect(r.score.tracks[0].bars[1].tempo).toBe(80);
  });
  test('the corpus has one tempo change inside a bar, not 23', () => {
    let n = 0;
    for (const f of readdirSync('tests/fixtures/songs').filter((x) => /\.(gp[345x]?)$/i.test(x))) {
      n += fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`)))).dropped.tempoChanges;
    }
    expect(n).toBe(1);
  }, 60_000);
});

describe('ops', () => {
  test('setBend puts a preset on the note, null takes it off; never mutating', () => {
    const s = four();
    const before = JSON.stringify(s);
    const r = setBend(s, at(1), 'full');
    expect(r.score.tracks[0].bars[0].beats[1].notes[0].bend).toEqual(BEND_PRESETS[1].bend);
    expect(r.score.tracks[0].bars[0].beats[1].notes[0].bend).not.toBe(BEND_PRESETS[1].bend.points);
    expect(JSON.stringify(s)).toBe(before);
    expect(r.score.tracks[0].bars[1]).toBe(s.tracks[0].bars[1]);
    expect('bend' in setBend(r.score, at(1), null).score.tracks[0].bars[0].beats[1].notes[0]).toBe(false);
    expect(setBend(s, at(1), null).score).toBe(s);
    expect(setBend(s, at(1, 0), 'full').error).toBeTruthy();
    expect(setBend(s, at(1), 'huge' as never).error).toBeTruthy();
  });
  test('setSlide / setSlideIn set, replace and remove; refuse without a note', () => {
    const s = four();
    const a = setSlide(s, at(0), 'ss').score;
    expect(a.tracks[0].bars[0].beats[0].notes[0].slide).toBe('ss');
    expect(setSlide(a, at(0), 'sl').score.tracks[0].bars[0].beats[0].notes[0].slide).toBe('sl');
    expect('slide' in setSlide(a, at(0), null).score.tracks[0].bars[0].beats[0].notes[0]).toBe(false);
    expect(setSlide(a, at(0), 'ss').score).toBe(a);
    expect(setSlide(s, at(0), 'zz' as never).error).toBeTruthy();
    expect(setSlide(s, at(0, 0), 'ss').error).toBeTruthy();
    const b = setSlideIn(s, at(2), 'sia').score;
    expect(b.tracks[0].bars[0].beats[2].notes[0].slideIn).toBe('sia');
    expect('slideIn' in setSlideIn(b, at(2), null).score.tracks[0].bars[0].beats[2].notes[0]).toBe(false);
    expect(setSlideIn(s, at(2, 0), 'sib').error).toBeTruthy();
  });
  test('setGrace adds one grace beat, sets notes in it per string, and refuses where it can\'t', () => {
    const s = four();
    const a = setGrace(s, at(1), 3).score;
    expect(firstBeats(a)[1].graces).toEqual([{ dur: 8, dots: 0, tuplet: 0, rest: false, notes: [{ string: 3, fret: 3 }] }]);
    expect(barTicks(a.tracks[0].bars[0])).toBe(barTicks(s.tracks[0].bars[0]));
    // The same fret again (blur, then Set): the same score — no extra undo step.
    expect(setGrace(a, at(1), 3).score).toBe(a);
    // Same string: replaced. Another string: added to the same grace beat.
    expect(firstBeats(setGrace(a, at(1), 4).score)[1].graces?.[0].notes).toEqual([{ string: 3, fret: 4 }]);
    expect(firstBeats(setGrace(a, at(1, 2), 2).score)[1].graces?.[0].notes).toEqual([{ string: 2, fret: 2 }, { string: 3, fret: 3 }]);
    expect(setGrace(s, at(1), 99).error).toBeTruthy();
    const rested = makeRest(s, at(2)).score;
    expect(setGrace(rested, at(2), 3).error).toMatch(/note on this beat/);
    const two = tex('2.3.16{gr} 4.3.16{gr} 5.3.4 3.3.2. |').score;
    expect(setGrace(two, { ...C0, beat: 0 }, 3).error).toMatch(/2 grace notes/);
    expect(firstBeats(clearGraces(two, { ...C0, beat: 0 }).score)[0].graces).toBeUndefined();
    expect(clearGraces(s, at(0)).score).toBe(s);
  });
  test('clearGrace takes only the grace on the cursor\'s string', () => {
    const a = setGrace(setGrace(four(), at(1), 3).score, at(1, 2), 2).score; // graces on strings 2 and 3
    // Another string's grace stays.
    expect(firstBeats(clearGrace(a, at(1)).score)[1].graces?.[0].notes).toEqual([{ string: 2, fret: 2 }]);
    // The last note out: the grace beat goes, and the list with it.
    const one = clearGrace(clearGrace(a, at(1)).score, at(1, 2)).score;
    expect('graces' in firstBeats(one)[1]).toBe(false);
    // No grace on this string: the same score, no error.
    const none = clearGrace(a, at(1, 0));
    expect(none.score).toBe(a);
    expect(none.error).toBeUndefined();
    // A file's run of graces: refused, kept.
    const two = tex('2.3.16{gr} 4.3.16{gr} 5.3.4 3.3.2. |').score;
    const r = clearGrace(two, { ...C0, beat: 0, string: 3 });
    expect(r.error).toMatch(/2 grace notes/);
    expect(r.score).toBe(two);
  });
  test('a rest never keeps graces: makeRest and clearNote of the last note take them', () => {
    const a = setGrace(four(), at(1), 3).score;
    expect(firstBeats(makeRest(a, at(1)).score)[1].graces).toBeUndefined();
    expect(firstBeats(clearNote(a, at(1)).score)[1].graces).toBeUndefined();
    // Not the last note: the graces stay.
    const chordBeat = setFret(a, at(1, 2), 7).score;
    expect(firstBeats(clearNote(chordBeat, at(1, 2)).score)[1].graces).toHaveLength(1);
  });
  test('field audit: every op that keeps a note or beat keeps its bend, slide and graces', () => {
    let s = setGrace(setSlide(setBend(four(), at(1), 'half').score, at(1), 'ss').score, at(1), 3).score;
    s = setDuration(s, at(3), 8).score; // room at the bar's end for insertBeat
    const kept = (x: EditScore, beat: number) => {
      const b = firstBeats(x)[beat];
      expect(b.notes[0].bend?.points, 'bend').toEqual(BEND_PRESETS[0].bend.points);
      expect(b.notes[0].slide, 'slide').toBe('ss');
      expect(b.graces?.[0].notes[0].fret, 'grace').toBe(3);
    };
    kept(s, 1);
    kept(setDuration(s, at(1), 8).score, 1);
    kept(toggleTechnique(s, at(1), 'v').score, 1);
    kept(toggleDead(s, at(1)).score, 1);
    kept(insertBeat(s, at(1), 8).score, 2); // the beat moves right with its graces
    kept(deleteBeat(s, at(0)).score, 0);
    // Deleting the beat deletes its graces with it.
    expect(firstBeats(deleteBeat(s, at(1)).score).some((b) => b.graces)).toBe(false);
  });
  test('isPadding: only a plain rest is free time', () => {
    const r: EditBeat = { dur: 4, dots: 0, tuplet: 0, rest: true, notes: [] };
    expect(isPadding(r)).toBe(true);
    expect(isPadding({ ...r, chord: 'N.C.' })).toBe(false);
    expect(isPadding({ ...r, graces: [{ ...r, rest: false, notes: [{ string: 0, fret: 1 }] }] })).toBe(false);
    expect(isPadding({ ...r, rest: false, notes: [{ string: 0, fret: 1 }] })).toBe(false);
  });
});

describe('view: model beats ↔ AlphaTab beats', () => {
  test('the mapping matches the beats AlphaTab draws, graces included', () => {
    const s = tex('2.3.8{gr} 3.3.4 (2.3 2.2).16{gr} 1.3.16{gr} 5.3.4 7.3.4 2.3.8{gr ob} 9.3.4 |').score;
    const bar = s.tracks[0].bars[0];
    const atBeats = alphaTexToScore(toAlphaTex(s)).tracks[0].staves[0].bars[0].voices[0].beats.filter((b) => !b.isEmpty);
    bar.beats.forEach((b, k) => {
      const i = alphaTabBeatIndex(bar, k);
      expect(Number(atBeats[i].graceType), `beat ${k}`).toBe(0);
      expect(atBeats[i].notes[0].fret).toBe(b.notes[0].fret);
      expect(modelBeatIndex(bar, i)).toBe(k);
    });
    // A grace maps to the beat it leads into.
    expect(modelBeatIndex(bar, 0)).toBe(0);
    expect(modelBeatIndex(bar, 2)).toBe(1);
    expect(modelBeatIndex(bar, 3)).toBe(1);
    expect(modelBeatIndex(bar, 99)).toBe(3);
    expect(alphaTabBeatIndex(undefined, 2)).toBe(2);
  });
  test('grace runs read from the drawn voice map the same as the model bar', () => {
    const s = tex('2.3.8{gr} 3.3.4 (2.3 2.2).16{gr} 1.3.16{gr} 5.3.4 7.3.4 2.3.8{gr ob} 9.3.4 |').score;
    const bar = s.tracks[0].bars[0];
    const drawn = alphaTexToScore(toAlphaTex(s)).tracks[0].staves[0].bars[0].voices[0].beats.filter((b) => !b.isEmpty);
    const runs = drawnGraceRuns(drawn.map((b) => Number(b.graceType)));
    expect(runs.beats).toHaveLength(bar.beats.length);
    for (let k = 0; k < bar.beats.length; k++) expect(alphaTabBeatIndex(runs, k)).toBe(alphaTabBeatIndex(bar, k));
    for (let i = 0; i < drawn.length; i++) expect(modelBeatIndex(runs, i)).toBe(modelBeatIndex(bar, i));
    // The first grace of beat 1 (for playback): two graces lead into it.
    expect(alphaTabBeatIndex(runs, 1) - (runs.beats[1].graces?.length ?? 0)).toBe(2);
  });
  test('voice-2 taps go by notated position: AlphaTab\'s displayStart ignores grace timing', () => {
    const sc = alphaTexToScore('\\track "g" \\voice 3.3.8 3.3.8 3.3.4 3.3.2 | \\voice 2.3.8{gr ob} 5.3.4 4.3.16{gr} 5.3.4 5.3.2 |');
    const v2 = sc.tracks[0].staves[0].bars[0].voices[1].beats;
    expect(v2.map((b) => b.displayStart)).toEqual([0, 0, 960, 960, 1920]);
    // playbackStart would put the on-beat grace's main beat at 120 and the grace before beat 3 at 840.
    expect(v2[1].playbackStart).not.toBe(v2[1].displayStart);
  });
  test('beatAtTick finds the beat sounding at a time (for voice-2 taps)', () => {
    const bar = four().tracks[0].bars[0];
    expect(beatAtTick(bar, 0)).toBe(0);
    expect(beatAtTick(bar, 959)).toBe(0);
    expect(beatAtTick(bar, 960)).toBe(1);
    expect(beatAtTick(bar, 99999)).toBe(3);
  });
  test('details for the cursor line', () => {
    const n: EditNote = { string: 0, fret: 5, bend: BEND_PRESETS[1].bend, slide: 'ss', slideIn: 'sib' };
    expect(noteDetail(n)).toBe('bend full · slide in from below · shift slide');
    expect(noteDetail(undefined)).toBe('');
    const a = setGrace(four(), at(1), 3).score;
    expect(graceDetail(a.tracks[0].bars[0], 1)).toBe('grace 3');
    expect(graceDetail(a.tracks[0].bars[0], 0)).toBe('');
  });
});

describe('corpus', () => {
  const files = readdirSync('tests/fixtures/songs').filter((f) => /\.(gp[345x]?)$/i.test(f));
  const count = (s: EditScore) => {
    const c = { bends: 0, slides: 0, graceNotes: 0, peak: 0 };
    const note = (n: EditNote) => {
      if (n.bend) { c.bends++; c.peak += Math.max(...n.bend.points.map((p) => Math.abs(p.q))); }
      if (n.slide || n.slideIn) c.slides++;
    };
    for (const t of s.tracks) for (const bar of t.bars) for (const b of [...bar.beats, ...(bar.voice2 ?? [])]) {
      b.notes.forEach(note);
      for (const g of b.graces ?? []) { c.graceNotes += g.notes.length; g.notes.forEach(note); }
    }
    return c;
  };
  test('every bend, slide and grace note in the files is carried (counted against AlphaTab itself)', () => {
    let model = { bends: 0, slides: 0, graceNotes: 0 };
    let source = { bends: 0, slides: 0, graceNotes: 0 };
    for (const f of files) {
      const raw = loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`)));
      const c = count(fromAlphaTab(raw).score);
      model = { bends: model.bends + c.bends, slides: model.slides + c.slides, graceNotes: model.graceNotes + c.graceNotes };
      for (const t of raw.tracks) {
        const st = t.staves[0];
        if (!st?.tuning?.length || st.isPercussion) continue;
        for (const bar of st.bars) for (const v of bar.voices.slice(0, 2)) for (const b of v.beats) {
          const gt = Number((b as unknown as { graceType: number }).graceType);
          if (gt === 1 || gt === 2) source.graceNotes += b.notes.length;
          for (const n of b.notes) {
            if (n.hasBend) source.bends++;
            if (Number(n.slideOutType) > 0 || Number(n.slideInType) > 0) source.slides++;
          }
        }
      }
    }
    expect(model).toEqual(source);
    expect(model.bends).toBeGreaterThan(600);
    expect(model.graceNotes).toBeGreaterThan(400);
  }, 60_000);
  test('through GP7 every bend survives with its peak, and the second trip is exact', () => {
    for (const f of files) {
      const first = fromAlphaTab(loadScoreFromBytes(new Uint8Array(readFileSync(`tests/fixtures/songs/${f}`)))).score;
      const gp = viaGp(first);
      const [a, b] = [count(first), count(gp)];
      expect(b, f).toEqual(a);
      expect(JSON.stringify(viaGp(gp)), f).toBe(JSON.stringify(gp));
      // gpForm is idempotent: GP7's own read-back is already in GP7 shape.
      expect(JSON.stringify(gpForm(gp)), f).toBe(JSON.stringify(gp));
    }
  }, 120_000);
});
