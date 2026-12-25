/* craftRig — the jet ski, the hydrofoil, the surfboard and the canoe as they
   look, and whoever's on them: straddling the seat, kneeling to the paddle,
   lying on the board and up on their feet on it. Lofted from sections along
   their length, like the bay's boats, in the coat of paint the garage has.

   Like the garage's other rides they face +z; here the origin's the water
   they float in, at rest. How they move is craft.ts. */

import * as THREE from 'three';
import { FLIES, initialCraft, type Craft, type WaterBody } from './craft';
import type { RideState } from './drive';
import type { Rig } from './runner';
import type { VehicleRig } from './vehicle';

type Section = { z: number; y: number; w: number; h: number; /** how square: 2 an ellipse, more a box */ n?: number };

/** A skin over sections down its length, closed at both ends */
function loft(sections: Section[], around = 20, open = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const s = sections;
  s.forEach((q, i) => {
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const e = 2 / (q.n ?? 2.4);
      pos.push(q.w * Math.sign(c) * Math.abs(c) ** e, q.y + q.h * Math.sign(d) * Math.abs(d) ** e, q.z);
      uv.push(k / around, i / (s.length - 1));
    }
  });
  const row = around + 1;
  for (let i = 0; i + 1 < s.length; i++)
    for (let k = 0; k < around; k++) {
      const [a, b] = [i * row + k, i * row + k + 1];
      // (facing out, whichever way along it's listed)
      if (s[i + 1].z > s[i].z) index.push(a, b, a + row, b, b + row, a + row);
      else index.push(a, a + row, b, b, a + row, b + row);
    }
  if (!open)
    for (const end of [0, s.length - 1]) {
      const at = pos.length / 3;
      pos.push(0, s[end].y, s[end].z);
      uv.push(0.5, end ? 1 : 0);
      const first = end === 0;
      const rising = s[1].z > s[0].z;
      for (let k = 0; k < around; k++) {
        const [a, b] = [end * row + k, end * row + k + 1];
        index.push(at, ...(first === rising ? [b, a] : [a, b]));
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // (one seam down the side, smooth across it)
  const n = g.getAttribute('normal');
  for (let i = 0; i < s.length; i++) {
    const [a, b] = [i * row, i * row + around];
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

export type CraftParts = {
  body: WaterBody;
  /** the canoe's paddle, and the two places it's held */
  paddle: THREE.Group | null;
  /** the board that lifts off the water, foil and all */
  spin: THREE.Object3D | null;
};

/** Everything to be drawn with one coat: `paint` is the garage's */
export function buildCraft(body: WaterBody, paint: THREE.Material, seatAt: [number, number, number]): VehicleRig {
  const geometries: THREE.BufferGeometry[] = [];
  const dark = new THREE.MeshStandardMaterial({ color: '#17191d', roughness: 0.6, metalness: 0.15 });
  const grey = new THREE.MeshStandardMaterial({ color: '#8d949b', roughness: 0.35, metalness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: '#eceae3', roughness: 0.35, metalness: 0.05, side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a30', roughness: 0.55 });
  const pad = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.95 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#27313a', roughness: 0.06, transparent: true, opacity: 0.62 });
  const tail = new THREE.MeshStandardMaterial({ color: '#2a2d31', emissive: '#000000', roughness: 0.6 });
  const materials: THREE.Material[] = [paint, dark, grey, white, wood, pad, glass, tail];
  const root = new THREE.Group();
  const steer: THREE.Group[] = [];
  const grips: THREE.Object3D[] = [];
  const exhaust: THREE.Object3D[] = [];
  const seat = new THREE.Object3D();
  seat.position.set(...seatAt);
  root.add(seat);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, into: THREE.Object3D = root, x = 0, y = 0, z = 0) => {
    geometries.push(g);
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    into.add(o);
    return o;
  };
  const rod = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material, into: THREE.Object3D = root, r1 = r) => {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const o = mesh(new THREE.CylinderGeometry(r1, r, p.distanceTo(q), 10), m, into);
    o.position.copy(p).add(q).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
    return o;
  };
  const spot = (into: THREE.Object3D, x: number, y: number, z: number, list: THREE.Object3D[]) => {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    into.add(o);
    list.push(o);
  };
  let paddle: THREE.Group | null = null;

  if (body === 'jetski') {
    // the hull, and the deck that comes up out of it over the bow
    mesh(loft([
      { z: 1.6, y: 0.2, w: 0.03, h: 0.05 }, { z: 1.42, y: 0.13, w: 0.2, h: 0.13, n: 2.2 }, { z: 1.05, y: 0.05, w: 0.4, h: 0.21, n: 2.4 }, { z: 0.4, y: 0, w: 0.54, h: 0.25, n: 2.8 },
      { z: -0.7, y: 0, w: 0.57, h: 0.25, n: 3 }, { z: -1.5, y: 0.02, w: 0.54, h: 0.22, n: 3.2 }, { z: -1.6, y: 0.04, w: 0.5, h: 0.17, n: 3 },
    ], 26), white);
    mesh(loft([
      { z: 1.56, y: 0.26, w: 0.06, h: 0.05 }, { z: 1.25, y: 0.31, w: 0.3, h: 0.13, n: 2.2 }, { z: 0.85, y: 0.38, w: 0.42, h: 0.23, n: 2.3 }, { z: 0.5, y: 0.45, w: 0.4, h: 0.31, n: 2.3 },
      { z: 0.22, y: 0.45, w: 0.27, h: 0.34, n: 2.3 }, { z: 0.02, y: 0.4, w: 0.17, h: 0.28, n: 2.4 },
    ], 26), paint);
    // the sponson each side, that you brace your feet inside of
    for (const s of [1, -1]) {
      mesh(loft([{ z: 0.7, y: 0.2, w: 0.06, h: 0.08 }, { z: 0.2, y: 0.24, w: 0.085, h: 0.1 }, { z: -0.9, y: 0.24, w: 0.085, h: 0.1 }, { z: -1.52, y: 0.2, w: 0.06, h: 0.08 }], 12), paint, root, s * 0.48);
      mesh(new THREE.BoxGeometry(0.2, 0.02, 1.35), pad, root, s * 0.31, 0.255, -0.35);
    }
    mesh(new THREE.BoxGeometry(0.86, 0.03, 0.42), pad, root, 0, 0.25, -1.32);
    // the seat, long enough for two, and what it sits on
    mesh(loft([{ z: 0.22, y: 0.42, w: 0.13, h: 0.18 }, { z: -0.3, y: 0.4, w: 0.18, h: 0.2, n: 3 }, { z: -1.05, y: 0.4, w: 0.2, h: 0.2, n: 3 }, { z: -1.2, y: 0.36, w: 0.16, h: 0.14, n: 3 }], 18), paint);
    mesh(loft([{ z: 0.14, y: 0.63, w: 0.1, h: 0.05 }, { z: -0.1, y: 0.625, w: 0.145, h: 0.075 }, { z: -0.42, y: 0.61, w: 0.165, h: 0.075 }, { z: -0.62, y: 0.66, w: 0.165, h: 0.085 }, { z: -1.02, y: 0.655, w: 0.16, h: 0.08 }, { z: -1.14, y: 0.62, w: 0.12, h: 0.05 }], 18), dark);
    // the bars, on their column, behind a little screen
    const bars = new THREE.Group();
    bars.position.set(0, 0.72, 0.3);
    bars.rotation.x = -0.45;
    const turn = new THREE.Group();
    bars.add(turn);
    root.add(bars);
    steer.push(turn);
    mesh(new THREE.CylinderGeometry(0.075, 0.11, 0.18, 14), dark, turn, 0, 0.03, 0);
    rod([-0.36, 0.16, -0.05], [0.36, 0.16, -0.05], 0.017, grey, turn);
    for (const s of [1, -1]) {
      rod([s * 0.23, 0.16, -0.05], [s * 0.37, 0.16, -0.05], 0.025, dark, turn);
      spot(turn, s * 0.31, 0.16, -0.05, grips);
      // and a mirror each side
      mesh(new THREE.SphereGeometry(1, 14, 10).scale(0.075, 0.05, 0.035), dark, root, s * 0.33, 0.74, 0.58);
      rod([s * 0.27, 0.62, 0.62], [s * 0.33, 0.73, 0.59], 0.014, dark);
    }
    mesh(loft([{ z: 0.62, y: 0.76, w: 0.2, h: 0.012 }, { z: 0.5, y: 0.85, w: 0.22, h: 0.012 }, { z: 0.42, y: 0.93, w: 0.17, h: 0.01 }], 16), glass);
    // the grab rail, and the nozzle the jet comes out of
    rod([-0.14, 0.62, -1.2], [0.14, 0.62, -1.2], 0.016, grey);
    for (const s of [1, -1]) rod([s * 0.14, 0.5, -1.12], [s * 0.14, 0.62, -1.2], 0.014, grey);
    mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.2, 16).rotateX(Math.PI / 2), dark, root, 0, 0, -1.66);
    spot(root, 0, 0.02, -1.75, exhaust);
  } else if (body === 'foil' || body === 'surf') {
    const foil = body === 'foil';
    const [L, W, T] = foil ? [0.86, 0.36, 0.058] : [1.06, 0.265, 0.032];
    const at = (k: number): Section => {
      // fullest a little ahead of the middle; the nose drawn in and turned up, the tail squared
      const z = L * (1 - 2 * k);
      const w = foil ? W * (1 - Math.abs(z / L) ** 3.4 * 0.72) : W * Math.max(0.03, (1 - (Math.max(0, z / L) ** 2.3)) ** 0.62) * (1 - 0.42 * Math.max(0, -z / L) ** 2.6);
      const y = (foil ? 0.05 : 0.02) + (foil ? 0.05 : 0.13) * Math.max(0, (z / L - 0.25) / 0.75) ** 2 + (foil ? 0 : 0.035) * Math.max(0, (-z / L - 0.5) / 0.5) ** 2;
      return { z, y, w, h: T * (0.35 + 0.65 * Math.sqrt(Math.max(0, 1 - Math.abs(z / L) ** 4))), n: 2.8 };
    };
    mesh(loft(Array.from({ length: 21 }, (_, i) => at(i / 20)), 20), foil ? paint : white);
    // the grip underfoot
    mesh(new THREE.BoxGeometry(W * 1.35, 0.012, foil ? 1.1 : 0.42), pad, root, 0, (foil ? 0.05 : 0.025) + T, foil ? -0.05 : -0.72);
    if (foil) {
      // the mast, its fuselage, the big wing in front and the little one behind
      const wing = (span: number, chord: number, z: number, drop: number) => {
        const s: Section[] = [];
        for (let i = 0; i <= 12; i++) {
          const x = (i / 6 - 1) * span;
          const k = Math.sqrt(Math.max(0.02, 1 - (x / span) ** 2));
          s.push({ z: x, y: drop * (x / span) ** 2, w: chord * k, h: 0.013 * k + 0.002 });
        }
        const g = loft(s, 14);
        g.rotateY(Math.PI / 2);
        mesh(g, dark, root, 0, -0.86, z);
      };
      mesh(loft([{ z: -0.86, y: 0, w: 0.009, h: 0.06 }, { z: 0, y: 0, w: 0.011, h: 0.068 }], 14).rotateX(-Math.PI / 2), grey, root, 0, 0, -0.18);
      rod([0, -0.86, 0.32], [0, -0.86, -0.62], 0.024, dark);
      wing(0.44, 0.1, 0.26, -0.05);
      wing(0.2, 0.05, -0.56, 0.02);
      mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.2, 12).rotateX(Math.PI / 2), grey, root, 0, -0.72, -0.2);
    } else {
      // a stripe down it, in your colour, and three fins
      mesh(loft(Array.from({ length: 15 }, (_, i) => {
        const q = at(0.05 + 0.9 * (i / 14));
        return { ...q, w: Math.min(0.045, q.w * 0.8), h: q.h + 0.0025 };
      }), 10), paint);
      const fin = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.11, 0), new THREE.Vector2(0.02, -0.12), new THREE.Vector2(-0.035, -0.125)]);
      for (const [x, z] of [[0, -0.93], [0.14, -0.72], [-0.14, -0.72]]) mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.008, bevelEnabled: false }).rotateY(-Math.PI / 2), dark, root, x, 0.02, z);
    }
  } else {
    // the canoe: one skin from gunwale to gunwale, drawn up at either end
    const [L, n, m] = [2.45, 34, 14];
    const line = (z: number) => {
      const t = Math.abs(z / L);
      return { w: 0.44 * Math.max(0.012, (1 - t ** 2.5) ** 0.85), keel: -0.15 + 0.12 * t ** 5, rail: 0.26 + 0.2 * t ** 3.4 };
    };
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const z = L * (1 - (2 * i) / n);
      const q = line(z);
      for (let k = 0; k <= m; k++) {
        const a = Math.PI * (k / m);
        pos.push(q.w * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.62, q.rail - (q.rail - q.keel) * Math.sin(a) ** 0.55, z);
        uv.push(k / m, (i / n) * 3);
        if (i < n && k < m) {
          const [p, r] = [i * (m + 1) + k, (i + 1) * (m + 1) + k];
          index.push(p, r, p + 1, p + 1, r, r + 1);
        }
      }
    }
    const skin = new THREE.BufferGeometry();
    skin.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    skin.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    skin.setIndex(index);
    skin.computeVertexNormals();
    paint.side = THREE.DoubleSide;
    mesh(skin, paint);
    // its rails, thwarts, and seats
    for (const s of [1, -1]) {
      const rail = new THREE.CatmullRomCurve3(Array.from({ length: 19 }, (_, i) => {
        const z = L * (1 - (2 * i) / 18);
        const q = line(z);
        return new THREE.Vector3(s * q.w, q.rail + 0.005, z);
      }));
      mesh(new THREE.TubeGeometry(rail, 44, 0.017, 7), wood);
    }
    for (const [z, wide] of [[1.35, 0.05], [0.15, 0.06], [-0.55, 0.05]]) mesh(new THREE.BoxGeometry(line(z).w * 1.9, 0.022, wide), wood, root, 0, line(z).rail - 0.015, z);
    for (const z of [1.02, -1.32]) mesh(new THREE.BoxGeometry(line(z).w * 1.74, 0.025, 0.26), wood, root, 0, 0.12, z);
    for (const s of [1, -1]) mesh(new THREE.BoxGeometry(0.1, 0.02, 0.26), wood, root, 0, line(2.24).rail - 0.01, s * 2.2);
    // (the water isn't in it: a lid nobody sees, that it's behind)
    const lid: number[] = [];
    for (let i = 0; i < n; i++) {
      const [a, b] = [L * (1 - (2 * i) / n), L * (1 - (2 * (i + 1)) / n)];
      const [p, q] = [line(a), line(b)];
      lid.push(-p.w, p.rail - 0.02, a, p.w, p.rail - 0.02, a, -q.w, q.rail - 0.02, b, p.w, p.rail - 0.02, a, q.w, q.rail - 0.02, b, -q.w, q.rail - 0.02, b);
    }
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(lid, 3));
    top.setAttribute('normal', new THREE.Float32BufferAttribute(lid.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    materials.push(unseen);
    const o = mesh(top, unseen);
    o.castShadow = o.receiveShadow = false;
    o.renderOrder = 1;
    o.userData.noAO = o.userData.noMirror = true;
    // the paddle: down its shaft from the hand on top of it, to the blade
    paddle = new THREE.Group();
    root.add(paddle);
    // (till someone picks it up, it lies in the bottom of her)
    paddle.position.set(0.14, 0.05, -0.5);
    paddle.rotation.x = -Math.PI / 2;
    rod([0, 0, 0], [0, -1.0, 0], 0.015, wood, paddle);
    mesh(new THREE.BoxGeometry(0.1, 0.028, 0.032), wood, paddle, 0, 0.005, 0);
    mesh(loft([{ z: -0.02, y: 0, w: 0.018, h: 0.016 }, { z: 0.14, y: 0, w: 0.085, h: 0.011, n: 3 }, { z: 0.42, y: 0, w: 0.098, h: 0.008, n: 3 }, { z: 0.5, y: 0, w: 0.06, h: 0.006, n: 3 }], 14).rotateX(Math.PI / 2), wood, paddle, 0, -0.96, 0);
    spot(paddle, 0, 0, 0, grips);
    spot(paddle, 0, -0.62, 0, grips);
  }
  seat.userData.grips = grips;
  const parts: CraftParts = { body, paddle, spin: null };
  root.userData.craft = parts;
  return {
    root, steer, steeringWheel: null, wheels: [], seat, grips, deck: null, rear: [], exhaust, tail, craft: parts,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const down = new THREE.Vector3();
const from = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/** Where the hips of whoever's lying on a surfboard are over it, and standing on it (m) */
const PRONE = 0.17;
const STOOD = 0.83;
/** …and the same side-on stance as the skateboard */
const SIDE_ON = Math.PI / 2;

/** Its moving parts where they are now, and the seat: for someone paddling, or up on their feet */
export function settleCraft(rig: VehicleRig, r: RideState) {
  const parts = rig.craft;
  const c = r.craft;
  if (!parts || !c) return;
  if (parts.body === 'surf') {
    const k = smooth(0, 1, c.stand);
    rig.seat.position.set(0, mix(PRONE, STOOD, k) - 0.14 * Math.sin(k * Math.PI), mix(-0.12, -0.1, k));
    rig.seat.rotation.set(mix(1.5, 0, smooth(0, 0.8, k)), SIDE_ON * 0.86 * k, 0, 'YXZ');
  } else if (parts.body === 'foil') rig.seat.rotation.set(0, SIDE_ON * 0.86, 0);
  if (parts.paddle) {
    // round its stroke: in at the catch ahead, back past the hip, out, and forward again clear of the water
    const u = c.stroke % 1;
    const at = c.effort;
    const pull = smooth(0.08, 0.6, u);
    const back = smooth(0.6, 1, u);
    const swing = pull * (1 - back);
    const lift = Math.sin(smooth(0.56, 1, u) * Math.PI);
    const z = seatZ(rig) + 0.35;
    // (the hand on top across over the water side; the blade out and down beside the hull)
    from.set(c.side * mix(0.1, 0.5 - 0.1 * lift, at), mix(0.78, 0.98 - 0.1 * swing, at), z + mix(0.05, 0.12 - 0.34 * swing, at));
    down.set(c.side * mix(0.62, 0.72 + 0.12 * lift, at), mix(0.12, -0.34 + 0.52 * lift, at), z + mix(-0.5, 0.75 - 1.3 * swing, at));
    parts.paddle.position.copy(from);
    parts.paddle.quaternion.setFromUnitVectors(DOWN, down.sub(from).normalize());
    // (which hand's on top goes with the side it's in on: the far one)
    rig.seat.userData.grips = c.side > 0 ? [rig.grips[1], rig.grips[0]] : rig.grips;
  }
}
const seatZ = (rig: VehicleRig) => rig.seat.position.z;

/** Whoever's on it, over how poseRider has them: what each does with their weight, their arms and their legs */
export function poseOnCraft(rig: Rig, body: WaterBody, r: RideState, time: number) {
  const c: Craft = r.craft ?? initialCraft();
  const lean = r.lean;
  if (body === 'jetski') {
    // up off the seat over the rough, and leant into the turn
    const up = smooth(0, 0.3, c.air) + 0.35 * smooth(10, 24, Math.abs(r.speed));
    rig.body.position.y += 0.1 * Math.min(1, up);
    rig.spine.rotation.x += 0.16 * Math.min(1, up);
    rig.spine.rotation.z -= r.steer * 0.12;
    return;
  }
  if (body === 'canoe') {
    // the back winds round for each stroke and unwinds through it
    const u = c.stroke % 1;
    const swing = smooth(0.08, 0.6, u) * (1 - smooth(0.6, 1, u));
    rig.spine.rotation.x += c.effort * (0.2 - 0.26 * swing);
    rig.spine.rotation.y += c.side * c.effort * (-0.4 + 0.75 * swing);
    rig.neck.rotation.y -= c.side * c.effort * (-0.4 + 0.75 * swing) * 0.85;
    rig.spine.rotation.z -= lean * 0.6;
    return;
  }
  const stood = body === 'foil' ? 1 : smooth(0, 1, c.stand);
  const speed = Math.abs(r.speed);
  // stood side on: knees bent, lower the harder it's going round, arms out, the head round to look where it's off to
  const low = 0.25 * Math.abs(r.steer) + 0.2 * smooth(0, 0.5, c.air) + (body === 'surf' ? 0.16 * smooth(4, 10, speed) : 0.05) + r.bump * 0.4;
  const wobble = 0.05 * Math.sin(time * 2.3) + 0.03 * Math.sin(time * 5.1);
  const stance = { hip: -0.55 - 0.55 * low, knee: 0.95 + 0.9 * low, ankle: -0.42 - 0.35 * low };
  // lying on it: the chest up, the arms a stroke each in turn
  const paddles = body === 'surf' ? c.stroke : 0;
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const u = (((paddles + (i ? 0.5 : 0)) % 1) + 1) % 1;
    const reach = u < 0.55 ? mix(-2.7, -0.15, smooth(0, 0.55, u)) : mix(-0.15, -2.7, smooth(0.55, 1, u));
    const over = u < 0.55 ? 0 : Math.sin(((u - 0.55) / 0.45) * Math.PI);
    const front = i === 0;
    const arm = { x: (front ? -0.25 : -0.1) + wobble * s, z: s * (0.95 + 0.35 * low + 0.25 * Math.abs(r.steer)) - r.steer * 0.25, e: front ? -0.35 : -0.55 };
    rig.shoulder[i].rotation.set(mix(reach, arm.x, stood), 0, mix(s * (0.35 + 0.35 * over), arm.z, stood));
    rig.elbow[i].rotation.x = mix(-0.25 - 0.9 * over, arm.e, stood);
    rig.hip[i].rotation.set(mix(0.03, stance.hip, stood), 0, mix(s * 0.05, s * 0.3, stood));
    // (popping up, the knees come through under you)
    const through = Math.sin(stood * Math.PI);
    rig.hip[i].rotation.x -= 0.9 * through;
    rig.knee[i].rotation.x = mix(0.06, stance.knee, stood) + 1.0 * through;
    rig.ankle[i].rotation.x = mix(0.9, stance.ankle, stood);
  }
  rig.body.position.y += -0.17 * low * stood;
  rig.spine.rotation.set(mix(-0.34, 0.2 + 0.3 * low, stood), 0.3 * stood * (0.4 + r.steer * 0.6), mix(0, -lean * 0.3, stood));
  rig.neck.rotation.set(mix(-0.75, -0.08 - 0.2 * low, stood), -1.05 * stood, 0);
}

/** How high your eyes are over it, and how far ahead of its middle */
export function craftEyes(body: WaterBody, r: RideState): [number, number] {
  if (body === 'surf') {
    const k = smooth(0, 1, r.craft?.stand ?? 0);
    return [mix(0.5, 1.5, k), mix(0.62, 0.05, k)];
  }
  return body === 'jetski' ? [1.42, -0.02] : body === 'canoe' ? [0.98, -0.95] : [1.62, 0.05];
}
/** (how high it flies, for the camera) */
export const FLIGHT = FLIES;
