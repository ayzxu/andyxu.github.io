/* carFlames — what a sports car leaves in the air: flames from its pipes while
   the turbo's on and a pop of them with each change up, white smoke off a
   tyre that's spinning or sliding, and the streaks that rush past you at
   speed. Each is one mesh, its movement worked out on the graphics card;
   CarFx.tsx says when and how much. */

import * as THREE from 'three';

/* --- Flames ------------------------------------------------------------------------- */

/** A tongue of flame out of each pipe: a teardrop that thins to nothing at
    its edges, brightest at the root */
export class Flames {
  readonly mesh: THREE.InstancedMesh;
  private readonly heat: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly scale = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private n = 0;

  constructor(most = 8) {
    // a teardrop lying along −z, a unit long, fattest a fifth of the way down
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      profile.push(new THREE.Vector2(Math.max(0.0001, 0.62 * Math.sqrt(Math.max(0, t < 0.18 ? 0.55 + 0.45 * Math.sin((t / 0.18) * Math.PI * 0.5) : 1)) * (t < 0.18 ? 1 : Math.max(0, 1 - (t - 0.18) / 0.82) ** 0.8)), t));
    }
    const g = new THREE.LatheGeometry(profile, 12).rotateX(-Math.PI / 2);
    // (each layer of it: a pale one inside a coloured one)
    this.heat = new THREE.InstancedBufferAttribute(new Float32Array(most * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('heat', this.heat);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      toneMapped: false,
      vertexShader: `
        attribute vec4 heat;
        varying vec4 vHeat;
        varying float vAlong;
        varying float vFace;
        void main() {
          vHeat = heat;
          vAlong = -position.z;
          vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2]))));
          vFace = abs(dot(n, normalize(-at.xyz)));
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: `
        varying vec4 vHeat;
        varying float vAlong;
        varying float vFace;
        void main() {
          float a = pow(vFace, 1.6) * pow(clamp(1.0 - vAlong, 0.0, 1.0), 0.9) * smoothstep(-0.02, 0.06, vAlong);
          gl_FragColor = vec4(vHeat.rgb * a * vHeat.a, 1.0);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, this.material, most * 2);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.noAO = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  begin() {
    this.n = 0;
  }

  /** A flame out of a pipe (its matrix looks along the car, +z ahead):
      `long` metres and `wide` across, `colour`, this bright */
  put(pipe: THREE.Matrix4, long: number, wide: number, colour: THREE.Color, bright: number) {
    if (this.n + 2 > this.heat.count || long < 0.02) return;
    for (const inner of [false, true]) {
      const i = this.n++;
      this.scale.makeScale(wide * (inner ? 0.5 : 1), wide * (inner ? 0.5 : 1), long * (inner ? 0.62 : 1));
      this.mesh.setMatrixAt(i, this.m.multiplyMatrices(pipe, this.scale));
      if (inner) this.heat.setXYZW(i, 0.75 + colour.r * 0.25, 0.8 + colour.g * 0.2, 1, bright * 1.3);
      else this.heat.setXYZW(i, colour.r, colour.g, colour.b, bright);
    }
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.heat.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }
}

/* --- Smoke -------------------------------------------------------------------------- */

const PUFFS = 180;

/** Soft puffs that swell, drift up and thin away */
export class TyreSmoke {
  readonly points: THREE.Points;
  private readonly from: THREE.BufferAttribute;
  private readonly going: THREE.BufferAttribute;
  /** when it was let go, seconds it lasts, metres across at the end, how thick */
  private readonly puff: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private next = 0;
  private until = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    const attr = (n: number, fill: number) => new THREE.BufferAttribute(new Float32Array(PUFFS * n).fill(fill), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', (this.from = attr(3, 0)));
    g.setAttribute('going', (this.going = attr(3, 0)));
    g.setAttribute('puff', (this.puff = attr(4, -1e4)));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { now: { value: 0 }, tall: { value: 800 }, tone: { value: new THREE.Color('#ffffff') } },
      vertexShader: `
        attribute vec3 going;
        attribute vec4 puff;
        uniform float now;
        uniform float tall;
        varying float vThick;
        varying float vTurn;
        void main() {
          float age = now - puff.x;
          float k = age / max(puff.y, 0.001);
          vThick = 0.0;
          vTurn = puff.x * 37.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          if (k >= 0.0 && k < 1.0) {
            // (blown along, slowing as it goes, and rising)
            vec3 at = position + going * (1.0 - exp(-age * 2.2)) / 2.2 + vec3(0.0, 0.35 * age, 0.0);
            vec4 eye = viewMatrix * vec4(at, 1.0);
            float wide = puff.z * (0.25 + 0.75 * sqrt(k));
            gl_Position = projectionMatrix * eye;
            gl_PointSize = min(420.0, tall * projectionMatrix[1][1] * 0.5 * wide / max(0.2, -eye.z));
            vThick = puff.w * (1.0 - k) * (1.0 - k) * smoothstep(0.0, 0.08, k) * smoothstep(0.8, 3.0, -eye.z);
          }
        }`,
      fragmentShader: `
        uniform vec3 tone;
        varying float vThick;
        varying float vTurn;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = dot(p, p);
          if (r > 1.0 || vThick < 0.004) discard;
          // (lumpy, each its own way round)
          float a = atan(p.y, p.x) + vTurn;
          float lump = 0.82 + 0.18 * sin(a * 3.0) * sin(a * 5.0 + 1.3);
          float soft = pow(1.0 - r, 1.4) * lump;
          gl_FragColor = vec4(tone * (0.9 + 0.1 * -p.y), vThick * soft);
        }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.userData.noAO = true;
    this.points.visible = false;
  }

  emit(now: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, wide: number, thick: number) {
    const i = this.next;
    this.next = (i + 1) % PUFFS;
    this.from.setXYZ(i, x, y, z);
    this.going.setXYZ(i, vx, vy, vz);
    this.puff.setXYZW(i, now, life, wide, thick);
    this.until = Math.max(this.until, now + life);
    this.from.needsUpdate = this.going.needsUpdate = this.puff.needsUpdate = true;
  }

  /** `bright`: how light it is out; `tall`: the picture's height, in its own pixels */
  frame(now: number, bright: number, tall: number) {
    this.points.visible = now < this.until;
    this.material.uniforms.now.value = now;
    this.material.uniforms.tall.value = tall;
    this.material.uniforms.tone.value.setRGB(bright, bright, bright * 1.02);
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/* --- Streaks ------------------------------------------------------------------------ */

const STREAKS = 90;

/** Thin streaks rushing at you out of the distance and past the edges of
    the view. They hang off the camera, and never cross the middle, where
    you're looking. */
export class Streaks {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private gone = 0;

  constructor() {
    const pos: number[] = [];
    const seed: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < STREAKS; i++) {
      const a = (i * 0.61803 + 0.13) % 1;
      const b = (i * 0.75488 + 0.41) % 1;
      const c = (i * 0.56984 + 0.77) % 1;
      const n = i * 4;
      // (x: which side of the streak; y: which end)
      for (const [x, y] of [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ]) {
        pos.push(x, y, 0);
        seed.push(a, b, c);
      }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 3));
    g.setIndex(idx);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      uniforms: { gone: { value: 0 }, streak: { value: 3 }, amount: { value: 0 }, tint: { value: new THREE.Color('#ffffff') } },
      vertexShader: `
        attribute vec3 seed;
        uniform float gone;
        uniform float streak;
        uniform float amount;
        varying float vShow;
        varying float vSide;
        void main() {
          float deep = 46.0;
          float turn = seed.x * 6.2832;
          float out_ = 2.6 + 6.5 * seed.y;
          // nearer and nearer, and round again
          float z = -deep * fract(seed.z - gone * (0.8 + 0.4 * seed.y) / deep) - 0.6;
          float back = z - position.y * streak * (0.6 + 0.8 * seed.z);
          vec2 dir = vec2(cos(turn), sin(turn));
          vec2 side = vec2(-dir.y, dir.x) * position.x * 0.011 * (1.0 + 0.8 * seed.y);
          vec3 at = vec3(dir * out_ + side, back);
          gl_Position = projectionMatrix * vec4(at, 1.0);
          // nothing in the middle of the view, nor in the far distance
          vec2 edge = gl_Position.xy / max(gl_Position.w, 0.001);
          float off = length(edge * vec2(0.9, 1.0));
          vShow = step(seed.z * 0.92 + 0.04, amount) * smoothstep(0.42, 1.0, off) * smoothstep(-deep, -deep * 0.55, z) * (1.0 - position.y);
          vSide = position.x;
        }`,
      fragmentShader: `
        uniform vec3 tint;
        varying float vShow;
        varying float vSide;
        void main() {
          float a = vShow * (1.0 - vSide * vSide);
          if (a < 0.004) discard;
          gl_FragColor = vec4(tint, a * 0.5);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
  }

  /** `amount` 0…1 of them, going by at `v` m/s */
  frame(camera: THREE.Camera, amount: number, v: number, night: number, dt: number) {
    this.mesh.visible = amount > 0.01;
    if (!this.mesh.visible) return;
    this.gone = (this.gone + v * dt) % 4600;
    const u = this.material.uniforms;
    u.gone.value = this.gone;
    u.streak.value = 1.2 + v * 0.06;
    u.amount.value = amount;
    const k = 1 - 0.55 * night;
    u.tint.value.setRGB(k, k, k * 1.04);
    this.mesh.matrix.copy(camera.matrixWorld);
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
