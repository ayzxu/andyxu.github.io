/* blood — what comes out of people who get run over, and of you when you
   come off something, if the setting's on.

   Someone hit bursts: a spray that carries on the way they were going. Hurt
   badly enough they gush, in beats, from wherever it was, while they
   tumble; every hard knock after that is another splash; sliding along the
   ground leaves a smear, and lying still a pool spreads under them. Drops
   fly, fall and splat on whatever they come down on (or run into: a wall
   takes them too). The splats dry darker and shrink away.

   Pure numbers, in pools that are reused: Blood.tsx draws them. */

import { Part, spotAt, type Ragdoll } from './ragdoll';
import { floorAt, roofAt, wallAt } from './world';

/** The setting: nothing here does anything with it off */
export const blood = { on: false };

export const DROPS = 420;
export const SPLATS = 170;
const GRAVITY = 9.81;
/** How long a splat's there before it starts to go, and how long going takes (s) */
const KEEP = 26;
const GOING = 5;
/** How many shapes of splat there are to pick from (Blood.tsx draws them) */
export const SHAPES = 4;

export type Drop = { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; /** seconds left; 0: not there */ life: number; floor: number; look: number };
export type Splat = {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** which way it runs (rad, about the normal), how big across, how much longer than that */
  spin: number;
  size: number;
  long: number;
  shape: number;
  /** seconds since it landed (−1: not there), and how long it takes to spread */
  age: number;
  spread: number;
};

export const drops: Drop[] = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.02, life: 0, floor: 0, look: 0 }));
export const splats: Splat[] = Array.from({ length: SPLATS }, () => ({ x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, spin: 0, size: 0.2, long: 1, shape: 0, age: -1, spread: 0.1 }));
let nextDrop = 0;
let nextSplat = 0;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const floorUnder = (x: number, z: number, y: number) => Math.max(floorAt(x, z, y).y, roofAt(x, z, y));

function drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number) {
  const d = drops[nextDrop];
  nextDrop = (nextDrop + 1) % DROPS;
  d.x = x;
  d.y = y;
  d.z = z;
  d.vx = vx;
  d.vy = vy;
  d.vz = vz;
  d.r = r;
  d.life = 2.5;
  d.floor = -Infinity;
  d.look = 0;
}

/** A splat on the ground at (x, z), the slope it lies on felt out */
function onGround(x: number, y: number, z: number, size: number, long: number, spin: number, spread: number): Splat {
  const s = splats[nextSplat];
  nextSplat = (nextSplat + 1) % SPLATS;
  const h = floorUnder(x, z, y);
  let sx = (floorUnder(x + 0.15, z, y) - h) / 0.15;
  let sz = (floorUnder(x, z + 0.15, y) - h) / 0.15;
  if (Math.abs(sx) > 1.2) sx = 0;
  if (Math.abs(sz) > 1.2) sz = 0;
  const n = 1 / Math.hypot(sx, 1, sz);
  Object.assign(s, { x, y: h + 0.012, z, nx: -sx * n, ny: n, nz: -sz * n, size, long, spin, spread, shape: Math.floor(Math.random() * SHAPES), age: 0 });
  return s;
}

/** … or on a wall, facing back out of it; it runs down */
function onWall(x: number, y: number, z: number, vx: number, vz: number, size: number) {
  let nx = 0;
  let nz = 0;
  for (let k = 0; k < 8; k++) {
    const c = Math.cos((k * Math.PI) / 4);
    const e = Math.sin((k * Math.PI) / 4);
    if (wallAt(x + c * 0.12, y, z + e * 0.12)) {
      nx -= c;
      nz -= e;
    }
  }
  let l = Math.hypot(nx, nz);
  if (l < 0.3) {
    nx = -vx;
    nz = -vz;
    l = Math.hypot(nx, nz) || 1;
  }
  const s = splats[nextSplat];
  nextSplat = (nextSplat + 1) % SPLATS;
  nx /= l;
  nz /= l;
  // (back out to the face of it)
  let out = 0;
  while (out < 0.4 && wallAt(x + nx * out, y, z + nz * out)) out += 0.03;
  Object.assign(s, { x: x + nx * (out + 0.012), y, z: z + nz * (out + 0.012), nx, ny: 0, nz, size, long: rnd(1.2, 2), spin: 0, spread: 0.5, shape: Math.floor(Math.random() * SHAPES), age: 0 });
}

