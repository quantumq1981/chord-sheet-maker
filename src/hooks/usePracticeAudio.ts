// usePracticeAudio.ts — a recording to practise with: speed and pitch changed separately (Signalsmith
// Stretch in an AudioWorklet), with an A-B loop. This hook owns the Web Audio lifecycle; the arithmetic is
// audio/practiceTransport.ts and the worklet loader audio/stretchNode.ts.
//
// One AudioContext per loaded file, closed when another file is loaded or the component unmounts. play()
// calls resume() before its first await, inside the tap, which is what iOS Safari asks for.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeLoop, clampPosition, clampRate, clampSemitones, entryPosition, positionAt, withLoopEnd, withLoopStart,
  type ClockAnchor, type LoopPoints,
} from '../audio/practiceTransport';
import { createStretchNode, type StretchNode } from '../audio/stretchNode';
import { claimPlayback, releasePlayback } from '../shell/audioSession';

export interface PracticeAudioState {
  fileName: string;
  isLoading: boolean;
  isLoaded: boolean;
  isPlaying: boolean;
  /** Seconds in the recording (not slowed or sped up). */
  currentTime: number;
  duration: number;
  playbackRate: number;
  pitchSemitones: number;
  loopEnabled: boolean;
  loopStart: number | null;
  loopEnd: number | null;
  error: string | null;
}

export interface PracticeAudio extends PracticeAudioState {
  loadFile: (file: File) => Promise<void>;
  /** An audio file on the web; its site has to allow web pages to read it. */
  loadUrl: (url: string, name: string) => Promise<void>;
  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  seek: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
  setPitchSemitones: (semitones: number) => void;
  setLoopA: () => void;
  setLoopB: () => void;
  toggleLoop: () => void;
  clearLoop: () => void;
}

const INITIAL: PracticeAudioState = {
  fileName: '', isLoading: false, isLoaded: false, isPlaying: false, currentTime: 0, duration: 0,
  playbackRate: 1, pitchSemitones: 0, loopEnabled: false, loopStart: null, loopEnd: null, error: null,
};

/** Starts and seeks are scheduled this far ahead: more than the node's latency, so the attack isn't lost. */
const START_LEAD_SECONDS = 0.1;
const TICK_MS = 50;
/** After a pause, time for the node's tail to fade before the context (and its CPU use) is suspended. */
const SUSPEND_AFTER_MS = 300;

interface Session {
  ctx: AudioContext;
  /** Dropped once the node has the samples. */
  buffer: AudioBuffer | null;
  nodePromise: Promise<StretchNode> | null;
  node: StretchNode | null;
  /** Set while playing. */
  anchor: ClockAnchor | null;
  /** Stops a download still in progress. */
  download: AbortController;
  suspendTimer?: ReturnType<typeof setTimeout>;
}

function createContext(): AudioContext {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error('This browser has no Web Audio.');
  return new Ctor();
}

