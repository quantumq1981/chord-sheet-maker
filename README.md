# Chord Sheet Maker

Write and edit scores and tab in your browser. It opens the files musicians actually have, draws notation and tab, plays them, and lets you
edit the tab by hand. Your files stay on your device. (Only if you use Ask does your request, with a summary of the open score, go to Claude.)

**Open it: [bandmaverickpro.com/write](https://bandmaverickpro.com/write/)** (also at
[quantumq1981.github.io/chord-sheet-maker](https://quantumq1981.github.io/chord-sheet-maker/); work saved at one address stays at that address).

It is one of the four Band Maverick Pro apps. Tab Translator Pro reads tabs, scans and recordings, Chord Sheet Maker Pro finishes and performs charts, and
Band Maverick Pro holds the songs, set lists and gigs. They pass charts to each other.

## What it does

- **Open:** MusicXML (`.xml`, `.musicxml`, `.mxl`), Guitar Pro 3 to 8, Power Tab, ChordPro, Ultimate Guitar and chords-over-words text, MIDI, and MP3 / WAV / M4A
  recordings of one instrument.
- **Chart:** notation, tab or chord chart; transpose; play it; practise along with a recording.
- **Write:** a tab editor with lengths, bars, bends, slides, chord names, repeats, tunings and undo. Type a chord progression, play notes in from a MIDI keyboard or the
  microphone, or ask Claude with your own API key.
- **Library:** everything you write saves itself; set lists; back up and restore.
- **Share:** print or PDF, Guitar Pro, MIDI, MusicXML, ChordPro, AlphaTex, CSMPN, images, and straight to the other apps.

## Practice audio

With a chart open, the headphones button in the chart toolbar shows **Practice audio**: load an `.mp3`, `.wav`, `.ogg` or `.m4a` and play it beside the chart at 25–150 % speed without changing its pitch, up to 12 semitones up or down (and by the cent) without changing its speed. Drag across the waveform to loop a passage; add a pause between repeats, or a speed trainer that gets faster as it repeats. At normal speed and pitch you hear the file's own samples. The file stays on the device.

**Find free music** searches the [Internet Archive](https://archive.org/details/etree) for live shows by artists who allow taping and for Creative Commons or public-domain music, and loads a track straight into the player. It also takes a direct `https://` link to an audio file on a site that lets web pages read it, such as a file in a public GitHub repository. Check that you may use a file before you share anything made with it.

## Development

```bash
npm ci
npm run dev      # local server
npm test         # all tests
npm run build    # type check and bundle into dist/
```

Pull requests run the tests and the build. A merge to `main` publishes to GitHub Pages (`.github/workflows/deploy.yml`), and bandmaverickpro.com picks it up
within about an hour.

- `CLAUDE.md`: the engineering guide, rules first. `docs/history/`: how each part was built and measured.
- `docs/HANDOFF-CONTRACT.md`: how the apps pass charts to each other. `docs/FAMILY-DESIGN.md`: the shared look.

## Full notation from a scan (optional, needs your own server)

Chords on a photo or scanned page are read by Tab Translator Pro's Scan, which **Open** offers by itself. Reading the whole notation needs the
server in `backend/` (FastAPI + Audiveris). It is not part of the live site.

### Configure API base URL

Create a local env file:

```bash
cp .env.example .env.local
```

Set the backend URL:

```bash
VITE_OMR_API_BASE=http://localhost:8080
```

If omitted, the app uses same-origin paths (e.g. `/process` and `/api/omr/...`).

Optional overrides:

```bash
VITE_OMR_SYNC_ENDPOINT=/process
VITE_OMR_ASYNC_BASE=/api/omr
```

### OMR upload flow in the UI

On **Open**, unfold **Advanced: full notation from a scan**:

1. Select a `.pdf`, `.png`, `.jpg`, or `.jpeg` file.
2. Choose processing mode:
   - **Quick Process** (sync): `POST /process`, receives inline MusicXML, summary, and logs.
   - **Background Job** (async): `POST /api/omr/jobs`, then poll status.
3. In async mode, status updates are shown (`queued` → `preprocessing` → `running_audiveris` → `parsing_output` → `completed`/`failed`).
4. On success, frontend loads returned `.musicxml`/`.mxl` through the same in-memory MusicXML render pipeline used by direct upload.
5. Summary fields and collapsible logs are shown in-app.
6. Artifact actions are shown when available (MusicXML, MXL, logs, summary JSON).
7. On failure, structured error payload is shown (including `/api/omr/jobs/:jobId/error` for async).

### Local development workflow

Run backend and frontend together:

```bash
# terminal 1
OMR_DATA_ROOT=/tmp/omr-jobs uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8080

# terminal 2
npm run dev
```

Then open the app and:

- test **sync mode** with a clean PNG/JPG for fast mobile-friendly processing
- test **async mode** with a PDF for longer-running jobs
- continue using direct `.xml` / `.musicxml` / `.mxl` upload as before

## Third-party licences

- **AlphaTab** (`@coderline/alphatab`), MPL-2.0, unmodified. Any local change must stay available under MPL-2.0.
- **Signalsmith Stretch** (`signalsmith-stretch` 1.3.2, © Geraint Luff / Signalsmith Audio Ltd.), MIT. Its WASM module is used unmodified, cut from the published file by
  `scripts/build-stretch-core.mjs`; licence: `public/audio/LICENSE.signalsmith-stretch.txt`.
- **Basic Pitch** (`@spotify/basic-pitch`), Apache-2.0. The model is copied unchanged into `public/models/basic-pitch/` with its licence.
