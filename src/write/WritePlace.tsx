// WritePlace.tsx — the Write place: edit a score by hand (Phase W2a).
//
// All editing logic is in the pure modules beside this file (ops, history,
// model, toAlphaTex); this component holds the state, draws the score through
// the shared AlphaTabRenderer (the edited score goes in as Guitar Pro bytes, the
// path that already works with AlphaTab's worker), puts a cursor box over the
// beat, and turns taps, the keypad and the keyboard into ops.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as alphaTabNS from '@coderline/alphatab';
import AlphaTabRenderer from '../renderers/AlphaTabRenderer';
import Icon from '../shell/Icon';
import { claimPlayback, releasePlayback } from '../shell/audioSession';
import type { AlphaTabUiSettings } from '../types/alphatab';
import { DURATIONS, type Cursor, type Duration, type EditScore } from './model';
import {
  clampCursor,
  beatAt,
  clearNote,
  deleteBar,
  deleteBeat,
  insertBar,
  insertBeat,
  makeRest,
  moveCursor,
  setDuration,
  setFret,
  toggleDot,
  typeFretDigit,
  type FretEntry,
  type Move,
  type OpResult,
} from './ops';
import { canRedo, canUndo, commit, redo, startHistory, undo, type History } from './history';
import { blankScore, TEMPLATES } from './templates';
import { editToGpBytes } from './toAlphaTex';
import { cursorLabel, loadSaved, save, stringFromY, stringLabels } from './view';

export interface WriteSeed {
  score: EditScore;
  /** What the toast says (e.g. what was left out). */
  note: string;
  nonce: number;
}

interface Props {
  active: boolean;
  seed: WriteSeed | null;
  canEditChart: boolean;
  onEditChart: () => void;
  onDone: (score: EditScore) => void;
  /** The seed was taken in (so a remount doesn't open it again). */
  onSeedUsed?: () => void;
}

const START: Cursor = { track: 0, bar: 0, beat: 0, string: 0 };
const LENGTH_LABEL: Record<Duration, string> = {
  1: 'Whole', 2: 'Half', 4: 'Quarter', 8: 'Eighth', 16: 'Sixteenth', 32: '32nd', 64: '64th',
};
/** Note-value glyphs drawn as SVG (no music font needed). */
function LengthGlyph({ dur }: { dur: Duration }) {
  const filled = dur >= 4;
  const flags = dur >= 8 ? Math.log2(dur) - 2 : 0;
  return (
    <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true">
      <ellipse cx="8" cy="20" rx="5" ry="3.6" transform="rotate(-20 8 20)" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" />
      {dur > 1 && <path d="M12.6 19V3" stroke="currentColor" strokeWidth="1.6" />}
      {Array.from({ length: flags }, (_, i) => (
        <path key={i} d={`M12.6 ${3 + i * 4}c2 1 5 3 5 7`} fill="none" stroke="currentColor" strokeWidth="1.6" />
      ))}
    </svg>
  );
}

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

type Box = { left: number; top: number; width: number; height: number; stringTop: number; step: number };

