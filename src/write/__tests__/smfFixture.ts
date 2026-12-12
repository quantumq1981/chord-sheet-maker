// smfFixture.ts — a tiny Standard MIDI File writer for hand-made test files.

const vlq = (v: number) => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
export type Ev = [number, number[]]; // [absolute tick, bytes]
export function track(events: Ev[]): number[] {
  const sorted = [...events].sort((a, b) => a[0] - b[0]);
  const body: number[] = [];
  let t = 0;
  for (const [tick, bytes] of sorted) { body.push(...vlq(tick - t), ...bytes); t = tick; }
  body.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}
export function smf(tracks: Ev[][], ppq = 480, format = 1): Uint8Array {
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, tracks.length, (ppq >> 8) & 255, ppq & 255, ...tracks.flatMap(track)]);
}
export const note = (tick: number, len: number, midi: number, ch = 0): Ev[] => [[tick, [0x90 | ch, midi, 90]], [tick + len, [0x80 | ch, midi, 0]]];
export const tempo = (tick: number, bpm: number): Ev => { const us = Math.round(60000000 / bpm); return [tick, [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]]; };
export const meter = (tick: number, num: number, den: number): Ev => [tick, [0xff, 0x58, 4, num, Math.log2(den), 24, 8]];
export const name = (n: string): Ev => [0, [0xff, 0x03, n.length, ...[...n].map((c) => c.charCodeAt(0))]];
/** A program change (GM instrument, 0-based) on a channel. */
export const program = (ch: number, prog: number, tick = 0): Ev => [tick, [0xc0 | ch, prog]];
