/* parkBoard — riding the skate park's concrete (skatepark.ts has its shape).

   On the rest of campus a skateboard goes along the ground like any other
   ride (drive.ts): a heading, a speed, and whatever height the floor is.
   That's no good on a wall. In here the board has a frame of its own: the
   way it points (`f`) and the way its deck faces (`n`), and it goes along
   the surface, so it runs up a transition and slows with the climb, turns
   on it, and comes back down as fast as it went up.

   - Rolling: gravity along the slope, pushes on the flat, and a pump on a
     transition with go held (legs into the curve, speed out of it). Slow
     and pointing up, the steering whips it round (a kickturn); left alone,
     it rolls back down, and you're riding switch.
   - Over a lip it flies. Off a quarter pipe or the bowl's rim it goes up
     and comes back in a hand's breadth inside the coping, turned to face
     down, whatever you do: an air you can't miss, with as many more half
     turns as you've time for. The spine, with go held, is crossed to its
     other side. Going too slowly to fly, with go held, you step up onto
     the deck; from there, roll at the edge and you drop in.
   - Anywhere else that the surface falls away faster than you do, you're
     in the air until it comes back.
   - Down onto an edge (a rail, a ledge, the coping), going roughly along
     it, you lock on and grind: to its end, or until you pop off. With the
     button held it reaches further and forgives more, so holding Shift is
     "find me something to grind".

   Everything's in the park's space, [u, height over the slab, v], which is
   the world turned about the vertical. Steps are of at most a few
   centimetres however long the frame, so a slow machine rides the same
   ramps as a fast one. */

import { sfx } from './sfx';
import { bumpPeople } from './crowdSim';
import { outOfPosts } from './world';
import type { Spec } from './vehicle';
import type { RideInput, RideState } from './drive';
import { BOWL, EDGES, GUARDS, PARK, QUARTERS, RAILS, fromLip, inPark, newSurf, parkU, parkV, parkX, parkZ, surf, type Surf } from './skatepark';
import { DRAG, OLLIE, PAYS, PAYS_OVER, SKATE_GRAVITY, SLIDE_DRAG, SLIDE_ROUND, SPIN_RATE, TRICKS, bail, landSkate, popNow, pushPower, railWorth, stepSkate } from './skate';

export type V3 = [number, number, number];

/** In the air off a lip: which transition's it is, how high it is, how fast
    you're going along it, and which way you'll turn if you don't say */
export type Lip = { wall: number; h: number; along: number; way: 1 | -1; ou: number; ov: number };

/** On an edge: which stretch, how far along it, which way, how it's ridden,
    how far so far; and the hop from where you were onto it, easing out */
export type OnRail = { edge: number; at: number; way: 1 | -1; name: string; style: 'grind' | 'slide' | 'nose' | 'tail'; d: number; off: V3 };

export type ParkBoard = {
  mode: 'roll' | 'air' | 'rail';
  p: V3;
  /** the way it goes (its nose, before any spin), and up from its deck */
  f: V3;
  n: V3;
  vel: V3;
  /** the deck as it's drawn: `n`, eased over the creases */
  up: V3;
  /** on a wall: nowhere to put a foot down to push */
  steep: boolean;
  /** how hard the curve under you presses you into the board, 0…1, and
      which way you're being asked to pump */
  press: number;
  pump: number;
  lip: Lip | null;
  rail: OnRail | null;
  /** this air: seconds so far, seconds in all, how it left the ground, how it'll come down, the top of it */
  t: number;
  T: number;
  f0: V3;
  n0: V3;
  f1: V3;
  n1: V3;
  top: number;
  from: number;
  gravity: number;
  /** popped on the way up a wall: saved for the lip */
  popAtLip: boolean;
  /** seconds till an edge can be caught again, and which was the last */
  again: number;
  last: number;
  /** the body's lean into a turn, radians, left */
  lean: number;
};

/** What pulls you down in here, m/s²: along a surface or off an ollie, and
    a little less high over a lip, for the hang of it */
const G = SKATE_GRAVITY;
const G_AIR = 12.5;
/** The pump: m/s² with go held on a curve, up to so fast, m/s */
const PUMP = 3.4;
const PUMP_TOP = 10.4;
/** Nothing in here goes faster than this */
const TOP = 14;
/** How high a step the wheels take without a pop, metres */
const STEP_UP = 0.055;
/** …and the highest they'll bump up at a roll, for some of your speed; and
    the lowest thing that throws you, hit square on at SMACK */
const BUMP_UP = 0.12;
const BUMP_LEAST = 2.2;
const TRIP = 0.3;
/** A drop bigger than this in one short step is an edge: you're off it */
const DROP = 0.075;
/** Rolling at a lip from the deck this slowly, you drop in over it; faster,
    you fly off it */
const DROP_IN = 6.5;
/** Up over a lip slower than this (m/s, straight up), there's no air in it */
const LEAST_AIR = 1.8;
/** How far inside the lip an air comes down, metres */
const INSIDE = 0.24;
/** …and no more than this is had from one, however fast it's hit */
const HIGHEST = 10.2;
/** What a pop adds at the lip, m/s up */
const LIP_POP = 2.1;
/** Slower than this on an edge and you're off it, m/s; and off with a pop, m/s up */
const RAIL_LEAST = 0.8;
const RAIL_POP = 4.3;
const RAIL_DRAG = { rail: 0.35, ledge: 0.8, coping: 0.7 };
/** Hitting something square on this fast throws you, m/s */
const SMACK = 6.5;
/** …and this fast into something low trips you up */
const STUB = 4.5;
/** Longest step, seconds and metres */
const STEP_T = 1 / 120;
const STEP_D = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (k: number) => k * k * (3 - 2 * k);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const set = (a: V3, x: number, y: number, z: number) => {
  a[0] = x;
  a[1] = y;
  a[2] = z;
};
const copy = (a: V3, b: V3) => set(a, b[0], b[1], b[2]);
function unit(a: V3) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  set(a, a[0] / l, a[1] / l, a[2] / l);
}
/** Lay `f` in the plane facing `n`, keeping the way it points */
function lay(f: V3, n: V3) {
  const k = dot(f, n);
  set(f, f[0] - n[0] * k, f[1] - n[1] * k, f[2] - n[2] * k);
  unit(f);
}
/** Turn `f` (lying in the plane facing `n`) by `a` to its left, into `out` */
function turned(f: V3, n: V3, a: number, out: V3) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = n[1] * f[2] - n[2] * f[1];
  const y = n[2] * f[0] - n[0] * f[2];
  const z = n[0] * f[1] - n[1] * f[0];
  set(out, f[0] * c + x * s, f[1] * c + y * s, f[2] * c + z * s);
}
function normalOf(s: Surf, n: V3) {
  set(n, -s.hu, 1, -s.hv);
  unit(n);
}

