/* Visitors — the other people on the campus right now, from the online room.

   Each is the same rig as you, and drawn just as they've been drawn on
   their own page (pose.ts): whatever they're doing, run, trick, throw, fall
   or dunk, it's their own joints it comes from, a moment ago. With them goes
   what they're riding (ghostRide.ts), its sparks and the rubber it lays, the
   ball they're playing with, and their snowballs.

   They're ghosts (ghosts.ts), so you know them from the crowd, in the outfit
   they've got on themselves. A long way off there's a light over each, seen
   through whatever's in the way. Nothing shows, and nothing connects, unless
   the site was built with a room. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildRunner, fitRig, poseFigure, poseGlider, wear, type FigureRest, type PlayerState } from './runner';
import { HumanCrowd, loadHumans, type HumanSet } from './humans';
import { WingTrail } from './wingTrail';
import { clearedAt } from './keepOff';
import { campusRoom, playingWith } from './gotNext';
import { chessDuel } from './chessNet';
import { CHESS_TABLE } from './world';
import type { Peer } from './online';
import { arena } from './arena';
import { SIZE } from './ballPhysics';
import { mapBlips } from './campusMap';
import { heads, someoneHere, writing, YOU, youWriting } from './chat';
import { FITS, type Closet } from './closet';
import { othersThrows } from './contact';
import { initialRide, type RideState } from './drive';
import { GhostRide } from './ghostRide';
import { ghostly, ghostOf, makeAfk, makeLight, placeAfk, placeLight } from './ghosts';
import { Particles } from './particles';
import { CAR, copyPose, HAS, newPose, RIDE, type Pose } from './pose';
import { RideTrail } from './Ride';
import { SkidMarks } from './skids';
import { sportsBody } from './trafficSim';
import type { Garage } from './vehicle';
import { BODIES, jointsOf, leftStanding, onFoot, readWear, readYou, wearOf, yourself } from './yourself';
import type { HudEls } from './CampusScene';
import { ROOM_SIZE } from './onlineProtocol';
import { isScreensaverUp, subscribeScreensaver } from '../../lib/screensaverState';

/** Figures further than this are drawn lighter, and further still lighter again */
const LOD_NEAR = 18;
const LOD_MID = 50;
/** Not drawn at all past this */
const DRAW = 600;
/** over their head, from the neck (m) */
const OVER = 0.52;
/** how near the chess table is in the way of whoever's playing on it (m) */
const ROUND_TABLE = 1.6;

/** What each sort of ball's drawn as: how big, and its colour (the last's a football: kicking.ts) */
const BALL_LOOK: [number, string][] = [
  [SIZE.basket, '#d0622a'],
  [SIZE.soccer, '#f4f4f0'],
  [SIZE.tennis, '#d8ec4a'],
  [SIZE.volley, '#f6ecc8'],
  [SIZE.spike, '#ffd23a'],
  [0.13, '#8a4b2a'],
];

type Shown = {
  id: number;
  look: number;
  rig: ReturnType<typeof buildRunner>;
  joints: THREE.Object3D[];
  pose: Pose;
  trails: [WingTrail, WingTrail];
  /** over their head, a long way off */
  light: THREE.Sprite;
  /** and this, if nobody's looking at their page */
  afk: THREE.Sprite;
  /** the MakeHuman body, once loaded: its outfit, row in the crowd, and rest pose; and what they had on when it was put on */
  body: { model: number; row: number; rest: FigureRest } | null;
  worn: string;
  ride: GhostRide | null;
  /** what the ride leaves behind it goes by (Ride.tsx) */
  rolling: RideState;
  trail: RideTrail;
  slot: number;
  ball: THREE.Mesh;
};

const at = new THREE.Vector3();
const ahead = new THREE.Vector3();
const turned = new THREE.Quaternion();

