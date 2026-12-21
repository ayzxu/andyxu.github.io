/* Your body through a real 2-on-2 (the bot playing it), posed each frame
   as the scene poses it: the run, the game's pose, the flow over it, and
   the body carried through dunks and off the rim. No joint of the arms
   jumps far in a frame, whatever the game does next; nothing comes out
   NaN; and once it's over you stand up straight again. */
import { afterAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { animateRunner, buildRunner, poseArena, type RunnerAnim } from '../runner';
import { flowing, flowPose, flowRoot, gaitSpeed, makeFlow, type FlowIn } from '../poseFlow';
import { arena, HANG_REACH } from '../arena';
import { endMatch, match } from '../hoopsGame';
import { floorAt } from '../world';
import { HOOPS } from '../venues';
import { DT, restoreRandom, startBotGame, stepBot } from './hoopsBot';

afterAll(restoreRandom);

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

describe('your body through a game', () => {
  it('flows from pose to pose, through dunks and rim hangs, and settles after', () => {
    const rig = buildRunner();
    const anim: RunnerAnim = { phase: 0, time: 0, air: 0, bank: 0 };
    const flow = makeFlow();
    const inp: FlowIn = { pose: 'none', poseT: 0, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: DT };
    const at = new THREE.Vector3();
    const seen = new Set<string>();
    let worst = 0;
    let worstAt = '';
    let last: number[] | null = null;
    const arms = () => [0, 1].flatMap((i) => [rig.shoulder[i].rotation.x, rig.shoulder[i].rotation.z, rig.elbow[i].rotation.x]);

    const pose = (s: { x: number; y: number; z: number; vx: number; vz: number; facing: number }, airborne: boolean, dt: number) => {
      rig.root.position.set(s.x, s.y, s.z);
      rig.root.rotation.set(0, s.facing + Math.PI, 0);
      rig.body.position.z = 0;
      animateRunner(rig, anim, gaitSpeed(flow, Math.hypot(s.vx, s.vz), dt), airborne, 0, dt, (x, z) => floorAt(x, z, s.y + 0.5).y);
      const f = arena.flight;
      poseArena(rig, arena.pose, arena.poseT, { dunk: arena.dunk, k: f && !f.hang ? f.t / f.T : 1, hand: arena.hand, bounce: arena.bounce, cross: arena.cross, speed: Math.hypot(s.vx, s.vz), air: anim.air });
      Object.assign(inp, { pose: arena.pose, poseT: arena.poseT, hand: arena.hand, cross: arena.cross, bounce: arena.bounce, airborne, y: s.y, dt });
      flowPose(rig, flow, inp);
      if (f) {
        // as the scene carries you through a flight
        const k = Math.min(1, f.t / f.T);
        const turn = f.hang ? 0 : THREE.MathUtils.smootherstep(k, 0.05, 0.8);
        const yaw = s.facing + Math.PI + ((f.turned ?? 0) + f.spin * turn) * Math.PI * 2;
        const pivot = f.hang ? HANG_REACH : 0.95;
        rig.root.rotation.set(f.hang ? 0.3 * Math.sin(f.t * 5.2) * Math.exp(-f.t * 0.9) : f.flip * Math.PI * 2 * turn, yaw, 0, 'YXZ');
        at.set(0, pivot, 0).applyEuler(rig.root.rotation);
        rig.root.position.set(s.x - at.x, s.y + pivot - at.y, s.z - at.z);
      }
      flowRoot(rig, flow, f, dt);
    };

    for (const seed of [3, 11]) {
      const bot = startBotGame(seed % 3, seed);
      for (let t = 0; t < 150 && match.phase !== 'over'; t += DT) {
        const you = stepBot(bot);
        seen.add(arena.pose);
        const dt = DT;
        pose(bot.s, !!arena.flight || you.up > 0.01, dt);
        const now = arms();
        for (const v of now) expect(Number.isFinite(v)).toBe(true);
        expect(Number.isFinite(rig.body.position.y)).toBe(true);
        if (last) {
          for (let i = 0; i < now.length; i++) {
            const d = Math.abs(wrap(now[i] - last[i]));
            if (d > worst) {
              worst = d;
              worstAt = `${arena.pose} ${arena.poseT.toFixed(2)} joint ${i}`;
            }
          }
        }
        last = now;
      }
      endMatch();
      last = null;
    }
    // (the game got to the moves worth easing between)
    for (const p of ['dribble', 'ballUp', 'release', 'dunk', 'catch']) expect(seen.has(p), p).toBe(true);
    // (snapped, a change of pose moved a joint 1 to 3 radians in a frame;
    // a shove still goes fast, but not in one)
    expect(worst, worstAt).toBeLessThan(0.7);

    // off the court and standing: all of it run out, knees straight again
    arena.pose = 'none';
    arena.flight = null;
    // (on the flat of a court: on a slope or a step one knee's bent to stand)
    const h = HOOPS[0];
    const x = h.x + h.nx * 7.5;
    const z = h.z + h.nz * 7.5;
    const s = { x, y: floorAt(x, z).y, z, vx: 0, vz: 0, facing: 0 };
    for (let t = 0; t < 1.5; t += DT) pose(s, false, DT);
    expect(flowing(flow)).toBe(false);
    expect(rig.knee[0].rotation.x).toBeLessThan(0.15);
    expect(rig.knee[1].rotation.x).toBeLessThan(0.15);
  }, 60_000);
});
