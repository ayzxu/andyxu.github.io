/* Basketball between people (hoopsNet.ts, together.ts, and hoopsGame.ts with
   others in it): whole games, two to four pages of them, each with modules
   of its own and the tests' own player (hoopsBot.ts) at its keys, and a
   pretend match room between them that takes its time. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Seat } from '../duelProtocol';
import type { YouInput } from '../hoopsGame';
import { anything } from './anything';
import { Hall, lineTo } from './matchRoom';
import { mulberry } from './seeded';

async function page(room: Hall, i: number) {
  vi.resetModules();
  await import('../venues');
  const [G, N, T, B, C, W, F] = await Promise.all([import('../hoopsGame'), import('../hoopsNet'), import('../together'), import('./hoopsBot'), import('../crowdSim'), import('../world'), import('../fieldPlay')]);
  const { initialPlayer } = await import('../runner');
  const { hoopsCourt } = await import('../activities');
  const { HOOPS } = await import('../venues');
  const { arena } = await import('../arena');
  const { sim } = await import('../sim');
  const { placeHeldBall } = await import('../dribble');
  const { stepBalls } = await import('../ballPhysics');
  C.people.length = 0;
  F.joinGames();
  const h = HOOPS.find((o) => o.court === hoopsCourt() && o.side === 1)!;
  const s = initialPlayer();
  const outs: string[] = [];
  const together = T.makeTogether(N.hoopsTogether, {
    options: lineTo(room),
    later: (f, s) => room.after(s, f),
    over: (won) => outs.push(won ? 'won' : 'lost'),
    out: () => outs.push('out'),
  });
  const rand = mulberry(50 + i);
  const bot = { s, h, plan: null, spot: null, holding: 0, seed: i, rand } as ReturnType<typeof B.startBotGame>;
  /** what this one's seen happen */
  const seen = { banners: [] as string[], holders: new Set<string>(), flips: 0 };
  let banner = 0;
  const frame = () => {
    const m = G.match;
    if (!m.on) return;
    if (m.placeYou) {
      const [x, z] = m.placeYou;
      m.placeYou = null;
      Object.assign(s, { x, z, y: W.floorAt(x, z).y, vx: 0, vz: 0, vy: 0 });
    }
    if (p.script) {
      // (just what they're told: stood where they're put, with these keys down)
      const fl = W.floorAt(s.x, s.z).y;
      const you: YouInput = { x: s.x, y: fl + (p.script.up ?? 0), z: s.z, vx: 0, vy: 0, vz: 0, facing: s.facing, up: 0, shoot: false, press: false, pass: false, turbo: false, ...p.script };
      s.y = you.y;
      G.stepMatch(B.DT, you);
      Object.assign(p.script, { press: false, pass: false });
      arena.poseT += B.DT;
      m.shoved = null;
      stepBalls(B.DT, s.x, s.z);
      C.stepCrowd(B.DT, s, () => true);
    } else B.stepBot(bot);
    // (the ball goes along in your hands, as Ballgames has it)
    if (m.ball?.held === 'you') placeHeldBall(m.ball, { x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, facing: s.facing, airborne: s.y > W.floorAt(s.x, s.z).y + 0.05 }, B.DT);
    if (m.banner && m.banner.id !== banner) {
      banner = m.banner.id;
      seen.banners.push(m.banner.text);
    }
  };
  const p = { G, match: G.match, B, bot, s, sim, arena, together, frame, outs, seen, asleep: false, script: null as Partial<YouInput> | null };
  return p;
}
type Page = Awaited<ReturnType<typeof page>>;

let rnd = mulberry(1);
beforeEach(() => {
  rnd = mulberry(11);
  vi.spyOn(Math, 'random').mockImplementation(() => rnd());
});
afterEach(() => void vi.restoreAllMocks());

