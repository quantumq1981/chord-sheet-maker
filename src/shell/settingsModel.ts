// settingsModel.ts — which Chart settings groups show for the loaded chart.
// Groups are named by what they change, not by the file format.

import type { ChartMode } from './shareModel';

export type SettingsGroupId = 'layout' | 'instrument' | 'print' | 'text';

export interface SettingsGroup { id: SettingsGroupId; title: string; folded: boolean }

const TITLES: Record<SettingsGroupId, string> = {
  layout: 'Layout',
  instrument: 'Instrument',
  print: 'Print and PDF',
  text: 'Chord text export',
};

/** Groups in display order for a mode. `hasChordText` gates the text-export group. */
export function settingsGroupsFor(mode: ChartMode, hasChordText: boolean): SettingsGroup[] {
  const ids: SettingsGroupId[] = [];
  if (mode === 'chord-chart' || mode === 'tablature' || mode === 'alphatab') ids.push('layout');
  if (mode === 'tablature') ids.push('instrument');
  ids.push('print');
  if (hasChordText) ids.push('text');
  return ids.map((id) => ({ id, title: TITLES[id], folded: id === 'text' }));
}
