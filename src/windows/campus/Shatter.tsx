/* Shatter — what's left when you plough into a tree, a lamp post or the
   Fence. A trunk snaps near the ground in a spray of pale splinters and the
   tree topples the way you hit it, slowly at first, then bursts into
   flat-shaded shards (leaves, bark, clods of earth) where it lands; a lamp
   post is knocked off its base and its lantern smashes on the ground; the
   Fence splinters at once, showing its old coats of paint. Bark, glass and
   metal fly and bounce; leaves catch the air and drift down. They settle
   flat on the ground (or a bridge), then shrink away. Also keeps the clock
   that topples and puts things back (world.ts tickDamage). */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FENCE_PIECES, LAMPS, STUMP, TREES, damage, floorAt, groundAt, tickDamage, trunkRadius } from './world';
import { leafColour } from './materials';
import { people } from './crowdSim';
import { carAt } from './trafficSim';
import type { PlayerState } from './runner';
import { sim } from './sim';

const SHARDS = 1100;
const GRAVITY = 9.81;

/** A chunky irregular triangle, a little thick, for every shard */
function shardGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0.62), new THREE.Vector2(-0.56, -0.34), new THREE.Vector2(0.6, -0.28)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08);
  // (an extruded shape is already non-indexed: each face has its own corners)
  g.computeVertexNormals();
  return g;
}

/** The nearest angle to `a` that's `base` plus a whole number of half turns */
const settle = (a: number, base: number) => base + Math.round((a - base) / Math.PI) * Math.PI;

type Burst = {
  n: number;
  /** where shard k starts */
  from: (k: number) => [number, number, number];
  /** the middle it's flung out from */
  centre: [number, number, number];
  /** what it's carried along by (the hit, or the fall), m/s, and how much of it */
  vx: number;
  vz: number;
  carry: [number, number];
  out: number;
  up: [number, number];
  size: [number, number];
  colour: (k: number) => THREE.Color;
  drag?: number;
};

const jitter = (x: number, y: number, z: number, sx: number, sy: number, sz: number): [number, number, number] => [
  x + (Math.random() * 2 - 1) * sx,
  y + (Math.random() * 2 - 1) * sy,
  z + (Math.random() * 2 - 1) * sz,
];

type Props = { player: React.RefObject<PlayerState>; modern: boolean; fenceColour: string };

