import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as BN from '../bandNotes';
// @ts-expect-error — plain JS build script, no types
import { buildBandNotes } from '../../../scripts/build-family-contract.mjs';

const at = (ideas: BN.NoteIdea[]) => ideas.map((i) => [i.at ?? i.kind ?? '-', i.nth ?? 0, i.bar ?? 0, BN.ideaText(i)]);
const FORM = ['Intro', 'Verse 1', 'Chorus 1', 'Verse 2', 'Chorus 2', 'Guitar Solo', 'Verse 3', 'Chorus 3', 'Outro'].map((name) => ({ name }));
const where = (text: string, field: 'global' | 'intro_cue' | 'transition_outro' | 'drums' = 'global') => {
  const p = BN.placeNotes(BN.readNotes({ [field]: text }).ideas, FORM);
  return { on: p.sections.flatMap((s, i) => (s.length ? [FORM[i].name] : [])), whole: p.whole.map((i) => BN.ideaText(i)) };
};

describe('which section an idea belongs to', () => {
  it.each([
    ['After third verse, build slowly.', ['Verse 3']],
    ['Hold back until the last chorus.', ['Chorus 3']],
    ['Coming out of first solo, quick stops.', ['Guitar Solo']],
    ['Chorus has hits on 1.', ['Chorus 1', 'Chorus 2', 'Chorus 3']],
    ['Verse 2 is drums and bass only.', ['Verse 2']],
    ['[Cold Open] guitar alone.', ['Intro']],
    ['In the final four bars, two accents a bar.', ['Outro']],
  ])('%s', (text, on) => expect(where(text)).toEqual({ on, whole: [] }));
  it('keeps an idea for the whole song when it names several sections, none, or one the form lacks', () => {
    for (const t of ['Guitar covers the melody through verse and chorus.', 'Keep it relaxed.', 'Drop out in verse 5.', 'Bridge is half time.'])
      expect(where(t)).toEqual({ on: [], whole: [t] });
  });
  it('an intro note opens the song and an ending note closes it, whatever else they mention', () => {
    expect(where('Bass starts, then drums.', 'intro_cue').on).toEqual(['Intro']);
    expect(where('Tag the chorus 4x, out on the 4th.', 'transition_outro').on).toEqual(['Outro']);
  });
  it('a sentence without a section follows the one before it on its line', () => {
    expect(where('Chorus has hits, then break. Band is back in on the IV.').on).toEqual(['Chorus 1', 'Chorus 2', 'Chorus 3']);
    expect(where('Verse 2 is quiet.\nStay relaxed.').whole).toEqual(['Stay relaxed.']);
  });
  it('a sentence ending in a colon speaks for the bullets under it, and only those', () => {
    const n = BN.readNotes({ form_harmony: 'During solos the rhythm parts change:\n• Bars 7 to 8: walk up\n• Slide in bar 10\nPlay it straight after that.' });
    expect(at(n.ideas).map((x) => x.slice(0, 3))).toEqual([['SOLO_INSTRUMENTAL', 0, 0], ['SOLO_INSTRUMENTAL', 0, 7], ['SOLO_INSTRUMENTAL', 0, 10], ['-', 0, 0]]);
  });
  it('under a section heading the heading decides', () => {
    const n = BN.readNotes({ general_notes: 'CHORUS\nSame chords as the verse.\nREHEARSAL MARK B · KICK\n• Leave space' });
    expect(at(n.ideas)).toEqual([['CHORUS', 0, 0, 'Same chords as the verse.'], ['-', 0, 0, 'Rehearsal mark B · kick: Leave space']]);
  });
  it('names who it is for, once', () => {
    expect(at(BN.readNotes({ drums: 'Train groove', keys: '[Keys Lead-In]', global: 'Keys: [Keys Lead-In]\nBass: roots only' }).ideas).map((x) => x[3]))
      .toEqual(['Drums: Train groove', 'Keys: [Keys Lead-In]', 'Bass: roots only']);
  });
  it('loses no words: every line is an idea, repeats once, set tags never', () => {
    const n = BN.readNotes({ form_harmony: '1. One thing\n2. Another thing. And more!', global: '[OPENER] Establish groove before vocal.\nOne thing', endingCue: '[CLOSER] Extended vamp – end on visual cue.' });
    expect(n.ideas.map((i) => i.text)).toEqual(['One thing', 'Another thing.', 'And more!']);
    const p = BN.placeNotes(n.ideas, []);
    expect(p.whole).toEqual(n.ideas);
  });
  it('reads typed notation and damaged text as plain characters', () => {
    expect(BN.readNotes({ global: 'Ends on \u2160 in E\u266d' }).ideas[0].text).toBe('Ends on I in Eb');
    expect(BN.readNotes({ global: 'xx' }, { clean: () => 'fixed' }).ideas[0].text).toBe('fixed');
    expect(BN.readNotes({}).ideas).toEqual([]);
  });
});

