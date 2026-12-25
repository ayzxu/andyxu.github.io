/* swim — you, in the water and out of your depth: treading it, breaststroke,
   front crawl flat out, and under it, any way you look. You float at the
   height the water is where you are (water.ts), go up and over the swell,
   and the white water of a wave rolls you over and takes you in with it.
   Up a bank you wade out; at a wall, a dock or a pier you haul yourself up.

   `stepSwim` is the scene's (CampusScene.tsx, while `s.swim`), `poseSwim` the
   body's. In the shallows you're still on your feet: `wade`. */

import * as THREE from 'three';
import type { PlayerState, Rig } from './runner';
import { sfx } from './sfx';
import { splash, spray } from './splash';
import { breakersAt, flowAt, surfaceAt, water, waterAt } from './water';
import { clearOfBuildings, standAt } from './world';

export type Swim = {
  /** seconds since you went in, and round the stroke (whole cycles) */
  t: number;
  phase: number;
  /** how far you're laid out in the water, how much of that's the crawl, and under it (0 … 1 each, eased) */
  flat: number;
  crawl: number;
  below: number;
  /** under the surface, or trying to be */
  under: boolean;
  /** climbing (+) or diving (−) as you go, radians; and rolled over into a turn */
  pitch: number;
  roll: number;
  /** the breath in you, 1 a full one */
  breath: number;
  /** hauling yourself out */
  climb: { t: number; T: number; from: [number, number, number]; to: [number, number, number] } | null;
  /** seconds you've been pushing at a wall, and of being rolled over by a wave still to go */
  push: number;
  rolled: number;
};

/** What's asked of it: which way (over the ground, the longest 1), flat out, up and down */
export type SwimInput = { x: number; z: number; along: number; pitch: number; hard: boolean; up: boolean; down: boolean };

/** how far below the surface your feet are, treading water (m) */
export const AFLOAT = 1.4;
/** any deeper than this and you swim; any shallower, you stand */
const SWIMS = 1.42;
const STANDS = 1.24;
/** m/s: breaststroke, the crawl, and under water */
export const STROKE = 3.1;
export const CRAWL = 5.4;
const UNDER = 3.6;
/** seconds a breath lasts */
export const BREATH = 48;
/** how high a wall you can get up out of the water (m) */
const REACH = 6;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Whether you're in over your head (or falling into where you will be) */
export function outOfDepth(s: Pick<PlayerState, 'x' | 'z' | 'y'>): boolean {
  const w = waterAt(s.x, s.z);
  if (!w || w.level - w.bed < SWIMS) return false;
  const top = surfaceAt(s.x, s.z)!;
  return top - w.bed > SWIMS && s.y < top - 1.1;
}

/** In you go */
export function startSwim(s: PlayerState): Swim {
  const top = surfaceAt(s.x, s.z) ?? s.y;
  const fast = Math.max(-s.vy, 0) + Math.hypot(s.vx, s.vz) * 0.25;
  if (fast > 1.2) splash(s.x, top, s.z, fast, 0.75 + Math.min(0.7, fast * 0.03), s.vx, s.vz);
  s.swim = { t: 0, phase: 0, flat: 0, crawl: 0, below: 0, under: s.vy < -5.5, pitch: 0, roll: 0, breath: 1, climb: null, push: 0, rolled: 0 };
  // (the water stops you, more or less at once: from a height you go down a way first)
  s.vy = Math.max(-9, s.vy * 0.5);
  s.vx *= 0.45;
  s.vz *= 0.45;
  s.airborne = false;
  s.onDeck = false;
  return s.swim;
}

/** Somewhere to climb out onto in front of a place: the top of a wall or a dock no higher than you can get */
function ledge(x: number, z: number, top: number, ux: number, uz: number): [number, number, number] | null {
  for (const d of [0.7, 1.1, 1.6, 2.2]) {
    const [px, pz] = [x + ux * d, z + uz * d];
    const f = standAt(px, pz, top + REACH);
    if (f.y > top - 0.3 && f.y < top + REACH && clearOfBuildings(px, pz, 0.34, f.y)) {
      // (and it's not only a rail's width: there's room to stand a step further on)
      const on = standAt(px + ux * 0.5, pz + uz * 0.5, f.y + 0.6);
      if (Math.abs(on.y - f.y) < 0.8) return [px + ux * 0.25, on.y, pz + uz * 0.25];
    }
  }
  return null;
}

