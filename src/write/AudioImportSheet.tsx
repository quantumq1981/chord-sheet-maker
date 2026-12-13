// AudioImportSheet.tsx — "Open a recording as tab" (Phase W6 part 2).
//
// A recording has no tempo, meter, strings or bar lines, so the sheet first listens
// (the Basic Pitch model in a worker, with progress), then asks for what the notes
// can't tell: the tempo (guessed from the note starts, editable), the meter, the
// tuning and capo the tab is for, and whether to keep the notes (with chord names)
// or only the chords (played in a pattern). The first note heard is bar 1, beat 1.
// Pure logic: audio/notesFromAudio.ts, tempoGuess.ts, chordsFromNotes.ts.

import { useEffect, useMemo, useState } from 'react';
import Sheet from '../shell/Sheet';
import { decodeToMono, transcribe } from '../audio/audioFile';
import { audioToEditScore, cleanNotes, MAX_AUDIO_SECONDS, trackRange, type AudioMode, type AudioReadResult, type HeardNote } from '../audio/notesFromAudio';
import { guessTempo, MAX_BPM, MIN_BPM, onsetsOf } from '../audio/tempoGuess';
import { MAX_MIDI_CAPO } from './midiFile';
import { midiName, type TimeSig } from './model';
import { isPatternId, PATTERNS, type PatternId } from './patterns';
import { TUNINGS } from './templates';

export interface AudioPick {
  bytes: ArrayBuffer;
  stem: string;
}

interface Props {
  pick: AudioPick | null;
  onCancel: () => void;
  onOpen: (result: AudioReadResult) => void;
}

const METERS: readonly TimeSig[] = [
  { num: 4, den: 4 }, { num: 3, den: 4 }, { num: 2, den: 4 }, { num: 6, den: 8 }, { num: 12, den: 8 },
];
const PATTERN_KEY = 'csm:chords-pattern:v1';

function storedPattern(): PatternId {
  try {
    const v = globalThis.localStorage?.getItem(PATTERN_KEY);
    return isPatternId(v) ? v : 'pop';
  } catch {
    return 'pop';
  }
}

