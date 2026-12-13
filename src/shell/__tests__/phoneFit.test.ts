// Phone fixes from the 2026-12-12 iPhone run (Limrun, iOS 26 Safari): guard the CSS and the place scroll
// so they can't quietly come back. Rendering itself was checked in Chromium at 390 px (iPhone 13 profile).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const rule = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  expect(i, `${sel} rule`).toBeGreaterThan(-1);
  return css.slice(i, css.indexOf('}', i));
};

describe('phone fit', () => {
  it('toasts use the screen width, not half of it', () => {
    // fixed + left: 50% shrink-to-fits into half the screen: the toast wrapped at ~110 px of text.
    expect(rule('.status-line')).toMatch(/width:\s*max-content/);
  });
  it('a pull at the top does not reload the app', () => {
    expect(css).toMatch(/html,\s*body\s*\{\s*overscroll-behavior-y:\s*none/);
  });
  it('primary buttons get the 44 px touch target too', () => {
    const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));
    expect(coarse.slice(0, coarse.indexOf('}'))).toMatch(/\.btn-primary/);
  });
  it('the set bar stays on screen while the chart scrolls', () => {
    // AlphaTab scrolls the page to its cursor after a score loads; the bar must not go with it.
    expect(rule('.set-bar')).toMatch(/position:\s*sticky/);
  });
  it('a place opens where it was left, a new one (or Chart after a new file) at its top', () => {
    expect(app).toMatch(/shownPlaceRef\.current = place;\s*window\.scrollTo\(0, placeScrollRef\.current\[place\] \?\? 0\)/);
    expect(app).toMatch(/useLayoutEffect\(\(\) => \{ delete placeScrollRef\.current\.chart; \}, \[loadedFilename\]\);/);
  });
});
