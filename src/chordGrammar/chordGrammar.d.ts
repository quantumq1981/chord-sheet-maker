/*
 * Types for chordGrammar.js — the family chord-name grammar (docs/CHORD-GRAMMAR.md).
 * The .js file is generated from Tab-Translator-Pro's engine.tsx and must not be edited;
 * these declarations describe its API as the block returns it.
 */

export interface ChordGrammarOptions {
  /** Chords in prose (lyric pages): A–G roots only, no whitespace, no bare "o". */
  strict?: boolean;
}

export interface ChordFormatOptions {
  /** ♭/♯ on altered degrees (m7♭5, 7♯9) — Tab-Translator-Pro's display style. */
  unicode?: boolean;
}

export interface ChordTone {
  /** Semitones above the root, 0–11. */
  semi: number;
  /** Degree label: "R", "b3", "3", "5", "b7", "9", "#11" … */
  label: string;
}

export interface ChordFormula {
  tones: ChordTone[];
  /** Semitones a voicing must sound. */
  required: number[];
  /** Any one of these must sound (alt chords), else null. */
  requireAny: number[] | null;
  /** Four-note drop-voicing core, or null when the chord has none. */
  core4: number[] | null;
}

export interface ChordSplit {
  root: string;
  rootPc: number;
  /** The suffix as written, before canonicalisation. */
  written: string;
  bass: string | null;
  /** Bass pitch class; null when there is no bass or it equals the root. */
  bassPc: number | null;
  /** True for lowercase roots read as minor ("a" = Am). */
  impliedMinor: boolean;
}

export interface ParsedChord extends ChordSplit {
  ok: true;
  original: string;
  display: string;
  lookup: string;
  /** Canonical suffix name ("m7", "maj7", "aug7" …). */
  suffix: string;
  formula: ChordFormula;
  /** Semitones above the root, sorted. */
  intervals: number[];
  /** Pitch classes, sorted. */
  pcs: number[];
}

export interface ChordParseFailure {
  ok: false;
  original: string;
  noChord?: true;
  root?: string;
  rootPc?: number;
  suffix?: string;
  error: 'NO_CHORD' | 'INVALID_ROOT' | 'UNKNOWN_QUALITY';
}

export type ChordParse = ParsedChord | ChordParseFailure;

export declare const CHORD_GRAMMAR_VERSION: number;
export declare function parseChordName(text: string, opts?: ChordGrammarOptions): ChordParse;
export declare function splitChordName(text: string, opts?: ChordGrammarOptions): ChordSplit | { noChord: true } | null;
export declare function isChordName(text: string, opts?: ChordGrammarOptions): boolean;
/** Canonical spelling ("N.C." for no chord), or null when the text is not a chord. */
export declare function formatChordName(text: string, opts?: ChordFormatOptions): string | null;
/** Same root, same bass, same pitch classes (spelling ignored). */
export declare function sameChordName(a: string, b: string): boolean;
export declare function chordSuffixFormula(suffix: string): ChordFormula | null;
export declare function canonicalChordSuffix(suffix: string): string;
export declare function cgNotePc(name: string): number | null;

export interface ChordGrammar {
  VERSION: number;
  NOTE_PC: Readonly<Record<string, number>>;
  SUFFIX_ALIASES: Readonly<Record<string, string>>;
  clean(s: unknown): string;
  notePc: typeof cgNotePc;
  european(q: string): string;
  canonicalSuffix: typeof canonicalChordSuffix;
  formula: typeof chordSuffixFormula;
  split: typeof splitChordName;
  parse: typeof parseChordName;
  isChord: typeof isChordName;
  format: typeof formatChordName;
  same: typeof sameChordName;
}

export declare const CHORD_GRAMMAR: ChordGrammar;
export default CHORD_GRAMMAR;
