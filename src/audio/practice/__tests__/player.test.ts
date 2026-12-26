// @vitest-environment node
// The whole player without a browser: the real renderer and the real audio-thread queue, joined by the real
// controller, and what would come out of the speaker, callback by callback.
import { describe, expect, it, vi } from 'vitest';
import { PlayQueue, type QueueCommand, type QueueEvent } from '../playQueue';
import { PracticePlayer, type PlayerNode, type PlayerSettings, type PlayerWorker } from '../practicePlayer';
import { PracticeRenderer } from '../practiceRenderer';
import { CEILING } from '../levels';
import type { RenderReply, RenderRequest } from '../workerProtocol';
import { biggestStep, frequency, noise, peakOf, rms, seconds, SR, tone } from './signals';

const NORMAL: PlayerSettings = { rate: 1, semitones: 0, loop: null, rest: 0, trainer: null };

async function rig(source: Float32Array, latency = 0) {
  const clock = { currentTime: 0, sampleRate: SR, outputLatency: latency };
  const events = { onEnded: vi.fn(), onFailed: vi.fn() };
  const slow = { on: false };
  const worker: PlayerWorker & { held: RenderRequest[] } = {
    held: [], onmessage: null, terminate: vi.fn(),
    postMessage(m) { if (slow.on) this.held.push(m); else work = work.then(() => renderer.handle(m)); },
  };
  let work = Promise.resolve();
  /** Until the worker has answered everything, and what its answers asked for. */
  const settle = async () => { for (let seen; seen !== work;) { seen = work; await seen; } };
  const renderer = new PracticeRenderer((m: RenderReply) => worker.onmessage?.({ data: m }));
  await renderer.handle({ type: 'load', channels: [source], sampleRate: SR });
  const queue = new PlayQueue(SR, (e: QueueEvent) => node.port.onmessage?.({ data: e }));
  const node: PlayerNode = { port: { onmessage: null, postMessage: (m: QueueCommand) => queue.command(m) }, disconnect: vi.fn() };
  const player = new PracticePlayer(clock, source.length, worker, node, events);
  /** What the speaker gets in the next `s` seconds. */
  const listen = async (s: number) => {
    const n = Math.round((s * SR) / 128);
    const out = new Float32Array(n * 128);
    for (let i = 0; i < n; i++) {
      if (i % 18 === 0) { queue.report(clock.currentTime); await settle(); }
      const block = [out.subarray(i * 128, i * 128 + 128), new Float32Array(128)];
      queue.process(block, clock.currentTime);
      clock.currentTime += 128 / SR;
    }
    return out;
  };
  const start = async (from = 0) => { player.play(from); await settle(); };
  return { player, events, clock, listen, start, settle, slow, worker, release: async () => { slow.on = false; for (const m of worker.held.splice(0)) await renderer.handle(m); } };
}

