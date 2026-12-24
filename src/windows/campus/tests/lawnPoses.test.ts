/* The lawn games' bodies (lawnMoves.ts, through fieldPlay.ts sportPose for
   everyone else and runner.ts poseArena for you): every move flows, one
   move fades into the next without a pop, the feet stay down through a
   crouch, and no hand goes through the body. */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHANNELS, Ch, LAWN_LEAD, lawnFrame, type LawnMove } from '../lawnMoves';
import { blank } from '../crowdSim';
import { MOVE_BLEND, setMove, sportPose, type Move } from '../fieldPlay';
import { animateRunner, buildRunner, poseArena } from '../runner';
import { flowPose, makeFlow } from '../poseFlow';

const DT = 1 / 60;
const MOVES: LawnMove[] = ['bump', 'set', 'spike', 'slap', 'dive', 'block', 'underhand'];

type Limb = { rx: number; rz: number; bend: number; end: number };
type Pose = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number; lean: number; lift: number };
const limb = (rx: number, rz: number, bend: number): Limb => ({ rx, rz, bend, end: 0 });
/** Standing at rest, as Crowd.tsx poses someone before their move */
function standing(): Pose {
  const o = { legL: limb(0, 0.03, 0.06), legR: limb(0, -0.03, 0.06), armL: limb(0.04, 0.08, -0.15), armR: limb(0.04, -0.08, -0.15), nod: 0, turn: 0, lean: 0, lift: 0 };
  for (const l of [o.legL, o.legR]) l.end = -(l.rx + l.bend);
  return o;
}
const flat = (o: Pose) => [o.nod, o.turn, o.lean, o.lift, ...[o.legL, o.legR, o.armL, o.armR].flatMap((l) => [l.rx, l.rz, l.bend, l.end])];
// (a joint a whole turn round is where it was)
const jump = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(Math.atan2(Math.sin(v - b[i]), Math.cos(v - b[i])))));

describe('the lawn moves', () => {
  it('run smoothly from the wind-up to the recovery, elbows never bending back', () => {
    const f = new Float32Array(CHANNELS);
    for (const move of MOVES) {
      let prev: number[] | null = null;
      for (let t = -LAWN_LEAD[move] - 0.2; t < 1.4; t += DT) {
        lawnFrame(move, t, f);
        const now = Array.from(f);
        for (const v of now) expect(Number.isFinite(v), move).toBe(true);
        expect(f[Ch.RBend]).toBeLessThanOrEqual(0);
        expect(f[Ch.LBend]).toBeLessThanOrEqual(0);
        // (the spike's whip is the fastest thing in it: the elbow snapping out at about 30 rad/s, as a good hitter's does)
        if (prev) expect(jump(now, prev), `${move} at ${t.toFixed(2)}`).toBeLessThan(move === 'spike' ? 0.52 : 0.45);
        prev = now;
      }
    }
  });

  it('meet the ball where it is: a platform low in front, a window over the forehead, a spike high', () => {
    const f = new Float32Array(CHANNELS);
    lawnFrame('bump', 0, f);
    // forearms out in front, together (turned in), the elbows straight
    expect(f[Ch.RRx]).toBeLessThan(-0.7);
    expect(f[Ch.RRx]).toBeGreaterThan(-1.3);
    expect(f[Ch.RRz]).toBeLessThan(0);
    expect(f[Ch.RBend]).toBeGreaterThan(-0.2);
    expect(f[Ch.Crouch]).toBeGreaterThan(0.4);
    lawnFrame('set', 0, f);
    expect(f[Ch.RRx]).toBeLessThan(-2);
    expect(f[Ch.RBend]).toBeLessThan(-1);
    lawnFrame('spike', 0.01, f);
    expect(f[Ch.RRx]).toBeLessThan(-2.8);
    expect(f[Ch.RBend]).toBeGreaterThan(-0.3);
  });

  it('swing as it is taught: drawn back high, the chest round first, the elbow leading, over the top and through', () => {
    const at = (t: number) => {
      const f = new Float32Array(CHANNELS);
      lawnFrame('spike', t, f);
      return f;
    };
    /** Where the hitting elbow and hand are from the shoulder, on the trunk (m: + right, + up, + ahead) */
    const arm = (f: Float32Array) => {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(f[Ch.RRx], 0, -f[Ch.RRz]));
      const elbow = new THREE.Vector3(0, -0.28, 0).applyMatrix4(m);
      const hand = new THREE.Vector3(0, -0.33, 0).applyEuler(new THREE.Euler(f[Ch.RBend], 0, 0)).applyMatrix4(m).add(elbow);
      return { elbow: [-elbow.x, elbow.y, elbow.z], hand: [-hand.x, hand.y, hand.z] };
    };
    // the approach: both arms right back behind
    expect(at(-0.65)[Ch.RRx]).toBeGreaterThan(0.9);
    expect(at(-0.65)[Ch.LRx]).toBeGreaterThan(0.9);
    // the bow and arrow: the elbow out at the shoulder's height, the hand behind it, that shoulder turned
    // away, the other arm up at the ball, the back arched, the heels up behind
    const bow = at(-0.12);
    const drawn = arm(bow);
    expect(drawn.elbow[0]).toBeGreaterThan(0.24);
    expect(drawn.elbow[1]).toBeGreaterThan(0);
    expect(drawn.hand[2]).toBeLessThan(-0.05);
    expect(bow[Ch.Twist]).toBeGreaterThan(0.6);
    expect(bow[Ch.LRx]).toBeLessThan(-2.3);
    expect(bow[Ch.Lean]).toBeLessThan(-0.3);
    expect(bow[Ch.Kick]).toBeGreaterThan(0.9);
    // the chest's most of the way round, and the other arm on its way down, with the hand still back behind the elbow
    const lag = at(-0.03);
    expect(lag[Ch.Twist]).toBeLessThan(0.4 * bow[Ch.Twist]);
    expect(lag[Ch.LRx]).toBeGreaterThan(-1.5);
    const led = arm(lag);
    expect(led.hand[2]).toBeLessThan(led.elbow[2] - 0.15);
    // struck at full reach, a little out in front, the trunk tipped off it to get up there
    const top = at(0.01);
    const met = arm(top);
    expect(met.hand[1]).toBeGreaterThan(0.55);
    expect(met.hand[2]).toBeGreaterThan(0.02);
    expect(top[Ch.Side]).toBeGreaterThan(0.25);
    // the wrist over it after, not before; the arm on down across the body, the legs through in front
    expect(lag[Ch.Wrist]).toBeLessThan(0);
    expect(at(0.08)[Ch.Wrist]).toBeGreaterThan(0.6);
    const through = at(0.2);
    const done = arm(through);
    expect(done.hand[1]).toBeLessThan(-0.3);
    expect(done.hand[0]).toBeLessThan(-0.15);
    expect(through[Ch.Twist]).toBeLessThan(-0.4);
    expect(at(0.11)[Ch.Pike]).toBeGreaterThan(0.8);
    // (one long way through: up to the ball, and down, never back up)
    let was = -Infinity;
    for (let t = 0.01; t <= 0.2; t += 0.01) {
      const rx = at(t)[Ch.RRx];
      expect(rx).toBeGreaterThanOrEqual(was - 1e-6);
      was = rx;
    }
  });
});

