// store.ts — the Library's songs and setlists, kept in memory and saved to a backend
// (IndexedDB in the app: a score can be hundreds of KB, too big for localStorage).
//
// Rules: writes go to the backend one at a time, in order; a backend that fails makes the
// Library "unavailable" but never throws at the caller (Write keeps working); a deleted
// song is forgotten, so the next autosave of the open work can't bring it back.

import type { HubRef } from '../family/familyContract';
import type { Cursor, EditScore } from '../write/model';
import { loadSaved, save } from '../write/view';
import { isSetlist, isSongRecord, newId, parseBackup, type Setlist, type SongRecord } from './model';

export interface LibraryBackend {
  load(): Promise<{ songs: SongRecord[]; setlists: Setlist[] }>;
  putSong(r: SongRecord): Promise<void>;
  deleteSong(id: string): Promise<void>;
  putSetlist(l: Setlist): Promise<void>;
  deleteSetlist(id: string): Promise<void>;
}

/** What a restore changed, so its Undo can put back exactly that (and nothing another tab or a later edit did). */
export interface RestoreUndo {
  /** The copies the restore replaced. */
  songs: SongRecord[];
  setlists: Setlist[];
  /** Records the restore added. */
  addedSongIds: string[];
  addedSetlistIds: string[];
}

export interface RestoreResult {
  added: number;
  updated: number;
  setlistsAdded: number;
  setlistsUpdated: number;
  /** Records in the file that weren't songs or setlists. */
  skipped: number;
  undo: RestoreUndo;
}

export interface LibraryState {
  songs: SongRecord[];
  setlists: Setlist[];
  /** False when storage couldn't be opened: songs live only until the page closes. */
  available: boolean;
  /** The last write failed (e.g. storage full); earlier songs are still stored. Cleared by the next good write. */
  writeFailed: boolean;
  loaded: boolean;
}

export interface LibraryStore {
  ready(): Promise<{ available: boolean }>;
  snapshot(): LibraryState;
  subscribe(fn: () => void): () => void;
  /** `hub`: the Band Maverick Pro song a new piece of work came from. A song keeps the one it has. */
  saveWork(id: string, score: EditScore, cursor: Cursor, hub?: HubRef | null): Promise<void>;
  deleteSong(id: string): Promise<void>;
  /** Later saveWork calls for `id` are ignored. */
  forget(id: string): void;
  duplicate(id: string): Promise<string | null>;
  rename(id: string, title: string): Promise<void>;
  putSetlist(l: Setlist): Promise<void>;
  deleteSetlist(id: string): Promise<void>;
  /** Merge a backup in, record by record (the newer copy of each wins). */
  restore(text: string): Promise<RestoreResult | { error: string }>;
  undoRestore(u: RestoreUndo): Promise<void>;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export function memoryBackend(): LibraryBackend {
  let songs: SongRecord[] = [];
  let setlists: Setlist[] = [];
  const put = <T extends { id: string }>(list: T[], x: T) => [...list.filter((y) => y.id !== x.id), clone(x)];
  return {
    load: async () => ({ songs: clone(songs), setlists: clone(setlists) }),
    putSong: async (r) => { songs = put(songs, r); },
    deleteSong: async (id) => { songs = songs.filter((s) => s.id !== id); },
    putSetlist: async (l) => { setlists = put(setlists, l); },
    deleteSetlist: async (id) => { setlists = setlists.filter((s) => s.id !== id); },
  };
}

/** IndexedDB: database `name`, object stores `songs` and `setlists` keyed by `id`. */
export function idbBackend(name = 'csm-library'): LibraryBackend {
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => {
    dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available.')); return; }
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('setlists')) db.createObjectStore('setlists', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB would not open.'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab.'));
    }).catch((e) => { dbp = null; throw e; });
    return dbp;
  };
  const tx = async (stores: string[], mode: IDBTransactionMode, work: (t: IDBTransaction) => void) => {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(stores, mode);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error('IndexedDB write failed.'));
      t.onabort = () => reject(t.error ?? new Error('IndexedDB write was aborted.'));
      work(t);
    });
  };
  const all = <T,>(t: IDBTransaction, store: string, out: T[]) => {
    const r = t.objectStore(store).getAll();
    r.onsuccess = () => out.push(...(r.result as T[]));
  };
  return {
    async load() {
      const songs: SongRecord[] = [];
      const setlists: Setlist[] = [];
      await tx(['songs', 'setlists'], 'readonly', (t) => { all(t, 'songs', songs); all(t, 'setlists', setlists); });
      return { songs, setlists };
    },
    putSong: (r) => tx(['songs'], 'readwrite', (t) => { t.objectStore('songs').put(r); }),
    deleteSong: (id) => tx(['songs'], 'readwrite', (t) => { t.objectStore('songs').delete(id); }),
    putSetlist: (l) => tx(['setlists'], 'readwrite', (t) => { t.objectStore('setlists').put(l); }),
    deleteSetlist: (id) => tx(['setlists'], 'readwrite', (t) => { t.objectStore('setlists').delete(id); }),
  };
}

