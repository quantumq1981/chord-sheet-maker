import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('the suite look (docs/FAMILY-DESIGN.md §2)', () => {
  it('family-brand.css is the file FAMILY-DESIGN.md pins', () => {
    const sha = createHash('sha256').update(read('src/family-brand.css')).digest('hex');
    expect(read('docs/FAMILY-DESIGN.md')).toContain(sha);
  });
  it('the page is on the Paper surface and loads it before the app styles', () => {
    expect(read('index.html')).toMatch(/<html[^>]*class="bmp-paper"/);
    expect(read('src/main.tsx')).toMatch(/family-brand\.css';\s*import '\.\/styles\.css'/);
    expect(read('src/shell/PlacesNav.tsx')).toContain('places-nav bmp-nav');
  });
  it('the old oranges are gone, and no fill carries white text', () => {
    const css = read('src/styles.css');
    expect(css).not.toMatch(/b8350f|93290b|ff6b35/i);
    expect(css).not.toMatch(/background: var\(--fill\);[^}]*color: (#fff|var\(--text-inverse\))/);
  });
});
