// toAlphaTex.ts — EditScore → AlphaTex text, AlphaTab Score and Guitar Pro bytes.
//
// The text is what AlphaTab draws; the Score / GP bytes feed every Share row and
// the Chart place (Done in Write loads the edited score as a .gp file).
// String numbering: AlphaTex string 1 is the HIGHEST string; the model's string 0
// is the lowest, so tex string = stringCount − modelString.
// A track with a voice 2 is written as two `\voice` blocks; a bar without one is
// left empty there (AlphaTab reads it as an empty beat and draws nothing).

import * as alphaTab from '@coderline/alphatab';
import { gpBendPoints } from './bend';
import { midiName, sameKey, type EditBar, type EditBeat, type EditNote, type EditScore, type EditTrack, type GraceBeat, type KeySig } from './model';

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** AlphaTex note name for a tuning entry: sharps only (the parser reads C#, not Db). */
function texPitch(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

// AlphaTex key names (all 30 checked against AlphaTab 1.8): majors as written,
// minors as "<root>minor" — "\ks Am" doesn't parse and "\ks (E minor)" reads E major.
const TEX_MAJOR = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const TEX_MINOR = ['ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#', 'g#', 'd#', 'a#'];

function keyTex(k: KeySig | undefined): string {
  const i = Math.max(-7, Math.min(7, Math.round(k?.fifths ?? 0))) + 7;
  return k?.minor ? `${TEX_MINOR[i]}minor` : TEX_MAJOR[i];
}

/** The score-wide marks of a bar, written once (on the first track's line). */
function marksTex(bar: EditBar, prev: EditBar | undefined, bi: number): string[] {
  const out: string[] = [];
  if (bar.repeatStart) out.push('\\ro');
  if (bar.repeatEnd && bar.repeatEnd > 1) out.push(`\\rc ${bar.repeatEnd}`);
  if (bar.endings?.length) out.push(`\\ae (${bar.endings.join(' ')})`);
  if (bar.section) {
    out.push(bar.section.marker ? `\\section (${q(bar.section.marker)} ${q(bar.section.text)})` : `\\section ${q(bar.section.text)}`);
  }
  if (bi === 0 ? Boolean(bar.key) : !sameKey(bar.key, prev?.key)) out.push(`\\ks ${keyTex(bar.key)}`);
  if (bi > 0 && bar.tempo) out.push(`\\tempo ${Math.round(bar.tempo)}`);
  return out;
}

function noteTex(track: EditTrack, n: EditNote): string {
  const str = track.tuning.length - n.string;
  const fret = String(n.fret);
  const props: string[] = [];
  if (n.dead) props.push('x');
  if (n.tie) props.push('t');
  for (const f of n.fx ?? []) props.push(f);
  if (n.slideIn) props.push(n.slideIn);
  if (n.slide) props.push(n.slide);
  if (n.bend) props.push(`be ${n.bend.kind} (${n.bend.points.map((p) => `${p.at} ${p.q}`).join(' ')})`);
  return `${fret}.${str}${props.length ? `{${props.join(' ')}}` : ''}`;
}

/** A beat, with the grace beats that lead into it written first (`gr` before it, `gr ob` on it). */
function beatTex(track: EditTrack, b: EditBeat): string {
  const graces = (b.graces ?? []).map((g) => oneBeatTex(track, g, g.onBeat ? 'gr ob' : 'gr'));
  return [...graces, oneBeatTex(track, b)].join(' ');
}

function oneBeatTex(track: EditTrack, b: Omit<EditBeat, 'graces'>, grace?: string): string {
  let head: string;
  if (b.rest || b.notes.length === 0) head = 'r';
  else if (b.notes.length === 1) head = noteTex(track, b.notes[0]);
  else head = `(${[...b.notes].sort((a, z) => z.string - a.string).map((n) => noteTex(track, n)).join(' ')})`;
  const props: string[] = [];
  if (b.dots === 1) props.push('d');
  else if (b.dots === 2) props.push('dd');
  if (b.tuplet > 1) props.push(b.tupletDen ? `tu (${b.tuplet} ${b.tupletDen})` : `tu ${b.tuplet}`);
  if (b.chord) props.push(`ch ${q(b.chord)}`);
  if (grace) props.push(grace);
  return `${head}.${b.dur}${props.length ? `{${props.join(' ')}}` : ''}`;
}

export function toAlphaTex(score: EditScore): string {
  const out: string[] = [];
  out.push(`\\title ${q(score.title || 'Untitled')}`);
  if (score.artist) out.push(`\\artist ${q(score.artist)}`);
  // The model has no dynamics; without this AlphaTab marks every first note "f".
  out.push('\\hideDynamics');
  score.tracks.forEach((track, ti) => {
    out.push(`\\track (${q(track.name || `Track ${ti + 1}`)})`);
    out.push('  \\staff { score tabs }');
    out.push(`    \\tuning (${[...track.tuning].reverse().map(texPitch).join(' ')})`);
    if (track.capo > 0) out.push(`    \\capo ${track.capo}`);
    const twoVoices = track.bars.some((b) => b.voice2?.length);
    if (twoVoices) out.push('    \\voice');
    let prevTs = '';
    track.bars.forEach((bar, bi) => {
      const line: string[] = [];
      const ts = `${bar.timeSig.num} ${bar.timeSig.den}`;
      if (ts !== prevTs) line.push(`\\ts (${ts})`);
      prevTs = ts;
      if (bi === 0 && ti === 0) line.push(`\\tempo ${Math.round(score.tempo) || 120}`);
      if (ti === 0) line.push(...marksTex(bar, track.bars[bi - 1], bi));
      line.push(...bar.beats.map((b) => beatTex(track, b)));
      out.push(`    ${line.join(' ')} |`);
    });
    if (twoVoices) {
      out.push('    \\voice');
      track.bars.forEach((bar) => {
        const beats = bar.voice2?.length ? bar.voice2.map((b) => beatTex(track, b)).join(' ') + ' ' : '';
        out.push(`    ${beats}|`);
      });
    }
  });
  return out.join('\n') + '\n';
}

/** Parse AlphaTex with AlphaTab (no DOM needed). */
export function alphaTexToScore(tex: string): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, new alphaTab.Settings());
  return importer.readScore();
}

