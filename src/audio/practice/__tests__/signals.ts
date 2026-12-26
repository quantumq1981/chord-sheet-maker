// Sounds the practice player's tests play.
export const SR = 48_000;
export const seconds = (s: number) => Math.round(s * SR);

export const silence = (s: number) => new Float32Array(seconds(s));

export function tone(s: number, hz: number, level = 0.4): Float32Array {
  return silence(s).map((_, i) => level * Math.sin((2 * Math.PI * hz * i) / SR));
}

/** Repeatable noise, −1…1. */
export function noise(s: number, level = 0.3, seed = 7): Float32Array {
  let x = seed;
  return silence(s).map(() => { x = (x * 16_807) % 2_147_483_647; return level * ((x / 2_147_483_647) * 2 - 1); });
}

/** Noise bursts at these times, each gone after about 30 ms. */
export function hits(s: number, times: number[], level = 0.6): Float32Array {
  const out = silence(s);
  const n = noise(0.1, 1);
  for (const t of times) for (let i = 0; i < n.length && seconds(t) + i < out.length; i++) out[seconds(t) + i] += level * n[i] * Math.exp(-i / 400);
  return out;
}

export const peakOf = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
export const biggestStep = (x: Float32Array) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1])) : 0), 0);
export const rms = (x: Float32Array) => Math.sqrt(x.reduce((t, v) => t + v * v, 0) / x.length);

/** The time of the loudest 5 ms within `within` s of `near`. */
export function hitNear(x: Float32Array, near: number, within = 0.08): number {
  const w = seconds(0.005);
  let best = -1;
  let at = 0;
  for (let i = Math.max(0, seconds(near - within)); i < seconds(near + within); i += 24) {
    const e = rms(x.subarray(i, i + w));
    if (e > best) { best = e; at = i + w / 2; }
  }
  return at / SR;
}

/** Frequency from upward zero crossings. */
export function frequency(x: Float32Array): number {
  let first = -1;
  let last = 0;
  let count = 0;
  for (let i = 1; i < x.length; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) {
      const at = i - x[i] / (x[i] - x[i - 1]);
      if (first < 0) first = at; else count++;
      last = at;
    }
  }
  return (count * SR) / (last - first);
}
