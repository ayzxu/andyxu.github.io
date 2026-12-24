/* sportsCarRig — a sports car put together to be driven: the body on its
   springs (it tips and rolls over its wheels, carDrive.ts), wheels that
   steer and turn, a steering wheel for your hands, doors that open as you
   get in and out, lamps that answer the brakes and the dark. It's a
   VehicleRig like the garage's other rides (vehicle.ts), with a bit more.

   The doors open each car's own way: the Bessemer's and the Tanuki's swing,
   the Razorbill's go straight up at the front hinge, the Peregrine's up and
   out like wings. */

import * as THREE from 'three';
import { carMaterial, glassMaterial, type Lamps } from './carKit';
import { wheelGeometry } from './carWheels';
import { COLUMN_TILT, carParts } from './sportsCarModel';
import { CAR_SIZE, LIFT, MONSTER, type CarBody } from './sportsCars';
import type { RideState } from './drive';
import type { PlayerState } from './runner';
import { sideOf } from './carPark';
import type { Spec, VehicleRig, Wheels } from './vehicle';

export type CarRig = {
  body: CarBody;
  /** what's on the springs */
  chassis: THREE.Group;
  lamps: Lamps;
  doors: [THREE.Group, THREE.Group];
  /** how far each door is open, 0 … 1 (left, right) */
  open: [number, number];
  /** whether you were in it last frame, and, just out of it, which door
      you've left open and for how much longer (seconds) */
  crew: { in: boolean; side: 0 | 1; hold: number };
  /** how bright the brake lights are, following the pedal */
  brake: number;
};

/** What the car's painted: garage paints, or a car in the traffic's colour */
export type CarPaint = { colour: THREE.ColorRepresentation; metalness: number; roughness: number; map?: THREE.Texture | null };

/** Doors right open: turned about x (up), y (out, for the left one) and z */
export const OPEN: Record<CarBody, [number, number, number]> = {
  bessemer: [0, -1.05, 0],
  tanuki: [0, -1.0, 0],
  razorbill: [1.05, -0.1, -0.06],
  peregrine: [0.85, -0.42, -0.3],
};

export function buildSportsCar(id: CarBody, wheels: Wheels, paint: CarPaint): VehicleRig {
  const parts = carParts(id);
  const size = CAR_SIZE[id];
  const big = wheels === 'monster' ? MONSTER : 1;
  const up = wheels === 'monster' ? LIFT : 0;
  const lamps: Lamps = new THREE.Vector4(1, 1, 0.1, 0.1);
  const skin = carMaterial(paint, lamps);
  const glass = glassMaterial();
  // (the ride's other models have a brake light of their own; a car's are in its skin)
  const tail = new THREE.MeshStandardMaterial();

  const solid = (g: THREE.BufferGeometry, m: THREE.Material = skin) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const pane = (g: THREE.BufferGeometry) => {
    const o = new THREE.Mesh(g, glass);
    o.userData.noAO = true;
    o.renderOrder = 1;
    return o;
  };

  const root = new THREE.Group();
  // the body turns on its springs about axle height
  const axle = size.wheelR[0] * big;
  const chassis = new THREE.Group();
  chassis.position.y = axle;
  root.add(chassis);
  const shell = new THREE.Group();
  shell.position.y = up - axle;
  chassis.add(shell);
  shell.add(solid(parts.body));
  if (parts.glass) shell.add(pane(parts.glass));

  const doors = ([1, -1] as const).map((s) => {
    const door = parts.doors[s > 0 ? 'left' : 'right'];
    const [hx, hy, hz] = parts.hinge;
    const hinge = new THREE.Group();
    hinge.position.set(s * hx, hy, hz);
    for (const o of [solid(door.body), ...(door.glass ? [pane(door.glass)] : [])]) {
      o.position.set(-s * hx, -hy, -hz);
      hinge.add(o);
    }
    shell.add(hinge);
    return hinge;
  }) as [THREE.Group, THREE.Group];

  /* wheels, on the road: the body moves over them */
  const steer: THREE.Group[] = [];
  const spun: VehicleRig['wheels'] = [];
  const rear: THREE.Object3D[] = [];
  for (const end of [0, 1] as const)
    for (const s of [1, -1]) {
      const r = size.wheelR[end] * big;
      const hub = new THREE.Group();
      hub.position.set(s * size.track[end], r, (end ? -1 : 1) * (size.wheelbase / 2));
      root.add(hub);
      if (!end) steer.push(hub);
      const spin = new THREE.Group();
      hub.add(spin);
      const w = solid(wheelGeometry(id, wheels, end));
      // (made for the left: turned round for the right)
      if (s < 0) w.rotation.y = Math.PI;
      w.scale.setScalar(big);
      spin.add(w);
      spun.push({ group: spin, r });
      const brake = solid(parts.calipers[end]);
      if (s < 0) brake.scale.x = -1;
      hub.add(brake);
      if (end) {
        const mark = new THREE.Object3D();
        mark.position.set(s * size.track[1], 0.03, -size.wheelbase / 2);
        root.add(mark);
        rear.push(mark);
      }
    }

  const seat = new THREE.Object3D();
  seat.position.set(...size.seat);
  shell.add(seat);

  const column = new THREE.Group();
  column.position.set(...parts.column);
  column.rotation.x = COLUMN_TILT;
  shell.add(column);
  // (steeringWheel turns about its y, as the kart's does: stood up on it here)
  const rim = new THREE.Group();
  rim.rotation.x = Math.PI / 2;
  column.add(rim);
  const steeringWheel = new THREE.Group();
  rim.add(steeringWheel);
  const sw = solid(parts.steeringWheel);
  sw.rotation.x = -Math.PI / 2;
  steeringWheel.add(sw);
  const grips = [1, -1].map((s) => {
    const g = new THREE.Object3D();
    // at a quarter to three, on the driver's side of the rim
    g.position.set(s * 0.162, -0.012, -0.03);
    steeringWheel.add(g);
    return g;
  });
  seat.userData.grips = grips;

  const exhaust = parts.pipes.map((p) => {
    const o = new THREE.Object3D();
    o.position.set(...p);
    shell.add(o);
    return o;
  });

  return {
    root,
    steer,
    steeringWheel,
    wheels: spun,
    seat,
    grips,
    deck: null,
    rear,
    exhaust,
    tail,
    car: { body: id, chassis, lamps, doors, open: [0, 0], crew: { in: false, side: 0, hold: 0 }, brake: 0 },
    // (the geometry's shared, and kept)
    dispose() {
      skin.dispose();
      glass.dispose();
      tail.dispose();
      paint.map?.dispose();
    },
  };
}

