/* pushers — the people who push the buggy up the hills. One for each of the
   five: the first set behind you on the start line, hands on the push bar,
   driving off at the go; the rest waiting by the road at the foot of their
   hills, looking back for you, running before you get there and taking the
   bar as you come by. At the top of a hill its pusher shoves you on and
   lets go, runs a few strides out and stops, bent over. No pusher on the
   bar, no push: the throttle is theirs (trialState asks `pushing`). All of
   it worked out here from the ride and the race, for the scene to draw. */

import type { RideState } from './drive';
import { FINISH, SECTIONS, pointAt, trial } from './trialState';
import { BUGGY, pushBarOf } from './vehicle';

/** As fast as a pusher runs flat out, m/s, and how hard they speed up and slow */
export const RUN_MAX = 10.2;
const RUN_UP = 6.5;
const RUN_DOWN = 5.5;
/** How far behind the bar a pusher's feet are, metres */
export const REACH = 0.56;
/** A pusher waits this far short of their hill (they're running by the time
    they have the bar, at its foot), and this far right of the middle of the road */
export const AHEAD = 6;
const ASIDE = 2.6;
/** Running in ahead of the buggy, they keep this far off its line, metres */
const BESIDE = 0.95;
/** How fast they close on their place behind the bar, over the buggy's own pace, m/s */
const CLOSE = 3.2;
/** Closer to their place behind the bar than this, they have it */
const CATCH = 0.35;
/** Seconds the arms follow the bar out after letting go: the shove */
export const SHOVE = 0.16;

export type PusherState = 'wait' | 'set' | 'chase' | 'push' | 'spent';

export type Pusher = {
  /** which hill, 0 … 4, and its metres along the course */
  hill: number;
  from: number;
  to: number;
  state: PusherState;
  /** seconds in that state */
  t: number;
  x: number;
  z: number;
  /** metres along the course (running up the road, before the buggy's there) */
  d: number;
  facing: number;
  speed: number;
  /** how fast they're turning, rad/s */
  turn: number;
  /** how much of each, 0 … 1: hands on the bar; leant into the push; down in
      the set on the line; bent over, done; arms up at the finish; looking
      back down the road */
  grip: number;
  drive: number;
  set: number;
  spent: number;
  cheer: number;
  look: number;
};

let made: Pusher[] | null = null;

/** The hills' pushers (made on first asking: the course is worked out by then) */
export function pushers(): Pusher[] {
  if (made) return made;
  const hills = SECTIONS.map((s, i) => ({ s, to: i + 1 < SECTIONS.length ? SECTIONS[i + 1].from : FINISH })).filter((h) => h.s.push);
  made = hills.map((h, hill) => ({
    hill,
    from: h.s.from,
    to: hill === hills.length - 1 ? FINISH : h.to,
    state: 'wait' as PusherState,
    t: 0,
    x: 0,
    z: 0,
    d: 0,
    facing: 0,
    speed: 0,
    turn: 0,
    grip: 0,
    drive: 0,
    set: 0,
    spent: 0,
    cheer: 0,
    look: 0,
  }));
  place(made);
  return made;
}

/** Everyone back where a race starts: the first on the line, the rest by the road */
export function resetPushers(r?: RideState) {
  place(pushers(), r);
}

function place(all: Pusher[], r?: RideState) {
  for (const p of all) {
    Object.assign(p, { state: p.hill === 0 ? 'set' : 'wait', t: 0, speed: 0, turn: 0, grip: p.hill === 0 ? 1 : 0, drive: 0, set: p.hill === 0 ? 1 : 0, spent: 0, cheer: 0, look: p.hill === 0 ? 0 : 1 });
    // (a little short of the hill, off to the right of the road)
    p.d = Math.max(0, p.from - AHEAD);
    const c = pointAt(p.d);
    p.x = c.x + Math.cos(c.heading) * ASIDE;
    p.z = c.z - Math.sin(c.heading) * ASIDE;
    p.facing = c.heading;
    // (the first where they'll be set: behind the bar)
    if (p.hill === 0 && r) {
      const at = slotAt(r);
      Object.assign(p, { x: at.x, z: at.z, facing: r.heading });
    }
  }
  view = 0;
}

const BAR = pushBarOf(BUGGY);
const out = { x: 0, y: 0, z: 0 };

/** Where a point of the buggy (`lx` to its left, `ly` up, `lz` forward of
    its middle) is in the world, pitched, banked and turned as Ride.tsx draws it */
