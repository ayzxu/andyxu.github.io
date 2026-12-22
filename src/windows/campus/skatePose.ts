/* skatePose — how a skater stands, and what their body does with the board:
   where the deck is under them (deckPose, which Ride.tsx draws it by), and
   the figure on it (poseSkater).

   Everything's measured in the board's own space: `x` to its left, `y` up
   from it, `z` toward its nose. Both feet go where the deck goes (its
   pitch and all, right down to the ankles), until it's flicked out from
   under them, and then they're clear of it till they catch it again. The
   hips ride over that on bent knees, sunk or stretched by whatever's
   happening (the crouch before a pop, the pump of a transition, a
   landing), and shifted by whichever way is really up, so a skater stands
   out from a wall at speed and stands up straight on it as they slow.

   Most of it follows straight from the board's state, a frame at a time.
   The hips' height, the trunk and the arms also have some weight of their
   own (springs, kept for each figure), so that they lag, swing through and
   settle, and nothing snaps. */

import * as THREE from 'three';
import type { Rig } from './runner';
import { PUSH_OFF, PUSH_ON, PUSH_STEP, SKATE_TUCK, STUMBLE, TRICKS, WIND_UP, landCrouch, popPitch, skateYaw, stumbling, type SkateState } from './skate';
import { SKATE_HIPS } from './vehicle';
import { PARK } from './skatepark';
import type { RideState } from './drive';

/** What the ride's doing under them: the steering (left +), its speed, its
    lean into a turn (radians, left), the world's up in the board's space,
    how hard a curve presses them down (0…1) and how hard they're pumping */
export type SkateFeel = { steer: number; speed: number; lean: number; up: readonly [number, number, number]; press: number; pump: number };
export const LEVEL: SkateFeel = { steer: 0, speed: 0, lean: 0, up: [0, 1, 0], press: 0, pump: 0 };

/** Where the board is, against where it rests: up, and turned */
export type DeckPose = { y: number; pitch: number; yaw: number; roll: number };

/** From the middle of the deck to its trucks, metres */
const TRUCK = 0.21;
/** Where a skater's feet go on the deck, metres ahead of its middle (over
    the trucks); crouched for a pop, the back one's on the tail and the
    front one halfway back, ready to drag up it */
const DECK_FRONT = 0.2;
const DECK_BACK = -0.21;
const POP_FRONT = 0.09;
const POP_BACK = -0.31;
/** The middle of a shoe's this far ahead of its ankle, metres: stood across
    the deck, it's the shoe that's in the middle of it */
const SHOE = 0.045;
/** Where the pushing foot is planted, leaves the ground and passes the board */
const PUSH_PLANT = 0.3;
const PUSH_END = -0.44;
const PUSH_WIDE = 0.2;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Up from nothing at `a`, all there from `b` to `c`, gone by `d` */
const between = (a: number, b: number, c: number, d: number, v: number) => smooth(a, b, v) * (1 - smooth(c, d, v));

/** How far crouched for the pop, 0…1, and straightening out of it after */
const wound = (sk: SkateState) => (sk.wind > 0 ? smooth(0, 0.8, 1 - sk.wind / WIND_UP) : sk.popped ? 1 - smooth(0, 0.07, sk.airT) : 0);

/** How far through the flip going on, 0…1 (1: there's none) */
const through = (sk: SkateState) => (sk.trick ? Math.min(1, sk.trick.t / TRICKS[sk.trick.kind].T) : 1);

