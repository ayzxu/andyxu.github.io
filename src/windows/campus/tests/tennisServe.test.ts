import { describe, expect, it } from 'vitest';
import { ENCLOSURES, fenceRuns, GATE, gateLeaves } from '../venues';
import { people, stepCrowd } from '../crowdSim';
import { initialPlayer } from '../runner';
import { joinGames } from '../fieldPlay';
import { clearOfBuildings, floorAt, groundAt, isFree, outOfPosts, postAt, PITCHES } from '../world';
import { pitchLocal, pitchWorld } from '../pitches';
import { arena } from '../arena';
import { CHARGE_HOLD, CHARGE_RUN, SERVE_WIND, SWING_CONTACT, endTennis, serveBox, startTennis, stepTennis, tennis, tennisAim, tennisKeep, tossQuality, type TennisYou } from '../tennisGame';

/* Serving by the rules, the shot buttons doing what they say, and you
   kept on your side of the net and the fence. */

const DT = 1 / 60;
const L = 23.77 / 2;
const HALF_W = 8.23 / 2;
const c = PITCHES.filter((p) => p.kind === 'tennis')[1];

/** A game on court c from its −u end; you as the game sees you, moved as
    Ballgames.tsx moves you (put on your mark, kept where you're allowed) */
function game() {
  people.length = 0;
  joinGames();
  const [x, z] = pitchWorld(c, -(c.len / 2 + 1), 0);
  startTennis(c, x, z);
  const me: TennisYou = { x, y: floorAt(x, z).y, z, vx: 0, vz: 0, f: false, q: false, lob: false, aimX: 0, aimY: 0 };
  const s = initialPlayer();
  const local = (px: number, pz: number) => pitchLocal(c, px, pz);
  const put = (u: number, v: number) => {
    [me.x, me.z] = pitchWorld(c, u, v);
  };
  const frame = () => {
    if (tennis.placeYou) {
      me.x = tennis.placeYou.x;
      me.z = tennis.placeYou.z;
      tennis.placeYou = null;
    }
    stepTennis(DT, me);
    Object.assign(s, { x: me.x, y: me.y, z: me.z });
    stepCrowd(DT, s, () => true);
    me.f = me.q = me.lob = me.cancel = false;
    const keep = tennisKeep(me.x, me.z);
    if (keep) [me.x, me.z] = keep;
  };
  return { me, local, put, frame };
}

/** Run frames until `done`, or give up */
function until(frame: () => void, done: () => boolean, seconds = 20) {
  for (let t = 0; t < seconds && !done(); t += DT) frame();
  return done();
}

/** Your serve: toss, then hit at the top */
function yourServe(g: ReturnType<typeof game>, aimX: number, aimY: number) {
  until(g.frame, () => tennis.t > 0.25, 1);
  g.me.f = true;
  g.frame();
  expect(tennis.toss).not.toBeNull();
  until(g.frame, () => !!tennis.toss && tossQuality(tennis.toss) > 0.97, 3);
  g.me.aimX = aimX;
  g.me.aimY = aimY;
  g.me.f = true;
  g.frame();
  // (the swing: the racket up to it, the ball struck SERVE_WIND after the press)
  expect(tennis.flight).toBeNull();
  expect(until(g.frame, () => !!tennis.flight, SERVE_WIND + 0.1)).toBe(true);
}

