// resampler.ts — reads a signal at a fractional step with a windowed sinc (pure): what turns "slower" into "higher".
// Images and aliases stay more than 100 dB down; up to 90 % of the band that is left passes within 0.1 dB.

const PHASES = 512;
/** Zero crossings of the sinc on each side. */
const CROSSINGS = 32;
/** Kaiser window, about −110 dB. */
const BETA = 11;
const PASSBAND = 0.94;

function bessel0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > sum * 1e-12; k++) { term *= (x / (2 * k)) ** 2; sum += term; }
  return sum;
}

export class Resampler {
  /** Samples needed on each side of the reading point. */
  readonly half: number;
  private readonly taps: number;
  /** PHASES + 1 rows: the kernel at each fraction of a sample. */
  private readonly table: Float32Array;

  constructor(step: number) {
    const cutoff = PASSBAND * Math.min(1, 1 / step);
    this.half = Math.ceil(CROSSINGS / cutoff);
    this.taps = 2 * this.half;
    this.table = new Float32Array((PHASES + 1) * this.taps);
    const edge = bessel0(BETA);
    for (let p = 0; p <= PHASES; p++) {
      const row = this.table.subarray(p * this.taps, (p + 1) * this.taps);
      let sum = 0;
      for (let k = 0; k < this.taps; k++) {
        const t = k - (this.half - 1) - p / PHASES;
        const x = t / this.half;
        const window = Math.abs(x) >= 1 ? 0 : bessel0(BETA * Math.sqrt(1 - x * x)) / edge;
        const sinc = t === 0 ? 1 : Math.sin(Math.PI * cutoff * t) / (Math.PI * cutoff * t);
        row[k] = sinc * window;
        sum += row[k];
      }
      for (let k = 0; k < this.taps; k++) row[k] /= sum;
    }
  }

  /** The signal at `index + fraction`; it needs samples index − half + 1 … index + half. */
  at(signal: Float32Array, index: number, fraction: number): number {
    const { taps, table } = this;
    const position = fraction * PHASES;
    const row = Math.min(PHASES - 1, Math.floor(position));
    const mix = position - row;
    const a = row * taps;
    const b = a + taps;
    const from = index - this.half + 1;
    let low = 0;
    let high = 0;
    for (let k = 0; k < taps; k++) {
      const v = signal[from + k];
      low += v * table[a + k];
      high += v * table[b + k];
    }
    return low + (high - low) * mix;
  }
}
