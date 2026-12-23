/* ragdoll — a body with nobody holding it up.

   Thirteen parts (hips, chest, head, and each arm and leg in its pieces),
   each with its own weight, hung together at the joints a body has: knees
   and elbows that only fold one way, hips and shoulders that swing so far
   and no further, a back that gives a little. Nothing here says how anyone
   falls. They're given the speed they were hit at and the rest is weight,
   joints and what they land on: the ground as it slopes, walls, posts, and
   whatever ran them over, which is solid too, so someone hit at the shins
   by a car goes up its bonnet because that's where there is to go.

   They aren't quite limp. Until they've come down hard the muscles pull a
   little, toward arms out and legs drawn up, the way anyone falling does;
   then they go slack.

   Extended position based dynamics (Müller et al., "Detailed Rigid Body
   Simulation with Extended Position Based Dynamics", 2020), in small steps:
   move everything, put the joints and the contacts right, and take the
   speeds from where things ended up. It can't blow up the way springs do.

   Pure numbers, in metres and seconds, for the tests. A figure's own space
   has +x its left, +y up and +z ahead, its feet at the origin, like the
   crowd's (crowdPose.ts) and yours (runner.ts). */

/** The parts, by name */
export const enum Part {
  Hips,
  Chest,
  Head,
  ThighL,
  ThighR,
  ShinL,
  ShinR,
  FootL,
  FootR,
  ArmL,
  ArmR,
  ForeL,
  ForeR,
}
export const PARTS = 13;

/** What each part hangs from */
const PARENT = [-1, Part.Hips, Part.Chest, Part.Hips, Part.Hips, Part.ThighL, Part.ThighR, Part.ShinL, Part.ShinR, Part.Chest, Part.Chest, Part.ArmL, Part.ArmR];

/** A figure's measurements (m), for someone of size 1: where its joints
    are, the left's, from between its feet */
export type Build = {
  hip: [number, number, number];
  thigh: number;
  shin: number;
  /** where the chest turns on the hips, over the hips */
  waist: number;
  shoulder: [number, number, number];
  upper: number;
  fore: number;
  neck: [number, number, number];
};

/** Where a figure is and how it's held: its hips (between the two joints)
    and which way they're turned; then every other part's turn against what
    it hangs from. Turns are quaternions, x y z w, `turns` four to a part. */
export type Stance = { x: number; y: number; z: number; turns: Float64Array };
export const stance = (): Stance => {
  const s = { x: 0, y: 0, z: 0, turns: new Float64Array(PARTS * 4) };
  for (let i = 0; i < PARTS; i++) s.turns[i * 4 + 3] = 1;
  return s;
};

/** Something solid with a flat-sided shape, moving: what ran them over, a parked car */
export type Hull = {
  x: number;
  y: number;
  z: number;
  /** the way it points (a unit vector along the ground) */
  fx: number;
  fz: number;
  vx: number;
  vz: number;
  /** its sides, in its own space (ahead, up, to its left), each a normal pointing out and how far out it is */
  sides: [number, number, number, number][];
  /** furthest any of it is from its middle */
  reach: number;
};
/** Something round and upright: a trunk, a lamp post */
export type Pole = { x: number; z: number; r: number; top: number };

/** What there is to land on and run into */
export type Around = {
  /** the ground's height under a point, for something with its underside at y */
  floor(x: number, z: number, y: number): number;
  /** whether a point's inside a wall */
  wall(x: number, y: number, z: number): boolean;
  hulls: Hull[];
  poles: Pole[];
};

type Body = {
  /** where its weight is, and which way it's turned */
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  /** a moment ago */
  px: number;
  py: number;
  pz: number;
  ox: number;
  oy: number;
  oz: number;
  ow: number;
  /** one over its weight, and over how hard it is to turn about each of its own axes */
  im: number;
  ix: number;
  iy: number;
  iz: number;
  /** its weight from the joint it hangs by, in its own space */
  cx: number;
  cy: number;
  cz: number;
  /** and where that joint is on what it hangs from (from that one's weight) */
  ax: number;
  ay: number;
  az: number;
};

/** A place on a body that touches things: a ball of radius r, from the part's weight */
type Spot = {
  part: number;
  x: number;
  y: number;
  z: number;
  r: number;
  /** the ground under it this frame: a plane */
  nx: number;
  ny: number;
  nz: number;
  d: number;
  /** and a wall by it, if there is one (a plane, upright) */
  walled: boolean;
  mx: number;
  mz: number;
  md: number;
};

/** One touch, this small step: for the grip and the bounce once the speeds are known */
type Touching = {
  part: number;
  /** from the part's weight to where it touches */
  rx: number;
  ry: number;
  rz: number;
  nx: number;
  ny: number;
  nz: number;
  /** how hard it was pushed out, and how fast it was coming in */
  push: number;
  coming: number;
  /** how fast what it touches is going, and how well it grips */
  sx: number;
  sz: number;
  grip: number;
  bounce: number;
};

export type Ragdoll = {
  bodies: Body[];
  spots: Spot[];
  build: Build;
  size: number;
  /** seconds since they were let go of, on the ground, and lying still */
  t: number;
  grounded: number;
  still: number;
  /** how much their muscles are doing, 1 … 0 */
  tone: number;
  seed: number;
  /** the hardest they've hit anything this step (m/s), for the noise of it */
  thud: number;
  /** come to rest */
  settled: boolean;
};

const GRAVITY = 9.81;
/** A small step, and the most a frame's cut into */
const SMALL = 1 / 480;
const MOST_STEPS = 24;
/** nothing goes faster than this (m/s, rad/s) */
const TOP_SPEED = 45;
const TOP_SPIN = 26;
/** grass and pavement hold about this well; a car's paint and glass, less */
const GRIP = 0.62;
const SLICK = 0.14;
const BOUNCE = 0.18;
/** How long they can go on for before they're made to lie still (s, on the ground) */
const LONG_ENOUGH = 1.3;

