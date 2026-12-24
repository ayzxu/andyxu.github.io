/* Volleyball between people (volleyNet.ts, squad.ts, and volleyGame.ts with
   others in it): whole games, two to four pages of them, each with modules
   of its own and somebody (a bot) at its keys, and a pretend match room
   between them that takes its time. They all see the same match. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRACE, PING, PONG, readFromPlayer, type Seat } from '../duelProtocol';
import type { LawnYou } from '../volleyGame';
import { mulberry } from './seeded';

/* --- A match room (server/campus-online/src/match.ts, near enough) ------------------------------- */

type Sock = { readyState: number; send(d: string): void; close(c?: number): void; onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null };
class Hall {
  t = 0;
  /** there and back, for each of them (s) */
  lag: number[];
  socks: (Sock | null)[] = [null, null, null, null];
  tokens = ['', '', '', ''];
  asked = [false, false, false, false];
  game = 0;
  /** how much has been said (messages, and characters) */
  said = 0;
  chars = 0;
  private due: { at: number; n: number; f: () => void }[] = [];
  private n = 0;
  private last = new Map<string, number>();
  constructor(lag: number[]) {
    this.lag = lag;
  }
  after(s: number, f: () => void) {
    const e = { at: this.t + s, n: this.n++, f };
    this.due.push(e);
    return () => void (this.due = this.due.filter((x) => x !== e));
  }
  private wire(way: string, seat: number, f: () => void) {
    const at = Math.max(this.last.get(way + seat) ?? 0, this.t + (this.lag[seat] / 2) * (0.9 + 0.3 * Math.random()));
    this.last.set(way + seat, at);
    this.after(at - this.t, f);
  }
  tick(dt: number) {
    this.t += dt;
    for (;;) {
      let best: (typeof this.due)[number] | null = null;
      for (const e of this.due) if (e.at <= this.t + 1e-9 && (!best || e.at < best.at || (e.at === best.at && e.n < best.n))) best = e;
      if (!best) return;
      this.due = this.due.filter((x) => x !== best);
      best.f();
    }
  }
  /** gone for good (the page shut) */
  shut = new Set<number>();
  open = (url: string): Sock => {
    const q = new URL(url).searchParams;
    const seat = Number(q.get('as'));
    const s: Sock = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, send: () => {}, close: () => {} };
    if (this.shut.has(seat)) throw new Error('nobody there');
    this.tokens[seat] = q.get('me')!;
    this.after(this.lag[seat], () => {
      s.readyState = 1;
      this.socks[seat] = s;
      s.onopen?.({});
      this.state();
    });
    s.send = (d) => this.wire('up', seat, () => this.socks[seat] === s && this.hear(seat as Seat, d, s));
    s.close = () => {
      s.readyState = 3;
      this.wire('up', seat, () => this.socks[seat] === s && this.gone(seat));
    };
    return s;
  };
  /** cut off: their place kept a while, and then not */
  cut(seat: number) {
    const s = this.socks[seat]!;
    s.readyState = 3;
    this.gone(seat);
    s.onclose?.({ code: 1006 });
  }
  private gone(seat: number) {
    this.socks[seat] = null;
    this.state();
    this.after(GRACE, () => !this.socks[seat] && (this.tokens[seat] = ''));
  }
  private tell(seat: number, text: string) {
    const s = this.socks[seat];
    if (s) this.wire('down', seat, () => s.onmessage?.({ data: text }));
  }
  private state() {
    const here = this.socks.map(Boolean);
    for (let me = 0; me < 4; me++) this.tell(me, JSON.stringify({ t: 'duel', me, here, game: this.game, kicks: ['', ''] }));
  }
  private hear(seat: Seat, d: string, s: Sock) {
    if (d === PING) return this.wire('down', seat, () => s.onmessage?.({ data: PONG }));
    this.said++;
    this.chars += d.length;
    const m = readFromPlayer(d);
    expect(m, d.slice(0, 200)).not.toBeNull();
    if (!m) return;
    if (m.t === 'bye') return this.gone(seat);
    if (m.t === 'again') {
      this.asked[seat] = true;
      if (this.socks.every((x, i) => !x || this.asked[i])) {
        this.game++;
        this.asked.fill(false);
        return this.state();
      }
    }
    for (let i = 0; i < 4; i++) if (i !== seat) this.tell(i, JSON.stringify(m.t === 'g' ? { ...m, by: seat } : m));
  }
}

