# CLAUDE.md — chord-sheet-maker

Last updated: 2026-12-31 (family contract 1.3.0: live stores + `band-notes.js`, last section; before that 2026-12-29: family contract 1.2.0: short paths on bandmaverickpro.com, see `docs/HANDOFF-CONTRACT.md` → "Two addresses"; never write another app's path by hand, use `channelUrl`; before that 2026-12-28: Save to Band Maverick Pro; family contract 1.1.0 + the shared inbox back to Band Maverick Pro; startup: the big libraries load on demand, first page 1.6 MB → 150 KB; before that 2026-12-25: Practice audio rebuilt for sound quality: rendered ahead in a worker, the file itself at normal speed, exact pitch, limiter, waveform loops, speed trainer; before that 2026-12-23: Find free music in Practice audio, Practice audio in Chart; before that 2026-12-21: typed family contract `src/family/familyContract.ts`, vendored into Band Maverick Pro — the family hub; before that 2026-12-13: Read a page in TTP Scan — `ttp:decode:v1` intent "scan"; W6 part 2 recorded audio → tab: Basic Pitch in a worker; W6 part 1 live mic; W5 Type chords + Ask)

---

## 🎸 The Chord Sheet Maker Pro App Family

These three repositories are **one product family** — a music-chart pipeline that
shares a common GitHub Pages origin (`quantumq1981.github.io`), a versioned
same-origin `localStorage` handoff contract, and **CSMPN** as its lingua franca.
The family is **recognize → write → finish** (was "normalize" until 2026-12-02):

| Repo | Role in the family | Stage |
|------|--------------------|-------|
| **Tab-Translator-Pro** | Recognition front-end — decodes tab / PDF / Guitar Pro (3–8 / GPX) / Power Tab / MusicXML into chord charts; exports CSMPN, CSML, ChordPro, ABC, MusicXML. | **Recognize** |
| **chord-sheet-maker** | The family's **score & tab editor** (since 2026-12-02; was the converter workbench) — opens MusicXML / MXL / Guitar Pro / Power Tab / ChordPro, draws notation + tab with AlphaTab, plays it, edits tab by hand (Write: cursor, fret keypad, lengths, bars, undo), shares Guitar Pro / MIDI / MusicXML / AlphaTex / ChordPro / CSMPN; Write extras and MIDI input next. | **Write** |
| **chord-sheet-maker-pro** | The finishing app — fake-book layout, Slash-Rhythm View, audio playback, print/PDF, setlists; native CSMPN + ChordSlashML authoring. The stage. | **Finish** |

**Shared rails:**
- **CSMPN** (Chord Sheet Maker Pro Notation) is the canonical interchange text; ChordPro / MusicXML / CSML ride alongside.
- **Same-origin localStorage handoff** — forward `csm:handoff:v1` (→ Pro, `?import=handoff`, optional `parts[]`), reverse `ttp:decode:v1` (→ Tab Translator, `?import=decode`, optional `intent: "link"` = open the score ready to link a recording) lyrics `csm:lyrics:v1` (→ Pro Perform Lyrics, `?import=lyrics`) and edit `csm:edit:v1` (→ this repo's Write, `?import=edit`). CSMPN may carry a `Tempo Map:` header. Versioned; any same-origin sender interoperable. Canonical spec: `docs/HANDOFF-CONTRACT.md` (lives in this repo).
- All three are **client-side, iOS-Safari-first, zero-server** static web apps on GitHub Pages.
- **Shared design rules — `docs/FAMILY-DESIGN.md`** (the same file in all three repos; change all three together). One name per thing (Open · Chart · Listen/Write/Perform · Library, Share, Chart settings, chord sheet, toasts), two themes with one brand orange (Desk `#b8350f` / Stage `#ff6b35`), Share-sheet order, the cross-repo order of work and a checklist for every UI change. Family design canvas: https://claude.ai/artifact/V6cspD2hdxLg4nRr7UEy3Q (private). **Before any UI work in this repo, read it and check the change against the other two apps.**

**This repo is the family's score & tab editor (the "write" stage).** Design canvas:
https://claude.ai/artifact/UeA7ksxMqGLf4sEYtdbAAs (private). Plan: W1 shell ✅, W2a Write ✅, W2b Write extras (part 1 ✅ voice 2, techniques, chord names; part 2 ✅ bar marks, tuning, capo; part 3 ✅ bends, slides, grace notes), W3 MIDI in (part 1 ✅ MIDI file import, Web MIDI step entry; part 2 ✅ live take; part 3 ✅ `csm:edit:v1` Edit in Chord Sheet Maker from TTP and Pro; follow-up ✅ MIDI part + tuning picker), W4 Library ✅ (songs + setlists), **W5 fast entry** (part 1 ✅ Type chords; part 2 ✅ Ask — an AI agent with the user's own
Claude key), **W6 audio in** (part 1 ✅ live mic into the take; part 2 ✅ recorded files) — design `docs/superpowers/specs/2026-12-13-w5-fast-entry-design.md`
(`docs/FAMILY-DESIGN.md` §5, W4 row added in all three repos 2026-12-12). **Session handoff (state, gotchas, open items, how to verify):
`docs/SESSION-HANDOFF-AND-INTEGRATION.md` → "Start here".**

## ▶ Family contract + Band Maverick Pro as the hub (2026-12-21) — read first for any hand-off work

- **Band Maverick Pro** (`quantumq1981/Setlist-Generator-v3.0.1-bandmgtpro`, same origin) is now the family's **hub**
  (owner decision): it owns songs, setlists and gigs; this app and TTP / Pro own artifacts. Phases: 0 typed
  contract ✅, 1 hub → apps ✅ (Band Maverick Pro only; uses this repo's `csm:edit:v1` receiver unchanged), 2 apps →
  hub (`blhq:inbox:v1`), 3 setlist push, 4–5 storage + family backup. Plan + spec: `docs/HANDOFF-CONTRACT.md`
  ("The typed contract", "Hub reference", "Reserved — blhq:inbox:v1").
- **`src/family/familyContract.ts` is the single source of truth** for every hand-off channel (keys, paths,
  envelope types, readers that never throw, builders with the 4.5 M-character budget, `HubRef`,
  `csmpnHeader`). Pure: no imports, no DOM. Tests `src/family/__tests__/familyContract.test.ts` (56, incl.
  this repo's shipped `parseEditEnvelope` / `buildScanEnvelope` against it); golden fixtures
  `src/family/fixtures/`. 5 mutations of the safety rules, all caught. Builders stamp `v`/`source`/`createdAt`/`hub`
  AFTER the input fields, so rebuilding a received envelope never keeps the old sender (Codex P2 on #276).
- **Vendoring:** `node scripts/build-family-contract.mjs` → `src/family/vendor/family-contract.js` (UMD,
  sha-stamped; the suite fails when stale). Copy it byte-for-byte (+ fixtures) into other repos — never edit a
  copy. Vendored in Band Maverick Pro so far; TTP and Pro get it in Phase 2, when they first send to the hub.
- **1.1.0 (2026-12-28): the shared inbox.** Work going BACK to Band Maverick Pro travels in one IndexedDB database all four apps open
  (`family-inbox`), not in localStorage: `src/family/familyInbox.ts` — `sendToHub` (saves the envelope with the files' bytes beside it, then
  asks over a BroadcastChannel whether a hub tab is open, because two hub tabs lock each other), `readInbox` (names damaged records, forgets
  them after 30 days), `answerAsHub`. Pure but for `idbInboxBackend` / `openTalk`; tests `familyInbox.test.ts`. Artifacts may name a `file`; new format `svg`.
  `node scripts/build-family-contract.mjs` writes **both** vendored files; vendor and load both, the contract first.
- This app's own senders and `editHandoff.ts` / `scanHandoff.ts` read and build through the contract now (the paths and keys live only there). A
  received `hub` is on the parsed envelope.
- **Save to Band Maverick Pro (2026-12-28):** the second row of Share (`shareModel.ts` `hub`; `ShareSheet` draws every row of the main group, only Pro
  filled). `saveToHub` in App sends ONE file through the shared inbox, the one that loses nothing and that Stage Mode draws as it is:
  a chord chart as ChordPro, a MusicXML score as the MusicXML on screen (transposed), Guitar Pro / Write work as `.gp`. A transposed Guitar Pro
  VIEW isn't in the file (as in the .gp download); the row says "Saved in its written key".
  - `src/shell/hubSave.ts` (pure): song details from the score. **AlphaTab's titles hold no-break spaces and its tempo is 120 when a MusicXML
    file names none**: titles are normalised, the tempo is read from the file, and C major without a signature is left out (it says nothing).
  - **Which song:** the `hub` reference stays with the piece of work, never with a file name. `nextHubRef` is set by whoever loads a song's file and
    taken once by `loadFile` (every other way of filling Chart clears `chartHub`); `SongRecord.hub` keeps it in the Library (edits, rename,
    copy, backup); new Write work carries it through `seedSong`. It rides along to Pro and Tab Translator Pro too.
  - Tests: `hubSave.test.ts`, the store and share tests. Round trip in the browser: Band Maverick Pro `tools/ui-audit/hub-e2e.js`.

## ▶ Startup: the big libraries load on demand (2026-12-28) — read before adding an import to App.tsx

Before: the Open screen waited for OSMD, AlphaTab, VexFlow 5 and jsPDF — **1,601 KB gzipped, ready after 1.17 s at 4× CPU
slowdown; now 150 KB, 0.41 s**.
- **`src/shell/lazyLibs.ts`** has every loader (`loadScoreIo`, `loadOsmd`, `loadPdfTools`, `loadChartPdfTools`); the views
  (AlphaTab, VexFlow tab, Write, Stage Mode) are `React.lazy` in App inside **`LazyView`** (a line while loading; a sentence and Reload
  when the download fails). Score reading/writing (MIDI, .gp, AlphaTex, Edit, `csm:edit:v1`) goes through
  **`src/services/scoreIo.ts`** — App must `await loadScoreIo()`, never import `scoreExport` / `toAlphaTex` / `editSeed` itself.
- **Two guards:** `src/__tests__/startupGraph.test.ts` walks the static imports from `main.tsx` and names the chain that brings a big
  library in; the `startup-budget` plugin in `vite.config.ts` fails the build over 300 KB. Don't give jsPDF a `manualChunks` name:
  Vite's preload helper lands in that chunk and the first page has to load all of it.
- **iPhone downloads:** opening the Share sheet fetches what its rows need, so a row still saves on its own tap.
- **`useOsmd`** makes one OSMD instance per container and draws only while the chart is on screen. Fixed with it: notation came back
  blank after the Tab view or a chord chart, and vanished when the phone was rotated on another place.
- `editHandoff.ts` only reads the envelope now; `editSeed.ts` turns it into a score. Removed: 12 Guitar Pro tabs from `public/` (they were
  served live; the only one without a copy in `tests/fixtures/songs/` moved there), unused fonts and sound font, write-only state in App.
- CI runs on pull requests; `deploy.yml` tests and builds again after the merge (not both on main).

## ▶ Phase W1 — the family shell (2026-12-02) — read first for UI work

- **Places** `src/shell/places.ts`: Open · Chart · Write (W2a); Library (later) is added to `BUILT_PLACES`
  when they exist — never a placeholder screen. Place is a view over `appMode` (`empty` → Open); Open keeps the
  chart mounted (`.chart-place[hidden]`), so OSMD/AlphaTab aren't redrawn. Bottom bar < 1024 px, left rail ≥ 1024 px.
- **Share** `src/shell/shareModel.ts` (pure, tested) → `ShareSheet.tsx`; `runShare(id)` in App binds row ids to the
  existing handlers. A row that can't work for the loaded file is left out. **A new export = a row id in
  `shareModel.ts` (group + availability) + a `case` in `runShare`.** The old ~25 side-panel export buttons are gone.
- **Chart settings** `settingsModel.ts` → the `<Sheet>` in App (Layout · Instrument · Print and PDF · folded Chord
  text export · Sharps and flats · folded About this file). The toolbar spelling drives the text exports too
  (`chordProUi.enharmonicStyle` follows `transposeEnharmonic`).
- **Score exports** `src/services/scoreExport.ts` (pure, tested in Node): MIDI (format 1), Guitar Pro 7/8 (.gp),
  AlphaTex — all AlphaTab 1.8 exporters. Source = the live `api.score` in the AlphaTab view, else parsed from the GP
  bytes or the (transposed) MusicXML. Only real MusicXML counts (`diagnostics.isMusicXml`).
- **Playback**: AlphaTab's player, switched on at the first ▶ (`alphaTabSettings.enablePlayer`, sound font
  `public/soundfont/sonivox.sf3`); `onAlphaTabApiReady` wires play/pause/position.
- **Worker fix (found here):** AlphaTab's bundled entry loads its worker and audio worklet from
  `new URL('./alphaTab.worker.mjs', import.meta.url)` — i.e. `dist/assets/`. Nothing was there, so the request got
  `index.html`: every render waited the 20 s timeout and fell back to the main thread, and the player could never
  start. `vite.config.ts` `writeBundle` now copies `alphaTab.{core,worker,worklet}.mjs` into `dist/assets/`.
  First render in headless Chromium: 20 s+ → ~0.6–1 s.
- **Family look:** system font (`--ui-font`, Inter gone), violet accent retired (brand tint), stroke-SVG icons
  `src/shell/icons.ts` (verbatim copy of Pro's `icons.js` PATHS — change both), 44 px targets under `pointer: coarse`.
- Checked in Chromium at 390 / 820 / 1366 px (no overflow; Share → MIDI / .gp / ChordPro / AlphaTex / MusicXML
  downloads; Play advances). **Device check pending:** iPhone/iPad Safari playback (audio unlock), print from Share.

---

## ▶ Phase W2a — the Write place (2026-12-02) — read first for editing work

Hand editing of tab, built as **our own model rendered through AlphaTex** (AlphaTab has no editor):
- **Pure core in `src/write/`** (headless, vitest): `model.ts` (EditScore/Track/Bar/Beat/Note; **string 0 = lowest**,
  tuning MIDI low → high; time in ticks, 960 per quarter; `fx` carries simple techniques, `chord` the chord name),
  `ops.ts` (every op `(score, cursor, …) → { score, cursor, error? }`, never mutates, shares untouched bars; an op
  that can't be done returns the SAME score + an error), `history.ts` (snapshot undo/redo, 200), `templates.ts`,
  `fromAlphaTab.ts` (any AlphaTab Score → model; what it can't hold is COUNTED in `dropped`, shown as a toast),
  `toAlphaTex.ts` (model → AlphaTex → Score / GP7 bytes), `view.ts` (string buttons, tap → string, persistence).
- **Bar-sum rule:** no op makes a bar longer than its meter. Shortening puts rests straight after the beat; lengthening
  uses the following rests and is refused when a note is in the way; insert beat takes room from the bar's end.
- **AlphaTab conventions (measured):** Note.string 1 = LOWEST string; staff.tuning is HIGH → low; AlphaTex string 1 =
  HIGHEST. Dead notes keep their fret as `fret.str{x}` (a bare `x.str` loses it). A tuplet with num = den (GP's 4:4)
  is no tuplet; others are `{tu n}` or `{tu (n d)}`. `\hideDynamics` is written (the model has no dynamics).
  A tied note's fret is rewritten by AlphaTab from its origin.
- **Round trip:** every GP3/4/5/GP/GPX in `tests/fixtures/songs/` → model → AlphaTex → AlphaTab → model: 63,494 beats, 1 differs (a tie
  with nothing to tie to), and the second trip is exact (tested). Bends, slides, grace notes and string-less tracks
  are not editable yet and are reported, never silently dropped (second voices are carried since W2b part 1).
- **UI `WritePlace.tsx`:** Write is in `BUILT_PLACES`; `currentPlace(appMode, choice)` (Write and Open work with no
  file). The score goes to the shared `AlphaTabRenderer` as **GP7 bytes** (`fileBytes`, the proven worker path) with
  `includeNoteBounds`; the cursor is an overlay from `api.boundsLookup` (placed again on `postRenderFinished`, when
  a worker render's bounds arrive). Tap = `getBeatAtPos` / `getNoteAtPos`. Keypad: strings (high → low), 0–9 with a
  600 ms two-digit window, lengths, dot, rest, insert/delete beat and bar; keyboard: digits, arrows, Backspace, r, .,
  +/−, ⌘Z / ⇧⌘Z. Docked at the bottom under 1024 px. Work persists in `localStorage["csm:write:v1"]`.
- **Ways in/out:** Chart toolbar **Edit** (`editChart` in App → `fromAlphaTab(scoreForExport())` → seed); Write's empty
  state / New menu (templates); **Done** loads the edited score into Chart as `<title>.gp` (`loadFile`), so every
  Share row works on edited scores. A new seed or New keeps the old work behind the toast's Undo.
- `shell/audioSession.ts` (counted claim/release of the iOS "playback" session) is used by App's player and Write's.
- Checked in Chromium at 390 / 820 / 1366 px (Peg: Edit → type 7 → undo → tap → insert bar → Done → Share .gp; blank
  bass tab → play from cursor → reload keeps the work). Re-render after an edit ≈ 0.4 s on Peg. **iPhone checked
  2026-12-02** (iOS 26.4 simulator, Safari): tap → cursor, docked keypad, keyboard only for the title — all pass; a
  score tap now blurs the title (iOS kept the keyboard up). iPad only in emulated Chromium so far; audio and print
  still need a real device (see the handoff doc, Open items 1).
- **W2b decisions (owner, 2026-12-02):** second voices stay **read-only**, but are carried through unchanged rather
  than dropped. Chord symbols use the **family chord grammar** — see the section below.
- The corpus round-trip test has a 60 s budget (it runs ~5 s on CI runners and tripped vitest's 5 s default).

## ▶ Phase W2b part 1 — voice 2, techniques, chord names (2026-12-12)

- **Voice 2 carried, read-only:** `EditBar.voice2?` (only when that voice SOUNDS in the bar — a bar of its rests is
  not kept, it would be drawn for nothing). `fromAlphaTab` reads voice 1 and 2 with one `readVoice`; voices 3+ are
  still counted in `dropped.voiceNotes`. `toAlphaTex` writes a track that has one as two `\voice` blocks (a bar
  without voice 2 is an empty `|`, read back as an `isEmpty` beat and skipped); tracks without one write exactly the
  AlphaTex they did before. No op touches it — every op spreads `...bar` — and Delete bar removes it with the bar.
  Corpus: 452 voice-2 beats (377 notes) that Edit → Done used to lose now round-trip with 0 differences.
- **Techniques:** `toggleTechnique(score, cursor, t)` on the note on the cursor's string; `fx` is always in
  `FX_ORDER` (`h v pm lr g ac hac st nh`, the order `noteFx` reads) so a round trip stays a fixed point; `ac`/`hac`
  exclude each other (`nextAccent` steps none → accent → heavy). `toggleDead` for `x`. No note there → refused.
  AlphaTab drops `h` on a note with no following note on that string (a hammer-on needs a destination).
- **Chord names:** `setChord(score, cursor, text)` reads with `parseChordName` and stores `formatChordName`
  (`am7`→`Am7`, `C^`→`Cmaj7`, `NC`→`N.C.`); unreadable → refused with the reason; empty → removed. A file's own
  spelling is kept as written. Chord names now live on **rests** too (124 in the corpus were dropped before),
  including a full-bar rest (its name goes on the first of the expanded rests).
- **UI:** technique keys (H/P, Vib, P.M., L.R., Harm, ghost, accent, Stacc, X; disabled with no note on the string)
  and a Chord field under the keypad; under 1024 px the pad switches **Notes · Techniques** (tabs) so the docked pad
  doesn't grow. Keys: `h`, `v`, `x`, `c` (chord field). Phone grid is `minmax(0, 1fr)` — a plain `1fr` let the
  chord form's min-content push the page wider than 390 px.
- Tests: `src/write/__tests__/writeExtras.test.ts`; the corpus round trip now counts voice-2 beats too. Every new
  rule was mutation-checked (7 mutations, all caught).

## ▶ Phase W2b part 2 — bar marks, tuning, capo (2026-12-12)

- **Bar marks on `EditBar`** (`model.ts` `BAR_MARK_KEYS`): `key?: {fifths, minor?}` (absent = C major, held on every
  bar like `timeSig`), `repeatStart?`, `repeatEnd?` (times played), `endings?: number[]`, `section?: {marker, text}`,
  `tempo?` (a change at the bar's start; bar 1's tempo is `score.tempo`). They are AlphaTab **master-bar** data, so
  every track's bar at an index holds the same values: every op in `barOps.ts` sets them on all tracks, and
  `toAlphaTex` writes them **only on the first track's line** (`\ts` stays on every line as before).
- **AlphaTex (measured, AlphaTab 1.8):** `\ro`, `\rc n`, `\ae (1 2)` (bitmask in the model), `\section "Verse"` or
  `\section ("A" "Verse")` (with a rehearsal letter), `\tempo n` in a bar line. **Keys:** majors as written (`\ks Bb`,
  `\ks F#`), minors only as `<root>minor` (`\ks f#minor`): `\ks Am` is a parse error and `\ks (E minor)` silently
  reads **E major**. All 30 names are checked in a test.
- **Ops (`barOps.ts`):** `setMeter` and `setKey` run from the cursor's bar to the next change. `setMeter` refits each
  voice: trailing plain rests go while the bar is too long, a note or a chord name in the way refuses (naming the bar,
  voice 2 too), then exact rests fill it. `toggleRepeatStart`, `setRepeatEnd` (0 removes), `toggleEnding`,
  `setSection` (keeps a file's rehearsal letter), `setTempo` (bar 1 = score tempo; `null` removes a change),
  `setTuning` (same string count; frets stay, so pitches move), `setCapo`. Presets: `templates.ts` `TUNINGS` /
  `tuningsFor`. **Insert bar now carries the key in force** (it used to make a C-major bar = a spurious key change).
- **Tempo changes inside a bar** can't be held (one per bar, at its start): counted in `dropped.tempoChanges` and
  named in the toast. Before this they were lost silently. Corpus: 2 bar-start changes kept, 23 mid-bar reported.
- Corpus round trip: every key (1,027 bars), repeat (13 starts, 14 ends), ending (8) and section (75) in all 28 files
  survives exactly (`barOps.test.ts`). 8 mutations of the new rules, all caught.
- **UI `BarSheet.tsx`:** the **Bar and track** sheet (settings icon in the Write toolbar; family `Sheet`, side
  placement): section, meter, key, tempo, repeat start / end ×n, endings 1–4, tuning, capo. Refusals show **inside
  the sheet** (on a phone it covers the toast). Each field's draft resets only from its own value. Keys pressed with
  focus in an open dialog don't reach the keypad shortcuts.

## ▶ Phase W2b part 3 — bends, slides, grace notes (2026-12-12)

- **Model:** `EditNote.bend?: {kind, points: {at, q}[]}` (kind = AlphaTab's 8 bend types, `at` 0–60, `q` quarter
  tones), `slide?` (`SLIDE_OUTS` ss sl sou sod psd psu), `slideIn?` (sib sia); `EditBeat.graces?: GraceBeat[]` — the
  grace beats **before** that beat (`onBeat` for GP's on-beat type). Invariant: **a rest never holds graces**;
  `isPadding(b)` (rest, no chord, no graces) is the one predicate every op uses to decide what time it may take.
- **Read (`fromAlphaTab`):** graces attach to the next main beat; a bend-grace, graces before a rest/full-bar rest
  or trailing at a bar's end are dropped and counted in `dropped.graces` (own line in the toast). Harmonics (type > 1), trills, tremolo, whammy and fades are
  counted under "other effects". Tempo: the **last** automation at a bar's start wins; only `ratioPosition > 0`
  counts as a change inside a bar.
- **Write (`toAlphaTex`):** `{sib|sia}`, `{ss…}`, `{be kind (at q …)}`; graces as `{gr}` / `{gr ob}` beats before
  their beat. **`editToGpBytes` exports `gpForm(score)`**: GP7 holds at most 4 bend points with one shared middle
  value, so `bend.ts` `gpBendPoints` reduces a curve (flat runs, flat tail, then origin → peak → plateau end →
  destination). Preset curves are GP7-exact. Corpora (ours 28 + TTP 78 files): every bend keeps its peak, every
  slide/slide-in/grace survives, and a second GP7 trip is a fixed point.
- **Ops:** `setBend(preset|null)`, `setSlide`, `setSlideIn`, `setGrace(fret)` (one 1/8 grace before the beat, on
  the cursor's string; refused on a rest or when the file put 2+ graces there), `clearGrace` (that string
  only — what an empty Grace field does), `clearGraces` (Remove). `makeRest` and
  clearing a beat's last note drop its graces.
- **View:** AlphaTab draws graces as beats, so `view.ts` maps indices both ways (`alphaTabBeatIndex`,
  `modelBeatIndex`), counting graces in the **drawn** voice (`drawnGraceRuns`) — the render lags an edit. Voice-2
  taps go by `displayStart` (notated; `playbackStart` shifts graces) via `beatAtTick` — this also fixed a voice-2 tap
  using voice 2's own index. Play from the cursor starts at the first grace leading into the beat.
- **UI:** Techniques pad gains Bend / Slide / Slide in selects (stacked one per row ≥ 1024 px, three across below)
  and a Grace field (numeric). The where-line names bend, slides and graces.
  **Grace and Chord commit on blur** (iOS's number pad has no return key and Safari's ✓ only blurs; checked on
  the iPhone simulator 2026-12-12): unchanged text is a no-op (`setGrace` same fret → same score, no undo step),
  Escape cancels via `cancelBlurRef`.
- Tests: `src/write/__tests__/bendSlideGrace.test.ts` (28, corpus GP7 trip ~21 s, 120 s budget). 18 mutations, all
  caught. `code-review` (high) before the PR found 7 issues — all fixed. Precedent checked: Tab-Translator-Pro stores one bend size and tags for slides/graces — lossy, not adopted.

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

## ▶ Phase W6 part 1 — live mic into the take (2026-12-13)

Why: a live take needed Web MIDI, and **Safari has none** — on iPhone/iPad nothing could be played in. Now anyone can
play, hum or sing **single notes** into the mic with the existing count-in; Stop writes them through the SAME
`recordTake` (grid, one voice, fingering, ties, report toast). The audio code only produces `TakeEvent`s.
- **Pure core `src/audio/`** (`mic.test.ts` 31 tests + `shell/__tests__/audioSession.test.ts` 3; 14 mutations, all caught):
  - `fft.ts` radix-2 complex FFT (power-of-two sizes, else a sentence).
  - `pitch.ts` — YIN with an FFT cross-correlation difference function ("fast YIN", ~0.4 ms a 2048 frame, ~0.9 ms
    a 4096), cumulative-mean normalisation, threshold 0.15, parabolic interpolation. `pitchRange(tuning, capo, sr)`:
    open strings + capo − 1 … top string fret 24 + 1; frame = two periods of the lowest note, power of two 1024–4096
    (guitar 2048, bass 4096 at 48 kHz); `HOP` 512. Within 0.03 cents on steady tones E1…E6.
  - `framer.ts` — overlapping frames with exact context frame indices; a block that doesn't follow on starts afresh.
  - `noteTracker.ts` — monophonic state machine (rules in its header): adaptive gate (≥ −54 dBFS), attack = +6 dB,
    **confirmed** 4 frames later (level still ≥ 1.5× pre-attack) **and** a stable pitch (3 frames, clarity ≥ 0.8,
    within 0.6 st) from frames past `settle` — so a click or knock is never a note and a re-pluck is two notes; legato
    change ≥ 0.75 st without an attack (never an octave jump: YIN's octave error); release = 2 frames under the gate or
    24 dB under the peak; notes < 50 ms dropped (the note-on is sent only once it has lasted that long). Times are when
    the note STARTED (the attack frame), not when it was recognised.
  - `analyser.ts` — blocks → framer → level (over one period of the lowest note; a hop is shorter than a bass period and
    its rms swings with the phase) + pitch → tracker. `toMs(frame)` injected, so the whole path is headless; the e2e test
    goes synthesised plucks → events → `recordTake` → `4:64 4:65 4:67 4:69`, onsets within 15 ms.
- **Browser `micInput.ts`**: `hasMicrophone()`, `connectMicrophone({tuning, capo, onEvent})` — getUserMedia with echo
  cancellation / noise suppression / auto gain **off**, AudioWorklet tap (Blob URL module, 1024-sample blocks +
  `currentFrame`; ScriptProcessor fallback), capture-side time mapping (performance.now() − currentTime, smallest seen,
  minus the track's reported `latency`), `micErrorSentence`. **`audioSession.ts`**: counted `claimRecord`/`releaseRecord`
  — `play-and-record` wins over `playback` while held (iOS: playback would keep the mic out).
- **`metronome.ts`**: optional `ctx` (the mic's — one clock; not closed on stop, so queued clicks are stopped) and
  `sound: 'noise'` (unpitched ticks: the beeps are A6/D6, on a guitar's neck); `outputOffsetMs`, `newAudioContext`.
- **UI (Write)**: toolbar **Microphone** toggle (wherever getUserMedia exists); a line with a level meter and "hearing A3";
  the Live take group shows with the MIDI keyboard **or** the mic; Stop flushes a sounding note; the mic follows the
  cursor track's tuning + capo; leaving Write stops it. No step entry from the mic.
- Checked in Chromium (vite preview) at 390 / 820 / 1366 with a fake getUserMedia (OscillatorNodes scheduled from
  `data-take-start`): "hearing E4" during the take, toast "Recorded 4 notes into 1 bar.", bar `4:64 4:65 4:67 4:69`;
  permission refused → the sentence; no overflow, no console errors. **Device check pending** (iPhone/iPad Safari:
  permission, play-and-record session, real-guitar latency vs the click). **Not yet:** chords from the mic (R1 reads
  recorded files polyphonically), a latency calibration control.

## ▶ Phase W6 part 2 — a recording opened as tab (2026-12-13)

Why: the mic reads single notes live; a recording (a riff, a strummed song, one instrument) should open as tab too,
chords included, still with no server. Open accepts MP3 / WAV / M4A (whatever the browser's decoder reads).
- **Model:** `@spotify/basic-pitch` 1.0.1 (Apache-2.0; tfjs 3.21). The model (917 kB) is copied unchanged into
  `public/models/basic-pitch/` with its LICENSE; a test pins it to the package's bytes. It runs in a **module worker**
  (`src/audio/transcribeWorker.ts`, `vite.config.ts` `worker: { format: 'es' }`): chunk 1.04 MB (264 kB gz), loaded
  only when a recording is opened; the main chunk grew ~15 kB. **Keep TensorFlow out of the page:** anything the page
  imports must not import `basicPitch.ts` (`BP_SAMPLE_RATE` lives in `transcribeProtocol.ts` for that reason; importing
  it from basicPitch put 900 kB of tfjs in the main chunk). **tfjs 3.21 bug:** WebGL fence polling reads `!window`,
  which throws in a worker; the worker defines `window = undefined` first (typeof checks still see none). WebGL backend,
  CPU fallback; headless Chromium (software GL) takes ~25 s for a 4 s clip.
- **Pure core `src/audio/`** (`recorded.test.ts`, 17 tests incl. the real model in Node on Karplus–Strong plucks
  (`__tests__/pluck.ts`, `bpModel.ts`): melody exact within 30 ms, strums named C G Am F, tempo 120; 20 mutations caught,
  2 dead branches removed):
  - `basicPitch.ts` `runBasicPitch` (onset 0.5, frame 0.3, min 7 frames ≈ 81 ms) → `HeardNote {start,end,midi,amp}` (s).
  - `notesFromAudio.ts` `cleanNotes`: out of the track's range (open strings + capo … top string fret 24), faint
    (< 0.5 × the 90th-percentile loudness), overtones (+12/19/24 over a note starting within 60 ms, ≤ 0.7× as loud).
    `audioToEditScore(heard, {title,bpm,ts,tuning,capo,mode,pattern})`: the first note is bar 1 beat 1. **notes** = a take
    through `liveTake.recordTake` (same grid, voice, fingering, ties, report as MIDI / live take) + chord names via
    `ops.setChord` at each bar / half bar where the chord changes (a half with no beat starting on it gets none);
    **chords** = a `Progression` (new chord / hold / N.C. before the first) → `progression.writeProgression` in a pattern.
    Halves only in meters with an even numerator (`splitsInHalf`). `audioSummary` names only out-of-range notes
    (overtones and faint guesses are the model's noise). `MAX_AUDIO_SECONDS` 300 (longer: the start, said in the sheet); at most 256 bars (`MAX_TAKE_BARS`): notes after them are counted in `pastEnd` and named in the toast (Codex P2 on #273).
  - `tempoGuess.ts`: onsets (starts within 40 ms merged, weighted by loudness) → 10 ms envelope → autocorrelation over
    40–240 BPM × a log-normal preference around 110, then a least-squares fit of the onsets near the beats (fixes 118 → 120).
  - `chordsFromNotes.ts`: pitch-class profile (time inside × loudness; ≥ half the strongest counts 1, < 0.1 dropped),
    9 qualities, missing tone −0.6, root in the bass +0.5, a seventh needs its seventh ≥ 0.5, min score 2, slash chords,
    family spelling (Bb C# Eb F# Ab).
- **Browser:** `audioFile.ts` `decodeToMono` (OfflineAudioContext at 22 050 Hz; channels averaged), `transcribe` (worker,
  AbortSignal, progress); `sniffFormat` → `{format:'audio'}` (RIFF/WAVE, ID3, MPEG/ADTS sync but not a UTF-16 BOM, ftyp,
  OggS, fLaC, AIFF, CAF, WebM, or the extension). **`write/AudioImportSheet.tsx`** ("Open a recording as tab", side
  sheet): progress while listening (Cancel stops the worker), then "Heard N notes (range) in m:ss", Write: Notes and
  chord names / Chords only (+ Play chords as, remembered with Type chords' `csm:chords-pattern:v1`), Tempo (guessed,
  editable), Meter, Tuning, Capo. App `openAudio` → Write seed (a new Library song) with the summary toast + Undo.
- Checked in Chromium (vite preview) at 390 / 820 / 1366 with generated WAVs: melody → "Read 8 notes into 2 bars", tab
  0 1 3 5 | 7 8 10 12 at 120; chords only → C G Am F; Cancel mid-listen; a broken .mp3 → the sentence; no overflow, no
  console errors. **Device check pending:** iPhone/iPad Safari (decoding M4A/MP3 from Files, WebGL in a worker via
  OffscreenCanvas or the CPU fallback's speed, memory on a 5-minute recording). **Not yet:** a pickup before bar 1, tempo
  changes, more than one instrument (full mixes stay Tab Translator Pro's).

## ▶ Practice audio — a recording beside the chart (2026-12-23, engine rebuilt 2026-12-25)

Headphones button in the Chart toolbar → `components/PracticeAudioPanel.tsx`, a non-modal section above the score (a
sheet would cover it). Speed 25–150 % in 1 % steps, pitch ±12 st and ±50 cents, waveform (`components/Waveform.tsx`: tap
to seek, drag across to loop, drag / nudge / arrow keys on A and B, Zoom to loop), pause between repeats, speed trainer,
volume. The settings fold; folding keeps playing. The recording is not kept across reloads or in the Library.

**Why it was rebuilt** (the owner: "static and low-quality, whatever I upload"). Measured on the shipped code, headless and in
Chromium; do not re-derive:
- The npm package's own AudioWorklet **re-seeks its input on every 128-sample callback** → phases scrambled even at 1.0x: −1.4 dB
  signal-to-error against the file; the same WASM streamed straight through is 131 dB. Never use that worklet again.
- Scrambled phases bring back the peaks a master was limited to: **3–5 dB over full scale**, flattened by the browser, up to
  85 clips/s (−31 dB distortion; the file itself −62) on 5 of 6 finished masters. That was the static. Any stretch does it → limiter.
- The engine's own **pitch shifter is up to 31 cents out** (guitar low E, +1…+2.5 st); its time stretch is exact.
- It ran a whole spectral block inside one audio callback on a minimum-latency context. Not shown to drop out here; gone anyway.
- **Tried, not kept:** other block sizes / overlaps (no clear win over the library's 120 / 30 ms), and a harmonic / percussive split with
  onset-locked timing (attacks ~0.5 dB better, spectrum 1–5 dB worse, 8× the CPU). Rubber Band is GPL.

**How it works now** — `src/audio/practice/` (pure except the last three; tests run the real WASM in Node):
- `timeline.ts` which moment of the recording sounds when (loops on whole samples, rests, trainer: speed changes exactly on the loop
  point) · `sourceReader.ts` loop joined by a 10 ms crossfade · `stretchVoice.ts` pitch = stretch × `resampler.ts` (exact to 0.1 cent) ·
  `limiter.ts` look-ahead, transparent below −1 dBFS · `streamRenderer.ts` normal speed and pitch = **the file's own samples** ×
  one gain (peak at most −3 dBFS; loud records play ~3–4 dB lower, the same at every speed).
- `practiceWorker.ts` renders up to 3 s ahead → the page passes it on → `playerWorklet.ts` only copies (`playQueue.ts`: takes over on the
  exact sample, catches up when late, crossfade bent so that two peaks never pass −1 dBFS). `practicePlayer.ts` is the controller: **every change of speed / pitch / loop starts a new stream 80 ms ahead**.
- `createPracticePlayer.ts` browser glue: worker at load, `addModule` only after `resume()` in the tap (the order that worked on the
  owner's iPhone). Context `latencyHint: 'playback'`; the position subtracts `outputLatency`, so Set A lands on what a
  Bluetooth speaker is playing.
- WASM: `src/audio/vendor/` — `node scripts/build-stretch-core.mjs` cuts the module out of the published file (SHA-256 pinned).
  `_reset()` keeps old state: reset = `_presetDefault`.
- **Measured after:** Chromium's output vs the file at 100 %: **123 dB**; no clips on the 6 masters at any setting; limiter active ≤ 8 % of
  the time, ≤ 2.1 dB; 26–50× real time; no gap with the page frozen for 2 s. Tests `practice/__tests__` (51; mutations caught). **Test changes off the 128-sample grid:**
  at 48 kHz the 80 ms lead is whole callbacks, which hid a misaligned changeover (Codex P2s on #280), hook tests.
- Checked at 390 / 820 / 1366 (build and dev server). **Device check pending:** iPhone / iPad on a Bluetooth speaker (the old engine
  was checked 2026-12-23; this one is new).
- Tab Translator Pro's 🎯 Practice loop still slows with WSOLA and has no limiter: move it onto this engine when next touched.
- **Find free music (2026-12-23):** `audio/freeMusic.ts` (pure: what was typed → a search, an Archive item or a file; answers →
  shows and tracks) + `components/FreeMusicSearch.tsx`; the hook's `loadUrl` downloads into the same player.
  - **Internet Archive** needs no key, and its search, metadata and MP3s (through the redirect) all send CORS `*` (measured). Anyone
    can upload there (an unfiltered search returned a commercial single), so only `mediatype:etree` (artists who allow taping) and
    Creative Commons / public-domain items are searched. The text search reads set lists, so a song title finds shows; its tracks go
    first. `private` files (stream-only) are left out; tracks over 15 min are disabled (decoded size on a phone).
  - **Direct `https://` links** work where the site sends CORS; GitHub file pages are rewritten to `raw.githubusercontent.com`.
  - **Decided against:** a YouTube → MP3 converter (YouTube's terms, copyright, and it needs a server) — do not add one. Offered, not
    built: YouTube's embedded player (speed and loop, no pitch). Openverse: 10 keyless searches a day. Wikimedia Commons: answered
    429 to every try from the dev container, so unverified, not ruled out. A public GitHub repo is not a licence to use its audio.
  - Checked in Chromium at 390 px against the live Archive (search → show → track → plays at 0.75x, +1) and a GitHub link.
    **Device check pending:** iPhone/iPad (download + decode of a ~10-minute track).

## ▶ Family chord grammar — third copy (2026-12-02)

**Read `docs/CHORD-GRAMMAR.md` (byte-identical in TTP, CSMP and this repo) before touching how a chord NAME is read
or written.** All three apps read chord names with the same block of code; this repo got it on 2026-12-02.
- `src/chordGrammar/chordGrammar.js` is **generated**, never hand-edited: `node scripts/sync-chord-grammar.mjs --ttp
  <Tab-Translator-Pro root>` wraps TTP's `engine.tsx` block as an ES module (named exports + default
  `CHORD_GRAMMAR`); `--check` verifies. Types: `chordGrammar.d.ts`. `chord-grammar-cases.json` (167 cases) is copied
  unchanged.
- Guard `src/chordGrammar/__tests__/chordGrammar.test.ts`: block and cases SHA-256 = the doc's pins, the file is
  exactly the generated wrapper, every conformance / strict / format case; with sibling `Tab-Translator-Pro` or
  `chord-sheet-maker-pro` checkouts next to this one, their block, cases and doc must match byte for byte. TTP's
  and CSMP's grammar tests check this repo the same way; the contract skill (in CSMP) takes `--csm <this root>`.
  Mutation-tested: one changed byte fails all three repos' tests and the contract.
- **Changing the grammar** happens in TTP first — never here. Then sync CSMP and this repo, re-pin, copy doc + cases.
- **Not routed yet:** `chordSymbolParser.ts`, `transposeChord` (ChordChart), chord-chart detection in
  `chordProParser.ts` still use their own code. First user of the grammar: Write's chord-symbol editor (`ops.setChord`, W2b part 1, 2026-12-12).

## Project Role

*(Role before 2026-12-02 — still true of the importers and converters:)* This repo was the **MusicXML normalizer / converter workbench**. It ingests structured notation formats (MusicXML, MXL, Guitar Pro GP3/GP4/GP5/GPX, ChordPro, Ultimate Guitar, chords-over-words), renders scores in-browser via OpenSheetMusicDisplay (OSMD) and AlphaTab, and converts notation to ChordPro/CSMPN output. It is the safe place to develop and mature parsing/conversion logic before it feeds the Pro finishing app.

---

## Tech Stack

| Layer | Library / Version |
|---|---|
| Framework | React 18 + Vite + TypeScript 5.6 |
| Score rendering | OpenSheetMusicDisplay (OSMD) v1.8.9 |
| Alternate notation/tab rendering | AlphaTab (`@coderline/alphatab`) |
| Tab rendering | VexFlow v5.0 |
| PDF export | jsPDF v2.5.2 |
| ZIP handling | JSZip v3.10.1 |
| Backend (optional) | FastAPI + Audiveris CLI |
| Hosting | GitHub Pages (`quantumq1981.github.io/chord-sheet-maker`) |

---

## Directory Map

```
src/
├── main.tsx                     Entry point
├── App.tsx                      All app state, render orchestration, export logic (~2750 lines)
├── shell/                       Family shell: places, Share/Chart settings sheets, icons (pure models tested)
├── library/                     W4 Library: saved songs + setlists (model.ts pure, store.ts IndexedDB, LibraryPlace.tsx)
├── write/                       Write place (W2–W5): EditScore model, ops, fingering, MIDI in, Type chords (progression/voicing/patterns), transpose
├── audio/                       W6 audio in: live mic (FFT, YIN, tracker; micInput.ts) and recordings (Basic Pitch worker, tempo, chords, notesFromAudio); practice player (practice/, practiceTransport.ts)
├── agent/                       W5 Ask: Claude tool use over the Write ops (commands, tools, summary, agent loop pure; client.ts = SDK)
├── styles.css                   UI + print media styles
├── models/
│   └── ChordChartModel.ts       Token/Line/Section/Document data types
├── renderers/
│   ├── ChordChart.tsx           React component for chord chart display + transpose
│   ├── VexFlowTabRenderer.tsx   Guitar tab renderer using VexFlow v5 SVG backend
│   └── AlphaTabRenderer.tsx     AlphaTab renderer for notation + tablature
├── converters/
│   ├── musicXMLtochordpro.ts    Core MusicXML→ChordPro engine (~1000 lines)
│   ├── musicXMLtoVexFlow.ts     MusicXML→VexFlow tab data converter
│   ├── transposeMusicXML.ts     Global semitone transposition for MusicXML pitch/key/harmony
│   ├── chordSymbolParser.ts     Free-text chord inference (Finale-style direction/words)
│   ├── xmlIntakeAnalyzer.ts     XML complexity analysis + reducibility scoring
│   ├── guitarProConverter.ts    Guitar Pro → ChordPro + note position extraction from AlphaTab Score model
│   └── __tests__/
├── parsers/
│   ├── chordProParser.ts        ChordPro, UG, and chords-over-words parser
│   └── __tests__/
├── ingest/
│   └── sniffFormat.ts           Format detection (MXL, MusicXML, ChordPro, UG, COW)
├── services/
│   └── omrApi.ts                OMR backend API client
├── components/
│   ├── PracticeAudioPanel.tsx   Practice audio (hook: hooks/usePracticeAudio.ts)
│   ├── OmrImportPanel.tsx
│   ├── OmrStatusCard.tsx
│   ├── OmrSummaryPanel.tsx
│   ├── OmrLogsPanel.tsx
│   └── AlphaTabControls.tsx
├── types/
│   ├── omr.ts
│   └── alphatab.ts
└── utils/
    ├── loadMusicXmlFromString.ts
    └── rehearsalMarkLayout.ts   Rehearsal-mark SVG post-processing (extract labels, reposition between systems)

backend/
├── app/
│   ├── main.py                  FastAPI: sync /process + async job endpoints
│   ├── models.py                Pydantic schemas
│   └── audiveris.py             Audiveris CLI orchestration
└── Dockerfile.worker
```

---

## App Modes

The app has five top-level states (`AppMode`):

- **`empty`** — no file loaded, shows upload drop zone
- **`notation`** — MusicXML/MXL loaded, OSMD renders the score in SVG; full export panel available
- **`chord-chart`** — text chord chart loaded (ChordPro/UG/COW); ChordChart component renders
- **`tablature`** — MusicXML/MXL loaded, VexFlow renders guitar tab; accessible via "Tab View" button from notation mode
- **`alphatab`** — MusicXML/MXL **or Guitar Pro (.gp3/.gp4/.gp5/.gpx)** loaded; AlphaTab renders notation + tablature with page/horizontal layout options and dedicated exports. Guitar Pro files go directly to this mode.

### Guitar Pro sub-state (within `alphatab` mode)
When a GP file is loaded, `gpFileBuffer: ArrayBuffer` is set and controls how `AlphaTabRenderer` is invoked:
- Raw `Uint8Array` bytes are passed directly to `ScoreLoader.loadScoreFromBytes()` (AlphaTab auto-detects format)
- `onScoreLoaded(score)` fires synchronously after parsing, before rendering
- Track names are extracted via `gpScoreTrackNames(score)` and populate the track selector
- ChordPro text is extracted via `gpScoreToChordPro(score, trackIndex)` from beat.text / beat.chordId annotations
- Note positions (string, fret pairs) are extracted via `gpScoreNotePositions(score, trackIndex)` for the fretboard panel
- Notation/Tab View mode switches are hidden (only AlphaTab renders GP files)

---

## Rendering Pipeline

### MusicXML/MXL (notation mode)

1. File dropped/selected → `sniffFormat` detects format
2. If MXL: JSZip unpacks, reads META-INF/container.xml, extracts rootfile
3. MusicXML text → `osmd.load(xmlText)` → `osmd.render()`
4. OSMD renders multiple `<svg>` pages into `containerRef.current`
5. Zoom control adjusts `osmd.Zoom` and re-renders
6. On first load, `fitWidth()` auto-fits score to container width

### Chord chart (text mode)

1. `sniffFormat` → `parseChordChart` → `ChordChartDocument`
2. `ChordChart` React component renders token pairs (chord + lyric)
3. Transpose applied in-place via `transposeChord()` with `EnharmonicPreference`

### Post-render: rehearsal mark repositioning

After every `osmd.render()` — including display renders, export renders, and restore renders — `repositionRehearsalMarksBetweenSystems()` runs:

1. `extractRehearsalMarkTexts(xmlText)` parses the MusicXML to collect all `<rehearsal>` label strings
2. For each matching `<text>` element in the SVG, `getBBox()` gives its current Y center
3. `getSystemBands(osmd)` reads `osmd.GraphicSheet.MusicPages[].MusicSystems[].PositionAndShape` (×10 to convert OSMD units → SVG coordinate space) to get the top/bottom pixel extent of each rendered system
4. The mark's Y center is matched to a system band; if it belongs to system N (N>0), its target is the vertical center of the gap between system N−1 bottom and system N top
5. `dy` is applied by directly modifying the `y` attribute on the `<text>` element and searching backward through siblings (up to 4 steps) for the associated `<rect>` (the box outline)

**Critical implementation detail — OSMD/VexFlow SVG structure**: OSMD uses its own bundled VexFlow 1.2.93 (not the top-level `node_modules/vexflow` v5.0). VexFlow 1.2.93's `StaveSection.draw()` emits three flat sibling elements with no wrapper `<g>`:
- `<rect>` — the box outline (from `ctx.rect()`)
- `<path d="">` — empty artefact from `ctx.stroke()` after `ctx.beginPath()` with no path commands
- `<text>` — the label (from `ctx.fillText()`)

Do **not** try to find a `<g>` ancestor wrapping the rehearsal mark — none exists at that granularity. Walking up to find any `<g>` with a `<rect>` child will match a large system/measure container and incorrectly transform all its contents.

---

## Export Pipeline

### PDF Export (`exportPdf`)

Strategy: OSMD SVG → Canvas (1.5× scale) → JPEG → jsPDF

1. **Apply print profile**: `osmd.setPageFormat('Letter_P' | 'A4_P')`
   - ⚠️ Do NOT manually override `PageWidth`/`PageHeight`/margins after this call.
     OSMD's internal units are not inches or mm; setting them to inch values (8.5, 11)
     makes pages ~20× too narrow and produces dozens of near-empty pages.
2. Set `osmd.Zoom = 1.0` and call `osmd.render()`
3. For each SVG page: `svgToCanvas(svg, 1.5)` → JPEG → `pdf.addImage()`
4. Restore display mode: `osmd.setPageFormat('Endless')` + restore original zoom + re-render
5. Output: blob URL shown in UI; user taps "Open PDF"

**Output**: rasterized JPEG pages (not vector — see NOTES.md for rationale)

### Print Dialog (`printScore`)

1. Same `applyPrintProfile` + `osmd.render()` as PDF
2. `window.print()` — browser native print dialog
3. CSS `@media print` hides UI, sets `break-after: page` between OSMD SVGs
4. Restore via `afterprint` event (+ 1s fallback timeout)

### Guitar Tablature (`tablature` mode)

File: `src/converters/musicXMLtoVexFlow.ts` + `src/renderers/VexFlowTabRenderer.tsx`

1. "Tab View" button appears in top bar when MusicXML is loaded in notation mode
2. `musicXMLToVexTabScore(xmlText, tuning, partIndex)` converts MusicXML to `VexTabScore`
   - Parses notes, pitches, durations, harmonies, repeat markers
   - Maps MIDI pitches to string/fret positions using tuning array (lowest-fret heuristic)
   - Out-of-range notes shown as muted (×) with a warning
3. `VexFlowTabRenderer` renders the `VexTabScore` via VexFlow SVG backend
   - ResizeObserver auto-fits to container width
   - Measures laid out in rows (configurable measures-per-row)
   - Chord symbols shown above notes via VexFlow Annotation modifiers
   - Repeat barlines rendered via VexFlow BarlineType.REPEAT_BEGIN/END
4. Tab-specific exports: SVG, PNG (2× raster), PDF (jsPDF raster pipeline)
5. Settings panel: tuning presets + custom strings, font size, measures/row, part selector

**Tuning presets**: Standard EADGBe, Drop D, Open G, Open D, Open E, DADGAD, Half Step Down, Bass EADG

**Pitch→fret algorithm**: sort notes by pitch descending; for each note pick the string with the
lowest valid fret (0–22) not already occupied by another note in the chord group.

### SVG Export (`exportSvg`)

- All OSMD SVG pages stitched into one tall SVG via `stitchSvgsToSingle()`
- Inner content of each page SVG wrapped in `<g transform="translate(0,y)">` groups
- Downloaded as single `.svg` file

### PNG Export (`exportPng`)

- All OSMD SVG pages converted to canvases (2× scale) via `stitchCanvases()`
- Canvases stacked vertically into one composite canvas
- Downloaded as single `.png` file (iOS: opens in new tab)

---

## Transpose & Enharmonic Preference

All transpose paths share `EnharmonicPreference = 'auto' | 'flats' | 'sharps'`, controlled by a `<select>` in the transpose bar UI.

### Auto mode = family enharmonic default (2026-06-14)
The `auto` default ALWAYS spells the five black keys **Bb · C# · Eb · F# · Ab** —
never A#/Db/D#/Gb/G# — matching the whole app family. (Previously `auto` used a
key/quality "golden rule" that produced Db for major roots at semitone 1; that
key-dependence is removed.)
- Bb, Eb, Ab → flat; C#, F# → sharp; ALWAYS, regardless of key or major/minor.
- `SEMITONE_MAP_AUTO[1]` is `C#`; `CHROMATIC_AUTO[1]` is `C#`. The minor-context
  plumbing remains in the signatures but no longer changes the spelling.
- Explicit `'flats'` / `'sharps'` preferences still force pure spelling.

### Files
| File | Role |
|---|---|
| `src/converters/transposeMusicXML.ts` | Transposes MusicXML pitch nodes, key signatures, harmony roots/bass. Three lookup tables: `SEMITONE_MAP_SHARPS`, `SEMITONE_MAP_FLATS`, `SEMITONE_MAP_AUTO`. Reads `<kind>` to determine minor context for auto mode. |
| `src/renderers/ChordChart.tsx` | Exports `transposeChord(chord, steps, pref)` and `EnharmonicPreference`. Detects minor context from chord suffix regex `/^m(?!a)/i` or `/^dim/i`. |
| `src/App.tsx` | `transposeEnharmonic` state wired to select; passed to both `transposeMusicXML` and `transposeChord`. |

### State (`App.tsx`)
```
transposeEnharmonic: EnharmonicPreference  — 'auto' | 'flats' | 'sharps', default 'auto'
```

---

## Stage Mode — Chord-Free Lyric Sheets

Files: `src/stage/stageMode.ts` (pure logic), `src/stage/stageBatch.ts` (file intake),
`src/stage/StageModeModal.tsx` (UI). Available in `chord-chart` mode via the
**🎤 Stage Mode** button in the Print / Export panel.

Strips ALL chord information from a chart and renders large-type, dark-background,
lyrics-only output for live iPad / foot-pedal use.

- `extractStageSheet(rawText, sourceFormat, opts)` → `StageLyricSheet` (sections of
  lyric lines + headers + transposed key/tempo/capo metadata). Works on the **raw
  source text**, not the parsed `ChordChartDocument`, because the tokenizer
  `trimEnd()`s the pre-bracket lyric segment and would jam words together
  ("I'm [Am]your" → "I'myour"). Raw `[...]` stripping preserves spacing exactly.
  Handles ChordPro directives (`{c:…}`, `{soc}`, `{sot}`-tab skip), UG `[Section]`
  headers, inline `[chord]` brackets, and standalone chords-over-words lines.
  Sections with no lyrics (Intro / Instrumental / Solo) are dropped.
- `buildStagePdf` / `buildCombinedStagePdf` — jsPDF (`unit: 'pt'`) dark pages,
  Helvetica bold body, courier meta box top-right, centered title, 1.5 line spacing.
- `buildStageHtml` — standalone self-contained auto-scroll page (adjustable
  seconds-per-line), works on iPad Safari.
- `buildStageZip` — JSZip of one PDF per song (+ optional combined PDF).
- `filesToStageEntries` (batch) — sniff + PDF-text-extract each uploaded file;
  per-file failures are collected, never abort the batch.

Metadata box: `Key: <transposed> | <tempo> BPM | Capo: <n>`. Colour schemes:
white-on-black (default) or neon `#B0FF00`-on-black.

---

## MusicXML → ChordPro Conversion Engine

File: `src/converters/musicXMLtochordpro.ts`

### Key stages

1. Parse XML → DOM → detect partwise/timewise (convert timewise if needed)
2. Extract metadata: title, composer, key, time signature, tempo
3. `buildMeasureData`: collect harmony events + lyric events per measure
4. Harmony extraction priority:
   - Primary: `<harmony><root>` + `<kind>` + `<bass>` elements
   - Fallback: `<direction><words>` → `chordSymbolParser` (Finale-style)
5. Enharmonic normalization (auto/flats/sharps) based on key signature
6. Output rendering by format mode:
   - **`lyrics-inline`**: `[Chord]lyric` pairs (default when lyrics present)
   - **`grid-only`**: pipe-separated bar grid (default when no lyrics)
   - **`fakebook`**: compact chord-per-measure with duration weighting

### Format auto-detection

`auto` → if has lyrics → `lyrics-inline`, else → `grid-only`

### Jazz symbols (opt-in)

maj7→Δ7, m7b5→ø7, dim7→°7, dim→°

---

## Text Chart Parsing

File: `src/parsers/chordProParser.ts`

Supports three dialects, all normalize to `ChordChartDocument`:

| Format | Detection |
|---|---|
| ChordPro | `{title:}` / `{start_of_verse}` / `[Chord]lyric` |
| Ultimate Guitar | `[Verse 1]` / `[Chorus]` section headers |
| Chords-over-words | Chord-only line immediately above lyric line (≥70% chord tokens) |

---

## Format Detection (`sniffFormat.ts`)

Order (first match wins):
1. ZIP magic bytes → `mxl`
2. **Guitar Pro binary magic**: byte[0] = Pascal string length (5–35), bytes[1..len] starts with `"FICHIER GUITAR PRO v"` → `guitarpro` with `version` field (e.g. `"3.00"`, `"4.06"`). Falls through to extension check (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gp6`, `.gp7`) for GPX/GP6/GP7 which have a different container.
3. XML prolog + `score-partwise`/`timewise` root → `musicxml`
4. ChordPro directives regex → `chordpro`
5. UG section headers → `ultimateguitar`
6. Inline bracket chords → `chordpro`
7. COW heuristic (≥70% chord tokens) → `chords-over-words`
8. Extension fallback (.cho, .pro, .crd) → `chordpro`
9. Default → `unknown`

### Guitar Pro pipeline
`loadFile()` calls `isGuitarProFormat(detected)` → stores raw `ArrayBuffer` in `gpFileBuffer` state → switches to `alphatab` mode. `AlphaTabRenderer` receives `fileBytes: Uint8Array` (no `xmlText`). `ScoreLoader.loadScoreFromBytes()` auto-detects GP3/4/5/X format from the bytes. The `onScoreLoaded` callback fires after parsing, extracts track names, ChordPro text, and note positions via `guitarProConverter.ts`.

---

## ▶ Read chords from a photo or page → Tab Translator Pro's Scan (2026-12-13)

The client-side answer to scanned pages (owner's choice over a homr/OpenCV.js port: homr is **AGPL**, OpenCV.js another
~9 MB WASM — both rejected in TTP `docs/OMR-PLAN.md`). This app never reads a page itself; it hands it to TTP's Scan 📷
(on-device chord reader + PDF text layer) over `ttp:decode:v1` with **`intent: "scan"`** (contract: `docs/HANDOFF-CONTRACT.md`).
- `src/shell/scanHandoff.ts`: pure `pageKind` (PDF / PNG / JPEG / WebP / HEIC / GIF / BMP / TIFF by bytes),
  `buildScanEnvelope` (refuses a non-page or > 4.5 M base64 chars with a sentence), `shrinkSteps`; glue
  `pageBytesForHandoff` (a big photo → JPEG, long edge 3000 → 1600 until it fits) and `sendPageToScan` (store + same-tab go).
  Tests `src/shell/__tests__/scanHandoff.test.ts`.
- UI (Open): **Read chords from a photo or a scanned page →** (file input, no `accept` — iOS), and a **Read <file> in Scan →**
  offer when Open gets a picture or a PDF with no text layer (was "Unsupported" / "use the OMR panel").
- The FastAPI + Audiveris panel stays, folded as "Full notation from a scan (needs your own notation reader server)".
- Cross-app check: TTP `tests/bench/scanhandoff-e2e.mjs --csm <this checkout after vite build>` (painted lead sheet → 12/12 chords in Scan).

## OMR Integration (Optional Backend)

A result opens through `showScannedScore` (App.tsx), quick and background alike: it clears the Guitar Pro bytes of the file before it, which
every export, Edit and Save would otherwise prefer to the score on screen (2026-12-29).

Frontend: `OmrImportPanel` + `src/services/omrApi.ts`
Backend: FastAPI at `backend/app/main.py` + Audiveris CLI

### Flow

1. User uploads PDF/PNG/JPG
2. Mode selection:
   - **Quick (sync)**: `POST /process` → inline MusicXML
   - **Background (async)**: `POST /api/omr/jobs` → poll until complete
3. Polling: fast (2s) → slow (4.5s) after 30s
4. On success: fetch MusicXML result → load through same OSMD pipeline

---

## Key Architectural Constraints

- **Client-side only** for all notation features (GitHub Pages, no server required)
- **OSMD page format**: always use `setPageFormat(id)` for page mode; never override `PageWidth`/`PageHeight` with physical units (see export pipeline notes above)
- **Restore display mode** after any print/export: call `setPageFormat('Endless')` to return to continuous scroll
- **Rasterized PDF** (not vector) — intentional for reliability. See NOTES.md for the vector PDF upgrade path.
- **No repeat expansion** in ChordPro output (simple unroll MVP only)
- **Timewise→Partwise conversion** happens in-memory; flagged in diagnostics

---

## State Architecture (`App.tsx`)

```
AppMode: 'empty' | 'notation' | 'chord-chart' | 'tablature' | 'alphatab'

Notation state:
  loadedXmlText, loadedFilename, isMxl, zoom, pdfPageSize
  renderedPageCount, renderError, xmlLoadedRef, didAutoFitRef
  osmdRef (OSMD instance), containerRef (DOM div)

Chart state:
  chartDocument, transposeSemitones, detectedFormatLabel

Global transpose:
  transposeSemitones              — shared by notation + chord-chart render/export paths
  transposeEnharmonic             — 'auto' | 'flats' | 'sharps'; controls accidental spelling
  pristineXmlText                 — unmodified MusicXML source used as transpose base
  loadedXmlText                   — current transposed MusicXML fed to OSMD/export/tab converters

Tablature state:
  tabScoreData (VexTabScore | null)  — computed by useMemo from loadedXmlText+tuning+partIndex
  tabTuning (string[])               — open-string note names high→low, e.g. ['E4','B3','G3','D3','A2','E2']
  tabTuningPreset (string)           — name of the active preset or 'Custom'
  tabFontSize (number)               — px, controls VexFlow font size
  tabMeasuresPerRow (number)         — how many measures to lay out per system row
  tabPartIndex (number)              — index into score.parts for multi-part files
  tabRenderError (string)            — last VexFlow render error, cleared on success

AlphaTab / Guitar Pro state:
  alphaTabSettings (AlphaTabUiSettings)     — display settings for stave/layout/scale
  alphaTabRenderError (string)              — last AlphaTab render error
  alphaTabNotePositions (NotePositionMap[]) — fretboard positions (from XML heuristic OR GP exact)
  gpFileBuffer (ArrayBuffer | null)         — raw GP file bytes; non-null = GP file is loaded
  gpVersion (string)                        — GP version string, e.g. "4.06" or "3.00"
  gpTracks (string[])                       — track names extracted from AlphaTab Score model
  gpChordProText (string)                   — ChordPro extracted from GP beat text/chord diagrams
  gpChordProWarnings (string[])             — conversion warnings

OMR state:
  omrFile, omrJobId, omrJobStatus, omrSummary, omrPollingTimerRef

UI state:
  zoom, pdfPageSize, pdfBlobUrl, pdfFilename, exportFeedback
  chordProUi (barsPerLine, mode, chordBracketStyle, repeatStrategy,
              enharmonicStyle, jazzSymbols)
```

---

## Running / Building

```bash
npm install
npm run dev          # Vite dev server
npm run build        # tsc -b && vite build
npm test             # vitest run
npm run test:watch   # vitest watch
npm run test:coverage
```

---

## Testing

Test files live in `src/**/__tests__/`:

| File | Covers |
|---|---|
| `chordProParser.test.ts` | ChordPro/UG/COW parsing |
| `musicXMLtochordpro.test.ts` | Converter regression |
| `realFileRegression.test.ts` | Real MusicXML files (Confirmation.xml, etc.) |
| `xmlIntakeAnalyzer.test.ts` | Complexity analysis |
| `chordSymbolParser.test.ts` | Chord symbol inference |
| `transposeMusicXML.test.ts` | MusicXML transposition: pitch nodes, key signatures, harmony roots/bass, all three enharmonic modes, auto minor/major context |

---

## Strategic Role & Roadmap

### This repo is for

- MusicXML / MXL parsing and normalization
- Converter / parser experimentation
- Diagnostics and quality analysis
- Prototyping unified text parsing before feeding Pro

### chord-sheet-maker-pro handles

- Final fake-book presentation and layout
- Power Mode adjustments
- Gig-ready print/PDF/PNG polish

### High-value future work

1. **Vector PDF export** — see NOTES.md for the upgrade path (pdfkit + svg-to-pdfkit)
2. **Unified semi-structured text parser** — handle UG text, chord-over-lyrics, chord dumps, plain web text, PDF-extracted text. Classify line roles, infer measure grouping, emit normalized output.
3. **Repeat expansion** in ChordPro output (currently MVP "simple unroll")
4. **Per-part / instrument filtering** for multi-part scores
5. **Timewise→Partwise** — make this transparent in diagnostics, not just flagged

### Guardrails

- Keep converter responsibilities clear; avoid duplicating Pro's presentation layer
- Favor reusable parser components over ad hoc per-format logic
- Build normalization primitives that can be shared with Pro
- Mobile-first validation: success must be visible in exports, not just test output

---

## Known Issues / Limitations (as of 2026-04-18)

| Issue | Status |
|---|---|
| PDF is rasterized (no vector text) | Intentional — see NOTES.md |
| Print dialog formatting relies on correct OSMD page format | Fixed 2026-04-17 |
| SVG/PNG previously only exported first page | Fixed 2026-04-17 (all-page stitch) |
| VexFlow tab added for guitar tablature | Added 2026-04-17 |
| Tab dotted notes render as undotted duration | Known MVP limitation |
| Tab only renders first selected part | By design (part selector in UI) |
| No repeat expansion in ChordPro | MVP — future work |
| Timewise MusicXML requires in-memory conversion | Logged in diagnostics |
| OMR requires optional backend (not on GitHub Pages) | By design |
| Enharmonic preference UI added to transpose bar | Added 2026-04-18 |
| Rehearsal marks overlapping chord symbols | Fixed 2026-04-18 (SVG post-processing) |
| Rehearsal mark repositioning not applied on PDF/print export re-render | Fixed 2026-04-19 — repositioning now applied after every export/print render and after restore render |
| First-system rehearsal marks not repositioned (no gap above) | By design — only inter-system gaps are centred |
| Guitar Pro GP3/GP4/GP5/GPX support added | Added 2026-05-01 — AlphaTab renders notation+tab; ChordPro extracted from beat annotations; exact string/fret positions shown in fretboard panel |
| GP ChordPro extraction depends on beat.text / chord diagrams | GP3/4 often store chord names as beat text annotations; GP5/X may use diagram data instead — extraction quality varies by file |
| GP transpose | Wired 2026-05-12 — `transposeSemitones` synced into `alphaTabSettings.transposeSemitones` via `useEffect([transposeSemitones, gpFileBuffer])`; applied via `notation.transpositionPitches` in `buildSettings`. MusicXML files use `transposeMusicXML()` XML-level path instead. |
| **GP files stuck at "Rendering score…" — never display** | **Fixed 2026-05-12 (PR #175)** — root cause was `api.renderScore(preParsedScore)` silently failing across the worker boundary. Fixed by calling `api.load(rawBytes)` in worker mode so the worker re-parses the bytes itself. See PR #175 for the full fix history (PRs #158, #161, #162, #165). |
| GP key display in transpose bar | Fixed 2026-05-12 — `score.masterBars[0].keySignature` (AlphaTab `KeySignature` enum, -7…+7) extracted in `handleGpScoreLoaded`, stored as `gpKeyRoot`, fed into `transposeKeyDisplay` via `transposeChord`. |

---

## Handoff Contract — now a 3-app standard (2026-06-11)

`docs/HANDOFF-CONTRACT.md` (the canonical spec) is no longer specific to this repo.
The same-origin `localStorage["csm:handoff:v1"]` + `?import=handoff` handoff into
**chord-sheet-maker-pro** now has **two senders**:

- `chord-sheet-maker` (this repo) — `openInPro()` in `src/App.tsx`, `source: "chord-sheet-maker"`.
- `tab-translator-pro` — `sendToPro()` in `TabDecoderPro.tsx`, `source: "tab-translator-pro"`;
  exports the decoded chart as Pro's native CSMPN (`scoreToCSMPN`) plus ChordPro/MusicXML fallbacks.

The receiver keys off `formats` (priority `csmpn → chordpro → musicxml`), so the
`source` field is informational only — any same-origin app that writes a valid v1
envelope is interoperable. The contract doc has been updated to document this; no
code change in this repo was required.

## Handoff contract brought up to date (2026-10-26)

`docs/HANDOFF-CONTRACT.md` now documents everything the other two apps ship:
- **`parts[]`** on `csm:handoff:v1` (optional; one CSMPN chart per instrument, ≤ 16; `formats` stays
  the primary chart, so no version bump). Sender: Tab Translator Pro "all parts"; receiver: Pro
  `handoffParts.js` (files each part in the song library by title).
- **CSMPN `Tempo Map:` header** (`Tempo Map: 1=117.6 9=119.2`, bar=♩, changes on bar lines). Written
  by Tab Translator Pro, read by Pro playback + MusicXML export. This repo only **writes** CSMPN, so it
  needs no code change.
- **`csm:lyrics:v1`** (`?import=lyrics`) — Tab Translator Pro Lyrics Import → Pro Perform Lyrics.
- The receiver snippet no longer runs `filterLyricsLines()` (Pro stores the full source since 2026-08-18).
- Versioning rule: additive optional fields don't bump `:v1`.

## "Link a recording ↗" → Tab Translator Pro (2026-11-06)

`linkInTabTranslator` in `src/App.tsx` (buttons in the notation export row and the Guitar Pro
"Extracted Chords" panel): sends the score file itself — the GP bytes, or the untransposed MusicXML
(`pristineXmlText`, as `.musicxml`) — over `ttp:decode:v1` with the new optional `intent: "link"`
(documented in `docs/HANDOFF-CONTRACT.md`; additive, `v` stays 1). Tab Translator Pro opens it and
then its Audio panel with the score attached, so a recording of the song is read WITH the score
(Tab-Translator-Pro `docs/SCORE-AUDIO-LINK.md`). ~3 MB base64 guard as in Pro's sender.

## FAMILY-DESIGN: row K — one Key control (2026-12-18)

Tab Translator Pro fused its key controls (choosing a key transposes; renaming the written key is a separate, labelled
correction; edited chords marked ✎, never "*"). `docs/FAMILY-DESIGN.md` §5 gained row **K** (identical in all three repos).
Pending here: check Write / Chart for the same split before adding a key picker. No behaviour change in this commit.

## Suite look (2026-12-29)

From the owner's design fix list (checklist: `bandmaverickpro.com/docs/DESIGN-FIX-LIST-2026-12-29.md`; rules: `docs/FAMILY-DESIGN.md` §2, §4, row S).
- **`src/family-brand.css`**: the same bytes in all three chart apps, SHA-256 pinned in FAMILY-DESIGN.md (`familyBrand.test.ts` checks it). Holds the orange, the
  app name and how the bar looks (`.bmp-nav`; `styles.css` only positions it).
- **Two orange tokens:** `--brand` = orange text, icons, rings (`#ad4000`); `--fill` = main buttons (`#ff6f1a`), always with `--on-fill` text. Never white on orange.
- **`shell/Masthead.tsx`**: app name + About (the suite list), on Open, Library and an empty Write; Chart and an open score keep the room for the music.
- Open: "How it works" = Opens / Listens / Sends; the Audiveris panel is "Advanced: full notation from a scan", server warning first, one Run button.
- AlphaTab's bar numbers are muted ink (its default red means an error in this family). Selected Write keys = tint + orange ring.

## Family contract 1.3.0: a song's notes and its form, read live (2026-12-31)

Spec: `docs/HANDOFF-CONTRACT.md` → "Live stores". Nothing changes in this app's screens; it only holds the source.
- Band Maverick Pro writes a song's arrangement notes, Chord Sheet Maker Pro writes its form (`csmp_forms_v1`). **One writer per store**; the other
  app reads it (`readHubSong`, `readSongForms`, `songFormFor`). The chart envelope gained `view: 'roadmap'` and `gig`.
- **`src/family/bandNotes.ts`** reads band notes as music: which section each idea is about, and the form where the notes spell it out. Pure; an idea it
  can't place is returned under `whole`, never dropped; a bar count nobody wrote is null. It reads a real band's shorthand, so test a new rule against
  real notes, not only invented ones (**never commit the owner's notes**: the tests hold reworded ones).
- `node scripts/build-family-contract.mjs` writes **three** vendored files now; load order contract, inbox, band-notes.
