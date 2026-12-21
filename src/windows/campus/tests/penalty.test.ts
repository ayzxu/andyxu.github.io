import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arena } from '../arena';
import { balls, makeBall, stepBalls } from '../ballPhysics';
import { people } from '../crowdSim';
import { NET_FOOT, NET_GIVE, goalLocal, goalWorld, goals, hitGoal, stepNets, type InGoal } from '../goal';
import { REACH, bodyLine, diveAt, type Dive } from '../keeping';
import { playAreas } from '../keepOff';
import {
  PERFECT,
  RUN,
  SPOT,
  SWEET,
  endPenalties,
  goalsOf,
  handsTo,
  keeperPlan,
  penalty,
  penaltyButton,
  penaltyNear,
  penaltyNow,
  shotOf,
  startPenalties,
  stepPenalties,
  theirShot,
  timed,
  winnerOf,
  yourDive,
  type Kick,
  type PenaltyYou,
} from '../penalty';
import { GOAL } from '../pitches';
import { mulberry as seeded } from './seeded';

const R = 0.11;
const DT = 1 / 60;
const g = goals()[1];
const none: PenaltyYou = { press: false, aimX: 0, aimY: 0 };
const press = { ...none, press: true };

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(seeded(7));
});
afterEach(() => {
  endPenalties();
  vi.restoreAllMocks();
});

