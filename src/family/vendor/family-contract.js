/* family-contract.js — GENERATED from chord-sheet-maker src/family/familyContract.ts. Do not edit.
 * family-contract-stamp: version=1.3.0; src-sha256=9f635abab7d5210302773d2759ec5fe03057373ab2f4364bb5796256496e99bf; body-sha256=61b3777bf8ed6948a7a0bec08471a0ec0263c6652fef6e5b340e9caa8edcdeb5
 */
'use strict';
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else if (root) root.FamilyContract = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  var exports = {};
// familyContract.ts — the ONE typed definition of how the four family apps hand work to each other.
//
//   Band Maverick Pro (the hub: songs, setlists, gigs)    /Setlist-Generator-v3.0.1-bandmgtpro/
//   Chord Sheet Maker Pro (finish: fake book, Perform)    /chord-sheet-maker-pro/
//   Chord Sheet Maker (write: score & tab editor)         /chord-sheet-maker/
//   Tab-Translator-Pro (recognize: tab/PDF/audio → chords) /Tab-Translator-Pro/
//
// All four are served from one origin, so they share localStorage. A sender writes ONE envelope under a
// channel's key and navigates to the receiver with `?import=<param>`; the receiver reads it once and clears it.
// The prose spec is docs/HANDOFF-CONTRACT.md; this module is its executable form.
//
// Rules this file keeps:
// - Pure: no DOM, no storage, no imports. `btoa` is the only global (browsers and Node ≥ 16).
// - Readers never throw. Every refusal is `{ ok: false, reason }` with a sentence a toast can show.
// - Readers accept every envelope the shipped senders write today (optional fields stay optional);
//   builders are stricter (source + createdAt always set, size checked) so new senders write clean envelopes.
// - Additive optional fields (`hub`, `parts`, `intent`) never bump `v`. A breaking change bumps the key AND `v`.
//
// This file is vendored into the other repos as plain JS by `scripts/build-family-contract.mjs`
// (src/family/vendor/family-contract.js, with a sha256 stamp). Change it here, regenerate, copy the
// generated file — never edit a vendored copy.
Object.defineProperty(exports, "__esModule", { value: true });
exports.FORMS_KEY = exports.NOTE_FIELDS = exports.hubSongsKey = exports.HUB_ARTIFACT_FORMATS = exports.HUB_ARTIFACT_KINDS = exports.MAX_FILE_BYTES = exports.MAX_ARTIFACTS = exports.MAX_PARTS = exports.MAX_ENVELOPE_CHARS = exports.CHANNELS = exports.APP_NAMES = exports.SITE_PATHS = exports.SITE_HOST = exports.APP_PATHS = exports.FAMILY_APPS = exports.FAMILY_ORIGIN = exports.FAMILY_CONTRACT_VERSION = void 0;
exports.appPath = appPath;
exports.channelUrl = channelUrl;
exports.isSafeReturnPath = isSafeReturnPath;
exports.readHubRef = readHubRef;
exports.readChartEnvelope = readChartEnvelope;
exports.readDecodeEnvelope = readDecodeEnvelope;
exports.readLyricsEnvelope = readLyricsEnvelope;
exports.readEditEnvelope = readEditEnvelope;
exports.readHubInboxEnvelope = readHubInboxEnvelope;
exports.readEnvelope = readEnvelope;
exports.buildChartEnvelope = buildChartEnvelope;
exports.buildDecodeEnvelope = buildDecodeEnvelope;
exports.buildLyricsEnvelope = buildLyricsEnvelope;
exports.buildEditEnvelope = buildEditEnvelope;
exports.buildHubInboxEnvelope = buildHubInboxEnvelope;
exports.csmpnHeader = csmpnHeader;
exports.readNoteFields = readNoteFields;
exports.readHubSong = readHubSong;
exports.readSongForms = readSongForms;
exports.songFormFor = songFormFor;
exports.putSongForm = putSongForm;
exports.bytesToBase64 = bytesToBase64;
exports.base64Length = base64Length;
exports.FAMILY_CONTRACT_VERSION = '1.3.0';
exports.FAMILY_ORIGIN = 'https://quantumq1981.github.io';
exports.FAMILY_APPS = ['bandleaderhq', 'chord-sheet-maker-pro', 'chord-sheet-maker', 'tab-translator-pro'];
/** Each app's path on GitHub's own address, and anywhere else that serves the repositories side by side. */
exports.APP_PATHS = {
    bandleaderhq: '/Setlist-Generator-v3.0.1-bandmgtpro/',
    'chord-sheet-maker-pro': '/chord-sheet-maker-pro/',
    'chord-sheet-maker': '/chord-sheet-maker/',
    'tab-translator-pro': '/Tab-Translator-Pro/',
};
/** The family's own site (repository `bandmaverickpro.com`): all four apps under short paths. */
exports.SITE_HOST = 'bandmaverickpro.com';
exports.SITE_PATHS = {
    bandleaderhq: '/app/',
    'chord-sheet-maker-pro': '/charts/',
    'chord-sheet-maker': '/write/',
    'tab-translator-pro': '/tabs/',
};
/** An app's path on the given origin. The host decides, so one build of an app works at both addresses. */
function appPath(app, origin = exports.FAMILY_ORIGIN) {
    var _a;
    const host = (_a = /^https?:\/\/([^/:?#]+)/i.exec(origin)) === null || _a === void 0 ? void 0 : _a[1].toLowerCase();
    return (host === exports.SITE_HOST || host === `www.${exports.SITE_HOST}` ? exports.SITE_PATHS : exports.APP_PATHS)[app];
}
exports.APP_NAMES = {
    bandleaderhq: 'Band Maverick Pro',
    'chord-sheet-maker-pro': 'Chord Sheet Maker Pro',
    'chord-sheet-maker': 'Chord Sheet Maker',
    'tab-translator-pro': 'Tab Translator Pro',
};
exports.CHANNELS = {
    chart: { key: 'csm:handoff:v1', app: 'chord-sheet-maker-pro', param: 'handoff' },
    decode: { key: 'ttp:decode:v1', app: 'tab-translator-pro', param: 'decode' },
    lyrics: { key: 'csm:lyrics:v1', app: 'chord-sheet-maker-pro', param: 'lyrics' },
    edit: { key: 'csm:edit:v1', app: 'chord-sheet-maker', param: 'edit' },
    /** Work coming back to the hub. Not kept in localStorage: it travels in the shared inbox (familyInbox.ts). */
    hubInbox: { key: 'blhq:inbox:v1', app: 'bandleaderhq', param: 'hub' },
};
/** Where to navigate after writing a channel's envelope. `origin` is the sender's own `location.origin`. */
function channelUrl(channel, origin = exports.FAMILY_ORIGIN) {
    const c = exports.CHANNELS[channel];
    return `${stripTrailingSlash(origin)}${appPath(c.app, origin)}?import=${c.param}`;
}
/**
 * The most JSON characters one envelope may take. WebKit gives the WHOLE origin ~5 M characters of
 * localStorage, and Band Maverick Pro keeps its library in the same space, so a sender must stay well under it.
 */
exports.MAX_ENVELOPE_CHARS = 4500000;
/** Parts read from `parts[]` (more are ignored, as the Pro receiver does). */
exports.MAX_PARTS = 16;
/** Artifacts read from a hub-inbox envelope. */
exports.MAX_ARTIFACTS = 16;
/** The largest single file a Band Maverick Pro song can hold. */
exports.MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ID = 128;
const MAX_TITLE = 300;
const MAX_RETURN_TO = 512;
const ok = (value) => ({ ok: true, value });
const fail = (reason) => ({ ok: false, reason });
/** A path that stays on this origin: one leading "/", no "//", no backslash, no scheme, no control chars. */
function isSafeReturnPath(p) {
    if (typeof p !== 'string' || p.length === 0 || p.length > MAX_RETURN_TO)
        return false;
    if (p[0] !== '/' || p[1] === '/' || p.includes('\\'))
        return false;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(p))
        return false;
    return true;
}
/** The hub reference, cleaned, or null when absent/invalid (a bad `hub` never sinks the envelope it rides on). */
function readHubRef(x) {
    if (!isRecord(x) || x.app !== 'bandleaderhq')
        return null;
    const bandId = cleanId(x.bandId);
    const songId = cleanId(x.songId);
    if (!bandId || !songId)
        return null;
    const ref = { app: 'bandleaderhq', bandId, songId };
    if (isSafeReturnPath(x.returnTo))
        ref.returnTo = x.returnTo;
    return ref;
}
exports.HUB_ARTIFACT_KINDS = ['chart', 'score', 'tab', 'lyrics', 'audio'];
exports.HUB_ARTIFACT_FORMATS = ['csmpn', 'chordpro', 'musicxml', 'gp', 'alphatex', 'pdf', 'svg', 'text', 'midi', 'wav', 'mp3'];
const TEXT_FORMATS = new Set(['csmpn', 'chordpro', 'musicxml', 'alphatex', 'svg', 'text']);
// ─── Readers (receivers) ─────────────────────────────────────────────────────
/** Parse a stored string or take an already-parsed value. */
function toRecord(raw, what) {
    if (raw === null || raw === undefined || raw === '')
        return fail(`Nothing was handed over (the ${what} may have been opened already).`);
    let v = raw;
    if (typeof raw === 'string') {
        try {
            v = JSON.parse(raw);
        }
        catch {
            return fail(`The ${what} handed over could not be read.`);
        }
    }
    if (!isRecord(v))
        return fail(`The ${what} handed over could not be read.`);
    if (v.v !== 1)
        return fail(`The ${what} was sent by a newer or older app version this one can't read.`);
    return ok(v);
}
function base(r) {
    const out = { v: 1 };
    const source = optString(r.source, MAX_ID);
    if (source)
        out.source = source;
    if (typeof r.createdAt === 'string' && r.createdAt)
        out.createdAt = r.createdAt;
    const hub = readHubRef(r.hub);
    if (hub)
        out.hub = hub;
    return out;
}
function readChartEnvelope(raw) {
    const r = toRecord(raw, 'chart');
    if (!r.ok)
        return r;
    const e = r.value;
    const f = isRecord(e.formats) ? e.formats : {};
    const formats = {};
    for (const k of ['csmpn', 'chordpro', 'musicxml']) {
        if (typeof f[k] === 'string' && f[k].trim())
            formats[k] = f[k];
    }
    if (!formats.csmpn && !formats.chordpro && !formats.musicxml)
        return fail('The handover had no chart in it.');
    const env = { ...base(e), formats };
    const title = optString(e.title, MAX_TITLE);
    if (title)
        env.title = title;
    if (typeof e.transposeSemitones === 'number' && Number.isFinite(e.transposeSemitones))
        env.transposeSemitones = e.transposeSemitones;
    if (typeof e.enharmonic === 'string')
        env.enharmonic = e.enharmonic;
    if (Array.isArray(e.parts)) {
        const parts = [];
        for (const p of e.parts.slice(0, exports.MAX_PARTS)) {
            if (!isRecord(p) || !isRecord(p.formats) || typeof p.formats.csmpn !== 'string' || !p.formats.csmpn.trim())
                continue;
            const part = { name: optString(p.name, MAX_TITLE) || `Part ${parts.length + 1}`, formats: { csmpn: p.formats.csmpn } };
            const role = optString(p.role, MAX_ID);
            if (role)
                part.role = role;
            parts.push(part);
        }
        if (parts.length)
            env.parts = parts;
    }
    if (e.view === 'roadmap')
        env.view = 'roadmap';
    const gig = readGigSpot(e.gig);
    if (gig)
        env.gig = gig;
    return ok(env);
}
function readGigSpot(x) {
    if (!isRecord(x))
        return null;
    const out = {};
    for (const k of ['label', 'previous', 'next']) {
        const v = oneLine(x[k]).slice(0, MAX_TITLE);
        if (v)
            out[k] = v;
    }
    for (const k of ['set', 'position']) {
        const v = x[k];
        if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1000)
            out[k] = v;
    }
    const version = cleanId(x.version);
    if (version)
        out.version = version;
    return Object.keys(out).length ? out : null;
}
function readDecodeEnvelope(raw) {
    const r = toRecord(raw, 'file');
    if (!r.ok)
        return r;
    const e = r.value;
    const b64 = typeof e.b64 === 'string' ? stripB64(e.b64) : '';
    if (!b64)
        return fail('The handover had no file in it.');
    if (!isBase64(b64))
        return fail('The file handed over is damaged (not valid base64).');
    const env = { ...base(e), b64 };
    const filename = optString(e.filename, MAX_TITLE);
    if (filename)
        env.filename = filename;
    if (e.intent === 'link' || e.intent === 'scan')
        env.intent = e.intent;
    return ok(env);
}
function readLyricsEnvelope(raw) {
    const r = toRecord(raw, 'lyrics');
    if (!r.ok)
        return r;
    const e = r.value;
    if (typeof e.lyrics !== 'string' || !e.lyrics.trim())
        return fail('The handover had no lyrics in it.');
    const env = { ...base(e), lyrics: e.lyrics };
    const title = optString(e.title, MAX_TITLE);
    if (title)
        env.title = title;
    const artist = optString(e.artist, MAX_TITLE);
    if (artist)
        env.artist = artist;
    return ok(env);
}
function readEditEnvelope(raw) {
    const r = toRecord(raw, 'score');
    if (!r.ok)
        return r;
    const e = r.value;
    const b64 = typeof e.b64 === 'string' ? stripB64(e.b64) : '';
    const tex = typeof e.alphatex === 'string' && e.alphatex.trim() ? e.alphatex : '';
    if (!b64 && !tex)
        return fail('The handover had no score in it.');
    const env = { ...base(e), open: e.open === 'chart' ? 'chart' : 'write' };
    if (b64) {
        if (!isBase64(b64))
            return fail('The file handed over is damaged (not valid base64).');
        env.b64 = b64; // a file wins over text, as the shipped receiver does
    }
    else {
        env.alphatex = tex;
    }
    const title = optString(e.title, MAX_TITLE);
    if (title)
        env.title = title;
    const filename = optString(e.filename, MAX_TITLE);
    if (filename)
        env.filename = filename;
    return ok(env);
}
function readHubInboxEnvelope(raw) {
    const r = toRecord(raw, 'song');
    if (!r.ok)
        return r;
    const e = r.value;
    const s = isRecord(e.song) ? e.song : null;
    const title = s ? optString(s.title, MAX_TITLE) : '';
    if (!s || !title)
        return fail('The handover did not name a song.');
    const song = { title };
    const artist = optString(s.artist, MAX_TITLE);
    if (artist)
        song.artist = artist;
    const key = optString(s.key, 16);
    if (key)
        song.key = key;
    if (typeof s.bpm === 'number' && Number.isFinite(s.bpm) && s.bpm > 0 && s.bpm < 1000)
        song.bpm = s.bpm;
    const timeSig = optString(s.timeSig, 16);
    if (timeSig && /^\d{1,2}\/\d{1,2}$/.test(timeSig))
        song.timeSig = timeSig;
    const artifacts = [];
    for (const a of Array.isArray(e.artifacts) ? e.artifacts.slice(0, exports.MAX_ARTIFACTS) : []) {
        const art = readArtifact(a);
        if (art)
            artifacts.push(art);
    }
    if (!artifacts.length)
        return fail('The handover had nothing to add to the song.');
    return ok({ ...base(e), song, artifacts });
}
function readArtifact(a) {
    if (!isRecord(a))
        return null;
    const kind = exports.HUB_ARTIFACT_KINDS.find((k) => k === a.kind);
    const format = exports.HUB_ARTIFACT_FORMATS.find((f) => f === a.format);
    const name = optString(a.name, MAX_TITLE);
    if (!kind || !format || !name)
        return null;
    const art = { kind, format, name };
    const b64 = typeof a.b64 === 'string' ? stripB64(a.b64) : '';
    const file = cleanId(a.file);
    if (TEXT_FORMATS.has(format) && typeof a.text === 'string' && a.text.trim())
        art.text = a.text;
    else if (!TEXT_FORMATS.has(format) && b64 && isBase64(b64))
        art.b64 = b64;
    else if (file)
        art.file = file;
    else
        return null;
    const role = optString(a.role, MAX_ID);
    if (role)
        art.role = role;
    return art;
}
const READERS = {
    chart: readChartEnvelope,
    decode: readDecodeEnvelope,
    lyrics: readLyricsEnvelope,
    edit: readEditEnvelope,
    hubInbox: readHubInboxEnvelope,
};
/** Read any channel's envelope (stored string or parsed value). */
function readEnvelope(channel, raw) {
    return READERS[channel](raw);
}
function finish(channel, candidate, sender) {
    var _a;
    const source = optString(sender.source, MAX_ID);
    if (!source)
        return { ok: false, reason: 'The sending app has no name.' };
    // The candidate first, then the sender's stamp: a candidate that is itself an envelope (structural
    // typing allows it) must not keep another sender's v / source / createdAt / hub.
    const draft = { ...candidate, v: 1, source, createdAt: ((_a = sender.now) !== null && _a !== void 0 ? _a : new Date()).toISOString() };
    delete draft.hub;
    const hub = sender.hub ? readHubRef(sender.hub) : null;
    if (sender.hub && !hub)
        return { ok: false, reason: 'The song reference is not valid.' };
    if (hub)
        draft.hub = hub;
    const read = READERS[channel](draft);
    if (!read.ok)
        return read;
    const json = JSON.stringify(read.value);
    if (json.length > exports.MAX_ENVELOPE_CHARS) {
        return { ok: false, reason: `This is too large to hand over (about ${Math.round(exports.MAX_ENVELOPE_CHARS * 0.75 / 1e6)} MB at most). Open the file in ${exports.APP_NAMES[exports.CHANNELS[channel].app]} directly.` };
    }
    return { ok: true, value: read.value, json };
}
function buildChartEnvelope(input, sender) {
    return finish('chart', { ...input }, sender);
}
function buildDecodeEnvelope(input, sender) {
    if (!input.bytes || !input.bytes.length)
        return { ok: false, reason: `${input.filename || 'That file'} is empty.` };
    if (base64Length(input.bytes.length) > exports.MAX_ENVELOPE_CHARS)
        return tooLarge('decode');
    return finish('decode', { filename: input.filename, b64: bytesToBase64(input.bytes), intent: input.intent }, sender);
}
function buildLyricsEnvelope(input, sender) {
    return finish('lyrics', { ...input }, sender);
}
function buildEditEnvelope(input, sender) {
    const { title, open } = input;
    if ('bytes' in input) {
        if (!input.bytes || !input.bytes.length)
            return { ok: false, reason: `${input.filename || 'That file'} is empty.` };
        if (base64Length(input.bytes.length) > exports.MAX_ENVELOPE_CHARS)
            return tooLarge('edit');
        return finish('edit', { title, open, filename: input.filename, b64: bytesToBase64(input.bytes) }, sender);
    }
    return finish('edit', { title, open, alphatex: input.alphatex }, sender);
}
function buildHubInboxEnvelope(input, sender) {
    if (input.artifacts.length > exports.MAX_ARTIFACTS)
        return { ok: false, reason: `At most ${exports.MAX_ARTIFACTS} files can be sent at once.` };
    return finish('hubInbox', { song: input.song, artifacts: input.artifacts }, sender);
}
function tooLarge(channel) {
    return { ok: false, reason: `That file is too large to hand over (about ${Math.round(exports.MAX_ENVELOPE_CHARS * 0.75 / 1e6)} MB at most). Open it in ${exports.APP_NAMES[exports.CHANNELS[channel].app]} directly.` };
}
/**
 * The header lines of a CSMPN chart (the lines Chord Sheet Maker Pro's song-detail chips read and write).
 * Values are put on one line each: newlines and a leading "- " (a section marker) are removed, so a song's
 * metadata can never inject bars or sections.
 */
function csmpnHeader(meta) {
    var _a;
    const line = (label, v) => {
        const s = oneLine(v);
        return s ? `${label}: ${s}` : null;
    };
    const bpm = typeof meta.bpm === 'number' ? (Number.isFinite(meta.bpm) && meta.bpm > 0 ? String(meta.bpm) : '') : oneLine(meta.bpm);
    return [
        (_a = line('Title', meta.title)) !== null && _a !== void 0 ? _a : 'Title: Untitled',
        line('Composer', meta.artist),
        line('Key', meta.key),
        line('Time', meta.timeSig),
        bpm && /^\d+(\.\d+)?$/.test(bpm) ? `Tempo: ${bpm}` : null,
        line('Style', meta.style),
    ].filter((l) => l !== null).join('\n') + '\n';
}
// ─── Live stores: what one app lets another READ ─────────────────────────────
// An envelope is a copy, and copies go stale. Two things are read where they live instead, on the one origin:
//   the hub's songs    `setlist_band_songs_v3_<band>`   written by Band Maverick Pro only
//   the songs' forms   `csmp_forms_v1`                  written by Chord Sheet Maker Pro only (its Road Maps, in short)
// One writer per store, so there is nothing to merge and nothing to overwrite. Readers never throw and never write.
const HUB_SONGS_PREFIX = 'setlist_band_songs_v3_';
const hubSongsKey = (bandId) => HUB_SONGS_PREFIX + bandId;
exports.hubSongsKey = hubSongsKey;
/** The fields of a song's arrangement notes, in the hub's own names. */
exports.NOTE_FIELDS = ['intro_cue', 'form_harmony', 'transition_outro', 'general_notes', 'drums', 'keys', 'bass', 'guitar2', 'endingCue', 'global'];
const MAX_NOTE = 20000;
/** A song's `arrangement` (JSON of fields, or the plain text older songs have) as fields. */
function readNoteFields(arrangement) {
    let v = arrangement;
    if (typeof v === 'string' && v.trim().startsWith('{')) {
        try {
            v = JSON.parse(v);
        }
        catch { /* plain text that starts with a brace */ }
    }
    const out = {};
    if (typeof v === 'string') {
        if (v.trim())
            out.global = v.slice(0, MAX_NOTE);
        return out;
    }
    if (!isRecord(v))
        return out;
    for (const f of exports.NOTE_FIELDS) {
        const t = v[f];
        if (typeof t === 'string' && t.trim())
            out[f] = t.slice(0, MAX_NOTE);
    }
    return out;
}
/** One song out of the hub's stored list (localStorage string or parsed), or null when it isn't there. */
function readHubSong(raw, songId) {
    const list = parsed(raw);
    if (!Array.isArray(list))
        return null;
    const s = list.find((x) => isRecord(x) && String(x.id) === songId);
    if (!s)
        return null;
    const bpm = Number(s.bpm);
    return {
        id: songId, title: oneLine(s.title).slice(0, MAX_TITLE), artist: oneLine(s.artist).slice(0, MAX_TITLE), key: oneLine(s.key).slice(0, 16),
        bpm: bpm >= 20 && bpm <= 400 ? bpm : null, style: oneLine(s.style).slice(0, 80), notes: readNoteFields(s.arrangement),
    };
}
exports.FORMS_KEY = 'csmp_forms_v1';
const refKey = (ref) => `${ref.bandId}/${ref.songId}`;
function readFormView(x) {
    const sections = [];
    for (const s of Array.isArray(x.sections) ? x.sections.slice(0, 100) : []) {
        if (!isRecord(s))
            continue;
        const id = cleanId(s.id), name = oneLine(s.name).slice(0, 80);
        if (!id || !name || typeof s.bars !== 'number' || !Number.isInteger(s.bars) || s.bars < 1 || s.bars > 2000)
            continue;
        const out = { id, name, bars: s.bars };
        if (s.guess === true)
            out.guess = true;
        for (const [k, max] of [['type', 32], ['chords', 400], ['badge', 120]]) {
            const v = oneLine(s[k]).slice(0, max);
            if (v)
                out[k] = v;
        }
        const cues = [];
        for (const c of Array.isArray(s.cues) ? s.cues.slice(0, 40) : []) {
            const text = isRecord(c) ? oneLine(c.text).slice(0, 200) : '';
            if (!isRecord(c) || !text)
                continue;
            cues.push(typeof c.bar === 'number' && c.bar > 0 ? { bar: Math.floor(c.bar), text } : { text });
        }
        if (cues.length)
            out.cues = cues;
        sections.push(out);
    }
    if (!sections.length)
        return null;
    const view = { sections };
    for (const [k, max] of [['key', 16], ['time', 8], ['countOff', 120], ['ending', 120]]) {
        const v = oneLine(x[k]).slice(0, max);
        if (v)
            view[k] = v;
    }
    for (const k of ['bpm', 'seconds']) {
        const v = x[k];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0)
            view[k] = v;
    }
    return view;
}
/** Every published form, by `<bandId>/<songId>`. A damaged one is left out. */
function readSongForms(raw) {
    const d = parsed(raw);
    const out = {};
    if (!isRecord(d) || d.v !== 1 || !isRecord(d.songs))
        return out;
    for (const [key, x] of Object.entries(d.songs)) {
        const view = isRecord(x) ? readFormView(x) : null;
        if (!view || !isRecord(x) || !/^[^/]+\/.+$/.test(key))
            continue;
        const versions = [];
        for (const v of Array.isArray(x.versions) ? x.versions.slice(0, 60) : []) {
            const vv = isRecord(v) ? readFormView(v) : null;
            const id = isRecord(v) ? cleanId(v.id) : '', label = isRecord(v) ? oneLine(v.label).slice(0, 80) : '';
            if (vv && id && label)
                versions.push({ id, label, ...vv });
        }
        out[key] = { title: oneLine(x.title).slice(0, MAX_TITLE), updated: oneLine(x.updated).slice(0, 40), ...view, versions };
    }
    return out;
}
function songFormFor(forms, ref) {
    return (ref && Object.prototype.hasOwnProperty.call(forms, refKey(ref)) && forms[refKey(ref)]) || null;
}
/** The store with one song's form put in (or taken out, with null): the string to write under FORMS_KEY. */
function putSongForm(raw, ref, form) {
    const songs = readSongForms(raw);
    delete songs[refKey(ref)];
    if (form)
        Object.assign(songs, readSongForms({ v: 1, songs: { [refKey(ref)]: form } }));
    return JSON.stringify({ v: 1, songs });
}
function parsed(raw) {
    if (typeof raw !== 'string')
        return raw;
    try {
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
// ─── Bytes ───────────────────────────────────────────────────────────────────
/** Base64 of bytes, in 32 KB chunks (call-stack safe on iOS). */
function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(bin);
}
/** Characters of base64 that n bytes become. */
function base64Length(n) {
    return Math.ceil(Math.max(0, n) / 3) * 4;
}
// ─── Small helpers ───────────────────────────────────────────────────────────
function isRecord(x) {
    return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function optString(x, max) {
    if (typeof x !== 'string')
        return '';
    const s = x.trim();
    return s.length > max ? s.slice(0, max) : s;
}
function cleanId(x) {
    if (typeof x !== 'string' && typeof x !== 'number')
        return '';
    const s = String(x).trim();
    // eslint-disable-next-line no-control-regex
    return s.length > 0 && s.length <= MAX_ID && !/[\u0000-\u001f\u007f]/.test(s) ? s : '';
}
function stripB64(s) {
    return s.replace(/\s+/g, '');
}
function isBase64(s) {
    return s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s);
}
function oneLine(v) {
    if (typeof v !== 'string' && typeof v !== 'number')
        return '';
    return String(v).replace(/[\r\n]+/g, ' ').replace(/^\s*-\s+/, '').trim();
}
function stripTrailingSlash(s) {
    return s.endsWith('/') ? s.slice(0, -1) : s;
}
  return exports;
});
