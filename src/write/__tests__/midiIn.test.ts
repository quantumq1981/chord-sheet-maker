// W3 part 1: MIDI in — fingering, MIDI file import, step entry, the Web MIDI chord collector.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes, scoreToMidiBytes } from '../../services/scoreExport';
import { fingerSequence, MAX_SPAN, placeChord, shapesFor } from '../fingering';
import { fromAlphaTab } from '../fromAlphaTab';
import { isMidiBytes, midiImportSummary, midiToEditScore, parseSmf, tuningForPart } from '../midiFile';
import { connectMidiInput, createChordCollector, hasWebMidi, readMidiMessage } from '../midiInput';
import { barCapacity, barTicks, beatTicks, noteMidi, type Cursor, type EditScore } from '../model';
import { setDuration, setFret } from '../ops';
import { enterPitches, handBefore } from '../stepEntry';
import { blankScore } from '../templates';
import { alphaTexToScore, editToGpBytes, toAlphaTex } from '../toAlphaTex';

const GUITAR = [40, 45, 50, 55, 59, 64];
const C0: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };

// ─── a tiny SMF writer for hand-made files ───
const vlq = (v: number) => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
type Ev = [number, number[]]; // [absolute tick, bytes]
function track(events: Ev[]): number[] {
  const sorted = [...events].sort((a, b) => a[0] - b[0]);
  const body: number[] = [];
  let t = 0;
  for (const [tick, bytes] of sorted) { body.push(...vlq(tick - t), ...bytes); t = tick; }
  body.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}
function smf(tracks: Ev[][], ppq = 480, format = 1): Uint8Array {
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, tracks.length, (ppq >> 8) & 255, ppq & 255, ...tracks.flatMap(track)]);
}
const note = (tick: number, len: number, midi: number, ch = 0): Ev[] => [[tick, [0x90 | ch, midi, 90]], [tick + len, [0x80 | ch, midi, 0]]];
const tempo = (tick: number, bpm: number): Ev => { const us = Math.round(60000000 / bpm); return [tick, [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]]; };
const meter = (tick: number, num: number, den: number): Ev => [tick, [0xff, 0x58, 4, num, Math.log2(den), 24, 8]];
const name = (n: string): Ev => [0, [0xff, 0x03, n.length, ...[...n].map((c) => c.charCodeAt(0))]];
const pitchesOf = (s: EditScore, ti = 0) =>
  s.tracks[ti].bars.map((b) => b.beats.filter((x) => !x.rest).map((x) => x.notes.filter((n) => !n.tie).map((n) => noteMidi(s.tracks[ti], n)).sort((a, z) => a - z)));

