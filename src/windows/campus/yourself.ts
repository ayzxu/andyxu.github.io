/* yourself — you, as you've just been drawn, read into a pose (pose.ts) to
   send to everybody else: the joints of your rig, whatever's posed them;
   what you're riding, just as it was put; the ball you're playing with.

   Whoever draws you leaves word here of what with: Runner (CampusScene.tsx)
   the rig, Ride.tsx and TakenCar.tsx the ride, Snowballs.tsx what you've
   thrown. */

import * as THREE from 'three';
import type { Ball, BallKind } from './ballPhysics';
import { FITS, type Closet, type Fit } from './closet';
import { jack } from './carjack';
import { yourBall } from './contact';
import { hoopsInside, match } from './hoopsGame';
import { kick } from './kicking';
import { penaltyNow, penalty } from './penalty';
import { CAR, copyPose, HAS, newPose, RIDE, type Pose } from './pose';
import type { PlayerState, Rig } from './runner';
import { spike, spikeTesting } from './spikeballGame';
import { tennis, tennisInside } from './tennisGame';
import { P } from './topple';
import { LANE_PATH, laneAt, topple, type Frame } from './toppleGame';
import { PAINTS, type Body, type Garage, type Paint, type VehicleRig, type Wheels } from './vehicle';
import { volley, volleyInside } from './volleyGame';
import { groundAt } from './world';

export const yourself = {
  rig: null as Rig | null,
  /** what you're on: your ride, or a sports car you've taken (an ordinary car has no rig: carjack.ts has it) */
  ride: null as VehicleRig | null,
  /** your last snowball: which, from where and how fast, and how long ago it left your hand (s) */
  /** you've been put somewhere else since anyone was last told where you are */
  jumped: false,
  threw: { n: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ago: Infinity },
};

/** The garage's bodies, by number (they travel as numbers: only ever add to the end); and the sorts of ball */
export const BODIES: readonly Body[] = ['sport', 'scooter', 'kart', 'skate', 'buggy', 'bessemer', 'tanuki', 'razorbill', 'peregrine', 'jetski', 'foil', 'surf', 'canoe'];
export const BALLS: readonly BallKind[] = ['basket', 'soccer', 'tennis', 'volley', 'spike'];
const FIT_LIST = Object.keys(FITS) as Fit[];
const WHEEL_LIST: readonly Wheels[] = ['standard', 'slick', 'monster', 'neon'];
const PAINT_LIST = Object.keys(PAINTS) as Paint[];

/** What you're wearing, and what your ride's got on it, as numbers (onlineProtocol.ts, cleanWear) */
export function wearOf(c: Closet, g: Garage): number[] {
  const hex = (v: string) => parseInt(v.slice(1), 16) || 0;
  return [FIT_LIST.indexOf(c.fit), hex(c.skin), hex(c.hairColour), hex(c.top), hex(c.bottom), WHEEL_LIST.indexOf(g.wheels), PAINT_LIST.indexOf(g.paint)];
}
/** and back */
export const readWear = (w: readonly number[]) => ({
  fit: FIT_LIST[w[0]] ?? FIT_LIST[0],
  skin: w[1],
  hair: w[2],
  top: w[3],
  bottom: w[4],
  wheels: WHEEL_LIST[w[5]] ?? 'standard',
  paint: PAINT_LIST[w[6]] ?? 'cmu',
});

/** The rig's joints, in the order pose.ts packs them */
export const jointsOf = (r: Rig): THREE.Object3D[] => [r.body, r.pelvis, r.spine, r.neck, r.hip[0], r.hip[1], r.knee[0], r.knee[1], r.ankle[0], r.ankle[1], r.shoulder[0], r.shoulder[1], r.elbow[0], r.elbow[1]];

/** (a game with other people in it has the one ball, however many of you have it on your screens: it's shown by whoever's running it) */
const toShow = (n: { runs: boolean } | null) => !n || n.runs;
/** The ball in play, if you're playing: the game's, or the one in your hands */
function ballOf(): Ball | null {
  if (match.on) return toShow(hoopsInside.net()) ? match.ball : null;
  if (tennis.on) return toShow(tennisInside.net()) ? tennis.ball : null;
  if (volley.on) return toShow(volleyInside.net()) ? volley.ball : null;
  if (spike.on) return toShow(spikeTesting.net()) ? spike.ball : null;
  if (penalty.on) return penaltyNow().real;
  return yourBall.ball;
}

