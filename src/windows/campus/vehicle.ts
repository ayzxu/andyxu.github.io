/* vehicle — the rides in the garage. Pick a body (a sport motorcycle, a
   scooter, a kart or a skateboard), a set of wheels and a coat of paint, and every
   combination drives a little differently: each part carries stats, the
   stats add up, and the physics (drive.ts) reads the sum. The models are
   built from smooth primitives like the runner, facing +z with their
   origin on the ground between the wheels. The buggy isn't in the garage:
   it comes out for the time trial (trialState.ts), a torpedo on three little
   wheels with its driver lying inside, no engine, pushed up the hills.
   The skateboard has no engine either: you push it along, stood on it
   sideways, and it does tricks (skate.ts). */

import * as THREE from 'three';
import { flatOut, isCarBody, sportsSpec, type CarBody } from './sportsCars';
import { buildSportsCar, type CarRig } from './sportsCarRig';
import { carTurn, type CarKit } from './carDrive';
import { HULLS, isCraft, type WaterBody } from './craft';
import { buildCraft, type CraftParts } from './craftRig';

export type Body = 'sport' | 'scooter' | 'kart' | 'skate' | 'buggy' | CarBody | WaterBody;
/** The bodies the garage offers for dry land (what's for the water is craft.ts's) */
export type GarageBody = Exclude<Body, 'buggy' | WaterBody>;
export type Wheels = 'standard' | 'slick' | 'monster' | 'neon';
export type Paint = 'cmu' | 'tartan' | 'midnight' | 'green' | 'gold' | 'bubblegum' | 'pearl' | 'carbon';
export type Garage = { body: Body; wheels: Wheels; paint: Paint };

export const BODY_LABEL: Record<GarageBody, string> = { sport: 'Motorcycle', scooter: 'Scooter', kart: 'Kart', skate: 'Skateboard', bessemer: 'Bessemer', tanuki: 'Tanuki', razorbill: 'Razorbill', peregrine: 'Peregrine' };
/** What there is to swap between, in the garage's order */
export const GARAGE_BODIES = Object.keys(BODY_LABEL) as GarageBody[];
/** The next one round from `body` */
export const nextBody = (body: Body): GarageBody => GARAGE_BODIES[(GARAGE_BODIES.indexOf(body as GarageBody) + 1) % GARAGE_BODIES.length];
export const WHEEL_LABEL: Record<Wheels, string> = { standard: 'Standard', slick: 'Slicks', monster: 'Monster', neon: 'Neon' };

type PaintSpec = { label: string; colour: string; metalness: number; roughness: number; pattern?: 'tartan' | 'carbon' };
export const PAINTS: Record<Paint, PaintSpec> = {
  cmu: { label: 'Carnegie Red', colour: '#c41230', metalness: 0.35, roughness: 0.32 },
  tartan: { label: 'Tartan', colour: '#ffffff', metalness: 0.05, roughness: 0.6, pattern: 'tartan' },
  midnight: { label: 'Midnight', colour: '#1c2347', metalness: 0.55, roughness: 0.28 },
  green: { label: 'Racing Green', colour: '#0f4d2c', metalness: 0.4, roughness: 0.3 },
  gold: { label: 'Gold', colour: '#d6a531', metalness: 0.9, roughness: 0.22 },
  bubblegum: { label: 'Bubblegum', colour: '#ff74b4', metalness: 0.15, roughness: 0.35 },
  pearl: { label: 'Pearl', colour: '#f1eee6', metalness: 0.2, roughness: 0.25 },
  carbon: { label: 'Carbon', colour: '#ffffff', metalness: 0.3, roughness: 0.4, pattern: 'carbon' },
};

/* --- Stats, out of six, Mario Kart style ------------------------------------- */

export type Stats = { speed: number; accel: number; handling: number; drift: number };
export const STAT_LABEL: Record<keyof Stats, string> = { speed: 'Speed', accel: 'Acceleration', handling: 'Handling', drift: 'Drift' };

const BODY_STATS: Record<Exclude<Body, CarBody>, Stats> = {
  jetski: { speed: 5, accel: 4.5, handling: 4, drift: 3 },
  foil: { speed: 3, accel: 2.5, handling: 4.5, drift: 2 },
  surf: { speed: 2.5, accel: 1.5, handling: 5, drift: 3 },
  canoe: { speed: 0.75, accel: 1, handling: 2.5, drift: 1 },
  sport: { speed: 4.75, accel: 3, handling: 3, drift: 3 },
  scooter: { speed: 2.5, accel: 4.75, handling: 4.5, drift: 3.25 },
  kart: { speed: 3.5, accel: 3.5, handling: 3.5, drift: 4.5 },
  skate: { speed: 1, accel: 3.75, handling: 5.25, drift: 4 },
  buggy: { speed: 6, accel: 2, handling: 2.5, drift: 2 },
};
const WHEEL_STATS: Record<Wheels, Stats> = {
  standard: { speed: 0, accel: 0.25, handling: 0.25, drift: 0 },
  slick: { speed: 0.75, accel: 0, handling: -0.5, drift: -0.25 },
  monster: { speed: -0.5, accel: 0.75, handling: -0.25, drift: -0.5 },
  neon: { speed: -0.25, accel: 0, handling: 0.25, drift: 0.75 },
};
/* paint is mostly looks; the metallic ones are a touch heavier */
const PAINT_STATS: Partial<Record<Paint, Partial<Stats>>> = {
  gold: { speed: 0.25, accel: -0.25 },
  carbon: { accel: 0.25, speed: 0.0, handling: 0.25, drift: -0.25 },
  bubblegum: { drift: 0.25, speed: -0.25 },
};

