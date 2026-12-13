// The iOS audio session: playback claims, record claims (W6 part 1), and the type given back.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

describe('audio session', () => {
  let s: { type: string };
  beforeEach(() => {
    vi.resetModules();
    s = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession: s });
  });
  afterEach(() => vi.unstubAllGlobals());

  test('playback is counted and gives the previous type back after the last release', async () => {
    const a = await import('../audioSession');
    a.claimPlayback(); a.claimPlayback();
    expect(s.type).toBe('playback');
    a.releasePlayback();
    expect(s.type).toBe('playback');
    a.releasePlayback();
    expect(s.type).toBe('auto');
    a.releasePlayback(); // an extra release changes nothing
    expect(s.type).toBe('auto');
  });
  test('recording wins over playback while held, then playback, then the previous type', async () => {
    const a = await import('../audioSession');
    a.claimPlayback();
    a.claimRecord();
    expect(s.type).toBe('play-and-record');
    a.claimPlayback(); // the take's click while the mic is on
    expect(s.type).toBe('play-and-record');
    a.releaseRecord();
    expect(s.type).toBe('playback');
    a.releasePlayback(); a.releasePlayback();
    expect(s.type).toBe('auto');
  });
  test('no audioSession (every browser but Safari): nothing happens, nothing throws', async () => {
    vi.stubGlobal('navigator', {});
    const a = await import('../audioSession');
    expect(() => { a.claimRecord(); a.releaseRecord(); a.claimPlayback(); a.releasePlayback(); }).not.toThrow();
  });
});
