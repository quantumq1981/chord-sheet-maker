// The shared inbox: work goes in from any app, waits, and comes out in Band Maverick Pro.
import { describe, expect, it, vi } from 'vitest';
import * as FC from '../familyContract';
import {
  answerAsHub, hubIsOpen, inboxProblem, INBOX_MAX_AGE_DAYS, memoryInboxBackend, readInbox, sendToHub,
  type InboxBackend, type OutgoingArtifact, type Talk,
} from '../familyInbox';

const HUB: FC.HubRef = { app: 'bandleaderhq', bandId: 'b1', songId: 's1' };
const song = { title: 'Mustang Sally', artist: 'Wilson Pickett', key: 'C', bpm: 104 };
const csmpn: OutgoingArtifact = { kind: 'chart', format: 'csmpn', name: 'Mustang Sally.csmpn', text: '| C7 |' };
const pdf = (n = 4): OutgoingArtifact => ({ kind: 'chart', format: 'pdf', name: 'Mustang Sally.pdf', type: 'application/pdf', bytes: new Uint8Array(n).fill(37) });
const sender = { source: 'chord-sheet-maker-pro' as const, hub: HUB };
const at = (iso: string) => () => new Date(iso);
let n = 0;
const deps = (backend: InboxBackend, talk: Talk | null = null, now = at('2026-12-28T10:00:00Z')) =>
  ({ backend, talk, now, origin: 'https://x.test', newId: () => `i${++n}`, waitMs: 20 });

/** Two ends of one BroadcastChannel: a message reaches the other end, never the sender. */
function wire(): [Talk, Talk] {
  const ends: { fns: ((m: unknown) => void)[] }[] = [{ fns: [] }, { fns: [] }];
  const end = (i: number): Talk => ({
    post: (m) => { const copy = structuredClone(m); queueMicrotask(() => ends[1 - i].fns.forEach((f) => f(copy))); },
    listen: (fn) => { ends[i].fns.push(fn); return () => { ends[i].fns = ends[i].fns.filter((f) => f !== fn); }; },
    close: () => { ends[i].fns = []; },
  });
  return [end(0), end(1)];
}

describe('sending', () => {
  it('keeps the envelope and the file bytes together, and says where to go', async () => {
    const be = memoryInboxBackend();
    const r = await sendToHub({ song, artifacts: [csmpn, pdf()] }, sender, deps(be));
    expect(r).toMatchObject({ ok: true, hubOpen: false, url: 'https://x.test/Setlist-Generator-v3.0.1-bandmgtpro/?import=hub' });
    const { items, damaged } = await readInbox(be, at('2026-12-28T10:01:00Z')());
    expect(damaged).toEqual([]);
    expect(items).toHaveLength(1);
    const it0 = items[0];
    expect(it0.envelope).toMatchObject({ v: 1, source: 'chord-sheet-maker-pro', hub: HUB, song });
    expect(it0.envelope.artifacts.map((a) => [a.format, a.text ?? null, a.b64 ?? null])).toEqual([['csmpn', '| C7 |', null], ['pdf', null, null]]);
    const file = it0.files[it0.envelope.artifacts[1].file!];
    expect(file).toMatchObject({ name: 'Mustang Sally.pdf', type: 'application/pdf' });
    expect([...new Uint8Array(file.bytes)]).toEqual([37, 37, 37, 37]);
  });

  it('two quick saves are two items, oldest first', async () => {
    const be = memoryInboxBackend();
    await Promise.all([
      sendToHub({ song, artifacts: [csmpn] }, sender, deps(be, null, at('2026-12-28T10:00:01Z'))),
      sendToHub({ song: { title: 'Peg' }, artifacts: [csmpn] }, sender, deps(be, null, at('2026-12-28T10:00:00Z'))),
    ]);
    expect((await readInbox(be, new Date('2026-12-28T10:02:00Z'))).items.map((i) => i.envelope.song.title)).toEqual(['Peg', 'Mustang Sally']);
  });

  it('copies the bytes, so a later change to the caller’s array can’t reach the stored file', async () => {
    const be = memoryInboxBackend();
    const big = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const art: OutgoingArtifact = { ...pdf(), bytes: big.subarray(2, 4) } as OutgoingArtifact;
    await sendToHub({ song, artifacts: [art] }, sender, deps(be));
    big.fill(9);
    const { items } = await readInbox(be, new Date('2026-12-28T10:02:00Z'));
    expect([...new Uint8Array(Object.values(items[0].files)[0].bytes)]).toEqual([3, 4]);
  });

  it('refuses with a sentence: nothing to send, no title, an empty file, a file over 15 MB, too many files', async () => {
    const be = memoryInboxBackend();
    const send = (input: Parameters<typeof sendToHub>[0]) => sendToHub(input, sender, deps(be));
    const reasons = [
      await send({ song, artifacts: [] }),
      await send({ song: { title: '  ' }, artifacts: [csmpn] }),
      await send({ song, artifacts: [pdf(0)] }),
      await send({ song, artifacts: [pdf(FC.MAX_FILE_BYTES + 1)] }),
      await send({ song, artifacts: Array(FC.MAX_ARTIFACTS + 1).fill(csmpn) }),
    ];
    for (const r of reasons) { expect(r.ok).toBe(false); if (!r.ok) expect(r.reason).toMatch(/\.$/); }
    expect((reasons[3] as { reason: string }).reason).toMatch(/15 MB/);
    expect(await be.all()).toEqual([]);
  });

  it('a browser that won’t store it gets a sentence, never a throw', async () => {
    const no = (e: Error): InboxBackend => ({ put: () => Promise.reject(e), all: () => Promise.reject(e), remove: () => Promise.reject(e) });
    const full = Object.assign(new Error('q'), { name: 'QuotaExceededError' });
    const a = await sendToHub({ song, artifacts: [csmpn] }, sender, deps(no(full)));
    const b = await sendToHub({ song, artifacts: [csmpn] }, sender, deps(no(new Error('SecurityError'))));
    expect(a).toEqual({ ok: false, reason: inboxProblem(full) });
    expect((a as { reason: string }).reason).toMatch(/full/);
    expect((b as { reason: string }).reason).toMatch(/private/i);
    expect(await readInbox(no(full), new Date())).toEqual({ items: [], damaged: [], problem: inboxProblem(full) });
  });
});

