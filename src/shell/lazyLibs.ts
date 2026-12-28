// lazyLibs.ts — the big libraries, loaded the first time something needs them.
//
// The Open screen used to wait for all of them (OSMD, AlphaTab, VexFlow 5, jsPDF: ~1.6 MB
// compressed). Nothing here may be imported statically from App.tsx's import graph;
// src/__tests__/startupGraph.test.ts walks that graph and fails when a big library is back in it.

/** A part of the app that could not be downloaded (offline, or replaced by a newer release). */
export class PartLoadError extends Error {
  constructor(what: string, readonly reason: unknown) {
    super(`Couldn't load ${what}. Check your connection, then reload the page.`);
    this.name = 'PartLoadError';
  }
}

/**
 * Load once and share the promise. A failure isn't kept, so the next try really tries again,
 * and it reaches the user as a sentence instead of "Failed to fetch dynamically imported module".
 */
export function loadOnce<T>(load: () => Promise<T>, what: string): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load().catch((e: unknown) => {
      pending = null;
      throw new PartLoadError(what, e);
    });
    return pending;
  };
}

/** AlphaTab without a view: read a score, make MIDI / Guitar Pro / AlphaTex, go to and from Write. */
export const loadScoreIo = loadOnce(() => import('../services/scoreIo'), 'the score tools');

/** OpenSheetMusicDisplay, for the Notation view. */
export const loadOsmd = loadOnce(() => import('opensheetmusicdisplay'), 'the notation view');

/** Page assembly for the PDF exports. */
export const loadPdfTools = loadOnce(() => import('../services/exportService'), 'the PDF tools');

/** What turning a chord chart into a PDF needs: a picture of it, and pages to put it on. */
export const loadChartPdfTools = loadOnce(
  async () => {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
    return { html2canvas, jsPDF };
  },
  'the PDF tools',
);