/** A splash from (x, y, z), mostly the way (vx, vy, vz) goes, `much` of it (0 … 1 and over) */
export function splash(x: number, y: number, z: number, vx: number, vy: number, vz: number, much: number) {
  if (!blood.on || much <= 0) return;
  const n = Math.round(6 + 34 * Math.min(1.4, much));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const out = rnd(0.3, 1.2 + 2.4 * much);
    // (a few big ones that hold together, the rest small and quick)
    const big = Math.random() < 0.25;
    const k = rnd(0.35, big ? 0.8 : 1.25);
    drop(x + rnd(-0.06, 0.06), y + rnd(-0.06, 0.06), z + rnd(-0.06, 0.06), vx * k + Math.cos(a) * out, vy * k + rnd(-0.2, 1.6 + 1.6 * much), vz * k + Math.sin(a) * out, big ? rnd(0.026, 0.045) : rnd(0.01, 0.022));
  }
}

/* --- People --------------------------------------------------------------------------------- */

type Hurt = {
  /** how badly, 0 … 1 */
  much: number;
  /** gushing: seconds left of it, and where from (a spot, ragdoll.ts) */
  gush: number;
  spot: number;
  beat: number;
  owed: number;
  /** how far they've slid since they last left a mark, and where they were */
  slid: number;
  px: number;
  pz: number;
  /** the pool under them, once they're lying in one */
  pool: Splat | null;
};
const hurts = new WeakMap<Ragdoll, Hurt>();
/** a head, a shoulder, a hip, a belly: where it can come from */
const FROM = [5, 3, 4, 2, 0, 1, 7, 9];

const hurtOf = (d: Ragdoll): Hurt => {
  let h = hurts.get(d);
  if (!h) hurts.set(d, (h = { much: 0, gush: 0, spot: 5, beat: 0, owed: 0, slid: 0, px: d.bodies[0].x, pz: d.bodies[0].z, pool: null }));
  return h;
};

/** Hit, by something going (vx, vz) more than they were: the harder, the worse */
export function struck(d: Ragdoll, vx: number, vz: number) {
  if (!blood.on) return;
  const v = Math.hypot(vx, vz);
  // (a shove, or someone walking into them, is only that)
  const much = Math.min(1.2, (v - 5) / 12);
  if (much <= 0) return;
  const h = hurtOf(d);
  h.much = Math.min(1, h.much + Math.max(0.2, much));
  h.spot = FROM[Math.floor(Math.random() * FROM.length)];
  h.gush = Math.max(h.gush, 0.5 + 1.6 * much);
  const [x, y, z] = spotAt(d, h.spot);
  splash(x, y, z, vx * 0.55, 1.2 + v * 0.06, vz * 0.55, much);
}