export function statsFor(g: Garage): Stats {
  // (a sports car's aren't what it's made from: sportsCars.ts)
  if (isCarBody(g.body)) return barsFor(g);
  const b = BODY_STATS[g.body];
  const w = WHEEL_STATS[g.wheels];
  const p = PAINT_STATS[g.paint] ?? {};
  const f = (k: keyof Stats) => Math.min(6, Math.max(0.5, b[k] + w[k] + (p[k] ?? 0)));
  return { speed: f('speed'), accel: f('accel'), handling: f('handling'), drift: f('drift') };
}

/** The bars the garage shows, out of six, on one scale for everything in it
    and worked out from how each really goes: how fast flat out (a sports
    car with its turbo on: three times a scooter, and it has to look it),
    how hard off the line, how fast it turns at 25 m/s, and how fast a
    drift charges. */
export function barsFor(g: Garage): Stats {
  const spec = specFor(g);
  const turn = spec.car ? carTurn(spec, 25) : spec.turn * 0.75;
  const bar = (v: number) => Math.min(6, Math.max(0.5, v));
  return {
    speed: bar(6 * Math.pow((spec.maxSpeed + (spec.car?.turbo.top ?? 0)) / flatOut('peregrine'), 0.75)),
    accel: bar((6 * spec.accel) / 17),
    handling: bar((6 * turn) / 2.3),
    drift: bar((spec.driftCharge - 0.7) / 0.14),
  };
}

/* --- What the physics and the camera need to know ----------------------------- */

export type Spec = {
  /** what it is: a garage body, or a car taken off the road (carjack.ts) */
  body: Body | 'car';
  /** top speed and acceleration, m/s and m/s² */
  maxSpeed: number;
  accel: number;
  /** most yaw rate when steering, rad/s */
  turn: number;
  /** how fast a drift charges its mini-turbo, and how tight it turns */
  driftCharge: number;
  driftTurn: number;
  /** how far it banks into a turn (1 a motorcycle, about 0 a kart) */
  lean: number;
  /** how far the front wheel or wheels turn, radians */
  steerAngle: number;
  wheelR: number;
  wheelbase: number;
  /** body radius, for keeping off walls */
  radius: number;
  /** its shape for bumping into trees, lamps and cars: circles [metres
      ahead of the middle, radius], nose to tail */
  footprint: [number, number][];
  /** half the distance between the left and right wheels (0 on two wheels) */
  track: number;
  /** the rider's hips, in the ride's own space */
  seat: [number, number, number];
  /** the rider's eyes: height and forward offset */
  eye: [number, number];
  /** a buggy: no engine, so it rolls with the hill, and the throttle is a
      pusher running behind, good up to `push` m/s */
  roll?: { push: number };
  /** a skateboard: pushed along with a foot, it rolls with the hill, pops
      an ollie on the drift button and does tricks in the air (skate.ts) */
  skate?: true;
  /** a sports car: its engine, gearbox, turbo and springs (carDrive.ts) */
  car?: CarKit;
  /** for the water (craft.ts) */
  craft?: true;
  /** where the chase camera aims (height) and how much further back it sits,
      for something bigger than a bike */
  view?: { aim: number; back: number };
};

/** Height of a skater's hips over the deck, knees bent (as runner.ts
    stands them: its RIDER.skate) */
export const SKATE_HIPS = 0.83;

const WHEEL_SCALE: Record<Wheels, number> = { standard: 1, slick: 0.96, monster: 1.4, neon: 1 };
const BASE_R: Record<Exclude<Body, CarBody | WaterBody>, number> = { sport: 0.31, scooter: 0.21, kart: 0.17, skate: 0.036, buggy: 0.12 };
/** How far a skateboard's trucks are from its middle, and its deck's thickness */
const TRUCK = 0.21;
const PLY = 0.014;
/** The top of a skateboard's deck over the ground */
const deckTop = (R: number) => 2 * R + 0.034 + PLY;

