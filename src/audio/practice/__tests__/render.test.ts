// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CEILING, SOURCE_PEAK } from '../levels';
import { PeakLimiter } from '../limiter';
import { waveformOf } from '../practiceRenderer';
import { Resampler } from '../resampler';
import { SourceReader } from '../sourceReader';
import { sourceGain, StreamRenderer } from '../streamRenderer';
import { createStretchEngine, type StretchEngine } from '../stretchEngine';
import { passRate, Timeline, type StreamSpec } from '../timeline';
import { biggestStep, frequency, hitNear, hits, noise, peakOf, rms, seconds, SR, tone } from './signals';

const spec = (change: Partial<StreamSpec> = {}): StreamSpec => (
  { id: 1, start: 0, rate: 1, semitones: 0, loop: null, rest: 0, trainer: null, pass: 0, ...change });

describe('the vendored stretch engine', () => {
  const vendor = (name: string) => readFileSync(resolve(process.cwd(), 'src/audio/vendor', name), 'utf8');
  it('is cut from the published 1.3.2 file, unmodified', () => {
    const published = vendor('signalsmith-stretch.published.txt');
    expect(createHash('sha256').update(published).digest('hex')).toBe('97530b11d5bc01015af4cde40d6aa55ff10c40aa1294ca4c8c5762027d517a46');
    const core = vendor('signalsmith-stretch-core.js');
    const factory = core.slice(core.indexOf('var SignalsmithStretch'), core.indexOf('export default'));
    expect(factory.length).toBeGreaterThan(90_000);
    expect(published).toContain(factory);
  });
  it('needs no SharedArrayBuffer (GitHub Pages sends no COOP/COEP)', () => {
    expect(vendor('signalsmith-stretch-core.js')).not.toContain('SharedArrayBuffer');
  });
});

describe('Timeline', () => {
  it('runs through the recording once and ends', () => {
    const t = new Timeline(spec({ start: 1000, rate: 0.5 }), 11_000);
    expect(t.endFrame).toBe(20_000);
    expect(t.placeAt(2000)).toMatchObject({ source: 2000, rate: 0.5, ended: false });
    expect(t.placeAt(20_000)).toMatchObject({ source: 11_000, ended: true });
  });
  it('loops on whole samples, so a thousand repeats do not drift', () => {
    const t = new Timeline(spec({ start: 500, rate: 0.7, loop: { start: 1000, end: 8333 } }), 100_000);
    const pass = Math.round(7333 / 0.7);
    const first = Math.round(7833 / 0.7);
    expect(t.placeAt(first + 1000 * pass)).toMatchObject({ source: 1000, pass: 1001 });
    expect(Number.isInteger(t.segmentAtFrame(first + 1000 * pass).u)).toBe(true);
    expect(t.endFrame).toBeNull();
  });
  it('starts at A when it is asked to start past B', () => {
    expect(new Timeline(spec({ start: 9000, loop: { start: 1000, end: 8000 } }), 100_000).placeAt(0).source).toBe(1000);
  });
  it('rests between repeats, holding at A', () => {
    const t = new Timeline(spec({ start: 1000, loop: { start: 1000, end: 2000 }, rest: 300 }), 100_000);
    expect(t.placeAt(1100)).toMatchObject({ source: 1000, resting: true, pass: 1, rate: 0 });
    expect(t.placeAt(1300)).toMatchObject({ source: 1000, resting: false, pass: 1 });
  });
  it('trains the speed on the loop point, up to exactly the target, from any pass', () => {
    const trainer = { to: 1, step: 0.05, every: 2 };
    expect([0, 1, 2, 11, 12, 99].map((p) => passRate(0.7, trainer, p))).toEqual([0.7, 0.7, 0.75, 0.95, 1, 1]);
    expect(passRate(1.2, { to: 1, step: 0.1, every: 1 }, 5)).toBe(1);
    for (let pass = 1; pass <= 5; pass++) expect(passRate(1 + pass / 10, { to: 0.8, step: 0.1, every: 1 }, pass)).toBe(1);
    const t = new Timeline(spec({ rate: 0.8, loop: { start: 0, end: 8000 }, trainer: { to: 1, step: 0.1, every: 1 } }), 100_000);
    expect(t.placeAt(9999)).toMatchObject({ pass: 0, rate: 0.8 });
    expect(t.placeAt(10_000)).toMatchObject({ pass: 1, source: 0 });
    expect(t.placeAt(10_000 + 8889).rate).toBe(1);
  });
});

