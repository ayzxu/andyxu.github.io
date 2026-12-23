import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arena } from '../arena';
import { balls, makeBall, stepBalls } from '../ballPhysics';
import { people } from '../crowdSim';
import { NET_FOOT, NET_GIVE, goalLocal, goalWorld, goals, hitGoal, stepNets, type InGoal } from '../goal';
import { REACH, bodyLine, diveAt, stanceAt, type Dive } from '../keeping';
import { playAreas } from '../keepOff';
import {
  FILL,
  ON_TIME,
  PERFECT,
  RUN,
  SPOT,
  SWEET,
  endPenalties,
  goalsOf,
  handsTo,
  matchKick,
  keeperPlan,
  penalty,
  penaltyButton,
  penaltyNear,
  penaltyNow,
  shotOf,
  startPenalties,
  stepPenalties,
  tapAt,
  theirShot,
  timed,
  winnerOf,
  yourDive,
  type Kick,
  type PenaltyYou,
} from '../penalty';
import { GOAL } from '../pitches';
import { replays } from '../replay';
import { sim } from '../sim';
import { stands } from '../stands';
import { mulberry as seeded } from './seeded';

const R = 0.11;
const DT = 1 / 60;
const g = goals()[1];
const none: PenaltyYou = { press: false, aimX: 0, aimY: 0 };
const press = { ...none, press: true };
const hold = { ...none, hold: true };

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(seeded(7));
});
afterEach(() => {
  endPenalties();
  replays.on = true;
  vi.restoreAllMocks();
});

const start = () => {
  const [x, z] = goalWorld(g, 0, 15);
  startPenalties(x, z);
};
/** The opening, or the faces before a kick, skipped */
const skip = () => {
  for (let i = 0; i < 200 && (penalty.phase === 'intro' || penalty.phase === 'walk'); i++) stepPenalties(DT, i % 30 === 25 ? press : none);
};
type Way = { x?: number; y?: number; t?: number; tap?: number; chip?: boolean; stutter?: number };
/** Take your kick: aim (keys held this long), run up, hold the power till
    it's `power` and let go, and `tap` this long before the strike */
function kick(power: number, way: Way = {}, each?: () => void) {
  const go = (inp: PenaltyYou) => {
    stepPenalties(DT, inp);
    each?.();
  };
  skip();
  for (let t = 0; t < 0.3; t += DT) go(none);
  for (let t = 0; t < (way.t ?? 0); t += DT) go({ press: false, aimX: way.x ?? 0, aimY: way.y ?? 0 });
  if (way.chip) go({ ...none, chip: true });
  go(press);
  expect(penalty.phase).toBe('run');
  let ran = 0;
  for (let i = 0; i < 300 && penalty.phase === 'run'; i++) {
    ran += DT;
    const left = -penaltyNow().clock;
    const now = { ...none, stutter: ran < (way.stutter ?? 0) };
    if (penalty.power === null) go({ ...now, hold: penalty.meter < power });
    else go({ ...now, press: way.tap !== undefined && !penalty.tapped && left - DT <= way.tap });
  }
  for (let i = 0; i < 400 && penalty.phase === 'flight'; i++) go(none);
  expect(penalty.phase).toBe('result');
}
/** What comes after a kick, let run (or skipped), to the next one's faces, or the end of it all */
const onward = (inp = none) => {
  const n = penalty.kicks.you.length + penalty.kicks.them.length;
  for (let i = 0; i < 2000 && (penalty.phase === 'result' || penalty.replay); i++) stepPenalties(DT, i % 40 === 39 ? { ...inp, press: true } : inp);
  expect(penalty.kicks.you.length + penalty.kicks.them.length).toBe(n);
};
/** On until it's `turn`'s kick, or it's over */
const until = (phase: string, inp = none, max = 1200) => {
  for (let i = 0; i < max && penalty.phase !== phase; i++) stepPenalties(DT, inp);
};

