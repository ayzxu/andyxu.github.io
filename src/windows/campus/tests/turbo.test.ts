import { describe, expect, it } from 'vitest';
import { DRIFT_BONUS, READY, driftPays, initialTurbo, stepTurbo, turboReady, type Turbo, type TurboKit } from '../turbo';
import { CAR_BODIES, sportsSpec } from '../sportsCars';

/* The turbo's meter: what holding it on spends, how it comes back, and that
   it says when it's to be heard. */

const KIT: TurboKit = { lasts: 3, lag: 0.3, power: 1.6, top: 12, fill: 10, driftFill: 3 };

/** `t` seconds of it: held on or not, drifting or not */
function run(t: Turbo, seconds: number, on: boolean, drifting = false, dt = 1 / 60) {
  const heard: string[] = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const h = stepTurbo(t, KIT, on, on, drifting, dt);
    if (h) heard.push(h);
  }
  return heard;
}

describe('the turbo', () => {
  it('starts full, spools up in its own time and says so once', () => {
    const t = initialTurbo();
    expect(t.meter).toBe(1);
    const heard = run(t, 0.15, true);
    expect(t.spool).toBeGreaterThan(0.3);
    expect(t.spool).toBeLessThan(0.7);
    heard.push(...run(t, 0.3, true));
    expect(t.spool).toBe(1);
    expect(heard).toEqual(['spool']);
  });

  it('lasts as long as it says, then cuts out by itself with a hiss', () => {
    const t = initialTurbo();
    run(t, KIT.lasts - 0.1, true);
    expect(t.on).toBe(true);
    const heard = run(t, 0.2, true);
    expect(heard).toEqual(['blow']);
    expect(t.on).toBe(false);
  });

  it('run dry, stays off while it is still held, and until it has filled part of the way', () => {
    const t = initialTurbo();
    run(t, KIT.lasts + 0.1, true);
    // held on all the while: it fills, but never stutters back into life
    expect(run(t, 5, true)).toEqual([]);
    expect(t.on).toBe(false);
    expect(t.meter).toBeGreaterThan(READY);
    run(t, 0.05, false);
    expect(turboReady(t)).toBe(true);
    expect(run(t, 0.1, true)).toEqual(['spool']);
  });

  it('will not go again on the dregs', () => {
    const t = initialTurbo();
    run(t, KIT.lasts + 0.1, true);
    run(t, 0.9, false);
    expect(t.meter).toBeLessThan(READY);
    run(t, 0.1, true);
    expect(t.on).toBe(false);
  });

  it('let go early, blows off and fills again by itself after a moment', () => {
    const t = initialTurbo();
    run(t, 1.5, true);
    const left = t.meter;
    expect(left).toBeCloseTo(0.5, 1);
    expect(run(t, 0.5, false)).toEqual(['blow']);
    expect(t.meter).toBeCloseTo(left, 5);
    run(t, 2, false);
    expect(t.meter).toBeGreaterThan(left + 0.15);
    run(t, 10, false);
    expect(t.meter).toBe(1);
  });

  it('fills three times as fast in a drift, at once, and a charged drift let go tops it up', () => {
    const a = initialTurbo();
    const b = initialTurbo();
    run(a, 2, true);
    run(b, 2, true);
    const from = a.meter;
    run(a, 1.6, false);
    run(b, 1.6, false, true);
    expect(b.meter - from).toBeGreaterThan((a.meter - from) * 3);
    const before = b.meter;
    driftPays(b, 1);
    expect(b.meter - before).toBeCloseTo(Math.min(DRIFT_BONUS, 1 - before), 5);
    driftPays(b, 3);
    driftPays(b, 3);
    driftPays(b, 3);
    expect(b.meter).toBe(1);
  });

  it('is the same at 30, 60 and 120 frames a second', () => {
    const at = [30, 60, 120].map((fps) => {
      const t = initialTurbo();
      run(t, 1.2, true, false, 1 / fps);
      run(t, 2, false, true, 1 / fps);
      return t.meter;
    });
    for (const m of at) expect(m).toBeCloseTo(at[1], 1);
  });

  it('is its own in every car', () => {
    const kits = CAR_BODIES.map((b) => sportsSpec(b).car!.turbo);
    for (const k of ['lasts', 'lag', 'power', 'top'] as const) expect(new Set(kits.map((t) => t[k])).size).toBe(kits.length);
    for (const k of kits) expect(k.driftFill).toBeLessThan(k.fill / 2);
  });
});
