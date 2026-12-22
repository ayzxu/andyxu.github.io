import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../venues';
import type { Ball } from '../ballPhysics';
import type { TennisYou } from '../tennisGame';
import type { LawnYou } from '../spikeballGame';
import { lawnCourts } from '../lawn';
import { restoreRandom, seedRandom } from './seeded';

/* The tennis ball's and the spikeball's spin: the games fly those balls themselves, so it's for
   them to turn them (volleyball's and basketball's are in volley.test.ts and hoopsBlock.test.ts). */

const DT = 1 / 60;

beforeEach(() => {
  vi.resetModules();
  seedRandom(5);
});
afterEach(restoreRandom);

/** What a ball's turned by since the last time it was asked (rad/s, about each axis), from how it's drawn */
function turner(b: Ball) {
  const was = b.q.clone();
  return (): [number, number, number] => {
    const d = b.q.clone().multiply(was.invert());
    was.copy(b.q);
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const s = Math.hypot(d.x, d.y, d.z);
    const a = s > 1e-9 ? (2 * Math.atan2(s, d.w)) / s / DT : 0;
    return [d.x * a, d.y * a, d.z * a];
  };
}

/** How fast it's going over the top (+) or back under itself (−), going (vx, vz) */
const over = (w: number[], vx: number, vz: number) => (w[0] * vz - w[2] * vx) / (Math.hypot(vx, vz) || 1);
const mid = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];

/** A match of tennis with someone at your end who gets to most balls, and plays every shot there is */
async function tennisBot() {
  const { tennis, startTennis, stepTennis, tennisToWorld, rematchTennis } = await import('../tennisGame');
  const { stepCrowd, people } = await import('../crowdSim');
  const { initialPlayer } = await import('../runner');
  const { PITCHES } = await import('../world');
  const { pitchLocal, pitchWorld } = await import('../pitches');
  const c = PITCHES.find((p) => p.kind === 'tennis')!;
  const s = initialPlayer();
  let [x, z] = pitchWorld(c, -c.len / 2 - 1, 0);
  people.length = 0;
  startTennis(c, x, z);
  let n = 0;
  const step = () => {
    if (tennis.placeYou) {
      ({ x, z } = tennis.placeYou);
      tennis.placeYou = null;
    }
    if (tennis.phase === 'over' && tennis.t > 2) rematchTennis();
    const b = tennis.ball!;
    const f = tennis.flight;
    const [yu, yv] = pitchLocal(c, x, z);
    const [bu, bv] = pitchLocal(c, b.x, b.z);
    const me: TennisYou = { x, y: b.y, z, vx: 0, vz: 0, f: false, q: false, aimX: 0, aimY: 0 };
    if (tennis.phase === 'rally' && f?.by === 'them') {
      const [nx, nz] = pitchWorld(c, yu, yv + Math.max(-7 * DT, Math.min(7 * DT, bv - 0.5 - yv)));
      Object.assign(me, { vx: (nx - x) / DT, vz: (nz - z) / DT, x: nx, z: nz });
      [x, z] = [nx, nz];
      if (Math.abs(bu - yu) < 7 && !tennis.pending) {
        const k = n++ % 4;
        me.f = k === 0 || k === 2;
        me.q = k === 1 || k === 2;
        me.lob = k === 3;
      }
    } else if (tennis.phase === 'serve' && tennis.server === 'you') me.f = !tennis.toss || (tennis.toss.t > 0.15 && tennis.toss.vh < 0.8);
    // (your feet, for the height of your hands)
    me.y = floorY;
    Object.assign(s, { x, z });
    stepTennis(DT, me);
    stepCrowd(DT, s, () => true);
  };
  const { floorAt } = await import('../world');
  const floorY = floorAt(x, z).y;
  /** the way it's going, in the world */
  const going = (): [number, number] => {
    const [x0, z0] = tennisToWorld(0, 0);
    const [x1, z1] = tennisToWorld(tennis.flight!.vu, tennis.flight!.vv);
    return [x1 - x0, z1 - z0];
  };
  return { tennis, step, going };
}

