// stepEntry.ts — MIDI step entry: a chord played on a keyboard becomes the cursor's
// beat (pure, Phase W3).
//
// The pitches go on strings near where the hand already is (fingering.placeChord,
// looking back at the last fretted beat). A rest at the cursor first takes the step
// length (the last length key pressed), so playing quarter notes into an empty bar
// fills it note by note; a beat that already holds notes keeps its length and is
// overwritten. Then the cursor moves to the next beat (adding a bar at the end), on
// the string of the chord's top note.

import { placeChord, playable } from './fingering';
import { beatTicks, emptyBar, isPadding, midiName, type Cursor, type Duration, type EditBeat, type EditScore } from './model';
import { clampCursor, fail, moveCursor, ok, resizeBeat, withBar, type OpResult } from './ops';

export interface StepLength {
  dur: Duration;
  dots: 0 | 1 | 2;
}

export interface StepResult extends OpResult {
  /** Pitches that were played but couldn't be written (shown in the toast). */
  note?: string;
}

/** How many beats back to look for where the hand is. */
const LOOK_BACK = 16;

/** The hand's position before the cursor: the lowest fret above 0 of the last fretted beat. */
export function handBefore(score: EditScore, c: Cursor): number | null {
  const t = score.tracks[c.track];
  if (!t) return null;
  let bar = c.bar;
  let beat = c.beat - 1;
  for (let seen = 0; seen < LOOK_BACK && bar >= 0; seen++) {
    if (beat < 0) {
      bar--;
      if (bar < 0) break;
      beat = (t.bars[bar]?.beats.length ?? 0) - 1;
      continue;
    }
    const frets = (t.bars[bar]?.beats[beat]?.notes ?? []).filter((n) => !n.dead && n.fret > 0).map((n) => n.fret);
    if (frets.length) return Math.min(...frets);
    beat--;
  }
  return null;
}

function range(tuning: number[], capo: number): string {
  return `${midiName(tuning[0] + capo)}–${midiName(tuning[tuning.length - 1] + capo + 24)}`;
}

/** Write the chord `midis` at the cursor and step on. */
export function enterPitches(score: EditScore, cursor: Cursor, midis: number[], step?: StepLength): StepResult {
  const c0 = clampCursor(score, cursor);
  const track = score.tracks[c0.track];
  if (!track || !midis.length) return ok(score, c0);
  const fit = placeChord(midis, track.tuning, track.capo, {
    hand: handBefore(score, c0),
    preferString: new Set(midis).size === 1 ? c0.string : undefined,
  });
  const names = (ms: number[]) => ms.map(midiName).join(' ');
  if (!fit.notes.length) {
    return fail(score, cursor, `${names([...new Set(midis)].sort((a, b) => a - b))} can't be played on this track (${range(track.tuning, track.capo)}).`);
  }

  // A bar with no beats (an empty bar from a file) becomes rests in its meter first.
  let s = score;
  let bar = s.tracks[c0.track].bars[c0.bar];
  if (!bar.beats.length) bar = { ...bar, beats: emptyBar(bar.timeSig).beats };
  const current = bar.beats[c0.beat];
  if (!current) return fail(score, cursor, 'There is no beat here to write into.');

  // A rest takes the step length first (when it fits; else it keeps its own).
  let target: EditBeat = current;
  if (step && isPadding(current)) {
    const wanted: EditBeat = { ...current, dur: step.dur, dots: step.dots, tuplet: 0 };
    delete wanted.tupletDen;
    if (beatTicks(wanted) !== beatTicks(current)) {
      const resized = resizeBeat(bar, c0.beat, wanted);
      if (resized) { bar = resized; target = wanted; }
    }
  }
  const written: EditBeat = { ...target, rest: false, notes: fit.notes.map((n) => ({ ...n })) };
  const beats = bar.beats.map((b, i) => (i === c0.beat ? written : b));
  s = withBar(s, c0.track, c0.bar, () => ({ ...bar, beats }));

  const top = fit.notes.reduce((a, n) => (n.string > a ? n.string : a), 0);
  const moved = moveCursor(s, c0, 'right');
  const result: StepResult = { score: moved.score, cursor: { ...moved.cursor, string: top } };
  if (fit.left.length) {
    const out = fit.left.filter((m) => !playable(m, track.tuning, track.capo));
    const crowded = fit.left.filter((m) => playable(m, track.tuning, track.capo));
    const why: string[] = [];
    if (out.length) why.push(`${names(out)} is out of this track's range (${range(track.tuning, track.capo)})`);
    if (crowded.length) why.push(`${names(crowded)} has no string free in this hand position`);
    result.note = `Left out: ${why.join('; ')}.`;
  }
  return result;
}