/* --- Turning things ----------------------------------------------------------------- */

const V = { x: 0, y: 0, z: 0 };
/** (x, y, z) in the body's own space, turned as it is, into V */
function turn(b: Body, x: number, y: number, z: number) {
  const tx = 2 * (b.qy * z - b.qz * y);
  const ty = 2 * (b.qz * x - b.qx * z);
  const tz = 2 * (b.qx * y - b.qy * x);
  V.x = x + b.qw * tx + (b.qy * tz - b.qz * ty);
  V.y = y + b.qw * ty + (b.qz * tx - b.qx * tz);
  V.z = z + b.qw * tz + (b.qx * ty - b.qy * tx);
  return V;
}

/** What a push (x, y, z) to turn the body turns it by: the inverse inertia, into V */
function heft(b: Body, x: number, y: number, z: number) {
  // into its own space, scaled there, and back
  const tx = 2 * (-b.qy * z + b.qz * y);
  const ty = 2 * (-b.qz * x + b.qx * z);
  const tz = 2 * (-b.qx * y + b.qy * x);
  const lx = (x + b.qw * tx + (-b.qy * tz + b.qz * ty)) * b.ix;
  const ly = (y + b.qw * ty + (-b.qz * tx + b.qx * tz)) * b.iy;
  const lz = (z + b.qw * tz + (-b.qx * ty + b.qy * tx)) * b.iz;
  return turn(b, lx, ly, lz);
}

/** Turn a body by a small rotation (rad about each world axis) */
function spinBy(b: Body, x: number, y: number, z: number) {
  const { qx, qy, qz, qw } = b;
  b.qx = qx + 0.5 * (x * qw + y * qz - z * qy);
  b.qy = qy + 0.5 * (y * qw + z * qx - x * qz);
  b.qz = qz + 0.5 * (z * qw + x * qy - y * qx);
  b.qw = qw - 0.5 * (x * qx + y * qy + z * qz);
  const n = 1 / Math.sqrt(b.qx * b.qx + b.qy * b.qy + b.qz * b.qz + b.qw * b.qw);
  b.qx *= n;
  b.qy *= n;
  b.qz *= n;
  b.qw *= n;
}

/** How easily a body gives, pushed along a unit (nx, ny, nz) at (rx, ry, rz) from its weight */
function gives(b: Body, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number) {
  const cx = ry * nz - rz * ny;
  const cy = rz * nx - rx * nz;
  const cz = rx * ny - ry * nx;
  const h = heft(b, cx, cy, cz);
  return b.im + cx * h.x + cy * h.y + cz * h.z;
}

/** Shove a body's place and turn: p along (nx, ny, nz) at (rx, ry, rz) from its weight */
function shove(b: Body, rx: number, ry: number, rz: number, px: number, py: number, pz: number) {
  b.x += px * b.im;
  b.y += py * b.im;
  b.z += pz * b.im;
  const h = heft(b, ry * pz - rz * py, rz * px - rx * pz, rx * py - ry * px);
  spinBy(b, h.x, h.y, h.z);
}

/** The same to its speed */
function kick(b: Body, rx: number, ry: number, rz: number, px: number, py: number, pz: number) {
  b.vx += px * b.im;
  b.vy += py * b.im;
  b.vz += pz * b.im;
  const h = heft(b, ry * pz - rz * py, rz * px - rx * pz, rx * py - ry * px);
  b.wx += h.x;
  b.wy += h.y;
  b.wz += h.z;
}

/** Turn two bodies against each other by `by` rad about a unit axis: `a` that way, `b` the other. `soft`: how much it gives */
function twistApart(a: Body, b: Body, nx: number, ny: number, nz: number, by: number, soft: number) {
  let h = heft(a, nx, ny, nz);
  const ax = h.x;
  const ay = h.y;
  const az = h.z;
  h = heft(b, nx, ny, nz);
  const bx = h.x;
  const by_ = h.y;
  const bz = h.z;
  const w = nx * (ax + bx) + ny * (ay + by_) + nz * (az + bz) + soft;
  if (w < 1e-12) return;
  const l = by / w;
  spinBy(a, ax * l, ay * l, az * l);
  spinBy(b, -bx * l, -by_ * l, -bz * l);
}

/* --- The joints a body has ------------------------------------------------------------ */

type Vec = [number, number, number];
/** The angle between a direction on the one it hangs from and one on it, kept between two */
type Cone = { on: Vec; its: Vec; lo: number; hi: number };
type Joint = {
  /** folds one way only, about its own x: from `lo` to `hi` */
  fold?: [number, number];
  cones?: Cone[];
  /** turned about its own length (y), at most, either way */
  twist?: number;
  /** what the muscles pull it toward (rx, ry, rz) falling, how hard (N·m a radian), and how far it thrashes about it */
  to: Vec;
  pull: number;
  thrash: number;
  /** and once they're down, toward lying there comfortably, no harder than
      that takes: nobody ends up with a foot by their ear */
  lie: Vec;
  ease: number;
};

const norm = (x: number, y: number, z: number): Vec => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const DOWN: Vec = [0, -1, 0];
const UP: Vec = [0, 1, 0];
const HALF = Math.PI / 2;

