// bend.ts — bend curves (pure): presets, the shape GP7 can hold, labels.
//
// The model keeps a bend exactly as read or set (kind + points, `at` 0–60 across
// the note, `q` in quarter tones). AlphaTex writes that exactly (`be kind (at q …)`).
// GP7 cannot: a GPIF bend is origin, two middle offsets sharing ONE value, and a
// destination, and AlphaTab's exporter writes nothing at all for a curve of more than
// 4 points. gpBendPoints() turns any curve into the nearest one GP7 holds, so the GP
// bytes (the Write view, Done, Share → .gp) keep every bend instead of losing it.

import { BEND_KINDS, type Bend, type BendKind, type BendPoint } from './model';

/** AlphaTab's BendType enum value → the model's kind (1 = custom … 8 = prebendrelease). */
export function bendKindFromAlphaTab(type: number): BendKind {
  return BEND_KINDS[type - 1] ?? 'custom';
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** A point as the model stores it: two decimals (GP7 reads 14.4 back as 14.400000000000002). */
export function bendPoint(at: number, q: number): BendPoint {
  return { at: round2(at), q: round2(q) };
}

const same = (a: BendPoint, b: BendPoint) => a.q === b.q;

/** GP7 holds ≤ 3 points, or 4 whose two middle points share one value. */
function fitsGp(p: BendPoint[]): boolean {
  return p.length <= 3 || (p.length === 4 && same(p[1], p[2]));
}

/**
 * The nearest curve GP7 can hold. Steps, each only when the curve doesn't fit yet:
 *  1. points inside a flat run go (the run's two ends say the same);
 *  2. a flat tail ends at its first point (the note just holds there);
 *  3. origin → the farthest point from it (and the end of a flat run there) → destination.
 * The result keeps the origin, the largest bend and where it ends.
 */
export function gpBendPoints(points: readonly BendPoint[]): BendPoint[] {
  if (points.length < 2) return points.map((p) => ({ ...p }));
  if (fitsGp([...points])) return points.map((p) => ({ ...p }));
  let p = points.filter((pt, i, a) => i === 0 || i === a.length - 1 || !(same(a[i - 1], pt) && same(pt, a[i + 1])));
  if (fitsGp(p)) return p.map((x) => ({ ...x }));
  while (p.length > 2 && same(p[p.length - 1], p[p.length - 2])) p = p.slice(0, -1);
  if (fitsGp(p)) return p.map((x) => ({ ...x }));
  const o = p[0];
  const d = p[p.length - 1];
  let k = 1;
  for (let i = 2; i < p.length - 1; i++) if (Math.abs(p[i].q - o.q) > Math.abs(p[k].q - o.q)) k = i;
  let j = k;
  while (j + 1 < p.length - 1 && same(p[j + 1], p[k])) j++;
  return (j > k ? [o, p[k], p[j], d] : [o, p[k], d]).map((x) => ({ ...x }));
}

export type BendPresetId = 'half' | 'full' | 'oneHalf' | 'bendRelease' | 'prebend' | 'prebendRelease';

export interface BendPreset {
  id: BendPresetId;
  label: string;
  bend: Bend;
}

/**
 * The bends Write offers. Each is a curve GP7 holds exactly (bend.test checks the
 * round trip), so what is typed is what Done and Share → .gp keep. A plain release
 * is left out: GP7 reads it back as a pre-bend and release.
 */
export const BEND_PRESETS: readonly BendPreset[] = [
  { id: 'half', label: 'Bend ½', bend: { kind: 'bend', points: [bendPoint(0, 0), bendPoint(60, 2)] } },
  { id: 'full', label: 'Bend full', bend: { kind: 'bend', points: [bendPoint(0, 0), bendPoint(60, 4)] } },
  { id: 'oneHalf', label: 'Bend 1½', bend: { kind: 'bend', points: [bendPoint(0, 0), bendPoint(60, 6)] } },
  { id: 'bendRelease', label: 'Bend and release', bend: { kind: 'bendrelease', points: [bendPoint(0, 0), bendPoint(20, 4), bendPoint(40, 4), bendPoint(60, 0)] } },
  { id: 'prebend', label: 'Pre-bend', bend: { kind: 'prebend', points: [bendPoint(0, 4), bendPoint(60, 4)] } },
  { id: 'prebendRelease', label: 'Pre-bend and release', bend: { kind: 'prebendrelease', points: [bendPoint(0, 4), bendPoint(60, 0)] } },
];

export function sameBend(a: Bend | undefined, b: Bend | undefined): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.points.length === b.points.length
    && a.points.every((p, i) => p.at === b.points[i].at && p.q === b.points[i].q);
}

/** The preset a bend is, or null for a file's own curve. */
export function presetOf(b: Bend | undefined): BendPresetId | null {
  return BEND_PRESETS.find((p) => sameBend(p.bend, b))?.id ?? null;
}

/** "½", "full", "1½", "2" — the size of a bend in steps (4 quarter tones = full). */
export function stepsLabel(q: number): string {
  const whole = Math.floor(q / 4);
  const rest = q - whole * 4;
  const frac = rest === 0 ? '' : rest === 2 ? '½' : rest === 1 ? '¼' : rest === 3 ? '¾' : `+${rest}q`;
  if (whole === 0) return frac || '0';
  if (whole === 1 && !frac) return 'full';
  return `${whole}${frac}`;
}

/** Short words for the cursor line: "bend full", "bend and release ½", "bend (curve)". */
export function bendLabel(b: Bend): string {
  const preset = BEND_PRESETS.find((p) => sameBend(p.bend, b));
  if (preset) return preset.label.toLowerCase();
  const peak = Math.max(...b.points.map((p) => p.q));
  return `bend ${stepsLabel(peak)} (${b.kind === 'custom' ? 'curve' : b.kind})`;
}
