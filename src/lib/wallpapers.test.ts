import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WALLPAPERS } from './wallpapers';

const DIR = path.resolve(__dirname, '../assets/backgrounds');

describe('the desktop pictures', () => {
  it('have a label each, and no two the same', () => {
    const labels = WALLPAPERS.map((w) => w.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const l of labels) expect(l.length).toBeGreaterThan(2);
  });

  it("credit the photos that aren't Andy's: who took it, a licence, its page on Wikimedia Commons", () => {
    const credited = WALLPAPERS.filter((w) => w.credit);
    expect(credited).toHaveLength(4);
    for (const w of credited) {
      expect(w.credit!.by.length).toBeGreaterThan(1);
      expect(w.credit!.licence).toMatch(/^(CC BY(-SA)? \d\.\d|CC0|Public domain)$/);
      expect(w.credit!.url).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
  });

  it('are written up in CREDITS.md beside the files, every credited one', () => {
    const credits = fs.readFileSync(path.join(DIR, 'CREDITS.md'), 'utf8');
    for (const w of WALLPAPERS) if (w.credit) expect(credits).toContain(w.credit.url);
    for (const f of ['golden-gate-fog', 'sf-twin-peaks', 'cmu-the-cut', 'cmu-from-cathedral']) {
      expect(credits).toContain(`${f}.webp`);
      expect(fs.existsSync(path.join(DIR, `${f}.webp`))).toBe(true);
    }
  });

  it('no longer include the pond', () => {
    expect(WALLPAPERS.some((w) => /pond/i.test(w.label))).toBe(false);
    expect(fs.existsSync(path.join(DIR, 'pond.webp'))).toBe(false);
  });
});
