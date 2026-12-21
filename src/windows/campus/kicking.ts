/* kicking — kicking field goals on the campus's gridirons. Walk onto one
   and line up a kick: pick the distance (from a chip shot to 65 yards) and
   the hash it's spotted on, aim left or right, then a two-press meter, once
   to start it and once to set the power. The ball flies end over end with
   drag and a crosswind (different every kick), and it's good if it passes
   between the uprights above the crossbar. Clip an upright or the bar and it
   doinks, in or out. The state lives out here, like the buggy race's, for
   the scene and the HUD to share; the physics is pure, for the tests. */

import { pitchLocal, pitchWorld, UPRIGHTS, type Pitch } from './pitches';
import { PITCHES, groundAt } from './world';
import { sfx } from './sfx';
import { claimArea, releaseArea } from './keepOff';

/* --- The field -------------------------------------------------------------------- */

/** The gridiron you're on, if any (with a few metres' grace round it) */
export function fieldAt(x: number, z: number): Pitch | null {
  for (const p of PITCHES) {
    if (p.kind !== 'football') continue;
    const [u, v] = pitchLocal(p, x, z);
    if (Math.abs(u) < p.len / 2 + 8 && Math.abs(v) < p.wid / 2 + 6) return p;
  }
  return null;
}

/** A yard on this field: a gridiron is 120 of them, end line to end line */
export const yardOf = (p: Pitch) => p.len / 120;

export type Hash = 'left' | 'middle' | 'right';
export const HASHES: Hash[] = ['left', 'middle', 'right'];
/** College hashes, 40 ft apart (scaled to the field's width) */
const HASH_V = 6.1 / 48.77;

/** Field-goal distances, yards (the line of scrimmage + 17: the end zone,
    and the hold seven yards back) */
export const MIN_YARDS = 18;
export const MAX_YARDS = 65;

/** Where the ball's held for a kick: `yards` from the goalposts at end `end`
    (+1 or −1, along the pitch), on a hash (left and right as the kicker
    faces the posts) */
export function spotFor(p: Pitch, end: 1 | -1, yards: number, hash: Hash): { x: number; z: number } {
  const u = end * (p.len / 2 - yards * yardOf(p));
  // facing +u, the kicker's left is +v; facing −u, it's −v
  const side = hash === 'middle' ? 0 : (hash === 'left' ? 1 : -1) * end;
  const [x, z] = pitchWorld(p, u, side * HASH_V * p.wid);
  return { x, z };
}

/** The heading (0 north, positive west, like the player's) from a spot to
    the middle of the goalposts at `end` */
export function headingToPosts(p: Pitch, end: 1 | -1, x: number, z: number): number {
  const [gx, gz] = pitchWorld(p, end * (p.len / 2), 0);
  return Math.atan2(-(gx - x), -(gz - z));
}

/* --- The ball's flight ------------------------------------------------------------- */

const G = 9.81;
/** quadratic drag, per metre (a tumbling ball, 0.42 kg) */
export const DRAG = 0.0075;
/** launch: elevation, and the speed range the meter spans (m/s) */
export const LOFT = (37 * Math.PI) / 180;
export const SPEED_MIN = 15;
export const SPEED_MAX = 30;
/** the ball's radius, for clipping the posts (its long half-axis) */
const BALL_R = 0.14;
/** the posts' radii: an upright, the crossbar */
const UPRIGHT_R = 0.055;
const BAR_R = 0.07;

export type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number };

export const speedFor = (power: number) => SPEED_MIN + (SPEED_MAX - SPEED_MIN) * Math.max(0, Math.min(1, power));

/** A ball kicked from (x, z) along `heading` with the meter at `power` */
export function launch(x: number, z: number, heading: number, power: number): Ball {
  const v = speedFor(power);
  const h = Math.cos(LOFT) * v;
  return { x, y: groundAt(x, z) + 0.15, z, vx: -Math.sin(heading) * h, vy: Math.sin(LOFT) * v, vz: -Math.cos(heading) * h, spin: 0 };
}

