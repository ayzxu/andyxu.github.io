/* Crowd — draws the people (crowdSim.ts moves them): MakeHuman figures
   (humans.ts), nine outfits skinned on the GPU, each person in their own
   skin tone, hair colour, top and trousers, thinner or heavier, some with a
   backpack. Until those load (or if they can't), simple figures in jointed
   parts stand in. Both are posed every frame through the same joints (hips,
   knees, ankles, shoulders, elbows, wrists, neck): a walk that lands on the
   heel and bends the knee through the swing, a run with the arms pumping,
   standing about (hands hanging, in pockets or arms folded, weight shifting,
   talking with a hand), sitting on the lawn (knees up, or leaning back on
   the hands), on the phone, looking round at you, waving, ducking, shaking a
   fist, winding up a throw, and sprawled on the ground after being knocked
   down, then getting up. Only those in view are drawn. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Act, GROUP_ROOM, palette, people, populate, stepCrowd, type Person } from './crowdSim';
import { HumanCrowd, Joint, loadHumans, type HumanSet } from './humans';
import type { PlayerState } from './runner';
import { sim, stepOf } from './sim';
import { joinGames, PLAY_ROOM, sportPose } from './fieldPlay';
import { BUSK_ROOM, buskPose, joinBuskers } from './busking';
import { joinLife, LIFE_ROOM } from './campusLife';
import { joinSpike } from './spikeballGame';
import { joinVolley } from './volleyGame';
import { stepHoopers } from './hoopers';
import { finishPose, holdHeld, type Arms } from './npcMotion';

/** room for the lawn games' players: four on the volleyball court, four round the spikeball net */
const LAWN_ROOM = 8;

/** People further than this aren't drawn */
const DRAW = 230;
/** Beyond the full-detail figures (`near`), lighter ones to here, lightest beyond */
const LOD_MID = 50;

/** Give a geometry a flat vertex colour (a multiplier on its instance colour) */
function tint(g: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(k), 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  return g;
}

/* the skeleton, for a person 1.75 m tall; +x is their left, +z ahead */
const HIP: [number, number] = [0.09, 0.935];
const THIGH = 0.44;
const SHIN = 0.43;
const SHOULDER: [number, number] = [0.2, 1.42];
const UPPER = 0.28;
const FORE = 0.26;
const NECK = 1.47;
const CHEST = 1.19;

function parts() {
  const hairCap = () => new THREE.SphereGeometry(0.113, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.53).translate(0, 0.148, -0.008);
  return {
    thigh: tint(new THREE.CapsuleGeometry(0.074, THIGH - 0.06, 4, 8).translate(0, -THIGH / 2, 0), 1),
    shin: tint(new THREE.CapsuleGeometry(0.056, SHIN - 0.06, 4, 8).translate(0, -SHIN / 2, 0), 1),
    shoe: tint(new RoundedBoxGeometry(0.1, 0.075, 0.26, 1, 0.03).translate(0, -0.028, 0.05), 1),
    body: tint(new THREE.CapsuleGeometry(0.155, 0.34, 4, 12).scale(1, 1, 0.64), 1),
    upper: tint(new THREE.CapsuleGeometry(0.05, UPPER - 0.05, 3, 6).translate(0, -UPPER / 2, 0), 1),
    fore: tint(new THREE.CapsuleGeometry(0.042, FORE - 0.04, 3, 6).translate(0, -FORE / 2, 0), 1),
    hand: tint(new THREE.SphereGeometry(0.046, 8, 6).scale(0.8, 1.15, 1).translate(0, -0.05, 0), 1),
    head: merge([
      tint(new THREE.SphereGeometry(0.105, 16, 12).scale(0.9, 1.04, 0.98).translate(0, 0.14, 0), 1),
      tint(new THREE.CylinderGeometry(0.042, 0.05, 0.12, 8).translate(0, 0.03, 0), 1),
      tint(new THREE.SphereGeometry(0.02, 6, 4).scale(0.7, 0.9, 1).translate(0, 0.128, 0.1), 0.92),
      tint(new THREE.SphereGeometry(0.014, 6, 4).translate(0.036, 0.155, 0.09), 0.08),
      tint(new THREE.SphereGeometry(0.014, 6, 4).translate(-0.036, 0.155, 0.09), 0.08),
    ]),
    hair: [
      tint(hairCap(), 1),
      merge([tint(hairCap(), 1), tint(new THREE.CapsuleGeometry(0.085, 0.2, 3, 8).scale(1.15, 1, 0.5).translate(0, 0.06, -0.066), 1)]),
      merge([tint(hairCap(), 1), tint(new THREE.SphereGeometry(0.048, 8, 6).translate(0, 0.25, -0.07), 1)]),
      merge([
        tint(new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 1.12, 1).translate(0, 0.152, -0.004), 1),
        tint(new THREE.SphereGeometry(0.03, 6, 4).translate(0, 0.29, -0.004), 1.15),
      ]),
    ],
    pack: tint(new RoundedBoxGeometry(0.3, 0.36, 0.14, 1, 0.04), 1),
  };
}