/* scratch, so nothing's made per frame */
const s0 = newSurf();
const s1 = newSurf();
const s2 = newSurf();
const lipAt = { ou: 0, ov: 0 };
const tmp: V3 = [0, 0, 0];
const tmpN: V3 = [0, 1, 0];

/* --- In and out of the park ------------------------------------------------------------ */

function enter(r: RideState): ParkBoard {
  const dx = -Math.sin(r.heading);
  const dz = -Math.cos(r.heading);
  const f: V3 = [dx * PARK.ux + dz * PARK.uz, 0, -dx * PARK.uz + dz * PARK.ux];
  const p: V3 = [parkU(r.x, r.z), r.y - PARK.y, parkV(r.x, r.z)];
  const n: V3 = [0, 1, 0];
  surf(p[0], p[2], s0);
  const flying = r.airborne || p[1] > s0.h + 0.25;
  if (!flying) {
    p[1] = s0.h;
    normalOf(s0, n);
    lay(f, n);
  }
  const b: ParkBoard = {
    mode: 'roll',
    p,
    f,
    n,
    vel: [f[0] * r.speed, flying ? r.vy : 0, f[2] * r.speed],
    up: [n[0], n[1], n[2]],
    steep: false,
    press: 0,
    pump: 0,
    lip: null,
    rail: null,
    t: 0,
    T: 0,
    f0: [f[0], f[1], f[2]],
    n0: [n[0], n[1], n[2]],
    f1: [f[0], f[1], f[2]],
    n1: [0, 1, 0],
    top: p[1],
    from: p[1],
    gravity: G,
    popAtLip: false,
    again: 0,
    last: -1,
    lean: r.lean,
  };
  if (flying) takeOff(b);
  return b;
}

/** Put the ride where the board is, facing the way it goes */
function write(r: RideState, b: ParkBoard) {
  r.x = parkX(b.p[0], b.p[2]);
  r.z = parkZ(b.p[0], b.p[2]);
  r.y = PARK.y + b.p[1];
  // (up a wall and over a lip there's hardly any way along the ground to
  // face: then it's left as it was)
  if (Math.hypot(b.f[0], b.f[2]) > 0.12) {
    const dx = b.f[0] * PARK.ux - b.f[2] * PARK.uz;
    const dz = b.f[0] * PARK.uz + b.f[2] * PARK.ux;
    r.heading += wrap(Math.atan2(-dx, -dz) - r.heading);
  }
  r.pitch = Math.asin(clamp(b.f[1], -1, 1));
  r.airborne = b.mode === 'air';
  r.vy = r.airborne ? b.vel[1] : 0;
  r.onDeck = false;
}

/**
 * A frame of a skateboard, if it's in the park with someone on it. False
 * if it isn't (it's drive.ts's), or has just rolled off the slab.
 */
export function stepPark(r: RideState, spec: Spec, input: RideInput | null, reverse: number, dt: number): boolean {
  const sk = r.skate;
  if (!input || !inPark(r.x, r.z) || r.y < PARK.y - BOWL.D - 0.5) {
    sk.board = null;
    return false;
  }
  const b = (sk.board ??= enter(r));
  r.airborne = b.mode === 'air';

  const steerRate = Math.abs(input.steer) > Math.abs(r.steer) ? 7 : 11;
  r.steer += (input.steer - r.steer) * Math.min(1, dt * steerRate);
  const pressed = input.drift && !r.held;
  r.held = input.drift;
  const wasAir = r.airborne;
  if (popNow(r, input, pressed, dt)) pop(r, b, input);
  sk.landIn = b.mode === 'air' ? Math.max(0, b.T - b.t) : 0;
  stepSkate(r, input, pressed && wasAir, spec.maxSpeed, reverse, dt);
  r.drift = 0;
  r.tier = 0;
  r.braking = false;
  r.launched = false;
  r.groundVy = 0;
  b.again = Math.max(0, b.again - dt);

  // the way the board's thrown round in a powerslide (drive.ts does the same)
  r.slide += (sk.slide * SLIDE_ROUND - r.slide) * Math.min(1, dt * 14);

  const wasX = r.x;
  const wasZ = r.z;
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(left, STEP_T);
    left -= h;
    if (b.mode === 'roll') roll(r, b, spec, input, reverse, h);
    else if (b.mode === 'air') fly(r, b, input, h);
    else slide(r, b, input, h);
    if (Math.abs(b.p[0]) > PARK.hu || Math.abs(b.p[2]) > PARK.hv) {
      // off the slab: drive.ts has it from here, at whatever it was doing
      if (b.mode === 'air') r.speed = Math.hypot(b.vel[0], b.vel[2]);
      write(r, b);
      sk.board = null;
      return true;
    }
  }
  write(r, b);
  // the lights in the corners, and anyone in the way
  if (Math.abs(b.p[0]) > PARK.hu - 1 && Math.abs(b.p[2]) > PARK.hv - 1.2) {
    const out = outOfPosts(r.x, r.z, 0.18, r.y);
    if (out) {
      b.p[0] += out[0] * PARK.ux + out[1] * PARK.uz;
      b.p[2] += -out[0] * PARK.uz + out[1] * PARK.ux;
      write(r, b);
    }
  }
  if (Math.abs(r.speed) > 1.5 && b.mode !== 'rail') {
    const vx = (r.x - wasX) / dt;
    const vz = (r.z - wasZ) / dt;
    if (bumpPeople(r.x, r.z, 0.28, r.y, vx, vz, Math.abs(r.speed) > 5.5)) {
      r.speed *= 0.7;
      r.bump = Math.max(r.bump, 0.4);
    }
  }

  r.bump = Math.max(0, r.bump - dt * 3);
  r.rolled += b.mode === 'roll' ? r.speed * dt : 0;
  // the deck, eased over the creases in the concrete (quickly: it's a hand's
  // breadth of wheelbase), and the lean into a turn
  const k = 1 - Math.exp(-dt * (b.mode === 'air' ? 30 : 20));
  set(b.up, b.up[0] + (b.n[0] - b.up[0]) * k, b.up[1] + (b.n[1] - b.up[1]) * k, b.up[2] + (b.n[2] - b.up[2]) * k);
  unit(b.up);
  const lean = b.mode === 'roll' ? clamp((r.yawRate * r.speed) / 9.8, -1, 1) * 0.5 : 0;
  b.lean += (lean - b.lean) * Math.min(1, dt * 7);
  r.lean = 0;
  return true;
}

