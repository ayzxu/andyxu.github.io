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
import { BIGS, GRABS, curled, offIt, type GrabKind } from './skateAir';
import { SKATE_HIPS } from './vehicle';
import { PARK } from './skatepark';
import type { RideState } from './drive';

/** What the ride's doing under them: the steering (left +), its speed, its
    lean into a turn (radians, left in the board's space, and along it if
    it's been spun away from the way it's going), the world's up in that,
    how hard a curve presses them down (0…1) and how hard they're pumping */
export type SkateFeel = { steer: number; speed: number; lean: number; along: number; up: readonly [number, number, number]; press: number; pump: number };
export const LEVEL: SkateFeel = { steer: 0, speed: 0, lean: 0, along: 0, up: [0, 1, 0], press: 0, pump: 0 };

/** Where the board is, against where it rests: to its left, up, ahead, and turned */
export type DeckPose = { x: number; y: number; z: number; pitch: number; yaw: number; roll: number };
export const newDeck = (): DeckPose => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 });

/** From the middle of the deck to its trucks, metres */
const TRUCK = 0.21;
/** Where a skater's feet go on the deck, metres ahead of its middle (over
    the trucks); crouched for a pop, the back one's on the tail and the
    front one halfway back, ready to drag up it */
const DECK_FRONT = 0.2;
const DECK_BACK = -0.21;
const POP_FRONT = 0.09;
const POP_BACK = -0.31;
/** How far the hips are below SKATE_HIPS stood easy on it: less than
    nothing, so the knees are a third of a right angle off straight. (They
    were at a right angle, near enough: sat in a chair that wasn't there.) */
const EASY = -0.07;
/** …and at the lowest: thighs level */
const LOWEST = 0.45;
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
const wound = (sk: SkateState) => (sk.wind > 0 ? smooth(0, 0.8, 1 - sk.wind / WIND_UP) : sk.popped ? 1 - smooth(0, 0.11, sk.airT) : 0);

/** How far through the flip going on, 0…1 (1: there's none) */
const through = (sk: SkateState) => (sk.trick ? Math.min(1, sk.trick.t / TRICKS[sk.trick.kind].T) : 1);

/** The board under them: `out`, against where it stands at rest */
export function deckPose(sk: SkateState, out: DeckPose): DeckPose {
  const wob = stumbling(sk);
  const p = popPitch(sk);
  out.x = out.z = 0;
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
  // held: brought up to the hand, and tipped toward it
  const st = sk.stance;
  const g = sk.grab;
  if (g > 0.001) {
    const kind = sk.air.grab;
    if (kind === 'nose') out.pitch += 0.42 * g;
    else if (kind === 'tail') out.pitch -= 0.4 * g;
    else if (kind === 'indy') out.roll += 0.3 * st * g;
    else if (kind === 'stale') out.roll -= 0.24 * st * g;
    else {
      // (a method: pulled up behind you, its underside showing)
      out.x -= 0.41 * st * g;
      out.roll -= 1.02 * st * g;
    }
    out.y += (kind === 'method' ? 0.46 : 0.05) * g;
  }
  // and off your feet, in a hand or two
  const off = offIt(sk.air);
  if (off > 0.001) {
    const big = sk.air.big;
    if (big === 'christ') {
      // out at the end of the back arm, hung nose down, its underside behind you
      // (it swings out to the side first, then up: not through your legs)
      out.x += st * 0.84 * (1 - (1 - off) ** 2);
      out.y += (SKATE_HIPS + 0.5) * off * off;
      out.pitch -= 1.5 * off;
    } else if (big === 'superman') {
      // across in front of you, a hand to each end
      out.y += (SKATE_HIPS + 0.16) * off;
      out.z += 0.98 * off * (2 - off);
      out.yaw += st * (Math.PI / 2) * off;
      out.pitch += 0.3 * off;
    } else if (big === 'airwalk') {
      // up in front by the nose, clear of the feet
      out.x += st * 0.24 * off;
      out.y += 0.66 * off;
      out.z += 0.14 * off;
      out.pitch += 0.75 * off;
      out.roll += 0.5 * st * off;
    } else {
      // stood on its tail, the nose up in both hands
      out.x += st * 0.1 * off;
      out.y += 0.34 * off;
      out.z += 0.06 * off;
      out.pitch += 0.95 * off;
    }
  }
  return out;
}

