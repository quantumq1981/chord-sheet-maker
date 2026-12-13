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

/**
 * performance.now() − context time (ms) for what is HEARD: getOutputTimestamp includes the
 * output latency, so a click scheduled at context time t sounds at offset + t·1000.
 */
export function outputOffsetMs(ctx: BaseAudioContext & { getOutputTimestamp?: () => AudioTimestamp }): number {
  const out = ctx.getOutputTimestamp?.();
  return out && out.performanceTime && out.contextTime !== undefined
    ? out.performanceTime - out.contextTime * 1000
    : performance.now() - ctx.currentTime * 1000;
}

export function newAudioContext(): AudioContext {
  const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
  return new AC({ latencyHint: 'interactive' });
}

/**
 * `ctx`: run on this context (the microphone's, so mic and click share one clock); it is
 * not closed on stop. `sound: 'noise'`: short unpitched ticks the pitch detector never
 * mistakes for a note (the mic hears the click: the beeps are A6 and D6, both on a guitar's neck).
 */
export function startMetronome(opts: { ts: TimeSig; bpm: number; countInBars?: number; click?: boolean; ctx?: AudioContext; sound?: 'beep' | 'noise' }): Metronome {
  const ownCtx = !opts.ctx;
  const ctx = opts.ctx ?? newAudioContext();
  claimPlayback();
  void ctx.resume?.();
  const { clicks, ms } = clickPlan(opts.ts, opts.bpm);
  const countIn = Math.max(0, opts.countInBars ?? 1);
  const t0 = ctx.currentTime + LEAD_IN_S;
  const startMs = outputOffsetMs(ctx) + (t0 + (countIn * barMs(opts.ts, opts.bpm)) / 1000) * 1000;
  let noise: AudioBuffer | null = null;
  if (opts.sound === 'noise') {
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.005));
  }

  let n = 0; // clicks scheduled so far
  // Scheduled ahead: on a shared context they would still sound after Stop.
  let queued: { src: AudioScheduledSourceNode; at: number }[] = [];
  const tick = () => {
    while (t0 + (n * ms) / 1000 < ctx.currentTime + LOOKAHEAD_S) {
      const inCountIn = n < countIn * clicks;
      if (inCountIn || opts.click !== false) {
        const at = t0 + (n * ms) / 1000;
        const g = ctx.createGain();
        if (noise) {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          g.gain.value = (n % clicks === 0 ? 0.8 : 0.45) * (inCountIn ? 1 : 0.8);
          src.connect(g).connect(ctx.destination);
          src.start(at);
          queued.push({ src, at });
        } else {
          const osc = ctx.createOscillator();
          osc.frequency.value = n % clicks === 0 ? 1760 : 1175;
          g.gain.setValueAtTime(0.0001, at);
          g.gain.exponentialRampToValueAtTime(inCountIn ? 0.5 : 0.35, at + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
          osc.connect(g).connect(ctx.destination);
          osc.start(at);
          osc.stop(at + 0.06);
          queued.push({ src: osc, at });
        }
      }
      n++;
    }
    queued = queued.filter((q) => q.at > ctx.currentTime - 0.1);
  };
  tick();
  const timer = window.setInterval(tick, 25);
  return {
    startMs,
    stop() {
      window.clearInterval(timer);
      for (const q of queued) { try { q.src.stop(); } catch { /* already stopped */ } }
      queued = [];
      if (ownCtx) void ctx.close();
      releasePlayback();
    },
  };
}
