/* dunkRig — a dunk (dunks.ts, dunkMoves.ts) on the scene's figure: which way
   up the body is in the air, and the hands on the ball all the way round and
   over the rim. Yours in the 2-on-2 and the contest, and the contest's other
   dunkers' (they're all the same figure, runner.ts).

   The ball's own way is worked out from the dunk and where the body is, not
   from where the arms happened to be drawn, so the hands can be bent to it
   and it's between them, and anyone who needs to know where it is before
   the figure's drawn gets the same answer (`dunkBall`). */

import * as THREE from 'three';
import { arena, flightAt, HANG_REACH, HOOK_REACH, type ArenaFlight } from './arena';
import { armsAt, CONTACT, GRAB, slamAt, turnedAt, type DunkId } from './dunks';
import { freeAt, gripsAt, moveOf, pathAt, type BallKey, type Finish, type Hold, type Move } from './dunkMoves';
import type { Rig } from './runner';
import { footTo, type Legs } from './contact';
import type { Limb } from './npcMotion';

/** what the body turns about, up from the feet (m) */
const HIPS = 0.95;
const R = 0.12;
/** the second ball goes down this long after the first (in `k`) */
export const SECOND = 0.1;

/** Where they are in the air: the feet, the way they're facing (before any turns of the dunk's),
    how far through it, how big they are (1: 1.76 m), and the seconds the whole of it takes */
export type InAir = { x: number; y: number; z: number; facing: number; spin: number; k: number; size: number; T: number };

const quat = new THREE.Quaternion();
const eul = new THREE.Euler();
const v = new THREE.Vector3();

/** Which way up they are, `k` through */
export function dunkTurn(id: DunkId, a: InAir, out: THREE.Quaternion, k = a.k): THREE.Quaternion {
  const t = turnedAt(id, a.spin, k);
  return out.setFromEuler(eul.set(t.over, a.facing + Math.PI + t.yaw, t.side, 'YXZ'));
}

/** A point of the body's, in the world */
function world(q: THREE.Quaternion, a: InAir, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(x * a.size, y * a.size - HIPS, z * a.size).applyQuaternion(q).add(v.set(a.x, a.y + HIPS, a.z));
}

type Rim = readonly [number, number, number];
type Way = { rim: Rim; ax: number; az: number };

/** how a finish has the ball and the palm by the rim: out from its middle toward the dunker, and up */
function byTheRim(finish: Finish, k: number): { w: number; ball: [number, number]; palm: [number, number]; over: number } {
  const s = slamAt(k);
  if (finish === 'elbow' || finish === 'elbows') {
    // straight on down through it, the arm after the ball, and there it stays
    const u = Math.max(0, Math.min(1, (k - CONTACT) / 0.09));
    const down = u * u * (3 - 2 * u);
    return { ...s, w: k > CONTACT ? 1 : s.w, palm: [s.palm[0] * (1 - down) + 0.03 * down, s.palm[1] * (1 - down) - 0.3 * down] };
  }
  return s;
}

/**
 * Where a ball is, `k` of the way through a dunk (dunkMoves.ts's): in the
 * hands, let go of, or over the rim. `first`: seconds after the first one
 * this is (the second of two goes down later).
 */