describe('fingering', () => {
  test('every shape is pitch-exact, one pitch per string, within the hand span', () => {
    for (const chord of [[40, 47, 52, 56, 59, 64], [43, 47, 50, 55, 59, 67], [48, 52, 55, 60], [57, 61, 64], [64], [45, 52, 57, 60, 64]]) {
      const shapes = shapesFor(chord, GUITAR);
      expect(shapes.length).toBeGreaterThan(0);
      for (const sh of shapes) {
        expect(new Set(sh.notes.map((n) => n.string)).size).toBe(sh.notes.length);
        expect(sh.notes.map((n) => GUITAR[n.string] + n.fret).sort((a, b) => a - b)).toEqual([...chord].sort((a, b) => a - b));
        const fretted = sh.notes.map((n) => n.fret).filter((f) => f > 0);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(MAX_SPAN);
      }
    }
  });
  test('an open E major chord is fingered as the open shape', () => {
    const fit = placeChord([40, 47, 52, 56, 59, 64], GUITAR);
    expect(fit.notes.map((n) => n.fret)).toEqual([0, 2, 2, 1, 0, 0]);
    expect(fit.left).toEqual([]);
  });
  test('pitches below the lowest string are left out, not moved an octave', () => {
    const fit = placeChord([36, 48, 52], GUITAR);
    expect(fit.left).toEqual([36]);
    expect(fit.notes.map((n) => GUITAR[n.string] + n.fret).sort()).toEqual([48, 52]);
  });
  test('more pitches than strings: an inner pitch goes, the bass and top stay', () => {
    const fit = placeChord([40, 45, 50, 55, 59, 64, 67], GUITAR);
    expect(fit.notes).toHaveLength(6);
    const played = fit.notes.map((n) => GUITAR[n.string] + n.fret);
    expect(played).toContain(40);
    expect(played).toContain(67);
  });
  test('a single note lands on the cursor string when that costs little', () => {
    // A3 (57): G string fret 2 or D string fret 7. Cursor on the D string → D string.
    expect(placeChord([57], GUITAR, 0, { preferString: 2, hand: 5 }).notes).toEqual([{ string: 2, fret: 7 }]);
    expect(placeChord([57], GUITAR, 0, { preferString: 3, hand: 2 }).notes).toEqual([{ string: 3, fret: 2 }]);
  });
  test('a run stays in one position (Viterbi), not lowest-fret note by note', () => {
    // A minor pentatonic, A4 → A5: lowest-fret puts all of it on the e string (frets 5–17).
    const run = [69, 72, 74, 76, 79, 81].map((m) => [m]);
    const fits = fingerSequence(run, GUITAR);
    // The hand moves at most four frets over the run (lowest-fret: from 5 to 17).
    const hands = fits.map((f) => f.hand ?? 0);
    expect(Math.max(...hands) - Math.min(...hands)).toBeLessThanOrEqual(4);
    expect(new Set(fits.map((f) => f.notes[0].string)).size).toBeGreaterThan(1);
    expect(fits.map((f) => GUITAR[f.notes[0].string] + f.notes[0].fret)).toEqual([69, 72, 74, 76, 79, 81]);
  });
  test('rests leave the hand where it was; an empty sequence is fine', () => {
    expect(fingerSequence([], GUITAR)).toEqual([]);
    const fits = fingerSequence([[57], [], [59]], GUITAR);
    expect(fits[1]).toEqual({ notes: [], left: [], hand: null });
  });
  test('a capo moves the frets', () => {
    expect(placeChord([42], GUITAR, 2).notes).toEqual([{ string: 0, fret: 0 }]);
    expect(placeChord([41], GUITAR, 2).left).toEqual([41]);
  });
});