/** One step of flight: gravity, and drag against the air (which moves with
    the wind, m/s) */
export function fly(b: Ball, wind: { x: number; z: number }, dt: number) {
  const rx = b.vx - wind.x;
  const rz = b.vz - wind.z;
  const sp = Math.hypot(rx, b.vy, rz);
  b.vx -= DRAG * sp * rx * dt;
  b.vy -= (G + DRAG * sp * b.vy) * dt;
  b.vz -= DRAG * sp * rz * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  // end over end, about twice a second at full speed
  b.spin += dt * 12 * Math.min(1, Math.hypot(b.vx, b.vz) / 20);
}

export type Verdict = 'good' | 'doink-in' | 'doink-out' | 'wide-left' | 'wide-right' | 'short';

export const VERDICT_LABEL: Record<Verdict, string> = {
  good: "It's good!",
  'doink-in': 'Doink… and in! Good!',
  'doink-out': 'Doink! Off the upright. No good',
  'wide-left': 'Wide left. No good',
  'wide-right': 'Wide right. No good',
  short: 'Short. No good',
};

export const isGood = (v: Verdict) => v === 'good' || v === 'doink-in';

/** The verdict as the ball crosses the plane of the goalposts at (v, h): v
    across the field (positive to the kicker's left), h above the ground.
    A clip of an upright or the crossbar comes back with which way it
    bounces: 'in' through, 'out' away. */
export function judge(v: number, h: number): { verdict: Verdict; clip: 'upright' | 'bar' | null } {
  const half = UPRIGHTS.half;
  const bar = UPRIGHTS.bar;
  const off = Math.abs(v);
  // the uprights, from the bar up (and a little over the top: the judges
  // reckon them to go on up for ever)
  if (h > bar - BAR_R && Math.abs(off - half) < UPRIGHT_R + BALL_R) {
    return { verdict: off < half ? 'doink-in' : 'doink-out', clip: 'upright' };
  }
  if (off < half && Math.abs(h - bar) < BAR_R + BALL_R) {
    return { verdict: h > bar ? 'doink-in' : 'doink-out', clip: 'bar' };
  }
  if (off >= half) return { verdict: v > 0 ? 'wide-left' : 'wide-right', clip: null };
  return { verdict: h > bar ? 'good' : 'short', clip: null };
}

/**
 * The whole flight of a kick, run to where it crosses the goalposts' plane
 * (or lands short): what the judges say, and where it crossed. For the
 * tests, and for the HUD's "you needed …" hint; the scene steps the same
 * physics a frame at a time.
 */
export function simulate(p: Pitch, end: 1 | -1, from: { x: number; z: number }, heading: number, power: number, wind: { x: number; z: number }) {
  const b = launch(from.x, from.z, heading, power);
  const plane = end * (p.len / 2);
  const dt = 1 / 240;
  for (let t = 0; t < 12; t += dt) {
    const [u0, v0] = pitchLocal(p, b.x, b.z);
    const y0 = b.y;
    fly(b, wind, dt);
    const [u1, v1] = pitchLocal(p, b.x, b.z);
    if ((u0 - plane) * end < 0 && (u1 - plane) * end >= 0) {
      const k = (plane - u0) / (u1 - u0);
      const v = (v0 + (v1 - v0) * k) * end;
      const h = y0 + (b.y - y0) * k - groundAt(b.x, b.z);
      return { ...judge(v, h), v, h, t };
    }
    if (b.y < groundAt(b.x, b.z)) return { verdict: 'short' as Verdict, clip: null, v: v1 * end, h: 0, t };
  }
  return { verdict: 'short' as Verdict, clip: null, v: 0, h: 0, t: 12 };
}

/* --- The kick, as played ----------------------------------------------------------- */

