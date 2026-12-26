// practiceTransport.ts — the practice player's settings and their limits: speed, pitch, loop points, the part of the
// waveform on screen (pure; usePracticeAudio.ts keeps them, audio/practice/ plays them).

export const MIN_RATE = 0.25;
export const MAX_RATE = 1.5;
export const RATE_STEP = 0.01;
export const MAX_SEMITONES = 12;
export const MAX_CENTS = 50;
/** Shorter loops are a buzz, not a passage. */
export const MIN_LOOP_SECONDS = 0.25;

export interface LoopPoints {
  enabled: boolean;
  start: number | null;
  end: number | null;
}

export interface LoopRegion {
  start: number;
  end: number;
}

/** Raise the speed by `step` after every `every` repeats of the loop, up (or down) to `to`. */
export interface TrainerSettings {
  enabled: boolean;
  to: number;
  step: number;
  every: number;
}

export const NO_LOOP: LoopPoints = { enabled: false, start: null, end: null };
export const TRAINER_OFF: TrainerSettings = { enabled: false, to: 1, step: 0.05, every: 2 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** `|| 0`: Math.round(-0.2) is -0. */
function whole(value: number, limit: number): number {
  return Number.isFinite(value) ? clamp(Math.round(value), -limit, limit) || 0 : 0;
}

/** Clamped and in whole percents; anything that isn't a number is normal speed. */
export function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return clamp(Math.round(rate * 100) / 100, MIN_RATE, MAX_RATE);
}

export const clampSemitones = (semitones: number): number => whole(semitones, MAX_SEMITONES);
export const clampCents = (cents: number): number => whole(cents, MAX_CENTS);

export function clampPosition(seconds: number, duration: number): number {
  return Number.isFinite(seconds) ? clamp(seconds, 0, Math.max(0, duration)) : 0;
}

/** The region being looped, or null when the loop is off or incomplete. */
export function activeLoop(loop: LoopPoints): LoopRegion | null {
  if (!loop.enabled || loop.start === null || loop.end === null) return null;
  return { start: loop.start, end: loop.end };
}

/** A at `at`. A new A too close to B, or after it, starts a new loop: B goes. */
export function withLoopStart(loop: LoopPoints, at: number): LoopPoints {
  if (loop.end !== null && loop.end - at < MIN_LOOP_SECONDS) return { enabled: false, start: at, end: null };
  return { ...loop, start: at };
}

/** B at `at`, which completes the loop and turns it on. Without an A the loop starts at 0. Null: B is not after A. */
export function withLoopEnd(loop: LoopPoints, at: number): LoopPoints | null {
  const start = loop.start ?? 0;
  if (at - start < MIN_LOOP_SECONDS) return null;
  return { enabled: true, start, end: at };
}

/** A or B moved to `at` (dragged or nudged): it stops short of the other end and of the recording's ends. */
export function moveLoopPoint(loop: LoopPoints, which: 'start' | 'end', at: number, duration: number): LoopPoints {
  if (!Number.isFinite(at)) return loop;
  if (which === 'start') return { ...loop, start: clamp(at, 0, Math.max(0, (loop.end ?? duration) - MIN_LOOP_SECONDS)) };
  return { ...loop, end: clamp(at, Math.min(duration, (loop.start ?? 0) + MIN_LOOP_SECONDS), duration) };
}

/** The passage from `a` to `b`, in either order, looped; null when it is too short to be one. */
export function loopOver(a: number, b: number, duration: number): LoopPoints | null {
  const start = clampPosition(Math.min(a, b), duration);
  const end = clampPosition(Math.max(a, b), duration);
  return end - start < MIN_LOOP_SECONDS ? null : { enabled: true, start, end };
}

/** The part of the recording the waveform shows: all of it, or the loop with some of what is around it. */
export function waveformView(loop: LoopPoints, zoomed: boolean, duration: number): LoopRegion {
  if (!zoomed || loop.start === null || loop.end === null) return { start: 0, end: duration };
  const around = Math.max(1, (loop.end - loop.start) * 0.25);
  return { start: Math.max(0, loop.start - around), end: Math.min(duration, loop.end + around) };
}

/** `peaks` (lowest and highest sample of each slice, in pairs) as `columns` columns over `view`. */
export function waveformColumns(peaks: Float32Array, duration: number, view: LoopRegion, columns: number): { low: number; high: number }[] {
  const slices = peaks.length / 2;
  const at = (column: number) => ((view.start + ((view.end - view.start) * column) / columns) / duration) * slices;
  return Array.from({ length: columns }, (_, column) => {
    let low = 0;
    let high = 0;
    const from = Math.max(0, Math.floor(at(column)));
    const to = Math.min(slices, Math.max(from + 1, Math.ceil(at(column + 1))));
    for (let s = from; s < to; s++) {
      low = Math.min(low, peaks[s * 2]);
      high = Math.max(high, peaks[s * 2 + 1]);
    }
    return { low, high };
  });
}

/** MM:SS. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** M:SS.hh, for loop points. */
export function formatPrecise(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 100)) : 0;
  const rest = total % 6000;
  return `${Math.floor(total / 6000)}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}

export const formatPercent = (rate: number): string => `${Math.round(rate * 100)}%`;
