// Plucked-string test recordings (Karplus–Strong), for the recorded-audio tests (W6 part 2).
// Deterministic: the excitation noise is seeded.
import { noiseSource } from './synth';

export interface Pluck {
  midi: number;
  /** Seconds from the buffer's start. */
  at: number;
  /** Seconds it rings before it is damped. */
  len: number;
  amp?: number;
}

/** A buffer of `seconds` at `sr` holding the plucks (each a decaying string, damped at its end). */
export function plucks(seconds: number, sr: number, notes: Pluck[], seed = 3): Float32Array {
  const out = new Float32Array(Math.round(seconds * sr));
  const rnd = noiseSource(seed);
  for (const p of notes) {
    const f = 440 * 2 ** ((p.midi - 69) / 12);
    const delay = sr / f - 0.5; // the two-point average adds half a sample
    const n = Math.min(out.length - Math.round(p.at * sr), Math.round(p.len * sr));
    if (n <= 0) continue;
    const y = new Float32Array(n);
    const exc = Math.ceil(delay);
    let lp = 0;
    for (let i = 0; i < Math.min(exc, n); i++) { lp = 0.6 * lp + 0.4 * rnd(); y[i] = lp; }
    const at = (x: number) => {
      if (x < 0) return 0;
      const i = Math.floor(x);
      const fr = x - i;
      return y[i] * (1 - fr) + (i + 1 < n ? y[i + 1] : 0) * fr;
    };
    const g = 0.9965;
    for (let i = exc; i < n; i++) y[i] = g * 0.5 * (at(i - delay) + at(i - delay - 1));
    const from = Math.round(p.at * sr);
    const amp = p.amp ?? 0.5;
    const fade = Math.round(0.01 * sr);
    for (let i = 0; i < n; i++) out[from + i] += amp * y[i] * Math.min(1, (n - i) / fade);
  }
  return out;
}

/** A strum: the chord's notes low → high, `spread` seconds apart. */
export function strum(midis: number[], at: number, len: number, spread = 0.012, amp = 0.35): Pluck[] {
  return [...midis].sort((a, b) => a - b).map((midi, i) => ({ midi, at: at + i * spread, len: len - i * spread, amp }));
}
