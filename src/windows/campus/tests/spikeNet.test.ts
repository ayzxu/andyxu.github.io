/* Spikeball between people (spikeNet.ts, together.ts, and spikeballGame.ts
   with others in it): whole games, two to four pages of them, each with
   modules of its own and somebody (a bot) at its keys, and a pretend match
   room between them that takes its time. They all see the same game. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Seat } from '../duelProtocol';
import type { LawnYou } from '../spikeballGame';
import type { TeamGame } from '../together';
import { anything } from './anything';
import { Hall, lineTo } from './matchRoom';
import { mulberry } from './seeded';

/* --- A page, and somebody at it ---------------------------------------------------------------------- */

async function page(room: Hall, i: number, fps: number) {
  vi.resetModules();
  await import('../venues');
  const [G, N, T, C, B, W, A, L] = await Promise.all([import('../spikeballGame'), import('../spikeNet'), import('../together'), import('../crowdSim'), import('../ballPhysics'), import('../world'), import('../arena'), import('../lawn')]);
  const { initialPlayer } = await import('../runner');
  C.people.length = 0;
  B.balls.length = 0;
  G.joinSpike();
  const { spike } = G;
  const { arena } = A;
  const g = G.spikeTesting.state();
  const outs: string[] = [];
  /** what this one's seen: how far the ball had to be put right as word came of each touch, how far off them it was, and what's been said */
  const seen = { jumps: [] as number[], reach: [] as number[], banners: [] as string[], ready: [] as boolean[], through: [] as boolean[], touches: new Set<number>() };
  const after: { k: number; at: number }[] = [];
  const heard: TeamGame = {
    ...N.spikeTogether,
    hear: (d, by, ago) => {
      const was = g.fly;
      const before = d[0] === 2 ? g.npc.map((w) => [w.play!.move, w.play!.t] as const) : [];
      N.spikeTogether.hear(d, by, ago);
      if (d[0] !== 2 || !g.fly || g.fly === was || d[3] === 0) return;
      seen.jumps.push(Math.hypot(...(spike.ball!.shift ?? [0, 0, 0])));
      seen.reach.push(Math.hypot(g.fly.x - g.npc[g.last].x, g.fly.z - g.npc[g.last].z));
      seen.touches.add(d[2]);
      // (their arms were on their way to it already, and had got nearly there)
      const [move, t] = before[g.last];
      seen.ready.push(['bump', 'set', 'slap', 'spike', 'dive'].includes(move) && t > -0.25 && t < 0.3);
      after.push({ k: g.last, at: room.t });
    },
  };
  const together = T.makeTogether(heard, {
    options: lineTo(room),
    later: (f, s) => room.after(s, f),
    over: (won) => outs.push(won ? 'won' : 'lost'),
    out: () => outs.push('out'),
  });
  const r = mulberry(30 + i);
  const court = L.lawnCourts().spike!;
  const me = { x: court.x - 6, z: court.z, vx: 0, vz: 0 };
  const s = initialPlayer();
  const dt = 1 / fps;
  let mind = { cue: null as object | null, wait: 0, slack: 0, pressed: false };
  let cool = 0;
  let last = 0;
  let banner = 0;
  const p = { G, spike, g, arena, together, outs, seen, me, dt, owed: 0, asleep: false, still: false, press: false, slack: 0.16, frame: () => {} };
  p.frame = () => {
    if (spike.placeYou) {
      Object.assign(me, { x: spike.placeYou.x, z: spike.placeYou.z, vx: 0, vz: 0 });
      spike.placeYou = null;
    }
    const ball = spike.ball!;
    const y = W.groundAt(me.x, me.z);
    const h = ball.y - y;
    let hit = p.press;
    p.press = false;
    cool -= dt;
    if (spike.on && !p.still) {
      if (spike.phase === 'serve' && spike.serving === 'you') {
        if (cool <= 0 && ((h < 1.02 && r() < 3 * dt) || (h > 1.05 && h < 1.35 && ball.y < last))) [hit, cool] = [true, 0.35];
      } else if (spike.phase === 'rally' && spike.cue?.who === 'you') {
        // (pressed about as it gets to them: sometimes a bit before)
        if (mind.cue !== spike.cue) mind = { cue: spike.cue, wait: 0, slack: r() * p.slack, pressed: false };
        if (!mind.pressed && spike.cue.t < 0.04 + mind.slack) hit = mind.pressed = true;
      }
    }
    last = ball.y;
    // your legs: run to your ball, walked back between points (Ballgames.tsx)
    const to = arena.steer.on ? arena.steer : spike.pull;
    const k = Math.min(1, dt * 11);
    me.vx += (to.vx - me.vx) * k;
    me.vz += (to.vz - me.vz) * k;
    me.x += me.vx * dt;
    me.z += me.vz * dt;
    const keep = G.spikeKeep(me.x, me.z);
    if (keep) [me.x, me.z] = keep;
    const you: LawnYou = { x: me.x, y: W.groundAt(me.x, me.z), z: me.z, vx: me.vx, vz: me.vz, up: 0, airborne: false, facing: Math.atan2(-(court.x - me.x), -(court.z - me.z)), hit, alt: false, hitHeld: hit, aimX: r() * 2 - 1, aimY: r() * 1.4 - 0.3 };
    G.stepSpike(dt, you);
    arena.poseT += dt;
    Object.assign(s, { x: me.x, y: you.y, z: me.z });
    C.stepCrowd(dt, s, () => true);
    // (and a moment on they're still at it: following through, not stood there)
    while (after.length && room.t > after[0].at + 0.12) seen.through.push(['bump', 'set', 'slap', 'spike', 'dive'].includes(g.npc[after.shift()!.k].play!.move));
    if (spike.banner && spike.banner.id !== banner) {
      banner = spike.banner.id;
      seen.banners.push(spike.banner.text);
    }
  };
  return p;
}
type Page = Awaited<ReturnType<typeof page>>;

