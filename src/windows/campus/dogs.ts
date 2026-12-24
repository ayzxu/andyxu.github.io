/* dogs — the dogs people are out walking in a city: a few sorts, each on a
   lead a step ahead of whoever's it is, off to one side and stopping to
   look about. They're steered here (stepDogs) and drawn by DogPack: a
   handful of shapes, each put down as many times as it's wanted. */

import * as THREE from 'three';
import { Parts } from './bayParts';
import { cityWalks, underfoot } from './cityWalks';
import type { Person } from './crowdSim';

type P3 = readonly [number, number, number];

export type Dog = {
  kind: number;
  coat: number;
  size: number;
  seed: number;
  /** the side of them it keeps to */
  side: 1 | -1;
  x: number; y: number; z: number;
  yaw: number;
  /** nose up or down the hill (rad) */
  pitch: number;
  /** how fast it's going, and where it is in its stride */
  pace: number;
  phase: number;
  /** the hand its lead's in, where it was last drawn (from the crowd's own origin), and whether that's this frame */
  hand: THREE.Vector3;
  held: boolean;
};

type Sort = { /** to the shoulder (m) */ leg: number; /** where the legs are: out to a side, and to the front and back */ wide: number; front: number; back: number; thick: number; tail: P3; long: number; neck: P3; coats: string[]; tails: boolean; build: () => Parts };

/** rounds along a line: how far along, how high its middle, half its width and its height */
const loft = (p: Parts, rows: [number, number, number, number][]) =>
  p.skin(rows.map(([z, y, w, h]) => Array.from({ length: 11 }, (_, i): P3 => {
    const a = (i / 10) * Math.PI * 2;
    return [Math.cos(a) * w, y + Math.sin(a) * h, z];
  })));
const NOSE = '#17130f';
const COLLAR = '#e2452f';