/* --- Rolling ------------------------------------------------------------------------------ */

function roll(r: RideState, b: ParkBoard, spec: Spec, input: RideInput, reverse: number, h: number) {
  const sk = r.skate;
  const { p, f, n } = b;
  surf(p[0], p[2], s0);
  normalOf(s0, n);
  lay(f, n);
  b.steep = n[1] < 0.95;
  const go = input.throttle;

  /* speed: the slope, pushes, the pump, brakes, and what rolling costs */
  let v = r.speed;
  v -= G * f[1] * h;
  const over = r.boost > 0 ? PAYS_OVER : 0;
  if (r.boost > 0) {
    r.boost = Math.max(0, r.boost - h);
    if (v > 1 && v < spec.maxSpeed + over) v = Math.min(spec.maxSpeed + over, v + PAYS * h);
  }
  if (go > 0 && !b.steep) {
    if (v < -0.3) v = Math.min(0, v + 9 * h);
    else if (v < spec.maxSpeed) v = Math.min(spec.maxSpeed, v + spec.accel * pushPower(sk) * go * h * Math.max(0.18, 1 - v / spec.maxSpeed));
  }
  // (legs into the curve: only where there is one, and more the faster you
  // meet it, so you can't climb out of the bowl from standing by leaning)
  const curve = s0.wall ? 1 : 0;
  b.pump += (curve * clamp01(go) - b.pump) * Math.min(1, h * 9);
  if (curve && go > 0 && v > 0.8 && v < PUMP_TOP) v += PUMP * go * Math.min(1, v / 5) * h;
  if (input.brake > 0 && !sk.manual) {
    if (v > 0.3) {
      v -= (DRAG + (SLIDE_DRAG - DRAG) * Math.abs(sk.slide)) * input.brake * h;
      r.braking = true;
      if (v <= 0.3) {
        v = Math.max(0, v);
        sk.stopped = true;
      }
    } else if (!b.steep && sk.rev) v = Math.max(-reverse, v - spec.accel * pushPower(sk) * input.brake * h);
    else if (!b.steep && v > 0) v = 0;
  }
  // (a smooth, hard surface: a little less than drive.ts has it cost)
  if (!sk.pushing) v -= Math.sign(v) * Math.min(Math.abs(v), (0.3 + 0.007 * v * v) * h);

  /* turning, about the way the deck faces */
  const speed = Math.abs(v);
  const bite = Math.min(1, speed / 4) * (1 - 0.3 * clamp01((speed - 12) / 12));
  let yaw = r.steer * spec.turn * bite * (v < 0 ? -1 : 1) * (1 + 0.35 * Math.abs(sk.slide)) * (b.steep ? 1.2 : 1);
  // (stood still, or as good as, you can swing it round on its tail)
  if (!b.steep && speed < 1.2) yaw += r.steer * 2.6 * (1 - speed / 1.2);
  if (b.steep) {
    if (f[1] > 0.12 && v < 2.6 && Math.abs(input.steer) > 0.3) {
      // out of speed, pointing up: a kickturn, on the back wheels
      yaw += Math.sign(input.steer) * 9 * (1 - clamp01(v / 2.6)) * clamp01(f[1] * 3);
      v = Math.max(v, 0.35);
    } else if (Math.abs(input.steer) < 0.15) {
      // left to itself, across a wall, it curls down it
      const side = n[2] * f[0] - n[0] * f[2];
      yaw += (-G * side * 0.4) / Math.max(speed, 3);
    }
  }
  r.yawRate += (yaw - r.yawRate) * Math.min(1, h * (b.steep ? 16 : 10));
  turned(f, n, r.yawRate * h, tmp);
  copy(f, tmp);
  lay(f, n);

  // rolling back down: it's the way you're going now, and the other foot's in front
  if (v < -0.12 && (b.steep || Math.abs(f[1]) > 0.02) && !(sk.rev && sk.pushing && !b.steep)) {
    v = -v;
    set(f, -f[0], -f[1], -f[2]);
    sk.stance = sk.stance === 1 ? -1 : 1;
    sk.rev = false;
    sk.pushing = false;
    r.yawRate = 0;
  }
  r.speed = v = clamp(v, -reverse, TOP);

  /* along the surface, a few centimetres at a time */
  const steps = Math.max(1, Math.ceil(Math.abs(v * h) / STEP_D));
  const d = (v * h) / steps;
  for (let i = 0; i < steps; i++) {
    const u1 = p[0] + f[0] * d;
    const v1 = p[2] + f[2] * d;
    const y1 = p[1] + f[1] * d;
    // a rail in the way, or the railing at the back of a deck
    if (railInWay(r, b, u1, y1, v1)) return;
    if (s0.h > 1.2 && !s0.wall && guarded(p[0], p[2], u1, v1)) {
      runInto(r, b, u1, v1, 0);
      return;
    }
    // over a lip
    if (s0.wall && (f[0] * s0.ou + f[2] * s0.ov) * d > 0 && fromLip(s0.wall, u1, v1, lipAt) <= 0) {
      overLip(r, b, input, s0.wall);
      return;
    }
    surf(u1, v1, s1);
    const rise = s1.h - y1;
    if (rise > STEP_UP + Math.abs(d) * 0.4) {
      if (rise > BUMP_UP || speed < BUMP_LEAST) {
        runInto(r, b, u1, v1, rise);
        return;
      }
      // (a low edge: the wheels knock up over it)
      r.speed = v *= 0.82;
      r.bump = Math.max(r.bump, 0.25);
      sfx('clack', r.x, r.y, r.z, 0.7);
    }
    if (rise < -DROP && !(s1.wall && s1.d < 0.4 && speed < DROP_IN)) {
      set(b.vel, f[0] * v, f[1] * v, f[2] * v);
      takeOff(b);
      return;
    }
    if (rise < -DROP) {
      // tipped in over the coping, and away down the wall
      r.speed = v < 0 ? Math.min(v, -1.6) : Math.max(v, 1.6);
      sfx('clack', r.x, r.y, r.z, 0.5);
    }
    set(p, u1, s1.h, v1);
    normalOf(s1, n);
    lay(f, n);
    Object.assign(s0, s1);
  }

  /* off the ground, if it falls away faster than you do. (Looked for a
     little way ahead, not from one step to the next: the same crest throws
     you at any frame rate, and only at a speed that would.) */
  if (v > 3 && s0.wall === 0) {
    let clear = 0;
    for (const t of [0.05, 0.13]) {
      const u1 = p[0] + f[0] * v * t;
      const v1 = p[2] + f[2] * v * t;
      const y = p[1] + f[1] * v * t - 0.5 * G * t * t;
      if (Math.abs(u1) < PARK.hu && Math.abs(v1) < PARK.hv && y - surf(u1, v1, s2).h > (t < 0.1 ? 0.03 : 0.075)) clear++;
    }
    if (clear === 2 && !(s2.wall && v < DROP_IN)) {
      set(b.vel, f[0] * v, f[1] * v, f[2] * v);
      takeOff(b);
    }
  }
  b.press = curve * clamp01(speed / 8);
}

