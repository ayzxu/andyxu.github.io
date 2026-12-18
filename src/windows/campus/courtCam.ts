/* courtCam — the broadcast camera for games on a court, kept smooth and
   kept sane.

   A game (hoopsGame.ts and the others) says where it wants the camera and
   what it wants to look at (arena.cam); the scene follows that here:

   - a critically damped spring, so the camera picks up and sheds speed
     smoothly however the game's framing jumps about (a steal, a pass, a
     ball knocked away): no lurch when the ball changes hands, and no
     overshoot either;
   - a hard cut only when asked (arena.cut), on the first frame of a game,
     or when the wanted shot is somewhere else entirely;
   - and guarded: a framing that isn't a number is ignored, the camera's
     kept above the floor and out of anything solid (pulled in toward what
     it's looking at, along the line of sight), and it never looks at a
     point it's sitting on. A camera put inside the hill or a building
     draws nothing at all, and the window shows through: a black flash.

   And for the game, a short eased move from a cutscene's framing back to
   the live one (`blendBack`), in place of a hard cut, and a field of view
   that opens up to keep the ball and you both in the frame.

   Plain numbers only, so it can be tried in tests on made-up worlds. */

import { CAM_CLEAR, ballClear, cameraRoom, type Solid } from './camera';

/** A camera framing: where it is, where it looks, and its field of view (0: as set) */
export type Framing = { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number };

/** How close to the floor a game's camera ever comes (m) */
export const CAM_FLOOR = 0.6;
/** The shortest line of sight a camera keeps to what it looks at (m) */
export const LOOK_MIN = 0.5;

export const finiteFraming = (c: Framing) =>
  Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z) && Number.isFinite(c.lx) && Number.isFinite(c.ly) && Number.isFinite(c.lz) && Number.isFinite(c.fov);

/**
 * Make a framing safe to draw from, in place: false (and left alone) if it
 * isn't numbers at all. Otherwise the camera's lifted to CAM_FLOOR over the
 * floor under it, pulled in along the line of sight out of anything solid
 * (a building, the hill, a stand), and kept LOOK_MIN from what it looks at.
 */
export function safeFraming(c: Framing, solid: Solid, floor: (x: number, z: number) => number): boolean {
  if (!finiteFraming(c)) return false;
  const f = floor(c.x, c.z);
  if (Number.isFinite(f) && c.y < f + CAM_FLOOR) c.y = f + CAM_FLOOR;
  let dx = c.lx - c.x;
  let dy = c.ly - c.y;
  let dz = c.lz - c.z;
  let d = Math.hypot(dx, dy, dz);
  if (d < LOOK_MIN) {
    // looking at itself: look on, level, the way it was (or north)
    const l = Math.hypot(dx, dz);
    const ux = l > 1e-6 ? dx / l : 0;
    const uz = l > 1e-6 ? dz / l : -1;
    c.lx = c.x + ux * LOOK_MIN * 2;
    c.lz = c.z + uz * LOOK_MIN * 2;
    c.ly = c.y;
    dx = c.lx - c.x;
    dy = 0;
    dz = c.lz - c.z;
    d = Math.hypot(dx, dz);
  }
  if (!ballClear(c.x, c.y, c.z, CAM_CLEAR, solid)) {
    // back along the view from what it looks at, as far as is clear
    const room = cameraRoom(c.lx, c.ly, c.lz, dx / d, dy / d, dz / d, d, solid);
    const k = Math.max(room, Math.min(d, LOOK_MIN)) / d;
    c.x = c.lx - dx * k;
    c.y = c.ly - dy * k;
    c.z = c.lz - dz * k;
  }
  return true;
}

/** Smoothstep: eased in and out over 0 … 1 */
export const ease = (k: number) => {
  const u = Math.max(0, Math.min(1, k));
  return u * u * (3 - 2 * u);
};

/** One axis of a critically damped spring toward `to`, exactly over dt
    (stable for any step): its new value, with v[i] its speed updated */
export function damp(x: number, to: number, v: number[], i: number, omega: number, dt: number): number {
  const e = Math.exp(-omega * dt);
  const change = x - to;
  const temp = (v[i] + omega * change) * dt;
  v[i] = (v[i] - omega * temp) * e;
  return to + (change + temp) * e;
}

/** The scene's camera following a game's framing */
export type Follow = {
  /** where it is and where it looks, and their speeds */
  p: [number, number, number];
  l: [number, number, number];
  pv: number[];
  lv: number[];
  /** the last framing that was numbers (a bad one's ignored for it) */
  want: Framing;
  /** whether it's following anything yet */
  started: boolean;
};

export function makeFollow(): Follow {
  return { p: [0, 0, 0], l: [0, 0, -1], pv: [0, 0, 0], lv: [0, 0, 0], want: { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: -1, fov: 0 }, started: false };
}

/** how quick the camera and its aim are (a spring's ω; its lag on a target
    moving steadily is 2/ω seconds, as the old ease's 1/rate was) */
export const FOLLOW_POS = 9;
export const FOLLOW_LOOK = 12;
/** further than this from the shot it wants, it cuts there (m) */
export const CUT_FAR = 60;

/**
 * A frame of the camera following `target` (a game's arena.cam): eased on
 * springs, or cut straight there when `cut`, when it's not following yet,
 * or when the shot's far off. A target that isn't numbers is ignored (the
 * last good one's kept). The result's made safe against the world (above
 * the floor, out of solids, not looking at itself) and written to `f.p`
 * and `f.l`. Returns whether it cut.
 */
