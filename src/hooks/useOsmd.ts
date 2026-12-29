// useOsmd.ts
//
// Encapsulates the OpenSheetMusicDisplay (OSMD) notation lifecycle that used to
// live inline in App.tsx:
//   • loading the library and creating the OSMD instance bound to a container <div>,
//     the first time there is a score to draw (it is 1 MB, so not at startup),
//   • (re)rendering whenever the loaded MusicXML, zoom, diagnostics, or
//     rehearsal-mark set change,
//   • repositioning rehearsal marks after each render,
//   • zoom state plus the fit-to-width / step-zoom controls.
//
// The container exists only while the Notation view is on screen, so an instance lives as
// long as its container: coming back from Tab or a chord chart makes a new one. (It used to
// be made once at startup, and notation came back blank.) Nothing is drawn while another
// place covers the chart: the container is 0 wide then, and rotating the phone there used
// to redraw the score at that width.
//
// The hook returns its refs/state/handlers so the rest of App.tsx can keep referencing them
// under the same names (refs are shared, so the existing scattered load/reset sites
// that poke xmlLoadedRef / didAutoFitRef / the setters continue to work).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { loadOsmd } from '../shell/lazyLibs';
import { getRenderedSvgs } from '../utils/svgRaster';
import { repositionRehearsalMarksBetweenSystems } from '../utils/rehearsalMarkLayout';

export interface UseOsmdArgs {
  /** Current (possibly transposed) MusicXML fed to OSMD. */
  loadedXmlText: string;
  /** Only the validity flags are needed to gate rendering. */
  diagnostics: { isValidXml: boolean; isMusicXml: boolean } | null;
  /** Rehearsal-mark labels to reposition after each render. */
  rehearsalTexts: Set<string>;
  /** The Notation view is on screen: its container is mounted and has a width. */
  visible: boolean;
}

export function useOsmd({ loadedXmlText, diagnostics, rehearsalTexts, visible }: UseOsmdArgs) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null);
  const didAutoFitRef = useRef(false);
  const xmlLoadedRef = useRef('');

  const [zoom, setZoom] = useState(1);
  const [renderError, setRenderError] = useState('');
  const [renderedPageCount, setRenderedPageCount] = useState(0);

  // ── Notation controls ──
  const adjustZoom = useCallback((delta: number) => {
    setZoom((prev) => Math.max(0.4, Math.min(2.5, Number((prev + delta).toFixed(2)))));
  }, []);

  const fitWidth = useCallback(() => {
    const container = containerRef.current;
    const osmd = osmdRef.current;
    if (!container || !osmd) return;
    const firstPage = container.querySelector('.osmd-page') as HTMLElement | null;
    const containerWidth = container.clientWidth;
    if (firstPage && firstPage.offsetWidth > 0) {
      const ratio = containerWidth / firstPage.offsetWidth;
      const target = osmd.Zoom * ratio;
      setZoom(Math.max(0.4, Math.min(2.5, Number(target.toFixed(2)))));
      return;
    }
    setZoom(containerWidth < 600 ? 0.6 : containerWidth < 900 ? 0.8 : 1.0);
  }, []);

  /** The container the current instance draws into; null when there is no instance. */
  const instanceHostRef = useRef<HTMLDivElement | null>(null);
  /** The width and zoom of what is on screen, to skip redrawing it unchanged. */
  const drawnRef = useRef<{ width: number; zoom: number } | null>(null);
  const dropInstance = useCallback(() => {
    // OSMD never removes its window resize listener; switched off, it does nothing.
    if (osmdRef.current) osmdRef.current.AutoResizeEnabled = false;
    osmdRef.current = null;
    instanceHostRef.current = null;
    drawnRef.current = null;
    xmlLoadedRef.current = '';
  }, []);
  useEffect(() => dropInstance, [dropInstance]);

  // ── OSMD render on XML / zoom change, and when the view comes back at another width ──
  const wasVisibleRef = useRef(false);
  useEffect(() => {
    let superseded = false;
    const cameIntoView = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    const render = async () => {
      if (instanceHostRef.current && instanceHostRef.current !== containerRef.current) dropInstance();
      if (osmdRef.current) osmdRef.current.AutoResizeEnabled = visible;
      if (!visible || !containerRef.current || !loadedXmlText) return;
      const drawn = drawnRef.current;
      if (cameIntoView && drawn && xmlLoadedRef.current === loadedXmlText
        && drawn.zoom === zoom && drawn.width === containerRef.current.clientWidth) return;
      if (!diagnostics?.isValidXml || !diagnostics.isMusicXml) {
        if (containerRef.current) containerRef.current.innerHTML = '';
        xmlLoadedRef.current = '';
        setRenderedPageCount(0);
        return;
      }
      try {
        setRenderError('');
        if (!osmdRef.current) {
          const { OpenSheetMusicDisplay: Osmd } = await loadOsmd();
          // The view, the score or the zoom changed while it downloaded: that change draws.
          if (superseded || !containerRef.current) return;
          instanceHostRef.current = containerRef.current;
          const made = new Osmd(containerRef.current, { autoResize: true, drawingParameters: 'default' });
          // A resize just before the chart is covered still fires OSMD's timer afterwards,
          // and at width 0 it would replace the score with an empty one.
          const draw = made.render.bind(made);
          made.render = () => { if (containerRef.current?.clientWidth) draw(); };
          osmdRef.current = made;
        }
        const osmd = osmdRef.current;
        if (xmlLoadedRef.current !== loadedXmlText) {
          await osmd.load(loadedXmlText);
          if (superseded) return; // the newer run loads and draws for itself
          xmlLoadedRef.current = loadedXmlText;
        }
        osmd.Zoom = zoom;
        osmd.render();
        drawnRef.current = { width: containerRef.current?.clientWidth ?? 0, zoom };
        // Move rehearsal-mark boxes (section labels) into the vertical gap between
        // the preceding system and the system they head, centred in that whitespace.
        if (containerRef.current) {
          repositionRehearsalMarksBetweenSystems(containerRef.current, osmd, rehearsalTexts);
        }
        setRenderedPageCount(getRenderedSvgs(containerRef.current).length);
        if (!didAutoFitRef.current) {
          didAutoFitRef.current = true;
          requestAnimationFrame(fitWidth);
        }
      } catch (error) {
        if (superseded) return;
        const message = error instanceof Error ? error.message : String(error);
        setRenderError(message);
        xmlLoadedRef.current = '';
        setRenderedPageCount(0);
      }
    };
    void render();
    return () => { superseded = true; };
  }, [loadedXmlText, zoom, diagnostics, rehearsalTexts, fitWidth, visible, dropInstance]);

  return {
    containerRef,
    osmdRef,
    didAutoFitRef,
    xmlLoadedRef,
    zoom,
    setZoom,
    adjustZoom,
    fitWidth,
    renderError,
    setRenderError,
    renderedPageCount,
    setRenderedPageCount,
  };
}
