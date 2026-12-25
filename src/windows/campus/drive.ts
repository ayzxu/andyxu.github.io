/* drive — riding: the motorcycle (or scooter, or kart) under you, and how
   it moves. Throttle, brake and steer as you'd expect, and a drift as in a
   kart racer: tap the drift button for a hop, hold it while steering and
   the ride swings its tail out and slides round the corner, charging a
   mini-turbo as it goes (sparks blue, then orange, then purple). Let go
   for a boost: the longer the drift, the longer the boost. Steering into
   the drift tightens it and charges it faster; steering out widens it.

   The ride exists whether or not you're on it. Get off and it stays where
   you left it (coasting to a stop if you jumped off at speed); get on
   again from across campus and it comes to you. */

import { sfx } from './sfx';
import { THROW_SPEED } from './thrown';
import type { PlayerState } from './runner';
import { PARAPET, SMASH_SPEED, clearOfBuildings, floorAt, groundAt, isFree, lipStops, outOfPosts, overLip, postAt, smash, standAt, type Post } from './world';
import { CAR_TYPES, HARDEST, SPORTS, carAt, hurtCar, massOf, outOfCars, rollingOf, sendOff, toughOf, type Car } from './trafficSim';
import { CAR_BODIES, isCarBody } from './sportsCars';
import { rebound, wayOut, type Rolling } from './rebound';
import { BLACK, knock, newHarm, showCrash, type Harm } from './harm';
import { bumpPeople } from './crowdSim';
import type { Spec } from './vehicle';
import type { Craft } from './craft';
import { CAR_BOUNCE, carSlide, carTop, carYaw, initialCar, stepEngine, stepSprings, type CarState } from './carDrive';
import { driftPays } from './turbo';
import { ENTER_TIME, carSpot } from './carPark';
import { DRAG, GRIND_DRAG, PAYS, PAYS_OVER, SKATE_GRAVITY, SLIDE_DRAG, SLIDE_ROUND, bail, endGrind, grindOver, idleSkate, initialSkate, landSkate, popNow, popSpeed, pushPower, startGrind, stepSkate, type SkateState, type TrickAsk } from './skate';
import { stepPark } from './parkBoard';

export type RideState = {
  x: number;
  z: number;
  y: number;
  vy: number;
  /** the way it travels: 0 is north (−z), positive turns west, as `facing` */
  heading: number;
  /** m/s along the heading; negative in reverse */
  speed: number;
  /** −1…1, positive left, smoothed from the keys */
  steer: number;
  yawRate: number;
  airborne: boolean;
  onDeck: boolean;
  /** the drift: 1 to the left, −1 to the right, 0 none */
  drift: number;
  driftTime: number;
  /** the mini-turbo charged so far: 0, then 1 blue, 2 orange, 3 purple */
  tier: number;
  /** how far the body has swung out from the way it travels, radians */
  slide: number;
  /** seconds of boost left, and the colour of the turbo that gave it */
  boost: number;
  boostTier: number;
  /** body attitude: nose up, and bank into the turn (positive left) */
  pitch: number;
  lean: number;
  /** distance rolled, for the wheels */
  rolled: number;
  braking: boolean;
  /** the drift button as it was last frame (a press hops) */
  held: boolean;
  /** vertical speed while on the ground, so a crest launches you */
  groundVy: number;
  /** in the air off a crest (not a hop): it floats a little longer */
  launched: boolean;
  /** a knock: 1 on hitting something, fading */
  bump: number;
  /** a crash that throws the rider (thrown.ts): how fast you were going (0: none), and which way */
  thrown: number;
  thrownX: number;
  thrownZ: number;
  /** a skateboard's tricks (skate.ts); idle on anything else */
  skate: SkateState;
  /** a sports car's engine, turbo and springs (carDrive.ts); none on anything else */
  car?: CarState;
  /** something for the water: how it lies in it, and what it's doing (craft.ts); none on anything else */
  craft?: Craft;
  /** in the water, on wheels: whether it is, and seconds since it was out of its depth (afloat.ts) */
  soaked?: boolean;
  sunk?: number;
  /** knocked off its line by another car: sliding (m/s) and turning (rad/s)
      over and above where it's going, till the tyres have it back */
  kx: number;
  kz: number;
  kw: number;
  /** a car: what running into things has done to it (harm.ts) */
  harm?: Harm;
  /** there's nothing left of it (blasts.ts): the next one you get on is new */
  gone?: boolean;
};

/** `trick`: a skateboard trick's own key (or button), while it's down; `grab`,
    `big` and `flip`: a hand to the board, off it altogether, and over
    (1 back, −1 forward: skateAir.ts) */
export type RideInput = { throttle: number; brake: number; steer: number; drift: boolean; trick?: TrickAsk | null; grab?: boolean; big?: boolean; flip?: 0 | 1 | -1; turbo?: boolean };

/** Seconds of drifting for each mini-turbo, and seconds of boost each gives */
export const DRIFT_TIERS = [0.65, 1.4, 2.3];
const BOOST_TIME = [0, 0.7, 1.25, 1.9];
const BOOST_SPEED = 7.5;
const REVERSE = 6;
const GRAVITY = 22;
const HOP = 3.3;
/* Off a crest: lighter gravity, the springs' rebound (m/s up per m/s of
   speed), and the least speed that leaves the ground. A buggy never
   launches: it has no springs to speak of and hugs the road, as a real
   one must, or the race would be won in the air. */
const AIR_GRAVITY = 9.8;
const REBOUND = 0.032;
export const LAUNCH_SPEED = 9.5;
/* seconds ahead the ground must stay clear below the flight for it to count */
const CREST_CHECKS = [0.15, 0.3, 0.45];
/* how far (m) the ground ahead may come up into the flight and still count.
   The ground is smooth now (terrain.ts), so a brow curves over where it used
   to break at a sharp fold; this lets the real brows still throw you, about
   as many as the folds used to at 20 m/s (and no longer any odd bump). */