/** One frame of it. False once you're out: on your feet, or up on the bank */
export function stepSwim(s: PlayerState, q: SwimInput, dt: number): boolean {
  const w = s.swim!;
  if (!(dt > 0)) return true;
  w.t += dt;
  if (w.climb) {
    const c = w.climb;
    c.t += dt;
    const k = Math.min(1, c.t / c.T);
    // up the face of it, and then over
    const [up, over] = [ease(Math.min(1, k / 0.72)), ease(clamp((k - 0.55) / 0.45, 0, 1))];
    s.x = mix(c.from[0], c.to[0], over);
    s.z = mix(c.from[2], c.to[2], over);
    s.y = mix(c.from[1], c.to[1], up);
    s.vx = s.vz = s.vy = 0;
    s.speed = 0;
    if (k < 0.75 && Math.random() < dt * 26) spray(s.x, s.y + 0.7, s.z, 0, -0.6, 0, 0.3, 0.2, 0.1);
    if (k < 1) return true;
    s.swim = null;
    return false;
  }
  const here = waterAt(s.x, s.z);
  const top = surfaceAt(s.x, s.z);
  if (!here || top === null) {
    s.swim = null;
    return false;
  }
  if (top - here.bed < STANDS && !w.under && w.rolled <= 0) {
    // your feet find the bottom
    s.y = here.bed;
    s.vy = 0;
    s.swim = null;
    return false;
  }

  // a wave breaking on you rolls you over, unless you've gone under it
  const wave = breakersAt(s.x, s.z);
  if (wave && w.rolled <= 0 && w.t > 0.8 && wave.broken > 0.35 && wave.height > 0.75 && Math.abs(wave.ahead - 0.5) < 1.7 && s.y > top - 2.3) {
    w.rolled = 1.15;
    w.under = true;
    splash(s.x, top, s.z, 6, 1.1);
  }
  const held = w.rolled > 0;
  if (held) w.rolled -= dt;

  // which way, and how fast
  const asked = held ? 0 : Math.min(1, Math.hypot(q.x, q.z));
  if (q.down && !held) w.under = true;
  const under = w.under;
  const most = under ? UNDER * (q.hard ? 1.35 : 1) : q.hard ? CRAWL : STROKE;
  const [fx, fz] = flowAt(s.x, s.z);
  // (under it you go the way you look: up and down as well)
  const level = under && q.along > 0 ? Math.cos(q.pitch) : 1;
  const grip = Math.min(1, dt * (asked ? 2.6 : 1.5));
  s.vx += (q.x * most * level + fx - s.vx) * grip;
  s.vz += (q.z * most * level + fz - s.vz) * grip;

  const rest = top - AFLOAT;
  if (under) {
    let rise = 0.32;
    if (q.along > 0 && asked) rise = Math.sin(q.pitch) * most * q.along;
    if (q.down) rise = -2.7;
    if (q.up || w.breath <= 0) rise = 3.1;
    if (held) rise = w.rolled > 0.5 ? -1.6 : 1.4;
    s.vy += (rise - s.vy) * Math.min(1, dt * 3.4);
    s.y += s.vy * dt;
    // (the bottom, and its sand)
    if (s.y < here.bed - 0.55) {
      s.y = here.bed - 0.55;
      s.vy = Math.max(0, s.vy);
    }
    w.breath = Math.max(0, w.breath - dt / BREATH);
    if (s.y > rest - 0.12 && !q.down && !held && s.vy > -0.4) {
      w.under = false;
      sfx('gasp', s.x, top, s.z, w.breath < 0.7 ? 1 : 0.35);
      splash(s.x, top, s.z, Math.min(3.4, 1.2 + Math.max(0, s.vy) * 0.7), 0.6);
    }
  } else {
    // bobbing at the surface, on a soft spring
    s.vy += ((rest - s.y) * 46 - s.vy * 8.5) * dt;
    s.y += s.vy * dt;
    s.y = Math.max(s.y, here.bed);
    w.breath = Math.min(1, w.breath + dt / 3);
  }

  // over the water, round what's in the way
  let [bx, bz] = [0, 0];
  const go = (x: number, z: number) => {
    const at = waterAt(x, z);
    if (!clearOfBuildings(x, z, 0.32, Math.max(s.y + 0.35, here.bed)) || (!at && standAt(x, z, top + 0.6).y > top + 0.35)) return false;
    [s.x, s.z] = [x, z];
    return true;
  };
  const n = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vz) * dt) / 0.3));
  for (let i = 0; i < n; i++) {
    if (!go(s.x + (s.vx * dt) / n, s.z)) [bx, s.vx] = [Math.sign(s.vx), 0];
    if (!go(s.x, s.z + (s.vz * dt) / n)) [bz, s.vz] = [Math.sign(s.vz), 0];
  }
  s.speed = Math.hypot(s.vx - fx, s.vz - fz);
  // against a wall: up it, if you keep at it (or ask to)
  const faced = asked > 0.3 && (bx || bz);
  w.push = faced ? w.push + dt : 0;
  if (!under && !held && (w.push > 0.3 || (q.up && w.t > 0.4))) {
    const [ux, uz] = faced || asked > 0.3 ? [q.x / (asked || 1), q.z / (asked || 1)] : [-Math.sin(s.facing), -Math.cos(s.facing)];
    const to = ledge(s.x, s.z, top, ux, uz);
    if (to) {
      w.climb = { t: 0, T: 0.6 + 0.17 * Math.max(0, to[1] - top), from: [s.x, s.y, s.z], to };
      s.facing = Math.atan2(-ux, -uz);
      splash(s.x, top, s.z, 1.6, 0.6);
      return true;
    }
  }

  // how you lie in it
  const going = Math.min(1, s.speed / 1.6) * (asked > 0.1 || under ? 1 : 0);
  const was = s.facing;
  if (asked > 0.1) {
    const to = Math.atan2(-q.x, -q.z);
    s.facing += clamp(turnTo(s.facing, to), -dt * 4.6, dt * 4.6);
  }
  s.turnRate = dt > 0 ? turnTo(was, s.facing) / dt : 0;
  const soon = (k: number) => Math.min(1, dt * k);
  w.flat += ((under ? Math.max(going, 0.55) : going) - w.flat) * soon(3.2);
  w.crawl += ((q.hard && !under && asked ? 1 : 0) - w.crawl) * soon(3.6);
  w.below += ((under ? 1 : 0) - w.below) * soon(4);
  w.pitch += ((under ? Math.atan2(s.vy, Math.max(0.6, s.speed)) : 0) - w.pitch) * soon(3.4);
  w.roll += (clamp(s.turnRate * 0.2, -0.5, 0.5) - w.roll) * soon(4);

  // the stroke, and what it does to the water
  const pace = mix(mix(0.55, mix(0.62, 0.72, going), going), 0.95, w.crawl) * (under && q.hard ? 1.25 : 1);
  const before = w.phase;
  w.phase += dt * pace;
  const [ux, uz] = [-Math.sin(s.facing), -Math.cos(s.facing)];
  if (!under) {
    water.floats.push({ x: s.x, z: s.z, ux, uz, long: mix(0.3, 0.9, w.flat), wide: 0.26, deep: 0.2 });
    for (const half of [0, 0.5]) {
      if (Math.floor(before + half) === Math.floor(w.phase + half) || going < 0.4) continue;
      // a hand goes in ahead (both, at breaststroke)
      const side = half ? -1 : 1;
      const [hx, hz] = [s.x + ux * 1.15 - uz * side * 0.24, s.z + uz * 1.15 + ux * side * 0.24];
      if (w.crawl > 0.5) {
        sfx('stroke', hx, top, hz, 0.7);
        spray(hx, top + 0.03, hz, ux * 0.9, 1.1, uz * 0.9, 1.6, 0.1, 0.17);
        water.ripples?.poke(hx, hz, 0.4, 0.07, 0.3);
      } else if (!half) {
        sfx('stroke', hx, top, hz, 0.35);
        water.ripples?.poke(s.x + ux * 0.8, s.z + uz * 0.8, 0.6, 0.05, 0.08);
      }
    }
    // and the kick churns it up behind
    if (w.crawl > 0.3 && s.speed > 2) {
      const [kx, kz] = [s.x - ux * 0.85, s.z - uz * 0.85];
      spray(kx, top + 0.02, kz, -ux * 0.4, 1.5, -uz * 0.4, w.crawl * dt * 26, 0.14, 0.2);
      water.ripples?.froth(kx, kz, 0.4, w.crawl * dt * 1.7);
    }
  }
  s.airborne = false;
  return true;
}