const deckQ = new THREE.Quaternion();
/** A point on the board (from the middle of the top of it: to its left, up,
    ahead), as `d` has it, in the board's space from the seat */
function onDeck(d: DeckPose, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  deckQ.setFromEuler(euler.set(-d.pitch, d.yaw, d.roll));
  return out.set(x, y, z).applyQuaternion(deckQ).add(shifted.set(d.x, d.y - SKATE_HIPS, d.z));
}

/* --- What each figure remembers from frame to frame ------------------------------------ */

/** A spring: where it is and how fast it's going */
type Sway = [number, number];
type Body = {
  primed: boolean;
  /** which foot was forward: it changes over as they come down turned round */
  stance: number;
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
const newBody = (): Body => ({ primed: false, stance: 1, time: 0, hips: [0, 0], hx: [0, 0], hz: [0, 0], bend: [0, 0], twist: [0, 0], tilt: [0, 0], arms: Array.from({ length: 6 }, () => [0, 0] as Sway) });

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
const deckAt: DeckPose = newDeck();
const shifted = new THREE.Vector3();
const kneeAt = new THREE.Vector3();
const along = new THREE.Vector3();
const bulge = new THREE.Vector3();
const side3 = new THREE.Vector3();
const turnM = new THREE.Matrix4();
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
    space, the shoe the way `foot` has it, and the knee toward `out` radians
    round from straight ahead (+: to the left). Out of reach, it's straight
    at it. */
function reachLeg(rig: Rig, i: number, x: number, y: number, z: number, foot: THREE.Quaternion, out: number) {
  const thigh = -rig.knee[i].position.y;
  const shin = -rig.ankle[i].position.y;
  along.set(x, y, z);
  const L = clamp(along.length() || 1e-3, 0.2, thigh + shin - 0.004);
  along.normalize();
  // the knee: along the line from hip to ankle, and out from it that way
  const a = (thigh * thigh + L * L - shin * shin) / (2 * L);
  const h = Math.sqrt(Math.max(0, thigh * thigh - a * a));
  bulge.set(Math.sin(out), 0, Math.cos(out));
  bulge.addScaledVector(along, -bulge.dot(along)).normalize();
  kneeAt.copy(along).multiplyScalar(a).addScaledVector(bulge, h);
  // the thigh hangs down its own −y, and the shin folds back behind it
  const up = kneeAt.multiplyScalar(-1 / thigh);
  side3.crossVectors(up, bulge).normalize();
  bulge.crossVectors(side3, up);
  const bend = Math.PI - Math.acos(clamp((thigh * thigh + shin * shin - L * L) / (2 * thigh * shin), -1, 1));
  legQ.setFromRotationMatrix(turnM.makeBasis(side3, up, bulge));
  rig.hip[i].quaternion.copy(legQ);
  rig.knee[i].rotation.x = bend;
  legQ.multiply(turnQ.setFromEuler(euler.set(bend, 0, 0)));
  rig.ankle[i].quaternion.copy(legQ.invert().multiply(foot));
}

/** …or, by `w`, just so: swung, spread and bent, off the board */
function hangLeg(rig: Rig, i: number, swing: number, spread: number, bend: number, toe: number, w: number) {
  rig.hip[i].quaternion.slerp(legQ.setFromEuler(euler.set(swing, 0, spread)), w);
  rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, bend, w);
  rig.ankle[i].quaternion.slerp(footQ.setFromEuler(euler.set(toe, 0, 0)), w);
}

/** Back to feet that only bend one way, for every other pose (they each set
    just that). The scene says when they're off the board. */
