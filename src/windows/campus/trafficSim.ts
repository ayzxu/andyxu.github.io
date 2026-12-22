/* trafficSim — cars (and the odd van and bus) driving the roads around campus:
   keeping to the right, slowing for bends and for whoever's ahead, waiting
   for you (and anyone else) to get out of the road. Coming up to a
   junction, each picks its way early, signals if it's turning and brakes
   smoothly down to a speed it can take the turn at; it turns round at dead
   ends. The body dips under braking, squats pulling away and leans out of
   turns; the wheels roll and the front ones steer. They're solid: run into
   one and you bounce off, and it puts its hazards on. Cars that end up far
   away are brought back somewhere out of sight nearer you, so the roads
   around you always have some. */

import { sfx } from './sfx';
import { floorAt, groundAt } from './world';
import { network, pointOn, spotAround, waysOn, type Network, type Point, type Route, type Way } from './routes';
import { CAR_BODIES, CAR_SIZE, type CarBody } from './sportsCars';

export type CarType = {
  len: number;
  wid: number;
  /** height of the body, and of its underside off the road */
  bodyH: number;
  clear: number;
  /** the glasshouse: length, height, how far back of the middle; boxy
      (vans, buses) or raked like a car's */
  cabinLen: number;
  cabinH: number;
  cabinBack: number;
  boxy: boolean;
  wheelR: number;
  wheelbase: number;
};

export const CAR_TYPES: CarType[] = [
  // sedan, hatchback, SUV, van, bus
  { len: 4.6, wid: 1.82, bodyH: 0.62, clear: 0.3, cabinLen: 2.45, cabinH: 0.56, cabinBack: 0.25, boxy: false, wheelR: 0.33, wheelbase: 2.7 },
  { len: 4.0, wid: 1.76, bodyH: 0.64, clear: 0.3, cabinLen: 2.25, cabinH: 0.6, cabinBack: 0.4, boxy: false, wheelR: 0.31, wheelbase: 2.5 },
  { len: 4.8, wid: 1.95, bodyH: 0.86, clear: 0.4, cabinLen: 2.9, cabinH: 0.7, cabinBack: 0.35, boxy: false, wheelR: 0.38, wheelbase: 2.85 },
  { len: 5.3, wid: 2.0, bodyH: 1.3, clear: 0.36, cabinLen: 3.9, cabinH: 0.62, cabinBack: 0.45, boxy: true, wheelR: 0.36, wheelbase: 3.3 },
  { len: 12, wid: 2.55, bodyH: 2.0, clear: 0.34, cabinLen: 11.3, cabinH: 0.95, cabinBack: 0.1, boxy: true, wheelR: 0.5, wheelbase: 7.2 },
  // and the sports cars (sportsCars.ts), in the order they're listed there
  ...CAR_BODIES.map((b): CarType => {
    const s = CAR_SIZE[b];
    return { len: s.len, wid: s.wid, bodyH: s.height * 0.55, clear: 0.12, cabinLen: 1.9, cabinH: s.height * 0.45 - 0.12, cabinBack: 0.25, boxy: false, wheelR: s.wheelR[0], wheelbase: s.wheelbase };
  }),
];
export const BUS = 4;
/** The first of the sports cars among the types */
export const SPORTS = 5;
/** Which sports car a type is, if it is one */
export const sportsBody = (type: number): CarBody | null => CAR_BODIES[type - SPORTS] ?? null;
/** How many of the cars on the roads are sports cars, and how that's shared
    out: a Peregrine going by is an event */
export const RARE = 0.07;
const SHARE = [0.36, 0.32, 0.22, 0.1];

export const PAINTS = ['#ecebe6', '#16181c', '#a3a8ad', '#5b6066', '#1f3a5f', '#8f1d1d', '#5a1a22', '#2f4a3a', '#c8b48c', '#2c5d8c', '#e4e2dc', '#31343a'];
/** What the sports cars come in: nobody buys one of those in beige */
export const LOUD_PAINTS = ['#d11a1f', '#f2b705', '#0b6fd6', '#ff5a1f', '#12a05c', '#ecebe6', '#15161a', '#6a2bd9', '#c9ccd2'];