export type KickPhase = 'off' | 'aim' | 'meter' | 'runup' | 'flight' | 'result';

/** Degrees either way you can aim off the middle of the posts */
export const AIM_RANGE = 15;
/** Seconds for the meter to fill (it then falls back, and fills again) */
const METER_TIME = 1.1;
/** Seconds of run-up */
export const RUNUP = 0.45;
/** Seconds the ball's watched after it's judged, or lands */
const AFTER = 2.2;

type Stats = { made: number; tried: number; longest: number };
const KEY = 'andyos-campus-fieldgoal-v1';

function loadStats(): Stats {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stats | null;
    if (s && typeof s.made === 'number' && typeof s.tried === 'number' && typeof s.longest === 'number') return s;
  } catch {
    /* none kept */
  }
  return { made: 0, tried: 0, longest: 0 };
}

function saveStats(s: Stats) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: for this visit only */
  }
}

export const kick = {
  phase: 'off' as KickPhase,
  pitch: null as Pitch | null,
  end: 1 as 1 | -1,
  yards: 33,
  hash: 'middle' as Hash,
  /** where the ball's held, and the heading straight at the posts */
  spot: { x: 0, z: 0 },
  straight: 0,
  /** aim, degrees off straight (positive left) */
  aim: 0,
  /** the meter, 0…1, and where it was stopped */
  meter: 0,
  meterT: 0,
  power: 0,
  /** m/s, which way it blows */
  wind: { x: 0, z: 0 },
  ball: null as Ball | null,
  /** seconds since the run-up started, the flight began, or it was judged */
  t: 0,
  verdict: null as Verdict | null,
  /** seconds left of watching the ball after the verdict */
  linger: 0,
  stats: loadStats(),
  /** how far through the run-up the kicker stands, 0 (on their mark, two
      steps back and off to the left) … 1 (planted beside the ball), and the
      metres the kick's carried them on past the plant */
  stand: 0,
  carry: 0,
  /** bumped whenever something the HUD shows in text changes */
  version: 0,
};

/** Metres the kick carries the kicker on, a skip through on the planted
    foot; seconds it takes; and seconds to walk back to the mark after */
export const CARRY = 0.42;
const CARRY_TIME = 0.36;
const WALK_BACK = 0.9;

/** How far to the kicker's side of the aim line the camera sits (m), for a
    view this shape (width over height): nothing in a wide one; in a tall
    one, far enough that the kicker on their mark and the ball are both in it */
export const kickAside = (aspect: number) => Math.max(0, Math.min(0.8, (1 - aspect) * 1.6));

/** Where the kicker stands: metres behind the ball along the aim, and to its left */
export function kickerAt(): { back: number; side: number } {
  return { back: 0.26 + 1.9 * (1 - kick.stand) - kick.carry, side: 0.3 + 1.1 * (1 - kick.stand) };
}

/** The kicker to where the kick has them: up to the ball as the run-up
    goes, on through after it, and walked back to the mark (not put there)
    for the next */
function stance(dt: number) {
  const up = kick.phase === 'runup' ? Math.min(1, kick.t / RUNUP) : kick.phase === 'flight' || kick.phase === 'result' ? 1 : 0;
  kick.stand = up >= kick.stand ? up : Math.max(up, kick.stand - dt / WALK_BACK);
  const k = Math.min(1, kick.t / CARRY_TIME);
  const on = kick.phase === 'flight' ? CARRY * k * (2 - k) : kick.phase === 'result' ? CARRY : 0;
  kick.carry = on >= kick.carry ? on : Math.max(on, kick.carry - (CARRY * dt) / WALK_BACK);
}

/** The heading the kick will go off at */
export const aimHeading = () => kick.straight + (kick.aim * Math.PI) / 180;

/** A fresh wind for the next kick: calm to a stiff 7 m/s (about 16 mph) */
function newWind() {
  const speed = Math.random() < 0.15 ? 0 : 1 + Math.random() * 6;
  const a = Math.random() * Math.PI * 2;
  kick.wind = { x: Math.cos(a) * speed, z: Math.sin(a) * speed };
}

