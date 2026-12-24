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
import { SMASH_SPEED, clearOfBuildings, floorAt, groundAt, postAt, smash } from './world';
import { network, pointOn, spotAround, waysOn, type Network, type Point, type Route, type Way } from './routes';
import { CAR_BODIES, CAR_SIZE, type CarBody } from './sportsCars';
import { rebound, wayOut, type Rolling } from './rebound';
import { knock, newHarm, showCrash, type Harm } from './harm';
import { backToLane, driveInTown, laneTarget, lookRound, nudge, type InTown } from './cityTraffic';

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
  /** knocked loose: sliding (kx, kz), m/s, and turning, rad/s, till its
      tyres bite and it stops; off the ground, how high and how fast up */
  loose: boolean;
  kx: number;
  kz: number;
  kw: number;
  hop: number;
  vy: number;
  /** finding its way back to its lane after that, 0 … 1 (it's there, or never will be) */
  back: number;
  /** nose up to a wall on its way there: reversing out, for this much longer (s) */
  reversing: number;
  /** how sharply it's making for its lane, since (1 … 0: straight across the road to it, easing back to a gentle slant) */
  tight: number;
  /** what running into things has done to it (nothing yet: none) */
  harm: Harm | null;
  /** its ride's moving it this frame, not the traffic (carjack.ts) */
  held: boolean;
  /** over and above the traffic (what's left of your own car): it goes for good */
  extra: boolean;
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
  /** driving in a city, on its streets (cityTraffic.ts), and not on the campus's */
  town?: InTown | null;
};

/** The cars on the roads now (Traffic.tsx fills and drives this) */
export const cars: Car[] = [];

const p = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;
const tp = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;

