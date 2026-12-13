// basicPitch.ts — run Spotify's Basic Pitch model on mono audio (Phase W6 part 2).
//
// Basic Pitch (Apache-2.0, github.com/spotify/basic-pitch-ts) is a small neural network
// that hears several notes at once. It takes mono audio at 22 050 Hz and returns, for
// each ~11.6 ms frame and each of 88 piano keys, how likely a note sounds / starts
// there; `outputToNotesPoly` turns those into notes. This module only runs it: the
// browser calls it from a worker (transcribeWorker.ts), the tests call it in Node.
// What the notes then mean for a tab (overtones, tempo, chords, bars) is pure code in
// notesFromAudio.ts, tempoGuess.ts and chordsFromNotes.ts.

import type * as tfTypes from '@tensorflow/tfjs';
import { BasicPitch, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch';
import type { HeardNote } from './notesFromAudio';

export { BP_SAMPLE_RATE } from './transcribeProtocol';

/** Settings for turning the model's frames into notes (Basic Pitch's own names). */
export const BP_NOTE_SETTINGS = {
  /** How sure a note start must be. */
  onsetThreshold: 0.5,
  /** How sure a sounding frame must be. */
  frameThreshold: 0.3,
  /** Shortest note, in model frames (~11.6 ms each): 7 ≈ 81 ms, a 16th at 185 BPM. */
  minNoteFrames: 7,
} as const;

/**
 * Notes heard in `samples` (mono, BP_SAMPLE_RATE). `progress` gets 0…1 as the model
 * runs. Times are seconds from the buffer's start.
 */
export async function runBasicPitch(
  model: Promise<tfTypes.GraphModel> | tfTypes.GraphModel,
  samples: Float32Array,
  progress: (fraction: number) => void = () => {},
): Promise<HeardNote[]> {
  const bp = new BasicPitch(Promise.resolve(model));
  const frames: number[][] = [];
  const onsets: number[][] = [];
  await bp.evaluateModel(
    samples,
    (f, o) => {
      frames.push(...f);
      onsets.push(...o);
    },
    (p) => progress(Math.max(0, Math.min(1, p))),
  );
  const events = outputToNotesPoly(
    frames,
    onsets,
    BP_NOTE_SETTINGS.onsetThreshold,
    BP_NOTE_SETTINGS.frameThreshold,
    BP_NOTE_SETTINGS.minNoteFrames,
    true,
    null,
    null,
    true,
  );
  return noteFramesToTime(events)
    .map((n) => ({ start: n.startTimeSeconds, end: n.startTimeSeconds + n.durationSeconds, midi: n.pitchMidi, amp: n.amplitude }))
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
}
