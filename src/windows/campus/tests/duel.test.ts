/* A shootout between two friends (duel.ts, duelProtocol.ts, and penalty.ts
   with a friend in it): two whole games, each with modules of its own, a
   pretend room between them that takes its time, and the two of them end up
   having seen the same match. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DuelLink, DuelStatus } from '../duel';
import { CODE_LETTERS, GRACE, PING, PONG, cleanMove, isCode, kicking, letterOf, readFromMatch, readFromPlayer, type FromMatch, type Move, type Seat } from '../duelProtocol';
import type { PenaltyYou } from '../penalty';
import { mulberry } from './seeded';

/* --- Two games and a room --------------------------------------------------------------------- */

/** One of them: the game's modules, all its own */
async function player() {
  vi.resetModules();
  const [P, D, S, R, A, C] = await Promise.all([import('../penalty'), import('../duel'), import('../sim'), import('../replay'), import('../arena'), import('../stands')]);
  R.replays.on = false;
  return { P, D, sim: S.sim, replays: R.replays, arena: A.arena, stands: C.stands };
}
type Player = Awaited<ReturnType<typeof player>>;

type Sock = { readyState: number; send(d: string): void; close(c?: number): void; onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null };

/** The room (server/campus-online/src/match.ts, near enough), `lag` s away from each of them, and the clock they all go by */
class Room {
  t = 0;
  lag: [number, number];
  jitter = 0;
  private due: { at: number; n: number; f: () => void }[] = [];
  private n = 0;
  tokens = ['', ''];
  socks: (Sock | null)[] = [null, null];
  game = 0;
  kicks: [string, string] = ['', ''];
  asked = [false, false];
  said: { from: Seat; m: Move }[] = [];
  private last = [0, 0, 0, 0];

  constructor(lag: [number, number]) {
    this.lag = lag;
  }
  after(s: number, f: () => void): () => void {
    const e = { at: this.t + s, n: this.n++, f };
    this.due.push(e);
    return () => void (this.due = this.due.filter((x) => x !== e));
  }
  /** along a wire: late by its lag, a bit more or less, but never out of order */
  private wire(k: number, seat: number, f: () => void) {
    const at = Math.max(this.last[k], this.t + this.lag[seat] / 2 + Math.random() * this.jitter);
    this.last[k] = at;
    this.after(at - this.t, f);
  }
  tick(dt: number) {
    this.t += dt;
    for (;;) {
      const next = this.due.filter((e) => e.at <= this.t + 1e-9).sort((a, b) => a.at - b.at || a.n - b.n)[0];
      if (!next) return;
      this.due = this.due.filter((x) => x !== next);
      next.f();
    }
  }
  open = (url: string): Sock => {
    const me = url.split('me=')[1];
    let seat = this.tokens.indexOf(me);
    if (seat < 0) seat = this.tokens.indexOf('');
    const s: Sock = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, send: () => {}, close: () => {} };
    const lagged = Math.max(0, seat);
    if (seat >= 0) this.tokens[seat] = me;
    this.after(this.lag[lagged], () => {
      s.readyState = 1;
      s.onopen?.({});
      if (seat < 0) {
        s.onmessage?.({ data: JSON.stringify({ t: 'full' }) });
        return;
      }
      this.socks[seat] = s;
      this.state();
    });
    s.send = (d) =>
      this.wire(seat, seat, () => {
        if (this.socks[seat] !== s) return;
        if (d === PING) this.wire(2 + seat, seat, () => s.onmessage?.({ data: PONG }));
        else this.hear(seat as Seat, d);
      });
    s.close = () => {
      s.readyState = 3;
      // (behind whatever it had said)
      if (seat >= 0) this.wire(seat, seat, () => this.socks[seat] === s && this.gone(seat));
    };
    return s;
  };
  /** the wire's cut */
  cut(seat: Seat) {
    const s = this.socks[seat]!;
    s.readyState = 3;
    this.gone(seat);
    s.onclose?.({ code: 1006 });
  }
  private gone(seat: number) {
    this.socks[seat] = null;
    if (!this.tokens[seat]) return;
    this.tell(1 - seat, { t: 'away' });
    const me = this.tokens[seat];
    this.after(GRACE, () => {
      if (!this.socks[seat] && this.tokens[seat] === me) this.free(seat);
    });
  }
  private free(seat: number) {
    this.tokens[seat] = '';
    this.game = 0;
    this.kicks = ['', ''];
    this.asked = [false, false];
    this.tell(1 - seat, { t: 'left' });
  }
  private tell(seat: number, m: FromMatch) {
    const s = this.socks[seat];
    if (s) this.wire(2 + seat, seat, () => s.onmessage?.({ data: JSON.stringify(m) }));
  }
  state() {
    const here: [boolean, boolean] = [!!this.socks[0], !!this.socks[1]];
    for (const me of [0, 1] as const) this.tell(me, { t: 'duel', me, here, game: this.game, kicks: [...this.kicks] });
  }
  private hear(seat: Seat, d: string) {
    const m = readFromPlayer(d);
    expect(m, d).not.toBeNull();
    if (!m) return;
    this.said.push({ from: seat, m });
    const taken = this.kicks[0].length + this.kicks[1].length;
    if (m.t === 'bye') {
      this.free(seat);
      this.socks[seat] = null;
      return;
    }
    if (m.t === 'res') {
      const taker = kicking(this.game, taken);
      if (seat === taker || m.k !== taken) return;
      this.kicks[taker] += letterOf(m.v);
    } else if (m.t === 'again') {
      this.asked[seat] = true;
      if (this.asked[0] && this.asked[1]) {
        this.game++;
        this.kicks = ['', ''];
        this.asked = [false, false];
        this.state();
        return;
      }
    }
    this.tell(1 - seat, m);
  }
}

