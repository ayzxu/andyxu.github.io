/* topple — Tartan Topple, a sprint down the stadium's track where you run
   the runner's legs yourself, two joints at a time. A and S swing the
   thighs (one forward as the other goes back), K and L the knees (one
   bends as the other straightens). Nothing else helps: the runner is a
   ragdoll of twelve stiff pieces pinned at loose, over-bendy joints. A key
   drives its joints slowly, against the weight of everything hung off
   them; let go and they lock where they are, until the load gets too much
   and they give. The head or the shoulders touching the track is a fall;
   the clock starts on your first key, and the 100 m ends at the track's
   real finish line.

   The physics is a small 2D position-based rigid-body solver (side on: x
   along the lane, y up), in many small steps: pins, angle limits, joint
   motors that chase a target angle with a torque they can't exceed, and
   round-ended limbs against the flat track with grip that sticks until it
   slips. Pure, for the tests; the scene lays the result along the lane. */

/* --- The body ------------------------------------------------------------------ */

export type Piece = {
  name: string;
  /** centre, angle (the piece's axis, from its near end to its far end) */
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  w: number;
  /** inverse mass and inverse moment of inertia */
  im: number;
  ii: number;
  /** half the length of its axis, and its radius (a capsule) */
  h: number;
  r: number;
  /** grip on the track */
  mu: number;
  /** where it was at the start of the step */
  px: number;
  py: number;
  pa: number;
};

type Joint = {
  a: number;
  b: number;
  /** the pin, along each piece's axis from its centre */
  la: number;
  lb: number;
  /** the angle between the two at rest (b's minus a's), and how far either
      way from it the joint goes */
  ref: number;
  lo: number;
  hi: number;
  /** the motor: the speed a key drives it at (0: holding), the most torque
      it has (N·m), and how stiff it is (N·m a radian) */
  speed: number;
  torque: number;
  stiff: number;
  /** the angle the motor's after; a key moves it, letting go leaves it */
  target: number;
};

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

/** Which pieces are on the near side (to the camera) */
export const NEAR_SIDE = new Set<number>([P.ThighR, P.CalfR, P.FootR, P.ArmR, P.ForeR]);

/** Sizes (m) and masses (kg): a runner about 1.8 m tall, 71 kg */
const SHAPE: { name: string; h: number; r: number; m: number; mu: number }[] = [
  { name: 'torso', h: 0.28, r: 0.13, m: 31, mu: 0.6 },
  { name: 'head', h: 0.03, r: 0.115, m: 5, mu: 0.6 },
  { name: 'thighR', h: 0.22, r: 0.075, m: 8.5, mu: 0.9 },
  { name: 'calfR', h: 0.22, r: 0.055, m: 4, mu: 0.9 },
  { name: 'footR', h: 0.1, r: 0.04, m: 1.2, mu: 1.1 },
  { name: 'thighL', h: 0.22, r: 0.075, m: 8.5, mu: 0.9 },
  { name: 'calfL', h: 0.22, r: 0.055, m: 4, mu: 0.9 },
  { name: 'footL', h: 0.1, r: 0.04, m: 1.2, mu: 1.1 },
  { name: 'armR', h: 0.14, r: 0.045, m: 2.3, mu: 0.6 },
  { name: 'foreR', h: 0.15, r: 0.04, m: 1.7, mu: 0.6 },
  { name: 'armL', h: 0.14, r: 0.045, m: 2.3, mu: 0.6 },
  { name: 'foreL', h: 0.15, r: 0.04, m: 1.7, mu: 0.6 },
];

/** The motors. Slow on purpose: a key swings a leg over half a second or
    so, and the swing carries on with its own weight. */