const put = (q: THREE.Quaternion, out: Float32Array, i: number) => {
  out[i] = q.x;
  out[i + 1] = q.y;
  out[i + 2] = q.z;
  out[i + 3] = q.w;
};
/** where you were, and when */
const was = { x: 0, y: 0, z: 0, at: -Infinity };
const carQ = new THREE.Quaternion();
const carE = new THREE.Euler(0, 0, 0, 'YXZ');

/** You, now (`now`, s), into `out`; false if you've not been drawn yet */
export function readYou(s: PlayerState, now: number, out: Pose): boolean {
  const rig = yourself.rig;
  if (!rig) return false;
  if (topple.on) poseSprinter(rig);
  out.at = now;
  let flags = 0;
  const { root } = rig;
  out.x = root.position.x;
  out.y = root.position.y;
  out.z = root.position.z;
  put(root.quaternion, out.q, 0);
  out.body[0] = rig.body.position.x;
  out.body[1] = rig.body.position.y;
  out.body[2] = rig.body.position.z;
  jointsOf(rig).forEach((o, j) => put(o.quaternion, out.joints, j * 4));
  // (further than you could have come since last frame, however fast you're going)
  const going = Math.max(Math.hypot(s.vx, s.vy, s.vz), s.mode === 'ride' ? Math.abs(s.ride.speed) : 0, s.glide.on ? s.glide.speed : 0, s.thrown?.speed ?? 0);
  // (and a bit: let go of the bars, say, you're hung from somewhere else about you)
  if (Math.hypot(out.x - was.x, out.y - was.y, out.z - was.z) > 1.6 + (going * 1.5 + 14) * Math.min(0.2, now - was.at)) yourself.jumped = true;
  Object.assign(was, { x: out.x, y: out.y, z: out.z, at: now });
  if (yourself.jumped) flags |= HAS.jump;
  out.wrists[0] = rig.wrist[0];
  out.wrists[1] = rig.wrist[1];
  if (rig.jet.visible && rig.jet.scale.x > 0.5) {
    flags |= HAS.jet;
    out.open = s.glide.open;
    out.boost = s.glide.boost;
    out.thrust = s.jet.thrust;
  } else if (rig.pack.some((o) => o.visible && o.scale.x > 0.5)) flags |= HAS.pack;
  if (rig.racket.visible) flags |= HAS.racket;
  if (s.mode === 'ride' && !s.ride.gone && readRide(s, out)) flags |= HAS.ride;
  const b = kick.ball ?? ballOf();
  if (b && Math.hypot(b.x - out.x, b.y - out.y, b.z - out.z) < 100) {
    flags |= HAS.ball;
    // (a football's not one of the balls lying about the campus)
    out.ball.kind = 'kind' in b ? BALLS.indexOf(b.kind) : BALLS.length;
    out.ball.x = b.x;
    out.ball.y = b.y;
    out.ball.z = b.z;
  }
  const t = yourself.threw;
  if (t.ago < 0.5) {
    flags |= HAS.thrown;
    Object.assign(out.thrown, { n: t.n, x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz });
  }
  out.flags = flags;
  return Number.isFinite(out.x + out.y + out.z + out.q[0] + out.q[3] + out.body[1]);
}

function readRide(s: PlayerState, out: Pose): boolean {
  const r = s.ride;
  const p = out.ride;
  const c = jack.car;
  const v = yourself.ride;
  if (!v && !c) return false;
  p.speed = r.speed;
  p.drift = r.drift;
  p.tier = Math.min(3, r.tier);
  p.boostTier = Math.min(3, r.boostTier);
  p.flags = (r.braking ? RIDE.braking : 0) | (r.boost > 0 ? RIDE.boost : 0) | (r.airborne ? RIDE.airborne : 0);
  p.squat = p.roll = p.doors[0] = p.doors[1] = 0;
  if (!v) {
    // an ordinary car: as the traffic has it (Traffic.tsx)
    p.kind = CAR + c!.type;
    p.flags |= RIDE.car;
    p.x = c!.x;
    p.y = c!.y;
    p.z = c!.z;
    put(carQ.setFromEuler(carE.set(-c!.pitch, c!.yaw, 0)), p.q, 0);
    p.steer = c!.steer;
    p.squat = -c!.dive;
    p.roll = c!.lean;
    return true;
  }
  p.kind = c ? CAR + c.type : BODIES.indexOf(yourBody(v));
  if (p.kind < 0) return false;
  p.x = v.root.position.x;
  p.y = v.root.position.y;
  p.z = v.root.position.z;
  put(v.root.quaternion, p.q, 0);
  p.steer = v.steer[0]?.rotation.y ?? 0;
  if (v.car) {
    p.flags |= RIDE.car;
    p.squat = -v.car.chassis.rotation.x;
    p.roll = v.car.chassis.rotation.z;
    p.doors[0] = v.car.open[0];
    p.doors[1] = v.car.open[1];
  }
  if (v.deck) {
    p.flags |= RIDE.deck;
    p.deck[0] = v.deck.position.x;
    p.deck[1] = v.deck.position.y;
    p.deck[2] = v.deck.position.z;
    put(v.deck.quaternion, p.deckQ, 0);
  }
  return true;
}
/** (Ride.tsx leaves which body it is on the rig's root) */
const yourBody = (v: VehicleRig) => v.root.userData.body as Body;

