// model.ts — the Library's pure core (W4): saved songs, the song list, setlists, backup.
//
// A song is a piece of Write work in the editor's own format (EditScore + cursor), so
// nothing is lost between visits (Guitar Pro bytes would reduce bend curves). Only Write
// work joins the Library; opened files never do. Pure: no storage, no DOM (store.ts saves).

import type { Cursor, EditScore } from '../write/model';
import { isSavedWrite } from '../write/view';

export interface SongRecord {
  v: 1;
  id: string;
  score: EditScore;
  cursor: Cursor;
  createdAt: string;
  updatedAt: string;
}

export interface Setlist {
  v: 1;
  id: string;
  name: string;
  /** Songs in play order (a song may be in several setlists). */
  songIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SongRow {
  id: string;
  title: string;
  artist: string;
  /** Track names, e.g. "Guitar · Bass". */
  tracks: string;
  bars: number;
  /** "2026-12-12", the day it was last changed. */
  day: string;
}

let counter = 0;
/** A new song ('s') or setlist ('l') id: time + counter + random, never reused in a session. */
export function newId(prefix: 's' | 'l', now = Date.now(), rand: () => number = Math.random): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}-${now.toString(36)}-${counter.toString(36)}-${Math.floor(rand() * 36 ** 6).toString(36)}`;
}

const isDate = (s: unknown) => typeof s === 'string' && !Number.isNaN(Date.parse(s));

export function isSongRecord(x: unknown): x is SongRecord {
  const o = x as SongRecord;
  return Boolean(
    o && o.v === 1 && typeof o.id === 'string' && o.id.length > 0 && isDate(o.createdAt) && isDate(o.updatedAt) &&
      typeof o.score?.title === 'string' && isSavedWrite({ v: 1, score: o.score, cursor: o.cursor }),
  );
}

export function isSetlist(x: unknown): x is Setlist {
  const o = x as Setlist;
  return Boolean(
    o && o.v === 1 && typeof o.id === 'string' && o.id.length > 0 && typeof o.name === 'string' &&
      Array.isArray(o.songIds) && o.songIds.every((id) => typeof id === 'string') && isDate(o.createdAt) && isDate(o.updatedAt),
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function songRow(r: SongRecord): SongRow {
  return {
    id: r.id,
    title: r.score.title.trim() || 'Untitled',
    artist: (r.score.artist || '').trim(),
    tracks: r.score.tracks.map((t) => t.name || 'Track').join(' · '),
    bars: r.score.tracks[0]?.bars.length ?? 0,
    day: r.updatedAt.slice(0, 10),
  };
}

/** The song list: newest change first, then title A–Z; every query word in title or artist; hidden ids left out. */
export function listSongs(songs: SongRecord[], query = '', hidden: readonly string[] = []): SongRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return songs
    .filter((s) => !hidden.includes(s.id))
    .sort((a, b) => (a.updatedAt === b.updatedAt ? songRow(a).title.localeCompare(songRow(b).title) : a.updatedAt < b.updatedAt ? 1 : -1))
    .map(songRow)
    .filter((r) => {
      const hay = fold(`${r.title} ${r.artist}`);
      return words.every((w) => hay.includes(w));
    });
}

/** The setlist's songs in order; a song deleted since it was added is skipped. */
export function setlistSongs(list: Setlist, songs: SongRecord[]): SongRecord[] {
  const byId = new Map(songs.map((s) => [s.id, s]));
  return list.songIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

const stamp = (now: number) => new Date(now).toISOString();

export function addToSetlist(list: Setlist, songId: string, now = Date.now()): Setlist {
  return { ...list, songIds: [...list.songIds, songId], updatedAt: stamp(now) };
}

/** Move the song at `index` by `delta` (−1 up, +1 down); the same list when it can't move. */
export function moveInSetlist(list: Setlist, index: number, delta: number, now = Date.now()): Setlist {
  const to = index + delta;
  if (index < 0 || index >= list.songIds.length || to < 0 || to >= list.songIds.length || delta === 0) return list;
  const ids = [...list.songIds];
  const [id] = ids.splice(index, 1);
  ids.splice(to, 0, id);
  return { ...list, songIds: ids, updatedAt: stamp(now) };
}

export function removeFromSetlist(list: Setlist, index: number, now = Date.now()): Setlist {
  if (index < 0 || index >= list.songIds.length) return list;
  return { ...list, songIds: list.songIds.filter((_, i) => i !== index), updatedAt: stamp(now) };
}

// ─── backup ───────────────────────────────────────────────────────────────

const APP = 'chord-sheet-maker';

/** One file with every song and setlist. */
export function buildBackup(songs: SongRecord[], setlists: Setlist[], now = Date.now()): string {
  return JSON.stringify({ app: APP, kind: 'library', v: 1, exportedAt: stamp(now), songs, setlists });
}

/** A backup file's songs and setlists (bad records skipped), or why it can't be read. */
export function parseBackup(text: string): { songs: SongRecord[]; setlists: Setlist[] } | { error: string } {
  let o: { app?: unknown; kind?: unknown; v?: unknown; songs?: unknown; setlists?: unknown };
  try {
    o = JSON.parse(text);
  } catch {
    return { error: 'This file is not a Chord Sheet Maker library backup (it is not JSON).' };
  }
  if (!o || o.app !== APP || o.kind !== 'library') return { error: 'This file is not a Chord Sheet Maker library backup.' };
  if (o.v !== 1) return { error: 'This backup was made by a newer version of Chord Sheet Maker.' };
  const songs = Array.isArray(o.songs) ? o.songs.filter(isSongRecord) : [];
  const setlists = Array.isArray(o.setlists) ? o.setlists.filter(isSetlist) : [];
  return { songs, setlists };
}

function mergeById<T extends { id: string; updatedAt: string }>(current: T[], incoming: T[]): { items: T[]; added: number; updated: number } {
  const items = [...current];
  let added = 0;
  let updated = 0;
  for (const x of incoming) {
    const i = items.findIndex((c) => c.id === x.id);
    if (i < 0) { items.push(x); added++; } else if (x.updatedAt > items[i].updatedAt) { items[i] = x; updated++; }
  }
  return { items, added, updated };
}

/** Restore: songs and setlists merged by id, the newer copy of each kept. Counts are of songs. */
export function mergeBackup(
  current: { songs: SongRecord[]; setlists: Setlist[] },
  incoming: { songs: SongRecord[]; setlists: Setlist[] },
): { songs: SongRecord[]; setlists: Setlist[]; added: number; updated: number } {
  const s = mergeById(current.songs, incoming.songs);
  const l = mergeById(current.setlists, incoming.setlists);
  return { songs: s.items, setlists: l.items, added: s.added, updated: s.updated };
}