export const TUNE = {
  /** hips: driven speed (rad/s), the most torque (N·m), stiffness (N·m/rad) */
  hipSpeed: 3,
  hipTorque: 420,
  hipStiff: 4000,
  kneeSpeed: 3.5,
  kneeTorque: 320,
  kneeStiff: 3000,
  /** the arms swing against the thighs, weakly */
  shoulderSpeed: 3,
  shoulderTorque: 30,
  shoulderStiff: 300,
  /** ankles, neck and elbows: springs back to where they started */
  ankleTorque: 60,
  ankleStiff: 150,
  neckTorque: 30,
  neckStiff: 200,
  elbowTorque: 8,
  elbowStiff: 40,
  /** how quickly a joint's swing dies away on its own (1/s) */
  damp: 6,
  /** how far ahead of the joint a driven target may run (rad) */
  lead: 0.25,
};

const HALF_PI = Math.PI / 2;
const wrapAngle = (a: number) => {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  else if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
};

function joint(a: P, b: P, la: number, lb: number, ref: number, lo: number, hi: number, torque: number, stiff: number): Joint {
  return { a, b, la, lb, ref, lo, hi, speed: 0, torque, stiff, target: 0 };
}

/** The joints, by name, so the controls can find them */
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

/** The joints and how far they bend. Wider than a person's, on purpose:
    the hips split, the knees bend a little the wrong way, the ankles flap. */
function makeJoints(): Joint[] {
  const T = SHAPE[P.Torso];
  const th = SHAPE[P.ThighR].h;
  const ca = SHAPE[P.CalfR].h;
  const ft = SHAPE[P.FootR].h;
  const ar = SHAPE[P.ArmR].h;
  const fo = SHAPE[P.ForeR].h;
  const legs = (thigh: P, calf: P, foot: P) => [
    // hip: the thigh hangs opposite the torso; forward is positive
    joint(P.Torso, thigh, -T.h - 0.04, -th, -Math.PI, -1.3, 2.2, TUNE.hipTorque, TUNE.hipStiff),
    // knee: bends back (negative), and a little past straight
    joint(thigh, calf, th, -ca, 0, -2.7, 0.35, TUNE.kneeTorque, TUNE.kneeStiff),
    // ankle: the foot at right angles to the calf, floppy
    joint(calf, foot, ca + 0.01, -ft + 0.05, HALF_PI, -0.6, 0.7, TUNE.ankleTorque, TUNE.ankleStiff),
  ];
  const arm = (upper: P, fore: P) => [
    joint(P.Torso, upper, T.h - 0.02, -ar, -Math.PI, -1.6, 3.0, TUNE.shoulderTorque, TUNE.shoulderStiff),
    joint(upper, fore, ar, -fo, 0, 0, 2.5, TUNE.elbowTorque, TUNE.elbowStiff),
  ];
  return [
    joint(P.Torso, P.Head, T.h + 0.02, -0.15, 0, -0.55, 0.55, TUNE.neckTorque, TUNE.neckStiff),
    ...legs(P.ThighR, P.CalfR, P.FootR),
    ...legs(P.ThighL, P.CalfL, P.FootL),
    ...arm(P.ArmR, P.ForeR),
    ...arm(P.ArmL, P.ForeL),
  ];
}

/** Where each piece's near and far ends are */
export function ends(p: Piece): [number, number, number, number] {
  const c = Math.cos(p.a) * p.h;
  const s = Math.sin(p.a) * p.h;
  return [p.x - c, p.y - s, p.x + c, p.y + s];
}

/** Lay the pieces out from the torso along the joints' rest angles (plus
    the offsets given), each pin matched up */
function pose(bodies: Piece[], joints: Joint[], torso: { x: number; y: number; a: number }, bend: Partial<Record<J, number>>) {
  const t = bodies[P.Torso];
  t.x = torso.x;
  t.y = torso.y;
  t.a = torso.a;
  // the joints are listed parent first
  joints.forEach((j, i) => {
    const A = bodies[j.a];
    const B = bodies[j.b];
    B.a = A.a + j.ref + (bend[i as J] ?? 0);
    const ax = A.x + Math.cos(A.a) * j.la;
    const ay = A.y + Math.sin(A.a) * j.la;
    B.x = ax - Math.cos(B.a) * j.lb;
    B.y = ay - Math.sin(B.a) * j.lb;
  });
  for (const b of bodies) b.vx = b.vy = b.w = 0;
}


