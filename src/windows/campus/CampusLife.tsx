/* CampusLife — the things people have out on the lawns (campusLife.ts puts
   the people there and moves them): frisbees, a football, a footbag,
   cornhole boards and their bags, a picnic blanket with a basket and some
   drinks, yoga mats, a book, laptops. Each kind is one instanced mesh, so
   the lot is a dozen draw calls however many groups there are; the boards,
   blankets and mats are set down once, and the things that move are put
   where campusLife.ts says every frame. It steps the groups too, from where
   you are. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CORNHOLE, THING_MAX, lifeFixtures, stepLife, things, type FixtureKind, type ThingKind } from './campusLife';
import type { PlayerState } from './runner';
import { stepOf } from './sim';

type Props = {
  player: React.RefObject<PlayerState>;
};

/* --- The things ------------------------------------------------------------------- */

/** One colour on every vertex, so the parts of a thing merge into one mesh
    (white parts take the colour each one's given) */
function paint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  geo.deleteAttribute('uv');
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A flying disc: a shallow dome with a lip, a printed ring on top (so you
    can see it spin); white, to take its colour */
function discGeometry() {
  return merge([
    paint(new THREE.CylinderGeometry(0.128, 0.135, 0.024, 24).translate(0, 0, 0), '#ffffff'),
    paint(new THREE.CylinderGeometry(0.1, 0.128, 0.008, 24).translate(0, 0.016, 0), '#ffffff'),
    paint(new THREE.TorusGeometry(0.06, 0.008, 4, 20).rotateX(Math.PI / 2).translate(0.015, 0.021, 0), '#8a8a8a'),
  ]);
}

/** An American football, its long way along +z, with its laces on top */
function footballGeometry() {
  return merge([
    paint(new THREE.SphereGeometry(1, 14, 10).scale(0.085, 0.085, 0.142), '#7a4320'),
    paint(box(0.012, 0.008, 0.075, 0, 0.083, 0), '#f2efe6'),
    paint(new THREE.CylinderGeometry(0.062, 0.062, 0.012, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.1), '#f2efe6'),
    paint(new THREE.CylinderGeometry(0.062, 0.062, 0.012, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.1), '#f2efe6'),
  ]);
}

/** A cornhole board, its back (the high end) toward +z: a sloping deck with
    the hole near the top and a stripe across, skirts, and legs at the back */
function boardGeometry() {
  const slope = Math.atan2(CORNHOLE.back - CORNHOLE.front, CORNHOLE.len);
  const mid = (CORNHOLE.front + CORNHOLE.back) / 2;
  // the deck (its top `front` up at the front, `back` at the back), the hole and a stripe on it
  const deck = merge([
    paint(box(CORNHOLE.wid, 0.02, CORNHOLE.len, 0, -0.01, 0), '#d9b98a'),
    paint(new THREE.CylinderGeometry(CORNHOLE.hole, CORNHOLE.hole, 0.004, 20).translate(0, 0.001, CORNHOLE.holeAt), '#141414'),
    paint(box(CORNHOLE.wid, 0.003, 0.09, 0, 0.0005, -0.36), '#2a4f9a'),
  ])
    .rotateX(-slope)
    .translate(0, mid, 0);
  const skirt = (x: number) => paint(box(0.02, 0.09, CORNHOLE.len, x, -0.065, 0), '#b58f5e').rotateX(-slope).translate(0, mid, 0);
  return merge([
    deck,
    skirt(CORNHOLE.wid / 2 - 0.01),
    skirt(-CORNHOLE.wid / 2 + 0.01),
    paint(box(CORNHOLE.wid, CORNHOLE.front - 0.01, 0.02, 0, (CORNHOLE.front - 0.01) / 2, -CORNHOLE.len / 2 + 0.01), '#b58f5e'),
    paint(box(0.04, CORNHOLE.back - 0.02, 0.04, CORNHOLE.wid / 2 - 0.04, (CORNHOLE.back - 0.02) / 2, CORNHOLE.len / 2 - 0.06), '#8a6a42'),
    paint(box(0.04, CORNHOLE.back - 0.02, 0.04, -CORNHOLE.wid / 2 + 0.04, (CORNHOLE.back - 0.02) / 2, CORNHOLE.len / 2 - 0.06), '#8a6a42'),
  ]);
}

/** A picnic blanket, 1.8 m by 2.2 m (the long way along +z): gingham, its
    checks white and grey to take a colour in two shades */
function blanketGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const nx = 7;
  const nz = 9;
  const w = 1.8 / nx;
  const d = 2.2 / nz;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const q = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(-0.9 + w * (i + 0.5), 0.012, -1.1 + d * (j + 0.5));
      parts.push(paint(q, (i + j) % 2 ? '#ffffff' : (i % 2) + (j % 2) === 2 ? '#d9d9d9' : '#8c8c8c'));
    }
  return merge(parts);
}

/** A wicker basket with its lid and handle */
function basketGeometry() {
  return merge([
    paint(box(0.42, 0.2, 0.28, 0, 0.1, 0), '#b0854f'),
    paint(box(0.44, 0.03, 0.3, 0, 0.215, 0), '#93693a'),
    paint(new THREE.TorusGeometry(0.13, 0.012, 4, 12, Math.PI).translate(0, 0.23, 0), '#6f4f2c'),
  ]);
}

/** A drink: a can (white, to take its colour), its top silver */
function canGeometry() {
  return merge([paint(new THREE.CylinderGeometry(0.033, 0.033, 0.115, 10).translate(0, 0.0575, 0), '#ffffff'), paint(new THREE.CylinderGeometry(0.028, 0.033, 0.008, 10).translate(0, 0.119, 0), '#c8c8cc')]);
}

