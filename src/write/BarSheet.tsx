// BarSheet.tsx — "Bar and track" settings for the Write place (Phase W2b part 2).
//
// Bar marks (section, meter, key, tempo, repeats, endings) for the cursor's bar
// and the track's tuning and capo. Every change is an op from barOps.ts run
// through the Write place's `apply`, so it is undoable and refused ops show a toast.

import { useEffect, useState } from 'react';
import Sheet from '../shell/Sheet';
import {
  keyName,
  MAX_REPEAT,
  METER_DENOMINATORS,
  midiName,
  sameKey,
  type Cursor,
  type EditScore,
  type KeySig,
} from './model';
import type { OpResult } from './ops';
import {
  MAX_TEMPO,
  MIN_TEMPO,
  setCapo,
  setKey,
  setMeter,
  setRepeatEnd,
  setSection,
  setTempo,
  setTuning,
  toggleEnding,
  toggleRepeatStart,
} from './barOps';
import { tuningsFor } from './templates';

interface Props {
  open: boolean;
  onClose: () => void;
  score: EditScore;
  cursor: Cursor;
  /** Runs an op; returns the refusal, if any. */
  apply: (f: (s: EditScore, c: Cursor) => OpResult) => string | undefined;
}

const KEYS: KeySig[] = [
  ...Array.from({ length: 15 }, (_, i) => ({ fifths: i - 7 })),
  ...Array.from({ length: 15 }, (_, i) => ({ fifths: i - 7, minor: true as const })),
];
const keyId = (k: KeySig | undefined) => `${k?.fifths ?? 0}${k?.minor ? 'm' : ''}`;
const ENDINGS_SHOWN = [1, 2, 3, 4];