/* --- The run ------------------------------------------------------------------- */

/** The race: 100 m */
export const RACE = 100;
/** Steps a second, and small steps a step */
const HZ = 120;
const SUB = 10;
const G = 9.81;

export type Keys = { a: boolean; s: boolean; k: boolean; l: boolean };

export type Phase = 'ready' | 'run' | 'down' | 'won';

export type Runner = {
  bodies: Piece[];
  joints: Joint[];
  phase: Phase;
  /** seconds since the first key */
  time: number;
  /** what fell: the head, the shoulders */
  fell: string | null;
  /** pieces touching the track, last step (for footfall sounds) */
  touching: boolean[];
  /** footfalls and thumps since the scene last listened: [piece, how hard] */
  hits: [number, number][];
  /** leftover time, for the fixed steps */
  carry: number;
  /** where the torso started */
  x0: number;
};

export function newRunner(): Runner {
  const bodies: Piece[] = SHAPE.map((s) => {
    const len = 2 * (s.h + s.r);
    const I = (s.m * (len * len + 4 * s.r * s.r)) / 12;
    return { name: s.name, x: 0, y: 0, a: 0, vx: 0, vy: 0, w: 0, im: 1 / s.m, ii: 1 / I, h: s.h, r: s.r, mu: s.mu, px: 0, py: 0, pa: 0 };
  });
  const joints = makeJoints();
  const r: Runner = { bodies, joints, phase: 'ready', time: 0, fell: null, touching: bodies.map(() => false), hits: [], carry: 0, x0: 0 };
  // standing, in a runner's set: the right leg a little forward
  pose(bodies, joints, { x: 0, y: 0, a: HALF_PI }, {
    [J.HipR]: 0.22,
    [J.KneeR]: -0.12,
    [J.HipL]: -0.18,
    [J.KneeL]: -0.08,
    [J.AnkleR]: 0.12,
    [J.AnkleL]: -0.06,
    [J.ShoulderR]: -0.25,
    [J.ShoulderL]: 0.3,
    [J.ElbowR]: 0.5,
    [J.ElbowL]: 0.6,
  } as Partial<Record<J, number>>);
  // stood on the track: the lowest point at y = 0
  let low = Infinity;
  for (const b of bodies) {
    const [, y0, , y1] = ends(b);
    low = Math.min(low, y0 - b.r, y1 - b.r);
  }
  for (const b of bodies) b.y -= low;
  // every motor holds the pose it starts in
  joints.forEach((j, i) => (j.target = jointAngle(r, i)));
  r.x0 = bodies[P.Torso].x;
  return r;
}

/** How far the runner's gone (the torso's centre), metres */
export const distance = (r: Runner) => r.bodies[P.Torso].x - r.x0;

/** The keys to the motors. A: right thigh forward, left back; S: the
    other way. K: right knee bends, left straightens; L: the other way.
    The arms swing against the thighs. Both of a pair, or neither: they
    hold where they are. */
function drive(r: Runner, k: Keys) {
  const j = r.joints;
  const thigh = (k.a ? 1 : 0) - (k.s ? 1 : 0);
  const knee = (k.k ? 1 : 0) - (k.l ? 1 : 0);
  j[J.HipR].speed = thigh * TUNE.hipSpeed;
  j[J.HipL].speed = -thigh * TUNE.hipSpeed;
  j[J.ShoulderR].speed = -thigh * TUNE.shoulderSpeed;
  j[J.ShoulderL].speed = thigh * TUNE.shoulderSpeed;
  j[J.KneeR].speed = -knee * TUNE.kneeSpeed;
  j[J.KneeL].speed = knee * TUNE.kneeSpeed;
}

const anyKey = (k: Keys) => k.a || k.s || k.k || k.l;