/** In Tartan Topple you're twelve stiff pieces in a plane down the lane
    (ToppleScene.tsx): your own rig, bent the way they are */
const lane: Frame = { x: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1 };
function poseSprinter(rig: Rig) {
  if (!LANE_PATH) return;
  const b = topple.runner.bodies;
  const f = laneAt(LANE_PATH, b[P.Torso].x - topple.runner.x0, lane);
  // (each piece's angle is its axis's, up from the way they're running: as a tip forward from where that hangs at rest)
  const up = (i: number) => Math.PI / 2 - b[i].a;
  const down = (i: number) => Math.atan2(-Math.cos(b[i].a), -Math.sin(b[i].a));
  const torso = up(P.Torso);
  for (const o of jointsOf(rig)) o.rotation.set(0, 0, 0);
  rig.wrist[0] = rig.wrist[1] = 0;
  rig.spine.rotation.x = torso;
  rig.neck.rotation.x = up(P.Head) - torso;
  const legs: [number, number, number][] = [
    [P.ThighL, P.CalfL, P.FootL],
    [P.ThighR, P.CalfR, P.FootR],
  ];
  const arms: [number, number][] = [
    [P.ArmL, P.ForeL],
    [P.ArmR, P.ForeR],
  ];
  legs.forEach(([thigh, calf, foot], i) => {
    rig.hip[i].rotation.x = down(thigh);
    rig.knee[i].rotation.x = down(calf) - down(thigh);
    rig.ankle[i].rotation.x = -b[foot].a - down(calf);
  });
  arms.forEach(([arm, fore], i) => {
    rig.shoulder[i].rotation.x = down(arm) - torso;
    rig.elbow[i].rotation.x = down(fore) - down(arm);
  });
  // the hips at the foot of the torso
  const t = b[P.Torso];
  const along = -Math.cos(t.a) * t.h;
  rig.body.position.set(0, 0.95, 0);
  rig.root.position.set(f.x + f.tx * along, groundAt(f.x, f.z) + t.y - Math.sin(t.a) * t.h - rig.hip[0].position.y - 0.95, f.z + f.tz * along);
  rig.root.rotation.set(0, Math.atan2(f.tx, f.tz), 0);
}

/** On your feet, going somewhere (true) or not (false); null: neither (riding, up in the air, flat on your back) */
export const onFoot = (s: PlayerState): boolean | null => (s.mode === 'walk' && !s.airborne && !s.thrown && !s.boarding ? Math.hypot(s.vx, s.vz) >= 0.05 : null);

/** You, as you're left when nobody's looking at the page any more: where you
    were, and on what you were on, but stopped; and if you were in the middle
    of a stride (`going`), as you were last stood instead (`stood`, if you have been) */
export function leftStanding(p: Pose, going: boolean, stood: Pose, now: number): Pose {
  const out = newPose();
  copyPose(p, out);
  out.at = now;
  out.flags &= ~(HAS.typing | HAS.thrown | HAS.jump | HAS.ball);
  out.thrust = out.boost = 0;
  Object.assign(out.ride, { speed: 0, drift: 0, tier: 0, boostTier: 0, flags: out.ride.flags & ~(RIDE.boost | RIDE.braking) });
  if (!going || !stood.at) return out;
  // (upright, facing the way they were)
  const y = Math.hypot(out.q[1], out.q[3]) || 1;
  out.q.set([0, out.q[1] / y, 0, out.q[3] / y]);
  out.body = [...stood.body];
  out.joints.set(stood.joints);
  return out;
}
