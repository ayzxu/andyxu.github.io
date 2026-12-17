/* topple — Tartan Topple, a sprint down the stadium's track where you run
   the runner's legs yourself, two joints at a time. A and S swing the
   thighs (one forward as the other goes back), K and L the knees (one
   bends as the other straightens). Nothing else helps: the runner is a
   ragdoll of twelve stiff pieces pinned at loose, over-bendy joints, with
   motors at the hips and knees that only push while a key is down. Let go
   and they go slack. The head or the shoulders touching the track is a
   fall; the clock starts on your first key, and the 100 m ends at the
   track's real finish line.

   The physics is a small 2D rigid-body solver (side on: x along the lane,
   y up): sequential impulses on pin joints, angle limits and motors, and
   round-ended limbs against the flat track with friction. Pure, for the
   tests; the scene lays the result along the lane. */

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
  /** the motor: the speed it drives at, and the most torque it has */
  speed: number;
  torque: number;
  /** with no key down, a little friction in the joint (N·m) */
  slack: number;
  /** the pin's impulse, kept from step to step */
  px: number;
  py: number;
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

/** The joints and how far they bend. Wider than a person's, on purpose:
    the hips split, the knees bend both ways a little, the ankles flap. */
export const TUNE = {
  /** hips: driven speed (rad/s), torque (N·m) */
  hipSpeed: 6.5,
  hipTorque: 330,
  kneeSpeed: 8,
  kneeTorque: 210,
  /** arms swing with the thighs */
  shoulderSpeed: 6,
  shoulderTorque: 45,
  /** friction in a joint with no key down */
  hipSlack: 18,
  kneeSlack: 10,
  ankleSlack: 9,
  armSlack: 2,
};

const HALF_PI = Math.PI / 2;
const wrapAngle = (a: number) => {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  else if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
};