describe('reading a MIDI file', () => {
  test('header, tempo, meter, key, notes (running status, note-on velocity 0 as off)', () => {
    const ev: Ev[] = [name('Song'), tempo(0, 90), meter(0, 3, 4), [0, [0xff, 0x59, 2, 0xfe, 1]]];
    const t1: Ev[] = [name('Lead'), [0, [0xc0, 25]], [0, [0x90, 60, 80]], [480, [64, 80]], [960, [60, 0]], [1440, [0x80, 64, 0]]];
    const f = parseSmf(smf([ev, t1]));
    expect(f.ppq).toBe(480);
    expect(f.tempos[0].bpm).toBeCloseTo(90, 3);
    expect(f.meters[0]).toMatchObject({ num: 3, den: 4 });
    expect(f.keys[0]).toMatchObject({ fifths: -2, minor: true });
    expect(f.tracks[1].name).toBe('Lead');
    expect(f.tracks[1].programs[0]).toBe(25);
    expect(f.tracks[1].notes).toEqual([
      { tick: 0, end: 960, midi: 60, velocity: 80, channel: 0 },
      { tick: 480, end: 1440, midi: 64, velocity: 80, channel: 0 },
    ]);
  });
  test('a SysEx event is skipped whole (GM reset before the first note)', () => {
    const f = parseSmf(smf([[[0, [0xf0, 5, 0x7e, 0x7f, 9, 1, 0xf7]], ...note(0, 480, 60)]]));
    expect(f.tracks[0].notes).toEqual([{ tick: 0, end: 480, midi: 60, velocity: 90, channel: 0 }]);
  });
  test('a short last note that rounds onto the final bar line is kept', () => {
    const { score, report } = midiToEditScore(smf([[...note(1900, 10, 60)]], 480, 0));
    expect(pitchesOf(score).flat()).toEqual([[60]]);
    for (const b of score.tracks[0].bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
    expect(report.notes).toBe(1);
  });
  test('not MIDI → a readable error; isMidiBytes', () => {
    expect(isMidiBytes(new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0]))).toBe(true);
    expect(() => parseSmf(new TextEncoder().encode('{title: x}'))).toThrow(/not a MIDI file/);
  });
  test('a played line becomes quantised bars that sum to the meter', () => {
    // Quarter notes played slightly early/late (±30 ticks), then a half note.
    const line: Ev[] = [tempo(0, 100), ...note(20, 450, 64), ...note(470, 470, 65), ...note(990, 460, 67), ...note(1430, 480, 69), ...note(1930, 900, 72)];
    const { score, report } = midiToEditScore(smf([line], 480, 0));
    expect(score.tempo).toBe(100);
    for (const b of score.tracks[0].bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
    expect(pitchesOf(score)).toEqual([[[64], [65], [67], [69]], [[72]]]);
    expect(score.tracks[0].bars[1].beats[0]).toMatchObject({ dur: 2, rest: false });
    expect(report.moved).toBe(0);
  });
  test('eighth-note triplets are written as triplets', () => {
    const trip: Ev[] = [...note(0, 320, 60), ...note(320, 320, 62), ...note(640, 320, 64), ...note(960, 960, 65), ...note(1920, 1920, 67)];
    const { score } = midiToEditScore(smf([trip], 960, 0));
    const beats = score.tracks[0].bars[0].beats;
    expect(beats.slice(0, 3).map((b) => [b.dur, b.tuplet])).toEqual([[8, 3], [8, 3], [8, 3]]);
    expect(barTicks(score.tracks[0].bars[0])).toBe(3840);
  });
  test('a note held over the bar line is tied', () => {
    const { score } = midiToEditScore(smf([[...note(2880, 1920, 64)]], 960, 0));
    const [b1, b2] = score.tracks[0].bars;
    expect(b1.beats[b1.beats.length - 1].notes[0].tie).toBeUndefined();
    expect(b2.beats[0].notes[0].tie).toBe(true);
    expect(b2.beats[0].notes[0].fret).toBe(b1.beats[b1.beats.length - 1].notes[0].fret);
  });
  test('drums are left out and counted; a drums-only file is refused', () => {
    const r = midiToEditScore(smf([[...note(0, 480, 64)], [...note(0, 480, 36, 9)]]));
    expect(r.report).toMatchObject({ parts: 1, drumParts: 1 });
    expect(midiImportSummary(r.report)).toMatch(/1 drum part/);
    expect(() => midiToEditScore(smf([[...note(0, 480, 36, 9)]]))).toThrow(/only drums/);
  });
  test('a held note cut by the next chord is counted (one voice per part)', () => {
    const { report } = midiToEditScore(smf([[...note(0, 1920, 52), ...note(480, 480, 64)]], 480, 0));
    expect(report.cut).toBe(1);
  });
  test('a track\'s channels with one program are one part (bends on a second channel); different programs split', () => {
    const same: Ev[] = [[0, [0xc0, 27]], [0, [0xc1, 27]], ...note(0, 480, 64, 0), ...note(480, 480, 67, 1)];
    const r1 = midiToEditScore(smf([same], 480, 0));
    expect(r1.score.tracks).toHaveLength(1);
    expect(pitchesOf(r1.score)[0]).toEqual([[64], [67]]);
    const diff: Ev[] = [[0, [0xc0, 27]], [0, [0xc1, 33]], ...note(0, 480, 64, 0), ...note(0, 480, 40, 1)];
    const r2 = midiToEditScore(smf([diff], 480, 0));
    expect(r2.score.tracks).toHaveLength(2);
    expect(r2.score.tracks[1].tuning).toEqual([28, 33, 38, 43]);
  });
  test('a very short note still gets one grid step', () => {
    const { score } = midiToEditScore(smf([[...note(0, 10, 64), ...note(960, 480, 67)]], 480, 0));
    expect(pitchesOf(score)[0]).toEqual([[64], [67]]);
    expect(score.tracks[0].bars[0].beats[0]).toMatchObject({ dur: 16, rest: false });
  });
  test('bass parts get a bass tuning; low guitar parts Drop D / 7-string', () => {
    expect(tuningForPart({ name: 'Bass', notes: [{ tick: 0, end: 1, midi: 33, velocity: 1, channel: 0 }] }).tuning).toEqual([28, 33, 38, 43]);
    expect(tuningForPart({ name: 'x', program: 33, notes: [{ tick: 0, end: 1, midi: 26, velocity: 1, channel: 0 }] }).tuning[0]).toBe(23);
    expect(tuningForPart({ name: 'Gtr', notes: [{ tick: 0, end: 1, midi: 38, velocity: 1, channel: 0 }] }).tuning[0]).toBe(38);
    expect(tuningForPart({ name: 'Gtr', notes: [{ tick: 0, end: 1, midi: 36, velocity: 1, channel: 0 }] }).tuning).toHaveLength(7);
  });
  test('meter changes, tempo changes at bar lines, markers as sections, key', () => {
    const cond: Ev[] = [meter(0, 4, 4), meter(1920, 3, 4), tempo(0, 120), tempo(1920, 96), tempo(2000, 80), [1920, [0xff, 0x06, 5, ...[...'Verse'].map((c) => c.charCodeAt(0))]], [0, [0xff, 0x59, 2, 2, 0]]];
    const { score, report } = midiToEditScore(smf([cond, [...note(0, 480, 64), ...note(1920, 480, 64), ...note(3360, 480, 64)]]));
    const bars = score.tracks[0].bars;
    expect(bars[0].timeSig).toEqual({ num: 4, den: 4 });
    expect(bars[1].timeSig).toEqual({ num: 3, den: 4 });
    expect(bars[1].tempo).toBe(96);
    expect(bars[1].section?.text).toBe('Verse');
    expect(bars[0].key).toEqual({ fifths: 2 });
    expect(report.tempoMidBar).toBe(1);
  });
  test('the result writes to AlphaTex and GP7 and reads back the same pitches', () => {
    const { score } = midiToEditScore(smf([[...note(0, 480, 40), ...note(0, 480, 47), ...note(0, 480, 52), ...note(480, 480, 64), ...note(960, 1440, 67)]], 480, 0));
    const tex = fromAlphaTab(alphaTexToScore(toAlphaTex(score))).score;
    const gp = fromAlphaTab(loadScoreFromBytes(editToGpBytes(score))).score;
    expect(pitchesOf(tex)).toEqual(pitchesOf(score));
    expect(pitchesOf(gp)).toEqual(pitchesOf(score));
  });
});

