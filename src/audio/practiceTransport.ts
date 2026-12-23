// practiceTransport.ts — the practice player's arithmetic: where playback is, how an A-B loop wraps, and the
// limits of speed and pitch. Pure (no Web Audio, no React); usePracticeAudio.ts runs it.
//
// The position is computed from the AudioContext clock, not read from Signalsmith Stretch: the node's own
// time messages run ahead of what is heard by its latency.

export const MIN_RATE = 0.5;
export const MAX_RATE = 1.5;
export const RATE_STEP = 0.05;
export const MAX_SEMITONES = 12;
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

/** "At context time `at`, the recording is at `position`, moving at `rate`." */
export interface ClockAnchor {
  at: number;
  position: number;
  rate: number;
}

export const NO_LOOP: LoopPoints = { enabled: false, start: null, end: null };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Clamped and on the 0.05 grid; anything that isn't a number is normal speed. */
export function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return clamp(Math.round(rate / RATE_STEP) / Math.round(1 / RATE_STEP), MIN_RATE, MAX_RATE);
}

export function clampSemitones(semitones: number): number {
  if (!Number.isFinite(semitones)) return 0;
  // `|| 0`: Math.round(-0.2) is -0.
  return clamp(Math.round(semitones), -MAX_SEMITONES, MAX_SEMITONES) || 0;
}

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

/** Where playback really goes from `position`: at or past B it goes back to A. */
export function entryPosition(position: number, loop: LoopRegion | null): number {
  return loop && position >= loop.end ? loop.start : position;
}

/** The position heard at context time `now`; it holds still until the anchor's own time. */
export function positionAt(anchor: ClockAnchor, now: number, loop: LoopRegion | null, duration: number): number {
  const position = anchor.position + Math.max(0, now - anchor.at) * anchor.rate;
  if (loop && position >= loop.end) return loop.start + ((position - loop.start) % (loop.end - loop.start));
  return Math.min(position, duration);
}

/** MM:SS. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
