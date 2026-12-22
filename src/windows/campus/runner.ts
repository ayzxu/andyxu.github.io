/* runner — the student you run around campus as: their state (shared by
   the window, which feeds it keys and drags, and the scene, which moves
   them and the camera), and their body. The body is smooth, tapered shapes
   hung on a skeleton of joints, animated by hand rather than from motion
   capture: a walk that becomes a run that becomes a sprint, arms swinging
   against the legs, the body leaning into the run and into turns, breathing
   while standing, a tuck in the air. Each frame the body settles so the
   lowest point of either shoe rests on the floor under it, on slopes,
   kerbs and bridge decks alike. On a ride they sit it, hands on the bars,
   leaning with it; with the jetpack on, it takes the backpack's place.

   Once the people's MakeHuman figures load (humans.ts), the runner is one
   of them too: the same skinned body as everyone else on campus, in a CMU
   red jacket and jeans, its joints set where the skeleton says and posed
   each frame from this rig. The turned shapes are only the stand-in until
   then (or if the figures never come).

   The figure faces +z in its own space; its left is +x. */

import * as THREE from 'three';
import { groundAt, isFree } from './world';
import { initialRide, type Boarding, type RideState } from './drive';
import { SKATE_HIPS, type Body, type Spec } from './vehicle';
import { isCarBody } from './sportsCars';
import { carSpot } from './carPark';
import { LOB_RELEASE, PASS_RELEASE } from './arena';
import { thrownBody, type Thrown } from './thrown';
import { PUSH_OFF, PUSH_ON, PUSH_STEP, SKATE_TUCK, STUMBLE, landCrouch, popPitch, skateYaw, stumbling, type SkateState } from './skate';
import { Joint, loadHumans, type HumanCrowd, type Skeleton } from './humans';
import { initialHop, type HopState } from './hop';
import { initialGlide, type Glide } from './glide';
import { armsAt, bodyAt, HANG_ARMS, LIFT, offRim, type Arm, type DunkId } from './dunks';
import { CHANNELS, Ch, fadeFor, lawnFrame, readyFrame, type LawnMove } from './lawnMoves';
import { SET, savePose, type Dive } from './keeping';
import { restOnKnees, type KneeRest } from './kneeRest';
import { blendTime } from './poseFlow';
import { cadenceAt, hipHeight, legAt, standing as standOn, standingHeight, strideAt, type Leg, type LegSize } from './gait';

export type Mode = 'walk' | 'fly' | 'ride';

export type PlayerState = {
  x: number;
  z: number;
  /** height of the feet */
  y: number;
  /** velocity over the ground and up, m/s */
  vx: number;
  vz: number;
  vy: number;
  speed: number;
  airborne: boolean;
  /** standing on a bridge deck, with a drop beside it */
  onDeck: boolean;
  /** a jump asked for, taken on the next frame if on the ground */
  jump: boolean;
  /** bunny hopping: the chain, and the timing of landings and presses */
  hop: HopState;
  /** sat at the chess table: where, and facing it (null on your feet) */
  seat: { x: number; z: number; facing: number; orbit?: number } | null;
  /** the way the runner faces: 0 is north (−z), positive turns west */
  facing: number;
  /** how fast the facing is turning, rad/s (the body leans into it) */
  turnRate: number;
  /** the camera: which way it looks (0 north, positive west) and up/down */
  yaw: number;
  pitch: number;
  /** how far behind the runner the camera would like to be, and is */
  zoom: number;
  camDist: number;
  /** and how far back it's asked to be, eased (speeding up, a zoom) */
  camWant: number;
  /** the chase camera's come right in to the runner's head (a tight spot):
      the runner hides, as they would fill the view */
  camClose: boolean;
  /** the camera's easing over from one place to another (cameraFlow.ts),
      and isn't in your head: you're to be seen, whichever view it is */
  camOut: boolean;
  /** the camera's aim height, smoothed so steps and jumps don't jolt it */
  camY: number;
  mode: Mode;
  keys: Set<string>;
  /** the touch stick, −1…1 (y down is forward) */
  joy: { x: number; y: number };
  /** drag since the last frame, in pixels */
  lookDX: number;
  lookDY: number;
  fly: { angle: number; radius: number; height: number; dragging: boolean };
  /** seconds since the view was last turned by hand */
  lookIdle: number;
  /** the place you went to with Go to, named until you walk away from it */
  goal: { n: string; x: number; z: number } | null;
  /** the motorcycle (or whatever the garage made it), ridden or parked */
  ride: RideState;
  /** getting on it (or into a car): the hop up onto the seat, or null */
  boarding: Boarding | null;
  /** the jetpack: worn or not, fuel 0…1, and how hard it's firing 0…1 */
  jet: { equipped: boolean; fuel: number; thrust: number };
  /** the jetpack's fold-out wings, and a tap of Shift (or Glide) asking
      for them to open or fold */
  glide: Glide;
  glideAsk: boolean;
  /** a snowball asked for, and seconds since the last one left the hand */
  throwAsk: boolean;
  throwT: number;
  /** the garage is open: the camera circles the ride */
  showroom: boolean;
  /** the closet is open: the camera circles you */
  dressing: boolean;
  /** thrown off the ride in a crash (thrown.ts): tumbling, down, or getting up; null on your feet */
  thrown: Thrown | null;
};

/** Hamerschlag Hall, at the far end of the Mall */
const HAMERSCHLAG = { x: -333.6, z: 93.2 };

/** Where you arrive: on the Mall by the College of Fine Arts, looking up it
    to Hamerschlag Hall, the view on half the brochures */
export function initialPlayer(): PlayerState {
  const x = -61.5;
  const z = 167.4;
  const toward = Math.atan2(-(HAMERSCHLAG.x - x), -(HAMERSCHLAG.z - z));
  return {
    x,
    z,
    y: groundAt(x, z),
    vx: 0,
    vz: 0,
    vy: 0,
    speed: 0,
    airborne: false,
    onDeck: false,
    jump: false,
    hop: initialHop(),
    seat: null,
    facing: toward,
    turnRate: 0,
    yaw: toward,
    pitch: -0.14,
    zoom: 5.2,
    camDist: 5.2,
    camWant: 5.2,
    camClose: false,
    camOut: false,
    camY: groundAt(x, z) + 1.75,
    mode: 'walk',
    keys: new Set(),
    joy: { x: 0, y: 0 },
    lookDX: 0,
    lookDY: 0,
    fly: { angle: 0.6, radius: 520, height: 210, dragging: false },
    lookIdle: 0,
    goal: null,
    ride: parkBeside(x, z, toward),
    boarding: null,
    jet: { equipped: false, fuel: 1, thrust: 0 },
    glide: initialGlide(),
    glideAsk: false,
    throwAsk: false,
    throwT: 9,
    showroom: false,
    dressing: false,
    thrown: null,
  };
}

/** The ride waits a couple of steps to your right, pointing the way you look */
export function parkBeside(x: number, z: number, facing: number, spec?: Spec): RideState {
  // (a car needs more room, and is parked with its door beside you)
  const spot = spec?.car ? carSpot(x, z, undefined, facing, spec) : null;
  if (spot) return initialRide(spot.x, spot.z, spot.heading);
  const right = { x: Math.cos(facing), z: -Math.sin(facing) };
  for (const d of [2.4, -2.4, 3.6, -3.6]) {
    const px = x + right.x * d;
    const pz = z + right.z * d;
    if (isFree(px, pz, 0.7)) return initialRide(px, pz, facing);
  }
  return initialRide(x, z, facing);
}

/* --- The body ---------------------------------------------------------------- */

type Pair = [THREE.Group, THREE.Group];

export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  hip: Pair;
  knee: Pair;
  ankle: Pair;
  shoulder: Pair;
  elbow: Pair;
  /** heel and toe of each shoe's sole */
  soles: THREE.Object3D[];
  /** the jetpack (hidden until worn), its flames, and the backpack it replaces */
  jet: THREE.Group;
  flames: THREE.Mesh[];
  /** the jetpack's wings (pivots at the root, left then right) and the lights at their tips */
  wings: THREE.Group[];
  tips: THREE.Object3D[];
  /** a tennis racket, in the right hand */
  racket: THREE.Group;
  /** the palms, left then right: where a ball held in them goes */
  hands: THREE.Object3D[];
  pack: THREE.Object3D[];
  /** the straps over the shoulders, the backpack's or the jetpack's */
  straps: THREE.Object3D[];
  /** the turned shapes of the body itself (not what's carried) */
  figure: THREE.Object3D[];
  /** what's carried on the back: the backpack, its straps, the jetpack */
  carried: THREE.Object3D[];
  dispose(): void;
};

export type RunnerAnim = {
  phase: number;
  time: number;
  air: number;
  bank: number;
  /** how much a landing gives in the knees (all the way, unless it's said:
      a game on a court has landings of its own) */
  give?: number;
  /** the speed the legs are stepping at, and the arms swinging: a moment
      behind, so a dead stop or a standing start isn't a jump in the stride */
  pace?: number;
  swing?: number;
  /** the limbs' joints, last frame */
  limbs?: number[];
  /** kept from frame to frame: the ground under each foot against the
      ground under the body, how far the hips are down for it, the landing
      they're sinking into, and what it's all measured from */
  feet?: { ground: [number, number]; lift: number; dip: number; dipV: number; y: number; vy: number; off: boolean };
};

/* Proportions, metres: about 1.78 m tall */
const THIGH = 0.42;
const SHIN = 0.44;
const FOOT = 0.09; // ankle above the sole
const HIP_Y = THIGH + SHIN + FOOT; // 0.95
const UPPER_ARM = 0.27;
const FOREARM = 0.235;

/** A limb hanging from its joint: a lathe-turned capsule that tapers from
    r0 at the joint to r1 at the far end, with an optional swell (a calf, a
    bicep) peaking a share `at` of the way down. */
function limb(r0: number, r1: number, len: number, swell = 0, at = 0.3): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const cap = 6;
  for (let i = 0; i <= cap; i++) {
    const a = -Math.PI / 2 + (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(a) * r1), -len + Math.sin(a) * r1));
  }
  const side = 10;
  for (let i = 1; i < side; i++) {
    const t = i / side; // 0 at the far end, 1 at the joint
    const down = 1 - t;
    const r = r1 + (r0 - r1) * t + swell * Math.exp(-((down - at) ** 2) / 0.03);
    pts.push(new THREE.Vector2(r, -len + t * len));
  }
  for (let i = 0; i <= cap; i++) {
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(a) * r0), Math.sin(a) * r0));
  }
  return new THREE.LatheGeometry(pts, 18);
}

/** A body of revolution from (radius, height) pairs, flattened front to back */
function turned(profile: [number, number][], depth: number, segments = 28): THREE.LatheGeometry {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y)),
    segments,
  );
  g.scale(1, 1, depth);
  g.computeVertexNormals();
  return g;
}

/** How long the runner waits for its real body before the stand-in shows, ms */
const STAND_IN_AFTER = 4000;

