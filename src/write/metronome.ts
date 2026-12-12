// metronome.ts — the click for a live take (Phase W3 part 2).
//
// Pure: `takePosition` (where in the take a moment is). Browser: `startMetronome`
// schedules Web Audio clicks a little ahead (a count-in bar, then — if asked — a click
// through the take) and returns the take's first downbeat on performance.now()'s clock,
// the clock Web MIDI stamps its messages with, so recorded notes line up with the click.

import { claimPlayback, releasePlayback } from '../shell/audioSession';
import { barMs, clickPlan } from './liveTake';
import type { TimeSig } from './model';

/** The bar (1-based; 0 and below = count-in) and beat (1-based) at `nowMs`. */
export function takePosition(nowMs: number, startMs: number, ts: TimeSig, bpm: number): { bar: number; beat: number } {
  const bar = barMs(ts, bpm);
  const { clicks, ms } = clickPlan(ts, bpm);
  const t = nowMs - startMs;
  const b = Math.floor(t / bar);
  const beat = Math.min(clicks, Math.floor((t - b * bar) / ms) + 1);
  return { bar: b + 1, beat };
}

export interface Metronome {
  /** The take's first downbeat (end of the count-in), performance.now() ms. */
  startMs: number;
  stop(): void;
}

const LEAD_IN_S = 0.2;
const LOOKAHEAD_S = 0.25;

export function startMetronome(opts: { ts: TimeSig; bpm: number; countInBars?: number; click?: boolean }): Metronome {
  const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
  const ctx = new AC();
  claimPlayback();
  void ctx.resume?.();
  const { clicks, ms } = clickPlan(opts.ts, opts.bpm);
  const countIn = Math.max(0, opts.countInBars ?? 1);
  const t0 = ctx.currentTime + LEAD_IN_S;
  // Map the audio clock to performance.now(): getOutputTimestamp includes output latency.
  const out = ctx.getOutputTimestamp?.();
  const offsetMs = out && out.performanceTime && out.contextTime !== undefined
    ? out.performanceTime - out.contextTime * 1000
    : performance.now() - ctx.currentTime * 1000;
  const startMs = offsetMs + (t0 + (countIn * barMs(opts.ts, opts.bpm)) / 1000) * 1000;

  let n = 0; // clicks scheduled so far
  const tick = () => {
    while (t0 + (n * ms) / 1000 < ctx.currentTime + LOOKAHEAD_S) {
      const inCountIn = n < countIn * clicks;
      if (inCountIn || opts.click !== false) {
        const at = t0 + (n * ms) / 1000;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = n % clicks === 0 ? 1760 : 1175;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(inCountIn ? 0.5 : 0.35, at + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
        osc.connect(g).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.06);
      }
      n++;
    }
  };
  tick();
  const timer = window.setInterval(tick, 25);
  return {
    startMs,
    stop() {
      window.clearInterval(timer);
      void ctx.close();
      releasePlayback();
    },
  };
}