/** The board under them: `out`, against where it stands at rest */
export function deckPose(sk: SkateState, out: DeckPose): DeckPose {
  const wob = stumbling(sk);
  const p = popPitch(sk);
  out.pitch = p;
  out.yaw = sk.shuv + 0.28 * wob * Math.sin((1 - wob) * 14);
  out.roll = sk.flip;
  // (nose up, it's the back wheels that stay where they are; and a board
  // that's been flicked drops away a little from the feet)
  out.y = SKATE_TUCK * sk.tuck + TRUCK * Math.sin(Math.max(0, p));
  const k = through(sk);
  if (k < 1) out.y -= 0.05 * between(0, 0.3, 0.7, 1, k);
  // against a wall, tipped up on the edge of it
  if (sk.grindK > 0.001) out.roll -= 0.22 * sk.grindK * (sk.grind?.side ?? 0);
  // on an edge: the trucks (or the middle of the deck) down on it, one end up
  const rail = sk.board?.rail;
  if (rail) {
    const on = smooth(0, 0.16, sk.landT);
    const tip = rail.style === 'nose' ? -0.3 : rail.style === 'tail' ? 0.3 : 0;
    out.pitch += tip * on;
    out.y += (Math.abs(Math.sin(tip)) * TRUCK - (rail.style === 'slide' ? 0.075 : 0.05)) * on;
    out.roll += 0.05 * on * Math.sin(rail.d * 5.1);
  }
  return out;
}

/* --- What each figure remembers from frame to frame ------------------------------------ */

/** A spring: where it is and how fast it's going */
type Sway = [number, number];
type Body = {
  primed: boolean;
  time: number;
  hips: Sway;
  hx: Sway;
  hz: Sway;
  bend: Sway;
  twist: Sway;
  tilt: Sway;
  /** each arm: forward and back, out, and the elbow (lead arm first) */
  arms: Sway[];
};
const bodies = new WeakMap<Rig, Body>();
const newBody = (): Body => ({ primed: false, time: 0, hips: [0, 0], hx: [0, 0], hz: [0, 0], bend: [0, 0], twist: [0, 0], tilt: [0, 0], arms: Array.from({ length: 6 }, () => [0, 0] as Sway) });

/** Follow `to`: at `w` rad/s, `z` of critically damped. In steps of at most
    a sixtieth, so it swings the same at any frame rate. */
function sway(s: Sway, to: number, w: number, z: number, dt: number, primed: boolean): number {
  if (!primed || dt <= 0) {
    if (!primed) {
      s[0] = to;
      s[1] = 0;
    }
    return s[0];
  }
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s[1] += (w * w * (to - s[0]) - 2 * z * w * s[1]) * h;
    s[0] += s[1] * h;
  }
  return s[0];
}

/* scratch */
const deckAt: DeckPose = { y: 0, pitch: 0, yaw: 0, roll: 0 };
const feet: [number, number, number][] = [
  [0, 0, 0],
  [0, 0, 0],
];
const toes = [0, 0];
const hold = [1, 1];
const point = new THREE.Vector3();
const tipQ = new THREE.Quaternion();
const legQ = new THREE.Quaternion();
const footQ = new THREE.Quaternion();
const turnQ = new THREE.Quaternion();
const backQ = new THREE.Quaternion();
const euler = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

/** Put a leg's ankle at (x, y, z) from its hip joint, in the pelvis's own
    space, the knee bending forward, and the shoe the way `foot` has it. Out
    of reach, it's straight at it. */
function reachLeg(rig: Rig, i: number, x: number, y: number, z: number, foot: THREE.Quaternion) {
  const thigh = -rig.knee[i].position.y;
  const shin = -rig.ankle[i].position.y;
  const far = thigh + shin - 0.004;
  const near = 0.2;
  let L = Math.hypot(x, y, z) || 1e-3;
  const to = clamp(L, near, far);
  x *= to / L;
  y *= to / L;
  z *= to / L;
  L = to;
  const knee = Math.acos(clamp((L * L - thigh * thigh - shin * shin) / (2 * thigh * shin), -1, 1));
  // the leg, bent that much and hung straight down, is M down and N back
  const M = thigh + shin * Math.cos(knee);
  const N = shin * Math.sin(knee);
  const out = Math.asin(clamp(x / Math.max(M, Math.abs(x) + 1e-4), -1, 1));
  const swing = Math.atan2(z, y) - Math.atan2(-N, -M * Math.cos(out));
  rig.hip[i].rotation.set(swing, 0, out);
  rig.knee[i].rotation.x = knee;
  legQ.setFromEuler(euler.set(swing, 0, out)).multiply(turnQ.setFromEuler(euler.set(knee, 0, 0)));
  rig.ankle[i].quaternion.copy(legQ.invert().multiply(foot));
}

