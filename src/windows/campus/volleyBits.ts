/* volleyBits — odds and ends of the volleyball (volleyGame.ts) that stand on
   their own. Plain numbers, no THREE. */

import type { Person } from './crowdSim';

export const smooth01 = (x: number) => {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
};

/** How fast someone's turning (rad/s) */
export type Turning = { v: number };
/** how quickly they come round to the way they mean to face (per second) */
const ROUND = 13;

/** `w` turned toward the way they mean to face (home[2]): getting going, and
    slowing as they get there, never a jerk */
export function turnBody(w: Person, turn: Turning, dt: number) {
  const d = Math.atan2(Math.sin(w.yaw - w.home[2]), Math.cos(w.yaw - w.home[2]));
  const e = Math.exp(-ROUND * dt);
  const j = turn.v + ROUND * d;
  w.yaw = w.home[2] + (d + j * dt) * e;
  turn.v = (turn.v - j * ROUND * dt) * e;
  w.home[2] = w.yaw;
}

/**
 * How far round from `face` (what they're watching) to `way` (the way
 * they're running) someone is, `open` (0 … 1) of the way opened up to it.
 * Running nearly straight back from it, the way round is the side they're
 * already turned to (`now`, where they're facing), whichever side of dead
 * behind them `way` wavers to: never flung about to the other.
 */
export function openTo(face: number, way: number, now: number, open: number) {
  let d = Math.atan2(Math.sin(way - face), Math.cos(way - face));
  const at = Math.atan2(Math.sin(now - face), Math.cos(now - face));
  if (Math.abs(d) > 2.2 && Math.abs(at) > 0.15 && d * at < 0) d -= Math.sign(d) * Math.PI * 2;
  return face + d * open;
}
