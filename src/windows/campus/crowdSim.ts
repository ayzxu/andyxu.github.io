/* crowdSim — the people on campus: students walking the paths (keeping right,
   picking a way at each junction, stopping now and then to look at a
   phone), and little groups standing or sitting about on the lawns. They
   notice you: heads turn as you pass, and some wave. They're solid: they
   step round each other, you shoulder past them on foot (barge into one at
   a sprint and they stumble), and the ride hits them. Most who see it
   coming jump clear; anyone it hits at speed is thrown, lands sprawled on
   the ground, lies there a moment and gets up, then runs off or shakes a
   fist. A snowball makes them flinch, then run, shake a fist or throw one
   back. Walkers that end up far away are brought back somewhere out of
   sight nearer you. Out in a city they're brought there, and walk its
   pavements and cross at its corners (cityWalks.ts, cityCrowd.ts); a city's
   people who stay put are cityStay.ts's. Crowd.tsx draws them all. */

import type { Kit } from './kits';
import * as THREE from 'three';
import { LANDMARKS, clearOfBuildings, floorAt, groundAt, isFree, standAt } from './world';
import { network, pointOn, spotAround, waysOn, type Network, type Point, type Route } from './routes';
import { CAR_TYPES, carAt } from './trafficSim';
import type { PlayerState } from './runner';
import { sfx, type YellWord } from './sfx';
import type { Play } from './fieldPlay';
import type { Busk } from './busking';
import type { Aloft } from './wheelRiders';
import type { Limp } from './falls';
import type { Scrap } from './scrap';
import { fighting } from './scrapList';
import { anyClaimed, offTaken, onTaken, playersOnAreas } from './keepOff';
import { cityWalks, underfoot, type CityRoute } from './cityWalks';
import { newDog, type Dog } from './dogs';
import { ABOUT, canAppear, stepTown, town, townSpot, tramNear } from './cityCrowd';
import { walkSign } from './cityRoads';
import { carComing } from './cityTraffic';
import { sim } from './sim';
import { snowOut } from './snowy';

export const SKINS = ['#f3d6c1', '#eac0a0', '#d9a57f', '#c08a62', '#9b6744', '#77492f', '#55331f'];
export const HAIRS = ['#17120e', '#2b1d15', '#47301f', '#6a4a2c', '#a47a48', '#d3b27c', '#8c8c8c', '#7c321e'];
export const SHIRTS = [
  '#b51f2b', // Carnegie red
  '#c41230',
  '#2a2a2c',
  '#f1efe9',
  '#36598a',
  '#6c7e58',
  '#9a9a9a',
  '#c9a96b',
  '#7a2c3a',
  '#3d6b6b',
  '#e1b33d',
  '#5a4a8c',
  '#d6793b',
  '#1f2f4f',
  '#a8c3d6',
  '#e6e1d3',
];
export const PANTS = ['#2e3d5c', '#3c4d6e', '#1c1c1f', '#6b6458', '#b6a786', '#47474b', '#7a8ea7', '#2b2b30'];
export const PACKS = ['#202226', '#36506d', '#7c2a2a', '#4e5c39', '#8a7a5a', '#5a5a62', '#c45a2a'];
export const SHOES = ['#1b1b1d', '#f2f0ea', '#5b4636', '#3a3d44', '#c9c4b8'];

export type Look = {
  skin: number;
  hair: number;
  /** 0 short, 1 long, 2 bun, 3 beanie (in `hat` colour) */
  style: number;
  hat: number;
  shirt: number;
  /** sleeves to the wrist (a jacket or a sweater), or a T-shirt */
  sleeves: boolean;
  pants: number;
  /** shorts, not trousers */
  shorts: boolean;
  shoes: number;
  /** a backpack's colour, or −1 */
  pack: number;
  /** 1 is 1.75 m tall */
  size: number;
  /** which of the figures (humans.ts) they are, 0 … 1 */
  body: number;
  girth: number;
  /** a football kit over it (kits.ts): in a penalty shootout */
  kit?: Kit;
  /** dressed to run in */
  sporty?: boolean;
};

/** What someone's doing about you */
export const Act = { None: 0, Dodge: 1, Stagger: 2, Flee: 3, Shake: 4, Wave: 5, Throw: 6, Knocked: 7, Down: 8, GetUp: 9, /** hands up, and at you (scrap.ts) */ Fight: 10 } as const;
export type Act = (typeof Act)[keyof typeof Act];

export type Person = {
  /** walking the paths, or staying put standing or sitting */
  kind: 'walk' | 'stand' | 'sit';
  look: Look;
  route: number;
  d: number;
  dir: 1 | -1;
  next: number;
  /** metres right of the path's middle */
  lane: number;
  /** walking speed they like, and now; and how fast their legs are going
      (walking back to where they were counts) */
  stride: number;
  pace: number;
  gait: number;
  /** where the path puts them (eased), and where they are: plus any
      pushing about */
  rx: number;
  rz: number;
  ox: number;
  oz: number;
  vx: number;
  vz: number;
  x: number;
  z: number;
  y: number;
  /** off the ground, as when jumping clear or thrown */
  hop: number;
  vy: number;
  yaw: number;
  /** extra turn while spun round by a knock */
  spin: number;
  spinRate: number;
  /** knocked over: 0 upright … 1 flat on the ground; on their back (1) or front (−1) */
  fall: number;
  fallBack: number;
  /** the head turned toward you, radians */
  gaze: number;
  /** seconds stood still on the phone */
  pause: number;
  react: Act;
  reactT: number;
  /** a snowball thrown back: has it gone yet */
  thrown: boolean;
  /** the gait: phase of the stride */
  phase: number;
  /** for those staying put: where, facing which way */
  home: [number, number, number];
  /** they've seen you (so they wave once, not every frame) */
  met: boolean;
  /** whether they've seen the ride coming this time: unknown (−1), no, yes */
  notice: number;
  /** metres from the player, last frame */
  far: number;
  seed: number;
  /** a player on the fields: their spot is moved by fieldPlay.ts */
  play?: Play;
  /** playing music at a spot, or sat listening (busking.ts) */
  busk?: Busk;
  /** in a car of the Ferris wheel (wheelRiders.ts) */
  aloft?: Aloft;
  /** hit hard enough to go down, this frame: how fast by what (falls.ts lets go of them) */
  struck?: Struck | null;
  /** been hit, and what they're doing about it (scrap.ts) */
  scrap?: Scrap | null;
  /** rocked by a punch, while they're staggering from it: which way their head went, how hard (0 … 1), and from which way as they're stood */
  rocked?: { side: 1 | -1; hard: number; front: number } | null;
  /** a ragdoll, while they're one, and till they're up from it */
  limp?: Limp | null;
  /** out in a city: the path they're on is one of its (cityWalks.ts), not the campus's */
  city?: boolean;
  /** seconds stood at a kerb, looking both ways; and how many times it's looked and stayed there */
  wait?: number;
  kerb?: number;
  /** seconds held back by a car stood in their way */
  barred?: number;
  /** sat on a chair or a bench this high (m), and not on the ground */
  seat?: number;
  /** out with a dog (dogs.ts) */
  dog?: Dog;
};
/** What knocked someone over, going (vx, vz) m/s: what you're riding, you, a car, or being pulled out of a car's door */
export type Struck = { vx: number; vz: number; by: 'ride' | 'you' | 'car' | 'door' | 'kick'; /** kicked: how fast up, too */ up?: number };

