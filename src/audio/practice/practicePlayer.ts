// practicePlayer.ts — plays a recording for practice: it tells the worker what to render, passes the finished samples
// to the audio thread, and knows what is being heard. No signal processing and no React; the worker and the node
// are passed in (createPracticePlayer.ts makes the real ones).
//
// Every change of speed, pitch or loop starts a new stream a moment ahead of what is playing, and the audio
// thread crosses over to it. The samples wait up to AHEAD_SECONDS in the audio thread's queue, so a busy page or
// a slow phone can't make the sound break up.

import type { QueueCommand, QueueEvent } from './playQueue';
import { passRate, Timeline, type Place, type StreamSpec, type Trainer } from './timeline';
import type { RenderReply, RenderRequest } from './workerProtocol';

export interface PlayerSettings {
  rate: number;
  semitones: number;
  /** Seconds. */
  loop: { start: number; end: number } | null;
  /** Silence between repeats, seconds. */
  rest: number;
  trainer: Trainer | null;
}

export interface PlayerEvents {
  /** The recording played to its end. */
  onEnded: () => void;
  onFailed: (message: string) => void;
}

export interface PlayerWorker {
  postMessage(message: RenderRequest, transfer?: Transferable[]): void;
  onmessage: ((e: { data: RenderReply }) => void) | null;
  terminate(): void;
}

export interface PlayerNode {
  port: { postMessage(message: QueueCommand, transfer?: Transferable[]): void; onmessage: ((e: { data: QueueEvent }) => void) | null };
  disconnect(): void;
}

export interface PlayerClock {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly outputLatency?: number;
  readonly baseLatency?: number;
}

/** The first samples of a stream: short, so that a tap is heard at once. */
const FIRST_SECONDS = 0.15;
const CHUNK_SECONDS = 0.25;
const AHEAD_SECONDS = 3;
/** A change takes over this far ahead of what is playing: time to render its first samples. */
const CHANGE_SECONDS = 0.08;
/** Wireless speakers report up to about two seconds; anything else is a browser's mistake. */
const MAX_LATENCY_SECONDS = 3;

interface Stream {
  spec: StreamSpec;
  timeline: Timeline;
  /** Starts where it was told to, not where the stream before it was. */
  jump: boolean;
  sent: number;
  played: number;
  asking: boolean;
  last: boolean;
}

const sameTrainer = (a: Trainer | null, b: Trainer | null): boolean => (
  a === b || (a !== null && b !== null && a.to === b.to && a.step === b.step && a.every === b.every));

const isDirect = (s: PlayerSettings): boolean => s.rate === 1 && s.semitones === 0 && s.trainer === null;

export class PracticePlayer {
  private settings: PlayerSettings = { rate: 1, semitones: 0, loop: null, rest: 0, trainer: null };
  private nextId = 1;
  /** Being rendered: the one playing, or the one about to take over. */
  private newest: Stream | null = null;
  /** Being played, and when: at context time `time` it had played `frame` samples. */
  private live: { stream: Stream; frame: number; time: number; running: boolean; direct: boolean } | null = null;
  /** The settings changed while the newest stream's first samples were still being rendered: go again after them. */
  private again: { restartCount: boolean } | null = null;
  /** Repeats played, kept over a pause. */
  private pass = 0;
  /** Times the audio thread ran out of samples: 0 unless something is badly wrong. */
  dryRuns = 0;

  constructor(
    private readonly clock: PlayerClock, private readonly sourceLength: number,
    private readonly worker: PlayerWorker, private readonly node: PlayerNode, private readonly events: PlayerEvents,
  ) {
    worker.onmessage = (e) => this.fromWorker(e.data);
    node.port.onmessage = (e) => this.fromNode(e.data);
  }

  get isPlaying(): boolean { return this.newest !== null; }

  /** From `seconds` into the recording. */
  play(seconds: number): void {
    this.launch(this.samples(seconds), this.pass, null);
  }

  /** Fades out; returns what was being heard. */
  pause(): Place & { seconds: number } {
    const place = this.place();
    this.pass = place.pass;
    this.newest = null;
    this.live = null;
    this.again = null;
    this.node.port.postMessage({ type: 'stop' });
    return place;
  }

  /** Like pause, and the repeats count from 0 again. */
  stop(): void {
    this.pause();
    this.pass = 0;
  }

  seek(seconds: number): void {
    if (this.isPlaying) this.launch(this.samples(seconds), this.place().pass, null);
  }

  update(settings: PlayerSettings): void {
    const old = this.settings;
    this.settings = settings;
    const sameCourse = old.rate === settings.rate && sameTrainer(old.trainer, settings.trainer)
      && old.loop?.start === settings.loop?.start && old.loop?.end === settings.loop?.end;
    if (!sameCourse) this.pass = 0;
    const sameSound = sameCourse && old.semitones === settings.semitones && old.rest === settings.rest;
    if (!this.newest || sameSound) return;
    if (this.newest.sent === 0) this.again = { restartCount: !sameCourse || this.again?.restartCount === true };
    else this.relaunch(!sameCourse);
  }

