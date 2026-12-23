/* PenaltyStadium — the ground a penalty shootout's played in: a bowl of
   terraces round the goal under a roof, a few thousand people on it,
   lit boards along the front, flags, cameras going off, and ticker tape.
   It's there while the shootout is (penalty.ts), behind whichever goal, and
   gone after.

   Everyone's one instanced figure, drawn in one go and moved in the vertex
   shader by the crowd's mood (stands.ts): clapping over their heads and
   swaying between kicks, dead still as someone runs up, off their feet or
   head down after. Most of them are yours; one end of it's theirs.

   Laid out in the goal's frame (goal.ts): x across to a kicker's right, y
   up, z out from the line. */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { goalLocal, type Goal } from './goal';
import type { Lighting } from './graphics';
import { penalty, subscribePenalty } from './penalty';
import { stands } from './stands';
import { TOWERS } from './venues';
import { LAMPS } from './world';

/* --- The bowl ------------------------------------------------------------------------------------- */

/** The front of it: how far behind the line, how far either side, how far
    out the other end is, and the corners' radius (m) */
const BEHIND = 6.4;
const HALF = 34;
const FAR = 60;
const CORNER = 10;
/** A row: how deep, how much higher than the one in front; the first one's height, and how many */
const DEEP = 0.86;
const RISE = 0.47;
const FIRST = 1.05;
const ROWS = 14;
const ROOF = 10.4;
/** out past this it's the half you see from behind the net, and not from behind the ball */
const MIDDLE = 20;

type Leg = { len: number; at: (l: number, off: number) => [number, number, number, number] };
/** Round the front of it, as it goes past someone turning to their right on
    the pitch: across, out, and the way out of it. In by the left side,
    behind the goal, back up the right, and across the far end */
const LEGS: Leg[] = (() => {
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
  return [
    { len: side, at: (l, o) => [-HALF - o, far - l, -1, 0] },
    corner(-cx, near, Math.PI),
    { len: cx * 2, at: (l, o) => [-cx + l, -BEHIND - o, 0, -1] },
    corner(cx, near, Math.PI * 1.5),
    { len: side, at: (l, o) => [HALF + o, near + l, 1, 0] },
    corner(cx, far, 0),
    { len: cx * 2, at: (l, o) => [cx - l, FAR + o, 0, 1] },
    corner(-cx, far, Math.PI / 2),
  ];
})();
const LENGTH = LEGS.reduce((n, l) => n + l.len, 0);
function along(l: number, off: number): [number, number, number, number] {
  for (const leg of LEGS) {
    if (l <= leg.len) return leg.at(l, off);
    l -= leg.len;
  }
  return LEGS[LEGS.length - 1].at(LEGS[LEGS.length - 1].len, off);
}
/** Where to put the joins: the corners in steps, the straights whole */
const STATIONS = (() => {
  const out = [0];
  let at = 0;
  LEGS.forEach((leg, i) => {
    const n = i % 2 ? 10 : 1;
    for (let k = 1; k <= n; k++) out.push(at + (leg.len * k) / n);
    at += leg.len;
  });
  return out;
})();
/** Theirs is the right-hand side of it */
const theirs = (x: number, z: number) => x > HALF - 1 && z > 7 && z < FAR - 8;

/** The end behind the goal, or the rest of it: that end's taken away when
    you're looking out over your keeper's shoulder from where it stands */
type Part = 'behind' | 'rest';
const BACK_TO = 0;
const partOf = (z: number): Part => (z < BACK_TO ? 'behind' : 'rest');
/** whether the stretch of it between two joins is in a part */
const within = (i: number, part: Part) => partOf(along((STATIONS[i] + STATIONS[i + 1]) / 2, 0)[1]) === part;

