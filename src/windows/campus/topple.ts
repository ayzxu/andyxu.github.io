/* topple — Tartan Topple, a sprint down the stadium's track where you run
   the runner's legs yourself, two joints at a time. A swings the right
   thigh forward and the left back (S the other way), and the arms swing
   against them; K bends the right knee and straightens the left (L the
   other way), and sets how far each hip can swing. A beats S and K beats
   L if both are down. Let go and a joint's motor brakes: it stays where
   it is unless something heavy pushes it. The head, an arm or a hand
   touching the track is a fall; the clock starts on your first key, and
   the 100 m ends at the track's real finish line.

   The physics is a rigid-body engine (planck, a port of Box2D) run the
   way classic Flash ragdoll games ran theirs: boxes for limbs, a coarse
   step (0.04 s of game time each 30th of a second, so a touch faster
   than real time) with few solver passes, so joints are a little soft
   and limbs sag and bounce. The numbers (gravity, motor speeds and
   strengths, joint ranges, grip, weights) were measured from the
   original four-key runner game so this one feels the same; the body,
   the look, the track and the code are this site's own.

   The engine works in units of a tenth of a metre (the runner is about
   15 units tall); everything outside this file is in metres. Pure, for
   the tests; the scene lays the result along the lane. */

import { Box, RevoluteJoint, Vec2, World, type Body, type Contact } from 'planck';

/* --- The body ------------------------------------------------------------------ */

export type Piece = {
  name: string;
  /** centre (m), angle (the piece's axis, from its near end to its far end) */
  x: number;
  y: number;
  a: number;
  /** velocity (m/s, rad/s) */
  vx: number;
  vy: number;
  w: number;
  /** half the length of its axis to each end's centre, and its half
      width (m): drawn as a capsule */
  h: number;
  r: number;
};

/** The pieces, by name, so the scene can find them */
export const enum P {
  Torso,
  Head,
  ThighR,
  CalfR,
  FootR,
  ThighL,
  CalfL,
  FootL,
  ArmR,
  ForeR,
  ArmL,
  ForeL,
}
/** The pieces on the runner's right, nearer the camera */
export const NEAR_SIDE = new Set<number>([P.ThighR, P.CalfR, P.FootR, P.ArmR, P.ForeR]);

/** The joints, by name */
export const enum J {
  Neck,
  HipR,
  KneeR,
  AnkleR,
  HipL,
  KneeL,
  AnkleL,
  ShoulderR,
  ElbowR,
  ShoulderL,
  ElbowL,
}

/** A metre is ten units */
const M = 0.1;

/** The engine's settings and the motors */
export const TUNE = {
  /** game seconds a step, steps a real second, and solver passes */
  step: 0.04,
  rate: 30,
  iterations: 5,
  /** units/s² */
  gravity: 10,
  /** driven speeds (rad/s of game time) and the most torque each motor has */
  hipSpeed: 2.5,
  hipTorque: 6000,
  kneeSpeed: 2.5,
  kneeTorque: 3000,
  shoulderSpeed: 2,
  shoulderTorque: 1000,
  /** the neck has no motor: a weak twist keeps the head up, until a fall */
  headTorque: 4,
  headTilt: 0.2,
  /** grip, and how heavy (the feet are dense) */
  grip: 0.2,
  footGrip: 1.5,
  footDensity: 3,
};

/** How far each hip may swing (from where it starts), as each knee key
    leaves it: K, L, and before either */
const HIP_K = { r: [-1.3, 0.7], l: [-1, 1] };
const HIP_L = { r: [-0.8, 1.2], l: [-1.5, 0.5] };
const HIP_0 = { r: [-1.3, 0.7], l: [-1.5, 0.5] };

type V = [number, number];

/** The runner set on the line, in units (y up, running towards +x):
    leaning in, the left leg forward and straight, the right knee bent
    with that foot behind on its toes, the left fist up */
const POSE = {
  hipR: [1.25, 0.01] as V,
  hipL: [2.0, -0.24] as V,
  neck: [3.59, 4.53] as V,
  head: [3.89, 5.62] as V,
  kneeR: [1.5, -4.17] as V,
  ankleR: [-1.66, -6.96] as V,
  footR: [-1.13, -7.57] as V,
  kneeL: [3.38, -3.52] as V,
  ankleL: [3.31, -7.95] as V,
  footL: [3.93, -8.09] as V,
  shoulderR: [2.23, 4.09] as V,
  elbowR: [-0.01, 2.8] as V,
  handR: [0.41, 1.06] as V,
  shoulderL: [3.62, 3.53] as V,
  elbowL: [5.53, 1.64] as V,
  handL: [5.83, 2.87] as V,
};

