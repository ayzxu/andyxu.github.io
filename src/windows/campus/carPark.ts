/* carPark — room for something the size of a car. The other rides can be
   called up almost anywhere, turned any way; a car is four and a half
   metres long with doors that need opening, so here's where one can stand,
   where its doors are, and how you get from the pavement into the driver's
   seat and out again. No THREE, so it can all be tested. */

import { isFree } from './world';
import { carAt, type Car } from './trafficSim';
import type { Spec } from './vehicle';

/** Whether a ride of this shape fits here, pointing along `heading`: clear
    of walls, posts and the traffic from nose to tail, with a hand's width over */
export function fits(x: number, z: number, y: number | undefined, heading: number, spec: Spec, own: Car | null = null): boolean {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  return spec.footprint.every(([a, r]) => {
    const px = x + fx * a;
    const pz = z + fz * a;
    return isFree(px, pz, r + 0.15, y) && !carAt(px, pz, r + 0.15, y ?? 0, own);
  });
}

/** How far to the right of you a car's middle is, stood by its driver's door */
export const doorSide = (spec: Spec) => spec.radius + 0.75;

/** Somewhere near (x, z) with room for a car: if it can be, with the
    driver's door right beside you and pointing the way you face; or else
    turned, or further off, the nearest there is (null: nowhere at all) */
export function carSpot(x: number, z: number, y: number | undefined, facing: number, spec: Spec): { x: number; z: number; heading: number } | null {
  const out = doorSide(spec);
  const right = { x: Math.cos(facing), z: -Math.sin(facing) };
  const ahead = { x: -Math.sin(facing), z: -Math.cos(facing) };
  // (its door is a little behind its middle)
  for (const [across, along, turn] of [
    [out, 0.3, 0],
    [-out, 0.3, 0],
    [0, out + 0.6, Math.PI / 2],
    [0, out + 0.6, -Math.PI / 2],
    [out, 0.3, Math.PI],
  ]) {
    const px = x + right.x * across + ahead.x * along;
    const pz = z + right.z * across + ahead.z * along;
    if (fits(px, pz, y, facing + turn, spec)) return { x: px, z: pz, heading: facing + turn };
  }
  for (let far = 2.5; far <= 16; far += 1.5)
    for (let a = 0; a < 10; a++) {
      const t = facing + (a / 10) * Math.PI * 2;
      const px = x - Math.sin(t) * far;
      const pz = z - Math.cos(t) * far;
      for (const turn of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) if (fits(px, pz, y, facing + turn, spec)) return { x: px, z: pz, heading: facing + turn };
    }
  return null;
}

/** Which side of a car (at (x, z), pointing along `heading`) someone is on:
    1 its left (the driver's), −1 its right */
export const sideOf = (x: number, z: number, heading: number, px: number, pz: number): 1 | -1 => ((px - x) * -Math.cos(heading) + (pz - z) * Math.sin(heading) >= 0 ? 1 : -1);

/** Seconds to get into a car: round to the door, and down into the seat */
export const ENTER_TIME = 0.75;
/** Of that, how much is getting to the door */
const TO_DOOR = 0.42;
const HIPS = 0.95;

const smooth = (a: number, b: number, v: number) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/**
 * Where your hips are `k` of the way (0…1) from stood at `from` (your
 * feet) to sat in the seat at (x, y, z) of a car pointing along `heading`
 * and `half` as wide: over to the door on the side you're on, down to sit
 * on the sill, and across into the seat, under the roof all the way.
 */
export function enterCar(from: readonly number[], k: number, x: number, y: number, z: number, heading: number, half: number, seatX: number): [number, number, number] {
  const side = sideOf(x, z, heading, from[0], from[2]);
  const lx = -Math.cos(heading) * side;
  const lz = Math.sin(heading) * side;
  // (from the seat to the far side of the sill, on the side you're getting in)
  const out = half + 0.28 - seatX * side;
  const dx = x + lx * out - Math.sin(heading) * 0.12;
  const dz = z + lz * out - Math.cos(heading) * 0.12;
  const walk = smooth(0, TO_DOOR, k);
  const over = smooth(TO_DOOR + 0.1, 1, k);
  const down = smooth(TO_DOOR - 0.14, 0.86, k);
  const px = from[0] + (dx - from[0]) * walk;
  const pz = from[2] + (dz - from[2]) * walk;
  const stand = from[1] + HIPS + 0.1 * Math.sin(Math.min(1, k / TO_DOOR) * Math.PI);
  return [px + (x - px) * over, stand + (y - stand) * down, pz + (z - pz) * over];
}