type One = Player & { link: DuelLink; dt: number; owed: number; play: (one: One) => PenaltyYou; seen: DuelStatus[] };
const none: PenaltyYou = { press: false, aimX: 0, aimY: 0 };

async function two(lag: [number, number], fps: [number, number] = [60, 60]) {
  const room = new Room(lag);
  const make = async (i: number): Promise<One> => {
    const p = await player();
    const one = { ...p, dt: 1 / fps[i], owed: 0, play: () => none, seen: [] as DuelStatus[] } as unknown as One;
    one.link = new p.D.DuelLink(
      { begin: p.P.startDuel, changed: () => { one.seen.push(one.link.status); p.P.duelAway(one.link.status === 'away'); }, left: p.P.duelLeft },
      { url: 'https://room.example', now: () => room.t, open: (u) => room.open(u), later: (f, s) => room.after(s, f), every: (f, s) => { let stop = () => {}; const go = () => { stop = room.after(s, () => { f(); go(); }); }; go(); return () => stop(); } },
    );
    return one;
  };
  const a = await make(0);
  const b = await make(1);
  /** on by `s` seconds of real time, or till `done` */
  const run = (s: number, done?: () => boolean) => {
    const end = room.t + s;
    while (room.t < end) {
      if (done?.()) return true;
      room.tick(1 / 240);
      for (const one of [a, b]) {
        one.owed += 1 / 240;
        while (one.owed >= one.dt - 1e-9) {
          one.owed -= one.dt;
          // (each its own clock, slowed as its own game has it)
          one.P.stepPenalties(one.dt * one.sim.rate, one.play(one));
        }
      }
    }
    return done ? done() : true;
  };
  return { room, a, b, run };
}

