import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  creditOf, itemPage, itemUrl, MAX_TRACK_SECONDS, readItem, readItems, readLookup, readTracks, type MusicItem, type MusicTrack,
} from '../audio/freeMusic';
import { formatTime } from '../audio/practiceTransport';

export interface PickedMusic {
  url: string;
  name: string;
  /** Who to credit, and the page it came from (Internet Archive items). */
  credit?: { text: string; href: string };
}

type Props = { onPick: (music: PickedMusic) => void };

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export default function FreeMusicSearch({ onPick }: Props) {
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [items, setItems] = useState<MusicItem[]>([]);
  const [open, setOpen] = useState<{ item: MusicItem; tracks: MusicTrack[] } | null>(null);
  /** The words the list on screen was found with (the box may have been edited since). */
  const searched = useRef('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const say = (text: string, bad = false) => { setMessage(text); setFailed(bad); };

  /** One request at a time: a newer one drops the older. */
  const load = async (url: string, busy: string, use: (json: unknown) => void) => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    say(busy);
    try {
      const json = await getJson(url, mine.signal);
      if (!mine.signal.aborted) use(json);
    } catch {
      if (!mine.signal.aborted) say("The Internet Archive didn't answer. Check the connection and try again.", true);
    }
  };

  const showItem = (item: MusicItem, json: unknown) => {
    const tracks = readTracks(item, json, searched.current);
    setOpen({ item, tracks });
    say(tracks.length ? '' : 'Nothing in this one can be loaded here.');
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const lookup = readLookup(query);
    if (!lookup) return;
    if (lookup.kind === 'refused') { say(lookup.message, true); return; }
    if (lookup.kind === 'file') { say(''); onPick({ url: lookup.url, name: lookup.name }); return; }
    setOpen(null);
    setItems([]);
    if (lookup.kind === 'item') {
      searched.current = '';
      void load(itemUrl(lookup.id), 'Opening…', (json) => {
        const item = readItem(lookup.id, json);
        if (!item) { say('The Internet Archive has nothing at that link.', true); return; }
        setItems([item]);
        showItem(item, json);
      });
      return;
    }
    searched.current = query;
    void load(lookup.url, 'Searching…', (json) => {
      const found = readItems(json, searched.current);
      setItems(found);
      say(found.length ? '' : 'Nothing found. Try the artist or the song alone.');
    });
  };

  const toggle = (item: MusicItem) => {
    if (open?.item.id === item.id) { setOpen(null); return; }
    setOpen(null);
    void load(itemUrl(item.id), `Opening ${item.title}…`, (json) => showItem(item, json));
  };

  return (
    <div className="free-music">
      <form className="free-music__form" role="search" onSubmit={onSubmit}>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search"
          autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-label="Search free music, or paste a link" placeholder="Artist or song, or a link to an audio file" />
        <button type="submit" className="btn-quiet">Search</button>
      </form>
      <p className="setting-hint">Live shows by artists who allow taping, and Creative Commons music, from the Internet Archive.</p>
      {message && <p role={failed ? 'alert' : 'status'} className={failed ? 'practice-audio__error' : 'free-music__message'}>{message}</p>}
      {items.length > 0 && (
        <ul className="free-music__list" aria-label="Results">
          {items.map((item) => {
            const isOpen = open?.item.id === item.id;
            return (
              <li key={item.id}>
                <button type="button" className="free-music__row" aria-expanded={isOpen} onClick={() => toggle(item)}>
                  <span>{item.title}</span>
                  <small>{[item.creator, item.terms].filter(Boolean).join(' · ')}</small>
                </button>
                {isOpen && (
                  <ul className="free-music__tracks" aria-label={`Tracks in ${item.title}`}>
                    {open.tracks.map((track) => {
                      const tooLong = track.seconds > MAX_TRACK_SECONDS;
                      return (
                        <li key={track.url}>
                          <button type="button" className={`free-music__row${track.matches ? ' free-music__row--match' : ''}`} disabled={tooLong}
                            onClick={() => onPick({
                              url: track.url, name: track.title,
                              credit: { text: creditOf(item), href: itemPage(item.id) },
                            })}>
                            <span>{track.title}</span>
                            <small>{track.seconds > 0 && formatTime(track.seconds)}{tooLong && ' · too long to load'}</small>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
