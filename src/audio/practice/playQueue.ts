// playQueue.ts — what the audio thread does (pure): play finished samples in order, and move from one stream to the
// next with a short crossfade. No signal processing here: a callback has about 2.7 ms, and must never miss it.

import { CEILING } from './levels';

/** Changing over from a stream to the next, and stopping. */
export const FADE_SECONDS = 0.015;

export type QueueCommand =
  /**
   * A new stream takes over once its first samples are here: at once, or, with `after`, on the sample where stream
   * `after.id` has played `after.frame` samples. Late, it skips `after.pace` of its own samples for each one missed, so
   * that both are at the same place in the music. (If `after.id` is not playing, or has run dry: at once.)
   * `alike`: both streams are the same sound (only what comes later differs), so a plain crossfade keeps the level.
   */
  | { type: 'stream'; id: number; after: { id: number; frame: number; pace: number } | null; alike: boolean }
  | { type: 'samples'; id: number; channels: Float32Array[]; last: boolean }
  /** Fade out and forget everything. */
  | { type: 'stop' };

export type QueueEvent =
  /** At context time `time` the next sample to play was number `frame` of stream `id`. */
  | { type: 'at'; id: number; frame: number; time: number }
  | { type: 'ended'; id: number }
  /** The queue ran dry: silence until more arrives. */
  | { type: 'dry'; id: number };

type After = Extract<QueueCommand, { type: 'stream' }>['after'];

/** One stream's samples, and how loud it is: 0 to 1, moving by `slope` every sample. */
class Playing {
  private readonly blocks: Float32Array[][] = [];
  private read = 0;
  /** Samples waiting. */
  waiting = 0;
  /** Samples taken so far. */
  frame = 0;
  last = false;
  level = 1;
  slope = 0;
  constructor(readonly id: number, readonly after: After, readonly alike: boolean) {}

  add(channels: Float32Array[], last: boolean): void {
    if (channels[0]?.length) this.blocks.push(channels);
    this.waiting += channels[0]?.length ?? 0;
    if (last) this.last = true;
  }

  get finished(): boolean { return this.last && this.waiting === 0; }

  /** Moves past `count` samples, giving each to `use`; returns how many there were. */
  private take(count: number, use: (block: Float32Array[], from: number, n: number, done: number) => void): number {
    let done = 0;
    while (done < count && this.blocks.length > 0) {
      const block = this.blocks[0];
      const n = Math.min(count - done, block[0].length - this.read);
      use(block, this.read, n, done);
      done += n;
      this.read += n;
      if (this.read === block[0].length) { this.blocks.shift(); this.read = 0; }
    }
    this.waiting -= done;
    this.frame += done;
    return done;
  }

  skip(count: number): void { this.take(count, () => undefined); }

  /** Adds the next samples to `out` from `offset`; returns how many there were. */
  mix(out: Float32Array[], offset: number, count: number): number {
    return this.take(count, (block, from, n, done) => {
      for (let i = 0; i < n; i++) {
        if (this.slope !== 0) {
          this.level += this.slope;
          if (this.level >= 1 || this.level <= 0) { this.level = this.level >= 1 ? 1 : 0; this.slope = 0; }
        }
        const gain = this.level === 0 || this.level === 1 ? this.level : Math.sin((this.level * Math.PI) / 2);
        for (let c = 0; c < out.length; c++) out[c][offset + done + i] += (block[c] ?? block[0])[from + i] * gain;
      }
    });
  }

  /** Puts `channels` where the samples just taken were. */
  putBack(channels: Float32Array[]): void {
    const block = this.blocks[0];
    if (block && this.read > 0) { this.blocks[0] = block.map((ch) => ch.subarray(this.read)); this.read = 0; }
    this.blocks.unshift(channels);
    this.waiting += channels[0].length;
    this.frame -= channels[0].length;
  }
}

/**
 * `from` faded out under `to` fading in, written into `to`. Equal power keeps the level of two different sounds, but two
 * loud peaks that meet would pass the ceiling: then the curve is bent towards a straight crossfade, which never can,
 * just as far as the highest peak needs.
 */
