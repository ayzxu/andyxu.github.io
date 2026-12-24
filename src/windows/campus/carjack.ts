/* carjack — taking a car off the road. Walk up to a car that's stopped or
   crawling along (they stop for anyone standing in front of them) and press
   E, or Take car: the driver's door flies open, the driver is hauled out and
   sent tumbling across the road (they land in a heap, pick themselves up
   and run off or shake a fist at you), and the car is yours. It drives like
   the ride (drive.ts): W to go, S to brake and reverse, A and D to steer,
   Shift to drift; the bigger it is, the slower it gets going and the wider
   it turns (a bus most of all). E, or Get out, and you step out of the
   driver's door; the car rolls to a stop and stays where you left it, with
   nobody at the wheel, until it's out of sight and far enough off to go
   back to the traffic. Your own ride waits where you left it meanwhile.

   The car stays one of the traffic's cars the whole time (Traffic.tsx draws
   it, the others queue behind it and honk), only the traffic doesn't drive
   it: you do, with the ride's physics, and it's copied over each frame. */

import { BUS, CAR_TYPES, carAt, cars, sportsBody, type Car } from './trafficSim';
import { sportsSpec } from './sportsCars';
import { swaying } from './carDrive';
import { ENTER_TIME } from './carPark';
import { initialRide, startBoarding, stepRide, syncRider, type RideState } from './drive';
import type { Spec } from './vehicle';
import type { PlayerState } from './runner';
import { clearOfBuildings, floorAt, isFree, postAt, standAt } from './world';
import { ejectDriver } from './crowdSim';
import { sfx } from './sfx';

/** How close (metres from its body) you must be to take a car, and how
    slow it must be going */
export const REACH = 1.7;
export const TAKE_SPEED = 9;
/** How hard the driver's thrown out, sideways, m/s */
const THROW = 6.5;

type Left = { car: Car; ride: RideState; spec: Spec };

export const jack = {
  /** the car you're driving, and how it drives (null when you're not) */
  car: null as Car | null,
  spec: null as Spec | null,
  /** your own ride, parked where you left it while you drive */
  bike: null as RideState | null,
  /** the car you got out of last, rolling to a stop */
  left: null as Left | null,
};

/** Forget it all (the campus closing, or opening again) */
export function resetJack() {
  if (jack.car) jack.car.driven = false;
  jack.car = jack.spec = jack.bike = jack.left = null;
}

const SPEEDS = [24, 23, 21.5, 19, 15];
const ACCEL = [7.5, 8.2, 7, 5.4, 3.2];
const TURN = [1.3, 1.4, 1.2, 0.98, 0.62];

/** How a car of a type drives, as the ride's physics needs it */
export function carSpec(type: number): Spec {
  const sports = sportsBody(type);
  if (sports) return sportsSpec(sports);
  const t = CAR_TYPES[type];
  const half = t.wid / 2;
  // circles as wide as the car, nose to tail
  const reach = t.len / 2 - half;
  const n = Math.max(2, Math.ceil((t.len - t.wid) / t.wid) + 1);
  const footprint: [number, number][] = [];
  for (let i = 0; i < n; i++) footprint.push([reach * (1 - (2 * i) / (n - 1)), half]);
  const roof = t.clear + t.bodyH + t.cabinH;
  return {
    body: 'car',
    maxSpeed: SPEEDS[type],
    accel: ACCEL[type],
    turn: TURN[type],
    driftCharge: type === BUS ? 0.6 : 0.8,
    driftTurn: type === BUS ? 0.8 : 0.9,
    // the body leans out of a turn, a little
    lean: type === BUS ? -0.09 : -0.06,
    steerAngle: 0.55,
    wheelR: t.wheelR,
    wheelbase: t.wheelbase,
    radius: half,
    footprint,
    track: half - 0.13,
    seat: [0.35, t.clear + t.bodyH * 0.6, 0],
    // the driver's eyes, under the roof: a bus's driver sits right up front
    eye: [roof - t.cabinH * 0.35, type === BUS ? t.len / 2 - 1.1 : -t.cabinBack + t.cabinLen * 0.12],
  };
}

/** Where the chase camera aims (above the roof) and how much further back it
    sits than behind the ride, for a car of a type */
export function carView(type: number): { aim: number; back: number } {
  const t = CAR_TYPES[type];
  const sports = sportsBody(type);
  if (sports) return sportsSpec(sports).view!;
  return { aim: t.clear + t.bodyH + t.cabinH + 0.45, back: t.len * 0.75 };
}

/** The car's way ahead and its left (the driver's side), over the ground */
const ahead = (c: Car) => ({ x: Math.sin(c.yaw), z: Math.cos(c.yaw) });
const leftOf = (c: Car) => ({ x: Math.cos(c.yaw), z: -Math.sin(c.yaw) });

/** Metres along the car from its middle to the driver's door */
function doorAlong(c: Car) {
  const t = CAR_TYPES[c.type];
  return c.type === BUS ? t.len / 2 - 1.1 : -t.cabinBack + t.cabinLen * 0.2;
}