describe('the corpus through MIDI', () => {
  // Every GP file → AlphaTab's MIDI export → our import. The export plays repeats out, so
  // compare the first bars (before any repeat) of each pitched track that fits a guitar or bass.
  const files = readdirSync('src').filter((f) => /\.(gp|gp3|gp4|gp5|gpx)$/i.test(f));
  test(`${files.length} files: pitches survive, every bar sums to its meter`, () => {
    let compared = 0;
    let same = 0;
    for (const f of files) {
      const at = loadScoreFromBytes(new Uint8Array(readFileSync(`src/${f}`)));
      const { score: original } = fromAlphaTab(at);
      const { score } = midiToEditScore(scoreToMidiBytes(at), { title: f });
      for (const t of score.tracks) for (const b of t.bars) expect(barTicks(b)).toBe(barCapacity(b.timeSig));
      // AlphaTab's MIDI keeps the track order and names no tracks: match by position (when the
      // part count agrees), compare the onset pitches of bars 1–4 (stopping at a repeat).
      if (score.tracks.length !== original.tracks.length) continue;
      original.tracks.forEach((ot, ti) => {
        for (let bi = 0; bi < Math.min(4, ot.bars.length); bi++) {
          if (original.tracks[0].bars.slice(0, bi + 1).some((b) => b.repeatStart || b.repeatEnd)) break;
          const want = ot.bars[bi].beats.flatMap((b) => b.notes.filter((n) => !n.tie && !n.dead).map((n) => noteMidi(ot, n))).sort((a, z) => a - z);
          const got = (score.tracks[ti].bars[bi]?.beats ?? []).flatMap((b) => b.notes.filter((n) => !n.tie).map((n) => noteMidi(score.tracks[ti], n))).sort((a, z) => a - z);
          compared++;
          if (JSON.stringify(want) === JSON.stringify(got)) same++;
        }
      });
    }
    console.log(`MIDI corpus: ${same}/${compared} bars exact`);
    expect(compared).toBeGreaterThan(100);
    // Grace notes, dead notes and voice 2 sound in MIDI but are written differently in the file:
    // most bars must still match exactly.
    expect(same / compared).toBeGreaterThan(0.85);
  }, 120000);
});

