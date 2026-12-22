/* GoalNets — the nets on the soccer goals, hung so they can move: each a
   fine enough mesh to bulge out where a ball's in it, and to swing back and
   settle once it drops (goal.ts has how far). The frame's Sports.tsx's. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { NET_FOOT, NET_TOP, goals, type Goal, type Panel } from './goal';
import { penalty } from './penalty';
import { GOAL } from './pitches';
import { meshTexture } from './netTexture';

/** a net's holes across (m), and how finely it's cut up to bend */
const HOLE = 0.12;
const CUT = 0.24;
/** how wide a ball's bulge is (m) */
const BULGE = 0.62;

type Sheet = { panel: Panel; from: number; n: number; out: [number, number, number] };

/** Goal frame (s, y, d) corners of each panel: a, b along the bottom; d, c over them */
function panels(): { panel: Panel; c: [number, number, number][]; out: [number, number, number] }[] {
  const G = GOAL.half;
  const H = GOAL.height;
  const l = Math.hypot(H, NET_FOOT - NET_TOP);
  return [
    { panel: 'back', c: [[-G, 0, -NET_FOOT], [G, 0, -NET_FOOT], [G, H, -NET_TOP], [-G, H, -NET_TOP]], out: [0, (NET_FOOT - NET_TOP) / l, -H / l] },
    { panel: 'roof', c: [[-G, H, 0], [G, H, 0], [G, H, -NET_TOP], [-G, H, -NET_TOP]], out: [0, 1, 0] },
    { panel: 'left', c: [[-G, 0, 0], [-G, 0, -NET_FOOT], [-G, H, -NET_TOP], [-G, H, 0]], out: [-1, 0, 0] },
    { panel: 'right', c: [[G, 0, 0], [G, 0, -NET_FOOT], [G, H, -NET_TOP], [G, H, 0]], out: [1, 0, 0] },
  ];
}

function hang(g: Goal) {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  /** how free each point is: tied along the frame, loose in the middle */
  const free: number[] = [];
  const sheets: Sheet[] = [];
  for (const { panel, c, out } of panels()) {
    const size = (a: number[], b: number[]) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const w = Math.max(size(c[0], c[1]), size(c[3], c[2]));
    const h = Math.max(size(c[0], c[3]), size(c[1], c[2]));
    const nu = Math.max(2, Math.round(w / CUT));
    const nv = Math.max(2, Math.round(h / CUT));
    const at = pos.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        for (let k = 0; k < 3; k++) pos.push((c[0][k] * (1 - u) + c[1][k] * u) * (1 - v) + (c[3][k] * (1 - u) + c[2][k] * u) * v);
        uv.push((u * w) / HOLE, (v * h) / HOLE);
        const edge = Math.min(u * w, (1 - u) * w, v * h, (1 - v) * h);
        const e = Math.min(1, edge / 0.45);
        free.push(e * (2 - e));
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = at + j * (nu + 1) + i;
        index.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    sheets.push({ panel, from: at, n: (nu + 1) * (nv + 1), out });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  // (the frame of the goal: s, y, d as x, y, z. Its axes turned that way are
  // a mirror of the world's, which a sheet seen from both sides doesn't mind)
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(g.rx, 0, g.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(g.ox, 0, g.oz)).setPosition(g.x, g.y, g.z);
  return { goal: g, geo, m, rest: Float32Array.from(pos), free: Float32Array.from(free), sheets, still: true };
}

export function GoalNets() {
  const built = useMemo(() => {
    const map = meshTexture();
    map.anisotropy = 8;
    // (blended, not cut out: from the penalty spot the holes are finer than
    // the screen, and it goes to a haze, as a net does, where cut out it was gone)
    const mat = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, alphaTest: 0.02, side: THREE.DoubleSide, roughness: 0.9 });
    const nets = goals().map(hang);
    const group = new THREE.Group();
    for (const n of nets) {
      const mesh = new THREE.Mesh(n.geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(n.m);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return { mat, nets, group, dispose: () => [map, mat, ...nets.map((n) => n.geo)].forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  useFrame(() => {
    // (in goal you're looking out through it: thinned, so you can see the ball)
    built.mat.opacity = penalty.on && penalty.turn === 'them' && penalty.phase !== 'over' ? 0.45 : 1;
    for (const n of built.nets) {
      const push = n.goal.net;
      const still = push.out === 0;
      if (still && n.still) continue;
      n.still = still;
      const at = n.geo.getAttribute('position') as THREE.BufferAttribute;
      const p = at.array as Float32Array;
      p.set(n.rest);
      if (!still)
        for (const s of n.sheets) {
          // the panel it's in bulges round it; the rest of them are tugged a little
          const mine = s.panel === push.panel;
          for (let i = s.from; i < s.from + s.n; i++) {
            const a = i * 3;
            const r2 = (n.rest[a] - push.s) ** 2 + (n.rest[a + 1] - push.y) ** 2 + (n.rest[a + 2] - push.d) ** 2;
            const w = push.out * n.free[i] * (mine ? Math.exp(-r2 / (2 * BULGE * BULGE)) + 0.12 * Math.exp(-r2 / 5) : 0.1 * Math.exp(-r2 / 4));
            p[a] += s.out[0] * w;
            p[a + 1] += s.out[1] * w;
            p[a + 2] += s.out[2] * w;
          }
        }
      at.needsUpdate = true;
    }
  });

  return <primitive object={built.group} />;
}
