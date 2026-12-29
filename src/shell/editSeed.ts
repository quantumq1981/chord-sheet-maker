// editSeed.ts — a `csm:edit:v1` envelope as the Write model (the seed) and the file Chart opens.
// Pure apart from the async MXL unzip. Every refusal is an Error with a sentence the
// arrival toast can show as it is.

import { extractMusicXmlTextFromFile } from '../converters/musicXMLtochordpro';
import { isGuitarProFormat, isMidiFormat, isMusicXmlFormat, sniffFormatFromBytes } from '../ingest/sniffFormat';
import { loadScoreFromBytes, loadScoreFromMusicXml } from '../services/scoreExport';
import { droppedSummary, fromAlphaTab } from '../write/fromAlphaTab';
import { midiImportSummary, midiToEditScore } from '../write/midiFile';
import type { EditScore } from '../write/model';
import { alphaTexToScore, editToGpBytes } from '../write/toAlphaTex';
import { b64ToBytes, type EditEnvelope } from './editHandoff';

export interface EditSeed {
  /** The Write model to open. */
  score: EditScore;
  /** What was read and anything left out (no sender name). */
  note: string;
  /** The file Chart opens (the original bytes; GP bytes made from AlphaTex or MIDI, so no part picker opens). */
  chartFile: { bytes: Uint8Array; name: string };
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim() || 'Untitled';
const stemOf = (name: string | undefined) => (name ?? '').replace(/\.[^.]+$/, '');

/** The envelope as a Write seed and a Chart file. Throws an Error with a readable sentence. */
export async function editSeed(env: EditEnvelope): Promise<EditSeed> {
  const fallbackTitle = env.title || stemOf(env.filename) || 'Untitled';
  if (env.b64) {
    let bytes: Uint8Array;
    try { bytes = b64ToBytes(env.b64); } catch { throw new Error('The file handed over is damaged (not valid base64).'); }
    if (!bytes.length) throw new Error('The file handed over is empty.');
    const name = env.filename || `${safeName(fallbackTitle)}.gp`;
    const detected = sniffFormatFromBytes(bytes, name);
    let score: EditScore;
    let note: string;
    if (isMidiFormat(detected)) {
      const r = midiToEditScore(bytes, { title: fallbackTitle });
      score = r.score;
      note = midiImportSummary(r.report);
    } else if (isGuitarProFormat(detected) || isMusicXmlFormat(detected)) {
      let at;
      if (detected.format === 'mxl') {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const { xmlText } = await extractMusicXmlTextFromFile(new File([copy.buffer], name));
        at = loadScoreFromMusicXml(xmlText);
      } else if (detected.format === 'musicxml') {
        at = loadScoreFromMusicXml(new TextDecoder('utf-8').decode(bytes));
      } else {
        at = loadScoreFromBytes(bytes);
      }
      const r = fromAlphaTab(at);
      score = r.score;
      note = droppedSummary(r.dropped);
    } else {
      throw new Error(`${name} can't be edited as tab here: send a Guitar Pro, MusicXML or MIDI file.`);
    }
    if (!score.tracks.length) throw new Error('This score has no guitar or bass track to edit as tab.');
    if (!score.title || score.title === 'Untitled') score.title = fallbackTitle;
    const chartFile = isMidiFormat(detected)
      ? { bytes: editToGpBytes(score), name: `${safeName(stemOf(name) || score.title)}.gp` }
      : { bytes, name };
    return { score, note: note || `Editing ${score.title}.`, chartFile };
  }
  let r;
  try { r = fromAlphaTab(alphaTexToScore(env.alphatex ?? '')); } catch (e) {
    throw new Error(`The tab handed over could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!r.score.tracks.length) throw new Error('The tab handed over has no guitar or bass track.');
  if (!r.score.title || r.score.title === 'Untitled') r.score.title = fallbackTitle;
  return {
    score: r.score,
    note: droppedSummary(r.dropped) || `Editing ${r.score.title}.`,
    chartFile: { bytes: editToGpBytes(r.score), name: `${safeName(r.score.title)}.gp` },
  };
}
