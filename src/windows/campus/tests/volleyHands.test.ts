/* The ball and the hands, on the volleyball court: played by a bot at the keys and
   drawn as the scene draws everyone, every touch is on the hands (or the
   forearms) that make it, whoever's they are and however few frames there are
   to do it in; the ball sinks in and comes out with no kink in its way; and
   nobody jolts on the way there. It once turned round in the air half a metre from your arms. */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { arena } from '../arena';
import { balls } from '../ballPhysics';
import { clearTouches, platform, strikeOf } from '../contact';
import { people, stepCrowd } from '../crowdSim';
import { stepHoopers } from '../hoopers';
import { lawnCourts } from '../lawn';
import { initialPlayer } from '../runner';
import { sim } from '../sim';
import { endVolley, joinVolley, rematchVolley, startVolley, stepVolley, volley, volleyInside, volleyKeep, volleyStats } from '../volleyGame';
import { SoftBall } from '../softBall';
import { GIVE, SOONEST, arrive, goWith, legsOnly, onBall, whenToMeet, type Off } from '../volleyTouch';
import { groundAt } from '../world';
import { drawn, forearmGap, palmGap, type Drawn } from './drawn';
import { mulberry, restoreRandom, seedRandom } from './seeded';
import { afterFrame, botFrame, makeBot } from './volleyBot';
import { yourFigure } from './yourFigure';

afterEach(() => {
  if (volley.on) endVolley();
  restoreRandom();
  clearTouches();
  people.length = 0;
  sim.rate = 1;
});

/** A touch: whose, what with, how far the ball was off it (m) as it was made */
type Hit = { you: boolean; how: 'forearms' | 'fingers' | 'palm' | 'wall'; gap: number; said: string };
/** What a match came to: the touches; how much anything's speed changed from one frame to the next (m/s); your swings shown again */
type Seen = { hits: Hit[]; hips: number[]; /** the fastest your body went anywhere, on your feet and flat out (m/s); how far over the net it got (m), and how near your partner (m) */ fast: number; flung: number; over: number; near: number; replays: number[]; /** the least your other hand was off it, going up to hit it (m) */ other: number };

