/* ghostRide — somebody else's ride, as a ghost's: any body from the garage
   on any wheels, or a car they've taken off the road, see-through and lit
   in their colour, with what moves on it moving (pose.ts, RidePose): the
   bars and the front wheels, the wheels rolling, a skateboard flipping
   under their feet, a sports car on its springs with its doors open as
   they get in.

   It's built from the same models as yours (vehicle.ts, sportsCarRig.ts,
   bayProps.ts), each run together into a piece for each part that moves:
   dozens of bits to draw for one of yours, half a dozen for one of these. */

import * as THREE from 'three';
import { drivenCars } from './bayProps';
import { ghostOf } from './ghosts';
import { CAR, RIDE, type RidePose } from './pose';
import { buildSportsCar, OPEN } from './sportsCarRig';
import { CAR_TYPES, SPORTS, sportsBody } from './trafficSim';
import { buildVehicle, type Paint, type VehicleRig, type Wheels } from './vehicle';
import { BODIES } from './yourself';
import type { CarBody } from './sportsCars';

/* --- How it's drawn ---------------------------------------------------------------------- */

const veil = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, side: THREE.DoubleSide });
const looks = new Map<string, THREE.MeshStandardMaterial>();
/** See-through, lit from inside, a little of its own paint left in it */
function glowing(look: number): THREE.MeshStandardMaterial {
  const { glow } = ghostOf(look);
  let m = looks.get(glow);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const colour = { value: new THREE.Color(glow) };
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGlow = colour;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uGlow;').replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        float edgeOn = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float rim = edgeOn * edgeOn;
        float shade = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        outgoingLight = outgoingLight * 0.6 + uGlow * (0.24 + 0.62 * shade) + uGlow * rim * 1.1;
        diffuseColor.a = mix(0.72, 1.0, rim);
        #include <opaque_fragment>`,
      );
    };
    m.customProgramCacheKey = () => 'campus-ghost-ride';
    looks.set(glow, m);
  }
  return m;
}

/* --- Run together -------------------------------------------------------------------------- */

type Part = 'steer' | 'wheel' | 'deck' | 'chassis' | 'doorL' | 'doorR' | 'steeringWheel' | 'rear' | 'exhaust';
const M = new THREE.Matrix4();
const N = new THREE.Matrix3();
const WHITE = new THREE.Color(1, 1, 1);

/** Geometries to be run together, each where it goes */
class Pile {
  private readonly bits: { g: THREE.BufferGeometry; m: THREE.Material; at: THREE.Matrix4 }[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4) {
    this.bits.push({ g, m, at: at.clone() });
  }
  done(): THREE.BufferGeometry {
    let corners = 0;
    let ends = 0;
    for (const { g } of this.bits) {
      const n = g.getAttribute('position').count;
      corners += n;
      ends += g.index ? g.index.count : n;
    }
    const pos = new Float32Array(corners * 3);
    const nor = new Float32Array(corners * 3);
    const col = new Float32Array(corners * 3);
    const idx = new Uint32Array(ends);
    let v = 0;
    let e = 0;
    for (const { g, m, at } of this.bits) {
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      const t = at.elements;
      const q = N.getNormalMatrix(at).elements;
      const base = (m as THREE.MeshStandardMaterial).color ?? WHITE;
      const glow = (m as THREE.MeshStandardMaterial).emissive;
      const lit = glow && glow.r + glow.g + glow.b > 0.05 ? glow : null;
      const c = m.vertexColors ? g.getAttribute('color') : null;
      const fin = g.getAttribute('finish');
      for (let i = 0, o = v * 3; i < p.count; i++, o += 3) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        pos[o] = t[0] * x + t[4] * y + t[8] * z + t[12];
        pos[o + 1] = t[1] * x + t[5] * y + t[9] * z + t[13];
        pos[o + 2] = t[2] * x + t[6] * y + t[10] * z + t[14];
        const nx = n ? n.getX(i) : 0;
        const ny = n ? n.getY(i) : 1;
        const nz = n ? n.getZ(i) : 0;
        const a = q[0] * nx + q[3] * ny + q[6] * nz;
        const b = q[1] * nx + q[4] * ny + q[7] * nz;
        const d = q[2] * nx + q[5] * ny + q[8] * nz;
        const l = Math.sqrt(a * a + b * b + d * d) || 1;
        nor[o] = a / l;
        nor[o + 1] = b / l;
        nor[o + 2] = d / l;
        if (lit) {
          col[o] = lit.r;
          col[o + 1] = lit.g;
          col[o + 2] = lit.b;
          continue;
        }
        // (a sports car's paint is only on what takes it: carKit.ts)
        const k = fin ? fin.getX(i) : 1;
        col[o] = (c ? c.getX(i) : 1) * (1 + (base.r - 1) * k);
        col[o + 1] = (c ? c.getY(i) : 1) * (1 + (base.g - 1) * k);
        col[o + 2] = (c ? c.getZ(i) : 1) * (1 + (base.b - 1) * k);
      }
      const count = g.index ? g.index.count : p.count;
      // (a mirrored one's inside out otherwise)
      const turned = at.determinant() < 0;
      for (let i = 0; i < count; i++) {
        const k = turned && i % 3 ? (i % 3 === 1 ? i + 1 : i - 1) : i;
        idx[e + i] = v + (g.index ? g.index.getX(k) : k);
      }
      v += p.count;
      e += count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  }
}

