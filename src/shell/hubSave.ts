// hubSave.ts — what "Save to Band Maverick Pro" sends (Phase H; docs/HANDOFF-CONTRACT.md, "Work going back to Band Maverick Pro").
//
// Pure. One file goes back, the one that loses nothing and that Stage Mode draws as it is: a chord chart as ChordPro, a
// MusicXML score as the MusicXML on screen, anything else with strings as Guitar Pro. The song's details are read from
// the score; what a file only holds because every file holds it (C major, no key signature) is left out, so
// Band Maverick Pro never fills a song in with a default.

import { MAX_FILE_BYTES, type HubSongMeta } from '../family/familyContract';
import type { OutgoingArtifact } from '../family/familyInbox';
import { keyName } from '../write/model';

/** The part of an AlphaTab Score this reads. */
export interface ScoreHead {
  title?: string | null;
  artist?: string | null;
  /** Where AlphaTab puts a MusicXML file's composer. */
  music?: string | null;
  tempo?: number | null;
  masterBars?: { keySignature?: unknown; keySignatureType?: unknown; timeSignatureNumerator?: number; timeSignatureDenominator?: number }[];
}

/** The part of a chord chart this reads (ChordChartDocument has it). */
export interface ChartHead { title?: string; artist?: string; tempo?: string; time?: string }

/** One line. AlphaTab reads a title's spaces as no-break spaces, which would never match the same title typed by hand. */
const text = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');

function song(title: string, fallback: string, artist: unknown, key: string, tempo: unknown, time: string): HubSongMeta {
  const out: HubSongMeta = { title: (text(title) || text(fallback) || 'Untitled').slice(0, 300) };
  if (text(artist)) out.artist = text(artist);
  if (key) out.key = key;
  const bpm = Math.round(Number(String(tempo ?? '').match(/\d+(?:\.\d+)?/)?.[0]));
  if (bpm >= 20 && bpm <= 400) out.bpm = bpm;
  if (/^\d{1,2}\/\d{1,2}$/.test(time)) out.timeSig = time;
  return out;
}

/** "Untitled" is what a score without a title says: the file name knows more. */
const realTitle = (x: unknown) => (/^untitled$/i.test(text(x)) ? '' : text(x));

/**
 * Song details from a score. `tempo` replaces the score's own: AlphaTab answers 120 for a MusicXML file that names none,
 * so pass what the file says, or null for "it doesn't say".
 */
export function songFromScore(s: ScoreHead, fileStem: string, tempo: unknown = s.tempo): HubSongMeta {
  const first = s.masterBars?.[0];
  const fifths = Number(first?.keySignature) || 0;
  const minor = Number(first?.keySignatureType) === 1;
  const key = fifths || minor ? keyName(minor ? { fifths, minor } : { fifths }) : '';
  const time = first?.timeSignatureNumerator ? `${first.timeSignatureNumerator}/${first.timeSignatureDenominator}` : '';
  return song(realTitle(s.title), fileStem, text(s.artist) || s.music, key, tempo, time);
}

/** Song details from a chord chart; `key` is the key it is shown in. */
export function songFromChart(d: ChartHead, fileStem: string, key: string | null): HubSongMeta {
  return song(realTitle(d.title), fileStem, d.artist, text(key), d.tempo, text(d.time));
}

/** A safe file name: what iOS, Windows and the share sheet all take. */
const fileName = (stem: string, ext: string) =>
  // eslint-disable-next-line no-control-regex
  `${stem.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Chart'}.${ext}`;

export type HubSource =
  | { kind: 'chart'; chordpro: string }
  | { kind: 'musicxml'; xml: string }
  | { kind: 'gp'; bytes: Uint8Array };

/** The file for a source, or a sentence saying why there is none. */
export function hubArtifact(src: HubSource, stem: string): { ok: true; artifact: OutgoingArtifact } | { ok: false; reason: string } {
  if (src.kind === 'chart') {
    if (!src.chordpro.trim()) return { ok: false, reason: 'There are no chords in this chart to save.' };
    return { ok: true, artifact: { kind: 'chart', format: 'chordpro', name: fileName(stem, 'cho'), role: 'stage', text: src.chordpro } };
  }
  const bytes = src.kind === 'musicxml' ? new TextEncoder().encode(src.xml) : src.bytes;
  if (!bytes.length) return { ok: false, reason: 'There is no score open to save.' };
  if (bytes.length > MAX_FILE_BYTES) {
    return { ok: false, reason: `This score is ${Math.round(bytes.length / 1048576)} MB. Band Maverick Pro takes files up to ${MAX_FILE_BYTES / 1048576} MB.` };
  }
  return src.kind === 'musicxml'
    ? { ok: true, artifact: { kind: 'score', format: 'musicxml', name: fileName(stem, 'musicxml'), role: 'stage', bytes, type: 'application/xml' } }
    : { ok: true, artifact: { kind: 'score', format: 'gp', name: fileName(stem, 'gp'), role: 'stage', bytes, type: 'application/octet-stream' } };
}
