// midiInput.ts — Web MIDI step entry input (Phase W3).
//
// The pure part (`createChordCollector`, `readMidiMessage`) turns note-on/off messages
// into chords: keys pressed together form one chord, which is committed when the last
// of them is released — the usual step-entry gesture (play a chord, let go, next).
// A key pressed after the first one is still part of the chord while any key is held.
// The browser part (`connectMidiInput`) is a thin wrapper over navigator.requestMIDIAccess:
// Chrome, Edge and Firefox have it; Safari (iPhone, iPad, Mac) does not, so there the
// keypad stays the way in.

export type MidiMessage =
  | { kind: 'on'; midi: number; velocity: number; channel: number }
  | { kind: 'off'; midi: number; channel: number }
  | { kind: 'other' };

/** One MIDI message (status byte first). Note-on with velocity 0 is a note-off. */
export function readMidiMessage(data: ArrayLike<number>): MidiMessage {
  const st = data[0] ?? 0;
  const kind = st & 0xf0;
  const channel = st & 0x0f;
  const midi = data[1] ?? 0;
  const velocity = data[2] ?? 0;
  if (kind === 0x90 && velocity > 0) return { kind: 'on', midi, velocity, channel };
  if (kind === 0x80 || kind === 0x90) return { kind: 'off', midi, channel };
  return { kind: 'other' };
}

export interface ChordCollector {
  /** Feed one message; returns the chord (sorted MIDI) when the last held key goes up. */
  push(msg: MidiMessage): number[] | null;
  /** Keys held right now. */
  held(): number[];
  reset(): void;
}

export function createChordCollector(opts: { ignoreDrums?: boolean } = {}): ChordCollector {
  const down = new Set<number>();
  const chord = new Set<number>();
  return {
    push(msg) {
      if (msg.kind === 'other') return null;
      if (opts.ignoreDrums !== false && msg.channel === 9) return null;
      if (msg.kind === 'on') {
        down.add(msg.midi);
        chord.add(msg.midi);
        return null;
      }
      if (!down.has(msg.midi)) return null;
      down.delete(msg.midi);
      if (down.size > 0 || chord.size === 0) return null;
      const out = [...chord].sort((a, b) => a - b);
      chord.clear();
      return out;
    },
    held: () => [...down].sort((a, b) => a - b),
    reset() { down.clear(); chord.clear(); },
  };
}

// ─── browser glue ─────────────────────────────────────────────────────────

/** Whether this browser offers Web MIDI at all (Safari does not). */
export function hasWebMidi(nav: unknown = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  return typeof (nav as { requestMIDIAccess?: unknown } | undefined)?.requestMIDIAccess === 'function';
}

interface MidiInputLike {
  name?: string | null;
  state?: string;
  onmidimessage: ((e: { data: Uint8Array | null; timeStamp?: number }) => void) | null;
}
interface MidiAccessLike {
  inputs: { forEach(cb: (input: MidiInputLike) => void): void };
  onstatechange: (() => void) | null;
}

export interface MidiConnection {
  /** Names of the connected inputs. */
  inputs(): string[];
  /** Forget the chord being played: keys still held write nothing when they go up. */
  resetChord(): void;
  disconnect(): void;
}

/**
 * Ask for MIDI access and listen to every input (plugged in later too).
 * `onChord` gets each chord when its keys are released; `onHeld` the keys held as they
 * change; `onDevices` the input names when a device comes or goes.
 */
export async function connectMidiInput(handlers: {
  onChord: (midis: number[]) => void;
  /** Every key down/up with its time (ms, performance.now()'s clock) — for a live take. */
  onNote?: (e: { kind: 'on' | 'off'; midi: number; time: number }) => void;
  onHeld?: (midis: number[]) => void;
  onDevices?: (names: string[]) => void;
}, nav: unknown = typeof navigator === 'undefined' ? undefined : navigator): Promise<MidiConnection> {
  if (!hasWebMidi(nav)) throw new Error('This browser has no Web MIDI. Use Chrome, Edge or Firefox on a computer; on iPhone and iPad use the keypad.');
  const access = (await (nav as { requestMIDIAccess: (o?: unknown) => Promise<MidiAccessLike> }).requestMIDIAccess({ sysex: false })) as MidiAccessLike;
  const collector = createChordCollector();
  const listen = (e: { data: Uint8Array | null; timeStamp?: number }) => {
    if (!e.data) return;
    const msg = readMidiMessage(e.data);
    if (msg.kind !== 'other' && msg.channel !== 9) {
      // Web MIDI stamps each message on performance.now()'s clock; fall back to now.
      const time = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      handlers.onNote?.({ kind: msg.kind, midi: msg.midi, time });
    }
    const chord = collector.push(msg);
    if (msg.kind !== 'other') handlers.onHeld?.(collector.held());
    if (chord) handlers.onChord(chord);
  };
  const names = () => {
    const out: string[] = [];
    access.inputs.forEach((i) => { if (i.state !== 'disconnected') out.push(i.name || 'MIDI input'); });
    return out;
  };
  const attach = () => access.inputs.forEach((i) => { i.onmidimessage = listen; });
  attach();
  access.onstatechange = () => { attach(); handlers.onDevices?.(names()); };
  handlers.onDevices?.(names());
  return {
    inputs: names,
    resetChord: () => collector.reset(),
    disconnect() {
      access.onstatechange = null;
      access.inputs.forEach((i) => { i.onmidimessage = null; });
      collector.reset();
    },
  };
}
