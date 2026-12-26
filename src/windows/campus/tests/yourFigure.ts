/* You, as the scene draws you in a volleyball game (CampusScene.tsx's Runner):
   the same steps in the same order, on the simple figure, without a scene. For the
   tests that ask where your hands really were. */
import * as THREE from 'three';
import { arena } from '../arena';
import { makeYourBody, yourLegsTo } from '../lawnBody';
import { flowPose, gaitSpeed, makeFlow } from '../poseFlow';
import { animateRunner, buildRunner, poseArena, type RunnerAnim } from '../runner';
import type { LawnYou } from '../volleyGame';
import { groundAt } from '../world';
import { makeGrip, putHands } from '../yourHands';

const PALM = new THREE.Vector3();

export function yourFigure() {
  const rig = buildRunner();
  const flow = makeFlow();
  const body = makeYourBody();
  const grip = makeGrip();
  const anim: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
  let run = 0;
  const palm: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const elbow: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const seg = new THREE.Line3();
  const me = {
    rig,
    palm,
    elbow,
    shoulder: new THREE.Vector3(),
    /** a frame of you, after the game's (`you`: where it had you, `dt` its frame) */
    draw(you: LawnYou, dt: number) {
      const speed = Math.hypot(you.vx, you.vz);
      rig.root.position.set(you.x, you.y, you.z);
      rig.root.rotation.set(0, you.facing + Math.PI, 0);
      rig.body.position.z = 0;
      animateRunner(rig, anim, gaitSpeed(flow, speed, dt), you.airborne, 0, dt, () => you.y);
      rig.elbow[0].rotation.y = rig.elbow[1].rotation.y = rig.elbow[0].rotation.z = rig.elbow[1].rotation.z = 0;
      rig.wrist[0] = rig.wrist[1] = 0;
      poseArena(rig, arena.pose, arena.poseT, { speed, air: anim.air, run });
      flowPose(rig, flow, { pose: arena.pose, poseT: arena.poseT, hand: 1, cross: -1, bounce: 1, airborne: you.airborne, y: you.y, dt, runsOn: true });
      rig.root.position.x += arena.nudge.x;
      rig.root.position.z += arena.nudge.z;
      yourLegsTo(rig, body, rig.root.position.x, rig.root.position.z, you.facing, you.airborne, flow.crouch, arena.eyes, arena.pose === 'dive' ? arena.poseT : null, arena.pose === 'spike' ? arena.poseT : null, dt, groundAt, arena.stoop, arena.square);
      anim.phase = (Math.PI * 2 * (body.feet.phase + 0.25)) % (Math.PI * 2);
      run = body.feet.run;
      putHands(rig, grip, you, dt);
      rig.root.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        rig.hands[i].getWorldPosition(palm[i]);
        rig.elbow[i].getWorldPosition(elbow[i]);
      }
      rig.shoulder[0].getWorldPosition(me.shoulder).add(rig.shoulder[1].getWorldPosition(PALM)).multiplyScalar(0.5);
    },
    /** how far a ball's skin is off the nearer forearm (a hand's end of it too), and off each palm */
    offArms(c: THREE.Vector3, r: number): number {
      let best = Infinity;
      for (const i of [0, 1] as const) {
        seg.set(elbow[i], palm[i]);
        seg.closestPointToPoint(c, true, PALM);
        best = Math.min(best, PALM.distanceTo(c) - r - 0.035);
      }
      return best;
    },
    offPalm: (i: 0 | 1, c: THREE.Vector3, r: number) => palm[i].distanceTo(c) - r,
    crouch: () => flow.crouch,
    dispose: () => rig.dispose(),
  };
  return me;
}
