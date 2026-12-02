# Chord-name grammar — one grammar for the app family

**This file is identical in Tab-Translator-Pro, chord-sheet-maker-pro and chord-sheet-maker.**
Change it in all three repos together.

All three apps read chord names with the **same code**: the block between
`/* >>> CHORD-NAME GRAMMAR v1 >>>` and `/* <<< CHORD-NAME GRAMMAR v1 <<< */`.

| Repo | Where the block lives | How it is used |
|---|---|---|
| Tab-Translator-Pro | `engine.tsx` (top-level, exported) | `parseChordSymbolForVoicings`, `voicingFormula`, `isChordToken` (strict), `_parseSym` (key analysis), `chordFromWritten` (OCR), chord diagrams, `data/chords.json` |
| chord-sheet-maker-pro | `chordGrammar.js` (generated wrapper, `window.ChordGrammar`) | `chordTheory.splitChordToken` / `intervalsForSuffix` / `soundingIntervalsForSuffix`, ▶ Play (`chordToMidi`), ABC voicings, MusicXML `<harmony>` (root, bass, kind), chart display split, transpose, import chord detection, lyric-page chord detection (strict) |
| chord-sheet-maker | `src/chordGrammar/chordGrammar.js` (generated ES-module wrapper; types in `chordGrammar.d.ts`) | Write's chord-symbol editor (Phase W2b, next). Not yet: the older readers (`chordSymbolParser`, `transposeChord`, chord-chart detection) still use their own code |

## Pins

| What | SHA-256 |
|---|---|
| grammar block (marker line to marker line, inclusive) | `3a4cff0b4e8c350beb37c7784fe00de6829603a51d41aaef2528e63712532cbd` |
| `chord-grammar-cases.json` (identical in all three repos) | `129df47184d745c1b93dfeb5d41b50bf74a32a4cb2e6218fca0e51e64ea1c368` |

Each repo's tests fail if its copy does not hash to these values
(TTP: `tests/chord-grammar.mjs`; CSMP: `tests/chordGrammar.test.mjs`; CSM:
`src/chordGrammar/__tests__/chordGrammar.test.ts`). Each test also compares any sibling checkout of
the other two repos byte for byte. The ttp-csmp-contract skill compares the checkouts directly
(`--csm` adds chord-sheet-maker) and runs every name TTP can write through CSMP's readers.

## Changing the grammar

1. Edit the block in `Tab-Translator-Pro/engine.tsx` (and `chord-grammar-cases.json` with a case for
   the change). Run TTP's `npm test` (in `tests/`) and `node scripts/build_chords_json.mjs` if tones
   changed (the chord dictionary is validated against the grammar).
2. In chord-sheet-maker-pro: `node scripts/sync-chord-grammar.mjs --ttp <TTP root>`; copy
   `chord-grammar-cases.json`; run `npm run test:all`.
3. In chord-sheet-maker: `node scripts/sync-chord-grammar.mjs --ttp <TTP root>`; copy
   `chord-grammar-cases.json`; run `npm test`.
4. Put the new hashes in the table above, copy this file to the other two repos, bump
   `CHORD_GRAMMAR_VERSION` when a name changes meaning.
5. Run the ttp-csmp-contract skill with `--csm <chord-sheet-maker root>`.

## The grammar

