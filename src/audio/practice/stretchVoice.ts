// stretchVoice.ts — the recording at another speed and pitch, sample-exact against its timeline (pure: the stretch
// engine is passed in).
//
// The engine only ever changes the speed. Its own pitch shifter is not used: it moves notes by up to 31 cents
// (measured 2026-12-25 on a guitar's low E), while its time stretch is exact. So to raise the pitch by a ratio the
// sound is made slower by that ratio, then read faster by the same ratio: exact by construction.
//
// Two clocks: `frame` is an output sample, `inner` = frame × ratio is a sample of the engine's output.

import { Resampler } from './resampler';
import type { SourceReader } from './sourceReader';
import { MAX_BLOCK, type StretchEngine } from './stretchEngine';
import type { Timeline } from './timeline';

const BLOCK = 256;
const HELD = 8 * BLOCK;

export class StretchVoice {
  private readonly ratio: number;
  private readonly resampler: Resampler | null;
  private readonly input: Float32Array[];
  /** The engine's latest output: held[c][0] is inner sample `heldFrom`. */
  private readonly held: Float32Array[];
  private heldFrom = 0;
  private heldCount = 0;
  /** The next output sample, or null before the first. */
  private next: number | null = null;
  /** The next input sample the engine has not heard. */
  private heard = 0;

  constructor(
    private readonly engine: StretchEngine, private readonly reader: SourceReader, private readonly timeline: Timeline,
    channels: number, semitones: number,
  ) {
    this.ratio = 2 ** (semitones / 12);
    this.resampler = semitones === 0 ? null : new Resampler(this.ratio);
    this.input = Array.from({ length: channels }, () => new Float32Array(MAX_BLOCK));
    this.held = Array.from({ length: channels }, () => new Float32Array(HELD));
  }

  /** Writes output samples `frame` … `frame + count` (at most 256) into `out` at `at`. */
  fill(frame: number, out: Float32Array[], at: number, count: number): void {
    const { ratio, resampler, held } = this;
    const reach = resampler?.half ?? 0;
    const first = Math.floor(frame * ratio) - reach;
    if (this.next !== frame) this.warmUp(first);
    this.next = frame + count;
    this.generate(first, Math.floor((frame + count - 1) * ratio) + reach + 1);
    for (let c = 0; c < out.length; c++) {
      if (!resampler) {
        out[c].set(held[c].subarray(frame - this.heldFrom, frame - this.heldFrom + count), at);
        continue;
      }
      for (let i = 0; i < count; i++) {
        const inner = (frame + i) * ratio;
        const index = Math.floor(inner);
        out[c][at + i] = resampler.at(held[c], index - this.heldFrom, inner - index);
      }
    }
  }

  /** The input the engine must have heard to give its output up to `inner`. */
  private neededBy(inner: number): number {
    return Math.round(this.timeline.inputAt((inner + this.engine.outputLatency) / this.ratio)) + this.engine.inputLatency;
  }

  /** Lets the engine hear what comes before inner sample `first`, so that it is already in full voice there. */
  private warmUp(first: number): void {
    const { inputLatency, outputLatency } = this.engine;
    this.engine.reset();
    this.heldFrom = first - Math.ceil((2 * (inputLatency + outputLatency)) / BLOCK) * BLOCK;
    this.heldCount = 0;
    this.heard = this.neededBy(this.heldFrom);
  }

  /** Makes held cover inner samples `from` … `to`, always in whole blocks: how the caller cuts its calls never matters. */
  private generate(from: number, to: number): void {
    while (this.heldFrom + this.heldCount < to) {
      if (this.heldCount + BLOCK > HELD) {
        const drop = Math.min(this.heldCount, from - this.heldFrom);
        for (const ch of this.held) ch.copyWithin(0, drop, this.heldCount);
        this.heldFrom += drop;
        this.heldCount -= drop;
      }
      const needed = Math.max(this.heard, this.neededBy(this.heldFrom + this.heldCount + BLOCK));
      this.reader.read(this.heard, needed - this.heard, this.input);
      this.engine.process(this.input, needed - this.heard, this.held, this.heldCount, BLOCK);
      this.heard = needed;
      this.heldCount += BLOCK;
    }
  }
}