const CREST_SLACK = 0.3;
/** A sports car is pressed onto the road: heavier in the air, less of a
    rebound off its springs, and never thrown up faster than this (m/s) */
const CAR_AIR = { gravity: 15, rebound: 0.008, most: 5 };
/** The furthest a sports car goes in one step (metres), and the longest one
    takes (seconds): any more is split up */
const CAR_STRIDE = 0.9;
const CAR_TICK = 1 / 59;

export function initialRide(x: number, z: number, heading: number): RideState {
  return {
    x,
    z,
    y: floorAt(x, z).y,
    vy: 0,
    heading,
    speed: 0,
    steer: 0,
    yawRate: 0,
    airborne: false,
    onDeck: false,
    drift: 0,
    driftTime: 0,
    tier: 0,
    slide: 0,
    boost: 0,
    boostTier: 0,
    pitch: 0,
    lean: 0,
    rolled: 0,
    braking: false,
    held: false,
    groundVy: 0,
    launched: false,
    bump: 0,
    thrown: 0,
    thrownX: 0,
    thrownZ: 0,
    skate: initialSkate(),
    kx: 0,
    kz: 0,
    kw: 0,
    harm: undefined,
    gone: false,
  };
}

/** What they weigh with you on them, kg */
const RIDE_MASS: Record<string, number> = { sport: 290, scooter: 200, kart: 260, buggy: 150, skate: 90 };
/** The kind of car a ride is (a type in the traffic's list), if it's a car */
export const carTypeOf = (spec: Spec, own: Car | null) => (own ? own.type : isCarBody(spec.body) ? SPORTS + CAR_BODIES.indexOf(spec.body) : -1);
/** How fast a car goes with its engine smoking black: it coughs */
const LIMP = 0.72;

/** The unit vector a heading points along, over the ground */
export const along = (h: number) => ({ x: -Math.sin(h), z: -Math.cos(h) });

/** Getting on: you leave the ground where you stood and come down on the
    seat, the keys not yet the ride's. `spawned` is the ride appearing
    under you as you go up (rather than one already stood beside you). */
export type Boarding = { t: number; T: number; from: [number, number, number]; facing: number; spawned: boolean };

/** Seconds from the ground to the seat, and for a ride to pop into being */
export const BOARD_TIME = 0.5;
const POP_TIME = 0.26;
/** How far over the straight line to the seat the hop arcs, metres */
const BOARD_PEAK = 0.5;
/** Height of the hips over the feet, standing (as runner.ts builds them) */
const HIPS = 0.95;
/** Any nearer than this, you hop onto the ride where it stands */
const BOARD_REACH = 2.5;
/** Jumping off: up, and out to the side, m/s; and how much of the ride's
    own speed you keep */
const LEAP_UP = 5.2;
const LEAP_OUT = 3.4;
const LEAP_KEEP = 0.35;

/** Start getting on from where you stand now */
export const startBoarding = (s: PlayerState, spawned: boolean): Boarding => ({ t: 0, T: BOARD_TIME, from: [s.x, s.y, s.z], facing: s.facing, spawned });

/** How big a ride that's just appeared is drawn, `t` seconds in: up from
    nothing, a little past full size, and back */
export function popScale(t: number) {
  const u = clamp(t / POP_TIME, 0, 1) - 1;
  return 1 + 2.70158 * u * u * u + 1.70158 * u * u;
}

/** Where your hips are, getting on, with the seat at (x, y, z); and how
    far through, 0…1 */
export function boardingAt(b: Boarding, x: number, y: number, z: number): [number, number, number, number] {
  const k = clamp(b.t / b.T, 0, 1);
  const u = k * k * (3 - 2 * k);
  return [b.from[0] + (x - b.from[0]) * u, b.from[1] + HIPS + (y - b.from[1] - HIPS) * u + BOARD_PEAK * 4 * u * (1 - u), b.from[2] + (z - b.from[2]) * u, k];
}

/** Any faster than this on foot (m/s), and a skateboard is thrown down
    under you and ridden away, as in Skate: no stopping to get on */
export const RUN_DROP = 2.2;
/** Seconds from your stride to the deck, dropping the board at a run */
export const DROP_TIME = 0.26;

/** The board thrown down mid-stride: it's under you where you are, pointed
    the way you're going, at the speed you were going (as fast as it rolls,
    at most). Off the ground it's under you there too, falling as you were:
    you come down on it, and roll away. */
function dropBoard(s: PlayerState, spec: Spec, run: number) {
  const r = s.ride;
  const heading = Math.atan2(-s.vx, -s.vz);
  const f = standAt(s.x, s.z, s.y + 0.5);
  const inAir = s.airborne && s.y > f.y + 0.15;
  s.boarding = { ...startBoarding(s, true), T: DROP_TIME, facing: heading };
  Object.assign(r, {
    x: s.x,
    z: s.z,
    y: inAir ? s.y : f.y,
    onDeck: f.deck,
    heading,
    speed: Math.min(run, spec.maxSpeed),
    vy: inAir ? s.vy : 0,
    airborne: inAir,
    pitch: 0,
    lean: 0,
  });
}

/** Get on: a hop up onto the seat. Unless the ride is right beside you,
    it appears where you stand, under you. (A skateboard, at a run, is
    dropped under you and keeps your speed: dropBoard.) */