function ballOn(m: Move, keys: readonly BallKey[], id: DunkId, a: InAir, way: Way, out: THREE.Vector3, late = 0, at?: (k: number) => InAir): Hold {
  const p = pathAt(keys, a.k);
  dunkTurn(id, a, quat);
  if (p.hold === 'air' || p.hold === 'glass') {
    // from where it was let go of to where it's caught, in the world: the
    // body's turned round under it meanwhile
    const [k0, k1] = [p.from[0], p.to[0]];
    const [a0, a1] = at ? [at(k0), at(k1)] : [a, a];
    const from = world(dunkTurn(id, a0, quat, k0), a0, p.from[1], p.from[2], p.from[3], new THREE.Vector3());
    const to = world(dunkTurn(id, a1, quat, k1), a1, p.to[1], p.to[2], p.to[3], new THREE.Vector3());
    const T = (k1 - k0) * a.T;
    if (p.hold === 'glass') {
      // against the board, over the rim, halfway
      const g = new THREE.Vector3(way.rim[0] - way.ax * 0.24, way.rim[1] + 0.62, way.rim[2] - way.az * 0.24);
      const leg = p.u < 0.5 ? p.u / 0.5 : (p.u - 0.5) / 0.5;
      const t = T * 0.5;
      out.lerpVectors(p.u < 0.5 ? from : g, p.u < 0.5 ? g : to, leg);
      out.y += 4.9 * t * t * leg * (1 - leg);
    } else {
      out.lerpVectors(from, to, p.u);
      out.y += 4.9 * T * T * p.u * (1 - p.u);
    }
    return p.hold;
  }
  world(quat, a, p.at[0], p.at[1], p.at[2], out);
  const finish = m.finish ?? 'slam';
  if (finish === 'throw') {
    // let go of over the top, and down into it from there
    const go = 0.72;
    if (a.k <= go) return p.hold;
    const u = Math.min(1, (a.k - go) / (CONTACT - go));
    const t = (CONTACT - go) * a.T;
    out.lerp(v.set(way.rim[0], way.rim[1] + 0.05, way.rim[2]), u);
    out.y += 4.9 * t * t * u * (1 - u) + 0.1 * Math.sin(Math.PI * u);
    return 'air';
  }
  const s = slamAt(Math.min(CONTACT, a.k - late));
  if (s.w > 0) out.lerp(v.set(way.rim[0] + way.ax * s.ball[0], way.rim[1] + s.ball[1], way.rim[2] + way.az * s.ball[0]), s.w);
  return p.hold;
}

/** Where a flight has you, any time in it (for a ball let go of partway) */
export type Path = (k: number) => InAir;

/** Where the ball is in a dunk. `second`: the other of the two (false: there's only the one) */
export function dunkBall(id: DunkId, a: InAir, way: Way, path: Path, out: { x: number; y: number; z: number }, second = false): boolean {
  const m = moveOf(id);
  if (second && !m.second) return false;
  ballOn(m, second ? m.second! : m.ball, id, a, way, ballAt, second ? SECOND : 0, path);
  out.x = ballAt.x;
  out.y = ballAt.y;
  out.z = ballAt.z;
  return true;
}
const ballAt = new THREE.Vector3();

/* --- The arms ------------------------------------------------------------------------------- */

