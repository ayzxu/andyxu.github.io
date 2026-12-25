/* craft — what you ride on the water: a jet ski, a hydrofoil board, a
   surfboard and a canoe. Each is a hull that floats: the water under its bow,
   its stern and its sides holds it up by as much as they're in it, so it
   rides over a swell nose first, slaps down off a wave, and leaves the water
   altogether if it's thrown hard enough. What drives it is its own: a jet out
   of the stern, a motor on a wing under the water, a paddle a stroke at a
   time, or nothing but the wave.

   The hull is a ride like any other (drive.ts's RideState: the camera, the
   sounds and getting on and off all go by that); this is how it moves instead
   of on wheels. It pushes the water about as it goes (ripples.ts), and what
   it throws up comes from splash.ts. The rules are here; how it looks, and
   whoever's on it, is craftRig.ts. */

import type { RideState } from './drive';
import type { Spec } from './vehicle';
import { sfx } from './sfx';
import { splash, spray } from './splash';
import { breakersAt, flowAt, surfaceAt, water, waterAt } from './water';
import { clearOfBuildings, groundAt } from './world';

export type WaterBody = 'jetski' | 'foil' | 'surf' | 'canoe';
export const WATER_LABEL_OF: Record<WaterBody, string> = { jetski: 'Jet ski', foil: 'Hydrofoil', surf: 'Surfboard', canoe: 'Canoe' };
export const WATER_BODIES = Object.keys(WATER_LABEL_OF) as WaterBody[];
export const isCraft = (body: string): body is WaterBody => Object.prototype.hasOwnProperty.call(WATER_LABEL_OF, body);
export const nextCraft = (body: WaterBody): WaterBody => WATER_BODIES[(WATER_BODIES.indexOf(body) + 1) % WATER_BODIES.length];

/** A hull: its length and width (m), how deep it sits, and how fast it goes flat out (m/s) */
type Hull = { long: number; wide: number; draft: number; top: number };
export const HULLS: Record<WaterBody, Hull> = {
  jetski: { long: 3.2, wide: 1.15, draft: 0.26, top: 27 },
  foil: { long: 1.7, wide: 0.72, draft: 0.12, top: 14.5 },
  surf: { long: 2.1, wide: 0.54, draft: 0.09, top: 13 },
  canoe: { long: 4.9, wide: 0.9, draft: 0.15, top: 4.2 },
};
/** How high a foil flies: its board over the water (m), and the longest its mast is */
export const FLIES = 0.6;
const MAST = 0.95;

export type Craft = {
  /** over the water, m/s */
  vx: number;
  vz: number;
  /** how fast it's pitching and rolling (rad/s) */
  vp: number;
  vr: number;
  /** how much of the hull's in the water, 0 … 1, and seconds since any was */
  wet: number;
  air: number;
  /** the water under it, last step */
  was: number;
  /** a foil: how far up on it you are, 0 … 1 */
  up: number;
  /** a paddle: round its stroke (whole ones), which side it's on (1 left), and how hard you're at it */
  stroke: number;
  side: 1 | -1;
  effort: number;
  /** a surfboard: lying on it … stood up on it, 0 … 1, and seconds of not being carried along */
  stand: number;
  lost: number;
  /** the throttle, eased, for the sound and the spray */
  power: number;
  /** the hop button as it was, and seconds till it'll hop again */
  held: boolean;
  rest: number;
  /** how steep the wave is under a surfer, down the way they're going, and how near they are to white water */
  face: number;
  foam: number;
};

export const initialCraft = (): Craft => ({ vx: 0, vz: 0, vp: 0, vr: 0, wet: 1, air: 0, was: NaN, up: 0, stroke: 0, side: 1, effort: 0, stand: 0, lost: 0, power: 0, held: true, rest: 0, face: 0, foam: 0 });

/** What you ask of it */
export type CraftInput = { throttle: number; brake: number; steer: number; hard: boolean; hop: boolean };
export const IDLE: CraftInput = { throttle: 0, brake: 0, steer: 0, hard: false, hop: false };

