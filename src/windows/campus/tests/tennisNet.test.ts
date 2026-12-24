/* Tennis between two people (tennisNet.ts, together.ts, and tennisGame.ts
   with somebody else at the other end): whole matches between two pages,
   each with modules of its own and somebody at its keys, and a pretend
   match room between them that takes its time. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Seat } from '../duelProtocol';
import type { TennisYou } from '../tennisGame';
import { anything } from './anything';
import { Hall, lineTo } from './matchRoom';
import { mulberry } from './seeded';

const L = 23.77 / 2;
type Keys = Partial<TennisYou> & { to?: [number, number]; still?: boolean };

async function page(room: Hall, i: number, fps: number, good: number) {
  vi.resetModules();
  await import('../venues');
  const [G, N, T, C, W, F, A] = await Promise.all([import('../tennisGame'), import('../tennisNet'), import('../together'), import('../crowdSim'), import('../world'), import('../fieldPlay'), import('../arena')]);
  const { initialPlayer } = await import('../runner');
  C.people.length = 0;
  F.joinGames();
  const outs: string[] = [];
  const together = T.makeTogether(N.tennisTogether, {
    options: lineTo(room),
    later: (f, s) => room.after(s, f),
    over: (won) => outs.push(won ? 'won' : 'lost'),
    out: () => outs.push('out'),
  });
  const { tennis } = G;
  const { arena } = A;
  const r = mulberry(70 + i);
  const s = initialPlayer();
  const me = { x: 0, z: 0, vx: 0, vz: 0, aimX: 0, aimY: 0 };
  const dt = 1 / fps;
  /** what this one's seen */
  const seen = { banners: [] as string[], jumps: [] as number[], reach: [] as number[], shots: new Set<string>(), faults: 0 };
  let banner = 0;
  let last: object | null = null;
  let mind = { from: null as object | null, wait: 0, off: 0, shot: 0 };
  /** Where a ball coming at you is best met: its flight run on, near enough, to waist height after it's bounced */
  const meet = (): [number, number] | null => {
    const f = { ...tennis.flight! };
    for (let t = 0; t < 3; t += 1 / 60) {
      f.vh -= (9.81 + f.spin * 5.5 * (f.bounces ? 0.4 : 1)) / 60;
      f.u += f.vu / 60;
      f.v += f.vv / 60;
      f.h += f.vh / 60;
      if (f.h < 0.05 && f.vh < 0) {
        if (f.bounces++) break;
        f.vh *= -0.7;
        f.vu *= 0.85;
        f.vv *= 0.85;
      }
      if (f.bounces === 1 && (f.vh < 0.5 || f.u < -L - 1)) break;
    }
    return [f.u - 0.4, f.v - 0.5];
  };
  const p = { G, tennis, arena, together, outs, seen, me, dt, owed: 0, asleep: false, script: null as Keys | null, W, C, frame: () => {} };
  p.frame = () => {
    if (!tennis.on) return;
    if (tennis.placeYou) {
      Object.assign(me, { x: tennis.placeYou.x, z: tennis.placeYou.z, vx: 0, vz: 0 });
      tennis.placeYou = null;
    }
    const f = tennis.flight;
    const k: Keys = { f: false, q: false, lob: false, cancel: false, ...p.script };
    if (!p.script) {
      if (tennis.phase === 'serve' && tennis.server === 'you') {
        k.f = !tennis.toss ? tennis.t > 0.6 : G.tossQuality(tennis.toss) > 0.5 + good * 0.45 && tennis.toss.vh < 1;
      } else if (tennis.phase === 'rally' && f?.by === 'them') {
        if (mind.from !== f) mind = { from: f, wait: 0.12 + r() * 0.25, off: (r() - 0.5) * (1 - good) * 3, shot: r() };
        mind.wait -= dt;
        if (mind.wait < 0) {
          const at = meet();
          if (at) k.to = [at[0], at[1] + mind.off];
          if (mind.wait > -dt) {
            k.f = mind.shot < 0.55 || mind.shot > 0.85;
            k.q = mind.shot > 0.7;
            k.lob = mind.shot > 0.55 && mind.shot < 0.62;
            me.aimX = r() * 2 - 1;
            me.aimY = r() * 1.6 - 0.6;
          }
        }
      } else if (tennis.phase === 'rally') k.to = [-L - 0.4, 0];
    }
    const want = k.to ? G.tennisToWorld(...k.to) : null;
    const d = want ? Math.hypot(want[0] - me.x, want[1] - me.z) : 0;
    const sp = want ? Math.min(arena.run, d * 9) : 0;
    const [wx, wz] = want && d > 0.02 ? [((want[0] - me.x) / d) * sp, ((want[1] - me.z) / d) * sp] : [0, 0];
    me.vx += (wx - me.vx) * Math.min(1, dt * 12);
    me.vz += (wz - me.vz) * Math.min(1, dt * 12);
    me.x += me.vx * dt;
    me.z += me.vz * dt;
    const keep = G.tennisKeep(me.x, me.z);
    if (keep) [me.x, me.z] = keep;
    const y = W.floorAt(me.x, me.z).y;
    G.stepTennis(dt, { ...me, y, f: !!k.f, q: !!k.q, lob: !!k.lob, cancel: !!k.cancel, aimX: k.aimX ?? me.aimX, aimY: k.aimY ?? me.aimY });
    if (p.script) Object.assign(p.script, { f: false, q: false, lob: false });
    arena.poseT += dt;
    tennis.shoved = null;
    Object.assign(s, { x: me.x, y, z: me.z });
    C.stepCrowd(dt, s, () => true);
    if (tennis.banner && tennis.banner.id !== banner) {
      banner = tennis.banner.id;
      seen.banners.push(tennis.banner.text);
    }
    if (tennis.flight && tennis.flight !== last) {
      last = tennis.flight;
      seen.shots.add(tennis.flight.shot);
      if (tennis.flight.by === 'them' && G.tennisInside.real() && !tennis.flight.serve) {
        // how far the ball had to be put right as word came of it; and how far off them it was hit
        seen.jumps.push(Math.hypot(...(tennis.ball!.shift ?? [0, 0, 0])));
        seen.reach.push(Math.hypot(tennis.ball!.x - tennis.opp!.x, tennis.ball!.z - tennis.opp!.z));
      }
    }
  };
  return p;
}
type Page = Awaited<ReturnType<typeof page>>;

