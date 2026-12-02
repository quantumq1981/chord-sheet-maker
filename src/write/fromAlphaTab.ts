// fromAlphaTab.ts — an AlphaTab Score (any format it opens) → EditScore.
//
// Kept: every stringed track (first staff, first voice), meters, tempo, notes with
// string/fret, ties, dead notes, dots, tuplets, chord names and the simple
// techniques the model carries (`fx`). Anything else is COUNTED in `dropped` so
// the UI can say what editing will leave out — never dropped silently.
//
// AlphaTab numbers strings 1 = lowest and stores tuning high → low; the model
// uses 0 = lowest and tuning low → high.

import type * as alphaTab from '@coderline/alphatab';
import {
  DURATIONS,
  emptyBar,
  tupletNormal,
  type Duration,
  type EditBar,
  type EditBeat,
  type EditNote,
  type EditScore,
  type EditTrack,
} from './model';

export interface Dropped {
  /** Tracks with no strings (drums, piano) — not editable as tab. */
  tracks: number;
  /** Notes in a second or later voice. */
  voiceNotes: number;
  /** Bends, slides, trills, tremolo picking, grace notes. */
  techniques: number;
  /** Lengths the model can't hold (double whole, 128th). */
  durations: number;
}

export interface FromAlphaTabResult {
  score: EditScore;
  dropped: Dropped;
  /** Index in the AlphaTab score of each kept track. */
  sourceTracks: number[];
}

type AnyNote = alphaTab.model.Note & Record<string, unknown>;

function noteFx(n: AnyNote): string[] {
  const fx: string[] = [];
  if (n.isHammerPullOrigin) fx.push('h');
  if (Number(n.vibrato) > 0) fx.push('v');
  if (n.isPalmMute) fx.push('pm');
  if (n.isLetRing) fx.push('lr');
  if (n.isGhost) fx.push('g');
  if (Number(n.accentuated) === 1) fx.push('ac');
  else if (Number(n.accentuated) === 2) fx.push('hac');
  if (n.isStaccato) fx.push('st');
  if (Number(n.harmonicType) === 1) fx.push('nh');
  return fx;
}

function droppedTechniques(n: AnyNote, beat: alphaTab.model.Beat & Record<string, unknown>): number {
  let k = 0;
  if (n.hasBend) k++;
  if (Number(n.slideOutType) > 0 || Number(n.slideInType) > 0) k++;
  if (n.isTrill) k++;
  if (Number(n.harmonicType) > 1) k++;
  if (beat.isTremolo) k++;
  return k;
}

export function fromAlphaTab(score: alphaTab.model.Score): FromAlphaTabResult {
  const dropped: Dropped = { tracks: 0, voiceNotes: 0, techniques: 0, durations: 0 };
  const tracks: EditTrack[] = [];
  const sourceTracks: number[] = [];

  score.tracks.forEach((track, ti) => {
    const staff = track.staves[0];
    const tuningHighLow: number[] = staff?.tuning ?? [];
    if (!staff || tuningHighLow.length === 0 || staff.isPercussion) {
      dropped.tracks++;
      return;
    }
    const n = tuningHighLow.length;
    const tuning = [...tuningHighLow].reverse();
    const bars: EditBar[] = staff.bars.map((bar, bi) => {
      const mb = score.masterBars[bi];
      const timeSig = { num: mb?.timeSignatureNumerator ?? 4, den: mb?.timeSignatureDenominator ?? 4 };
      bar.voices.slice(1).forEach((v) => v.beats.forEach((b) => (dropped.voiceNotes += b.notes.length)));
      const voice = bar.voices[0];
      const beats: EditBeat[] = [];
      for (const beat of voice?.beats ?? []) {
        if (beat.isEmpty) continue;
        const b = beat as alphaTab.model.Beat & Record<string, unknown>;
        // A full-bar rest is a "whole" rest that lasts the bar, whatever the meter: write the bar's rests.
        if (beat.isFullBarRest) {
          beats.push(...emptyBar(timeSig).beats);
          continue;
        }
        if (Number(b.graceType) > 0) {
          dropped.techniques++;
          continue;
        }
        const dur = Number(beat.duration) as Duration;
        if (!DURATIONS.includes(dur)) {
          dropped.durations++;
          continue;
        }
        const notes: EditNote[] = [];
        for (const raw of beat.notes) {
          const note = raw as AnyNote;
          dropped.techniques += droppedTechniques(note, b);
          const string = note.string - 1; // AlphaTab 1 = lowest
          if (string < 0 || string >= n) continue;
          // Keep the file's fret as written (new entry is limited to MAX_FRET, imports are not).
          const en: EditNote = { string, fret: Math.max(0, note.fret) };
          if (note.isTieDestination) en.tie = true;
          if (note.isDead) en.dead = true;
          const fx = noteFx(note);
          if (fx.length) en.fx = fx;
          notes.push(en);
        }
        notes.sort((a, z) => a.string - z.string);
        const eb: EditBeat = {
          dur,
          dots: (Math.max(0, Math.min(2, beat.dots)) as 0 | 1 | 2),
          tuplet: 0,
          rest: beat.isRest || notes.length === 0,
          notes,
        };
        const tn = beat.tupletNumerator;
        const td = beat.tupletDenominator;
        if (tn > 1 && td > 0 && tn !== td) {
          eb.tuplet = tn;
          if (td !== tupletNormal(tn)) eb.tupletDen = td;
        }
        const chord = beat.chord?.name;
        if (chord && notes.length) eb.chord = chord;
        beats.push(eb);
      }
      return beats.length ? { timeSig, beats } : emptyBar(timeSig);
    });
    tracks.push({ name: track.name || `Track ${ti + 1}`, tuning, capo: staff.capo || 0, bars });
    sourceTracks.push(ti);
  });

  return {
    score: {
      title: score.title || 'Untitled',
      artist: score.artist || '',
      tempo: score.tempo || 120,
      tracks,
    },
    dropped,
    sourceTracks,
  };
}

/** One line for a toast: what opening this score for editing leaves out, or ''. */
export function droppedSummary(d: Dropped): string {
  const parts: string[] = [];
  if (d.tracks) parts.push(`${d.tracks} track${d.tracks === 1 ? '' : 's'} without strings`);
  if (d.voiceNotes) parts.push(`${d.voiceNotes} note${d.voiceNotes === 1 ? '' : 's'} in a second voice`);
  if (d.techniques) parts.push(`${d.techniques} bend${d.techniques === 1 ? '' : 's'}, slides or grace notes`);
  if (d.durations) parts.push(`${d.durations} very long or short note${d.durations === 1 ? '' : 's'}`);
  return parts.length ? `Not editable yet, left out: ${parts.join(', ')}.` : '';
}
