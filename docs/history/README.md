# History: how each part was built, measured and decided

These files hold the detail that used to sit in `CLAUDE.md`. Read the one for the area you are about to change.

## [The shell and the Write place](write-place.md)

The places, Share, Chart settings, or anything in `src/write/`: the edit model, operations, AlphaTex, bends, techniques

- CLAUDE.md — chord-sheet-maker
- ▶ Phase W1 — the family shell (2026-12-02) — read first for UI work
- ▶ Phase W2a — the Write place (2026-12-02) — read first for editing work
- ▶ Phase W2b part 1 — voice 2, techniques, chord names (2026-12-12)
- ▶ Phase W2b part 2 — bar marks, tuning, capo (2026-12-12)
- ▶ Phase W2b part 3 — bends, slides, grace notes (2026-12-12)
- FAMILY-DESIGN: row K — one Key control (2026-12-18)

## [MIDI in, Library, Type chords, Ask](midi-library-and-fast-entry.md)

MIDI files and keyboards, fingering, live takes, `csm:edit:v1`, `src/library/`, Type chords, `src/agent/`

- ▶ Phase W3 part 1 — MIDI in: file import + Web MIDI step entry (2026-12-12)
- ▶ Phase W3 part 2 — live take from a MIDI keyboard (2026-12-12)
- ▶ Phase W3 part 3 — `csm:edit:v1` "Edit in Chord Sheet Maker" (2026-12-12)
- ▶ W3 follow-up — Open MIDI as tab: part + tuning picker (2026-12-12)
- ▶ Phase W4 — the Library place: songs and setlists (2026-12-12)
- ▶ Phase W5 part 1 — "Type chords": a typed progression becomes tab (2026-12-13)
- ▶ Phase W5 part 2 — "Ask": plain English → the same edits, with the user's own Claude key (2026-12-13)

## [Microphone, recordings as tab, Practice audio](audio.md)

Anything in `src/audio/`, `public/models/` or the practice player

- ▶ Phase W6 part 1 — live mic into the take (2026-12-13)
- ▶ Phase W6 part 2 — a recording opened as tab (2026-12-13)
- ▶ Practice audio — a recording beside the chart (2026-12-23, engine rebuilt 2026-12-25)

## [Converters, rendering, export and scanned pages](converters-and-rendering.md)

`src/converters/`, `src/renderers/`, `src/parsers/`, `src/stage/`, format detection, print and PDF, the OMR panel

- Project Role
- App Modes
- Guitar Pro sub-state (within `alphatab` mode)
- Rendering Pipeline
- MusicXML/MXL (notation mode)
- Chord chart (text mode)
- Post-render: rehearsal mark repositioning
- Export Pipeline
- PDF Export (`exportPdf`)
- Print Dialog (`printScore`)
- Guitar Tablature (`tablature` mode)
- SVG Export (`exportSvg`)
- PNG Export (`exportPng`)
- Transpose & Enharmonic Preference
- Auto mode = family enharmonic default (2026-06-14)
- Files
- State (`App.tsx`)
- Stage Mode — Chord-Free Lyric Sheets
- MusicXML → ChordPro Conversion Engine
- Key stages
- Format auto-detection
- Jazz symbols (opt-in)
- Text Chart Parsing
- Format Detection (`sniffFormat.ts`)
- Guitar Pro pipeline
- ▶ Read chords from a photo or page → Tab Translator Pro's Scan (2026-12-13)
- OMR Integration (Optional Backend)
- Flow
- Key Architectural Constraints
- State Architecture (`App.tsx`)
- Testing
- Strategic Role & Roadmap
- This repo is for
- chord-sheet-maker-pro handles
- High-value future work
- Guardrails
- Known Issues / Limitations (as of 2026-04-18)

## [Hand-offs between the apps, early notes](handoffs.md)

The first versions of the hand-off contract (the current spec is `docs/HANDOFF-CONTRACT.md`)

- Handoff Contract — now a 3-app standard (2026-06-11)
- Handoff contract brought up to date (2026-10-26)
- "Link a recording ↗" → Tab Translator Pro (2026-11-06)
