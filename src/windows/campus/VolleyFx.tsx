/* VolleyFx — the volleyball's show, drawn: the net (LawnProps.tsx hands it
   the net's own geometry) breathing in the breeze and shaken when it's hit,
   a white streak behind a fast ball, blades of grass thrown up where
   something lands on them (confetti, when you've won), and the mark on their
   side where the ball you're about to hit would come down. What happened,
   and how it looks a moment on, is volleyShow.ts's. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Contrail } from './contrail';
import { VOLLEY, volleyNetAt, type LawnCourt } from './lawn';
import { pitchLocal, pitchWorld } from './pitches';
import { groundAt } from './world';
import { volley } from './volleyGame';
import { NET_STILL, netBreeze, netShake, show, type Burst } from './volleyShow';

/** A net's points at rest, and where each is on it: along it, and down it (0 the tape … 1 the bottom) */
type Hung = { geo: THREE.BufferGeometry; rest: Float32Array; v: Float32Array; q: Float32Array };

const SPAN = VOLLEY.hv + VOLLEY.poleOut;

function hang(c: LawnCourt, geo: THREE.BufferGeometry): Hung {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  const n = pos.count;
  const v = new Float32Array(n);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    v[i] = pitchLocal(c, pos.getX(i), pos.getZ(i))[1];
    q[i] = Math.max(0, Math.min(1, (groundAt(pos.getX(i), pos.getZ(i)) + volleyNetAt(v[i]) - pos.getY(i)) / VOLLEY.netDepth));
  }
  return { geo, rest: Float32Array.from(pos.array as Float32Array), v, q };
}

/** The most bits in the air at once */
const BITS = 220;
const GREENS = ['#4f8a34', '#6aa544', '#83bb55', '#3f7429', '#8a7a4a'];
const PAPERS = ['#ffcf3a', '#e8253b', '#3d7bd8', '#ffffff', '#36b37e', '#ff7ac8'];