describe('step entry', () => {
  const blank = () => blankScore('guitar', { bars: 2 });
  test('a chord fills the rest at the step length and the cursor moves on', () => {
    const r = enterPitches(blank(), C0, [40, 47, 52, 56, 59, 64], { dur: 4, dots: 0 });
    expect(r.error).toBeUndefined();
    const beats = r.score.tracks[0].bars[0].beats;
    expect(beats[0]).toMatchObject({ dur: 4, rest: false });
    expect(beats[0].notes.map((n) => n.fret)).toEqual([0, 2, 2, 1, 0, 0]);
    expect(barTicks(r.score.tracks[0].bars[0])).toBe(3840);
    expect(r.cursor).toMatchObject({ bar: 0, beat: 1, string: 5 });
  });
  test('four quarter notes fill a bar, the fifth goes to the next bar', () => {
    let s = blank();
    let c = C0;
    for (const m of [64, 65, 67, 69, 71]) { const r = enterPitches(s, c, [m], { dur: 4, dots: 0 }); s = r.score; c = r.cursor; }
    expect(pitchesOf(s)[0]).toEqual([[64], [65], [67], [69]]);
    expect(pitchesOf(s)[1]).toEqual([[71]]);
    expect(c).toMatchObject({ bar: 1, beat: 1 });
  });
  test('a beat that holds notes keeps its length and is overwritten', () => {
    let s = setFret(setDuration(blank(), C0, 2).score, C0, 3).score;
    const r = enterPitches(s, C0, [57], { dur: 16, dots: 0 });
    s = r.score;
    expect(s.tracks[0].bars[0].beats[0]).toMatchObject({ dur: 2, rest: false });
    expect(s.tracks[0].bars[0].beats[0].notes.map((n) => noteMidi(s.tracks[0], n))).toEqual([57]);
  });
  test('it stays near the hand: after fret 7 on the A string, E4 goes high, not open', () => {
    let s = setFret(setDuration(blank(), { ...C0, string: 1 }, 4).score, { ...C0, string: 1 }, 7).score;
    const r = enterPitches(s, { ...C0, beat: 1, string: 1 }, [64], { dur: 4, dots: 0 });
    s = r.score;
    expect(handBefore(s, { ...C0, beat: 1 })).toBe(7);
    const n = s.tracks[0].bars[0].beats[1].notes[0];
    expect(n.fret).toBeGreaterThan(0);
    expect(noteMidi(s.tracks[0], n)).toBe(64);
  });
  test('out of range: refused with the range; partly out: written, and named', () => {
    const none = enterPitches(blank(), C0, [30], { dur: 4, dots: 0 });
    expect(none.error).toMatch(/can't be played.*E2–E6/);
    expect(none.score).toBe(none.score);
    const part = enterPitches(blank(), C0, [30, 52], { dur: 4, dots: 0 });
    expect(part.error).toBeUndefined();
    expect(part.note).toMatch(/F#1 is out of this track's range/);
  });
  test('never mutates; a step length that doesn\'t fit leaves the rest\'s own length', () => {
    const s = blank();
    const copy = JSON.stringify(s);
    enterPitches(s, C0, [60], { dur: 4, dots: 0 });
    expect(JSON.stringify(s)).toBe(copy);
    // Make the bar's last beat a 16th rest: a quarter step can't fit, the 16th stays.
    const r = enterPitches(blankScore('guitar', { bars: 1, timeSig: { num: 1, den: 16 } }), C0, [60], { dur: 4, dots: 0 });
    expect(beatTicks(r.score.tracks[0].bars[0].beats[0])).toBe(240);
  });
  test('the result renders: AlphaTex parses it', () => {
    let s = blank();
    let c = C0;
    for (const ch of [[40, 47, 52], [43, 47, 50, 55, 59, 67], [57], [60]]) { const r = enterPitches(s, c, ch, { dur: 8, dots: 0 }); s = r.score; c = r.cursor; }
    expect(() => alphaTexToScore(toAlphaTex(s))).not.toThrow();
  });
});

describe('Web MIDI input', () => {
  test('messages: on, off, on with velocity 0, other', () => {
    expect(readMidiMessage([0x91, 60, 100])).toEqual({ kind: 'on', midi: 60, velocity: 100, channel: 1 });
    expect(readMidiMessage([0x81, 60, 0])).toEqual({ kind: 'off', midi: 60, channel: 1 });
    expect(readMidiMessage([0x90, 60, 0])).toEqual({ kind: 'off', midi: 60, channel: 0 });
    expect(readMidiMessage([0xb0, 64, 127])).toEqual({ kind: 'other' });
  });
  test('a chord is committed when the last key goes up; rolled keys join it', () => {
    const c = createChordCollector();
    const on = (m: number) => c.push({ kind: 'on', midi: m, velocity: 90, channel: 0 });
    const off = (m: number) => c.push({ kind: 'off', midi: m, channel: 0 });
    expect(on(60)).toBeNull();
    expect(on(64)).toBeNull();
    expect(off(60)).toBeNull();
    expect(on(67)).toBeNull(); // pressed while 64 is still held: same chord
    expect(c.held()).toEqual([64, 67]);
    expect(off(64)).toBeNull();
    expect(off(67)).toEqual([60, 64, 67]);
    expect(off(67)).toBeNull(); // a stray off does nothing
    expect(on(62)).toBeNull();
    expect(off(62)).toEqual([62]);
  });
  test('every key down/up reaches onNote with the message\'s own time stamp (drums not)', async () => {
    const input = { name: 'K', state: 'connected', onmidimessage: null as null | ((e: { data: Uint8Array | null; timeStamp?: number }) => void) };
    const notes: { kind: string; midi: number; time: number }[] = [];
    await connectMidiInput({ onChord: () => {}, onNote: (e) => notes.push(e) }, { requestMIDIAccess: async () => ({ inputs: new Map([['a', input]]), onstatechange: null }) });
    input.onmidimessage!({ data: new Uint8Array([0x90, 64, 90]), timeStamp: 1234.5 });
    input.onmidimessage!({ data: new Uint8Array([0x99, 36, 90]), timeStamp: 1240 });
    input.onmidimessage!({ data: new Uint8Array([0x80, 64, 0]), timeStamp: 1500 });
    input.onmidimessage!({ data: new Uint8Array([0xb0, 64, 127]), timeStamp: 1600 });
    expect(notes).toEqual([{ kind: 'on', midi: 64, time: 1234.5 }, { kind: 'off', midi: 64, time: 1500 }]);
  });
  test('reset drops a half-played chord: its keys going up later write nothing', async () => {
    const input = { name: 'K', state: 'connected', onmidimessage: null as null | ((e: { data: Uint8Array | null }) => void) };
    const chords: number[][] = [];
    const conn = await connectMidiInput({ onChord: (m) => chords.push(m) }, { requestMIDIAccess: async () => ({ inputs: new Map([['a', input]]), onstatechange: null }) });
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 90]) });
    conn.resetChord();
    input.onmidimessage!({ data: new Uint8Array([0x80, 60, 0]) });
    expect(chords).toEqual([]);
    input.onmidimessage!({ data: new Uint8Array([0x90, 62, 90]) });
    input.onmidimessage!({ data: new Uint8Array([0x80, 62, 0]) });
    expect(chords).toEqual([[62]]);
  });
  test('drum channel ignored', () => {
    const c = createChordCollector();
    c.push({ kind: 'on', midi: 36, velocity: 90, channel: 9 });
    expect(c.push({ kind: 'off', midi: 36, channel: 9 })).toBeNull();
  });
  test('no Web MIDI → a clear message; with a fake access, chords arrive and disconnect detaches', async () => {
    expect(hasWebMidi({})).toBe(false);
    await expect(connectMidiInput({ onChord: () => {} }, {})).rejects.toThrow(/no Web MIDI/);
    const input = { name: 'Keys', state: 'connected', onmidimessage: null as null | ((e: { data: Uint8Array | null }) => void) };
    const access = { inputs: new Map([['a', input]]), onstatechange: null as null | (() => void) };
    const chords: number[][] = [];
    const devices: string[][] = [];
    const conn = await connectMidiInput({ onChord: (m) => chords.push(m), onDevices: (d) => devices.push(d) }, { requestMIDIAccess: async () => access });
    expect(hasWebMidi({ requestMIDIAccess: () => 0 })).toBe(true);
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 90]) });
    input.onmidimessage!({ data: new Uint8Array([0x80, 60, 0]) });
    expect(chords).toEqual([[60]]);
    expect(devices[0]).toEqual(['Keys']);
    expect(conn.inputs()).toEqual(['Keys']);
    conn.disconnect();
    expect(input.onmidimessage).toBeNull();
  });
});
