# W4 Library — design (approved 2026-12-12)

## Why
Write keeps exactly one piece of work (`localStorage["csm:write:v1"]`); Chart → Edit, New and a `csm:edit:v1`
arrival replace it (only a toast Undo keeps the old one). The owner wants a working library of the tabs they write
or fix, and setlists to run through them in order at rehearsal or a gig. Library is the family's fourth place
(`FAMILY-DESIGN.md` §1: Open · Chart · Write · Library).

## Goals
- Every piece of Write work is a Library song that saves itself while you edit; New / Edit / an incoming score
  start a new song instead of overwriting.
- Songs: search (title, artist), newest first, each row title · tracks · bars · date; tap = open in Write;
  per-song Open in Chart, Duplicate, Rename, Delete (hidden at once, Undo in a toast, committed when it ends).
- Setlists: create, rename, delete (Undo); add songs ("Add to setlist…"); move up / down; remove;
  Play set → first song in Chart with a Previous / Next bar ("3 of 12").
- Back up (one `.json` with songs + setlists) and Restore (merge, Undo).
- Offline, nothing leaves the device; family layout rules (bottom bar < 1024 px, left rail ≥ 1024 px, 44 px targets,
  toasts not confirm/prompt).

## Non-goals
- Opened files (Guitar Pro / MusicXML / ChordPro looked at in Chart) do NOT join the Library — owner's decision.
- No sync between devices or apps; setlists stay per app (Pro's hold chord charts).
- No per-song transpose in setlists (Write work has strings/frets; transposing tab is not a setlist concern).

## Anti-goals
- Losing work: a failed save must never delete or blank a stored song; a corrupt record is skipped, not fatal.
- A restore that silently replaces songs.

## Approaches
| | How | Trade-off |
|---|---|---|
| **A (chosen)** | The editor's own `EditScore` JSON (+ cursor) per song in IndexedDB; Chart gets GP bytes made on open (`editToGpBytes`) | Exact (bends, graces, voice 2, cursor); no size cap worth worrying about |
| B | Store GP7 bytes | Lossy: GP7 reduces bend curves (`gpForm`); Write would re-read via `fromAlphaTab` |
| C | localStorage JSON | ~5 MB cap; a 9-track score is hundreds of KB |

## Shape (builder's calls)
- Pure core `src/library/` (headless, vitest): record type + validation, list/search/sort, setlist ops,
  backup build/parse/merge; a storage layer over an injected backend (IndexedDB in the app, in-memory in tests).
  The existing `csm:write:v1` work is migrated into the Library once on first load (then the key is cleared).
- Saves are debounced (≈ 600 ms after the last edit) and per song id; Write keeps working if storage fails.
