// practiceRenderer.ts — the practice worker's work, without the worker (so tests run the real thing).

import { sourceGain, StreamRenderer } from './streamRenderer';
import { createStretchEngine, type StretchEngine } from './stretchEngine';
import type { RenderReply, RenderRequest } from './workerProtocol';

/** Slices of the waveform a second: enough to aim at a note when zoomed in on a short loop. */
export const WAVEFORM_SLICES = 200;

/** Lowest and highest sample of each slice (pairs), over all channels, and the highest peak. */
export function waveformOf(channels: Float32Array[], bins: number): { peaks: Float32Array; peak: number } {
  const peaks = new Float32Array(bins * 2);
  const length = channels[0].length;
  let peak = 0;
  for (let b = 0; b < bins; b++) {
    const to = Math.floor(((b + 1) * length) / bins);
    let low = 0;
    let high = 0;
    for (const ch of channels) {
      for (let i = Math.floor((b * length) / bins); i < to; i++) {
        if (ch[i] < low) low = ch[i];
        else if (ch[i] > high) high = ch[i];
      }
    }
    peaks[b * 2] = low;
    peaks[b * 2 + 1] = high;
    peak = Math.max(peak, -low, high);
  }
  return { peaks, peak };
}

export class PracticeRenderer {
  private source: Float32Array[] = [];
  private sampleRate = 0;
  private gain = 1;
  private engine: Promise<StretchEngine> | null = null;
  private stream: { id: number; renderer: StreamRenderer } | null = null;

  constructor(private readonly reply: (message: RenderReply, transfer: Transferable[]) => void) {}

  async handle(request: RenderRequest): Promise<void> {
    if (request.type === 'load') {
      this.source = request.channels;
      this.sampleRate = request.sampleRate;
      const { peaks, peak } = waveformOf(this.source, Math.max(1, Math.round((this.source[0].length / this.sampleRate) * WAVEFORM_SLICES)));
      this.gain = sourceGain(peak);
      this.engine = createStretchEngine(this.source.length, this.sampleRate);
      this.reply({ type: 'loaded', peaks }, [peaks.buffer]);
    } else if (request.type === 'start') {
      const engine = await this.engine!;
      this.stream = { id: request.spec.id, renderer: new StreamRenderer(this.source, this.sampleRate, request.spec, engine, this.gain) };
      this.send(request.frames);
    } else if (this.stream?.id === request.id) {
      this.send(request.frames);
    }
  }

  private send(frames: number): void {
    const { id, renderer } = this.stream!;
    const { channels, last } = renderer.render(frames);
    this.reply({ type: 'samples', id, channels, last }, channels.map((c) => c.buffer as ArrayBuffer));
  }
}