type Phase =
  | { kind: 'decoding' }
  | { kind: 'listening'; fraction: number }
  | { kind: 'ready'; notes: HeardNote[]; seconds: number; trimmed: boolean }
  | { kind: 'failed'; message: string };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export default function AudioImportSheet({ pick, onCancel, onOpen }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: 'decoding' });
  const [mode, setMode] = useState<AudioMode>('notes');
  const [pattern, setPattern] = useState<PatternId>(storedPattern);
  const [bpmText, setBpmText] = useState('120');
  const [meter, setMeter] = useState(0);
  const [tuning, setTuning] = useState(0);
  const [capo, setCapo] = useState(0);
  const [error, setError] = useState('');

  // Listen once per recording; closing the sheet stops the worker.
  useEffect(() => {
    if (!pick) return;
    const stop = new AbortController();
    setPhase({ kind: 'decoding' });
    setError('');
    void (async () => {
      try {
        const audio = await decodeToMono(pick.bytes);
        if (stop.signal.aborted) return;
        setPhase({ kind: 'listening', fraction: 0 });
        const notes = await transcribe(audio.samples, {
          signal: stop.signal,
          onProgress: (fraction) => setPhase({ kind: 'listening', fraction }),
        });
        if (stop.signal.aborted) return;
        setBpmText(String(guessTempo(onsetsOf(notes)).bpm));
        setPhase({ kind: 'ready', notes, seconds: audio.seconds, trimmed: audio.trimmed });
      } catch (e) {
        if (stop.signal.aborted) return;
        setPhase({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => stop.abort();
  }, [pick]);

  useEffect(() => {
    try { globalThis.localStorage?.setItem(PATTERN_KEY, pattern); } catch { /* private mode: not kept */ }
  }, [pattern]);
  useEffect(() => { setError(''); }, [mode, pattern, bpmText, meter, tuning, capo]);

  const tuningNotes = TUNINGS[tuning].tuning;
  const heard = useMemo(() => {
    if (phase.kind !== 'ready') return null;
    const kept = cleanNotes(phase.notes, trackRange(tuningNotes, capo)).notes;
    if (!kept.length) return { count: 0, range: '' };
    const lo = Math.min(...kept.map((n) => n.midi));
    const hi = Math.max(...kept.map((n) => n.midi));
    return { count: kept.length, range: `${midiName(lo)}–${midiName(hi)}` };
  }, [phase, tuningNotes, capo]);

  if (!pick) return null;
  const bpm = Number(bpmText);
  const bpmOk = Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM;

  const open = () => {
    if (phase.kind !== 'ready') return;
    try {
      onOpen(audioToEditScore(phase.notes, {
        title: pick.stem, bpm: Math.round(bpm), ts: METERS[meter], tuning: [...tuningNotes], capo, mode, pattern,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Sheet open title="Open a recording as tab" placement="side" onClose={onCancel}>
      <p className="setting-hint">
        {pick.stem}. Works best on one instrument playing on its own: a full band mix gives a muddle of notes.
      </p>

      {(phase.kind === 'decoding' || phase.kind === 'listening') && (
        <div className="audio-pick__progress" role="status" aria-live="polite">
          <p>{phase.kind === 'decoding' ? 'Opening the recording…' : `Listening for notes… ${Math.round(phase.fraction * 100)}%`}</p>
          <progress max={1} value={phase.kind === 'listening' ? phase.fraction : undefined} aria-label="Listening for notes" />
          <p className="setting-hint">This runs on this device; a long recording takes a while.</p>
        </div>
      )}

      {phase.kind === 'failed' && <p role="alert" className="bar-sheet__error">{phase.message}</p>}

      {phase.kind === 'ready' && (
        <>
          <p className="audio-pick__heard" data-heard={heard?.count ?? 0}>
            {heard?.count
              ? `Heard ${plural(heard.count, 'note')} the tab can hold (${heard.range}) in ${minutes(phase.seconds)}.`
              : 'No notes this tuning can play were heard.'}
            {phase.trimmed ? ` Only the first ${MAX_AUDIO_SECONDS / 60} minutes are read.` : ''}
          </p>
          <fieldset className="audio-pick__mode">
            <legend>Write</legend>
            <label><input type="radio" name="audio-mode" checked={mode === 'notes'} onChange={() => setMode('notes')} /> Notes and chord names</label>
            <label><input type="radio" name="audio-mode" checked={mode === 'chords'} onChange={() => setMode('chords')} /> Chords only</label>
          </fieldset>
          {mode === 'chords' && (
            <label className="setting-row">
              Play chords as
              <select value={pattern} onChange={(e) => { if (isPatternId(e.target.value)) setPattern(e.target.value); }}>
                {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
          )}
          <label className="setting-row">
            Tempo (BPM)
            <input type="number" inputMode="numeric" min={MIN_BPM} max={MAX_BPM} value={bpmText} onChange={(e) => setBpmText(e.target.value)} />
          </label>
          <p className="setting-hint">Guessed from the notes; halve or double it if the bars come out too short or too long.</p>
          <label className="setting-row">
            Meter
            <select value={meter} onChange={(e) => setMeter(Number(e.target.value))}>
              {METERS.map((m, i) => <option key={`${m.num}/${m.den}`} value={i}>{m.num}/{m.den}</option>)}
            </select>
          </label>
          <label className="setting-row">
            Tuning
            <select value={tuning} onChange={(e) => setTuning(Number(e.target.value))}>
              {TUNINGS.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
            </select>
          </label>
          <label className="setting-row">
            Capo
            <select value={capo} onChange={(e) => setCapo(Number(e.target.value))}>
              {Array.from({ length: MAX_MIDI_CAPO + 1 }, (_, n) => n).map((n) => (
                <option key={n} value={n}>{n === 0 ? 'None' : `Fret ${n}`}</option>
              ))}
            </select>
          </label>
          <p className="setting-hint">The first note heard starts bar 1.</p>
        </>
      )}

      {phase.kind === 'ready' && !bpmOk && <p role="alert" className="bar-sheet__error">The tempo must be {MIN_BPM}–{MAX_BPM} BPM.</p>}
      {error && <p role="alert" className="bar-sheet__error">{error}</p>}
      <div className="midi-pick__actions">
        <button type="button" className="btn-quiet" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={phase.kind !== 'ready' || !bpmOk || !heard?.count} onClick={open}>
          Open as tab
        </button>
      </div>
    </Sheet>
  );
}
