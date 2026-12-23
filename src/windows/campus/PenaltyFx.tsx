/* PenaltyFx — what's drawn over a penalty shootout (penalty.ts) so you can
   play it: the mark your kick's aimed at on the goal's mouth, that the
   arrow keys move; the ring that closes on the ball as you run up, to tap
   in time with; the one where theirs is going, when you're in goal; the streak the ball leaves, the hotter the better it's hit;
   and the cup, in your hands at the end of one you've won. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { arena } from './arena';
import { goalWorld } from './goal';
import { ON_TIME, RUN, SPOT, SWEET, endPenalties, penalty, penaltyNow, stepPenalties } from './penalty';
import type { PlayerState } from './runner';
import { sim, stepOf } from './sim';

/** The streak: this many points back, and how long each lasts (s) */
const TRAIL = 22;
const LASTS = 0.24;

/** An open ring that faces the camera, drawn over everything */
function halo(inner: number, outer: number, colour: string, opacity: number, order: number) {
  const mat = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 56), mat);
  m.renderOrder = order;
  return m;
}

/** The cup: a bowl on a stem on a plinth, with two handles, 0.42 m high */
function cupMesh() {
  const gold = new THREE.MeshStandardMaterial({ color: '#f2c14a', metalness: 0.85, roughness: 0.24, emissive: '#6b4a08', emissiveIntensity: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1d1b1a', roughness: 0.5 });
  const g = new THREE.Group();
  const profile = [
    [0.001, 0.075],
    [0.055, 0.08],
    [0.028, 0.105],
    [0.022, 0.15],
    [0.045, 0.175],
    [0.1, 0.23],
    [0.125, 0.3],
    [0.13, 0.4],
    [0.139, 0.42],
    [0.118, 0.405],
    [0.11, 0.31],
    [0.06, 0.22],
    [0.001, 0.2],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), gold);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.082, 0.08, 24), dark);
  plinth.position.y = 0.04;
  g.add(bowl, plinth);
  for (const side of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 20, Math.PI), gold);
    h.position.set(side * 0.118, 0.315, 0);
    h.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(h);
  }
  g.traverse((o) => (o.castShadow = true));
  return { g, dispose: () => { g.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); gold.dispose(); dark.dispose(); } };
}

/**
 * The shootout on by a frame. It says where you are, where the camera is and
 * where everyone else is all at once, so it goes before any of them are
 * moved or drawn this frame: a cut to another camera is one for all of it.
 */
export function PenaltyStep({ player }: { player: React.RefObject<PlayerState> }) {
  useFrame((_, delta) => {
    const s = player.current;
    if (!s || !penalty.on) return;
    if (s.mode !== 'walk') {
      endPenalties();
      return;
    }
    const k = (code: string) => (s.keys.has(code) ? 1 : 0);
    const within = (x: number) => Math.max(-1, Math.min(1, x));
    stepPenalties(stepOf(delta), {
      // (Space, F, Enter, a click, or the button)
      press: s.throwAsk,
      hold: !!(k('Space') || k('Enter') || k('KeyF') || k('Mouse0')),
      chip: !!k('KeyC'),
      stutter: !!(k('ShiftLeft') || k('ShiftRight')),
      aimX: within(k('ArrowRight') - k('ArrowLeft') + k('KeyD') - k('KeyA') + s.joy.x),
      aimY: within(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - s.joy.y),
    });
    if (!sim.paused) s.throwAsk = false;
    // (before the walker, which is before everything else)
  }, -3);
  return null;
}

