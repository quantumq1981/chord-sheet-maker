import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs build script, no types
import { buildFamilyContract, buildFamilyInbox } from '../../../scripts/build-family-contract.mjs';
import * as FC from '../familyContract';
import { EDIT_HANDOFF_KEY, parseEditEnvelope } from '../../shell/editHandoff';
import { SCAN_HANDOFF_KEY, buildScanEnvelope, scanHandoffUrl } from '../../shell/scanHandoff';

const FIXTURES = join(__dirname, '..', 'fixtures');
const fixtureNames = readdirSync(FIXTURES).filter((f) => f.endsWith('.json')).sort();
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const channelOf = (name: string) => name.split('.')[0] as FC.ChannelId;

const HUB: FC.HubRef = { app: 'bandleaderhq', bandId: 'band_1', songId: 'song_42', returnTo: '/Setlist-Generator-v3.0.1-bandmgtpro/?song=song_42' };
const NOW = new Date('2026-12-21T12:00:00.000Z');

describe('channels match the receivers and senders that ship today', () => {
  it('uses the same keys and paths as this repo’s own handoff code', () => {
    expect(FC.CHANNELS.edit.key).toBe(EDIT_HANDOFF_KEY);
    expect(FC.CHANNELS.decode.key).toBe(SCAN_HANDOFF_KEY);
    expect(scanHandoffUrl('https://quantumq1981.github.io')).toBe('https://quantumq1981.github.io/Tab-Translator-Pro/?import=decode');
    expect(scanHandoffUrl('https://bandmaverickpro.com')).toBe('https://bandmaverickpro.com/tabs/?import=decode');
  });
  it('builds every receiver URL on the family origin', () => {
    expect(FC.channelUrl('chart')).toBe('https://quantumq1981.github.io/chord-sheet-maker-pro/?import=handoff');
    expect(FC.channelUrl('edit', 'https://example.com/')).toBe('https://example.com/chord-sheet-maker/?import=edit');
    expect(FC.channelUrl('lyrics')).toMatch(/\/chord-sheet-maker-pro\/\?import=lyrics$/);
    expect(FC.channelUrl('hubInbox')).toMatch(/\/Setlist-Generator-v3\.0\.1-bandmgtpro\/\?import=hub$/);
  });
  it('gives every channel a distinct key', () => {
    const keys = Object.values(FC.CHANNELS).map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('golden fixtures', () => {
  it('has fixtures for every channel, valid and invalid', () => {
    for (const ch of Object.keys(FC.CHANNELS)) {
      expect(fixtureNames.some((n) => n.startsWith(`${ch}.valid`))).toBe(true);
      expect(fixtureNames.some((n) => n.startsWith(`${ch}.invalid`))).toBe(true);
    }
  });
  for (const name of fixtureNames) {
    const ch = channelOf(name);
    if (name.includes('.valid')) {
      it(`${name} reads, and re-reading its result is a fixed point`, () => {
        const r = FC.readEnvelope(ch, fixture(name));
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const again = FC.readEnvelope(ch, JSON.stringify(r.value));
        expect(again).toEqual(r);
      });
    } else {
      it(`${name} is refused with a sentence`, () => {
        const r = FC.readEnvelope(ch, fixture(name));
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/\.$/);
      });
    }
  }
});

describe('readers', () => {
  it('never throw on junk', () => {
    for (const ch of Object.keys(FC.CHANNELS) as FC.ChannelId[]) {
      for (const junk of [null, undefined, '', '{', '[]', '42', 'null', { v: 1 }, { v: '1' }, [], 0]) {
        const r = FC.readEnvelope(ch, junk);
        expect(r.ok).toBe(false);
      }
    }
  });
  it('drops parts without CSMPN and reads at most 16', () => {
    const r = FC.readChartEnvelope(fixture('chart.valid.parts.json'));
    expect(r.ok && r.value.parts?.map((p) => p.name)).toEqual(['Guitar', 'Bass']);
    const many = { v: 1, formats: { csmpn: '| C |' }, parts: Array.from({ length: 20 }, (_, i) => ({ name: `P${i}`, formats: { csmpn: '| C |' } })) };
    const m = FC.readChartEnvelope(many);
    expect(m.ok && m.value.parts?.length).toBe(16);
  });
  it('keeps only known intents', () => {
    const r = FC.readDecodeEnvelope({ v: 1, b64: 'AAAA', intent: 'explode' });
    expect(r.ok && r.value.intent).toBeUndefined();
  });
  it('prefers a file over text in an edit envelope, as the receiver does', () => {
    const r = FC.readEditEnvelope({ v: 1, b64: 'AAAA', alphatex: '. 3.3 |' });
    expect(r.ok && r.value.b64).toBe('AAAA');
    expect(r.ok && r.value.alphatex).toBeUndefined();
    expect(r.ok && r.value.open).toBe('write');
  });
  it('strips whitespace from base64 before checking it', () => {
    const r = FC.readDecodeEnvelope({ v: 1, b64: 'UEsD\nBA==' });
    expect(r.ok && r.value.b64).toBe('UEsDBA==');
  });
  it('ignores hub artifacts with the wrong payload for their format', () => {
    const r = FC.readHubInboxEnvelope({
      v: 1, song: { title: 'T', bpm: -3, timeSig: 'four' },
      artifacts: [
        { kind: 'chart', format: 'csmpn', name: 'a', b64: 'AAAA' },
        { kind: 'score', format: 'gp', name: 'b.gp', b64: 'AAAA' },
        { kind: 'nope', format: 'gp', name: 'c.gp', b64: 'AAAA' },
      ],
    });
    expect(r.ok && r.value.artifacts.map((a) => a.name)).toEqual(['b.gp']);
    expect(r.ok && r.value.song).toEqual({ title: 'T' });
  });
});

describe('hub reference', () => {
  it('rides through every channel', () => {
    for (const name of ['chart.valid.hub.json', 'decode.valid.scan.hub.json', 'edit.valid.hub.json', 'hubInbox.valid.json']) {
      const r = FC.readEnvelope(channelOf(name), fixture(name));
      expect(r.ok && r.value.hub).toEqual(HUB);
    }
  });
  it('a bad hub is dropped without sinking the envelope', () => {
    const r = FC.readChartEnvelope({ v: 1, formats: { csmpn: '| C |' }, hub: { app: 'other', bandId: 'b', songId: 's' } });
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.hub).toBeUndefined();
  });
  it.each([
    ['https://evil.example/', false], ['//evil.example/x', false], ['/\\evil', false], ['javascript:alert(1)', false],
    ['/a\nb', false], ['', false], ['relative/path', false], ['/' + 'x'.repeat(600), false],
    ['/Setlist-Generator-v3.0.1-bandmgtpro/?song=s1', true], ['/', true],
  ])('returnTo %j safe = %s', (p, safe) => {
    expect(FC.isSafeReturnPath(p)).toBe(safe);
    const ref = FC.readHubRef({ ...HUB, returnTo: p });
    expect(ref?.returnTo).toBe(safe ? p : undefined);
  });
  it('accepts numeric ids as strings and refuses empty or overlong ones', () => {
    expect(FC.readHubRef({ app: 'bandleaderhq', bandId: 7, songId: 'x' })).toEqual({ app: 'bandleaderhq', bandId: '7', songId: 'x' });
    expect(FC.readHubRef({ app: 'bandleaderhq', bandId: ' ', songId: 'x' })).toBeNull();
    expect(FC.readHubRef({ app: 'bandleaderhq', bandId: 'b', songId: 'x'.repeat(129) })).toBeNull();
  });
});

describe('builders', () => {
  const sender = { source: 'bandleaderhq', now: NOW, hub: HUB };
  it('stamp source, time and hub and return the exact string to store', () => {
    const r = FC.buildChartEnvelope({ title: 'T', formats: { csmpn: '| C |' } }, sender);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ v: 1, source: 'bandleaderhq', createdAt: NOW.toISOString(), hub: HUB });
    expect(JSON.parse(r.json)).toEqual(r.value);
  });
  it('round-trip bytes through base64', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 31) % 256);
    const r = FC.buildDecodeEnvelope({ filename: 'a.gp', bytes, intent: 'scan' }, sender);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.b64.length).toBe(FC.base64Length(bytes.length));
    expect(Uint8Array.from(Buffer.from(r.value.b64, 'base64'))).toEqual(bytes);
  });
  it('refuse empty files, oversized files and a bad hub', () => {
    expect(FC.buildDecodeEnvelope({ filename: 'a.gp', bytes: new Uint8Array(0) }, sender).ok).toBe(false);
    const big = new Uint8Array(Math.ceil(FC.MAX_ENVELOPE_CHARS * 0.75) + 10);
    const r = FC.buildEditEnvelope({ filename: 'big.gp', bytes: big }, sender);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/too large/);
    const bad = FC.buildChartEnvelope({ formats: { csmpn: '| C |' } }, { source: 'x', hub: { app: 'bandleaderhq', bandId: '', songId: '' } });
    expect(bad.ok).toBe(false);
  });
  it('refuse text that would exceed the budget', () => {
    const r = FC.buildChartEnvelope({ formats: { musicxml: 'x'.repeat(FC.MAX_ENVELOPE_CHARS) } }, sender);
    expect(r.ok).toBe(false);
  });
  it('restamp a received envelope with the new sender (and drop its old hub)', () => {
    const received = FC.readChartEnvelope(fixture('chart.valid.hub.json'));
    expect(received.ok).toBe(true);
    if (!received.ok) return;
    const later = new Date('2027-01-01T00:00:00.000Z');
    const r = FC.buildChartEnvelope(received.value, { source: 'chord-sheet-maker-pro', now: later });
    expect(r.ok && r.value.source).toBe('chord-sheet-maker-pro');
    expect(r.ok && r.value.createdAt).toBe(later.toISOString());
    expect(r.ok && r.value.hub).toBeUndefined();
    const withHub = FC.buildChartEnvelope(received.value, { source: 'x', hub: { ...HUB, songId: 'other' } });
    expect(withHub.ok && withHub.value.hub?.songId).toBe('other');
  });
  it('refuse without a sender name', () => {
    expect(FC.buildLyricsEnvelope({ lyrics: 'la' }, { source: ' ' }).ok).toBe(false);
  });
  it('build envelopes this repo’s shipped edit receiver accepts', () => {
    const r = FC.buildEditEnvelope({ filename: 'a.gp', bytes: new Uint8Array([1, 2, 3]), title: 'A' }, sender);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = parseEditEnvelope(r.json);
    expect(parsed.ok && parsed.env).toMatchObject({ title: 'A', filename: 'a.gp', b64: 'AQID', open: 'write' });
  });
  it('read what this repo’s shipped scan sender writes', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
    const s = buildScanEnvelope(jpeg, 'page.jpg', NOW);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const r = FC.readDecodeEnvelope(JSON.stringify(s.envelope));
    expect(r.ok && r.value).toMatchObject({ intent: 'scan', filename: 'page.jpg', source: 'chord-sheet-maker' });
  });
  it('every channel round-trips build → read', () => {
    const results = [
      FC.buildChartEnvelope({ formats: { chordpro: '[C]la' } }, sender),
      FC.buildDecodeEnvelope({ filename: 'a.pdf', bytes: new Uint8Array([37, 80, 68, 70]) }, sender),
      FC.buildLyricsEnvelope({ title: 'T', lyrics: 'VERSE\nla' }, sender),
      FC.buildEditEnvelope({ alphatex: '. 3.3 |' }, sender),
      FC.buildHubInboxEnvelope({ song: { title: 'T' }, artifacts: [{ kind: 'chart', format: 'chordpro', name: 'T.cho', text: '[C]la' }] }, sender),
    ];
    const channels: FC.ChannelId[] = ['chart', 'decode', 'lyrics', 'edit', 'hubInbox'];
    results.forEach((r, i) => {
      expect(r.ok).toBe(true);
      if (r.ok) expect(FC.readEnvelope(channels[i], r.json)).toEqual({ ok: true, value: r.value });
    });
  });
});

