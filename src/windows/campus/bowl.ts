/* bowl — a crowd in its seats, by the thousand, for whatever's got one: the
   penalty shootout's ground (PenaltyStadium.tsx) and the dunk contest's hall
   (DunkHall.tsx). The way round a bowl of terraces, the people on it, the
   boards along the front, the cameras going off and the ticker tape.

   Everyone's one instanced figure, drawn in one go and moved in the vertex
   shader by the crowd's mood (stands.ts): clapping over their heads and
   swaying in between, dead still as it matters, off their feet or head
   down after. */

import * as THREE from 'three';

/* --- The way round ------------------------------------------------------------------------------- */

/** The front of it: how far behind the line, how far either side, how far
    out the other end is, and the corners' radius (m) */
export type Bowl = { behind: number; half: number; far: number; corner: number };
/** A place round it (m along the front, from the far left corner, behind you and back), so far out from the
    front: across, out, and the way out of it */
export type Round = { length: number; /** where to put the joins: the corners in steps, the straights whole */ stations: number[]; along: (l: number, off: number) => [number, number, number, number] };

type Leg = { len: number; at: (l: number, off: number) => [number, number, number, number] };
/** Round the front of it, as it goes past someone turning to their right on
    the ground. In by the left side, behind the line, back up the right, and
    across the far end */
export function wayRound({ behind: BEHIND, half: HALF, far: FAR, corner: CORNER }: Bowl): Round {
  const cx = HALF - CORNER;
  const near = CORNER - BEHIND;
  const far = FAR - CORNER;
  const side = far - near;
  const arc = (Math.PI / 2) * CORNER;
  /** a corner about (x, z), from `a0` a quarter turn on */
  const corner = (x: number, z: number, a0: number): Leg => ({
    len: arc,
    at: (l, o) => {
      const a = a0 + l / CORNER;
      const [nx, nz] = [Math.cos(a), Math.sin(a)];
      return [x + nx * (CORNER + o), z + nz * (CORNER + o), nx, nz];
    },
  });
  const legs: Leg[] = [
    { len: side, at: (l, o) => [-HALF - o, far - l, -1, 0] },
    corner(-cx, near, Math.PI),
    { len: cx * 2, at: (l, o) => [-cx + l, -BEHIND - o, 0, -1] },
    corner(cx, near, Math.PI * 1.5),
    { len: side, at: (l, o) => [HALF + o, near + l, 1, 0] },
    corner(cx, far, 0),
    { len: cx * 2, at: (l, o) => [cx - l, FAR + o, 0, 1] },
    corner(-cx, far, Math.PI / 2),
  ];
  const length = legs.reduce((n, l) => n + l.len, 0);
  const stations = [0];
  let from = 0;
  legs.forEach((leg, i) => {
    const n = i % 2 ? 10 : 1;
    for (let k = 1; k <= n; k++) stations.push(from + (leg.len * k) / n);
    from += leg.len;
  });
  return {
    length,
    stations,
    along: (l, off) => {
      for (const leg of legs) {
        if (l <= leg.len) return leg.at(l, off);
        l -= leg.len;
      }
      return legs[legs.length - 1].at(legs[legs.length - 1].len, off);
    },
  };
}

/** Strips round it, from one (off, height) to another, each its own colour; `on`: which stretches of it */
export class Terraces {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly nor: number[] = [];
  private readonly c = new THREE.Color();
  constructor(
    private readonly round: Round,
    private readonly on: (i: number) => boolean = () => true,
  ) {}
  private quad(a: number[], b: number[], d: number[], e: number[], n: number[], hex: string) {
    const { c, pos, nor, col } = this;
    c.set(hex);
    // (wound so its front's the side its normal says: the shading passes only draw fronts)
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const front = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] >= 0;
    for (const p of front ? [a, b, d, a, d, e] : [a, d, b, a, e, d]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0], n[1], n[2]);
      col.push(c.r, c.g, c.b);
    }
  }
  /** from (off, y) to (off, y), facing up, or in */
  strip(o0: number, y0: number, o1: number, y1: number, up: number, inward: number, hex: string) {
    const { along, stations } = this.round;
    for (let i = 0; i < stations.length - 1; i++) {
      if (!this.on(i)) continue;
      const p = along(stations[i] + 1e-4, o0);
      const q = along(stations[i + 1] - 1e-4, o0);
      const r = along(stations[i + 1] - 1e-4, o1);
      const s = along(stations[i] + 1e-4, o1);
      const n = [(-inward * (p[2] + q[2])) / 2, up, (-inward * (p[3] + q[3])) / 2];
      this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y1, r[1]], [s[0], y1, s[1]], n, hex);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** A lit strip round the front, reading the right way from inside: `off` out from it, from `y0` up to `y1`, its writing
    going round once every `each` m of the front (`even`: of the strip itself, however far out it is) */
