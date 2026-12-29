// shareModel.ts — the one Share sheet, in the family order (FAMILY-DESIGN.md §3):
// main output · Quick · For notation apps · As text · Advanced (folded).
//
// Pure: given what is loaded, returns the rows to show. App binds each row id
// to its handler. A row that can't work for the loaded file is left out rather
// than shown disabled, and a group with no rows is left out.

export type ShareRowId =
  | 'pro' | 'hub' | 'print' | 'pdf' | 'image' | 'copy' | 'link' | 'stage'
  | 'gp' | 'midi' | 'musicxml' | 'alphatex'
  | 'chordpro'
  | 'csmpn' | 'svg' | 'vectorPdf' | 'diagnostics';

export type ShareGroupId = 'main' | 'quick' | 'notation' | 'text' | 'advanced';

export interface ShareRow { id: ShareRowId; label: string; hint: string }
export interface ShareGroup { id: ShareGroupId; title: string; folded: boolean; rows: ShareRow[] }

export type ChartMode = 'notation' | 'tablature' | 'alphatab' | 'chord-chart';

export interface ShareCaps {
  mode: ChartMode;
  /** MusicXML is loaded (notation, tab or AlphaTab view of a MusicXML file). */
  hasXml: boolean;
  /** A Guitar Pro / Power Tab file is loaded. */
  hasGp: boolean;
  /** A text chord chart is loaded (ChordPro, Ultimate Guitar, chords over words). */
  hasChart: boolean;
  /** Chord text can be made (chart, MusicXML, or chords found in the Guitar Pro file). */
  hasChordText: boolean;
  /** Drawn tab with no score behind it (a Power Tab file): can be printed and drawn, not converted. */
  hasTab?: boolean;
  /** What is open came from a Band Maverick Pro song. */
  hubSong?: boolean;
  /** A Guitar Pro score shown in another key: only the view moves, the file keeps its written key. */
  viewTransposed?: boolean;
}

const ROW: Record<ShareRowId, Omit<ShareRow, 'id'>> = {
  pro: { label: 'Open in Chord Sheet Maker Pro', hint: 'Fake book, setlists and Perform' },
  hub: { label: 'Save to Band Maverick Pro', hint: 'Adds this to a song in your band, ready for Stage Mode' },
  print: { label: 'Print or save as PDF', hint: 'Best quality; choose Save to Files on iPhone or iPad' },
  pdf: { label: 'PDF file', hint: 'A PDF straight to your downloads' },
  image: { label: 'Image', hint: 'One PNG of the whole score' },
  copy: { label: 'Copy text', hint: 'The chords as ChordPro, ready to paste' },
  link: { label: 'Link a recording', hint: 'Tab Translator Pro reads the audio with this score as a guide' },
  stage: { label: 'Lyrics for the stage', hint: 'Chords removed, big type on black' },
  gp: { label: 'Guitar Pro (.gp)', hint: 'Tab, techniques and tuning kept' },
  midi: { label: 'MIDI', hint: 'One track per part, for a DAW' },
  musicxml: { label: 'MusicXML', hint: 'MuseScore, Dorico, Sibelius' },
  alphatex: { label: 'AlphaTex', hint: 'Tab as plain text' },
  chordpro: { label: 'ChordPro', hint: 'Chords over lyrics, grid or fake book' },
  csmpn: { label: 'CSMPN', hint: "Chord Sheet Maker Pro's own chart text" },
  svg: { label: 'SVG', hint: 'Vector image of the score' },
  vectorPdf: { label: 'Vector PDF (beta)', hint: 'Sharp at any zoom; use Print if a score looks wrong' },
  diagnostics: { label: 'Diagnostics', hint: 'What the MusicXML reader found, as JSON' },
};

function availability(c: ShareCaps): Record<ShareRowId, boolean> {
  const hasScore = c.hasXml || c.hasGp;
  const anything = c.hasChart || hasScore || Boolean(c.hasTab);
  const drawn = c.mode !== 'chord-chart';
  return {
    pro: c.hasChart || c.hasXml || (c.hasGp && c.hasChordText),
    hub: c.hasChart || hasScore,
    print: anything,
    pdf: anything,
    image: drawn && anything,
    copy: c.hasChordText,
    link: hasScore,
    stage: c.hasChart || hasScore,
    gp: hasScore,
    midi: hasScore,
    musicxml: c.hasXml,
    alphatex: hasScore,
    chordpro: c.hasChordText,
    csmpn: c.hasChordText,
    svg: drawn && anything,
    vectorPdf: c.mode === 'notation' && c.hasXml,
    diagnostics: c.mode === 'notation' && c.hasXml,
  };
}

const LAYOUT: { id: ShareGroupId; title: string; folded: boolean; rows: ShareRowId[] }[] = [
  { id: 'main', title: '', folded: false, rows: ['pro', 'hub'] },
  { id: 'quick', title: 'Quick', folded: false, rows: ['print', 'pdf', 'image', 'copy', 'link', 'stage'] },
  { id: 'notation', title: 'For notation apps', folded: false, rows: ['gp', 'midi', 'musicxml', 'alphatex'] },
  { id: 'text', title: 'As text', folded: false, rows: ['chordpro'] },
  { id: 'advanced', title: 'Advanced', folded: true, rows: ['csmpn', 'svg', 'vectorPdf', 'diagnostics'] },
];

function hubHint(c: ShareCaps): string {
  const to = c.hubSong ? 'Adds this to the song it came from, ready for Stage Mode' : ROW.hub.hint;
  return c.hasGp && c.viewTransposed ? `${to}. Saved in its written key` : to;
}

export function buildShareGroups(caps: ShareCaps): ShareGroup[] {
  const ok = availability(caps);
  return LAYOUT
    .map((g) => ({
      id: g.id,
      title: g.title,
      folded: g.folded,
      rows: g.rows.filter((id) => ok[id]).map((id) => ({ id, ...ROW[id], ...(id === 'hub' ? { hint: hubHint(caps) } : {}) })),
    }))
    .filter((g) => g.rows.length > 0);
}
