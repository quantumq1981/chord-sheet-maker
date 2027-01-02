# Hand-offs between the apps, early notes

> Moved word for word out of `CLAUDE.md` on 2027-01-02. It records what was true when each section was written;
> where it differs from `CLAUDE.md` or the code, those win. File paths are from the top of the repo.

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
