// places.ts — the family's places for this app (docs/FAMILY-DESIGN.md §1).
//
// Open · Chart · Write · Library. Write (the score & tab editor) arrived in
// Phase W2a, Library (saved songs and setlists) in W4. Only places that exist are
// listed, so nothing on screen leads to an empty page.

export type PlaceId = 'open' | 'chart' | 'write' | 'library';

export interface Place {
  id: PlaceId;
  label: string;
  icon: 'open' | 'chart' | 'write' | 'library';
}

export const ALL_PLACES: readonly Place[] = [
  { id: 'open', label: 'Open', icon: 'open' },
  { id: 'chart', label: 'Chart', icon: 'chart' },
  { id: 'write', label: 'Write', icon: 'write' },
  { id: 'library', label: 'Library', icon: 'library' },
];

/** Places built so far, in family order. */
export const BUILT_PLACES: readonly PlaceId[] = ['open', 'chart', 'write', 'library'];

export function availablePlaces(built: readonly PlaceId[] = BUILT_PLACES): Place[] {
  return ALL_PLACES.filter((p) => built.includes(p.id));
}

/**
 * Which place is showing, from the user's last choice. Chart needs a loaded file,
 * so with none it falls back to Open; Open, Write and Library work without one
 * (Write can start from a blank template).
 */
export function currentPlace(appMode: string, choice: PlaceId): PlaceId {
  if (choice === 'write' || choice === 'open' || choice === 'library') return choice;
  if (choice === 'chart' && appMode !== 'empty') return 'chart';
  return 'open';
}