export function buildRunner(): Rig {
  const geometries: THREE.BufferGeometry[] = [];
  const keep = <G extends THREE.BufferGeometry>(g: G) => {
    geometries.push(g);
    return g;
  };

  const skin = new THREE.MeshStandardMaterial({ color: '#c8977a', roughness: 0.58 });
  const hoodie = new THREE.MeshPhysicalMaterial({
    color: '#a01b2e',
    roughness: 0.86,
    sheen: 1,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#d9707b'),
  });
  const hoodieDark = new THREE.MeshStandardMaterial({ color: '#7d1424', roughness: 0.9 });
  const denim = new THREE.MeshPhysicalMaterial({
    color: '#2e4164',
    roughness: 0.92,
    sheen: 0.4,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color('#6f86b0'),
  });
  const shoeUpper = new THREE.MeshStandardMaterial({ color: '#efede8', roughness: 0.55 });
  const shoeSole = new THREE.MeshStandardMaterial({ color: '#b5aea2', roughness: 0.85 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#1c1613', roughness: 0.62 });
  const packMat = new THREE.MeshPhysicalMaterial({
    color: '#2a2e35',
    roughness: 0.7,
    sheen: 0.5,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color('#5d6470'),
  });
  const strap = new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.6 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#16110f', roughness: 0.25 });
  const cord = new THREE.MeshStandardMaterial({ color: '#f1ece4', roughness: 0.7 });
  const materials: THREE.Material[] = [skin, hoodie, hoodieDark, denim, shoeUpper, shoeSole, hairMat, packMat, strap, eyeMat, cord];

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(keep(g), m);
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

  const root = group();
  const body = group(0, HIP_Y, 0);
  root.add(body);
  const soles: THREE.Object3D[] = [];

  /* Pelvis: jeans */
  const pelvis = group();
  body.add(pelvis);
  pelvis.add(
    mesh(
      turned(
        [
          [0, -0.075],
          [0.125, -0.075],
          [0.158, -0.03],
          [0.166, 0.04],
          [0.158, 0.11],
          [0, 0.11],
        ],
        0.72,
      ),
      denim,
    ),
  );

  /* Legs */
  const legs = [1, -1].map((side) => {
    const hip = group(side * 0.093, -0.01, 0);
    pelvis.add(hip);
    hip.add(mesh(limb(0.086, 0.06, THIGH, 0.006, 0.25), denim));
    const knee = group(0, -THIGH, 0);
    hip.add(knee);
    knee.add(mesh(limb(0.062, 0.045, SHIN, 0.011, 0.28), denim));
    const ankle = group(0, -SHIN, 0);
    knee.add(ankle);
    // a sneaker: a rounded upper on a flat sole, toe forward (+z)
    const upper = keep(new THREE.CapsuleGeometry(0.047, 0.15, 6, 14));
    upper.rotateX(Math.PI / 2);
    upper.scale(1.05, 0.74, 1);
    ankle.add(mesh(upper, shoeUpper, 0, -0.046, 0.045));
    const sole = keep(new THREE.CapsuleGeometry(0.05, 0.16, 4, 12));
    sole.rotateX(Math.PI / 2);
    sole.scale(1.04, 0.24, 1.02);
    ankle.add(mesh(sole, shoeSole, 0, -0.078, 0.046));
    for (const z of [-0.075, 0.17]) {
      const mark = new THREE.Object3D();
      mark.position.set(0, -FOOT, z);
      ankle.add(mark);
      soles.push(mark);
    }
    return { hip, knee, ankle };
  });

  /* Spine: the hoodie, with its hood, pocket and drawstrings, and the backpack */
  const spine = group(0, 0.085, 0);
  body.add(spine);
  spine.add(
    mesh(
      turned(
        [
          [0, -0.13],
          [0.15, -0.13],
          [0.16, -0.1],
          [0.153, -0.02],
          [0.151, 0.07],
          [0.163, 0.17],
          [0.179, 0.27],
          [0.184, 0.33],
          [0.175, 0.385],
          [0.143, 0.422],
          [0.088, 0.444],
          [0.058, 0.452],
          [0, 0.452],
        ],
        0.64,
      ),
      hoodie,
    ),
  );
  // ribbed hem
  const hem = keep(new THREE.TorusGeometry(0.152, 0.014, 6, 28));
  hem.rotateX(Math.PI / 2);
  hem.scale(1, 1, 0.66);
  spine.add(mesh(hem, hoodieDark, 0, -0.118, 0));
  // the hood, bunched behind the neck
  const hood = keep(new THREE.SphereGeometry(1, 18, 12));
  hood.scale(0.12, 0.062, 0.075);
  spine.add(mesh(hood, hoodie, 0, 0.432, -0.064));
  // kangaroo pocket
  const pocket = keep(new THREE.CapsuleGeometry(0.045, 0.16, 4, 10));
  pocket.rotateZ(Math.PI / 2);
  pocket.scale(1, 1, 0.22);
  spine.add(mesh(pocket, hoodieDark, 0, 0.0, 0.094));
  // drawstrings
  for (const sx of [-0.028, 0.028]) {
    const s = keep(new THREE.CylinderGeometry(0.0035, 0.0035, 0.15, 5));
    spine.add(mesh(s, cord, sx, 0.355, 0.112));
  }
  // shoulders: rounded so the sleeves meet the body
  for (const side of [1, -1]) {
    const cap = keep(new THREE.SphereGeometry(0.068, 16, 12));
    spine.add(mesh(cap, hoodie, side * 0.178, 0.372, -0.004));
  }
  // backpack and straps
  const bag = keep(new THREE.CapsuleGeometry(0.11, 0.2, 6, 14));
  bag.scale(1.25, 1, 0.62);
  const bagMesh = mesh(bag, packMat, 0, 0.205, -0.175);
  spine.add(bagMesh);
  const flap = keep(new THREE.CapsuleGeometry(0.09, 0.06, 4, 12));
  flap.rotateZ(Math.PI / 2);
  flap.scale(1, 1, 0.5);
  const flapMesh = mesh(flap, strap, 0, 0.1, -0.235);
  spine.add(flapMesh);

  /* the jetpack: two tanks with red caps, nozzles below, and their flames */
  const jet = group(0, 0.17, -0.2);
  jet.visible = false;
  spine.add(jet);
  const metal = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.25, metalness: 0.95 });
  const capMat = new THREE.MeshStandardMaterial({ color: '#c41230', roughness: 0.35, metalness: 0.4 });
  const flameOuter = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a1a').multiplyScalar(5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameInner = new THREE.MeshBasicMaterial({ color: new THREE.Color('#bfe6ff').multiplyScalar(7), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  materials.push(metal, capMat, flameOuter, flameInner);
  jet.add(mesh(new THREE.BoxGeometry(0.16, 0.26, 0.05), strap, 0, 0.02, 0.04));
  const flames: THREE.Mesh[] = [];
  for (const side of [1, -1]) {
    jet.add(mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.34, 18), metal, side * 0.085, 0.02, -0.03));
    jet.add(mesh(new THREE.SphereGeometry(0.068, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat, side * 0.085, 0.19, -0.03));
    jet.add(mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.07, 14), strap, side * 0.085, -0.185, -0.03));
    const outer = keep(new THREE.ConeGeometry(0.05, 0.42, 14, 1, true));
    outer.rotateX(Math.PI);
    outer.translate(0, -0.21, 0);
    const inner = keep(new THREE.ConeGeometry(0.028, 0.24, 10, 1, true));
    inner.rotateX(Math.PI);
    inner.translate(0, -0.12, 0);
    for (const [g, m] of [
      [outer, flameOuter],
      [inner, flameInner],
    ] as const) {
      const f = new THREE.Mesh(g, m);
      f.position.set(side * 0.085, -0.22, -0.03);
      f.renderOrder = 3;
      f.userData.noAO = true;
      jet.add(f);
      flames.push(f);
    }
  }
  /* its wings, folded away until you glide: a swept panel each side on a
     spar, a light at each tip */
  const sail = new THREE.MeshStandardMaterial({ color: '#c41230', roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
  const sailEdge = new THREE.MeshStandardMaterial({ color: '#2a2b30', roughness: 0.4, metalness: 0.8 });
  const tipLight = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1d6').multiplyScalar(4) });
  materials.push(sail, sailEdge, tipLight);
  const wings: THREE.Group[] = [];
  const tips: THREE.Object3D[] = [];
  for (const side of [1, -1]) {
    const outline = new THREE.Shape();
    const pts: [number, number][] = [
      [0, 0.13],
      [0.55, 0.09],
      [1.1, -0.03],
      [1.24, -0.16],
      [1.06, -0.3],
      [0.62, -0.4],
      [0.26, -0.5],
      [0, -0.42],
    ];
    pts.forEach(([x, y], i) => (i ? outline.lineTo(side * x, y) : outline.moveTo(side * x, y)));
    const panel = keep(new THREE.ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: false }));
    const pivot = group(side * 0.12, 0.08, -0.07);
    pivot.add(mesh(panel, sail, 0, 0, -0.006));
    const spar = keep(new THREE.CylinderGeometry(0.012, 0.016, 1.12, 8));
    spar.rotateZ(Math.PI / 2 - side * 0.13);
    pivot.add(mesh(spar, sailEdge, side * 0.56, 0.02, 0));
    const tip = mesh(keep(new THREE.SphereGeometry(0.022, 10, 8)), tipLight, side * 1.19, -0.16, 0);
    tip.userData.noAO = true;
    pivot.add(tip);
    tips.push(tip);
    pivot.visible = false;
    jet.add(pivot);
    wings.push(pivot);
  }
  const straps: THREE.Object3D[] = [];
  for (const side of [1, -1]) {
    const band = keep(new THREE.TorusGeometry(0.16, 0.011, 5, 20, Math.PI * 1.15));
    band.rotateY(Math.PI / 2);
    band.rotateX(-Math.PI * 0.62);
    const m = mesh(band, strap, side * 0.095, 0.27, -0.03);
    spine.add(m);
    straps.push(m);
  }

  /* Neck and head */
  const neck = group(0, 0.438, 0.006);
  spine.add(neck);
  neck.add(mesh(new THREE.CylinderGeometry(0.047, 0.054, 0.1, 14), skin, 0, 0.035, 0));
  const head = group(0, 0.112, 0.012);
  neck.add(head);
  const skull = keep(new THREE.SphereGeometry(0.104, 28, 22));
  skull.scale(0.92, 1.1, 1.02);
  head.add(mesh(skull, skin));
  // jaw, a touch narrower and forward
  const jaw = keep(new THREE.SphereGeometry(0.07, 20, 14));
  jaw.scale(1.05, 0.8, 1.05);
  head.add(mesh(jaw, skin, 0, -0.06, 0.02));
  const hairCap = keep(new THREE.SphereGeometry(0.111, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.56));
  hairCap.scale(0.93, 1.1, 1.04);
  const hair = mesh(hairCap, hairMat, 0, 0.012, -0.006);
  hair.rotation.x = -0.28;
  head.add(hair);
  const fringe = keep(new THREE.SphereGeometry(0.06, 16, 10));
  fringe.scale(1.35, 0.42, 0.7);
  head.add(mesh(fringe, hairMat, 0, 0.075, 0.07));
  for (const side of [1, -1]) {
    const ear = keep(new THREE.SphereGeometry(0.024, 12, 10));
    ear.scale(0.42, 1, 0.75);
    head.add(mesh(ear, skin, side * 0.095, -0.004, -0.006));
    const eye = keep(new THREE.SphereGeometry(0.0115, 10, 8));
    head.add(mesh(eye, eyeMat, side * 0.034, 0.012, 0.096));
    const brow = keep(new THREE.CapsuleGeometry(0.0045, 0.024, 3, 6));
    brow.rotateZ(Math.PI / 2 + side * 0.12);
    head.add(mesh(brow, hairMat, side * 0.036, 0.036, 0.1));
  }
  const nose = keep(new THREE.SphereGeometry(0.017, 12, 10));
  nose.scale(0.75, 1, 1.2);
  head.add(mesh(nose, skin, 0, -0.012, 0.106));
  const mouth = keep(new THREE.CapsuleGeometry(0.004, 0.026, 3, 6));
  mouth.rotateZ(Math.PI / 2);
  head.add(mesh(mouth, hoodieDark, 0, -0.05, 0.097));

  /* Arms */
  const arms = [1, -1].map((side) => {
    const shoulder = group(side * 0.19, 0.37, -0.008);
    spine.add(shoulder);
    shoulder.add(mesh(limb(0.056, 0.046, UPPER_ARM, 0.006, 0.35), hoodie));
    const elbow = group(0, -UPPER_ARM, 0);
    shoulder.add(elbow);
    elbow.add(mesh(limb(0.047, 0.04, FOREARM, 0.004, 0.25), hoodie));
    const cuff = keep(new THREE.TorusGeometry(0.037, 0.01, 6, 14));
    cuff.rotateX(Math.PI / 2);
    elbow.add(mesh(cuff, hoodieDark, 0, -FOREARM + 0.005, 0));
    const palm = keep(new THREE.SphereGeometry(1, 14, 10));
    palm.scale(0.034, 0.058, 0.022);
    elbow.add(mesh(palm, skin, 0, -FOREARM - 0.055, 0.004));
    const thumb = keep(new THREE.CapsuleGeometry(0.011, 0.03, 3, 6));
    thumb.rotateZ(side * 0.5);
    elbow.add(mesh(thumb, skin, side * -0.014, -FOREARM - 0.045, 0.024));
    return { shoulder, elbow };
  });

  // the body's own shapes, apart from what's carried on the back
  const carried: THREE.Object3D[] = [jet, bagMesh, flapMesh, ...straps];
  const figure: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (carried.includes(p)) return;
    figure.push(o);
  });
  // a tennis racket in the right hand, hidden till a game's on (made after
  // the lists above, so a figure's fitting leaves it be)
  const racket = new THREE.Group();
  racket.position.set(0, -FOREARM - 0.05, 0.01);
  racket.visible = false;
  arms[1].elbow.add(racket);
  const frameMat = new THREE.MeshStandardMaterial({ color: '#1d2a44', roughness: 0.35, metalness: 0.5 });
  const gripMat = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.8 });
  const stringMat = new THREE.MeshStandardMaterial({ color: '#d8e04a', roughness: 0.6, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  materials.push(frameMat, gripMat, stringMat);
  racket.add(mesh(keep(new THREE.CylinderGeometry(0.014, 0.016, 0.2, 8)), gripMat, 0, -0.06, 0));
  const hoop = keep(new THREE.TorusGeometry(0.13, 0.011, 6, 22));
  hoop.scale(0.85, 1.12, 1);
  hoop.rotateY(Math.PI / 2);
  racket.add(mesh(hoop, frameMat, 0, -0.31, 0));
  const strings = keep(new THREE.CircleGeometry(0.125, 18));
  strings.scale(0.85, 1.12, 1);
  strings.rotateY(Math.PI / 2);
  racket.add(mesh(strings, stringMat, 0, -0.31, 0));
  const hands = arms.map((a) => {
    const palm = new THREE.Object3D();
    palm.position.set(0, -FOREARM - 0.07, 0.03);
    a.elbow.add(palm);
    return palm;
  });
  /* The turned body is only the stand-in for when the real one can't be had,
     so it isn't shown while that's still being fetched: nobody should watch
     one body turn into the other. It appears if the figures fail, or are
     taking long enough that walking about as nobody is the worse of the two. */
  if (typeof window !== 'undefined') {
    body.visible = false;
    const show = () => {
      body.visible = true;
    };
    window.setTimeout(show, STAND_IN_AFTER);
    void loadHumans().then((set) => {
      if (!set) show();
    });
  }
  return {
    root,
    body,
    pelvis,
    spine,
    neck,
    head,
    hip: [legs[0].hip, legs[1].hip],
    knee: [legs[0].knee, legs[1].knee],
    ankle: [legs[0].ankle, legs[1].ankle],
    shoulder: [arms[0].shoulder, arms[1].shoulder],
    elbow: [arms[0].elbow, arms[1].elbow],
    soles,
    jet,
    flames,
    wings,
    tips,
    racket,
    hands,
    pack: [bagMesh, flapMesh],
    straps,
    figure,
    carried,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/* --- Animation -------------------------------------------------------------- */

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How high a leg holds the hip above the sole, at these joint angles */
function reach(hip: number, knee: number) {
  return THIGH * Math.cos(hip) + SHIN * Math.cos(hip + knee) + FOOT;
}

const solePoint = new THREE.Vector3();
const gaitLeg: Leg = { hip: 0, knee: 0, ankle: 0 };
const idleLeg: Leg = { hip: 0, knee: 0, ankle: 0 };

/** The legs this rig walks on: the turned body's, or the figure's it's been fitted to */
const legSize = (rig: Rig): LegSize => ({
  thigh: -rig.knee[0].position.y,
  shin: -rig.ankle[0].position.y,
  foot: -rig.soles[0].position.y,
  toe: rig.soles[1].position.z,
  heel: -rig.soles[0].position.z,
});

/** The floor's height at a spot by the rig, across it and ahead (`here`: where it stands) */
function groundUnder(rig: Rig, floor: (x: number, z: number) => number, x: number, z: number, here: boolean) {
  if (here) return rig.root.position.y;
  rig.root.localToWorld(solePoint.set(x, 0, z));
  return floor(solePoint.x, solePoint.z);
}

/** The most one foot's ground is taken to be above or below the body's (m): a stair, or a kerb */
const STEP = 0.32;
/** and the most the hips come down for a foot that's lower */
const DEEPEST = 0.16;

/**
 * Pose the runner for this frame, standing where rig.root has been put.
 * speed: metres a second over the ground; turnRate: radians a second;
 * airborne: off the ground (jumping or falling); floor: the height of the
 * floor at a point, so the shoes rest on it rather than in or above it.
 *
 * The legs are gait.ts's: a planted foot stays where it was put down, at
 * the height the floor is there, whatever the hips do over it.
 */
export function animateRunner(
  rig: Rig,
  a: RunnerAnim,
  speed: number,
  airborne: boolean,
  turnRate: number,
  dt: number,
  floor: (x: number, z: number) => number,
) {
  a.time += dt;
  a.air += ((airborne ? 1 : 0) - a.air) * Math.min(1, dt * (airborne ? 9 : 14));
  const pace = (a.pace = a.pace === undefined || dt <= 0 ? speed : a.pace + (speed - a.pace) * Math.min(1, dt * 11));
  const swing = (a.swing = a.swing === undefined || dt <= 0 ? speed : a.swing + (speed - a.swing) * Math.min(1, dt * 8));
  const move = smooth(0.08, 1.1, swing);
  // (the legs step sooner than the rest of the body's into it: short steps, not a slide)
  const steps = smooth(0.05, 0.5, pace);
  // (for poseArena, which comes after: a new frame, how much in the air, how much moving)
  const st = blendOf(rig);
  st.frame++;
  st.air = a.air;
  st.move = move;
  const run = smooth(2.4, 5.2, swing);
  const sprint = smooth(7.5, 11.5, swing);
  a.phase = (a.phase + Math.PI * 2 * cadenceAt(pace) * dt) % (Math.PI * 2);
  const p = a.phase;
  const t = a.time;
  const air = a.air;

  /* lean into turns, more the faster you go */
  const targetBank = THREE.MathUtils.clamp(-turnRate * speed * 0.022, -0.32, 0.32);
  a.bank += (targetBank - a.bank) * Math.min(1, dt * 8);
  rig.root.rotation.z = a.bank;
  rig.root.updateMatrixWorld(true);

  /* the ground under each foot, against the ground the body's on: where
     it's planted, or where it's coming down */
  const leg = legSize(rig);
  const stride = strideAt(pace, leg);
  const feet = (a.feet ??= { ground: [0, 0], lift: 0, dip: 0, dipV: 0, y: rig.root.position.y, vy: 0, off: airborne });
  const at = [0, 0];
  for (let i = 0; i < 2; i++) {
    // (the heel comes down a quarter of the way round, and half a turn later the other's)
    const c = (((p + i * Math.PI - Math.PI / 2) / (Math.PI * 2)) % 1 + 1) % 1;
    at[i] = c;
    let want = 0;
    if (!airborne) {
      const down = c < stride.duty;
      // how far on the body will be when it comes down, and the foot from there
      const on = down ? 0 : ((1 - c) / stride.cadence) * pace;
      const z = down ? stride.ahead - (stride.ahead + stride.behind) * (c / stride.duty) : stride.ahead;
      const x = rig.hip[i].position.x;
      const under = groundUnder(rig, floor, 0, on, down);
      want = THREE.MathUtils.clamp(groundUnder(rig, floor, x, rig.hip[i].position.z + z * steps + on, false) - under, -STEP, STEP) - x * Math.sin(a.bank);
      // (a foot in the air gets there in its own time; one on the ground is on it)
      if (dt > 0 && !down) want = feet.ground[i] + (want - feet.ground[i]) * Math.min(1, dt * 14);
      else if (dt > 0) want = feet.ground[i] + THREE.MathUtils.clamp(want - feet.ground[i], -2.4 * dt, 2.4 * dt);
    }
    feet.ground[i] = want;
  }
  // the hips come down for the lower of the two to be reached, and sink
  // into a landing, the harder for a harder one
  const lower = airborne ? 0 : Math.max(-DEEPEST, Math.min(feet.ground[0], feet.ground[1]));
  // (up a kerb or a step in one go, the body follows the feet)
  const rise = rig.root.position.y - feet.y;
  if (dt > 0 && !airborne && !feet.off && rise < 0.8 && rise > 0.04 + speed * dt * 0.6) feet.lift = Math.max(-0.4, feet.lift - rise);
  feet.lift = dt > 0 ? feet.lift + (lower - feet.lift) * Math.min(1, dt * 11) : lower;
  if (dt > 0) {
    if (feet.off && !airborne) feet.dipV = -(a.give ?? 1) * THREE.MathUtils.clamp((-feet.vy - 1) * 0.66, 0, 4.84);
    const vy = (rig.root.position.y - feet.y) / dt;
    // (not a jump from place to place)
    feet.vy = airborne && Math.abs(vy) < 60 ? vy : 0;
    feet.off = airborne;
    // (a spring that comes to rest without going past)
    feet.dipV += (-121 * feet.dip - 22 * feet.dipV) * dt;
    feet.dip = airborne ? 0 : THREE.MathUtils.clamp(feet.dip + feet.dipV * dt, -0.26, 0);
  }
  feet.y = rig.root.position.y;
  const lift = feet.lift + feet.dip;

  /* the rest of the gait, from walk to run to sprint */
  const armAmp = mix(0.3, 0.72, run) + 0.12 * sprint;
  const elbowBase = mix(0.28, 1.5, run) + 0.12 * sprint;
  const lean = mix(0.04, 0.17, run) + 0.1 * sprint;

  const hips = [0, 0];
  const knees = [0, 0];
  const ankles = [0, 0];
  const shoulders = [0, 0];
  const elbows = [0, 0];
  const tall = standingHeight(leg);
  // how far off the ground the lower shoe is: both are, between the feet of a run
  let low = Infinity;
  const high = mix(tall, hipHeight(stride, at[0]), steps);
  for (let i = 0; i < 2; i++) {
    const pi = p + i * Math.PI;
    const g = feet.ground[i];
    legAt(stride, at[i], gaitLeg, g, lift);
    // idle: a foot a little in front of the other
    standOn(leg, tall + lift - g - leg.foot, idleLeg);
    const soft = i === 0 ? 0.025 : -0.025;
    hips[i] = mix(idleLeg.hip + soft, gaitLeg.hip, steps);
    knees[i] = mix(idleLeg.knee, gaitLeg.knee, steps);
    ankles[i] = mix(idleLeg.ankle - soft, gaitLeg.ankle, steps);
    const f = hips[i] + knees[i] + ankles[i];
    const ankle = high + lift - g - leg.thigh * Math.cos(hips[i]) - leg.shin * Math.cos(hips[i] + knees[i]);
    low = Math.min(low, ankle - leg.foot * Math.cos(f) + Math.min(-leg.toe * Math.sin(f), leg.heel * Math.sin(f)));
    // arms swing against the legs
    const ga = armAmp * Math.sin(pi);
    const ge = -(elbowBase + 0.22 * run * smooth(-0.15, 1, -Math.sin(pi)));
    const ia = 0.04 * Math.sin(t * 0.8 + i * 2);
    const ie = -0.14;
    shoulders[i] = mix(ia, ga, move);
    elbows[i] = mix(ie, ge, move);
  }

  /* in the air: a tuck, arms up for balance */
  const airHip = [-0.75, -0.2];
  const airKnee = [1.35, 0.75];
  for (let i = 0; i < 2; i++) {
    hips[i] = mix(hips[i], airHip[i], air);
    knees[i] = mix(knees[i], airKnee[i], air);
    ankles[i] = mix(ankles[i], 0.35, air);
    shoulders[i] = mix(shoulders[i], i === 0 ? -0.55 : 0.35, air);
    elbows[i] = mix(elbows[i], -1.25, air);
  }

  /* getting going, or pulling up, the stride's changing under them: the
     legs go over to it rather than keep up with every change (the arms too) */
  const rush = dt > 0 && a.limbs ? 0.03 * smooth(0.4, 3, Math.abs(speed - pace)) : 0;
  const limbs = (a.limbs ??= []);
  for (let i = 0; i < 2; i++) {
    [hips, knees, ankles, shoulders, elbows].forEach((j, k) => {
      const n = i * 5 + k;
      if (rush > 0) j[i] = limbs[n] + ((j[i] - limbs[n]) * dt) / (rush + dt);
      limbs[n] = j[i];
    });
  }

  /* the weight goes from one foot to the other, walking (and the legs lean
     back to where the feet are) */
  const sway = (1 - run) * move * 0.016 * Math.sin(p);
  for (let i = 0; i < 2; i++) {
    rig.hip[i].rotation.set(hips[i], 0, (i === 0 ? 1 : -1) * 0.02 - sway / (leg.thigh + leg.shin));
    rig.knee[i].rotation.x = knees[i];
    rig.ankle[i].rotation.x = ankles[i];
    rig.shoulder[i].rotation.set(shoulders[i], 0, (i === 0 ? 1 : -1) * mix(0.09, 0.16, run));
    rig.elbow[i].rotation.x = elbows[i];
  }

  /* the hips where the stride has them over the ground */
  rig.body.position.y = mix(high + lift - rig.hip[0].position.y, HIP_Y - 0.05, air);
  rig.body.position.x = sway;

  /* the shoulders turn against the legs (the hips stay square, or the
     planted foot would be dragged round with them) */
  const twist = move * mix(0.1, 0.2, run) * Math.sin(p);
  rig.pelvis.rotation.y = 0;
  rig.spine.rotation.set(
    mix(0.015 * Math.sin(t * 1.7), lean, move) + air * 0.12 - feet.dip * 1.3,
    twist,
    move * (1 - run) * 0.025 * Math.sin(p),
  );
  rig.neck.rotation.set(-lean * move * 0.75 + feet.dip * 0.9, -twist * 0.7 + (1 - move) * 0.18 * Math.sin(t * 0.33), 0);

  // (between the ground and the air the legs are neither's: the soles say
  // how high the body is)
  if (airborne || rush > 0) settleSoles(rig, true, floor);
  if (!airborne && air > 0.002) settleSoles(rig, false, floor, Math.max(0, low) * (1 - air), Math.min(1, air * 12));
}

/** Something worn on the back, `w` (0..1) of the way on: grown out of the
    body it sits against, and gone altogether at nothing. */
export function wear(part: THREE.Object3D, w: number) {
  part.visible = w > 0.01;
  part.scale.setScalar(w > 0.99 ? 1 : Math.max(w, 0.01));
}

/** Keep the shoes out of the floor, whatever's been done to the legs since
    they were put on it */
export const keepOffFloor = (rig: Rig, floor: (x: number, z: number) => number) => settleSoles(rig, true, floor);

/** Settle the body so the lowest heel or toe rests on the floor under it
    (or `loft` over it), all the way or some of it; in the air, only keep
    the shoes out of the ground */
function settleSoles(rig: Rig, airborne: boolean, floor: (x: number, z: number) => number, loft = 0, w = 1) {
  rig.root.updateMatrixWorld(true);
  let clearance = Infinity;
  for (const m of rig.soles) {
    m.getWorldPosition(solePoint);
    clearance = Math.min(clearance, solePoint.y - floor(solePoint.x, solePoint.z));
  }
  const settle = airborne ? Math.max(0, -clearance) : loft - clearance;
  // (it may rise further than it sinks: a toe over a drop shouldn't pull the body down)
  rig.body.position.y += THREE.MathUtils.clamp(settle, -0.35, 0.8) * w;
}

/* --- Kicking a field goal ------------------------------------------------------- */

const step01 = (t: number, a: number, b: number) => {
  const k = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * The body in a place kick (the legs are the scene's: the kicking foot is
 * put through the ball there), `t` seconds from the strike: as the leg's
 * drawn back the hips open with it and the shoulders turn the other way,
 * the left arm out and up for balance, the right one back, the head down
 * on the ball; through it the hips come round square and past, the chest
 * comes over, the left arm sweeps across, and they skip up off the planted
 * foot; then the head comes up after the ball.
 */
export function kickBody(rig: Rig, t: number) {
  const wind = step01(t, -0.22, -0.08) * (1 - step01(t, -0.03, 0.08));
  const thru = step01(t, -0.03, 0.1) * (1 - step01(t, 0.36, 0.6));
  if (wind <= 0 && thru <= 0) return;
  // (turning left is positive: the right hip back is negative)
  rig.pelvis.rotation.y += -0.34 * wind + 0.4 * thru;
  rig.spine.rotation.y += 0.42 * wind - 0.5 * thru;
  // back a little at the strike, then over it
  rig.spine.rotation.x += -0.1 * wind + 0.16 * thru * step01(t, 0.04, 0.22);
  rig.spine.rotation.z += -0.1 * wind - 0.06 * thru;
  // the left arm out and up, then across; the right one back and out
  const arm = (i: number, x: number, z: number, bend: number, w: number) => {
    if (w <= 0) return;
    const sh = rig.shoulder[i].rotation;
    sh.x += (x - sh.x) * w;
    sh.z += (z - sh.z) * w;
    rig.elbow[i].rotation.x += (bend - rig.elbow[i].rotation.x) * w;
  };
  arm(0, -0.55, 1.05, -0.25, wind);
  arm(1, 0.7, -0.3, -0.5, wind);
  arm(0, -1.0, 0.35, -0.55, thru);
  arm(1, 0.85, -0.6, -0.3, thru);
  // eyes on the ball until it's gone, then up after it
  const down = step01(t, -0.22, -0.1) * (1 - step01(t, 0.05, 0.22));
  const up = step01(t, 0.12, 0.3) * (1 - step01(t, 0.45, 0.6));
  rig.neck.rotation.x += 0.42 * down - 0.3 * up;
  // and the skip through, up off the planted foot
  const k = Math.max(0, Math.min(1, (t - 0.04) / 0.3));
  rig.body.position.y += 0.07 * Math.sin(Math.PI * k);
}

/* --- Pushing a buggy ------------------------------------------------------------ */

export type PusherPose = {
  speed: number;
  turn: number;
  dt: number;
  floor: (x: number, z: number) => number;
  /** 0 … 1 of each: leant into the push; down in the set on the line; bent
      over, hands on knees; arms up; looking back over the shoulder */
  drive: number;
  set: number;
  spent: number;
  cheer: number;
  look: number;
};

/**
 * One of a buggy's pushers, over the run animateRunner gives them: leant in
 * behind the bar, the head up to see the road; set on the line, one foot
 * forward and both knees deep; bent over with their hands on their knees
 * once they've let go; arms up at the finish. (The hands go on the bar
 * after this, by reachRig.) rig.root is at their feet.
 */
export function posePusher(rig: Rig, a: RunnerAnim, o: PusherPose) {
  animateRunner(rig, a, o.speed, false, o.turn, o.dt, o.floor);
  const t = a.time;
  const legs = o.set > 0.001 || o.spent > 0.001;
  if (o.set > 0.001) {
    // the front knee over its foot, the back leg bent behind, up on its toes
    const stance: [number, number, number][] = [
      [-1.0, 1.45, 0.05],
      [0.3, 1.0, 0.6],
    ];
    for (let i = 0; i < 2; i++) {
      const [h, k, toe] = stance[i];
      rig.hip[i].rotation.x = mix(rig.hip[i].rotation.x, h, o.set);
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, k, o.set);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, -(h + k) + toe, o.set);
    }
  }
  if (o.spent > 0.001) {
    // feet apart, knees soft, the hands down onto them
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      rig.hip[i].rotation.set(mix(rig.hip[i].rotation.x, -0.5, o.spent), 0, mix(rig.hip[i].rotation.z, side * 0.14, o.spent));
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, 0.62, o.spent);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, -0.12, o.spent);
      // (heaving for breath)
      rig.shoulder[i].rotation.set(mix(rig.shoulder[i].rotation.x, -0.42 + 0.03 * Math.sin(t * 5.2), o.spent), 0, mix(rig.shoulder[i].rotation.z, side * 0.1, o.spent));
      rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, -0.12, o.spent);
    }
  }
  if (o.cheer > 0.001) {
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const pump = 0.16 * Math.sin(t * 8.5 + i * 1.3);
      rig.shoulder[i].rotation.set(mix(rig.shoulder[i].rotation.x, -2.75 + pump, o.cheer), 0, mix(rig.shoulder[i].rotation.z, side * 0.4, o.cheer));
      rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, -0.3 - pump, o.cheer);
    }
  }
  const lean = 0.6 * o.drive + 0.3 * o.set + (0.8 + 0.035 * Math.sin(t * 5.2)) * o.spent - 0.1 * o.cheer;
  rig.spine.rotation.x += lean;
  rig.spine.rotation.y += 0.45 * o.look;
  // the head stays up, on the road ahead (hung, when they're done), or round to see you coming
  rig.neck.rotation.x += -0.85 * (0.6 * o.drive + 0.3 * o.set) - 0.35 * o.spent - 0.15 * o.cheer;
  rig.neck.rotation.y += 0.95 * o.look;
  if (legs) {
    rig.body.position.y = HIP_Y;
    settleSoles(rig, false, o.floor);
  }
}

