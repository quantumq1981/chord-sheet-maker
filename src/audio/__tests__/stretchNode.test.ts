import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stretchUrl } from '../stretchNode';

describe('Signalsmith Stretch asset', () => {
  const file = readFileSync(resolve(process.cwd(), 'public/audio/signalsmith-stretch.js'));

  it('is the published 1.3.2 file, unmodified', () => {
    expect(createHash('sha256').update(file).digest('hex')).toBe('97530b11d5bc01015af4cde40d6aa55ff10c40aa1294ca4c8c5762027d517a46');
  });
  it('needs no SharedArrayBuffer (GitHub Pages sends no COOP/COEP)', () => {
    expect(file.includes('SharedArrayBuffer')).toBe(false);
  });
  it('resolves next to the page in dev and under the Pages sub-path', () => {
    expect(stretchUrl('/', 'http://localhost:5173/')).toBe('http://localhost:5173/audio/signalsmith-stretch.js');
    expect(stretchUrl('./', 'https://x.github.io/chord-sheet-maker/?import=edit'))
      .toBe('https://x.github.io/chord-sheet-maker/audio/signalsmith-stretch.js');
    expect(stretchUrl('/chord-sheet-maker/', 'https://x.github.io/chord-sheet-maker/'))
      .toBe('https://x.github.io/chord-sheet-maker/audio/signalsmith-stretch.js');
  });
});