const start = () => {
  const [x, z] = goalWorld(g, 0, 15);
  startPenalties(x, z);
};
/** Take your kick: aim (keys held this long), run up, and stop the power at `power` */
function kick(power: number, aim: { x?: number; y?: number; t?: number } = {}, each?: () => void) {
  const go = (inp: PenaltyYou) => {
    stepPenalties(DT, inp);
    each?.();
  };
  for (let t = 0; t < 0.3; t += DT) go(none);
  for (let t = 0; t < (aim.t ?? 0); t += DT) go({ press: false, aimX: aim.x ?? 0, aimY: aim.y ?? 0 });
  go(press);
  expect(penalty.phase).toBe('run');
  for (let i = 0; i < 200 && penalty.phase === 'run'; i++) go(penalty.power === null && penalty.meter >= power ? press : none);
  for (let i = 0; i < 400 && penalty.phase === 'flight'; i++) go(none);
  expect(penalty.phase).toBe('result');
}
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
    ['in good time', { ...yourDive(0, 1, 0), hs: 2.4, wait: 0.28 }],
  ];
  it('gets the hands to the ball at full stretch', () => {
    for (const [what, d] of dives) {
      const { palms } = bodyLine(d, d.T + (d.wait ?? 0));
      expect(Math.hypot(palms[0] - d.hs, palms[1] - d.hy), what).toBeLessThan(0.25);
    }
  });
  it('leaves the ground, comes down on the side and gets up again, with no jumps on the way', () => {
    for (const [what, d] of dives) {
      let was = diveAt(d, 0);
      let top = 0;
      for (let t = 1 / 60; t < 3; t += 1 / 60) {
        const a = diveAt(d, t);
        expect(Math.abs(a.s - was.s), `${what} across at ${t.toFixed(2)}`).toBeLessThan(0.13);
        expect(Math.abs(a.up - was.up), `${what} up at ${t.toFixed(2)}`).toBeLessThan(0.09);
        expect(Math.abs(a.roll - was.roll), `${what} tip at ${t.toFixed(2)}`).toBeLessThan(0.16);
        for (const v of [a.load, a.out, a.laid, a.rise]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        top = Math.max(top, a.up);
        was = a;
      }
      expect(top, what).toBeGreaterThan(0.15);
      // laid out on the side, then stood
      expect(Math.abs(diveAt(d, 0.98).roll), what).toBeGreaterThan(1.4);
      expect(Math.abs(was.roll), what).toBeLessThan(0.02);
      expect(was.up, what).toBeCloseTo(0, 2);
    }
    // no further than arms and a push off the ground go
    expect(Math.abs(bodyLine(dives[0][1], 1).palms[0])).toBeLessThan(REACH + 1.4);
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
  });

  it('aims with the arrows, inside the frame', () => {
    start();
    for (let i = 0; i < 20; i++) stepPenalties(DT, { press: false, aimX: 1, aimY: 0 });
    expect(penalty.aim.s).toBeGreaterThan(0.5);
    const y = penalty.aim.y;
    for (let i = 0; i < 400; i++) stepPenalties(DT, { press: false, aimX: 1, aimY: 1 });
    expect(penalty.aim.s).toBeLessThan(GOAL.half - R);
    expect(penalty.aim.y).toBeGreaterThan(y);
    expect(penalty.aim.y).toBeLessThan(GOAL.height - R);
  });

  it('runs up on the button, fills the power as you go, and shoots when it’s pressed again', () => {
    start();
    expect(penaltyButton()).toBe('Run up');
    for (let i = 0; i < 20; i++) stepPenalties(DT, none);
    stepPenalties(DT, press);
    expect(penaltyButton()).toBe('Shoot');
    // (the same press again at once isn't the shot)
    stepPenalties(DT, press);
    expect(penalty.power).toBe(null);
    let m = 0;
    while (penalty.meter < 0.8) {
      stepPenalties(DT, none);
      expect(penalty.meter).toBeGreaterThanOrEqual(m);
      m = penalty.meter;
    }
    stepPenalties(DT, press);
    expect(penalty.power).toBeGreaterThan(0.79);
    // you get to the ball before it goes
    expect(penalty.phase).toBe('run');
    until('flight');
    expect(penaltyNow().clock).toBeLessThan(0.05);
    expect(penaltyButton()).toBe('');
  });

  it('left to run out, goes over the bar', () => {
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
    for (let i = 0; i < 180 && penalty.turn === 'you'; i++) {
      stepPenalties(DT, none);
      const now = penaltyNow();
      if ((penalty.turn as string) !== 'you') break;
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
      until('set');
      expect(penalty.turn).toBe('them');
      expect(penalty.taker).not.toBe('');
      until('flight');
      const shot = penaltyNow().shot!;
      if (Math.abs(shot.s) < 1 || Math.abs(shot.s) > 2.7 || shot.y > 2.3) {
        endPenalties();
        continue;
      }
      reached++;
      // a tenth of a second to see it, then that way (the keys go as it looks from behind the goal)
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

  it('lets one in that you don’t go for, and doesn’t count a key held since before the run', () => {
    let goals = 0;
    for (let k = 0; k < 12; k++) {
      vi.spyOn(Math, 'random').mockImplementation(seeded(300 + k));
      start();
      kick(2);
      until('set');
      until('flight', { press: false, aimX: 1, aimY: 0 });
      expect(penaltyNow().dive).toBe(null);
      until('result');
      if (penalty.verdict === 'goal') goals++;
      endPenalties();
    }
    expect(goals).toBeGreaterThan(8);
  });

  it('goes to the hands only if you went the right way', () => {
    const d = yourDive(0, 1, 0);
    handsTo(d, { s: 1.6, y: 1.3 });
    expect(d.hs).toBeCloseTo(1.6, 5);
    expect(d.hy).toBeCloseTo(1.3, 5);
    const wrong = yourDive(0, -1, 0);
    handsTo(wrong, { s: 1.6, y: 1.3 });
    expect(wrong.hs).toBeCloseTo(-2.25, 5);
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
      while (penalty.phase !== 'over' && i++ < 60 * 60 * 6) {
        const want = 0.6 + 0.35 * rng();
        stepPenalties(DT, { press: penalty.phase === 'set' ? true : penalty.phase === 'run' ? penalty.meter > want : true, aimX: rng() * 2 - 1, aimY: rng() * 2 - 1 });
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
    const rate = (s: number, y: number, power: number) => {
      let n = 0;
      for (let k = 0; k < 60; k++) {
        vi.spyOn(Math, 'random').mockImplementation(seeded(1000 + k));
        start();
        penalty.aim.s = s;
        penalty.aim.y = y;
        kick(power);
        if (penalty.verdict === 'goal') n++;
        endPenalties();
      }
      return n / 60;
    };
    const corner = rate(3.1, 0.5, 0.8);
    const good = rate(2.6, 1.0, 0.75);
    const middling = rate(1.6, 1.0, 0.75);
    const soft = rate(2.2, 0.6, 0.4);
    expect(corner).toBeGreaterThan(0.9);
    expect(good).toBeGreaterThan(0.55);
    expect(middling).toBeLessThanOrEqual(good);
    expect(middling).toBeGreaterThan(0.4);
    expect(soft).toBeLessThan(0.5);
  });

  it('gives you as long to run up as it says', () => {
    start();
    for (let i = 0; i < 20; i++) stepPenalties(DT, none);
    stepPenalties(DT, press);
    let t = 0;
    while (penalty.phase === 'run') {
      stepPenalties(DT, none);
      t += DT;
    }
    expect(t).toBeCloseTo(RUN, 1);
  });
});
