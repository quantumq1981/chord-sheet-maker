// WritePlace.tsx — the Write place: edit a score by hand (Phases W2a, W2b).
//
// All editing logic is in the pure modules beside this file (ops, history,
// model, toAlphaTex); this component holds the state, draws the score through
// the shared AlphaTabRenderer (the edited score goes in as Guitar Pro bytes, the
// path that already works with AlphaTab's worker), puts a cursor box over the
// beat, and turns taps, the keypad and the keyboard into ops.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as alphaTabNS from '@coderline/alphatab';
import AlphaTabRenderer from '../renderers/AlphaTabRenderer';
import BarSheet from './BarSheet';
import ChordsSheet from './ChordsSheet';
import AskSheet, { type AskNote } from './AskSheet';
import { runAgent, runSummary } from '../agent/agent';
import type { AiSettings } from '../agent/aiSettings';
import { createTransport, describeApiError } from '../agent/client';
import Masthead from '../shell/Masthead';
import Icon from '../shell/Icon';
import { claimPlayback, releasePlayback } from '../shell/audioSession';
import type { AlphaTabUiSettings } from '../types/alphatab';
import { BEND_PRESETS, bendLabel, presetOf, type BendPresetId } from './bend';
import { connectMidiInput, hasWebMidi, type MidiConnection } from './midiInput';
import { connectMicrophone, hasMicrophone, type MicConnection } from '../audio/micInput';
import { enterPitches, type StepLength } from './stepEntry';
import { recordTake, takeSummary, tempoAt, type TakeEvent } from './liveTake';
import { startMetronome, takePosition, type Metronome } from './metronome';
import type { TimeSig } from './model';
import { DURATIONS, midiName, SLIDE_INS, SLIDE_OUTS, type Cursor, type Duration, type EditScore, type SlideIn, type SlideOut, type Technique } from './model';
import { newId } from '../library/model';
import {
  clampCursor,
  beatAt,
  clearGrace,
  clearGraces,
  clearNote,
  deleteBar,
  deleteBeat,
  insertBar,
  insertBeat,
  makeRest,
  moveCursor,
  nextAccent,
  noteAt,
  setBend,
  setChord,
  setDuration,
  setFret,
  setGrace,
  setSlide,
  setSlideIn,
  toggleDead,
  toggleDot,
  toggleTechnique,
  typeFretDigit,
  type FretEntry,
  type Move,
  type OpResult,
} from './ops';
import { canRedo, canUndo, commit, redo, startHistory, undo, type History } from './history';
import { blankScore, TEMPLATES } from './templates';
import { writeProgression, type Progression } from './progression';
import type { PatternId } from './patterns';
import { editToGpBytes } from './toAlphaTex';
import {
  alphaTabBeatIndex, beatAtTick, cursorLabel, drawnGraceRuns, graceDetail, loadSaved, modelBeatIndex, noteDetail, save, slideInWords, slideOutWords,
  stringFromY, stringLabels,
} from './view';

export interface WriteSeed {
  score: EditScore;
  /** What the toast says (e.g. what was left out). */
  note: string;
  nonce: number;
  /** A Library song being opened (W4): edits keep saving to it. Absent = a new song. */
  songId?: string;
  cursor?: Cursor;
}

interface Props {
  active: boolean;
  seed: WriteSeed | null;
  canEditChart: boolean;
  onEditChart: () => void;
  /** `id`: the Library song the work is. */
  onDone: (score: EditScore, id: string) => void;
  /** The seed was taken in (so a remount doesn't open it again). */
  onSeedUsed?: () => void;
  /** The open work, shortly after each change (W4: the Library saves it as song `id`); score null = no work open. */
  onWork?: (id: string, score: EditScore | null, cursor?: Cursor) => void;
}

/** How long after the last change the work is handed to the Library. */
const WORK_SAVE_MS = 600;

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

/** The technique keys, in keypad order. Accent steps none → accent → heavy accent. */
const TECHNIQUES: { id: Technique | 'x' | 'accent'; label: string; name: string }[] = [
  { id: 'h', label: 'H/P', name: 'Hammer-on or pull-off' },
  { id: 'v', label: 'Vib', name: 'Vibrato' },
  { id: 'pm', label: 'P.M.', name: 'Palm mute' },
  { id: 'lr', label: 'L.R.', name: 'Let ring' },
  { id: 'nh', label: 'Harm', name: 'Natural harmonic' },
  { id: 'g', label: '( )', name: 'Ghost note' },
  { id: 'accent', label: '>', name: 'Accent' },
  { id: 'st', label: 'Stacc', name: 'Staccato' },
  { id: 'x', label: 'X', name: 'Dead note' },
];

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

type Box = { left: number; top: number; width: number; height: number; stringTop: number; step: number };

