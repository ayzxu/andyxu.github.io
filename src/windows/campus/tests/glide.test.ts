import { describe, expect, it } from 'vitest';
import { flightPitch, foldWings, initialGlide, openWings, stepGlide } from '../glide';

/** fly for `seconds` looking along `yaw`/`pitch`; how far, how high, how fast */
function fly(seconds: number, pitch: (t: number) => number, opts: { yaw?: number; boost?: boolean; from?: [number, number, number] } = {}) {
  const g = initialGlide();
  const [vx, vy, vz] = opts.from ?? [0, -3, -10];
  openWings(g, vx, vy, vz, 0);
  let x = 0;
  let y = 0;
  let z = 0;
  let top = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const v = stepGlide(g, opts.yaw ?? 0, pitch(t), !!opts.boost, 1 / 60);
    x += v.vx / 60;
    y += v.vy / 60;
    z += v.vz / 60;
    top = Math.max(top, y);
  }
  return { g, x, y, z, top, across: Math.hypot(x, z) };
}

describe('gliding', () => {
  it('looking level sinks gently in a long glide', () => {
    const { g, y, across } = fly(20, () => 0);
    expect(y).toBeLessThan(0);
    expect(across / -y).toBeGreaterThan(5);
    expect(g.speed).toBeGreaterThan(14);
    expect(g.speed).toBeLessThan(30);
  });

  it('diving picks up speed, and pulling up turns it back into height', () => {
    const dive = fly(4, () => -1);
    expect(dive.g.speed).toBeGreaterThan(38);
    const zoom = fly(9, (t) => (t < 4 ? -1 : 0.8));
    expect(zoom.y - dive.y).toBeGreaterThan(25);
  });

  it('a climb without speed stalls and the nose drops', () => {
    const { g } = fly(12, () => 0.9, { from: [0, 0, -12] });
    expect(g.speed).toBeLessThan(20);
    expect(g.climb).toBeLessThan(0);
  });

  it('the jetpack pushes along the flight, and never tops out', () => {
    const speeds = [8, 12, 24, 48].map((t) => fly(t, () => 0, { boost: true }).g.speed);
    expect(speeds[0]).toBeGreaterThan(80);
    // (as much again for every second it fires, however fast it's going)
    expect(speeds[2] - speeds[1]).toBeGreaterThan(12 * 10);
    expect(speeds[3] - speeds[2]).toBeGreaterThan(24 * 10);
    // a dive alone keeps gaining too
    expect(fly(16, () => -1.3).g.speed).toBeGreaterThan(fly(8, () => -1.3).g.speed + 40);
  });

  it('and lets its speed go again, coasting', () => {
    const g = initialGlide();
    openWings(g, 0, 0, -200, 0);
    for (let t = 0; t < 20; t += 1 / 60) stepGlide(g, 0, 0, false, 1 / 60);
    expect(g.speed).toBeLessThan(170);
    expect(g.speed).toBeGreaterThan(60);
  });

  it('turns toward where you look', () => {
    const { g, x } = fly(5, () => 0, { yaw: Math.PI / 2 });
    expect(Math.abs(g.heading - Math.PI / 2)).toBeLessThan(0.05);
    expect(x).toBeLessThan(-20);
  });

  it('opens carrying the way you were moving, and folds', () => {
    const g = initialGlide();
    openWings(g, 10, 0, 0, 0);
    expect(g.on).toBe(true);
    expect(g.heading).toBeCloseTo(-Math.PI / 2);
    foldWings(g);
    expect(g.on).toBe(false);
  });

  it('the chase camera’s level is a little below the horizon', () => {
    expect(flightPitch(-0.14, false)).toBeCloseTo(0, 1);
    expect(flightPitch(0.3, true)).toBe(0.3);
  });
});
