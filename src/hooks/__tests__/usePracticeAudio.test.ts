import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRecording, type LoadedRecording } from '../../audio/practice/createPracticePlayer';
import type { PlayerEvents, PracticePlayer } from '../../audio/practice/practicePlayer';
import { usePracticeAudio } from '../usePracticeAudio';

vi.mock('../../audio/practice/createPracticePlayer', () => ({ loadRecording: vi.fn() }));

/** An AudioContext whose state the test sets. */
class FakeContext {
  static all: FakeContext[] = [];
  static decode: () => Promise<unknown> = async () => ({ duration: 60 });
  currentTime = 0;
  state = 'suspended';
  onstatechange: (() => void) | null = null;
  constructor(readonly options?: AudioContextOptions) { FakeContext.all.push(this); }
  decodeAudioData() { return FakeContext.decode(); }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; this.onstatechange?.(); }
  async close() { this.state = 'closed'; }
}

/** The player's outside; the real one is tested in audio/practice. `at` is what it says is being heard. */
const makePlayer = () => {
  const p = {
    isPlaying: false, at: { seconds: 0, pass: 0, rate: 1 },
    play: vi.fn((seconds: number) => { p.isPlaying = true; p.at.seconds = seconds; }),
    pause: vi.fn(() => { p.isPlaying = false; return p.at; }),
    stop: vi.fn(() => { p.isPlaying = false; }),
    seek: vi.fn((seconds: number) => { p.at.seconds = seconds; }),
    update: vi.fn(), dispose: vi.fn(), place: () => p.at,
  };
  return p;
};
let player: ReturnType<typeof makePlayer>;
let events: PlayerEvents;
let createPlayer: ReturnType<typeof vi.fn<LoadedRecording['createPlayer']>>;
const volume = { value: 1, setTargetAtTime: vi.fn() };
const disposeRecording = vi.fn();
const file = (name = 'song.mp3') => ({ name, arrayBuffer: async () => new ArrayBuffer(8) }) as unknown as File;
const ctx = () => FakeContext.all[FakeContext.all.length - 1];

function setup() {
  const hook = renderHook(() => usePracticeAudio());
  const run = async (action: () => unknown) => { await act(async () => { await action(); }); };
  /** The recording moves on to `seconds`. */
  const hear = async (at: Partial<ReturnType<typeof makePlayer>['at']>) => {
    await act(async () => { Object.assign(player.at, at); await vi.advanceTimersByTimeAsync(60); });
  };
  return { ...hook, run, hear, audio: () => hook.result.current };
}
const lastUpdate = () => player.update.mock.lastCall![0];

