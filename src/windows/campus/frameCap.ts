/* frameCap — no more frames a second than you've asked for.

   The browser offers a frame every time the screen's ready for one; with a
   cap on, those that come too soon are let go by. Which ones is worked out
   from when the next is due, not from how long it's been since the last:
   a 60 cap on a 144 Hz screen comes out at 60, not at the 48 that every
   third frame would be. */

/** Frames a second at most (0: as many as the screen shows) */
export const FPS_CAPS = [0, 30, 60, 90, 120] as const;
export type FpsCap = (typeof FPS_CAPS)[number];
export const FPS_CAP_LABEL: Record<`${FpsCap}`, string> = { 0: 'Off', 30: '30', 60: '60', 90: '90', 120: '120' };

/** Told the time (ms) at each frame that's offered, whether to draw it */
export function pacer(cap: number): (now: number) => boolean {
  const every = 1000 / cap;
  // (a frame's never offered at quite the moment it's due: this near will do,
  // or a 60 cap on a 60 Hz screen would drop one every so often)
  const near = Math.min(2.5, every * 0.25);
  let due = -Infinity;
  return (now) => {
    if (now < due - near) return false;
    // (behind, after a slow frame or a hidden tab: from here on, no catching up)
    due = now - due > every ? now + every : due + every;
    return true;
  };
}
