// usePracticeAudio.ts — a recording to practise with: speed, pitch, a loop, a speed trainer. This hook owns the
// Web Audio lifecycle and the settings; audio/practice/ makes the sound and audio/practiceTransport.ts the arithmetic.
//
// One AudioContext per loaded file, closed when another file is loaded or the component unmounts. play()
// calls resume() before its first await, inside the tap, which is what iOS Safari asks for.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeLoop, clampCents, clampPosition, clampRate, clampSemitones, loopOver, moveLoopPoint, NO_LOOP, TRAINER_OFF,
  withLoopEnd, withLoopStart, type LoopPoints, type TrainerSettings,
} from '../audio/practiceTransport';
import { loadRecording, type LoadedRecording } from '../audio/practice/createPracticePlayer';
import type { PlayerSettings, PracticePlayer } from '../audio/practice/practicePlayer';
import { claimPlayback, releasePlayback } from '../shell/audioSession';

export interface PracticeAudioState {
  fileName: string;
  isLoading: boolean;
  isLoaded: boolean;
  isPlaying: boolean;
  /** Seconds in the recording (not slowed or sped up). */
  currentTime: number;
  duration: number;
  /** Lowest and highest sample of each slice of the recording, in pairs. */
  peaks: Float32Array | null;
  playbackRate: number;
  pitchSemitones: number;
  pitchCents: number;
  loop: LoopPoints;
  /** Silence between repeats, seconds. */
  rest: number;
  trainer: TrainerSettings;
  /** 0 to 1. */
  volume: number;
  /** Repeats of the loop so far, and the speed of this one. */
  pass: number;
  passRate: number;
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
  skip: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
  setPitchSemitones: (semitones: number) => void;
  setPitchCents: (cents: number) => void;
  setLoopA: () => void;
  setLoopB: () => void;
  moveLoop: (which: 'start' | 'end', seconds: number) => void;
  loopPassage: (from: number, to: number) => void;
  toggleLoop: () => void;
  clearLoop: () => void;
  setRest: (seconds: number) => void;
  setTrainer: (change: Partial<TrainerSettings>) => void;
  setVolume: (volume: number) => void;
}

const INITIAL: PracticeAudioState = {
  fileName: '', isLoading: false, isLoaded: false, isPlaying: false, currentTime: 0, duration: 0, peaks: null,
  playbackRate: 1, pitchSemitones: 0, pitchCents: 0, loop: NO_LOOP, rest: 0, trainer: TRAINER_OFF, volume: 1,
  pass: 0, passRate: 1, error: null,
};

const TICK_MS = 50;
/** After a pause, time for the fade-out before the context (and its CPU use) is suspended. */
const SUSPEND_AFTER_MS = 300;
const VOLUME_FADE_SECONDS = 0.02;

interface Session {
  ctx: AudioContext;
  recording: LoadedRecording | null;
  starting: Promise<{ player: PracticePlayer; volume: AudioParam }> | null;
  player: PracticePlayer | null;
  volume: AudioParam | null;
  /** Stops a download still in progress. */
  download: AbortController;
  suspendTimer?: ReturnType<typeof setTimeout>;
}

function createContext(): AudioContext {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error('This browser has no Web Audio.');
  // Nothing here has to answer within milliseconds: let the browser use big, safe buffers.
  return new Ctor({ latencyHint: 'playback' });
}