beforeEach(() => {
  vi.useFakeTimers();
  FakeContext.all = [];
  FakeContext.decode = async () => ({ duration: 60 });
  player = makePlayer();
  disposeRecording.mockClear();
  volume.setTargetAtTime.mockClear();
  createPlayer = vi.fn<LoadedRecording['createPlayer']>(async (e) => {
    events = e;
    return { player: player as unknown as PracticePlayer, volume: volume as unknown as AudioParam };
  });
  vi.mocked(loadRecording).mockReset().mockImplementation(async () => ({ peaks: new Float32Array(8), createPlayer, dispose: disposeRecording }));
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('usePracticeAudio', () => {
  it('loads with big safe buffers, plays, follows what is heard, and pauses there', async () => {
    const { audio, run, hear } = setup();
    await run(() => audio().loadFile(file()));
    expect(audio()).toMatchObject({ fileName: 'song.mp3', isLoaded: true, isLoading: false, duration: 60 });
    expect(audio().peaks).toHaveLength(8);
    expect(ctx().options).toEqual({ latencyHint: 'playback' });
    await run(() => audio().setPlaybackRate(0.5));
    expect(createPlayer).not.toHaveBeenCalled();
    await run(() => audio().play());
    expect(ctx().state).toBe('running');
    expect(lastUpdate()).toEqual({ rate: 0.5, semitones: 0, loop: null, rest: 0, trainer: null });
    expect(player.play).toHaveBeenLastCalledWith(0);
    await hear({ seconds: 5 });
    expect(audio().currentTime).toBe(5);
    await run(() => audio().pause());
    expect(audio()).toMatchObject({ isPlaying: false, currentTime: 5 });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(ctx().state).toBe('suspended');
    await run(() => audio().play());
    expect(player.play).toHaveBeenLastCalledWith(5);
    expect(createPlayer).toHaveBeenCalledTimes(1);
  });

  it('passes every setting on: speed, semitones and cents, loop, rest, trainer', async () => {
    const { audio, run, hear } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await run(() => audio().setPitchSemitones(-3));
    await run(() => audio().setPitchCents(25));
    expect(lastUpdate().semitones).toBeCloseTo(-2.75);
    await hear({ seconds: 10 });
    await run(() => audio().setLoopA());
    await hear({ seconds: 14 });
    await run(() => audio().setLoopB());
    expect(audio().loop).toEqual({ enabled: true, start: 10, end: 14 });
    await run(() => audio().setRest(2));
    await run(() => audio().setPlaybackRate(0.7));
    await run(() => audio().setTrainer({ enabled: true, step: 0.1 }));
    expect(lastUpdate()).toMatchObject({ rate: 0.7, loop: { start: 10, end: 14 }, rest: 2, trainer: { to: 1, step: 0.1, every: 2 } });
    await hear({ pass: 3, rate: 0.8 });
    expect(audio()).toMatchObject({ pass: 3, passRate: 0.8 });
    await hear({ rate: 0 }); // a rest
    expect(audio().passRate).toBe(0.8);
    await run(() => audio().moveLoop('end', 13.5));
    expect(lastUpdate().loop).toEqual({ start: 10, end: 13.5 });
    await run(() => audio().toggleLoop());
    expect(lastUpdate().loop).toBeNull();
    await run(() => audio().clearLoop());
    expect(audio().loop.start).toBeNull();
  });

  it('loops a dragged passage and goes to its start; stop goes back there too', async () => {
    const { audio, run, hear } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await run(() => audio().loopPassage(30, 20));
    expect(audio()).toMatchObject({ loop: { enabled: true, start: 20, end: 30 }, currentTime: 20 });
    expect(player.seek).toHaveBeenLastCalledWith(20);
    await hear({ seconds: 25 });
    await run(() => audio().pause());
    expect(player.stop).not.toHaveBeenCalled(); // a pause keeps the trainer's count
    await run(() => audio().stop());
    expect(audio()).toMatchObject({ isPlaying: false, currentTime: 20, pass: 0 });
    expect(player.stop).toHaveBeenCalled();
  });

  it('skips from what is heard, inside the recording', async () => {
    const { audio, run, hear } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await hear({ seconds: 3 });
    await run(() => audio().skip(-5));
    expect(player.seek).toHaveBeenLastCalledWith(0);
    await run(() => audio().skip(99));
    expect(player.seek).toHaveBeenLastCalledWith(60);
  });

  it('starts again from the top after the end', async () => {
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await run(() => { player.isPlaying = false; events.onEnded(); });
    expect(audio()).toMatchObject({ isPlaying: false, currentTime: 0 });
    await run(() => audio().play());
    expect(audio().isPlaying).toBe(true);
  });

  it('changes the volume smoothly and keeps it for the next recording', async () => {
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().setVolume(0.5));
    await run(() => audio().play());
    expect(volume.value).toBe(0.25);
    await run(() => audio().setVolume(2));
    expect(volume.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, expect.any(Number));
    await run(() => audio().setVolume(0.5));
    await run(() => audio().loadFile(file('next.mp3')));
    expect(audio()).toMatchObject({ fileName: 'next.mp3', volume: 0.5, playbackRate: 1 });
  });

  it('says so when B is before A', async () => {
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().seek(10));
    await run(() => audio().setLoopA());
    await run(() => audio().seek(5));
    await run(() => audio().setLoopB());
    expect(audio().error).toMatch(/after A/);
    expect(audio().loop).toMatchObject({ start: 10, end: null });
  });

  it('reports a file it cannot decode, or an engine that fails, and closes the context', async () => {
    FakeContext.decode = async () => { throw new Error('bad'); };
    const { audio, run } = setup();
    await run(() => audio().loadFile(file('notes.mp3')));
    expect(audio()).toMatchObject({ isLoaded: false, isLoading: false });
    expect(audio().error).toMatch(/can't play “notes\.mp3”/);
    expect(ctx().state).toBe('closed');
    FakeContext.decode = async () => ({ duration: 60 });
    vi.mocked(loadRecording).mockRejectedValueOnce(new Error('no worker'));
    await run(() => audio().loadFile(file('fine.mp3')));
    expect(audio().error).toMatch(/fine\.mp3.*no worker/);
  });

  it('stops and says why when the engine breaks while playing', async () => {
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await run(() => events.onFailed('out of memory'));
    expect(audio()).toMatchObject({ isPlaying: false, error: 'Playback stopped: out of memory' });
  });

  it('loads a link, says so when it cannot be downloaded, and stops a download it no longer needs', async () => {
    const { audio, run, unmount } = setup();
    const fetcher = vi.fn(async (_url: string, _init: { signal: AbortSignal }) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    vi.stubGlobal('fetch', fetcher);
    await run(() => audio().loadUrl('https://x.org/a.mp3', 'A song'));
    expect(audio()).toMatchObject({ fileName: 'A song', isLoaded: true });
    fetcher.mockResolvedValueOnce({ ok: false, arrayBuffer: async () => new ArrayBuffer(0) });
    await run(() => audio().loadUrl('https://x.org/gone.mp3', 'Gone'));
    expect(audio()).toMatchObject({ isLoaded: false });
    expect(audio().error).toMatch(/Gone.*downloaded/);
    fetcher.mockReturnValueOnce(new Promise(() => undefined));
    await act(async () => { void audio().loadUrl('https://x.org/slow.mp3', 'Slow'); });
    const { signal } = fetcher.mock.lastCall![1];
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it('keeps the newer file when an older one finishes late, and frees the older one', async () => {
    let finishFirst: (r: LoadedRecording) => void = () => undefined;
    vi.mocked(loadRecording).mockImplementationOnce(() => new Promise((r) => { finishFirst = r; }));
    const { audio, run } = setup();
    await act(async () => { void audio().loadFile(file('old.mp3')); });
    await run(() => audio().loadFile(file('new.mp3')));
    const late = vi.fn();
    await run(() => finishFirst({ peaks: new Float32Array(2), createPlayer, dispose: late }));
    expect(audio()).toMatchObject({ fileName: 'new.mp3', isLoaded: true });
    expect(audio().peaks).toHaveLength(8);
    expect(late).toHaveBeenCalled();
    expect(FakeContext.all[0].state).toBe('closed');
  });

  it('does not start when paused while the engine was still loading', async () => {
    let ready: () => void = () => undefined;
    const made = createPlayer.getMockImplementation()!;
    createPlayer.mockImplementation((e) => new Promise((r) => { ready = () => void made(e).then(r); }));
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await act(async () => { void audio().play(); });
    await run(() => audio().pause());
    await run(() => ready());
    expect(audio().isPlaying).toBe(false);
    expect(player.play).not.toHaveBeenCalled();
    await run(() => audio().play());
    expect(audio().isPlaying).toBe(true);
    expect(createPlayer).toHaveBeenCalledTimes(1);
  });

  it('can be tried again after the engine failed to start', async () => {
    createPlayer.mockRejectedValueOnce(new Error('no worklet'));
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    expect(audio()).toMatchObject({ isPlaying: false });
    expect(audio().error).toMatch(/no worklet/);
    await run(() => audio().play());
    expect(audio()).toMatchObject({ isPlaying: true, error: null });
  });

  it('shows paused when the system interrupts, and cleans up on unmount', async () => {
    const { audio, run, hear, unmount } = setup();
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { audioSession: session }));
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    expect(session.type).toBe('playback');
    await hear({ seconds: 3 });
    await run(() => { ctx().state = 'interrupted'; ctx().onstatechange?.(); });
    expect(audio()).toMatchObject({ isPlaying: false, currentTime: 3 });
    expect(session.type).toBe('auto');
    await run(() => audio().play());
    unmount();
    expect(session.type).toBe('auto');
    expect(player.dispose).toHaveBeenCalled();
    expect(ctx().state).toBe('closed');
  });
});