export function buggyPoint(r: RideState, lx: number, ly: number, lz: number, into = out) {
  const cz = Math.cos(-r.lean);
  const sz = Math.sin(-r.lean);
  const x1 = lx * cz - ly * sz;
  const y1 = lx * sz + ly * cz;
  const cx = Math.cos(-r.pitch);
  const sx = Math.sin(-r.pitch);
  const y2 = y1 * cx - lz * sx;
  const z2 = y1 * sx + lz * cx;
  const b = r.heading + r.slide + Math.PI + r.skate.spin;
  const cy = Math.cos(b);
  const sy = Math.sin(b);
  into.x = r.x + x1 * cy + z2 * sy;
  into.y = r.y + y2;
  into.z = r.z - x1 * sy + z2 * cy;
  return into;
}

/** Where on the push bar a hand goes: side 1 the left, −1 the right */
export function barAt(r: RideState, side: 1 | -1, into = out) {
  return buggyPoint(r, side * BAR.half * 0.75, BAR.y, BAR.z, into);
}

const slot = { x: 0, y: 0, z: 0 };
/** Where the feet of whoever has the bar are */
export function slotAt(r: RideState, into = slot) {
  buggyPoint(r, 0, BAR.y, BAR.z, into);
  into.x += Math.sin(r.heading) * REACH;
  into.z += Math.cos(r.heading) * REACH;
  return into;
}

/** Whether someone has the bar (and so whether the throttle does anything) */
export function pushing(): boolean {
  return !!made && made.some((p) => p.state === 'push');
}

let view = 0;
/** How much the view should rise to see over whoever's pushing, 0 … 1 */
export const pushView = () => view;