describe('tennis serves', () => {
  it('serves into the box across from where the score puts you, wherever you wandered', () => {
    const g = game();
    expect(until(g.frame, () => tennis.phase === 'serve')).toBe(true);
    let ins = 0;
    let n = 0;
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [2, 1],
      [0, 3],
      [3, 3],
      [3, 2],
    ]) {
      for (let k = 0; k < 4; k++) {
        Object.assign(tennis, { server: 'you', phase: 'serve', t: 0, toss: null, tossAt: null, flight: null, faults: 0 });
        tennis.points = { you: a, them: b };
        const side = (a + b) % 2 === 0 ? 1 : -1;
        // on the wrong half, inside the court: walked back to your mark
        g.put(-5, -side * 2);
        g.frame();
        const [u, v] = g.local(g.me.x, g.me.z);
        expect(u).toBeLessThanOrEqual(-L - 0.1);
        expect(v * side).toBeGreaterThan(0.1);
        expect(Math.abs(v)).toBeLessThanOrEqual(HALF_W + 0.01);
        yourServe(g, Math.random() * 2 - 1, Math.random() * 2 - 1);
        const f = tennis.flight!;
        expect(f.serve).toBe(true);
        // the diagonal: across the centre line from you
        expect(f.box).toBe(-side);
        expect(serveBox()).toBe(-side);
        expect(Math.sign(tennis.landing!.v)).toBe(-side);
        n++;
        until(g.frame, () => tennis.phase !== 'rally' || (tennis.flight?.bounces ?? 0) > 0, 4);
        if (tennis.phase === 'rally' || tennis.banner?.text.startsWith('Ace')) ins++;
      }
    }
    // a serve hit at the top of the toss nearly always goes in
    expect(ins / n).toBeGreaterThan(0.8);
    endTennis();
  });

  it('your serve is struck at the top of the swing, a beat after the press', () => {
    const g = game();
    Object.assign(tennis, { server: 'you', phase: 'serve', t: 0, toss: null, tossAt: null, flight: null, faults: 0 });
    until(g.frame, () => tennis.t > 0.25, 1);
    g.me.f = true;
    g.frame();
    until(g.frame, () => !!tennis.toss && tossQuality(tennis.toss) > 0.97, 3);
    g.me.f = true;
    g.frame();
    // the swing's begun: the racket on its way up, SERVE_WIND short of the ball
    expect(arena.pose).toBe('serve');
    expect(arena.poseT).toBeLessThan(0);
    expect(tennis.flight).toBeNull();
    let frames = 1;
    for (; frames < 30 && !tennis.flight; frames++) {
      // (the scene's own clock for your arms)
      arena.poseT += DT;
      g.frame();
    }
    expect(Math.abs(frames * DT - SERVE_WIND)).toBeLessThan(2 * DT);
    // struck at the swing's contact: the racket at full reach
    expect(arena.pose).toBe('serve');
    expect(arena.poseT).toBeGreaterThanOrEqual(0);
    expect(arena.poseT).toBeLessThan(0.04);
    expect(tennis.flight!.serve).toBe(true);
    endTennis();
  });

  it('a ground stroke: the racket is back before the ball is there, and the ball is met where it comes nearest', () => {
    // (the same rallies every run: the dice seeded for this one)
    const dice = Math.random;
    let seed = 20261221;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const g = game();
    let hits = 0;
    let early = 0;
    for (let k = 0; k < 60 * 240 && hits < 6 && tennis.phase !== 'over'; k++) {
      const f = tennis.flight;
      // stood where their shot comes through, a racket's length to the side of it
      if (tennis.phase === 'rally' && f && f.by === 'them' && tennis.landing) g.put(Math.max(-L - 1.5, tennis.landing.u - 2.2), tennis.landing.v - 0.9);
      if (tennis.phase === 'serve' && tennis.server === 'you' && Math.random() < 0.1) g.me.f = true;
      if (tennis.phase === 'rally' && f && f.by === 'them' && f.u < 3 && !tennis.pending) g.me.f = true;
      const [yu, yv] = g.local(g.me.x, g.me.z);
      const before = f && f.by === 'them' ? { d: Math.hypot(f.u - yu, f.v - yv), closing: (f.u - yu) * f.vu + (f.v - yv) * f.vv < 0, pose: arena.pose, t: arena.poseT } : null;
      arena.poseT += DT;
      g.frame();
      const now = tennis.flight;
      if (before && now && now.by === 'you' && !now.serve) {
        hits++;
        // not struck while it's still coming closer, unless it's near enough already
        expect(!before.closing || before.d <= 1.05 + 25 * DT, `hit ${hits}: ${before.d.toFixed(2)} m off and still coming`).toBe(true);
        // the swing was under way before it, and is at its contact now
        if (before.pose === 'forehand' || before.pose === 'backhand') early++;
        expect(['forehand', 'backhand', 'serve']).toContain(arena.pose);
        if (arena.pose !== 'serve') expect(arena.poseT).toBeGreaterThanOrEqual(SWING_CONTACT - 0.04);
      }
      // (taken back and waiting: never past its contact before the ball's struck)
      if (before && now && now.by === 'them' && (arena.pose === 'forehand' || arena.pose === 'backhand')) expect(arena.poseT).toBeLessThan(SWING_CONTACT + DT);
    }
    Math.random = dice;
    expect(hits).toBeGreaterThanOrEqual(4);
    expect(early).toBeGreaterThanOrEqual(hits - 1);
    endTennis();
  });

  it('sets your feet once the ball is tossed, and lets the keys aim', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve' && tennis.t > 0.25);
    g.me.f = true;
    g.frame();
    expect(tennis.toss).not.toBeNull();
    expect(arena.run).toBe(0);
    const at = g.local(g.me.x, g.me.z);
    // trying to walk off: put straight back
    g.put(at[0] + 2, at[1] + 2);
    g.frame();
    const now = g.local(g.me.x, g.me.z);
    expect(Math.hypot(now[0] - at[0], now[1] - at[1])).toBeLessThan(0.01);
    endTennis();
  });

  it('has them serve to the box across from them, the one you are standing in front of', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 3],
    ]) {
      Object.assign(tennis, { server: 'them', phase: 'serve', t: 0, toss: null, tossAt: null, flight: null, faults: 0 });
      tennis.points = { you: a, them: b };
      const side = (a + b) % 2 === 0 ? 1 : -1;
      expect(until(g.frame, () => !!tennis.flight && tennis.flight.serve, 8)).toBe(true);
      const f = tennis.flight!;
      // their right is your left: on even points they serve from −v, to your right
      expect(Math.sign(f.v)).toBe(-side);
      expect(f.box).toBe(side);
      expect(serveBox()).toBe(side);
      expect(Math.sign(tennis.landing!.v)).toBe(side);
    }
    endTennis();
  });
});