export function boards({ along, stations }: Round, off: number, y0: number, y1: number, each: number, on: (i: number) => boolean = () => true, even = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  // how far round each join is, along the strip
  const round = [0];
  for (let i = 1; i < stations.length; i++) {
    const [p, q] = [along(stations[i - 1] + 1e-4, off), along(stations[i] - 1e-4, off)];
    round.push(round[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const all = round[round.length - 1];
  const times = Math.max(1, Math.round(all / each)) / all;
  for (let i = 0; i < stations.length - 1; i++) {
    if (!on(i)) continue;
    const p = along(stations[i] + 1e-4, off);
    const q = along(stations[i + 1] - 1e-4, off);
    const [u0, u1] = even ? [round[i] * times, round[i + 1] * times] : [stations[i] / each, stations[i + 1] / each];
    const at = [
      [p, y0, u0, 0],
      [q, y0, u1, 0],
      [q, y1, u1, 1],
      [p, y0, u0, 0],
      [q, y1, u1, 1],
      [p, y1, u0, 1],
    ] as const;
    for (const [a, y, u, v] of at) {
      pos.push(a[0], y, a[1]);
      uv.push(u, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/* --- The people on it --------------------------------------------------------------------------------- */

/** One of them, standing, 1.72 m: which part each corner's on (0 the body,
    1 the legs, 2 the head, 3 the hair, 4 and 5 the arms) */
function fanGeometry(): THREE.InstancedBufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const body = new THREE.CylinderGeometry(0.19, 0.155, 0.6, 9, 1, true).scale(1, 1, 0.62).translate(0, 1.12, 0);
  const shoulders = new THREE.SphereGeometry(0.192, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 0.62).translate(0, 1.42, 0);
  const neck = new THREE.CylinderGeometry(0.05, 0.058, 0.1, 6, 1, true).translate(0, 1.55, 0);
  const legs = new THREE.CylinderGeometry(0.15, 0.13, 0.85, 5, 1, true).scale(1, 1, 0.75).translate(0, 0.42, 0);
  const head = new THREE.SphereGeometry(0.104, 9, 7).scale(0.86, 1.14, 1).translate(0, 1.655, 0.01);
  const hair = new THREE.SphereGeometry(0.113, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-0.32).scale(0.9, 1.12, 1.03).translate(0, 1.668, -0.008);
  parts.push([body, 0], [shoulders, 0], [legs, 1], [neck, 2], [head, 2], [hair, 3]);
  for (const s of [1, -1]) parts.push([new THREE.CylinderGeometry(0.036, 0.052, 0.62, 5, 1, true).translate(s * 0.215, 1.14, 0), s > 0 ? 4 : 5]);
  const pos: number[] = [];
  const nor: number[] = [];
  const part: number[] = [];
  for (const [src, k] of parts) {
    const g = src.toNonIndexed();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      part.push(k);
    }
    g.dispose();
    src.dispose();
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

const SKINS = ['#f1cdb0', '#e2b08c', '#c98f68', '#a26a45', '#7a4a2e', '#543220'];
const HAIR = ['#17120f', '#2c1c12', '#4a2f1c', '#8a5a30', '#c9a765', '#b8b8b8', '#c41230'];

/** A place for one of them, and whose they are */
export type Spot = { x: number; y: number; z: number; yaw: number; them: boolean };

const FAN_VERTEX = /* glsl */ `
attribute float part;
attribute vec4 place;
attribute vec4 mind;
attribute vec3 shirt;
attribute vec3 skin;
attribute vec3 hair;
uniform float uT;
uniform vec4 uFeel;
uniform vec3 uAll;
varying vec3 vWear;
mat2 turn2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }`;

/** mind: a number of their own, whose they are (0 yours, 1 theirs), how
    tall, how much of a singer they are. uFeel: joy (yours, theirs), woe
    (yours, theirs). uAll: tense, chant, jeer */
const FAN_MOVE = /* glsl */ `
float own = mind.x;
float joy = clamp(mix(uFeel.x, uFeel.y, mind.y) * 1.35 - own * 0.3, 0.0, 1.0);
float woe = clamp(mix(uFeel.z, uFeel.w, mind.y) * 1.3 - own * 0.35, 0.0, 1.0) * (1.0 - joy);
float sing = uAll.y * step(own, 0.72) * (1.0 - joy) * (1.0 - woe) * (1.0 - uAll.x);
float still = uAll.x * (1.0 - joy) * (1.0 - woe);
float beat = uT * 6.2832 * 1.75;
float jump = abs(sin(uT * (7.2 + own * 1.8) + own * 40.0));
vec3 p = position;
vec3 n = objectNormal;
int pt = int(part + 0.5);
// the arms: down; up and shaking; clapping over the head, in time; or on the head
if (pt >= 4) {
  float s = pt == 4 ? 1.0 : -1.0;
  float clap = 0.5 + 0.5 * cos(beat);
  float up = 0.12 + 0.1 * sin(uT * 0.8 + own * 30.0);
  up = mix(up, 2.55 + 0.3 * sin(uT * 9.0 + own * 50.0 + s), smoothstep(0.08, 0.4, joy));
  up = mix(up, 2.35, sing * step(0.3, mind.w));
  up = mix(up, 1.9, woe * step(own, 0.6));
  up = mix(up, 0.55, still * step(0.5, own));
  float out_ = mix(0.08, 0.45, joy) * s;
  out_ = mix(out_, (0.34 * clap - 0.3) * s, sing * step(0.3, mind.w));
  out_ = mix(out_, -0.36 * s, max(woe, still * step(0.5, own)));
  vec3 at = vec3(0.2 * s, 1.42, 0.0);
  p -= at;
  p.xy = turn2(out_) * p.xy;
  p.yz = turn2(-up) * p.yz;
  p += at;
  n.yz = turn2(-up) * n.yz;
}
// bent into it, or over with it
float lean = 0.1 * still + 0.32 * woe - 0.08 * joy;
if (pt != 1) {
  p.y -= 0.85;
  p.yz = turn2(lean + (pt == 2 || pt == 3 ? 0.35 * woe : 0.0)) * p.yz;
  p.y += 0.85;
}
p.x += p.y * 0.035 * sin(beat * 0.25 + own * 0.5) * (0.35 + sing);
p *= mind.z;
p.y += 0.34 * joy * jump + 0.055 * sing * abs(sin(beat * 0.5)) - 0.05 * woe;
p.xz = turn2(-place.w) * p.xz;
n.xz = turn2(-place.w) * n.xz;
objectNormal = n;
vec3 stood = p + place.xyz;
vWear = pt == 0 || pt >= 4 ? shirt : pt == 1 ? vec3(0.05, 0.06, 0.09) : pt == 2 ? skin : hair;
// (the hands are the end of the arm)
if (pt >= 4 && position.y < 0.93) vWear = skin;`;

/** Lit by the ground's own lights as well, at night */
const LIT = 'outgoingLight = outgoingLight * uDim + diffuseColor.rgb * uLit;\n#include <opaque_fragment>';

export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** What it's all moved by: see FAN_MOVE. `uDim`: how much of the light gets to them (1: all of it) */
export const crowdUniforms = () => ({
  uT: { value: 0 },
  uLit: { value: 0 },
  uDim: { value: 1 },
  uDay: { value: 1 },
  uFeel: { value: new THREE.Vector4() },
  uAll: { value: new THREE.Vector3() },
  uFlash: { value: 0 },
  uGo: { value: 0 },
  uTape: { value: -1 },
  uHigh: { value: 600 },
});
export type CrowdUniforms = ReturnType<typeof crowdUniforms>;

/** What the terraces are made of */
export function stepsMaterial(own: CrowdUniforms) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLit: own.uLit, uDim: own.uDim });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit;\nuniform float uDim;').replace('#include <opaque_fragment>', LIT);
  };
  return m;
}
/** and what the people are */
export function fansMaterial(own: CrowdUniforms) {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uT: own.uT, uFeel: own.uFeel, uAll: own.uAll, uLit: own.uLit, uDim: own.uDim });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${FAN_VERTEX}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${FAN_MOVE}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = stood;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWear;\nuniform float uLit;\nuniform float uDim;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vWear;')
      .replace('#include <opaque_fragment>', LIT);
  };
  return m;
}
/** Some of them, drawn together, in either side's colours */
export function fans(at: Spot[], ours: string[], theirs: string[], rand: () => number, cloth: THREE.Material): THREE.Mesh {
  const fan = fanGeometry();
  const n = at.length;
  const place = new Float32Array(n * 4);
  const mind = new Float32Array(n * 4);
  const shirt = new Float32Array(n * 3);
  const skin = new Float32Array(n * 3);
  const hair = new Float32Array(n * 3);
  const c = new THREE.Color();
  const from = (list: string[], out: Float32Array, i: number) => c.set(list[Math.floor(rand() * list.length)]).toArray(out, i * 3);
  at.forEach((s, i) => {
    place.set([s.x, s.y, s.z, s.yaw], i * 4);
    mind.set([rand(), s.them ? 1 : 0, 0.92 + rand() * 0.14, rand()], i * 4);
    from(s.them ? theirs : ours, shirt, i);
    from(SKINS, skin, i);
    from(HAIR, hair, i);
  });
  fan.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
  fan.setAttribute('mind', new THREE.InstancedBufferAttribute(mind, 4));
  fan.setAttribute('shirt', new THREE.InstancedBufferAttribute(shirt, 3));
  fan.setAttribute('skin', new THREE.InstancedBufferAttribute(skin, 3));
  fan.setAttribute('hair', new THREE.InstancedBufferAttribute(hair, 3));
  fan.instanceCount = n;
  const mesh = new THREE.Mesh(fan, cloth);
  mesh.frustumCulled = false;
  return mesh;
}