/** Everyone on campus now (Crowd.tsx fills this and steps it) */
export const people: Person[] = [];
/** At most this many stand or sit about in groups, on top of the walkers */
export const GROUP_ROOM = 120;
/** How far a group keeps from the next (m, middle to middle) */
const GROUPS_APART = 6;

/** Snowballs thrown by people, for Snowballs.tsx to launch: from, velocity,
    and who threw it (so it doesn't hit them) */
export const throwsBack: { x: number; y: number; z: number; vx: number; vy: number; vz: number; by: Person }[] = [];

const GRAVITY = 9.81;

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const idx = (n: number) => Math.floor(Math.random() * n);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function randomLook(): Look {
  const style = Math.random() < 0.42 ? 1 : Math.random() < 0.2 ? 2 : Math.random() < 0.18 ? 3 : 0;
  return {
    skin: idx(SKINS.length),
    hair: Math.random() < 0.85 ? idx(5) : idx(HAIRS.length),
    style,
    hat: idx(SHIRTS.length),
    shirt: idx(SHIRTS.length),
    sleeves: Math.random() < 0.62,
    pants: idx(PANTS.length),
    shorts: Math.random() < 0.16,
    shoes: idx(SHOES.length),
    pack: Math.random() < 0.55 ? idx(PACKS.length) : -1,
    size: 0.92 + Math.random() * 0.15,
    body: Math.random(),
    girth: 0.92 + Math.random() * 0.22,
  };
}

export function blank(kind: Person['kind']): Person {
  return {
    kind,
    look: randomLook(),
    route: 0,
    d: 0,
    dir: 1,
    next: 1,
    lane: 0.5,
    stride: 1.15 + Math.random() * 0.4,
    pace: 0,
    gait: 0,
    rx: 0,
    rz: 0,
    ox: 0,
    oz: 0,
    vx: 0,
    vz: 0,
    x: 0,
    z: 0,
    y: 0,
    hop: 0,
    vy: 0,
    yaw: Math.random() * Math.PI * 2,
    spin: 0,
    spinRate: 0,
    fall: 0,
    fallBack: 1,
    gaze: 0,
    pause: 0,
    react: Act.None,
    reactT: 0,
    thrown: false,
    phase: Math.random() * Math.PI * 2,
    home: [0, 0, 0],
    met: false,
    notice: -1,
    far: 0,
    seed: Math.random(),
  };
}

const p0 = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;
const p1 = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;
/** a little way up the path, and a point off taken ground */
const ahead = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 } as Point;
const offPt: [number, number] = [0, 0];
/** who's playing on the ground a game has taken (keepOff.ts) */
const playing = new Set<Person>();
/** how far up the path a walker sees taken ground and turns back, and how
    far off its edge anyone not playing keeps (m); how fast they walk off it */
const SEE_TAKEN = 2.5;
const OFF_EDGE = 0.4;
const WALK_OFF = 2.4;
/** how fast someone knocked off their spot goes back to it, m/s; and a game's player */
const BACK_WALK = 1.6;
const BACK_JOG = 3.2;

function laneFor(half: number) {
  // keeping right, mostly; on a broad walk, anywhere
  return half > 2.5 ? (Math.random() * 2 - 0.6) * half * 0.6 : (0.15 + Math.random() * 0.6) * half;
}

/** Where the path puts a walker: on its line, in their lane */
function onPath(net: Network, w: Person, out: Point) {
  pointOn(net.routes[w.route], w.d, out);
  const fx = out.ux * w.dir;
  const fz = out.uz * w.dir;
  out.x += -fz * w.lane;
  out.z += fx * w.lane;
  return out;
}

/** The paths someone's on */
const netOf = (w: Person): Network => (w.city ? cityWalks : network(false));

function placeWalker(w: Person, net: Network, route: number, d: number) {
  const r = net.routes[route];
  w.city = net === cityWalks;
  w.wait = 0;
  w.route = route;
  w.d = Math.max(0, Math.min(r.len, d));
  w.dir = Math.random() < 0.5 ? 1 : -1;
  pointOn(r, w.d, p0);
  w.next = w.dir > 0 ? p0.seg + 1 : p0.seg;
  w.lane = laneFor(r.half);
  onPath(net, w, p0);
  w.rx = w.x = p0.x;
  w.rz = w.z = p0.z;
  w.ox = w.oz = w.vx = w.vz = 0;
  w.hop = w.vy = w.spin = w.spinRate = w.fall = w.gaze = 0;
  // (a pier's deck is high over the ground under it)
  w.y = r.bridge ? floorAt(p0.x, p0.z).y : w.city && (r as CityRoute).pier ? standAt(p0.x, p0.z).y : floorAt(p0.x, p0.z, groundAt(p0.x, p0.z) + 0.5).y;
  w.yaw = Math.atan2(p0.ux * w.dir, p0.uz * w.dir);
  // (some of those in a park, and by the water, are out for a run)
  const run = !!w.city && Math.random() < ((r as CityRoute).park ? 0.16 : 0.025);
  if (run) w.stride = 2.5 + Math.random() * 0.8;
  else if (w.look.sporty) w.stride = 1.15 + Math.random() * 0.4;
  // (and some have a dog with them)
  w.dog = w.city && !run && Math.random() < ((r as CityRoute).park ? 0.12 : 0.035) ? newDog() : undefined;
  w.pace = w.stride;
  w.react = Act.None;
  w.pause = 0;
  w.met = false;
  w.notice = -1;
  w.look = randomLook();
  if (run) Object.assign(w.look, { sporty: true, pack: -1, shorts: true });
  w.seed = Math.random();
  // (a hand for the lead, and no looking at a phone with the other)
  if (w.dog) w.look.pack = -1;
}

/** Turn a walker round where they are */
function turnRound(net: Network, w: Person) {
  pointOn(net.routes[w.route], w.d, p0);
  w.dir = w.dir > 0 ? -1 : 1;
  w.next = w.dir > 0 ? p0.seg + 1 : p0.seg;
}

/** Fill the campus: walkers on the paths around (x, z), and groups standing
    and sitting about on the lawns near the landmarks, wherever there's
    `room` for one (elbowRoom.ts: not in the middle of a picnic, or a game) */