describe('the form, where the notes spell it out', () => {
  const sections = (text: string, key?: string) => BN.readNotes({ form_harmony: text }, { key }).form?.sections ?? null;
  it('arrows, and which song of a medley they describe', () => {
    const f = BN.readNotes({ form_harmony: '"Second Tune" structure: Intro -> Verse -> Chorus -> Solo.' }).form;
    expect(f).toEqual({ of: 'Second Tune', sections: ['Intro', 'Verse', 'Chorus', 'Solo'].map((name) => ({ name, bars: null })) });
  });
  it('a grid of roman numerals in the song’s key, only when it has as many bars as it says', () => {
    expect(sections('8-bar minor blues:\ni - iv - i - i | V7 - iv - i - V7', 'Em')).toEqual([{ name: '8-bar form', bars: 8, chords: ['Em', 'Am', 'Em', 'Em', 'B7', 'Am', 'Em', 'B7'] }]);
    expect(sections('8-bar minor blues:\ni - iv - i', 'Em')).toEqual([{ name: '8-bar form', bars: 8, guess: true }]);
    expect(sections('8-bar minor blues:\ni - iv - i - i | V7 - iv - i - V7')).toEqual([{ name: '8-bar form', bars: 8, guess: true }]);
  });
  it('a 12-bar blues is a guess, in the key the notes name when the song has none', () => {
    const s = sections('12-bar blues in A with a quick change')!;
    expect(s[0]).toMatchObject({ bars: 12, guess: true });
    expect(s[0].chords!.slice(0, 5)).toEqual(['A7', 'D7', 'A7', 'A7', 'D7']);
  });
  it('headed sections: stated bars, chords only when they fill them, null when nobody wrote it', () => {
    expect(sections('INTRO\nGuitar alone\nVERSE (8-BAR CYCLE)\n• Bars 1-4: between Emaj7 for two bars and C#m7 for two bars\n• Bars 5-8: F#m7 then A/B\nPRE-CHORUS\nF#m7 for two bars, followed by A/B for another two bars\nCHORUS (8 BARS)\n• Bars 1-4: Emaj7')).toEqual([
      { name: 'Intro', bars: null },
      { name: 'Verse', bars: 8, chords: ['Emaj7', 'Emaj7', 'C#m7', 'C#m7', 'F#m7', 'F#m7', 'A/B', 'A/B'] },
      { name: 'Pre-chorus', bars: 4, chords: ['F#m7', 'F#m7', 'A/B', 'A/B'] },
      { name: 'Chorus', bars: 8 },
    ]);
  });
  it('the key of the original, or of the next song, is not this song\u2019s', () => {
    const key = (t: string) => BN.readNotes({ general_notes: t }).key;
    expect(key('Originally in the key of G. Transposed down to F.')).toBeNull();
    expect(key('Guitar transitions into the next one in the key of E.')).toBeNull();
    expect(key('The original is in the key of G.\nWe play it in the key of A minor.')).toBe('Am');
  });
  it('the same words for another player, or under another heading, are another note', () => {
    const drop = BN.readNotes({ drums: 'Lay out in verse 2.', bass: 'Lay out in verse 2.', global: 'Lay out in verse 2.' }).ideas;
    expect(drop.map((i) => BN.ideaText(i))).toEqual(['Drums: Lay out in verse 2.', 'Bass: Lay out in verse 2.']);
    const under = BN.readNotes({ global: 'VERSE\nHold back.\nCHORUS\nHold back.\nBRIDGE\nHold back.\nHold back.' }).ideas;
    expect(under.map((i) => i.kind)).toEqual(['VERSE', 'CHORUS', 'BRIDGE']);
  });
  it('an instruction in capitals with nothing under it is kept', () => {
    expect(BN.readNotes({ endingCue: 'STOP ON CUE' }).ideas).toEqual([{ field: 'endingCue', text: 'STOP ON CUE', at: 'end' }]);
    expect(BN.readNotes({ drums: 'NO CYMBALS\nCHORUS\nRide bell.' }).ideas.map((i) => [i.label, i.text, i.kind])).toEqual([['Drums', 'NO CYMBALS', undefined], ['Drums', 'Ride bell.', 'CHORUS']]);
    expect(BN.readNotes({ global: 'VERSE\nCHORUS\nLoud.' }).ideas.map((i) => i.text)).toEqual(['Loud.']);
  });
  it('a numbered heading speaks for that one section', () => {
    const at = (text: string, names: string[]) => BN.placeNotes(BN.readNotes({ global: text }).ideas, names.map((name) => ({ name }))).sections.map((x) => x.length);
    const song = ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'];
    expect(at('VERSE 2\nDrums only.', song)).toEqual([0, 0, 1, 0]);
    expect(at('LAST CHORUS:\nEverybody in.', song)).toEqual([0, 0, 0, 1]);
    expect(at('VERSES 1-2\nHold back.', song)).toEqual([1, 0, 1, 0]);
    expect(at('VERSE 3\nDrums only.', ['Verse 1', 'Verse 3', 'Solo'])).toEqual([0, 1, 0]);
  });
  it('sections listed with their bars', () => {
    const want = [{ name: 'Intro', bars: 4 }, { name: 'Verse 1', bars: 16 }, { name: 'Chorus', bars: 8 }, { name: 'Chorus', bars: 8 }];
    expect(sections('Intro: 4 bars\nDrums stay on the hat.\nVerse 1: 16 bars\nChorus (8 bars) x2')).toEqual(want);
    expect(sections('Intro 4 bars, Verse 1 - 16 bars, Chorus: 8 bars x2.')).toEqual(want);
    expect(sections('Verse: 16 bars')).toBeNull();
    expect(sections('Solo for 8 bars, then watch the bridge for 4 bars.\nAfter the intro, 4 bars of drums.')).toBeNull();
  });
  it('a listed length is a note only where the form has another', () => {
    const { ideas } = BN.readNotes({ form_harmony: 'Intro: 4 bars\nVerse 1: 16 bars' });
    const at = (bars: number) => BN.placeNotes(ideas, [{ name: 'Intro', bars: 4 }, { name: 'Verse 1', bars }]);
    expect(at(16)).toEqual({ sections: [[], []], whole: [] });
    expect(at(12).sections[1].map((i) => i.text)).toEqual(['Verse 1: 16 bars']);
    expect(BN.placeNotes(ideas, []).whole).toHaveLength(2);
  });
  it('prose is not a form', () => expect(sections('Exactly like the record. Watch the bridge.')).toBeNull());
  it('typed: counts, repeats and numbered verses', () => {
    expect(BN.readForm('Intro 4, Verse 1 16 -> 8-bar chorus x2; Verse 2, Outro 4')!.sections.map((s) => [s.name, s.bars])).toEqual(
      [['Intro', 4], ['Verse 1', 16], ['Chorus', 8], ['Chorus', 8], ['Verse 2', null], ['Outro', 4]]);
    for (const t of ['', 'hello', '12', 'Verse 999 bars']) expect(BN.readForm(t), t).toBeNull();
  });
  it('writes a chart whose notes cannot add bars or sections', () => {
    expect(BN.formChart({ title: 'T', key: 'E' }, { sections: [{ name: 'Verse', bars: 5 }, { name: 'Solo', bars: null }] }))
      .toBe('Title: T\nKey: E\n\n- Verse\n| N.C. | N.C. | N.C. | N.C. |\n| N.C. |\n\n- Solo\n');
    expect(BN.readForm('Verse "|: {x} 8')!.sections[0].name).toBe('Verse : x');
  });
});

