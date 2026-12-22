/* burning — fire and smoke: puffs that swell and turn over as they rise,
   each hot to begin with (or not) and cooling from white through yellow and
   orange to black smoke, lit by the sun on one side. One buffer of them,
   let go of and forgotten: the graphics card works out where each has got
   to. Drawn so that what's burning adds light and what's smoke covers. */

import * as THREE from 'three';

const PUFFS = 720;

/** Lumps and wisps, the same whichever way it's tiled */
function lumps(): THREE.DataTexture {
  const S = 64;
  const grid = (n: number, seed: number) => {
    let s = seed;
    const v = Array.from({ length: n * n }, () => (s = (s * 16807) % 2147483647) / 2147483647);
    return (x: number, y: number) => {
      const fx = (x / S) * n;
      const fy = (y / S) * n;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const u = fx - x0;
      const w = fy - y0;
      const a = u * u * (3 - 2 * u);
      const b = w * w * (3 - 2 * w);
      const at = (i: number, j: number) => v[(((y0 + j) % n) * n + ((x0 + i) % n)) | 0];
      return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
    };
  };
  const o = [grid(4, 11), grid(8, 29), grid(16, 53)];
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = o[0](x, y) * 0.5 + o[1](x, y) * 0.32 + o[2](x, y) * 0.18;
      data.fill(Math.round(Math.min(1, Math.max(0, (v - 0.2) * 1.65)) * 255), (y * S + x) * 4, (y * S + x) * 4 + 4);
    }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export type Puff = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** seconds before it's there, and that it lasts */
  after?: number;
  life: number;
  /** metres across, at first and at the end */
  from: number;
  to: number;
  /** how hot it starts (0 only smoke … 1), and how soon it's cold (of its life) */
  heat?: number;
  cools?: number;
  /** how light the smoke is (0 soot … 1 steam), and how thick, 0 … 1 */
  shade: number;
  thick: number;
  /** m/s it rises at, once it's lost what it was thrown with */
  rise?: number;
  /** the ground under it, which it fades into */
  floor: number;
};

