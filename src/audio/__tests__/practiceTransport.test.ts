import { describe, expect, it } from 'vitest';
import {
  activeLoop, clampCents, clampPosition, clampRate, clampSemitones, formatPrecise, formatTime, loopOver, moveLoopPoint, NO_LOOP,
  waveformColumns, waveformView, withLoopEnd, withLoopStart,
} from '../practiceTransport';

describe('limits', () => {
  it('keeps speed in 0.25–1.5, in whole percents without float dust', () => {
    expect(clampRate(0.1)).toBe(0.25);
    expect(clampRate(3)).toBe(1.5);
    expect(clampRate(0.83)).toBe(0.83);
    expect(clampRate(0.1 + 0.2 + 0.4)).toBe(0.7);
    expect(clampRate(0.99 + 0.01)).toBe(1);
    expect(clampRate(NaN)).toBe(1);
  });
  it('keeps pitch in whole semitones, ±12', () => {
    expect(clampSemitones(-20)).toBe(-12);
    expect(clampSemitones(13)).toBe(12);
    expect(clampSemitones(2.4)).toBe(2);
    expect(Object.is(clampSemitones(-0.2), 0)).toBe(true);
    expect(clampSemitones(NaN)).toBe(0);
    expect(clampCents(80)).toBe(50);
    expect(clampCents(-12.4)).toBe(-12);
  });
  it('keeps the position inside the recording', () => {
    expect(clampPosition(-1, 10)).toBe(0);
    expect(clampPosition(11, 10)).toBe(10);
    expect(clampPosition(NaN, 10)).toBe(0);
  });
  it('formats MM:SS', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(65.9)).toBe('01:05');
    expect(formatTime(3600)).toBe('60:00');
    expect(formatTime(NaN)).toBe('00:00');
    expect(formatPrecise(65.128)).toBe('1:05.13');
    expect(formatPrecise(59.999)).toBe('1:00.00');
  });
});

describe('loop points', () => {
  it('B completes the loop and turns it on; without A it starts at 0', () => {
    expect(withLoopEnd({ ...NO_LOOP, start: 4 }, 8)).toEqual({ enabled: true, start: 4, end: 8 });
    expect(withLoopEnd(NO_LOOP, 8)).toEqual({ enabled: true, start: 0, end: 8 });
  });
  it('refuses a B that is not after A', () => {
    expect(withLoopEnd({ ...NO_LOOP, start: 4 }, 3)).toBeNull();
    expect(withLoopEnd({ ...NO_LOOP, start: 4 }, 4.1)).toBeNull();
  });
  it('moves A inside the loop; an A at or past B starts a new loop', () => {
    const loop = { enabled: true, start: 4, end: 8 };
    expect(withLoopStart(loop, 5)).toEqual({ enabled: true, start: 5, end: 8 });
    expect(withLoopStart(loop, 9)).toEqual({ enabled: false, start: 9, end: null });
  });
  it('is active only when on and complete', () => {
    expect(activeLoop({ enabled: true, start: 4, end: null })).toBeNull();
    expect(activeLoop({ enabled: false, start: 4, end: 8 })).toBeNull();
    expect(activeLoop({ enabled: true, start: 0, end: 8 })).toEqual({ start: 0, end: 8 });
  });
  it('moves A or B on its own, and stops it short of the other and of the ends', () => {
    const loop = { enabled: true, start: 4, end: 8 };
    expect(moveLoopPoint(loop, 'start', 4.05, 60)).toEqual({ enabled: true, start: 4.05, end: 8 });
    expect(moveLoopPoint(loop, 'start', 9, 60).start).toBe(7.75);
    expect(moveLoopPoint(loop, 'start', -1, 60).start).toBe(0);
    expect(moveLoopPoint(loop, 'end', 1, 60).end).toBe(4.25);
    expect(moveLoopPoint(loop, 'end', 99, 60).end).toBe(60);
    expect(moveLoopPoint(loop, 'end', NaN, 60)).toBe(loop);
  });
  it('loops a passage dragged in either direction, unless it is too short', () => {
    expect(loopOver(8, 4, 60)).toEqual({ enabled: true, start: 4, end: 8 });
    expect(loopOver(58, 70, 60)).toEqual({ enabled: true, start: 58, end: 60 });
    expect(loopOver(4, 4.1, 60)).toBeNull();
  });
});

describe('waveform', () => {
  it('shows the whole recording, or the loop with what is around it', () => {
    const loop = { enabled: true, start: 10, end: 30 };
    expect(waveformView(loop, false, 60)).toEqual({ start: 0, end: 60 });
    expect(waveformView(loop, true, 60)).toEqual({ start: 5, end: 35 });
    expect(waveformView({ ...loop, start: 0, end: 2 }, true, 60)).toEqual({ start: 0, end: 3 });
    expect(waveformView(NO_LOOP, true, 60)).toEqual({ start: 0, end: 60 });
  });
  it('keeps every peak when it is squeezed, and repeats slices when it is stretched', () => {
    const peaks = new Float32Array([-0.25, 0.5, -1, 0.25, 0, 0, -0.5, 1]);
    expect(waveformColumns(peaks, 4, { start: 0, end: 4 }, 2)).toEqual([{ low: -1, high: 0.5 }, { low: -0.5, high: 1 }]);
    expect(waveformColumns(peaks, 4, { start: 1, end: 2 }, 3)).toEqual(Array(3).fill({ low: -1, high: 0.25 }));
  });
});
