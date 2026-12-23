/* camera — keeping the view out of the walls, roofs and hills.

   A camera sees through anything that crosses its near plane: a box a
   quarter of a metre in front of it, as wide as the view. So it isn't
   enough for the camera's own point to be outside a building; a ball round
   it must be, wide enough to hold that box. The chase camera backs off
   along the view only as far as such a ball stays clear (pulling in to the
   runner's head, in a tight spot), and the near plane comes in when the
   camera is closer to something than the box reaches.

   Everything here takes the world as a test, `solid(x, y, z)`, so it can be
   tried on made-up worlds as well as the campus (world.ts's solidAt). */

export type Solid = (x: number, y: number, z: number) => boolean;

/** The ball kept clear round the chase camera (m) */
export const CAM_CLEAR = 0.3;
/** The near plane when nothing is close (m): the scene's usual one */
export const NEAR = 0.25;
/** and the nearest it ever comes in to */
export const NEAR_MIN = 0.05;

const DIAG = Math.SQRT1_2;
/** The ball's test points: its centre, either way along each axis, and
    the four level diagonals (a building's corner can poke in between) */
const BALL: [number, number, number][] = [
  [0, 0, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [DIAG, 0, DIAG],
  [DIAG, 0, -DIAG],
  [-DIAG, 0, DIAG],
  [-DIAG, 0, -DIAG],
];

/** Whether a ball of radius r at (x, y, z) is clear of everything solid */
export function ballClear(x: number, y: number, z: number, r: number, solid: Solid): boolean {
  for (const [a, b, c] of BALL) if (solid(x + a * r, y + b * r, z + c * r)) return false;
  return true;
}

/**
 * How far back from the aim (ax, ay, az), against the view (dx, dy, dz) (a
 * unit vector), the camera can sit, up to `want`, with a ball of radius
 * `pad` round it clear: the first thing in the way along the view, found to
 * a couple of centimetres, less the pad, then closer still while the ball
 * touches anything (a wall beside the line, a slope below it), or while
 * `fits` (if given, in place of the ball) says the spot won't do. 0 is the
 * aim itself.
 */
export function cameraRoom(
  ax: number,
  ay: number,
  az: number,
  dx: number,
  dy: number,
  dz: number,
  want: number,
  solid: Solid,
  pad = CAM_CLEAR,
  fits: (x: number, y: number, z: number) => boolean = (x, y, z) => ballClear(x, y, z, pad, solid),
): number {
  // a NaN or endless want would never reach the end of the march below
  if (!(want > 0 && want + pad < Infinity)) return 0;
  const at = (t: number) => solid(ax - dx * t, ay - dy * t, az - dz * t);
  const reach = want + pad;
  let hit = reach;
  let prev = 0;
  for (let t = 0; ; t = Math.min(reach, t + 0.25)) {
    if (at(t)) {
      // narrow it down between the last clear point and this one
      let lo = prev;
      let hi = t;
      while (hi - lo > 0.02) {
        const mid = (lo + hi) / 2;
        if (at(mid)) hi = mid;
        else lo = mid;
      }
      hit = lo;
      break;
    }
    prev = t;
    if (t >= reach) break;
  }
  let room = Math.max(0, Math.min(want, hit - pad));
  while (room > 0 && !fits(ax - dx * room, ay - dy * room, az - dz * room)) room = Math.max(0, room - 0.1);
  return room;
}

/** How far the camera can be zoomed, on foot and behind you (m) */
export const ZOOM_IN = 1;
export const ZOOM_OUT = 14;
/** Zoomed in from here it starts to come round over your shoulder; and by
    here it's all the way there */
const SHOULDER_FROM = 4;
const SHOULDER_BY = 1.5;

/**
 * Over the shoulder: zoomed right in, a camera straight behind you sees
 * nothing but your back. So as it comes in it moves out to your right and
 * down from over your head, until you're stood to the left of the picture
 * with all that's ahead of you in the rest of it. How far along that it is
 * (0 … 1), how far to the right (less in a narrow view, which would lose
 * you off the edge of it), and how far down.
 */
export function shoulder(zoom: number, fov: number, aspect: number): { in: number; side: number; down: number } {
  const t = Math.min(1, Math.max(0, (SHOULDER_FROM - zoom) / (SHOULDER_FROM - SHOULDER_BY)));
  const k = t * t * (3 - 2 * t);
  return { in: k, side: k * Math.min(0.58, 0.6 * ZOOM_IN * Math.tan((fov * Math.PI) / 360) * aspect), down: 0.2 * k };
}

/** How far the near plane's corners are from the camera, per metre of near
    distance, for a vertical field of view (degrees) and aspect ratio */
export function nearReach(fov: number, aspect: number): number {
  const v = Math.tan((fov * Math.PI) / 360);
  return Math.sqrt(1 + v * v + v * v * aspect * aspect);
}

export type V3 = { x: number; y: number; z: number };

/** A camera's sides, looking along a yaw (0 north, positive west) and a
    pitch (up positive), as the scene's cameras do: the way it looks, its
    right and its up */
export function viewSides(yaw: number, pitch: number): { forward: V3; right: V3; up: V3 } {
  const cp = Math.cos(pitch);
  const forward = { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  // up = right × forward
  const up = { x: right.y * forward.z - right.z * forward.y, y: right.z * forward.x - right.x * forward.z, z: right.x * forward.y - right.y * forward.x };
  return { forward, right, up };
}

/** Whether a camera can sit at p: a ball of CAM_CLEAR round it clear, and
    the box out to its nearest near plane too */
export function cameraFits(p: V3, sides: { forward: V3; right: V3; up: V3 }, fov: number, aspect: number, solid: Solid): boolean {
  return ballClear(p.x, p.y, p.z, CAM_CLEAR, solid) && nearClear(p, sides.forward, sides.right, sides.up, NEAR_MIN, fov, aspect, solid);
}

/** Whether the box between a camera and its near plane at `near` is clear:
    a 5 × 5 lattice across the plane, and at ¼, ½ and ¾ of the way to it */
export function nearClear(p: V3, forward: V3, right: V3, up: V3, near: number, fov: number, aspect: number, solid: Solid): boolean {
  const hh = Math.tan((fov * Math.PI) / 360);
  const hw = hh * aspect;
  for (let d = 4; d >= 1; d--) {
    const k = (near * d) / 4;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const sa = (hw * k * a) / 2;
        const sb = (hh * k * b) / 2;
        if (solid(p.x + forward.x * k + right.x * sa + up.x * sb, p.y + forward.y * k + right.y * sa + up.y * sb, p.z + forward.z * k + right.z * sa + up.z * sb)) return false;
      }
  }
  return true;
}

const NEARS = [NEAR, 0.18, 0.13, 0.09, NEAR_MIN];

/**
 * The near plane for a camera at p looking along `forward` (with `right`
 * and `up` its sides, all unit vectors): the usual one if the space out to
 * it is clear, else the farthest of a few closer ones that is, so a wall
 * the camera's up against is never cut open; NEAR_MIN at the closest.
 */
export function nearFor(p: V3, forward: V3, right: V3, up: V3, fov: number, aspect: number, solid: Solid): number {
  for (const n of NEARS) if (nearClear(p, forward, right, up, n, fov, aspect, solid)) return n;
  return NEAR_MIN;
}
