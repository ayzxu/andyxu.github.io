/* DunkCast — the people at the dunk contest (contest.ts says where each of
   them is, and what they're doing): the other dunkers in their vests, the
   five judges, whoever's standing in the lane to be jumped, and the ball.

   They're the same figure as you, moved by the same joints (runner.ts), in
   the bodies everyone on campus has (humans.ts), so a scorpion of theirs is
   a scorpion of yours. */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { arena } from './arena';
import { SIZE } from './ballPhysics';
import { ballTexture } from './ballSkins';
import { contest, dunkerNow, stage, stepContest, endContest, pressedAgo, subscribeContest, takeDir, type Actor } from './contest';
import { atHall, headingIn, type Hall } from './contestDunk';
import { RIVALS } from './contestJudge';
import { cupMesh } from './cup';
import { armTo, graspFlight, plantFoot, seatFlight, steadyHands } from './dunkRig';
import { HumanCrowd, loadHumans, withHair, type HumanModel, type HumanSet } from './humans';
import { theirHoops, type Kit } from './kits';
import { flowPose, flowRoot, gaitSpeed, makeFlow, resetFlow, type FlowIn, type PoseFlow } from './poseFlow';
import { animateRunner, buildRunner, fitRig, freshPose, poseArena, poseFigure, sizeOf, type FigureRest, type PlayerState, type Rig, type RunnerAnim } from './runner';
import { sim } from './sim';

/** The contest's clock, in real time: before everything else (it says how fast the world goes) */
export function ContestStep({ player }: { player: React.RefObject<PlayerState> }) {
  useFrame((_, delta) => {
    const s = player.current;
    if (!s || !contest.on) return;
    if (s.mode !== 'walk') {
      endContest();
      return;
    }
    if (sim.paused) return;
    const k = (code: string) => s.keys.has(code);
    stepContest(delta, { press: s.throwAsk, hold: k('Space') || k('Enter') || k('KeyF') || k('Mouse0'), dir: takeDir(), ago: pressedAgo(performance.now()) });
    s.throwAsk = false;
  }, -3);
  return null;
}

type Look = { model: string; sex: 'male' | 'female'; hair?: [string, 'male' | 'female']; skin: string; hairColour: string; top: string; bottom: string; kit?: Kit; heavy?: number };
/** Whose hair is whose: which of the baked bodies has it */
const HAIR = { crop: ['tee-jeans', 'male'], short: ['white-tee', 'male'], afro: ['shirt', 'male'], ponytail: ['tee-jeans', 'female'], braid: ['sweater', 'female'] } as const;
const JUDGE_LOOKS: Look[] = [
  { model: 'sweater', sex: 'female', skin: '#e8bd9d', hairColour: '#c9c9c9', top: '#7a1f3d', bottom: '#22242a' },
  { model: 'jacket', sex: 'male', skin: '#4a2d1c', hairColour: '#17120f', top: '#46527a', bottom: '#1c1d22', heavy: 0.8 },
  { model: 'shirt', sex: 'male', hair: ['white-tee', 'male'], skin: '#e8bd9d', hairColour: '#3a3a3e', top: '#dfe6ee', bottom: '#2e3440' },
  { model: 'polo-cargo', sex: 'male', skin: '#d9a684', hairColour: '#a5642e', top: '#1f8f7f', bottom: '#2a2a2e' },
  { model: 'sport', sex: 'female', skin: '#8d5a3b', hairColour: '#17120f', top: '#f2c14a', bottom: '#1c1d22' },
];
const FRIEND_LOOKS: Look[] = [
  { model: 'tee-jeans', sex: 'male', skin: '#c98f68', hairColour: '#2c1c12', top: '#c41230', bottom: '#2e4164' },
  { model: 'jacket', sex: 'male', skin: '#7a4a2e', hairColour: '#17120f', top: '#2a2a2e', bottom: '#3b3f47' },
  { model: 'tee-jeans', sex: 'female', skin: '#f1cdb0', hairColour: '#8a5a30', top: '#1b3a78', bottom: '#2e4164' },
  { model: 'white-tee', sex: 'male', skin: '#e2b08c', hairColour: '#4a2f1c', top: '#f2c14a', bottom: '#22242a' },
  { model: 'sweater', sex: 'female', skin: '#543220', hairColour: '#17120f', top: '#0f7f6b', bottom: '#2b2f3a' },
  { model: 'polo-cargo', sex: 'male', skin: '#a26a45', hairColour: '#17120f', top: '#ececec', bottom: '#4a4636' },
];
function lookOf(a: Actor): Look {
  if (a.kind === 'judge') return JUDGE_LOOKS[a.n];
  if (a.kind === 'friend') return FRIEND_LOOKS[a.n];
  const r = contest.dunkers[a.n].rival!;
  const l = r.look;
  // (a vest's painted onto a T-shirt and jeans)
  return { model: 'tee-jeans', sex: l.build === 'f' ? 'female' : 'male', hair: [...HAIR[l.style]], skin: l.skin, hairColour: l.hair, top: l.top, bottom: l.shorts, kit: theirHoops[RIVALS.indexOf(r)], heavy: r.nerve > 0.84 ? 0.75 : 0.2 };
}