/** On your feet in the shallows: how much of your pace is left you (1 on dry land), and what your legs do to the water */
export function wade(s: PlayerState, dt: number): number {
  const w = waterAt(s.x, s.z);
  if (!w || s.airborne || s.y > w.bed + 0.4) return 1;
  const top = surfaceAt(s.x, s.z)!;
  const deep = clamp(top - s.y, 0, 1.4);
  if (deep < 0.03) return 1;
  const speed = Math.hypot(s.vx, s.vz);
  if (speed > 0.4) {
    const [ux, uz] = [s.vx / speed, s.vz / speed];
    water.floats.push({ x: s.x, z: s.z, ux, uz, long: 0.3, wide: 0.24, deep: Math.min(0.4, deep) });
    if (speed > 2) spray(s.x + ux * 0.2, top + 0.02, s.z + uz * 0.2, s.vx * 0.55, 0.7 + speed * 0.28, s.vz * 0.55, dt * speed * 5 * Math.min(1, deep * 3), 0.16, 0.16 + speed * 0.012);
    if (Math.random() < dt * speed * 0.55) sfx('stroke', s.x, top, s.z, Math.min(1, 0.2 + speed * 0.07));
  }
  return 1 - 0.68 * Math.min(1, deep / 1.1);
}

/* --- The body ------------------------------------------------------------------------ */

