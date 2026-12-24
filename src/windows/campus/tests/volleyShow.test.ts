import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { arena } from '../arena';
import { balls } from '../ballPhysics';
import { people, stepCrowd } from '../crowdSim';
import { initialPlayer } from '../runner';
import { VOLLEY, lawnCourts, volleyNetAt } from '../lawn';
import { Carry, makeFeet, stepFeet, type Stand } from '../footwork';
import { endVolley, joinVolley, startVolley, stepVolley, volley, volleyInside, volleyKeep, type LawnYou } from '../volleyGame';
import { NET_STILL, clearShow, hitNet, netShake, show, squashAt, stepShow, timed } from '../volleyShow';
import { groundAt } from '../world';
import { drawn, forearmGap, palmGap } from './drawn';
import { restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;
const NOBODY: LawnYou = { x: 0, y: 0, z: 0, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };

afterEach(() => {
  if (volley.on) endVolley();
  clearShow();
  restoreRandom();
});

function fresh(seed: number) {
  seedRandom(seed);
  people.length = 0;
  balls.length = 0;
  joinVolley();
}

describe('what a hit looks like', () => {
  const span = VOLLEY.hv + VOLLEY.poleOut;

  it('the net swings out the way it was pushed, tied at the poles, and comes to rest without a jerk', () => {
    clearShow();
    hitNet(0.8, 1, 9, 0);
    const was = new Map<string, number>();
    let most = 0;
    let first = 0;
    for (let k = 0; k < (NET_STILL + 0.2) / DT; k++) {
      stepShow(DT);
      for (let v = -span; v <= span + 1e-6; v += span / 8)
        for (const q of [0, 0.5, 1]) {
          const d = netShake(show.net, v, q, span);
          const key = `${v.toFixed(2)} ${q}`;
          if (Math.abs(v) > span - 1e-6) expect(Math.abs(d)).toBeLessThan(1e-9);
          // (no faster than a couple of metres a second: nothing snaps)
          expect(Math.abs(d - (was.get(key) ?? 0))).toBeLessThan(0.05);
          was.set(key, d);
          most = Math.max(most, Math.abs(d));
          if (!first && Math.abs(d) > 0.02) first = Math.sign(d);
        }
    }
    expect(first).toBe(1);
    expect(most).toBeGreaterThan(0.08);
    expect(most).toBeLessThan(0.35);
    for (const d of was.values()) expect(d).toBe(0);
  });

  it('the ball is flat as it is struck, springs out the other way, and is round again in a third of a second', () => {
    expect(squashAt(0.3, 0)).toBeCloseTo(0.3);
    let least = 1;
    for (let t = 0; t < 0.4; t += 0.005) least = Math.min(least, squashAt(0.3, t));
    expect(least).toBeLessThan(-0.05);
    expect(squashAt(0.3, 0.36)).toBe(0);
    expect(Math.abs(squashAt(0.3, 0.34))).toBeLessThan(0.01);
  });

  it('how well you met it: pressed as it gets there is perfect, long before is early, once it has gone by is late', () => {
    expect(timed(0.05, 0, 0).how).toBe('perfect');
    expect(timed(0.18, 0.1, 0.2).how).toBe('great');
    expect(timed(0.33, 0, 0).how).toBe('early');
    expect(timed(0, -0.6, 0).how).toBe('late');
    expect(timed(0.05, 0, 1).how).toBe('good');
    // (never worse for having pressed than it was)
    for (const w of [0, 0.1, 0.2, 0.3]) for (const o of [-0.8, 0, 0.8]) expect(timed(w, o, 0.5).err).toBeLessThanOrEqual(1);
  });
});

describe('feet', () => {
  it('a foot put down stays where it was put, whichever way the body goes', () => {
    const f = makeFeet();
    const b: Stand = { x: 0, z: 0, yaw: 0, size: 1, half: 0.15, air: false };
    let v = [0, 0];
    let farthest = 0;
    for (let k = 0; k < 900; k++) {
      // off one way, then another, turning as it goes
      const leg = Math.floor(k / 70) % 5;
      const want = [
        [3.4, 0],
        [0, 0],
        [-2, 2.6],
        [0, -3],
        [0, 5],
      ][leg];
      v = v.map((x, i) => x + Math.max(-0.3, Math.min(0.3, want[i] - x)));
      b.x += v[0] * DT;
      b.z += v[1] * DT;
      b.yaw += Math.sin(k / 50) * 0.02;
      const was = [f.px[0], f.pz[0], f.px[1], f.pz[1]];
      const down = [...f.down];
      const live = f.live;
      stepFeet(f, b, DT);
      for (let i = 0; i < 2; i++) {
        if (live && down[i] && f.down[i]) expect(Math.hypot(f.px[i] - was[i * 2], f.pz[i] - was[i * 2 + 1])).toBe(0);
        // and one carried over isn't thrown there
        else if (live) expect(Math.hypot(f.px[i] - was[i * 2], f.pz[i] - was[i * 2 + 1])).toBeLessThan(0.42);
        farthest = Math.max(farthest, Math.hypot(f.px[i] - b.x, f.pz[i] - b.z));
      }
    }
    // (never so far behind that the leg can't get to it)
    expect(farthest).toBeLessThan(0.95);
  });

  it('one pose runs into the next still going, however they change: nothing jumps', () => {
    const c = new Carry(1);
    const to = new Float64Array(1);
    let was = 0;
    let rate = 0;
    for (let k = 0; k < 240; k++) {
      // a swing, cut off for a stance, then another somewhere else
      const what = Math.floor(k / 60) % 3;
      to[0] = what === 0 ? Math.sin(k * 0.15) * 0.9 : what === 1 ? -1.6 : 0.4;
      c.step(to, DT, k % 60 === 0);
      const now = c.shown[0];
      if (k > 1) {
        expect(Math.abs(now - was)).toBeLessThan(0.26);
        expect(Math.abs(now - was - rate)).toBeLessThan(0.15);
      }
      rate = k ? now - was : 0;
      was = now;
    }
    expect(c.shown[0]).toBeCloseTo(to[0], 1);
  });
});

/** You, as the scene moves you: at the keys (`go`, m/s in the frame), jumping, kept in, pulled to the ring */
function body(u: number, v: number) {
  const [x, z] = volleyInside.world(u, v);
  const me = { x, z, up: 0, vy: 0 };
  return (press: Partial<Pick<LawnYou, 'hit' | 'alt' | 'aimX' | 'aimY'>> & { jump?: boolean } = {}): LawnYou => {
    if (press.jump && me.up === 0) me.vy = 6;
    if (me.vy || me.up > 0) {
      me.vy -= 20 * DT;
      me.up = Math.max(0, me.up + me.vy * DT);
      if (me.up === 0) me.vy = 0;
    }
    me.x += volley.pull.vx * DT;
    me.z += volley.pull.vz * DT;
    const kept = volleyKeep(me.x, me.z);
    if (kept) [me.x, me.z] = kept;
    return { ...NOBODY, x: me.x, z: me.z, y: groundAt(me.x, me.z) + me.up, up: me.up, airborne: me.up > 0, facing: arena.yaw, vx: volley.pull.vx, vz: volley.pull.vz, aimX: 0, aimY: 0, ...press };
  };
}

describe('jump serves', () => {
  /** You, serving, with the ball in your hands behind your line */
  function serving(seed: number) {
    fresh(seed);
    const c = lawnCourts().volley!;
    startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
    volleyInside.serve(volleyInside.you());
    const you = body(-VOLLEY.hu - 0.9, 1.2);
    for (let k = 0; k < 40; k++) stepVolley(DT, you());
    expect(volley.phase).toBe('serve');
    return you;
  }

  it('Q tosses it up high in front of you; up after it, and hit at the top it goes over like a spike', () => {
    let good = 0;
    let quick = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const you = serving(seed);
      stepVolley(DT, you({ alt: true }));
      const was = [volley.ball!.x, volley.ball!.y, volley.ball!.z];
      let jumped = false;
      let top = 0;
      let struck = 0;
      for (let k = 0; k < 130 && volley.phase === 'serve'; k++) {
        const c = volley.cue;
        expect(c?.who).toBe('you');
        const left = c!.T - c!.t;
        const jump: boolean = !jumped && left < 0.31;
        jumped ||= jump;
        const me = you({ jump });
        const b = volley.ball!;
        // (a moment before it's where it's hit: your arm's got to get there)
        const hit = me.airborne && b.y - me.y < 2.62 && left < 0.2;
        if (hit) struck = b.y - groundAt(b.x, b.z);
        stepVolley(DT, { ...me, hit });
        top = Math.max(top, b.y - volleyInside.groundY());
        // (up and down through the air, never from one place to another)
        expect(Math.hypot(b.x - was[0], b.y - was[1], b.z - was[2])).toBeLessThan(0.45);
        was.splice(0, 3, b.x, b.y, b.z);
      }
      expect(volley.phase).toBe('rally');
      expect(top).toBeGreaterThan(3.8);
      expect(struck).toBeGreaterThan(2.6);
      const f = volleyInside.flight()!;
      expect(f.kind).toBe('serve');
      expect(f.vu).toBeGreaterThan(0);
      quick = Math.max(quick, f.speed);
      if (f.slam) good++;
      // over the net
      for (let k = 0; k < 90 && volleyInside.flight()!.u < 0; k++) stepVolley(DT, you());
      expect(volleyInside.flight()!.u).toBeGreaterThan(-0.2);
      endVolley();
    }
    expect(quick).toBeGreaterThan(17);
    expect(good).toBeGreaterThan(0);
  });

  it('left to drop, it is yours to toss again', () => {
    const you = serving(9);
    stepVolley(DT, you({ alt: true }));
    for (let k = 0; k < 130; k++) stepVolley(DT, you());
    expect(volley.phase).toBe('serve');
    expect(volley.cue).toBeNull();
    const b = volley.ball!;
    const me = you();
    expect(Math.hypot(b.x - me.x, b.z - me.z)).toBeLessThan(0.8);
    expect(b.y - me.y).toBeGreaterThan(0.6);
    stepVolley(DT, you({ hit: true }));
    for (let k = 0; k < 20; k++) stepVolley(DT, you());
    expect(volley.phase).toBe('serve');
  });

  it('theirs too: off the ground as they hit it, the palm on the ball', () => {
    let far = 0;
    let gap = 0;
    for (let seed = 1; seed <= 4; seed++) {
      fresh(seed);
      const s = initialPlayer();
      const c = lawnCourts().volley!;
      s.x = c.x + 14;
      s.z = c.z + 14;
      for (let k = 0; k < 30; k++) stepVolley(DT, NOBODY);
      volleyInside.serve(2, true);
      let hit = false;
      for (let k = 0; k < 420 && !hit; k++) {
        stepVolley(DT, NOBODY);
        stepCrowd(DT, s, () => false);
        const d = volleyInside.players().map((w) => (w ? drawn(w, k * DT, DT) : null));
        hit = volley.phase === 'rally';
        if (!hit) continue;
        const w = volleyInside.players()[2]!;
        const b = volley.ball!;
        gap = Math.max(gap, palmGap(d[2]!, 1, new THREE.Vector3(b.x, b.y, b.z), b.r));
        far = Math.max(far, b.y - w.y);
        expect(w.play!.move).toBe('spike');
        expect(Math.min(...d[2]!.foot.map((m) => m.elements[13])) - groundAt(w.x, w.z)).toBeGreaterThan(0.3);
      }
      expect(hit).toBe(true);
      expect(volleyInside.flight()!.kind).toBe('serve');
    }
    expect(far).toBeGreaterThan(2.5);
    expect(gap).toBeLessThan(0.25);
  });
});

