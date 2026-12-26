// Waveform.tsx — the recording drawn, with its loop. Tap to go there, drag across to loop a passage, drag A or B to
// move it (or focus it, or the playhead, and use the arrow keys). The arithmetic is audio/practiceTransport.ts.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatPrecise, formatTime, moveLoopPoint, waveformColumns, type LoopPoints, type LoopRegion } from '../audio/practiceTransport';

/** Less than this is a tap, not a drag. */
const DRAG_PIXELS = 8;
/** Arrow keys (with Shift): for a loop point, and for the position. */
const POINT_STEPS = [0.02, 0.2];
const SEEK_STEPS = [1, 5];

type Props = {
  peaks: Float32Array;
  duration: number;
  view: LoopRegion;
  currentTime: number;
  loop: LoopPoints;
  onSeek: (seconds: number) => void;
  onMove: (which: 'start' | 'end', seconds: number) => void;
  onPassage: (from: number, to: number) => void;
};

type Drag = { what: 'start' | 'end' | 'passage'; from: number; to: number; x: number; moved: boolean };

export default function Waveform({ peaks, duration, view, currentTime, loop, onSeek, onMove, onPassage }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const span = view.end - view.start;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => setWidth(box.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || width === 0) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.fillStyle = getComputedStyle(canvas).color;
    const middle = canvas.height / 2;
    waveformColumns(peaks, duration, { start: view.start, end: view.end }, canvas.width).forEach(({ low, high }, x) => {
      const top = middle - high * middle;
      ctx.fillRect(x, top, 1, Math.max(scale, (high - low) * middle));
    });
  }, [peaks, duration, view.start, view.end, width]);

  const timeAt = (clientX: number): number => {
    const box = boxRef.current!.getBoundingClientRect();
    return Math.min(view.end, Math.max(view.start, view.start + ((clientX - box.left) / box.width) * span));
  };
  const percent = (seconds: number) => `${(((seconds - view.start) / span) * 100).toFixed(3)}%`;
  const inView = (seconds: number) => seconds >= view.start && seconds <= view.end;

  const begin = (what: Drag['what']) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = timeAt(e.clientX);
    setDrag({ what, from: at, to: at, x: e.clientX, moved: false });
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return;
    e.stopPropagation();
    setDrag({ ...drag, to: timeAt(e.clientX), moved: drag.moved || Math.abs(e.clientX - drag.x) >= DRAG_PIXELS });
  };
  const finish = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return;
    e.stopPropagation();
    setDrag(null);
    if (drag.what !== 'passage') { if (drag.moved) onMove(drag.what, drag.to); }
    else if (drag.moved) onPassage(drag.from, drag.to);
    else onSeek(drag.to);
  };
  // The page took the touch over (a vertical scroll): nothing was meant.
  const cancel = () => setDrag(null);

  const arrows = (at: number, [step, bigStep]: number[], go: (seconds: number) => void) => (e: KeyboardEvent) => {
    const by = e.shiftKey ? bigStep : step;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') go(at - by);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') go(at + by);
    else return;
    e.preventDefault();
  };

  // What the drag would do, shown while it lasts.
  let shown = loop;
  if (drag?.moved) {
    if (drag.what === 'passage') shown = { enabled: true, start: Math.min(drag.from, drag.to), end: Math.max(drag.from, drag.to) };
    else shown = moveLoopPoint(loop, drag.what, drag.to, duration);
  }
  const from = shown.start === null ? null : Math.max(view.start, shown.start);
  const until = shown.end === null ? null : Math.min(view.end, shown.end);

  return (
    <div ref={boxRef} className="waveform" onPointerDown={begin('passage')} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}>
      <canvas ref={canvasRef} aria-hidden="true" />
      {from !== null && until !== null && until > from && (
        <div className={`waveform__loop${shown.enabled ? '' : ' waveform__loop--off'}`}
          style={{ left: percent(from), width: `${(((until - from) / span) * 100).toFixed(3)}%` }} />
      )}
      <div role="slider" tabIndex={0} aria-label="Position" className="waveform__playhead" hidden={!inView(currentTime)}
        aria-valuemin={0} aria-valuemax={duration} aria-valuenow={currentTime} aria-valuetext={formatTime(currentTime)}
        style={{ left: percent(currentTime) }} onKeyDown={arrows(currentTime, SEEK_STEPS, onSeek)} />
      {(['start', 'end'] as const).map((which) => {
        const at = shown[which];
        if (at === null || !inView(at)) return null;
        const name = which === 'start' ? 'A' : 'B';
        return (
          <div key={which} role="slider" tabIndex={0} aria-label={`Loop ${which} (${name})`} className={`waveform__handle waveform__handle--${which}`}
            aria-valuemin={0} aria-valuemax={duration} aria-valuenow={at} aria-valuetext={formatPrecise(at)}
            style={{ left: percent(at) }} onKeyDown={arrows(at, POINT_STEPS, (to) => onMove(which, to))}
            onPointerDown={begin(which)} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}>
            <span>{name}</span>
          </div>
        );
      })}
    </div>
  );
}