describe('tennis controls', () => {
  /** A ball coming straight at you from the far side, bounced */
  function incoming(g: ReturnType<typeof game>, off = 0) {
    g.put(-L, 0);
    Object.assign(tennis, { phase: 'rally', t: 0, server: 'you', pending: null, charge: 0, plan: null, landing: null });
    tennis.flight = { u: -L + 4, v: off, h: 1, vu: -12, vv: 0, vh: 0.5, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
  }
  const press = (g: ReturnType<typeof game>, keys: Partial<TennisYou>) => {
    Object.assign(g.me, keys);
    g.frame();
  };

  it('puts back a ball that comes right to you, softly, with nothing pressed', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    incoming(g);
    until(g.frame, () => tennis.flight?.by === 'you' || tennis.phase !== 'rally', 1);
    expect(tennis.flight?.by).toBe('you');
    expect(tennis.lastShot).toBe('topspin');
    // softer than a swing
    const auto = Math.hypot(tennis.flight!.vu, tennis.flight!.vv);
    incoming(g);
    press(g, { f: true });
    until(g.frame, () => tennis.flight?.by === 'you' || tennis.phase !== 'rally', 1);
    expect(Math.hypot(tennis.flight!.vu, tennis.flight!.vv)).toBeGreaterThan(auto);
    endTennis();
  });

  it('leaves a ball that is landing out alone, for the point', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    g.put(-L + 1, 0);
    Object.assign(tennis, { phase: 'rally', t: 0, pending: null, plan: null });
    tennis.points = { you: 0, them: 0 };
    // waist high past you, landing a few metres long
    tennis.flight = { u: -L + 3, v: 0, h: 1.1, vu: -14, vv: 0, vh: 0.2, spin: 0, shot: 'flat', by: 'them', charge: 0, bounces: 0, serve: false, box: 0 };
    tennis.landing = { u: -L - 3, v: 0 };
    until(g.frame, () => tennis.phase !== 'rally', 2);
    expect(tennis.points.you).toBe(1);
    endTennis();
  });

  it('does what each button says: Hit, Slice, Lob, a short slice drops, both at once go flat', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    const cases: [Partial<TennisYou>[], string][] = [
      [[{ f: true }], 'topspin'],
      [[{ q: true }], 'slice'],
      [[{ lob: true }], 'lob'],
      [[{ q: true, aimY: -1 }], 'drop'],
      [[{ f: true, q: true }], 'flat'],
      // a beat apart is still together
      [[{ f: true }, { q: true }], 'flat'],
      // later: a change of mind
      [[{ f: true }, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, { q: true }], 'slice'],
      [[{ q: true }, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, { lob: true }], 'lob'],
    ];
    for (const [presses, shot] of cases) {
      incoming(g, 0.4);
      // pressed early, as the ball comes (the frames before it's there)
      Object.assign(tennis.flight!, { u: -L + 6, vh: 2.5 });
      tennis.power.you = 0;
      for (const p of presses) press(g, { aimY: 0, ...p });
      g.me.aimY = presses.find((p) => p.aimY !== undefined)?.aimY ?? 0;
      until(g.frame, () => tennis.flight?.by === 'you' || tennis.phase !== 'rally', 1.5);
      g.me.aimY = 0;
      expect(tennis.lastShot, JSON.stringify(presses)).toBe(shot);
    }
    // with Power full, both at once: a comet
    incoming(g, 0.4);
    Object.assign(tennis.flight!, { u: -L + 6, vh: 2.5 });
    tennis.power.you = 1;
    press(g, { f: true, q: true });
    until(g.frame, () => tennis.flight?.by === 'you' || tennis.phase !== 'rally', 1.5);
    expect(tennis.lastShot).toBe('comet');
    endTennis();
  });

  it('slows you to a shuffle while a shot charges, and Shift drops the charge to run again', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    g.put(-L, 0);
    Object.assign(tennis, { phase: 'rally', t: 0, pending: null, charge: 0, plan: null, landing: null });
    // their ball, still on its way: a long wait to charge through
    const far = () => {
      tennis.flight = { u: 6, v: 0, h: 1.5, vu: 0, vv: 0, vh: 0, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
    };
    far();
    g.frame();
    expect(arena.run).toBe(7);
    expect(arena.sprint).toBe(8.2);
    press(g, { f: true });
    // a press just as the ball gets there hardly slows you
    g.frame();
    expect(arena.run).toBeGreaterThan(5.5);
    // a moment on, a shuffle, sprinting or not
    for (let i = 0; i < 20; i++) {
      far();
      g.frame();
    }
    expect(tennis.pending).not.toBeNull();
    expect(tennis.charge).toBeGreaterThan(0);
    expect(arena.run).toBeCloseTo(CHARGE_RUN, 5);
    expect(arena.sprint).toBeCloseTo(CHARGE_RUN, 5);
    expect(CHARGE_RUN).toBeLessThan(2.5);
    // Shift: the charge goes, and your legs come back
    press(g, { cancel: true });
    expect(tennis.pending).toBeNull();
    expect(tennis.charge).toBe(0);
    expect(arena.run).toBe(7);
    expect(arena.sprint).toBe(8.2);
    endTennis();
  });

  it("lets a charge go when it isn't used: held too long, or the ball gone past", () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    g.put(-L, 0);
    Object.assign(tennis, { phase: 'rally', t: 0, pending: null, charge: 0, plan: null, landing: null });
    // a ball that never comes: wound up, full, and then gone, with your legs back
    const far = () => {
      tennis.flight = { u: 6, v: 0, h: 1.5, vu: 0, vv: 0, vh: 0, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
    };
    far();
    press(g, { f: true });
    let full = false;
    let held = 0;
    for (let i = 0; i < 600 && tennis.pending; i++) {
      far();
      g.frame();
      if (tennis.charge >= 1) full = true;
      if (full && tennis.pending) held += 1 / 60;
    }
    expect(full).toBe(true);
    expect(tennis.pending).toBeNull();
    expect(tennis.charge).toBe(0);
    expect(held).toBeGreaterThan(CHARGE_HOLD - 0.3);
    expect(held).toBeLessThan(CHARGE_HOLD + 0.3);
    expect(arena.pose).not.toBe('charge');
    far();
    g.frame();
    expect(arena.run).toBe(7);
    // wound up again, and the ball goes by wide of you: gone at once
    press(g, { f: true });
    expect(tennis.pending).not.toBeNull();
    tennis.flight = { u: -L - 3, v: 4, h: 1, vu: -10, vv: 0, vh: 0, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
    g.frame();
    expect(tennis.pending).toBeNull();
    expect(tennis.charge).toBe(0);
    endTennis();
  });

  it('keeps you on your own side of the net', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    Object.assign(tennis, { phase: 'rally', t: 0 });
    tennis.flight = { u: 5, v: 0, h: 1, vu: 0, vv: 0, vh: 0, spin: 0, shot: 'topspin', by: 'you', charge: 0, bounces: 0, serve: false, box: 0 };
    const keep = tennisKeep(...pitchWorld(c, 4, 1));
    expect(keep).not.toBeNull();
    const [u, v] = g.local(...keep!);
    expect(u).toBeCloseTo(-0.5, 3);
    expect(v).toBeCloseTo(1, 3);
    expect(tennisKeep(...pitchWorld(c, -3, 1))).toBeNull();
    endTennis();
  });
});