const loopOf = (s: PracticeAudioState): LoopPoints => ({ enabled: s.loopEnabled, start: s.loopStart, end: s.loopEnd });
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function usePracticeAudio(): PracticeAudio {
  const [state, setState] = useState<PracticeAudioState>(INITIAL);
  // The latest state for the actions, which stay stable and may run several times between renders.
  const stateRef = useRef(state);
  const patch = useCallback((change: Partial<PracticeAudioState>) => {
    stateRef.current = { ...stateRef.current, ...change };
    setState(stateRef.current);
  }, []);

  const sessionRef = useRef<Session | null>(null);
  /** Bumped by whatever makes a load or a start still in progress out of date. */
  const loadId = useRef(0);
  const playId = useRef(0);

  const claimed = useRef(false);
  const holdAudioSession = useCallback((hold: boolean) => {
    if (hold === claimed.current) return;
    claimed.current = hold;
    if (hold) claimPlayback(); else releasePlayback();
  }, []);

  /** The position heard now. */
  const position = useCallback((): number => {
    const s = sessionRef.current;
    const st = stateRef.current;
    if (!s?.anchor) return st.currentTime;
    return positionAt(s.anchor, s.ctx.currentTime, activeLoop(loopOf(st)), st.duration);
  }, []);

  /** Tell the node to play from `from` with the current speed, pitch and loop. */
  const scheduleFrom = useCallback((from: number, lead: number) => {
    const s = sessionRef.current;
    if (!s?.node) return;
    const st = stateRef.current;
    const loop = activeLoop(loopOf(st));
    const input = entryPosition(from, loop);
    const at = s.ctx.currentTime + lead;
    s.anchor = { at, position: input, rate: st.playbackRate };
    void s.node.schedule({
      active: true, output: at, input, rate: st.playbackRate, semitones: st.pitchSemitones,
      loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0,
    });
    patch({ currentTime: input });
  }, [patch]);

  /** Go quiet with the playhead at `at`; also cancels a start still in progress. */
  const halt = useCallback((at: number) => {
    playId.current++;
    const s = sessionRef.current;
    if (s) {
      if (s.anchor) void s.node?.schedule({ active: false, output: s.ctx.currentTime, input: at });
      s.anchor = null;
      clearTimeout(s.suspendTimer);
      s.suspendTimer = setTimeout(() => { void s.ctx.suspend().catch(() => undefined); }, SUSPEND_AFTER_MS);
    }
    holdAudioSession(false);
    patch({ isPlaying: false, currentTime: at });
  }, [holdAudioSession, patch]);

  const dispose = useCallback(() => {
    loadId.current++;
    playId.current++;
    holdAudioSession(false);
    const s = sessionRef.current;
    sessionRef.current = null;
    if (!s) return;
    clearTimeout(s.suspendTimer);
    s.download.abort();
    s.anchor = null;
    s.ctx.onstatechange = null;
    s.node?.disconnect();
    void s.ctx.close().catch(() => undefined);
  }, [holdAudioSession]);

  useEffect(() => dispose, [dispose]);

  const pause = useCallback(() => halt(position()), [halt, position]);

  const load = useCallback(async (name: string, read: (signal: AbortSignal) => Promise<ArrayBuffer>, unreadable: string) => {
    dispose();
    const id = loadId.current;
    patch({ ...INITIAL, fileName: name, isLoading: true });
    let error = unreadable;
    try {
      const ctx = createContext();
      const session: Session = { ctx, buffer: null, nodePromise: null, node: null, anchor: null, download: new AbortController() };
      sessionRef.current = session;
      // A phone call or another app can stop the context: show it as paused.
      ctx.onstatechange = () => { if (session.anchor && ctx.state !== 'running') pause(); };
      const bytes = await read(session.download.signal);
      if (id !== loadId.current) return;
      error = `This browser can't play “${name}”. MP3, WAV and M4A work everywhere; OGG needs a recent browser.`;
      const buffer = await ctx.decodeAudioData(bytes);
      if (id !== loadId.current) return;
      session.buffer = buffer;
      patch({ isLoading: false, isLoaded: true, duration: buffer.duration });
    } catch {
      if (id !== loadId.current) return;
      dispose();
      patch({ isLoading: false, error });
    }
  }, [dispose, patch, pause]);

  const loadFile = useCallback(
    (file: File) => load(file.name, () => file.arrayBuffer(), `“${file.name}” couldn't be read.`),
    [load],
  );
  const loadUrl = useCallback((url: string, name: string) => load(name, async (signal) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.arrayBuffer();
  }, `“${name}” couldn't be downloaded. The site may not let other pages load its files: save it to this device, then choose it as a recording.`), [load]);

  const play = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || !stateRef.current.isLoaded || s.anchor) return;
    const id = ++playId.current;
    clearTimeout(s.suspendTimer);
    holdAudioSession(true);
    patch({ error: null });
    try {
      await s.ctx.resume();
      if (sessionRef.current !== s) return;
      if (s.buffer) s.nodePromise ??= createStretchNode(s.ctx, s.buffer);
      const node = await s.nodePromise;
      if (!node || sessionRef.current !== s) return;
      if (!s.node) {
        s.node = node;
        s.buffer = null;
        node.connect(s.ctx.destination);
      }
      if (id !== playId.current) return;
      const st = stateRef.current;
      patch({ isPlaying: true });
      scheduleFrom(st.currentTime >= st.duration ? 0 : st.currentTime, START_LEAD_SECONDS);
    } catch (e) {
      if (!s.node) s.nodePromise = null;
      if (sessionRef.current !== s || id !== playId.current) return;
      holdAudioSession(false);
      patch({ isPlaying: false, error: `Playback couldn't start: ${reasonOf(e)}` });
    }
  }, [holdAudioSession, patch, scheduleFrom]);

  /** Back to the start: of the loop when one is on, else of the recording. */
  const stop = useCallback(() => halt(activeLoop(loopOf(stateRef.current))?.start ?? 0), [halt]);

  const seek = useCallback((seconds: number) => {
    const st = stateRef.current;
    if (!st.isLoaded) return;
    const to = clampPosition(seconds, st.duration);
    if (sessionRef.current?.anchor) scheduleFrom(to, START_LEAD_SECONDS);
    else patch({ currentTime: to });
  }, [patch, scheduleFrom]);

  /** Change speed, pitch or loop, from where playback is now (read before the change). */
  const change = useCallback((next: Partial<PracticeAudioState>) => {
    const from = position();
    patch(next);
    if (sessionRef.current?.anchor) scheduleFrom(from, 0);
  }, [patch, position, scheduleFrom]);

  const changeLoop = useCallback((loop: LoopPoints) => {
    change({ loopEnabled: loop.enabled, loopStart: loop.start, loopEnd: loop.end, error: null });
  }, [change]);

  const setPlaybackRate = useCallback((rate: number) => change({ playbackRate: clampRate(rate) }), [change]);
  const setPitchSemitones = useCallback((n: number) => change({ pitchSemitones: clampSemitones(n) }), [change]);
  const setLoopA = useCallback(() => {
    if (stateRef.current.isLoaded) changeLoop(withLoopStart(loopOf(stateRef.current), position()));
  }, [changeLoop, position]);
  const setLoopB = useCallback(() => {
    if (!stateRef.current.isLoaded) return;
    const loop = withLoopEnd(loopOf(stateRef.current), position());
    if (loop) changeLoop(loop);
    else patch({ error: 'B has to come after A. Move on from A, then set B.' });
  }, [changeLoop, patch, position]);
  const toggleLoop = useCallback(() => {
    const loop = loopOf(stateRef.current);
    if (loop.start !== null && loop.end !== null) changeLoop({ ...loop, enabled: !loop.enabled });
  }, [changeLoop]);
  const clearLoop = useCallback(() => changeLoop({ enabled: false, start: null, end: null }), [changeLoop]);

  // The playhead, and the end of the recording (the node itself just goes on in silence).
  const { isPlaying } = state;
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setInterval(() => {
      const st = stateRef.current;
      const now = position();
      if (now >= st.duration && !activeLoop(loopOf(st))) halt(0);
      else patch({ currentTime: now });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [isPlaying, halt, patch, position]);

  return {
    ...state, loadFile, loadUrl, play, pause, stop, seek, setPlaybackRate, setPitchSemitones, setLoopA, setLoopB,
    toggleLoop, clearLoop,
  };
}
