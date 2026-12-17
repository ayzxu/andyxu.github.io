/* sim — the world's clock. Photo mode can stop it: people, traffic,
   snowballs and flying debris hold where they are, and the wind in the
   trees, the grass and the clouds holds still, while the camera moves on.
   A game can slow it down for a moment (a dunk at the rim, in slow
   motion): everything that moves goes at `rate` of real time, you and the
   ball included, while the camera keeps real time. */

export const sim = {
  paused: false,
  /** seconds of the world so far (stops while paused) */
  time: 0,
  /** how fast the world runs against real time (1: as normal) */
  rate: 1,
};

/** The step a frame of `delta` seconds moves the world by (never more than a
    twentieth of a second, so a stalled tab doesn't leap ahead) */
export const stepOf = (delta: number) => (sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate);