export function Visitors({ player, hud, closet, garage, modern }: { player: React.RefObject<PlayerState>; hud: React.RefObject<HudEls>; closet: Closet; garage: Garage; modern: boolean }) {
  const online = campusRoom;
  /** you, this frame; and the last time you were stood doing nothing */
  const mine = useMemo(() => newPose(), []);
  const stood = useMemo(() => newPose(), []);
  // in the room while the campus is open. With the page out of sight (another
  // tab, or a window right over it, or the screensaver) nothing's drawn, but
  // you haven't gone anywhere: you're left stood there, till you're back
  useEffect(() => {
    if (!online) return;
    const sync = () => {
      if (!document.hidden && !isScreensaverUp()) {
        online.start();
        online.away(null);
      } else if (mine.at) online.away(leftStanding(mine, !!player.current && !!onFoot(player.current), stood, online.now));
      // (not so much as a frame of you yet)
      else online.stop();
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    const unsubscribe = subscribeScreensaver(sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      unsubscribe();
      online.stop();
    };
  }, [online, player, mine, stood]);
  // (what you've got on, for theirs)
  useEffect(() => online?.wear(wearOf(closet, garage)), [online, closet, garage]);

  const group = useMemo(() => new THREE.Group(), []);
  const shown = useRef(new Map<number, Shown>());
  const [crowd, setCrowd] = useState<{ set: HumanSet; human: HumanCrowd } | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    let made: HumanCrowd | null = null;
    loadHumans().then((set) => {
      if (!live || !set) return;
      made = new HumanCrowd(set, ROOM_SIZE, true);
      setCrowd({ set, human: made });
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [online]);
  // the crowd's meshes in the scene
  useEffect(() => {
    if (!crowd) return;
    const meshes = crowd.human.meshes.flat();
    group.add(...meshes);
    return () => void group.remove(...meshes);
  }, [crowd, group]);
  // what everyone's rides throw up and leave behind
  const left = useMemo(() => ({ sparks: new Particles(420, 0.09, 13), skids: new SkidMarks({ count: 1500 }), ball: new THREE.SphereGeometry(1, 20, 14), balls: BALL_LOOK.map(([, c]) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, emissive: c, emissiveIntensity: 0.18 })) }), []);
  useEffect(
    () => () => {
      left.sparks.dispose();
      left.skids.dispose();
      left.ball.dispose();
      left.balls.forEach((m) => m.dispose());
    },
    [left],
  );
  // everyone shown goes when the campus closes
  useEffect(() => {
    const map = shown.current;
    // (for a page that's testing it, to compare them with whoever they are)
    group.userData.shown = map;
    return () => {
      for (const v of map.values()) forget(group, v);
      map.clear();
    };
  }, [group]);

  const clock = useRef(0);
  const said = useRef('');
  const { camera } = useThree();

  useFrame((_, delta) => {
    if (!online) return;
    const dt = Math.min(delta, 0.05);
    clock.current += dt;
    const s = player.current;
    // (after Runner and the rides, so as you're drawn this frame)
    if (s && readYou(s, online.now, mine)) {
      if (youWriting()) mine.flags |= HAS.typing;
      if (onFoot(s) === false && !(mine.flags & ~HAS.pack)) copyPose(mine, stood);
      if (online.offer(mine)) yourself.jumped = false;
    }

    const map = shown.current;
    // those who've left
    for (const [id, v] of map) {
      if (!online.peers.has(id)) {
        forget(group, v);
        map.delete(id);
      }
    }
    for (const id of heads.keys()) {
      if (id === YOU || online.peers.has(id)) continue;
      heads.delete(id);
      writing(id, false);
    }
    someoneHere(online.count > 0);
    const tall = 2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
    // (on the maps too, while there's one open)
    if (mapBlips.open) mapBlips.others.length = 0;
    left.skids.tick(clock.current);
    left.sparks.update(dt);
    const human = crowd?.human;
    human?.begin();
    for (const p of online.peers.values()) {
      let v = map.get(p.id);
      if (!v) {
        if (!p.track.latest) continue;
        v = meet(p, map, left);
        group.add(v.rig.root, v.trails[0].mesh, v.trails[1].mesh, v.light, v.afk, v.ball);
        map.set(p.id, v);
      }
      const { pose, rig } = v;
      const here = online.play(p.id, pose);
      // (nobody on ground a game's cleared for itself; nor anyone you're playing: they're there already, as its player)
      // (and sat at the chess table, nobody's round it but whoever you're playing)
      const inTheWay = !!s?.seat && !!CHESS_TABLE && !(chessDuel.on && playingWith(p.id)) && Math.hypot(pose.x - CHESS_TABLE.x, pose.z - CHESS_TABLE.z) < ROUND_TABLE;
      const visible = here && !clearedAt(pose.x, pose.z) && !(arena.on && playingWith(p.id)) && !inTheWay;
      writing(p.id, here && (pose.flags & HAS.typing) !== 0);
      if (crowd) dress(v, p, crowd, map);
      const far = here ? camera.position.distanceTo(at.set(pose.x, pose.y, pose.z)) : Infinity;
      const drawn = visible && far < DRAW;
      rig.root.visible = drawn;
      if (here) {
        putOn(v, clock.current);
        rig.root.updateMatrixWorld(true);
        // (what they say goes over their head, wherever that is)
        rig.neck.getWorldPosition(at);
        const h = heads.get(p.id) ?? { x: 0, y: 0, z: 0 };
        h.x = at.x;
        h.y = at.y + OVER;
        h.z = at.z;
        heads.set(p.id, h);
        if (visible && mapBlips.open) mapBlips.others.push({ x: pose.x, z: pose.z });
        // (their light: not over a game you're in)
        if (visible && !arena.on && !s?.seat) placeLight(v.light, h.x, h.y + 0.3, h.z, far, tall);
        else v.light.visible = false;
        if (visible && p.away && !arena.on && !s?.seat) placeAfk(v.afk, h.x, h.y - 0.1, h.z, far, tall);
        else v.afk.visible = false;
        if (p.track.threw(pose) && visible) othersThrows.push({ ...pose.thrown });
      } else v.light.visible = v.afk.visible = false;

      // what they're on
      const on = drawn && pose.flags & HAS.ride ? pose.ride : null;
      if (v.ride && v.ride.kind !== on?.kind) {
        group.remove(v.ride.root);
        v.ride = null;
      }
      if (on && !v.ride) {
        const { wheels, paint } = readWear(p.wear ?? []);
        v.ride = GhostRide.make(on.kind, wheels, paint, v.look);
        if (v.ride) group.add(v.ride.root);
      }
      if (on && v.ride) {
        v.ride.put(on, dt);
        leave(v, on, dt, modern ? 1 : 0.4);
      }

      // the ball they're playing with
      const ball = drawn && pose.flags & HAS.ball ? pose.ball : null;
      v.ball.visible = !!ball;
      if (ball) {
        const [r] = BALL_LOOK[ball.kind] ?? BALL_LOOK[0];
        v.ball.material = left.balls[ball.kind] ?? left.balls[0];
        v.ball.position.set(ball.x, ball.y, ball.z);
        v.ball.scale.setScalar(r);
        v.ball.rotation.x += dt * 5;
      }

      // vapour off the wingtips; and off a ride that's really going
      const wings = drawn && pose.flags & HAS.jet && pose.open > 0.02 ? pose.open * 0.8 : 0;
      const going = on ? THREE.MathUtils.smoothstep(Math.abs(on.speed), 12, 30) * 0.45 : 0;
      for (let i = 0; i < 2; i++) {
        const tip = on && v.ride ? (v.ride.rear[i % v.ride.rear.length] ?? v.ride.root) : rig.tips[i];
        tip.getWorldPosition(at);
        v.trails[i].push(at.x, at.y + (on ? 0.35 : 0), at.z, Math.max(wings, going), clock.current);
        v.trails[i].update(camera.position, 0.14 + 0.08 * Math.min(1, wings), clock.current);
      }
      if (human && v.body && drawn) {
        poseFigure(rig, v.body.rest, human, v.body.row);
        human.draw(v.body.model, far < LOD_NEAR ? 0 : far < LOD_MID ? 1 : 2, v.body.row);
      }
    }
    human?.end();
    // "· 3 others here", beside the place's name (or that the site's changed since this page was opened)
    const el = hud.current?.online;
    if (el) {
      const n = online.status === 'on' ? online.count : 0;
      const text = online.status === 'old' ? ' · Reload to see who’s here' : n ? ` · ${n} ${n === 1 ? 'other' : 'others'} here` : '';
      if (text !== said.current) el.textContent = said.current = text;
    }
  });

  if (!online) return null;
  return (
    <>
      <primitive object={group} />
      <primitive object={left.sparks.points} />
      <primitive object={left.skids.mesh} />
    </>
  );
}