/** `secs` of a match at `fps`, everyone drawn every frame */
function play(seed: number, secs: number, fps: number, uneven = false, masher = false): Seen {
  seedRandom(seed);
  people.length = 0;
  balls.length = 0;
  clearTouches();
  joinVolley();
  const c = lawnCourts().volley!;
  const [x0, z0] = [c.x - c.ux * 6, c.z - c.uz * 6];
  const s = initialPlayer();
  Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
  startVolley(x0, z0);
  arena.early = true;
  const bot = makeBot(x0, z0, seed, true, masher);
  const fig = yourFigure();
  const seen: Seen = { hits: [], hips: [], fast: 0, flung: 0, over: -9, near: 9, replays: [], other: 9 };
  const hitch = mulberry(seed + 99);
  const b3 = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const was: THREE.Vector3[] = [];
  let again = Infinity;
  let last: [number, number] | null = null;
  for (let t = 0; t < secs; t += 1 / fps) {
    // (`uneven`: a frame dropped here and there, as they are)
    const dt = Math.min(0.05, (sim.rate / fps) * (!uneven ? 1 : hitch() < 0.03 ? 2 + hitch() * 2 : 0.85 + hitch() * 0.3));
    const put = !!volley.placeYou;
    sim.time += dt;
    arena.poseT += dt;
    if (arena.puppet?.done) arena.puppet = null;
    const me = botFrame(bot, dt);
    // (watched to the end, whatever the bot presses)
    if (volley.replay) me.hit = me.alt = false;
    Object.assign(s, { x: bot.x, z: bot.z });
    const n0 = volleyStats.touches;
    stepVolley(dt, me);
    afterFrame(bot, dt);
    const keep = volleyKeep(bot.x, bot.z);
    if (keep) [bot.x, bot.z] = keep;
    if (volley.phase === 'over') rematchVolley();
    stepCrowd(dt, s, () => true);
    stepHoopers(dt);
    const b = volley.ball!;
    b3.set(b.x, b.y, b.z);
    const p = volley.replay ? arena.puppet : null;
    fig.draw(p ? { ...me, x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, facing: p.facing, airborne: p.airborne } : { ...me, x: bot.x, z: bot.z }, dt);
    const theirs = volleyInside.players().map((w) => (w ? drawn(w, sim.time, dt) : null));
    if (volley.replay) {
      // (nearest it as it's struck: the middle of the swing, slowed)
      if (arena.pose === 'spike' && Math.abs(arena.poseT) < 0.03) again = Math.min(again, Math.abs(fig.offPalm(1, b3, b.r)));
      else if (arena.poseT > 0.1 && again < Infinity) {
        seen.replays.push(again);
        again = Infinity;
      }
      was.length = 0;
      last = null;
      continue;
    }
    fig.rig.body.getWorldPosition(hip);
    if (last && !put) {
      const v = Math.hypot(hip.x - last[0], hip.z - last[1]) / dt;
      if (volley.down) seen.flung = Math.max(seen.flung, v);
      else seen.fast = Math.max(seen.fast, v);
    }
    last = [hip.x, hip.z];
    seen.over = Math.max(seen.over, volleyInside.local(hip.x, hip.z)[0]);
    const mate = volleyInside.players()[1]!;
    if (!mate.hop && !me.airborne) seen.near = Math.min(seen.near, Math.hypot(hip.x - mate.x, hip.z - mate.z));
    if (arena.pose === 'spike' && arena.poseT > -0.5 && arena.poseT < 0) seen.other = Math.min(seen.other, fig.offPalm(0, b3, b.r));
    fig.rig.body.getWorldPosition(hip);
    was.push(hip.clone());
    if (was.length > 3) was.shift();
    // (off the ground, and on it again, is a jolt; that's jumping)
    if (was.length === 3 && !me.airborne && bot.vy === 0) {
      const [a, m, z] = was;
      seen.hips.push(z.clone().sub(m).sub(m.clone().sub(a)).length() / dt);
    } else if (me.airborne) was.length = 0;
    if (volleyStats.touches === n0) continue;
    const i = volleyInside.flight()!.by;
    const w = volleyInside.players()[i];
    const how: Hit['how'] = w ? ((strikeOf(w)?.kind as Hit['how']) ?? 'palm') : arena.pose === 'bump' || arena.pose === 'dive' ? 'forearms' : arena.pose === 'set' ? 'fingers' : arena.pose === 'block' ? 'wall' : 'palm';
    // (a fault's no touch: called as it's made)
    if (volley.phase !== 'rally') continue;
    seen.hits.push({ you: !w, how, gap: gapOf(how, b3, b.r, w ? theirs[i] : null, fig), said: `${w ? 'theirs' : 'yours'}: ${how}, seed ${seed} at ${t.toFixed(2)}` });
  }
  fig.dispose();
  endVolley();
  return seen;
}

function gapOf(how: Hit['how'], c: THREE.Vector3, r: number, d: Drawn | null, you: ReturnType<typeof yourFigure>): number {
  const palm = (i: 0 | 1) => (d ? palmGap(d, i, c, r) : you.offPalm(i, c, r));
  if (how === 'forearms') return d ? forearmGap(d, c, r) : you.offArms(c, r);
  if (how === 'fingers') return Math.max(palm(0), palm(1));
  return how === 'wall' ? Math.min(palm(0), palm(1)) : palm(1);
}

const at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];

