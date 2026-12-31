# → Pro Handoff Contract (v1)

Lets a sender app push the current chart to **`chord-sheet-maker-pro`** with one tap, using the fact that all three apps are served from the **same origin** (`https://quantumq1981.github.io`) and therefore share `localStorage`. No backend, no file download.

- **Senders (both implemented):**
  - `chord-sheet-maker` — the **Open in Pro ↗** button (`openInPro()` in `src/App.tsx`). `source: "chord-sheet-maker"`.
  - `tab-translator-pro` — the **→ Chord Sheet Maker Pro** button in the Chart panel (`sendToPro()` in `TabDecoderPro.tsx`). `source: "tab-translator-pro"`. Tab Translator turns a tab/PDF/Guitar Pro/MusicXML/Power Tab file into a chord chart, exports it as Pro's native **CSMPN** (`scoreToCSMPN()`), and hands it over.
- **Receiver:** `chord-sheet-maker-pro` — *implemented* (PR #288, in `index.html`'s boot path; status message is `source`-aware). Purely additive; runs only when explicitly invoked, so it cannot affect any existing Pro feature (PowerTab/.ptb, slash notation, hybrid, fake‑book, etc.).

> **Channels (all same-origin `localStorage`, one-shot):** `csm:handoff:v1` chart → Pro (`?import=handoff`, optional `parts[]`) · `ttp:decode:v1` raw file → Tab Translator Pro (`?import=decode`, optional `intent: "link"` | `"scan"`) · `csm:lyrics:v1` lyrics → Pro Perform Lyrics (`?import=lyrics`) · `csm:edit:v1` a score or tab → Chord Sheet Maker's Write (`?import=edit`). CSMPN may carry a `Tempo Map:` header.

> The `source` field is informational only — the receiver keys off `formats` (priority `csmpn → chordpro → musicxml`), so **any** app that writes a valid v1 envelope and opens Pro with `?import=handoff` is interoperable. New senders just pick a unique `source` string.

---

## The contract

- **Storage key:** `localStorage["csm:handoff:v1"]`
- **Trigger param:** Pro is opened at `…/chord-sheet-maker-pro/?import=handoff`
- **Envelope (JSON):**
  ```json
  {
    "v": 1,
    "source": "chord-sheet-maker",
    "createdAt": "<ISO-8601>",
    "title": "Song Title",
    "transposeSemitones": 0,
    "enharmonic": "auto",
    "formats": {
      "csmpn":   "…CSMPN fake-book source…",
      "chordpro":"…ChordPro…",
      "musicxml":"…raw MusicXML…"
    }
  }
  ```
- **Format priority for the receiver:** `csmpn` → `chordpro` → `musicxml`. CSMPN is Pro's native source, so prefer it. `musicxml` is omitted by the sender when the score is large (> ~1.5 MB) to stay within the localStorage quota; CSMPN/ChordPro always go through.
- The chart is handed off **already transposed** (the prepared key); `transposeSemitones`/`enharmonic` are informational.

---

## Sender (this app) — already implemented
`openInPro()` in `src/App.tsx`:
1. Builds `formats` from the current mode (chord‑chart → `serializeChordProFromDocument` + `buildCsmpnFromChartDocument`; notation/tab → `convertMusicXmlToChordPro` in default + `fakebook` modes → `buildCsmpnFakeBookSource`; GP/AlphaTab → `gpChordProText`).
2. `localStorage.setItem("csm:handoff:v1", JSON.stringify(envelope))`.
3. `window.location.assign(`${origin}/chord-sheet-maker-pro/?import=handoff`)` (same‑tab nav, mobile‑safe).

---

## Receiver (Pro) — drop‑in for `index.html`
Add this **once**, early in Pro's boot (after `parseCSMPN` / the import pipeline and the source `<textarea>` exist). It is inert on every normal load — it only acts when `?import=handoff` is present, and it clears the key immediately so a refresh won't re‑import.

```js
// CSM → Pro handoff receiver (additive; safe no-op unless ?import=handoff present)
(function consumeCsmHandoff() {
  try {
    var params = new URLSearchParams(window.location.search);
    if (params.get('import') !== 'handoff') return;

    var raw = localStorage.getItem('csm:handoff:v1');
    localStorage.removeItem('csm:handoff:v1'); // one-shot
    if (!raw) return;

    var env = JSON.parse(raw);
    if (!env || env.v !== 1 || !env.formats) return;
    var f = env.formats;

    // Prefer CSMPN (native), then ChordPro, then MusicXML.
    // Pro's importers don't populate the editor themselves, so funnel every
    // path through a CSMPN string and load it the way Pro's file-import
    // handlers do (set source value → extractHeaderFromText → updatePreview).
    var csmpn = null;
    if (f.csmpn) {
      csmpn = f.csmpn;                                   // CSMPN is Pro's source language
    } else if (f.chordpro && typeof importChordPro === 'function') {
      csmpn = importChordPro(f.chordpro);               // importChordPro() RETURNS CSMPN text
    } else if (f.musicxml && typeof importMusicXML === 'function') {
      var song = importMusicXML(f.musicxml);            // importMusicXML() RETURNS a SongModel
      if (song && typeof song.toCSMPN === 'function') {
        csmpn = song.toCSMPN({ barsPerRow: (typeof fbSettings === 'object' && fbSettings && fbSettings.barsPerRow) || 4 });
      }
    }
    if (csmpn) {
      var srcEl = document.getElementById('source');    // Pro's source textarea id
      if (srcEl) { srcEl.value = csmpn; }               // full source; the preview hides lyrics itself
      if (typeof extractHeaderFromText === 'function') extractHeaderFromText(srcEl ? srcEl.value : csmpn);
      if (typeof updatePreview === 'function') updatePreview();  // re-render
    }

    // Optional: strip the query param so a manual refresh is clean.
    history.replaceState(null, '', window.location.pathname);
  } catch (e) {
    /* never let the handoff break a normal load */
    console.warn('CSM handoff skipped:', e);
  }
})();
```

**Wire‑up notes — confirmed against Pro (PR #288):**
- **Source textarea id:** `source` — `document.getElementById('source')`.
- **Preview refresh:** `updatePreview()` (`renderer.js`).
- **ChordPro import:** `importChordPro(text)` (`importPipeline.js`) — **returns a CSMPN string**; set it as the source value.
- **MusicXML import:** `importMusicXML(xml)` (`importPipeline.js`) — **returns a `SongModel`**, not editor text. Call `song.toCSMPN({ barsPerRow })` to get the CSMPN string. (Do **not** rely on `importMusicXML()` populating the editor — it doesn't.)
- Pro's file-import handlers load CSMPN via `source.value` → `extractHeaderFromText()` → `updatePreview()`; the receiver mirrors that flow for every format. (Since 2026-08-18 Pro stores the **unfiltered** CSMPN, so `; lyric` lines survive for Lyrics / Perform Lyrics; `updatePreview()` hides them when *Include lyrics* is off. Earlier versions of this snippet ran `filterLyricsLines()` first, which threw the lyrics away.)
- If the CSMPN path should also run `expandCSMPNRepeats` or seed Fake Book settings, do that here — but keep it inside this isolated IIFE.
- This adds an entry point and modifies **no** existing trigger, so PowerTab and every other feature are unaffected.

---

## Optional `parts[]` — one chart per instrument (2026-10-25)

An additive field on the **same** `v:1` envelope. A sender charting several instruments from one
recording (Tab Translator Pro's stems panel → **→ Chord Sheet Maker Pro (all parts)**) adds:

```json
{
  "v": 1,
  "source": "tab-translator-pro",
  "title": "Song Title",
  "formats": { "csmpn": "…the band chart…" },
  "parts": [
    { "name": "Guitar", "role": "other", "formats": { "csmpn": "Title: Song Title — Guitar\n…" } },
    { "name": "Bass",   "role": "bass",  "formats": { "csmpn": "Title: Song Title — Bass\n…" } }
  ]
}
```

- **`formats` stays the primary chart** (the band chart). A receiver that doesn't know `parts`
  loads that chart and ignores the rest, so the envelope version does **not** change.
- Each part: `name` (display), `role` (informational — `other`/`guitar`/`bass`/`vocals`/`piano`…),
  `formats.csmpn` (required; a part without it is skipped). At most **16** parts are read.
- Every part is charted on the **same beat grid and tempo**, so bar numbers line up across parts.
- **Receiver (implemented):** `chord-sheet-maker-pro` `handoffParts.js` (`window.HandoffParts`,
  pure): `normalizeParts(env)` validates; `mergePartsIntoLibrary(library, parts)` upserts each part
  into the song library by its CSMPN `Title:` line (else `"<title> — <name>"`), replacing an entry
  with the same title. `consumeCsmHandoff` runs it only **after** the primary chart has loaded and
  lists the saved parts in the status line. There is no part switcher yet: parts are separate
  library songs, one **Load** away.

---

## CSMPN `Tempo Map:` header (2026-10-25)

Charts made from a recording may carry a tempo that moves. The sender writes the usual `Tempo:`
line (the opening tempo) **plus** a map:

```
Tempo: 117.6
Tempo Map: 1=117.6 9=119.2 17=118.4
```

- `bar=bpm` pairs (♩ per minute, floats allowed), space-separated, in bar order; each change takes
  effect at the **start** of that bar (changes sit on bar lines). Bar 1 is the first bar of the chart.
- It is a header line, never a bar. Readers that don't know it should ignore it like any unknown
  `Key: value` header.
- **Writer:** Tab Translator Pro (`scoreToCSMPN`), only when the performance tempo actually changes.
- **Reader:** Chord Sheet Maker Pro — `parseTempoMap` (`csmpnParser.js` + `src/parsers/csmpnParser.ts`)
  → `doc.tempoMap`; playback (`audioPlayback.js`) and MusicXML export (`renderer.js`, `<sound tempo>`)
  follow it bar by bar.
- **chord-sheet-maker** writes CSMPN (`buildCsmpnFakeBookSource`, `buildCsmpnFromChartDocument`) but
  never reads it, so it needs no change; its own charts carry a single `Tempo:`.

---

## Lyrics handoff — `csm:lyrics:v1` (→ Pro Perform Lyrics, 2026-09-16)

A third same-origin channel: a clean **lyrics-only** sheet for Pro's auto-scrolling stage view.

- **Storage key:** `localStorage["csm:lyrics:v1"]`
- **Trigger param:** Pro is opened at `…/chord-sheet-maker-pro/?import=lyrics`
- **Envelope (JSON):**
  ```json
  {
    "v": 1,
    "source": "tab-translator-pro",
    "createdAt": "<ISO-8601>",
    "title": "Song Title",
    "artist": "Artist",
    "lyrics": "VERSE 1\nfirst line\nsecond line\n\nCHORUS\n…"
  }
  ```
- `lyrics` holds section headers (UPPERCASE) and stanzas only, blank line between stanzas and
  sections, **no title line** — `title` / `artist` ride as their own fields.
- **Sender (implemented):** `tab-translator-pro` Lyrics → Import → **🎤 Perform on Chord Sheet Maker
  Pro** (`sendToPerform` in `LyricsImport`, after it strips the chords from a chords-over-lyrics or
  ChordPro sheet).
- **Receiver (implemented):** `chord-sheet-maker-pro` `consumeLyricsHandoff` in `index.html`: reads
  and clears the key once, strips the query param, opens Perform Lyrics seeded with the words, title
  and artist. Wrapped in try/catch.

---

## Testing
- Works on the **deployed Pages sites** (same origin). Two local dev servers are *different* origins, so end‑to‑end testing should be done against the deployed builds (or a single combined dev server).
- Quick check: in `chord-sheet-maker`, load a chart → **Open in Pro ↗** → Pro should open with the chart already in its editor/preview.

---

## Reverse direction — "Decode this tab" (→ Tab Translator Pro)

The handoff is **bidirectional**. A finishing app can hand a *raw tab file* (not a chart)
**back** to **`tab-translator-pro`** for recognition with its fret→chord + key engine.

- **Storage key:** `localStorage["ttp:decode:v1"]`
- **Trigger param:** Tab Translator is opened at `…/Tab-Translator-Pro/?import=decode`
- **Envelope (JSON):**
  ```json
  {
    "v": 1,
    "source": "chord-sheet-maker-pro",
    "createdAt": "<ISO-8601>",
    "filename": "song.gp",
    "b64": "<base64 of the raw file bytes>"
  }
  ```
- **No `format` field** — Tab Translator detects GP3-8 / GPX / Power Tab / MusicXML by magic
  bytes (and `%PDF` for the PDF pipeline), exactly as its file-upload path does.
- **Sender (implemented):** `chord-sheet-maker-pro` `index.html` — the
  **Decode tab → Tab Translator Pro ↗** import-menu item (`fileInputDecode`): chunked-base64
  the bytes (call-stack-safe), ~3 MB quota guard, write the envelope, same-tab navigate.
- **Receiver (implemented):** `tab-translator-pro` `TabDecoderPro.tsx` — two on-mount effects
  read+clear the key one-shot, `atob`→`Uint8Array`, and route to `parseGuitarProOrXML`
  (xml/GP mode) or the PDF pipeline (gated on PDF.js load). Lands on part 0; the user
  switches parts. Wrapped in try/catch; strips the query param.
- Same versioning rule (`:v1` / `v:1`).

### Optional `intent: "link"` — link a recording to this score (added 2026-11-06)

```json
{ "v": 1, "source": "chord-sheet-maker", "createdAt": "…", "filename": "song.gp", "b64": "…", "intent": "link" }
```

- **Meaning:** the sender wants a **recording** linked to the score it sends. Tab Translator opens
  the score as usual (MusicXML / GP panel), keeps its bytes, then switches to its **Audio** panel
  with the score attached (**📎 Link a score**) — the user uploads / records the song and the chords
  are read from the audio **with the score as evidence**, the bars become the score's bars on the
  recording's tempo map, the score's sections come along, and every place the recording plays
  something else goes to the review list with the score's chord one tap away.
- **Senders (implemented):** `chord-sheet-maker-pro` import menu **Link a score to a recording →
  Tab Translator Pro ↗** (same file input + envelope as *Decode tab*, plus `intent`);
  `chord-sheet-maker` **Link a recording ↗** (notation export row and the Guitar Pro panel — sends
  the GP bytes, or the untransposed MusicXML as `.musicxml`).
- **Receiver (implemented):** `tab-translator-pro` decode receiver — `intent === "link"` and the
  score parsed with bars → `setLinkAsk` + Audio mode. A PDF, or no `intent`, behaves exactly as before.
- **Additive:** an older Tab Translator ignores `intent` (it just opens the score), so `v` stays `1`.

### Optional `intent: "scan"` — read the chord symbols on a page (added 2026-12-13)

```json
{ "v": 1, "source": "chord-sheet-maker", "createdAt": "…", "filename": "page.jpg", "b64": "…", "intent": "scan" }
```

- **Meaning:** the file is a **page** — a photo or a PDF of a lead sheet / chord chart — and the sender wants
  its chord symbols read. Tab Translator opens it in **Scan 📷**: a digital PDF is read from its text layer,
  a picture or scanned PDF by the on-device chord reader; the chart then goes on through Scan's own Share /
  → Chord Sheet Maker Pro / 🎧 Link a recording.
- **Payload:** a PDF or a picture (PNG, JPEG, WebP, HEIC, GIF, BMP, TIFF — told apart by bytes). The sender
  keeps `b64` ≤ 4.5 M characters (~3.3 MB): a bigger photo is re-encoded as JPEG (long edge 3000 → 1600 px)
  until it fits; a bigger PDF is refused with a sentence.
- **Sender (implemented):** `chord-sheet-maker` Open → **Read chords from a photo or a scanned page →**, and
  the offer shown when a picture or a text-less PDF is opened (`src/shell/scanHandoff.ts`).
- **Receiver (implemented):** `tab-translator-pro` decode receiver — `intent === "scan"`, **or any picture
  whatever the intent**, → Scan (a PDF waits for PDF.js first). Not saved as the restorable session.
- **Additive:** `v` stays `1`. An older Tab Translator would try to parse the page as a score and show its
  parse error — no harm, but the sender only ships alongside the receiver.

---

## Edit in Chord Sheet Maker — `csm:edit:v1` (→ the Write place, added 2026-12-12)

Hands a **score or tab** to **`chord-sheet-maker`** to be edited by hand in its **Write** place (W3 part 3).

- **Storage key:** `localStorage["csm:edit:v1"]`
- **Trigger param:** Chord Sheet Maker is opened at `…/chord-sheet-maker/?import=edit`
- **Envelope (JSON)** — exactly one of `b64` (a score FILE) or `alphatex` (a tab as TEXT):
  ```json
  {
    "v": 1,
    "source": "tab-translator-pro",
    "createdAt": "<ISO-8601>",
    "title": "Song Title",
    "filename": "song.gp",
    "b64": "<base64 of the raw file bytes>",
    "alphatex": "\\title \"Song\" …",
    "open": "write"
  }
  ```
  - `b64` + `filename`: a file Chord Sheet Maker opens — Guitar Pro 3–8 / GPX, MusicXML / MXL, MIDI. The type is read
    from the bytes (the name only breaks a tie). Power Tab and chord charts can't be edited as tab and are refused.
  - `alphatex`: an [AlphaTex](https://alphatab.net/docs/alphatex/introduction) tab, for a chart that has no file (e.g. one
    read from audio). If both are present the receiver uses `b64`.
  - `title` (optional): names the score when the file or text has none.
  - `open` (optional): `"write"` (default) opens the score straight in **Write**; `"chart"` shows it in **Chart**. Either
    way it is also loaded into Chart, so Write's **Done** and every Share row work on it.
- **Receiver (implemented, `chord-sheet-maker`):** reads and clears the key once, strips the query param, reads the
  envelope with `src/shell/editHandoff.ts` (pure, tested), loads the score into Chart and seeds Write. Work already open
  in Write is kept behind the arrival toast's **Undo**; the toast names the sender. Unreadable or refused envelopes show an
  error, never a half-loaded score. (This is the one arrival that opens on Write rather than Chart — §4 of
  `FAMILY-DESIGN.md` — because the user asked to edit.)
- **Senders (implemented):**
  - `tab-translator-pro` — **✎ Edit in Chord Sheet Maker** in the Chart panel's Share group: `alphatex` = the same
    `scoreToAlphaTex` text the Tab view draws (the current part, transposed, with strings and techniques). `source: "tab-translator-pro"`.
  - `chord-sheet-maker-pro` — **Edit a tab or score in Chord Sheet Maker ↗** in the import menu: picks a file and sends
    it as `b64` + `filename` (same chunked base64 and ~3 MB guard as *Decode tab*). `source: "chord-sheet-maker-pro"`.
- **Size:** WebKit counts ~2 bytes per character in localStorage (~5 MB shared by the whole origin). Senders refuse a
  file over ~3 MB of base64 with a message, rather than writing a partial envelope.
- Same versioning rule (`:v1` / `v:1`); new optional fields don't bump it.

---

## The typed contract — `src/family/familyContract.ts` (added 2026-12-21)

Everything in this document now also exists as **one executable module**: `src/family/familyContract.ts`
(pure, no imports, no DOM). It exports the channel table (`CHANNELS`, `APP_PATHS`, `channelUrl`), a type for
every envelope, a **reader** per channel that never throws (`readChartEnvelope`, `readDecodeEnvelope`,
`readLyricsEnvelope`, `readEditEnvelope`, `readHubInboxEnvelope`, `readEnvelope(channel, raw)` →
`{ ok, value } | { ok: false, reason }`), a **builder** per channel that stamps `source` + `createdAt`,
validates through the reader and refuses anything over `MAX_ENVELOPE_CHARS` (4.5 M characters), plus
`HubRef`, `csmpnHeader` and `bytesToBase64`.

- **Golden fixtures** `src/family/fixtures/*.json` (`<channel>.valid*.json` / `<channel>.invalid*.json`),
  written as the shipped senders write them; every repo that vendors the contract runs them.
- **Vendoring:** `node scripts/build-family-contract.mjs` writes `src/family/vendor/family-contract.js` and
  `family-inbox.js`, UMD copies (`window.FamilyContract`, `window.FamilyInbox` / `module.exports`), each stamped with the sha256 of the TS source and of
  its own body; `--check` fails when it is stale, and so does the vitest suite. Other repos copy that file
  byte-for-byte and re-hash its body in their own tests. **Change the TS here, regenerate, then copy** —
  never edit a vendored copy. Vendored today in: Band Maverick Pro (`vendor/family-contract.js`).
- Readers accept what today's senders write (`source`/`createdAt` optional); builders are stricter.

## Hub reference — `hub` (optional on every channel, added 2026-12-21)

Band Maverick Pro (`/Setlist-Generator-v3.0.1-bandmgtpro/`; called Band Maverick Pro until 2026-12-28, and its id is
still `bandleaderhq`) is the family's hub: it owns songs, setlists and
gigs. Any envelope may carry the song a piece of work belongs to:

```json
"hub": { "app": "bandleaderhq", "bandId": "<band id>", "songId": "<song id>", "returnTo": "/Setlist-Generator-v3.0.1-bandmgtpro/?song=…" }
```

- **Additive:** receivers that don't know it ignore it, so no channel's `v` changes.
- **Pass it through:** an app that sends work on (e.g. Pro → Tab Translator) copies `hub` unchanged, so the
  result can find its way back to the same song (Phase 2).
- `returnTo` is a same-origin **path** only (`isSafeReturnPath`: one leading `/`, no `//`, no `\`, no
  scheme); anything else is dropped. An invalid `hub` is dropped without refusing the envelope.
- **Sender (implemented 2026-12-21):** Band Maverick Pro — a song attachment's **↗** row: ChordPro / MusicXML
  text → `csm:handoff:v1`; Guitar Pro / MusicXML / MIDI → `csm:edit:v1`; Guitar Pro / MusicXML / Power Tab
  / tab PDF → `ttp:decode:v1`; a page photo or PDF → `ttp:decode:v1` with `intent: "scan"`; and **Start a
  chart in Chord Sheet Maker Pro** (a CSMPN header from the song's details). `source: "bandleaderhq"`.

## Two addresses (contract 1.2.0, 2026-12-29)

The same build of each app runs at both. `appPath(app, origin)` picks the path from the host, and `channelUrl` uses it, so
**never write another app's path by hand**. The addresses don't share storage: a hand-off stays on the one it started on.

| App | `bandmaverickpro.com` (and `www.`) | `quantumq1981.github.io` and any other host |
|---|---|---|
| Band Maverick Pro | `/app/` | `/Setlist-Generator-v3.0.1-bandmgtpro/` |
| Tab Translator Pro | `/tabs/` | `/Tab-Translator-Pro/` |
| Chord Sheet Maker | `/write/` | `/chord-sheet-maker/` |
| Chord Sheet Maker Pro | `/charts/` | `/chord-sheet-maker-pro/` |

## Work coming back to Band Maverick Pro — the shared inbox (contract 1.1.0, 2026-12-28)

The other channels write one envelope to localStorage. Work coming **back** is a chart plus its PDF and must not be
lost or replaced, so it goes to one IndexedDB database that all four apps open: **`family-inbox`**, object store
`items`. The executable form is `src/family/familyInbox.ts` (vendored as `family-inbox.js`, loaded after
`family-contract.js`; `window.FamilyInbox`).

Record: `{ id, createdAt, envelope, files: { "<file id>": { name, type, bytes: ArrayBuffer } } }`, with
`envelope` = `{ v: 1, source, createdAt, hub?, song: { title, artist?, key?, bpm?, timeSig? }, artifacts: [{ kind,
format, name, role?, text? | b64? | file? }] }`. `file` names an entry of `files`. At most 16 artifacts, 15 MB a file.

- **Sender:** `sendToHub({ song, artifacts }, { source, hub })` → `{ ok, hubOpen, url }` or `{ ok: false, reason }` (a
  sentence). It saves the record, then asks over a BroadcastChannel (`blhq:inbox:v1`) whether a Band Maverick Pro tab is open:
  two hub tabs lock each other. `hubOpen: true` → the work is already showing there, stay here. Otherwise navigate to `url`
  (`…/Setlist-Generator-v3.0.1-bandmgtpro/?import=hub`).
- **Receiver:** Band Maverick Pro calls `readInbox` on every start and when a sender says "work", shows what is waiting, and
  removes a record only once the user has saved or dismissed it. Records older than 30 days go by themselves.
- A damaged record is named, never thrown on, and never hides a good one. An artifact whose bytes didn't arrive is left out.
- Send both an **editable copy** and **what Stage Mode shows** when they differ (e.g. `csmpn` + `pdf`; `role: "stage"`).
- **Receiver status:** ships with Band Maverick Pro's inbox. No app sends before it is live.

---

## Live stores — the song's notes and its form (contract 1.3.0, 2026-12-31)

An envelope is a copy, and a copy goes stale. A song's arrangement notes and its Road Map have to agree at any moment, so they are not sent back and
forth: each app **reads the other's store where it lives**, on the one origin.

| Store (localStorage) | Only writer | Readers | In the contract |
|---|---|---|---|
| `setlist_band_songs_v3_<bandId>`: the songs, with their notes | Band Maverick Pro | Chord Sheet Maker Pro's Road Map | `hubSongsKey`, `readHubSong` |
| `csmp_forms_v1`: each hub song's form and its versions, in short | Chord Sheet Maker Pro | Band Maverick Pro (Advance view, Stage Mode, Arrangement Guide) | `FORMS_KEY`, `readSongForms`, `songFormFor`, `putSongForm` |

- **One writer per store.** Never write the other's: there is nothing to merge because nothing is written twice. A `storage` event tells an open tab of a change.
- Forms are filed under the song reference, `<bandId>/<songId>`. No reference, no form published.
- `bandNotes.ts` (vendored as `band-notes.js`, after `family-contract.js`) reads the notes as music: which section each idea belongs to, the form where
  the notes spell it out, what disagrees with the song's own key and tempo, and which song a segue goes to. **Both apps run it on the notes as they are
  now**; its result is never stored. An idea it can't place is listed for the whole song, never dropped.
- Opening it: a `csm:handoff:v1` chart envelope with `view: 'roadmap'`, the `hub` reference, and optionally `gig` (`label`, `set`, `position`, `previous`,
  `next`, `version`). The Road Map already kept for that song wins over the chart in the envelope. An older receiver just opens the chart.

## Versioning
The key is suffixed `:v1` and the envelope carries `v: 1`. Any breaking change to the schema bumps both (`csm:handoff:v2` / `ttp:decode:v2` / `csm:lyrics:v2` / `csm:edit:v2`), so an old sender and new receiver never silently misinterpret a payload. **Additive, optional fields** that an old receiver can safely ignore (`parts[]`, the `Tempo Map:` header) do **not** bump the version.
