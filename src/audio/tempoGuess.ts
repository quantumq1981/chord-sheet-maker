// tempoGuess.ts — a tempo suggestion from the note starts of a recording (pure, W6 part 2).
//
// The starts become an onset envelope (10 ms bins, each start a small bump weighted by
// its loudness); its autocorrelation is high at the beat's period and its multiples.
// Every whole BPM from MIN_BPM to MAX_BPM is scored by the autocorrelation at one beat
// and (half as much) two beats, times a broad preference for tempos near 110 — which
// settles "120 or 60?" the way most people count. It is a suggestion: the sheet shows
// it in an editable field.

export const MIN_BPM = 40;
export const MAX_BPM = 240;
/** Starts closer than this are one onset (a strum, a chord). */
export const ONSET_MERGE_SEC = 0.04;
const BIN = 0.01;

export interface Onset {
  /** Seconds. */
  at: number;
  weight: number;
}

export interface TempoGuess {
  bpm: number;
  /** 0…1: how clearly the starts keep that beat (0 = too few notes to tell). */
  confidence: number;
}

/** Note starts merged into onsets (a strum is one), weighted by summed loudness. */
export function onsetsOf(notes: readonly { start: number; amp: number }[]): Onset[] {
  const sorted = [...notes].filter((n) => Number.isFinite(n.start)).sort((a, b) => a.start - b.start);
  const out: Onset[] = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && n.start - last.at <= ONSET_MERGE_SEC) last.weight += Math.max(0, n.amp);
    else out.push({ at: n.start, weight: Math.max(0, n.amp) });
  }
  return out;
}

/** A tempo for the onsets; fewer than 4 onsets → 120 with confidence 0. */
export function guessTempo(onsets: readonly Onset[]): TempoGuess {
  const used = onsets.filter((o) => o.weight > 0 && Number.isFinite(o.at));
  if (used.length < 4) return { bpm: 120, confidence: 0 };
  const t0 = Math.min(...used.map((o) => o.at));
  const span = Math.max(...used.map((o) => o.at)) - t0;
  const n = Math.ceil(span / BIN) + 8;
  const env = new Float64Array(n);
  const bump = [0.25, 0.6, 1, 0.6, 0.25];
  for (const o of used) {
    const c = Math.round((o.at - t0) / BIN) + 2;
    bump.forEach((b, k) => {
      const i = c - 2 + k;
      if (i >= 0 && i < n) env[i] += b * o.weight;
    });
  }
  let energy = 0;
  for (let i = 0; i < n; i++) energy += env[i] * env[i];
  if (energy <= 0) return { bpm: 120, confidence: 0 };
  const acAt = (lag: number): number => {
    const lo = Math.floor(lag);
    const fr = lag - lo;
    const one = (l: number) => {
      if (l <= 0 || l >= n) return 0;
      let s = 0;
      for (let i = 0; i + l < n; i++) s += env[i] * env[i + l];
      return s / energy;
    };
    return one(lo) * (1 - fr) + one(lo + 1) * fr;
  };
  let best = { bpm: 120, score: -Infinity, ac: 0 };
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm++) {
    const lag = 60 / bpm / BIN;
    const ac = acAt(lag);
    const prior = Math.exp(-0.5 * Math.log2(bpm / 110) ** 2);
    const score = (ac + 0.5 * acAt(2 * lag)) * prior;
    if (score > best.score) best = { bpm, score, ac };
  }
  return { bpm: refine(used, best.bpm), confidence: Math.max(0, Math.min(1, best.ac)) };
}

/**
 * The whole-BPM grid and the 10 ms bins leave the guess a little off (118 for 120). The
 * onsets that fall near a beat of the guess are fitted to a straight line (time against
 * beat number, weighted by loudness); its slope is the beat. The beat's phase comes from
 * the onsets themselves, so a first note off the beat doesn't spoil the fit.
 */
function refine(onsets: readonly Onset[], bpm: number): number {
  const period = 60 / bpm;
  let s = 0;
  let c = 0;
  for (const o of onsets) {
    s += o.weight * Math.sin((2 * Math.PI * o.at) / period);
    c += o.weight * Math.cos((2 * Math.PI * o.at) / period);
  }
  const phase = (Math.atan2(s, c) / (2 * Math.PI)) * period;
  const pts = onsets
    .map((o) => ({ k: Math.round((o.at - phase) / period), t: o.at, w: o.weight }))
    .filter((p) => Math.abs(p.t - phase - p.k * period) < 0.15 * period);
  if (pts.length < 4 || new Set(pts.map((p) => p.k)).size < 3) return bpm;
  const sw = pts.reduce((a, p) => a + p.w, 0);
  const mk = pts.reduce((a, p) => a + p.w * p.k, 0) / sw;
  const mt = pts.reduce((a, p) => a + p.w * p.t, 0) / sw;
  const num = pts.reduce((a, p) => a + p.w * (p.k - mk) * (p.t - mt), 0);
  const den = pts.reduce((a, p) => a + p.w * (p.k - mk) ** 2, 0);
  if (!(den > 0) || !(num > 0)) return bpm;
  const fitted = Math.round(60 / (num / den));
  return Math.abs(fitted - bpm) <= 4 ? Math.max(MIN_BPM, Math.min(MAX_BPM, fitted)) : bpm;
}