/** Back to feet that only bend one way, for every other pose (they each set
    just that). The scene says when they're off the board. */
export function offBoard(rig: Rig) {
  const b = bodies.get(rig);
  if (!b?.primed) return;
  b.primed = false;
  for (const a of rig.ankle) a.rotation.set(a.rotation.x, 0, 0);
  rig.pelvis.rotation.set(0, 0, 0);
}

/**
 * A skater on the board. Rolling, they're side-on across it, a foot over
 * each truck, chest half turned to where they're going. Pushing, they turn
 * to face along it, the front foot on the deck and the weight over it, and
 * the back foot is planted on the ground ahead, swept back past the board,
 * and off the toe, then carried forward for the next: the body dips into
 * each plant, leans over the stroke, and the arms swing against the leg
 * (and the same backwards, turned to face the tail). An ollie's a crouch,
 * back foot to the tail, a snap up tall with the arms, and the knees to the
 * chest; a flip's flicked off the front foot (the back one, for a shove)
 * and caught; a landing's taken in the knees. On an edge or the back
 * wheels, it's balance; high over a ramp, a hand to the board; a bail is a
 * stumble, arms going round. rig.root is at the seat, `seatY` over the
 * ground, turned by skateYaw (Ride.tsx turns the seat by the same).
 */