/** Run the physics on by `dt` seconds with these keys down */
export function stepRunner(r: Runner, keys: Keys, dt: number) {
  if (r.phase === 'ready' && anyKey(keys)) r.phase = 'run';
  // on the line, set and still until the first key
  if (r.phase === 'ready') return;
  drive(r, keys);
  r.carry = Math.min(r.carry + dt, 0.1);
  const h = 1 / HZ;
  while (r.carry >= h) {
    r.carry -= h;
    if (r.phase === 'run') r.time += h;
    const was = r.touching.slice();
    const hard = r.bodies.map(() => 0);
    const on = r.bodies.map(() => false);
    for (let n = 0; n < SUB; n++) substep(r, h / SUB, on, hard);
    // footfalls: a foot (or a knee, or anything) newly on the track
    on.forEach((t, i) => {
      if (t && !was[i]) r.hits.push([i, hard[i]]);
      r.touching[i] = t;
    });
    if (r.hits.length > 16) r.hits.splice(0, r.hits.length - 16);
    judge(r);
  }
}

/** Fell (head or shoulders on the track), or over the line */
function judge(r: Runner) {
  if (r.phase !== 'run') return;
  const head = r.bodies[P.Head];
  const t = r.bodies[P.Torso];
  const [, , , neckY] = ends(t);
  if (head.y - head.r < 0.004) r.fell = 'head';
  else if (neckY - t.r < 0.004) r.fell = 'shoulders';
  if (r.fell) r.phase = 'down';
  else if (distance(r) >= RACE) r.phase = 'won';
}

/** A touch on the track this small step: which piece, where (from its
    centre, at the step's start), and how hard it was pushed out */
type Contact = { b: number; e: number; n: number };

function substep(r: Runner, h: number, on: boolean[], hard: number[]) {
  const B = r.bodies;
  const limp = r.phase === 'down';
  // move everything on, under gravity, and remember where it was
  for (const b of B) {
    b.px = b.x;
    b.py = b.y;
    b.pa = b.a;
    b.vy -= G * h;
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.a += b.w * h;
  }

  // the motors and the limits, then the pins
  for (const j of r.joints) {
    const A = B[j.a];
    const C = B[j.b];
    const wsum = A.ii + C.ii;
    let rel = wrapAngle(C.a - A.a - j.ref);
    // the motor: a key walks the target on (not far ahead of the joint);
    // no key leaves it where it is
    if (!limp && j.speed !== 0) {
      j.target += j.speed * h;
      j.target = Math.max(rel - TUNE.lead, Math.min(rel + TUNE.lead, j.target));
      j.target = Math.max(j.lo, Math.min(j.hi, j.target));
    }
    {
      const torque = limp ? 2 : j.torque;
      const alpha = 1 / (j.stiff * h * h);
      let l = -(rel - j.target) / (wsum + alpha);
      const max = torque * h * h;
      if (Math.abs(l) > max) {
        // too much for it: it gives, and holds again where it ends up
        l = Math.sign(l) * max;
        const after = rel + wsum * l;
        j.target = after + Math.max(-0.02, Math.min(0.02, j.target - after));
      }
      A.a -= A.ii * l;
      C.a += C.ii * l;
      rel += wsum * l;
    }
    // the limits, hard
    const c = rel < j.lo ? rel - j.lo : rel > j.hi ? rel - j.hi : 0;
    if (c) {
      const l = -c / wsum;
      A.a -= A.ii * l;
      C.a += C.ii * l;
    }
  }
  for (let it = 0; it < 2; it++) for (const j of r.joints) pin(B[j.a], B[j.b], j.la, j.lb);

  // the track: each round end pushed up out of it, and held by its grip
  const contacts: Contact[] = [];
  B.forEach((b, i) => {
    for (const e of [-b.h, b.h]) {
      const ca = Math.cos(b.a);
      const sa = Math.sin(b.a);
      const rx = ca * e;
      const ry = sa * e - b.r;
      const pen = -(b.y + ry);
      if (pen <= 0) continue;
      // up
      const wn = b.im + b.ii * rx * rx;
      const ln = pen / wn;
      b.y += b.im * ln;
      b.a += b.ii * rx * ln;
      // along: where that point was at the step's start; stuck if the grip
      // holds, else it slides (and the slide is slowed below)
      const ca2 = Math.cos(b.a);
      const sa2 = Math.sin(b.a);
      const nx = b.x + ca2 * e;
      const ny = sa2 * e - b.r;
      const ox = b.px + Math.cos(b.pa) * e;
      const dx = nx - ox;
      const wt = b.im + b.ii * ny * ny;
      const lt = -dx / wt;
      if (Math.abs(lt) < b.mu * ln) {
        b.x += b.im * lt;
        b.a -= b.ii * ny * lt;
      }
      contacts.push({ b: i, e, n: ln });
      on[i] = true;
    }
  });

  // speeds from where things went
  B.forEach((b, i) => {
    // (how fast it was coming down, if the track stopped it)
    if (on[i]) hard[i] = Math.max(hard[i], -b.vy);
    b.vx = (b.x - b.px) / h;
    b.vy = (b.y - b.py) / h;
    b.w = (b.a - b.pa) / h;
    // a touch of air
    b.w *= 1 - 0.5 * h;
  });
  // the joints' own damping, so a sprung foot settles rather than flaps
  const damp = Math.min(1, (limp ? 2 : TUNE.damp) * h);
  for (const j of r.joints) {
    const A = B[j.a];
    const C = B[j.b];
    const l = ((C.w - A.w) * damp) / (A.ii + C.ii);
    A.w += A.ii * l;
    C.w -= C.ii * l;
  }
  // sliding: the track's drag on whatever's moving along it
  for (const c of contacts) {
    const b = B[c.b];
    const ry = Math.sin(b.a) * c.e - b.r;
    const vt = b.vx - b.w * ry;
    const wt = b.im + b.ii * ry * ry;
    const most = (b.mu * c.n) / h;
    const p = -Math.sign(vt) * Math.min(most, Math.abs(vt) / wt);
    b.vx += b.im * p;
    b.w -= b.ii * ry * p;
  }
}

