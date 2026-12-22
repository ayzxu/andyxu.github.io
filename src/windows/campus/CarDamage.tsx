/* CarDamage — what's to be seen of cars being knocked about (harm.ts) and
   blown up (blasts.ts): sparks, glass and flakes of paint off a crash;
   smoke off a bonnet that's had enough, white, then black, then flames;
   and when it goes, a flash, a ball of fire that rolls up into a column of
   black smoke, bits of car trailing fire, and a burnt mark on the ground.
   (The dents themselves are drawn with the car: crumple.ts.) */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Burning } from './burning';
import { MARKED, blasts, resetBlasts, type Blast } from './blasts';
import { BLACK, SMOKES, crashes, type Harm } from './harm';
import { CAR_TYPES, LOUD_PAINTS, PAINTS, cars, type CarType } from './trafficSim';
import { carTypeOf } from './drive';
import { jack } from './carjack';
import { Particles } from './particles';
import { floorAt } from './world';
import { sfx } from './sfx';
import { sim } from './sim';
import type { PlayerState } from './runner';
import type { Lighting } from './graphics';
import type { Spec } from './vehicle';

/** How far off smoke's worth drawing (m) */
const SEEN = 320;
/** How long what's left goes on burning, and then smoking (s) */
const BURNS = 22;
const SMOULDERS = 50;

const BITS = 220;
type Bit = { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; sx: number; sy: number; sz: number; t: number; life: number; floor: number; trail: number; rest: boolean };

const MARKS = 5;
const CELLS = 14;
const WIDE = 24;

/** A burnt patch, darkest in the middle, streaked outward */
function scorchTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const px = (x / S - 0.5) * 2;
      const py = (y / S - 0.5) * 2;
      const r = Math.hypot(px, py);
      const a = Math.atan2(py, px);
      const ray = 0.5 + 0.5 * Math.sin(a * 13 + Math.sin(a * 5) * 2.2) * Math.sin(a * 29 + 1.4);
      const k = Math.max(0, 1 - r / (0.17 + 0.15 * ray)) ** 0.7 * 0.92;
      img.data[(y * S + x) * 4 + 3] = Math.round(Math.min(1, k) * 255);
    }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** A sheet that's laid over the ground round a place */
function sheet(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(WIDE, WIDE, CELLS, CELLS).rotateX(-Math.PI / 2);
}
function lay(g: THREE.BufferGeometry, x: number, y: number, z: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(-3, Math.min(3, floorAt(x + pos.getX(i), z + pos.getZ(i), y + 1).y - y)) + 0.02);
  pos.needsUpdate = true;
}

type Props = { player: React.RefObject<PlayerState>; light: React.RefObject<Lighting>; spec: Spec; modern: boolean };