export function poseSkater(rig: Rig, sk: SkateState, feel: SkateFeel, seatY: number, dt: number) {
  let B = bodies.get(rig);
  if (!B) bodies.set(rig, (B = newBody()));
  B.time += dt;
  const primed = B.primed && dt > 0;
  const yaw = skateYaw(sk);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const k = sk.kick * sk.kick * (3 - 2 * sk.kick);
  const back = sk.stance > 0 ? 0 : 1;
  const front = 1 - back;
  const st = sk.stance;
  // pushing backwards is the same the other way round: facing the tail,
  // stood on the back foot, the front one on the ground
  const m = sk.rev ? -1 : 1;
  const pusher = sk.rev ? front : back;
  const sole = -rig.soles[0].position.y;
  const deck = deckPose(sk, deckAt);
  /** the ground, and the top of the deck at its middle, below the seat */
  const ground = -seatY;
  const top = -SKATE_HIPS + deck.y;
  const pitch = deck.pitch;

  /* what's going on, each 0…1 */
  const wind = wound(sk);
  const crouch = landCrouch(sk);
  const wob = stumbling(sk);
  const flail = (1 - wob) * STUMBLE;
  const air = sk.airT > 0 ? 1 : 0;
  const rise = air * between(0, 0.09, 0.16, 0.42, sk.airT) * (sk.popped ? 1 : 0.5);
  const float = air * smooth(0.05, 0.3, sk.airT) * smooth(0, 0.2, sk.landIn);
  const flip = through(sk);
  const rail = sk.board?.rail ?? null;
  const onRail = rail ? smooth(0, 0.15, sk.landT) : 0;
  const manual = sk.manualK;
  const slid = Math.abs(sk.slide);
  const drag = sk.drag * (1 - k);
  const carve = Math.min(1, Math.abs(feel.steer) * Math.min(1, feel.speed / 4)) * (1 - k) * (1 - air);

  /* the feet: over the trucks; the back one to the tail for a pop, the
     front one dragged up the deck by it */
  const ollie = sk.popped ? smooth(0.03, 0.17, sk.airT) : 1;
  const set = sk.wind > 0 ? wind : sk.popped ? 1 - ollie : 0;
  const rest = (i: number) => (i === front ? mix(DECK_FRONT, POP_FRONT, set) : mix(DECK_BACK, POP_BACK, sk.popped ? 1 - smooth(0.05, 0.2, sk.airT) : set));
  // the stroke, for the pushing foot: planted and swept back along the
  // ground till PUSH_OFF; carried up onto the deck by PUSH_ON; there,
  // rolling, till PUSH_STEP; then down and forward to be planted again
  const p = sk.push;
  const sweep = p < PUSH_OFF;
  const lift = !sweep && p < PUSH_ON;
  const step = p >= PUSH_STEP;
  const u = sweep ? p / PUSH_OFF : lift ? (p - PUSH_OFF) / (PUSH_ON - PUSH_OFF) : step ? (p - PUSH_STEP) / (1 - PUSH_STEP) : 0;
  const e = u * u * (3 - 2 * u);
  const deckY = top + sole + rest(pusher) * Math.sin(pitch);
  const wide = st * PUSH_WIDE;
  // (up onto the toe as it leaves the ground)
  const heel = sweep ? smooth(0.6, 1, u) : lift ? 1 - smooth(0, 0.5, u) : 0;
  const floorY = ground + sole;
  let sx = 0;
  let sy = deckY;
  let sz = rest(pusher);
  if (sweep) {
    sx = wide;
    sy = floorY + 0.07 * heel;
    sz = m * mix(PUSH_PLANT, PUSH_END, u);
  } else if (lift) {
    sx = mix(wide, 0, e);
    sy = mix(floorY + 0.07, deckY, e) + 0.1 * Math.sin(Math.PI * u);
    sz = mix(m * PUSH_END, rest(pusher), e);
  } else if (step) {
    sx = mix(0, wide, e);
    sy = mix(deckY, floorY, e) + 0.05 * Math.sin(Math.PI * u);
    sz = mix(rest(pusher), m * PUSH_PLANT, e);
  }
  const drive = sweep ? Math.sin(Math.PI * u) : 0;
  // the body drops into the plant and the toe-off, and stands up to roll
  const dip = sweep ? 0.07 + 0.05 * Math.cos(2 * Math.PI * u) : lift ? mix(0.12, 0.02, e) : step ? mix(0.02, 0.12, e) : 0.02;
  // and the arms go against the leg: the pushing side's back as its foot reaches forward
  const reach = sweep ? mix(1, -1, u) : lift ? mix(-1, 0, e) : step ? e : 0;

  const roll = sk.trick ? Math.sign(sk.flip * st) : 0;
  const shoving = sk.trick && sk.shuv !== 0 ? 1 : 0;
  for (let i = 0; i < 2; i++) {
    const f = feet[i];
    if (i === pusher) {
      f[0] = mix(-st * SHOE, sx, k);
      f[1] = mix(deckY, sy, k);
      f[2] = mix(rest(i), sz, k);
      toes[i] = 0.75 * heel * k;
      hold[i] = 1 - k;
    } else {
      const z = mix(rest(i), m * (DECK_FRONT - 0.03), k);
      f[0] = -st * SHOE * (1 - k);
      f[1] = top + sole + z * Math.sin(pitch);
      f[2] = z;
      toes[i] = 0;
      hold[i] = 1;
    }
    if (flip < 1) {
      // clear of the board as it goes round (it's wider than it is thick),
      // and down onto it again: the back foot first, then the front
      const lead = i === front;
      const up = lead ? between(0, 0.15, 0.7, 0.98, flip) : between(0.02, 0.2, 0.62, 0.92, flip);
      f[1] = mix(f[1], top + sole + 0.05, up) + (lead ? 0.12 : 0.1) * up;
      if (lead && roll) {
        // flicked off the edge of the nose: the heel side for a kickflip, the toe side for a heelflip
        const kick = between(0, 0.22, 0.3, 0.75, flip);
        f[0] -= roll * st * 0.15 * kick;
        f[2] += 0.1 * kick;
        toes[i] += 0.45 * kick;
      } else if (!lead && shoving) {
        // scooped round behind you off the tail
        const scoop = between(0, 0.2, 0.3, 0.7, flip);
        f[0] -= st * 0.12 * scoop;
        f[2] -= 0.06 * scoop;
      }
      hold[i] = 1 - up;
    }
    // (the pop's off the back toe, the front foot rolled onto its side up the deck)
    if (i === back) toes[i] += 0.35 * wind * (1 - k);
  }
  // (slowing: the back foot off the side and along the ground)
  if (drag > 0.001) {
    const f = feet[back];
    f[0] = mix(f[0], st * 0.17, drag);
    f[1] = mix(f[1], floorY + 0.015, drag);
    f[2] = mix(f[2], -0.3, drag);
    hold[back] *= 1 - drag;
    toes[back] += 0.12 * drag;
  }
  // (a foot off the board, catching the balance)
  feet[front][1] += 0.09 * wob * Math.max(0, Math.sin(flail * 10));

  /* which way is up, to them: square to the board while a curve or a
     speed holds them to it, more and more the world's own up without; and
     over into a turn */
  const own = air ? 0.15 : 0.55 * (1 - 0.75 * feel.press);
  const [upX, upY, upZ] = feel.up;
  const lean = feel.lean * (1 - k * 0.5);
  const overX = Math.atan2(upX * own, 1 + (upY - 1) * own) + lean + 0.34 * sk.slide * (1 - air);
  const overZ = Math.atan2(upZ * own, 1 + (upY - 1) * own) - 0.12 * drag - 0.1 * manual + 0.1 * smooth(4, 11, feel.speed) * (1 - air) * (1 - k);

  /* the hips */
  const sunk =
    0.075 +
    0.05 * carve +
    0.035 * smooth(5, 11, feel.speed) +
    0.27 * crouch +
    0.05 * wob +
    0.12 * onRail +
    0.06 * manual +
    0.17 * slid +
    0.05 * drag +
    0.09 * feel.press +
    0.15 * feel.pump * smooth(0.45, 0.95, upY) +
    0.1 * sk.grindK -
    0.06 * rise;
  // (the stroke, the tuck and the crouch for the pop keep time exactly; the rest gives)
  const down = mix(sway(B.hips, sunk, 24, 0.72, dt, primed), dip, k) + 0.2 * wind + (0.27 + 0.08 * sk.grab) * sk.tuck + 0.12 * sk.grab;
  const hy = -down + deck.y * (1 - k) * 0.55;
  const tall = SKATE_HIPS - down;
  const hx = sway(B.hx, mix(Math.sin(overX) * tall * 0.75 - st * 0.03 * (crouch + wind), st * 0.035, k) + 0.06 * wob * Math.sin(flail * 12), 20, 0.9, dt, primed);
  const hz = sway(B.hz, mix(Math.sin(overZ) * tall * 0.75 - 0.05 * wind - 0.05 * drag, m * 0.1, k) + 0.05 * wob * Math.sin(flail * 9), 20, 0.9, dt, primed);

  // into the rider's own space: turned by the stance
  const bx = hx * cos - hz * sin;
  const bz = hx * sin + hz * cos;
  rig.body.position.set(bx, hy, bz);
  rig.pelvis.rotation.set(0, 0, 0);
  backQ.setFromAxisAngle(UP, -yaw);
  for (let i = 0; i < 2; i++) {
    const [fx, fy, fz] = feet[i];
    const joint = rig.hip[i].position;
    // the shoe: flat on the deck however that's pitched, toes a little
    // toward the nose (the front one more); level and easy, off it
    const out = (i === front ? -0.38 : -0.08) * st * (1 - k) - (i === pusher ? 0 : 0.2 * st * k);
    tipQ.setFromEuler(euler.set(-pitch * hold[i], 0, 0));
    footQ
      .copy(backQ)
      .multiply(tipQ)
      .multiply(turnQ.setFromAxisAngle(UP, yaw + out))
      .multiply(tipQ.setFromEuler(euler.set(toes[i] + (1 - hold[i]) * 0.12 * (flip < 1 ? 1 : 0), 0, 0)));
    reachLeg(rig, i, fx * cos - fz * sin - bx - joint.x, fy - hy - joint.y, fx * sin + fz * cos - bz - joint.z, footQ);
  }

  /* the trunk: bent over whatever the knees are doing, half turned to where
     they're going (square to the board off the ground), and leaning as the
     hips lean. In the rider's own space the board's left is their front
     (or their back, riding switch) and its nose to one side. */
  const look = -yaw + sk.back * st * Math.PI;
  const bendTo =
    mix(0.17 + 0.05 * carve + 0.12 * smooth(5, 11, feel.speed), 0.24 + 0.24 * drive, k) + 0.3 * wind + 0.3 * sk.tuck + 0.38 * crouch - 0.12 * rise + 0.2 * onRail + 0.22 * slid + 0.1 * feel.press + 0.28 * sk.grab + 0.18 * feel.pump * smooth(0.45, 0.95, upY) + st * overX * 0.55 + wob * (0.3 * Math.sin(flail * 9) - 0.18);
  const tiltTo = st * overZ * 0.55 * (1 - k) + 0.26 * wob * Math.sin(flail * 11) + 0.06 * (manual + onRail) * Math.sin(B.time * 5.3);
  // (wound up against the way they'll spin, and through it)
  const twistTo = look * mix(mix(0.36, 0.16, Math.max(float, onRail)), 0.26, k) + 0.25 * clamp(feel.steer, -1, 1) * (air ? 1 : 0.4) * (1 - k);
  const bend = sway(B.bend, bendTo, 19, 0.75, dt, primed);
  const tilt = sway(B.tilt, tiltTo, 15, 0.7, dt, primed);
  const twist = sway(B.twist, twistTo, 13, 0.8, dt, primed);
  rig.spine.rotation.set(bend, twist, tilt);
  // (eyes up, on where they're going)
  rig.neck.rotation.set(mix(-0.75 * bend + 0.02, -0.22, k) - 0.05 * crouch + 0.14 * wind, clamp(look * 0.94 - twist, -1.15, 1.15), -tilt * 0.6);

  /* the arms: loose and a little out, rolling; down behind the pop and
     thrown up with it; out for balance in the air, on an edge and on two
     wheels; and pushing, against the leg */
  const beat = B.time;
  const speedy = smooth(3, 10, feel.speed);
  for (let i = 0; i < 2; i++) {
    const lead = i === front;
    const side = i === 0 ? 1 : -1;
    let x = lead ? -0.08 : 0.14;
    let z = lead ? 0.36 : 0.3;
    let bent = lead ? -0.42 : -0.55;
    const to = (tx: number, tz: number, tb: number, w: number) => {
      x += (tx - x) * w;
      z += (tz - z) * w;
      bent += (tb - bent) * w;
    };
    z += 0.05 * Math.sin(beat * 1.7 + (lead ? 0 : 1.9)) + 0.16 * speedy + 0.4 * carve;
    x += 0.04 * Math.sin(beat * 1.3 + (lead ? 0.8 : 0)) - 0.12 * carve;
    to(lead ? 0.12 : 0.45, 0.22, -0.6, wind);
    to(lead ? -0.75 : -0.3, lead ? 0.75 : 0.95, lead ? -0.75 : -0.95, rise);
    to(lead ? -0.35 : 0.05, lead ? 0.95 : 1.1, -0.7, float * (1 - 0.8 * rise));
    to(lead ? -0.55 : -0.2, 0.85, -0.6, Math.min(1, crouch * 1.4));
    const wave = Math.sin(beat * 4.7 + (lead ? 0 : 1.2));
    to(-0.12 + 0.1 * wave, (lead ? 1.05 : 1.2) + 0.12 * wave * side, -0.45, Math.max(onRail, manual * 0.95, sk.grindK * 0.8));
    to(lead ? -0.95 : 0.3, lead ? 0.55 : 0.95, lead ? -0.5 : -0.3, slid);
    to(lead ? -0.2 : 0.3, lead ? 1.45 : 0.3, lead ? -0.35 : -0.1, sk.grab);
    const swing = (i === pusher ? 1 : -1) * 0.75 * reach;
    to(0.05 + swing, 0.2, -0.55 - 0.25 * Math.max(0, -swing), k);
    if (wob > 0) to(x + 1.5 * Math.sin(flail * 14 + i * 2.2), z + 0.9, -0.25, wob);
    const s = lead ? 0 : 3;
    // (the lead arm's a touch quicker than the other)
    const w = lead ? 17 : 14.5;
    rig.shoulder[i].rotation.set(sway(B.arms[s], x, w, 0.62, dt, primed), 0, side * clamp(sway(B.arms[s + 1], z, w, 0.62, dt, primed), 0.08, 1.6));
    rig.elbow[i].rotation.x = Math.min(-0.05, sway(B.arms[s + 2], bent, w, 0.7, dt, primed));
  }
  B.primed = true;
}