function crossfade(from: Float32Array[], to: Float32Array[], alike: boolean): void {
  const count = to[0].length;
  let power = alike ? 0 : 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const x = (i + 0.5) / count;
      const a = Math.cos((x * Math.PI) / 2);
      const b = Math.sin((x * Math.PI) / 2);
      for (let c = 0; c < to.length; c++) {
        const straight = from[c][i] * (1 - x) + to[c][i] * x;
        const more = from[c][i] * a + to[c][i] * b - straight;
        if (pass === 1) to[c][i] = straight + more * power;
        else if (Math.abs(straight + more * power) > CEILING) power = Math.max(0, (Math.sign(more) * CEILING - straight) / more);
      }
    }
  }
}

export class PlayQueue {
  private current: Playing | null = null;
  private next: Playing | null = null;
  /** Fading out after a stop. */
  private leaving: Playing | null = null;
  private isDry = false;
  private readonly fade: number;

  constructor(private readonly sampleRate: number, private readonly emit: (event: QueueEvent) => void) {
    this.fade = Math.round(FADE_SECONDS * sampleRate);
  }

  command(c: QueueCommand): void {
    if (c.type === 'stream') {
      this.next = new Playing(c.id, c.after, c.alike);
    } else if (c.type === 'samples') {
      const to = [this.next, this.current].find((s) => s?.id === c.id);
      to?.add(c.channels, c.last);
    } else {
      this.next = null;
      if (this.current && !this.current.finished) {
        this.leaving = this.current;
        this.leaving.slope = -1 / this.fade;
      }
      this.current = null;
    }
  }

  /** Samples to play before `next` takes over: 0 is now, Infinity not in sight. */
  private untilNext(): number {
    const { next, current } = this;
    if (!next || (next.waiting === 0 && !next.last)) return Infinity;
    if (!current || current.finished || this.isDry || current.id !== next.after?.id) return 0;
    const left = next.after.frame - current.frame;
    if (left >= 0) return left;
    // Late: only once there is enough of it to catch up with.
    return next.last || next.waiting > Math.round(-left * next.after.pace) ? 0 : Infinity;
  }

  private takeOver(next: Playing, channels: number, time: number): void {
    const { current } = this;
    const from = current && !current.finished ? current : this.leaving;
    if (from && from === current && !this.isDry && next.after?.id === current.id) {
      next.skip(Math.max(0, Math.round((current.frame - next.after.frame) * next.after.pace)));
    }
    this.current = next;
    this.next = null;
    this.leaving = null;
    this.isDry = false;
    // Out of silence it starts at full level: a fade would shave the first attack.
    if (from) {
      const count = Math.min(this.fade, next.waiting);
      const [old, fresh] = [from, next].map((stream) => {
        const taken = Array.from({ length: channels }, () => new Float32Array(count));
        stream.mix(taken, 0, count);
        return taken;
      });
      if (count > 0) {
        crossfade(old, fresh, next.alike);
        next.putBack(fresh);
      }
    }
    this.emit({ type: 'at', id: next.id, frame: next.frame, time });
  }

  /** Fills `out` (already silent) for the callback at context time `time`. */
  process(out: Float32Array[], time: number): void {
    const count = out[0].length;
    for (let done = 0; done < count;) {
      const until = this.untilNext();
      if (until === 0) this.takeOver(this.next!, out.length, time + done / this.sampleRate);
      const n = Math.min(count - done, until === 0 ? Infinity : until);
      this.playInto(out, done, n, time + done / this.sampleRate);
      done += n;
    }
  }

  private playInto(out: Float32Array[], offset: number, count: number, time: number): void {
    if (this.leaving) {
      const got = this.leaving.mix(out, offset, count);
      if (this.leaving.level === 0 || got < count) this.leaving = null;
    }
    const playing = this.current;
    if (!playing) return;
    const got = playing.mix(out, offset, count);
    if (playing.finished) {
      this.current = null;
      this.emit({ type: 'ended', id: playing.id });
    } else if (got < count) {
      if (!this.isDry) this.emit({ type: 'dry', id: playing.id });
      this.isDry = true;
      playing.level = 0;
      playing.slope = 1 / this.fade;
    } else if (this.isDry) {
      this.isDry = false;
      this.emit({ type: 'at', id: playing.id, frame: playing.frame - got, time });
    }
  }

  /** Where the stream now playing is, for the page's clock. */
  report(time: number): void {
    if (this.current && !this.isDry) this.emit({ type: 'at', id: this.current.id, frame: this.current.frame, time });
  }
}