const hipOf = (s: number): Joint => ({
  // (well forward, hardly back; out to the side a way, across the other a little)
  cones: [
    { on: norm(0, -Math.cos(0.8), Math.sin(0.8)), its: DOWN, lo: 0, hi: 1.3 },
    { on: [s, 0, 0], its: DOWN, lo: HALF - 0.7, hi: HALF + 0.25 },
  ],
  twist: 0.5,
  to: [-0.75, 0, s * 0.18],
  pull: 34,
  thrash: 0.45,
  lie: [-0.12, 0, s * 0.12],
  ease: 46,
});
const shoulderOf = (s: number): Joint => ({
  cones: [{ on: norm(s * 0.62, -0.55, 0.55), its: DOWN, lo: 0, hi: 1.95 }],
  twist: 1.1,
  to: [-1.15, 0, s * 0.75],
  pull: 17,
  thrash: 0.8,
  lie: [-0.25, 0, s * 0.7],
  ease: 4,
});
const KNEE: Joint = { fold: [0.02, 2.4], to: [0.85, 0, 0], pull: 22, thrash: 0.5, lie: [0.3, 0, 0], ease: 12 };
const ANKLE: Joint = { fold: [-0.5, 0.75], to: [0.3, 0, 0], pull: 7, thrash: 0, lie: [0.35, 0, 0], ease: 3 };
const ELBOW: Joint = { fold: [-2.45, -0.04], to: [-0.7, 0, 0], pull: 9, thrash: 0.5, lie: [-0.5, 0, 0], ease: 2.5 };

const JOINTS: (Joint | null)[] = [
  null,
  { cones: [{ on: norm(0, Math.cos(0.3), Math.sin(0.3)), its: UP, lo: 0, hi: 0.8 }], twist: 0.6, to: [0.25, 0, 0], pull: 85, thrash: 0.1, lie: [0.04, 0, 0], ease: 80 },
  { cones: [{ on: norm(0, Math.cos(0.1), Math.sin(0.1)), its: UP, lo: 0, hi: 0.75 }], twist: 1, to: [0.15, 0, 0], pull: 16, thrash: 0, lie: [0, 0, 0], ease: 6 },
  hipOf(1),
  hipOf(-1),
  KNEE,
  KNEE,
  ANKLE,
  ANKLE,
  shoulderOf(1),
  shoulderOf(-1),
  ELBOW,
  ELBOW,
];

/** Parts that would go through each other: which spots (by index, as `spotsOf` lists them) keep apart */
const SPOT = { hipL: 0, hipR: 1, belly: 2, shoulderL: 3, shoulderR: 4, head: 5, thighL: 6, kneeL: 7, thighR: 8, kneeR: 9, calfL: 10, ankleL: 11, calfR: 12, ankleR: 13, heelL: 14, toeL: 15, heelR: 16, toeR: 17, elbowL: 18, handL: 19, elbowR: 20, handR: 21 };
const APART: [number, number][] = [
  [SPOT.kneeL, SPOT.kneeR],
  [SPOT.calfL, SPOT.calfR],
  [SPOT.ankleL, SPOT.ankleR],
  [SPOT.kneeL, SPOT.calfR],
  [SPOT.kneeR, SPOT.calfL],
  [SPOT.toeL, SPOT.ankleR],
  [SPOT.toeR, SPOT.ankleL],
  [SPOT.elbowL, SPOT.belly],
  [SPOT.elbowR, SPOT.belly],
  [SPOT.elbowL, SPOT.hipL],
  [SPOT.elbowR, SPOT.hipR],
  [SPOT.handL, SPOT.belly],
  [SPOT.handR, SPOT.belly],
  [SPOT.handL, SPOT.hipL],
  [SPOT.handR, SPOT.hipR],
  [SPOT.handL, SPOT.hipR],
  [SPOT.handR, SPOT.hipL],
  [SPOT.handL, SPOT.shoulderR],
  [SPOT.handR, SPOT.shoulderL],
  [SPOT.handL, SPOT.head],
  [SPOT.handR, SPOT.head],
  [SPOT.handL, SPOT.thighL],
  [SPOT.handR, SPOT.thighR],
  [SPOT.kneeL, SPOT.belly],
  [SPOT.kneeR, SPOT.belly],
  [SPOT.kneeL, SPOT.shoulderL],
  [SPOT.kneeR, SPOT.shoulderR],
];

/* --- Put together ------------------------------------------------------------------------ */

/** Where each part hangs from, in the figure's own space, and its weight from there; its mass and its size */
function layout(b: Build): { at: Vec; com: Vec; mass: number; box: Vec }[] {
  const [hx, hy, hz] = b.hip;
  const [sx, sy, sz] = b.shoulder;
  const trunk = sy - hy - b.waist;
  const out = [
    { at: [0, hy, hz] as Vec, com: [0, 0.03, 0] as Vec, mass: 11, box: [0.32, 0.2, 0.2] as Vec },
    { at: [0, hy + b.waist, 0] as Vec, com: [0, trunk * 0.55, 0] as Vec, mass: 28, box: [0.36, trunk + 0.1, 0.22] as Vec },
    { at: b.neck, com: [0, 0.12, 0.01] as Vec, mass: 5, box: [0.18, 0.26, 0.2] as Vec },
  ];
  const pair = (at: Vec, com: Vec, mass: number, box: Vec) => {
    out.push({ at, com, mass, box }, { at: [-at[0], at[1], at[2]], com, mass, box });
  };
  pair([hx, hy, hz], [0, -b.thigh * 0.45, 0], 8, [0.15, b.thigh, 0.15]);
  pair([hx, hy - b.thigh, hz], [0, -b.shin * 0.45, 0], 3.6, [0.1, b.shin, 0.1]);
  pair([hx, hy - b.thigh - b.shin, hz], [0, -0.04, 0.05], 1.1, [0.09, 0.08, 0.26]);
  pair([sx, sy, sz], [0, -b.upper * 0.48, 0], 2.3, [0.09, b.upper, 0.09]);
  pair([sx, sy - b.upper, sz], [0, -b.fore * 0.55, 0], 1.7, [0.07, b.fore + 0.16, 0.07]);
  return out;
}