/* --- Riding --------------------------------------------------------------------- */

type RiderPose = {
  spine: number;
  hip: number;
  splay: number;
  knee: number;
  ankle: number;
  shoulder: number;
  armSplay: number;
  elbow: number;
  neck: number;
};

/** Seated on each ride, with the hips at the seat: tucked over the tank of
    the motorcycle, upright on the scooter, legs out in the kart */
const RIDER: Record<Body, RiderPose> = {
  sport: { spine: 0.62, hip: -1.25, splay: 0.3, knee: 2.0, ankle: -0.55, shoulder: -1.5, armSplay: 0.2, elbow: -0.35, neck: -0.62 },
  scooter: { spine: 0.08, hip: -1.5, splay: 0.12, knee: 1.55, ankle: -0.05, shoulder: -1.3, armSplay: 0.22, elbow: -0.4, neck: -0.06 },
  kart: { spine: -0.15, hip: -1.4, splay: 0.2, knee: 0.25, ankle: 0.2, shoulder: -0.9, armSplay: 0.16, elbow: -0.25, neck: 0.12 },
  // stood on the skateboard, knees bent, feet apart, arms out a little
  // (side-on to the way it goes: Ride.tsx turns the seat)
  skate: { spine: 0.14, hip: -0.5, splay: 0.24, knee: 0.95, ankle: -0.45, shoulder: 0.1, armSplay: 0.32, elbow: -0.5, neck: -0.05 },
  // lying inside the buggy, out of sight
  buggy: { spine: 0, hip: 0, splay: 0.05, knee: 0, ankle: 0, shoulder: -3, armSplay: 0.1, elbow: 0, neck: 0 },
  // laid back in a sports car's bucket seat, legs out to the pedals (its
  // seats are laid back by as much: sportsCarModel.ts), the head brought up
  bessemer: { spine: -0.34, hip: -1.5, splay: 0.1, knee: 0.52, ankle: 0.3, shoulder: -0.9, armSplay: 0.14, elbow: -0.4, neck: 0.3 },
  tanuki: { spine: -0.36, hip: -1.52, splay: 0.1, knee: 0.5, ankle: 0.3, shoulder: -0.9, armSplay: 0.14, elbow: -0.4, neck: 0.31 },
  razorbill: { spine: -0.4, hip: -1.5, splay: 0.1, knee: 0.4, ankle: 0.3, shoulder: -0.9, armSplay: 0.14, elbow: -0.4, neck: 0.35 },
  peregrine: { spine: -0.42, hip: -1.5, splay: 0.1, knee: 0.4, ankle: 0.3, shoulder: -0.9, armSplay: 0.14, elbow: -0.4, neck: 0.37 },
};

