/* blasts — a car that's had it. Out of anything left (harm.ts), its engine
   catches fire: whoever was driving it is out of it and off, and a few
   seconds later it goes up. Everyone near is blown off their feet, other
   cars are thrown aside (and if they were close, or already in a bad way,
   catch fire themselves), trees and lamp posts go down, and if you were
   still in it, so are you. What's left is a burnt-out shell, off the ground
   and down again, alight for a while. Your own car comes back as good as
   new the next time you send for it.

   Pure numbers: CarDamage.tsx draws it, Sound.tsx is what it sounds like. */

import { jack } from './carjack';
import { CAR_TYPES, cars, hurtCar, massOf, newCar, sendOff, rollingOf, type Car } from './trafficSim';
import { carTypeOf, type RideState } from './drive';
import { ejectDriver, knockPerson, people } from './crowdSim';
import { FUSE, newHarm, stepHarm } from './harm';
import { postsNear, smash, type Post } from './world';
import { sfx } from './sfx';
import { throwOff } from './thrown';
import type { PlayerState } from './runner';
import type { Spec } from './vehicle';

/** How far off a blast throws people, and cars (m from the middle of it) */
export const REACH = 10;
const CARS_REACH = 9;
/** And one near enough to it goes up too, not long after */
const NEXT_UP = 1.1;

export type Blast = { x: number; y: number; z: number; /** seconds since */ t: number; seed: number };
/** The last few, for whoever draws them (they're on their own clock: stepBlasts) */
export const blasts: Blast[] = [];
/** Seconds a blast is kept: as long as there's a mark where it was */
export const MARKED = 90;

/** How hard the ground's shaking where you are, 0 … 1, for the camera */
export const shake = { k: 0 };

const posts: Post[] = [];
/** the car that's going up, which its own blast doesn't touch */
let source: Car | null = null;

/** A blast at (x, y, z): everything round it. `you`: where you are, on foot or on something */
function boom(s: PlayerState, spec: Spec | null, x: number, y: number, z: number) {
  if (blasts.length > 7) blasts.shift();
  blasts.push({ x, y, z, t: 0, seed: Math.random() });
  sfx('explode', x, y + 1, z, 1);

  for (const w of people) {
    const dx = w.x - x;
    const dz = w.z - z;
    const d = Math.hypot(dx, dz);
    if (d > REACH || Math.abs(w.y - y) > 6) continue;
    const k = 1 - d / REACH;
    const v = 3 + 11 * k;
    knockPerson(w, (dx / (d || 1)) * v, (dz / (d || 1)) * v, v > 4.5, true, 'car');
  }

  for (const c of cars) {
    if (c === source) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    const d = Math.hypot(dx, dz);
    const near = Math.max(0, d - CAR_TYPES[c.type].len * 0.3);
    if (near > CARS_REACH || Math.abs(c.y - y) > 6) continue;
    const k = 1 - near / CARS_REACH;
    const v = (13 * k * k * 1450) / massOf(c.type);
    const go = rollingOf(c);
    const [nx, nz] = [dx / (d || 1), dz / (d || 1)];
    go.vx += nx * v;
    go.vz += nz * v;
    go.w += (Math.random() - 0.5) * 3 * k;
    sendOff(c, go, 2 + v);
    if (!c.driven && !c.held) c.vy = Math.max(c.vy, v * 0.3);
    // (right beside it, that's the end of that one too)
    hurtCar(c, 4 + 70 * k * k, c.x - nx * 2, c.z - nz * 2);
    if (c.harm && c.harm.fuse > 0) c.harm.fuse = Math.min(c.harm.fuse, NEXT_UP + Math.random() * 0.9);
  }

  for (const p of postsNear(x, z, 6, posts)) {
    const dx = p.x - x;
    const dz = p.z - z;
    const d = Math.hypot(dx, dz) || 1;
    smash(p, (dx / d) * 11, (dz / d) * 11);
  }

  /* and you */
  const px = s.mode === 'ride' ? s.ride.x : s.x;
  const pz = s.mode === 'ride' ? s.ride.z : s.z;
  const dx = px - x;
  const dz = pz - z;
  const d = Math.hypot(dx, dz);
  if (s.mode !== 'fly') shake.k = Math.max(shake.k, Math.min(1, 1.25 - d / 60));
  if (d > REACH || Math.abs(s.y - y) > 7) return;
  const k = 1 - d / REACH;
  if (s.mode === 'walk' && !s.seat && !s.thrown) blowOff(s, dx / (d || 1), dz / (d || 1), 3 + 10 * k, 2.5 + 5 * k);
  else if (s.mode === 'ride' && !jack.car && spec) {
    const r = s.ride;
    if (r.harm) {
      // in a car of your own: shoved, and dented
      r.kx += (dx / (d || 1)) * 11 * k * k;
      r.kz += (dz / (d || 1)) * 11 * k * k;
      r.kw += (Math.random() - 0.5) * 3 * k;
      r.bump = 1;
    } else if (k > 0.25 && !spec.roll) {
      blowOff(s, dx / (d || 1), dz / (d || 1), 3 + 9 * k, 3 + 4 * k);
    }
  }
}

/** Off your feet (or whatever you're on), along (dx, dz), and up */
export function blowOff(s: PlayerState, dx: number, dz: number, speed: number, up: number) {
  const { x, z, y, onDeck, mode } = s;
  const r = s.ride;
  const at = [r.x, r.z] as const;
  // (from where you're stood, not from the ride)
  throwOff(s, speed, dx, dz, 'blast');
  if (mode === 'walk') Object.assign(s, { x, z, y, onDeck });
  else Object.assign(s, { x: at[0], z: at[1] });
  s.thrown!.up = up;
}

