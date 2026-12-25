// playQueue.ts — what the audio thread does (pure): play finished samples in order, and move from one stream to the
// next with a short crossfade. No signal processing here: a callback has about 2.7 ms, and must never miss it.

/** Changing over from a stream to the next, stopping, and starting. */
export const FADE_SECONDS = 0.015;

export type QueueCommand =
  /**
   * A new stream takes over once its first samples are here: at once, or, with `after`, when stream `after.id` has
   * played `after.frame` samples (if that stream is not the one playing any more: at once).
   * `alike`: both streams are the same sound (only what comes later differs), so a plain crossfade keeps the level.
   */
  | { type: 'stream'; id: number; after: { id: number; frame: number } | null; alike: boolean }
  | { type: 'samples'; id: number; channels: Float32Array[]; last: boolean }
  /** Fade out and forget everything. */
  | { type: 'stop' };

export type QueueEvent =
  /** At context time `time` the next sample to play was number `frame` of stream `id`. */
  | { type: 'at'; id: number; frame: number; time: number }
  | { type: 'ended'; id: number }
  /** The queue ran dry: silence until more arrives. */
  | { type: 'dry'; id: number };

/** One stream's samples, and how loud it is: 0 to 1, moving by `slope` every sample. */
class Playing {
  private readonly blocks: Float32Array[][] = [];
  private read = 0;
  /** Samples taken so far. */
  frame = 0;
  last = false;
  level = 0;
  slope = 0;
  /** Its fade is a straight line (crossing into the same sound) instead of equal power. */
  straight = false;
  constructor(readonly id: number, readonly after: { id: number; frame: number } | null, readonly alike: boolean) {}

  add(channels: Float32Array[], last: boolean): void {
    if (channels[0]?.length) this.blocks.push(channels);
    if (last) this.last = true;
  }

  get ready(): boolean { return this.blocks.length > 0 || this.last; }
  get finished(): boolean { return this.last && this.blocks.length === 0; }

  /** Adds the next samples to `out`; returns how many there were. */
  mix(out: Float32Array[], count: number): number {
    let done = 0;
    while (done < count && this.blocks.length > 0) {
      const block = this.blocks[0];
      const n = Math.min(count - done, block[0].length - this.read);
      for (let i = 0; i < n; i++) {
        if (this.slope !== 0) {
          this.level += this.slope;
          if (this.level >= 1 || this.level <= 0) { this.level = this.level >= 1 ? 1 : 0; this.slope = 0; }
        }
        const gain = this.straight || this.level === 0 || this.level === 1 ? this.level : Math.sin((this.level * Math.PI) / 2);
        for (let c = 0; c < out.length; c++) out[c][done + i] += (block[c] ?? block[0])[this.read + i] * gain;
      }
      done += n;
      this.read += n;
      if (this.read === block[0].length) { this.blocks.shift(); this.read = 0; }
    }
    this.frame += done;
    return done;
  }
}

export class PlayQueue {
  private current: Playing | null = null;
  private next: Playing | null = null;
  /** Fading out. */
  private leaving: Playing | null = null;
  private isDry = false;
  private readonly slope: number;

  constructor(sampleRate: number, private readonly emit: (event: QueueEvent) => void) {
    this.slope = 1 / Math.round(FADE_SECONDS * sampleRate);
  }

  command(c: QueueCommand): void {
    if (c.type === 'stream') {
      this.next = new Playing(c.id, c.after, c.alike);
    } else if (c.type === 'samples') {
      const to = [this.next, this.current].find((s) => s?.id === c.id);
      to?.add(c.channels, c.last);
    } else {
      this.next = null;
      this.leave(false);
    }
  }

  /** The current stream starts to fade out, from the level it has. */
  private leave(straight: boolean): void {
    if (this.current && !this.current.finished) {
      this.leaving = this.current;
      this.leaving.slope = -this.slope;
      this.leaving.straight = straight;
    }
    this.current = null;
  }

  private takeOver(next: Playing, time: number): void {
    this.leave(next.alike);
    this.current = next;
    this.next = null;
    this.isDry = false;
    if (this.leaving) {
      next.slope = this.slope;
      next.straight = next.alike;
    } else {
      // Out of silence at full level: a fade would shave the first attack.
      next.level = 1;
    }
    this.emit({ type: 'at', id: next.id, frame: 0, time });
  }

  /** Fills `out` (already silent) for the callback at context time `time`. */
  process(out: Float32Array[], time: number): void {
    const count = out[0].length;
    const { next, current } = this;
    if (next?.ready) {
      const wait = next.after !== null && current?.id === next.after.id && !current.finished && current.frame < next.after.frame;
      if (!wait) this.takeOver(next, time);
    }
    if (this.leaving) {
      const got = this.leaving.mix(out, count);
      if (this.leaving.level === 0 || got < count) this.leaving = null;
    }
    const playing = this.current;
    if (!playing) return;
    const got = playing.mix(out, count);
    if (playing.finished) {
      this.current = null;
      this.emit({ type: 'ended', id: playing.id });
    } else if (got < count) {
      if (!this.isDry) this.emit({ type: 'dry', id: playing.id });
      this.isDry = true;
      playing.level = 0;
      playing.slope = this.slope;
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
