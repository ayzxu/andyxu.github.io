/* poseFlow — your body in a game on a court, flowing from one pose to the
   next instead of snapping. The scene poses you each frame (the legs'
   run, then a game's pose for the arms, runner.ts), and that's where you
   should be; this keeps where you were drawn last frame, and when the
   pose changes (or a joint would jump further in one frame than a body
   can move) it carries the difference over and lets it run out, eased,
   in a time that suits the move: quick into a swipe or a shove, slower
   settling back into the dribble. Everything underneath keeps moving
   while it does (the run goes on under the arms), and once it's run out
   you're exactly where the pose says.

   Over that, the legs: a little crouch for the pose (low with the
   dribble, bobbing with the ball), and a landing from any jump taken in
   the knees, harder the harder you come down. And the whole body, when a
   scripted flight starts or ends (up for a dunk, onto the rim, dropping
   off it), slides from where it was drawn rather than jumping.

   Allocation-free: fixed arrays, kept per rig. */

import { Carry } from './footwork';
import type { Rig } from './runner';

/* --- The joints carried over -------------------------------------------------------------- */

/** per leg and arm: hip x, z, knee, ankle, shoulder x, z, elbow, shoulder y,
    the forearm's roll and the wrist (10 each side); then the spine x, y, z, the neck x, y, the pelvis's turn, and
    the body's lean forward and sway (positions, metres) */
const SIDE = 10;
export const CHANNELS = 2 * SIDE + 8;
const SPINE = 2 * SIDE;
/** which channels are the arms' and the upper body's (watched for jumps
    inside a pose; the legs' own run has its quick moments, left be) */
const WATCHED: boolean[] = [];
for (let i = 0; i < CHANNELS; i++) {
  const j = i % SIDE;
  WATCHED.push(i >= SPINE || j >= 4);
}

function read(rig: Rig, out: Float32Array) {
  for (let i = 0; i < 2; i++) {
    const b = i * SIDE;
    out[b] = rig.hip[i].rotation.x;
    out[b + 1] = rig.hip[i].rotation.z;
    out[b + 2] = rig.knee[i].rotation.x;
    out[b + 3] = rig.ankle[i].rotation.x;
    out[b + 4] = rig.shoulder[i].rotation.x;
    out[b + 5] = rig.shoulder[i].rotation.z;
    out[b + 6] = rig.elbow[i].rotation.x;
    out[b + 7] = rig.shoulder[i].rotation.y;
    out[b + 8] = rig.elbow[i].rotation.y;
    out[b + 9] = rig.wrist[i];
  }
  out[SPINE] = rig.spine.rotation.x;
  out[SPINE + 1] = rig.spine.rotation.y;
  out[SPINE + 2] = rig.spine.rotation.z;
  out[SPINE + 3] = rig.neck.rotation.x;
  out[SPINE + 4] = rig.neck.rotation.y;
  out[SPINE + 5] = rig.pelvis.rotation.y;
  out[SPINE + 6] = rig.body.position.z;
  out[SPINE + 7] = rig.body.position.x;
}

function write(rig: Rig, v: Float32Array) {
  for (let i = 0; i < 2; i++) {
    const b = i * SIDE;
    rig.hip[i].rotation.x = v[b];
    rig.hip[i].rotation.z = v[b + 1];
    rig.knee[i].rotation.x = v[b + 2];
    rig.ankle[i].rotation.x = v[b + 3];
    rig.shoulder[i].rotation.x = v[b + 4];
    rig.shoulder[i].rotation.z = v[b + 5];
    rig.elbow[i].rotation.x = v[b + 6];
    rig.shoulder[i].rotation.y = v[b + 7];
    rig.elbow[i].rotation.y = v[b + 8];
    rig.wrist[i] = v[b + 9];
  }
  rig.spine.rotation.x = v[SPINE];
  rig.spine.rotation.y = v[SPINE + 1];
  rig.spine.rotation.z = v[SPINE + 2];
  rig.neck.rotation.x = v[SPINE + 3];
  rig.neck.rotation.y = v[SPINE + 4];
  rig.pelvis.rotation.y = v[SPINE + 5];
  rig.body.position.z = v[SPINE + 6];
  rig.body.position.x = v[SPINE + 7];
}