export const SORTS: Sort[] = [
  {
    // a retriever: long in the leg, its ears hanging
    leg: 0.33, wide: 0.085, front: 0.2, back: -0.24, thick: 0.032, tail: [0, 0.45, -0.33], long: 0.34, neck: [0, 0.58, 0.3], coats: ['#e3bd84', '#3a332e', '#7a4d2c', '#f0dcb8'], tails: true,
    build() {
      const p = new Parts().in('#ffffff');
      loft(p, [[-0.35, 0.42, 0.015, 0.02], [-0.33, 0.42, 0.075, 0.085], [-0.24, 0.42, 0.105, 0.115], [-0.05, 0.42, 0.1, 0.105], [0.12, 0.405, 0.115, 0.135], [0.23, 0.42, 0.105, 0.13], [0.3, 0.46, 0.07, 0.09], [0.32, 0.47, 0.012, 0.012]]);
      p.bar([0, 0.45, 0.22], [0, 0.63, 0.34], 0.083, 0.065, 9).ball(0, 0.665, 0.37, 0.073, 0.07, 0.085, 10, 7).bar([0, 0.65, 0.41], [0, 0.635, 0.52], 0.047, 0.036, 8).ball(0, 0.635, 0.52, 0.037, 0.036, 0.022, 8, 5);
      p.in('#cfc6bb').ball(0.074, 0.645, 0.345, 0.018, 0.062, 0.042, 7, 6).ball(-0.074, 0.645, 0.345, 0.018, 0.062, 0.042, 7, 6);
      p.in(NOSE).ball(0, 0.652, 0.54, 0.016, 0.013, 0.012, 6, 4).ball(0.04, 0.688, 0.435, 0.011, 0.011, 0.011, 6, 4).ball(-0.04, 0.688, 0.435, 0.011, 0.011, 0.011, 6, 4);
      return p.in(COLLAR).bar([0, 0.535, 0.277], [0, 0.557, 0.292], 0.081, 0.079, 10);
    },
  },
  {
    // a shiba or thereabouts: pricked ears, and its tail curled up over its back
    leg: 0.24, wide: 0.075, front: 0.15, back: -0.18, thick: 0.028, tail: [0, 0, 0], long: 0, neck: [0, 0.44, 0.23], coats: ['#cd8a48', '#4b4a4a', '#e9dcc6', '#a86a38'], tails: false,
    build() {
      const p = new Parts().in('#ffffff');
      loft(p, [[-0.27, 0.32, 0.015, 0.02], [-0.25, 0.32, 0.07, 0.075], [-0.16, 0.32, 0.095, 0.1], [0, 0.315, 0.095, 0.1], [0.12, 0.32, 0.1, 0.115], [0.2, 0.345, 0.075, 0.09], [0.22, 0.35, 0.012, 0.012]]);
      p.bar([0, 0.35, 0.14], [0, 0.49, 0.25], 0.082, 0.066, 9).ball(0, 0.515, 0.265, 0.076, 0.068, 0.075, 10, 7).bar([0, 0.5, 0.31], [0, 0.488, 0.39], 0.04, 0.026, 8);
      for (const s of [1, -1]) p.bar([s * 0.045, 0.56, 0.255], [s * 0.056, 0.64, 0.262], 0.03, 0.003, 5);
      const tail: P3[] = [[0, 0.37, -0.25], [0, 0.45, -0.29], [0.01, 0.51, -0.24], [0.02, 0.5, -0.17], [0.03, 0.45, -0.15]];
      p.in('#fff6e8');
      tail.slice(1).forEach((b, i) => p.bar(tail[i], b, 0.036 - i * 0.003, 0.034 - i * 0.004, 7).ball(b[0], b[1], b[2], 0.033 - i * 0.004, 0.033 - i * 0.004, 0.033 - i * 0.004, 7, 5));
      p.in(NOSE).ball(0, 0.496, 0.394, 0.016, 0.013, 0.012, 6, 4).ball(0.035, 0.532, 0.328, 0.01, 0.01, 0.01, 6, 4).ball(-0.035, 0.532, 0.328, 0.01, 0.01, 0.01, 6, 4);
      return p.in(COLLAR).bar([0, 0.412, 0.19], [0, 0.432, 0.206], 0.082, 0.08, 10);
    },
  },
  {
    // something small with a lot of curls
    leg: 0.17, wide: 0.06, front: 0.11, back: -0.12, thick: 0.03, tail: [0, 0, 0], long: 0, neck: [0, 0.35, 0.16], coats: ['#f2ece0', '#c08d5c', '#4d443d', '#d8c4a6'], tails: false,
    build() {
      const p = new Parts().in('#ffffff');
      p.ball(0, 0.245, 0, 0.095, 0.09, 0.17, 10, 7).ball(0, 0.265, 0.09, 0.09, 0.095, 0.09, 9, 6).ball(0, 0.26, -0.1, 0.088, 0.088, 0.085, 9, 6);
      p.bar([0, 0.29, 0.11], [0, 0.38, 0.17], 0.058, 0.055, 8).ball(0, 0.415, 0.18, 0.07, 0.068, 0.068, 9, 7).ball(0, 0.465, 0.17, 0.055, 0.045, 0.053, 8, 6).ball(0, 0.395, 0.245, 0.04, 0.034, 0.045, 8, 6);
      for (const s of [1, -1]) p.ball(s * 0.075, 0.39, 0.165, 0.026, 0.058, 0.036, 7, 6);
      p.bar([0, 0.3, -0.17], [0, 0.38, -0.22], 0.02, 0.015, 6).ball(0, 0.395, -0.225, 0.034, 0.036, 0.034, 7, 5);
      p.in(NOSE).ball(0, 0.405, 0.289, 0.013, 0.011, 0.01, 6, 4).ball(0.03, 0.427, 0.24, 0.01, 0.01, 0.01, 6, 4).ball(-0.03, 0.427, 0.24, 0.01, 0.01, 0.01, 6, 4);
      return p.in(COLLAR).bar([0, 0.322, 0.131], [0, 0.337, 0.141], 0.063, 0.063, 9);
    },
  },
];

/** A leg, from up inside the body down to the paw: a metre of it from the hip, and as thick as one too */
function leg(): Parts {
  // how far up, half as wide and half as long, and how far forward
  const rows: [number, number, number, number][] = [[0.34, 0.5, 0.6, 0], [0.26, 1.15, 1.5, 0], [0.05, 1.5, 2.0, 0.05], [-0.18, 1.3, 1.65, 0], [-0.42, 0.98, 1.1, -0.18], [-0.62, 0.82, 0.86, -0.2], [-0.84, 0.82, 0.84, 0.02], [-0.9, 1.0, 1.3, 0.35], [-0.97, 1.05, 1.45, 0.5], [-1, 0.9, 1.25, 0.5]];
  const ring = ([y, w, l, z]: (typeof rows)[number]) => Array.from({ length: 10 }, (_, i): P3 => {
    const a = (i / 9) * Math.PI * 2;
    return [Math.cos(a) * w, y, z + Math.sin(a) * l];
  });
  const p = new Parts().in('#ffffff').skin(rows.map(ring));
  // (closed at the top, up inside; and underfoot)
  const [top, sole] = [ring(rows[0]), ring(rows[rows.length - 1])];
  for (let i = 0; i < 9; i++) p.tri([0, rows[0][0], 0], top[i + 1], top[i]).tri([0, -1, 0.5], sole[i], sole[i + 1]);
  return p;
}