/** Where a body touches things, from each part's joint (figure of size 1), in SPOT's order */
function spotsOf(b: Build): [number, Vec, number][] {
  const ankle = b.hip[1] - b.thigh - b.shin;
  const trunk = b.shoulder[1] - b.hip[1] - b.waist;
  const { hip, thigh, shin, upper, fore } = b;
  const sole = -(ankle - 0.032);
  return [
    [Part.Hips, [hip[0] * 0.85, 0, 0], 0.105],
    [Part.Hips, [-hip[0] * 0.85, 0, 0], 0.105],
    [Part.Chest, [0, 0.07, 0], 0.115],
    [Part.Chest, [0.085, trunk - 0.07, 0], 0.105],
    [Part.Chest, [-0.085, trunk - 0.07, 0], 0.105],
    [Part.Head, [0, 0.14, 0.015], 0.105],
    [Part.ThighL, [0, -thigh * 0.5, 0], 0.075],
    [Part.ThighL, [0, -thigh, 0], 0.058],
    [Part.ThighR, [0, -thigh * 0.5, 0], 0.075],
    [Part.ThighR, [0, -thigh, 0], 0.058],
    [Part.ShinL, [0, -shin * 0.45, -0.005], 0.05],
    [Part.ShinL, [0, -shin, 0], 0.042],
    [Part.ShinR, [0, -shin * 0.45, -0.005], 0.05],
    [Part.ShinR, [0, -shin, 0], 0.042],
    [Part.FootL, [0, sole, -0.05], 0.032],
    [Part.FootL, [0, sole, 0.14], 0.032],
    [Part.FootR, [0, sole, -0.05], 0.032],
    [Part.FootR, [0, sole, 0.14], 0.032],
    [Part.ArmL, [0, -upper, 0], 0.045],
    [Part.ForeL, [0, -fore - 0.07, 0], 0.045],
    [Part.ArmR, [0, -upper, 0], 0.045],
    [Part.ForeR, [0, -fore - 0.07, 0], 0.045],
  ];
}

const qmul = (out: number[], ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number) => {
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
};
const Q = [0, 0, 0, 1];

/** Someone let go of, held as they are, at (vx, vy, vz) */
export function letGo(build: Build, size: number, from: Stance, vx: number, vy: number, vz: number, seed = Math.random()): Ragdoll {
  const parts = layout(build);
  const bodies: Body[] = [];
  /** where each part's joint has got to */
  const pivots: Vec[] = [];
  for (let i = 0; i < PARTS; i++) {
    const p = parts[i];
    const k = i * 4;
    const [bx, by, bz] = p.box;
    const m = (p.mass / 12) * size * size;
    // (long thin things given a bit more to turn about their length than
    // they have: a forearm spinning like a drill helps nobody)
    const least = ((bx * bx + by * by + bz * bz) / 2) * 0.35;
    const b: Body = {
      x: 0,
      y: 0,
      z: 0,
      qx: from.turns[k],
      qy: from.turns[k + 1],
      qz: from.turns[k + 2],
      qw: from.turns[k + 3],
      vx,
      vy,
      vz,
      wx: 0,
      wy: 0,
      wz: 0,
      px: 0,
      py: 0,
      pz: 0,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      im: 1 / p.mass,
      ix: 1 / (m * Math.max(least, by * by + bz * bz)),
      iy: 1 / (m * Math.max(least, bx * bx + bz * bz)),
      iz: 1 / (m * Math.max(least, bx * bx + by * by)),
      cx: p.com[0] * size,
      cy: p.com[1] * size,
      cz: p.com[2] * size,
      ax: 0,
      ay: 0,
      az: 0,
    };
    let at: Vec = [from.x, from.y, from.z];
    if (i > 0) {
      const h = bodies[PARENT[i]];
      const hp = parts[PARENT[i]];
      const to = pivots[PARENT[i]];
      qmul(Q, h.qx, h.qy, h.qz, h.qw, b.qx, b.qy, b.qz, b.qw);
      [b.qx, b.qy, b.qz, b.qw] = Q;
      const dx = (p.at[0] - hp.at[0]) * size;
      const dy = (p.at[1] - hp.at[1]) * size;
      const dz = (p.at[2] - hp.at[2]) * size;
      const v = turn(h, dx, dy, dz);
      at = [to[0] + v.x, to[1] + v.y, to[2] + v.z];
      b.ax = dx - h.cx;
      b.ay = dy - h.cy;
      b.az = dz - h.cz;
    }
    pivots.push(at);
    const v = turn(b, b.cx, b.cy, b.cz);
    b.x = at[0] + v.x;
    b.y = at[1] + v.y;
    b.z = at[2] + v.z;
    bodies.push(b);
  }
  const spots = spotsOf(build).map(([part, [x, y, z], r]): Spot => {
    const b = bodies[part];
    return { part, x: x * size - b.cx, y: y * size - b.cy, z: z * size - b.cz, r: r * size, nx: 0, ny: 1, nz: 0, d: -Infinity, walled: false, mx: 0, mz: 0, md: 0 };
  });
  return { bodies, spots, build, size, t: 0, grounded: 0, still: 0, tone: 1, seed, thud: 0, settled: false };
}

/** Where they are and how they're lying, into `out` */
export function stanceOf(r: Ragdoll, out: Stance): Stance {
  const h = r.bodies[0];
  const v = turn(h, -h.cx, -h.cy, -h.cz);
  out.x = h.x + v.x;
  out.y = h.y + v.y;
  out.z = h.z + v.z;
  for (let i = 0; i < PARTS; i++) {
    const b = r.bodies[i];
    if (i === 0) {
      Q[0] = b.qx;
      Q[1] = b.qy;
      Q[2] = b.qz;
      Q[3] = b.qw;
    } else {
      const p = r.bodies[PARENT[i]];
      qmul(Q, -p.qx, -p.qy, -p.qz, p.qw, b.qx, b.qy, b.qz, b.qw);
    }
    out.turns.set(Q, i * 4);
  }
  return out;
}

/** Add to how fast a part's going (m/s) */
export function push(r: Ragdoll, part: number, vx: number, vy: number, vz: number) {
  const b = r.bodies[part];
  b.vx += vx;
  b.vy += vy;
  b.vz += vz;
  wake(r);
}

