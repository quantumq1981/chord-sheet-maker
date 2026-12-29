# Chord Sheet family — shared design rules

> **The same file lives in all three repos** (`chord-sheet-maker-pro`, `chord-sheet-maker`,
> `Tab-Translator-Pro`, each at `docs/FAMILY-DESIGN.md`). Change all three together, in one
> session with the three repos attached.
>
> Written 2026-11-29. Design canvas: https://claude.ai/artifact/V6cspD2hdxLg4nRr7UEy3Q
> (private to the owner; share it from the canvas's Share menu).

The three apps are one product: **recognize → normalize → finish**. A user moves between
them in one browser tab (same origin, same-origin `localStorage` handoffs), so every UI
change in one app is checked against the other two before it ships.

| App | Stage | Theme | Redesign status (2026-11-29) |
|---|---|---|---|
| Tab Translator Pro | Recognize | Stage (dark) | Built, steps 1–5 (`docs/UX-REVIEW-2026-11-26.md`, canvas https://claude.ai/artifact/7j9FDiGxFMAkbxWX2kmJHE) |
| Chord Sheet Maker | **Write** — the family's score & tab editor (was "the lab") | Desk (light) | Shell (W1) and hand editing (W2a) built 2026-12-02; notation extras + MIDI in next. Canvas https://claude.ai/artifact/UeA7ksxMqGLf4sEYtdbAAs |
| Chord Sheet Maker Pro | Finish (the stage) | Desk + planned Stage | Quick fixes in PR #387; phases 2–6 in `docs/UI-REDESIGN-HANDOFF.md` (Pro repo), canvas https://claude.ai/artifact/5rGqwUibb4sHQ81qMrzKJ9 |

Handoffs (spec: `chord-sheet-maker/docs/HANDOFF-CONTRACT.md`): `csm:handoff:v1` (chart → Pro,
optional `parts[]`, `Tempo Map:`), `ttp:decode:v1` (raw file → Tab Translator, optional
`intent: "link"`), `csm:lyrics:v1` (lyrics → Pro Perform Lyrics).

---

## 1. One name per thing

Use the family name. Tab Translator Pro already uses all of them except "Chart settings".

| Thing | Family name | Notes |
|---|---|---|
| Bring a file in | **Open** | One drop zone; the file type is read from its bytes (TTP `sniffFile`, Pro `sniffBinaryMusicExt`). The format list goes under "How it works". |
| The chart | **Chart** | Views are tabs on the chart (TTP: Chart · Grid · Tab · Lyrics; Pro: Fake book · Slash-Rhythm · Tab · Lyrics). |
| Editing | **Edit** | A toggle on the chart, not a place of its own. |
| The app's own job | **Listen** (TTP) / **Write** (Chord Sheet Maker) / **Perform** (Pro) | The one place that differs between apps. Write is the hand editor (notation + tab, MIDI in/out); in TTP and Pro, editing stays an **Edit** toggle on the chart. |
| Saved songs | **Library** | Songs + setlists (+ Backup in Pro and Chord Sheet Maker). In Chord Sheet Maker a song is a tab written or edited in Write; opened files don't join. |
| Send or save out | **Share** | One sheet, grouped by what each row is for (§3). Not "Export". |
| Chart look | **Chart settings** | Sliders icon on the chart toolbar; groups differ per app. |
| A tapped chord | **Chord sheet** | Bottom sheet: notes + intervals, match %, Hear it, Change chord, Could also be, diagrams. |
| Messages | **Toast** | Undo on anything destructive. No `alert` / `confirm` / `prompt`. |
| Rare tools | **Tools** (Pro) / folded **Advanced** (inside a sheet) | Grouped by job, never a global "power mode" and never behind a PIN. |

**Places on screen, every app:** Open · Chart · (Listen, Write or Perform) · Library. Bottom bar below
1024 px, left rail at 1024 px and up. Pro's Capture → Open, Prepare → Chart, Perform stays,
Setlist moves to Library. **Decided by the owner, 2026-11-29.**

## 2. Two themes, one brand

**One orange (2026-12-29):** `#ff6f1a`, the landing page's and the logo's. On Desk, text uses the same hue darkened (`#ad4000`, 4.7:1).
The old rust `#b8350f` and `#ff6b35` were two other hues; don't bring them back.

**`family-brand.css`** holds what must look identical: the orange pair, radii (cards 16 px, controls 12 px; pills only for transport,
chips and the nav's highlight), the app-name style (`.bmp-title`, Archivo; `.bmp-pro` = the logo's PRO pill) and the four-places bar
(`.bmp-nav`). The same bytes in all three repos (`family-brand.css` in Pro and TTP, `src/family-brand.css` in the lab), SHA-256
`07fba22b5e648235d2a42a95c5569d718a98b79b1b7ea80c15f09e3400778a94`; each repo's tests check it against this line.

The surface tokens live in each app (`index.html` `:root` in Pro, `src/styles.css` in the lab,
the `C` object in `TabDecoderPro.tsx`). Do not add a third palette.

| Role | Desk (writing, paper, print) | Stage (dim rooms, audio) |
|---|---|---|
| Ground | `#e8e4d8` | `#0b0b0f` |
| Chrome / panel | `#faf8f2` | `#17171d` |
| Paper / raised | `#ffffff` | `#22222b` |
| Line | `#d3c9b3` | `#33333d` |
| Text | `#20201c` | `#efe9dc` |
| Muted | `#6c6656` | `#9aa0a6` |
| Brand (text, icons, rings) `--bmp-accent` | `#ad4000` | `#ff6f1a` |
| Brand fill (main button, PRO pill) `--bmp-orange`, always with `#0b0b0f` text | `#ff6f1a` | `#ff6f1a` |
| Brand tint / chord | `#f0ddd0` | `#ffd9c7` |

- Pro's planned **Stage theme** = the Stage column exactly (a CSS-variable swap).
- **Colour roles, one job each:** orange = the main action and whatever is active or selected. Cyan `#57d1d6` (Stage) = links and
  information: cross-app links, jump-to-time, the focus ring. Green `#98c379` = on, done or ready. Amber `#e9a24b` = unsure, check this.
  Red `#e06c75` = errors and delete. A colour without one of these jobs goes.
- **Print is always black on white**, in every app and theme.

**Button tiers:** Primary (brand fill, one per screen — usually Share) · Secondary (ink outline —
Open) · Quiet (regular weight, everything else) · Transport (ink pill, playback only).

**Type has four jobs:**
0. App names: `BMP Poster` (Archivo 900, 75 % wide; the landing page's headline cut), 4 KB inside `family-brand.css`. Nothing else uses it.
1. Interface text: the system font (`system-ui, -apple-system, …`). Pro's Helvetica and the lab's Inter move to it.
2. Chord names in interface lists, the review list and the chord-sheet header: Space Mono.
3. The fake-book sheet: the user's paper fonts (EB Garamond, Patrick Hand SC, Kalam). Never used for interface text.

**Icons:** one inline stroke-SVG set (24 px box, 2 px stroke, round caps and joins), the same
path data in every repo. No emoji as icons, and none in labels. Core set: Open, Chart, Listen, Perform, Library,
Share, Chart settings, Tuner, Play, Loop, Close, Tools, Write. Path data lives in Pro's
`icons.js` (`PATHS`) and is copied verbatim to the lab's `src/shell/icons.ts`; TTP takes the same paths.

**Motion and cost (iPad/iPhone first):** 120 ms on interface elements only; transform and
opacity only; off under `prefers-reduced-motion`. No `backdrop-filter`, animated shadows or
gradients, canvas backgrounds, or new web fonts (the app-name font above is the one exception).

**Touch and access:** 44 × 44 px targets under `pointer: coarse`; tabs are real tablists
(`aria-selected`), toggles carry `aria-pressed`, selection is never colour alone; visible
`:focus-visible` ring; no on-screen text below 12 px.

## 3. Share sheet order

Same order in every app; the first row is the app's main output.

1. **Main output** — TTP: *Open in Chord Sheet Maker Pro*. Pro: *Print or save as PDF* (+ Fit on one page). Lab: *Open in Chord Sheet Maker Pro*.
   Second row in every app: ***Save to Band Maverick Pro*** — an editable copy plus what Stage Mode shows, to the family's shared inbox
   (`HANDOFF-CONTRACT.md`, `blhq:inbox:v1`). The row says when the work still knows the song it came from.
2. **Quick** — PDF file · Image · Copy text (Pro adds *Add to a setlist*; the lab adds *Link a recording*).
3. **For notation apps** — MusicXML, MIDI, AlphaTex / Fake book.
4. **As text** — ChordPro, ABC.
5. **Advanced** (folded) — CSMPN, ChordSlashML, SVG and the rest.

Each row says what it is for in one short line. Format names stay as accessible names.

## 4. Crossing between apps

- A row that leaves the app: name + ↗, then one line saying where it opens, what happens there and that it comes back ("Opens there with
  your score, reads the chords from a recording of it, then sends the chart back"). In Pro these rows have their own group, *In the other apps*.
- **About** in every app lists the suite in this order, from the contract's names and paths: Band Maverick Pro, Tab Translator Pro,
  Chord Sheet Maker, Chord Sheet Maker Pro ("You are here").
- The arriving app opens on **Chart**, with a toast naming the sender and **Undo**.
- The look changes theme on arrival; the words do not.
- Pro's **Open** offers "Read a tab or score with Tab Translator Pro" and "Link a recording to
  this score" (`ttp:decode:v1`) next to its own file picker, not buried in a menu.

## 5. Order of work

| # | Repo | Step |
|---|---|---|
| F | all three | This file + CLAUDE.md links. ✅ 2026-11-29 |
| 2 | Pro | Chart-first iPad portrait + phone; the four places Open · Chart · Perform · Library (decided 2026-11-29) ✅ 2026-11-29 |
| 4 | Pro | One Share sheet in the §3 order (handlers unchanged) ✅ 2026-11-29 |
| 3 | Pro | Song details as chips writing the header lines ✅ 2026-11-29 |
| 5 | Pro | Tools menu + Library; Settings → Chart settings. Advanced and the power-mode PIN are retired (decided 2026-11-29): every tool is in Tools, no PIN ✅ 2026-11-29 |
| 6 | Pro | Polish: tiers, paper sheet, Stage theme, toasts instead of `confirm` / `prompt`, icon set ✅ 2026-11-30 |
| 7 | Pro | Chord sheet (re-vendor `recognitionEngine.mjs` for `readChord` first) |
| — | TTP | "⚙ Settings" → "Chart settings"; icons from the shared paths; toast naming Pro on a decode/link arrival |
| W1 | Lab | Shell: Open · Chart places, one Share sheet (§3, adds Guitar Pro · MIDI · AlphaTex), Chart settings sheet, system font, shared icons, AlphaTab playback ✅ 2026-12-02 |
| W2a | Lab | **Write**: the Write place — cursor on the AlphaTab score, fret keypad (two-digit frets), lengths and dots, rests, insert/delete beats and bars, undo/redo, blank templates (guitar, Drop D, 7-string, bass), Chart → Edit and Done → Chart ✅ 2026-12-02 |
| W2b | Lab | Write extras: techniques, chord symbols, repeats and endings, sections, meter/key changes, tuning and capo per track ✅ 2026-12-12 (bends, slides and grace notes too) |
| W3 | Lab · TTP · Pro | MIDI in: Web MIDI step entry + live take (Chrome/Edge/Firefox; Safari has no Web MIDI), MIDI file import, `csm:edit:v1` "Edit in Chord Sheet Maker" from TTP (its tab as AlphaTex) and Pro (a picked score file) ✅ 2026-12-12 |
| W4 | Lab | **Library**: every piece of Write work is a song that saves itself (opened files don't join); search, open in Write or Chart, duplicate, rename, delete with Undo; setlists with order and Play set (Chart + Previous / Next); Back up / Restore (one `.json`) ✅ 2026-12-12 |
| W5 | Lab | **Fast entry**: Type chords — a typed progression (bars, holds, repeats, sections) voiced on the track's strings and played in a pattern, one undo ✅ 2026-12-13; Ask — plain English → the same validated edits, with the user's own Claude key ✅ 2026-12-13 |
| W6 | Lab | **Audio in**: live mic into the take (single notes, real time; Safari too) ✅ 2026-12-13, then a recorded file → tab + chord names in the browser ✅ 2026-12-13; full mixes stay TTP's |
| K | TTP · Pro · Lab | **One Key control**: choosing a key MOVES the chords there (the step from the written key shown, − / + a semitone); naming the written key without moving anything is a separate, labelled correction ("Written in", Chart settings). An edited chord is marked ✎, never "*" ("G6*" read as G6♯). TTP ✅ 2026-12-18; Pro ✅ 2026-12-18 (the Key chip is a key picker that moves the chart, − / + and ↺ go through it, "Written in" in Chart settings renames; the transpose moves `{hybrid}` / `{tab}` / diagram frets and leaves Capo / Tuning alone); the Lab next |
| H | Band Maverick Pro · Pro · TTP · Lab | **Back to the song**: *Save to Band Maverick Pro* in every Share sheet; Band Maverick Pro asks which song it belongs to, then Stage Mode has it. The song reference travels with the work (draft, session, library) and never to another chart |
| S | Landing · TTP · Pro · Lab | **Suite look**: one orange, app names, nav bar, colour roles, no emoji, family list in About, grouped Chart settings (from the owner's design fix list of 2026-12-29) ✅ 2026-12-29. Band Maverick Pro itself (`/app/`) is still blue-led: the owner decides |

## 6. Checklist for any UI change

- [ ] Uses the family name (§1) for anything a user sees in more than one app.
- [ ] Uses the theme tokens (§2); no new colours or fonts.
- [ ] Does not change a handoff envelope without updating `HANDOFF-CONTRACT.md` and both ends.
- [ ] If the change is a pattern the other apps have too, the other repos get a matching item in §5.
- [ ] 44 px targets, focus ring, no emoji icons, reduced-motion respected, print stays black on white.
- [ ] Checked at 390 × 844, 820 × 1180 and 1366 × 900; real-device check on iPhone/iPad Safari listed as pending if not done.