/** Everything that moves together as one piece, hung where it was; what doesn't is the root's */
function runTogether(root: THREE.Group, moving: [THREE.Object3D, Part, number?][], marks: [THREE.Object3D, Part][]): THREE.Group {
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.setScalar(1);
  root.updateMatrixWorld(true);
  const parts = new Map<THREE.Object3D, Part>(moving.map(([o, part]) => [o, part]));
  const piles = new Map<THREE.Object3D, Pile>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material as THREE.Material;
    // (no glass: you see in anyway)
    if (mat.transparent) return;
    let on: THREE.Object3D = o;
    while (on !== root && !parts.has(on)) on = on.parent!;
    let pile = piles.get(on);
    if (!pile) piles.set(on, (pile = new Pile()));
    pile.add(o.geometry, mat, M.copy(on.matrixWorld).invert().multiply(o.matrixWorld));
  });
  // the same frame, with only what moves in it
  const made = new Map<THREE.Object3D, THREE.Object3D>();
  const make = (o: THREE.Object3D): THREE.Object3D => {
    const has = made.get(o);
    if (has) return has;
    const g = new THREE.Group();
    made.set(o, g);
    if (o === root) return g;
    let up = o.parent!;
    while (up !== root && !parts.has(up)) up = up.parent!;
    M.copy(up.matrixWorld).invert().multiply(o.matrixWorld).decompose(g.position, g.quaternion, g.scale);
    make(up).add(g);
    return g;
  };
  const out = make(root) as THREE.Group;
  for (const [o, part, r] of [...moving, ...marks]) Object.assign(make(o).userData, { part, r });
  for (const [o, pile] of piles) {
    const g = pile.done();
    const under = new THREE.Mesh(g, veil);
    under.renderOrder = 4;
    const over = new THREE.Mesh(g, veil);
    over.renderOrder = 5;
    over.userData.glow = true;
    for (const x of [under, over]) x.userData.noAO = true;
    make(o).add(under, over);
  }
  return out;
}

function ofRig(rig: VehicleRig): THREE.Group {
  // (how big a wheel is goes with it)
  const moving: [THREE.Object3D, Part, number?][] = [...rig.steer.map((o): [THREE.Object3D, Part] => [o, 'steer']), ...rig.wheels.map((w): [THREE.Object3D, Part, number] => [w.group, 'wheel', w.r])];
  if (rig.deck) moving.push([rig.deck, 'deck']);
  if (rig.steeringWheel) moving.push([rig.steeringWheel, 'steeringWheel']);
  if (rig.car) moving.push([rig.car.chassis, 'chassis'], [rig.car.doors[0], 'doorL'], [rig.car.doors[1], 'doorR']);
  const out = runTogether(
    rig.root,
    moving,
    [...rig.rear.map((o): [THREE.Object3D, Part] => [o, 'rear']), ...rig.exhaust.map((o): [THREE.Object3D, Part] => [o, 'exhaust'])],
  );
  rig.dispose();
  return out;
}

/** An ordinary car: its body in one, on four plain wheels */
function ofCar(type: number): THREE.Group {
  const t = CAR_TYPES[type];
  const shape = drivenCars(CAR_TYPES.slice(0, SPORTS).map((c) => ({ len: c.len, wid: c.wid, high: c.clear + c.bodyH + c.cabinH })))[type];
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.position.y = t.wheelR;
  root.add(chassis);
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true });
  const body = new THREE.Mesh(shape.shape, paint);
  body.position.y = -t.wheelR;
  chassis.add(body);
  const moving: [THREE.Object3D, Part, number?][] = [[chassis, 'chassis']];
  const rubber = new THREE.MeshStandardMaterial({ color: '#2a2a2e' });
  const metal = new THREE.MeshStandardMaterial({ color: '#c8ccd2' });
  const marks: [THREE.Object3D, Part][] = [];
  const wheels: THREE.Object3D[] = [];
  for (const front of [true, false])
    for (const side of [1, -1]) {
      const hub = new THREE.Group();
      hub.position.set(side * (t.wid / 2 - 0.13), t.wheelR, shape.wheels[front ? 0 : 1]);
      root.add(hub);
      if (front) moving.push([hub, 'steer']);
      const w = new THREE.Group();
      hub.add(w);
      w.add(new THREE.Mesh(new THREE.CylinderGeometry(t.wheelR, t.wheelR, 0.24, 20).rotateZ(Math.PI / 2), rubber));
      for (let k = 0; k < 5; k++) w.add(new THREE.Mesh(new THREE.BoxGeometry(0.26, t.wheelR * 0.62, 0.05).translate(0, t.wheelR * 0.33, 0).rotateX((k / 5) * Math.PI * 2), metal));
      wheels.push(w);
      if (!front) {
        const m = new THREE.Object3D();
        m.position.set(side * (t.wid / 2 - 0.13), 0.03, shape.wheels[1]);
        root.add(m);
        marks.push([m, 'rear']);
      }
    }
  moving.push(...wheels.map((w): [THREE.Object3D, Part, number] => [w, 'wheel', t.wheelR]));
  return runTogether(root, moving, marks);
}