/* --- What it says on the boards ----------------------------------------------------------------------- */

/** What the boards say, in a strip: normally, and as one goes in */
export function boardTexture(words: string[], ground: string[]): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 64;
  const g = c.getContext('2d')!;
  const w = c.width / words.length;
  words.forEach((t, i) => {
    g.fillStyle = ground[i % ground.length];
    g.fillRect(i * w, 0, w + 1, 64);
    // (white on the dark ones, dark on the white)
    g.fillStyle = ground[i % ground.length].startsWith('#f') ? '#101114' : '#ffffff';
    g.font = '900 44px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, (i + 0.5) * w, 35, w - 24);
  });
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/* --- What flies, and flashes --------------------------------------------------------------------------- */

/** Cameras going off, here and there among them */
export function flashes(at: Spot[], n: number, rand: () => number) {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const own: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = at[Math.floor(rand() * at.length)];
    pos.push(s.x + (rand() - 0.5) * 0.3, s.y + 1.5, s.z);
    own.push(rand());
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('own', new THREE.Float32BufferAttribute(own, 1));
  return g;
}
export const FLASH_VERT = /* glsl */ `
attribute float own;
uniform float uT;
uniform float uFlash;
uniform float uHigh;
varying float vOn;
void main() {
  // each has a moment of its own, and more of them the more there is to see
  float at = fract(uT * (0.35 + own * 0.3) + own * 17.0);
  vOn = smoothstep(0.045, 0.0, at) * step(fract(own * 91.7), 0.06 + 0.94 * uFlash);
  vec4 m = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * m;
  gl_PointSize = vOn > 0.01 ? uHigh * 0.62 * projectionMatrix[1][1] / -m.z : 0.0;
}`;
export const FLASH_FRAG = /* glsl */ `
varying float vOn;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  float star = max(0.0, 1.0 - abs(q.x) * 7.0) * max(0.0, 1.0 - abs(q.y)) + max(0.0, 1.0 - abs(q.y) * 7.0) * max(0.0, 1.0 - abs(q.x));
  float a = (smoothstep(0.42, 0.0, r) + 0.55 * star) * vOn;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(1.0, 1.0, 0.98) * 1.6, a);
  #include <colorspace_fragment>
}`;