/** Out of a car as it goes: up out of the top of it, and away to one side */
function blownOut(s: PlayerState, heading: number, roof: number) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const y = s.ride.y + roof + 0.15;
  const { x, z } = s.ride;
  throwOff(s, 5.5, -Math.cos(heading) * side - Math.sin(heading) * 0.3, Math.sin(heading) * side - Math.cos(heading) * 0.3, 'blast');
  Object.assign(s, { x, z, y });
  s.thrown!.up = 9;
  // (folded up as you were at the wheel, clear of the roof)
  s.thrown!.at = [x, y + 0.75, z];
}

/** What's left of a car: burnt out, off the ground and down again */
function wreck(c: Car) {
  Object.assign(c, { driven: false, held: false, parked: true, speed: 0, hazard: 0, signal: 0, loose: true, vy: 5.2, hop: 0.02, kw: (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.9), braking: false });
  c.kx += (Math.random() - 0.5) * 1.5;
  c.kz += (Math.random() - 0.5) * 1.5;
  c.dive = -0.12;
  c.lean = (Math.random() - 0.5) * 0.2;
  const h = (c.harm ??= newHarm(String(c.type)));
  h.dead = true;
  h.hp = 0;
  h.fuse = -1;
  h.crush = [Math.max(h.crush[0], 0.35), Math.max(h.crush[1], 0.3), Math.max(h.crush[2], 0.35), Math.max(h.crush[3], 0.35)];
  h.version++;
}

/** Your own car, gone: what's left of it is a wreck in the road like any other */
function wreckOfRide(r: RideState, type: number): Car {
  const c = newCar();
  Object.assign(c, { type, paint: 0, x: r.x, z: r.z, y: r.y, yaw: r.heading + r.slide + Math.PI, pitch: r.pitch, rolled: r.rolled, extra: true, harm: r.harm ?? null });
  c.kx = -Math.sin(r.heading) * r.speed * 0.5 + r.kx;
  c.kz = -Math.cos(r.heading) * r.speed * 0.5 + r.kz;
  wreck(c);
  cars.push(c);
  return c;
}

/**
 * A frame of whatever's alight. `spec`: how your own ride (not a car you've
 * taken) is made. Returns whether you've been blown out of (or off) what you
 * were riding, or off your feet.
 */
export function stepBlasts(s: PlayerState, own: Spec, dt: number): boolean {
  shake.k *= Math.exp(-dt * 2.6);
  if (shake.k < 0.004) shake.k = 0;
  if (dt <= 0) return false;
  for (let i = blasts.length - 1; i >= 0; i--) if ((blasts[i].t += dt) > MARKED) blasts.splice(i, 1);
  const before = s.thrown;
  const mode = s.mode;
  const spec = jack.car ? null : own;

  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    const h = c.harm;
    if (!h) continue;
    if (!h.dead && h.fuse >= 0 && !c.parked && !c.driven && !c.held) bailOut(c);
    if (!stepHarm(h, dt)) continue;
    const yours = c === jack.car;
    const was = s.ride;
    if (yours) {
      const t = CAR_TYPES[c.type];
      blownOut(s, was.heading, t.clear + t.bodyH + t.cabinH);
      c.kx = -Math.sin(was.heading) * was.speed * 0.5;
      c.kz = -Math.cos(was.heading) * was.speed * 0.5;
      s.ride = jack.bike ?? was;
      jack.car = jack.spec = jack.bike = null;
    } else if (jack.left?.car === c) jack.left = null;
    wreck(c);
    source = c;
    boom(s, spec, c.x, c.y, c.z);
    source = null;
  }

  // your own car, under you or left standing
  const r = jack.bike ?? s.ride;
  const type = carTypeOf(own, null);
  if (r.harm && type >= 0 && !r.gone && stepHarm(r.harm, dt)) {
    const t = CAR_TYPES[type];
    if (s.mode === 'ride' && !jack.car) blownOut(s, r.heading, t.clear + t.bodyH + t.cabinH);
    source = wreckOfRide(r, type);
    r.gone = true;
    r.harm = undefined;
    r.speed = 0;
    boom(s, spec, source.x, source.y, source.z);
    source = null;
  }
  return s.thrown !== before && (s.thrown !== null || mode !== s.mode);
}

/** On fire, with someone at the wheel: out they get, in a hurry, and it's left there */
function bailOut(c: Car) {
  const t = CAR_TYPES[c.type];
  const lx = Math.cos(c.yaw);
  const lz = -Math.sin(c.yaw);
  const out = t.wid / 2 + 0.5;
  ejectDriver(c.x + lx * out, c.y, c.z + lz * out, lx * 5, lz * 5, c.yaw + Math.PI / 2);
  sfx('door', c.x, c.y + 1, c.z);
  c.parked = true;
  c.speed = 0;
  if (!c.loose) c.kx = c.kz = c.kw = 0;
  // (long enough for them to be clear of it)
  if (c.harm) c.harm.fuse = Math.max(c.harm.fuse, Math.min(FUSE, 2.5));
}

/** Everything as it was (the campus closing, or opening again) */
export function resetBlasts() {
  blasts.length = 0;
  shake.k = 0;
}
