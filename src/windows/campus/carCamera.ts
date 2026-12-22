/* carCamera — how a sports car's speed looks from behind it and from the
   driver's seat: the view opening up as it goes (and again as the turbo
   comes in), the camera falling back a little under power and coming up
   behind on the brakes, a tremble that grows with speed, and where the
   driver's eyes are as the body moves on its springs. Numbers only, so
   CampusScene.tsx has little to add; none of it but the last is used with
   reduced motion. */

import type { CarState } from './carDrive';
import type { RideState } from './drive';
import type { Spec } from './vehicle';

const smooth = (a: number, b: number, v: number) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** How much is rushing past, 0 … 1: with speed, and with the turbo on */
export const rush = (r: RideState, c: CarState) => Math.min(1, 0.75 * smooth(30, 78, Math.abs(r.speed)) + 0.55 * c.turbo.spool * smooth(8, 26, Math.abs(r.speed)));

/** Degrees the view opens up by */
export const openUp = (r: RideState, c: CarState) => 17 * smooth(8, 76, Math.abs(r.speed)) + 9 * c.turbo.spool + (r.boost > 0 ? 4 : 0);

/** Metres the camera falls back (or comes in): the way your head goes */
export const fallBack = (r: RideState, c: CarState, still: boolean) => 0.013 * Math.abs(r.speed) + (still ? 0 : Math.max(-0.7, Math.min(0.9, c.gain * 0.045)));

/** The tremble: metres side to side and up, and radians, at a time
    (seconds); with `steady` (head bobbing off), only what a crash gives it */
export function tremble(r: RideState, c: CarState, t: number, steady: boolean, out: { x: number; y: number; roll: number }) {
  const v = Math.abs(r.speed);
  const k = r.airborne || steady ? 0 : 0.012 * smooth(34, 90, v) + 0.011 * c.turbo.spool * smooth(5, 25, v);
  const hit = r.bump * 0.11;
  // (sums of waves that never line up: it looks like noise, and is the same at any frame rate)
  out.x = k * (Math.sin(t * 47) + 0.6 * Math.sin(t * 71.3 + 1)) + hit * Math.sin(t * 61);
  out.y = k * (Math.sin(t * 53.7 + 2) + 0.6 * Math.sin(t * 83.1)) + hit * Math.sin(t * 47 + 1);
  out.roll = 0.35 * k * Math.sin(t * 39.1 + 0.6) + 0.12 * hit * Math.sin(t * 43);
  return out;
}

/** Where the driver's eyes are, sat in a car that's pitched with the road
    and moving on its springs: in the world */
export function driverEye(r: RideState, spec: Spec, out: { x: number; y: number; z: number }) {
  const c = r.car;
  const axle = spec.wheelR;
  // out from the middle (its left is +x here, +z ahead), up from the axle, and ahead
  let x = spec.seat[0];
  let y = spec.eye[0] - axle;
  let z = spec.eye[1];
  const turn = (a: number, b: number, by: number): [number, number] => [a * Math.cos(by) - b * Math.sin(by), a * Math.sin(by) + b * Math.cos(by)];
  if (c) {
    [x, y] = turn(x, y, c.roll);
    [y, z] = turn(y, z, -c.squat);
  }
  y += axle;
  [x, y] = turn(x, y, -r.lean);
  [y, z] = turn(y, z, -r.pitch);
  const h = r.heading + r.slide;
  // (ahead is (−sin h, −cos h); left is (−cos h, sin h))
  out.x = r.x - Math.sin(h) * z - Math.cos(h) * x;
  out.y = r.y + y;
  out.z = r.z - Math.cos(h) * z + Math.sin(h) * x;
  return out;
}

/** How far up the driver's looking for the slope and the springs, radians */
export const eyePitch = (r: RideState) => r.pitch * 0.9 + (r.car?.squat ?? 0) * 0.5;
