import { describe, expect, it } from 'vitest';
import { sniffFormatFromBytes } from '../sniffFormat';

describe('sniffFormatFromBytes', () => {
  it('treats GPX/modern Guitar Pro zip containers as Guitar Pro before MXL', () => {
    const zipLikeGpx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(sniffFormatFromBytes(zipLikeGpx, 'band-the_weight.gpx')).toEqual({
      format: 'guitarpro',
      version: 'gpx',
    });
  });

  it('still detects non-Guitar-Pro zip uploads as MXL', () => {
    const zipLikeMxl = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(sniffFormatFromBytes(zipLikeMxl, 'score.mxl')).toEqual({ format: 'mxl' });
  });

  it('detects a Standard MIDI File by its MThd header or extension', () => {
    const mthd = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0]);
    expect(sniffFormatFromBytes(mthd, 'take')).toEqual({ format: 'midi' });
    expect(sniffFormatFromBytes(new Uint8Array([1, 2, 3]), 'song.MID')).toEqual({ format: 'midi' });
    expect(sniffFormatFromBytes(new TextEncoder().encode('{title: x}'), 'x.cho')).not.toEqual({ format: 'midi' });
  });
  it('recordings: by their first bytes or, failing that, the extension', () => {
    const b = (...xs: (number | string)[]) => new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));
    const audio = { format: 'audio' };
    expect(sniffFormatFromBytes(b('RIFF', 0, 0, 0, 0, 'WAVE', 'fmt '), 'take')).toEqual(audio);
    expect(sniffFormatFromBytes(b('ID3', 4, 0), 'x')).toEqual(audio);
    expect(sniffFormatFromBytes(b(0xff, 0xfb, 0x90, 0x64), 'x')).toEqual(audio); // MPEG-1 layer 3
    expect(sniffFormatFromBytes(b(0xff, 0xf1, 0x50, 0x80), 'x')).toEqual(audio); // ADTS AAC
    expect(sniffFormatFromBytes(b(0, 0, 0, 0x20, 'ftypM4A '), 'x')).toEqual(audio);
    // a HEIC / AVIF photo shares the ftyp container but is not a recording (it goes to the Scan offer)
    expect(sniffFormatFromBytes(b(0, 0, 0, 0x18, 'ftypheic', 0, 0, 0, 0), 'IMG_0001.HEIC')).not.toEqual(audio);
    expect(sniffFormatFromBytes(b(0, 0, 0, 0x18, 'ftypavif', 0, 0, 0, 0), 'photo.avif')).not.toEqual(audio);
    expect(sniffFormatFromBytes(b(0, 0, 0, 0x18, 'ftypmif1', 0, 0, 0, 0), 'x')).not.toEqual(audio);
    expect(sniffFormatFromBytes(b('OggS', 0), 'x')).toEqual(audio);
    expect(sniffFormatFromBytes(b('fLaC', 0), 'x')).toEqual(audio);
    expect(sniffFormatFromBytes(b('FORM', 0, 0, 0, 0, 'AIFF'), 'x')).toEqual(audio);
    expect(sniffFormatFromBytes(b(1, 2, 3), 'Song.M4A')).toEqual(audio);
    // UTF-16 text (FF FE byte-order mark), MIDI and a chord chart are not recordings.
    expect(sniffFormatFromBytes(b(0xff, 0xfe, 'C', 0, ' ', 0), 'x.txt')).not.toEqual(audio);
    expect(sniffFormatFromBytes(b('MThd', 0, 0, 0, 6), 'x')).toEqual({ format: 'midi' });
    expect(sniffFormatFromBytes(new TextEncoder().encode('[G]Hello [C]there'), 'x')).not.toEqual(audio);
  });
});