/** Where on the road a car wants to be: on its line, in its lane */
function target(net: Network, c: Car, out: Point) {
  if (c.town) return laneTarget(c, out);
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

/** What sort of car, and its paint: a bus only where it's `wide` enough */
export function pickType(c: Car, wide: boolean) {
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
}

/** Good as new, with nothing on its mind */
export function freshCar(c: Car) {
  c.town = null;
  c.junction = -1;
  c.plan = null;
  c.signal = 0;
  c.signalHold = 0;
  c.pitch = 0;
  c.yawRate = c.steer = c.dive = c.lean = 0;
  c.hazard = 0;
  c.kx = c.kz = c.kw = c.hop = c.vy = 0;
  c.loose = c.held = c.extra = false;
  c.back = 1;
  c.reversing = c.tight = 0;
  c.harm = null;
  c.braking = false;
  c.driven = c.parked = false;
  c.shy = 0;
}

/** Put a car down at a spot on the road network */
export function placeCar(c: Car, net: Network, route: number, d: number) {
  const r = net.routes[route];
  c.route = route;
  c.d = d;
  c.dir = Math.random() < 0.5 ? 1 : -1;
  pointOn(r, d, p);
  c.next = c.dir > 0 ? p.seg + 1 : p.seg;
  pickType(c, r.half >= 4);
  c.lane = laneFor(r.half);
  c.cruise = cruiseFor(r.half, c.type);
  c.speed = c.cruise * 0.6;
  freshCar(c);
  target(net, c, p);
  c.x = p.x;
  c.z = p.z;
  c.y = r.bridge ? floorAt(p.x, p.z).y : floorAt(p.x, p.z, groundAt(p.x, p.z) + 0.5).y;
  c.yaw = Math.atan2(p.ux * c.dir, p.uz * c.dir);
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
    loose: false,
    kx: 0,
    kz: 0,
    kw: 0,
    hop: 0,
    vy: 0,
    back: 1,
    reversing: 0,
    tight: 0,
    harm: null,
    held: false,
    extra: false,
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
  if (c.town) return nudge(c, dist);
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

/** People (and the player) in the road in front of a car: how fast it can go
    for them, of what it would (`want`). Stood there long, they get honked at;
    and it pulls over for somebody coming far too fast. */
export function forPeople(c: Car, i: number, type: CarType, fx: number, fz: number, dt: number, blockers: Hazard[], want: number): number {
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
  return want;
}

/** One frame of driving for every car. `blockers` are people and the player. */
export function driveCars(dt: number, blockers: Hazard[]) {
  if (dt <= 0) return;
  hornClock += dt;
  const net = network(true);
  lookRound();
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    // one you're driving, or left parked, isn't the traffic's to move
    // (but knocked loose, anything slides)
    if (c.driven || c.held || c.parked || c.loose) {
      if (c.loose && !c.driven && !c.held) slide(net, c, dt);
      c.held = false;
      c.hazard = Math.max(0, c.hazard - dt);
      continue;
    }
    const type = CAR_TYPES[c.type];
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    if (c.town) {
      if (c.back >= 1) driveInTown(c, i, dt, blockers);
      else {
        // (knocked off its way: gently back to it)
        const want = forPeople(c, i, type, fx, fz, dt, blockers, c.hazard > 2 ? 0 : c.reversing > 0 ? BACKS_OUT : Math.min(c.cruise, 4.5));
        c.braking = want < c.speed - 0.3;
        c.speed = Math.max(0, c.speed + Math.max(-7 * dt, Math.min(2.6 * dt, want - c.speed)));
        c.rolled += c.speed * dt;
        rejoin(net, c, type, dt);
        if (c.far < 450) sit(c, type, fx, fz, dt);
        c.hazard = Math.max(0, c.hazard - dt);
      }
      continue;
    }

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
      want = forPeople(c, i, type, fx, fz, dt, blockers, want);
    }

    /* speed up gently, brake harder; the body pitches on its springs */
    const before = c.speed;
    // (shaken up: a moment before it's off again, and gently at first)
    if (c.back < 1) want = c.hazard > 2 ? 0 : c.reversing > 0 ? BACKS_OUT : Math.min(want, 4.5);
    c.braking = want < c.speed - 0.3;
    c.speed += Math.max(-7 * dt, Math.min(2.6 * dt, want - c.speed));
    c.speed = Math.max(0, c.speed);
    const accel = (c.speed - before) / dt;
    c.dive += (Math.max(-0.035, Math.min(0.045, -accel * 0.0065)) - c.dive) * Math.min(1, dt * 5);
    c.rolled += c.speed * dt;
    if (c.back < 1) {
      rejoin(net, c, type, dt);
      if (c.far < 450) sit(c, type, fx, fz, dt);
      c.hazard = Math.max(0, c.hazard - dt);
      continue;
    }
    advance(net, c, c.speed * dt);

    /* follow the road, easing into the lane (and back from a knock) */
    target(net, c, p);
    const px = c.x;
    const pz = c.z;
    c.x += (p.x - c.x) * Math.min(1, dt * 4);
    c.z += (p.z - c.z) * Math.min(1, dt * 4);
    const mx = c.x - px;
    const mz = c.z - pz;
    const yaw0 = c.yaw;
    if (mx * mx + mz * mz > 1e-5) {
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
    if (c.far < 450) sit(c, type, fx, fz, dt);
  }
}

/** Seconds it'll spend trying to get back on the road before it's left where it is */
const GIVES_UP = 14;

/** how fast it reverses off a wall it's come up against (m/s), and for how long at a time (s) */
const BACKS_OUT = 2.2;
const BACKING = 1.7;
/** and how long after that it's still swinging its nose out toward the road (s): the way it was going there's a wall */
const SWINGS_OUT = 5;

/** Knocked off its line: driven back to it, steering for a point a little way
    along its lane, round in a circle first if it's been left facing the wrong
    way, and backing up and having another go if there's a wall in its way */
function rejoin(net: Network, c: Car, t: CarType, dt: number) {
  target(net, c, p);
  const off = Math.hypot(p.x - c.x, p.z - c.z);
  const [ux, uz] = [p.ux * c.dir, p.uz * c.dir];
  // (far enough along that it can't be stuck going round and round it)
  const far = (5 + Math.min(4, off * 1.2)) * (1 - 0.8 * c.tight);
  const past = (c.x - p.x) * ux + (c.z - p.z) * uz;
  const ax = p.x + ux * (far + Math.max(0, past)) - c.x;
  const az = p.z + uz * (far + Math.max(0, past)) - c.z;
  const turn = Math.atan2(ax, az) - c.yaw;
  const err = Math.atan2(Math.sin(turn), Math.cos(turn));
  // (the wheels the other way in reverse: it comes round to the same side)
  const gear = c.reversing > 0 ? -1 : 1;
  const steer = gear * Math.max(-0.62, Math.min(0.62, err * 1.4));
  c.steer += (steer - c.steer) * Math.min(1, dt * 5);
  c.yawRate = (gear * c.speed * Math.tan(c.steer)) / t.wheelbase;
  c.yaw += c.yawRate * dt;
  c.lean += (0 - c.lean) * Math.min(1, dt * 4);
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const nose = t.len / 2 - t.wid / 2;
  // (whichever end's going first: a wall in front of it, it stops and changes gear)
  if (gear < 0) c.rolled -= 2 * c.speed * dt;
  const walled = c.speed > 0.3 && !clearOfBuildings(c.x + fx * nose * gear, c.z + fz * nose * gear, t.wid / 2 - 0.3, c.y);
  c.reversing = walled ? (gear > 0 ? BACKING : 0) : Math.max(0, c.reversing - dt);
  if (walled && gear > 0) c.tight = 1;
  else if (c.reversing === 0) c.tight = Math.max(0, c.tight - dt / SWINGS_OUT);
  if (walled || (gear < 0 && c.reversing === 0)) c.speed = 0;
  c.x += fx * gear * c.speed * dt;
  c.z += fz * gear * c.speed * dt;
  // (it's as far along the road as it's got, not as far as it's driven)
  advance(net, c, Math.min(1.5 * c.speed * dt + 0.01, Math.max(0, past)));
  if (off < 0.45 && fx * ux + fz * uz > 0.95) c.back = 1;
  else if (c.hazard < 2) c.back += dt / GIVES_UP;
  if (c.back > 1) {
    c.back = 1;
    c.parked = true;
    c.speed = 0;
  }
}

/** On whatever's under it, nose up or down with it */
export function sit(c: Car, type: CarType, fx: number, fz: number, dt: number) {
  const at = c.y - c.hop;
  const f = floorAt(c.x, c.z, at + 0.9).y;
  let y = at + (f - at) * Math.min(1, dt * 10);
  const half = type.wheelbase / 2;
  const fy = floorAt(c.x + fx * half, c.z + fz * half, y + 0.9).y;
  const by = floorAt(c.x - fx * half, c.z - fz * half, y + 0.9).y;
  y = Math.max(y, (fy + by) / 2 - 0.02);
  c.y = y + c.hop;
  c.pitch += (Math.atan2(fy - by, 2 * half) - c.pitch) * Math.min(1, dt * 8);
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

/* --- Knocked about ------------------------------------------------------------------- */

/** What they weigh, kg, and how much more than a sedan it takes to break them */
const MASS = [1450, 1200, 2000, 2300, 11000, 1500, 1400, 1450, 1500];
const TOUGH = [1, 0.95, 1.25, 1.35, 2.6, 1, 1, 1, 1];
export const massOf = (type: number) => MASS[type] ?? 1450;
export const toughOf = (type: number) => TOUGH[type] ?? 1;

/** The hardest two meet, as far as either is concerned, m/s: past this, the rest just goes out of the one that hit */
export const HARDEST = 24;
/** Shoved less than this, it stays on its way */
const JUST_A_TOUCH = 0.6;

/** A car as something rolling along, to run into (rebound.ts) */
export function rollingOf(c: Car): Rolling {
  const t = CAR_TYPES[c.type];
  return { x: c.x, z: c.z, vx: Math.sin(c.yaw) * c.speed + c.kx, vz: Math.cos(c.yaw) * c.speed + c.kz, w: c.kw, mass: massOf(c.type), len: t.len, wid: t.wid };
}

/** A car's speeds after something ran into it: knocked loose, if it was more than a touch, with its hazards on */
export function sendOff(c: Car, after: Rolling, dv: number) {
  if (dv < JUST_A_TOUCH && !c.loose) return;
  const f = c.driven || c.held ? c.speed : 0;
  // (one with its own ride has the rest of its speed there: this is what's on top)
  c.kx = after.vx - Math.sin(c.yaw) * f;
  c.kz = after.vz - Math.cos(c.yaw) * f;
  c.kw = Math.max(-5, Math.min(5, after.w));
  if (!f) c.speed = 0;
  c.loose = true;
  if (dv > 1.5) c.hazard = 4;
}

/** What a knock of `dv` m/s at (px, pz) does to a car. Returns what it cost it (0 … 1). */
export function hurtCar(c: Car, dv: number, px: number, pz: number): number {
  const t = CAR_TYPES[c.type];
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const dx = px - c.x;
  const dz = pz - c.z;
  c.harm ??= newHarm(String(c.type));
  showCrash(px, c.y + 0.55, pz, c.kx, c.kz, dv);
  return knock(c.harm, dv, (dx * fx + dz * fz) / (t.len / 2), (dx * fz - dz * fx) / (t.wid / 2), toughOf(c.type));
}

const toward0 = (v: number, by: number) => Math.sign(v) * Math.max(0, Math.abs(v) - by);

/** A frame of a car knocked loose: over the ground on locked tyres (or
    through the air), into whatever's there, till it stops */
function slide(net: Network, c: Car, dt: number) {
  const t = CAR_TYPES[c.type];
  let fx = Math.sin(c.yaw);
  let fz = Math.cos(c.yaw);
  if (c.hop > 0 || c.vy > 0) {
    c.vy -= 13 * dt;
    c.hop += c.vy * dt;
    if (c.hop <= 0) {
      c.hop = 0;
      if (c.vy < -2.5) sfx('crash', c.x, c.y + 0.4, c.z, Math.min(1.2, -c.vy / 6));
      c.dive += c.vy * 0.012;
      c.vy = c.vy < -3 ? -c.vy * 0.22 : 0;
    }
  } else {
    // (tyres hold sideways better than they do along)
    const along = toward0(c.kx * fx + c.kz * fz, 6.5 * dt);
    const across = toward0(c.kx * fz - c.kz * fx, 8.5 * dt);
    c.kx = fx * along + fz * across;
    c.kz = fz * along - fx * across;
    c.kw = toward0(c.kw * Math.exp(-dt * 1.2), 2.2 * dt);
    c.rolled += along * dt;
  }
  c.dive += (0 - c.dive) * Math.min(1, dt * 5);
  c.lean += (Math.max(-0.09, Math.min(0.09, (c.kx * fz - c.kz * fx) * 0.012)) - c.lean) * Math.min(1, dt * 7);
  c.braking = true;
  c.signal = 0;

  const half = t.wid / 2;
  const reach = t.len / 2 - half;
  const ends = t.len > 8 ? [reach, reach / 3, -reach / 3, -reach] : [reach, 0, -reach];
  /** which of a car's ends would be in something, turned to `yaw` at (x, z), give or take `slack` */
  let slack = 0.1;
  // (looked for round the outside of each, and again further in: the corner of a building can come between the first lot)
  const clear = (x: number, z: number) => clearOfBuildings(x, z, half - slack, c.y) && clearOfBuildings(x, z, (half - slack) * 0.6, c.y);
  const walls = (x: number, z: number, yaw: number) => ends.find((a) => !clear(x + Math.sin(yaw) * a, z + Math.cos(yaw) * a));
  /** which of them has its middle in one */
  const deep = (x: number, z: number) => ends.find((a) => !clearOfBuildings(x + Math.sin(c.yaw) * a, z + Math.cos(c.yaw) * a, 0, c.y));
  // (already touching: it may stay as close as it is, no closer. In it: out it comes, and not on in)
  while (slack < 0.3 && walls(c.x, c.z, c.yaw) !== undefined) slack += 0.05;
  if (c.kw && walls(c.x, c.z, c.yaw) === undefined && walls(c.x, c.z, c.yaw + c.kw * dt) !== undefined) c.kw *= -0.3;
  c.yaw += c.kw * dt;
  fx = Math.sin(c.yaw);
  fz = Math.cos(c.yaw);

  const v = Math.hypot(c.kx, c.kz);
  const n = Math.max(1, Math.ceil((v * dt) / 0.35));
  for (let i = 0; i < n; i++) {
    const dx = (c.kx * dt) / n;
    const dz = (c.kz * dt) / n;
    const stuck = walls(c.x, c.z, c.yaw) !== undefined;
    const a = !stuck ? walls(c.x + dx, c.z + dz, c.yaw) : deep(c.x, c.z) === undefined ? deep(c.x + dx, c.z + dz) : undefined;
    if (a !== undefined) {
      // into a wall: back off it, the way it's facing as near as we know
      const alongX = walls(c.x + dx, c.z, c.yaw) === undefined;
      const alongZ = !alongX && walls(c.x, c.z + dz, c.yaw) === undefined;
      const lost = alongX ? Math.abs(c.kz) : alongZ ? Math.abs(c.kx) : v;
      if (!alongX) c.kx *= -0.35;
      if (!alongZ) c.kz *= -0.35;
      c.kw *= 0.6;
      if (lost > 1.5) {
        sfx('crash', c.x, c.y + 0.6, c.z, lost / 14);
        hurtCar(c, lost * 1.3, c.x + fx * a + (dx / (v * dt)) * n * half, c.z + fz * a + (dz / (v * dt)) * n * half);
      }
      break;
    }
    let held = false;
    if (!stuck)
      for (const e of ends) {
        const cx = c.x + dx + fx * e;
        const cz = c.z + dz + fz * e;
        const post = postAt(cx, cz, half, c.y);
        if (!post) continue;
        const now = Math.hypot(c.kx, c.kz);
        if (now >= SMASH_SPEED * 0.8 && smash(post, c.kx, c.kz)) {
          c.kx *= 0.85;
          c.kz *= 0.85;
          continue;
        }
        // off a trunk or a post it can't knock down
        const ox = cx - post.x;
        const oz = cz - post.z;
        const o = Math.hypot(ox, oz) || 1;
        const into = (c.kx * ox + c.kz * oz) / o;
        if (into >= 0) continue;
        c.kx -= (1.3 * into * ox) / o;
        c.kz -= (1.3 * into * oz) / o;
        c.kw += Math.sign(e) * into * ((ox * fz - oz * fx) / o) * -0.08;
        if (into < -1.5) hurtCar(c, -into, post.x, post.z);
        held = true;
        break;
      }
    if (held) break;
    c.x += dx;
    c.z += dz;
    if (shunt(c, ends, half)) break;
  }
  if (c.far < 450) sit(c, t, fx, fz, dt);

  if (c.hop > 0 || c.vy > 0 || Math.hypot(c.kx, c.kz) > 0.15 || Math.abs(c.kw) > 0.08) return;
  c.loose = false;
  c.kx = c.kz = c.kw = c.vy = 0;
  if (c.parked) return;
  /* back to its lane: from the nearest part of the road it was on */
  if (c.town) backToLane(c);
  else nearestOnRoad(net, c);
  c.back = 0;
  c.reversing = c.tight = 0;
  target(net, c, tp);
  // (too far off it, or something in the way: there it stays)
  const off = Math.hypot(tp.x - c.x, tp.z - c.z);
  if (off > 9 || (off > 3 && !clearOfBuildings((tp.x + c.x) / 2, (tp.z + c.z) / 2, half, c.y))) c.parked = true;
}

/** The nearest part of the stretch of road it was on, to go back to */
function nearestOnRoad(net: Network, c: Car) {
  const r = net.routes[c.route];
  const a = r.cum[Math.max(0, Math.min(r.cum.length - 1, c.next - c.dir))];
  const b = r.cum[c.next];
  let best = Infinity;
  let d = c.d;
  for (let k = 0; k <= 24; k++) {
    const q = a + ((b - a) * k) / 24;
    pointOn(r, q, tp);
    const off = Math.hypot(tp.x - c.x, tp.z - c.z);
    if (off < best) {
      best = off;
      d = q;
    }
  }
  c.d = d;
}

/** Into another car, sliding: they knock each other off. True if it met one it was going into */
function shunt(c: Car, ends: number[], half: number): boolean {
  if (c.hop > 1.2) return false;
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  for (const e of ends) {
    const cx = c.x + fx * e;
    const cz = c.z + fz * e;
    const o = carAt(cx, cz, half - 0.05, c.y, c);
    if (!o || o.driven || o.held) continue; // (yours sees to it itself: drive.ts)
    const t = CAR_TYPES[o.type];
    const [nx, nz] = wayOut(o.x, o.z, o.yaw, t.len, t.wid, cx, cz);
    const px = cx - nx * half;
    const pz = cz - nz * half;
    const a = rollingOf(c);
    const b = rollingOf(o);
    const hit = rebound(a, b, nx, nz, px, pz, HARDEST);
    if (!hit) continue;
    sendOff(c, a, 9);
    sendOff(o, b, hit[1]);
    if (hit[0] > 1.5) {
      sfx('carHit', px, c.y + 0.6, pz, hit[0] / 10);
      hurtCar(c, hit[0], px, pz);
      hurtCar(o, hit[1], px, pz);
    }
    return true;
  }
  return false;
}