/**
 * Pose the runner riding: rig.root has been put at the seat, turned and
 * banked with the ride. steer −1…1 (positive left), lean the ride's bank.
 */
/** What the ride's doing under you, for your weight to answer: its speed
    (signed, m/s), how hard it's just been jolted (0 … 1), which way it's
    drifting (−1 … 1, + left), whether it's boosting, and whether it's in the air */
export type RideFeel = { speed: number; bump: number; drift: number; boost: boolean; airborne: boolean };

/** How a rider's weight is thrown about, kept from frame to frame: pitched
    forward under braking and back under power (`p`, with its speed), sunk
    into the seat by a jolt (`sink`), up off it in the air (`up`), and the
    speed last frame */
type RiderWeight = { p: number; vp: number; sink: number; up: number; was: number; primed: boolean; land: number; wasAir: boolean };
const riderWeights = new WeakMap<Rig, RiderWeight>();
/** The weight's own beat (rad/s), how soon it settles, and the pitch a m/s² throws it */
const WEIGHT_W = 11;
const WEIGHT_DAMP = 0.45;
const WEIGHT_PULL = 0.016;

export function poseRider(rig: Rig, a: RunnerAnim, body: Body, steer: number, lean: number, speed: number, dt: number, feel?: RideFeel) {
  a.time += dt;
  a.air = 0;
  a.bank = 0;
  const P = RIDER[body];
  const buzz = Math.min(1, speed / 20) * 0.012 * Math.sin(a.time * 47);
  rig.body.position.set(0, buzz, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    rig.hip[i].rotation.set(P.hip, 0, side * P.splay);
    rig.knee[i].rotation.x = P.knee;
    rig.ankle[i].rotation.x = P.ankle;
    // steering pulls one grip in and pushes the other out
    rig.shoulder[i].rotation.set(P.shoulder + steer * side * 0.16, 0, side * P.armSplay);
    rig.elbow[i].rotation.x = P.elbow - Math.max(0, steer * side) * 0.25;
  }
  rig.spine.rotation.set(P.spine + buzz * 2, steer * 0.08, -lean * 0.35);
  rig.neck.rotation.set(P.neck, steer * 0.28, lean * 0.45);
  if (!feel) return;
  // your weight on it: thrown forward onto your arms as it brakes, back as
  // it pulls away (and on past, then settling), sunk into your knees and
  // elbows by a jolt, up off the seat in the air, and hung off the inside
  // of a drift
  let w = riderWeights.get(rig);
  if (!w) riderWeights.set(rig, (w = { p: 0, vp: 0, sink: 0, up: 0, was: feel.speed, primed: false, land: 0, wasAir: false }));
  if (dt > 0) {
    const accel = w.primed ? THREE.MathUtils.clamp((feel.speed - w.was) / dt, -30, 30) : 0;
    // (back only as far as your arms let you: your hands are on the grips)
    // (strapped into a sports car's seat, there's nowhere to go but forward against the belts)
    const back = isCarBody(body) ? 0.015 : body === 'kart' ? 0.19 : body === 'scooter' ? 0.03 : 0.1;
    const to = THREE.MathUtils.clamp(-accel * WEIGHT_PULL, -back * 0.65, 0.3) - (feel.boost ? back * 0.3 : 0);
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      w.vp += (-WEIGHT_W * WEIGHT_W * (w.p - to) - 2 * WEIGHT_DAMP * WEIGHT_W * w.vp) * h;
      w.p += w.vp * h;
    }
    w.p = THREE.MathUtils.clamp(w.p, -back, 0.4);
    // (coming down is a jolt of its own, the harder the longer you were up: taken in the knees and elbows)
    if (w.wasAir && !feel.airborne) w.land = Math.min(1, 0.35 + 0.65 * w.up);
    w.land = Math.max(0, w.land - dt * 3.2);
    const jolt = Math.min(1, Math.max(feel.bump, w.land));
    w.sink += (jolt - w.sink) * Math.min(1, dt * (jolt > w.sink ? 19 : 7));
    w.up += ((feel.airborne ? 1 : 0) - w.up) * Math.min(1, dt * (feel.airborne ? 9 : 14));
  }
  w.was = feel.speed;
  w.primed = true;
  w.wasAir = feel.airborne;
  const pitch = w.p + 0.12 * w.sink - 0.06 * w.up;
  // (the shoulders turn with the bars, and you come over them a little: the outside hand has further to go)
  if (!isCarBody(body)) {
    rig.spine.rotation.y += steer * 0.34;
    rig.spine.rotation.x += Math.abs(steer) * 0.16;
  }
  // (sat in a kart there's less of you to throw about, and nothing to stand on)
  const sat = body === 'kart' || isCarBody(body);
  const seated = isCarBody(body) ? 0.22 : sat ? 0.55 : 1;
  rig.spine.rotation.x += pitch * seated;
  // the head stays on the road
  rig.neck.rotation.x -= pitch * seated * 0.8;
  rig.body.position.y += (0.07 * w.up - 0.07 * w.sink) * (sat ? 0.2 : 1);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    // the hands stay on the grips: as the chest comes over them the arms
    // fold, and straighten as it's thrown back
    rig.shoulder[i].rotation.x += pitch * seated * 0.8;
    rig.elbow[i].rotation.x -= Math.max(-0.25, pitch * seated * 1.1) + 0.2 * w.sink;
    // up on the pegs in the air, the knees taking the landing
    if (!sat) {
      rig.hip[i].rotation.x += 0.16 * w.up - 0.1 * w.sink;
      rig.knee[i].rotation.x += -0.22 * w.up + 0.16 * w.sink;
    }
    // the inside knee out into a drift, the outside one tucked in
    const inside = feel.drift * side;
    if (!sat) rig.hip[i].rotation.z += side * (inside > 0 ? 0.3 : -0.06) * Math.abs(feel.drift);
  }
  // and the chest and head into it
  rig.spine.rotation.z += (isCarBody(body) ? 0.05 : 0.12) * feel.drift;
  rig.neck.rotation.y += 0.2 * feel.drift;
}

/** Where a skater's feet go on the deck, metres ahead of its middle (over
    the trucks), and where the pushing foot is planted, leaves the ground
    and passes the board, in the board's own space */
const DECK_FRONT = 0.2;
const DECK_BACK = -0.21;
const PUSH_PLANT = 0.3;
const PUSH_END = -0.44;
const PUSH_WIDE = 0.2;

/** Put a leg's ankle at (x, y, z) from its hip joint, in the pelvis's own
    space, the knee bending forward and the sole kept level but for `toe`
    radians of going up onto the toes. Out of reach, it's straight at it. */
function reachLeg(rig: Rig, i: number, x: number, y: number, z: number, toe = 0) {
  const far = THIGH + SHIN - 0.004;
  let L = Math.hypot(x, y, z);
  if (L > far) {
    x *= far / L;
    y *= far / L;
    z *= far / L;
    L = far;
  }
  const knee = Math.acos(THREE.MathUtils.clamp((L * L - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN), -1, 1));
  // the leg, bent that much and hung straight down, is M down and N back
  const M = THIGH + SHIN * Math.cos(knee);
  const N = SHIN * Math.sin(knee);
  const out = Math.asin(THREE.MathUtils.clamp(x / M, -1, 1));
  const swing = Math.atan2(z, y) - Math.atan2(-N, -M * Math.cos(out));
  rig.hip[i].rotation.set(swing, 0, out);
  rig.knee[i].rotation.x = knee;
  rig.ankle[i].rotation.x = -(swing + knee) + toe;
}

/**
 * A skater, over poseRider's stance. Rolling, they're square across the
 * board, a foot over each truck, knees giving into a carve; in the air the
 * feet come up (the board with them) and the arms go out. Pushing, they
 * turn to face along it, the front foot on the deck and the weight over
 * it, and the back foot is planted on the ground ahead, swept back past
 * the board, and off the toe, then carried forward for the next: the body
 * dips into each plant, leans over the stroke, and the arms swing against
 * the leg (and the same backwards, turned to face the tail). An ollie
 * snaps the tail down; a landing is taken in the knees, arms thrown out;
 * a bail is a stumble, arms going round. rig.root is at the seat, `seatY` over the ground, turned by
 * skateYaw (Ride.tsx turns the seat by the same).
 */
export function poseSkater(rig: Rig, sk: SkateState, steer: number, seatY: number) {
  const yaw = skateYaw(sk);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const k = sk.kick * sk.kick * (3 - 2 * sk.kick);
  const back = sk.stance > 0 ? 0 : 1;
  const front = 1 - back;
  // pushing backwards is the same the other way round: facing the tail,
  // stood on the back foot, the front one on the ground
  const m = sk.rev ? -1 : 1;
  const pusher = sk.rev ? front : back;
  /** the ground, and the top of the deck (up with the feet, in the air), below the seat */
  const ground = -seatY;
  const deck = -SKATE_HIPS + SKATE_TUCK * sk.tuck;
  /** where each foot rests on the deck, along it */
  const rest = (i: number) => (i === front ? DECK_FRONT : DECK_BACK);
  // (as an ollie pops, the tail's down under the back foot and the nose up under the front)
  const pop = Math.sin(popPitch(sk));
  // taking a landing in the knees; and, after a bail, fighting to stay on
  const crouch = landCrouch(sk);
  const wob = stumbling(sk);
  const flail = (1 - wob) * STUMBLE;

  // the stroke, for the pushing foot: planted and swept back along the
  // ground till PUSH_OFF; carried up onto the deck by PUSH_ON; there,
  // rolling, till PUSH_STEP; then down and forward to be planted again
  const p = sk.push;
  const sweep = p < PUSH_OFF;
  const lift = !sweep && p < PUSH_ON;
  const step = p >= PUSH_STEP;
  const u = sweep ? p / PUSH_OFF : lift ? (p - PUSH_OFF) / (PUSH_ON - PUSH_OFF) : step ? (p - PUSH_STEP) / (1 - PUSH_STEP) : 0;
  const e = u * u * (3 - 2 * u);
  const deckY = deck + FOOT + rest(pusher) * pop;
  const wide = sk.stance * PUSH_WIDE;
  // (up onto the toe as it leaves the ground)
  const heel = sweep ? smooth(0.6, 1, u) : lift ? 1 - smooth(0, 0.5, u) : 0;
  const floorY = ground + FOOT;
  const stroke: [number, number, number] = sweep
    ? [wide, floorY + 0.07 * heel, m * mix(PUSH_PLANT, PUSH_END, u)]
    : lift
      ? [mix(wide, 0, e), mix(floorY + 0.07, deckY, e) + 0.1 * Math.sin(Math.PI * u), mix(m * PUSH_END, rest(pusher), e)]
      : step
        ? [mix(0, wide, e), mix(deckY, floorY, e) + 0.05 * Math.sin(Math.PI * u), mix(rest(pusher), m * PUSH_PLANT, e)]
        : [0, deckY, rest(pusher)];
  const drive = sweep ? Math.sin(Math.PI * u) : 0;
  // the body drops into the plant and the toe-off, and stands up to roll
  const dip = sweep ? 0.07 + 0.05 * Math.cos(2 * Math.PI * u) : lift ? mix(0.12, 0.02, e) : step ? mix(0.02, 0.12, e) : 0.02;
  // and the arms go against the leg: the pushing side's back as its foot reaches forward
  const reach = sweep ? mix(1, -1, u) : lift ? mix(-1, 0, e) : step ? e : 0;

  // the hips, in the board's space (x to its left, z along it), from the seat
  const carve = Math.abs(steer);
  const hx = mix(0, sk.stance * 0.035, k) + 0.06 * wob * Math.sin(flail * 12);
  // (rolling, the knees are bent: more, into a carve)
  const hy = mix(-0.07 - 0.04 * carve, -dip, k) - 0.02 * sk.tuck - 0.27 * crouch - 0.05 * wob - 0.1 * sk.grindK;
  const hz = mix(0, m * 0.1, k) + 0.05 * wob * Math.sin(flail * 9);
  // and the feet: on the deck; the pushing one on its way round (lifted
  // over the deck's edge between the two)
  const feet: [number, number, number, number][] = [];
  for (let i = 0; i < 2; i++) {
    if (i === pusher) feet[i] = [mix(0, stroke[0], k), mix(deckY, stroke[1], k), mix(rest(i), stroke[2], k), 0.75 * heel * k];
    else {
      const z = mix(rest(i), m * (DECK_FRONT - 0.03), k);
      feet[i] = [0, deck + FOOT + z * pop, z, 0];
    }
  }
  // (a foot off the board, catching the balance)
  feet[front][1] += 0.09 * wob * Math.max(0, Math.sin(flail * 10));

  // into the rider's own space: turned by the stance
  const turn = (x: number, z: number): [number, number] => [x * cos - z * sin, x * sin + z * cos];
  const [bx, bz] = turn(hx, hz);
  rig.body.position.set(bx, hy, bz);
  rig.pelvis.rotation.set(0, 0, 0);
  for (let i = 0; i < 2; i++) {
    const [fx, fy, fz, toe] = feet[i];
    const [x, z] = turn(fx, fz);
    const joint = rig.hip[i].position;
    reachLeg(rig, i, x - bx - joint.x, fy - hy - joint.y, z - bz - joint.z, toe);
  }

  // the head's turned to look where the board's going (back over the
  // shoulder, rolling backwards); the body leans into a carve, over the
  // stroke, down into a landing, and all ways in a stumble
  const look = -yaw + sk.back * sk.stance * Math.PI;
  rig.spine.rotation.set(
    mix(0.14, 0.24 + 0.24 * drive, k) + 0.14 * sk.tuck + 0.34 * crouch + wob * (0.3 * Math.sin(flail * 9) - 0.18),
    0.26 * look,
    -steer * 0.12 * sk.stance * (1 - k) + 0.26 * wob * Math.sin(flail * 11),
  );
  rig.neck.rotation.set(mix(-0.05, -0.22, k) - 0.2 * crouch, 0.7 * look, 0);
  // arms: out for balance rolling (more, in the air, and thrown out and
  // down on landing); pushing, they swing against the leg (the pushing
  // side's back as its foot comes forward); stumbling, they windmill
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const arm = rig.shoulder[i].rotation;
    const swing = (i === pusher ? 1 : -1) * 0.75 * reach;
    arm.x = mix(arm.x, 0.05 + swing, k) - 0.35 * crouch + 1.5 * wob * Math.sin(flail * 14 + i * 2.2);
    arm.z = side * Math.min(1.5, mix(mix(Math.abs(arm.z), 0.2, k), 1.15, sk.tuck) + 0.55 * crouch + 0.9 * wob + 0.6 * sk.grindK);
    rig.elbow[i].rotation.x = mix(mix(rig.elbow[i].rotation.x, -0.55 - 0.25 * Math.max(0, -swing), k), -0.25, Math.max(sk.tuck, wob));
  }
}