  /** What is heard now. */
  place(): Place & { seconds: number } {
    const { live, newest } = this;
    const { sampleRate } = this.clock;
    if (!newest || (newest.jump && live?.stream !== newest) || !live) {
      const source = newest?.timeline.placeAt(0).source ?? 0;
      return { source, seconds: source / sampleRate, pass: newest?.spec.pass ?? this.pass, rate: this.settings.rate, resting: false, ended: false };
    }
    const latency = Math.min(MAX_LATENCY_SECONDS, this.clock.outputLatency || this.clock.baseLatency || 0);
    const place = live.stream.timeline.placeAt(this.frameNow() - latency * sampleRate);
    return { ...place, seconds: place.source / sampleRate };
  }

  dispose(): void {
    this.newest = null;
    this.live = null;
    this.worker.onmessage = null;
    this.node.port.onmessage = null;
    this.worker.terminate();
    this.node.disconnect();
  }

  private samples(seconds: number): number { return Math.round(seconds * this.clock.sampleRate); }

  /** Samples of the live stream the audio thread has taken by now. */
  private frameNow(): number {
    const { frame, time, running } = this.live!;
    return running ? frame + Math.max(0, this.clock.currentTime - time) * this.clock.sampleRate : frame;
  }

  /** Go on from what is playing with the current settings. */
  private relaunch(restartCount: boolean): void {
    const { newest, live } = this;
    if (!newest) return;
    if (!live || (newest.jump && live.stream !== newest)) {
      this.launch(newest.spec.start, restartCount ? 0 : newest.spec.pass, null);
      return;
    }
    const frame = Math.round(this.frameNow()) + this.samples(CHANGE_SECONDS);
    const place = live.stream.timeline.placeAt(frame);
    if (place.ended) return; // too late to matter: the last moment plays out
    const pass = newest === live.stream ? place.pass : newest.spec.pass;
    // How fast the new stream gets through its samples, for what the old one plays if the worker is late.
    const pace = place.rate / passRate(this.settings.rate, this.settings.trainer, restartCount ? 0 : pass);
    this.launch(place.source, restartCount ? 0 : pass, { id: live.stream.spec.id, frame, pace });
  }

  private launch(start: number, pass: number, after: { id: number; frame: number; pace: number } | null): void {
    const { settings } = this;
    const loop = settings.loop && { start: this.samples(settings.loop.start), end: Math.min(this.samples(settings.loop.end), this.sourceLength) };
    const spec: StreamSpec = {
      id: this.nextId++, start: Math.round(start), rate: settings.rate, semitones: settings.semitones,
      loop: loop && loop.end > loop.start ? loop : null, rest: this.samples(settings.rest), trainer: settings.trainer, pass,
    };
    this.again = null;
    this.newest = { spec, timeline: new Timeline(spec, this.sourceLength), jump: after === null, sent: 0, played: 0, asking: true, last: false };
    const alike = after !== null && this.live !== null && this.live.direct && isDirect(settings);
    this.node.port.postMessage({ type: 'stream', id: spec.id, after, alike });
    this.worker.postMessage({ type: 'start', spec, frames: this.samples(FIRST_SECONDS) });
  }

  private topUp(): void {
    const s = this.newest;
    if (!s || s.asking || s.last || s.sent - s.played >= this.samples(AHEAD_SECONDS)) return;
    s.asking = true;
    this.worker.postMessage({ type: 'more', id: s.spec.id, frames: this.samples(CHUNK_SECONDS) });
  }

  private fromWorker(reply: RenderReply): void {
    if (reply.type === 'failed') { this.events.onFailed(reply.message); return; }
    const s = this.newest;
    if (reply.type !== 'samples' || s?.spec.id !== reply.id) return;
    const count = reply.channels[0].length;
    this.node.port.postMessage(
      { type: 'samples', id: reply.id, channels: reply.channels, last: reply.last },
      reply.channels.map((c) => c.buffer as ArrayBuffer),
    );
    s.sent += count;
    s.asking = false;
    s.last = reply.last;
    if (this.again) this.relaunch(this.again.restartCount);
    else this.topUp();
  }

  private fromNode(event: QueueEvent): void {
    const s = this.newest;
    if (event.type === 'at') {
      if (s?.spec.id === event.id) {
        s.played = event.frame;
        this.live = { stream: s, frame: event.frame, time: event.time, running: true, direct: s.spec.rate === 1 && s.spec.semitones === 0 && !s.spec.trainer };
      } else if (this.live?.stream.spec.id === event.id) {
        this.live = { ...this.live, frame: event.frame, time: event.time, running: true };
      }
      this.topUp();
    } else if (event.type === 'dry') {
      this.dryRuns++;
      if (this.live?.stream.spec.id === event.id) this.live = { ...this.live, frame: this.live.stream.sent, running: false };
    } else if (s?.spec.id === event.id) {
      this.newest = null;
      this.live = null;
      this.pass = 0;
      this.events.onEnded();
    }
  }
}