export function Shatter({ player, modern, fenceColour }: Props) {
  const kit = useMemo(() => {
    const geo = shardGeometry();
    const mat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.75, metalness: 0.05 });
    const mesh = new THREE.InstancedMesh(geo, mat, SHARDS);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < SHARDS; i++) {
      mesh.setMatrixAt(i, zero);
      mesh.setColorAt(i, white);
    }
    return {
      geo,
      mat,
      mesh,
      pos: new Float32Array(SHARDS * 3),
      vel: new Float32Array(SHARDS * 3),
      rot: new Float32Array(SHARDS * 3),
      /** tumbling, rad/s; once at rest, the flat angles it's settling to */
      spin: new Float32Array(SHARDS * 3),
      size: new Float32Array(SHARDS * 3),
      /** how much the air holds it back, per second (leaves a lot) */
      drag: new Float32Array(SHARDS),
      life: new Float32Array(SHARDS),
      rest: new Uint8Array(SHARDS),
      next: 0,
      live: 0,
    };
  }, []);
  useEffect(
    () => () => {
      kit.geo.dispose();
      kit.mat.dispose();
    },
    [kit],
  );

  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      v: new THREE.Vector3(),
      s: new THREE.Vector3(),
      leaf: new THREE.Color(),
      leafDark: new THREE.Color(),
      bark: new THREE.Color('#4b3d31'),
      wood: new THREE.Color('#c9a874'),
      earth: new THREE.Color('#5a4632'),
      metal: new THREE.Color('#25282c'),
      glass: new THREE.Color('#efe4cf'),
      paint: new THREE.Color(),
      // the many coats of paint under the Fence's top one
      coats: ['#f2c14e', '#3f8efc', '#e94f37', '#7bc96f', '#ffffff', '#a05cd6'].map((c) => new THREE.Color(c)),
    }),
    [],
  );

  useFrame((_, delta) => {
    // stopped for a photo: the pieces hang where they are
    if (sim.paused) return;
    const s = player.current;
    const dt = Math.min(delta, 0.05);
    const px = s ? (s.mode === 'ride' ? s.ride.x : s.x) : 0;
    const pz = s ? (s.mode === 'ride' ? s.ride.z : s.z) : 0;
    // nothing grows back on top of you, anyone else, or a car
    tickDamage(
      sim.time,
      dt,
      (x, z, r) =>
        Math.hypot(x - px, z - pz) < r + 2.4 ||
        people.some((w) => w.far < 400 && Math.abs(w.x - x) < r + 0.4 && Math.abs(w.z - z) < r + 0.4) ||
        !!carAt(x, z, r, groundAt(x, z)),
    );

    /* new smashes */
    const emit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, colour: THREE.Color, drag: number) => {
      const i = kit.next;
      kit.next = (kit.next + 1) % SHARDS;
      kit.pos.set([x, y, z], i * 3);
      kit.vel.set([vx, vy, vz], i * 3);
      kit.rot.set([Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3], i * 3);
      const tumble = drag > 1 ? 7 : 16;
      kit.spin.set([(Math.random() - 0.5) * tumble, (Math.random() - 0.5) * tumble, (Math.random() - 0.5) * tumble], i * 3);
      // irregular: stretched one way or another, thicker or thinner
      kit.size.set([size * (0.6 + Math.random() * 0.8), size * (0.6 + Math.random() * 0.8), size * (0.5 + Math.random() * 0.7)], i * 3);
      kit.drag[i] = drag;
      kit.life[i] = 5 + Math.random() * 3;
      kit.rest[i] = 0;
      kit.mesh.setColorAt(i, colour);
      kit.live = SHARDS;
    };
    const burst = (b: Burst) => {
      for (let k = 0; k < b.n; k++) {
        const [x, y, z] = b.from(k);
        const ox = x - b.centre[0];
        const oz = z - b.centre[2];
        const ol = Math.hypot(ox, oz) || 1;
        const carry = b.carry[0] + Math.random() * (b.carry[1] - b.carry[0]);
        const fling = Math.random() * b.out;
        emit(
          x,
          y,
          z,
          b.vx * carry + (ox / ol) * fling + (Math.random() - 0.5) * 1.5,
          b.up[0] + Math.random() * (b.up[1] - b.up[0]),
          b.vz * carry + (oz / ol) * fling + (Math.random() - 0.5) * 1.5,
          b.size[0] + Math.random() * (b.size[1] - b.size[0]),
          b.colour(k),
          b.drag ?? 0.05,
        );
      }
    };

    for (const e of damage.events) {
      if (e.kind === 'tree') {
        const [x, z, sc] = TREES[e.id];
        const g = groundAt(x, z);
        tmp.leaf.set(leafColour(e.id, modern));
        tmp.leafDark.copy(tmp.leaf).multiplyScalar(0.72);
        const leaf = (k: number) => (k % 4 ? tmp.leaf : tmp.leafDark);
        const r = trunkRadius(sc);
        if (e.phase === 'hit') {
          // the trunk snaps: splinters of pale wood and bark, and a few leaves shaken loose
          burst({
            n: 16,
            from: () => jitter(x, g + STUMP * sc, z, r, 0.15, r),
            centre: [x, g, z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.15, 0.45],
            out: 3,
            up: [1, 4],
            size: [0.07 * sc, 0.18 * sc],
            colour: (k) => (k % 2 ? tmp.wood : tmp.bark),
          });
          burst({
            n: 14,
            from: () => jitter(x, g + 5.4 * sc, z, 2 * sc, 1.2 * sc, 2 * sc),
            centre: [x, g + 5.4 * sc, z],
            vx: e.vx,
            vz: e.vz,
            carry: [0, 0.1],
            out: 1.2,
            up: [-0.5, 1],
            size: [0.18 * sc, 0.4 * sc],
            colour: leaf,
            drag: 2.6,
          });
        } else {
          // it lands: the crown bursts, the trunk breaks up along its length, earth flies
          const by = g + STUMP * sc;
          burst({
            n: 60,
            from: () => jitter(e.x, e.y, e.z, 2.1 * sc, 1.3 * sc, 2.1 * sc),
            centre: [e.x, e.y - 1.5 * sc, e.z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.15, 0.4],
            out: 4,
            up: [1, 4.5],
            size: [0.3 * sc, 0.68 * sc],
            colour: leaf,
            drag: 1.8,
          });
          burst({
            n: 22,
            from: () => {
              const t = 0.1 + Math.random() * 0.55;
              return jitter(x + (e.x - x) * t, by + (e.y - by) * t, z + (e.z - z) * t, r, r, r);
            },
            centre: [e.x, groundAt(e.x, e.z) - 2, e.z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.05, 0.25],
            out: 2.5,
            up: [1.5, 4],
            size: [0.14 * sc, 0.32 * sc],
            colour: (k) => (k % 3 ? tmp.bark : tmp.wood),
          });
          const gx = x + (e.x - x) * 0.8;
          const gz = z + (e.z - z) * 0.8;
          burst({
            n: 10,
            from: () => jitter(gx, groundAt(gx, gz) + 0.1, gz, 1.4, 0.05, 1.4),
            centre: [gx, 0, gz],
            vx: e.vx,
            vz: e.vz,
            carry: [0, 0.1],
            out: 2,
            up: [2, 4],
            size: [0.08, 0.18],
            colour: () => tmp.earth,
          });
        }
      } else if (e.kind === 'lamp') {
        const [x, z] = LAMPS[e.id];
        const g = groundAt(x, z);
        if (e.phase === 'hit') {
          // knocked off its base: a few flakes of paint and metal
          burst({
            n: 8,
            from: () => jitter(x, g + 0.4, z, 0.12, 0.2, 0.12),
            centre: [x, g, z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.15, 0.4],
            out: 2.5,
            up: [1, 3],
            size: [0.05, 0.12],
            colour: () => tmp.metal,
          });
        } else {
          // the lantern smashes where it lands, and the post breaks up
          burst({
            n: 16,
            from: () => jitter(e.x, e.y, e.z, 0.18, 0.15, 0.18),
            centre: [e.x, e.y - 0.3, e.z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.1, 0.3],
            out: 4,
            up: [1, 3.5],
            size: [0.06, 0.15],
            colour: () => tmp.glass,
          });
          burst({
            n: 16,
            from: () => {
              const t = Math.random();
              return jitter(x + (e.x - x) * t, g + 0.1 + (e.y - g) * t, z + (e.z - z) * t, 0.06, 0.06, 0.06);
            },
            centre: [e.x, e.y - 1, e.z],
            vx: e.vx,
            vz: e.vz,
            carry: [0.05, 0.2],
            out: 1.5,
            up: [1, 3],
            size: [0.1, 0.24],
            colour: () => tmp.metal,
          });
        }
      } else {
        const [ax, az, bx, bz] = FENCE_PIECES[e.id];
        tmp.paint.set(fenceColour);
        const cx = (ax + bx) / 2;
        const cz = (az + bz) / 2;
        const g = groundAt(cx, cz);
        burst({
          n: 48,
          from: () => {
            const t = Math.random();
            return jitter(ax + (bx - ax) * t, g + 0.8, az + (bz - az) * t, 0.25, 0.75, 0.25);
          },
          centre: [cx, g + 0.8, cz],
          vx: e.vx,
          vz: e.vz,
          carry: [0.25, 0.7],
          out: 3,
          up: [1.5, 5.5],
          size: [0.16, 0.42],
          colour: (k) => (k % 4 ? tmp.paint : tmp.coats[k % tmp.coats.length]),
        });
      }
    }
    if (damage.events.length) {
      damage.events.length = 0;
      kit.mesh.instanceColor!.needsUpdate = true;
    }

    /* the shards in flight, and settling */
    if (!kit.live) return;
    let live = 0;
    for (let i = 0; i < SHARDS; i++) {
      if (kit.life[i] <= 0) continue;
      kit.life[i] -= dt;
      const k = i * 3;
      if (kit.life[i] <= 0) {
        kit.mesh.setMatrixAt(i, tmp.m.makeScale(0, 0, 0));
        continue;
      }
      live++;
      const thick = kit.size[k + 2] * 0.08;
      if (!kit.rest[i]) {
        const drag = Math.exp(-kit.drag[i] * dt);
        kit.vel[k] *= drag;
        kit.vel[k + 2] *= drag;
        kit.vel[k + 1] = (kit.vel[k + 1] - GRAVITY * dt) * drag;
        // a leaf flutters as it falls
        if (kit.drag[i] > 1) {
          const t = kit.life[i] * 5 + i;
          kit.vel[k] += Math.sin(t) * 3 * dt;
          kit.vel[k + 2] += Math.cos(t * 0.8) * 3 * dt;
        }
        kit.pos[k] += kit.vel[k] * dt;
        kit.pos[k + 1] += kit.vel[k + 1] * dt;
        kit.pos[k + 2] += kit.vel[k + 2] * dt;
        kit.rot[k] += kit.spin[k] * dt;
        kit.rot[k + 1] += kit.spin[k + 1] * dt;
        kit.rot[k + 2] += kit.spin[k + 2] * dt;
        const floor = floorAt(kit.pos[k], kit.pos[k + 2], kit.pos[k + 1] + 0.3).y + 0.02 + thick;
        if (kit.pos[k + 1] < floor) {
          kit.pos[k + 1] = floor;
          // a bounce that loses most of it, and friction along the ground
          kit.vel[k + 1] = Math.abs(kit.vel[k + 1]) * (kit.drag[i] > 1 ? 0 : 0.3);
          kit.vel[k] *= 0.5;
          kit.vel[k + 2] *= 0.5;
          kit.spin[k] *= 0.45;
          kit.spin[k + 1] *= 0.45;
          kit.spin[k + 2] *= 0.45;
          if (kit.vel[k + 1] < 0.7 && Math.hypot(kit.vel[k], kit.vel[k + 2]) < 0.5) {
            // lying down now: tip over onto a flat side
            kit.rest[i] = 1;
            // (the Euler is XYZ: z turns it in its own plane, so any z lies flat)
            kit.spin[k] = settle(kit.rot[k], Math.PI / 2);
            kit.spin[k + 1] = settle(kit.rot[k + 1], 0);
          }
        }
      } else {
        const ease = Math.min(1, dt * 9);
        kit.rot[k] += (kit.spin[k] - kit.rot[k]) * ease;
        kit.rot[k + 1] += (kit.spin[k + 1] - kit.rot[k + 1]) * ease;
      }
      const fade = Math.min(1, kit.life[i] / 0.9);
      tmp.e.set(kit.rot[k], kit.rot[k + 1], kit.rot[k + 2]);
      tmp.q.setFromEuler(tmp.e);
      tmp.m.compose(
        tmp.v.set(kit.pos[k], kit.pos[k + 1], kit.pos[k + 2]),
        tmp.q,
        tmp.s.set(kit.size[k] * fade, kit.size[k + 1] * fade, kit.size[k + 2] * fade),
      );
      kit.mesh.setMatrixAt(i, tmp.m);
    }
    kit.live = live;
    kit.mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={kit.mesh} />;
}