describe('the ball and the hands', () => {
  for (const [fps, seeds, secs] of [
    // (enough of them that it's how it is, and not how three spikes went)
    [60, [1, 2, 3, 4, 11, 12, 13, 14], 60],
    [30, [5, 6], 60],
    [144, [7, 8, 9, 10], 45],
  ] as const) {
    it(`at ${fps} frames a second: on it, every touch`, () => {
      const all = seeds.map((seed) => play(seed, secs, fps));
      const hits = all.flatMap((s) => s.hits);
      const say = (a: Hit[]) => a.map((h) => `${h.said}: ${(h.gap * 100).toFixed(0)} cm`).join('\n');
      for (const you of [true, false]) {
        const mine = hits.filter((h) => h.you === you);
        expect(mine.length).toBeGreaterThan(you ? 8 : 15);
        const off = mine.map((h) => Math.abs(h.gap));
        // (a couple of centimetres, as a rule; hardly ever a hand's thickness)
        expect(at(off, 0.5), say(mine)).toBeLessThan(0.035);
        expect(at(off, 0.9), say(mine)).toBeLessThan(0.1);
        // (and never a ball played off thin air)
        const worst = mine.filter((h) => h.gap > (h.how === 'wall' ? 0.3 : 0.25));
        expect(worst.length, say(worst)).toBe(0);
      }
      // (and only the hand that's hitting it: the other one points, and keeps out of its way)
      expect(Math.min(...all.map((s) => s.other))).toBeGreaterThan(0.05);
      // (your weight goes to it smoothly: a step, never a jerk)
      const hips = all.flatMap((s) => s.hips);
      expect(at(hips, 0.99)).toBeLessThan(2.4 * Math.max(1, 60 / fps));
    }, 60000);
  }

  it('and you got there on your legs: never slid there, through the net or into your partner', () => {
    // (it once put you a metre along in a frame, to have your hands on it in time. Frames dropped, buttons mashed)
    for (const [seed, fps, masher] of [
      [1, 60, false],
      [3, 60, true],
      [4, 60, false],
      [6, 60, true],
      [13, 30, false],
    ] as const) {
      const s = play(seed, 75, fps, true, masher);
      const said = `seed ${seed}: on your feet ${s.fast.toFixed(1)} m/s, flat out ${s.flung.toFixed(1)}, over the net ${s.over.toFixed(2)}, off your partner ${s.near.toFixed(2)}`;
      expect(s.fast, said).toBeLessThan(10);
      expect(s.flung, said).toBeLessThan(11);
      expect(s.over, said).toBeLessThan(-0.1);
      expect(s.near, said).toBeGreaterThan(0.3);
    }
  }, 60000);

  it('shown again, slowed, your hand is on it as you hit it', () => {
    const again = [1, 2, 3, 4].flatMap((seed) => play(seed, 60, 60).replays);
    expect(again.length).toBeGreaterThan(1);
    expect(at(again, 0.5)).toBeLessThan(0.05);
    expect(Math.max(...again)).toBeLessThan(0.12);
  }, 60000);
});

