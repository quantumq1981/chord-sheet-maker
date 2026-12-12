// W4 Library: the store over a backend (memory here; IndexedDB in the app).
import { describe, expect, test } from 'vitest';
import { createLibraryStore, memoryBackend, migrateWriteSlot, type LibraryBackend } from '../store';
import { buildBackup, type SongRecord } from '../model';
import { blankScore } from '../../write/templates';

const C = { track: 0, bar: 0, beat: 0, string: 0 };
const score = (title: string) => ({ ...blankScore('guitar'), title });
let t = Date.parse('2026-12-12T10:00:00Z');
const now = () => (t += 1000);

function failing(): LibraryBackend {
  const no = () => Promise.reject(new Error('blocked'));
  return { load: no, putSong: no, deleteSong: no, putSetlist: no, deleteSetlist: no, replaceAll: no };
}

describe('library store', () => {
  test('saveWork creates, then updates the same song (createdAt kept), and it is in the backend', async () => {
    const be = memoryBackend();
    const st = createLibraryStore(be, { now });
    expect(await st.ready()).toEqual({ available: true });
    await st.saveWork('s1', score('One'), C);
    const first = st.snapshot().songs[0];
    await st.saveWork('s1', score('One, again'), { ...C, bar: 2 });
    const songs = st.snapshot().songs;
    expect(songs).toHaveLength(1);
    expect(songs[0].score.title).toBe('One, again');
    expect(songs[0].cursor.bar).toBe(2);
    expect(songs[0].createdAt).toBe(first.createdAt);
    expect(songs[0].updatedAt > first.updatedAt).toBe(true);
    const fresh = createLibraryStore(be, { now });
    await fresh.ready();
    expect(fresh.snapshot().songs.map((s) => s.score.title)).toEqual(['One, again']);
  });
  test('saving unchanged work is a no-op (opening a song must not move it to the top)', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Same'), C);
    const before = st.snapshot().songs[0];
    await st.saveWork('s1', score('Same'), { ...C });
    expect(st.snapshot().songs[0]).toBe(before);
  });
  test('subscribers hear every change', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    let calls = 0;
    const off = st.subscribe(() => calls++);
    await st.saveWork('s1', score('A'), C);
    off();
    await st.saveWork('s1', score('B'), C);
    expect(calls).toBe(1);
  });
  test('a deleted song is not brought back by a later autosave, and leaves its setlists', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Gone'), C);
    await st.saveWork('s2', score('Kept'), C);
    await st.putSetlist({ v: 1, id: 'l1', name: 'Set', songIds: ['s1', 's2', 's1'], createdAt: new Date(now()).toISOString(), updatedAt: new Date(now()).toISOString() });
    await st.deleteSong('s1');
    await st.saveWork('s1', score('Gone'), C);
    expect(st.snapshot().songs.map((s) => s.id)).toEqual(['s2']);
    expect(st.snapshot().setlists[0].songIds).toEqual(['s2']);
  });
  test('duplicate and rename', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Song'), C);
    const id = await st.duplicate('s1');
    expect(id).not.toBe('s1');
    expect(st.snapshot().songs.find((s) => s.id === id)!.score.title).toBe('Song (copy)');
    await st.rename('s1', '  Renamed ');
    expect(st.snapshot().songs.find((s) => s.id === 's1')!.score.title).toBe('Renamed');
    expect(await st.duplicate('nope')).toBeNull();
  });
  test('restore merges; replaceAll puts the exact earlier state back (Undo)', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Mine'), C);
    const before = st.snapshot();
    const other = createLibraryStore(memoryBackend(), { now });
    await other.ready();
    await other.saveWork('s9', score('From backup'), C);
    const r = await st.restore(buildBackup(other.snapshot().songs, [], now()));
    expect(r).toEqual({ added: 1, updated: 0 });
    expect(st.snapshot().songs).toHaveLength(2);
    expect(await st.restore('nonsense')).toHaveProperty('error');
    await st.replaceAll({ songs: before.songs, setlists: before.setlists });
    expect(st.snapshot().songs.map((s: SongRecord) => s.id)).toEqual(['s1']);
  });
  test('storage that fails: unavailable, nothing throws, work stays in memory', async () => {
    const st = createLibraryStore(failing(), { now });
    expect(await st.ready()).toEqual({ available: false });
    await expect(st.saveWork('s1', score('A'), C)).resolves.toBeUndefined();
    expect(st.snapshot().songs).toHaveLength(1);
    expect(st.snapshot().available).toBe(false);
  });
});

describe('migrateWriteSlot', () => {
  test('the single Write slot becomes a song once and carries its id from then on', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    expect(await migrateWriteSlot(st, storage)).toBeNull();
    storage.setItem('csm:write:v1', JSON.stringify({ v: 1, score: score('Old work'), cursor: C }));
    const id = await migrateWriteSlot(st, storage);
    expect(id).toMatch(/^s-/);
    expect(st.snapshot().songs.map((s) => s.score.title)).toEqual(['Old work']);
    expect(JSON.parse(data.get('csm:write:v1')!).id).toBe(id);
    expect(await migrateWriteSlot(st, storage)).toBeNull();
    expect(st.snapshot().songs).toHaveLength(1);
  });
});
