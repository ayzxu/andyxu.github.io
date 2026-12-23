/* A penalty shootout's staging: every camera's on something, from somewhere
   sensible, in any window; how a goal's celebrated runs smoothly from one
   frame to the next; and the ground's cleared of everyone who isn't in it. */

import { afterEach, describe, expect, it } from 'vitest';
import { PARTIES, partyAt, partyFrame, type Party } from '../celebrate';
import { claimArea, clearedAt, releaseArea } from '../keepOff';
import { SPOT } from '../penalty';
import { KICK_CAM, shotOn, type Scene, type View } from '../penaltyShow';
import { GOAL } from '../pitches';
import { clearStands, erupt, stands, stepStands } from '../stands';

const VIEWS: View[] = ['sweep', 'line', 'you', 'keeper', 'taker', 'you in goal', 'kick', 'goalie', 'off you go', 'off they go', 'dejected', 'saved it', 'their keeper', 'cup', 'beaten', 'again low', 'again net', 'again post'];
const scene = (view: View, more: Partial<Scene> = {}): Scene => ({ view, t: 0.5, aspect: 1.6, you: [-1.4, 0, 15], them: [-1.5, 0, 15.1], ball: [0, 0.11, SPOT], run: 0, gone: 0, way: [-0.7, 0.7], side: 1, keeper: 0, ...more });

/** where a point is in the picture: across and up from its middle, 1 at the edges (null: behind the camera) */
function inShot(c: Scene, p: [number, number, number]): [number, number] | null {
  const { at, look, fov } = shotOn(c);
  const f = [look[0] - at[0], look[1] - at[1], look[2] - at[2]];
  const l = Math.hypot(...f);
  const [fx, fy, fz] = f.map((v) => v / l);
  // (across is s: facing the goal, −d, it's to the right)
  const h = Math.hypot(fx, fz);
  const [rx, rz] = [-fz / h, fx / h];
  const [ux, uy, uz] = [-fy * (fx / h), h, -fy * (fz / h)];
  const d = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
  const deep = d[0] * fx + d[1] * fy + d[2] * fz;
  if (deep <= 0) return null;
  const k = Math.tan((fov * Math.PI) / 360) * deep;
  return [(d[0] * rx + d[2] * rz) / (k * c.aspect), (d[0] * ux + d[1] * uy + d[2] * uz) / k];
}

describe('the cameras', () => {
  it('are somewhere, looking at something else, in any window', () => {
    for (const view of VIEWS)
      for (const aspect of [0.45, 0.8, 1.3, 1.78, 2.4])
        for (const t of [0, 1.5, 6]) {
          const { at, look, fov } = shotOn(scene(view, { aspect, t, run: Math.min(1, t), gone: Math.max(0, t - 1) }));
          expect([...at, ...look, fov].every(Number.isFinite), view).toBe(true);
          expect(at[1], view).toBeGreaterThan(0.6);
          expect(fov, view).toBeGreaterThan(15);
          expect(fov, view).toBeLessThan(90);
          expect(Math.hypot(at[0] - look[0], at[1] - look[1], at[2] - look[2]), view).toBeGreaterThan(1);
        }
  });
  it('have the whole goal, the ball and whoever’s taking it in the picture for a kick', () => {
    for (const aspect of [0.46, 0.75, 1.33, 1.78, 2.2])
      for (const run of [0, 0.5, 1]) {
        const c = scene('kick', { aspect, run });
        for (const s of [-GOAL.half, GOAL.half])
          for (const y of [0, GOAL.height]) {
            const [x, up] = inShot(c, [s, y, 0])!;
            expect(Math.abs(x), `${aspect} ${run} post`).toBeLessThan(1);
            expect(Math.abs(up), `${aspect} ${run} bar`).toBeLessThan(1);
          }
        const [bx, by] = inShot(c, [0, 0.11, SPOT])!;
        expect(Math.abs(bx)).toBeLessThan(0.9);
        // (over the prompts along the bottom)
        expect(by).toBeGreaterThan(-0.86);
        const [tx] = inShot(c, [-1.4 * (1 - run) - 0.3 * run, 1, SPOT + 4 * (1 - run) + 0.3])!;
        expect(Math.abs(tx), `${aspect} ${run} taker`).toBeLessThan(1);
      }
    expect(KICK_CAM.back).toBeGreaterThan(SPOT + 6);
  });
  it('have the goal across a good part of it', () => {
    const c = scene('kick', { run: 1 });
    const wide = (inShot(c, [GOAL.half, 1, 0])![0] - inShot(c, [-GOAL.half, 1, 0])![0]) / 2;
    expect(wide).toBeGreaterThan(0.42);
    expect(wide).toBeLessThan(0.75);
  });
});

describe('how it’s celebrated', () => {
  it('goes smoothly from frame to frame, every one of them', () => {
    const a = partyFrame();
    const b = partyFrame();
    for (const kind of PARTIES as Set<Party>)
      for (let t = 0; t < 4; t += 1 / 60) {
        partyAt(kind, t, a, 0.4);
        partyAt(kind, t + 1 / 60, b, 0.4);
        expect(Math.abs(b.lift - a.lift), `${kind} lift at ${t.toFixed(2)}`).toBeLessThan(0.1);
        for (const l of ['armL', 'armR', 'legL', 'legR'] as const) {
          const w = l.startsWith('leg') ? Math.min(a.legs, b.legs) : 1;
          for (const k of ['rx', 'rz', 'bend'] as const) expect(Math.abs(b[l][k] - a[l][k]) * w, `${kind} ${l}.${k} at ${t.toFixed(2)}`).toBeLessThan(0.5);
        }
      }
  });
  it('a leap comes down where it went up from, once round', () => {
    const f = partyFrame();
    let top = 0;
    for (let t = 0; t < 3; t += 1 / 60) top = Math.max(top, partyAt('leap', t, f).lift);
    expect(top).toBeGreaterThan(0.6);
    partyAt('leap', 3, f);
    expect(f.spin).toBe(1);
    expect(Math.abs(f.lift)).toBeLessThan(0.1);
  });
});

describe('the stand', () => {
  afterEach(() => clearStands(false));
  it('is glad at one end and sorry at the other, and gets over it', () => {
    clearStands(true);
    const { roars, groans } = stands;
    erupt('us', 1);
    expect(stands.joy.us).toBe(1);
    expect(stands.woe.them).toBe(1);
    expect(stands.roars).toBe(roars + 1);
    erupt('them', 0.8);
    expect(stands.joy.us).toBe(0);
    expect(stands.woe.us).toBeCloseTo(0.8);
    expect(stands.groans).toBe(groans + 1);
    for (let t = 0; t < 14; t += 0.05) stepStands(0.05, { tense: 1, swell: 0.5, chant: 0, jeer: 0 });
    expect(stands.joy.them).toBeLessThan(0.05);
    expect(stands.tense).toBeCloseTo(1, 1);
    clearStands(false);
    expect(stands.tense).toBe(0);
  });
  it('has the ground to itself: anyone else on it isn’t seen there', () => {
    const area = { x: 100, z: 50, ux: 1, uz: 0, hu: 10, hv: 5 };
    claimArea('a game', area, () => []);
    expect(clearedAt(100, 50)).toBe(false);
    claimArea('a game', area, () => [], true);
    expect(clearedAt(100, 50)).toBe(true);
    expect(clearedAt(100, 58)).toBe(false);
    releaseArea('a game');
    expect(clearedAt(100, 50)).toBe(false);
  });
});
