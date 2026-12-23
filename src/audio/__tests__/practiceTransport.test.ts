import { describe, expect, it } from 'vitest';
import {
  activeLoop, clampPosition, clampRate, clampSemitones, entryPosition, formatTime, NO_LOOP, positionAt,
  withLoopEnd, withLoopStart,
} from '../practiceTransport';

describe('limits', () => {
  it('keeps speed in 0.5–1.5 on the 0.05 grid without float dust', () => {
    expect(clampRate(0.1)).toBe(0.5);
    expect(clampRate(3)).toBe(1.5);
    expect(clampRate(0.85)).toBe(0.85);
    expect(clampRate(0.1 + 0.2 + 0.4)).toBe(0.7);
    expect(clampRate(NaN)).toBe(1);
  });
  it('keeps pitch in whole semitones, ±12', () => {
    expect(clampSemitones(-20)).toBe(-12);
    expect(clampSemitones(13)).toBe(12);
    expect(clampSemitones(2.4)).toBe(2);
    expect(Object.is(clampSemitones(-0.2), 0)).toBe(true);
    expect(clampSemitones(NaN)).toBe(0);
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
  it('enters at A from B or later, and plays up to the loop from before it', () => {
    expect(entryPosition(8, { start: 4, end: 8 })).toBe(4);
    expect(entryPosition(2, { start: 4, end: 8 })).toBe(2);
    expect(entryPosition(9, null)).toBe(9);
  });
});

describe('positionAt', () => {
  it('runs at the rate from the anchor, and not before it', () => {
    const a = { at: 10, position: 3, rate: 0.5 };
    expect(positionAt(a, 9.9, null, 60)).toBe(3);
    expect(positionAt(a, 14, null, 60)).toBe(5);
  });
  it('stops at the end', () => {
    expect(positionAt({ at: 0, position: 0, rate: 1 }, 99, null, 60)).toBe(60);
  });
  it('wraps from B to A, any number of times', () => {
    const a = { at: 0, position: 2, rate: 1 };
    const loop = { start: 4, end: 8 };
    expect(positionAt(a, 5, loop, 60)).toBe(7);
    expect(positionAt(a, 6, loop, 60)).toBe(4);
    expect(positionAt(a, 15, loop, 60)).toBe(5);
  });
});
