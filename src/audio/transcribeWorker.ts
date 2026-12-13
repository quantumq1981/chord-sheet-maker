// transcribeWorker.ts — runs Basic Pitch off the main thread (Phase W6 part 2).
//
// One job per worker: { samples (mono, 22 050 Hz, transferred), modelUrl } in;
// { type: 'progress', fraction } while the model runs, then { type: 'done', notes }
// or { type: 'error', message }. TensorFlow.js tries WebGL first (fast; needs
// OffscreenCanvas in a worker) and falls back to the CPU backend. Its WebGL fence
// polling reads `!window` (tfjs-core 3.21 platform_browser setTimeoutCustom), which
// throws in a worker, where no `window` exists: so the worker defines `window` as
// undefined (typeof checks still see no window). An error the model's promises drop
// is still sent back, so the page never waits forever.

import * as tf from '@tensorflow/tfjs';
import { runBasicPitch } from './basicPitch';
import type { TranscribeReply, TranscribeRequest } from './transcribeProtocol';

interface WorkerScope {
  onmessage: ((e: MessageEvent<TranscribeRequest>) => void) | null;
  postMessage(message: TranscribeReply): void;
  addEventListener(type: 'unhandledrejection', listener: (e: PromiseRejectionEvent) => void): void;
}
const scope = self as unknown as WorkerScope;

if (!('window' in globalThis)) (globalThis as unknown as { window?: undefined }).window = undefined;
scope.addEventListener('unhandledrejection', (e) => {
  const r: unknown = e.reason;
  scope.postMessage({ type: 'error', message: r instanceof Error ? r.message : String(r) });
});

async function backend(): Promise<string> {
  for (const name of ['webgl', 'cpu']) {
    try {
      if (await tf.setBackend(name)) {
        await tf.ready();
        return name;
      }
    } catch {
      // try the next one
    }
  }
  throw new Error('This browser can run neither WebGL nor the CPU backend.');
}

scope.onmessage = (e) => {
  const { samples, modelUrl } = e.data;
  void (async () => {
    try {
      const used = await backend();
      scope.postMessage({ type: 'backend', name: used });
      const notes = await runBasicPitch(tf.loadGraphModel(modelUrl), samples, (fraction) => scope.postMessage({ type: 'progress', fraction }));
      scope.postMessage({ type: 'done', notes });
    } catch (err) {
      scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  })();
};
