/* The ball and the hands, on the basketball court: played by a bot at the keys and
   drawn as the scene draws everyone, the ball's in the hands of whoever has it, and gets
   there: caught, picked up out of a dribble, let go of, it's never in one place one frame and
   another the next. It once jumped two metres into your hands, and off the floor into a shot. */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { arena, flightAt, type ArenaFlight } from '../arena';
import { DUNKS, dunkFlight, type DunkId } from '../dunks';
import { Scoop, SoftBall } from '../softBall';
import { sim } from '../sim';
import { stepHoopers } from '../hoopers';
import { endMatch, match, players, rematch } from '../hoopsGame';
import { HOOPS } from '../venues';
import { floorAt } from '../world';
import { drawn, palmGap } from './drawn';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';
import { yourHooper } from './yourFigure';

afterEach(() => {
  if (match.on) endMatch();
  restoreRandom();
  sim.rate = 1;
  arena.puppet = null;
});

/** What a game came to: how far the ball went in a frame (m/s: the frames it was far quicker than either side of it), how far off the
    nearer hand it was (m), by what was being done with it, and how much a hand's speed changed from one frame to the next (m/s) */
type Seen = { jumps: string[]; off: Record<string, number[]>; jolts: Record<string, number[]> };

function play(seed: number, secs: number): Seen {
  const seen: Seen = { jumps: [], off: {}, jolts: {} };
  const bot = startBotGame(0, seed);
  const you = yourHooper();
  const ball = new THREE.Vector3();
  /** the last few frames of it: where it was drawn, and how fast that made it */
  let was: THREE.Vector3 | null = null;
  const v: number[] = [];
  let had = -1;
  let since = 0;
  let hands: THREE.Vector3[][] = [];
  const put = (to: Record<string, number[]>, k: string, x: number) => (to[k] ??= []).push(x);
  for (let t = 0; t < secs; t += DT) {
    const dt = DT * sim.rate;
    sim.time += dt;
    if (arena.puppet?.done) arena.puppet = null;
    const p = match.replay ? arena.puppet : null;
    stepBot(bot, {}, (y, d) => you.draw(p ? { ...y, x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, facing: p.facing } : y, d));
    stepHoopers(dt);
    if (match.phase === 'over') rematch();
    const b = match.ball!;
    const theirs = players().map((w) => drawn(w, sim.time, dt));
    if (match.replay || match.phase !== 'live') {
      was = null;
      v.length = 0;
      hands = [];
      had = -1;
      continue;
    }
    ball.set(b.x + (b.shift?.[0] ?? 0), b.y + (b.shift?.[1] ?? 0), b.z + (b.shift?.[2] ?? 0));
    const says = `${b.held === 'you' ? `you ${arena.pose}` : b.held && b.held !== 'script' ? `them ${b.held.play!.move}` : (match.flight?.kind ?? 'script')}, seed ${seed} at ${t.toFixed(2)}`;
    if (was) v.push(was.distanceTo(ball) / dt);
    was = ball.clone();
    const n = v.length;
    // (somewhere else: a frame far quicker than the one before it and the one after)
    if (n > 2 && v[n - 2] > 9 && v[n - 2] > 2 * Math.max(v[n - 3], v[n - 1])) seen.jumps.push(`${(v[n - 2] * dt * 100).toFixed(0)} cm: ${says}`);

    // whoever has it: how far off their nearer hand
    const who = b.held === 'you' ? 9 : b.held && b.held !== 'script' ? players().indexOf(b.held) : -1;
    since = who === had ? since + dt : 0;
    had = who;
    if (who >= 0 && since > 0.25) {
      const gap = who === 9 ? Math.min(you.offPalm(0, ball, b.r), you.offPalm(1, ball, b.r)) : Math.min(palmGap(theirs[who], 0, ball, b.r), palmGap(theirs[who], 1, ball, b.r));
      const doing = who === 9 ? arena.pose : players()[who].play!.move;
      const how = `${who === 9 ? 'you' : 'them'} ${doing}`;
      if (doing !== 'dribble') put(seen.off, how, gap);
      // (bounced: at the top of it, the hand's on it)
      else {
        const [cross, bounce] = who === 9 ? [arena.cross, arena.bounce] : [players()[who].play!.cross ?? -1, players()[who].play!.bounce ?? 0];
        if (cross < 0 && bounce > 0.95) put(seen.off, how, gap);
      }
    }
    // and nobody's hands jolt onto it
    hands.push([...you.palm.map((q) => q.clone()), ...theirs.flatMap((d) => d.palm.map((q) => q.clone()))]);
    if (hands.length > 3) hands.shift();
    if (hands.length === 3 && sim.rate === 1)
      for (let i = 0; i < 8; i++) {
        const [a, m, z] = hands.map((h) => h[i]);
        put(seen.jolts, i < 2 ? 'you' : 'them', z.clone().sub(m).sub(m.clone().sub(a)).length() / dt);
      }
  }
  you.dispose();
  endMatch();
  return seen;
}

const at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];