/** Put a car where its physics says: on the road, turned (and swung out in
    a slide), its wheels rolling and steering, the steering wheel in your
    hands going round with them */
export function driveRig(rig: VehicleRig, r: RideState, spec: Spec, dt: number) {
  rig.root.position.set(r.x, r.y, r.z);
  rig.root.rotation.set(-r.pitch, r.heading + r.slide + Math.PI, -r.lean, 'YXZ');
  // in a drift the front points back along the way you're going
  const angle = r.drift ? -r.drift * spec.steerAngle * 0.65 + r.steer * 0.12 : r.steer * spec.steerAngle * lock(r.speed);
  for (const g of rig.steer) g.rotation.y += (angle - g.rotation.y) * Math.min(1, dt * 14);
  if (rig.steeringWheel) rig.steeringWheel.rotation.y = rig.steer[0].rotation.y * 2.6;
  for (const w of rig.wheels) w.group.rotation.x = r.rolled / w.r;
}

/** The front wheels turn less the faster you go: at speed a twitch is plenty */
export const lock = (v: number) => 1 / (1 + Math.max(0, Math.abs(v) - 8) * 0.045);

/** The sports car you're at the wheel of just now, if you are (Ride.tsx or
    TakenCar.tsx says which each frame): CarFx.tsx draws its flames, smoke
    and light */
export const atWheel: { rig: VehicleRig | null } = { rig: null };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** How bright each lamp is by day, and by night */
export const LAMP = { head: [0.75, 2.6], tail: [0.35, 0.9], brake: 2.6, flash: 1.6 } as const;

/** A frame for what a car does by itself: its body on its springs, its
    lamps (`night` 0…1; `lit` false for one left parked), and its doors:
    the one on your side open as you get in, and for a moment behind you as
    you get out. `yours`: you're in it (or getting in). */
export function settleCar(rig: VehicleRig, r: RideState, s: PlayerState, yours: boolean, night: number, lit: boolean, dt: number) {
  const c = rig.car;
  if (!c) return;
  c.chassis.rotation.set(-(r.car?.squat ?? 0), 0, r.car?.roll ?? 0);
  const { crew } = c;
  const b = yours ? s.boarding : null;
  if (b) {
    crew.side = sideOf(r.x, r.z, r.heading, b.from[0], b.from[2]) > 0 ? 0 : 1;
    crew.hold = b.t < b.T * 0.9 ? 0.02 : 0;
  } else if (crew.in && !yours) {
    crew.side = sideOf(r.x, r.z, r.heading, s.x, s.z) > 0 ? 0 : 1;
    crew.hold = 0.55;
  }
  crew.in = yours;
  crew.hold -= dt;
  const [x, y, z] = OPEN[c.body];
  for (const i of [0, 1] as const) {
    const ajar = crew.hold > -dt && crew.side === i && (!yours || !!b);
    c.open[i] += ((ajar ? 1 : 0) - c.open[i]) * (1 - Math.exp(-(ajar ? 15 : 10) * dt));
    if (c.open[i] < 0.004 && !ajar) c.open[i] = 0;
    const k = c.open[i] * c.open[i] * (3 - 2 * c.open[i]);
    c.doors[i].rotation.set(x * k, i ? -y * k : y * k, i ? -z * k : z * k);
  }
  c.brake += ((r.braking ? 1 : 0) - c.brake) * (1 - Math.exp(-24 * dt));
  const n = clamp01(night);
  if (!lit) c.lamps.set(0.12, 0.12 + LAMP.brake * c.brake, 0.12, 0.12);
  else c.lamps.set(LAMP.head[0] + (LAMP.head[1] - LAMP.head[0]) * n, LAMP.tail[0] + (LAMP.tail[1] - LAMP.tail[0]) * n + LAMP.brake * c.brake, 0.12, 0.12);
}
