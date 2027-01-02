# MIDI in, Library, Type chords, Ask

> Moved word for word out of `CLAUDE.md` on 2027-01-02. It records what was true when each section was written;
> where it differs from `CLAUDE.md` or the code, those win. File paths are from the top of the repo.

## ▶ Phase W3 part 1 — MIDI in: file import + Web MIDI step entry (2026-12-12)

- **Pure core in `src/write/`** (headless, vitest `midiIn.test.ts`, 32 tests, 10 mutations all caught):
  - `fingering.ts` — string/fret choice. A shape puts each pitch on its own string; **hand span is a hard limit**
    (`MAX_SPAN` 4 frets, opens free); costs = position, span > 3, hand movement (a hand at position p reaches
    p…p+3 without moving; an open string costs from above 3rd position), cursor-string bonus for a single note.
    `placeChord` (one chord, step entry) and `fingerSequence` (Viterbi over a whole part, file import). Pitches no
    string reaches are **left out and counted, never moved an octave**; too many pitches → an inner one goes.
  - `midiFile.ts` — `parseSmf` (format 0/1/2, running status, SysEx, tempo/meter/key/marker metas, SMPTE → 480)
    and `midiToEditScore(bytes, {title})` → `{ score, report }`. One tab track per track (per channel only when
    a track's channels have **different programs** — AlphaTab's own MIDI puts a track's bends on a second channel);
    channel 10 (drums) left out and counted. Tuning per part: the first of guitar / Drop D / 7-string / bass 4 /
    bass 5 (bass first for GM 33–40 or a "bass" name) that reaches every note. Rhythm: onsets and ends snap to a
    16th grid, or an eighth-triplet grid in a quarter where ≥ 2 onsets sit clearly closer to it (dotted-quarter
    chunks, straight only, in compound meters); one voice per part (a note still sounding at the next chord is cut,
    counted); spelled with `spellSpan` (no value crosses a beat unless it starts on one), notes over a beat or bar
    line are **tied**; every bar sums exactly (exact rests fill). Meter changes at bar lines, first tempo → score,
    tempo changes at bar starts → `bar.tempo` (inside a bar: counted), key metas → `bar.key`, markers → sections.
    `midiImportSummary` = the toast. Corpus: every GP file → AlphaTab's MIDI export → import: **89 % of compared
    bars (312/351) have exactly the same onset pitches**; the rest are graces / dead notes / voice 2.
  - `stepEntry.ts` — `enterPitches(score, cursor, midis, step)`: places the chord near the hand (`handBefore` =
    the last fretted beat, 16 beats back), a rest at the cursor first takes the **step length** (the last length
    key), a beat with notes keeps its length; cursor steps right (adds a bar at the end) onto the top note's
    string. Out of range → refused with the range; partly out → written, `note` names what was left out.
  - `midiInput.ts` — `readMidiMessage`, `createChordCollector` (keys pressed together are one chord, committed
    when the LAST key goes up; drums ignored), browser glue `connectMidiInput` over `navigator.requestMIDIAccess`
    (devices plugged in later are attached too). `hasWebMidi()` — **Safari has none**: the button is hidden.
- **UI:** Open reads `.mid` (sniffFormat `midi`: MThd or .mid/.midi) → `midiToEditScore` → GP bytes → `loadFile`
  as `<name>.gp`, header label "MIDI (read as tab)", toast = the summary. Write toolbar **MIDI keyboard** toggle
  (only with Web MIDI); status line under the where-line (device, step length, keys held); length keys and the
  dot also set the step length; leaving Write disconnects. App success toasts now go after 8 s (errors stay).
- Checked in Chromium at 390 / 820 / 1366 (fake Web MIDI: chord + notes → cursor on beat 4, out-of-range refused;
  Peg as MIDI → 8 parts, 1 drum part left out, tempo 117; no overflow, no console errors; no button without Web MIDI).
- **Not yet:** MIDI-keyboard rests (a pedal or a key). (Part + tuning picker: done, see "W3 follow-up".)

## ▶ Phase W3 part 2 — live take from a MIDI keyboard (2026-12-12)

- **Pure `liveTake.ts`** (`liveTake.test.ts`, 15 tests; 10 mutations across liveTake/metronome/midiInput, all caught):
  `recordTake(score, cursor, events, {startMs, stopMs, bpm?})` → `{score, cursor, report, error?}`. Note times are ms
  on **performance.now()'s clock** (Web MIDI's `event.timeStamp` uses it); `startMs` = the take's first downbeat
  (end of the count-in). `pairTake` (a key still down at Stop ends there); notes > 120 ms before the downbeat are
  count-in notes (left out, counted `early`); ms → ticks at ONE tempo (`tempoAt` = the bar tempo in force at the
  cursor's bar, else the score's). Bars from the cursor's bar on in **their own meters** (the last meter past the
  end; at most `MAX_TAKE_BARS` 256), then **the same code as a MIDI file**: `midiFile.notesToBars` (extracted in this
  phase; the MIDI import now calls it — corpus result unchanged) = grid (16ths / eighth triplets), one voice, Viterbi
  fingering on the track's tuning + capo, ties, exact bars. Written into the cursor's track only: those bars' beats
  are replaced (meter, key, section, tempo stay; a read-only voice 2 there goes), bars past the end are added to
  every track with the key in force. One undo step. `takeSummary` = the toast. `clickPlan` (beats in simple time,
  dotted quarters in 6/8 · 9/8 · 12/8), `barMs`.