/** Where the hips are over the feet, standing (runner.ts) */
const HIPS = 0.95;
const TAU = Math.PI * 2;

/** The body in the water: the root goes at the hips, tipped the way it lies, and the limbs through their stroke */
export function poseSwim(rig: Rig, s: PlayerState) {
  const w = s.swim!;
  const p = w.phase * TAU;
  const { flat, crawl, below } = w;
  const breast = flat * (1 - crawl);
  const tread = 1 - flat;
  const climb = w.climb ? Math.min(1, w.climb.t / w.climb.T) : 0;
  // (laid out you lie at the surface, not hung from it)
  const lie = flat * (1 - below) * (w.climb ? 0 : 1);
  const bob = 0.05 * Math.sin(p) * breast * (1 - below);
  const tilt = w.climb ? 0.25 : mix(0.16, mix(mix(1.24, 1.42, crawl), 1.5, below) - (below ? w.pitch : 0), flat) + (w.rolled > 0 ? w.rolled * 6 : 0);
  rig.root.position.set(s.x, s.y + HIPS + lie * mix(0.44, 0.53, crawl) + bob, s.z);
  rig.root.rotation.set(tilt, s.facing + Math.PI, -w.roll * flat, 'YXZ');
  rig.body.position.set(0, 0, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  // rolling from side to side with each arm, at the crawl
  const sway = 0.5 * Math.sin(p) * crawl * flat;
  rig.spine.rotation.set(mix(0.06, mix(-0.08 - 0.1 * Math.max(0, Math.sin(p)), -0.04, crawl), flat), sway, 0);
  rig.pelvis.rotation.y = -sway * 0.35;
  // the head up out of it, looking where you're going; face down at the crawl, turned to breathe every other arm
  const breathe = Math.max(0, Math.sin(p)) * (Math.floor(w.phase) % 2 ? 1 : 0.1);
  rig.neck.rotation.set(mix(-0.1, mix(-0.72, mix(-0.25, -0.5, below), Math.max(crawl, below)), flat), crawl * flat * breathe * 1.05 - sway * 0.5, 0);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const u = (((w.phase + (i ? 0.5 : 0)) % 1) + 1) % 1;
    const sh = rig.shoulder[i].rotation;
    const el = rig.elbow[i].rotation;
    // treading: the hands sculling out in front, to and fro
    const scull = Math.sin(p * 1.6 + 0.4);
    let [ax, az, ae] = [-0.72 + 0.1 * scull, side * (0.62 + 0.3 * scull), -0.75 - 0.15 * scull];
    let ay = side * 0.3 * scull;
    if (flat > 0.001) {
      // breaststroke: out ahead together, round and down, and in under the chin
      const b = ((w.phase % 1) + 1) % 1;
      const pull = ease(clamp(b / 0.42, 0, 1)) * (1 - ease(clamp((b - 0.42) / 0.3, 0, 1)));
      const tuck = Math.exp(-(((b - 0.5) / 0.13) ** 2));
      const [bx, bz, be] = [-2.95 + 1.1 * pull + 0.95 * tuck, side * (0.08 + 0.95 * pull * (1 - 0.7 * tuck)), -0.06 - 0.5 * pull - 1.45 * tuck];
      // the crawl: in ahead, down and back under you, out by the hip, and over the top with the elbow high
      const reach = u < 0.55 ? mix(-2.95, 0.35, ease(u / 0.55)) : mix(0.35, TAU - 2.95, ease((u - 0.55) / 0.45));
      const over = u < 0.55 ? 0 : Math.sin(((u - 0.55) / 0.45) * Math.PI);
      const [cx, cz, ce] = [reach, side * (0.08 + 0.42 * over), -0.12 - 0.75 * Math.sin(Math.min(1, u / 0.55) * Math.PI) * (u < 0.55 ? 1 : 0) - 1.25 * over];
      const c = crawl;
      // (from one to the other by the short way round)
      ax = mix(ax, bx, flat);
      ax += turnTo(ax, cx) * c * flat;
      az = mix(az, mix(bz, cz, c), flat);
      ae = mix(ae, mix(be, ce, c), flat);
      ay *= tread;
    }
    if (w.climb) [ax, ay, az, ae] = [mix(-2.7, -0.5, ease(climb)), 0, side * mix(0.2, 0.5, climb), mix(-0.5, -1.1, Math.sin(climb * Math.PI))];
    sh.set(ax, ay, az);
    el.x = ae;
    // the legs: an eggbeater, a frog's kick, a flutter; and together, a dolphin's, flat out under water
    const beat = Math.sin(p * 1.5 + (i ? Math.PI : 0));
    let [hx, hz, k, a] = [-0.55 + 0.3 * beat, side * (0.3 + 0.12 * beat), 0.95 - 0.4 * beat, 0.35];
    const b = ((w.phase % 1) + 1) % 1;
    const draw = ease(clamp((b - 0.35) / 0.28, 0, 1)) * (1 - ease(clamp((b - 0.68) / 0.16, 0, 1)));
    const flutter = Math.sin(p * 6 + (i ? Math.PI : 0));
    const [fx, fz, fk, fa] = [-0.95 * draw, side * (0.05 + 0.5 * draw), 0.08 + 1.75 * draw, 0.95 - 1.2 * draw];
    const [lx, lz, lk, la] = [0.24 * flutter, side * 0.03, 0.2 - 0.16 * flutter, 0.95];
    hx = mix(hx, mix(fx, lx, crawl), flat);
    hz = mix(hz, mix(fz, lz, crawl), flat);
    k = mix(k, mix(fk, lk, crawl), flat);
    a = mix(a, mix(fa, la, crawl), flat);
    if (w.climb) [hx, hz, k, a] = [mix(-0.1, i ? -1.5 : -0.4, Math.sin(climb * Math.PI)), side * 0.12, mix(0.2, 1.6, Math.sin(climb * Math.PI)), 0.2];
    rig.hip[i].rotation.set(hx, 0, hz);
    rig.knee[i].rotation.x = Math.max(0.02, k);
    rig.ankle[i].rotation.x = a;
  }
  for (const wing of rig.wings) wing.visible = false;
}
const eye = new THREE.Vector3();
/** Your eyes, for looking through them: just out of the water, or wherever you are under it */
export function swimEyes(s: PlayerState): THREE.Vector3 {
  const w = s.swim!;
  const [ux, uz] = [-Math.sin(s.facing), -Math.cos(s.facing)];
  return eye.set(s.x + ux * 0.35 * w.flat, s.y + mix(1.68, 1.72 - 0.35 * w.below, w.flat), s.z + uz * 0.35 * w.flat);
}
