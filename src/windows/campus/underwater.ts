/* underwater — what it looks like from under the surface: green and close, the
   light coming down in shafts and dancing on the bottom, bubbles going up,
   the surface a bright round window overhead. It's a shell of murk round your
   eyes, and a floor of sand (the world only has the beds near its shores), both
   there only while your eyes are under. */

import * as THREE from 'three';
import type { Lighting } from './graphics';
import { surfaceAt, waterAt } from './water';
import { outskirts } from './outskirts';

const MURK = { sea: new THREE.Color('#0b4a52'), river: new THREE.Color('#2b4433'), dark: new THREE.Color('#02090c') };
/** how far you can see down there (m) */
const CLEAR = 26;
const BUBBLES = 140;

export const underNow = {
  /** how far under your eyes are (m), less than none out of it */
  deep: -1,
};

export class Underwater {
  readonly group = new THREE.Group();
  private readonly shell: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly bed: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly bubbles: THREE.Points;
  private readonly rise = new Float32Array(BUBBLES * 4);
  private readonly murk = new THREE.Color();
  private sunk = { x: NaN, z: NaN };

  constructor() {
    const shared = { uMurk: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uBright: { value: 1 }, uDeep: { value: 0 } };
    this.shell = new THREE.Mesh(
      new THREE.SphereGeometry(CLEAR * 2.2, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: shared,
        // (as near as you can see: it's in front of the sky, and of the city)
        side: THREE.BackSide,
        fog: false,
        vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vWay; void main() { vWay = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}',
        fragmentShader: `
          uniform vec3 uMurk; uniform vec3 uSun; uniform float uTime; uniform float uBright; uniform float uDeep; varying vec3 vWay;
          #include <common>
          #include <logdepthbuf_pars_fragment>
          void main() {
            #include <logdepthbuf_fragment>
            vec3 w = normalize(vWay);
            // lighter up toward the surface, and round where the sun is; and its shafts, slowly wandering
            vec3 c = uMurk * (0.42 + 0.75 * smoothstep(-0.9, 0.9, w.y));
            float toSun = max(0.0, dot(w, normalize(vec3(uSun.x, max(0.35, uSun.y), uSun.z))));
            c += uMurk * pow(toSun, 5.0) * 1.3 * uBright;
            float round = atan(w.x, w.z);
            float shaft = sin(round * 17.0 + uTime * 0.23) * sin(round * 7.0 - uTime * 0.17) * 0.5 + 0.5;
            c += uMurk * pow(shaft, 4.0) * 0.6 * smoothstep(-0.15, 0.6, w.y) * uBright * exp(-uDeep * 0.12);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.bed = new THREE.Mesh(
      new THREE.PlaneGeometry(76, 76, 38, 38).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uEye: { value: new THREE.Vector3() } },
        fog: false,
        vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at;\n#include <logdepthbuf_vertex>\n}',
        fragmentShader: `
          uniform vec3 uMurk; uniform vec3 uEye; uniform float uTime; uniform float uBright; varying vec3 vAt;
          #include <common>
          #include <logdepthbuf_pars_fragment>
          float h(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
          float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
          // between two moving points nearest to here: how close to the line down the middle of them
          float web(vec2 p, float t) {
            vec2 i = floor(p), f = fract(p);
            float a = 9.0, b = 9.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              vec2 g = vec2(float(x), float(y));
              vec2 r = vec2(h(i + g), h(i + g + 17.3));
              float d = length(g + 0.5 + 0.42 * sin(t + 6.283 * r) - f);
              if (d < a) { b = a; a = d; } else if (d < b) b = d;
            }
            return exp(-(b - a) * (b - a) * 90.0) + 0.25 * exp(-(b - a) * 5.0);
          }
          void main() {
            #include <logdepthbuf_fragment>
            vec2 p = mod(vAt.xz, 4096.0);
            vec3 sand = vec3(0.30, 0.27, 0.19) * (0.62 + 0.3 * n(p * 0.35) + 0.2 * n(p * 3.1) + 0.12 * sin(p.x * 5.0 + 4.0 * n(p * 0.6)));
            sand = mix(sand, vec3(0.055, 0.085, 0.045), smoothstep(0.58, 0.75, n(p * 0.22 + 9.0)));
            // the light through the waves: a net of bright threads, always shifting
            float far = length(vAt - uEye);
            float net = web(p * 0.95 + 0.25 * n(p * 0.5 + uTime * 0.2), uTime * 0.8) * 0.65 + web(p * 1.7 + 7.0, uTime * 1.1 + 3.0) * 0.45;
            sand *= 0.7 + 2.1 * net * uBright * exp(-far * 0.05);
            vec3 c = mix(uMurk * 0.78, sand * (0.5 + uMurk * 7.0), exp(-far * 0.085));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BUBBLES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.bubbles = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfeee9', size: 0.035, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    for (let i = 0; i < BUBBLES; i++) this.rise.set([(Math.random() - 0.5) * 18, Math.random() * 12 - 6, (Math.random() - 0.5) * 18, 0.25 + Math.random() * 0.6], i * 4);
    for (const o of [this.shell, this.bed, this.bubbles]) {
      o.frustumCulled = false;
      o.userData.noAO = true;
      o.userData.noMirror = true;
      this.group.add(o);
    }
    this.group.visible = false;
  }

  /** Whether the water at a place is the bay's own (drawn by its one sheet) */
  seaAt(x: number, z: number, level: number) {
    const w = outskirts.worlds.find((o) => o.sea !== null && x >= o.bounds.minX && x <= o.bounds.maxX && z >= o.bounds.minZ && z <= o.bounds.maxZ);
    return !!w && w.sea !== null && Math.abs(level - w.sea) < 0.5;
  }

  update(camera: THREE.PerspectiveCamera, scene: THREE.Scene, light: Lighting | null, modern: boolean, time: number) {
    const { x, y, z } = camera.position;
    const top = y < 60 || underNow.deep > 0 ? surfaceAt(x, z) : null;
    underNow.deep = top === null ? -1 : top - y;
    const on = underNow.deep > 0;
    this.group.visible = on && modern;
    if (!on || !light) return;
    const w = waterAt(x, z);
    const day = Math.max(0.06, 1 - light.night) * Math.min(1, 0.4 + light.lightIntensity * 0.18);
    this.murk.copy(w && !w.sea ? MURK.river : MURK.sea).lerp(MURK.dark, Math.min(0.82, underNow.deep * 0.045)).multiplyScalar(day);
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(this.murk).multiplyScalar(modern ? 0.78 : 1);
      fog.near = 0.5;
      fog.far = CLEAR;
    }
    const u = this.shell.material.uniforms;
    u.uMurk.value.copy(this.murk);
    u.uSun.value.copy(light.light);
    u.uTime.value = time % 4096;
    u.uBright.value = day;
    u.uDeep.value = underNow.deep;
    this.shell.position.copy(camera.position);
    this.bed.material.uniforms.uEye.value.copy(camera.position);
    // the bottom, where it is round here
    const [bx, bz] = [Math.round(x / 4) * 4, Math.round(z / 4) * 4];
    if (bx !== this.sunk.x || bz !== this.sunk.z) {
      this.sunk = { x: bx, z: bz };
      this.bed.position.set(bx, 0, bz);
      const at = this.bed.geometry.attributes.position;
      const level = w?.level ?? 0;
      for (let i = 0; i < at.count; i++) {
        const o = waterAt(bx + at.getX(i), bz + at.getZ(i));
        at.setY(i, (o ? o.bed : level + 1) - 0.12);
      }
      at.needsUpdate = true;
    }
    const b = this.bubbles.geometry.attributes.position;
    for (let i = 0; i < BUBBLES; i++) {
      const k = i * 4;
      const r = this.rise;
      const wrap = (v: number, c: number) => c + ((((v - c + 9) % 18) + 18) % 18) - 9;
      const up = ((((r[k + 1] + time * r[k + 3]) % 12) + 12) % 12) - 6;
      b.setXYZ(i, wrap(r[k] + 0.12 * Math.sin(time * 2 + i), x) - 0, Math.min(y + up, y + underNow.deep - 0.05), wrap(r[k + 2] + 0.12 * Math.cos(time * 1.7 + i), z));
    }
    b.needsUpdate = true;
  }

  dispose() {
    for (const o of [this.shell, this.bed]) {
      o.geometry.dispose();
      o.material.dispose();
    }
    this.bubbles.geometry.dispose();
    (this.bubbles.material as THREE.Material).dispose();
  }
}