/** The terraces, the wall in front, the back, and the roof */
function terraces(part: Part): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const c = new THREE.Color();
  const quad = (a: number[], b: number[], d: number[], e: number[], n: number[], hex: string) => {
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
  };
  /** a strip round the bowl, from (off, y) to (off, y) */
  const strip = (o0: number, y0: number, o1: number, y1: number, up: number, inward: number, hex: string) => {
    for (let i = 0; i < STATIONS.length - 1; i++) {
      if (!within(i, part)) continue;
      const p = along(STATIONS[i] + 1e-4, o0);
      const q = along(STATIONS[i + 1] - 1e-4, o0);
      const r = along(STATIONS[i + 1] - 1e-4, o1);
      const s = along(STATIONS[i] + 1e-4, o1);
      const n = [(-inward * (p[2] + q[2])) / 2, up, (-inward * (p[3] + q[3])) / 2];
      quad([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y1, r[1]], [s[0], y1, s[1]], n, hex);
    }
  };
  strip(-0.35, -0.6, -0.35, FIRST + 0.55, 0, 1, '#4a5362');
  strip(-0.35, FIRST + 0.55, 0, FIRST + 0.55, 1, 0, '#c9ced6');
  for (let i = 0; i < ROWS; i++) {
    const y = FIRST + RISE * i;
    strip(DEEP * i, y, DEEP * (i + 1), y, 1, 0, i % 2 ? '#7b818b' : '#858b95');
    strip(DEEP * (i + 1), y, DEEP * (i + 1), y + RISE, 0, 1, '#8e1626');
  }
  const back = DEEP * ROWS;
  strip(back, FIRST + RISE * ROWS, back, ROOF, 0, 1, '#2b303a');
  strip(back + 0.3, -1, back + 0.3, ROOF, 0, -1, '#3b414d');
  // the roof: out over them from the back, its edge lit
  strip(back + 0.6, ROOF, 1.6, ROOF - 0.5, -1, 0, '#4a515e');
  strip(back + 0.6, ROOF + 0.35, 1.6, ROOF + 0.1, 1, 0, '#d8dce3');
  strip(1.6, ROOF - 0.5, 1.6, ROOF + 0.1, 0, 1, '#eef1f5');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/* --- The people on it --------------------------------------------------------------------------------- */

/** One of them, standing, 1.72 m: which part each corner's on (0 the body,
    1 the legs, 2 the head, 3 the hair, 4 and 5 the arms) */
function fanGeometry(): THREE.InstancedBufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const body = new THREE.CylinderGeometry(0.2, 0.15, 0.62, 6, 1, true).scale(1, 1, 0.62).translate(0, 1.13, 0);
  const shoulders = new THREE.ConeGeometry(0.2, 0.13, 6, 1, true).scale(1, 1, 0.62).translate(0, 1.5, 0);
  const legs = new THREE.CylinderGeometry(0.15, 0.13, 0.85, 5, 1, true).scale(1, 1, 0.75).translate(0, 0.42, 0);
  const head = new THREE.SphereGeometry(0.108, 7, 5).scale(0.92, 1.12, 1).translate(0, 1.64, 0.01);
  const hair = new THREE.SphereGeometry(0.117, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.95, 1.12, 1.03).translate(0, 1.655, -0.012);
  parts.push([body, 0], [shoulders, 0], [legs, 1], [head, 2], [hair, 3]);
  for (const s of [1, -1]) parts.push([new THREE.CylinderGeometry(0.034, 0.046, 0.6, 4, 1, true).translate(s * 0.225, 1.13, 0), s > 0 ? 4 : 5]);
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

const OURS = ['#c41230', '#c41230', '#a50f28', '#d81f3c', '#f2efe9', '#f2efe9', '#2a2a2e', '#7c7f86'];
const THEIRS = ['#1d4fa8', '#1d4fa8', '#173f86', '#ffc72c', '#ffc72c', '#f2efe9'];
const SKINS = ['#f1cdb0', '#e2b08c', '#c98f68', '#a26a45', '#7a4a2e', '#543220'];
const HAIR = ['#17120f', '#2c1c12', '#4a2f1c', '#8a5a30', '#c9a765', '#b8b8b8', '#c41230'];

