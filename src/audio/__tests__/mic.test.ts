// W6 part 1: the live mic — FFT, YIN pitch, framer, note tracker, and the whole path into a take.
import { describe, expect, test } from 'vitest';
import { fft } from '../fft';
import { createFramer } from '../framer';
import { createMicAnalyser } from '../analyser';
import { createNoteTracker, MIN_GATE, type FrameInfo } from '../noteTracker';
import { detectPitch, hzToMidi, midiToHz, pitchRange, rms } from '../pitch';
import { recordTake, type TakeEvent } from '../../write/liveTake';
import { barCapacity, barTicks, noteMidi, type Cursor } from '../../write/model';
import { blankScore } from '../../write/templates';
import { frameOf, GUITAR, render, SR, type Tone } from './synth';

const GUITAR_TUNING = [40, 45, 50, 55, 59, 64];
const BASS_TUNING = [28, 33, 38, 43];
const cents = (hz: number, midi: number) => 1200 * Math.log2(hz / midiToHz(midi));

/** Run a whole buffer through the analyser in 128-sample blocks; ms = frame / SR × 1000. */
function analyse(buf: Float32Array, tuning = GUITAR_TUNING, capo = 0): TakeEvent[] {
  const a = createMicAnalyser({ sampleRate: SR, tuning, capo, toMs: (f) => (f / SR) * 1000 });
  const out: TakeEvent[] = [];
  for (let i = 0; i < buf.length; i += 128) out.push(...a.push(buf.slice(i, i + 128), i));
  out.push(...a.flush((buf.length / SR) * 1000));
  return out;
}
const ons = (ev: TakeEvent[]) => ev.filter((e) => e.kind === 'on');

describe('FFT', () => {
  test('matches a naive DFT and inverts', () => {
    const n = 16;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + (i % 3) * 0.25);
    const re = Float64Array.from(x), im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0, j = 0;
      for (let t = 0; t < n; t++) { r += x[t] * Math.cos((-2 * Math.PI * k * t) / n); j += x[t] * Math.sin((-2 * Math.PI * k * t) / n); }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(j, 9);
    }
    fft(re, im, true);
    for (let t = 0; t < n; t++) expect(re[t]).toBeCloseTo(x[t], 9);
  });
  test('refuses a size that is not a power of two', () => {
    expect(() => fft(new Float64Array(12), new Float64Array(12))).toThrow(/power-of-two/);
  });
});

describe('pitch', () => {
  test('the frame follows the lowest string: 2048 for guitar, 4096 for bass at 48 kHz', () => {
    expect(pitchRange(GUITAR_TUNING, 0, SR)).toMatchObject({ frameSize: 2048, minMidi: 39, maxMidi: 89 });
    expect(pitchRange(BASS_TUNING, 0, SR).frameSize).toBe(4096);
    expect(pitchRange(GUITAR_TUNING, 5, SR).minMidi).toBe(44);
    expect(() => pitchRange([], 0, SR)).toThrow(/no strings/);
  });
  test.each([40, 45, 52, 57, 64, 69, 76, 81, 88])('guitar note %i within 10 cents (sine and guitar timbre)', (m) => {
    const r = pitchRange(GUITAR_TUNING, 0, SR);
    for (const harmonics of [[1], GUITAR]) {
      const p = detectPitch(frameOf(r.frameSize, { midi: m, harmonics }), SR, r)!;
      expect(Math.abs(cents(p.hz, m))).toBeLessThan(10);
      expect(p.clarity).toBeGreaterThan(0.9);
    }
  });
  test.each([28, 31, 38, 47])('bass note %i within 10 cents', (m) => {
    const r = pitchRange(BASS_TUNING, 0, SR);
    const p = detectPitch(frameOf(r.frameSize, { midi: m, harmonics: GUITAR }), SR, r)!;
    expect(Math.abs(cents(p.hz, m))).toBeLessThan(10);
  });
  test('octave bait: a weak fundamental under a loud 2nd harmonic is still the fundamental', () => {
    const r = pitchRange(GUITAR_TUNING, 0, SR);
    const p = detectPitch(frameOf(r.frameSize, { midi: 45, harmonics: [0.25, 1, 0.3] }), SR, r)!;
    expect(Math.round(hzToMidi(p.hz))).toBe(45);
  });
  test('silence is no pitch; noise has low clarity', () => {
    const r = pitchRange(GUITAR_TUNING, 0, SR);
    expect(detectPitch(new Float32Array(r.frameSize), SR, r)).toBeNull();
    const noise = render(0.1, [], { hiss: 0.3 }).slice(0, r.frameSize);
    const p = detectPitch(noise, SR, r);
    expect(p === null || p.clarity < 0.8).toBe(true);
  });
  test('rms', () => {
    expect(rms([3, 4, 0, 0], 0, 2)).toBeCloseTo(Math.sqrt(12.5));
    expect(rms([], 0, 0)).toBe(0);
  });
});