let rnd = mulberry(1);
beforeEach(() => {
  rnd = mulberry(Number(process.env.SEED ?? 5));
  vi.spyOn(Math, 'random').mockImplementation(() => rnd());
});
afterEach(() => vi.restoreAllMocks());

async function meet(lags: number[], fps: number[] = []) {
  const room = new Hall(lags.concat([0.05, 0.05, 0.05]).slice(0, 4));
  const pages: Page[] = [];
  for (let i = 0; i < lags.length; i++) pages.push(await page(room, i, fps[i] ?? 60));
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
  return { room, pages, run };
}
const NAMES = ['Teal', 'Amber', 'Green', 'Violet'];
const sit = (pages: Page[]) => pages.forEach((p, i) => p.together.sit('ABC234', i as Seat, pages.length, NAMES));
/** the score as the first side has it (seats 0 and 2 are one side, 1 and 3 the other) */
const scoreOf = (p: Page, i: number) => (i % 2 ? [p.spike.score.them, p.spike.score.us] : [p.spike.score.us, p.spike.score.them]);
/** how it stands, for everyone: the score, whose serve (by place), a second serve, and who's next */
const stands = (p: Page, i: number) => (!p.G.spikeTesting.net() ? 'gone' : [...scoreOf(p, i), p.G.spikeTesting.known(p.g.server), p.g.faults, ...p.g.next.map(p.G.spikeTesting.known).sort()].join());
const total = (p: Page) => p.spike.score.us + p.spike.score.them;
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
const how = (pages: Page[]) => pages.map((p, i) => `${p.spike.phase} ${stands(p, i)}`).join(' / ');