/** A box from one point towards another, run on past each end, and half
    as wide as `hw` (units): its centre, angle and half sizes */
function along(a: V, b: V, hw: number, past0: number, past1: number, len?: number) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy);
  const ux = dx / d;
  const uy = dy / d;
  const L = len ?? d;
  const s0 = -past0;
  const s1 = L + past1;
  const mid = (s0 + s1) / 2;
  return { x: a[0] + ux * mid, y: a[1] + uy * mid, a: Math.atan2(uy, ux), hl: (s1 - s0) / 2, hw };
}

type Shape = { name: string; x: number; y: number; a: number; hl: number; hw: number; dense?: boolean };

function shapes(): Shape[] {
  const q = POSE;
  const mid: V = [(q.hipR[0] + q.hipL[0]) / 2, (q.hipR[1] + q.hipL[1]) / 2];
  const foot = (c: V, a: number) => ({ x: c[0], y: c[1], a, hl: 1.15, hw: 0.35 });
  const s: Shape[] = [];
  s[P.Torso] = { name: 'torso', ...along(mid, q.neck, 0.85, 0.5, 0.4) };
  s[P.Head] = { name: 'head', x: q.head[0], y: q.head[1], a: -0.06, hl: 1.15, hw: 1.15 };
  s[P.ThighR] = { name: 'thighR', ...along(q.hipR, q.kneeR, 0.55, 0.35, 0.35) };
  s[P.CalfR] = { name: 'calfR', ...along(q.kneeR, q.ankleR, 0.35, 0.3, 0.25) };
  s[P.FootR] = { name: 'footR', ...foot(q.footR, -0.59), dense: true };
  s[P.ThighL] = { name: 'thighL', ...along(q.hipL, q.kneeL, 0.55, 0.35, 0.35) };
  s[P.CalfL] = { name: 'calfL', ...along(q.kneeL, q.ankleL, 0.35, 0.3, 0.25) };
  s[P.FootL] = { name: 'footL', ...foot(q.footL, -0.12), dense: true };
  s[P.ArmR] = { name: 'armR', ...along(q.shoulderR, q.elbowR, 0.35, 0.3, 0.2) };
  s[P.ForeR] = { name: 'foreR', ...along(q.elbowR, q.handR, 0.3, 0.2, 0.2, 3) };
  s[P.ArmL] = { name: 'armL', ...along(q.shoulderL, q.elbowL, 0.35, 0.3, 0.2) };
  s[P.ForeL] = { name: 'foreL', ...along(q.elbowL, q.handL, 0.3, 0.2, 0.2, 3) };
  return s;
}

/** Each joint: parent, child, where (units, the set pose), range, and its motor */
const JOINTS: { a: P; b: P; at: V; lo: number; hi: number; torque: number }[] = [];
JOINTS[J.Neck] = { a: P.Torso, b: P.Head, at: POSE.neck, lo: -0.5, hi: 0, torque: 0 };
JOINTS[J.HipR] = { a: P.Torso, b: P.ThighR, at: POSE.hipR, lo: HIP_0.r[0], hi: HIP_0.r[1], torque: TUNE.hipTorque };
JOINTS[J.KneeR] = { a: P.ThighR, b: P.CalfR, at: POSE.kneeR, lo: -1.3, hi: 0.3, torque: TUNE.kneeTorque };
JOINTS[J.AnkleR] = { a: P.CalfR, b: P.FootR, at: POSE.ankleR, lo: -0.5, hi: 0.5, torque: 0 };
JOINTS[J.HipL] = { a: P.Torso, b: P.ThighL, at: POSE.hipL, lo: HIP_0.l[0], hi: HIP_0.l[1], torque: TUNE.hipTorque };
JOINTS[J.KneeL] = { a: P.ThighL, b: P.CalfL, at: POSE.kneeL, lo: -1.6, hi: 0, torque: TUNE.kneeTorque };
JOINTS[J.AnkleL] = { a: P.CalfL, b: P.FootL, at: POSE.ankleL, lo: -0.5, hi: 0.5, torque: 0 };
JOINTS[J.ShoulderR] = { a: P.Torso, b: P.ArmR, at: POSE.shoulderR, lo: -0.5, hi: 1.5, torque: TUNE.shoulderTorque };
JOINTS[J.ElbowR] = { a: P.ArmR, b: P.ForeR, at: POSE.elbowR, lo: -0.1, hi: 0.5, torque: 0 };
JOINTS[J.ShoulderL] = { a: P.Torso, b: P.ArmL, at: POSE.shoulderL, lo: -2, hi: 0, torque: TUNE.shoulderTorque };
JOINTS[J.ElbowL] = { a: P.ArmL, b: P.ForeL, at: POSE.elbowL, lo: -0.1, hi: 0.5, torque: 0 };

