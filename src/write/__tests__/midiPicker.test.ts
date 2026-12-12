// W3 follow-up: the MIDI import's part and tuning picker (pure side).
import { describe, expect, test } from 'vitest';
import {
  defaultChoices,
  gmFamily,
  instrumentFor,
  MAX_MIDI_CAPO,
  MAX_MIDI_PARTS,
  midiImportSummary,
  midiToEditScore,
  partFits,
  planMidi,
  type MidiPartChoice,
} from '../midiFile';
import { noteMidi, type EditScore } from '../model';
import { meter, name, note, program, smf, tempo, type Ev } from './smfFixture';

const STANDARD = [40, 45, 50, 55, 59, 64];
const DROP_D = [38, 45, 50, 55, 59, 64];
const BASS4 = [28, 33, 38, 43];

const sounding = (s: EditScore, ti = 0) =>
  s.tracks[ti].bars.flatMap((b) => b.beats.flatMap((x) => (x.rest ? [] : x.notes.filter((n) => !n.tie).map((n) => noteMidi(s.tracks[ti], n)))));

/** Conductor "Song", a guitar line that dips to D2, a bass, a drum track. */
function band(): Uint8Array {
  const conductor: Ev[] = [name('Song'), tempo(0, 100), meter(0, 4, 4)];
  const guitar: Ev[] = [name('Lead'), program(0, 25), ...note(0, 480, 38), ...note(480, 480, 52), ...note(960, 480, 55), ...note(1440, 480, 59)];
  const bass: Ev[] = [name('Bass'), program(1, 33), ...note(0, 960, 28, 1), ...note(960, 960, 33, 1), ...note(1920, 1920, 31, 1)];
  const drums: Ev[] = [name('Kit'), ...note(0, 120, 36, 9), ...note(480, 120, 38, 9)];
  return smf([conductor, guitar, bass, drums]);
}

describe('planMidi', () => {
  test('lists the pitched parts with their notes, range and own tuning; counts drums; title from the conductor track', () => {
    const plan = planMidi(band());
    expect(plan.title).toBe('Song');
    expect(plan.drumParts).toBe(1);
    expect(plan.parts.map((p) => [p.index, p.name, p.notes, p.lowest, p.highest])).toEqual([
      [0, 'Lead', 4, 38, 59],
      [1, 'Bass', 3, 28, 33],
    ]);
    expect(plan.parts[0].pitches).toEqual([[38, 1], [52, 1], [55, 1], [59, 1]]);
    expect(plan.parts[0].tuning).toEqual(DROP_D); // the only guitar tuning that reaches D2
    expect(plan.parts[1].tuning).toEqual(BASS4);
    expect(planMidi(band(), { title: 'Given' }).title).toBe('Given');
  });
  test('refuses a file with nothing to tab, as the import does', () => {
    const drumsOnly = smf([[...note(0, 120, 36, 9)]]);
    expect(() => planMidi(drumsOnly)).toThrow(/only drums/);
    expect(() => planMidi(smf([[name('Empty')]]))).toThrow(/no notes/);
  });
});