describe('everyone else (sportPose)', () => {
  const MS: Move[] = ['none', 'ready', 'bump', 'set', 'spike', 'slap', 'dive', 'block', 'underhand', 'cheer'];

  it('fades from one move into the next with nothing popping', () => {
    const w = blank('stand');
    w.play = { pace: 0, move: 'none', t: 0, tx: 0, tz: 0, speed: 0, face: 0 };
    let prev: number[] | null = null;
    const frame = () => {
      w.play!.t += DT;
      const o = standing();
      sportPose(w, o);
      const now = flat(o);
      for (const v of now) expect(Number.isFinite(v)).toBe(true);
      return now;
    };
    for (const a of MS)
      for (const b of MS) {
        if (a === b) continue;
        setMove(w, a);
        for (let i = 0; i < 25; i++) prev = frame();
        setMove(w, b);
        const now = frame();
        // the frame the move changes on: a small step from the last
        expect(jump(now, prev!), `${a} → ${b}`).toBeLessThan(0.15);
        prev = now;
        for (let i = 0; i < 40; i++) {
          const next = frame();
          expect(jump(next, prev), `${a} → ${b}, ${i} in`).toBeLessThan(b === 'spike' ? 0.56 : 0.5);
          prev = next;
        }
      }
  });

  it('fades by the frame when their move clock stands still', () => {
    const w = blank('stand');
    w.play = { pace: 0, move: 'bump', t: 0.3, tx: 0, tz: 0, speed: 0, face: 0 };
    sportPose(w, standing());
    setMove(w, 'none');
    // the clock never runs: it's over in about MOVE_BLEND's worth of frames
    let o = standing();
    for (let i = 0; i < Math.ceil(MOVE_BLEND / DT) + 1; i++) {
      o = standing();
      sportPose(w, o);
    }
    expect(jump(flat(o), flat(standing()))).toBeLessThan(1e-6);
  });

  it('starts a move early with a lead, wind-up first', () => {
    const w = blank('stand');
    w.play = { pace: 0, move: 'ready', t: 0, tx: 0, tz: 0, speed: 0, face: 0 };
    setMove(w, 'slap', LAWN_LEAD.slap);
    expect(w.play.t).toBeCloseTo(-LAWN_LEAD.slap);
    // the same move again with no lead carries on
    w.play.t = -0.1;
    setMove(w, 'slap');
    expect(w.play.t).toBeCloseTo(-0.1);
  });

  it('keeps the hands out of the body', () => {
    // the simple figure's arm, posed as Crowd.tsx poses it (body frame: +x
    // left, +z ahead, feet at 0)
    const SH = [0.2, 1.42];
    const ARM = [0.28, 0.26];
    const eul = new THREE.Euler();
    const m = (x: number, y: number, rx: number, rz: number) => new THREE.Matrix4().makeRotationFromEuler(eul.set(rx, 0, rz, 'XYZ')).setPosition(x, y, 0);
    const pts = (l: Limb, s: number) => {
      const a = m(s * SH[0], SH[1], l.rx, l.rz);
      const b = a.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(eul.set(l.bend, 0, l.end, 'XYZ')).setPosition(0, -ARM[0], 0));
      const at = (k: number) => new THREE.Vector3().setFromMatrixPosition(b.clone().multiply(new THREE.Matrix4().makeTranslation(0, -ARM[1] * k, 0)));
      return [at(0.5), at(1)];
    };
    // the chest and belly, a box
    const inside = (p: THREE.Vector3) => Math.abs(p.x) < 0.14 && p.y > 0.95 && p.y < 1.38 && Math.abs(p.z) < 0.09;
    for (const move of MS) {
      const w = blank('stand');
      w.play = { pace: 0, move, t: 0, tx: 0, tz: 0, speed: 0, face: 0 };
      for (let t = -0.7; t < 1.4; t += 0.02) {
        w.play.t = t;
        w.play.fade = MOVE_BLEND;
        const o = standing();
        sportPose(w, o);
        for (const [l, s] of [
          [o.armL, 1],
          [o.armR, -1],
        ] as const)
          for (const p of pts(l, s)) expect(inside(p), `${move} at ${t.toFixed(2)}: ${p.toArray().map((v) => v.toFixed(2))}`).toBe(false);
      }
    }
  });
});

