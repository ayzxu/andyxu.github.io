/* bayLife — San Francisco with somebody in it. Pickleball and tennis on the
   city's real courts, anglers on its fishing piers, sailboats and ferries
   and a container ship in from the ocean, boats rocking at their berths,
   kiteboarders off Crissy Field and surfers off Ocean Beach, sea lions on
   the floats by Pier 39, tai chi in Washington Square, and the cable cars.

   Only what's near is worked out. The boats and the cars go by the clock
   (bayBoats.ts, bayCars.ts); the games are played out ball by ball
   (bayCourts.ts); and the nearest few dozen people are figures of their own
   (bayCrew.ts), handed on from whoever's just gone out of sight to whoever
   has come in. Everything's drawn round a point near the camera, so the
   numbers the card gets stay small. */

import * as THREE from 'three';
import { COURSES, crab, cruiser, cutter, dinghy, ferry, fixOf, board, kayak, ship, skiff, sloop, wing, type Fix } from './bayBoats';
import { CAR_LINES, carAt, carShapes, type CarAt, type CarKind } from './bayCars';
import { newRally, stepRally, SWING, type Rally, type Sport } from './bayCourts';
import { Puppet, STANCES, whoIs, type Stance } from './bayCrew';
import { Parts } from './bayParts';
import { SWELL_GLSL, seaAt } from './baySea';
import { HumanCrowd, loadHumans, type HumanSet } from './humans';
import { sfx } from './sfx';
import { floorAt, groundAt, type Building } from './world';
import type { Chunk, Feature, World } from './outskirts';