describe('a soccer goal', () => {
  it('stands at each end of the pitch, facing it, a kicker’s right to the right', () => {
    expect(goals().length).toBeGreaterThanOrEqual(2);
    for (const o of goals()) {
      // out of the goal is toward the middle of the pitch
      const [, d] = goalLocal(o, o.pitch.x, o.pitch.z);
      expect(d).toBeCloseTo(o.pitch.len / 2, 5);
      // right of someone facing −o: with y up, (fx, fz) → (−fz, fx)
      expect(o.rx).toBeCloseTo(o.oz, 6);
      expect(o.rz).toBeCloseTo(-o.ox, 6);
      const [x, z] = goalWorld(o, 1.5, 4);
      const [s, back] = goalLocal(o, x, z);
      expect(s).toBeCloseTo(1.5, 6);
      expect(back).toBeCloseTo(4, 6);
    }
  });

  const fly = (b: InGoal, secs = 3) => {
    const hits: string[] = [];
    let deep = 0;
    for (let t = 0; t < secs; t += 0.002) {
      const prev = b.d;
      b.vy -= 9.81 * 0.002;
      b.s += b.vs * 0.002;
      b.y += b.vy * 0.002;
      b.d += b.vd * 0.002;
      if (b.y < R) {
        b.y = R;
        b.vy = 0;
      }
      const { hit } = hitGoal(g, b, R, 0.002, prev);
      if (hit) hits.push(hit);
      deep = Math.min(deep, b.d);
    }
    return { hits, deep };
  };
  const ball = (s: number, y: number, vd: number): InGoal => ({ s, y, d: 1, vs: 0, vy: 0.4, vd, in: false });

  it('holds a hard shot in its net: pushed out, never through, and it drops', () => {
    for (const [s, y] of [[0, 1.2], [3.2, 0.4], [-2.5, 2.1]]) {
      stepNets(DT);
      const b = ball(s, y, -28);
      const { hits, deep } = fly(b);
      expect(hits).toContain('net');
      expect(b.in).toBe(true);
      expect(deep).toBeGreaterThan(-NET_FOOT - NET_GIVE - 0.2);
      expect(b.d).toBeLessThan(0);
      expect(b.d).toBeGreaterThan(-NET_FOOT - 0.2);
      expect(b.y).toBeCloseTo(R, 1);
      expect(Math.hypot(b.vs, b.vd)).toBeLessThan(0.4);
    }
  });

  it('comes back off a post and the bar, and isn’t in', () => {
    const post = ball(GOAL.half, 1, -22);
    expect(fly(post, 0.3).hits[0]).toBe('post');
    expect(post.in).toBe(false);
    expect(post.vd).toBeGreaterThan(5);
    const bar = ball(0.5, GOAL.height, -22);
    expect(fly(bar, 0.1).hits[0]).toBe('bar');
    expect(bar.in).toBe(false);
  });

  it('keeps a ball out from behind and the sides', () => {
    const b: InGoal = { s: 0, y: 0.5, d: -4, vs: 0, vy: 0, vd: 12, in: false };
    fly(b, 1);
    expect(b.in).toBe(false);
    expect(b.d).toBeLessThan(-1);
  });

  it('takes a ball you kick in any time, not only in a shootout', () => {
    const o = goals()[1];
    const [x, z] = goalWorld(o, 1, 9);
    const b = makeBall('soccer', x, o.y + 0.6, z, true);
    Object.assign(b, { vx: -o.ox * 18, vy: 2.5, vz: -o.oz * 18 });
    balls.push(b);
    for (let i = 0; i < 240; i++) {
      stepBalls(DT, x, z);
      stepNets(DT);
      expect(goalLocal(o, b.x, b.z)[1]).toBeGreaterThan(-NET_FOOT - NET_GIVE - 0.2);
    }
    const [s, d] = goalLocal(o, b.x, b.z);
    expect(d).toBeLessThan(0);
    expect(Math.abs(s)).toBeLessThan(GOAL.half);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(0.3);
    balls.splice(balls.indexOf(b), 1);
  });

  it('settles once the ball’s let go of it', () => {
    const b = ball(0, 1.2, -25);
    let most = 0;
    for (let i = 0; i < 600; i++) {
      fly(b, 0.016);
      most = Math.max(most, g.net.out);
      stepNets(0.016);
    }
    expect(most).toBeGreaterThan(0.15);
    // (with the ball lying at the foot of it)
    b.d = 5;
    b.in = false;
    for (let i = 0; i < 300; i++) stepNets(0.016);
    expect(g.net.out).toBe(0);
  });
});

