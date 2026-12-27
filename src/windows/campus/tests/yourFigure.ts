/* You, as the scene draws you in a volleyball game (CampusScene.tsx's Runner):
   the same steps in the same order, on the simple figure, without a scene. For the
   tests that ask where your hands really were. */
import * as THREE from 'three';
import { arena } from '../arena';
import { makeYourBody, yourLegsTo } from '../lawnBody';
import { flowPose, gaitSpeed, makeFlow, resetFlow } from '../poseFlow';
import { animateRunner, buildRunner, freshPose, poseArena, type RunnerAnim } from '../runner';
import type { LawnYou } from '../volleyGame';
import { groundAt } from '../world';
import { graspFlight, plantFoot, seatFlight, steadyHands } from '../dunkRig';
import { stage } from '../contest';
import { flowRoot } from '../poseFlow';
import { comingToYou, match, replayHas, yourBall } from '../hoopsGame';
import { ballInYourHands, handsOut } from '../yourBall';
import { makeGrip, putHands, sayHands } from '../yourHands';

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

/** and in a game of basketball: the same, your legs the run's, and carried
    through the air in a dunk. (Your hands are said as they're drawn: the ball goes there.) */
export function yourHooper() {
  const rig = buildRunner();
  const flow = makeFlow();
  const grip = makeGrip();
  const anim: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
  const palm: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const hips = new THREE.Vector3();
  return {
    rig,
    palm,
    hips,
    draw(you: { x: number; y: number; z: number; vx: number; vz: number; facing: number; up: number }, dt: number) {
      const speed = Math.hypot(you.vx, you.vz);
      const airborne = you.up > 0.02;
      const f = arena.flight;
      rig.root.position.set(you.x, you.y, you.z);
      rig.root.rotation.set(0, you.facing + Math.PI, 0);
      rig.body.position.z = 0;
      animateRunner(rig, anim, gaitSpeed(flow, speed, dt), airborne, 0, dt, () => you.y - you.up);
      rig.elbow[0].rotation.y = rig.elbow[1].rotation.y = rig.elbow[0].rotation.z = rig.elbow[1].rotation.z = 0;
      rig.wrist[0] = rig.wrist[1] = 0;
      poseArena(rig, arena.pose, arena.poseT, { dunk: arena.dunk, k: f && !f.hang ? f.t / f.T : 1, hand: arena.hand, bounce: arena.bounce, cross: arena.cross, speed, air: anim.air, up: you.up });
      flowPose(rig, flow, { pose: arena.pose, poseT: arena.poseT, hand: arena.hand, cross: arena.cross, bounce: arena.bounce, airborne, y: you.y, dt });
      if (f?.dunk) seatFlight(rig, f, arena.dunk, you.x, you.y, you.z, you.facing, arena.size);
      flowRoot(rig, flow, f, dt);
      putHands(rig, grip, you, dt);
      const has = yourBall() ?? (replayHas() === -2 ? match.ball : null);
      if (has) ballInYourHands(rig, has, { ...you, airborne }, dt, match.replay);
      else handsOut(rig, comingToYou(you.x, you.y, you.z), { ...you, airborne }, dt);
      if (f?.dunk) {
        graspFlight(rig, f, arena.dunk, you.x, you.y, you.z, you.facing, arena.size, null, match.replay ? undefined : has?.shift);
        sayHands(rig);
      }
      for (let i = 0; i < 2; i++) rig.hands[i].getWorldPosition(palm[i]);
      rig.body.getWorldPosition(hips);
    },
    offPalm: (i: 0 | 1, c: THREE.Vector3, r: number) => palm[i].distanceTo(c) - r,
    dispose: () => rig.dispose(),
  };
}

/** and in the dunk contest: put where it says each frame, in step with the run, a foot planted to go up off, and the
    hands on the ball it has (as CampusScene.tsx's Runner does it, and DunkCast.tsx for the others) */
export function yourDunker() {
  const rig = buildRunner();
  const flow = makeFlow();
  const anim: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
  let leapt = arena.leapt;
  const spot = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  return {
    rig,
    /** where each joint is */
    joints: () => ({ hips: spot(rig.body), chest: spot(rig.neck), hands: [spot(rig.hands[0]), spot(rig.hands[1])], elbows: [spot(rig.elbow[0]), spot(rig.elbow[1])], knees: [spot(rig.knee[0]), spot(rig.knee[1])], feet: [spot(rig.ankle[0]), spot(rig.ankle[1])] }),
    /** a frame of you (true: cut to, not carried on from the last) */
    draw(dt: number): boolean {
      const p = arena.puppet!;
      const f = arena.flight;
      const cut = leapt !== arena.leapt;
      leapt = arena.leapt;
      if (cut) {
        resetFlow(flow);
        freshPose(rig);
        Object.assign(anim, { pace: undefined, swing: undefined, limbs: undefined, feet: undefined, was: undefined, push: 0, air: p.airborne ? 1 : 0 });
      }
      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.set(0, p.facing + Math.PI, 0);
      rig.body.position.z = 0;
      anim.kept = p.stride ?? null;
      anim.give = 0;
      animateRunner(rig, anim, gaitSpeed(flow, p.speed, dt), p.airborne, 0, dt, () => p.y);
      rig.elbow[0].rotation.y = rig.elbow[1].rotation.y = rig.elbow[0].rotation.z = rig.elbow[1].rotation.z = 0;
      rig.wrist[0] = rig.wrist[1] = 0;
      poseArena(rig, arena.pose, arena.poseT, { dunk: arena.dunk, k: f && !f.hang ? f.t / f.T : 1, hand: 1, bounce: arena.bounce, cross: -1, speed: p.speed, air: anim.air, up: p.airborne && arena.pose === 'dunk' ? p.y - groundAtHoop() : 0 });
      flowPose(rig, flow, { pose: arena.pose, poseT: arena.poseT, hand: 1, cross: -1, bounce: arena.bounce, airborne: p.airborne, y: p.y, dt });
      if (f) seatFlight(rig, f, arena.dunk, p.x, p.y, p.z, p.facing, arena.size);
      flowRoot(rig, flow, f, dt);
      if (p.plant) plantFoot(rig, 0, p.plant.at, p.y, p.plant.w);
      if (f && !arena.lost) graspFlight(rig, f, arena.dunk, p.x, p.y, p.z, p.facing, arena.size, arena.reach);
      steadyHands(rig, cut ? 0 : dt);
      return cut;
    },
    dispose: () => rig.dispose(),
  };
}
const groundAtHoop = () => stage.hall?.y ?? 0;