describe('SourceReader', () => {
  const read = (source: Float32Array, s: StreamSpec, count: number) => {
    const out = [new Float32Array(count)];
    new SourceReader([source], new Timeline(s, source.length), SR).read(0, count, out);
    return out[0];
  };
  it('joins a loop without a click', () => {
    const source = tone(2, 220);
    const loop = { start: seconds(0.5), end: seconds(0.5) + 10_137 }; // not a whole number of waves
    const hard = Float32Array.from([...source.subarray(loop.start, loop.end), ...source.subarray(loop.start, loop.end)]);
    const joined = read(source, spec({ start: loop.start, loop }), hard.length);
    expect(biggestStep(hard)).toBeGreaterThan(0.1);
    expect(biggestStep(joined)).toBeLessThan(biggestStep(source) * 1.6);
    expect(joined.subarray(0, 9000)).toEqual(source.subarray(loop.start, loop.start + 9000));
    expect(joined[10_137]).toBe(source[loop.start]);
  });
  it('fades the edges next to a rest, and is silent in it', () => {
    const source = tone(1, 220).map((v) => v + 0.3);
    const loop = { start: 10_000, end: 20_000 };
    const out = read(source, spec({ start: 10_000, loop, rest: 5000 }), 26_000);
    expect(biggestStep(out)).toBeLessThan(0.03);
    expect(peakOf(out.subarray(10_000, 15_000))).toBe(0);
    expect(out[17_000]).toBe(source[12_000]);
  });
});

describe('PeakLimiter', () => {
  const limit = (x: Float32Array, ceiling: number, block = 256) => {
    const limiter = new PeakLimiter(1, SR, ceiling);
    const out = Float32Array.from([...x, ...new Float32Array(limiter.delay)]);
    for (let i = 0; i < out.length; i += block) limiter.process([out], i, Math.min(block, out.length - i));
    return out.slice(limiter.delay);
  };
  it('never lets anything over the ceiling', () => {
    const loud = hits(2, [0.2, 0.21, 0.5, 0.9, 1.4], 2).map((v, i) => v + 0.7 * Math.sin(i / 20));
    expect(peakOf(loud)).toBeGreaterThan(1.5);
    expect(peakOf(limit(loud, 0.8))).toBeLessThanOrEqual(0.8 + 1e-7);
    expect(limit(loud, 0.8, 37)).toEqual(limit(loud, 0.8));
  });
  it('leaves sound under the ceiling exactly as it was, also after it has worked', () => {
    const quiet = noise(1, 0.5);
    expect(limit(quiet, 0.8)).toEqual(quiet);
    const burst = Float32Array.from([...tone(0.05, 200, 1.5), ...noise(2, 0.5)]);
    expect(limit(burst, 0.8).slice(seconds(1.2))).toEqual(burst.slice(seconds(1.2)));
  });
  it('bends the level, not the waveform: a loud note keeps its shape', () => {
    const out = limit(tone(0.5, 440, 1.2), 0.8).subarray(seconds(0.1), seconds(0.4));
    const flat = tone(0.5, 440, 1.2).map((v) => Math.max(-0.8, Math.min(0.8, v))).subarray(seconds(0.1), seconds(0.4));
    // Third harmonic against the note: clipping is what puts it there.
    const third = (x: Float32Array) => {
      const at = (hz: number) => Math.hypot(...[Math.cos, Math.sin].map((f) => x.reduce((t, v, i) => t + v * f((2 * Math.PI * hz * i) / SR), 0)));
      return 20 * Math.log10(at(1320) / at(440));
    };
    expect(third(flat)).toBeGreaterThan(-25);
    expect(third(out)).toBeLessThan(-60);
  });
});

describe('Resampler', () => {
  const resample = (x: Float32Array, step: number, count: number) => {
    const r = new Resampler(step);
    return Float32Array.from({ length: count }, (_, i) => {
      const at = 2000 + i * step;
      return r.at(x, Math.floor(at), at - Math.floor(at));
    });
  };
  it('is exact in the band and silent about what no longer fits', () => {
    for (const [hz, step] of [[1000, 1.3], [9000, 1.3], [15_000, 0.8]]) {
      const got = resample(tone(1, hz), step, 20_000);
      const error = got.map((v, i) => v - 0.4 * Math.sin((2 * Math.PI * hz * (2000 + i * step)) / SR));
      expect(20 * Math.log10(rms(error) / rms(got))).toBeLessThan(-60);
    }
    // 21 kHz read 1.5 times as fast would come back as a 16.5 kHz whistle.
    expect(20 * Math.log10(rms(resample(tone(1, 21_000), 1.5, 15_000)) / 0.28)).toBeLessThan(-90);
  });
});