/** the short way round from one angle to another (a windmill's arm ends a
    whole turn on from where it started: it comes back the short way) */
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* --- How long each move takes to come into ---------------------------------------------- */

/** Seconds to ease into a pose (from whatever you were doing) */
export function blendTime(to: string): number {
  switch (to) {
    case 'swipe':
    case 'shove':
    case 'stagger':
    case 'spike':
    case 'slap':
    case 'release':
    case 'pass':
      return 0.08;
    // (from the chest to over the head: a little longer, so it doesn't whip up there)
    case 'lob':
      return 0.11;
    // (a runner's arms are swung well back: a way to come to a ball)
    case 'catch':
      return 0.1;
    case 'hang':
    case 'forehand':
    case 'backhand':
    case 'serve':
      return 0.09;
    case 'landed':
      return 0.13;
    case 'ballUp':
    case 'dunk':
    case 'hold':
    case 'bump':
    case 'set':
    case 'block':
    case 'dive':
    case 'toss':
    case 'charge':
      return 0.11;
    case 'dribble':
      return 0.15;
    case 'cheer':
    case 'pump':
    case 'clap':
      return 0.16;
    case 'slump':
      return 0.24;
    case 'save':
    case 'slide':
    case 'leap':
    case 'roar':
    case 'taunt':
      return 0.12;
    case 'soar':
    case 'rue':
    case 'ear':
    case 'arms':
    case 'breath':
    case 'trophy':
      return 0.26;
    default:
      // back to the run (none)
      return 0.18;
  }
}

/** A joint that would move further than this in a frame, inside one pose,
    is eased over POP_T instead (radians, and per second on top) */
const POP = 0.2;
const POP_RATE = 22;
const POP_T = 0.08;

/** How low the legs sit for a pose (0 standing … 1 deep), the ball's
    height in the bounce (dribbling) and how far into the pose */
export function crouchFor(pose: string, t: number, bounce: number): number {
  switch (pose) {
    case 'dribble':
      // down in a stance, and down a touch more as the ball goes down
      return 0.2 + 0.12 * (1 - bounce);
    case 'hold':
      return 0.14;
    case 'catch':
      return 0.12 + 0.1 * smooth(0.05, 0.3, t);
    case 'swipe':
      return 0.26;
    case 'shove':
      return 0.24;
    case 'stagger':
      return 0.22 * (1 - smooth(0.4, 0.75, t));
    case 'pass':
      return 0.12;
    case 'charge':
      return 0.2;
    // (off a rim, out of the lights: right down into it, and up out of it)
    case 'landed':
      return 0.5 * (1 - smooth(0.1, 0.62, t));
    case 'bump':
      return 0.32 * (1 - smooth(0.1, 0.4, t));
    case 'set':
      return 0.12;
    default:
      return 0;
  }
}

/* --- The state ---------------------------------------------------------------------------- */

export type PoseFlow = {
  /** started (what was drawn last frame is real) */
  live: boolean;
  /** the pose (and its variant: the dribble's hand and a crossover) eased into */
  pose: string;
  variant: number;
  /** what was drawn last frame, and what the pose said last frame */
  shown: Float32Array;
  raw: Float32Array;
  /** per joint: what was carried over, how long ago, over how long */
  off: Float32Array;
  age: Float32Array;
  dur: Float32Array;
  /** the stance's crouch, eased; and the speed the legs run at, eased */
  crouch: number;
  gait: number;
  gaitLive: boolean;
  /** on the floor (eased, 0 … 1), last frame in the air, the feet's height
      then and how fast they were coming down */
  ground: number;
  air: boolean;
  y: number;
  vy: number;
  /** seconds since landing, and how hard it was (0 … 1) */
  land: number;
  hard: number;
  /** the whole body: the flight it was on, where it was drawn, and what's
      carried over when the flight changed */
  flight: object | null;
  scripted: boolean;
  rootLive: boolean;
  root: Float32Array;
  rootOff: Float32Array;
  rootAge: number;
  /** how fast it was going (m/s: a flight worked out from the clock carries straight on from the run) */
  rootV: Float32Array;
  /** the volleyball's: one move run on into the next, still going as it was (footwork.ts) */
  carry: Carry;
};

