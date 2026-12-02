import { describe, expect, it } from 'vitest';
import { ICON_PATHS } from '../icons';

describe('family icon set', () => {
  it('has the FAMILY-DESIGN core set plus write', () => {
    for (const name of ['open', 'chart', 'listen', 'perform', 'library', 'share', 'settings', 'tuner', 'play', 'loop', 'close', 'tools', 'write']) {
      expect(ICON_PATHS[name as keyof typeof ICON_PATHS], name).toBeTruthy();
    }
  });
  it('is path data only, inside the 24 px box', () => {
    for (const [name, d] of Object.entries(ICON_PATHS)) {
      expect(d, name).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9 .,-]+$/);
      const nums = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
      expect(nums.every((n) => n >= -24 && n <= 24), name).toBe(true);
    }
  });
});
