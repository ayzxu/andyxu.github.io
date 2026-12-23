/**
 * Gliding on the jetpack's fold-out wings.
 *
 * Tap Shift in the air (with the jetpack on, a few metres up) and the wings
 * open. From then on you fly where you look: look down to dive and pick up
 * speed, look up to trade that speed back for height, level off and you sink
 * slowly in a long glide. Let the speed bleed away climbing and the nose
 * drops on its own until you've got it back. Space fires the jetpack along
 * the way you're pointed, and there's no top speed: it keeps on gaining for as
 * long as it fires, or as you dive.
 *
 * Pure numbers, no THREE: the scene feeds it the view and puts the body
 * where it says.
 */

export type Glide = {
  /** the wings are out */
  on: boolean;
  /** how far out they've unfolded, 0…1 (drawn; eased either way) */
  open: number;
  /** air speed, m/s */
  speed: number;
  /** the way you're flying: heading (yaw, the view's convention) and climb
      angle (radians, up positive) */
  heading: number;
  climb: number;
  /** turn rate, rad/s, for the bank the body and camera lean into */
  turn: number;
  /** the jetpack's push along the flight, 0…1 (eased) */
  boost: number;
};

export function initialGlide(): Glide {
  return { on: false, open: 0, speed: 0, heading: 0, climb: 0, turn: 0, boost: 0 };
}

/** how high above the floor before the wings can open */
export const GLIDE_MIN_HEIGHT = 2.6;
const G = 13;
/** air resistance: speed² × this, per second… */
const DRAG = 0.0022;
/** …up to this speed, and no more past it, so that nothing tops out (m/s) */
const DRAG_FULL = 40;
const FRICTION = 0.35;
/** below this the wings lose their grip and the nose drops */
const STALL = 9;
/** the jetpack's push along the flight, m/s² */
const BOOST = 17;
/** how quickly the flight follows the view */
const TURN = 2.1;
const PITCH = 2.6;
/** looking level still sinks a little: the glide's natural slope */
const GLIDE_SLOPE = -0.12;
/** the steepest the wings will climb or dive */
const MAX_CLIMB = 0.95;
const MAX_DIVE = -1.35;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Open the wings, carrying on the way you were already moving */
export function openWings(g: Glide, vx: number, vy: number, vz: number, yaw: number) {
  const h = Math.hypot(vx, vz);
  g.on = true;
  // a little push as they catch the air, so opening them from a hover flies
  g.speed = Math.max(Math.hypot(h, vy), 11);
  g.heading = h > 2 ? Math.atan2(-vx, -vz) : yaw;
  g.climb = clamp(Math.atan2(vy, Math.max(h, 0.1)), MAX_DIVE, 0.2);
  g.turn = 0;
}

export function foldWings(g: Glide) {
  g.on = false;
  g.turn = 0;
  g.boost = 0;
}

/**
 * One step of flight. `yaw` and `pitch` are where you're looking (pitch up
 * positive, as the flight would take it); `boosting` is the jetpack firing.
 * Returns the velocity to move by.
 */
export function stepGlide(g: Glide, yaw: number, pitch: number, boosting: boolean, dt: number): { vx: number; vy: number; vz: number } {
  g.boost += ((boosting ? 1 : 0) - g.boost) * Math.min(1, dt * 8);
  // gravity along the flight path speeds a dive and slows a climb
  g.speed += (-G * Math.sin(g.climb) - DRAG * Math.min(g.speed, DRAG_FULL) ** 2 - FRICTION + BOOST * g.boost) * dt;
  g.speed = Math.max(g.speed, 2);

  // the climb follows the view, as far as the speed allows: under the stall
  // speed it falls away whatever you ask
  let want = clamp(pitch + (boosting ? 0 : GLIDE_SLOPE), MAX_DIVE, MAX_CLIMB);
  const lift = clamp((g.speed - 3) / (STALL - 3), 0, 1);
  want = want * lift + -1.1 * (1 - lift);
  // and you can't hold a steep climb without the speed for it
  if (!boosting) want = Math.min(want, MAX_CLIMB * clamp((g.speed - STALL - 3) / 20, 0, 1) + GLIDE_SLOPE * 2);
  g.climb += (want - g.climb) * Math.min(1, dt * PITCH);

  // the heading turns toward the view, faster when quick
  const before = g.heading;
  const rate = TURN * (0.55 + 0.45 * clamp(g.speed / 30, 0, 1));
  const off = wrap(yaw - g.heading);
  g.heading = wrap(g.heading + clamp(off, -rate * dt, rate * dt) * Math.min(1, 0.4 + Math.abs(off) * 2));
  const turn = dt > 0 ? wrap(g.heading - before) / dt : 0;
  g.turn += (turn - g.turn) * Math.min(1, dt * 6);

  const c = Math.cos(g.climb);
  return {
    vx: -Math.sin(g.heading) * c * g.speed,
    vy: Math.sin(g.climb) * g.speed,
    vz: -Math.cos(g.heading) * c * g.speed,
  };
}

/** The flight's pitch from the camera's: the chase camera sits a little
    above, looking slightly down, so its level is a touch below the horizon */
export function flightPitch(viewPitch: number, eyes: boolean): number {
  return eyes ? viewPitch : clamp(viewPitch * 1.2 + 0.17, -1.4, 0.9);
}