- **`metronome.ts`**: pure `takePosition` (bar ≤ 0 = count-in); browser `startMetronome({ts, bpm, countInBars, click})`
  — Web AudioContext, 25 ms scheduler with 250 ms lookahead, accented downbeat, claims the iOS playback session;
  returns `startMs` mapped to performance.now() with `getOutputTimestamp()` (includes output latency; falls back to
  now − currentTime). `midiInput.connectMidiInput` gained `onNote` (every key down/up with its time stamp; drums not).
- **UI (Write, under the MIDI line, only while the MIDI keyboard is on):** **Record from bar N** (+ a Click checkbox)
  → one count-in bar → "Recording · bar n · beat" (the counter carries `data-take-start`) → **Stop** writes the take,
  **Cancel** writes nothing; while recording, keys go to the take, not to step entry. Leaving Write or switching
  MIDI off cancels a take. The click follows the cursor bar's meter for the whole take.
- Checked in Chromium at 390 / 820 / 1366 with a fake MIDI input stamping exact times from `data-take-start`: a
  quarter line + a half note comes back as `4:64 4:65 4:67 4:69 | 2:72 r2`; Cancel writes nothing; no overflow, no
  console errors. **Device check open:** a real keyboard + speakers (click latency vs `getOutputTimestamp`).
- **Not yet:** playing the existing score along with the take (overdub), tempo changes inside a take, choosing the
  grid (16ths/8ths) or the count-in length, recording into a second voice.

## ▶ Phase W3 part 3 — `csm:edit:v1` "Edit in Chord Sheet Maker" (2026-12-12)

- **Contract first:** `docs/HANDOFF-CONTRACT.md` → "Edit in Chord Sheet Maker". Key `csm:edit:v1`, opened with
  `?import=edit`; envelope `{v:1, source, createdAt, title?, open?: "write"|"chart"}` + exactly one of `b64`+`filename`
  (a GP / MusicXML / MXL / MIDI file) or `alphatex` (a tab as text; `b64` wins when both are sent).