export default function WritePlace({ active, seed, canEditChart, onEditChart, onDone, onSeedUsed, onWork }: Props) {
  // The Library song the open work is; work saved before the Library gets an id now.
  const songIdRef = useRef<string>('');
  // Each history state remembers the song it belongs to, so a save never pairs one song's id
  // with another's work (the seed effect changes songIdRef before the history effect runs).
  const historyIds = useRef(new WeakMap<History, string>());
  const [history, setHistoryState] = useState<History | null>(() => {
    const saved = loadSaved(storage());
    songIdRef.current = saved?.id ?? newId('s');
    if (!saved) return null;
    const h = startHistory(saved.score, saved.cursor);
    historyIds.current.set(h, songIdRef.current);
    return h;
  });
  // The latest history, read synchronously so fast taps never act on a stale state
  // and no side effect runs inside a state updater.
  const historyRef = useRef(history);
  const setHistory = useCallback((next: History | null | ((h: History | null) => History | null)) => {
    const value = typeof next === 'function' ? next(historyRef.current) : next;
    if (value && !historyIds.current.has(value)) historyIds.current.set(value, songIdRef.current);
    historyRef.current = value;
    setHistoryState(value);
  }, []);
  const [message, setMessage] = useState<{ text: string; undo?: History | null; undoId?: string; error?: boolean } | null>(null);
  const [staves, setStaves] = useState<'tab' | 'scoreTab'>('tab');
  const [enablePlayer, setEnablePlayer] = useState(false);
  const [playing, setPlaying] = useState<'stopped' | 'loading' | 'playing'>('stopped');
  const [box, setBox] = useState<Box | null>(null);
  // Phones and iPad portrait show one half of the keypad at a time (≥ 1024 px shows both).
  const [padTab, setPadTab] = useState<'notes' | 'more'>('notes');
  const [chordDraft, setChordDraft] = useState('');
  const [graceDraft, setGraceDraft] = useState('');
  const [barSheet, setBarSheet] = useState(false);
  const [chordsSheet, setChordsSheet] = useState(false);
  const [askSheet, setAskSheet] = useState(false);
  const chordRef = useRef<HTMLInputElement>(null);
  const graceRef = useRef<HTMLInputElement>(null);
  const apiRef = useRef<alphaTabNS.AlphaTabApi | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<FretEntry>({ digits: '', at: 0 });
  const pendingPlayRef = useRef(false);
  const lastSeed = useRef<number | null>(null);
  // ─── MIDI keyboard (W3 step entry; Web MIDI: Chrome, Edge, Firefox — not Safari) ───
  const midiAvailable = useMemo(() => hasWebMidi(), []);
  const [midi, setMidi] = useState<{ state: 'off' | 'connecting' | 'on'; devices: string[]; held: number[] }>({ state: 'off', devices: [], held: [] });
  const midiRef = useRef<MidiConnection | null>(null);
  // ─── Microphone (W6 part 1: single notes into a live take; every browser with getUserMedia) ───
  const micAvailable = useMemo(() => hasMicrophone(), []);
  const [mic, setMic] = useState<{ state: 'off' | 'connecting' | 'on'; midi: number | null; level: number }>({ state: 'off', midi: null, level: 0 });
  const micRef = useRef<MicConnection | null>(null);
  // Bumped whenever the mic is let go (toggle off, leaving Write, unmount): a connection
  // that resolves after that (the permission prompt is async) is stopped at once.
  const micGenRef = useRef(0);
  // The length a played note gets when it lands on a rest: the last length key pressed.
  const [stepLen, setStepLen] = useState<StepLength>({ dur: 4, dots: 0 });
  const stepLenRef = useRef(stepLen);
  useEffect(() => { stepLenRef.current = stepLen; }, [stepLen]);
  // ─── live take (W3 part 2): count-in, click, record, quantise on Stop ───
  // `at` = where the take goes, fixed when Record is pressed (the cursor may move while recording).
  const [take, setTake] = useState<{ ts: TimeSig; bpm: number; startMs: number; bar: number; beat: number; at: { track: number; bar: number } } | null>(null);
  const [clickOn, setClickOn] = useState(true);
  const takeEventsRef = useRef<TakeEvent[]>([]);
  const metroRef = useRef<Metronome | null>(null);
  const recordingRef = useRef(false);

  const score = history?.present.score ?? null;
  const cursor = history ? clampCursor(history.present.score, history.present.cursor) : START;

  // A new seed (Chart → Edit) replaces the open work; Undo in the message brings it back.
  useEffect(() => {
    if (!seed || seed.nonce === lastSeed.current) return;
    lastSeed.current = seed.nonce;
    const prev = historyRef.current;
    const prevId = songIdRef.current;
    songIdRef.current = seed.songId ?? newId('s');
    setHistory(startHistory(seed.score, seed.cursor ?? START));
    setMessage(seed.note || prev ? { text: seed.note || 'Opened for editing.', undo: prev, undoId: prevId } : null);
    onSeedUsed?.();
  }, [seed, setHistory, onSeedUsed]);

  // Toasts go by themselves (an Undo stays up a little longer).
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), message.undo !== undefined ? 12000 : message.error ? 6000 : 8000);
    return () => window.clearTimeout(t);
  }, [message]);

  // Keep the work across reloads, and hand it to the Library shortly after each change.
  const onWorkRef = useRef(onWork);
  useEffect(() => { onWorkRef.current = onWork; }, [onWork]);
  const pendingWorkRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const id = history ? historyIds.current.get(history) ?? songIdRef.current : songIdRef.current;
    save(storage(), history ? { v: 1, score: history.present.score, cursor: history.present.cursor, id } : null);
    if (!history) {
      // No work open (e.g. Undo of the first New): nothing to save, and no song is open.
      pendingWorkRef.current = null;
      onWorkRef.current?.(id, null);
      return;
    }
    const { score: s, cursor: c } = history.present;
    const flush = () => { pendingWorkRef.current = null; onWorkRef.current?.(id, s, c); };
    pendingWorkRef.current = flush;
    const t = window.setTimeout(flush, WORK_SAVE_MS);
    return () => window.clearTimeout(t);
  }, [history]);
  // Leaving Write within the wait still saves the last change.
  useEffect(() => () => pendingWorkRef.current?.(), []);

  /** Run an op; a refusal shows as a toast and is returned (the Bar and track sheet shows it too). */
  const apply = useCallback((f: (s: EditScore, c: Cursor) => OpResult): string | undefined => {
    const h = historyRef.current;
    if (!h) return undefined;
    const r = f(h.present.score, clampCursor(h.present.score, h.present.cursor));
    if (r.error) {
      setMessage({ text: r.error, error: true });
      return r.error;
    }
    setHistory(commit(h, { score: r.score, cursor: r.cursor }));
    return undefined;
  }, [setHistory]);

  /** Type chords: the progression as bars, one undo step; the toast offers Undo too. */
  const writeChords = useCallback((prog: Progression, pattern: PatternId, fromBar: number): string | undefined => {
    const h = historyRef.current;
    if (!h) return undefined;
    const r = writeProgression(h.present.score, clampCursor(h.present.score, h.present.cursor), prog, pattern, fromBar);
    if (r.error) return r.error;
    setHistory(commit(h, { score: r.score, cursor: r.cursor }));
    const n = r.bars ?? 0;
    setMessage({ text: `Wrote ${n} ${n === 1 ? 'bar' : 'bars'} of chords.`, undo: h, undoId: songIdRef.current });
    return undefined;
  }, [setHistory]);

  /**
   * Ask Claude (W5 part 2): one request runs the agent on a copy of the open score; what it
   * changed is ONE undo step, and the toast offers Undo. Stop throws the run away. A run
   * that changed nothing hands its reply (or the problem) back to the sheet.
   */
  const askClaude = useCallback(async (prompt: string, ai: AiSettings, signal: AbortSignal): Promise<AskNote | null> => {
    const h = historyRef.current;
    if (!h) return { text: 'Open or start a tab first.', error: true };
    let send;
    try {
      send = await createTransport(ai.apiKey, ai.model);
    } catch {
      return { text: 'Couldn\'t load the part of the app that talks to Claude. Check the connection and ask again.', error: true };
    }
    const run = await runAgent({
      prompt, score: h.present.score, cursor: clampCursor(h.present.score, h.present.cursor), send, signal, describeError: describeApiError,
    });
    if (run.cancelled) return { text: 'Stopped. Nothing was changed.' };
    if (!run.changes.length || run.score === h.present.score) {
      return { text: run.error ?? (run.reply || 'Claude changed nothing.'), error: Boolean(run.error) };
    }
    const now = historyRef.current ?? h;
    setHistory(commit(now, { score: run.score, cursor: clampCursor(run.score, run.cursor) }));
    setMessage({
      text: run.error ? `${runSummary({ ...run, reply: '' })} Then it stopped: ${run.error}` : `Claude: ${runSummary(run)}`,
      undo: now,
      undoId: songIdRef.current,
      error: Boolean(run.error),
    });
    return null;
  }, [setHistory]);

  /** A chord from the MIDI keyboard: written at the cursor, then the cursor steps on. */
  const enterChord = useCallback((midis: number[]) => {
    const h = historyRef.current;
    if (!h) return;
    entryRef.current = { digits: '', at: 0 };
    const r = enterPitches(h.present.score, clampCursor(h.present.score, h.present.cursor), midis, stepLenRef.current);
    if (r.error) { setMessage({ text: r.error, error: true }); return; }
    setHistory(commit(h, { score: r.score, cursor: r.cursor }));
    if (r.note) setMessage({ text: r.note });
  }, [setHistory]);
  const enterChordRef = useRef(enterChord);
  useEffect(() => { enterChordRef.current = enterChord; }, [enterChord]);

  const stopMidi = useCallback(() => {
    midiRef.current?.disconnect();
    midiRef.current = null;
    setMidi({ state: 'off', devices: [], held: [] });
  }, []);
  const startMidi = useCallback(async () => {
    setMidi((m) => ({ ...m, state: 'connecting' }));
    try {
      midiRef.current = await connectMidiInput({
        // While a take records, keys go to the take, not to step entry.
        onChord: (m) => { if (!recordingRef.current) enterChordRef.current(m); },
        onNote: (e) => { if (recordingRef.current) takeEventsRef.current.push(e); },
        onHeld: (held) => setMidi((x) => ({ ...x, held })),
        onDevices: (devices) => setMidi((x) => ({ ...x, devices })),
      });
      setMidi((m) => ({ ...m, state: 'on' }));
    } catch (e) {
      midiRef.current = null;
      setMidi({ state: 'off', devices: [], held: [] });
      const text = e instanceof Error ? e.message : String(e);
      setMessage({ text: /denied|not allowed|security/i.test(text) ? 'MIDI access was not allowed. Allow it in the browser\'s site settings to play notes in.' : text, error: true });
    }
  }, []);
  const stopMic = useCallback(() => {
    micGenRef.current++;
    micRef.current?.stop();
    micRef.current = null;
    setMic({ state: 'off', midi: null, level: 0 });
  }, []);
  const startMic = useCallback(async () => {
    const h = historyRef.current;
    const tr = h ? h.present.score.tracks[clampCursor(h.present.score, h.present.cursor).track] : undefined;
    setMic((m) => ({ ...m, state: 'connecting' }));
    const gen = ++micGenRef.current;
    try {
      const conn = await connectMicrophone({
        tuning: tr?.tuning ?? [40, 45, 50, 55, 59, 64],
        capo: tr?.capo ?? 0,
        // Notes only count while a take records; the readout shows them either way.
        onEvent: (e) => { if (recordingRef.current) takeEventsRef.current.push(e); },
      });
      if (gen !== micGenRef.current) { conn.stop(); return; } // let go while it was connecting
      micRef.current = conn;
      setMic((m) => ({ ...m, state: 'on' }));
    } catch (e) {
      if (gen !== micGenRef.current) return;
      micRef.current = null;
      setMic({ state: 'off', midi: null, level: 0 });
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  }, []);
  const cancelTake = useCallback(() => {
    // Keys still held when the take ends must not become a step-entry chord on release.
    midiRef.current?.resetChord();
    micRef.current?.flush(performance.now());
    metroRef.current?.stop();
    metroRef.current = null;
    recordingRef.current = false;
    takeEventsRef.current = [];
    setTake(null);
  }, []);
  const startTake = useCallback(() => {
    const h = historyRef.current;
    if (!h) return;
    const c = clampCursor(h.present.score, h.present.cursor);
    const ts = h.present.score.tracks[c.track]?.bars[c.bar]?.timeSig ?? { num: 4, den: 4 };
    const bpm = tempoAt(h.present.score, c.track, c.bar);
    takeEventsRef.current = [];
    midiRef.current?.resetChord();
    micRef.current?.flush(performance.now());
    // With the mic on, the click runs on the mic's context (one clock) and is an unpitched tick.
    const micCtx = micRef.current?.ctx;
    const metro = startMetronome({ ts, bpm, countInBars: 1, click: clickOn, ctx: micCtx, sound: micCtx ? 'noise' : 'beep' });
    metroRef.current = metro;
    recordingRef.current = true;
    setTake({ ts, bpm, startMs: metro.startMs, bar: 0, beat: 1, at: { track: c.track, bar: c.bar } });
  }, [clickOn]);
  const stopTake = useCallback(() => {
    const stopMs = performance.now();
    const t = take;
    // A note still sounding at Stop ends there.
    for (const e of micRef.current?.flush(stopMs) ?? []) if (recordingRef.current) takeEventsRef.current.push(e);
    const events = takeEventsRef.current;
    cancelTake();
    const h = historyRef.current;
    if (!t || !h) return;
    const at = clampCursor(h.present.score, { ...h.present.cursor, track: t.at.track, bar: t.at.bar, beat: 0 });
    const r = recordTake(h.present.score, at, events, { startMs: t.startMs, stopMs, bpm: t.bpm });
    if (r.error) { setMessage({ text: r.error, error: true }); return; }
    setHistory(commit(h, { score: r.score, cursor: r.cursor }));
    setMessage({ text: takeSummary(r.report) });
  }, [take, cancelTake, setHistory]);
  // The bar/beat counter while a take runs.
  useEffect(() => {
    if (!take) return;
    const id = window.setInterval(() => {
      const p = takePosition(performance.now(), take.startMs, take.ts, take.bpm);
      setTake((x) => (x && (x.bar !== p.bar || x.beat !== p.beat) ? { ...x, ...p } : x));
    }, 50);
    return () => window.clearInterval(id);
  }, [take?.startMs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving Write (or the page) lets the keyboard go.
  useEffect(() => { if (!active && midiRef.current) { cancelTake(); stopMidi(); } }, [active, stopMidi, cancelTake]);
  useEffect(() => { if (!active && (micRef.current || mic.state === 'connecting')) { cancelTake(); stopMic(); } }, [active, stopMic, cancelTake, mic.state]);
  useEffect(() => () => { micGenRef.current++; metroRef.current?.stop(); midiRef.current?.disconnect(); micRef.current?.stop(); }, []);
  // The mic listens for the cursor track's range (tuning + capo).
  const micTrack = score?.tracks[cursor.track];
  const micRangeKey = micTrack ? `${micTrack.tuning.join(',')}|${micTrack.capo}` : '';
  useEffect(() => {
    if (mic.state === 'on' && micTrack && !recordingRef.current) micRef.current?.setRange(micTrack.tuning, micTrack.capo);
  }, [mic.state, micRangeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The readout: the note heard and the level, ~12 times a second.
  useEffect(() => {
    if (mic.state !== 'on') return;
    const id = window.setInterval(() => {
      const r = micRef.current?.current();
      if (!r) return;
      const level = Math.min(1, Math.max(0, (20 * Math.log10(Math.max(r.level, 1e-5)) + 60) / 54));
      setMic((m) => (m.midi === r.midi && Math.abs(m.level - level) < 0.04 ? m : { ...m, midi: r.midi, level }));
    }, 80);
    return () => window.clearInterval(id);
  }, [mic.state]);

  const typeDigit = useCallback((d: number) => {
    const { fret, entry } = typeFretDigit(entryRef.current, d, Date.now());
    entryRef.current = entry;
    apply((s, c) => setFret(s, c, fret));
  }, [apply]);

  const technique = useCallback((id: Technique | 'x' | 'accent') => {
    if (id === 'x') apply(toggleDead);
    else if (id === 'accent') apply((s, c) => toggleTechnique(s, c, nextAccent(noteAt(s, c))));
    else apply((s, c) => toggleTechnique(s, c, id));
  }, [apply]);

  // The Grace and Chord fields also commit when they lose focus: the iPhone number pad has
  // no return key, and Safari's ✓ above the keyboard only blurs — without this, what was
  // typed would sit in the field unapplied. Unchanged text is a no-op (no undo step);
  // Escape sets `cancelBlurRef` so its blur cancels instead.
  const cancelBlurRef = useRef(false);
  const commitGrace = useCallback((blur = true) => {
    const fret = Number(graceDraft.trim());
    // Empty: only this string's grace goes (Remove takes them all).
    const error = apply((s, c) => (graceDraft.trim() === '' ? clearGrace(s, c) : setGrace(s, c, fret)));
    if (!error && blur) graceRef.current?.blur(); // iOS: put the keyboard away
  }, [apply, graceDraft]);

  const commitChord = useCallback((blur = true) => {
    apply((s, c) => setChord(s, c, chordDraft));
    if (blur) chordRef.current?.blur(); // iOS: put the keyboard away
  }, [apply, chordDraft]);

  const onFieldBlur = useCallback((commitField: (blur: boolean) => void) => {
    if (cancelBlurRef.current) { cancelBlurRef.current = false; return; }
    commitField(false);
  }, []);

  const move = useCallback((m: Move) => {
    entryRef.current = { digits: '', at: 0 };
    apply((s, c) => moveCursor(s, c, m));
  }, [apply]);

  const doUndo = useCallback(() => setHistory((h) => (h ? undo(h) : h)), [setHistory]);
  const doRedo = useCallback(() => setHistory((h) => (h ? redo(h) : h)), [setHistory]);

  const startNew = useCallback((templateId: string, then?: 'chords' | 'ask') => {
    const prev = historyRef.current;
    const prevId = songIdRef.current;
    songIdRef.current = newId('s');
    setHistory(startHistory(blankScore(templateId), START));
    setMessage(prev ? { text: 'Started a new tab. The last one is in the Library.', undo: prev, undoId: prevId } : null);
    if (then === 'chords') setChordsSheet(true);
    if (then === 'ask') setAskSheet(true);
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
  /**
   * The drawn beat of model beat `c` (voice 1). Grace beats are drawn before their beat,
   * so they are counted — in the DRAWN voice, which lags the model by a render after an
   * edit. `lead` asks for the first grace leading into it (where playback starts).
   */
  const modelBeat = useCallback((c: Cursor, lead = false) => {
    const beats = apiRef.current?.score?.tracks[c.track]?.staves[0]?.bars[c.bar]?.voices[0]?.beats;
    if (!beats) return null;
    const runs = drawnGraceRuns(beats.map((b) => Number(b.graceType)));
    const i = alphaTabBeatIndex(runs, c.beat) - (lead ? runs.beats[c.beat]?.graces?.length ?? 0 : 0);
    return beats[i] ?? null;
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
    const voiceIndex = beat.voice.index;
    const atIndex = beat.index;
    // The notated position (playbackStart moves graces and the beats after on-beat graces).
    const atTick = beat.displayStart;
    const drawnRuns = drawnGraceRuns(beat.voice.beats.map((b) => Number(b.graceType)));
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
      // Voice 1: by position (a grace → its beat). Voice 2 (read-only): the voice-1 beat sounding then.
      const modelBar = h.present.score.tracks[h.present.cursor.track]?.bars[barIndex];
      const beatIndex = voiceIndex === 0 ? modelBeatIndex(drawnRuns, atIndex) : beatAtTick(modelBar, atTick);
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
      const b = modelBeat(h ? clampCursor(h.present.score, h.present.cursor) : START, true);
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
    const b = modelBeat(cursor, true);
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
      // An open sheet (Bar and track) keeps the keys: digits there must not type frets.
      if (t?.closest?.('dialog[open]')) return;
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
        h: () => technique('h'),
        v: () => technique('v'),
        x: () => technique('x'),
        c: () => { setPadTab('more'); window.setTimeout(() => chordRef.current?.focus(), 0); },
        '.': () => apply(toggleDot),
        '+': () => apply((s, c) => { const b = beatAt(s, c); return setDuration(s, c, (b && b.dur > 1 ? b.dur / 2 : 1) as Duration); }),
        '-': () => apply((s, c) => { const b = beatAt(s, c); return setDuration(s, c, (b && b.dur < 64 ? b.dur * 2 : 64) as Duration); }),
      };
      const f = keys[e.key];
      if (f) { e.preventDefault(); f(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, history, apply, doRedo, doUndo, move, typeDigit, technique]);

  // The chord field shows the beat's name; it follows the cursor.
  const beatChord = score ? beatAt(score, cursor)?.chord ?? '' : '';
  useEffect(() => { setChordDraft(beatChord); }, [beatChord, cursor.track, cursor.bar, cursor.beat]);
  // The grace field shows the grace fret on the cursor's string (one grace beat only).
  const graceBeats = score ? beatAt(score, cursor)?.graces : undefined;
  const graceHere = graceBeats?.length === 1 ? graceBeats[0].notes.find((n) => n.string === cursor.string)?.fret : undefined;
  useEffect(() => { setGraceDraft(graceHere === undefined ? '' : String(graceHere)); }, [graceHere, cursor.track, cursor.bar, cursor.beat, cursor.string]);

  // ─── empty state ───
  if (!history || !score) {
    return (
      <section className="write-place write-place--empty" aria-labelledby="write-title">
        <Masthead />
        <h1 id="write-title" className="open-place__title">Write</h1>
        <p className="write-intro">Write a tab by hand, or fix one: open a score and choose Edit, start from chords, ask Claude, or start from a blank tab.</p>
        {canEditChart && (
          <button type="button" className="btn-primary write-start" onClick={onEditChart}>
            <Icon name="write" /> Edit the open score
          </button>
        )}
        {/* One primary button: Edit when a score is open, else Start from chords. */}
        <button type="button" className={`${canEditChart ? 'btn-quiet' : 'btn-primary'} write-start`} onClick={() => startNew('guitar', 'chords')}>
          Start from chords
        </button>
        <button type="button" className="btn-quiet write-start" onClick={() => startNew('guitar', 'ask')}>
          Ask Claude to write it
        </button>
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
  const noteHere = current?.notes.find((n) => n.string === cursor.string);
  const fretHere = noteHere?.fret;
  const isOn = (id: Technique | 'x' | 'accent') =>
    id === 'x' ? Boolean(noteHere?.dead)
      : id === 'accent' ? Boolean(noteHere?.fx?.some((f) => f === 'ac' || f === 'hac'))
        : Boolean(noteHere?.fx?.includes(id));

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
          {midiAvailable && (
            <button type="button" className={`btn-quiet write-midi${midi.state === 'on' ? ' write-midi--on' : ''}`}
              aria-pressed={midi.state === 'on'} disabled={midi.state === 'connecting'}
              title={midi.state === 'on' ? 'Stop listening to the MIDI keyboard' : 'Play notes in from a MIDI keyboard'}
              onClick={() => (midi.state === 'on' ? (cancelTake(), stopMidi()) : void startMidi())}>
              {midi.state === 'connecting' ? 'Connecting…' : 'MIDI keyboard'}
            </button>
          )}
          {micAvailable && (
            <button type="button" className={`btn-quiet write-midi write-mic${mic.state === 'on' ? ' write-midi--on' : ''}`}
              aria-pressed={mic.state === 'on'} disabled={mic.state === 'connecting'}
              title={mic.state === 'on' ? 'Stop listening to the microphone' : 'Play or sing single notes into the microphone'}
              onClick={() => (mic.state === 'on' ? (cancelTake(), stopMic()) : void startMic())}>
              {mic.state === 'connecting' ? 'Connecting…' : 'Microphone'}
            </button>
          )}
          <button type="button" className="btn-quiet write-ask" title="Ask Claude to write or change the tab, in plain words"
            onClick={() => setAskSheet(true)}>Ask</button>
          <button type="button" className="btn-quiet write-chords" title="Type a chord progression; it is written as tab"
            onClick={() => setChordsSheet(true)}>Type chords</button>
          <button type="button" className="icon-btn" aria-label="Bar and track" title="Bar and track"
            onClick={() => setBarSheet(true)}><Icon name="settings" /></button>
          <details className="write-more">
            <summary className="btn-quiet">New</summary>
            <div className="write-more__menu">
              {TEMPLATES.map((t) => (
                <button key={t.id} type="button" className="btn-quiet" onClick={() => startNew(t.id)}>{t.label}</button>
              ))}
              {canEditChart && <button type="button" className="btn-quiet" onClick={onEditChart}>Edit the open score</button>}
            </div>
          </details>
          <button type="button" className="btn-primary" onClick={() => onDone(score, songIdRef.current)}>Done</button>
        </div>
      </header>

      <BarSheet open={barSheet} onClose={() => setBarSheet(false)} score={score} cursor={cursor} apply={apply} />
      <ChordsSheet open={chordsSheet} onClose={() => setChordsSheet(false)} score={score} cursor={cursor} onWrite={writeChords} />
      <AskSheet open={askSheet} onClose={() => setAskSheet(false)} onAsk={askClaude} />

      {message && (
        <p role="status" className={`status-line${message.error ? ' error' : ''}`}>
          {message.text}
          {message.undo !== undefined && (
            <button type="button" className="btn-quiet" onClick={() => { if (message.undoId) songIdRef.current = message.undoId; if (message.undo && message.undoId) historyIds.current.set(message.undo, message.undoId); setHistory(message.undo ?? null); setMessage(null); }}>Undo</button>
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

        <aside className={`write-pad write-pad--${padTab}`} aria-label="Keypad">
          <p className="write-pad__where" aria-live="polite">
            {[
              cursorLabel(score, cursor),
              fretHere !== undefined ? `fret ${fretHere}` : '',
              noteDetail(noteHere),
              graceDetail(track?.bars[cursor.bar], cursor.beat),
              current?.chord ?? '',
            ].filter(Boolean).join(' · ')}
          </p>
          {midi.state === 'on' && (
            <p className="write-pad__midi" aria-live="polite">
              {midi.devices.length
                ? `MIDI: ${midi.devices.join(', ')} · each chord gets a ${LENGTH_LABEL[stepLen.dur].toLowerCase()}${stepLen.dots ? ' (dotted)' : ''} on a rest`
                : 'MIDI is on, but no keyboard is connected. Plug one in.'}
              {midi.held.length > 0 && ` · holding ${midi.held.map(midiName).join(' ')}`}
            </p>
          )}
          {mic.state === 'on' && (
            <p className="write-pad__midi write-mic__line" aria-live="off">
              <span className="write-mic__meter" aria-hidden="true"><span style={{ width: `${Math.round(mic.level * 100)}%` }} /></span>
              {`Microphone · ${mic.midi !== null ? `hearing ${midiName(mic.midi)}` : 'listening'} · single notes; headphones keep the click out of the take`}
            </p>
          )}
          {(midi.state === 'on' || mic.state === 'on') && (
            <div className="write-take" role="group" aria-label="Live take">
              {take ? (
                <>
                  <button type="button" className="btn-primary write-take__stop" onClick={stopTake}>
                    <Icon name="stop" size={16} /> Stop
                  </button>
                  <span className="write-take__pos" aria-live="polite" data-take-start={Math.round(take.startMs)}>
                    {take.bar <= 0 ? `Count-in · ${take.beat}` : `Recording · bar ${take.bar} · ${take.beat}`}
                  </span>
                  <button type="button" className="btn-quiet" onClick={cancelTake}>Cancel</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn-quiet write-take__rec" disabled={!midi.devices.length && mic.state !== 'on'}
                    title="A bar of clicks, then play: Stop writes the take from this bar on"
                    onClick={startTake}>
                    <span className="write-take__dot" aria-hidden="true" /> Record from bar {cursor.bar + 1}
                  </button>
                  <label className="write-take__click">
                    <input type="checkbox" checked={clickOn} onChange={(e) => setClickOn(e.target.checked)} /> Click
                  </label>
                </>
              )}
            </div>
          )}
          <div className="view-controls write-pad__tabs" role="tablist" aria-label="Keypad">
            {(['notes', 'more'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={padTab === t}
                className={`btn-view${padTab === t ? ' btn-view--active' : ''}`} onClick={() => setPadTab(t)}>
                {t === 'notes' ? 'Notes' : 'Techniques'}
              </button>
            ))}
          </div>
          <div className="write-pad__notes">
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
                onClick={() => { setStepLen({ dur: d, dots: 0 }); apply((s, c) => setDuration(s, c, d)); }}>
                <LengthGlyph dur={d} />
              </button>
            ))}
            <button type="button" aria-pressed={Boolean(current?.dots)} aria-label="Dotted"
              className={`write-key${current?.dots ? ' write-key--on' : ''}`}
              onClick={() => { setStepLen((x) => ({ ...x, dots: current?.dots ? 0 : 1 })); apply(toggleDot); }}>•</button>
          </div>
          <div className="write-actions">
            <button type="button" className="btn-quiet" onClick={() => apply(clearNote)}>Clear note</button>
            <button type="button" className="btn-quiet" onClick={() => apply(makeRest)}>Rest</button>
            <button type="button" className="btn-quiet" onClick={() => apply((s, c) => insertBeat(s, c, (beatAt(s, c)?.dur ?? 4) as Duration))}>Insert beat</button>
            <button type="button" className="btn-quiet" onClick={() => apply(deleteBeat)}>Delete beat</button>
            <button type="button" className="btn-quiet" onClick={() => apply(insertBar)}>Insert bar</button>
            <button type="button" className="btn-quiet" onClick={() => apply(deleteBar)}>Delete bar</button>
          </div>
          </div>
          <div className="write-pad__more">
            <div className="write-fx" role="group" aria-label="Techniques">
              {TECHNIQUES.map((t) => {
                const on = isOn(t.id);
                const heavy = t.id === 'accent' && noteHere?.fx?.includes('hac');
                return (
                  <button key={t.id} type="button" aria-pressed={on} disabled={!noteHere}
                    aria-label={heavy ? 'Heavy accent' : t.name} title={heavy ? 'Heavy accent' : t.name}
                    className={`write-key${on ? ' write-key--on' : ''}`} onClick={() => technique(t.id)}>
                    {heavy ? '^' : t.label}
                  </button>
                );
              })}
            </div>
            <div className="write-shape">
              <label>
                <span>Bend</span>
                <select value={noteHere?.bend ? (presetOf(noteHere.bend) ?? 'file') : ''} disabled={!noteHere}
                  onChange={(e) => apply((s, c) => setBend(s, c, (e.target.value || null) as BendPresetId | null))}>
                  <option value="">None</option>
                  {noteHere?.bend && !presetOf(noteHere.bend) && (
                    <option value="file" disabled>{`From the file: ${bendLabel(noteHere.bend).replace(/^bend /, '')}`}</option>
                  )}
                  {BEND_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <label>
                <span>Slide</span>
                <select value={noteHere?.slide ?? ''} disabled={!noteHere}
                  onChange={(e) => apply((s, c) => setSlide(s, c, (e.target.value || null) as SlideOut | null))}>
                  <option value="">None</option>
                  {SLIDE_OUTS.map((x) => <option key={x} value={x}>{slideOutWords(x)}</option>)}
                </select>
              </label>
              <label>
                <span>Slide in</span>
                <select value={noteHere?.slideIn ?? ''} disabled={!noteHere}
                  onChange={(e) => apply((s, c) => setSlideIn(s, c, (e.target.value || null) as SlideIn | null))}>
                  <option value="">None</option>
                  {SLIDE_INS.map((x) => <option key={x} value={x}>{slideInWords(x).replace(/^slide in /, '')}</option>)}
                </select>
              </label>
            </div>
            <p className="write-pad__hint">{noteHere ? 'Applies to the note on this string.' : 'Put a note on this string to add a technique.'}</p>
            <form className="write-chord" onSubmit={(e) => { e.preventDefault(); commitGrace(); }}>
              <label htmlFor="write-grace-input">Grace</label>
              <input id="write-grace-input" ref={graceRef} value={graceDraft} placeholder="fret"
                inputMode="numeric" pattern="[0-9]*" maxLength={2} enterKeyHint="done" disabled={!current || current.rest}
                aria-describedby="write-grace-hint"
                onChange={(e) => setGraceDraft(e.target.value.replace(/\D/g, ''))}
                onBlur={() => onFieldBlur(commitGrace)}
                onKeyDown={(e) => { if (e.key === 'Escape') { cancelBlurRef.current = true; setGraceDraft(graceHere === undefined ? '' : String(graceHere)); e.currentTarget.blur(); } }} />
              <button type="submit" className="btn-quiet" disabled={!current || current.rest}>Set</button>
              {Boolean(graceBeats?.length) && (
                <button type="button" className="btn-quiet" onClick={() => { apply(clearGraces); }}>Remove</button>
              )}
            </form>
            <p className="write-pad__hint" id="write-grace-hint">
              {graceBeats && graceBeats.length > 1 ? `${graceDetail(track?.bars[cursor.bar], cursor.beat)} from the file lead into this beat.` : 'A grace note before this beat, on this string.'}
            </p>
            <form className="write-chord" onSubmit={(e) => { e.preventDefault(); commitChord(); }}>
              <label htmlFor="write-chord-input">Chord</label>
              <input id="write-chord-input" ref={chordRef} value={chordDraft} placeholder="Am7"
                autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
                onChange={(e) => setChordDraft(e.target.value)}
                onBlur={() => onFieldBlur(commitChord)}
                onKeyDown={(e) => { if (e.key === 'Escape') { cancelBlurRef.current = true; setChordDraft(beatChord); e.currentTarget.blur(); } }} />
              <button type="submit" className="btn-quiet">Set</button>
              {beatChord && (
                <button type="button" className="btn-quiet" onClick={() => { apply((s, c) => setChord(s, c, '')); }}>Remove</button>
              )}
            </form>
          </div>
        </aside>
      </div>
    </section>
  );
}
