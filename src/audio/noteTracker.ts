// noteTracker.ts — turn per-frame level + pitch into note-on/off events (W6 part 1).
//
// Monophonic: one note sounds at a time. Times are the caller's ms (the live take
// uses performance.now()'s clock, like Web MIDI), and an event's time is when the
// note STARTED, not when it was recognised, so detection latency never moves a note.
// Pure and headless.
//
// Rules (each one tested):
// - gate: a frame counts only above max(MIN_GATE, noise × 4); `noise` follows the
//   level of quiet frames while no note sounds.
// - attack: the level jumps ≥ 6 dB over the lowest of the two frames before. An attack
//   becomes a note only if the level is still ≥ 1.5 × the pre-attack level CONFIRM
//   frames later (a click or a knock dies sooner) AND a stable pitch is heard from
//   frames after the attack (skipping `settle` frames, whose window still holds the
//   previous sound). Same pitch again = a re-plucked note.
// - a stable pitch = STABLE frames in a row, clarity ≥ MIN_CLARITY, within 0.6
//   semitone of their median, inside [minMidi, maxMidi].
// - without an attack: from silence, a stable pitch starts a note (a soft or sung
//   entry) at the run's first frame; while a note sounds, a stable pitch ≥ 0.75
//   semitone away is a new note (legato, hammer-on) — but never an octave jump
//   (that is YIN's octave error, not playing).
// - release: two frames under the gate or 24 dB under the note's peak.
// - a note shorter than MIN_NOTE_MS is dropped; its note-on is only sent once it has
//   lasted that long.

import type { TakeEvent } from '../write/liveTake';

export interface FrameInfo {
  /** ms of the newest hop's first sample. */
  at: number;
  /** rms of the newest sound (the analyser uses one period of the lowest note). */
  level: number;
  hz: number | null;
  clarity: number;
}

export interface TrackerOptions {
  minMidi: number;
  maxMidi: number;
  /** Frames after an attack whose window still holds the previous sound. */
  settle?: number;
}

export interface TrackerReadout {
  /** The sounding note, if any. */
  midi: number | null;
  /** The newest frame's level (rms) and the gate in force. */
  level: number;
  gate: number;
}

export interface NoteTracker {
  push(f: FrameInfo): TakeEvent[];
  /** Ends a sounding note at `atMs` (Stop). */
  flush(atMs: number): TakeEvent[];
  current(): TrackerReadout;
}

export const MIN_GATE = 0.002; // ≈ −54 dBFS
export const MIN_CLARITY = 0.8;
export const MIN_NOTE_MS = 50;
const STABLE = 3;
const CONFIRM = 4;
const MAX_WAIT = 14;
const ATTACK_RATIO = 2; // 6 dB
const HOLD_RATIO = 1.5;
const RELEASE_RATIO = 16; // 24 dB
const KEEP_SEMITONES = 0.6;
const MOVE_SEMITONES = 0.75;

interface Sounding {
  midi: number;
  on: number;
  peak: number;
  sent: boolean;
  low: number; // frames in a row under the release level
  lowAt: number; // time of the first of them
}

interface Candidate { at: number; midi: number }

