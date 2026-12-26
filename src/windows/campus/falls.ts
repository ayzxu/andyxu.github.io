/* falls — people run over, and what becomes of them.

   Anyone hit hard enough to go down (crowdSim.ts says who, and how hard) is
   let go of as they were that moment, mid-stride or sat on the grass, and
   from there they're a ragdoll's (ragdoll.ts): over the bonnet, into the
   wall, down the bank, whatever's there. This is what ties the two
   together. It finds what's round them, moves the person along with their
   body, and once they've lain there a bit has them get up from however they
   ended up: rolled out flat from the heap they were in, and up the way
   crowdPose.ts's `rise` goes.

   So many at once, near you. Anyone past that goes over the simple way, as
   crowdSim.ts has it. */

import { Act, people, type Person } from './crowdSim';
import { HIP, NECK, SHIN, SHOULDER, THIGH, UPPER, FORE, limb, poseOf, type Pose } from './crowdPose';
import { WAIST, type Legs } from './contact';
import { scrapPose } from './scrap';
import type { Skeleton } from './humans';
import { Part, letGo, lyingOf, push, stance, stanceOf, stepRagdoll, tumble, uprightOf, wake, type Around, type Build, type Hull, type Pole, type Ragdoll, type Stance } from './ragdoll';
import type { PlayerState } from './runner';
import { sfx } from './sfx';
import { CAR_BODIES, isCarBody } from './sportsCars';
import { CAR_TYPES, SPORTS, cars, type CarType } from './trafficSim';
import type { Spec } from './vehicle';
import { STEP, floorAt, postsNear, roofAt, wallAt, type Post } from './world';
import { jack } from './carjack';
import { bleed, struck as wound } from './blood';

/** Someone who's a ragdoll: their body, how it's lying, and how much of how
    they're drawn is that (1, then less and less as they get up) */
export type Limp = { doll: Ragdoll; now: Stance; weight: number; ridden: number; jolted: number };

/** At most this many at once, and no further from you than this */
export const MOST = 12;
const NEAR = 75;

/* --- What's round a body --------------------------------------------------------------- */

/** How far over their underside something can be and still be floor they'd ride up onto, not a wall */
const LEDGE = 0.3;
const floorUnder = (x: number, z: number, low: number) => Math.max(floorAt(x, z, low + LEDGE - STEP).y, roofAt(x, z, low + LEDGE - STEP));

const posts: Post[] = [];
export const around: Around = { floor: floorUnder, wall: wallAt, hulls: [], poles: [] };

type Side = Hull['sides'][number];
/** A car's two shapes by its type: the body, sloped to scoop at the front
    and falling away along the bonnet, and the cabin with its screens raked */
const shapes = new Map<CarType, [Side[], Side[]]>();
function shapeOf(t: CarType): [Side[], Side[]] {
  let s = shapes.get(t);
  if (s) return s;
  const L = t.len / 2;
  const W = t.wid / 2;
  const H = t.clear + t.bodyH;
  const front = t.cabinLen / 2 - t.cabinBack;
  const rear = -t.cabinLen / 2 - t.cabinBack;
  const flat: Side[] = [
    [0, 0, 1, W],
    [0, 0, -1, W],
    [0, -1, 0, -t.clear],
  ];
  const nose: Side = t.boxy ? [1, 0, 0, L] : [0.97, 0.243, 0, 0.97 * L + 0.243 * (t.clear + 0.12)];
  const bonnet: Side = t.boxy ? [0, 1, 0, H] : [0.105, 0.9945, 0, 0.105 * front + 0.9945 * H];
  const screen: Side = t.boxy ? [0.995, 0.1, 0, 0.995 * front + 0.1 * H] : [0.69, 0.724, 0, 0.69 * front + 0.724 * H];
  s = [
    [nose, bonnet, [-0.98, 0.199, 0, 0.98 * L + 0.199 * (t.clear + 0.2)], ...flat],
    [screen, [-0.75, 0.661, 0, -0.75 * rear + 0.661 * H], [0, 1, 0, H + t.cabinH], [0, 0.2, 0.98, 0.98 * W * 0.92 + 0.2 * H], [0, 0.2, -0.98, 0.98 * W * 0.92 + 0.2 * H], [0, -1, 0, 0.2 - H]],
  ];
  shapes.set(t, s);
  return s;
}