type Spot = { x: number; y: number; z: number; yaw: number; them: boolean };
/** A place for each of them: along each row, none where a lamp post or a floodlight comes up through it */
function spots(g: Goal, gap: number, rand: () => number): Spot[] {
  const posts = [...LAMPS.map(([x, z]) => [x, z] as const), ...TOWERS.map((t) => [t.x, t.z] as const)].map(([x, z]) => goalLocal(g, x, z));
  const out: Spot[] = [];
  for (let i = 0; i < ROWS; i++) {
    const off = DEEP * (i + 0.55);
    // (packed in behind the goal, and not so tight down the sides and at the far end, further off)
    let loose = 1;
    for (let l = 0.5 + rand() * gap; l < LENGTH - 0.4; l += loose * gap * (0.86 + 0.28 * rand())) {
      // (an aisle up it every so often, and a gap here and there)
      if (l % 19 < 0.95 || rand() < 0.045) continue;
      const [x, z, nx, nz] = along(l, off);
      loose = z < 10 ? 1 : z < FAR - CORNER ? 1.2 : 1.4;
      if (posts.some(([s, d]) => Math.hypot(s - x, d - z) < 1)) continue;
      // (looking at the goalmouth, more than straight ahead)
      const face = Math.atan2(-nx, -nz);
      const to = Math.atan2(-x, 5 - z);
      const turn = Math.atan2(Math.sin(to - face), Math.cos(to - face));
      out.push({ x, y: FIRST + RISE * i, z, yaw: face + turn * 0.7 + (rand() - 0.5) * 0.3, them: theirs(x, z) });
    }
  }
  return out;
}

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
const LIT = 'outgoingLight += diffuseColor.rgb * uLit;\n#include <opaque_fragment>';

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/* --- The boards ------------------------------------------------------------------------------------------ */

const WORDS = ['CARNEGIE MELLON', 'andyxu.dev', 'MY HEART IS IN THE WORK', 'TARTANS', 'SCHENLEY PARK', 'PAINT THE FENCE'];
/** What the boards say, in a strip: normally, and as one goes in */
function boardTexture(words: string[], ground: string[]): THREE.Texture {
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
/** how far round one go of what they say is: a whole number of them to the bowl, so it joins (m) */
const BOARD = LENGTH / 6;
/** A lit strip round the front, reading the right way from the pitch */
function boards(part: Part): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < STATIONS.length - 1; i++) {
    if (!within(i, part)) continue;
    const p = along(STATIONS[i] + 1e-4, -1.35);
    const q = along(STATIONS[i + 1] - 1e-4, -1.35);
    const [u0, u1] = [STATIONS[i] / BOARD, STATIONS[i + 1] / BOARD];
    const at = [
      [p, 0.06, u0, 0],
      [q, 0.06, u1, 0],
      [q, 0.98, u1, 1],
      [p, 0.06, u0, 0],
      [q, 0.98, u1, 1],
      [p, 0.98, u0, 1],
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

/* --- Everything that flies, flashes or flaps ------------------------------------------------------------------ */

/** Flags on poles among them, tartan and their stripes, swung over their heads */
function flagSpots(at: Spot[], rand: () => number): Spot[] {
  const pick = (them: boolean, n: number) => {
    const all = at.filter((s) => s.them === them && s.y < FIRST + RISE * 6);
    return Array.from({ length: Math.min(n, all.length) }, () => all[Math.floor(rand() * all.length)]);
  };
  return [...pick(false, 13), ...pick(true, 5)];
}
function flags(where: Spot[], rand: () => number) {
  const g = new THREE.InstancedBufferGeometry();
  const cloth = new THREE.PlaneGeometry(2.1, 1.35, 12, 5).translate(1.05, 0, 0).toNonIndexed();
  const pole = new THREE.CylinderGeometry(0.018, 0.018, 2.7, 4, 1, true).translate(0, -0.65, 0).toNonIndexed();
  const pos = [...cloth.getAttribute('position').array, ...pole.getAttribute('position').array];
  const uv = [...cloth.getAttribute('uv').array, ...Array.from({ length: pole.getAttribute('position').count * 2 }, () => -1)];
  cloth.dispose();
  pole.dispose();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(where.flatMap((s) => [s.x, s.y + 2.9, s.z, s.yaw])), 4));
  g.setAttribute('mind', new THREE.InstancedBufferAttribute(new Float32Array(where.flatMap((s) => [rand(), s.them ? 1 : 0])), 2));
  g.instanceCount = where.length;
  return g;
}