/** `lags.length` of them, each with this long a line to the room */
async function meet(lags: number[]) {
  const room = new Hall(lags.concat([0.05, 0.05, 0.05]).slice(0, 4));
  const pages: Page[] = [];
  for (let i = 0; i < lags.length; i++) pages.push(await page(room, i));
  const run = (s: number, done?: () => boolean, each?: () => void) => {
    const end = room.t + s;
    let k = 0;
    while (room.t < end) {
      if (done?.()) return true;
      room.tick(1 / 120);
      // (not all drawing at the same instant)
      k++;
      pages.forEach((p, i) => {
        if (!p.asleep && (k + i) % 2 === 0) p.frame();
      });
      each?.();
    }
    return done ? done() : true;
  };
  return { room, pages, run };
}
const sit = (pages: Page[], names = ['Teal', 'Amber', 'Green', 'Pink']) => pages.forEach((p, i) => p.together.sit('ABC234', i as Seat, pages.length, names));
/** the score as the first side has it: seats 0 and 2 are one side, 1 and 3 the other */
const scoreOf = (p: Page, i: number) => (i % 2 ? [p.match.score.them, p.match.score.us] : [p.match.score.us, p.match.score.them]);
/** who has it, by place on the court as everyone knows them */
const PLACE = [0, 2, 1, 3];
const holderOf = (p: Page, i: number): number => {
  const { match: m } = p;
  if (!m.holder) return -1;
  const me = PLACE[i];
  return m.holder === 'you' ? me : m.holder === m.mate ? me ^ 1 : (me < 2 ? 2 : 0) + m.opp.indexOf(m.holder);
};
const how = (pages: Page[]) => pages.map((p, i) => `${i}: ${p.match.phase} ${scoreOf(p, i)} holder ${holderOf(p, i)} flight ${p.match.flight?.kind} t ${p.match.t.toFixed(1)}`).join(' | ');

