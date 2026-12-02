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
