/* The crowd's recordings: every one the shootout asks for is there, small
   enough to come while the opening's on, and says whose it is. */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FILES } from '../crowdNoise';

const at = (name: string) => fileURLToPath(new URL(`../../../../public/campus/crowd/${name}`, import.meta.url));

describe('the crowd at a shootout', () => {
  it('has all its recordings, and not too much of them', () => {
    let all = 0;
    for (const f of FILES) {
      expect(existsSync(at(`${f}.mp3`)), f).toBe(true);
      all += statSync(at(`${f}.mp3`)).size;
    }
    expect(all).toBeLessThan(800 * 1024);
  });
  it('says who made them, and comes with their licence', () => {
    const who = readFileSync(at('README.txt'), 'utf8');
    expect(who).toContain('Gabriele Greco');
    expect(who).toContain('Jason Wood');
    expect(readFileSync(at('GPL-2.txt'), 'utf8')).toContain('GNU GENERAL PUBLIC LICENSE');
  });
});