/** Built once each, and copied: the last few there have been */
const plans = new Map<string, THREE.Group>();
const PLANS = 12;
function planFor(kind: number, wheels: Wheels, paint: Paint): THREE.Group | null {
  const type = kind - CAR;
  const key = kind >= CAR ? `car ${type}` : `${kind} ${wheels} ${paint}`;
  let plan = plans.get(key);
  if (!plan) {
    if (kind >= CAR) {
      const sports = sportsBody(type);
      if (!CAR_TYPES[type]) return null;
      plan = sports ? ofRig(buildSportsCar(sports, 'standard', { colour: '#dfe3e8', metalness: 0.3, roughness: 0.3 })) : ofCar(type);
    } else {
      const body = BODIES[kind];
      if (!body) return null;
      plan = ofRig(buildVehicle({ body, wheels, paint }));
    }
  }
  plans.delete(key);
  plans.set(key, plan);
  if (plans.size > PLANS) plans.delete(plans.keys().next().value!);
  return plan;
}

/* --- One of them --------------------------------------------------------------------------- */

export class GhostRide {
  readonly root: THREE.Group;
  readonly rear: THREE.Object3D[] = [];
  readonly exhaust: THREE.Object3D[] = [];
  readonly kind: number;
  private readonly steer: THREE.Object3D[] = [];
  private readonly wheels: THREE.Object3D[] = [];
  private readonly parts: Partial<Record<Part, THREE.Object3D>> = {};
  private readonly car: CarBody | null;
  private rolled = 0;
  private there = 0;

  /** Null if there's no such thing */
  static make(kind: number, wheels: Wheels, paint: Paint, look: number): GhostRide | null {
    const plan = planFor(kind, wheels, paint);
    return plan && new GhostRide(plan, kind, look);
  }
  private constructor(plan: THREE.Group, kind: number, look: number) {
    this.kind = kind;
    this.root = plan.clone(true);
    const body = kind >= CAR ? sportsBody(kind - CAR) : BODIES[kind];
    this.car = body && body in OPEN ? (body as CarBody) : null;
    const m = glowing(look);
    this.root.traverse((o) => {
      if (o.userData.glow) (o as THREE.Mesh).material = m;
      const part = o.userData.part as Part | undefined;
      if (part === 'steer') this.steer.push(o);
      else if (part === 'wheel') this.wheels.push(o);
      else if (part === 'rear') this.rear.push(o);
      else if (part === 'exhaust') this.exhaust.push(o);
      else if (part) this.parts[part] = o;
    });
  }

  /** As it's said to be, `dt` on from last time */
  put(p: RidePose, dt: number) {
    const { root, parts } = this;
    // (called up from nothing as they get on: it grows out of the ground)
    this.there = Math.min(1, this.there + dt * 6);
    root.scale.setScalar(Math.max(0.01, this.there * (2 - this.there)));
    root.position.set(p.x, p.y, p.z);
    root.quaternion.fromArray(p.q);
    for (const o of this.steer) o.rotation.y = p.steer;
    if (parts.steeringWheel) parts.steeringWheel.rotation.y = p.steer * 2.6;
    this.rolled += p.speed * dt;
    for (const o of this.wheels) o.rotation.x = this.rolled / ((o.userData.r as number) || 0.3);
    if (parts.chassis) parts.chassis.rotation.set(-p.squat, 0, p.roll);
    if (this.car) {
      const [x, y, z] = OPEN[this.car];
      (['doorL', 'doorR'] as const).forEach((d, i) => {
        const k = p.doors[i] * p.doors[i] * (3 - 2 * p.doors[i]);
        parts[d]?.rotation.set(x * k, i ? -y * k : y * k, i ? -z * k : z * k);
      });
    }
    if (parts.deck && p.flags & RIDE.deck) {
      parts.deck.position.set(...p.deck);
      parts.deck.quaternion.fromArray(p.deckQ);
    }
  }
}
