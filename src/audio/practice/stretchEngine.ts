// stretchEngine.ts — Signalsmith Stretch's WASM, streamed: samples in, samples out, never re-seeked. It changes the
// speed only (stretchVoice.ts makes pitch out of speed). Runs in the practice worker, and the same way in Node.

import createStretchModule from '../vendor/signalsmith-stretch-core.js';

/** The most samples `process` takes or gives at once. */
export const MAX_BLOCK = 2048;

export interface StretchEngine {
  /** Samples of the recording it has to hear past the moment it is asked for. */
  readonly inputLatency: number;
  /** Output samples between a moment going in and coming out. */
  readonly outputLatency: number;
  /** Forget everything heard so far. */
  reset(): void;
  /** Feeds `inCount` samples and writes `outCount` to `output` at `offset`; the ratio of the two is the speed. */
  process(input: Float32Array[], inCount: number, output: Float32Array[], offset: number, outCount: number): void;
}

export async function createStretchEngine(channels: number, sampleRate: number): Promise<StretchEngine> {
  const wasm = await createStretchModule();
  wasm._main();
  wasm._presetDefault(channels, sampleRate);
  const base = wasm._setBuffers(channels, MAX_BLOCK);
  // Fetched each time: the memory's buffer is replaced if the WASM heap ever grows.
  const view = (index: number, length: number) => new Float32Array(wasm.HEAP8.buffer, base + index * MAX_BLOCK * 4, length);
  return {
    inputLatency: wasm._inputLatency(),
    outputLatency: wasm._outputLatency(),
    // Not _reset(): it keeps part of the last stream's state, and the next one would sound different for it.
    reset: () => wasm._presetDefault(channels, sampleRate),
    process(input, inCount, output, offset, outCount) {
      for (let c = 0; c < channels; c++) view(c, inCount).set(input[c].subarray(0, inCount));
      wasm._process(inCount, outCount);
      for (let c = 0; c < channels; c++) output[c].set(view(channels + c, outCount), offset);
    },
  };
}