/** Mid-hop, getting on: knees up, arms out for balance */
const LEAP = { hip: [-0.85, -0.3], knee: [1.4, 0.8], ankle: 0.3, shoulder: -0.75, armSplay: 0.55, elbow: -0.9, spine: 0.14 };

/**
 * Pose the runner getting onto a ride, `k` 0…1 through the hop: stood up
 * straight as they leave the ground, tucked in the air, and into the seat
 * as they come down on it. rig.root is at the hips throughout (as riding).
 */
export function poseBoarding(rig: Rig, a: RunnerAnim, body: Body, k: number, dt: number) {
  poseRider(rig, a, body, 0, 0, 0, dt);
  const up = smooth(0, 0.3, k);
  const sit = smooth(0.4, 1, k);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const hip = rig.hip[i].rotation;
    hip.set(mix(LEAP.hip[i] * up, hip.x, sit), 0, mix(side * 0.02, hip.z, sit));
    rig.knee[i].rotation.x = mix(LEAP.knee[i] * up, rig.knee[i].rotation.x, sit);
    rig.ankle[i].rotation.x = mix(LEAP.ankle * up, rig.ankle[i].rotation.x, sit);
    const arm = rig.shoulder[i].rotation;
    arm.set(mix(LEAP.shoulder * up, arm.x, sit), 0, mix(side * mix(0.09, LEAP.armSplay, up), arm.z, sit));
    rig.elbow[i].rotation.x = mix(mix(-0.14, LEAP.elbow, up), rig.elbow[i].rotation.x, sit);
  }
  rig.spine.rotation.x = mix(LEAP.spine * up, rig.spine.rotation.x, sit);
  rig.neck.rotation.x = mix(0, rig.neck.rotation.x, sit);
}

/** Sat at a table, leaning over the board, forearms on the edge */
const SEATED: RiderPose = { spine: 0.26, hip: -1.5, splay: 0.14, knee: 1.5, ankle: -0.05, shoulder: -0.62, armSplay: 0.2, elbow: -1.0, neck: 0.36 };
/** Height of the hips over the ground on a chess table's seat */
export const SEAT_HIPS = 0.55;

/**
 * Pose someone sat at a chess table (rig.root at the hips, facing it):
 * breathing, the head drifting over the board; `reach` 0…1 is a move being
 * made (the right hand out to the board and back; 1 or more is none), and
 * `think` 0…1 the chin coming down onto the left hand.
 */
export function poseSeated(rig: Rig, a: RunnerAnim, dt: number, reach: number, think: number) {
  a.time += dt;
  a.air = 0;
  a.bank = 0;
  const P = SEATED;
  const breathe = Math.sin(a.time * 1.7) * 0.004;
  rig.body.position.set(0, breathe, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    rig.hip[i].rotation.set(P.hip, 0, side * P.splay);
    rig.knee[i].rotation.x = P.knee;
    rig.ankle[i].rotation.x = P.ankle;
    rig.shoulder[i].rotation.set(P.shoulder, 0, side * P.armSplay);
    rig.elbow[i].rotation.x = P.elbow;
  }
  if (reach < 1) {
    // out over the board, and back
    const u = Math.sin(Math.max(0, reach) * Math.PI);
    rig.shoulder[1].rotation.x = mix(P.shoulder, -1.3, u);
    rig.shoulder[1].rotation.z = mix(-P.armSplay, 0.06, u);
    rig.elbow[1].rotation.x = mix(P.elbow, -0.12, u);
  }
  if (think > 0) {
    rig.shoulder[0].rotation.x = mix(P.shoulder, -0.9, think);
    rig.shoulder[0].rotation.z = mix(P.armSplay, 0.02, think);
    rig.elbow[0].rotation.x = mix(P.elbow, -2.25, think);
  }
  rig.spine.rotation.set(P.spine + breathe * 2 + reach * 0, 0, 0);
  rig.neck.rotation.set(P.neck + Math.sin(a.time * 0.4) * 0.05 - think * 0.08, Math.sin(a.time * 0.27) * 0.14, think * 0.08);
}

const kneeRest: KneeRest = { hip: 0, knee: 0, ankle: 0, shoulder: 0, elbow: 0 };

/**
 * Pose someone riding the Ferris wheel (rig.root at the hips, `drop` over
 * the car's floor, facing across the car): sat back with a hand on each
 * knee, taking in the view, now one way and now the other, leaning a little
 * towards whatever it is.
 */
export function poseAloft(rig: Rig, a: RunnerAnim, dt: number, drop = SEAT_HIPS) {
  poseSeated(rig, a, dt, 1, 0);
  const T = a.time;
  const lean = -0.06 + 0.008 * Math.sin(T * 1.5);
  // (a long look, held, then round to the other side)
  const look = Math.tanh(2.2 * Math.sin(T * 0.36)) * (0.75 + 0.25 * Math.sin(T * 0.83 + 1));
  rig.body.position.set(0, 0, 0);
  const hip = rig.hip[0].position;
  const shoulder = rig.shoulder[0].position;
  const palm = rig.hands[0].position;
  restOnKnees(
    {
      thigh: -rig.knee[0].position.y,
      shin: -rig.ankle[0].position.y,
      ankle: -rig.soles[0].position.y,
      up: rig.spine.position.y + shoulder.y - hip.y,
      ahead: shoulder.z - hip.z,
      upper: -rig.elbow[0].position.y,
      fore: Math.hypot(palm.y, palm.z),
    },
    drop + hip.y,
    lean,
    kneeRest,
  );
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    rig.hip[i].rotation.set(kneeRest.hip, 0, side * 0.1);
    rig.knee[i].rotation.x = kneeRest.knee;
    rig.ankle[i].rotation.x = kneeRest.ankle;
    // (in to the knees, and giving what the lean takes, so the hands stay put)
    rig.shoulder[i].rotation.set(kneeRest.shoulder, 0, side * -0.1 - look * 0.03);
    // (the palm's a little ahead of the forearm's line)
    rig.elbow[i].rotation.x = kneeRest.elbow + Math.atan2(palm.z, -palm.y);
  }
  rig.spine.rotation.set(lean, look * 0.05, look * -0.03);
  rig.neck.rotation.set(0.06 + 0.05 * Math.sin(T * 0.5), look * 0.72, look * -0.05);
}

/**
 * How someone at the chess table is taking it, over the seated pose, each
 * by its weight (0 … 1): `rattled`, a hand up to the forehead, the head
 * down; `pleased`, sat back with the arms folded; `won`, a fist up and
 * pumped; `beaten`, the head in both hands.
 */
export function poseTableMood(rig: Rig, m: { rattled: number; pleased: number; won: number; beaten: number }, time: number) {
  const arm = (i: number, x: number, z: number, bend: number, w: number) => {
    if (w <= 0.001) return;
    const sh = rig.shoulder[i].rotation;
    sh.x = mix(sh.x, x, w);
    sh.z = mix(sh.z, z, w);
    rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, bend, w);
  };
  // (z is out from the body: + for the left arm, − for the right)
  arm(0, -1.95, 0.22, -2.3, m.rattled);
  rig.neck.rotation.x += 0.28 * m.rattled;
  rig.spine.rotation.x += 0.1 * m.rattled;
  arm(0, -0.55, -0.42, -1.85, m.pleased);
  arm(1, -0.5, 0.42, -1.9, m.pleased);
  rig.spine.rotation.x -= 0.36 * m.pleased;
  rig.neck.rotation.x -= 0.1 * m.pleased;
  rig.neck.rotation.z += 0.12 * m.pleased;
  const pump = Math.sin(time * 9);
  arm(1, -2.55 + 0.22 * pump, -0.3, -1.7 - 0.3 * pump, m.won);
  rig.spine.rotation.x -= 0.2 * m.won;
  rig.neck.rotation.x -= 0.25 * m.won;
  arm(0, -2.05, 0.3, -2.4, m.beaten);
  arm(1, -2.05, -0.3, -2.4, m.beaten);
  rig.neck.rotation.x += 0.5 * m.beaten;
  rig.spine.rotation.x += 0.3 * m.beaten;
}

/**
 * Gliding, blended over whatever pose is there by how far the wings are
 * out: stretched flat, arms swept back along the sides, legs together, the
 * head up to see where you're going. The wings unfold from along the back.
 */
export function poseGlider(rig: Rig, open: number, boost: number, time: number) {
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const w = rig.wings[i];
    w.visible = open > 0.02;
    w.scale.set(0.08 + 0.92 * open, 0.4 + 0.6 * open, 1);
    w.rotation.set(0, 0, -side * (1 - open) * 1.25 + side * Math.sin(time * 9 + i) * 0.012 * open);
  }
  if (open <= 0.001) return;
  const flutter = Math.sin(time * 13) * 0.03 * (1 - boost);
  const lerp = (o: THREE.Euler, x: number, y: number, z: number) => {
    o.x = mix(o.x, x, open);
    o.y = mix(o.y, y, open);
    o.z = mix(o.z, z, open);
  };
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    lerp(rig.shoulder[i].rotation, 0.35 + flutter, 0, side * 0.32);
    lerp(rig.elbow[i].rotation, -0.12, 0, 0);
    lerp(rig.hip[i].rotation, 0.08 + (i ? -flutter : flutter), 0, side * 0.05);
    lerp(rig.knee[i].rotation, 0.12, 0, 0);
    lerp(rig.ankle[i].rotation, 0.55, 0, 0);
  }
  lerp(rig.pelvis.rotation, 0, 0, 0);
  lerp(rig.spine.rotation, -0.12, 0, 0);
  lerp(rig.neck.rotation, -0.85, 0, 0);
  rig.body.position.y *= 1 - open;
}

/**
 * Up on the jetpack (the wings shut): hung from the pack on your back rather
 * than stood in the air. The legs hang straight down under you, loose (a
 * little give in the knees, toes down), drifting a touch out of step; the
 * arms are out low to either side for balance. `w`: how much of it (0 … 1, eased in as you leave the ground);
 * `fwd`, `side`: your speed over the ground along your facing and to your
 * right, each as a share of a run (−1 … 1); `vy`: m/s up.
 */
/** How far the body tips into a flight at a full run's speed (rad, about the hips) */
export const JET_TIP = 0.42;

/** How what hangs from the jetpack is swinging: your legs and arms behind
    the way you're speeding up (`x`, + back) and off to one side (`z`, + to
    your left), and loaded or floating as you're pushed up or let drop (`y`,
    + pulled down), each with its speed. Radians, near enough. */
export type JetSwing = { x: number; vx: number; z: number; vz: number; y: number; vy: number };
export const jetSwing = (): JetSwing => ({ x: 0, vx: 0, z: 0, vz: 0, y: 0, vy: 0 });

/** The swing's own beat (rad/s: about 1.5 a second), how soon it dies
    (a share of critical), and how far a m/s² of speeding up pulls it */
const SWING_W = 9.4;
const SWING_DAMP = 0.3;
const SWING_PULL = 0.03;
const SWING_MAX = 0.42;

/**
 * A frame of that swing: `ax`, `az`, `ay` your acceleration (m/s²) along
 * your facing, to your right, and up. You're hung from the pack, so what
 * hangs trails behind a push and carries on past a stop, then settles: a
 * weight on a string, not a pose held.
 */
export function stepJetSwing(sw: JetSwing, ax: number, az: number, ay: number, dt: number) {
  if (dt <= 0) return;
  const clampTo = (v: number) => Math.max(-SWING_MAX, Math.min(SWING_MAX, v));
  const go = (pos: 'x' | 'z' | 'y', vel: 'vx' | 'vz' | 'vy', to: number) => {
    // (in small steps: stiff enough to blow up on a long frame otherwise)
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      sw[vel] += (-SWING_W * SWING_W * (sw[pos] - to) - 2 * SWING_DAMP * SWING_W * sw[vel]) * h;
      sw[pos] += sw[vel] * h;
    }
    sw[pos] = Math.max(-SWING_MAX * 1.4, Math.min(SWING_MAX * 1.4, sw[pos]));
  };
  go('x', 'vx', clampTo(ax * SWING_PULL));
  go('z', 'vz', clampTo(az * SWING_PULL));
  go('y', 'vy', clampTo(ay * SWING_PULL * 0.8));
}

