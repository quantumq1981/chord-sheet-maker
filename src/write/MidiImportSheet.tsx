// MidiImportSheet.tsx — "Open MIDI as tab": which parts to read, in which tuning and capo.
//
// MIDI has notes but no strings, so the import fingers each part on a tuning. The tuning
// has to be chosen BEFORE the notes are fingered: changing it later in Write keeps the
// frets, so the notes would sound different. This sheet shows each pitched part with its
// range, the tuning the import would pick by itself, and how many notes each choice
// leaves out (partFits runs the import's own grid and fingering on the chosen parts, so
// the counts are the import's: notes out of range AND chord notes the strings or the
// hand can't hold). Pure logic: midiFile.ts.

import { useEffect, useMemo, useState } from 'react';
import Sheet from '../shell/Sheet';
import {
  gmFamily,
  MAX_MIDI_CAPO,
  MAX_MIDI_PARTS,
  partFits,
  type MidiPartChoice,
  type PartFit,
  type MidiPlan,
} from './midiFile';
import { midiName } from './model';
import { TUNINGS } from './templates';

interface Props {
  plan: MidiPlan | null;
  onCancel: () => void;
  onOpen: (choices: MidiPartChoice[]) => void;
}

interface Row {
  on: boolean;
  /** Index into TUNINGS. */
  tuning: number;
  capo: number;
}

const sameTuning = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((m, i) => m === b[i]);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The preset a tuning is, or Standard when it is none (the import only picks presets). */
function presetIndex(tuning: number[]): number {
  const i = TUNINGS.findIndex((t) => sameTuning(t.tuning, tuning));
  return i >= 0 ? i : 0;
}

/** "3 notes out of range, 2 that don't fit in their chord". */
function fitText(f: PartFit): string {
  const out: string[] = [];
  if (f.outOfRange) out.push(`${plural(f.outOfRange, 'note')} out of range`);
  if (f.crowded) out.push(`${plural(f.crowded, 'chord note')} the strings or the hand can't hold`);
  return out.join(', ');
}

function initialRows(plan: MidiPlan): Row[] {
  return plan.parts.map((p, i) => ({ on: i < MAX_MIDI_PARTS, tuning: presetIndex(p.tuning), capo: 0 }));
}

export default function MidiImportSheet({ plan, onCancel, onOpen }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { setRows(plan ? initialRows(plan) : []); }, [plan]);

  const chosen = rows.filter((r) => r.on).length;
  const tooMany = chosen > MAX_MIDI_PARTS;
  const choices = useMemo<MidiPartChoice[]>(
    () => (plan ? rows.flatMap((r, i) => (r.on && plan.parts[i] ? [{ part: plan.parts[i].index, tuning: [...TUNINGS[r.tuning].tuning], capo: r.capo }] : [])) : []),
    [plan, rows],
  );
  // What the import would leave out of each chosen part, by part index (the grid depends on which parts are chosen).
  const fits = useMemo(() => {
    const byPart = new Map<number, PartFit>();
    if (!plan || !choices.length || choices.length > MAX_MIDI_PARTS) return byPart;
    partFits(plan, choices).forEach((f, i) => byPart.set(choices[i].part, f));
    return byPart;
  }, [plan, choices]);
  if (!plan) return null;

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const open = () => onOpen(choices);

  return (
    <Sheet open={Boolean(plan)} title="Open MIDI as tab" placement="side" onClose={onCancel}>
      <p className="setting-hint">
        {plan.title} · {plural(plan.parts.length, 'part')} with notes
        {plan.drumParts ? ` · ${plural(plan.drumParts, 'drum part')} left out (no strings)` : ''}.
        Pick the parts and the tuning each is played in: strings and frets are chosen for that tuning.
      </p>
      {plan.parts.length > 1 && (
        <div className="midi-pick__all">
          <button type="button" className="btn-quiet" onClick={() => setRows((rs) => rs.map((r, i) => ({ ...r, on: i < MAX_MIDI_PARTS })))}>
            {plan.parts.length > MAX_MIDI_PARTS ? `First ${MAX_MIDI_PARTS}` : 'All'}
          </button>
          <button type="button" className="btn-quiet" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, on: false })))}>None</button>
        </div>
      )}
      <ul className="midi-pick__list">
        {plan.parts.map((p, i) => {
          const row = rows[i];
          if (!row) return null;
          const id = `midi-part-${p.index}`;
          const fit = fits.get(p.index);
          const miss = fit ? fit.outOfRange + fit.crowded : 0;
          return (
            <li key={p.index} className={`midi-pick__part${row.on ? '' : ' midi-pick__part--off'}`}>
              <label className="midi-pick__name" htmlFor={id}>
                <input id={id} type="checkbox" checked={row.on} onChange={(e) => set(i, { on: e.target.checked })} />
                <span>{p.name}</span>
              </label>
              <p className="setting-hint">
                {gmFamily(p.program) ? `${gmFamily(p.program)} · ` : ''}{plural(p.notes, 'note')} · {midiName(p.lowest)}–{midiName(p.highest)}
              </p>
              <label className="setting-row">
                Tuning
                <select value={row.tuning} disabled={!row.on} aria-label={`Tuning for ${p.name}`}
                  onChange={(e) => set(i, { tuning: Number(e.target.value) })}>
                  {TUNINGS.map((t, ti) => <option key={t.label} value={ti}>{t.label}</option>)}
                </select>
              </label>
              <label className="setting-row">
                Capo
                <select value={row.capo} disabled={!row.on} aria-label={`Capo for ${p.name}`}
                  onChange={(e) => set(i, { capo: Number(e.target.value) })}>
                  {Array.from({ length: MAX_MIDI_CAPO + 1 }, (_, n) => n).map((n) => (
                    <option key={n} value={n}>{n === 0 ? 'None' : `Fret ${n}`}</option>
                  ))}
                </select>
              </label>
              {row.on && fit && (
                <p className={`midi-pick__fit${miss ? ' midi-pick__fit--warn' : ''}`} data-misses={miss}>
                  {miss ? `Left out: ${fitText(fit)}` : 'Every note fits'}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {tooMany && <p role="alert" className="bar-sheet__error">Choose at most {MAX_MIDI_PARTS} parts ({chosen} chosen).</p>}
      <div className="midi-pick__actions">
        <button type="button" className="btn-quiet" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={chosen === 0 || tooMany} onClick={open}>
          Open {chosen === 1 ? '1 part' : `${chosen} parts`} as tab
        </button>
      </div>
    </Sheet>
  );
}