/* --- The front row ------------------------------------------------------------------------------------- */

/** Sat courtside, or down on a knee along the end line with a camera: they don't move, so they're
    posed the once. In the hall's frame (contestDunk.ts), and which way they look */
type Sitter = { s: number; d: number; snaps: boolean; look: Look };
const SHIRTS = ['#c41230', '#1b1c22', '#2a2f3b', '#e9e6df', '#7c7f86', '#1b3a78', '#8a6a3a', '#3a2a55'];
const PLAIN: [string, 'male' | 'female'][] = [['tee-jeans', 'male'], ['jacket', 'male'], ['shirt', 'male'], ['polo-cargo', 'male'], ['tee-jeans', 'female'], ['sweater', 'female'], ['sport', 'female']];
function sitters(): Sitter[] {
  const out: Sitter[] = [];
  let n = 5;
  const next = (m: number) => (n = (n * 16807) % 2147483647) % m;
  const look = (): Look => {
    const [model, sex] = PLAIN[next(PLAIN.length)];
    return { model, sex, skin: ['#f1cdb0', '#e2b08c', '#c98f68', '#a26a45', '#7a4a2e', '#543220'][next(6)], hairColour: ['#17120f', '#2c1c12', '#4a2f1c', '#8a5a30', '#b8b8b8'][next(5)], top: SHIRTS[next(SHIRTS.length)], bottom: ['#22242a', '#2e4164', '#3b3f47'][next(3)] };
  };
  for (const side of [-1, 1]) {
    for (let x = 2.3; x < 7.3; x += 0.82) out.push({ s: side * x, d: -2.75 - 0.12 * (next(3) - 1), snaps: true, look: { ...look(), top: '#1b1c22' } });
    for (let z = 9.3; z < 22.5; z += 0.74) out.push({ s: side * 9.75, d: z, snaps: false, look: look() });
  }
  return out;
}
/** them, on their joints */
function sit(rig: Rig, hall: Hall, p: Sitter, seed: number) {
  const [x, z] = atHall(hall, p.s, p.d);
  rig.root.position.set(x, hall.y - (p.snaps ? 0.5 : 0.44), z);
  rig.root.rotation.set(0, headingIn(hall, -p.s, 2.5 - p.d) + Math.PI, 0);
  animateRunner(rig, { phase: 0, time: seed, air: 0, bank: 0 }, 0, false, 0, 0, () => rig.root.position.y);
  const own = Math.sin(seed * 12.9) * 0.5 + 0.5;
  for (const i of [0, 1]) {
    const s = i === 0 ? 1 : -1;
    // (a knee down, or both feet flat in front of a chair)
    const down = p.snaps && i === 1;
    rig.hip[i].rotation.set(p.snaps ? (down ? 0.12 : -1.52) : -1.46, 0, s * (p.snaps ? 0.1 : 0.1 + 0.08 * own));
    rig.knee[i].rotation.x = p.snaps ? (down ? 1.62 : 1.5) : 1.42;
    rig.ankle[i].rotation.x = down ? 0.7 : 0.03;
    // (a camera up to the eye; or the hands in the lap, or a phone held up)
    const phone = !p.snaps && own > 0.72;
    rig.shoulder[i].rotation.set(p.snaps ? -1.22 : phone ? -1.3 : -0.42, 0, s * (p.snaps ? -0.16 : phone ? -0.2 : 0.06));
    rig.elbow[i].rotation.set(p.snaps ? -1.72 : phone ? -0.9 : -1.0, 0, 0);
  }
  rig.spine.rotation.set(p.snaps ? 0.1 : 0.04 + 0.12 * own, 0, 0);
  rig.neck.rotation.set(p.snaps ? -0.22 : -0.12, (own - 0.5) * 0.4, 0);
  rig.root.updateMatrixWorld(true);
}
/** what they're sat on, and holding */
function furniture(hall: Hall, all: Sitter[]) {
  const root = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2d36', roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: '#0d0e11', roughness: 0.4 });
  const seat = mergeGeometries([new THREE.BoxGeometry(0.46, 0.05, 0.44).translate(0, 0.42, 0), new THREE.BoxGeometry(0.46, 0.46, 0.04).translate(0, 0.72, -0.24), new THREE.BoxGeometry(0.4, 0.4, 0.03).translate(0, 0.2, -0.18), new THREE.BoxGeometry(0.4, 0.4, 0.03).translate(0, 0.2, 0.18)]);
  const lens = mergeGeometries([new THREE.BoxGeometry(0.15, 0.11, 0.08), new THREE.CylinderGeometry(0.042, 0.05, 0.2, 14).rotateX(Math.PI / 2).translate(0, 0, 0.13)]);
  const put = (g: THREE.BufferGeometry, m: THREE.Material, who: Sitter[], y: number, ahead: number) => {
    const o = new THREE.InstancedMesh(g, m, who.length);
    const at = new THREE.Matrix4();
    who.forEach((p, i) => {
      const [x, z] = atHall(hall, p.s, p.d);
      const yaw = headingIn(hall, -p.s, 2.5 - p.d) + Math.PI;
      o.setMatrixAt(i, at.makeRotationY(yaw).setPosition(x + Math.sin(yaw) * ahead, hall.y + y, z + Math.cos(yaw) * ahead));
    });
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    root.add(o);
    return o;
  };
  const made = [put(seat, dark, all.filter((p) => !p.snaps), 0, 0), put(lens, black, all.filter((p) => p.snaps), 1.14, 0.17)];
  return { root, dispose: () => (made.forEach((o) => o.dispose()), [seat, lens, dark, black].forEach((d) => d.dispose())) };
}