/** Into the side of something: along it if there's a way, or stopped by it */
function runInto(r: RideState, b: ParkBoard, u1: number, v1: number, rise: number) {
  const { p, f } = b;
  const at = p[1];
  const okU = surf(u1, p[2], s2).h < at + 0.12 && !(at > 1.2 && guarded(p[0], p[2], u1, p[2]));
  const okV = surf(p[0], v1, s2).h < at + 0.12 && !(at > 1.2 && guarded(p[0], p[2], p[0], v1));
  const way = r.speed < 0 ? -1 : 1;
  const flat = Math.hypot(f[0], f[2]) || 1;
  const share = okU !== okV ? Math.abs(okU ? f[0] : f[2]) / flat : 0;
  const v = Math.abs(r.speed);
  if (share < 0.45) {
    if (v > SMACK && rise > TRIP) {
      write(r, b);
      bail(r);
      r.speed = 0;
    } else if (v > STUB && rise > 0) {
      // (a low one stops the board dead, and you run it out)
      r.speed = way * 0.9;
      write(r, b);
      bail(r);
    } else {
      if (v > 1) sfx('clack', r.x, r.y, r.z, 0.4 + v / 8);
      r.bump = Math.max(r.bump, v / 10);
      r.speed = -way * Math.min(0.9, v * 0.2);
    }
    return;
  }
  // (turned along it, less what went into it)
  if (okU) set(f, Math.sign(f[0]), 0, 0);
  else set(f, 0, 0, Math.sign(f[2]));
  r.speed *= share;
  r.yawRate = 0;
  if (v > 2) r.bump = Math.max(r.bump, (1 - share) * 0.5);
}

/** Whether a step on a deck goes through the railing round the back of it */
function guarded(u0: number, v0: number, u1: number, v1: number): boolean {
  for (const g of GUARDS) {
    // (each runs along u or along v)
    if (g.a[0] === g.b[0]) {
      const s = Math.sign(g.a[0]);
      if (v1 > g.a[1] - 0.2 && v1 < g.b[1] + 0.2 && u1 * s > g.a[0] * s - 0.2 && u1 * s > u0 * s && u0 * s < g.a[0] * s + 0.2) return true;
    } else if (v1 > g.a[1] - 0.2 && v1 > v0 && v0 < g.a[1] + 0.1 && u1 > Math.min(g.a[0], g.b[0]) - 0.1 && u1 < Math.max(g.a[0], g.b[0]) + 0.1) return true;
  }
  return false;
}

/** A rail across the way: too low to go under, so it turns you along it */
function railInWay(r: RideState, b: ParkBoard, u: number, y: number, v: number): boolean {
  for (const q of RAILS) {
    // (they all run along u)
    if (u < q.a[0] - 0.05 || u > q.b[0] + 0.05 || Math.abs(v - q.a[2]) > 0.14) continue;
    const top = q.a[1] + ((q.b[1] - q.a[1]) * (u - q.a[0])) / (q.b[0] - q.a[0]);
    if (top < y + 0.06) continue;
    const { p, f } = b;
    const flat = Math.hypot(f[0], f[2]) || 1;
    const share = Math.abs(f[0]) / flat;
    const fast = Math.abs(r.speed);
    if (share < 0.5) {
      if (fast > SMACK) {
        write(r, b);
        bail(r);
      }
      r.speed = -Math.sign(r.speed) * Math.min(0.9, fast * 0.2);
      r.bump = Math.max(r.bump, fast / 12);
    } else {
      set(f, Math.sign(f[0]), f[1], 0);
      lay(f, b.n);
      r.speed *= share;
    }
    p[2] = q.a[2] + Math.sign(p[2] - q.a[2] || 1) * 0.16;
    return true;
  }
  return false;
}

/* --- Leaving the ground ----------------------------------------------------------------------- */

/** An ollie: straight up off the flat, and out a little from a slope. On
    the way up a wall it's kept for the lip, if that's near. */
