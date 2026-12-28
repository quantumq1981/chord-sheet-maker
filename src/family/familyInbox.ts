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

import {
  CHANNELS, FAMILY_ORIGIN, MAX_ARTIFACTS, MAX_FILE_BYTES, buildHubInboxEnvelope, channelUrl, readHubInboxEnvelope,
  type HubArtifact, type HubArtifactFormat, type HubArtifactKind, type HubInboxEnvelope, type HubSongMeta, type SenderInfo,
} from './familyContract';

export const INBOX_DB = 'family-inbox';
export const INBOX_STORE = 'items';
export const INBOX_MAX_AGE_DAYS = 30;
/** How long an open hub tab gets to answer before the sender goes there itself. */
export const HUB_WAIT_MS = 500;

export interface InboxFile { name: string; type: string; bytes: ArrayBuffer }

/** One save: the envelope, and the bytes its artifacts name with `file`. */
export interface InboxItem {
  id: string;
  /** ISO-8601. */
  createdAt: string;
  envelope: HubInboxEnvelope;
  files: Record<string, InboxFile>;
}

export interface InboxBackend {
  put(item: InboxItem): Promise<void>;
  all(): Promise<unknown[]>;
  remove(id: string): Promise<void>;
}

/** What a sender hands over: text as `text`, anything else as `bytes` with its media type. */
export type OutgoingArtifact =
  { kind: HubArtifactKind; format: HubArtifactFormat; name: string; role?: string } &
  ({ text: string } | { bytes: Uint8Array | ArrayBuffer; type: string });

// ─── Talking to an open Band Maverick Pro tab ─────────────────────────────────────
// Two hub tabs lock each other ("reload": both write the same library), so a sender first asks whether one
// is open. If it answers, the work appears there; if not, this tab goes to the hub.

export interface Talk {
  post(message: unknown): void;
  /** Returns a function that stops listening. */
  listen(fn: (message: unknown) => void): () => void;
  close(): void;
}

/** The browser's channel between tabs of this origin, or null where there is none (Safari before 15.4). */
export function openTalk(): Talk | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const ch = new BroadcastChannel(CHANNELS.hubInbox.key);
    return {
      post: (m) => ch.postMessage(m),
      listen: (fn) => {
        const on = (e: MessageEvent) => fn(e.data);
        ch.addEventListener('message', on);
        return () => ch.removeEventListener('message', on);
      },
      close: () => ch.close(),
    };
  } catch { return null; }
}

const says = (m: unknown, word: string) => typeof m === 'object' && m !== null && (m as { family?: unknown }).family === word;

/** True when a Band Maverick Pro tab that can take work answers within `waitMs`. */
export function hubIsOpen(talk: Talk | null, waitMs: number = HUB_WAIT_MS): Promise<boolean> {
  if (!talk) return Promise.resolve(false);
  return new Promise((resolve) => {
    let stop = () => {};
    const done = (v: boolean) => { clearTimeout(timer); stop(); resolve(v); };
    const timer = setTimeout(() => done(false), waitMs);
    stop = talk.listen((m) => { if (says(m, 'hub-here')) done(true); });
    try { talk.post({ family: 'hub?' }); } catch { done(false); }
  });
}

/** Band Maverick Pro's side: answer senders while `canTakeWork()`, and call `onWork` when one has saved something. */
export function answerAsHub(talk: Talk, hub: { onWork: () => void; canTakeWork: () => boolean }): () => void {
  return talk.listen((m) => {
    if (!hub.canTakeWork()) return;
    if (says(m, 'hub?')) talk.post({ family: 'hub-here' });
    else if (says(m, 'work')) hub.onWork();
  });
}

// ─── Sending ─────────────────────────────────────────────────────────────────

export interface SendDeps {
  backend?: InboxBackend;
  talk?: Talk | null;
  origin?: string;
  now?: () => Date;
  newId?: () => string;
  waitMs?: number;
}

export type SendResult =
  | { ok: true; id: string; /** A hub tab is open and has the work: stay here. */ hubOpen: boolean; /** Otherwise go here. */ url: string }
  | { ok: false; reason: string };

const mb = (n: number) => Math.round(n / (1024 * 1024));

/** Save work for Band Maverick Pro. Never throws. */
export async function sendToHub(
  input: { song: HubSongMeta; artifacts: OutgoingArtifact[] },
  sender: SenderInfo,
  deps: SendDeps = {},
): Promise<SendResult> {
  const now = (deps.now ?? (() => new Date()))();
  if (!input.artifacts.length) return { ok: false, reason: 'There is no chart here to save yet.' };
  if (input.artifacts.length > MAX_ARTIFACTS) return { ok: false, reason: `At most ${MAX_ARTIFACTS} files can be sent at once.` };
  const files: Record<string, InboxFile> = {};
  const artifacts: HubArtifact[] = [];
  for (const a of input.artifacts) {
    const art: HubArtifact = { kind: a.kind, format: a.format, name: a.name };
    if (a.role) art.role = a.role;
    if ('text' in a) {
      if (!a.text.trim()) return { ok: false, reason: `${a.name} is empty.` };
      art.text = a.text;
    } else {
      const view = a.bytes instanceof Uint8Array ? a.bytes : new Uint8Array(a.bytes);
      if (!view.length) return { ok: false, reason: `${a.name} is empty.` };
      if (view.length > MAX_FILE_BYTES) return { ok: false, reason: `${a.name} is ${mb(view.length)} MB. Band Maverick Pro takes files up to ${mb(MAX_FILE_BYTES)} MB.` };
      art.file = `f${Object.keys(files).length + 1}`;
      files[art.file] = { name: a.name, type: a.type || 'application/octet-stream', bytes: view.slice().buffer as ArrayBuffer };
    }
    artifacts.push(art);
  }
  const built = buildHubInboxEnvelope({ song: input.song, artifacts }, { ...sender, now });
  if (!built.ok) return built;
  const id = (deps.newId ?? newInboxId)();
  try {
    await (deps.backend ?? idbInboxBackend()).put({ id, createdAt: now.toISOString(), envelope: built.value, files });
  } catch (e) { return { ok: false, reason: inboxProblem(e) }; }
  const own = deps.talk === undefined ? openTalk() : null; // opened here, so closed here
  const talk = deps.talk === undefined ? own : deps.talk;
  const hubOpen = await hubIsOpen(talk, deps.waitMs);
  if (hubOpen) try { talk?.post({ family: 'work' }); } catch { /* it reads its inbox when it is next opened */ }
  own?.close();
  return { ok: true, id, hubOpen, url: channelUrl('hubInbox', deps.origin ?? (typeof location === 'undefined' ? FAMILY_ORIGIN : location.origin)) };
}