/** Bring a pin's two halves together, splitting the move by how heavy
    (and how hard to turn) each piece is */
function pin(A: Piece, C: Piece, la: number, lb: number) {
  const rax = Math.cos(A.a) * la;
  const ray = Math.sin(A.a) * la;
  const rbx = Math.cos(C.a) * lb;
  const rby = Math.sin(C.a) * lb;
  const dx = C.x + rbx - (A.x + rax);
  const dy = C.y + rby - (A.y + ray);
  const d = Math.hypot(dx, dy);
  if (d < 1e-9) return;
  const nx = dx / d;
  const ny = dy / d;
  const ca = rax * ny - ray * nx;
  const cb = rbx * ny - rby * nx;
  const w = A.im + A.ii * ca * ca + C.im + C.ii * cb * cb;
  const l = -d / w;
  const px = l * nx;
  const py = l * ny;
  A.x -= A.im * px;
  A.y -= A.im * py;
  A.a -= A.ii * ca * l;
  C.x += C.im * px;
  C.y += C.im * py;
  C.a += C.ii * cb * l;
}

/** The angle of a joint, from rest (for the tests) */
export function jointAngle(r: Runner, i: J): number {
  const j = r.joints[i];
  return wrapAngle(r.bodies[j.b].a - r.bodies[j.a].a - j.ref);
}

/** How far a pin has come apart, metres (for the tests) */
export function pinGap(r: Runner, i: J): number {
  const j = r.joints[i];
  const A = r.bodies[j.a];
  const C = r.bodies[j.b];
  return Math.hypot(C.x + Math.cos(C.a) * j.lb - (A.x + Math.cos(A.a) * j.la), C.y + Math.sin(C.a) * j.lb - (A.y + Math.sin(A.a) * j.la));
}
