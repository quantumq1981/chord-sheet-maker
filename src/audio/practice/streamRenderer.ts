// streamRenderer.ts — renders a stream (timeline.ts) to finished samples, ahead of when they are heard (pure: the
// stretch engine is passed in).
//
// At normal speed and pitch the recording's own samples go through untouched: only the level is set, once for the
// whole file. Any other speed or pitch goes through the stretch engine (stretchVoice.ts). Both end in the limiter.

import { PeakLimiter } from './limiter';
import { SourceReader } from './sourceReader';
import type { StretchEngine } from './stretchEngine';
import { StretchVoice } from './stretchVoice';
import { Timeline, type Segment, type StreamSpec } from './timeline';

const dB = (v: number) => 10 ** (v / 20);
/** Every recording is played with its highest peak at or under this, so that stretched peaks have somewhere to go. */
export const SOURCE_PEAK = dB(-3);
/** Nothing is ever louder than this. */
export const CEILING = dB(-1);

const BLOCK = 256;
/** Between the recording itself and the stretch engine, when a speed trainer crosses normal speed. */
const SWITCH_SECONDS = 0.01;

/** One gain for the whole recording, so that a change of speed is never a change of level. */
export function sourceGain(peak: number): number {
  return peak > SOURCE_PEAK ? SOURCE_PEAK / peak : 1;
}

export interface Rendered {
  channels: Float32Array[];
  /** Nothing follows: the recording is over. */
  last: boolean;
}

export class StreamRenderer {
  readonly timeline: Timeline;
  private readonly reader: SourceReader;
  private readonly limiter: PeakLimiter;
  private readonly switchFrames: number;
  private readonly voice: StretchVoice;
  private readonly spare: Float32Array[];
  private rendered = 0;
  private raw = 0;
  private direct: boolean;
  private leaving: { direct: boolean; at: number; u: number } | null = null;

  constructor(
    source: Float32Array[], sampleRate: number, private readonly spec: StreamSpec,
    private readonly engine: StretchEngine, private readonly gain: number,
  ) {
    this.timeline = new Timeline(spec, source[0].length);
    this.reader = new SourceReader(source, this.timeline, sampleRate);
    this.limiter = new PeakLimiter(source.length, sampleRate, CEILING);
    this.switchFrames = Math.round(SWITCH_SECONDS * sampleRate);
    this.voice = new StretchVoice(engine, this.reader, this.timeline, source.length, spec.semitones);
    this.spare = source.map(() => new Float32Array(BLOCK));
    this.direct = this.isDirect(this.timeline.segmentAtFrame(0), true);
  }

  /** The next `frames` output samples; fewer when the recording ends. */
  render(frames: number): Rendered {
    // The engine smears the last sound a little past the end.
    const tail = this.direct ? 0 : this.engine.outputLatency;
    const end = this.timeline.endFrame;
    const count = end === null ? frames : Math.max(0, Math.min(frames, end + tail - this.rendered));
    const last = end !== null && this.rendered + count >= end + tail;
    // The limiter is `delay` samples late: the first call renders those extra and drops them.
    const skip = this.rendered === 0 ? this.limiter.delay : 0;
    const buffers = this.spare.map(() => new Float32Array(count + skip));
    for (let at = 0; at < count + skip;) at += this.renderRaw(buffers, at, count + skip - at);
    if (this.gain !== 1) for (const ch of buffers) for (let i = 0; i < ch.length; i++) ch[i] *= this.gain;
    this.limiter.process(buffers);
    this.rendered += count;
    return { channels: skip ? buffers.map((ch) => ch.slice(skip)) : buffers, last };
  }

  /** Rests and the end keep to what was playing. */
  private isDirect(segment: Segment, current: boolean): boolean {
    if (this.spec.semitones !== 0) return false;
    return segment.kind === 'play' ? segment.rate === 1 : current;
  }

  /** Up to one block that lies in one segment; returns its length. */
  private renderRaw(out: Float32Array[], at: number, room: number): number {
    const segment = this.timeline.segmentAtFrame(this.raw);
    const count = Math.min(room, BLOCK, segment.frame + segment.frames - this.raw);
    const direct = this.isDirect(segment, this.direct);
    if (direct !== this.direct) {
      this.leaving = { direct: this.direct, at: this.raw, u: segment.u };
      this.direct = direct;
    }
    this.fill(direct, segment.u + (this.raw - segment.frame), out, at, count);
    if (this.leaving) this.blendIn(this.leaving, out, at, count);
    this.raw += count;
    return count;
  }

  private fill(direct: boolean, u: number, out: Float32Array[], at: number, count: number): void {
    if (direct) this.reader.read(u, count, out, at);
    else this.voice.fill(this.raw, out, at, count);
  }

  private blendIn(leaving: { direct: boolean; at: number; u: number }, out: Float32Array[], at: number, count: number): void {
    const into = this.raw - leaving.at;
    if (into >= this.switchFrames) { this.leaving = null; return; }
    this.fill(leaving.direct, leaving.u + into, this.spare, 0, count);
    for (let i = 0; i < count && into + i < this.switchFrames; i++) {
      const x = ((into + i + 0.5) / this.switchFrames) * (Math.PI / 2);
      const a = Math.cos(x);
      const b = Math.sin(x);
      out.forEach((ch, c) => { ch[at + i] = ch[at + i] * b + this.spare[c][i] * a; });
    }
  }
}
