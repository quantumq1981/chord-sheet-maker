/*
 * Family chord-name grammar (docs/CHORD-GRAMMAR.md) — Chord Sheet Maker side.
 *  1. src/chordGrammar/chordGrammar.js is exactly the generated wrapper around the pinned block
 *     (same bytes as Tab-Translator-Pro's engine.tsx), and chord-grammar-cases.json matches its pin;
 *  2. the grammar reads every conformance case as written there;
 *  3. sibling Tab-Translator-Pro / chord-sheet-maker-pro checkouts, when present, hold the same
 *     block, cases and doc (CI has no siblings; the ttp-csmp-contract skill checks all three).
 */
import { describe, expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
// @ts-expect-error — plain .mjs build script, no type declarations
import { extractBlock, wrap, OUT } from '../../../scripts/sync-chord-grammar.mjs';
import G, { CHORD_GRAMMAR_VERSION, parseChordName } from '../chordGrammar.js';

const root = resolve(__dirname, '../../..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const doc = read('docs/CHORD-GRAMMAR.md');
const pins = [...doc.matchAll(/`([0-9a-f]{64})`/g)].map((m) => m[1]);
const casesText = read('chord-grammar-cases.json');

type Reading = 'NC' | null | [string, number[], string | null];
const D = JSON.parse(casesText) as {
  version: number;
  cases: [string, Reading][];
  strict: string[];
  format: [string, string][];
  formatUnicode: [string, string][];
};
const set = (a: number[]) => [...new Set(a.map((x) => ((x % 12) + 12) % 12))].sort((x, y) => x - y);

describe('family chord grammar', () => {
  test('the module is the pinned family block, wrapped, and the cases match their pin', () => {
    expect(pins.length, 'two SHA-256 pins in docs/CHORD-GRAMMAR.md').toBeGreaterThanOrEqual(2);
    const file = read(OUT);
    const block = extractBlock(file);
    expect(sha(block), 'grammar block sha256 = the pin in docs/CHORD-GRAMMAR.md').toBe(pins[0]);
    expect(file, `${OUT} is exactly the generated wrapper (no hand edits)`).toBe(wrap(block));
    expect(sha(casesText), 'chord-grammar-cases.json sha256 = the pin').toBe(pins[1]);
    expect(CHORD_GRAMMAR_VERSION).toBe(1);
    expect(G.VERSION).toBe(D.version);
  });

  test('the grammar reads every conformance case as written', () => {
    expect(D.cases.length).toBeGreaterThan(100);
    for (const [name, want] of D.cases) {
      const p = parseChordName(name);
      const got: Reading = p.ok
        ? [p.root, set(p.intervals), p.bassPc != null ? p.bass : null]
        : p.noChord
          ? 'NC'
          : null;
      expect(got, name).toEqual(want);
    }
  });

  test('strict mode rejects what prose must not read as chords', () => {
    for (const name of D.strict) expect(G.isChord(name, { strict: true }), `strict rejects ${name}`).toBe(false);
  });

  test('canonical spelling, ASCII and unicode', () => {
    for (const [name, want] of D.format) expect(G.format(name), name).toBe(want);
    for (const [name, want] of D.formatUnicode) expect(G.format(name, { unicode: true }), name).toBe(want);
  });

  // Sibling checkouts sit next to this repo in a multi-repo session; either spelling of the TTP folder.
  const sibling = (...names: string[]) => names.map((n) => resolve(root, '..', n)).find((p) => existsSync(p));
  const ttp = sibling('Tab-Translator-Pro', 'tab-translator-pro');
  const csmp = sibling('chord-sheet-maker-pro');

  test.skipIf(!ttp || !existsSync(join(ttp, 'engine.tsx')))(
    'a sibling Tab-Translator-Pro checkout holds the same block, cases and doc',
    () => {
      const t = ttp as string;
      expect(extractBlock(readFileSync(join(t, 'engine.tsx'), 'utf8')), 'run scripts/sync-chord-grammar.mjs').toBe(
        extractBlock(read(OUT)),
      );
      expect(readFileSync(join(t, 'chord-grammar-cases.json'), 'utf8')).toBe(casesText);
      expect(readFileSync(join(t, 'docs/CHORD-GRAMMAR.md'), 'utf8')).toBe(doc);
    },
  );

  test.skipIf(!csmp || !existsSync(join(csmp, 'chordGrammar.js')))(
    'a sibling chord-sheet-maker-pro checkout holds the same block, cases and doc',
    () => {
      const c = csmp as string;
      expect(extractBlock(readFileSync(join(c, 'chordGrammar.js'), 'utf8'))).toBe(extractBlock(read(OUT)));
      expect(readFileSync(join(c, 'chord-grammar-cases.json'), 'utf8')).toBe(casesText);
      expect(readFileSync(join(c, 'docs/CHORD-GRAMMAR.md'), 'utf8')).toBe(doc);
    },
  );
});
