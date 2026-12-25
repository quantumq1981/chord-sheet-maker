// playerWorklet.ts — the AudioWorklet around playQueue.ts. Bundled as a file of its own (practicePlayer.ts adds it).

import { PlayQueue, type QueueCommand } from './playQueue';

// The parts of AudioWorkletGlobalScope used here (TypeScript's DOM library has none of them).
declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** 128-sample callbacks between two reports of the position: about 20 a second. */
const REPORT_EVERY = 18;

class PracticePlayerProcessor extends AudioWorkletProcessor {
  private readonly queue = new PlayQueue(sampleRate, (event) => this.port.postMessage(event));
  private calls = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<QueueCommand>) => this.queue.command(e.data);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (this.calls++ % REPORT_EVERY === 0) this.queue.report(currentTime);
    this.queue.process(outputs[0], currentTime);
    return true;
  }
}

registerProcessor('practice-player', PracticePlayerProcessor);