export function newDog(): Dog {
  const kind = Math.floor(Math.random() * SORTS.length);
  return { kind, coat: Math.floor(Math.random() * SORTS[kind].coats.length), size: 0.92 + Math.random() * 0.2, seed: Math.random() * 50, side: Math.random() < 0.5 ? 1 : -1, x: NaN, y: 0, z: 0, yaw: 0, pitch: 0, pace: 0, phase: 0, hand: new THREE.Vector3(), held: false };
}

/** Its lead's in the palm of the hand that's just been drawn at `wrist` */
export function holdLead(d: Dog, wrist: THREE.Matrix4) {
  d.hand.set(0, -0.08, 0.02).applyMatrix4(wrist);
  d.held = true;
}

/** Where a dog would be, if whoever has it had been going along for a while */
function heel(w: Person, d: Dog, t: number, ahead: number): [number, number] {
  const f = ahead + 0.25 * Math.sin(t * 0.31 + d.seed);
  const s = d.side * 0.36 + 0.16 * Math.sin(t * 0.23 + d.seed * 2);
  const [sin, cos] = [Math.sin(w.yaw), Math.cos(w.yaw)];
  return [w.x + sin * f - cos * s, w.z + cos * f + sin * s];
}
/** How far from them it's let get (m) */
const LEAD = 1.7;

/** Every dog along with whoever has it. (`t`: the world's clock) */
export function stepDogs(people: readonly Person[], dt: number, t: number) {
  if (!(dt > 0)) return;
  for (const w of people) {
    const d = w.dog;
    if (!d) continue;
    const route = cityWalks.routes[w.route];
    // (just out with them, or they've been brought here from somewhere else)
    if (!(Math.hypot(d.x - w.x, d.z - w.z) < 6)) {
      [d.x, d.z] = heel(w, d, t, 0.95);
      d.y = underfoot(d.x, d.z, w.y, route);
      d.yaw = w.yaw;
      d.pace = 0;
    }
    let [mx, mz] = [0, 0];
    // off along the pavement with them; stood still while they are, unless they've stepped away
    const going = w.pace > 0.25 && !w.fall && !w.limp;
    const off = Math.hypot(d.x - w.x, d.z - w.z);
    if (going || off > LEAD) {
      // (it follows a place that's moving, and so is always a little behind it)
      const [tx, tz] = heel(w, d, t, 0.95 + w.pace * 0.4);
      const k = Math.min(1, dt * 2.5);
      [mx, mz] = [(tx - d.x) * k, (tz - d.z) * k];
      const top = 5.5 * dt;
      const go = Math.hypot(mx, mz);
      if (go > top) [mx, mz] = [(mx * top) / go, (mz * top) / go];
    }
    d.x += mx;
    d.z += mz;
    const pace = Math.hypot(mx, mz) / dt;
    d.pace += (pace - d.pace) * Math.min(1, dt * 8);
    if (pace > 0.2) {
      const turn = Math.atan2(mx, mz) - d.yaw;
      d.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 7);
    }
    d.phase += (d.pace / (SORTS[d.kind].leg * d.size)) * 1.5 * dt;
    if (w.far > 130) {
      d.y = w.y;
      continue;
    }
    // stood on the hill as it is there, front feet and back
    const reach = SORTS[d.kind].front * d.size;
    const [ox, oz] = [Math.sin(d.yaw) * reach, Math.cos(d.yaw) * reach];
    const front = underfoot(d.x + ox, d.z + oz, d.y || w.y, route);
    const back = underfoot(d.x - ox, d.z - oz, d.y || w.y, route);
    const k = Math.min(1, dt * 12);
    d.y += ((front + back) / 2 - d.y) * k;
    d.pitch += (Math.max(-0.5, Math.min(0.5, Math.atan2(front - back, reach * 2))) - d.pitch) * k;
  }
}

/** At most this many are drawn, and no further off than this (m) */
const MOST = 14;
const SEEN = 130;
/** A lead hangs in this many straight bits */
const CUTS = 7;

export class DogPack {
  readonly group = new THREE.Group();
  private readonly bodies: THREE.InstancedMesh[];
  private readonly legs: THREE.InstancedMesh;
  private readonly tails: THREE.InstancedMesh;
  private readonly leads: THREE.LineSegments;
  private readonly string = new THREE.LineBasicMaterial({ color: '#3b2a24' });
  private readonly at = new Float32Array(MOST * CUTS * 6);
  private readonly coats = SORTS.map((s) => s.coats.map((c) => new THREE.Color(c)));

