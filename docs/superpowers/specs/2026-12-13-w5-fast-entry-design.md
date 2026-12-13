# Plan — Fast entry for Write: typed progressions, an AI "Ask" agent, and audio in

## Context

Writing even a basic progression in Write today means: pick a length, type a fret per string per beat, set the
chord name, repeat for every beat of every bar. The owner wants an AI agent (or equivalent) that makes this fast,
and real-time transcription into tab + notation.

The attached roadmap proposes a **FastAPI + Demucs + Basic Pitch + music21 + PydanticAI** backend emitting MusicXML
for OSMD/VexFlow. Against the repo as it is now, that design misses on three counts:

1. **Zero-server rule.** The whole family is static, iOS-Safari-first, on GitHub Pages; the backend is optional and
   today runs *oemer*, not Audiveris. Making audio a server feature puts the main new capability out of reach of the
   deployed app.
2. **Wrong target model.** Since W2a the editor is the pure `EditScore` model (`src/write/model.ts`) drawn through
   AlphaTab; MusicXML → OSMD/VexFlow is the old Chart path. Every ingest path already lands in `EditScore`
   through **one** pipeline: `midiFile.notesToBars` (grid, ties, exact bars) + `fingering.fingerSequence`
   (Viterbi string/fret choice), shared by MIDI import and the MIDI-keyboard live take.
3. **The LLM does the wrong job.** An LLM "fixing rhythmic jitter and fret ergonomics" in JSON repeats what
   `notesToBars` and `fingerSequence` already do deterministically and testably. The LLM's real value is turning
   *intent* ("12-bar blues in A, shuffle, with a turnaround") into structure.

Kept from the doc: the compact JSON IR for the model (not raw XML), validation before anything is written, logging
the agent's edits, chord symbols on every chart. Dropped: Demucs (no browser path; full mixes stay Tab Translator
Pro's "Recognize" job), music21, the backend route, the MCP server (deferred — a cross-origin agent can't reach
same-origin `localStorage`; revisit after A1).

**Owner decisions (2026-12-13):** LLM = **bring-your-own Claude API key**, called from the browser; audio = **both,
live mic first**, then recorded files.

**Architecture:** a deterministic progression engine does the real work offline; the LLM only translates plain
English into the engine's validated commands; audio feeds the existing take pipeline. Four phases, one PR each.

---

## Phase Q1 — "Type chords": the progression engine (no AI, no network)

The foundation for everything else, and the biggest speed win on its own.

### Pure core (`src/write/`, vitest, headless)
- **`progression.ts`** — `parseProgression(text) → { bars: ProgBar[], errors: {at, message}[] }`. Grammar:
  - `|` separates bars; chords in a bar split it evenly (`| C G |` = 2 beats each in 4/4); `.` holds a beat
    (`| C . . G |` = 3+1); `%` repeats the previous bar; `|: … :|` or `x2` repeats; `[Verse]` = section;
    `N.C.` = rest. Chord names read with the **family grammar** `parseChordName` (`src/chordGrammar/`) — never a new parser.
  - Line breaks are ignored (paste from anywhere); bad tokens are reported with position, never guessed.
- **`voicing.ts`** — chord → shape on the track's tuning + capo. `ParsedChord.formula.required` / `pcs` /
  `bassPc` give the notes; candidate shapes from `fingering.shapesFor` (reuse `MAX_SPAN`, position/stretch costs);
  root or slash-bass on the lowest sounded string; across the progression a Viterbi pass (same shape as
  `fingerSequence`) minimises hand movement and biases open position. Bass tracks: root (or slash bass) only.
  Fixture test: C, G, D, A, E, Am, Em, Dm, F, B7, Cmaj7 in standard tuning come out as the familiar open/barre shapes.
- **`patterns.ts`** — rhythm patterns that turn one chord-span into beats: `block` (one held chord), `quarters`,
  `eighths`, `pop` (D DU UDU), `arpeggio` (p-i-m-a over the shape), `bass-chord` (root then chord), `travis`.
  Each spells with `midiFile.spellSpan` so bars sum exactly; chord name goes on the first beat of the span (`setChord` semantics).
- **`applyProgression(score, cursor, spec) → OpResult`** (`ops.ts` conventions: never mutates, same score + error
  on refusal). Writes from the cursor's bar, adds bars at the end with the key in force (`insertBar` rule), keeps
  meter/key/section/tempo, replaces only that track's beats; **one undo step**. Refuses a meter it can't split
  evenly with the reason.

