// templates.ts — blank scores to write from scratch (pure).

import { emptyBar, type EditScore, type TimeSig } from './model';

export interface Template {
  id: string;
  label: string;
  trackName: string;
  /** Open strings, MIDI, low → high. */
  tuning: number[];
}

export const TEMPLATES: readonly Template[] = [
  { id: 'guitar', label: 'Guitar (standard)', trackName: 'Guitar', tuning: [40, 45, 50, 55, 59, 64] },
  { id: 'dropd', label: 'Guitar (Drop D)', trackName: 'Guitar', tuning: [38, 45, 50, 55, 59, 64] },
  { id: 'guitar7', label: '7-string guitar', trackName: 'Guitar', tuning: [35, 40, 45, 50, 55, 59, 64] },
  { id: 'bass', label: 'Bass (4-string)', trackName: 'Bass', tuning: [28, 33, 38, 43] },
];

export function blankScore(templateId: string, opts: { bars?: number; timeSig?: TimeSig; tempo?: number } = {}): EditScore {
  const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES[0];
  const ts = opts.timeSig ?? { num: 4, den: 4 };
  const bars = Math.max(1, opts.bars ?? 8);
  return {
    title: 'Untitled',
    artist: '',
    tempo: opts.tempo ?? 120,
    tracks: [
      {
        name: t.trackName,
        tuning: [...t.tuning],
        capo: 0,
        bars: Array.from({ length: bars }, () => emptyBar(ts)),
      },
    ],
  };
}

export interface TuningPreset {
  label: string;
  /** Open strings, MIDI, low → high. */
  tuning: number[];
}

/** Tunings offered for a track, grouped by string count (the count can't change). */
export const TUNINGS: readonly TuningPreset[] = [
  { label: 'Standard (E A D G B E)', tuning: [40, 45, 50, 55, 59, 64] },
  { label: 'Drop D (D A D G B E)', tuning: [38, 45, 50, 55, 59, 64] },
  { label: 'Half step down (Eb)', tuning: [39, 44, 49, 54, 58, 63] },
  { label: 'Whole step down (D)', tuning: [38, 43, 48, 53, 57, 62] },
  { label: 'Open G (D G D G B D)', tuning: [38, 43, 50, 55, 59, 62] },
  { label: 'Open D (D A D F# A D)', tuning: [38, 45, 50, 54, 57, 62] },
  { label: 'Open E (E B E G# B E)', tuning: [40, 47, 52, 56, 59, 64] },
  { label: 'DADGAD', tuning: [38, 45, 50, 55, 57, 62] },
  { label: '7-string standard (B E A D G B E)', tuning: [35, 40, 45, 50, 55, 59, 64] },
  { label: 'Bass standard (E A D G)', tuning: [28, 33, 38, 43] },
  { label: 'Bass Drop D (D A D G)', tuning: [26, 33, 38, 43] },
  { label: 'Bass 5-string (B E A D G)', tuning: [23, 28, 33, 38, 43] },
];

/** The presets a track with `strings` strings can switch to. */
export function tuningsFor(strings: number): TuningPreset[] {
  return TUNINGS.filter((t) => t.tuning.length === strings);
}