export function populate(walkers: number, x: number, z: number, room: (x: number, z: number, r: number) => boolean = () => true) {
  people.length = 0;
  const net = network(false);
  for (let i = 0; i < walkers; i++) {
    // most close by, thinning out further off
    const spot = spotAround(net, x, z, 4, 30 + Math.random() ** 1.6 * 240);
    if (!spot) continue;
    const w = blank('walk');
    placeWalker(w, net, spot.route, spot.d + (Math.random() - 0.5) * 8);
    people.push(w);
  }
  // groups: two near each landmark on campus, and near where you start
  const centres: [number, number][] = [[x, z], [x - 60, z - 30]];
  for (const l of LANDMARKS) if (Math.hypot(l.x + 100, l.z - 50) < 420) centres.push([l.x, l.z]);
  let left = GROUP_ROOM;
  const groups: [number, number][] = [];
  for (const [cx, cz] of centres) {
    for (let g = 0; g < 2; g++) {
      for (let tries = 0; tries < 40; tries++) {
        const a = Math.random() * Math.PI * 2;
        const dist = 10 + Math.random() * 34;
        const gx = cx + Math.cos(a) * dist;
        const gz = cz + Math.sin(a) * dist;
        const ground = groundAt(gx, gz);
        // on open ground: not in a building, not on a road or path
        if (!isFree(gx, gz, 2.4) || floorAt(gx, gz).y > ground + 0.02) continue;
        // (all of them: one with their feet in a bench or a step is no better)
        let level = true;
        for (let k = 0; k < 6 && level; k++) {
          const ex = gx + Math.cos((k * Math.PI) / 3) * 1.4;
          const ez = gz + Math.sin((k * Math.PI) / 3) * 1.4;
          level = floorAt(ex, ez).y <= groundAt(ex, ez) + 0.02;
        }
        if (!level) continue;
        // (nor in the middle of something, nor on top of the last group)
        if (groups.some(([ox, oz]) => Math.hypot(ox - gx, oz - gz) < GROUPS_APART) || !room(gx, gz, 1.2)) continue;
        groups.push([gx, gz]);
        const sit = Math.random() < 0.35;
        const n = Math.min(left, 2 + idx(sit ? 2 : 3));
        left -= n;
        const ring = (sit ? 0.85 : 0.62) + n * 0.08;
        for (let k = 0; k < n; k++) {
          const b = (k / n) * Math.PI * 2 + Math.random() * 0.4;
          const px = gx + Math.cos(b) * ring;
          const pz = gz + Math.sin(b) * ring;
          const s = blank(sit ? 'sit' : 'stand');
          const face = Math.atan2(gx - px, gz - pz) + (Math.random() - 0.5) * 0.3;
          s.home = [px, pz, face];
          s.x = s.rx = px;
          s.z = s.rz = pz;
          s.y = groundAt(px, pz);
          s.yaw = face;
          people.push(s);
        }
        break;
      }
    }
  }
}

/** Carry a walker along the paths by `dist` metres */
/** Somewhere along a kerb to wait that nobody else is stood: metres to the right of the middle of the crossing */
function roomAtKerb(w: Person, r: Route, d: number, dir: 1 | -1): number {
  pointOn(r, d + dir * 0.2, p1);
  const [fx, fz] = [p1.ux * dir, p1.uz * dir];
  const first = w.lane;
  for (const lane of [first, first - 0.75, first + 0.75, first - 1.5, first + 1.4]) {
    const [x, z] = [p1.x - fz * lane, p1.z + fx * lane];
    if (!people.some((o) => o !== w && o.wait && Math.abs(o.x - x) < 0.62 && Math.abs(o.z - z) < 0.62)) return lane;
  }
  return first;
}

function advance(net: Network, w: Person, dist: number) {
  for (let guard = 0; dist > 0 && guard < 6; guard++) {
    const r = net.routes[w.route];
    const at = r.cum[w.next];
    const gap = (at - w.d) * w.dir;
    if (gap > dist) {
      w.d += w.dir * dist;
      return;
    }
    w.d = at;
    dist -= Math.max(0, gap);
    const prev = w.next - w.dir;
    const inX = prev >= 0 && prev < r.pts.length ? r.pts[w.next][0] - r.pts[prev][0] : 0;
    const inZ = prev >= 0 && prev < r.pts.length ? r.pts[w.next][1] - r.pts[prev][1] : 0;
    const inLen = Math.hypot(inX, inZ) || 1;
    const ways = waysOn(net, w.route, w.next, w.dir).filter((q) => (q.ux * inX + q.uz * inZ) / inLen > -0.2);
    if (!ways.length) {
      // the end of the path: stand a moment, then go back
      w.dir = w.dir > 0 ? -1 : 1;
      w.next = w.next + w.dir;
      w.pause = Math.max(w.pause, 0.6 + Math.random() * 2);
      return;
    }
    const q = Math.random() < 0.45 ? ways[0] : pick(ways);
    if (q.route !== w.route) {
      w.lane = laneFor(net.routes[q.route].half);
      // at the kerb: over, once they've looked both ways and there's nothing coming
      if (w.city && (net.routes[q.route] as CityRoute).cross && !(net.routes[w.route] as CityRoute).cross) {
        w.wait = 0.25 + (Math.random() < 0.6 ? Math.random() * 1.6 : 0);
        w.lane = roomAtKerb(w, net.routes[q.route], net.routes[q.route].cum[q.vertex], q.dir);
      }
    }
    w.route = q.route;
    w.dir = q.dir;
    w.d = net.routes[w.route].cum[q.vertex];
    w.next = q.vertex + q.dir;
    if (w.wait) return;
  }
}

/** Whether someone is down (or going down, or getting up) and can't do anything else */
export const floored = (w: Person) => w.react === Act.Knocked || w.react === Act.Down || w.react === Act.GetUp;

/** A snowball hit someone, going (vx, vz): they flinch, then react */
export function hitPerson(w: Person, vx: number, vz: number) {
  if (floored(w)) return;
  w.vx += vx * 0.08;
  w.vz += vz * 0.08;
  w.rocked = null;
  w.react = Act.Stagger;
  w.reactT = 0;
  w.spinRate = 0;
  w.thrown = false;
  w.pause = 0;
}

/** Punched, going back at (vx, vz) for it: their head goes with it, to one `side`, and the rest of them after (brawl.ts) */
export function punchPerson(w: Person, vx: number, vz: number, side: 1 | -1, hard: number) {
  if (floored(w)) return;
  w.vx = vx;
  w.vz = vz;
  // (hit from in front they rock back, from behind forward)
  const front = Math.sin(w.yaw) * vx + Math.cos(w.yaw) * vz;
  w.rocked = { side, hard, front: vx || vz ? (front < 0 ? 1 : -1) : (w.rocked?.front ?? 1) };
  w.react = Act.Stagger;
  w.reactT = 0;
  w.spinRate = 0;
  // (they've nothing to throw)
  w.thrown = true;
  w.pause = 0;
}