describe('partFits', () => {
  test('counts the notes a tuning and capo cannot reach', () => {
    const bytes = smf([[...note(0, 480, 38), ...note(480, 480, 38), ...note(960, 480, 40), ...note(1440, 480, 41), ...note(1920, 480, 60)]]);
    const plan = planMidi(bytes);
    expect(partFits(plan, [{ part: 0, tuning: STANDARD }])).toEqual([{ outOfRange: 2, crowded: 0 }]);
    expect(partFits(plan, [{ part: 0, tuning: DROP_D }])).toEqual([{ outOfRange: 0, crowded: 0 }]);
    expect(partFits(plan, [{ part: 0, tuning: STANDARD, capo: 2 }])).toEqual([{ outOfRange: 4, crowded: 0 }]); // E2 and F2 sit below a capo on fret 2
  });
  test('a chord with more notes than the strings or the hand can hold: the notes the import drops are counted', () => {
    // C3 E3 G3 B3 D4 F4 A4 together: six strings, and a hand span of four frets.
    const chord = [48, 52, 55, 59, 62, 65, 69].flatMap((m) => note(0, 1920, m));
    const bytes = smf([chord]);
    const plan = planMidi(bytes);
    const [fit] = partFits(plan, [{ part: 0, tuning: STANDARD }]);
    const r = midiToEditScore(bytes, { parts: [{ part: 0, tuning: STANDARD }] });
    expect(fit.outOfRange).toBe(0);
    expect(fit.crowded).toBeGreaterThan(0);
    expect(fit).toEqual({ outOfRange: r.report.outOfRange, crowded: r.report.crowded });
    expect(sounding(r.score)).toHaveLength(7 - fit.crowded);
    expect(midiImportSummary(r.report)).toMatch(new RegExp(`${fit.crowded} notes? that couldn't be fingered`));
  });
  test('agrees with the import for every choice of parts and tunings', () => {
    const chordy: Ev[] = [name('Keys'), ...[48, 52, 55, 59, 62, 65, 69].flatMap((m) => note(0, 960, m)), ...note(960, 480, 30), ...note(1440, 160, 64), ...note(1600, 160, 66), ...note(1760, 160, 67)];
    const bytes = smf([[name('Song'), meter(0, 4, 4)], ...[[...note(0, 480, 38), ...note(500, 470, 52)], chordy]]);
    const plan = planMidi(bytes);
    const tunings = [STANDARD, DROP_D, BASS4];
    const sets: MidiPartChoice[][] = [];
    for (const a of tunings) for (const b of tunings) {
      sets.push([{ part: 0, tuning: a }], [{ part: 1, tuning: b, capo: 1 }], [{ part: 0, tuning: a }, { part: 1, tuning: b }], [{ part: 1, tuning: b }, { part: 0, tuning: a, capo: 3 }]);
    }
    for (const choices of sets) {
      const fits = partFits(plan, choices);
      const r = midiToEditScore(bytes, { parts: choices });
      expect(fits.reduce((s, f) => s + f.outOfRange, 0)).toBe(r.report.outOfRange);
      expect(fits.reduce((s, f) => s + f.crowded, 0)).toBe(r.report.crowded);
    }
    expect(partFits(plan, defaultChoices(plan)).length).toBe(2);
  });
});