export function offBoard(rig: Rig) {
  const b = bodies.get(rig);
  if (!b?.primed) return;
  b.primed = false;
  for (const a of rig.ankle) a.rotation.set(a.rotation.x, 0, 0);
  for (const h of rig.hip) h.rotation.y = 0;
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
  if (B.stance !== sk.stance) {
    // down the other way round: they haven't moved, but the board's space is
    // turned about under them, and the arm that was in front is behind
    B.stance = sk.stance;
    for (const s of [B.hx, B.hz]) {
      s[0] *= -1;
      s[1] *= -1;
    }
    for (let i = 0; i < 3; i++) [B.arms[i], B.arms[i + 3]] = [B.arms[i + 3], B.arms[i]];
  }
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
  /** (how much of its height is only for a hand to have it: the feet have that from onDeck) */
  const held = sk.grab > 0.001 || sk.air.bigK > 0.001 ? deck.y - SKATE_TUCK * sk.tuck : 0;
  const top = -SKATE_HIPS + deck.y - held;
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
  /** off the board, and curled up going over */
  const off = offIt(sk.air);
  const big = sk.air.big;
  const curl = curled(sk.air);
  const grab = sk.grab;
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
  const dip = sweep ? 0.07 + 0.05 * Math.cos(2 * Math.PI * u) : lift ? mix(0.12, EASY, e) : step ? mix(EASY, 0.12, e) : EASY;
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

  /* held by a hand, the feet stay on it whichever way it's tipped; and for a
     rocket air they're both down on the tail */
  const stay = Math.max(grab, big === 'rocket' ? off : 0) * (flip < 1 ? 0 : 1);
  if (stay > 0.001) {
    for (let i = 0; i < 2; i++) {
      const z = big === 'rocket' && off > 0 ? mix(rest(i), i === front ? -0.13 : -0.3, off) : rest(i);
      onDeck(deck, -st * SHOE, sole, z, point);
      feet[i][0] = mix(feet[i][0], point.x, stay);
      feet[i][1] = mix(feet[i][1], point.y, stay);
      feet[i][2] = mix(feet[i][2], point.z, stay);
    }
  }

  /* which way is up, to them: square to the board while a curve or a
     speed holds them to it, more and more the world's own up without; and
     over into a turn */
  const own = air ? 0.15 : 0.55 * (1 - 0.75 * feel.press);
  const [upX, upY, upZ] = feel.up;
  const lean = feel.lean * (1 - k * 0.5);
  const overX = Math.atan2(upX * own, 1 + (upY - 1) * own) + lean + 0.34 * sk.slide * (1 - air);
  const overZ = Math.atan2(upZ * own, 1 + (upY - 1) * own) + feel.along * (1 - k * 0.5) - 0.12 * drag - 0.1 * manual + 0.1 * smooth(4, 11, feel.speed) * (1 - air) * (1 - k);

  /* the hips */
  // (EASY's stood up on legs that are only just bent: everything else is asked for)
  const sunk =
    EASY +
    0.09 * carve +
    0.06 * smooth(5, 11, feel.speed) +
    0.38 * crouch +
    0.12 * wob +
    0.24 * onRail +
    0.14 * manual +
    0.3 * slid +
    0.1 * drag +
    0.17 * feel.press +
    0.22 * feel.pump * smooth(0.45, 0.95, upY) +
    0.2 * sk.grindK;
  // (the stroke, the tuck and the crouch for the pop keep time exactly; the
  // rest gives; and however low it's asked to go, knees only fold so far)
  const tucked = (0.36 + 0.1 * sk.grab) * sk.tuck + 0.1 * sk.grab + 0.1 * curl;
  // (for a method they're stood straight up over their knees, and the board's brought to them)
  const arched = sk.air.grab === 'method' ? grab : 0;
  const down = (1 - 0.85 * arched) * Math.min(LOWEST, mix(sway(B.hips, sunk, 24, 0.72, dt, primed), dip, k) + 0.31 * wind + tucked);
  const hy = mix(-down + (deck.y - held) * (1 - k) * 0.55, big === 'rocket' ? -0.16 : 0.05, off);
  const tall = SKATE_HIPS - down;
  const hx = sway(B.hx, mix(Math.sin(overX) * tall * 0.75 - st * 0.03 * (crouch + wind), st * 0.035, k) + 0.06 * wob * Math.sin(flail * 12), 20, 0.9, dt, primed);
  const hz = sway(B.hz, mix(Math.sin(overZ) * tall * 0.75 - 0.05 * wind - 0.05 * drag, m * 0.1, k) + 0.05 * wob * Math.sin(flail * 9), 20, 0.9, dt, primed);

  // into the rider's own space: turned by the stance
  const bx = (hx * cos - hz * sin) * (1 - off);
  // (a method's arched, hips forward of the board)
  const bz = (hx * sin + hz * cos) * (1 - off) + 0.05 * arched;
  rig.body.position.set(bx, hy, bz);
  const lying = big === 'superman' ? 1.28 * off : 0;
  rig.pelvis.rotation.set(0, 0, 0);
  backQ.setFromAxisAngle(UP, -yaw);
  for (let i = 0; i < 2; i++) {
    const [fx, fy, fz] = feet[i];
    const joint = rig.hip[i].position;
    // the shoe: flat on the deck however that's pitched, toes a little
    // toward the nose (the front one more); level and easy, off it
    const out = (i === front ? -0.38 : -0.08) * st * (1 - k) - (i === pusher ? 0 : 0.2 * st * k);
    tipQ.setFromEuler(euler.set(-pitch * hold[i], 0, deck.roll * stay));
    footQ
      .copy(backQ)
      .multiply(tipQ)
      .multiply(turnQ.setFromAxisAngle(UP, yaw + out))
      .multiply(tipQ.setFromEuler(euler.set(toes[i] + (1 - hold[i]) * 0.12 * (flip < 1 ? 1 : 0), 0, 0)));
    reachLeg(rig, i, fx * cos - fz * sin - bx - joint.x, fy - hy - joint.y, fx * sin + fz * cos - bz - joint.z, footQ, (out + st * 0.05) * 0.7 * (1 - k) * (1 - arched) + (i === 0 ? 1 : -1) * (0.1 + 0.22 * Math.max(sk.tuck, wind, slid)) * (1 - k) * (1 - 1.4 * arched));
    // off it: hung straight down, feet together; stretched out behind; or walking on nothing
    if (off > 0.001 && big !== 'rocket') {
      const s = i === 0 ? 1 : -1;
      if (big === 'christ') hangLeg(rig, i, 0.05, -s * 0.045, 0.1, 0.8, off);
      else if (big === 'superman') hangLeg(rig, i, 0.12 + s * 0.05, s * 0.05, 0.12, 0.9, off);
      else {
        const stride = (i === front ? -1 : 1) * Math.cos(sk.air.bigT * 11);
        hangLeg(rig, i, -0.12 + 0.72 * stride, s * 0.08, 0.35 + 0.3 * Math.max(0, stride), 0.35, off);
      }
    }
  }
  rig.pelvis.rotation.x = lying;

  /* the trunk: bent over whatever the knees are doing, half turned to where
     they're going (square to the board off the ground), and leaning as the
     hips lean. In the rider's own space the board's left is their front
     (or their back, riding switch) and its nose to one side. */
  const look = -yaw + sk.back * st * Math.PI;
  const bendTo =
    mix(0.17 + 0.05 * carve + 0.12 * smooth(5, 11, feel.speed), 0.24 + 0.24 * drive, k) + 0.3 * wind + 0.3 * sk.tuck + 0.38 * crouch - 0.12 * rise + 0.2 * onRail + 0.22 * slid + 0.1 * feel.press + 0.5 * curl + 0.18 * feel.pump * smooth(0.45, 0.95, upY) + st * overX * 0.55 + wob * (0.3 * Math.sin(flail * 9) - 0.18);
  const tiltTo = st * overZ * 0.55 * (1 - k) + 0.26 * wob * Math.sin(flail * 11) + 0.06 * (manual + onRail) * Math.sin(B.time * 5.3);
  // (wound up against the way they'll spin, and through it)
  const twistTo = look * mix(mix(0.36, 0.16, Math.max(float, onRail)), 0.26, k) + 0.25 * clamp(feel.steer, -1, 1) * (air ? 1 : 0.4) * (1 - k);
  // (reaching for the board, the shoulder on that side goes down to it; and it's quicker about it)
  const [stoop, turnTo, dip3] = GRAB_REACH[sk.air.grab];
  const hold2 = Math.max(grab, off);
  const bend = sway(B.bend, mix(mix(bendTo, stoop + 0.2 * curl, grab), big === 'christ' ? -0.14 : big === 'superman' ? 1.2 : big === 'rocket' ? 0.95 : 0.12, off), 19 + 16 * hold2, 0.8, dt, primed);
  const tilt = sway(B.tilt, mix(mix(tiltTo, st * dip3, grab), big === 'airwalk' ? st * 0.2 : 0, off), 15 + 20 * hold2, 0.8, dt, primed);
  const twist = sway(B.twist, mix(twistTo, st * turnTo, grab) * (1 - off), 13 + 20 * hold2, 0.85, dt, primed);
  rig.spine.rotation.set(bend, twist, tilt);
  // (eyes up, on where they're going)
  // (going over backwards, the head goes first; forwards, the chin's tucked in)
  rig.neck.rotation.set(clamp(mix(-0.75 * bend + 0.02, -0.22, k) - 0.05 * crouch + 0.14 * wind - (sk.air.goal > 0 ? 0.45 : -0.35) * curl, -1.05, 0.6), clamp(look * 0.94 - twist, -1.15, 1.15), -tilt * 0.6);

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
    // (the arm that isn't holding on is thrown up and out)
    const holds = GRABS[sk.air.grab].lead === lead;
    to(holds ? 0.3 : -0.2, holds ? 0.3 : 1.45, holds ? -0.1 : -0.35, grab);
    to(-0.95, 0.3, -1.5, curl * (1 - grab));
    if (big === 'christ') to(0, 1.5, -0.04, off);
    else if (big === 'superman') to(-2.9, 0.16, -0.12, off);
    else if (big === 'airwalk') to(lead ? -0.6 : 0.5, lead ? 0.5 : 1.25, -0.3, off);
    else to(-1.1, 0.25, -0.4, off);
    const swing = (i === pusher ? 1 : -1) * 0.75 * reach;
    to(0.05 + swing, 0.2, -0.55 - 0.25 * Math.max(0, -swing), k);
    if (wob > 0) to(x + 1.5 * Math.sin(flail * 14 + i * 2.2), z + 0.9, -0.25, wob);
    const s = lead ? 0 : 3;
    // (the lead arm's a touch quicker than the other)
    const w = lead ? 17 : 14.5;
    rig.shoulder[i].rotation.set(sway(B.arms[s], x, w, 0.62, dt, primed), 0, side * clamp(sway(B.arms[s + 1], z, w, 0.62, dt, primed), 0.08, 1.6));
    rig.elbow[i].rotation.z = 0;
    rig.elbow[i].rotation.x = Math.min(-0.05 + 0.03 * off, sway(B.arms[s + 2], bent, w, 0.7, dt, primed));
  }
  B.primed = true;
}