export type Car = {
  type: number;
  paint: number;
  route: number;
  /** distance along the route, and which way along it (1 or −1) */
  d: number;
  dir: 1 | -1;
  /** the next point of the route it will reach */
  next: number;
  /** metres right of the route's middle */
  lane: number;
  speed: number;
  cruise: number;
  /** the junction coming up (a point on this route, or −1) and the way
      it'll take there */
  junction: number;
  junctionRoute: number;
  plan: Way | null;
  /** −1 left, 1 right, 0 not signalling; and seconds to keep it on after the turn */
  signal: number;
  signalHold: number;
  /** where it is (easing after the route, so lane changes and turns are smooth) */
  x: number;
  z: number;
  y: number;
  /** facing: 0 is +z (as the models are built), and nose up */
  yaw: number;
  pitch: number;
  /** how fast it's turning, rad/s; the front wheels' angle; metres rolled */
  yawRate: number;
  steer: number;
  rolled: number;
  /** the body on its springs: nose down (+) under braking, and leaning out of a turn */
  dive: number;
  lean: number;
  braking: boolean;
  /** seconds of hazard lights left, after a knock */
  hazard: number;
  /** a shove from being run into, m/s, fading */
  kx: number;
  kz: number;
  /** metres from the player, last frame */
  far: number;
  /** seconds held up by someone in the road (negative: just honked) */
  wait: number;
  /** taken: you're driving it (carjack.ts moves it, not the traffic), or
      you got out and left it where it stopped, nobody at the wheel */
  driven: boolean;
  parked: boolean;
  /** pulled over to the kerb for someone coming far too fast, 0 … 1 */
  shy: number;
};

/** The cars on the roads now (Traffic.tsx fills and drives this) */
export const cars: Car[] = [];

const p = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;
const tp = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;

/** Where on the road a car wants to be: on its line, in its lane */
function target(net: Network, c: Car, out: Point) {
  const r = net.routes[c.route];
  pointOn(r, c.d, out);
  const fx = out.ux * c.dir;
  const fz = out.uz * c.dir;
  // (pulled over, its near side to the kerb)
  const lane = c.lane + c.shy * Math.max(0, Math.min(1.5, r.half - CAR_TYPES[c.type].wid / 2 - 0.15 - c.lane));
  out.x += -fz * lane;
  out.z += fx * lane;
  return out;
}

function cruiseFor(half: number, type: number) {
  const base = half >= 5 ? 13.5 : half >= 3.5 ? 11 : 8;
  return base * (0.85 + Math.random() * 0.25) * (type === BUS ? 0.85 : type >= SPORTS ? 1.15 : 1);
}

function laneFor(half: number) {
  if (half >= 6) return Math.random() < 0.5 ? half * 0.25 : half * 0.7;
  if (half >= 3.5) return half * 0.5;
  return Math.min(1.2, half * 0.5);
}

/** Put a car down at a spot on the road network */
export function placeCar(c: Car, net: Network, route: number, d: number) {
  const r = net.routes[route];
  c.route = route;
  c.d = d;
  c.dir = Math.random() < 0.5 ? 1 : -1;
  pointOn(r, d, p);
  c.next = c.dir > 0 ? p.seg + 1 : p.seg;
  const wide = r.half >= 4;
  const roll = Math.random();
  c.type = wide && roll < 0.08 ? BUS : roll < 0.2 ? 3 : roll < 0.48 ? 2 : roll < 0.68 ? 1 : 0;
  if (roll > 1 - RARE) {
    let k = (1 - roll) / RARE;
    c.type = SPORTS;
    for (const share of SHARE) {
      if (k < share || c.type === CAR_TYPES.length - 1) break;
      k -= share;
      c.type++;
    }
  }
  c.paint = c.type === BUS ? 0 : Math.floor(Math.random() * (c.type >= SPORTS ? LOUD_PAINTS : PAINTS).length);
  c.lane = laneFor(r.half);
  c.cruise = cruiseFor(r.half, c.type);
  c.speed = c.cruise * 0.6;
  c.junction = -1;
  c.plan = null;
  c.signal = 0;
  c.signalHold = 0;
  target(net, c, p);
  c.x = p.x;
  c.z = p.z;
  c.y = r.bridge ? floorAt(p.x, p.z).y : floorAt(p.x, p.z, groundAt(p.x, p.z) + 0.5).y;
  c.yaw = Math.atan2(p.ux * c.dir, p.uz * c.dir);
  c.pitch = 0;
  c.yawRate = c.steer = c.dive = c.lean = 0;
  c.hazard = 0;
  c.kx = c.kz = 0;
  c.braking = false;
  c.driven = c.parked = false;
  c.shy = 0;
}

