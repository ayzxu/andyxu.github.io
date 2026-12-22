/* sportsCars — the four sports cars: what they're called, how big they are
   and how they drive (carDrive.ts makes them do it; sportsCarModel.ts is
   what they look like). They're in the garage, and now and then one of them
   goes by in the traffic, where you can take it like any other car.

   None of them is a real make. They're meant to feel as different as they
   look:
     Bessemer    muscle. A great shove from nothing, a tail that steps out
                 whenever you're greedy, soft springs, long gears. The blower
                 comes on at once and lasts, but doesn't add as much.
     Tanuki      a tuned coupé. Not the most power, but it turns best and
                 slides longest; a big turbo that takes its time, then goes
                 off like a rocket.
     Razorbill   a wedge with its engine in the middle: quick at everything,
                 sticks, and gives fair warning.
     Peregrine   the fastest thing on campus. Presses itself into the road
                 the faster it goes, changes gear in a blink, and asks you
                 to brake in good time. */

import type { CarKit } from './carDrive';
import type { Spec, Wheels } from './vehicle';

export type CarBody = 'bessemer' | 'tanuki' | 'razorbill' | 'peregrine';
export const CAR_BODIES: readonly CarBody[] = ['bessemer', 'tanuki', 'razorbill', 'peregrine'];
export const isCarBody = (b: string): b is CarBody => (CAR_BODIES as readonly string[]).includes(b);

export type CarSize = {
  len: number;
  wid: number;
  height: number;
  wheelbase: number;
  /** front and back: tyre radius, tyre width, and how far out the middle of the tyre is */
  wheelR: [number, number];
  tyre: [number, number];
  track: [number, number];
  /** where the driver's hips go, and their eyes: height, and ahead of the middle */
  seat: [number, number, number];
  eye: [number, number];
};

export const CAR_SIZE: Record<CarBody, CarSize> = {
  bessemer: { len: 4.8, wid: 1.98, height: 1.33, wheelbase: 2.8, wheelR: [0.345, 0.355], tyre: [0.26, 0.32], track: [0.82, 0.81], seat: [0.36, 0.4, -0.42], eye: [1.06, -0.4] },
  tanuki: { len: 4.4, wid: 1.96, height: 1.26, wheelbase: 2.56, wheelR: [0.33, 0.335], tyre: [0.27, 0.3], track: [0.82, 0.82], seat: [0.36, 0.37, -0.26], eye: [1.0, -0.26] },
  razorbill: { len: 4.53, wid: 1.98, height: 1.12, wheelbase: 2.66, wheelR: [0.335, 0.35], tyre: [0.25, 0.32], track: [0.835, 0.82], seat: [0.36, 0.35, -0.24], eye: [0.93, -0.22] },
  peregrine: { len: 4.7, wid: 2.04, height: 1.08, wheelbase: 2.74, wheelR: [0.34, 0.36], tyre: [0.27, 0.34], track: [0.85, 0.83], seat: [0.36, 0.33, -0.2], eye: [0.9, -0.2] },
};

type Drive = {
  /** m/s, without the turbo */
  top: number;
  /** most yaw rate, rad/s, and how a drift turns and charges */
  turn: number;
  driftTurn: number;
  driftCharge: number;
  kit: CarKit;
};