### UI
- Write toolbar **Type chords** (and an option in Write's empty state / New: "Start from chords") → family `Sheet`:
  textarea, Pattern select, Track/tuning shown, live parse line ("12 bars · 2 problems: bar 4 'Hm7'"), **Write**.
  Result toast with Undo (existing pattern). Check `docs/FAMILY-DESIGN.md` names + checklist first; 44 px targets.

## Phase A1 — "Ask": the AI agent (bring-your-own key)

### Pure core (`src/agent/`)
- **`commands.ts`** — typed command IR, each mapped to an existing op so validation is the op itself:
  `writeProgression{text, pattern, fromBar}` (→ Q1), `setMeter`/`setKey`/`setTempo`/`setSection`/
  `toggleRepeatStart`/`setRepeatEnd` (→ `barOps.ts`), `setTuning`/`setCapo`, `insertBars`, `deleteBars`,
  `setChord`, `transpose{semitones}` (new pure op). `applyCommands(score, cursor, cmds) → {score, cursor, log[], error?}`
  stops at the first refusal and reports which command and why.
- **`summary.ts`** — compact JSON view of the score for the model (title, tempo, tuning, per bar: meter, key,
  section, chord names, note count; cursor). Never the full tab; capped size.
- **`tools.ts`** — Claude tool definitions generated from the command types (one source of truth); type guards
  reject malformed tool input before it reaches an op.

### Browser glue
- **`client.ts`** — `fetch` to the Messages API with `anthropic-dangerous-direct-browser-access: true`; default
  model Haiku 5.5 for speed, Sonnet 5.5 selectable; tool-use loop (max ~6 turns) where each tool result is the op's
  `ok`/`error`, so the model corrects itself. All edits of one request = one undo step; the agent's `log[]` is shown
  in the result toast/sheet. Read the `claude-api` skill before writing this.
- **Key handling:** Chart settings → "AI (Ask)" row; key in `localStorage["csm:ai:v1"]` on this browser only; never
  in Library backup, handoffs, or logs; a plain sentence on cost/privacy; Remove key. No key → Ask is hidden and
  Type chords still works.
- **UI:** Write toolbar **Ask** → one-line prompt ("Verse: Am F C G ×2, chorus F G Am, pop strum") → working state →
  toast "Wrote 12 bars · Undo" + expandable list of what changed. Errors from the API are sentences, not codes.

## Phase M1 — Live mic: play or hum single notes into the take (real time)

- **Pure `src/audio/pitch.ts`** — YIN (with parabolic interpolation, clarity threshold) on Float32 frames → Hz +
  confidence. **`noteTracker.ts`** — frames → `TakeEvent`s (`liveTake.ts` shape, ms on `performance.now()` clock):
  onset on stable pitch for ≥ N frames, hysteresis, octave-jump suppression, min note length, off on energy drop.
  Tests with synthetic signals: sines + harmonic stacks at known MIDI notes, decaying "plucks", silence, octave-error bait.
- **Browser `micInput.ts`** — `getUserMedia` (echoCancellation/noiseSuppression/AGC **off**), AudioWorklet frame
  tap (AnalyserNode fallback), timestamps mapped to `performance.now()` with `baseLatency`; claims the iOS session via
  `shell/audioSession.ts`.
- **UI:** reuse the live-take controls (Record from bar N, count-in, click, Stop/Cancel) with a source switch
  **MIDI keyboard · Microphone**; while recording, a live note readout. Stop → `recordTake` (same grid, fingering,
  ties, report toast). Mic shown wherever `getUserMedia` exists (includes Safari — unlike Web MIDI).

## Phase R1 — Recorded audio → tab (polyphonic, in the browser)

- **`@spotify/basic-pitch`** (Apache-2.0; verify size/TF.js footprint first) lazy-loaded in a Web Worker; model under
  `public/`; Open accepts `.mp3 .wav .m4a .ogg` (sniff by magic bytes; no `accept` filter on iOS, as in Library Restore).
- **Pure `src/audio/notesFromAudio.ts`** — Basic Pitch note events → note list in ticks at a chosen BPM →
  `midiFile.notesToBars` + `fingerSequence` (exactly the MIDI-import path, so reports/toasts are the same).
  **`tempoGuess.ts`** — onset-autocorrelation BPM suggestion; the user confirms. **`chordsFromNotes.ts`** — per
  half-bar pitch-class histogram matched against chord grammar formulas → chord names via `setChord`.
- **UI:** an "Open audio as tab" sheet modelled on `MidiImportSheet.tsx` (BPM, meter, tuning, capo, Notes+chords /
  Chords only) with progress; then into Write as a new Library song. Full mixes: the sheet says it works best on a
  solo instrument and offers "Read the recording in Tab Translator" (`ttp:decode:v1`).

---

## Cross-cutting
- Every phase: pure logic first with RED→GREEN tests and mutation checks (repo norm), then UI; checked in Chromium
  at 390 / 820 / 1366 (no overflow, no console errors); real-device items listed in the handoff doc.
- Docs each phase: `CLAUDE.md` phase section + dated header; `docs/SESSION-HANDOFF-AND-INTEGRATION.md` "Start here";
  `docs/FAMILY-DESIGN.md` §5 new rows (W5 Type chords/Ask, W6 Audio in) in **all three repos**; spec under
  `docs/superpowers/specs/`.
- Branch `claude/tender-darwin-75ngqf`; PR per phase.

## Critical files
- New: `src/write/progression.ts`, `voicing.ts`, `patterns.ts`, `src/write/ChordsSheet.tsx`; `src/agent/*`;
  `src/audio/*`; tests under each `__tests__/`.
- Changed: `src/write/WritePlace.tsx` (toolbar, take source), `src/write/ops.ts` (`applyProgression`, `transpose`),
  `src/write/liveTake.ts` (source-agnostic events — likely unchanged), `src/App.tsx` (audio Open branch, settings row),
  `src/shell/settingsModel.ts`, `src/ingest/sniffFormat.ts` (audio).
- Reused as-is: `fingering.ts` (`shapesFor`, `fingerSequence`, `MAX_SPAN`), `midiFile.ts` (`notesToBars`,
  `spellSpan`), `barOps.ts`, `history.ts`, `chordGrammar` (`parseChordName`, `formatChordName`), `audioSession.ts`,
  `metronome.ts`, `shell/Sheet.tsx`.

## Verification
- `npm test` (new suites + existing corpus round trips stay green), `npm run build`.
- Q1: type `| G | Em | C | D |` with `pop` → 4 bars, chord names shown, play from cursor, Done → Share .gp opens.
- A1: with a real key, "12-bar blues in A, shuffle feel" → 12 bars, Undo restores; with a bad key → a sentence;
  no key → Ask hidden.
- M1: Playwright with a fake `getUserMedia` stream (OscillatorNode at known notes, scheduled from `data-take-start`)
  → expected tab bar-for-bar; device check on iPhone (mic permission, latency).
- R1: bundled short solo-guitar WAV fixture → expected onset pitches ≥ agreed match rate; chord names on a strummed
  fixture.

---

## As built — A1 Ask (2026-12-13)

Differences from the plan above, and why:
- **Default model Opus 5.5**, with Sonnet 5.5 and Haiku 5.5 selectable in the sheet (the Claude API guidance is to
  default to the most capable current model; the user can pick the cheaper one).
- **The key lives in the Ask sheet** ("Key and model"), not a Chart settings row, and **Ask is shown without a key**:
  a hidden button can't be found; the first use asks for the key with the privacy/cost sentence.
- **No `set_chord` tool**: chord names are written with write_chords (a beat index means nothing to the model).
- **Stop discards the run**; an error after some changes keeps them (one undo step, the toast names the problem).
- Transpose moves frets (shapes stay); for chord charts the prompt tells Claude to write the chords again in the new key.

## As built — M1 live mic (2026-12-13)

Differences from the plan above, and why:
- **Level over one period of the lowest note**, not one hop: a 512-sample hop is shorter than a bass period, and its
  rms swung with the waveform's phase (a bass line came out as 11 notes instead of 4 before this).
- **Attacks are confirmed, not trusted**: the level must still be ≥ 1.5× the pre-attack level 4 frames later and a
  stable pitch must come from frames after the attack — so the take's click (now an unpitched noise tick when the mic
  is on) and knocks never become notes, and a re-plucked note is two notes.
