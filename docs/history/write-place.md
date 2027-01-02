# The shell and the Write place

> Moved word for word out of `CLAUDE.md` on 2027-01-02. It records what was true when each section was written;
> where it differs from `CLAUDE.md` or the code, those win. File paths are from the top of the repo.

# CLAUDE.md — chord-sheet-maker

Last updated: 2026-12-31 (family contract 1.3.0: live stores + `band-notes.js`, last section; before that 2026-12-29: family contract 1.2.0: short paths on bandmaverickpro.com, see `docs/HANDOFF-CONTRACT.md` → "Two addresses"; never write another app's path by hand, use `channelUrl`; before that 2026-12-28: Save to Band Maverick Pro; family contract 1.1.0 + the shared inbox back to Band Maverick Pro; startup: the big libraries load on demand, first page 1.6 MB → 150 KB; before that 2026-12-25: Practice audio rebuilt for sound quality: rendered ahead in a worker, the file itself at normal speed, exact pitch, limiter, waveform loops, speed trainer; before that 2026-12-23: Find free music in Practice audio, Practice audio in Chart; before that 2026-12-21: typed family contract `src/family/familyContract.ts`, vendored into Band Maverick Pro — the family hub; before that 2026-12-13: Read a page in TTP Scan — `ttp:decode:v1` intent "scan"; W6 part 2 recorded audio → tab: Basic Pitch in a worker; W6 part 1 live mic; W5 Type chords + Ask)

---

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

## FAMILY-DESIGN: row K — one Key control (2026-12-18)

Tab Translator Pro fused its key controls (choosing a key transposes; renaming the written key is a separate, labelled
correction; edited chords marked ✎, never "*"). `docs/FAMILY-DESIGN.md` §5 gained row **K** (identical in all three repos).
Pending here: check Write / Chart for the same split before adding a key picker. No behaviour change in this commit.
