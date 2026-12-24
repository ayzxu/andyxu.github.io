/* ballPhysics — the balls on the fields: a soccer ball, basketballs, tennis
   balls. Each falls, bounces (livelier on a court than on grass, deader in
   snow), rolls to a stop, glances off walls, posts, fences, stands and
   people (knocking into someone hard makes them flinch), and a basketball
   rattles round a hoop's rim and off its backboard. One that drops down
   through a rim is a basket: it's counted (yours as HOME on the Gesling
   scoreboard, the pickup games' as GUEST) and cheered with a swish. A ball
   is held (in your hands, or a player's, or flown by a tennis rally's
   script) when something else is moving it. Ballgames.tsx draws them;
   fieldPlay.ts plays with them. */

import * as THREE from 'three';
import { postAt, solidAt, standAt } from './world';
import { hitPerson, personAt, type Person } from './crowdSim';
import { BOARD, HOOPS, RIM, type Hoop } from './venues';
import { SNOW } from './materials';
import { sfx } from './sfx';
import { goalBy, goalLocal, goalWorld, hitGoal, type Goal, type InGoal } from './goal';

/** volley: a volleyball; spike: a spikeball (roundnet) ball, small and soft */
export type BallKind = 'basket' | 'soccer' | 'tennis' | 'volley' | 'spike';

export type Ball = {
  kind: BallKind;
  r: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** how it's turned, and turning (rad/s about each axis) */
  q: THREE.Quaternion;
  wx: number;
  wy: number;
  wz: number;
  /** what's moving it instead of physics: you, a player, a rally, or nothing */
  held: null | 'you' | 'script' | Person;
  /** who touched it last, and when; and where a shot was taken from */
  by: null | 'you' | Person;
  byT: number;
  /** the last person it glanced off (not sent off by), and when */
  touch: Person | null;
  touchT: number;
  shotFrom: number;
  /** on the ground, and how long it's sat still */
  grounded: boolean;
  still: number;
  /** when it last went through a hoop (so it counts once) */
  scoredT: number;
  /** where it's put back if it ends up lost */
  home: [number, number, number];
  /** yours to play with, or a pickup game's */
  free: boolean;
  /** drawn this far off where it is, for a moment (it's just been heard to be somewhere else) */
  shift?: [number, number, number];
  /** drawn flattened along (x, y, z) by this much of its width (−: drawn out), as it's struck */
  squash?: { k: number; x: number; y: number; z: number };
};

export const SIZE: Record<BallKind, number> = { basket: 0.12, soccer: 0.11, tennis: 0.034, volley: 0.105, spike: 0.05 };
/** how much of a bounce comes back, how fast rolling dies away (per second,
    and m/s² on top), and how much the air slows it */
const BOUNCE: Record<BallKind, number> = { basket: 0.78, soccer: 0.58, tennis: 0.72, volley: 0.55, spike: 0.5 };
const ROLL: Record<BallKind, [number, number]> = { basket: [0.35, 0.3], soccer: [0.45, 0.4], tennis: [0.5, 0.35], volley: [0.6, 0.5], spike: [0.8, 0.6] };
const DRAG: Record<BallKind, number> = { basket: 0.02, soccer: 0.03, tennis: 0.12, volley: 0.05, spike: 0.09 };
const GRAVITY = 9.81;

/** Every ball there is */
export const balls: Ball[] = [];

/** The baskets: yours (HOME) and the pickup games' (GUEST) */
export const tally = { home: 0, guest: 0 };
/** Baskets just scored, for Ballgames.tsx to cheer (it empties this) */
export const scored: { x: number; y: number; z: number; you: boolean; points: number }[] = [];

/** a basketball let go for the rim: backspin off the fingertips (rad/s, a little over two turns a second) */
export const SHOT_SPIN = -14;
/** The world's clock as the balls see it */
let clock = 0;
export const ballClock = () => clock;

export function makeBall(kind: BallKind, x: number, y: number, z: number, free: boolean): Ball {
  return {
    kind,
    r: SIZE[kind],
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
    wx: 0,
    wy: 0,
    wz: 0,
    held: null,
    by: null,
    byT: -10,
    touch: null,
    touchT: -10,
    shotFrom: 0,
    grounded: false,
    still: 0,
    scoredT: -10,
    home: [x, y, z],
    free,
  };
}

/** the fastest a ball's set spinning by a hand or a bounce (rad/s): any more and it only flickers */
export const SPIN_MOST = 30;

/** It turns end over end the way (vx, vz) goes, at w (rad/s: + over the top,
    − back toward whoever sent it), with `side` of sidespin */
