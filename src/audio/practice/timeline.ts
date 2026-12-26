// timeline.ts — which moment of the recording sounds at which moment of playback (pure).
//
// A stream is one uninterrupted run of playback with fixed settings. Its timeline is a list of segments: a
// stretch of the recording at one speed, or a rest between repeats. A segment starts and ends on whole samples
// of both the recording and the output, so a loop never drifts and a speed trainer changes speed exactly on
// the loop point.
//
// Two clocks:  `frame` counts output samples from the stream's start;
//              `u` counts the samples fed in: recording samples while playing, silence while resting.

export interface LoopSamples {
  start: number;
  /** Exclusive. */
  end: number;
}

/** Raise (or lower) the speed towards `to` by `step` after every `every` passes of the loop. */
export interface Trainer {
  to: number;
  step: number;
  every: number;
}

export interface StreamSpec {
  id: number;
  /** Where in the recording the stream starts, samples. */
  start: number;
  /** Speed on pass 0. */
  rate: number;
  semitones: number;
  loop: LoopSamples | null;
  /** Silence between repeats, output samples. */
  rest: number;
  trainer: Trainer | null;
  /** Repeats already played when the stream starts (the trainer counts on from here). */
  pass: number;
}

export interface Segment {
  kind: 'play' | 'rest' | 'end';
  frame: number;
  frames: number;
  u: number;
  /** Input samples: recording samples ('play') or silence. */
  length: number;
  /** Recording position at the segment's start; the position shown during a rest. */
  source: number;
  /** length ÷ frames: 1 exactly at normal speed. */
  rate: number;
  pass: number;
  /** A 'play' segment that runs into the loop end. */
  wraps: boolean;
}

export interface Place {
  /** Samples in the recording. */
  source: number;
  pass: number;
  /** The speed of this pass (0 during a rest and after the end). */
  rate: number;
  resting: boolean;
  ended: boolean;
}

/** The speed on repeat number `pass`. */
export function passRate(rate: number, trainer: Trainer | null, pass: number): number {
  if (!trainer) return rate;
  const moved = Math.floor(Math.max(0, pass) / Math.max(1, trainer.every)) * Math.abs(trainer.step);
  const next = trainer.to >= rate ? Math.min(trainer.to, rate + moved) : Math.max(trainer.to, rate - moved);
  // 1.15 − 3 × 0.05 is 0.9999999999999999 in floating point, and normal speed has to be exactly 1 (the file itself).
  return Math.round(next * 10_000) / 10_000;
}

export class Timeline {
  private readonly segments: Segment[] = [];

  constructor(readonly spec: StreamSpec, readonly sourceLength: number) {
    const loop = spec.loop;
    const start = Math.max(0, Math.min(Math.round(spec.start), sourceLength));
    const inLoop = loop !== null && start >= loop.end ? loop.start : start;
    this.play(0, 0, inLoop, spec.pass);
  }

  /** The output frame at which the recording has ended; null while it loops. */
  get endFrame(): number | null {
    return this.spec.loop ? null : this.segments[0].frame + this.segments[0].frames;
  }

  private play(frame: number, u: number, source: number, pass: number): void {
    const { loop, rate, trainer } = this.spec;
    const end = loop ? loop.end : this.sourceLength;
    const length = Math.max(0, end - source);
    const frames = length === 0 ? 0 : Math.max(1, Math.round(length / passRate(rate, trainer, pass)));
    this.segments.push({
      kind: 'play', frame, frames, u, length, source, pass, wraps: loop !== null,
      rate: frames === 0 ? 1 : length / frames,
    });
  }

  private grow(): void {
    const last = this.segments[this.segments.length - 1];
    if (last.kind === 'end') return;
    const frame = last.frame + last.frames;
    const u = last.u + last.length;
    const { loop, rest } = this.spec;
    if (last.kind === 'rest') { this.play(frame, u, last.source, last.pass); return; }
    if (!loop) {
      this.segments.push({ kind: 'end', frame, frames: Infinity, u, length: Infinity, source: this.sourceLength, rate: 1, pass: last.pass, wraps: false });
    } else if (rest > 0) {
      this.segments.push({ kind: 'rest', frame, frames: rest, u, length: rest, source: loop.start, rate: 1, pass: last.pass + 1, wraps: false });
    } else {
      this.play(frame, u, loop.start, last.pass + 1);
    }
  }

  private find(reaches: (s: Segment) => boolean): Segment {
    let i = this.segments.length - 1;
    while (!reaches(this.segments[i])) { this.grow(); i = this.segments.length - 1; }
    while (i > 0 && reaches(this.segments[i - 1])) i--;
    return this.segments[i];
  }

  /** The segment that `frame` falls in (the first one for frames before the start). */
  segmentAtFrame(frame: number): Segment {
    return this.find((s) => frame < s.frame + s.frames);
  }

  segmentAtInput(u: number): Segment {
    return this.find((s) => u < s.u + s.length);
  }

  /** The input sample that sounds at `frame`; before the start it runs back at the first segment's speed. */
  inputAt(frame: number): number {
    const s = this.segmentAtFrame(frame);
    return s.u + (frame - s.frame) * s.rate;
  }

  /** What is heard at `frame`. */
  placeAt(frame: number): Place {
    const s = this.segmentAtFrame(Math.max(0, frame));
    const resting = s.kind === 'rest';
    const ended = s.kind === 'end';
    return {
      source: s.source + (s.kind === 'play' ? (Math.max(0, frame) - s.frame) * s.rate : 0),
      pass: s.pass, resting, ended, rate: s.kind === 'play' ? s.rate : 0,
    };
  }
}