  constructor(material: THREE.Material) {
    const make = (p: Parts, n: number) => {
      const m = new THREE.InstancedMesh(p.geometry(), material, n);
      m.setColorAt(0, new THREE.Color());
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.count = 0;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.bodies = SORTS.map((s) => make(s.build(), MOST));
    // (a metre long, from the hip down: as long and as thick as each dog's are)
    this.legs = make(leg(), MOST * 4);
    this.tails = make(new Parts().in('#ffffff').bar([0, 0, 0], [0, -0.05, -0.14], 0.03, 0.036, 7).bar([0, -0.05, -0.14], [0, 0.0, -0.31], 0.036, 0.012, 7), MOST);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    this.leads = new THREE.LineSegments(g, this.string);
    this.leads.frustumCulled = false;
    this.group.add(this.leads);
  }

  /** Put down afresh: everyone's dog that can be seen from (x, z), about an `origin` near there */
  draw(people: readonly Person[], x: number, z: number, t: number, origin: { x: number; z: number }) {
    const n = SORTS.map(() => 0);
    let [legs, tails, bits, all] = [0, 0, 0, 0];
    const put = (m: THREE.InstancedMesh, i: number, coat: THREE.Color) => {
      m.setMatrixAt(i, part);
      m.setColorAt(i, coat);
    };
    for (const w of people) {
      const d = w.dog;
      if (!d || all >= MOST || !(Math.hypot(d.x - x, d.z - z) < SEEN)) continue;
      all++;
      const sort = SORTS[d.kind];
      const coat = this.coats[d.kind][d.coat];
      const go = Math.min(1, d.pace / 0.7);
      const trot = Math.sin(d.phase * 2) * 0.012 * go;
      root.compose(v.set(d.x - origin.x, d.y + trot, d.z - origin.z), q.setFromEuler(e.set(-d.pitch, d.yaw, 0, 'YXZ')), s.setScalar(d.size));
      part.copy(root);
      put(this.bodies[d.kind], n[d.kind]++, coat);
      // (a trot: each front foot along with the back one across from it)
      for (let i = 0; i < 4; i++) {
        const [side, front] = [i % 2 ? 1 : -1, i < 2];
        const swing = Math.sin(d.phase + ((i % 2 === 1) === front ? 0 : Math.PI)) * 0.52 * go;
        local.compose(v.set(side * sort.wide, sort.leg, front ? sort.front : sort.back), q.setFromEuler(e.set(swing, 0, 0)), s.set(sort.thick, sort.leg, sort.thick));
        part.multiplyMatrices(root, local);
        put(this.legs, legs++, coat);
      }
      if (sort.tails) {
        const wag = Math.sin(t * (go > 0.4 ? 9 : 5) + d.seed) * 0.42;
        local.compose(v.set(...sort.tail), q.setFromEuler(e.set(0.5, wag, 0, 'YXZ')), s.setScalar(1));
        part.multiplyMatrices(root, local);
        put(this.tails, tails++, coat);
      }
      if (w.fall || w.limp || w.hop > 0.3) continue;
      // the lead, from their hand to its collar: slack, and tauter the further off it is
      const [sin, cos] = [Math.sin(w.yaw + w.spin), Math.cos(w.yaw + w.spin)];
      const k = w.look.size;
      // (whoever's out of view hasn't been drawn, and it's about there)
      const hand = d.held ? v.copy(d.hand) : v.set(w.x + (sin * 0.34 - cos * 0.2) * k - origin.x, w.y + 1.02 * k, w.z + (cos * 0.34 + sin * 0.2) * k - origin.z);
      d.held = false;
      const collar = s.set(...sort.neck).applyMatrix4(root);
      const slack = 0.02 + 0.3 * Math.max(0, 1 - hand.distanceTo(collar) / LEAD);
      for (let i = 0; i < CUTS; i++)
        for (const at of [i / CUTS, (i + 1) / CUTS]) {
          this.at[bits++] = hand.x + (collar.x - hand.x) * at;
          this.at[bits++] = hand.y + (collar.y - hand.y) * at - slack * 4 * at * (1 - at);
          this.at[bits++] = hand.z + (collar.z - hand.z) * at;
        }
    }
    const done = (m: THREE.InstancedMesh, count: number) => {
      m.count = count;
      m.visible = count > 0;
      if (!count) return;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    };
    this.bodies.forEach((m, i) => done(m, n[i]));
    done(this.legs, legs);
    done(this.tails, tails);
    this.leads.visible = bits > 0;
    this.leads.geometry.setDrawRange(0, bits / 3);
    this.leads.geometry.getAttribute('position').needsUpdate = bits > 0;
  }

  dispose() {
    for (const m of [...this.bodies, this.legs, this.tails]) {
      m.geometry.dispose();
      m.dispose();
    }
    this.leads.geometry.dispose();
    this.string.dispose();
  }
}
const root = new THREE.Matrix4();
const local = new THREE.Matrix4();
const part = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s = new THREE.Vector3();
