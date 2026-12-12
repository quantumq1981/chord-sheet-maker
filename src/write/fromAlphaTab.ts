// fromAlphaTab.ts — an AlphaTab Score (any format it opens) → EditScore.
//
// Kept: every stringed track (first staff; voice 1 to edit, voice 2 carried
// read-only), meters, tempo, notes with string/fret, ties, dead notes, dots,
// tuplets, chord names, the simple techniques the model carries (`fx`), bends
// (exact curve), slides and grace beats (attached to the beat they lead into).
// Anything else is COUNTED in `dropped` so the UI can say what editing will
// leave out — never dropped silently.
//
// AlphaTab numbers strings 1 = lowest and stores tuning high → low; the model
// uses 0 = lowest and tuning low → high.

import type * as alphaTab from '@coderline/alphatab';
import { bendKindFromAlphaTab, bendPoint } from './bend';
import {
  DURATIONS,
  SLIDE_INS,
  SLIDE_OUTS,
  emptyBar,
  tupletNormal,
  type Duration,
  type EditBar,
  type EditBeat,
  type EditNote,
  type EditScore,
  type EditTrack,
  type GraceBeat,
  type MasterMarks,
  type Technique,
  type TimeSig,
} from './model';

export interface Dropped {
  /** Tracks with no strings (drums, piano) — not editable as tab. */
  tracks: number;
  /** Notes in a third or later voice (voice 2 is carried, read-only). */
  voiceNotes: number;
  /**
   * Techniques the model can't hold: artificial / tapped / pinch harmonics, trills,
   * tremolo picking, whammy bar, fades, bends with fewer than two points. Counted once
   * per note or beat they are on.
   */
  techniques: number;
  /**
   * Grace notes left out: bend-graces, and graces with no beat to lead into (trailing
   * at a bar's end) or leading into a rest. Counted per note.
   */
  graces: number;
  /** Lengths the model can't hold (double whole, 128th). */
  durations: number;
  /**
   * Tempo changes part-way through a bar (the model holds one per bar, at its start).
   * Several changes AT a bar's start are not counted: the last of them is the one kept.
   */
  tempoChanges: number;
}

export interface FromAlphaTabResult {
  score: EditScore;
  dropped: Dropped;
  /** Index in the AlphaTab score of each kept track. */
  sourceTracks: number[];
}

type AnyNote = alphaTab.model.Note & Record<string, unknown>;