/** The hardest anyone's hit, m/s: what a motorcycle in a boost does */
const HARDEST = 32;

/** Hit by something going (vx, vz) m/s: hard, they're thrown and land
    sprawled; otherwise they're shoved aside and stumble. `by`: what hit
    them, if they're to be a ragdoll for it (near enough to you, and if
    there's room for another: falls.ts); without it, or past that, they go
    over in one piece */
export function knockPerson(w: Person, vx: number, vz: number, hard: boolean, sound = true, by?: Struck['by'], up = 0) {
  let speed = Math.hypot(vx, vz) || 1;
  // (however fast a car's going, nobody's thrown further than across the street)
  if (speed > HARDEST) {
    vx *= HARDEST / speed;
    vz *= HARDEST / speed;
    speed = HARDEST;
  }
  if (sound) sfx(hard ? 'knock' : 'bump', w.x, w.y + 1.2, w.z, speed / 10);
  if (hard) {
    // carried off at most of the speed, up into the air, turning
    w.vx += vx * 0.75;
    w.vz += vz * 0.75;
    w.vy = up || Math.min(5, 1.6 + speed * 0.14);
    w.hop = Math.max(w.hop, 0.05);
    w.spinRate = (Math.random() < 0.5 ? -1 : 1) * (2 + speed * 0.25);
    // hit from in front, they go over backwards; from behind, face first
    w.fallBack = Math.sin(w.yaw) * vx + Math.cos(w.yaw) * vz > 0 ? -1 : 1;
    w.react = Act.Knocked;
    w.struck = by ? { vx, vz, by, up } : null;
    w.thrown = true; // no snowball from this one: they'll run or shake a fist
  } else {
    // shoved along, stumbling
    w.vx += vx * 0.6;
    w.vz += vz * 0.6;
    w.rocked = null;
    w.react = Act.Stagger;
    w.spinRate = 0;
    w.thrown = w.thrown || Math.random() < 0.5;
  }
  w.reactT = 0;
  w.pause = 0;
}

/**
 * A car's driver thrown out of the door at (x, y, z) as you take the car,
 * going (vx, vz): a cartoon tumble, head over heels, to land sprawled on
 * the road, lie there a moment, pick themselves up and run off or shake a
 * fist. The driver is one of the walkers furthest from you (somewhere out
 * of sight, and about to be brought back nearer anyway), put on the
 * nearest path so they walk back to it after. Null if nobody's free.
 */
export function ejectDriver(x: number, y: number, z: number, vx: number, vz: number, face: number): Person | null {
  let w: Person | null = null;
  for (const o of people) if (o.kind === 'walk' && !o.play && !floored(o) && (!w || o.far > w.far)) w = o;
  if (!w) return null;
  // (once they've picked themselves up, they walk off along whatever's here: a city's pavements, in a city)
  const net = town.here ? cityWalks : network(false);
  let spot = null;
  for (const far of [8, 20, 45, 100]) if ((spot = spotAround(net, x, z, 0, far))) break;
  if (!spot) return null;
  placeWalker(w, net, spot.route, spot.d);
  w.ox = x - w.rx;
  w.oz = z - w.rz;
  w.x = x;
  w.z = z;
  w.y = y;
  w.yaw = face;
  w.far = 0;
  // out of the seat, not off the ground
  w.hop = 0.45;
  knockPerson(w, vx, vz, true, true, 'door');
  // and more of a tumble than being run into: higher, spinning faster
  w.vy = 4.4;
  w.spinRate = Math.sign(w.spinRate || 1) * 7.5;
  return w;
}

/**
 * Something solid (the ride, or you on foot) of radius r at (x, z), feet at
 * y, going (vx, vz): knock over (`hard`) or shove anyone it's run into.
 * Only those near the player are checked, and not whoever stands their
 * ground (`firm`: stopBy is for them). How many it hit.
 */
export function bumpPeople(x: number, z: number, r: number, y: number, vx: number, vz: number, hard: boolean, by: Struck['by'] = 'ride', firm?: (w: Person) => boolean): number {
  let n = 0;
  for (const w of people) {
    if (w.far > 30 || floored(w) || (!hard && w.react === Act.Stagger)) continue;
    const dx = w.x - x;
    const dz = w.z - z;
    const reach = r + 0.25 * w.look.size * w.look.girth;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach || Math.hypot(dx, dz) > reach) continue;
    if (w.y + w.hop > y + 1.2 || w.y + w.hop + 1.7 * w.look.size < y) continue;
    if (firm?.(w)) continue;
    knockPerson(w, vx, vz, hard, false, by);
    ranInto(w, Math.hypot(vx, vz), hard);
    n++;
  }
  return n;
}

/** You, run into someone who stands their ground (`firm`): what's left of
    your speed, with none of it into them. Null if there's nobody there */
export function stopBy(x: number, z: number, r: number, y: number, vx: number, vz: number, firm: (w: Person) => boolean): [number, number] | null {
  let hit = false;
  for (const w of people) {
    if (w.far > 30 || floored(w)) continue;
    const dx = w.x - x;
    const dz = w.z - z;
    const d = Math.hypot(dx, dz);
    if (d > r + 0.25 * w.look.size * w.look.girth || d < 1e-4) continue;
    if (w.y + w.hop > y + 1.2 || w.y + w.hop + 1.7 * w.look.size < y || !firm(w)) continue;
    const into = (vx * dx + vz * dz) / d;
    if (into <= 0) continue;
    vx -= (dx / d) * into;
    vz -= (dz / d) * into;
    hit = true;
  }
  return hit ? [vx, vz] : null;
}

/* Running into people out loud: a squish, and them yelling. Kept in step
   so it never spams: ploughing through a crowd makes one squish at a time
   (the hardest), a yell or two rather than a choir, and nobody yells
   twice in a row about it. */

/** Seconds of the crowd's own clock (stepCrowd moves it on) */
let clock = 0;
/** At most one squish this often, and one yell (from anyone) this often */
export const SQUISH_GAP = 0.09;
export const YELL_GAP = 0.3;
/** Someone who's yelled doesn't again for this long */
export const YELL_AGAIN = 1.6;
let lastSquish = -Infinity;
let lastYell = -Infinity;
const yelledAt = new WeakMap<Person, number>();

/** Forget who's yelled lately (a fresh campus, or a test) */
export function resetCollisionSounds() {
  clock = 0;
  lastSquish = lastYell = -Infinity;
}

/** Time going by for the squishes and yells (stepCrowd, every frame) */
export function tickCollisionSounds(dt: number) {
  clock += dt;
}

/** How high someone's voice is, Hz: their own, the same every time,
    lower the taller they are */
export const voiceOf = (w: Person) => (125 + w.seed * 150) / w.look.size;