/** Where hand `i` (0 the left) is on the board, in the board's space from
    the ground under it, into `out`: and how much it's there, 0…1 */
export function handOn(sk: SkateState, seatY: number, i: number, out: THREE.Vector3): number {
  const st = sk.stance;
  const lead = i === (st > 0 ? 1 : 0);
  const off = offIt(sk.air);
  const big = sk.air.big;
  let w = 0;
  if (off > 0.001) {
    if (lead ? big === 'christ' : big === 'airwalk') return 0;
    w = off;
    if (big === 'christ') point.set(-st * 0.1, 0, 0.07);
    else if (big === 'superman') point.set(st * 0.1, 0, (i === 0 ? 1 : -1) * st * 0.2);
    else if (big === 'airwalk') point.set(-st * 0.04, 0.01, 0.35);
    else point.set((lead ? -1 : 1) * st * 0.05, 0.02, 0.37);
  } else {
    if (sk.grab < 0.01 || GRABS[sk.air.grab].lead !== lead) return 0;
    w = sk.grab;
    const [x, z] = GRAB_AT[sk.air.grab];
    point.set(x * st, 0.01, z);
  }
  onDeck(deckPose(sk, deckAt), point.x, point.y, point.z, out);
  out.y += seatY;
  return w;
}
/** Where a hand takes hold of it: toward the toe side (+), and the nose */
const GRAB_AT: Record<GrabKind, [number, number]> = { indy: [0.105, -0.06], nose: [0.02, 0.37], tail: [0.02, -0.37], method: [-0.105, 0.13], stale: [-0.105, -0.1] };
/** What the trunk does to get it there: bent over, turned, and tipped to
    one side (for a rider with their left foot back) */
