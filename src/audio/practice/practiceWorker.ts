// practiceWorker.ts — renders the practice player's sound off the page (practiceRenderer.ts does the work).

import { PracticeRenderer } from './practiceRenderer';
import type { RenderReply, RenderRequest } from './workerProtocol';

// TypeScript's DOM library types `self` as a window.
const scope = self as unknown as {
  postMessage(message: RenderReply, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<RenderRequest>) => void) | null;
};

const renderer = new PracticeRenderer((message, transfer) => scope.postMessage(message, transfer));
// One request at a time, in order: a start waits for the engine, and what follows it waits too.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  queue = queue.then(() => renderer.handle(e.data)).catch((error: unknown) => {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? error.message : String(error) }, []);
  });
};
