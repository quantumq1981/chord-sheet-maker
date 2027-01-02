// W3 part 3: receiving csm:edit:v1.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, test } from 'vitest';
import { loadScoreFromBytes, scoreToMidiBytes } from '../../services/scoreExport';
import { noteMidi } from '../../write/model';
import { setFret } from '../../write/ops';
import { blankScore } from '../../write/templates';
import { toAlphaTex } from '../../write/toAlphaTex';
import { b64ToBytes, EDIT_HANDOFF_KEY, parseEditEnvelope, senderName } from '../editHandoff';
import { editSeed } from '../editSeed';

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const env = (x: object) => JSON.stringify({ v: 1, source: 'tab-translator-pro', ...x });
const peg = () => new Uint8Array(readFileSync('tests/fixtures/songs/Steely Dan - Peg.gp4'));
const parse = (raw: string) => { const p = parseEditEnvelope(raw); if (!p.ok) throw new Error(p.error); return p.env; };

describe('reading the envelope', () => {
  test('key and readable refusals', () => {
    expect(EDIT_HANDOFF_KEY).toBe('csm:edit:v1');
    expect(parseEditEnvelope(null)).toMatchObject({ ok: false, error: expect.stringMatching(/opened already/) });
    expect(parseEditEnvelope('{oops')).toMatchObject({ ok: false, error: expect.stringMatching(/could not be read/) });
    expect(parseEditEnvelope(JSON.stringify({ v: 2, b64: 'AA==' }))).toMatchObject({ ok: false, error: expect.stringMatching(/version/) });
    expect(parseEditEnvelope(env({}))).toMatchObject({ ok: false, error: expect.stringMatching(/no score/) });
    expect(parseEditEnvelope(env({ alphatex: '   ' }))).toMatchObject({ ok: false });
  });
  test('defaults: open in Write; a file wins over text; junk fields dropped', () => {
    const e = parse(env({ b64: 'AA==', filename: 'x.gp', alphatex: '\\title "x" .', open: 'nonsense', title: '  T  ', extra: 1 }));
    expect(e).toEqual({ v: 1, source: 'tab-translator-pro', createdAt: undefined, title: 'T', filename: 'x.gp', b64: 'AA==', alphatex: undefined, open: 'write' });
    expect(parse(env({ alphatex: 'x', open: 'chart' })).open).toBe('chart');
  });
  test('sender names', () => {
    expect(senderName('tab-translator-pro')).toBe('Tab Translator Pro');
    expect(senderName('chord-sheet-maker-pro')).toBe('Chord Sheet Maker Pro');
    expect(senderName('my-app')).toBe('my-app');
    expect(senderName(undefined)).toBe('another app');
  });
  test('base64 round trip', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(Array.from(b64ToBytes(b64(bytes)))).toEqual([0, 1, 2, 250, 255]);
  });
});

describe('the seed', () => {
  test('a Guitar Pro file: every track, Chart gets the original bytes', async () => {
    const bytes = peg();
    const s = await editSeed(parse(env({ b64: b64(bytes), filename: 'Peg.gp4' })));
    expect(s.score.tracks.length).toBeGreaterThan(3);
    expect(s.chartFile.name).toBe('Peg.gp4');
    expect(s.chartFile.bytes).toEqual(bytes);
  });
  test('AlphaTex (what Tab Translator Pro sends): pitches and title kept, Chart gets GP bytes', async () => {
    let score = blankScore('guitar', { bars: 2 });
    score = setFret(score, { track: 0, bar: 0, beat: 0, string: 1 }, 3).score;
    const tex = toAlphaTex({ ...score, title: 'From TTP' });
    const s = await editSeed(parse(env({ alphatex: tex })));
    expect(s.score.title).toBe('From TTP');
    const n = s.score.tracks[0].bars[0].beats[0].notes[0];
    expect(noteMidi(s.score.tracks[0], n)).toBe(48);
    expect(s.chartFile.name).toBe('From TTP.gp');
    expect(() => loadScoreFromBytes(s.chartFile.bytes)).not.toThrow();
  });
  test('a title fills in when the tab has none', async () => {
    const s = await editSeed(parse(env({ alphatex: '\\track "Gtr" \\staff {tabs} 3.2.4 |', title: 'Riff' })));
    expect(s.score.title).toBe('Riff');
  });
  test('a MIDI file is read as tab', async () => {
    const mid = scoreToMidiBytes(loadScoreFromBytes(peg()));
    const s = await editSeed(parse(env({ b64: b64(mid), filename: 'peg.mid' })));
    expect(s.score.tracks.length).toBeGreaterThan(3);
    expect(s.note).toMatch(/Read \d+ parts from MIDI/);
    expect(s.score.title).toBe('peg');
    // Chart gets the tab that was read, not the MIDI: a MIDI file opens the part picker, and the song it came from is lost on the way.
    expect(s.chartFile.name).toBe('peg.gp');
    expect(loadScoreFromBytes(s.chartFile.bytes).tracks.length).toBe(s.score.tracks.length);
  });
  // A small guitar part with a TAB staff (string 1 = high e in MusicXML).
  const TAB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>Tab Song</work-title></work>
<part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines><staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning></staff-details></attributes>
<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><notations><technical><string>5</string><fret>3</fret></technical></notations></note>
</measure></part></score-partwise>`;
  test('MusicXML and MXL with a tab staff open too; a chord-only MusicXML is refused', async () => {
    const xml = new TextEncoder().encode(TAB_XML);
    const s1 = await editSeed(parse(env({ b64: b64(xml), filename: 'tab.musicxml' })));
    expect(s1.score.tracks).toHaveLength(1);
    const n = s1.score.tracks[0].bars[0].beats[0].notes[0];
    expect(noteMidi(s1.score.tracks[0], n)).toBe(48);
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>');
    zip.file('score.xml', TAB_XML);
    const mxl = await zip.generateAsync({ type: 'uint8array' });
    const s2 = await editSeed(parse(env({ b64: b64(mxl), filename: 'tab.mxl' })));
    expect(noteMidi(s2.score.tracks[0], s2.score.tracks[0].bars[0].beats[0].notes[0])).toBe(48);
    const untitled = new TextEncoder().encode(TAB_XML.replace('<work><work-title>Tab Song</work-title></work>', ''));
    expect((await editSeed(parse(env({ b64: b64(untitled), filename: 'riff.musicxml', title: 'My Riff' })))).score.title).toBe('My Riff');
    expect((await editSeed(parse(env({ b64: b64(untitled), filename: 'riff.musicxml' })))).score.title).toBe('riff');
    const chords = new Uint8Array(readFileSync('src/converters/__tests__/fixtures/high-confidence.xml'));
    await expect(editSeed(parse(env({ b64: b64(chords), filename: 'blues.musicxml' })))).rejects.toThrow(/no guitar or bass track/);
  });
  test('refusals: not a score file, damaged base64, unreadable tab', async () => {
    await expect(editSeed(parse(env({ b64: b64(new TextEncoder().encode('{title: Song}\n[C]Hello')), filename: 'song.cho' })))).rejects.toThrow(/can't be edited as tab/);
    expect(parseEditEnvelope(env({ b64: '%%%' }))).toMatchObject({ ok: false, error: expect.stringMatching(/damaged/) });
    await expect(editSeed({ v: 1, b64: '%%%' })).rejects.toThrow(/damaged/);
    await expect(editSeed(parse(env({ alphatex: '\\track "x" \\staff {tabs} 3.2.{{{' })))).rejects.toThrow(/could not be read/);
  });
});