describe('the aim marker', () => {
  it('shows where your shot will land as you aim, tightening as it charges', () => {
    const g = game();
    until(g.frame, () => tennis.phase === 'serve');
    expect(tennisAim()).toBeNull();
    let n = 0;
    let missU = 0;
    let missV = 0;
    for (const [ax, ay, press] of [
      [0, 0, 'f'],
      [1, 0, 'f'],
      [-1, 1, 'f'],
      [1, -1, 'f'],
      [-1, 0, 'q'],
      [0, 1, 'lob'],
      [1, -1, 'q'],
      [0, 0, ''],
    ] as const) {
      for (let k = 0; k < 6; k++) {
        g.put(-L, 0);
        Object.assign(tennis, { phase: 'rally', t: 0, pending: null, charge: 0, plan: null, landing: null });
        tennis.power.you = 0;
        tennis.flight = { u: -L + 6, v: 0.4, h: 1, vu: -12, vv: 0, vh: 2.5, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
        Object.assign(g.me, { aimX: ax, aimY: ay });
        if (press) Object.assign(g.me, { [press]: true });
        g.frame();
        // the patch is on their side, and shrinks as the shot charges
        let a = tennisAim()!;
        expect(a).not.toBeNull();
        expect(a.u).toBeGreaterThan(0);
        const first = a.r;
        let last = a;
        until(
          g.frame,
          () => {
            const now = tennisAim();
            if (now) last = now;
            return tennis.flight?.by === 'you' || tennis.phase !== 'rally';
          },
          1.5,
        );
        a = last;
        if (press) expect(a.r).toBeLessThan(first);
        expect(tennis.flight?.by).toBe('you');
        expect(tennis.lastShot).toBe(a.shot);
        // and the ball lands inside it
        const land = tennis.landing!;
        expect(Math.abs(land.u - a.u), `${ax},${ay},${press}`).toBeLessThanOrEqual(a.r + 1e-6);
        expect(Math.abs(land.v - a.v), `${ax},${ay},${press}`).toBeLessThanOrEqual(a.r + 1e-6);
        missU += land.u - a.u;
        missV += land.v - a.v;
        n++;
        // gone once the ball's on its way to them
        expect(tennisAim()).toBeNull();
      }
    }
    // centred on where the shots go, not off to one side
    expect(Math.abs(missU / n)).toBeLessThan(0.3);
    expect(Math.abs(missV / n)).toBeLessThan(0.3);
    // aiming moves it: right is right, deep is deep
    g.put(-L, 0);
    Object.assign(tennis, { phase: 'rally', t: 0, pending: null, charge: 0, plan: null, landing: null });
    tennis.flight = { u: 6, v: 0, h: 1, vu: -12, vv: 0, vh: 1, spin: 0, shot: 'topspin', by: 'them', charge: 0, bounces: 1, serve: false, box: 0 };
    const at = (aimX: number, aimY: number) => {
      Object.assign(g.me, { aimX, aimY });
      g.frame();
      tennis.flight!.u = 6;
      return tennisAim()!;
    };
    const mid = at(0, 0);
    expect(at(1, 0).v).toBeGreaterThan(mid.v + 2);
    expect(at(-1, 0).v).toBeLessThan(mid.v - 2);
    expect(at(0, 1).u).toBeGreaterThan(mid.u + 1);
    expect(at(0, -1).u).toBeLessThan(mid.u - 1);
    endTennis();
  });

  it('shows where your serve will land once it is tossed, in the box the score says', () => {
    const g = game();
    expect(until(g.frame, () => tennis.phase === 'serve')).toBe(true);
    for (let i = 0; i < 6; i++) {
      tennis.points = { you: i % 3, them: (i >> 1) % 2 };
      Object.assign(tennis, { phase: 'serve', server: 'you', t: 0, toss: null, tossAt: null, faults: 0 });
      until(g.frame, () => tennis.t > 0.25, 1);
      expect(tennisAim()).toBeNull();
      g.me.f = true;
      g.frame();
      until(g.frame, () => !!tennis.toss && tossQuality(tennis.toss) > 0.97, 3);
      g.me.aimX = i % 2 ? 1 : -1;
      const a = tennisAim()!;
      g.frame();
      const b = tennisAim()!;
      expect(a.shot).toBe('serve');
      expect(Math.sign(b.v)).toBe(serveBox());
      g.me.f = true;
      g.frame();
      // (struck SERVE_WIND after the press: wait for this serve itself, not a
      // landing left over from the point before)
      expect(until(g.frame, () => !!tennis.flight && tennis.flight.by === 'you' && tennis.flight.serve, SERVE_WIND + 0.1)).toBe(true);
      const land = tennis.landing!;
      expect(Math.abs(land.u - b.u)).toBeLessThanOrEqual(b.r + 0.05);
      expect(Math.abs(land.v - b.v)).toBeLessThanOrEqual(b.r + 0.05);
      g.me.aimX = 0;
      until(g.frame, () => tennis.phase === 'serve', 20);
    }
    endTennis();
  });
});

/* Your legs, as CampusScene.tsx moves you on foot: in steps of under 0.4 m,
   each axis only if you can stand there, then out of any post you overlap */
const BODY = 0.25;
function walk(p: { x: number; z: number; vx: number; vz: number }, dt: number) {
  const y = groundAt(p.x, p.z);
  const canStand = (x: number, z: number) => isFree(x, z, 0.38, y, -1) && !postAt(x, z, BODY, y);
  const steps = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vz) * dt) / 0.4));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    if (canStand(p.x + p.vx * h, p.z)) p.x += p.vx * h;
    if (canStand(p.x, p.z + p.vz * h)) p.z += p.vz * h;
  }
  const out = outOfPosts(p.x, p.z, BODY, y);
  if (out && clearOfBuildings(p.x + out[0], p.z + out[1], 0.38, y)) {
    p.x += out[0];
    p.z += out[1];
  }
}