const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const toward = (v: number, to: number, k: number) => v + (to - v) * Math.min(1, k);
const smooth = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** The pushers, this frame: `r` the buggy (after it's moved) */
export function stepPushers(r: RideState, dt: number) {
  const all = pushers();
  const phase = trial.phase;
  if (phase === 'off') return;
  const racing = phase === 'racing';
  const fx = -Math.sin(r.heading);
  const fz = -Math.cos(r.heading);
  const s = slotAt(r);
  let seen = 0;
  for (const p of all) {
    p.t += dt;
    const was = p.facing;
    const over = phase === 'done' || trial.progress >= p.to;
    const dx = s.x - p.x;
    const dz = s.z - p.z;
    const dist = Math.hypot(dx, dz);
    const ahead = dx * fx + dz * fz;

    if (p.state === 'set' && racing) enter(p, 'push');
    // (off when the buggy's as far back as it'll come in the time it takes
    // them to get up to pace: further, coming faster than anyone runs, so
    // it's slowed to their pace as it draws level)
    const pace = Math.min(RUN_MAX * 0.96, Math.max(3, r.speed - 0.8));
    const lead = (Math.max(0, r.speed) * pace) / RUN_UP - (pace * pace) / (2 * RUN_UP) + 0.5 + Math.max(0, r.speed - RUN_MAX * 0.96) ** 2 / 0.9;
    const off = dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
    if (p.state === 'wait' && racing && !over && ahead < 0 && Math.abs(off) < 9 && p.d - trial.progress < 40 && -ahead < lead) enter(p, 'chase');
    // (and whatever line it took by them, once it's on their hill they're after it)
    if (p.state === 'wait' && racing && !over && trial.progress >= p.from - 2) enter(p, 'chase');
    if (p.state === 'push') {
      if (over) enter(p, 'spent');
      // (it's got away from them, or it's in the air)
      else if (r.speed > RUN_MAX + 0.6 || r.airborne) enter(p, 'chase');
      // (or you're backing it up: out of its way)
      else if (trial.brake > 0 && r.speed < -0.3) enter(p, 'chase');
      // and it doesn't roll back down the hill with someone holding it
      else if (r.speed < 0 && trial.brake === 0) r.speed = 0;
    }
    if (p.state === 'chase') {
      if (over) enter(p, 'spent');
      else if (dist < CATCH && p.t > 0.25 && r.speed <= RUN_MAX && r.speed > -0.05 && !r.airborne && trial.progress >= p.from - 4 && !all.some((o) => o !== p && (o.state === 'push' || o.state === 'set'))) enter(p, 'push');
    }

    if (p.state === 'set' || p.state === 'push') {
      p.x = s.x;
      p.z = s.z;
      p.facing = r.heading;
      p.speed = p.state === 'set' ? 0 : Math.max(0, r.speed);
      // (along the course from here, should they let go)
      p.d = trial.progress;
    } else if (p.state === 'chase') {
      // (someone still has the bar: beside them, until they let go)
      const taken = all.some((o) => o !== p && (o.state === 'push' || o.state === 'set')) || trial.progress < p.from - 4;
      if (ahead > -0.2) {
        // their place is level or ahead: along with the buggy and in to it
        // (or to beside it), as fast as they can run
        const side = taken ? BESIDE * Math.sign(-off || 1) : 0;
        const tx = dx + Math.cos(r.heading) * side;
        const tz = dz - Math.sin(r.heading) * side;
        const far = Math.hypot(tx, tz);
        const close = Math.min(far, CLOSE * dt * Math.min(1, 0.35 + far));
        let vx = fx * r.speed + (far > 1e-6 ? (tx / far) * close : 0) / dt;
        let vz = fz * r.speed + (far > 1e-6 ? (tz / far) * close : 0) / dt;
        // (no faster than they can run, nor picking up faster than they can)
        const top = Math.min(RUN_MAX, p.speed + RUN_UP * 1.6 * dt);
        const v = Math.hypot(vx, vz);
        if (v > top) {
          vx *= top / v;
          vz *= top / v;
        }
        p.speed = Math.min(v, top);
        p.x += vx * dt;
        p.z += vz * dt;
        p.d += p.speed * dt;
        p.facing += Math.max(-4.5 * dt, Math.min(4.5 * dt, wrap(r.heading - p.facing)));
      } else {
        // it's still coming: on up the road getting up to pace, and in
        // toward its line, to be running a stride off its tail as it comes by
        const dir = pointAt(p.d).heading - Math.max(-0.3, Math.min(0.3, (off - BESIDE * Math.sign(off || -1)) * 0.3));
        // (never so fast it can't catch them up)
        const want = Math.max(2, Math.min(pace, r.speed - 0.8 - Math.max(0, -ahead - 1) * 0.6));
        p.speed += Math.max(-RUN_DOWN * dt, Math.min(RUN_UP * dt, want - p.speed));
        p.facing += Math.max(-4.5 * dt, Math.min(4.5 * dt, wrap(dir - p.facing)));
        p.x -= Math.sin(p.facing) * p.speed * dt;
        p.z -= Math.cos(p.facing) * p.speed * dt;
        p.d += p.speed * dt;
      }
    } else if (p.state === 'spent') {
      p.speed = Math.max(0, p.speed - RUN_DOWN * dt);
      // (off to the left, out of the way of whoever has it next)
      if (p.t > SHOVE && p.t < 0.75) p.facing += 0.75 * dt;
      p.x -= Math.sin(p.facing) * p.speed * dt;
      p.z -= Math.cos(p.facing) * p.speed * dt;
    }
    p.turn = dt > 0 ? wrap(p.facing - was) / dt : 0;

    /* how they hold themselves */
    const st = p.state;
    const stopped = st === 'spent' && p.speed < 0.6;
    // (the harder the less it's moving and the steeper the hill)
    const effort = trial.throttle > 0 ? Math.max(0.7, Math.min(1, (9.4 - r.speed) / 4 + Math.sin(r.pitch) * 5)) : 0.3;
    const grip = st === 'set' || st === 'push' ? 1 : st === 'chase' ? 0.85 * smooth(1.5, 0.45, dist) * (ahead > -0.2 ? 1 : 0) : st === 'spent' && p.t < SHOVE ? 1 : 0;
    p.grip = toward(p.grip, grip, dt * (grip > p.grip ? 16 : 9));
    p.drive = toward(p.drive, st === 'push' ? effort : st === 'set' ? 1 : st === 'chase' ? 0.2 : 0, dt * 7);
    p.set = toward(p.set, st === 'set' ? 1 : 0, dt * 9);
    const cheering = phase === 'done' && p.hill === all.length - 1 && stopped;
    p.cheer = toward(p.cheer, cheering ? 1 : 0, dt * 6);
    p.spent = toward(p.spent, stopped && !cheering ? 1 : 0, dt * 3);
    p.look = toward(p.look, st === 'wait' ? 1 : st === 'chase' && ahead <= -0.2 ? 0.55 : 0, dt * 6);
    if (st === 'set' || st === 'push' || (st === 'chase' && dist < 4)) seen = 1;
  }
  view = toward(view, seen, dt * 2.5);
}

function enter(p: Pusher, state: PusherState) {
  p.state = state;
  p.t = 0;
}
