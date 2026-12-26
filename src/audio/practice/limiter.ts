// limiter.ts — a look-ahead peak limiter (pure). Nothing leaves it above the ceiling, and sound that never reaches the
// ceiling leaves it bit for bit as it came in.
//
// Why the player has one: stretching or shifting a finished master moves its phases, so peaks the mastering engineer
// had limited to full scale come back 3–5 dB over it, and the browser cuts those flat: crackle on loud records
// (measured 2026-12-25: 85 clips a second at 1.0x). The gain starts falling LOOKAHEAD before a peak arrives, so it bends
// the level instead of the waveform.

const LOOKAHEAD_SECONDS = 0.005;
const RELEASE_SECONDS = 0.08;

export class PeakLimiter {
  /** The output is this many samples late. */
  readonly delay: number;
  private readonly release: number;
  private readonly held: Float32Array[];
  /** Sliding minimum of the needed gain: a queue of falling candidates. */
  private readonly queueAt: Float64Array;
  private readonly queueGain: Float64Array;
  private queueHead = 0;
  private queueTail = 0;
  /** The last `delay` envelope values, averaged: that is what makes the gain smooth. */
  private readonly envelopes: Float64Array;
  private sum: number;
  /** Envelope values below 1 in the average; at 0 the gain is exactly 1. */
  private active = 0;
  private envelope = 1;
  private n = 0;

  constructor(channels: number, sampleRate: number, private readonly ceiling: number) {
    this.delay = Math.max(1, Math.round(LOOKAHEAD_SECONDS * sampleRate));
    this.release = 1 - Math.exp(-1 / (RELEASE_SECONDS * sampleRate));
    this.held = Array.from({ length: channels }, () => new Float32Array(this.delay));
    this.queueAt = new Float64Array(this.delay + 2);
    this.queueGain = new Float64Array(this.delay + 2);
    this.envelopes = new Float64Array(this.delay).fill(1);
    this.sum = this.delay;
  }

  /** Limits `count` samples of `block` in place, from `offset`; what comes out went in `delay` samples ago. */
  process(block: Float32Array[], offset = 0, count = block[0].length - offset): void {
    const { delay, ceiling, held, queueAt, queueGain, envelopes } = this;
    const size = queueAt.length;
    for (let i = offset; i < offset + count; i++, this.n++) {
      let peak = 0;
      for (const ch of block) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
      const need = peak > ceiling ? ceiling / peak : 1;
      while (this.queueTail !== this.queueHead && queueGain[(this.queueTail + size - 1) % size] >= need) {
        this.queueTail = (this.queueTail + size - 1) % size;
      }
      queueAt[this.queueTail] = this.n;
      queueGain[this.queueTail] = need;
      this.queueTail = (this.queueTail + 1) % size;
      if (queueAt[this.queueHead] < this.n - delay) this.queueHead = (this.queueHead + 1) % size;

      const lowest = queueGain[this.queueHead];
      const risen = this.envelope + (1 - this.envelope) * this.release;
      this.envelope = Math.min(lowest, risen > 0.99999 ? 1 : risen);
      const slot = this.n % delay;
      if (envelopes[slot] < 1) this.active--;
      if (this.envelope < 1) this.active++;
      this.sum += this.envelope - envelopes[slot];
      envelopes[slot] = this.envelope;
      if (this.active === 0) this.sum = delay;
      const gain = this.active === 0 ? 1 : this.sum / delay;

      for (let c = 0; c < block.length; c++) {
        const late = held[c][slot];
        held[c][slot] = block[c][i];
        // The clamp only catches rounding: the average is already at or under what the peak needs.
        const v = late * gain;
        block[c][i] = gain === 1 ? late : Math.max(-ceiling, Math.min(ceiling, v));
      }
    }
  }
}