export function poseJet(rig: Rig, w: number, fwd: number, side: number, vy: number, time: number, swing?: JetSwing) {
  if (w <= 0.001) return;
  const lerp = (o: THREE.Euler, x: number, z: number) => {
    o.x = mix(o.x, x, w);
    o.z = mix(o.z, z, w);
  };
  const drop = Math.min(1, Math.max(0, -vy / 9));
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    // (each limb on its own slow sway, so nothing's stamped out)
    const sway = Math.sin(time * 2.1 + i * 2.2);
    const drift = Math.sin(time * 1.4 + 1 + i * 1.7);
    lerp(rig.shoulder[i].rotation, 0.12 + 0.4 * fwd + 0.06 * sway, s * (0.5 + 0.07 * drift - 0.15 * s * side));
    rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, -0.4 - 0.1 * sway, w);
    // (the legs hang straight down under you however the body's tipped:
    // the hips undo its lean, so they don't fold back behind you; only a
    // little give in the knee, a touch more as you drop)
    lerp(rig.hip[i].rotation, -JET_TIP * fwd * 0.85 + s * 0.04 + 0.03 * drift - 0.1 * drop, s * 0.05 - 0.1 * side);
    rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, 0.1 + 0.03 * sway + 0.2 * drop, w);
    rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, 0.28 - 0.2 * drop, w);
  }
  rig.spine.rotation.x = mix(rig.spine.rotation.x, -0.06 - 0.1 * fwd, w);
  // (the head stays level, looking where you're going, as the body tips)
  rig.neck.rotation.x = mix(rig.neck.rotation.x, -0.38 * Math.max(0, fwd), w);
  if (!swing) return;
  // what hangs, swinging: the legs most (the right a beat behind the
  // left, by how fast it's going), the arms less and the other way out,
  // the chest against the legs, the head last
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const lag = i === 0 ? 0 : 0.045;
    const sx = swing.x - swing.vx * lag;
    const sz = swing.z - swing.vz * lag;
    // (the legs swing forward freely, as you pull up; back, hardly at all:
    // they hang under you in a flight, they don't fold back behind you)
    const leg = sx > 0 ? sx * 0.22 : sx;
    rig.hip[i].rotation.x += w * leg;
    rig.hip[i].rotation.z += w * 0.6 * sz;
    // (a leg swung back or forward bends at the knee as it goes; let drop, both come up a little; pushed up, they're pulled straight)
    rig.knee[i].rotation.x += w * Math.max(-0.08, 0.55 * Math.abs(leg) - 0.5 * swing.y);
    rig.ankle[i].rotation.x += w * 0.5 * swing.y;
    rig.shoulder[i].rotation.x += w * 0.55 * sx;
    // (floating up and out as you're let drop, pulled down to your sides as you're pushed up)
    rig.shoulder[i].rotation.z += w * s * (-0.7 * swing.y + 0.25 * s * sz);
    rig.elbow[i].rotation.x += w * 0.5 * swing.y;
  }
  rig.spine.rotation.x -= w * 0.3 * swing.x;
  rig.spine.rotation.z += w * 0.25 * swing.z;
  rig.neck.rotation.x += w * 0.2 * swing.x;
}

/**
 * Thrown off the ride (thrown.ts): through the air every limb going its own
 * way, fast, nothing in step; down, sprawled flat (arms out over the head on
 * your front, wide on your back; nothing pointing into the ground); up,
 * through hands and knees with the feet brought under you. The scene tips
 * and places the body (thrownBody).
 */
export function poseThrown(rig: Rig, th: Thrown, time: number) {
  const b = thrownBody(th);
  const s0 = th.seed * 6.28;
  const front = th.face === 1;
  // how much of each: flailing (in the air, fading as you hit the ground),
  // sprawled, and getting up (the legs folded under the hips, wherever they are)
  const air = th.phase === 'air' ? 1 : th.phase === 'down' ? 1 - b.down : 0;
  const rising = th.phase === 'up' ? 1 - b.down : 0;
  // getting up, the feet are drawn in along the ground from where they
  // lay (out ahead of the hips on your back, behind them on your front) to
  // under the hips, and the legs solved to reach them: thigh and shin
  // angles for a foot that far ahead and that far below, the knee forward
  const draw = ease01(front ? (b.up - 0.12) / 0.5 : b.up / 0.5);
  const ahead = (front ? -1 : 1) * 0.84 * (1 - draw);
  const below = b.hips - mix(Math.min(b.hips, LYING_ANKLE), FOOT, draw);
  const reach = Math.min(THIGH + SHIN - 0.005, Math.max(0.14, Math.hypot(ahead, below)));
  const toFoot = Math.atan2(ahead, below);
  const atHip = Math.acos(Math.min(1, Math.max(-1, (THIGH * THIGH + reach * reach - SHIN * SHIN) / (2 * THIGH * reach))));
  const atKnee = Math.acos(Math.min(1, Math.max(-1, (THIGH * THIGH + SHIN * SHIN - reach * reach) / (2 * THIGH * SHIN))));
  // (against the world, from straight down, + behind you; the hip's own turn is that less the body's tip)
  const thigh = -(toFoot + atHip);
  const legUp = { hx: thigh - b.tilt, kn: Math.PI - atKnee, an: -0.6 * (thigh + Math.PI - atKnee) };
  // (and at the very end, back to however the run has your legs and arms)
  const w = th.phase === 'up' ? 1 - ease01((b.up - 0.82) / 0.18) : 1;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    const fa = { sx: -1.5 + 1.25 * Math.sin(time * 11.3 + i * 2.4 + s0), sz: side * (0.75 + 0.4 * Math.sin(time * 8.1 + i * 1.3 + s0)), el: -0.55 - 0.45 * Math.sin(time * 13.7 + i * 1.7), hx: -0.35 + 0.85 * Math.sin(time * 9.6 + i * 3.1 + s0), hz: side * 0.12, kn: 0.75 + 0.6 * Math.sin(time * 10.4 + i * 2), an: 0.3 };
    // sprawled: on the front the arms lie out past the head, on the back wide to the sides; the legs a little apart
    const fl = front ? { sx: -2.95, sz: side * 0.6, el: -0.35, hx: 0.05, hz: side * 0.16, kn: 0.12, an: 0.7 } : { sx: -0.12, sz: side * 1.15, el: -0.3, hx: -0.06, hz: side * 0.2, kn: 0.05, an: 0.2 };
    // getting up: the feet under the hips, the hands down to the ground beside you till you're nearly up
    const push = 1 - ease01((b.up - 0.45) / 0.35);
    const gu = { sx: (-b.tilt - 0.55) * push - 0.1, sz: side * (0.2 + 0.25 * push), el: -0.2 - 0.3 * push, hx: legUp.hx, hz: side * 0.1, kn: legUp.kn, an: legUp.an };
    // (the legs go straight to where they're solved, getting up: an angle
    // half way between lying and stood would put a foot in the ground)
    const legs = (k0: string) => k0 === 'hx' || k0 === 'kn' || k0 === 'an';
    const pick = (k: keyof typeof fa) => air * fa[k] + (1 - air) * (th.phase === 'up' && legs(k) ? gu[k] : fl[k] + (gu[k] - fl[k]) * rising);
    const sh = rig.shoulder[i].rotation;
    sh.x = mix(sh.x, pick('sx'), w);
    sh.y = mix(sh.y, 0, w);
    sh.z = mix(sh.z, pick('sz'), w);
    rig.elbow[i].rotation.x = mix(rig.elbow[i].rotation.x, pick('el'), w);
    const hp = rig.hip[i].rotation;
    hp.x = mix(hp.x, pick('hx'), w);
    hp.z = mix(hp.z, pick('hz'), w);
    rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, pick('kn'), w);
    rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, pick('an'), w);
  }
  rig.spine.rotation.set(mix(rig.spine.rotation.x, air * 0.25 * Math.sin(time * 7.3 + s0) + 0.3 * rising * (1 - b.up), w), 0, air * 0.2 * Math.sin(time * 5.9 + s0));
  rig.neck.rotation.x = mix(rig.neck.rotation.x, air * 0.3 * Math.sin(time * 6.1) - (front ? 0.35 : 0) * (1 - air) * (1 - rising), w);
  // (the body hung on the root at the hips, not stood on it: the scene puts
  // the root where the hips are, thrownBody's `hips` over the ground)
  rig.body.position.y = 0;
}

/** how high an ankle is off the ground, the leg lying flat (m) */
const LYING_ANKLE = 0.12;

const ease01 = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

/* --- One pose into the next ----------------------------------------------------- */

/** What's blended: each shoulder (x, y, z), elbow, hip (x, z), knee and
    ankle; the spine (x, y, z), the neck (x, y), the pelvis's turn; and how
    much the legs' crouch may lower the body (the lawn games' poses) */
const JOINTS = 23;

type RigBlend = {
  /** animateRunner's frames, and the last one poseArena posed */
  frame: number;
  posed: number;
  /** from animateRunner: how much in the air, how much moving */
  air: number;
  move: number;
  /** the pose last posed, and when in it; when the fade began, if fading,
      and how long it takes (0: not yet known) */
  pose: string;
  t: number;
  t0: number;
  dur: number;
  fading: boolean;
  from: Float32Array;
  last: Float32Array;
  now: Float32Array;
  /** the runner's own hips and knees this frame, before the pose */
  legs: Float32Array;
  lawn: Float32Array;
  /** how far the crouch lowered the body last frame; and, on a change of
      pose, how far it was lowered as the change came (flowPose eases the
      joints over, not the body's height, so that's eased here) */
  drop: number;
  dropFrom: number;
  changed: boolean;
};
const blends = new WeakMap<Rig, RigBlend>();

function blendOf(rig: Rig): RigBlend {
  let b = blends.get(rig);
  if (!b) {
    const f = () => new Float32Array(JOINTS);
    b = { frame: 0, posed: -10, air: 0, move: 0, pose: '', t: 0, t0: 0, dur: 0, fading: false, from: f(), last: f(), now: f(), legs: new Float32Array(4), lawn: new Float32Array(CHANNELS), drop: 0, dropFrom: 0, changed: false };
    blends.set(rig, b);
  }
  return b;
}

function grab(rig: Rig, out: Float32Array, ground: number) {
  let j = 0;
  for (let i = 0; i < 2; i++) {
    const s = rig.shoulder[i].rotation;
    out[j++] = s.x;
    out[j++] = s.y;
    out[j++] = s.z;
    out[j++] = rig.elbow[i].rotation.x;
    out[j++] = rig.hip[i].rotation.x;
    out[j++] = rig.hip[i].rotation.z;
    out[j++] = rig.knee[i].rotation.x;
    out[j++] = rig.ankle[i].rotation.x;
  }
  out[j++] = rig.spine.rotation.x;
  out[j++] = rig.spine.rotation.y;
  out[j++] = rig.spine.rotation.z;
  out[j++] = rig.neck.rotation.x;
  out[j++] = rig.neck.rotation.y;
  out[j++] = rig.pelvis.rotation.y;
  out[j] = ground;
}

function place(rig: Rig, v: Float32Array) {
  let j = 0;
  for (let i = 0; i < 2; i++) {
    rig.shoulder[i].rotation.set(v[j], v[j + 1], v[j + 2]);
    j += 3;
    rig.elbow[i].rotation.x = v[j++];
    rig.hip[i].rotation.x = v[j++];
    rig.hip[i].rotation.z = v[j++];
    rig.knee[i].rotation.x = v[j++];
    rig.ankle[i].rotation.x = v[j++];
  }
  rig.spine.rotation.set(v[j], v[j + 1], v[j + 2]);
  rig.neck.rotation.x = v[j + 3];
  rig.neck.rotation.y = v[j + 4];
  rig.pelvis.rotation.y = v[j + 5];
}

const standing = (h0: number, k0: number, h1: number, k1: number) => Math.max(reach(h0, k0), reach(h1, k1));

/** What a game's pose needs besides its name: a dunk's style and how far
    through the take-off it is; the dribbling hand, the ball's height in the
    bounce and a crossover's progress (−1 none) */
export type ArenaPoseOpts = {
  dunk?: DunkId;
  k?: number;
  hand?: 1 | -1;
  bounce?: number;
  cross?: number;
  /** how fast you're going over the ground (m/s), and how far off it (0 … 1) */
  speed?: number;
  air?: number;
  /** the feet's height off the floor, metres (coming down off a dunk) */
  up?: number;
  /** in goal: the dive (none: set on the line) */
  save?: Dive | null;
  /** how much you're running (0 … 1) rather than shuffling, ready (lawnBody.ts) */
  run?: number;
};

/**
 * A game's pose for the arms, over whatever the legs are doing: a ball
 * over the head for a jump shot and its follow-through, a dunk (each style
 * its own way, see dunks.ts), hanging off the rim, both arms flung up in a
 * V after a made basket, the ball bounced along in one hand with the other
 * out to keep a defender off, a chest pass or a lob, a catch, a swipe at
 * theirs, a two-handed shove or being knocked back by one; a tennis
 * forehand, backhand, serve or the toss before it, or the racket drawn back
 * while a shot charges. `t` is seconds in.
 */
/** How far the hitting arm rolls over in a forehand's finish (rad, about its own length) */
const FOREHAND_ROLL = 1.3;

/** The ball held in both hands at the chest (shoulder forward, in across the body, the elbow's bend) */
const HOLD = { rx: -0.3, rz: 0.24, bend: -1.42 };

/** A jump shot's set point: the shooting arm (the right) and the guide hand's
    (shoulder forward and up, across (+ in, for the right; − in, for the left), the elbow's bend) */
const SET_R = { rx: -2.0, rz: 0.08, bend: -1.4 };
const SET_L = { rx: -1.75, rz: -0.42, bend: -1.5 };