export default function WritePlace({ active, seed, canEditChart, onEditChart, onDone, onSeedUsed }: Props) {
  const [history, setHistoryState] = useState<History | null>(() => {
    const saved = loadSaved(storage());
    return saved ? startHistory(saved.score, saved.cursor) : null;
  });
  // The latest history, read synchronously so fast taps never act on a stale state
  // and no side effect runs inside a state updater.
  const historyRef = useRef(history);
  const setHistory = useCallback((next: History | null | ((h: History | null) => History | null)) => {
    const value = typeof next === 'function' ? next(historyRef.current) : next;
    historyRef.current = value;
    setHistoryState(value);
  }, []);
  const [message, setMessage] = useState<{ text: string; undo?: History | null; error?: boolean } | null>(null);
  const [staves, setStaves] = useState<'tab' | 'scoreTab'>('tab');
  const [enablePlayer, setEnablePlayer] = useState(false);
  const [playing, setPlaying] = useState<'stopped' | 'loading' | 'playing'>('stopped');
  const [box, setBox] = useState<Box | null>(null);
  const apiRef = useRef<alphaTabNS.AlphaTabApi | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<FretEntry>({ digits: '', at: 0 });
  const pendingPlayRef = useRef(false);
  const lastSeed = useRef<number | null>(null);

  const score = history?.present.score ?? null;
  const cursor = history ? clampCursor(history.present.score, history.present.cursor) : START;

  // A new seed (Chart → Edit) replaces the open work; Undo in the message brings it back.
  useEffect(() => {
    if (!seed || seed.nonce === lastSeed.current) return;
    lastSeed.current = seed.nonce;
    const prev = historyRef.current;
    setHistory(startHistory(seed.score, START));
    setMessage(seed.note || prev ? { text: seed.note || 'Opened for editing.', undo: prev } : null);
    onSeedUsed?.();
  }, [seed, setHistory, onSeedUsed]);

  // Toasts go by themselves (an Undo stays up a little longer).
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), message.undo !== undefined ? 12000 : message.error ? 6000 : 8000);
    return () => window.clearTimeout(t);
  }, [message]);

  // Keep the work across reloads.
  useEffect(() => {
    save(storage(), history ? { v: 1, score: history.present.score, cursor: history.present.cursor } : null);
  }, [history]);

  const apply = useCallback((f: (s: EditScore, c: Cursor) => OpResult) => {
    const h = historyRef.current;
    if (!h) return;
    const r = f(h.present.score, clampCursor(h.present.score, h.present.cursor));
    if (r.error) {
      setMessage({ text: r.error, error: true });
      return;
    }
    setHistory(commit(h, { score: r.score, cursor: r.cursor }));
  }, [setHistory]);

  const typeDigit = useCallback((d: number) => {
    const { fret, entry } = typeFretDigit(entryRef.current, d, Date.now());
    entryRef.current = entry;
    apply((s, c) => setFret(s, c, fret));
  }, [apply]);

  const move = useCallback((m: Move) => {
    entryRef.current = { digits: '', at: 0 };
    apply((s, c) => moveCursor(s, c, m));
  }, [apply]);

  const doUndo = useCallback(() => setHistory((h) => (h ? undo(h) : h)), [setHistory]);
  const doRedo = useCallback(() => setHistory((h) => (h ? redo(h) : h)), [setHistory]);

  const startNew = useCallback((templateId: string) => {
    const prev = historyRef.current;
    setHistory(startHistory(blankScore(templateId), START));
    setMessage(prev ? { text: 'Started a new tab.', undo: prev } : null);
  }, [setHistory]);

  // ─── drawing ───
  const gp = useMemo(() => {
    if (!score) return { bytes: undefined as Uint8Array | undefined, error: '' };
    try {
      return { bytes: editToGpBytes(score), error: '' };
    } catch (e) {
      return { bytes: undefined, error: e instanceof Error ? e.message : String(e) };
    }
  }, [score]);

  const uiSettings: AlphaTabUiSettings = useMemo(() => ({
    display: { staveProfile: staves, layoutMode: 'page', barsPerRow: -1, scale: 1 },
    enablePlayer,
    partIndex: cursor.track,
    includeNoteBounds: true,
  }), [staves, enablePlayer, cursor.track]);

  const surface = () => wrapRef.current?.querySelector<HTMLElement>('.at-surface') ?? null;
  const lookup = () => {
    const api = apiRef.current as (alphaTabNS.AlphaTabApi & { boundsLookup?: alphaTabNS.rendering.BoundsLookup | null }) | null;
    return api?.boundsLookup ?? api?.renderer?.boundsLookup ?? null;
  };
  const modelBeat = useCallback((c: Cursor) => {
    const sc = apiRef.current?.score;
    return sc?.tracks[c.track]?.staves[0]?.bars[c.bar]?.voices[0]?.beats[c.beat] ?? null;
  }, []);

  const placeBox = useCallback(() => {
    const wrap = wrapRef.current;
    const surf = surface();
    const lk = lookup();
    const beat = modelBeat(cursor);
    if (!wrap || !surf || !lk || !beat) { setBox(null); return; }
    const bb = lk.findBeat(beat);
    if (!bb) { setBox(null); return; }
    const w = wrap.getBoundingClientRect();
    const s = surf.getBoundingClientRect();
    const bar = bb.barBounds.visualBounds;
    const n = score?.tracks[cursor.track]?.tuning.length ?? 6;
    const step = bar.h / Math.max(1, n);
    const stringTop = bar.y + step * (n - 1 - cursor.string) + step / 2;
    setBox({
      left: s.left - w.left + bb.visualBounds.x - 5,
      top: s.top - w.top + bar.y,
      width: Math.max(24, bb.visualBounds.w + 10),
      height: bar.h,
      stringTop: stringTop - bar.y,
      step,
    });
  }, [cursor, modelBeat, score]);

  useEffect(() => { placeBox(); }, [placeBox]);
  // The bounds of a worker render arrive after renderFinished: place the box again then.
  const placeBoxRef = useRef(placeBox);
  useEffect(() => { placeBoxRef.current = placeBox; }, [placeBox]);
  useEffect(() => {
    const on = () => placeBox();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [placeBox]);

  // Tap a beat (and a note, for its string).
  const onTap = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // A tap on the score ends title editing: iOS keeps the keyboard up while the field has focus.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur();
    const surf = surface();
    const lk = lookup();
    if (!surf || !lk) return;
    const r = surf.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const beat = lk.getBeatAtPos(x, y);
    if (!beat) return;
    const barIndex = beat.voice.bar.index;
    const beatIndex = beat.index;
    const note = lk.getNoteAtPos(beat, x, y);
    const bb = lk.findBeat(beat);
    setHistory((h) => {
      if (!h) return h;
      const n = h.present.score.tracks[h.present.cursor.track]?.tuning.length ?? 6;
      let string = h.present.cursor.string;
      if (note) string = note.string - 1;
      else if (bb) {
        const vb = bb.barBounds.visualBounds;
        const step = vb.h / n;
        string = stringFromY(y, vb.y + step / 2, vb.y + vb.h - step / 2, n);
      }
      const c = clampCursor(h.present.score, { ...h.present.cursor, bar: barIndex, beat: beatIndex, string });
      return commit(h, { score: h.present.score, cursor: c });
    });
    entryRef.current = { digits: '', at: 0 };
  }, [setHistory]);

  // ─── playback ───
  const onApiReady = useCallback((api: alphaTabNS.AlphaTabApi) => {
    apiRef.current = api;
    placeBoxRef.current();
    api.postRenderFinished.on(() => placeBoxRef.current());
    if (!api.settings.player.enablePlayer) return;
    const go = () => {
      if (!pendingPlayRef.current) return;
      pendingPlayRef.current = false;
      const h = historyRef.current;
      const b = modelBeat(h ? clampCursor(h.present.score, h.present.cursor) : START);
      if (b) api.tickPosition = b.absolutePlaybackStart;
      api.play();
    };
    api.playerReady.on(go);
    if (api.isReadyForPlayback) go();
    api.playerStateChanged.on((ev) => setPlaying((ev as { state: number }).state === 1 ? 'playing' : 'stopped'));
    api.playerFinished.on(() => { setPlaying('stopped'); releasePlayback(); });
  }, [modelBeat]);

  const play = useCallback(() => {
    const api = apiRef.current;
    if (playing === 'playing') {
      api?.stop();
      setPlaying('stopped');
      releasePlayback();
      return;
    }
    claimPlayback();
    if (!api || !api.settings.player.enablePlayer) {
      pendingPlayRef.current = true;
      setPlaying('loading');
      setEnablePlayer(true);
      return;
    }
    const b = modelBeat(cursor);
    if (b) api.tickPosition = b.absolutePlaybackStart;
    api.play();
  }, [cursor, modelBeat, playing]);

  useEffect(() => {
    if (active) return;
    if (playing !== 'stopped') { apiRef.current?.stop(); setPlaying('stopped'); releasePlayback(); }
  }, [active, playing]);

  // ─── keyboard ───
  useEffect(() => {
    if (!active || !history) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
      if (mod || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); typeDigit(Number(e.key)); return; }
      const keys: Record<string, () => void> = {
        ArrowLeft: () => move('left'),
        ArrowRight: () => move('right'),
        ArrowUp: () => move('up'),
        ArrowDown: () => move('down'),
        Backspace: () => apply(clearNote),
        Delete: () => apply(clearNote),
        r: () => apply(makeRest),
        '.': () => apply(toggleDot),
        '+': () => apply((s, c) => { const b = beatAt(s, c); return setDuration(s, c, (b && b.dur > 1 ? b.dur / 2 : 1) as Duration); }),
        '-': () => apply((s, c) => { const b = beatAt(s, c); return setDuration(s, c, (b && b.dur < 64 ? b.dur * 2 : 64) as Duration); }),
      };
      const f = keys[e.key];
      if (f) { e.preventDefault(); f(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, history, apply, doRedo, doUndo, move, typeDigit]);

  // ─── empty state ───
  if (!history || !score) {
    return (
      <section className="write-place write-place--empty" aria-labelledby="write-title">
        <h1 id="write-title" className="open-place__title">Write</h1>
        <p className="write-intro">Write a tab by hand, or fix one: open a score and choose Edit, or start from a blank tab.</p>
        {canEditChart && (
          <button type="button" className="btn-primary write-start" onClick={onEditChart}>
            <Icon name="write" /> Edit the open score
          </button>
        )}
        <div className="write-templates" role="group" aria-label="New tab">
          {TEMPLATES.map((t) => (
            <button key={t.id} type="button" className="btn-quiet write-template" onClick={() => startNew(t.id)}>
              New tab · {t.label}
            </button>
          ))}
        </div>
      </section>
    );
  }

  const track = score.tracks[cursor.track];
  const current = beatAt(score, cursor);
  const fretHere = current?.notes.find((n) => n.string === cursor.string)?.fret;

  return (
    <section className="write-place" aria-label="Write">
      <header className="top-bar write-bar" role="toolbar" aria-label="Write">
        <div className="top-bar__start">
          <input
            className="write-title"
            aria-label="Title"
            value={score.title}
            onChange={(e) => {
              const title = e.target.value;
              setHistory((h) => (h ? { ...h, present: { ...h.present, score: { ...h.present.score, title } } } : h));
            }}
          />
          {score.tracks.length > 1 && (
            <select
              aria-label="Track"
              value={cursor.track}
              onChange={(e) => setHistory((h) => (h ? commit(h, { score: h.present.score, cursor: clampCursor(h.present.score, { ...START, track: Number(e.target.value) }) }) : h))}
            >
              {score.tracks.map((t, i) => <option key={i} value={i}>{t.name}</option>)}
            </select>
          )}
          <div className="view-controls" role="tablist" aria-label="Staves">
            {(['tab', 'scoreTab'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={staves === v}
                className={`btn-view${staves === v ? ' btn-view--active' : ''}`} onClick={() => setStaves(v)}>
                {v === 'tab' ? 'Tab' : 'Notation + tab'}
              </button>
            ))}
          </div>
        </div>
        <div className="top-bar__end">
          <button type="button" className="icon-btn" aria-label="Undo" title="Undo (⌘Z)" disabled={!canUndo(history)} onClick={doUndo}><Icon name="undo" /></button>
          <button type="button" className="icon-btn" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!canRedo(history)} onClick={doRedo}><Icon name="redo" /></button>
          <div className="transport" aria-label="Playback">
            <button type="button" className="transport__btn" aria-label={playing === 'playing' ? 'Stop' : 'Play from the cursor'}
              disabled={playing === 'loading'} onClick={play}>
              <Icon name={playing === 'playing' ? 'stop' : 'play'} size={18} />
              <span>{playing === 'loading' ? 'Loading sounds…' : playing === 'playing' ? 'Stop' : 'Play'}</span>
            </button>
          </div>
          <details className="write-more">
            <summary className="btn-quiet">New</summary>
            <div className="write-more__menu">
              {TEMPLATES.map((t) => (
                <button key={t.id} type="button" className="btn-quiet" onClick={() => startNew(t.id)}>{t.label}</button>
              ))}
              {canEditChart && <button type="button" className="btn-quiet" onClick={onEditChart}>Edit the open score</button>}
            </div>
          </details>
          <button type="button" className="btn-primary" onClick={() => onDone(score)}>Done</button>
        </div>
      </header>

      {message && (
        <p role="status" className={`status-line${message.error ? ' error' : ''}`}>
          {message.text}
          {message.undo !== undefined && (
            <button type="button" className="btn-quiet" onClick={() => { setHistory(message.undo ?? null); setMessage(null); }}>Undo</button>
          )}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setMessage(null)}><Icon name="close" size={16} /></button>
        </p>
      )}
      {gp.error && <div className="error-banner" role="alert">This edit can't be drawn: {gp.error}</div>}

      <div className="write-body">
        <div className="write-score" ref={wrapRef} onPointerUp={onTap}>
          {gp.bytes && (
            <AlphaTabRenderer
              fileBytes={gp.bytes}
              uiSettings={uiSettings}
              onApiReady={onApiReady}
              onRenderFinished={placeBox}
              onError={(m) => setMessage({ text: m, error: true })}
            />
          )}
          {box && (
            <div className="write-cursor" aria-hidden="true"
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
              <span className="write-cursor__string" style={{ top: box.stringTop, height: Math.max(14, box.step * 1.15) }} />
            </div>
          )}
        </div>

        <aside className="write-pad" aria-label="Keypad">
          <p className="write-pad__where" aria-live="polite">
            {cursorLabel(score, cursor)}{fretHere !== undefined ? ` · fret ${fretHere}` : ''}
          </p>
          <div className="write-strings" role="radiogroup" aria-label="String">
            {stringLabels(track?.tuning ?? []).map((s) => (
              <button key={s.string} type="button" role="radio" aria-checked={cursor.string === s.string}
                className={`write-key${cursor.string === s.string ? ' write-key--on' : ''}`}
                onClick={() => {
                  entryRef.current = { digits: '', at: 0 };
                  setHistory((h) => (h ? commit(h, { score: h.present.score, cursor: { ...cursor, string: s.string } }) : h));
                }}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="write-digits" role="group" aria-label="Fret">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
              <button key={d} type="button" className="write-key" onClick={() => typeDigit(d)}>{d}</button>
            ))}
            <button type="button" className="write-key" aria-label="Previous beat" onClick={() => move('left')}><Icon name="left" /></button>
            <button type="button" className="write-key" onClick={() => typeDigit(0)}>0</button>
            <button type="button" className="write-key" aria-label="Next beat" onClick={() => move('right')}><Icon name="right" /></button>
          </div>
          <p className="write-pad__hint">Type 1 then 2 quickly for fret 12.</p>
          <div className="write-lengths" role="radiogroup" aria-label="Length">
            {DURATIONS.slice(0, 6).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={current?.dur === d} aria-label={LENGTH_LABEL[d]}
                className={`write-key${current?.dur === d ? ' write-key--on' : ''}`}
                onClick={() => apply((s, c) => setDuration(s, c, d))}>
                <LengthGlyph dur={d} />
              </button>
            ))}
            <button type="button" aria-pressed={Boolean(current?.dots)} aria-label="Dotted"
              className={`write-key${current?.dots ? ' write-key--on' : ''}`} onClick={() => apply(toggleDot)}>•</button>
          </div>
          <div className="write-actions">
            <button type="button" className="btn-quiet" onClick={() => apply(clearNote)}>Clear note</button>
            <button type="button" className="btn-quiet" onClick={() => apply(makeRest)}>Rest</button>
            <button type="button" className="btn-quiet" onClick={() => apply((s, c) => insertBeat(s, c, (beatAt(s, c)?.dur ?? 4) as Duration))}>Insert beat</button>
            <button type="button" className="btn-quiet" onClick={() => apply(deleteBeat)}>Delete beat</button>
            <button type="button" className="btn-quiet" onClick={() => apply(insertBar)}>Insert bar</button>
            <button type="button" className="btn-quiet" onClick={() => apply(deleteBar)}>Delete bar</button>
          </div>
        </aside>
      </div>
    </section>
  );
}