/** Where each piece's near and far ends are (m) */
export function ends(p: Piece): [number, number, number, number] {
  const c = Math.cos(p.a) * p.h;
  const s = Math.sin(p.a) * p.h;
  return [p.x - c, p.y - s, p.x + c, p.y + s];
}

/* --- The run ------------------------------------------------------------------- */

/** The race: 100 m */
export const RACE = 100;

export type Keys = { a: boolean; s: boolean; k: boolean; l: boolean };

export type Phase = 'ready' | 'run' | 'down' | 'won';

export type Runner = {
  /** the pieces as drawn, in metres (between the last two steps) */
  bodies: Piece[];
  joints: RevoluteJoint[];
  phase: Phase;
  /** seconds since the first key */
  time: number;
  /** what fell: the head, the hands */
  fell: string | null;
  /** pieces touching the track (for footfall sounds) */
  touching: boolean[];
  /** footfalls and thumps since the scene last listened: [piece, how hard] */
  hits: [number, number][];
  /** leftover time, for the fixed steps */
  carry: number;
  /** where the torso started (m) */
  x0: number;
  world: World;
  parts: Body[];
  /** each part's place at the last two steps, units: x, y, angle */
  was: number[][];
  now: number[][];
};

const GROUND = 1;
const BODY = 2;

export function newRunner(): Runner {
  const world = new World({ gravity: new Vec2(0, -TUNE.gravity) });
  const sh = shapes();
  // stood on the track: the lowest corner at y = 0, the torso over x = 0
  let low = Infinity;
  for (const s of sh) {
    const c = Math.cos(s.a);
    const n = Math.sin(s.a);
    for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) low = Math.min(low, s.y + n * u * s.hl + c * v * s.hw);
  }
  const ox = -sh[P.Torso].x;
  const oy = -low;
  const ground = world.createBody({ type: 'static', position: new Vec2(0, -5) });
  ground.createFixture({ shape: new Box(20000, 5), friction: TUNE.grip, filterCategoryBits: GROUND, filterMaskBits: 0xffff, userData: -1 });
  const parts = sh.map((s, i) => {
    const b = world.createBody({ type: 'dynamic', position: new Vec2(s.x + ox, s.y + oy), angle: s.a });
    b.createFixture({
      shape: new Box(s.hl, s.hw),
      density: s.dense ? TUNE.footDensity : 1,
      friction: s.dense ? TUNE.footGrip : TUNE.grip,
      restitution: 0,
      filterCategoryBits: BODY,
      // the pieces pass through each other, and land on the track
      filterMaskBits: 0xffff & ~BODY,
      userData: i,
    });
    return b;
  });
  const joints = JOINTS.map((j) => {
    const motor = j.torque > 0;
    return world.createJoint(
      new RevoluteJoint(
        { enableLimit: true, lowerAngle: j.lo, upperAngle: j.hi, enableMotor: motor, maxMotorTorque: j.torque, motorSpeed: 0 },
        parts[j.a],
        parts[j.b],
        new Vec2(j.at[0] + ox, j.at[1] + oy),
      ),
    )!;
  });
  const bodies: Piece[] = sh.map((s) => ({ name: s.name, x: 0, y: 0, a: 0, vx: 0, vy: 0, w: 0, h: Math.max(0.001, s.hl - s.hw) * M, r: s.hw * M }));
  const now = parts.map(place);
  const r: Runner = { bodies, joints, phase: 'ready', time: 0, fell: null, touching: bodies.map(() => false), hits: [], carry: 0, x0: 0, world, parts, was: now, now };
  world.on('begin-contact', (c: Contact) => contact(r, c));
  draw(r, 1);
  r.x0 = r.bodies[P.Torso].x;
  return r;
}

const place = (b: Body) => {
  const p = b.getPosition();
  return [p.x, p.y, b.getAngle()];
};

/** The pieces in metres, `t` of the way from the last step to this one */
function draw(r: Runner, t: number) {
  const k = TUNE.step * TUNE.rate;
  r.bodies.forEach((p, i) => {
    const a = r.was[i];
    const b = r.now[i];
    p.x = (a[0] + (b[0] - a[0]) * t) * M;
    p.y = (a[1] + (b[1] - a[1]) * t) * M;
    p.a = a[2] + (b[2] - a[2]) * t;
    // the head's square, drawn as a ball standing up off the neck
    if (i === P.Head) p.a += Math.PI / 2;
    const v = r.parts[i].getLinearVelocity();
    p.vx = v.x * M * k;
    p.vy = v.y * M * k;
    p.w = r.parts[i].getAngularVelocity() * k;
  });
}

