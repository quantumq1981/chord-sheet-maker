// model.ts — the Library's pure core (W4): saved songs, the song list, setlists, backup.
//
// A song is a piece of Write work in the editor's own format (EditScore + cursor), so
// nothing is lost between visits (Guitar Pro bytes would reduce bend curves). Only Write
// work joins the Library; opened files never do. Pure: no storage, no DOM (store.ts saves).

import type { HubRef } from '../family/familyContract';
import type { Cursor, EditScore } from '../write/model';
import { isSavedWrite } from '../write/view';

export interface SongRecord {
  v: 1;
  id: string;
  score: EditScore;
  cursor: Cursor;
  createdAt: string;
  updatedAt: string;
  /** The Band Maverick Pro song it was opened from, so Save to Band Maverick Pro still knows it later. Read with `readHubRef`. */
  hub?: HubRef;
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
      typeof o.score?.title === 'string' && (o.score.artist === undefined || typeof o.score.artist === 'string') &&
      (['track', 'bar', 'beat', 'string'] as const).every((k) => Number.isInteger(o.cursor?.[k])) &&
      isSavedWrite({ v: 1, score: o.score, cursor: o.cursor }),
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

/** Any date `Date.parse` reads, as an ISO string (so records sort and compare by time, not by how a date was written). */
const iso = (d: string) => new Date(Date.parse(d)).toISOString();

/**
 * A backup file's songs and setlists, or why it can't be read. Records that aren't songs or
 * setlists are left out and counted in `skipped`; dates are rewritten as ISO strings.
 */
export function parseBackup(text: string): { songs: SongRecord[]; setlists: Setlist[]; skipped: number } | { error: string } {
  let o: { app?: unknown; kind?: unknown; v?: unknown; songs?: unknown; setlists?: unknown };
  try {
    o = JSON.parse(text);
  } catch {
    return { error: 'This file is not a Chord Sheet Maker library backup (it is not JSON).' };
  }
  if (!o || o.app !== APP || o.kind !== 'library') return { error: 'This file is not a Chord Sheet Maker library backup.' };
  if (o.v !== 1) return { error: 'This backup was made by a newer version of Chord Sheet Maker.' };
  const rawSongs: unknown[] = Array.isArray(o.songs) ? o.songs : [];
  const rawSets: unknown[] = Array.isArray(o.setlists) ? o.setlists : [];
  const songs = rawSongs.filter(isSongRecord).map((r) => ({ ...r, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt) }));
  const setlists = rawSets.filter(isSetlist).map((l) => ({ ...l, createdAt: iso(l.createdAt), updatedAt: iso(l.updatedAt) }));
  return { songs, setlists, skipped: rawSongs.length - songs.length + rawSets.length - setlists.length };
}