export function createLibraryStore(backend: LibraryBackend, opts: { now?: () => number } = {}): LibraryStore {
  const now = () => new Date((opts.now ?? Date.now)()).toISOString();
  let state: LibraryState = { songs: [], setlists: [], available: true, writeFailed: false, loaded: false };
  const listeners = new Set<() => void>();
  const forgotten = new Set<string>();
  let chain: Promise<void> = Promise.resolve();
  let readyP: Promise<{ available: boolean }> | null = null;

  const set = (patch: Partial<LibraryState>) => {
    state = { ...state, ...patch };
    for (const fn of [...listeners]) fn();
  };
  /**
   * Records whose last write failed ('song:<id>' / 'list:<id>'). The warning (writeFailed) stays while any is
   * left; after each good write the failed ones are tried again from their current copy (or deleted, if gone).
   */
  const failed = new Set<string>();
  /** Run backend writes in order, one record at a time; a failure is recorded, never thrown. */
  const write = (key: string, f: () => Promise<void>) => {
    chain = chain.then(f).then(
      () => { failed.delete(key); retryFailed(key); syncFailed(); },
      () => { failed.add(key); syncFailed(); },
    );
    // Retries are queued while this write settles: the caller waits for them too.
    return chain.then(() => chain);
  };
  const syncFailed = () => { if (state.writeFailed !== failed.size > 0) set({ writeFailed: failed.size > 0 }); };
  /** After a good write, try each failed record once more (not the one that just succeeded). */
  const retryFailed = (justSaved: string) => {
    for (const key of [...failed]) {
      if (key === justSaved) continue;
      const [kind, id] = [key.slice(0, 4), key.slice(5)];
      const attempt = kind === 'song'
        ? () => { const r = state.songs.find((x) => x.id === id); return r ? backend.putSong(r) : backend.deleteSong(id); }
        : () => { const l = state.setlists.find((x) => x.id === id); return l ? backend.putSetlist(l) : backend.deleteSetlist(id); };
      chain = chain.then(attempt).then(() => { failed.delete(key); syncFailed(); }, () => { /* still failing: kept */ });
    }
  };
  /** `a` is a later time than `b` (dates compared as times, whatever their written form). */
  const later = (a: string, b: string) => Date.parse(a) > Date.parse(b);
  const putSong = (r: SongRecord) => {
    set({ songs: [...state.songs.filter((s) => s.id !== r.id), r] });
    return write(`song:${r.id}`, () => backend.putSong(r));
  };
  const putSetlist = (l: Setlist) => {
    set({ setlists: [...state.setlists.filter((s) => s.id !== l.id), l] });
    return write(`list:${l.id}`, () => backend.putSetlist(l));
  };

  return {
    ready() {
      readyP ??= backend.load().then(
        (d) => {
          // A song saved before loading finished wins over its stored copy.
          // Records that aren't songs or setlists (corrupt, or a newer version's) are left out.
          const mine = new Set(state.songs.map((s) => s.id));
          set({ songs: [...d.songs.filter((s) => isSongRecord(s) && !mine.has(s.id)), ...state.songs], setlists: d.setlists.filter(isSetlist), loaded: true });
          return { available: state.available };
        },
        () => { set({ available: false, loaded: true }); return { available: false }; },
      );
      return readyP;
    },
    snapshot: () => state,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    async saveWork(id, score, cursor, hub) {
      if (forgotten.has(id)) return;
      const old = state.songs.find((s) => s.id === id);
      if (old && JSON.stringify(old.score) === JSON.stringify(score) && (['track', 'bar', 'beat', 'string'] as const).every((k) => old.cursor[k] === cursor[k])) return;
      const t = now();
      const from = old?.hub ?? hub;
      await putSong({ v: 1, id, score: clone(score), cursor: { ...cursor }, createdAt: old?.createdAt ?? t, updatedAt: t, ...(from ? { hub: from } : {}) });
    },
    async deleteSong(id) {
      forgotten.add(id);
      set({ songs: state.songs.filter((s) => s.id !== id) });
      await write(`song:${id}`, () => backend.deleteSong(id));
      for (const l of state.setlists) {
        if (l.songIds.includes(id)) await putSetlist({ ...l, songIds: l.songIds.filter((x) => x !== id), updatedAt: now() });
      }
    },
    forget(id) { forgotten.add(id); },
    async duplicate(id) {
      const src = state.songs.find((s) => s.id === id);
      if (!src) return null;
      const t = now();
      const copy: SongRecord = { ...clone(src), id: newId('s'), createdAt: t, updatedAt: t };
      copy.score.title = `${src.score.title.trim() || 'Untitled'} (copy)`;
      await putSong(copy);
      return copy.id;
    },
    async rename(id, title) {
      const src = state.songs.find((s) => s.id === id);
      if (!src) return;
      await putSong({ ...src, score: { ...src.score, title: title.trim() || 'Untitled' }, updatedAt: now() });
    },
    putSetlist,
    async deleteSetlist(id) {
      set({ setlists: state.setlists.filter((l) => l.id !== id) });
      await write(`list:${id}`, () => backend.deleteSetlist(id));
    },
    async restore(text) {
      const parsed = parseBackup(text);
      if ('error' in parsed) return parsed;
      const undo: RestoreUndo = { songs: [], setlists: [], addedSongIds: [], addedSetlistIds: [] };
      let added = 0;
      let updated = 0;
      let setlistsAdded = 0;
      let setlistsUpdated = 0;
      for (const r of parsed.songs) {
        const old = state.songs.find((s) => s.id === r.id);
        if (old && !later(r.updatedAt, old.updatedAt)) continue;
        if (old) { undo.songs.push(old); updated++; } else { undo.addedSongIds.push(r.id); added++; }
        forgotten.delete(r.id);
        await putSong(r);
      }
      for (const l of parsed.setlists) {
        const old = state.setlists.find((x) => x.id === l.id);
        if (old && !later(l.updatedAt, old.updatedAt)) continue;
        if (old) { undo.setlists.push(old); setlistsUpdated++; } else { undo.addedSetlistIds.push(l.id); setlistsAdded++; }
        await putSetlist(l);
      }
      return { added, updated, setlistsAdded, setlistsUpdated, skipped: parsed.skipped, undo };
    },
    async undoRestore(u) {
      for (const id of u.addedSongIds) {
        set({ songs: state.songs.filter((s) => s.id !== id) });
        await write(`song:${id}`, () => backend.deleteSong(id));
      }
      for (const r of u.songs) await putSong(r);
      for (const id of u.addedSetlistIds) {
        set({ setlists: state.setlists.filter((l) => l.id !== id) });
        await write(`list:${id}`, () => backend.deleteSetlist(id));
      }
      for (const l of u.setlists) await putSetlist(l);
    },
  };
}