function pop(r: RideState, b: ParkBoard, input: RideInput) {
  const { f, n, vel } = b;
  if (b.mode === 'rail') {
    offRail(r, b, 'pop', input);
    return;
  }
  if (b.mode === 'air') {
    // (just off an edge: it still counts)
    vel[1] = Math.max(vel[1], 0) + OLLIE * 0.9;
    takeOff(b);
    r.airborne = true;
    return;
  }
  const v = r.speed;
  surf(b.p[0], b.p[2], s0);
  if (s0.wall && f[1] > 0.3 && v > 1.5 && s0.d < Math.max(0.5, v * 0.3)) {
    b.popAtLip = true;
    r.skate.popped = false;
    return;
  }
  set(vel, f[0] * v + n[0] * OLLIE * 0.45, f[1] * v + OLLIE * (0.55 + 0.45 * n[1]), f[2] * v + n[2] * OLLIE * 0.45);
  r.airborne = true;
  takeOff(b);
}

/** Into the air with `vel`: how long for, and how it comes down, worked out
    now, so the board can be turned to meet the ground from the start */
function takeOff(b: ParkBoard) {
  b.mode = 'air';
  b.t = 0;
  b.lip = null;
  b.gravity = G;
  b.steep = false;
  b.top = b.from = b.p[1];
  copy(b.f0, b.f);
  copy(b.n0, b.n);
  foresee(b);
}

/** Fly it on paper: when and on what it lands */
function foresee(b: ParkBoard) {
  const { p, vel } = b;
  const h = 0.02;
  let t = b.t;
  let [u, y, v] = p;
  let vy = vel[1];
  s2.h = 0;
  s2.hu = s2.hv = 0;
  for (let i = 0; i < 160; i++) {
    t += h;
    vy -= b.gravity * h;
    u += vel[0] * h;
    v += vel[2] * h;
    y += vy * h;
    if (Math.abs(u) > PARK.hu || Math.abs(v) > PARK.hv) {
      s2.h = 0;
      s2.hu = s2.hv = 0;
      if (y <= 0) break;
      continue;
    }
    surf(u, v, s2);
    if (y <= s2.h && vy < 0) break;
  }
  b.T = Math.max(t, b.t + 0.05);
  normalOf(s2, b.n1);
  set(b.f1, vel[0], vy, vel[2]);
  lay(b.f1, b.n1);
}

/** Up over the lip of transition `wall` */
function overLip(r: RideState, b: ParkBoard, input: RideInput, wall: number) {
  const sk = r.skate;
  const { p, f, n, vel } = b;
  const v = r.speed;
  const q = wall === BOWL.id ? null : QUARTERS[wall - 1];
  const high = q ? q.H : 0;
  fromLip(wall, p[0], p[2], lipAt);
  const { ou, ov } = lipAt;
  // (along it, to the left as you face out over it)
  const along = v * (f[0] * ov - f[2] * ou);
  let up = v * f[1];
  if (b.popAtLip) {
    up += LIP_POP;
    sk.popped = true;
    sk.airT = 0;
    b.popAtLip = false;
  }
  up = Math.min(up, HIGHEST);
  const spine = !!q?.spine;
  // going along it more than over it, or with the button held for it: grind it
  const reach = Math.abs(along);
  if (reach > 1.3 && up < 6 && (reach > up * 1.5 || (input.drift && sk.wind <= 0 && !sk.popped && reach > up * 0.4)) && catchEdge(r, b, input, true)) return;
  if (up < LEAST_AIR) {
    if (input.throttle > 0.3 && !spine) {
      // no air in it, but enough to step up over the coping onto the deck
      p[0] += ou * 0.12;
      p[2] += ov * 0.12;
      p[1] = high;
      set(n, 0, 1, 0);
      set(f, ou, 0, ov);
      r.speed = Math.max(1.5, Math.abs(v) * 0.7);
      r.yawRate = 0;
      sfx('clack', r.x, r.y, r.z, 0.4);
      return;
    }
    // hung there a moment, and back down
    r.speed = Math.min(v, 0.4) * 0.2;
    if (Math.abs(input.steer) < 0.3) r.speed = -0.13;
    return;
  }
  b.mode = 'air';
  b.t = 0;
  b.top = b.from = high;
  p[1] = high;
  copy(b.f0, f);
  copy(b.n0, n);
  b.steep = false;
  if (spine && input.throttle > 0.3) {
    // over the top, and down the other side
    b.lip = null;
    b.gravity = G_AIR;
    const T = flight(up, 0.55, G_AIR);
    const far = (2 * 0.09 + INSIDE + 0.06) / T;
    const l = along * 0.9;
    set(vel, ou * far + ov * l, up, ov * far - ou * l);
    sk.bonus.push({ name: 'Spine transfer', points: 400 });
    foresee(b);
    return;
  }
  // up and back in, a hand's breadth inside the lip
  b.gravity = G_AIR;
  b.T = flight(up, high - surf(p[0] - ou * INSIDE, p[2] - ov * INSIDE, s2).h, G_AIR);
  const way = Math.abs(along) > 0.5 ? Math.sign(along) : Math.sign(input.steer) || -sk.stance;
  b.lip = { wall, h: high, along: along * 0.92, way: way as 1 | -1, ou, ov };
  set(vel, 0, up, 0);
  sfx('jump', r.x, r.y, r.z, 0.7);
}

/** Seconds up at `vy` and down again to `below` under where it left */
const flight = (vy: number, below: number, g: number) => (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, below))) / g;

/* --- In the air ---------------------------------------------------------------------------------- */