/** What's for the water: it floats rather than rolls, but it's a ride */
const AFLOAT: Record<WaterBody, Pick<Spec, 'seat' | 'eye' | 'steerAngle' | 'view'>> = {
  jetski: { seat: [0, 0.79, -0.34], eye: [1.42, -0.02], steerAngle: 0.5, view: { aim: 1.25, back: 1.1 } },
  foil: { seat: [0, 0.94, -0.05], eye: [1.62, 0.05], steerAngle: 0, view: { aim: 1.45, back: 0.7 } },
  surf: { seat: [0, 0.17, -0.12], eye: [1.5, 0.05], steerAngle: 0, view: { aim: 1.3, back: 1.1 } },
  canoe: { seat: [0, 0.3, -1.3], eye: [0.98, -0.95], steerAngle: 0, view: { aim: 1.05, back: 1.6 } },
};
function craftSpec(body: WaterBody): Spec {
  const { long, wide, top } = HULLS[body];
  return {
    body,
    maxSpeed: top,
    accel: 6,
    turn: 1.5,
    driftCharge: 0,
    driftTurn: 1,
    lean: 1,
    wheelR: 0.1,
    wheelbase: long * 0.6,
    radius: wide * 0.6,
    footprint: [[long * 0.3, wide / 2], [-long * 0.3, wide / 2]],
    track: 0,
    ...AFLOAT[body],
    craft: true,
  };
}

export function specFor(g: Garage): Spec {
  if (isCarBody(g.body)) return sportsSpec(g.body, g.wheels);
  if (isCraft(g.body)) return craftSpec(g.body);
  const st = statsFor(g);
  const R = BASE_R[g.body] * WHEEL_SCALE[g.wheels];
  const shared = {
    body: g.body,
    maxSpeed: 14 + 2.2 * st.speed,
    accel: 4.5 + 1.45 * st.accel,
    turn: 1.45 + 0.3 * st.handling,
    driftCharge: 0.7 + 0.14 * st.drift,
    driftTurn: 0.92 + 0.07 * st.drift,
    wheelR: R,
  };
  if (g.body === 'sport') {
    const hip = R + 0.66;
    return {
      ...shared,
      lean: 1,
      steerAngle: 0.32,
      wheelbase: 1.36,
      radius: 0.55,
      footprint: [[0.72, 0.3], [0, 0.34], [-0.72, 0.3]],
      track: 0,
      seat: [0, hip, -0.22],
      eye: [hip + 0.6, 0.12],
    };
  }
  if (g.body === 'buggy') {
    return {
      ...shared,
      // as fast as the hill makes it; a pusher gets it going
      maxSpeed: 26,
      accel: 4.4,
      turn: 1.2,
      lean: -0.03,
      steerAngle: 0.2,
      wheelbase: 1.7,
      radius: 0.5,
      footprint: [[0.85, 0.3], [0, 0.34], [-0.85, 0.3]],
      track: 0.2,
      seat: [0, 0.25, 0],
      // the driver lies head first, eyes just behind the nose
      eye: [0.45, 0.95],
      roll: { push: 9.4 },
    };
  }
  if (g.body === 'scooter') {
    const hip = R + 0.66;
    return {
      ...shared,
      lean: 0.8,
      steerAngle: 0.4,
      wheelbase: 1.18,
      radius: 0.5,
      footprint: [[0.6, 0.28], [0, 0.32], [-0.6, 0.28]],
      track: 0,
      seat: [0, hip, -0.2],
      eye: [hip + 0.72, -0.12],
    };
  }
  if (g.body === 'skate') {
    const top = deckTop(R);
    return {
      ...shared,
      // only as fast as a foot can push it (and a hill can roll it)
      maxSpeed: 11.5 + st.speed,
      accel: 4 + 1.1 * st.accel,
      lean: 0.55,
      steerAngle: 0.1,
      // (longer than the trucks are apart, so a kerb doesn't pitch it about)
      wheelbase: 0.9,
      radius: 0.4,
      footprint: [[0.28, 0.27], [-0.28, 0.27]],
      track: 0,
      seat: [0, top + SKATE_HIPS, 0],
      eye: [top + 1.68, 0.05],
      skate: true,
    };
  }
  const deck = R * 0.6 + 0.12;
  const hip = deck + 0.16;
  return {
    ...shared,
    lean: -0.06,
    steerAngle: 0.42,
    wheelbase: 1.24,
    radius: 0.72,
    footprint: [[0.5, 0.64], [-0.42, 0.64]],
    track: 0.58,
    seat: [0, hip, -0.22],
    eye: [hip + 0.7, -0.28],
  };
}

/* --- Saving the choice ---------------------------------------------------------- */

const KEY = 'andyos-campus-garage-v1';
export const DEFAULT_GARAGE: Garage = { body: 'sport', wheels: 'standard', paint: 'cmu' };
/** The time trial's buggy */
export const BUGGY: Garage = { body: 'buggy', wheels: 'slick', paint: 'cmu' };

/** A buggy's push bar, in the buggy's own space: how high over the road,
    how far behind its middle (z is forward), and half its width */
export function pushBarOf(g: Garage) {
  return { y: specFor(g).wheelR + 0.95, z: -1.18, half: 0.16 };
}

