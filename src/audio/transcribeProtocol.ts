// The messages between the page and transcribeWorker.ts (W6 part 2).
import type { HeardNote } from './notesFromAudio';

/** The sample rate Basic Pitch was trained on (here, not in basicPitch.ts, so the page doesn't load TensorFlow for it). */
export const BP_SAMPLE_RATE = 22050;

export interface TranscribeRequest {
  /** Mono, 22 050 Hz. */
  samples: Float32Array;
  /** Absolute URL of the model's model.json. */
  modelUrl: string;
}

export type TranscribeReply =
  | { type: 'backend'; name: string }
  | { type: 'progress'; fraction: number }
  | { type: 'done'; notes: HeardNote[] }
  | { type: 'error'; message: string };
