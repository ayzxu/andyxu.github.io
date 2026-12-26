/* fightBody — a body with its hands up: yours, and whoever's you're fighting.

   A blow is a handful of drawings (brawlPose.ts). What gets the body from
   one to the next is here, and it's never a jump. Every joint's on a spring that's told
   where to be and goes there as a limb does, off slowly, quick through the
   middle, and settling; told somewhere else on the way it goes there from
   however it was moving. So a cross comes out of a jab still going, and a hit
   taken halfway through a swing bends the swing.

   The feet are put down and stay down. The body moves over them, and when
   one's got too far from where it's wanted it steps there, one at a time, the
   nearer the way you're going first. The legs are then bent to reach them. Only
   a kick takes a foot off the ground, and that leg's drawn, not reached.

   Plain numbers, for one body or another: the figure in the scene (rigFight,
   brawlPose.ts) or one of the crowd (scrap.ts). */

import { footTo, type Legs } from './contact';

/** What a drawing says of a body. Sides are left first; angles as the rig's joints have them */
export const enum J {
  /** the waist: forward, round to the left, over */
  Bend, Twist, Side,
  /** each arm: forward (−), out to the left, the elbow (− folded) */
  ArmL, OutL, ElbL,
  ArmR, OutR, ElbR,
  /** the head: down, round to the left */
  Nod, Look,
  /** all of you: turned to the left of the way you're facing, tipped forward, tipped over */
  Turn, Tip, Roll,
  /** how far down into the knees (m) */
  Low,
  /** the right leg, when it's a kick: how much it is, hip (forward −, out), knee, ankle */
  Kick, HipR, SplitR, KneeR, AnkR,
  /** and the left, in the air */
  Fly, HipL, SplitL, KneeL, AnkL,
  /** the right heel up off the ground (rad) */
  Heel,
}
export const CHANNELS = 26;

export type Drawing = {
  /** the joints */
  readonly j: Float64Array;
  /** where each foot's wanted: ahead of the middle of you, and to the left (m) */
  readonly feet: readonly [number, number, number, number];
};

/** The body it's for, this frame */
export type Place = {
  /** on the ground, between its feet; the way it's facing (the crowd's yaw: ahead is sin, cos), how big it is, and how fast it's going */
  x: number;
  y: number;
  z: number;
  yaw: number;
  size: number;
  vx: number;
  vz: number;
  legs: Legs;
  /** running (or off the ground): the legs are somebody else's */
  away: boolean;
};

export type Limb4 = { rx: number; rz: number; bend: number; end: number };
const limb4 = (): Limb4 => ({ rx: 0, rz: 0, bend: 0, end: 0 });

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const glide = (t: number) => t * t * t * (10 + t * (6 * t - 15));
const ease = (t: number) => t * t * (3 - 2 * t);

/** The ankle over the sole (m), and what a raised heel adds to that */
const ANKLE = 0.065;
const BALL = 0.15;
/** Further than this from where it's wanted (m) a foot steps; and once it's all gone quiet, further than this */
const STRAYED = 0.13;
const SETTLE = 0.05;
/** A step (s), and how high it goes (m) */
const STEP = 0.17;
const LIFT = 0.055;
/** How much of its length a leg's used up before it starts to go stiff, and the most it ever is */
const SOFT = 0.9;
const STRAIGHT = 0.985;
/** Quicker round than the arms, the hips lead a blow; the head comes after */
/** What can go all the way round (or over), and is back where it started */
const ROUND = [J.Turn, J.Tip] as const;
const LEADS: Partial<Record<J, number>> = { [J.Turn]: 1.12, [J.Twist]: 1.06, [J.Nod]: 0.85, [J.Look]: 0.85, [J.Low]: 0.9, [J.Side]: 0.9 };

class Foot {
  x = 0;
  z = 0;
  /** where it's come from, and how far through its step it is (1: it's down) */
  fx = 0;
  fz = 0;
  k = 1;
  up = 0;
  T = STEP;
}

export class FightBody {
  /** every channel, and how fast it's going */
  readonly at = new Float64Array(CHANNELS);
  readonly going = new Float64Array(CHANNELS);
  readonly feet: [Foot, Foot] = [new Foot(), new Foot()];
  readonly legs: [Limb4, Limb4] = [limb4(), limb4()];
  /** how much of the legs is this (eased), and of all of it */
  hold = 0;
  private held = 0;
  on = false;
  /** let down this much further, for the legs to reach (m, size 1) */
  private sink = 0;
  /** seconds since a foot last had to step */
  private quiet = 0;