/** Put the ball down for the kick as set (distance, hash), aim straight */
function spot() {
  const p = kick.pitch;
  if (!p) return;
  kick.spot = spotFor(p, kick.end, kick.yards, kick.hash);
  kick.straight = headingToPosts(p, kick.end, kick.spot.x, kick.spot.z);
  kick.aim = 0;
  kick.meter = 0;
  kick.ball = null;
  kick.verdict = null;
  kick.phase = 'aim';
  kick.version++;
}

/** Line up a kick on the gridiron at (x, z), at the end you're facing */
export function startKick(x: number, z: number, facing: number): boolean {
  const p = fieldAt(x, z);
  if (!p) return false;
  // the posts you're facing (along the pitch, +u or −u)
  const fx = -Math.sin(facing);
  const fz = -Math.cos(facing);
  kick.pitch = p;
  kick.end = fx * p.ux + fz * p.uz >= 0 ? 1 : -1;
  // the field and its run-off, while you kick: everyone else keeps off
  claimArea('kick', { x: p.x, z: p.z, ux: p.ux, uz: p.uz, hu: p.len / 2 + p.run[0], hv: p.wid / 2 + p.run[1] }, () => []);
  newWind();
  spot();
  kick.stand = 0;
  kick.carry = 0;
  return true;
}

export function leaveKick() {
  releaseArea('kick');
  kick.phase = 'off';
  kick.ball = null;
  kick.version++;
}

/** Change the distance (yards) or the hash; only while lining up */
export function setKick(change: { yards?: number; hash?: Hash }) {
  if (kick.phase === 'off' || kick.phase === 'meter' || kick.phase === 'runup' || kick.phase === 'flight') return;
  if (change.yards !== undefined) kick.yards = Math.max(MIN_YARDS, Math.min(MAX_YARDS, Math.round(change.yards)));
  if (change.hash) kick.hash = change.hash;
  spot();
}

/** The kick button (Space, a click, the Kick button): start the meter, stop
    it, or after a kick, line up the next */
export function pressKick() {
  if (kick.phase === 'aim') {
    kick.phase = 'meter';
    kick.meterT = 0;
    kick.meter = 0;
    kick.version++;
  } else if (kick.phase === 'meter') {
    kick.power = kick.meter;
    kick.phase = 'runup';
    kick.t = 0;
    kick.version++;
  } else if (kick.phase === 'result') {
    newWind();
    spot();
  }
}

/** Nudge the aim by `deg` (keys, the mouse, the stick) */
export function aimBy(deg: number) {
  if (kick.phase !== 'aim' && kick.phase !== 'meter') return;
  kick.aim = Math.max(-AIM_RANGE, Math.min(AIM_RANGE, kick.aim + deg));
}

/** The kick's frame: the meter, the run-up, the flight and the verdict */
export function stepKick(dt: number) {
  step(dt);
  stance(dt);
}

