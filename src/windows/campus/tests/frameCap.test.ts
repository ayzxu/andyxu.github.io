import { describe, expect, it } from 'vitest';
import { FPS_CAPS, pacer } from '../frameCap';

/** Frames drawn in a second, of those a screen offers (each up to `late` ms late) */
function drawn(cap: number, screen: number, late = 0.6, seconds = 20) {
  const draw = pacer(cap);
  let n = 0;
  let longest = 0;
  let last = 0;
  for (let i = 0; i < screen * seconds; i++) {
    const now = 5000 + (i * 1000) / screen + (((i * 7919) % 97) / 97) * late;
    if (!draw(now)) continue;
    if (n) longest = Math.max(longest, now - last);
    last = now;
    n++;
  }
  return { fps: n / seconds, longest };
}

describe('the FPS cap', () => {
  it('is what comes out, whatever the screen', () => {
    for (const cap of FPS_CAPS.filter((c) => c > 0))
      for (const screen of [60, 75, 120, 144, 165, 240]) {
        const { fps, longest } = drawn(cap, screen);
        expect(fps, `${cap} on a ${screen} Hz screen`).toBeCloseTo(Math.min(cap, screen), 0);
        // and evenly: never more than one of the screen's frames over
        expect(longest).toBeLessThan(1000 / Math.min(cap, screen) + 1000 / screen + 1);
      }
  });

  it("doesn't rush to catch up after a stall", () => {
    const draw = pacer(30);
    expect(draw(0)).toBe(true);
    expect(draw(4000)).toBe(true);
    // (a 120 Hz screen: the next is a thirtieth of a second on, not the next one offered)
    expect([8, 17, 25, 33].map((ms) => draw(4000 + ms))).toEqual([false, false, false, true]);
  });
});