/** Turn the whole of them over, on top of however they're moving: (wx, wy, wz) rad/s about their hips */
export function tumble(r: Ragdoll, wx: number, wy: number, wz: number) {
  const h = r.bodies[0];
  for (const b of r.bodies) {
    const x = b.x - h.x;
    const y = b.y - h.y;
    const z = b.z - h.z;
    b.vx += wy * z - wz * y;
    b.vy += wz * x - wx * z;
    b.vz += wx * y - wy * x;
    b.wx += wx;
    b.wy += wy;
    b.wz += wz;
  }
  wake(r);
}

/** Not lying still any more */
export function wake(r: Ragdoll) {
  r.settled = false;
  r.still = 0;
  r.grounded = Math.min(r.grounded, 0.6);
}

/* --- What's round them ---------------------------------------------------------------------- */

/** How far apart the ground's felt for its slope (m), and the steepest it's believed to be: past that it's a kerb */
const FEEL = 0.22;
const STEEPEST = 1.3;

/** The ground under each spot, and any wall it's coming up to, for this frame */
function feel(r: Ragdoll, around: Around, dt: number) {
  for (const s of r.spots) {
    const b = r.bodies[s.part];
    const v = turn(b, s.x, s.y, s.z);
    const x = b.x + v.x;
    const y = b.y + v.y;
    const z = b.z + v.z;
    const low = y - s.r;
    const h = around.floor(x, z, low);
    let sx = 0;
    let sz = 0;
    // (the slope only once it's near enough to matter)
    if (low - h < 1.2) {
      sx = (around.floor(x + FEEL, z, low) - h) / FEEL;
      sz = (around.floor(x, z + FEEL, low) - h) / FEEL;
      if (Math.abs(sx) > STEEPEST) sx = 0;
      if (Math.abs(sz) > STEEPEST) sz = 0;
    }
    const n = 1 / Math.hypot(sx, 1, sz);
    s.nx = -sx * n;
    s.ny = n;
    s.nz = -sz * n;
    s.d = s.nx * x + s.ny * h + s.nz * z;

    // a wall: where it'll be by the end of the frame, and a body's width on
    s.walled = false;
    const ex = x + b.vx * dt;
    const ez = z + b.vz * dt;
    const out = s.r + 0.03;
    let wx = 0;
    let wz = 0;
    let hits = 0;
    for (let k = 0; k < 8; k++) {
      const c = Math.cos((k * Math.PI) / 4);
      const e = Math.sin((k * Math.PI) / 4);
      if (around.wall(ex + c * out, y, ez + e * out)) {
        wx -= c;
        wz -= e;
        hits++;
      }
    }
    if (!hits) continue;
    let l = Math.hypot(wx, wz);
    if (l < 0.2) {
      // (all the way in: back the way it came)
      wx = -b.vx;
      wz = -b.vz;
      l = Math.hypot(wx, wz);
      if (l < 0.2) continue;
    }
    wx /= l;
    wz /= l;
    // how far along that the wall's face is: felt for from inside it
    let inside = -out;
    let clear = 0.6;
    if (around.wall(ex + wx * clear, y, ez + wz * clear)) clear = 1.6;
    for (let k = 0; k < 7; k++) {
      const mid = (inside + clear) / 2;
      if (around.wall(ex + wx * mid, y, ez + wz * mid)) inside = mid;
      else clear = mid;
    }
    s.walled = true;
    s.mx = wx;
    s.mz = wz;
    s.md = wx * (ex + wx * clear) + wz * (ez + wz * clear);
  }
}

/* --- Going ------------------------------------------------------------------------------------- */

const touches: Touching[] = [];
let touched = 0;
/** Push a spot out of something, `deep` into it, and note it down */
function outOf(r: Ragdoll, s: Spot, nx: number, ny: number, nz: number, deep: number, h: number, sx: number, sz: number, grip: number, bounce: number) {
  const b = r.bodies[s.part];
  const v = turn(b, s.x, s.y, s.z);
  const rx = v.x - nx * s.r;
  const ry = v.y - ny * s.r;
  const rz = v.z - nz * s.r;
  const w = gives(b, rx, ry, rz, nx, ny, nz);
  // how fast it was coming in, before it was stopped
  const coming = nx * (b.vx + b.wy * rz - b.wz * ry - sx) + ny * (b.vy + b.wz * rx - b.wx * rz) + nz * (b.vz + b.wx * ry - b.wy * rx - sz);
  // (something they're found well inside of lets them out gently, not like a cork)
  const p = Math.min(deep, Math.max(0, -coming) * h + 5 * h) / w;
  shove(b, rx, ry, rz, nx * p, ny * p, nz * p);
  const t = (touches[touched] ??= {} as Touching);
  touched++;
  t.part = s.part;
  t.rx = rx;
  t.ry = ry;
  t.rz = rz;
  t.nx = nx;
  t.ny = ny;
  t.nz = nz;
  t.push = p;
  t.coming = coming;
  t.sx = sx;
  t.sz = sz;
  t.grip = grip;
  t.bounce = bounce;
  // (the trunk and the head coming down are what's heard)
  if (s.part <= Part.Head) r.thud = Math.max(r.thud, -coming);
}

/** The joint's two halves brought together */
function pin(r: Ragdoll, i: number) {
  const b = r.bodies[i];
  const a = r.bodies[PARENT[i]];
  let v = turn(a, b.ax, b.ay, b.az);
  const ax = v.x;
  const ay = v.y;
  const az = v.z;
  v = turn(b, -b.cx, -b.cy, -b.cz);
  const bx = v.x;
  const by = v.y;
  const bz = v.z;
  let dx = b.x + bx - a.x - ax;
  let dy = b.y + by - a.y - ay;
  let dz = b.z + bz - a.z - az;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-9) return;
  dx /= d;
  dy /= d;
  dz /= d;
  const p = d / (gives(a, ax, ay, az, dx, dy, dz) + gives(b, bx, by, bz, dx, dy, dz));
  shove(a, ax, ay, az, dx * p, dy * p, dz * p);
  shove(b, bx, by, bz, -dx * p, -dy * p, -dz * p);
}