let rnd = mulberry(1);
beforeEach(() => {
  rnd = mulberry(21);
  vi.spyOn(Math, 'random').mockImplementation(() => rnd());
});
afterEach(() => vi.restoreAllMocks());

async function pair(lags: [number, number], fps: [number, number] = [60, 60], good: [number, number] = [0.9, 0.6]) {
  const room = new Hall([...lags, 0.05, 0.05]);
  const pages: Page[] = [];
  for (let i = 0; i < 2; i++) pages.push(await page(room, i, fps[i], good[i]));
  const run = (s: number, done?: () => boolean, each?: () => void) => {
    const end = room.t + s;
    while (room.t < end) {
      if (done?.()) return true;
      room.tick(1 / 120);
      for (const p of pages) {
        if (p.asleep) continue;
        p.owed += 1 / 120;
        while (p.owed >= p.dt - 1e-9) {
          p.owed -= p.dt;
          p.frame();
        }
      }
      each?.();
    }
    return done ? done() : true;
  };
  pages.forEach((p, i) => p.together.sit('ABC234', i as Seat, 2, ['Teal', 'Amber']));
  expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
  return { room, pages, a: pages[0], b: pages[1], run };
}
/** how it stands, the first of them's first */
const stands = (p: Page, i: number) => {
  const { points: q, games: g, server, winner, faults } = p.tennis;
  const s = [q.you, q.them, g.you, g.them, server === 'you' ? 0 : 1, winner === null ? -1 : winner === 'you' ? 0 : 1];
  return (i ? [s[1], s[0], s[3], s[2], 1 - s[4], s[5] < 0 ? -1 : 1 - s[5]] : s).concat(faults).join();
};
const both = (pages: Page[]) => pages.map(stands);
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);