/** On by dt with someone who's a ragdoll: gushing, splashing where they land, smearing, pooling */
export function bleed(d: Ragdoll, dt: number) {
  if (!blood.on || dt <= 0) return;
  const hips = d.bodies[Part.Hips];
  // coming down hard is a hurt of its own
  if (d.thud > 4) {
    const h = hurtOf(d);
    const k = Math.min(1, (d.thud - 3) / 9);
    h.much = Math.min(1, h.much + k * 0.5);
    if (d.thud > 7) h.gush = Math.max(h.gush, 0.7);
    // (off whichever of them is lowest)
    let low = 0;
    let at = Infinity;
    for (let i = 0; i < 6; i++) {
      const y = spotAt(d, i)[1];
      if (y < at) {
        at = y;
        low = i;
      }
    }
    const [x, y, z] = spotAt(d, low);
    splash(x, y + 0.02, z, hips.vx * 0.5, 0.8 + d.thud * 0.14, hips.vz * 0.5, k * 0.7);
    onGround(x, y + 0.2, z, rnd(0.25, 0.4) + 0.35 * k, rnd(1, 1.5), Math.random() * Math.PI * 2, 0.12);
  }
  const h = hurts.get(d);
  if (!h || h.much <= 0) return;

  // the gush: out from the middle of them, in beats that weaken
  if (h.gush > 0) {
    h.gush -= dt;
    h.beat += dt * 2.6;
    const part = h.spot >= 6 ? (h.spot === 7 ? Part.ThighL : Part.ThighR) : h.spot === 5 ? Part.Head : h.spot >= 3 ? Part.Chest : Part.Hips;
    const b = d.bodies[part];
    const [x, y, z] = spotAt(d, h.spot);
    const pulse = Math.pow(0.5 + 0.5 * Math.cos(h.beat * Math.PI * 2), 2);
    const force = h.much * Math.min(1, h.gush / 0.6 + 0.25);
    h.owed += dt * (20 + 190 * pulse) * force;
    const cx = x - b.x;
    const cy = y - b.y;
    const cz = z - b.z;
    const l = Math.hypot(cx, cy, cz) || 1;
    const out = (0.8 + 2.6 * pulse) * (0.5 + 0.5 * force);
    for (; h.owed >= 1; h.owed--) {
      drop(x, y, z, b.vx * 0.8 + (cx / l) * out + rnd(-0.4, 0.4), b.vy * 0.8 + (cy / l) * out + rnd(0.4, 1.7) * (0.4 + pulse), b.vz * 0.8 + (cz / l) * out + rnd(-0.4, 0.4), rnd(0.012, 0.034));
    }
  }

  if (d.grounded <= 0) {
    h.px = hips.x;
    h.pz = hips.z;
    return;
  }
  // sliding: a smear the way they're going, thinner as they dry out
  const mx = hips.x - h.px;
  const mz = hips.z - h.pz;
  h.slid += Math.hypot(mx, mz);
  h.px = hips.x;
  h.pz = hips.z;
  if (h.slid > 0.26 && hips.y - floorUnder(hips.x, hips.z, hips.y) < 0.45) {
    const v = Math.hypot(hips.vx, hips.vz);
    if (v > 0.8) onGround(hips.x + rnd(-0.08, 0.08), hips.y, hips.z + rnd(-0.08, 0.08), rnd(0.16, 0.26) * (0.6 + 0.6 * h.much), Math.min(3, 1.4 + v * 0.3), Math.atan2(hips.vx, hips.vz), 0.05);
    h.slid = 0;
  }
  // lying there: a pool, spreading out from under them
  if (d.settled && !h.pool && h.much > 0.35) {
    const c = d.bodies[Part.Chest];
    h.pool = onGround((hips.x + c.x) / 2 + rnd(-0.1, 0.1), c.y + 0.1, (hips.z + c.z) / 2 + rnd(-0.1, 0.1), 0.55 + 0.7 * h.much, rnd(1, 1.25), Math.random() * Math.PI * 2, 6);
  }
}

/* --- Every frame ------------------------------------------------------------------------------- */

/** How big a splat's drawn, of its size, and how much it's dried (0 … 1) */
export function splatNow(s: Splat): { k: number; dry: number } {
  const k = Math.min(1, s.age / s.spread);
  const go = Math.max(0, 1 - Math.max(0, s.age - KEEP) / GOING);
  return { k: (0.25 + 0.75 * (1 - (1 - k) * (1 - k))) * go, dry: Math.min(1, s.age / 14) };
}

/** The drops on by dt, and the splats older. Whether there's anything there at all */
export function stepBlood(dt: number): boolean {
  let any = false;
  if (dt <= 0) return true;
  const drag = Math.exp(-dt * 0.5);
  for (const d of drops) {
    if (d.life <= 0) continue;
    any = true;
    d.life -= dt;
    d.vy -= GRAVITY * dt;
    d.vx *= drag;
    d.vz *= drag;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
    // (what's under them's looked at now and then, and as they get near it)
    if (--d.look <= 0 || d.y < d.floor + 0.3) {
      d.floor = floorUnder(d.x, d.z, d.y + 0.35);
      d.look = 5;
    }
    if (d.y <= d.floor + 0.01) {
      d.life = 0;
      const v = Math.hypot(d.vx, d.vz);
      // (the smallest only sometimes leave a mark, or there'd be room for nothing else)
      if (d.r > 0.02 || Math.random() < 0.3) onGround(d.x, d.floor + 0.3, d.z, d.r * rnd(3.4, 6.5), 1 + Math.min(1.8, v * 0.22), Math.atan2(d.vx, d.vz), 0.06);
    } else if (wallAt(d.x, d.y, d.z)) {
      d.life = 0;
      if (d.r > 0.018 || Math.random() < 0.4) onWall(d.x, d.y, d.z, d.vx, d.vz, d.r * rnd(3.5, 6));
    }
  }
  for (const s of splats) {
    if (s.age < 0) continue;
    any = true;
    s.age += dt;
    if (s.age > KEEP + GOING) s.age = -1;
  }
  return any;
}

/** All of it gone: the setting turned off, the world unloaded */
export function mopUp() {
  for (const d of drops) d.life = 0;
  for (const s of splats) s.age = -1;
}