```
chord    := no-chord | root suffix [ "/" bass ]
no-chord := "N.C." | "NC" | "N.C" | "—"          ("N.C.(A7)": the implied chord is not played)
root     := A–G [ # | b | ♯ | ♭ ]                 bass := the same
           a–g  = MINOR when nothing, digits or "-" follow ("a" = Am, "e7" = Em7, "bb" = Bbm)
slash    := only a "/" + note letter at the very END is a bass; 6/9, 7/9, sus2/4 are suffixes
suffix   := 1. whole-suffix alias (case-sensitive: M7 = maj7, m7 = minor 7)
            2. European / Guitar Pro / UG spellings: 7M, m7M, 7-9, 7+5, 7/9, m7/11, /5+, 9-, 9+, 7dim, sus2/4
            3. interval grammar:
               [ m | min | mi | - | maj | M | Δ | ^ | ø | dim | ° | o | aug | + | m(maj7) … ]
               [ 6 | 7 | 9 | 11 | 13 | 6/9 ]
               { sus2 | sus4 | add2/4/6/9/11/13 | addb9 | add#9 | add#11 | addb13
                 | b5 | #5 | b9 | #9 | #11 | b13 | maj7 | 6 | 7 | 9 | 11 | 13 | no3 | no5 | omit3/5 }
               parentheses and commas are ignored: 7(b9,#11) = 7b9#11
```

Tones: 9 / 11 / 13 imply the lower extensions (optional for a voicing); an **altered degree replaces
the natural one its number implied** (`13b9` has no natural 9, `13#11` no natural 11); `11` makes the
major 3rd optional; `alt` = R 3 b7 + b9 #9 #11 b13 (any). `required` marks what a voicing must sound.

### Decisions (where TTP and CSMP disagreed before v1)

| Spelling | Reading | Why |
|---|---|---|
| `C2` | Cadd9 (C D E G) | worship/Nashville "C2" keeps the 3rd; `Csus2` is the no-3rd chord |
| `C4` | Csus4 | worship/Nashville "D4" |
| `C6-9`, `Cm6-9` | C6/9, Cm6/9 | older US books use the hyphen as a separator; `C7-9` (after a 7) is still 7b9 |
| `Cmajadd9` | Cadd9 | "maj" names the triad, not a 7th |
| `CM13`, `CM9`, `CM7` | major 13 / 9 / 7 | capital M is major; CSMP used to play CM13 as a minor 9 |
| `C^`, `CΔ` | Cmaj7 | the triangle is the major 7th (iReal `^` too) |
| `a`, `e7`, `bb` | Am, Em7, Bbm | chordsheet.com authoring rule; strict mode (prose) rejects lowercase |
| `Go`, `Do` | not chords in strict mode | a bare "o" is dim only in a chart, never in prose |
| `C7(b9)`, `C7#5`, `C7+`, `C7alt` | 7b9, 7#5, 7alt | CSMP used to play them as plain 7ths/9ths |

### Strict mode

`parseChordName(text, { strict: true })` — for spotting chords in prose (lyric pages, chords-over-
lyrics): A–G roots only, no whitespace, no bare `o`. Lyric words (Add, Cab, Bad, Fed, Gem, Bee, Ace,
Bass, Dim, Aug) are never chords in either mode.

### Canonical spelling (what every app WRITES)

`formatChordName(name)` → root as written (ASCII), canonical suffix, `/bass` when it differs:
`m7`, `maj7`, `m7b5`, `dim7`, `7#5`, `9#5`, `6/9`, `m6/9`, `m(maj7)`, `m(add9)`, `7alt`, `sus4` …
`{ unicode: true }` writes ♭/♯ on altered degrees (`m7♭5`, `7♯9`) — Tab-Translator-Pro's display.
Chord Sheet Maker Pro's recognisers (Guitar Pro / MIDI recovery) write `m(maj7)`, `6/9`, `7#5` —
the same names TTP writes (they wrote `mM7`, `6add9`, `aug7` before v1).

## API (same names in every repo)

`parseChordName(text, opts)` → `{ ok, root, rootPc, written, suffix, bass, bassPc, impliedMinor,
formula:{ tones:[{semi,label}], required, requireAny, core4 }, intervals, pcs }` or
`{ ok:false, noChord?, error }` · `splitChordName` (no suffix check) · `chordSuffixFormula` ·
`canonicalChordSuffix` · `isChordName` · `formatChordName` · `sameChordName` · `cgNotePc` ·
`CHORD_GRAMMAR` (all of them; `window.ChordGrammar` in CSMP; named exports + default in CSM).