export function newCar(): Car {
  return {
    type: 0,
    paint: 0,
    route: 0,
    d: 0,
    dir: 1,
    next: 1,
    lane: 1,
    speed: 0,
    cruise: 10,
    junction: -1,
    junctionRoute: -1,
    plan: null,
    signal: 0,
    signalHold: 0,
    x: 0,
    z: 0,
    y: 0,
    yaw: 0,
    pitch: 0,
    yawRate: 0,
    steer: 0,
    rolled: Math.random() * 10,
    dive: 0,
    lean: 0,
    braking: false,
    hazard: 0,
    wait: 0,
    kx: 0,
    kz: 0,
    far: 0,
    driven: false,
    parked: false,
    shy: 0,
  };
}

/** The way into point v of a route going `dir`, as a vector */
function wayIn(r: Route, v: number, dir: 1 | -1): [number, number, number] {
  const prev = v - dir;
  if (prev < 0 || prev >= r.pts.length) return [0, 0, 1];
  const x = r.pts[v][0] - r.pts[prev][0];
  const z = r.pts[v][1] - r.pts[prev][1];
  return [x, z, Math.hypot(x, z) || 1];
}

/** The ways on from point v (not sharply back the way it came), and a pick:
    mostly the straightest, sometimes any */
function chooseWay(net: Network, route: number, v: number, dir: 1 | -1): Way | null {
  const [inX, inZ, inLen] = wayIn(net.routes[route], v, dir);
  const ways = waysOn(net, route, v, dir).filter((w) => (w.ux * inX + w.uz * inZ) / inLen > -0.35);
  if (!ways.length) return null;
  if (Math.random() >= 0.6) return ways[Math.floor(Math.random() * ways.length)];
  let best = ways[0];
  let bestDot = -2;
  for (const w of ways) {
    const dot = (w.ux * inX + w.uz * inZ) / inLen;
    if (dot > bestDot) {
      bestDot = dot;
      best = w;
    }
  }
  return best;
}

/** How sharply a way turns off the road coming into point v: radians,
    + to the right */
function turnOf(r: Route, v: number, dir: 1 | -1, w: Way): number {
  const [inX, inZ, inLen] = wayIn(r, v, dir);
  return Math.atan2((inX * w.uz - inZ * w.ux) / inLen, (inX * w.ux + inZ * w.uz) / inLen);
}

/** The next point ahead (within `range` m) where the car must choose a way
    or turn round, and how far off it is */
function junctionAhead(r: Route, c: Car, range: number): [number, number] | null {
  for (let v = c.next; v >= 0 && v < r.pts.length; v += c.dir) {
    const dist = (r.cum[v] - c.d) * c.dir;
    if (dist > range) return null;
    if (r.joins[v].length || v === 0 || v === r.pts.length - 1) return [v, dist];
  }
  return null;
}

/** Carry a car along its route by `dist` metres, taking the way it planned
    at a junction */
