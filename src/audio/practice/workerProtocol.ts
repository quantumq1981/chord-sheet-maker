// workerProtocol.ts — messages between the page and the practice worker.

import type { StreamSpec } from './timeline';

export type RenderRequest =
  /** The recording, handed over (transferred), one array per channel. */
  | { type: 'load'; channels: Float32Array[]; sampleRate: number }
  /** Begin a stream; whatever was being rendered is dropped. */
  | { type: 'start'; spec: StreamSpec; frames: number }
  /** More of stream `id`. */
  | { type: 'more'; id: number; frames: number };

export type RenderReply =
  /** `peaks`: the lowest and highest sample of each slice of the recording, in pairs. */
  | { type: 'loaded'; peaks: Float32Array }
  | { type: 'samples'; id: number; channels: Float32Array[]; last: boolean }
  | { type: 'failed'; message: string };