const G = 9.8;
const TICK = 1 / 90;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** One frame of it, as it's asked; or, with nobody on it (null), floating there */
export function stepCraft(r: RideState, spec: Spec, input: CraftInput | null, dt: number) {
  const body = spec.body as WaterBody;
  const c = (r.craft ??= initialCraft());
  // (the world held still: so's this)
  if (!(dt > 0)) return;
  const hull = HULLS[body];
  const q = input ?? IDLE;
  r.bump = Math.max(0, r.bump - dt * 2.6);
  r.steer += (q.steer - r.steer) * Math.min(1, dt * (body === 'canoe' ? 5 : 7.5));
  c.power += (q.throttle - c.power) * Math.min(1, dt * 5);
  const hop = q.hop && !c.held;
  c.held = q.hop;
  c.rest = Math.max(0, c.rest - dt);
  // (hull speed's kept in the water's own frame of things: put in from outside, it's taken up here)
  const n = Math.max(1, Math.ceil(dt / TICK));
  const h = dt / n;
  for (let i = 0; i < n; i++) tick(r, c, body, hull, q, hop && i === 0, h, !!input);
  marks(r, c, body, hull, q, dt, !!input);
  r.airborne = c.wet <= 0 && c.air > 0.05;
  r.braking = q.brake > 0;
  r.rolled += r.speed * dt;
  r.drift = r.boost = r.tier = 0;
  r.slide = 0;
}

