// framer.ts — cut a stream of audio blocks into overlapping analysis frames (W6 part 1).
//
// Blocks arrive with the context frame index of their first sample. A block that does
// not follow on from the last one (a gap, a dropped message) starts the framer afresh,
// so a frame never spans a gap and every frame's index is exact. Pure and headless.

export interface Frame {
  /** Context frame index of the frame's first sample. */
  start: number;
  data: Float32Array;
}

export interface Framer {
  push(samples: Float32Array, startFrame: number): Frame[];
  reset(): void;
}

export function createFramer(frameSize: number, hop: number): Framer {
  if (!(frameSize > 0) || !(hop > 0) || hop > frameSize) throw new Error(`Bad frame size ${frameSize} / hop ${hop}.`);
  let buf = new Float32Array(0);
  let bufStart = 0; // frame index of buf[0]
  let next = 0; // frame index where the next frame starts
  let fresh = true;

  const reset = () => { buf = new Float32Array(0); fresh = true; };

  return {
    reset,
    push(samples, startFrame) {
      if (!samples.length) return [];
      if (fresh || startFrame !== bufStart + buf.length) {
        buf = new Float32Array(0);
        bufStart = startFrame;
        next = startFrame;
        fresh = false;
      }
      const joined = new Float32Array(buf.length + samples.length);
      joined.set(buf);
      joined.set(samples, buf.length);
      buf = joined;

      const out: Frame[] = [];
      while (next + frameSize <= bufStart + buf.length) {
        const from = next - bufStart;
        out.push({ start: next, data: buf.slice(from, from + frameSize) });
        next += hop;
      }
      // Keep only what a later frame can still use.
      const keepFrom = next - bufStart;
      if (keepFrom > 0) {
        buf = buf.slice(keepFrom);
        bufStart = next;
      }
      return out;
    },
  };
}
