/* afloat — on and off the water: launching a craft from where you're swimming
   or from the bank, hopping off it onto a dock or into the water, and what
   becomes of something with wheels that's driven in. */

import { initialRide, startBoarding, syncRider, along, type RideState } from './drive';
import { HULLS, initialCraft, type WaterBody } from './craft';
import type { PlayerState } from './runner';
import { sfx } from './sfx';
import { splash, spray } from './splash';
import { startSwim } from './swim';
import type { Spec } from './vehicle';
import { nearestWater, surfaceAt, water, waterAt } from './water';
import { isFree, standAt } from './world';

/** How far off the water can be for you to launch from where you're standing (m) */
export const LAUNCH = 16;
/** One that's floating nearer than this is the one you get back on */
const BESIDE = 5;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Water near enough to launch in, out of the shallows; nothing on dry land */
export const launchAt = (x: number, z: number, reach = LAUNCH) => nearestWater(x, z, reach, 0.9);

/** Onto a craft: the one floating by you, or a new one in the nearest water. False if there's none */
export function launch(s: PlayerState): boolean {
  const r = s.ride;
  const waits = !!r.craft && !r.gone && Math.hypot(r.x - s.x, r.z - s.z) < BESIDE;
  if (!waits) {
    const at = launchAt(s.x, s.z);
    if (!at) return false;
    const off = Math.hypot(at.x - s.x, at.z - s.z);
    // (off a bank it's pointing out; swimming, the way you are)
    const heading = off > 1.5 ? Math.atan2(-(at.x - s.x), -(at.z - s.z)) : s.facing;
    Object.assign(r, initialRide(at.x, at.z, heading));
    r.y = surfaceAt(at.x, at.z) ?? r.y;
    r.sunk = 0;
    r.car = undefined;
  }
  r.craft = { ...initialCraft(), ...(waits ? { vx: r.craft!.vx, vz: r.craft!.vz } : {}) };
  s.boarding = startBoarding(s, !waits);
  s.boarding.T = 0.5 + Math.min(0.5, Math.hypot(r.x - s.x, r.z - s.z) * 0.035);
  if (s.swim) splash(s.x, surfaceAt(s.x, s.z) ?? s.y, s.z, 2.4, 0.6);
  Object.assign(s, { swim: null, mode: 'ride', vx: 0, vz: 0, vy: 0, airborne: false, jump: false });
  s.jet.thrust = 0;
  sfx('jump', s.x, s.y, s.z);
  syncRider(s);
  return true;
}

/** Off it: onto a dock or a beach that's in reach, or over the side */
export function leaveCraft(s: PlayerState, spec: Spec) {
  const r = s.ride;
  const top = surfaceAt(r.x, r.z) ?? r.y;
  const v = along(r.heading);
  s.boarding = null;
  Object.assign(s, { mode: 'walk', facing: r.heading, jump: false, vy: 0 });
  for (const d of [1.4, 2.2, 3.1])
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const [x, z] = [r.x + Math.cos(a) * d, r.z + Math.sin(a) * d];
      const f = standAt(x, z, top + 1.6);
      const w = waterAt(x, z);
      if (f.y < top - 0.55 || f.y > top + 1.7 || (w && f.y <= w.bed + 0.02 && top - f.y > 0.55) || !isFree(x, z, 0.36, f.y)) continue;
      Object.assign(s, { x, z, y: f.y, onDeck: f.deck, vx: 0, vz: 0, airborne: false, camY: f.y + 1.75 });
      sfx('jump', x, f.y, z);
      return;
    }
  // (over the side, clear of it)
  const wide = HULLS[spec.body as WaterBody].wide * 0.5 + 0.55;
  Object.assign(s, { x: r.x - v.z * wide * -1, z: r.z + v.x * wide * -1, y: top - 0.6, vx: r.speed * v.x * 0.5, vz: r.speed * v.z * 0.5, vy: -2.4, airborne: false, onDeck: false });
  startSwim(s);
}

/** What the water does to something with wheels: slows it, drowns it, and a
    car it floats a while, nose down, before it goes under. True when whoever's
    in it has to get out */
export function soak(r: RideState, spec: Spec, dt: number, manned: boolean): boolean {
  const w = waterAt(r.x, r.z);
  const top = w && r.y < w.level + 0.5 ? surfaceAt(r.x, r.z) : null;
  if (!w || top === null || top - r.y < 0.05 || r.onDeck) {
    if (r.sunk && (!w || r.y > w.level)) r.sunk = 0;
    r.soaked = false;
    return false;
  }
  const under = top - r.y;
  const speed = Math.abs(r.speed);
  const v = along(r.heading);
  const long = spec.wheelbase * 0.8;
  const wide = spec.car ? 0.9 : 0.35;
  if (!r.soaked && speed > 4) splash(r.x + v.x * long, top, r.z + v.z * long, Math.min(13, speed * 0.55), spec.car ? 2.2 : 0.9, v.x * r.speed, v.z * r.speed);
  r.soaked = true;
  // a sheet of it thrown up off each side as it goes in, and it stops you
  if (speed > 1.5)
    for (const side of [1, -1]) spray(r.x + v.x * long * 0.7 + v.z * side * wide, top + 0.05, r.z + v.z * long * 0.7 - v.x * side * wide, v.x * r.speed * 0.4 + v.z * side * speed * 0.35, 1 + speed * 0.22, v.z * r.speed * 0.4 - v.x * side * speed * 0.35, dt * speed * 5 * Math.min(1, under * 2.5), 0.2, 0.28);
  r.speed *= Math.exp(-dt * (0.45 + 2.6 * Math.min(1.1, under)));
  water.floats.push({ x: r.x, z: r.z, ux: v.x, uz: v.z, long: long + 0.6, wide, deep: Math.min(0.45, under) });
  const deep = top - w.bed;
  if (spec.car || spec.body === 'car') {
    if (deep < 0.85) return false;
    r.sunk = (r.sunk ?? 0) + dt;
    const lies = top - 0.5 - 2.6 * smooth(2.4, 7.5, r.sunk);
    if (r.y < lies) {
      r.y = Math.max(w.bed, lies);
      r.vy = 0;
      r.airborne = false;
    }
    r.pitch += (-0.05 - 0.3 * smooth(1.2, 5.5, r.sunk) - r.pitch) * Math.min(1, dt * 3);
    r.speed *= Math.exp(-dt * 1.3);
    if (r.sunk < 9) water.ripples?.froth(r.x + (Math.random() - 0.5) * 2, r.z + (Math.random() - 0.5) * 2, 0.5, dt * 5);
    return manned && r.sunk > 3.2;
  }
  // (anything smaller goes straight down)
  if (deep < 0.75) return false;
  r.sunk = (r.sunk ?? 0) + dt;
  return manned && under > 0.55;
}
