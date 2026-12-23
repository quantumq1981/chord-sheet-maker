// freeMusic.ts — finding a recording to practise with: Internet Archive search, and direct links to audio files.
// Pure (URLs in, plain data out); components/FreeMusicSearch.tsx fetches. Everything the network returns is read
// defensively: a missing or odd field drops that entry, it never throws.
//
// Only two parts of the Archive are searched, because anyone can upload there: the Live Music Archive (`etree`:
// concerts by artists who allow taping and trading) and items under a Creative Commons or public-domain licence.

export interface MusicItem {
  id: string;
  title: string;
  creator: string;
  /** "Live recording", or the licence's short name. */
  terms: string;
}

export interface MusicTrack {
  title: string;
  url: string;
  /** 0 when the Archive doesn't say. */
  seconds: number;
  /** The track's own title has the words searched for. */
  matches: boolean;
}

export type Lookup =
  | { kind: 'search'; url: string }
  | { kind: 'item'; id: string }
  | { kind: 'file'; url: string; name: string }
  | { kind: 'refused'; message: string };

/** Decoded audio is ~23 MB a minute, held twice for a moment: longer than this can end a phone's tab. */
export const MAX_TRACK_SECONDS = 15 * 60;
const ROWS = 25;
const SCOPE = 'AND (mediatype:etree OR (mediatype:audio AND licenseurl:*creativecommons*)) '
  + 'AND NOT collection:(stream_only OR podcasts OR audio_bookspoetry OR oldtimeradio OR librivoxaudio OR audio_religion OR audio_news) '
  + 'AND NOT access-restricted-item:true';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The Archive gives a string, or an array of them when a field was filled in twice. */
const text = (v: unknown): string => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' ? v : '').trim();

/** Lower case, letters and digits only: the Archive's search syntax can't be typed by accident ("AND", "(", ":"). */
export function searchWords(query: string): string[] {
  return query.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}]+)*/gu) ?? [];
}

function searchUrl(words: string[]): string {
  const params = new URLSearchParams({ q: `(${words.join(' ')}) ${SCOPE}`, rows: String(ROWS), output: 'json' });
  for (const field of ['identifier', 'title', 'creator', 'licenseurl']) params.append('fl[]', field);
  return `https://archive.org/advancedsearch.php?${params.toString()}`;
}

export const itemPage = (id: string): string => `https://archive.org/details/${encodeURIComponent(id)}`;
export const itemUrl = (id: string): string => `https://archive.org/metadata/${encodeURIComponent(id)}`;

/** What was typed: words to search for, or a link. Null for nothing. */
export function readLookup(input: string): Lookup | null {
  const typed = input.trim();
  if (!/^https?:\/\//i.test(typed)) {
    const words = searchWords(typed);
    return words.length ? { kind: 'search', url: searchUrl(words) } : null;
  }
  let url: URL;
  try { url = new URL(typed); } catch { return { kind: 'refused', message: "That link isn't complete." }; }
  const host = url.hostname.replace(/^(www|m|music|open)\./, '');
  if (/^(youtube\.com|youtu\.be|spotify\.com|spotify\.link)$/.test(host)) {
    return { kind: 'refused', message: "YouTube and Spotify don't let other apps load their audio. Search here for a free recording, or choose a file you own." };
  }
  if (url.protocol !== 'https:') return { kind: 'refused', message: 'The link has to start with https://' };
  const path = url.pathname.split('/').filter(Boolean);
  if (host === 'archive.org' && path[0] === 'details' && path[1]) return { kind: 'item', id: decode(path[1]) };
  // A GitHub file page → the file itself (github.com doesn't let web pages read it, the raw host does).
  if (host === 'github.com' && (path[2] === 'blob' || path[2] === 'raw') && path.length > 4) {
    url = new URL(`https://raw.githubusercontent.com/${[path[0], path[1], ...path.slice(3)].join('/')}`);
  }
  return { kind: 'file', url: url.href, name: decode(path[path.length - 1] ?? '') || url.hostname };
}

function decode(part: string): string {
  try { return decodeURIComponent(part); } catch { return part; }
}

function termsOf(licence: string): string {
  if (!licence) return 'Live recording';
  if (/publicdomain/.test(licence)) return 'Public domain';
  const cc = /licenses\/([a-z-]+)/.exec(licence);
  return cc ? `CC ${cc[1].toUpperCase()}` : 'Creative Commons';
}

/** In the Archive's order, but with the shows by an artist named in the search first. */
export function readItems(json: unknown, query = ''): MusicItem[] {
  const response = isObject(json) ? json.response : null;
  const docs = isObject(response) && Array.isArray(response.docs) ? response.docs : [];
  const items = docs.filter(isObject).flatMap((d) => {
    const id = text(d.identifier);
    return id ? [{ id, title: text(d.title) || id, creator: text(d.creator), terms: termsOf(text(d.licenseurl)) }] : [];
  });
  const words = new Set(searchWords(query));
  const byArtist = (item: MusicItem) => {
    const artist = searchWords(item.creator);
    return artist.length > 0 && artist.every((w) => words.has(w));
  };
  return [...items.filter(byArtist), ...items.filter((i) => !byArtist(i))];
}

/** Who and what to credit, without naming the artist twice ("Little Feat Live at …"). */
export function creditOf(item: MusicItem): string {
  const artist = item.title.toLowerCase().includes(item.creator.toLowerCase()) ? '' : item.creator;
  return [artist, item.title, item.terms].filter(Boolean).join(' · ');
}

/** "354.21", "05:52" or "1:02:03". */
export function readLength(value: unknown): number {
  const parts = text(value).split(':').map(Number);
  return parts.every((n) => Number.isFinite(n) && n >= 0) ? parts.reduce((sum, n) => sum * 60 + n, 0) : 0;
}

/** An item's own details, for a pasted link; null when there is no such item. */
export function readItem(id: string, json: unknown): MusicItem | null {
  const meta = isObject(json) ? json.metadata : null;
  if (!isObject(meta)) return null;
  return { id, title: text(meta.title) || id, creator: text(meta.creator), terms: termsOf(text(meta.licenseurl)) };
}

/** The item's playable MP3s, those whose title was searched for first. */
export function readTracks(item: MusicItem, json: unknown, query: string): MusicTrack[] {
  const files = isObject(json) && Array.isArray(json.files) ? json.files.filter(isObject) : [];
  // Words that already name the show say nothing about which track was meant.
  const show = new Set(searchWords(`${item.creator} ${item.title}`));
  const wanted = searchWords(query).filter((w) => !show.has(w));
  // "private" files can only be streamed on the Archive's own page. One MP3 per original, not the 64 kbps copy.
  const best = new Map<string, Json>();
  for (const f of files) {
    const name = text(f.name);
    if (!/\.mp3$/i.test(name) || f.private === 'true') continue;
    const key = text(f.original) || name;
    const had = best.get(key);
    if (!had || /^64/.test(text(had.format))) best.set(key, f);
  }
  const tracks = [...best.values()].map((f) => {
    const name = text(f.name);
    const title = text(f.title) || name.replace(/^.*\//, '').replace(/\.mp3$/i, '');
    const words = new Set(searchWords(title));
    return {
      title,
      url: `https://archive.org/download/${encodeURIComponent(item.id)}/${name.split('/').map(encodeURIComponent).join('/')}`,
      seconds: readLength(f.length),
      matches: wanted.length > 0 && wanted.every((w) => words.has(w)),
    };
  });
  return [...tracks.filter((t) => t.matches), ...tracks.filter((t) => !t.matches)];
}
