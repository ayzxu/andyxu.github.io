/* splash — water thrown about: the crown and the column when something goes
   in, spray off a bow or a jet, drips off whatever comes out. Droplets fly as
   they're thrown and fall back in; mist hangs a moment and drifts.

   Anything can make one (`splash`, `spray`), whatever the water setting. With
   the ripples running (ripples.ts) it sends those out too, and each drop that
   falls back leaves its own little mark. */

import * as THREE from 'three';
import { sfx } from './sfx';
import { sim } from './sim';
import { levelAt, water } from './water';

/** Four sprites in one picture: loose drops, a ragged clump of them, a torn sheet, and mist */
function sprites(): THREE.DataTexture {
  const S = 128;
  const data = new Uint8Array(S * S * 16);
  let seed = 11;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  // (smooth noise, a few sizes of it on top of each other)
  const grid = Float32Array.from({ length: 64 * 64 }, random);
  const at = (x: number, y: number) => grid[((y & 63) << 6) | (x & 63)];
  const noise = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [a, b] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const rough = (x: number, y: number) => noise(x, y) * 0.45 + noise(x * 2.1 + 9, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 5) * 0.17 + noise(x * 8.9, y * 8.9) * 0.1;
  const smooth = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const drops = Array.from({ length: 34 }, () => {
    const [a, d] = [random() * Math.PI * 2, 0.86 * random() ** 0.75];
    return [Math.cos(a) * d, Math.sin(a) * d, 0.018 + 0.06 * random() ** 2.5];
  });
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const [u, v] = [(x + 0.5) / S - 0.5, (y + 0.5) / S - 0.5].map((q) => q * 2);
      const r = Math.hypot(u, v);
      let loose = 0;
      for (const [cx, cy, size] of drops) loose = Math.max(loose, smooth(size, size * 0.35, Math.hypot(u - cx, v - cy)));
      const n = rough(x * 0.085, y * 0.085);
      // a clump: solid in the middle, all drops at the edge of it
      const clump = smooth(0.5, 0.63, n + 0.34 * (1 - r * 1.35));
      // a sheet: streaks of it, torn through
      const sheet = smooth(0.5, 0.66, rough(x * 0.055, y * 0.21) + 0.24 * (1 - r * 1.5)) * smooth(1, 0.55, r);
      const mist = Math.exp(-r * r * 6.5) * (0.35 + 1.1 * smooth(0.25, 0.75, rough(x * 0.05 + 20, y * 0.05))) * smooth(0.88, 0, r);
      [loose, clump * smooth(1, 0.8, r), sheet, mist].forEach((a, k) => {
        const o = ((y + (k > 1 ? S : 0)) * S * 2 + x + (k & 1 ? S : 0)) * 4;
        data[o] = data[o + 1] = data[o + 2] = 255;
        data[o + 3] = Math.round(255 * Math.min(1, a));
      });
    }
  const t = new THREE.DataTexture(data, S * 2, S * 2, THREE.RGBAFormat);
  t.generateMipmaps = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export type Drop = 0 | 1 | 2 | 3;
export const MIST: Drop = 3;

export class Spray {
  readonly points: THREE.Points;
  /** the light on it */
  readonly light = { value: new THREE.Color(1, 1, 1) };
  /** pixels a metre across is, a metre off */
  readonly scale = { value: 600 };
  private readonly at: Float32Array;
  /** its size, how solid it is, which way round it is, and which sprite */
  private readonly look: Float32Array;
  private readonly v: Float32Array;
  private readonly age: Float32Array;
  private readonly lasts: Float32Array;
  private readonly size: Float32Array;
  private readonly solid: Float32Array;
  private readonly level: Float32Array;
  private readonly n: number;
  private next = 0;
  private live = 0;
  private readonly texture: THREE.Texture;