/** A rider and what they're on, for anything smaller than a car: a block with a sloped front (made for its size, and kept) */
const blocks = new Map<string, Side[]>();
/** How tall one of them is with its rider on, for whoever it runs into */
const TALL: Record<string, number> = { sport: 1.25, scooter: 1.4, kart: 0.72, buggy: 0.62, skate: 1.45 };
function blockOf(spec: Spec): Side[] {
  let s = blocks.get(spec.body);
  if (s) return s;
  let L = 0;
  let back = 0;
  let W = 0;
  for (const [a, r] of spec.footprint) {
    L = Math.max(L, a + r);
    back = Math.min(back, a - r);
    W = Math.max(W, r);
  }
  const tall = TALL[spec.body] ?? 1;
  s = [
    [0.95, 0.312, 0, 0.95 * L + 0.312 * tall * 0.4],
    [-1, 0, 0, -back],
    [0, 0, 1, W],
    [0, 0, -1, W],
    [0, 1, 0, tall],
    [0, -1, 0, -0.32],
  ];
  blocks.set(spec.body, s);
  return s;
}

/** What you're riding, as something to be hit by: the scene says each frame */
export const mount = { spec: null as Spec | null };

const pool: Hull[] = [];
function hull(x: number, y: number, z: number, fx: number, fz: number, vx: number, vz: number, sides: Side[], reach: number) {
  const h = (pool[around.hulls.length] ??= { x: 0, y: 0, z: 0, fx: 0, fz: 1, vx: 0, vz: 0, sides, reach: 0 });
  h.x = x;
  h.y = y;
  h.z = z;
  h.fx = fx;
  h.fz = fz;
  h.vx = vx;
  h.vz = vz;
  h.sides = sides;
  h.reach = reach;
  around.hulls.push(h);
}
function carHull(t: CarType, x: number, y: number, z: number, fx: number, fz: number, vx: number, vz: number) {
  const [body, cabin] = shapeOf(t);
  const reach = Math.hypot(t.len / 2, t.wid / 2) + 0.3;
  hull(x, y, z, fx, fz, vx, vz, body, reach);
  hull(x, y, z, fx, fz, vx, vz, cabin, reach);
}

/** What there is round (x, z) to land on and run into, `reach` metres about.
    `s`: you, if what you're riding counts */
export function lookAround(x: number, z: number, reach: number, s: PlayerState | null): Around {
  around.hulls.length = 0;
  around.poles = postsNear(x, z, reach, posts) as Pole[];
  for (const c of cars) {
    if (c === jack.car && s) continue;
    const t = CAR_TYPES[c.type];
    if (Math.hypot(c.x - x, c.z - z) > reach + t.len / 2) continue;
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    carHull(t, c.x, c.y, c.z, fx, fz, fx * c.speed + c.kx, fz * c.speed + c.kz);
  }
  if (s && s.mode === 'ride' && mount.spec) {
    const r = s.ride;
    const spec = mount.spec;
    if (Math.hypot(r.x - x, r.z - z) < reach + 3) {
      const h = r.heading + r.slide;
      const fx = -Math.sin(h);
      const fz = -Math.cos(h);
      const vx = -Math.sin(r.heading) * r.speed;
      const vz = -Math.cos(r.heading) * r.speed;
      if (jack.car) carHull(CAR_TYPES[jack.car.type], r.x, r.y, r.z, fx, fz, vx, vz);
      else if (isCarBody(spec.body)) carHull(CAR_TYPES[SPORTS + CAR_BODIES.indexOf(spec.body)], r.x, r.y, r.z, fx, fz, vx, vz);
      else hull(r.x, r.y, r.z, fx, fz, vx, vz, blockOf(spec), 1.7);
    }
  }
  return around;
}

/* --- Their bodies ------------------------------------------------------------------------- */

const PLAIN: Build = { hip: [HIP[0], HIP[1], 0], thigh: THIGH, shin: SHIN, waist: WAIST, shoulder: [SHOULDER[0], SHOULDER[1], 0], upper: UPPER, fore: FORE, neck: [0, NECK, 0] };
const builds = new WeakMap<Skeleton, Build>();
function buildOf(sk: Skeleton | null): Build {
  if (!sk) return PLAIN;
  let b = builds.get(sk);
  if (!b) builds.set(sk, (b = { hip: sk.hip, thigh: sk.thigh, shin: sk.shin, waist: WAIST, shoulder: sk.shoulder, upper: sk.upper, fore: sk.fore, neck: sk.neck }));
  return b;
}