export function spinAlong(b: Ball, vx: number, vz: number, w: number, side = 0) {
  const v = Math.hypot(vx, vz) || 1;
  b.wx = (vz / v) * w;
  b.wy = side;
  b.wz = (-vx / v) * w;
}

/** Any number from 0 to 1 for a touch, the same for the same touch (not
    Math.random's: those are the games' dice, and how a ball's drawn turning
    is only how it looks) */
export const quirk = (n: number) => {
  const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Send a ball off at (vx, vy, vz), touched by `by`, turning at `spin`
    (spinAlong's; left out, as it usually would) */
export function launch(b: Ball, vx: number, vy: number, vz: number, by: Ball['by'], spin?: number) {
  b.held = null;
  b.vx = vx;
  b.vy = vy;
  b.vz = vz;
  b.by = by;
  b.byT = clock;
  b.grounded = false;
  b.still = 0;
  // backspin on a shot, topspin on a kick
  spinAlong(b, vx, vz, spin ?? (b.kind !== 'basket' ? 4 : vy > 3 ? SHOT_SPIN : -6));
}

/** Put a ball back where it belongs, at rest */
export function returnHome(b: Ball) {
  b.held = null;
  [b.x, b.y, b.z] = b.home;
  b.vx = b.vy = b.vz = 0;
  b.wx = b.wy = b.wz = 0;
  b.grounded = false;
  b.still = 0;
}

/** The hoop nearest a point, within `reach` metres (on the level) */
export function hoopNear(x: number, z: number, reach: number): Hoop | null {
  let best: Hoop | null = null;
  let bd = reach;
  for (const h of HOOPS) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

/** The launch velocity that drops a ball from p through the hoop's rim,
    arcing in at about `angle` (radians up from level when it leaves), with
    a miss of up to `error` metres */
export function shotAt(px: number, py: number, pz: number, h: Hoop, error: number, angle = 0.95): [number, number, number] {
  // aim a touch short of the middle, so a ball that's off hits the rim
  // rather than the board
  const ex = (Math.random() - 0.5) * 2 * error;
  const ez = (Math.random() - 0.5) * 2 * error;
  const tx = h.x + ex - h.nx * 0.02;
  const tz = h.z + ez - h.nz * 0.02;
  const dx = tx - px;
  const dz = tz - pz;
  const d = Math.max(0.3, Math.hypot(dx, dz));
  const dy = h.y + 0.02 + (Math.random() - 0.5) * error * 0.3 - py;
  // the steeper the angle, the softer it drops in; flatten it if it can't reach
  let a = angle;
  let v2 = 0;
  for (let k = 0; k < 6; k++) {
    const den = 2 * Math.cos(a) ** 2 * (d * Math.tan(a) - dy);
    if (den > 0.05) {
      v2 = (GRAVITY * d * d) / den;
      break;
    }
    a = Math.min(1.45, a + 0.1);
  }
  const v = Math.sqrt(Math.max(1, v2));
  return [(dx / d) * v * Math.cos(a), v * Math.sin(a), (dz / d) * v * Math.cos(a)];
}

const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

/** Turn a ball on by dt, as it's spinning (the balls below do it for
    themselves; a game that moves its own ball asks for it) */
export function turnBall(b: Ball, dt: number) {
  const w = Math.hypot(b.wx, b.wy, b.wz);
  if (w <= 1e-4) return;
  tmpV.set(b.wx / w, b.wy / w, b.wz / w);
  b.q.premultiply(tmpQ.setFromAxisAngle(tmpV, w * dt)).normalize();
}

/** Never faster than SPIN_MOST */
function capSpin(b: Ball) {
  const w = Math.hypot(b.wx, b.wy, b.wz);
  if (w <= SPIN_MOST) return;
  b.wx *= SPIN_MOST / w;
  b.wy *= SPIN_MOST / w;
  b.wz *= SPIN_MOST / w;
}

/** Its spin on by dt toward (wx, 0, wz), at `rate` a second: toward none in
    someone's grip (quick) or the air (slow) */
export function easeSpin(b: Ball, dt: number, rate: number, wx = 0, wz = 0) {
  const k = 1 - Math.exp(-rate * dt);
  b.wx += (wx - b.wx) * k;
  b.wy -= b.wy * k;
  b.wz += (wz - b.wz) * k;
  capSpin(b);
}

/** How soon a hand's grip stills it, the ground has it rolling, and the air slows it (a second) */
const HELD_RATE = 22;
const ROLL_RATE = 18;
const AIR_RATE = 0.12;
/** Held, gripped: still in a moment */
export const stillBall = (b: Ball, dt: number) => easeSpin(b, dt, HELD_RATE);
/** Rolling along level ground at (vx, vz): turning as fast as it's going, once it's gripped */
export const rollBall = (b: Ball, vx: number, vz: number, dt: number) => easeSpin(b, dt, ROLL_RATE, vz / b.r, -vx / b.r);
/** In the air: as it was sent off, near enough */
export const flyBall = (b: Ball, dt: number) => easeSpin(b, dt, AIR_RATE);

/** A ball in someone's hands, on by dt: bounced along, it rolls forward off
    the fingers, the way they face (fx, fz), more on the run; held, it's
    gripped, and still */
export function turnHeld(b: Ball, dt: number, bounced: boolean, fx: number, fz: number, speed = 0) {
  const w = bounced ? 5 + 0.9 * speed : 0;
  easeSpin(b, dt, bounced ? 10 : 24, fz * w, -fx * w);
  turnBall(b, dt);
}

/** What it's bounced off (unit normal n) takes hold of it: `k` of the way
    to rolling along it at (vx, vy, vz) */
export function gripBall(b: Ball, nx: number, ny: number, nz: number, vx: number, vy: number, vz: number, k: number) {
  b.wx += ((ny * vz - nz * vy) / b.r - b.wx) * k;
  b.wy += ((nz * vx - nx * vz) / b.r - b.wy) * k;
  b.wz += ((nx * vy - ny * vx) / b.r - b.wz) * k;
  capSpin(b);
}

/** Off level ground (a court, a net pulled tight), going on at (vx, vz):
    `k` of the way to rolling, or to as fast as a ball's ever drawn turning.
    (A small ball going quickly would roll far faster than that, and any
    bounce at all would have it spinning flat out: a slice's backspin should
    only be most of the way gone.) */
export function gripFlat(b: Ball, vx: number, vz: number, k: number) {
  const s = Math.min(1, (SPIN_MOST * b.r) / Math.max(1e-6, Math.hypot(vx, vz)));
  gripBall(b, 0, 1, 0, vx * s, 0, vz * s, k);
}

/** Push a ball out along a unit normal (nx, ny, nz) to `gap`, bouncing it
    with restitution e if it's going in; how hard it hit */
function bounceOff(b: Ball, nx: number, ny: number, nz: number, e: number): number {
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn >= 0) return 0;
  b.vx -= (1 + e) * vn * nx;
  b.vy -= (1 + e) * vn * ny;
  b.vz -= (1 + e) * vn * nz;
  // a glancing blow takes some of the speed along the surface too
  const keep = 0.92;
  b.vx *= keep;
  b.vz *= keep;
  if (vn < -0.4) gripBall(b, nx, ny, nz, b.vx, b.vy, b.vz, 0.4);
  return -vn;
}

/** The rim, the board and the pole of a hoop; and through it, a basket */
function hoopHits(b: Ball, h: Hoop, prev: [number, number, number]) {
  const prevY = prev[1];
  const dx = b.x - h.x;
  const dz = b.z - h.z;
  const flat = Math.hypot(dx, dz);
  // the rim, a ring: the nearest point of it to the ball
  const rx = flat > 1e-5 ? dx / flat : 1;
  const rz = flat > 1e-5 ? dz / flat : 0;
  const qx = h.x + rx * RIM;
  const qz = h.z + rz * RIM;
  const ox = b.x - qx;
  const oy = b.y - h.y;
  const oz = b.z - qz;
  const od = Math.hypot(ox, oy, oz);
  const reach = b.r + 0.012;
  if (od < reach && od > 1e-5) {
    const nx = ox / od;
    const ny = oy / od;
    const nz = oz / od;
    b.x = qx + nx * reach;
    b.y = h.y + ny * reach;
    b.z = qz + nz * reach;
    const hit = bounceOff(b, nx, ny, nz, 0.55);
    if (hit > 0.8) sfx('rim', b.x, b.y, b.z, Math.min(1.5, hit / 5));
  }
  // the backboard, a slab facing the court. Swept from where the ball was
  // this step, so a fast one can't step clean over its thin slab
  const ground = h.y - 3.05;
  const sx = -h.nz;
  const sz = h.nx;
  const pad = b.r + 0.02;
  const d = (b.x - h.bx) * h.nx + (b.z - h.bz) * h.nz;
  const d0 = (prev[0] - h.bx) * h.nx + (prev[2] - h.bz) * h.nz;
  const crossed = (d0 >= 0) !== (d >= 0);
  if (crossed || Math.abs(d) < pad) {
    // where it met the board's plane (or now, if it's only touching)
    const t = crossed ? d0 / (d0 - d) : 1;
    const cx = prev[0] + (b.x - prev[0]) * t;
    const cy = prev[1] + (b.y - prev[1]) * t;
    const cz = prev[2] + (b.z - prev[2]) * t;
    const across = (cx - h.bx) * sx + (cz - h.bz) * sz;
    if (Math.abs(across) < BOARD.half + b.r * 0.5 && cy > ground + BOARD.bottom - b.r * 0.5 && cy < ground + BOARD.top + b.r * 0.5) {
      // back out on the side it came from
      const s = crossed ? (d0 >= 0 ? 1 : -1) : d >= 0 ? 1 : -1;
      const off = s * pad - d;
      b.x += h.nx * off;
      b.z += h.nz * off;
      if (crossed) b.y = cy;
      const hit = bounceOff(b, h.nx * s, 0, h.nz * s, 0.6);
      if (hit > 1) sfx('board', b.x, b.y, b.z, Math.min(1.4, hit / 7));
    }
  }
  // down through the ring: a basket
  if (prevY > h.y && b.y <= h.y && b.vy < 0 && flat < RIM - b.r * 0.35 && clock - b.scoredT > 1.2) {
    b.scoredT = clock;
    // the net takes the pace off it
    b.vx *= 0.25;
    b.vz *= 0.25;
    b.vy *= 0.6;
    const you = b.by === 'you';
    const points = b.shotFrom > 6.75 ? 3 : 2;
    if (you) tally.home += points;
    else tally.guest += points;
    scored.push({ x: h.x, y: h.y, z: h.z, you, points });
    sfx('swish', h.x, h.y, h.z, 1);
  }
}

/** Soccer balls lying in a net, or on their way into one */
const inNet = new WeakSet<Ball>();
const inGoal: InGoal = { s: 0, y: 0, d: 0, vs: 0, vy: 0, vd: 0, in: false };

/** A loose soccer ball by a goal, just moved `h` seconds from `prev`: off
    the bar, or into the net and held there; and a cheer if you put it in */
function goalHits(b: Ball, g: Goal, prev: [number, number, number], h: number) {
  const o = inGoal;
  [o.s, o.d] = goalLocal(g, b.x, b.z);
  o.y = b.y - g.y;
  o.vs = b.vx * g.rx + b.vz * g.rz;
  o.vd = b.vx * g.ox + b.vz * g.oz;
  o.vy = b.vy;
  const was = (o.in = inNet.has(b));
  const { hit, hard } = hitGoal(g, o, b.r, h, goalLocal(g, prev[0], prev[2])[1]);
  if (o.in !== was) {
    if (o.in) inNet.add(b);
    else inNet.delete(b);
    if (o.in && b.by === 'you' && !b.held) sfx('cheer', g.x, g.y + 1.5, g.z, 0.6);
  }
  if (!hit && !o.in && (o.d > 0.2 || o.d < -3)) return;
  [b.x, b.z] = goalWorld(g, o.s, o.d);
  b.y = g.y + o.y;
  b.vx = o.vs * g.rx + o.vd * g.ox;
  b.vz = o.vs * g.rz + o.vd * g.oz;
  b.vy = o.vy;
  if (hit && hard > 1.5) sfx(hit === 'net' ? 'net' : 'doink', b.x, b.y, b.z, Math.min(1.3, hard / 12));
}

/**
 * Move every loose ball on by dt. `px, pz` is where you are: balls far from
 * you and at rest are left alone.
 */
export function stepBalls(dt: number, px: number, pz: number) {
  if (dt <= 0) return;
  clock += dt;
  const snowy = SNOW.amount.value;
  for (const b of balls) {
    if (b.held) continue;
    const far = Math.hypot(b.x - px, b.z - pz);
    if (far > 260 && b.grounded && b.still > 1) continue;
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    const n = Math.min(12, Math.max(1, Math.ceil((speed * dt) / 0.06)));
    const h = dt / n;
    // (the hoops it could reach this frame, however fast it's going)
    const near = 4 + speed * dt;
    const hoops = b.kind === 'basket' ? HOOPS.filter((o) => Math.abs(o.x - b.x) < near && Math.abs(o.z - b.z) < near) : [];
    const goal = b.kind === 'soccer' ? goalBy(b.x, b.z, 4 + speed * dt) : null;
    const e = BOUNCE[b.kind] * (1 - 0.45 * snowy);
    const [rollK, rollC] = ROLL[b.kind];
    let grounded = false;
    for (let k = 0; k < n; k++) {
      b.vy -= GRAVITY * h;
      const drag = 1 - DRAG[b.kind] * speed * 0.05 * h;
      b.vx *= drag;
      b.vy *= drag;
      b.vz *= drag;
      const prev: [number, number, number] = [b.x, b.y, b.z];
      // walls (buildings, a stand's risers): glance off, one way at a time
      const low = b.y - b.r * 0.4;
      const nx = b.x + b.vx * h;
      if (solidAt(nx + Math.sign(b.vx) * b.r * 0.7, low, b.z)) {
        if (Math.abs(b.vx) > 1.5) sfx('bounce', b.x, b.y, b.z, Math.abs(b.vx) / 8);
        b.vx = -b.vx * 0.5;
      } else b.x = nx;
      const nz = b.z + b.vz * h;
      if (solidAt(b.x, low, nz + Math.sign(b.vz) * b.r * 0.7)) {
        if (Math.abs(b.vz) > 1.5) sfx('bounce', b.x, b.y, b.z, Math.abs(b.vz) / 8);
        b.vz = -b.vz * 0.5;
      } else b.z = nz;
      b.y += b.vy * h;
      // trunks, lamp posts, fences, poles
      const p = postAt(b.x, b.z, b.r, b.y - b.r);
      if (p) {
        const ox = b.x - p.x;
        const oz = b.z - p.z;
        const d = Math.hypot(ox, oz) || 1;
        b.x = p.x + (ox / d) * (p.r + b.r + 0.005);
        b.z = p.z + (oz / d) * (p.r + b.r + 0.005);
        const hit = bounceOff(b, ox / d, 0, oz / d, 0.45);
        if (hit > 1.5) sfx(p.kind === 'pier' ? 'rim' : 'bounce', b.x, b.y, b.z, Math.min(1, hit / 12));
      }
      // people: it bounces off, and a hard one makes them flinch
      if (far < 60) {
        const w = personAt(b.x, b.y, b.z, b.r, b.held === null && b.by && b.by !== 'you' && clock - b.byT < 0.4 ? b.by : undefined);
        if (w) {
          const ox = b.x - w.x;
          const oz = b.z - w.z;
          const d = Math.hypot(ox, oz) || 1;
          const hard = Math.hypot(b.vx, b.vz) > 7;
          if (hard) hitPerson(w, b.vx, b.vz);
          b.touch = w;
          b.touchT = clock;
          b.x = w.x + (ox / d) * (0.3 * w.look.size + b.r);
          b.z = w.z + (oz / d) * (0.3 * w.look.size + b.r);
          bounceOff(b, ox / d, 0, oz / d, 0.3);
        }
      }
      for (const o of hoops) hoopHits(b, o, prev);
      if (goal) goalHits(b, goal, prev, h);
      // the floor (or a stand's tier, or a roof) under it
      // (from the higher of where it was and where it is: a fast drop would
      // otherwise look below a roof or a tier it went through in one step)
      const floor = standAt(b.x, b.z, Math.max(b.y, prev[1]) - b.r - 0.65).y;
      if (b.y - b.r <= floor) {
        b.y = floor + b.r;
        if (b.vy < 0) {
          const hit = -b.vy;
          b.vy = hit * e;
          if (b.vy < 0.5) b.vy = 0;
          else gripBall(b, 0, 1, 0, b.vx, 0, b.vz, 0.45);
          if (hit > 1.1)
            sfx(
              b.kind === 'basket' ? 'hoopsBounce' : b.kind === 'tennis' ? 'tennisBounce' : 'bounce',
              b.x,
              b.y,
              b.z,
              Math.min(1.5, hit / (b.kind === 'tennis' ? 12 : 6)) * (b.kind === 'soccer' ? 0.5 : 1),
            );
        }
        grounded = b.vy === 0;
        if (grounded) {
          // rolling: dies away, faster in snow
          const v = Math.hypot(b.vx, b.vz);
          if (v > 0) {
            const slow = Math.min(v, (rollK * v + rollC) * (1 + snowy * 2.5) * h);
            b.vx *= (v - slow) / v;
            b.vz *= (v - slow) / v;
          }
        }
      }
    }
    b.grounded = grounded;
    // rolling turns it as it goes; in the air it keeps its spin
    if (grounded) {
      b.wx = b.vz / b.r;
      b.wy = 0;
      b.wz = -b.vx / b.r;
    }
    turnBall(b, dt);
    const moving = Math.hypot(b.vx, b.vy, b.vz);
    if (grounded && moving < 0.04) {
      b.vx = b.vz = 0;
      b.still += dt;
    } else b.still = 0;
    // lost down a hole, or under the world: back where it was
    if (b.y < -50) returnHome(b);
  }
}