/** What someone run into at `speed` m/s yells: sent flying, a long "aaah"
    (or a "whoa" as they go); a shove, one of the startled ones */
export function yellFor(hard: boolean, roll: number): YellWord {
  if (hard) return roll < 0.7 ? 'aah' : 'whoa';
  return roll < 0.4 ? 'hey' : roll < 0.7 ? 'whoa' : 'ow';
}

function ranInto(w: Person, speed: number, hard: boolean) {
  const y = w.y + 1.2;
  const power = Math.min(2, speed / 10);
  if (clock - lastSquish >= SQUISH_GAP) {
    lastSquish = clock;
    sfx('squish', w.x, y, w.z, power);
  }
  if (clock - lastYell >= YELL_GAP && clock - (yelledAt.get(w) ?? -Infinity) >= YELL_AGAIN) {
    lastYell = clock;
    yelledAt.set(w, clock);
    sfx('yell', w.x, y + 0.4, w.z, power, { word: yellFor(hard, Math.random()), voice: voiceOf(w) });
  }
}

/** Hit, and saying so (in turn with everyone else who's yelling) */
export function cryOut(w: Person, speed: number) {
  if (clock - lastYell < YELL_GAP || clock - (yelledAt.get(w) ?? -Infinity) < (speed > 6 ? 0.5 : YELL_AGAIN)) return;
  lastYell = clock;
  yelledAt.set(w, clock);
  sfx('yell', w.x, w.y + 1.6, w.z, Math.min(2, speed / 7), { word: speed > 6 ? yellFor(true, Math.random()) : 'ow', voice: voiceOf(w) });
}

const WAVE_NEAR = 7;
/** frames, for what's done turn about */
let tick = 0;
/** Walkers further than this from you are brought back nearer, out of sight */
const RECYCLE = 270;
/** Seconds someone lies on the ground before getting up, and takes to get up */
const LIE = 2.2;
const GET_UP = 1.1;

/* people bumping into each other: filed by metre square, near the player */
const bins = new Map<number, Person[]>();
const binKey = (x: number, z: number) => (Math.floor(x) + 4096) * 8192 + (Math.floor(z) + 4096);

/** How far a stride goes (both feet, m), at a pace (m/s), for someone of size 1 */
export const strideLength = (pace: number) => 0.75 + 0.55 * pace;

/** One frame for everyone: walking, reacting to the player, the ride and
    snowballs, and bumping into each other and the traffic. `unseen` says
    whether a spot is out of the camera's sight. */
