import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  loadScoreFromBytes,
  loadScoreFromMusicXml,
  scoreFileStem,
  scoreToAlphaTex,
  scoreToGpBytes,
  scoreToMidiBytes,
} from '../scoreExport';

const songsDir = resolve(__dirname, '../../../tests/fixtures/songs');
const peg = () => new Uint8Array(readFileSync(resolve(songsDir, 'Steely Dan - Peg.gp4')));
const ascii = (b: Uint8Array, n: number) => String.fromCharCode(...b.slice(0, n));
const barCount = (s: ReturnType<typeof loadScoreFromBytes>) => s.masterBars.length;

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>Tiny</work-title></work>
<part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
<measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>
</part></score-partwise>`;

describe('scoreExport', () => {
  it('writes a format-1 MIDI file with a track per part', () => {
    const score = loadScoreFromBytes(peg());
    const midi = scoreToMidiBytes(score);
    expect(ascii(midi, 4)).toBe('MThd');
    const format = (midi[8] << 8) | midi[9];
    const tracks = (midi[10] << 8) | midi[11];
    expect(format).toBe(1);
    expect(tracks).toBeGreaterThanOrEqual(score.tracks.length);
  });

  it('writes Guitar Pro 7/8 that loads back with the same bars and tracks', () => {
    const score = loadScoreFromBytes(peg());
    const gp = scoreToGpBytes(score);
    expect(ascii(gp, 2)).toBe('PK');
    const back = loadScoreFromBytes(gp);
    expect(barCount(back)).toBe(barCount(score));
    expect(back.tracks.length).toBe(score.tracks.length);
  });

  it('writes AlphaTex for a MusicXML score', () => {
    const score = loadScoreFromMusicXml(XML);
    expect(barCount(score)).toBe(2);
    const tex = scoreToAlphaTex(score);
    expect(tex).toContain('Tiny');
    expect(tex.length).toBeGreaterThan(20);
  });

  it('refuses empty input with a readable message', () => {
    expect(() => loadScoreFromBytes(new Uint8Array())).toThrow(/No score data/);
    expect(() => loadScoreFromMusicXml('  ')).toThrow(/No MusicXML/);
  });

  it('makes a safe file stem', () => {
    expect(scoreFileStem({ title: 'Peg / Steely Dan.gp4' } as never)).toBe('Peg-Steely-Dan');
    expect(scoreFileStem(null, 'fallback')).toBe('fallback');
    expect(scoreFileStem({ title: '///' } as never)).toBe('score');
  });
});