describe('StreamRenderer', () => {
  let engine: StretchEngine;
  beforeAll(async () => { engine = await createStretchEngine(1, SR); });
  const render = (source: Float32Array, s: StreamSpec, s0: number, gain = 1, chunk = 7000) => {
    const r = new StreamRenderer([source], SR, s, engine, gain);
    const out = new Float32Array(seconds(s0));
    let at = 0;
    let last = false;
    while (at < out.length && !last) {
      const got = r.render(Math.min(chunk, out.length - at));
      out.set(got.channels[0], at);
      at += got.channels[0].length;
      last = got.last;
    }
    return { out: out.subarray(0, at), last };
  };

  it('plays the file itself at normal speed and pitch', () => {
    const music = noise(2, 0.6);
    expect(render(music, spec({ start: 5000 }), 1).out).toEqual(music.slice(5000, 5000 + SR));
    const ended = render(music, spec({ start: seconds(1.5) }), 1);
    expect(ended).toMatchObject({ last: true });
    expect(ended.out.length).toBe(seconds(0.5));
  });
  it('gives the same sound however it is cut into pieces', async () => {
    const music = hits(2, [0.3, 0.9, 1.5]);
    const s = spec({ rate: 0.8, semitones: 1 });
    // An engine each: its random numbers go on from one stream to the next.
    const pieces = render(music, s, 1.5, 1, 1111).out;
    const other = await createStretchEngine(1, SR);
    engine = await createStretchEngine(1, SR);
    const again = render(music, s, 1.5, 1, 20_000).out;
    engine = other;
    expect(again.length).toBe(pieces.length);
    expect(render(music, s, 1.5, 1, 1111).out).toEqual(again);
  });
  it.each([[0.5, 0], [0.75, 0], [1.25, 0], [1, 5], [0.7, -4]])('keeps every attack on time at %fx, %f semitones', (rate, semitones) => {
    const times = [0.5, 1, 1.35, 2.1];
    const { out } = render(hits(3, times), spec({ rate, semitones }), 2.4 / rate);
    for (const t of times) expect(Math.abs(hitNear(out, t / rate) - t / rate)).toBeLessThan(0.012);
  });
  it('starts in full voice in the middle of a note', () => {
    const { out } = render(tone(4, 220), spec({ start: seconds(1.3), rate: 0.6, semitones: 2.5 }), 0.5);
    expect(rms(out.subarray(0, 2400))).toBeGreaterThan(0.2);
  });
  // The engine's own pitch shifter is up to 31 cents out here.
  it.each([[1, 1], [1, 2.5], [1, -3], [0.6, 0], [0.6, 2.5], [1, 0.05]])('shifts a low E exactly: %fx, %f semitones', (rate, semitones) => {
    const { out } = render(tone(5, 82.41), spec({ start: seconds(0.5), rate, semitones }), 2.5);
    expect(Math.abs(1200 * Math.log2(frequency(out) / (82.41 * 2 ** (semitones / 12))))).toBeLessThan(0.5);
  });
  it('never goes over the ceiling, however loud the record', () => {
    // Clipped noise and a bass note: as dense as a loud master. Stretching it brings back the peaks.
    const master = noise(3, 1.4).map((v, i) => Math.max(-1, Math.min(1, v + 0.5 * Math.sin(i / 90))));
    const gain = sourceGain(1);
    expect(gain).toBeCloseTo(SOURCE_PEAK);
    const raw = render(master.map((v) => v * 0.1), spec({ rate: 0.75 }), 3).out.map((v) => v * 10);
    expect(peakOf(raw)).toBeGreaterThan(1.3);
    expect(peakOf(render(master, spec({ rate: 0.75 }), 3, gain).out)).toBeLessThanOrEqual(CEILING + 1e-7);
    expect(sourceGain(0.5)).toBe(1);
  });
  it('crosses from the engine to the file itself when the trainer reaches normal speed', () => {
    const music = tone(3, 330).map((v, i) => v + 0.1 * Math.sin(i / 17));
    const loop = { start: seconds(1), end: seconds(1.5) };
    const s = spec({ start: loop.start, rate: 0.9, loop, trainer: { to: 1, step: 0.1, every: 1 } });
    const { out } = render(music, s, 2);
    const passStart = Math.round(seconds(0.5) / 0.9);
    expect(biggestStep(out)).toBeLessThan(biggestStep(music) * 1.8);
    const from = passStart + seconds(0.02);
    expect(out.slice(from, from + 10_000)).toEqual(music.slice(loop.start + seconds(0.02), loop.start + seconds(0.02) + 10_000));
  });
});

describe('waveformOf', () => {
  it('finds the lowest and highest sample of every slice, over both channels', () => {
    const left = new Float32Array([0.1, -0.2, 0, 0]);
    const right = new Float32Array([0, 0, 0.7, -0.9]);
    const { peaks, peak } = waveformOf([left, right], 2);
    expect([...peaks].map((v) => Math.round(v * 10) / 10)).toEqual([-0.2, 0.1, -0.9, 0.7]);
    expect(peak).toBeCloseTo(0.9);
  });
});