type Left = { sparks: Particles; skids: SkidMarks; ball: THREE.SphereGeometry; balls: THREE.MeshStandardMaterial[] };

/** A new visitor's rig, and what goes with them */
function meet(p: Peer, map: Map<number, Shown>, left: Left): Shown {
  const rig = buildRunner();
  // see-through, whatever they've got with them (but for the jetpack's flames, and what's a light already)
  const veil = ghostly(p.look);
  rig.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = false;
    o.renderOrder = 3;
    if (!((o.material as THREE.Material) instanceof THREE.MeshBasicMaterial)) o.material = veil;
  });
  const colour = ghostOf(p.look).glow;
  let slot = 0;
  while ([...map.values()].some((o) => o.slot === slot)) slot++;
  const ball = new THREE.Mesh(left.ball, left.balls[0]);
  ball.castShadow = true;
  ball.visible = false;
  return {
    id: p.id,
    look: p.look,
    rig,
    joints: jointsOf(rig),
    pose: newPose(),
    trails: [new WingTrail({ colour }), new WingTrail({ colour })],
    light: makeLight(p.look),
    afk: makeAfk(),
    body: null,
    worn: '',
    ride: null,
    rolling: initialRide(0, 0, 0),
    // (each one's tyres are its own: a skateboard has the most, two a side)
    trail: new RideTrail(left.sparks, left.skids, null, slot * 4),
    slot,
    ball,
  };
}