/* --- Posing ------------------------------------------------------------------------- */

/** A limb's joints: [rx, rz] where it meets the body (negative rx swings
    it forward, rz out to the side: + for the left), then the bend at the
    middle joint (knee: + folds the shin back; elbow: − folds the forearm
    forward) and the end (ankle; for the arm, how far the forearm turns in) */
type Limb = { rx: number; rz: number; bend: number; end: number };
type Pose = {
  legL: Limb;
  legR: Limb;
  armL: Limb;
  armR: Limb;
  /** head: nod (+ down) and turn */
  nod: number;
  turn: number;
  /** the whole body: tipped forward (+), and raised or lowered */
  lean: number;
  lift: number;
};

const limb = (): Limb => ({ rx: 0, rz: 0, bend: 0, end: 0 });
const set = (l: Limb, rx: number, rz: number, bend: number, end: number) => {
  l.rx = rx;
  l.rz = rz;
  l.bend = bend;
  l.end = end;
};
/** feet flat: the ankle undoes the hip and knee (and the body's tip) */
const flatFoot = (l: Limb, lean: number) => (l.end = -(l.rx + l.bend + lean));

/** How someone stands (or sits, or walks) this frame, for a figure whose
    hips are `hipY` up */
function poseOf(w: Person, t: number, out: Pose, hipY = HIP[1]): Pose {
  const seed = w.seed * 50;
  const habit = Math.floor(w.seed * 3);
  const { legL, legR, armL, armR } = out;
  out.nod = 0;
  out.turn = w.gaze;
  out.lean = 0;
  out.lift = 0;
  set(legL, 0, 0.03, 0.06, 0);
  set(legR, 0, -0.03, 0.06, 0);
  set(armL, 0.04, 0.08, -0.15, 0);
  set(armR, 0.04, -0.08, -0.15, 0);

  if (w.kind === 'sit') {
    if (Math.floor(w.seed * 13) % 2 === 0) {
      // knees up, forearms resting on them
      out.lean = 0.1;
      set(legL, -2.32 - out.lean, 0.1, 2.05, 0);
      set(legR, -2.28 - out.lean, -0.1, 2.0, 0);
      set(armL, -0.85, 0.14, -0.85, -0.25);
      set(armR, -0.85, -0.14, -0.85, 0.25);
    } else {
      // legs out in front, leaning back on the hands
      out.lean = -0.38;
      set(legL, -1.5 - out.lean, 0.08, 0.3, 0);
      set(legR, -1.5 - out.lean, -0.12, 0.08, 0);
      set(armL, 0.45 - out.lean, 0.28, -0.1, 0);
      set(armR, 0.45 - out.lean, -0.28, -0.1, 0);
    }
    // sat on the ground (the hips turn with the lean, about the feet)
    out.lift = 0.15 - hipY * Math.cos(out.lean);
    flatFoot(legL, out.lean);
    flatFoot(legR, out.lean);
    out.nod = -0.05 + 0.08 * Math.sin(t * 0.5 + seed);
  } else if (w.gait > 0.15 && !w.fall) {
    // the gait: the left leg at phase, the right half a stride behind
    const run = w.gait > 2.6;
    const a = run ? Math.min(0.78, 0.3 + 0.12 * w.gait) : Math.min(0.46, 0.18 + 0.19 * w.gait);
    const swing = run ? 1.75 : 1.05;
    const stance = run ? 0.32 : 0.08;
    let drop = 0;
    for (const [leg, arm, ph] of [
      [legL, armL, w.phase],
      [legR, armR, w.phase + Math.PI],
    ] as const) {
      const fwd = a * Math.sin(ph);
      leg.rx = -fwd;
      // the knee folds through the swing (most just after toe-off) and gives
      // a little as the foot takes the weight
      leg.bend = swing * Math.max(0, Math.cos(ph + 0.45)) ** 1.3 + stance * Math.max(0, -Math.cos(ph + 0.3));
      // heel first, then rolling off the toe
      leg.end = -(leg.rx + leg.bend) * 0.85 + (run ? 0 : 0.18 * Math.sin(ph + 2.6));
      drop = Math.max(drop, hipY * (1 - Math.cos(fwd)));
      // arms swing against the legs; elbows bent, a lot when running
      arm.rx = fwd * (run ? 0.95 : 0.6);
      arm.bend = run ? -1.45 - 0.2 * Math.sin(ph) : -0.22 - 0.3 * Math.max(0, -Math.sin(ph));
    }
    armL.rz = run ? 0.14 : 0.07;
    armR.rz = -armL.rz;
    out.lift = -drop * (run ? 0.5 : 0.9) + (run ? Math.abs(Math.cos(w.phase)) * 0.07 : Math.abs(Math.cos(w.phase)) * 0.015);
    out.lean = run ? 0.2 : 0.035 + w.gait * 0.015;
  } else {
    // standing about: weight on one leg then the other, and what they do with their hands
    const shift = Math.sin(t * 0.33 + seed);
    legL.bend = 0.05 + 0.14 * Math.max(0, shift);
    legR.bend = 0.05 + 0.14 * Math.max(0, -shift);
    legL.rx = -legL.bend * 0.4;
    legR.rx = -legR.bend * 0.4;
    flatFoot(legL, 0);
    flatFoot(legR, 0);
    out.lift = -0.02 * Math.abs(shift);
    if (habit === 1) {
      // hands in pockets
      set(armL, 0.15, 0.12, -0.5, 0.25);
      set(armR, 0.15, -0.12, -0.5, -0.25);
    } else if (habit === 2) {
      // arms folded
      set(armL, -0.22, 0.12, -1.5, -1.15);
      set(armR, -0.2, -0.12, -1.55, 1.15);
    } else {
      armL.rx = 0.04 + 0.04 * Math.sin(t * 1.3 + seed);
      armR.rx = 0.04 + 0.04 * Math.sin(t * 1.1 + seed * 1.7);
    }
    if (w.kind === 'stand' && Math.sin(t * 0.55 + seed) > 0.5) {
      // talking, with a hand
      set(armR, -0.32 + 0.12 * Math.sin(t * 3.1 + seed), -0.1, -1.25 + 0.2 * Math.sin(t * 4.3 + seed), 0.3 * Math.sin(t * 2.3));
    }
    out.nod = 0.05 * Math.sin(t * 0.4 + seed);
    if (w.kind === 'walk' && w.pause > 0) {
      // on the phone, both hands
      set(armR, -0.42, 0.2, -1.5, 0.45);
      set(armL, -0.38, -0.2, -1.45, -0.45);
      out.nod = 0.5;
      out.turn *= 0.3;
    }
  }

  if (w.play) sportPose(w, out);
  if (w.busk) buskPose(w, t, out);
  const jig = (k: number) => Math.sin(t * k + seed);
  switch (w.react) {
    case Act.Dodge:
    case Act.Stagger: {
      // caught off balance: the elbows come up and a little out, the weight
      // rocks back, and it all settles again (eased in and out of whatever
      // they were doing, not flung wide)
      const k = Math.sin(Math.PI * Math.min(1, w.reactT / (w.react === Act.Dodge ? 0.9 : 0.6)));
      const sway = 0.07 * Math.sin(w.reactT * 8 + seed);
      const to = (l: Limb, rx: number, rz: number, bend: number) => {
        l.rx += (rx - l.rx) * k;
        l.rz += (rz - l.rz) * k;
        l.bend += (bend - l.bend) * k;
        l.end *= 1 - k;
      };
      to(armL, -0.2, 0.5 + sway, -0.95);
      to(armR, 0.15, -(0.42 - sway), -0.8);
      if (w.hop > 0.03) {
        set(legL, -0.55, 0.06, 0.9, 0);
        set(legR, 0.2, -0.06, 0.6, 0);
      }
      out.lean -= 0.07 * k;
      out.nod += (-0.12 - out.nod) * k;
      out.turn *= 1 - k;
      break;
    }
    case Act.Shake:
      set(armR, -2.2 + 0.18 * jig(22), -0.12, -0.95, 0);
      break;
    case Act.Wave:
      // the arm out to the side, the forearm standing up from it, waving
      set(armR, 0.2, -1.3, 0, -1.55 + 0.38 * Math.sin(w.reactT * 13));
      out.turn = 0;
      break;
    case Act.Throw:
      if (w.reactT < 0.55) {
        const k = w.reactT / 0.55;
        set(armR, 2.2 * k, -0.25, -1.4 * k, 0);
      } else set(armR, -1.7, -0.1, -0.2, 0);
      break;
    case Act.Knocked:
      set(armL, -0.4, 1.5 + 0.4 * jig(19), -0.4, 0);
      set(armR, -0.2, -(1.4 + 0.4 * jig(17)), -0.6, 0);
      set(legL, -0.5, 0.25, 0.7, 0);
      set(legR, 0.25, -0.2, 0.4, 0);
      out.turn = 0;
      break;
    case Act.Down:
    case Act.GetUp: {
      // sprawled: limbs out; getting up, through a crouch
      const up = w.react === Act.GetUp ? Math.sin(Math.PI * (1 - w.fall)) : 0;
      set(armL, -0.3 * up, 1.1 * (1 - up) + 0.2, -0.3 - 0.8 * up, 0);
      set(armR, -0.3 * up, -1.0 * (1 - up) - 0.2, -0.4 - 0.8 * up, 0);
      set(legL, -0.1 - 1.2 * up, 0.22 * (1 - up), 0.15 + 1.8 * up, 0);
      set(legR, 0.05 - 1.1 * up, -0.18 * (1 - up), 0.4 + 1.6 * up, 0);
      flatFoot(legL, 0);
      flatFoot(legR, 0);
      out.lift -= 0.38 * up;
      out.turn = 0;
      out.nod = -0.2 * (1 - up);
      break;
    }
  }
  return out;
}

