import { describe, expect, it } from 'vitest';
import { b64Length, buildScanEnvelope, bytesToBase64, pageKind, SCAN_HANDOFF_MAX_B64, shrinkSteps, SCAN_MAX_EDGE } from '../scanHandoff';

const bytesOf = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe('pageKind — by bytes, never the name', () => {
  it('reads every page format Scan takes', () => {
    expect(pageKind(bytesOf('%PDF-1.7'))).toBe('pdf');
    expect(pageKind(bytesOf([0x89], 'PNG', [13, 10]))).toBe('png');
    expect(pageKind(bytesOf([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(pageKind(bytesOf('RIFF', [0, 0, 0, 0], 'WEBP'))).toBe('webp');
    expect(pageKind(bytesOf([0, 0, 0, 24], 'ftypheic'))).toBe('heic');
    expect(pageKind(bytesOf('GIF89a'))).toBe('gif');
    expect(pageKind(bytesOf('II', [42, 0]))).toBe('tiff');
  });
  it('refuses what is not a page', () => {
    expect(pageKind(bytesOf('<?xml version="1.0"?>'))).toBeNull();
    expect(pageKind(bytesOf('PK', [3, 4]))).toBeNull();
    expect(pageKind(bytesOf([0, 0, 0, 24], 'ftypM4A '))).toBeNull(); // an audio file is not a photo
    expect(pageKind(new Uint8Array(0))).toBeNull();
  });
});

describe('buildScanEnvelope — the ttp:decode:v1 envelope with intent "scan"', () => {
  it('carries the bytes, name and intent', () => {
    const bytes = bytesOf([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const r = buildScanEnvelope(bytes, 'page.jpg', new Date('2026-12-13T00:00:00Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.envelope).toEqual({ v: 1, source: 'chord-sheet-maker', createdAt: '2026-12-13T00:00:00.000Z', filename: 'page.jpg', b64: bytesToBase64(bytes), intent: 'scan' });
    const back = Uint8Array.from(atob(r.envelope.b64), (c) => c.charCodeAt(0));
    expect([...back]).toEqual([...bytes]);
  });
  it('refuses a non-page with a sentence', () => {
    const r = buildScanEnvelope(bytesOf('hello'), 'notes.txt');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/notes\.txt isn't a PDF or a picture/);
  });
  it('refuses a file over the storage budget, naming the way round', () => {
    const big = new Uint8Array(Math.ceil(SCAN_HANDOFF_MAX_B64 / 4) * 3 + 3);
    big.set(bytesOf('%PDF'));
    expect(b64Length(big.length)).toBeGreaterThan(SCAN_HANDOFF_MAX_B64);
    const r = buildScanEnvelope(big, 'book.pdf');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/too large .*Scan directly/);
  });
  it('base64 of a chunk boundary-crossing file round-trips', () => {
    const b = new Uint8Array(0x8000 * 2 + 5).map((_, i) => (i * 7) & 255);
    expect([...Uint8Array.from(atob(bytesToBase64(b)), (c) => c.charCodeAt(0))]).toEqual([...b]);
    expect(bytesToBase64(b).length).toBe(b64Length(b.length));
  });
});

describe('shrinkSteps — a big photo shrinks, a small one never grows', () => {
  it('caps the long edge, keeps the shape, then steps down', () => {
    const s = shrinkSteps(4032, 3024);
    expect(s[0]).toEqual({ w: SCAN_MAX_EDGE, h: 2250, q: 0.9 });
    expect(s.map((x) => Math.max(x.w, x.h))).toEqual([3000, 2400, 2000, 1600]);
    expect(shrinkSteps(800, 1200)[0]).toEqual({ w: 800, h: 1200, q: 0.9 });
  });
});