export function makeFlow(): PoseFlow {
  return {
    live: false,
    pose: 'none',
    variant: 0,
    shown: new Float32Array(CHANNELS),
    raw: new Float32Array(CHANNELS),
    off: new Float32Array(CHANNELS),
    age: new Float32Array(CHANNELS),
    dur: new Float32Array(CHANNELS),
    crouch: 0,
    gait: 0,
    gaitLive: false,
    ground: 1,
    air: false,
    y: 0,
    vy: 0,
    land: Infinity,
    hard: 0,
    flight: null,
    scripted: false,
    rootLive: false,
    root: new Float32Array(5),
    rootOff: new Float32Array(5),
    rootAge: Infinity,
    rootV: new Float32Array(3),
    carry: new Carry(CHANNELS),
  };
}

/** Off the court: start afresh next time */
export function resetFlow(f: PoseFlow) {
  f.live = false;
  f.carry.reset();
  f.rootLive = false;
  f.flight = null;
  f.scripted = false;
  f.rootAge = Infinity;
  f.rootV.fill(0);
  f.land = Infinity;
  f.crouch = 0;
  f.gaitLive = false;
  f.ground = 1;
  f.air = false;
  f.off.fill(0);
  f.age.fill(0);
  f.dur.fill(0);
}

/** Still easing anything over (a pose change, a landing, a flight's) */
export function flowing(f: PoseFlow): boolean {
  for (let i = 0; i < CHANNELS; i++) if (f.age[i] < f.dur[i]) return true;
  return f.land < 1 || f.rootAge < ROOT_T;
}

export type FlowIn = {
  pose: string;
  /** seconds into the pose */
  poseT: number;
  /** the dribble's hand (1 right, −1 left) and crossover (−1 none) */
  hand: 1 | -1;
  cross: number;
  /** the ball's height in the bounce, 0 … 1 */
  bounce: number;
  airborne: boolean;
  /** the feet's height (to tell how hard you come down) */
  y: number;
  dt: number;
  /** a move runs on into the next, instead of being faded into it */
  runsOn?: boolean;
};

const now = new Float32Array(CHANNELS);
const told = new Float64Array(CHANNELS);

/** How quickly a pose takes over from the last, running on (per second) */
function quickInto(pose: string, t: number): number {
  switch (pose) {
    case 'spike':
      // (the arms thrown back for the jump aren't in the hurry they're in to hit it)
      return t < -0.4 ? 13 : 24;
    case 'block':
      return 24;
    case 'dive':
      return 26;
    case 'bump':
    case 'set':
    case 'serve':
      return 21;
    case 'cheer':
    case 'pump':
    case 'clap':
      return 13;
    case 'slump':
      return 9;
    default:
      return 13;
  }
}

/** The speed to run the legs (and the arms' swing) at: yours, eased, so a
    sudden stop, a cut back the other way or a shove doesn't flick the
    stride from a walk to a sprint in one frame */
export function gaitSpeed(f: PoseFlow, speed: number, dt: number): number {
  if (!f.gaitLive) {
    f.gaitLive = true;
    f.gait = speed;
  }
  f.gait += (speed - f.gait) * Math.min(1, dt * 12);
  return f.gait;
}

/**
 * After the scene has posed the rig for this frame (the run, then the
 * game's pose), ease it over from what was drawn last frame, and set the
 * legs' crouch and any landing in them.
 */