export function mount(s: PlayerState, spec: Spec) {
  const r = s.ride;
  const run = Math.hypot(s.vx, s.vz);
  if (spec.skate && run > RUN_DROP) {
    dropBoard(s, spec, run);
    Object.assign(r, { drift: 0, tier: 0, driftTime: 0, slide: 0, steer: 0, held: true, bump: 0, skate: initialSkate() });
    Object.assign(s, { mode: 'ride', vx: 0, vz: 0, vy: 0, airborne: false, jump: false });
    s.jet.thrust = 0;
    sfx('jump', s.x, s.y, s.z);
    syncRider(s);
    return;
  }
  const far = r.gone || !!r.harm?.dead || !!r.craft || (r.sunk ?? 0) > 1 || Math.hypot(r.x - s.x, r.z - s.z) > BOARD_REACH + (spec.car ? 1 : 0) || Math.abs(r.y - s.y) > 2.5;
  // (sent for, it comes back mended)
  if (far) Object.assign(r, { gone: false, harm: undefined, craft: undefined, sunk: 0 });
  s.boarding = startBoarding(s, far);
  if (spec.car) s.boarding.T = ENTER_TIME;
  if (far) {
    let x = s.x;
    let z = s.z;
    // somewhere with room for it: where you stand, or a step aside
    for (const [dx, dz] of [
      [0, 0],
      [1.2, 0],
      [-1.2, 0],
      [0, 1.2],
      [0, -1.2],
      [2.4, 0],
      [-2.4, 0],
    ]) {
      if (isFree(s.x + dx, s.z + dz, spec.radius, s.y)) {
        x = s.x + dx;
        z = s.z + dz;
        break;
      }
    }
    // (a car beside you, by its door, where there's room to park one)
    const spot = spec.car ? carSpot(s.x, s.z, s.y, s.facing, spec) : null;
    if (spot) ({ x, z } = spot);
    const f = standAt(x, z, s.y + 0.5);
    Object.assign(r, { x, z, y: f.y, onDeck: f.deck, heading: spot?.heading ?? s.facing, speed: 0, vy: 0, airborne: false, pitch: 0, lean: 0 });
  }
  Object.assign(r, { drift: 0, tier: 0, driftTime: 0, slide: 0, steer: 0, held: true, bump: 0, skate: initialSkate() });
  Object.assign(s, { mode: 'ride', vx: 0, vz: 0, vy: 0, airborne: false, jump: false });
  s.jet.thrust = 0;
  sfx('jump', s.x, s.y, s.z);
  syncRider(s);
}

/** Get off, to the left (or the right, or wherever there's room). With
    `jump`, you leap off it that way (straight up, with no room either
    side) and land on your feet; without, you're stood beside it at once. */
export function dismount(s: PlayerState, jump = false, spec?: Spec) {
  const r = s.ride;
  // (out of a car: from beside the door, not up through the roof)
  const wide = spec?.car ? spec.radius + 0.5 : 0;
  const left = { x: -Math.cos(r.heading), z: Math.sin(r.heading) };
  let x = r.x;
  let z = r.z;
  let out = 0;
  for (const side of wide ? [wide, -wide, wide + 0.5, -wide - 0.5] : [0.95, -0.95, 1.6, -1.6]) {
    if (isFree(r.x + left.x * side, r.z + left.z * side, 0.38, r.y, 0.26)) {
      x = r.x + left.x * side;
      z = r.z + left.z * side;
      out = Math.sign(side);
      break;
    }
  }
  const v = along(r.heading);
  s.boarding = null;
  if (jump) {
    // off the seat and into the air, from where the ride is (in the air
    // itself, if it is): the ground's found on the way down
    Object.assign(s, {
      mode: 'walk',
      x: wide ? x : r.x,
      z: wide ? z : r.z,
      y: r.y + 0.2,
      onDeck: r.onDeck,
      vx: left.x * out * LEAP_OUT + v.x * r.speed * LEAP_KEEP,
      vz: left.z * out * LEAP_OUT + v.z * r.speed * LEAP_KEEP,
      vy: (wide ? LEAP_UP * 0.7 : LEAP_UP) + Math.max(0, r.vy),
      airborne: true,
      jump: false,
      facing: r.heading,
    });
    Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0, held: false });
    sfx('jump', s.x, s.y, s.z);
    return;
  }
  const f = standAt(x, z, r.y + 0.5);
  Object.assign(s, {
    mode: 'walk',
    x,
    z,
    y: f.y,
    onDeck: f.deck,
    vx: v.x * r.speed * 0.25,
    vz: v.z * r.speed * 0.25,
    vy: 0,
    airborne: false,
    facing: r.heading,
    camY: f.y + 1.75,
  });
  Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0, held: false });
}

/** While riding, the player is wherever the ride is (the lamps, the shadows
    and the place names follow the player) */
