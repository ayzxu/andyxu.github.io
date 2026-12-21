/* goal — a soccer goal as something to score in: where each stands, its
   posts and crossbar for a ball to come back off, and a net that gives.

   Everything here is in a goal's own frame, from the middle of its line:
   `s` metres across it (+ to the right of someone facing the goal, a
   kicker's right), `y` up, and `d` out from the line into the pitch (so a
   ball in the net has d below 0). The penalty shootout (penalty.ts) flies
   its ball in it; any other soccer ball (ballPhysics.ts) is brought into
   it when it's by a goal. GoalNets.tsx draws the nets, pushed out where a
   ball's in them. No THREE here, so it runs in tests. */

import { GOAL, pitchWorld, type Pitch } from './pitches';
import { PITCHES, floorAt } from './world';

/** The posts' and the crossbar's radius, and how deep the net goes at the
    foot and at the top (the crossbar's stays hold it out) */
export const POST_R = 0.06;
export const NET_FOOT = 1.8;
export const NET_TOP = 0.8;

/** The net where it's pushed out: the point (goal frame) and which panel,
    how far now and how fast it's moving (m, m/s), and whether a ball's in it */
export type NetPush = { s: number; y: number; d: number; panel: Panel; out: number; v: number; held: boolean };
export type Panel = 'back' | 'left' | 'right' | 'roof';

export type Goal = {
  pitch: Pitch;
  /** which end of the pitch (the sign of u) */
  end: 1 | -1;
  /** the middle of the line, and the ground there */
  x: number;
  y: number;
  z: number;
  /** unit vectors: out into the pitch, and across (a kicker's right) */
  ox: number;
  oz: number;
  rx: number;
  rz: number;
  net: NetPush;
};

let all: Goal[] | null = null;

/** Every soccer goal on campus */
export function goals(): Goal[] {
  if (all) return all;
  all = [];
  for (const p of PITCHES) {
    if (p.kind !== 'soccer') continue;
    for (const end of [-1, 1] as const) {
      const [x, z] = pitchWorld(p, (end * p.len) / 2, 0);
      const ox = -end * p.ux;
      const oz = -end * p.uz;
      // (facing the goal is −o; its right hand, turned a quarter clockwise from above)
      all.push({ pitch: p, end, x, y: floorAt(x, z).y, z, ox, oz, rx: oz, rz: -ox, net: { s: 0, y: 1, d: -NET_FOOT, panel: 'back', out: 0, v: 0, held: false } });
    }
  }
  return all;
}

/** A point in a goal's frame, in the world (level) */
export const goalWorld = (g: Goal, s: number, d: number): [number, number] => [g.x + g.rx * s + g.ox * d, g.z + g.rz * s + g.oz * d];

/** A point in the world, in a goal's frame: [s, d] */
export function goalLocal(g: Goal, x: number, z: number): [number, number] {
  const dx = x - g.x;
  const dz = z - g.z;
  return [dx * g.rx + dz * g.rz, dx * g.ox + dz * g.oz];
}

/** A ball in a goal's frame */
export type InGoal = { s: number; y: number; d: number; vs: number; vy: number; vd: number; /** it's gone in, between the posts */ in: boolean };

export type Hit = null | 'post' | 'bar' | 'net';

/** How springy the woodwork is; the net's pull back and drag on a ball in it (per s², per s) */
const WOOD = 0.62;
const NET_PULL = 210;
const NET_DRAG = 13;
/** As far as a net ever gives (m) */
export const NET_GIVE = 0.55;

const H = GOAL.height;
const G = GOAL.half;
/** the back's slope: its outward normal in (d, y) */
const BACK_L = Math.hypot(H, NET_FOOT - NET_TOP);
const BACK_D = -H / BACK_L;
const BACK_Y = (NET_FOOT - NET_TOP) / BACK_L;

/** How far outside each panel a ball's skin is (below 0: still short of it) */
export function pastNet(b: { s: number; y: number; d: number }, r: number): [Panel, number][] {
  return [
    ['back', (b.d + NET_FOOT) * BACK_D + b.y * BACK_Y + r],
    ['right', b.s - G + r],
    ['left', -b.s - G + r],
    ['roof', b.y - H + r],
  ];
}

/** Off a rod: the ball (at `a`, `b` across it, closing at va, vb) turned
    back along the line between them; how hard, or 0 */
function rod(a: number, b: number, va: number, vb: number, reach: number): [number, number, number, number, number] | null {
  const l = Math.hypot(a, b);
  if (l >= reach || l < 1e-6) return null;
  const na = a / l;
  const nb = b / l;
  const vn = va * na + vb * nb;
  if (vn >= 0) return [na * reach, nb * reach, va, vb, 0];
  return [na * reach, nb * reach, va - (1 + WOOD) * vn * na, vb - (1 + WOOD) * vn * nb, -vn];
}