const up = new THREE.Vector3();
const pole = new THREE.Vector3();
const along = new THREE.Vector3();
const elbowAt = new THREE.Vector3();
const bx = new THREE.Vector3();
const by = new THREE.Vector3();
const bz = new THREE.Vector3();
const basis = new THREE.Matrix4();
const bent = new THREE.Quaternion();
const local = new THREE.Vector3();
const was = new THREE.Vector3();
const turn = new THREE.Vector3();
const turned = new THREE.Vector3();
/** how fast an elbow swings round the line from the shoulder to the hand (rad/s); where each rig's were, and when; and the time it is, if it's a dunk's */
const SWIVEL = 15;
const elbows = new WeakMap<Rig, { pole: [THREE.Vector3, THREE.Vector3]; at: [number, number] }>();
const clock = { on: false, t: 0, /** hanging there, this long */ hung: 0 };
const ramp = (a: number, b: number, t: number) => {
  const k = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * An arm bent to put its palm at a point (or as near as it goes), `w` of
 * the way from how it was, the elbow where an elbow would be for it: down
 * and out for something in front, out to the side for something behind the
 * back, up and forward for something behind the head. `hooked`: over the
 * top of the rim, the forearm hung down inside it; `way`: the elbow out
 * this way, whatever it's for (from the shoulder, on the body). The figure's matrices must be up to date.
 */
export function armTo(rig: Rig, i: 0 | 1, target: THREE.Vector3, w: number, hooked = 0, way: THREE.Vector3 | null = null) {
  if (w <= 0) return;
  const sh = rig.shoulder[i];
  const el = rig.elbow[i];
  const side = i === 0 ? 1 : -1;
  sh.parent!.worldToLocal(local.copy(target));
  along.copy(local).sub(sh.position);
  const U = -el.position.y;
  const F = -rig.hands[i].position.y;
  if (w < 1) {
    // (part of the way there's part of the way for the hand, in a line: not for the joints, which might go round the other way)
    was.set(0, -F, 0).applyEuler(el.rotation).add(el.position).applyQuaternion(sh.quaternion);
    along.lerpVectors(was, along, w);
    w = ramp(0, 0.35, w);
  }
  const far = along.length() || 1e-6;
  const d = Math.max(Math.abs(U - F) + 0.05, Math.min((U + F) * 0.998, far));
  along.multiplyScalar(1 / far);
  // (which way the elbow goes: by where the hand is from the shoulder)
  const high = ramp(-0.2, 0.3, along.y);
  const behind = ramp(-0.02, -0.4, along.z) * (1 - high);
  const over = high * ramp(0.35, -0.2, along.z);
  pole.set(side * 0.42, -0.8, -0.7);
  pole.lerp(up.set(side * 0.9, -0.15, 0.55), high * (1 - over));
  pole.lerp(up.set(side * 0.5, 0.25, 1), over);
  pole.lerp(up.set(side, 0.1, -0.45), behind);
  if (hooked > 0) pole.lerp(up.set(side * 0.15, 1, 0.25), hooked);
  if (way) pole.copy(way);
  pole.addScaledVector(along, -pole.dot(along));
  if (pole.lengthSq() < 1e-4) pole.set(side, 0, 0).addScaledVector(along, -side * along.x);
  pole.normalize();
  // an elbow only swings round so fast, wherever it's wanted: from where it was a moment ago
  if (clock.on) {
    let m = elbows.get(rig);
    if (!m) elbows.set(rig, (m = { pole: [new THREE.Vector3(), new THREE.Vector3()], at: [-9, -9] }));
    // (onto the rim's the same move, however the clock has it)
    const dt = clock.hung > 0 && clock.t - m.at[i] > 0.05 ? 0.02 : clock.t - m.at[i];
    if (dt >= 0 && dt < 0.09) {
      const p = m.pole[i].addScaledVector(along, -m.pole[i].dot(along));
      if (p.lengthSq() > 1e-4) {
        p.normalize();
        const by_ = Math.atan2(turn.crossVectors(p, pole).dot(along), p.dot(pole));
        const most = SWIVEL * dt;
        if (Math.abs(by_) > most) pole.copy(p).applyAxisAngle(along, Math.sign(by_) * most);
      }
    }
    m.pole[i].copy(pole);
    m.at[i] = clock.t;
  }
  const a = (U * U - F * F + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, U * U - a * a));
  elbowAt.copy(along).multiplyScalar(a).addScaledVector(pole, out);
  // the upper arm hangs down its own −y, and bends toward its own +z
  by.copy(elbowAt).multiplyScalar(-1 / U);
  bz.copy(along).multiplyScalar(out).addScaledVector(pole, -a).normalize();
  bx.crossVectors(by, bz);
  bent.setFromRotationMatrix(basis.makeBasis(bx, by, bz));
  const fore = along.multiplyScalar(d).sub(elbowAt);
  const bend = -Math.acos(Math.max(-1, Math.min(1, -fore.dot(by) / F)));
  sh.quaternion.slerp(bent, w);
  el.rotation.set(el.rotation.x + (bend - el.rotation.x) * w, el.rotation.y * (1 - w), el.rotation.z * (1 - w));
}

const palm = new THREE.Vector3();
const across = new THREE.Vector3();
const from = new THREE.Vector3();
const second = new THREE.Vector3();

/** The figure put where a dunk has it: which way up, about the hips */
export function seatDunk(rig: Rig, id: DunkId, a: InAir) {
  dunkTurn(id, a, rig.root.quaternion);
  up.set(0, HIPS, 0).applyQuaternion(rig.root.quaternion);
  rig.root.position.set(a.x - up.x, a.y + HIPS - up.y, a.z - up.z);
}