export function createNoteTracker(opts: TrackerOptions): NoteTracker {
  const settle = Math.max(0, opts.settle ?? 2);
  let noise = MIN_GATE / 4;
  let note: Sounding | null = null;
  let attack: { at: number; pre: number; frames: number; confirmed: boolean; cands: Candidate[] } | null = null;
  let run: Candidate[] = []; // pitched frames in a row
  const recent: number[] = []; // the last two levels
  let lastLevel = 0;

  const gate = () => Math.max(MIN_GATE, noise * 4);

  const stable = (c: Candidate[]): number | null => {
    if (c.length < STABLE) return null;
    const last = c.slice(-STABLE).map((x) => x.midi).sort((a, b) => a - b);
    const med = last[Math.floor(STABLE / 2)];
    return last.every((m) => Math.abs(m - med) <= KEEP_SEMITONES) ? med : null;
  };

  const end = (at: number, out: TakeEvent[]) => {
    if (!note) return;
    if (note.sent) out.push({ kind: 'off', midi: note.midi, time: Math.max(at, note.on) });
    else if (at - note.on >= MIN_NOTE_MS) {
      out.push({ kind: 'on', midi: note.midi, time: note.on }, { kind: 'off', midi: note.midi, time: at });
    }
    note = null;
  };
  const start = (midi: number, at: number, level: number, out: TakeEvent[]) => {
    end(at, out);
    note = { midi: Math.round(midi), on: at, peak: level, sent: false, low: 0, lowAt: at };
  };

  return {
    current: () => ({ midi: note?.sent ? note.midi : null, level: lastLevel, gate: gate() }),
    flush(atMs) {
      const out: TakeEvent[] = [];
      end(atMs, out);
      attack = null;
      run = [];
      return out;
    },
    push(f) {
      const out: TakeEvent[] = [];
      const g = gate();
      lastLevel = f.level;
      const pitched = f.hz !== null && f.clarity >= MIN_CLARITY && f.level >= g;
      const midi = pitched ? 69 + 12 * Math.log2(f.hz! / 440) : NaN;
      const cand: Candidate | null = pitched && midi >= opts.minMidi - 0.5 && midi <= opts.maxMidi + 0.5 ? { at: f.at, midi } : null;
      run = cand ? [...run.slice(-(STABLE - 1)), cand] : [];

      // Noise floor: quiet frames while nothing sounds.
      if (!note && !attack && f.level < g) noise = noise * 0.9 + f.level * 0.1;

      // Attack?
      const before = recent.length ? Math.min(...recent) : f.level;
      if (f.level >= g && f.level >= before * ATTACK_RATIO && !attack) {
        attack = { at: f.at, pre: before, frames: 0, confirmed: false, cands: [] };
      } else if (attack) {
        attack.frames++;
        if (attack.frames > settle && cand) attack.cands.push(cand);
        else if (attack.frames > settle && !cand) attack.cands = [];
        if (attack.frames === CONFIRM) attack.confirmed = f.level >= attack.pre * HOLD_RATIO;
        if (attack.frames >= CONFIRM && !attack.confirmed) attack = null;
        else if (attack.frames >= CONFIRM) {
          const p = stable(attack.cands);
          if (p !== null) {
            start(p, attack.at, f.level, out);
            attack = null;
            run = [];
          } else if (attack.frames >= MAX_WAIT) attack = null;
        }
      }
      recent.push(f.level);
      if (recent.length > 2) recent.shift();

      if (note) {
        note.peak = Math.max(note.peak, f.level);
        // Release.
        if (f.level < g || f.level * RELEASE_RATIO < note.peak) {
          if (note.low++ === 0) note.lowAt = f.at;
          if (note.low >= 2) { end(note.lowAt, out); run = []; return out; }
        } else note.low = 0;
        // Legato change (no attack pending): a stable pitch away from the note, not an octave.
        if (!attack) {
          const p = stable(run);
          if (p !== null && Math.abs(p - note.midi) >= MOVE_SEMITONES) {
            const jump = Math.abs(Math.round(p) - note.midi);
            if (jump % 12 !== 0) {
              start(p, run[run.length - STABLE].at, f.level, out);
              run = [];
            }
          }
        }
        if (note && !note.sent && f.at - note.on >= MIN_NOTE_MS) {
          out.push({ kind: 'on', midi: note.midi, time: note.on });
          note.sent = true;
        }
      } else if (!attack) {
        // A soft entry from silence.
        const p = stable(run);
        if (p !== null) {
          start(p, run[run.length - STABLE].at, f.level, out);
          run = [];
          if (f.at - note!.on >= MIN_NOTE_MS) { out.push({ kind: 'on', midi: note!.midi, time: note!.on }); note!.sent = true; }
        }
      }
      return out;
    },
  };
}