describe('spikeball with other people', () => {
  it.each([
    ['two of you, with a computer each', [0.05, 0.08], [60, 60]],
    ['three of you', [0.06, 0.04, 0.1], [60, 75, 60]],
    ['four of you', [0.05, 0.09, 0.07, 0.04], [60, 60, 60, 90]],
    ['four of you, a long way apart', [0.18, 0.09, 0.25, 0.14], [60, 45, 60, 60]],
  ])('%s: a whole game, the same on every page', async (name, lags, fps) => {
    const { room, pages, run } = await meet(lags, fps);
    sit(pages);
    expect(run(9, () => pages.every((p) => p.together.playing()))).toBe(true);
    let bad = 0;
    let rallies = 0;
    let was = '';
    const over = run(700, () => pages.every((p) => p.spike.phase === 'over'), () => {
      // with everybody ready for the serve, they've the same score, and the same server
      if (pages.every((p) => p.spike.phase === 'serve' && p.g.t > 0.4)) {
        const s = pages.map(stands);
        if (new Set(s).size > 1) bad++;
        if (s[0] !== was) rallies++;
        was = s[0];
      }
      for (const p of pages) for (const w of p.g.npc) if (!Number.isFinite(w.x + w.z + w.yaw + w.hop)) throw new Error('somebody’s nowhere');
    });
    const jumps = pages.flatMap((p) => p.seen.jumps);
    const reach = pages.flatMap((p) => p.seen.reach);
    const share = (x: boolean[]) => x.filter(Boolean).length / Math.max(1, x.length);
    const [ready, through] = [share(pages.flatMap((p) => p.seen.ready)), share(pages.flatMap((p) => p.seen.through))];
    console.log(`spikeball, ${name}: ${scoreOf(pages[0], 0).join('–')} in ${room.t.toFixed(0)} s, ${rallies} rallies, ${(jumps.length / rallies / pages.length).toFixed(1)} touches heard in each; put right by ${mean(jumps).toFixed(2)} m (${Math.max(...jumps).toFixed(2)} at worst), hit ${mean(reach).toFixed(2)} m off them (${Math.max(...reach).toFixed(2)}); ${(room.said / room.t / pages.length).toFixed(0)} messages a second each, ${(room.chars / room.said).toFixed(0)} characters; arms there in time ${(ready * 100).toFixed(0)}%, and through it ${(through * 100).toFixed(0)}%; not the same ${bad}`);
    expect(over, how(pages)).toBe(true);
    expect(bad).toBe(0);
    expect(new Set(pages.map(stands)).size).toBe(1);
    expect(new Set(pages.map((p, i) => scoreOf(p, i).join())).size).toBe(1);
    // it's the same people playing: everyone's heard of touches by everyone else who's a person
    pages.forEach((p, i) => pages.forEach((_, j) => i !== j && expect([...p.seen.touches], `${i} of ${j}`).toContain([0, 2, 1, 3][j])));
    expect(mean(jumps)).toBeLessThan(0.25);
    expect(ready).toBeGreaterThan(0.85);
    expect(through).toBeGreaterThan(0.95);
    expect(room.said / room.t / pages.length).toBeLessThan(25);
  }, 60_000);

  it('it’s won by timing: whoever presses nearer the moment, not whoever’s luckier', async () => {
    let won = 0;
    for (let n = 0; n < 2; n++) {
      rnd = mulberry(40 + n);
      const { pages, run } = await meet([0.05, 0.05, 0.05, 0.05]);
      pages.forEach((p, i) => (p.slack = i % 2 ? 0.3 : 0.1));
      sit(pages);
      expect(run(700, () => pages.every((p) => p.spike.phase === 'over')), how(pages)).toBe(true);
      if (pages[0].spike.winner === 'us') won++;
    }
    expect(won).toBe(2);
  }, 60_000);

  /* --- one thing at a time ------------------------------------------------------------------------ */

  /** Four of you in the middle of a rally, all stood still: seat 0's popped it up (seats 0 and 2 are partners), to come down by seat 2 */
  async function popped() {
    const m = await meet([0.05, 0.06, 0.07, 0.05]);
    sit(m.pages);
    expect(m.run(9, () => m.pages.every((p) => p.together.playing()))).toBe(true);
    expect(m.run(60, () => m.pages[2].spike.phase === 'rally' && m.pages[2].g.plan?.k === 0 && m.pages[2].g.last === 1 && m.pages[2].g.netHits === 0 && (m.pages[2].spike.cue?.t ?? 0) > 0.5)).toBe(true);
    for (const p of m.pages) p.still = true;
    return m;
  }

  it('nobody plays it: it’s for whoever it was meant for to say it’s down, and it’s the once', async () => {
    const { pages, run } = await popped();
    const n = pages.map(total);
    const us = scoreOf(pages[0], 0);
    // (pressing nothing, and stood off it)
    const off = (p: Page) => Object.assign(p.me, { x: p.g.cx + 6, z: p.g.cz });
    expect(run(4, () => pages.every((p) => p.spike.phase === 'point'), () => pages.forEach(off)), how(pages)).toBe(true);
    pages.forEach((p, i) => expect(total(p)).toBe(n[i] + 1));
    pages.forEach((p, i) => expect(scoreOf(p, i)).toEqual([us[0], us[1] + 1]));
    run(1);
    expect(new Set(pages.map(stands)).size).toBe(1);
    expect(pages.map((p) => p.seen.banners[p.seen.banners.length - 1].split(' · ')[0])).toEqual(Array(4).fill('Dropped it'));
  });

  it('two of a side go for the same ball: it’s one touch, and the same one on every page', async () => {
    const { pages, run } = await meet([0.08, 0.06, 0.09, 0.05]);
    sit(pages);
    // (both sides' first ball off the net: it's either partner's; whoever it isn't meant for goes as well)
    let both = 0;
    const fly = (p: Page) => [p.g.fly!.vx, p.g.fly!.vy].map((v) => v.toFixed(1)).join();
    for (let k = 0; k < 14 && both < 4; k++) {
      expect(run(80, () => pages.every((p) => p.spike.phase === 'rally' && p.g.netHits === 1 && p.g.touches === 0))).toBe(true);
      const [i, j] = pages[0].g.side === 0 ? [0, 2] : [1, 3];
      const n = pages.map((p) => p.G.spikeStats.touches);
      // both hands to it, at the same instant, before either's been heard
      const f = pages[i].g.fly!;
      const at = { x: f.x, y: Math.max(f.y, pages[i].g.gy + 1.1), z: f.z, vx: 0, vy: -1, vz: 0, spin: 0 };
      const live = [i, j].map((q) => {
        pages[q].g.fly = { ...at };
        return pages[q].G.spikeTesting.touch(0, 'pop');
      });
      expect(live).toEqual([true, true]);
      run(0.35);
      if (pages.some((p) => p.spike.phase !== 'rally')) continue;
      both++;
      expect(new Set(pages.map((p) => p.G.spikeTesting.known(p.g.last))).size, how(pages)).toBe(1);
      expect(new Set(pages.map((p) => p.g.touches)).size).toBe(1);
      expect(new Set(pages.map((p) => p.g.fly!.vx.toFixed(1))).size, pages.map(fly).join(' / ')).toBe(1);
      expect(n.length).toBe(4);
    }
    expect(both).toBe(4);
    expect(run(700, () => pages.every((p) => p.spike.phase === 'over')), how(pages)).toBe(true);
    expect(new Set(pages.map(stands)).size).toBe(1);
  }, 60_000);

  it('a ball saved at the last moment’s saved, though it’s down already where it was meant to go', async () => {
    const { pages, run } = await meet([0.08, 0.06, 0.12, 0.05]);
    sit(pages);
    expect(run(80, () => pages.every((p) => p.spike.phase === 'rally' && p.g.netHits === 1 && p.g.touches === 0 && p.g.plan) && pages[0].g.side === 0)).toBe(true);
    for (const p of pages) p.still = true;
    // meant for one of them, who leaves it; it's a hair off the grass as the other gets a hand to it
    const [due, other] = pages[0].g.plan!.k === 0 ? [pages[0], pages[2]] : [pages[2], pages[0]];
    const off = (p: Page) => Object.assign(p.me, { x: p.g.cx + 7, z: p.g.cz });
    expect(run(3, () => !!due.G.spikeTesting.dead(), () => [due, other].forEach(off)), how(pages)).toBe(true);
    expect(due.spike.phase).toBe('rally');
    expect(other.G.spikeTesting.dead()).toBeNull();
    expect(other.G.spikeTesting.touch(0, 'pop')).toBe(true);
    run(0.3);
    for (const p of pages) expect([p.spike.phase, p.g.touches, p.G.spikeTesting.dead()]).toEqual(['rally', 1, null]);
  });

  it('nobody can keep the rest waiting for a serve', async () => {
    const { pages, run } = await meet([0.05, 0.05, 0.05, 0.05]);
    for (const p of pages) p.still = true;
    sit(pages);
    expect(run(24, () => pages.every((p) => p.spike.phase === 'rally' || p.g.faults > 0))).toBe(true);
  });

  it('goes on when somebody drops out, the computer in their place, whoever was running it; and has them back', async () => {
    const { room, pages, run } = await meet([0.05, 0.07, 0.06]);
    const [a, b, c] = pages;
    sit(pages);
    expect(run(9, () => pages.every((p) => p.together.playing()))).toBe(true);
    expect(run(200, () => total(b) >= 3)).toBe(true);
    // the one running it's cut off, in the middle of a rally; and back in a moment
    expect(run(60, () => pages.every((p) => p.spike.phase === 'rally' && p.g.fly))).toBe(true);
    room.cut(0);
    run(0.3);
    expect([b, c].map((p) => p.G.spikeTesting.net()!.runs)).toEqual([true, false]);
    expect(run(20, () => room.socks[0] !== null)).toBe(true);
    run(2.5);
    expect(new Set(pages.map(stands)).size, how(pages)).toBe(1);
    const n = total(b);
    expect(run(200, () => pages.every((p) => total(p) >= n + 3)), how(pages)).toBe(true);
    // gone for good
    expect(run(60, () => pages.every((p) => p.spike.phase === 'rally' && p.g.fly))).toBe(true);
    room.shut.add(0);
    room.cut(0);
    a.asleep = true;
    run(1);
    expect(b.spike.them).not.toContain('Teal');
    const m = total(b);
    expect(run(200, () => total(b) >= m + 2 && total(c) >= m + 2), how(pages)).toBe(true);
    expect(scoreOf(b, 1)).toEqual(scoreOf(c, 2));
    // and somebody leaves of their own accord
    c.G.endSpike();
    run(1);
    expect(c.outs).toContain('out');
    expect(b.G.spikeTesting.net()!.who.filter((x) => x === 'them')).toHaveLength(0);
    const o = total(b);
    expect(run(200, () => b.spike.phase === 'over' || total(b) >= o + 2)).toBe(true);
    // the ordinary game's as it was, after
    b.G.endSpike();
    expect(b.spike.together).toBe(false);
    b.G.startSpike(b.me.x, b.me.z);
    expect(b.G.spikeTesting.net()).toBeNull();
    for (const x of [b.spike.mate, b.spike.them]) for (const y of NAMES) expect(x).not.toContain(y);
    expect(run(30, () => b.spike.phase === 'rally')).toBe(true);
  }, 60_000);

  it('all ask for another, and it’s a game like the first, the other side’s serve', async () => {
    const { pages, run } = await meet([0.05, 0.08], [60, 60]);
    sit(pages);
    expect(run(700, () => pages.every((p) => p.spike.phase === 'over'))).toBe(true);
    run(8);
    expect([...pages.map((p) => p.outs[0])].sort()).toEqual(['lost', 'won']);
    pages[0].together.again();
    run(1);
    expect(pages.map((p) => p.spike.phase)).toEqual(['over', 'over']);
    pages[1].together.again();
    expect(run(3, () => pages.every((p) => p.spike.phase !== 'over'))).toBe(true);
    run(1);
    expect(pages.map(stands)).toEqual(['0,0,0,0,1,2', '0,0,0,0,1,2']);
    expect(run(700, () => pages.every((p) => p.spike.phase === 'over')), how(pages)).toBe(true);
    expect(new Set(pages.map(stands)).size).toBe(1);
  }, 60_000);

  // (whoever runs things, and whoever doesn't: they go by different things)
  it.each([0, 1])('nothing the other page says can break yours, whatever it is (%i)', async (i) => {
    const { pages, run } = await meet([0.04, 0.04]);
    sit(pages);
    run(14);
    const x = pages[i];
    const r = mulberry(77 + i);
    expect(x.spike.on).toBe(true);
    const fine = () => {
      const b = x.spike.ball!;
      return [b.x, b.y, b.z, x.me.x, x.me.z, ...x.g.npc.flatMap((w) => [w.x, w.z, w.hop])].every((v) => Number.isFinite(v) && Math.abs(v) < 1e5) && [0, 1, 2, 3].includes(x.g.server);
    };
    for (let n = 0; n < 12000 && x.spike.on; n++) {
      x.G.hearSpike(anything(r, [1, 2, 2, 3, 4, 5, 6]), [2, 0][i]);
      if (n % 3 === 0) x.frame();
      if (!fine()) throw new Error(`lost, ${n} messages in`);
    }
    for (let n = 0; n < 240; n++) x.frame();
    expect(fine()).toBe(true);
    x.together.leave();
    expect(x.spike.on).toBe(false);
    for (let n = 0; n < 60; n++) x.frame();
  });
});
