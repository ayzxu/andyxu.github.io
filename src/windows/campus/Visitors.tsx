/* Visitors — the other people on the campus right now, from the online room.

   Each is the same rig as you (walking, jumping, the jetpack and its wings,
   the trail off the wingtips), dressed as one of a few looks the room hands
   out, and played back from what the room passes on (online.ts). They're
   ghosts (ghosts.ts), so you know them from the crowd; on a ride, the ghost
   flies along by itself, streaming out behind. A long way off there's a
   light over each, seen through whatever's in the way. Nothing shows, and
   nothing connects, unless the site was built with a room. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { animateRunner, buildRunner, fitRig, poseFigure, poseGlider, type FigureRest, type PlayerState, type RunnerAnim } from './runner';
import { HumanCrowd, loadHumans, type HumanSet } from './humans';
import { WingTrail } from './wingTrail';
import { standAt } from './world';
import { clearedAt } from './keepOff';
import { campusRoom, playingWith } from './gotNext';
import { stateOf } from './online';
import { penalty } from './penalty';
import { arena } from './arena';
import { mapBlips } from './campusMap';
import { seated } from './ferris';
import { heads, someoneHere, writing, YOU, youWriting } from './chat';
import { ghostly, ghostOf, makeLight, placeLight } from './ghosts';
import type { HudEls } from './CampusScene';
import { FLAG, LOOKS, ROOM_SIZE, S, STATE_LENGTH, type State } from './onlineProtocol';

/** Figures further than this are drawn lighter, and further still lighter again */
const LOD_NEAR = 18;
const LOD_MID = 50;
/** Not drawn at all past this */
const DRAW = 400;

/** The looks the room hands out: skin, hair, bottom, and which outfit (the top's the ghost's own colour) */
const LOOK: { skin: string; hair: string; bottom: string; outfit: [string, 'male' | 'female'] }[] = [
  { skin: '#e0b597', hair: '#2b1d14', bottom: '#2d2d34', outfit: ['sweater', 'female'] },
  { skin: '#8d5a3b', hair: '#121010', bottom: '#33415c', outfit: ['jacket', 'male'] },
  { skin: '#f1cdb0', hair: '#a5642e', bottom: '#4a3b2f', outfit: ['tee-jeans', 'female'] },
  { skin: '#c68e6a', hair: '#1a1411', bottom: '#22252b', outfit: ['tee-jeans', 'male'] },
  { skin: '#5e3b27', hair: '#0e0c0b', bottom: '#2f3d4f', outfit: ['sport', 'female'] },
  { skin: '#eac2a2', hair: '#d7b16b', bottom: '#3c4f6e', outfit: ['shirt', 'male'] },
  { skin: '#b07a55', hair: '#3a2416', bottom: '#2b2b2b', outfit: ['sweater', 'female'] },
  { skin: '#d9a684', hair: '#2a2a2a', bottom: '#5b4636', outfit: ['polo-cargo', 'male'] },
];

function outfitIndex(set: HumanSet, look: number) {
  const [name, sex] = LOOK[look % LOOKS].outfit;
  let i = set.models.findIndex((m) => m.name === name && m.sex === sex);
  if (i < 0) i = set.models.findIndex((m) => m.sex === sex);
  return Math.max(0, i) % set.models.length;
}

type Shown = {
  id: number;
  look: number;
  rig: ReturnType<typeof buildRunner>;
  anim: RunnerAnim;
  trails: [WingTrail, WingTrail];
  /** over their head, a long way off */
  light: THREE.Sprite;
  /** how far into a ride's pose they are, 0…1 */
  ride: number;
  /** the MakeHuman body, once loaded: its outfit, row in the crowd, and rest pose */
  body: { model: number; row: number; rest: FigureRest } | null;
};

const at = new THREE.Vector3();
const hips = new THREE.Vector3();
/** over their head (m), stood up and on a ride */
const HEAD = 2.02;
const RIDING = 2.4;

