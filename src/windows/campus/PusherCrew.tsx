/* PusherCrew — the buggy's pushers in the scene (pushers.ts says where each is
   and what they're doing): the runner's rig as one of the people, in the
   team's colours, posed running or set or spent, and both hands put on the
   push bar by reaching for it. Made the first time a race starts. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { reachRig } from './contact';
import { HumanCrowd, loadHumans, type HumanSet } from './humans';
import { barAt, pushers } from './pushers';
import { buildRunner, fitRig, poseFigure, posePusher, type FigureRest, type PlayerState, type Rig, type RunnerAnim } from './runner';
import { sim } from './sim';
import { trial } from './trialState';
import { floorAt } from './world';

/** Who pushes each hill: a figure, and their skin and hair */
const TEAM: { model: string; sex: 'male' | 'female'; skin: string; hair: string }[] = [
  { model: 'white-tee', sex: 'male', skin: '#c8977a', hair: '#2a1c14' },
  { model: 'sport', sex: 'female', skin: '#8a5a3c', hair: '#15100d' },
  { model: 'white-tee', sex: 'male', skin: '#e0b494', hair: '#6b4a2a' },
  { model: 'sport', sex: 'female', skin: '#d9a886', hair: '#3a2416' },
  { model: 'white-tee', sex: 'male', skin: '#7a4e34', hair: '#120d0b' },
];
/** The team's colours: a plaid-red top, dark shorts */
const TOP = '#c41230';
const BOTTOM = '#23262e';

const floor = (x: number, z: number) => floorAt(x, z).y;
const target = new THREE.Vector3();
const hand = { x: 0, y: 0, z: 0 };

type Made = { human: HumanCrowd; rigs: Rig[]; rests: FigureRest[]; models: number[]; anims: RunnerAnim[] };

export function Pushers({ player }: { player: React.RefObject<PlayerState> }) {
  // (nobody's made until there's a race)
  const [wanted, setWanted] = useState(false);
  const [set, setSet] = useState<HumanSet | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void loadHumans().then((s) => {
      if (live) setSet(s);
    });
    return () => {
      live = false;
    };
  }, [wanted]);

  const made = useMemo<Made | null>(() => {
    if (!set) return null;
    const human = new HumanCrowd(set, TEAM.length);
    const rigs: Rig[] = [];
    const rests: FigureRest[] = [];
    const models: number[] = [];
    TEAM.forEach((who, row) => {
      const rig = buildRunner();
      const found = set.models.findIndex((m) => m.name === who.model && m.sex === who.sex);
      const model = found < 0 ? 0 : found;
      rests.push(fitRig(rig, set.models[model].skeleton));
      // (nothing on their backs)
      for (const o of rig.carried) o.visible = false;
      rig.racket.visible = false;
      rig.root.visible = false;
      human.colours(row, new THREE.Color(who.skin), new THREE.Color(who.hair), new THREE.Color(TOP), new THREE.Color(BOTTOM), 0.05);
      rigs.push(rig);
      models.push(model);
    });
    return { human, rigs, rests, models, anims: TEAM.map(() => ({ phase: 0, time: 0, air: 0, bank: 0 })) };
  }, [set]);
  useEffect(
    () => () => {
      made?.human.dispose();
      made?.rigs.forEach((r) => r.dispose());
    },
    [made],
  );
  const meshes = useMemo(() => (made ? [...new Set(made.models)].map((m) => made.human.meshes[m][0]) : []), [made]);

  const group = useRef<THREE.Group>(null);
  // after you (and the buggy) have moved this frame
  useFrame(({ camera }, delta) => {
    const on = trial.phase !== 'off';
    if (on && !wanted) setWanted(true);
    if (group.current) group.current.visible = on;
    const s = player.current;
    if (!made || !s) return;
    const { human, rigs, rests, models, anims } = made;
    human.begin();
    if (on) {
      const dt = sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate;
      const all = pushers();
      for (let i = 0; i < rigs.length; i++) {
        const p = all[i];
        const rig = rigs[i];
        // (the ones a long way up the road wait unseen)
        if (!p || (p.x - camera.position.x) ** 2 + (p.z - camera.position.z) ** 2 > 260 * 260) continue;
        rig.root.position.set(p.x, floor(p.x, p.z), p.z);
        rig.root.rotation.set(0, p.facing + Math.PI, 0);
        posePusher(rig, anims[i], { speed: p.speed, turn: p.turn, dt, floor, drive: p.drive, set: p.set, spent: p.spent, cheer: p.cheer, look: p.look });
        if (p.grip > 0.001) {
          for (let k = 0; k < 2; k++) {
            rig.root.updateMatrixWorld(true);
            const side = k === 0 ? 1 : -1;
            barAt(s.ride, side, hand);
            reachRig(rig.shoulder[k], rig.elbow[k], side, -rig.hands[k].position.y, target.set(hand.x, hand.y, hand.z), p.grip);
          }
        }
        rig.root.updateMatrixWorld(true);
        poseFigure(rig, rests[i], human, i);
        human.draw(models[i], 0, i);
      }
    }
    human.end();
  });

  return (
    <group ref={group} visible={false}>
      {made?.rigs.map((r, i) => <primitive key={i} object={r.root} />)}
      {meshes.map((m, i) => (
        <primitive key={`m${i}`} object={m} />
      ))}
    </group>
  );
}
