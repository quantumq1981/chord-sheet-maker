# CLAUDE.md: chord-sheet-maker

Last updated: 2027-01-02 (split: what you need every session is here, the detail is in [`docs/history/`](docs/history/README.md)).

The family's score and tab editor. A static web app: no server, iPhone and iPad Safari first. Live at
`https://bandmaverickpro.com/write/` and `https://quantumq1981.github.io/chord-sheet-maker/`.

## Commands

```bash
npm ci
npm run dev          # Vite dev server
npm test             # vitest, all tests
npm run build        # type check (tsc -b) + bundle; fails if the first page grows past its budget
node scripts/build-family-contract.mjs            # after changing src/family/: regenerate the vendored files
node scripts/sync-chord-grammar.mjs --ttp <path>  # copy the chord grammar from Tab-Translator-Pro
```

Pull requests run tests and build (`ci.yml`); a merge to `main` runs them again and publishes (`deploy.yml`).

## Where the detail is

Code comments and docs name sections of this file ("Phase W4", "Practice audio"). Those sections are in `docs/history/` under the same headings;
[its index](docs/history/README.md) lists them all. **Read the file for an area before you change it:** they hold what was measured and what was tried and dropped.

| File | Read it before changing |
|---|---|
| [`write-place.md`](docs/history/write-place.md) | The places, Share, Chart settings, or anything in `src/write/`: the edit model, operations, AlphaTex, bends, techniques |
| [`midi-library-and-fast-entry.md`](docs/history/midi-library-and-fast-entry.md) | MIDI files and keyboards, fingering, live takes, `csm:edit:v1`, `src/library/`, Type chords, `src/agent/` |
| [`audio.md`](docs/history/audio.md) | Anything in `src/audio/`, `public/models/` or the practice player |
| [`converters-and-rendering.md`](docs/history/converters-and-rendering.md) | `src/converters/`, `src/renderers/`, `src/parsers/`, `src/stage/`, format detection, print and PDF, the OMR panel |
| [`handoffs.md`](docs/history/handoffs.md) | The first versions of the hand-off contract (the current spec is `docs/HANDOFF-CONTRACT.md`) |

**When you finish something:** put the dated note in the matching `docs/history/` file (and its heading in the index). Add to this file only a command, a rule or an open item.

Also: `docs/FAMILY-DESIGN.md` before any UI work, `docs/HANDOFF-CONTRACT.md` before any hand-off work, `docs/SESSION-HANDOFF-AND-INTEGRATION.md` for how to verify,
`NOTES.md` for why PDF export is an image by default.

## Rules

**Editing model (`src/write/`)**
- The model is ours and is drawn through AlphaTex. Operations never change their input; one that can't be done returns the **same** score and an error.
- No operation makes a bar longer than its meter. Bar marks (key, repeats, sections, tempo) are set on **all** tracks.
- String 0 is the **lowest** string in the model. AlphaTab's note strings count from the lowest, its tuning list and AlphaTex count from the highest.
- What an import can't hold is counted and named to the user, never dropped in silence. Hand span is a hard limit.
- Voice 2 is carried through, read-only.

**First page stays small**
- `App.tsx` never imports a big library. Everything heavy goes through `src/shell/lazyLibs.ts` and `src/services/scoreIo.ts`. Two guards fail otherwise.
- TensorFlow stays out of the page: nothing the page imports may import `basicPitch.ts`.

**Audio**
- Never use the `signalsmith-stretch` package's own AudioWorklet: it scrambles phases even at normal speed. Ours renders ahead in a worker.
- Resume the AudioContext inside the tap, then add the worklet module (the order that works on iPhone).
- No YouTube-to-MP3 converter.

**Printing**
- Page mode is always `osmd.setPageFormat(id)`. Never set `PageWidth` / `PageHeight` in inches or mm. Go back to `'Endless'` afterwards.
- After every `osmd.render()` the rehearsal marks are moved again. They have no wrapping `<g>`: don't look for one.

**iPhone and iPad**
- File inputs that take music files have **no** `accept`: iOS greys out types it doesn't know.
- Share fetches what its rows need when it opens, so a row still saves on its own tap.

**Family**
- Chord names: read and write them with `src/chordGrammar/` (generated, never edit it). Black keys are spelled Bb C# Eb F# Ab by default.
- A new export = a row in `src/shell/shareModel.ts` + a `case` in `runShare`.
- Never write another app's path by hand: `channelUrl`. Never commit the owner's band notes; tests use reworded ones.
- The Claude key (`csm:ai:v1`) stays in the browser and never enters a backup, hand-off or song.

## Still open

- **Real iPhone and iPad:** audio unlock and playback, print from Share, the microphone, opening a recording as tab, Practice audio on a Bluetooth speaker,
  Safari's storage being cleared after weeks unused.
- Ask (Claude) against a real key.
- The chord grammar isn't used yet by `chordSymbolParser.ts`, `transposeChord` and the chord-chart detection in `chordProParser.ts`.
- Check Write and Chart against FAMILY-DESIGN row K (one Key control) before adding a key picker.
- Not built: a pickup bar and tempo changes in recorded audio, chords from the live microphone, sync between devices.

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