- **Receiver `src/shell/editHandoff.ts`** (pure but for the MXL unzip; `editHandoff.test.ts`, 10 tests, 6 mutations caught):
  `parseEditEnvelope` (never throws; a bad envelope is a sentence), `senderName`, `editSeed(env)` → `{score, note,
  chartFile}` via the same readers as Open / Edit (`fromAlphaTab`, `midiToEditScore`, `alphaTexToScore`); Power Tab and
  chord charts, and scores without a string track, are refused with a sentence. Chart gets the original bytes (or GP
  bytes made from the AlphaTex), so Done and Share work.
- **App:** one-shot effect (ref-guarded) reads + clears the key, strips `import` from the URL, loads Chart, seeds Write.
  The toast says "From <sender>: …" with Undo (the Write work it replaced). **`placeAfterLoadRef`**: the
  `[loadedFilename]` effect used to send every newly loaded file to Chart after the fact, overriding a switch to Write
  made in the same tick — a caller now sets the ref before `loadFile` and the effect honours it once.
- **Senders:** TTP Share panel **✎ Edit in Chord Sheet Maker** (`alphatex` = the Tab view's `scoreToAlphaTex`);
  Pro import menu / Tools **Edit a tab or score in Chord Sheet Maker ↗** (the Decode tab picker with `decodeIntent =
  'edit'`, `b64` + `filename`, ~3 MB guard).
- Checked across apps on one origin (the real Pro page sending through its picker; a real TTP envelope for Blue Sky,
  165 bars) at 390 and 1366: lands in Write, toast names the sender, key cleared, Done → Chart; a bad envelope shows an
  error. FAMILY-DESIGN §5 W2b and W3 rows marked done in all three repos.

## ▶ W3 follow-up — Open MIDI as tab: part + tuning picker (2026-12-12)

- **Why before, not after:** MIDI has no strings; the import fingers each part on a tuning. Changing the tuning later in
  Write keeps the frets (pitches move), so the tuning and capo are chosen BEFORE the notes are fingered.
- **Pure (`midiFile.ts`, `midiPicker.test.ts` 16 tests, 10 mutations all caught):** `planMidi(bytes, {title})` →
  `{title, parts: MidiPartInfo[] (index, name, program, notes, lowest, highest, pitches [midi,count][], tuning), drumParts}`
  (throws like the import when there is nothing to tab); `partFits(plan, choices)` → per chosen part
  `{outOfRange, crowded}` — **the import's own counts**: it runs the import's code (`importLayout` = bars + grid of the
  CHOSEN parts, then `segmentAndFinger` = one voice + Viterbi fingering), so a chord with more notes than strings, or
  past the hand's reach, is counted too (`crowded`; the old per-pitch `partMisses` said "Every note fits" while the import
  dropped them — fixed 2026-12-12). The grid depends on which parts are chosen (triplet detection, last bar), so the
  counts take the whole choice list. `report.crowded` is new in the import and live-take reports and toasts; `defaultChoices(plan)` = what the import does unchosen;
  `midiToEditScore(bytes, {title, parts?: MidiPartChoice[]})` — `{part, tuning (4–8 strings, low→high), capo 0–12}`,
  chosen parts only, in the chosen order, bars to the end of the CHOSEN parts; bad choices throw a sentence.
  Track name = the file's, else `instrumentFor(tuning)` (Bass / Guitar). `gmFamily(program)` names the GM family.
  `report.partsOver`: parts past 16 left out when nobody chose (was silent) — named in the toast.
