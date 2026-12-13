// audioFile.ts — a recording on disk → notes heard in it, in the browser (W6 part 2).
//
// decodeToMono: the browser's own decoder (decodeAudioData, which every browser runs for
// WAV, MP3 and AAC/M4A; Safari reads Ogg only from iOS 17) resamples to 22 050 Hz, the
// model's rate, and the channels are averaged. Longer than MAX_AUDIO_SECONDS: the start
// is kept. transcribe: Basic Pitch in a worker (transcribeWorker.ts), the model fetched
// from public/models/basic-pitch. An AbortSignal stops the worker at once.

import { MAX_AUDIO_SECONDS, type HeardNote } from './notesFromAudio';
import { BP_SAMPLE_RATE, type TranscribeReply, type TranscribeRequest } from './transcribeProtocol';

export interface DecodedAudio {
  samples: Float32Array;
  /** The whole recording's length, seconds. */
  seconds: number;
  /** True when only the first MAX_AUDIO_SECONDS are kept. */
  trimmed: boolean;
}

type OfflineCtor = typeof OfflineAudioContext;

export async function decodeToMono(bytes: ArrayBuffer): Promise<DecodedAudio> {
  const Ctor: OfflineCtor | undefined =
    (globalThis as { OfflineAudioContext?: OfflineCtor }).OfflineAudioContext ??
    (globalThis as { webkitOfflineAudioContext?: OfflineCtor }).webkitOfflineAudioContext;
  if (!Ctor) throw new Error('This browser has no audio decoder.');
  const ctx = new Ctor(1, 1, BP_SAMPLE_RATE);
  let buffer: AudioBuffer;
  try {
    // A copy: decodeAudioData detaches the buffer it is given.
    buffer = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    throw new Error("This browser can't read that recording. WAV, MP3 and M4A work everywhere.");
  }
  const keep = Math.min(buffer.length, Math.round(MAX_AUDIO_SECONDS * buffer.sampleRate));
  const samples = new Float32Array(keep);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < keep; i++) samples[i] += data[i] / buffer.numberOfChannels;
  }
  return { samples, seconds: buffer.duration, trimmed: buffer.length > keep };
}

/** The model's URL, next to the page (the app is served from a sub-path). */
export function modelUrl(base: string = import.meta.env.BASE_URL, page: string = location.href): string {
  return new URL(`${base.replace(/\/?$/, '/')}models/basic-pitch/model.json`, page).href;
}

export function transcribe(
  samples: Float32Array,
  opts: { onProgress?: (fraction: number) => void; onBackend?: (name: string) => void; signal?: AbortSignal } = {},
): Promise<HeardNote[]> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
    const worker = new Worker(new URL('./transcribeWorker.ts', import.meta.url), { type: 'module' });
    const finish = () => {
      worker.terminate();
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => { finish(); reject(new DOMException('Stopped', 'AbortError')); };
    opts.signal?.addEventListener('abort', onAbort);
    worker.onmessage = (e: MessageEvent<TranscribeReply>) => {
      const m = e.data;
      if (m.type === 'progress') opts.onProgress?.(m.fraction);
      else if (m.type === 'backend') opts.onBackend?.(m.name);
      else if (m.type === 'done') { finish(); resolve(m.notes); }
      else { finish(); reject(new Error(`The notes couldn't be read: ${m.message}`)); }
    };
    worker.onerror = (e) => { finish(); reject(new Error(`The notes couldn't be read: ${e.message || 'the worker stopped'}`)); };
    const req: TranscribeRequest = { samples, modelUrl: modelUrl() };
    worker.postMessage(req, [samples.buffer]);
  });
}
