// Read a page's chords in Tab Translator Pro's Scan — the `ttp:decode:v1` handoff with `intent: "scan"`.
// Contract: docs/HANDOFF-CONTRACT.md ("Optional intent: scan"). Pure helpers first (tested in Node); the two
// browser functions at the bottom (shrinking a photo on a canvas, writing storage) are the only glue.

export const SCAN_HANDOFF_KEY = 'ttp:decode:v1';
export const SCAN_HANDOFF_PATH = '/Tab-Translator-Pro/?import=decode';
/** Base64 characters the envelope may carry (~3.3 MB of file): Safari's localStorage holds ~5 M characters. */
export const SCAN_HANDOFF_MAX_B64 = 4_500_000;

export type PageKind = 'pdf' | 'png' | 'jpeg' | 'webp' | 'gif' | 'heic' | 'bmp' | 'tiff';

export interface ScanEnvelope {
  v: 1;
  source: 'chord-sheet-maker';
  createdAt: string;
  filename: string;
  b64: string;
  intent: 'scan';
}

/** What kind of page a file is, from its bytes (never its name). Null = not a page Scan can read. */
export function pageKind(bytes: Uint8Array): PageKind | null {
  const b = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, s: string) => [...s].every((c, i) => b(from + i) === c.charCodeAt(0));
  if (ascii(0, '%PDF')) return 'pdf';
  if (b(0) === 0x89 && ascii(1, 'PNG')) return 'png';
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'jpeg';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp';
  if (ascii(0, 'GIF8')) return 'gif';
  if (ascii(4, 'ftyp') && /^(heic|heix|hevc|heim|heis|mif1|msf1|avif)$/.test(String.fromCharCode(b(8), b(9), b(10), b(11)))) return 'heic';
  if (ascii(0, 'BM')) return 'bmp';
  if ((ascii(0, 'II') && b(2) === 42 && b(3) === 0) || (ascii(0, 'MM') && b(2) === 0 && b(3) === 42)) return 'tiff';
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(bin);
}

/** Base64 length of n bytes. */
export const b64Length = (n: number) => Math.ceil(n / 3) * 4;

/** The envelope for a page, or a sentence saying why it can't be sent. */
export function buildScanEnvelope(bytes: Uint8Array, filename: string, now: Date = new Date()):
  { ok: true; envelope: ScanEnvelope } | { ok: false; error: string } {
  const kind = pageKind(bytes);
  if (!kind) return { ok: false, error: `${filename || 'That file'} isn't a PDF or a picture, so Scan can't read it.` };
  if (b64Length(bytes.length) > SCAN_HANDOFF_MAX_B64) {
    return { ok: false, error: kind === 'pdf'
      ? 'That PDF is too large to hand over (about 3 MB at most). Open it in Tab Translator Pro → Scan directly.'
      : 'That picture is still too large to hand over. Open it in Tab Translator Pro → Scan directly.' };
  }
  return { ok: true, envelope: { v: 1, source: 'chord-sheet-maker', createdAt: now.toISOString(), filename: filename || 'page', b64: bytesToBase64(bytes), intent: 'scan' } };
}

/** Longest edge for a photo that must shrink to fit: the chord reader is tested on pages far below this. */
export const SCAN_MAX_EDGE = 3000;

/** Sizes to try for a picture over the budget: long edge, JPEG quality. */
export function shrinkSteps(width: number, height: number): { w: number; h: number; q: number }[] {
  const long = Math.max(width, height) || 1, out: { w: number; h: number; q: number }[] = [];
  for (const [edge, q] of [[SCAN_MAX_EDGE, 0.9], [2400, 0.85], [2000, 0.8], [1600, 0.8]] as const) {
    const s = Math.min(1, edge / long);
    out.push({ w: Math.max(1, Math.round(width * s)), h: Math.max(1, Math.round(height * s)), q });
  }
  return out;
}

// ── browser glue ──────────────────────────────────────────────────────────────────────────────────

/** The bytes to send: a PDF or a small picture as is; a big photo re-encoded as JPEG until it fits. */
export async function pageBytesForHandoff(file: File): Promise<{ bytes: Uint8Array; filename: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = pageKind(bytes);
  if (!kind || kind === 'pdf' || b64Length(bytes.length) <= SCAN_HANDOFF_MAX_B64) return { bytes, filename: file.name };
  const bmp = await createImageBitmap(file); // HEIC decodes here on Safari
  try {
    for (const { w, h, q } of shrinkSteps(bmp.width, bmp.height)) {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q));
      if (!blob) break;
      const out = new Uint8Array(await blob.arrayBuffer());
      if (b64Length(out.length) <= SCAN_HANDOFF_MAX_B64) return { bytes: out, filename: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
    }
  } finally { bmp.close(); }
  return { bytes, filename: file.name }; // still too large: buildScanEnvelope says so
}

/** Store the envelope and go to Tab Translator Pro's Scan (same tab: mobile-popup-safe). Throws a sentence. */
export async function sendPageToScan(file: File): Promise<void> {
  const { bytes, filename } = await pageBytesForHandoff(file);
  const r = buildScanEnvelope(bytes, filename);
  if (!r.ok) throw new Error(r.error);
  try { localStorage.setItem(SCAN_HANDOFF_KEY, JSON.stringify(r.envelope)); }
  catch { throw new Error("This browser wouldn't store the page for the handoff (storage full or private mode). Open it in Tab Translator Pro → Scan directly."); }
  window.location.assign(`${window.location.origin}${SCAN_HANDOFF_PATH}`);
}