/**
 * The hands of a dunk: on the ball wherever it is, over the rim with it, and
 * in after it if that's how it finishes. The rig's already posed and put in
 * place. `hang`: how far into hanging there after (0 … 1, and held where
 * they had hold of it). `on`: how much each hand's on it yet (left, right),
 * if it's one they meet in the air. `off`: how far from where it is the
 * ball's drawn (it's still on its way into their hands).
 */
export function handDunk(rig: Rig, id: DunkId, a: InAir, way: Way, path: Path, hang = 0, on: readonly [number, number] | null = null, off?: readonly number[]) {
  const m = moveOf(id);
  rig.root.updateMatrixWorld(true);
  clock.on = true;
  clock.t = a.k * a.T + clock.hung;
  const k = a.k;
  const finish = m.finish ?? 'slam';
  const grips = gripsAt(m.ball, k);
  const hold = ballOn(m, m.ball, id, a, way, ballAt, 0, path);
  if (off) ballAt.add(from.fromArray(off));
  if (m.second) {
    ballOn(m, m.second, id, a, way, second, SECOND, path);
    grips[0] = 1;
  }
  // (across the body, from the right shoulder to the left)
  rig.shoulder[0].getWorldPosition(across);
  rig.shoulder[1].getWorldPosition(from);
  across.sub(from).normalize();
  const hook = finish === 'elbow' || finish === 'elbows' ? ramp(CONTACT - 0.08, CONTACT + 0.04, hang > 0 ? 1 : k) : 0;
  const settled = hold === 'air' ? 0 : 1;
  for (const i of [0, 1] as const) {
    const side = i === 0 ? 1 : -1;
    const late = m.second && i === 0 ? SECOND : 0;
    // (hanging there: from however far down through it they'd got, on down to where they stay)
    const s = byTheRim(finish, clock.hung > 0 ? CONTACT + 0.03 + 0.09 * ramp(0, 0.14, clock.hung) : hang > 0 ? 0.92 : k - late);
    const both = hold === 'both' && !m.second;
    const its = (m.second ? 1 : grips[i]) * (on ? on[i] : 1);
    const ball = m.second && i === 0 ? second : ballAt;
    // on the way: against the side of the ball the arm comes from (both: either side of it)
    // (and till it's got the rim, if that's where it goes: `held`, below, is from one to the other)
    // (thrown: the hand goes on after it, and lets it go)
    const lets = finish === 'throw' ? 1 - ramp(0.73, 0.86, k) : 1;
    if (its * lets > 0 && k < CONTACT + late + (finish === 'throw' ? 0.06 : 0.04)) {
      rig.shoulder[i].getWorldPosition(from);
      palm.copy(from).sub(ball).normalize();
      if (both) palm.multiplyScalar(0.25).addScaledVector(across, side).normalize();
      else if (grips[0] > 0.5 && grips[1] > 0.5) palm.addScaledVector(across, side * 0.8).normalize();
      palm.multiplyScalar(R * 0.92).add(ball);
      // (and over the top of it as it's thrown down)
      const o = s.over * settled * (finish === 'throw' ? 0 : 1);
      if (o > 0) palm.lerp(from.set(ball.x + across.x * side * (both ? 0.09 : 0) + way.ax * 0.05, ball.y + R * 0.9, ball.z + across.z * side * (both ? 0.09 : 0) + way.az * 0.05), o);
      // (one that's gone out of reach isn't chased)
      rig.shoulder[i].getWorldPosition(from);
      const long = (-rig.elbow[i].position.y - rig.hands[i].position.y) * 1.12;
      armTo(rig, i, palm, its * lets * (hold === 'air' || hold === 'glass' ? 1 - ramp(long, long * 1.3, from.distanceTo(palm)) : 1), hook);
    }
    // on the rim after, or in it
    const has = armsAt(id, 1).ball;
    const mine = m.second || has === 'both' || (has === 'left') === (i === 0) || hang > 0 || finish === 'elbows';
    const held = finish === 'throw' ? 0 : ramp(CONTACT + late, CONTACT + late + 0.04, k) * (hang > 0 ? 1 : s.w);
    if (held > 0 && mine) {
      const two = has === 'both' || finish === 'elbows' || m.second || hang > 0;
      const deep = finish === 'elbow' && has !== 'both' && (has === 'left') !== (i === 0) ? byTheRim('slam', 0.92) : s;
      const apart = side * GRAB.apart * (two ? (finish === 'elbows' ? 0.75 : 1) : 0);
      palm.set(way.rim[0] + way.ax * deep.palm[0] + across.x * apart, way.rim[1] + deep.palm[1], way.rim[2] + way.az * deep.palm[0] + across.z * apart);
      const other = has !== 'both' && (has === 'left') !== (i === 0) && !m.second && finish !== 'elbows';
      armTo(rig, i, palm, other ? held * hang : held, other ? 0 : hook);
    }
    // and one that hasn't got it, doing something of its own
    const f = freeAt(m, i === 0 ? 'left' : 'right', k);
    if (f && !hang) {
      rig.root.localToWorld(palm.set(f.at[0] * a.size, f.at[1] * a.size, f.at[2] * a.size));
      armTo(rig, i, palm, f.w * (1 - its));
    }
  }
  clock.on = false;
}