describe('the instant it is in them', () => {
  const DT = 1 / 60;

  it('the ball sinks in as far as each touch gives, and is off again: no kink, and it ends up where it is', () => {
    for (const kind of ['set', 'pass', 'spike'] as const) {
      const b = new SoftBall();
      const [vin, vout] = kind === 'spike' ? [-2, -24] : [-6, 7];
      let y = 2;
      const show: number[] = [];
      const real: number[] = [];
      let sunk = 0;
      for (let k = -20; k < 60; k++) {
        if (k === 0) b.struck(0, vin - vout, 0, GIVE[kind]);
        else y += (k < 0 ? vin : vout) * DT;
        const p = { x: 0, y, z: 0 };
        b.draw(p, DT);
        show.push(p.y);
        real.push(y);
        sunk = Math.max(sunk, Math.abs(p.y - y));
      }
      // (never far off where it really is, and right there as it's struck)
      expect(sunk, kind).toBeLessThan(GIVE[kind][1] + 0.01);
      expect(show[20], kind).toBeCloseTo(real[20], 9);
      expect(show[59], kind).toBeCloseTo(real[59], 2);
      if (kind === 'set') {
        // (turned round over a few frames, not between two)
        const v = show.slice(1).map((q, i) => (q - show[i]) / DT);
        const most = Math.max(...v.slice(1).map((q, i) => Math.abs(q - v[i])));
        expect(most).toBeLessThan(0.62 * (vout - vin));
      }
    }
  });

  it('one pair of hands to another: from where it was, as it was going, to where it is', () => {
    const b = new SoftBall();
    const at0 = { x: 0, y: 1, z: 0 };
    for (let k = 0; k < 10; k++) b.draw({ ...at0 }, DT);
    b.hand();
    let last = at0;
    for (let k = 0; k < 60; k++) {
      const p = { x: 0.5, y: 1.4, z: 0.2 };
      b.draw(p, DT);
      expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.1);
      last = p;
    }
    expect(Math.hypot(last.x - 0.5, last.y - 1.4, last.z - 0.2)).toBeLessThan(0.002);
    // (said a frame or two before it's so: the same)
    b.hand();
    b.draw({ x: 0.5, y: 1.4, z: 0.2 }, DT);
    const p = { x: 0, y: 1, z: 0 };
    b.draw(p, DT);
    expect(Math.hypot(p.x - 0.5, p.y - 1.4, p.z - 0.2)).toBeLessThan(0.1);
  });

  it('there on the dot: from anywhere, however it was going, and stopped', () => {
    const out = [0, 0];
    for (const [x0, v0, T] of [
      [0, 0, 0.3],
      [0.4, -3, 0.2],
      [-0.2, 4, 0.12],
    ]) {
      let [x, v] = [x0, v0];
      for (let left = T; left > 1e-9; left -= 1 / 240) {
        arrive(x, v, 1, left, 1 / 240, out);
        expect(Math.abs(out[0] - x)).toBeLessThan(0.07);
        [x, v] = out;
      }
      expect(x).toBeCloseTo(1, 9);
      expect(v).toBe(0);
    }
  });

  it('a step is a step, however late it is asked for', () => {
    const was = [0, 0];
    let x = 0;
    for (let k = 0; k < 30; k++) {
      const by = [1 - x, 0];
      legsOnly(by, was, 4.4, 60, DT);
      // (up to it over a few frames, and no faster)
      expect(by[0] / DT).toBeLessThanOrEqual(Math.min(4.4, (k + 1) * 60 * DT) + 1e-9);
      x += by[0];
    }
    expect(x).toBeGreaterThan(0.9);
    // (and one that's nothing out of the ordinary is let alone)
    const by = [0.01, 0.02];
    legsOnly(by, [0.6, 1.2], 4.4, 60, DT);
    expect(by[0]).toBeCloseTo(0.01, 9);
    expect(by[1]).toBeCloseTo(0.02, 9);
  });

  it('a press is for the best moment there is, that your hands can get to', () => {
    // dropping straight down in front of you, at 6 m/s from 2 m
    const drop = (t: number, out: Off) => {
      out.dist = 0.55;
      out.rel = 2 - 6 * t;
      out.ok = out.rel > 0.15;
    };
    // (waits till it's down to where the arms are)
    expect(2 - 6 * whenToMeet(drop, 0.95, 0.6, 0.05, 0.35)).toBeCloseTo(0.95, 1);
    // (pressed late: as soon as they can be there, not before)
    const late = (t: number, out: Off) => drop(t + 0.2, out);
    expect(whenToMeet(late, 0.95, 0.6, 0.08, 0.35)).toBeGreaterThan(0.06);
    expect(whenToMeet(late, 0.95, 0.6, 0.08, 0.35)).toBeLessThan(0.12);
    // (one that only gets further away: now)
    const going = (t: number, out: Off) => Object.assign(out, { dist: 0.6 + 9 * t, rel: 0.95, ok: 0.6 + 9 * t < 1.6 });
    expect(whenToMeet(going, 0.95, 0.6, 0, 0.35)).toBe(SOONEST);
    // (looked at frame after frame, it's the same moment)
    const moments = [0, 1, 2, 3, 4].map((k) => k / 60 + whenToMeet((t, out) => drop(t + k / 60, out), 0.95, 0.6, 0, 0.35, 0, k / 60));
    for (const m of moments) expect(m).toBeCloseTo(moments[0], 9);
  });

  it('they are on it a while, go with it as far as arms go, and let go', () => {
    for (const how of ['bump', 'set', 'palm'] as const) {
      expect(onBall(how, 0)).toBe(1);
      expect(onBall(how, 0.3)).toBe(0);
      const out = [0, 0, 0];
      goWith(how, [0, 1, 0], { x: 0, y: 1, z: 0 }, out);
      expect(out).toEqual([0, 1, 0]);
      goWith(how, [0, 1, 0], { x: 0, y: 6, z: 0 }, out);
      expect(out[1] - 1).toBeGreaterThan(0.1);
      expect(out[1] - 1).toBeLessThan(0.31);
    }
  });

  it('the platform: two straight arms side by side, the ball on the flat of them', () => {
    const hands = [0, 0, 0];
    for (const [y, z] of [
      [0.95, 0.5],
      [0.7, 0.45],
      [1.25, 0.55],
    ]) {
      platform(0, 1.2, 0, 0, y, z, 0.105, 0.6, hands);
      expect(Math.hypot(hands[0], hands[1] - 1.2, hands[2])).toBeCloseTo(0.6 * 0.985, 6);
      // (how far the ball's middle is off the line of the arms: its radius and the arm's half thickness; and it's on top)
      const l = Math.hypot(hands[1] - 1.2, hands[2]);
      const [uy, uz] = [(hands[1] - 1.2) / l, hands[2] / l];
      const off = (y - 1.2) * uz - z * uy;
      expect(off).toBeCloseTo(0.14, 6);
    }
  });
});