export function Visitors({ player, hud }: { player: React.RefObject<PlayerState>; hud: React.RefObject<HudEls> }) {
  const online = campusRoom;
  // in the room while the campus is open and the tab is in view
  useEffect(() => {
    if (!online) return;
    const sync = () => (document.hidden ? online.stop() : online.start());
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      online.stop();
    };
  }, [online]);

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
  // everyone shown goes when the campus closes
  useEffect(() => {
    const map = shown.current;
    return () => {
      for (const v of map.values()) forget(group, v);
      map.clear();
    };
  }, [group]);

  const mine = useMemo<State>(() => new Array(STATE_LENGTH).fill(0), []);
  const theirs = useMemo<State>(() => new Array(STATE_LENGTH).fill(0), []);
  const clock = useRef(0);
  const said = useRef('');
  const { camera } = useThree();

  useFrame((_, delta) => {
    if (!online) return;
    const dt = Math.min(delta, 0.05);
    clock.current += dt;
    const s = player.current;
    // (sat in a Ferris wheel car, you're hidden, as on the ride)
    // (nor when you're taking penalties against a friend: you're there twice over, for them)
    if (s) {
      stateOf(s.mode === 'walk' && (seated() || penalty.rival) ? { ...s, seat: true } : s, mine);
      if (youWriting()) mine[S.flags] |= FLAG.typing;
      online.offer(mine);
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
    const human = crowd?.human;
    human?.begin();
    for (const p of online.peers.values()) {
      let v = map.get(p.id);
      // (nobody on ground a game's cleared for itself; nor anyone you're playing: they're there already, as its player)
      theirs[S.flags] = -1;
      const visible = online.sample(p.id, theirs) && !clearedAt(theirs[S.x], theirs[S.z]) && !(arena.on && playingWith(p.id));
      // (where they are, for what they say, even if they're not to be seen: across the net from you, say)
      const riding = (theirs[S.flags] & FLAG.riding) !== 0;
      if (theirs[S.flags] >= 0) {
        const h = heads.get(p.id) ?? { x: 0, y: 0, z: 0 };
        h.x = theirs[S.x];
        h.y = theirs[S.y] + (riding ? RIDING : HEAD);
        h.z = theirs[S.z];
        heads.set(p.id, h);
        writing(p.id, (theirs[S.flags] & FLAG.typing) !== 0);
      } else writing(p.id, false);
      if (visible && mapBlips.open) mapBlips.others.push({ x: theirs[S.x], z: theirs[S.z] });
      if (!v) {
        if (!visible) continue;
        v = meet(p.id, p.look);
        group.add(v.rig.root, v.trails[0].mesh, v.trails[1].mesh, v.light);
        map.set(p.id, v);
      }
      if (crowd && !v.body) v.body = dress(v, crowd, map);
      const far = visible ? camera.position.distanceTo(at.set(theirs[S.x], theirs[S.y], theirs[S.z])) : Infinity;
      v.rig.root.visible = visible && far < DRAW;
      // (not over a game you're in)
      if (visible && !arena.on) placeLight(v.light, theirs[S.x], theirs[S.y] + (riding ? RIDING : HEAD) + 0.3, theirs[S.z], far, tall);
      else v.light.visible = false;
      const wings = visible ? pose(v, theirs, dt) : 0;
      if (wings > 0 || v.trails[0].mesh.visible || v.trails[1].mesh.visible) v.rig.root.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        v.rig.tips[i].getWorldPosition(hips);
        v.trails[i].push(hips.x, hips.y, hips.z, wings, clock.current);
        v.trails[i].update(camera.position, 0.14 + 0.08 * Math.min(1, wings), clock.current);
      }
      if (human && v.body && v.rig.root.visible) {
        v.rig.root.updateMatrixWorld(true);
        poseFigure(v.rig, v.body.rest, human, v.body.row);
        human.draw(v.body.model, far < LOD_NEAR ? 0 : far < LOD_MID ? 1 : 2, v.body.row);
      }
    }
    human?.end();
    // "· 3 others here", beside the place's name
    const el = hud.current?.online;
    if (el) {
      const n = online.status === 'on' ? online.count : 0;
      const text = n ? ` · ${n} ${n === 1 ? 'other' : 'others'} here` : '';
      if (text !== said.current) el.textContent = said.current = text;
    }
  });

  if (!online) return null;
  return <primitive object={group} />;
}

/** A new visitor's rig and trails */
function meet(id: number, look: number): Shown {
  const rig = buildRunner();
  rig.racket.visible = false;
  // see-through, whatever they've got with them (but for the jetpack's flames, and what's a light already)
  const veil = ghostly(look);
  rig.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = false;
    o.renderOrder = 3;
    if (!((o.material as THREE.Material) instanceof THREE.MeshBasicMaterial)) o.material = veil;
  });
  const colour = ghostOf(look).glow;
  return { id, look, rig, anim: { phase: 0, time: 0, air: 0, bank: 0 }, trails: [new WingTrail({ colour }), new WingTrail({ colour })], light: makeLight(look), ride: 0, body: null };
}

