// analyser.ts — audio blocks in, take events out (W6 part 1).
//
// framer (frame = two periods of the track's lowest note, hop 512) → per frame: the
// level (over the lowest note's period) + YIN pitch → note tracker → TakeEvents. The caller supplies
// `toMs(frameIndex)` (the browser maps the AudioContext's frames to
// performance.now(); tests use exact numbers), so the whole path is headless.

import type { TakeEvent } from '../write/liveTake';
import { createFramer } from './framer';
import { createNoteTracker, type TrackerReadout } from './noteTracker';
import { detectPitch, HOP, pitchRange, rms } from './pitch';

export interface MicAnalyser {
  push(samples: Float32Array, startFrame: number): TakeEvent[];
  flush(atMs: number): TakeEvent[];
  current(): TrackerReadout;
}

export function createMicAnalyser(opts: { sampleRate: number; tuning: readonly number[]; capo: number; toMs: (frame: number) => number }): MicAnalyser {
  const range = pitchRange(opts.tuning, opts.capo, opts.sampleRate);
  const framer = createFramer(range.frameSize, HOP);
  const tracker = createNoteTracker({
    minMidi: range.minMidi,
    maxMidi: range.maxMidi,
    // Frames after an attack whose window is still mostly the sound before it.
    settle: Math.ceil(range.frameSize / (2 * HOP)),
  });
  const levelWindow = Math.max(HOP, range.frameSize / 2);
  return {
    current: () => tracker.current(),
    flush: (atMs) => tracker.flush(atMs),
    push(samples, startFrame) {
      const out: TakeEvent[] = [];
      for (const fr of framer.push(samples, startFrame)) {
        const newest = fr.data.length - HOP;
        // Level over one period of the lowest note (half the frame): a hop alone is shorter
        // than a bass period, and its rms would swing with the waveform's phase.
        const level = rms(fr.data, fr.data.length - levelWindow, fr.data.length);
        const p = detectPitch(fr.data, opts.sampleRate, range);
        out.push(...tracker.push({ at: opts.toMs(fr.start + newest), level, hz: p?.hz ?? null, clarity: p?.clarity ?? 0 }));
      }
      return out;
    },
  };
}