export function stepCrowd(dt: number, s: PlayerState, unseen: (x: number, z: number) => boolean, /** whoever's looking, if it isn't you: a photo's being taken, from here */ from?: { x: number; y: number; z: number }) {
  if (dt <= 0) return;
  tickCollisionSounds(dt);
  const r = s.ride;
  const px = from ? from.x : s.mode === 'ride' ? r.x : s.x;
  const pz = from ? from.z : s.mode === 'ride' ? r.z : s.z;
  const rideV = { x: -Math.sin(r.heading) * r.speed, z: -Math.cos(r.heading) * r.speed };
  const rideFast = Math.abs(r.speed) > 4;
  // how far off they see it coming: further, the faster a sports car's going
  const seen = Math.min(70, 14 + 1.15 * Math.max(0, Math.abs(r.speed) - 25));
  let respawns = 3;
  // and a few tries that find nowhere: out past the campus nothing is in
  // range, and every walker asking again every frame was the slowest thing
  // in the loop
  let misses = 3;
  const taken = anyClaimed();
  if (taken) playersOnAreas(playing);

  // out in a city, as many of them as belong there
  stepTown(dt, px, pz, from ? 0 : Math.hypot(s.vx, s.vz), (from ? from.y : s.y) - groundAt(px, pz));
  let out = 0;
  for (const w of people) if (w.city) out++;
  if (town.here && out < town.want * 0.7) respawns = misses = town.arriving ? 12 : 5;
  tick++;
  let nth = 0;

  for (const w of people) {
    // (the street they were on has gone, or there's nobody much about where you are now: back to campus)
    if (w.kind === 'walk' && w.city && (!cityWalks.routes[w.route] || (out > town.want * 1.2 + 4 && w.far > 60 && unseen(w.x, w.z)))) {
      const home = network(false);
      const spot = spotAround(home, 0, 0, 0, 260);
      if (spot) placeWalker(w, home, spot.route, spot.d);
      w.city = false;
      out--;
    }
    const net = netOf(w);
    w.far = Math.hypot(w.x - px, w.z - pz);
    const close = w.far < 90;
    const down = floored(w);

    /* walkers far off come back nearer, out of sight */
    if (w.kind === 'walk' && w.far > (w.city ? ABOUT + 15 : RECYCLE) && (s.mode !== 'fly' || town.here) && respawns > 0 && misses > 0 && (!town.here || w.city || out < town.want)) {
      const to = town.here ? cityWalks : network(false);
      // (only just got here, there's nobody yet to have been anywhere: they can be in plain sight)
      const spot = town.here ? townSpot(px, pz, town.arriving ? 7 : 45, ABOUT - 5, (q) => canAppear(q, px, pz, out, unseen)) : spotAround(to, px, pz, 45, 220, (q) => unseen(q.x, q.z));
      if (spot) {
        if (town.here && !w.city) out++;
        placeWalker(w, to, spot.route, spot.d);
        respawns--;
        continue;
      }
      misses--;
    }

    /* reactions */
    if (close && !down) {
      // the ride bearing down: most who see it in time jump clear (the
      // ride itself knocks over anyone it reaches: drive.ts)
      const qx = w.x - r.x;
      const qz = w.z - r.z;
      const qd = Math.hypot(qx, qz);
      if (qd > seen + 6) w.notice = -1;
      else if (rideFast && w.notice < 0) w.notice = Math.random() < 0.7 ? 1 : 0;
      if (rideFast && qd < seen && w.notice === 1 && w.react !== Act.Stagger && w.react !== Act.Dodge) {
        const v2 = rideV.x * rideV.x + rideV.z * rideV.z;
        const tt = Math.max(0, Math.min(1.4, (qx * rideV.x + qz * rideV.z) / v2));
        const mx = qx - rideV.x * tt;
        const mz = qz - rideV.z * tt;
        const miss = Math.hypot(mx, mz);
        // it takes a moment to react: too close and too late, they're hit
        if (tt > 0.3 && miss < 1.6) {
          // out of its path, sideways
          let ax = mx;
          let az = mz;
          if (miss < 0.05) {
            ax = -rideV.z;
            az = rideV.x;
          }
          const al = Math.hypot(ax, az) || 1;
          w.vx += (ax / al) * 4.6;
          w.vz += (az / al) * 4.6;
          w.vy = Math.max(w.vy, 2.4);
          w.react = Act.Dodge;
          w.reactT = 0;
          w.pause = 0;
        }
      }
      // someone walking at you steps aside
      if (s.mode === 'walk') {
        const dx = w.x - s.x;
        const dz = w.z - s.z;
        const d = Math.hypot(dx, dz);
        if (w.kind === 'walk' && w.pace > 0.3 && d < 2.6) {
          const fx = Math.sin(w.yaw);
          const fz = Math.cos(w.yaw);
          const ahead = -(dx * fx + dz * fz);
          const side = dx * fz - dz * fx;
          if (ahead > 0 && Math.abs(side) < 0.75) {
            const sign = side >= 0 ? 1 : -1;
            w.vx += fz * sign * 2.4 * dt;
            w.vz += -fx * sign * 2.4 * dt;
          }
        }
        // a wave, now and then, as you pass
        // (not in the middle of a fight, though)
        if (!w.met && d < WAVE_NEAR && w.react === Act.None && !fighting()) {
          w.met = true;
          const facing = Math.sin(w.yaw) * -dx + Math.cos(w.yaw) * -dz > 0;
          if (facing && Math.random() < (w.kind === 'walk' ? 0.18 : 0.4)) {
            w.react = Act.Wave;
            w.reactT = 0;
          }
        } else if (w.met && d > WAVE_NEAR * 2) w.met = false;
      }
    }

    /* what the reaction does over time */
    if (w.react !== Act.None) {
      w.reactT += dt;
      switch (w.react) {
        case Act.Dodge:
          if (w.reactT > 0.9) w.react = Act.None;
          break;
        case Act.Stagger:
          // (they're not having that)
          if (w.scrap?.angry) {
            if (w.reactT > 0.42) {
              w.react = Act.Fight;
              w.reactT = 0;
            }
            break;
          }
          if (w.reactT > 0.6) {
            // then: run off, shake a fist, or throw one back
            // (those standing about in a group hold their ground)
            const roll = Math.random();
            const flee = w.kind === 'walk' && roll < 0.32;
            // (with no snow about there's nothing to throw)
            w.react = flee ? Act.Flee : roll < 0.62 || w.thrown || !snowOut() ? Act.Shake : Act.Throw;
            w.reactT = 0;
            w.thrown = false;
            if (flee) {
              const fx = Math.sin(w.yaw);
              const fz = Math.cos(w.yaw);
              if ((px - w.x) * fx + (pz - w.z) * fz > 0) turnRound(net, w);
            }
          }
          break;
        case Act.Knocked:
          // tumbling over in the air; down when they land
          w.fall = Math.min(1, w.fall + dt * 2.6);
          if (w.hop <= 0 && w.reactT > 0.15 && !w.limp) {
            w.react = Act.Down;
            w.reactT = 0;
            w.spinRate = 0;
          }
          break;
        case Act.Down:
          w.fall = Math.min(1, w.fall + dt * 6);
          if (w.reactT > (w.scrap?.angry ? 1.2 : LIE) + w.seed) {
            w.react = Act.GetUp;
            w.reactT = 0;
          }
          break;
        case Act.GetUp:
          w.fall = Math.min(1, Math.max(0, 1 - w.reactT / GET_UP));
          if (w.reactT > GET_UP) {
            w.fall = 0;
            // (up, and back at you; or that's quite enough)
            w.react = w.scrap?.angry ? Act.Fight : w.kind === 'walk' && (w.scrap?.beaten || Math.random() < 0.6) ? Act.Flee : Act.Shake;
            w.reactT = 0;
            w.thrown = false;
            if (w.react === Act.Flee && (px - w.x) * Math.sin(w.yaw) + (pz - w.z) * Math.cos(w.yaw) > 0) turnRound(net, w);
          }
          break;
        case Act.Flee:
          if (w.reactT > 3.5) w.react = Act.None;
          break;
        case Act.Shake:
          if (w.reactT > 1.6) w.react = Act.None;
          break;
        case Act.Wave:
          if (w.reactT > 1.8) w.react = Act.None;
          break;
        case Act.Throw:
          if (!w.thrown && w.reactT > 0.55 && s.mode !== 'fly') {
            w.thrown = true;
            const k = w.look.size;
            const hx = w.x + Math.cos(w.yaw) * -0.2 * k;
            const hz = w.z - Math.sin(w.yaw) * -0.2 * k;
            const hy = w.y + 1.7 * k;
            const tx = px - hx;
            const tz = pz - hz;
            const flat = Math.hypot(tx, tz) || 1;
            const ty = (s.mode === 'ride' ? r.y + 1 : s.y + 1.2) - hy;
            // a lob that lands about where you are (if you stand still)
            const speed = Math.min(20, 8 + flat * 0.55);
            const time = flat / speed;
            throwsBack.push({ x: hx, y: hy, z: hz, vx: (tx / flat) * speed, vy: ty / time + 0.5 * 13 * time, vz: (tz / flat) * speed, by: w });
          }
          if (w.reactT > 1.1) w.react = Act.None;
          break;
      }
    }

    /* walking the path */
    // (sat down, they wave as they are: only the head comes round)
    const facePlayer = w.react === Act.Fight || w.react === Act.Shake || w.react === Act.Throw || (w.react === Act.Wave && w.kind !== 'sit');
    const flat = floored(w);
    if (w.kind === 'walk') {
      if (w.wait) {
        // (and not till it's gone by)
        w.wait = Math.max(0, w.wait - dt);
        // (by the lights where there are any, and not in front of a car; though nobody stands there for ever)
        if (!w.wait && w.city && cityWalks.routes[w.route]) {
          w.kerb = (w.kerb ?? 0) + 1;
          pointOn(cityWalks.routes[w.route], w.d, p0);
          const [ux, uz] = [p0.ux * w.dir, p0.uz * w.dir];
          const sign = walkSign(w.x, w.z, ux, uz, sim.time);
          if (tramNear(w.x, w.z, 14) || (w.kerb < 70 && (sign === false || (!sign && w.kerb < 14 && carComing(w.x, w.z, ux, uz))))) w.wait = 0.5 + Math.random() * 0.4;
          else w.kerb = 0;
        }
      }
      if (w.pause > 0) w.pause -= dt;
      else if (close && !w.dog && w.react === Act.None && Math.random() < dt * 0.006) w.pause = 3 + Math.random() * 6;
      // (a car stood on the crossing: they hold back a moment, and then go round it as best they can)
      const barred = !!w.city && w.far < 70 && !w.wait && (cityWalks.routes[w.route] as CityRoute | undefined)?.cross && (w.barred ?? 0) < 6 && carAt(w.x + Math.sin(w.yaw) * 0.9, w.z + Math.cos(w.yaw) * 0.9, 0.2, w.y) !== null;
      if (w.city) w.barred = barred ? (w.barred ?? 0) + dt : Math.max(0, (w.barred ?? 0) - dt * 0.5);
      const stopped = barred || w.pause > 0 || !!w.wait || facePlayer || w.react === Act.Stagger || flat;
      const want = stopped ? 0 : w.react === Act.Flee ? 3.9 : w.stride;
      w.pace += (want - w.pace) * Math.min(1, dt * (want > w.pace ? 2.5 : 5));
      if (flat) w.pace = 0;
      advance(net, w, w.pace * dt);
      onPath(net, w, p0);
      // a game on the ground just up the path: back the way they came (not
      // if they're on it already: they walk on off it)
      if (taken && w.pace > 0.1 && !flat && !playing.has(w) && !onTaken(w.rx, w.rz, OFF_EDGE)) {
        pointOn(net.routes[w.route], w.d + w.dir * SEE_TAKEN, ahead);
        if (onTaken(ahead.x, ahead.z, OFF_EDGE)) {
          turnRound(net, w);
          w.pause = Math.max(w.pause, 0.3 + Math.random() * 0.8);
        }
      }
      w.rx += (p0.x - w.rx) * Math.min(1, dt * 5);
      w.rz += (p0.z - w.rz) * Math.min(1, dt * 5);
      // facing the way they walk
      if (!facePlayer && !flat && w.pace > 0.1) {
        const yaw = Math.atan2(p0.ux * w.dir, p0.uz * w.dir);
        w.yaw += wrap(yaw - w.yaw) * Math.min(1, dt * 6);
      }
    } else {
      w.rx = w.home[0];
      w.rz = w.home[1];
      if (!facePlayer && w.react === Act.None && Math.hypot(w.ox, w.oz) < 0.4) w.yaw += wrap(w.home[2] - w.yaw) * Math.min(1, dt * (w.play ? 7 : 2));
      w.pace = w.play?.pace ?? 0;
    }
    if (facePlayer) w.yaw += wrap(Math.atan2(px - w.x, pz - w.z) - w.yaw) * Math.min(1, dt * 8);

    /* the head turns to look at you, when you're near and in front */
    let gaze = 0;
    if (w.far < 12 && !flat && s.mode !== 'fly') {
      const rel = wrap(Math.atan2(px - w.x, pz - w.z) - w.yaw - w.spin);
      if (Math.abs(rel) < 1.9) gaze = Math.max(-1.1, Math.min(1.1, rel));
    }
    // (at the kerb: one way, and the other)
    if (w.wait) gaze = Math.sin(w.wait * 2.6 + w.seed * 6) > 0 ? 0.95 : -0.95;
    w.gaze += (gaze - w.gaze) * Math.min(1, dt * 4);

    /* a ragdoll: where their body goes is where they are (falls.ts) */
    // (and hit this very frame, they stay put till they're let go of)
    if (w.struck && w.reactT > 0.1) w.struck = null;
    if (w.struck || (w.limp && w.react !== Act.GetUp)) continue;

    /* pushed about: slides, eases back to where they belong */
    if (w.vx || w.vz) {
      const nx = w.rx + w.ox + w.vx * dt;
      const nz = w.rz + w.oz + w.vz * dt;
      if (!close || clearOfBuildings(nx, nz, 0.25, w.y)) {
        w.ox += w.vx * dt;
        w.oz += w.vz * dt;
      } else w.vx = w.vz = 0;
      // the air hardly slows them; the ground, sprawled on it, a lot
      const damp = Math.exp(-dt * (w.hop > 0 ? 0.3 : flat ? 3.5 : 5));
      w.vx *= damp;
      w.vz *= damp;
      if (Math.abs(w.vx) + Math.abs(w.vz) < 0.01) w.vx = w.vz = 0;
    }
    // back to their path (or their spot), at a walk: not while sprawled
    w.gait = w.pace;
    const off = Math.hypot(w.ox, w.oz);
    // (not while their spot's on ground a game has taken: they wait off it)
    const held = taken && !playing.has(w) && onTaken(w.rx, w.rz, OFF_EDGE);
    const scrapping = !!w.scrap && (w.react === Act.Fight || w.react === Act.Stagger);
    if (scrapping) {
      // (where their fight takes them, and not back where they belong till it's over)
      const { vx, vz } = w.scrap!;
      const nx = w.rx + w.ox + vx * dt;
      const nz = w.rz + w.oz + vz * dt;
      if (clearOfBuildings(nx, nz, 0.25, w.y)) {
        w.ox += vx * dt;
        w.oz += vz * dt;
      }
      // (a step into a punch, or back from one, isn't walking: that's fightBody.ts's)
      w.gait = w.scrap!.mode === 'throw' || w.react === Act.Stagger ? 0 : Math.hypot(vx, vz);
    } else if (!flat && off > 1e-3 && !held) {
      // (at a proper walk, easing up as they get there. A game's player
      // jogs back from far enough off that their game has stopped moving
      // them, fieldPlay's `free`; nearer than that it has them again, and
      // what's left of the shove eases off under it as it always has)
      const drift = off * (1 - Math.exp(-dt * (w.kind === 'walk' ? 0.7 : 0.35)));
      const step = Math.min(off, w.play ? Math.max(drift, Math.min(BACK_JOG, (off - 0.45) * 6) * dt) : Math.min(BACK_WALK, 0.2 + off * 4) * dt);
      w.ox *= (off - step) / off;
      w.oz *= (off - step) / off;
      if (off > 0.4 && !w.vx && !w.vz && !w.hop) {
        w.gait = Math.max(w.gait, step / dt);
        // someone who's been knocked off their spot faces the way back
        if (w.kind !== 'walk' && !facePlayer) w.yaw += wrap(Math.atan2(-w.ox, -w.oz) - w.yaw) * Math.min(1, dt * 5);
      }
    }
    w.x = w.rx + w.ox;
    w.z = w.rz + w.oz;
    // on the ground a game's taken: off it, to just past its edge, at a walk
    // (their spot or their path is still where it was: back to it once the
    // game's over)
    if (taken && !playing.has(w) && offTaken(w.x, w.z, OFF_EDGE, offPt)) {
      const dx = offPt[0] - w.x;
      const dz = offPt[1] - w.z;
      const d = Math.hypot(dx, dz);
      const k = Math.min(1, ((flat ? 0.6 : WALK_OFF) * dt) / d);
      w.x += dx * k;
      w.z += dz * k;
      w.ox = w.x - w.rx;
      w.oz = w.z - w.rz;
      if (!flat && d > 0.05 && !w.hop) {
        w.gait = Math.max(w.gait, Math.min(WALK_OFF, d / dt));
        if (!facePlayer) w.yaw += wrap(Math.atan2(dx, dz) - w.yaw) * Math.min(1, dt * 6);
      }
    }
    if (w.vy || w.hop > 0) {
      w.vy -= GRAVITY * dt;
      w.hop += w.vy * dt;
      if (w.hop <= 0) {
        w.hop = 0;
        w.vy = 0;
      }
    }
    if (w.spinRate) w.spin += w.spinRate * dt;
    else if (w.spin && !flat && !(w.hop > 0 && w.play?.move === 'dunk')) {
      // finish the turn the short way, back to facing forward
      const back = wrap(w.spin);
      w.spin = Math.abs(back) < 0.02 ? 0 : back * (1 - Math.min(1, dt * 6));
    }

    /* feet on the floor, near the player (far ones keep the height they had) */
    // (nobody can see a far one's feet: theirs are put right now and then, turn about)
    const turn = w.city && w.far > 55 ? 8 : 1;
    if (w.far < 260 && (turn === 1 || (tick + nth++) % turn === 0)) w.y += ((w.city ? underfoot(w.x, w.z, w.y, cityWalks.routes[w.route]) : floorAt(w.x, w.z, w.y + 0.6).y) - w.y) * Math.min(1, dt * 12 * turn);

    /* the stride: steps as long as the legs and the pace allow */
    w.phase = (w.phase + ((Math.PI * 2 * w.gait) / (strideLength(w.gait) * w.look.size)) * dt) % (Math.PI * 200);
  }

  /* bumping: people step round each other, and out of the way of cars */
  bins.clear();
  for (const w of people) {
    if (w.far > 80 || w.kind === 'sit') continue;
    const k = binKey(w.x, w.z);
    const list = bins.get(k);
    if (list) list.push(w);
    else bins.set(k, [w]);
  }
  for (const w of people) {
    if (w.far > 80 || w.kind === 'sit') continue;
    const cx = Math.floor(w.x);
    const cz = Math.floor(w.z);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = bins.get((cx + i + 4096) * 8192 + (cz + j + 4096));
        if (!list) continue;
        for (const o of list) {
          if (o === w || o.seed < w.seed || Math.abs(o.y - w.y) > 1.2 || (w.limp && o.limp)) continue;
          const dx = o.x - w.x;
          const dz = o.z - w.z;
          const d = Math.hypot(dx, dz);
          const need = 0.25 * (w.look.size * w.look.girth + o.look.size * o.look.girth) * (floored(w) || floored(o) ? 0.6 : 1) - d;
          if (need <= 0 || d < 1e-4) continue;
          // each gives half (a sprawled one is shoved aside by a walker, not the other way)
          const kw = floored(w) ? 0.8 : floored(o) ? 0.2 : 0.5;
          const ux = dx / d;
          const uz = dz / d;
          w.ox -= ux * need * kw;
          w.oz -= uz * need * kw;
          o.ox += ux * need * (1 - kw);
          o.oz += uz * need * (1 - kw);
          w.x = w.rx + w.ox;
          w.z = w.rz + w.oz;
          o.x = o.rx + o.ox;
          o.z = o.rz + o.oz;
        }
      }
    }
    // a car: out of its way, and knocked flying if it was moving
    if (w.far < 60) {
      const c = carAt(w.x, w.z, 0.22, w.y);
      if (c) {
        const t = CAR_TYPES[c.type];
        const fx = Math.sin(c.yaw);
        const fz = Math.cos(c.yaw);
        const dx = w.x - c.x;
        const dz = w.z - c.z;
        const ahead = dx * fx + dz * fz;
        const side = dx * fz - dz * fx;
        const vx = fx * c.speed + c.kx;
        const vz = fz * c.speed + c.kz;
        if (Math.hypot(vx, vz) > 3 && !floored(w)) knockPerson(w, vx, vz, true, true, 'car');
        // (a ragdoll finds its own way off it)
        if (w.limp || w.struck) continue;
        // out through the nearer side, or the nearer end
        const outSide = t.wid / 2 + 0.24 - Math.abs(side);
        const outEnd = t.len / 2 + 0.24 - Math.abs(ahead);
        if (outSide < outEnd) {
          const sgn = side >= 0 ? 1 : -1;
          w.ox += fz * sgn * outSide;
          w.oz += -fx * sgn * outSide;
        } else {
          const sgn = ahead >= 0 ? 1 : -1;
          w.ox += fx * sgn * outEnd;
          w.oz += fz * sgn * outEnd;
        }
        w.x = w.rx + w.ox;
        w.z = w.rz + w.oz;
      }
    }
  }
}