describe('a keeper’s dive', () => {
  const dives: [string, Dive][] = [
    ['low', { ...yourDive(0, 1, -1), hs: 2.6 }],
    ['level', yourDive(0, -1, 0)],
    ['high', { ...yourDive(0.2, 1, 1), hs: 2.5 }],
    ['in good time', { ...yourDive(0, 1, 0, 0.6), hs: 2.4 }],
    ['near and low', { ...yourDive(0, -1, -1), hs: -0.9, hy: 0.25 }],
  ];
  it('gets the hands to the ball at full stretch', () => {
    for (const [what, d] of dives) {
      const { palms } = bodyLine(d, d.T);
      expect(Math.hypot(palms[0] - d.hs, palms[1] - d.hy), what).toBeLessThan(0.25);
    }
  });
  it('goes at once, comes down on the side and gets up again, with no jumps on the way', () => {
    for (const [what, d] of dives) {
      let was = diveAt(d, 0);
      const from = was.hips[0];
      for (let t = 1 / 60; t < 3; t += 1 / 60) {
        const a = diveAt(d, t);
        expect(Math.abs(a.hips[0] - was.hips[0]), `${what} across at ${t.toFixed(2)}`).toBeLessThan(0.17);
        expect(Math.abs(a.hips[1] - was.hips[1]), `${what} up at ${t.toFixed(2)}`).toBeLessThan(0.1);
        expect(Math.abs(a.roll - was.roll), `${what} tip at ${t.toFixed(2)}`).toBeLessThan(0.17);
        // (never into the ground, nor thrown up over the bar)
        expect(a.hips[1], what).toBeGreaterThan(0.15);
        expect(a.hips[1], what).toBeLessThan(1.6);
        for (const v of [a.out, a.laid, a.rise]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        for (const l of ['near', 'far'] as const)
          for (const k of ['arm', 'leg'] as const)
            for (const x of ['rx', 'rz', 'bend'] as const) expect(Math.abs(a[l][k][x] - was[l][k][x]), `${what} ${l} ${k} ${x} at ${t.toFixed(2)}`).toBeLessThan(0.55);
        was = a;
      }
      // off already, a tenth of a second in, however long there is
      const soon = diveAt(d, 0.1);
      expect(Math.sign(soon.roll), what).toBe(d.way);
      expect(Math.abs(soon.roll) + Math.abs(soon.hips[0] - from), what).toBeGreaterThan(0.25);
      // laid out on the side, then stood
      expect(Math.abs(diveAt(d, 1.1).roll), what).toBeGreaterThan(1.4);
      expect(Math.abs(was.roll), what).toBeLessThan(0.02);
      expect(was.hips[1], what).toBeGreaterThan(0.75);
    }
    // no further than arms and a push off the ground go
    expect(Math.abs(bodyLine(dives[0][1], 1).palms[0])).toBeLessThan(REACH + 1.5);
  });
  it('goes down at a low one, not up and over it; and up for a high one', () => {
    const most = (d: Dive) => Math.max(...Array.from({ length: 40 }, (_, i) => diveAt(d, (i / 40) * d.T).hips[1]));
    const stood = diveAt(dives[0][1], 0).hips[1];
    expect(most({ ...yourDive(0, 1, -1, 0.6), hs: 2.6, hy: 0.2 })).toBeLessThan(stood + 0.07);
    expect(most({ ...yourDive(0, 1, 1, 0.5), hs: 2.4, hy: 2.2 })).toBeGreaterThan(stood + 0.2);
  });
  it('steps along the line, a foot at a time, and stands still in between', () => {
    const feet = (step: number) => {
      const a = stanceAt({ v: 1.9, step, low: 0, hop: 0 }, 0);
      return [a.near.leg, a.far.leg];
    };
    // the one that way goes out, bent, and the other closes up after it
    const [n1, f1] = feet(Math.PI / 2);
    expect(n1.bend).toBeGreaterThan(f1.bend + 0.3);
    const [n2, f2] = feet(Math.PI * 1.5);
    expect(f2.bend).toBeGreaterThan(n2.bend + 0.3);
    expect(feet(Math.PI)[0].rz).toBeGreaterThan(feet(0)[0].rz + 0.2);
    // set lower for it, the hips come down
    expect(stanceAt({ v: 0, step: 0, low: 1, hop: 0 }, 0).hips[1]).toBeLessThan(stanceAt({ v: 0, step: 0, low: 0, hop: 0 }, 0).hips[1] - 0.03);
  });
});

describe('the kick', () => {
  it('goes where it’s aimed on a perfect strike', () => {
    for (const [s, y] of [[-3, 0.4], [0, 1], [2.8, 1.9]]) {
      const shot = shotOf({ s, y }, (PERFECT[0] + PERFECT[1]) / 2);
      expect(shot.s).toBeCloseTo(s, 0);
      expect(Math.hypot(shot.s - s, shot.y - y)).toBeLessThan(0.08);
      expect(shot.T).toBeLessThan(0.52);
    }
  });
  it('is slow when it’s soft, and climbs over the bar when it’s hit too hard', () => {
    const soft = shotOf({ s: 2, y: 1.8 }, 0.25);
    const good = shotOf({ s: 2, y: 1.8 }, 0.8);
    expect(soft.T).toBeGreaterThan(good.T * 1.4);
    expect(soft.y).toBeLessThan(1);
    let over = 0;
    for (let i = 0; i < 50; i++) if (shotOf({ s: 0, y: 1 }, 1).y > GOAL.height) over++;
    expect(over).toBe(50);
  });
  it('is truer and harder tapped on the instant, and wilder tapped off it', () => {
    const wide = (tapped: 'green' | 'off' | null) => {
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const shot = shotOf({ s: 2.5, y: 1 }, 0.74, { tapped });
        n += Math.hypot(shot.s - 2.5, shot.y - 1);
      }
      return n / 300;
    };
    expect(wide('green')).toBeLessThan(wide(null) * 0.3);
    expect(wide('off')).toBeGreaterThan(wide(null) * 1.2);
    expect(shotOf({ s: 2, y: 1 }, 0.8, { tapped: 'green' }).T).toBeLessThan(shotOf({ s: 2, y: 1 }, 0.8).T);
    expect(tapAt(ON_TIME.at)).toBe('green');
    expect(tapAt(ON_TIME.at + ON_TIME.near)).toBe('near');
    expect(tapAt(0.5)).toBe('off');
  });
  it('chipped, goes up over a keeper’s head and comes down under the bar', () => {
    const shot = shotOf({ s: 0, y: 0.95 }, 0.8, { chip: true, luck: [0, 0] });
    let top = 0;
    for (let t = 0; t < shot.T; t += 0.01) top = Math.max(top, R + shot.vy * t - 4.905 * t * t);
    expect(top).toBeGreaterThan(2.2);
    expect(shot.y).toBeLessThan(GOAL.height - 0.3);
    expect(shot.T).toBeGreaterThan(0.95);
    // a keeper's mostly gone by then, till they've seen a couple
    const stood = (chips: number) => {
      let n = 0;
      for (let i = 0; i < 400; i++) if (!keeperPlan(shot, 2, chips).dive.way) n++;
      return n / 400;
    };
    expect(stood(1)).toBeLessThan(0.35);
    expect(stood(3)).toBeGreaterThan(stood(1) + 0.25);
  });
  it('says how the power was timed', () => {
    expect(timed((PERFECT[0] + PERFECT[1]) / 2).word).toBe('Perfect!');
    expect(timed(SWEET[0] + 0.01).word).toBe('Good');
    expect(timed(0.3).word).toBe('Too soft');
    expect(timed(1).word).toBe('Too hard');
  });
  it('is read more often the longer it takes to get there', () => {
    const right = (T: number) => {
      let n = 0;
      for (let i = 0; i < 400; i++) if (keeperPlan({ s: 2, y: 1, T }, 1).dive.way === 1) n++;
      return n / 400;
    };
    expect(right(0.48)).toBeGreaterThan(0.3);
    expect(right(0.48)).toBeLessThan(0.55);
    expect(right(0.85)).toBeGreaterThan(0.85);
  });
});

