// scoreExport.ts — MIDI, Guitar Pro 7/8 and AlphaTex out of an AlphaTab Score.
//
// Pure (no DOM): every function takes a Score or bytes and returns bytes/text,
// so it runs headlessly in vitest. The Score comes from the live AlphaTab API
// (`api.score`) when the AlphaTab view is open, else it is parsed here from the
// loaded Guitar Pro bytes or the untransposed MusicXML text.

import * as alphaTab from '@coderline/alphatab';

export type AlphaTabScore = alphaTab.model.Score;

/** Parse any format AlphaTab reads (GP3–8, GPX, MusicXML, CapXML…) into a Score. */
export function loadScoreFromBytes(bytes: Uint8Array): AlphaTabScore {
  if (!bytes || bytes.length === 0) throw new Error('No score data to export.');
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings());
}

/** MusicXML text → Score (UTF-8 bytes through the same loader). */
export function loadScoreFromMusicXml(xmlText: string): AlphaTabScore {
  if (!xmlText || !xmlText.trim()) throw new Error('No MusicXML to export.');
  return loadScoreFromBytes(new TextEncoder().encode(xmlText));
}

/** Standard MIDI file (format 1, one track per part) for a DAW. */
export function scoreToMidiBytes(score: AlphaTabScore): Uint8Array {
  const midiFile = new alphaTab.midi.MidiFile();
  midiFile.format = alphaTab.midi.MidiFileFormat.MultiTrack;
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midiFile, true);
  const generator = new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), handler);
  generator.generate();
  return midiFile.toBinary();
}

/** Guitar Pro 7/8 (.gp, a zip of GPIF XML): keeps tab, techniques and tuning. */
export function scoreToGpBytes(score: AlphaTabScore): Uint8Array {
  return new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings());
}

/** AlphaTex: the tab as plain text, readable by any alphaTab viewer. */
export function scoreToAlphaTex(score: AlphaTabScore): string {
  return new alphaTab.exporter.AlphaTexExporter().exportToString(score, new alphaTab.Settings());
}

/** A file-name-safe stem from the score's title, else the fallback. */
export function scoreFileStem(score: AlphaTabScore | null | undefined, fallback = 'score'): string {
  const raw = (score?.title || '').trim() || fallback;
  const stem = raw.replace(/\.[a-z0-9]+$/i, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  return stem || 'score';
}