describe("the tennis ball's spin", () => {
  it('is what bends its flight: over the top off a drive, back under itself off a slice, next to none hit flat', async () => {
    const { tennis, step, going } = await tennisBot();
    const turned = turner(tennis.ball!);
    const seen: Record<string, number[]> = {};
    const held: number[] = [];
    const sliced: number[] = [];
    let rolling = 0;
    let slip = 0;
    let state = '';
    let since = 0;
    for (let t = 0; t < 400; t += DT) {
      step();
      const w = turned();
      expect(Math.hypot(...w)).toBeLessThan(30.5);
      const f = tennis.flight;
      const now = f ? `${f.shot} ${f.by} ${f.bounces} ${tennis.phase} ${f.vh === 0}` : tennis.toss ? 'toss' : 'held';
      since = now === state ? since + 1 : 0;
      state = now;
      if (since < 2) continue;
      if (!f) {
        if (now === 'held' && since > 20) held.push(Math.hypot(...w));
        continue;
      }
      const [vx, vz] = going();
      if (tennis.phase === 'rally' && f.bounces === 0) {
        const o = over(w, vx, vz);
        (seen[f.shot] ??= []).push(o);
        // (as much as bends its flight, and the same way)
        if (Math.abs(f.spin) > 0.25) expect(Math.sign(o)).toBe(Math.sign(f.spin));
      } else if (tennis.phase === 'rally' && f.bounces === 1 && f.shot === 'slice') sliced.push(over(w, vx, vz));
      else if (f.vh === 0 && tennis.phase === 'point' && since > 15) {
        // down, and rolling to a stop: not slid along
        const v = Math.hypot(vx, vz);
        rolling++;
        slip = Math.max(slip, Math.abs(over(w, vx, vz) * tennis.ball!.r - v));
      }
    }
    expect(mid(seen.topspin)).toBeGreaterThan(18);
    expect(mid(seen.slice)).toBeLessThan(-12);
    expect(Math.abs(mid(seen.flat))).toBeLessThan(5);
    expect(mid(seen.lob)).toBeGreaterThan(5);
    expect(mid(seen.serve)).toBeGreaterThan(6);
    // (the court takes the backspin off a slice: it comes up turning over, a little)
    expect(mid(sliced)).toBeGreaterThan(-2);
    expect(mid(sliced)).toBeLessThan(18);
    expect(held.length).toBeGreaterThan(200);
    expect(Math.max(...held)).toBeLessThan(0.1);
    expect(rolling).toBeGreaterThan(60);
    // (m/s, between the court and the bottom of the ball)
    expect(slip).toBeLessThan(0.35);
  });

  it('is only how it looks: the same match, however it’s turning', async () => {
    const play = async (scramble: boolean) => {
      vi.resetModules();
      seedRandom(3);
      const { tennis, step } = await tennisBot();
      const at: number[] = [];
      for (let t = 0; t < 60; t += DT) {
        step();
        const b = tennis.ball!;
        if (scramble) b.wx = b.wy = b.wz = 15;
        at.push(b.x, b.y, b.z);
      }
      return at;
    };
    expect(await play(true)).toEqual(await play(false));
  });

  it('a dead ball rolls to a stop, and quietly', async () => {
    const { tennis, step } = await tennisBot();
    const { sfxQueue } = await import('../sfx');
    for (let t = 0; t < 2.1; t += DT) step();
    tennis.phase = 'point';
    tennis.t = 0;
    tennis.flight = { u: 3, v: 2, h: 0.12, vu: 2.5, vv: 0, vh: 0, spin: 0, shot: 'topspin', by: 'you', charge: 0, bounces: 2, serve: false, box: 0 };
    sfxQueue.length = 0;
    let last = Infinity;
    for (let t = 0; t < 1.5; t += DT) {
      step();
      const v = Math.hypot(tennis.flight!.vu, tennis.flight!.vv);
      // (it used to stop within a couple of frames, bouncing on every step of the way)
      if (t < 0.4) expect(v).toBeGreaterThan(0.4);
      expect(v).toBeLessThanOrEqual(last + 1e-9);
      last = v;
    }
    expect(last).toBeLessThan(0.2);
    expect(sfxQueue.filter((s) => s.kind === 'tennisBounce').length).toBeLessThan(5);
  });

  it('the last ball of a match bounces on till it’s done', async () => {
    const { tennis, step } = await tennisBot();
    for (let t = 0; t < 2.1; t += DT) step();
    tennis.phase = 'over';
    tennis.t = 0;
    tennis.winner = 'you';
    tennis.flight = { u: 3, v: 2, h: 2, vu: 5, vv: 0, vh: 2, spin: 0, shot: 'topspin', by: 'you', charge: 0, bounces: 1, serve: false, box: 0 };
    for (let t = 0; t < 1.9; t += DT) step();
    expect(tennis.flight!.h).toBeLessThan(1);
    expect(tennis.flight!.u).toBeGreaterThan(5);
  });
});