function step(dt: number) {
  if (kick.phase === 'meter') {
    kick.meterT += dt;
    // up and back down, over and over: wait too long and it's weak again
    const f = (kick.meterT / METER_TIME) % 2;
    kick.meter = f < 1 ? f : 2 - f;
    return;
  }
  if (kick.phase === 'runup') {
    kick.t += dt;
    if (kick.t >= RUNUP) {
      kick.ball = launch(kick.spot.x, kick.spot.z, aimHeading(), kick.power);
      kick.phase = 'flight';
      kick.t = 0;
      kick.verdict = null;
      sfx('kick', kick.spot.x, groundAt(kick.spot.x, kick.spot.z) + 0.2, kick.spot.z, kick.power);
      kick.version++;
    }
    return;
  }
  if (kick.phase !== 'flight' || !kick.ball || !kick.pitch) return;
  const p = kick.pitch;
  const b = kick.ball;
  const plane = kick.end * (p.len / 2);
  kick.t += dt;
  // small steps, so a ball at 30 m/s can't skip past an upright
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  for (let i = 0; i < n; i++) {
    const h = dt / n;
    const [u0, v0] = pitchLocal(p, b.x, b.z);
    const y0 = b.y;
    fly(b, kick.wind, h);
    const [u1, v1] = pitchLocal(p, b.x, b.z);
    const ground = groundAt(b.x, b.z);
    if (!kick.verdict && (u0 - plane) * kick.end < 0 && (u1 - plane) * kick.end >= 0) {
      const k = (plane - u0) / (u1 - u0);
      const { verdict, clip } = judge((v0 + (v1 - v0) * k) * kick.end, y0 + (b.y - y0) * k - ground);
      called(verdict);
      if (clip) {
        sfx('doink', b.x, b.y, b.z);
        const out = verdict === 'doink-out';
        if (clip === 'upright') {
          // knocked across the field: out wide if it's out, back toward
          // the middle if it's in (the pitch's +v, in the world)
          const across = { x: -p.uz, z: p.ux };
          const sideV = b.vx * across.x + b.vz * across.z;
          const away = Math.sign(v0 + (v1 - v0) * k) || 1;
          const push = (out ? away : -away) * Math.max(2, Math.abs(sideV));
          b.vx += across.x * (push - sideV);
          b.vz += across.z * (push - sideV);
          b.vx *= 0.55;
          b.vz *= 0.55;
        } else {
          b.vy = out ? -Math.abs(b.vy) * 0.4 : Math.abs(b.vy) * 0.5 + 1;
          if (out) {
            b.vx *= -0.3;
            b.vz *= -0.3;
          } else {
            b.vx *= 0.6;
            b.vz *= 0.6;
          }
        }
      }
    }
    if (b.y < ground) {
      if (!kick.verdict) called('short');
      // a bounce, a few more, then it lies there
      b.y = ground;
      if (Math.abs(b.vy) < 1.2) {
        b.vy = 0;
        b.vx *= 0.9;
        b.vz *= 0.9;
      } else {
        b.vy = -b.vy * 0.4;
        b.vx *= 0.6;
        b.vz *= 0.6;
        sfx('bounce', b.x, b.y, b.z, Math.abs(b.vy) / 6);
      }
    }
  }
  if (kick.verdict) {
    kick.linger -= dt;
    if (kick.linger <= 0) {
      kick.phase = 'result';
      kick.version++;
    }
  }
}

/** The judges' signal: counted, and kept */
function called(v: Verdict) {
  kick.verdict = v;
  kick.linger = AFTER;
  const s = kick.stats;
  s.tried++;
  if (isGood(v)) {
    s.made++;
    s.longest = Math.max(s.longest, kick.yards);
  }
  saveStats(s);
  kick.version++;
}

/** The wind as the kicker feels it: mph, and which way across the kick */
export function windFelt(): { mph: number; from: string } {
  const sp = Math.hypot(kick.wind.x, kick.wind.z);
  const mph = Math.round(sp * 2.237);
  if (mph < 1) return { mph: 0, from: 'calm' };
  const h = aimHeading();
  const ahead = { x: -Math.sin(h), z: -Math.cos(h) };
  const left = { x: -Math.cos(h), z: Math.sin(h) };
  const along = (kick.wind.x * ahead.x + kick.wind.z * ahead.z) / sp;
  const across = (kick.wind.x * left.x + kick.wind.z * left.z) / sp;
  // which way it's blowing the ball
  const parts: string[] = [];
  if (along > 0.38) parts.push('at your back');
  else if (along < -0.38) parts.push('in your face');
  if (across > 0.38) parts.push('pushing left');
  else if (across < -0.38) parts.push('pushing right');
  return { mph, from: parts.join(', ') || 'gusting' };
}