export function syncRider(s: PlayerState) {
  const r = s.ride;
  s.x = r.x;
  s.z = r.z;
  s.y = r.y;
  s.facing = r.heading;
  s.speed = Math.abs(r.speed);
  s.turnRate = r.yawRate;
  s.airborne = r.airborne;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Whether the ground ahead drops away below the path the ride would fly
    if it left the ground now, all the way out to 0.45 s: only then is it a
    real jump (a gentle brow, or one still rising, keeps the wheels down).
    Read off the lie of the land, not the kerbs and paving on it (those just
    jolt). Returns the speed it leaves the ground at, up, or null. */
function crestLaunch(r: RideState, dir: { x: number; z: number }, car: boolean): number | null {
  const v = Math.abs(r.speed);
  const sx = r.speed < 0 ? -dir.x : dir.x;
  const sz = r.speed < 0 ? -dir.z : dir.z;
  const here = groundAt(r.x, r.z);
  // the climb over the last 6 m, so a bump in the turf isn't a ramp
  const climb = ((here - groundAt(r.x - sx * 6, r.z - sz * 6)) / 6) * v;
  const vy = climb + v * (car ? CAR_AIR.rebound : REBOUND);
  const g = car ? CAR_AIR.gravity : AIR_GRAVITY;
  for (const t of CREST_CHECKS) {
    const ahead = groundAt(r.x + sx * v * t, r.z + sz * v * t) - here;
    if (ahead > vy * t - 0.5 * g * t * t + CREST_SLACK) return null;
  }
  return clamp(vy, 0, car ? CAR_AIR.most : 10);
}

/** Turn a skateboard that's run into an edge along it: the least turn,
    either way (the way it's steered, if it's all the same), that's clear
    ahead. False if there's no way along (a corner it's boxed into). */
function grindAlong(r: RideState, steer: number, open: (x: number, z: number, h: number) => boolean): boolean {
  const way = r.speed < 0 ? -1 : 1;
  const first = steer < 0 ? -1 : 1;
  const clear = (h: number) => {
    const t = along(h);
    return open(r.x, r.z, h) && open(r.x + t.x * way * 0.5, r.z + t.z * way * 0.5, h) && open(r.x + t.x * way * 1.1, r.z + t.z * way * 1.1, h);
  };
  for (let a = 0.15; a < 1.7; a += 0.15) {
    for (const s of [first, -first]) {
      if (!clear(r.heading + s * a)) continue;
      // (and no further round than it has to be, or it only leaves it again)
      for (let least = a - 0.15, i = 0; i < 4; i++) {
        const mid = (least + a) / 2;
        if (clear(r.heading + s * mid)) a = mid;
        else least = mid;
      }
      r.heading += s * a;
      r.speed *= Math.max(0.8, Math.cos(a));
      Object.assign(r, { yawRate: 0, slide: 0, drift: 0, tier: 0, driftTime: 0 });
      // (turned left, the edge is on the right; and the other way round in reverse)
      startGrind(r, (-s * way) as 1 | -1);
      return true;
    }
  }
  return false;
}

/** How hard a drift turns (× the ride's drift turn) for steering `into`
    it: −1 out (a gentle curve), 0 neutral, 1 in (tighter than any normal
    turn) */
export const driftLine = (into: number) => (into >= 0 ? 0.68 + 0.5 * into : 0.68 + 0.56 * into);

/**
 * One frame of the ride. `input` is null when nobody is riding: then it
 * just coasts to a stop where it is. `own` is the traffic car this ride is
 * (one you've taken: carjack.ts), which it mustn't bump into.
 */
export function stepRide(r: RideState, spec: Spec, input: RideInput | null, dt: number, own: Car | null = null) {
  if (dt <= 0 || r.gone) return;
  // (something ran into the car you're in, or left rolling: it goes with it)
  if (own?.loose) {
    r.kx += own.kx;
    r.kz += own.kz;
    r.kw += own.kw;
    own.kx = own.kz = own.kw = 0;
    own.loose = false;
  }
  // a sports car can cover five metres in a slow frame: that's several
  // short ones, so the road under it, what's in its way and how it handles
  // are the same however fast the screen's drawn
  const going = spec.car ? Math.abs(r.speed) * dt : 0;
  if (going > CAR_STRIDE || (spec.car && dt > CAR_TICK)) {
    const n = Math.ceil(Math.max(going / CAR_STRIDE, dt / CAR_TICK) - 1e-9);
    for (let i = 0; i < n; i++) stepRide(r, spec, input, dt / n, own);
    return;
  }
  const inp = input ?? { throttle: 0, brake: 0, steer: 0, drift: false };
  // (and off a sports car onto anything else, nothing of it stays behind)
  if (!spec.car) r.car = undefined;
  const car = spec.car ? (r.car ??= initialCar()) : null;
  const began = r.speed;
  const kind = carTypeOf(spec, own);
  const of = own ? String(own.type) : spec.body;
  if (kind < 0 || (r.harm && r.harm.of !== of)) r.harm = undefined;
  // (the traffic's, it's the same one whoever's in it)
  if (own) r.harm = own.harm ??= newHarm(of);
  else if (kind >= 0) r.harm ??= newHarm(of);
  const harm = r.harm;
  // on the skate park's concrete a skateboard goes by the lie of it (parkBoard.ts)
  if (spec.skate && stepPark(r, spec, input, REVERSE, dt)) return;

  /* steering, eased (quicker back to centre than out, and quick in a drift,
     where it trims the line) */
  const steerRate = r.drift ? 10 : Math.abs(inp.steer) > Math.abs(r.steer) ? 7 : 11;
  r.steer += (inp.steer - r.steer) * Math.min(1, dt * steerRate);

  /* the drift button: a press hops; held on the ground while steering, it drifts */
  const pressed = inp.drift && !r.held;
  r.held = inp.drift;
  const inAir = r.airborne;
  // (a skateboard pops an ollie, higher, and from a standstill: skate.ts)
  if (spec.skate) {
    if (popNow(r, input, pressed, dt)) {
      r.vy = Math.max(0, r.airborne ? r.vy : 0) + popSpeed(r.skate);
      r.airborne = true;
      r.launched = false;
      r.skate.landIn = (2 * popSpeed(r.skate)) / SKATE_GRAVITY;
    }
  } else if (pressed && !car && !r.airborne && r.speed > 2) {
    r.vy = HOP;
    r.airborne = true;
    r.launched = false;
    sfx('hop', r.x, r.y, r.z);
  }
  if (spec.skate) stepSkate(r, input, pressed && inAir, spec.maxSpeed, REVERSE, dt);
  else idleSkate(r);
  if (!spec.skate && !r.drift && inp.drift && !r.airborne && r.speed > 7 && Math.abs(r.steer) > 0.22) {
    r.drift = Math.sign(r.steer);
    r.driftTime = 0;
    r.tier = 0;
  }
  if (r.drift) {
    if (!inp.drift || r.speed < 5) {
      // let go: the mini-turbo fires
      if (r.tier > 0) {
        r.boost = Math.max(r.boost, BOOST_TIME[r.tier]);
        r.boostTier = r.tier;
        if (car) driftPays(car.turbo, r.tier);
        sfx('boost', r.x, r.y, r.z, r.tier);
      }
      r.drift = 0;
      r.tier = 0;
      r.driftTime = 0;
    } else if (!r.airborne) {
      const into = r.steer * r.drift;
      r.driftTime += dt * spec.driftCharge * (0.75 + 0.55 * Math.max(0, into));
      const tier = r.driftTime > DRIFT_TIERS[2] ? 3 : r.driftTime > DRIFT_TIERS[1] ? 2 : r.driftTime > DRIFT_TIERS[0] ? 1 : 0;
      if (tier > r.tier) sfx('turbo', r.x, r.y, r.z, tier);
      r.tier = tier;
    }
  }

  /* speed */
  const grounded = !r.airborne;
  const boosting = r.boost > 0;
  // a skateboard rolls with the hill, faster down one than a foot can push it
  const hill = spec.skate && grounded ? clamp(-Math.sin(r.pitch) * 30, 0, 7) : 0;
  // (one that's nearly had it can't manage what it did)
  const limp = harm && harm.hp < BLACK ? LIMP : 1;
  const top = (car ? carTop(car, spec) : spec.maxSpeed) * limp + (boosting ? (spec.skate ? PAYS_OVER : BOOST_SPEED) : 0) + hill;
  r.braking = false;
  if (boosting) {
    r.boost = Math.max(0, r.boost - dt);
    // (a line landed pays a skateboard a push or so, not a rocket)
    if (grounded) r.speed = Math.min(top, r.speed + (spec.skate ? (r.speed > 1 ? PAYS : 0) : 30) * dt);
  }
  // a sports car: its engine and gearbox (carDrive.ts), then the brakes
  if (car && input) {
    stepEngine(r, car, spec, inp.throttle, inp.brake > 0, !!inp.turbo, grounded, dt);
    if (grounded) {
      if (inp.throttle > 0 && r.speed < -0.3) r.speed = Math.min(0, r.speed + 20 * dt);
      if (inp.brake > 0) {
        if (r.speed > 0.3) {
          r.speed = Math.max(0, r.speed - spec.car!.brakes * inp.brake * dt);
          r.braking = true;
        } else r.speed = Math.max(-REVERSE * 1.3, r.speed - 9 * inp.brake * dt);
      }
      if (r.drift) r.speed -= r.speed * 0.1 * dt;
    }
  } else if (!input) {
    // (left going fast, a car still pulls itself up in a street's length)
    if (car) stepEngine(r, car, spec, 0, true, false, grounded, dt);
    r.speed -= Math.sign(r.speed) * Math.min(Math.abs(r.speed), (7 + (car ? 0.4 * Math.abs(r.speed) : 0)) * dt);
    r.braking = Math.abs(r.speed) > 0.1;
  } else if (grounded) {
    // a buggy's throttle is a pusher, who can only run so fast
    const drive = spec.roll ? spec.roll.push : top - hill;
    if (inp.throttle > 0) {
      if (r.speed < -0.3) r.speed = Math.min(0, r.speed + 16 * dt);
      // (a skateboard goes by the push: only while the foot's on the ground)
      else if (r.speed < drive) r.speed = Math.min(drive, r.speed + spec.accel * (spec.skate ? pushPower(r.skate) : 1) * inp.throttle * dt * Math.max(0.18, 1 - r.speed / drive));
    }
    if (inp.brake > 0 && !(spec.skate && r.skate.manual)) {
      if (r.speed > 0.3) {
        // (a skateboard's brake is a foot dragged along the ground, or the whole board thrown side-on)
        const stop = spec.skate ? DRAG + (SLIDE_DRAG - DRAG) * Math.abs(r.skate.slide) : 21;
        r.speed = Math.max(0, r.speed - stop * inp.brake * dt);
        r.braking = true;
        if (spec.skate && r.speed <= 0.3) r.skate.stopped = true;
      } else r.speed = Math.max(-REVERSE, r.speed - 7 * (spec.skate ? pushPower(r.skate) : 1) * inp.brake * dt);
    }
    if (spec.roll) {
      // a buggy rolls with the hill (pitched nose up is uphill), on bearings
      // that barely slow it, with a nose cut for the air
      r.speed -= 9.8 * Math.sin(r.pitch) * dt;
      r.speed -= Math.sign(r.speed) * Math.min(Math.abs(r.speed), (0.05 + 0.0007 * r.speed * r.speed) * dt);
    } else if (inp.throttle === 0 && inp.brake === 0 && !boosting) {
      // rolling resistance and air (little of the first, on a skateboard)
      r.speed -= Math.sign(r.speed) * Math.min(Math.abs(r.speed), ((spec.skate ? 0.5 : 1.5) + 0.011 * r.speed * r.speed) * dt);
    }
    // (once it's rolling: stood still on a slope, it stays put)
    if (spec.skate && r.speed > 1) r.speed -= 9.8 * 0.7 * Math.sin(r.pitch) * dt;
    if (r.drift) r.speed -= r.speed * 0.045 * dt;
  }
  if (r.speed > top) r.speed = Math.max(top, r.speed - 10 * dt);

  /* turning: some speed needed to turn at all, a little less bite flat out */
  const v = Math.abs(r.speed);
  let yaw: number;
  if (r.drift) {
    // the drift's direction is set when it starts, but its line isn't:
    // steering into it tightens it, steering out of it opens it right up
    // (almost straight, still sliding), and anything between is between
    yaw = r.drift * spec.turn * spec.driftTurn * driftLine(r.steer * r.drift);
  } else {
    const bite = Math.min(1, v / 4.5) * (1 - 0.32 * clamp((v - 14) / 14, 0, 1));
    yaw = r.steer * spec.turn * bite * (r.speed < 0 ? -1 : 1);
  }
  if (car) yaw = carYaw(r, car, spec, driftLine(r.steer * r.drift));
  // (grinding, the edge steers; in the air on a skateboard, steering spins
  // you instead: skate.ts)
  if (spec.skate) yaw = r.skate.grind ? 0 : yaw * (1 + 0.35 * Math.abs(r.skate.slide)) + (v < 1.2 && !r.airborne ? r.steer * 2.6 * (1 - v / 1.2) : 0);
  if (r.airborne) yaw *= spec.skate ? 0.12 : car ? 0.3 : 0.55;
  r.yawRate += (yaw - r.yawRate) * Math.min(1, dt * 10);
  const wasHeading = r.heading;
  const wasSlide = r.slide;
  r.heading += (r.yawRate + r.kw) * dt;
  if (r.kw) r.kw = Math.sign(r.kw) * Math.max(0, Math.abs(r.kw) * Math.exp(-dt * 2.2) - 2.5 * dt);

  // in a drift the body swings round, nose into the corner
  const into = r.steer * r.drift;
  let slide = r.drift * (0.36 + (into > 0 ? 0.19 : 0.2) * into) + (spec.skate ? r.skate.slide * SLIDE_ROUND : 0);
  if (car) slide = carSlide(r, car, spec, slide);
  r.slide += (slide - r.slide) * Math.min(1, dt * (spec.skate ? 14 : r.drift ? 6 : 7));

  /* the whole body (nose to tail, not just the middle) keeps off walls; a
     wall in the way of the nose stops it swinging round. If it's already
     wedged (just mounted, or landed against one), only the middle counts,
     so it can always back out. */
  const bodyClear = (x: number, z: number, h: number) => {
    const b = along(h);
    return spec.footprint.every(([a, rad]) => clearOfBuildings(x + b.x * a, z + b.z * a, rad + 0.05, r.y));
  };
  const wedged = !bodyClear(r.x, r.z, wasHeading + wasSlide);
  if (!wedged && !bodyClear(r.x, r.z, r.heading + r.slide)) {
    r.heading = wasHeading;
    r.slide = wasSlide;
    r.yawRate = 0;
  }

  /* move, a short step at a time, glancing off what's in the way. Its
     shape (a few circles nose to tail, turned with the body) meets trees,
     lamps and cars where they're drawn; fast enough, a tree, a lamp or the
     Fence goes down instead. */
  const dir = along(r.heading);
  const body = along(r.heading + r.slide);
  /** a car in the way, and the part of the ride that met it: [the car, x, z, radius] */
  let met: [Car, number, number, number] | null = null;
  const [longest, widest] = kind >= 0 ? [CAR_TYPES[kind].len, CAR_TYPES[kind].wid] : [spec.footprint[0][0] - spec.footprint[spec.footprint.length - 1][0] + spec.footprint[0][1] * 2, spec.radius * 2];
  /** what a knock of `dv` m/s from (dx, dz) of the middle of it does to it, if it's a car */
  const hurt = (dv: number, dx: number, dz: number) => {
    if (!harm) return;
    showCrash(r.x + dx, r.y + 0.55, r.z + dz, dir.x * r.speed, dir.z * r.speed, dv);
    knock(harm, dv, (dx * body.x + dz * body.z) / (longest / 2), (dz * body.x - dx * body.z) / (widest / 2), toughOf(kind));
  };
  /** the two of them knocked off each other. False if they're already going their own ways. */
  const crash = ([c, cx, cz, rad]: [Car, number, number, number]): boolean => {
    const t = CAR_TYPES[c.type];
    const [nx, nz] = wayOut(c.x, c.z, c.yaw, t.len, t.wid, cx, cz);
    const a: Rolling = { x: r.x, z: r.z, vx: dir.x * r.speed + r.kx, vz: dir.z * r.speed + r.kz, w: r.kw, mass: kind >= 0 ? massOf(kind) : (RIDE_MASS[spec.body] ?? 250), len: longest, wid: widest };
    const b = rollingOf(c);
    const px = cx - nx * rad;
    const pz = cz - nz * rad;
    const going = Math.hypot(a.vx, a.vz);
    const hit = rebound(a, b, nx, nz, px, pz, HARDEST);
    if (!hit) return false;
    const [dv, theirs] = hit;
    const wayX = dir.x * Math.sign(r.speed || 1);
    const wayZ = dir.z * Math.sign(r.speed || 1);
    r.speed = a.vx * dir.x + a.vz * dir.z;
    r.kx = a.vx - dir.x * r.speed;
    r.kz = a.vz - dir.z * r.speed;
    // (two wheels don't spin round: they go over)
    r.kw = spec.track === 0 ? 0 : Math.max(-4, Math.min(4, a.w));
    r.bump = Math.max(r.bump, Math.min(1, dv / 11));
    sendOff(c, b, theirs);
    if (dv > 1.5) {
      sfx('carHit', px, r.y + 0.6, pz, Math.min(1.8, Math.max(dv, theirs) / 9));
      hurt(dv, px - r.x, pz - r.z);
      hurtCar(c, theirs, px, pz);
    }
    if (dv > 3) Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0 });
    if (input && spec.track === 0 && !spec.roll && dv > THROW_SPEED * (spec.skate ? 0.7 : 1)) {
      if (spec.skate) {
        const left = r.speed;
        r.speed = Math.max(going, 0.1);
        bail(r);
        r.speed = left * 0.5;
      } else {
        r.thrown = going;
        r.thrownX = wayX;
        r.thrownZ = wayZ;
      }
    }
    return true;
  };
  /* a car already overlapping (it turned into the ride, or was knocked
     onto it) doesn't hold it: the ride can drive out, and is shoved clear */
  const stuckIn = new Set<Car>();
  for (const [a, rad] of spec.footprint) {
    const car = carAt(r.x + body.x * a, r.z + body.z * a, rad, r.y, own);
    if (!car || stuckIn.has(car)) continue;
    stuckIn.add(car);
    // (run into by it)
    if (car.loose || car.speed > 1) crash([car, r.x + body.x * a, r.z + body.z * a, rad]);
  }
  const goX = dir.x * r.speed + r.kx;
  const goZ = dir.z * r.speed + r.kz;
  const pace = Math.hypot(goX, goZ);
  const dist = pace * dt;
  const steps = Math.max(1, Math.ceil(dist / 0.3));
  // (which way it's really going, sideways if it's been knocked that way)
  const wayX = pace > 1e-6 ? goX / pace : dir.x;
  const wayZ = pace > 1e-6 ? goZ / pace : dir.z;
  // (on a deck, the parapet's a wall too: whatever's ridden stops short of it, not in it)
  const LIP_ROOM = Math.min(spec.radius, 0.4);
  const hit = (x: number, z: number): Post | 'wall' | null => {
    if (!clearOfBuildings(x, z, spec.radius, r.y) || (r.onDeck && lipStops(r.x, r.z, x, z, r.y, LIP_ROOM))) return 'wall';
    if (!wedged && !bodyClear(x, z, r.heading + r.slide)) return 'wall';
    for (const [a, rad] of spec.footprint) {
      const p = postAt(x + body.x * a, z + body.z * a, rad, r.y);
      if (p) return p;
      const car = carAt(x + body.x * a, z + body.z * a, rad, r.y, own);
      if (car && !stuckIn.has(car)) {
        met = [car, x + body.x * a, z + body.z * a, rad];
        return 'wall';
      }
    }
    return null;
  };
  const free = (x: number, z: number) => !hit(x, z);
  /** clear of walls, nose to tail pointing along `h`, and of the lip of a
      deck: the edges a skateboard grinds */
  const open = (x: number, z: number, h: number) => clearOfBuildings(x, z, spec.radius, r.y) && bodyClear(x, z, h) && !(r.onDeck && overLip(x, z, r.y, PARAPET + LIP_ROOM));
  for (let i = 0; i < steps; i++) {
    const dx = (goX * dt) / steps;
    const dz = (goZ * dt) / steps;
    met = null;
    let what = hit(r.x + dx, r.z + dz);
    // ploughing through: each thing knocked down takes some speed with it
    while (what && what !== 'wall' && Math.abs(r.speed) >= SMASH_SPEED && smash(what, dir.x * r.speed, dir.z * r.speed)) {
      // (a car, heavier, shrugs off more of it)
      const kept = what.kind === 'tree' ? 0.74 : what.kind === 'lamp' ? 0.9 : 0.86;
      r.speed *= car ? 1 - (1 - kept) * 0.7 : kept;
      r.bump = Math.max(r.bump, what.kind === 'tree' ? 0.75 : 0.45);
      hurt(Math.abs(r.speed) * (what.kind === 'tree' ? 0.34 : 0.17), what.x - r.x, what.z - r.z);
      met = null;
      what = hit(r.x + dx, r.z + dz);
    }
    // another car: they go off each other (or if it's getting out of the way, on it goes)
    const them = met as [Car, number, number, number] | null;
    if (what && them) {
      if (crash(them)) break;
      stuckIn.add(them[0]);
      what = null;
    }
    if (!what) {
      r.x += dx;
      r.z += dz;
      // anyone in the way: knocked flying at speed, shoved aside slowly;
      // either way they take some of the ride's speed
      if (Math.abs(r.speed) > 1.5) {
        let n = 0;
        const hard = Math.abs(r.speed) > 5.5;
        for (const [a, rad] of spec.footprint) n += bumpPeople(r.x + body.x * a, r.z + body.z * a, rad, r.y, dir.x * r.speed, dir.z * r.speed, hard);
        if (n) {
          r.speed *= hard ? Math.pow(0.86, n) : 0.6;
          r.bump = Math.max(r.bump, hard ? 0.55 : 0.2);
        }
      }
      continue;
    }
    // a skateboard into an edge turns along it and grinds, keeping its speed
    // (however slowly: it's never left nosed up against a wall)
    if (spec.skate && input && what === 'wall' && !r.airborne && Math.abs(r.speed) > 0.6 && !open(r.x + dx, r.z + dz, r.heading) && grindAlong(r, inp.steer, open)) break;
    const alongX = free(r.x + dx, r.z) && Math.abs(dx) > 1e-4;
    const alongZ = !alongX && free(r.x, r.z + dz) && Math.abs(dz) > 1e-4;
    if (alongX || alongZ) {
      // scrape along it, losing speed by how square-on you hit
      if (alongX) r.x += dx;
      else r.z += dz;
      const square = alongX ? Math.abs(wayZ) : Math.abs(wayX);
      if (alongX) r.kz = 0;
      else r.kx = 0;
      if (harm && harm.sore <= 0 && square * pace > 3) {
        harm.sore = 0.4;
        const reach = longest / 2;
        hurt(square * pace * 0.55, alongX ? dir.x * reach * 0.6 : Math.sign(dx) * reach, alongX ? Math.sign(dz) * reach : dir.z * reach * 0.6);
      }
      // (a car takes many of these steps a frame: its share of the time each)
      r.speed *= 1 - Math.min(0.6, square * (car ? (9 * dt) / steps : 4 * dt));
      r.bump = Math.max(r.bump, square * 0.35);
    } else {
      // head on: bounce back, and the drift is lost
      r.bump = Math.max(r.bump, Math.min(1, pace / 14));
      if (pace > 2.5) sfx('crash', r.x, r.y + 0.6, r.z, pace / 14);
      if (pace > 1.5) hurt(pace * 1.15, wayX * (longest / 2), wayZ * (longest / 2));
      r.kx *= -0.3;
      r.kz *= -0.3;
      r.kw *= 0.5;
      // on two wheels, at any speed: over the bars (the scene throws you, thrown.ts).
      // (not a skateboard, in the air when it met the wall: it has no bars, and drops down it)
      if (input && spec.track === 0 && !spec.roll && !spec.skate && Math.abs(r.speed) > THROW_SPEED) {
        r.thrown = Math.abs(r.speed);
        r.thrownX = dir.x;
        r.thrownZ = dir.z;
      }
      r.speed = car ? -Math.sign(r.speed) * Math.min(CAR_BOUNCE, Math.abs(r.speed) * 0.3) : -r.speed * 0.3;
      r.drift = 0;
      r.tier = 0;
      r.driftTime = 0;
      r.boost = 0;
      break;
    }
  }
  // the tyres have it back
  const loose = Math.hypot(r.kx, r.kz);
  if (loose > 0 && !r.airborne) {
    const keep = Math.max(0, loose - 12 * dt) / loose;
    r.kx *= keep;
    r.kz *= keep;
  }
  // turning on the spot can swing the nose into a trunk or a car: ease back out
  const clear = (x: number, z: number) => clearOfBuildings(x, z, spec.radius, r.y);
  for (const [a, rad] of spec.footprint) {
    const ax = body.x * a;
    const az = body.z * a;
    for (const out of [outOfPosts(r.x + ax, r.z + az, rad, r.y), outOfCars(r.x + ax, r.z + az, rad, r.y, (x, z) => clear(x - ax, z - az), own)]) {
      if (out && clear(r.x + out[0], r.z + out[1])) {
        r.x += out[0];
        r.z += out[1];
      }
    }
  }
  const grind = spec.skate ? r.skate.grind : null;
  if (grind) {
    // still on it while there's edge beside the board, a little ahead
    const way = r.speed < 0 ? -1 : 1;
    const t = along(r.heading);
    const nx = -Math.cos(r.heading) * grind.side;
    const nz = Math.sin(r.heading) * grind.side;
    if (grindOver(r, input, !open(r.x + nx * 0.7 + t.x * way * 0.3, r.z + nz * 0.7 + t.z * way * 0.3, r.heading))) endGrind(r, !!input);
    else {
      grind.d += Math.abs(r.speed) * dt;
      r.speed -= way * GRIND_DRAG * dt;
      // (kept to it, where it bends away)
      if (open(r.x + nx * 0.1, r.z + nz * 0.1, r.heading)) r.heading += grind.side * way * 0.7 * dt;
    }
  }
  r.bump = Math.max(0, r.bump - dt * 3);
  r.rolled += r.speed * dt;

  /* attitude, then height: pitched to the slope under the wheels (a kart
     rolls with it too), then resting on whichever wheel the ground is
     highest under at that pitch, so on a dip or a bank none of them sinks
     into the ground; following the floor, flying off crests and kerbs */
  const half = spec.wheelbase / 2;
  const fy = standAt(r.x + dir.x * half, r.z + dir.z * half, r.y + 0.6).y;
  const by = standAt(r.x - dir.x * half, r.z - dir.z * half, r.y + 0.6).y;
  const centre = standAt(r.x, r.z, r.y);
  if (!r.airborne) r.pitch += (Math.atan2(fy - by, 2 * half) - r.pitch) * Math.min(1, dt * 14);
  else r.pitch += (clamp(r.vy * 0.025, -0.25, 0.2) - r.pitch) * Math.min(1, dt * 3);
  const lift = Math.sin(r.pitch) * half;
  let rest = Math.max(centre.y, fy - lift, by + lift);
  let roll = 0;
  if (spec.track > 0) {
    const side = { x: -dir.z, z: dir.x };
    const ly = standAt(r.x - side.x * spec.track, r.z - side.z * spec.track, r.y + 0.6).y;
    const ry = standAt(r.x + side.x * spec.track, r.z + side.z * spec.track, r.y + 0.6).y;
    if (!r.airborne) roll = -Math.atan2(ly - ry, 2 * spec.track);
    // banked left, the left wheels are lower
    const bank = Math.sin(r.lean) * spec.track;
    rest = Math.max(rest, ly + bank, ry - bank);
  }
  let launch: number | null;
  if (r.airborne) {
    const g = r.launched ? (car ? CAR_AIR.gravity : AIR_GRAVITY) : spec.skate ? SKATE_GRAVITY : GRAVITY;
    r.vy -= g * dt;
    r.y += r.vy * dt;
    if (spec.skate) r.skate.landIn = Math.max(0, (r.vy + Math.sqrt(Math.max(0, r.vy * r.vy + 2 * g * (r.y - rest)))) / g);
    if (r.y <= rest) {
      if (r.vy < -2.5) sfx('rideLand', r.x, rest, r.z, -r.vy / 10);
      const impact = -r.vy;
      r.y = rest;
      r.vy = 0;
      r.airborne = false;
      r.launched = false;
      r.onDeck = centre.deck;
      r.groundVy = 0;
      if (spec.skate) landSkate(r, !!input, impact);
    }
  } else if (r.y - rest > 0.45) {
    // off a ledge: at speed it sails, like off a crest (a buggy, low and
    // heavy for its size, just drops)
    r.airborne = true;
    r.launched = !spec.roll && Math.abs(r.speed) > LAUNCH_SPEED;
    r.vy = clamp(r.groundVy, 0, car ? CAR_AIR.most : 7);
  } else if (!spec.roll && Math.abs(r.speed) > LAUNCH_SPEED && !r.onDeck && (launch = crestLaunch(r, dir, !!car)) !== null) {
    // speeding over the brow of a hill: the ground falls away faster than
    // the ride does, and it flies
    r.airborne = true;
    r.launched = true;
    r.vy = launch;
  } else {
    // never below the wheels; eased down onto them
    const ny = Math.max(rest, r.y + (rest - r.y) * Math.min(1, dt * 22));
    r.groundVy += ((ny - r.y) / dt - r.groundVy) * Math.min(1, dt * 12);
    r.y = ny;
    r.onDeck = centre.deck;
  }
  const lean = clamp((r.yawRate * r.speed) / 9.8, -1, 1) * 0.8 * spec.lean + roll;
  r.lean += (clamp(lean, -0.6, 0.6) - r.lean) * Math.min(1, dt * 6);
  if (car) stepSprings(r, car, spec, began, dt);
}
