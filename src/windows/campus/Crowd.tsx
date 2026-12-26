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

import { anyClaimed, clearedAt, playersOnAreas } from './keepOff';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Act, GROUP_ROOM, palette, people, populate, stepCrowd, type Person } from './crowdSim';
import { HumanCrowd, Joint, loadHumans, type HumanSet, type Skeleton } from './humans';
import { TUCKED, type PlayerState } from './runner';
import { sim, stepOf } from './sim';
import { joinGames, PLAY_ROOM } from './fieldPlay';
import { BUSK_ROOM, joinBuskers } from './busking';
import { joinLife, LIFE_ROOM } from './campusLife';
import { roomToChat } from './elbowRoom';
import { photo } from './photo';
import { DogPack, holdLead, stepDogs } from './dogs';
import { setDark } from './cityCrowd';
import { clearStays, keepStays, STAY_ROOM } from './cityStay';
import { resetWalks } from './cityWalks';
import { getCampusGraphics } from './graphics';
import { clearFalls, stepFalls, type Limp } from './falls';
import { Part } from './ragdoll';
import { boardRiders, carry, offRiders, RIDER_ROOM, riders } from './wheelRiders';
import { joinSpike } from './spikeballGame';
import { joinVolley } from './volleyGame';
import { stepHoopers } from './hoopers';
import { type Arms } from './npcMotion';
import { WAIST, notePalms, rackets, RACKET_REACH, type Legs } from './contact';

/** room for the lawn games' players: four on the volleyball court, four round the spikeball net */
const LAWN_ROOM = 8;

/** everyone drawn: on the ground, and up on the Ferris wheel */
const EVERYONE = [people, riders];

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

import { floorAt } from './world';
import { easePose } from './poseEase';
import { CrowdFists } from './fists';
import { clenched, endScraps, scrapPose } from './scrap';
import { CHEST, FORE, HIP, NECK, SHIN, SHOULDER, THIGH, UPPER, LYING, fallenTilt, finishPlayer, floorLimbs, limb, poseOf, rise, type Pose } from './crowdPose';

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
    racket: racketGeometry(),
  };
}

/** A tennis racket in the hand's frame (at the wrist, the arm along −y): the
    grip in the palm, the shaft on through the fist, the head's middle
    RACKET_REACH past the palm, its face square to the palm's */