/** The car you could take from where you stand: the nearest within reach
    that isn't going too fast (or null) */
export function carToTake(s: { x: number; y: number; z: number }, list: Car[] = cars): Car | null {
  let best: Car | null = null;
  let bestD = REACH;
  for (const c of list) {
    if (c.driven || c.harm?.dead || c.speed > TAKE_SPEED || Math.abs(s.y - c.y) > 1.6) continue;
    const dx = s.x - c.x;
    const dz = s.z - c.z;
    if (Math.abs(dx) > 10 || Math.abs(dz) > 10) continue;
    const t = CAR_TYPES[c.type];
    const f = ahead(c);
    const along = dx * f.x + dz * f.z;
    const side = dx * f.z - dz * f.x;
    const d = Math.hypot(Math.max(0, Math.abs(along) - t.len / 2), Math.max(0, Math.abs(side) - t.wid / 2));
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Stop a car you've left rolling where it is now */
function settle(l: Left) {
  l.car.speed = 0;
  l.car.braking = false;
}

/** How far off a car that's in a wall is put, at most (m) */
const OUT_BY = 15;
/** A car that's in a wall (knocked up against one, or on a road that goes
    under a building) put in the nearest place there's room for all of it,
    your side of it if there's a choice. Left in one, every way on is into
    the wall: you'd be sat in a car that won't move. */
function outOfWalls(c: Car, spec: Spec, s: PlayerState) {
  const f = ahead(c);
  const all = (x: number, z: number, ok: (x: number, z: number, r: number) => boolean) => spec.footprint.every(([a, r]) => ok(x + f.x * a, z + f.z * a, r));
  const clear = (x: number, z: number, y: number) => all(x, z, (px, pz, r) => clearOfBuildings(px, pz, r + 0.1, y));
  if (clear(c.x, c.z, c.y)) return;
  for (let far = 0.1; far <= OUT_BY; far += far < 1 ? 0.1 : 0.5) {
    let best = Infinity;
    let to: { x: number; z: number; y: number } | null = null;
    for (let k = 0; k < 24; k++) {
      const x = c.x + Math.sin((k / 12) * Math.PI) * far;
      const z = c.z + Math.cos((k / 12) * Math.PI) * far;
      const d = Math.hypot(x - s.x, z - s.z);
      if (d >= best) continue;
      const { y } = floorAt(x, z, c.y + 0.9);
      if (Math.abs(y - c.y) > 2 || !clear(x, z, y) || !all(x, z, (px, pz, r) => !postAt(px, pz, r, y) && !carAt(px, pz, r, y, c))) continue;
      best = d;
      to = { x, z, y };
    }
    if (to) {
      Object.assign(c, to);
      return;
    }
  }
}

/** Take a car: out with its driver (if it has one), in with you */
export function takeCar(s: PlayerState, c: Car) {
  const t = CAR_TYPES[c.type];
  const spec = carSpec(c.type);
  // (the one you just got out of went where it is by itself)
  if (jack.left?.car !== c) outOfWalls(c, spec, s);
  if (!c.parked) {
    // the driver, hauled out of their door and sent flying
    // (out of the other side if the driver's is hard against a wall)
    const f = ahead(c);
    const l = leftOf(c);
    const a = doorAlong(c);
    const out = t.wid / 2 + 0.45;
    let side = 1;
    if (!isFree(c.x + f.x * a + l.x * out, c.z + f.z * a + l.z * out, 0.3, c.y, -1)) side = -1;
    const x = c.x + f.x * a + l.x * out * side;
    const z = c.z + f.z * a + l.z * out * side;
    ejectDriver(x, c.y, z, l.x * THROW * side + f.x * c.speed, l.z * THROW * side + f.z * c.speed, c.yaw + (Math.PI / 2) * side);
  }
  sfx('door', c.x, c.y + 1, c.z);
  // back in the one you just got out of: as it is, still rolling
  let ride: RideState;
  if (jack.left?.car === c) ride = jack.left.ride;
  else {
    ride = initialRide(c.x, c.z, c.yaw + Math.PI);
    Object.assign(ride, { y: c.y, speed: c.speed, pitch: c.pitch, rolled: c.rolled });
  }
  if (jack.left && jack.left.car !== c) settle(jack.left);
  jack.left = null;
  Object.assign(ride, { drift: 0, tier: 0, driftTime: 0, slide: 0, steer: 0, boost: 0, held: true, bump: 0 });
  Object.assign(c, { driven: true, parked: false, hazard: 0, signal: 0, signalHold: 0, kx: 0, kz: 0, kw: 0, loose: false, wait: 0 });
  jack.car = c;
  jack.spec = spec;
  jack.bike = s.ride;
  s.ride = ride;
  // (in from where you stood: a hop at the door)
  s.boarding = startBoarding(s, false);
  if (spec.car) s.boarding.T = ENTER_TIME;
  Object.assign(s, { mode: 'ride', vx: 0, vz: 0, vy: 0, airborne: false, jump: false, seat: null });
  s.jet.thrust = 0;
  syncRider(s);
}

/** How hard you jump out of a car: up, and away from it, m/s */
const LEAP_UP = 4.6;
const LEAP_OUT = 2.8;

/** Get out of the car you're driving: out of the driver's door (or
    wherever there's room), the car left to roll to a stop. With `jump`,
    you leap out, clear of it, and land on your feet. */
export function leaveCar(s: PlayerState, jump = false) {
  const c = jack.car;
  const spec = jack.spec;
  if (!c || !spec || !jack.bike) return;
  const r = s.ride;
  const t = CAR_TYPES[c.type];
  const f = ahead(c);
  const l = leftOf(c);
  const a = doorAlong(c);
  const side = t.wid / 2 + 0.55;
  const end = t.len / 2 + 0.6;
  let x = c.x + f.x * a + l.x * side;
  let z = c.z + f.z * a + l.z * side;
  for (const [along, across] of [
    [a, side],
    [a, -side],
    [0, side],
    [0, -side],
    [-end, 0],
    [end, 0],
  ]) {
    const px = c.x + f.x * along + l.x * across;
    const pz = c.z + f.z * along + l.z * across;
    if (isFree(px, pz, 0.38, r.y, 0.26) && !carAt(px, pz, 0.38, r.y)) {
      x = px;
      z = pz;
      break;
    }
  }
  c.driven = false;
  c.parked = true;
  jack.left = { car: c, ride: r, spec };
  Object.assign(r, { drift: 0, tier: 0, driftTime: 0, boost: 0, held: false });
  s.ride = jack.bike;
  jack.car = jack.spec = jack.bike = null;
  s.boarding = null;
  const fl = standAt(x, z, r.y + 0.5);
  if (jump) {
    // out of the door and into the air, away from the car and along with it
    const ox = x - c.x;
    const oz = z - c.z;
    const ol = Math.hypot(ox, oz) || 1;
    Object.assign(s, {
      mode: 'walk',
      x,
      z,
      y: Math.max(fl.y, r.y) + 0.2,
      onDeck: fl.deck,
      vx: (ox / ol) * LEAP_OUT - Math.sin(r.heading) * r.speed * 0.35,
      vz: (oz / ol) * LEAP_OUT - Math.cos(r.heading) * r.speed * 0.35,
      vy: LEAP_UP,
      airborne: true,
      jump: false,
      facing: r.heading,
    });
    sfx('door', c.x, c.y + 1, c.z);
    sfx('jump', x, s.y, z);
    return;
  }
  Object.assign(s, {
    mode: 'walk',
    x,
    z,
    y: fl.y,
    onDeck: fl.deck,
    vx: -Math.sin(r.heading) * r.speed * 0.25,
    vz: -Math.cos(r.heading) * r.speed * 0.25,
    vy: 0,
    airborne: false,
    facing: r.heading,
    camY: fl.y + 1.75,
  });
  sfx('door', c.x, c.y + 1, c.z);
}

/** A frame for the car you left, rolling to a stop (it stops being stepped
    once it has) */
export function stepLeft(dt: number) {
  const l = jack.left;
  if (!l || (Math.abs(l.ride.speed) < 0.01 && !l.ride.airborne && !l.car.loose && !l.ride.kx && !l.ride.kz && !l.ride.kw && !(l.ride.car && swaying(l.ride.car)))) return;
  stepRide(l.ride, l.spec, null, dt, l.car);
}

/** Put a car where its ride is: on the road, turned (and swung out in a
    drift), its body on its springs, wheels rolling and steering */
export function carFromRide(c: Car, r: RideState, spec: Spec, dt: number) {
  const before = c.speed;
  c.x = r.x;
  c.z = r.z;
  c.y = r.y;
  c.yaw = r.heading + r.slide + Math.PI;
  c.pitch = r.pitch;
  // the ride banks positive to the left; a car's lean is the other way
  c.lean = -r.lean;
  c.steer = r.drift ? -r.drift * spec.steerAngle * 0.65 + r.steer * 0.12 : r.steer * spec.steerAngle;
  c.speed = Math.abs(r.speed);
  c.rolled = r.rolled;
  c.braking = r.braking;
  c.signal = 0;
  if (r.car) {
    // (a sports car has springs of its own: carDrive.ts)
    c.dive = -r.car.squat;
    c.lean = r.car.roll;
  } else if (dt > 0) {
    const accel = (c.speed - before) / dt;
    c.dive += (Math.max(-0.035, Math.min(0.045, -accel * 0.0065)) - c.dive) * Math.min(1, dt * 5);
  }
}

/** Each frame, before the traffic moves: the car you're driving, and the
    one you left, where their rides are. A taken car that's gone from the
    roads (the traffic started over) is let go. */
export function syncJack(s: PlayerState, dt: number) {
  if (jack.car && jack.spec && s.mode === 'ride') carFromRide(jack.car, s.ride, jack.spec, dt);
  const l = jack.left;
  if (l) {
    if (!cars.includes(l.car) || !l.car.parked) jack.left = null;
    else {
      carFromRide(l.car, l.ride, l.spec, dt);
      l.car.held = true;
    }
  }
}