describe('csmpnHeader', () => {
  it('writes the header lines Pro’s chips read, skipping blanks', () => {
    expect(FC.csmpnHeader({ title: 'Mustang Sally', artist: 'Wilson Pickett', key: 'C', bpm: 104, timeSig: '4/4', style: 'soul' }))
      .toBe('Title: Mustang Sally\nComposer: Wilson Pickett\nKey: C\nTime: 4/4\nTempo: 104\nStyle: soul\n');
    expect(FC.csmpnHeader({ title: '  ', bpm: 'fast' })).toBe('Title: Untitled\n');
    expect(FC.csmpnHeader({ title: 'T', bpm: '96.5' })).toBe('Title: T\nTempo: 96.5\n');
  });
  it('cannot inject bars or sections through metadata', () => {
    const h = FC.csmpnHeader({ title: 'A\n- Verse\n| C |', artist: '- Chorus' });
    expect(h.split('\n').filter(Boolean)).toEqual(['Title: A - Verse | C |', 'Composer: Chorus']);
  });
});

describe('generated vendor copy', () => {
  const src = readFileSync(join(__dirname, '..', 'familyContract.ts'), 'utf8');
  const committed = readFileSync(join(__dirname, '..', 'vendor', 'family-contract.js'), 'utf8');
  it('sets window.FamilyContract when loaded as a browser script', () => {
    const win: Record<string, unknown> = {};
    new Function('module', 'self', committed)(undefined, win);
    expect((win.FamilyContract as typeof FC).FAMILY_CONTRACT_VERSION).toBe(FC.FAMILY_CONTRACT_VERSION);
  });
  it('is fresh (run node scripts/build-family-contract.mjs)', () => {
    expect(committed).toBe(buildFamilyContract(src));
  });
  it('behaves exactly like the TypeScript source on every fixture', () => {
    // Evaluate it the way a classic <script> or a CommonJS require would (this package is ESM).
    const mod: { exports: unknown } = { exports: {} };
    new Function('module', 'self', committed)(mod, undefined);
    const js = mod.exports as typeof FC;
    expect(js.FAMILY_CONTRACT_VERSION).toBe(FC.FAMILY_CONTRACT_VERSION);
    expect(js.CHANNELS).toEqual(FC.CHANNELS);
    for (const name of fixtureNames) {
      const ch = channelOf(name);
      expect(js.readEnvelope(ch, fixture(name))).toEqual(FC.readEnvelope(ch, fixture(name)));
    }
    const sender = { source: 'bandleaderhq', now: NOW, hub: HUB };
    expect(js.buildDecodeEnvelope({ filename: 'a', bytes: new Uint8Array([1, 2]) }, sender))
      .toEqual(FC.buildDecodeEnvelope({ filename: 'a', bytes: new Uint8Array([1, 2]) }, sender));
  });
});