describe('you and the tennis fences', () => {
  it('never runs through the chain-link, flat out or knocked back, at a slow frame rate', () => {
    let blocked = 0;
    for (const e of ENCLOSURES) {
      const gates = fenceRuns(e).gates.map(([ax, az, bx, bz]) => pitchLocal(e, (ax + bx) / 2, (az + bz) / 2));
      const byGate = (x: number, z: number) => {
        const [u, v] = pitchLocal(e, x, z);
        return gates.some(([gu, gv]) => Math.hypot(gu - u, gv - v) < GATE / 2 + 0.6);
      };
      const inside = (u: number, v: number) => Math.abs(u) < e.hu && Math.abs(v) < e.hv;
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * Math.PI * 2 + 0.013;
        for (const [speed, from] of [
          [8.2, 'in'],
          [14, 'in'],
          [9, 'out'],
        ] as const) {
          // from the middle out, or from outside in
          const du = Math.cos(a);
          const dv = Math.sin(a);
          const reach = Math.min(Math.abs(e.hu / (du || 1e-9)), Math.abs(e.hv / (dv || 1e-9)));
          const hitU = du * reach;
          const hitV = dv * reach;
          // (a gate's an opening: through one is fine)
          if (gates.some(([gu, gv]) => Math.hypot(gu - hitU, gv - hitV) < GATE / 2 + 0.7)) continue;
          const [su, sv] = from === 'in' ? [0, 0] : [hitU + du * 2.5, hitV + dv * 2.5];
          const sgn = from === 'in' ? 1 : -1;
          const [x, z] = pitchWorld(e, su, sv);
          const [tx, tz] = pitchWorld(e, su + du * sgn, sv + dv * sgn);
          if (!isFree(x, z, 0.38, groundAt(x, z), BODY)) continue;
          const p = { x, z, vx: (tx - x) * speed, vz: (tz - z) * speed };
          const vx = p.vx;
          const vz = p.vz;
          let gate = false;
          for (let t = 0; t < 4; t += 0.05) {
            p.vx = vx;
            p.vz = vz;
            walk(p, 0.05);
            // (slid along the fence to a gate and out through it: that's what gates are for)
            gate ||= byGate(p.x, p.z);
          }
          if (gate) continue;
          const [u, v] = pitchLocal(e, p.x, p.z);
          expect(inside(u, v), `${from} at ${speed} m/s, angle ${a.toFixed(2)}`).toBe(from === 'in');
          blocked++;
        }
      }
    }
    expect(blocked).toBeGreaterThan(200);
  });

  it('can’t walk through a gate standing open, from either side', () => {
    let tried = 0;
    for (const e of ENCLOSURES) {
      for (const [hx, hz, fx, fz] of gateLeaves(e)) {
        const mx = (hx + fx) / 2;
        const mz = (hz + fz) / 2;
        // across the leaf, from either face
        const nx = -(fz - hz);
        const nz = fx - hx;
        const n = Math.hypot(nx, nz);
        for (const s of [-1, 1]) {
          const p = { x: mx + (s * nx * 1.2) / n, z: mz + (s * nz * 1.2) / n, vx: (-s * nx * 9) / n, vz: (-s * nz * 9) / n };
          if (!isFree(p.x, p.z, 0.38, groundAt(p.x, p.z), BODY)) continue;
          for (let t = 0; t < 1; t += 0.05) walk(p, 0.05);
          const side = (p.x - mx) * nx + (p.z - mz) * nz;
          expect(Math.sign(side)).toBe(s);
          tried++;
        }
      }
    }
    // (every gate, from at least one side: the other may be up against the fence)
    expect(tried).toBeGreaterThanOrEqual(ENCLOSURES.reduce((n, e) => n + gateLeaves(e).length, 0));
  });
});