- **The click shares the mic's AudioContext** (one clock); scheduled-ahead clicks are stopped on Stop because that
  context is not closed with the metronome.
- **Input times use the capture side**: offset = performance.now() − currentTime (smallest seen) − the track's
  reported input latency; the click's `startMs` keeps the output side (getOutputTimestamp). The difference between the
  two is the output latency, which is exactly what a player hearing the click adds.
- No step entry from the mic (a sung note at the cursor is not worth its false hits); no mic icon (a text toggle like
  MIDI keyboard, so icons.ts and Pro's icons.js stay in step).

## As built — R1 recorded audio (2026-12-13)
- As planned: Basic Pitch in a module worker, model under `public/models/basic-pitch/`, Open sniffs audio, an "Open a
  recording as tab" sheet (Notes and chord names / Chords only, tempo, meter, tuning, capo) → Write as a new song.
- Differences: no separate `fingerSequence` call: "notes" mode goes through `liveTake.recordTake` (which runs
  `notesToBars`), so the take report and toast are the live take's. Chord names at bar / half bar (even meters) where
  they change; "chords" mode writes a progression through `writeProgression`. A cleanup step (range, faint guesses,
  overtones) was needed between the model and the tab. No "Read the recording in Tab Translator" button: the
  handoff contract carries scores, not recordings; the sheet says it works best on one instrument.
- Test fixture: Karplus–Strong plucks generated in the test (no binary WAV in the repo).
- Details, numbers and gotchas: CLAUDE.md "Phase W6 part 2".