const GRAB_REACH: Record<GrabKind, [number, number, number]> = { indy: [0.84, -0.5, -0.5], nose: [0.8, 0.2, 0.3], tail: [0.8, -0.2, -0.2], method: [-0.52, -0.45, 0.26], stale: [0.98, -0.6, -0.6] };

/* --- From the ride's own state ------------------------------------------------------------ */

const fwd = new THREE.Vector3();
const upward = new THREE.Vector3();
const leftward = new THREE.Vector3();
const basis = new THREE.Matrix4();
/** How much of a lean into a turn the board takes, on its trucks: the rest
    is the body's */
const DECK_LEAN = 0.35;

/** How far round the board's been spun (off a ramp parkBoard.ts turns it itself) */
export const spunBy = (r: RideState) => (r.skate.board?.lip ? 0 : r.skate.spin);

/** The way the whole board's turned, into `q`: on the ground as any ride
    is; in the skate park, by the way it points and its deck faces there */
export function deckTurn(r: RideState, q: THREE.Quaternion) {
  travelTurn(r, q);
  // (spun inside of that, not before it: the lean's to the inside of the way
  // they're going, whichever way round the board is when it comes down)
  const spun = spunBy(r);
  if (spun) q.multiply(turnQ.setFromAxisAngle(UP, spun));
}