export function loadGarage(): Garage {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Garage, unknown>>;
    return {
      body: typeof g.body === 'string' && Object.prototype.hasOwnProperty.call(BODY_LABEL, g.body) ? (g.body as Body) : DEFAULT_GARAGE.body,
      wheels: typeof g.wheels === 'string' && Object.prototype.hasOwnProperty.call(WHEEL_LABEL, g.wheels) ? (g.wheels as Wheels) : DEFAULT_GARAGE.wheels,
      paint: typeof g.paint === 'string' && Object.prototype.hasOwnProperty.call(PAINTS, g.paint) ? (g.paint as Paint) : DEFAULT_GARAGE.paint,
    };
  } catch {
    return DEFAULT_GARAGE;
  }
}

const CRAFT_KEY = 'andyos-campus-craft-v1';
/** What you have for the water */
export function loadCraft(): WaterBody {
  try {
    const c = localStorage.getItem(CRAFT_KEY) ?? '';
    return isCraft(c) ? c : 'jetski';
  } catch {
    return 'jetski';
  }
}
export function saveCraft(c: WaterBody) {
  try {
    localStorage.setItem(CRAFT_KEY, c);
  } catch {
    /* private mode: for this visit only */
  }
}

export function saveGarage(g: Garage) {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    /* private mode: for this visit only */
  }
}

/* --- Paint patterns ----------------------------------------------------------- */

