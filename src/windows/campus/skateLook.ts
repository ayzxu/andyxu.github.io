/* skateLook — the camera behind a skateboard.

   Any other ride's is pulled round after it at once. A board turns too fast
   for that (half a turn off every ramp), so this one swings after it on a
   spring, never faster than the eye likes, and never both ways: once it's
   going round one side it goes on round it, however the board flickers
   about dead astern. Over a lip it waits, looking up the ramp at you, and
   comes round as you come down. */

import type { RideState } from './drive';

export type SkateLook = {
  /** how fast it's going round, rad/s */
  v: number;
  /** where it was left, going over a lip */
  held: number | null;
  /** how much further back it is, 0…1 */
  back: number;
};
export const makeSkateLook = (): SkateLook => ({ v: 0, held: null, back: 0 });

/** The spring's quickness, rad/s; and the fastest it goes round */
const QUICK = 4.6;
const FASTEST = 3.4;
/** In the park: this much further back, metres, and looking this much further down */
export const PARK_BACK = 1.5;
export const PARK_DOWN = 0.07;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The way to look next. `free`, 0…1: how long the player's left it alone. */
export function followBoard(l: SkateLook, yaw: number, r: RideState, free: number, dt: number): number {
  const b = r.skate.board;
  l.back += ((b ? 1 : 0) - l.back) * Math.min(1, dt * 2);
  if (b?.lip) l.held ??= yaw;
  else l.held = null;
  if (free <= 0) {
    l.v = 0;
    return yaw;
  }
  // (going backwards, it's still the way it goes that matters; hardly
  // moving, it's left as it is)
  const speed = Math.abs(r.speed);
  const want = l.held ?? r.heading + r.slide * 0.25 + (b ? 0 : r.yawRate * 0.12);
  let off = wrap(want - yaw);
  if (Math.abs(off) > 2.2 && Math.abs(l.v) > 0.25 && off * l.v < 0) off += Math.sign(l.v) * 2 * Math.PI;
  const w = QUICK * free * Math.min(1, 0.25 + speed / 5);
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  const from = yaw;
  for (let i = 0; i < n; i++) {
    l.v += (w * w * (off - (yaw - from)) - 2 * w * l.v) * h;
    l.v = Math.min(FASTEST, Math.max(-FASTEST, l.v));
    yaw += l.v * h;
  }
  return yaw;
}