function advance(net: Network, c: Car, dist: number) {
  for (let guard = 0; dist > 0 && guard < 8; guard++) {
    const r = net.routes[c.route];
    const at = r.cum[c.next];
    const gap = (at - c.d) * c.dir;
    if (gap > dist) {
      c.d += c.dir * dist;
      return;
    }
    c.d = at;
    dist -= Math.max(0, gap);
    const planned = c.plan && c.junction === c.next && c.junctionRoute === c.route;
    const pick = planned ? c.plan : r.joins[c.next].length || c.next === 0 || c.next === r.pts.length - 1 ? chooseWay(net, c.route, c.next, c.dir) : null;
    c.plan = null;
    c.junction = -1;
    if (!pick) {
      if (c.next === 0 || c.next === r.pts.length - 1 || r.joins[c.next].length) {
        // a dead end: turn round
        c.dir = c.dir > 0 ? -1 : 1;
        c.next = c.next + c.dir;
        c.speed = Math.min(c.speed, 3);
        return;
      }
      c.next += c.dir;
      continue;
    }
    if (c.signal) c.signalHold = 1.2;
    if (pick.route !== c.route) {
      const nr = net.routes[pick.route];
      c.route = pick.route;
      c.lane = laneFor(nr.half);
      c.cruise = cruiseFor(nr.half, c.type);
    }
    c.dir = pick.dir;
    c.d = net.routes[c.route].cum[pick.vertex];
    c.next = pick.vertex + pick.dir;
  }
}

/** Others in the road ahead of a car that it should stop for (the player,
    people) */
export type Hazard = { x: number; z: number; you?: boolean; vx?: number; vz?: number };

/** Going faster than this at a car, m/s, and it gets out of your way: it
    sees you this many seconds off, pulls in to the kerb and slows down */
export const TOO_FAST = 26;
const SEEN = 2.6;

/** Whether something going (vx, vz) at (x, z) is about to come past a car
    within a lane of it, fast */
function bearingDown(c: Car, b: Hazard): boolean {
  if (!b.vx && !b.vz) return false;
  const vx = b.vx! - Math.sin(c.yaw) * c.speed;
  const vz = b.vz! - Math.cos(c.yaw) * c.speed;
  const v2 = vx * vx + vz * vz;
  const dx = c.x - b.x;
  const dz = c.z - b.z;
  const t = (dx * vx + dz * vz) / v2;
  return t > 0 && t < SEEN && Math.hypot(dx - vx * t, dz - vz * t) < 4;
}

/* Horns: only ever at the player, not before they've stood in the way a
   while, and never more than one anywhere every few seconds */
const HORN_AFTER = 2.6;
const HORN_GAP = 9;
let hornClock = HORN_GAP;

