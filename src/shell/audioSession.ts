// audioSession.ts — iOS: Safari's default audio session is muted by the ring/silent
// switch. Every output player in the family claims "playback" while it sounds and
// gives the previous type back after the last one stops (counted, so two players
// in this app can overlap without one handing the session back early).

type Session = { type: string };

let held = 0;
let previous: string | null = null;

function session(): Session | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as unknown as { audioSession?: Session }).audioSession;
}

/** Claim "playback". Call releasePlayback() exactly once for each claim. */
export function claimPlayback(): void {
  const s = session();
  if (!s) return;
  if (held === 0) {
    previous = s.type;
    try { s.type = 'playback'; } catch { previous = null; return; }
  }
  held++;
}

export function releasePlayback(): void {
  const s = session();
  if (!s || held === 0) return;
  held--;
  if (held === 0 && previous !== null) {
    try { s.type = previous; } catch { /* ignore */ }
    previous = null;
  }
}
