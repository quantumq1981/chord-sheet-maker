// editHandoff.ts — receive `csm:edit:v1`: a score or tab sent here to be edited in Write
// (Phase W3 part 3; the contract is docs/HANDOFF-CONTRACT.md, "Edit in Chord Sheet Maker").
//
// Pure apart from the async MXL unzip: read the envelope, turn it into the Write model
// (the seed) and the file Chart opens. Every refusal is an Error with a sentence the
// arrival toast can show as it is.

import { extractMusicXmlTextFromFile } from '../converters/musicXMLtochordpro';
import { isGuitarProFormat, isMidiFormat, isMusicXmlFormat, sniffFormatFromBytes } from '../ingest/sniffFormat';
import { loadScoreFromBytes, loadScoreFromMusicXml } from '../services/scoreExport';
import { droppedSummary, fromAlphaTab } from '../write/fromAlphaTab';
import { midiImportSummary, midiToEditScore } from '../write/midiFile';
import type { EditScore } from '../write/model';
import { alphaTexToScore, editToGpBytes } from '../write/toAlphaTex';

export const EDIT_HANDOFF_KEY = 'csm:edit:v1';
export const EDIT_HANDOFF_PARAM = 'edit';

export interface EditEnvelope {
  v: 1;
  source?: string;
  createdAt?: string;
  title?: string;
  filename?: string;
  b64?: string;
  alphatex?: string;
  open?: 'write' | 'chart';
}

/** Read the stored JSON. Never throws: a bad envelope is a sentence for the toast. */
export function parseEditEnvelope(raw: string | null): { ok: true; env: EditEnvelope } | { ok: false; error: string } {
  if (!raw) return { ok: false, error: 'Nothing was handed over to edit (it may have been opened already).' };
  let env: unknown;
  try { env = JSON.parse(raw); } catch { return { ok: false, error: 'The score handed over could not be read.' }; }
  const e = env as Partial<EditEnvelope> | null;
  if (!e || typeof e !== 'object' || e.v !== 1) return { ok: false, error: 'The score was sent by a newer or older app version this one can\'t read.' };
  const hasFile = typeof e.b64 === 'string' && e.b64.length > 0;
  const hasTex = typeof e.alphatex === 'string' && e.alphatex.trim().length > 0;
  if (!hasFile && !hasTex) return { ok: false, error: 'The handover had no score in it.' };
  return {
    ok: true,
    env: {
      v: 1,
      source: typeof e.source === 'string' ? e.source : undefined,
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : undefined,
      title: typeof e.title === 'string' ? e.title.trim() || undefined : undefined,
      filename: typeof e.filename === 'string' ? e.filename : undefined,
      b64: hasFile ? e.b64 : undefined,
      alphatex: hasFile ? undefined : e.alphatex,
      open: e.open === 'chart' ? 'chart' : 'write',
    },
  };
}

/** The sender's name for the toast. */
export function senderName(source: string | undefined): string {
  if (source === 'tab-translator-pro') return 'Tab Translator Pro';
  if (source === 'chord-sheet-maker-pro') return 'Chord Sheet Maker Pro';
  return source ? source : 'another app';
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface EditSeed {
  /** The Write model to open. */
  score: EditScore;
  /** What was read and anything left out (no sender name). */
  note: string;
  /** The file Chart opens (the original bytes, or GP bytes made from AlphaTex). */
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
    return { score, note: note || `Editing ${score.title}.`, chartFile: { bytes, name } };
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