type Player = { actor: Actor; rig: Rig; rest: FigureRest; model: number; anim: RunnerAnim; flow: PoseFlow; flowIn: FlowIn; size: number; leapt: number; was: [number, number] };

export function DunkCast() {
  const cast = useSyncExternalStore(subscribeContest, () => stage.cast);
  const [people, setPeople] = useState<HumanSet | null>(null);
  useEffect(() => {
    let live = true;
    if (cast.length) void loadHumans().then((set) => live && set && setPeople(set));
    return () => {
      live = false;
    };
  }, [cast]);
  return cast.length ? <Cast key={cast.map((a) => (a.kind === 'dunker' ? contest.dunkers[a.n].name : '')).join()} cast={cast} people={people} /> : null;
}

const at = new THREE.Vector3();
const side = new THREE.Vector3();

function Cast({ cast, people }: { cast: Actor[]; people: HumanSet | null }) {
  const kit = useMemo(() => {
    const root = new THREE.Group();
    const geo = new THREE.SphereGeometry(SIZE.basket, 32, 22);
    const map = ballTexture('basket');
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.62 });
    const balls = [0, 1].map(() => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      root.add(m);
      return m;
    });
    const cup = cupMesh();
    root.add(cup.g);
    return {
      root,
      balls,
      cup,
      dispose: () => {
        geo.dispose();
        map.dispose();
        mat.dispose();
        cup.dispose();
      },
    };
  }, []);
  useEffect(() => () => kit.dispose(), [kit]);

  // everyone's body, in what they've got on
  const [group, setGroup] = useState<{ human: HumanCrowd; players: Player[]; still: number[]; seats: THREE.Group; dispose: () => void } | null>(null);
  useEffect(() => {
    if (!people) return;
    const find = (name: string, sex: string) => people.models.find((m) => m.name === name && m.sex === sex) ?? people.models[0];
    const models: HumanModel[] = [];
    const spliced: THREE.BufferGeometry[] = [];
    const keys = new Map<string, number>();
    /** the body, under that hair (each only once) */
    const bodyOf = (l: Look): number => {
      const key = `${l.model} ${l.sex} ${l.hair?.join(' ') ?? ''}`;
      let i = keys.get(key);
      if (i === undefined) {
        const worn = find(l.model, l.sex);
        const donor = l.hair ? find(...l.hair) : worn;
        // (the front row's further off, and drawn as somebody further off)
        let lods = worn.lods.slice(0, 2);
        if (donor !== worn) {
          const g = withHair(worn, donor);
          spliced.push(g);
          lods = [g, g];
        }
        i = models.push({ ...worn, lods }) - 1;
        keys.set(key, i);
      }
      return i;
    };
    const looks = cast.map(lookOf);
    const which = looks.map(bodyOf);
    const hall = stage.hall!;
    const row0 = cast.length;
    const front = sitters();
    const still = front.map((p) => bodyOf(p.look));
    const human = new HumanCrowd({ models, atlas: people.atlas }, cast.length + front.length);
    const players = cast.map((actor, row): Player => {
      const l = looks[row];
      const rig = buildRunner();
      const rest = fitRig(rig, models[which[row]].skeleton);
      // (nothing on their backs, or in their hands)
      for (const o of [...rig.pack, ...rig.straps, rig.jet, rig.racket, ...rig.wings]) o.visible = false;
      human.colours(row, new THREE.Color(l.skin), new THREE.Color(l.hairColour), new THREE.Color(l.top), new THREE.Color(l.bottom), l.heavy ?? 0.2, l.kit);
      return { actor, rig, rest, model: which[row], anim: { phase: 0, time: row * 3.1, air: 0, bank: 0 }, flow: makeFlow(), flowIn: { pose: 'none', poseT: 0, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: 0 }, size: sizeOf(rig), leapt: -1, was: [0, 0] };
    });
    front.forEach((p, i) => {
      const rig = buildRunner();
      const rest = fitRig(rig, models[still[i]].skeleton);
      sit(rig, hall, p, i);
      const l = p.look;
      human.colours(row0 + i, new THREE.Color(l.skin), new THREE.Color(l.hairColour), new THREE.Color(l.top), new THREE.Color(l.bottom), 0.2);
      poseFigure(rig, rest, human, row0 + i);
      rig.dispose();
    });
    const chairs = furniture(hall, front);
    setGroup({
      human,
      players,
      still,
      seats: chairs.root,
      dispose: () => {
        human.dispose();
        chairs.dispose();
        for (const p of players) p.rig.dispose();
        for (const g of spliced) g.dispose();
      },
    });
  }, [people, cast]);
  useEffect(() => () => group?.dispose(), [group]);

  const wasClock = useRef(0);
  useFrame((_, delta) => {
    const dt = sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate;
    // (the crowd at the table keep real time: only what's on the floor's slowed)
    const real = sim.paused ? 0 : Math.min(delta, 0.05);
    wasClock.current += dt;
    if (group) {
      const { human, players, still } = group;
      human.begin();
      players.forEach((p, row) => {
        if (!p.actor.shown) return;
        pose(p, p.actor.flight || p.actor.speed ? dt : real);
        poseFigure(p.rig, p.rest, human, row);
        human.draw(p.model, 0, row);
      });
      still.forEach((model, i) => human.draw(model, 1, players.length + i));
      human.end();
      stage.drawn++;
    }
    kit.balls.forEach((m, i) => {
      const b = stage.balls[i];
      m.visible = b.on;
      if (!b.on) return;
      m.position.set(b.x, b.y, b.z);
      m.rotateX(-stage.spin * dt);
      m.rotateY(stage.spin * 0.3 * dt);
    });
    // the cup, over whoever's won it
    const won = contest.phase === 'over' && contest.winner !== null ? contest.dunkers[contest.winner] : null;
    kit.cup.g.visible = !!won;
    if (won) {
      const theirs = group?.players.find((p) => p.actor.kind === 'dunker' && p.actor.n === won.id);
      if (won.you) {
        const [l, r] = arena.hands;
        kit.cup.g.position.set((l[0] + r[0]) / 2, (l[1] + r[1]) / 2 - 0.1, (l[2] + r[2]) / 2);
      } else if (theirs) kit.cup.g.position.copy(theirs.rig.hands[0].getWorldPosition(at)).lerp(theirs.rig.hands[1].getWorldPosition(side), 0.5).setY((at.y + side.y) / 2 - 0.1);
      kit.cup.g.rotation.y = 0.4 + 0.15 * Math.sin(contest.t * 2);
    }
  });

  return (
    <>
      <primitive object={kit.root} />
      {group && <primitive object={group.seats} />}
      {group && group.human.meshes.flat().map((m) => <primitive key={m.uuid} object={m} />)}
    </>
  );
}