/** The rest and the trainer only mean something in a loop. */
const settingsOf = (s: PracticeAudioState): PlayerSettings => {
  const loop = activeLoop(s.loop);
  const { enabled, to, step, every } = s.trainer;
  return {
    rate: s.playbackRate, semitones: s.pitchSemitones + s.pitchCents / 100, loop,
    rest: loop ? s.rest : 0, trainer: loop && enabled ? { to, step, every } : null,
  };
};
/** Loudness follows the square better than the number itself. */
const gainOf = (volume: number): number => volume * volume;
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
    const player = sessionRef.current?.player;
    return player?.isPlaying ? player.place().seconds : stateRef.current.currentTime;
  }, []);

  /** Go quiet with the playhead at `at` (null: where it is); also cancels a start still in progress. */
  const halt = useCallback((at: number | null) => {
    playId.current++;
    const s = sessionRef.current;
    const to = at ?? position();
    if (s) {
      if (s.player?.isPlaying) s.player.pause();
      clearTimeout(s.suspendTimer);
      s.suspendTimer = setTimeout(() => { void s.ctx.suspend().catch(() => undefined); }, SUSPEND_AFTER_MS);
    }
    holdAudioSession(false);
    patch({ isPlaying: false, currentTime: to });
  }, [holdAudioSession, patch, position]);

  const dispose = useCallback(() => {
    loadId.current++;
    playId.current++;
    holdAudioSession(false);
    const s = sessionRef.current;
    sessionRef.current = null;
    if (!s) return;
    clearTimeout(s.suspendTimer);
    s.download.abort();
    s.ctx.onstatechange = null;
    s.player?.dispose();
    s.recording?.dispose();
    void s.ctx.close().catch(() => undefined);
  }, [holdAudioSession]);

  useEffect(() => dispose, [dispose]);

  const pause = useCallback(() => halt(null), [halt]);

  const load = useCallback(async (name: string, read: (signal: AbortSignal) => Promise<ArrayBuffer>, unreadable: string) => {
    dispose();
    const id = loadId.current;
    patch({ ...INITIAL, volume: stateRef.current.volume, fileName: name, isLoading: true });
    let error: string | null = unreadable;
    try {
      const ctx = createContext();
      const session: Session = { ctx, recording: null, starting: null, player: null, volume: null, download: new AbortController() };
      sessionRef.current = session;
      // A phone call or another app can stop the context: show it as paused.
      ctx.onstatechange = () => { if (session.player?.isPlaying && ctx.state !== 'running') pause(); };
      const bytes = await read(session.download.signal);
      if (id !== loadId.current) return;
      error = `This browser can't play “${name}”. MP3, WAV and M4A work everywhere; OGG needs a recent browser.`;
      const buffer = await ctx.decodeAudioData(bytes);
      if (id !== loadId.current) return;
      error = null;
      const recording = await loadRecording(ctx, buffer);
      if (id !== loadId.current) { recording.dispose(); return; }
      session.recording = recording;
      patch({ isLoading: false, isLoaded: true, duration: buffer.duration, peaks: recording.peaks });
    } catch (e) {
      if (id !== loadId.current) return;
      dispose();
      patch({ isLoading: false, error: error ?? `“${name}” couldn't be opened: ${reasonOf(e)}` });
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
    if (!s?.recording || s.player?.isPlaying) return;
    const id = ++playId.current;
    clearTimeout(s.suspendTimer);
    holdAudioSession(true);
    patch({ error: null });
    try {
      await s.ctx.resume();
      if (sessionRef.current !== s) return;
      s.starting ??= s.recording.createPlayer({
        onEnded: () => halt(0),
        onFailed: (message) => { halt(null); patch({ error: `Playback stopped: ${message}` }); },
      });
      const { player, volume } = await s.starting;
      if (sessionRef.current !== s) return;
      if (!s.player) {
        s.player = player;
        s.volume = volume;
        volume.value = gainOf(stateRef.current.volume);
      }
      if (id !== playId.current) return;
      const st = stateRef.current;
      player.update(settingsOf(st));
      player.play(st.currentTime >= st.duration ? 0 : st.currentTime);
      patch({ isPlaying: true });
    } catch (e) {
      if (!s.player) s.starting = null;
      if (sessionRef.current !== s || id !== playId.current) return;
      holdAudioSession(false);
      patch({ isPlaying: false, error: `Playback couldn't start: ${reasonOf(e)}` });
    }
  }, [halt, holdAudioSession, patch]);

  /** Back to the start: of the loop when one is on, else of the recording. */
  const stop = useCallback(() => {
    halt(activeLoop(stateRef.current.loop)?.start ?? 0);
    sessionRef.current?.player?.stop();
    patch({ pass: 0, passRate: stateRef.current.playbackRate });
  }, [halt, patch]);

  const seek = useCallback((seconds: number) => {
    const st = stateRef.current;
    if (!st.isLoaded) return;
    const to = clampPosition(seconds, st.duration);
    sessionRef.current?.player?.seek(to);
    patch({ currentTime: to });
  }, [patch]);
  const skip = useCallback((seconds: number) => seek(position() + seconds), [position, seek]);

  /** Change speed, pitch or loop; playback goes on from where it is. */
  const change = useCallback((next: Partial<PracticeAudioState>) => {
    patch(next);
    sessionRef.current?.player?.update(settingsOf(stateRef.current));
  }, [patch]);

  const setPlaybackRate = useCallback((rate: number) => change({ playbackRate: clampRate(rate) }), [change]);
  const setPitchSemitones = useCallback((n: number) => change({ pitchSemitones: clampSemitones(n) }), [change]);
  const setPitchCents = useCallback((n: number) => change({ pitchCents: clampCents(n) }), [change]);
  const setRest = useCallback((seconds: number) => change({ rest: Math.max(0, seconds) }), [change]);
  const setTrainer = useCallback((next: Partial<TrainerSettings>) => {
    const trainer = { ...stateRef.current.trainer, ...next };
    change({ trainer: { ...trainer, to: clampRate(trainer.to) } });
  }, [change]);

  const changeLoop = useCallback((loop: LoopPoints) => change({ loop, error: null }), [change]);
  const setLoopA = useCallback(() => {
    if (stateRef.current.isLoaded) changeLoop(withLoopStart(stateRef.current.loop, position()));
  }, [changeLoop, position]);
  const setLoopB = useCallback(() => {
    if (!stateRef.current.isLoaded) return;
    const loop = withLoopEnd(stateRef.current.loop, position());
    if (loop) changeLoop(loop);
    else patch({ error: 'B has to come after A. Move on from A, then set B.' });
  }, [changeLoop, patch, position]);
  const moveLoop = useCallback((which: 'start' | 'end', seconds: number) => {
    const st = stateRef.current;
    changeLoop(moveLoopPoint(st.loop, which, seconds, st.duration));
  }, [changeLoop]);
  const loopPassage = useCallback((from: number, to: number) => {
    const loop = loopOver(from, to, stateRef.current.duration);
    if (!loop) return;
    changeLoop(loop);
    seek(loop.start!);
  }, [changeLoop, seek]);
  const toggleLoop = useCallback(() => {
    const { loop } = stateRef.current;
    if (loop.start !== null && loop.end !== null) changeLoop({ ...loop, enabled: !loop.enabled });
  }, [changeLoop]);
  const clearLoop = useCallback(() => changeLoop(NO_LOOP), [changeLoop]);

  const setVolume = useCallback((volume: number) => {
    const to = Math.min(1, Math.max(0, volume));
    patch({ volume: to });
    const s = sessionRef.current;
    s?.volume?.setTargetAtTime(gainOf(to), s.ctx.currentTime, VOLUME_FADE_SECONDS);
  }, [patch]);

  // The playhead.
  const { isPlaying } = state;
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setInterval(() => {
      const player = sessionRef.current?.player;
      if (!player?.isPlaying) return;
      const place = player.place();
      patch({ currentTime: place.seconds, pass: place.pass, ...(place.rate > 0 ? { passRate: place.rate } : {}) });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [isPlaying, patch]);

  return {
    ...state, loadFile, loadUrl, play, pause, stop, seek, skip, setPlaybackRate, setPitchSemitones, setPitchCents,
    setLoopA, setLoopB, moveLoop, loopPassage, toggleLoop, clearLoop, setRest, setTrainer, setVolume,
  };
}
