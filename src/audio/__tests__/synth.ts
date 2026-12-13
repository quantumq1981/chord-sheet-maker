// Test signals for the live-mic analysis (W6 part 1). Deterministic: noise is seeded.
import { midiToHz } from '../pitch';

export const SR = 48000;

/** A seeded noise source in [-1, 1). */
export function noiseSource(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return (s / 0x100000000) * 2 - 1;
  };
}

export interface Tone {
  midi: number;
  /** Seconds from the buffer's start. */
  at: number;
  len: number;
  amp?: number;
  /** Harmonic amplitudes, fundamental first (default: a plain sine). */
  harmonics?: number[];
  /** Exponential decay time constant (s): a plucked string. Default: steady. */
  decay?: number;
  /** Vibrato depth (semitones) and rate (Hz). */
  vibrato?: { depth: number; rate: number };
}

/** A buffer of `seconds` holding the tones (and optional noise bursts / background hiss). */
export function render(seconds: number, tones: Tone[], extra: { bursts?: number[]; hiss?: number } = {}): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (const t of tones) {
    const h = t.harmonics ?? [1];
    const amp = t.amp ?? 0.3;
    const from = Math.round(t.at * SR);
    const to = Math.min(out.length, Math.round((t.at + t.len) * SR));
    let phase = 0;
    for (let i = from; i < to; i++) {
      const s = (i - from) / SR;
      const f = midiToHz(t.midi + (t.vibrato ? t.vibrato.depth * Math.sin(2 * Math.PI * t.vibrato.rate * s) : 0));
      phase += (2 * Math.PI * f) / SR;
      const env = (t.decay ? Math.exp(-s / t.decay) : 1) * Math.min(1, s / 0.003) * Math.min(1, (to - i) / (0.005 * SR));
      let v = 0;
      for (let k = 0; k < h.length; k++) v += h[k] * Math.sin((k + 1) * phase);
      out[i] += amp * env * v;
    }
  }
  const rnd = noiseSource(7);
  for (const b of extra.bursts ?? []) {
    const from = Math.round(b * SR);
    for (let i = 0; i < 0.03 * SR && from + i < out.length; i++) out[from + i] += 0.5 * Math.exp(-i / (0.006 * SR)) * rnd();
  }
  if (extra.hiss) for (let i = 0; i < out.length; i++) out[i] += extra.hiss * rnd();
  return out;
}

/** A frame of `size` samples from the steady middle of a tone (past its attack), for the pitch detector alone. */
export function frameOf(size: number, tone: Omit<Tone, 'at' | 'len'>): Float32Array {
  const skip = Math.round(0.05 * SR);
  return render(size / SR + 0.1, [{ ...tone, at: 0, len: size / SR + 0.1 }]).slice(skip, skip + size);
}

/** A guitar-ish timbre: weak-ish fundamental, strong 2nd harmonic. */
export const GUITAR = [0.6, 1, 0.5, 0.35, 0.2, 0.1];