/** Kept to where that joint goes, and pulled by the muscles */
function limit(r: Ragdoll, i: number, h: number, firm: number) {
  const j = JOINTS[i]!;
  const b = r.bodies[i];
  const a = r.bodies[PARENT[i]];
  const soft = (1 - firm) * 4;
  if (j.fold) {
    // the two halves' hinges in line
    let v = turn(a, 1, 0, 0);
    const hx = v.x;
    const hy = v.y;
    const hz = v.z;
    v = turn(b, 1, 0, 0);
    let nx = hy * v.z - hz * v.y;
    let ny = hz * v.x - hx * v.z;
    let nz = hx * v.y - hy * v.x;
    const s = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (s > 1e-6) {
      nx /= s;
      ny /= s;
      nz /= s;
      twistApart(a, b, nx, ny, nz, Math.atan2(s, hx * v.x + hy * v.y + hz * v.z), soft);
    }
    // and folded no further than it goes, either way
    v = turn(a, 0, -1, 0);
    const px = v.x;
    const py = v.y;
    const pz = v.z;
    v = turn(b, 0, -1, 0);
    const at = Math.atan2((py * v.z - pz * v.y) * hx + (pz * v.x - px * v.z) * hy + (px * v.y - py * v.x) * hz, px * v.x + py * v.y + pz * v.z);
    const [lo, hi] = j.fold;
    // (past straight the wrong way round is past `hi`, or `lo`, whichever it's nearer)
    const over = at > hi ? at - hi : at < lo ? at - lo : 0;
    if (over) twistApart(a, b, hx, hy, hz, over, soft);
  }
  if (j.cones) {
    for (const c of j.cones) {
      let v = turn(a, c.on[0], c.on[1], c.on[2]);
      const px = v.x;
      const py = v.y;
      const pz = v.z;
      v = turn(b, c.its[0], c.its[1], c.its[2]);
      let nx = py * v.z - pz * v.y;
      let ny = pz * v.x - px * v.z;
      let nz = px * v.y - py * v.x;
      const s = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (s < 1e-6) continue;
      const at = Math.atan2(s, px * v.x + py * v.y + pz * v.z);
      const over = at > c.hi ? at - c.hi : at < c.lo ? at - c.lo : 0;
      if (!over) continue;
      nx /= s;
      ny /= s;
      nz /= s;
      twistApart(a, b, nx, ny, nz, over, soft);
    }
  }
  if (j.twist) {
    // about its own length: the two halves' x, square to the way between them
    let v = turn(a, 0, 1, 0);
    let nx = v.x;
    let ny = v.y;
    let nz = v.z;
    v = turn(b, 0, 1, 0);
    nx += v.x;
    ny += v.y;
    nz += v.z;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    // (folded right back on itself, there's no saying)
    if (l > 0.35) {
      nx /= l;
      ny /= l;
      nz /= l;
      v = turn(a, 1, 0, 0);
      let k = v.x * nx + v.y * ny + v.z * nz;
      const ux = v.x - nx * k;
      const uy = v.y - ny * k;
      const uz = v.z - nz * k;
      v = turn(b, 1, 0, 0);
      k = v.x * nx + v.y * ny + v.z * nz;
      const wx = v.x - nx * k;
      const wy = v.y - ny * k;
      const wz = v.z - nz * k;
      const at = Math.atan2((uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz, ux * wx + uy * wy + uz * wz);
      const over = at > j.twist ? at - j.twist : at < -j.twist ? at + j.twist : 0;
      if (over) twistApart(a, b, nx, ny, nz, over * Math.min(1, (l - 0.35) * 2), soft);
    }
  }
  // the muscles: toward how anyone falls, and thrashing about it; and down,
  // easing out of the heap
  const w = r.t * (6.5 + 1.5 * Math.sin(i * 2.1)) + r.seed * 40 + i * 1.9;
  const t = r.tone;
  const rx = j.lie[0] + (j.to[0] + j.thrash * Math.sin(w) - j.lie[0]) * t;
  const rz = j.lie[2] + (j.to[2] + j.thrash * 0.4 * Math.sin(w * 0.73 + 1) * Math.sign(j.to[2]) - j.lie[2]) * t;
  const cx = Math.cos(rx / 2);
  const sx = Math.sin(rx / 2);
  const cz = Math.cos(rz / 2);
  const sz = Math.sin(rz / 2);
  qmul(Q, a.qx, a.qy, a.qz, a.qw, sx * cz, -sx * sz, cx * sz, cx * cz);
  qmul(Q, Q[0], Q[1], Q[2], Q[3], -b.qx, -b.qy, -b.qz, b.qw);
  const s = Q[3] < 0 ? -2 : 2;
  const ex = Q[0] * s;
  const ey = Q[1] * s;
  const ez = Q[2] * s;
  const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
  const pull = j.pull * t + j.ease * (1 - t) * Math.min(1, r.grounded * 2.5);
  if (e > 1e-5 && pull > 0.01) twistApart(a, b, ex / e, ey / e, ez / e, -e, 1 / (pull * h * h));
}

/** Two of their own spots kept from going through each other */
function apart(r: Ragdoll, i: number, k: number) {
  const s = r.spots[i];
  const q = r.spots[k];
  const a = r.bodies[s.part];
  const b = r.bodies[q.part];
  let v = turn(a, s.x, s.y, s.z);
  const ax = v.x;
  const ay = v.y;
  const az = v.z;
  v = turn(b, q.x, q.y, q.z);
  const bx = v.x;
  const by = v.y;
  const bz = v.z;
  let dx = a.x + ax - b.x - bx;
  let dy = a.y + ay - b.y - by;
  let dz = a.z + az - b.z - bz;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const need = (s.r + q.r) * 0.92;
  if (d >= need || d < 1e-5) return;
  dx /= d;
  dy /= d;
  dz /= d;
  // (a little at a time: they may have been let go of with a hand in a pocket)
  const p = ((need - d) * 0.2) / (gives(a, ax, ay, az, dx, dy, dz) + gives(b, bx, by, bz, dx, dy, dz));
  shove(a, ax, ay, az, dx * p, dy * p, dz * p);
  shove(b, bx, by, bz, -dx * p, -dy * p, -dz * p);
}

/** A spot against something with flat sides: out by the nearest of them */
function against(r: Ragdoll, s: Spot, o: Hull, back: number, h: number) {
  const b = r.bodies[s.part];
  const v = turn(b, s.x, s.y, s.z);
  // (where it had got to by this small step)
  const dx = b.x + v.x - (o.x - o.vx * back);
  const dy = b.y + v.y - o.y;
  const dz = b.z + v.z - (o.z - o.vz * back);
  if (dx * dx + dz * dz > (o.reach + s.r) * (o.reach + s.r)) return;
  const ahead = dx * o.fx + dz * o.fz;
  const left = dx * o.fz - dz * o.fx;
  let best = -Infinity;
  let side: [number, number, number, number] | null = null;
  for (const p of o.sides) {
    const d = p[0] * ahead + p[1] * dy + p[2] * left - p[3] - s.r;
    if (d >= 0) return;
    if (d > best) {
      best = d;
      side = p;
    }
  }
  if (!side) return;
  outOf(r, s, side[0] * o.fx + side[2] * o.fz, side[1], side[0] * o.fz - side[2] * o.fx, -best, h, o.vx, o.vz, SLICK, 0.25);
}

/** A spot against a trunk or a post */
function round(r: Ragdoll, s: Spot, o: Pole, h: number) {
  const b = r.bodies[s.part];
  const v = turn(b, s.x, s.y, s.z);
  if (b.y + v.y > o.top) return;
  const dx = b.x + v.x - o.x;
  const dz = b.z + v.z - o.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const need = o.r + s.r;
  if (d >= need || d < 1e-5) return;
  outOf(r, s, dx / d, 0, dz / d, need - d, h, 0, 0, 0.4, 0.2);
}

/** On by dt */
export function stepRagdoll(r: Ragdoll, dt: number, around: Around) {
  r.thud = 0;
  if (r.settled || dt <= 0) return;
  const steps = Math.min(MOST_STEPS, Math.max(1, Math.ceil(dt / SMALL - 1e-6)));
  const h = dt / steps;
  feel(r, around, dt);
  const { bodies, spots } = r;
  let onGround = false;
  for (let n = 0; n < steps; n++) {
    r.t += h;
    touched = 0;
    // let go of gently: someone in the middle of a kickflip isn't snapped
    // into a shape a body can be in, they come round to it
    const firm = Math.min(1, r.t / 0.12);
    // (rolling about on the ground wears off; through the air hardly)
    const slow = Math.exp(-h * (0.02 + (r.grounded > 0 ? 0.8 : 0) + 3.5 * Math.max(0, r.grounded - LONG_ENOUGH)));
    const calm = Math.exp(-h * (0.25 + (r.grounded > 0 ? 2.2 : 0) + 7 * Math.max(0, r.grounded - LONG_ENOUGH)));
    for (const b of bodies) {
      b.px = b.x;
      b.py = b.y;
      b.pz = b.z;
      b.ox = b.qx;
      b.oy = b.qy;
      b.oz = b.qz;
      b.ow = b.qw;
      b.vy -= GRAVITY * h;
      b.vx *= slow;
      b.vy *= slow;
      b.vz *= slow;
      b.wx *= calm;
      b.wy *= calm;
      b.wz *= calm;
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      if (v > TOP_SPEED) {
        b.vx *= TOP_SPEED / v;
        b.vy *= TOP_SPEED / v;
        b.vz *= TOP_SPEED / v;
      }
      const w = Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
      if (w > TOP_SPIN) {
        b.wx *= TOP_SPIN / w;
        b.wy *= TOP_SPIN / w;
        b.wz *= TOP_SPIN / w;
      }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.z += b.vz * h;
      spinBy(b, b.wx * h, b.wy * h, b.wz * h);
    }

    for (let i = 1; i < PARTS; i++) limit(r, i, h, firm);
    for (const [i, k] of APART) apart(r, i, k);
    for (let i = 1; i < PARTS; i++) pin(r, i);
    for (let i = PARTS - 1; i > 0; i--) pin(r, i);

    const back = dt - (n + 1) * h;
    let down = false;
    for (const s of spots) {
      const b = bodies[s.part];
      const v = turn(b, s.x, s.y, s.z);
      const x = b.x + v.x;
      const y = b.y + v.y;
      const z = b.z + v.z;
      const d = s.nx * x + s.ny * y + s.nz * z - s.d - s.r;
      if (d < 0) {
        outOf(r, s, s.nx, s.ny, s.nz, -d, h, 0, 0, GRIP, BOUNCE);
        if (s.part <= Part.Head) down = true;
      }
      if (s.walled) {
        const e = s.mx * x + s.mz * z - s.md - s.r;
        if (e < 0) outOf(r, s, s.mx, 0, s.mz, -e, h, 0, 0, 0.4, 0.2);
      }
      for (const o of around.poles) round(r, s, o, h);
      for (const o of around.hulls) against(r, s, o, back, h);
    }
    if (down) onGround = true;

    // the speeds, from where everything ended up
    for (const b of bodies) {
      b.vx = (b.x - b.px) / h;
      b.vy = (b.y - b.py) / h;
      b.vz = (b.z - b.pz) / h;
      qmul(Q, b.qx, b.qy, b.qz, b.qw, -b.ox, -b.oy, -b.oz, b.ow);
      const s = (Q[3] < 0 ? -2 : 2) / h;
      b.wx = Q[0] * s;
      b.wy = Q[1] * s;
      b.wz = Q[2] * s;
    }
    // and what they touched: off it no faster than it bounces them, and held back along it
    for (let i = 0; i < touched; i++) {
      const t = touches[i];
      const b = bodies[t.part];
      const { rx, ry, rz, nx, ny, nz } = t;
      let ux = b.vx + b.wy * rz - b.wz * ry - t.sx;
      let uy = b.vy + b.wz * rx - b.wx * rz;
      let uz = b.vz + b.wx * ry - b.wy * rx - t.sz;
      const un = ux * nx + uy * ny + uz * nz;
      const want = t.coming < -1 ? -t.coming * t.bounce : 0;
      const p = (want - un) / gives(b, rx, ry, rz, nx, ny, nz);
      kick(b, rx, ry, rz, nx * p, ny * p, nz * p);
      ux = b.vx + b.wy * rz - b.wz * ry - t.sx;
      uy = b.vy + b.wz * rx - b.wx * rz;
      uz = b.vz + b.wx * ry - b.wy * rx - t.sz;
      const k = ux * nx + uy * ny + uz * nz;
      ux -= nx * k;
      uy -= ny * k;
      uz -= nz * k;
      const along = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (along < 1e-6) continue;
      ux /= along;
      uy /= along;
      uz /= along;
      const hold = Math.min((t.grip * t.push) / h, along / gives(b, rx, ry, rz, ux, uy, uz));
      kick(b, rx, ry, rz, -ux * hold, -uy * hold, -uz * hold);
    }
    // the joints aren't oiled: what one part does the next is dragged into
    const drag = Math.min(0.5, h * (r.grounded > 0 ? 9 : 4));
    for (let i = 1; i < PARTS; i++) {
      const b = bodies[i];
      const a = bodies[PARENT[i]];
      const dx = b.wx - a.wx;
      const dy = b.wy - a.wy;
      const dz = b.wz - a.wz;
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-6) continue;
      const nx = dx / l;
      const ny = dy / l;
      const nz = dz / l;
      let v = heft(a, nx, ny, nz);
      const ax = v.x;
      const ay = v.y;
      const az = v.z;
      v = heft(b, nx, ny, nz);
      const p = (l * drag) / (nx * (ax + v.x) + ny * (ay + v.y) + nz * (az + v.z));
      b.wx -= v.x * p;
      b.wy -= v.y * p;
      b.wz -= v.z * p;
      a.wx += ax * p;
      a.wy += ay * p;
      a.wz += az * p;
    }
    if (down) r.grounded += h;
  }

  // slack once they've come down hard, or been down a moment
  const slack = r.thud > 2.5 ? 0.25 : onGround ? Math.max(0, r.tone - dt * 1.6) : r.tone;
  r.tone = Math.min(r.tone, slack);

  // lying still: every part of them slow, for a moment, on the ground
  let fastest = 0;
  for (const b of bodies) fastest = Math.max(fastest, Math.hypot(b.vx, b.vy, b.vz) + 0.12 * Math.hypot(b.wx, b.wy, b.wz));
  r.still = onGround && fastest < 0.4 ? r.still + dt : 0;
  if (r.still > 0.22 || r.grounded > LONG_ENOUGH + 1.6) {
    r.settled = true;
    for (const b of bodies) b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
  }
}