/** …and as it'd be if it weren't spun: the way it's going */
export function travelTurn(r: RideState, q: THREE.Quaternion) {
  const b = r.skate.board;
  if (b) {
    fwd.set(b.f[0] * PARK.ux - b.f[2] * PARK.uz, b.f[1], b.f[0] * PARK.uz + b.f[2] * PARK.ux);
    upward.set(b.up[0] * PARK.ux - b.up[2] * PARK.uz, b.up[1], b.up[0] * PARK.uz + b.up[2] * PARK.ux);
    leftward.crossVectors(upward, fwd).normalize();
    fwd.crossVectors(leftward, upward);
    q.setFromRotationMatrix(basis.makeBasis(leftward, upward, fwd));
    q.multiply(turnQ.setFromEuler(euler.set(0, r.slide, -b.lean * DECK_LEAN)));
  } else q.setFromEuler(euler.set(-r.pitch, r.heading + r.slide + Math.PI, -r.lean * DECK_LEAN, 'YXZ'));
  euler.order = 'XYZ';
}

const X = new THREE.Vector3(1, 0, 0);
const arc = new THREE.Quaternion();
const none = new THREE.Quaternion();
const pivot = new THREE.Vector3();
/** How far over the board you turn about, going right over: your middle */
const MIDDLE = 0.86;
/** The way the board and whoever's on it are turned, all told, into `q`:
    as deckTurn has it, brought upright for a Christ air whatever it was up
    against, and over, for a flip. And what that moves it by, into `shift`
    (a flip goes round their middle, not the board's). */
export function bodyTurn(r: RideState, q: THREE.Quaternion, shift: THREE.Vector3) {
  deckTurn(r, q);
  shift.set(0, 0, 0);
  const a = r.skate.air;
  const upright = offIt(a) * BIGS[a.big].upright;
  if (upright > 0.001) {
    upward.set(0, 1, 0).applyQuaternion(q);
    q.premultiply(arc.setFromUnitVectors(upward, UP).slerp(none, 1 - upright));
  }
  if (a.over) {
    shift.set(0, MIDDLE, 0).applyQuaternion(q);
    q.multiply(arc.setFromAxisAngle(X, -a.over));
    shift.sub(pivot.set(0, MIDDLE, 0).applyQuaternion(q));
  }
}

const feelIs = { steer: 0, speed: 0, lean: 0, along: 0, up: [0, 1, 0] as [number, number, number], press: 0, pump: 0 };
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
  // (in the board's own space, which may be spun away from the way it's going)
  const lean = (b ? b.lean : r.lean) * (1 - DECK_LEAN);
  const spun = spunBy(r);
  feelIs.lean = lean * Math.cos(spun);
  feelIs.along = lean * Math.sin(spun);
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