function tick(r: RideState, c: Craft, body: WaterBody, hull: Hull, q: CraftInput, hop: boolean, dt: number, manned: boolean) {
  const [fx, fz] = [-Math.sin(r.heading), -Math.cos(r.heading)];
  const [lx, lz] = [fz, -fx];
  const here = waterAt(r.x, r.z);
  const [a, b] = [hull.long * 0.4, hull.wide * 0.45];
  if (!here) {
    // (nothing under it to float in: it lies there)
    r.y = Math.max(r.y - 6 * dt, groundAt(r.x, r.z) + 0.2);
    [c.vx, c.vz, r.vy, r.speed] = [c.vx * 0.9, c.vz * 0.9, 0, 0];
    return;
  }
  const at = (f: number, l: number) => surfaceAt(r.x + fx * f + lx * l, r.z + fz * f + lz * l) ?? r.y - 0.4;
  const [bow, stern, port, star] = [at(a, 0), at(-a, 0), at(0, b), at(0, -b)];
  const mean = (bow + stern + port + star) / 4;
  const rises = Number.isFinite(c.was) ? clamp((mean - c.was) / dt, -6, 6) : 0;
  c.was = mean;
  let vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * lx + c.vz * lz;
  const [wx, wz] = flowAt(r.x, r.z);

  /* held up by the water */
  const { draft } = hull;
  // (a hull skims as it goes faster: less of it's in)
  const skims = body === 'canoe' ? 0 : 0.55 * smooth(3, 13, Math.abs(vf));
  const lies = (y: number, water: number) => clamp((water - y + draft * (1 - skims)) / draft, 0, 3.2);
  const [sp, sl] = [Math.sin(r.pitch), Math.sin(r.lean)];
  const f = [lies(r.y + a * sp, bow), lies(r.y - a * sp, stern), lies(r.y - b * sl, port), lies(r.y + b * sl, star)];
  const wet = clamp((f[0] + f[1] + f[2] + f[3]) / 4, 0, 1);
  const was = c.wet;
  const flying = body === 'foil' && c.up > 0.02;
  // up on the foil it's the wing that holds you, as long as it's in the water
  const wing = flying && r.y < mean + MAST ? c.up : 0;
  c.wet = Math.max(wet, wing);
  let ay = -G + ((f[0] + f[1]) * 0.3 + (f[2] + f[3]) * 0.2) * G * (1 - wing * 0.8);
  ay -= (r.vy - rises) * wet * (body === 'surf' ? 9 : 5.5);
  if (wing > 0) ay += wing * (G + (mean + FLIES * c.up + 0.02 - r.y) * 34 - (r.vy - rises * 0.4) * 9.5) * (r.vy > 3 && c.rest > 0.5 ? 0.05 : 1);
  const falling = r.vy;
  r.vy = clamp(r.vy + ay * dt, -24, 16);
  r.y += r.vy * dt;
  // (a board this light is never under for long, whatever comes up beneath it)
  if (body === 'surf' && r.y < mean - 0.04) {
    r.y = mean - 0.04;
    r.vy = Math.max(r.vy, rises);
  }
  if (here && r.y < here.bed + 0.06) {
    r.y = here.bed + 0.06;
    r.vy = Math.max(0, r.vy);
  }
  if (c.wet > 0) {
    if (c.air > 0.25 && falling < -1.6 && was <= 0) {
      // down again, with a slap
      splash(r.x + fx * 0.3, mean, r.z + fz * 0.3, Math.min(11, -falling * 1.05), hull.long * 0.4, c.vx, c.vz);
      sfx('rideLand', r.x, r.y, r.z, Math.min(1, -falling / 9));
      r.bump = Math.min(1, 0.25 - falling * 0.06);
      vf *= 0.94;
    }
    c.air = 0;
  } else c.air += dt;

  /* tipped by it, and by how it's ridden */
  const inertia = (hull.long * 0.27) ** 2;
  let tp = (((f[0] - f[1]) * a * 0.3 * G) / inertia) * (1 - wing);
  let tr = ((-(f[2] - f[3]) * b * 0.2 * G) / (hull.wide * 0.34) ** 2) * (1 - wing);
  const speed = Math.abs(vf);
  const leans = { jetski: 0.62 * smooth(1, 9, speed), foil: 0.24 + 0.34 * c.up, surf: 0.12 + 0.62 * c.stand, canoe: 0.07 }[body];
  const wants = r.steer * leans;
  const grip = Math.max(0.12, c.wet);
  tr += (wants - r.lean) * (body === 'canoe' ? 22 : 62) * grip;
  const trim =
    body === 'jetski' ? 0.13 * c.power * (1 - smooth(7, 17, speed)) + 0.035 : body === 'foil' ? 0.05 * c.power * (1 - c.up) - (r.vy - rises) * 0.02 : body === 'surf' ? 0.05 * (1 - c.stand) + (q.brake ? 0.1 : 0) - (q.throttle ? 0.03 : 0) : 0;
  tp += (trim - r.pitch) * (wing > 0 ? 40 : 11) * grip;
  // (in the air it's yours to bring the nose down, or up)
  if (c.wet <= 0 && manned) tp += (q.brake - q.throttle * 0.5) * 3.2 - r.pitch * 2.2;
  c.vp += (tp - c.vp * (4.2 * grip + 0.6 + 5 * wing)) * dt;
  c.vr += (tr - c.vr * (8 * grip + 0.6)) * dt;
  r.pitch = clamp(r.pitch + c.vp * dt, -0.95, 0.95);
  r.lean = clamp(r.lean + c.vr * dt, -1.05, 1.05);

  /* driven */
  const slopeF = (bow - stern) / (2 * a);
  const slopeL = (port - star) / (2 * b);
  let push = 0;
  let turns = 0;
  /** how fast it stops going sideways */
  let keel = 2;
  if (body === 'jetski') {
    // a jet of water out of the stern: no jet, no steering either
    const jet = f[1] > 0.05 ? 1 : 0;
    push = jet * (c.power * (q.hard ? 14.5 : 11.2) - q.brake * (vf > 0.4 ? 9 : 4.2));
    push -= (wet > 0 ? Math.max(0.75, wet) : 0) * (vf * 0.12 + Math.sign(vf) * vf * vf * (q.hard ? 0.0165 : 0.0135));
    turns = r.steer * jet * smooth(0.2, 5, speed) * (0.5 + 0.85 * Math.max(c.power, 0.35 * smooth(6, 14, speed))) * (2.05 - 0.038 * speed) * Math.sign(vf || 1);
    keel = 1.7 + 0.6 * (1 - smooth(8, 24, speed));
    if (hop && jet && c.rest <= 0) {
      r.vy += 4.5 + speed * 0.06;
      c.vp += 1.5;
      c.rest = 0.9;
      sfx('hop', r.x, r.y, r.z);
    }
  } else if (body === 'foil') {
    // the wing starts to lift as it gets going, and lets you down as it slows
    const lifts = smooth(3.6, 6.4, vf) * (r.y > mean + MAST ? 0 : 1);
    c.up += (lifts - c.up) * Math.min(1, dt * (lifts > c.up ? 1.6 : 2.6));
    const inWater = r.y < mean + MAST ? 1 : 0;
    push = inWater * (c.power * (q.hard ? 6.6 : 4.9) - q.brake * 3.2);
    push -= vf * (0.06 + 0.42 * (1 - c.up) * wet) + Math.sign(vf) * vf * vf * 0.0235 * inWater;
    turns = inWater * r.steer * (c.up > 0.3 ? (G * Math.tan(0.62)) / Math.max(4.4, speed) : 1.5 * smooth(0.2, 2, speed)) * 1.25;
    keel = 3.4;
    if (hop && inWater && c.rest <= 0) {
      // pumped off the wing: up out of the water, on a wave's lip or on the flat
      r.vy += c.up > 0.4 ? 5.2 : 2;
      c.rest = 1.1;
      sfx('hop', r.x, r.y, r.z);
    }
  } else if (body === 'surf') {
    const wave = breakersAt(r.x, r.z);
    const e = 0.45;
    const rise = (surfaceAt(r.x + fx * e, r.z + fz * e) ?? mean) - (surfaceAt(r.x - fx * e, r.z - fz * e) ?? mean);
    c.face = -rise / (2 * e);
    c.foam = wave ? wave.broken * smooth(0.5, 1, wave.height) * Math.exp(-(((wave.ahead - 0.8) / 2.6) ** 2)) : 0;
    const down = c.stand;
    // lying on it you paddle; stood on it, only the wave takes you: down its face, and along it
    push = (1 - down) * q.throttle * (q.hard ? 3.6 : 2.6) * wet - q.brake * (1 - down) * 1.6;
    push -= rise / (2 * e) * G * 1.22 * wet;
    push -= wet * (vf * (down > 0.5 || vf > 4 ? 0.13 : 0.95) + Math.sign(vf) * vf * vf * (0.011 + 0.03 * q.brake * down));
    // (pumping down the line finds you a little more)
    push += down * q.throttle * 0.95 * smooth(0.03, 0.12, c.face + 0.05) * wet;
    turns = r.steer * wet * (0.9 + 2.1 * down * smooth(1.5, 5, speed));
    keel = 1.4 + 5 * down;
    if (manned) {
      const carried = vf > 3.9 && c.face > 0.05;
      if (c.stand < 0.5 && ((hop && vf > 2.2) || (carried && vf > 4.9))) {
        if (c.stand < 0.05) sfx('hop', r.x, r.y, r.z);
        c.lost = -0.6;
        c.stand = Math.max(c.stand, 0.02);
      }
      c.lost = c.stand > 0 && vf < 2.5 && c.wet > 0 ? c.lost + dt : Math.min(c.lost, 0);
      const to = c.stand > 0 && c.lost < 0.9 ? 1 : 0;
      c.stand = clamp(c.stand + (to ? dt * 3.4 : -dt * 1.8), 0, 1);
      if (c.stand >= 0.98 && hop && c.rest <= 0 && c.wet > 0) {
        r.vy += 2.6 + Math.max(0, r.vy) * 0.5;
        c.rest = 0.7;
      }
      // the lip comes down on you side on, or you stop in front of it: over you go
      if (wave && c.stand > 0.6 && c.foam > 0.62 && wave.height > 0.85) {
        const straight = Math.abs(fx * 0.9948 - fz * 0.102);
        if (straight < 0.5 || vf < 2.6) wipe(r, c, 5);
      }
      if (c.stand > 0.6 && c.air > 0.05 && Math.abs(r.lean) > 0.95) wipe(r, c, 5);
    } else c.stand = Math.max(0, c.stand - dt * 3);
  } else {
    // a stroke at a time, on whichever side turns you the way you want
    const back = q.brake > 0 && q.throttle <= 0;
    const at = q.throttle || q.brake || Math.abs(q.steer) > 0.15;
    c.effort += ((at ? 1 : 0) - c.effort) * Math.min(1, dt * 5);
    const before = c.stroke;
    if (at) c.stroke += dt * (q.hard ? 1.25 : 0.88);
    else if (c.stroke % 1 > 0.02) c.stroke = Math.min(Math.ceil(c.stroke), c.stroke + dt * 1.2);
    if (Math.floor(c.stroke) !== Math.floor(before)) {
      const n = Math.floor(c.stroke);
      // (two or three a side, unless it's to turn her)
      c.side = Math.abs(q.steer) > 0.2 ? (q.steer > 0 !== back ? -1 : 1) : n % 3 === 0 ? (-c.side as 1 | -1) : c.side;
    }
    const u = c.stroke % 1;
    const pull = u > 0.12 && u < 0.58 ? Math.sin(((u - 0.12) / 0.46) * Math.PI) : 0;
    push = pull * (back ? -2.6 : q.throttle ? (q.hard ? 7.2 : 5.4) : 1.2) * wet;
    push -= wet * (vf * 0.42 + Math.sign(vf) * vf * vf * 0.085);
    turns = r.yawRate + (pull * (-c.side * (back ? -1 : 1) * (0.55 + 1.15 * Math.abs(q.steer))) * 2.1 - r.yawRate * 1.5 + r.steer * 0.5 * (at ? 1 : 0)) * dt * 1;
    keel = 1.5;
  }
  // on the slope of a wave everything slides, a little or a lot
  const slides = { jetski: 0.35, foil: 0.25 * (1 - c.up), surf: 0, canoe: 0.5 }[body];
  vf += (push - slopeF * G * slides * wet) * dt;
  vl -= slopeL * G * slides * wet * dt;
  vl *= Math.exp(-keel * c.wet * dt);
  r.yawRate = body === 'canoe' ? turns : r.yawRate + (turns - r.yawRate) * Math.min(1, dt * (c.wet > 0 ? 7 : 0.4));
  r.heading += r.yawRate * dt;
  const [gx, gz] = [-Math.sin(r.heading), -Math.cos(r.heading)];
  // (turned, it goes on the way it was going till the hull bites)
  c.vx = vf * fx + vl * lx;
  c.vz = vf * fz + vl * lz;
  const bite = Math.min(1, dt * (body === 'surf' ? 3 + 5 * c.stand : body === 'foil' ? 5 : body === 'jetski' ? 2.7 : 1.7) * c.wet);
  const v = Math.hypot(c.vx, c.vz) * Math.sign(vf || 1);
  c.vx += (gx * v - c.vx) * bite;
  c.vz += (gz * v - c.vz) * bite;
  // and the water going somewhere takes it along
  const drift = Math.min(1, dt * 1.1 * wet) * (body === 'surf' && c.stand > 0.5 ? 0.35 : 1);
  if (wx || wz) {
    c.vx += (wx - c.vx * 0.12) * drift;
    c.vz += (wz - c.vz * 0.12) * drift;
  }

  /* and what's in the way: a bank, a pier, a hull's own depth of water */
  const go = (x: number, z: number) => {
    const w = waterAt(x, z);
    if (!w || (surfaceAt(x, z) ?? w.level) - w.bed < draft * 0.8) return false;
    return clearOfBuildings(x + gx * hull.long * 0.32, z + gz * hull.long * 0.32, hull.wide * 0.5, r.y + 0.15) && clearOfBuildings(x, z, hull.wide * 0.5, r.y + 0.15);
  };
  const [nx, nz] = [r.x + c.vx * dt, r.z + c.vz * dt];
  if (go(nx, nz)) [r.x, r.z] = [nx, nz];
  else {
    const hit = Math.hypot(c.vx, c.vz);
    // (along it, if it can)
    if (go(nx, r.z)) [r.x, c.vz] = [nx, -c.vz * 0.25];
    else if (go(r.x, nz)) [r.z, c.vx] = [nz, -c.vx * 0.25];
    else [c.vx, c.vz] = [-c.vx * 0.3, -c.vz * 0.3];
    if (hit > 2.5 && r.bump < 0.4) {
      sfx('crash', r.x, r.y, r.z, Math.min(1, hit / 16));
      r.bump = Math.min(1, hit / 12);
    }
    if (hit > 13 && manned) wipe(r, c, hit);
  }
  r.speed = c.vx * gx + c.vz * gz;
}