export function editToAlphaTabScore(score: EditScore): alphaTab.model.Score {
  return alphaTexToScore(toAlphaTex(score));
}

/**
 * The score with every bend in the shape GP7 can hold (bend.gpBendPoints): without
 * this AlphaTab's GP7 exporter writes nothing for a curve of more than 4 points.
 */
export function gpForm(score: EditScore): EditScore {
  const note = (n: EditNote): EditNote => (n.bend ? { ...n, bend: { ...n.bend, points: gpBendPoints(n.bend.points) } } : n);
  const beat = <B extends Omit<EditBeat, 'graces'> & { graces?: GraceBeat[] }>(b: B): B => ({
    ...b,
    notes: b.notes.map(note),
    ...(b.graces ? { graces: b.graces.map((g) => beat(g)) } : {}),
  });
  return {
    ...score,
    tracks: score.tracks.map((t) => ({
      ...t,
      bars: t.bars.map((bar) => ({
        ...bar,
        beats: bar.beats.map((b) => beat(b)),
        ...(bar.voice2 ? { voice2: bar.voice2.map((b) => beat(b)) } : {}),
      })),
    })),
  };
}

/** Guitar Pro 7/8 bytes of the edited score (bends in the shape GP7 holds: gpForm). */
export function editToGpBytes(score: EditScore): Uint8Array {
  return new alphaTab.exporter.Gp7Exporter().export(editToAlphaTabScore(gpForm(score)), new alphaTab.Settings());
}

export { midiName };