export class Burning {
  readonly mesh: THREE.Mesh;
  private readonly a: Record<'from' | 'going' | 'puff' | 'look' | 'more', THREE.InstancedBufferAttribute>;
  private readonly material: THREE.ShaderMaterial;
  private readonly map = lumps();
  private next = 0;
  private until = 0;
  private dirty = false;

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.instanceCount = PUFFS;
    const attr = (n: number, fill = 0) => new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * n).fill(fill), n).setUsage(THREE.DynamicDrawUsage);
    this.a = { from: attr(4), going: attr(4), puff: attr(4, -1e4), look: attr(4), more: attr(2) };
    for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, v);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { now: { value: 0 }, lumps: { value: this.map }, sun: { value: new THREE.Vector3(0, 1, 0) }, lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, bright: { value: 1 } },
      vertexShader: `
        attribute vec4 from;   // where, and how fast it rises
        attribute vec4 going;  // which way, and its own number
        attribute vec4 puff;   // when, how long, how wide at first and at the end
        attribute vec4 look;   // heat, how soon it cools, shade, thickness
        attribute vec2 more;   // the ground
        uniform float now;
        varying vec2 vP;
        varying vec4 vLook;
        varying float vK;
        varying float vSeed;
        varying float vUp;
        varying vec2 vTurn;
        void main() {
          float age = now - puff.x;
          float k = age / max(puff.y, 0.001);
          vK = k;
          vLook = look;
          vSeed = going.w;
          vP = position.xy;
          if (k < 0.0 || k >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vUp = 0.0;
            vTurn = vec2(1.0, 0.0);
            return;
          }
          float slow = 1.0 - exp(-age * 2.6);
          vec3 at = from.xyz + going.xyz * slow / 2.6 + vec3(0.0, from.w * (age - slow / 2.6), 0.0);
          float wide = mix(puff.z, puff.w, 1.0 - (1.0 - k) * (1.0 - k)) * 0.5;
          float a = going.w * 6.283 + (going.w - 0.5) * age * 1.4;
          vTurn = vec2(cos(a), sin(a));
          vec4 eye = viewMatrix * vec4(at, 1.0);
          // (not a wall of it across your face)
          vLook.w *= smoothstep(0.2, 1.6 + wide * 0.4, -eye.z);
          eye.xy += position.xy * wide;
          vUp = at.y + position.y * wide * 0.9 - more.x;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        uniform sampler2D lumps;
        uniform vec3 sun;
        uniform vec3 lit;
        uniform vec3 shade;
        uniform float bright;
        varying vec2 vP;
        varying vec4 vLook;
        varying float vK;
        varying float vSeed;
        varying float vUp;
        varying vec2 vTurn;
        void main() {
          float r = dot(vP, vP);
          if (r > 1.0 || vK < 0.0 || vK >= 1.0) discard;
          vec2 q = vec2(vP.x * vTurn.x - vP.y * vTurn.y, vP.x * vTurn.y + vP.y * vTurn.x);
          float n = texture2D(lumps, q * 0.32 + vec2(vSeed * 7.3, vSeed * 3.1 - vK * 0.22)).r;
          float m = texture2D(lumps, q * 0.75 + vec2(vSeed * 1.7 + vK * 0.15, vSeed * 9.2)).r;
          float body = n * 0.65 + m * 0.35;
          // thick in the middle, ragged at the edge, and going to holes as it thins
          float edge = 1.0 - r;
          float d = smoothstep(0.0, 0.55, edge * 1.25 - (1.0 - body) * (0.55 + 0.75 * vK));
          d *= smoothstep(0.0, 0.06, vK) * pow(1.0 - vK, 0.8) * vLook.w * smoothstep(0.0, 0.35, vUp);
          if (d < 0.004) discard;
          // hot in the middle, and where it's thickest
          float heat = clamp(vLook.x * (1.0 - vK / max(vLook.y, 0.01)) * (0.45 + 1.1 * body) * (0.55 + 0.6 * edge), 0.0, 1.0);
          vec3 fire = vec3(1.0, 0.16, 0.02) * smoothstep(0.05, 0.4, heat) * 1.6
                    + vec3(1.0, 0.45, 0.06) * smoothstep(0.3, 0.75, heat) * 3.2
                    + vec3(1.0, 0.8, 0.42) * smoothstep(0.65, 1.0, heat) * 4.5;
          vec3 up = normalize(vec3(vP + (vec2(n, m) - 0.5) * 0.7, sqrt(max(0.05, 1.0 - r))));
          float side = 0.5 + 0.5 * dot(up, sun);
          vec3 smoke = (lit * side * side + shade) * mix(0.035, 0.75, vLook.z) * (0.75 + 0.4 * body);
          float cover = d * (1.0 - 0.75 * smoothstep(0.1, 0.6, heat));
          gl_FragColor = vec4(smoke * d * (1.0 - smoothstep(0.1, 0.5, heat)) + fire * bright * d, cover);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
  }

  puff(now: number, p: Puff) {
    const i = this.next;
    this.next = (i + 1) % PUFFS;
    const t = now + (p.after ?? 0);
    const { from, going, puff, look, more } = this.a;
    from.setXYZW(i, p.x, p.y, p.z, p.rise ?? 1);
    going.setXYZW(i, p.vx, p.vy, p.vz, Math.random());
    puff.setXYZW(i, t, p.life, p.from, p.to);
    look.setXYZW(i, p.heat ?? 0, p.cools ?? 0.6, p.shade, p.thick);
    more.setXY(i, p.floor, 0);
    this.until = Math.max(this.until, t + p.life);
    this.dirty = true;
  }

  /** `sun`: which way the light is, in the world; `lit`, `shade`: what's in it and out of it look like, white */
  frame(now: number, camera: THREE.Camera, sun: THREE.Vector3, lit: THREE.Color, shade: THREE.Color, bright: number) {
    this.mesh.visible = now < this.until;
    if (!this.mesh.visible) return;
    const u = this.material.uniforms;
    u.now.value = now;
    u.sun.value.copy(sun).transformDirection(camera.matrixWorldInverse);
    u.lit.value.copy(lit);
    u.shade.value.copy(shade);
    u.bright.value = bright;
    if (this.dirty) for (const a of Object.values(this.a)) a.needsUpdate = true;
    this.dirty = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.map.dispose();
  }
}
