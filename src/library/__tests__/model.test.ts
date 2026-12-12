// W4 Library: the pure model (records, the song list, setlists, backup).
import { describe, expect, test } from 'vitest';
import {
  addToSetlist, buildBackup, isSetlist, isSongRecord, listSongs, mergeBackup, moveInSetlist, newId,
  parseBackup, removeFromSetlist, setlistSongs, songRow, type Setlist, type SongRecord,
} from '../model';
import { blankScore } from '../../write/templates';

const at = (d: string) => `2026-12-${d}T10:00:00.000Z`;
function song(id: string, title: string, updated: string, artist = ''): SongRecord {
  const score = { ...blankScore('guitar'), title, artist };
  return { v: 1, id, score, cursor: { track: 0, bar: 0, beat: 0, string: 0 }, createdAt: at('01'), updatedAt: at(updated) };
}
const list = (ids: string[]): Setlist => ({ v: 1, id: 'l1', name: 'Friday', songIds: ids, createdAt: at('01'), updatedAt: at('01') });

describe('records', () => {
  test('newId is prefixed and unique', () => {
    const a = newId('s', 1, () => 0.1);
    expect(a).toMatch(/^s-/);
    expect(newId('s', 1, () => 0.2)).not.toBe(a);
    expect(newId('l')).toMatch(/^l-/);
  });
  test('isSongRecord / isSetlist accept good records and refuse broken ones', () => {
    expect(isSongRecord(song('s1', 'A', '02'))).toBe(true);
    expect(isSongRecord({ ...song('s1', 'A', '02'), id: '' })).toBe(false);
    expect(isSongRecord({ ...song('s1', 'A', '02'), score: { title: 'x', tracks: [] } })).toBe(false);
    expect(isSongRecord(null)).toBe(false);
    expect(isSetlist(list(['s1']))).toBe(true);
    expect(isSetlist({ ...list(['s1']), songIds: [1] })).toBe(false);
  });
  test('songRow: title, artist, track names, bars, day', () => {
    const r = songRow(song('s1', 'Peg', '05', 'Steely Dan'));
    expect(r).toMatchObject({ id: 's1', title: 'Peg', artist: 'Steely Dan', day: '2026-12-05' });
    expect(r.tracks).toBe('Guitar');
    expect(r.bars).toBeGreaterThan(0);
    expect(songRow(song('s2', '  ', '05')).title).toBe('Untitled');
  });
});

describe('listSongs', () => {
  const songs = [song('s1', 'Blue Sky', '02', 'Allman Brothers'), song('s2', 'Peg', '05', 'Steely Dan'), song('s3', 'Aja', '05', 'Steely Dan')];
  test('newest first, then title A–Z', () => {
    expect(listSongs(songs).map((r) => r.id)).toEqual(['s3', 's2', 's1']);
  });
  test('every query word in title or artist, accent- and case-insensitive', () => {
    expect(listSongs(songs, 'steely').map((r) => r.id)).toEqual(['s3', 's2']);
    expect(listSongs(songs, 'DAN peg').map((r) => r.id)).toEqual(['s2']);
    expect(listSongs([song('s9', 'Café', '01')], 'cafe').map((r) => r.id)).toEqual(['s9']);
    expect(listSongs(songs, 'nothing')).toEqual([]);
  });
  test('hidden songs are left out (a delete waiting for its Undo)', () => {
    expect(listSongs(songs, '', ['s2']).map((r) => r.id)).toEqual(['s3', 's1']);
  });
});

describe('setlists', () => {
  const songs = [song('s1', 'A', '01'), song('s2', 'B', '01'), song('s3', 'C', '01')];
  test('setlistSongs keeps the order and skips songs that are gone', () => {
    expect(setlistSongs(list(['s3', 'gone', 's1']), songs).map((s) => s.id)).toEqual(['s3', 's1']);
  });
  test('add, move, remove never mutate and stay in bounds', () => {
    const l = list(['s1', 's2']);
    const added = addToSetlist(l, 's3', Date.parse(at('09')));
    expect(added.songIds).toEqual(['s1', 's2', 's3']);
    expect(added.updatedAt).toBe(at('09'));
    expect(l.songIds).toEqual(['s1', 's2']);
    expect(moveInSetlist(added, 2, -1).songIds).toEqual(['s1', 's3', 's2']);
    expect(moveInSetlist(added, 0, -1)).toBe(added);
    expect(moveInSetlist(added, 2, 1)).toBe(added);
    expect(removeFromSetlist(added, 0, Date.parse(at('09'))).songIds).toEqual(['s2', 's3']);
    expect(removeFromSetlist(added, 7)).toBe(added);
  });
});

describe('backup', () => {
  const songs = [song('s1', 'A', '02'), song('s2', 'B', '03')];
  const sets = [list(['s2', 's1'])];
  test('round trip', () => {
    const text = buildBackup(songs, sets, Date.parse(at('10')));
    const back = parseBackup(text);
    expect(back).toEqual({ songs, setlists: sets });
    expect(JSON.parse(text)).toMatchObject({ app: 'chord-sheet-maker', kind: 'library', v: 1, exportedAt: at('10') });
  });
  test('a foreign or broken file is refused with a sentence; a bad record is skipped', () => {
    expect(parseBackup('not json')).toHaveProperty('error');
    expect(parseBackup(JSON.stringify({ app: 'chord-sheet-maker-pro', data: {} }))).toHaveProperty('error');
    expect(parseBackup(JSON.stringify({ app: 'chord-sheet-maker', kind: 'library', v: 2, songs: [], setlists: [] }))).toHaveProperty('error');
    const mixed = JSON.stringify({ app: 'chord-sheet-maker', kind: 'library', v: 1, songs: [songs[0], { id: 'x' }], setlists: [sets[0], 5] });
    expect(parseBackup(mixed)).toEqual({ songs: [songs[0]], setlists: [sets[0]] });
  });
  test('merge by id: new ones added, a newer copy replaces, an older copy is ignored', () => {
    const older = { ...song('s1', 'A old', '01') };
    const newer = { ...song('s2', 'B new', '09') };
    const fresh = song('s7', 'G', '04');
    const r = mergeBackup({ songs, setlists: sets }, { songs: [older, newer, fresh], setlists: [{ ...sets[0], name: 'Old', updatedAt: at('01') }] });
    expect(r.added).toBe(1);
    expect(r.updated).toBe(1);
    expect(r.songs.find((s) => s.id === 's1')!.score.title).toBe('A');
    expect(r.songs.find((s) => s.id === 's2')!.score.title).toBe('B new');
    expect(r.songs.map((s) => s.id)).toContain('s7');
    expect(r.setlists[0].name).toBe('Friday');
  });
});