describe('the shootout', () => {
  const G: Kick = 'goal';
  const X: Kick = 'saved';
  it('is won as soon as it can’t be caught, and goes on level after five', () => {
    expect(winnerOf([], [])).toBe(null);
    expect(winnerOf([G, G, G], [X, X, X])).toBe('you');
    expect(winnerOf([G, G, G], [X, X])).toBe(null);
    expect(winnerOf([X, X, X], [G, G])).toBe(null);
    expect(winnerOf([X, X, X, X], [G, G])).toBe('them');
    expect(winnerOf([G, G, G, G, G], [G, G, G, G, G])).toBe(null);
    // sudden death: a kick each before it counts
    expect(winnerOf([G, G, G, G, G, G], [G, G, G, G, G])).toBe(null);
    expect(winnerOf([G, G, G, G, G, G], [G, G, G, G, G, X])).toBe('you');
    expect(winnerOf([G, G, G, G, G, X], [G, G, G, G, G, G])).toBe('them');
  });

  it('starts by a goal, takes its end of the pitch, and leaves it as it was', () => {
    const before = people.length;
    const had = balls.length;
    const [x, z] = goalWorld(g, 3, 15);
    expect(penaltyNear(x, z)).toBe(g);
    expect(penaltyNear(g.pitch.x + 400, g.pitch.z)).toBe(null);
    start();
    expect(penalty.on).toBe(true);
    expect(arena.on).toBe(true);
    expect(people.length).toBeGreaterThan(before);
    expect(playAreas().length).toBe(1);
    stepPenalties(DT, none);
    expect(arena.puppet).not.toBe(null);
    endPenalties();
    expect(people.length).toBe(before);
    expect(balls.length).toBe(had);
    expect(playAreas().length).toBe(0);
    expect(arena.on).toBe(false);
    expect(arena.puppet).toBe(null);
    expect(arena.roll).toBe(0);
    expect(stands.on).toBe(false);
    expect(sim.rate).toBe(1);
  });

  it('aims with the arrows, inside the frame', () => {
    start();
    skip();
    for (let i = 0; i < 20; i++) stepPenalties(DT, { press: false, aimX: 1, aimY: 0 });
    expect(penalty.aim.s).toBeGreaterThan(0.5);
    const y = penalty.aim.y;
    for (let i = 0; i < 400; i++) stepPenalties(DT, { press: false, aimX: 1, aimY: 1 });
    expect(penalty.aim.s).toBeLessThan(GOAL.half - R);
    expect(penalty.aim.y).toBeGreaterThan(y);
    expect(penalty.aim.y).toBeLessThan(GOAL.height - R);
  });

  it('runs up on the button, fills the power for as long as it’s held, and it’s yours when you let go', () => {
    start();
    expect(penalty.phase).toBe('intro');
    expect(penaltyButton()).toBe('Skip');
    skip();
    expect(penaltyButton()).toBe('Run up');
    for (let i = 0; i < 20; i++) stepPenalties(DT, none);
    stepPenalties(DT, { ...press, hold: true });
    expect(penaltyButton()).toBe('Shoot');
    // (only a tap, to run up: that isn't the power)
    for (let i = 0; i < 9; i++) stepPenalties(DT, hold);
    for (let i = 0; i < 5; i++) stepPenalties(DT, none);
    expect(penalty.power).toBe(null);
    expect(penalty.meter).toBe(0);
    let m = 0;
    let t = 0;
    while (penalty.meter < 0.8) {
      stepPenalties(DT, hold);
      t += DT;
      expect(penalty.meter).toBeGreaterThan(m);
      m = penalty.meter;
    }
    expect(t).toBeCloseTo(0.8 * FILL, 1);
    stepPenalties(DT, none);
    expect(penalty.power).toBeGreaterThan(0.79);
    expect(penaltyButton()).toBe('Time it');
    // you get to the ball before it goes, the ring closing on it as you do
    expect(penalty.phase).toBe('run');
    let ring = 2;
    for (let i = 0; i < 200 && (penalty.phase as string) === 'run'; i++) {
      stepPenalties(DT, none);
      if ((penalty.phase as string) !== 'run') break;
      expect(penalty.ring).toBeLessThanOrEqual(ring);
      ring = penalty.ring;
    }
    expect(ring).toBeLessThan(0.05);
    expect(penalty.phase).toBe('flight');
    expect(penaltyNow().clock).toBeLessThan(0.05);
    expect(penaltyButton()).toBe('');
  });

  it('one press held does for the lot: up to the ball, and the power', () => {
    start();
    skip();
    for (let i = 0; i < 20; i++) stepPenalties(DT, none);
    stepPenalties(DT, { ...press, hold: true });
    while (penalty.meter < 0.8 && penalty.phase === 'run') stepPenalties(DT, hold);
    stepPenalties(DT, none);
    expect(penalty.power).toBeGreaterThan(0.79);
    expect(penalty.phase).toBe('run');
  });

  it('a tap as the ring shuts is on time; well before, it’s early', () => {
    start();
    let hot = 0;
    kick(0.8, { tap: ON_TIME.at }, () => (hot = Math.max(hot, penalty.hot)));
    expect(penalty.tapped).toBe('green');
    expect(hot).toBe(1);
    endPenalties();
    start();
    kick(0.8, { tap: 0.35 });
    expect(penalty.tapped).toBe('off');
  });

  it('a stutter holds the run up, and has a keeper off early now and then', () => {
    let early = 0;
    for (let k = 0; k < 16; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(700 + k));
      start();
      let ran = 0;
      kick(0.8, { stutter: 0.6 }, () => {
        if (penalty.phase !== 'run') return;
        ran += DT;
        if (penaltyNow().dive && penaltyNow().clock < -0.1) early++;
      });
      expect(ran).toBeGreaterThan(RUN + 0.3);
      expect(ran).toBeLessThan(RUN + 0.7);
      endPenalties();
    }
    expect(early).toBeGreaterThan(0);
  });

  it('held to the last, goes over the bar', () => {
    start();
    kick(2);
    expect(penalty.power).toBe(1);
    expect(penalty.verdict).toBe('over');
    expect(penalty.kicks.you).toEqual(['missed']);
  });

  it('put in the corner, perfectly, goes in and stays in the net', () => {
    start();
    kick((PERFECT[0] + PERFECT[1]) / 2, { x: 1, y: -1, t: 1.05 });
    expect(penalty.aim.s).toBeGreaterThan(3);
    expect(penalty.verdict).toBe('goal');
    expect(goalsOf(penalty.kicks.you)).toBe(1);
    for (let i = 0; i < 90; i++) stepPenalties(DT, none);
    const b = penaltyNow().ball;
    expect(b.d).toBeLessThan(0);
    expect(b.d).toBeGreaterThan(-NET_FOOT - 0.3);
    expect(Math.abs(b.s)).toBeLessThan(GOAL.half + 0.2);
  });

  it('has you run up to the ball and through it with no jumps, and the ball go with the foot', () => {
    start();
    stepPenalties(DT, none);
    skip();
    let was = { ...penaltyNow().you };
    let gone = false;
    kick(0.8, {}, () => {
      const now = penaltyNow();
      expect(Math.hypot(now.you.s - was.s, now.you.d - was.d)).toBeLessThan(0.14);
      was = { ...now.you };
      if (penalty.phase === 'flight' && !gone) {
        gone = true;
        // the planted foot by it as it's struck
        expect(Math.hypot(now.you.s, now.you.d - SPOT)).toBeLessThan(0.6);
      }
    });
    expect(gone).toBe(true);
    // and off after, no faster than a run
    for (let i = 0; i < 240 && penalty.turn === 'you'; i++) {
      stepPenalties(DT, none);
      const now = penaltyNow();
      if ((penalty.turn as string) !== 'you' || penalty.replay) break;
      expect(Math.hypot(now.you.s - was.s, now.you.d - was.d)).toBeLessThan(0.14);
      was = { ...now.you };
    }
  });

  it('turns about: theirs next, and your dive the right way at the right time saves it', () => {
    let saved = 0;
    let reached = 0;
    for (let k = 0; k < 24; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(100 + k));
      start();
      kick(2);
      onward();
      skip();
      expect(penalty.turn).toBe('them');
      expect(penalty.taker).not.toBe('');
      until('flight');
      const shot = penaltyNow().shot!;
      if (Math.abs(shot.s) < 1 || Math.abs(shot.s) > 3.2 || shot.y > 1.8) {
        endPenalties();
        continue;
      }
      reached++;
      // a moment to see it, then that way (the keys go as it looks from behind you)
      const aimX = shot.s > 0 ? -1 : 1;
      const aimY = shot.y > 1.6 ? 1 : shot.y < 0.45 ? -1 : 0;
      for (let t = 0; t < 0.1; t += DT) stepPenalties(DT, none);
      for (let i = 0; i < 200 && penalty.phase === 'flight'; i++) stepPenalties(DT, { press: false, aimX, aimY });
      if (penalty.verdict === 'saved') saved++;
      endPenalties();
    }
    expect(reached).toBeGreaterThan(8);
    expect(saved / reached).toBeGreaterThan(0.85);
  });

  it('never goes before it’s struck: held till then takes you along, and then that way', () => {
    for (let k = 0; k < 8; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(300 + k));
      start();
      kick(2);
      onward();
      skip();
      const held = { press: false, aimX: 1, aimY: 0 };
      for (let i = 0; i < 400 && penalty.phase !== 'flight'; i++) {
        stepPenalties(DT, held);
        if ((penalty.phase as string) !== 'flight') expect(penaltyNow().dive).toBe(null);
      }
      // (right's to a kicker's left)
      expect(penaltyNow().line).toBeLessThan(-0.4);
      stepPenalties(DT, held);
      expect(penaltyNow().dive?.way).toBe(-1);
      expect(penaltyNow().clock - penaltyNow().at).toBeLessThan(0.05);
      endPenalties();
    }
  });

  it('left alone, blocks what’s straight at you and lets in what isn’t', () => {
    let near = 0;
    let blocked = 0;
    let wide = 0;
    let goals = 0;
    for (let k = 0; k < 60; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(300 + k));
      start();
      kick(2);
      onward();
      skip();
      until('flight');
      const { s, y } = penaltyNow().shot!;
      until('result');
      if (Math.abs(s) < 0.45 && y < 2.2) {
        near++;
        if (penalty.verdict === 'saved') blocked++;
      } else if (Math.abs(s) > 1.2 && Math.abs(s) < 3.4 && y < 2.2) {
        wide++;
        if (penalty.verdict === 'goal') goals++;
      }
      endPenalties();
    }
    expect(near).toBeGreaterThan(1);
    expect(blocked).toBe(near);
    expect(goals).toBe(wide);
  });

  it('says where it’s going, and which way to press the first couple of times; and slows for it, less and less', () => {
    const rate = (round: number) => {
      vi.spyOn(Math, 'random').mockImplementation(seeded(303));
      start();
      kick(2);
      onward();
      skip();
      for (let i = 1; i < round; i++) {
        penalty.kicks.you.push('goal');
        penalty.kicks.them.push('goal');
      }
      until('flight');
      const shot = penaltyNow().shot!;
      expect(penalty.mark!.s).toBe(shot.s);
      const way = Math.abs(shot.s) < 0.7 ? '' : shot.s > 0 ? '←' : '→';
      if (round === 1) expect(penalty.way).toBe(way);
      else if (round > 2) expect(penalty.way).toBe('');
      const slow = sim.rate;
      until('result');
      expect(sim.rate).toBe(1);
      expect(penalty.mark).toBe(null);
      endPenalties();
      expect(sim.rate).toBe(1);
      return slow;
    };
    expect(rate(1)).toBeLessThan(0.7);
    expect(rate(5)).toBeGreaterThan(rate(1) + 0.1);
    expect(rate(9)).toBeLessThan(0.9);
  });

  it('goes to the hands only if you went the right way', () => {
    const d = yourDive(0, 1, 0);
    handsTo(d, { s: 1.6, y: 1.3 });
    expect(d.hs).toBeCloseTo(1.6, 5);
    expect(d.hy).toBeCloseTo(1.3, 5);
    // (helped as far as an arm goes from the height you said, however many times it's asked)
    const low = yourDive(0, 1, -1);
    for (let i = 0; i < 12; i++) handsTo(low, { s: 1.6, y: 2.2 });
    expect(low.hy).toBeLessThan(1);
    // (level finds all but the top corner)
    const level = yourDive(0, 1, 0);
    handsTo(level, { s: 1.6, y: 0.2 });
    expect(level.hy).toBeCloseTo(0.2, 5);
    handsTo(level, { s: 1.6, y: 2.4 });
    expect(level.hy).toBeLessThan(1.95);
    const wrong = yourDive(0, -1, 0);
    handsTo(wrong, { s: 1.6, y: 1.3 });
    expect(wrong.hs).toBeCloseTo(-2.25, 5);
  });

  it('goes from where you’re stood: along the line, and no further than you can throw yourself', () => {
    const d = yourDive(0.9, 1, 0);
    handsTo(d, { s: 3.4, y: 1 });
    expect(d.hs).toBeCloseTo(3.4, 5);
    const far = yourDive(-1, 1, 0);
    const was = far.hs;
    handsTo(far, { s: 3.4, y: 1 });
    expect(far.hs).toBe(was);
    // (and they've seen you leave that side open)
    let there = 0;
    for (let i = 0; i < 300; i++) if (theirShot(1, 0, -0.9).s > 0.8) there++;
    expect(there / 300).toBeGreaterThan(0.6);
  });

  it('along the line on the arrows, well short of the posts, and waved at they miss a little more', () => {
    start();
    kick(2);
    onward();
    skip();
    for (let i = 0; i < 240 && penalty.phase === 'set'; i++) stepPenalties(DT, { ...none, aimX: -1 });
    expect(penaltyNow().you.s).toBeGreaterThan(0.6);
    expect(penaltyNow().you.s).toBeLessThan(1.4);
    expect(penaltyNow().dive).toBe(null);
    const off = (fuss: number) => {
      let n = 0;
      for (let i = 0; i < 3000; i++) {
        const shot = theirShot(1, 0, 0, fuss);
        if (Math.abs(shot.s) > GOAL.half || shot.y > GOAL.height) n++;
      }
      return n / 3000;
    };
    expect(off(1)).toBeGreaterThan(off(0) + 0.03);
    expect(off(1)).toBeLessThan(0.25);
  });

  it('puts it the other side of someone who’s gone early', () => {
    const count = (seen: -1 | 0 | 1) => {
      let n = 0;
      for (let i = 0; i < 300; i++) if (theirShot(1, seen).s < -0.8) n++;
      return n / 300;
    };
    expect(count(1)).toBeGreaterThan(0.75);
    expect(count(-1)).toBeLessThan(0.15);
  });

  it('plays itself out to a winner every time, and starts again clean', () => {
    for (let k = 0; k < 6; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(50 + k));
      start();
      let i = 0;
      const rng = seeded(k + 1);
      let want = 0.8;
      while (penalty.phase !== 'over' && i++ < 60 * 60 * 6) {
        if (penalty.phase === 'set') want = 0.6 + 0.35 * rng();
        stepPenalties(DT, { press: rng() < 0.05, hold: penalty.meter < want, aimX: rng() * 2 - 1, aimY: rng() * 2 - 1, chip: rng() < 0.01, stutter: rng() < 0.2 });
        expect(Object.values(arena.cam).every(Number.isFinite)).toBe(true);
        const b = penaltyNow().ball;
        expect(Number.isFinite(b.s + b.y + b.d + b.vs + b.vy + b.vd)).toBe(true);
        expect(b.y).toBeGreaterThanOrEqual(R - 1e-6);
      }
      expect(penalty.phase).toBe('over');
      expect(penalty.winner).toBe(winnerOf(penalty.kicks.you, penalty.kicks.them));
      expect(Math.abs(penalty.kicks.you.length - penalty.kicks.them.length)).toBeLessThanOrEqual(1);
      endPenalties();
    }
  });

  it('is about as hard as it should be: a fair shot in the corner mostly goes in, straight at them mostly doesn’t', () => {
    const rate = (s: number, y: number, power: number, tap?: number) => {
      let n = 0;
      for (let k = 0; k < 60; k++) {
        vi.spyOn(Math, 'random').mockImplementation(seeded(1000 + k));
        start();
        skip();
        penalty.aim.s = s;
        penalty.aim.y = y;
        kick(power, { tap });
        if (penalty.verdict === 'goal') n++;
        endPenalties();
      }
      return n / 60;
    };
    const corner = rate(3.1, 0.5, 0.8);
    const good = rate(2.6, 1.0, 0.75);
    const middling = rate(1.6, 1.0, 0.75);
    const soft = rate(2.2, 0.6, 0.4);
    expect(corner).toBeGreaterThan(0.7);
    expect(corner).toBeLessThan(0.95);
    expect(good).toBeGreaterThan(0.5);
    expect(middling).toBeLessThan(corner);
    expect(middling).toBeGreaterThan(0.4);
    expect(soft).toBeLessThan(0.45);
    // timed to the instant, it's the best there is
    expect(rate(2.6, 1.0, 0.8, ON_TIME.at)).toBeGreaterThan(0.8);
  });

  it('gives you as long to run up as it says', () => {
    start();
    skip();
    for (let i = 0; i < 20; i++) stepPenalties(DT, none);
    stepPenalties(DT, press);
    let t = 0;
    while (penalty.phase === 'run') {
      stepPenalties(DT, none);
      t += DT;
    }
    expect(t).toBeCloseTo(RUN, 1);
  });

  it('shows a goal of yours again, and a save, slowed down, and carries on from there', () => {
    let shown = 0;
    let goals = 0;
    for (let k = 0; k < 6; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(900 + k));
      start();
      kick(0.8, { x: k % 2 ? 1 : -1, y: 1, t: 0.6 });
      const scored = penalty.verdict === 'goal';
      if (scored) goals++;
      let slow = 1;
      const views = new Set<string>();
      for (let i = 0; i < 4000 && penalty.turn === 'you'; i++) {
        stepPenalties(DT * sim.rate, none);
        if (!penalty.replay) continue;
        views.add(penalty.view);
        slow = Math.min(slow, sim.rate);
        expect(arena.puppet).not.toBe(null);
      }
      if (views.size) shown++;
      if (scored) {
        expect([...views]).toContain('again net');
        expect(slow).toBeLessThan(0.3);
      }
      expect(penalty.turn).toBe('them');
      expect(penalty.replay).toBe(false);
      expect(sim.rate).toBe(1);
      endPenalties();
    }
    expect(goals).toBeGreaterThan(1);
    expect(shown).toBeGreaterThanOrEqual(goals);
    // (and with them turned off, none)
    replays.on = false;
    vi.spyOn(Math, 'random').mockImplementation(seeded(901));
    start();
    kick(0.8, { x: 1, y: 1, t: 0.6 });
    for (let i = 0; i < 2000 && penalty.turn === 'you'; i++) {
      stepPenalties(DT, none);
      expect(penalty.replay).toBe(false);
    }
    expect(penalty.turn).toBe('them');
  });

  it('is celebrated how you say: down on your knees, or up and round and down again', () => {
    for (const [inp, pose, check] of [
      [{ ...none, aimX: -1 }, 'slide', (up: number[]) => Math.min(...up) < -0.4],
      [{ ...none, aimY: 1 }, 'leap', (up: number[]) => Math.max(...up) > 0.6],
      [{ ...none, aimX: 1 }, 'soar', (up: number[]) => up.every((y) => y === 0)],
      [{ ...none, aimY: -1 }, 'ear', (up: number[]) => up.every((y) => y === 0)],
    ] as const) {
      for (let k = 0; k < 20; k++) {
        vi.spyOn(Math, 'random').mockImplementation(seeded(900 + k));
        start();
        kick(0.8, { x: 1, y: 1, t: 0.6 });
        if (penalty.verdict === 'goal') break;
        endPenalties();
      }
      const up: number[] = [];
      const poses = new Set<string>();
      let was = penaltyNow().you.up;
      for (let i = 0; i < 400 && penalty.phase === 'result' && !penalty.replay; i++) {
        stepPenalties(DT, penalty.t > 0.6 ? inp : none);
        if ((penalty.phase as string) !== 'result' || penalty.replay) break;
        const y = penaltyNow().you.up;
        // (no jumps on the way down, or up)
        expect(Math.abs(y - was)).toBeLessThan(0.12);
        was = y;
        up.push(y);
        poses.add(arena.pose);
      }
      expect([...poses]).toContain(pose);
      expect(check(up), pose).toBe(true);
      endPenalties();
    }
  });

  it('has the crowd up at a goal, quiet as you run at it, and says when a kick can settle it', () => {
    start();
    expect(stands.on).toBe(true);
    skip();
    let tense = 0;
    let swell = 0;
    kick(0.8, { x: 1, y: -1, t: 0.7 }, () => {
      if (penalty.phase !== 'run') return;
      tense = Math.max(tense, stands.tense);
      swell = Math.max(swell, stands.swell);
    });
    expect(tense).toBeGreaterThan(0.5);
    expect(swell).toBeGreaterThan(0.5);
    const scored = penalty.verdict === 'goal';
    expect(stands.joy[scored ? 'us' : 'them']).toBeGreaterThan(0.6);
    expect(stands.woe[scored ? 'them' : 'us']).toBeGreaterThan(0.6);
    onward();
    expect(matchKick()).toBe(null);
    penalty.kicks = { you: [G, G, G, G, G], them: [G, G, G, G] };
    penalty.turn = 'them';
    penalty.phase = 'set';
    expect(matchKick()).toBe('must');
    penalty.kicks = { you: [G, G, G], them: [X, X, X] };
    penalty.kicks = { you: [G, G], them: [X, X] };
    penalty.turn = 'you';
    expect(matchKick()).toBe(null);
    penalty.kicks = { you: [G, G, X, G], them: [G, G, X, G] };
    expect(matchKick()).toBe(null);
  });
});