describe('what doesn’t agree', () => {
  const notes = BN.readNotes({ global: '119 BPM, straight 8ths, in the key of A.' });
  it('names each difference and leaves the song alone', () => {
    expect(BN.disagreements({ bpm: '112', key: 'C', style: 'swing' }, notes, { bpm: 100, key: 'Em' }).map((d) => d.field)).toEqual(['bpm', 'bpm', 'key', 'key', 'feel']);
    expect(BN.disagreements({ bpm: 119, key: 'Am', style: 'rock' }, notes, { bpm: 119.4, key: 'A' })).toEqual([]);
    expect(BN.disagreements({}, notes, null)).toEqual([]);
  });
  it('finds the song a segue goes to, never the song itself or one only mentioned', () => {
    const into = (t: string, own = 'Cold Tune') => BN.segueInto(BN.readNotes({ transition_outro: t }).ideas, own, ['Red Barn', 'Red Barn Blues', 'Peg']);
    expect(into('[Direct Segue] into Red Barn intro')).toBe('Red Barn');
    expect(into('then transitions into Peg with a count')).toBe('Peg');
    expect(into('Segue into Red Barn', 'Red Barn / Other')).toBeNull();
    expect(into('Same groove as Red Barn')).toBeNull();
  });
});

describe('generated vendor copy of the band notes', () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
  it('is fresh, runs as a plain script after the contract, and has nothing older Safari can’t parse', () => {
    const js = read('vendor', 'band-notes.js');
    expect(js).toBe(buildBandNotes(read('bandNotes.ts'), read('familyContract.ts')));
    const win: Record<string, unknown> = {};
    for (const s of [read('vendor', 'family-contract.js'), js]) new Function('module', 'self', s)(undefined, win);
    expect((win.BandNotes as typeof BN).readForm('Verse 8')).toEqual(BN.readForm('Verse 8'));
    expect(/<!--|<\/script|\(\?<[=!]/i.test(js)).toBe(false);
  });
});