describe('the two addresses', () => {
  const site = 'https://bandmaverickpro.com';
  it('uses short paths on the family site and the repository paths everywhere else', () => {
    expect(FC.channelUrl('chart', site)).toBe(`${site}/charts/?import=handoff`);
    expect(FC.channelUrl('decode', `${site}/`)).toBe(`${site}/tabs/?import=decode`);
    expect(FC.channelUrl('edit', site)).toBe(`${site}/write/?import=edit`);
    expect(FC.channelUrl('hubInbox', 'https://www.bandmaverickpro.com')).toBe('https://www.bandmaverickpro.com/app/?import=hub');
    for (const o of ['https://quantumq1981.github.io', 'http://127.0.0.1:8080', '', 'https://bandmaverickpro.com.evil.example', 'https://notbandmaverickpro.com'])
      expect(FC.channelUrl('edit', o)).toBe(`${o}/chord-sheet-maker/?import=edit`);
  });
  it('has one path per app at both, all different', () => {
    for (const paths of [FC.APP_PATHS, FC.SITE_PATHS]) {
      expect(Object.keys(paths).sort()).toEqual([...FC.FAMILY_APPS].sort());
      expect(new Set(Object.values(paths)).size).toBe(4);
    }
  });
});

describe('live stores', () => {
  const songs = [{ id: 's1', title: 'Peg', artist: 'Steely Dan', key: 'G', bpm: '117', style: 'funk', arrangement: '{"drums":"Half-time shuffle","junk":"x","keys":7}' }, { id: 's2', title: 'Old', arrangement: 'Plain words' }];
  it('reads one hub song, with its notes by field, and nothing it does not know', () => {
    expect(FC.hubSongsKey('b1')).toBe('setlist_band_songs_v3_b1');
    expect(FC.readHubSong(JSON.stringify(songs), 's1')).toEqual({ id: 's1', title: 'Peg', artist: 'Steely Dan', key: 'G', bpm: 117, style: 'funk', notes: { drums: 'Half-time shuffle' } });
    expect(FC.readHubSong(songs, 's2')).toMatchObject({ bpm: null, notes: { global: 'Plain words' } });
    for (const raw of [null, '', '{', '{}', '[null]']) expect(FC.readHubSong(raw, 's1')).toBeNull();
  });
  const form = { title: 'Peg', updated: 'now', bpm: 117, sections: [{ id: 'V1', name: 'Verse', bars: 16, cues: [{ bar: 8, text: 'STOP' }] }], versions: [{ id: 'v', label: 'Wedding', sections: [{ id: 'V1', name: 'Verse', bars: 8, badge: 'CUT' }] }] };
  it('puts a song’s form in, reads it back by its reference, and takes it out', () => {
    const one = FC.putSongForm(null, HUB, form);
    const both = FC.putSongForm(one, { bandId: 'b', songId: 'other' }, form);
    expect(FC.songFormFor(FC.readSongForms(both), HUB)).toEqual(form);
    expect(Object.keys(FC.readSongForms(FC.putSongForm(both, HUB, null)))).toEqual(['b/other']);
    expect(FC.songFormFor(FC.readSongForms(both), null)).toBeNull();
    expect(FC.songFormFor({}, { bandId: 'constructor', songId: 'x' })).toBeNull();
  });
  it('leaves out damaged forms, sections and versions, and keeps the rest', () => {
    const raw = { v: 1, songs: { 'b/1': { ...form, sections: [null, { id: 'X', name: 'X', bars: 0 }, form.sections[0]], versions: [{ id: 'v' }] }, 'b/2': { sections: [] }, bad: form } };
    const got = FC.readSongForms(raw);
    expect(Object.keys(got)).toEqual(['b/1']);
    expect(got['b/1']).toEqual({ ...form, versions: [] });
    for (const x of [null, '{', [], { v: 2, songs: {} }]) expect(FC.readSongForms(x)).toEqual({});
  });
  it('a chart envelope may ask for the Road Map and say where the song sits', () => {
    const r = FC.buildChartEnvelope({ title: 'Peg', formats: { csmpn: 'Title: Peg' }, view: 'roadmap', gig: { set: 1, position: 3, next: ' Aja ', version: 'v' } }, { source: 'bandleaderhq', now: NOW, hub: HUB });
    expect(r.ok && r.value).toMatchObject({ view: 'roadmap', gig: { set: 1, position: 3, next: 'Aja', version: 'v' } });
    const bad = FC.readChartEnvelope({ v: 1, formats: { csmpn: '| C |' }, view: 'other', gig: { set: -1, next: 5 } });
    expect(bad.ok && [bad.value.view, bad.value.gig]).toEqual([undefined, { next: '5' }]);
  });
});