/* --- Drawing ------------------------------------------------------------------------ */

type Props = {
  player: React.RefObject<PlayerState>;
  walkers: number;
  /** metres within which people are drawn in full detail */
  near: number;
  still: boolean;
};

export function Crowd({ player, walkers, near, still }: Props) {
  const { camera } = useThree();
  const kit = useMemo(() => {
    const geos = parts();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.5 });
    const max = walkers + GROUP_ROOM + PLAY_ROOM + BUSK_ROOM + LIFE_ROOM + LAWN_ROOM;
    const white = new THREE.Color(1, 1, 1);
    const make = (geo: THREE.BufferGeometry, n: number, shadow = true) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.count = 0;
      for (let i = 0; i < n; i++) m.setColorAt(i, white);
      return m;
    };
    return {
      geos,
      mat,
      thighs: make(geos.thigh, max * 2),
      shins: make(geos.shin, max * 2),
      shoes: make(geos.shoe, max * 2, false),
      body: make(geos.body, max),
      uppers: make(geos.upper, max * 2),
      fores: make(geos.fore, max * 2),
      hands: make(geos.hand, max * 2, false),
      head: make(geos.head, max),
      hair: geos.hair.map((g) => make(g, max, false)),
      pack: make(geos.pack, max),
      max,
    };
  }, [walkers]);
  useEffect(
    () => () => {
      const g = kit.geos;
      for (const geo of [g.thigh, g.shin, g.shoe, g.body, g.upper, g.fore, g.hand, g.head, g.pack, ...g.hair]) geo.dispose();
      kit.mat.dispose();
    },
    [kit],
  );

  // the real figures, once they've loaded
  const [figures, setFigures] = useState<HumanSet | null>(null);
  useEffect(() => {
    let live = true;
    void loadHumans().then((set) => {
      if (live) setFigures(set);
    });
    return () => {
      live = false;
    };
  }, []);
  const human = useMemo(() => (figures ? new HumanCrowd(figures, kit.max) : null), [figures, kit.max]);
  useEffect(() => () => human?.dispose(), [human]);

  const ready = useRef(false);
  useEffect(() => {
    const s = player.current;
    if (!s) return;
    populate(walkers, s.x, s.z);
    joinGames();
    joinBuskers();
    joinVolley();
    joinSpike();
    joinLife();
    ready.current = true;
    return () => {
      people.length = 0;
    };
  }, [walkers, player]);

  const tmp = useMemo(
    () => ({
      base: new THREE.Matrix4(),
      local: new THREE.Matrix4(),
      a: new THREE.Matrix4(),
      b: new THREE.Matrix4(),
      c: new THREE.Matrix4(),
      j: new THREE.Matrix4(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      v: new THREE.Vector3(),
      sc: new THREE.Vector3(),
      frustum: new THREE.Frustum(),
      pv: new THREE.Matrix4(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 1.3),
      fwd: new THREE.Vector3(),
      pose: { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 } as Pose,
      arms: { sx: 0, sy: 0, sz: 0, upper: 0, fore: 0 } as Arms,
      hairN: [0, 0, 0, 0],
    }),
    [],
  );

  useFrame((_, delta) => {
    const s = player.current;
    if (!s || !ready.current) return;
    const dt = stepOf(delta);
    const t = still ? 0 : sim.time;

    camera.getWorldDirection(tmp.fwd);
    const unseen = (x: number, z: number) => {
      const dx = x - camera.position.x;
      const dz = z - camera.position.z;
      return dx * tmp.fwd.x + dz * tmp.fwd.z < -8 || Math.hypot(dx, dz) > 240;
    };
    if (dt > 0) stepCrowd(dt, s, unseen);
    // the basketball players: turns, nudges, landings, the ball in hand (npcMotion.ts)
    stepHoopers(dt);

    tmp.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    tmp.frustum.setFromProjectionMatrix(tmp.pv);
    const camX = camera.position.x;
    const camZ = camera.position.z;
    let n = 0;
    let packs = 0;
    const hairN = tmp.hairN;
    hairN.fill(0);
    const pose = tmp.pose;
    const put = (mesh: THREE.InstancedMesh, i: number, m: THREE.Matrix4, colour: THREE.Color) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour);
    };
    /** parent × (a move to (x, y, z), then a turn rx, ry, rz), into `out` */
    const joint = (out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder = 'XYZ') => {
      tmp.e.set(rx, ry, rz, order);
      tmp.j.makeRotationFromEuler(tmp.e).setPosition(x, y, z);
      return out.multiplyMatrices(parent, tmp.j);
    };

    if (human) human.begin();
    for (const w of people) {
      if (n >= kit.max) break;
      const far = Math.hypot(w.x - camX, w.z - camZ);
      if (far > DRAW) continue;
      tmp.sphere.center.set(w.x, w.y + 1, w.z);
      if (!tmp.frustum.intersectsSphere(tmp.sphere)) continue;
      const L = w.look;
      const model = human ? Math.floor(L.body * human.models.length) : -1;
      const sk = human ? human.models[model].skeleton : null;
      if (w.busk) w.busk.sk = sk;
      poseOf(w, t, pose, sk ? sk.hip[1] : HIP[1]);
      // the figures are made at their own heights, so vary them less
      const size = sk ? 1 + (L.size - 1) * 0.6 : L.size;
      // a basketball player's last touches: blended from what was shown,
      // hands on the ball, drawn where their nudge has glided to
      let gx = 0;
      let gz = 0;
      if (w.play) {
        const a = tmp.arms;
        if (sk) {
          a.sx = sk.shoulder[0];
          a.sy = sk.shoulder[1];
          a.sz = sk.shoulder[2];
          a.upper = sk.upper;
          a.fore = sk.fore;
        } else {
          a.sx = SHOULDER[0] * (0.85 + 0.15 * L.girth);
          a.sy = SHOULDER[1];
          a.sz = 0;
          a.upper = UPPER;
          a.fore = FORE;
        }
        const mo = finishPose(w, pose, dt, size, a);
        if (mo) {
          gx = mo.ox;
          gz = mo.oz;
        } else holdHeld(w, pose, size, a);
      }
      // knocked over: tipped about the feet onto the back (or front), lying
      // a body's depth off the ground
      const f = w.fall * w.fall * (3 - 2 * w.fall);
      tmp.e.set(pose.lean - f * w.fallBack * (Math.PI / 2), w.yaw + w.spin, 0, 'YXZ');
      tmp.q.setFromEuler(tmp.e);
      tmp.base.compose(tmp.v.set(w.x + gx, w.y + w.hop + (pose.lift * (1 - f) + 0.12 * f) * size, w.z + gz), tmp.q, tmp.sc.setScalar(size));
      if (w.busk) {
        // for the instrument in their hands (Buskers.tsx)
        w.busk.frame.copy(tmp.base);
        w.busk.seen = sim.time;
      }

      const pants = palette.pants[L.pants];
      const shirt = palette.shirts[L.shirt];
      const skin = palette.skins[L.skin];
      if (human && sk) {
        // each joint turns about its place on the figure at rest
        const row = n;
        human.joint(row, Joint.Body, tmp.base, 0, 0, 0);
        const [hx, hy, hz] = sk.hip;
        for (let side = 0; side < 2; side++) {
          const l = side ? pose.legR : pose.legL;
          const x = side ? -hx : hx;
          joint(tmp.a, tmp.base, x, hy, hz, l.rx, 0, l.rz);
          human.joint(row, Joint.ThighL + side, tmp.a, x, hy, hz);
          joint(tmp.b, tmp.a, 0, -sk.thigh, 0, l.bend, 0, 0);
          human.joint(row, Joint.ShinL + side, tmp.b, x, hy - sk.thigh, hz);
          joint(tmp.c, tmp.b, 0, -sk.shin, 0, l.end, 0, 0);
          human.joint(row, Joint.FootL + side, tmp.c, x, hy - sk.thigh - sk.shin, hz);
        }
        const [ax, ay, az] = sk.shoulder;
        for (let side = 0; side < 2; side++) {
          const l = side ? pose.armR : pose.armL;
          const x = side ? -ax : ax;
          joint(tmp.a, tmp.base, x, ay, az, l.rx, 0, l.rz);
          human.joint(row, Joint.UpperL + side, tmp.a, x, ay, az);
          joint(tmp.b, tmp.a, 0, -sk.upper, 0, l.bend, 0, l.end);
          human.joint(row, Joint.ForeL + side, tmp.b, x, ay - sk.upper, az);
          joint(tmp.c, tmp.b, 0, -sk.fore, 0, 0, 0, 0);
          human.joint(row, Joint.HandL + side, tmp.c, x, ay - sk.upper - sk.fore, az);
        }
        const [nx, ny, nz] = sk.neck;
        joint(tmp.a, tmp.base, nx, ny, nz, pose.nod, pose.turn, 0, 'YXZ');
        human.joint(row, Joint.Head, tmp.a, nx, ny, nz);
        human.colours(row, skin, palette.hairs[L.hair], shirt, pants, Math.max(0, (L.girth - 0.92) / 0.22) ** 1.5 * 0.75);
        human.draw(model, far < near ? 0 : far < LOD_MID ? 1 : 2, row);
        if (L.pack >= 0) {
          tmp.local.makeTranslation(0, ay - 0.24, sk.back - 0.075);
          put(kit.pack, packs++, tmp.m.multiplyMatrices(tmp.base, tmp.local), palette.packs[L.pack]);
        }
        n++;
        continue;
      }

      const shoe = palette.shoes[L.shoes];
      // legs: thigh, shin, shoe
      for (let side = 0; side < 2; side++) {
        const l = side ? pose.legR : pose.legL;
        const i = n * 2 + side;
        joint(tmp.a, tmp.base, side ? -HIP[0] : HIP[0], HIP[1], 0, l.rx, 0, l.rz);
        put(kit.thighs, i, tmp.a, pants);
        joint(tmp.b, tmp.a, 0, -THIGH, 0, l.bend, 0, 0);
        put(kit.shins, i, tmp.b, L.shorts ? skin : pants);
        joint(tmp.c, tmp.b, 0, -SHIN, 0, l.end, 0, 0);
        put(kit.shoes, i, tmp.c, shoe);
      }
      tmp.local.makeScale(L.girth, 1, L.girth).setPosition(0, CHEST, 0);
      put(kit.body, n, tmp.m.multiplyMatrices(tmp.base, tmp.local), shirt);
      // arms: upper arm, forearm (turned in by `end`), hand
      const sx = SHOULDER[0] * (0.85 + 0.15 * L.girth);
      for (let side = 0; side < 2; side++) {
        const l = side ? pose.armR : pose.armL;
        const i = n * 2 + side;
        joint(tmp.a, tmp.base, side ? -sx : sx, SHOULDER[1], 0, l.rx, 0, l.rz);
        put(kit.uppers, i, tmp.a, shirt);
        joint(tmp.b, tmp.a, 0, -UPPER, 0, l.bend, 0, l.end);
        put(kit.fores, i, tmp.b, L.sleeves ? shirt : skin);
        joint(tmp.c, tmp.b, 0, -FORE, 0, 0, 0, 0);
        put(kit.hands, i, tmp.c, skin);
      }
      joint(tmp.a, tmp.base, 0, NECK, 0, pose.nod, pose.turn, 0, 'YXZ');
      put(kit.head, n, tmp.a, skin);
      const style = L.style;
      put(kit.hair[style], hairN[style]++, tmp.a, style === 3 ? palette.shirts[L.hat] : palette.hairs[L.hair]);
      if (L.pack >= 0) {
        tmp.local.makeTranslation(0, CHEST - 0.02, -0.1 - 0.07 * L.girth);
        put(kit.pack, packs++, tmp.m.multiplyMatrices(tmp.base, tmp.local), palette.packs[L.pack]);
      }
      n++;
    }
    const done = (m: THREE.InstancedMesh, count: number) => {
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    done(kit.pack, packs);
    if (human) {
      human.end();
      return;
    }
    for (const m of [kit.thighs, kit.shins, kit.shoes, kit.uppers, kit.fores, kit.hands]) done(m, n * 2);
    done(kit.body, n);
    done(kit.head, n);
    kit.hair.forEach((m, k) => done(m, hairN[k]));
  });

  const shown = human ? [...human.meshes.flat(), kit.pack] : [kit.thighs, kit.shins, kit.shoes, kit.body, kit.uppers, kit.fores, kit.hands, kit.head, kit.pack, ...kit.hair];
  return (
    <>
      {shown.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}
