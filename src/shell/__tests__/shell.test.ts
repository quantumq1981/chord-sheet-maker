import { describe, expect, it } from 'vitest';
import { availablePlaces, currentPlace, ALL_PLACES } from '../places';
import { buildShareGroups, type ShareCaps } from '../shareModel';
import { settingsGroupsFor } from '../settingsModel';

const caps = (over: Partial<ShareCaps>): ShareCaps => ({
  mode: 'notation', hasXml: false, hasGp: false, hasChart: false, hasChordText: false, ...over,
});
const ids = (c: ShareCaps) => buildShareGroups(c).map((g) => [g.id, g.rows.map((r) => r.id)]);

describe('places', () => {
  it('keeps the family order and lists only built places', () => {
    expect(ALL_PLACES.map((p) => p.id)).toEqual(['open', 'chart', 'write', 'library']);
    expect(availablePlaces().map((p) => p.id)).toEqual(['open', 'chart', 'write', 'library']);
    expect(availablePlaces(['library', 'open', 'write']).map((p) => p.id)).toEqual(['open', 'write', 'library']);
  });
  it('is on Open with no file, else follows the choice', () => {
    expect(currentPlace('empty', 'chart')).toBe('open');
    expect(currentPlace('notation', 'chart')).toBe('chart');
    expect(currentPlace('alphatab', 'open')).toBe('open');
    expect(currentPlace('empty', 'write')).toBe('write');
    expect(currentPlace('notation', 'write')).toBe('write');
    expect(currentPlace('empty', 'library')).toBe('library');
    expect(currentPlace('notation', 'library')).toBe('library');
  });
});

describe('share sheet', () => {
  it('orders a MusicXML score as the family does', () => {
    expect(ids(caps({ mode: 'notation', hasXml: true, hasChordText: true }))).toEqual([
      ['main', ['pro', 'hub']],
      ['quick', ['print', 'pdf', 'image', 'copy', 'link', 'stage']],
      ['notation', ['gp', 'midi', 'musicxml', 'alphatex']],
      ['text', ['chordpro']],
      ['advanced', ['csmpn', 'svg', 'vectorPdf', 'diagnostics']],
    ]);
  });
  it('offers Guitar Pro files MIDI and .gp but not MusicXML', () => {
    const g = ids(caps({ mode: 'alphatab', hasGp: true, hasChordText: true }));
    expect(g.find(([id]) => id === 'notation')?.[1]).toEqual(['gp', 'midi', 'alphatex']);
    expect(g[0]).toEqual(['main', ['pro', 'hub']]);
  });
  it('drops Pro and text rows for a Guitar Pro file with no chords', () => {
    const g = ids(caps({ mode: 'alphatab', hasGp: true, hasChordText: false }));
    expect(g.map(([id]) => id)).toEqual(['main', 'quick', 'notation', 'advanced']);
    expect(g[0]).toEqual(['main', ['hub']]);
    expect(g.flatMap(([, rows]) => rows)).not.toContain('copy');
  });
  it('gives a text chart no drawing or notation rows', () => {
    const g = ids(caps({ mode: 'chord-chart', hasChart: true, hasChordText: true }));
    expect(g).toEqual([
      ['main', ['pro', 'hub']],
      ['quick', ['print', 'pdf', 'copy', 'stage']],
      ['text', ['chordpro']],
      ['advanced', ['csmpn']],
    ]);
  });
  it('folds only Advanced and gives every row a hint', () => {
    for (const g of buildShareGroups(caps({ hasXml: true, hasChordText: true }))) {
      expect(g.folded).toBe(g.id === 'advanced');
      for (const r of g.rows) expect(r.hint.length).toBeGreaterThan(5);
    }
  });
  it('keeps print and drawing exports for a Power Tab file (tab, no score)', () => {
    const g = ids(caps({ mode: 'tablature', hasTab: true }));
    expect(g).toEqual([
      ['quick', ['print', 'pdf', 'image']],
      ['advanced', ['svg']],
    ]);
  });
  it('says where Save to Band Maverick Pro puts it, and that a transposed Guitar Pro view is not saved', () => {
    const hint = (o: Parameters<typeof caps>[0]) => buildShareGroups(caps(o)).flatMap((g) => g.rows).find((r) => r.id === 'hub')?.hint;
    expect(hint({ hasXml: true })).toMatch(/a song in your band/);
    expect(hint({ hasXml: true, hubSong: true })).toMatch(/the song it came from/);
    expect(hint({ mode: 'alphatab', hasGp: true, viewTransposed: true })).toMatch(/written key/);
  });
  it('is empty with nothing loaded', () => {
    expect(buildShareGroups(caps({}))).toEqual([]);
  });
});

describe('chart settings', () => {
  it('groups by what each setting changes', () => {
    expect(settingsGroupsFor('notation', true).map((g) => g.id)).toEqual(['print', 'text']);
    expect(settingsGroupsFor('tablature', true).map((g) => g.id)).toEqual(['layout', 'instrument', 'print', 'text']);
    expect(settingsGroupsFor('alphatab', false).map((g) => g.id)).toEqual(['layout', 'print']);
    expect(settingsGroupsFor('chord-chart', true).find((g) => g.id === 'text')?.folded).toBe(true);
  });
});