/** One frame of driving for every car. `blockers` are people and the player. */
export function driveCars(dt: number, blockers: Hazard[]) {
  if (dt <= 0) return;
  hornClock += dt;
  const net = network(true);
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    // one you're driving, or left parked, isn't the traffic's to move
    if (c.driven || c.parked) {
      c.hazard = Math.max(0, c.hazard - dt);
      continue;
    }
    const type = CAR_TYPES[c.type];
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);

    /* how fast it would like to go: its cruise, less for a bend coming up */
    const r = net.routes[c.route];
    pointOn(r, c.d, p);
    pointOn(r, c.d + c.dir * 14, tp);
    const bend = Math.acos(Math.max(-1, Math.min(1, p.ux * tp.ux + p.uz * tp.uz)));
    let want = c.cruise * Math.max(0.35, 1 - bend * 0.9);

    /* the junction coming up: pick the way early, signal, and brake down
       (at a comfortable 2.5 m/s²) to what the turn can be taken at */
    const j = junctionAhead(r, c, 60);
    if (j && (j[0] !== c.junction || c.junctionRoute !== c.route)) {
      c.junction = j[0];
      c.junctionRoute = c.route;
      c.plan = chooseWay(net, c.route, j[0], c.dir);
    }
    c.signal = 0;
    if (j) {
      const turn = c.plan ? turnOf(r, j[0], c.dir, c.plan) : Math.PI;
      const sharp = Math.abs(turn);
      if (sharp > 0.45 && j[1] < 40 && c.plan) c.signal = turn > 0 ? 1 : -1;
      const through = sharp < 0.25 ? want : sharp < 1.2 ? 6.5 : sharp < 2.4 ? 4.2 : 2.5;
      want = Math.min(want, Math.sqrt(through * through + 2 * 2.5 * Math.max(0, j[1] - 2)));
    }
    if (c.signalHold > 0) {
      c.signalHold -= dt;
      if (!c.signal && c.signalHold > 0) c.signal = c.lean > 0 ? -1 : 1;
    }

    if (c.far < 400) {
      /* the car ahead, and anyone crossing in front */
      for (let k = 0; k < cars.length; k++) {
        if (k === i) continue;
        const o = cars[k];
        const dx = o.x - c.x;
        const dz = o.z - c.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const ahead = dx * fx + dz * fz;
        if (ahead <= 0 || ahead > 26) continue;
        const side = Math.abs(dx * fz - dz * fx);
        const same = Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz;
        const gap = ahead - (type.len + CAR_TYPES[o.type].len) / 2;
        if (side < 1.9 && same > 0.3) want = Math.min(want, Math.max(0, o.speed + (gap - 3.5) * 0.8));
        // crossing (not oncoming in the other lane): the first of the two goes
        else if (side < 3 && Math.abs(same) < 0.7 && k < i && gap < 9) want = Math.min(want, Math.max(0, (gap - 2) * 0.7));
      }
      /* people (and the player) in the road; stood there long, they get honked at */
      let held = false;
      let you = false;
      let shy = false;
      for (const b of blockers) {
        if (b.vx !== undefined && !shy && bearingDown(c, b)) shy = true;
        const dx = b.x - c.x;
        const dz = b.z - c.z;
        if (Math.abs(dx) > 24 || Math.abs(dz) > 24) continue;
        const ahead = dx * fx + dz * fz;
        if (ahead <= 0 || ahead > 18) continue;
        const side = Math.abs(dx * fz - dz * fx);
        if (side < type.wid / 2 + 0.9) {
          want = Math.min(want, Math.max(0, (ahead - type.len / 2 - 2.2) * 0.9));
          held ||= ahead < 12;
          you ||= !!b.you && ahead < 12;
        }
      }
      if (shy) want = Math.min(want, c.cruise * 0.45);
      c.shy += ((shy ? 1 : 0) - c.shy) * (1 - Math.exp(-dt * (shy ? 6 : 1.1)));
      c.wait += dt;
      if (!(held && you && c.speed < 1.2) && c.wait > 0) c.wait = 0;
      if (c.wait > HORN_AFTER && c.far < 60 && hornClock > HORN_GAP) {
        sfx('horn', c.x, c.y + 1, c.z, c.type === BUS ? 2 : 1);
        hornClock = 0;
        c.wait = -14 - (i % 5);
      }
    }

    /* speed up gently, brake harder; the body pitches on its springs */
    const before = c.speed;
    c.braking = want < c.speed - 0.3;
    c.speed += Math.max(-7 * dt, Math.min(2.6 * dt, want - c.speed));
    c.speed = Math.max(0, c.speed);
    const accel = (c.speed - before) / dt;
    c.dive += (Math.max(-0.035, Math.min(0.045, -accel * 0.0065)) - c.dive) * Math.min(1, dt * 5);
    advance(net, c, c.speed * dt);
    c.rolled += c.speed * dt;

    /* follow the road, easing into the lane (and back from a knock) */
    target(net, c, p);
    const px = c.x;
    const pz = c.z;
    c.x += (p.x - c.x) * Math.min(1, dt * 4) + c.kx * dt;
    c.z += (p.z - c.z) * Math.min(1, dt * 4) + c.kz * dt;
    c.kx *= Math.exp(-dt * 3);
    c.kz *= Math.exp(-dt * 3);
    const mx = c.x - px;
    const mz = c.z - pz;
    const yaw0 = c.yaw;
    if (mx * mx + mz * mz > 1e-5 && Math.hypot(c.kx, c.kz) < 1) {
      const yaw = Math.atan2(mx, mz);
      c.yaw += Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw)) * Math.min(1, dt * 7);
    }
    c.yawRate += ((c.yaw - yaw0) / dt - c.yawRate) * Math.min(1, dt * 6);
    // front wheels at the angle that makes this turn (a bicycle model), body leaning out
    const steer = c.speed > 0.5 ? Math.atan((type.wheelbase * c.yawRate) / c.speed) : c.steer;
    c.steer += (Math.max(-0.6, Math.min(0.6, steer)) - c.steer) * Math.min(1, dt * 8);
    c.lean += (Math.max(-0.06, Math.min(0.06, c.speed * c.yawRate * (c.type >= SPORTS ? 0.003 : c.type >= 3 ? 0.011 : 0.008))) - c.lean) * Math.min(1, dt * 4);
    c.hazard = Math.max(0, c.hazard - dt);

    /* on the road surface, nose up or down with the hill (close by only) */
    if (c.far < 450) {
      const f = floorAt(c.x, c.z, c.y + 0.9).y;
      c.y += (f - c.y) * Math.min(1, dt * 10);
      const half = type.wheelbase / 2;
      const fy = floorAt(c.x + fx * half, c.z + fz * half, c.y + 0.9).y;
      const by = floorAt(c.x - fx * half, c.z - fz * half, c.y + 0.9).y;
      c.y = Math.max(c.y, (fy + by) / 2 - 0.02);
      c.pitch += (Math.atan2(fy - by, 2 * half) - c.pitch) * Math.min(1, dt * 8);
    }
  }
}