/* --- Reading them ------------------------------------------------------------------------------- */

/** How they're lying: which way along the ground from their hips to their
    head (a unit vector), and whether it's their back they're on (1) or
    their front (−1) */
export function lyingOf(r: Ragdoll): { hx: number; hz: number; back: 1 | -1 } {
  const c = r.bodies[Part.Chest];
  let v = turn(c, 0, 0, 1);
  const ahead = v.y;
  const fx = v.x;
  const fz = v.z;
  v = turn(c, 0, 1, 0);
  let hx = v.x;
  let hz = v.z;
  const l = Math.hypot(hx, hz);
  const back = ahead >= 0 ? 1 : -1;
  if (l < 0.15) {
    // (sat up, or stood on their head: along the way they face)
    const f = Math.hypot(fx, fz) || 1;
    hx = (-fx * back) / f;
    hz = (-fz * back) / f;
  } else {
    hx /= l;
    hz /= l;
  }
  return { hx, hz, back };
}

/** How upright the trunk is: 1 stood, 0 lying, −1 head down */
export const uprightOf = (r: Ragdoll) => turn(r.bodies[Part.Chest], 0, 1, 0).y;

/** Where a spot on them is (SPOT's order), and how big it is: for the tests */
export function spotAt(r: Ragdoll, i: number): [number, number, number, number] {
  const s = r.spots[i];
  const b = r.bodies[s.part];
  const v = turn(b, s.x, s.y, s.z);
  return [b.x + v.x, b.y + v.y, b.z + v.z, s.r];
}

/** How far apart the two halves of a part's joint have come (m), and how far it's folded or turned: for the tests */
export function gapAt(r: Ragdoll, i: number): number {
  const b = r.bodies[i];
  const a = r.bodies[PARENT[i]];
  let v = turn(a, b.ax, b.ay, b.az);
  const x = a.x + v.x;
  const y = a.y + v.y;
  const z = a.z + v.z;
  v = turn(b, -b.cx, -b.cy, -b.cz);
  return Math.hypot(b.x + v.x - x, b.y + v.y - y, b.z + v.z - z);
}

/** How far a knee, an ankle or an elbow is folded (rad) */
export function foldOf(r: Ragdoll, i: number): number {
  const b = r.bodies[i];
  const a = r.bodies[PARENT[i]];
  let v = turn(a, 1, 0, 0);
  const [hx, hy, hz] = [v.x, v.y, v.z];
  v = turn(a, 0, -1, 0);
  const [px, py, pz] = [v.x, v.y, v.z];
  v = turn(b, 0, -1, 0);
  return Math.atan2((py * v.z - pz * v.y) * hx + (pz * v.x - px * v.z) * hy + (px * v.y - py * v.x) * hz, px * v.x + py * v.y + pz * v.z);
}
