import { afterEach, describe, expect, it, vi } from 'vitest';
import { alphaFor, gainFor, gainFrom, hdrCan } from '../hdr';

describe('HDR', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves everything up to white as it was, and raises what is past it, the sun most', () => {
    for (const x of [0, 0.2, 0.7, 1.1]) expect(gainFor(x)).toBe(1);
    let last = 1;
    for (let x = 1.2; x < 9; x += 0.2) {
      expect(gainFor(x)).toBeGreaterThanOrEqual(last);
      last = gainFor(x);
    }
    expect(gainFor(20)).toBe(4.5);
    // the sky round the sun (as bright as softSky lets it get, by day) only a little: that's glare
    expect(gainFor((1.9 * 0.68) / 0.6)).toBeLessThan(1.4);
  });

  it('goes along in the alpha and comes out the same (1: none at all)', () => {
    expect(alphaFor(1)).toBe(1);
    for (const x of [1.3, 2, 3.5, 5, 12]) {
      const a = alphaFor(gainFor(x));
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      expect(gainFrom(Math.round(a * 255) / 255)).toBeCloseTo(gainFor(x), 1);
    }
  });

  it("is only offered where the browser and the screen can show it, and says which can't", () => {
    const screen = (high: boolean) => vi.stubGlobal('window', { matchMedia: () => ({ matches: high }) });
    screen(true);
    vi.stubGlobal('navigator', {});
    expect(hdrCan()).toBe('browser');
    vi.stubGlobal('navigator', { gpu: {} });
    expect(hdrCan()).toBe('yes');
    screen(false);
    expect(hdrCan()).toBe('screen');
  });
});