/* --- A page, and somebody at it ---------------------------------------------------------------------- */

async function page(room: Hall, fps: number, seed: number) {
  vi.resetModules();
  await import('../venues');
  const [V, T, C, B, A, W, S, R] = await Promise.all([import('../volleyGame'), import('../volleyNet'), import('../crowdSim'), import('../ballPhysics'), import('../arena'), import('../world'), import('../sim'), import('../runner')]);
  C.people.length = 0;
  B.balls.length = 0;
  V.joinVolley();
  const outs: string[] = [];
  const together = T.makeTogether({
    later: (f, s) => room.after(s, f),
    over: (won) => outs.push(won ? 'won' : 'lost'),
    out: () => outs.push('out'),
    options: { url: 'https://room.example', now: () => room.t, open: (u) => room.open(u), later: (f, s) => room.after(s, f), every: (f, s) => { let stop = () => {}; const go = () => { stop = room.after(s, () => { f(); go(); }); }; go(); return () => stop(); } },
  });
  const scene = R.initialPlayer();
  const c = V.volleyInside;
  const at = { x: scene.x, z: scene.z, y: 0, up: 0, vy: 0, vx: 0, vz: 0, air: false, facing: 0, toss: -1, react: 0, seen: null as object | null };
  const r = mulberry(seed);
  const dt = 1 / fps;
  /** what they'd press this frame, going by the ring; and their legs */
  const keys = (): LawnYou => {
    const { volley } = V;
    const { arena } = A;
    if (volley.placeYou) {
      Object.assign(at, { x: volley.placeYou.x, z: volley.placeYou.z, vx: 0, vz: 0, toss: -1 });
      volley.placeYou = null;
    }
    const f = c.flight()!;
    const b = volley.ball!;
    const cue = volley.cue;
    const mine = volley.phase === 'rally' && cue?.who === 'you';
    if (cue !== at.seen) {
      at.seen = cue;
      at.react = 0.2 + r() * 0.1;
    }
    at.react -= dt;
    let [hit, alt, jump] = [false, false, false];
    let to: [number, number] | null = null;
    const [, yv] = c.local(at.x, at.z);
    if (mine && at.react <= 0) to = [cue!.x, cue!.z];
    else if (volley.phase === 'rally') to = c.world(c.next().team === 0 ? -3.5 : -5, yv >= 0 ? 2 : -2);
    if (!at.air) {
      const [vx, vz] = [at.vx, at.vz];
      if (to) {
        const [dx, dz] = [to[0] - at.x, to[1] - at.z];
        const d = Math.hypot(dx, dz) || 1;
        const sp = Math.min(6.2, d * 8);
        at.vx = (dx / d) * sp + volley.pull.vx;
        at.vz = (dz / d) * sp + volley.pull.vz;
      } else if (volley.lead.vx || volley.lead.vz) [at.vx, at.vz] = [volley.lead.vx, volley.lead.vz];
      else [at.vx, at.vz] = [vx * 0.8, vz * 0.8];
    }
    at.x += at.vx * dt;
    at.z += at.vz * dt;
    const keep = V.volleyKeep(at.x, at.z);
    if (keep) [at.x, at.z] = keep;
    const rel = b.y - at.y;
    const dist = Math.hypot(b.x - at.x, b.z - at.z);
    if (volley.phase === 'serve' && volley.serving === 'you') {
      if (at.toss < 0 && r() < 3 * dt) [hit, at.toss] = [true, 0];
      else if (at.toss >= 0 && (at.toss += dt) > 0.45 && r() < 18 * dt) hit = true;
    } else at.toss = -1;
    if (mine && f.live) {
      const left = cue!.T - cue!.t;
      if (volley.prompt.includes('spike')) {
        if (!at.air && left < 0.3 && left > 0.12 && Math.hypot(cue!.x - at.x, cue!.z - at.z) < 1.4) jump = true;
        if (at.air && dist < 1.5 && rel > 1.6 && rel < 2.75 && r() < 22 * dt) hit = true;
      } else if (dist < 1.5 && rel > 0.3 && rel < 2.3 && r() < 18 * dt) {
        if (volley.touches === 1 && r() < 0.85) alt = true;
        else hit = true;
      }
    }
    if (jump) Object.assign(at, { vy: arena.jump, air: true });
    if (at.air) {
      at.vy -= 20 * dt;
      at.up += at.vy * dt;
      if (at.up <= 0) Object.assign(at, { up: 0, vy: 0, air: false });
    }
    at.y = W.groundAt(at.x, at.z) + at.up;
    if (arena.face !== null) at.facing = arena.face;
    return { x: at.x, y: at.y, z: at.z, vx: at.vx, vz: at.vz, up: at.up, airborne: at.air, facing: at.facing, hit, alt, hitHeld: false, aimX: r() * 2 - 1, aimY: r() * 1.6 - 0.6 };
  };
  const frame = () => {
    const you = V.volley.on ? keys() : { ...keysOff, x: at.x, y: at.y, z: at.z };
    Object.assign(scene, { x: you.x, y: you.y, z: you.z });
    V.stepVolley(dt, you);
    C.stepCrowd(dt, scene, () => true);
  };
  return { V, T, C, W, volley: V.volley, arena: A.arena, sim: S.sim, together, frame, dt, owed: 0, at, outs, asleep: false };
}
const keysOff: LawnYou = { x: 0, y: 0, z: 0, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
type Page = Awaited<ReturnType<typeof page>>;

const rnd = mulberry(5);
beforeEach(() => void vi.spyOn(Math, 'random').mockImplementation(rnd));
afterEach(() => vi.restoreAllMocks());

/** `n` of them, each with this long a line to the room */
async function meet(lags: number[], fps: number[] = []) {
  const room = new Hall(lags.concat([0.05, 0.05, 0.05]).slice(0, 4));
  const pages: Page[] = [];
  for (let i = 0; i < lags.length; i++) pages.push(await page(room, fps[i] ?? 60, 100 + i));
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
const sit = (pages: Page[]) => pages.forEach((p, i) => p.together.sit('ABC234', i as Seat, pages.length));
/** the score as the first side has it */
const scoreOf = (p: Page, i: number) => (i % 2 ? [p.volley.score.them, p.volley.score.us] : [p.volley.score.us, p.volley.score.them]);
const all = <T,>(pages: Page[], f: (p: Page, i: number) => T) => pages.map(f);

describe('volleyball with other people', () => {
  it('two of you are across the net from each other, each with a computer beside them, and see the same match', async () => {
    const { room, pages, run } = await meet([0.06, 0.09], [60, 75]);
    const [a, b] = pages;
    sit(pages);
    expect(run(5, () => pages.every((p) => p.together.playing()))).toBe(true);
    // the one who came first has the computers: theirs are each other's to say
    const kinds = all(pages, (p) => p.V.volleyInside.net()!.who);
    expect(kinds[0].filter((x) => x === 'them')).toHaveLength(1);
    expect(kinds[0].indexOf('them')).toBeGreaterThan(1);
    expect(all(pages, (p) => p.V.volleyInside.net()!.runs)).toEqual([true, false]);
    const touches = new Set<string>();
    let apart = 0;
    let n = 0;
    let worst = 0;
    let points = 0;
    let was = '0,0';
    const done = run(420, () => pages.every((p) => p.volley.phase === 'over'), () => {
      const [fa, fb] = all(pages, (p) => p.V.volleyInside.flight()!);
      for (const p of pages) if (p.volley.phase === 'rally' && p.V.volleyInside.flight()!.live) touches.add(`${pages.indexOf(p)}${p.V.volleyInside.flight()!.kind}${p.V.volleyInside.flight()!.by}`);
      // the ball's in the same place on both, once they've both heard where it was sent
      if (fa.live && fb.live && fa.t > 0.25 && fb.t > 0.25 && fa.kind === fb.kind) {
        const d = Math.hypot(a.volley.ball!.x - b.volley.ball!.x, a.volley.ball!.y - b.volley.ball!.y, a.volley.ball!.z - b.volley.ball!.z);
        apart += d;
        n++;
        worst = Math.max(worst, d);
      }
      for (const p of pages) for (const w of p.V.volleyInside.players()) if (w && !Number.isFinite(w.x + w.z + w.hop + w.yaw)) throw new Error('somebody is nowhere');
      const now = String(scoreOf(a, 0));
      if (now !== was) points++;
      was = now;
    });
    expect(done, `${all(pages, (p) => `${p.volley.phase} ${p.volley.score.us}-${p.volley.score.them}`)}`).toBe(true);
    expect(scoreOf(a, 0)).toEqual(scoreOf(b, 1));
    expect(new Set([a.volley.winner, b.volley.winner])).toEqual(new Set(['us', 'them']));
    console.log(`volleyball for two: ${scoreOf(a, 0).join('–')}, ${points} points, the ball ${(apart / n).toFixed(2)} m apart on the two pages on average (${worst.toFixed(1)} at worst), ${(room.said / room.t / 2).toFixed(0)} messages a second each, ${Math.round(room.chars / room.said)} characters; touches seen ${touches.size}`);
    expect(apart / n).toBeLessThan(0.45);
    // (within what the room lets anyone say)
    expect(room.said / room.t / 2).toBeLessThan(25);
    // they've both played it, and both seen the other do so
    for (const p of pages) expect(p.V.volleyStats.yourTouches).toBeGreaterThan(5);
    // nobody's clock was slowed for the other's sake
    expect(all(pages, (p) => p.sim.rate)).toEqual([1, 1]);
    // how it ended's passed on, for the line; and another, when they've both asked
    run(8);
    expect([...all(pages, (p) => p.outs[0])].sort()).toEqual(['lost', 'won']);
    a.together.link.askAgain();
    run(0.5);
    expect(a.volley.phase).toBe('over');
    b.together.link.askAgain();
    expect(run(3, () => pages.every((p) => p.volley.phase !== 'over'))).toBe(true);
    expect(all(pages, (p) => p.volley.score)).toEqual([{ us: 0, them: 0 }, { us: 0, them: 0 }]);
  }, 60_000);

  it('four of you fill it, a long way apart: the same score on every page', async () => {
    const { pages, run } = await meet([0.04, 0.12, 0.2, 0.08], [60, 60, 45, 90]);
    sit(pages);
    expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
    for (const p of pages) expect(p.V.volleyInside.net()!.who.filter((x) => x === 'cpu')).toHaveLength(0);
    expect(run(500, () => pages.every((p) => p.volley.phase === 'over')), `${all(pages, (p) => `${p.volley.phase} ${p.volley.score.us}-${p.volley.score.them}`)}`).toBe(true);
    // (the first and third in are one side)
    const s = scoreOf(pages[0], 0);
    pages.forEach((p, i) => expect(scoreOf(p, i), `page ${i}`).toEqual(s));
    expect(all(pages, (p) => p.volley.winner).filter((x) => x === 'us')).toHaveLength(2);
  }, 60_000);

  it('goes on when somebody drops out, the computer in their place, whoever was running it', async () => {
    const { room, pages, run } = await meet([0.05, 0.07, 0.06]);
    const [a, b, c] = pages;
    sit(pages);
    expect(run(6, () => pages.every((p) => p.together.playing()))).toBe(true);
    const total = (p: Page) => p.volley.score.us + p.volley.score.them;
    expect(run(120, () => total(b) >= 3)).toBe(true);
    // the one running it goes, in the middle of a rally
    expect(run(60, () => b.volley.phase === 'rally' && b.V.volleyInside.flight()!.live)).toBe(true);
    room.shut.add(0);
    room.cut(0);
    a.asleep = true;
    run(1);
    expect(b.V.volleyInside.net()!.runs).toBe(true);
    expect(c.V.volleyInside.net()!.runs).toBe(false);
    const n = total(b);
    expect(run(90, () => total(b) >= n + 4 && total(c) >= n + 4), `${b.volley.phase} ${c.volley.phase}`).toBe(true);
    expect(scoreOf(b, 1)).toEqual(scoreOf(c, 2));
    // and somebody leaves the court of their own accord
    c.V.endVolley();
    run(1);
    expect(c.outs).toContain('out');
    expect(c.together.playing()).toBe(false);
    expect(b.V.volleyInside.net()!.who.filter((x) => x === 'them')).toHaveLength(0);
    const m = total(b);
    expect(run(60, () => total(b) >= m + 1)).toBe(true);
  }, 60_000);

  it('starts without anyone who never turns up', async () => {
    const { pages, run } = await meet([0.05, 0.05]);
    pages[0].together.sit('ABC234', 0, 3);
    pages[1].together.sit('ABC234', 1, 3);
    run(3);
    expect(pages.some((p) => p.together.playing())).toBe(false);
    expect(run(8, () => pages.every((p) => p.together.playing()))).toBe(true);
    // and the ordinary game's as it was, after
    pages[0].V.endVolley();
    run(0.5);
    const [x, z] = pages[0].V.volleyInside.world(-5, 0);
    pages[0].V.startVolley(x, z);
    expect(pages[0].V.volleyInside.net()).toBeNull();
    expect(pages[0].volley.together).toBe(false);
  }, 30_000);
});
