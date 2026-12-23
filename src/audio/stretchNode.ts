// stretchNode.ts — loads Signalsmith Stretch (public/audio/signalsmith-stretch.js, MIT) and builds its
// AudioWorklet node. The file is fetched when the first recording is played, not at startup.

export interface StretchSchedule {
  active?: boolean;
  /** Context time of the change, seconds. */
  output?: number;
  /** Position in the recording at that time, seconds. */
  input?: number;
  rate?: number;
  semitones?: number;
  /** Equal values: no loop. */
  loopStart?: number;
  loopEnd?: number;
}

/** The parts of the library's node this app uses. */
export interface StretchNode extends AudioWorkletNode {
  schedule(change: StretchSchedule): Promise<unknown>;
  addBuffers(channels: Float32Array[], transfer?: Transferable[]): Promise<number>;
}

type StretchFactory = ((ctx: AudioContext, options?: AudioWorkletNodeOptions) => Promise<StretchNode>) & {
  /** What the library passes to audioWorklet.addModule (a Blob URL of itself when unset). */
  moduleUrl?: string;
};

const START_TIMEOUT_MS = 15_000;

/**
 * Absolute, from the page: `import()` resolves a relative URL against the calling chunk (dist/assets/), and
 * Vite's base is './'.
 */
export function stretchUrl(base: string = import.meta.env.BASE_URL, page: string = document.baseURI): string {
  return new URL(`${base}audio/signalsmith-stretch.js`, page).href;
}

/** A node holding `buffer`, silent until scheduled. Its samples are copied, then handed to the audio thread. */
export async function createStretchNode(ctx: AudioContext, buffer: AudioBuffer): Promise<StretchNode> {
  if (!ctx.audioWorklet) throw new Error('This browser has no AudioWorklet (it needs HTTPS and iOS 14.5 or later).');
  const url = stretchUrl();
  const { default: factory } = (await import(/* @vite-ignore */ url)) as { default: StretchFactory };
  factory.moduleUrl = url;

  // One (unconnected) input is needed: with none, the library's processor throws while it is inactive.
  const starting = factory(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  // The library never settles if its WASM fails to start on the audio thread.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The audio engine did not start.')), START_TIMEOUT_MS);
  });
  try {
    const node = await Promise.race([starting, timeout]);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch).slice());
    await node.addBuffers(channels, channels.map((c) => c.buffer));
    return node;
  } finally {
    clearTimeout(timer);
  }
}