export type BayLife = {
  group: THREE.Group;
  /** what stands in a chunk, as it comes up and as it goes */
  arrive(chunk: Chunk): void;
  leave(key: string): void;
  update(now: { camera: THREE.Camera; time: number; dt: number; night: number; fog: boolean; /** the water moves (baySea.ts) */ swell: boolean }): void;
  dispose(): void;
};

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** A share, 0…1, from a number, the same every time */
const share = (seed: number, salt = 0) => {
  let h = Math.imul((seed | 0) ^ (salt * 0x9e3779b1), 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/* --- Things ---------------------------------------------------------------------------- */

/** What people hold, sit on and stand by */
function things() {
  const paddle = new Parts().in('#20242a').bar([0, 0.03, 0], [0, -0.12, 0], 0.017).in('#d94f30').box(0.2, 0.25, 0.013, 0, -0.245, 0).in('#1d2126').box(0.21, 0.03, 0.016, 0, -0.13, 0);
  const racket = new Parts().in('#2b2f36').bar([0, 0.04, 0], [0, -0.24, 0], 0.016).bar([0, -0.24, 0], [0.07, -0.34, 0], 0.01).bar([0, -0.24, 0], [-0.07, -0.34, 0], 0.01);
  for (let i = 0; i < 14; i++) {
    const [a, b] = [(i / 14) * TAU, ((i + 1) / 14) * TAU];
    racket.bar([Math.cos(a) * 0.125, -0.5 + Math.sin(a) * 0.165, 0], [Math.cos(b) * 0.125, -0.5 + Math.sin(b) * 0.165, 0], 0.011, 0.011, 4);
  }
  racket.in('#e7e6df');
  for (let i = -3; i <= 3; i++) racket.bar([i * 0.032, -0.355, 0], [i * 0.032, -0.645, 0], 0.0016, 0.0016, 3).bar([-0.11, -0.5 + i * 0.042, 0], [0.11, -0.5 + i * 0.042, 0], 0.0016, 0.0016, 3);
  // a rod along +z from the hand
  const rod = new Parts().in('#3a2f27').bar([0, 0, -0.32], [0, 0, 0.18], 0.017, 0.014).in('#1f3a4d').bar([0, 0, 0.18], [0, 0, 1.4], 0.009, 0.006, 5).bar([0, 0, 1.4], [0, 0, 2.7], 0.006, 0.0025, 4).in('#b9bec2').bar([-0.03, -0.055, 0.1], [0.03, -0.055, 0.1], 0.038, 0.038, 8);
  const bucket = new Parts().in('#f2f0ea').bar([0, 0, 0], [0, 0.36, 0], 0.13, 0.155, 12).in('#4a5a60').bar([0, 0.3, 0], [0, 0.365, 0], 0.135, 0.14, 12);
  const box = new Parts().in('#2f5d7c').box(0.42, 0.2, 0.22, 0, 0.1, 0).in('#c94c34').box(0.43, 0.05, 0.23, 0, 0.22, 0);
  const chair = new Parts().in('#2d6a8a').box(0.5, 0.02, 0.44, 0, 0.44, 0).box(0.5, 0.5, 0.02, 0, 0.72, -0.24).in('#b4b9bc');
  for (const s of [1, -1]) chair.bar([s * 0.25, 0, -0.22], [s * 0.25, 0.46, 0.2], 0.012).bar([s * 0.25, 0, 0.22], [s * 0.25, 0.46, -0.2], 0.012).bar([s * 0.25, 0.44, -0.24], [s * 0.25, 0.97, -0.25], 0.012).bar([s * 0.27, 0.64, -0.22], [s * 0.27, 0.64, 0.2], 0.016);
  const fish = new Parts().in('#9fb0b4').ball(0, -0.17, 0, 0.035, 0.17, 0.062, 8, 7).in('#5f7478').box(0.012, 0.1, 0.11, 0, -0.37, 0, [1, 0.3]);
  const ball = new Parts().in('#d9ea4a').ball(0, 0, 0, 0.037, 0.037, 0.037, 8, 6);
  const float = new Parts().in('#e33b26').ball(0, 0.03, 0, 0.045, 0.05, 0.045, 7, 5).in('#f4f3ee').ball(0, -0.01, 0, 0.044, 0.045, 0.044, 7, 5);
  const blade = new Parts().in('#2a2d31').bar([-1.05, 0, 0], [1.05, 0, 0], 0.016).in('#f0b429').box(0.4, 0.16, 0.02, 1.2, 0, 0).box(0.4, 0.16, 0.02, -1.2, 0, 0);
  // a kite on a string, and its tail
  const kite = new Parts();
  kite.in('#e8412f').tri([0, 0.9, 0], [-0.75, 0, 0], [0, 0, 0.05]).tri([0, 0, 0.05], [0.75, 0, 0], [0, 0.9, 0]).in('#f4c430').tri([-0.75, 0, 0], [0, -1.1, 0], [0, 0, 0.05]).tri([0, 0, 0.05], [0, -1.1, 0], [0.75, 0, 0]);
  kite.in('#e8412f').tri([0, 0.9, -0.01], [0, 0, 0.04], [-0.75, 0, -0.01]).tri([0, 0, 0.04], [0, 0.9, -0.01], [0.75, 0, -0.01]).in('#f4c430').tri([-0.75, 0, -0.01], [0, 0, 0.04], [0, -1.1, -0.01]).tri([0, 0, 0.04], [0.75, 0, -0.01], [0, -1.1, -0.01]);
  kite.in('#3a78c2');
  for (let i = 0; i < 9; i++) kite.box(0.17, 0.11, 0.02, 0.14 * Math.sin(i * 1.3), -1.35 - i * 0.36, 0.05 * i);
  return { paddle, racket, rod, bucket, box, chair, fish, ball, float, blade, kite };
}

/** A sea lion on its belly, from its hind flippers to its shoulders; and its neck and head apart, so it can lift them */
function seaLion() {
  /** rounds along a line: how far along, how high its middle is, half its width and its height */
  const loft = (p: Parts, rows: [number, number, number, number][]) =>
    p.skin(rows.map(([z, y, w, h]) => Array.from({ length: 13 }, (_, i): [number, number, number] => {
      const a = (i / 12) * TAU;
      return [-Math.cos(a) * w, y + Math.sin(a) * h * (Math.sin(a) < 0 ? 0.75 : 1), z];
    })));
  const body = new Parts().in('#6b4b36');
  loft(body, [[-1.28, 0.1, 0.02, 0.02], [-1.2, 0.11, 0.09, 0.07], [-0.95, 0.14, 0.15, 0.12], [-0.6, 0.2, 0.25, 0.2], [-0.2, 0.26, 0.32, 0.28], [0.15, 0.29, 0.34, 0.31], [0.45, 0.3, 0.29, 0.29], [0.66, 0.3, 0.21, 0.23], [0.76, 0.3, 0.02, 0.02]]);
  body.in('#4a3527').box(0.52, 0.045, 0.2, 0.42, 0.05, 0.3, [0.85, 0.5]).box(0.52, 0.045, 0.2, -0.42, 0.05, 0.3, [0.85, 0.5]).box(0.17, 0.035, 0.36, 0.12, 0.06, -1.36, [1, 0.7]).box(0.17, 0.035, 0.36, -0.12, 0.06, -1.36, [1, 0.7]);
  // (its neck stands up along +y: the head's turned down at rest by whoever puts it there)
  const head = new Parts().in('#70503a');
  const neck: [number, number, number, number][] = [[0.0, -0.12, 0.23, 0.02], [0.02, -0.02, 0.25, 0.23], [0.12, 0.2, 0.19, 0.2], [0.21, 0.42, 0.145, 0.16], [0.27, 0.56, 0.12, 0.13]];
  head.skin(neck.map(([z, y, w, d]) => Array.from({ length: 13 }, (_, i): [number, number, number] => {
    const a = (i / 12) * TAU;
    return [Math.cos(a) * w, y - Math.sin(a) * d * 0.35, z + Math.sin(a) * d];
  })));
  head.ball(0, 0.63, 0.32, 0.125, 0.115, 0.17, 10, 7).in('#5f4331').ball(0, 0.6, 0.47, 0.068, 0.055, 0.1, 8, 6).in('#120e0c').ball(0, 0.625, 0.565, 0.026, 0.02, 0.018, 6, 4).ball(0.092, 0.665, 0.4, 0.019, 0.02, 0.019, 6, 4).ball(-0.092, 0.665, 0.4, 0.019, 0.02, 0.019, 6, 4);
  head.in('#4a3527').ball(0.125, 0.63, 0.27, 0.012, 0.03, 0.03, 5, 4).ball(-0.125, 0.63, 0.27, 0.012, 0.03, 0.03, 5, 4);
  return { lion: body, lionHead: head };
}

/** One shape in many places: put down afresh every frame */
class Lots {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private readonly geometry: THREE.BufferGeometry;
  private readonly max: number;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, max: number, shadow: boolean) {
    this.geometry = geometry;
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
  begin() {
    this.n = 0;
  }
  put(m: THREE.Matrix4, c: THREE.Color = WHITE) {
    if (this.n >= this.max) return;
    m.toArray(this.mesh.instanceMatrix.array, this.n * 16);
    c.toArray(this.mesh.instanceColor!.array, this.n * 3);
    this.n++;
  }
  end() {
    const { mesh, n } = this;
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.clearUpdateRanges();
    mesh.instanceColor!.addUpdateRange(0, n * 3);
    mesh.instanceColor!.needsUpdate = true;
  }
  dispose() {
    this.geometry.dispose();
    this.mesh.dispose();
  }
}
const WHITE = new THREE.Color('#ffffff');

/** What a boat leaves behind it: laid on the swell, going out in a V */
function wakeMaterial(uTime: { value: number }, uShift: { value: THREE.Vector3 }, uMoves: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ color: '#e6eded', roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime, uShift, uMoves });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime; uniform vec3 uShift; uniform float uMoves; varying vec2 vWake; varying float vForce;\n${SWELL_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWake = vec2(position.x * 2.0, -position.z);
        vForce = instanceColor.r;
        vec3 kAt = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz - uShift;
        transformed.y += (uMoves * swell(kAt.xz, seaOpen(kAt.x), uTime) + 0.05);`,
      )
      .replace('#include <color_vertex>', '');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vWake; varying float vForce; uniform float uTime;
        float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float kNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kHash(i), kHash(i + vec2(1.0, 0.0)), f.x), mix(kHash(i + vec2(0.0, 1.0)), kHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      )
      .replace(
        '#include <map_fragment>',
        `float kBack = vWake.y;
        float kSide = abs(vWake.x);
        float kArm = exp(-pow((kSide - 0.07 - 0.82 * kBack) / (0.035 + 0.06 * kBack), 2.0)) * (1.0 - smoothstep(0.35, 0.95, kBack));
        float kCore = exp(-pow(kSide / (0.09 + 0.1 * kBack), 2.0)) * (1.0 - smoothstep(0.1, 1.0, kBack));
        float kLace = 0.35 + 0.65 * smoothstep(0.32, 0.7, kNoise(vec2(vWake.x * 26.0, kBack * 60.0 + uTime * 0.9)) * 0.6 + kNoise(vec2(vWake.x * 60.0, kBack * 140.0)) * 0.4);
        diffuseColor.a = clamp((kArm * 0.55 + kCore * 0.8) * kLace * vForce, 0.0, 0.92) * smoothstep(0.0, 0.03, kBack);
        if (diffuseColor.a < 0.01) discard;`,
      )
      .replace('#include <color_fragment>', '');
  };
  m.customProgramCacheKey = () => 'bay-wake';
  return m;
}

/* --- Who's about -------------------------------------------------------------------------- */

type Cast = { id: number; x: number; y: number; z: number; yaw: number; pitch?: number; roll?: number; sport?: boolean; act: (p: Puppet) => void };

type CourtSpot = { x: number; z: number; ux: number; uz: number; long: number; wide: number; sport: Sport; seed: number; y: number };
type Angler = { id: number; x: number; y: number; z: number; yaw: number; sits: boolean };
type Berth = { x: number; z: number; yaw: number; kind: 'moored' | 'cruiser' | 'crab' | 'skiff'; seed: number; scale: number };
type Near = { courts: CourtSpot[]; anglers: Angler[]; berths: Berth[]; lions: { x: number; z: number; yaw: number }[]; laid: THREE.Mesh[] };

const FISHING = /municipal pier|torpedo wharf|^pier 7$|^pier 14$|fishing pier|moore road pier|black point pier/i;

/** The middle, the long way and the size of a four-cornered court */
function courtOf(f: Feature): CourtSpot | null {
  const r = f.ring;
  if (r.length < 4) return null;
  let [x, z] = [0, 0];
  for (const [a, b] of r) {
    x += a / r.length;
    z += b / r.length;
  }
  let [best, ux, uz] = [0, 1, 0];
  r.forEach(([a, b], i) => {
    const [c, d] = r[(i + 1) % r.length];
    const l = Math.hypot(c - a, d - b);
    if (l > best) [best, ux, uz] = [l, (c - a) / l, (d - b) / l];
  });
  let [lo, hi] = [Infinity, -Infinity];
  for (const [a, b] of r) {
    const v = -(a - x) * uz + (b - z) * ux;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const pickle = f.sport === 'pickleball';
  // (one court, not a whole bank of them drawn as one)
  if (pickle ? best < 11 || best > 24 : best < 20 || best > 42 || hi - lo > 21) return null;
  return { x, z, ux, uz, long: best, wide: hi - lo, sport: pickle ? 'pickleball' : 'tennis', seed: Math.round(x * 3 + z * 7) | 0, y: 0 };
}

const inside = (ring: [number, number][], x: number, z: number) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [c, d] = ring[j];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};

function edges(b: Building, fn: (x: number, z: number, ux: number, uz: number, nx: number, nz: number, len: number) => void) {
  let area = 0;
  const r = b.ring;
  r.forEach(([x, z], i) => {
    const [c, d] = r[(i + 1) % r.length];
    area += x * d - c * z;
  });
  const s = area > 0 ? 1 : -1;
  r.forEach(([x, z], i) => {
    const [c, d] = r[(i + 1) % r.length];
    const len = Math.hypot(c - x, d - z);
    if (len < 1) return;
    const [ux, uz] = [(c - x) / len, (d - z) / len];
    fn(x, z, ux, uz, s * uz, -s * ux, len);
  });
}

/** A court as it's painted, sharp enough to stand on: its picture, and how many metres that covers */
function courtPicture(sport: Sport, k: number): { map: THREE.CanvasTexture; long: number; wide: number } {
  const [long, wide] = sport === 'pickleball' ? [18.3, 9.1] : [35, 17.4];
  const per = sport === 'pickleball' ? 56 : 29;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(long * per), Math.round(wide * per)];
  const c = canvas.getContext('2d')!;
  const [out, inn, kitchen] = [
    ['#4a7a5c', '#3767a0', '#2f5688'],
    ['#8a4a3e', '#4c7f62', '#42705a'],
    ['#3d6f5a', '#6a5a94', '#5b4c82'],
  ][k];
  c.fillStyle = out;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(per, per);
  c.translate(long / 2, wide / 2);
  const box = (x: number, z: number, w: number, h: number, fill: string) => {
    c.fillStyle = fill;
    c.fillRect(x, z, w, h);
  };
  const white = '#f3f2ec';
  const line = (x0: number, z0: number, x1: number, z1: number) => box(Math.min(x0, x1) - 0.025, Math.min(z0, z1) - 0.025, Math.abs(x1 - x0) + 0.05, Math.abs(z1 - z0) + 0.05, white);
  if (sport === 'pickleball') {
    const [l, w, n] = [6.705, 3.05, 2.13];
    box(-l, -w, 2 * l, 2 * w, inn);
    box(-n, -w, 2 * n, 2 * w, kitchen);
    for (const s of [-1, 1]) {
      line(s * l, -w, s * l, w);
      line(-l, s * w, l, s * w);
      line(s * n, -w, s * n, w);
      line(s * n, 0, s * l, 0);
    }
  } else {
    const [l, w, n, v] = [11.885, 5.485, 4.115, 6.4];
    box(-l, -w, 2 * l, 2 * w, inn);
    for (const s of [-1, 1]) {
      line(s * l, -w, s * l, w);
      line(-l, s * w, l, s * w);
      line(-l, s * n, l, s * n);
      line(s * v, -n, s * v, n);
      line(s * (l - 0.1), 0, s * l, 0);
    }
    line(-v, 0, v, 0);
  }
  // scuffs, and the odd leaf
  for (let i = 0; i < 260; i++) {
    c.fillStyle = `rgba(${share(i, 1) < 0.5 ? '20,24,22' : '235,235,225'},${0.03 + 0.05 * share(i, 2)})`;
    c.beginPath();
    c.ellipse((share(i, 3) - 0.5) * long, (share(i, 4) - 0.5) * wide, 0.1 + 0.7 * share(i, 5), 0.04 + 0.12 * share(i, 6), share(i, 7) * 6, 0, TAU);
    c.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, long, wide };
}

/* --- All of it ----------------------------------------------------------------------------- */

export function makeBayLife(world: World, { detail, people }: { detail: boolean; /** how many figures at once */ people: number }): BayLife {
  const { dx, dz } = world.def;
  const level = world.sea ?? 0;
  const group = new THREE.Group();
  const uTime = { value: 0 };
  const uMoves = { value: 1 };
  const uShift = { value: new THREE.Vector3(dx, 0, dz) };
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.04, envMapIntensity: 1.3 });
  const wakes = wakeMaterial(uTime, uShift, uMoves);
  const shapes = { ...things(), ...seaLion(), sloop: sloop(), dinghy: dinghy(), moored: sloop(true), ferry: ferry(), ship: ship(), crab: crab(), skiff: skiff(), cruiser: cruiser(), kayak: kayak(), cutter: cutter(), board: board(), wing: wing() };
  type Shape = keyof typeof shapes;
  const most: Partial<Record<Shape, number>> = { moored: 420, cruiser: 160, crab: 40, skiff: 60, sloop: 60, lion: 110, lionHead: 110, bucket: 50, box: 50, ferry: 8, ship: 3, ball: 12 };
  const lots = {} as Record<Shape, Lots>;
  for (const k of Object.keys(shapes) as Shape[]) lots[k] = new Lots(shapes[k].geometry(), paint, most[k] ?? 48, detail && k !== 'ship');
  const cars = {} as Record<CarKind, Lots>;
  const carGeometry = carShapes();
  for (const k of Object.keys(carGeometry) as CarKind[]) cars[k] = new Lots(carGeometry[k], paint, 16, true);
  const plane = new THREE.PlaneGeometry(1, 1, 6, 24).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  const wake = new Lots(plane, wakes, 40, false);
  wake.mesh.receiveShadow = false;
  wake.mesh.renderOrder = 3;
  // fishing lines, kite strings, a kiteboarder's lines
  const string = new THREE.LineBasicMaterial({ color: '#dfe6e8', transparent: true, opacity: 0.55, depthWrite: false });
  const threads = new Float32Array(900 * 6);
  const threadAt = new THREE.BufferAttribute(threads, 3);
  threadAt.setUsage(THREE.DynamicDrawUsage);
  const threadGeometry = new THREE.BufferGeometry().setAttribute('position', threadAt);
  const threadLines = new THREE.LineSegments(threadGeometry, string);
  threadLines.frustumCulled = false;
  let threadN = 0;
  for (const l of [...Object.values(lots), ...Object.values(cars), wake]) group.add(l.mesh);
  group.add(threadLines);

  // the courts' own paint, over the ground's picture of it
  const floors = new Map<string, { long: number; wide: number; material: THREE.MeshStandardMaterial }>();
  const floorOf = (sport: Sport, k: number) => {
    const key = `${sport}${k}`;
    let f = floors.get(key);
    if (!f) {
      const { map, long, wide } = courtPicture(sport, k);
      floors.set(key, (f = { long, wide, material: new THREE.MeshStandardMaterial({ map, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }) }));
    }
    return f;
  };
  const still = new THREE.Group();
  const all = new THREE.Group();
  all.add(group, still);
  /** laid on the ground as the ground lies */
  const lay = (c: CourtSpot) => {
    const { long, wide, material } = floorOf(c.sport, Math.floor(share(c.seed, 9) * 3));
    const [l, w] = [Math.min(long, c.long), Math.min(wide, c.wide)];
    const g = new THREE.PlaneGeometry(l, w, 12, 7).rotateX(-Math.PI / 2);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const [u, v] = [p.getX(i), p.getZ(i)];
      const [x, z] = [c.ux * u - c.uz * v, c.uz * u + c.ux * v];
      p.setXYZ(i, x, groundAt(c.x + x, c.z + z) - c.y + 0.045, z);
      uv.setXY(i, 0.5 + u / long, 0.5 + v / wide);
    }
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.position.set(c.x, c.y, c.z);
    mesh.receiveShadow = true;
    still.add(mesh);
    return mesh;
  };

  // the people: made when the figures have come
  let human: HumanCrowd | null = null;
  let set: HumanSet | null = null;
  let gone = false;
  const rows: { id: number; model: number; seen: number }[] = Array.from({ length: people }, () => ({ id: -1, model: 0, seen: 0 }));
  const puppets: (Puppet | null)[] = rows.map(() => null);
  void loadHumans().then((s) => {
    if (!s || gone) return;
    set = s;
    human = new HumanCrowd(s, people);
    for (const m of human.meshes) for (const mesh of m) group.add(mesh);
  });

  const near = new Map<string, Near>();
  const rallies = new Map<number, { g: Rally; last: number }>();

  /* the point everything's drawn round */
  const anchor = { x: 0, z: 0 };
  const eye = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const ball = new THREE.Sphere();
  const m4 = new THREE.Matrix4();
  const tm = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e3 = new THREE.Euler(0, 0, 0, 'YXZ');
  const [p3, s3, a3, b3] = [new THREE.Vector3(), new THREE.Vector3(1, 1, 1), new THREE.Vector3(), new THREE.Vector3()];
  const tint = new THREE.Color();

  const inView = (x: number, y: number, z: number, r: number) => frustum.intersectsSphere(ball.set(p3.set(x, y, z), r));
  /** A thing's matrix, from where it is in the world */
  const place = (x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, scale = 1) => m4.compose(a3.set(x - anchor.x, y, z - anchor.z), q.setFromEuler(e3.set(pitch, yaw, roll)), s3.setScalar(scale));
  /** A thread between two places, sagging */
  const thread = (a: THREE.Vector3, b: THREE.Vector3, sag = 0, cuts = 1) => {
    for (let i = 0; i < cuts; i++) {
      if (threadN >= 900) return;
      const o = threadN++ * 6;
      for (const [k, t] of [[0, i / cuts], [3, (i + 1) / cuts]]) {
        threads[o + k] = a.x + (b.x - a.x) * t;
        threads[o + k + 1] = a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t);
        threads[o + k + 2] = a.z + (b.z - a.z) * t;
      }
    }
  };

  let cast: Cast[] = [];
  const someone = (c: Cast) => {
    if (Math.hypot(c.x - eye.x, c.z - eye.z) < 190) cast.push(c);
  };
  /** something in a hand: along the forearm, its own +y back up it */
  const inHand = (p: Puppet, hand: 0 | 1, what: Shape, turn?: THREE.Matrix4) => {
    p.root.updateMatrixWorld(true);
    m4.copy(p.hand[hand].matrixWorld);
    if (turn) m4.multiply(turn);
    lots[what].put(m4);
  };

  /* --- Courts ------------------------------------------------------------ */

  const play = (c: CourtSpot, dt: number) => {
    let r = rallies.get(c.seed);
    if (!r) {
      rallies.set(c.seed, (r = { g: newRally(c.sport, c.seed), last: 0 }));
      // (they'd been at it a while)
      const warm = 8 + 25 * share(c.seed, 3);
      for (let t = 0; t < warm; t += 1 / 30) stepRally(r.g, 1 / 30);
    }
    const { g } = r;
    r.last = uTime.value;
    const [vx, vz] = [-c.uz, c.ux];
    const at = (u: number, v: number): [number, number] => [c.x + c.ux * u + vx * v, c.z + c.uz * u + vz * v];
    for (let left = Math.min(dt, 0.1); left > 1e-4; left -= 1 / 60) {
      stepRally(g, Math.min(left, 1 / 60));
      for (const h of g.heard) {
        const [x, z] = at(h.u, h.v);
        if (Math.hypot(x - eye.x, z - eye.z) > 70) continue;
        sfx(h.kind === 'hit' ? (c.sport === 'pickleball' ? 'pickle' : 'racket') : h.kind === 'net' ? 'net' : 'tennisBounce', x, c.y + h.h, z, h.kind === 'hit' ? 0.6 + 0.6 * h.hard : 0.35 + 0.5 * h.hard);
      }
    }
    const [bx, bz] = at(g.ball.u, g.ball.v);
    // (a touch over life size: it'd be lost against the court)
    lots.ball.put(place(bx, c.y + 0.02 + g.ball.h, bz, 0, 0, 0, c.sport === 'pickleball' ? 1.35 : 1.15));
    g.players.forEach((w, i) => {
      const [x, z] = at(w.u, w.v);
      const speed = Math.hypot(w.vu, w.vv);
      const toBall = Math.atan2(bx - x, bz - z);
      const toNet = Math.atan2(-w.side * c.ux, -w.side * c.uz);
      // facing the net, mostly, and round to the ball
      let d = toBall - toNet;
      d -= Math.round(d / TAU) * TAU;
      const live = g.state === 'fly' || g.state === 'serve';
      const yaw = toNet + clamp(d, -1, 1) * (live ? 0.55 : 0.8);
      const [hx, hz] = at(w.hitU, w.hitV);
      someone({
        id: c.seed * 8 + i,
        x, y: c.y + 0.02, z, yaw,
        sport: true,
        act: (p) => {
          const serving = g.state !== 'fly' && i === g.server;
          const s = w.swing;
          const busy = s < SWING + 0.1 && s > -SWING;
          const fwd = (w.vu * -w.side) / (speed || 1);
          const glad = w.glad > 0.62 && g.state === 'over' ? (w.glad - 0.62) * 2.6 : 0;
          const ready = live && !serving ? 1 : 0;
          p.pose([[STANCES.ready, ready], [STANCES.wait, 1 - ready], [STANCES.cheer, glad]], dt, { speed, back: fwd < -0.3, quick: 9 });
          const tip = c.sport === 'pickleball' ? 0.24 : 0.5;
          if (busy) {
            // back beside them, through the ball, and on up across the body
            const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
            const [rx, rz] = [-fz, fx];
            const k = s > 0 ? -smooth(0, SWING, s) : smooth(0, SWING, -s);
            const [ahead, side, up] = k < 0 ? [k * (c.sport === 'tennis' ? 1 : 0.62), -k * 0.18, k * 0.22] : [k * 0.62, -k * 0.5, k * 0.6];
            const w1 = s > 0 ? smooth(SWING + 0.1, SWING * 0.6, s) : smooth(-SWING, -SWING * 0.55, s);
            p.reach(1, hx - anchor.x + fx * ahead + rx * side, c.y + w.hitH + up, hz - anchor.z + fz * ahead + rz * side, w1, tip);
          }
          if (serving && g.state === 'serve') {
            const [ux, uz] = at(g.ball.u, g.ball.v);
            if (g.t > 0.35) p.reach(0, ux - anchor.x, c.y + g.ball.h - 0.06, uz - anchor.z, 1, 0);
          }
          inHand(p, 1, c.sport === 'pickleball' ? 'paddle' : 'racket');
        },
      });
    });
  };

  /* --- Anglers ------------------------------------------------------------- */

  const tipAt = new THREE.Vector3();
  const handAt = new THREE.Vector3();
  const fish = (a: Angler, time: number, dt: number) => {
    if (!inView(a.x, a.y + 1, a.z, 9)) return;
    const [fx, fz] = [Math.sin(a.yaw), Math.cos(a.yaw)];
    const s1 = share(a.id, 1);
    // what's beside them
    lots.bucket.put(place(a.x - fz * 0.62 - fx * 0.15, a.y, a.z + fx * 0.62 - fz * 0.15, s1 * 6));
    if (s1 > 0.4) lots.box.put(place(a.x + fz * 0.6 - fx * 0.35, a.y, a.z - fx * 0.6 - fz * 0.35, a.yaw + s1));
    if (a.sits) lots.chair.put(place(a.x - fx * 0.05, a.y, a.z - fz * 0.05, a.yaw));
    // a cast, a long wait, sometimes a bite, and in it comes
    const round = 46 + 34 * share(a.id, 2);
    const clock = time + s1 * 900;
    const n = Math.floor(clock / round);
    const t = clock - n * round;
    const lucky = share(a.id * 31 + n, 5) < 0.4;
    const strike = round * 0.72;
    const out = 9 + 8 * share(a.id + n, 6);
    // how high the rod points
    let lift = 0.55 + 0.05 * Math.sin(time * 0.9 + s1 * 9);
    if (t < 1) lift = mix(0.7, 2.35, smooth(0, 1, t));
    else if (t < 1.35) lift = mix(2.35, 0.4, smooth(1, 1.35, t));
    else if (t < 3) lift = mix(0.4, 0.55, smooth(1.35, 3, t));
    else if (lucky && t > strike && t < strike + 6) lift = 0.95 + 0.16 * Math.sin((t - strike) * 5);
    const got = lucky && t > strike + 6;
    const wound = got || t > round - 4;
    if (got) lift = 1.15;
    // where the float is
    let away = out;
    let high = level + seaAt(a.x + fx * out, a.z + fz * out, time, dx) * uMoves.value;
    if (t < 1.15) away = -1;
    else if (t < 2.6) {
      const k = (t - 1.15) / 1.45;
      away = mix(1.6, out, k);
      high = mix(a.y + 3.4, high, k * k) + 2.2 * Math.sin(Math.PI * k);
    } else if (lucky && t > strike) away = mix(out, 2.4, smooth(strike, strike + 6, t));
    else if (t > round - 7) away = mix(out, 2.4, smooth(round - 7, round - 4, t));
    if (!wound && t > 2.6 && lucky && t > strike) high -= 0.05 * Math.abs(Math.sin(t * 7));
    const far = Math.hypot(a.x - eye.x, a.z - eye.z) > 120;
    /** the rod's end and its line, from a hand at `handAt` */
    const line = () => {
      const [cy, sy] = [Math.cos(lift), Math.sin(lift)];
      tipAt.set(handAt.x + fx * cy * 2.7, handAt.y + sy * 2.7, handAt.z + fz * cy * 2.7);
      m4.compose(handAt, q.setFromEuler(e3.set(-lift, a.yaw, 0)), s3.setScalar(1));
      lots.rod.put(m4);
      if (away < 0 || wound) {
        b3.set(tipAt.x, tipAt.y - 0.7, tipAt.z);
        thread(tipAt, b3);
        if (got && t < round - 2) lots.fish.put(m4.compose(b3, q.setFromEuler(e3.set(0.3 * Math.sin(time * 9), time * 1.4, 0.25 * Math.sin(time * 11))), s3.setScalar(0.8 + 0.7 * share(a.id + n, 8))));
      } else {
        b3.set(a.x + fx * away - anchor.x, high, a.z + fz * away - anchor.z);
        thread(tipAt, b3, t < 2.6 ? 0.1 : 0.5 + away * 0.02, 6);
        if (t < strike || !lucky) lots.float.put(m4.compose(b3, q.identity(), s3.setScalar(1)));
      }
    };
    if (far) {
      handAt.set(a.x + fx * 0.3 - anchor.x, a.y + (a.sits ? 0.85 : 1.1), a.z + fz * 0.3 - anchor.z);
      line();
    }
    someone({
      id: a.id,
      x: a.x, y: a.y, z: a.z, yaw: a.yaw,
      act: (p) => {
        const idle: Partial<Stance> = { ...STANCES.angle, look: 0.35 * Math.sin(time * 0.17 + s1 * 20), twist: t < 1.4 ? -0.35 * smooth(0, 0.8, t) * (1 - smooth(1, 1.35, t)) : 0 };
        p.pose([[idle, a.sits ? 0.35 : 1], [STANCES.sit, a.sits ? 0.65 : 0], [STANCES.show, got ? 1 : 0]], dt, { quick: 5, hips: a.sits ? 0.46 : undefined });
        // the right hand to the grip (up over the shoulder to cast), the left further up it
        const back = smooth(1.2, 2.3, lift);
        const [ux, uy] = [mix(0.34, 0.02, back), a.y + mix(a.sits ? 0.8 : 1.08, a.sits ? 1.25 : 1.6, back)];
        handAt.set(a.x + fx * ux - fz * 0.12 - anchor.x, uy, a.z + fz * ux + fx * 0.12 - anchor.z);
        p.reach(1, handAt.x, handAt.y, handAt.z, 0.95);
        const [cy, sy] = [Math.cos(lift) * 0.3, Math.sin(lift) * 0.3];
        p.reach(0, handAt.x + fx * cy, handAt.y + sy, handAt.z + fz * cy, back > 0.5 ? 0.4 : 0.9);
        if (!far) line();
      },
    });
  };

  /* --- Afloat ---------------------------------------------------------------- */

  const fix: Fix = { x: 0, z: 0, yaw: 0, speed: 0, turn: 0 };
  /** How a hull so long and wide lies on the water at a place: how high, and tipped which way */
  const ride = (x: number, z: number, yaw: number, long: number, wide: number, time: number): [number, number, number] => {
    if (!uMoves.value) return [level, 0, 0];
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const h = (a: number, b: number) => seaAt(x + fx * a + fz * b, z + fz * a - fx * b, time, dx);
    const [bow, stern, port, star] = [h(long * 0.4, 0), h(-long * 0.4, 0), h(0, wide / 2), h(0, -wide / 2)];
    return [level + (bow + stern + port + star) / 4, -Math.atan2(bow - stern, long * 0.8), Math.atan2(port - star, wide) * 0.6];
  };
  /** the wind's from a little south of west */
  const WIND = Math.atan2(1, -0.22);

  const sail = (time: number, dt: number, night: number) => {
    COURSES.forEach((c, i) => {
      fixOf(c, time, fix);
      const [x, z] = [fix.x + dx, fix.z + dz];
      const away = Math.hypot(x - eye.x, z - eye.z);
      const big = c.kind === 'ship' ? 160 : c.kind === 'ferry' ? 26 : 12;
      if (away > (big > 100 ? 14000 : big > 20 ? 9000 : detail ? 6500 : 3000)) return;
      const scale = c.scale ?? 1;
      const { yaw } = fix;
      const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
      const id = 90000 + i * 16;
      tint.set(c.tint ?? '#ffffff');
      const trail = (long: number, wide: number, force: number, back: number) => {
        if (away > 5000 || fix.speed < 0.8) return;
        m4.compose(a3.set(x - fx * back - anchor.x, level, z - fz * back - anchor.z), q.setFromEuler(e3.set(0, yaw, 0)), s3.set(wide, 1, long));
        wake.put(m4, tint.setRGB(force, force, force));
        tint.set(c.tint ?? '#ffffff');
      };
      if (c.kind === 'kite') {
        // skimming across it, leaning back on the lines, the kite downwind and up
        if (away > 2600 || !inView(x, level + 10, z, 30)) return;
        const hop = Math.max(0, Math.sin(time * 0.23 + i * 1.7) - 0.93) * 40;
        const y = level + seaAt(x, z, time, dx) * uMoves.value + 0.08 + hop;
        lots.board.put(place(x, y, z, yaw + 0.25, -0.12, 0.3, 0.62));
        const side = Math.sin(WIND - yaw) > 0 ? 1 : -1;
        const sweep = 0.35 * Math.sin(time * 0.6 + i);
        const [kx, ky, kz] = [x + Math.sin(WIND) * 15 + fx * (5 + 6 * sweep), y + 15 + 4 * sweep, z + Math.cos(WIND) * 15 + fz * (5 + 6 * sweep)];
        tint.set(['#ffffff', '#9fe0ff', '#ffd08a', '#c9ff9a', '#ffffff', '#ff9ad5'][i % 6]);
        lots.wing.put(m4.compose(a3.set(kx - anchor.x, ky, kz - anchor.z), q.setFromEuler(e3.set(-0.75, WIND, 0.5 * side)), s3.setScalar(1)), tint);
        trail(9, 3, hop > 0 ? 0 : 0.9, 0.6);
        const bar = new THREE.Vector3(x - fx * 0.1 + Math.sin(WIND) * 0.45 - anchor.x, y + 1.25, z - fz * 0.1 + Math.cos(WIND) * 0.45 - anchor.z);
        if (away < 500) {
          for (const s of [1, -1]) thread(bar, b3.set(kx - anchor.x + s * Math.cos(WIND) * 3.9, ky - 1.3, kz - anchor.z - s * Math.sin(WIND) * 3.9));
        }
        someone({
          id, x: x - fx * 0.05, y: y + 0.03, z: z - fz * 0.05, yaw: WIND + (Math.sin(yaw - WIND) > 0 ? 0.45 : -0.45), sport: true,
          act: (p) => {
            p.pose([[STANCES.harness, 1]], dt);
            p.reach(0, bar.x + Math.cos(WIND) * 0.22, bar.y, bar.z - Math.sin(WIND) * 0.22, 0.9);
            p.reach(1, bar.x - Math.cos(WIND) * 0.22, bar.y, bar.z + Math.sin(WIND) * 0.22, 0.9);
          },
        });
        return;
      }
      const long = { sloop: 10.5, dinghy: 4.2, ferry: 41, ship: 290, crab: 10.2, skiff: 5.6, kayak: 4.3, cutter: 14, moored: 10.5, cruiser: 11.5, kite: 1 }[c.kind] * scale;
      const wide = long * 0.32;
      let [y, pitch, roll] = c.kind === 'ship' ? [level, 0, 0] : ride(x, z, yaw, long, wide, time);
      if (c.kind === 'ferry') [y, pitch, roll] = [mix(level, y, 0.5), pitch * 0.4 - 0.012 * (fix.speed / 13), roll * 0.3];
      const shape: Shape = c.kind;
      let flip = 1;
      if (c.kind === 'sloop' || c.kind === 'dinghy') {
        // over to leeward, more the closer she's sailing; and the sails out on that side
        const off = Math.sin(WIND - yaw);
        flip = off > 0 ? 1 : -1;
        const close = 0.5 + 0.5 * Math.cos(WIND + Math.PI - yaw);
        const heel = (0.06 + 0.24 * close) * (0.85 + 0.3 * Math.sin(time * 0.31 + i * 2.1));
        roll += -flip * heel * Math.min(1, Math.abs(off) * 2.2);
      }
      if (c.kind === 'skiff') pitch -= 0.06;
      if (inView(x, level + big * 0.4, z, big * 1.2 * scale)) {
        m4.compose(a3.set(x - anchor.x, y, z - anchor.z), q.setFromEuler(e3.set(pitch, yaw, roll)), s3.setScalar(scale));
        // (the shape has its sails out to +x: the other tack's its mirror, which only the sails show)
        if (flip < 0) m4.multiply(tm.makeRotationY(0));
        lots[flip < 0 && c.kind === 'sloop' ? 'sloop' : shape].put(flip < 0 ? m4.multiply(MIRROR) : m4, tint);
        if (c.kind === 'ferry') trail(150 * scale, 34 * scale, Math.min(1, fix.speed / 9), 14 * scale);
        else if (c.kind === 'ship') trail(620, 130, 0.75, 118);
        else if (c.kind === 'skiff') trail(34, 9, 1, 1.5);
        else if (c.kind === 'crab') trail(38, 10, 0.75, 3.5);
        else if (c.kind !== 'kayak') trail(long * 2.6, long * 0.7, 0.4 * Math.min(1, fix.speed / 3), long * 0.3);
      }
      if (away > 210) return;
      // whoever's aboard: at a place on the deck, tipping with it
      tm.compose(a3.set(x, y, z), q.setFromEuler(e3.set(pitch, yaw, roll)), s3.setScalar(1));
      const aboard = (n: number, ax: number, ay: number, az: number, turn: number, stance: [Partial<Stance>, number][], opts: { hips?: number; then?: (p: Puppet) => void } = {}) => {
        a3.set(ax * scale, ay * scale, az * scale).applyMatrix4(tm);
        const hail = smooth(60, 35, away) * (Math.sin(time * 0.11 + n * 2 + i) > 0.55 ? 1 : 0);
        someone({
          id: id + n, x: a3.x, y: a3.y, z: a3.z, yaw: yaw + turn, pitch: pitch * Math.cos(turn), roll: roll * Math.cos(turn),
          act: (p) => {
            p.pose([...stance, [{ ...stance[0][0], ...STANCES.wave, elbowR: -0.6 + 0.35 * Math.sin(time * 7) }, hail * 2]], dt, { quick: 5, hips: opts.hips });
            opts.then?.(p);
          },
        });
      };
      if (c.kind === 'sloop') {
        aboard(0, -flip * 0.95, 1.08, -3.1, flip * 1.25, [[STANCES.helm, 1]], { hips: 0.34 });
        if (share(i, 4) > 0.3) aboard(1, -flip * 1.05, 1.12, -1.7, flip * 1.4, [[STANCES.sit, 1]], { hips: 0.3 });
        if (share(i, 6) > 0.6) aboard(2, -flip * 1.1, 1.18, -0.6, flip * 1.5, [[STANCES.sit, 1]], { hips: 0.3 });
      } else if (c.kind === 'dinghy') aboard(0, -flip * 0.55, 0.4, -0.7, flip * 1.4, [[STANCES.helm, 1]], { hips: 0.12 });
      else if (c.kind === 'kayak') {
        const dip = time * 2.6 + i;
        aboard(0, 0, 0.02, -0.3, 0, [[{ ...STANCES.sit, hipL: -1.45, hipR: -1.45, kneeL: 0.35, kneeR: 0.35, armL: -1.1, armR: -1.1, twist: 0.3 * Math.sin(dip) }, 1]], {
          hips: 0.12,
          then: (p) => {
            p.root.updateMatrixWorld(true);
            const mid = a3.set(0, 0.62, 0.42).applyMatrix4(p.root.matrixWorld);
            m4.compose(mid, q.setFromEuler(e3.set(0, yaw, 0.55 * Math.sin(dip))), s3.setScalar(1));
            lots.blade.put(m4);
            for (const h of [0, 1] as const) {
              b3.set(h ? -0.34 : 0.34, 0, 0).applyMatrix4(m4);
              p.reach(h, b3.x, b3.y, b3.z, 0.95);
            }
          },
        });
      } else if (c.kind === 'skiff') aboard(0, 0, 0.42, -0.55, 0, [[STANCES.wheel, 1]]);
      else if (c.kind === 'crab') {
        aboard(0, 0.5, 1.12, -0.6, 2.6, [[STANCES.grip, 1]]);
        aboard(1, -0.4, 1.12, -3.0, 0.4, [[STANCES.wait, 1]]);
      } else if (c.kind === 'ferry') for (let k = 0; k < 9; k++) aboard(k, (k % 2 ? 1 : -1) * 5.2, 5.4, -18 + k * 0.95, (k % 2 ? 1 : -1) * (1.3 + 0.4 * share(k + i * 9, 2)), [[{ armL: -0.75, armR: -0.75, elbowL: -1, elbowR: -1, bend: 0.2, nod: 0.05 }, 1]]);
      void night;
    });
  };
  const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);

  /* --- On rails --------------------------------------------------------------- */

  const at: CarAt = { x: 0, z: 0, yaw: 0, speed: 0, off: false };
  const rang = new Map<number, boolean>();
  const roll = (time: number, dt: number) => {
    CAR_LINES.forEach((l, li) =>
      l.cars.forEach((c, i) => {
        carAt(l, i, time, at);
        const [x, z] = [at.x + dx, at.z + dz];
        const away = Math.hypot(x - eye.x, z - eye.z);
        if (away > 850) return;
        const [fx, fz] = [Math.sin(at.yaw), Math.cos(at.yaw)];
        const tram = l === CAR_LINES[3];
        const reach = tram ? 3.9 : 2.6;
        // (its two trucks on the street, so it climbs as the street does)
        const [front, back] = [floorAt(x + fx * reach, z + fz * reach).y, floorAt(x - fx * reach, z - fz * reach).y];
        const y = (front + back) / 2 + 0.03;
        const pitch = -Math.atan2(front - back, reach * 2);
        const key = li * 100 + i;
        if (at.off && !rang.get(key) && away < 160) sfx('bell', x, y + 3, z, 1);
        rang.set(key, at.off);
        if (!inView(x, y + 1.5, z, 11)) return;
        cars[c.kind].put(place(x, y, z, at.yaw, pitch));
        if (away > 130 || tram) return;
        // the gripman and the conductor; people on the benches, and out on the boards
        tm.compose(a3.set(x, y, z), q.setFromEuler(e3.set(pitch, at.yaw, 0)), s3.setScalar(1));
        const id = 120000 + key * 32;
        const both = c.kind === 'california';
        const aboard = (n: number, ax: number, ay: number, az: number, turn: number, stance: Partial<Stance>, hips?: number, side = 0) => {
          if (share(id + n, 1) < (n < 2 ? 0 : 0.28)) return;
          a3.set(ax, ay, az).applyMatrix4(tm);
          const pole = side ? new THREE.Vector3(side * 0.98, 1.95, az + 0.25).applyMatrix4(tm) : null;
          someone({
            id: id + n, x: a3.x, y: a3.y, z: a3.z, yaw: at.yaw + turn, pitch: pitch * Math.cos(turn), roll: -pitch * Math.sin(turn),
            act: (p) => {
              p.pose([[{ ...stance, look: (stance.look ?? 0) + 0.3 * Math.sin(time * 0.4 + n) }, 1]], dt, { hips });
              if (pole) p.reach(1, pole.x - anchor.x, pole.y, pole.z - anchor.z, 1);
            },
          });
        };
        const mid = both ? 2.6 : 1.85;
        aboard(0, 0, 0.82, mid - 0.25, 0, { ...STANCES.grip, armR: -0.85 + (at.speed > 0.4 ? 0.25 : -0.15), bend: at.speed > 0.4 ? -0.05 : 0.16 });
        aboard(1, 0.25, 0.82, both ? -2.6 : -3.75, 0.3, STANCES.wait);
        let n = 2;
        for (const end of both ? [1, -1] : [1])
          for (const s of [1, -1] as const)
            for (let k = 0; k < 4; k++) {
              const pz = (both ? (end > 0 ? 1.9 : -3.6) : 0.55) + k * 0.62;
              aboard(n++, s * 0.42, 1.0, pz, s * (Math.PI / 2), { ...STANCES.sit, footL: 0.05 }, 0.27);
              if (k % 2) aboard(n++, s * 1.16, 0.46, pz + 0.2, s * 1.1, STANCES.hang, undefined, s);
            }
      }),
    );
  };

  /* --- By the water, and on the grass ----------------------------------------- */

  const TAI_CHI: [number, number] = [806, -2372];
  const KITES: [number, number, number][] = [[-1905, -2895, 0], [-1960, -2872, 1], [-3330, -2985, 2], [-3480, -3010, 3], [-3705, -3040, 4]];
  const SURF: [number, number][] = [[-8452, 210], [-8470, 262], [-8441, 330], [-8476, 905], [-8450, 1010], [-8465, 1090], [-5190, -3905], [-5150, -3880]];
  const shore = (time: number, dt: number, night: number) => {
    const close = (x: number, z: number, r: number) => Math.hypot(x + dx - eye.x, z + dz - eye.z) < r;
    if (close(681, -3464, 600))
      for (const spot of near.values())
        spot.lions.forEach(({ x, z, yaw: lie }, i) => {
          if (!inView(x, level + 0.6, z, 5)) return;
          const n = Math.floor(share(i, 11) * 4.7);
          for (let k = 0; k < n; k++) {
            const id = i * 7 + k;
            const size = 0.78 + 0.5 * share(id, 3) ** 2;
            // in a heap, mostly the same way round
            const yaw = lie + (share(id, 4) < 0.7 ? 0.5 * (share(id, 10) - 0.5) : Math.PI + share(id, 4));
            const side = (k - (n - 1) / 2) * 0.85;
            const [ax, az] = [x + Math.cos(lie) * side + Math.sin(lie) * (share(id, 5) - 0.5) * 1.3, z - Math.sin(lie) * side + Math.cos(lie) * (share(id, 5) - 0.5) * 1.3];
            tint.setScalar(0.62 + 0.6 * share(id, 6));
            m4.compose(a3.set(ax - anchor.x, level + 0.56, az - anchor.z), q.setFromEuler(e3.set(0, yaw, 0.12 * (share(id, 12) - 0.5))), s3.setScalar(size));
            lots.lion.put(m4, tint);
            // the head: down asleep, or up, looking about, and barking
            const awake = smooth(0.15, 0.5, Math.sin(time * (0.13 + 0.1 * share(id, 7)) + id * 2.3));
            const bark = awake * Math.max(0, Math.sin(time * 5.4 + id)) * (Math.sin(time * 0.5 + id) > 0.2 ? 1 : 0);
            m4.multiply(tm2.compose(b3.set(0, 0.24, 0.62), q.setFromEuler(e3.set(mix(1.2, 0, awake) - 0.14 * bark, awake * 0.7 * Math.sin(time * 0.4 + id), 0)), s3b));
            lots.lionHead.put(m4, tint);
            if (bark > 0.96 && share(Math.floor(time * 2) * 13 + id, 9) < 0.04 && close(x - dx, z - dz, 130)) sfx('sealion', x, level + 1, z, 0.6 + 0.5 * share(id, 8));
          }
        });
    if (night < 0.6 && close(TAI_CHI[0], TAI_CHI[1], 260)) {
      const names = ['chi1', 'chi2', 'chi4', 'chi3'] as const;
      const beat = time / 5.5;
      const k = Math.floor(beat) % 4;
      const f = smooth(0.1, 0.95, beat - Math.floor(beat));
      for (let i = 0; i < 9; i++) {
        const [x, z] = [TAI_CHI[0] + dx + (i % 3) * 2.3 + 0.3 * share(i, 1), TAI_CHI[1] + dz + Math.floor(i / 3) * 2.4 + 0.3 * share(i, 2)];
        someone({ id: 150000 + i, x, y: floorAt(x, z).y, z, yaw: 2.4 + 0.1 * share(i, 3), act: (p) => p.pose([[STANCES[names[k]], 1 - f], [STANCES[names[(k + 1) % 4]], f]], dt, { quick: 2.2 + share(i, 4) }) });
      }
    }
    if (night < 0.6)
      KITES.forEach(([lx, lz], i) => {
        if (!close(lx, lz, 700)) return;
        const [x, z] = [lx + dx, lz + dz];
        const y = floorAt(x, z).y;
        const sway = Math.sin(time * 0.5 + i * 2) * 0.22 + 0.1 * Math.sin(time * 1.3 + i);
        const a = WIND + sway;
        const high = 26 + 9 * share(i, 1) + 2.4 * Math.sin(time * 0.37 + i);
        const out = 30 + 10 * share(i, 2);
        const [kx, ky, kz] = [x + Math.sin(a) * out, y + high, z + Math.cos(a) * out];
        tint.setHSL(share(i, 5), 0.5, 0.75);
        lots.kite.put(m4.compose(a3.set(kx - anchor.x, ky, kz - anchor.z), q.setFromEuler(e3.set(0.45, a + Math.PI, sway * 1.6)), s3.setScalar(1.25)), tint);
        b3.set(kx - anchor.x, ky, kz - anchor.z);
        handAt.set(x - anchor.x + Math.sin(a) * 0.4, y + 1.35, z - anchor.z + Math.cos(a) * 0.4);
        if (close(lx, lz, 260)) thread(handAt, b3, 2.5, 10);
        someone({
          id: 151000 + i, x, y, z, yaw: a,
          act: (p) => {
            p.pose([[STANCES.kite, 1]], dt);
            p.reach(0, handAt.x, handAt.y, handAt.z, 0.8);
          },
        });
      });
    SURF.forEach(([lx, lz], i) => {
      if (!close(lx, lz, 420)) return;
      // out past the break, sat on the board; then in on a wave, and the paddle back
      const round = 62 + 25 * share(i, 1);
      const t = (time + 40 * i) % round;
      const ocean = lx < -8000;
      const run = ocean ? 95 : 55;
      const [sx, sz] = ocean ? [1, 0.12] : [0.5, 0.86];
      const riding = t > 26 && t < 40;
      const k = t < 26 ? 0 : riding ? smooth(26, 40, t) * 0.96 + 0.02 : 1 - smooth(42, round, t);
      const [x, z] = [lx + dx + sx * run * k, lz + dz + sz * run * k + (riding ? Math.sin((t - 26) * 0.9) * 5 : 0)];
      const yaw = Math.atan2(sx, sz) + (riding ? 0.7 * Math.cos((t - 26) * 0.9) : t > 40 ? Math.PI : Math.PI + 0.3);
      const y = level + seaAt(x, z, time, dx) * uMoves.value + (riding ? 0.35 : 0.02);
      const [, pitch, tip] = ride(x, z, yaw, 2.3, 0.6, time);
      lots.board.put(place(x, y, z, yaw, pitch + (riding ? 0.1 : 0), tip + (riding ? 0.22 * Math.cos((t - 26) * 0.9) : 0)));
      if (riding) wake.put(m4.compose(a3.set(x - anchor.x, level, z - anchor.z), q.setFromEuler(e3.set(0, yaw, 0)), s3.set(3.4, 1, 9)), tint.setRGB(1, 1, 1));
      const prone = t > 41 || (t > 21 && t < 26);
      someone({
        id: 152000 + i, x, y: y + 0.05, z, yaw: yaw + (riding ? 1.35 : 0), sport: true,
        act: (p) => {
          if (prone) p.pose([[{ ...STANCES.prone, armL: -2.2 + 0.9 * Math.sin(time * 3), armR: -2.2 - 0.9 * Math.sin(time * 3) }, 1]], dt);
          else if (riding) p.pose([[STANCES.board, 1]], dt);
          else p.pose([[{ ...STANCES.sit, outL: 0.5, outR: 0.5 }, 1]], dt, { hips: 0.12 });
        },
      });
    });
  };
  const tm2 = new THREE.Matrix4();
  const s3b = new THREE.Vector3(1, 1, 1);

  /* --- At their berths ---------------------------------------------------------- */

  const moor = (time: number) => {
    for (const n of near.values())
      for (const b of n.berths) {
        const away = Math.hypot(b.x - eye.x, b.z - eye.z);
        if (away > (detail ? 1000 : 500) || !inView(b.x, level + 4, b.z, 9)) continue;
        const bob = away < 260 ? ride(b.x, b.z, b.yaw, 9, 3, time) : [level, 0, 0];
        const s = Math.sin(time * 0.8 + b.seed);
        tint.setHSL(0.1 + 0.5 * share(b.seed, 2), 0.12, 0.88 + 0.1 * share(b.seed, 3));
        lots[b.kind].put(place(b.x, bob[0] * 0.5 + level * 0.5, b.z, b.yaw, bob[1] * 0.4, bob[2] * 0.4 + s * 0.012, b.scale), tint);
      }
  };

  let blew = 0;
  return {
    group: all,
    arrive(chunk) {
      const courts: CourtSpot[] = [];
      const anglers: Angler[] = [];
      const berths: Berth[] = [];
      const lions: Near['lions'] = [];
      const laid: THREE.Mesh[] = [];
      const spots: CourtSpot[] = [];
      const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;
      for (const f of chunk.features) {
        if (f.kind !== 'pitch' || (f.sport !== 'pickleball' && f.sport !== 'tennis')) continue;
        const c = courtOf(f);
        if (!c || !mine(c.x, c.z)) continue;
        if (spots.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 6)) continue;
        spots.push(c);
        c.y = groundAt(c.x, c.z);
        laid.push(lay(c));
        // (every pickleball court's taken; most of the tennis)
        if (c.sport !== 'tennis' || share(c.seed, 1) > 0.35) courts.push(c);
      }
      const piers = chunk.buildings.filter((b) => b.kind === 'pier');
      for (const b of piers) {
        const wet = (x: number, z: number) => groundAt(x, z) < level - 0.6 && !piers.some((o) => inside(o.ring, x, z));
        if (b.name && FISHING.test(b.name)) {
          edges(b, (x, z, ux, uz, nx, nz, len) => {
            for (let d = 3; d < len - 2; d += 7.5) {
              const [ax, az] = [x + ux * d, z + uz * d];
              const id = Math.round(ax * 5 + az * 11) & 0xfffff;
              if (share(id, 1) > 0.42 || !wet(ax + nx * 4, az + nz * 4) || !wet(ax + nx * 11, az + nz * 11)) continue;
              anglers.push({ id: 200000 + id, x: ax - nx * 0.55, y: b.top + 0.02, z: az - nz * 0.55, yaw: Math.atan2(nx, nz), sits: share(id, 2) < 0.28 });
            }
          });
          continue;
        }
        if (b.ring.length < 4) continue;
        // the floats by Pier 39, which the sea lions have had since 1990
        if (b.ring.length < 7 && b.top - level < 1 && Math.hypot(b.centre[0] - dx - 681, b.centre[1] - dz + 3464) < 48) {
          const [[x0, z0], [x1, z1]] = b.ring;
          lions.push({ x: b.centre[0], z: b.centre[1], yaw: Math.atan2(x1 - x0, z1 - z0) });
          continue;
        }
        // a dock: a boat to every slip along it
        if (b.top - level > 3.4) continue;
        const wharf = Math.hypot(b.ring[0][0] - dx - 60, b.ring[0][1] - dz + 3300) < 260;
        edges(b, (x, z, ux, uz, nx, nz, len) => {
          if (len < 14) return;
          for (let d = 3.2; d < len - 2.4; d += 5.1) {
            const seed = Math.round((x + ux * d) * 3 + (z + uz * d) * 5) & 0xffff;
            if (share(seed, 1) < 0.2) continue;
            const [cx, cz] = [x + ux * d + nx * 6.6, z + uz * d + nz * 6.6];
            if (![0, 5, -5].every((o) => wet(cx + nx * o, cz + nz * o)) || !wet(cx + ux * 2, cz + uz * 2) || !wet(cx - ux * 2, cz - uz * 2)) continue;
            if (berths.some((o) => Math.hypot(o.x - cx, o.z - cz) < 4.4)) continue;
            const r = share(seed, 2);
            berths.push({ x: cx, z: cz, yaw: Math.atan2(nx, nz) + (share(seed, 3) < 0.7 ? 0 : Math.PI), kind: wharf && r < 0.7 ? 'crab' : r < 0.68 ? 'moored' : r < 0.9 ? 'cruiser' : 'skiff', seed, scale: 0.78 + 0.28 * share(seed, 4) });
          }
        });
      }
      if (laid.length || anglers.length || berths.length || lions.length) near.set(chunk.key, { courts, anglers, berths, lions, laid });
    },
    leave(key) {
      for (const m of near.get(key)?.laid ?? []) {
        still.remove(m);
        m.geometry.dispose();
      }
      near.delete(key);
    },
    update({ camera, time, dt, night, fog, swell }) {
      eye.copy(camera.position);
      anchor.x = Math.round(eye.x / 64) * 64;
      anchor.z = Math.round(eye.z / 64) * 64;
      group.position.set(anchor.x, 0, anchor.z);
      group.updateMatrixWorld();
      uTime.value = time;
      uMoves.value = swell ? 1 : 0;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(m4.multiplyMatrices((camera as THREE.PerspectiveCamera).projectionMatrix, camera.matrixWorldInverse));
      for (const l of [...Object.values(lots), ...Object.values(cars), wake]) l.begin();
      threadN = 0;
      cast = [];
      if (night < 0.9)
        for (const n of near.values()) {
          for (const c of n.courts) if (Math.hypot(c.x - eye.x, c.z - eye.z) < 170) play(c, dt);
          for (const a of n.anglers) if (Math.hypot(a.x - eye.x, a.z - eye.z) < 420) fish(a, time, dt);
        }
      moor(time);
      sail(time, dt, night);
      roll(time, dt);
      shore(time, dt, night);
      // the horns on the Gate, when it's fogged in: two blasts of the low one, one of the high
      if (fog && time > blew) {
        const [gx, gz] = [dx - 5215, dz - 4470];
        const away = Math.hypot(gx - eye.x, gz - eye.z);
        if (away < 5200) {
          const k = Math.min(1, 60 / Math.max(60, away));
          sfx('foghorn', eye.x + (gx - eye.x) * k, 20, eye.z + (gz - eye.z) * k, Math.floor(time / 23) % 3 ? 2 : 1);
        }
        blew = time + 23;
      }
      // courts nobody's been near for a while are let go
      if (rallies.size > 24) for (const [k, r] of rallies) if (time - r.last > 60) rallies.delete(k);

      if (human && set) {
        human.begin();
        const from = (c: Cast) => (c.x - eye.x) ** 2 + (c.y - eye.y) ** 2 + (c.z - eye.z) ** 2;
        const chosen = cast
          .map((c) => ({ c, d: from(c) }))
          .filter(({ c, d }) => d < 900 || inView(c.x, c.y + 0.9, c.z, 1.6))
          .sort((a, b) => a.d - b.d)
          .slice(0, people);
        const kept = new Set<number>();
        const waiting: typeof chosen = [];
        const given = new Map(rows.map((r, i) => [r.id, i]));
        const show = (c: Cast, d: number, row: number) => {
          const p = puppets[row]!;
          p.root.position.set(c.x - anchor.x, c.y, c.z - anchor.z);
          p.root.rotation.set(c.pitch ?? 0, c.yaw, c.roll ?? 0, 'YXZ');
          c.act(p);
          p.write(human!, row);
          human!.draw(rows[row].model, d < 14 * 14 ? 0 : d < 45 * 45 ? 1 : 2, row);
        };
        for (const k of chosen) {
          const row = given.get(k.c.id);
          if (row === undefined) waiting.push(k);
          else {
            kept.add(row);
            show(k.c, k.d, row);
          }
        }
        let next = 0;
        for (const k of waiting) {
          while (kept.has(next)) next++;
          if (next >= people) break;
          const row = next++;
          kept.add(row);
          const who = whoIs(k.c.id, set, k.c.sport);
          rows[row].id = k.c.id;
          rows[row].model = who.model;
          human.colours(row, who.skin, who.hair, who.top, who.bottom, who.heavy);
          puppets[row] = new Puppet(set.models[who.model].skeleton);
          show(k.c, k.d, row);
        }
        human.end();
      }
      for (const l of [...Object.values(lots), ...Object.values(cars), wake]) l.end();
      threadGeometry.setDrawRange(0, threadN * 2);
      threadLines.visible = threadN > 0;
      threadAt.clearUpdateRanges();
      threadAt.addUpdateRange(0, threadN * 6);
      threadAt.needsUpdate = true;
    },
    dispose() {
      gone = true;
      for (const l of [...Object.values(lots), ...Object.values(cars), wake]) l.dispose();
      human?.dispose();
      paint.dispose();
      wakes.dispose();
      string.dispose();
      threadGeometry.dispose();
      for (const n of near.values()) for (const m of n.laid) m.geometry.dispose();
      for (const f of floors.values()) {
        f.material.map?.dispose();
        f.material.dispose();
      }
    },
  };
}