export default function BarSheet({ open, onClose, score, cursor, apply: run }: Props) {
  const track = score.tracks[cursor.track];
  const bar = track?.bars[cursor.bar];
  const first = score.tracks[0]?.bars[cursor.bar]; // bar marks are the same in every track
  const tempoHere = cursor.bar === 0 ? score.tempo : first?.tempo;

  const [section, setSectionDraft] = useState('');
  const [tempo, setTempoDraft] = useState('');
  const [num, setNum] = useState(4);
  const [den, setDen] = useState(4);
  // The sheet's own error line: on a phone the sheet covers the toast.
  const [error, setError] = useState('');
  const apply = (f: (s: EditScore, c: Cursor) => OpResult) => setError(run(f) ?? '');
  // Each field follows its own value only, so a change elsewhere never wipes what is being typed.
  useEffect(() => { setSectionDraft(first?.section?.text ?? ''); }, [open, cursor.bar, first?.section?.text]);
  useEffect(() => { setTempoDraft(tempoHere ? String(tempoHere) : ''); }, [open, cursor.bar, tempoHere]);
  useEffect(() => { setNum(bar?.timeSig.num ?? 4); setDen(bar?.timeSig.den ?? 4); }, [open, cursor.bar, bar?.timeSig.num, bar?.timeSig.den]);
  useEffect(() => { setError(''); }, [open, cursor.bar, cursor.track]);

  if (!track || !bar || !first) return null;
  const presets = tuningsFor(track.tuning.length);
  const preset = presets.find((p) => p.tuning.every((m, i) => m === track.tuning[i]));
  const tuningLabel = track.tuning.map((m) => midiName(m).replace(/-?\d+$/, '')).join(' ');
  const meterChanged = num !== bar.timeSig.num || den !== bar.timeSig.den;

  return (
    <Sheet open={open} title="Bar and track" placement="side" onClose={onClose}>
      <h3 className="bar-sheet__head">Bar {cursor.bar + 1}</h3>
      {error && <p role="alert" className="bar-sheet__error">{error}</p>}

      <form className="setting-row" onSubmit={(e) => { e.preventDefault(); apply((s, c) => setSection(s, c, section)); }}>
        <label htmlFor="bar-section">Section</label>
        <span className="bar-sheet__inline">
          <input id="bar-section" type="text" value={section} placeholder="Verse" maxLength={60}
            enterKeyHint="done" onChange={(e) => setSectionDraft(e.target.value)} />
          <button type="submit" className="btn-quiet">Set</button>
        </span>
      </form>

      <form className="setting-row" onSubmit={(e) => { e.preventDefault(); apply((s, c) => setMeter(s, c, { num, den })); }}>
        <span id="bar-meter">Meter</span>
        <span className="bar-sheet__inline" role="group" aria-labelledby="bar-meter">
          <input type="number" aria-label="Beats in a bar" min={1} max={32} value={num}
            onChange={(e) => setNum(Number(e.target.value))} />
          <span aria-hidden="true">/</span>
          <select aria-label="Beat note" value={den} onChange={(e) => setDen(Number(e.target.value))}>
            {METER_DENOMINATORS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <button type="submit" className="btn-quiet" disabled={!meterChanged}>Set</button>
        </span>
      </form>
      <p className="setting-hint">A meter or key change runs to the next change. A bar whose notes won't fit the new meter stops it.</p>

      <label className="setting-row">
        Key
        <select value={keyId(first.key)} onChange={(e) => {
          const k = KEYS.find((x) => keyId(x) === e.target.value);
          if (k && !sameKey(k, first.key)) apply((s, c) => setKey(s, c, k));
        }}>
          {KEYS.map((k) => <option key={keyId(k)} value={keyId(k)}>{keyName(k)}{k.minor ? ' minor' : ' major'}</option>)}
        </select>
      </label>

      <form className="setting-row" onSubmit={(e) => {
        e.preventDefault();
        apply((s, c) => setTempo(s, c, tempo.trim() === '' ? null : Number(tempo)));
      }}>
        <label htmlFor="bar-tempo">{cursor.bar === 0 ? 'Tempo (BPM)' : 'Tempo change (BPM)'}</label>
        <span className="bar-sheet__inline">
          <input id="bar-tempo" type="number" inputMode="numeric" min={MIN_TEMPO} max={MAX_TEMPO} value={tempo}
            placeholder={cursor.bar === 0 ? '' : 'none'} onChange={(e) => setTempoDraft(e.target.value)} />
          <button type="submit" className="btn-quiet">Set</button>
        </span>
      </form>

      <div className="setting-row">
        <span>Repeat</span>
        <span className="bar-sheet__inline">
          <button type="button" aria-pressed={Boolean(first.repeatStart)}
            className={`write-key${first.repeatStart ? ' write-key--on' : ''}`} onClick={() => apply(toggleRepeatStart)}>
            Starts here
          </button>
          <select aria-label="Repeat ends here" value={first.repeatEnd ?? 0}
            onChange={(e) => apply((s, c) => setRepeatEnd(s, c, Number(e.target.value)))}>
            <option value={0}>Doesn't end here</option>
            {Array.from({ length: MAX_REPEAT - 1 }, (_, i) => i + 2).map((n) => (
              <option key={n} value={n}>Ends here, play ×{n}</option>
            ))}
          </select>
        </span>
      </div>

      <div className="setting-row">
        <span id="bar-endings">Ending</span>
        <span className="bar-sheet__inline" role="group" aria-labelledby="bar-endings">
          {ENDINGS_SHOWN.map((n) => {
            const on = Boolean(first.endings?.includes(n));
            return (
              <button key={n} type="button" aria-pressed={on} aria-label={`Ending ${n}`}
                className={`write-key bar-sheet__ending${on ? ' write-key--on' : ''}`}
                onClick={() => apply((s, c) => toggleEnding(s, c, n))}>
                {n}.
              </button>
            );
          })}
        </span>
      </div>

      <h3 className="bar-sheet__head">Track · {track.name}</h3>
      <label className="setting-row">
        Tuning
        <select value={preset ? preset.label : ''} onChange={(e) => {
          const p = presets.find((x) => x.label === e.target.value);
          if (p) apply((s, c) => setTuning(s, c, p.tuning));
        }}>
          {!preset && <option value="">{tuningLabel} (from the file)</option>}
          {presets.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}
        </select>
      </label>
      <p className="setting-hint">Frets stay where they are, so the notes sound in the new tuning.</p>
      <label className="setting-row">
        Capo
        <select value={track.capo} onChange={(e) => apply((s, c) => setCapo(s, c, Number(e.target.value)))}>
          {Array.from({ length: 13 }, (_, i) => i).map((n) => <option key={n} value={n}>{n === 0 ? 'None' : `Fret ${n}`}</option>)}
        </select>
      </label>
    </Sheet>
  );
}