  /** From however it is now: `from`, its joints as they're drawn (the ones that are known), and where its feet are (or, near enough, under it) */
  begin(from: Partial<Record<J, number>>, p: Place, feet?: readonly [number, number, number, number]) {
    this.on = true;
    this.at.fill(0);
    this.going.fill(0);
    for (const k in from) this.at[+k] = from[+k as J]!;
    this.held = this.hold = this.sink = 0;
    this.quiet = 0;
    const [s, c] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    this.feet.forEach((f, i) => {
      const side = (i ? -0.1 : 0.1) * p.size;
      f.x = feet ? feet[i * 2] : p.x + c * side;
      f.z = feet ? feet[i * 2 + 1] : p.z - s * side;
      f.k = 1;
      f.up = 0;
    });
  }

  end() {
    this.on = false;
    this.hold = this.held = 0;
  }

  /** How far down into the knees it is, all told (m, size 1) */
  get low() {
    return (this.at[J.Low] + this.sink) * this.hold;
  }

  /** On by dt toward `d`, `quick` (per second) */
  step(d: Drawing, quick: number, p: Place, dt: number) {
    if (dt <= 0) return;
    const { at, going } = this;
    // (gone all the way round, in a kick: on from there, and never back the way it came)
    for (const i of ROUND) {
      const round = at[i] - d.j[i];
      if (Math.abs(round) > Math.PI) at[i] -= Math.PI * 2 * Math.round(round / (Math.PI * 2));
    }
    // (a leg that's about to be taken off the ground: from where it's stood)
    if (at[J.Kick] < 0.03) this.lift(J.HipR, this.legs[1]);
    if (at[J.Fly] < 0.03) this.lift(J.HipL, this.legs[0]);
    for (let i = 0; i < CHANNELS; i++) {
      const w = quick * (LEADS[i as J] ?? 1);
      const e = Math.exp(-w * dt);
      const off = at[i] - d.j[i];
      const j = going[i] + w * off;
      at[i] = d.j[i] + (off + j * dt) * e;
      going[i] = (going[i] - w * j * dt) * e;
    }
    this.held = clamp(this.held + (p.away ? -dt / 0.16 : dt / 0.14), 0, 1);
    this.hold = ease(this.held);
    this.walk(d, p, dt);
    this.reach(p, dt);
  }

  private lift(from: J, l: Limb4) {
    const { at, going } = this;
    [l.rx, l.rz, l.bend, l.end].forEach((v, i) => {
      at[from + i] = v;
      going[from + i] = 0;
    });
  }

  /** The feet: down, or over to where they're wanted */
  private walk(d: Drawing, p: Place, dt: number) {
    const [s, c] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    const kicking = d.j[J.Kick] > 0.5 || this.at[J.Kick] > 0.35;
    const want = (i: number, lead: number): [number, number] => {
      const ahead = d.feet[i * 2] * p.size;
      const left = d.feet[i * 2 + 1] * p.size;
      return [p.x + s * ahead + c * left + p.vx * lead, p.z + c * ahead - s * left + p.vz * lead];
    };
    if (p.away && this.hold <= 0) {
      // (the run's: they're wherever they'd be stood if it stopped now)
      this.feet.forEach((f, i) => {
        [f.x, f.z] = want(i, 0);
        f.k = 1;
        f.up = 0;
      });
      return;
    }
    let first = -1;
    let most = 0;
    let moving = false;
    this.feet.forEach((f, i) => {
      if (i === 1 && kicking) {
        // (just off the ground: it's left where it was, till there's nothing more of it there)
        if (d.j[J.Kick] > 0.5 && this.at[J.Kick] < 0.97) return;
        // (off the ground: it'll be put down where it's wanted by then)
        [f.x, f.z] = want(i, 0.05);
        f.k = 1;
        f.up = 0;
        return;
      }
      if (f.k < 1) {
        moving = true;
        f.k = Math.min(1, f.k + dt / f.T);
        // (where it's going moves with the body: eased onto it, so it's put down where it's wanted)
        const [x, z] = want(i, (1 - f.k) * f.T);
        const k = glide(f.k);
        f.x = f.fx + (x - f.fx) * k;
        f.z = f.fz + (z - f.fz) * k;
        f.up = Math.sin(Math.PI * f.k) ** 2 * LIFT * p.size * Math.min(1, Math.hypot(x - f.fx, z - f.fz) / 0.18);
        return;
      }
      const [x, z] = want(i, STEP * 0.8);
      // (the one on the side you're going goes first, the other's brought after it)
      const toward = (f.x - p.x) * p.vx + (f.z - p.z) * p.vz > 0 ? 0.04 : 0;
      const off = Math.hypot(x - f.x, z - f.z) / p.size + toward;
      if (off > most) {
        most = off;
        first = i;
      }
    });
    this.quiet = moving ? 0 : this.quiet + dt;
    const other = this.feet[first ? 0 : 1];
    if (first < 0 || (first === 0 && kicking)) return;
    // (one at a time, unless one's been left right behind)
    if (most > (this.quiet > 0.22 ? SETTLE + 0.02 : STRAYED) && (other.k >= 1 || (other.k > 0.6 && most > 0.3))) {
      const f = this.feet[first];
      f.fx = f.x;
      f.fz = f.z;
      f.k = 0;
      f.T = STEP * clamp(1.15 - most * 0.7, 0.62, 1);
    }
  }