function newInboxId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Why the inbox couldn't be used, as a sentence. */
export function inboxProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError') return 'This device’s storage for these apps is full, so the chart could not be saved to Band Maverick Pro.';
  return 'This browser would not let the apps share a file (private browsing does that). Download the file and attach it to the song in Band Maverick Pro.';
}

// ─── Receiving ───────────────────────────────────────────────────────────────

export interface InboxReading {
  /** Oldest first. Every `file` an artifact names is in `files`. */
  items: InboxItem[];
  damaged: { id: string; reason: string }[];
  /** Set when the inbox could not be opened. */
  problem?: string;
}

/** Everything waiting. Records older than 30 days are removed. Never throws. */
export async function readInbox(backend: InboxBackend, now: Date): Promise<InboxReading> {
  let raw: unknown[];
  try { raw = await backend.all(); } catch (e) { return { items: [], damaged: [], problem: inboxProblem(e) }; }
  const items: InboxItem[] = [];
  const damaged: InboxReading['damaged'] = [];
  for (const r of raw) {
    const rec = (typeof r === 'object' && r !== null ? r : {}) as Partial<InboxItem>;
    if (typeof rec.id !== 'string' || !rec.id) continue; // no id: nothing could remove it, or act on it
    const made = Date.parse(typeof rec.createdAt === 'string' ? rec.createdAt : '');
    if (Number.isFinite(made) && now.getTime() - made > INBOX_MAX_AGE_DAYS * 86_400_000) {
      await backend.remove(rec.id).catch(() => {});
      continue;
    }
    const read = readHubInboxEnvelope(rec.envelope);
    if (!read.ok) { damaged.push({ id: rec.id, reason: read.reason }); continue; }
    const files: Record<string, InboxFile> = {};
    const artifacts = read.value.artifacts.filter((a) => {
      if (!a.file) return true;
      const f = (rec.files as Record<string, unknown> | undefined)?.[a.file];
      if (!isInboxFile(f)) return false;
      files[a.file] = f;
      return true;
    });
    if (!artifacts.length) { damaged.push({ id: rec.id, reason: `The files for ${read.value.song.title} did not arrive.` }); continue; }
    items.push({ id: rec.id, createdAt: Number.isFinite(made) ? rec.createdAt! : now.toISOString(), envelope: { ...read.value, artifacts }, files });
  }
  items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return { items, damaged };
}

function isInboxFile(f: unknown): f is InboxFile {
  if (typeof f !== 'object' || f === null) return false;
  const { name, type, bytes } = f as Partial<InboxFile>;
  return typeof name === 'string' && typeof type === 'string' && Object.prototype.toString.call(bytes) === '[object ArrayBuffer]'
    && bytes!.byteLength > 0 && bytes!.byteLength <= MAX_FILE_BYTES;
}

// ─── Backends ────────────────────────────────────────────────────────────────

export function memoryInboxBackend(): InboxBackend {
  const kept = new Map<string, InboxItem>();
  return {
    put: async (i) => { kept.set(i.id, i); },
    all: async () => [...kept.values()],
    remove: async (id) => { kept.delete(id); },
  };
}

const OPEN_TIMEOUT_MS = 8000;

export function idbInboxBackend(name: string = INBOX_DB): InboxBackend {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) { reject(new Error('IndexedDB is not available.')); return; }
    let late = false;
    // Safari can leave the first open of a session hanging.
    const timer = setTimeout(() => { late = true; reject(new Error('IndexedDB did not open.')); }, OPEN_TIMEOUT_MS);
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(INBOX_STORE)) req.result.createObjectStore(INBOX_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      if (late) { req.result.close(); return; }
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => { clearTimeout(timer); reject(req.error ?? new Error('IndexedDB would not open.')); };
  });
  const once = async <T,>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const t = db.transaction(INBOX_STORE, mode);
        const req = work(t.objectStore(INBOX_STORE));
        t.oncomplete = () => resolve(req.result as T);
        t.onerror = () => reject(t.error ?? new Error('IndexedDB failed.'));
        t.onabort = () => reject(t.error ?? new Error('IndexedDB stopped.'));
      });
    } finally { db.close(); }
  };
  /** A lost connection is worth one more try; a full disk isn't. */
  const run = async <T,>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    try { return await once<T>(mode, work); } catch (e) {
      if ((e as { name?: string } | null)?.name === 'QuotaExceededError') throw e;
      return once<T>(mode, work);
    }
  };
  return {
    put: async (item) => { await run('readwrite', (s) => s.put(item)); },
    all: () => run<unknown[]>('readonly', (s) => s.getAll()),
    remove: async (id) => { await run('readwrite', (s) => s.delete(id)); },
  };
}