describe('the ball and the hands, in a game', () => {
  const all = [1, 2, 3, 4].map((seed) => play(seed, 75));

  it('the ball is never in one place one frame and another the next', () => {
    const jumps = all.flatMap((s) => s.jumps);
    // (one a game, a steal or a lob tipped: it was forty)
    expect(jumps.length, jumps.join('\n')).toBeLessThanOrEqual(6);
  });

  it('it is in the hands of whoever has it: theirs and yours', () => {
    const off: Record<string, number[]> = {};
    for (const s of all) for (const [k, a] of Object.entries(s.off)) (off[k] ??= []).push(...a);
    const say = Object.entries(off)
      .map(([k, a]) => `${k}: ${a.length} frames, ${(at(a, 0.5) * 100).toFixed(0)} cm, one in ten over ${(at(a, 0.9) * 100).toFixed(0)}`)
      .join('\n');
    for (const k of ['you ballUp', 'you catch', 'them shoot', 'them dunk']) expect(off[k]?.length ?? 0, `${k}\n${say}`).toBeGreaterThan(20);
    for (const [k, a] of Object.entries(off)) {
      if (a.length < 20) continue;
      expect(at(a, 0.5), `${k}\n${say}`).toBeLessThan(k === 'you dribble' || k === 'you pass' ? 0.12 : 0.06);
      // (a lob's a pass: both can be thrown straight out of a dribble, the ball still on its way up off the floor)
      expect(at(a, 0.9), `${k}\n${say}`).toBeLessThan(k.startsWith('you d') || k.endsWith('pass') || k.endsWith('lob') ? 0.4 : 0.3);
    }
  });

  it('and hands get to it, round it and off it as hands do', () => {
    const you = all.flatMap((s) => s.jolts.you);
    const them = all.flatMap((s) => s.jolts.them);
    // (it was 45 for one in a hundred of yours with it, and 80 at the worst)
    expect(at(you, 0.99)).toBeLessThan(14);
    expect(at(them, 0.99)).toBeLessThan(16);
    expect(at(you, 0.9995)).toBeLessThan(45);
  });
});

describe('your dunks', () => {
  it('the arms go round in every one of them without a flick, the ball in them', () => {
    const h = HOOPS[0];
    const [ax, az] = [h.nx, h.nz];
    const [x, z] = [h.x + ax * 2.6, h.z + az * 2.6];
    const y = floorAt(x, z).y;
    const facing = Math.atan2(ax, az);
    for (const id of Object.keys(DUNKS) as DunkId[]) {
      startBotGame(0, 1);
      const you = yourHooper();
      const flight: ArenaFlight = { ...dunkFlight(DUNKS[id], x, y, z, [h.x, h.y, h.z], ax, az, 6, false), spin: DUNKS[id].spin, face: facing };
      Object.assign(arena, { dunk: id, pose: 'dunk', poseT: 0, flight });
      match.ball!.held = match.holder = 'you';
      match.phase = 'live';
      const was: THREE.Vector3[][] = [];
      let worst = 0;
      for (let t = 0; t < flight.T; t += DT) {
        flight.t = arena.poseT = t;
        const [px, py, pz] = flightAt(flight, t);
        you.draw({ x: px, y: py, z: pz, vx: 0, vz: 0, facing, up: py - y }, DT);
        was.push(you.palm.map((p) => p.clone()));
        if (was.length > 3) was.shift();
        if (was.length === 3) for (const i of [0, 1]) worst = Math.max(worst, was[2][i].clone().sub(was[1][i]).sub(was[1][i].clone().sub(was[0][i])).length() / DT);
      }
      // (it was 49 for the windmill's, and that's shown slowed)
      expect(worst, id).toBeLessThan(40);
      arena.flight = null;
      you.dispose();
      endMatch();
    }
  });
});

describe('a dribble picked up', () => {
  it('goes on down, comes up off the floor, and up into the hands: no quicker than a ball does', () => {
    for (const [y0, vy] of [
      [0.3, -5],
      [0.15, -6],
      [0.2, 6],
    ]) {
      const s = new Scoop();
      s.start(y0, vy, 0.12, 0.9, 0.18);
      expect(s.on).toBe(true);
      let y = y0;
      let low = y0;
      let t = 0;
      for (; s.on && t < 1; t += DT) {
        const to = s.step(DT, 0.12, 0.9);
        expect(Math.abs(to - y) / DT).toBeLessThan(12);
        expect(to).toBeGreaterThanOrEqual(0.12);
        y = to;
        low = Math.min(low, y);
      }
      expect(low).toBeLessThanOrEqual(y0);
      expect(y).toBeGreaterThanOrEqual(0.9);
      expect(t).toBeLessThan(0.2);
    }
  });

  it('is just taken, if it is up by the hand already', () => {
    const s = new Scoop();
    s.start(0.7, -3, 0.12, 0.9, 0.18);
    expect(s.on).toBe(false);
  });

  it('comes up with somebody who has gone up already', () => {
    const s = new Scoop();
    s.start(0.13, 1, 0.12, 0.9, 0.18);
    let top = 0.9;
    let t = 0;
    for (; s.on && t < 1; t += DT) s.step(DT, 0.12, (top += 6 * DT));
    expect(t).toBeLessThan(0.15);
  });

  it('and only as high as it is told, till it is in them', () => {
    const b = new SoftBall();
    b.draw({ x: 0, y: 0.2, z: 0 }, DT);
    b.hand();
    const p = { x: 0.4, y: 1.3, z: 0 };
    b.draw(p, DT, 0.3);
    expect(p.y).toBeCloseTo(0.3, 9);
    expect(p.x).toBeLessThan(0.1);
  });
});