export function poseArena(rig: Rig, pose: string, t: number, o: ArenaPoseOpts = {}) {
  const L = 0;
  const R = 1;
  const st = blendOf(rig);
  // a new pose (or the same one again from the top) fades in from the last
  // frame's, if there was one just now
  if (pose !== st.pose || t < st.t - 1e-4) {
    // (a change of pose is eased by flowPose, which runs right after this
    // for every pose on a court; it doesn't see the same pose begun again,
    // say a bump straight after a bump, so that one fades here. Hanging off
    // a rim, the body's hung from the hands where they grip it, so the arms
    // are there at once)
    const just = st.posed === st.frame - 1;
    st.fading = just && pose === st.pose && pose !== 'hang';
    st.changed = just && pose !== st.pose;
    st.dropFrom = just ? st.drop : 0;
    if (st.fading) st.from.set(st.last);
    st.t0 = t;
    st.dur = 0;
    st.pose = pose;
  }
  st.t = t;
  st.posed = st.frame;
  for (let i = 0; i < 2; i++) {
    st.legs[i * 2] = rig.hip[i].rotation.x;
    st.legs[i * 2 + 1] = rig.knee[i].rotation.x;
  }
  let ground = 0;
  const sh = rig.shoulder;
  const el = rig.elbow;
  const set = (i: number, x: number, z: number, e: number) => {
    sh[i].rotation.set(x, 0, z);
    el[i].rotation.x = e;
  };
  // (rz outward-positive for either arm)
  const put = (i: number, a: Arm) => set(i, a.rx, i === L ? a.rz : -a.rz, a.bend);
  // a leg eased a share w of the way to a hip, knee and ankle angle
  const leg = (i: number, hip: number, knee: number, ankle: number, w: number) => {
    if (w <= 0) return;
    rig.hip[i].rotation.x = mix(rig.hip[i].rotation.x, hip, w);
    rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x, knee, w);
    rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x, ankle, w);
  };
  const air = o.air ?? 0;
  // up for a jumper: the legs straighten under you as you rise, toes pointed
  const jumperLegs = (ext: number) => {
    leg(L, mix(-0.55, -0.1, ext), mix(0.95, 0.16, ext), mix(-0.25, 0.5, ext), air);
    leg(R, mix(-0.45, -0.02, ext), mix(0.85, 0.24, ext), mix(-0.25, 0.55, ext), air);
  };
  /** a lawn game's frame (lawnMoves.ts): the arms (mixed with the run's by
      `arms`, 0 … 1), the body, and the legs: a crouch over whatever they're
      doing on the ground, tucked under in the air */
  const lawn = (f: Float32Array, arms = 1) => {
    const a = st.air;
    const r = rig.shoulder[R].rotation;
    const l = rig.shoulder[L].rotation;
    set(R, mix(r.x, f[Ch.RRx], arms), mix(r.z, -f[Ch.RRz], arms), mix(el[R].rotation.x, f[Ch.RBend], arms));
    set(L, mix(l.x, f[Ch.LRx], arms), mix(l.z, f[Ch.LRz], arms), mix(el[L].rotation.x, f[Ch.LBend], arms));
    rig.spine.rotation.x += f[Ch.Lean];
    // (+ the right shoulder back: a turn to the left's the other way)
    rig.spine.rotation.y -= f[Ch.Twist];
    rig.neck.rotation.x = mix(rig.neck.rotation.x, f[Ch.Nod], arms);
    const c = f[Ch.Crouch] * (1 - a);
    const k = f[Ch.Tuck] * a;
    for (let i = 0; i < 2; i++) {
      const hip = rig.hip[i].rotation;
      const dh = -0.75 * c;
      const dk = Math.min(2.4 - rig.knee[i].rotation.x, 1.4 * c);
      hip.x = mix(hip.x + dh, i === L ? -0.4 : -0.1, k);
      hip.z += (i === L ? 1 : -1) * 0.08 * c;
      rig.knee[i].rotation.x = mix(rig.knee[i].rotation.x + dk, 1.45, k);
      rig.ankle[i].rotation.x = mix(rig.ankle[i].rotation.x - dh - dk, 0.45, k);
    }
    ground = 1;
  };
  switch (pose) {
    case 'ballUp': {
      // the gather: the ball pulled in to the chest in both hands as the
      // legs drive, then up to the set point by the forehead: the shooting
      // arm an L under it (the upper arm out in front, the forearm upright,
      // the elbow in), the guide hand across on its side
      const up = smooth(0.02, 0.2, t);
      set(L, mix(-1.0, SET_L.rx, up), mix(-0.38, SET_L.rz, up), mix(-1.3, SET_L.bend, up));
      set(R, mix(-1.0, SET_R.rx, up), mix(0.38, SET_R.rz, up), mix(-1.3, SET_R.bend, up));
      rig.spine.rotation.x += mix(0.12, -0.06, up);
      rig.neck.rotation.x = -0.22 * up;
      jumperLegs(smooth(0, 0.16, t));
      break;
    }
    case 'release': {
      // the shot: the shooting arm driven up and out at the rim, the elbow
      // straightening, the arm following the ball over (a touch forward as
      // the wrist goes), held there; the guide hand left where it was,
      // coming off the side of the ball; then both down
      const k = smooth(0, 0.09, t);
      const snap = smooth(0.07, 0.18, t);
      const off = smooth(0.4, 0.6, t);
      set(R, mix(mix(SET_R.rx, -2.85, k) + 0.12 * snap, -0.25, off), mix(SET_R.rz, 0, k), mix(mix(SET_R.bend, -0.04, k), -0.35, off));
      set(L, mix(mix(SET_L.rx, -1.4, k), -0.2, off), mix(mix(SET_L.rz, 0.02, k), 0.15, off), mix(mix(SET_L.bend, -1.55, k), -0.5, off));
      rig.spine.rotation.x += mix(-0.06, 0.05, k) * (1 - off);
      rig.neck.rotation.x = -0.22 * (1 - off);
      jumperLegs(1);
      break;
    }
    case 'dunk': {
      // all of it dunks.ts's: the arms round to the rim (the scene bends
      // them the last of the way, onto it), the legs, the back
      const id = o.dunk ?? 'power';
      const k = o.k ?? 1;
      const d = armsAt(id, k);
      const up = o.up ?? 0;
      put(L, k < 1 ? d.arms[0] : offRim(d.arms[0], up));
      put(R, k < 1 ? d.arms[1] : offRim(d.arms[1], up));
      const b = bodyAt(id, k);
      // (once down on the floor again, the legs are the legs' own)
      const w = k < 1 ? 1 : air;
      leg(L, b.left.hip, b.left.knee, b.left.ankle, w);
      leg(R, b.right.hip, b.right.knee, b.right.ankle, w);
      rig.hip[L].rotation.z = mix(rig.hip[L].rotation.z, 0.04 + 0.36 * b.apart, w);
      rig.hip[R].rotation.z = mix(rig.hip[R].rotation.z, -0.04 - 0.36 * b.apart, w);
      rig.spine.rotation.x += b.back * w;
      rig.neck.rotation.x = b.nod;
      // (the last stride's on the floor, down in the knees)
      ground = k < 1 ? 1 - smooth(LIFT, LIFT + 0.05, k) : 0;
      break;
    }
    case 'hang': {
      // hands on the rim, the body swinging under them, the legs with it
      put(L, HANG_ARMS[0]);
      put(R, HANG_ARMS[1]);
      const sw = Math.sin(t * 5.2) * Math.exp(-t * 0.9);
      for (let i = 0; i < 2; i++) {
        rig.hip[i].rotation.set(-0.35 - 0.45 * sw + (i ? 0.12 : 0), 0, (i ? -1 : 1) * 0.08);
        rig.knee[i].rotation.x = 0.55 + 0.35 * Math.max(0, sw);
        rig.ankle[i].rotation.x = 0.3;
      }
      rig.neck.rotation.x = -0.35;
      break;
    }
    case 'dribble': {
      // the ball in one hand, the hand riding with it at the top of the
      // bounce; the other arm out in front, to keep a defender off
      const h = o.hand ?? 1;
      const k = o.bounce ?? 1;
      const ball = h === 1 ? R : L;
      const guard = h === 1 ? L : R;
      const c = o.cross ?? -1;
      // (on the run: the ball pushed out ahead, the off arm up, a bar
      // against whoever's on you)
      const fast = smooth(2.5, 7, o.speed ?? 0);
      if (c >= 0) {
        // a crossover (the ball on its way to this hand from the other):
        // the old hand pushes it low across in front, the new one meets it
        const u = smooth(0, 1, c);
        put(guard, { rx: mix(-0.6, -0.85, u), rz: mix(0.18, -0.25, u), bend: mix(-1.0, -0.6, u) });
        put(ball, { rx: mix(-0.8, -0.6, u), rz: mix(-0.25, 0.18, u), bend: mix(-0.6, -1.0, u) });
        // the shoulders dip and swing with it, low
        rig.spine.rotation.z += h * 0.1 * Math.sin(Math.PI * u);
      } else {
        // (the forearm down over the ball, the fingers on top of it: up
        // with it at the top of the bounce, pushed down after it)
        put(ball, { rx: -0.3 - 0.05 * k - 0.2 * fast, rz: 0.18, bend: -0.15 - 0.3 * k });
        // (stood with it, the forearm's a bar across in front of the chest)
        put(guard, { rx: mix(-0.85, -1.3, fast), rz: mix(0.12, 0.55, fast), bend: mix(-1.35, -1.15, fast) });
        // leaning over to the ball's side a touch, down with each bounce
        rig.spine.rotation.z -= h * 0.05;
      }
      // stood with it (or only shuffling): sat down into a stance, knees
      // bent and feet apart, the ball-side foot back a little, the weight
      // down with each bounce and up with the ball; over the ball, head up
      const low = 1 - smooth(1.2, 4, o.speed ?? 0);
      if (low > 0 && air < 0.5) {
        const dip = 0.07 * (1 - k);
        const b = ball === R ? R : L;
        const g = ball === R ? L : R;
        leg(b, -0.42 - dip, 0.95 + 2 * dip, -0.42, low);
        leg(g, -0.78 - dip, 1.05 + 2 * dip, -0.3, low);
        rig.hip[L].rotation.z += 0.1 * low;
        rig.hip[R].rotation.z -= 0.1 * low;
        rig.spine.rotation.x += (0.2 + 0.05 * (1 - k)) * low;
        rig.neck.rotation.x -= 0.2 * low;
        ground = Math.max(ground, low);
      }
      rig.spine.rotation.x += 0.14 + 0.06 * (1 - k);
      rig.neck.rotation.x -= 0.08;
      break;
    }
    case 'hold':
      // both hands on the ball at the chest: the upper arms down by the
      // ribs, the forearms out level, a palm on either side of it
      set(L, HOLD.rx, -HOLD.rz, HOLD.bend);
      set(R, HOLD.rx, HOLD.rz, HOLD.bend);
      rig.spine.rotation.x += 0.05;
      break;
    case 'pass': {
      // a chest pass: the ball at the chest in both hands, a step into it,
      // pushed out to full reach (it leaves there: PASS_RELEASE), the arms
      // held out after it a moment, thumbs down, then let fall
      const out = smooth(0.01, PASS_RELEASE, t);
      const back = smooth(0.3, 0.5, t);
      const e = out * (1 - back);
      set(L, mix(-0.95, -1.5, e), mix(-0.34, -0.14, e), mix(-1.5, -0.08, e));
      set(R, mix(-0.95, -1.5, e), mix(0.34, 0.14, e), mix(-1.5, -0.08, e));
      rig.spine.rotation.x += 0.18 * e;
      rig.neck.rotation.x -= 0.1 * e;
      leg(L, -0.55, 0.45, 0.05, e * 0.8);
      leg(R, 0.25, 0.2, 0.3, e * 0.6);
      rig.body.position.z += 0.1 * e;
      break;
    }
    case 'lob': {
      // a lob: the ball up over the forehead, elbows bent, then thrown up
      // and out off the fingertips (LOB_RELEASE), the arms left up after it
      const out = smooth(0.03, LOB_RELEASE, t);
      const back = smooth(0.36, 0.58, t);
      const rx = mix(mix(-2.25, -2.7, out), -0.5, back);
      const bend = mix(mix(-1.75, -0.12, out), -0.5, back);
      set(L, rx, mix(-0.24, -0.3, back), bend);
      set(R, rx, mix(0.24, 0.3, back), bend);
      rig.spine.rotation.x -= 0.12 * out * (1 - back);
      rig.neck.rotation.x = -0.3 * out * (1 - back);
      // up onto the toes with it
      for (let i = 0; i < 2; i++) rig.ankle[i].rotation.x += 0.35 * out * (1 - back);
      break;
    }
    case 'catch': {
      // hands out to take it, giving with it
      const give = smooth(0.05, 0.3, t);
      set(L, mix(-1.45, -1.05, give), mix(0.05, -0.35, give), mix(-0.3, -1.2, give));
      set(R, mix(-1.45, -1.05, give), mix(-0.05, 0.35, give), mix(-0.3, -1.2, give));
      break;
    }
    case 'swipe': {
      // the right hand low and across, at the ball
      const k = smooth(0, 0.16, t);
      const back = smooth(0.25, 0.42, t);
      set(R, mix(-0.7, -1.1, k) * (1 - back) + -0.3 * back, mix(-0.9, 0.5, k) * (1 - back), mix(-0.6, -0.1, k));
      set(L, -0.7, 0.6, -0.8);
      rig.spine.rotation.x += 0.28 * k * (1 - back);
      rig.spine.rotation.y += mix(0.4, -0.45, k) * (1 - back);
      // a jab step in at it
      const jab = smooth(0, 0.12, t) * (1 - smooth(0.25, 0.42, t));
      leg(R, -0.5, 0.45, 0.05, jab);
      rig.body.position.z += 0.08 * jab;
      break;
    }
    case 'shove': {
      // both hands cocked at the chest, then thrust out with the body behind them
      const cock = smooth(0, 0.07, t);
      const out = smooth(0.07, 0.17, t) * (1 - smooth(0.32, 0.5, t));
      const e = mix(-0.3, -1.7, cock) * (1 - out) + -0.05 * out;
      set(L, mix(-0.4, -1.05, cock) * (1 - out) + -1.45 * out, mix(0.1, -0.2, cock), e);
      set(R, mix(-0.4, -1.05, cock) * (1 - out) + -1.45 * out, mix(-0.1, 0.2, cock), e);
      rig.spine.rotation.x += 0.35 * out - 0.1 * cock * (1 - out);
      rig.neck.rotation.x = -0.15 * out;
      // the hips behind it: a step in with the left, the right leg driving
      // long behind, the body thrown forward over the front foot
      const step = smooth(0.03, 0.17, t) * (1 - smooth(0.3, 0.5, t));
      leg(L, -0.6, 0.55, 0.05, step);
      leg(R, 0.38, 0.12, 0.2, step);
      rig.pelvis.rotation.y += 0.18 * step;
      rig.body.position.z += 0.15 * out;
      break;
    }
    case 'stagger': {
      // knocked back: arms flung up and out, rocked back, wobbling
      const k = smooth(0, 0.08, t) * (1 - smooth(0.5, 0.75, t));
      const wob = Math.sin(t * 19) * 0.25 * k;
      set(L, mix(-0.2, -1.9, k) + wob, mix(0.1, 1.2, k), -0.4);
      set(R, mix(-0.2, -1.6, k) - wob, mix(-0.1, -1.3, k), -0.5);
      rig.spine.rotation.x -= 0.4 * k;
      rig.neck.rotation.x = 0.25 * k;
      // a step back to catch yourself: the right foot goes back and takes
      // the weight, the left comes off the floor a little in front
      const back = smooth(0.02, 0.2, t) * (1 - smooth(0.45, 0.75, t));
      leg(R, 0.42, 0.4, -0.2, back);
      leg(L, -0.3, 0.2, 0.1, back);
      rig.body.position.z -= 0.14 * back;
      break;
    }
    case 'cheer': {
      // a made basket: both arms flung up in a V, pumping
      const k = smooth(0, 0.18, t);
      const pump = Math.sin(t * 11) * 0.18 * k;
      set(L, mix(-0.2, -2.6 + pump, k), mix(0.1, 0.55, k), -0.35);
      set(R, mix(-0.2, -2.6 - pump, k), mix(-0.1, -0.55, k), -0.35);
      rig.neck.rotation.x = -0.3 * k;
      break;
    }
    case 'save': {
      // in goal, facing out: across it to a kicker's right is on your left
      const d = o.save ?? SET;
      const s = savePose(d, o.save ? t : -1, 0.5 - 0.5 * Math.cos(t * 7));
      const [l, r] = d.way < 0 ? [s.far, s.near] : [s.near, s.far];
      for (const [i, q] of [
        [L, l],
        [R, r],
      ] as const) {
        put(i, q.arm);
        const { rx, rz, bend } = q.leg;
        // (flat on the ground, or the toes pointed as you go)
        leg(i, rx, bend, mix(-(rx + bend), 0.5, air), 1);
        rig.hip[i].rotation.z = i === L ? rz : -rz;
      }
      rig.spine.rotation.x += s.lean;
      rig.neck.rotation.x = s.nod;
      ground = 1;
      break;
    }
    case 'soar': {
      // round the pitch like an aeroplane, banking a little each way
      const k = smooth(0, 0.3, t);
      const bank = Math.sin(t * 3.2) * 0.22;
      set(L, mix(sh[L].rotation.x, -0.12, k), mix(sh[L].rotation.z, 1.42 + bank, k), mix(el[L].rotation.x, -0.06, k));
      set(R, mix(sh[R].rotation.x, -0.12, k), mix(sh[R].rotation.z, -1.42 + bank, k), mix(el[R].rotation.x, -0.06, k));
      rig.spine.rotation.z += bank * 0.5 * k;
      rig.neck.rotation.x = -0.18 * k;
      break;
    }
    case 'rue': {
      // hands on the head, elbows out, looking at the ground
      const k = smooth(0, 0.35, t);
      set(L, mix(sh[L].rotation.x, -2.35, k), mix(sh[L].rotation.z, 0.75, k), mix(el[L].rotation.x, -2.2, k));
      set(R, mix(sh[R].rotation.x, -2.35, k), mix(sh[R].rotation.z, -0.75, k), mix(el[R].rotation.x, -2.2, k));
      rig.neck.rotation.x = 0.28 * k;
      rig.spine.rotation.x += 0.08 * k;
      break;
    }
    case 'charge':
      set(R, 0.35, -1.25, -0.5);
      set(L, -1.0, 0.5, -0.6);
      rig.spine.rotation.y += 0.65;
      break;
    case 'forehand':
    case 'backhand': {
      // a ground stroke, the whole body in it. Its time runs to the contact
      // (0.13 s: tennisGame's SWING_CONTACT): before 0 the racket's back,
      // the shoulders turned and the weight sat into the back leg; then
      // the legs drive, the hips and shoulders come round and the racket
      // through the ball, on round across the body; the head stays on it
      const fh = pose === 'forehand';
      const k = smooth(0, 0.32, t);
      const drive = smooth(0.02, 0.3, t);
      const done = smooth(0.45, 0.7, t);
      let twist: number;
      if (fh) {
        // (through the ball out in front, and on round: the racket ends up over the other shoulder)
        set(R, mix(0.35, -1.55, k), mix(-1.25, 0.95, k), mix(-0.5, -0.25 - 1.65 * smooth(0.5, 1, k), k));
        // (the forearm rolled over as it comes round: the racket laid back over the shoulder, not stood up)
        sh[R].rotation.y = FOREHAND_ROLL * smooth(0.5, 1, k);
        set(L, mix(-1.0, -0.4, k), mix(0.5, 0.9, k), -0.6);
        twist = mix(0.65, -0.6, k);
      } else {
        set(R, mix(-1.3, -1.25, k), mix(0.6, -1.4, k), mix(-0.9, -0.12, k));
        set(L, mix(-1.2, -0.45, k), mix(0.2, 0.75, k), mix(-0.9, -0.5, k));
        twist = mix(-0.8, 0.55, k);
      }
      rig.spine.rotation.y += twist;
      rig.spine.rotation.x += 0.1 + 0.1 * (1 - drive);
      rig.neck.rotation.y -= 0.6 * twist;
      // (stood for it, or all but: on the run the legs are the run's)
      const stood = (1 - smooth(2.5, 5.5, o.speed ?? 0)) * (1 - done) * (1 - air);
      if (stood > 0) {
        const backLeg = fh ? R : L;
        const frontLeg = fh ? L : R;
        leg(backLeg, mix(-0.55, 0.18, drive), mix(1.0, 0.3, drive), mix(-0.4, 0.5, drive), stood);
        leg(frontLeg, mix(-0.35, -0.52, drive), mix(0.55, 0.62, drive), mix(-0.2, -0.1, drive), stood);
        rig.hip[L].rotation.z += 0.12 * stood;
        rig.hip[R].rotation.z -= 0.12 * stood;
        ground = Math.max(ground, stood);
      }
      break;
    }
    case 'toss': {
      // the ball put up off the left hand, the racket cocked behind the
      // head, the knees bending under it and the shoulders turned: the
      // trophy, looking up at it
      const c = smooth(0.08, 0.42, t);
      set(L, mix(-0.8, -2.9, smooth(0, 0.3, t)), 0.15, -0.1);
      set(R, mix(-1.2, -2.3, c), -0.5, mix(-0.8, -1.7, c));
      rig.neck.rotation.x = -0.45;
      rig.spine.rotation.x -= 0.12 * c;
      rig.spine.rotation.y += 0.45 * c;
      leg(L, -0.5, 0.9, -0.3, c * (1 - air));
      leg(R, -0.42, 0.85, -0.32, c * (1 - air));
      ground = Math.max(ground, c * (1 - air));
      break;
    }
    case 'serve': {
      // the serve's swing (and a smash's). Its time runs to the contact at
      // 0: before it (tennisGame's SERVE_WIND) the racket's dropped behind
      // the back and thrown up as the legs drive; at 0 it's at full reach
      // overhead, up on the toes; then on through, down across the body,
      // landing on the front foot
      const up = smooth(-0.11, 0, t);
      const down = smooth(0.02, 0.32, t);
      const land = down * (1 - smooth(0.42, 0.62, t));
      set(R, mix(mix(-2.0, -3.05, up), -0.5, down), mix(mix(-0.6, -0.12, up), 0.45, down), mix(mix(-2.3, -0.08, up), -0.35, down));
      const tuck = smooth(-0.08, 0.1, t);
      set(L, mix(-2.6, -0.5, tuck), 0.25, mix(-0.2, -1.3, tuck));
      rig.spine.rotation.x += mix(-0.15, 0.1, up) + 0.3 * down;
      rig.spine.rotation.y += mix(0.45, -0.1, up) - 0.35 * down;
      rig.neck.rotation.x = -0.45 * (1 - down);
      const c = (1 - up) * (1 - air);
      leg(L, -0.5, 0.9, -0.3, c);
      leg(R, -0.42, 0.85, -0.32, c);
      // (up onto the toes through it; then down on the front foot, the back leg kicked up behind)
      leg(L, -0.45, 0.6, -0.1, land * (1 - air));
      leg(R, 0.4, 0.55, 0.45, land * (1 - air));
      rig.body.position.y += 0.1 * up * (1 - down) * (1 - air);
      ground = Math.max(ground, Math.max(c, land * (1 - air)));
      break;
    }
    case 'ready':
      readyFrame(t, st.lawn);
      lawn(st.lawn, 1 - (o.run ?? 0.7 * st.move));
      break;
    case 'bump':
    case 'set':
    case 'block':
    case 'spike':
    case 'slap':
    case 'dive':
    case 'pump':
    case 'clap':
    case 'slump':
      lawnFrame(pose as LawnMove, t, st.lawn);
      lawn(st.lawn);
      break;
  }

  // the fade from the last pose (over a time to suit how far it has to go)
  grab(rig, st.now, ground);
  if (st.fading) {
    if (!st.dur) {
      let turn = 0;
      for (let j = 0; j < JOINTS - 1; j++) turn = Math.max(turn, Math.abs(st.now[j] - st.from[j]));
      st.dur = fadeFor(turn);
    }
    const k = smooth(0, st.dur, t - st.t0);
    if (k >= 1) st.fading = false;
    else {
      for (let j = 0; j < JOINTS; j++) st.now[j] = mix(st.from[j], st.now[j], k);
      place(rig, st.now);
    }
  }
  st.last.set(st.now);
  // a crouch lowers the body as far as the legs now reach less far than the
  // run's did, so the feet stay on the ground
  const g = st.now[JOINTS - 1] * (1 - st.air);
  let drop = 0;
  if (g > 0) {
    const L0 = st.legs;
    drop = g * (standing(L0[0], L0[1], L0[2], L0[3]) - standing(rig.hip[0].rotation.x, rig.knee[0].rotation.x, rig.hip[1].rotation.x, rig.knee[1].rotation.x));
  }
  if (st.changed) {
    const T = blendTime(pose);
    const k = smooth(0, T, t - st.t0);
    if (k >= 1) st.changed = false;
    else drop += (st.dropFrom - drop) * (1 - k);
  }
  rig.body.position.y -= drop;
  st.drop = drop;
}