describe('generated vendor copy of the inbox', () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
  const contractJs = read('vendor', 'family-contract.js');
  const inboxJs = read('vendor', 'family-inbox.js');
  it('is fresh (run node scripts/build-family-contract.mjs)', () => {
    expect(inboxJs).toBe(buildFamilyInbox(read('familyInbox.ts'), read('familyContract.ts')));
  });
  it('works as two plain scripts, one after the other', async () => {
    const win: Record<string, unknown> = {};
    for (const js of [contractJs, inboxJs]) new Function('module', 'self', js)(undefined, win);
    const FI = win.FamilyInbox as typeof import('../familyInbox');
    const backend = FI.memoryInboxBackend();
    const sent = await FI.sendToHub({ song: { title: 'T' }, artifacts: [{ kind: 'chart', format: 'csmpn', name: 'T.csmpn', text: '| C |' }] },
      { source: 'tab-translator-pro', hub: HUB }, { backend, talk: null, origin: 'https://x.test', now: () => NOW });
    expect(sent).toMatchObject({ ok: true, url: 'https://x.test/Setlist-Generator-v3.0.1-bandmgtpro/?import=hub' });
    const { items } = await FI.readInbox(backend, NOW);
    expect(items[0].envelope).toMatchObject({ source: 'tab-translator-pro', hub: HUB, song: { title: 'T' } });
  });
  it('can sit inside a page’s own <script> (no "<!--", no "</script")', () => {
    expect(/<!--|<\/script/i.test(contractJs + inboxJs)).toBe(false);
  });
});
