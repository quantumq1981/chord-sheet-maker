// store.ts — the Library's songs and setlists, kept in memory and saved to a backend
// (IndexedDB in the app: a score can be hundreds of KB, too big for localStorage).
//
// Rules: writes go to the backend one at a time, in order; a backend that fails makes the
// Library "unavailable" but never throws at the caller (Write keeps working); a deleted
// song is forgotten, so the next autosave of the open work can't bring it back.

import type { Cursor, EditScore } from '../write/model';
import { loadSaved, save } from '../write/view';
import { mergeBackup, newId, parseBackup, type Setlist, type SongRecord } from './model';

export interface LibraryBackend {
  load(): Promise<{ songs: SongRecord[]; setlists: Setlist[] }>;
  putSong(r: SongRecord): Promise<void>;
  deleteSong(id: string): Promise<void>;
  putSetlist(l: Setlist): Promise<void>;
  deleteSetlist(id: string): Promise<void>;
  replaceAll(songs: SongRecord[], setlists: Setlist[]): Promise<void>;
}

export interface LibraryState {
  songs: SongRecord[];
  setlists: Setlist[];
  /** False when storage failed: songs live only until the page closes. */
  available: boolean;
  loaded: boolean;
}

export interface LibraryStore {
  ready(): Promise<{ available: boolean }>;
  snapshot(): LibraryState;
  subscribe(fn: () => void): () => void;
  saveWork(id: string, score: EditScore, cursor: Cursor): Promise<void>;
  deleteSong(id: string): Promise<void>;
  /** Later saveWork calls for `id` are ignored. */
  forget(id: string): void;
  duplicate(id: string): Promise<string | null>;
  rename(id: string, title: string): Promise<void>;
  putSetlist(l: Setlist): Promise<void>;
  deleteSetlist(id: string): Promise<void>;
  restore(text: string): Promise<{ added: number; updated: number } | { error: string }>;
  replaceAll(s: { songs: SongRecord[]; setlists: Setlist[] }): Promise<void>;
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
    replaceAll: async (s, l) => { songs = clone(s); setlists = clone(l); },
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
    replaceAll: (songs, setlists) => tx(['songs', 'setlists'], 'readwrite', (t) => {
      const s = t.objectStore('songs');
      const l = t.objectStore('setlists');
      s.clear();
      l.clear();
      for (const r of songs) s.put(r);
      for (const x of setlists) l.put(x);
    }),
  };
}

export function createLibraryStore(backend: LibraryBackend, opts: { now?: () => number } = {}): LibraryStore {
  const now = () => new Date((opts.now ?? Date.now)()).toISOString();
  let state: LibraryState = { songs: [], setlists: [], available: true, loaded: false };
  const listeners = new Set<() => void>();
  const forgotten = new Set<string>();
  let chain: Promise<void> = Promise.resolve();
  let readyP: Promise<{ available: boolean }> | null = null;

  const set = (patch: Partial<LibraryState>) => {
    state = { ...state, ...patch };
    for (const fn of [...listeners]) fn();
  };
  /** Run backend writes in order; a failure marks the Library unavailable instead of throwing. */
  const write = (f: () => Promise<void>) => {
    chain = chain.then(f).catch(() => { if (state.available) set({ available: false }); });
    return chain;
  };
  const putSong = (r: SongRecord) => {
    set({ songs: [...state.songs.filter((s) => s.id !== r.id), r] });
    return write(() => backend.putSong(r));
  };
  const putSetlist = (l: Setlist) => {
    set({ setlists: [...state.setlists.filter((s) => s.id !== l.id), l] });
    return write(() => backend.putSetlist(l));
  };

  return {
    ready() {
      readyP ??= backend.load().then(
        (d) => {
          // A song saved before loading finished wins over its stored copy.
          const mine = new Set(state.songs.map((s) => s.id));
          set({ songs: [...d.songs.filter((s) => !mine.has(s.id)), ...state.songs], setlists: d.setlists, loaded: true });
          return { available: state.available };
        },
        () => { set({ available: false, loaded: true }); return { available: false }; },
      );
      return readyP;
    },
    snapshot: () => state,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    async saveWork(id, score, cursor) {
      if (forgotten.has(id)) return;
      const old = state.songs.find((s) => s.id === id);
      if (old && JSON.stringify(old.score) === JSON.stringify(score) && (['track', 'bar', 'beat', 'string'] as const).every((k) => old.cursor[k] === cursor[k])) return;
      const t = now();
      await putSong({ v: 1, id, score: clone(score), cursor: { ...cursor }, createdAt: old?.createdAt ?? t, updatedAt: t });
    },
    async deleteSong(id) {
      forgotten.add(id);
      set({ songs: state.songs.filter((s) => s.id !== id) });
      await write(() => backend.deleteSong(id));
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
      await write(() => backend.deleteSetlist(id));
    },
    async restore(text) {
      const parsed = parseBackup(text);
      if ('error' in parsed) return parsed;
      const m = mergeBackup({ songs: state.songs, setlists: state.setlists }, parsed);
      for (const s of parsed.songs) forgotten.delete(s.id);
      set({ songs: m.songs, setlists: m.setlists });
      await write(() => backend.replaceAll(m.songs, m.setlists));
      return { added: m.added, updated: m.updated };
    },
    async replaceAll({ songs, setlists }) {
      set({ songs, setlists });
      await write(() => backend.replaceAll(songs, setlists));
    },
  };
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