describe('reading', () => {
  it('leaves out what it can’t use and names it; a damaged item never hides a good one', async () => {
    const be = memoryInboxBackend();
    await sendToHub({ song, artifacts: [csmpn, pdf()] }, sender, deps(be));
    const [good] = (await be.all()) as { id: string; envelope: FC.HubInboxEnvelope; files: Record<string, unknown> }[];
    await be.put({ ...good, id: 'nofile', envelope: { ...good.envelope, artifacts: [good.envelope.artifacts[1]] }, files: {} } as never);
    await be.put({ ...good, id: 'halfgood', files: {} } as never);
    await be.put({ id: 'junk', createdAt: '2026-12-28T10:00:00Z', envelope: { v: 9 }, files: {} } as never);
    await be.put({ id: 'nothing' } as never);
    const r = await readInbox(be, new Date('2026-12-28T10:02:00Z'));
    expect(r.items.map((i) => i.id).sort()).toEqual([good.id, 'halfgood'].sort());
    expect(r.items.find((i) => i.id === 'halfgood')!.envelope.artifacts.map((a) => a.format)).toEqual(['csmpn']);
    expect(r.damaged.map((d) => d.id).sort()).toEqual(['junk', 'nofile', 'nothing']);
    for (const d of r.damaged) expect(d.reason).toMatch(/\.$/);
  });

  it('forgets items after 30 days and keeps the rest', async () => {
    const be = memoryInboxBackend();
    await sendToHub({ song: { title: 'Old' }, artifacts: [csmpn] }, sender, deps(be, null, at('2026-11-01T00:00:00Z')));
    await sendToHub({ song: { title: 'New' }, artifacts: [csmpn] }, sender, deps(be, null, at('2026-12-01T00:00:00Z')));
    expect(INBOX_MAX_AGE_DAYS).toBe(30);
    const r = await readInbox(be, new Date('2026-12-28T00:00:00Z'));
    expect(r.items.map((i) => i.envelope.song.title)).toEqual(['New']);
    expect(await be.all()).toHaveLength(1);
  });

  it('a clock set back never makes an item vanish', async () => {
    const be = memoryInboxBackend();
    await sendToHub({ song, artifacts: [csmpn] }, sender, deps(be, null, at('2027-06-01T00:00:00Z')));
    expect((await readInbox(be, new Date('2026-12-28T00:00:00Z'))).items).toHaveLength(1);
  });
});

describe('is Band Maverick Pro open in another tab?', () => {
  it('an open hub answers and is told that work arrived', async () => {
    const [mine, hubs] = wire();
    const onWork = vi.fn();
    answerAsHub(hubs, { onWork, canTakeWork: () => true });
    expect(await hubIsOpen(mine, 50)).toBe(true);
    const r = await sendToHub({ song, artifacts: [csmpn] }, sender, deps(memoryInboxBackend(), mine));
    expect(r).toMatchObject({ ok: true, hubOpen: true });
    await new Promise((res) => setTimeout(res, 5));
    expect(onWork).toHaveBeenCalledTimes(1);
  });
  it('no hub, a hub that can’t take work, or a browser without the channel: go there instead', async () => {
    const [mine, hubs] = wire();
    expect(await hubIsOpen(mine, 20)).toBe(false);
    answerAsHub(hubs, { onWork: () => {}, canTakeWork: () => false });
    expect(await hubIsOpen(mine, 20)).toBe(false);
    expect(await hubIsOpen(null, 20)).toBe(false);
  });
  it('stops answering when it is told to', async () => {
    const [mine, hubs] = wire();
    const stop = answerAsHub(hubs, { onWork: () => {}, canTakeWork: () => true });
    stop();
    expect(await hubIsOpen(mine, 20)).toBe(false);
  });
});
