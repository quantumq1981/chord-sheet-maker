// createPracticePlayer.ts — the browser's side of the practice player: the worker that renders, the AudioWorklet that
// plays, and the volume, wired to practicePlayer.ts.

import workletUrl from './playerWorklet?worker&url';
import { PracticePlayer, type PlayerEvents, type PlayerNode, type PlayerWorker } from './practicePlayer';
import type { RenderReply } from './workerProtocol';

const START_TIMEOUT_MS = 15_000;

/** A recording handed to the worker; the page keeps no copy of it. */
export interface LoadedRecording {
  /** Lowest and highest sample of each slice of the recording, in pairs. */
  peaks: Float32Array;
  /** Builds the player. Call it with `ctx` running: that is the order iOS Safari is known to accept. */
  createPlayer: (events: PlayerEvents) => Promise<{ player: PracticePlayer; volume: AudioParam }>;
  /** Frees the worker. Only needed when no player was made: the player's dispose() does it too. */
  dispose: () => void;
}

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The audio engine did not start.')), START_TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export async function loadRecording(ctx: AudioContext, buffer: AudioBuffer): Promise<LoadedRecording> {
  const worker = new Worker(new URL('./practiceWorker.ts', import.meta.url), { type: 'module' });
  const { length } = buffer;
  try {
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
    const peaks = await inTime(new Promise<Float32Array>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<RenderReply>) => {
        if (e.data.type === 'loaded') resolve(e.data.peaks);
        else if (e.data.type === 'failed') reject(new Error(e.data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'The audio engine did not start.'));
      worker.postMessage({ type: 'load', channels, sampleRate: ctx.sampleRate }, channels.map((c) => c.buffer));
    }));
    return {
      peaks,
      dispose: () => worker.terminate(),
      createPlayer: async (events) => {
        if (!ctx.audioWorklet) throw new Error('This browser has no AudioWorklet (it needs HTTPS and iOS 14.5 or later).');
        await inTime(ctx.audioWorklet.addModule(workletUrl));
        const node = new AudioWorkletNode(ctx, 'practice-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        const volume = ctx.createGain();
        node.connect(volume).connect(ctx.destination);
        worker.onerror = (e) => events.onFailed(e.message || 'the audio engine stopped');
        return {
          player: new PracticePlayer(ctx, length, worker as unknown as PlayerWorker, node as unknown as PlayerNode, events),
          volume: volume.gain,
        };
      },
    };
  } catch (e) {
    worker.terminate();
    throw e;
  }
}
