import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES } from '../../family/familyContract';
import { readInbox, sendToHub, type InboxBackend, type InboxItem } from '../../family/familyInbox';
import { loadScoreFromMusicXml, scoreToGpBytes, loadScoreFromBytes } from '../../services/scoreExport';
import { hubArtifact, songFromChart, songFromScore } from '../hubSave';

const XML = `<?xml version="1.0"?><score-partwise version="3.1"><work><work-title>Blue Bossa</work-title></work><identification><creator type="composer">Kenny Dorham</creator></identification><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>-3</fifths><mode>minor</mode></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration><type>half</type><dot/></note></measure></part></score-partwise>`;

describe('song details', () => {
  it('come from the score itself', () => {
    const s = songFromScore(loadScoreFromMusicXml(XML), 'file-name', null);
    expect(s).toEqual({ title: 'Blue Bossa', artist: 'Kenny Dorham', key: 'Cm', timeSig: '3/4' });
    expect(s.bpm).toBeUndefined(); // AlphaTab answers 120 for a file that names no tempo
  });
  it('survive the trip through Guitar Pro bytes', () => {
    const gp = loadScoreFromBytes(scoreToGpBytes(loadScoreFromMusicXml(XML)));
    expect(songFromScore(gp, 'x')).toMatchObject({ title: 'Blue Bossa', key: 'Cm', timeSig: '3/4' });
  });
  it('never invent a key: no sharps or flats in major says nothing', () => {
    expect(songFromScore({ title: 'Peg', masterBars: [{ keySignature: 0, keySignatureType: 0 }] }, 'x').key).toBeUndefined();
    expect(songFromScore({ title: 'Peg', masterBars: [{ keySignature: 0, keySignatureType: 1 }] }, 'x').key).toBe('Am');
    expect(songFromScore({ title: 'Peg', masterBars: [] }, 'x')).toEqual({ title: 'Peg' });
  });
  it('use the file name when the score has no real title, and drop a silly tempo', () => {
    expect(songFromScore({ title: 'Untitled' }, 'St. Louis Blues').title).toBe('St. Louis Blues');
    expect(songFromScore({ title: ' ' }, '').title).toBe('Untitled');
    expect(songFromScore({ title: 'x', tempo: 9 }, '').bpm).toBeUndefined();
    expect(songFromScore({ title: 'x', tempo: 117.4 }, '').bpm).toBe(117);
  });
  it('come from a chord chart, in the key it is shown in', () => {
    expect(songFromChart({ title: 'Landslide', artist: 'Fleetwood Mac', tempo: '80 bpm', time: '4/4' }, 'f', 'Eb')).toEqual({ title: 'Landslide', artist: 'Fleetwood Mac', key: 'Eb', bpm: 80, timeSig: '4/4' });
    expect(songFromChart({ time: 'common' }, 'My Song', null)).toEqual({ title: 'My Song' });
  });
});

describe('the file', () => {
  it('is the kind that loses nothing', () => {
    const a = hubArtifact({ kind: 'chart', chordpro: '[C]la' }, 'AC/DC: Live?');
    expect(a.ok && a.artifact).toMatchObject({ format: 'chordpro', name: 'AC DC Live.cho', role: 'stage', text: '[C]la' });
    const x = hubArtifact({ kind: 'musicxml', xml: XML }, 'Blue Bossa');
    expect(x.ok && x.artifact).toMatchObject({ format: 'musicxml', name: 'Blue Bossa.musicxml', type: 'application/xml' });
    const g = hubArtifact({ kind: 'gp', bytes: new Uint8Array([80, 75]) }, '');
    expect(g.ok && g.artifact).toMatchObject({ format: 'gp', name: 'Chart.gp' });
  });
  it('is refused with a sentence when there is nothing, or too much', () => {
    expect(hubArtifact({ kind: 'chart', chordpro: ' \n' }, 'x')).toEqual({ ok: false, reason: 'There are no chords in this chart to save.' });
    expect(hubArtifact({ kind: 'gp', bytes: new Uint8Array() }, 'x')).toMatchObject({ ok: false });
    const big = hubArtifact({ kind: 'gp', bytes: new Uint8Array(MAX_FILE_BYTES + 1) }, 'x');
    expect(big.ok === false && big.reason).toMatch(/15 MB/);
  });
  it('arrives in the inbox whole, with its song', async () => {
    const kept: InboxItem[] = [];
    const backend: InboxBackend = { put: async (i) => { kept.push(structuredClone(i)); }, all: async () => kept, remove: async () => {} };
    const hub = { app: 'bandleaderhq' as const, bandId: 'b1', songId: 's1' };
    const a = hubArtifact({ kind: 'musicxml', xml: XML }, 'Blue Bossa');
    if (!a.ok) throw new Error(a.reason);
    const sent = await sendToHub({ song: { title: 'Blue Bossa', key: 'Cm' }, artifacts: [a.artifact] }, { source: 'chord-sheet-maker', hub }, { backend, talk: null, origin: 'https://x' });
    expect(sent).toMatchObject({ ok: true, hubOpen: false });
    const { items, damaged } = await readInbox(backend, new Date());
    expect(damaged).toEqual([]);
    expect(items[0].envelope).toMatchObject({ source: 'chord-sheet-maker', hub, song: { title: 'Blue Bossa', key: 'Cm' } });
    expect(new TextDecoder().decode(items[0].files.f1.bytes)).toBe(XML);
  });
});