/** Someone who plays: aims, holds the power to `power`, taps in time; and in goal goes `dive(shot)` after `react` s of seeing it */
function plays(o: { aim?: () => [number, number]; power?: () => number; timed?: boolean; react?: number; dive?: (s: number, y: number) => [number, number]; wait?: number }) {
  let k = -1;
  let to: [number, number] = [0, 1];
  let power = 0.8;
  let pressed = false;
  let seen = 0;
  let go: [number, number] = [0, 0];
  return (one: One): PenaltyYou => {
    const { penalty, penaltyNow } = one.P;
    const n = penaltyNow();
    if (n.k !== k) {
      k = n.k;
      to = o.aim?.() ?? [0, 1];
      power = o.power?.() ?? 0.8;
      pressed = false;
      seen = 0;
      go = [0, 0];
    }
    // (faces, and what comes after, skipped: every other frame, so it's a press each time)
    if (penalty.phase === 'intro' || penalty.phase === 'walk' || penalty.phase === 'result') return { ...none, press: Math.floor(penalty.t / one.dt) % 2 === 1 };
    if (penalty.turn === 'you') {
      const a = penalty.aim;
      const aimX = Math.abs(to[0] - a.s) > 0.06 ? Math.sign(to[0] - a.s) : 0;
      const aimY = Math.abs(to[1] - a.y) > 0.05 ? Math.sign(to[1] - a.y) : 0;
      if (penalty.phase === 'set') return { ...none, aimX, aimY, press: !aimX && !aimY && penalty.t > (o.wait ?? 0.4) };
      if (penalty.phase === 'run') {
        if (penalty.power === null) return { ...none, hold: penalty.meter < power };
        if (o.timed && !pressed && -n.clock <= 0.06) {
          pressed = true;
          return { ...none, press: true };
        }
      }
      return none;
    }
    if (penalty.phase === 'flight' && n.shot) {
      if (!seen) go = o.dive?.(n.shot.s, n.shot.y) ?? [0, 0];
      seen += one.dt;
      if (seen >= (o.react ?? 0.35)) return { ...none, aimX: go[0], aimY: go[1] };
    }
    return none;
  };
}
/** the way to press for one going to `s` across: as it looks from behind you, right is a kicker's left */
const right = (s: number): number => (s > 0 ? -1 : 1);

const rnd = mulberry(11);
beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(rnd);
});
afterEach(() => vi.restoreAllMocks());

describe('what the two of them say', () => {
  it('is only ever what makes sense', () => {
    const good: Move[] = [
      { t: 'ready', k: 0, r: 80 },
      { t: 'line', k: 1, s: 0.4, v: -1, w: 1 },
      { t: 'run', k: 2, c: -1.2 },
      { t: 'kick', k: 3, shot: [1, 2, -20, 0.1, 2, 1, 0.55], chip: 0, hot: 1 },
      { t: 'dive', k: 3, d: [0, 1, 2.2, 1, 0.4, 1.35], at: 0.12 },
      { t: 'by', k: 3, hit: [0.5, 2, 1, 0.3] },
      { t: 'by', k: 3, hit: null },
      { t: 'res', k: 3, v: 'saved' },
      { t: 'yay', k: 3, n: 2 },
      { t: 'again' },
      { t: 'bye' },
    ];
    for (const m of good) {
      expect(readFromPlayer(JSON.stringify(m))).toEqual(m);
      expect(readFromMatch(JSON.stringify(m))).toEqual(m);
    }
    for (const bad of [null, 3, [], {}, { t: 'ready' }, { t: 'ready', k: -1, r: 1 }, { t: 'ready', k: 1.5, r: 1 }, { t: 'kick', k: 1, shot: [1, 2] }, { t: 'kick', k: 1, shot: [1, 2, 3, 4, 5, 6, 'x'] }, { t: 'res', k: 1, v: 'won' }, { t: 'by', k: 1 }, { t: 'say', k: 1, text: 'hi' }])
      expect(cleanMove(bad), JSON.stringify(bad)).toBeNull();
    // clamped, not refused: a slip of the numbers isn't worth losing the match for
    expect(cleanMove({ t: 'line', k: 0, s: 99, v: 0, w: 0 })).toEqual({ t: 'line', k: 0, s: 1.5, v: 0, w: 0 });
    // (and nobody can say what's the room's to say)
    expect(readFromPlayer(JSON.stringify({ t: 'left' }))).toBeNull();
    expect(readFromMatch('x'.repeat(2000))).toBeNull();
    expect(readFromMatch('{"t":"duel","me":4,"here":[true,true],"game":0,"kicks":["",""]}')).toBeNull();
    // (four places at most; and a game's own numbers are only ever numbers, and not too many)
    expect(readFromMatch('{"t":"duel","me":3,"here":[true,false,true,true],"game":2,"kicks":["",""]}')).toEqual({ t: 'duel', me: 3, here: [true, false, true, true], game: 2, kicks: ['', ''] });
    expect(readFromPlayer('{"t":"g","d":[1,-2.5]}')).toEqual({ t: 'g', d: [1, -2.5] });
    for (const d of [[], ['1'], [null], new Array(65).fill(0), 'x']) expect(cleanMove({ t: 'g', d })).toBeNull();
  });

  it('has codes that nothing in them looks like something else', () => {
    for (const c of 'IO01') expect(CODE_LETTERS).not.toContain(c);
    expect(isCode('ABC234')).toBe(true);
    for (const c of ['', 'ABC', 'ABCDE0', 'abc234', 'ABC2345', 7]) expect(isCode(c)).toBe(false);
  });
});

