/** The Emscripten module of Signalsmith Stretch 1.3.2: the exports this app calls. Lengths are in samples. */
export interface StretchModule {
  HEAP8: Int8Array;
  _main(): void;
  _presetDefault(channels: number, sampleRate: number): void;
  _inputLatency(): number;
  _outputLatency(): number;
  /** Address of 2 × channels float buffers of `length`: the inputs, then the outputs. */
  _setBuffers(channels: number, length: number): number;
  _process(inputSamples: number, outputSamples: number): void;
}
declare const createStretchModule: (options?: Record<string, unknown>) => Promise<StretchModule>;
export default createStretchModule;