describe('the four of them, playing', () => {
  it('their hands are on the ball as it is played, and their feet stay where they are put', () => {
    fresh(5);
    const s = initialPlayer();
    const c = lawnCourts().volley!;
    s.x = c.x + 14;
    s.z = c.z + 14;
    const gaps: number[] = [];
    const slides: number[] = [];
    const last = new Map<object, THREE.Vector3[]>();
    let gen = -1;
    for (let k = 0; k < 60 * 70; k++) {
      stepVolley(DT, NOBODY);
      stepCrowd(DT, s, () => false);
      const f = volleyInside.flight()!;
      const b = volley.ball!;
      const at = new THREE.Vector3(b.x, b.y, b.z);
      const by = f.gen !== gen && f.live && f.t < 0.02 ? f.by : -1;
      gen = f.gen;
      for (const [i, w] of volleyInside.players().entries()) {
        if (!w) continue;
        const d = drawn(w, k * DT, DT);
        if (w.fall > 0 || w.react) {
          last.delete(w);
          continue;
        }
        const feet = d.foot.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
        if (i === by) gaps.push(f.kind === 'pass' ? forearmGap(d, at, b.r) : f.kind === 'set' ? palmGap(d, 0, at, b.r) : palmGap(d, 1, at, b.r));
        const was = last.get(w);
        if (was && w.play!.pace > 0.5 && w.hop <= 0 && w.play!.move !== 'spike')
          for (const [j, p] of feet.entries()) if (p.y - groundAt(p.x, p.z) < 0.07 && was[j].y - groundAt(was[j].x, was[j].z) < 0.07) slides.push(p.distanceTo(was[j]) / DT);
        last.set(w, feet);
      }
    }
    const middle = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];
    expect(gaps.length).toBeGreaterThan(15);
    expect(middle(gaps)).toBeLessThan(0.12);
    // (a foot on the ground while they're on the move: it was sliding at two metres a second)
    expect(slides.length).toBeGreaterThan(200);
    expect(middle(slides)).toBeLessThan(0.15);
  });

  it('hands over the tape as a spike comes over: a block is up in time', () => {
    fresh(3);
    const s = initialPlayer();
    const c = lawnCourts().volley!;
    s.x = c.x + 14;
    s.z = c.z + 14;
    let blocks = 0;
    let gen = -1;
    let gap = 0;
    for (let k = 0; k < 60 * 150 && blocks < 3; k++) {
      stepVolley(DT, NOBODY);
      stepCrowd(DT, s, () => false);
      const f = volleyInside.flight()!;
      const hit = f.gen !== gen && f.live && f.kind === 'block' && f.t < 0.02;
      gen = f.gen;
      const d = volleyInside.players().map((w) => (w ? drawn(w, k * DT, DT) : null));
      if (!hit) continue;
      blocks++;
      const b = volley.ball!;
      const at = new THREE.Vector3(b.x, b.y, b.z);
      gap = Math.max(gap, Math.min(palmGap(d[f.by]!, 0, at, b.r), palmGap(d[f.by]!, 1, at, b.r)));
      const w = volleyInside.players()[f.by]!;
      const [, v] = volleyInside.local(w.x, w.z);
      const top = Math.max(...d[f.by]!.palm.map((p) => p.y)) - volleyInside.groundY();
      expect(top).toBeGreaterThan(volleyNetAt(v) - 0.05);
    }
    expect(blocks).toBeGreaterThan(0);
    expect(gap).toBeLessThan(0.45);
  });
});