describe('from the file to the speaker', () => {
  it('is the file itself at normal speed: every sample, from the first', async () => {
    const music = noise(4, 0.6);
    const { start, listen, player } = await rig(music);
    await start(0.5);
    const heard = await listen(3);
    expect(heard).toEqual(music.slice(seconds(0.5), seconds(0.5) + heard.length));
    expect(player.dryRuns).toBe(0);
  });

  it('knows what is being heard, also through a slow speaker', async () => {
    const { start, listen, player, events } = await rig(noise(8), 0.2);
    player.update({ ...NORMAL, rate: 0.5 });
    await start(1);
    await listen(2);
    expect(player.place().seconds).toBeCloseTo(1 + (2 - 0.2) * 0.5, 2);
    expect(player.place().rate).toBeCloseTo(0.5);
    expect(player.pause().seconds).toBeCloseTo(1.9, 2);
    expect(player.isPlaying).toBe(false);
    expect(peakOf((await listen(0.2)).subarray(seconds(0.02)))).toBe(0);
    expect(events.onEnded).not.toHaveBeenCalled();
  });

  it('changes speed and pitch without a gap, a click or a jump', async () => {
    const { start, listen, player } = await rig(tone(12, 220));
    await start(1);
    const before = await listen(1);
    player.update({ ...NORMAL, rate: 0.75, semitones: 3 });
    const change = await listen(0.5);
    const after = await listen(1);
    expect(biggestStep(change)).toBeLessThan(biggestStep(before) * 1.5);
    expect(peakOf(change)).toBeLessThan(peakOf(before) * 1.42);
    for (let i = 0; i + 960 < change.length; i += 480) expect(rms(change.subarray(i, i + 960))).toBeGreaterThan(0.12);
    expect(frequency(after)).toBeCloseTo(220 * 2 ** 0.25, 1);
    // 1 s + 80 ms at normal speed, the rest at 0.75.
    expect(player.place().seconds).toBeCloseTo(1 + 1.08 + 1.42 * 0.75, 2);
    expect(player.dryRuns).toBe(0);
  });

  it('crosses into the same sound without a trace when only the loop changes', async () => {
    const music = tone(12, 220);
    const { start, listen, player } = await rig(music);
    await start(1);
    await listen(0.5);
    player.update({ ...NORMAL, loop: { start: 0.5, end: 9 } });
    const heard = await listen(1);
    const from = seconds(1) + Math.round((0.5 * SR) / 128) * 128;
    expect(peakOf(heard.map((v, i) => v - music[from + i]))).toBeLessThan(1e-6);
  });

  // At 44.1 kHz the 80 ms lead is 27.6 callbacks: the change is due in the middle of one.
  it('changes over on the exact sample, inside a callback too', async () => {
    const music = tone(12, 220);
    const { start, listen, player, clock } = await rig(music);
    await start(1);
    await listen(0.5);
    clock.currentTime += 50 / SR;
    player.update({ ...NORMAL, loop: { start: 0.5, end: 9 } });
    clock.currentTime -= 50 / SR;
    const heard = await listen(1);
    const from = seconds(1) + Math.round((0.5 * SR) / 128) * 128;
    expect(peakOf(heard.map((v, i) => v - music[from + i]))).toBeLessThan(1e-6);
    expect(player.place().seconds).toBeCloseTo(2.5, 2);
  });

  it('stays in time when the worker was too slow for the change', async () => {
    const music = tone(12, 220);
    const { start, listen, player, slow, release } = await rig(music);
    await start(1);
    await listen(0.5);
    slow.on = true;
    player.update({ ...NORMAL, loop: { start: 0.5, end: 9 } });
    const waiting = await listen(0.15);
    await release();
    const heard = Float32Array.from([...waiting, ...await listen(1)]);
    const from = seconds(1) + Math.round((0.5 * SR) / 128) * 128;
    expect(peakOf(heard.map((v, i) => v - music[from + i]))).toBeLessThan(1e-6);
  });

  it('catches up at the right speed when a slower speed arrives late', async () => {
    const { start, listen, player, slow, release } = await rig(noise(12));
    await start(1);
    await listen(0.5);
    slow.on = true;
    player.update({ ...NORMAL, rate: 0.5 });
    await listen(0.18); // 0.1 s late
    await release();
    await listen(1);
    // Normal speed for as long as the old stream had to go on, half speed from there: no jump back to where it was due.
    expect(player.place().seconds).toBeCloseTo(1 + 0.68 + 1 * 0.5, 2);
  });

  it('forgets the repeats when it is stopped, and keeps them over a pause', async () => {
    const { start, listen, player } = await rig(noise(5));
    player.update({ ...NORMAL, rate: 0.5, loop: { start: 1, end: 1.2 }, trainer: { to: 1, step: 0.1, every: 1 } });
    await start(1);
    await listen(0.9);
    expect(player.pause().pass).toBe(2);
    await start(1);
    await listen(0.1);
    expect(player.place()).toMatchObject({ pass: 2 });
    player.stop();
    await start(1);
    await listen(0.1);
    expect(player.place().pass).toBe(0);
    expect(player.place().rate).toBeCloseTo(0.5, 3);
  });

  it('leaves the sound alone when nothing about it changed', async () => {
    const { start, listen, player, worker } = await rig(noise(5));
    player.update({ ...NORMAL, rate: 0.8, loop: { start: 1, end: 3 }, trainer: { to: 1, step: 0.1, every: 1 } });
    await start(1);
    await listen(0.3);
    const asked = vi.spyOn(worker, 'postMessage');
    player.update({ ...NORMAL, rate: 0.8, loop: { start: 1, end: 3 }, trainer: { to: 1, step: 0.1, every: 1 } });
    expect(asked).not.toHaveBeenCalled();
    player.update({ ...NORMAL, rate: 0.8, loop: { start: 1, end: 3 }, trainer: { to: 1, step: 0.1, every: 1 }, rest: 1 });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('survives a slider: the last value wins and nothing breaks up', async () => {
    const { start, listen, player } = await rig(tone(12, 220));
    await start();
    await listen(0.5);
    for (let i = 0; i <= 13; i++) { player.update({ ...NORMAL, semitones: i * 0.3 }); await listen(0.01); }
    await listen(0.3);
    const settled = await listen(1);
    expect(frequency(settled)).toBeCloseTo(220 * 2 ** (3.9 / 12), 1);
    expect(player.dryRuns).toBe(0);
  });

  it('seeks at once, and shows the new place before it sounds', async () => {
    const music = noise(10);
    const { start, listen, settle, player } = await rig(music);
    await start();
    await listen(1);
    player.seek(6);
    expect(player.place().seconds).toBe(6);
    await settle();
    const heard = await listen(1);
    expect(heard.slice(4000)).toEqual(music.slice(seconds(6) + 4000, seconds(6) + heard.length));
  });

  it('repeats a loop for as long as it is asked to, on the sample', async () => {
    const music = noise(5);
    const { start, listen, player } = await rig(music);
    player.update({ ...NORMAL, loop: { start: 1, end: 1.5 } });
    await start(1);
    await listen(3);
    expect(player.place()).toMatchObject({ pass: 6 });
    const pass = await listen(0.4);
    expect(pass).toEqual(music.slice(seconds(1), seconds(1) + pass.length));
  });

  it('jumps back to A when B is set where the music already is, and goes on when the loop is taken off', async () => {
    const { start, listen, player } = await rig(noise(9));
    await start(2);
    await listen(2);
    player.update({ ...NORMAL, loop: { start: 2, end: 4 } });
    await listen(0.5);
    expect(player.place().seconds).toBeCloseTo(2.42, 1);
    player.update(NORMAL);
    await listen(2.5);
    expect(player.place().seconds).toBeCloseTo(4.92, 1);
  });

  it('trains: faster every repeat, and starts counting again when the speed is changed by hand', async () => {
    const { start, listen, player } = await rig(noise(5));
    const trainer = { to: 1, step: 0.1, every: 1 };
    const settings = { ...NORMAL, rate: 0.8, loop: { start: 1, end: 1.4 }, trainer };
    player.update(settings);
    await start(1);
    await listen(0.4);
    expect(player.place().rate).toBeCloseTo(0.8, 3);
    await listen(0.45);
    expect(player.place().rate).toBeCloseTo(0.9, 3);
    await listen(0.4); // passes last 0.5, 0.444 and 0.4 s
    expect(player.place()).toMatchObject({ rate: 1, pass: 2 });
    player.update({ ...settings, semitones: 1 });
    await listen(0.2);
    expect(player.place()).toMatchObject({ rate: 1, pass: 3 });
    player.update({ ...settings, rate: 0.7 });
    await listen(0.2);
    expect(player.place().pass).toBe(0);
  });

  it('plays to the end, says so once, and can start again', async () => {
    const { start, listen, events, player } = await rig(noise(1));
    await start(0.5);
    const heard = await listen(1);
    expect(peakOf(heard.subarray(seconds(0.5) + 128))).toBe(0);
    expect(events.onEnded).toHaveBeenCalledTimes(1);
    expect(player.isPlaying).toBe(false);
    await start(0);
    expect(rms(await listen(0.3))).toBeGreaterThan(0.1);
  });

  it('holds the clock while the queue is empty, and goes on where it stopped', async () => {
    const music = noise(9);
    const { start, listen, player, slow, release } = await rig(music);
    await start();
    slow.on = true;
    await listen(4); // about 3 s were waiting
    expect(player.dryRuns).toBe(1);
    const stuck = player.place().seconds;
    expect(stuck).toBeLessThan(3.5);
    await listen(0.2);
    expect(player.place().seconds).toBe(stuck);
    await release();
    await listen(1);
    expect(player.place().seconds).toBeCloseTo(stuck + 1, 1);
  });

  it('passes on a failure and cleans up', async () => {
    const { player, worker, events } = await rig(noise(1));
    worker.onmessage?.({ data: { type: 'failed', message: 'out of memory' } });
    expect(events.onFailed).toHaveBeenCalledWith('out of memory');
    player.dispose();
    expect(worker.terminate).toHaveBeenCalled();
    expect(worker.onmessage).toBeNull();
  });
});

describe('the audio thread alone', () => {
  const play = (queue: PlayQueue, callbacks: number) => {
    const out = new Float32Array(callbacks * 128);
    for (let i = 0; i < callbacks; i++) queue.process([out.subarray(i * 128, (i + 1) * 128), new Float32Array(128)], (i * 128) / SR);
    return out;
  };
  const change = (first: Float32Array, second: Float32Array) => {
    const queue = new PlayQueue(SR, () => undefined);
    queue.command({ type: 'stream', id: 1, after: null, alike: false });
    queue.command({ type: 'samples', id: 1, channels: [first], last: false });
    const before = play(queue, 1); // or the second would replace the first unheard
    queue.command({ type: 'stream', id: 2, after: { id: 1, frame: 1000, pace: 1 }, alike: false });
    queue.command({ type: 'samples', id: 2, channels: [second], last: false });
    return Float32Array.from([...before, ...play(queue, 30)]);
  };

  it('keeps the sum of two loud streams under the ceiling', () => {
    const loud = new Float32Array(8000).fill(CEILING);
    expect(peakOf(change(loud, loud))).toBeLessThanOrEqual(CEILING + 1e-7);
    const square = loud.map((v, i) => (i % 90 < 45 ? v : -v));
    expect(peakOf(change(square, noise(0.2, CEILING)))).toBeLessThanOrEqual(CEILING + 1e-7);
  });
  it('has no dip between two different sounds that leave room', () => {
    const out = change(noise(0.2, 0.5, 3), noise(0.2, 0.5, 11));
    expect(rms(out.subarray(1200, 1520))).toBeGreaterThan(rms(out.subarray(0, 900)) * 0.9);
  });
  it('takes the new stream at once when the old one has run dry before the change was due', () => {
    const out = change(noise(0.01), noise(0.2));
    expect(rms(out.subarray(1024))).toBeGreaterThan(0.1);
  });
  it('fades out on stop, and a start right after it stays under the ceiling', () => {
    const loud = new Float32Array(8000).fill(CEILING);
    const queue = new PlayQueue(SR, () => undefined);
    const load = (id: number) => {
      queue.command({ type: 'stream', id, after: null, alike: false });
      queue.command({ type: 'samples', id, channels: [loud], last: false });
    };
    load(1);
    play(queue, 4);
    queue.command({ type: 'stop' });
    const fading = play(queue, 2);
    expect(biggestStep(fading)).toBeLessThan(0.01);
    load(2);
    const again = play(queue, 10);
    expect(peakOf(again)).toBeLessThanOrEqual(CEILING + 1e-7);
    expect(Math.abs(again[0] - fading[255])).toBeLessThan(0.01);
    expect(again[1000]).toBeCloseTo(CEILING);
  });
});