/** A turn of rx, then ry, then rz (as three's 'XYZ', or 'YXZ'), into `out` at part i */
function euler(out: Float64Array, i: number, rx: number, ry: number, rz: number, yxz = false) {
  const c1 = Math.cos(rx / 2);
  const c2 = Math.cos(ry / 2);
  const c3 = Math.cos(rz / 2);
  const s1 = Math.sin(rx / 2);
  const s2 = Math.sin(ry / 2);
  const s3 = Math.sin(rz / 2);
  const k = i * 4;
  const f = yxz ? -1 : 1;
  out[k] = s1 * c2 * c3 + c1 * s2 * s3;
  out[k + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[k + 2] = c1 * c2 * s3 + f * s1 * s2 * c3;
  out[k + 3] = c1 * c2 * c3 - f * s1 * s2 * s3;
}

const pose: Pose = { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 };
const start = stance();
const fightLegs: Legs = { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 };

/** How someone's standing, as a stance: what crowdPose.ts has them doing, where Crowd.tsx draws it */
function standing(w: Person, t: number, sk: Skeleton | null, size: number): Stance {
  const b = buildOf(sk);
  const { react, fall } = w;
  // (as they were till now, not as they'd go over)
  w.react = Act.None;
  w.fall = 0;
  poseOf(w, t, pose, b.hip[1], sk ?? undefined);
  // (or in the middle of a fight, however that last had them)
  if (w.scrap) {
    Object.assign(fightLegs, { hx: b.hip[0], hy: b.hip[1], hz: b.hip[2], thigh: b.thigh, shin: b.shin });
    scrapPose(w, pose, 0, size, fightLegs);
  }
  w.react = react;
  w.fall = fall;
  const q = start.turns;
  const yaw = w.yaw + w.spin + (pose.yaw ?? 0);
  euler(q, Part.Hips, pose.lean, yaw, pose.roll ?? 0, true);
  euler(q, Part.Chest, pose.bend ?? 0, pose.twist ?? 0, pose.side ?? 0, true);
  euler(q, Part.Head, pose.nod, pose.turn, 0, true);
  const { legL, legR, armL, armR } = pose;
  euler(q, Part.ThighL, legL.rx, 0, legL.rz);
  euler(q, Part.ThighR, legR.rx, 0, legR.rz);
  euler(q, Part.ShinL, legL.bend, 0, 0);
  euler(q, Part.ShinR, legR.bend, 0, 0);
  euler(q, Part.FootL, legL.end, 0, 0);
  euler(q, Part.FootR, legR.end, 0, 0);
  euler(q, Part.ArmL, armL.rx, 0, armL.rz);
  euler(q, Part.ArmR, armR.rx, 0, armR.rz);
  euler(q, Part.ForeL, armL.bend, 0, armL.end);
  euler(q, Part.ForeR, armR.bend, 0, armR.end);
  // (tipped about the feet)
  const up = b.hip[1] * size;
  start.x = w.x + Math.sin(yaw) * Math.sin(pose.lean) * up;
  start.z = w.z + Math.cos(yaw) * Math.sin(pose.lean) * up;
  start.y = w.y + w.hop + pose.lift * size + Math.cos(pose.lean) * up;
  return start;
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How high what hit them is, where it hits: a bonnet, the front of a bike with someone on it */
function heightOf(s: PlayerState, by: string): number {
  if (by !== 'ride' || !mount.spec) return 0.95;
  const body = mount.spec.body;
  if (jack.car) return CAR_TYPES[jack.car.type].clear + CAR_TYPES[jack.car.type].bodyH;
  if (isCarBody(body)) return 0.78;
  return s.ride.skate.board ? 1.1 : (TALL[body] ?? 1);
}

/**
 * Someone struck, let go of. What hits them is lower than they are: it
 * takes the legs out from under them and the rest of them comes down onto
 * it. (Someone running into them, or the door of a car they're pulled out
 * of, takes hold higher up.)
 */
function begin(w: Person, s: PlayerState, t: number, sk: Skeleton | null, size: number): Limp {
  const hit = w.struck!;
  const speed = Math.hypot(hit.vx, hit.vz);
  const doll = letGo(buildOf(sk), size, standing(w, t, sk, size), w.vx * 0.15, 0, w.vz * 0.15, w.seed);
  const top = heightOf(s, hit.by);
  const floor = w.y;
  const lift = hit.up ? hit.up : hit.by === 'door' ? 3.6 : Math.min(3.2, 0.7 + speed * 0.075);
  for (let i = 0; i < doll.bodies.length; i++) {
    const b = doll.bodies[i];
    const y = b.y - floor;
    let k = 0.75;
    if (hit.by === 'ride' || hit.by === 'car') k = 0.92 - 0.62 * smooth(top - 0.25, top + 0.4, y);
    else if (hit.by === 'you') k = 0.3 + 0.55 * smooth(0.6, 1.3, y);
    // (kicked in the chest: all of them goes, and the arms and legs come along after)
    if (hit.by === 'kick') {
      const trail = i === Part.Hips || i === Part.Chest || i === Part.Head ? 1 : 0.72;
      push(doll, i, hit.vx * trail, lift * (0.8 + 0.2 * trail), hit.vz * trail);
    } else push(doll, i, hit.vx * k, lift * (0.75 + 0.5 * k), hit.vz * k);
  }
  // never dead straight: off the side a little, and turned
  const side = (w.seed * 7.3) % 1 < 0.5 ? -1 : 1;
  const n = speed || 1;
  const turn = (hit.by === 'door' ? 5 : 0.6 + speed * 0.05) * side;
  // (pulled out of a car, or run into by someone on foot: knocked over, not cut open)
  if (hit.by === 'ride' || hit.by === 'car') wound(doll, hit.vx * 1.4, hit.vz * 1.4);
  // (over backwards, for a kick)
  if (hit.by === 'kick') wound(doll, hit.vx * 0.8, hit.vz * 0.8);
  const over = hit.by === 'door' ? 4 : hit.by === 'kick' ? 5.5 : 0;
  tumble(doll, (hit.vz / n) * over, turn, (-hit.vx / n) * over);
  return { doll, now: stance(), weight: 1, ridden: 0, jolted: 0 };
}

/* --- Every frame ------------------------------------------------------------------------------ */

/** How long they lie there once they're still (s, and up to a second more), and the moment they take to roll out flat before they get up */
const LIE_STILL = 1.1;
const LIE_DOWN = 2.2;
const GATHER = 0.3;
/** how long over how much of the getting up they come out of the heap they lay in (s) */
const UNFOLD = 0.75;

let lastThud = 0;
let clock = 0;

/** Whoever's been hit since the last frame let go of, and everyone who has
    been moved on. `lookOf`: whose skeleton someone's drawn on, and how big. */
export function stepFalls(dt: number, t: number, s: PlayerState, lookOf: (w: Person) => { sk: Skeleton | null; size: number }) {
  if (dt <= 0) return;
  clock += dt;
  let going = 0;
  for (const w of people) if (w.limp) going++;
  for (const w of people) {
    if (w.struck && !w.limp) {
      if (w.far < NEAR && going < MOST) {
        const { sk, size } = lookOf(w);
        w.limp = begin(w, s, t, sk, size);
        w.vx = w.vz = w.vy = w.spinRate = 0;
        going++;
      }
      w.struck = null;
    }
    const l = w.limp;
    if (!l) continue;
    if (w.react === Act.GetUp || (w.react !== Act.Knocked && w.react !== Act.Down)) {
      // up, out of the heap they were in
      if (l.weight === 1) turnOut(w, l);
      l.weight = w.react === Act.GetUp ? Math.min(0.999, 1 - smooth(0, UNFOLD, w.reactT + GATHER)) : 0;
      if (l.weight <= 0) w.limp = null;
      continue;
    }
    const h = l.doll.bodies[0];
    const near = lookAround(h.x, h.z, 1.6 + Math.hypot(h.vx, h.vz) * dt, s);
    if (l.doll.settled || w.react === Act.Down) runOver(w, l, near, dt);
    stepRagdoll(l.doll, dt, near);
    offTheBonnet(l, near, dt);
    bleed(l.doll, dt);
    stanceOf(l.doll, l.now);
    follow(w, l);
    if (l.doll.thud > 2.2 && clock - lastThud > 0.07 && w.far < 40) {
      lastThud = clock;
      sfx('land', l.now.x, l.now.y, l.now.z, Math.min(1.4, l.doll.thud / 7));
    }
    if (l.doll.settled) {
      if (w.react === Act.Knocked) {
        w.react = Act.Down;
        // (they've been at it a while already: less of a lie down)
        w.reactT = LIE_DOWN - LIE_STILL;
      }
    } else {
      // (still going, or shoved again where they lay)
      w.react = Act.Knocked;
      w.reactT = 0;
    }
  }
}

/** Somebody still in the air, or on their way down, hit again: off they go afresh */
export function shove(w: Person, vx: number, vy: number, vz: number) {
  const d = w.limp?.doll;
  if (!d) return;
  wake(d);
  const h = d.bodies[0];
  // (as fast as that, whatever they were doing)
  const [ax, ay, az] = [vx - h.vx, vy - h.vy, vz - h.vz];
  for (let i = 0; i < d.bodies.length; i++) push(d, i, ax, ay, az);
  tumble(d, (vz / 10) * 3, 0, (-vx / 10) * 3);
  w.react = Act.Knocked;
  w.reactT = 0;
}

/** The person goes where their body goes */
function follow(w: Person, l: Limp) {
  const { x, y, z } = l.now;
  w.x = x;
  w.z = z;
  w.ox = x - w.rx;
  w.oz = z - w.rz;
  w.vx = w.vz = w.vy = 0;
  const floor = floorAt(x, z, y - 0.45).y;
  w.y = Number.isFinite(floor) ? floor : w.y;
  w.hop = Math.max(0, y - w.y - 0.2);
  w.fall = Math.max(0.02, Math.min(1, 1 - uprightOf(l.doll) * (w.hop > 0.2 ? 1 : 0.3)));
}

/** Lying there, and about to get up: which way round they are, and where
    that puts their feet, which is where the rest of the crowd has them */
function turnOut(w: Person, l: Limp) {
  const { hx, hz, back } = lyingOf(l.doll);
  w.fallBack = back;
  // (on their back their head's behind them)
  w.yaw = Math.atan2(-hx * back, -hz * back);
  w.spin = 0;
  const long = l.doll.build.hip[1] * l.doll.size;
  w.x = l.now.x - hx * long;
  w.z = l.now.z - hz * long;
  w.ox = w.x - w.rx;
  w.oz = w.z - w.rz;
  w.y = floorAt(w.x, w.z, l.now.y - 0.2).y;
  w.hop = 0;
  w.fall = 1;
  w.reactT = -GATHER;
}

/** Lying in the road with something coming: run over, and thrown about by it */
function runOver(w: Person, l: Limp, near: Around, dt: number) {
  l.jolted -= dt;
  const h = l.doll.bodies[0];
  for (const o of near.hulls) {
    const speed = Math.hypot(o.vx, o.vz);
    if (speed < 2) continue;
    const dx = h.x - o.x;
    const dz = h.z - o.z;
    const ahead = dx * o.fx + dz * o.fz;
    const left = dx * o.fz - dz * o.fx;
    // (its sides, but not its underside: under it is over them)
    if (o.sides.some(([a, u, c, d]) => u >= 0 && a * ahead + u * 0.3 + c * left > d + 0.3)) continue;
    wake(l.doll);
    if (l.jolted > 0) return;
    l.jolted = 0.35;
    const v = Math.min(9, speed) / speed;
    const side = Math.sign(left) || 1;
    for (let i = 0; i < l.doll.bodies.length; i++) {
      const k = 0.35 + 0.4 * Math.abs(Math.sin(i * 12.9 + w.seed * 78));
      push(l.doll, i, o.vx * v * k + o.fz * side * 1.4, 0.9 + 1.6 * k, o.vz * v * k - o.fx * side * 1.4);
    }
    wound(l.doll, o.vx, o.vz);
    sfx('squish', h.x, h.y, h.z, Math.min(1.5, speed / 12));
    return;
  }
}

/** Up on a bonnet or a roof: they don't ride there for ever, they slide off a side */
function offTheBonnet(l: Limp, near: Around, dt: number) {
  const d = l.doll;
  const h = d.bodies[0];
  const o = near.hulls.find((k) => Math.hypot(h.x - k.x, h.z - k.z) < k.reach + 0.2 && h.y > k.y + 0.5 && Math.hypot(k.vx, k.vz) > 1);
  if (!o || d.grounded > 0) {
    l.ridden = 0;
    return;
  }
  l.ridden += dt;
  // (a bike's front hasn't room for anyone: off it almost at once)
  const wait = o.reach < 2 ? 0.12 : 0.9;
  if (l.ridden < wait) return;
  const left = (h.x - o.x) * o.fz - (h.z - o.z) * o.fx;
  const side = Math.abs(left) > 0.05 ? Math.sign(left) : 1;
  const a = Math.min(o.reach < 2 ? 22 : 9, 2 + (l.ridden - wait) * 12) * dt * side;
  for (const b of d.bodies) {
    b.vx += o.fz * a;
    b.vz -= o.fx * a;
  }
}

/** Nobody a ragdoll any more (a world unloaded, a test begun) */
export function clearFalls() {
  for (const w of people) {
    w.limp = null;
    w.struck = null;
  }
}
