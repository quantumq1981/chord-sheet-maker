// micInput.ts — the live microphone (W6 part 1). Browser glue only: everything it
// decides is in analyser.ts / noteTracker.ts / pitch.ts (pure, tested).
//
// getUserMedia with echo cancellation, noise suppression and auto gain OFF (they eat a
// guitar's attack and pump its level), one AudioContext that the take's click also
// runs on, an AudioWorklet that hands blocks of samples with their context frame index
// to the main thread (ScriptProcessor where AudioWorklet is missing), and the analyser.
// Times: a captured frame's performance.now() time = offset + frame/sr·1000 − input
// latency, where offset = performance.now() − currentTime·1000 measured at each block
// (the smallest seen is kept: main-thread delay only ever makes it larger).

import { claimRecord, releaseRecord } from '../shell/audioSession';
import type { TakeEvent } from '../write/liveTake';
import { newAudioContext } from '../write/metronome';
import { createMicAnalyser, type MicAnalyser } from './analyser';
import type { TrackerReadout } from './noteTracker';

export interface MicConnection {
  /** The context the take's click must run on (one clock for both). */
  ctx: AudioContext;
  /** The sounding note and level, for the readout. */
  current(): TrackerReadout;
  /** Listen for another track's range (tuning + capo). */
  setRange(tuning: readonly number[], capo: number): void;
  /** Ends a sounding note at `atMs` (Stop / Cancel) and returns its off event, if any. */
  flush(atMs: number): TakeEvent[];
  stop(): void;
}

export function hasMicrophone(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  return !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false && !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);
}

const TAP_BLOCK = 1024;
const TAP_SOURCE = `
class CsmMicTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(${TAP_BLOCK}); this.n = 0; this.start = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) { this.n = 0; return true; }
    if (this.n === 0) this.start = currentFrame;
    this.buf.set(ch, this.n);
    this.n += ch.length;
    if (this.n >= ${TAP_BLOCK}) {
      this.port.postMessage({ frame: this.start, samples: this.buf }, [this.buf.buffer]);
      this.buf = new Float32Array(${TAP_BLOCK});
      this.n = 0;
    }
    return true;
  }
}
registerProcessor('csm-mic-tap', CsmMicTap);
`;

/** A sentence for a getUserMedia failure. */
export function micErrorSentence(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  const text = e instanceof Error ? e.message : String(e);
  if (name === 'NotAllowedError' || /denied|not allowed|permission/i.test(text)) return 'Microphone access was not allowed. Allow it in the browser\'s site settings to play notes in.';
  if (name === 'NotFoundError' || /not found|no device/i.test(text)) return 'No microphone was found. Plug one in, or use the device\'s own.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app. Close it there and try again.';
  return `The microphone could not start: ${text}`;
}

export async function connectMicrophone(opts: { tuning: readonly number[]; capo: number; onEvent: (e: TakeEvent) => void }): Promise<MicConnection> {
  claimRecord(); // iOS: the session must allow recording before the mic opens
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (e) {
    releaseRecord();
    throw new Error(micErrorSentence(e));
  }
  // Everything after permission is torn down on any failure (and on stop): the stream's
  // tracks, the nodes, the context, the Blob URL and the iOS record claim, each once.
  let ctx: AudioContext | null = null;
  let blobUrl: string | null = null;
  const nodes: AudioNode[] = [];
  let tornDown = false;
  const teardown = () => {
    if (tornDown) return;
    tornDown = true;
    for (const n of nodes) { try { n.disconnect(); } catch { /* already gone */ } }
    for (const t of stream.getTracks()) t.stop();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    if (ctx) void ctx.close().catch(() => undefined);
    releaseRecord();
  };

  try {
    const ac = newAudioContext();
    ctx = ac;
    await ac.resume().catch(() => undefined);
    const sr = ac.sampleRate;
    const track = stream.getAudioTracks()[0];
    const inputLatencyMs = ((track?.getSettings() as MediaTrackSettings & { latency?: number }).latency ?? 0) * 1000;
    let offset = Infinity;
    const measure = () => { offset = Math.min(offset, performance.now() - ac.currentTime * 1000); };
    const toMs = (frame: number) => offset + (frame / sr) * 1000 - inputLatencyMs;

    let analyser: MicAnalyser = createMicAnalyser({ sampleRate: sr, tuning: opts.tuning, capo: opts.capo, toMs });
    const onBlock = (samples: Float32Array, frame: number) => {
      if (tornDown) return;
      measure();
      for (const e of analyser.push(samples, frame)) opts.onEvent(e);
    };

    const source = ac.createMediaStreamSource(stream);
    nodes.push(source);
    const sink = ac.createGain();
    nodes.push(sink);
    sink.gain.value = 0; // the tap must be pulled by the graph, but the mic is never played back
    sink.connect(ac.destination);
    let tap: AudioNode;
    if (ac.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      blobUrl = URL.createObjectURL(new Blob([TAP_SOURCE], { type: 'text/javascript' }));
      await ac.audioWorklet.addModule(blobUrl);
      const node = new AudioWorkletNode(ac, 'csm-mic-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (ev: MessageEvent<{ frame: number; samples: Float32Array }>) => onBlock(ev.data.samples, ev.data.frame);
      tap = node;
    } else {
      const node = ac.createScriptProcessor(TAP_BLOCK, 1, 1);
      node.onaudioprocess = (ev) => {
        // The input block ends where its output block starts.
        const frame = Math.round(ev.playbackTime * sr) - TAP_BLOCK;
        onBlock(new Float32Array(ev.inputBuffer.getChannelData(0)), frame);
      };
      tap = node;
    }
    nodes.push(tap);
    source.connect(tap).connect(sink);
    measure();

    return {
      ctx: ac,
      current: () => analyser.current(),
      setRange(tuning, capo) {
        analyser = createMicAnalyser({ sampleRate: sr, tuning, capo, toMs });
      },
      flush: (atMs) => analyser.flush(atMs),
      stop: teardown,
    };
  } catch (e) {
    teardown();
    throw new Error(micErrorSentence(e));
  }
}