/**
 * The figure where a flight of the arena's has it (`x, y, z, facing`: where
 * they are, this moment of it): on the way up, turned as the dunk has them;
 * or hanging off the rim, swinging under it, by the hands or the elbows.
 */
export function seatFlight(rig: Rig, f: ArenaFlight, id: DunkId, x: number, y: number, z: number, facing: number, size: number) {
  rig.root.rotation.order = 'YXZ';
  if (!f.hang) return seatDunk(rig, id, inAir(f, f.t, x, y, z, facing, size));
  // (on under it first, the way they were going; by the elbows, not so far)
  const by = (hooked(id) ? HOOK_REACH : HANG_REACH) * size;
  const swing = (hooked(id) ? -0.14 : -0.3) * Math.sin(f.t * 5.2) * Math.exp(-f.t * 0.9);
  rig.root.rotation.set(swing, facing + Math.PI + (f.turned ?? 0) * Math.PI * 2, 0, 'YXZ');
  up.set(0, by, 0).applyQuaternion(rig.root.quaternion);
  rig.root.position.set(x - up.x, y + by - up.y, z - up.z);
}
/** and their hands in it: on the ball, over the rim and down through it with it, and on the rim after. `on`, `off`: see handDunk */
export function graspFlight(rig: Rig, f: ArenaFlight, id: DunkId, x: number, y: number, z: number, facing: number, size: number, on: readonly [number, number] | null = null, off?: readonly number[]) {
  const { rim, ax, az } = f.dunk!;
  const at = inAir(f, f.hang ? f.T : f.t, x, y, z, facing, size);
  if (f.hang) at.spin = f.turned ?? 0;
  const place = (u: number): InAir => {
    const [px, py, pz] = flightAt(f, u * f.T);
    return inAir(f, u * f.T, px, py, pz, facing, size);
  };
  // (hanging, the other hand comes up to it too)
  clock.hung = f.hang ? f.t : 0;
  handDunk(rig, id, at, { rim, ax, az }, place, f.hang ? ramp(0, 0.2, f.t) : 0, on, off);
  clock.hung = 0;
}

/** How fast a hand goes, over and above the body it's on (m/s), when it's nobody's idea that it should */
const QUICK = 15;
const steadied = new WeakMap<Rig, { at: [THREE.Vector3, THREE.Vector3]; out: [THREE.Vector3, THREE.Vector3]; live: boolean }>();
const elbowOut = new THREE.Vector3();
const line = new THREE.Vector3();
/**
 * The hands (and the elbows) as they've ended up, kept from being somewhere else altogether
 * from one frame to the next (let go of a rim with the arm down through it,
 * or handed over to another pose): they get there as fast as a hand goes.
 * Last of all, once everything else has had its say; `dt` 0 or less: afresh.
 */
