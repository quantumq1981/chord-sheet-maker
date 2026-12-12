// LibraryPlace.tsx — the Library place (W4): saved songs and setlists.
//
// Every piece of Write work is a song (it saves itself while you edit); opened files are
// not. Songs: search, open in Write or Chart, duplicate, rename, add to a setlist, delete.
// Setlists: new, rename, order, remove, delete, Play set (Chart with Previous / Next).
// Deletes hide at once and are committed when their Undo toast ends. Pure logic: model.ts.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Icon from '../shell/Icon';
import { addToSetlist, buildBackup, listSongs, moveInSetlist, newId, removeFromSetlist, setlistSongs, type Setlist } from './model';
import type { LibraryStore, RestoreResult } from './store';

interface Props {
  store: LibraryStore;
  /** The song open in Write (it can't be deleted from here while it is open). */
  openSongId: string | null;
  onOpenWrite: (songId: string) => void;
  onOpenChart: (songId: string) => void;
  onPlaySet: (setlistId: string) => void;
}

interface Toast {
  text: string;
  error?: boolean;
  undo?: () => void;
  /** Runs when the toast ends without Undo (a delete is committed then). */
  commit?: () => void;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Restored: 1 new song, 0 songs updated, 1 new setlist. 2 records couldn't be read and were skipped." */
function restoreSummary(r: RestoreResult): string {
  const parts = [plural(r.added, 'new song'), `${plural(r.updated, 'song')} updated`];
  if (r.setlistsAdded) parts.push(plural(r.setlistsAdded, 'new setlist'));
  if (r.setlistsUpdated) parts.push(`${plural(r.setlistsUpdated, 'setlist')} updated`);
  let s = `Restored: ${parts.join(', ')}.`;
  if (r.skipped) s += ` ${plural(r.skipped, 'record')} couldn't be read and ${r.skipped === 1 ? 'was' : 'were'} skipped.`;
  return s;
}

export default function LibraryPlace({ store, openSongId, onOpenWrite, onOpenChart, onPlaySet }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const [tab, setTab] = useState<'songs' | 'setlists'>('songs');
  const [query, setQuery] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [openList, setOpenList] = useState<string | null>(null);
  const [toast, setToastState] = useState<Toast | null>(null);
  const toastRef = useRef<Toast | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Show a toast; the one it replaces is committed. */
  const setToast = useCallback((t: Toast | null) => {
    toastRef.current?.commit?.();
    toastRef.current = t;
    setToastState(t);
  }, []);
  const endToast = useCallback((undo: boolean) => {
    const t = toastRef.current;
    toastRef.current = null;
    setToastState(null);
    if (undo) t?.undo?.(); else t?.commit?.();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => endToast(false), toast.undo ? 12000 : toast.error ? 6000 : 8000);
    return () => window.clearTimeout(id);
  }, [toast, endToast]);
  // Leaving the Library commits what is waiting.
  useEffect(() => () => { toastRef.current?.commit?.(); toastRef.current = null; }, []);