const FLAG_VERT = /* glsl */ `
attribute vec4 place;
attribute vec2 mind;
uniform float uT;
uniform float uGo;
varying vec2 vAt;
varying float vWho;
varying float vShade;
void main() {
  float own = mind.x * 6.28;
  vec3 p = position;
  float t = uT * 5.2 + own;
  float far = max(0.0, uv.x);
  p.z += 0.2 * far * sin(t - far * 5.0) + 0.05 * far * sin(t * 1.7 - far * 9.0 + uv.y * 3.0);
  p.y += 0.07 * far * sin(t * 0.8 - far * 3.0);
  vShade = 0.86 + 0.22 * far * cos(t - far * 5.0);
  // swung from side to side about the hands on the pole
  float a = (0.5 + 0.22 * uGo) * sin(uT * (1.5 + 0.5 * uGo) + own);
  p.y += 2.0;
  p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
  p.y -= 2.0;
  float c = cos(place.w), s = sin(place.w);
  p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vAt = uv;
  vWho = mind.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p + place.xyz, 1.0);
}`;
const FLAG_FRAG = /* glsl */ `
varying vec2 vAt;
varying float vWho;
varying float vShade;
uniform float uDay;
float band(float x, float at, float w) { return step(abs(x - at), w); }
void main() {
  vec3 c;
  if (vAt.x < 0.0) c = vec3(0.32);
  else if (vWho > 0.5) c = mod(vAt.x * 6.0, 2.0) < 1.0 ? vec3(0.012, 0.075, 0.39) : vec3(1.0, 0.57, 0.025);
  else {
    // a tartan
    vec2 q = fract(vAt * vec2(4.2, 2.7));
    c = vec3(0.55, 0.006, 0.03);
    c = mix(c, vec3(0.02, 0.02, 0.03), 0.62 * band(q.x, 0.25, 0.13));
    c = mix(c, vec3(0.02, 0.02, 0.03), 0.62 * band(q.y, 0.25, 0.13));
    c = mix(c, vec3(0.85), max(band(q.x, 0.66, 0.025), band(q.y, 0.66, 0.025)));
  }
  gl_FragColor = vec4(c * vShade * uDay, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Cameras going off, here and there among them */
function flashes(at: Spot[], n: number, rand: () => number) {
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
const FLASH_VERT = /* glsl */ `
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
const FLASH_FRAG = /* glsl */ `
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
function paper(n: number, rand: () => number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('from', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, () => [(rand() * 2 - 1) * 15, rand(), 3 + rand() * 22, rand()]).flat()), 4));
  const col = ['#c41230', '#c41230', '#ffffff', '#ffffff', '#f2c14a', '#22242a'].map((h) => new THREE.Color(h));
  g.setAttribute('ink', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, () => col[Math.floor(rand() * col.length)].toArray()).flat()), 3));
  g.instanceCount = n;
  return g;
}
const PAPER_VERT = /* glsl */ `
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
const PAPER_FRAG = /* glsl */ `
varying vec3 vInk;
varying float vFace;
uniform float uDay;
void main() {
  gl_FragColor = vec4(vInk * vFace * uDay, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** how many lights there are along the edge of the roof */
const LAMPS_ROUND = 52;

/* --- Putting it there ----------------------------------------------------------------------------------------- */

type Props = { light: React.RefObject<Lighting>; /** 0 … 1: how much of a crowd there's room for */ full: number; /** reduced motion: no cameras going off, nothing flickering */ still: boolean };

export function PenaltyStadium(props: Props) {
  const goal = useSyncExternalStore(subscribePenalty, () => (penalty.on ? penalty.goal : null));
  return goal ? <Ground key={goal.end} goal={goal} {...props} /> : null;
}

function Ground({ goal, light, full, still }: Props & { goal: Goal }) {
  const kit = useMemo(() => {
    const rand = rng(goal.end > 0 ? 7 : 11);
    const root = new THREE.Group();
    root.position.set(goal.x, goal.y, goal.z);
    root.rotation.y = Math.atan2(goal.ox, goal.oz);
    const own = { uT: { value: 0 }, uLit: { value: 0 }, uDay: { value: 1 }, uFeel: { value: new THREE.Vector4() }, uAll: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uGo: { value: 0 }, uTape: { value: -1 }, uHigh: { value: 600 } };

    const steps = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    steps.onBeforeCompile = (sh) => {
      sh.uniforms.uLit = own.uLit;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit;').replace('#include <opaque_fragment>', LIT);
    };
    /** the end behind the goal, that can be taken away; and the rest */
    const behind = new THREE.Group();
    for (const part of ['behind', 'rest'] as const) {
      const terrace = new THREE.Mesh(terraces(part), steps);
      terrace.receiveShadow = true;
      terrace.frustumCulled = false;
      (part === 'behind' ? behind : root).add(terrace);
    }
    root.add(behind);

    const at = spots(goal, 0.6 / Math.max(0.35, full), rand);
    const cloth = new THREE.MeshLambertMaterial();
    /** some of them, drawn together */
    const crowdOf = (at: Spot[]) => {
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
      from(s.them ? THEIRS : OURS, shirt, i);
      from(SKINS, skin, i);
      from(HAIR, hair, i);
    });
    fan.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
    fan.setAttribute('mind', new THREE.InstancedBufferAttribute(mind, 4));
    fan.setAttribute('shirt', new THREE.InstancedBufferAttribute(shirt, 3));
    fan.setAttribute('skin', new THREE.InstancedBufferAttribute(skin, 3));
    fan.setAttribute('hair', new THREE.InstancedBufferAttribute(hair, 3));
    fan.instanceCount = n;
    return new THREE.Mesh(fan, cloth);
    };
    cloth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uT: own.uT, uFeel: own.uFeel, uAll: own.uAll, uLit: own.uLit });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${FAN_VERTEX}`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${FAN_MOVE}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = stood;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWear;\nuniform float uLit;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vWear;')
        .replace('#include <opaque_fragment>', LIT);
    };
    const crowd = crowdOf(at.filter((s) => s.z < MIDDLE && s.z >= BACK_TO));
    const ends = crowdOf(at.filter((s) => s.z < BACK_TO));
    const others = crowdOf(at.filter((s) => s.z >= MIDDLE));

    const says = boardTexture(WORDS, ['#c41230', '#1b3a78', '#7a0b1e', '#f4f4f2', '#1b3a78', '#c41230']);
    const goals = boardTexture(Array.from({ length: 10 }, (_, i) => (i % 2 ? 'TARTANS' : 'GOAL!')), ['#c41230', '#f8f8f6']);
    const lit = new THREE.MeshBasicMaterial({ map: says, side: THREE.DoubleSide });

    const flagMat = new THREE.ShaderMaterial({ vertexShader: FLAG_VERT, fragmentShader: FLAG_FRAG, uniforms: own, side: THREE.DoubleSide });
    const flashMat = new THREE.ShaderMaterial({ vertexShader: FLASH_VERT, fragmentShader: FLASH_FRAG, uniforms: own, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const poles = flagSpots(at, rand);
    const flash: THREE.Points[] = [];
    for (const part of ['behind', 'rest'] as const) {
      const to = part === 'behind' ? behind : root;
      const mine = (s: Spot) => partOf(s.z) === part;
      const board = new THREE.Mesh(boards(part), lit);
      const flag = new THREE.Mesh(flags(poles.filter(mine), rand), flagMat);
      const pops = new THREE.Points(flashes(at.filter(mine), part === 'behind' ? 130 : 190, rand), flashMat);
      flash.push(pops);
      for (const o of [board, flag, pops]) o.frustumCulled = false;
      to.add(board, flag, pops);
    }
    const tape = new THREE.Mesh(paper(Math.round(2600 * Math.max(0.5, full)), rand), new THREE.ShaderMaterial({ vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG, uniforms: own, side: THREE.DoubleSide }));

    // the lights along the edge of the roof
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.5, 1.42), toneMapped: false });
    const lamps: THREE.InstancedMesh[] = [];
    const m = new THREE.Matrix4();
    for (const part of ['behind', 'rest'] as const) {
      const where = Array.from({ length: LAMPS_ROUND }, (_, i) => along(((i + 0.5) / LAMPS_ROUND) * LENGTH, 1.5)).filter((p) => partOf(p[1]) === part);
      const row = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.3, 0.1), lamp, where.length);
      where.forEach(([x, z, nx, nz], i) => row.setMatrixAt(i, m.makeRotationY(Math.atan2(-nx, -nz)).setPosition(x, ROOF - 0.2, z)));
      row.frustumCulled = false;
      lamps.push(row);
      (part === 'behind' ? behind : root).add(row);
    }
    for (const o of [crowd, others, ends, tape]) o.frustumCulled = false;
    behind.add(ends);
    root.add(crowd, others, tape);
    return {
      root,
      own,
      lit,
      says,
      goals,
      tape,
      crowd,
      others,
      behind,
      flash,
      dispose() {
        root.traverse((o) => {
          const q = o as THREE.Mesh;
          q.geometry?.dispose();
          if (q.material) (q.material as THREE.Material).dispose();
        });
        for (const l of lamps) l.dispose();
        says.dispose();
        goals.dispose();
      },
    };
  }, [goal, full]);
  useEffect(() => () => kit.dispose(), [kit]);
  const clock = useRef(0);
  const look = useRef(new THREE.Vector3());

  useFrame(({ size, viewport, camera }, delta) => {
    const { own, lit, says, goals, tape, crowd, others, behind } = kit;
    // (whichever half of them's behind the camera isn't drawn: from behind the ball it's the far half)
    camera.getWorldDirection(look.current);
    const out = look.current.x * goal.ox + look.current.z * goal.oz;
    const [, d] = goalLocal(goal, camera.position.x, camera.position.z);
    others.visible = out > -0.6 || d > MIDDLE + 4;
    crowd.visible = out < 0.75 || d < -2;
    // (and stood where the end behind the goal is, looking out: it's not there)
    behind.visible = d > -(BEHIND - 1) || out < 0;
    // (their own time: a replay's slow motion is the pitch's, not theirs)
    clock.current += Math.min(delta, 0.05);
    own.uT.value = clock.current;
    const { joy, woe } = stands;
    own.uFeel.value.set(joy.us, joy.them, woe.us, woe.them);
    own.uAll.value.set(stands.tense, stands.chant, stands.jeer);
    own.uFlash.value = Math.min(1, stands.flash);
    for (const f of kit.flash) f.visible = !still;
    own.uGo.value = Math.min(1, joy.us + 0.5 * stands.chant);
    own.uTape.value = stands.tape;
    own.uHigh.value = size.height * viewport.dpr;
    tape.visible = stands.tape >= 0;
    const night = light.current?.night ?? 0;
    own.uLit.value = 0.06 + 0.5 * night;
    own.uDay.value = 1 - 0.35 * night;
    // the boards: along slowly; and flashing, once it's in
    const up = joy.us > 0.3 && (penalty.verdict === 'goal' || penalty.phase === 'over') && penalty.turn === 'you';
    const map = up ? goals : says;
    if (lit.map !== map) lit.map = map;
    map.offset.x = up ? (still ? 0 : Math.floor(clock.current * 2) * 0.1) : clock.current * (still ? 0 : 0.012);
  });

  return <primitive object={kit.root} />;
}