const DRIVE: Record<CarBody, Drive> = {
  bessemer: {
    top: 52,
    turn: 1.3,
    driftTurn: 1.02,
    driftCharge: 1.2,
    kit: {
      launch: 13,
      power: 460,
      brakes: 24,
      gears: [0.36, 0.62, 0.83, 1],
      shift: 0.2,
      grip: [21, 0.12],
      loose: 0.24,
      angle: 1.25,
      squat: 0.0042,
      roll: 0.034,
      turbo: { lasts: 3.4, lag: 0.12, power: 1.45, top: 10, fill: 11, driftFill: 3.6 },
    },
  },
  tanuki: {
    top: 56,
    turn: 1.55,
    driftTurn: 1.12,
    driftCharge: 1.45,
    kit: {
      launch: 12,
      power: 440,
      brakes: 27,
      gears: [0.28, 0.46, 0.64, 0.82, 1],
      shift: 0.13,
      grip: [28, 0.14],
      loose: 0.13,
      angle: 1.1,
      squat: 0.0026,
      roll: 0.02,
      turbo: { lasts: 2.6, lag: 0.55, power: 2, top: 15, fill: 10, driftFill: 2.6 },
    },
  },
  razorbill: {
    top: 66,
    turn: 1.45,
    driftTurn: 1,
    driftCharge: 1,
    kit: {
      launch: 15,
      power: 690,
      brakes: 30,
      gears: [0.27, 0.44, 0.6, 0.76, 0.89, 1],
      shift: 0.09,
      grip: [27, 0.17],
      loose: 0.07,
      angle: 0.95,
      squat: 0.002,
      roll: 0.014,
      turbo: { lasts: 2.8, lag: 0.28, power: 1.6, top: 13, fill: 10, driftFill: 3.2 },
    },
  },
  peregrine: {
    top: 76,
    turn: 1.35,
    driftTurn: 0.95,
    driftCharge: 0.9,
    kit: {
      launch: 17,
      power: 980,
      brakes: 33,
      gears: [0.25, 0.4, 0.54, 0.68, 0.8, 0.91, 1],
      shift: 0.05,
      grip: [26, 0.24],
      loose: 0.05,
      angle: 0.85,
      squat: 0.0016,
      roll: 0.01,
      turbo: { lasts: 2.4, lag: 0.18, power: 1.55, top: 16, fill: 12, driftFill: 3.6 },
    },
  },
};

/** What each set of wheels does to a car: top speed, grip, how readily its
    tail comes out, how it drifts */
const SET: Record<Wheels, { top: number; grip: number; loose: number; drift: number; launch: number }> = {
  standard: { top: 1, grip: 1, loose: 1, drift: 1, launch: 1 },
  // no tread: they stick, a little slippery through the air, slow to let go
  slick: { top: 1.02, grip: 1.08, loose: 0.7, drift: 0.85, launch: 1.03 },
  // a lift and knobbly tyres: a shove off the line, and it wallows after
  monster: { top: 0.93, grip: 0.92, loose: 1.3, drift: 0.95, launch: 1.08 },
  neon: { top: 0.99, grip: 0.98, loose: 1.15, drift: 1.2, launch: 1 },
};

/** How far a car's body is lifted on monster wheels, and how much bigger they are */
export const LIFT = 0.1;
export const MONSTER = 1.1;

export function sportsSpec(body: CarBody, wheels: Wheels = 'standard'): Spec {
  const size = CAR_SIZE[body];
  const d = DRIVE[body];
  const w = SET[wheels];
  const half = size.wid / 2;
  const up = wheels === 'monster' ? LIFT : 0;
  // circles as wide as the car, nose to tail (as carjack.ts makes the traffic's)
  const reach = size.len / 2 - half;
  const footprint: [number, number][] = [
    [reach, half],
    [0, half],
    [-reach, half],
  ];
  const kit: CarKit = {
    ...d.kit,
    launch: d.kit.launch * w.launch,
    grip: [d.kit.grip[0] * w.grip, d.kit.grip[1] * w.grip],
    loose: d.kit.loose * w.loose,
    squat: d.kit.squat * (up ? 1.7 : 1),
    roll: d.kit.roll * (up ? 1.9 : 1),
  };
  return {
    body,
    maxSpeed: d.top * w.top,
    accel: kit.launch,
    turn: d.turn,
    driftCharge: d.driftCharge * w.drift,
    driftTurn: d.driftTurn,
    // (its body rolls on its springs by itself: carDrive.ts)
    lean: 0,
    steerAngle: 0.5,
    wheelR: size.wheelR[0] * (up ? MONSTER : 1),
    wheelbase: size.wheelbase,
    radius: half,
    footprint,
    track: size.track[0],
    seat: [size.seat[0], size.seat[1] + up, size.seat[2]],
    eye: [size.eye[0] + up, size.eye[1]],
    car: kit,
    view: { aim: size.height + up + 0.42, back: size.len * 0.62 },
  };
}

/** What each is like, for the garage */
export const CAR_BLURB: Record<CarBody, string> = {
  bessemer: 'Muscle. All shove, and the tail comes out when you’re greedy.',
  tanuki: 'Turns best, slides longest. The turbo takes a breath, then goes off.',
  razorbill: 'Engine in the middle, glued to the road, quick at everything.',
  peregrine: 'The fastest thing on campus. Brake early.',
};

/** The best a car can do: its top speed with the turbo right up, m/s */
export const flatOut = (body: CarBody) => DRIVE[body].top + DRIVE[body].kit.turbo.top;