/** Grass and paper: a pool of little blades, each flying, turning and shrinking away */
class Bits {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo = new THREE.PlaneGeometry(1, 1);
  private readonly mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
  private readonly p = new Float32Array(BITS * 3);
  private readonly vel = new Float32Array(BITS * 3);
  private readonly rot = new Float32Array(BITS * 3);
  private readonly spin = new Float32Array(BITS * 3);
  private readonly life = new Float32Array(BITS);
  private readonly span = new Float32Array(BITS).fill(1);
  private readonly floor = new Float32Array(BITS);
  private readonly paper = new Uint8Array(BITS);
  private next = 0;
  private live = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly at = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, BITS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.noAO = true;
    this.mesh.setColorAt(0, this.tint.set('#ffffff'));
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < BITS; i++) this.mesh.setMatrixAt(i, this.m);
  }

  burst(b: Burst) {
    const r = Math.random;
    for (let k = 0; k < b.n; k++) {
      const i = this.next;
      this.next = (i + 1) % BITS;
      const j = i * 3;
      const a = r() * Math.PI * 2;
      const out = b.up * (b.paper ? 0.25 + 0.45 * r() : 0.2 + 0.6 * r());
      this.p[j] = b.x + Math.cos(a) * 0.08;
      this.p[j + 1] = b.y + 0.02;
      this.p[j + 2] = b.z + Math.sin(a) * 0.08;
      this.vel[j] = Math.cos(a) * out + b.dx * (0.4 + 0.6 * r());
      this.vel[j + 1] = b.up * (0.45 + 0.75 * r());
      this.vel[j + 2] = Math.sin(a) * out + b.dz * (0.4 + 0.6 * r());
      for (let c = 0; c < 3; c++) {
        this.rot[j + c] = r() * 6.3;
        this.spin[j + c] = (r() - 0.5) * (b.paper ? 16 : 26);
      }
      this.paper[i] = b.paper ? 1 : 0;
      this.span[i] = this.life[i] = b.paper ? 3.2 + 1.4 * r() : 0.7 + 0.6 * r();
      this.floor[i] = groundAt(b.x, b.z) + 0.015;
      const from = b.paper ? PAPERS : GREENS;
      this.mesh.setColorAt(i, this.tint.set(from[Math.floor(r() * from.length)]));
    }
    this.live = 1;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  step(dt: number) {
    if (!this.live) return;
    let any = 0;
    for (let i = 0; i < BITS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      const paper = this.paper[i] === 1;
      // (light things: the air stops them, then they flutter down)
      const drag = Math.exp(-dt * (paper ? 1.9 : 1.6));
      this.vel[j] *= drag;
      this.vel[j + 2] *= drag;
      this.vel[j + 1] = this.vel[j + 1] * drag - (paper ? 2.9 : 9.8) * dt;
      for (let c = 0; c < 3; c++) {
        this.p[j + c] += this.vel[j + c] * dt;
        this.rot[j + c] += this.spin[j + c] * dt;
      }
      if (this.p[j + 1] < this.floor[i] && this.vel[j + 1] < 0) {
        this.p[j + 1] = this.floor[i];
        this.vel[j] = this.vel[j + 1] = this.vel[j + 2] = 0;
        this.spin[j] = this.spin[j + 1] = this.spin[j + 2] = 0;
      }
      const f = Math.max(0, this.life[i] / this.span[i]);
      const k = Math.min(1, f * 3.5);
      if (f > 0) any = 1;
      this.at.set(this.p[j], this.p[j + 1], this.p[j + 2]);
      this.q.setFromEuler(this.e.set(this.rot[j], this.rot[j + 1], this.rot[j + 2]));
      this.s.set((paper ? 0.055 : 0.016) * k, (paper ? 0.08 : 0.085) * k, 1);
      this.mesh.setMatrixAt(i, this.m.compose(this.at, this.q, this.s));
    }
    this.live = any;
    this.mesh.visible = any === 1;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}

/** The mark: a ring with four ticks into it and a dot at its heart, flat, a metre across */
function markGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const ring = (r0: number, r1: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const b = a0 + ((a1 - a0) * (i + 1)) / n;
      const p = (r: number, t: number) => [Math.cos(t) * r, 0, -Math.sin(t) * r];
      pos.push(...p(r0, a), ...p(r1, a), ...p(r1, b), ...p(r0, a), ...p(r1, b), ...p(r0, b));
    }
  };
  ring(0.43, 0.5, 0, Math.PI * 2, 40);
  for (let k = 0; k < 4; k++) ring(0.24, 0.5, (k * Math.PI) / 2 - 0.05, (k * Math.PI) / 2 + 0.05, 1);
  ring(0, 0.07, 0, Math.PI * 2, 14);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export function VolleyFx({ court, net, tape }: { court: LawnCourt; net: THREE.BufferGeometry; tape: THREE.BufferGeometry }) {
  const kit = useMemo(() => {
    const [x0, z0] = pitchWorld(court, 0, 0);
    const [x1, z1] = pitchWorld(court, 1, 0);
    return { ux: x1 - x0, uz: z1 - z0, hung: [hang(court, net), hang(court, tape)] };
  }, [court, net, tape]);
  const fx = useMemo(() => {
    const trail = new Contrail(22, '#dfe9ff');
    const bits = new Bits();
    const markGeo = markGeometry();
    const markMat = new THREE.MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const mark = new THREE.Mesh(markGeo, markMat);
    mark.visible = false;
    mark.renderOrder = 3;
    mark.userData.noAO = true;
    return { trail, bits, markGeo, markMat, mark };
  }, []);
  useEffect(
    () => () => {
      fx.trail.dispose();
      fx.bits.dispose();
      fx.markGeo.dispose();
      fx.markMat.dispose();
    },
    [fx],
  );

  useFrame(({ camera, clock }, dt) => {
    // the net: only drawn moving when there's someone near enough to see it
    const far = Math.hypot(camera.position.x - court.x, camera.position.z - court.z);
    if (far < 40) {
      const time = clock.elapsedTime;
      const shaken = show.net.t < NET_STILL;
      for (const h of kit.hung) {
        const pos = h.geo.getAttribute('position') as THREE.BufferAttribute;
        const a = pos.array as Float32Array;
        for (let i = 0; i < h.v.length; i++) {
          const d = netBreeze(time, h.v[i], h.q[i], SPAN) + (shaken ? netShake(show.net, h.v[i], h.q[i], SPAN) : 0);
          a[i * 3] = h.rest[i * 3] + kit.ux * d;
          a[i * 3 + 2] = h.rest[i * 3 + 2] + kit.uz * d;
        }
        pos.needsUpdate = true;
      }
    }
    // the streak
    const b = volley.ball;
    if (b) fx.trail.push(b.x, b.y, b.z, volley.on ? show.fast * (1 - volley.fx.hot) * 0.7 : 0);
    fx.trail.update(camera.position, 0.15);
    // the grass
    for (const n of show.bursts) if (far < 60) fx.bits.burst(n);
    show.bursts.length = 0;
    fx.bits.step(Math.min(dt, 0.05));
    // the mark
    const aim = show.aim;
    fx.mark.visible = volley.on && aim.k > 0.01;
    if (fx.mark.visible) {
      const lift = Math.max(aim.y, groundAt(aim.x + 0.5, aim.z), groundAt(aim.x - 0.5, aim.z), groundAt(aim.x, aim.z + 0.5), groundAt(aim.x, aim.z - 0.5));
      fx.mark.position.set(aim.x, lift + 0.05, aim.z);
      fx.mark.rotation.y = clock.elapsedTime * 0.9;
      const s = 1.15 + 0.5 * (1 - aim.k) + 0.06 * Math.sin(clock.elapsedTime * 6);
      fx.mark.scale.set(s, 1, s);
      fx.markMat.opacity = 0.9 * aim.k;
    }
  });

  return (
    <>
      <primitive object={fx.trail.mesh} />
      <primitive object={fx.bits.mesh} />
      <primitive object={fx.mark} />
    </>
  );
}
