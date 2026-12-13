// AskSheet.tsx — "Ask Claude" for the Write place (Phase W5 part 2).
//
// The user says what they want in plain words ("12-bar blues in A, pop strum, 96");
// Claude turns it into the Write place's own ops (src/agent/), run on a copy of the
// score; the result is ONE undo step. It runs on the user's own Claude API key, kept
// in this browser only (aiSettings.ts): the sheet asks for it the first time, and
// "Key and model" changes or forgets it.

import { useEffect, useRef, useState } from 'react';
import Sheet from '../shell/Sheet';
import { MAX_PROMPT } from '../agent/agent';
import {
  AGENT_MODELS, DEFAULT_MODEL, isAgentModel, keyProblem, loadAiSettings, saveAiSettings,
  type AgentModelId, type AiSettings,
} from '../agent/aiSettings';

/** What the sheet shows after a run that changed nothing (a reply, or a problem). */
export interface AskNote {
  text: string;
  error?: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Runs one request. Null = the score changed (the sheet closes; the toast tells); else what to show here. */
  onAsk: (prompt: string, ai: AiSettings, signal: AbortSignal) => Promise<AskNote | null>;
}

const EXAMPLES = [
  '12-bar blues in A, quarter-note strum, tempo 100',
  'Verse: Am F C G twice. Chorus: F G Am, twice. Picked arpeggios.',
  'Capo 2 and a pop strum: G D Em C for 8 bars',
];

export default function AskSheet({ open, onClose, onAsk }: Props) {
  const [settings, setSettings] = useState<AiSettings | null>(loadAiSettings);
  const [keyDraft, setKeyDraft] = useState('');
  const [model, setModel] = useState<AgentModelId>(settings?.model ?? DEFAULT_MODEL);
  const [prompt, setPrompt] = useState('');
  const [note, setNote] = useState<AskNote | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (open) setNote(null); }, [open]);
  // Leaving the sheet (or the Write place) mid-request stops it.
  useEffect(() => () => abortRef.current?.abort(), []);

  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  const saveKey = () => {
    const problem = keyProblem(keyDraft);
    if (problem) { setNote({ text: problem, error: true }); return; }
    const s: AiSettings = { v: 1, apiKey: keyDraft.trim(), model };
    if (!saveAiSettings(s)) setNote({ text: 'This browser won\'t keep the key (private browsing?). It works until you leave the page.' });
    else setNote(null);
    setSettings(s);
    setKeyDraft('');
    window.setTimeout(() => promptRef.current?.focus(), 0);
  };

  const changeModel = (id: AgentModelId) => {
    setModel(id);
    if (settings) {
      const s = { ...settings, model: id };
      saveAiSettings(s);
      setSettings(s);
    }
  };

  const forgetKey = () => {
    saveAiSettings(null);
    setSettings(null);
    setNote({ text: 'The key is gone from this browser.' });
  };

  const ask = async () => {
    if (!settings || busy || !prompt.trim()) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setNote(null);
    try {
      const shown = await onAsk(prompt, settings, ac.signal);
      if (ac.signal.aborted) return;
      if (shown) setNote(shown);
      else { setPrompt(''); onClose(); }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusy(false);
    }
  };

  const stop = () => abortRef.current?.abort();

  return (
    <Sheet open={open} title="Ask Claude" placement="side" onClose={close}>
      {!settings ? (
        <form className="ask-sheet" onSubmit={(e) => { e.preventDefault(); saveKey(); }}>
          <p className="ask-sheet__intro">
            Say what to write — a progression, a song form, a feel, a tempo — and Claude writes it as tab here. One Undo takes it back.
          </p>
          <p className="setting-hint">
            Ask uses your own Claude API key. Requests go from this browser straight to Anthropic and are billed to your account.
            The key stays in this browser only: never in your songs, backups or shared files.
            Get one in the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a>.
          </p>
          <label htmlFor="ask-key" className="chords-sheet__label">Claude API key</label>
          <input id="ask-key" className="ask-sheet__key" type="password" autoComplete="off" autoCapitalize="off" autoCorrect="off"
            spellCheck={false} placeholder="sk-ant-…" value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} />
          <ModelSelect value={model} onChange={changeModel} />
          {note && <p role={note.error ? 'alert' : 'status'} className={note.error ? 'bar-sheet__error' : 'ask-sheet__note'}>{note.text}</p>}
          <button type="submit" className="btn-primary chords-sheet__write" disabled={!keyDraft.trim()}>Save key</button>
        </form>
      ) : (
        <form className="ask-sheet" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <label htmlFor="ask-prompt" className="chords-sheet__label">What should Claude write?</label>
          <textarea
            id="ask-prompt"
            ref={promptRef}
            className="chords-sheet__text ask-sheet__prompt"
            rows={4}
            maxLength={MAX_PROMPT}
            value={prompt}
            disabled={busy}
            placeholder="e.g. Verse Am F C G twice, then a chorus F G Am, arpeggio, 90 BPM"
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void ask(); } }}
          />
          {!prompt && !busy && (
            <div className="ask-sheet__examples" role="group" aria-label="Examples">
              {EXAMPLES.map((x) => (
                <button key={x} type="button" className="btn-quiet ask-sheet__example" onClick={() => { setPrompt(x); promptRef.current?.focus(); }}>{x}</button>
              ))}
            </div>
          )}
          {busy && <p role="status" className="ask-sheet__note">Claude is writing… this can take up to a minute.</p>}
          {note && <p role={note.error ? 'alert' : 'status'} className={note.error ? 'bar-sheet__error' : 'ask-sheet__note'}>{note.text}</p>}
          <div className="ask-sheet__actions">
            <button type="submit" className="btn-primary chords-sheet__write" disabled={busy || !prompt.trim()}>
              {busy ? 'Writing…' : 'Ask'}
            </button>
            {busy && <button type="button" className="btn-quiet chords-sheet__write" onClick={stop}>Stop</button>}
          </div>
          <p className="setting-hint">Changes go into the open tab as one step: Undo takes them all back.</p>
          <details className="chords-sheet__help">
            <summary>Key and model</summary>
            <div className="ask-sheet__settings">
              <ModelSelect value={model} onChange={changeModel} disabled={busy} />
              <p className="setting-hint">Your key is kept in this browser only and sent only to Anthropic.</p>
              <button type="button" className="btn-quiet chords-sheet__write" disabled={busy} onClick={forgetKey}>Remove key</button>
            </div>
          </details>
        </form>
      )}
    </Sheet>
  );
}

function ModelSelect({ value, onChange, disabled }: { value: AgentModelId; onChange: (m: AgentModelId) => void; disabled?: boolean }) {
  return (
    <label className="setting-row">
      Model
      <select value={value} disabled={disabled} onChange={(e) => { if (isAgentModel(e.target.value)) onChange(e.target.value); }}>
        {AGENT_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
    </label>
  );
}