function racketGeometry(): THREE.BufferGeometry {
  const palm = 0.07;
  const headY = -(palm + RACKET_REACH);
  const colour = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const geo = g.index ? g.toNonIndexed() : g;
    const n = geo.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    geo.deleteAttribute('uv');
    return geo;
  };
  const grip = colour(new THREE.CylinderGeometry(0.017, 0.015, 0.2, 8).translate(0, -palm + 0.02, 0), '#2a2a2e');
  const shaft = colour(new THREE.CylinderGeometry(0.011, 0.011, 0.14, 6).translate(0, -palm - 0.13, 0), '#3a3f4a');
  const head = colour(new THREE.TorusGeometry(0.128, 0.011, 6, 22).scale(0.82, 1.12, 1).rotateY(Math.PI / 2).translate(0, headY, 0), '#c23a2c');
  const strings = colour(new THREE.CircleGeometry(0.122, 18).scale(0.82, 1.12, 1).rotateY(Math.PI / 2).translate(0, headY, 0), '#d9dcc4');
  const back = colour(new THREE.CircleGeometry(0.122, 18).scale(0.82, 1.12, 1).rotateY(-Math.PI / 2).translate(0, headY, 0), '#d9dcc4');
  return merge([grip, shaft, head, strings, back]);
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
    const max = walkers + GROUP_ROOM + PLAY_ROOM + BUSK_ROOM + LIFE_ROOM + LAWN_ROOM + RIDER_ROOM + STAY_ROOM;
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
      racket: make(geos.racket, 16),
      max,
    };
  }, [walkers]);
  useEffect(
    () => () => {
      const g = kit.geos;
      for (const geo of [g.thigh, g.shin, g.shoe, g.body, g.upper, g.fore, g.hand, g.head, g.pack, g.racket, ...g.hair]) geo.dispose();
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
  // the hands of anybody who's fighting, closed
  const fists = useMemo(() => new CrowdFists(), []);
  useEffect(() => () => fists.dispose(), [fists]);
  const pack = useMemo(() => new DogPack(kit.mat), [kit]);
  useEffect(() => () => pack.dispose(), [pack]);
  const about = useRef<THREE.Group>(null);
  const human = useMemo(() => (figures ? new HumanCrowd(figures, kit.max) : null), [figures, kit.max]);
  useEffect(() => () => human?.dispose(), [human]);

  const ready = useRef(false);
  useEffect(() => {
    const s = player.current;
    if (!s) return;
    populate(walkers, s.x, s.z, roomToChat);
    joinGames();
    joinBuskers();
    joinVolley();
    joinSpike();
    joinLife();
    boardRiders();
    ready.current = true;
    return () => {
      endScraps();
      clearFalls();
      clearStays();
      resetWalks();
      people.length = 0;
      offRiders();
    };
  }, [walkers, player]);

  const tmp = useMemo(
    () => ({
      base: new THREE.Matrix4(),
      torso: new THREE.Matrix4(),
      local: new THREE.Matrix4(),
      a: new THREE.Matrix4(),
      b: new THREE.Matrix4(),
      c: new THREE.Matrix4(),
      j: new THREE.Matrix4(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      q2: new THREE.Quaternion(),
      e: new THREE.Euler(),
      v: new THREE.Vector3(),
      sc: new THREE.Vector3(),
      frustum: new THREE.Frustum(),
      pv: new THREE.Matrix4(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 1.3),
      fwd: new THREE.Vector3(),
      pose: { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: 0, lift: 0 } as Pose,
      arms: { sx: 0, sy: 0, sz: 0, upper: 0, fore: 0 } as Arms,
      legs: { hx: 0, hy: 0, hz: 0, thigh: 0, shin: 0 } as Legs,
      white: new THREE.Color(1, 1, 1),
      drawAt: { gx: 0, gz: 0 },
      origin: { x: 0, z: 0 },
      hairN: [0, 0, 0, 0],
      ours: new Set<Person>(),
    }),
    [],
  );

  /** which figure someone's drawn as: any of them, or in a football kit
      one of those in short sleeves (the kit's painted over the rest) */
  const modelOf = useMemo(() => {
    const models = human?.models ?? [];
    const bare = models.flatMap((m, i) => (m.name === 'tee-jeans' ? [i] : []));
    // (to run in: shorts, or leggings)
    const sporty = models.flatMap((m, i) => (/sport|shorts|white-tee/.test(m.name) ? [i] : []));
    return (w: Person) => {
      const from = w.look.kit && bare.length ? bare : w.look.sporty && sporty.length ? sporty : null;
      return from ? from[Math.floor(w.look.body * from.length)] : Math.floor(w.look.body * models.length);
    };
  }, [human]);

  /** the figure someone's drawn as: its joints, and how big it is */
  const lookOf = useMemo(() => {
    const out = { sk: null as Skeleton | null, size: 1 };
    return (w: Person) => {
      out.sk = human ? human.models[modelOf(w)].skeleton : null;
      // (the figures are made at their own heights, so vary them less)
      out.size = out.sk ? 1 + (w.look.size - 1) * 0.6 : w.look.size;
      return out;
    };
  }, [human, modelOf]);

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
    if (dt > 0) {
      const dark = getCampusGraphics().time === 'night';
      setDark(dark);
      stepCrowd(dt, s, unseen, photo.on ? photo : undefined);
      const on = photo.on ? photo : s.mode === 'ride' ? s.ride : s;
      keepStays(dt, on.x, on.z, dark);
      stepDogs(people, dt, t);
    }
    // whoever's been run over: ragdolls, till they're up again
    if (dt > 0) stepFalls(dt, t, s, lookOf);
    // the basketball players: turns, nudges, landings, the ball in hand
    // (npcMotion.ts); held as they are while the world's stopped for a
    // photo, hands still on the ball (contact.ts asks for them each frame
    // the games run)
    if (dt > 0) stepHoopers(dt);

    tmp.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    tmp.frustum.setFromProjectionMatrix(tmp.pv);
    const camX = camera.position.x;
    const camZ = camera.position.z;
    // all of them are placed from somewhere near you, and not from the middle
    // of the campus: a city's tens of kilometres off, where a graphics card
    // can only tell places a few millimetres apart, and they'd shiver
    const from = tmp.origin;
    from.x = Math.abs(camX) < 4000 && Math.abs(camZ) < 4000 ? 0 : Math.round(camX / 64) * 64;
    from.z = from.x === 0 && Math.abs(camZ) < 4000 ? 0 : Math.round(camZ / 64) * 64;
    about.current?.position.set(from.x, 0, from.z);
    let n = 0;
    let packs = 0;
    let held = 0;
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
    /** the same for a part of them that may be a ragdoll's: turned as that has it, or part of the way there as they get up */
    let limp: Limp | null = null;
    const hung = (part: number, out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder = 'XYZ') => {
      if (!limp) return joint(out, parent, x, y, z, rx, ry, rz, order);
      tmp.q.setFromEuler(tmp.e.set(rx, ry, rz, order)).slerp(tmp.q2.fromArray(limp.now.turns, part * 4), limp.weight);
      tmp.j.makeRotationFromQuaternion(tmp.q).setPosition(x, y, z);
      return out.multiplyMatrices(parent, tmp.j);
    };

    /** the trunk, bent and turned on the hips (just the body, if it isn't) */
    const trunkOf = (hy: number) => {
      const { bend, twist, side } = pose;
      if (!bend && !twist && !side && !limp) return tmp.base;
      hung(Part.Chest, tmp.torso, tmp.base, 0, hy + WAIST, 0, bend ?? 0, twist ?? 0, side ?? 0, 'YXZ');
      return tmp.torso.multiply(tmp.local.makeTranslation(0, -hy - WAIST, 0));
    };

    const cleared = anyClaimed();
    if (cleared) playersOnAreas(tmp.ours);
    if (human) human.begin();
    fists.begin();
    for (const list of EVERYONE) for (const w of list) {
      if (n >= kit.max) break;
      // (up with their car, before asking whether they're in view)
      if (w.aloft) carry(w);
      const far = Math.hypot(w.x - camX, w.z - camZ);
      if (far > DRAW) continue;
      tmp.sphere.center.set(w.x, w.y + w.hop + (w.limp ? 0.3 : 1), w.z);
      if (!tmp.frustum.intersectsSphere(tmp.sphere)) continue;
      // (on ground a game's cleared for itself, and not one of its own)
      if (cleared && !tmp.ours.has(w) && clearedAt(w.x, w.z)) continue;
      const L = w.look;
      const model = human ? modelOf(w) : -1;
      const { sk, size } = lookOf(w);
      if (w.busk) w.busk.sk = sk;
      if (w.aloft) w.aloft.sk = sk;
      poseOf(w, t, pose, sk ? sk.hip[1] : HIP[1], sk ?? undefined);
      // a basketball player's last touches: blended from what was shown,
      // hands on the ball, drawn where their nudge has glided to
      let gx = 0;
      let gz = 0;
      limp = w.limp ?? null;
      if (w.play && !limp) {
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
        // blended from what was shown, hands on the ball, and whatever else
        // the game says they're touching (the hand, a racket or a foot on it)
        const lg = tmp.legs;
        if (sk) {
          lg.hx = sk.hip[0];
          lg.hy = sk.hip[1];
          lg.hz = sk.hip[2];
          lg.thigh = sk.thigh;
          lg.shin = sk.shin;
        } else {
          lg.hx = HIP[0];
          lg.hy = HIP[1];
          lg.hz = 0;
          lg.thigh = THIGH;
          lg.shin = SHIN;
        }
        finishPlayer(w, pose, dt, size, a, lg, tmp.drawAt);
        gx = tmp.drawAt.gx;
        gz = tmp.drawAt.gz;
      }
      const racket = rackets.has(w) && w.fall === 0 && held < 16;
      // knocked over: tipped about the feet onto the back (or front), lying
      // a body's depth off the ground
      const f = w.fall * w.fall * (3 - 2 * w.fall);
      // getting up: sat up (or pushed up), the hips over the feet, then stood
      const up = w.react === Act.GetUp ? rise(pose, 1 - w.fall, w.fallBack, w.seed) : null;
      // (no arm or shin through the ground they're lying on)
      if (!up) floorLimbs(pose, f, w.fallBack);
      // (from what they were doing into what they're doing now)
      if (!w.play && !w.busk) easePose(w, pose, dt, w.fall);
      // (hands up, or just been hit: a body that goes about it properly)
      if (w.scrap) {
        const lg = tmp.legs;
        lg.hx = sk ? sk.hip[0] : HIP[0];
        lg.hy = sk ? sk.hip[1] : HIP[1];
        lg.hz = sk ? sk.hip[2] : 0;
        lg.thigh = sk ? sk.thigh : THIGH;
        lg.shin = sk ? sk.shin : SHIN;
        scrapPose(w, pose, dt, size, lg);
      }
      if (!w.play && w.react === Act.Throw) {
        // (someone throwing a snowball back: where their hand is, for it to leave from)
        const a = tmp.arms;
        a.sx = sk ? sk.shoulder[0] : SHOULDER[0] * (0.85 + 0.15 * L.girth);
        a.sy = sk ? sk.shoulder[1] : SHOULDER[1];
        a.sz = sk ? sk.shoulder[2] : 0;
        a.upper = sk ? sk.upper : UPPER;
        a.fore = sk ? sk.fore : FORE;
        notePalms(w, pose, size, a);
      }
      // laid along the ground as it is there: on a slope, with it (their
      // head's end of the grass against their feet's), not through it
      let slope = 0;
      if (f > 0.02 && w.hop <= 0.02) {
        const way = -w.fallBack;
        const hx = w.x + gx + Math.sin(w.yaw + w.spin) * way * 1.5 * size;
        const hz = w.z + gz + Math.cos(w.yaw + w.spin) * way * 1.5 * size;
        slope = Math.atan2(floorAt(hx, hz, w.y + 1).y - w.y, 1.5 * size) * f;
      }
      if (up) {
        // (the slope they lay along, let go of as they sit up)
        const lie = Math.max(0, 1 - (1 - w.fall) / 0.3);
        // (and back into however they stand, as they come upright)
        const stood = Math.max(0, 1 - w.fall / 0.3);
        tmp.e.set(up.tilt + w.fallBack * slope * lie + pose.lean * stood, w.yaw + w.spin, 0, 'YXZ');
        tmp.q.setFromEuler(tmp.e);
        const ax = Math.sin(w.yaw + w.spin) * up.along * size;
        const az = Math.cos(w.yaw + w.spin) * up.along * size;
        tmp.base.compose(tmp.v.set(w.x + gx + ax, w.y + w.hop + (up.lift + pose.lift * stood) * size, w.z + gz + az), tmp.q, tmp.sc.setScalar(size));
      } else {
        tmp.e.set(fallenTilt(pose.lean, f, w.fallBack, slope), w.yaw + w.spin + (pose.yaw ?? 0), (w.aloft?.roll ?? w.play?.roll ?? 0) + (pose.roll ?? 0), 'YXZ');
        tmp.q.setFromEuler(tmp.e);
        tmp.base.compose(tmp.v.set(w.x + gx, w.y + w.hop + (pose.lift * (1 - f) + LYING * f) * size, w.z + gz), tmp.q, tmp.sc.setScalar(size));
      }
      if (limp) {
        // a ragdoll: hung from its hips, wherever they are (and as they get
        // up, from there to where getting up has them)
        const hy = sk ? sk.hip[1] : HIP[1];
        const hz = sk ? sk.hip[2] : 0;
        const { now, weight: k } = limp;
        tmp.v.set(0, hy, hz).applyMatrix4(tmp.base).lerp(tmp.sc.set(now.x, now.y, now.z), k);
        tmp.q.setFromRotationMatrix(tmp.m.extractRotation(tmp.base)).slerp(tmp.q2.fromArray(now.turns, 0), k);
        tmp.v.sub(tmp.sc.set(0, hy * size, hz * size).applyQuaternion(tmp.q));
        tmp.base.compose(tmp.v, tmp.q, tmp.sc.setScalar(size));
      }
      if (w.busk) {
        // for the instrument in their hands (Buskers.tsx)
        w.busk.frame.copy(tmp.base);
        w.busk.seen = sim.time;
      }
      tmp.base.elements[12] -= from.x;
      tmp.base.elements[14] -= from.z;

      const pants = palette.pants[L.pants];
      const shirt = palette.shirts[L.shirt];
      const skin = palette.skins[L.skin];
      if (human && sk) {
        // each joint turns about its place on the figure at rest
        const row = n;
        const [hx, hy, hz] = sk.hip;
        const trunk = trunkOf(hy);
        human.joint(row, Joint.Body, trunk, 0, 0, 0);
        for (let side = 0; side < 2; side++) {
          const l = side ? pose.legR : pose.legL;
          const x = side ? -hx : hx;
          hung(Part.ThighL + side, tmp.a, tmp.base, x, hy, hz, l.rx, 0, l.rz);
          human.joint(row, Joint.ThighL + side, tmp.a, x, hy, hz);
          hung(Part.ShinL + side, tmp.b, tmp.a, 0, -sk.thigh, 0, l.bend, 0, 0);
          human.joint(row, Joint.ShinL + side, tmp.b, x, hy - sk.thigh, hz);
          hung(Part.FootL + side, tmp.c, tmp.b, 0, -sk.shin, 0, l.end, 0, 0);
          human.joint(row, Joint.FootL + side, tmp.c, x, hy - sk.thigh - sk.shin, hz);
        }
        const [ax, ay, az] = sk.shoulder;
        for (let side = 0; side < 2; side++) {
          const l = side ? pose.armR : pose.armL;
          const x = side ? -ax : ax;
          hung(Part.ArmL + side, tmp.a, trunk, x, ay, az, l.rx, 0, l.rz);
          human.joint(row, Joint.UpperL + side, tmp.a, x, ay, az);
          hung(Part.ForeL + side, tmp.b, tmp.a, 0, -sk.upper, 0, l.bend, l.roll ?? 0, l.end);
          human.joint(row, Joint.ForeL + side, tmp.b, x, ay - sk.upper, az);
          joint(tmp.c, tmp.b, 0, -sk.fore, 0, -(l.wrist ?? 0), 0, 0);
          // (closed: there's a fist drawn there instead)
          if (w.scrap && clenched(w)) {
            fists.put(side, tmp.c, skin);
            tmp.c.scale(TUCKED);
          }
          human.joint(row, Joint.HandL + side, tmp.c, x, ay - sk.upper - sk.fore, az);
          if (side === 1 && racket) put(kit.racket, held++, tmp.c, tmp.white);
          if (side === 1 && w.dog) holdLead(w.dog, tmp.c);
        }
        const [nx, ny, nz] = sk.neck;
        hung(Part.Head, tmp.a, trunk, nx, ny, nz, pose.nod, pose.turn, 0, 'YXZ');
        human.joint(row, Joint.Head, tmp.a, nx, ny, nz);
        human.colours(row, skin, palette.hairs[L.hair], shirt, pants, Math.max(0, (L.girth - 0.92) / 0.22) ** 1.5 * 0.75, L.kit);
        human.draw(model, far < near ? 0 : far < LOD_MID ? 1 : 2, row);
        if (L.pack >= 0) {
          tmp.local.makeTranslation(0, ay - 0.24, sk.back - 0.075);
          put(kit.pack, packs++, tmp.m.multiplyMatrices(trunk, tmp.local), palette.packs[L.pack]);
        }
        n++;
        continue;
      }

      const shoe = palette.shoes[L.shoes];
      // legs: thigh, shin, shoe
      for (let side = 0; side < 2; side++) {
        const l = side ? pose.legR : pose.legL;
        const i = n * 2 + side;
        hung(Part.ThighL + side, tmp.a, tmp.base, side ? -HIP[0] : HIP[0], HIP[1], 0, l.rx, 0, l.rz);
        put(kit.thighs, i, tmp.a, pants);
        hung(Part.ShinL + side, tmp.b, tmp.a, 0, -THIGH, 0, l.bend, 0, 0);
        put(kit.shins, i, tmp.b, L.shorts ? skin : pants);
        hung(Part.FootL + side, tmp.c, tmp.b, 0, -SHIN, 0, l.end, 0, 0);
        put(kit.shoes, i, tmp.c, shoe);
      }
      const trunk = trunkOf(HIP[1]);
      tmp.local.makeScale(L.girth, 1, L.girth).setPosition(0, CHEST, 0);
      put(kit.body, n, tmp.m.multiplyMatrices(trunk, tmp.local), shirt);
      // arms: upper arm, forearm (turned in by `end`), hand
      const sx = SHOULDER[0] * (0.85 + 0.15 * L.girth);
      for (let side = 0; side < 2; side++) {
        const l = side ? pose.armR : pose.armL;
        const i = n * 2 + side;
        hung(Part.ArmL + side, tmp.a, trunk, side ? -sx : sx, SHOULDER[1], 0, l.rx, 0, l.rz);
        put(kit.uppers, i, tmp.a, shirt);
        hung(Part.ForeL + side, tmp.b, tmp.a, 0, -UPPER, 0, l.bend, 0, l.end);
        put(kit.fores, i, tmp.b, L.sleeves ? shirt : skin);
        joint(tmp.c, tmp.b, 0, -FORE, 0, 0, 0, 0);
        put(kit.hands, i, tmp.c, skin);
        if (side === 1 && racket) put(kit.racket, held++, tmp.c, tmp.white);
        if (side === 1 && w.dog) holdLead(w.dog, tmp.c);
      }
      hung(Part.Head, tmp.a, trunk, 0, NECK, 0, pose.nod, pose.turn, 0, 'YXZ');
      put(kit.head, n, tmp.a, skin);
      const style = L.style;
      put(kit.hair[style], hairN[style]++, tmp.a, style === 3 ? palette.shirts[L.hat] : palette.hairs[L.hair]);
      if (L.pack >= 0) {
        tmp.local.makeTranslation(0, CHEST - 0.02, -0.1 - 0.07 * L.girth);
        put(kit.pack, packs++, tmp.m.multiplyMatrices(trunk, tmp.local), palette.packs[L.pack]);
      }
      n++;
    }
    const done = (m: THREE.InstancedMesh, count: number) => {
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    pack.draw(people, camX, camZ, t, from);
    done(kit.pack, packs);
    done(kit.racket, held);
    if (human) {
      human.end();
      return;
    }
    for (const m of [kit.thighs, kit.shins, kit.shoes, kit.uppers, kit.fores, kit.hands]) done(m, n * 2);
    done(kit.body, n);
    done(kit.head, n);
    kit.hair.forEach((m, k) => done(m, hairN[k]));
  });

  const shown = human ? [...human.meshes.flat(), kit.pack, kit.racket] : [kit.thighs, kit.shins, kit.shoes, kit.body, kit.uppers, kit.fores, kit.hands, kit.head, kit.pack, kit.racket, ...kit.hair];
  return (
    <group ref={about}>
      <primitive object={pack.group} />
      <primitive object={fists.root} />
      {shown.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}