/** Off you come */
function wipe(r: RideState, c: Craft, speed: number) {
  if (r.thrown) return;
  const v = Math.hypot(c.vx, c.vz) || 1;
  r.thrown = -Math.max(4, Math.min(speed, 12));
  [r.thrownX, r.thrownZ] = [c.vx / v, c.vz / v];
  [c.vx, c.vz] = [c.vx * 0.5, c.vz * 0.5];
  c.stand = 0;
}

/** What it does to the water, and throws up */
function marks(r: RideState, c: Craft, body: WaterBody, hull: Hull, q: CraftInput, dt: number, manned: boolean) {
  const top = surfaceAt(r.x, r.z);
  if (top === null) return;
  const [fx, fz] = [-Math.sin(r.heading), -Math.cos(r.heading)];
  const [lx, lz] = [fz, -fx];
  const v = Math.abs(r.speed);
  const rip = water.ripples;
  if (body === 'foil' && c.up > 0.35) {
    // nothing but the mast through the surface
    if (c.wet > 0) {
      water.floats.push({ x: r.x, z: r.z, ux: fx, uz: fz, long: 0.4, wide: 0.16, deep: 0.13 });
      spray(r.x - fx * 0.15, top + 0.02, r.z - fz * 0.15, -fx * v * 0.18, 0.5 + v * 0.13, -fz * v * 0.18, dt * v * 2.2, 0.05, 0.11);
      rip?.froth(r.x - fx * 0.3, r.z - fz * 0.3, 0.3, dt * v * 0.16);
    }
    return;
  }
  if (c.wet <= 0) return;
  water.floats.push({ x: r.x, z: r.z, ux: fx, uz: fz, long: hull.long * 0.46, wide: hull.wide * 0.46, deep: Math.min(0.42, hull.draft * (0.9 + 0.05 * v)) });
  if (body === 'jetski') {
    const [sx, sz] = [r.x - fx * 1.65, r.z - fz * 1.65];
    if (v > 3) for (let b = 0, step = Math.max(1, Math.ceil((v * dt) / 0.45)); b < step; b++) rip?.froth(sx - fx * (b / step) * v * dt, sz - fz * (b / step) * v * dt, 0.55, 0.42 * smooth(3, 14, v));
    // the jet itself, then the rooster's tail as it gets going; and off the bow, each side, the outside of a turn the most
    if (manned && c.power > 0.08) {
      spray(sx, top + 0.1, sz, -fx * (2 + v * 0.12), 1.2 + c.power * 1.8 + v * 0.12, -fz * (2 + v * 0.12), dt * 60 * c.power * (0.25 + 0.75 * smooth(2, 12, v)), 0.16, 0.26);
      // (laid all the way back to where it was the step before, or at speed it'd be a row of dots)
      for (let b = 0, step = Math.max(1, Math.ceil((v * dt) / 0.45)); b < step; b++) {
        const back = (b / step) * v * dt;
        rip?.froth(sx - fx * back, sz - fz * back, 0.62, 0.05 + 0.8 * c.power * smooth(0.5, 9, v));
        rip?.poke(sx - fx * back, sz - fz * back, 0.7, (0.05 * c.power * dt * 60) / step, 0);
      }
    }
    if (v > 3) {
      for (const s of [1, -1]) {
        rip?.froth(r.x - fx * 0.6 + lx * s * 0.75, r.z - fz * 0.6 + lz * s * 0.75, 0.42, 0.3 * smooth(4, 13, v));
        const much = dt * v * 2.3 * smooth(3, 12, v) * (1 + 1.9 * Math.max(0, -s * r.steer));
        const f = 0.55 - 0.5 * smooth(6, 20, v);
        spray(r.x + fx * f + lx * s * 0.5, top + 0.05, r.z + fz * f + lz * s * 0.5, c.vx * 0.42 + lx * s * (1.4 + v * 0.17), 0.8 + v * 0.115, c.vz * 0.42 + lz * s * (1.4 + v * 0.17), much, 0.12, 0.2);
      }
    }
  } else if (body === 'surf') {
    if (c.stand > 0.5 && v > 3) {
      // off the inside rail and the tail, more the harder it's turned
      const s = Math.sign(r.steer) || 1;
      const carve = Math.abs(r.steer) * smooth(3, 8, v);
      spray(r.x - fx * 0.8 - lx * s * 0.1, top + 0.04, r.z - fz * 0.8 - lz * s * 0.1, -fx * v * 0.1 - lx * s * (1 + 3.4 * carve), 0.8 + 3.2 * carve + v * 0.06, -fz * v * 0.1 - lz * s * (1 + 3.4 * carve), dt * v * (1.1 + 6 * carve), 0.1, 0.16 + 0.1 * carve);
      rip?.froth(r.x - fx * 0.9, r.z - fz * 0.9, 0.35, dt * v * 0.3);
    } else if (manned && q.throttle > 0.1) {
      c.stroke += dt * (q.hard ? 1.35 : 0.95);
      const u = (c.stroke * 2) % 1;
      if (u < dt * 3) {
        const s = Math.floor(c.stroke * 2) % 2 ? 1 : -1;
        const [hx, hz] = [r.x + fx * 0.85 + lx * s * 0.42, r.z + fz * 0.85 + lz * s * 0.42];
        spray(hx, top + 0.03, hz, 0, 0.8, 0, 0.7, 0.08, 0.13);
        rip?.poke(hx, hz, 0.35, 0.05, 0.15);
        sfx('stroke', hx, top, hz, 0.35);
      }
    }
  } else if (body === 'canoe') {
    const u = c.stroke % 1;
    if (manned && c.effort > 0.3 && u > 0.12 && u < 0.58) {
      const t = (u - 0.12) / 0.46;
      const [px, pz] = [r.x + fx * (0.35 - 1.25 * t) + lx * c.side * 0.72, r.z + fz * (0.35 - 1.25 * t) + lz * c.side * 0.72];
      if (t < dt * 5) {
        sfx('stroke', px, top, pz, 0.5);
        spray(px, top + 0.03, pz, 0, 0.7, 0, 0.8, 0.07, 0.12);
      }
      rip?.poke(px, pz, 0.4, 0.012 * Math.min(1, dt * 60), dt * 1.4);
    }
    if (v > 1.5) rip?.froth(r.x + fx * 2.2, r.z + fz * 2.2, 0.3, dt * v * 0.16);
  } else {
    // a foil board still down on its belly
    if (v > 2) spray(r.x - fx * 0.7, top + 0.04, r.z - fz * 0.7, -fx * v * 0.15, 0.6 + v * 0.16, -fz * v * 0.15, dt * v * 2, 0.22, 0.16);
    rip?.froth(r.x - fx * 0.8, r.z - fz * 0.8, 0.4, dt * v * 0.3);
  }
}