/** Into a MakeHuman body: a free row in the crowd, in the outfit they've
    got on (so their legs are as long as they are on their own page, and
    their feet are where they put them) */
function dress(v: Shown, p: Peer, crowd: { set: HumanSet; human: HumanCrowd }, map: Map<number, Shown>) {
  const worn = (p.wear ?? []).join();
  if (v.body && v.worn === worn) return;
  let row = v.body?.row ?? -1;
  if (row < 0) {
    const used = new Set<number>();
    for (const o of map.values()) if (o.body) used.add(o.body.row);
    row = 0;
    while (used.has(row)) row++;
    if (row >= ROOM_SIZE) return;
  }
  const w = readWear(p.wear ?? [0, 0xc8977a, 0x1c1613, 0, 0x2e4164, 0, 0]);
  const fit = FITS[w.fit];
  const model = Math.max(0, crowd.set.models.findIndex((m) => m.name === fit.model && (m.sex === 'male') === (fit.build === 'm')));
  const rest = fitRig(v.rig, crowd.set.models[model].skeleton);
  crowd.human.colours(row, new THREE.Color(w.skin), new THREE.Color(w.hair), new THREE.Color(ghostOf(v.look).glow), new THREE.Color(w.bottom), 0.15);
  v.body = { model, row, rest };
  v.worn = worn;
}

/** Their rig, as theirs was */
function putOn(v: Shown, time: number) {
  const { rig, pose: p, joints } = v;
  const jet = (p.flags & HAS.jet) !== 0;
  // (the wings' own fold and flutter; what it does to the body is in the pose already)
  poseGlider(rig, jet ? p.open : 0, p.boost, time);
  rig.root.position.set(p.x, p.y, p.z);
  rig.root.quaternion.fromArray(p.q);
  rig.body.position.set(p.body[0], p.body[1], p.body[2]);
  joints.forEach((o, j) => o.quaternion.fromArray(p.joints, j * 4));
  rig.wrist[0] = p.wrists[0];
  rig.wrist[1] = p.wrists[1];
  wear(rig.jet, jet ? 1 : 0);
  const pack = p.flags & HAS.pack ? 1 : 0;
  for (const o of rig.pack) wear(o, pack);
  for (const o of rig.straps) wear(o, jet ? 1 : pack);
  rig.racket.visible = (p.flags & HAS.racket) !== 0;
  const t = jet ? p.thrust : 0;
  for (let i = 0; i < rig.flames.length; i++) {
    const f = rig.flames[i];
    f.visible = t > 0.02;
    const flicker = 0.8 + 0.35 * Math.random();
    f.scale.set(0.75 + 0.35 * t, t * flicker * (i % 2 ? 1.1 : 1), 0.75 + 0.35 * t);
  }
}

/** Sparks off their tyres in a drift, flames in a boost, rubber on the road: as yours has (Ride.tsx) */
function leave(v: Shown, on: Pose['ride'], dt: number, glow: number) {
  const r = v.rolling;
  ahead.set(0, 0, 1).applyQuaternion(turned.fromArray(on.q));
  Object.assign(r, {
    x: on.x,
    y: on.y,
    z: on.z,
    heading: Math.atan2(-ahead.x, -ahead.z),
    speed: on.speed,
    drift: on.drift,
    tier: on.tier,
    boost: on.flags & RIDE.boost ? 1 : 0,
    boostTier: on.boostTier,
    airborne: (on.flags & RIDE.airborne) !== 0,
    braking: (on.flags & RIDE.braking) !== 0,
  });
  v.trail.emit(v.ride!, r, on.kind >= CAR ? (sportsBody(on.kind - CAR) ?? 'car') : BODIES[on.kind], dt, glow, true);
}

function forget(group: THREE.Group, v: Shown) {
  group.remove(v.rig.root, v.trails[0].mesh, v.trails[1].mesh, v.light, v.afk, v.ball);
  if (v.ride) group.remove(v.ride.root);
  v.light.material.dispose();
  v.afk.material.dispose();
  v.rig.dispose();
  v.trails[0].dispose();
  v.trails[1].dispose();
}