/** Ticker tape: bits of paper coming down over the middle of it */
export function paper(n: number, rand: () => number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('from', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, () => [(rand() * 2 - 1) * 15, rand(), 3 + rand() * 22, rand()]).flat()), 4));
  const col = ['#c41230', '#c41230', '#ffffff', '#ffffff', '#f2c14a', '#22242a'].map((h) => new THREE.Color(h));
  g.setAttribute('ink', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, () => col[Math.floor(rand() * col.length)].toArray()).flat()), 3));
  g.instanceCount = n;
  return g;
}
export const PAPER_VERT = /* glsl */ `
attribute vec4 from;
attribute vec3 ink;
uniform float uTape;
varying vec3 vInk;
varying float vFace;
void main() {
  float own = from.w;
  float fall = 1.25 + own * 1.1;
  // (the air's full of it from the start, and it keeps on coming for a while)
  float t = uTape;
  float high = 12.5;
  float y = high - mod(t * fall + from.y * (high + 1.5), high + 1.5);
  vec3 p = vec3(from.x + 0.55 * sin(t * (1.1 + own) + own * 40.0), max(0.02, y), from.z + 0.5 * cos(t * (0.9 + own * 0.7) + own * 20.0));
  float a = t * (3.0 + own * 5.0) + own * 9.0;
  float b = t * (2.0 + own * 3.0);
  vec3 q = position * vec3(0.06, 0.11, 1.0);
  q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz;
  q.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xz;
  vFace = 0.7 + 0.3 * abs(cos(a));
  vInk = ink;
  float on = step(0.0, t) * step(uTape, 24.0 + 10.0 * own);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p + q * on, 1.0);
  if (on < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PAPER_FRAG = /* glsl */ `
varying vec3 vInk;
varying float vFace;
uniform float uDay;
void main() {
  gl_FragColor = vec4(vInk * vFace * uDay, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