/** The person whose body a point (a snowball) is in, if any */
export function personAt(x: number, y: number, z: number, r: number, skip?: Person): Person | null {
  for (const w of people) {
    if (w === skip || w.far > 120) continue;
    const dx = x - w.x;
    const dz = z - w.z;
    if (Math.abs(dx) > 1 || Math.abs(dz) > 1) continue;
    const k = w.look.size;
    const foot = w.y + w.hop;
    const top = foot + (w.fall > 0.5 ? 0.35 : w.kind === 'sit' ? 1.0 : 1.82) * k;
    if (y < foot || y > top) continue;
    if (Math.hypot(dx, dz) < 0.27 * k * w.look.girth + r) return w;
  }
  return null;
}

/** How far to move a body of radius r (the player on foot) out of the
    people it's walking into (you can step over someone sprawled out) */
export function outOfPeople(x: number, z: number, r: number, y: number): [number, number] | null {
  let mx = 0;
  let mz = 0;
  let hit = false;
  for (const w of people) {
    if (w.far > 6 || Math.abs(w.y - y) > 1.5 || w.fall > 0.5) continue;
    const dx = x - w.x;
    const dz = z - w.z;
    const d = Math.hypot(dx, dz);
    const need = r + 0.26 * w.look.size * w.look.girth - d;
    if (need <= 0 || d < 1e-4) continue;
    hit = true;
    mx += (dx / d) * need * 0.6;
    mz += (dz / d) * need * 0.6;
  }
  return hit ? [mx, mz] : null;
}

/** Everyone in or by the roads near the player, for the traffic to stop
    for: walkers, and anyone knocked over */
export function hazardsFromPeople(out: { x: number; z: number }[]) {
  for (const w of people) {
    if (!(w.kind === 'walk' || w.fall > 0) || w.far >= 320) continue;
    // (a city's people keep to its pavements, and are in nobody's way till they cross, or are knocked into the road)
    if (w.city && !w.fall && Math.abs(w.ox) + Math.abs(w.oz) < 0.3 && !(cityWalks.routes[w.route] as CityRoute | undefined)?.cross) continue;
    if (w.city && w.wait) continue;
    out.push(w);
  }
}

/** Colours, made once */
export const palette = {
  skins: SKINS.map((c) => new THREE.Color(c)),
  hairs: HAIRS.map((c) => new THREE.Color(c)),
  shirts: SHIRTS.map((c) => new THREE.Color(c)),
  pants: PANTS.map((c) => new THREE.Color(c)),
  packs: PACKS.map((c) => new THREE.Color(c)),
  shoes: SHOES.map((c) => new THREE.Color(c)),
};
