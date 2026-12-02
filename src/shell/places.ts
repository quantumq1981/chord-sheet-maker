// places.ts — the family's places for this app (docs/FAMILY-DESIGN.md §1).
//
// Open · Chart · Write · Library. Write (the score & tab editor) and Library
// arrive in later phases; until then only the places that exist are listed, so
// nothing on screen leads to an empty page.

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
export const BUILT_PLACES: readonly PlaceId[] = ['open', 'chart'];

export function availablePlaces(built: readonly PlaceId[] = BUILT_PLACES): Place[] {
  return ALL_PLACES.filter((p) => built.includes(p.id));
}

/**
 * Which place is showing. With no file loaded there is no chart, so the app is
 * always on Open; otherwise the user's choice (Open while a file is loaded lets
 * them pick another file without losing the current one).
 */
export function currentPlace(appMode: string, wantsOpen: boolean): PlaceId {
  if (appMode === 'empty') return 'open';
  return wantsOpen ? 'open' : 'chart';
}