  /** The legs, bent to put the feet where they are */
  private reach(p: Place, dt: number) {
    const { at, legs, feet } = this;
    const yaw = p.yaw + at[J.Turn];
    const [sy, cy] = [Math.sin(yaw), Math.cos(yaw)];
    const [sx, cx] = [Math.sin(at[J.Tip]), Math.cos(at[J.Tip])];
    const [sr, cr] = [Math.sin(at[J.Roll]), Math.cos(at[J.Roll])];
    const L = (p.legs.thigh + p.legs.shin) * 0.95;
    const heel = at[J.Heel];
    /** each ankle, from where the body's stood, turned with it (size 1) */
    const local = (i: number, low: number, out: number[]) => {
      const f = feet[i];
      const X = (f.x - p.x) / p.size;
      const Z = (f.z - p.z) / p.size;
      const Y = ANKLE + f.up / p.size + (i ? BALL * Math.sin(Math.max(0, heel)) : 0);
      // (back round, back up, back over)
      const x1 = X * cy - Z * sy;
      const z1 = X * sy + Z * cy;
      const y2 = Y * cx + z1 * sx;
      out[2] = -Y * sx + z1 * cx;
      out[0] = x1 * cr + y2 * sr;
      // (and the hips let down over them)
      out[1] = -x1 * sr + y2 * cr + low;
      return out;
    };
    // down far enough into the knees for both of them to get there
    const kick = clamp(at[J.Kick], 0, 1);
    let need = 0;
    for (let i = 0; i < 2; i++) {
      if (i === 1 && kick > 0.05) continue;
      const q = local(i, at[J.Low], to);
      const dx = q[0] - (i ? -1 : 1) * p.legs.hx;
      const dz = q[2] - p.legs.hz;
      need = Math.max(need, p.legs.hy - q[1] - Math.sqrt(Math.max(0.05, L * L - dx * dx - dz * dz)));
    }
    this.sink += (Math.min(need, 0.3) - this.sink) * (1 - Math.exp(-dt * 20));
    for (let i = 0; i < 2; i++) {
      const l = legs[i];
      const q = local(i, at[J.Low] + this.sink, to);
      // (a leg comes up to straight, and never gets there with a snap)
      const [ex, ey, ez] = [q[0] - (i ? -1 : 1) * p.legs.hx, q[1] - p.legs.hy, q[2] - p.legs.hz];
      const far = Math.hypot(ex, ey, ez) / (p.legs.thigh + p.legs.shin);
      if (far > SOFT) {
        const k = (SOFT + (STRAIGHT - SOFT) * (1 - Math.exp(-(far - SOFT) / (STRAIGHT - SOFT)))) / far;
        q[0] += ex * (k - 1);
        q[1] += ey * (k - 1);
        q[2] += ez * (k - 1);
      }
      l.rx = l.rz = l.bend = l.end = 0;
      footTo(l, i ? -1 : 1, p.legs, q[0], q[1], q[2], 1, at[J.Tip]);
      // (flat on the ground, or up on the ball of it; the toe trailing as it's lifted)
      l.end = -(l.rx + l.bend + at[J.Tip]) + (i ? heel : 0) + (feet[i].up / p.size) * 5;
      if (i && kick > 0) {
        const k = ease(kick);
        l.rx += (at[J.HipR] - l.rx) * k;
        l.rz += (at[J.SplitR] - l.rz) * k;
        l.bend += (at[J.KneeR] - l.bend) * k;
        l.end += (at[J.AnkR] - l.end) * k;
      }
      const fly = clamp(at[J.Fly], 0, 1);
      if (!i && fly > 0) {
        const k = ease(fly);
        l.rx += (at[J.HipL] - l.rx) * k;
        l.rz += (at[J.SplitL] - l.rz) * k;
        l.bend += (at[J.KneeL] - l.bend) * k;
        l.end += (at[J.AnkL] - l.end) * k;
      }
      l.bend = Math.max(0, l.bend);
    }
  }
}
const to = [0, 0, 0];