describe('midiToEditScore with chosen parts', () => {
  test('no choice = the default choices (one source of truth)', () => {
    const bytes = band();
    const a = midiToEditScore(bytes);
    const b = midiToEditScore(bytes, { parts: defaultChoices(planMidi(bytes)) });
    expect(b).toEqual(a);
  });
  test('imports only the chosen parts, in the chosen order', () => {
    const r = midiToEditScore(band(), { parts: [{ part: 1, tuning: BASS4 }, { part: 0, tuning: DROP_D }] });
    expect(r.score.tracks.map((t) => t.name)).toEqual(['Bass', 'Lead']);
    expect(r.report.parts).toBe(2);
    expect(r.report.partsOver).toBe(0);
    expect(sounding(r.score, 0)).toEqual([28, 33, 31]);
    expect(sounding(r.score, 1)).toEqual([38, 52, 55, 59]);
  });
  test('the chosen tuning decides what is left out, and the import agrees with partFits', () => {
    const bytes = band();
    const plan = planMidi(bytes);
    for (const tuning of [STANDARD, DROP_D]) {
      const r = midiToEditScore(bytes, { parts: [{ part: 0, tuning }] });
      expect(r.score.tracks[0].tuning).toEqual(tuning);
      expect(r.report.outOfRange).toBe(partFits(plan, [{ part: 0, tuning }])[0].outOfRange);
    }
    expect(midiToEditScore(bytes, { parts: [{ part: 0, tuning: STANDARD }] }).report.outOfRange).toBe(1);
    expect(sounding(midiToEditScore(bytes, { parts: [{ part: 0, tuning: STANDARD }] }).score)).toEqual([52, 55, 59]);
  });
  test('a capo: frets counted from it, the pitches unchanged', () => {
    const r = midiToEditScore(smf([[...note(0, 480, 52), ...note(480, 480, 57)]]), { parts: [{ part: 0, tuning: STANDARD, capo: 2 }] });
    const tr = r.score.tracks[0];
    expect(tr.capo).toBe(2);
    expect(sounding(r.score)).toEqual([52, 57]);
    const played = tr.bars[0].beats.filter((b) => !b.rest).flatMap((b) => b.notes);
    expect(played.length).toBe(2);
    for (const n of played) expect(n.fret).toBeGreaterThanOrEqual(0);
    expect(midiToEditScore(band()).score.tracks.every((t) => t.capo === 0)).toBe(true);
  });
  test('the track is named for the strings when the file names none', () => {
    const anon = smf([[...note(0, 480, 40)]]);
    expect(midiToEditScore(anon, { parts: [{ part: 0, tuning: BASS4 }] }).score.tracks[0].name).toBe('Bass');
    expect(midiToEditScore(anon, { parts: [{ part: 0, tuning: STANDARD }] }).score.tracks[0].name).toBe('Guitar');
  });
  test('bars run to the end of the chosen parts only', () => {
    const short: Ev[] = [...note(0, 480, 52)];
    const long: Ev[] = [...note(0, 480, 52), ...note(4 * 1920, 480, 55)];
    const bytes = smf([short, long]);
    expect(midiToEditScore(bytes, { parts: [{ part: 0, tuning: STANDARD }] }).score.tracks[0].bars).toHaveLength(1);
    expect(midiToEditScore(bytes, { parts: [{ part: 1, tuning: STANDARD }] }).score.tracks[0].bars).toHaveLength(5);
  });
  test('refuses choices the picker never sends', () => {
    const bytes = band();
    const bad: [MidiPartChoice[], RegExp][] = [
      [[], /at least one part/],
      [[{ part: 2, tuning: STANDARD }], /no part 3/],
      [[{ part: -1, tuning: STANDARD }], /no part/],
      [[{ part: 0, tuning: STANDARD }, { part: 0, tuning: DROP_D }], /chosen twice/],
      [[{ part: 0, tuning: [64, 59, 55, 50, 45, 40] }], /low to high/],
      [[{ part: 0, tuning: [40, 45, 50] }], /4 to 8 strings/],
      [[{ part: 0, tuning: STANDARD, capo: MAX_MIDI_CAPO + 1 }], /capo/],
      [[{ part: 0, tuning: STANDARD, capo: 1.5 }], /capo/],
    ];
    for (const [parts, re] of bad) expect(() => midiToEditScore(bytes, { parts })).toThrow(re);
  });
});

describe('more parts than the import reads', () => {
  const many = smf(Array.from({ length: MAX_MIDI_PARTS + 2 }, (_, i) => [name(`P${i + 1}`), ...note(0, 480, 52 + (i % 7))]));
  test('without a choice the first 16 are read and the rest are counted and named', () => {
    const r = midiToEditScore(many);
    expect(r.score.tracks).toHaveLength(MAX_MIDI_PARTS);
    expect(r.report.partsOver).toBe(2);
    expect(midiImportSummary(r.report)).toMatch(/2 more parts \(16 are read at most\)/);
    expect(defaultChoices(planMidi(many))).toHaveLength(MAX_MIDI_PARTS);
  });
  test('a chosen part past the 16th is read; more than 16 chosen is refused', () => {
    const r = midiToEditScore(many, { parts: [{ part: 17, tuning: STANDARD }] });
    expect(r.score.tracks.map((t) => t.name)).toEqual(['P18']);
    expect(r.report.partsOver).toBe(0);
    const all = planMidi(many).parts.map((p) => ({ part: p.index, tuning: STANDARD }));
    expect(() => midiToEditScore(many, { parts: all })).toThrow(/At most 16/);
  });
});

test('instrumentFor reads bass from the strings', () => {
  expect(instrumentFor(BASS4)).toBe('Bass');
  expect(instrumentFor([23, 28, 33, 38, 43])).toBe('Bass');
  expect(instrumentFor(STANDARD)).toBe('Guitar');
  expect(instrumentFor([35, 40, 45, 50, 55, 59, 64])).toBe('Guitar');
});

test('gmFamily names the General MIDI family', () => {
  expect(gmFamily(0)).toBe('Piano');
  expect(gmFamily(25)).toBe('Guitar');
  expect(gmFamily(33)).toBe('Bass');
  expect(gmFamily(127)).toBe('Sound effects');
  expect(gmFamily(undefined)).toBeUndefined();
  expect(gmFamily(128)).toBeUndefined();
});
