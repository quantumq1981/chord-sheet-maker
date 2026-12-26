// levels.ts — how loud the practice player is (shared by the worker and the audio thread).

const dB = (v: number) => 10 ** (v / 20);

/** Every recording is played with its highest peak at or under this, so that stretched peaks have somewhere to go. */
export const SOURCE_PEAK = dB(-3);
/** Nothing is ever louder than this. */
export const CEILING = dB(-1);