describe('framer', () => {
  test('overlapping frames with exact start indices, whatever the block size', () => {
    const f = createFramer(8, 4);
    const all = Float32Array.from({ length: 20 }, (_, i) => i);
    const frames = [...f.push(all.slice(0, 5), 100), ...f.push(all.slice(5, 13), 105), ...f.push(all.slice(13), 113)];
    expect(frames.map((x) => x.start)).toEqual([100, 104, 108, 112]);
    expect(Array.from(frames[2].data)).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
  });
  test('a gap starts afresh: no frame spans it', () => {
    const f = createFramer(4, 2);
    expect(f.push(new Float32Array(3), 0)).toEqual([]);
    const after = f.push(new Float32Array(4).fill(1), 50);
    expect(after.map((x) => x.start)).toEqual([50]);
    expect(Array.from(after[0].data)).toEqual([1, 1, 1, 1]);
  });
});

describe('note tracker (frames made by hand)', () => {
  const HOPMS = 10;
  /** A frame every 10 ms: [level, midi | null] per frame. */
  function feed(frames: [number, number | null][], settle = 2, hopMs = HOPMS, clarity = 0.95) {
    const t = createNoteTracker({ minMidi: 39, maxMidi: 89, settle });
    const out: TakeEvent[] = [];
    frames.forEach(([level, m], i) => {
      const f: FrameInfo = { at: i * hopMs, level, hz: m === null ? null : midiToHz(m), clarity: m === null ? 0.2 : clarity };
      out.push(...t.push(f));
    });
    out.push(...t.flush(frames.length * hopMs));
    return out;
  }
  const quiet = (n: number): [number, null][] => Array.from({ length: n }, () => [0.0005, null]);
  const tone = (n: number, m: number, level = 0.2): [number, number][] => Array.from({ length: n }, () => [level, m]);

  test('a pluck from silence: on at the attack frame, off when it falls under the gate', () => {
    const ev = feed([...quiet(10), ...tone(30, 64), ...quiet(10)]);
    expect(ev).toEqual([{ kind: 'on', midi: 64, time: 100 }, { kind: 'off', midi: 64, time: 400 }]);
  });
  test('a re-plucked note is two notes; a click over a held note is not', () => {
    const replucked = feed([...quiet(10), ...tone(20, 60, 0.05), ...tone(20, 60, 0.2), ...quiet(5)]);
    expect(ons(replucked).map((e) => e.time)).toEqual([100, 300]);
    const click: [number, number | null][] = [...quiet(10), ...tone(20, 60, 0.05), [0.3, null], [0.12, null], [0.05, 60], [0.05, 60], ...tone(16, 60, 0.05), ...quiet(5)];
    expect(ons(feed(click))).toHaveLength(1);
  });
  test('legato: a new stable pitch without an attack is a new note, back-dated to its run', () => {
    const ev = feed([...quiet(5), ...tone(20, 60), ...tone(20, 62), ...quiet(5)]);
    expect(ev.map((e) => `${e.kind}${e.midi}@${e.time}`)).toEqual(['on60@50', 'off60@250', 'on62@250', 'off62@450']);
  });
  test('vibrato (±0.5 semitone) stays one note; an octave jump without an attack is ignored', () => {
    const vib = Array.from({ length: 40 }, (_, i): [number, number] => [0.2, 64 + 0.5 * Math.sin(i / 2)]);
    expect(ons(feed([...quiet(5), ...vib, ...quiet(5)]))).toHaveLength(1);
    expect(ons(feed([...quiet(5), ...tone(15, 52), ...tone(15, 64), ...quiet(5)])).map((e) => e.midi)).toEqual([52]);
  });
  test('a blip under 50 ms is dropped; noise is never a note', () => {
    expect(feed([...quiet(10), ...tone(4, 64), ...quiet(10)])).toEqual([]);
    // 5 ms frames: recognised (attack, settle, 3 stable frames), but only 45 ms long.
    expect(feed([...quiet(10), ...tone(9, 64), ...quiet(10)], 2, 5)).toEqual([]);
    expect(ons(feed([...quiet(10), ...tone(11, 64), ...quiet(10)], 2, 5))).toHaveLength(1);
    // A loud frame with a pitch the detector isn't sure of (noise, a knock) is not a note.
    expect(feed([...quiet(10), ...tone(30, 64), ...quiet(5)], 2, HOPMS, 0.5)).toEqual([]);
    expect(feed([...quiet(10), ...Array.from({ length: 30 }, (): [number, null] => [0.3, null]), ...quiet(5)])).toEqual([]);
  });
  test('24 dB under the peak ends the note even above the gate; flush ends a held note', () => {
    const ev = feed([...quiet(5), ...tone(10, 64, 0.4), ...tone(10, 64, 0.02)]);
    expect(ev.find((e) => e.kind === 'off')!.time).toBe(150);
    const held = feed([...quiet(5), ...tone(20, 64)]);
    expect(held[held.length - 1]).toEqual({ kind: 'off', midi: 64, time: 250 });
  });
  test('out of range pitches are not notes; a quiet room raises nothing', () => {
    expect(feed([...quiet(5), ...tone(20, 30), ...quiet(5)])).toEqual([]);
    expect(feed(Array.from({ length: 50 }, (): [number, null] => [MIN_GATE / 2, null]))).toEqual([]);
  });
});