  const rows = useMemo(() => listSongs(state.songs, query, hidden), [state.songs, query, hidden]);
  const setlists = useMemo(
    () => [...state.setlists].filter((l) => !hidden.includes(l.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [state.setlists, hidden],
  );

  const deleteSong = (id: string, title: string) => {
    setMenu(null);
    setHidden((h) => [...h, id]);
    setToast({
      text: `Deleted “${title}”.`,
      undo: () => setHidden((h) => h.filter((x) => x !== id)),
      commit: () => { void store.deleteSong(id).then(() => setHidden((h) => h.filter((x) => x !== id))); },
    });
  };
  const duplicate = async (id: string) => {
    setMenu(null);
    const copy = await store.duplicate(id);
    if (copy) setToast({ text: 'Duplicated.' });
  };
  const commitRename = () => {
    if (!renaming) return;
    void store.rename(renaming.id, renaming.text);
    setRenaming(null);
    setMenu(null);
  };
  const addTo = async (songId: string, listId: string) => {
    setMenu(null);
    const now = new Date().toISOString();
    if (listId === '__new') {
      const l: Setlist = { v: 1, id: newId('l'), name: `Setlist ${state.setlists.length + 1}`, songIds: [songId], createdAt: now, updatedAt: now };
      await store.putSetlist(l);
      setToast({ text: `Added to “${l.name}”.` });
      return;
    }
    const l = state.setlists.find((x) => x.id === listId);
    if (!l) return;
    await store.putSetlist(addToSetlist(l, songId));
    setToast({ text: `Added to “${l.name}”.` });
  };
  const newSetlist = async () => {
    const now = new Date().toISOString();
    const l: Setlist = { v: 1, id: newId('l'), name: `Setlist ${state.setlists.length + 1}`, songIds: [], createdAt: now, updatedAt: now };
    await store.putSetlist(l);
    setOpenList(l.id);
  };
  const deleteSetlist = (l: Setlist) => {
    setOpenList(null);
    setHidden((h) => [...h, l.id]);
    setToast({
      text: `Deleted the setlist “${l.name}”.`,
      undo: () => setHidden((h) => h.filter((x) => x !== l.id)),
      commit: () => { void store.deleteSetlist(l.id).then(() => setHidden((h) => h.filter((x) => x !== l.id))); },
    });
  };

  const backUp = () => {
    const snap = store.snapshot();
    const blob = new Blob([buildBackup(snap.songs, snap.setlists)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chord-sheet-maker-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setToast({ text: `Backed up ${plural(snap.songs.length, 'song')} and ${plural(snap.setlists.length, 'setlist')}.` });
  };
  const restore = async (file: File) => {
    endToast(false); // a delete waiting on its toast is committed first
    const r = await store.restore(await file.text());
    if ('error' in r) { setToast({ text: r.error, error: true }); return; }
    setToast({
      text: restoreSummary(r),
      undo: () => { void store.undoRestore(r.undo); },
    });
  };
  /** Leaving for Write or Chart: what waits on a toast is committed first, so the set and the song are current. */
  const leave = (go: () => void) => { endToast(false); go(); };

  const list = openList ? state.setlists.find((l) => l.id === openList) ?? null : null;
  const listSongsHere = list ? setlistSongs(list, state.songs.filter((s) => !hidden.includes(s.id))) : [];

  return (
    <section className="library-place" aria-labelledby="library-title">
      <h1 id="library-title" className="open-place__title">Library</h1>
      {!state.available ? (
        <p className="library-warn" role="alert">
          This browser won't keep songs (private browsing, or storage is blocked). They stay until the page closes: back up to keep them.
        </p>
      ) : state.writeFailed && (
        <p className="library-warn" role="alert">
          The last change couldn't be saved (storage may be full). Songs saved before it are kept; back up to be safe.
        </p>
      )}
      <div className="library-tabs" role="tablist" aria-label="Library">
        {(['songs', 'setlists'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className="library-tab" onClick={() => { setTab(t); setOpenList(null); }}>
            {t === 'songs' ? `Songs (${state.songs.filter((x) => !hidden.includes(x.id)).length})` : 'Setlists'}
          </button>
        ))}
      </div>

      {tab === 'songs' && (
        <div role="tabpanel" aria-label="Songs">
          <input className="library-search" type="search" placeholder="Find a song or artist" aria-label="Find a song"
            value={query} onChange={(e) => setQuery(e.target.value)} />
          {!state.songs.length && state.loaded && (
            <p className="setting-hint">Songs you write or edit in Write appear here. They save themselves as you work.</p>
          )}
          {state.songs.length > 0 && !rows.length && <p className="setting-hint">No song matches “{query}”.</p>}
          <ul className="library-list">
            {rows.map((r) => {
              const isOpen = r.id === openSongId;
              return (
                <li key={r.id} className="library-row">
                  {renaming?.id === r.id ? (
                    <input className="library-rename" aria-label="Song title" autoFocus value={renaming.text}
                      onChange={(e) => setRenaming({ id: r.id, text: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(null); }}
                      onBlur={commitRename} />
                  ) : (
                    <button type="button" className="library-row__open" onClick={() => leave(() => onOpenWrite(r.id))}>
                      <span className="library-row__title">{r.title}{isOpen && <span className="library-badge">open in Write</span>}</span>
                      <span className="library-row__meta">{[r.artist, r.tracks, plural(r.bars, 'bar'), r.day].filter(Boolean).join(' · ')}</span>
                    </button>
                  )}
                  <button type="button" className="icon-btn" aria-label={`More for ${r.title}`} aria-expanded={menu === r.id}
                    onClick={() => setMenu(menu === r.id ? null : r.id)}>⋯</button>
                  {menu === r.id && (
                    <div className="library-menu" role="group" aria-label={`Actions for ${r.title}`}>
                      <button type="button" className="btn-quiet" onClick={() => { setMenu(null); leave(() => onOpenChart(r.id)); }}>Open in Chart</button>
                      <button type="button" className="btn-quiet" onClick={() => void duplicate(r.id)}>Duplicate</button>
                      <button type="button" className="btn-quiet" onClick={() => setRenaming({ id: r.id, text: r.title })}>Rename</button>
                      <label className="library-add">
                        <span>Add to setlist</span>
                        <select aria-label={`Add ${r.title} to a setlist`} value="" onChange={(e) => { if (e.target.value) void addTo(r.id, e.target.value); }}>
                          <option value="">Choose…</option>
                          {setlists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          <option value="__new">New setlist</option>
                        </select>
                      </label>
                      <button type="button" className="btn-quiet library-danger" disabled={isOpen}
                        title={isOpen ? 'This song is open in Write: start or open another one first' : undefined}
                        onClick={() => deleteSong(r.id, r.title)}>Delete</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {tab === 'setlists' && !list && (
        <div role="tabpanel" aria-label="Setlists">
          <button type="button" className="btn-primary" onClick={() => void newSetlist()}>New setlist</button>
          {!setlists.length && <p className="setting-hint">A setlist puts songs in order for a rehearsal or a gig, and plays them through in Chart.</p>}
          <ul className="library-list">
            {setlists.map((l) => (
              <li key={l.id} className="library-row">
                <button type="button" className="library-row__open" onClick={() => setOpenList(l.id)}>
                  <span className="library-row__title">{l.name}</span>
                  <span className="library-row__meta">{plural(setlistSongs(l, state.songs).length, 'song')}</span>
                </button>
                <button type="button" className="btn-quiet" disabled={!setlistSongs(l, state.songs).length} onClick={() => leave(() => onPlaySet(l.id))}>Play set</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'setlists' && list && (
        <div role="tabpanel" aria-label={`Setlist ${list.name}`}>
          <div className="library-setlist-head">
            <button type="button" className="btn-quiet" onClick={() => setOpenList(null)}>← Setlists</button>
            <input className="library-rename" aria-label="Setlist name" defaultValue={list.name} key={list.id}
              onBlur={(e) => { const name = e.target.value.trim() || list.name; if (name !== list.name) void store.putSetlist({ ...list, name, updatedAt: new Date().toISOString() }); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </div>
          {!listSongsHere.length && <p className="setting-hint">No songs yet: in Songs, use ⋯ → Add to setlist.</p>}
          <ol className="library-list library-list--set">
            {list.songIds.map((id, i) => {
              const s = listSongsHere.find((x) => x.id === id);
              if (!s) return null;
              const title = s.score.title.trim() || 'Untitled';
              return (
                <li key={`${id}-${i}`} className="library-row">
                  <span className="library-row__title library-row__plain">{title}</span>
                  <button type="button" className="icon-btn" aria-label={`Move ${title} up`} disabled={i === 0}
                    onClick={() => void store.putSetlist(moveInSetlist(list, i, -1))}>▲</button>
                  <button type="button" className="icon-btn" aria-label={`Move ${title} down`} disabled={i === list.songIds.length - 1}
                    onClick={() => void store.putSetlist(moveInSetlist(list, i, 1))}>▼</button>
                  <button type="button" className="icon-btn" aria-label={`Remove ${title} from the setlist`}
                    onClick={() => void store.putSetlist(removeFromSetlist(list, i))}><Icon name="close" size={16} /></button>
                </li>
              );
            })}
          </ol>
          <div className="library-actions">
            <button type="button" className="btn-primary" disabled={!listSongsHere.length} onClick={() => leave(() => onPlaySet(list.id))}>Play set</button>
            <button type="button" className="btn-quiet library-danger" onClick={() => deleteSetlist(list)}>Delete setlist</button>
          </div>
        </div>
      )}

      <div className="library-backup">
        <button type="button" className="btn-quiet" onClick={backUp} disabled={!state.songs.length && !state.setlists.length}>Back up</button>
        <button type="button" className="btn-quiet" onClick={() => fileRef.current?.click()}>Restore</button>
        <input ref={fileRef} type="file" hidden aria-label="Restore a library backup"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
        <p className="setting-hint">A backup is one file with every song and setlist. Phones can clear a site's storage after weeks unused, so keep one.</p>
      </div>

      {toast && (
        <p role="status" className={`status-line library-toast${toast.error ? ' error' : ''}`}>
          {toast.text}
          {toast.undo && <button type="button" className="btn-quiet" onClick={() => endToast(true)}>Undo</button>}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => endToast(false)}><Icon name="close" size={16} /></button>
        </p>
      )}
    </section>
  );
}