/** A book open in the hands: its spine along +z, the pages up, a little V */
function bookGeometry() {
  const half = (s: number) => [
    paint(box(0.125, 0.006, 0.2, 0, 0, 0).rotateZ(-s * 0.12).translate(s * 0.066, 0, 0), '#2f5d50'),
    paint(box(0.115, 0.014, 0.19, 0, 0.009, 0).rotateZ(-s * 0.12).translate(s * 0.066, 0, 0), '#f1ebdc'),
  ];
  return merge([...half(1), ...half(-1)]);
}

/** An open laptop, facing whoever's at its −z side: the keyboard, and the
    screen hinged at the far edge, leaning back a little */
function laptopGeometry() {
  const tilt = (g: THREE.BufferGeometry) => g.rotateX(0.24).translate(0, 0.018, 0.105);
  return merge([
    paint(box(0.32, 0.018, 0.22, 0, 0.009, 0), '#4a4d53'),
    paint(box(0.28, 0.002, 0.1, 0, 0.019, 0.03), '#2a2c30'),
    paint(tilt(box(0.32, 0.21, 0.008, 0, 0.105, 0)), '#b9bcc2'),
    paint(tilt(box(0.29, 0.18, 0.002, 0, 0.105, -0.005)), '#a9c9ea'),
  ]);
}

const GEOMETRY: Record<ThingKind | FixtureKind, () => THREE.BufferGeometry> = {
  disc: discGeometry,
  football: footballGeometry,
  footbag: () => paint(new THREE.IcosahedronGeometry(0.03, 1), '#ffffff'),
  bag: () => paint(new RoundedBoxGeometry(0.15, 0.035, 0.15, 2, 0.014), '#ffffff'),
  book: bookGeometry,
  laptop: laptopGeometry,
  board: boardGeometry,
  blanket: blanketGeometry,
  mat: () => paint(new RoundedBoxGeometry(0.61, 0.006, 1.8, 1, 0.003).translate(0, 0.003, 0), '#ffffff'),
  basket: basketGeometry,
  can: canGeometry,
};

/** Which cast shadows (the small or flat ones don't need to) */
const SHADOW: Record<ThingKind | FixtureKind, boolean> = {
  disc: true,
  football: true,
  footbag: false,
  bag: true,
  book: false,
  laptop: false,
  board: true,
  blanket: false,
  mat: false,
  basket: true,
  can: false,
};

/* --- The component ------------------------------------------------------------------ */

const THINGS: ThingKind[] = ['disc', 'football', 'footbag', 'bag', 'book', 'laptop'];
const FIXTURES: FixtureKind[] = ['board', 'blanket', 'mat', 'basket', 'can'];

export function CampusLife({ player }: Props) {
  const kit = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.02 });
    const white = new THREE.Color(1, 1, 1);
    const make = (kind: ThingKind | FixtureKind, n: number) => {
      const m = new THREE.InstancedMesh(GEOMETRY[kind](), mat, Math.max(1, n));
      m.castShadow = SHADOW[kind];
      m.receiveShadow = true;
      // every slot given a colour, so none is ever drawn black
      for (let i = 0; i < Math.max(1, n); i++) m.setColorAt(i, white);
      m.count = 0;
      return m;
    };
    const moving = {} as Record<ThingKind, THREE.InstancedMesh>;
    for (const k of THINGS) {
      moving[k] = make(k, THING_MAX[k]);
      // they move about: always drawn (a dozen small things, cheap)
      moving[k].frustumCulled = false;
    }
    // what's set down on the grass: placed once
    const fixed = {} as Record<FixtureKind, THREE.InstancedMesh>;
    const all = lifeFixtures();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const c = new THREE.Color();
    for (const k of FIXTURES) {
      const list = all.filter((f) => f.kind === k);
      const m = make(k, list.length);
      list.forEach((f, i) => {
        m.setMatrixAt(i, m4.compose(new THREE.Vector3(f.x, f.y, f.z), q.setFromAxisAngle(up, f.yaw), one));
        m.setColorAt(i, c.set(f.colour));
      });
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      fixed[k] = m;
    }
    return {
      mat,
      moving,
      fixed,
      meshes: [...THINGS.map((k) => moving[k]), ...FIXTURES.map((k) => fixed[k])],
      m4,
      pos: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      one,
      c,
      n: Object.fromEntries(THINGS.map((k) => [k, 0])) as Record<ThingKind, number>,
      colours: new Map<string, THREE.Color>(),
    };
  }, []);
  useEffect(
    () => () => {
      for (const m of kit.meshes) {
        m.geometry.dispose();
        m.dispose();
      }
      kit.mat.dispose();
    },
    [kit],
  );

  useFrame((_, delta) => {
    const s = player.current;
    if (!s) return;
    const dt = stepOf(delta);
    if (dt > 0) stepLife(dt, s.mode === 'ride' ? s.ride : s);

    const { moving, m4, pos, q, e, one, n } = kit;
    for (const k of THINGS) n[k] = 0;
    for (const t of things) {
      if (!t.shown) continue;
      const mesh = moving[t.kind];
      const i = n[t.kind];
      if (i >= THING_MAX[t.kind]) continue;
      n[t.kind]++;
      e.set(t.pitch, t.yaw, t.roll, 'YXZ');
      q.setFromEuler(e);
      mesh.setMatrixAt(i, m4.compose(pos.set(t.x, t.y, t.z), q, one));
      // colours are fixed per thing: looked up once each
      let col = kit.colours.get(t.colour);
      if (!col) kit.colours.set(t.colour, (col = new THREE.Color(t.colour)));
      mesh.setColorAt(i, col);
    }
    for (const k of THINGS) {
      const mesh = moving[k];
      mesh.count = n[k];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      {kit.meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}
