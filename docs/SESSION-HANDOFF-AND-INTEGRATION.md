# Session Handoff — chord-sheet-maker

## ▶ Start here (updated 2026-12-13, W6 part 2 recorded audio → tab done; the fast-entry plan is complete)

### Now (2026-12-13): fast entry
The owner found writing a basic progression slow and asked for an AI agent. Plan approved:
`docs/superpowers/specs/2026-12-13-w5-fast-entry-design.md` — Q1 **Type chords** (done, branch
`claude/tender-darwin-75ngqf`, CLAUDE.md "Phase W5 part 1"), A1 **Ask** (done, same branch, CLAUDE.md "Phase W5
part 2": bring-your-own Claude key, browser-side tool use over the same ops), M1 **live mic** into the take, R1 **recorded audio** (Basic Pitch in a worker). The attached
roadmap's FastAPI/Demucs/music21 backend was not adopted (zero-server rule; the editor's model is `EditScore`, not
MusicXML). **FAMILY-DESIGN.md §5 gained W5/W6 rows here — copy the same rows into TTP and Pro** (the file is identical
in all three repos). Device check pending: Type chords and Ask on iPhone/iPad Safari (textarea in a bottom sheet).
**Owner check pending for Ask: one run with a real Claude API key** (only a scripted API was used here; the real
API's CORS for the SDK's `Authorization` header is the SDK's own supported browser path). **M1 live mic: done**
(CLAUDE.md "Phase W6 part 1"; Write toolbar **Microphone** → single notes into the live take, Safari included).
**Device check pending for the mic:** iPhone/iPad Safari — permission prompt, the play-and-record session (click
audible with the ring switch on silent), and a guitar take's timing against the click (input latency). **R1 recorded
audio: done** (CLAUDE.md "Phase W6 part 2"; Open a WAV/MP3/M4A → "Open a recording as tab" → Write). **Device check
pending:** iPhone/iPad Safari decoding from Files, the model's speed in a worker (WebGL via OffscreenCanvas, else CPU),
a 5-minute recording's memory. Watch: tfjs must stay out of the main chunk (see CLAUDE.md).

### Earlier (2026-12-12): W4 Library done; device pass + Pro Phase 7

### Where the owner left the work (2026-12-12) — read first in a fresh session
The owner asked for, in order: (1) **fix the Library save-warning gap** (Codex P2 on #268: a later good write
cleared the warning while the failed song was still unsaved) — done on branch `claude/brave-turing-cmttg0`, see
CLAUDE.md "Phase W4"; (2) **a phone run on Limrun** (cloud iOS simulator, the owner OK'd it — tools
`mcp__Limrun__create-ios-simulator`, `ios-open-url`, `ios-use`, `ios-screenshot-and-element-tree`; read the element
tree, not only the screenshot; delete the instance when done) against the live sites
`https://quantumq1981.github.io/chord-sheet-maker/` (Library: Write → New tab → type → Library lists it → reload →
still there; setlist + Play set; Back up — the simulator can't judge audio or show print); (3) **begin Pro Phase 7, the
chord sheet** (repo `chord-sheet-maker-pro`, plan in its `docs/UI-REDESIGN-HANDOFF.md` → Phase 7; first step:
re-vendor `recognitionEngine.mjs` from Tab-Translator-Pro so `readChord` exists). Results of (2) and progress on (3)
are written into this section and Pro's handoff as they happen.

**Status (2026-12-13):** (1) **PR #269** — green CI, no Codex findings, waiting for the owner to merge. (2) **Limrun run, iPhone
iOS 26 Safari, live site** — passed: Write → New tab Guitar → fret 5 → Library lists "Untitled · open in Write · Guitar ·
8 bars"; after a reload the song is still there (IndexedDB works in Safari); ⋯ menu; Delete is disabled for the open song
and says why; native select → New setlist + toast; Play set loads the song into Chart. Findings, not yet fixed: (a) the
**set bar ("Setlist 1 · 1 of 1") did NOT show in Safari** after Play set, twice (Chromium shows it; the deployed bundle has
it; `playSetAt` sets `setFileRef` then `setPlaySet` after `showInChart` — no Safari-only await found). Not reproduced:
the instance timed out and **Limrun has no credits left** (`create-ios-simulator` refused), so check on a real iPhone,
or with WebKit Playwright where available; (b) a downward swipe at the top of Chart triggers Safari's pull-to-refresh,
which reloads the app to Open (expected browser behaviour, but it drops the loaded chart — consider `overscroll-behavior`);
(c) toasts are ~110 px wide on the phone and wrap; (d) the Setlists "New setlist" button is 29 px tall (< 44 px target).
**Fixed 2026-12-13 (branch `claude/nice-goodall-o6x4xq`)** — all four, checked in Chromium with the iPhone 13 profile
(390 px) and at 1366: (a) **reproduced** — not Safari-only: after Play set, AlphaTab's player cursor smooth-scrolls the
page ~209 px to the score (`doScroll` → `scrollToY`), taking the set bar off the top; the Library's scroll position also
carried into Chart. Now the set bar is **sticky** (Previous / Next stay reachable while a long chart scrolls) and each
place keeps **its own scroll position** (a place not seen yet, or Chart after a new file, opens at its top; a layout
effect so the switch's clamp scroll isn't counted for the old place). (b) `overscroll-behavior-y: none` on html/body
(iOS 16+ Safari honours it — **confirm on a real iPhone**). (c) toasts were shrink-to-fit from `left: 50%` = half the
screen → `width: max-content` (195 → 359 px at 390). (d) `.btn-primary` joins the 44 px touch rule. Guard:
`src/shell/__tests__/phoneFit.test.ts`.
Back up was not checked. (3) Pro Phase 7 **built**: chord-sheet-maker-pro **PR #409** (engine re-vendored + the chord sheet); details in Pro's `docs/UI-REDESIGN-HANDOFF.md`.

**Role now:** this repo is the family's **score & tab editor**, the *Write* stage of recognize → **write** → finish
(Tab Translator Pro → Chord Sheet Maker → Chord Sheet Maker Pro). Rules shared by all three apps:
`docs/FAMILY-DESIGN.md` (identical in each repo). Design canvas: https://claude.ai/artifact/UeA7ksxMqGLf4sEYtdbAAs
(private). Handoff envelopes between the apps: `docs/HANDOFF-CONTRACT.md` (unchanged by W1/W2a).

### Done (all merged)
| Phase | PR | What |
|---|---|---|
| W1 shell | #252 (+ Pro #402, TTP #186) | Places Open · Chart, one Share sheet (adds Guitar Pro · MIDI · AlphaTex), Chart settings sheet, system font, shared icons, AlphaTab playback; AlphaTab worker files copied to `dist/assets/` (renders went from a 20 s timeout to ~1 s) |
| W2a Write | #253 (+ Pro #403, TTP #188) | The **Write** place: hand editing of tab — cursor, fret keypad (two-digit frets), lengths/dots/rests, insert/delete beats and bars, undo/redo, blank templates, play from cursor, Chart → **Edit** / **Done** → Chart |
| W2b part 1 | #258 | Voice 2 carried read-only (no longer lost on Done), technique keys, chord names through the family chord grammar (also on rests) |
| W2b part 2 | #259 | Bar and track sheet: sections, meter and key changes, tempo changes, repeats, endings, tuning, capo; mid-bar tempo changes now reported instead of lost |
| W2b part 3 | #260, #261 | Bends (exact curves + 6 presets), slides out and in, grace notes: read, kept, written, edited; other effects (harmonics, trills, tremolo, whammy, fades) counted by name |
| W3 part 1 | #262 | MIDI in: `.mid` files open as tab (strings/frets chosen, rhythm quantised, losses counted in the toast); Web MIDI step entry in Write (Chrome/Edge/Firefox) |
| W3 part 2 | #263 | Live take: Record from bar N (count-in, click), play, Stop → quantised and fingered with the MIDI-file code |
| W3 part 3 | #264 (+ TTP #196, Pro #407) | `csm:edit:v1` "Edit in Chord Sheet Maker": contract, receiver (opens in Write), senders in Tab Translator Pro (its tab as AlphaTex) and Pro (a picked file) |
| W3 follow-up | #265 | Open MIDI as tab: choose the parts, each part's tuning and capo before fingering; out-of-range counts live; parts past 16 now named |
| W4 Library | #266 | The Library place: every piece of Write work is a song (saves itself), search, open in Write/Chart, duplicate, rename, delete with Undo; setlists with order and Play set (Chart + Previous/Next); backup/restore; old Write slot migrated |
| Picker fix | #266 | The picker's counts are the import's (`partFits` runs the import's grid + fingering on the chosen parts): chord notes the strings or the hand can't hold are counted (`crowded`), in the picker and both toasts |

Details are in `CLAUDE.md` ("Phase W1", "Phase W2a", "Phase W2b part 1", "Phase W2b part 2", "Phase W2b part 3"). Tests: 613 passing (`npm test`), `tsc -b` clean.

### How Write works (one paragraph)
AlphaTab has no editor, so `src/write/` keeps its **own model** (string 0 = lowest, tuning low → high, 960 ticks
per quarter) with pure ops that never mutate and never overflow a bar. The score is drawn by converting the model
to AlphaTex → AlphaTab Score → **GP7 bytes** fed to the shared `AlphaTabRenderer` (its proven worker path); the cursor
is an overlay placed from `api.boundsLookup`. Opening a score converts it with `fromAlphaTab` and **counts**
whatever it can't hold yet; Done loads the edited score back into Chart as `<title>.gp`, so every Share row works.

### Gotchas already paid for (don't re-learn)
- AlphaTab: `Note.string` 1 = **lowest**; `staff.tuning` is **high → low**; AlphaTex string 1 = **highest**.
- Dead notes must be written `fret.str{x}` (a bare `x.str` loses the fret). A GP "4:4 tuplet" is no tuplet; others
  are `{tu n}` / `{tu (n d)}`. A full-bar rest is `isFullBarRest` with a *whole* duration in any meter — expand it to
  the bar's rests. `\hideDynamics` is written (the model has no dynamics; otherwise every first note shows "f").
- Leftover time from tuplets must be filled with `exactRests` (plain + triplet rests) or the op refused — never
  dropped, or later notes drift.
- Frets from a file are kept as written; only typed frets stop at 24.
- A worker render's bounds arrive **after** `renderFinished`: place overlays on `postRenderFinished`.
- `.gp` files are zips; `sniffFormat` checks the GP extension before ZIP magic, so name generated files `*.gp`.
- **Bends through GP7:** GPIF holds origin, two middles sharing ONE value, and a destination. The exporter writes
  nothing for > 4 points and flattens differing middles — `gpForm`/`gpBendPoints` reduce a curve before export
  (peak kept). AlphaTex `be` keeps the exact curve. A 2-point `custom` bend reads back as `bend`.
- **Graces:** a lone grace beat is always read as an eighth; a bend-grace (type 3) becomes a real 1/32 beat in GP7
  (corrupts the bar sum) → dropped and counted. A shift/legato slide with no following note is dropped by AlphaTab.
- Tempo automations: a bar can hold the same tempo twice at position 0 — take the **last**; only `ratioPosition > 0`
  is a change inside a bar (1 in the corpus; part 2's "23" counted these duplicates).
- Re-render after an edit ≈ 0.4 s on a 117-bar, 9-track score (Peg). Fine for now; incremental render is a later lever.

### Open items
1. **Device check — partly done 2026-12-02 (iOS Simulator, iPhone 16 Pro, iOS 26.4, Safari, live Pages build):**
   ✅ tap a fret → cursor on that note (bar 1 E/3, bar 2 G/5); tap an empty string line → cursor on that string
   (bar 6 D); ✅ keypad stays docked above the place bar while the score scrolls; ✅ no keyboard from keypad or score
   taps, the title field opens it, and a keypad tap while the title has focus closes it and types into the tab.
   Fixed from that run: a **score** tap left the title focused (keyboard stayed up) → `onTap` now blurs it; the
   **New** `<summary>` sat ~10 px high (`display: list-item`) → flex-centred.
   **iPad:** the simulator service only offers iPhone, so iPad was checked in touch-emulated Chromium at 834×1194
   (keypad docked) and 1194×834 (keypad in a side column, by design ≥ 1024 px) — not real Safari.
   **Still open (owner, real devices):** iPad Safari; Play from the cursor with the silent switch on (audio can't be
   judged in a simulator); W1's print from Share and playback.
2. **W2b — Write extras** (plan in `FAMILY-DESIGN.md` §5). **Part 1 done 2026-12-12** (voice 2 carried,
   techniques, chord names), **part 2 done 2026-12-12** (bar marks, tuning, capo) and **part 3 done 2026-12-12**
   (bends, slides, grace notes — see CLAUDE.md). Left over:
   - **iOS check of part 3 — done 2026-12-12** (iPhone 16 Pro simulator, iOS 27.2, Safari, live Pages build after
     #260): Techniques tab fits the docked pad; Bend / Slide / Slide in open iOS's native menus with every option
     readable; bend drawn; the Grace field brings up the number pad. **Found:** that pad has no return key and
     Safari's ✓ only blurs, so a typed grace was silently left unapplied → Grace and Chord now commit on blur
     (unchanged text = no undo step; Escape cancels). While a field has the keyboard up, the docked pad covers the
     score (as the Chord field always did). The Bend select clips "Bend full" slightly at 402 px in Safari.
   - Counted, not editable: artificial harmonics (384 in the corpus), trills, tremolo, whammy, fades, bend-graces,
     graces before rests; one tempo change inside a bar in the corpus (needs beat-level tempo — not worth it yet).
   - Bend editing is presets only (½, full, 1½, bend-release, pre-bend, pre-bend-release); a file's own curve is kept
     and shown as "From the file". A curve editor is possible later. More than one grace before a beat is kept but
     only a single grace can be typed.
   - Possible later: rehearsal-letter editing (a file's letter is kept; there's no field for it), endings 5–8 in the
     sheet (the model takes up to 8), retune that keeps pitch (moves frets) as an option next to keep-frets.
   - Shared-doc wording (change in all three repos together, never here alone): `docs/CHORD-GRAMMAR.md`'s table says
     Write's chord editor is "next" — it shipped; `FAMILY-DESIGN.md` §5 W2b row can mark part 1 done.
   - Seen in Chromium: AlphaTab stacks the `P.M.` effect and the chord name in one band above the staff, so they can
     touch at the first beat. AlphaTab's layout; check on a device before deciding it matters.
   - Moving the older chord readers (`chordSymbolParser`, `transposeChord`, chord-chart detection) onto the grammar
     is separate work, one at a time.
3. **W3 — MIDI in.** **Part 1 done 2026-12-12** (MIDI file import, Web MIDI step entry — CLAUDE.md "Phase W3 part 1").
   **Device/owner checks open:** a real MIDI keyboard in desktop Chrome (only a fake `requestMIDIAccess` was used);
   the permission prompt wording; `.mid` upload from iOS Files (no `accept` filter, so it should be selectable).
   **Part 2 done 2026-12-12** (live take — CLAUDE.md "Phase W3 part 2"; device check: real keyboard + click latency).
   **Part 3 done 2026-12-12** (`csm:edit:v1` — CLAUDE.md "Phase W3 part 3"; FAMILY-DESIGN §5 updated in all three repos).
   Device check open: the round trip on the deployed Pages sites (same origin) from an iPhone/iPad.
   MIDI-import part/tuning picker done (CLAUDE.md "W3 follow-up").
   Later: overdub (play the score along with a take); MIDI-keyboard rests; Pro sending its OWN chart
   (it has no tab — a slash-notation MusicXML would open in Chart only).
4. Cleanup: dead setter-only state in `App.tsx` (`setChordProText`, `setCsmpnFakeBookText`, …) left from W1.
5. **W4 Library — built 2026-12-12** (owner: songs + setlists, only Write work joins; CLAUDE.md "Phase W4").
   Open: device check (iPhone/iPad Safari — IndexedDB, Restore's file picker, storage eviction). FAMILY-DESIGN §5
   W4 row and the §1 Library line: done in all three repos (2026-12-12). The review's four minors: fixed (2026-12-12). Possible later: notes per song in a setlist, sync. The proposal as written: W1–W3 are done; Library is the one family place (§1: "Open · Chart · Write · Library") this repo
   still lacks (`BUILT_PLACES` = open, chart, write). Today a Write work-in-progress lives in one localStorage key
   (`csm:write:v1`) and a New/seed replaces it (Undo in a toast). Scope to decide: saved scores (the edited score as
   GP bytes + title, in IndexedDB — the bytes can be MBs, too big for localStorage), open/rename/delete with Undo,
   search; setlists like Pro's (or leave setlists to Pro and keep this a song list). Precedents to reuse: Pro's
   `libraryList.js` (pure list + find) and TTP's WO-6 project records (`makeProjectRecord`, IndexedDB + OPFS).

### How to verify a change
W4 run (`npx vite preview`, the app is at `/`): Write → New tab · Guitar → type 5 → Library: 1 song; reload: still 1;
Write → New → Bass: 2 songs (the open one badged, its Delete disabled); ⋯ Rename → "Riff"; search "riff"; Add to setlist
→ New setlist, add the other; Setlists → Setlist 1 → ▲ → Play set → Chart "1 of 2" → Next → "2 of 2"; Delete Riff →
Undo → Delete again → ✕ → reload: gone, the setlist shows 1 song; Back up → Restore the file → "0 new songs, 0 songs
updated". Old-slot migration: put a `csm:write:v1` without `id` in localStorage → reload → 1 song, reload again → still 1.
Picker-fix run: a `.mid` with a 7-note chord (C3 E3 G3 B3 D4 F4 A4) plus one F#1 → the Keys row reads "Left out: 1 note
out of range, 1 chord note the strings or the hand can't hold"; Open → the toast lists the same two counts (on main
the picker said "1 note out of range" while the toast said 2).
W3 follow-up run: Open Peg as `.mid` → "Open MIDI as tab" lists 8 parts (+1 drum part left out) → None → tick
one part, pick Bass standard ("3 notes out of range"), then Drop D + capo 2 → Open 1 part as tab → toast "Read 1 part";
Write → Bar and track shows Drop D, capo 2. Cancel loads nothing.
W3 part 3 run: serve this repo's `dist/` at `/chord-sheet-maker/` and Pro's root at `/chord-sheet-maker-pro/` on ONE
origin (the handoff is same-origin localStorage); in Pro click **Edit a tab or score in Chord Sheet Maker ↗**, pick
`tests/fixtures/songs/Steely Dan - Peg.gp4` → Write opens, toast "From Chord Sheet Maker Pro: …"; for TTP, write an envelope built
with its engine's `buildEditEnvelope` + `scoreToAlphaTex` and open `/chord-sheet-maker/?import=edit`.
W3 part 2 run: Write → New tab · Guitar → MIDI keyboard → Record from bar 1 → after the count-in send note
messages stamped `data-take-start + k·500` (the counter's attribute) → Stop → `4:64 4:65 4:67 4:69 | 2:72 r2`.
W3 part 1 run: Open a `.mid` (e.g. AlphaTab's MIDI export of Peg) → Open (picker defaults) → toast "Read 8 parts…", Chart draws it;
Write → New tab · Guitar → MIDI keyboard (in Playwright: `addInitScript` replacing `navigator.requestMIDIAccess`
with a fake input, then call its `onmidimessage`) → E chord, A3, C4 → cursor on beat 4; a note below E2 → refused.

`npm test` · `npm run build` · then the real app: `npx vite preview --port 4173` and drive it with Playwright
(Chromium is pre-installed in cloud sessions) at 390×844, 820×1180 and 1366×900. The W2a run: open
`tests/fixtures/songs/Steely Dan - Peg.gp4` → Edit → arrows to bar 8 → type 7 → ⌘Z → tap a note → Insert bar → type 5 → Done →
Share → Guitar Pro (.gp); and Write → New tab · Bass → type frets → Play → reload (work is kept).
W2b part 1 run: Peg → Edit → low E, type 5 → (phone: Techniques tab) P.M., Accent ×2 (heavy) → Chord `am7` → Set
(shows Am7) → `Cxyz` → Set (refused) → Done; `boz-scaggs-lowdown.gpx` → Edit (60 bars with voice 2) → type → Done
→ Edit again → still 60.
W2b part 2 run: Peg → Edit → → (bar 2) → Bar and track: Section `Intro`, Key Bb major, repeat start + end ×2,
Ending 1, Meter 1/4 (refused in the sheet: "Bar 2 has more than 1/4"), Tempo 99, Tuning Drop D, Capo 2 → Esc → Done →
Edit: every mark is back, the same in all 8 tracks. At 390 px also: a half-typed section survives a tempo change, and
`7` pressed in the sheet types no fret.
W2b part 3 run: New tab · Guitar → 5 → (phone: Techniques) Bend full, Slide legato, Slide in from below, Grace 3 →
Set → reload (kept); `carlton-larry-emotions_wound_us_so.gp4` and `Robben Ford - Aint Got Nothin…gp` → Edit →
arrow through 120 beats, tapping the cursor's own spot on each beat with graces: the tap lands on the same beat
(23/23); empty Grace + Set clears only the cursor string's grace. Check no
horizontal overflow and no console errors. Mutation-check new ops (break them, confirm a test fails).

---

## History — the June 2026 audit/refactor session

> Kept for the record. Parts B–D below were the plan for the **"Open in Pro"** handoff; that shipped long ago
> (`csm:handoff:v1`, see `HANDOFF-CONTRACT.md`) and the app's role has since changed to the editor above. Line
> counts and test counts below are from June 2026.

**Repo:** `quantumq1981/chord-sheet-maker` (this app)
**Companion:** `quantumq1981/chord-sheet-maker-pro` (the "Pro" presentation app)
**Written:** end of the audit/refactor session, for a follow‑up **double‑repo session** that has *both* repos in scope.
**Purpose:** (1) capture everything done to this app in this session, and (2) record the two‑app integration analysis and the agreed plan, so the next session can execute the merge/handoff work with full context.

> Next session: read this top‑to‑bottom, then reconcile it against the **latest `CLAUDE.md` in `chord-sheet-maker-pro`** (the user will bring it in). This brief is the chord‑sheet‑maker side of the picture; Pro's CLAUDE.md is the other half.

---

## Part A — State of `chord-sheet-maker` after this session

Started from the performance/architecture audit in `docs/PERFORMANCE_AUDIT.md` (PR #215) and executed it. **10 PRs merged.** All green at each step: `tsc -b` clean, `vite build` clean.

| Area | PR(s) | Result |
|---|---|---|
| Audit (document) | #215 | `docs/PERFORMANCE_AUDIT.md` |
| Perf: transpose cache + debounce, rehearsal‑mark reflow batching, GP `O(beats²)→O(beats)` | #216 | 3 real bottlenecks fixed |
| Perf: parallelize OSMD PDF page rasterization (`Promise.all`) | #217 | faster multi‑page PDF |
| Extract pure SVG/canvas/PDF helpers → `src/utils/svgRaster.ts` | #218 | App.tsx −180 lines |
| Extract OSMD lifecycle → `src/hooks/useOsmd.ts` | #220 | render effect + zoom isolated |
| Extract transpose state+pipeline → `src/hooks/useTranspose.ts` | #222 | debounced transpose isolated |
| Extract shared PDF page‑assembly → `src/services/exportService.ts` (`fitContain`, `canvasesToPdfBlob`) | #223 | de‑duped 3 PDF paths |
| Tests for `useTranspose` + `svgRaster` | #224 | locked in extracted behavior |
| Opt‑in **Vector PDF (beta)** → `src/services/vectorPdf.ts` (pdfkit + svg‑to‑pdfkit, lazy‑loaded) | #225 | resolution‑independent export |
| Promote native **Print / Save as PDF** as the primary PDF path; fix A4 `@page` bug | #226 | best‑fidelity mobile export |

**Metrics now (on `main`):**
- `src/App.tsx`: **~2,896 lines** (down from ~3,129 at session start; core logic moved into hooks/services).
- **380 tests passing** (up from 358), 16 test files.
- New deps: `pdfkit`, `svg-to-pdfkit` (+ `@types/pdfkit`); they ship only in the lazily‑loaded `vectorPdf` chunk.

**New modules created this session (the extracted, testable core):**
```
src/utils/svgRaster.ts        SVG→canvas→PDF raster helpers (pure)
src/hooks/useOsmd.ts          OSMD instance + render effect + zoom/fitWidth
src/hooks/useTranspose.ts     transpose state + debounced MusicXML transpose
src/services/exportService.ts fitContain + canvasesToPdfBlob (raster PDF assembly)
src/services/vectorPdf.ts     svgsToVectorPdfBlob (opt-in vector PDF, lazy)
docs/PERFORMANCE_AUDIT.md     the original audit
```

**PDF export model now (notation mode):**
1. **Print / Save as PDF** — *primary/recommended.* Uses the browser's native print engine on the live OSMD SVG ⇒ true vector, correct fonts/glyphs, no JPEG loss. On iOS: Print → **Save to Files**. Highest fidelity; no extra pipeline.
2. **Quick PDF** — raster (canvas→JPEG→jsPDF) one‑tap download; reliable fallback, good on desktop.
3. **Vector PDF (beta)** — in‑app pdfkit/svg‑to‑pdfkit; crisp/selectable/small but fonts are substituted and clip‑paths/filters may differ.

**Open item (needs a human with a browser):** the Vector PDF (beta) visual fidelity on complex scores is unverified (no browser here). The jsdom smoke test only asserts a valid `%PDF-`. If native Print proves great on mobile, the beta is largely a desktop convenience — consider hiding it on mobile or registering OSMD's real fonts to improve it.

---

## Part B — Two‑App Diagnostic (chord-sheet-maker vs chord-sheet-maker-pro)

The Pro repo was cloned read‑only and compared. **The two apps are siblings from a common ancestor that have drifted** — both `package.json` files are still named `chord-sheet-maker`.

### Drift: every shared "core" file exists in both and has diverged
| Shared core file | this app | Pro | note |
|---|---|---|---|
| `ingest/sniffFormat.ts` | 270 | 363 | drifted |
| `parsers/chordProParser.ts` | 373 | 617 | drifted |
| `models/ChordChartModel.ts` | 75 | 110 | **two non‑matching chart models** |
| `renderers/ChordChart.tsx` | 266 | 435 | drifted |
| `converters/musicXMLtochordpro.ts` | **1645** | **3** | Pro stubbed it; took the `canonicalChart`/CSMPN route |

**Consequence:** double maintenance + correctness drift (a parser/model fix in one app is not in the other), and capability fragmentation (a user gets a different tool depending on which URL they open).

### Who owns what today (empirical)
**Only in `chord-sheet-maker` (this app):**
- AlphaTab **Guitar Pro** rendering + `guitarProConverter`; VexFlow guitar tab (`musicXMLtoVexFlow`).
- The mature **MusicXML→ChordPro** engine (1,645 lines) and the **optimized transpose engine** (`transposeMusicXML`, cached/debounced).
- Clean **hooks** (`useOsmd`, `useTranspose`) + `svgRaster` + `vectorPdf` + `rehearsalMarkLayout`; OMR client (`services/omrApi.ts`).
- The real **test coverage** (380 tests).

**Only in `chord-sheet-maker-pro`:**
- Much richer **ingestion**: UGPro PDF importer, SVG importer, OEMER image OMR, NotaGen bridge, ABC parser, PDF text extraction, `importQuality` / `batchImportDiagnostics`.
- A real **`canonicalChart`** model + `chordNormalizer` (canonical normalization layer).
- **CSMPN fake‑book** generation (`csmpnParser`, `musicXmlToCsmpnFakebook`, `serializeChordPro`).
- **Slash / LilyPond** notation (`chordSlashML*`, `SlashNotationView`).
- The actual fake‑book PDF **presentation** (reference PDFs live in `pro/src/`).

> Net: it is **not** a clean "this = front‑end, Pro = back‑end" split today — both apps independently re‑built ingest, convert, and render. Pro is broader on ingestion + presentation + canonical/CSMPN; this app is stronger on GP/AlphaTab/tab + transpose + code quality/tests.

### The key enabler
Both deploy under **`quantumq1981.github.io`** → **same browser origin** → they can share `localStorage`/IndexedDB and hand off via a link with **no file download and no backend**.

---

## Part C — Integration Strategy & Recommendation

**Anoint a canonical interchange format = CSMPN** (both apps already speak it; it's Pro's specialty), with ChordPro/MusicXML as fallbacks.

Three packaging shapes:

- **A. Shared core package (monorepo), two thin apps.** Extract the common `sniffFormat` / parsers / `ChordChartModel` / converters / transpose into one `@csm/core`; both apps import it. *Permanently kills the drift.* Medium–Large; spans both repos.
- **B. Canonical contract + same‑origin handoff (keep both apps).** This app = normalize/transpose/format → emits canonical; Pro = canonical → fake‑book/perform. Add a one‑tap **"Open in Pro"** handoff via shared `localStorage`. Fast, low‑risk; fixes the *workflow* now, not the duplication.
- **C. Merge into one app, two modes** (Import/Format ↔ Perform/Library). Best UX, biggest lift; merge target is likely **Pro** (it owns presentation), folding in this app's GP/AlphaTab + transpose + hooks/tests.

**Recommended sequence: B → A**, with **C** as the eventual destination only if a single product is desired. B delivers "one‑sitting" efficiency immediately; A stops the maintenance bleed.

### Proposed runtime handoff contract (the "Open in Pro" feature)
- **Storage key:** `csm:handoff:v1` in `localStorage` (shared origin).
- **Deep link:** open `/chord-sheet-maker-pro/?import=handoff`.
- **Payload envelope:**
  ```json
  {
    "v": 1,
    "source": "chord-sheet-maker",
    "createdAt": "<ISO-8601>",
    "title": "...", "artist": "...",
    "transposeSemitones": 0, "enharmonic": "auto",
    "formats": { "csmpn": "...", "chordpro": "...", "musicxml": "..." }
  }
  ```
- **Default:** hand off the **current, transposed** chart (the prepared key), CSMPN primary.
- **Sender (this app):** serialize current chart → write key → navigate to the deep link. *(In scope for this repo.)*
- **Receiver (Pro):** on load, if `?import=handoff` or the key is present → read envelope → ingest best available format → **delete the key**. *(Needs the double‑repo session.)*
- **Testing note:** works on the deployed Pages sites (same origin). Two local dev servers are *different* origins, so verify against deployed builds or a combined dev server.

---

## Part D — Next steps for the double‑repo session

1. **Reconcile this brief with `chord-sheet-maker-pro/CLAUDE.md`** (the user will provide the latest). Confirm Pro's current ingest/canonical/CSMPN reality matches Part B.
2. **Lock the canonical format** (CSMPN schema/version) and the handoff envelope above; write it as a shared `HANDOFF-CONTRACT.md` referenced by both repos.
3. **Build the handoff (Option B) end‑to‑end:** sender in this app, receiver in Pro; verify the round trip on the deployed origin.
4. **Then start Option A:** extract `@csm/core` (sniffFormat, parsers, `ChordChartModel`, converters, transpose) to kill the drift. Decide canonical owners for each drifted file (e.g., this app's transpose engine and MusicXML→ChordPro engine; Pro's canonicalChart/CSMPN/ingest).
5. **Backport opportunities to flag:** this app's optimized transpose + AlphaTab GP rendering + vector/print work → Pro; Pro's UGPro/OMR/CSMPN/slash ingest → shared core.
6. **Mobile/stage roadmap (separate track, mostly Pro's domain):** offline PWA + `useWakeLock`, IndexedDB song library + setlists, full‑screen Performance Mode (dark, tap‑zones, Bluetooth pedal via the existing `keydown` handler). See the session chat for detail.

---

## Appendix — where things live in this app
- Entry/orchestration: `src/App.tsx` (still large; further slices possible but not required).
- Hooks: `src/hooks/useOsmd.ts`, `src/hooks/useTranspose.ts`.
- Services: `src/services/exportService.ts` (raster PDF assembly), `src/services/vectorPdf.ts` (vector, lazy), `src/services/omrApi.ts`.
- Converters: `src/converters/{musicXMLtochordpro,transposeMusicXML,guitarProConverter,musicXMLtoVexFlow,chordSymbolParser,xmlIntakeAnalyzer}.ts`.
- Parsers/ingest: `src/parsers/chordProParser.ts`, `src/ingest/sniffFormat.ts`.
- Renderers: `src/renderers/{ChordChart,VexFlowTabRenderer,AlphaTabRenderer}.tsx`.
- Utils: `src/utils/{svgRaster,rehearsalMarkLayout,...}.ts`.
- Tests: `src/**/__tests__/` (380 tests).
- Audit: `docs/PERFORMANCE_AUDIT.md`. This brief: `docs/SESSION-HANDOFF-AND-INTEGRATION.md`.
