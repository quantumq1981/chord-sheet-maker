// ChordsSheet.tsx — "Type chords" for the Write place (Phase W5).
//
// A chord chart typed (or pasted) as text becomes bars of tab in one step: the
// progression is read live as you type (progression.ts), voiced on the track's
// strings (voicing.ts) and played in the chosen pattern (patterns.ts). Writing is
// one op through the Write place, so one Undo takes it back.

import { useEffect, useMemo, useState } from 'react';
import Sheet from '../shell/Sheet';
import type { Cursor, EditScore } from './model';
import { isPatternId, PATTERNS, type PatternId } from './patterns';
import { parseProgression, progressionStatus, type Progression } from './progression';

interface Props {
  open: boolean;
  onClose: () => void;
  score: EditScore;
  cursor: Cursor;
  /** Writes the progression; returns the refusal, if any. */
  onWrite: (prog: Progression, pattern: PatternId, fromBar: number) => string | undefined;
}

const PATTERN_KEY = 'csm:chords-pattern:v1';
const EXAMPLE = '[Verse] | G | Em | C | D |\n[Chorus] | C . G . | D | x2';

function storedPattern(): PatternId {
  try {
    const v = globalThis.localStorage?.getItem(PATTERN_KEY);
    return isPatternId(v) ? v : 'pop';
  } catch {
    return 'pop';
  }
}

export default function ChordsSheet({ open, onClose, score, cursor, onWrite }: Props) {
  const [text, setText] = useState('');
  const [pattern, setPattern] = useState<PatternId>(storedPattern);
  const [where, setWhere] = useState<'cursor' | 'end'>('cursor');
  const [error, setError] = useState('');
  const prog = useMemo(() => parseProgression(text), [text]);
  const track = score.tracks[cursor.track];
  const barCount = track?.bars.length ?? 0;
  useEffect(() => { setError(''); }, [open, text, pattern, where]);
  useEffect(() => {
    try { globalThis.localStorage?.setItem(PATTERN_KEY, pattern); } catch { /* private mode: not kept */ }
  }, [pattern]);
  if (!track) return null;

  const status = progressionStatus(prog);
  const hint = PATTERNS.find((p) => p.id === pattern)?.hint;
  const canWrite = prog.bars.length > 0 && prog.errors.length === 0;
  const fromBar = where === 'end' ? barCount : cursor.bar;
  const write = () => {
    const refused = onWrite(prog, pattern, fromBar);
    if (refused) setError(refused);
    else onClose();
  };

  return (
    <Sheet open={open} title="Type chords" placement="side" onClose={onClose}>
      <form className="chords-sheet" onSubmit={(e) => { e.preventDefault(); if (canWrite) write(); }}>
        <label htmlFor="chords-text" className="chords-sheet__label">Chords</label>
        <textarea
          id="chords-text"
          className="chords-sheet__text"
          rows={5}
          value={text}
          placeholder={EXAMPLE}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby="chords-status chords-help"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canWrite) { e.preventDefault(); write(); } }}
        />
        <p id="chords-status" role="status" className={`chords-sheet__status${prog.errors.length ? ' chords-sheet__status--bad' : ''}`}>
          {status}
        </p>
        {error && <p role="alert" className="bar-sheet__error">{error}</p>}

        <label className="setting-row">
          Play as
          <select value={pattern} onChange={(e) => { if (isPatternId(e.target.value)) setPattern(e.target.value); }}>
            {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        {hint && <p className="setting-hint">{hint}</p>}

        <div className="setting-row" role="radiogroup" aria-label="Where">
          <span>Where</span>
          <span className="bar-sheet__inline">
            <label className="chords-sheet__where">
              <input type="radio" name="chords-where" checked={where === 'cursor'} onChange={() => setWhere('cursor')} />
              From bar {cursor.bar + 1}
            </label>
            <label className="chords-sheet__where">
              <input type="radio" name="chords-where" checked={where === 'end'} onChange={() => setWhere('end')} />
              After bar {barCount}
            </label>
          </span>
        </div>
        <p className="setting-hint">
          Writes into {track.name}{where === 'cursor' ? ', over what is in those bars' : ''}. Undo takes it back.
        </p>

        <button type="submit" className="btn-primary chords-sheet__write" disabled={!canWrite}>
          {canWrite ? `Write ${prog.bars.length} ${prog.bars.length === 1 ? 'bar' : 'bars'}` : 'Write'}
        </button>

        <details id="chords-help" className="chords-sheet__help">
          <summary>How to type them</summary>
          <ul>
            <li><code>| G | Em C | D |</code>: bars between <code>|</code>; two chords share a bar.</li>
            <li><code>G Em C D</code>: no <code>|</code>, one chord a bar.</li>
            <li><code>| C . . G |</code>: <code>.</code> holds the chord a beat longer.</li>
            <li><code>%</code>: the bar before again. <code>| D | x2</code>: that bar twice.</li>
            <li><code>|: G | C :| x3</code>: a repeat, played three times.</li>
            <li><code>[Chorus]</code>: a section. <code>N.C.</code>: no chord.</li>
            <li>A lowercase root is minor: <code>am</code> is Am.</li>
          </ul>
        </details>
      </form>
    </Sheet>
  );
}