function fly(r: RideState, b: ParkBoard, input: RideInput, h: number) {
  const { p, vel, f, n } = b;
  b.t += h;
  vel[1] -= b.gravity * h;
  if (b.lip) {
    overWall(r, b, input, h);
    return;
  }
  const dist = Math.hypot(vel[0], vel[1], vel[2]) * h;
  const steps = Math.max(1, Math.ceil(dist / STEP_D));
  const k = h / steps;
  for (let i = 0; i < steps; i++) {
    const u1 = p[0] + vel[0] * k;
    const y1 = p[1] + vel[1] * k;
    const v1 = p[2] + vel[2] * k;
    if (Math.abs(u1) > PARK.hu || Math.abs(v1) > PARK.hv) {
      set(p, u1, y1, v1);
      break;
    }
    surf(u1, v1, s1);
    const under = s1.h - y1;
    if (under > 0) {
      // the side of something, or its top? (a toe's breadth short still counts)
      if (under > 0.16 + Math.abs(vel[1]) * k && surf(p[0], p[2], s2).h < p[1] + 0.02) {
        const okU = surf(u1, p[2], s2).h <= p[1] + 0.02;
        const okV = surf(p[0], v1, s2).h <= p[1] + 0.02;
        const hard = Math.hypot(okU ? 0 : vel[0], okV ? 0 : vel[2]);
        if (!okU) vel[0] *= -0.15;
        if (!okV) vel[2] *= -0.15;
        if (okU && okV) vel[0] = vel[2] = 0;
        r.bump = Math.max(r.bump, hard / 10);
        if (hard > 1.5) sfx('clack', r.x, r.y, r.z, 0.5 + hard / 9);
        foresee(b);
        continue;
      }
      set(p, u1, s1.h, v1);
      land(r, b, s1);
      return;
    }
    set(p, u1, y1, v1);
    if (vel[1] < 1.2 && b.again <= 0 && r.skate.wind <= 0 && catchEdge(r, b, input, false)) return;
  }
  b.top = Math.max(b.top, p[1]);
  // turned, all the way, to meet the ground it's coming down on
  const s = smooth(clamp01(b.t / Math.max(0.12, b.T)));
  set(n, b.n0[0] + (b.n1[0] - b.n0[0]) * s, b.n0[1] + (b.n1[1] - b.n0[1]) * s + 0.15 * Math.sin(Math.PI * s), b.n0[2] + (b.n1[2] - b.n0[2]) * s);
  unit(n);
  set(f, b.f0[0] + (b.f1[0] - b.f0[0]) * s, b.f0[1] + (b.f1[1] - b.f0[1]) * s, b.f0[2] + (b.f1[2] - b.f0[2]) * s);
  lay(f, n);
  r.speed = Math.hypot(vel[0], vel[1], vel[2]);
}

/** Up over a lip and back in: along it as it goes, coming in as you come
    down, turning to face down the wall */
function overWall(r: RideState, b: ParkBoard, input: RideInput, h: number) {
  const sk = r.skate;
  const lip = b.lip!;
  const { p, vel, f, n } = b;
  const k = clamp01(b.t / b.T);
  p[1] += vel[1] * h;
  b.top = Math.max(b.top, p[1]);
  p[0] += lip.ov * lip.along * h;
  p[2] += -lip.ou * lip.along * h;
  // held over the lip as it bends (round the bowl), and off its ends
  const q = lip.wall === BOWL.id ? BOWL : QUARTERS[lip.wall - 1];
  const at = clamp(p[2], q.v0 + 0.25, q.v1 - 0.25);
  if (at !== p[2] && lip.wall !== BOWL.id) lip.along = 0;
  p[2] = at;
  if (lip.wall === BOWL.id) {
    if (p[0] > BOWL.u1 - 0.9) {
      p[0] = BOWL.u1 - 0.9;
      lip.along = 0;
    }
  }
  const d = fromLip(lip.wall, p[0], p[2], lip);
  const want = INSIDE * k;
  p[0] += lip.ou * (d - want);
  p[2] += lip.ov * (d - want);

  /* round: with the steering, as fast as you like; left alone, half a turn,
     spread over what's left of the flight */
  const left = b.T - b.t;
  const before = sk.spin;
  if (!input.drift && Math.abs(input.steer) > 0.3 && b.t > 0.05) {
    const way = Math.sign(input.steer);
    if (sk.caught > 0) sk.caught -= h;
    else {
      const edge = (way > 0 ? Math.floor(sk.spin / Math.PI + 1e-6) + 1 : Math.ceil(sk.spin / Math.PI - 1e-6) - 1) * Math.PI;
      const need = Math.abs(edge - sk.spin) / SPIN_RATE;
      // (no time for another: held as it is)
      if (Math.abs(sk.spin) < 0.05 || need < left + 0.06) {
        sk.spin += way * SPIN_RATE * h * Math.min(1, b.t / 0.12);
        if ((sk.spin - edge) * way >= 0) {
          sk.spin = edge;
          sk.caught = 0.1;
        }
      }
    }
  } else {
    sk.caught = 0;
    const way = Math.abs(sk.spin) > 0.02 ? Math.sign(sk.spin) : lip.way;
    const to = Math.abs(sk.spin) <= Math.PI + 1e-6 ? way * Math.PI : Math.round(sk.spin / Math.PI) * Math.PI;
    const rate = Math.min(13, Math.abs(to - sk.spin) / Math.max(0.03, left - 0.07));
    sk.spin += Math.sign(to - sk.spin) * Math.min(Math.abs(to - sk.spin), rate * h * Math.min(1, b.t / 0.1));
  }
  r.yawRate = (sk.spin - before) / h;

  /* a hand down to the board, while the button's held (and there's time) */
  const grab = input.drift && b.t > 0.16 && left > 0.16 && !sk.trick;
  sk.grab += ((grab ? 1 : 0) - sk.grab) * Math.min(1, h * 13);
  if (grab) sk.grabT += h;

  /* the board: its deck to the wall, laid back toward level at the top */
  surf(p[0] - lip.ou * Math.max(0, INSIDE - want), p[2] - lip.ov * Math.max(0, INSIDE - want), s2);
  if (s2.wall) normalOf(s2, tmpN);
  else copy(tmpN, b.n0);
  const lay0 = 0.45 * Math.sin(Math.PI * k);
  set(n, tmpN[0], tmpN[1] + lay0, tmpN[2]);
  unit(n);
  // the way it was going up, seen now; and the way it'll be going down
  set(tmp, lip.ov * lip.along, b.vel[1] > 0 ? 1 : 0, -lip.ou * lip.along);
  const rise = Math.max(2, Math.sqrt(2 * b.gravity * Math.max(0.05, b.top - lip.h)));
  set(tmp, lip.ov * lip.along, rise, -lip.ou * lip.along);
  lay(tmp, n);
  set(b.f1, lip.ov * lip.along, -rise, -lip.ou * lip.along);
  lay(b.f1, n);
  // (half a turn takes it from the one to the other, whichever way round;
  // going along the lip, one way's shorter)
  const side = tmp[0] * (n[1] * b.f1[2] - n[2] * b.f1[1]) + tmp[1] * (n[2] * b.f1[0] - n[0] * b.f1[2]) + tmp[2] * (n[0] * b.f1[1] - n[1] * b.f1[0]);
  let half = Math.atan2(-side, dot(tmp, b.f1));
  if (half < 0) half += 2 * Math.PI;
  const s = sk.spin / Math.PI;
  const angle = s >= 0 ? Math.min(1, s) * half + Math.max(0, s - 1) * Math.PI : Math.max(-1, s) * (2 * Math.PI - half) + Math.min(0, s + 1) * Math.PI;
  turned(tmp, n, angle, f);
  r.speed = Math.hypot(vel[1], lip.along);

  // (coming down along it, not just straight back in)
  if (vel[1] < 0 && b.again <= 0 && input.drift && Math.abs(lip.along) > 0.8 && b.t > 0.25 && p[1] < lip.h + 0.3 && catchEdge(r, b, input, true)) return;
  if (vel[1] < 0 && p[1] <= surf(p[0], p[2], s1).h) {
    p[1] = s1.h;
    vel[0] = lip.ov * lip.along;
    vel[2] = -lip.ou * lip.along;
    land(r, b, s1);
  }
}

