/* The blood setting: off by default and kept, nothing at all with it off, and
   on, it ends up on the ground (or the wall) and doesn't stay there for ever. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DROPS, SPLATS, bleed, blood, drops, mopUp, splash, splatNow, splats, stepBlood, struck } from '../blood';
import { PARTS, letGo, push, stance, stepRagdoll, type Around, type Build } from '../ragdoll';
import { initialPlayer } from '../runner';
import { floorAt, wallAt } from '../world';

const DT = 1 / 60;
const B: Build = { hip: [0.09, 0.935, 0], thigh: 0.44, shin: 0.43, waist: 0.05, shoulder: [0.2, 1.42, 0], upper: 0.28, fore: 0.26, neck: [0, 1.47, 0] };
const flying = () => drops.filter((d) => d.life > 0).length;
const lying = () => splats.filter((s) => s.age >= 0);

/** Someone stood where you start, hit at `v` m/s, and what became of them */
function hit(v: number, secs = 4) {
  const { x, z } = initialPlayer();
  const s = stance();
  Object.assign(s, { x, z, y: floorAt(x, z).y + 0.935 });
  const d = letGo(B, 1, s, 0, 0, 0, 0.4);
  const around: Around = { floor: (a, b, y) => floorAt(a, b, y).y, wall: wallAt, hulls: [], poles: [] };
  for (let i = 0; i < PARTS; i++) push(d, i, v * 0.7, 2, 0);
  struck(d, v, 0);
  let most = flying();
  for (let t = 0; t < secs; t += DT) {
    stepRagdoll(d, DT, around);
    bleed(d, DT);
    stepBlood(DT);
    most = Math.max(most, flying());
  }
  return most;
}

beforeEach(() => {
  mopUp();
  blood.on = true;
});
afterEach(() => {
  blood.on = false;
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('blood', () => {
  it('off, there is none of it', () => {
    blood.on = false;
    expect(hit(15)).toBe(0);
    expect(lying()).toHaveLength(0);
  });

  it('on, a hard hit splashes, gushes and lands on the ground', () => {
    expect(hit(15)).toBeGreaterThan(25);
    const marks = lying();
    expect(marks.length).toBeGreaterThan(25);
    for (const s of marks) if (s.ny > 0.3) expect(Math.abs(s.y - floorAt(s.x, s.z, s.y + 0.1).y)).toBeLessThan(0.05);
  });

  it('a shove draws none', () => {
    const { x, z } = initialPlayer();
    const s = stance();
    Object.assign(s, { x, z, y: 1 });
    struck(letGo(B, 1, s, 0, 0, 0, 0.4), 4, 0);
    expect(flying()).toBe(0);
  });

  it('dries, goes, and never runs out of room', () => {
    for (let k = 0; k < 30; k++) splash(k, 3, 0, 0, 2, 0, 1.4);
    expect(flying()).toBeLessThanOrEqual(DROPS);
    for (let t = 0; t < 3; t += DT) stepBlood(DT);
    expect(flying()).toBe(0);
    expect(lying().length).toBeGreaterThan(20);
    expect(lying().length).toBeLessThanOrEqual(SPLATS);
    const s = lying()[0];
    const wet = splatNow(s).dry;
    for (let t = 0; t < 12; t += 0.05) stepBlood(0.05);
    expect(splatNow(s).dry).toBeGreaterThan(wet + 0.3);
    for (let t = 0; t < 25; t += 0.05) stepBlood(0.05);
    expect(lying()).toHaveLength(0);
    expect(stepBlood(DT)).toBe(false);
  });

  it('is a setting: off unless turned on, and remembered', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.resetModules();
    let g = await import('../graphics');
    expect(g.getCampusGraphics().blood).toBe(false);
    g.setCampusGraphics({ blood: true });
    vi.resetModules();
    g = await import('../graphics');
    expect(g.getCampusGraphics().blood).toBe(true);
  });

  it('goes off once for settings saved while it was on by default, and the rest stay', async () => {
    const kept = new Map([['andyos-campus-v1', JSON.stringify({ blood: true, radar: false, volume: 0.2 })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.resetModules();
    let g = await import('../graphics');
    expect(g.getCampusGraphics()).toMatchObject({ blood: false, radar: false, volume: 0.2 });
    // saving something else doesn't bring it back
    g.setCampusGraphics({ volume: 0.4 });
    vi.resetModules();
    g = await import('../graphics');
    expect(g.getCampusGraphics()).toMatchObject({ blood: false, radar: false, volume: 0.4 });
    // and turned on since, it stays on
    g.setCampusGraphics({ blood: true });
    vi.resetModules();
    g = await import('../graphics');
    expect(g.getCampusGraphics().blood).toBe(true);
  });
});
