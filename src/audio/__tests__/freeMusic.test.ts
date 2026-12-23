import { describe, expect, it } from 'vitest';
import { creditOf, readItem, readItems, readLength, readLookup, readTracks, searchWords, type MusicItem } from '../freeMusic';

const show: MusicItem = { id: 'lf 1', title: 'Little Feat Live at Ebbet’s Field', creator: 'Little Feat', terms: 'Live recording' };

describe('readLookup', () => {
  it('searches words only, so search syntax cannot be typed by accident', () => {
    expect(searchWords('Ain’t (Wastin) AND: "Time"')).toEqual(["ain't", 'wastin', 'and', 'time']);
    const l = readLookup('Little Feat');
    if (l?.kind !== 'search') throw new Error('expected a search');
    const q = new URL(l.url).searchParams.get('q');
    expect(q).toMatch(/^\(little feat\) AND \(mediatype:etree OR/);
    expect(q).toMatch(/licenseurl:\*creativecommons\*/);
    expect(readLookup(' ?! ')).toBeNull();
  });
  it('opens links: a file, a GitHub file page, an Archive item', () => {
    expect(readLookup('https://x.org/a%20b.mp3')).toEqual({ kind: 'file', url: 'https://x.org/a%20b.mp3', name: 'a b.mp3' });
    expect(readLookup('https://github.com/me/tunes/blob/main/dir/a.mp3'))
      .toEqual({ kind: 'file', url: 'https://raw.githubusercontent.com/me/tunes/main/dir/a.mp3', name: 'a.mp3' });
    expect(readLookup('https://archive.org/details/gd77-05-08')).toEqual({ kind: 'item', id: 'gd77-05-08' });
  });
  it('refuses YouTube, Spotify, http and broken links with a sentence', () => {
    for (const u of ['https://www.youtube.com/watch?v=x', 'https://youtu.be/x', 'https://music.youtube.com/x', 'https://open.spotify.com/track/x',
      'http://x.org/a.mp3', 'https://']) expect(readLookup(u)?.kind, u).toBe('refused');
  });
});

describe('Internet Archive answers', () => {
  it('reads results, whatever is missing', () => {
    expect(readItems({ response: { docs: [
      { identifier: 'a', title: 'T', creator: ['X', 'Y'] },
      { identifier: 'b', licenseurl: 'http://creativecommons.org/licenses/by-nc/3.0/' },
      { identifier: 'c', licenseurl: 'http://creativecommons.org/publicdomain/zero/1.0/' },
      { title: 'no id' }, null,
    ] } })).toEqual([
      { id: 'a', title: 'T', creator: 'X, Y', terms: 'Live recording' },
      { id: 'b', title: 'b', creator: '', terms: 'CC BY-NC' },
      { id: 'c', title: 'c', creator: '', terms: 'Public domain' },
    ]);
    for (const bad of [null, [], {}, { response: null }, { response: { docs: 3 } }]) expect(readItems(bad)).toEqual([]);
    expect(readItem('x', {})).toBeNull();
    expect(readTracks(show, {}, '')).toEqual([]);
  });
  it('puts shows by the artist searched for first, and credits the artist once', () => {
    const docs = [{ identifier: '1', creator: 'Cover Band' }, { identifier: '2', creator: 'Little Feat' }, { identifier: '3' }];
    expect(readItems({ response: { docs } }, 'little feat dixie chicken').map((i) => i.id)).toEqual(['2', '1', '3']);
    expect(creditOf(show)).toBe('Little Feat Live at Ebbet’s Field · Live recording');
    expect(creditOf({ ...show, title: 'Nocturnes', creator: 'A. Player' })).toBe('A. Player · Nocturnes · Live recording');
  });
  it('reads lengths in both of its formats', () => {
    expect(readLength('354.21')).toBe(354.21);
    expect(readLength('05:52')).toBe(352);
    expect(readLength('1:02:03')).toBe(3723);
    expect(readLength('n/a')).toBe(0);
    expect(readLength(undefined)).toBe(0);
  });
  it('lists one MP3 per track, skips stream-only files, and puts the song searched for first', () => {
    const tracks = readTracks(show, { files: [
      { name: 't1.flac', title: 'Willin' },
      { name: 't1_64kb.mp3', original: 't1.flac', format: '64Kbps MP3', title: 'Willin', length: '3:00' },
      { name: 't1.mp3', original: 't1.flac', format: 'VBR MP3', title: 'Willin', length: '3:00' },
      { name: 'd 1/t2#.mp3', original: 't2.flac', format: 'VBR MP3', title: 'Dixie Chicken >', length: '08:10' },
      { name: 't3.mp3', title: 'Hidden', private: 'true' },
      { name: 't4.mp3' },
    ] }, 'little feat dixie chicken');
    expect(tracks).toEqual([
      { title: 'Dixie Chicken >', url: 'https://archive.org/download/lf%201/d%201/t2%23.mp3', seconds: 490, matches: true },
      { title: 'Willin', url: 'https://archive.org/download/lf%201/t1.mp3', seconds: 180, matches: false },
      { title: 't4', url: 'https://archive.org/download/lf%201/t4.mp3', seconds: 0, matches: false },
    ]);
  });
  it('highlights nothing when only the artist was searched for', () => {
    expect(readTracks(show, { files: [{ name: 'a.mp3', title: 'Little Feat jam' }] }, 'little feat')[0].matches).toBe(false);
  });
});