/** Down: along whatever it is, with the speed that was going that way */
function land(r: RideState, b: ParkBoard, s: Surf) {
  const sk = r.skate;
  const { f, n, vel } = b;
  const lip = b.lip;
  normalOf(s, n);
  const into = -dot(vel, n);
  const spun = sk.spin;
  if (lip) {
    // named for what it was: how high, and which way round
    const high = b.top - lip.h;
    const turns = Math.round(spun / Math.PI);
    if (sk.grabT > 0.18) sk.bonus.unshift({ name: grabName(sk.stance, r.steer), points: Math.round((150 + 300 * sk.grabT) / 10) * 10 });
    if (high > 0.45) sk.bonus.unshift({ name: turns === 0 ? 'Fakie air' : turns * sk.stance > 0 ? 'Backside air' : 'Frontside air', points: Math.round((100 + 220 * high) / 10) * 10 });
  }
  set(tmp, vel[0] + n[0] * into, vel[1] + n[1] * into, vel[2] + n[2] * into);
  const v = Math.hypot(tmp[0], tmp[1], tmp[2]);
  if (v > 0.6) copy(f, tmp);
  lay(f, n);
  b.mode = 'roll';
  b.steep = n[1] < 0.95;
  r.speed = Math.min(TOP, v);
  r.airborne = false;
  r.yawRate = 0;
  sk.grab = Math.min(sk.grab, 0.4);
  write(r, b);
  if (into > 2.5) sfx('rideLand', r.x, r.y, r.z, into / 10);
  landSkate(r, true, into);
  b.lip = null;
  b.popAtLip = false;
}

/** What a hand on the board's called: by which way you're facing and leaning */
const grabName = (stance: 1 | -1, steer: number) => (Math.abs(steer) < 0.3 ? 'Indy' : steer * stance > 0 ? 'Melon' : 'Stalefish');

/* --- Grinding ---------------------------------------------------------------------------------------- */

const STYLE_NAME = { grind: '50-50', slide: 'Boardslide', nose: 'Nosegrind', tail: '5-0' };

/** Onto the nearest edge, if there's one in reach that it's going along.
    `keen`: come at it on purpose, over a lip, so any angle will do. */
function catchEdge(r: RideState, b: ParkBoard, input: RideInput, keen: boolean): boolean {
  const { p, vel } = b;
  const held = input.drift;
  const rolling = b.mode === 'roll';
  const vu = rolling ? b.f[0] * r.speed : b.lip ? b.lip.ov * b.lip.along : vel[0];
  const vv = rolling ? b.f[2] * r.speed : b.lip ? -b.lip.ou * b.lip.along : vel[2];
  const flat = Math.hypot(vu, vv);
  const out = keen ? 0.45 : held ? 0.5 : 0.27;
  let best = -1;
  let bestD = out;
  let bestAt = 0;
  for (let i = 0; i < EDGES.length; i++) {
    const e = EDGES[i];
    if (keen !== (e.kind === 'coping') && (keen || !held)) continue;
    const at = clamp(((p[0] - e.a[0]) * (e.b[0] - e.a[0]) + (p[2] - e.a[2]) * (e.b[2] - e.a[2])) / ((e.b[0] - e.a[0]) ** 2 + (e.b[2] - e.a[2]) ** 2), 0, 1);
    const du = p[0] - e.a[0] - (e.b[0] - e.a[0]) * at;
    const dv = p[2] - e.a[2] - (e.b[2] - e.a[2]) * at;
    const d = Math.hypot(du, dv);
    if (d > bestD) continue;
    const dy = p[1] - e.a[1] - (e.b[1] - e.a[1]) * at;
    if (!keen && (dy < -0.1 || dy > (held ? 0.3 : 0.12) + Math.max(0, -vel[1]) * 0.012)) continue;
    // going its way? (and not just off the end of it)
    const a = Math.abs(vu * e.d[0] + vv * e.d[2]);
    if (!keen && (a < 1.2 || a < flat * (held ? 0.35 : 0.8))) continue;
    if (!keen && b.last >= 0 && b.again > 0 && b.last === i) continue;
    const way = vu * e.d[0] + vv * e.d[2] >= 0 ? 1 : -1;
    if (((way > 0 && at > 0.985) || (way < 0 && at < 0.015)) && (way > 0 ? e.next : e.prev) < 0) continue;
    best = i;
    bestD = d;
    bestAt = at;
  }
  if (best < 0) return false;
  const e = EDGES[best];
  const sk = r.skate;
  const run = vu * e.d[0] + vv * e.d[2];
  const way = (Math.abs(run) > 0.3 ? Math.sign(run) : Math.sign(b.f[0] * e.d[0] + b.f[2] * e.d[2]) || 1) as 1 | -1;
  // which way the board's pointing, against the way it'll go
  const nose = Math.atan2(b.f[0], b.f[2]) + (b.lip ? 0 : sk.spin) - Math.atan2(e.d[0] * way, e.d[2] * way);
  const off = wrap(nose);
  const across = Math.abs(Math.abs(off) - Math.PI / 2) < 0.75 || Math.abs(input.steer) > 0.6;
  const style = !keen && across ? 'slide' : input.throttle > 0.5 && !keen ? 'nose' : input.brake > 0.5 ? 'tail' : 'grind';
  // what was done on the way to it counts, once you're off it and down
  if (sk.trick && sk.trick.t / TRICKS[sk.trick.kind].T > 0.3) sk.combo.push(sk.trick.kind);
  for (const k of sk.combo) sk.bonus.push({ name: TRICKS[k].name, points: TRICKS[k].points });
  Object.assign(sk, { combo: [], trick: null, next: null, flip: 0, shuv: 0, popped: false, grab: 0, grabT: 0, airT: 0, landT: 0, landK: 0.5, caught: 0 });
  sk.spin = keen ? 0 : Math.abs(off) > 2.36 ? off : off;
  const y = e.a[1] + (e.b[1] - e.a[1]) * bestAt;
  b.rail = {
    edge: best,
    at: bestAt * e.L,
    way,
    name: STYLE_NAME[style],
    style,
    d: 0,
    off: [p[0] - (e.a[0] + (e.b[0] - e.a[0]) * bestAt), p[1] - y, p[2] - (e.a[2] + (e.b[2] - e.a[2]) * bestAt)],
  };
  // (most of what you came with goes the way it does)
  r.speed = Math.max(2, Math.abs(run) + 0.6 * Math.max(0, flat - Math.abs(run)));
  b.mode = 'rail';
  b.lip = null;
  b.steep = false;
  b.popAtLip = false;
  r.airborne = false;
  r.yawRate = 0;
  sfx('clank', r.x, r.y, r.z, e.kind === 'ledge' ? 0.5 : 1);
  return true;
}