export function CarDamage({ player, light, spec, modern }: Props) {
  const kit = useMemo(() => {
    const bitGeo = new THREE.BoxGeometry(1, 1, 1);
    const bitMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.35 });
    const bits = new THREE.InstancedMesh(bitGeo, bitMat, BITS);
    bits.frustumCulled = false;
    bits.castShadow = true;
    bits.count = 0;
    bits.setColorAt(0, new THREE.Color(1, 1, 1));
    const scorch = scorchTexture();
    const marks = Array.from({ length: MARKS }, () => {
      const geo = sheet();
      const burnt = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: scorch, color: '#060504', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
      const glow = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
          uniforms: { k: { value: 0 } },
          vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform float k; varying vec2 vP; void main() { float r = length(vP); float a = pow(max(0.0, 1.0 - r), 2.2) * k; gl_FragColor = vec4(vec3(1.0, 0.42, 0.1) * a, 1.0); }',
        }),
      );
      for (const m of [burnt, glow]) {
        m.visible = false;
        m.frustumCulled = false;
        m.renderOrder = 2;
        m.userData.noAO = true;
      }
      return { geo, burnt, glow, of: null as Blast | null };
    });
    return {
      bitGeo,
      bitMat,
      bits,
      scorch,
      marks,
      list: [] as Bit[],
      colours: [] as THREE.Color[],
      burning: new Burning(),
      sparks: new Particles(420, 0.07, 9),
      o: new THREE.Object3D(),
      c: new THREE.Color(),
      lit: new THREE.Color(),
      shade: new THREE.Color(),
    };
  }, []);
  useEffect(
    () => () => {
      kit.bitGeo.dispose();
      kit.bitMat.dispose();
      kit.scorch.dispose();
      for (const m of kit.marks) {
        m.geo.dispose();
        m.burnt.material.dispose();
        m.glow.material.dispose();
      }
      kit.burning.dispose();
      kit.sparks.dispose();
      crashes.length = 0;
      resetBlasts();
    },
    [kit],
  );
  const now = useRef({ t: 0, seen: null as Blast | null, hiss: 0 });
  const owed = useRef(new WeakMap<Harm, { smoke: number; fire: number; lit: boolean }>());

  useFrame(({ camera }, delta) => {
    const s = player.current;
    if (!s || sim.paused) return;
    const n = now.current;
    const dt = Math.min(delta, 0.05) * sim.rate;
    n.t += dt;
    n.hiss -= dt;
    const { burning, sparks, list, colours } = kit;
    const dim = 1 - 0.84 * (light.current?.night ?? 0);
    const rnd = (a: number) => (Math.random() - 0.5) * 2 * a;

    const bit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, colour: string, life: number, trail = 0) => {
      const b: Bit = { x, y, z, vx, vy, vz, rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6, wx: rnd(13), wy: rnd(13), wz: rnd(13), sx, sy, sz, t: 0, life, floor: floorAt(x, z, y + 0.3).y, trail, rest: false };
      if (list.length >= BITS) {
        list.shift();
        colours.push(colours.shift()!);
      }
      const i = list.push(b) - 1;
      (colours[i] ??= new THREE.Color()).set(colour);
    };

    /* a crash: sparks, and bits off it */
    for (const c of crashes) {
      const k = Math.min(1, c.hard / 20);
      const j = 1.5 + 5 * k;
      for (let i = 0; i < 6 + 34 * k; i++) sparks.emit(c.x + rnd(0.5), c.y + rnd(0.25), c.z + rnd(0.5), c.vx * 0.35 + rnd(j), 0.6 + Math.random() * (1.5 + 3.5 * k), c.vz * 0.35 + rnd(j), SPARK, modern ? 6 * Math.max(0.35, dim) : 2.5, 0.18 + Math.random() * 0.5);
      if (c.hard > 5) for (let i = 0; i < 3 + 12 * k; i++) bit(c.x + rnd(0.5), c.y + 0.2 + rnd(0.3), c.z + rnd(0.5), c.vx * 0.3 + rnd(j * 0.7), 1 + Math.random() * 3 * (0.4 + k), c.vz * 0.3 + rnd(j * 0.7), 0.03 + Math.random() * 0.05, 0.01, 0.03 + Math.random() * 0.04, '#b9d4d6', 5 + Math.random() * 3);
      if (c.hard > 8) for (let i = 0; i < 2 + 5 * k; i++) bit(c.x + rnd(0.4), c.y + rnd(0.2), c.z + rnd(0.4), c.vx * 0.3 + rnd(j * 0.6), 1 + Math.random() * 3, c.vz * 0.3 + rnd(j * 0.6), 0.08 + Math.random() * 0.22, 0.02, 0.06 + Math.random() * 0.12, i % 2 ? '#1a1b1d' : '#6d7175', 7 + Math.random() * 4);
      if (k > 0.25) burning.puff(n.t, { x: c.x, y: c.y, z: c.z, vx: c.vx * 0.2 + rnd(1), vy: 0.6, vz: c.vz * 0.2 + rnd(1), life: 0.9 + k, from: 0.4, to: 1.6 + 1.6 * k, shade: 0.55, thick: 0.28 * k + 0.08, rise: 0.3, floor: c.y - 0.6 });
    }
    crashes.length = 0;

    /* smoke and flames off whatever's damaged */
    const smoulder = (h: Harm, t: CarType, x: number, y: number, z: number, yaw: number, vx: number, vz: number) => {
      if (!h.dead && h.hp > SMOKES) return;
      if (Math.hypot(x - camera.position.x, z - camera.position.z) > SEEN) return;
      let o = owed.current.get(h);
      if (!o) owed.current.set(h, (o = { smoke: 0, fire: 0, lit: false }));
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const alight = h.fuse >= 0 && !h.dead;
      if (alight && !o.lit) {
        o.lit = true;
        sfx('ignite', x, y + 1, z);
        for (let i = 0; i < 9; i++) burning.puff(n.t, { x: x + fx * t.len * 0.32 + rnd(0.5), y: y + t.clear + t.bodyH, z: z + fz * t.len * 0.32 + rnd(0.5), vx: vx + rnd(1.5), vy: 1 + Math.random() * 2, vz: vz + rnd(1.5), life: 0.5 + Math.random() * 0.4, from: 0.5, to: 1.8, heat: 1, cools: 0.8, shade: 0.03, thick: 0.9, rise: 1.6, floor: y });
      }
      // (an engine at one end; a wreck all through)
      const [span, mid] = h.dead ? [t.len * 0.36, 0] : [t.len * 0.09, t.len * 0.33 * (1 - 0.25 * h.crush[0])];
      const spot = () => {
        const a = mid + rnd(span);
        const b = rnd(t.wid * 0.33);
        return [x + fx * a + fz * b, z + fz * a - fx * b] as const;
      };
      const top = y + t.clear + t.bodyH * (h.dead ? 0.75 : 0.95);
      const burn = h.dead ? Math.max(0, 1 - h.burnt / BURNS) : alight ? 0.55 + 0.45 * (1 - h.fuse / 5) : 0;
      const smokes = h.dead ? Math.max(0, 1 - h.burnt / SMOULDERS) : 1 - h.hp / SMOKES;
      const black = h.dead || h.hp < BLACK;
      if (burn > 0) {
        o.fire += dt * (h.dead ? 30 * burn + 4 : 34 * burn);
        while (o.fire >= 1) {
          o.fire--;
          const [px, pz] = spot();
          const big = (h.dead ? 0.8 + 1.1 * burn : 0.55 + 0.75 * burn) * (0.7 + Math.random() * 0.6);
          burning.puff(n.t, { x: px, y: top - 0.1, z: pz, vx: vx * 0.9 + rnd(0.5), vy: 0.8 + Math.random(), vz: vz * 0.9 + rnd(0.5), life: 0.45 + Math.random() * 0.45, from: big * 0.6, to: big * 1.25, heat: 0.95, cools: 0.95, shade: 0.02, thick: 0.85, rise: 2.4, floor: y });
        }
        if (n.hiss <= 0) {
          n.hiss = 0.34;
          sfx('burn', x, y + 0.8, z, burn);
        }
      }
      o.smoke += dt * (h.dead ? 3 + 9 * smokes : 5 + 13 * smokes);
      while (o.smoke >= 1) {
        o.smoke--;
        const [px, pz] = spot();
        burning.puff(n.t, {
          x: px,
          y: top,
          z: pz,
          vx: vx * 0.75 + rnd(0.35),
          vy: 0.6 + Math.random() * 0.8,
          vz: vz * 0.75 + rnd(0.35),
          after: burn > 0 ? 0.25 : 0,
          life: (black ? 2.6 : 1.7) + Math.random() * 1.2,
          from: 0.45,
          to: (black ? 2.7 : 1.7) + smokes * 0.8,
          shade: black ? 0.04 : 0.72,
          thick: (black ? 0.62 : 0.2 + 0.3 * smokes) * (h.dead ? 0.35 + 0.65 * smokes : 1),
          rise: 1.5,
          floor: y,
        });
      }
    };
    for (const c of cars) if (c.harm) smoulder(c.harm, CAR_TYPES[c.type], c.x, c.y, c.z, c.yaw, Math.sin(c.yaw) * c.speed + c.kx, Math.cos(c.yaw) * c.speed + c.kz);
    const r = jack.bike ?? s.ride;
    const own = carTypeOf(spec, null);
    if (r.harm && own >= 0 && !r.gone) smoulder(r.harm, CAR_TYPES[own], r.x, r.y, r.z, r.heading + r.slide + Math.PI, -Math.sin(r.heading) * r.speed + r.kx, -Math.cos(r.heading) * r.speed + r.kz);

    /* a new blast */
    const last = blasts[blasts.length - 1] ?? null;
    if (last && last !== n.seen) {
      let i = blasts.indexOf(n.seen as Blast) + 1;
      if (n.seen === null) i = Math.max(i, 0);
      for (; i < blasts.length; i++) {
        const b = blasts[i];
        if (b.t > 1) continue;
        const { x, z } = b;
        const y = floorAt(x, z, b.y + 0.5).y;
        // the flash, and the ball of it rolling outward and up
        burning.puff(n.t, { x, y: y + 1.6, z, vx: 0, vy: 0, vz: 0, life: 0.2, from: 5, to: 12, heat: 1.6, cools: 2, shade: 0.1, thick: 1, rise: 0, floor: y - 3 });
        for (let k = 0; k < 34; k++) {
          const a = Math.random() * Math.PI * 2;
          const up = Math.random();
          const v = 4 + Math.random() * 8.5;
          const flat = Math.sqrt(1 - up * up);
          burning.puff(n.t, { x: x + rnd(0.7), y: y + 0.9 + Math.random() * 0.6, z: z + rnd(0.7), vx: Math.cos(a) * flat * v, vy: up * v * 1.1 + 1.5, vz: Math.sin(a) * flat * v, after: Math.random() * 0.07, life: 0.75 + Math.random() * 1.1, from: 1.3, to: 3.6 + Math.random() * 2.2, heat: 1.35, cools: 0.7, shade: 0.03, thick: 0.95, rise: 2.2, floor: y });
        }
        // the smoke it turns into, climbing
        for (let k = 0; k < 26; k++) {
          const q = k / 26;
          burning.puff(n.t, { x: x + rnd(1.6), y: y + 1.5 + q * 2, z: z + rnd(1.6), vx: rnd(2.2), vy: 3 + 4 * Math.random(), vz: rnd(2.2), after: 0.25 + q * 1.6, life: 3.6 + Math.random() * 3, from: 1.8, to: 5.5 + Math.random() * 3.5, heat: k < 9 ? 0.8 : 0, cools: 0.22, shade: 0.035, thick: 0.72, rise: 2.1 + Math.random() * 1.2, floor: y });
        }
        // dust, kicked out along the ground
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * Math.PI * 2 + rnd(0.2);
          const v = 9 + Math.random() * 8;
          burning.puff(n.t, { x: x + Math.cos(a), y: y + 0.35, z: z + Math.sin(a), vx: Math.cos(a) * v, vy: 0.4, vz: Math.sin(a) * v, life: 1.1 + Math.random() * 0.9, from: 0.8, to: 3.4, shade: 0.38, thick: 0.3, rise: 0.35, floor: y });
        }
        for (let k = 0; k < 130; k++) {
          const a = Math.random() * Math.PI * 2;
          const v = 3 + Math.random() * 13;
          sparks.emit(x, y + 1, z, Math.cos(a) * v, 2 + Math.random() * 11, Math.sin(a) * v, SPARK, modern ? 7 * Math.max(0.35, dim) : 2.5, 0.5 + Math.random() * 1.3);
        }
        // and bits of car, some of them trailing fire
        const paint = [...LOUD_PAINTS, ...PAINTS][(b.seed * 20) | 0];
        for (let k = 0; k < 34; k++) {
          const a = Math.random() * Math.PI * 2;
          const v = 2.5 + Math.random() * 9;
          const big = k < 8;
          bit(x + rnd(0.8), y + 1 + Math.random() * 0.5, z + rnd(0.8), Math.cos(a) * v, 4 + Math.random() * 8.5, Math.sin(a) * v, big ? 0.35 + Math.random() * 0.5 : 0.08 + Math.random() * 0.2, big ? 0.05 : 0.03, big ? 0.3 + Math.random() * 0.4 : 0.06 + Math.random() * 0.16, k % 5 === 0 ? paint : k % 3 ? '#1c1a18' : '#3d3a37', 9 + Math.random() * 6, big ? 1 : 0);
        }
        const m = kit.marks.reduce((p, q) => ((q.of?.t ?? Infinity) > (p.of?.t ?? Infinity) ? q : p));
        m.of = b;
        lay(m.geo, x, y, z);
        for (const o of [m.burnt, m.glow]) o.position.set(x, y, z);
      }
      n.seen = last;
    }
    for (const m of kit.marks) {
      const b = m.of;
      if (b && b.t >= MARKED - 1) m.of = null;
      m.burnt.visible = m.glow.visible = !!m.of;
      if (!m.of || !b) continue;
      m.burnt.material.opacity = Math.min(1, b.t * 8) * Math.min(1, (MARKED - b.t) / 12);
      const k = 1.7 * Math.exp(-b.t * 3.2) + 0.16 * Math.max(0, 1 - b.t / BURNS) * (0.85 + 0.15 * Math.sin(n.t * 23) * Math.sin(n.t * 11));
      m.glow.visible = k > 0.01;
      m.glow.material.uniforms.k.value = k * (modern ? Math.max(0.35, dim) : 0.5);
    }

    /* the bits: thrown, bounced, lying there, gone */
    let k = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      b.t += dt;
      if (b.t >= b.life) continue;
      if (!b.rest) {
        b.vy -= 9.81 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.rx += b.wx * dt;
        b.ry += b.wy * dt;
        b.rz += b.wz * dt;
        if (b.vy < 0 && b.y < b.floor + 1.5) b.floor = floorAt(b.x, b.z, b.y + 0.4).y;
        if (b.y < b.floor + 0.02) {
          b.y = b.floor + 0.02;
          if (b.vy < -1.4) {
            b.vy *= -0.32;
            b.vx *= 0.6;
            b.vz *= 0.6;
            b.wx *= 0.6;
            b.wz *= 0.6;
          } else {
            b.rest = true;
            b.rx = b.rz = 0;
          }
        }
        if (b.trail && b.t < 1.8) {
          b.trail += dt * 26;
          while (b.trail > 1) {
            b.trail--;
            burning.puff(n.t, { x: b.x, y: b.y, z: b.z, vx: b.vx * 0.15, vy: 0.3, vz: b.vz * 0.15, life: 0.6 + Math.random() * 0.5, from: 0.35, to: 0.95, heat: 1, cools: 0.45, shade: 0.04, thick: 0.55, rise: 0.7, floor: b.floor });
          }
          b.trail += 1e-3;
        }
      }
      if (k !== i) {
        list[k] = b;
        const c = colours[k];
        colours[k] = colours[i];
        colours[i] = c;
      }
      const { o } = kit;
      const fade = Math.min(1, (b.life - b.t) * 1.5);
      o.position.set(b.x, b.y, b.z);
      o.rotation.set(b.rx, b.ry, b.rz);
      o.scale.set(b.sx * fade, b.sy * fade, b.sz * fade);
      o.updateMatrix();
      kit.bits.setMatrixAt(k, o.matrix);
      kit.bits.setColorAt(k, colours[k]);
      k++;
    }
    list.length = k;
    kit.bits.count = k;
    kit.bits.visible = k > 0;
    if (k) {
      kit.bits.instanceMatrix.needsUpdate = true;
      kit.bits.instanceColor!.needsUpdate = true;
    }
    sparks.update(dt);
    const L = light.current;
    if (L) {
      kit.lit.copy(L.lightColor).multiplyScalar(L.lightIntensity * 0.32);
      kit.shade.copy(L.hemiSky).multiplyScalar(L.hemiIntensity * 0.5 + L.envIntensity * 0.9);
      // (the eye's opened up for the dark: the same fire's as bright to it with a lot less)
      burning.frame(n.t, camera, L.light, kit.lit, kit.shade, modern ? dim : 0.45);
    }
  });

  return (
    <>
      <primitive object={kit.burning.mesh} />
      <primitive object={kit.sparks.points} />
      <primitive object={kit.bits} />
      {kit.marks.map((m, i) => (
        <group key={i}>
          <primitive object={m.burnt} />
          <primitive object={m.glow} />
        </group>
      ))}
    </>
  );
}

const SPARK = new THREE.Color(1, 0.62, 0.22);