export function flowPose(rig: Rig, f: PoseFlow, inp: FlowIn) {
  const dt = inp.dt;
  read(rig, now);
  const variant = inp.pose === 'dribble' ? (inp.hand === 1 ? 1 : 0) + (inp.cross >= 0 ? 2 : 0) : 0;
  if (!f.live) {
    f.live = true;
    f.shown.set(now);
    f.raw.set(now);
    f.off.fill(0);
    f.age.fill(0);
    f.dur.fill(0);
    f.pose = inp.pose;
    f.variant = variant;
    f.y = inp.y;
    f.air = inp.airborne;
    f.ground = inp.airborne ? 0 : 1;
  }

  /* the arms (and all): carried over from what was drawn */
  if (inp.runsOn) {
    const fresh = inp.pose !== f.pose;
    if (fresh) f.carry.quick = quickInto(inp.pose, inp.poseT);
    f.pose = inp.pose;
    f.variant = variant;
    f.raw.set(now);
    told.set(now);
    // (a spike's whip is meant to be that quick; and arms thrown up for joy, nearly)
    const whip = inp.pose === 'spike' ? 0.4 : inp.pose === 'cheer' || inp.pose === 'pump' || inp.pose === 'clap' ? 0.25 : 0;
    f.carry.step(told, dt, fresh, 0.05 + 6 * dt + whip, SPINE, 0.015 + 1.5 * dt + 0.3 * whip);
    now.set(f.carry.shown);
    f.off.fill(0);
    f.age.fill(0);
    f.dur.fill(0);
  } else if (inp.pose !== f.pose || variant !== f.variant) {
    const T = blendTime(inp.pose);
    for (let i = 0; i < CHANNELS; i++) {
      f.off[i] = wrap(f.shown[i] - now[i]);
      f.age[i] = 0;
      f.dur[i] = T;
    }
    f.pose = inp.pose;
    f.variant = variant;
  } else {
    // (a spike's whip is meant to be that quick)
    const limit = POP + POP_RATE * dt + (inp.pose === 'spike' ? 0.4 : 0);
    for (let i = 0; i < CHANNELS; i++) {
      if (!WATCHED[i]) continue;
      if (Math.abs(wrap(now[i] - f.raw[i])) > limit) {
        f.off[i] = wrap(f.shown[i] - now[i]);
        f.age[i] = 0;
        f.dur[i] = POP_T;
      }
    }
  }
  f.raw.set(now);
  for (let i = 0; i < CHANNELS; i++) {
    if (f.age[i] < f.dur[i]) {
      // (all of it carried this frame, none of it once the time's up)
      now[i] += f.off[i] * (1 - smooth(0, 1, f.age[i] / f.dur[i]));
      f.age[i] += dt;
    }
  }
  write(rig, now);
  f.shown.set(now);

  /* the legs: landing, and the stance */
  if (inp.airborne) {
    if (dt > 0) f.vy = (inp.y - f.y) / dt;
  } else if (f.air && f.vy < -1.5) {
    // touched down: how hard
    f.land = 0;
    f.hard = clamp01((-f.vy - 1.5) / 8);
  }
  f.air = inp.airborne;
  f.y = inp.y;
  f.ground += ((inp.airborne ? 0 : 1) - f.ground) * Math.min(1, dt * 18);
  f.crouch += (crouchFor(inp.pose, inp.poseT, inp.bounce) - f.crouch) * Math.min(1, dt * 16);
  let land = 0;
  if (f.land < 1) {
    // down into the knees in a blink, back up over a fraction of a second
    const amp = 0.3 + 0.55 * f.hard;
    land = amp * smooth(0, 0.06, f.land) * (1 - smooth(0.08, 0.32 + 0.16 * f.hard, f.land));
    // (up again before it's over: it still runs out, rather than snap)
    f.land += dt;
  }
  // (off a rim, the knees take it at the speed it comes: down at once, and slower and slower)
  if (inp.pose === 'landed') land = Math.max(land, 0.86 * (1 - (1 - clamp01(inp.poseT / 0.13)) ** 2) * (1 - smooth(0.16, 0.62, inp.poseT)));
  crouch(rig, Math.max(f.crouch * f.ground, land));
}