export function follow(f: Follow, target: Framing, dt: number, cut: boolean, solid: Solid, floor: (x: number, z: number) => number): boolean {
  if (finiteFraming(target)) Object.assign(f.want, target);
  const w = f.want;
  if (!safeFraming(w, solid, floor)) return false;
  const brokenSelf = !f.p.every(Number.isFinite) || !f.l.every(Number.isFinite);
  const far = Math.hypot(w.x - f.p[0], w.z - f.p[2]) > CUT_FAR;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  let didCut = false;
  if (cut || !f.started || brokenSelf || far) {
    f.p = [w.x, w.y, w.z];
    f.l = [w.lx, w.ly, w.lz];
    f.pv = [0, 0, 0];
    f.lv = [0, 0, 0];
    f.started = true;
    didCut = true;
  } else if (step > 0) {
    f.p[0] = damp(f.p[0], w.x, f.pv, 0, FOLLOW_POS, step);
    f.p[1] = damp(f.p[1], w.y, f.pv, 1, FOLLOW_POS, step);
    f.p[2] = damp(f.p[2], w.z, f.pv, 2, FOLLOW_POS, step);
    f.l[0] = damp(f.l[0], w.lx, f.lv, 0, FOLLOW_LOOK, step);
    f.l[1] = damp(f.l[1], w.ly, f.lv, 1, FOLLOW_LOOK, step);
    f.l[2] = damp(f.l[2], w.lz, f.lv, 2, FOLLOW_LOOK, step);
  }
  // and where the spring's taken it, safe too (on its way it can cut a
  // corner the two ends didn't)
  const at = SAFE;
  at.x = f.p[0];
  at.y = f.p[1];
  at.z = f.p[2];
  at.lx = f.l[0];
  at.ly = f.l[1];
  at.lz = f.l[2];
  at.fov = 0;
  if (safeFraming(at, solid, floor)) {
    // (lifted or pulled in: it's there now, with no speed into the floor)
    if (at.y !== f.p[1] && f.pv[1] < 0) f.pv[1] = 0;
    f.p[0] = at.x;
    f.p[1] = at.y;
    f.p[2] = at.z;
    f.l[0] = at.lx;
    f.l[1] = at.ly;
    f.l[2] = at.lz;
  }
  return didCut;
}
const SAFE: Framing = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0 };

/* --- For the game: easing back from a cutscene, and keeping things in frame -------------- */

/** An eased move from a cutscene's framing back to the live one */
export type Blend = { from: Framing; t: number; T: number; on: boolean };

export const makeBlend = (): Blend => ({ from: { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0 }, t: 0, T: 0, on: false });

/** Start easing from `from` (where the camera is now) to whatever's asked
    next, over T seconds */
export function startBlend(b: Blend, from: Framing, T: number) {
  if (!finiteFraming(from)) {
    b.on = false;
    return;
  }
  Object.assign(b.from, from);
  b.t = 0;
  b.T = T;
  b.on = true;
}

/**
 * Ease the framing `c` (the live one, just placed) from the blend's start,
 * in place, and move the blend on by dt. On the way it rises over the
 * straight line between them (`lift` metres at the middle), so a swing up
 * from a camera down among the players doesn't skim their heads.
 */
export function applyBlend(b: Blend, c: Framing, dt: number, lift = 1.2) {
  if (!b.on) return;
  b.t += dt;
  const k = ease(b.t / Math.max(1e-3, b.T));
  if (k >= 1) {
    b.on = false;
    return;
  }
  const f = b.from;
  const mix = (a: number, z: number) => a + (z - a) * k;
  c.x = mix(f.x, c.x);
  c.y = mix(f.y, c.y) + lift * 4 * k * (1 - k);
  c.z = mix(f.z, c.z);
  c.lx = mix(f.lx, c.lx);
  c.ly = mix(f.ly, c.ly);
  c.lz = mix(f.lz, c.lz);
  if (f.fov > 0 && c.fov > 0) c.fov = mix(f.fov, c.fov);
}

/**
 * The field of view (degrees, up and down) a camera at c, looking at its
 * look point, needs to hold every point in `pts` ([x, y, z] each) with a
 * margin (as a share of the half-frame), on a screen `aspect` wide: at
 * least `base`, at most `max`.
 */
export function fovToHold(c: Framing, pts: [number, number, number][], aspect: number, base: number, max: number, margin = 0.82): number {
  const fx0 = c.lx - c.x;
  const fy0 = c.ly - c.y;
  const fz0 = c.lz - c.z;
  const fl = Math.hypot(fx0, fy0, fz0);
  if (!(fl > 1e-6)) return base;
  const fx = fx0 / fl;
  const fy = fy0 / fl;
  const fz = fz0 / fl;
  // right: forward × up, level; up: right × forward
  const rl = Math.hypot(fz, fx) || 1;
  const rx = -fz / rl;
  const rz = fx / rl;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const a = aspect > 0 ? aspect : 16 / 9;
  let need = 0;
  for (const [px, py, pz] of pts) {
    const dx = px - c.x;
    const dy = py - c.y;
    const dz = pz - c.z;
    const depth = dx * fx + dy * fy + dz * fz;
    if (depth < 0.5) continue;
    const up = Math.abs(dx * ux + dy * uy + dz * uz) / depth;
    const side = Math.abs(dx * rx + dz * rz) / depth / a;
    need = Math.max(need, up, side);
  }
  const fov = (2 * Math.atan(need / margin) * 180) / Math.PI;
  return Math.min(max, Math.max(base, fov));
}
