import { describe, expect, it } from 'vitest';
import { DESK_PAINT, REVEAL_AT, heldStep } from './introTimeline';
import { WALLPAPERS } from './wallpapers';

const FRAME = 1000 / 60;

describe('holding the reveal for the desktop picture', () => {
  it("doesn't touch the clock well before the reveal", () => {
    expect(heldStep(1000, FRAME, FRAME)).toBe(FRAME);
    expect(heldStep(DESK_PAINT - 200, FRAME, FRAME)).toBe(FRAME);
  });

  it('never holds once the boot screen has started to fade', () => {
    expect(heldStep(REVEAL_AT, FRAME, FRAME)).toBe(FRAME);
    expect(heldStep(REVEAL_AT + 50, 3 * FRAME, FRAME)).toBe(3 * FRAME);
  });

  it('glides to a stop just short of the reveal, at any speed', () => {
    for (const rate of [1, 3.2]) {
      let t = 3000;
      let speed = rate;
      let biggestDrop = 0;
      for (let i = 0; i < 600; i++) {
        const step = heldStep(t, FRAME * rate, FRAME);
        const now = step / FRAME;
        biggestDrop = Math.max(biggestDrop, speed - now);
        speed = now;
        t += step;
      }
      expect(t).toBeLessThan(REVEAL_AT);
      expect(t).toBeGreaterThan(REVEAL_AT - 1);
      // eases down: no single frame loses more than a fifth of full speed
      expect(biggestDrop).toBeLessThan(0.2 * rate);
    }
  });

  it('works on uneven frames too', () => {
    let t = DESK_PAINT;
    for (const dt of [8, 48, 16, 33, 48, 4, 48, 48, 16, 48, 48, 48, 48, 48]) {
      t += heldStep(t, dt, dt);
      expect(t).toBeLessThan(REVEAL_AT);
    }
  });
});

describe('wallpaper stand-in colours', () => {
  it('every photo has one', () => {
    for (const w of WALLPAPERS) expect(w.tint).toMatch(/^#[0-9a-f]{6}$/);
  });
});