- **UI `write/MidiImportSheet.tsx`** ("Open MIDI as tab", family `Sheet`, side placement): one card per part —
  checkbox, GM family · notes · range, Tuning (every `TUNINGS` preset, so a part can be read as bass), Capo, and a
  live "Every note fits" / "Left out: N notes out of range, M chord notes the strings or the hand can't hold"; All / None (First 16); Open N parts as tab is disabled
  with none or > 16; Cancel loads nothing. App: Open's MIDI branch → `planMidi` → `midiPick` state → `openMidi`.
  `csm:edit:v1` MIDI envelopes keep the defaults (no picker: Chart gets the tab as Guitar Pro bytes, so the song it came from stays with it; Write's Bar and track sheet is there after).
- Test helper `src/write/__tests__/smfFixture.ts` (SMF writer, shared by midiIn/midiPicker tests).
- Checked in Chromium at 390 / 820 / 1366 (Peg as MIDI: 8 parts listed with families, drums named, Cancel loads
  nothing, bass tuning on a guitar part → "3 notes out of range", one part in Drop D + capo 2 → toast "Read 1 part",
  Write's Bar and track sheet shows Drop D and capo 2; no overflow, no console errors).

## ▶ Phase W4 — the Library place: songs and setlists (2026-12-12)

Design: `docs/superpowers/specs/2026-12-12-w4-library-design.md`; plan: `docs/superpowers/plans/2026-12-12-w4-library.md`.
- **Only Write work joins the Library** (owner's decision): every piece of Write work is a song that saves itself
  ≈ 600 ms after each change (`WritePlace` `onWork(id, score, cursor)`, flushed when Write unmounts). New, Chart → Edit
  and a `csm:edit:v1` arrival start a **new** song instead of overwriting; their toast Undo still brings the previous
  work back (with its song id). Opened files (GP / MusicXML / ChordPro looked at in Chart) never join.
- **Stored as the editor's own model** (`EditScore` + cursor), never GP bytes (GP7 reduces bend curves). Pure core
  `src/library/model.ts` (`SongRecord`, `Setlist`, `newId`, `listSongs` newest-first + accent-folded search,
  setlist ops that never mutate, `buildBackup` / `parseBackup`; `isSongRecord` checks artist and every cursor field).
  `src/library/store.ts`: `createLibraryStore(backend)` — in-memory state + `subscribe` (React `useSyncExternalStore`),
  writes to the backend **one at a time, in order** and never throws: storage that won't open sets `available:false`
  ("this browser won't keep songs"); a failed write adds that record to a failed set (`writeFailed` = any left: "the last change couldn't be
  saved; earlier songs are kept"); after each good write the failed records are tried again from their current copy
  (or deleted, if gone), and the warning goes only when none is left (Codex P2 on #268, fixed 2026-12-12). Write keeps working either way. `idbBackend('csm-library')` (stores `songs`, `setlists`, keyPath
  `id`), `memoryBackend()` for tests. `saveWork` skips unchanged work (opening a song must not move it to the top);
  `deleteSong` forgets the id (a later autosave can't resurrect it) and removes it from setlists.
- **Migration:** the old single slot `localStorage["csm:write:v1"]` (still Write's reload copy) now carries `id`
  (`SavedWrite.id`); `migrateWriteSlot` turns slot work without an id into a song once — the slot takes the id
  **synchronously first**, so a Write place opening meanwhile uses the same id (no duplicate).
- **UI `src/library/LibraryPlace.tsx`** (place `library`, in `BUILT_PLACES`; works with no file loaded): tabs Songs ·
  Setlists. Songs: search, row = title · artist · tracks · bars · day, tap = open in Write (`WriteSeed.songId` +
  `cursor`), ⋯ = Open in Chart · Duplicate · Rename (inline, Enter/blur saves, Escape cancels) · Add to setlist (or New
  setlist) · Delete. **The song open in Write can't be deleted** (button disabled, says why). Deletes (songs and
  setlists) hide at once and commit when the Undo toast ends / is dismissed / the place is left. Setlists: New,
  rename, ▲ ▼ ✕, Play set, Delete. Back up = one `.json` (`app: 'chord-sheet-maker', kind: 'library', v: 1`). Restore
  merges **record by record** (newer `updatedAt` wins; never clears the stores, so songs another tab saved survive) and
  returns a `RestoreResult` (songs/setlists added and updated, `skipped` records, `undo`); the toast names all of them.
  `parseBackup` rewrites dates as ISO and the store compares them as times (a hand-edited date can't pick the wrong copy).
  Undo puts back only what it touched. Pending deletes are committed before Restore, Play set
  and opening a song. `load()` leaves out records that aren't songs/setlists. `syncWriteSlot`: the open song renamed or
  restored in the Library reaches Write's slot, so Write doesn't save the old copy back. The file input has **no `accept`** (iOS).
- **Play set** (App `playSet {setlistId, index}`): the song → `editToGpBytes` → `loadFile` → Chart with a set bar
  "Name · 3 of 12 · ◀ Previous · Next ▶ · ✕". Any other file opened ends the set (`setFileRef` = the name it loaded).
- Tests: `src/library/__tests__/model.test.ts` + `store.test.ts` (20 together), `view.test.ts` (id), places test. A fresh
  whole-branch review found 4 important issues (all fixed, each RED→GREEN or browser-checked); its 4 minors were fixed
  in a follow-up (2026-12-12): Restore's skipped/setlist counts, dates compared as times, the Songs count while a
  delete is written (`LibraryPlace.test.tsx`), `writeFailed` vs `available`. Each mutation-checked.
  Checked in Chromium (vite preview) at 390 / 820 / 1366: the whole flow above, migration, no overflow, no errors.
- **Phone fixes (2026-12-13, from the iPhone run):** the set bar is sticky (AlphaTab's player cursor scrolls the page to
  the score after a load, which hid it); each place keeps its own scroll position (`placeScrollRef`, layout effects; a
  new file opens Chart at its top); no pull-to-refresh (`overscroll-behavior-y: none`); toasts `width: max-content`
  (fixed + `left: 50%` only had half the screen); `.btn-primary` in the 44 px touch rule. Guard `phoneFit.test.ts`.
- **Not yet:** device check (iPhone/iPad Safari: IndexedDB, file picker for Restore, eviction after weeks unused);
  sync between devices; per-song notes in setlists. FAMILY-DESIGN §1 Library line and §5 W4 row: done in all three repos.

## ▶ Phase W5 part 1 — "Type chords": a typed progression becomes tab (2026-12-13)

Why: writing even a basic progression by fret/length keys was slow. The owner asked for an AI agent; the plan
(`docs/superpowers/specs/2026-12-13-w5-fast-entry-design.md`, owner decisions: bring-your-own Claude key, live mic
first) puts a **deterministic engine first** — the AI (part 2) only turns plain English into its validated input.
- **Pure core in `src/write/`** (`progression.test.ts`, 37 tests; 12 mutations, all caught):
  - `voicing.ts` — `chordVoicings(name, tuning, capo)`: chord read with the family grammar (`parseChordName`:
    `pcs`, `formula.required`, `bassPc`); a voicing = a run of adjacent strings up to the top string, the bass (root or
    slash bass) on the lowest and lowest-sounding, every required tone present, fretted notes in a 4-fret box, ≤ 4
    fingers or a barre (which starts on the lowest fretted string and never lies over an open string). Costs: mute 0.5,
    finger 0.4, barre 0.8, position 0.15/fret, missing optional tone 0.3, open string over a fretted bass 0.7, open
    strings at 5th position+ 0.3 each. **Fixture-pinned**: C x32010, G 320003, D xx0232, A x02220, E 022100, Am, Em, Dm,
    F 133211, B7 x21202, Cmaj7 x32000, C7 x32310, F#m 244222 … (Bb comes out x10331, not x13331 — 0.1 apart; known).
    `voiceProgression` = Viterbi (0.12/fret of hand movement): `Bb Eb Bb` gives Eb xx1343, not x65046. Bass tracks
    (`isBassTrack`: name has "bass" or lowest string ≤ A1) get the bass note alone via `fingering.placeChord`.
  - `progression.ts` — `parseProgression(text)` never throws; grammar: `|` bars (chords share a bar evenly), no `|` =
    one chord a bar, `.` `/` `-` hold, `%` previous bar, `|: … :| xN` repeat marks, `| D | x2` writes the bar out,
    `[Verse]` sections, `N.C.`; errors carry the character offset. **A lowercase root is minor** (family grammar:
    `g` = Gm). The tokenizer never lets a chord take the `:` of `:|` (`C:|`). `writeProgression(score, cursor, prog,
    pattern, fromBar?)` — ops.ts conventions (same score + error on refusal); a bar that can't be shared evenly in its
    meter on the 16th grid is refused ("4/4 can't be shared into 3"); chord names only where the chord **changes**
    (across bar lines too); hits spelled with `midiFile.spellSpan` on `buildGrids` (no value crosses a beat unless it
    starts on one), long hits tied; bars past the end added to every track with the key in force (the `insertBar`
    rule); a file's read-only voice 2 is kept (Codex P1 on #271); `N.C.` carries across a bar line like any chord
    (Codex P2); sections and repeats on all tracks; a blank template's empty bars after the progression are **trimmed**
    (only bars empty in every track with no marks but the key). Every pattern round-trips through AlphaTex exactly.
  - `patterns.ts` — `block`, `quarters` (the meter's beat: dotted quarter in 6/8·9/8·12/8), `eighths`, `pop`
    (D · D U · U D U), `arpeggio`, `bass-chord`, `travis`; hits sit on the BAR's grid (a chord entering off the beat
    strums the following beats), the first hit always at the chord's start.
- **UI `ChordsSheet.tsx`** ("Type chords", family `Sheet`, side placement): textarea (16 px — no iOS zoom; autocap,
  autocorrect, spellcheck off), a live status line ("6 bars" / the first problem), Play as (pattern, remembered in
  `localStorage["csm:chords-pattern:v1"]`), Where (from the cursor's bar / after the last bar), **Write N bars**
  (⌘/Ctrl+Enter too), "How to type them". Refusals show inside the sheet. Toolbar **Type chords**; Write's empty
  state **Start from chords** (a blank guitar tab, then the sheet; primary only when no score is open to Edit).
  WritePlace `writeChords` = one commit + toast "Wrote N bars of chords." with Undo.
- Checked in Chromium (vite preview) at 390 / 820 / 1366: Start from chords → a bad chord shows the problem → 6 bars
  with a section and a repeat in arpeggio → drawn with names, repeat sign, F barre → toast Undo → blank again; no
  overflow, no console errors. **Device check pending** (iPhone/iPad Safari: the textarea in a bottom sheet with the
  keyboard up).
- **W5 part 2 (Ask): done — see the next section.**

## ▶ Phase W5 part 2 — "Ask": plain English → the same edits, with the user's own Claude key (2026-12-13)

Owner decision: bring-your-own Claude API key, called from the browser (zero-server rule). Claude never touches the
score: it calls tools, each tool call becomes a typed command, and each command runs through an **existing pure op**
— so every editor rule (bars sum, marks on all tracks, nothing off the neck) holds for the agent, and a refusal is the
op's own sentence sent back for Claude to fix. Managed Agents was not used: the tools must run in this browser on the
open score.
- **Pure core `src/agent/`** (`agent.test.ts`, 71 tests; 14 mutations, all caught):
  - `commands.ts` — `AgentCommand` (13: write_chords, set_meter/key/tempo/section, set_repeat, insert/delete_bars,
    set_tuning (preset ids pinned to `templates.TUNINGS` labels), set_capo, transpose, set_title, read_score);
    `applyCommand(state, cmd)` → new state + a sentence for Claude + a change line for the user, or a refusal (state
    untouched). Bars/tracks are **1-based** (track 0 = the cursor's). `parseKeyName` ("F#m", "Bb major", "c# minor";
    the typed spelling is kept when a signature has it). The user's cursor follows inserted/deleted bars; the first
    bar written becomes the cursor afterwards.
  - `tools.ts` — one table → `TOOL_DEFS` (**strict** JSON schemas: all properties required, no extras, no numeric
    limits — strict schemas don't carry them) + `parseToolCall` guards (types, extra fields, enums, ranges left to the
    ops). `summary.ts` — the compact score Claude reads (tracks, per bar: marks only where they change, chord names,
    note count; first 300 bars + `bars_not_listed`). `prompt.ts` — fixed system prompt (cacheable prefix).
  - `agent.ts` — `runAgent({prompt, score, cursor, send, signal, describeError})`: manual tool-use loop, **transport
    injected** (tests script replies). Append-only: each reply's content goes back unchanged (thinking blocks
    included); all tool results of a turn in ONE user message, refusals as `is_error`. Stops on end_turn, refusal,
    max_tokens, context overflow, `MAX_TURNS` (10), Stop (abort). Never throws.
  - `src/write/transpose.ts` (new pure op): every fret ± n (both voices, graces), chord names via the grammar's
    `splitChordName`, keys by the family spelling (Db Eb F# Ab Bb; minor keys bbm c#m ebm f#m g#m); a note off the
    neck refuses the whole op naming the bar. Chord spelling is the family rule, so D/F# + 2 = **E/Ab**.
  - `aiSettings.ts` — `localStorage["csm:ai:v1"] = {v:1, apiKey, model}`; `keyProblem` (sk-ant- prefix, no spaces).
    Nothing in the app enumerates localStorage, so the key never reaches a backup, handoff or song.
- **Browser glue `client.ts`**: the official `@anthropic-ai/sdk` (1.20), **dynamically imported** (its own ~100 kB gz
  chunk; the main chunk grew ~11 kB gz), `dangerouslyAllowBrowser: true`. `beta.messages.create`, non-streaming,
  `max_tokens` 16000, `thinking: adaptive`, `effort: medium`, system prompt with `cache_control`. Models: **Opus 5.5
  (default)**, Sonnet 5.5, Haiku 5.5; Opus/Sonnet send `server-side-fallback-2026-07-01` + `fallbacks: "default"`
  (Haiku has none). SDK 1.x sends an API key as `Authorization: Bearer` (not `x-api-key`) — measured, by design.
  `describeApiError` → sentences (401 key, 402 credit, 403/404 model, 429, 5xx/529 busy, connection).
- **UI `AskSheet.tsx`** ("Ask Claude", family `Sheet`, side): first use asks for the key (password field, model,
  plain privacy/cost sentence, Claude Console link); then a prompt (16 px, ⌘/Ctrl+Enter), three example chips,
  Ask / Writing… + **Stop** (discards the run), "Key and model" (model, Remove key). Write toolbar **Ask**; empty state
  **Ask Claude to write it** (blank guitar tab, then the sheet). WritePlace `askClaude`: a run that changed something
  = ONE commit + toast "Claude: <reply>" with Undo (if it stopped early, the changes so far are kept and the toast
  says why); a run that changed nothing shows its reply or the problem inside the sheet.
- **Toast fix (all places):** `.status-line .btn-quiet` used `var(--text)` on the `var(--text)` toast — the Undo
  button was invisible in Write's and Library's toasts. Buttons in a toast now inherit its colour (underlined Undo).
- Checked in Chromium (vite preview, API answered by a Playwright route) at 390 / 820 / 1366: wrong key refused,
  key saved, example → Ask → 2 requests (tool_use write_chords + set_tempo, then end_turn) → sheet closes, 4 bars
  drawn with section + repeat at 90 BPM, toast with visible Undo → Undo → blank; a 401 shows inside the sheet; Remove
  key clears storage; request carries model, 13 strict tools, the browser-access header, fallback beta; no overflow,
  no console errors. **Not yet:** a run with a real key (owner), device check (iPhone/iPad Safari keyboard in the
  sheet). Seen: AlphaTab draws a chord name and a section name at bar 1 on top of each other (also with Type chords).