describe('you (poseArena)', () => {
  /** Every joint poseArena may move, as numbers */
  const joints = (rig: ReturnType<typeof buildRunner>) => [
    ...[0, 1].flatMap((i) => [rig.shoulder[i].rotation.x, rig.shoulder[i].rotation.y, rig.shoulder[i].rotation.z, rig.elbow[i].rotation.x, rig.hip[i].rotation.x, rig.hip[i].rotation.z, rig.knee[i].rotation.x, rig.ankle[i].rotation.x]),
    rig.spine.rotation.x,
    rig.spine.rotation.y,
    rig.neck.rotation.x,
    rig.body.position.y,
  ];

  it('fades from one pose into the next, standing or running, with nothing popping', () => {
    // (as the scene draws you: posed, then eased in by flowPose)
    const rig = buildRunner();
    const flow = makeFlow();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const poses = ['none', 'ready', 'bump', 'set', 'spike', 'slap', 'dive', 'cheer', 'toss', 'serve'];
    for (const speed of [0, 4]) {
      let prev: number[] | null = null;
      let t = 0;
      const frame = (pose: string) => {
        t += DT;
        animateRunner(rig, anim, speed, false, 0, DT, () => 0);
        poseArena(rig, pose, t);
        flowPose(rig, flow, { pose, poseT: t, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: DT });
        return joints(rig);
      };
      for (const a of poses)
        for (const b of poses) {
          t = 0;
          for (let i = 0; i < 30; i++) prev = frame(a);
          t = 0;
          const now = frame(b);
          // (a run's legs swing on their own about 0.1 a frame)
          expect(jump(now, prev!), `${a} → ${b} at ${speed} m/s`).toBeLessThan(speed ? 0.2 : 0.12);
          prev = now;
        }
    }
    rig.dispose();
  });

  it('crouches with the feet staying down', () => {
    const rig = buildRunner();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    const sole = new THREE.Vector3();
    const lowest = () => {
      rig.root.updateMatrixWorld(true);
      return Math.min(...rig.soles.map((s) => s.getWorldPosition(sole).y));
    };
    // from the wind-up to the touch, the lowest of it
    for (let t = -0.3; t < 0.01; t += DT) {
      animateRunner(rig, anim, 0, false, 0, DT, () => 0);
      poseArena(rig, 'bump', t);
      if (t > -0.2) {
        // the knees well bent, the hips down, the shoes still on the ground
        expect(rig.knee[0].rotation.x).toBeGreaterThan(0.6);
        expect(rig.body.position.y).toBeLessThan(0.9);
        expect(Math.abs(lowest())).toBeLessThan(0.05);
      }
    }
    rig.dispose();
  });
});