/** When in a throw (s) the arm's drawn back, lets go, and has come through */
const COCKED = 0.085;
export const THROW_RELEASE = 0.13;
const THROUGH = 0.19;
const THROWN = 0.58;

/** The throwing arm, over the top of whatever else the body is doing: up
    and back behind the head, a flick through to out in front (the ball gone
    on the way), and down again */
export function poseThrow(rig: Rig, t: number) {
  if (t > THROWN) return;
  const sh = rig.shoulder[1].rotation;
  const el = rig.elbow[1].rotation;
  // (how much of the arm is the throw's, how far back it is, how far through)
  const w = smooth(0, COCKED, t) * (1 - smooth(THROUGH, THROWN, t));
  const u = smooth(COCKED * 0.8, THROUGH, t);
  sh.x = mix(sh.x, mix(-2.95, -0.7, u), w);
  sh.z = mix(sh.z, -0.28, w);
  el.x = mix(el.x, mix(-1.85, -0.2, u), w);
  rig.spine.rotation.y += mix(0.38, -0.32, u) * w;
  rig.spine.rotation.x += mix(-0.08, 0.14, u) * w;
}

/* --- As one of the people ----------------------------------------------------- */

/** The spine's pivot over the hips, in the rig */
const SPINE = 0.085;
/** how far back the turned body's back is, at the chest */
const TURNED_BACK = -0.107;

/** Where each of the rig's joints sits on a MakeHuman figure at rest (the
    feet at 0), so a joint's matrix can carry the figure's skin from there */
export type FigureRest = {
  spine: THREE.Vector3;
  hip: [THREE.Vector3, THREE.Vector3];
  knee: [THREE.Vector3, THREE.Vector3];
  ankle: [THREE.Vector3, THREE.Vector3];
  shoulder: [THREE.Vector3, THREE.Vector3];
  elbow: [THREE.Vector3, THREE.Vector3];
  neck: THREE.Vector3;
};

/**
 * Move the rig's joints to where a figure's are, hide the turned shapes,
 * and sit what's carried against the figure's back. Returns the joints'
 * places at rest, for poseFigure.
 */
export function fitRig(rig: Rig, sk: Skeleton): FigureRest {
  const spineY = HIP_Y + SPINE;
  const pair = (f: (s: number) => THREE.Vector3) => [f(1), f(-1)] as [THREE.Vector3, THREE.Vector3];
  const rest: FigureRest = {
    spine: new THREE.Vector3(0, spineY, 0),
    hip: pair((s) => new THREE.Vector3(s * sk.hip[0], sk.hip[1], sk.hip[2])),
    knee: pair((s) => new THREE.Vector3(s * sk.hip[0], sk.hip[1] - sk.thigh, sk.hip[2])),
    ankle: pair((s) => new THREE.Vector3(s * sk.hip[0], sk.hip[1] - sk.thigh - sk.shin, sk.hip[2])),
    shoulder: pair((s) => new THREE.Vector3(s * sk.shoulder[0], sk.shoulder[1], sk.shoulder[2])),
    elbow: pair((s) => new THREE.Vector3(s * sk.shoulder[0], sk.shoulder[1] - sk.upper, sk.shoulder[2])),
    neck: new THREE.Vector3(...sk.neck),
  };
  const ankleY = sk.hip[1] - sk.thigh - sk.shin;
  for (let i = 0; i < 2; i++) {
    rig.hip[i].position.set(rest.hip[i].x, rest.hip[i].y - HIP_Y, rest.hip[i].z);
    rig.knee[i].position.set(0, -sk.thigh, 0);
    rig.ankle[i].position.set(0, -sk.shin, 0);
    rig.shoulder[i].position.set(rest.shoulder[i].x, rest.shoulder[i].y - spineY, rest.shoulder[i].z);
    rig.elbow[i].position.set(0, -sk.upper, 0);
  }
  // heel and toe of each foot
  rig.soles.forEach((m, k) => m.position.set(0, -ankleY, k % 2 ? 0.16 : -0.07));
  rig.neck.position.set(rest.neck.x, rest.neck.y - spineY, rest.neck.z);
  for (const o of rig.figure) o.visible = false;
  // (what's left is what's carried: shown now there's a body under it)
  rig.body.visible = true;
  // (from where each was made, so a change of clothes can fit them again)
  const dz = sk.back - TURNED_BACK - 0.004;
  // and as far down as these shoulders are below the turned body's
  const dy = sk.shoulder[1] - (spineY + 0.37);
  for (const o of rig.carried) {
    o.userData.madeZ ??= o.position.z;
    o.userData.madeY ??= o.position.y;
    o.position.z = (o.userData.madeZ as number) + dz;
    o.position.y = (o.userData.madeY as number) + dy;
  }
  return rest;
}

/** Pose the figure in `row` of a crowd from the rig as it stands (once
    rig.root's matrices are up to date) */
export function poseFigure(rig: Rig, rest: FigureRest, human: HumanCrowd, row: number) {
  const put = (k: number, o: THREE.Object3D, p: THREE.Vector3) => human.joint(row, k, o.matrixWorld, p.x, p.y, p.z);
  put(Joint.Body, rig.spine, rest.spine);
  put(Joint.Head, rig.neck, rest.neck);
  for (let i = 0; i < 2; i++) {
    put(Joint.ThighL + i, rig.hip[i], rest.hip[i]);
    put(Joint.ShinL + i, rig.knee[i], rest.knee[i]);
    put(Joint.FootL + i, rig.ankle[i], rest.ankle[i]);
    put(Joint.UpperL + i, rig.shoulder[i], rest.shoulder[i]);
    put(Joint.ForeL + i, rig.elbow[i], rest.elbow[i]);
    // the hands go with the forearms
    put(Joint.HandL + i, rig.elbow[i], rest.elbow[i]);
  }
}
