// W4 Library: the store over a backend (memory here; IndexedDB in the app).
import { describe, expect, test } from 'vitest';
import { createLibraryStore, memoryBackend, migrateWriteSlot, syncWriteSlot, type LibraryBackend } from '../store';
import { buildBackup, type SongRecord } from '../model';
import { blankScore } from '../../write/templates';

const C = { track: 0, bar: 0, beat: 0, string: 0 };
const score = (title: string) => ({ ...blankScore('guitar'), title });
let t = Date.parse('2026-12-12T10:00:00Z');
const now = () => (t += 1000);

function failing(): LibraryBackend {
  const no = () => Promise.reject(new Error('blocked'));
  return { load: no, putSong: no, deleteSong: no, putSetlist: no, deleteSetlist: no };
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
  test('a song remembers the Band Maverick Pro song it came from: through edits, a rename, a copy and a backup', async () => {
    const hub = { app: 'bandleaderhq' as const, bandId: 'b1', songId: 's9' };
    const be = memoryBackend();
    const st = createLibraryStore(be, { now });
    await st.ready();
    await st.saveWork('s1', score('Peg'), C, hub);
    await st.saveWork('s1', score('Peg'), { ...C, bar: 1 });
    await st.rename('s1', 'Peg (live)');
    const copy = (await st.duplicate('s1'))!;
    expect(st.snapshot().songs.map((s) => s.hub)).toEqual([hub, hub]);
    const other = createLibraryStore(memoryBackend(), { now });
    await other.ready();
    await other.restore(buildBackup(st.snapshot().songs, []));
    expect(other.snapshot().songs.find((s) => s.id === copy)?.hub).toEqual(hub);
    await st.saveWork('s2', score('Mine'), C);
    expect('hub' in st.snapshot().songs.find((s) => s.id === 's2')!).toBe(false);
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
  test('restore merges record by record; Undo reverts only what it touched', async () => {
    const be = memoryBackend();
    const st = createLibraryStore(be, { now });
    await st.ready();
    await st.saveWork('s1', score('Mine'), C);
    await st.saveWork('s2', score('Old copy'), C);
    const other = createLibraryStore(memoryBackend(), { now });
    await other.ready();
    await other.saveWork('s9', score('From backup'), C);
    await other.saveWork('s2', score('Newer copy'), C);
    // Another tab saved a song this tab has never loaded.
    const t2 = createLibraryStore(be, { now });
    await t2.ready();
    await t2.saveWork('s5', score('Other tab'), C);
    const r = await st.restore(buildBackup(other.snapshot().songs, [], now()));
    if ('error' in r) throw new Error(r.error);
    expect([r.added, r.updated, r.setlistsAdded, r.setlistsUpdated, r.skipped]).toEqual([1, 1, 0, 0, 0]);
    expect((await be.load()).songs.map((s: SongRecord) => s.id).sort()).toEqual(['s1', 's2', 's5', 's9']);
    await st.rename('s1', 'Renamed after restore');
    await st.undoRestore(r.undo);
    const after = (await be.load()).songs;
    expect(after.map((s: SongRecord) => s.id).sort()).toEqual(['s1', 's2', 's5']);
    expect(after.find((s) => s.id === 's2')!.score.title).toBe('Old copy');
    expect(after.find((s) => s.id === 's1')!.score.title).toBe('Renamed after restore');
    expect(st.snapshot().songs.map((s) => s.id).sort()).toEqual(['s1', 's2']);
    expect(await st.restore('nonsense')).toHaveProperty('error');
  });
  test('restore reports skipped records and setlist changes', async () => {
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Mine'), C);
    const mine = st.snapshot().songs[0];
    const stamp = new Date(now()).toISOString();
    const text = JSON.stringify({
      app: 'chord-sheet-maker', kind: 'library', v: 1, exportedAt: stamp,
      songs: [mine, { id: 'broken' }],
      setlists: [{ v: 1, id: 'l1', name: 'Set', songIds: ['s1'], createdAt: stamp, updatedAt: stamp }, 7],
    });
    const r = await st.restore(text);
    if ('error' in r) throw new Error(r.error);
    expect([r.added, r.updated, r.setlistsAdded, r.setlistsUpdated, r.skipped]).toEqual([0, 0, 1, 0, 2]);
  });
  test('restore decides "newer" by time, not by how the date is written', async () => {
    const st = createLibraryStore(memoryBackend(), { now: () => Date.parse('2026-12-12T10:00:00.000Z') });
    await st.ready();
    await st.saveWork('s1', score('Local'), C);
    const local = st.snapshot().songs[0];
    // A hand-edited backup: an OLDER time written in a form that sorts after the ISO string as text.
    const older = { ...local, score: { ...local.score, title: 'Older' }, updatedAt: 'Wed Dec 09 2026 10:00:00 GMT+0000' };
    const r1 = await st.restore(JSON.stringify({ app: 'chord-sheet-maker', kind: 'library', v: 1, songs: [older], setlists: [] }));
    expect(r1).toMatchObject({ updated: 0 });
    expect(st.snapshot().songs[0].score.title).toBe('Local');
    // A NEWER time that sorts before the ISO string as text.
    const newer = { ...local, score: { ...local.score, title: 'Newer' }, updatedAt: 'Dec 13 2026 10:00:00 GMT+0000' };
    const r2 = await st.restore(JSON.stringify({ app: 'chord-sheet-maker', kind: 'library', v: 1, songs: [newer], setlists: [] }));
    expect(r2).toMatchObject({ updated: 1 });
    expect(st.snapshot().songs[0].score.title).toBe('Newer');
  });
  test('one failed write is reported, not fatal: the next good write clears it', async () => {
    const be = memoryBackend();
    let failNext = false;
    const flaky: LibraryBackend = { ...be, putSong: (r) => (failNext ? ((failNext = false), Promise.reject(new Error('quota'))) : be.putSong(r)) };
    const st = createLibraryStore(flaky, { now });
    await st.ready();
    failNext = true;
    await st.saveWork('s1', score('A'), C);
    expect(st.snapshot()).toMatchObject({ available: true, writeFailed: true });
    await st.saveWork('s1', score('B'), C);
    expect(st.snapshot()).toMatchObject({ available: true, writeFailed: false });
    expect((await be.load()).songs[0].score.title).toBe('B');
  });
  test('a failed song save keeps the warning until that song is saved, even when other writes succeed', async () => {
    const be = memoryBackend();
    let blockS1 = true;
    const picky: LibraryBackend = { ...be, putSong: (r) => (blockS1 && r.id === 's1' ? Promise.reject(new Error('quota')) : be.putSong(r)) };
    const st = createLibraryStore(picky, { now });
    await st.ready();
    await st.saveWork('s1', score('Unsaved'), C);
    expect(st.snapshot().writeFailed).toBe(true);
    // Other records save fine, but s1 still isn't stored: the warning stays.
    await st.saveWork('s2', score('Fine'), C);
    await st.putSetlist({ v: 1, id: 'l1', name: 'Set', songIds: [], createdAt: new Date(now()).toISOString(), updatedAt: new Date(now()).toISOString() });
    expect(st.snapshot().writeFailed).toBe(true);
    expect((await be.load()).songs.map((s) => s.id)).toEqual(['s2']);
    // Once storage takes s1 again, the next write retries it and the warning goes.
    blockS1 = false;
    await st.saveWork('s2', score('Fine again'), C);
    expect((await be.load()).songs.map((s) => s.id).sort()).toEqual(['s1', 's2']);
    expect(st.snapshot().writeFailed).toBe(false);
  });
  test('deleting the song whose save failed clears the warning', async () => {
    const be = memoryBackend();
    const picky: LibraryBackend = { ...be, putSong: (r) => (r.id === 's1' ? Promise.reject(new Error('quota')) : be.putSong(r)) };
    const st = createLibraryStore(picky, { now });
    await st.ready();
    await st.saveWork('s1', score('Unsaved'), C);
    expect(st.snapshot().writeFailed).toBe(true);
    await st.deleteSong('s1');
    expect(st.snapshot().writeFailed).toBe(false);
  });
  test('records that are not songs or setlists are left out when loading', async () => {
    const be = memoryBackend();
    const good = createLibraryStore(be, { now });
    await good.ready();
    await good.saveWork('s1', score('Fine'), C);
    await be.putSong({ id: 'bad', v: 2 } as unknown as SongRecord);
    await be.putSetlist({ id: 'l-bad' } as never);
    const st = createLibraryStore(be, { now });
    await st.ready();
    expect(st.snapshot().songs.map((s) => s.id)).toEqual(['s1']);
    expect(st.snapshot().setlists).toEqual([]);
  });
  test('storage that fails: unavailable, nothing throws, work stays in memory', async () => {
    const st = createLibraryStore(failing(), { now });
    expect(await st.ready()).toEqual({ available: false });
    await expect(st.saveWork('s1', score('A'), C)).resolves.toBeUndefined();
    expect(st.snapshot().songs).toHaveLength(1);
    expect(st.snapshot().available).toBe(false);
    expect(st.snapshot().writeFailed).toBe(true);
  });
});

describe('syncWriteSlot', () => {
  test('a rename or restore of the song open in Write reaches Write\'s slot; other songs and equal copies leave it', async () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const st = createLibraryStore(memoryBackend(), { now });
    await st.ready();
    await st.saveWork('s1', score('Foo'), { ...C, bar: 1 });
    storage.setItem('csm:write:v1', JSON.stringify({ v: 1, score: score('Foo'), cursor: { ...C, bar: 1 }, id: 's1' }));
    expect(syncWriteSlot(storage, st.snapshot().songs)).toBe(false);
    await st.rename('s1', 'Bar');
    await st.saveWork('s2', score('Other'), C);
    expect(syncWriteSlot(storage, st.snapshot().songs)).toBe(true);
    const slot = JSON.parse(data.get('csm:write:v1')!);
    expect([slot.id, slot.score.title, slot.cursor.bar]).toEqual(['s1', 'Bar', 1]);
    storage.setItem('csm:write:v1', JSON.stringify({ v: 1, score: score('No id'), cursor: C }));
    expect(syncWriteSlot(storage, st.snapshot().songs)).toBe(false);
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