/** Bend both legs `c` (0 … 1) deeper, the feet staying flat on the floor
    and the hips coming down with them; leaning into it */
function crouch(rig: Rig, c: number) {
  if (c <= 0.001) return;
  const dh = -0.55 * c;
  const dk = 1.05 * c;
  let before = 0;
  let after = 0;
  for (let i = 0; i < 2; i++) {
    const thigh = -rig.knee[i].position.y;
    const shin = -rig.ankle[i].position.y;
    const h = rig.hip[i].rotation.x;
    const k = rig.knee[i].rotation.x;
    before = Math.max(before, thigh * Math.cos(h) + shin * Math.cos(h + k));
    after = Math.max(after, thigh * Math.cos(h + dh) + shin * Math.cos(h + dh + k + dk));
    rig.hip[i].rotation.x = h + dh;
    rig.knee[i].rotation.x = k + dk;
    rig.ankle[i].rotation.x -= dh + dk;
  }
  rig.body.position.y -= before - after;
  rig.spine.rotation.x += 0.28 * c;
  rig.neck.rotation.x -= 0.18 * c;
}

/* --- The whole body, between flights ------------------------------------------------------ */

/** Seconds a flight's change is eased over; and how far is too far (a
    reset across the court: cut to it) */
const ROOT_T = 0.15;
const ROOT_FAR = 1.6;

/**
 * After the scene has put the rig's root for this frame: if the flight
 * it's on has changed (taken off, onto the rim, dropped off it), ease
 * the body over from where it was drawn.
 */
export function flowRoot(rig: Rig, f: PoseFlow, on: { of?: object } | null, dt: number) {
  // (one worked out afresh each frame says which it is: it's the same one all the way)
  const flight = on?.of ?? on;
  const p = rig.root.position;
  const r = rig.root.rotation;
  if (flight !== f.flight) {
    if (f.rootLive) {
      // (from where they'd have got to this frame, not where they were the last: or it's a hitch in the stride)
      const own = !!on?.of || f.scripted;
      const dx = f.root[0] + (own ? f.rootV[0] * dt : 0) - p.x;
      const dy = f.root[1] + (own ? f.rootV[1] * dt : 0) - p.y;
      const dz = f.root[2] + (own ? f.rootV[2] * dt : 0) - p.z;
      if (Math.hypot(dx, dy, dz) < ROOT_FAR) {
        f.rootOff[0] = dx;
        f.rootOff[1] = dy;
        f.rootOff[2] = dz;
        f.rootOff[3] = wrap(f.root[3] - r.x);
        f.rootOff[4] = wrap(f.root[4] - r.z);
        f.rootAge = 0;
      }
    }
    f.flight = flight;
    f.scripted = !!on?.of;
  }
  if (f.rootAge < ROOT_T) {
    const w = 1 - smooth(0, 1, f.rootAge / ROOT_T);
    p.x += f.rootOff[0] * w;
    p.y += f.rootOff[1] * w;
    p.z += f.rootOff[2] * w;
    // (tipped about the body's own axes, after its heading: a swing on
    // the rim, a lean into a turn)
    if (r.order !== 'YXZ') r.order = 'YXZ';
    r.x += f.rootOff[3] * w;
    r.z += f.rootOff[4] * w;
    f.rootAge += dt;
  }
  if (f.rootLive && dt > 0) {
    f.rootV[0] = (p.x - f.root[0]) / dt;
    f.rootV[1] = (p.y - f.root[1]) / dt;
    f.rootV[2] = (p.z - f.root[2]) / dt;
  }
  f.rootLive = true;
  f.root[0] = p.x;
  f.root[1] = p.y;
  f.root[2] = p.z;
  f.root[3] = r.x;
  f.root[4] = r.z;
}