export function steadyHands(rig: Rig, dt: number) {
  let s = steadied.get(rig);
  if (!s) steadied.set(rig, (s = { at: [new THREE.Vector3(), new THREE.Vector3()], out: [new THREE.Vector3(), new THREE.Vector3()], live: false }));
  rig.root.updateMatrixWorld(true);
  for (const i of [0, 1] as const) {
    // (as the body has them: its own flying and spinning isn't theirs)
    rig.spine.worldToLocal(rig.hands[i].getWorldPosition(palm));
    // which way the elbow's out from the line between the shoulder and the hand
    const sh = rig.shoulder[i];
    elbowOut.copy(rig.elbow[i].position).applyQuaternion(sh.quaternion);
    let put = false;
    if (s.live && dt > 0) {
      const most = QUICK * dt;
      const far = palm.distanceTo(s.at[i]);
      if (far > most && far < 2) {
        palm.lerpVectors(s.at[i], palm, most / far);
        put = true;
      }
      line.copy(palm).sub(sh.position).normalize();
      const [p, q] = [turned.copy(s.out[i]), elbowOut];
      for (const o of [p, q]) o.addScaledVector(line, -o.dot(line));
      if (p.lengthSq() > 1e-5 && q.lengthSq() > 1e-5) {
        p.normalize();
        q.normalize();
        const by_ = Math.atan2(turn.crossVectors(p, q).dot(line), p.dot(q));
        if (Math.abs(by_) > SWIVEL * 1.25 * dt) {
          q.copy(p).applyAxisAngle(line, Math.sign(by_) * SWIVEL * 1.25 * dt);
          put = true;
        }
      }
    }
    s.at[i].copy(palm);
    s.out[i].copy(elbowOut);
    if (put) armTo(rig, i, rig.spine.localToWorld(palm), 1, 0, elbowOut);
  }
  s.live = dt > 0;
  rig.root.updateMatrixWorld(true);
}

const legs: Legs = { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 };
const limb: Limb = { rx: 0, rz: 0, bend: 0, end: 0 };
/**
 * A foot (0 the left) stuck to the floor, its ankle at (x, y, z), `w` of the
 * way from where the pose had it, whatever the body's doing over it: flat,
 * or up on the toes as the ankle comes up. The matrices are left stale.
 */
export function plantFoot(rig: Rig, i: 0 | 1, at: readonly [number, number, number], floor: number, w: number) {
  if (w <= 0) return;
  const [hip, knee, ankle] = [rig.hip[i], rig.knee[i], rig.ankle[i]];
  rig.root.updateMatrixWorld(true);
  hip.parent!.worldToLocal(local.set(...at));
  Object.assign(legs, { hx: Math.abs(hip.position.x), hy: hip.position.y, hz: hip.position.z, thigh: -knee.position.y, shin: -ankle.position.y });
  Object.assign(limb, { rx: hip.rotation.x, rz: hip.rotation.z, bend: knee.rotation.x, end: ankle.rotation.x });
  footTo(limb, i === 0 ? 1 : -1, legs, local.x, local.y, local.z, w);
  hip.rotation.set(limb.rx, hip.rotation.y, limb.rz);
  knee.rotation.x = limb.bend;
  // (the sole on the floor; the heel up as far as the ankle is)
  const flat = -(limb.rx + limb.bend) + Math.min(0.9, Math.max(0, at[1] - floor - 0.09) * 6);
  ankle.rotation.x += (flat - ankle.rotation.x) * w;
}

/** Hung there by the elbows, not the hands */
export const hooked = (id: DunkId) => {
  const f = moveOf(id).finish;
  return f === 'elbow' || f === 'elbows';
};

/** Someone's own InAir from a flight of the arena's, `t` seconds in (dunks.ts dunkAt gives the way) */
export const inAir = (f: ArenaFlight, t: number, x: number, y: number, z: number, facing: number, size = 1): InAir => ({ x, y, z, facing, spin: f.spin, k: Math.min(1, t / f.T), size, T: f.T });
/** and where a flight has you `u` of the way through it */
export const flightPlace = (f: ArenaFlight, u: number, facing: number): InAir => {
  const [x, y, z] = flightAt(f, u * f.T);
  return inAir(f, u * f.T, x, y, z, facing, arena.size);
};