/** Into a MakeHuman body: a free row in the crowd, coloured by their look */
function dress(v: Shown, crowd: { set: HumanSet; human: HumanCrowd }, map: Map<number, Shown>) {
  const used = new Set<number>();
  for (const o of map.values()) if (o.body) used.add(o.body.row);
  let row = 0;
  while (used.has(row)) row++;
  if (row >= ROOM_SIZE) return null;
  const model = outfitIndex(crowd.set, v.look);
  const rest = fitRig(v.rig, crowd.set.models[model].skeleton);
  const L = LOOK[v.look % LOOKS];
  crowd.human.colours(row, new THREE.Color(L.skin), new THREE.Color(L.hair), new THREE.Color(ghostOf(v.look).glow), new THREE.Color(L.bottom), 0.1);
  return { model, row, rest };
}

/** Pose a visitor's rig from their state, as yours is posed; how much vapour
    their wingtips trail */
function pose(v: Shown, s: State, dt: number): number {
  const { rig, anim } = v;
  const flags = s[S.flags];
  const jet = (flags & FLAG.jet) !== 0;
  const airborne = (flags & FLAG.airborne) !== 0;
  const gliding = (flags & FLAG.gliding) !== 0;
  const riding = (flags & FLAG.riding) !== 0;
  v.ride += ((riding ? 1 : 0) - v.ride) * (1 - Math.exp(-6 * dt));
  rig.jet.visible = jet;
  for (const p of rig.pack) p.visible = !jet;
  const t = jet ? s[S.thrust] : 0;
  for (let i = 0; i < rig.flames.length; i++) {
    const f = rig.flames[i];
    f.visible = t > 0.02;
    const flicker = 0.8 + 0.35 * Math.random();
    f.scale.set(0.75 + 0.35 * t, t * flicker * (i % 2 ? 1.1 : 1), 0.75 + 0.35 * t);
  }
  const x = s[S.x];
  const y = s[S.y];
  const z = s[S.z];
  const facing = s[S.facing];
  rig.root.position.set(x, y, z);
  rig.root.rotation.set(0, facing + Math.PI, 0);
  rig.body.position.z = 0;
  anim.loose = true;
  animateRunner(rig, anim, riding ? 0 : s[S.speed], airborne || riding, riding ? 0 : s[S.turnRate], dt, (px, pz) => standAt(px, pz, y).y);
  if (v.ride > 0.001) {
    // on a ride: off the ground and leaning into it, the faster the further
    const quick = THREE.MathUtils.clamp(s[S.speed] / 26, 0, 1) * v.ride;
    rig.root.rotation.set(0.12 * v.ride + quick * 0.85, facing + Math.PI, THREE.MathUtils.clamp(s[S.turnRate] * 0.22, -0.5, 0.5) * v.ride, 'YXZ');
    rig.root.position.y = y + (0.45 + Math.sin(anim.time * 2.4) * 0.07 + quick * 0.3) * v.ride;
  }
  const open = jet ? s[S.open] : 0;
  poseGlider(rig, open, s[S.boost], anim.time);
  if (open > 0.001) {
    const tilt = open * (Math.PI / 2 - 0.1 - s[S.climb] * 0.85);
    const roll = -open * THREE.MathUtils.clamp(s[S.turn] * 0.5, -0.95, 0.95);
    rig.root.rotation.set(tilt, facing + Math.PI, roll, 'YZX');
    hips.set(0, 0.95, 0).applyEuler(rig.root.rotation);
    rig.root.position.set(x - hips.x, y + 0.95 - hips.y, z - hips.z);
  }
  if (riding) return v.ride * THREE.MathUtils.smoothstep(s[S.speed], 5, 18) * 0.7;
  if (!gliding) return 0;
  const fast = THREE.MathUtils.smoothstep(s[S.airSpeed], 8, 30);
  return open * (0.4 + 0.6 * fast);
}

function forget(group: THREE.Group, v: Shown) {
  group.remove(v.rig.root, v.trails[0].mesh, v.trails[1].mesh, v.light);
  v.light.material.dispose();
  v.rig.dispose();
  v.trails[0].dispose();
  v.trails[1].dispose();
}