describe('basketball with other people', () => {
  it('two of you, one on each side with a computer: a whole game, the same on both pages', async () => {
    const { room, pages, run } = await meet([0.06, 0.1]);
    const [a, b] = pages;
    sit(pages);
    expect(run(5, () => pages.every((p) => p.together.playing()))).toBe(true);
    expect(a.match.names.opp[0]).toBe('Amber');
    expect(b.match.names.opp[0]).toBe('Teal');
    // (the computers are called the same on both, whoever's they are)
    expect(a.match.names.mate).toBe(b.match.names.opp[1]);
    expect(b.match.names.mate).toBe(a.match.names.opp[1]);
    expect(a.match.poss).not.toBe(b.match.poss);
    let live = 0;
    let agree = 0;
    let apart = 0;
    let n = 0;
    let worst = 0;
    let longest = 0;
    let split = 0;
    let points = 0;
    let was = '0,0';
    const done = run(900, () => pages.every((p) => p.match.phase === 'over'), () => {
      for (const p of pages) {
        const bb = p.match.ball!;
        if (![bb.x, bb.y, bb.z, bb.vx, p.s.x, p.s.y, p.s.z].every(Number.isFinite)) throw new Error('something is nowhere');
        for (const w of p.G.players()) if (![w.x, w.z, w.hop, w.yaw].every(Number.isFinite)) throw new Error('somebody is nowhere');
      }
      if (a.match.phase === 'live' && b.match.phase === 'live') {
        live++;
        const same = holderOf(a, 0) === holderOf(b, 1);
        if (same) agree++;
        split = same ? 0 : split + 1 / 120;
        longest = Math.max(longest, split);
        const [p, q] = [a.match.ball!, b.match.ball!];
        const [ps, qs] = [p.shift ?? [0, 0, 0], q.shift ?? [0, 0, 0]];
        const d = Math.hypot(p.x + ps[0] - q.x - qs[0], p.y + ps[1] - q.y - qs[1], p.z + ps[2] - q.z - qs[2]);
        apart += d;
        n++;
        worst = Math.max(worst, d);
      }
      const now = String(scoreOf(a, 0));
      if (now !== was) points++;
      was = now;
    });
    console.log(`basketball for two: ${scoreOf(a, 0).join('–')} in ${Math.round(room.t)} s, ${points} baskets; they had the same one with the ball ${((100 * agree) / live).toFixed(1)}% of the time (never apart for more than ${longest.toFixed(2)} s), the ball ${(apart / n).toFixed(2)} m apart on average (${worst.toFixed(1)} at worst); ${(room.said / room.t / 2).toFixed(0)} messages a second each, ${Math.round(room.chars / room.said)} characters`);
    expect(done, how(pages)).toBe(true);
    expect(scoreOf(a, 0)).toEqual(scoreOf(b, 1));
    expect(new Set([a.match.winner, b.match.winner])).toEqual(new Set(['us', 'them']));
    expect(agree / live).toBeGreaterThan(0.85);
    expect(longest).toBeLessThan(1.6);
    // (0.59 to 0.74, over a dozen different games)
    expect(apart / n).toBeLessThan(0.85);
    // (within what the room lets anyone say)
    expect(room.said / room.t / 2).toBeLessThan(32);
    // nobody's clock was slowed, and nothing shown again, for the other's sake
    expect(pages.map((p) => p.sim.rate)).toEqual([1, 1]);
    // how it ended's passed on, for the line; and another, when they've both asked
    run(8);
    expect([a.outs[0], b.outs[0]].sort()).toEqual(['lost', 'won']);
    a.together.again();
    run(0.5);
    expect(a.match.phase).toBe('over');
    b.together.again();
    expect(run(3, () => pages.every((p) => p.match.phase !== 'over')), how(pages)).toBe(true);
    expect(pages.map((p) => p.match.score)).toEqual([{ us: 0, them: 0 }, { us: 0, them: 0 }]);
    // (the other of them starts with it this time)
    expect([a.match.poss, b.match.poss]).toEqual(['them', 'us']);
  }, 60_000);

  it('four of you, a long way apart: the same score on every page', async () => {
    const { room, pages, run } = await meet([0.05, 0.14, 0.2, 0.09]);
    sit(pages);
    expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
    expect(run(900, () => pages.every((p) => p.match.phase === 'over')), how(pages)).toBe(true);
    console.log(`basketball for four: ${scoreOf(pages[0], 0).join('–')} in ${Math.round(room.t)} s`);
    pages.forEach((p, i) => expect(scoreOf(p, i), how(pages)).toEqual(scoreOf(pages[0], 0)));
    expect(pages.map((p) => p.match.winner).filter((w) => w === 'us')).toHaveLength(2);
  }, 60_000);

  /* --- one thing at a time ------------------------------------------------------------------- */

  /** Two of you, the first with the ball at the top and the other in front of them, both stood still; nobody else near */
  async function face() {
    const m = await meet([0.06, 0.09]);
    const [a, b] = m.pages;
    sit(m.pages);
    expect(m.run(5, () => m.pages.every((p) => p.together.playing()))).toBe(true);
    for (const p of m.pages) p.script = {};
    const at = (p: Page, x: number, z: number) => Object.assign(p.s, { x: p.G.toWorld(x, z)[0], z: p.G.toWorld(x, z)[1], vx: 0, vz: 0 });
    at(a, 8, 0);
    at(b, 5, 1);
    expect(m.run(9, () => m.pages.every((p) => p.match.phase === 'live')), how(m.pages)).toBe(true);
    m.run(0.4);
    expect(holderOf(a, 0)).toBe(0);
    expect(holderOf(b, 1)).toBe(0);
    // (the computers a long way out of it, as each page has them)
    const away = () => {
      for (const p of m.pages) for (const w of p.G.players()) if (w !== p.match.opp[0]) Object.assign(w.home, { 0: p.G.toWorld(1, p === a ? 6 : -6)[0], 1: p.G.toWorld(1, p === a ? 6 : -6)[1] });
    };
    return { ...m, a, b, at, away };
  }
  const both = (pages: Page[]) => pages.map((p, i) => holderOf(p, i));

  it('a steal by one of you is a steal on both pages', async () => {
    const { a, b, at, away, run, pages } = await face();
    at(b, 7.2, 0.1);
    run(0.4, undefined, away);
    // (as lucky as it gets)
    rnd = () => 0.001;
    b.script = { press: true };
    expect(run(0.5, () => both(pages).every((h) => h !== 0), away), how(pages)).toBe(true);
    expect(b.seen.banners).toContain('Stripped!');
    expect(a.seen.banners).toContain('Picked your pocket');
  });

  it('a block by one of you stops the other’s shot, on both', async () => {
    const { a, b, at, away, run, pages } = await face();
    at(b, 7.2, 0);
    run(0.4, undefined, away);
    b.script = { up: 1.1 };
    a.script = { press: true, shoot: true };
    run(0.1, undefined, away);
    a.script = { shoot: true, up: 0.9, vy: 0.2 };
    run(0.25, undefined, away);
    a.script = { up: 0.9 };
    expect(run(1, () => pages.every((p) => p.seen.banners.some((x) => /SPIKED|DOWN GOES|IN THE FLOOR|SWAT|outta here|Not in here/.test(x))), away), JSON.stringify(pages.map((p) => p.seen.banners.slice(-4)))).toBe(true);
    run(0.6, undefined, away);
    expect(pages.map((p) => p.match.score)).toEqual([{ us: 0, them: 0 }, { us: 0, them: 0 }]);
    expect(new Set(both(pages)).size).toBe(1);
  });

  it('a shove by one of you has the other off the ball: it’s their page that says so', async () => {
    const { a, b, at, away, run, pages } = await face();
    at(b, 7.1, 0);
    run(0.4, undefined, away);
    // (not ridden out)
    rnd = () => 0.95;
    b.script = { press: true, turbo: true };
    expect(run(0.5, () => both(pages).every((h) => h !== 0), away), how(pages)).toBe(true);
    expect(a.seen.banners).toContain('Shoved off it!');
    // and stood by it, either might have it next; but it's one of them
    rnd = mulberry(3);
    run(2, undefined, away);
    expect(new Set(both(pages)).size).toBe(1);
  });

  it('both going for the same rebound, one of you has it: the same one, whoever thought they had', async () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { a, b, run, pages } = await face();
      rnd = mulberry(seed);
      a.script = b.script = null;
      // (knocked loose between them, over and over)
      let settled = 0;
      for (let k = 0; k < 6; k++) {
        run(1.5);
        const [x, y] = both(pages);
        if (x === y || pages.some((p) => p.match.phase !== 'live')) settled++;
        else {
          // (one's on its way: it can't still be so in a moment)
          expect(run(0.5, () => both(pages)[0] === both(pages)[1]), how(pages)).toBe(true);
          settled++;
        }
      }
      expect(settled).toBe(6);
      vi.restoreAllMocks();
      vi.spyOn(Math, 'random').mockImplementation(() => rnd());
    }
  }, 60_000);

  it('stepping out with it is the other side’s ball, whoever’s page it is', async () => {
    const { a, b, at, away, run, pages } = await face();
    // (the second of them, who doesn't have the last word)
    rnd = () => 0.001;
    at(b, 7.2, 0.1);
    run(0.3, undefined, away);
    b.script = { press: true };
    expect(run(3, () => both(pages).every((h) => h === 2), () => (away(), at(a, 9, 5), b.match.holder === 'you' || at(b, ...b.G.hoopsInside.local(b.match.ball!.x, b.match.ball!.z)))), how(pages)).toBe(true);
    rnd = mulberry(4);
    b.script = {};
    run(0.4, undefined, away);
    at(b, 6, 8.6);
    expect(run(1, () => pages.every((p) => p.match.phase === 'check'), away), how(pages)).toBe(true);
    expect([a.match.poss, b.match.poss]).toEqual(['us', 'them']);
    expect(a.seen.banners[a.seen.banners.length - 1]).toMatch(/Out of bounds/);
  });

  it('nobody can just stand there with it', async () => {
    const { a, b, away, run, pages } = await face();
    expect(run(a.G.SHOT_CLOCK + 1, () => pages.every((p) => p.match.phase === 'check'), away), how(pages)).toBe(true);
    expect([a.match.poss, b.match.poss]).toEqual(['them', 'us']);
    expect(b.seen.banners.some((x) => /Shot clock/.test(x))).toBe(true);
  });

  it('a pass to somebody on your side is caught by them, on every page', async () => {
    const { pages, run } = await meet([0.05, 0.08, 0.1]);
    const [a, , c] = pages;
    sit(pages);
    expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
    for (const p of pages) p.script = {};
    const at = (p: Page, x: number, z: number) => Object.assign(p.s, { x: p.G.toWorld(x, z)[0], z: p.G.toWorld(x, z)[1] });
    at(a, 8, 0);
    at(pages[1], 3, -5);
    at(c, 7, 4.5);
    expect(run(9, () => pages.every((p) => p.match.phase === 'live')), how(pages)).toBe(true);
    // (whichever of the two of them has it)
    const has = both(pages)[0];
    expect([0, 1]).toContain(has);
    const [from, to] = has === 0 ? [a, c] : [c, a];
    from.script = { pass: true };
    expect(run(1.5, () => both(pages).every((h) => h === 1 - has)), how(pages)).toBe(true);
    expect(to.match.holder).toBe('you');
    expect(from.match.names.mate).toBe(has === 0 ? 'Green' : 'Teal');
  });

  it('goes on when somebody drops out, the computer in their place, whoever was running it', async () => {
    const { room, pages, run } = await meet([0.05, 0.07, 0.06]);
    const [a, b, c] = pages;
    sit(pages);
    expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
    const total = (p: Page) => p.match.score.us + p.match.score.them;
    expect(run(200, () => total(b) >= 4), how(pages)).toBe(true);
    // the one running it goes, in the middle of play
    expect(run(60, () => b.match.phase === 'live' && c.match.phase === 'live')).toBe(true);
    room.shut.add(0);
    room.cut(0);
    a.asleep = true;
    run(1);
    expect([b, c].map((p) => p.G.hoopsInside.net()!.runs)).toEqual([true, false]);
    // (their name goes with them)
    expect(b.match.names.opp).not.toContain('Teal');
    const n = total(b);
    expect(run(200, () => total(b) >= n + 6 && total(c) >= n + 6), how(pages)).toBe(true);
    expect(scoreOf(b, 1)).toEqual(scoreOf(c, 2));
    // and somebody leaves the court of their own accord
    c.G.endMatch();
    run(1);
    expect(c.outs).toContain('out');
    expect(b.G.hoopsInside.net()!.who.filter((x) => x === 'them')).toHaveLength(0);
    const m = total(b);
    expect(run(200, () => b.match.phase === 'over' || total(b) >= m + 2), how(pages)).toBe(true);
    // the ordinary game's as it was, after
    b.G.endMatch();
    b.G.startMatch(b.bot.h);
    expect(b.match.together).toBe(false);
    expect(b.G.hoopsInside.net()).toBeNull();
  }, 60_000);

  // (whoever runs things, and whoever doesn't: they go by different things)
  it.each([0, 1])('nothing the other page says can break yours, whatever it is (%i)', async (i) => {
    const { pages, run } = await meet([0.04, 0.04]);
    sit(pages);
    run(14);
    const x = pages[i];
    const foe = PLACE[1 - i];
    const r = mulberry(77 + i);
    expect(x.match.on).toBe(true);
    const fine = () => {
      const b = x.match.ball!;
      return [b.x, b.y, b.z, x.s.x, x.s.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e5);
    };
    for (let n = 0; n < 12000 && x.match.on; n++) {
      x.G.hearHoops(anything(r, [1, 2, 2, 2, 3]), foe, r() * 0.5);
      if (n % 3 === 0) x.frame();
      if (!fine()) throw new Error(`lost, ${n} messages in`);
    }
    // and it's all still going afterwards, till you've had enough of them
    for (let n = 0; n < 240; n++) x.frame();
    expect(fine()).toBe(true);
    x.together.leave();
    expect(x.match.on).toBe(false);
    for (let n = 0; n < 60; n++) x.frame();
  });
});
