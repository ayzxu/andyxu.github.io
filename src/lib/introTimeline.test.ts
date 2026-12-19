import { describe, expect, it } from 'vitest';
import { DESK_PAINT, REVEAL_AT, heldStep, introFrame, type IntroMode } from './introTimeline';
import { IPHONE_GEOMETRY, MAC_GEOMETRY, computeStartupLayout, rasterZoom } from './startupGeometry';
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

describe('no white flash over a screen that fills the view', () => {
  const modes: IntroMode[] = ['cold', 'warm', 'shutdown', 'orbit-in', 'orbit-out'];
  for (const geometry of [MAC_GEOMETRY, IPHONE_GEOMETRY]) {
    it(`only the small tube lights up, never the screen as the camera lands (${geometry.crt ? 'Mac' : 'phone'})`, () => {
      const layout = computeStartupLayout(geometry, { w: 1280, h: 800 });
      for (const mode of modes) {
        for (let t = 0; t <= 7000; t += 10) {
          const f = introFrame(mode, t, t, layout, geometry.crt);
          if (f.camera.lift > 0.01) expect(f.raster.flash, `${mode} at ${t}`).toBe(0);
        }
      }
    });
  }

  it('still flashes the tube on as it powers up', () => {
    const layout = computeStartupLayout(MAC_GEOMETRY, { w: 1280, h: 800 });
    const peak = Math.max(
      ...Array.from({ length: 100 }, (_, i) => introFrame('cold', 2400 + i * 10, 0, layout, true).raster.flash),
    );
    expect(peak).toBeGreaterThan(0.5);
  });
});

describe('the boot screen giving way to the desktop', () => {
  it('dissolves smoothly, never jumping in a single frame', () => {
    const layout = computeStartupLayout(MAC_GEOMETRY, { w: 1280, h: 800 });
    let prev = introFrame('cold', REVEAL_AT - FRAME, 0, layout, true).cover;
    expect(prev).toBe(1);
    let t = REVEAL_AT;
    for (; t < REVEAL_AT + 1000; t += FRAME) {
      const cover = introFrame('cold', t, 0, layout, true).cover;
      expect(Math.abs(cover - prev)).toBeLessThan(0.06);
      prev = cover;
    }
    expect(prev).toBe(0);
  });
});

describe('the scanlines and grain', () => {
  it('stay off while the picture is still changing size, and are full on landing', () => {
    const layout = computeStartupLayout(MAC_GEOMETRY, { w: 1280, h: 800 });
    for (const mode of ['cold', 'warm', 'orbit-in', 'shutdown', 'orbit-out'] as IntroMode[]) {
      let landed = false;
      for (let t = 0; t < 12000; t += FRAME) {
        const f = introFrame(mode, t, t, layout, true);
        const z = rasterZoom(f.camera, layout);
        // a 1px pattern beats against the pixel grid at any scale but 1:1
        if (z < 0.98) expect(f.fineDetail).toBe(0);
        if (Math.abs(z - 1) < 1e-6) {
          expect(f.fineDetail).toBe(1);
          landed = true;
        }
        if (f.done) break;
      }
      expect(landed).toBe(true);
    }
  });
});