/** Bring a car that's wandered far off back to the roads near (x, z), out of
    sight; false if no room was found this time */
export function recycleCar(c: Car, x: number, z: number, unseen: (x: number, z: number) => boolean): boolean {
  const net = network(true);
  const spot = spotAround(net, x, z, 220, 560, (s) => unseen(s.x, s.z) && !cars.some((o) => o !== c && Math.hypot(o.x - s.x, o.z - s.z) < 14));
  if (!spot) return false;
  placeCar(c, net, spot.route, spot.d);
  return true;
}

/** The car a body of radius r at (x, z), feet at y, would be inside, if any
    (but never `skip`: the car you're driving doesn't stop itself) */
export function carAt(x: number, z: number, r: number, y: number, skip: Car | null = null): Car | null {
  for (const c of cars) {
    if (c === skip) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
    const t = CAR_TYPES[c.type];
    if (y > c.y + t.clear + t.bodyH + t.cabinH || y < c.y - 1.5) continue;
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const ahead = dx * fx + dz * fz;
    const side = dx * fz - dz * fx;
    if (Math.abs(ahead) < t.len / 2 + r && Math.abs(side) < t.wid / 2 + r) return c;
  }
  return null;
}

/** The shortest way out of any car a circle of radius `r` at (x, z) is
    inside, as a shove [dx, dz] (or null if it's clear): out through the
    nearer side or end, but never into a wall (`ok` says where it may go) */
export function outOfCars(x: number, z: number, r: number, y: number, ok: (x: number, z: number) => boolean, skip: Car | null = null): [number, number] | null {
  const c = carAt(x, z, r, y, skip);
  if (!c) return null;
  const t = CAR_TYPES[c.type];
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const dx = x - c.x;
  const dz = z - c.z;
  const ahead = dx * fx + dz * fz;
  const side = dx * fz - dz * fx;
  const gap = 0.04;
  const ways: [number, number, number][] = [];
  for (const sgn of [1, -1]) {
    const s = sgn * (t.wid / 2 + r + gap) - side;
    ways.push([Math.abs(s), fz * s, -fx * s]);
    const a = sgn * (t.len / 2 + r + gap) - ahead;
    ways.push([Math.abs(a), fx * a, fz * a]);
  }
  ways.sort((p, q) => p[0] - q[0]);
  for (const [, ox, oz] of ways) if (ok(x + ox, z + oz) && !carAt(x + ox, z + oz, r, y, skip)) return [ox, oz];
  return null;
}

/** The hardest a car's hit counts for, m/s */
const HARDEST = 38;

/** Run into a car at (vx, vz) m/s: it's shoved, stops, and puts its hazards on */
export function bumpCar(c: Car, vx: number, vz: number) {
  if (c.hazard > 3.6) return; // one knock at a time
  // (no harder than anything but a sports car could: it isn't knocked into the river)
  const k = (c.type === BUS ? 0.05 : 0.22) * Math.min(1, HARDEST / Math.max(1, Math.hypot(vx, vz)));
  c.kx += vx * k;
  c.kz += vz * k;
  c.speed *= 0.3;
  c.hazard = 4;
}