export function PenaltyFx() {
  const { camera } = useThree();
  const parts = useMemo(() => {
    const root = new THREE.Group();
    // the mark
    const mark = new THREE.Group();
    const tickGeo = new THREE.PlaneGeometry(0.032, 0.12);
    const back = halo(0.165, 0.255, '#101010', 0.42, 6);
    const ring = halo(0.19, 0.232, '#ffffff', 0.95, 7);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), ring.material);
    dot.renderOrder = 7;
    mark.add(back, ring, dot);
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(tickGeo, ring.material);
      const a = (i / 4) * Math.PI * 2;
      t.position.set(Math.sin(a) * 0.29, Math.cos(a) * 0.29, 0);
      t.rotation.z = -a;
      t.renderOrder = 7;
      mark.add(t);
    }
    // the ring round the ball: where it shuts, and the one that shuts on it
    const shut = halo(0.15, 0.178, '#ffffff', 0.75, 8);
    const closing = halo(0.93, 1, '#ffffff', 0.95, 8);
    // where theirs is going to come by you: a ring there, and one that shuts on it as it comes
    const target = halo(0.2, 0.245, '#ffffff', 0.95, 7);
    const coming = halo(0.93, 1, '#ffffff', 0.9, 7);
    // the streak: a ribbon through where the ball's been, turned to the camera
    const n = TRAIL * 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    const streak = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
    streak.frustumCulled = false;
    streak.renderOrder = 5;
    const cup = cupMesh();
    root.add(mark, shut, closing, target, coming, streak, cup.g);
    return {
      root,
      mark,
      ring: ring.material as THREE.MeshBasicMaterial,
      shut,
      closing,
      target,
      coming,
      streak,
      cup: cup.g,
      dispose() {
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          if (m.material) (m.material as THREE.Material).dispose();
        });
        cup.dispose();
      },
    };
  }, []);
  useEffect(() => () => parts.dispose(), [parts]);
  /** where the ball's been: x, y, z and when, newest first */
  const been = useRef<{ x: number; y: number; z: number; t: number }[]>([]);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), side: new THREE.Vector3(), hot: new THREE.Color('#ffb03a'), cool: new THREE.Color('#dfe9ff'), k: new THREE.Color() }), []);

  useFrame(() => {
    const { root, mark, ring, shut, closing, target, coming, streak, cup } = parts;
    const g = penalty.goal;
    root.visible = penalty.on && !!g;
    if (!root.visible || !g) {
      been.current.length = 0;
      return;
    }
    const { phase, turn } = penalty;
    const run = phase === 'run';
    const live = turn === 'you' && !penalty.replay && (phase === 'set' || run);
    mark.visible = live;
    if (live) {
      const { s, y } = penalty.aim;
      const [x, z] = goalWorld(g, s, 0.02);
      mark.position.set(x, g.y + y, z);
      mark.rotation.set(0, Math.atan2(g.ox, g.oz), 0);
      // closing up as the power comes to the green, and the colour of it then
      const m = penalty.power ?? penalty.meter;
      const right = m >= SWEET[0] && m <= SWEET[1];
      mark.scale.setScalar(run ? 1.3 - 0.5 * Math.min(1, m / SWEET[0]) : 1 + 0.05 * Math.sin(penalty.t * 5));
      ring.color.set(right ? '#4ade80' : m > SWEET[1] ? '#ff5a4d' : '#ffffff');
    }
    // the ring closing on the ball
    const b = penaltyNow();
    const [bx, bz] = goalWorld(g, 0, SPOT);
    const shutting = live && penalty.ring >= 0;
    const flash = turn === 'you' && !penalty.replay && !!penalty.tapped && (run || (phase === 'flight' && penalty.t < 0.2));
    shut.visible = shutting || flash;
    closing.visible = shutting;
    if (shut.visible) {
      const left = -b.clock - ON_TIME.at;
      const on = penalty.tapped ? penalty.tapped === 'green' : Math.abs(left) <= ON_TIME.green;
      const near = penalty.tapped ? penalty.tapped === 'near' : Math.abs(left) <= ON_TIME.near;
      const colour = on ? '#4ade80' : near ? '#ffd23f' : penalty.tapped ? '#ff5a4d' : '#ffffff';
      for (const h of [shut, closing]) {
        h.position.set(bx, g.y + 0.115, bz);
        h.quaternion.copy(camera.quaternion);
        (h.material as THREE.MeshBasicMaterial).color.set(colour);
      }
      shut.scale.setScalar(flash ? 1.15 + 1.6 * (phase === 'flight' ? penalty.t / 0.2 : 0) : 1);
      (shut.material as THREE.MeshBasicMaterial).opacity = flash && phase === 'flight' ? 0.9 * (1 - penalty.t / 0.2) : 0.75;
      closing.scale.setScalar(0.165 + (Math.max(0, left) / RUN) * 1.7);
    }
    // theirs, on its way: go there
    const going = !penalty.replay && phase === 'flight' ? penalty.mark : null;
    target.visible = coming.visible = !!going;
    if (going && b.shot) {
      const left = Math.max(0, 1 - b.clock / b.shot.T);
      const [x, z] = goalWorld(g, going.s, 0.05);
      const colour = penalty.onto ? '#4ade80' : b.dive ? '#ff5a4d' : '#ffd23f';
      for (const h of [target, coming]) {
        h.position.set(x, g.y + going.y, z);
        h.rotation.set(0, Math.atan2(g.ox, g.oz), 0);
        (h.material as THREE.MeshBasicMaterial).color.set(colour);
      }
      coming.scale.setScalar(0.24 + 0.95 * left);
    }
    // the streak
    const list = been.current;
    const ball = penaltyNow();
    const at = penalty.goal ? ballAt(tmp.a) : null;
    const now = ball.replay.on ? ball.replay.t : ball.clock;
    if (!at || (list.length && (now < list[0].t - 0.001 || now - list[0].t > 0.2 || Math.hypot(at.x - list[0].x, at.y - list[0].y, at.z - list[0].z) > 4))) list.length = 0;
    const flying = penalty.hot > 0.03 && ball.clock > 0 && ball.clock < 2;
    if (at && flying && (!list.length || now > list[0].t)) list.unshift({ x: at.x, y: at.y, z: at.z, t: now });
    while (list.length > TRAIL || (list.length && now - list[list.length - 1].t > LASTS)) list.pop();
    streak.visible = flying && list.length > 2;
    if (streak.visible) {
      const pos = streak.geometry.getAttribute('position') as THREE.BufferAttribute;
      const col = streak.geometry.getAttribute('color') as THREE.BufferAttribute;
      const colour = tmp.k.copy(tmp.cool).lerp(tmp.hot, penalty.hot > 0.75 ? 1 : 0);
      for (let i = 0; i < TRAIL; i++) {
        const p = list[Math.min(i, list.length - 1)];
        const q = list[Math.min(i + 1, list.length - 1)];
        const r = list[Math.max(0, Math.min(i, list.length - 1) - 1)];
        tmp.b.set(r.x - q.x, r.y - q.y, r.z - q.z);
        tmp.c.set(p.x, p.y, p.z).sub(camera.position);
        tmp.side.crossVectors(tmp.b, tmp.c).normalize();
        const k = i >= list.length ? 0 : 1 - i / TRAIL;
        const wide = 0.1 * k;
        pos.setXYZ(i * 2, p.x + tmp.side.x * wide, p.y + tmp.side.y * wide, p.z + tmp.side.z * wide);
        pos.setXYZ(i * 2 + 1, p.x - tmp.side.x * wide, p.y - tmp.side.y * wide, p.z - tmp.side.z * wide);
        const a = k * k * 0.62 * Math.min(1, penalty.hot * 1.2);
        col.setXYZW(i * 2, colour.r, colour.g, colour.b, a);
        col.setXYZW(i * 2 + 1, colour.r, colour.g, colour.b, a);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }
    // the cup, between your hands
    cup.visible = penalty.cup;
    if (penalty.cup) {
      const [l, r] = arena.hands;
      cup.position.set((l[0] + r[0]) / 2, (l[1] + r[1]) / 2 - 0.1, (l[2] + r[2]) / 2);
      cup.rotation.set(0, Math.atan2(g.ox, g.oz) + 0.12 * Math.sin(penalty.t * 2), 0);
    }
  });

  return <primitive object={parts.root} />;
}

/** Where the ball is (in the world) */
function ballAt(out: THREE.Vector3): THREE.Vector3 | null {
  const b = penaltyNow().real;
  return b ? out.set(b.x, b.y, b.z) : null;
}
