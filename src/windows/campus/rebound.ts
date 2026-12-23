/* rebound — two things on wheels running into each other. Each has a weight
   and a way it's going; where they touch, they're pushed apart along the
   line between them, hard enough to send them back at some of the speed
   they met at, and turned by however far off their middles it was. What one
   gains the other loses, so a car shunts a parked one down the road, two
   head on both stop dead and jump back, and nothing much moves a bus.

   Pure numbers, over the ground (x and z). A turn of + is from +z toward +x,
   as a car's yaw. */

export type Rolling = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** turning, rad/s */
  w: number;
  /** kg */
  mass: number;
  /** how long and wide it is, for how hard it is to turn */
  len: number;
  wid: number;
};

/** How much of the speed they meet at they part at: a tap doesn't bounce, a proper hit does */
const SPRING = 0.55;
/** and how much of the turn a glancing blow would give them they get (they've tyres) */
const TWIST = 0.55;
/** How hard they drag on each other, going past */
const RUB = 0.16;

/**
 * a and b touching at (px, pz), (nx, nz) the way out of b toward a: their
 * speeds after it. Returns how hard each was hit, as the change in its own
 * speed (m/s), or null if they're already parting. Met faster than `most`,
 * the rest just goes out of a (nothing's knocked into the river).
 */
export function rebound(a: Rolling, b: Rolling, nx: number, nz: number, px: number, pz: number, most = Infinity): [number, number] | null {
  const ax = px - a.x;
  const az = pz - a.z;
  const bx = px - b.x;
  const bz = pz - b.z;
  // (a turn of w moves a point (rx, rz) off the middle at (w·rz, −w·rx))
  const rx = a.vx + a.w * az - b.vx - b.w * bz;
  const rz = a.vz - a.w * ax - b.vz + b.w * bx;
  let closing = -(rx * nx + rz * nz);
  if (closing <= 0) return null;
  const over = Math.max(0, closing - most);
  a.vx += over * nx;
  a.vz += over * nz;
  closing -= over;
  const ia = (a.mass * (a.len * a.len + a.wid * a.wid)) / 12;
  const ib = (b.mass * (b.len * b.len + b.wid * b.wid)) / 12;
  const ta = az * nx - ax * nz;
  const tb = bz * nx - bx * nz;
  const spring = SPRING * Math.min(1, Math.max(0, (closing - 1) / 3));
  const j = ((1 + spring) * closing) / (1 / a.mass + 1 / b.mass + (ta * ta * TWIST) / ia + (tb * tb * TWIST) / ib);
  a.vx += (j / a.mass) * nx;
  a.vz += (j / a.mass) * nz;
  b.vx -= (j / b.mass) * nx;
  b.vz -= (j / b.mass) * nz;
  a.w += (ta * j * TWIST) / ia;
  b.w -= (tb * j * TWIST) / ib;
  // (and what's sliding along the other drags it with it)
  const past = rx * nz - rz * nx;
  const f = Math.max(-RUB * j, Math.min(RUB * j, (-past * 0.5) / (1 / a.mass + 1 / b.mass)));
  a.vx += (f / a.mass) * nz;
  a.vz -= (f / a.mass) * nx;
  b.vx -= (f / b.mass) * nz;
  b.vz += (f / b.mass) * nx;
  return [over + j / a.mass, j / b.mass];
}

/** The way out of a car `len` by `wid` at (x, z), facing `yaw`, toward a point by it: off the nearer side or end, or a corner */
export function wayOut(x: number, z: number, yaw: number, len: number, wid: number, px: number, pz: number): [number, number] {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dx = px - x;
  const dz = pz - z;
  const ahead = dx * fx + dz * fz;
  const left = dx * fz - dz * fx;
  const a = Math.abs(ahead) - len / 2;
  const s = Math.abs(left) - wid / 2;
  let na = Math.max(0, a) * Math.sign(ahead);
  let ns = Math.max(0, s) * Math.sign(left);
  if (a <= 0 && s <= 0) {
    // (well in: out the shorter way)
    na = a > s ? Math.sign(ahead) || 1 : 0;
    ns = a > s ? 0 : Math.sign(left) || 1;
  }
  const l = Math.hypot(na, ns) || 1;
  na /= l;
  ns /= l;
  return [fx * na + fz * ns, fz * na - fx * ns];
}
