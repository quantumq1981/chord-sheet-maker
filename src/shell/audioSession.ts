// audioSession.ts — iOS: Safari's default audio session is muted by the ring/silent
// switch. Every output player in the family claims "playback" while it sounds and
// gives the previous type back after the last one stops (counted, so two players
// in this app can overlap without one handing the session back early).
//
// Recording from the microphone (W6 part 1) needs "play-and-record": "playback"
// would not let the mic in. While any record claim is held the type is
// "play-and-record"; otherwise "playback" while any playback claim is held; otherwise
// the type there was before the first claim.

type Session = { type: string };

let playing = 0;
let recording = 0;
let previous: string | null = null;

function session(): Session | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as unknown as { audioSession?: Session }).audioSession;
}

function apply(): void {
  const s = session();
  if (!s) return;
  const want = recording > 0 ? 'play-and-record' : playing > 0 ? 'playback' : null;
  if (want === null) {
    if (previous !== null) {
      try { s.type = previous; } catch { /* ignore */ }
      previous = null;
    }
    return;
  }
  if (previous === null) previous = s.type;
  if (s.type !== want) {
    try { s.type = want; } catch { /* ignore: the browser keeps its own */ }
  }
}

/** Claim "playback". Call releasePlayback() exactly once for each claim. */
export function claimPlayback(): void {
  if (!session()) return;
  playing++;
  apply();
}

export function releasePlayback(): void {
  if (!session() || playing === 0) return;
  playing--;
  apply();
}

/** Claim "play-and-record" (the microphone). Call releaseRecord() exactly once for each claim. */
export function claimRecord(): void {
  if (!session()) return;
  recording++;
  apply();
}

export function releaseRecord(): void {
  if (!session() || recording === 0) return;
  recording--;
  apply();
}
