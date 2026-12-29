/* family-inbox.js — GENERATED from chord-sheet-maker src/family/familyInbox.ts. Do not edit.
 * family-contract-stamp: version=1.1.0; src-sha256=03e387e3977ee044efc88020235b59c6628e3c353f4b4ff30a5dfb549258bf6d; body-sha256=5585dcf2b805de84fcfcede730baf050a166fc16c6c9007bcfe984c0b587ec01
 */
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module && module.exports) module.exports = factory(require('./family-contract.js'));
  else if (root) root.FamilyInbox = factory(root.FamilyContract);
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function (needed) {
  var exports = {}, require = function () { return needed; };
// familyInbox.ts — how finished work gets back to Band Maverick Pro (the `hubInbox` channel).
//
// The other channels write one envelope to localStorage, where a second hand-off replaces the first and
// the whole origin shares ~5 M characters. Work coming BACK is a chart plus its PDF, and must never be lost, so it
// goes to one IndexedDB database that all four apps open: every save is its own record, with the files' bytes beside
// the envelope, and it waits there until Band Maverick Pro takes it.
//
// Rules this file keeps:
// - Nothing throws at a caller: a refusal is `{ ok: false, reason }` with a sentence, a damaged record is named.
// - Bytes are stored as ArrayBuffers. WebKit refuses Blobs in IndexedDB in private browsing.
// - A connection is opened per operation and closed after it: iOS kills idle ones when Safari is in the
//   background, and a held one would block another app's upgrade.
// - The reader (Band Maverick Pro) removes a record only once the user has dealt with it, or after 30 days.
//
// Vendored like familyContract.ts (vendor/family-inbox.js, after family-contract.js): change it here, regenerate, copy.
Object.defineProperty(exports, "__esModule", { value: true });
exports.HUB_WAIT_MS = exports.INBOX_MAX_AGE_DAYS = exports.INBOX_STORE = exports.INBOX_DB = void 0;
exports.openTalk = openTalk;
exports.hubIsOpen = hubIsOpen;
exports.answerAsHub = answerAsHub;
exports.sendToHub = sendToHub;
exports.inboxProblem = inboxProblem;
exports.readInbox = readInbox;
exports.memoryInboxBackend = memoryInboxBackend;
exports.idbInboxBackend = idbInboxBackend;
const familyContract_1 = require("./familyContract");
exports.INBOX_DB = 'family-inbox';
exports.INBOX_STORE = 'items';
exports.INBOX_MAX_AGE_DAYS = 30;
/** How long an open hub tab gets to answer before the sender goes there itself. */
exports.HUB_WAIT_MS = 500;
/** The browser's channel between tabs of this origin, or null where there is none (Safari before 15.4). */
function openTalk() {
    if (typeof BroadcastChannel === 'undefined')
        return null;
    try {
        const ch = new BroadcastChannel(familyContract_1.CHANNELS.hubInbox.key);
        return {
            post: (m) => ch.postMessage(m),
            listen: (fn) => {
                const on = (e) => fn(e.data);
                ch.addEventListener('message', on);
                return () => ch.removeEventListener('message', on);
            },
            close: () => ch.close(),
        };
    }
    catch {
        return null;
    }
}
const says = (m, word) => typeof m === 'object' && m !== null && m.family === word;
/** True when a Band Maverick Pro tab that can take work answers within `waitMs`. */
function hubIsOpen(talk, waitMs = exports.HUB_WAIT_MS) {
    if (!talk)
        return Promise.resolve(false);
    return new Promise((resolve) => {
        let stop = () => { };
        const done = (v) => { clearTimeout(timer); stop(); resolve(v); };
        const timer = setTimeout(() => done(false), waitMs);
        stop = talk.listen((m) => { if (says(m, 'hub-here'))
            done(true); });
        try {
            talk.post({ family: 'hub?' });
        }
        catch {
            done(false);
        }
    });
}
/** Band Maverick Pro's side: answer senders while `canTakeWork()`, and call `onWork` when one has saved something. */
function answerAsHub(talk, hub) {
    return talk.listen((m) => {
        if (!hub.canTakeWork())
            return;
        if (says(m, 'hub?'))
            talk.post({ family: 'hub-here' });
        else if (says(m, 'work'))
            hub.onWork();
    });
}
const mb = (n) => Math.round(n / (1024 * 1024));
/** Save work for Band Maverick Pro. Never throws. */
async function sendToHub(input, sender, deps = {}) {
    var _a, _b, _c, _d;
    const now = ((_a = deps.now) !== null && _a !== void 0 ? _a : (() => new Date()))();
    if (!input.artifacts.length)
        return { ok: false, reason: 'There is no chart here to save yet.' };
    if (input.artifacts.length > familyContract_1.MAX_ARTIFACTS)
        return { ok: false, reason: `At most ${familyContract_1.MAX_ARTIFACTS} files can be sent at once.` };
    const files = {};
    const artifacts = [];
    for (const a of input.artifacts) {
        const art = { kind: a.kind, format: a.format, name: a.name };
        if (a.role)
            art.role = a.role;
        if ('text' in a) {
            if (!a.text.trim())
                return { ok: false, reason: `${a.name} is empty.` };
            art.text = a.text;
        }
        else {
            const view = a.bytes instanceof Uint8Array ? a.bytes : new Uint8Array(a.bytes);
            if (!view.length)
                return { ok: false, reason: `${a.name} is empty.` };
            if (view.length > familyContract_1.MAX_FILE_BYTES)
                return { ok: false, reason: `${a.name} is ${mb(view.length)} MB. Band Maverick Pro takes files up to ${mb(familyContract_1.MAX_FILE_BYTES)} MB.` };
            art.file = `f${Object.keys(files).length + 1}`;
            files[art.file] = { name: a.name, type: a.type || 'application/octet-stream', bytes: view.slice().buffer };
        }
        artifacts.push(art);
    }
    const built = (0, familyContract_1.buildHubInboxEnvelope)({ song: input.song, artifacts }, { ...sender, now });
    if (!built.ok)
        return built;
    const id = ((_b = deps.newId) !== null && _b !== void 0 ? _b : newInboxId)();
    try {
        await ((_c = deps.backend) !== null && _c !== void 0 ? _c : idbInboxBackend()).put({ id, createdAt: now.toISOString(), envelope: built.value, files });
    }
    catch (e) {
        return { ok: false, reason: inboxProblem(e) };
    }
    const own = deps.talk === undefined ? openTalk() : null; // opened here, so closed here
    const talk = deps.talk === undefined ? own : deps.talk;
    const hubOpen = await hubIsOpen(talk, deps.waitMs);
    if (hubOpen)
        try {
            talk === null || talk === void 0 ? void 0 : talk.post({ family: 'work' });
        }
        catch { /* it reads its inbox when it is next opened */ }
    own === null || own === void 0 ? void 0 : own.close();
    return { ok: true, id, hubOpen, url: (0, familyContract_1.channelUrl)('hubInbox', (_d = deps.origin) !== null && _d !== void 0 ? _d : (typeof location === 'undefined' ? familyContract_1.FAMILY_ORIGIN : location.origin)) };
}
function newInboxId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
/** Why the inbox couldn't be used, as a sentence. */
function inboxProblem(e) {
    const name = e === null || e === void 0 ? void 0 : e.name;
    if (name === 'QuotaExceededError')
        return 'This device’s storage for these apps is full, so the chart could not be saved to Band Maverick Pro.';
    return 'This browser would not let the apps share a file (private browsing does that). Download the file and attach it to the song in Band Maverick Pro.';
}
/** Everything waiting. Records older than 30 days are removed. Never throws. */
async function readInbox(backend, now) {
    let raw;
    try {
        raw = await backend.all();
    }
    catch (e) {
        return { items: [], damaged: [], problem: inboxProblem(e) };
    }
    const items = [];
    const damaged = [];
    for (const r of raw) {
        const rec = (typeof r === 'object' && r !== null ? r : {});
        if (typeof rec.id !== 'string' || !rec.id)
            continue; // no id: nothing could remove it, or act on it
        const made = Date.parse(typeof rec.createdAt === 'string' ? rec.createdAt : '');
        if (Number.isFinite(made) && now.getTime() - made > exports.INBOX_MAX_AGE_DAYS * 86400000) {
            await backend.remove(rec.id).catch(() => { });
            continue;
        }
        const read = (0, familyContract_1.readHubInboxEnvelope)(rec.envelope);
        if (!read.ok) {
            damaged.push({ id: rec.id, reason: read.reason });
            continue;
        }
        const files = {};
        const artifacts = read.value.artifacts.filter((a) => {
            var _a;
            if (!a.file)
                return true;
            const f = (_a = rec.files) === null || _a === void 0 ? void 0 : _a[a.file];
            if (!isInboxFile(f))
                return false;
            files[a.file] = f;
            return true;
        });
        if (!artifacts.length) {
            damaged.push({ id: rec.id, reason: `The files for ${read.value.song.title} did not arrive.` });
            continue;
        }
        items.push({ id: rec.id, createdAt: Number.isFinite(made) ? rec.createdAt : now.toISOString(), envelope: { ...read.value, artifacts }, files });
    }
    items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return { items, damaged };
}
function isInboxFile(f) {
    if (typeof f !== 'object' || f === null)
        return false;
    const { name, type, bytes } = f;
    return typeof name === 'string' && typeof type === 'string' && Object.prototype.toString.call(bytes) === '[object ArrayBuffer]'
        && bytes.byteLength > 0 && bytes.byteLength <= familyContract_1.MAX_FILE_BYTES;
}
// ─── Backends ────────────────────────────────────────────────────────────────
function memoryInboxBackend() {
    const kept = new Map();
    return {
        put: async (i) => { kept.set(i.id, i); },
        all: async () => [...kept.values()],
        remove: async (id) => { kept.delete(id); },
    };
}
const OPEN_TIMEOUT_MS = 8000;
function idbInboxBackend(name = exports.INBOX_DB) {
    const open = () => new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined' || !indexedDB) {
            reject(new Error('IndexedDB is not available.'));
            return;
        }
        let late = false;
        // Safari can leave the first open of a session hanging.
        const timer = setTimeout(() => { late = true; reject(new Error('IndexedDB did not open.')); }, OPEN_TIMEOUT_MS);
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(exports.INBOX_STORE))
                req.result.createObjectStore(exports.INBOX_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => {
            clearTimeout(timer);
            if (late) {
                req.result.close();
                return;
            }
            req.result.onversionchange = () => req.result.close();
            resolve(req.result);
        };
        req.onerror = () => { var _a; clearTimeout(timer); reject((_a = req.error) !== null && _a !== void 0 ? _a : new Error('IndexedDB would not open.')); };
    });
    const once = async (mode, work) => {
        const db = await open();
        try {
            return await new Promise((resolve, reject) => {
                const t = db.transaction(exports.INBOX_STORE, mode);
                const req = work(t.objectStore(exports.INBOX_STORE));
                t.oncomplete = () => resolve(req.result);
                t.onerror = () => { var _a; return reject((_a = t.error) !== null && _a !== void 0 ? _a : new Error('IndexedDB failed.')); };
                t.onabort = () => { var _a; return reject((_a = t.error) !== null && _a !== void 0 ? _a : new Error('IndexedDB stopped.')); };
            });
        }
        finally {
            db.close();
        }
    };
    /** A lost connection is worth one more try; a full disk isn't. */
    const run = async (mode, work) => {
        try {
            return await once(mode, work);
        }
        catch (e) {
            if ((e === null || e === void 0 ? void 0 : e.name) === 'QuotaExceededError')
                throw e;
            return once(mode, work);
        }
    };
    return {
        put: async (item) => { await run('readwrite', (s) => s.put(item)); },
        all: () => run('readonly', (s) => s.getAll()),
        remove: async (id) => { await run('readwrite', (s) => s.delete(id)); },
    };
}
  return exports;
});