  constructor(n: number) {
    this.n = n;
    this.at = new Float32Array(n * 3).fill(-1e5);
    this.look = new Float32Array(n * 4);
    this.v = new Float32Array(n * 3);
    [this.age, this.lasts, this.size, this.solid, this.level] = [0, 1, 2, 3, 4].map(() => new Float32Array(n));
    this.age.fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    this.texture = sprites();
    const m = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.texture }, uLight: this.light, uScale: this.scale },
      vertexShader: `
        attribute vec4 aLook; uniform float uScale; varying vec4 vLook;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vLook = aLook;
          vec4 at = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * at;
          gl_PointSize = aLook.y <= 0.0 ? 0.0 : min(420.0, aLook.x * uScale / max(0.2, -at.z));
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uMap; uniform vec3 uLight; varying vec4 vLook;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vLook.z), s = sin(vLook.z);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          if (max(abs(p.x), abs(p.y)) > 0.495) discard;
          vec2 cell = vec2(mod(vLook.w, 2.0), floor(vLook.w / 2.0));
          float a = texture2D(uMap, (p + 0.5 + cell) * 0.5).a * vLook.y;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uLight, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.userData.noAO = true;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, solid: number, lasts: number, kind: Drop, level = y - 0.05) {
    const i = this.next;
    this.next = (i + 1) % this.n;
    this.at.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    [this.size[i], this.solid[i], this.lasts[i], this.age[i], this.level[i]] = [size, solid, lasts, 0, level];
    this.look[i * 4 + 2] = Math.random() * 6.283;
    this.look[i * 4 + 3] = kind;
    this.live++;
  }

  update(dt: number) {
    if (!this.live) return;
    let live = 0;
    const { at, v, look, age, lasts, size, solid, level, n } = this;
    const slow = Math.exp(-dt * 0.55);
    const hang = Math.exp(-dt * 2.6);
    for (let i = 0; i < n; i++) {
      if (age[i] >= lasts[i]) continue;
      age[i] += dt;
      const k = i * 3;
      const mist = look[i * 4 + 3] === MIST;
      const q = mist ? hang : slow;
      v[k] *= q;
      v[k + 1] = v[k + 1] * q - (mist ? 0.7 : 9.8) * dt;
      v[k + 2] *= q;
      at[k] += v[k] * dt;
      at[k + 1] += v[k + 1] * dt;
      at[k + 2] += v[k + 2] * dt;
      // back in
      if (at[k + 1] < level[i] && v[k + 1] < 0) {
        if (!mist && water.ripples && size[i] > 0.12 && (i & 3) === 0) {
          water.ripples.poke(at[k], at[k + 2], 0.4, Math.min(0.09, 0.05 * size[i]), 0.16);
        }
        age[i] = lasts[i];
      }
      const t = age[i] / lasts[i];
      if (t >= 1) {
        at[k + 1] = -1e5;
        look[i * 4 + 1] = 0;
        continue;
      }
      live++;
      look[i * 4] = size[i] * (mist ? 1 + 2.2 * t : 0.75 + 0.7 * t);
      look[i * 4 + 1] = solid[i] * (mist ? (1 - t) ** 1.5 * Math.min(1, t * 9) : 1 - t * t);
    }
    this.live = live;
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aLook.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}

/** Where splashes go: what's on screen, if there is one (Waters.tsx) */
export const sprayed = { to: null as Spray | null, /** the columns that come up a moment after */ due: [] as { at: number; x: number; y: number; z: number; speed: number; size: number }[] };
const jig = () => Math.random() - 0.5;
/** one of the sprites with drops in */
const any = () => (Math.random() < 0.3 ? 0 : Math.random() < 0.6 ? 1 : 2) as Drop;

/** Something `size` metres across gone in at `speed` m/s, going (vx, vz) over the water */
export function splash(x: number, y: number, z: number, speed: number, size: number, vx = 0, vz = 0, quiet = false) {
  const hard = Math.min(1, speed / 16);
  const big = Math.min(1, size / 3);
  if (!quiet && speed > 0.8) sfx('splash', x, y, z, Math.min(1.6, 0.12 + hard * 0.8 + big * 0.5 * Math.min(1, speed / 6)));
  water.ripples?.poke(x, z, Math.max(0.5, size * 0.6), Math.min(0.85, 0.05 + speed * 0.045 + size * 0.03), Math.min(1, 0.25 + speed * 0.09));
  const s = sprayed.to;
  if (!s || speed < 0.6) return;
  // the crown: thrown up and out all round, forward the most if it was going that way
  const n = Math.round(Math.min(300, 14 + speed * 12 * (0.5 + size * 0.7)));
  const up = Math.min(10, 1.2 + speed * 0.5);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const [c, q] = [Math.cos(a), Math.sin(a)];
    const r = size * (0.35 + 0.25 * Math.random());
    const out = (0.25 + 0.75 * Math.random()) * Math.min(5.5, 0.6 + speed * 0.25);
    const rise = up * (0.35 + 0.65 * Math.random());
    s.emit(x + c * r, y + 0.03, z + q * r, c * out + vx * 0.35, rise, q * out + vz * 0.35, (0.14 + 0.36 * Math.random() ** 1.6 * (0.45 + hard)) * (0.6 + big), 1, 0.5 + rise * 0.21, any(), y);
  }
  for (let i = 0, m = Math.round(3 + 9 * hard + 5 * big); i < m && speed > 2; i++) s.emit(x + jig() * size, y + 0.25, z + jig() * size, jig() * 2 + vx * 0.2, 0.6 + Math.random() * up * 0.32, jig() * 2 + vz * 0.2, size * 0.5 + 0.6 + hard * 1.1, 0.4, 0.8 + Math.random() * 0.8, MIST, y - 1);
  // …and as the hole it left shuts, a column straight up
  if (speed > 3.5) sprayed.due.push({ at: sim.time + 0.16 + 0.018 * speed, x, y, z, speed, size });
}

/** A gout of spray, thrown `(vx, vy, vz)`: `much` of it (1 about a bucketful a frame), as wide as `wide` */
export function spray(x: number, y: number, z: number, vx: number, vy: number, vz: number, much: number, wide = 0.25, size = 0.3) {
  const s = sprayed.to;
  if (!s) return;
  let n = much * 4;
  for (; n > 0; n--) {
    if (n < 1 && Math.random() > n) break;
    const f = 0.7 + 0.6 * Math.random();
    s.emit(x + jig() * wide * 2, y, z + jig() * wide * 2, vx * f + jig() * 1.4, vy * f + jig() * 0.5, vz * f + jig() * 1.4, size * (0.75 + 1.3 * Math.random()), 0.72, 0.35 + Math.max(0, vy) * 0.2, any(), y - 0.12);
  }
  if (Math.random() < 0.3 * much) s.emit(x, y + 0.15, z, vx * 0.55, vy * 0.5, vz * 0.55, size * 4 + 0.5, 0.3, 0.9, MIST, y - 1);
}

/** The columns that are due */
export function stepSplashes() {
  const { due, to } = sprayed;
  for (let i = due.length - 1; i >= 0; i--) {
    const d = due[i];
    if (d.at > sim.time) continue;
    due.splice(i, 1);
    if (!to || levelAt(d.x, d.z) === null) continue;
    const up = Math.min(11, 1.4 + d.speed * 0.5);
    for (let k = 0, n = Math.round(8 + 26 * Math.min(1, d.speed / 14) * Math.min(1.4, 0.4 + d.size)); k < n; k++) {
      const f = Math.random();
      to.emit(d.x + jig() * 0.3 * d.size, d.y, d.z + jig() * 0.3 * d.size, jig() * 0.9, up * (0.35 + 0.65 * f), jig() * 0.9, (0.16 + 0.26 * (1 - f)) * (0.6 + 0.4 * d.size), 0.9, 0.6 + up * 0.17, f > 0.5 ? 0 : 1, d.y);
    }
    water.ripples?.poke(d.x, d.z, Math.max(0.45, d.size * 0.4), -Math.min(0.5, 0.03 * d.speed + 0.05), 0.4);
  }
}