function patternTexture(kind: 'tartan' | 'carbon'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  if (kind === 'tartan') {
    // Carnegie tartan, more or less: red ground, black and grey bands, a white line
    g.fillStyle = '#b3122b';
    g.fillRect(0, 0, 128, 128);
    const band = (at: number, w: number, colour: string, alpha: number) => {
      g.globalAlpha = alpha;
      g.fillStyle = colour;
      g.fillRect(at, 0, w, 128);
      g.fillRect(0, at, 128, w);
    };
    band(10, 26, '#141414', 0.75);
    band(78, 14, '#2a5a3a', 0.6);
    band(48, 6, '#9a9a9a', 0.7);
    band(104, 3, '#ffffff', 0.85);
    band(60, 2, '#e8c23a', 0.8);
    g.globalAlpha = 1;
  } else {
    // twill weave
    for (let y = 0; y < 128; y += 8) {
      for (let x = 0; x < 128; x += 8) {
        const on = ((x + y) / 8) % 2 === 0;
        const grad = g.createLinearGradient(x, y, x + (on ? 8 : 0), y + (on ? 0 : 8));
        grad.addColorStop(0, on ? '#2a2c30' : '#141518');
        grad.addColorStop(1, on ? '#141518' : '#2a2c30');
        g.fillStyle = grad;
        g.fillRect(x, y, 8, 8);
      }
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(kind === 'tartan' ? 2 : 6, kind === 'tartan' ? 2 : 6);
  t.anisotropy = 4;
  return t;
}

/* --- The models ------------------------------------------------------------------ */

export type VehicleRig = {
  root: THREE.Group;
  /** groups that turn with the bars or the front wheels */
  steer: THREE.Group[];
  /** a steering wheel, turned about its own (y) axis: the kart's */
  steeringWheel: THREE.Group | null;
  wheels: { group: THREE.Group; r: number }[];
  /** where the rider's hips go */
  seat: THREE.Object3D;
  /** where the rider's hands go, left then right: the ends of the bars (turning with them), or the wheel's rim (none on a skateboard or a buggy) */
  grips: THREE.Object3D[];
  /** a skateboard's deck, trucks and wheels, apart from whoever's on it,
      so it can flip and turn under their feet; its origin is the middle
      of the deck */
  deck: THREE.Group | null;
  /** where the back tyres meet the road, for drift sparks */
  rear: THREE.Object3D[];
  /** the ends of the exhausts, for boost flames */
  exhaust: THREE.Object3D[];
  tail: THREE.MeshStandardMaterial;
  /** a sports car's springs, doors and lamps (sportsCarRig.ts) */
  car?: CarRig;
  /** what moves on a craft (craftRig.ts) */
  craft?: CraftParts;
  dispose(): void;
};

export function buildVehicle(g: Garage): VehicleRig {
  if (isCarBody(g.body)) {
    const { pattern, ...coat } = PAINTS[g.paint];
    return buildSportsCar(g.body, g.wheels, { ...coat, map: pattern ? patternTexture(pattern) : null });
  }
  const spec = specFor(g);
  const R = spec.wheelR;
  const geometries: THREE.BufferGeometry[] = [];
  const keep = <G extends THREE.BufferGeometry>(geo: G) => {
    geometries.push(geo);
    return geo;
  };
  const p = PAINTS[g.paint];
  const map = p.pattern ? patternTexture(p.pattern) : null;
  const paint = new THREE.MeshPhysicalMaterial({
    color: p.colour,
    map,
    metalness: p.metalness,
    roughness: p.roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  if (isCraft(g.body)) return buildCraft(g.body, paint, spec.seat);
  const dark = new THREE.MeshStandardMaterial({ color: '#1e1f23', roughness: 0.5, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#dde1e6', roughness: 0.16, metalness: 1 });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#2a2421', roughness: 0.78 });
  const tyre = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.92 });
  const rimColour = { standard: '#c5c9ce', slick: '#d9ad4e', monster: '#2b2b2b', neon: '#17181c' }[g.wheels];
  const rim = new THREE.MeshStandardMaterial({ color: rimColour, roughness: 0.28, metalness: 0.9 });
  const glow = new THREE.MeshStandardMaterial({ color: '#0d2a2e', emissive: '#3ef2ff', emissiveIntensity: 4.5, roughness: 0.4 });
  const head = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff4d6', emissiveIntensity: 2.2, roughness: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ color: '#5a0a0a', emissive: '#ff2a1a', emissiveIntensity: 1.4, roughness: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#9fb4c8', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.45 });
  const materials: THREE.Material[] = [paint, dark, chrome, seatMat, tyre, rim, glow, head, tail, glass];

  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(keep(geo), m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    return o;
  };
  const group = (x = 0, y = 0, z = 0) => {
    const gr = new THREE.Group();
    gr.position.set(x, y, z);
    return gr;
  };
  /** a rod from a to b */
  const rod = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material) => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const o = mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
    o.position.copy(va).add(vb).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.sub(va).normalize());
    return o;
  };
  const blob = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const geo = new THREE.SphereGeometry(1, 24, 16);
    geo.scale(sx, sy, sz);
    const o = mesh(geo, m, x, y, z);
    o.rotation.x = rx;
    return o;
  };

  /** A wheel: tyre, rim and spokes, spinning about x */
  const wheelOf = (r: number, wide: number) => {
    const w = group();
    const tube = g.wheels === 'monster' ? r * 0.3 : g.wheels === 'slick' ? r * 0.14 : r * 0.2;
    const t = keep(new THREE.TorusGeometry(r - tube, tube, 12, 32));
    t.rotateY(Math.PI / 2);
    t.scale(wide * (g.wheels === 'monster' ? 1.7 : g.wheels === 'slick' ? 1.6 : 1.15), 1, 1);
    w.add(mesh(t, tyre));
    const rr = r - tube * 1.6;
    const disc = keep(new THREE.CylinderGeometry(rr, rr, 0.05 * wide, 22));
    disc.rotateZ(Math.PI / 2);
    const d = mesh(disc, g.wheels === 'neon' ? dark : rim);
    w.add(d);
    const spokes = g.wheels === 'monster' ? 6 : 5;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const s = keep(new THREE.BoxGeometry(0.07 * wide, rr * 0.9, 0.035));
      s.translate(0, rr * 0.45, 0);
      const o = mesh(s, rim);
      o.rotation.x = a;
      o.position.x = 0.012 * wide;
      w.add(o);
    }
    if (g.wheels === 'neon') {
      const ring = keep(new THREE.TorusGeometry(rr * 0.92, 0.012, 6, 32));
      ring.rotateY(Math.PI / 2);
      for (const side of [-1, 1]) {
        const o = new THREE.Mesh(ring, glow);
        o.position.x = side * 0.03 * wide;
        w.add(o);
      }
    }
    const hub = keep(new THREE.CylinderGeometry(rr * 0.22, rr * 0.22, 0.09 * wide, 12));
    hub.rotateZ(Math.PI / 2);
    w.add(mesh(hub, chrome));
    return w;
  };

  const root = group();
  const steer: THREE.Group[] = [];
  const wheels: VehicleRig['wheels'] = [];
  const seat = new THREE.Object3D();
  seat.position.set(...spec.seat);
  root.add(seat);
  const rear: THREE.Object3D[] = [];
  const exhaust: THREE.Object3D[] = [];
  const marker = (parent: THREE.Object3D, x: number, y: number, z: number, list: THREE.Object3D[]) => {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    parent.add(o);
    list.push(o);
  };
  let steeringWheel: THREE.Group | null = null;
  const grips: THREE.Object3D[] = [];
  /** a hand's place on `on`: side 1 the rider's left (+x), −1 their right */
  const gripAt = (on: THREE.Object3D, x: number, y: number, z: number) => {
    for (const side of [1, -1]) {
      const g = new THREE.Object3D();
      g.position.set(side * x, y, z);
      on.add(g);
      grips.push(g);
    }
  };
  let deck: THREE.Group | null = null;

  if (g.body === 'sport') {
    const half = spec.wheelbase / 2;
    // back wheel on its swingarm
    const back = group(0, R, -half);
    back.add(wheelOf(R, 1.15));
    root.add(back);
    wheels.push({ group: back.children[0] as THREE.Group, r: R });
    for (const sx of [-0.09, 0.09]) root.add(rod([sx, R + 0.2, -0.12], [sx, R, -half], 0.022, dark));
    // engine, frame, tank, seat, tail
    root.add(mesh(new THREE.BoxGeometry(0.28, 0.3, 0.44), dark, 0, R + 0.2, 0.02));
    for (const sx of [-0.1, 0.1]) root.add(rod([sx, R + 0.62, 0.46], [sx, R + 0.22, -0.18], 0.025, dark));
    root.add(blob(0.2, 0.15, 0.32, paint, 0, R + 0.5, 0.1));
    root.add(blob(0.16, 0.08, 0.34, paint, 0, R + 0.22, 0.12));
    const seatGeo = new THREE.CapsuleGeometry(0.11, 0.28, 4, 12);
    seatGeo.rotateX(Math.PI / 2);
    seatGeo.scale(1.05, 0.45, 1);
    root.add(mesh(seatGeo, seatMat, 0, R + 0.6, -0.26));
    root.add(blob(0.13, 0.1, 0.36, paint, 0, R + 0.56, -0.56, 0.32));
    root.add(mesh(new THREE.BoxGeometry(0.1, 0.05, 0.04), tail, 0, R + 0.62, -0.88));
    // fairing, headlight, screen
    root.add(blob(0.2, 0.2, 0.28, paint, 0, R + 0.52, 0.5));
    root.add(blob(0.07, 0.05, 0.03, head, 0, R + 0.5, 0.77));
    const screen = blob(0.15, 0.13, 0.03, glass, 0, R + 0.76, 0.6, -0.6);
    screen.castShadow = false;
    root.add(screen);
    // exhaust
    root.add(rod([-0.15, R + 0.06, -0.02], [-0.17, R + 0.26, -0.62], 0.04, chrome));
    marker(root, -0.17, R + 0.27, -0.66, exhaust);
    marker(root, 0, 0.03, -half, rear);
    // the front: fork, wheel and bars, turning about the head
    const front = group(0, R + 0.62, 0.48);
    root.add(front);
    steer.push(front);
    for (const sx of [-0.08, 0.08]) front.add(rod([sx, 0, 0], [sx, -0.62, 0.2], 0.022, chrome));
    const fw = group(0, -0.62, 0.2);
    fw.add(wheelOf(R, 1));
    front.add(fw);
    wheels.push({ group: fw.children[0] as THREE.Group, r: R });
    front.add(blob(0.07, 0.03, 0.22, paint, 0, -0.62 + R + 0.06, 0.2));
    front.add(rod([-0.31, 0.12, -0.06], [0.31, 0.12, -0.06], 0.017, dark));
    for (const sx of [-0.29, 0.29]) front.add(rod([sx * 0.88, 0.12, -0.06], [sx * 1.08, 0.12, -0.06], 0.026, seatMat));
    gripAt(front, 0.285, 0.12, -0.06);
  } else if (g.body === 'buggy') {
    const half = spec.wheelbase / 2;
    // the shell: a long teardrop, blunt nose, tapering tail
    const shell = new THREE.SphereGeometry(1, 32, 20);
    const pos = shell.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const taper = z < 0 ? 1 - 0.45 * z * z : 1;
      pos.setXYZ(i, pos.getX(i) * 0.3 * taper, pos.getY(i) * 0.24 * taper, z * 1.3);
    }
    shell.computeVertexNormals();
    root.add(mesh(shell, paint, 0, R + 0.2, 0.05));
    // the canopy over the driver's head, and a number on the side
    const canopy = blob(0.2, 0.12, 0.34, glass, 0, R + 0.34, 0.62);
    canopy.castShadow = false;
    root.add(canopy);
    root.add(blob(0.302, 0.12, 0.2, head, 0, R + 0.2, 1.3));
    for (const sx of [-1, 1]) root.add(blob(0.012, 0.09, 0.16, chrome, sx * 0.29, R + 0.22, -0.1));
    root.add(mesh(new THREE.BoxGeometry(0.16, 0.04, 0.03), tail, 0, R + 0.24, -1.24));
    // the push bar, for the pushers on the hills
    const bar = pushBarOf(g);
    root.add(rod([0, R + 0.38, -0.95], [0, bar.y, bar.z], 0.022, chrome));
    root.add(rod([-bar.half, bar.y, bar.z], [bar.half, bar.y, bar.z], 0.02, chrome));
    // two wheels behind, half inside the shell, one steering in front
    for (const sx of [-spec.track, spec.track]) {
      const back = group(sx, R, -half);
      back.add(wheelOf(R, 0.9));
      root.add(back);
      wheels.push({ group: back.children[0] as THREE.Group, r: R });
      marker(root, sx, 0.03, -half, rear);
    }
    const front = group(0, R, half);
    const fw = wheelOf(R, 0.9);
    front.add(fw);
    root.add(front);
    steer.push(front);
    wheels.push({ group: fw, r: R });
    marker(root, 0, R + 0.2, -1.3, exhaust);
  } else if (g.body === 'skate') {
    const top = deckTop(R);
    const mid = top - PLY / 2;
    deck = group(0, mid, 0);
    root.add(deck);
    // the deck: a long oval of ply, its nose and tail kicked up; paint
    // underneath, grip tape on top
    const plank = (wide: number, thick: number) => {
      const geo = new THREE.CapsuleGeometry(wide, 0.56, 6, 20);
      geo.rotateX(Math.PI / 2);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i);
        const kick = Math.max(0, Math.abs(z) - 0.26);
        pos.setY(i, (pos.getY(i) / wide) * (thick / 2) + kick * kick * 2.6);
      }
      geo.computeVertexNormals();
      return geo;
    };
    deck.add(mesh(plank(0.105, PLY), paint));
    const grip = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.98 });
    materials.push(grip);
    deck.add(mesh(plank(0.101, PLY), grip, 0, 0.003, 0));
    // trucks and wheels: urethane, in the wheels' colour
    const urethane = g.wheels === 'neon' ? glow : new THREE.MeshStandardMaterial({ color: { standard: '#efe9dc', slick: '#e2b24a', monster: '#34363a', neon: '#3ef2ff' }[g.wheels], roughness: 0.45 });
    if (urethane !== glow) materials.push(urethane);
    const wide = g.wheels === 'monster' ? 0.05 : g.wheels === 'slick' ? 0.028 : 0.036;
    const axleY = R - mid;
    for (const sz of [-TRUCK, TRUCK]) {
      deck.add(mesh(new THREE.BoxGeometry(0.06, 0.012, 0.075), chrome, 0, -PLY / 2 - 0.006, sz));
      deck.add(rod([0, -PLY / 2 - 0.01, sz], [0, axleY, sz * 0.93], 0.016, chrome));
      deck.add(rod([-0.1, axleY, sz * 0.93], [0.1, axleY, sz * 0.93], 0.007, chrome));
      for (const sx of [-0.1, 0.1]) {
        const w = group(sx, axleY, sz * 0.93);
        const tyreGeo = new THREE.CylinderGeometry(R, R, wide, 18);
        tyreGeo.rotateZ(Math.PI / 2);
        w.add(mesh(tyreGeo, urethane));
        // a bearing and a mark, so it's seen to spin
        const cap = new THREE.CylinderGeometry(R * 0.45, R * 0.45, wide + 0.004, 10);
        cap.rotateZ(Math.PI / 2);
        w.add(mesh(cap, dark));
        w.add(mesh(new THREE.BoxGeometry(wide + 0.006, R * 0.5, 0.008), chrome, 0, R * 0.55, 0));
        deck.add(w);
        wheels.push({ group: w, r: R });
      }
    }
    for (const sx of [-0.1, 0.1]) marker(root, sx, 0.02, -TRUCK, rear);
    marker(root, 0, top + 0.05, -0.42, exhaust);
  } else if (g.body === 'scooter') {
    const half = spec.wheelbase / 2;
    const back = group(0, R, -half);
    back.add(wheelOf(R, 1.25));
    root.add(back);
    wheels.push({ group: back.children[0] as THREE.Group, r: R });
    // floorboard, rear body, seat, leg shield
    root.add(mesh(new THREE.BoxGeometry(0.36, 0.06, 0.62), dark, 0, R + 0.06, 0.06));
    root.add(blob(0.25, 0.24, 0.44, paint, 0, R + 0.32, -0.36));
    const seatGeo = new THREE.CapsuleGeometry(0.13, 0.34, 4, 12);
    seatGeo.rotateX(Math.PI / 2);
    seatGeo.scale(1, 0.42, 1);
    root.add(mesh(seatGeo, seatMat, 0, R + 0.58, -0.3));
    const shield = new THREE.CapsuleGeometry(0.19, 0.46, 4, 14);
    shield.scale(1, 1, 0.24);
    const shieldMesh = mesh(shield, paint, 0, R + 0.46, 0.42);
    shieldMesh.rotation.x = -0.16;
    root.add(shieldMesh);
    root.add(mesh(new THREE.BoxGeometry(0.12, 0.05, 0.04), tail, 0, R + 0.42, -0.79));
    root.add(rod([0.17, R + 0.04, -0.3], [0.19, R + 0.1, -0.7], 0.035, chrome));
    marker(root, 0.19, R + 0.1, -0.74, exhaust);
    marker(root, 0, 0.03, -half, rear);
    // steering column, bars and the front wheel
    const front = group(0, R + 0.5, 0.5);
    root.add(front);
    steer.push(front);
    front.add(rod([0, 0.42, -0.1], [0, -0.5, 0.09], 0.028, dark));
    const fw = group(0, -0.5, 0.09);
    fw.add(wheelOf(R, 1.1));
    front.add(fw);
    wheels.push({ group: fw.children[0] as THREE.Group, r: R });
    front.add(blob(0.1, 0.06, 0.2, paint, 0, -0.5 + R + 0.06, 0.09));
    front.add(blob(0.16, 0.08, 0.1, paint, 0, 0.42, -0.08));
    front.add(blob(0.065, 0.065, 0.03, head, 0, 0.43, 0.02));
    front.add(rod([-0.28, 0.44, -0.12], [0.28, 0.44, -0.12], 0.016, chrome));
    for (const sx of [-0.26, 0.26]) front.add(rod([sx * 0.85, 0.44, -0.12], [sx * 1.1, 0.44, -0.12], 0.024, seatMat));
    gripAt(front, 0.255, 0.44, -0.12);
  } else {
    const deck = R * 0.6 + 0.12;
    const tx = 0.58;
    const half = spec.wheelbase / 2;
    for (const sx of [-tx, tx]) {
      const back = group(sx, R, -half);
      back.add(wheelOf(R, 1.5));
      root.add(back);
      wheels.push({ group: back.children[0] as THREE.Group, r: R });
      marker(root, sx, 0.03, -half, rear);
      const f = group(sx, R, half);
      const fw = wheelOf(R, 1.25);
      f.add(fw);
      root.add(f);
      steer.push(f);
      wheels.push({ group: fw, r: R });
    }
    // chassis tray, axles, side pods, nose, bumper, wing
    root.add(mesh(new THREE.BoxGeometry(0.8, 0.04, 1.42), dark, 0, deck - 0.06, 0));
    root.add(rod([-tx, R, -half], [tx, R, -half], 0.025, chrome));
    root.add(rod([-tx + 0.05, R, half], [tx - 0.05, R, half], 0.02, dark));
    const pod = new THREE.CapsuleGeometry(0.1, 0.56, 4, 12);
    pod.rotateX(Math.PI / 2);
    pod.scale(1, 0.8, 1);
    for (const sx of [-0.38, 0.38]) root.add(mesh(pod.clone(), paint, sx, deck + 0.04, -0.02));
    pod.dispose();
    root.add(blob(0.3, 0.12, 0.36, paint, 0, deck + 0.04, 0.6));
    root.add(blob(0.05, 0.04, 0.02, head, -0.14, deck + 0.08, 0.95));
    root.add(blob(0.05, 0.04, 0.02, head, 0.14, deck + 0.08, 0.95));
    root.add(rod([-0.42, deck, 0.92], [0.42, deck, 0.92], 0.025, chrome));
    root.add(rod([-0.5, deck + 0.02, -0.82], [0.5, deck + 0.02, -0.82], 0.03, chrome));
    root.add(mesh(new THREE.BoxGeometry(0.92, 0.035, 0.2), paint, 0, deck + 0.56, -0.74));
    for (const sx of [-0.3, 0.3]) root.add(rod([sx, deck + 0.1, -0.68], [sx, deck + 0.55, -0.74], 0.02, dark));
    root.add(mesh(new THREE.BoxGeometry(0.22, 0.05, 0.03), tail, 0, deck + 0.48, -0.85));
    // seat, engine, exhaust
    const bucket = new THREE.CapsuleGeometry(0.17, 0.12, 4, 14);
    bucket.scale(1.1, 1, 0.75);
    root.add(mesh(bucket, seatMat, 0, deck + 0.18, -0.32));
    root.add(mesh(new THREE.BoxGeometry(0.26, 0.24, 0.24), dark, 0.2, deck + 0.14, -0.62));
    root.add(rod([-0.16, deck + 0.18, -0.55], [-0.22, deck + 0.3, -0.86], 0.035, chrome));
    marker(root, -0.22, deck + 0.31, -0.9, exhaust);
    // steering column and wheel
    root.add(rod([0, deck + 0.02, 0.6], [0, deck + 0.36, 0.2], 0.02, dark));
    const column = group(0, deck + 0.38, 0.17);
    column.rotation.x = -0.95;
    const sw = keep(new THREE.TorusGeometry(0.13, 0.018, 8, 24));
    sw.rotateX(Math.PI / 2);
    steeringWheel = new THREE.Group();
    steeringWheel.add(mesh(sw, dark));
    steeringWheel.add(mesh(new THREE.BoxGeometry(0.24, 0.02, 0.03), dark));
    column.add(steeringWheel);
    // (at ten to two, on the rim)
    gripAt(steeringWheel, 0.115, 0, 0.06);
    root.add(column);
  }

  // (for the rider, who's given the seat: Ride.tsx)
  seat.userData.grips = grips;
  return {
    root,
    steer,
    steeringWheel,
    wheels,
    seat,
    grips,
    deck,
    rear,
    exhaust,
    tail,
    dispose() {
      geometries.forEach((geo) => geo.dispose());
      root.traverse((o) => {
        if (o instanceof THREE.Mesh && !geometries.includes(o.geometry)) o.geometry.dispose();
      });
      materials.forEach((m) => m.dispose());
      map?.dispose();
    },
  };
}
