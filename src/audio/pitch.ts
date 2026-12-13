// pitch.ts — single-note pitch detection for the live mic (W6 part 1).
//
// YIN (de Cheveigné & Kawahara 2002): difference function, cumulative-mean
// normalisation, absolute threshold, parabolic interpolation. The difference function
// is built from an FFT cross-correlation ("fast YIN"), O(W log W) per frame instead of
// O(W·τ), so a phone keeps up at ~94 frames a second. Pure and headless.

import { fft, nextPowerOfTwo } from './fft';

export interface Pitch {
  hz: number;
  /** 1 − the normalised difference at the chosen lag: ~1 for a clean periodic tone, low for noise. */
  clarity: number;
}

export interface PitchRange {
  minHz: number;
  maxHz: number;
  /** Frame length (samples): two periods of the lowest pitch, a power of two in 1024…4096. */
  frameSize: number;
  minMidi: number;
  maxMidi: number;
}

export const HOP = 512;
/** Highest fret the range reaches. */
const TOP_FRET = 24;
const MIN_FRAME = 1024;
const MAX_FRAME = 4096;

export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);

/** What a track can play (open strings + capo … top string at fret 24), with a semitone to spare each side. */
export function pitchRange(tuning: readonly number[], capo: number, sampleRate: number): PitchRange {
  if (!tuning.length) throw new Error('The track has no strings to listen for.');
  if (!(sampleRate > 0)) throw new Error('The microphone reported no sample rate.');
  const minMidi = Math.min(...tuning) + capo - 1;
  const maxMidi = Math.max(...tuning) + capo + TOP_FRET + 1;
  const minHz = midiToHz(minMidi) * 0.97;
  const maxHz = Math.min(midiToHz(maxMidi) * 1.03, sampleRate / 4);
  const frameSize = Math.min(MAX_FRAME, Math.max(MIN_FRAME, nextPowerOfTwo(Math.ceil((2 * sampleRate) / minHz))));
  return { minHz, maxHz, frameSize, minMidi, maxMidi };
}

/** Root mean square of `x[from, to)`. */
export function rms(x: ArrayLike<number>, from = 0, to = x.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return to > from ? Math.sqrt(s / (to - from)) : 0;
}

/**
 * The pitch of one frame, or null when the frame is silent or no lag in range exists.
 * The integration window is half the frame; lags run up to half the frame.
 */
export function detectPitch(frame: ArrayLike<number>, sampleRate: number, opts: { minHz: number; maxHz: number; threshold?: number }): Pitch | null {
  const W = frame.length;
  const N = Math.floor(W / 2);
  const tauMax = Math.min(N - 1, Math.floor(sampleRate / opts.minHz));
  const tauMin = Math.max(2, Math.floor(sampleRate / opts.maxHz));
  if (tauMax <= tauMin + 2) return null;
  const threshold = opts.threshold ?? 0.15;

  // r(τ) = Σ_{j<N} x[j]·x[j+τ] via FFT: R = X · conj(Y), Y = the first N samples.
  const size = nextPowerOfTwo(2 * W);
  const xr = new Float64Array(size), xi = new Float64Array(size);
  const yr = new Float64Array(size), yi = new Float64Array(size);
  for (let i = 0; i < W; i++) xr[i] = frame[i];
  for (let i = 0; i < N; i++) yr[i] = frame[i];
  fft(xr, xi);
  fft(yr, yi);
  for (let i = 0; i < size; i++) {
    const a = xr[i], b = xi[i], c = yr[i], d = -yi[i];
    xr[i] = a * c - b * d;
    xi[i] = a * d + b * c;
  }
  fft(xr, xi, true);

  // e(τ) = Σ_{j<N} x[j+τ]²: a sliding sum of squares.
  const sq = new Float64Array(W + 1);
  for (let i = 0; i < W; i++) sq[i + 1] = sq[i] + frame[i] * frame[i];
  const e0 = sq[N];
  if (e0 <= 1e-12) return null;

  // d'(τ): the cumulative-mean-normalised difference.
  const dn = new Float64Array(tauMax + 2);
  dn[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    const d = Math.max(0, e0 + (sq[tau + N] - sq[tau]) - 2 * xr[tau]);
    running += d;
    dn[tau] = running > 0 ? (d * tau) / running : 1;
  }

  // The first dip under the threshold (then down to its bottom), else the lowest point.
  let best = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (dn[tau] < threshold) {
      while (tau + 1 <= tauMax && dn[tau + 1] < dn[tau]) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) {
    best = tauMin;
    for (let tau = tauMin + 1; tau <= tauMax; tau++) if (dn[tau] < dn[best]) best = tau;
  }

  // Parabolic interpolation around the dip.
  let shift = 0;
  if (best > 1 && best < tauMax + 1) {
    const a = dn[best - 1], b = dn[best], c = dn[best + 1];
    const den = a - 2 * b + c;
    if (den > 0) shift = Math.max(-1, Math.min(1, (a - c) / (2 * den)));
  }
  const hz = sampleRate / (best + shift);
  if (hz < opts.minHz || hz > opts.maxHz) return null;
  return { hz, clarity: Math.max(0, Math.min(1, 1 - dn[best])) };
}