describe('a dive', () => {
  /** Rallies till someone's dived `n` times, each dive's every frame looked at: `each(who, t)` with them drawn */
  function dives(n: number, each: (w: (typeof people)[number], d: ReturnType<typeof drawn>, t: number) => void) {
    fresh(5);
    const s = initialPlayer();
    const c = lawnCourts().volley!;
    s.x = c.x + 14;
    s.z = c.z + 14;
    let seen = 0;
    const was = new Map<object, string>();
    for (let k = 0; k < 60 * 600 && seen < n; k++) {
      stepVolley(DT, NOBODY);
      stepCrowd(DT, s, () => false);
      for (const w of volleyInside.players()) {
        if (!w) continue;
        const d = drawn(w, k * DT, DT);
        const move = w.play!.move;
        if (w.fall === 0 && !w.react && move === 'dive') each(w, d, w.play!.t);
        if (was.get(w) === 'dive' && move !== 'dive') seen++;
        was.set(w, move);
      }
    }
    return seen;
  }

  it('is the whole body: out flat, down on the grass and not through it, and up on their feet again', () => {
    const hips: number[] = [];
    let over = 9;
    let under = 9;
    let gap = 0;
    let away = 0;
    let gen = -1;
    let digs = 0;
    let jump = 0;
    const last = new Map<object, { t: number; at: THREE.Vector3[]; v: THREE.Vector3[] }>();
    const n = dives(7, (w, d, t) => {
      const size = w.look.size;
      const g = (p: THREE.Vector3) => p.y - groundAt(p.x, p.z);
      const feet = d.foot.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
      for (const p of [d.head, ...d.palm, ...d.elbow, ...feet]) under = Math.min(under, g(p));
      if (t > 0.13 && t < 0.3) hips.push(g(d.head) / size);
      if (t > 1.1) over = Math.min(over, g(d.head) / size);
      const f = volleyInside.flight()!;
      const b = volley.ball!;
      if (f.gen !== gen && f.live && f.by >= 0 && volleyInside.players()[f.by] === w && f.t < 0.02) {
        digs++;
        gap = Math.max(gap, forearmGap(d, new THREE.Vector3(b.x, b.y, b.z), b.r));
        // (facing the way they went)
        away = Math.max(away, Math.abs(Math.atan2(Math.sin(Math.atan2(b.x - w.x, b.z - w.z) - w.yaw), Math.cos(Math.atan2(b.x - w.x, b.z - w.z) - w.yaw))));
      }
      gen = f.gen;
      const at = [d.head.clone(), ...d.palm.map((p) => p.clone()), ...feet];
      const was = last.get(w);
      const v = was && t > was.t ? at.map((p, i) => p.clone().sub(was.at[i])) : [];
      if (v.length && was!.v.length) for (const [i, q] of v.entries()) jump = Math.max(jump, q.distanceTo(was!.v[i]));
      last.set(w, { t, at, v });
    });
    expect(n).toBe(7);
    expect(digs).toBeGreaterThan(1);
    const report = { flat: Math.max(...hips), over, under, gap, away, jump, digs };
    expect(report.flat, JSON.stringify(report)).toBeLessThan(0.6);
    expect(over, JSON.stringify(report)).toBeGreaterThan(1.3);
    expect(under, JSON.stringify(report)).toBeGreaterThan(-0.02);
    expect(gap, JSON.stringify(report)).toBeLessThan(0.2);
    expect(away, JSON.stringify(report)).toBeLessThan(0.7);
    expect(jump, JSON.stringify(report)).toBeLessThan(0.19);
  });
});