describe('the whole path: audio → events → a take', () => {
  test('four plucked quarters at 100 BPM: right pitches, onsets within 15 ms', () => {
    const q = 0.6;
    const notes = [64, 65, 67, 69];
    const tones: Tone[] = notes.map((m, i) => ({ midi: m, at: 0.2 + i * q, len: q - 0.03, harmonics: GUITAR, decay: 0.8 }));
    const ev = analyse(render(3, tones, { hiss: 0.0005 }));
    const on = ons(ev);
    expect(on.map((e) => e.midi)).toEqual(notes);
    on.forEach((e, i) => expect(Math.abs(e.time - (200 + i * 600))).toBeLessThan(15));
  });
  test('the take writes them as one bar of quarters', () => {
    const q = 0.6;
    const tones: Tone[] = [64, 65, 67, 69].map((m, i) => ({ midi: m, at: 0.5 + i * q, len: q - 0.03, harmonics: GUITAR, decay: 0.8 }));
    const ev = analyse(render(3.2, tones));
    const c: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
    const r = recordTake(blankScore('guitar', { bars: 2, tempo: 100 }), c, ev, { startMs: 500, stopMs: 500 + 2400, bpm: 100 });
    expect(r.error).toBeUndefined();
    const bar = r.score.tracks[0].bars[0];
    expect(bar.beats.map((b) => b.dur)).toEqual([4, 4, 4, 4]);
    expect(bar.beats.map((b) => noteMidi(r.score.tracks[0], b.notes[0]))).toEqual([64, 65, 67, 69]);
    expect(barTicks(bar)).toBe(barCapacity(bar.timeSig));
    expect(r.report).toMatchObject({ notes: 4, bars: 1 });
  });
  test('a bass line on a bass tuning, a sung line with vibrato, and the click bursts', () => {
    const bass: Tone[] = [28, 33, 36, 38].map((m, i) => ({ midi: m, at: 0.2 + i * 0.5, len: 0.47, harmonics: GUITAR, decay: 1 }));
    expect(ons(analyse(render(2.4, bass), BASS_TUNING)).map((e) => e.midi)).toEqual([28, 33, 36, 38]);
    const sung: Tone[] = [57, 59, 60].map((m, i) => ({ midi: m, at: 0.2 + i * 0.5, len: 0.5, harmonics: [1, 0.4, 0.2], vibrato: { depth: 0.3, rate: 5.5 } }));
    expect(ons(analyse(render(1.9, sung))).map((e) => e.midi)).toEqual([57, 59, 60]);
    expect(analyse(render(2, [], { bursts: [0.2, 0.7, 1.2, 1.7], hiss: 0.0005 }))).toEqual([]);
  });
});