/**
 * What a goal does to a ball that's just moved `h` seconds: back off a post
 * or the bar, over the line and in, and into the net, which gives and takes
 * the pace off it. `prevD` is where it was across the line. Says what it
 * hit (a net only as it first gets to it).
 */
export function hitGoal(g: Goal, b: InGoal, r: number, h: number, prevD: number): { hit: Hit; hard: number } {
  let hit: Hit = null;
  let hard = 0;
  const reach = r + POST_R;
  if (Math.abs(b.d) < reach) {
    // the posts, standing on the line
    if (b.y < H + POST_R)
      for (const side of [-1, 1]) {
        const o = rod(b.s - side * G, b.d, b.vs, b.vd, reach);
        if (!o) continue;
        b.s = side * G + o[0];
        b.d = o[1];
        b.vs = o[2];
        b.vd = o[3];
        if (o[4] > 0.3) [hit, hard] = ['post', o[4]];
      }
    // the bar across the top
    if (Math.abs(b.s) < G + POST_R) {
      const o = rod(b.y - H, b.d, b.vy, b.vd, reach);
      if (o) {
        b.y = H + o[0];
        b.d = o[1];
        b.vy = o[2];
        b.vd = o[3];
        if (o[4] > 0.3) [hit, hard] = ['bar', o[4]];
      }
    }
  }
  const mouth = Math.abs(b.s) < G && b.y < H;
  if (!b.in && prevD >= 0 && b.d < 0 && mouth) b.in = true;
  else if (b.in && b.d > 0) b.in = false;
  if (b.in) {
    // in the net: it gives, pulls back and drags the ball to a stop
    let far = 0;
    for (const [panel, out] of pastNet(b, r)) {
      if (out <= 0) continue;
      const [ns, ny, nd] = panel === 'back' ? [0, BACK_Y, BACK_D] : panel === 'roof' ? [0, 1, 0] : [panel === 'right' ? 1 : -1, 0, 0];
      const vn = b.vs * ns + b.vy * ny + b.vd * nd;
      if (vn > 1.5 && !g.net.held) [hit, hard] = ['net', Math.max(hard, vn)];
      const a = -NET_PULL * out - NET_DRAG * vn;
      // (it never throws the ball back out: only as far as hanging slack)
      const dv = Math.max(a * h, -vn - 0.6);
      b.vs += ns * dv;
      b.vy += ny * dv;
      b.vd += nd * dv;
      if (out > NET_GIVE) {
        const back = out - NET_GIVE;
        b.s -= ns * back;
        b.y -= ny * back;
        b.d -= nd * back;
      }
      // and the mesh holds it from sliding along
      const k = Math.exp(-4 * h);
      b.vs *= k;
      b.vy *= k;
      b.vd *= k;
      if (out > far) {
        far = out;
        const n = g.net;
        n.panel = panel;
        n.s = b.s;
        n.y = b.y;
        n.d = b.d;
        n.out = Math.min(NET_GIVE, out);
        n.v = Math.max(0, vn);
        n.held = true;
      }
    }
  } else if (b.d < 0 && b.d > -NET_FOOT && Math.abs(b.s) < G && b.y < H) {
    // at the net from outside: off the back or the sides of it
    const [panel, out] = pastNet(b, -r).reduce((a, c) => (c[1] > a[1] ? c : a));
    if (out < 0) {
      if (panel === 'back') {
        b.d += BACK_D * -out;
        b.y += BACK_Y * -out;
        if (b.vd > 0) [hit, hard, b.vd] = ['net', b.vd, b.vd * -0.15];
      } else if (panel === 'roof') {
        b.y -= out;
        if (b.vy < 0) b.vy *= -0.2;
      } else {
        const way = panel === 'right' ? 1 : -1;
        b.s -= way * out;
        if (b.vs * way < 0) [hit, hard, b.vs] = ['net', Math.abs(b.vs), b.vs * -0.15];
      }
    }
  }
  return { hit, hard };
}

/** The nets on by dt: one that's been let go of swings back and settles */
export function stepNets(dt: number) {
  if (!all || dt <= 0) return;
  for (const g of all) {
    const n = g.net;
    if (n.held) {
      n.held = false;
      continue;
    }
    if (!n.out && !n.v) continue;
    const h = Math.min(dt, 0.05) / 2;
    for (let k = 0; k < 2; k++) {
      n.v += (-190 * n.out - 5.5 * n.v) * h;
      n.out += n.v * h;
    }
    if (Math.abs(n.out) < 0.002 && Math.abs(n.v) < 0.02) n.out = n.v = 0;
  }
}

/** The goal a point's within `near` metres of, if any */
export function goalBy(x: number, z: number, near: number): Goal | null {
  for (const g of goals()) if (Math.hypot(g.x - x, g.z - z) < near + G) return g;
  return null;
}