function slide(r: RideState, b: ParkBoard, input: RideInput, h: number) {
  const sk = r.skate;
  const g = b.rail!;
  let e = EDGES[g.edge];
  const { f, n } = b;
  r.speed -= G * e.d[1] * g.way * h * 0.6;
  r.speed -= RAIL_DRAG[e.kind] * h;
  if (r.boost > 0) r.boost = Math.max(0, r.boost - h);
  if (r.speed < RAIL_LEAST) {
    offRail(r, b, 'slow', input);
    return;
  }
  g.d += r.speed * h;
  g.at += g.way * r.speed * h;
  while (g.at > e.L || g.at < 0) {
    const on = g.at > e.L ? e.next : e.prev;
    if (on < 0) {
      g.at = clamp(g.at, 0, e.L);
      place(b, e, g);
      offRail(r, b, 'end', input);
      return;
    }
    g.at = g.at > e.L ? g.at - e.L : g.at + EDGES[on].L;
    g.edge = on;
    e = EDGES[on];
  }
  // hopped onto it from where it was
  const k = Math.exp(-h * 16);
  set(g.off, g.off[0] * k, g.off[1] * k, g.off[2] * k);
  place(b, e, g);
  // along it, deck up; the board across it in a slide
  const ease = 1 - Math.exp(-h * 14);
  set(n, n[0] * (1 - ease), n[1] * (1 - ease) + ease, n[2] * (1 - ease));
  unit(n);
  set(tmp, e.d[0] * g.way, e.d[1] * g.way, e.d[2] * g.way);
  set(f, f[0] + (tmp[0] - f[0]) * ease, f[1] + (tmp[1] - f[1]) * ease, f[2] + (tmp[2] - f[2]) * ease);
  lay(f, n);
  const near = Math.round(sk.spin / Math.PI) * Math.PI;
  const to = g.style === 'slide' ? (sk.spin >= 0 ? 1 : -1) * (Math.PI / 2) : near;
  sk.spin += (to - sk.spin) * ease;
}

/** Put the board on its edge (and however far from it it still is) */
function place(b: ParkBoard, e: (typeof EDGES)[number], g: OnRail) {
  set(b.p, e.a[0] + e.d[0] * g.at + g.off[0], e.a[1] + e.d[1] * g.at + g.off[1], e.a[2] + e.d[2] * g.at + g.off[2]);
}

/** Off the edge: popped, off the end of it, or out of speed */
function offRail(r: RideState, b: ParkBoard, how: 'pop' | 'end' | 'slow', input: RideInput) {
  const sk = r.skate;
  const g = b.rail!;
  const e = EDGES[g.edge];
  const { p, f, n, vel } = b;
  b.rail = null;
  b.again = 0.3;
  b.last = g.edge;
  if (g.d >= 0.8) sk.bonus.push({ name: `${g.name} ${Math.max(1, Math.round(g.d))} m`, points: railWorth(g) });
  set(tmp, e.d[0] * g.way, e.d[1] * g.way, e.d[2] * g.way);
  const v = r.speed;
  // (to its left, going the way you are)
  const left: V3 = [n[1] * tmp[2] - n[2] * tmp[1], 0, n[0] * tmp[1] - n[1] * tmp[0]];
  const lean = how === 'pop' ? input.steer * 1.5 : 0;
  set(vel, tmp[0] * v + left[0] * lean, Math.max(tmp[1] * v, -2) + (how === 'pop' ? RAIL_POP : 0.9), tmp[2] * v + left[2] * lean);
  if (e.kind === 'coping') {
    // back into the ramp it's the edge of (the spine: whichever side you lean to)
    let inU = e.iu;
    const inV = e.iv;
    if (QUARTERS[e.wall - 1]?.spine && (input.steer * left[0] > 0.3 || input.steer * left[0] < -0.3)) inU = Math.sign(input.steer * left[0]);
    const T = flight(vel[1], 0.6, G);
    const come = Math.max(0.34 / T, 0.7);
    vel[0] = tmp[0] * v + inU * come;
    vel[2] = tmp[2] * v + inV * come;
    p[0] += inU * 0.05;
    p[2] += inV * 0.05;
  } else if (how === 'slow') {
    vel[0] += left[0] * 0.9;
    vel[2] += left[2] * 0.9;
  } else p[1] += 0.03;
  copy(f, tmp);
  lay(f, n);
  r.airborne = true;
  sk.airT = how === 'pop' ? 0 : 0.05;
  // (a hair off square, so that it straightens the way it came)
  if (g.style === 'slide') sk.spin *= 0.98;
  takeOff(b);
}