function noteFx(n: AnyNote): Technique[] {
  // Pushed in FX_ORDER (model.ts): ops.toggleTechnique keeps the same order.
  const fx: Technique[] = [];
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

type AnyBeat = alphaTab.model.Beat & Record<string, unknown>;

/** Note techniques the model can't hold (bends and slides it can). */
function droppedNoteTechniques(n: AnyNote): number {
  let k = 0;
  if (n.isTrill) k++;
  if (Number(n.harmonicType) > 1) k++;
  return k;
}

/** Beat techniques the model can't hold, once per beat (not once per note). */
function droppedBeatTechniques(b: AnyBeat): number {
  let k = 0;
  if (b.isTremolo) k++;
  if (b.hasWhammyBar) k++;
  if (Number(b.fade) > 0) k++;
  return k;
}

// AlphaTab's SlideOutType 1–6 / SlideInType 1–2 are the model's lists in order.
const slideOut = (t: number) => (t >= 1 && t <= SLIDE_OUTS.length ? SLIDE_OUTS[t - 1] : undefined);
const slideIn = (t: number) => (t >= 1 && t <= SLIDE_INS.length ? SLIDE_INS[t - 1] : undefined);

/** One note in the model's terms, or null when its string isn't on the track. */
function readNote(note: AnyNote, strings: number, dropped: Dropped): EditNote | null {
  dropped.techniques += droppedNoteTechniques(note);
  const string = note.string - 1; // AlphaTab 1 = lowest
  if (string < 0 || string >= strings) return null;
  // Keep the file's fret as written (new entry is limited to MAX_FRET, imports are not).
  const en: EditNote = { string, fret: Math.max(0, note.fret) };
  if (note.isTieDestination) en.tie = true;
  if (note.isDead) en.dead = true;
  const fx = noteFx(note);
  if (fx.length) en.fx = fx;
  if (note.hasBend && note.bendPoints && note.bendPoints.length >= 2) {
    en.bend = {
      kind: bendKindFromAlphaTab(Number(note.bendType)),
      points: note.bendPoints.map((p) => bendPoint(p.offset, p.value)),
    };
  } else if (note.hasBend) {
    dropped.techniques++; // a "bend" with no curve to hold
  }
  const so = slideOut(Number(note.slideOutType));
  if (so) en.slide = so;
  const si = slideIn(Number(note.slideInType));
  if (si) en.slideIn = si;
  return en;
}

/** A beat's own content (no graces): null when its length can't be held (counted). */
function readBeat(beat: AnyBeat, strings: number, dropped: Dropped): EditBeat | null {
  const dur = Number(beat.duration) as Duration;
  if (!DURATIONS.includes(dur)) {
    dropped.durations++;
    return null;
  }
  dropped.techniques += droppedBeatTechniques(beat);
  const notes: EditNote[] = [];
  for (const raw of beat.notes) {
    const en = readNote(raw as AnyNote, strings, dropped);
    if (en) notes.push(en);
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
  // Chord names stay on rests too (an N.C. or a chord over a rest is common).
  const chord = beat.chord?.name?.trim();
  if (chord) eb.chord = chord;
  return eb;
}

/** Notes in grace beats that are left out (a grace with nothing to lead into). */
const graceNotes = (gs: GraceBeat[]) => gs.reduce((k, g) => k + Math.max(1, g.notes.length), 0);

/** The beats of one voice of a bar, in the model's terms. */
function readVoice(
  voice: alphaTab.model.Voice | undefined,
  timeSig: TimeSig,
  strings: number,
  dropped: Dropped,
): EditBeat[] {
  const beats: EditBeat[] = [];
  // Grace beats wait here for the beat they lead into (GraceType 1 on the beat, 2 before it).
  let pending: GraceBeat[] = [];
  for (const beat of voice?.beats ?? []) {
    if (beat.isEmpty) continue;
    const b = beat as AnyBeat;
    const graceType = Number(b.graceType);
    if (graceType > 0) {
      const g = graceType <= 2 ? readBeat(b, strings, dropped) : null;
      // A bend-grace (3) is left out: GP7 export turns it into a real beat, too long for the bar.
      if (graceType > 2) dropped.graces += Math.max(1, b.notes.length);
      if (g) pending.push(graceType === 1 ? { ...g, onBeat: true } : g);
      continue;
    }
    const graces = pending;
    pending = [];
    // A full-bar rest is a "whole" rest that lasts the bar, whatever the meter: write the bar's rests.
    // Its chord name (an N.C. over a bar's rest) goes on the first of them.
    if (beat.isFullBarRest) {
      dropped.graces += graceNotes(graces);
      const rests = emptyBar(timeSig).beats;
      const chord = beat.chord?.name?.trim();
      if (chord && rests[0]) rests[0] = { ...rests[0], chord };
      beats.push(...rests);
      continue;
    }
    const eb = readBeat(b, strings, dropped);
    if (!eb) {
      dropped.graces += graceNotes(graces);
      continue;
    }
    // A rest never holds graces (ops keep it so): graces before a rest are left out.
    if (graces.length && eb.rest) dropped.graces += graceNotes(graces);
    else if (graces.length) eb.graces = graces;
    beats.push(eb);
  }
  dropped.graces += graceNotes(pending);
  return beats;
}

/**
 * The tempo a bar starts at, if it sets one. GP files often hold several changes at
 * the very start of a bar (the same value twice, or a value and then the old one
 * back): playback ends on the LAST of them, so that is the one that counts.
 */
function startTempo(mb: alphaTab.model.MasterBar): number | undefined {
  const autos = (mb.tempoAutomations ?? []) as { value: number; ratioPosition: number }[];
  const starts = autos.filter((a) => !(a.ratioPosition > 0) && a.value > 0);
  return starts.length ? Math.round(starts[starts.length - 1].value) : undefined;
}

/**
 * The score-wide marks of each master bar (key, repeats, endings, section, tempo
 * change). Tempo changes that aren't at a bar's start are counted, not kept.
 */
function readMarks(score: alphaTab.model.Score, dropped: Dropped): MasterMarks[] {
  return score.masterBars.map((raw, bi) => {
    const mb = raw as alphaTab.model.MasterBar & Record<string, unknown>;
    const m: MasterMarks = {};
    const fifths = Number(mb.keySignature) || 0;
    const minor = Number(mb.keySignatureType) === 1;
    if (fifths !== 0 || minor) m.key = minor ? { fifths, minor: true } : { fifths };
    if (mb.isRepeatStart) m.repeatStart = true;
    if (mb.repeatCount > 1) m.repeatEnd = mb.repeatCount;
    const endings: number[] = [];
    for (let e = 0; e < 8; e++) if (mb.alternateEndings & (1 << e)) endings.push(e + 1);
    if (endings.length) m.endings = endings;
    if (mb.section && (mb.section.text || mb.section.marker)) {
      m.section = { marker: mb.section.marker ?? '', text: mb.section.text ?? '' };
    }
    const autos = (mb.tempoAutomations ?? []) as { value: number; ratioPosition: number }[];
    dropped.tempoChanges += autos.filter((a) => a.ratioPosition > 0).length;
    // Bar 1's tempo is the score's tempo (startTempo), not a bar mark.
    const start = startTempo(mb);
    if (bi > 0 && start !== undefined) m.tempo = start;
    return m;
  });
}

export function fromAlphaTab(score: alphaTab.model.Score): FromAlphaTabResult {
  const dropped: Dropped = { tracks: 0, voiceNotes: 0, techniques: 0, graces: 0, durations: 0, tempoChanges: 0 };
  const marks = readMarks(score, dropped);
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
      bar.voices.slice(2).forEach((v) => v.beats.forEach((b) => (dropped.voiceNotes += b.notes.length)));
      const beats = readVoice(bar.voices[0], timeSig, n, dropped);
      const out: EditBar = { ...(beats.length ? { timeSig, beats } : emptyBar(timeSig)), ...marks[bi] };
      const voice2 = readVoice(bar.voices[1], timeSig, n, dropped);
      // Only a voice 2 that sounds is kept: a bar of its rests would be drawn for nothing.
      if (voice2.some((b) => !b.rest)) out.voice2 = voice2;
      return out;
    });
    tracks.push({ name: track.name || `Track ${ti + 1}`, tuning, capo: staff.capo || 0, bars });
    sourceTracks.push(ti);
  });

  return {
    score: {
      title: score.title || 'Untitled',
      artist: score.artist || '',
      tempo: (score.masterBars[0] && startTempo(score.masterBars[0])) || score.tempo || 120,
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
  if (d.voiceNotes) parts.push(`${d.voiceNotes} note${d.voiceNotes === 1 ? '' : 's'} in a third or later voice`);
  if (d.techniques) parts.push(`${d.techniques} other effect${d.techniques === 1 ? '' : 's'} (harmonics, trills, whammy, fades…)`);
  if (d.graces) parts.push(`${d.graces} grace note${d.graces === 1 ? '' : 's'} with nothing to lead into`);
  if (d.durations) parts.push(`${d.durations} very long or short note${d.durations === 1 ? '' : 's'}`);
  if (d.tempoChanges) parts.push(`${d.tempoChanges} tempo change${d.tempoChanges === 1 ? '' : 's'} inside a bar`);
  return parts.length ? `Not editable yet, left out: ${parts.join(', ')}.` : '';
}