/** Something landed on the track: a footfall, or a fall */
function contact(r: Runner, c: Contact) {
  const a = c.getFixtureA().getUserData() as number;
  const b = c.getFixtureB().getUserData() as number;
  const i = a === -1 ? b : b === -1 ? a : null;
  if (i === null || i < 0) return;
  const v = r.parts[i].getLinearVelocity();
  r.hits.push([i, Math.hypot(v.x, v.y) * M * TUNE.step * TUNE.rate]);
  if (r.hits.length > 16) r.hits.splice(0, r.hits.length - 16);
  if (r.phase === 'run' && (i === P.Head || i === P.ArmR || i === P.ArmL || i === P.ForeR || i === P.ForeL)) {
    r.fell = i === P.Head ? 'head' : 'hands';
    r.phase = 'down';
    limp(r);
  }
}

/** Down: the hips' motors let go, the knees and shoulders flop free */
function limp(r: Runner) {
  for (const i of [J.HipR, J.HipL]) {
    r.joints[i].setMotorSpeed(0);
    r.joints[i].enableMotor(false);
  }
  for (const i of [J.KneeR, J.KneeL, J.ShoulderR, J.ShoulderL]) {
    r.joints[i].enableLimit(false);
    r.joints[i].enableMotor(false);
  }
}

/** The torso's centre from the start, metres */
export const distance = (r: Runner) => r.bodies[P.Torso].x - r.x0;

const anyKey = (k: Keys) => k.a || k.s || k.k || k.l;

/** The keys to the motors: one of each pair at a time (A before S, K
    before L); none of a pair, and its joints hold */
function drive(r: Runner, k: Keys) {
  if (r.phase !== 'run') return;
  const j = r.joints;
  const thigh = k.a ? 1 : k.s ? -1 : 0;
  j[J.HipR].setMotorSpeed(thigh * TUNE.hipSpeed);
  j[J.HipL].setMotorSpeed(-thigh * TUNE.hipSpeed);
  j[J.ShoulderR].setMotorSpeed(-thigh * TUNE.shoulderSpeed);
  j[J.ShoulderL].setMotorSpeed(thigh * TUNE.shoulderSpeed);
  const knee = k.k ? 1 : k.l ? -1 : 0;
  j[J.KneeR].setMotorSpeed(knee * TUNE.kneeSpeed);
  j[J.KneeL].setMotorSpeed(-knee * TUNE.kneeSpeed);
  // a knee key also sets how far the hips swing, and it stays set
  const hips = knee > 0 ? HIP_K : knee < 0 ? HIP_L : null;
  if (hips) {
    j[J.HipR].setLimits(hips.r[0], hips.r[1]);
    j[J.HipL].setLimits(hips.l[0], hips.l[1]);
  }
}

export function stepRunner(r: Runner, keys: Keys, dt: number) {
  if (r.phase === 'ready' && anyKey(keys)) r.phase = 'run';
  // on the line, set and still until the first key
  if (r.phase === 'ready') return;
  const h = 1 / TUNE.rate;
  r.carry = Math.min(r.carry + dt, 0.2);
  while (r.carry >= h) {
    r.carry -= h;
    if (r.phase === 'run') r.time += h;
    drive(r, keys);
    if (r.phase === 'run') {
      const head = r.parts[P.Head];
      head.applyTorque(-TUNE.headTorque * (head.getAngle() - TUNE.headTilt), true);
    }
    r.world.step(TUNE.step, TUNE.iterations, TUNE.iterations);
    r.was = r.now;
    r.now = r.parts.map(place);
    r.parts.forEach((b, i) => {
      let on = false;
      for (let c = b.getContactList(); c; c = c.next ?? null) if (c.contact.isTouching()) on = true;
      r.touching[i] = on;
    });
    draw(r, 1);
    if (r.phase === 'run' && distance(r) >= RACE) r.phase = 'won';
  }
  draw(r, r.carry / h);
}

/** A joint's angle from where it started, radians */
export function jointAngle(r: Runner, i: J): number {
  return r.joints[i].getJointAngle();
}

/** How far apart a joint's two pins have come (m): 0 when it holds */
export function pinGap(r: Runner, i: J): number {
  const a = r.joints[i].getAnchorA();
  const b = r.joints[i].getAnchorB();
  return Math.hypot(a.x - b.x, a.y - b.y) * M;
}