describe('a rally on the next court: its ball', () => {
  it('turns too, over the top or sliced back, and is still between points', async () => {
    const { joinGames, stepGames } = await import('../fieldPlay');
    const { balls, stepBalls } = await import('../ballPhysics');
    const { people } = await import('../crowdSim');
    people.length = 0;
    joinGames();
    const b = balls.find((o) => o.kind === 'tennis')!;
    const turned = turner(b);
    const drives: number[] = [];
    let was = [b.x, b.z];
    for (let t = 0; t < 60; t += DT) {
      const you = { x: b.x + 15, z: b.z, holding: null };
      stepGames(DT, you);
      stepBalls(DT, you.x, you.z);
      const w = turned();
      expect(Math.hypot(...w)).toBeLessThan(40);
      const v = [(b.x - was[0]) / DT, (b.z - was[1]) / DT];
      was = [b.x, b.z];
      if (b.held === 'script' && Math.hypot(...v) > 7) drives.push(over(w, v[0], v[1]));
    }
    expect(drives.length).toBeGreaterThan(200);
    expect(mid(drives)).toBeGreaterThan(8);
    expect(mid(drives.map(Math.abs))).toBeGreaterThan(8);
  });
});

describe("the spikeball's spin", () => {
  const court = lawnCourts().spike!;
  const far: LawnYou = { x: court.x + 9, y: 45, z: court.z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };

  async function game() {
    const { spike, spikeTesting, spikeStats, joinSpike, stepSpike } = await import('../spikeballGame');
    const { people, stepCrowd } = await import('../crowdSim');
    const { initialPlayer } = await import('../runner');
    const { groundAt } = await import('../world');
    const s = Object.assign(initialPlayer(), { x: far.x, z: far.z });
    people.length = 0;
    joinSpike();
    const step = () => {
      stepSpike(DT, far);
      stepCrowd(DT, s, () => true);
    };
    return { spike, g: spikeTesting.state(), touch: spikeTesting.touch, spikeStats, step, groundAt };
  }

  it('a smash goes over the top, a pop tumbles up, a set comes off the fingers turning back', async () => {
    const { spike, g, touch, step } = await game();
    step();
    const go = (kind: 'pop' | 'smash', h: number) => {
      const w = g.npc[2];
      spike.phase = 'rally';
      Object.assign(g, { side: 1, touches: 1, last: 3, netHits: 0, toNet: false, serveLive: false, hand: null, toss: null, plan: null });
      g.fly = { x: w.x, y: w.y + h, z: w.z, vx: 0, vy: 0, vz: 0, spin: 0 };
      expect(touch(2, kind)).toBe(true);
      const [vx, vz] = [g.fly!.vx, g.fly!.vz];
      const turned = turner(spike.ball!);
      step();
      return over(turned(), vx, vz);
    };
    expect(go('smash', 1.9)).toBeGreaterThan(10);
    expect(go('pop', 0.6)).toBeGreaterThan(4);
    expect(go('pop', 1.6)).toBeLessThan(-3);
  });

  it('shows the cut on a smash, which way it will turn off the net; still in the hand, rolling on the grass', async () => {
    const { spike, g, spikeStats, step, groundAt } = await game();
    const b = spike.ball!;
    const turned = turner(b);
    let cuts = 0;
    let held = 0;
    let rolling = 0;
    let still = 0;
    let down = 0;
    let slip = 0;
    for (let t = 0; t < 150; t += DT) {
      const touches = spikeStats.touches;
      step();
      const w = turned();
      expect(Math.hypot(...w)).toBeLessThan(30.5);
      const f = g.fly;
      // (in the hands: the ball lying in the grass for someone to pick up, or theirs to serve)
      still = !f && !g.toss && g.hand?.stage !== 'toss' ? still + 1 : 0;
      if (still > 20) {
        held++;
        expect(Math.hypot(...w)).toBeLessThan(0.1);
      }
      if (f && f.spin && touches === spikeStats.touches && Math.abs(f.spin) > 0.3) {
        cuts++;
        const v = Math.hypot(f.vx, f.vz);
        expect(Math.sign((w[0] * f.vx + w[2] * f.vz) / v)).toBe(Math.sign(f.spin));
      }
      const v = f ? Math.hypot(f.vx, f.vz) : 0;
      down = f && f.vy === 0 && f.y < groundAt(f.x, f.z) + 0.053 ? down + 1 : 0;
      if (down > 12 && v > 0.03 && v < 1.5) {
        rolling++;
        // (at the size it's drawn: 1.4 times what it is)
        slip = Math.max(slip, Math.abs(over(w, f!.vx, f!.vz) * b.r * 1.4 - v));
      }
    }
    expect(cuts).toBeGreaterThan(50);
    expect(held).toBeGreaterThan(200);
    expect(rolling).toBeGreaterThan(60);
    expect(slip).toBeLessThan(0.4);
  });

  it('is only how it looks: the same game, however it’s turning', async () => {
    const play = async (scramble: boolean) => {
      vi.resetModules();
      seedRandom(9);
      const { spike, step } = await game();
      const at: number[] = [];
      for (let t = 0; t < 60; t += DT) {
        step();
        const b = spike.ball!;
        if (scramble) b.wx = b.wy = b.wz = 15;
        at.push(b.x, b.y, b.z);
      }
      return at;
    };
    expect(await play(true)).toEqual(await play(false));
  });
});
