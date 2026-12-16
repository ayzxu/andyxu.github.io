import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { thumbFor } from './thumbs';
import portrait7 from '../assets/portraits/portrait7.webp';
import { funItems } from '../data/fun';

const ASSETS = path.resolve(__dirname, '../assets');

function photos(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return photos(p);
    return /\.(webp|jpe?g|png)$/i.test(e.name) && !e.name.endsWith('.thumb.webp') ? [p] : [];
  });
}

describe('thumbnail-sized photos', () => {
  test('every photo big enough to matter has a smaller copy beside it (tools/thumbs)', () => {
    const missing = photos(ASSETS)
      .filter((p) => fs.statSync(p).size > 60_000)
      .filter((p) => {
        const thumb = p.replace(/\.[a-z]+$/i, '.thumb.webp');
        return !fs.existsSync(thumb) || fs.statSync(thumb).size >= fs.statSync(p).size;
      })
      .map((p) => path.relative(ASSETS, p));
    expect(missing).toEqual([]);
  });

  test('a photo maps to its copy, and anything else to itself', () => {
    expect(thumbFor(portrait7)).not.toBe(portrait7);
    expect(thumbFor(portrait7)).toMatch(/portrait7\.thumb/);
    expect(thumbFor('/favicon.png')).toBe('/favicon.png');
  });

  test("the Fun window's photos are among those that get a copy", () => {
    const srcs = JSON.stringify(funItems).match(/\/src\/assets\/[^"]+\.(webp|png|jpe?g)/g) ?? [];
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) if (fs.statSync(path.resolve(__dirname, '../..' + src)).size > 60_000) expect(thumbFor(src)).not.toBe(src);
  });
});