describe('a shootout against a friend', () => {
  it('starts when they’ve both come, each seeing the other as the other side, taking turns', async () => {
    const { a, b, room, run } = await two([0.05, 0.08]);
    a.link.join('ABC234', true);
    run(1);
    expect(a.link.status).toBe('waiting');
    expect(a.P.penalty.on).toBe(false);
    b.link.join('ABC234', false);
    expect(run(2, () => a.P.penalty.on && b.P.penalty.on)).toBe(true);
    expect([a.link.status, b.link.status]).toEqual(['on', 'on']);
    // (first in goes first; to the other it's them)
    expect(a.P.penalty.turn).toBe('you');
    expect(b.P.penalty.turn).toBe('them');
    // nothing to be done till they're both set
    a.play = (one) => ({ ...none, press: one.P.penalty.phase !== 'set' || true });
    expect(run(8, () => a.P.penalty.phase === 'set' && b.P.penalty.phase === 'walk')).toBe(true);
    expect(a.P.penalty.waiting).toBe(true);
    expect(a.P.penaltyButton()).toBe('');
    run(0.4);
    expect(a.P.penalty.phase).toBe('set');
    b.play = () => ({ ...none, press: true });
    expect(run(2, () => a.P.penalty.phase === 'run' && b.P.penalty.phase === 'run')).toBe(true);
    // and the run's seen as it's made, a moment behind
    run(0.5);
    const behind = a.P.penaltyNow().clock - b.P.penaltyNow().clock;
    expect(behind).toBeGreaterThan(0);
    expect(behind).toBeLessThan(0.3);
    expect(room.said.some((s) => s.m.t === 'line' && s.from === 1)).toBe(true);
  });

  /** Whole matches between two who play like this; what each of them saw */
  async function matches(n: number, how: { lag: [number, number]; fps?: [number, number]; jitter?: number; a: Parameters<typeof plays>[0]; b: Parameters<typeof plays>[0] }) {
    const t = await two(how.lag, how.fps);
    const { a, b, room, run } = t;
    room.jitter = how.jitter ?? 0;
    a.link.join('ABC234', true);
    run(0.5);
    b.link.join('ABC234', false);
    a.play = plays(how.a);
    b.play = plays(how.b);
    const out: { a: string; b: string; ra: string; rb: string; winner: (string | null)[]; server: string }[] = [];
    const row = (k: string[]) => k.map((x) => x[0]).join('');
    let held = 0;
    for (let i = 0; i < n; i++) {
      expect(run(400, () => {
        held = Math.max(held, a.P.penaltyNow().held, b.P.penaltyNow().held);
        return a.P.penalty.phase === 'over' && b.P.penalty.phase === 'over' && a.link.rival.game === i;
      }), `match ${i}: ${a.P.penalty.phase} ${b.P.penalty.phase}`).toBe(true);
      out.push({ a: row(a.P.penalty.kicks.you), b: row(a.P.penalty.kicks.them), ra: row(b.P.penalty.kicks.them), rb: row(b.P.penalty.kicks.you), winner: [a.P.penalty.winner, b.P.penalty.winner], server: room.kicks.join('|') });
      a.P.rematchPenalties();
      run(0.6);
      expect(a.P.penalty.asked).toBe(true);
      expect(b.link.rival.again).toBe(true);
      b.P.rematchPenalties();
      run(1.5, () => a.link.rival.game === i + 1 && b.link.rival.game === i + 1);
    }
    return { ...t, out, held };
  }
  const corner = (): [number, number] => [(rnd() < 0.5 ? -1 : 1) * (2.2 + 1.1 * rnd()), 0.25 + 1.7 * rnd()];

  it('comes out the same for both, whatever the distance and however fast each draws', async () => {
    for (const [lag, fps, jitter] of [
      [[0.03, 0.03], [60, 60], 0],
      [[0.12, 0.05], [60, 144], 0.03],
      [[0.25, 0.2], [30, 75], 0.06],
    ] as [[number, number], [number, number], number][]) {
      const style = { aim: corner, power: () => 0.6 + 0.35 * rnd(), timed: true, react: 0.05, dive: (s: number, y: number): [number, number] => (rnd() < 0.7 ? [right(s), y > 1.5 ? 1 : y < 0.5 ? -1 : 0] : [-right(s), 0]) };
      const { out, a, b } = await matches(3, { lag, fps, jitter, a: style, b: style });
      let saved = 0;
      let kicks = 0;
      for (const m of out) {
        expect(m.a, JSON.stringify(m)).toBe(m.ra);
        expect(m.b, JSON.stringify(m)).toBe(m.rb);
        expect(m.server).toBe(`${m.a}|${m.b}`);
        expect(m.winner[0]).not.toBe(m.winner[1]);
        expect(Math.min(m.a.length, m.b.length)).toBeGreaterThanOrEqual(3);
        saved += (m.a + m.b).split('s').length - 1;
        kicks += m.a.length + m.b.length;
      }
      expect(saved).toBeGreaterThan(0);
      expect(saved).toBeLessThan(kicks);
      a.link.leave();
      b.link.leave();
    }
  }, 60_000);

  it('is a duel: a guess the right way mostly keeps it out, the wrong way never; a good one struck clean can’t be waited for, a soft one can', async () => {
    const rate = async (kick: Parameters<typeof plays>[0], keep: Parameters<typeof plays>[0]) => {
      const { a, b, room, run } = await two([0.06, 0.06]);
      a.play = plays({ ...kick, ...keep });
      b.play = plays({ ...kick, ...keep });
      a.link.join('ABC234', true);
      b.link.join('ABC234', false);
      const how = () => room.said.flatMap((s) => (s.m.t === 'res' ? [s.m.v] : []));
      // (as many matches as it takes)
      run(900, () => {
        for (const o of [a, b]) if (o.P.penalty.phase === 'over' && !o.P.penalty.asked) o.P.rematchPenalties();
        return how().length >= 60;
      });
      const all = how();
      a.link.leave();
      b.link.leave();
      return { n: all.length, saved: all.filter((v) => v === 'saved').length };
    };
    const good = { aim: corner, power: () => 0.8, timed: true };
    const way = (s: number, y: number): [number, number] => [right(s), y > 1.45 ? 1 : y < 0.4 ? -1 : 0];
    const guessed = await rate(good, { react: 0, dive: way });
    const wrong = await rate(good, { react: 0, dive: (s) => [-right(s), 0] });
    const random = await rate(good, { react: 0, dive: () => [rnd() < 0.5 ? -1 : 1, rnd() < 0.33 ? -1 : rnd() < 0.5 ? 0 : 1] });
    const waited = await rate(good, { react: 0.32, dive: way });
    const soft = await rate({ aim: corner, power: () => 0.42 }, { react: 0.32, dive: way });
    const pct = (r: { n: number; saved: number }) => `${Math.round((100 * r.saved) / r.n)}% of ${r.n}`;
    console.log(`duel saves: right guess ${pct(guessed)}, wrong ${pct(wrong)}, at random ${pct(random)}; waiting 0.32 s to see it, clean ${pct(waited)}, soft ${pct(soft)}`);
    expect(guessed.saved / guessed.n).toBeGreaterThan(0.6);
    expect(wrong.saved).toBe(0);
    expect(random.saved / random.n).toBeGreaterThan(0.08);
    expect(random.saved / random.n).toBeLessThan(0.45);
    expect(waited.saved / waited.n).toBeLessThan(0.4);
    expect(soft.saved / soft.n).toBeGreaterThan(waited.saved / waited.n + 0.2);
  }, 90_000);

  it('never comes to a number that isn’t one, however unevenly the frames come', async () => {
    const { a, b, run } = await two([0.05, 0.09]);
    const style = { aim: corner, power: () => 0.5 + 0.5 * rnd(), timed: true, react: 0.1, dive: (s: number): [number, number] => [rnd() < 0.7 ? right(s) : -right(s), 0] };
    const uneven = (one: One, p: (o: One) => PenaltyYou) => (o: One) => {
      // (a frame of hardly any time at all, and one that's been waiting, between the ordinary ones)
      for (const dt of [1e-7, 1e-4, 0.12]) if (rnd() < 0.08) one.P.stepPenalties(dt * one.sim.rate, none);
      const n = one.P.penaltyNow();
      const all: Record<string, unknown> = { ...one.arena.cam, ...one.stands, ...one.arena.puppet, roll: one.arena.roll, poseT: one.arena.poseT, shake: one.arena.shake, rate: one.sim.rate, clock: n.clock, line: n.line, step: n.step, s: n.ball.s, y: n.ball.y, d: n.ball.d, bx: n.real?.x, wx: n.real?.wx, kx: n.keeper?.x, kh: n.keeper?.hop, kt: n.keeper?.play?.t, pace: n.takers[0]?.play?.pace, tx: n.takers[0]?.home[0], hot: one.P.penalty.hot };
      for (const [k, v] of Object.entries(all)) if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${k} is ${v}: ${one.P.penalty.turn} ${one.P.penalty.phase} ${one.P.penalty.replay}`);
      return p(o);
    };
    a.replays.on = b.replays.on = true;
    a.play = uneven(a, plays(style));
    b.play = uneven(b, plays(style));
    a.link.join('ABC234', true);
    b.link.join('ABC234', false);
    expect(run(500, () => a.P.penalty.phase === 'over' && b.P.penalty.phase === 'over')).toBe(true);
    run(3);
    a.link.leave();
    b.link.leave();
  }, 30_000);

  it('never has the ball stood waiting in the air for long, near or far', async () => {
    const style = { aim: corner, power: () => 0.8, react: 0.2, dive: (s: number): [number, number] => [right(s), 0] };
    for (const [lag, most] of [[[0.04, 0.05], 0.12], [[0.15, 0.15], 0.15]] as [[number, number], number][]) {
      const { held, a, b } = await matches(1, { lag, a: style, b: style });
      expect(held, `${lag}`).toBeLessThan(most);
      a.link.leave();
      b.link.leave();
    }
  }, 30_000);

  it('picks up where it was when one of them drops out and comes back', async () => {
    const { a, b, room, run } = await two([0.05, 0.05]);
    const style = { aim: corner, power: () => 0.8, react: 0, dive: (s: number): [number, number] => [right(s), 0] };
    a.play = plays(style);
    b.play = plays(style);
    a.link.join('ABC234', true);
    b.link.join('ABC234', false);
    const taken = (o: One) => o.P.penalty.kicks.you.length + o.P.penalty.kicks.them.length;
    for (const [seat, phase] of [[1, 'run'], [0, 'flight'], [1, 'result']] as [Seat, string][]) {
      const n = room.kicks.join('').length;
      expect(run(60, () => taken(a) > n && taken(b) > n && a.P.penalty.phase === phase)).toBe(true);
      const was = [...room.kicks];
      room.cut(seat);
      run(0.2);
      expect((seat ? a : b).P.penalty.away).toBe(true);
      expect(run(5, () => a.link.status === 'on' && b.link.status === 'on')).toBe(true);
      run(0.3);
      expect(a.P.penalty.away || b.P.penalty.away).toBe(false);
      expect(room.kicks.join('|').startsWith(was[0])).toBe(true);
      // the tally's the room's, for both of them, and it's the same one's turn
      expect(taken(a)).toBe(taken(b));
      expect(a.P.penalty.turn).not.toBe(b.P.penalty.turn);
    }
    expect(run(400, () => a.P.penalty.phase === 'over' && b.P.penalty.phase === 'over')).toBe(true);
    expect(a.P.penalty.winner).not.toBe(b.P.penalty.winner);
  }, 30_000);

  it('ends when one of them leaves, or doesn’t come back; and someone else can come', async () => {
    const { a, b, room, run } = await two([0.05, 0.05]);
    a.link.join('ABC234', true);
    b.link.join('ABC234', false);
    expect(run(3, () => a.P.penalty.on && b.P.penalty.on)).toBe(true);
    const played = a.P.penaltyStats.played;
    b.link.leave();
    b.P.endPenalties();
    run(1);
    expect(a.link.status).toBe('left');
    expect(a.P.penalty.left).toBe(true);
    expect(a.P.penalty.phase).toBe('over');
    expect(a.P.penalty.winner).toBeNull();
    expect(a.P.penaltyStats.played).toBe(played);
    expect(a.sim.rate).toBe(1);
    // back again: a new one, from the start
    b.link.join('ABC234', false);
    expect(run(3, () => a.link.status === 'on' && b.P.penalty.on)).toBe(true);
    expect(a.P.penalty.left).toBe(false);
    expect(a.P.penalty.phase).toBe('intro');
    // gone, and not back in time
    b.link.leave = () => {};
    room.cut(1);
    room.open = () => {
      throw new Error('no way there');
    };
    run(1);
    expect(a.P.penalty.away).toBe(true);
    run(GRACE + 1);
    expect(a.P.penalty.left).toBe(true);
    expect(b.link.status).toBe('lost');
    expect(b.P.penalty.left).toBe(true);
    // and the ordinary one's as it was
    a.link.leave();
    a.P.endPenalties();
    expect(a.P.penalty.rival).toBeNull();
  }, 30_000);

  it('takes your kick for you if you leave them standing there', async () => {
    const { a, b, run } = await two([0.05, 0.05]);
    a.link.join('ABC234', true);
    b.link.join('ABC234', false);
    b.play = plays({});
    a.play = (one) => ({ ...none, press: one.P.penalty.phase === 'intro' || one.P.penalty.phase === 'walk' });
    expect(run(10, () => a.P.penalty.on && a.P.penalty.phase === 'set' && !a.P.penalty.waiting)).toBe(true);
    a.play = () => none;
    run(a.P.SHOT_CLOCK - 5);
    expect(a.P.penalty.phase).toBe('set');
    expect(a.P.penalty.hurry).toBeGreaterThan(0);
    run(8);
    expect(a.P.penalty.kicks.you.length).toBe(1);
  }, 30_000);
});
