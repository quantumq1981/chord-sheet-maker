# Microphone, recordings as tab, Practice audio

> Moved word for word out of `CLAUDE.md` on 2027-01-02. It records what was true when each section was written;
> where it differs from `CLAUDE.md` or the code, those win. File paths are from the top of the repo.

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
