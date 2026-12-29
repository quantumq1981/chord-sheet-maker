// editHandoff.ts — receive `csm:edit:v1`: a score or tab sent here to be edited in Write
// (Phase W3 part 3; the contract is docs/HANDOFF-CONTRACT.md, "Edit in Chord Sheet Maker").
//
// Pure: read the envelope. Turning it into a score needs AlphaTab, so that half is
// editSeed.ts and is loaded only when something has arrived.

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