function joint(a: P, b: P, la: number, lb: number, ref: number, lo: number, hi: number, slack: number): Joint {
  return { a, b, la, lb, ref, lo, hi, speed: 0, torque: 0, slack, px: 0, py: 0 };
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

function makeJoints(): Joint[] {
  const T = SHAPE[P.Torso];
  const th = SHAPE[P.ThighR].h;
  const ca = SHAPE[P.CalfR].h;
  const ft = SHAPE[P.FootR].h;
  const ar = SHAPE[P.ArmR].h;
  const fo = SHAPE[P.ForeR].h;
  const legs = (thigh: P, calf: P, foot: P) => [
    // hip: the thigh hangs opposite the torso; forward is positive
    joint(P.Torso, thigh, -T.h - 0.04, -th, -Math.PI, -1.25, 2.15, TUNE.hipSlack),
    // knee: bends back (negative), and a little past straight
    joint(thigh, calf, th, -ca, 0, -2.7, 0.3, TUNE.kneeSlack),
    // ankle: the foot at right angles to the calf, floppy
    joint(calf, foot, ca + 0.01, -ft + 0.05, HALF_PI, -0.55, 0.65, TUNE.ankleSlack),
  ];
  const arm = (upper: P, fore: P) => [
    joint(P.Torso, upper, T.h - 0.02, -ar, -Math.PI, -1.6, 3.0, TUNE.armSlack),
    joint(upper, fore, ar, -fo, 0, 0, 2.5, TUNE.armSlack),
  ];
  return [
    joint(P.Torso, P.Head, T.h + 0.02, -0.15, 0, -0.55, 0.55, 3),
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
/** Physics steps a second, and solver passes a step */
const HZ = 120;
const ITER = 14;
/** how much of last step's pin impulse to start from */
const WARM = 0.8;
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
  /** feet touching the track, last step (for footfall sounds) */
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
    return { name: s.name, x: 0, y: 0, a: 0, vx: 0, vy: 0, w: 0, im: 1 / s.m, ii: 1 / I, h: s.h, r: s.r, mu: s.mu };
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
    const [x0, y0, x1, y1] = ends(b);
    low = Math.min(low, y0 - b.r, y1 - b.r);
    void x0;
    void x1;
  }
  for (const b of bodies) b.y -= low;
  r.x0 = bodies[P.Torso].x;
  return r;
}

/** How far the runner's gone (the torso's centre), metres */
export const distance = (r: Runner) => r.bodies[P.Torso].x - r.x0;

/** The keys to the motors. A: right thigh forward, left back; S: the
    other way. K: right knee bends, left straightens; L: the other way.
    The arms swing against the thighs. Both of a pair, or neither: slack. */
function drive(r: Runner, k: Keys) {
  const j = r.joints;
  const set = (i: J, speed: number, torque: number) => {
    j[i].speed = speed;
    j[i].torque = torque;
  };
  const thigh = (k.a ? 1 : 0) - (k.s ? 1 : 0);
  const knee = (k.k ? 1 : 0) - (k.l ? 1 : 0);
  const on = r.phase === 'run' || r.phase === 'ready';
  const hip = on && thigh !== 0;
  set(J.HipR, thigh * TUNE.hipSpeed, hip ? TUNE.hipTorque : 0);
  set(J.HipL, -thigh * TUNE.hipSpeed, hip ? TUNE.hipTorque : 0);
  set(J.ShoulderR, -thigh * TUNE.shoulderSpeed, hip ? TUNE.shoulderTorque : 0);
  set(J.ShoulderL, thigh * TUNE.shoulderSpeed, hip ? TUNE.shoulderTorque : 0);
  const kn = on && knee !== 0;
  set(J.KneeR, -knee * TUNE.kneeSpeed, kn ? TUNE.kneeTorque : 0);
  set(J.KneeL, knee * TUNE.kneeSpeed, kn ? TUNE.kneeTorque : 0);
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
    substep(r, h);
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

type Contact = { b: number; x: number; rx: number; ry: number; pen: number; n: number; t: number };

function substep(r: Runner, h: number) {
  const B = r.bodies;
  // gravity, and a touch of air
  for (const b of B) {
    b.vy -= G * h;
    b.vx *= 1 - 0.02 * h;
    b.vy *= 1 - 0.02 * h;
    b.w *= 1 - 0.35 * h;
  }
  // limp once down: the motors and the joints' friction let go
  const limp = r.phase === 'down';

  // the track under each round end
  const contacts: Contact[] = [];
  B.forEach((b, i) => {
    const [x0, y0, x1, y1] = ends(b);
    for (const [ex, ey] of [
      [x0, y0],
      [x1, y1],
    ]) {
      const pen = b.r - ey;
      if (pen > -0.01) contacts.push({ b: i, x: ex, rx: ex - b.x, ry: ey - b.r - b.y, pen, n: 0, t: 0 });
    }
  });

  // warm start the pins
  for (const j of r.joints) {
    const A = B[j.a];
    const C = B[j.b];
    const rax = Math.cos(A.a) * j.la;
    const ray = Math.sin(A.a) * j.la;
    const rbx = Math.cos(C.a) * j.lb;
    const rby = Math.sin(C.a) * j.lb;
    applyPin(A, C, rax, ray, rbx, rby, j.px * WARM, j.py * WARM);
    j.px *= WARM;
    j.py *= WARM;
  }

  const motor = r.joints.map(() => 0);
  const lower = r.joints.map(() => 0);
  const upper = r.joints.map(() => 0);
  for (let it = 0; it < ITER; it++) {
    r.joints.forEach((j, i) => {
      const A = B[j.a];
      const C = B[j.b];
      const k = 1 / (A.ii + C.ii);
      // the motor, or the joint's friction
      const rel = wrapAngle(C.a - A.a - j.ref);
      let torque = limp ? 1.5 : j.torque > 0 ? j.torque : j.slack;
      let speed = limp || j.torque <= 0 ? 0 : j.speed;
      // (a motor up against its stop lets go: shoving at the stop only rattles)
      if ((speed > 0 && rel > j.hi - 0.02) || (speed < 0 && rel < j.lo + 0.02)) {
        speed = 0;
        torque = j.slack;
      }
      {
        const cdot = C.w - A.w - speed;
        let l = -k * cdot;
        const old = motor[i];
        motor[i] = Math.max(-torque * h, Math.min(torque * h, old + l));
        l = motor[i] - old;
        A.w -= A.ii * l;
        C.w += C.ii * l;
      }
      // the limits
      if (rel < j.lo) {
        const cdot = C.w - A.w;
        let l = -k * cdot;
        const old = lower[i];
        lower[i] = Math.max(0, old + l);
        l = lower[i] - old;
        A.w -= A.ii * l;
        C.w += C.ii * l;
      } else if (rel > j.hi) {
        const cdot = C.w - A.w;
        let l = -k * cdot;
        const old = upper[i];
        upper[i] = Math.min(0, old + l);
        l = upper[i] - old;
        A.w -= A.ii * l;
        C.w += C.ii * l;
      }
      // the pin
      const rax = Math.cos(A.a) * j.la;
      const ray = Math.sin(A.a) * j.la;
      const rbx = Math.cos(C.a) * j.lb;
      const rby = Math.sin(C.a) * j.lb;
      const vx = C.vx - C.w * rby - (A.vx - A.w * ray);
      const vy = C.vy + C.w * rbx - (A.vy + A.w * rax);
      const m = A.im + C.im;
      const k11 = m + A.ii * ray * ray + C.ii * rby * rby;
      const k12 = -A.ii * rax * ray - C.ii * rbx * rby;
      const k22 = m + A.ii * rax * rax + C.ii * rbx * rbx;
      const det = k11 * k22 - k12 * k12 || 1e-9;
      const bx = vx;
      const by = vy;
      const px = -(k22 * bx - k12 * by) / det;
      const py = -(-k12 * bx + k11 * by) / det;
      j.px += px;
      j.py += py;
      applyPin(A, C, rax, ray, rbx, rby, px, py);
    });

    for (const c of contacts) {
      const b = B[c.b];
      // into the track
      const vn = b.vy + b.w * c.rx;
      const kn = 1 / (b.im + b.ii * c.rx * c.rx);
      let l = -kn * vn;
      // (still apart: let it close the gap this step, and no faster)
      if (c.pen < 0) l = -kn * (vn - c.pen / h);
      const old = c.n;
      c.n = Math.max(0, old + l);
      l = c.n - old;
      b.vy += b.im * l;
      b.w += b.ii * c.rx * l;
      // along it
      const vt = b.vx - b.w * c.ry;
      const kt = 1 / (b.im + b.ii * c.ry * c.ry);
      let f = -kt * vt;
      const oldT = c.t;
      const max = b.mu * c.n;
      c.t = Math.max(-max, Math.min(max, oldT + f));
      f = c.t - oldT;
      b.vx += b.im * f;
      b.w -= b.ii * c.ry * f;
    }
  }

  for (const b of B) {
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.a += b.w * h;
  }
  settle(r);

  // footfalls: a foot (or a knee, or anything) newly on the track
  B.forEach((b, i) => {
    const on = contacts.some((c) => c.b === i && c.n > 0);
    if (on && !r.touching[i]) r.hits.push([i, Math.abs(b.vy) + Math.abs(b.w) * 0.1]);
    r.touching[i] = on;
  });
  if (r.hits.length > 16) r.hits.splice(0, r.hits.length - 16);
}

/** Put what the step left apart back together, by moving the pieces
    (not by speeding them up, which would creep): the pins, the limits,
    anything sunk into the track */
function settle(r: Runner) {
  const B = r.bodies;
  for (let it = 0; it < 4; it++) {
    for (const j of r.joints) {
      const A = B[j.a];
      const C = B[j.b];
      const rel = wrapAngle(C.a - A.a - j.ref);
      const c = rel < j.lo ? rel - j.lo : rel > j.hi ? rel - j.hi : 0;
      if (c) {
        const l = (-0.2 * c) / (A.ii + C.ii);
        A.a -= A.ii * l;
        C.a += C.ii * l;
      }
      const rax = Math.cos(A.a) * j.la;
      const ray = Math.sin(A.a) * j.la;
      const rbx = Math.cos(C.a) * j.lb;
      const rby = Math.sin(C.a) * j.lb;
      const cx = C.x + rbx - (A.x + rax);
      const cy = C.y + rby - (A.y + ray);
      const m = A.im + C.im;
      const k11 = m + A.ii * ray * ray + C.ii * rby * rby;
      const k12 = -A.ii * rax * ray - C.ii * rbx * rby;
      const k22 = m + A.ii * rax * rax + C.ii * rbx * rbx;
      const det = k11 * k22 - k12 * k12 || 1e-9;
      const px = (-(k22 * cx - k12 * cy) / det) * 0.8;
      const py = (-(-k12 * cx + k11 * cy) / det) * 0.8;
      A.x -= A.im * px;
      A.y -= A.im * py;
      A.a -= A.ii * (rax * py - ray * px);
      C.x += C.im * px;
      C.y += C.im * py;
      C.a += C.ii * (rbx * py - rby * px);
    }
    for (const b of B) {
      const [x0, y0, x1, y1] = ends(b);
      for (const [ex, ey] of [
        [x0, y0],
        [x1, y1],
      ]) {
        const pen = b.r - ey - 0.002;
        if (pen <= 0) continue;
        // (straight up only: turning it about its middle would shift its
        // other end along the track, and the runner would creep)
        b.y += pen * 0.5;
        void ex;
      }
    }
  }
}

function applyPin(A: Piece, C: Piece, rax: number, ray: number, rbx: number, rby: number, px: number, py: number) {
  A.vx -= A.im * px;
  A.vy -= A.im * py;
  A.w -= A.ii * (rax * py - ray * px);
  C.vx += C.im * px;
  C.vy += C.im * py;
  C.w += C.ii * (rbx * py - rby * px);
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