describe('tennis with somebody else', () => {
  it.each([
    ['near', [0.05, 0.07], [60, 60]],
    ['a long way off', [0.22, 0.28], [60, 75]],
  ] as [string, [number, number], [number, number]][])('%s: a whole match, the same at both ends', async (how, lags, fps) => {
    const { room, pages, a, b, run } = await pair(lags, fps);
    expect([a.tennis.name, b.tennis.name]).toEqual(['Amber', 'Teal']);
    let points = 0;
    let was = '';
    let bad = 0;
    const over = run(900, () => pages.every((p) => p.tennis.phase === 'over'), () => {
      // stood ready to serve, they've the same score, and the same server
      if (pages.every((p) => p.tennis.phase === 'serve' && p.tennis.t > 0.5)) {
        const [x, y] = both(pages);
        if (x !== y) bad++;
        if (x !== was) points++;
        was = x;
      }
      for (const p of pages) if (!Number.isFinite(p.tennis.ball!.x + p.tennis.opp!.x + p.tennis.opp!.yaw + p.tennis.opp!.hop)) throw new Error('somebody’s nowhere');
    });
    expect(over, both(pages).join(' / ')).toBe(true);
    expect(bad).toBe(0);
    expect(both(pages)[0]).toBe(both(pages)[1]);
    expect(points).toBeGreaterThan(8);
    const jumps = pages.flatMap((p) => p.seen.jumps);
    const reach = pages.flatMap((p) => p.seen.reach);
    console.log(`tennis, ${how}: ${a.tennis.games.you}–${a.tennis.games.them} in ${room.t.toFixed(0)} s, ${points} points, ${jumps.length} shots put back; put right by ${mean(jumps).toFixed(2)} m (${Math.max(...jumps).toFixed(2)} at worst), hit ${mean(reach).toFixed(2)} m off them (${Math.max(...reach).toFixed(2)}); ${(room.said / room.t / 2).toFixed(0)} messages a second each, ${(room.chars / room.said).toFixed(0)} characters; ${[...a.seen.shots].join(' ')}`);
    expect(jumps.length).toBeGreaterThan(25);
    // the ball's with them, near enough, as you hear they've hit it; and by their racket
    expect(mean(jumps)).toBeLessThan(0.45);
    expect(mean(reach)).toBeLessThan(1.3);
  }, 60_000);

  /** Both stood on court, doing only as they're told, with the first to serve */
  async function stood(lags: [number, number] = [0.06, 0.08]) {
    const m = await pair(lags);
    for (const p of m.pages) p.script = {};
    expect(m.run(8, () => m.pages.every((p) => p.tennis.phase === 'serve' && p.tennis.t > 0.3))).toBe(true);
    /** A serve that's struck well, down the middle of the box */
    const serve = (p: Page) => {
      p.script = { f: true, aimX: 0, aimY: 0 };
      expect(m.run(1, () => !!p.tennis.toss)).toBe(true);
      expect(m.run(2, () => !!p.tennis.toss && p.G.tossQuality(p.tennis.toss) > 0.97)).toBe(true);
      p.script.f = true;
      expect(m.run(0.3, () => p.tennis.phase === 'rally')).toBe(true);
      p.script = {};
    };
    return { ...m, serve };
  }

  it('one serves, and the other sees them toss it and swing as it’s struck', async () => {
    const { a, b, run, serve } = await stood();
    expect([a.tennis.server, b.tennis.server]).toEqual(['you', 'them']);
    // (out of the way of it)
    b.script = { to: [-L - 3, -5] };
    let tossed = 0;
    const watch = () => {
      if (b.tennis.phase === 'serve' && b.tennis.toss) tossed = Math.max(tossed, b.tennis.toss.h);
    };
    serve(a);
    watch();
    expect(run(0.5, () => b.tennis.phase === 'rally', watch)).toBe(true);
    const f = b.tennis.flight!;
    expect(f).toMatchObject({ by: 'them', serve: true, shot: 'serve' });
    // off their racket, over their head, with their arm up at it
    const w = b.tennis.opp!;
    expect(b.tennis.ball!.y - w.y).toBeGreaterThan(2);
    expect(Math.hypot(b.tennis.ball!.x - w.x, b.tennis.ball!.z - w.z)).toBeLessThan(1);
    expect(w.play!.move).toBe('serve');
    // it's the same ball, going to the same place, the other way round
    const g = a.tennis.flight!;
    for (const [x, y] of [[f.vu, -g.vu], [f.vv, -g.vv], [b.tennis.landing!.u, -a.tennis.landing!.u], [b.tennis.landing!.v, -a.tennis.landing!.v]]) expect(x).toBeCloseTo(y, 2);
    // nobody gets to it: an ace, as they both have it, once
    expect(run(4, () => [a, b].every((p) => p.tennis.phase === 'point'))).toBe(true);
    expect(both([a, b])).toEqual(['1,0,0,0,0,-1,0', '1,0,0,0,0,-1,0']);
    expect(a.seen.banners.some((x) => x.startsWith('Ace!'))).toBe(true);
  });

  it('a ball you’ve hit is held up on its way, no more than it takes; one coming to you never is', async () => {
    const { a, b, run, serve } = await stood([0.15, 0.2]);
    b.script = { to: [-L - 0.6, 0] };
    serve(a);
    const owed = a.G.tennisInside.owed();
    expect(owed).toBeGreaterThan(0.25);
    expect(owed).toBeLessThan(0.45);
    expect(b.G.tennisInside.owed()).toBe(0);
    // it's stopped being held up by the time it gets to them, and never goes backwards
    let u = -Infinity;
    run(3, () => a.tennis.flight?.by !== 'you' || a.tennis.phase !== 'rally' || a.tennis.flight.bounces > 0, () => {
      if (a.tennis.flight?.by !== 'you' || a.tennis.phase !== 'rally') return;
      expect(a.tennis.flight.u).toBeGreaterThanOrEqual(u);
      u = a.tennis.flight.u;
    });
    run(0.4, () => a.tennis.flight?.by !== 'you' || a.tennis.phase !== 'rally');
    expect(a.G.tennisInside.owed()).toBeLessThan(0.05);
  });

  it('it’s for whoever it’s hit to to say what became of it: out here but in there, it’s in', async () => {
    const { a, b, run } = await stood();
    // (the ball, as the first of them has it, a hair over the line; and as the other does, on it)
    b.script = { to: [-L - 3, -5] };
    a.script = { f: true };
    expect(run(1, () => !!a.tennis.toss)).toBe(true);
    a.script = {};
    expect(run(2, () => !!a.tennis.toss && a.G.tossQuality(a.tennis.toss) > 0.97)).toBe(true);
    a.script.f = true;
    expect(run(0.5, () => b.tennis.phase === 'rally')).toBe(true);
    a.tennis.flight!.vu *= 1.6;
    run(0.9);
    expect(a.tennis.flight!.bounces).toBeGreaterThan(0);
    expect(run(3, () => [a, b].every((p) => p.tennis.phase === 'point'))).toBe(true);
    expect(both([a, b])).toEqual(['1,0,0,0,0,-1,0', '1,0,0,0,0,-1,0']);
    expect([...a.seen.banners, ...b.seen.banners].some((x) => /Fault|Out|Long/.test(x))).toBe(false);
  });

  it('two faults and it’s the other’s point, on both', async () => {
    const { a, b, run, serve } = await stood();
    for (let k = 0; k < 2; k++) {
      expect(run(4, () => [a, b].every((p) => p.tennis.phase === 'serve' && p.tennis.t > 0.3))).toBe(true);
      expect([a.tennis.faults, b.tennis.faults]).toEqual([k, k]);
      serve(a);
      // (into the net, as they both have it)
      expect(run(0.4, () => b.tennis.phase === 'rally')).toBe(true);
      for (const p of [a, b]) Object.assign(p.tennis.flight!, { h: 0.5, vh: 0 });
      expect(run(3, () => [a, b].every((p) => p.tennis.phase === 'point'))).toBe(true);
    }
    expect(both([a, b])).toEqual(['0,1,0,0,0,-1,0', '0,1,0,0,0,-1,0']);
    expect(b.seen.banners.some((x) => x.startsWith('Double fault'))).toBe(true);
  });

  it('nobody can keep the other waiting for a serve', async () => {
    const { a, b, run } = await stood();
    a.script = b.script = {};
    expect(run(16, () => [a, b].every((p) => p.tennis.phase === 'rally'))).toBe(true);
  });

  it('they go, and the computer has their place, wherever it had got to', async () => {
    for (const when of ['serve', 'rally'] as const) {
      const { room, a, b, run, pages } = await pair([0.05, 0.07]);
      expect(run(60, () => pages.every((p) => p.tennis.points.you + p.tennis.points.them >= 2))).toBe(true);
      // (as it's on its way to the one who goes)
      expect(run(60, () => (when === 'serve' ? a.tennis.phase === 'serve' && a.tennis.t > 0.3 : a.tennis.phase === 'rally' && a.tennis.flight?.by === 'you'))).toBe(true);
      room.shut.add(1);
      room.cut(1);
      b.asleep = true;
      run(0.5);
      expect(a.G.tennisInside.real()).toBe(false);
      expect(a.tennis.name).not.toBe('Amber');
      const { you, them } = a.tennis.games;
      expect(run(500, () => a.tennis.games.you + a.tennis.games.them > you + them), `${when}: ${stands(a, 0)} ${a.tennis.phase}`).toBe(true);
      // done with, it's the ordinary game again
      a.G.endTennis();
      run(0.2);
      expect(a.outs).toContain('out');
      expect(a.tennis.together).toBe(false);
      expect(a.G.tennisInside.net()).toBeNull();
      vi.restoreAllMocks();
      vi.spyOn(Math, 'random').mockImplementation(() => rnd());
    }
  }, 60_000);

  it('dropped for a moment, they’re back in it as it stands', async () => {
    const { room, a, run, pages } = await pair([0.05, 0.07]);
    expect(run(60, () => pages.every((p) => p.tennis.points.you + p.tennis.points.them >= 2))).toBe(true);
    room.cut(1);
    run(0.3);
    expect(a.G.tennisInside.real()).toBe(false);
    expect(run(20, () => a.G.tennisInside.real())).toBe(true);
    run(1.5);
    expect(both(pages)[0]).toBe(both(pages)[1]);
    expect(run(900, () => pages.every((p) => p.tennis.phase === 'over')), both(pages).join(' / ')).toBe(true);
    expect(both(pages)[0]).toBe(both(pages)[1]);
  }, 60_000);

  it('both ask for another, and it’s the other’s serve; and it’s a match like the first', async () => {
    const { a, b, run, pages } = await stood();
    for (const p of pages) Object.assign(p.tennis, { winner: p === a ? 'you' : 'them', games: p === a ? { you: 3, them: 1 } : { you: 1, them: 3 }, phase: 'over', t: 0 });
    a.together.again();
    run(1);
    expect(a.together.asked()).toBe(true);
    expect(a.tennis.phase).toBe('over');
    b.together.again();
    expect(run(2, () => pages.every((p) => p.tennis.phase === 'serve'))).toBe(true);
    expect([a.tennis.server, b.tennis.server]).toEqual(['them', 'you']);
    expect(both(pages)).toEqual(['0,0,0,0,1,-1,0', '0,0,0,0,1,-1,0']);
    // and it stays so, with everything that was on its way heard; and is played
    run(2);
    expect(pages.map((p) => p.tennis.winner)).toEqual([null, null]);
    expect(both(pages)).toEqual(['0,0,0,0,1,-1,0', '0,0,0,0,1,-1,0']);
    for (const p of pages) p.script = null;
    expect(run(900, () => pages.every((p) => p.tennis.phase === 'over')), both(pages).join(' / ')).toBe(true);
    expect(both(pages)[0]).toBe(both(pages)[1]);
  }, 60_000);

  it.each([0, 1])('nothing the other page says can break yours, whatever it is (%i)', async (i) => {
    const { pages, run } = await stood();
    const x = pages[i];
    x.script = null;
    run(1);
    const r = mulberry(77 + i);
    const fine = () => {
      const b = x.tennis.ball!;
      const w = x.tennis.opp!;
      return [b.x, b.y, b.z, x.me.x, x.me.z, w.x, w.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e5);
    };
    expect(x.tennis.on).toBe(true);
    for (let n = 0; n < 12000 && x.tennis.on; n++) {
      x.G.hearTennis(anything(r, [1, 2, 3, 4, 4, 5, 6, 7]), r() * 0.5);
      if (n % 3 === 0) x.frame();
      if (!fine()) throw new Error(`lost, ${n} messages in`);
    }
    for (let n = 0; n < 240; n++) x.frame();
    expect(fine()).toBe(true);
    x.together.leave();
    expect(x.tennis.on).toBe(false);
    for (let n = 0; n < 60; n++) x.frame();
  });
});
