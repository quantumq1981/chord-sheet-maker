// sourceReader.ts — the recording as the timeline plays it (pure): loops joined without a click, silence in rests.
//
// At a loop's end the last JOIN_SECONDS fade into the same length of the recording just before the loop's start, so
// the sound arrives at A as if it had come from there. Next to a rest the edges get a short fade instead.

import type { Segment, Timeline } from './timeline';

const JOIN_SECONDS = 0.01;
const EDGE_SECONDS = 0.004;

export class SourceReader {
  private readonly join: number;
  private readonly edge: number;

  constructor(private readonly source: Float32Array[], private readonly timeline: Timeline, sampleRate: number) {
    const loop = timeline.spec.loop;
    const longest = loop ? Math.floor((loop.end - loop.start) / 4) : 0;
    this.join = Math.min(Math.round(JOIN_SECONDS * sampleRate), longest);
    this.edge = Math.min(Math.round(EDGE_SECONDS * sampleRate), longest);
  }

  /** Writes `count` input samples from `u` (a whole number) into `out`, one array per channel, at `offset`. */
  read(u: number, count: number, out: Float32Array[], offset = 0): void {
    let done = 0;
    while (done < count) {
      const s = this.timeline.segmentAtInput(u + done);
      // Before the stream's start the recording runs on backwards: the engine warms up on real sound.
      const into = u + done - s.u;
      const n = Math.min(count - done, s.length - into);
      if (s.kind === 'play') this.copy(s, into, n, out, offset + done);
      else for (const ch of out) ch.fill(0, offset + done, offset + done + n);
      done += n;
    }
  }

  private copy(s: Segment, into: number, n: number, out: Float32Array[], at: number): void {
    const from = s.source + into;
    out.forEach((ch, c) => {
      const src = this.source[c];
      if (from >= 0 && from + n <= src.length) ch.set(src.subarray(from, from + n), at);
      else for (let i = 0; i < n; i++) ch[at + i] = src[from + i] ?? 0;
    });
    const loop = this.timeline.spec.loop;
    if (!loop || !s.wraps) return;
    const resting = this.timeline.spec.rest > 0;
    // Fade in after a rest: only a pass that starts at A came out of one.
    if (resting && s.frame > 0 && into < this.edge) {
      for (let i = Math.max(0, -into); i < n && into + i < this.edge; i++) {
        const g = (into + i + 0.5) / this.edge;
        for (const ch of out) ch[at + i] *= g;
      }
    }
    const fade = resting ? this.edge : this.join;
    const begins = s.length - fade;
    for (let i = Math.max(0, begins - into); i < n; i++) {
      const x = (into + i - begins + 0.5) / fade;
      if (resting) {
        for (const ch of out) ch[at + i] *= 1 - x;
      } else {
        // The two passages are unrelated sound, so equal power keeps the level even.
        const a = Math.cos((x * Math.PI) / 2);
        const b = Math.sin((x * Math.PI) / 2);
        const before = loop.start - fade + (into + i - begins);
        out.forEach((ch, c) => { ch[at + i] = ch[at + i] * a + (this.source[c][before] ?? 0) * b; });
      }
    }
  }
}