/** One of them, as they are this frame */
function pose(p: Player, dt: number) {
  const { actor: a, rig, anim, flow, flowIn } = p;
  const f = a.flight;
  rig.root.position.set(a.x, a.y, a.z);
  rig.root.rotation.set(0, a.facing + Math.PI, 0);
  anim.give = 0;
  // (put somewhere else altogether: nothing to ease from. Whoever's by the side isn't, unless it was them)
  let fresh = false;
  if (p.leapt !== stage.leapt) {
    const up = a.kind === 'dunker' && dunkerNow()?.id === a.n;
    if (p.leapt < 0 || up || a.kind === 'friend' || Math.hypot(a.x - p.was[0], a.z - p.was[1]) > 0.5) {
      fresh = true;
      resetFlow(flow);
      freshPose(rig);
      Object.assign(anim, { pace: undefined, swing: undefined, limbs: undefined, feet: undefined, was: undefined, push: 0, air: a.air ? 1 : 0 });
    }
    p.leapt = stage.leapt;
  }
  p.was = [a.x, a.z];
  anim.kept = a.stride;
  animateRunner(rig, anim, gaitSpeed(flow, a.speed, dt), a.air, 0, dt, () => a.y);
  rig.elbow[0].rotation.z = rig.elbow[1].rotation.z = 0;
  rig.elbow[0].rotation.y = rig.elbow[1].rotation.y = 0;
  rig.wrist[0] = rig.wrist[1] = 0;
  const floor = stage.hall?.y ?? a.y;
  poseArena(rig, a.pose, a.poseT, { dunk: a.dunk, k: f && !f.hang ? f.t / f.T : 1, hand: 1, bounce: a.bounce, cross: -1, speed: a.speed, air: anim.air, up: a.pose === 'dunk' ? a.y - floor : 0 });
  Object.assign(flowIn, { pose: a.pose, poseT: a.poseT, bounce: a.bounce, airborne: a.air, y: a.y, dt });
  flowPose(rig, flow, flowIn);
  if (f) seatFlight(rig, f, a.dunk, a.x, a.y, a.z, a.facing, p.size);
  flowRoot(rig, flow, f, dt);
  if (a.plant) plantFoot(rig, 0, a.plant.at, a.y, a.plant.w);
  if (f && !a.lost) graspFlight(rig, f, a.dunk, a.x, a.y, a.z, a.facing, p.size, f.hang ? null : a.hands);
  if (a.kind === 'dunker') steadyHands(rig, fresh ? 0 : dt);
  rig.root.updateMatrixWorld(true);
  // a ball held up for somebody, a hand either side of it; or a card
  if (a.holds || a.up > 0.02) {
    for (const i of [0, 1] as const) {
      const s = i === 0 ? 1 : -1;
      rig.root.localToWorld(side.set(s, 0, 0)).sub(rig.root.position);
      if (a.holds) armTo(rig, i, at.set(...a.holds).addScaledVector(side, 0.115), 1);
      else {
        // (behind it, by its bottom corners)
        rig.root.localToWorld(at.set(s * 0.2, a.y < floor - 0.1 ? 1.42 : 1.1, 0.3));
        at.y = floor + 0.5 + 0.8 * a.up;
        armTo(rig, i, at, Math.min(1, a.up * 2));
      }
    }
    rig.root.updateMatrixWorld(true);
  }
}
