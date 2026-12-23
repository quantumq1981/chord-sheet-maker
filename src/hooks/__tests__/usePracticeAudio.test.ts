import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStretchNode, type StretchNode } from '../../audio/stretchNode';
import { usePracticeAudio } from '../usePracticeAudio';

vi.mock('../../audio/stretchNode', () => ({ createStretchNode: vi.fn() }));

/** An AudioContext whose clock the test moves. */
class FakeContext {
  static all: FakeContext[] = [];
  static decode: () => Promise<unknown> = async () => ({ duration: 60 });
  currentTime = 0;
  state = 'suspended';
  destination = {};
  onstatechange: (() => void) | null = null;
  constructor() { FakeContext.all.push(this); }
  decodeAudioData() { return FakeContext.decode(); }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; this.onstatechange?.(); }
  async close() { this.state = 'closed'; }
}

const makeNode = () => ({ connect: vi.fn(), disconnect: vi.fn(), schedule: vi.fn(async () => undefined) });
let node: ReturnType<typeof makeNode>;
const file = (name = 'song.mp3') => ({ name, arrayBuffer: async () => new ArrayBuffer(8) }) as unknown as File;
const ctx = () => FakeContext.all[FakeContext.all.length - 1];

function setup() {
  const hook = renderHook(() => usePracticeAudio());
  const run = async (action: () => unknown) => { await act(async () => { await action(); }); };
  const wait = async (seconds: number) => {
    await act(async () => { ctx().currentTime += seconds; await vi.advanceTimersByTimeAsync(60); });
  };
  return { ...hook, run, wait, audio: () => hook.result.current };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeContext.all = [];
  FakeContext.decode = async () => ({ duration: 60 });
  node = makeNode();
  vi.mocked(createStretchNode).mockReset().mockImplementation(async () => node as unknown as StretchNode);
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('usePracticeAudio', () => {
  it('loads, plays, follows the clock at the chosen speed, and pauses', async () => {
    const { audio, run, wait } = setup();
    await run(() => audio().loadFile(file()));
    expect(audio()).toMatchObject({ fileName: 'song.mp3', isLoaded: true, isLoading: false, duration: 60 });
    expect(createStretchNode).not.toHaveBeenCalled();
    await run(() => audio().setPlaybackRate(0.5));
    await run(() => audio().play());
    expect(node.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ active: true, input: 0, rate: 0.5 }));
    await wait(10.1);
    expect(audio().currentTime).toBeCloseTo(5);
    await run(() => audio().pause());
    expect(audio()).toMatchObject({ isPlaying: false });
    expect(audio().currentTime).toBeCloseTo(5);
    expect(node.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ active: false }));
  });

  it('changes speed and pitch from where playback is', async () => {
    const { audio, run, wait } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    await wait(4.1);
    await run(() => audio().setPitchSemitones(-3));
    const last = node.schedule.mock.lastCall as unknown as [{ input: number; semitones: number }];
    expect(last[0].input).toBeCloseTo(4);
    expect(last[0].semitones).toBe(-3);
  });

  it('loops from B to A, and stops at the end without a loop', async () => {
    const { audio, run, wait } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().seek(10));
    await run(() => audio().setLoopA());
    await run(() => audio().seek(14));
    await run(() => audio().setLoopB());
    expect(audio()).toMatchObject({ loopEnabled: true, loopStart: 10, loopEnd: 14 });
    await run(() => audio().play());
    expect(node.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ input: 10, loopStart: 10, loopEnd: 14 }));
    await wait(5.1);
    expect(audio().currentTime).toBeCloseTo(11);
    await run(() => audio().clearLoop());
    expect(node.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ loopStart: 0, loopEnd: 0 }));
    await wait(60);
    expect(audio()).toMatchObject({ isPlaying: false, currentTime: 0 });
  });

  it('says so when B is before A', async () => {
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().seek(10));
    await run(() => audio().setLoopA());
    await run(() => audio().seek(5));
    await run(() => audio().setLoopB());
    expect(audio().error).toMatch(/after A/);
    expect(audio()).toMatchObject({ loopStart: 10, loopEnd: null });
  });

  it('reports a file it cannot decode and closes the context', async () => {
    FakeContext.decode = async () => { throw new Error('bad'); };
    const { audio, run } = setup();
    await run(() => audio().loadFile(file('notes.mp3')));
    expect(audio()).toMatchObject({ isLoaded: false, isLoading: false });
    expect(audio().error).toMatch(/notes\.mp3/);
    expect(ctx().state).toBe('closed');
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

  it('keeps the newer file when an older one finishes decoding late', async () => {
    let finishFirst: (b: unknown) => void = () => undefined;
    FakeContext.decode = () => new Promise((r) => { finishFirst = r; });
    const { audio, run } = setup();
    await act(async () => { void audio().loadFile(file('old.mp3')); });
    FakeContext.decode = async () => ({ duration: 30 });
    await run(() => audio().loadFile(file('new.mp3')));
    await run(() => finishFirst({ duration: 99 }));
    expect(audio()).toMatchObject({ fileName: 'new.mp3', duration: 30 });
    expect(FakeContext.all[0].state).toBe('closed');
  });

  it('does not start when paused while the engine was still loading', async () => {
    let ready: (n: StretchNode) => void = () => undefined;
    vi.mocked(createStretchNode).mockImplementation(() => new Promise((r) => { ready = r; }));
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await act(async () => { void audio().play(); });
    await run(() => audio().pause());
    await run(() => ready(node as unknown as StretchNode));
    expect(audio().isPlaying).toBe(false);
    expect(node.schedule).not.toHaveBeenCalled();
    await run(() => audio().play());
    expect(audio().isPlaying).toBe(true);
    expect(createStretchNode).toHaveBeenCalledTimes(1);
  });

  it('can be tried again after the engine failed to start', async () => {
    vi.mocked(createStretchNode).mockRejectedValueOnce(new Error('no worklet'));
    const { audio, run } = setup();
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    expect(audio()).toMatchObject({ isPlaying: false });
    expect(audio().error).toMatch(/no worklet/);
    await run(() => audio().play());
    expect(audio()).toMatchObject({ isPlaying: true, error: null });
  });

  it('shows paused when the system interrupts, and cleans up on unmount', async () => {
    const { audio, run, wait, unmount } = setup();
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { audioSession: session }));
    await run(() => audio().loadFile(file()));
    await run(() => audio().play());
    expect(session.type).toBe('playback');
    await wait(3.1);
    await run(() => { ctx().state = 'interrupted'; ctx().onstatechange?.(); });
    expect(audio().isPlaying).toBe(false);
    expect(session.type).toBe('auto');
    await run(() => audio().play());
    unmount();
    expect(session.type).toBe('auto');
    expect(node.disconnect).toHaveBeenCalled();
    expect(ctx().state).toBe('closed');
  });
});