/**
 * Write reloads its work from `csm:write:v1`. When the song in that slot changes in the
 * Library (renamed, or a newer copy restored), the slot takes the Library's copy, so
 * opening Write doesn't save the old copy back over it. True when the slot was rewritten.
 */
export function syncWriteSlot(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined,
  songs: SongRecord[],
): boolean {
  const slot = loadSaved(storage);
  if (!slot?.id) return false;
  const song = songs.find((s) => s.id === slot.id);
  if (!song) return false;
  if (JSON.stringify(song.score) === JSON.stringify(slot.score) && JSON.stringify(song.cursor) === JSON.stringify(slot.cursor)) return false;
  save(storage, { v: 1, score: song.score, cursor: song.cursor, id: song.id });
  return true;
}

/**
 * Before the Library, Write kept one piece of work in `csm:write:v1`. That work becomes a
 * song once (the slot then carries its id); returns the new id, or null when there was none.
 */
export async function migrateWriteSlot(
  store: LibraryStore,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined,
): Promise<string | null> {
  const saved = loadSaved(storage);
  if (!saved || saved.id) return null;
  const id = newId('s');
  // The slot takes the id first (synchronously), so a Write place opening meanwhile uses it.
  save(storage, { ...saved, id });
  await store.saveWork(id, saved.score, saved.cursor);
  return id;
}