/** Where the hand goes on the board in a grab, in the board's space: the
    toe side, between the feet */
export function grabPoint(sk: SkateState, seatY: number, out: THREE.Vector3): THREE.Vector3 {
  const d = deckPose(sk, deckAt);
  return out.copy(point.set(sk.stance * 0.12, seatY - SKATE_HIPS + d.y + 0.01, -0.02));
}

/* --- From the ride's own state ------------------------------------------------------------ */

const fwd = new THREE.Vector3();
const upward = new THREE.Vector3();
const leftward = new THREE.Vector3();
const basis = new THREE.Matrix4();
/** How much of a lean into a turn the board takes, on its trucks: the rest
    is the body's */
const DECK_LEAN = 0.35;

/** The way the whole board's turned, into `q`: on the ground as any ride
    is; in the skate park, by the way it points and its deck faces there */
export function deckTurn(r: RideState, q: THREE.Quaternion) {
  const b = r.skate.board;
  if (b) {
    fwd.set(b.f[0] * PARK.ux - b.f[2] * PARK.uz, b.f[1], b.f[0] * PARK.uz + b.f[2] * PARK.ux);
    upward.set(b.up[0] * PARK.ux - b.up[2] * PARK.uz, b.up[1], b.up[0] * PARK.uz + b.up[2] * PARK.ux);
    leftward.crossVectors(upward, fwd).normalize();
    fwd.crossVectors(leftward, upward);
    q.setFromRotationMatrix(basis.makeBasis(leftward, upward, fwd));
    q.multiply(turnQ.setFromEuler(euler.set(0, r.slide + r.skate.spin * (b.lip ? 0 : 1), -b.lean * DECK_LEAN)));
  } else q.setFromEuler(euler.set(-r.pitch, r.heading + r.slide + Math.PI + r.skate.spin, -r.lean * DECK_LEAN, 'YXZ'));
  euler.order = 'XYZ';
}

const feelIs = { steer: 0, speed: 0, lean: 0, up: [0, 1, 0] as [number, number, number], press: 0, pump: 0 };
/** What the ride's doing under its skater, now */
export function feelOf(r: RideState): SkateFeel {
  const b = r.skate.board;
  deckTurn(r, footQ);
  upward.set(0, 1, 0).applyQuaternion(footQ.invert());
  feelIs.up[0] = upward.x;
  feelIs.up[1] = upward.y;
  feelIs.up[2] = upward.z;
  feelIs.steer = r.steer;
  feelIs.speed = Math.abs(r.speed);
  feelIs.lean = (b ? b.lean : r.lean) * (1 - DECK_LEAN);
  feelIs.press = b?.press ?? 0;
  feelIs.pump = b && b.mode === 'roll' ? b.pump : 0;
  return feelIs;
}

/** A rider's eyes, `high` over the board, from where it is: out from the
    ramp it's on, and part of the way back to upright */
export function headOver(r: RideState, high: number): THREE.Vector3 {
  deckTurn(r, footQ);
  upward.set(0, 1, 0).applyQuaternion(footQ);
  upward.y += 0.6;
  return upward.normalize().multiplyScalar(high);
}
