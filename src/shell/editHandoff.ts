// editHandoff.ts — receive `csm:edit:v1`: a score or tab sent here to be edited in Write
// (Phase W3 part 3; the contract is docs/HANDOFF-CONTRACT.md, "Edit in Chord Sheet Maker").
//
// Pure: read the envelope (familyContract.ts does the reading). Turning it into a score needs AlphaTab, so that half is
// editSeed.ts and is loaded only when something has arrived.

import { APP_NAMES, CHANNELS, readEditEnvelope, type EditEnvelope, type FamilyApp } from '../family/familyContract';

export type { EditEnvelope };
export const EDIT_HANDOFF_KEY = CHANNELS.edit.key;
export const EDIT_HANDOFF_PARAM = CHANNELS.edit.param;

/** Read the stored JSON. Never throws: a bad envelope is a sentence for the toast. */
export function parseEditEnvelope(raw: string | null): { ok: true; env: EditEnvelope } | { ok: false; error: string } {
  const r = readEditEnvelope(raw);
  return r.ok ? { ok: true, env: r.value } : { ok: false, error: r.reason };
}

/** The sender's name for the toast. */
export function senderName(source: string | undefined): string {
  return APP_NAMES[source as FamilyApp] ?? (source || 'another app');
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
