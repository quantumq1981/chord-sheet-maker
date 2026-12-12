import { describe, expect, test } from 'vitest';
import { cursorLabel, isSavedWrite, loadSaved, save, stringFromY, stringLabels } from '../view';
import { blankScore } from '../templates';

describe('Write view helpers', () => {
  test('string buttons run high → low with note names', () => {
    expect(stringLabels([40, 45, 50, 55, 59, 64]).map((s) => s.label)).toEqual(['E', 'B', 'G', 'D', 'A', 'E']);
    expect(stringLabels([40, 45, 50, 55, 59, 64])[0].string).toBe(5);
  });
  test('a tap height picks the nearest string; top line = highest string', () => {
    expect(stringFromY(10, 10, 60, 6)).toBe(5);
    expect(stringFromY(60, 10, 60, 6)).toBe(0);
    expect(stringFromY(31, 10, 60, 6)).toBe(3);
    expect(stringFromY(-50, 10, 60, 6)).toBe(5);
    expect(stringFromY(500, 10, 60, 6)).toBe(0);
  });
  test('cursor label', () => {
    expect(cursorLabel(blankScore('guitar'), { track: 0, bar: 2, beat: 0, string: 1 })).toBe('Bar 3 · beat 1 · A string');
  });
  test('saved work round-trips; garbage and failures are ignored', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const data = { v: 1 as const, score: blankScore('bass'), cursor: { track: 0, bar: 1, beat: 0, string: 2 } };
    save(store, data);
    expect(loadSaved(store)).toEqual(data);
    save(store, null);
    expect(loadSaved(store)).toBeNull();
    mem.set('csm:write:v1', '{nope');
    expect(loadSaved(store)).toBeNull();
    expect(isSavedWrite({ v: 1, score: { tracks: [] }, cursor: { bar: 0 } })).toBe(false);
    const throwing = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => undefined };
    expect(loadSaved(throwing)).toBeNull();
    expect(() => save(throwing, data)).not.toThrow();
  });
  test('saved work may carry its Library song id (a string)', () => {
    const data = { v: 1 as const, score: blankScore('bass'), cursor: { track: 0, bar: 0, beat: 0, string: 0 } };
    expect(isSavedWrite({ ...data, id: 's-1' })).toBe(true);
    expect(isSavedWrite({ ...data, id: 7 })).toBe(false);
    expect(isSavedWrite({ ...data, id: '' })).toBe(false);
  });
});
